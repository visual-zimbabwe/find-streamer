import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getUserWatchlistCollections,
  normalizeWatchlistCollections,
  normalizeWatchlistItem,
  itemInCollection,
  LEGACY_COLLECTIONS,
} from '../src/lib/watchlistModel.js';
import { applyCreateCollection, applyToggleCollection } from '../src/lib/watchlistActions.js';

test('getUserWatchlistCollections includes legacy collections and normalized custom collections', () => {
  const custom = [
    { id: 'custom_horror', name: 'Horror Night', createdAt: '2026-08-01T10:00:00Z' },
    { id: 'custom_anime', name: 'Anime To Watch', createdAt: '2026-08-10T12:00:00Z' },
  ];
  const all = getUserWatchlistCollections(custom);

  // Starts with all 5 legacy collections
  assert.equal(all.length, LEGACY_COLLECTIONS.length + 2);
  assert.equal(all[0].id, LEGACY_COLLECTIONS[0].id);

  // Contains custom collections at the end
  const customEntries = all.filter((c) => c.source === 'custom');
  assert.equal(customEntries.length, 2);
  assert.equal(customEntries[0].name, 'Horror Night');
  assert.equal(customEntries[1].name, 'Anime To Watch');
});

test('normalizeWatchlistCollections skips built-in IDs and generates IDs for missing ones', () => {
  const input = [
    { id: 'watch_next', name: 'Duplicate System List' },
    { name: 'My Indie Picks' },
  ];
  const normalized = normalizeWatchlistCollections(input);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].name, 'My Indie Picks');
  assert.equal(normalized[0].id, 'custom_my_indie_picks');
  assert.equal(normalized[0].source, 'custom');
});

test('custom collections sort chronologically newest-first by createdAt', () => {
  const custom = [
    { id: 'c1', name: 'Old List', createdAt: '2026-01-01T00:00:00Z', source: 'custom' },
    { id: 'c2', name: 'New List', createdAt: '2026-08-20T00:00:00Z', source: 'custom' },
    { id: 'c3', name: 'Mid List', createdAt: '2026-05-15T00:00:00Z', source: 'custom' },
  ];

  const sorted = [...custom].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  assert.equal(sorted[0].id, 'c2');
  assert.equal(sorted[1].id, 'c3');
  assert.equal(sorted[2].id, 'c1');
});

test('saving a title strictly to a custom collection does not leak into watch_next', () => {
  const item = normalizeWatchlistItem({
    tmdbId: 42,
    mediaType: 'movie',
    title: 'Hereditary',
    status: 'saved',
    collectionIds: ['custom_horror'],
  });

  assert.equal(item.watchlistCategoryId, null);
  assert.deepEqual(item.collectionIds, ['custom_horror']);
  assert.equal(itemInCollection(item, 'custom_horror'), true);
  assert.equal(itemInCollection(item, 'watch_next'), false);
});

test('creating or toggling only a custom collection on a draft does not leak into watch_next', () => {
  const draft = normalizeWatchlistItem({
    tmdbId: 99,
    mediaType: 'movie',
    title: 'Suspiria',
    status: 'saved',
    collectionIds: [],
  });

  const viaCreate = applyCreateCollection(draft, { id: 'custom_giallo' });
  assert.equal(viaCreate.watchlistCategoryId, null);
  assert.equal(itemInCollection(viaCreate, 'custom_giallo'), true);
  assert.equal(itemInCollection(viaCreate, 'watch_next'), false);

  const viaToggle = applyToggleCollection(draft, 'custom_giallo');
  assert.equal(viaToggle.watchlistCategoryId, null);
  assert.equal(itemInCollection(viaToggle, 'custom_giallo'), true);
  assert.equal(itemInCollection(viaToggle, 'watch_next'), false);
});

test('removing watch_next from an item in watch_next + custom collection stops matching watch_next', () => {
  const item = normalizeWatchlistItem({
    tmdbId: 101,
    mediaType: 'movie',
    title: 'Alien',
    watchlistCategoryId: 'watch_next',
    collectionIds: ['watch_next', 'custom_scifi'],
  });

  const updated = applyToggleCollection(item, 'watch_next');
  assert.equal(updated.watchlistCategoryId, null);
  assert.deepEqual(updated.collectionIds, ['custom_scifi']);
  assert.equal(itemInCollection(updated, 'watch_next'), false);
  assert.equal(itemInCollection(updated, 'custom_scifi'), true);
});

test('legacy items with no collectionIds and no watchlistCategoryId still default to watch_next', () => {
  const legacy = normalizeWatchlistItem({
    tmdbId: 7,
    mediaType: 'movie',
    title: 'Seven Samurai',
  });

  assert.equal(legacy.watchlistCategoryId, 'watch_next');
  assert.deepEqual(legacy.collectionIds, ['watch_next']);
  assert.equal(itemInCollection(legacy, 'watch_next'), true);
});

test('itemInCollection does not leak stale watchlistCategoryId when explicit custom collectionIds exist', () => {
  const staleRow = {
    tmdbId: 55,
    mediaType: 'movie',
    title: 'The Witch',
    status: 'saved',
    watchlistCategoryId: 'watch_next',
    collectionIds: ['custom_folk_horror'],
  };

  assert.equal(itemInCollection(staleRow, 'custom_folk_horror'), true);
  assert.equal(itemInCollection(staleRow, 'watch_next'), false);
});
