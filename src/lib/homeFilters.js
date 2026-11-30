// Pure Home filter logic (Genre, Runtime, active facet counts & summaries).
// Zero React Native dependencies so it is fast and directly unit-testable.

import { formatRuntimeRange } from './discoverRanges.js';
import { GENRE_STATE, reduceTriState } from './genreTriState.js';
import { watchlistEntryKey } from './watchlistModel.js';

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
    const genreIds = Array.isArray(item.genreIds) ? item.genreIds : [];
    const perItemSeen = new Set();
    for (const rawId of genreIds) {
      const id = Number(rawId);
      if (!Number.isFinite(id) || perItemSeen.has(id)) continue;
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
 * When includes are set, item must have at least one included genre.
 * When excludes are set, item must have none of the excluded genres.
 * @param {object} item
 * @param {number[]} includeGenreIds
 * @param {number[]} [excludeGenreIds]
 * @returns {boolean}
 */
export function matchesHomeGenreFilter(item, includeGenreIds = [], excludeGenreIds = []) {
  const hasIncludes = Array.isArray(includeGenreIds) && includeGenreIds.length > 0;
  const hasExcludes = Array.isArray(excludeGenreIds) && excludeGenreIds.length > 0;
  if (!hasIncludes && !hasExcludes) return true;

  const itemGenres =
    item && Array.isArray(item.genreIds)
      ? item.genreIds.map((id) => Number(id)).filter((id) => Number.isFinite(id))
      : [];

  if (hasIncludes) {
    if (itemGenres.length === 0) return false;
    if (!itemGenres.some((id) => includeGenreIds.includes(id))) return false;
  }
  if (hasExcludes) {
    if (itemGenres.some((id) => excludeGenreIds.includes(id))) return false;
  }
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
  const hasIncludes = Array.isArray(includeLanguageCodes) && includeLanguageCodes.length > 0;
  const hasExcludes = Array.isArray(excludeLanguageCodes) && excludeLanguageCodes.length > 0;
  if (!hasIncludes && !hasExcludes) return true;

  const rawCode = (item?.originalLanguageCode || item?.originalLanguage || '')
    .toLowerCase()
    .trim();
  const code = rawCode || 'other';

  if (hasIncludes && !includeLanguageCodes.includes(code)) return false;
  if (hasExcludes && excludeLanguageCodes.includes(code)) return false;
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
  const rt = item.runtime ?? item.runtimeMinutes;
  if (typeof rt !== 'number' || !Number.isFinite(rt) || rt <= 0) return false;

  const min = parseInt(minRuntime, 10);
  const max = parseInt(maxRuntime, 10);
  if (Number.isFinite(min) && min > 0 && rt < min) return false;
  if (Number.isFinite(max) && max > 0 && rt > max) return false;
  return true;
}

/**
 * Count how many Home filter facets are currently active (0..5).
 */
export function countActiveHomeFilters({
  genreIds = [],
  excludeGenreIds = [],
  minRuntime = '',
  maxRuntime = '',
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
  if (isRuntimeFilterActive(minRuntime, maxRuntime)) count += 1;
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

export function formatHomeGenreSummary(genreIds = [], excludeGenreIds = []) {
  const inc = (genreIds || []).map(resolveGenreLabel).filter(Boolean);
  const exc = (excludeGenreIds || []).map(resolveGenreLabel).filter(Boolean);
  if (inc.length === 0 && exc.length === 0) {
    if (genreIds.length > 0) return `${genreIds.length} selected`;
    return 'All genres';
  }
  return formatTriStateSummary(inc, exc, 'All genres');
}

export function formatHomeRuntimeSummary(minRuntime = '', maxRuntime = '') {
  if (!isRuntimeFilterActive(minRuntime, maxRuntime)) return 'Any runtime';
  return formatRuntimeRange(minRuntime, maxRuntime) || 'Any runtime';
}
