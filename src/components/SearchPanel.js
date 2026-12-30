import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeProvider';
import { ContentRail } from './ContentRail';
import { fetchHomeNowPlayingRail, fetchHomeTraktTrendingRail } from '../lib/homeFeed';
import {
  PICKED_FOR_YOU_MOVIES_RAIL_ID,
  PICKED_FOR_YOU_RAIL_LIMIT,
  PICKED_FOR_YOU_TV_RAIL_ID,
  buildSeedSignature,
  filterPickedForYouItems,
  getHighlyRecommendSeeds,
} from '../lib/pickedForYou';
import { loadPickedForYouPool } from '../lib/pickedForYouService';
import { GOLD_ACCENT, GOLD_DIM, GRID_PAD } from '../theme/programme';
import { scale } from '../utils/responsive';
import { hugLabel } from '../utils/labelText';
import { LiveMatchesSkeleton } from './SkeletonLoaders';
import { SearchResultRow } from './SearchResultRow';
import { SearchPosterGrid } from './SearchPosterGrid';
import {
  SEARCH_PANEL_MAX_ROWS,
  isSearchableQuery,
  normalizeSearchText,
  partitionSearchResults,
} from '../lib/searchRanker';
import { NOW_PLAYING_REGION, formatNowPlayingRailTitle } from '../lib/searchRails';
import { loadWhereToWatchPrefs, subscribeWhereToWatchPrefs } from '../lib/whereToWatch';

function usePickedForYouRail(watchlist, mediaType) {
  const [state, setState] = useState({
    status: 'idle',
    items: [],
    seedKeys: [],
  });
  const runRef = useRef(0);
  const watchlistRef = useRef(watchlist);
  useEffect(() => {
    watchlistRef.current = watchlist;
  }, [watchlist]);

  const seeds = useMemo(() => getHighlyRecommendSeeds(watchlist, mediaType), [watchlist, mediaType]);
  const hasSeeds = seeds.length > 0;
  const signature = useMemo(() => buildSeedSignature(seeds), [seeds]);

  const load = useCallback(
    ({ forceShuffle = false, previousSeedKeys = [] } = {}) => {
      if (!signature) {
        setState({ status: 'idle', items: [], seedKeys: [] });
        return;
      }
      const run = runRef.current + 1;
      runRef.current = run;
      setState((prev) => ({
        status: 'loading',
        items: prev.items,
        seedKeys: prev.seedKeys,
      }));
      loadPickedForYouPool(watchlistRef.current, {
        mediaType,
        forceShuffle,
        previousSeedKeys,
      })
        .then((result) => {
          if (runRef.current !== run) return;
          setState({
            status: 'ready',
            items: Array.isArray(result?.items) ? result.items : [],
            seedKeys: Array.isArray(result?.seedKeys) ? result.seedKeys : [],
          });
        })
        .catch(() => {
          if (runRef.current !== run) return;
          setState((prev) => ({
            status: 'error',
            items: prev.items,
            seedKeys: prev.seedKeys,
          }));
        });
    },
    [signature, mediaType],
  );

  const shuffle = useCallback(() => {
    if (state.status === 'loading') return;
    Haptics.selectionAsync();
    load({ forceShuffle: true, previousSeedKeys: state.seedKeys });
  }, [state.status, state.seedKeys, load]);

  useEffect(() => {
    load();
    return () => {
      runRef.current += 1;
    };
  }, [load]);

  const items = useMemo(
    () =>
      filterPickedForYouItems(state.items, watchlist)
        .filter((item) => item.mediaType === mediaType)
        .slice(0, PICKED_FOR_YOU_RAIL_LIMIT),
    [state.items, watchlist, mediaType],
  );

  return {
    hasSeeds,
    status: state.status === 'idle' ? 'loading' : state.status,
    items,
    retry: () => load(),
    shuffle,
  };
}

/**
 * Everything under the query field: the live "Matches" panel, Recent, and the
 * idle discovery rails. The field itself is `SearchField`, docked above the
 * scroll view by `SearchStack`.
 */
export const SearchPanel = memo(function SearchPanel({
  value,
  recentViewed,
  onPickRecentViewed,
  onRemoveRecentViewed,
  onClearRecentViewed,
  hideHistory,
  typeResults,
  typeLoading,
  liveSearchError = null,
  onRetryLiveSearch,
  onTypeSelect,
  submittedQuery,
  onToggleWatchlist,
  savedWatchlistKeys,
  watchlist = [],
  onSeeAllRail,
}) {
  const { theme } = useTheme();
  const { colors, typography, radii } = theme;
  const visibleTypeResults = typeResults ? typeResults.slice(0, SEARCH_PANEL_MAX_ROWS) : [];
  const {
    people: panelPeople,
    titles: panelTitles,
    leadsWithPerson,
  } = partitionSearchResults(visibleTypeResults);
  const hasRecentViewed = recentViewed && recentViewed.length > 0;
  const trimmedValue = (value || '').trim();
  // Below the minimum the controller never fires a request, so the panel must
  // not claim to be looking for anything. Match the controller's normalised
  // length check so punctuation-only or single-letter inputs like "a." never
  // flash a false "No matches" row.
  const querySearchable = isSearchableQuery(value);
  const isSubmittedQuery = Boolean(submittedQuery) && trimmedValue === submittedQuery;
  const isSymbolOnlyQuery =
    trimmedValue.length > 0 && normalizeSearchText(trimmedValue).length === 0;
  const showLiveError = querySearchable && !typeLoading && Boolean(liveSearchError);
  // Show a clear empty state when a non-empty search query yields 0 matches
  // (including symbol-only queries like "@#%$" that have no searchable tokens).
  const showNoMatches =
    !isSubmittedQuery &&
    !typeLoading &&
    !showLiveError &&
    ((querySearchable && visibleTypeResults.length === 0) || isSymbolOnlyQuery);
  const showPanel =
    !isSubmittedQuery &&
    ((querySearchable && (typeLoading || showLiveError || visibleTypeResults.length > 0)) ||
      showNoMatches);
  const showIdleRails = !hideHistory && !showNoMatches;
  // Each rail carries its own status. Collapsing a failure into an empty array
  // used to make "offline", "rate-limited" and "still loading" render as the
  // same thing — nothing — so the only conclusion available to the user was
  // that the section didn't exist.
  const [traktTrending, setTraktTrending] = useState({ status: 'loading', items: [], source: null });
  const [nowPlaying, setNowPlaying] = useState({ status: 'loading', items: [], source: null });
  const [userRegion, setUserRegion] = useState({ code: NOW_PLAYING_REGION, label: '' });
  const railRunRef = useRef(0);
  const pickedMovies = usePickedForYouRail(watchlist, 'movie');
  const pickedTv = usePickedForYouRail(watchlist, 'tv');

  useEffect(() => {
    let active = true;
    loadWhereToWatchPrefs().then((prefs) => {
      if (!active || !prefs?.countryCode) return;
      setUserRegion({
        code: prefs.countryCode,
        label: prefs.countryLabel || '',
      });
    });
    const unsubscribe = subscribeWhereToWatchPrefs((prefs) => {
      if (!active || !prefs?.countryCode) return;
      setUserRegion({
        code: prefs.countryCode,
        label: prefs.countryLabel || '',
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Fetchers resolve either a bare array (Now Playing) or `{ items, source }`
  // (Trending, which cascades Trakt → TMDb). Normalise both so the state always
  // carries a `source` the header can key off.
  const loadRail = useCallback((fetcher, setState) => {
    const run = railRunRef.current;
    setState((prev) => ({ status: 'loading', items: prev.items, source: prev.source }));
    fetcher()
      .then((result) => {
        if (railRunRef.current !== run) return;
        const items = Array.isArray(result) ? result : result?.items || [];
        const source = Array.isArray(result) ? null : result?.source || null;
        setState({ status: 'ready', items, source });
      })
      .catch(() => {
        if (railRunRef.current !== run) return;
        setState({ status: 'error', items: [], source: null });
      });
  }, []);

  const loadTrending = useCallback(
    () => loadRail(fetchHomeTraktTrendingRail, setTraktTrending),
    [loadRail],
  );
  const loadNowPlaying = useCallback(
    () => loadRail(() => fetchHomeNowPlayingRail(undefined, userRegion.code), setNowPlaying),
    [loadRail, userRegion.code],
  );

  useEffect(() => {
    loadTrending();
    return () => {
      // Invalidates every in-flight rail load for this mount.
      railRunRef.current += 1;
    };
  }, [loadTrending]);

  useEffect(() => {
    loadNowPlaying();
  }, [loadNowPlaying]);

  const nowPlayingTitle = formatNowPlayingRailTitle(userRegion.code, userRegion.label);

  // Trakt was unreachable and the rail is showing TMDb popularity instead — the
  // header and the rank/watcher chrome both key off this.
  const trendingFromFallback = traktTrending.source === 'tmdb';

  return (
    <View style={styles.container}>
      {showPanel && (
        <View
          style={[
            styles.liveResults,
            { backgroundColor: colors.glass, borderColor: GOLD_DIM, borderRadius: radii.lg },
          ]}
          accessibilityLiveRegion="polite"
        >
          <Text style={[styles.liveResultsLabel, { color: GOLD_ACCENT, ...typography.labelSm }]}>
            Matches
          </Text>
          {typeLoading && visibleTypeResults.length === 0 ? (
            <LiveMatchesSkeleton />
          ) : showLiveError ? (
            <View style={styles.liveErrorRow}>
              <Ionicons
                name={
                  liveSearchError?.severity === 'offline'
                    ? 'cloud-offline-outline'
                    : 'alert-circle-outline'
                }
                size={18}
                color={colors.onSurfaceVariant}
              />
              <View style={styles.liveErrorCopy}>
                <Text
                  style={[styles.liveErrorTitle, { color: colors.onSurface, ...typography.labelSm }]}
                  numberOfLines={1}
                >
                  {liveSearchError?.title ||
                    (liveSearchError?.severity === 'offline'
                      ? 'No internet connection'
                      : 'Unable to load matches')}
                </Text>
                <Text
                  style={[
                    styles.noMatchText,
                    { color: colors.onSurfaceVariant, ...typography.bodyMd },
                  ]}
                  numberOfLines={2}
                >
                  {liveSearchError?.message || 'Check your connection and try again.'}
                </Text>
              </View>
              {onRetryLiveSearch ? (
                <TouchableOpacity
                  onPress={() => onRetryLiveSearch(value)}
                  accessibilityRole="button"
                  accessibilityLabel={`Retry search for ${trimmedValue}`}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={[
                    styles.liveRetryButton,
                    { borderColor: GOLD_DIM, borderRadius: radii.md },
                  ]}
                >
                  <Ionicons name="refresh-outline" size={14} color={GOLD_ACCENT} />
                  <Text
                    style={[styles.liveRetryText, { color: GOLD_ACCENT, ...typography.labelSm }]}
                  >
                    Retry
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : showNoMatches ? (
            <View style={styles.noMatchEmpty}>
              <Ionicons name="search-outline" size={24} color={GOLD_ACCENT} />
              <Text
                style={[styles.noMatchTitle, { color: colors.onSurface, ...typography.titleSm }]}
                numberOfLines={2}
              >
                {`No results found for '${trimmedValue}'`}
              </Text>
              <Text
                style={[
                  styles.noMatchSubtitle,
                  { color: colors.onSurfaceVariant, ...typography.bodyMd },
                ]}
                numberOfLines={2}
              >
                Try checking the spelling or searching a shorter title.
              </Text>
            </View>
          ) : (
            <>
              {leadsWithPerson &&
                panelPeople.map((item, index) => (
                  <SearchResultRow
                    key={`person-${item.personId ?? item.tmdbId}`}
                    item={item}
                    showDivider={index < panelPeople.length - 1 || panelTitles.length > 0}
                    colors={colors}
                    typography={typography}
                    radii={radii}
                    onPress={() => onTypeSelect && onTypeSelect(item)}
                  />
                ))}
              <SearchPosterGrid
                items={panelTitles}
                colors={colors}
                typography={typography}
                radii={radii}
                onSelect={(item) => onTypeSelect && onTypeSelect(item)}
              />
              {!leadsWithPerson &&
                panelPeople.map((item, index) => (
                  <SearchResultRow
                    key={`person-${item.personId ?? item.tmdbId}`}
                    item={item}
                    showDivider={index < panelPeople.length - 1}
                    colors={colors}
                    typography={typography}
                    radii={radii}
                    onPress={() => onTypeSelect && onTypeSelect(item)}
                  />
                ))}
            </>
          )}
        </View>
      )}

      {/*
        One history block, not two.
        `Recent Searches` used to sit here as a wrapping cloud of the raw query
        *strings* the user typed — lowercase, typos and all — with no way to
        delete any of them; the only eviction was pushing eight newer searches
        in front. It also duplicated the rail above it, because once a search
        ends in opening a title, "what I searched for" and "what I looked at"
        are the same record. This keeps the useful half: the title itself, as
        artwork, one tap from where the user left off — and now removable.
      */}
      {showIdleRails && hasRecentViewed && (
        <ContentRail
          title="Recent"
          data={recentViewed}
          colors={colors}
          typography={typography}
          radii={radii}
          showCaption={false}
          onSelectItem={onPickRecentViewed}
          onRemoveItem={onRemoveRecentViewed}
          headerRight={
            onClearRecentViewed ? (
              <TouchableOpacity
                onPress={onClearRecentViewed}
                accessibilityRole="button"
                accessibilityLabel="Clear recent titles"
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Text style={[styles.clearHistory, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                  {hugLabel('Clear')}
                </Text>
              </TouchableOpacity>
            ) : null
          }
        />
      )}

      {showIdleRails && pickedMovies.hasSeeds && (
        <ContentRail
          title="Movies picked for you"
          data={pickedMovies.items}
          status={pickedMovies.status}
          onRetry={pickedMovies.retry}
          colors={colors}
          typography={typography}
          radii={radii}
          showCaption={false}
          onSelectItem={onPickRecentViewed}
          onToggleWatchlist={onToggleWatchlist}
          savedKeys={savedWatchlistKeys}
          headerRight={
            <View style={styles.pickedHeaderActions}>
              <TouchableOpacity
                onPress={pickedMovies.shuffle}
                disabled={pickedMovies.status === 'loading'}
                accessibilityRole="button"
                accessibilityLabel="Shuffle Movies picked for you"
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={[
                  styles.shuffleButton,
                  pickedMovies.status === 'loading' && styles.shuffleButtonDisabled,
                ]}
              >
                <Ionicons name="shuffle-outline" size={scale(16)} color={GOLD_ACCENT} />
              </TouchableOpacity>
              {onSeeAllRail && pickedMovies.items.length > 0 ? (
                <TouchableOpacity
                  onPress={() =>
                    onSeeAllRail({
                      railId: PICKED_FOR_YOU_MOVIES_RAIL_ID,
                      title: 'Movies picked for you',
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel="See all Movies picked for you"
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={[styles.clearHistory, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                    {hugLabel('See all')}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          }
        />
      )}

      {showIdleRails && pickedTv.hasSeeds && (
        <ContentRail
          title="TV shows picked for you"
          data={pickedTv.items}
          status={pickedTv.status}
          onRetry={pickedTv.retry}
          colors={colors}
          typography={typography}
          radii={radii}
          showCaption={false}
          onSelectItem={onPickRecentViewed}
          onToggleWatchlist={onToggleWatchlist}
          savedKeys={savedWatchlistKeys}
          headerRight={
            <View style={styles.pickedHeaderActions}>
              <TouchableOpacity
                onPress={pickedTv.shuffle}
                disabled={pickedTv.status === 'loading'}
                accessibilityRole="button"
                accessibilityLabel="Shuffle TV shows picked for you"
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={[
                  styles.shuffleButton,
                  pickedTv.status === 'loading' && styles.shuffleButtonDisabled,
                ]}
              >
                <Ionicons name="shuffle-outline" size={scale(16)} color={GOLD_ACCENT} />
              </TouchableOpacity>
              {onSeeAllRail && pickedTv.items.length > 0 ? (
                <TouchableOpacity
                  onPress={() =>
                    onSeeAllRail({
                      railId: PICKED_FOR_YOU_TV_RAIL_ID,
                      title: 'TV shows picked for you',
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel="See all TV shows picked for you"
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={[styles.clearHistory, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                    {hugLabel('See all')}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          }
        />
      )}

      {/*
        Numbered, because the rail is normally in Trakt's order rather than in
        TMDb rating order — the number is the content, and it would have been a
        lie before. When Trakt is unreachable the rail silently falls back to
        TMDb popularity: the header drops the Trakt claim, and the rank/watcher
        chrome comes off with it, because neither describes the fallback data.
      */}
      {showIdleRails && (
        <ContentRail
          title={trendingFromFallback ? 'Trending now' : 'Trending on Trakt'}
          data={traktTrending.items}
          status={traktTrending.status}
          onRetry={loadTrending}
          showRank={!trendingFromFallback}
          colors={colors}
          typography={typography}
          radii={radii}
          showCaption={false}
          onSelectItem={onPickRecentViewed}
          onToggleWatchlist={onToggleWatchlist}
          savedKeys={savedWatchlistKeys}
          onSeeAll={
            onSeeAllRail
              ? () =>
                  onSeeAllRail({
                    railId: 'trakt-trending',
                    title: trendingFromFallback ? 'Trending now' : 'Trending on Trakt',
                  })
              : null
          }
        />
      )}

      {/*
        Named for the country it actually describes. TMDb answers `now_playing`
        for the US when no region is passed, which it silently was — so the
        header made a claim about the user's local cinema that the payload never
        supported. There is no finer granularity than the country available.
      */}
      {showIdleRails && (
        <ContentRail
          title={nowPlayingTitle}
          data={nowPlaying.items}
          status={nowPlaying.status}
          onRetry={loadNowPlaying}
          colors={colors}
          typography={typography}
          radii={radii}
          showCaption={false}
          onSelectItem={onPickRecentViewed}
          onToggleWatchlist={onToggleWatchlist}
          savedKeys={savedWatchlistKeys}
          onSeeAll={
            onSeeAllRail
              ? () =>
                  onSeeAllRail({
                    railId: 'now-playing',
                    title: nowPlayingTitle,
                    region: userRegion.code,
                  })
              : null
          }
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: GRID_PAD,
  },
  liveResults: {
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: scale(4),
    overflow: 'hidden',
    paddingBottom: scale(4),
    paddingTop: scale(12),
  },
  clearHistory: {
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  pickedHeaderActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: scale(12),
  },
  shuffleButton: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: scale(2),
  },
  shuffleButtonDisabled: {
    opacity: 0.4,
  },
  liveResultsLabel: {
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: scale(4),
    paddingHorizontal: scale(16),
    textTransform: 'uppercase',
  },
  noMatchEmpty: {
    alignItems: 'center',
    gap: scale(6),
    paddingBottom: scale(20),
    paddingHorizontal: scale(20),
    paddingTop: scale(12),
  },
  noMatchTitle: {
    fontWeight: '700',
    textAlign: 'center',
  },
  noMatchSubtitle: {
    fontWeight: '500',
    textAlign: 'center',
  },
  noMatchText: {
    flex: 1,
    fontWeight: '500',
  },
  liveErrorRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: scale(10),
    minHeight: 56,
    paddingBottom: scale(12),
    paddingHorizontal: scale(16),
    paddingTop: scale(4),
  },
  liveErrorCopy: {
    flex: 1,
    gap: scale(2),
  },
  liveErrorTitle: {
    fontWeight: '700',
  },
  liveRetryButton: {
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: scale(4),
    paddingHorizontal: scale(10),
    paddingVertical: scale(6),
  },
  liveRetryText: {
    fontWeight: '700',
  },
});
