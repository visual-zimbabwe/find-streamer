import React, { memo, useCallback, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GridPosterCard } from './GridPosterCard';
import { ProgrammeHairline } from './ProgrammeHairline';
import { ContentRailSkeleton } from './SkeletonLoaders';
import { formatWatchers } from '../lib/searchRails';
import { watchlistEntryKey } from '../lib/watchlistModel';
import { hugLabel } from '../utils/labelText';
import {
  GOLD_ACCENT,
  GRID_PAD,
  GRID_GAP,
  FOCAL_CARD_W,
  FOCAL_CARD_H,
  FOCAL_STEP,
} from '../theme/programme';
import { scale } from '../utils/responsive';

export { GridPosterCard, PosterGrid } from './GridPosterCard';
export { GRID_COL_W, GRID_POSTER_H, FOCAL_CARD_W, FOCAL_CARD_H, FOCAL_STEP } from '../theme/programme';

const EMPTY_SAVED_SET = new Set();

/**
 * Build stable, guaranteed-unique FlatList keys for a rail's items.
 * Incorporates `awardYear` when present (disambiguating multi-year winners in
 * the same ceremony such as TV drama laureates) and appends a `#N` suffix only
 * when exact duplicates still collide.
 */
export function buildRailItemKeys(data, customKeyExtractor = null) {
  if (!Array.isArray(data) || data.length === 0) return [];
  const seenCounts = new Map();
  return data.map((item, index) => {
    const base = customKeyExtractor
      ? String(customKeyExtractor(item, index))
      : `${item?.mediaType || 'movie'}-${item?.tmdbId ?? item?.id ?? index}${
          item?.awardYear != null ? `-${item.awardYear}` : ''
        }`;
    const count = seenCounts.get(base) || 0;
    seenCounts.set(base, count + 1);
    return count === 0 ? base : `${base}#${count}`;
  });
}

/**
 * Compute exact FlatList getItemLayout metrics for ContentRail.
 * Every item container occupies `step` (`FOCAL_CARD_W + GRID_GAP`) so index 0
 * and all subsequent items share identical layout width and offset math.
 */
export function computeRailItemLayout(
  index,
  step = FOCAL_STEP,
  startPadding = GRID_PAD,
) {
  return {
    length: step,
    offset: startPadding + step * index,
    index,
  };
}

/**
 * FocalRailItem
 *
 * Implements Cineplex-grade dynamic focal depth for horizontal rails:
 * - Active leading card scales smoothly to 1.05x with pure unadorned art and elevated shadow
 * - Trailing cards gently step down to 0.95x with 18% depth scrim
 * - Continuous native driver interpolation on the UI thread (zero JS bridge jank)
 */
const FocalRailItem = memo(function FocalRailItem({
  item,
  index,
  scrollX,
  step,
  cardWidth,
  cardHeight,
  colors,
  typography,
  radii,
  showMediaType,
  showCaption,
  showTitle = false,
  showRank,
  onRemoveItem,
  onToggleWatchlist,
  saved,
  onSelectItem,
  getItemMetaText,
  getItemRankBadge,
  getItemPosterOverlay,
  getItemPosterStyle,
  isItemDisabled,
  getItemAccessibilityLabel,
}) {
  const { posterScale, depthScrimOpacity } = useMemo(() => {
    const inputRange = [(index - 1) * step, index * step, (index + 1) * step];
    return {
      posterScale: scrollX.interpolate({
        inputRange,
        outputRange: [0.95, 1.05, 0.95],
        extrapolate: 'clamp',
      }),
      depthScrimOpacity: scrollX.interpolate({
        inputRange,
        outputRange: [0.18, 0, 0.20],
        extrapolate: 'clamp',
      }),
    };
  }, [scrollX, index, step]);

  const displayItem = useMemo(() => {
    if (!item) return item;
    if (item.title) return item;
    if (item.name) return { ...item, title: item.name };
    return item;
  }, [item]);

  const rankBadge = getItemRankBadge
    ? getItemRankBadge(item, index)
    : showRank
      ? index + 1
      : null;

  const metaText = getItemMetaText
    ? getItemMetaText(item, index)
    : (item.metaText ?? (
        item.viaPersonName
          ? `${item.year && item.year !== 'N/A' ? `${item.year} · ` : ''}with ${item.viaPersonName}${item.viaRole ? `, ${item.viaRole}` : ''}`
          : null
      ));

  const posterOverlay = getItemPosterOverlay
    ? getItemPosterOverlay(item, index)
    : (item.posterOverlay ?? null);

  const customPosterStyle = getItemPosterStyle
    ? getItemPosterStyle(item, index)
    : null;

  const disabled = isItemDisabled ? Boolean(isItemDisabled(item, index)) : false;

  const a11yLabel = getItemAccessibilityLabel
    ? getItemAccessibilityLabel(item, index)
    : undefined;

  const handlePress = useCallback(() => {
    onSelectItem?.(item);
  }, [onSelectItem, item]);

  const itemSlotStyle = useMemo(
    () => ({ width: step, paddingRight: Math.max(0, step - cardWidth) }),
    [step, cardWidth],
  );
  const cardWidthStyle = useMemo(() => ({ width: cardWidth }), [cardWidth]);
  const resolvedPosterStyle = useMemo(
    () => (customPosterStyle ? [{ width: cardWidth, height: cardHeight }, customPosterStyle] : { width: cardWidth, height: cardHeight }),
    [cardWidth, cardHeight, customPosterStyle],
  );

  return (
    <View style={[styles.focalCardWrap, itemSlotStyle]}>
      <GridPosterCard
        item={displayItem}
        colors={colors}
        typography={typography}
        radii={radii}
        showMediaType={showMediaType}
        showCaption={showCaption}
        showTitle={showTitle}
        showRating={false}
        posterSize="w342"
        rankBadge={rankBadge}
        footnoteBadge={showRank ? formatWatchers(item.watchers) : null}
        onRemove={onRemoveItem}
        onToggleWatchlist={onRemoveItem ? null : onToggleWatchlist}
        saved={saved}
        onPress={onSelectItem && !disabled ? handlePress : undefined}
        pressable={!disabled && Boolean(onSelectItem)}
        accessibilityLabel={a11yLabel}
        metaText={metaText}
        posterOverlay={posterOverlay}
        posterScale={posterScale}
        depthScrimOpacity={depthScrimOpacity}
        style={cardWidthStyle}
        posterStyle={resolvedPosterStyle}
      />
    </View>
  );
});

/**
 * ContentRail
 *
 * A horizontal cinematic focal poster rail for watchlists, custom shelves, and feeds:
 * - 2.5-card viewport density (~144-150dp width)
 * - Dynamic focal staging: 1.05x lead card elevation + 18% trailing depth scrim
 * - Magnetic snap intervals with smooth physics deceleration
 * - Pure studio poster artwork (rating badges removed)
 * - Instant image decode handoff to prevent blank flashes
 */
export const ContentRail = memo(function ContentRail({
  title = null,
  subtitle = null,
  icon = null,
  data,
  colors,
  typography,
  radii,
  onSelectItem,
  onPress = null,
  sortMode = null,
  onRemoveItem = null,
  headerRight = null,
  variant = 'section',
  showMediaType = false,
  showCaption = false,
  showTitle = false,
  status = 'ready',
  onRetry = null,
  onSeeAll = null,
  onToggleWatchlist = null,
  savedKeys = null,
  showRank = false,
  skeletonCount = 4,
  showHairline = true,
  titleCase = false,
  titleStyle = null,
  seeAllLabel = 'See all',
  keyExtractor: customKeyExtractor = null,
  getItemMetaText = null,
  getItemRankBadge = null,
  getItemPosterOverlay = null,
  getItemPosterStyle = null,
  isItemDisabled = null,
  getItemAccessibilityLabel = null,
  bleed = false,
  style = null,
  contentContainerStyle = null,
  listRef = null,
  initialScrollIndex = null,
}) {
  const savedSet = useMemo(
    () => (savedKeys && savedKeys.length ? new Set(savedKeys) : EMPTY_SAVED_SET),
    [savedKeys],
  );
  const scrollX = useRef(new Animated.Value(0)).current;
  const internalListRef = useRef(null);
  const activeListRef = listRef || internalListRef;
  const handleScroll = useMemo(
    () =>
      Animated.event(
        [{ nativeEvent: { contentOffset: { x: scrollX } } }],
        { useNativeDriver: true },
      ),
    [scrollX],
  );

  const handleTitlePress = useCallback(
    (event) => {
      if (typeof onPress === 'function') {
        try {
          activeListRef.current?.scrollToOffset?.({ offset: 0, animated: true });
        } catch {
          // ignore
        }
        onPress(event);
      }
    },
    [onPress, activeListRef],
  );

  const renderItem = useCallback(
    ({ item, index }) => (
      <FocalRailItem
        item={item}
        index={index}
        scrollX={scrollX}
        step={FOCAL_STEP}
        cardWidth={FOCAL_CARD_W}
        cardHeight={FOCAL_CARD_H}
        colors={colors}
        typography={typography}
        radii={radii}
        showMediaType={showMediaType}
        showCaption={showCaption}
        showTitle={showTitle}
        showRank={showRank}
        onRemoveItem={onRemoveItem}
        onToggleWatchlist={onRemoveItem ? null : onToggleWatchlist}
        saved={savedSet.has(watchlistEntryKey(item))}
        onSelectItem={onSelectItem}
        getItemMetaText={getItemMetaText}
        getItemRankBadge={getItemRankBadge}
        getItemPosterOverlay={getItemPosterOverlay}
        getItemPosterStyle={getItemPosterStyle}
        isItemDisabled={isItemDisabled}
        getItemAccessibilityLabel={getItemAccessibilityLabel}
      />
    ),
    [
      scrollX,
      colors,
      typography,
      radii,
      showMediaType,
      showCaption,
      showTitle,
      showRank,
      onRemoveItem,
      onToggleWatchlist,
      savedSet,
      onSelectItem,
      getItemMetaText,
      getItemRankBadge,
      getItemPosterOverlay,
      getItemPosterStyle,
      isItemDisabled,
      getItemAccessibilityLabel,
    ],
  );

  const itemKeys = useMemo(
    () => buildRailItemKeys(data, customKeyExtractor),
    [data, customKeyExtractor],
  );

  const keyExtractor = useCallback(
    (item, index) => {
      if (itemKeys[index]) return itemKeys[index];
      if (customKeyExtractor) return String(customKeyExtractor(item, index));
      return `${item?.mediaType || 'movie'}-${item?.tmdbId ?? item?.id ?? index}`;
    },
    [itemKeys, customKeyExtractor],
  );

  const startPadding = bleed ? 24 : GRID_PAD;
  const getItemLayout = useCallback(
    (_data, index) => computeRailItemLayout(index, FOCAL_STEP, startPadding),
    [startPadding],
  );

  const handleScrollToIndexFailed = useCallback(
    (info) => {
      setTimeout(() => {
        activeListRef?.current?.scrollToIndex?.({ index: info.index, animated: false });
      }, 100);
    },
    [activeListRef],
  );

  const railBlockStyle = useMemo(
    () => [
      styles.railBlock,
      variant === 'inline' && styles.railBlockInline,
      bleed && styles.railBleed,
      style,
    ],
    [variant, bleed, style],
  );

  const railListStyle = useMemo(
    () => [styles.railList, bleed && styles.railListBleed, contentContainerStyle],
    [bleed, contentContainerStyle],
  );

  const isLoading = status === 'loading';
  const isError = status === 'error';
  const hasData = Boolean(data?.length);

  // A rail with nothing to say and nothing to report still says nothing.
  if (!isLoading && !isError && !hasData) return null;

  const trailing =
    headerRight ??
    (onSeeAll && hasData ? (
      <TouchableOpacity
        onPress={onSeeAll}
        accessibilityRole="button"
        accessibilityLabel={`See all ${title || ''}`}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        <Text style={[styles.seeAll, { color: GOLD_ACCENT, ...typography.labelSm }]}>
          {hugLabel(seeAllLabel)}
        </Text>
      </TouchableOpacity>
    ) : null);

  const hasHeader = Boolean(title || subtitle || icon || trailing);

  return (
    <View style={railBlockStyle}>
      {showHairline ? (
        <ProgrammeHairline style={[styles.railHairline, bleed && styles.railHairlineBleed]} />
      ) : null}
      {hasHeader ? (
        <View style={[styles.railHeaderRow, bleed && styles.railHeaderRowBleed]}>
          <View style={styles.railHeaderLeft}>
            {icon ? (
              <Ionicons name={icon} size={16} color={GOLD_ACCENT} style={styles.railIcon} />
            ) : null}
            <View style={styles.railTitleGroup}>
              {title ? (
                <Text
                  style={[
                    { color: colors.onSurface, ...typography.titleMd },
                    styles.railTitle,
                    titleStyle,
                    titleCase && styles.railTitleCase,
                  ]}
                  accessibilityRole={onPress ? 'button' : 'header'}
                  numberOfLines={2}
                  onPress={onPress ? handleTitlePress : undefined}
                  suppressHighlighting
                >
                  {title}
                </Text>
              ) : null}
              {subtitle ? (
                <Text
                  style={[
                    styles.railSubtitle,
                    { color: colors.onSurfaceVariant, ...typography.labelSm },
                  ]}
                  numberOfLines={1}
                >
                  {subtitle}
                </Text>
              ) : null}
            </View>
          </View>
          {onPress && sortMode ? (
            <TouchableOpacity
              style={styles.sortPill}
              onPress={handleTitlePress}
              activeOpacity={0.72}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={`Sort ${title || 'rail'} by ${sortMode === 'year' ? 'rating' : 'year'}. Currently sorted by ${sortMode === 'year' ? 'year' : 'rating'}`}
            >
              <Ionicons name="swap-vertical" size={11} color={GOLD_ACCENT} />
              <Text style={[styles.sortPillText, typography.labelSm]}>
                {sortMode === 'year' ? 'Year' : 'Rating'}
              </Text>
            </TouchableOpacity>
          ) : null}
          {trailing}
        </View>
      ) : null}

      {isLoading && !hasData ? (
        <View style={[bleed && styles.railSkeletonBleed]}>
          <ContentRailSkeleton posterCount={skeletonCount} />
        </View>
      ) : isError && !hasData ? (
        <View style={[styles.railErrorRow, bleed && styles.railErrorRowBleed]} accessibilityLiveRegion="polite">
          <Ionicons name="cloud-offline-outline" size={16} color={colors.onSurfaceVariant} />
          <Text
            style={[styles.railErrorText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}
            numberOfLines={2}
          >
            Couldn’t load this right now.
          </Text>
          {onRetry ? (
            <TouchableOpacity
              onPress={onRetry}
              accessibilityRole="button"
              accessibilityLabel={`Retry loading ${title || 'rail'}`}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={[styles.railRetry, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                {hugLabel('Retry')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <Animated.FlatList
          ref={activeListRef}
          data={data}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          getItemLayout={getItemLayout}
          initialScrollIndex={initialScrollIndex}
          onScrollToIndexFailed={handleScrollToIndexFailed}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={railListStyle}
          nestedScrollEnabled
          overScrollMode="never"
          decelerationRate="normal"
          onScroll={handleScroll}
          scrollEventThrottle={16}
          removeClippedSubviews={false}
          initialNumToRender={5}
          maxToRenderPerBatch={5}
          updateCellsBatchingPeriod={50}
          windowSize={5}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  railBlock: {
    marginTop: scale(26),
  },
  railBlockInline: {
    marginTop: scale(4),
  },
  railHairline: {
    marginHorizontal: GRID_PAD,
    marginBottom: scale(16),
  },
  railHeaderRow: {
    paddingHorizontal: GRID_PAD,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: scale(10),
    gap: 8,
  },
  railHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
  },
  railIcon: {
    marginTop: 1,
  },
  railTitleGroup: {
    flex: 1,
    gap: 2,
  },
  railTitle: {
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    fontSize: scale(13),
  },
  railSubtitle: {
    fontWeight: '600',
    letterSpacing: 0.2,
    fontSize: scale(11),
    opacity: 0.85,
  },
  railTitleCase: {
    textTransform: 'none',
    letterSpacing: 0.2,
    fontSize: scale(16),
    fontWeight: '700',
  },
  railList: {
    paddingLeft: GRID_PAD,
    paddingRight: Math.max(0, GRID_PAD + scale(18) - GRID_GAP),
    paddingVertical: scale(8),
  },
  focalCardWrap: {
    paddingVertical: scale(6),
  },
  seeAll: {
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: scale(8),
    paddingVertical: scale(3),
    borderRadius: 999,
    backgroundColor: 'rgba(212, 168, 83, 0.10)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(212, 168, 83, 0.30)',
  },
  sortPillText: {
    color: GOLD_ACCENT,
    fontSize: scale(10.5),
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  railErrorRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: scale(10),
    minHeight: 48,
    paddingVertical: scale(4),
    paddingHorizontal: GRID_PAD,
  },
  railErrorText: {
    flex: 1,
    fontWeight: '500',
  },
  railRetry: {
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  railBleed: {
    marginHorizontal: -24,
  },
  railHairlineBleed: {
    marginHorizontal: 24,
  },
  railHeaderRowBleed: {
    paddingHorizontal: 24,
  },
  railErrorRowBleed: {
    paddingHorizontal: 24,
  },
  railSkeletonBleed: {
    paddingHorizontal: 24,
  },
  railListBleed: {
    paddingLeft: 24,
    paddingRight: Math.max(0, 24 + scale(18) - GRID_GAP),
  },
});
