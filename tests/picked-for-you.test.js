import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PICKED_FOR_YOU_CACHE_TTL_MS,
  PICKED_FOR_YOU_MOVIES_RAIL_ID,
  PICKED_FOR_YOU_TV_RAIL_ID,
  buildExcludedKeySet,
  buildSeedSignature,
  filterPickedForYouItems,
  getHighlyRecommendSeeds,
  getPickedForYouMediaType,
  isPickedForYouCacheValid,
  isPickedForYouRailId,
  rankCollaborativeRecommendations,
  sampleDiverseSeeds,
} from '../src/lib/pickedForYou.js';
import {
  PICKED_FOR_YOU_DISMISSED_KEY,
  dismissPickedForYouKey,
  loadDismissedPickedKeys,
  loadPickedForYouPool,
} from '../src/lib/pickedForYouService.js';
import { savePickedForYouCache } from '../src/lib/storage.js';

function makeLibraryItem(overrides = {}) {
  return {
    mediaType: 'movie',
    tmdbId: 100,
    title: 'Sample Title',
    status: 'saved',
    watchlistCategoryId: 'watch_next',
    collectionIds: ['watch_next'],
    addedAt: 1700000000000,
    ...overrides,
  };
}

function makeTmdbRec(overrides = {}) {
  return {
    id: 500,
    media_type: 'movie',
    title: 'Recommended Movie',
    poster_path: '/poster.jpg',
    backdrop_path: '/backdrop.jpg',
    release_date: '2022-05-01',
    overview: 'A great film.',
    vote_average: 7.8,
    vote_count: 1200,
    popularity: 42,
    genre_ids: [18, 53],
    original_language: 'en',
    ...overrides,
  };
}

test('getHighlyRecommendSeeds returns only non-seeded, non-dropped Highly Recommend items', () => {
  const watchlist = [
    makeLibraryItem({
      tmdbId: 1,
      title: 'Parasite',
      watchlistCategoryId: 'highly_recommend',
      collectionIds: ['highly_recommend'],
    }),
    makeLibraryItem({
      tmdbId: 2,
      mediaType: 'tv',
      title: 'Severance',
      watchlistCategoryId: 'watch_next',
      collectionIds: ['watch_next', 'highly_recommend'],
    }),
    makeLibraryItem({
      tmdbId: 3,
      title: 'Watch Next Only',
      watchlistCategoryId: 'watch_next',
      collectionIds: ['watch_next'],
    }),
    makeLibraryItem({
      tmdbId: 4,
      title: 'Dropped Favorite',
      status: 'dropped',
      watchlistCategoryId: 'highly_recommend',
      collectionIds: ['highly_recommend'],
    }),
    makeLibraryItem({
      tmdbId: 5,
      title: 'Untouched IMDb Top 100 Starter',
      source: 'IMDb Top 100 - Movies',
      watchlistCategoryId: 'imdb_top_100_movies',
      collectionIds: [],
    }),
    makeLibraryItem({
      tmdbId: 6,
      mediaType: 'tv',
      title: 'Breaking Bad (IMDb Top 100 moved to Highly Recommend)',
      source: 'IMDb Top 100 - TV Series',
      watchlistCategoryId: 'imdb_top_100_tv_series',
      collectionIds: ['highly_recommend'],
    }),
    // Duplicate entry
    makeLibraryItem({
      tmdbId: 1,
      title: 'Parasite',
      watchlistCategoryId: 'highly_recommend',
      collectionIds: ['highly_recommend'],
    }),
  ];

  const seeds = getHighlyRecommendSeeds(watchlist);
  assert.deepEqual(
    seeds.map((s) => `${s.mediaType}:${s.tmdbId}`),
    ['movie:1', 'tv:2', 'tv:6'],
  );
});

test('buildExcludedKeySet excludes all user watchlist items (including watch_next, maybe_later, custom) while keeping untouched IMDb Top 100 starters eligible', () => {
  const watchlist = [
    makeLibraryItem({ tmdbId: 10, status: 'watched', collectionIds: ['watched'] }),
    makeLibraryItem({ tmdbId: 11, status: 'watching', collectionIds: ['watch_next'] }),
    makeLibraryItem({ tmdbId: 12, status: 'dropped', collectionIds: ['watch_next'] }),
    makeLibraryItem({ tmdbId: 13, status: 'saved', collectionIds: ['highly_recommend'] }),
    makeLibraryItem({ tmdbId: 14, status: 'saved', collectionIds: ['rewatch'] }),
    makeLibraryItem({ tmdbId: 15, status: 'saved', collectionIds: ['watch_next'] }),
    makeLibraryItem({ tmdbId: 16, status: 'saved', collectionIds: ['maybe_later'] }),
    makeLibraryItem({ tmdbId: 17, status: 'saved', collectionIds: ['custom_weekend'] }),
    makeLibraryItem({
      tmdbId: 18,
      status: 'saved',
      source: 'IMDb Top 100 - Movies',
      watchlistCategoryId: 'imdb_top_100_movies',
      collectionIds: [],
    }),
    makeLibraryItem({
      tmdbId: 1396,
      mediaType: 'tv',
      title: 'Breaking Bad',
      status: 'watched',
      source: 'IMDb Top 100 - TV Series',
      watchlistCategoryId: 'imdb_top_100_tv_series',
      collectionIds: ['watched'],
    }),
    makeLibraryItem({
      tmdbId: 19,
      status: 'saved',
      source: 'IMDb Top 100 - Movies',
      watchlistCategoryId: 'imdb_top_100_movies',
      collectionIds: ['watch_next'],
    }),
  ];

  const excluded = buildExcludedKeySet(watchlist);
  assert.equal(excluded.has('movie:10'), true);
  assert.equal(excluded.has('movie:11'), true);
  assert.equal(excluded.has('movie:12'), true);
  assert.equal(excluded.has('movie:13'), true);
  assert.equal(excluded.has('movie:14'), true);
  assert.equal(excluded.has('movie:15'), true);
  assert.equal(excluded.has('movie:16'), true);
  assert.equal(excluded.has('movie:17'), true);
  assert.equal(excluded.has('tv:1396'), true);
  assert.equal(excluded.has('movie:19'), true);

  // Untouched IMDb Top 100 starter stays eligible
  assert.equal(excluded.has('movie:18'), false);
});

test('sampleDiverseSeeds preserves movie/tv balance and avoids previous seeds when shuffling', () => {
  const seeds = [
    ...Array.from({ length: 20 }, (_, i) =>
      makeLibraryItem({
        tmdbId: 100 + i,
        mediaType: 'movie',
        collectionIds: ['highly_recommend'],
        addedAt: 1700000000000 + i * 1000,
      }),
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      makeLibraryItem({
        tmdbId: 200 + i,
        mediaType: 'tv',
        collectionIds: ['highly_recommend'],
        addedAt: 1700000000000 + i * 1000,
      }),
    ),
  ];

  const deterministicRandom = () => 0.42;
  const firstBatch = sampleDiverseSeeds(seeds, { limit: 15, random: deterministicRandom });
  assert.equal(firstBatch.length, 15);
  const firstMovies = firstBatch.filter((s) => s.mediaType === 'movie');
  const firstShows = firstBatch.filter((s) => s.mediaType === 'tv');
  assert.equal(firstMovies.length, 10);
  assert.equal(firstShows.length, 5);

  const prevKeys = firstBatch.map((s) => `${s.mediaType}:${s.tmdbId}`);
  const secondBatch = sampleDiverseSeeds(seeds, {
    limit: 15,
    previousSeedKeys: prevKeys,
    random: deterministicRandom,
  });
  assert.equal(secondBatch.length, 15);
  const overlap = secondBatch.filter((s) => prevKeys.includes(`${s.mediaType}:${s.tmdbId}`));
  assert.equal(overlap.length, 0);
});

test('rankCollaborativeRecommendations prioritizes multi-seed consensus over single-seed rating', () => {
  const seedA = makeLibraryItem({ tmdbId: 1, collectionIds: ['highly_recommend'] });
  const seedB = makeLibraryItem({ tmdbId: 2, collectionIds: ['highly_recommend'] });
  const seedC = makeLibraryItem({ tmdbId: 3, collectionIds: ['highly_recommend'] });

  const consensusPick = makeTmdbRec({ id: 901, title: 'Consensus Pick', vote_average: 7.4 });
  const singleHighRated = makeTmdbRec({ id: 902, title: 'Single Seed Hit', vote_average: 9.1 });
  const excludedPick = makeTmdbRec({ id: 903, title: 'Already Watched', vote_average: 8.5 });
  const noPosterPick = makeTmdbRec({ id: 904, title: 'Missing Poster', poster_path: null });
  const lowVotesPick = makeTmdbRec({
    id: 905,
    title: 'Low Votes',
    vote_count: 15,
    vote_average: 8.0,
  });

  const ranked = rankCollaborativeRecommendations(
    [
      { seed: seedA, results: [singleHighRated, consensusPick, excludedPick, noPosterPick, consensusPick] },
      { seed: seedB, results: [consensusPick, lowVotesPick] },
      { seed: seedC, results: [consensusPick] },
    ],
    { excludedKeys: new Set(['movie:903']), limit: 10 },
  );

  assert.equal(ranked[0].tmdbId, 901);
  assert.equal(ranked[1].tmdbId, 902);
  // Low votes item backfills after primary quality-floor items
  assert.equal(ranked[2].tmdbId, 905);
  assert.equal(ranked.some((item) => item.tmdbId === 903), false);
  assert.equal(ranked.some((item) => item.tmdbId === 904), false);
});

test('isPickedForYouCacheValid enforces signature match and 24h TTL', () => {
  const seeds = [
    makeLibraryItem({ tmdbId: 1, collectionIds: ['highly_recommend'] }),
    makeLibraryItem({ tmdbId: 2, collectionIds: ['highly_recommend'] }),
  ];
  const sig = buildSeedSignature(seeds);
  const now = 1750000000000;
  const cache = {
    seedSignature: sig,
    fetchedAt: now - 1000,
    seedKeys: ['movie:1', 'movie:2'],
    items: [{ mediaType: 'movie', tmdbId: 901, title: 'Pick' }],
  };

  assert.equal(isPickedForYouCacheValid(cache, sig, now), true);
  assert.equal(isPickedForYouCacheValid(cache, 'movie:1', now), false);
  assert.equal(
    isPickedForYouCacheValid(cache, sig, now + PICKED_FOR_YOU_CACHE_TTL_MS),
    false,
  );
  assert.equal(isPickedForYouCacheValid({ ...cache, items: [] }, sig, now), false);
});

test('filterPickedForYouItems removes newly watched, dropped, or watch_next titles live', () => {
  const items = [
    { mediaType: 'movie', tmdbId: 901, title: 'Still Fresh' },
    { mediaType: 'movie', tmdbId: 902, title: 'Just Watched' },
    { mediaType: 'movie', tmdbId: 903, title: 'Saved To Watch Next' },
  ];
  const watchlist = [
    makeLibraryItem({ tmdbId: 902, status: 'watched', collectionIds: ['watched'] }),
    makeLibraryItem({ tmdbId: 903, status: 'saved', collectionIds: ['watch_next'] }),
  ];

  const filtered = filterPickedForYouItems(items, watchlist);
  assert.deepEqual(
    filtered.map((item) => item.tmdbId),
    [901],
  );
});

test('mediaType scoping separates movie and tv seeds, recommendations, and rail helpers', () => {
  const watchlist = [
    makeLibraryItem({ tmdbId: 1, mediaType: 'movie', collectionIds: ['highly_recommend'] }),
    makeLibraryItem({ tmdbId: 2, mediaType: 'tv', collectionIds: ['highly_recommend'] }),
  ];

  assert.deepEqual(
    getHighlyRecommendSeeds(watchlist, 'movie').map((s) => `${s.mediaType}:${s.tmdbId}`),
    ['movie:1'],
  );
  assert.deepEqual(
    getHighlyRecommendSeeds(watchlist, 'tv').map((s) => `${s.mediaType}:${s.tmdbId}`),
    ['tv:2'],
  );

  const movieRec = makeTmdbRec({ id: 501, media_type: 'movie', title: 'Movie Rec' });
  const tvRec = makeTmdbRec({ id: 502, media_type: 'tv', name: 'TV Rec', title: undefined });
  const seed = watchlist[0];

  const moviesOnly = rankCollaborativeRecommendations([{ seed, results: [movieRec, tvRec] }], {
    mediaType: 'movie',
  });
  const tvOnly = rankCollaborativeRecommendations([{ seed, results: [movieRec, tvRec] }], {
    mediaType: 'tv',
  });

  assert.deepEqual(
    moviesOnly.map((i) => `${i.mediaType}:${i.tmdbId}`),
    ['movie:501'],
  );
  assert.deepEqual(
    tvOnly.map((i) => `${i.mediaType}:${i.tmdbId}`),
    ['tv:502'],
  );

  assert.equal(getPickedForYouMediaType(PICKED_FOR_YOU_MOVIES_RAIL_ID), 'movie');
  assert.equal(getPickedForYouMediaType(PICKED_FOR_YOU_TV_RAIL_ID), 'tv');
  assert.equal(isPickedForYouRailId(PICKED_FOR_YOU_MOVIES_RAIL_ID), true);
  assert.equal(isPickedForYouRailId(PICKED_FOR_YOU_TV_RAIL_ID), true);
  assert.equal(isPickedForYouRailId('trakt-trending'), false);
});

test('rankCollaborativeRecommendations preserves top 1-2 seed titles as becauseOf', () => {
  const seedPrisoners = makeLibraryItem({
    tmdbId: 146233,
    title: 'Prisoners',
    collectionIds: ['highly_recommend'],
  });
  const seedZodiac = makeLibraryItem({
    tmdbId: 1949,
    title: 'Zodiac',
    collectionIds: ['highly_recommend'],
  });
  const seedSeven = makeLibraryItem({
    tmdbId: 807,
    title: 'Se7en',
    collectionIds: ['highly_recommend'],
  });

  const filler = makeTmdbRec({ id: 700, title: 'Filler' });
  const multiSeedHit = makeTmdbRec({ id: 910, title: 'Nightcrawler', vote_average: 7.9 });
  const singleSeedHit = makeTmdbRec({ id: 911, title: 'Enemy', vote_average: 7.2 });

  const ranked = rankCollaborativeRecommendations([
    // Se7en recommends Nightcrawler at position 2
    { seed: seedSeven, results: [filler, filler, multiSeedHit] },
    // Prisoners recommends Nightcrawler at position 0 (strongest) and Enemy at position 1
    { seed: seedPrisoners, results: [multiSeedHit, singleSeedHit] },
    // Zodiac recommends Nightcrawler at position 1 (second strongest)
    { seed: seedZodiac, results: [filler, multiSeedHit] },
  ]);

  const nightcrawler = ranked.find((item) => item.tmdbId === 910);
  const enemy = ranked.find((item) => item.tmdbId === 911);

  assert.ok(nightcrawler);
  assert.deepEqual(nightcrawler.becauseOf, ['Prisoners', 'Zodiac']);

  assert.ok(enemy);
  assert.deepEqual(enemy.becauseOf, ['Prisoners']);
});

test('filterPickedForYouItems excludes dismissed keys alongside watchlist exclusions', () => {
  const items = [
    { mediaType: 'movie', tmdbId: 901, title: 'Keep Me' },
    { mediaType: 'movie', tmdbId: 902, title: 'Dismissed Film' },
    { mediaType: 'tv', tmdbId: 903, title: 'Dismissed Show' },
  ];

  const fromSet = filterPickedForYouItems(items, [], new Set(['movie:902']));
  assert.deepEqual(
    fromSet.map((i) => `${i.mediaType}:${i.tmdbId}`),
    ['movie:901', 'tv:903'],
  );

  const fromArray = filterPickedForYouItems(items, [], ['movie:902', 'tv:903']);
  assert.deepEqual(
    fromArray.map((i) => `${i.mediaType}:${i.tmdbId}`),
    ['movie:901'],
  );
});

test('loadDismissedPickedKeys and dismissPickedForYouKey persist and filter loadPickedForYouPool', async () => {
  const store = new Map();
  const memoryStorage = {
    async getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async setItem(key, value) {
      store.set(key, value);
    },
  };

  const initial = await loadDismissedPickedKeys(memoryStorage);
  assert.equal(initial.size, 0);

  const afterKey = await dismissPickedForYouKey('movie:902', memoryStorage);
  assert.equal(afterKey.has('movie:902'), true);

  const afterItem = await dismissPickedForYouKey(
    { mediaType: 'tv', tmdbId: 903 },
    memoryStorage,
  );
  assert.equal(afterItem.has('movie:902'), true);
  assert.equal(afterItem.has('tv:903'), true);

  const persistedRaw = store.get(PICKED_FOR_YOU_DISMISSED_KEY);
  assert.ok(persistedRaw);
  assert.deepEqual(JSON.parse(persistedRaw).sort(), ['movie:902', 'tv:903']);

  // Seed a valid cached pool and confirm dismissed items are filtered out
  const watchlist = [
    makeLibraryItem({
      tmdbId: 146233,
      title: 'Prisoners',
      watchlistCategoryId: 'highly_recommend',
      collectionIds: ['highly_recommend'],
    }),
  ];
  const now = 1750000000000;
  await savePickedForYouCache(
    {
      seedSignature: buildSeedSignature(getHighlyRecommendSeeds(watchlist)),
      fetchedAt: now - 1000,
      seedKeys: ['movie:146233'],
      items: [
        { mediaType: 'movie', tmdbId: 901, title: 'Keep Me', becauseOf: ['Prisoners'] },
        { mediaType: 'movie', tmdbId: 902, title: 'Dismissed Film', becauseOf: ['Prisoners'] },
        { mediaType: 'tv', tmdbId: 903, title: 'Dismissed Show', becauseOf: ['Prisoners'] },
      ],
    },
    'all',
    memoryStorage,
  );

  const pool = await loadPickedForYouPool(watchlist, { now, storage: memoryStorage });
  assert.equal(pool.fromCache, true);
  assert.deepEqual(
    pool.items.map((item) => item.tmdbId),
    [901],
  );
  assert.deepEqual(pool.items[0].becauseOf, ['Prisoners']);
});

test('RailListScreen renders subtle Because you loved caption only when becauseOf is present', () => {
  const railListSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, '..', 'src', 'components', 'RailListScreen.js'),
    'utf8',
  );
  assert.match(railListSrc, /Because you loved /);
  assert.match(railListSrc, /item\?\.becauseOf\?\.length > 0/);
  assert.match(railListSrc, /showCaption=\{Boolean\(becauseCaption\)\}/);
  assert.match(railListSrc, /metaText=\{becauseCaption\}/);
});
