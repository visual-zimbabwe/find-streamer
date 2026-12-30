import test from 'node:test';
import assert from 'node:assert/strict';
import { getRateQuotaSnapshot } from '../src/lib/apiRateQuota.js';
import { fetchOmdbRatings } from '../src/lib/omdb.js';
import { resolveMatch } from '../src/lib/tmdb.js';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

test('fetchOmdbRatings deduplicates concurrent in-flight requests and caches results', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;

  globalThis.fetch = async () => {
    fetchCount += 1;
    await new Promise((r) => setTimeout(r, 15));
    return jsonResponse({
      Response: 'True',
      imdbRating: '8.4',
      Metascore: '86',
      Ratings: [{ Source: 'Rotten Tomatoes', Value: '93%' }],
      Awards: 'Won 2 Oscars',
      Rated: 'PG-13',
      Writer: 'Denis Villeneuve',
      Actors: 'Timothee Chalamet',
      Plot: 'A mythic journey.',
    });
  };

  try {
    const imdbId = 'tt9990001';
    const [first, second] = await Promise.all([
      fetchOmdbRatings(imdbId),
      fetchOmdbRatings(imdbId),
    ]);
    assert.equal(fetchCount, 1, 'concurrent calls for the same imdbId must share one fetch');
    assert.equal(first.imdbRating, '8.4/10');
    assert.equal(first.rottenTomatoes, '93%');
    assert.equal(first.metascore, '86');
    assert.deepEqual(first, second);

    const third = await fetchOmdbRatings(imdbId);
    assert.equal(fetchCount, 1, 'subsequent call must hit cache');
    assert.deepEqual(third, first);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('resolveMatch executes independent TMDb legs concurrently and caches repeat opens', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  let maxConcurrent = 0;
  let active = 0;

  globalThis.fetch = async (url) => {
    fetchCount += 1;
    active += 1;
    if (active > maxConcurrent) maxConcurrent = active;
    await new Promise((r) => setTimeout(r, 20));
    try {
      const target = String(url);
      if (target.includes('omdbapi.com')) {
        return jsonResponse({
          Response: 'True',
          imdbRating: '8.1',
          Metascore: '81',
          Ratings: [{ Source: 'Rotten Tomatoes', Value: '88%' }],
        });
      }
      if (target.includes('/configuration/countries')) {
        return jsonResponse([{ iso_3166_1: 'US', english_name: 'United States' }]);
      }
      if (target.includes('/credits')) {
        return jsonResponse({
          cast: [{ id: 10, name: 'Ryan Gosling', character: 'K', order: 0, profile_path: '/rg.jpg' }],
          crew: [{ id: 20, name: 'Denis Villeneuve', job: 'Director', profile_path: '/dv.jpg' }],
        });
      }
      if (target.includes('/watch/providers')) {
        return jsonResponse({
          results: {
            US: {
              flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/nf.png' }],
            },
          },
        });
      }
      return jsonResponse({
        id: 999888,
        title: 'Test Film',
        release_date: '2024-05-01',
        genres: [{ id: 18, name: 'Drama' }],
        vote_average: 8.1,
        runtime: 142,
        imdb_id: 'tt9998881',
        original_language: 'en',
        videos: { results: [] },
        images: { logos: [], backdrops: [] },
        keywords: { keywords: [] },
        production_companies: [],
      });
    } finally {
      active -= 1;
    }
  };

  try {
    const match = {
      mediaType: 'movie',
      tmdbId: 999888,
      title: 'Test Film',
      year: '2024',
      posterUrl: 'https://image.tmdb.org/t/p/w500/p.jpg',
    };

    const result = await resolveMatch('Test Film', match);
    assert.ok(maxConcurrent >= 3, `expected parallel TMDb fetches, saw maxConcurrent=${maxConcurrent}`);
    assert.equal(result.director, 'Denis Villeneuve');
    assert.equal(result.castPersons[0].profileUrl, 'https://image.tmdb.org/t/p/h632/rg.jpg');
    assert.equal(result.omdbRatings.imdbRating, '8.1/10');
    assert.equal(result.rows.length, 1);

    const callsAfterFirst = fetchCount;
    const cachedResult = await resolveMatch('Test Film', match);
    assert.equal(fetchCount, callsAfterFirst, 're-opening the same title must serve from cache');
    assert.equal(cachedResult.director, 'Denis Villeneuve');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchOmdbRatings records quota exhaustion on HTTP 200 Response:False limit/quota error', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes('tt9990002')) {
      return jsonResponse({ Response: 'False', Error: 'Request limit reached!' });
    }
    return jsonResponse({ Response: 'False', Error: 'Movie not found!' });
  };

  try {
    const limitResult = await fetchOmdbRatings('tt9990002');
    assert.equal(limitResult.imdbRating, null);
    assert.ok(
      getRateQuotaSnapshot().omdb.rateLimitedAt != null,
      'OMDb limit error on HTTP 200 must mark omdb quota as rate-limited',
    );

    const notFoundResult = await fetchOmdbRatings('tt9990003');
    assert.equal(notFoundResult.imdbRating, null);
    assert.equal(
      getRateQuotaSnapshot().omdb.rateLimitedAt,
      null,
      'non-quota OMDb Response:False must not mark omdb as rate-limited',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
