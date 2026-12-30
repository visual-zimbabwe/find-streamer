// @ts-check
//
// Where-to-watch filtering for the watchlist: given the user's saved titles,
// answer "which of these can I stream right now in country X (optionally on
// service Y)?". Availability comes from TMDB `watch/providers` lookups (see
// tmdb.js / providerAvailability.js); because a large watchlist means hundreds
// of lookups, results are cached in AsyncStorage with a TTL so repeat filters
// are instant and offline-tolerant.
//
// Everything except the AsyncStorage default is pure / injectable so the logic
// can be exercised by node tests.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { SERVICE_LABELS } from './providerAvailability.js';
import { isInUserLibrary, watchlistEntryKey } from './watchlistModel.js';

/** @typedef {import('./types.js').WatchlistItem} WatchlistItem */

/**
 * @typedef {Object} WhereToWatchFilter
 * @property {string} countryCode           ISO 3166-1 alpha-2, e.g. 'CA'
 * @property {string | null} serviceKey     key of SERVICE_LABELS, or null = any service
 */

/**
 * @typedef {Object.<string, string[]>} ServiceCountryMap
 * Compact availability: service key → country codes. Only services with at
 * least one country are present.
 */

const CACHE_STORAGE_KEY = 'find-streamer/where-to-watch/availability-cache/v1';
const PREFS_STORAGE_KEY = 'find-streamer/where-to-watch/prefs/v1';

// Streaming catalogues shift on a weekly-to-monthly cadence; three days keeps
// results honest without re-fetching an entire library every session.
export const AVAILABILITY_TTL_MS = 3 * 24 * 60 * 60 * 1000;
export const AVAILABILITY_CACHE_MAX_ENTRIES = 5000;

export const DEFAULT_WHERE_TO_WATCH_COUNTRY = { code: 'CA', label: 'Canada' };

export const WHERE_TO_WATCH_SERVICES = Object.entries(SERVICE_LABELS).map(([key, label]) => ({
  key,
  label,
}));

const ALL_SERVICE_KEYS = Object.keys(SERVICE_LABELS);

/**
 * Normalize a `subscribedServices` preference:
 * - `null`, `undefined`, `'all'`, empty array, or selecting every supported
 *   service all normalize to `null` ("All Available Services").
 * - Otherwise returns a deduplicated array of valid `SERVICE_LABELS` keys in
 *   canonical `SERVICE_LABELS` order.
 *
 * @param {string[] | 'all' | null | undefined} subscribedServices
 * @returns {string[] | null}
 */
export function normalizeSubscribedServices(subscribedServices) {
  if (subscribedServices == null || subscribedServices === 'all') return null;
  if (!Array.isArray(subscribedServices)) return null;
  const picked = new Set(
    subscribedServices.filter((key) => typeof key === 'string' && Boolean(SERVICE_LABELS[key])),
  );
  if (picked.size === 0 || picked.size === ALL_SERVICE_KEYS.length) return null;
  return ALL_SERVICE_KEYS.filter((key) => picked.has(key));
}

/**
 * Returns true when the user has "All Available Services" enabled (no custom
 * subset active).
 *
 * @param {string[] | 'all' | null | undefined} subscribedServices
 * @returns {boolean}
 */
export function isAllServicesSelected(subscribedServices) {
  return normalizeSubscribedServices(subscribedServices) === null;
}

/**
 * Returns the active streaming service keys for the given preference: all 17
 * `SERVICE_LABELS` keys when `null`/'all', or the validated subset.
 *
 * @param {string[] | 'all' | null | undefined} subscribedServices
 * @returns {string[]}
 */
export function getActiveServiceKeys(subscribedServices) {
  const normalized = normalizeSubscribedServices(subscribedServices);
  return normalized === null ? [...ALL_SERVICE_KEYS] : normalized;
}

/**
 * Filter availability data strictly to the user's active subscribed services.
 * Supports:
 * - A compact `ServiceCountryMap` (`{ netflix: ['CA'], max: ['US'] }`) or full
 *   availability object (preserving filtered `logos` if present).
 * - An array of Detail country rows (`[{ code, country, providers: {...} }]`),
 *   pruning unsubscribed providers and dropping countries with none left.
 * - An array of provider summary/option objects (`[{ key, ... }]`).
 *
 * @template T
 * @param {T} availabilityMapOrList
 * @param {string[] | 'all' | null | undefined} subscribedServices
 * @returns {T}
 */
export function filterAvailabilityByServices(availabilityMapOrList, subscribedServices) {
  if (availabilityMapOrList == null || isAllServicesSelected(subscribedServices)) {
    return availabilityMapOrList;
  }
  const activeSet = new Set(getActiveServiceKeys(subscribedServices));

  if (Array.isArray(availabilityMapOrList)) {
    const filtered = [];
    for (const item of availabilityMapOrList) {
      if (!item || typeof item !== 'object') continue;
      if (item.providers && typeof item.providers === 'object') {
        const nextProviders = {};
        let hasAny = false;
        for (const [key, val] of Object.entries(item.providers)) {
          if (val && activeSet.has(key)) {
            nextProviders[key] = val;
            hasAny = true;
          }
        }
        if (hasAny) {
          filtered.push({ ...item, providers: nextProviders });
        }
      } else if (typeof item.key === 'string') {
        if (activeSet.has(item.key)) {
          filtered.push(item);
        }
      }
    }
    return /** @type {any} */ (filtered);
  }

  if (typeof availabilityMapOrList === 'object') {
    /** @type {Record<string, any>} */
    const next = {};
    for (const [key, value] of Object.entries(availabilityMapOrList)) {
      if (activeSet.has(key)) {
        next[key] = value;
      } else if (key === 'logos' && value && typeof value === 'object') {
        /** @type {Record<string, any>} */
        const nextLogos = {};
        for (const [logoKey, logoVal] of Object.entries(value)) {
          if (activeSet.has(logoKey)) {
            nextLogos[logoKey] = logoVal;
          }
        }
        next.logos = nextLogos;
      }
    }
    return /** @type {any} */ (next);
  }

  return availabilityMapOrList;
}

/**
 * Human-readable summary of subscribed services for Settings row display.
 *
 * @param {string[] | 'all' | null | undefined} subscribedServices
 * @returns {string}
 */
export function formatSubscribedServicesSummary(subscribedServices) {
  const normalized = normalizeSubscribedServices(subscribedServices);
  if (normalized === null) {
    return `All Services (${ALL_SERVICE_KEYS.length})`;
  }
  const labels = normalized.map((key) => SERVICE_LABELS[key] || key);
  if (labels.length <= 2) return labels.join(', ');
  return `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`;
}

export function getServiceLabel(serviceKey) {
  return serviceKey ? SERVICE_LABELS[serviceKey] || serviceKey : 'Any Service';
}

export const SERVICE_WATCH_URLS = {
  netflix: 'https://www.netflix.com/',
  amazon_prime_video: 'https://www.primevideo.com/',
  disney_plus: 'https://www.disneyplus.com/',
  apple_tv_plus: 'https://tv.apple.com/',
  max: 'https://www.max.com/',
  hulu: 'https://www.hulu.com/',
  paramount_plus: 'https://www.paramountplus.com/',
  peacock: 'https://www.peacocktv.com/',
  crunchyroll: 'https://www.crunchyroll.com/',
  mubi: 'https://mubi.com/',
  cbc_gem: 'https://gem.cbc.ca/',
  bbc_iplayer: 'https://www.bbc.co.uk/iplayer',
  channel_4: 'https://www.channel4.com/',
  itvx: 'https://www.itv.com/',
  sbs_on_demand: 'https://www.sbs.com.au/ondemand/',
  abc_iview: 'https://iview.abc.net.au/',
  kanopy: 'https://www.kanopy.com/',
};

/**
 * Build a safe destination URL for a streaming provider badge or country row.
 * Prefers TMDB's localized `/watch` hub when `tmdbId` is available so the user
 * lands directly on the title's watch links for that country, falling back to
 * the provider's homepage when `tmdbId` is absent.
 *
 * @param {{
 *   tmdbId?: number | string | null,
 *   mediaType?: string | null,
 *   countryCode?: string | null,
 *   serviceKey?: string | null,
 * }} [options]
 * @returns {string | null}
 */
export function buildWatchProviderUrl({
  tmdbId = null,
  mediaType = 'movie',
  countryCode = null,
  serviceKey = null,
} = {}) {
  const id = tmdbId != null && String(tmdbId).trim() ? String(tmdbId).trim() : null;
  if (id) {
    const kind = mediaType === 'tv' ? 'tv' : 'movie';
    const locale =
      typeof countryCode === 'string' && /^[A-Za-z]{2}$/.test(countryCode.trim())
        ? `?locale=${countryCode.trim().toUpperCase()}`
        : '';
    return `https://www.themoviedb.org/${kind}/${encodeURIComponent(id)}/watch${locale}`;
  }
  if (serviceKey && SERVICE_WATCH_URLS[serviceKey]) {
    return SERVICE_WATCH_URLS[serviceKey];
  }
  return null;
}

// Used when TMDB's `/watch/providers/regions` endpoint is unreachable. Covers
// the markets of the ten tracked services plus the major streaming markets.
export const FALLBACK_WATCH_REGIONS = [
  { code: 'AR', label: 'Argentina' },
  { code: 'AU', label: 'Australia' },
  { code: 'AT', label: 'Austria' },
  { code: 'BE', label: 'Belgium' },
  { code: 'BR', label: 'Brazil' },
  { code: 'CA', label: 'Canada' },
  { code: 'CL', label: 'Chile' },
  { code: 'CO', label: 'Colombia' },
  { code: 'CZ', label: 'Czech Republic' },
  { code: 'DK', label: 'Denmark' },
  { code: 'FI', label: 'Finland' },
  { code: 'FR', label: 'France' },
  { code: 'DE', label: 'Germany' },
  { code: 'GR', label: 'Greece' },
  { code: 'HK', label: 'Hong Kong' },
  { code: 'HU', label: 'Hungary' },
  { code: 'IN', label: 'India' },
  { code: 'ID', label: 'Indonesia' },
  { code: 'IE', label: 'Ireland' },
  { code: 'IL', label: 'Israel' },
  { code: 'IT', label: 'Italy' },
  { code: 'JP', label: 'Japan' },
  { code: 'MY', label: 'Malaysia' },
  { code: 'MX', label: 'Mexico' },
  { code: 'NL', label: 'Netherlands' },
  { code: 'NZ', label: 'New Zealand' },
  { code: 'NO', label: 'Norway' },
  { code: 'PH', label: 'Philippines' },
  { code: 'PL', label: 'Poland' },
  { code: 'PT', label: 'Portugal' },
  { code: 'SG', label: 'Singapore' },
  { code: 'ZA', label: 'South Africa' },
  { code: 'KR', label: 'South Korea' },
  { code: 'ES', label: 'Spain' },
  { code: 'SE', label: 'Sweden' },
  { code: 'CH', label: 'Switzerland' },
  { code: 'TW', label: 'Taiwan' },
  { code: 'TH', label: 'Thailand' },
  { code: 'TR', label: 'Turkey' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'US', label: 'United States' },
];

// ─── Pure matching ───────────────────────────────────────────────────────────

/**
 * Strip a full availability object (which carries `logos`, `confidence`, and
 * empty service arrays) down to the compact service → countries map we cache.
 * @param {object} availability
 * @returns {ServiceCountryMap}
 */
export function compactAvailabilityServices(availability) {
  /** @type {ServiceCountryMap} */
  const services = {};
  Object.keys(SERVICE_LABELS).forEach((key) => {
    const countries = availability?.[key];
    if (Array.isArray(countries) && countries.length) {
      services[key] = countries;
    }
  });
  return services;
}

/**
 * Service keys that stream the title in the given country.
 * @param {ServiceCountryMap | null | undefined} services
 * @param {string} countryCode
 * @returns {string[]}
 */
export function matchingServiceKeys(services, countryCode) {
  if (!services || !countryCode) return [];
  return Object.keys(SERVICE_LABELS).filter((key) => services[key]?.includes(countryCode));
}

/**
 * @param {ServiceCountryMap | null | undefined} services
 * @param {WhereToWatchFilter & { countryCode: string | null }} filter
 * @returns {boolean}
 *
 * A null/empty `countryCode` means "all countries": the title matches if it
 * streams *anywhere* (optionally narrowed to one service). This is what lets the
 * Home filter rest at "All countries" and still answer "on this service
 * somewhere" the moment a service is picked without a country.
 */
export function titleMatchesWhereToWatch(services, filter) {
  if (!services) return false;
  const countryCode = filter?.countryCode || null;
  const serviceKey = filter?.serviceKey || null;

  if (!countryCode) {
    if (serviceKey) return (services[serviceKey]?.length || 0) > 0;
    return Object.keys(SERVICE_LABELS).some((key) => (services[key]?.length || 0) > 0);
  }

  if (serviceKey) {
    return services[serviceKey]?.includes(countryCode) || false;
  }
  return matchingServiceKeys(services, countryCode).length > 0;
}

/**
 * Is a where-to-watch filter doing any narrowing? False when both facets are at
 * "All" (no country, any service) — the Home resting state, where nothing should
 * be filtered and no availability scan should run.
 * @param {{ code?: string } | null} country
 * @param {string | null} serviceKey
 */
export function isWhereFilterNarrowing(country, serviceKey) {
  return Boolean(country?.code) || Boolean(serviceKey);
}

/**
 * Tri-state where-to-watch matcher supporting multiple included and excluded
 * countries and services.
 * @param {ServiceCountryMap | null | undefined} services
 * @param {{
 *   includeCountries?: string[],
 *   excludeCountries?: string[],
 *   includeServices?: string[],
 *   excludeServices?: string[],
 * }} filter
 * @returns {boolean}
 */
export function titleMatchesWhereToWatchTriState(services, filter = {}) {
  const incC = Array.isArray(filter.includeCountries) ? filter.includeCountries.filter(Boolean) : [];
  const excC = Array.isArray(filter.excludeCountries) ? filter.excludeCountries.filter(Boolean) : [];
  const incS = Array.isArray(filter.includeServices) ? filter.includeServices.filter(Boolean) : [];
  const excS = Array.isArray(filter.excludeServices) ? filter.excludeServices.filter(Boolean) : [];

  const hasIncludes = incC.length > 0 || incS.length > 0;
  const hasExcludes = excC.length > 0 || excS.length > 0;
  if (!hasIncludes && !hasExcludes) return true;
  if (!services) return !hasIncludes;

  const allServiceKeys = Object.keys(SERVICE_LABELS);

  if (hasIncludes) {
    const candidateServices = incS.length > 0 ? incS : allServiceKeys;
    const includeMatched =
      incC.length > 0
        ? candidateServices.some((s) => incC.some((c) => services[s]?.includes(c)))
        : candidateServices.some((s) => (services[s]?.length || 0) > 0);
    if (!includeMatched) return false;
  }

  if (excS.length > 0) {
    const onExcludedService =
      incC.length > 0
        ? excS.some((s) => incC.some((c) => services[s]?.includes(c)))
        : excS.some((s) => (services[s]?.length || 0) > 0);
    if (onExcludedService) return false;
  }

  if (excC.length > 0) {
    const scopeServices = incS.length > 0 ? incS : allServiceKeys;
    const inExcludedCountry = scopeServices.some((s) =>
      excC.some((c) => services[s]?.includes(c)),
    );
    if (inExcludedCountry) return false;
  }

  return true;
}

export function isWhereTriStateNarrowing({
  includeCountries = [],
  excludeCountries = [],
  includeServices = [],
  excludeServices = [],
} = {}) {
  return (
    includeCountries.length > 0 ||
    excludeCountries.length > 0 ||
    includeServices.length > 0 ||
    excludeServices.length > 0
  );
}

/**
 * The library items a where-to-watch run should check: in the user's library
 * and, when a collection selection is given, in at least one selected
 * collection. `selectedCollectionIds` null/empty means all collections.
 * @param {WatchlistItem[]} items
 * @param {string[] | null} [selectedCollectionIds]
 * @returns {WatchlistItem[]}
 */
export function whereToWatchScopeItems(items, selectedCollectionIds = null) {
  const library = (items || []).filter(isInUserLibrary);
  if (!selectedCollectionIds?.length) return library;
  const selected = new Set(selectedCollectionIds);
  return library.filter((item) => item.collectionIds?.some((id) => selected.has(id)));
}

/**
 * Reorder a scope list so titles matching `priorityKeys` (e.g. visible Home
 * rails and Watch Next items) are checked first, preserving relative order
 * within both the prioritized prefix and the remaining tail.
 *
 * @param {WatchlistItem[]} items
 * @param {Iterable<string> | null | undefined} [priorityKeys]
 * @returns {WatchlistItem[]}
 */
export function prioritizeAvailabilityItems(items, priorityKeys = null) {
  if (!Array.isArray(items) || items.length <= 1 || !priorityKeys) {
    return Array.isArray(items) ? items : [];
  }
  const priorityOrder = new Map();
  let idx = 0;
  for (const key of priorityKeys) {
    if (key && !priorityOrder.has(key)) {
      priorityOrder.set(key, idx);
      idx += 1;
    }
  }
  if (priorityOrder.size === 0) return items;

  const prioritized = [];
  const rest = [];
  for (const item of items) {
    const key = watchlistEntryKey(item);
    if (key && priorityOrder.has(key)) {
      prioritized.push({ item, order: priorityOrder.get(key) });
    } else {
      rest.push(item);
    }
  }
  if (prioritized.length === 0) return items;

  prioritized.sort((a, b) => a.order - b.order);
  return [...prioritized.map((entry) => entry.item), ...rest];
}

/**
 * Format a live progress label for availability enrichment (e.g. "Checking 12/50…").
 *
 * @param {{ checked?: number, total?: number } | null | undefined} progress
 * @param {string} [fallback]
 * @returns {string}
 */
export function formatAvailabilityProgressLabel(progress, fallback = 'Checking availability…') {
  const total = Number(progress?.total);
  if (!Number.isFinite(total) || total <= 0) return fallback;
  const rawChecked = Number(progress?.checked) || 0;
  const checked = Math.min(Math.max(0, Math.floor(rawChecked)), Math.floor(total));
  return `Checking ${checked}/${Math.floor(total)}…`;
}

// ─── Availability cache ──────────────────────────────────────────────────────

/** @returns {{ entries: Object.<string, { t: number, services: ServiceCountryMap }> }} */
export function createEmptyAvailabilityCache() {
  return { entries: {} };
}

export function getFreshAvailability(cache, entryKey, now = Date.now()) {
  const entry = cache?.entries?.[entryKey];
  if (!entry || typeof entry.t !== 'number') return null;
  if (now - entry.t > AVAILABILITY_TTL_MS) return null;
  return entry.services || {};
}

export function setCachedAvailability(cache, entryKey, services, now = Date.now()) {
  cache.entries[entryKey] = { t: now, services };
}

/**
 * Drop expired entries, then the oldest entries beyond `maxEntries`. Mutates
 * and returns the cache.
 */
export function pruneAvailabilityCache(
  cache,
  { maxEntries = AVAILABILITY_CACHE_MAX_ENTRIES, ttlMs = AVAILABILITY_TTL_MS, now = Date.now() } = {},
) {
  const kept = Object.entries(cache.entries).filter(
    ([, entry]) => entry && typeof entry.t === 'number' && now - entry.t <= ttlMs,
  );
  kept.sort((a, b) => b[1].t - a[1].t);
  cache.entries = Object.fromEntries(kept.slice(0, maxEntries));
  return cache;
}

export async function loadAvailabilityCache(storage = AsyncStorage) {
  try {
    const raw = await storage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return createEmptyAvailabilityCache();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.entries !== 'object') {
      return createEmptyAvailabilityCache();
    }
    return { entries: parsed.entries || {} };
  } catch {
    return createEmptyAvailabilityCache();
  }
}

export async function persistAvailabilityCache(cache, storage = AsyncStorage, options = {}) {
  try {
    pruneAvailabilityCache(cache, options);
    await storage.setItem(CACHE_STORAGE_KEY, JSON.stringify({ entries: cache.entries }));
  } catch {
    // A failed cache write only costs re-fetching later; never surface it.
  }
}

// ─── Bulk availability check ─────────────────────────────────────────────────

/**
 * Ensure `cache` holds fresh availability for every item, fetching misses via
 * `fetchAvailability(mediaType, tmdbId)`. Per-item failures are counted, not
 * thrown, so one bad title (or going offline mid-run) still yields a usable
 * partial result.
 *
 * @param {WatchlistItem[]} items
 * @param {{
 *   cache: ReturnType<typeof createEmptyAvailabilityCache>,
 *   fetchAvailability: (mediaType: string, tmdbId: number) => Promise<object>,
 *   concurrency?: number,
 *   onProgress?: (progress: { checked: number, total: number }) => void,
 *   shouldContinue?: () => boolean,
 *   now?: () => number,
 * }} options
 * @returns {Promise<{ checked: number, fetched: number, failed: number, cancelled: boolean }>}
 */
export async function ensureAvailabilityForItems(
  items,
  { cache, fetchAvailability, concurrency = 4, onProgress, shouldContinue, now = Date.now },
) {
  const queue = items.filter((item) => watchlistEntryKey(item));
  const total = queue.length;
  let checked = 0;
  let fetched = 0;
  let failed = 0;
  let cancelled = false;
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < queue.length) {
      if (shouldContinue && !shouldContinue()) {
        cancelled = true;
        return;
      }
      const item = queue[nextIndex];
      nextIndex += 1;
      const entryKey = watchlistEntryKey(item);

      if (!getFreshAvailability(cache, entryKey, now())) {
        try {
          const availability = await fetchAvailability(item.mediaType, item.tmdbId);
          setCachedAvailability(cache, entryKey, compactAvailabilityServices(availability), now());
          fetched += 1;
        } catch {
          failed += 1;
        }
      }

      checked += 1;
      onProgress?.({ checked, total });
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, () =>
    worker(),
  );
  await Promise.all(workers);

  return { checked, fetched, failed, cancelled };
}

// ─── Filter preferences ──────────────────────────────────────────────────────

/** @type {Set<(prefs: { countryCode: string, countryLabel: string, serviceKey: string | null, subscribedServices: string[] | null }) => void>} */
const whereToWatchPrefsListeners = new Set();

/**
 * Subscribe to live updates whenever `saveWhereToWatchPrefs` persists changes.
 * Returns an unsubscribe function.
 *
 * @param {(prefs: { countryCode: string, countryLabel: string, serviceKey: string | null, subscribedServices: string[] | null }) => void} listener
 * @returns {() => void}
 */
export function subscribeWhereToWatchPrefs(listener) {
  if (typeof listener !== 'function') return () => {};
  whereToWatchPrefsListeners.add(listener);
  return () => {
    whereToWatchPrefsListeners.delete(listener);
  };
}

/**
 * Last-used country/service and subscribed streaming services, so filters and
 * availability views stay in sync with the user's preferences.
 * Collection selection intentionally resets to "all" each session.
 */
export async function loadWhereToWatchPrefs(storage = AsyncStorage) {
  const fallback = {
    countryCode: DEFAULT_WHERE_TO_WATCH_COUNTRY.code,
    countryLabel: DEFAULT_WHERE_TO_WATCH_COUNTRY.label,
    serviceKey: null,
    subscribedServices: null,
  };
  try {
    const raw = await storage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    const hasCountry = typeof parsed.countryCode === 'string' && Boolean(parsed.countryCode.trim());
    return {
      countryCode: hasCountry ? parsed.countryCode : fallback.countryCode,
      countryLabel: hasCountry
        ? typeof parsed.countryLabel === 'string' && parsed.countryLabel.trim()
          ? parsed.countryLabel
          : parsed.countryCode
        : fallback.countryLabel,
      serviceKey:
        typeof parsed.serviceKey === 'string' && SERVICE_LABELS[parsed.serviceKey]
          ? parsed.serviceKey
          : null,
      subscribedServices: normalizeSubscribedServices(parsed.subscribedServices),
    };
  } catch {
    return fallback;
  }
}

export async function saveWhereToWatchPrefs(prefs, storage = AsyncStorage) {
  try {
    const needsExisting =
      !prefs ||
      prefs.countryCode === undefined ||
      prefs.subscribedServices === undefined;
    const existing = needsExisting ? await loadWhereToWatchPrefs(storage) : null;

    const countryCode =
      typeof prefs?.countryCode === 'string' && prefs.countryCode.trim()
        ? prefs.countryCode
        : existing?.countryCode || DEFAULT_WHERE_TO_WATCH_COUNTRY.code;
    const countryLabel =
      typeof prefs?.countryLabel === 'string' && prefs.countryLabel.trim()
        ? prefs.countryLabel
        : prefs?.countryCode
          ? prefs.countryCode
          : existing?.countryLabel || DEFAULT_WHERE_TO_WATCH_COUNTRY.label;
    const serviceKey =
      prefs?.serviceKey !== undefined
        ? typeof prefs.serviceKey === 'string' && SERVICE_LABELS[prefs.serviceKey]
          ? prefs.serviceKey
          : null
        : existing?.serviceKey || null;
    const subscribedServices =
      prefs?.subscribedServices !== undefined
        ? normalizeSubscribedServices(prefs.subscribedServices)
        : existing?.subscribedServices ?? null;

    const nextPrefs = {
      countryCode,
      countryLabel,
      serviceKey,
      subscribedServices,
    };

    await storage.setItem(PREFS_STORAGE_KEY, JSON.stringify(nextPrefs));

    whereToWatchPrefsListeners.forEach((listener) => {
      try {
        listener(nextPrefs);
      } catch {
        // Isolate listener failures so one screen cannot block others.
      }
    });
  } catch {
    // Losing the pref only means the filter reopens with defaults.
  }
}
