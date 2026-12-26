// Pure taxonomy & metadata definitions for Trova's Franchises view.
// Zero React Native dependencies so it is fast and directly unit-testable.

import { TMDB_GENRE_LABELS } from './homeFilters.js';

export const FRANCHISE_TYPES = [
  {
    key: 'franchise',
    label: 'Franchise',
    plural: 'Franchises',
    definition: 'Expansive multi-era IP',
    icon: 'planet-outline',
  },
  {
    key: 'saga',
    label: 'Saga',
    plural: 'Sagas',
    definition: 'Multi-chapter epic',
    icon: 'book-outline',
  },
  {
    key: 'trilogy',
    label: 'Trilogy',
    plural: 'Trilogies',
    definition: '3-part complete arc',
    icon: 'layers-outline',
  },
  {
    key: 'series',
    label: 'Series',
    plural: 'Series',
    definition: 'Ongoing episodic films',
    icon: 'film-outline',
  },
  {
    key: 'anthology',
    label: 'Anthology',
    plural: 'Anthologies',
    definition: 'Standalone stories, shared world',
    icon: 'albums-outline',
  },
  {
    key: 'duology',
    label: 'Duology',
    plural: 'Duologies',
    definition: '2-part story',
    icon: 'copy-outline',
  },
];

export const FRANCHISE_TYPE_MAP = Object.fromEntries(
  FRANCHISE_TYPES.map((entry) => [entry.key, entry]),
);

export const FRANCHISE_TYPE_KEYS = FRANCHISE_TYPES.map((entry) => entry.key);

export const FRANCHISE_REGIONS = [
  {
    key: 'Nordic',
    label: 'Nordic',
    shortLabel: 'Nordic',
    description: 'Sweden, Norway, Denmark, Finland & Iceland',
  },
  {
    key: 'North America',
    label: 'North America',
    shortLabel: 'N. America',
    description: 'United States & Canada',
  },
  {
    key: 'UK & Ireland',
    label: 'UK & Ireland',
    shortLabel: 'UK & IE',
    description: 'British & Irish cinema',
  },
  {
    key: 'Western Europe',
    label: 'Western Europe',
    shortLabel: 'W. Europe',
    description: 'France, Germany, Italy, Spain & Benelux',
  },
  {
    key: 'Eastern Europe',
    label: 'Eastern Europe',
    shortLabel: 'E. Europe',
    description: 'Poland, Czechia, Russia & Central/Eastern Europe',
  },
  {
    key: 'East Asia',
    label: 'East Asia',
    shortLabel: 'East Asia',
    description: 'Japan, South Korea, Hong Kong, China & Taiwan',
  },
  {
    key: 'South Asia',
    label: 'South Asia',
    shortLabel: 'South Asia',
    description: 'India, Pakistan & South Asian cinema',
  },
  {
    key: 'Southeast Asia',
    label: 'Southeast Asia',
    shortLabel: 'SE Asia',
    description: 'Thailand, Indonesia, Philippines, Vietnam & Malaysia',
  },
  {
    key: 'Latin America',
    label: 'Latin America',
    shortLabel: 'LatAm',
    description: 'Mexico, Brazil, Argentina & Latin America',
  },
  {
    key: 'Oceania',
    label: 'Oceania',
    shortLabel: 'Oceania',
    description: 'Australia & New Zealand',
  },
  {
    key: 'Middle East & Africa',
    label: 'Middle East & Africa',
    shortLabel: 'MEA',
    description: 'Middle Eastern & African cinema',
  },
  {
    key: 'International',
    label: 'International',
    shortLabel: 'Intl',
    description: 'Cross-border & co-productions',
  },
];

export const FRANCHISE_REGION_MAP = Object.fromEntries(
  FRANCHISE_REGIONS.map((entry) => [entry.key, entry]),
);

export const FRANCHISE_SORT_OPTIONS = [
  { key: 'popular', label: 'Popular', icon: 'flame-outline' },
  { key: 'rating', label: 'Top Rated', icon: 'star-outline' },
  { key: 'az', label: 'A–Z', icon: 'text-outline' },
  { key: 'count', label: 'Most Movies', icon: 'layers-outline' },
  { key: 'newest', label: 'Newest', icon: 'calendar-outline' },
];

export const FRANCHISE_GROUP_OPTIONS = [
  { key: 'popular', label: 'Featured', description: 'Uninterrupted poster feed' },
  { key: 'type', label: 'By Type', description: 'Franchise, Saga, Trilogy, Series…' },
  { key: 'region', label: 'By Region', description: 'Nordic, North America, East Asia…' },
  { key: 'az', label: 'A–Z', description: 'Alphabetical sections' },
];

export const FRANCHISE_SIZE_OPTIONS = [
  { key: '2', label: '2 Films', shortLabel: '2', min: 2, max: 2 },
  { key: '3', label: '3 Films', shortLabel: '3', min: 3, max: 3 },
  { key: '4-6', label: '4–6 Films', shortLabel: '4–6', min: 4, max: 6 },
  { key: '7+', label: '7+ Films', shortLabel: '7+', min: 7, max: Infinity },
];

const MOVIE_GENRE_IDS = [
  28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 53, 10752, 37,
];

export const MOVIE_GENRE_LIST = MOVIE_GENRE_IDS.filter((id) => TMDB_GENRE_LABELS[id]).map((id) => ({
  id,
  label: TMDB_GENRE_LABELS[id],
}));

const ANTHOLOGY_KEYWORDS = [
  'anthology',
  'three colours',
  'three colors',
  'cornetto',
  'vengeance',
  'qatsi',
  'v/h/s',
  'cloverfield',
  'knives out',
  'creepshow',
  'twilight zone',
  'abcs of death',
];

const FLAGSHIP_FRANCHISE_KEYWORDS = [
  'star wars',
  'marvel',
  'avengers',
  'james bond',
  '007',
  'batman',
  'spider-man',
  'x-men',
  'fast & furious',
  'fast and the furious',
  'jurassic',
  'transformers',
  'godzilla',
  'harry potter',
  'alien',
  'predator',
  'mission: impossible',
  'mission impossible',
  'rocky',
  'halloween',
  'scream',
  'saw',
  'conjuring',
  'planet of the apes',
  'terminator',
  'despicable me',
  'toy story',
  'shrek',
  'star trek',
  'friday the 13th',
  'nightmare on elm',
  'pokemon',
  'detective conan',
  'one piece',
  'dragon ball',
];

const SAGA_KEYWORDS = [
  'saga',
  'chronicles',
  'lord of the rings',
  'hobbit',
  'godfather',
  'dune',
  'hunger games',
  'twilight',
  'matrix',
  'indiana jones',
  'back to the future',
  'john wick',
  'mad max',
  'avatar',
  'pirates of the caribbean',
  'millennium',
  'pusher',
];

const NORDIC_LANGS = new Set(['sv', 'no', 'nb', 'nn', 'da', 'fi', 'is']);
const EAST_ASIA_LANGS = new Set(['ja', 'ko', 'zh', 'cn', 'yue']);
const SOUTH_ASIA_LANGS = new Set(['hi', 'ta', 'te', 'ml', 'bn', 'kn', 'pa', 'mr', 'ur']);
const WESTERN_EUROPE_LANGS = new Set(['fr', 'de', 'it', 'nl', 'pt', 'ca', 'eu', 'gl']);
const EASTERN_EUROPE_LANGS = new Set(['ru', 'pl', 'cs', 'sk', 'hu', 'ro', 'uk', 'bg', 'sr', 'hr']);
const MEA_LANGS = new Set(['ar', 'fa', 'he', 'tr', 'sw', 'zu', 'af']);

const NORDIC_TITLE_HINTS = [
  'millennium',
  'beck',
  'wallander',
  'olsen-banden',
  'olsenbanden',
  'olsen gang',
  'johan falk',
  'pusher',
  'department q',
  'afdeling q',
  'varg veum',
  'snabba cash',
  'easy money',
  'troll',
  'dead snow',
  'død snø',
  'flåklypa',
  'sällskapsresan',
  'jönssonligan',
  'kummeli',
  'v2: jäätynyt',
  'vares',
  'hamilton',
  'arn',
];

/**
 * Resolve a franchise's type, trusting `row.franchiseType` when present and
 * falling back gracefully for test fixtures or unenriched rows.
 */
export function resolveFranchiseType(row) {
  const raw = typeof row?.franchiseType === 'string' ? row.franchiseType.trim().toLowerCase() : '';
  if (raw && FRANCHISE_TYPE_MAP[raw]) return raw;

  const titleLower = String(row?.title || '').toLowerCase();
  const count = Array.isArray(row?.items) ? row.items.length : 0;

  if (ANTHOLOGY_KEYWORDS.some((kw) => titleLower.includes(kw))) return 'anthology';
  if (count >= 6 || FLAGSHIP_FRANCHISE_KEYWORDS.some((kw) => titleLower.includes(kw))) {
    return 'franchise';
  }
  if (SAGA_KEYWORDS.some((kw) => titleLower.includes(kw))) return 'saga';
  if (count === 3) return 'trilogy';
  if (count === 2) return 'duology';
  if (count >= 4) return 'series';
  return 'duology';
}

/**
 * Resolve a franchise's region, trusting `row.region` when present and falling
 * back gracefully using `originalLanguages` or title hints.
 */
export function resolveFranchiseRegion(row) {
  const raw = typeof row?.region === 'string' ? row.region.trim() : '';
  if (raw) {
    if (FRANCHISE_REGION_MAP[raw]) return raw;
    const match = FRANCHISE_REGIONS.find((r) => r.key.toLowerCase() === raw.toLowerCase());
    if (match) return match.key;
    return raw;
  }

  const titleLower = String(row?.title || '').toLowerCase();
  if (NORDIC_TITLE_HINTS.some((kw) => titleLower.includes(kw))) {
    return 'Nordic';
  }

  const langs = Array.isArray(row?.originalLanguages)
    ? row.originalLanguages.map((l) => String(l || '').toLowerCase().trim()).filter(Boolean)
    : [];

  for (const lang of langs) {
    if (NORDIC_LANGS.has(lang)) return 'Nordic';
    if (EAST_ASIA_LANGS.has(lang)) return 'East Asia';
    if (SOUTH_ASIA_LANGS.has(lang)) return 'South Asia';
    if (WESTERN_EUROPE_LANGS.has(lang)) return 'Western Europe';
    if (EASTERN_EUROPE_LANGS.has(lang)) return 'Eastern Europe';
    if (MEA_LANGS.has(lang)) return 'Middle East & Africa';
    if (lang === 'es') return 'Latin America';
    if (lang === 'en') return 'North America';
  }

  return 'North America';
}

export function getFranchiseTypeMeta(typeKey) {
  return FRANCHISE_TYPE_MAP[typeKey] || FRANCHISE_TYPE_MAP.franchise;
}

export function getFranchiseRegionMeta(regionKey) {
  return (
    FRANCHISE_REGION_MAP[regionKey] || {
      key: regionKey || 'International',
      label: regionKey || 'International',
      shortLabel: regionKey || 'Intl',
      description: '',
    }
  );
}
