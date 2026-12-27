import { useState, useCallback, useRef } from 'react';
import { fetchPersonFilmography, fetchProductionCompanyCatalog } from '../lib/tmdb';
import { pushOnCurrentTab } from '../navigation/navigationRef';

const PEOPLE_CACHE_MAX = 30;
const PEOPLE_CACHE_TTL_MS = 15 * 60 * 1000;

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

/**
 * Owns the people/company filmography screen: the active subject, its results,
 * and the loading flag, plus the handlers that open a person's filmography, a
 * production company's catalog, and a selected title from those lists.
 *
 * @param {{
 *   openResolvedDetail: (queryTitle: string, match: object, navigation: object, fallbackMessage?: string) => Promise<void>,
 *   handleRequestError: (err: unknown, fallbackMessage: string, options?: object) => void,
 *   setOfflineBanner: (value: object | null) => void,
 * }} deps
 */
export function usePeopleController({ openResolvedDetail, handleRequestError, setOfflineBanner }) {
  const [filmographyPerson, setFilmographyPerson] = useState(null); // { id, name, role }
  const [filmographyResults, setFilmographyResults] = useState([]);
  const [filmographyRails, setFilmographyRails] = useState([]);
  const [filmographyLoading, setFilmographyLoading] = useState(false);
  const requestTokenRef = useRef(0);

  const openFilmography = useCallback((navigation) => {
    if (navigation) {
      navigation.push('Filmography');
    } else {
      pushOnCurrentTab('Filmography');
    }
  }, []);

  const handlePersonPress = useCallback(
    async (personId, personName, role, navigation) => {
      const token = ++requestTokenRef.current;
      const cacheKey = `person:${personId}:${role || ''}`;
      const cached = getCachedPeople(cacheKey);
      if (cached) {
        setFilmographyLoading(false);
        setFilmographyPerson({
          id: personId,
          name: personName,
          role,
          profileUrl: cached.profileUrl ?? null,
          total: cached.total ?? (cached.results ? cached.results.length : null),
        });
        setFilmographyResults(cached.results || []);
        setFilmographyRails(cached.rails || []);
        setOfflineBanner(null);
        openFilmography(navigation);
        return;
      }

      setFilmographyLoading(true);
      setFilmographyPerson({ id: personId, name: personName, role, profileUrl: null });
      setFilmographyResults([]);
      setFilmographyRails([]);
      openFilmography(navigation);
      try {
        const data = await fetchPersonFilmography(personId, personName, role);
        setCachedPeople(cacheKey, data);
        if (token !== requestTokenRef.current) return;
        const { results, rails, profileUrl, total } = data;
        setFilmographyResults(results);
        setFilmographyRails(rails || []);
        setFilmographyPerson((prev) => ({
          ...prev,
          profileUrl: profileUrl ?? prev?.profileUrl,
          total: total ?? (results ? results.length : null),
        }));
        setOfflineBanner(null);
      } catch (err) {
        if (token !== requestTokenRef.current) return;
        handleRequestError(err, 'Unable to fetch filmography.');
      } finally {
        if (token === requestTokenRef.current) {
          setFilmographyLoading(false);
        }
      }
    },
    [openFilmography, handleRequestError, setOfflineBanner],
  );

  const handleCompanyPress = useCallback(
    async (companyId, companyName, logoUrl, navigation) => {
      const token = ++requestTokenRef.current;
      const cacheKey = `company:${companyId}`;
      const cached = getCachedPeople(cacheKey);
      if (cached) {
        setFilmographyLoading(false);
        setFilmographyPerson({
          id: companyId,
          name: companyName,
          role: 'company',
          profileUrl: cached.profileUrl ?? logoUrl ?? null,
          total: cached.total ?? null,
        });
        setFilmographyResults(cached.results || []);
        setFilmographyRails([]);
        setOfflineBanner(null);
        openFilmography(navigation);
        return;
      }

      setFilmographyLoading(true);
      setFilmographyPerson({
        id: companyId,
        name: companyName,
        role: 'company',
        profileUrl: logoUrl || null,
        total: null,
      });
      setFilmographyResults([]);
      setFilmographyRails([]);
      openFilmography(navigation);
      try {
        const data = await fetchProductionCompanyCatalog(companyId, companyName, logoUrl);
        setCachedPeople(cacheKey, data);
        if (token !== requestTokenRef.current) return;
        const { results, profileUrl, total } = data;
        setFilmographyResults(results);
        setFilmographyRails([]);
        setFilmographyPerson((prev) => ({
          ...prev,
          profileUrl: profileUrl ?? prev.profileUrl,
          // The grid is a page-1 slice; the header needs the real catalogue
          // size to stop presenting that slice as the total.
          total: total ?? null,
        }));
        setOfflineBanner(null);
      } catch (err) {
        if (token !== requestTokenRef.current) return;
        handleRequestError(err, 'Unable to load titles from this studio.');
      } finally {
        if (token === requestTokenRef.current) {
          setFilmographyLoading(false);
        }
      }
    },
    [openFilmography, handleRequestError, setOfflineBanner],
  );

  /**
   * The full franchise. Unlike a person or a studio this needs NO fetch — the
   * detail screen already holds every part from `/collection/{id}`, so the
   * screen opens fully populated instead of flashing a skeleton.
   */
  const handleCollectionPress = useCallback(
    (collection, currentTmdbId, navigation) => {
      if (!collection?.parts?.length) return;
      requestTokenRef.current += 1;
      setFilmographyLoading(false);
      setFilmographyPerson({
        id: collection.id,
        name: collection.name || 'Collection',
        role: 'collection',
        profileUrl: collection.posterUrl || null,
        total: null,
        currentTmdbId: currentTmdbId ?? null,
      });
      setFilmographyResults(collection.parts);
      setFilmographyRails([]);
      openFilmography(navigation);
    },
    [openFilmography],
  );

  const handleSelectFilmographyItem = useCallback(
    async (item, navigation) => {
      await openResolvedDetail(item.title, item, navigation, 'Unable to fetch details.');
    },
    [openResolvedDetail],
  );

  return {
    filmographyPerson,
    filmographyResults,
    filmographyRails,
    filmographyLoading,
    openFilmography,
    handlePersonPress,
    handleCompanyPress,
    handleCollectionPress,
    handleSelectFilmographyItem,
  };
}
