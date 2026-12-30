import { fetchTraktTrending } from './trakt.js';
import {
  discoverTitles,
  enrichTraktItems,
  fetchMovieTheatricalDetail,
  fetchNowPlayingCandidates,
  fetchNowPlayingMovies,
  fetchTmdbTrendingTitles,
  fetchTopMovieCollectionRows,
} from './tmdb.js';
import { fetchWikidataTheatricalBatch } from './wikidataTheatrical.js';
import {
  HOME_SPOTLIGHT_MAX,
  appendUniqueSpotlight,
  buildSyncHomeSpotlight,
  orderSpotlightCandidates,
} from './homeSpotlightCore.js';
import {
  NOW_PLAYING_REGION,
  RAIL_FULL_LIMIT,
  RAIL_LIMIT,
  dedupeRailItems,
  evaluateTheatricalCandidate,
  interleaveByTrendingRank,
  rankTheatricalItems,
  selectNowPlaying,
} from './searchRails.js';
import { resolveRatingValue } from './ratings.js';

export {
  HOME_SPOTLIGHT_MAX,
  buildBundledSpotlightSeed,
  mediaFilterToScope,
  orderSpotlightCandidates,
  shuffleArray,
} from './homeSpotlightCore.js';

export const HOME_RAIL_LIMIT = RAIL_LIMIT;
export const HOME_HERO_ROTATION_MS = 8000;
export const HOME_HERO_RESUME_DELAY_MS = 3200;
const RAIL_MEMORY_TTL_MS = 5 * 60 * 1000;
const RAIL_STORAGE_TTL_MS = 6 * 60 * 60 * 1000; // 6-hour SWR persistence
const RAIL_STORAGE_PREFIX = 'trova.homeRail.v1:';
const railMemoryCache = new Map();
const railInFlight = new Map();
let _asyncStorageResolved = false;
let _asyncStorageInstance = null;

async function getOptionalAsyncStorage() {
  if (_asyncStorageResolved) return _asyncStorageInstance;
  _asyncStorageResolved = true;
  try {
    const mod = await import('@react-native-async-storage/async-storage');
    const storage = mod?.default || mod;
    if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') {
      _asyncStorageInstance = storage;
    }
  } catch {
    _asyncStorageInstance = null;
  }
  return _asyncStorageInstance;
}

function hasRailItems(value) {
  return Array.isArray(value)
    ? value.length > 0
    : Array.isArray(value?.items) && value.items.length > 0;
}

async function readRailStorage(key) {
  try {
    const storage = await getOptionalAsyncStorage();
    if (!storage) return null;
    const raw = await storage.getItem(`${RAIL_STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.at !== 'number' || Date.now() - parsed.at >= RAIL_STORAGE_TTL_MS) {
      return null;
    }
    return hasRailItems(parsed.value) ? parsed.value : null;
  } catch {
    return null;
  }
}

function writeRailStorage(key, value) {
  if (!hasRailItems(value)) return;
  getOptionalAsyncStorage()
    .then((storage) => {
      if (!storage) return;
      return storage.setItem(`${RAIL_STORAGE_PREFIX}${key}`, JSON.stringify({ at: Date.now(), value }));
    })
    .catch(() => {});
}

async function mapWithConcurrency(items, limit, task) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await task(items[index]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

function getCachedRail(key) {
  const entry = railMemoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > RAIL_MEMORY_TTL_MS) {
    railMemoryCache.delete(key);
    return null;
  }
  return entry.value;
}

async function withRailCache(key, loader, { persist = false } = {}) {
  const hit = getCachedRail(key);
  if (hit) return hit;
  if (railInFlight.has(key)) return railInFlight.get(key);

  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      if (hasRailItems(value)) {
        railMemoryCache.set(key, { value, at: Date.now() });
        if (persist) writeRailStorage(key, value);
      }
      return value;
    })
    .finally(() => {
      if (railInFlight.get(key) === promise) {
        railInFlight.delete(key);
      }
    });

  railInFlight.set(key, promise);
  return promise;
}

async function withSwrRailCache(key, loader) {
  const hit = getCachedRail(key);
  if (hit) return hit;

  const stored = await readRailStorage(key);
  if (stored) {
    railMemoryCache.set(key, { value: stored, at: Date.now() });
    if (!railInFlight.has(key)) {
      const bgPromise = Promise.resolve()
        .then(loader)
        .then((fresh) => {
          if (hasRailItems(fresh)) {
            railMemoryCache.set(key, { value: fresh, at: Date.now() });
            writeRailStorage(key, fresh);
          }
          return fresh;
        })
        .catch(() => stored)
        .finally(() => {
          if (railInFlight.get(key) === bgPromise) {
            railInFlight.delete(key);
          }
        });
      railInFlight.set(key, bgPromise);
    }
    return stored;
  }

  return withRailCache(key, loader, { persist: true });
}

export const HOME_SPOTLIGHT_SCOPES = ['all', 'movie', 'tv'];

/** Curated genre rails — one Movie + one TV rail per popular TMDb genre, English‑first. */
export const HOME_TMDB_RAILS = [
  {
    id: 'action_movies',
    title: 'Action movies',
    mediaType: 'movie',
    genreIds: [28],
    languageCodes: ['en'],
  },
  {
    id: 'action_tv',
    title: 'Action & adventure TV',
    mediaType: 'tv',
    genreIds: [10759],
    languageCodes: ['en'],
  },
  {
    id: 'drama_movies',
    title: 'Drama movies',
    mediaType: 'movie',
    genreIds: [18],
    languageCodes: ['en'],
  },
  { id: 'drama_tv', title: 'Drama series', mediaType: 'tv', genreIds: [18], languageCodes: ['en'] },
  {
    id: 'comedy_movies',
    title: 'Comedy movies',
    mediaType: 'movie',
    genreIds: [35],
    languageCodes: ['en'],
  },
  {
    id: 'comedy_tv',
    title: 'Comedy series',
    mediaType: 'tv',
    genreIds: [35],
    languageCodes: ['en'],
  },
  {
    id: 'thriller_movies',
    title: 'Thriller movies',
    mediaType: 'movie',
    genreIds: [53],
    languageCodes: ['en'],
  },
  { id: 'crime_tv', title: 'Crime series', mediaType: 'tv', genreIds: [80], languageCodes: ['en'] },
  {
    id: 'scifi_movies',
    title: 'Sci‑Fi movies',
    mediaType: 'movie',
    genreIds: [878],
    languageCodes: ['en'],
  },
  {
    id: 'scifi_tv',
    title: 'Sci‑Fi & fantasy TV',
    mediaType: 'tv',
    genreIds: [10765],
    languageCodes: ['en'],
  },
  {
    id: 'horror_movies',
    title: 'Horror movies',
    mediaType: 'movie',
    genreIds: [27],
    languageCodes: ['en'],
  },
  {
    id: 'horror_tv',
    title: 'Horror & thriller TV',
    mediaType: 'tv',
    genreIds: [9648],
    languageCodes: ['en'],
  },
  {
    id: 'crime_movies',
    title: 'Crime movies',
    mediaType: 'movie',
    genreIds: [80],
    languageCodes: ['en'],
  },
  {
    id: 'mystery_tv',
    title: 'Mystery & thriller TV',
    mediaType: 'tv',
    genreIds: [10765, 9648],
    languageCodes: ['en'],
  },
];

function dedupeKey(item) {
  return `${item.mediaType || 'movie'}:${item.tmdbId}`;
}

function sortByTmdbRatingDesc(items) {
  return [...items].sort((a, b) => resolveRatingValue(b) - resolveRatingValue(a));
}

async function appendFromTraktAndDiscover(pool, seen, scope) {
  const mediaTypes = scope === 'all' ? ['movie', 'tv'] : [scope];

  if (pool.length < HOME_SPOTLIGHT_MAX) {
    const traktBatches = await Promise.all(
      mediaTypes.map(async (mediaType) => {
        try {
          const raw = await fetchTraktTrending(mediaType, 18);
          return await enrichTraktItems(raw);
        } catch {
          // Trakt enrichment is best-effort.
          return [];
        }
      }),
    );

    for (const enriched of traktBatches) {
      if (pool.length >= HOME_SPOTLIGHT_MAX) return pool;
      if (enriched.length > 0) {
        appendUniqueSpotlight(
          pool,
          seen,
          orderSpotlightCandidates(enriched, scope),
          HOME_SPOTLIGHT_MAX,
        );
      }
    }
  }

  if (pool.length < HOME_SPOTLIGHT_MAX) {
    const discoverBatches = await Promise.all(
      mediaTypes.map(async (mediaType) => {
        try {
          const { results } = await discoverTitles({
            mediaType,
            languageCodes: ['en'],
            sortBy: 'vote_average.desc',
            minVoteCount: 200,
            page: 1,
          });
          return results || [];
        } catch {
          // TMDB discover is best-effort.
          return [];
        }
      }),
    );

    for (const results of discoverBatches) {
      if (pool.length >= HOME_SPOTLIGHT_MAX) return pool;
      if (results.length > 0) {
        appendUniqueSpotlight(
          pool,
          seen,
          orderSpotlightCandidates(sortByTmdbRatingDesc(results), scope),
          HOME_SPOTLIGHT_MAX,
        );
      }
    }
  }

  return pool;
}

/**
 * Build up to HOME_SPOTLIGHT_MAX spotlight items for a scope:
 * Watch Next → Rewatch → IMDb Top 100 → Trakt → TMDB discover.
 *
 * @param {import('./types.js').WatchlistItem[]} watchlist
 * @param {'all' | 'movie' | 'tv'} [scope]
 */
export async function buildHomeSpotlight(watchlist = [], scope = 'all') {
  const seen = new Set();
  const pool = buildSyncHomeSpotlight(watchlist, scope);
  for (const it of pool) {
    seen.add(dedupeKey(it));
  }

  if (pool.length < HOME_SPOTLIGHT_MAX) {
    await appendFromTraktAndDiscover(pool, seen, scope);
  }

  return pool.slice(0, HOME_SPOTLIGHT_MAX);
}

/**
 * TMDb popularity for both media types, interleaved and poster-filtered — the
 * fallback that keeps the trending rail populated when Trakt is unavailable (it
 * 403s on some networks). Carries no watchers/rank, so the caller renders it
 * under a source-neutral header rather than claiming it came from Trakt.
 */
async function fetchTmdbPopularRail(limit) {
  return fetchTmdbTrendingTitles({ mediaType: 'all', timeWindow: 'week', limit });
}

/**
 * The trending rail, resolved to `{ items, source }`.
 *
 * Trakt is tried first — its movie + TV lists interleaved by Trakt's own rank
 * and enriched (the enrichment is deliberately the *last* step and runs over a
 * small buffer, so a poster-less item never costs a detail request). But Trakt
 * 403s on some networks, and an empty Trakt rail used to mean an empty section;
 * so on a Trakt failure *or* an empty Trakt result we cascade to TMDb
 * trending titles (with talk shows, news, and soaps excluded on the TV side).
 * The `source` lets the caller drop the Trakt-only chrome (rank, live-watcher
 * badge) when the data isn't actually Trakt's.
 */
export async function fetchHomeTraktTrendingRail(limit = HOME_RAIL_LIMIT) {
  return withSwrRailCache(`trakt-trending:${limit}`, async () => {
    // A couple spare per side absorbs the items that turn out to have no poster.
    const perSide = Math.ceil(limit / 2) + 2;
    try {
      const [moviesRaw, tvRaw] = await Promise.all([
        fetchTraktTrending('movie', perSide),
        fetchTraktTrending('tv', perSide),
      ]);
      const ordered = dedupeRailItems(interleaveByTrendingRank(moviesRaw || [], tvRaw || []));
      const enriched = await enrichTraktItems(ordered.slice(0, limit + 4));
      const items = enriched.filter((item) => item.posterUrl).slice(0, limit);
      if (items.length > 0) return { items, source: 'trakt' };
      // Trakt answered but nothing was usable → fall through to TMDb trending.
    } catch {
      // Trakt failed (commonly 403) → TMDb trending keeps the rail alive.
    }

    const items = await fetchTmdbPopularRail(limit);
    if (items.length === 0) {
      // Both sources dry (TMDb is the app's primary API, so this is a hard
      // outage): surface the error/retry state rather than a silent empty rail.
      throw new Error('Trending is unavailable right now.');
    }
    return { items, source: 'tmdb' };
  });
}

export async function fetchHomeTmdbRail(def) {
  const cacheKey = `tmdb-rail:${def.id || def.mediaType}:${(def.genreIds || []).join(',')}:${(def.languageCodes || []).join(',')}`;
  return withRailCache(cacheKey, async () => {
    const { results } = await discoverTitles({
      mediaType: def.mediaType,
      genreIds: def.genreIds,
      languageCodes: def.languageCodes || [],
      sortBy: 'vote_average.desc',
      minVoteCount: 200,
      page: 1,
    });
    return sortByTmdbRatingDesc(results).slice(0, HOME_RAIL_LIMIT);
  });
}

/**
 * Theatrical listings for {@link NOW_PLAYING_REGION}.
 *
 * Verifies that each title has a genuine, normal/long wide theatrical release
 * (using TMDb US release types/dates and watch providers) and cross-checks with
 * Wikidata (MPA certificate, studio theatrical distributor, budget/box office)
 * while excluding streaming-only originals (Netflix, Apple TV+, etc.), short windows,
 * and catalog re-releases.
 */
export async function fetchHomeNowPlayingRail(limit = RAIL_LIMIT, region = NOW_PLAYING_REGION) {
  const resolvedRegion =
    typeof region === 'string' && region.trim()
      ? region.trim().toUpperCase()
      : NOW_PLAYING_REGION;
  return withSwrRailCache(`now-playing:${resolvedRegion}:${limit}`, async () => {
    try {
      const candidates = await fetchNowPlayingCandidates({ region: resolvedRegion });
      if (!candidates || candidates.length === 0) {
        return [];
      }

      // Cap evaluation pool to 20 and throttle TMDb detail calls to concurrency 4
      // so cold-start doesn't saturate `tmdbLimiter` and starve interactive taps.
      const evalPool = candidates.slice(0, 20);
      const tmdbIds = evalPool.map((c) => c.tmdbId);

      // Parallel: Wikidata batch + throttled TMDB detailed release/watch metadata
      const [wikidataMap, tmdbDetails] = await Promise.all([
        fetchWikidataTheatricalBatch(tmdbIds).catch(() => new Map()),
        mapWithConcurrency(evalPool, 4, (c) =>
          fetchMovieTheatricalDetail(c.tmdbId).catch(() => null),
        ),
      ]);

      const verifiedItems = [];
      for (let i = 0; i < evalPool.length; i++) {
        const candidate = evalPool[i];
        const tmdbDetail = tmdbDetails[i];
        if (!tmdbDetail) continue;

        const wikidataDetail = wikidataMap.get(String(candidate.tmdbId)) || {};
        const evalResult = evaluateTheatricalCandidate(candidate, tmdbDetail, wikidataDetail, {
          region: resolvedRegion,
        });

        if (evalResult.passed) {
          verifiedItems.push({
            ...candidate,
            usWideDate: evalResult.usWideDate,
            earliestDigitalDate: evalResult.earliestDigitalDate,
            windowDays: evalResult.windowDays,
            inExclusiveTheatricalWindow: evalResult.inExclusiveTheatricalWindow,
            budget: evalResult.budget,
            revenue: evalResult.revenue,
            mpaCert: evalResult.mpaCert,
          });
        }
      }

      if (verifiedItems.length > 0) {
        return rankTheatricalItems(verifiedItems, limit);
      }

      // Safe fallback if verified pool is empty (e.g. unexpected sparse network data)
      return selectNowPlaying(candidates, limit);
    } catch {
      // If pipeline encounters an unexpected error, fall back gracefully
      const fallback = await fetchNowPlayingMovies({ region: resolvedRegion }).catch(() => []);
      return selectNowPlaying(fallback, limit);
    }
  });
}

export async function fetchHomeCollectionRows() {
  return fetchTopMovieCollectionRows(20);
}

/**
 * The full list behind a rail's "See all". Same ordering rules as the rail —
 * it is the same list, just deeper — so the first ten entries match what the
 * user just tapped past.
 *
 * @param {'trakt-trending' | 'now-playing'} railId
 * @param {number} [limit]
 * @param {{ region?: string | null }} [options]
 */
export async function fetchSearchRailFull(railId, limit = RAIL_FULL_LIMIT, options = {}) {
  if (railId === 'now-playing') {
    return fetchHomeNowPlayingRail(limit, options?.region || NOW_PLAYING_REGION);
  }
  return fetchHomeTraktTrendingRail(limit);
}
