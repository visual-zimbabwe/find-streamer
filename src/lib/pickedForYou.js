// @ts-check
import {
  HIGHLY_RECOMMEND_COLLECTION_ID,
  IMDB_TOP_100_COLLECTION_IDS,
  isDefaultSeededItem,
  itemInCollection,
  watchlistEntryKey,
} from './watchlistModel.js';
import { RAIL_FULL_LIMIT, RAIL_LIMIT } from './searchRails.js';

export const PICKED_FOR_YOU_RAIL_ID = 'picked-for-you';
export const PICKED_FOR_YOU_MOVIES_RAIL_ID = 'picked-for-you-movies';
export const PICKED_FOR_YOU_TV_RAIL_ID = 'picked-for-you-tv';
export const PICKED_FOR_YOU_SEED_LIMIT = 15;
export const PICKED_FOR_YOU_MEDIA_SEED_LIMIT = 12;
export const PICKED_FOR_YOU_CONCURRENCY = 4;

export function getPickedForYouMediaType(railId) {
  if (railId === PICKED_FOR_YOU_MOVIES_RAIL_ID) return 'movie';
  if (railId === PICKED_FOR_YOU_TV_RAIL_ID) return 'tv';
  return null;
}

export function isPickedForYouRailId(railId) {
  return (
    railId === PICKED_FOR_YOU_RAIL_ID ||
    railId === PICKED_FOR_YOU_MOVIES_RAIL_ID ||
    railId === PICKED_FOR_YOU_TV_RAIL_ID
  );
}
export const PICKED_FOR_YOU_RAIL_LIMIT = RAIL_LIMIT;
export const PICKED_FOR_YOU_POOL_LIMIT = RAIL_FULL_LIMIT;
export const PICKED_FOR_YOU_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const PICKED_FOR_YOU_MIN_VOTES = 50;
export const PICKED_FOR_YOU_MIN_RATING = 6.0;
export const PICKED_FOR_YOU_FALLBACK_MIN_VOTES = 10;

function isHighlyRecommendItem(item) {
  if (!item) return false;
  if (item.status === 'dropped') return false;
  return (
    itemInCollection(item, HIGHLY_RECOMMEND_COLLECTION_ID) ||
    item.watchlistCategoryId === HIGHLY_RECOMMEND_COLLECTION_ID
  );
}

function itemTimestamp(item) {
  const raw = item?.updatedAt || item?.addedAt || 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

function shuffleArray(items, random = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Extract valid, deduplicated seed titles strictly from the user's
 * Highly Recommend list (excluding dropped items), optionally filtered by
 * mediaType ('movie' | 'tv').
 */
export function getHighlyRecommendSeeds(watchlist = [], mediaType = null) {
  if (!Array.isArray(watchlist) || watchlist.length === 0) return [];
  const seen = new Set();
  const seeds = [];

  for (const item of watchlist) {
    if (!isHighlyRecommendItem(item)) continue;
    const key = watchlistEntryKey(item);
    if (!key || seen.has(key)) continue;
    if (item.mediaType !== 'movie' && item.mediaType !== 'tv') continue;
    if (mediaType && item.mediaType !== mediaType) continue;
    seen.add(key);
    seeds.push(item);
  }

  return seeds;
}

/**
 * Stable signature of the user's Highly Recommend list so adding or removing
 * any favorite automatically invalidates the cached pool.
 */
export function buildSeedSignature(seeds = []) {
  return seeds
    .map((item) => watchlistEntryKey(item))
    .filter(Boolean)
    .sort()
    .join('|');
}

function isUntouchedDefaultStarter(item) {
  if (!item || !isDefaultSeededItem(item)) return false;
  if (item.status && item.status !== 'saved') return false;
  if (
    item.watchlistCategoryId &&
    !IMDB_TOP_100_COLLECTION_IDS.has(item.watchlistCategoryId)
  ) {
    return false;
  }
  const userCollections = Array.isArray(item.collectionIds)
    ? item.collectionIds.filter((id) => id && !IMDB_TOP_100_COLLECTION_IDS.has(id))
    : [];
  return userCollections.length === 0;
}

/**
 * Build the set of `mediaType:tmdbId` keys that should NOT appear in
 * "Picked for you": every title the user has saved or interacted with in any
 * personal watchlist (Watch Next, Maybe Later, Watched, Watching, Highly
 * Recommend, Rewatch, Removed, or custom collections).
 *
 * Only untouched pre-seeded IMDb Top 100 starter items remain eligible.
 */
export function buildExcludedKeySet(watchlist = []) {
  const excluded = new Set();
  if (!Array.isArray(watchlist)) return excluded;

  for (const item of watchlist) {
    if (!item) continue;
    const key = watchlistEntryKey(item);
    if (!key) continue;
    if (isUntouchedDefaultStarter(item)) continue;
    excluded.add(key);
  }

  return excluded;
}

/**
 * Sample up to `limit` diverse seeds from `Highly Recommend`:
 * - When shuffling (`previousSeedKeys.length > 0`), prioritizes seeds not used
 *   in the previous sample so each Shuffle produces fresh recommendations.
 * - Preserves proportional Movie / TV balance when both exist.
 * - On initial load (no `previousSeedKeys`), blends recent favorites (~1/3)
 *   with randomly sampled picks from the rest of the list.
 */
export function sampleDiverseSeeds(
  seeds = [],
  {
    limit = PICKED_FOR_YOU_SEED_LIMIT,
    previousSeedKeys = [],
    random = Math.random,
  } = {},
) {
  if (!Array.isArray(seeds) || seeds.length === 0 || limit <= 0) return [];
  if (seeds.length <= limit) return [...seeds];

  const prevSet = new Set(Array.isArray(previousSeedKeys) ? previousSeedKeys : []);
  const isShuffling = prevSet.size > 0;

  const pickFromPool = (pool, count) => {
    if (count <= 0 || pool.length === 0) return [];
    if (pool.length <= count) return [...pool];

    if (isShuffling) {
      const fresh = shuffleArray(
        pool.filter((item) => !prevSet.has(watchlistEntryKey(item))),
        random,
      );
      const reused = shuffleArray(
        pool.filter((item) => prevSet.has(watchlistEntryKey(item))),
        random,
      );
      return [...fresh, ...reused].slice(0, count);
    }

    // Initial load: take ~1/3 most recently added + random sample of the rest.
    const sortedByRecency = [...pool].sort((a, b) => itemTimestamp(b) - itemTimestamp(a));
    const recentCount = Math.min(Math.max(1, Math.floor(count / 3)), sortedByRecency.length);
    const recent = sortedByRecency.slice(0, recentCount);
    const rest = shuffleArray(sortedByRecency.slice(recentCount), random);
    return [...recent, ...rest].slice(0, count);
  };

  const movies = seeds.filter((s) => s.mediaType === 'movie');
  const shows = seeds.filter((s) => s.mediaType === 'tv');

  if (movies.length === 0 || shows.length === 0 || limit < 2) {
    return pickFromPool(seeds, limit);
  }

  const rawMovieQuota = Math.round((movies.length / seeds.length) * limit);
  const movieQuota = Math.min(movies.length, Math.max(1, Math.min(limit - 1, rawMovieQuota)));
  const showQuota = Math.min(shows.length, limit - movieQuota);
  const adjustedMovieQuota = Math.min(movies.length, limit - showQuota);

  return [
    ...pickFromPool(movies, adjustedMovieQuota),
    ...pickFromPool(shows, showQuota),
  ];
}

function normalizeCandidate(raw, fallbackMediaType) {
  if (!raw || raw.id == null) return null;
  if (!raw.poster_path) return null;
  const mediaType =
    raw.media_type === 'movie' || raw.media_type === 'tv' ? raw.media_type : fallbackMediaType;
  if (mediaType !== 'movie' && mediaType !== 'tv') return null;

  const title = (raw.title || raw.name || '').trim();
  if (!title) return null;

  const dateValue = raw.release_date || raw.first_air_date || '';
  const ratingValue = Number(raw.vote_average) || 0;
  const voteCount = Number(raw.vote_count) || 0;

  return {
    mediaType,
    tmdbId: raw.id,
    title,
    year: dateValue.length >= 4 ? dateValue.slice(0, 4) : 'N/A',
    synopsis: (raw.overview || '').trim() || 'No synopsis available.',
    posterUrl: `https://image.tmdb.org/t/p/w500${raw.poster_path}`,
    backdropUrl: raw.backdrop_path
      ? `https://image.tmdb.org/t/p/original${raw.backdrop_path}`
      : null,
    ratingValue,
    rating: ratingValue > 0 ? `${ratingValue.toFixed(1)}/10` : 'N/A',
    voteCount,
    popularity: Number(raw.popularity) || 0,
    genreIds: Array.isArray(raw.genre_ids) ? raw.genre_ids : [],
    originalLanguageCode: raw.original_language
      ? String(raw.original_language).toLowerCase().trim()
      : '',
  };
}

/**
 * Pure Collaborative Consensus ranking:
 * Aggregates TMDB `/recommendations` results across sampled Highly Recommend
 * seeds and ranks strictly by:
 *   1. Distinct seed consensus count (how many favorites recommended it)
 *   2. Combined TMDB recommendation rank bonus + TMDB rating
 *   3. TMDB rating & vote count tie-breakers
 *
 * No genre or language re-weighting — lets cross-genre surprises surface freely.
 */
export function rankCollaborativeRecommendations(
  seedResults = [],
  {
    excludedKeys = new Set(),
    limit = PICKED_FOR_YOU_POOL_LIMIT,
    minVotes = PICKED_FOR_YOU_MIN_VOTES,
    minRating = PICKED_FOR_YOU_MIN_RATING,
    mediaType = null,
  } = {},
) {
  if (!Array.isArray(seedResults) || seedResults.length === 0 || limit <= 0) return [];

  const buckets = new Map();

  for (const entry of seedResults) {
    const seed = entry?.seed;
    const results = Array.isArray(entry?.results) ? entry.results : [];
    const seedKey = watchlistEntryKey(seed);
    if (!seed || !seedKey) continue;
    const seedTitle = typeof seed.title === 'string' ? seed.title.trim() : '';

    results.forEach((raw, position) => {
      const candidate = normalizeCandidate(raw, seed.mediaType);
      if (!candidate) return;
      if (mediaType && candidate.mediaType !== mediaType) return;

      const key = `${candidate.mediaType}:${candidate.tmdbId}`;
      if (key === seedKey || excludedKeys.has(key)) return;

      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          item: candidate,
          seedKeys: new Set(),
          seedSources: [],
          rankBonusSum: 0,
        };
        buckets.set(key, bucket);
      }

      if (!bucket.seedKeys.has(seedKey)) {
        bucket.seedKeys.add(seedKey);
        bucket.rankBonusSum += 1 / (1 + position * 0.15);
        if (seedTitle) {
          bucket.seedSources.push({ title: seedTitle, position });
        }
      }
    });
  }

  const allEntries = Array.from(buckets.values());
  const sortEntries = (list) =>
    list.sort((a, b) => {
      const countDiff = b.seedKeys.size - a.seedKeys.size;
      if (countDiff !== 0) return countDiff;

      const scoreA = a.rankBonusSum * 1.5 + a.item.ratingValue * 0.6;
      const scoreB = b.rankBonusSum * 1.5 + b.item.ratingValue * 0.6;
      if (Math.abs(scoreB - scoreA) > 1e-6) return scoreB - scoreA;

      if (b.item.ratingValue !== a.item.ratingValue) {
        return b.item.ratingValue - a.item.ratingValue;
      }
      return b.item.voteCount - a.item.voteCount;
    });

  const primary = [];
  const fallback = [];

  for (const entry of allEntries) {
    if (entry.item.voteCount >= minVotes && entry.item.ratingValue >= minRating) {
      primary.push(entry);
    } else if (entry.item.voteCount >= PICKED_FOR_YOU_FALLBACK_MIN_VOTES) {
      fallback.push(entry);
    }
  }

  sortEntries(primary);
  sortEntries(fallback);

  return [...primary, ...fallback].slice(0, limit).map((entry) => {
    const becauseOf = [];
    const seenTitles = new Set();
    const sortedSources = [...entry.seedSources].sort((a, b) => a.position - b.position);
    for (const src of sortedSources) {
      if (!src.title || seenTitles.has(src.title)) continue;
      seenTitles.add(src.title);
      becauseOf.push(src.title);
      if (becauseOf.length >= 2) break;
    }
    return {
      ...entry.item,
      becauseOf,
    };
  });
}

/**
 * Live exclusion filter applied when reading cached or freshly fetched items,
 * so marking a title Watched/Removed or dismissing it hides it immediately
 * with 0 network calls.
 */
export function filterPickedForYouItems(items = [], watchlist = [], dismissedKeys = null) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const excluded = buildExcludedKeySet(watchlist);
  const dismissedSet =
    dismissedKeys instanceof Set
      ? dismissedKeys
      : Array.isArray(dismissedKeys)
        ? new Set(dismissedKeys)
        : null;
  return items.filter((item) => {
    const key = watchlistEntryKey(item);
    if (!key || excluded.has(key)) return false;
    if (dismissedSet && dismissedSet.has(key)) return false;
    return true;
  });
}

export function isPickedForYouCacheValid(cache, seedSignature, now = Date.now()) {
  if (!cache || typeof cache !== 'object') return false;
  if (!seedSignature || cache.seedSignature !== seedSignature) return false;
  if (!Array.isArray(cache.items) || cache.items.length === 0) return false;
  const fetchedAt = Number(cache.fetchedAt) || 0;
  if (fetchedAt <= 0) return false;
  return now - fetchedAt < PICKED_FOR_YOU_CACHE_TTL_MS;
}
