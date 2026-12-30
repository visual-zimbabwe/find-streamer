import AsyncStorage from '@react-native-async-storage/async-storage';

export const EPISODE_PROGRESS_STORAGE_KEY = 'find-streamer/episode-progress';

const EMPTY_PROGRESS = Object.freeze({
  watched: [],
  lastWatched: null,
});

/**
 * Storage map key for a TV show's episode progress.
 * @param {string | number} tmdbId
 * @returns {string | null}
 */
export function showProgressKey(tmdbId) {
  if (tmdbId == null) return null;
  const trimmed = String(tmdbId).trim();
  if (!trimmed) return null;
  return `tv:${trimmed}`;
}

/**
 * Canonical episode identifier, e.g. `episodeKey(1, 1) -> "S1E1"`.
 * @param {number} seasonNumber
 * @param {number} episodeNumber
 * @returns {string | null}
 */
export function episodeKey(seasonNumber, episodeNumber) {
  if (
    seasonNumber == null ||
    episodeNumber == null ||
    seasonNumber === '' ||
    episodeNumber === '' ||
    typeof seasonNumber === 'boolean' ||
    typeof episodeNumber === 'boolean'
  ) {
    return null;
  }
  const s = Number(seasonNumber);
  const e = Number(episodeNumber);
  if (!Number.isInteger(s) || s < 0 || !Number.isInteger(e) || e < 1) {
    return null;
  }
  return `S${s}E${e}`;
}

/**
 * Parse a canonical episode key ("S1E1") back into `{ seasonNumber, episodeNumber }`.
 * @param {string} key
 * @returns {{ seasonNumber: number, episodeNumber: number } | null}
 */
export function parseEpisodeKey(key) {
  if (typeof key !== 'string') return null;
  const match = /^S(\d+)E(\d+)$/i.exec(key.trim());
  if (!match) return null;
  const seasonNumber = Number(match[1]);
  const episodeNumber = Number(match[2]);
  if (!Number.isInteger(seasonNumber) || !Number.isInteger(episodeNumber) || episodeNumber < 1) {
    return null;
  }
  return { seasonNumber, episodeNumber };
}

/**
 * Normalize a single show's progress object into a safe shape.
 * @param {any} progress
 * @returns {{ watched: string[], lastWatched: { season: number, episode: number, updatedAt: string } | null }}
 */
export function normalizeEpisodeProgress(progress) {
  if (!progress || typeof progress !== 'object') {
    return { watched: [], lastWatched: null };
  }

  const seen = new Set();
  const watched = [];
  if (Array.isArray(progress.watched)) {
    for (const rawKey of progress.watched) {
      const parsed = parseEpisodeKey(rawKey);
      if (!parsed) continue;
      const canonical = episodeKey(parsed.seasonNumber, parsed.episodeNumber);
      if (canonical && !seen.has(canonical)) {
        seen.add(canonical);
        watched.push(canonical);
      }
    }
  }

  let lastWatched = null;
  const rawLast = progress.lastWatched;
  if (rawLast && typeof rawLast === 'object') {
    const season = Number(rawLast.season);
    const episode = Number(rawLast.episode);
    if (Number.isInteger(season) && season >= 0 && Number.isInteger(episode) && episode >= 1) {
      lastWatched = {
        season,
        episode,
        updatedAt: typeof rawLast.updatedAt === 'string' ? rawLast.updatedAt : '',
      };
    }
  }

  return { watched, lastWatched };
}

/**
 * Check whether an episode is marked watched in the given progress record.
 * @param {any} progress
 * @param {number} seasonNumber
 * @param {number} episodeNumber
 * @returns {boolean}
 */
export function isEpisodeWatched(progress, seasonNumber, episodeNumber) {
  const key = episodeKey(seasonNumber, episodeNumber);
  if (!key || !progress || !Array.isArray(progress.watched)) return false;
  return progress.watched.includes(key);
}

/**
 * Purely toggle an episode's watched state and update `lastWatched`.
 * @param {any} progress
 * @param {number} seasonNumber
 * @param {number} episodeNumber
 * @param {string} [now]
 * @returns {{ watched: string[], lastWatched: { season: number, episode: number, updatedAt: string } | null }}
 */
export function toggleEpisodeWatched(
  progress,
  seasonNumber,
  episodeNumber,
  now = new Date().toISOString(),
) {
  const current = normalizeEpisodeProgress(progress);
  const key = episodeKey(seasonNumber, episodeNumber);
  if (!key) return current;

  const s = Number(seasonNumber);
  const e = Number(episodeNumber);
  const exists = current.watched.includes(key);

  if (exists) {
    const watched = current.watched.filter((item) => item !== key);
    let lastWatched = current.lastWatched;
    if (lastWatched && lastWatched.season === s && lastWatched.episode === e) {
      if (watched.length > 0) {
        const fallback = parseEpisodeKey(watched[watched.length - 1]);
        lastWatched = fallback
          ? {
              season: fallback.seasonNumber,
              episode: fallback.episodeNumber,
              updatedAt: now,
            }
          : null;
      } else {
        lastWatched = null;
      }
    }
    return { watched, lastWatched };
  }

  return {
    watched: [...current.watched, key],
    lastWatched: {
      season: s,
      episode: e,
      updatedAt: now,
    },
  };
}

/**
 * Compute the next unwatched episode for a TV show.
 * - Defaults to S1E1 (or first regular season episode 1) when nothing is watched.
 * - Advances from `lastWatched` and rolls over to the next season when complete.
 * - Falls back to any earlier unwatched episode if the tail is complete.
 * - Returns `null` when every episode across all regular seasons is watched.
 *
 * @param {any} progress
 * @param {Array<{ seasonNumber?: number, episodeCount?: number }>} [seasons]
 * @returns {{ seasonNumber: number, episodeNumber: number } | null}
 */
export function getNextEpisodeToWatch(progress, seasons) {
  const normalized = normalizeEpisodeProgress(progress);
  const watchedSet = new Set(normalized.watched);

  const regularSeasons = Array.isArray(seasons)
    ? seasons
        .filter(
          (season) =>
            season &&
            Number.isInteger(Number(season.seasonNumber)) &&
            Number(season.seasonNumber) > 0 &&
            Number.isInteger(Number(season.episodeCount)) &&
            Number(season.episodeCount) > 0,
        )
        .map((season) => ({
          seasonNumber: Number(season.seasonNumber),
          episodeCount: Number(season.episodeCount),
        }))
        .sort((a, b) => a.seasonNumber - b.seasonNumber)
    : [];

  if (regularSeasons.length === 0) {
    if (normalized.lastWatched) {
      return {
        seasonNumber: normalized.lastWatched.season,
        episodeNumber: normalized.lastWatched.episode + 1,
      };
    }
    return { seasonNumber: 1, episodeNumber: 1 };
  }

  if (watchedSet.size === 0) {
    return {
      seasonNumber: regularSeasons[0].seasonNumber,
      episodeNumber: 1,
    };
  }

  if (normalized.lastWatched) {
    const { season: lastSeason, episode: lastEpisode } = normalized.lastWatched;
    for (const season of regularSeasons) {
      if (season.seasonNumber < lastSeason) continue;
      const startEpisode = season.seasonNumber === lastSeason ? lastEpisode + 1 : 1;
      for (let ep = startEpisode; ep <= season.episodeCount; ep += 1) {
        const key = episodeKey(season.seasonNumber, ep);
        if (key && !watchedSet.has(key)) {
          return { seasonNumber: season.seasonNumber, episodeNumber: ep };
        }
      }
    }
  }

  for (const season of regularSeasons) {
    for (let ep = 1; ep <= season.episodeCount; ep += 1) {
      const key = episodeKey(season.seasonNumber, ep);
      if (key && !watchedSet.has(key)) {
        return { seasonNumber: season.seasonNumber, episodeNumber: ep };
      }
    }
  }

  return null;
}

/**
 * Load all persisted TV episode progress records keyed by `tv:<tmdbId>`.
 * @param {typeof AsyncStorage} [storage]
 * @returns {Promise<Record<string, { watched: string[], lastWatched: { season: number, episode: number, updatedAt: string } | null }>>}
 */
export async function loadAllEpisodeProgress(storage = AsyncStorage) {
  try {
    const raw = await storage.getItem(EPISODE_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const result = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof key === 'string' && key.startsWith('tv:')) {
        result[key] = normalizeEpisodeProgress(value);
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Load a single TV show's episode progress by TMDb ID.
 * @param {string | number} tmdbId
 * @param {typeof AsyncStorage} [storage]
 * @returns {Promise<{ watched: string[], lastWatched: { season: number, episode: number, updatedAt: string } | null }>}
 */
export async function loadShowEpisodeProgress(tmdbId, storage = AsyncStorage) {
  const key = showProgressKey(tmdbId);
  if (!key) return { ...EMPTY_PROGRESS, watched: [] };
  const all = await loadAllEpisodeProgress(storage);
  return all[key] ? normalizeEpisodeProgress(all[key]) : { watched: [], lastWatched: null };
}

/**
 * Persist a single TV show's episode progress by TMDb ID.
 * @param {string | number} tmdbId
 * @param {any} progress
 * @param {typeof AsyncStorage} [storage]
 * @returns {Promise<{ watched: string[], lastWatched: { season: number, episode: number, updatedAt: string } | null }>}
 */
export async function saveShowEpisodeProgress(tmdbId, progress, storage = AsyncStorage) {
  const key = showProgressKey(tmdbId);
  const normalized = normalizeEpisodeProgress(progress);
  if (!key) return normalized;

  const all = await loadAllEpisodeProgress(storage);
  if (normalized.watched.length === 0 && !normalized.lastWatched) {
    delete all[key];
  } else {
    all[key] = normalized;
  }

  await storage.setItem(EPISODE_PROGRESS_STORAGE_KEY, JSON.stringify(all));
  return normalized;
}
