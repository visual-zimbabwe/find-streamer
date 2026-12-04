// @ts-check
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
  { mediaType = null, forceShuffle = false, previousSeedKeys = [], now = Date.now() } = {},
) {
  const scope = mediaType === 'movie' || mediaType === 'tv' ? mediaType : 'all';
  const allSeeds = getHighlyRecommendSeeds(watchlist, mediaType);
  if (allSeeds.length === 0) {
    return { items: [], seedKeys: [], hasSeeds: false, fromCache: false };
  }

  const seedSignature = buildSeedSignature(allSeeds);
  const cached = await loadPickedForYouCache(scope);

  if (!forceShuffle && isPickedForYouCacheValid(cached, seedSignature, now)) {
    const filtered = filterPickedForYouItems(cached.items, watchlist).filter(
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
  const rankedItems = rankCollaborativeRecommendations(seedResults, {
    excludedKeys,
    limit: PICKED_FOR_YOU_POOL_LIMIT,
    mediaType,
  });

  const seedKeys = sampledSeeds.map((s) => watchlistEntryKey(s)).filter(Boolean);

  if (rankedItems.length > 0) {
    await savePickedForYouCache(
      {
        seedSignature,
        fetchedAt: now,
        seedKeys,
        items: rankedItems,
      },
      scope,
    );
  }

  return {
    items: rankedItems,
    seedKeys,
    hasSeeds: true,
    fromCache: false,
  };
}
