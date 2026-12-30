import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  HOME_TV_META_TTL_MS,
  applyTriStateSelection,
  buildAtmosphereGradientColors,
  buildHomeWhereScopeItems,
  countActiveHomeFilters,
  ensureHomeTvMetaForItems,
  formatHomeGenreSummary,
  formatHomeRatingSummary,
  formatHomeRuntimeSummary,
  formatHomeSeasonsSummary,
  formatHomeTvStatusSummary,
  formatHomeYearSummary,
  formatTriStateSummary,
  getAvailableHomeGenres,
  getAvailableHomeLanguages,
  getFreshHomeTvMeta,
  isRatingFilterActive,
  isRuntimeFilterActive,
  isSeasonsFilterActive,
  isTvStatusFilterActive,
  isYearFilterActive,
  matchesHomeGenreFilter,
  matchesHomeLanguageFilter,
  matchesHomeRatingFilter,
  matchesHomeRuntimeFilter,
  matchesHomeSeasonsFilter,
  matchesHomeTvStatusFilter,
  matchesHomeYearFilter,
  normalizeTvSeriesStatus,
  resolveCredibleRatingScore,
  resolveGenreLabel,
  resolveHomeMediaFilterAutoScope,
  selectFilteredHeroPool,
  setHomeTvMetaEntry,
  sortFilteredRailItems,
} from '../src/lib/homeFilters.js';
import {
  isWhereTriStateNarrowing,
  titleMatchesWhereToWatchTriState,
} from '../src/lib/whereToWatch.js';
import { normalizeWatchlistItem } from '../src/lib/watchlistModel.js';
import { getAllAwardWinners, getAllTvAwardWinners } from '../src/lib/awardsCatalog.js';
import { buildDefaultPrepopulatedMovieWatchlist } from '../src/lib/defaultMovieWatchlist.js';
import { buildDefaultPrepopulatedTvWatchlist } from '../src/lib/defaultWatchlist.js';

test('resolveGenreLabel maps movie and TV TMDB genre IDs', () => {
  assert.equal(resolveGenreLabel(18), 'Drama');
  assert.equal(resolveGenreLabel(878), 'Science Fiction');
  assert.equal(resolveGenreLabel(10765), 'Sci-Fi & Fantasy');
  assert.equal(resolveGenreLabel(999999), null);
});

test('getAvailableHomeGenres deduplicates items, respects mediaFilter, and sorts by count desc', () => {
  const pool = [
    { mediaType: 'movie', tmdbId: 1, genreIds: [18, 53] },
    { mediaType: 'movie', tmdbId: 1, genreIds: [18, 53] }, // duplicate
    { mediaType: 'movie', tmdbId: 2, genreIds: [18, 35] },
    { mediaType: 'tv', tmdbId: 3, genreIds: [10765, 18] },
  ];

  const all = getAvailableHomeGenres(pool, null);
  assert.equal(all[0].id, 18);
  assert.equal(all[0].count, 3);
  assert.ok(all.some((g) => g.id === 10765 && g.count === 1));

  const moviesOnly = getAvailableHomeGenres(pool, 'movie');
  assert.equal(moviesOnly[0].id, 18);
  assert.equal(moviesOnly[0].count, 2);
  assert.ok(!moviesOnly.some((g) => g.id === 10765));
});

test('matchesHomeGenreFilter performs multi-select OR matching', () => {
  const dramaThriller = { mediaType: 'movie', genreIds: [18, 53] };
  const comedy = { mediaType: 'movie', genreIds: [35] };
  const noGenres = { mediaType: 'movie' };

  assert.equal(matchesHomeGenreFilter(dramaThriller, []), true);
  assert.equal(matchesHomeGenreFilter(noGenres, []), true);
  assert.equal(matchesHomeGenreFilter(dramaThriller, [53, 27]), true);
  assert.equal(matchesHomeGenreFilter(comedy, [53, 27]), false);
  assert.equal(matchesHomeGenreFilter(noGenres, [18]), false);
});

test('matchesHomeRuntimeFilter enforces movies-only and min/max bounds', () => {
  const shortMovie = { mediaType: 'movie', runtime: 88 };
  const midMovie = { mediaType: 'movie', runtime: 115 };
  const longMovie = { mediaType: 'movie', runtimeMinutes: 165 };
  const unknownMovie = { mediaType: 'movie' };
  const tvShow = { mediaType: 'tv', runtime: 50 };

  assert.equal(isRuntimeFilterActive('', ''), false);
  assert.equal(matchesHomeRuntimeFilter(tvShow, '', ''), true);
  assert.equal(matchesHomeRuntimeFilter(unknownMovie, '', ''), true);

  // UNDER 105
  assert.equal(matchesHomeRuntimeFilter(shortMovie, '', '105'), true);
  assert.equal(matchesHomeRuntimeFilter(midMovie, '', '105'), false);
  assert.equal(matchesHomeRuntimeFilter(tvShow, '', '105'), false);
  assert.equal(matchesHomeRuntimeFilter(unknownMovie, '', '105'), false);

  // OVER 120
  assert.equal(matchesHomeRuntimeFilter(shortMovie, '120', ''), false);
  assert.equal(matchesHomeRuntimeFilter(longMovie, '120', ''), true);

  // BETWEEN 90 and 130
  assert.equal(matchesHomeRuntimeFilter(shortMovie, '90', '130'), false);
  assert.equal(matchesHomeRuntimeFilter(midMovie, '90', '130'), true);
  assert.equal(matchesHomeRuntimeFilter(longMovie, '90', '130'), false);
});

test('countActiveHomeFilters counts each of the 5 facets accurately', () => {
  assert.equal(countActiveHomeFilters({}), 0);
  assert.equal(
    countActiveHomeFilters({
      genreIds: [18, 53],
      minRuntime: '',
      maxRuntime: '105',
      language: { code: 'fr', label: 'French' },
      country: { code: 'CA', label: 'Canada' },
      serviceKey: 'netflix',
    }),
    5,
  );
  assert.equal(
    countActiveHomeFilters({
      genreIds: [18],
      language: { code: 'ja', label: 'Japanese' },
    }),
    2,
  );
});

test('formatHomeGenreSummary and formatHomeRuntimeSummary produce compact hub labels', () => {
  assert.equal(formatHomeGenreSummary([]), 'All genres');
  assert.equal(formatHomeGenreSummary([18]), 'Drama');
  assert.equal(formatHomeGenreSummary([18, 53]), 'Drama, Thriller');
  assert.equal(formatHomeGenreSummary([18, 53, 35]), 'Drama +2');

  assert.equal(formatHomeRuntimeSummary('', ''), 'Any runtime');
  assert.notEqual(formatHomeRuntimeSummary('', '105'), 'Any runtime');
});

test('normalizeWatchlistItem preserves genreIds and runtime and leaves unchecked fields undefined', () => {
  const unchecked = normalizeWatchlistItem({
    mediaType: 'movie',
    tmdbId: 101,
    title: 'Test Movie',
  });
  assert.equal(unchecked.genreIds, undefined);
  assert.equal(unchecked.runtime, undefined);

  const enriched = normalizeWatchlistItem({
    mediaType: 'movie',
    tmdbId: 102,
    title: 'Enriched Movie',
    genreIds: [18, '53', 18],
    runtimeMinutes: 124.4,
  });
  assert.deepEqual(enriched.genreIds, [18, 53]);
  assert.equal(enriched.runtime, 124);
});

test('enriched static catalogs include genreIds (and runtime for movies)', () => {
  const movieWinners = getAllAwardWinners();
  const tvWinners = getAllTvAwardWinners();
  const defaultMovies = buildDefaultPrepopulatedMovieWatchlist();
  const defaultTv = buildDefaultPrepopulatedTvWatchlist();

  const movieWithGenres = movieWinners.filter((m) => Array.isArray(m.genreIds) && m.genreIds.length > 0);
  const movieWithRuntime = movieWinners.filter((m) => typeof m.runtime === 'number' && m.runtime > 0);
  assert.ok(movieWithGenres.length > movieWinners.length * 0.9, 'most movie winners should have genreIds');
  assert.ok(movieWithRuntime.length > movieWinners.length * 0.9, 'most movie winners should have runtime');

  const tvWithGenres = tvWinners.filter((t) => Array.isArray(t.genreIds) && t.genreIds.length > 0);
  assert.ok(tvWithGenres.length > tvWinners.length * 0.9, 'most TV winners should have genreIds');

  assert.ok(
    defaultMovies.every((m) => Array.isArray(m.genreIds) && typeof m.runtime === 'number'),
    'all default IMDb Top 100 movies should have genreIds and runtime',
  );
  assert.ok(
    defaultTv.every((t) => Array.isArray(t.genreIds)),
    'all default IMDb Top 100 TV series should have genreIds',
  );
});

test('applyTriStateSelection handles tap-to-include and hold-to-exclude transitions', () => {
  // Tap: neutral -> include -> neutral
  let res = applyTriStateSelection([], [], 18, 'tap');
  assert.deepEqual(res.include, [18]);
  assert.deepEqual(res.exclude, []);

  res = applyTriStateSelection(res.include, res.exclude, 18, 'tap');
  assert.deepEqual(res.include, []);
  assert.deepEqual(res.exclude, []);

  // Hold: neutral -> exclude -> neutral
  res = applyTriStateSelection([], [], 27, 'hold');
  assert.deepEqual(res.include, []);
  assert.deepEqual(res.exclude, [27]);

  // Hold from include -> exclude directly
  res = applyTriStateSelection([18], [], 18, 'hold');
  assert.deepEqual(res.include, []);
  assert.deepEqual(res.exclude, [18]);

  // Tap from exclude -> neutral
  res = applyTriStateSelection([], [18], 18, 'tap');
  assert.deepEqual(res.include, []);
  assert.deepEqual(res.exclude, []);
});

test('matchesHomeGenreFilter and matchesHomeLanguageFilter enforce include + exclude', () => {
  const dramaHorror = { mediaType: 'movie', genreIds: [18, 27], originalLanguageCode: 'en' };
  const dramaOnly = { mediaType: 'movie', genreIds: [18], originalLanguageCode: 'fr' };
  const unknownLang = { mediaType: 'movie', genreIds: [35] };

  assert.equal(matchesHomeGenreFilter(dramaHorror, [18], [27]), false);
  assert.equal(matchesHomeGenreFilter(dramaOnly, [18], [27]), true);
  assert.equal(matchesHomeGenreFilter(dramaHorror, [], [27]), false);
  assert.equal(matchesHomeGenreFilter(dramaOnly, [], [27]), true);

  assert.equal(matchesHomeLanguageFilter(dramaHorror, [], ['en']), false);
  assert.equal(matchesHomeLanguageFilter(dramaOnly, [], ['en']), true);
  assert.equal(matchesHomeLanguageFilter(dramaOnly, ['fr', 'ja'], ['en']), true);
  assert.equal(matchesHomeLanguageFilter(unknownLang, ['other'], []), true);
  assert.equal(matchesHomeLanguageFilter(unknownLang, [], ['other']), false);
});

test('titleMatchesWhereToWatchTriState handles include + exclude for countries and services', () => {
  const onNetflixAndPrimeCA = { netflix: ['CA', 'US'], amazon_prime_video: ['CA'] };
  const onPrimeCAOnly = { amazon_prime_video: ['CA'] };
  const onNetflixUSOnly = { netflix: ['US'] };
  const notStreaming = {};

  assert.equal(isWhereTriStateNarrowing({}), false);
  assert.equal(isWhereTriStateNarrowing({ excludeServices: ['netflix'] }), true);

  // Exclude Netflix only: hides titles on Netflix, keeps Prime-only and unstreamable
  assert.equal(
    titleMatchesWhereToWatchTriState(onNetflixAndPrimeCA, { excludeServices: ['netflix'] }),
    false,
  );
  assert.equal(
    titleMatchesWhereToWatchTriState(onPrimeCAOnly, { excludeServices: ['netflix'] }),
    true,
  );
  assert.equal(
    titleMatchesWhereToWatchTriState(notStreaming, { excludeServices: ['netflix'] }),
    true,
  );

  // Canada + Not Netflix: must stream in Canada and NOT on Netflix in Canada
  assert.equal(
    titleMatchesWhereToWatchTriState(onNetflixAndPrimeCA, {
      includeCountries: ['CA'],
      excludeServices: ['netflix'],
    }),
    false,
  );
  assert.equal(
    titleMatchesWhereToWatchTriState(onPrimeCAOnly, {
      includeCountries: ['CA'],
      excludeServices: ['netflix'],
    }),
    true,
  );
  assert.equal(
    titleMatchesWhereToWatchTriState(onNetflixUSOnly, {
      includeCountries: ['CA'],
      excludeServices: ['netflix'],
    }),
    false,
  );

  // Exclude US country
  assert.equal(
    titleMatchesWhereToWatchTriState(onNetflixUSOnly, { excludeCountries: ['US'] }),
    false,
  );
  assert.equal(
    titleMatchesWhereToWatchTriState(onPrimeCAOnly, { excludeCountries: ['US'] }),
    true,
  );
});

test('formatTriStateSummary and countActiveHomeFilters handle tri-state selections', () => {
  assert.equal(formatTriStateSummary(['Drama'], ['Horror'], 'All genres'), 'Drama · Not Horror');
  assert.equal(formatTriStateSummary([], ['English'], 'All languages'), 'Not English');
  assert.equal(formatHomeGenreSummary([18], [27]), 'Drama · Not Horror');
  assert.equal(
    countActiveHomeFilters({
      excludeGenreIds: [27],
      excludeLanguages: ['en'],
      includeCountries: ['CA'],
      excludeServices: ['netflix'],
      maxRuntime: '105',
    }),
    5,
  );
});

test('getAvailableHomeLanguages scopes watchlist and honors by mediaFilter without cross-media leakage', () => {
  const collections = [{ id: 'watch_next', name: 'Watch Next' }];
  const watchlist = [
    {
      mediaType: 'movie',
      tmdbId: 1,
      collectionIds: ['watch_next'],
      originalLanguageCode: 'fr',
    },
    {
      mediaType: 'tv',
      tmdbId: 2,
      collectionIds: ['watch_next'],
      originalLanguageCode: 'ko',
    },
  ];
  const honors = [
    { mediaType: 'movie', tmdbId: 1, originalLanguageCode: 'fr' }, // duplicate of watchlist movie
    { mediaType: 'movie', tmdbId: 3, original_language: 'ja' }, // raw TMDb field
    { mediaType: 'tv', tmdbId: 4, originalLanguageCode: 'es' },
  ];

  const moviesOnly = getAvailableHomeLanguages(watchlist, collections, honors, 'movie');
  assert.deepEqual(
    moviesOnly.map((l) => [l.code, l.count]),
    [
      ['fr', 1],
      ['ja', 1],
    ],
  );

  const tvOnly = getAvailableHomeLanguages(watchlist, collections, honors, 'tv');
  assert.deepEqual(
    tvOnly.map((l) => [l.code, l.count]),
    [
      ['ko', 1],
      ['es', 1],
    ],
  );
});

test('buildHomeWhereScopeItems deduplicates and scopes watchlist + honors by mediaFilter', () => {
  const watchlist = [
    { mediaType: 'movie', tmdbId: 10, title: 'M1' },
    { mediaType: 'tv', tmdbId: 20, title: 'T1' },
  ];
  const honors = [
    { mediaType: 'movie', tmdbId: 10, title: 'M1' }, // duplicate
    { mediaType: 'movie', tmdbId: 11, title: 'M2' },
    { mediaType: 'tv', tmdbId: 21, title: 'T2' },
  ];

  const movieScope = buildHomeWhereScopeItems(watchlist, honors, 'movie');
  assert.deepEqual(
    movieScope.map((i) => `${i.mediaType}:${i.tmdbId}`),
    ['movie:10', 'movie:11'],
  );

  const tvScope = buildHomeWhereScopeItems(watchlist, honors, 'tv');
  assert.deepEqual(
    tvScope.map((i) => `${i.mediaType}:${i.tmdbId}`),
    ['tv:20', 'tv:21'],
  );

  const allScope = buildHomeWhereScopeItems(watchlist, honors, null);
  assert.equal(allScope.length, 4);
});

test('Home filter matchers handle genres objects, raw original_language, case insensitivity, and string runtimes', () => {
  const rawTmdbMovie = {
    mediaType: 'movie',
    genres: [{ id: 18, name: 'Drama' }, { id: 53, name: 'Thriller' }],
    original_language: 'FR',
    runtime: '112',
  };

  assert.equal(matchesHomeGenreFilter(rawTmdbMovie, ['18'], []), true);
  assert.equal(matchesHomeGenreFilter(rawTmdbMovie, [18], ['53']), false);
  assert.equal(matchesHomeLanguageFilter(rawTmdbMovie, ['fr'], []), true);
  assert.equal(matchesHomeLanguageFilter(rawTmdbMovie, [], ['FR']), false);
  assert.equal(matchesHomeRuntimeFilter(rawTmdbMovie, '90', '120'), true);
  assert.equal(matchesHomeRuntimeFilter(rawTmdbMovie, '', '100'), false);
});

test('resolveCredibleRatingScore and sortFilteredRailItems demote 1-vote 10.0 and unrated obscure titles below acclaimed hits', () => {
  const obscureOneVote = {
    mediaType: 'movie',
    tmdbId: 848700,
    title: 'Minotaur',
    ratingValue: 10.0,
    voteCount: 1,
    year: '2026',
  };
  const parasite = {
    mediaType: 'movie',
    tmdbId: 496243,
    title: 'Parasite',
    ratingValue: 8.5,
    voteCount: 18000,
    year: '2019',
  };
  const unrated = {
    mediaType: 'movie',
    tmdbId: 999999,
    title: 'Unrated Short',
    ratingValue: 0,
    voteCount: 0,
    year: '2025',
  };

  assert.ok(resolveCredibleRatingScore(parasite) > resolveCredibleRatingScore(obscureOneVote));
  assert.equal(resolveCredibleRatingScore(unrated), 0);

  const sortedByRating = sortFilteredRailItems([obscureOneVote, unrated, parasite], 'rating');
  assert.deepEqual(
    sortedByRating.map((i) => i.title),
    ['Parasite', 'Minotaur', 'Unrated Short'],
  );

  const sortedByYear = sortFilteredRailItems([parasite, obscureOneVote, unrated], 'year');
  assert.deepEqual(
    sortedByYear.map((i) => i.title),
    ['Minotaur', 'Unrated Short', 'Parasite'],
  );
});

test('selectFilteredHeroPool prevents Hero #1 from duplicating Watch Next #1 and ranks acclaimed titles first', () => {
  const godfather = {
    mediaType: 'movie',
    tmdbId: 238,
    title: 'The Godfather',
    ratingValue: 8.7,
    voteCount: 20000,
    posterUrl: 'https://image.tmdb.org/t/p/w500/godfather.jpg',
  };
  const parasite = {
    mediaType: 'movie',
    tmdbId: 496243,
    title: 'Parasite',
    ratingValue: 8.5,
    voteCount: 18000,
    posterUrl: 'https://image.tmdb.org/t/p/w500/parasite.jpg',
  };
  const obscure = {
    mediaType: 'movie',
    tmdbId: 848700,
    title: 'Pure Scum',
    ratingValue: 10.0,
    voteCount: 1,
    posterUrl: 'https://image.tmdb.org/t/p/w500/scum.jpg',
  };

  const watchlistRows = [{ category: { id: 'watch_next' }, items: [godfather, obscure] }];
  const awardRows = [{ category: { id: 'award_cannes' }, items: [parasite, obscure] }];

  const hero = selectFilteredHeroPool(watchlistRows, awardRows, [], 12);
  // Hero #1 must NOT duplicate Watch Next #1 (The Godfather)
  assert.equal(hero[0].tmdbId, parasite.tmdbId);
  assert.equal(hero[1].tmdbId, godfather.tmdbId);
  assert.equal(hero[2].tmdbId, obscure.tmdbId);
});

test('buildAtmosphereGradientColors produces 5 smooth stops ending in cinema-black transparent', () => {
  const { colors, locations } = buildAtmosphereGradientColors('#100c08');
  assert.equal(colors.length, 5);
  assert.equal(locations.length, 5);
  assert.equal(colors[4], 'rgba(4, 3, 1, 0)');
  assert.equal(locations[0], 0);
  assert.equal(locations[4], 1);
});

test('isSeasonsFilterActive and isTvStatusFilterActive detect active TV filter states', () => {
  assert.equal(isSeasonsFilterActive('', ''), false);
  assert.equal(isSeasonsFilterActive('0', ''), false);
  assert.equal(isSeasonsFilterActive('1', '1'), true);
  assert.equal(isSeasonsFilterActive('5', ''), true);
  assert.equal(isSeasonsFilterActive('', '3'), true);

  assert.equal(isTvStatusFilterActive(''), false);
  assert.equal(isTvStatusFilterActive('any'), false);
  assert.equal(isTvStatusFilterActive('returning'), true);
  assert.equal(isTvStatusFilterActive('ended'), true);
  assert.equal(isTvStatusFilterActive('0'), true);
  assert.equal(isTvStatusFilterActive('3'), true);
});

test('normalizeTvSeriesStatus maps TMDB statuses and ignores WatchlistItem statuses', () => {
  assert.equal(normalizeTvSeriesStatus('Returning Series'), 'returning');
  assert.equal(normalizeTvSeriesStatus('returning'), 'returning');
  assert.equal(normalizeTvSeriesStatus('In Production'), 'returning');
  assert.equal(normalizeTvSeriesStatus('0'), 'returning');

  assert.equal(normalizeTvSeriesStatus('Ended'), 'ended');
  assert.equal(normalizeTvSeriesStatus('ending'), 'ended');
  assert.equal(normalizeTvSeriesStatus('Canceled'), 'ended');
  assert.equal(normalizeTvSeriesStatus('Cancelled'), 'ended');
  assert.equal(normalizeTvSeriesStatus('3'), 'ended');
  assert.equal(normalizeTvSeriesStatus('4'), 'ended');

  // Watchlist statuses must never be misclassified as TV airing statuses
  assert.equal(normalizeTvSeriesStatus('saved'), null);
  assert.equal(normalizeTvSeriesStatus('watching'), null);
  assert.equal(normalizeTvSeriesStatus('watched'), null);
  assert.equal(normalizeTvSeriesStatus('dropped'), null);
  assert.equal(normalizeTvSeriesStatus(''), null);
  assert.equal(normalizeTvSeriesStatus(null), null);
});

test('matchesHomeSeasonsFilter enforces TV-only and min/max bounds with direct or cached metadata', () => {
  const miniSeries = { mediaType: 'tv', tmdbId: 10, numberOfSeasons: 1 };
  const midShow = { mediaType: 'tv', tmdbId: 11, number_of_seasons: 3 };
  const longShow = { mediaType: 'tv', tmdbId: 12, numberOfSeasons: 8 };
  const uncachedShow = { mediaType: 'tv', tmdbId: 13 };
  const cachedShow = { mediaType: 'tv', tmdbId: 14 };
  const movie = { mediaType: 'movie', tmdbId: 99, numberOfSeasons: 1 };

  const tvMetaMap = new Map([['tv:14', { numberOfSeasons: 2, seriesStatus: 'Returning Series' }]]);

  // Inactive matches everything
  assert.equal(matchesHomeSeasonsFilter(movie, '', '', tvMetaMap), true);
  assert.equal(matchesHomeSeasonsFilter(uncachedShow, '', '', tvMetaMap), true);

  // Exact 1 season
  assert.equal(matchesHomeSeasonsFilter(miniSeries, '1', '1', tvMetaMap), true);
  assert.equal(matchesHomeSeasonsFilter(midShow, '1', '1', tvMetaMap), false);
  assert.equal(matchesHomeSeasonsFilter(movie, '1', '1', tvMetaMap), false);
  assert.equal(matchesHomeSeasonsFilter(uncachedShow, '1', '1', tvMetaMap), false);

  // Cached lookup for exact 2 seasons
  assert.equal(matchesHomeSeasonsFilter(cachedShow, '2', '2', tvMetaMap), true);
  assert.equal(matchesHomeSeasonsFilter(cachedShow, '2', '2', null), false);

  // 5+ seasons
  assert.equal(matchesHomeSeasonsFilter(longShow, '5', '', tvMetaMap), true);
  assert.equal(matchesHomeSeasonsFilter(midShow, '5', '', tvMetaMap), false);

  // Between 2 and 4 seasons
  assert.equal(matchesHomeSeasonsFilter(miniSeries, '2', '4', tvMetaMap), false);
  assert.equal(matchesHomeSeasonsFilter(cachedShow, '2', '4', tvMetaMap), true);
  assert.equal(matchesHomeSeasonsFilter(midShow, '2', '4', tvMetaMap), true);
  assert.equal(matchesHomeSeasonsFilter(longShow, '2', '4', tvMetaMap), false);

  // Up to 2 seasons
  assert.equal(matchesHomeSeasonsFilter(miniSeries, '', '2', tvMetaMap), true);
  assert.equal(matchesHomeSeasonsFilter(cachedShow, '', '2', tvMetaMap), true);
  assert.equal(matchesHomeSeasonsFilter(midShow, '', '2', tvMetaMap), false);
});

test('matchesHomeTvStatusFilter enforces returning/ended/any and ignores watchlist status field', () => {
  const returningShow = {
    mediaType: 'tv',
    tmdbId: 20,
    status: 'watching', // watchlist status
    seriesStatus: 'Returning Series',
  };
  const endedShow = {
    mediaType: 'tv',
    tmdbId: 21,
    status: 'watched', // watchlist status
    seriesStatus: 'Ended',
  };
  const canceledShow = {
    mediaType: 'tv',
    tmdbId: 22,
    seriesStatus: 'Canceled',
  };
  const watchlistOnlyShow = {
    mediaType: 'tv',
    tmdbId: 23,
    status: 'watched', // watchlist status only, no seriesStatus
  };
  const cachedShow = {
    mediaType: 'tv',
    tmdbId: 24,
    status: 'saved',
  };
  const movie = { mediaType: 'movie', tmdbId: 99, seriesStatus: 'Ended' };

  const tvMetaMap = new Map([['tv:24', { numberOfSeasons: 4, seriesStatus: 'Ended' }]]);

  // Any status
  assert.equal(matchesHomeTvStatusFilter(movie, '', tvMetaMap), true);
  assert.equal(matchesHomeTvStatusFilter(watchlistOnlyShow, '', tvMetaMap), true);

  // Returning
  assert.equal(matchesHomeTvStatusFilter(returningShow, 'returning', tvMetaMap), true);
  assert.equal(matchesHomeTvStatusFilter(endedShow, 'returning', tvMetaMap), false);
  assert.equal(matchesHomeTvStatusFilter(canceledShow, 'returning', tvMetaMap), false);
  assert.equal(matchesHomeTvStatusFilter(watchlistOnlyShow, 'returning', tvMetaMap), false);
  assert.equal(matchesHomeTvStatusFilter(movie, 'returning', tvMetaMap), false);

  // Ended (includes Ended + Canceled + cached Ended)
  assert.equal(matchesHomeTvStatusFilter(endedShow, 'ended', tvMetaMap), true);
  assert.equal(matchesHomeTvStatusFilter(canceledShow, 'ended', tvMetaMap), true);
  assert.equal(matchesHomeTvStatusFilter(cachedShow, 'ended', tvMetaMap), true);
  assert.equal(matchesHomeTvStatusFilter(cachedShow, 'ended', null), false);
  assert.equal(matchesHomeTvStatusFilter(returningShow, 'ended', tvMetaMap), false);
  assert.equal(matchesHomeTvStatusFilter(watchlistOnlyShow, 'ended', tvMetaMap), false);
  assert.equal(matchesHomeTvStatusFilter(movie, 'ended', tvMetaMap), false);
});

test('countActiveHomeFilters and summaries include TV seasons and show status', () => {
  assert.equal(
    countActiveHomeFilters({
      genreIds: [18],
      minSeasons: '1',
      maxSeasons: '1',
      tvStatus: 'ended',
      includeLanguages: ['en'],
    }),
    4,
  );
  assert.equal(countActiveHomeFilters({ minSeasons: '5', maxSeasons: '' }), 1);
  assert.equal(countActiveHomeFilters({ tvStatus: 'returning' }), 1);

  assert.equal(formatHomeSeasonsSummary('', ''), 'Any seasons');
  assert.equal(formatHomeSeasonsSummary('1', '1'), '1 season');
  assert.equal(formatHomeSeasonsSummary('5', ''), '5+ seasons');
  assert.equal(formatHomeSeasonsSummary('2', '4'), '2 – 4 seasons');

  assert.equal(formatHomeTvStatusSummary(''), 'Any status');
  assert.equal(formatHomeTvStatusSummary('returning'), 'Returning series');
  assert.equal(formatHomeTvStatusSummary('ended'), 'Ended');
});

test('ensureHomeTvMetaForItems caches fetched TV metadata, skips movies/fresh/direct items, and handles failures', async () => {
  const now = 1_700_000_000_000;
  const cache = {};
  setHomeTvMetaEntry(
    cache,
    'tv:101',
    { numberOfSeasons: 5, seriesStatus: 'Ended' },
    now - 1000,
  );
  // Stale entry (older than TTL)
  setHomeTvMetaEntry(
    cache,
    'tv:102',
    { numberOfSeasons: 1, seriesStatus: 'Returning Series' },
    now - HOME_TV_META_TTL_MS - 1000,
  );

  assert.deepEqual(getFreshHomeTvMeta(cache, 'tv:101', now), {
    numberOfSeasons: 5,
    seriesStatus: 'Ended',
  });
  assert.equal(getFreshHomeTvMeta(cache, 'tv:102', now), null);

  const items = [
    { mediaType: 'movie', tmdbId: 50 }, // movie -> skipped
    { mediaType: 'tv', tmdbId: 101 }, // fresh cache -> skipped
    { mediaType: 'tv', tmdbId: 102 }, // stale cache -> fetched
    { mediaType: 'tv', tmdbId: 103, status: 'watched' }, // watchlist status only -> fetched
    { mediaType: 'tv', tmdbId: 104, numberOfSeasons: 2, seriesStatus: 'Ended' }, // direct -> skipped
    { mediaType: 'tv', tmdbId: 105 }, // simulated failure
  ];

  const fetchedIds = [];
  const result = await ensureHomeTvMetaForItems(items, {
    cache,
    now,
    concurrency: 2,
    fetchMeta: async (mediaType, tmdbId) => {
      assert.equal(mediaType, 'tv');
      fetchedIds.push(tmdbId);
      if (tmdbId === 102) return { numberOfSeasons: 2, seriesStatus: 'Returning Series' };
      if (tmdbId === 103) return { numberOfSeasons: 6, seriesStatus: 'Ended' };
      return null;
    },
  });

  assert.deepEqual(fetchedIds.sort((a, b) => a - b), [102, 103, 105]);
  assert.equal(result.checked, 3);
  assert.equal(result.fetched, 2);
  assert.equal(result.failed, 1);

  const fresh102 = getFreshHomeTvMeta(cache, 'tv:102', Date.now());
  assert.deepEqual(fresh102, { numberOfSeasons: 2, seriesStatus: 'Returning Series' });
  const fresh103 = getFreshHomeTvMeta(cache, 'tv:103', Date.now());
  assert.deepEqual(fresh103, { numberOfSeasons: 6, seriesStatus: 'Ended' });
  assert.equal(getFreshHomeTvMeta(cache, 'tv:105', Date.now()), null);
});

test('matchesHomeYearFilter and formatHomeYearSummary handle exact, after, before, and between', () => {
  const film1994 = { mediaType: 'movie', year: '1994' };
  const show2018 = { mediaType: 'tv', firstAirDate: '2018-06-03' };
  const unknownYear = { mediaType: 'movie', year: '' };

  assert.equal(isYearFilterActive('', ''), false);
  assert.equal(formatHomeYearSummary('', ''), 'Any year');
  assert.equal(matchesHomeYearFilter(unknownYear, '', ''), true);

  // Exact
  assert.equal(isYearFilterActive('1994', '1994'), true);
  assert.equal(formatHomeYearSummary('1994', '1994'), '1994');
  assert.equal(matchesHomeYearFilter(film1994, '1994', '1994'), true);
  assert.equal(matchesHomeYearFilter(show2018, '1994', '1994'), false);
  assert.equal(matchesHomeYearFilter(unknownYear, '1994', '1994'), false);

  // After
  assert.equal(matchesHomeYearFilter(film1994, '2010', ''), false);
  assert.equal(matchesHomeYearFilter(show2018, '2010', ''), true);

  // Before
  assert.equal(matchesHomeYearFilter(film1994, '', '2000'), true);
  assert.equal(matchesHomeYearFilter(show2018, '', '2000'), false);

  // Between
  assert.equal(formatHomeYearSummary('1990', '2000'), '1990 – 2000');
  assert.equal(matchesHomeYearFilter(film1994, '1990', '2000'), true);
  assert.equal(matchesHomeYearFilter(show2018, '1990', '2000'), false);
});

test('matchesHomeRatingFilter and formatHomeRatingSummary handle min, max, between, and exact', () => {
  const greatFilm = { mediaType: 'movie', ratingValue: 8.4, rating: '8.4/10' };
  const goodShow = { mediaType: 'tv', rating: '7.3/10' };
  const rawVoteMovie = { mediaType: 'movie', voteAverage: 8.1 };
  const unrated = { mediaType: 'movie' };

  assert.equal(isRatingFilterActive('', ''), false);
  assert.equal(isRatingFilterActive('0', '10.0'), false);
  assert.equal(formatHomeRatingSummary('', ''), 'Any rating');
  assert.equal(matchesHomeRatingFilter(unrated, '', ''), true);

  // Minimum 7.5+
  assert.equal(isRatingFilterActive('7.5', '10.0'), true);
  assert.equal(formatHomeRatingSummary('7.5', '10.0'), '7.5+');
  assert.equal(matchesHomeRatingFilter(greatFilm, '7.5', '10.0'), true);
  assert.equal(matchesHomeRatingFilter(rawVoteMovie, '7.5', '10.0'), true);
  assert.equal(matchesHomeRatingFilter(goodShow, '7.5', '10.0'), false);
  assert.equal(matchesHomeRatingFilter(unrated, '7.5', '10.0'), false);

  // Between 7.0 and 8.0
  assert.equal(formatHomeRatingSummary('7.0', '8.0'), '7 – 8');
  assert.equal(matchesHomeRatingFilter(goodShow, '7.0', '8.0'), true);
  assert.equal(matchesHomeRatingFilter(greatFilm, '7.0', '8.0'), false);

  // Exact 7.3
  assert.equal(formatHomeRatingSummary('7.3', '7.3'), '7.3');
  assert.equal(matchesHomeRatingFilter(goodShow, '7.3', '7.3'), true);
  assert.equal(matchesHomeRatingFilter(greatFilm, '7.3', '7.3'), false);
});

test('matchesHomeGenreFilter supports AND/OR combinator alongside excludes', () => {
  const dramaThriller = { mediaType: 'movie', genreIds: [18, 53] };
  const dramaOnly = { mediaType: 'movie', genreIds: [18] };
  const dramaThrillerHorror = { mediaType: 'movie', genreIds: [18, 53, 27] };

  assert.equal(matchesHomeGenreFilter(dramaOnly, [18, 53], [], 'OR'), true);
  assert.equal(matchesHomeGenreFilter(dramaOnly, [18, 53], [], 'AND'), false);
  assert.equal(matchesHomeGenreFilter(dramaThriller, [18, 53], [], 'AND'), true);
  assert.equal(matchesHomeGenreFilter(dramaThrillerHorror, [18, 53], [27], 'AND'), false);

  assert.equal(formatHomeGenreSummary([18, 53], [], 'OR'), 'Drama, Thriller');
  assert.equal(formatHomeGenreSummary([18, 53], [], 'AND'), 'Drama & Thriller');
  assert.equal(formatHomeGenreSummary([18, 53, 35], [27], 'AND'), 'Drama +2 (all) · Not Horror');
});

test('countActiveHomeFilters includes Release Year and Rating facets', () => {
  assert.equal(
    countActiveHomeFilters({
      fromYear: '2010',
      toYear: '2020',
      minRating: '7.5',
      maxRating: '10.0',
    }),
    2,
  );
  assert.equal(
    countActiveHomeFilters({
      fromYear: '',
      toYear: '',
      minRating: '0',
      maxRating: '10.0',
    }),
    0,
  );
});

test('resolveHomeMediaFilterAutoScope switches All to Movies or Shows on media-specific activation', () => {
  assert.equal(resolveHomeMediaFilterAutoScope(null, 'runtime', true), 'movie');
  assert.equal(resolveHomeMediaFilterAutoScope(null, 'tv', true), 'tv');
  assert.equal(resolveHomeMediaFilterAutoScope(null, 'runtime', false), null);
  assert.equal(resolveHomeMediaFilterAutoScope(null, 'tv', false), null);
  assert.equal(resolveHomeMediaFilterAutoScope('movie', 'runtime', true), 'movie');
  assert.equal(resolveHomeMediaFilterAutoScope('tv', 'tv', true), 'tv');
});

test('HomeFilterBar and HomeScreen wire active filter pills, Clear all, checking progress pill, and download confirmations', () => {
  const filterBarSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/HomeFilterBar.js'),
    'utf8',
  );
  assert.match(filterBarSrc, /activeFilterPills = \[\]/);
  assert.match(filterBarSrc, /onClearAllFilters/);
  assert.match(filterBarSrc, /checkingLabel = null/);
  assert.match(filterBarSrc, /Clear all/);
  assert.match(filterBarSrc, /styles\.checkingPill/);

  const homeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/HomeScreen.js'),
    'utf8',
  );
  assert.match(homeSrc, /Checking availability…/);
  assert.match(homeSrc, /activeFilterPills=\{activeFilterPills\}/);
  assert.match(homeSrc, /onClearAllFilters=\{resetAllHomeFilters\}/);
  assert.match(homeSrc, /trovaAlert\(\s*'Delete Season Pack\?'/);
  assert.match(homeSrc, /trovaAlert\(\s*`\$\{actionTitle\}\?`/);
});

test('SettingsView exposes Default Streaming Region selector and collapsible Diagnostics section', () => {
  const settingsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SettingsView.js'),
    'utf8',
  );
  assert.match(settingsSrc, /loadWhereToWatchPrefs/);
  assert.match(settingsSrc, /saveWhereToWatchPrefs/);
  assert.match(settingsSrc, /Default Streaming Region/);
  assert.match(settingsSrc, /diagnosticsExpanded/);
  assert.match(settingsSrc, /Diagnostics/);
  assert.match(settingsSrc, /Test alerts & toasts/);
  assert.match(settingsSrc, /API Rate Limits/);
});

test('no component uses invalid Android accessibilityRole="region" (Exact Release Year / Home filter crash regression)', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        if (/accessibilityRole\s*=\s*["']region["']/.test(content)) {
          offenders.push(path.relative(process.cwd(), full));
        }
      }
    }
  };
  walk(srcRoot);
  assert.deepEqual(offenders, []);
});

test('matchesHomeYearFilter uses release year rather than award ceremony year on Honors titles', () => {
  const film2025Won2026 = {
    mediaType: 'movie',
    title: 'Festival Winner',
    year: '2025',
    releaseDate: '2025-10-14',
    awardYear: 2026,
  };
  const awardYearOnly = {
    mediaType: 'movie',
    title: 'Legacy Entry',
    awardYear: 2024,
  };

  assert.equal(matchesHomeYearFilter(film2025Won2026, '2025', '2025'), true);
  assert.equal(matchesHomeYearFilter(film2025Won2026, '2026', '2026'), false);
  assert.equal(matchesHomeYearFilter(awardYearOnly, '2024', '2024'), true);
});

test('filter controls & sheets guard Android RNGH Modal, Rating MAX, Seasons BETWEEN, NaN parsing, and PanResponder refs', () => {
  const franchiseSheetSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/FranchiseFilterSheet.js'),
    'utf8',
  );
  assert.match(franchiseSheetSrc, /GestureHandlerRootView/);

  const ratingSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/RatingFilterControl.js'),
    'utf8',
  );
  assert.match(ratingSrc, /highNum < 10 \? highNum : 8\.5/);

  const seasonsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SeasonsFilterControl.js'),
    'utf8',
  );
  assert.match(seasonsSrc, /prev === 'BETWEEN' \? prev : getSeasonsSubMode/);

  const yearSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/YearFilterControl.js'),
    'utf8',
  );
  assert.match(yearSrc, /Number\.isFinite\(parsed\)/);

  const runtimeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/RuntimeFilterControl.js'),
    'utf8',
  );
  assert.match(runtimeSrc, /Number\.isFinite\(parsed\)/);

  const sheetSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/StackBottomSheet.js'),
    'utf8',
  );
  assert.match(sheetSrc, /indexRef\.current/);
  assert.match(sheetSrc, /dismissWithAnimationRef\.current/);

  const deckSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/CinematicCardDeck.js'),
    'utf8',
  );
  assert.match(deckSrc, /item\.mediaType \|\| 'm'/);
});
