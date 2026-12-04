import test from 'node:test';
import assert from 'node:assert/strict';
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
