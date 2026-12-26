import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCollectionRowsFromMovies } from '../src/lib/collectionRows.js';

function movie(id, title, voteAverage, collectionId, collectionName) {
  return {
    id,
    title,
    vote_average: voteAverage,
    release_date: '2000-01-01',
    poster_path: `/${id}.jpg`,
    collection: { id: collectionId, name: collectionName, poster_path: `/c${collectionId}.jpg` },
  };
}

const sampleMovies = [
  movie(10, 'Alpha One', 7.0, 1, 'Alpha Collection'),
  movie(11, 'Alpha Two', 6.0, 1, 'Alpha Collection'),
  movie(20, 'Beta One', 8.5, 2, 'Beta Collection'),
  movie(21, 'Beta Two', 8.0, 2, 'Beta Collection'),
  movie(30, 'Lonely', 9.9, 3, 'Solo Collection'),
];

test('collections are grouped and sorted by the first movie rating, highest first', () => {
  const rows = buildCollectionRowsFromMovies(sampleMovies);

  // Solo Collection has a single movie → dropped (needs > 1 entry to be a row).
  assert.deepEqual(
    rows.map((row) => row.title),
    ['Beta Collection', 'Alpha Collection'],
  );
  assert.equal(rows[0].firstMovieRatingValue, 8.5);
  assert.equal(rows[1].firstMovieRatingValue, 7.0);
});

test('each collection row keeps its member movies and a representative first movie', () => {
  const rows = buildCollectionRowsFromMovies(sampleMovies);
  const beta = rows.find((row) => row.id === 2);

  assert.equal(beta.items.length, 2);
  assert.equal(beta.firstMovie.title, 'Beta One');
  assert.deepEqual(
    beta.items.map((item) => item.tmdbId),
    [20, 21],
  );
});

test('duplicate movie ids within a collection are de-duplicated', () => {
  const withDupe = [...sampleMovies, movie(20, 'Beta One (dupe)', 8.5, 2, 'Beta Collection')];
  const rows = buildCollectionRowsFromMovies(withDupe);
  const beta = rows.find((row) => row.id === 2);
  assert.equal(beta.items.length, 2, 'the repeated tmdbId is ignored');
});

test('the limit argument caps the number of returned collection rows', () => {
  const rows = buildCollectionRowsFromMovies(sampleMovies, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'Beta Collection');
});

test('enriched franchise metadata fields are propagated with clean fallbacks', () => {
  const enrichedMovies = [
    {
      id: 101,
      title: 'Millennium 1',
      vote_average: 7.5,
      vote_count: 3000,
      popularity: 30,
      release_date: '2009-02-27',
      poster_path: '/m1.jpg',
      genre_ids: [80, 53],
      original_language: 'sv',
      collection: {
        id: 500,
        name: 'Millennium Collection',
        poster_path: '/mc.jpg',
        franchise_type: 'trilogy',
        region: 'Nordic',
        popularity_score: 1120.5,
        origin_countries: ['SE'],
        avg_runtime: 152,
      },
    },
    {
      id: 102,
      title: 'Millennium 2',
      vote_average: 7.0,
      vote_count: 1800,
      popularity: 20,
      release_date: '2009-09-18',
      poster_path: '/m2.jpg',
      genre_ids: [80, 18],
      original_language: 'sv',
      collection: {
        id: 500,
        name: 'Millennium Collection',
        poster_path: '/mc.jpg',
        franchise_type: 'trilogy',
        region: 'Nordic',
        popularity_score: 1120.5,
        origin_countries: ['SE'],
        avg_runtime: 129,
      },
    },
    {
      id: 103,
      title: 'Millennium 3',
      vote_average: 7.1,
      vote_count: 1500,
      popularity: 18,
      release_date: '2009-11-27',
      poster_path: '/m3.jpg',
      genre_ids: [80, 53],
      original_language: 'sv',
      collection: {
        id: 500,
        name: 'Millennium Collection',
        poster_path: '/mc.jpg',
        franchise_type: 'trilogy',
        region: 'Nordic',
        popularity_score: 1120.5,
        origin_countries: ['SE'],
        avg_runtime: 147,
      },
    },
  ];

  const rows = buildCollectionRowsFromMovies(enrichedMovies);
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.franchiseType, 'trilogy');
  assert.equal(row.region, 'Nordic');
  assert.deepEqual(row.genreIds, [80, 53, 18]);
  assert.deepEqual(row.originalLanguages, ['sv']);
  assert.equal(row.avgRuntime, 152);
  assert.equal(row.popularityScore, 1120.5);
  assert.equal(row.yearStart, 2009);
  assert.equal(row.yearEnd, 2009);
  assert.equal(row.avgRating, '7.2');
  assert.ok(Math.abs(row.avgRatingValue - 7.2) < 0.01);

  // Fallback check on unenriched fixture
  const fallbackRows = buildCollectionRowsFromMovies(sampleMovies);
  assert.equal(fallbackRows[0].franchiseType, 'duology');
  assert.equal(fallbackRows[0].region, 'International');
  assert.deepEqual(fallbackRows[0].genreIds, []);
  assert.deepEqual(fallbackRows[0].originalLanguages, []);
  assert.equal(fallbackRows[0].avgRuntime, null);
  assert.equal(typeof fallbackRows[0].popularityScore, 'number');
  assert.equal(fallbackRows[0].yearStart, 2000);
  assert.equal(fallbackRows[0].yearEnd, 2000);
});
