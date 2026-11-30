import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyTriStateSelection,
  countActiveHomeFilters,
  formatHomeGenreSummary,
  formatHomeRuntimeSummary,
  formatTriStateSummary,
  getAvailableHomeGenres,
  isRuntimeFilterActive,
  matchesHomeGenreFilter,
  matchesHomeLanguageFilter,
  matchesHomeRuntimeFilter,
  resolveGenreLabel,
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
