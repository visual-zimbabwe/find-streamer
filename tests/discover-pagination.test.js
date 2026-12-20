import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPrefetchNextPage, reconcilePaginatedTotal } from '../src/lib/discoverPagination.js';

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
