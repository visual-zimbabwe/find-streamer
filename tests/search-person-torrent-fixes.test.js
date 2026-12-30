import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  formatNowPlayingRailTitle,
  NOW_PLAYING_REGION,
} from '../src/lib/searchRails.js';
import {
  MAX_SEASON_PACK_BYTES,
  calculateMatchScore,
  hasSequelSubtitleMismatch,
  isMultiSeasonOrCompleteSeriesPack,
  isOversizedSeasonPack,
} from '../src/lib/torrentSearchEngine.js';
import {
  DEFAULT_FILMOGRAPHY_SORT,
  TOP_RATED_MIN_VOTES,
  computeFilmographyBayesianRating,
  sortFilmographyCredits,
} from '../src/lib/actorFilmographyModel.js';
import {
  formatAvailabilityProgressLabel,
  prioritizeAvailabilityItems,
} from '../src/lib/whereToWatch.js';

// ─── 1. Search UX ─────────────────────────────────────────────────────────────

test('SearchStack auto-scrolls ScrollView to y=0 when search query or phase changes', () => {
  const stackSrc = fs.readFileSync(
    new URL('../src/navigation/SearchStack.js', import.meta.url),
    'utf8',
  );
  assert.match(stackSrc, /scrollRef\.current\?\.scrollTo\(\{\s*y:\s*0,\s*animated:\s*false\s*\}\)/);
  assert.match(stackSrc, /No results found for '\$\{submittedQuery\}'/);
});

test('SearchPanel renders explicit no-results empty state for 0 matches & symbol-only queries and hides idle rails', () => {
  const panelSrc = fs.readFileSync(
    new URL('../src/components/SearchPanel.js', import.meta.url),
    'utf8',
  );
  assert.match(panelSrc, /isSymbolOnlyQuery/);
  assert.match(panelSrc, /No results found for '\$\{trimmedValue\}'/);
  assert.match(panelSrc, /const showIdleRails = !hideHistory && !showNoMatches/);
  assert.match(panelSrc, /loadWhereToWatchPrefs/);
  assert.match(panelSrc, /subscribeWhereToWatchPrefs/);
  assert.match(panelSrc, /formatNowPlayingRailTitle\(userRegion\.code, userRegion\.label\)/);
});

test('formatNowPlayingRailTitle localizes theatrical rail header to user region', () => {
  assert.equal(formatNowPlayingRailTitle('US', 'United States'), 'Now playing in US theaters');
  assert.equal(formatNowPlayingRailTitle(NOW_PLAYING_REGION), 'Now playing in US theaters');
  assert.equal(formatNowPlayingRailTitle('GB', 'United Kingdom'), 'Now playing in UK theaters');
  assert.equal(formatNowPlayingRailTitle('CA', 'Canada'), 'Now playing in theaters · Canada');
  assert.equal(formatNowPlayingRailTitle('DE', ''), 'Now playing in DE theaters');
  assert.equal(formatNowPlayingRailTitle('fr', 'France'), 'Now playing in theaters · France');
});

// ─── 2. Play Now / Torrent Matching ───────────────────────────────────────────

test('hasSequelSubtitleMismatch and calculateMatchScore reject sequel subtitle mismatches', () => {
  // Mistagged sequel with original year (real device finding: The Matrix Reloaded under The Matrix 1999)
  assert.equal(
    hasSequelSubtitleMismatch('The Matrix Reloaded (1999) 1080p BrRip x264 YIFY', 'The Matrix'),
    true,
  );
  assert.equal(
    calculateMatchScore('The Matrix Reloaded (1999) 1080p BrRip x264 YIFY', 'The Matrix', {
      year: 1999,
      isMovie: true,
    }),
    0,
  );

  // Other sequel/subtitle variants
  assert.equal(
    calculateMatchScore('The Matrix Revolutions 1999 1080p BluRay', 'The Matrix', {
      year: 1999,
      isMovie: true,
    }),
    0,
  );
  assert.equal(
    calculateMatchScore('The Matrix 2 (1999) 1080p BluRay', 'The Matrix', {
      year: 1999,
      isMovie: true,
    }),
    0,
  );
  assert.equal(
    calculateMatchScore('John Wick Chapter 2 (2014) 1080p BluRay', 'John Wick', {
      year: 2014,
      isMovie: true,
    }),
    0,
  );
  assert.equal(
    calculateMatchScore('Dune Part Two (2021) 1080p WEB-DL', 'Dune', {
      year: 2021,
      isMovie: true,
    }),
    0,
  );

  // Valid releases must still pass with strong scores
  assert.ok(
    calculateMatchScore('The Matrix (1999) 1080p BluRay x264 YIFY', 'The Matrix', {
      year: 1999,
      isMovie: true,
    }) >= 150,
  );
  assert.ok(
    calculateMatchScore('The Matrix Extended Edition (1999) 1080p BluRay', 'The Matrix', {
      year: 1999,
      isMovie: true,
    }) > 0,
  );
  assert.ok(
    calculateMatchScore('[YTS.MX] The Matrix 1999 Remastered 4K UHD BluRay', 'The Matrix', {
      year: 1999,
      isMovie: true,
    }) > 0,
  );
  assert.ok(
    calculateMatchScore('2001 A Space Odyssey (1968) 1080p BluRay', '2001: A Space Odyssey', {
      year: 1968,
      isMovie: true,
    }) > 0,
  );
  assert.ok(
    calculateMatchScore('Blade Runner 2049 (2017) 1080p BluRay', 'Blade Runner 2049', {
      year: 2017,
      isMovie: true,
    }) > 0,
  );
  assert.equal(
    hasSequelSubtitleMismatch('Parasite / Gisaengchung (2019) 1080p BluRay', 'Parasite'),
    false,
  );
});

test('isMultiSeasonOrCompleteSeriesPack and calculateMatchScore reject multi-season and complete-series packs', () => {
  assert.equal(
    isMultiSeasonOrCompleteSeriesPack('Breaking Bad Complete Series 1080p BluRay', 1),
    true,
  );
  assert.equal(
    isMultiSeasonOrCompleteSeriesPack('Breaking Bad S01-S05 Complete 1080p BluRay', 1),
    true,
  );
  assert.equal(
    isMultiSeasonOrCompleteSeriesPack('Breaking Bad Seasons 1-5 1080p x265', 1),
    true,
  );
  assert.equal(
    isMultiSeasonOrCompleteSeriesPack('Breaking Bad S01 S02 Complete 720p', 1),
    true,
  );
  assert.equal(
    isMultiSeasonOrCompleteSeriesPack('Breaking Bad S02 Complete 1080p', 1),
    true,
  );

  // Single-season packs for the requested season must pass
  assert.equal(
    isMultiSeasonOrCompleteSeriesPack('Breaking Bad S01 Complete 1080p BluRay x265', 1),
    false,
  );
  assert.equal(
    isMultiSeasonOrCompleteSeriesPack('Breaking Bad Season 1 1080p WEB-DL', 1),
    false,
  );

  // calculateMatchScore for single-season search rejects complete-series packs
  assert.equal(
    calculateMatchScore('Breaking Bad S01-S05 Complete Series 1080p BluRay', 'Breaking Bad', {
      season: 1,
    }),
    0,
  );
  assert.ok(
    calculateMatchScore('Breaking Bad S01 Complete 1080p BluRay', 'Breaking Bad', {
      season: 1,
    }) > 0,
  );
});

test('isOversizedSeasonPack enforces the 75 GiB storage cap', () => {
  const GiB = 1024 ** 3;
  assert.equal(MAX_SEASON_PACK_BYTES, 75 * GiB);
  assert.equal(isOversizedSeasonPack(140.06 * GiB), true);
  assert.equal(isOversizedSeasonPack(75.1 * GiB), true);
  assert.equal(isOversizedSeasonPack(75 * GiB), false);
  assert.equal(isOversizedSeasonPack(12.5 * GiB), false);
  assert.equal(isOversizedSeasonPack(0), false);
});

// ─── 3. Person Detail ─────────────────────────────────────────────────────────

test('Person Detail defaults filmography sort to POPULAR and guards top safe area', () => {
  assert.equal(DEFAULT_FILMOGRAPHY_SORT, 'popular');

  const screenSrc = fs.readFileSync(
    new URL('../src/components/FilmographyScreen.js', import.meta.url),
    'utf8',
  );
  assert.match(screenSrc, /useState\(DEFAULT_FILMOGRAPHY_SORT\)/);
  assert.match(screenSrc, /topSafeAreaScrim/);
  assert.match(screenSrc, /height:\s*\(insets\.top \|\| 0\)/);
});

test('TOP RATED filmography sort prevents 1-vote shorts from outranking major films', () => {
  assert.ok(TOP_RATED_MIN_VOTES >= 50);

  const credits = [
    { id: 'movie:1', title: 'Boobie', ratingValue: 10.0, voteCount: 1, rawYear: 2010 },
    { id: 'movie:2', title: "Disney's Safety Hits Vol. 1", ratingValue: 10.0, voteCount: 1, rawYear: 1995 },
    { id: 'movie:3', title: 'The Lord of the Rings: The Return of the King', ratingValue: 8.5, voteCount: 24000, rawYear: 2003 },
    { id: 'movie:4', title: 'Eternal Sunshine of the Spotless Mind', ratingValue: 8.1, voteCount: 14500, rawYear: 2004 },
    { id: 'movie:5', title: 'Green Street Hooligans', ratingValue: 7.3, voteCount: 2600, rawYear: 2005 },
  ];

  const sorted = sortFilmographyCredits(credits, 'rating');
  assert.equal(sorted[0].title, 'The Lord of the Rings: The Return of the King');
  assert.equal(sorted[1].title, 'Eternal Sunshine of the Spotless Mind');
  assert.equal(sorted[2].title, 'Green Street Hooligans');
  // 1-vote shorts rank below all >= 50-vote films
  assert.ok(sorted.findIndex((c) => c.title === 'Boobie') >= 3);
  assert.ok(
    computeFilmographyBayesianRating(credits[2]) > computeFilmographyBayesianRating(credits[0]),
  );

  // Newcomer with only < 50 vote titles still sorts cleanly by Bayesian score
  const newcomer = [
    { id: 'movie:10', title: 'Short A', ratingValue: 6.0, voteCount: 10, rawYear: 2022 },
    { id: 'movie:11', title: 'Short B', ratingValue: 8.5, voteCount: 15, rawYear: 2023 },
  ];
  const sortedNewcomer = sortFilmographyCredits(newcomer, 'rating');
  assert.equal(sortedNewcomer[0].title, 'Short B');
});

// ─── 4. Availability Enrichment UX ────────────────────────────────────────────

test('prioritizeAvailabilityItems moves visible/priority Home rail titles to the front of the queue', () => {
  const items = [
    { mediaType: 'movie', tmdbId: 1, title: 'Award Film' },
    { mediaType: 'movie', tmdbId: 2, title: 'Maybe Later' },
    { mediaType: 'tv', tmdbId: 3, title: 'Watch Next Show' },
    { mediaType: 'movie', tmdbId: 4, title: 'Watch Next Movie' },
  ];

  const prioritized = prioritizeAvailabilityItems(items, ['movie:4', 'tv:3', 'movie:2']);
  assert.deepEqual(
    prioritized.map((i) => i.tmdbId),
    [4, 3, 2, 1],
  );

  // No priority keys preserves original order
  assert.deepEqual(
    prioritizeAvailabilityItems(items, null).map((i) => i.tmdbId),
    [1, 2, 3, 4],
  );
});

test('formatAvailabilityProgressLabel formats live progress counter and HomeScreen wires it', () => {
  assert.equal(formatAvailabilityProgressLabel({ checked: 12, total: 50 }), 'Checking 12/50…');
  assert.equal(formatAvailabilityProgressLabel({ checked: 0, total: 50 }), 'Checking 0/50…');
  assert.equal(formatAvailabilityProgressLabel({ checked: 60, total: 50 }), 'Checking 50/50…');
  assert.equal(formatAvailabilityProgressLabel(null), 'Checking availability…');
  assert.equal(formatAvailabilityProgressLabel({ checked: 0, total: 0 }), 'Checking availability…');

  const hookSrc = fs.readFileSync(
    new URL('../src/hooks/useWhereToWatchFilter.js', import.meta.url),
    'utf8',
  );
  assert.match(hookSrc, /prioritizeAvailabilityItems/);
  assert.match(hookSrc, /priorityKeys/);

  const homeSrc = fs.readFileSync(
    new URL('../src/components/HomeScreen.js', import.meta.url),
    'utf8',
  );
  assert.match(homeSrc, /trackProgress:\s*true/);
  assert.match(homeSrc, /formatAvailabilityProgressLabel\(whereProgress\)/);
  assert.match(homeSrc, /priorityKeys:\s*priorityAvailabilityKeys/);
});
