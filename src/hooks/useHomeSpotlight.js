import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { AppState } from 'react-native';
import {
  buildHomeSpotlight,
  buildBundledSpotlightSeed,
  mediaFilterToScope,
} from '../lib/homeFeed';
import { loadHomeSpotlightCache, saveHomeSpotlightCache } from '../lib/storage';

const FOREGROUND_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;

function createBundledCache() {
  return {
    all: buildBundledSpotlightSeed('all'),
    movie: buildBundledSpotlightSeed('movie'),
    tv: buildBundledSpotlightSeed('tv'),
  };
}

function mergeCacheWithSeeds(stored, bundled) {
  const seeds = bundled || createBundledCache();
  return {
    all: stored.all?.length ? stored.all : seeds.all,
    movie: stored.movie?.length ? stored.movie : seeds.movie,
    tv: stored.tv?.length ? stored.tv : seeds.tv,
  };
}

function buildWatchlistSignature(list) {
  if (!Array.isArray(list) || list.length === 0) return '';
  return list
    .map((item) => `${item?.mediaType || ''}:${item?.tmdbId || ''}:${item?.status || ''}`)
    .sort()
    .join('|');
}

/**
 * Owns home spotlight pools per scope (all / movie / tv), persisted cache,
 * stale-while-revalidate refresh, and foreground reshuffle.
 *
 * @param {import('../lib/types.js').WatchlistItem[]} watchlist
 * @param {null | 'movie' | 'tv'} homeMediaFilter
 */
export function useHomeSpotlight(watchlist, homeMediaFilter) {
  const bundledSeedRef = useRef(null);
  if (bundledSeedRef.current === null) {
    bundledSeedRef.current = createBundledCache();
  }
  const [displayByScope, setDisplayByScope] = useState(() => bundledSeedRef.current);
  const cacheRef = useRef(bundledSeedRef.current);
  const refreshGenRef = useRef(0);
  const hydratedRef = useRef(false);
  const watchlistRef = useRef(watchlist);
  const lastWatchlistSigRef = useRef(null);
  const lastForegroundRefreshRef = useRef(0);

  const scope = mediaFilterToScope(homeMediaFilter);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  useEffect(() => {
    watchlistRef.current = watchlist;
  }, [watchlist]);

  const applyScopeUpdate = useCallback((targetScope, items) => {
    if (!items?.length) return;
    cacheRef.current = { ...cacheRef.current, [targetScope]: items };
    setDisplayByScope((prev) => ({ ...prev, [targetScope]: items }));
    saveHomeSpotlightCache(cacheRef.current).catch(() => {});
  }, []);

  const refreshScope = useCallback(async (targetScope, generation) => {
    try {
      const items = await buildHomeSpotlight(watchlistRef.current, targetScope);
      if (generation !== refreshGenRef.current) return;
      if (items.length > 0) {
        applyScopeUpdate(targetScope, items);
      }
    } catch {
      // Keep displaying the previous hero silently.
    }
  }, [applyScopeUpdate]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const stored = await loadHomeSpotlightCache();
      if (cancelled) return;

      const merged = mergeCacheWithSeeds(stored, bundledSeedRef.current);
      cacheRef.current = merged;
      setDisplayByScope(merged);
      hydratedRef.current = true;
      lastWatchlistSigRef.current = buildWatchlistSignature(watchlistRef.current);
      lastForegroundRefreshRef.current = Date.now();

      const generation = ++refreshGenRef.current;
      await refreshScope(scopeRef.current, generation);
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshScope]);

  useEffect(() => {
    if (!hydratedRef.current) return undefined;
    const generation = ++refreshGenRef.current;
    refreshScope(scope, generation);
    return undefined;
  }, [scope, refreshScope]);

  useEffect(() => {
    if (!hydratedRef.current) return undefined;
    const signature = buildWatchlistSignature(watchlist);
    if (signature === lastWatchlistSigRef.current) return undefined;
    lastWatchlistSigRef.current = signature;
    const generation = ++refreshGenRef.current;
    refreshScope(scopeRef.current, generation);
    return undefined;
  }, [watchlist, refreshScope]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' || !hydratedRef.current) return;
      const now = Date.now();
      if (now - lastForegroundRefreshRef.current < FOREGROUND_REFRESH_COOLDOWN_MS) return;
      lastForegroundRefreshRef.current = now;
      const generation = ++refreshGenRef.current;
      refreshScope(scopeRef.current, generation);
    });
    return () => subscription.remove();
  }, [refreshScope]);

  const homeSpotlightItems = useMemo(() => {
    const displayed = displayByScope[scope];
    if (displayed?.length) return displayed;
    const cached = cacheRef.current[scope];
    if (cached?.length) return cached;
    return bundledSeedRef.current[scope] || buildBundledSpotlightSeed(scope);
  }, [displayByScope, scope]);

  return {
    homeSpotlightItems,
    homeSpotlightCache: displayByScope,
  };
}
