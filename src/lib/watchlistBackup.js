import {
  normalizeWatchlistCollections,
  normalizeWatchlistItem,
  normalizeWatchlistItems,
  watchlistEntryKey,
  WATCHLIST_SCHEMA_VERSION,
} from './watchlistModel.js';

export const WATCHLIST_EXPORT_KIND = 'find-streamer-watchlist';
export const WATCHLIST_EXPORT_SCHEMA_VERSION = WATCHLIST_SCHEMA_VERSION;
export { watchlistEntryKey };

const STATUS_RANK = {
  dropped: 0,
  saved: 1,
  watching: 2,
  watched: 3,
};

function parseTimestampMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sameStringArray(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Reconciles a matching incoming item into an existing normalized item:
 * - Unions `collectionIds` preserving order from both devices.
 * - Reconciles `status`: newer `updatedAt` wins when both carry valid
 *   timestamps; otherwise higher progress wins (`watched` > `watching` >
 *   `saved` > `dropped`).
 * Returns `{ item, changed }`.
 */
function reconcileWatchlistEntry(existingItem, incomingItem) {
  const existingTime = parseTimestampMs(existingItem.updatedAt);
  const incomingTime = parseTimestampMs(incomingItem.updatedAt);

  let nextStatus = existingItem.status;
  if (existingTime !== null && incomingTime !== null && existingTime !== incomingTime) {
    nextStatus = incomingTime > existingTime ? incomingItem.status : existingItem.status;
  } else {
    const existingRank = STATUS_RANK[existingItem.status] ?? 0;
    const incomingRank = STATUS_RANK[incomingItem.status] ?? 0;
    if (incomingRank > existingRank) {
      nextStatus = incomingItem.status;
    }
  }

  let nextUpdatedAt;
  if (existingTime !== null && incomingTime !== null) {
    nextUpdatedAt = incomingTime > existingTime ? incomingItem.updatedAt : existingItem.updatedAt;
  } else if (incomingTime !== null) {
    nextUpdatedAt = incomingItem.updatedAt;
  } else if (existingTime !== null) {
    nextUpdatedAt = existingItem.updatedAt;
  }

  const seenIds = new Set(existingItem.collectionIds || []);
  const unionCollectionIds = [...(existingItem.collectionIds || [])];
  for (const id of incomingItem.collectionIds || []) {
    if (!seenIds.has(id)) {
      seenIds.add(id);
      unionCollectionIds.push(id);
    }
  }

  let finalCollectionIds = unionCollectionIds;
  if (nextStatus === 'watched' && existingItem.status !== 'watched') {
    if (!seenIds.has('watched')) {
      finalCollectionIds = [...unionCollectionIds, 'watched'];
    }
  } else if (nextStatus !== 'watched' && existingItem.status === 'watched') {
    finalCollectionIds = unionCollectionIds.filter((id) => id !== 'watched');
  }

  let nextCategoryId = existingItem.watchlistCategoryId;
  if (nextStatus === 'watched') {
    if (
      existingItem.watchlistCategoryId === 'watched' ||
      incomingItem.watchlistCategoryId === 'watched' ||
      existingItem.status !== 'watched'
    ) {
      nextCategoryId = 'watched';
    }
  } else if (existingItem.watchlistCategoryId === 'watched') {
    nextCategoryId = incomingItem.watchlistCategoryId || 'watch_next';
  } else if (!nextCategoryId && incomingItem.watchlistCategoryId) {
    nextCategoryId = incomingItem.watchlistCategoryId;
  }

  const merged = normalizeWatchlistItem({
    ...existingItem,
    status: nextStatus,
    watchlistCategoryId: nextCategoryId,
    watchlistCategoryLabel:
      nextCategoryId === existingItem.watchlistCategoryId
        ? existingItem.watchlistCategoryLabel
        : undefined,
    collectionIds: finalCollectionIds,
    ...(nextUpdatedAt !== undefined ? { updatedAt: nextUpdatedAt } : {}),
  });

  if (!merged) {
    return { item: existingItem, changed: false };
  }

  const changed =
    merged.status !== existingItem.status ||
    merged.watchlistCategoryId !== existingItem.watchlistCategoryId ||
    !sameStringArray(merged.collectionIds || [], existingItem.collectionIds || []);

  return { item: changed ? merged : existingItem, changed };
}

/**
 * Validates, dedupes by (mediaType, tmdbId), and normalizes category fields.
 * First occurrence wins when the same title appears more than once.
 */
export function normalizeImportedWatchlistItems(rawItems) {
  return normalizeWatchlistItems(rawItems);
}

/**
 * Merges `incoming` into `existing` without duplicate (mediaType, tmdbId) rows.
 * Existing rows keep their order; matching incoming rows union `collectionIds`
 * and reconcile `status` (newer `updatedAt` or higher progress wins); new rows
 * are appended.
 */
export function mergeWatchlistsNoDuplicates(existing, incoming) {
  const normalizedExisting = normalizeImportedWatchlistItems(
    Array.isArray(existing) ? existing : [],
  );
  const normalizedIncoming = normalizeImportedWatchlistItems(
    Array.isArray(incoming) ? incoming : [],
  );

  const indexByKey = new Map();
  const merged = [...normalizedExisting];
  for (let i = 0; i < merged.length; i += 1) {
    const key = watchlistEntryKey(merged[i]);
    if (key) indexByKey.set(key, i);
  }

  for (const item of normalizedIncoming) {
    const key = watchlistEntryKey(item);
    if (!key) continue;
    const existingIndex = indexByKey.get(key);
    if (existingIndex === undefined) {
      indexByKey.set(key, merged.length);
      merged.push(item);
    } else {
      const { item: reconciled } = reconcileWatchlistEntry(merged[existingIndex], item);
      merged[existingIndex] = reconciled;
    }
  }

  return merged;
}

/**
 * Computes a pre-import diff summary between `existing` and `incoming` items
 * using the exact same reconciliation rules as `mergeWatchlistsNoDuplicates`.
 */
export function summarizeBackupImport(existing, incoming) {
  const normalizedExisting = normalizeImportedWatchlistItems(
    Array.isArray(existing) ? existing : [],
  );
  const normalizedIncoming = normalizeImportedWatchlistItems(
    Array.isArray(incoming) ? incoming : [],
  );

  const existingByKey = new Map();
  for (const item of normalizedExisting) {
    const key = watchlistEntryKey(item);
    if (key) existingByKey.set(key, item);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;

  for (const item of normalizedIncoming) {
    const key = watchlistEntryKey(item);
    if (!key) continue;
    const current = existingByKey.get(key);
    if (!current) {
      addedCount += 1;
    } else {
      const { changed } = reconcileWatchlistEntry(current, item);
      if (changed) {
        updatedCount += 1;
      } else {
        unchangedCount += 1;
      }
    }
  }

  return { addedCount, updatedCount, unchangedCount };
}

export function mergeCollectionsNoDuplicates(existing, incoming) {
  const normalizedExisting = normalizeWatchlistCollections(existing);
  const normalizedIncoming = normalizeWatchlistCollections(incoming);
  const ids = new Set(normalizedExisting.map((collection) => collection.id));
  const merged = [...normalizedExisting];

  for (const collection of normalizedIncoming) {
    if (ids.has(collection.id)) continue;
    ids.add(collection.id);
    merged.push(collection);
  }

  return merged;
}

export function buildWatchlistExportPayload(watchlist, collections = []) {
  return {
    schemaVersion: WATCHLIST_EXPORT_SCHEMA_VERSION,
    exportKind: WATCHLIST_EXPORT_KIND,
    exportedAt: new Date().toISOString(),
    items: normalizeWatchlistItems(watchlist),
    collections: normalizeWatchlistCollections(collections),
  };
}

export function stringifyWatchlistExport(watchlist, collections = []) {
  return JSON.stringify(buildWatchlistExportPayload(watchlist, collections), null, 2);
}

export function parseWatchlistImportJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' };
  }

  let rawItems;
  let rawCollections = [];
  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
    if (parsed.exportKind && parsed.exportKind !== WATCHLIST_EXPORT_KIND) {
      return { ok: false, error: 'This file is not a Trova watchlist export.' };
    }
    rawItems = parsed.items;
    rawCollections = parsed.collections;
  } else {
    return { ok: false, error: 'This file does not contain a watchlist array.' };
  }

  const items = normalizeImportedWatchlistItems(rawItems);
  const collections = normalizeWatchlistCollections(rawCollections);
  if (rawItems.length > 0 && items.length === 0) {
    return { ok: false, error: 'No valid watchlist entries were found in this file.' };
  }

  return { ok: true, items, collections };
}
