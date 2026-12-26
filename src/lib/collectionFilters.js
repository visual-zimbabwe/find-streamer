// Pure filtering, sorting, grouping, and pre-indexing logic for Trova Franchises.
// Backward-compatible with all existing collectionFilters.js exports while adding
// Discover-parity filtering (tri-state genres, rating, year, franchise type, region,
// updated sizes, newest sort, and group-by modes).

import {
  FRANCHISE_REGIONS,
  FRANCHISE_SIZE_OPTIONS,
  FRANCHISE_TYPES,
  getFranchiseRegionMeta,
  getFranchiseTypeMeta,
  resolveFranchiseRegion,
  resolveFranchiseType,
} from './franchiseTaxonomy.js';
import { TMDB_GENRE_LABELS } from './homeFilters.js';

export const SIZE_FILTER_KEYS = ['short', 'medium', 'long'];

export const SIZE_BUCKETS = {
  // Legacy keys preserved for backward compatibility
  short: { min: 2, max: 3, label: 'Short' },
  medium: { min: 4, max: 5, label: 'Medium' },
  long: { min: 6, max: Infinity, label: 'Long' },
  // New intuitive film-count buckets
  '2': { min: 2, max: 2, label: '2 Films' },
  '3': { min: 3, max: 3, label: '3 Films' },
  '4-6': { min: 4, max: 6, label: '4–6 Films' },
  '7+': { min: 7, max: Infinity, label: '7+ Films' },
};

export const DECADE_PRESETS = [
  { key: '1930s', min: 1930, max: 1939 },
  { key: '1940s', min: 1940, max: 1949 },
  { key: '1950s', min: 1950, max: 1959 },
  { key: '1960s', min: 1960, max: 1969 },
  { key: '1970s', min: 1970, max: 1979 },
  { key: '1980s', min: 1980, max: 1989 },
  { key: '1990s', min: 1990, max: 1999 },
  { key: '2000s', min: 2000, max: 2009 },
  { key: '2010s', min: 2010, max: 2019 },
  { key: '2020s', min: 2020, max: 2029 },
];

export const CATEGORY_PILLS = [
  { key: 'all', label: 'All' },
  { key: 'popular', label: 'Popular' },
  { key: 'top_rated', label: 'Top Rated' },
  { key: 'sagas', label: 'Sagas (4+)' },
  { key: 'scifi', label: 'Sci-Fi & Fantasy' },
  { key: 'action', label: 'Action & Crime' },
  { key: 'animation', label: 'Animation' },
  { key: 'horror', label: 'Horror' },
];

export const CURATED_UNIVERSES = [
  { id: 'star_wars', label: 'Star Wars', query: 'Star Wars' },
  { id: 'wizarding_world', label: 'Harry Potter', query: 'Harry Potter' },
  { id: 'middle_earth', label: 'Lord of the Rings', query: 'Lord of the Rings' },
  { id: 'dc_universe', label: 'DC & Batman', query: 'Batman' },
  { id: 'mcu', label: 'Marvel & Avengers', query: 'Avengers' },
  { id: 'james_bond', label: 'James Bond 007', query: 'James Bond' },
  { id: 'fast_furious', label: 'Fast & Furious', query: 'Fast and the Furious' },
  { id: 'jurassic', label: 'Jurassic Era', query: 'Jurassic' },
  { id: 'alien_predator', label: 'Alien & Predator', query: 'Alien' },
  { id: 'mission_impossible', label: 'Mission Impossible', query: 'Mission: Impossible' },
  { id: 'godfather', label: 'The Godfather', query: 'Godfather' },
  { id: 'john_wick', label: 'John Wick', query: 'John Wick' },
];

export const POPULAR_FRANCHISE_KEYWORDS = [
  'star wars', 'the lord of the rings', 'lord of the rings', 'harry potter', 'the godfather',
  'godfather', 'the dark knight', 'dark knight', 'indiana jones', 'james bond',
  'mission: impossible', 'mission impossible', 'pirates of the caribbean', 'toy story',
  'jurassic park', 'alien', 'the matrix', 'matrix', 'back to the future',
  'fast & furious', 'fast and the furious', 'john wick', 'spider-man', 'the avengers',
  'avengers', 'dune', 'batman', 'shrek', 'despicable me', 'the hunger games',
  'hunger games', 'blade runner', 'planet of the apes', 'rocky', 'creed', 'bourne',
  'transformers', 'mad max', 'scream', 'halloween', 'die hard', 'avatar',
  'twilight', 'ice age', 'how to train your dragon', 'kung fu panda', 'the incredibles',
  'incredibles', 'cars', 'knives out', 'deadpool', 'guardians of the galaxy', 'thor',
  'captain america', 'iron man', 'x-men', 'terminator', 'predator', 'ghostbusters',
  'jumanji', 'rambo', "ocean's", 'the conjuring', 'conjuring', 'saw', 'evil dead',
  'a quiet place', 'godzilla', 'monsterverse', 'top gun', 'bad boys', 'lethal weapon',
  'beverly hills cop', 'men in black', 'monsters, inc.', 'finding nemo', 'paddington',
  'kingsman', 'wolverine', 'spider-verse', 'middle earth', 'dc extended universe',
  'national treasure', 'percy jackson', 'maze runner', 'divergent', 'the chronicles of narnia',
  'blade', 'robocop', 'austin powers', 'the hangover', 'final destination', 'insidious',
  'the purge', 'paranormal activity', 'rush hour',
];

function normalizeSearchText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function getMovieYear(item) {
  const year = Number.parseInt(item?.year, 10);
  return Number.isFinite(year) ? year : null;
}

export function rowItemYears(row) {
  if (!Array.isArray(row?.items)) return [];
  return row.items.map(getMovieYear).filter((year) => year != null);
}

export function getEarliestRowYear(row) {
  if (typeof row?._earliestYear === 'number') return row._earliestYear;
  if (typeof row?.yearStart === 'number' && Number.isFinite(row.yearStart)) return row.yearStart;
  const years = rowItemYears(row);
  if (!years.length) return null;
  return Math.min(...years);
}

export function getLatestRowYear(row) {
  if (typeof row?._latestYear === 'number') return row._latestYear;
  if (typeof row?.yearEnd === 'number' && Number.isFinite(row.yearEnd)) return row.yearEnd;
  const years = rowItemYears(row);
  if (!years.length) return null;
  return Math.max(...years);
}

export function getRowRatingValue(row) {
  if (typeof row?._rating === 'number') return row._rating;
  if (typeof row?.avgRatingValue === 'number' && row.avgRatingValue > 0) return row.avgRatingValue;
  if (typeof row?.avgRating === 'number' && row.avgRating > 0) return row.avgRating;
  const parsedAvg = Number.parseFloat(row?.avgRating);
  if (Number.isFinite(parsedAvg) && parsedAvg > 0) return parsedAvg;
  return Number(row?.firstMovieRatingValue) || 0;
}

function getRowGenreSet(row) {
  if (row?._genreSet instanceof Set) return row._genreSet;
  const set = new Set();
  if (Array.isArray(row?.genreIds)) {
    for (const id of row.genreIds) {
      const n = Number(id);
      if (Number.isFinite(n)) set.add(n);
    }
  }
  if (set.size === 0 && Array.isArray(row?.items)) {
    for (const item of row.items) {
      const ids = Array.isArray(item?.genreIds)
        ? item.genreIds
        : Array.isArray(item?.genre_ids)
          ? item.genre_ids
          : [];
      for (const id of ids) {
        const n = Number(id);
        if (Number.isFinite(n)) set.add(n);
      }
    }
  }
  return set;
}

function calculatePopularityScore(row) {
  if (typeof row?._popularity === 'number') return row._popularity;
  const titleLower = String(row?.title || '').toLowerCase();
  let popBonus = 0;
  for (let i = 0; i < POPULAR_FRANCHISE_KEYWORDS.length; i++) {
    if (titleLower.includes(POPULAR_FRANCHISE_KEYWORDS[i])) {
      popBonus = 2000 - i * 15;
      break;
    }
  }

  const schemaPop =
    typeof row?.popularityScore === 'number' && Number.isFinite(row.popularityScore)
      ? row.popularityScore
      : 0;
  const artBonus = row?.hasArt !== false ? 100 : -500;
  const countBonus = Math.min(row?.items?.length || 0, 12) * 10;
  const ratingBonus = getRowRatingValue(row) * 15;
  const voteBonus = Math.min(Math.log10(Math.max(row?.totalVotes || 1, 1)) * 40, 200);
  return popBonus + schemaPop + artBonus + countBonus + ratingBonus + voteBonus;
}

/**
 * Pre-index franchise rows once per dataset load for zero-jank 60fps typing,
 * filtering, sorting, and fast-scrubber navigation.
 */
export function prepareFranchiseIndex(rows = []) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const titleNorm = normalizeSearchText(row.title);
    const itemsText = Array.isArray(row.items)
      ? row.items.map((item) => normalizeSearchText(item?.title)).join(' ')
      : '';
    const years = rowItemYears(row);
    const earliestYear =
      typeof row.yearStart === 'number' && Number.isFinite(row.yearStart)
        ? row.yearStart
        : years.length > 0
          ? Math.min(...years)
          : null;
    const latestYear =
      typeof row.yearEnd === 'number' && Number.isFinite(row.yearEnd)
        ? row.yearEnd
        : years.length > 0
          ? Math.max(...years)
          : null;

    return {
      ...row,
      _searchBlob: `${titleNorm} ${itemsText}`.trim(),
      _type: resolveFranchiseType(row),
      _region: resolveFranchiseRegion(row),
      _genreSet: getRowGenreSet(row),
      _earliestYear: earliestYear,
      _latestYear: latestYear,
      _rating: getRowRatingValue(row),
      _popularity: calculatePopularityScore(row),
      _letter: getCollectionSortLetter(row.title),
    };
  });
}

export function customDecadeRangeHasInput(customDecadeRange = null) {
  return (
    customDecadeRange != null && (customDecadeRange.min != null || customDecadeRange.max != null)
  );
}

export function validateCustomDecadeRange(customDecadeRange = null) {
  if (!customDecadeRangeHasInput(customDecadeRange)) return null;

  const curYear = new Date().getFullYear();
  const { min, max } = customDecadeRange;

  if (min != null && (min < 1900 || min > curYear + 5)) {
    return `"From Year" must be between 1900 and ${curYear + 5}.`;
  }
  if (max != null && (max < 1900 || max > curYear + 5)) {
    return `"To Year" must be between 1900 and ${curYear + 5}.`;
  }
  return null;
}

export function resolveCustomDecadeRange(customDecadeRange = null) {
  if (!customDecadeRangeHasInput(customDecadeRange)) return null;
  if (validateCustomDecadeRange(customDecadeRange)) return null;

  const curYear = new Date().getFullYear();
  return {
    min: customDecadeRange.min ?? 1800,
    max: customDecadeRange.max ?? curYear,
  };
}

function matchesAnySizeBucket(count, sizeKeys = []) {
  return sizeKeys.some((sizeKey) => {
    const bucket = SIZE_BUCKETS[sizeKey];
    if (!bucket) return false;
    return count >= bucket.min && count <= bucket.max;
  });
}

export function rowMatchesSize(row, selectedSizes = [], excludeSizes = []) {
  const hasInc = Array.isArray(selectedSizes) && selectedSizes.length > 0;
  const hasExc = Array.isArray(excludeSizes) && excludeSizes.length > 0;
  if (!hasInc && !hasExc) return true;
  const count = row?.items?.length || 0;
  if (hasInc && !matchesAnySizeBucket(count, selectedSizes)) return false;
  if (hasExc && matchesAnySizeBucket(count, excludeSizes)) return false;
  return true;
}

export function yearMatchesDecadeFilters(year, decadeFilters = [], resolvedCustomRange = null) {
  if (year == null) return false;

  const presetMatch = decadeFilters.some((decadeKey) => {
    const preset = DECADE_PRESETS.find((entry) => entry.key === decadeKey);
    if (!preset) return false;
    return year >= preset.min && year <= preset.max;
  });

  if (!resolvedCustomRange) return presetMatch;

  const customMatch = year >= resolvedCustomRange.min && year <= resolvedCustomRange.max;

  if (!decadeFilters.length) return customMatch;
  return presetMatch || customMatch;
}

export function rowMatchesDecade(
  row,
  decadeFilters = [],
  customDecadeRange = null,
  excludeDecadeFilters = [],
) {
  const hasDecadeFilters = Array.isArray(decadeFilters) && decadeFilters.length > 0;
  const hasExcludeDecades = Array.isArray(excludeDecadeFilters) && excludeDecadeFilters.length > 0;
  const resolvedCustomRange = resolveCustomDecadeRange(customDecadeRange);
  const hasCustomRange = resolvedCustomRange != null;
  const hasInc = hasDecadeFilters || hasCustomRange;

  if (!hasInc && !hasExcludeDecades) return true;

  const year = getEarliestRowYear(row);
  if (year == null) return !hasInc;

  if (hasInc && !yearMatchesDecadeFilters(year, decadeFilters, resolvedCustomRange)) {
    return false;
  }
  if (hasExcludeDecades && yearMatchesDecadeFilters(year, excludeDecadeFilters, null)) {
    return false;
  }
  return true;
}

export function rowMatchesYearRange(row, fromYear = '', toYear = '') {
  const from = Number.parseInt(fromYear, 10);
  const to = Number.parseInt(toYear, 10);
  const hasFrom = Number.isFinite(from) && from > 0;
  const hasTo = Number.isFinite(to) && to > 0;
  if (!hasFrom && !hasTo) return true;

  const start = getEarliestRowYear(row);
  const end = getLatestRowYear(row) ?? start;
  if (start == null) return false;

  if (hasFrom && hasTo) {
    // Franchise span overlaps [from, to]
    return end >= from && start <= to;
  }
  if (hasFrom) return end >= from;
  return start <= to;
}

export function rowMatchesRating(row, minRating = '0', maxRating = '10.0') {
  const min = Number.parseFloat(minRating);
  const max = Number.parseFloat(maxRating);
  const activeMin = Number.isFinite(min) && min > 0;
  const activeMax = Number.isFinite(max) && max < 10;
  if (!activeMin && !activeMax) return true;

  const rating = getRowRatingValue(row);
  if (rating <= 0) return false;
  if (activeMin && rating < min) return false;
  if (activeMax && rating > max) return false;
  return true;
}

export function rowMatchesGenres(row, includeGenreIds = [], excludeGenreIds = []) {
  const hasInc = Array.isArray(includeGenreIds) && includeGenreIds.length > 0;
  const hasExc = Array.isArray(excludeGenreIds) && excludeGenreIds.length > 0;
  if (!hasInc && !hasExc) return true;

  const genreSet = getRowGenreSet(row);
  if (hasInc) {
    if (genreSet.size === 0) return false;
    const matched = includeGenreIds.some((id) => genreSet.has(Number(id)));
    if (!matched) return false;
  }
  if (hasExc && genreSet.size > 0) {
    const excluded = excludeGenreIds.some((id) => genreSet.has(Number(id)));
    if (excluded) return false;
  }
  return true;
}

export function rowMatchesFranchiseTypes(row, franchiseTypes = [], excludeFranchiseTypes = []) {
  const hasInc = Array.isArray(franchiseTypes) && franchiseTypes.length > 0;
  const hasExc = Array.isArray(excludeFranchiseTypes) && excludeFranchiseTypes.length > 0;
  if (!hasInc && !hasExc) return true;
  const resolved = row?._type || resolveFranchiseType(row);
  if (hasInc && !franchiseTypes.includes(resolved)) return false;
  if (hasExc && excludeFranchiseTypes.includes(resolved)) return false;
  return true;
}

export function rowMatchesRegions(row, regions = [], excludeRegions = []) {
  const hasInc = Array.isArray(regions) && regions.length > 0;
  const hasExc = Array.isArray(excludeRegions) && excludeRegions.length > 0;
  if (!hasInc && !hasExc) return true;
  const resolved = row?._region || resolveFranchiseRegion(row);
  if (hasInc && !regions.includes(resolved)) return false;
  if (hasExc && excludeRegions.includes(resolved)) return false;
  return true;
}

export function rowMatchesSearch(row, searchQuery = '') {
  const query = normalizeSearchText(searchQuery);
  if (!query) return true;
  if (typeof row?._searchBlob === 'string') {
    return row._searchBlob.includes(query);
  }
  if (normalizeSearchText(row.title).includes(query)) return true;
  return Array.isArray(row.items)
    ? row.items.some((item) => normalizeSearchText(item?.title).includes(query))
    : false;
}

export function rowMatchesCategory(row, categoryKey = 'all') {
  if (!categoryKey || categoryKey === 'all') return true;

  const titleLower = String(row.title || '').toLowerCase();
  const allTitles = `${titleLower} ${(row.items || []).map((i) => i.title?.toLowerCase() || '').join(' ')}`;

  if (categoryKey === 'popular') {
    return (
      POPULAR_FRANCHISE_KEYWORDS.some((kw) => titleLower.includes(kw)) ||
      (row.items.length >= 3 && getRowRatingValue(row) >= 7.0)
    );
  }

  if (categoryKey === 'top_rated') {
    return getRowRatingValue(row) >= 7.5 || (row.firstMovieRatingValue || 0) >= 8.0;
  }

  if (categoryKey === 'sagas') {
    return row.items.length >= 4;
  }

  if (categoryKey === 'scifi') {
    const scifiKeywords = [
      'star', 'wars', 'lord of the rings', 'matrix', 'alien', 'predator', 'terminator',
      'dune', 'blade runner', 'planet of the apes', 'avatar', 'jurassic', 'marvel',
      'avengers', 'batman', 'spider-man', 'superman', 'iron man', 'thor', 'x-men',
      'guardians of the galaxy', 'deadpool', 'transformers', 'back to the future',
      'hunger games', 'divergent', 'maze runner', 'star trek', 'godzilla', 'kong',
      'monsterverse', 'cyber', 'space', 'galaxy', 'future', 'robot',
    ];
    return scifiKeywords.some((kw) => allTitles.includes(kw));
  }

  if (categoryKey === 'action') {
    const actionKeywords = [
      'fast & furious', 'fast and the furious', 'john wick', 'mission: impossible',
      'james bond', '007', 'bourne', 'die hard', 'rocky', 'creed', 'rambo',
      'mad max', 'lethal weapon', 'bad boys', 'kingsman', 'equalizer', 'taken',
      'expendables', 'jack reacher', 'transporter', 'godfather', 'ocean', 'rush hour',
    ];
    return actionKeywords.some((kw) => allTitles.includes(kw));
  }

  if (categoryKey === 'animation') {
    const animKeywords = [
      'toy story', 'shrek', 'despicable me', 'ice age', 'kung fu panda', 'dragon',
      'incredibles', 'cars', 'monsters', 'nemo', 'dory', 'madagascar', 'hotel transylvania',
      'minions', 'lion king', 'aladdin', 'beauty and the beast', 'tarzan', 'mulan',
      'frozen', 'moana', 'zootopia', 'ralph', 'croods', 'trolls', 'boss baby',
      'lego', 'sponge', 'pokemon', 'digimon', 'spirited away', 'totoro', 'ghibli',
    ];
    return animKeywords.some((kw) => allTitles.includes(kw));
  }

  if (categoryKey === 'horror') {
    const horrorKeywords = [
      'scream', 'halloween', 'saw', 'conjuring', 'evil dead', 'chucky', 'annabelle',
      'insidious', 'paranormal', 'purge', 'final destination', 'nightmare on elm',
      'friday the 13th', 'texas chain', 'hellraiser', 'exorcist', 'alien', 'predator',
      'dracula', 'frankenstein', 'mummy', 'quiet place', 'ring', 'grudge', 'candyman',
    ];
    return horrorKeywords.some((kw) => allTitles.includes(kw));
  }

  return true;
}

export function rowMatchesLetter(row, letterFilter = null) {
  if (!letterFilter || letterFilter === 'all') return true;
  const letter = row?._letter || getCollectionSortLetter(row.title);
  return letter === letterFilter.toUpperCase();
}

export function filterCollectionRows(rows, filters = {}) {
  const {
    searchQuery = '',
    sizeFilters = [],
    excludeSizeFilters = [],
    decadeFilters = [],
    excludeDecadeFilters = [],
    customDecadeRange = null,
    categoryFilter = 'all',
    letterFilter = null,
    includeGenreIds = [],
    excludeGenreIds = [],
    minRating = '0',
    maxRating = '10.0',
    fromYear = '',
    toYear = '',
    franchiseTypes = [],
    excludeFranchiseTypes = [],
    regions = [],
    excludeRegions = [],
  } = filters;

  const hasSearch = Boolean(searchQuery && searchQuery.trim());
  const hasCategory = Boolean(categoryFilter && categoryFilter !== 'all');
  const hasLetter = Boolean(letterFilter && letterFilter !== 'all');
  const hasSize = sizeFilters.length > 0 || excludeSizeFilters.length > 0;
  const hasDecade =
    decadeFilters.length > 0 ||
    excludeDecadeFilters.length > 0 ||
    customDecadeRangeHasInput(customDecadeRange);
  const hasGenres = includeGenreIds.length > 0 || excludeGenreIds.length > 0;
  const hasRating =
    (Number.parseFloat(minRating) || 0) > 0 || (Number.parseFloat(maxRating) || 10) < 10;
  const hasYearRange = Boolean(fromYear || toYear);
  const hasTypes = franchiseTypes.length > 0 || excludeFranchiseTypes.length > 0;
  const hasRegions = regions.length > 0 || excludeRegions.length > 0;

  if (
    !hasSearch &&
    !hasCategory &&
    !hasLetter &&
    !hasSize &&
    !hasDecade &&
    !hasGenres &&
    !hasRating &&
    !hasYearRange &&
    !hasTypes &&
    !hasRegions
  ) {
    return rows;
  }

  return rows.filter(
    (row) =>
      (!hasSearch || rowMatchesSearch(row, searchQuery)) &&
      (!hasTypes || rowMatchesFranchiseTypes(row, franchiseTypes, excludeFranchiseTypes)) &&
      (!hasRegions || rowMatchesRegions(row, regions, excludeRegions)) &&
      (!hasGenres || rowMatchesGenres(row, includeGenreIds, excludeGenreIds)) &&
      (!hasRating || rowMatchesRating(row, minRating, maxRating)) &&
      (!hasYearRange || rowMatchesYearRange(row, fromYear, toYear)) &&
      (!hasCategory || rowMatchesCategory(row, categoryFilter)) &&
      (!hasLetter || rowMatchesLetter(row, letterFilter)) &&
      (!hasSize || rowMatchesSize(row, sizeFilters, excludeSizeFilters)) &&
      (!hasDecade || rowMatchesDecade(row, decadeFilters, customDecadeRange, excludeDecadeFilters)),
  );
}

export function sortCollectionRows(rows, sortMode = 'popular') {
  const sorted = [...rows];
  if (sortMode === 'az') {
    return sorted.sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
    );
  }

  if (sortMode === 'count') {
    return sorted.sort((a, b) => {
      const diff = (b.items?.length || 0) - (a.items?.length || 0);
      if (diff !== 0) return diff;
      return calculatePopularityScore(b) - calculatePopularityScore(a);
    });
  }

  if (sortMode === 'newest') {
    return sorted.sort((a, b) => {
      const yearA = getLatestRowYear(a) ?? 0;
      const yearB = getLatestRowYear(b) ?? 0;
      if (yearB !== yearA) return yearB - yearA;
      return calculatePopularityScore(b) - calculatePopularityScore(a);
    });
  }

  if (sortMode === 'popular' || sortMode === 'featured') {
    return sorted.sort((a, b) => calculatePopularityScore(b) - calculatePopularityScore(a));
  }

  // sortMode === 'rating'
  return sorted.sort((a, b) => {
    const artA = a.hasArt ? 1 : 0;
    const artB = b.hasArt ? 1 : 0;
    if (artA !== artB) return artB - artA;

    const scoreA = a.bayesianScore || getRowRatingValue(a);
    const scoreB = b.bayesianScore || getRowRatingValue(b);
    if (Math.abs(scoreB - scoreA) > 0.05) return scoreB - scoreA;

    return (b.totalVotes || 0) - (a.totalVotes || 0);
  });
}

/**
 * Group franchise rows according to the active browse mode:
 * - 'popular': single ungrouped list (no visual section chrome)
 * - 'type': grouped by Franchise, Saga, Trilogy, Series, Anthology, Duology
 * - 'region': grouped by Region (Nordic, North America, UK & Ireland, ...)
 * - 'az': grouped alphabetically by A–Z & #
 */
export function groupFranchiseRows(rows = [], groupBy = 'popular') {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  if (groupBy === 'type') {
    const buckets = new Map();
    for (const row of rows) {
      const typeKey = row._type || resolveFranchiseType(row);
      if (!buckets.has(typeKey)) buckets.set(typeKey, []);
      buckets.get(typeKey).push(row);
    }

    const sections = [];
    for (const typeDef of FRANCHISE_TYPES) {
      const items = buckets.get(typeDef.key);
      if (!items || items.length === 0) continue;
      sections.push({
        key: `type-${typeDef.key}`,
        jumpKey: typeDef.label,
        shortJumpKey: typeDef.label.slice(0, 3).toUpperCase(),
        title: typeDef.plural,
        subtitle: typeDef.definition,
        count: items.length,
        data: items,
      });
    }
    return sections;
  }

  if (groupBy === 'region') {
    const buckets = new Map();
    for (const row of rows) {
      const regionKey = row._region || resolveFranchiseRegion(row);
      if (!buckets.has(regionKey)) buckets.set(regionKey, []);
      buckets.get(regionKey).push(row);
    }

    const orderedKeys = [
      ...FRANCHISE_REGIONS.map((r) => r.key),
      ...[...buckets.keys()].filter((k) => !FRANCHISE_REGIONS.some((r) => r.key === k)),
    ];

    const sections = [];
    for (const key of orderedKeys) {
      const items = buckets.get(key);
      if (!items || items.length === 0) continue;
      const meta = getFranchiseRegionMeta(key);
      sections.push({
        key: `region-${key}`,
        jumpKey: meta.label,
        shortJumpKey: meta.shortLabel,
        title: meta.label,
        subtitle: meta.description,
        count: items.length,
        data: items,
      });
    }
    return sections;
  }

  if (groupBy === 'az') {
    const sorted = sortCollectionRows(rows, 'az');
    const buckets = new Map();
    for (const row of sorted) {
      const letter = row._letter || getCollectionSortLetter(row.title);
      if (!buckets.has(letter)) buckets.set(letter, []);
      buckets.get(letter).push(row);
    }

    const letters = [...buckets.keys()].sort((a, b) => {
      if (a === '#') return 1;
      if (b === '#') return -1;
      return a.localeCompare(b);
    });

    return letters.map((letter) => {
      const items = buckets.get(letter);
      return {
        key: `az-${letter}`,
        jumpKey: letter,
        shortJumpKey: letter,
        title: letter,
        subtitle: '',
        count: items.length,
        data: items,
      };
    });
  }

  return [
    {
      key: 'all',
      jumpKey: 'All',
      shortJumpKey: 'ALL',
      title: '',
      subtitle: '',
      count: rows.length,
      data: rows,
    },
  ];
}

export function getFranchiseTypeCounts(rows = []) {
  const counts = {};
  for (const t of FRANCHISE_TYPES) counts[t.key] = 0;
  for (const row of rows) {
    const key = row._type || resolveFranchiseType(row);
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

export function getRegionCounts(rows = []) {
  const counts = {};
  for (const r of FRANCHISE_REGIONS) counts[r.key] = 0;
  for (const row of rows) {
    const key = row._region || resolveFranchiseRegion(row);
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

export function getAvailableFranchiseGenres(rows = []) {
  const counts = new Map();
  for (const row of rows) {
    const set = getRowGenreSet(row);
    for (const id of set) {
      if (!TMDB_GENRE_LABELS[id]) continue;
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([id, count]) => ({ id, label: TMDB_GENRE_LABELS[id], count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function getLibraryCollectionIds(
  rows,
  savedKeys,
  entryKeyFn = (item) => `${item.mediaType}:${item.tmdbId}`,
) {
  const ids = new Set();
  for (const row of rows) {
    const inLibrary = row.items.some((item) => {
      const key = entryKeyFn(item);
      return key && savedKeys.has(key);
    });
    if (inLibrary) ids.add(row.id);
  }
  return ids;
}

export function getRowsForIds(rows, ids, sortMode = 'popular') {
  const idSet = ids instanceof Set ? ids : new Set(ids);
  return sortCollectionRows(
    rows.filter((row) => idSet.has(row.id)),
    sortMode,
  );
}

export function countActiveFindBadge({
  searchQuery = '',
  sizeFilters = [],
  excludeSizeFilters = [],
  decadeFilters = [],
  excludeDecadeFilters = [],
  customDecadeRange = null,
  categoryFilter = 'all',
  letterFilter = null,
  includeGenreIds = [],
  excludeGenreIds = [],
  minRating = '0',
  maxRating = '10.0',
  fromYear = '',
  toYear = '',
  franchiseTypes = [],
  excludeFranchiseTypes = [],
  regions = [],
  excludeRegions = [],
} = {}) {
  let count =
    sizeFilters.length +
    excludeSizeFilters.length +
    decadeFilters.length +
    excludeDecadeFilters.length +
    includeGenreIds.length +
    excludeGenreIds.length +
    franchiseTypes.length +
    excludeFranchiseTypes.length +
    regions.length +
    excludeRegions.length;

  if (customDecadeRangeHasInput(customDecadeRange)) count += 1;
  if (searchQuery && searchQuery.trim()) count += 1;
  if (categoryFilter && categoryFilter !== 'all') count += 1;
  if (letterFilter && letterFilter !== 'all') count += 1;
  if ((Number.parseFloat(minRating) || 0) > 0 || (Number.parseFloat(maxRating) || 10) < 10) {
    count += 1;
  }
  if (fromYear || toYear) count += 1;
  return count;
}

export function getCollectionSortLetter(title = '') {
  const first = String(title || '').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
}

export function getIndexLetters(rows) {
  const letters = new Set();
  for (const row of rows) {
    letters.add(row?._letter || getCollectionSortLetter(row.title));
  }
  return [...letters].sort((a, b) => {
    if (a === '#') return 1;
    if (b === '#') return -1;
    return a.localeCompare(b);
  });
}

export function getLetterCounts(rows) {
  const counts = {};
  for (const row of rows) {
    const letter = row?._letter || getCollectionSortLetter(row.title);
    counts[letter] = (counts[letter] || 0) + 1;
  }
  return counts;
}

export function findRowIndexForLetter(rows, letter) {
  const target = letter.toUpperCase();
  return rows.findIndex((row) => (row?._letter || getCollectionSortLetter(row.title)) === target);
}

export function buildJumpToNames(rows) {
  return [...rows]
    .map((row) => ({ id: row.id, title: row.title }))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
}

export {
  FRANCHISE_SIZE_OPTIONS,
  getFranchiseRegionMeta,
  getFranchiseTypeMeta,
  resolveFranchiseRegion,
  resolveFranchiseType,
};
