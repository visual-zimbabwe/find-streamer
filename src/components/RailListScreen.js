import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../theme/ThemeProvider';
import { GridPosterCard } from './GridPosterCard';
import { ProgrammeSectionHeader } from './ProgrammeSectionHeader';
import { ResultsSkeleton } from './SkeletonLoaders';
import { EmptyState } from './EmptyState';
import { fetchSearchRailFull } from '../lib/homeFeed';
import {
  filterPickedForYouItems,
  getPickedForYouMediaType,
  isPickedForYouRailId,
} from '../lib/pickedForYou';
import { loadPickedForYouPool } from '../lib/pickedForYouService';
import { formatWatchers } from '../lib/searchRails';
import { watchlistEntryKey } from '../lib/watchlistModel';
import { scale, verticalScale } from '../utils/responsive';
import { GOLD_ACCENT, GRID_GAP, GRID_PAD, SCROLL_BOTTOM_PAD } from '../theme/programme';

const railItemKeyExtractor = (item) => `${item.mediaType || 'movie'}-${item.tmdbId}`;

function formatBecauseOfCaption(becauseOf) {
  if (!Array.isArray(becauseOf) || becauseOf.length === 0) return null;
  const titles = becauseOf
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean);
  if (titles.length === 0) return null;
  if (titles.length === 1) return `Because you loved ${titles[0]}`;
  return `Because you loved ${titles[0]} & ${titles[1]}`;
}

/**
 * The full list behind a rail's "See all".
 *
 * It re-fetches deeper rather than being handed the rail's ten, so the rail
 * itself stays cheap — the whole point of enriching a small buffer is undone if
 * the rail has to hold forty items on the off-chance the user taps through.
 */
export function RailListScreen({
  railId,
  title,
  region = null,
  eyebrow,
  watchlist = [],
  onSelectItem,
  onToggleWatchlist,
  savedKeys,
}) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { colors, typography, radii } = theme;
  const [state, setState] = useState({
    status: 'loading',
    items: [],
    source: null,
    seedKeys: [],
  });
  const watchlistRef = useRef(watchlist);
  const runRef = useRef(0);
  useEffect(() => {
    watchlistRef.current = watchlist;
  }, [watchlist]);

  const isPickedRail = isPickedForYouRailId(railId);

  const load = useCallback(
    ({ forceShuffle = false, previousSeedKeys = [] } = {}) => {
      const run = runRef.current + 1;
      runRef.current = run;
      setState((prev) => ({
        status: 'loading',
        items: prev.items,
        source: prev.source,
        seedKeys: prev.seedKeys,
      }));
      const pickedMediaType = getPickedForYouMediaType(railId);
      const fetcher = isPickedRail
        ? () =>
            loadPickedForYouPool(watchlistRef.current, {
              mediaType: pickedMediaType,
              forceShuffle,
              previousSeedKeys,
            })
        : () => fetchSearchRailFull(railId, undefined, { region });
      fetcher()
        .then((result) => {
          if (runRef.current !== run) return;
          // Now Playing resolves an array; Trending & Picked For You resolve `{ items, ... }`.
          const items = Array.isArray(result) ? result : result?.items || [];
          const source = Array.isArray(result) ? null : result?.source || null;
          const seedKeys = Array.isArray(result?.seedKeys) ? result.seedKeys : [];
          setState({ status: 'ready', items, source, seedKeys });
        })
        .catch(() => {
          if (runRef.current !== run) return;
          setState((prev) => ({
            status: 'error',
            items: prev.items,
            source: prev.source,
            seedKeys: prev.seedKeys,
          }));
        });
      return () => {
        runRef.current += 1;
      };
    },
    [railId, isPickedRail, region],
  );

  const handleShuffle = useCallback(() => {
    if (!isPickedRail || state.status === 'loading') return;
    Haptics.selectionAsync();
    load({ forceShuffle: true, previousSeedKeys: state.seedKeys });
  }, [isPickedRail, state.status, state.seedKeys, load]);

  useEffect(() => load(), [load]);

  const visibleItems = useMemo(() => {
    if (!isPickedForYouRailId(railId)) return state.items;
    const pickedMediaType = getPickedForYouMediaType(railId);
    return filterPickedForYouItems(state.items, watchlist).filter(
      (item) => !pickedMediaType || item.mediaType === pickedMediaType,
    );
  }, [railId, state.items, watchlist]);

  const savedSet = useMemo(() => new Set(savedKeys || []), [savedKeys]);
  // The rank/watcher chrome belongs to Trakt's ordering only — a TMDb-popularity
  // fallback carries neither, so it renders as a plain grid under a plain header.
  const fromFallback = railId === 'trakt-trending' && state.source === 'tmdb';
  const showRank = railId === 'trakt-trending' && !fromFallback;
  const displayTitle = fromFallback ? 'Trending now' : title;
  const atmosphereColors = [colors.surfaceContainerHigh, colors.background];

  const renderItem = useCallback(
    ({ item, index }) => {
      const becauseCaption =
        item?.becauseOf?.length > 0 ? formatBecauseOfCaption(item.becauseOf) : null;
      return (
        <GridPosterCard
          item={item}
          colors={colors}
          typography={typography}
          radii={radii}
          showCaption={Boolean(becauseCaption)}
          showTitle={false}
          metaText={becauseCaption}
          showRating={!showRank}
          rankBadge={showRank ? index + 1 : null}
          footnoteBadge={showRank ? formatWatchers(item.watchers) : null}
          saved={savedSet.has(watchlistEntryKey(item))}
          onToggleWatchlist={onToggleWatchlist}
          onPress={() => onSelectItem(item)}
        />
      );
    },
    [colors, typography, radii, showRank, savedSet, onToggleWatchlist, onSelectItem],
  );

  const listHeader = useMemo(
    () => (
      <View style={styles.headerWrap}>
        <ProgrammeSectionHeader
          eyebrow={eyebrow}
          title={displayTitle}
          titleVariant="titleMd"
          style={isPickedRail ? styles.headerCenteredWithAction : undefined}
        />
        {isPickedRail ? (
          <TouchableOpacity
            onPress={handleShuffle}
            disabled={state.status === 'loading'}
            accessibilityRole="button"
            accessibilityLabel={`Shuffle ${displayTitle}`}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={[
              styles.shuffleButton,
              state.status === 'loading' && styles.shuffleButtonDisabled,
            ]}
            activeOpacity={0.7}
          >
            <Ionicons name="shuffle-outline" size={scale(20)} color={GOLD_ACCENT} />
          </TouchableOpacity>
        ) : null}
      </View>
    ),
    [eyebrow, displayTitle, isPickedRail, handleShuffle, state.status],
  );

  const listEmpty = useMemo(() => {
    if (state.status === 'loading') {
      return <ResultsSkeleton count={8} captions={false} />;
    }
    if (state.status === 'error') {
      return (
        <EmptyState
          variant="offline"
          title="Couldn’t load this list"
          description="Check your connection and try again."
          primaryAction={{
            label: 'Try Again',
            icon: 'refresh-outline',
            onPress: load,
            accessibilityLabel: `Retry loading ${displayTitle}`,
          }}
          compact
        />
      );
    }
    return null;
  }, [state.status, load, displayTitle]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LinearGradient colors={atmosphereColors} style={styles.atmosphereTop} pointerEvents="none" />
      <FlatList
        data={visibleItems}
        numColumns={2}
        columnWrapperStyle={visibleItems.length ? styles.gridColumnWrapper : undefined}
        keyExtractor={railItemKeyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + SCROLL_BOTTOM_PAD },
        ]}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  atmosphereTop: {
    height: verticalScale(280),
    left: 0,
    opacity: 0.55,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  scrollContent: {
    paddingTop: scale(8),
  },
  gridColumnWrapper: {
    gap: GRID_GAP,
    marginBottom: GRID_GAP,
    paddingHorizontal: GRID_PAD,
  },
  headerWrap: {
    justifyContent: 'center',
    position: 'relative',
  },
  headerCenteredWithAction: {
    paddingHorizontal: scale(44),
  },
  shuffleButton: {
    alignItems: 'center',
    bottom: 0,
    justifyContent: 'center',
    position: 'absolute',
    right: GRID_PAD,
    top: 0,
  },
  shuffleButtonDisabled: {
    opacity: 0.4,
  },
});
