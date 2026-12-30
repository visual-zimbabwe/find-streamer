const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const {
  buildWatchlistItemFromCsvMatch,
  parseCsvRows,
  parseMediaCsv,
  pickBestTmdbMatch,
} = require(path.join(__dirname, '..', 'src', 'lib', 'csvImport.js'));

test('parseCsvRows handles quoted commas, escaped quotes, BOM, and CRLF', () => {
  const csv =
    '\uFEFFTitle,Year,Notes\r\n' +
    '"The Good, the Bad and the Ugly",1966,"Classic ""spaghetti"" western"\r\n' +
    '"Line 1\nLine 2",2020,"Simple"\r\n';

  const rows = parseCsvRows(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ['Title', 'Year', 'Notes']);
  assert.deepEqual(rows[1], [
    'The Good, the Bad and the Ugly',
    '1966',
    'Classic "spaghetti" western',
  ]);
  assert.deepEqual(rows[2], ['Line 1\nLine 2', '2020', 'Simple']);
});

test('parseMediaCsv parses Letterboxd watchlist.csv and watched.csv', () => {
  const watchlistCsv = [
    'Date,Name,Year,Letterboxd URI',
    '2025-01-12,"Everything Everywhere All at Once",2022,https://boxd.it/kt60',
    '2025-01-15,"The Good, the Bad and the Ugly",1966,https://boxd.it/2b32',
  ].join('\n');

  const watchlistParsed = parseMediaCsv(watchlistCsv, { fileName: 'watchlist.csv' });
  assert.equal(watchlistParsed.format, 'letterboxd');
  assert.equal(watchlistParsed.items.length, 2);
  assert.deepEqual(watchlistParsed.items[0], {
    title: 'Everything Everywhere All at Once',
    year: '2022',
    imdbId: null,
    mediaType: 'movie',
    status: 'saved',
  });
  assert.equal(watchlistParsed.items[1].title, 'The Good, the Bad and the Ugly');

  const watchedParsed = parseMediaCsv(watchlistCsv, { fileName: 'watched.csv' });
  assert.equal(watchedParsed.format, 'letterboxd');
  assert.equal(watchedParsed.items[0].status, 'watched');

  const diaryCsv = [
    'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date',
    '2025-02-01,Past Lives,2023,https://boxd.it/o6xA,4.5,,theater,2025-01-30',
  ].join('\n');
  const diaryParsed = parseMediaCsv(diaryCsv);
  assert.equal(diaryParsed.format, 'letterboxd');
  assert.equal(diaryParsed.items[0].status, 'watched');
});

test('parseMediaCsv parses Letterboxd list export with preamble rows', () => {
  const listCsv = [
    'Letterboxd list export v7',
    'Date,Name,Tags,URL,Description',
    '2025-01-01,Favorites,,https://boxd.it/list,My list',
    '',
    'Position,Name,Year,URL,Description',
    '1,Heat,1995,https://boxd.it/2a9c,"Masterpiece"',
  ].join('\n');

  const parsed = parseMediaCsv(listCsv);
  assert.equal(parsed.format, 'letterboxd');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].title, 'Heat');
  assert.equal(parsed.items[0].year, '1995');
});

test('parseMediaCsv parses IMDb export CSV with movie/tv types and ratings', () => {
  const imdbCsv = [
    'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors',
    'tt0133093,9,2024-05-01,The Matrix,The Matrix,https://www.imdb.com/title/tt0133093/,Movie,8.7,136,1999,"Action, Sci-Fi",2000000,1999-03-31,"Lana Wachowski, Lilly Wachowski"',
    'tt0903747,,,Breaking Bad,Breaking Bad,https://www.imdb.com/title/tt0903747/,TV Series,9.5,49,2008,"Crime, Drama",2100000,2008-01-20,',
    'tt7366338,10,2024-06-02,Chernobyl,Chernobyl,https://www.imdb.com/title/tt7366338/,TV Mini Series,9.3,330,2019,"Drama, History",850000,2019-05-06,',
    'tt0119004,,,Donnie Brasco,Donnie Brasco,https://www.imdb.com/title/tt0119004/,TV Movie,7.7,127,1997,"Crime, Drama",330000,1997-02-28,',
  ].join('\n');

  const parsed = parseMediaCsv(imdbCsv);
  assert.equal(parsed.format, 'imdb');
  assert.equal(parsed.items.length, 4);

  assert.deepEqual(parsed.items[0], {
    title: 'The Matrix',
    year: '1999',
    imdbId: 'tt0133093',
    mediaType: 'movie',
    status: 'watched',
  });
  assert.deepEqual(parsed.items[1], {
    title: 'Breaking Bad',
    year: '2008',
    imdbId: 'tt0903747',
    mediaType: 'tv',
    status: 'saved',
  });
  assert.equal(parsed.items[2].mediaType, 'tv');
  assert.equal(parsed.items[2].status, 'watched');
  assert.equal(parsed.items[3].mediaType, 'movie');
});

test('parseMediaCsv handles generic CSV and malformed/empty rows safely', () => {
  assert.deepEqual(parseMediaCsv(''), { format: 'generic', items: [] });
  assert.deepEqual(parseMediaCsv(null), { format: 'generic', items: [] });

  const genericCsv = [
    'Title,Year,Type,Status,IMDb ID',
    ',2020,movie,saved,',
    '"Oppenheimer, ""Part 1""",2023,movie,watched,tt15398776',
    'Severance,2022,tv,watching,tt11280740',
    'TruncatedRowOnly',
  ].join('\n');

  const parsed = parseMediaCsv(genericCsv);
  assert.equal(parsed.format, 'generic');
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.items[0].title, 'Oppenheimer, "Part 1"');
  assert.equal(parsed.items[0].status, 'watched');
  assert.equal(parsed.items[0].imdbId, 'tt15398776');
  assert.equal(parsed.items[1].mediaType, 'tv');
  assert.equal(parsed.items[1].status, 'watching');
  assert.equal(parsed.items[2].title, 'TruncatedRowOnly');
  assert.equal(parsed.items[2].year, null);
  assert.equal(parsed.items[2].status, 'saved');
});

test('pickBestTmdbMatch and buildWatchlistItemFromCsvMatch prefer exact type and year', () => {
  const csvItem = {
    title: 'Dune',
    year: '2021',
    imdbId: 'tt1160419',
    mediaType: 'movie',
    status: 'watched',
  };
  const candidates = [
    { resultType: 'person', tmdbId: 999, title: 'Dune Person' },
    { resultType: 'media', mediaType: 'tv', tmdbId: 100, title: 'Dune', year: '2000' },
    { resultType: 'media', mediaType: 'movie', tmdbId: 841, title: 'Dune', year: '1984' },
    { resultType: 'media', mediaType: 'movie', tmdbId: 438631, title: 'Dune', year: '2021' },
  ];

  const match = pickBestTmdbMatch(csvItem, candidates);
  assert.equal(match.tmdbId, 438631);

  const built = buildWatchlistItemFromCsvMatch(csvItem, match, 'imdb');
  assert.equal(built.tmdbId, 438631);
  assert.equal(built.status, 'watched');
  assert.equal(built.watchlistCategoryId, 'watched');
  assert.deepEqual(built.collectionIds, ['watched']);
  assert.equal(built.imdbId, 'tt1160419');
  assert.equal(built.source, 'IMDb CSV');
});
