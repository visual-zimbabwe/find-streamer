import {
  bumpOmdbSessionRequestCount,
  recordRateQuota429,
  recordRateQuotaFromResponse,
} from './apiRateQuota.js';

const OMDB_API_KEY = 'cd05d48b';
const OMDB_BASE = 'https://www.omdbapi.com/';
const OMDB_REQUEST_TIMEOUT_MS = 5000;
const OMDB_CACHE_MAX = 500;
const EMPTY_OMDB_RATINGS = {
  imdbRating: null,
  rottenTomatoes: null,
  metascore: null,
  awards: null,
  rated: null,
  writer: null,
  actors: null,
  plot: null,
};
const _omdbRatingsCache = new Map();
const _omdbInFlight = new Map();

function rememberOmdbRatings(imdbId, ratings) {
  _omdbRatingsCache.delete(imdbId);
  _omdbRatingsCache.set(imdbId, ratings);
  while (_omdbRatingsCache.size > OMDB_CACHE_MAX) {
    const oldestKey = _omdbRatingsCache.keys().next().value;
    if (oldestKey === undefined) break;
    _omdbRatingsCache.delete(oldestKey);
  }
}

/**
 * Return cached OMDb ratings immediately if present (refreshing LRU position),
 * or null on cache miss.
 *
 * @param {string|null} imdbId
 */
export function getCachedOmdbRatings(imdbId) {
  if (!imdbId || !_omdbRatingsCache.has(imdbId)) return null;
  const cached = _omdbRatingsCache.get(imdbId);
  _omdbRatingsCache.delete(imdbId);
  _omdbRatingsCache.set(imdbId, cached);
  return cached;
}

/**
 * Return cached OMDb ratings immediately, or race an in-flight OMDb fetch
 * against a short inline budget so callers (like `resolveMatch`) never stall
 * for seconds behind a slow third-party API while still warming `_omdbRatingsCache`
 * in the background.
 *
 * @param {string|null} imdbId
 * @param {number} [budgetMs=250]
 */
export async function fetchOmdbRatingsWithBudget(imdbId, budgetMs = 250) {
  if (!imdbId) return EMPTY_OMDB_RATINGS;
  const cached = getCachedOmdbRatings(imdbId);
  if (cached) return cached;

  const requestPromise = fetchOmdbRatings(imdbId);
  if (!Number.isFinite(budgetMs) || budgetMs <= 0) {
    requestPromise.catch(() => {});
    return EMPTY_OMDB_RATINGS;
  }

  let timerId = null;
  const timeoutPromise = new Promise((resolve) => {
    timerId = setTimeout(() => resolve(EMPTY_OMDB_RATINGS), budgetMs);
    if (typeof timerId?.unref === 'function') timerId.unref();
  });

  try {
    return await Promise.race([requestPromise, timeoutPromise]);
  } finally {
    if (timerId) clearTimeout(timerId);
  }
}

/**
 * Fetch ratings from OMDb for a given IMDB ID.
 * Returns an object with imdbRating, rottenTomatoes, metascore, and awards.
 * Any field that is unavailable / 'N/A' will be null.
 * Deduplicates concurrent in-flight requests and enforces a strict timeout so
 * a slow OMDb response never stalls the detail screen.
 *
 * @param {string|null} imdbId  e.g. 'tt3896198'
 * @returns {Promise<{ imdbRating: string|null, rottenTomatoes: string|null, metascore: string|null, awards: string|null }>}
 */
export async function fetchOmdbRatings(imdbId) {
  if (!imdbId) return EMPTY_OMDB_RATINGS;
  if (_omdbRatingsCache.has(imdbId)) {
    const cached = _omdbRatingsCache.get(imdbId);
    // Refresh LRU position
    _omdbRatingsCache.delete(imdbId);
    _omdbRatingsCache.set(imdbId, cached);
    return cached;
  }
  if (_omdbInFlight.has(imdbId)) {
    return _omdbInFlight.get(imdbId);
  }

  const requestPromise = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), OMDB_REQUEST_TIMEOUT_MS)
      : null;
    try {
      const url = `${OMDB_BASE}?i=${encodeURIComponent(imdbId)}&apikey=${OMDB_API_KEY}`;
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!response.ok) {
        if (response.status === 429) {
          recordRateQuota429('omdb', response);
        }
        return EMPTY_OMDB_RATINGS;
      }

      bumpOmdbSessionRequestCount();
      const data = await response.json();
      if (data.Response === 'False') {
        const errMsg = typeof data.Error === 'string' ? data.Error : '';
        if (/limit|quota/i.test(errMsg)) {
          recordRateQuota429(
            'omdb',
            response?.headers ? response : { headers: { get: () => null } },
          );
        } else {
          recordRateQuotaFromResponse('omdb', response);
        }
        return EMPTY_OMDB_RATINGS;
      }
      recordRateQuotaFromResponse('omdb', response);

      const imdbRating =
        data.imdbRating && data.imdbRating !== 'N/A' ? `${data.imdbRating}/10` : null;

      const metascore = data.Metascore && data.Metascore !== 'N/A' ? data.Metascore : null;

      const rottenTomatoes =
        (data.Ratings || []).find((r) => r.Source === 'Rotten Tomatoes')?.Value ?? null;

      const awards = data.Awards && data.Awards !== 'N/A' ? data.Awards : null;

      const rated =
        data.Rated && data.Rated !== 'N/A' && data.Rated !== 'Not Rated' && data.Rated !== 'Unrated'
          ? data.Rated
          : null;

      const writer = data.Writer && data.Writer !== 'N/A' ? data.Writer : null;

      const actors = data.Actors && data.Actors !== 'N/A' ? data.Actors : null;

      const plot = data.Plot && data.Plot !== 'N/A' ? data.Plot : null;

      const ratings = { imdbRating, rottenTomatoes, metascore, awards, rated, writer, actors, plot };
      rememberOmdbRatings(imdbId, ratings);
      return ratings;
    } catch {
      return EMPTY_OMDB_RATINGS;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      _omdbInFlight.delete(imdbId);
    }
  })();

  _omdbInFlight.set(imdbId, requestPromise);
  return requestPromise;
}
