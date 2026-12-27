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
