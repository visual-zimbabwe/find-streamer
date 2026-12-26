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

/**
 * Deduplicate and append incoming Discover items onto an existing result list.
 * Items are keyed by `${mediaType}:${tmdbId}` so a movie and a TV show that
 * happen to share the same numeric TMDB ID are both preserved.
 */
export function dedupeDiscoverItems(previous = [], incoming = []) {
  const prevList = Array.isArray(previous) ? previous : [];
  const nextList = Array.isArray(incoming) ? incoming : [];
  const seen = new Set(prevList.map((item) => `${item.mediaType}:${item.tmdbId}`));
  const add = [];
  for (const item of nextList) {
    if (!item) continue;
    const key = `${item.mediaType}:${item.tmdbId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    add.push(item);
  }
  return add.length > 0 ? [...prevList, ...add] : prevList;
}

/**
 * Compute a canonical JSON signature of all Discover filter fields EXCEPT
 * `sortBy`. Also ignores orphaned `watchRegion`/`watchRegionLabel` when no
 * streaming service is active so clearing streaming returns to the exact same
 * signature as default filters.
 */
export function canonicalFilterSignatureWithoutSort(f) {
  if (!f) return '';
  const {
    sortBy: _ignoredSortBy,
    watchRegion,
    watchRegionLabel: _ignoredWatchRegionLabel,
    ...rest
  } = f;
  return JSON.stringify({
    ...rest,
    watchRegion: f.watchServiceKey ? watchRegion || null : null,
  });
}

/**
 * Canonical cache key for a concrete Discover API request (includes sortBy and
 * page, omits display-only fields like watchRegionLabel).
 */
export function canonicalDiscoverQueryKey(apiFilters, page = 1) {
  if (!apiFilters) return `empty:${page}`;
  const { watchRegionLabel: _ignoredLabel, page: _ignoredPage, ...rest } = apiFilters;
  return `${JSON.stringify(rest)}::p=${Number(page) || 1}`;
}

/**
 * Bounded LRU + TTL cache with in-flight promise deduplication for Discover
 * queries. Sharing this cache between the debounced live preview and the
 * committed `search()` call eliminates duplicate page-1 network roundtrips and
 * makes revisiting recent filter combinations instantaneous.
 *
 * Rejected promises are never cached so transient network errors can be retried.
 */
export function createDiscoverQueryCache({
  maxEntries = 32,
  ttlMs = 5 * 60 * 1000,
  now = () => Date.now(),
} = {}) {
  const entries = new Map();
  const inFlight = new Map();

  function get(key) {
    if (!entries.has(key)) return null;
    const entry = entries.get(key);
    if (now() >= entry.expiresAt) {
      entries.delete(key);
      return null;
    }
    // Refresh LRU recency
    entries.delete(key);
    entries.set(key, entry);
    return entry.value;
  }

  function set(key, value) {
    if (entries.has(key)) {
      entries.delete(key);
    } else if (entries.size >= maxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey !== undefined) entries.delete(oldestKey);
    }
    entries.set(key, { value, expiresAt: now() + ttlMs });
  }

  function getOrFetch(key, fetcher) {
    const cached = get(key);
    if (cached !== null) {
      return Promise.resolve(cached);
    }
    if (inFlight.has(key)) {
      return inFlight.get(key);
    }
    let rawPromise;
    try {
      rawPromise = Promise.resolve(fetcher());
    } catch (err) {
      return Promise.reject(err);
    }
    const promise = rawPromise
      .then((value) => {
        set(key, value);
        return value;
      })
      .finally(() => {
        if (inFlight.get(key) === promise) {
          inFlight.delete(key);
        }
      });
    inFlight.set(key, promise);
    return promise;
  }

  function clear() {
    entries.clear();
    inFlight.clear();
  }

  function size() {
    return entries.size;
  }

  return { get, set, getOrFetch, clear, size };
}

/**
 * Filter out unreleased future titles from Discover / Trending lists unless the
 * user explicitly asked for a future year or is browsing upcoming TV airings.
 * Checks full `releaseDate` (YYYY-MM-DD) when present and falls back to `year`.
 */
export function filterReleasedDiscoverItems(
  items = [],
  { allowUnreleased = false, now = new Date() } = {},
) {
  if (!Array.isArray(items) || items.length === 0 || allowUnreleased) {
    return Array.isArray(items) ? items : [];
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const todayYmd = `${y}-${m}-${d}`;

  return items.filter((item) => {
    if (!item) return false;
    const rawDate = item.releaseDate || item.firstAirDate || '';
    if (typeof rawDate === 'string' && rawDate.length >= 10) {
      return rawDate.slice(0, 10) <= todayYmd;
    }
    const yr = parseInt(item.year, 10);
    if (Number.isFinite(yr) && yr > y) {
      return false;
    }
    return true;
  });
}
