import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRAKT_AUTH_STORAGE_KEY,
  requestTraktDeviceCode,
  pollTraktDeviceToken,
  loadTraktAuth,
  saveTraktAuth,
  clearTraktAuth,
  fetchTraktUserWatchlist,
  fetchTraktWatchedHistory,
  lookupTraktByImdbId,
} from '../src/lib/trakt.js';

function createMemoryStorage(initialEntries = []) {
  const map = new Map(initialEntries);
  return {
    async getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async setItem(key, value) {
      map.set(key, value);
    },
    async removeItem(key) {
      map.delete(key);
    },
  };
}

function mockResponse({ status = 200, jsonData = null, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[name.toLowerCase()] ?? null;
      },
    },
    async json() {
      return jsonData;
    },
  };
}

async function withMockFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('requestTraktDeviceCode posts client_id and maps device code response', async () => {
  let capturedUrl = null;
  let capturedInit = null;

  const result = await withMockFetch(
    async (url, init) => {
      capturedUrl = url;
      capturedInit = init;
      return mockResponse({
        status: 200,
        jsonData: {
          device_code: 'dev-code-123',
          user_code: 'ABCD-1234',
          verification_url: 'https://trakt.tv/activate',
          expires_in: 600,
          interval: 5,
        },
      });
    },
    () => requestTraktDeviceCode({ clientId: 'test-client-id' }),
  );

  assert.strictEqual(capturedUrl, 'https://api.trakt.tv/oauth/device/code');
  assert.strictEqual(capturedInit.method, 'POST');
  assert.deepStrictEqual(JSON.parse(capturedInit.body), { client_id: 'test-client-id' });
  assert.deepStrictEqual(result, {
    deviceCode: 'dev-code-123',
    userCode: 'ABCD-1234',
    verificationUrl: 'https://trakt.tv/activate',
    expiresIn: 600,
    interval: 5,
  });
});

test('requestTraktDeviceCode throws on non-OK response', async () => {
  await assert.rejects(
    () =>
      withMockFetch(
        async () => mockResponse({ status: 403 }),
        () => requestTraktDeviceCode({ clientId: 'bad-id' }),
      ),
    /403/,
  );
});

test('pollTraktDeviceToken handles pending (400), expired (404/410), denied (418), slow_down (429), and 200', async () => {
  const pending = await withMockFetch(
    async () => mockResponse({ status: 400 }),
    () => pollTraktDeviceToken({ deviceCode: 'dc-1', clientId: 'cid' }),
  );
  assert.deepStrictEqual(pending, { status: 'pending' });

  const notFound = await withMockFetch(
    async () => mockResponse({ status: 404 }),
    () => pollTraktDeviceToken({ deviceCode: 'dc-1', clientId: 'cid' }),
  );
  assert.deepStrictEqual(notFound, { status: 'expired', code: 404 });

  const expired = await withMockFetch(
    async () => mockResponse({ status: 410 }),
    () => pollTraktDeviceToken({ deviceCode: 'dc-1', clientId: 'cid' }),
  );
  assert.deepStrictEqual(expired, { status: 'expired', code: 410 });

  const denied = await withMockFetch(
    async () => mockResponse({ status: 418 }),
    () => pollTraktDeviceToken({ deviceCode: 'dc-1', clientId: 'cid' }),
  );
  assert.deepStrictEqual(denied, { status: 'denied', code: 418 });

  const slowDown = await withMockFetch(
    async () => mockResponse({ status: 429 }),
    () => pollTraktDeviceToken({ deviceCode: 'dc-1', clientId: 'cid' }),
  );
  assert.deepStrictEqual(slowDown, { status: 'slow_down', code: 429 });

  let postedBody = null;
  const authorized = await withMockFetch(
    async (_url, init) => {
      postedBody = JSON.parse(init.body);
      return mockResponse({
        status: 200,
        jsonData: {
          access_token: 'tok-access',
          refresh_token: 'tok-refresh',
          created_at: 1700000000,
          expires_in: 7776000,
        },
      });
    },
    () =>
      pollTraktDeviceToken({
        deviceCode: 'dc-1',
        clientId: 'cid',
        clientSecret: 'csecret',
      }),
  );

  assert.deepStrictEqual(postedBody, {
    code: 'dc-1',
    client_id: 'cid',
    client_secret: 'csecret',
  });
  assert.deepStrictEqual(authorized, {
    status: 'authorized',
    accessToken: 'tok-access',
    refreshToken: 'tok-refresh',
    createdAt: 1700000000,
    expiresIn: 7776000,
  });
});

test('pollTraktDeviceToken omits client_secret in keyless flow and rejects missing deviceCode', async () => {
  await assert.rejects(() => pollTraktDeviceToken({ clientId: 'cid' }), /deviceCode/);

  let postedBody = null;
  await withMockFetch(
    async (_url, init) => {
      postedBody = JSON.parse(init.body);
      return mockResponse({ status: 400 });
    },
    () => pollTraktDeviceToken({ deviceCode: 'dc-keyless', clientId: 'cid' }),
  );

  assert.deepStrictEqual(postedBody, {
    code: 'dc-keyless',
    client_id: 'cid',
  });
});

test('saveTraktAuth, loadTraktAuth, and clearTraktAuth round-trip via AsyncStorage', async () => {
  const storage = createMemoryStorage();

  assert.strictEqual(await loadTraktAuth(storage), null);

  const saved = await saveTraktAuth(
    {
      accessToken: 'abc-token',
      refreshToken: 'ref-token',
      createdAt: 1700000000,
      expiresIn: 86400,
    },
    storage,
  );
  assert.strictEqual(saved.accessToken, 'abc-token');

  const loaded = await loadTraktAuth(storage);
  assert.deepStrictEqual(loaded, {
    accessToken: 'abc-token',
    refreshToken: 'ref-token',
    createdAt: 1700000000,
    expiresIn: 86400,
  });

  await clearTraktAuth(storage);
  assert.strictEqual(await loadTraktAuth(storage), null);

  // Corrupt JSON in storage returns null gracefully.
  await storage.setItem(TRAKT_AUTH_STORAGE_KEY, '{not-json');
  assert.strictEqual(await loadTraktAuth(storage), null);
});

test('fetchTraktUserWatchlist maps movies and shows and filters out entries without TMDB IDs', async () => {
  let capturedHeaders = null;

  const items = await withMockFetch(
    async (url, init) => {
      assert.strictEqual(url, 'https://api.trakt.tv/sync/watchlist');
      capturedHeaders = init.headers;
      return mockResponse({
        status: 200,
        jsonData: [
          {
            type: 'movie',
            movie: {
              title: 'Fight Club',
              year: 1999,
              ids: { tmdb: 550, imdb: 'tt0137523' },
            },
          },
          {
            type: 'show',
            show: {
              title: 'Breaking Bad',
              year: 2008,
              ids: { tmdb: 1396, imdb: 'tt0903747' },
            },
          },
          {
            type: 'episode',
            episode: { title: 'Pilot', ids: { tmdb: 9999 } },
          },
          {
            type: 'movie',
            movie: { title: 'No TMDB ID', year: 2020, ids: { imdb: 'tt0000001' } },
          },
        ],
      });
    },
    () => fetchTraktUserWatchlist('my-access-token', { clientId: 'my-client-id' }),
  );

  assert.strictEqual(capturedHeaders.Authorization, 'Bearer my-access-token');
  assert.strictEqual(capturedHeaders['trakt-api-key'], 'my-client-id');
  assert.deepStrictEqual(items, [
    {
      mediaType: 'movie',
      tmdbId: 550,
      title: 'Fight Club',
      year: '1999',
      imdbId: 'tt0137523',
    },
    {
      mediaType: 'tv',
      tmdbId: 1396,
      title: 'Breaking Bad',
      year: '2008',
      imdbId: 'tt0903747',
    },
  ]);
});

test('fetchTraktWatchedHistory maps watched movies and shows with status watched and deduplicates', async () => {
  const requestedUrls = [];

  const items = await withMockFetch(
    async (url) => {
      requestedUrls.push(url);
      if (url.endsWith('/sync/watched/movies')) {
        return mockResponse({
          status: 200,
          jsonData: [
            { plays: 2, movie: { title: 'The Matrix', ids: { tmdb: 603 } } },
            { plays: 1, movie: { title: 'The Matrix Duplicate', ids: { tmdb: 603 } } },
            { plays: 1, movie: { title: 'Missing ID', ids: {} } },
          ],
        });
      }
      if (url.endsWith('/sync/watched/shows')) {
        return mockResponse({
          status: 200,
          jsonData: [{ plays: 62, show: { title: 'Breaking Bad', ids: { tmdb: 1396 } } }],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
    () => fetchTraktWatchedHistory('my-access-token', { clientId: 'my-client-id' }),
  );

  assert.deepStrictEqual(requestedUrls.sort(), [
    'https://api.trakt.tv/sync/watched/movies',
    'https://api.trakt.tv/sync/watched/shows',
  ]);
  assert.deepStrictEqual(items, [
    { mediaType: 'movie', tmdbId: 603, status: 'watched' },
    { mediaType: 'tv', tmdbId: 1396, status: 'watched' },
  ]);
});

test('lookupTraktByImdbId resolves IMDb IDs to mediaType and tmdbId', async () => {
  const movie = await withMockFetch(
    async (url) => {
      assert.strictEqual(url, 'https://api.trakt.tv/search/imdb/tt0137523');
      return mockResponse({
        status: 200,
        jsonData: [{ type: 'movie', movie: { ids: { tmdb: 550 } } }],
      });
    },
    () => lookupTraktByImdbId('tt0137523'),
  );
  assert.deepStrictEqual(movie, { mediaType: 'movie', tmdbId: 550 });

  const show = await withMockFetch(
    async () =>
      mockResponse({
        status: 200,
        jsonData: [{ type: 'show', show: { ids: { tmdb: 1396 } } }],
      }),
    () => lookupTraktByImdbId('tt0903747'),
  );
  assert.deepStrictEqual(show, { mediaType: 'tv', tmdbId: 1396 });
});
