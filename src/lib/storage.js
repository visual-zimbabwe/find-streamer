// @ts-check
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  IMDB_TOP_100_COLLECTION_IDS,
  isDefaultSeededItem,
  normalizeWatchlistCollections,
  normalizeWatchlistItems,
} from './watchlistModel.js';

/** @typedef {import('./types.js').WatchlistItem} WatchlistItem */
/** @typedef {import('./types.js').WatchlistCollection} WatchlistCollection */

const KEYS = {
  recentViewed: 'find-streamer/recent-viewed',
  watchlist: 'find-streamer/watchlist',
  watchlistChunks: 'find-streamer/watchlist/chunks',
  watchlistChunk: 'find-streamer/watchlist/chunk',
  watchlistChunkOrder: 'find-streamer/watchlist/chunk-order',
  watchlistCollections: 'find-streamer/watchlist/collections',
  watchlistRecentDestinations: 'find-streamer/watchlist/recent-destinations',
  defaultWatchlistSeeded: 'find-streamer/default-watchlist-seeded',
  watchlistImdbMigrated: 'find-streamer/watchlist-imdb-migrated',
  homeSpotlightCache: 'find-streamer/home-spotlight-cache',
  railSortPrefs: 'find-streamer/rail-sort-prefs',
  pickedForYouCache: 'find-streamer/picked-for-you-cache',
};

const EMPTY_HOME_SPOTLIGHT_CACHE = { all: [], movie: [], tv: [] };

function normalizeHomeSpotlightCache(raw) {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_HOME_SPOTLIGHT_CACHE };
  return {
    all: Array.isArray(raw.all) ? raw.all : [],
    movie: Array.isArray(raw.movie) ? raw.movie : [],
    tv: Array.isArray(raw.tv) ? raw.tv : [],
  };
}

const WATCHLIST_CHUNK_SIZE = 25;
const WATCHLIST_CHUNK_ORDER_TAIL = 'tail';
const WATCHLIST_SYNOPSIS_STORAGE_MAX = 480;

/** @type {Promise<unknown>} */
let watchlistSaveChain = Promise.resolve();

/** @type {WeakMap<object, Map<string, string | null>>} */
const warmCacheByStorage = new WeakMap();
/** @type {WeakMap<object, Promise<Map<string, string | null>>>} */
const warmPromiseByStorage = new WeakMap();
/** @type {WeakMap<object, Map<string, string>>} */
const lastWatchlistChunkByStorage = new WeakMap();
/** @type {WeakSet<object>} */
const legacyWatchlistClearedByStorage = new WeakSet();

const STARTUP_WARM_KEYS = [
  KEYS.recentViewed,
  KEYS.watchlistChunks,
  KEYS.watchlistChunkOrder,
  KEYS.watchlistCollections,
  KEYS.watchlistRecentDestinations,
  KEYS.watchlistImdbMigrated,
  KEYS.homeSpotlightCache,
  KEYS.railSortPrefs,
];

function getWatchlistChunkCache(storage) {
  let cache = lastWatchlistChunkByStorage.get(storage);
  if (!cache) {
    cache = new Map();
    lastWatchlistChunkByStorage.set(storage, cache);
  }
  return cache;
}

/**
 * Batch initial startup AsyncStorage reads into a single `multiGet` call.
 * Subsequent first reads for those keys consume from the warm map.
 */
export async function warmStorageCache(storage = AsyncStorage) {
  if (warmCacheByStorage.has(storage)) {
    return warmCacheByStorage.get(storage);
  }
  if (warmPromiseByStorage.has(storage)) {
    return warmPromiseByStorage.get(storage);
  }
  const promise = getMany(storage, STARTUP_WARM_KEYS)
    .then((rows) => {
      const map = new Map();
      for (const [key, value] of rows || []) {
        map.set(key, value ?? null);
      }
      warmCacheByStorage.set(storage, map);
      return map;
    })
    .catch(() => new Map())
    .finally(() => {
      warmPromiseByStorage.delete(storage);
    });
  warmPromiseByStorage.set(storage, promise);
  return promise;
}

async function readItem(storage, key) {
  if (warmPromiseByStorage.has(storage)) {
    await warmPromiseByStorage.get(storage);
  }
  const warm = warmCacheByStorage.get(storage);
  if (warm && warm.has(key)) {
    const value = warm.get(key);
    warm.delete(key);
    return value;
  }
  return storage.getItem(key);
}

function compactWatchlistRowForStorage(item) {
  if (!item) return item;
  const compact = { ...item };
  delete compact.backdropUrl;
  const synopsis = compact.synopsis;
  if (typeof synopsis === 'string' && synopsis.length > WATCHLIST_SYNOPSIS_STORAGE_MAX) {
    compact.synopsis = synopsis.slice(0, WATCHLIST_SYNOPSIS_STORAGE_MAX);
  }
  return compact;
}

function watchlistChunkKey(index) {
  return `${KEYS.watchlistChunk}/${index}`;
}

async function getMany(storage, keys) {
  if (typeof storage.multiGet === 'function') {
    return storage.multiGet(keys);
  }

  return Promise.all(keys.map(async (key) => [key, await storage.getItem(key)]));
}

async function setMany(storage, entries) {
  if (typeof storage.multiSet === 'function') {
    await storage.multiSet(entries);
    return;
  }

  await Promise.all(entries.map(([key, value]) => storage.setItem(key, value)));
}

async function removeMany(storage, keys) {
  if (keys.length === 0) return;

  if (typeof storage.multiRemove === 'function') {
    await storage.multiRemove(keys);
    return;
  }

  if (typeof storage.removeItem === 'function') {
    await Promise.all(keys.map((key) => storage.removeItem(key)));
  }
}

async function loadChunkedWatchlist(storage) {
  const rawChunkCount = await readItem(storage, KEYS.watchlistChunks);
  if (rawChunkCount == null) return null;

  const chunkCount = Number.parseInt(rawChunkCount, 10);
  if (!Number.isInteger(chunkCount) || chunkCount < 0) return null;

  const chunkOrder = await readItem(storage, KEYS.watchlistChunkOrder);
  const isTailOrder = chunkOrder === WATCHLIST_CHUNK_ORDER_TAIL;

  const chunkCache = getWatchlistChunkCache(storage);
  chunkCache.set(KEYS.watchlistChunks, String(chunkCount));
  if (isTailOrder) {
    chunkCache.set(KEYS.watchlistChunkOrder, WATCHLIST_CHUNK_ORDER_TAIL);
  }
  if (chunkCount === 0) return [];

  const chunkKeys = Array.from({ length: chunkCount }, (_, index) => watchlistChunkKey(index));
  const rows = await getMany(storage, chunkKeys);
  const items = [];

  for (const [key, value] of rows) {
    if (!value) continue;
    chunkCache.set(key, value);
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) continue;
    items.push(...parsed);
  }

  if (isTailOrder) {
    items.reverse();
  }

  return normalizeWatchlistItems(items);
}

function isOnlyImdbCollectionMembership(collectionIds) {
  const ids = Array.isArray(collectionIds) ? collectionIds : [];
  if (ids.length === 0) return true;
  return ids.every((id) => IMDB_TOP_100_COLLECTION_IDS.has(id));
}

function stripImdbCollectionIds(collectionIds) {
  return (collectionIds || []).filter((id) => !IMDB_TOP_100_COLLECTION_IDS.has(id));
}

function shouldRemoveDefaultSeededRow(item) {
  return (
    isDefaultSeededItem(item) &&
    item.status === 'saved' &&
    isOnlyImdbCollectionMembership(item.collectionIds)
  );
}

async function migrateImdbFromPersistedWatchlist(items, storage) {
  const migratedFlag = await readItem(storage, KEYS.watchlistImdbMigrated);
  if (migratedFlag === 'true') {
    return normalizeWatchlistItems(items);
  }

  let changed = false;
  const kept = [];

  for (const rawItem of items) {
    if (shouldRemoveDefaultSeededRow(rawItem)) {
      changed = true;
      continue;
    }

    const strippedIds = stripImdbCollectionIds(rawItem.collectionIds);
    if (strippedIds.length !== (rawItem.collectionIds || []).length) {
      changed = true;
      kept.push({ ...rawItem, collectionIds: strippedIds });
    } else {
      kept.push(rawItem);
    }
  }

  const normalized = normalizeWatchlistItems(kept);
  await storage.setItem(KEYS.watchlistImdbMigrated, 'true');

  if (changed) {
    await writeWatchlistToStorage(normalized, storage);
  }

  return normalized;
}

export async function loadRecentViewed(storage = AsyncStorage) {
  const raw = await readItem(storage, KEYS.recentViewed);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item?.tmdbId && item?.title && item?.mediaType);
  } catch {
    return [];
  }
}

export async function saveRecentViewed(items) {
  const uniqueItems = [];
  const seen = new Set();
  (items || []).forEach((item) => {
    const key = `${item.mediaType}:${item.tmdbId}`;
    if (!item?.tmdbId || !item?.title || seen.has(key)) return;
    seen.add(key);
    uniqueItems.push({
      mediaType: item.mediaType,
      tmdbId: item.tmdbId,
      title: item.title,
      year: item.year || 'N/A',
      posterUrl: item.posterUrl || null,
      backdropUrl: item.backdropUrl || null,
      synopsis: item.synopsis || 'No synopsis available.',
      rating: item.rating || 'N/A',
      ratingValue: item.ratingValue || 0,
    });
  });
  await AsyncStorage.setItem(KEYS.recentViewed, JSON.stringify(uniqueItems.slice(0, 8)));
}

export async function loadWatchlistCollections(storage = AsyncStorage) {
  try {
    const raw = await readItem(storage, KEYS.watchlistCollections);
    if (!raw) return [];
    return normalizeWatchlistCollections(JSON.parse(raw));
  } catch {
    return [];
  }
}

export async function saveWatchlistCollections(collections, storage = AsyncStorage) {
  const normalized = normalizeWatchlistCollections(collections);
  await storage.setItem(KEYS.watchlistCollections, JSON.stringify(normalized));
  return normalized;
}

const RECENT_DESTINATIONS_MAX = 4;

/**
 * Most-recently-used collection ids for the save sheet's "Recent" quick-pick
 * row. Newest first; capped. Returns [] on any parse/shape problem.
 * @returns {Promise<string[]>}
 */
export async function loadRecentDestinations(storage = AsyncStorage) {
  try {
    const raw = await readItem(storage, KEYS.watchlistRecentDestinations);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id) => typeof id === 'string' && id.trim())
      .slice(0, RECENT_DESTINATIONS_MAX);
  } catch {
    return [];
  }
}

export async function saveRecentDestinations(ids, storage = AsyncStorage) {
  const clean = (Array.isArray(ids) ? ids : [])
    .filter((id) => typeof id === 'string' && id.trim())
    .slice(0, RECENT_DESTINATIONS_MAX);
  await storage.setItem(KEYS.watchlistRecentDestinations, JSON.stringify(clean));
  return clean;
}

export async function loadWatchlist(storage = AsyncStorage) {
  let loaded = [];

  try {
    const chunked = await loadChunkedWatchlist(storage);
    if (chunked !== null) {
      loaded = chunked;
    } else {
      const raw = await storage.getItem(KEYS.watchlist);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          loaded = normalizeWatchlistItems(parsed);
        }
      }
    }
  } catch {
    return [];
  }

  try {
    return await migrateImdbFromPersistedWatchlist(loaded, storage);
  } catch {
    return normalizeWatchlistItems(loaded);
  }
}

async function writeWatchlistToStorage(items, storage) {
  const normalizedItems = normalizeWatchlistItems(items);
  const compactItems = normalizedItems.map(compactWatchlistRowForStorage);

  // Chunk oldest-first (from the tail) so prepending a new item only mutates
  // the single newest chunk instead of shifting every chunk boundary.
  const oldestFirst = [...compactItems].reverse();
  const chunks = [];
  for (let index = 0; index < oldestFirst.length; index += WATCHLIST_CHUNK_SIZE) {
    chunks.push(oldestFirst.slice(index, index + WATCHLIST_CHUNK_SIZE));
  }

  const chunkCache = getWatchlistChunkCache(storage);
  const cachedChunkCount = chunkCache.get(KEYS.watchlistChunks);
  const rawPreviousChunkCount =
    cachedChunkCount !== undefined
      ? cachedChunkCount
      : await storage.getItem(KEYS.watchlistChunks);
  const previousChunkCount = Number.parseInt(rawPreviousChunkCount || '', 10);
  const staleChunkKeys =
    Number.isInteger(previousChunkCount) && previousChunkCount > chunks.length
      ? Array.from({ length: previousChunkCount - chunks.length }, (_, offset) =>
          watchlistChunkKey(chunks.length + offset),
        )
      : [];

  /** @type {Array<[string, string]>} */
  const entries = [];
  /** @type {Array<[string, string]>} */
  const serializedChunks = [];
  for (let index = 0; index < chunks.length; index += 1) {
    const key = watchlistChunkKey(index);
    const serialized = JSON.stringify(chunks[index]);
    serializedChunks.push([key, serialized]);
    if (chunkCache.get(key) !== serialized) {
      entries.push([key, serialized]);
    }
  }

  const nextCountStr = String(chunks.length);
  if (chunkCache.get(KEYS.watchlistChunks) !== nextCountStr) {
    entries.push([KEYS.watchlistChunks, nextCountStr]);
  }
  if (chunkCache.get(KEYS.watchlistChunkOrder) !== WATCHLIST_CHUNK_ORDER_TAIL) {
    entries.push([KEYS.watchlistChunkOrder, WATCHLIST_CHUNK_ORDER_TAIL]);
  }
  if (chunkCache.get(KEYS.defaultWatchlistSeeded) !== 'true') {
    entries.push([KEYS.defaultWatchlistSeeded, 'true']);
  }

  if (entries.length > 0) {
    await setMany(storage, entries);
  }
  for (const [key, value] of serializedChunks) {
    chunkCache.set(key, value);
  }
  chunkCache.set(KEYS.watchlistChunks, nextCountStr);
  chunkCache.set(KEYS.watchlistChunkOrder, WATCHLIST_CHUNK_ORDER_TAIL);
  chunkCache.set(KEYS.defaultWatchlistSeeded, 'true');

  const keysToRemove = [...staleChunkKeys];
  const needsLegacyRemove = !legacyWatchlistClearedByStorage.has(storage);
  if (needsLegacyRemove) {
    keysToRemove.push(KEYS.watchlist);
  }
  if (keysToRemove.length > 0) {
    await removeMany(storage, keysToRemove);
    if (needsLegacyRemove) {
      legacyWatchlistClearedByStorage.add(storage);
    }
  }
  for (const staleKey of staleChunkKeys) {
    chunkCache.delete(staleKey);
  }

  return normalizedItems;
}

export async function saveWatchlist(items, storage = AsyncStorage) {
  const task = watchlistSaveChain.then(() => writeWatchlistToStorage(items, storage));
  watchlistSaveChain = task.catch(() => {});
  return task;
}

export async function loadHomeSpotlightCache(storage = AsyncStorage) {
  try {
    const raw = await readItem(storage, KEYS.homeSpotlightCache);
    if (!raw) return { ...EMPTY_HOME_SPOTLIGHT_CACHE };
    return normalizeHomeSpotlightCache(JSON.parse(raw));
  } catch {
    return { ...EMPTY_HOME_SPOTLIGHT_CACHE };
  }
}

export async function saveHomeSpotlightCache(cache, storage = AsyncStorage) {
  await storage.setItem(
    KEYS.homeSpotlightCache,
    JSON.stringify(normalizeHomeSpotlightCache(cache)),
  );
}

export async function loadRailSortPrefs(storage = AsyncStorage) {
  try {
    const raw = await readItem(storage, KEYS.railSortPrefs);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
    return {};
  } catch {
    return {};
  }
}

export async function saveRailSortPrefs(prefs, storage = AsyncStorage) {
  try {
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return;
    await storage.setItem(KEYS.railSortPrefs, JSON.stringify(prefs));
  } catch {
    // Ignore storage write errors
  }
}

function pickedForYouCacheKey(scope = 'all') {
  if (scope === 'movie' || scope === 'tv') {
    return `${KEYS.pickedForYouCache}/${scope}`;
  }
  return KEYS.pickedForYouCache;
}

export async function loadPickedForYouCache(scope = 'all', storage = AsyncStorage) {
  try {
    const raw = await storage.getItem(pickedForYouCacheKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return {
      seedSignature: typeof parsed.seedSignature === 'string' ? parsed.seedSignature : '',
      fetchedAt: Number(parsed.fetchedAt) || 0,
      seedKeys: Array.isArray(parsed.seedKeys) ? parsed.seedKeys : [],
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return null;
  }
}

export async function savePickedForYouCache(cache, scope = 'all', storage = AsyncStorage) {
  try {
    if (!cache || typeof cache !== 'object') return;
    await storage.setItem(pickedForYouCacheKey(scope), JSON.stringify(cache));
  } catch {
    // Ignore storage write errors
  }
}
