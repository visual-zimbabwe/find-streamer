const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const { loadWatchlist, saveWatchlist, loadRailSortPrefs, saveRailSortPrefs } = require(
  path.join(__dirname, '..', 'src', 'lib', 'storage.js'),
);
const { buildDefaultPrepopulatedWatchlist } = require(
  path.join(__dirname, '..', 'src', 'lib', 'defaultWatchlist.js'),
);
const { normalizeWatchlistItems } = require(
  path.join(__dirname, '..', 'src', 'lib', 'watchlistModel.js'),
);

function createMemoryStorage(initialEntries = []) {
  const values = new Map(initialEntries);
  const writes = [];
  const removes = [];

  return {
    writes,
    removes,
    async getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    async setItem(key, value) {
      writes.push([key, value]);
      values.set(key, value);
    },
    async multiSet(entries) {
      writes.push(...entries);
      entries.forEach(([key, value]) => values.set(key, value));
    },
    async multiGet(keys) {
      return keys.map((key) => [key, values.has(key) ? values.get(key) : null]);
    },
    async multiRemove(keys) {
      removes.push(...keys);
      keys.forEach((key) => values.delete(key));
    },
  };
}

test('watchlist persists across a simulated app restart', async () => {
  const storage = createMemoryStorage();
  const saved = [
    {
      tmdbId: 1396,
      mediaType: 'tv',
      title: 'Breaking Bad',
      watchlistCategoryId: 'watch_next',
    },
    {
      tmdbId: 603,
      mediaType: 'movie',
      title: 'The Matrix',
      watchlistCategoryId: 'highly_recommend',
    },
  ];

  await saveWatchlist(saved, storage);
  const reloaded = await loadWatchlist(storage);

  assert.deepEqual(
    reloaded.map((item) => ({
      tmdbId: item.tmdbId,
      mediaType: item.mediaType,
      title: item.title,
      watchlistCategoryId: item.watchlistCategoryId,
      status: item.status,
      collectionIds: item.collectionIds,
    })),
    [
      {
        ...saved[0],
        status: 'saved',
        collectionIds: ['watch_next'],
      },
      {
        ...saved[1],
        status: 'saved',
        collectionIds: ['highly_recommend'],
      },
    ],
  );
});

test('fresh install loads an empty watchlist', async () => {
  const storage = createMemoryStorage();
  const loaded = await loadWatchlist(storage);

  assert.deepEqual(loaded, []);
  assert.equal(storage.writes.length, 1);
  assert.ok(storage.writes.some(([key]) => key === 'find-streamer/watchlist-imdb-migrated'));
});

test('loading a missing watchlist does not write defaults over later saves', async () => {
  const storage = createMemoryStorage();
  const defaults = await loadWatchlist(storage);

  assert.deepEqual(defaults, []);

  const custom = [
    {
      tmdbId: 11,
      mediaType: 'movie',
      title: 'Star Wars',
      watchlistCategoryId: 'watched',
    },
  ];

  await saveWatchlist(custom, storage);
  const reloaded = await loadWatchlist(storage);

  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].title, 'Star Wars');
  assert.equal(reloaded[0].watchlistCategoryId, 'watched');
  assert.equal(reloaded[0].status, 'watched');
});

test('imdb migration removes untouched default seeds but keeps engaged rows', async () => {
  const storage = createMemoryStorage();
  const seeded = normalizeWatchlistItems(buildDefaultPrepopulatedWatchlist()).slice(0, 4);
  const engaged = {
    tmdbId: 278,
    mediaType: 'movie',
    title: 'The Shawshank Redemption',
    status: 'watching',
    source: 'IMDb Top 100 - Movies',
    watchlistCategoryId: 'imdb_top_100_movies',
    collectionIds: ['imdb_top_100_movies'],
  };

  await saveWatchlist([...seeded, engaged], storage);
  const reloaded = await loadWatchlist(storage);

  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].title, 'The Shawshank Redemption');
  assert.equal(reloaded[0].status, 'watching');
  assert.ok(!reloaded[0].collectionIds.includes('imdb_top_100_movies'));
});

test('imdb migration keeps saved rows when user joined a library collection', async () => {
  const storage = createMemoryStorage();
  const saved = [
    {
      tmdbId: 278,
      mediaType: 'movie',
      title: 'The Shawshank Redemption',
      status: 'saved',
      source: 'IMDb Top 100 - Movies',
      watchlistCategoryId: 'imdb_top_100_movies',
      collectionIds: ['imdb_top_100_movies', 'watch_next'],
    },
  ];

  await saveWatchlist(saved, storage);
  const reloaded = await loadWatchlist(storage);

  assert.equal(reloaded.length, 1);
  assert.ok(reloaded[0].collectionIds.includes('watch_next'));
  assert.ok(!reloaded[0].collectionIds.includes('imdb_top_100_movies'));
});

test('an intentionally empty watchlist stays empty across restart', async () => {
  const storage = createMemoryStorage();

  await saveWatchlist([], storage);

  const reloaded = await loadWatchlist(storage);

  assert.deepEqual(reloaded, []);
});

test('large imported watchlists are chunked and survive restart', async () => {
  const storage = createMemoryStorage();
  const saved = Array.from({ length: 500 }, (_, index) => ({
    tmdbId: 1000 + index,
    mediaType: index % 2 === 0 ? 'movie' : 'tv',
    title: `Imported Title ${index}`,
    posterUrl: `https://image.tmdb.org/t/p/w500/poster-${index}.jpg`,
    backdropUrl: `https://image.tmdb.org/t/p/original/backdrop-${index}.jpg`,
    synopsis: 'A longer imported synopsis that makes this row closer to a real backup payload.',
    watchlistCategoryId: index % 3 === 0 ? 'highly_recommend' : 'watch_next',
  }));

  await saveWatchlist(saved, storage);
  const reloaded = await loadWatchlist(storage);

  assert.equal(reloaded.length, 500);
  assert.equal(reloaded[0].title, 'Imported Title 0');
  assert.equal(reloaded[499].title, 'Imported Title 499');
  assert.ok(
    storage.writes.some(
      ([key, value]) => key === 'find-streamer/watchlist/chunks' && value === '20',
    ),
  );
  assert.ok(storage.writes.some(([key]) => key === 'find-streamer/watchlist/chunk/0'));
});

test('user watchlist saves stay compact without seeding imdb defaults', async () => {
  const storage = createMemoryStorage();
  const userItems = normalizeWatchlistItems([
    {
      tmdbId: 278,
      mediaType: 'movie',
      title: 'The Shawshank Redemption',
      watchlistCategoryId: 'watch_next',
      collectionIds: ['watch_next'],
    },
    {
      tmdbId: 1396,
      mediaType: 'tv',
      title: 'Breaking Bad',
      watchlistCategoryId: 'highly_recommend',
      collectionIds: ['highly_recommend'],
    },
  ]);

  await saveWatchlist(userItems, storage);
  const reloaded = await loadWatchlist(storage);

  assert.equal(reloaded.length, 2);
  assert.ok(
    !storage.writes.some(
      ([, value]) => typeof value === 'string' && value.includes('imdb_top_100_movies'),
    ),
  );
});

test('concurrent watchlist saves are serialized', async () => {
  const storage = createMemoryStorage();
  const base = {
    tmdbId: 278,
    mediaType: 'movie',
    title: 'The Shawshank Redemption',
    watchlistCategoryId: 'watch_next',
    collectionIds: ['watch_next'],
  };

  await saveWatchlist([base], storage);
  await Promise.all([
    saveWatchlist([{ ...base, collectionIds: ['watch_next', 'highly_recommend'] }], storage),
    saveWatchlist([{ ...base, collectionIds: ['watch_next', 'maybe_later'] }], storage),
  ]);

  const reloaded = await loadWatchlist(storage);
  assert.ok(reloaded[0].collectionIds.includes('watch_next'));
  assert.ok(
    reloaded[0].collectionIds.includes('highly_recommend') ||
      reloaded[0].collectionIds.includes('maybe_later'),
  );
});

test('chunked watchlists load before an unreadable legacy single-key value', async () => {
  const storage = createMemoryStorage([
    ['find-streamer/watchlist/chunks', '1'],
    [
      'find-streamer/watchlist/chunk/0',
      JSON.stringify([
        {
          tmdbId: 77,
          mediaType: 'movie',
          title: 'Chunked Value',
          watchlistCategoryId: 'watch_next',
        },
      ]),
    ],
  ]);
  storage.getItem = async (key) => {
    if (key === 'find-streamer/watchlist') {
      throw new Error('legacy value too large to read');
    }
    return storage.multiGet([key]).then((rows) => rows[0][1]);
  };

  const reloaded = await loadWatchlist(storage);

  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].title, 'Chunked Value');
});

test('normalizeWatchlistItems preserves basedOn field', () => {
  const item = {
    tmdbId: 12345,
    mediaType: 'movie',
    title: 'The Lord of the Rings',
    watchlistCategoryId: 'watch_next',
    basedOn: [
      {
        id: 'Q123',
        name: 'The Fellowship of the Ring',
        authors: ['J. R. R. Tolkien'],
        types: ['novel'],
      },
    ],
    wikidataEnriched: true,
  };

  const normalized = normalizeWatchlistItems([item]);
  assert.equal(normalized.length, 1);
  assert.deepEqual(normalized[0].basedOn, [
    {
      id: 'Q123',
      name: 'The Fellowship of the Ring',
      authors: ['J. R. R. Tolkien'],
      types: ['novel'],
    },
  ]);
  assert.equal(normalized[0].wikidataEnriched, true);
});

test('normalizeWatchlistItems preserves soundtracks field', () => {
  const item = {
    tmdbId: 27205,
    mediaType: 'movie',
    title: 'Inception',
    watchlistCategoryId: 'watch_next',
    soundtracks: [
      {
        wikidataId: 'Q123456',
        title: 'Inception: Music from the Motion Picture',
        year: 2010,
        coverUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/cover.jpg',
        spotifyAlbumId: 'abc123',
      },
    ],
    wikidataEnriched: true,
  };

  const normalized = normalizeWatchlistItems([item]);
  assert.equal(normalized.length, 1);
  assert.deepEqual(normalized[0].soundtracks, item.soundtracks);
});

test('rail sort preferences round-trip through storage and default to empty', async () => {
  const storage = createMemoryStorage();
  const initial = await loadRailSortPrefs(storage);
  assert.deepEqual(initial, {});

  const prefs = {
    favorites: 'year',
    watch_next: 'rating',
    cannes: 'year',
  };

  await saveRailSortPrefs(prefs, storage);
  const loaded = await loadRailSortPrefs(storage);
  assert.deepEqual(loaded, prefs);

  // Survives corrupt payload
  await storage.setItem('find-streamer/rail-sort-prefs', 'invalid-json{{{');
  const fallback = await loadRailSortPrefs(storage);
  assert.deepEqual(fallback, {});
});

test('prepending 1 item to a 60-item watchlist only writes 1 chunk and skips redundant legacy remove', async () => {
  const storage = createMemoryStorage();
  const initialItems = Array.from({ length: 60 }, (_, index) => ({
    tmdbId: 2000 + index,
    mediaType: 'movie',
    title: `Watchlist Title ${index}`,
    watchlistCategoryId: 'watch_next',
  }));

  await saveWatchlist(initialItems, storage);
  assert.ok(
    storage.removes.includes('find-streamer/watchlist'),
    'first save clears legacy single-key watchlist once',
  );

  // Reset write/remove trackers before prepending a single newest item
  storage.writes.length = 0;
  storage.removes.length = 0;

  const prepended = {
    tmdbId: 99999,
    mediaType: 'movie',
    title: 'Brand New Addition',
    watchlistCategoryId: 'watch_next',
  };

  await saveWatchlist([prepended, ...initialItems], storage);

  const chunkWrites = storage.writes.filter(([key]) =>
    key.startsWith('find-streamer/watchlist/chunk/'),
  );
  assert.equal(chunkWrites.length, 1, 'prepending 1 item must only mutate 1 chunk, not all 3');
  assert.equal(chunkWrites[0][0], 'find-streamer/watchlist/chunk/2');
  assert.equal(
    storage.removes.length,
    0,
    'subsequent saves must not repeatedly remove the already-cleared legacy key',
  );

  const reloaded = await loadWatchlist(storage);
  assert.equal(reloaded.length, 61);
  assert.equal(reloaded[0].tmdbId, 99999);
  assert.equal(reloaded[1].tmdbId, 2000);
  assert.equal(reloaded[60].tmdbId, 2059);
});

test('legacy forward-ordered chunked watchlists still load in original newest-first order', async () => {
  const storage = createMemoryStorage([
    ['find-streamer/watchlist/chunks', '2'],
    [
      'find-streamer/watchlist/chunk/0',
      JSON.stringify([
        { tmdbId: 101, mediaType: 'movie', title: 'Newest Legacy', watchlistCategoryId: 'watch_next' },
        { tmdbId: 102, mediaType: 'movie', title: 'Second Legacy', watchlistCategoryId: 'watch_next' },
      ]),
    ],
    [
      'find-streamer/watchlist/chunk/1',
      JSON.stringify([
        { tmdbId: 103, mediaType: 'movie', title: 'Oldest Legacy', watchlistCategoryId: 'watch_next' },
      ]),
    ],
  ]);

  const reloaded = await loadWatchlist(storage);
  assert.deepEqual(
    reloaded.map((item) => item.tmdbId),
    [101, 102, 103],
  );
});
