// Pure Home filter logic (Genre, Runtime, active facet counts & summaries).
// Zero React Native dependencies so it is fast and directly unit-testable.

import {
  RATING_MAX,
  RATING_MIN,
  formatRatingRange,
  formatRuntimeRange,
  formatSeasonsRange,
  formatTvStatus,
  formatYearRange,
  getTvStatusMode,
  matchesSeasonsRange,
  ratingHighFromFilters,
  ratingLowFromFilters,
} from './discoverRanges.js';
import { GENRE_STATE, reduceTriState } from './genreTriState.js';
import { resolveRatingValue } from './ratings.js';
import { resolveYearValue, sortRailItems } from './railSort.js';
import {
  getAvailableWatchlistLanguages,
  resolveLanguageLabel,
  watchlistEntryKey,
} from './watchlistModel.js';

export const TMDB_GENRE_LABELS = {
  // Movie genres
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Science Fiction',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  // TV-specific genres
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
};

export function resolveGenreLabel(genreId) {
  const num = Number(genreId);
  if (!Number.isFinite(num)) return null;
  return TMDB_GENRE_LABELS[num] || null;
}

export function isRuntimeFilterActive(minRuntime, maxRuntime) {
  const min = parseInt(minRuntime, 10);
  const max = parseInt(maxRuntime, 10);
  return (Number.isFinite(min) && min > 0) || (Number.isFinite(max) && max > 0);
}

export function isSeasonsFilterActive(minSeasons, maxSeasons) {
  const min = parseInt(minSeasons, 10);
  const max = parseInt(maxSeasons, 10);
  return (Number.isFinite(min) && min > 0) || (Number.isFinite(max) && max > 0);
}

export function isTvStatusFilterActive(tvStatus) {
  return getTvStatusMode(tvStatus) !== 'ANY';
}

export function isYearFilterActive(fromYear, toYear) {
  const from = parseInt(fromYear, 10);
  const to = parseInt(toYear, 10);
  return (Number.isFinite(from) && from >= 1800) || (Number.isFinite(to) && to >= 1800);
}

export function isRatingFilterActive(minRating, maxRating) {
  const low = ratingLowFromFilters(minRating);
  const high = ratingHighFromFilters(maxRating);
  return low > RATING_MIN || high < RATING_MAX;
}

/**
 * Auto-scope Home's mediaFilter when a media-specific filter is activated from
 * the unfiltered "All" (`null`) state:
 * - Activating Runtime while on `All` scopes Home to `'movie'`.
 * - Activating Seasons or Show Status while on `All` scopes Home to `'tv'`.
 * Already-scoped views or deactivating a filter leave `currentMediaFilter` unchanged.
 *
 * @param {'movie'|'tv'|null} currentMediaFilter
 * @param {'runtime'|'tv'} filterKind
 * @param {boolean} isNowActive
 * @returns {'movie'|'tv'|null}
 */
export function resolveHomeMediaFilterAutoScope(currentMediaFilter, filterKind, isNowActive) {
  if (!isNowActive || currentMediaFilter) return currentMediaFilter;
  if (filterKind === 'runtime') return 'movie';
  if (filterKind === 'tv') return 'tv';
  return currentMediaFilter;
}

const WATCHLIST_ITEM_STATUSES = new Set(['saved', 'watching', 'watched', 'dropped']);

/**
 * Normalize a TMDB TV series status string/code into 'returning' | 'ended' | null.
 * Deliberately ignores WatchlistItem statuses ('saved', 'watching', 'watched', 'dropped').
 */
export function normalizeTvSeriesStatus(rawStatus) {
  if (rawStatus == null) return null;
  const s = String(rawStatus).toLowerCase().trim();
  if (!s || WATCHLIST_ITEM_STATUSES.has(s)) return null;
  if (s === 'returning series' || s === 'returning' || s === '0' || s === 'in production') {
    return 'returning';
  }
  if (
    s === 'ended' ||
    s === 'ending' ||
    s === 'canceled' ||
    s === 'cancelled' ||
    s === '3' ||
    s === '4'
  ) {
    return 'ended';
  }
  return null;
}

function extractItemSeasonsCount(item, tvMetaMap = null) {
  if (!item) return null;
  const direct = item.numberOfSeasons ?? item.number_of_seasons;
  const directNum =
    typeof direct === 'number'
      ? direct
      : typeof direct === 'string' && direct.trim() !== ''
        ? Number(direct)
        : NaN;
  if (Number.isFinite(directNum) && directNum > 0) {
    return Math.round(directNum);
  }
  if (tvMetaMap) {
    const key = watchlistEntryKey(item);
    const cached = key ? tvMetaMap.get(key) : null;
    const cachedNum = cached?.numberOfSeasons;
    if (typeof cachedNum === 'number' && Number.isFinite(cachedNum) && cachedNum > 0) {
      return Math.round(cachedNum);
    }
  }
  return null;
}

function extractItemTvSeriesStatus(item, tvMetaMap = null) {
  if (!item) return null;
  const direct = normalizeTvSeriesStatus(
    item.seriesStatus ?? item.tvStatus ?? item.showStatus,
  );
  if (direct) return direct;
  if (tvMetaMap) {
    const key = watchlistEntryKey(item);
    const cached = key ? tvMetaMap.get(key) : null;
    const cachedNorm = normalizeTvSeriesStatus(cached?.seriesStatus);
    if (cachedNorm) return cachedNorm;
  }
  return normalizeTvSeriesStatus(item.status);
}

function extractItemGenreIds(item) {
  if (!item) return [];
  if (Array.isArray(item.genreIds)) {
    return item.genreIds.map((id) => Number(id)).filter((id) => Number.isFinite(id));
  }
  if (Array.isArray(item.genres)) {
    return item.genres
      .map((g) => Number(typeof g === 'object' && g !== null ? g.id : g))
      .filter((id) => Number.isFinite(id));
  }
  return [];
}

/**
 * Derive all distinct genres present in the given deduplicated items pool,
 * optionally scoped to `mediaFilter` ('movie' | 'tv' | null).
 * @param {Array<object>} items
 * @param {'movie'|'tv'|null} [mediaFilter]
 * @returns {Array<{ id: number, label: string, count: number }>}
 */
export function getAvailableHomeGenres(items = [], mediaFilter = null) {
  const seen = new Set();
  const counts = new Map();

  for (const item of items) {
    if (!item) continue;
    if (mediaFilter && item.mediaType !== mediaFilter) continue;
    const key = watchlistEntryKey(item);
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const genreIds = extractItemGenreIds(item);
    const perItemSeen = new Set();
    for (const id of genreIds) {
      if (perItemSeen.has(id)) continue;
      if (!TMDB_GENRE_LABELS[id]) continue;
      perItemSeen.add(id);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([id, count]) => ({
      id,
      label: TMDB_GENRE_LABELS[id],
      count,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function extractItemLanguageCode(item) {
  const raw =
    item?.originalLanguageCode || item?.original_language || item?.originalLanguage || '';
  return typeof raw === 'string' ? raw.toLowerCase().trim() : '';
}

/**
 * Derive all distinct original languages present across the user's active
 * watchlist collections and honors pool, properly scoped to `mediaFilter`
 * ('movie' | 'tv' | null) so Movies/Shows tabs never leak cross-media counts.
 *
 * @param {Array<object>} watchlist
 * @param {Array<object>} collections
 * @param {Array<object>} honorsPool
 * @param {'movie'|'tv'|null} [mediaFilter]
 * @returns {Array<{ code: string, label: string, count: number, isOther?: boolean }>}
 */
export function getAvailableHomeLanguages(
  watchlist = [],
  collections = [],
  honorsPool = [],
  mediaFilter = null,
) {
  const scopedWatchlist = mediaFilter
    ? (watchlist || []).filter((item) => item?.mediaType === mediaFilter)
    : watchlist || [];
  const base = getAvailableWatchlistLanguages(scopedWatchlist, collections);
  const byCode = new Map();
  let otherCount = 0;

  base.forEach((entry) => {
    if (entry.isOther || entry.code === 'other') {
      otherCount += entry.count || 0;
    } else if (entry.code) {
      byCode.set(entry.code, (byCode.get(entry.code) || 0) + (entry.count || 0));
    }
  });

  const seenKeys = new Set(scopedWatchlist.map(watchlistEntryKey).filter(Boolean));
  for (const item of honorsPool || []) {
    if (!item) continue;
    if (mediaFilter && item.mediaType !== mediaFilter) continue;
    const key = watchlistEntryKey(item);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const code = extractItemLanguageCode(item);
    if (!code) {
      otherCount += 1;
    } else {
      byCode.set(code, (byCode.get(code) || 0) + 1);
    }
  }

  const results = [];
  for (const [code, count] of byCode.entries()) {
    results.push({
      code,
      label: resolveLanguageLabel(code),
      count,
    });
  }
  results.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  if (otherCount > 0) {
    results.push({
      code: 'other',
      label: 'Other',
      count: otherCount,
      isOther: true,
    });
  }
  return results;
}

/**
 * Build the deduplicated pool of Home items (watchlist + honors) scoped to
 * `mediaFilter`, so Where-to-Watch availability scans and genre/count derivation
 * only touch titles visible under the current Movies / Shows / All view.
 *
 * @param {Array<object>} watchlist
 * @param {Array<object>} honorsPool
 * @param {'movie'|'tv'|null} [mediaFilter]
 * @returns {Array<object>}
 */
export function buildHomeWhereScopeItems(watchlist = [], honorsPool = [], mediaFilter = null) {
  const list = [];
  const seen = new Set();

  for (const item of watchlist || []) {
    if (!item) continue;
    if (mediaFilter && item.mediaType !== mediaFilter) continue;
    const key = watchlistEntryKey(item);
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    list.push(item);
  }

  for (const item of honorsPool || []) {
    if (!item) continue;
    if (mediaFilter && item.mediaType !== mediaFilter) continue;
    const key = watchlistEntryKey(item);
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    list.push(item);
  }

  return list;
}

export function triStateOf(value, includeList = [], excludeList = []) {
  if (Array.isArray(includeList) && includeList.includes(value)) return GENRE_STATE.INCLUDE;
  if (Array.isArray(excludeList) && excludeList.includes(value)) return GENRE_STATE.EXCLUDE;
  return GENRE_STATE.NEUTRAL;
}

/**
 * Pure tri-state transition for any Home filter facet (Genre, Language, Country, Service).
 * Tap: neutral ↔ include (and clears exclude → neutral).
 * Hold: any → exclude (and clears exclude → neutral).
 */
export function applyTriStateSelection(includeList = [], excludeList = [], value, gesture) {
  const current = triStateOf(value, includeList, excludeList);
  const next = reduceTriState(current, gesture);
  const nextInclude = includeList.filter((v) => v !== value);
  const nextExclude = excludeList.filter((v) => v !== value);
  if (next === GENRE_STATE.INCLUDE) nextInclude.push(value);
  if (next === GENRE_STATE.EXCLUDE) nextExclude.push(value);
  return { include: nextInclude, exclude: nextExclude, state: next };
}

/**
 * Multi-select tri-state match for genres.
 * When includes are set:
 * - `genreLogic === 'AND'` requires the item to match ALL included genres.
 * - `genreLogic === 'OR'` (default) requires the item to match at least one included genre.
 * When excludes are set, item must have none of the excluded genres.
 * @param {object} item
 * @param {number[]} includeGenreIds
 * @param {number[]} [excludeGenreIds]
 * @param {'OR'|'AND'} [genreLogic='OR']
 * @returns {boolean}
 */
export function matchesHomeGenreFilter(
  item,
  includeGenreIds = [],
  excludeGenreIds = [],
  genreLogic = 'OR',
) {
  const incIds = Array.isArray(includeGenreIds)
    ? includeGenreIds.map((id) => Number(id)).filter((id) => Number.isFinite(id))
    : [];
  const excIds = Array.isArray(excludeGenreIds)
    ? excludeGenreIds.map((id) => Number(id)).filter((id) => Number.isFinite(id))
    : [];
  const hasIncludes = incIds.length > 0;
  const hasExcludes = excIds.length > 0;
  if (!hasIncludes && !hasExcludes) return true;

  const itemGenres = extractItemGenreIds(item);

  if (hasIncludes) {
    if (itemGenres.length === 0) return false;
    if (genreLogic === 'AND' && incIds.length > 1) {
      if (!incIds.every((id) => itemGenres.includes(id))) return false;
    } else if (!itemGenres.some((id) => incIds.includes(id))) {
      return false;
    }
  }
  if (hasExcludes) {
    if (itemGenres.some((id) => excIds.includes(id))) return false;
  }
  return true;
}

/**
 * Resolve an item's release year first (year / releaseDate / firstAirDate)
 * before falling back to awardYear so Home Release Year filtering matches
 * actual release years on Global Cinema/TV Honors rails.
 */
function resolveReleaseYearValue(item) {
  if (!item || typeof item !== 'object') return 0;
  if (typeof item.year === 'number' && Number.isFinite(item.year)) {
    return item.year;
  }
  if (typeof item.year === 'string') {
    const match = item.year.match(/\b(19\d\d|20\d\d)\b/);
    if (match) return parseInt(match[1], 10);
  }
  const dateStr = item.releaseDate || item.firstAirDate;
  if (typeof dateStr === 'string') {
    const match = dateStr.match(/\b(19\d\d|20\d\d)\b/);
    if (match) return parseInt(match[1], 10);
  }
  return resolveYearValue(item);
}

/**
 * Release year filter for both movies and TV shows. When inactive, matches
 * everything. When active, items without a valid year are excluded and items
 * must fall within [fromYear, toYear] (inclusive).
 * @param {object} item
 * @param {string|number} [fromYear='']
 * @param {string|number} [toYear='']
 * @returns {boolean}
 */
export function matchesHomeYearFilter(item, fromYear = '', toYear = '') {
  if (!isYearFilterActive(fromYear, toYear)) return true;
  if (!item) return false;
  const year = resolveReleaseYearValue(item);
  if (!Number.isFinite(year) || year <= 0) return false;

  const from = parseInt(fromYear, 10);
  const to = parseInt(toYear, 10);
  if (Number.isFinite(from) && from >= 1800 && year < from) return false;
  if (Number.isFinite(to) && to >= 1800 && year > to) return false;
  return true;
}

/**
 * Rating filter (0.0–10.0) for both movies and TV shows. When inactive, matches
 * everything. When active, unrated items are excluded and ratings must fall
 * within [minRating, maxRating] (inclusive).
 * @param {object} item
 * @param {string|number} [minRating='']
 * @param {string|number} [maxRating='']
 * @returns {boolean}
 */
export function matchesHomeRatingFilter(item, minRating = '', maxRating = '') {
  if (!isRatingFilterActive(minRating, maxRating)) return true;
  if (!item) return false;
  let rating = resolveRatingValue(item);
  if (!Number.isFinite(rating) || rating <= 0) {
    const rawVote = item.voteAverage ?? item.vote_average;
    const voteNum = typeof rawVote === 'number' ? rawVote : Number(rawVote);
    if (Number.isFinite(voteNum) && voteNum > 0) rating = voteNum;
  }
  if (!Number.isFinite(rating) || rating <= 0) return false;

  const low = ratingLowFromFilters(minRating);
  const high = ratingHighFromFilters(maxRating);
  if (low > RATING_MIN && rating + 1e-6 < low) return false;
  if (high < RATING_MAX && rating - 1e-6 > high) return false;
  return true;
}

/**
 * Multi-select tri-state match for original language codes (including 'other').
 * @param {object} item
 * @param {string[]} includeLanguageCodes
 * @param {string[]} [excludeLanguageCodes]
 * @returns {boolean}
 */
export function matchesHomeLanguageFilter(
  item,
  includeLanguageCodes = [],
  excludeLanguageCodes = [],
) {
  const incCodes = Array.isArray(includeLanguageCodes)
    ? includeLanguageCodes.map((c) => String(c || '').toLowerCase().trim()).filter(Boolean)
    : [];
  const excCodes = Array.isArray(excludeLanguageCodes)
    ? excludeLanguageCodes.map((c) => String(c || '').toLowerCase().trim()).filter(Boolean)
    : [];
  const hasIncludes = incCodes.length > 0;
  const hasExcludes = excCodes.length > 0;
  if (!hasIncludes && !hasExcludes) return true;

  const code = extractItemLanguageCode(item) || 'other';

  if (hasIncludes && !incCodes.includes(code)) return false;
  if (hasExcludes && excCodes.includes(code)) return false;
  return true;
}

/**
 * Movies-only runtime filter. When inactive, matches everything.
 * When active, TV shows are excluded and movies must have a known runtime
 * within [minRuntime, maxRuntime].
 * @param {object} item
 * @param {string|number} minRuntime
 * @param {string|number} maxRuntime
 * @returns {boolean}
 */
export function matchesHomeRuntimeFilter(item, minRuntime = '', maxRuntime = '') {
  if (!isRuntimeFilterActive(minRuntime, maxRuntime)) return true;
  if (!item || item.mediaType !== 'movie') return false;
  const rawRt = item.runtime ?? item.runtimeMinutes;
  const rt =
    typeof rawRt === 'number'
      ? rawRt
      : typeof rawRt === 'string' && rawRt.trim() !== ''
        ? Number(rawRt)
        : NaN;
  if (!Number.isFinite(rt) || rt <= 0) return false;

  const min = parseInt(minRuntime, 10);
  const max = parseInt(maxRuntime, 10);
  if (Number.isFinite(min) && min > 0 && rt < min) return false;
  if (Number.isFinite(max) && max > 0 && rt > max) return false;
  return true;
}

/**
 * TV-only number-of-seasons filter. When inactive, matches everything.
 * When active, movies are excluded and TV shows must have a known season count
 * within [minSeasons, maxSeasons].
 * @param {object} item
 * @param {string|number} minSeasons
 * @param {string|number} maxSeasons
 * @param {Map<string, { numberOfSeasons?: number|null, seriesStatus?: string|null }> | null} [tvMetaMap]
 * @returns {boolean}
 */
export function matchesHomeSeasonsFilter(
  item,
  minSeasons = '',
  maxSeasons = '',
  tvMetaMap = null,
) {
  if (!isSeasonsFilterActive(minSeasons, maxSeasons)) return true;
  if (!item || item.mediaType !== 'tv') return false;
  const count = extractItemSeasonsCount(item, tvMetaMap);
  return matchesSeasonsRange(count, minSeasons, maxSeasons);
}

/**
 * TV-only show status filter (returning, ended, or any). When inactive, matches
 * everything. When active, movies are excluded and TV shows must match the
 * requested status.
 * @param {object} item
 * @param {string} tvStatus
 * @param {Map<string, { numberOfSeasons?: number|null, seriesStatus?: string|null }> | null} [tvMetaMap]
 * @returns {boolean}
 */
export function matchesHomeTvStatusFilter(item, tvStatus = '', tvMetaMap = null) {
  const mode = getTvStatusMode(tvStatus);
  if (mode === 'ANY') return true;
  if (!item || item.mediaType !== 'tv') return false;
  const normalized = extractItemTvSeriesStatus(item, tvMetaMap);
  if (mode === 'RETURNING') return normalized === 'returning';
  if (mode === 'ENDED') return normalized === 'ended';
  return true;
}

/**
 * Count how many Home filter facets are currently active.
 */
export function countActiveHomeFilters({
  genreIds = [],
  excludeGenreIds = [],
  fromYear = '',
  toYear = '',
  minRating = '',
  maxRating = '',
  minRuntime = '',
  maxRuntime = '',
  minSeasons = '',
  maxSeasons = '',
  tvStatus = '',
  language = null,
  includeLanguages = [],
  excludeLanguages = [],
  country = null,
  includeCountries = [],
  excludeCountries = [],
  serviceKey = null,
  includeServices = [],
  excludeServices = [],
} = {}) {
  let count = 0;
  if (
    (Array.isArray(genreIds) && genreIds.length > 0) ||
    (Array.isArray(excludeGenreIds) && excludeGenreIds.length > 0)
  ) {
    count += 1;
  }
  if (isYearFilterActive(fromYear, toYear)) count += 1;
  if (isRatingFilterActive(minRating, maxRating)) count += 1;
  if (isRuntimeFilterActive(minRuntime, maxRuntime)) count += 1;
  if (isSeasonsFilterActive(minSeasons, maxSeasons)) count += 1;
  if (isTvStatusFilterActive(tvStatus)) count += 1;
  if (
    language?.code ||
    (Array.isArray(includeLanguages) && includeLanguages.length > 0) ||
    (Array.isArray(excludeLanguages) && excludeLanguages.length > 0)
  ) {
    count += 1;
  }
  if (
    country?.code ||
    (Array.isArray(includeCountries) && includeCountries.length > 0) ||
    (Array.isArray(excludeCountries) && excludeCountries.length > 0)
  ) {
    count += 1;
  }
  if (
    serviceKey ||
    (Array.isArray(includeServices) && includeServices.length > 0) ||
    (Array.isArray(excludeServices) && excludeServices.length > 0)
  ) {
    count += 1;
  }
  return count;
}

function formatLabelList(labels = []) {
  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]}, ${labels[1]}`;
  return `${labels[0]} +${labels.length - 1}`;
}

export function formatTriStateSummary(includeLabels = [], excludeLabels = [], emptyLabel = 'All') {
  const parts = [];
  if (includeLabels.length > 0) {
    parts.push(formatLabelList(includeLabels));
  }
  if (excludeLabels.length > 0) {
    parts.push(`Not ${formatLabelList(excludeLabels)}`);
  }
  return parts.length > 0 ? parts.join(' · ') : emptyLabel;
}

export function formatHomeGenreSummary(genreIds = [], excludeGenreIds = [], genreLogic = 'OR') {
  const inc = (genreIds || []).map(resolveGenreLabel).filter(Boolean);
  const exc = (excludeGenreIds || []).map(resolveGenreLabel).filter(Boolean);
  if (inc.length === 0 && exc.length === 0) {
    if (genreIds.length > 0) return `${genreIds.length} selected`;
    return 'All genres';
  }
  if (genreLogic === 'AND' && inc.length > 1) {
    const incLabel =
      inc.length === 2 ? `${inc[0]} & ${inc[1]}` : `${inc[0]} +${inc.length - 1} (all)`;
    const parts = [incLabel];
    if (exc.length > 0) {
      parts.push(`Not ${formatLabelList(exc)}`);
    }
    return parts.join(' · ');
  }
  return formatTriStateSummary(inc, exc, 'All genres');
}

export function formatHomeYearSummary(fromYear = '', toYear = '') {
  if (!isYearFilterActive(fromYear, toYear)) return 'Any year';
  return formatYearRange(fromYear, toYear) || 'Any year';
}

export function formatHomeRatingSummary(minRating = '', maxRating = '') {
  if (!isRatingFilterActive(minRating, maxRating)) return 'Any rating';
  return formatRatingRange(minRating, maxRating) || 'Any rating';
}

export function formatHomeRuntimeSummary(minRuntime = '', maxRuntime = '') {
  if (!isRuntimeFilterActive(minRuntime, maxRuntime)) return 'Any runtime';
  return formatRuntimeRange(minRuntime, maxRuntime) || 'Any runtime';
}

export function formatHomeSeasonsSummary(minSeasons = '', maxSeasons = '') {
  if (!isSeasonsFilterActive(minSeasons, maxSeasons)) return 'Any seasons';
  return formatSeasonsRange(minSeasons, maxSeasons) || 'Any seasons';
}

export function formatHomeTvStatusSummary(tvStatus = '') {
  return formatTvStatus(tvStatus) || 'Any status';
}

export const HOME_TV_META_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const HOME_TV_META_CACHE_MAX_ENTRIES = 5000;

export function getFreshHomeTvMeta(cache, entryKey, now = Date.now()) {
  if (!cache || !entryKey) return null;
  const entry = cache[entryKey];
  if (!entry || typeof entry !== 'object') return null;
  if (typeof entry.fetchedAt !== 'number' || now - entry.fetchedAt > HOME_TV_META_TTL_MS) {
    return null;
  }
  return {
    numberOfSeasons:
      typeof entry.numberOfSeasons === 'number' && entry.numberOfSeasons > 0
        ? entry.numberOfSeasons
        : null,
    seriesStatus:
      typeof entry.seriesStatus === 'string' && entry.seriesStatus.trim()
        ? entry.seriesStatus.trim()
        : null,
  };
}

export function setHomeTvMetaEntry(cache, entryKey, meta, now = Date.now()) {
  if (!cache || !entryKey) return;
  cache[entryKey] = {
    numberOfSeasons:
      typeof meta?.numberOfSeasons === 'number' && meta.numberOfSeasons > 0
        ? Math.round(meta.numberOfSeasons)
        : null,
    seriesStatus:
      typeof meta?.seriesStatus === 'string' && meta.seriesStatus.trim()
        ? meta.seriesStatus.trim()
        : null,
    fetchedAt: now,
  };
  const keys = Object.keys(cache);
  if (keys.length > HOME_TV_META_CACHE_MAX_ENTRIES) {
    keys.sort((a, b) => (cache[a]?.fetchedAt || 0) - (cache[b]?.fetchedAt || 0));
    const excess = keys.length - HOME_TV_META_CACHE_MAX_ENTRIES;
    for (let i = 0; i < excess; i += 1) {
      delete cache[keys[i]];
    }
  }
}

/**
 * Resolve missing/stale TV metadata (numberOfSeasons + seriesStatus) for Home
 * TV items using an injectable fetcher and plain cache object. Pure & testable.
 */
export async function ensureHomeTvMetaForItems(
  items = [],
  {
    cache = {},
    fetchMeta,
    concurrency = 6,
    now = Date.now(),
    shouldContinue = () => true,
    onProgress,
  } = {},
) {
  const seen = new Set();
  const pending = [];

  for (const item of items || []) {
    if (!item || item.mediaType !== 'tv' || item.tmdbId == null) continue;
    const key = watchlistEntryKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const hasDirectSeasons = extractItemSeasonsCount(item) != null;
    const hasDirectStatus = extractItemTvSeriesStatus(item) != null;
    if (hasDirectSeasons && hasDirectStatus) continue;
    if (getFreshHomeTvMeta(cache, key, now)) continue;
    pending.push({ item, key });
  }

  const total = pending.length;
  let checked = 0;
  let fetched = 0;
  let failed = 0;

  if (total === 0 || typeof fetchMeta !== 'function') {
    onProgress?.({ checked: 0, total: 0 });
    return { checked: 0, fetched: 0, failed: 0 };
  }

  let nextIdx = 0;
  const workerCount = Math.min(Math.max(1, concurrency), total);

  async function worker() {
    while (nextIdx < total) {
      if (!shouldContinue()) return;
      const current = pending[nextIdx];
      nextIdx += 1;
      try {
        const meta = await fetchMeta('tv', current.item.tmdbId);
        if (!shouldContinue()) return;
        if (meta) {
          setHomeTvMetaEntry(cache, current.key, meta, Date.now());
          fetched += 1;
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      } finally {
        checked += 1;
        onProgress?.({ checked, total });
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { checked, fetched, failed };
}

const BAYESIAN_PRIOR_VOTES = 100;
const BAYESIAN_PRIOR_MEAN = 6.5;

/**
 * Bayesian credibility-adjusted rating score for ranking filtered Home rails
 * and Hero candidates. Prevents obscure 1-vote 10.0 entries (e.g. unverified
 * festival shorts) from outranking widely acclaimed films like Parasite or
 * The Godfather, while keeping unrated (0) items at the bottom.
 *
 * @param {object} item
 * @returns {number}
 */
export function resolveCredibleRatingScore(item) {
  const rating = resolveRatingValue(item);
  if (rating <= 0) return 0;

  const rawVotes = item?.voteCount ?? item?.vote_count;
  const votes = typeof rawVotes === 'number' ? rawVotes : Number(rawVotes);
  if (Number.isFinite(votes) && votes >= 0) {
    return (
      (votes / (votes + BAYESIAN_PRIOR_VOTES)) * rating +
      (BAYESIAN_PRIOR_VOTES / (votes + BAYESIAN_PRIOR_VOTES)) * BAYESIAN_PRIOR_MEAN
    );
  }

  // When voteCount is absent (legacy watchlist entries), trust normal ratings
  // up to 9.5 and gently dampen implausible >9.5 outliers.
  return rating > 9.5 ? 7.0 : rating;
}

/**
 * Sort filtered rail items: delegates 'year' mode directly to `sortRailItems`,
 * and uses Bayesian credibility ranking for 'rating' mode so recognizable,
 * high-quality titles lead filtered rails over 1-vote 10.0 or unrated entries.
 *
 * @param {Array<object>} items
 * @param {'rating'|'year'} [sortMode='rating']
 * @returns {Array<object>}
 */
export function sortFilteredRailItems(items, sortMode = 'rating') {
  if (!Array.isArray(items)) return [];
  if (sortMode === 'year') {
    return sortRailItems(items, 'year');
  }
  return [...items].sort((a, b) => {
    const scoreDiff = resolveCredibleRatingScore(b) - resolveCredibleRatingScore(a);
    if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
    const ratingDiff = resolveRatingValue(b) - resolveRatingValue(a);
    if (ratingDiff !== 0) return ratingDiff;
    return resolveYearValue(b) - resolveYearValue(a);
  });
}

/**
 * Build the filtered Hero deck pool from matched rails:
 * - Deduplicates across watchlist + movie/TV honors rails.
 * - Prioritizes titles with poster artwork and highest Bayesian credibility
 *   rating (preventing 1-vote 10.0 or unrated obscure titles from hijacking Hero).
 * - Guarantees Hero #1 is never a duplicate of the first visible rail's #1 card
 *   (e.g., Watch Next #1) whenever at least 2 distinct matched titles exist.
 *
 * @param {Array<{ items: Array<object> }>} watchlistRows
 * @param {Array<{ items: Array<object> }>} awardCeremonyRows
 * @param {Array<{ items: Array<object> }>} tvAwardCeremonyRows
 * @param {number} [maxCount=12]
 * @returns {Array<object>}
 */
export function selectFilteredHeroPool(
  watchlistRows = [],
  awardCeremonyRows = [],
  tvAwardCeremonyRows = [],
  maxCount = 12,
) {
  const seen = new Set();
  const pool = [];
  const collect = (rows) => {
    for (const row of rows || []) {
      for (const item of row?.items || []) {
        const key = watchlistEntryKey(item);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        pool.push(item);
      }
    }
  };

  collect(watchlistRows);
  collect(awardCeremonyRows);
  collect(tvAwardCeremonyRows);

  if (pool.length <= 1) return pool.slice(0, maxCount);

  pool.sort((a, b) => {
    const artDiff = (b?.posterUrl ? 1 : 0) - (a?.posterUrl ? 1 : 0);
    if (artDiff !== 0) return artDiff;
    const scoreDiff = resolveCredibleRatingScore(b) - resolveCredibleRatingScore(a);
    if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
    return resolveYearValue(b) - resolveYearValue(a);
  });

  const firstRail =
    (watchlistRows && watchlistRows[0]) ||
    (awardCeremonyRows && awardCeremonyRows[0]) ||
    (tvAwardCeremonyRows && tvAwardCeremonyRows[0]) ||
    null;
  const firstRailLeadKey = firstRail?.items?.[0] ? watchlistEntryKey(firstRail.items[0]) : null;

  if (firstRailLeadKey && watchlistEntryKey(pool[0]) === firstRailLeadKey) {
    const altIndex = pool.findIndex((item) => watchlistEntryKey(item) !== firstRailLeadKey);
    if (altIndex > 0) {
      const [promoted] = pool.splice(altIndex, 1);
      pool.unshift(promoted);
    }
  }

  return pool.slice(0, maxCount);
}

/**
 * Compute a smooth 5-stop ambient gradient from a poster accent hex,
 * gently lifting overly dark/muddy hues for OLED clarity and fading into
 * cinema-black transparent (`rgba(4, 3, 1, 0)`) to avoid grey banding.
 *
 * @param {string} hex
 * @returns {{ colors: string[], locations: number[] }}
 */
export function buildAtmosphereGradientColors(hex) {
  let r = 212;
  let g = 168;
  let b = 83;
  if (typeof hex === 'string' && hex.trim()) {
    const clean = hex.trim().replace('#', '');
    if (clean.length === 3) {
      r = parseInt(clean[0] + clean[0], 16);
      g = parseInt(clean[1] + clean[1], 16);
      b = parseInt(clean[2] + clean[2], 16);
    } else if (clean.length === 6) {
      r = parseInt(clean.slice(0, 2), 16);
      g = parseInt(clean.slice(2, 4), 16);
      b = parseInt(clean.slice(4, 6), 16);
    }
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      r = 212;
      g = 168;
      b = 83;
    }
  }

  // Lift very dark accent colors so they emit a rich glow rather than muddy grey.
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  if (luminance < 72) {
    const boost = luminance > 8 ? Math.min(2.2, 82 / luminance) : 1;
    r = Math.min(255, Math.round(r * boost + 18));
    g = Math.min(255, Math.round(g * boost + 14));
    b = Math.min(255, Math.round(b * boost + 8));
  }

  return {
    colors: [
      `rgba(${r}, ${g}, ${b}, 0.50)`,
      `rgba(${r}, ${g}, ${b}, 0.30)`,
      `rgba(${r}, ${g}, ${b}, 0.14)`,
      `rgba(${r}, ${g}, ${b}, 0.04)`,
      'rgba(4, 3, 1, 0)',
    ],
    locations: [0, 0.24, 0.52, 0.78, 1],
  };
}
