// Discover pagination trigger — the predicate behind the FlatList `onEndReached`
// prefetch. Kept pure and separate from the component so the guard contract is
// unit-testable: `loadMore()` in the view-model already protects against
// double-fire and the page bound, but the auto-trigger needs the extra guards
// the manual "Load More" button used to provide implicitly.
//
//  - `hasSearched`  — pre-search / the trending rail is a single fixed page, so
//                     there is nothing to paginate; onEndReached is inert there.
//  - `loading`      — a fresh search (or a refine) is in flight; wait for it.
//  - `loadingMore`  — a page is already being fetched.
//  - `loadMoreError`— a page failed. Without this the auto-trigger would re-fire
//                     the failing request on every scroll frame (Rec #3); the
//                     user re-arms it deliberately via the inline "Tap to retry".
//  - `hasMore`      — there is another page to fetch.
export function shouldPrefetchNextPage({
  hasSearched,
  loading,
  loadingMore,
  loadMoreError,
  hasMore,
} = {}) {
  if (!hasSearched) return false;
  if (loading || loadingMore) return false;
  if (loadMoreError) return false;
  if (!hasMore) return false;
  return true;
}

/**
 * Reconcile `totalResults` and `isEstimated` after a paginated `loadMore()`
 * finishes. For client-filtered queries (like TV Number-of-Seasons) where page 1
 * only had a sample-extrapolated estimate:
 *  - When the final page completes (`isLastPage`), lock to the exact loaded count
 *    and clear the estimated flag.
 *  - While more pages remain, never let `totalResults` stay below `loadedCount`.
 */
export function reconcilePaginatedTotal({
  loadedCount = 0,
  totalResults = 0,
  isEstimated = false,
  isLastPage = false,
} = {}) {
  const safeLoaded = Math.max(0, Number(loadedCount) || 0);
  const safeTotal = Math.max(0, Number(totalResults) || 0);
  if (isEstimated && isLastPage) {
    return { totalResults: safeLoaded, isEstimated: false };
  }
  return {
    totalResults: Math.max(safeTotal, safeLoaded),
    isEstimated: Boolean(isEstimated),
  };
}
