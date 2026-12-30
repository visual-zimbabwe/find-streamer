import { useState, useCallback, useRef } from 'react';
import { fetchPersonFilmography, fetchProductionCompanyCatalog } from '../lib/tmdb';
import { pushOnCurrentTab } from '../navigation/navigationRef';

const PEOPLE_CACHE_MAX = 30;
const PEOPLE_CACHE_TTL_MS = 15 * 60 * 1000;
const FILMOGRAPHY_STACK_MAX = 20;
const EMPTY_LIST = [];

/** @type {Map<string, { data: object, cachedAt: number }>} */
const peopleCache = new Map();

function getCachedPeople(key) {
  if (!key || !peopleCache.has(key)) return null;
  const entry = peopleCache.get(key);
  if (Date.now() - entry.cachedAt > PEOPLE_CACHE_TTL_MS) {
    peopleCache.delete(key);
    return null;
  }
  peopleCache.delete(key);
  peopleCache.set(key, entry);
  return entry.data;
}

function setCachedPeople(key, data) {
  if (!key || !data) return;
  if (peopleCache.has(key)) {
    peopleCache.delete(key);
  } else if (peopleCache.size >= PEOPLE_CACHE_MAX) {
    const oldestKey = peopleCache.keys().next().value;
    if (oldestKey !== undefined) peopleCache.delete(oldestKey);
  }
  peopleCache.set(key, { data, cachedAt: Date.now() });
}

function upsertFilmographyEntry(prev, filmographyId, entry) {
  const next = { ...prev, [filmographyId]: entry };
  const keys = Object.keys(next);
  if (keys.length > FILMOGRAPHY_STACK_MAX) {
    delete next[keys[0]];
  }
  return next;
}

/**
 * Owns the people/company/collection filmography screens: one entry per
 * navigation push (keyed by `filmographyId` in `filmographies`), mirroring
 * `useDetailController`'s per-push map so navigating
 * Person A -> Title -> Person B -> Back never overwrites Person A's screen.
 *
 * Also exposes the latest entry's flat fields (`filmographyPerson`,
 * `filmographyResults`, `filmographyRails`, `filmographyLoading`) for backward
 * compatibility with existing callers.
 *
 * @param {{
 *   openResolvedDetail: (queryTitle: string, match: object, navigation: object, fallbackMessage?: string) => Promise<void>,
 *   handleRequestError: (err: unknown, fallbackMessage: string, options?: object) => void,
 *   setOfflineBanner: (value: object | null) => void,
 * }} deps
 */
export function usePeopleController({ openResolvedDetail, handleRequestError, setOfflineBanner }) {
  /** `{ [filmographyId]: { person, results, rails, loading } }` — one entry per pushed screen. */
  const [filmographies, setFilmographies] = useState({});
  const filmographyIdRef = useRef(0);
  const activeIdsRef = useRef(new Set());

  const nextFilmographyId = useCallback(() => {
    filmographyIdRef.current += 1;
    return `filmography-${filmographyIdRef.current}`;
  }, []);

  const pushFilmography = useCallback((filmographyId, navigation) => {
    const params = filmographyId ? { filmographyId } : undefined;
    if (navigation) {
      navigation.push('Filmography', params);
    } else {
      pushOnCurrentTab('Filmography', params);
    }
  }, []);

  const openFilmography = useCallback(
    (navigation, filmographyId) => {
      if (typeof navigation === 'string') {
        pushFilmography(navigation, filmographyId);
        return;
      }
      pushFilmography(filmographyId, navigation);
    },
    [pushFilmography],
  );

  /** Drop a screen's entry once it unmounts, so the map can't grow unbounded. */
  const releaseFilmography = useCallback((filmographyId) => {
    if (!filmographyId) return;
    activeIdsRef.current.delete(filmographyId);
    setFilmographies((prev) => {
      if (!(filmographyId in prev)) return prev;
      const next = { ...prev };
      delete next[filmographyId];
      return next;
    });
  }, []);

  const handlePersonPress = useCallback(
    async (personId, personName, role, navigation) => {
      const filmographyId = nextFilmographyId();
      activeIdsRef.current.add(filmographyId);
      const cacheKey = `person:${personId}:${role || ''}`;
      const cached = getCachedPeople(cacheKey);
      if (cached) {
        setFilmographies((prev) =>
          upsertFilmographyEntry(prev, filmographyId, {
            person: {
              id: personId,
              name: personName,
              role,
              profileUrl: cached.profileUrl ?? null,
              total: cached.total ?? (cached.results ? cached.results.length : null),
            },
            results: cached.results || [],
            rails: cached.rails || [],
            loading: false,
          }),
        );
        setOfflineBanner(null);
        pushFilmography(filmographyId, navigation);
        return;
      }

      setFilmographies((prev) =>
        upsertFilmographyEntry(prev, filmographyId, {
          person: { id: personId, name: personName, role, profileUrl: null },
          results: [],
          rails: [],
          loading: true,
        }),
      );
      pushFilmography(filmographyId, navigation);
      try {
        const data = await fetchPersonFilmography(personId, personName, role);
        setCachedPeople(cacheKey, data);
        if (!activeIdsRef.current.has(filmographyId)) return;
        const { results, rails, profileUrl, total } = data;
        setFilmographies((prev) => {
          const entry = prev[filmographyId];
          if (!entry) return prev;
          return {
            ...prev,
            [filmographyId]: {
              ...entry,
              person: {
                ...entry.person,
                profileUrl: profileUrl ?? entry.person?.profileUrl,
                total: total ?? (results ? results.length : null),
              },
              results,
              rails: rails || [],
              loading: false,
            },
          };
        });
        setOfflineBanner(null);
      } catch (err) {
        if (!activeIdsRef.current.has(filmographyId)) return;
        setFilmographies((prev) => {
          const entry = prev[filmographyId];
          if (!entry) return prev;
          return {
            ...prev,
            [filmographyId]: { ...entry, loading: false },
          };
        });
        handleRequestError(err, 'Unable to fetch filmography.');
      }
    },
    [nextFilmographyId, pushFilmography, handleRequestError, setOfflineBanner],
  );

  const handleCompanyPress = useCallback(
    async (companyId, companyName, logoUrl, navigation) => {
      const filmographyId = nextFilmographyId();
      activeIdsRef.current.add(filmographyId);
      const cacheKey = `company:${companyId}`;
      const cached = getCachedPeople(cacheKey);
      if (cached) {
        setFilmographies((prev) =>
          upsertFilmographyEntry(prev, filmographyId, {
            person: {
              id: companyId,
              name: companyName,
              role: 'company',
              profileUrl: cached.profileUrl ?? logoUrl ?? null,
              total: cached.total ?? null,
            },
            results: cached.results || [],
            rails: [],
            loading: false,
          }),
        );
        setOfflineBanner(null);
        pushFilmography(filmographyId, navigation);
        return;
      }

      setFilmographies((prev) =>
        upsertFilmographyEntry(prev, filmographyId, {
          person: {
            id: companyId,
            name: companyName,
            role: 'company',
            profileUrl: logoUrl || null,
            total: null,
          },
          results: [],
          rails: [],
          loading: true,
        }),
      );
      pushFilmography(filmographyId, navigation);
      try {
        const data = await fetchProductionCompanyCatalog(companyId, companyName, logoUrl);
        setCachedPeople(cacheKey, data);
        if (!activeIdsRef.current.has(filmographyId)) return;
        const { results, profileUrl, total } = data;
        setFilmographies((prev) => {
          const entry = prev[filmographyId];
          if (!entry) return prev;
          return {
            ...prev,
            [filmographyId]: {
              ...entry,
              person: {
                ...entry.person,
                profileUrl: profileUrl ?? entry.person?.profileUrl,
                // The grid is a page-1 slice; the header needs the real catalogue
                // size to stop presenting that slice as the total.
                total: total ?? null,
              },
              results,
              rails: [],
              loading: false,
            },
          };
        });
        setOfflineBanner(null);
      } catch (err) {
        if (!activeIdsRef.current.has(filmographyId)) return;
        setFilmographies((prev) => {
          const entry = prev[filmographyId];
          if (!entry) return prev;
          return {
            ...prev,
            [filmographyId]: { ...entry, loading: false },
          };
        });
        handleRequestError(err, 'Unable to load titles from this studio.');
      }
    },
    [nextFilmographyId, pushFilmography, handleRequestError, setOfflineBanner],
  );

  /**
   * The full franchise. Unlike a person or a studio this needs NO fetch — the
   * detail screen already holds every part from `/collection/{id}`, so the
   * screen opens fully populated instead of flashing a skeleton.
   */
  const handleCollectionPress = useCallback(
    (collection, currentTmdbId, navigation) => {
      if (!collection?.parts?.length) return;
      const filmographyId = nextFilmographyId();
      activeIdsRef.current.add(filmographyId);
      setFilmographies((prev) =>
        upsertFilmographyEntry(prev, filmographyId, {
          person: {
            id: collection.id,
            name: collection.name || 'Collection',
            role: 'collection',
            profileUrl: collection.posterUrl || null,
            total: null,
            currentTmdbId: currentTmdbId ?? null,
          },
          results: collection.parts,
          rails: [],
          loading: false,
        }),
      );
      pushFilmography(filmographyId, navigation);
    },
    [nextFilmographyId, pushFilmography],
  );

  const handleSelectFilmographyItem = useCallback(
    async (item, navigation) => {
      await openResolvedDetail(item.title, item, navigation, 'Unable to fetch details.');
    },
    [openResolvedDetail],
  );

  const filmographyKeys = Object.keys(filmographies);
  const latestEntry = filmographyKeys.length
    ? filmographies[filmographyKeys[filmographyKeys.length - 1]]
    : null;

  return {
    filmographies,
    releaseFilmography,
    filmographyPerson: latestEntry?.person ?? null,
    filmographyResults: latestEntry?.results ?? EMPTY_LIST,
    filmographyRails: latestEntry?.rails ?? EMPTY_LIST,
    filmographyLoading: Boolean(latestEntry?.loading),
    openFilmography,
    handlePersonPress,
    handleCompanyPress,
    handleCollectionPress,
    handleSelectFilmographyItem,
  };
}
