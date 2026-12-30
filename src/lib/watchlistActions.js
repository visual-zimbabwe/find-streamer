// @ts-check
import {
  isInUserLibrary,
  normalizeWatchlistItem,
  watchlistEntryKey,
} from './watchlistModel.js';

/** @typedef {import('./types.js').WatchlistItem} WatchlistItem */
/** @typedef {import('./types.js').WatchlistCollection} WatchlistCollection */
/** @typedef {import('./types.js').ResolvedDetailResult} ResolvedDetailResult */
/** @typedef {import('./types.js').SearchResult} SearchResult */

/**
 * Align a stored watchlist row's synopsis with what ResultView would show:
 * prefer a real TMDB synopsis, fall back to the OMDb plot, then the existing row.
 * Pure: returns a new row, never mutates the input.
 * @param {WatchlistItem} row
 * @param {ResolvedDetailResult} fullResult
 * @returns {WatchlistItem}
 */
export function mergeResolvedSynopsisIntoWatchlistRow(row, fullResult) {
  const nextSynopsis =
    fullResult.synopsis && fullResult.synopsis !== 'No synopsis available.'
      ? fullResult.synopsis
      : fullResult.omdbRatings?.plot || fullResult.synopsis || row.synopsis || '';
  return {
    ...row,
    synopsis: (nextSynopsis && String(nextSynopsis).trim()) || row.synopsis,
    ...(fullResult.omdbRatings ? { omdbRatings: fullResult.omdbRatings } : {}),
  };
}

/**
 * Adding a title to a new collection un-drops it (dropped -> saved) and appends
 * the collection id. Returns a normalized item.
 * @param {WatchlistItem} item
 * @param {WatchlistCollection} collection
 * @returns {WatchlistItem | null}
 */
export function applyCreateCollection(item, collection) {
  return normalizeWatchlistItem({
    ...item,
    status: item.status === 'dropped' ? 'saved' : item.status,
    collectionIds: [...(item.collectionIds || []), collection.id],
  });
}

/**
 * Toggle a collection membership for an item. Adding (when previously dropped)
 * un-drops it; the special `watched` collection is kept in sync with the item's
 * status. Returns a normalized item.
 * @param {WatchlistItem} item
 * @param {string} collectionId
 * @returns {WatchlistItem | null}
 */
export function applyToggleCollection(item, collectionId) {
  const selected = item.collectionIds?.includes(collectionId);
  let newStatus = item.status === 'dropped' ? 'saved' : item.status;
  if (collectionId === 'watched') {
    newStatus = selected ? 'saved' : 'watched';
  }
  return normalizeWatchlistItem({
    ...item,
    status: newStatus,
    collectionIds: selected
      ? (item.collectionIds || []).filter((id) => id !== collectionId)
      : [...(item.collectionIds || []), collectionId],
  });
}

/**
 * Set an item's status, keeping the special `watched` collection membership in
 * sync (added when watched, removed otherwise). Returns a normalized item.
 * @param {WatchlistItem} item
 * @param {import('./types.js').WatchlistStatus} status
 * @returns {WatchlistItem | null}
 */
export function applySetStatus(item, status) {
  let collectionIds = item.collectionIds || [];
  if (status === 'watched') {
    if (!collectionIds.includes('watched')) {
      collectionIds = [...collectionIds, 'watched'];
    }
  } else {
    collectionIds = collectionIds.filter((id) => id !== 'watched');
  }
  return normalizeWatchlistItem({ ...item, status, collectionIds });
}

/**
 * Resolve a bookmark toggle against the current watchlist. Pure: computes the
 * next list plus what happened, leaving persistence/UI to the caller.
 *
 * @param {WatchlistItem[]} watchlist
 * @param {SearchResult | ResolvedDetailResult | WatchlistItem} result
 * @returns {{ action: 'added'|'restored'|'exists', item: WatchlistItem | null, watchlist: WatchlistItem[] }}
 *   - `added`: brand new saved item prepended (deduped by entry key)
 *   - `restored`: a dropped item brought back to `saved`
 *   - `exists`: already in the library; list returned unchanged
 */
export function addOrRestoreItem(watchlist, result) {
  const key = watchlistEntryKey(result);
  const existing = key
    ? watchlist.find((item) => watchlistEntryKey(item) === key) || null
    : null;

  if (existing) {
    if (!isInUserLibrary(existing)) {
      const restoredItem = normalizeWatchlistItem({ ...existing, status: 'saved' });
      const nextWatchlist = watchlist.map((item) =>
        watchlistEntryKey(item) === watchlistEntryKey(restoredItem) ? restoredItem : item,
      );
      return { action: 'restored', item: restoredItem, watchlist: nextWatchlist };
    }
    return { action: 'exists', item: existing, watchlist };
  }

  const newItem = normalizeWatchlistItem({
    ...result,
    status: 'saved',
    collectionIds: [],
  });
  const nextWatchlist = [
    newItem,
    ...watchlist.filter((item) => watchlistEntryKey(item) !== watchlistEntryKey(newItem)),
  ];
  return { action: 'added', item: newItem, watchlist: nextWatchlist };
}

/**
 * Insert a new library row (prepended) or replace the existing one with the
 * same entry key. Pure: returns the normalized item plus the next list. This is
 * the commit primitive behind "pick where to save" — the sheet builds a draft,
 * and the first destination the user taps flows through here to create the row.
 * @param {WatchlistItem[]} watchlist
 * @param {WatchlistItem | ResolvedDetailResult | SearchResult} item
 * @returns {{ item: WatchlistItem | null, watchlist: WatchlistItem[] }}
 */
export function upsertItem(watchlist, item) {
  const normalized = normalizeWatchlistItem(item);
  if (!normalized) return { item: null, watchlist };
  const key = watchlistEntryKey(normalized);
  const exists = watchlist.some((row) => watchlistEntryKey(row) === key);
  const next = exists
    ? watchlist.map((row) => (watchlistEntryKey(row) === key ? normalized : row))
    : [normalized, ...watchlist];
  return { item: normalized, watchlist: next };
}

/**
 * Move a collection id to the front of the most-recently-used list, de-duping
 * and capping the length. Pure. Feeds the "Recent" quick-pick row in the save
 * sheet so "pick every time" doesn't mean "hunt every time".
 * @param {string[]} recents
 * @param {string} collectionId
 * @param {number} [max]
 * @returns {string[]}
 */
export function recordRecentDestination(recents, collectionId, max = 4) {
  if (!collectionId) return Array.isArray(recents) ? recents : [];
  const prior = Array.isArray(recents) ? recents.filter((id) => id !== collectionId) : [];
  return [collectionId, ...prior].slice(0, Math.max(1, max));
}

/**
 * Remove an item by entry key. Returns the same array reference (a no-op
 * sentinel the caller can detect with `===`) when nothing matched.
 * @param {WatchlistItem[]} watchlist
 * @param {string | null} key
 * @returns {WatchlistItem[]}
 */
export function removeItem(watchlist, key) {
  if (!key) return watchlist;
  const next = watchlist.filter((item) => watchlistEntryKey(item) !== key);
  return next.length === watchlist.length ? watchlist : next;
}

/**
 * Mark an item watched by entry key, keeping `collectionIds` in sync with
 * `status: 'watched'` (matching `applySetStatus` / `applyToggleCollection`).
 * Returns the same array reference when the item is already watched and synced.
 * @param {WatchlistItem[]} watchlist
 * @param {string | null} key
 * @returns {WatchlistItem[]}
 */
export function markItemWatched(watchlist, key) {
  if (!key) return watchlist;
  let changed = false;
  const next = watchlist.map((item) => {
    if (watchlistEntryKey(item) !== key) return item;
    const alreadyWatched =
      item.status === 'watched' &&
      Array.isArray(item.collectionIds) &&
      item.collectionIds.includes('watched');
    if (alreadyWatched) return item;
    changed = true;
    return applySetStatus(item, 'watched') || item;
  });
  return changed ? next : watchlist;
}

/**
 * Rename an existing custom collection by id. Pure: returns a new collection list.
 * @param {WatchlistCollection[]} collections
 * @param {string} collectionId
 * @param {string} newName
 * @returns {WatchlistCollection[]}
 */
export function applyRenameCollection(collections, collectionId, newName) {
  if (!Array.isArray(collections) || !collectionId || typeof newName !== 'string') {
    return collections;
  }
  const cleanName = newName.trim();
  if (!cleanName) return collections;

  let changed = false;
  const next = collections.map((col) => {
    if (col && col.id === collectionId && col.name !== cleanName) {
      changed = true;
      return { ...col, name: cleanName };
    }
    return col;
  });
  return changed ? next : collections;
}

/**
 * Delete a custom collection by id from collections list. Pure.
 * @param {WatchlistCollection[]} collections
 * @param {string} collectionId
 * @returns {WatchlistCollection[]}
 */
export function applyDeleteCollection(collections, collectionId) {
  if (!Array.isArray(collections) || !collectionId) return collections;
  const next = collections.filter((col) => col?.id !== collectionId);
  return next.length === collections.length ? collections : next;
}

/**
 * Remove a collection id from all items in a watchlist without dropping or deleting the items. Pure.
 * @param {WatchlistItem[]} watchlist
 * @param {string} collectionId
 * @returns {WatchlistItem[]}
 */
export function removeCollectionFromWatchlist(watchlist, collectionId) {
  if (!Array.isArray(watchlist) || !collectionId) return watchlist;
  let changed = false;
  const next = watchlist.map((item) => {
    if (item && Array.isArray(item.collectionIds) && item.collectionIds.includes(collectionId)) {
      changed = true;
      const filteredIds = item.collectionIds.filter((id) => id !== collectionId);
      return normalizeWatchlistItem({ ...item, collectionIds: filteredIds });
    }
    return item;
  });
  return changed ? next : watchlist;
}
