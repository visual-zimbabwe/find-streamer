import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  INITIAL_SEARCH_SESSION,
  SEARCH_PHASE,
  searchSessionReducer,
} from '../src/lib/searchSession.js';
import {
  collidingTitleNames,
  isSearchableQuery,
  yearBadgeFor,
} from '../src/lib/searchRanker.js';

test("a new submit removes the previous query's results before its request returns", () => {
  const previous = {
    phase: SEARCH_PHASE.RESULTS,
    submittedQuery: 'Alien',
    results: [{ title: 'Alien' }],
    error: null,
  };

  const next = searchSessionReducer(previous, { type: 'SUBMIT', query: 'Arrival' });

  assert.equal(next.phase, SEARCH_PHASE.LOADING);
  assert.equal(next.submittedQuery, 'Arrival');
  assert.deepEqual(next.results, []);
});

test('an empty or failed request cannot leave earlier result cards visible', () => {
  const loading = searchSessionReducer(INITIAL_SEARCH_SESSION, {
    type: 'SUBMIT',
    query: 'oppenhiemer',
  });
  const empty = searchSessionReducer(loading, { type: 'EMPTY' });
  assert.equal(empty.phase, SEARCH_PHASE.EMPTY);
  assert.deepEqual(empty.results, []);

  const retrying = searchSessionReducer(empty, { type: 'SUBMIT', query: 'Oppenheimer' });
  const failed = searchSessionReducer(retrying, {
    type: 'FAIL',
    error: { title: 'No internet connection' },
  });
  assert.equal(failed.phase, SEARCH_PHASE.ERROR);
  assert.deepEqual(failed.results, []);
});

test('editing or clearing retires a committed search surface', () => {
  const results = {
    phase: SEARCH_PHASE.RESULTS,
    submittedQuery: 'Alien',
    results: [{ title: 'Alien' }],
    error: null,
  };

  assert.deepEqual(searchSessionReducer(results, { type: 'EDIT' }), INITIAL_SEARCH_SESSION);
  assert.deepEqual(searchSessionReducer(results, { type: 'CLEAR' }), INITIAL_SEARCH_SESSION);
});

test('normalized query length check rejects punctuation-only and single-letter inputs', () => {
  assert.equal(isSearchableQuery('a.'), false);
  assert.equal(isSearchableQuery('...'), false);
  assert.equal(isSearchableQuery('!? '), false);
  assert.equal(isSearchableQuery('Up'), true);
  assert.equal(isSearchableQuery('It'), true);
});

test('colliding titles produce year badges for remakes and adaptations', () => {
  const results = [
    { title: 'Dune', year: '2021', mediaType: 'movie' },
    { title: 'Dune', year: '1984', mediaType: 'movie' },
    { title: 'Fargo', year: '1996', mediaType: 'movie' },
    { title: 'Fargo', year: '2014', mediaType: 'tv' },
    { title: 'Arrival', year: '2016', mediaType: 'movie' },
  ];

  const collisions = collidingTitleNames(results);
  assert.equal(yearBadgeFor(results[0], collisions), '2021');
  assert.equal(yearBadgeFor(results[1], collisions), '1984');
  assert.equal(yearBadgeFor(results[2], collisions), '1996');
  assert.equal(yearBadgeFor(results[3], collisions), '2014');
  assert.equal(yearBadgeFor(results[4], collisions), null);
});

test('live search controller exposes error state and retry handler on failure', () => {
  const controllerSrc = fs.readFileSync(
    new URL('../src/hooks/useSearchController.js', import.meta.url),
    'utf8',
  );
  assert.match(controllerSrc, /const \[liveSearchError, setLiveSearchError\] = useState\(null\)/);
  assert.match(controllerSrc, /setLiveSearchError\(classified\)/);
  assert.match(controllerSrc, /const retryLiveSearch = useCallback/);
  assert.match(controllerSrc, /\bliveSearchError,\s*\n/);
  assert.match(controllerSrc, /\bretryLiveSearch,\s*\n/);
});

test('SearchPanel aligns searchable query check and renders live error state with Retry', () => {
  const panelSrc = fs.readFileSync(
    new URL('../src/components/SearchPanel.js', import.meta.url),
    'utf8',
  );
  assert.match(panelSrc, /const querySearchable = isSearchableQuery\(value\)/);
  assert.doesNotMatch(panelSrc, /trimmedValue\.length >= MIN_SEARCH_QUERY_LENGTH/);
  assert.match(panelSrc, /showLiveError/);
  assert.match(panelSrc, /onRetryLiveSearch/);
  assert.match(panelSrc, /Retry/);
});

test('MatchResults and SearchPosterGrid wire collidingTitleNames and yearBadgeFor', () => {
  const matchResultsSrc = fs.readFileSync(
    new URL('../src/components/MatchResults.js', import.meta.url),
    'utf8',
  );
  const posterGridSrc = fs.readFileSync(
    new URL('../src/components/SearchPosterGrid.js', import.meta.url),
    'utf8',
  );
  assert.match(matchResultsSrc, /const titleCollisions = collidingTitleNames\(titles\)/);
  assert.match(matchResultsSrc, /yearBadge=\{yearBadgeFor\(topMatch, titleCollisions\)\}/);
  assert.match(matchResultsSrc, /yearBadge=\{yearBadgeFor\(item, titleCollisions\)\}/);
  assert.doesNotMatch(matchResultsSrc, /yearBadge=\{null\}/);

  assert.match(posterGridSrc, /const titleCollisions = collidingTitleNames\(items\)/);
  assert.match(posterGridSrc, /showMediaType=\{isColliding\}/);
  assert.match(posterGridSrc, /yearBadge=\{yearBadgeFor\(item, titleCollisions\)\}/);
  assert.doesNotMatch(posterGridSrc, /yearBadge=\{null\}/);
});
