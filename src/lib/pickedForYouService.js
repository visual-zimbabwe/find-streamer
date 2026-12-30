// @ts-check
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchSeedRecommendationsBatch } from './tmdb.js';
import { loadPickedForYouCache, savePickedForYouCache } from './storage.js';
import { watchlistEntryKey } from './watchlistModel.js';
import {
  PICKED_FOR_YOU_CONCURRENCY,
  PICKED_FOR_YOU_MEDIA_SEED_LIMIT,
  PICKED_FOR_YOU_POOL_LIMIT,
  PICKED_FOR_YOU_SEED_LIMIT,
  buildExcludedKeySet,
  buildSeedSignature,
  filterPickedForYouItems,
  getHighlyRecommendSeeds,
  isPickedForYouCacheValid,
  rankCollaborativeRecommendations,
  sampleDiverseSeeds,
} from './pickedForYou.js';

export const PICKED_FOR_YOU_DISMISSED_KEY = 'find-streamer/picked-for-you-dismissed';

const memoryCacheByScope = new Map();
const inFlightByKey = new Map();
/** @type {WeakMap<object, Set<string>>} */
const dismissedCacheByStorage = new WeakMap();

/**
 * Load persisted "Not interested" keys (`mediaType:tmdbId`) that should be
 * hidden from Picked for You recommendations.
 *
 * @param {Pick<typeof AsyncStorage, 'getItem' | 'setItem'>} [storage]
 * @returns {Promise<Set<string>>}
 */
export async function loadDismissedPickedKeys(storage = AsyncStorage) {
  if (storage && dismissedCacheByStorage.has(storage)) {
    return new Set(dismissedCacheByStorage.get(storage));
  }
  try {
    const raw = await storage.getItem(PICKED_FOR_YOU_DISMISSED_KEY);
    if (!raw) {
      const empty = new Set();
      if (storage) dismissedCacheByStorage.set(storage, empty);
      return new Set();
    }
    const parsed = JSON.parse(raw);
    const keys = new Set(
      Array.isArray(parsed)
        ? parsed.filter((k) => typeof k === 'string' && k.trim().length > 0)
        : [],
    );
    if (storage) dismissedCacheByStorage.set(storage, keys);
    return new Set(keys);
  } catch {
    return new Set();
  }
}

/**
 * Persist a "Not interested" dismissal for a recommendation key (`mediaType:tmdbId`)
 * or media item so it is filtered out of future Picked for You results.
 *
 * @param {string | { mediaType?: string, tmdbId?: number | string }} keyOrItem
 * @param {Pick<typeof AsyncStorage, 'getItem' | 'setItem'>} [storage]
 * @returns {Promise<Set<string>>}
 */
export async function dismissPickedForYouKey(keyOrItem, storage = AsyncStorage) {
  const key =
    typeof keyOrItem === 'string' ? keyOrItem.trim() : watchlistEntryKey(keyOrItem);
  const current = await loadDismissedPickedKeys(storage);
  if (!key) return current;

  if (!current.has(key)) {
    current.add(key);
    if (storage) dismissedCacheByStorage.set(storage, new Set(current));
    try {
      await storage.setItem(
        PICKED_FOR_YOU_DISMISSED_KEY,
        JSON.stringify(Array.from(current)),
      );
    } catch {
      // Ignore storage write errors; in-memory set still hides the item for this session.
    }
  }
  return new Set(current);
}

/**
 * Load a personalized "Picked for you" pool (up to 40 ranked items) driven
 * strictly by the user's Highly Recommend list, optionally scoped to
 * `mediaType: 'movie' | 'tv'`.
 *
 * - Normal opens & "See all": 0 network calls when the 24h cache is valid and
 *   Highly Recommend hasn't changed. Live exclusions are applied on every read.
 * - Cold load / Highly Recommend changed / Shuffle: fetches TMDB
 *   `/recommendations` for up to 12 sampled seeds (per media type) at
 *   concurrency 4, ranks by pure collaborative consensus, and persists to
 *   AsyncStorage.
 */
export async function loadPickedForYouPool(
  watchlist = [],
  {
    mediaType = null,
    forceShuffle = false,
    previousSeedKeys = [],
    now = Date.now(),
    storage = AsyncStorage,
  } = {},
) {
  const scope = mediaType === 'movie' || mediaType === 'tv' ? mediaType : 'all';
  const allSeeds = getHighlyRecommendSeeds(watchlist, mediaType);
  if (allSeeds.length === 0) {
    return { items: [], seedKeys: [], hasSeeds: false, fromCache: false };
  }

  const seedSignature = buildSeedSignature(allSeeds);
  const dismissedKeys = await loadDismissedPickedKeys(storage);

  // Fast path: check in-memory cache first to avoid AsyncStorage disk reads on
  // repeat opens / "See all" transitions.
  let cached = storage === AsyncStorage ? memoryCacheByScope.get(scope) || null : null;
  if (!cached || cached.seedSignature !== seedSignature) {
    cached = await loadPickedForYouCache(scope, storage);
    if (storage === AsyncStorage && cached && typeof cached === 'object') {
      memoryCacheByScope.set(scope, cached);
    }
  }

  if (!forceShuffle && isPickedForYouCacheValid(cached, seedSignature, now)) {
    const filtered = filterPickedForYouItems(cached.items, watchlist, dismissedKeys).filter(
      (item) => !mediaType || item.mediaType === mediaType,
    );
    if (filtered.length > 0) {
      return {
        items: filtered,
        seedKeys: cached.seedKeys || [],
        hasSeeds: true,
        fromCache: true,
      };
    }
  }

  const inFlightKey = `${scope}:${seedSignature}`;
  if (!forceShuffle && storage === AsyncStorage && inFlightByKey.has(inFlightKey)) {
    const shared = await inFlightByKey.get(inFlightKey);
    return {
      ...shared,
      items: filterPickedForYouItems(shared.items, watchlist, dismissedKeys).filter(
        (item) => !mediaType || item.mediaType === mediaType,
      ),
    };
  }

  const runFetch = async () => {
    const prevKeys =
      forceShuffle && previousSeedKeys.length > 0
        ? previousSeedKeys
        : forceShuffle && cached?.seedKeys?.length > 0
          ? cached.seedKeys
          : [];

    const seedLimit = mediaType ? PICKED_FOR_YOU_MEDIA_SEED_LIMIT : PICKED_FOR_YOU_SEED_LIMIT;
    const sampledSeeds = sampleDiverseSeeds(allSeeds, {
      limit: seedLimit,
      previousSeedKeys: prevKeys,
    });

    const seedResults = await fetchSeedRecommendationsBatch(sampledSeeds, {
      concurrency: PICKED_FOR_YOU_CONCURRENCY,
    });

    const excludedKeys = buildExcludedKeySet(watchlist);
    for (const key of dismissedKeys) {
      excludedKeys.add(key);
    }
    const rankedItems = rankCollaborativeRecommendations(seedResults, {
      excludedKeys,
      limit: PICKED_FOR_YOU_POOL_LIMIT,
      mediaType,
    });

    const seedKeys = sampledSeeds.map((s) => watchlistEntryKey(s)).filter(Boolean);

    if (rankedItems.length > 0) {
      const nextCache = {
        seedSignature,
        fetchedAt: now,
        seedKeys,
        items: rankedItems,
      };
      if (storage === AsyncStorage) {
        memoryCacheByScope.set(scope, nextCache);
      }
      await savePickedForYouCache(nextCache, scope, storage);
    }

    return {
      items: rankedItems,
      seedKeys,
      hasSeeds: true,
      fromCache: false,
    };
  };

  if (forceShuffle || storage !== AsyncStorage) {
    return runFetch();
  }

  const promise = runFetch().finally(() => {
    if (inFlightByKey.get(inFlightKey) === promise) {
      inFlightByKey.delete(inFlightKey);
    }
  });
  inFlightByKey.set(inFlightKey, promise);
  return promise;
}
