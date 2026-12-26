import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTriStateSelection } from '../src/lib/homeFilters.js';
import { GENRE_STATE } from '../src/lib/genreTriState.js';
import {
  filterCollectionRows,
  rowMatchesSize,
  rowMatchesDecade,
  rowMatchesGenres,
  rowMatchesRating,
  rowMatchesYearRange,
  rowMatchesFranchiseTypes,
  rowMatchesRegions,
  getEarliestRowYear,
  validateCustomDecadeRange,
  resolveCustomDecadeRange,
  countActiveFindBadge,
  findRowIndexForLetter,
  getLibraryCollectionIds,
  prepareFranchiseIndex,
  sortCollectionRows,
  groupFranchiseRows,
  getFranchiseTypeCounts,
  getRegionCounts,
  getAvailableFranchiseGenres,
  resolveFranchiseType,
  resolveFranchiseRegion,
} from '../src/lib/collectionFilters.js';

const sampleRows = [
  {
    id: 1,
    title: 'Star Wars Collection',
    firstMovieRatingValue: 8.2,
    avgRatingValue: 7.9,
    genreIds: [28, 12, 878],
    franchiseType: 'franchise',
    region: 'North America',
    popularityScore: 950,
    items: [
      { mediaType: 'movie', tmdbId: 11, title: 'Star Wars', year: '1977' },
      { mediaType: 'movie', tmdbId: 1891, title: 'The Empire Strikes Back', year: '1980' },
    ],
  },
  {
    id: 2,
    title: 'Alien Collection',
    firstMovieRatingValue: 7.5,
    avgRatingValue: 7.1,
    genreIds: [27, 878],
    franchiseType: 'series',
    region: 'North America',
    popularityScore: 600,
    items: [
      { mediaType: 'movie', tmdbId: 348, title: 'Alien', year: '1979' },
      { mediaType: 'movie', tmdbId: 679, title: 'Aliens', year: '1986' },
      { mediaType: 'movie', tmdbId: 8077, title: 'Alien 3', year: '1992' },
      { mediaType: 'movie', tmdbId: 395, title: 'Alien Resurrection', year: '1997' },
    ],
  },
  {
    id: 3,
    title: 'Millennium Trilogy',
    firstMovieRatingValue: 7.8,
    avgRatingValue: 7.6,
    genreIds: [80, 53, 9648],
    originalLanguages: ['sv'],
    yearStart: 2009,
    yearEnd: 2009,
    popularityScore: 420,
    items: [
      { mediaType: 'movie', tmdbId: 15472, title: 'The Girl with the Dragon Tattoo', year: '2009' },
      { mediaType: 'movie', tmdbId: 24253, title: 'The Girl Who Played with Fire', year: '2009' },
      { mediaType: 'movie', tmdbId: 33613, title: 'The Girl Who Kicked the Hornets Nest', year: '2009' },
    ],
  },
  {
    id: 4,
    title: 'Three Colours Anthology',
    firstMovieRatingValue: 8.1,
    avgRatingValue: 8.0,
    genreIds: [18],
    originalLanguages: ['fr'],
    popularityScore: 310,
    items: [
      { mediaType: 'movie', tmdbId: 108, title: 'Three Colours: Blue', year: '1993' },
      { mediaType: 'movie', tmdbId: 109, title: 'Three Colours: White', year: '1994' },
      { mediaType: 'movie', tmdbId: 110, title: 'Three Colours: Red', year: '1994' },
    ],
  },
  {
    id: 5,
    title: 'Dune',
    firstMovieRatingValue: 8.0,
    avgRatingValue: 8.2,
    genreIds: [],
    items: [
      { mediaType: 'movie', tmdbId: 438631, title: 'Dune', year: '2021' },
      { mediaType: 'movie', tmdbId: 693134, title: 'Dune: Part Two', year: '2024' },
    ],
  },
];

// ── Existing backward-compatibility tests ────────────────────────────────────

test('size buckets match franchise movie counts', () => {
  assert.equal(rowMatchesSize(sampleRows[0], ['short']), true);
  assert.equal(rowMatchesSize(sampleRows[1], ['short']), false);
  assert.equal(rowMatchesSize(sampleRows[1], ['medium']), true);
});

test('new film-count size buckets match 2, 3, 4-6, 7+', () => {
  assert.equal(rowMatchesSize(sampleRows[0], ['2']), true);
  assert.equal(rowMatchesSize(sampleRows[2], ['3']), true);
  assert.equal(rowMatchesSize(sampleRows[1], ['4-6']), true);
  assert.equal(rowMatchesSize(sampleRows[1], ['7+']), false);
});

test('earliest row year uses minimum release year', () => {
  assert.equal(getEarliestRowYear(sampleRows[0]), 1977);
  assert.equal(getEarliestRowYear(sampleRows[1]), 1979);
});

test('decade filter matches earliest movie year in franchise', () => {
  assert.equal(rowMatchesDecade(sampleRows[0], ['1970s']), true);
  assert.equal(rowMatchesDecade(sampleRows[0], ['2010s']), false);
  assert.equal(rowMatchesDecade(sampleRows[0], [], { min: 1975, max: 1985 }), true);
});

test('decade filter ignores later sequel years', () => {
  assert.equal(rowMatchesDecade(sampleRows[1], ['1990s']), false);
});

test('custom decade range defaults missing bounds', () => {
  const curYear = new Date().getFullYear();
  assert.deepEqual(resolveCustomDecadeRange({ min: 2012, max: null }), {
    min: 2012,
    max: curYear,
  });
  assert.deepEqual(resolveCustomDecadeRange({ min: null, max: 2013 }), {
    min: 1800,
    max: 2013,
  });
});

test('invalid custom decade range is blocked from filtering', () => {
  assert.match(validateCustomDecadeRange({ min: 19, max: null }), /From Year/);
  assert.equal(resolveCustomDecadeRange({ min: 19, max: null }), null);
  assert.equal(rowMatchesDecade(sampleRows[0], [], { min: 19, max: 2010 }), true);
});

test('filters combine with AND across dimensions', () => {
  const filtered = filterCollectionRows(sampleRows, {
    searchQuery: 'alien',
    sizeFilters: ['medium'],
    decadeFilters: ['1970s'],
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 2);
});

test('badge count includes search and active filters', () => {
  assert.equal(
    countActiveFindBadge({
      searchQuery: 'star',
      sizeFilters: ['short'],
      decadeFilters: ['1970s', '1980s'],
    }),
    4,
  );
});

test('letter jump uses collection title', () => {
  const sorted = [...sampleRows.slice(0, 2)].sort((a, b) => a.title.localeCompare(b.title));
  assert.equal(findRowIndexForLetter(sorted, 'S'), 1);
  assert.equal(findRowIndexForLetter(sorted, 'A'), 0);
});

test('library collection ids derive from saved watchlist keys', () => {
  const savedKeys = new Set(['movie:11']);
  const ids = getLibraryCollectionIds(sampleRows, savedKeys);
  assert.deepEqual([...ids], [1]);
});

// ── New Franchises taxonomy, Discover-parity filters, grouping & indexing ────

test('fallback franchise type and region classification handles missing schema fields', () => {
  assert.equal(resolveFranchiseType(sampleRows[0]), 'franchise');
  assert.equal(resolveFranchiseType(sampleRows[3]), 'anthology');
  assert.equal(resolveFranchiseType(sampleRows[4]), 'saga');
  assert.equal(
    resolveFranchiseType({ id: 99, title: 'Unknown Pair', items: [{}, {}] }),
    'duology',
  );
  assert.equal(
    resolveFranchiseType({ id: 100, title: 'Unknown Three', items: [{}, {}, {}] }),
    'trilogy',
  );

  // Nordic fallback via Swedish language / Millennium title
  assert.equal(resolveFranchiseRegion(sampleRows[2]), 'Nordic');
  assert.equal(resolveFranchiseRegion(sampleRows[3]), 'Western Europe');
  assert.equal(
    resolveFranchiseRegion({ id: 101, title: 'Olsenbanden', originalLanguages: ['da'], items: [] }),
    'Nordic',
  );
});

test('Discover-parity tri-state genre filtering includes, excludes, and gracefully handles empty genreIds', () => {
  // Include Sci-Fi (878), exclude Horror (27) -> keeps Star Wars, drops Alien & empty-genre Dune
  assert.equal(rowMatchesGenres(sampleRows[0], [878], [27]), true);
  assert.equal(rowMatchesGenres(sampleRows[1], [878], [27]), false);
  assert.equal(rowMatchesGenres(sampleRows[4], [878], []), false);

  // Exclude-only gracefully preserves rows with empty genreIds
  assert.equal(rowMatchesGenres(sampleRows[4], [], [27]), true);
});

test('Discover-parity rating and year range filters work across franchise spans', () => {
  assert.equal(rowMatchesRating(sampleRows[0], '7.5', '10.0'), true);
  assert.equal(rowMatchesRating(sampleRows[1], '7.5', '10.0'), false);
  assert.equal(rowMatchesRating(sampleRows[4], '8.0', '8.5'), true);

  // Year range overlap: Alien (1979–1997) overlaps 1985–1990
  assert.equal(rowMatchesYearRange(sampleRows[1], '1985', '1990'), true);
  assert.equal(rowMatchesYearRange(sampleRows[1], '2010', '2024'), false);
  assert.equal(rowMatchesYearRange(sampleRows[4], '2020', ''), true);
});

test('franchise type and region filters isolate Nordic & specific types', () => {
  const indexed = prepareFranchiseIndex(sampleRows);

  const nordic = filterCollectionRows(indexed, { regions: ['Nordic'] });
  assert.deepEqual(
    nordic.map((r) => r.id),
    [3],
  );

  const anthologies = filterCollectionRows(indexed, { franchiseTypes: ['anthology'] });
  assert.deepEqual(
    anthologies.map((r) => r.id),
    [4],
  );

  assert.equal(rowMatchesFranchiseTypes(indexed[0], ['franchise']), true);
  assert.equal(rowMatchesRegions(indexed[2], ['Nordic']), true);
});

test('pre-indexed search matches normalized movie titles and franchise names', () => {
  const indexed = prepareFranchiseIndex(sampleRows);
  const byMovie = filterCollectionRows(indexed, { searchQuery: 'dragon tattoo' });
  assert.deepEqual(
    byMovie.map((r) => r.id),
    [3],
  );
});

test('newest sort orders franchises by latest movie release year', () => {
  const indexed = prepareFranchiseIndex(sampleRows);
  const newest = sortCollectionRows(indexed, 'newest');
  assert.equal(newest[0].id, 5); // Dune (2024)
  assert.equal(newest[1].id, 3); // Millennium (2009)
});

test('groupFranchiseRows groups cleanly by type, region (with Nordic), and A-Z', () => {
  const indexed = prepareFranchiseIndex(sampleRows);

  const byType = groupFranchiseRows(indexed, 'type');
  assert.ok(byType.some((s) => s.key === 'type-franchise' && s.subtitle.length > 0));
  assert.ok(byType.some((s) => s.key === 'type-anthology'));

  const byRegion = groupFranchiseRows(indexed, 'region');
  assert.equal(byRegion[0].key, 'region-Nordic');
  assert.equal(byRegion[0].count, 1);

  const byAz = groupFranchiseRows(indexed, 'az');
  assert.deepEqual(
    byAz.map((s) => s.title),
    ['A', 'D', 'M', 'S', 'T'],
  );
});

test('facet count helpers report accurate type, region, and genre counts', () => {
  const indexed = prepareFranchiseIndex(sampleRows);
  const typeCounts = getFranchiseTypeCounts(indexed);
  assert.equal(typeCounts.franchise, 1);
  assert.equal(typeCounts.anthology, 1);

  const regionCounts = getRegionCounts(indexed);
  assert.equal(regionCounts.Nordic, 1);
  assert.equal(regionCounts['North America'], 3);

  const genres = getAvailableFranchiseGenres(indexed);
  const scifi = genres.find((g) => g.id === 878);
  assert.equal(scifi.count, 2);
});

test('countActiveFindBadge counts all Discover-parity franchise filters', () => {
  assert.equal(
    countActiveFindBadge({
      includeGenreIds: [28],
      excludeGenreIds: [27],
      minRating: '7.5',
      maxRating: '10.0',
      fromYear: '2000',
      franchiseTypes: ['saga', 'trilogy'],
      regions: ['Nordic'],
      sizeFilters: ['4-6'],
    }),
    8,
  );
});

// ── Tri-state include & exclude across all franchise filter dimensions ───────

test('franchise type filter supports include, exclude, and combined include+exclude', () => {
  const indexed = prepareFranchiseIndex(sampleRows);

  // Exclude-only: drop franchise & anthology -> keeps Alien (series), Millennium (trilogy), Dune (saga)
  const noFranchiseOrAnthology = filterCollectionRows(indexed, {
    excludeFranchiseTypes: ['franchise', 'anthology'],
  });
  assert.deepEqual(
    noFranchiseOrAnthology.map((r) => r.id),
    [2, 3, 5],
  );

  // Combined include + exclude: include [franchise, saga], exclude [franchise] -> sagas (Millennium id=3, Dune id=5)
  const combined = filterCollectionRows(indexed, {
    franchiseTypes: ['franchise', 'saga'],
    excludeFranchiseTypes: ['franchise'],
  });
  assert.deepEqual(
    combined.map((r) => r.id),
    [3, 5],
  );

  assert.equal(rowMatchesFranchiseTypes(indexed[0], [], ['franchise']), false);
  assert.equal(rowMatchesFranchiseTypes(indexed[3], [], ['franchise']), true);
  assert.equal(rowMatchesFranchiseTypes(indexed[4], ['saga', 'trilogy'], ['trilogy']), true);
});

test('region filter supports include, exclude, and combined include+exclude', () => {
  const indexed = prepareFranchiseIndex(sampleRows);

  // Exclude North America -> keeps Millennium (Nordic) and Three Colours (Western Europe)
  const nonNorthAmerica = filterCollectionRows(indexed, {
    excludeRegions: ['North America'],
  });
  assert.deepEqual(
    nonNorthAmerica.map((r) => r.id),
    [3, 4],
  );

  // Include Nordic & Western Europe, exclude Western Europe -> only Millennium (Nordic)
  const combined = filterCollectionRows(indexed, {
    regions: ['Nordic', 'Western Europe'],
    excludeRegions: ['Western Europe'],
  });
  assert.deepEqual(
    combined.map((r) => r.id),
    [3],
  );

  assert.equal(rowMatchesRegions(indexed[0], [], ['North America']), false);
  assert.equal(rowMatchesRegions(indexed[2], [], ['North America']), true);
  assert.equal(rowMatchesRegions(indexed[2], ['Nordic', 'East Asia'], ['East Asia']), true);
});

test('size filter supports include, exclude, and combined include+exclude', () => {
  const indexed = prepareFranchiseIndex(sampleRows);

  // Exclude 2-film franchises (Star Wars id=1, Dune id=5) -> keeps Alien (4), Millennium (3), Three Colours (3)
  const noDuos = filterCollectionRows(indexed, {
    excludeSizeFilters: ['2'],
  });
  assert.deepEqual(
    noDuos.map((r) => r.id),
    [2, 3, 4],
  );

  // Include short (2-3 films) while excluding exact 2-film bucket -> keeps only 3-film rows (3, 4)
  const threeOnly = filterCollectionRows(indexed, {
    sizeFilters: ['short'],
    excludeSizeFilters: ['2'],
  });
  assert.deepEqual(
    threeOnly.map((r) => r.id),
    [3, 4],
  );

  assert.equal(rowMatchesSize(indexed[1], [], ['4-6']), false);
  assert.equal(rowMatchesSize(indexed[2], [], ['4-6']), true);
});

test('decade filter supports include, exclude, combined include+exclude, and unknown years', () => {
  const indexed = prepareFranchiseIndex(sampleRows);

  // Exclude 1970s (Star Wars 1977, Alien 1979) -> keeps Millennium (2009), Three Colours (1993), Dune (2021)
  const no70s = filterCollectionRows(indexed, {
    excludeDecadeFilters: ['1970s'],
  });
  assert.deepEqual(
    no70s.map((r) => r.id),
    [3, 4, 5],
  );

  // Combined custom range (1970-2010) + exclude 1990s -> keeps Star Wars (1977), Alien (1979), Millennium (2009)
  const rangeMinus90s = filterCollectionRows(indexed, {
    customDecadeRange: { min: 1970, max: 2010 },
    excludeDecadeFilters: ['1990s'],
  });
  assert.deepEqual(
    rangeMinus90s.map((r) => r.id),
    [1, 2, 3],
  );

  // Exclude-only gracefully preserves a row with no release years; include requires a known year
  const undated = { id: 99, title: 'Timeless', items: [{ title: 'Unknown', year: 'N/A' }] };
  assert.equal(rowMatchesDecade(undated, [], null, ['1970s']), true);
  assert.equal(rowMatchesDecade(undated, ['1970s'], null, []), false);
});

test('multi-dimension combined include and exclude filters compose with AND', () => {
  const indexed = prepareFranchiseIndex(sampleRows);
  const filtered = filterCollectionRows(indexed, {
    excludeRegions: ['Nordic'],
    excludeFranchiseTypes: ['anthology'],
    excludeGenreIds: [27],
    excludeSizeFilters: ['4-6'],
    excludeDecadeFilters: ['2020s'],
  });
  // Only Star Wars (id=1) survives all five exclude dimensions
  assert.deepEqual(
    filtered.map((r) => r.id),
    [1],
  );
});

test('countActiveFindBadge counts both include and exclude across all franchise dimensions', () => {
  assert.equal(
    countActiveFindBadge({
      includeGenreIds: [28],
      excludeGenreIds: [27],
      franchiseTypes: ['saga'],
      excludeFranchiseTypes: ['anthology', 'duology'],
      regions: ['Nordic'],
      excludeRegions: ['North America'],
      decadeFilters: ['1990s'],
      excludeDecadeFilters: ['1970s'],
      sizeFilters: ['3'],
      excludeSizeFilters: ['7+'],
    }),
    11,
  );
});

test('applyTriStateSelection toggles neutral -> include -> exclude -> neutral cleanly for franchise facets', () => {
  // Tap from neutral -> include
  const step1 = applyTriStateSelection([], [], 'Nordic', 'tap');
  assert.deepEqual(step1, { include: ['Nordic'], exclude: [], state: GENRE_STATE.INCLUDE });

  // Hold from include -> exclude (removes from include, adds to exclude)
  const step2 = applyTriStateSelection(step1.include, step1.exclude, 'Nordic', 'hold');
  assert.deepEqual(step2, { include: [], exclude: ['Nordic'], state: GENRE_STATE.EXCLUDE });

  // Hold from exclude -> neutral
  const step3 = applyTriStateSelection(step2.include, step2.exclude, 'Nordic', 'hold');
  assert.deepEqual(step3, { include: [], exclude: [], state: GENRE_STATE.NEUTRAL });

  // Tap from exclude -> neutral
  const step4 = applyTriStateSelection([], ['Nordic'], 'Nordic', 'tap');
  assert.deepEqual(step4, { include: [], exclude: [], state: GENRE_STATE.NEUTRAL });
});
