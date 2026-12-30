import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVAILABILITY_TTL_MS,
  WHERE_TO_WATCH_SERVICES,
  buildWatchProviderUrl,
  compactAvailabilityServices,
  createEmptyAvailabilityCache,
  ensureAvailabilityForItems,
  filterAvailabilityByServices,
  formatSubscribedServicesSummary,
  getActiveServiceKeys,
  getFreshAvailability,
  isAllServicesSelected,
  isWhereFilterNarrowing,
  loadAvailabilityCache,
  loadWhereToWatchPrefs,
  matchingServiceKeys,
  normalizeSubscribedServices,
  persistAvailabilityCache,
  pruneAvailabilityCache,
  saveWhereToWatchPrefs,
  setCachedAvailability,
  subscribeWhereToWatchPrefs,
  titleMatchesWhereToWatch,
  whereToWatchScopeItems,
} from '../src/lib/whereToWatch.js';

function createMemoryStorage(initialEntries = []) {
  const values = new Map(initialEntries);
  return {
    values,
    async getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    async setItem(key, value) {
      values.set(key, value);
    },
  };
}

// ─── Matching ────────────────────────────────────────────────────────────────

test('compactAvailabilityServices keeps only non-empty tracked services', () => {
  const services = compactAvailabilityServices({
    netflix: ['CA', 'US'],
    max: [],
    logos: { netflix: '/n.png' },
    confidence: 'show',
    not_a_service: ['CA'],
  });
  assert.deepEqual(services, { netflix: ['CA', 'US'] });
});

test('titleMatchesWhereToWatch matches a specific service in a country', () => {
  const services = { netflix: ['CA', 'US'], amazon_prime_video: ['GB'] };
  assert.equal(titleMatchesWhereToWatch(services, { countryCode: 'CA', serviceKey: 'netflix' }), true);
  assert.equal(
    titleMatchesWhereToWatch(services, { countryCode: 'GB', serviceKey: 'netflix' }),
    false,
  );
});

test('titleMatchesWhereToWatch with any service matches any provider in the country', () => {
  const services = { amazon_prime_video: ['GB'] };
  assert.equal(titleMatchesWhereToWatch(services, { countryCode: 'GB', serviceKey: null }), true);
  assert.equal(titleMatchesWhereToWatch(services, { countryCode: 'CA', serviceKey: null }), false);
  assert.equal(titleMatchesWhereToWatch(null, { countryCode: 'GB', serviceKey: null }), false);
});

test('titleMatchesWhereToWatch "all countries" (no country) matches a service streaming anywhere', () => {
  const services = { amazon_prime_video: ['GB', 'DE'] };
  // Service picked, country left at All → streams on Prime somewhere.
  assert.equal(
    titleMatchesWhereToWatch(services, { countryCode: null, serviceKey: 'amazon_prime_video' }),
    true,
  );
  // A different service the title isn't on anywhere.
  assert.equal(titleMatchesWhereToWatch(services, { countryCode: null, serviceKey: 'netflix' }), false);
});

test('titleMatchesWhereToWatch "all countries" + any service matches any availability at all', () => {
  assert.equal(titleMatchesWhereToWatch({ netflix: ['JP'] }, { countryCode: null, serviceKey: null }), true);
  assert.equal(titleMatchesWhereToWatch({}, { countryCode: null, serviceKey: null }), false);
  assert.equal(titleMatchesWhereToWatch(null, { countryCode: null, serviceKey: null }), false);
});

test('isWhereFilterNarrowing is false only when both facets are All', () => {
  assert.equal(isWhereFilterNarrowing(null, null), false);
  assert.equal(isWhereFilterNarrowing({ code: 'CA' }, null), true);
  assert.equal(isWhereFilterNarrowing(null, 'netflix'), true);
  assert.equal(isWhereFilterNarrowing({ code: 'CA' }, 'netflix'), true);
});

test('matchingServiceKeys lists every service streaming in the country', () => {
  const services = { netflix: ['CA'], cbc_gem: ['CA'], max: ['US'] };
  assert.deepEqual(matchingServiceKeys(services, 'CA'), ['netflix', 'cbc_gem']);
  assert.deepEqual(matchingServiceKeys(services, 'FR'), []);
});

// ─── Scope selection ─────────────────────────────────────────────────────────

test('whereToWatchScopeItems defaults to the whole library and drops removed titles', () => {
  const items = [
    { tmdbId: 1, mediaType: 'movie', status: 'saved', collectionIds: ['a'] },
    { tmdbId: 2, mediaType: 'movie', status: 'dropped', collectionIds: ['a'] },
    { tmdbId: 3, mediaType: 'tv', status: 'watched', collectionIds: ['b'] },
  ];
  assert.deepEqual(
    whereToWatchScopeItems(items).map((item) => item.tmdbId),
    [1, 3],
  );
});

test('whereToWatchScopeItems restricts to selected collections', () => {
  const items = [
    { tmdbId: 1, mediaType: 'movie', status: 'saved', collectionIds: ['a'] },
    { tmdbId: 2, mediaType: 'movie', status: 'saved', collectionIds: ['b'] },
    { tmdbId: 3, mediaType: 'movie', status: 'saved', collectionIds: ['a', 'b'] },
  ];
  assert.deepEqual(
    whereToWatchScopeItems(items, ['b']).map((item) => item.tmdbId),
    [2, 3],
  );
});

// ─── Cache TTL and pruning ───────────────────────────────────────────────────

test('getFreshAvailability honours the TTL', () => {
  const cache = createEmptyAvailabilityCache();
  const t0 = 1_000_000;
  setCachedAvailability(cache, 'movie:1', { netflix: ['CA'] }, t0);

  assert.deepEqual(getFreshAvailability(cache, 'movie:1', t0 + 1000), { netflix: ['CA'] });
  assert.equal(getFreshAvailability(cache, 'movie:1', t0 + AVAILABILITY_TTL_MS + 1), null);
  assert.equal(getFreshAvailability(cache, 'movie:2', t0), null);
});

test('pruneAvailabilityCache drops expired entries and caps at maxEntries newest-first', () => {
  const cache = createEmptyAvailabilityCache();
  const t0 = 1_000_000;
  setCachedAvailability(cache, 'movie:old', { netflix: ['CA'] }, t0 - AVAILABILITY_TTL_MS - 1);
  setCachedAvailability(cache, 'movie:1', {}, t0 - 300);
  setCachedAvailability(cache, 'movie:2', {}, t0 - 200);
  setCachedAvailability(cache, 'movie:3', {}, t0 - 100);

  pruneAvailabilityCache(cache, { maxEntries: 2, now: t0 });
  assert.deepEqual(Object.keys(cache.entries).sort(), ['movie:2', 'movie:3']);
});

test('availability cache round-trips through storage', async () => {
  const storage = createMemoryStorage();
  const cache = createEmptyAvailabilityCache();
  setCachedAvailability(cache, 'tv:42', { max: ['US'] }, 500);

  await persistAvailabilityCache(cache, storage, { now: 1000 });
  const reloaded = await loadAvailabilityCache(storage);
  assert.deepEqual(getFreshAvailability(reloaded, 'tv:42', 1000), { max: ['US'] });
});

test('loadAvailabilityCache tolerates corrupt payloads', async () => {
  const storage = createMemoryStorage([
    ['find-streamer/where-to-watch/availability-cache/v1', '{not json'],
  ]);
  const cache = await loadAvailabilityCache(storage);
  assert.deepEqual(cache, { entries: {} });
});

// ─── Bulk check ──────────────────────────────────────────────────────────────

test('ensureAvailabilityForItems fetches only stale/missing titles and reports progress', async () => {
  const cache = createEmptyAvailabilityCache();
  const t0 = 1_000_000;
  setCachedAvailability(cache, 'movie:1', { netflix: ['CA'] }, t0 - 1000);

  const fetchedIds = [];
  const progress = [];
  const items = [
    { tmdbId: 1, mediaType: 'movie', title: 'Cached' },
    { tmdbId: 2, mediaType: 'movie', title: 'Fresh fetch' },
    { tmdbId: 3, mediaType: 'tv', title: 'Failing fetch' },
  ];

  const result = await ensureAvailabilityForItems(items, {
    cache,
    now: () => t0,
    concurrency: 2,
    onProgress: (p) => progress.push({ ...p }),
    fetchAvailability: async (mediaType, tmdbId) => {
      fetchedIds.push(`${mediaType}:${tmdbId}`);
      if (tmdbId === 3) throw new Error('offline');
      return { netflix: ['US'], max: [] };
    },
  });

  assert.deepEqual(fetchedIds.sort(), ['movie:2', 'tv:3']);
  assert.equal(result.checked, 3);
  assert.equal(result.fetched, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.cancelled, false);
  assert.equal(progress.length, 3);
  assert.deepEqual(progress[progress.length - 1], { checked: 3, total: 3 });
  assert.deepEqual(getFreshAvailability(cache, 'movie:2', t0), { netflix: ['US'] });
  assert.equal(getFreshAvailability(cache, 'tv:3', t0), null);
});

test('ensureAvailabilityForItems stops when shouldContinue turns false', async () => {
  const cache = createEmptyAvailabilityCache();
  let fetches = 0;
  const items = Array.from({ length: 10 }, (_, index) => ({
    tmdbId: index + 1,
    mediaType: 'movie',
    title: `Movie ${index + 1}`,
  }));

  const result = await ensureAvailabilityForItems(items, {
    cache,
    concurrency: 1,
    shouldContinue: () => fetches < 3,
    fetchAvailability: async () => {
      fetches += 1;
      return {};
    },
  });

  assert.equal(result.cancelled, true);
  assert.ok(result.checked < items.length);
});

// ─── Prefs ───────────────────────────────────────────────────────────────────

test('where-to-watch prefs round-trip and fall back to Canada', async () => {
  const storage = createMemoryStorage();

  const defaults = await loadWhereToWatchPrefs(storage);
  assert.deepEqual(defaults, {
    countryCode: 'CA',
    countryLabel: 'Canada',
    serviceKey: null,
    subscribedServices: null,
  });

  await saveWhereToWatchPrefs(
    { countryCode: 'GB', countryLabel: 'United Kingdom', serviceKey: 'netflix' },
    storage,
  );
  const reloaded = await loadWhereToWatchPrefs(storage);
  assert.deepEqual(reloaded, {
    countryCode: 'GB',
    countryLabel: 'United Kingdom',
    serviceKey: 'netflix',
    subscribedServices: null,
  });
});

test('prefs with an unknown service key fall back to any service', async () => {
  const storage = createMemoryStorage([
    [
      'find-streamer/where-to-watch/prefs/v1',
      JSON.stringify({ countryCode: 'US', countryLabel: 'United States', serviceKey: 'disney' }),
    ],
  ]);
  const prefs = await loadWhereToWatchPrefs(storage);
  assert.deepEqual(prefs, {
    countryCode: 'US',
    countryLabel: 'United States',
    serviceKey: null,
    subscribedServices: null,
  });
});

// ─── Subscribed services ─────────────────────────────────────────────────────

test('subscribedServices persistence, partial updates, and pub/sub notifications', async () => {
  const storage = createMemoryStorage();
  const received = [];
  const unsubscribe = subscribeWhereToWatchPrefs((prefs) => received.push(prefs));

  try {
    await saveWhereToWatchPrefs(
      {
        countryCode: 'CA',
        countryLabel: 'Canada',
        serviceKey: null,
        subscribedServices: ['bbc_iplayer', 'netflix', 'invalid_service', 'netflix'],
      },
      storage,
    );

    const loaded = await loadWhereToWatchPrefs(storage);
    // Deduplicated, validated, and ordered canonically by SERVICE_LABELS
    assert.deepEqual(loaded.subscribedServices, ['netflix', 'bbc_iplayer']);
    assert.equal(received.length, 1);
    assert.deepEqual(received[0].subscribedServices, ['netflix', 'bbc_iplayer']);

    // Changing only country preserves existing subscribedServices
    await saveWhereToWatchPrefs(
      { countryCode: 'GB', countryLabel: 'United Kingdom', serviceKey: null },
      storage,
    );
    const afterCountryChange = await loadWhereToWatchPrefs(storage);
    assert.equal(afterCountryChange.countryCode, 'GB');
    assert.deepEqual(afterCountryChange.subscribedServices, ['netflix', 'bbc_iplayer']);
    assert.equal(received.length, 2);

    // Switching back to All Available Services (null) clears custom subset
    await saveWhereToWatchPrefs({ subscribedServices: null }, storage);
    const afterResetAll = await loadWhereToWatchPrefs(storage);
    assert.equal(afterResetAll.countryCode, 'GB');
    assert.equal(afterResetAll.subscribedServices, null);
    assert.equal(received.length, 3);
  } finally {
    unsubscribe();
  }

  // Unsubscribed listener no longer fires
  await saveWhereToWatchPrefs({ subscribedServices: ['cbc_gem'] }, storage);
  assert.equal(received.length, 3);
});

test('getActiveServiceKeys and isAllServicesSelected handle All mode and custom subsets', () => {
  const allKeys = WHERE_TO_WATCH_SERVICES.map((s) => s.key);
  assert.equal(allKeys.length, 17);

  assert.equal(isAllServicesSelected(null), true);
  assert.equal(isAllServicesSelected(undefined), true);
  assert.equal(isAllServicesSelected('all'), true);
  assert.equal(isAllServicesSelected([]), true);
  assert.equal(isAllServicesSelected(allKeys), true);
  assert.deepEqual(getActiveServiceKeys(null), allKeys);
  assert.deepEqual(getActiveServiceKeys('all'), allKeys);

  assert.equal(isAllServicesSelected(['netflix', 'cbc_gem']), false);
  assert.deepEqual(getActiveServiceKeys(['cbc_gem', 'netflix', 'unknown']), ['netflix', 'cbc_gem']);
  assert.equal(normalizeSubscribedServices(allKeys), null);
});

test('filterAvailabilityByServices filters maps, detail rows, and provider summaries across countries', () => {
  const availabilityMap = {
    netflix: ['CA', 'US'],
    max: ['US'],
    bbc_iplayer: ['GB'],
  };

  // All Services mode returns unchanged
  assert.deepEqual(filterAvailabilityByServices(availabilityMap, null), availabilityMap);

  // Subscribed subset keeps only subscribed services across any country
  assert.deepEqual(filterAvailabilityByServices(availabilityMap, ['netflix', 'bbc_iplayer']), {
    netflix: ['CA', 'US'],
    bbc_iplayer: ['GB'],
  });
  assert.deepEqual(filterAvailabilityByServices(availabilityMap, ['cbc_gem']), {});

  // Detail country rows: drops unsubscribed providers and countries with no subscribed providers
  const detailRows = [
    { code: 'CA', country: 'Canada', providers: { netflix: true, max: false } },
    { code: 'US', country: 'United States', providers: { max: true, hulu: true } },
    { code: 'GB', country: 'United Kingdom', providers: { bbc_iplayer: true, netflix: true } },
  ];
  assert.deepEqual(filterAvailabilityByServices(detailRows, ['netflix']), [
    { code: 'CA', country: 'Canada', providers: { netflix: true } },
    { code: 'GB', country: 'United Kingdom', providers: { netflix: true } },
  ]);
  assert.deepEqual(filterAvailabilityByServices(detailRows, ['cbc_gem']), []);

  // Provider summary list
  const summary = [
    { key: 'netflix', label: 'Netflix', count: 2 },
    { key: 'max', label: 'Max', count: 1 },
    { key: 'bbc_iplayer', label: 'BBC iPlayer', count: 1 },
  ];
  assert.deepEqual(filterAvailabilityByServices(summary, ['netflix', 'bbc_iplayer']), [
    { key: 'netflix', label: 'Netflix', count: 2 },
    { key: 'bbc_iplayer', label: 'BBC iPlayer', count: 1 },
  ]);
});

test('formatSubscribedServicesSummary formats All and custom subsets concisely', () => {
  assert.equal(formatSubscribedServicesSummary(null), 'All Services (17)');
  assert.equal(formatSubscribedServicesSummary(['netflix']), 'Netflix');
  assert.equal(formatSubscribedServicesSummary(['netflix', 'cbc_gem']), 'Netflix, CBC Gem');
  assert.equal(
    formatSubscribedServicesSummary(['netflix', 'cbc_gem', 'bbc_iplayer']),
    'Netflix, CBC Gem +1',
  );
});

// ─── Watch provider deep links ───────────────────────────────────────────────

test('buildWatchProviderUrl builds localized TMDB watch page URLs when tmdbId is present', () => {
  assert.equal(
    buildWatchProviderUrl({ tmdbId: 155, mediaType: 'movie', countryCode: 'ca' }),
    'https://www.themoviedb.org/movie/155/watch?locale=CA',
  );
  assert.equal(
    buildWatchProviderUrl({ tmdbId: 1396, mediaType: 'tv', countryCode: 'US' }),
    'https://www.themoviedb.org/tv/1396/watch?locale=US',
  );
  assert.equal(
    buildWatchProviderUrl({ tmdbId: 155, mediaType: 'movie' }),
    'https://www.themoviedb.org/movie/155/watch',
  );
});

test('buildWatchProviderUrl falls back to provider homepage when tmdbId is missing', () => {
  assert.equal(
    buildWatchProviderUrl({ serviceKey: 'disney_plus' }),
    'https://www.disneyplus.com/',
  );
  assert.equal(
    buildWatchProviderUrl({ serviceKey: 'mubi' }),
    'https://mubi.com/',
  );
  assert.equal(buildWatchProviderUrl({ serviceKey: 'unknown_service' }), null);
  assert.equal(buildWatchProviderUrl(), null);
});
