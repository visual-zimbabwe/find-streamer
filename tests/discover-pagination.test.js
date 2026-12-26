import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldPrefetchNextPage,
  reconcilePaginatedTotal,
  dedupeDiscoverItems,
  canonicalFilterSignatureWithoutSort,
  canonicalDiscoverQueryKey,
  createDiscoverQueryCache,
  filterReleasedDiscoverItems,
} from '../src/lib/discoverPagination.js';

const READY = {
  hasSearched: true,
  loading: false,
  loadingMore: false,
  loadMoreError: null,
  hasMore: true,
};

test('prefetch: fires when searched, idle, error-free, and more pages remain', () => {
  assert.equal(shouldPrefetchNextPage(READY), true);
});

test('prefetch: never fires before the first search (trending rail is one page)', () => {
  assert.equal(shouldPrefetchNextPage({ ...READY, hasSearched: false }), false);
});

test('prefetch: waits while a fresh search or refine is loading', () => {
  assert.equal(shouldPrefetchNextPage({ ...READY, loading: true }), false);
});

test('prefetch: does not stack a second page while one is in flight', () => {
  assert.equal(shouldPrefetchNextPage({ ...READY, loadingMore: true }), false);
});

test('prefetch: stops after a failed page so it cannot thrash the request (Rec #3)', () => {
  assert.equal(
    shouldPrefetchNextPage({ ...READY, loadMoreError: "Couldn't load more." }),
    false,
  );
});

test('prefetch: stops at the last page', () => {
  assert.equal(shouldPrefetchNextPage({ ...READY, hasMore: false }), false);
});

test('prefetch: a bare/empty call is safe and returns false', () => {
  assert.equal(shouldPrefetchNextPage(), false);
  assert.equal(shouldPrefetchNextPage({}), false);
});

test('reconcilePaginatedTotal: raises totalResults when loaded items exceed an underestimate', () => {
  assert.deepEqual(
    reconcilePaginatedTotal({
      loadedCount: 24,
      totalResults: 18,
      isEstimated: true,
      isLastPage: false,
    }),
    { totalResults: 24, isEstimated: true },
  );
});

test('reconcilePaginatedTotal: locks to exact loaded count and clears estimated flag on last page', () => {
  assert.deepEqual(
    reconcilePaginatedTotal({
      loadedCount: 27,
      totalResults: 18,
      isEstimated: true,
      isLastPage: true,
    }),
    { totalResults: 27, isEstimated: false },
  );
  // Also handles overestimates cleanly once all pages are scanned
  assert.deepEqual(
    reconcilePaginatedTotal({
      loadedCount: 12,
      totalResults: 18,
      isEstimated: true,
      isLastPage: true,
    }),
    { totalResults: 12, isEstimated: false },
  );
});

test('reconcilePaginatedTotal: preserves non-estimated totals', () => {
  assert.deepEqual(
    reconcilePaginatedTotal({
      loadedCount: 40,
      totalResults: 120,
      isEstimated: false,
      isLastPage: false,
    }),
    { totalResults: 120, isEstimated: false },
  );
});

test('dedupeDiscoverItems: deduplicates across pages and within incoming while preserving movie/tv collisions', () => {
  const page1 = [
    { mediaType: 'movie', tmdbId: 101, title: 'A' },
    { mediaType: 'movie', tmdbId: 102, title: 'B' },
  ];
  const page2 = [
    { mediaType: 'movie', tmdbId: 102, title: 'B dup' },
    { mediaType: 'tv', tmdbId: 102, title: 'B tv same id' },
    { mediaType: 'movie', tmdbId: 103, title: 'C' },
    { mediaType: 'movie', tmdbId: 103, title: 'C dup in page 2' },
  ];
  const merged = dedupeDiscoverItems(page1, page2);
  assert.deepEqual(
    merged.map((x) => `${x.mediaType}:${x.tmdbId}`),
    ['movie:101', 'movie:102', 'tv:102', 'movie:103'],
  );
  // Returns previous reference when nothing new is added
  assert.equal(dedupeDiscoverItems(page1, [page1[0]]), page1);
});

test('canonicalFilterSignatureWithoutSort: sort-invariant and ignores orphaned watchRegion', () => {
  const base = {
    mediaType: 'movie',
    genreIds: [18],
    sortBy: 'popularity.desc',
    watchServiceKey: null,
    watchRegion: null,
    watchRegionLabel: null,
  };
  const resorted = { ...base, sortBy: 'vote_average.desc' };
  const clearedStreaming = {
    ...base,
    watchServiceKey: null,
    watchRegion: 'US',
    watchRegionLabel: 'United States',
  };
  assert.equal(
    canonicalFilterSignatureWithoutSort(base),
    canonicalFilterSignatureWithoutSort(resorted),
  );
  assert.equal(
    canonicalFilterSignatureWithoutSort(base),
    canonicalFilterSignatureWithoutSort(clearedStreaming),
  );
  const activeStreaming = { ...base, watchServiceKey: 'netflix', watchRegion: 'US' };
  assert.notEqual(
    canonicalFilterSignatureWithoutSort(base),
    canonicalFilterSignatureWithoutSort(activeStreaming),
  );
});

test('canonicalDiscoverQueryKey: distinguishes sortBy and page, ignores display-only labels', () => {
  const f1 = { mediaType: 'movie', sortBy: 'popularity.desc', watchRegionLabel: 'United States' };
  const f2 = { mediaType: 'movie', sortBy: 'popularity.desc', watchRegionLabel: 'USA' };
  const f3 = { mediaType: 'movie', sortBy: 'vote_average.desc' };
  assert.equal(canonicalDiscoverQueryKey(f1, 1), canonicalDiscoverQueryKey(f2, 1));
  assert.notEqual(canonicalDiscoverQueryKey(f1, 1), canonicalDiscoverQueryKey(f1, 2));
  assert.notEqual(canonicalDiscoverQueryKey(f1, 1), canonicalDiscoverQueryKey(f3, 1));
});

test('createDiscoverQueryCache: caches hits, deduplicates in-flight promises, enforces TTL & LRU, never caches errors', async () => {
  let clock = 1000;
  const cache = createDiscoverQueryCache({ maxEntries: 2, ttlMs: 500, now: () => clock });

  // 1. In-flight deduplication (concurrent preview + search share one fetch)
  let calls = 0;
  let resolveFetch;
  const fetcher = () => {
    calls += 1;
    return new Promise((resolve) => {
      resolveFetch = resolve;
    });
  };
  const p1 = cache.getOrFetch('k1', fetcher);
  const p2 = cache.getOrFetch('k1', fetcher);
  assert.equal(calls, 1);
  resolveFetch({ results: [{ tmdbId: 1 }], totalResults: 1 });
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(r1, r2);
  assert.equal(cache.size(), 1);

  // 2. Subsequent hit is served from cache without calling fetcher
  const r3 = await cache.getOrFetch('k1', () => {
    calls += 1;
    return Promise.resolve({ results: [] });
  });
  assert.equal(calls, 1);
  assert.deepEqual(r3, r1);

  // 3. LRU eviction (maxEntries = 2): access k1, add k2, add k3 -> k2 evicted? Wait:
  // k1 is in cache -> add k2 -> access k1 (refreshes k1) -> add k3 -> k2 evicted!
  await cache.getOrFetch('k2', () => Promise.resolve({ id: 2 }));
  assert.notEqual(cache.get('k1'), null);
  await cache.getOrFetch('k3', () => Promise.resolve({ id: 3 }));
  assert.equal(cache.size(), 2);
  assert.notEqual(cache.get('k1'), null);
  assert.equal(cache.get('k2'), null);
  assert.notEqual(cache.get('k3'), null);

  // 4. TTL expiration
  clock += 600;
  assert.equal(cache.get('k1'), null);

  // 5. Errors are never cached and can be retried cleanly
  let flakyAttempts = 0;
  await assert.rejects(
    cache.getOrFetch('flaky', () => {
      flakyAttempts += 1;
      return Promise.reject(new Error('network blip'));
    }),
    /network blip/,
  );
  const recovered = await cache.getOrFetch('flaky', () => {
    flakyAttempts += 1;
    return Promise.resolve({ ok: true });
  });
  assert.equal(flakyAttempts, 2);
  assert.deepEqual(recovered, { ok: true });
});

test('filterReleasedDiscoverItems: drops unreleased future titles unless allowUnreleased is true', () => {
  const now = new Date(2026, 3, 15); // April 15, 2026
  const items = [
    { tmdbId: 1, title: 'Released', releaseDate: '2026-03-01', year: '2026' },
    { tmdbId: 2, title: 'Future Same Year', releaseDate: '2026-07-17', year: '2026' },
    { tmdbId: 3, title: 'Future Next Year', year: '2027' },
    { tmdbId: 4, title: 'Released Today', releaseDate: '2026-04-15', year: '2026' },
    { tmdbId: 5, title: 'Classic No Full Date', year: '1999' },
  ];
  const filtered = filterReleasedDiscoverItems(items, { now });
  assert.deepEqual(
    filtered.map((x) => x.tmdbId),
    [1, 4, 5],
  );
  const unfiltered = filterReleasedDiscoverItems(items, { allowUnreleased: true, now });
  assert.equal(unfiltered.length, 5);
});
