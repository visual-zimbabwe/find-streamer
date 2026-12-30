// ─── Trakt API Client ─────────────────────────────────────────────────────────
//
// Register a FREE app at https://trakt.tv/oauth/applications/new to get your
// Client ID, then paste it below. The app only needs Read access.
//
import { recordRateQuota429, recordRateQuotaFromResponse } from './apiRateQuota.js';

const TRAKT_CLIENT_ID = 'e7246bfdab489b1f604eb6bfbed9518c7402a3476fad3edb50537228fde96ef9';
const TRAKT_BASE = 'https://api.trakt.tv';

// In-memory cache per "mediaType:limit" key — 6-hour TTL
const _cache = {};
const _cacheAt = {};
const CACHE_TTL = 6 * 60 * 60 * 1000; // 6 hours

// A 403 from Trakt is network-wide and sticky — some ISPs, VPNs and corp
// networks block the host outright — so a retry seconds later hits the same
// wall. Once we see one, skip the doomed round-trip for a short window and let
// callers fall back (to TMDb) immediately instead of waiting on a request that
// cannot succeed. A later success clears the block.
let _blockedUntil = 0;
const BLOCK_TTL = 10 * 60 * 1000; // 10 minutes
const TRAKT_REQUEST_TIMEOUT_MS = 3500;
const _inFlight = new Map();

async function traktGet(pathname, params = {}) {
  if (Date.now() < _blockedUntil) {
    throw new Error('Trakt temporarily unavailable.');
  }

  const url = new URL(`${TRAKT_BASE}${pathname}`);
  Object.keys(params)
    .sort()
    .forEach((k) => url.searchParams.set(k, String(params[k])));

  const urlStr = url.toString();
  if (_inFlight.has(urlStr)) {
    return _inFlight.get(urlStr);
  }

  const promise = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), TRAKT_REQUEST_TIMEOUT_MS)
      : null;
    if (typeof timeoutId?.unref === 'function') timeoutId.unref();

    let response;
    try {
      response = await fetch(urlStr, {
        headers: {
          'Content-Type': 'application/json',
          'trakt-api-version': '2',
          'trakt-api-key': TRAKT_CLIENT_ID,
        },
        signal: controller?.signal,
      });
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error('Invalid Trakt API key. Add your Client ID in src/lib/trakt.js.');
      }
      if (response.status === 429) {
        recordRateQuota429('trakt', response);
        throw new Error('Trakt rate limit reached. Try again in a few minutes.');
      }
      if (response.status === 403) {
        _blockedUntil = Date.now() + BLOCK_TTL;
      }
      throw new Error(`Trakt API error: ${response.status}`);
    }

    // Reachable again — drop any stale block so Trakt is preferred once it heals.
    _blockedUntil = 0;
    recordRateQuotaFromResponse('trakt', response);
    return response.json();
  })();

  _inFlight.set(urlStr, promise);
  promise.finally(() => {
    if (_inFlight.get(urlStr) === promise) {
      _inFlight.delete(urlStr);
    }
  });

  return promise;
}

/**
 * Fetch trending movies or TV shows from Trakt.
 *
 * Returns: [{ mediaType, tmdbId, imdbId, title, year, watchers, trendingRank }]
 * Posters/backdrops are NOT included — call enrichTraktItems() from tmdb.js next.
 *
 * @param {'movie'|'tv'} mediaType
 * @param {number}       limit     Max items to return (default 20)
 */
export async function fetchTraktTrending(mediaType = 'movie', limit = 20) {
  const cacheKey = `${mediaType}:${limit}`;
  const now = Date.now();

  if (_cache[cacheKey] && now - _cacheAt[cacheKey] < CACHE_TTL) {
    return _cache[cacheKey];
  }

  const endpoint = mediaType === 'tv' ? '/shows/trending' : '/movies/trending';
  const data = await traktGet(endpoint, { limit });

  const items = (data || [])
    .filter((entry) => {
      const media = mediaType === 'tv' ? entry.show : entry.movie;
      return media?.ids?.tmdb; // must have a TMDB ID to enrich later
    })
    .map((entry, index) => {
      const media = mediaType === 'tv' ? entry.show : entry.movie;
      return {
        mediaType,
        tmdbId: media.ids.tmdb,
        imdbId: media.ids.imdb || null,
        title: media.title || '(Untitled)',
        year: media.year ? String(media.year) : 'N/A',
        watchers: entry.watchers || 0,
        trendingRank: index + 1,
      };
    });

  _cache[cacheKey] = items;
  _cacheAt[cacheKey] = now;
  return items;
}

// ─── Trakt Device-Code OAuth & User Sync ─────────────────────────────────────

export const TRAKT_AUTH_STORAGE_KEY = 'trova.trakt.auth.v1';

let _asyncStorageResolved = false;
let _asyncStorageInstance = null;

async function getOptionalAsyncStorage() {
  if (_asyncStorageResolved) return _asyncStorageInstance;
  _asyncStorageResolved = true;
  try {
    const mod = await import('@react-native-async-storage/async-storage');
    const storage = mod?.default || mod;
    if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') {
      _asyncStorageInstance = storage;
    }
  } catch {
    _asyncStorageInstance = null;
  }
  return _asyncStorageInstance;
}

/**
 * Start a Trakt Device-Code OAuth flow (keyless-compatible).
 *
 * @param {{ clientId?: string }} [options]
 * @returns {Promise<{ deviceCode: string, userCode: string, verificationUrl: string, expiresIn: number, interval: number }>}
 */
export async function requestTraktDeviceCode({ clientId = TRAKT_CLIENT_ID } = {}) {
  const response = await fetch(`${TRAKT_BASE}/oauth/device/code`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'trakt-api-version': '2',
      'trakt-api-key': clientId,
    },
    body: JSON.stringify({ client_id: clientId }),
  });

  if (!response.ok) {
    throw new Error(`Trakt device code request failed: ${response.status}`);
  }

  const data = await response.json();
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUrl: data.verification_url,
    expiresIn: data.expires_in,
    interval: data.interval,
  };
}

/**
 * Poll Trakt for the device OAuth token.
 *
 * Handles:
 *  - 400: pending user authorization -> { status: 'pending' }
 *  - 404 / 410: invalid or expired device code -> { status: 'expired', code }
 *  - 418: user denied authorization -> { status: 'denied', code: 418 }
 *  - 429: polling too fast -> { status: 'slow_down', code: 429 }
 *  - 200: authorized -> { status: 'authorized', accessToken, refreshToken, createdAt, expiresIn }
 *
 * @param {{ deviceCode: string, clientId?: string, clientSecret?: string }} params
 */
export async function pollTraktDeviceToken({
  deviceCode,
  clientId = TRAKT_CLIENT_ID,
  clientSecret,
} = {}) {
  if (!deviceCode) {
    throw new Error('Trakt deviceCode is required.');
  }

  const body = {
    code: deviceCode,
    client_id: clientId,
    ...(clientSecret !== undefined && clientSecret !== null ? { client_secret: clientSecret } : {}),
  };

  const response = await fetch(`${TRAKT_BASE}/oauth/device/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'trakt-api-version': '2',
      'trakt-api-key': clientId,
    },
    body: JSON.stringify(body),
  });

  if (response.status === 400) {
    return { status: 'pending' };
  }
  if (response.status === 404 || response.status === 410) {
    return { status: 'expired', code: response.status };
  }
  if (response.status === 418) {
    return { status: 'denied', code: 418 };
  }
  if (response.status === 429) {
    recordRateQuota429('trakt', response);
    return { status: 'slow_down', code: 429 };
  }
  if (!response.ok) {
    throw new Error(`Trakt device token poll failed: ${response.status}`);
  }

  const data = await response.json();
  return {
    status: 'authorized',
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    createdAt: typeof data.created_at === 'number' ? data.created_at : Math.floor(Date.now() / 1000),
    expiresIn: typeof data.expires_in === 'number' ? data.expires_in : null,
  };
}

/**
 * Load persisted Trakt OAuth tokens from AsyncStorage.
 *
 * @param {object} [storage] Optional AsyncStorage-compatible backend (for testing)
 */
export async function loadTraktAuth(storage) {
  const target = storage || (await getOptionalAsyncStorage());
  if (!target) return null;

  try {
    const raw = await target.getItem(TRAKT_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.accessToken) {
      return null;
    }
    return {
      accessToken: String(parsed.accessToken),
      refreshToken: parsed.refreshToken ? String(parsed.refreshToken) : null,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : null,
      expiresIn: typeof parsed.expiresIn === 'number' ? parsed.expiresIn : null,
    };
  } catch {
    return null;
  }
}

/**
 * Persist Trakt OAuth tokens to AsyncStorage.
 *
 * @param {{ accessToken: string, refreshToken?: string | null, createdAt?: number, expiresIn?: number | null }} auth
 * @param {object} [storage] Optional AsyncStorage-compatible backend (for testing)
 */
export async function saveTraktAuth(auth, storage) {
  if (!auth || !auth.accessToken) {
    throw new Error('Valid Trakt auth with accessToken is required.');
  }

  const payload = {
    accessToken: String(auth.accessToken),
    refreshToken: auth.refreshToken ? String(auth.refreshToken) : null,
    createdAt: typeof auth.createdAt === 'number' ? auth.createdAt : Math.floor(Date.now() / 1000),
    expiresIn: typeof auth.expiresIn === 'number' ? auth.expiresIn : null,
  };

  const target = storage || (await getOptionalAsyncStorage());
  if (target) {
    await target.setItem(TRAKT_AUTH_STORAGE_KEY, JSON.stringify(payload));
  }
  return payload;
}

/**
 * Remove persisted Trakt OAuth tokens from AsyncStorage.
 *
 * @param {object} [storage] Optional AsyncStorage-compatible backend (for testing)
 */
export async function clearTraktAuth(storage) {
  const target = storage || (await getOptionalAsyncStorage());
  if (!target) return false;

  if (typeof target.removeItem === 'function') {
    await target.removeItem(TRAKT_AUTH_STORAGE_KEY);
  } else if (typeof target.setItem === 'function') {
    await target.setItem(TRAKT_AUTH_STORAGE_KEY, '');
  }
  return true;
}

async function traktAuthGet(pathname, accessToken, { clientId = TRAKT_CLIENT_ID } = {}) {
  if (!accessToken) {
    throw new Error('Trakt access token is required.');
  }

  const response = await fetch(`${TRAKT_BASE}${pathname}`, {
    headers: {
      'Content-Type': 'application/json',
      'trakt-api-version': '2',
      'trakt-api-key': clientId,
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Trakt authorization expired or invalid.');
    }
    if (response.status === 429) {
      recordRateQuota429('trakt', response);
      throw new Error('Trakt rate limit reached. Try again in a few minutes.');
    }
    throw new Error(`Trakt API error: ${response.status}`);
  }

  recordRateQuotaFromResponse('trakt', response);
  return response.json();
}

/**
 * Fetch the authenticated user's Trakt watchlist (movies and shows).
 *
 * @param {string} accessToken
 * @param {{ clientId?: string }} [options]
 * @returns {Promise<Array<{ mediaType: 'movie' | 'tv', tmdbId: number, title: string, year: string, imdbId: string | null }>>}
 */
export async function fetchTraktUserWatchlist(accessToken, { clientId = TRAKT_CLIENT_ID } = {}) {
  const data = await traktAuthGet('/sync/watchlist', accessToken, { clientId });
  const results = [];

  for (const entry of data || []) {
    const isShow = entry?.type === 'show' || (!entry?.type && Boolean(entry?.show));
    const isMovie = entry?.type === 'movie' || (!entry?.type && Boolean(entry?.movie));
    if (!isShow && !isMovie) continue;

    const media = isShow ? entry.show : entry.movie;
    if (!media?.ids?.tmdb) continue;

    results.push({
      mediaType: isShow ? 'tv' : 'movie',
      tmdbId: media.ids.tmdb,
      title: media.title || '(Untitled)',
      year: media.year ? String(media.year) : 'N/A',
      imdbId: media.ids.imdb || null,
    });
  }

  return results;
}

/**
 * Fetch the authenticated user's Trakt watched history (movies and shows).
 *
 * @param {string} accessToken
 * @param {{ clientId?: string }} [options]
 * @returns {Promise<Array<{ mediaType: 'movie' | 'tv', tmdbId: number, status: 'watched' }>>}
 */
export async function fetchTraktWatchedHistory(accessToken, { clientId = TRAKT_CLIENT_ID } = {}) {
  const [movies, shows] = await Promise.all([
    traktAuthGet('/sync/watched/movies', accessToken, { clientId }),
    traktAuthGet('/sync/watched/shows', accessToken, { clientId }),
  ]);

  const seen = new Set();
  const items = [];

  for (const entry of movies || []) {
    const tmdbId = entry?.movie?.ids?.tmdb;
    if (!tmdbId) continue;
    const key = `movie:${tmdbId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ mediaType: 'movie', tmdbId, status: 'watched' });
  }

  for (const entry of shows || []) {
    const tmdbId = entry?.show?.ids?.tmdb;
    if (!tmdbId) continue;
    const key = `tv:${tmdbId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ mediaType: 'tv', tmdbId, status: 'watched' });
  }

  return items;
}

/**
 * Resolve an IMDb ID (e.g. "tt0137523") to a Trova mediaType + tmdbId via Trakt's public search API.
 *
 * @param {string} imdbId
 * @param {{ clientId?: string }} [options]
 * @returns {Promise<{ mediaType: 'movie' | 'tv', tmdbId: number } | null>}
 */
export async function lookupTraktByImdbId(imdbId, { clientId = TRAKT_CLIENT_ID } = {}) {
  if (!imdbId || typeof imdbId !== 'string') return null;

  const response = await fetch(`${TRAKT_BASE}/search/imdb/${encodeURIComponent(imdbId)}`, {
    headers: {
      'Content-Type': 'application/json',
      'trakt-api-version': '2',
      'trakt-api-key': clientId,
    },
  });

  if (!response.ok) return null;
  const data = await response.json();
  if (!Array.isArray(data)) return null;

  for (const entry of data) {
    if (entry?.type === 'movie' && entry?.movie?.ids?.tmdb) {
      return { mediaType: 'movie', tmdbId: entry.movie.ids.tmdb };
    }
    if (entry?.type === 'show' && entry?.show?.ids?.tmdb) {
      return { mediaType: 'tv', tmdbId: entry.show.ids.tmdb };
    }
  }

  return null;
}
