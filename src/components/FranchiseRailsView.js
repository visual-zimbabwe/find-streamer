import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useBottomNavScroll } from '../context/BottomNavVisibilityContext';
import {
  FRANCHISE_SIZE_OPTIONS,
  countActiveFindBadge,
  filterCollectionRows,
  getFranchiseTypeMeta,
  getLibraryCollectionIds,
  getRowsForIds,
  groupFranchiseRows,
  prepareFranchiseIndex,
  sortCollectionRows,
} from '../lib/collectionFilters';
import { FRANCHISE_GROUP_OPTIONS, FRANCHISE_TYPES } from '../lib/franchiseTaxonomy';
import { TMDB_GENRE_LABELS } from '../lib/homeFilters';
import {
  loadCollectionSearchQuery,
  loadFranchiseViewPrefs,
  loadPinnedCollectionIds,
  saveCollectionSearchQuery,
  saveFranchiseViewPrefs,
  savePinnedCollectionIds,
} from '../lib/collectionPrefsStorage';
import { watchlistEntryKey } from '../lib/watchlistModel';
import { scale, verticalScale } from '../utils/responsive';
import { GOLD_ACCENT, GRID_PAD } from '../theme/programme';
import { GridPosterCard } from './GridPosterCard';
import { FranchiseFastScroller } from './FranchiseFastScroller';
import { FranchiseFilterSheet } from './FranchiseFilterSheet';
import { SHEET_GRADIENTS, SheetSelectionSurface } from './StackBottomSheet';
import { HomeFeedSkeleton } from './SkeletonLoaders';

// Compact, poster-first card dimensions tuned for 3+ posters visible across screen
const POSTER_W = scale(108);
const POSTER_H = Math.round(POSTER_W * 1.5);
const POSTER_GAP = scale(10);
const POSTER_STEP = POSTER_W + POSTER_GAP;

// Exact deterministic row heights for O(1) FlatList getItemLayout
const HEADER_BAR_H = scale(48);
const RAIL_HEADER_H = scale(42);
const RAIL_VERTICAL_PAD = scale(14);
const RAIL_ROW_HEIGHT = RAIL_HEADER_H + POSTER_H + RAIL_VERTICAL_PAD;
const GROUP_SECTION_HEIGHT = scale(48);
const ACTIVE_BADGE_GRADIENT = ['#F2CF83', '#D4A853'];
const EXCLUDE_ACCENT = '#FF8A8A';

const PosterStripCard = memo(function PosterStripCard({
  item,
  index,
  saved,
  colors,
  typography,
  radii,
  onSelectItem,
  onToggleWatchlist,
}) {
  const handlePress = useCallback(() => {
    onSelectItem?.(item);
  }, [onSelectItem, item]);

  const cardStyle = useMemo(
    () => [styles.posterCardWrap, index > 0 && styles.posterCardGap],
    [index],
  );

  return (
    <View style={cardStyle}>
      <GridPosterCard
        item={item}
        colors={colors}
        typography={typography}
        radii={radii}
        posterSize="w342"
        showMediaType={false}
        showCaption={false}
        showTitle={false}
        showRating={false}
        saved={saved}
        onToggleWatchlist={onToggleWatchlist}
        onPress={onSelectItem ? handlePress : undefined}
        style={styles.posterCardSize}
        posterStyle={styles.posterImgSize}
      />
    </View>
  );
});

const FranchiseRowCard = memo(function FranchiseRowCard({
  row,
  inLibrary,
  isPinned,
  onTogglePin,
  onSaveCollection,
  onToggleWatchlist,
  savedKeys,
  colors,
  typography,
  radii,
  onSelectItem,
}) {
  const typeMeta = getFranchiseTypeMeta(row._type || row.franchiseType);

  const savedCount = useMemo(() => {
    if (!savedKeys || !row.items?.length) return 0;
    let n = 0;
    for (let i = 0; i < row.items.length; i++) {
      if (savedKeys.has(watchlistEntryKey(row.items[i]))) n += 1;
    }
    return n;
  }, [savedKeys, row.items]);

  const totalItems = row.items?.length || 0;
  const isFullySaved = totalItems > 0 && savedCount === totalItems;
  const isPartiallySaved = savedCount > 0 && !isFullySaved;

  const metaLine = useMemo(() => {
    const parts = [];
    if (totalItems > 0) parts.push(`${totalItems} films`);
    if (row.yearSpan) parts.push(row.yearSpan);
    const ratingNum = row._rating || 0;
    if (ratingNum > 0) parts.push(`★ ${ratingNum.toFixed(1)}`);
    return parts.join(' · ');
  }, [totalItems, row.yearSpan, row._rating]);

  const renderPoster = useCallback(
    ({ item, index }) => (
      <PosterStripCard
        item={item}
        index={index}
        saved={Boolean(savedKeys && savedKeys.has(watchlistEntryKey(item)))}
        colors={colors}
        typography={typography}
        radii={radii}
        onSelectItem={onSelectItem}
        onToggleWatchlist={onToggleWatchlist}
      />
    ),
    [savedKeys, colors, typography, radii, onSelectItem, onToggleWatchlist],
  );

  const posterKeyExtractor = useCallback(
    (item, idx) => `${item?.mediaType || 'movie'}-${item?.tmdbId ?? idx}`,
    [],
  );

  const getPosterLayout = useCallback(
    (_data, index) => ({
      length: POSTER_STEP,
      offset: POSTER_STEP * index,
      index,
    }),
    [],
  );

  return (
    <View style={styles.railRow}>
      {/* Compact single-block header: title + subtle type pill + meta + icon actions */}
      <View style={styles.railHeader}>
        <View style={styles.railTitleBlock}>
          <View style={styles.railTitleRow}>
            <Text
              style={[styles.railTitle, { color: colors.onSurface, ...typography.titleSm }]}
              numberOfLines={1}
            >
              {row.title}
            </Text>
            <View
              style={[
                styles.typeBadge,
                { backgroundColor: colors.surfaceContainerHigh, borderRadius: radii.sm },
              ]}
            >
              <Text style={[styles.typeBadgeText, { color: GOLD_ACCENT }]}>
                {typeMeta.label}
              </Text>
            </View>
          </View>
          {Boolean(metaLine) && (
            <Text
              style={[styles.railMeta, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
              numberOfLines={1}
            >
              {metaLine}
            </Text>
          )}
        </View>

        <View style={styles.railActions}>
          {onSaveCollection && (
            <TouchableOpacity
              style={[
                styles.iconActionBtn,
                isFullySaved && { backgroundColor: GOLD_ACCENT + '22' },
              ]}
              onPress={() => {
                Haptics.selectionAsync();
                onSaveCollection(row);
              }}
              activeOpacity={0.75}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={
                isFullySaved
                  ? `${row.title} saved in library`
                  : `Save all ${totalItems} films in ${row.title} to library`
              }
            >
              <Ionicons
                name={isFullySaved ? 'bookmark' : 'bookmark-outline'}
                size={16}
                color={isFullySaved || isPartiallySaved ? GOLD_ACCENT : colors.onSurfaceVariant}
              />
              {isPartiallySaved && (
                <Text style={[styles.partialCount, { color: GOLD_ACCENT }]}>
                  {savedCount}/{totalItems}
                </Text>
              )}
            </TouchableOpacity>
          )}

          {!inLibrary && (
            <TouchableOpacity
              style={[
                styles.iconActionBtn,
                isPinned && { backgroundColor: GOLD_ACCENT + '22' },
              ]}
              onPress={() => {
                Haptics.selectionAsync();
                onTogglePin(row.id);
              }}
              activeOpacity={0.75}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={isPinned ? `Unpin ${row.title}` : `Pin ${row.title}`}
            >
              <Ionicons
                name={isPinned ? 'pin' : 'pin-outline'}
                size={15}
                color={isPinned ? GOLD_ACCENT : colors.onSurfaceVariant}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Pure poster strip */}
      <FlatList
        horizontal
        data={row.items}
        renderItem={renderPoster}
        keyExtractor={posterKeyExtractor}
        getItemLayout={getPosterLayout}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.posterStripContent}
        nestedScrollEnabled
        overScrollMode="never"
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={3}
        removeClippedSubviews={Platform.OS === 'android'}
      />
    </View>
  );
});

const GroupSectionHeader = memo(function GroupSectionHeader({
  title,
  subtitle,
  count,
  colors,
  typography,
}) {
  return (
    <View style={styles.groupHeader}>
      <View style={styles.groupHeaderCopy}>
        <Text
          style={[styles.groupHeaderTitle, { color: GOLD_ACCENT, ...typography.titleSm }]}
          numberOfLines={1}
        >
          {title}
        </Text>
        {Boolean(subtitle) && (
          <Text
            style={[
              styles.groupHeaderSubtitle,
              { color: colors.onSurfaceVariant, ...typography.labelSm },
            ]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        )}
      </View>
      <Text style={[styles.groupHeaderCount, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        {count}
      </Text>
    </View>
  );
});

const ScopeAndBrowseSheet = memo(function ScopeAndBrowseSheet({
  visible,
  onClose,
  scope,
  onSelectScope,
  groupBy,
  onSelectGroupBy,
  catalogCount,
  libraryCount,
  pinnedCount,
  colors,
  typography,
  radii,
}) {
  const insets = useSafeAreaInsets();
  if (!visible) return null;

  const scopes = [
    { key: 'catalog', label: 'All Franchises', count: catalogCount, icon: 'albums-outline' },
    { key: 'library', label: 'In Your Library', count: libraryCount, icon: 'bookmark-outline' },
    { key: 'pinned', label: 'Pinned', count: pinnedCount, icon: 'pin-outline' },
  ];

  return (
    <Modal visible animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.scopeOverlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.scopeSheet,
            {
              backgroundColor: colors.surface,
              borderTopLeftRadius: radii.xl,
              borderTopRightRadius: radii.xl,
              paddingBottom: insets.bottom + 18,
            },
          ]}
        >
          <View style={styles.scopeHandle} />
          <Text style={[styles.scopeEyebrow, { color: GOLD_ACCENT, ...typography.labelSm }]}>
            View
          </Text>
          <View style={styles.scopeList}>
            {scopes.map((item) => {
              const active = scope === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  style={styles.scopeRow}
                  activeOpacity={0.75}
                  onPress={() => {
                    Haptics.selectionAsync();
                    onSelectScope(item.key);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  {active ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
                  <Ionicons
                    name={item.icon}
                    size={18}
                    color={active ? SHEET_GRADIENTS.selectedRow.iconColor : colors.onSurfaceVariant}
                  />
                  <Text
                    style={[
                      styles.scopeRowLabel,
                      {
                        color: active ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                        ...typography.bodyMd,
                        fontWeight: active ? '700' : '600',
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                  <Text
                    style={[
                      styles.scopeRowCount,
                      { color: active ? GOLD_ACCENT : colors.onSurfaceVariant, ...typography.labelSm },
                    ]}
                  >
                    {item.count.toLocaleString()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text
            style={[
              styles.scopeEyebrow,
              { color: GOLD_ACCENT, ...typography.labelSm, marginTop: scale(14) },
            ]}
          >
            Group By
          </Text>
          <View style={styles.groupPillRow}>
            {FRANCHISE_GROUP_OPTIONS.map((opt) => {
              const active = groupBy === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.groupModePill,
                    {
                      backgroundColor: active ? 'transparent' : colors.surfaceContainerHigh,
                      borderRadius: radii.full,
                    },
                  ]}
                  activeOpacity={0.78}
                  onPress={() => {
                    Haptics.selectionAsync();
                    onSelectGroupBy(opt.key);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  {active ? <SheetSelectionSurface variant="selectedPill" borderRadius={999} /> : null}
                  <Text
                    style={[
                      {
                        color: active ? SHEET_GRADIENTS.selectedPill.textColor : colors.onSurface,
                        ...typography.labelSm,
                        fontWeight: active ? '800' : '600',
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
});

const ActiveFilterPills = memo(function ActiveFilterPills({
  chips,
  onResetAll,
  colors,
  typography,
  radii,
}) {
  if (!chips.length) return null;

  return (
    <View style={styles.activeFiltersStrip}>
      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        data={chips}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.activeFiltersContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[
              styles.activeFilterPill,
              {
                backgroundColor: item.excluded
                  ? 'rgba(255, 138, 138, 0.16)'
                  : GOLD_ACCENT + '1F',
                borderRadius: radii.full,
              },
            ]}
            onPress={() => {
              Haptics.selectionAsync();
              item.onClear();
            }}
            accessibilityRole="button"
            accessibilityLabel={`Remove filter ${item.label}`}
          >
            <Text
              style={[
                styles.activeFilterPillText,
                { color: item.excluded ? EXCLUDE_ACCENT : GOLD_ACCENT, ...typography.labelSm },
              ]}
            >
              {item.label}
            </Text>
            <Ionicons
              name="close-circle"
              size={13}
              color={item.excluded ? EXCLUDE_ACCENT : GOLD_ACCENT}
            />
          </TouchableOpacity>
        )}
      />
      <TouchableOpacity
        onPress={() => {
          Haptics.selectionAsync();
          onResetAll();
        }}
        style={styles.resetAllLink}
        accessibilityRole="button"
        accessibilityLabel="Clear all active filters"
      >
        <Text style={[{ color: colors.onSurfaceVariant, ...typography.labelSm, fontWeight: '700' }]}>
          Clear
        </Text>
      </TouchableOpacity>
    </View>
  );
});

export function FranchiseRailsView({
  allRows = [],
  loading = false,
  error = null,
  onRetry,
  savedKeys,
  colors,
  typography,
  radii,
  onSelectItem,
  onToggleWatchlist,
  onSaveCollection,
  onHeaderScroll,
  onBack,
}) {
  const insets = useSafeAreaInsets();
  const listRef = useRef(null);
  const fastScrollerRef = useRef(null);
  const searchInputRef = useRef(null);
  const headerScrolledRef = useRef(false);
  const showScrollTopRef = useRef(false);

  const [scope, setScope] = useState('catalog'); // 'catalog' | 'library' | 'pinned'
  const [groupBy, setGroupBy] = useState('popular'); // 'popular' | 'type' | 'region' | 'az'
  const [sortMode, setSortMode] = useState('popular'); // 'popular' | 'rating' | 'az' | 'count' | 'newest'
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [includeGenreIds, setIncludeGenreIds] = useState([]);
  const [excludeGenreIds, setExcludeGenreIds] = useState([]);
  const [minRating, setMinRating] = useState('0');
  const [maxRating, setMaxRating] = useState('10.0');
  const [fromYear, setFromYear] = useState('');
  const [toYear, setToYear] = useState('');
  const [decadeFilters, setDecadeFilters] = useState([]);
  const [excludeDecadeFilters, setExcludeDecadeFilters] = useState([]);
  const [franchiseTypes, setFranchiseTypes] = useState([]);
  const [excludeFranchiseTypes, setExcludeFranchiseTypes] = useState([]);
  const [regions, setRegions] = useState([]);
  const [excludeRegions, setExcludeRegions] = useState([]);
  const [sizeFilters, setSizeFilters] = useState([]);
  const [excludeSizeFilters, setExcludeSizeFilters] = useState([]);
  const [pinnedIds, setPinnedIds] = useState([]);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [scopeSheetVisible, setScopeSheetVisible] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);

  // Load persisted search, pinned IDs, and view prefs
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [search, pinned, viewPrefs] = await Promise.all([
        loadCollectionSearchQuery(),
        loadPinnedCollectionIds(),
        loadFranchiseViewPrefs(),
      ]);
      if (cancelled) return;
      if (search) {
        setSearchQuery(search);
        setSearchOpen(true);
      }
      setPinnedIds(pinned);
      if (viewPrefs) {
        setScope(viewPrefs.scope);
        setGroupBy(viewPrefs.groupBy);
        setSortMode(viewPrefs.sortMode);
      }
      setPrefsLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!prefsLoaded) return;
    saveCollectionSearchQuery(searchQuery);
  }, [prefsLoaded, searchQuery]);

  useEffect(() => {
    if (!prefsLoaded) return;
    saveFranchiseViewPrefs({ scope, groupBy, sortMode });
  }, [prefsLoaded, scope, groupBy, sortMode]);

  // Pre-index rows once per dataset load for instant filtering/typing
  const indexedRows = useMemo(() => prepareFranchiseIndex(allRows), [allRows]);

  const libraryIds = useMemo(
    () => getLibraryCollectionIds(indexedRows, savedKeys || new Set(), watchlistEntryKey),
    [indexedRows, savedKeys],
  );

  const manualPinnedIds = useMemo(
    () => pinnedIds.filter((id) => !libraryIds.has(id)),
    [pinnedIds, libraryIds],
  );

  const scopedRows = useMemo(() => {
    if (scope === 'library') return getRowsForIds(indexedRows, libraryIds, sortMode);
    if (scope === 'pinned') return getRowsForIds(indexedRows, manualPinnedIds, sortMode);
    return indexedRows;
  }, [indexedRows, scope, libraryIds, manualPinnedIds, sortMode]);

  const filteredRows = useMemo(() => {
    const filtered = filterCollectionRows(scopedRows, {
      searchQuery,
      includeGenreIds,
      excludeGenreIds,
      minRating,
      maxRating,
      fromYear,
      toYear,
      decadeFilters,
      excludeDecadeFilters,
      franchiseTypes,
      excludeFranchiseTypes,
      regions,
      excludeRegions,
      sizeFilters,
      excludeSizeFilters,
    });
    return sortCollectionRows(filtered, sortMode);
  }, [
    scopedRows,
    searchQuery,
    includeGenreIds,
    excludeGenreIds,
    minRating,
    maxRating,
    fromYear,
    toYear,
    decadeFilters,
    excludeDecadeFilters,
    franchiseTypes,
    excludeFranchiseTypes,
    regions,
    excludeRegions,
    sizeFilters,
    excludeSizeFilters,
    sortMode,
  ]);

  // Flatten grouped sections into a single FlatList array with exact O(1) layout offsets
  const { flatData, itemLayouts, sectionStops, totalContentHeight } = useMemo(() => {
    const sections = groupFranchiseRows(filteredRows, groupBy);
    const items = [];
    const layouts = [];
    const stops = [];
    let offset = 0;

    for (const section of sections) {
      const hasSectionHeader = groupBy !== 'popular' && Boolean(section.title);
      if (hasSectionHeader) {
        stops.push({
          key: section.key,
          label: section.title,
          shortLabel: section.shortJumpKey,
          detail: `${section.count} ${section.count === 1 ? 'franchise' : 'franchises'}`,
          offset,
        });
        items.push({
          _itemType: 'section',
          _key: section.key,
          title: section.title,
          subtitle: section.subtitle,
          count: section.count,
        });
        layouts.push({ length: GROUP_SECTION_HEIGHT, offset, index: layouts.length });
        offset += GROUP_SECTION_HEIGHT;
      }

      for (const row of section.data) {
        items.push({
          _itemType: 'rail',
          _key: `rail-${row.id}`,
          row,
        });
        layouts.push({ length: RAIL_ROW_HEIGHT, offset, index: layouts.length });
        offset += RAIL_ROW_HEIGHT;
      }
    }

    return {
      flatData: items,
      itemLayouts: layouts,
      sectionStops: stops,
      totalContentHeight: offset,
    };
  }, [filteredRows, groupBy]);

  const activeFilterCount = useMemo(
    () =>
      countActiveFindBadge({
        includeGenreIds,
        excludeGenreIds,
        minRating,
        maxRating,
        fromYear,
        toYear,
        decadeFilters,
        excludeDecadeFilters,
        franchiseTypes,
        excludeFranchiseTypes,
        regions,
        excludeRegions,
        sizeFilters,
        excludeSizeFilters,
      }),
    [
      includeGenreIds,
      excludeGenreIds,
      minRating,
      maxRating,
      fromYear,
      toYear,
      decadeFilters,
      excludeDecadeFilters,
      franchiseTypes,
      excludeFranchiseTypes,
      regions,
      excludeRegions,
      sizeFilters,
      excludeSizeFilters,
    ],
  );

  // Build tiny dismissible active-filter chips (empty when idle -> 0px)
  const activeFilterChips = useMemo(() => {
    const chips = [];
    for (const t of franchiseTypes) {
      const meta = FRANCHISE_TYPES.find((x) => x.key === t);
      chips.push({
        key: `type-${t}`,
        label: meta?.label || t,
        onClear: () => setFranchiseTypes((prev) => prev.filter((x) => x !== t)),
      });
    }
    for (const t of excludeFranchiseTypes) {
      const meta = FRANCHISE_TYPES.find((x) => x.key === t);
      chips.push({
        key: `exc-type-${t}`,
        label: `No ${meta?.label || t}`,
        excluded: true,
        onClear: () => setExcludeFranchiseTypes((prev) => prev.filter((x) => x !== t)),
      });
    }
    for (const r of regions) {
      chips.push({
        key: `region-${r}`,
        label: r,
        onClear: () => setRegions((prev) => prev.filter((x) => x !== r)),
      });
    }
    for (const r of excludeRegions) {
      chips.push({
        key: `exc-region-${r}`,
        label: `No ${r}`,
        excluded: true,
        onClear: () => setExcludeRegions((prev) => prev.filter((x) => x !== r)),
      });
    }
    for (const id of includeGenreIds) {
      chips.push({
        key: `inc-genre-${id}`,
        label: TMDB_GENRE_LABELS[id] || `Genre ${id}`,
        onClear: () => setIncludeGenreIds((prev) => prev.filter((x) => x !== id)),
      });
    }
    for (const id of excludeGenreIds) {
      chips.push({
        key: `exc-genre-${id}`,
        label: `No ${TMDB_GENRE_LABELS[id] || id}`,
        excluded: true,
        onClear: () => setExcludeGenreIds((prev) => prev.filter((x) => x !== id)),
      });
    }
    const lo = parseFloat(minRating) || 0;
    const hi = parseFloat(maxRating) || 10;
    if (lo > 0 || hi < 10) {
      const label = lo > 0 && hi < 10 ? `★ ${lo.toFixed(1)}–${hi.toFixed(1)}` : lo > 0 ? `★ ${lo.toFixed(1)}+` : `★ ≤${hi.toFixed(1)}`;
      chips.push({
        key: 'rating',
        label,
        onClear: () => {
          setMinRating('0');
          setMaxRating('10.0');
        },
      });
    }
    if (fromYear || toYear) {
      const label = fromYear && toYear ? (fromYear === toYear ? fromYear : `${fromYear}–${toYear}`) : fromYear ? `From ${fromYear}` : `Up to ${toYear}`;
      chips.push({
        key: 'year-range',
        label,
        onClear: () => {
          setFromYear('');
          setToYear('');
        },
      });
    }
    for (const d of decadeFilters) {
      chips.push({
        key: `decade-${d}`,
        label: d,
        onClear: () => setDecadeFilters((prev) => prev.filter((x) => x !== d)),
      });
    }
    for (const d of excludeDecadeFilters) {
      chips.push({
        key: `exc-decade-${d}`,
        label: `No ${d}`,
        excluded: true,
        onClear: () => setExcludeDecadeFilters((prev) => prev.filter((x) => x !== d)),
      });
    }
    for (const s of sizeFilters) {
      const opt = FRANCHISE_SIZE_OPTIONS.find((x) => x.key === s);
      chips.push({
        key: `size-${s}`,
        label: opt?.label || s,
        onClear: () => setSizeFilters((prev) => prev.filter((x) => x !== s)),
      });
    }
    for (const s of excludeSizeFilters) {
      const opt = FRANCHISE_SIZE_OPTIONS.find((x) => x.key === s);
      chips.push({
        key: `exc-size-${s}`,
        label: `No ${opt?.label || s}`,
        excluded: true,
        onClear: () => setExcludeSizeFilters((prev) => prev.filter((x) => x !== s)),
      });
    }
    return chips;
  }, [
    franchiseTypes,
    excludeFranchiseTypes,
    regions,
    excludeRegions,
    includeGenreIds,
    excludeGenreIds,
    minRating,
    maxRating,
    fromYear,
    toYear,
    decadeFilters,
    excludeDecadeFilters,
    sizeFilters,
    excludeSizeFilters,
  ]);

  const handleResetFilters = useCallback(() => {
    setIncludeGenreIds([]);
    setExcludeGenreIds([]);
    setMinRating('0');
    setMaxRating('10.0');
    setFromYear('');
    setToYear('');
    setDecadeFilters([]);
    setExcludeDecadeFilters([]);
    setFranchiseTypes([]);
    setExcludeFranchiseTypes([]);
    setRegions([]);
    setExcludeRegions([]);
    setSizeFilters([]);
    setExcludeSizeFilters([]);
    setSearchQuery('');
    setSearchOpen(false);
  }, []);

  const handleTogglePin = useCallback(
    (rowId) => {
      if (libraryIds.has(rowId)) return;
      setPinnedIds((prev) => {
        const next = prev.includes(rowId) ? prev.filter((id) => id !== rowId) : [...prev, rowId];
        savePinnedCollectionIds(next);
        return next;
      });
    },
    [libraryIds],
  );

  const handleToggleType = useCallback((key) => {
    setFranchiseTypes((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key],
    );
  }, []);

  const handleToggleRegion = useCallback((key) => {
    setRegions((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key],
    );
  }, []);

  const handleToggleSize = useCallback((key) => {
    setSizeFilters((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key],
    );
  }, []);

  const handleToggleDecade = useCallback((key) => {
    setDecadeFilters((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key],
    );
  }, []);

  const handleOpenSearch = useCallback(() => {
    Haptics.selectionAsync();
    setSearchOpen(true);
    setTimeout(() => searchInputRef.current?.focus?.(), 40);
  }, []);

  const handleCloseSearch = useCallback(() => {
    Haptics.selectionAsync();
    setSearchQuery('');
    setSearchOpen(false);
  }, []);

  const handleScrubToOffset = useCallback((offset) => {
    listRef.current?.scrollToOffset?.({ offset: Math.max(0, offset), animated: false });
  }, []);

  const handleScrollToTop = useCallback(() => {
    Haptics.selectionAsync();
    listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
  }, []);

  const getPreviewForRatio = useCallback(
    (ratio) => {
      if (!filteredRows.length) return null;
      const idx = Math.min(filteredRows.length - 1, Math.max(0, Math.floor(ratio * filteredRows.length)));
      const row = filteredRows[idx];
      if (!row) return null;
      return {
        title: row.title,
        subtitle: `#${idx + 1} of ${filteredRows.length}`,
      };
    },
    [filteredRows],
  );

  // Scroll to top when filter/sort/group changes
  useEffect(() => {
    listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
    fastScrollerRef.current?.setScrollProgress?.(0);
  }, [
    scope,
    groupBy,
    sortMode,
    searchQuery,
    includeGenreIds,
    excludeGenreIds,
    minRating,
    maxRating,
    fromYear,
    toYear,
    decadeFilters,
    excludeDecadeFilters,
    franchiseTypes,
    excludeFranchiseTypes,
    regions,
    excludeRegions,
    sizeFilters,
    excludeSizeFilters,
  ]);

  const bottomNavScroll = useBottomNavScroll((event) => {
    const y = event?.nativeEvent?.contentOffset?.y ?? 0;
    const scrolled = y > 18;
    if (scrolled !== headerScrolledRef.current) {
      headerScrolledRef.current = scrolled;
      setHeaderScrolled(scrolled);
    }
    const nextShowScrollTop = y > 500;
    if (nextShowScrollTop !== showScrollTopRef.current) {
      showScrollTopRef.current = nextShowScrollTop;
      setShowScrollTop(nextShowScrollTop);
    }
    if (totalContentHeight > 0) {
      fastScrollerRef.current?.setScrollProgress?.(Math.max(0, Math.min(1, y / totalContentHeight)));
    }
    onHeaderScroll?.(event);
  });

  const getItemLayout = useCallback(
    (_data, index) => itemLayouts[index] || { length: RAIL_ROW_HEIGHT, offset: index * RAIL_ROW_HEIGHT, index },
    [itemLayouts],
  );

  const keyExtractor = useCallback((item) => item._key, []);

  const renderItem = useCallback(
    ({ item }) => {
      if (item._itemType === 'section') {
        return (
          <GroupSectionHeader
            title={item.title}
            subtitle={item.subtitle}
            count={item.count}
            colors={colors}
            typography={typography}
          />
        );
      }

      const row = item.row;
      return (
        <FranchiseRowCard
          row={row}
          inLibrary={libraryIds.has(row.id)}
          isPinned={pinnedIds.includes(row.id)}
          onTogglePin={handleTogglePin}
          onSaveCollection={onSaveCollection}
          onToggleWatchlist={onToggleWatchlist}
          savedKeys={savedKeys}
          colors={colors}
          typography={typography}
          radii={radii}
          onSelectItem={onSelectItem}
        />
      );
    },
    [
      colors,
      typography,
      radii,
      libraryIds,
      pinnedIds,
      handleTogglePin,
      onSaveCollection,
      onToggleWatchlist,
      savedKeys,
      onSelectItem,
    ],
  );

  const renderEmpty = useCallback(() => {
    if (loading) {
      return (
        <View style={styles.statePanel}>
          <HomeFeedSkeleton />
          <Text style={[styles.stateText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
            Loading franchises…
          </Text>
        </View>
      );
    }

    if (error) {
      return (
        <TouchableOpacity
          style={styles.statePanel}
          onPress={onRetry}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Retry loading franchises"
        >
          <Ionicons name="refresh-outline" size={24} color={GOLD_ACCENT} />
          <Text style={[styles.stateText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
            Franchises could not load. Tap to retry.
          </Text>
        </TouchableOpacity>
      );
    }

    const emptyTitle =
      scope === 'library'
        ? 'No franchises in your library yet'
        : scope === 'pinned'
          ? 'No pinned franchises yet'
          : 'No matching franchises';

    const emptyCopy =
      scope === 'library'
        ? 'Save any franchise movie to see its full saga here.'
        : scope === 'pinned'
          ? 'Tap the pin icon on any franchise to keep it handy.'
          : 'Try clearing your search or adjusting your filters.';

    return (
      <View style={styles.statePanel}>
        <Ionicons name="albums-outline" size={28} color={GOLD_ACCENT} />
        <Text style={[styles.stateText, { color: colors.onSurface, ...typography.titleMd }]}>
          {emptyTitle}
        </Text>
        <Text style={[{ color: colors.onSurfaceVariant, ...typography.bodyMd, textAlign: 'center' }]}>
          {emptyCopy}
        </Text>
        {(activeFilterCount > 0 || Boolean(searchQuery.trim())) && (
          <TouchableOpacity
            style={[styles.resetEmptyBtn, { backgroundColor: GOLD_ACCENT + '22', borderRadius: radii.full }]}
            onPress={handleResetFilters}
          >
            <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '800' }]}>
              Reset Filters
            </Text>
          </TouchableOpacity>
        )}
        {scope !== 'catalog' && (
          <TouchableOpacity
            style={[styles.resetEmptyBtn, { backgroundColor: colors.surfaceContainerHigh, borderRadius: radii.full }]}
            onPress={() => setScope('catalog')}
          >
            <Text style={[{ color: colors.onSurface, ...typography.labelSm, fontWeight: '700' }]}>
              Browse All Franchises
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }, [
    loading,
    error,
    onRetry,
    scope,
    activeFilterCount,
    searchQuery,
    handleResetFilters,
    colors,
    typography,
    radii,
  ]);

  const scopeTitle =
    scope === 'library' ? 'Library' : scope === 'pinned' ? 'Pinned' : 'Franchises';

  const headerTopOffset = insets.top + HEADER_BAR_H + (activeFilterChips.length > 0 ? scale(36) : 0);

  return (
    <View style={styles.root}>
      {/* Poster-first main list */}
      <FlatList
        ref={listRef}
        data={flatData}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        getItemLayout={getItemLayout}
        ListEmptyComponent={renderEmpty}
        style={styles.list}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: headerTopOffset + scale(6),
            paddingBottom: insets.bottom + scale(110),
          },
          flatData.length === 0 && styles.listContentEmpty,
        ]}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={Platform.OS === 'android'}
        initialNumToRender={5}
        maxToRenderPerBatch={6}
        updateCellsBatchingPeriod={30}
        windowSize={5}
        scrollEventThrottle={16}
        {...bottomNavScroll}
      />

      {/* Ultra-compact ~48px floating header */}
      <View style={[styles.headerOverlay, { paddingTop: insets.top }]} pointerEvents="box-none">
        {headerScrolled && (
          Platform.OS === 'ios' ? (
            <BlurView
              intensity={72}
              tint="dark"
              style={StyleSheet.absoluteFillObject}
              experimentalBlurMethod="dimezisBlurView"
            />
          ) : (
            <View
              style={[
                StyleSheet.absoluteFillObject,
                { backgroundColor: (colors.background || '#0D0D10') + 'EB' },
              ]}
            />
          )
        )}

        <View style={styles.headerBar}>
          {searchOpen ? (
            <View
              style={[
                styles.inlineSearchWrap,
                { backgroundColor: colors.surfaceContainerHigh, borderRadius: radii.full },
              ]}
            >
              <Ionicons name="search-outline" size={16} color={GOLD_ACCENT} />
              <TextInput
                ref={searchInputRef}
                style={[styles.inlineSearchInput, { color: colors.onSurface, ...typography.bodyMd }]}
                placeholder="Search franchises & films…"
                placeholderTextColor={colors.onSurfaceVariant}
                selectionColor={GOLD_ACCENT}
                cursorColor={GOLD_ACCENT}
                underlineColorAndroid="transparent"
                textAlignVertical="center"
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel="Search franchises"
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => setSearchQuery('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search query"
                >
                  <Ionicons name="close-circle" size={17} color={colors.onSurfaceVariant} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={handleCloseSearch}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.cancelSearchBtn}
                accessibilityRole="button"
                accessibilityLabel="Close search"
              >
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700' }]}>
                  Done
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.headerLeft}>
                {onBack ? (
                  <TouchableOpacity
                    onPress={() => {
                      Haptics.selectionAsync();
                      onBack();
                    }}
                    style={styles.backButton}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Go back"
                  >
                    <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  style={styles.titleSwitcher}
                  activeOpacity={0.75}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setScopeSheetVisible(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${scopeTitle}, tap to switch view or grouping`}
                >
                  <Text
                    style={[styles.titleText, { color: colors.onSurface, ...typography.titleMd }]}
                    numberOfLines={1}
                  >
                    {scopeTitle}
                  </Text>
                  <Ionicons name="chevron-down" size={15} color={GOLD_ACCENT} />
                  {groupBy !== 'popular' && (
                    <Text style={[styles.modeHint, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
                      · {FRANCHISE_GROUP_OPTIONS.find((g) => g.key === groupBy)?.label}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>

              <View style={styles.headerRight}>
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={handleOpenSearch}
                  activeOpacity={0.75}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Search franchises"
                >
                  <Ionicons name="search-outline" size={20} color={colors.onSurface} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setFilterSheetVisible(true);
                  }}
                  activeOpacity={0.75}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    activeFilterCount > 0
                      ? `Filter franchises, ${activeFilterCount} active`
                      : 'Filter franchises'
                  }
                >
                  <Ionicons
                    name="options-outline"
                    size={20}
                    color={activeFilterCount > 0 ? GOLD_ACCENT : colors.onSurface}
                  />
                  {activeFilterCount > 0 && (
                    <LinearGradient
                      colors={ACTIVE_BADGE_GRADIENT}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.filterBadge}
                    >
                      <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
                    </LinearGradient>
                  )}
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>

        {/* Active filter pills: 0px when idle */}
        <ActiveFilterPills
          chips={activeFilterChips}
          onResetAll={handleResetFilters}
          colors={colors}
          typography={typography}
          radii={radii}
        />
      </View>

      {/* Right-edge fast-scroll scrubber */}
      <FranchiseFastScroller
        ref={fastScrollerRef}
        mode={sectionStops.length >= 2 ? 'stops' : 'continuous'}
        stops={sectionStops}
        maxScrollOffset={Math.max(0, totalContentHeight - 400)}
        totalCount={filteredRows.length}
        getPreviewForRatio={getPreviewForRatio}
        onScrubToOffset={handleScrubToOffset}
        topInset={headerTopOffset}
        bottomInset={insets.bottom}
        colors={colors}
        typography={typography}
        radii={radii}
      />

      {/* Minimal tap-to-top button when scrolled */}
      {showScrollTop && (
        <TouchableOpacity
          style={[
            styles.scrollTopBtn,
            {
              bottom: insets.bottom + verticalScale(72),
              backgroundColor: colors.surfaceContainerHigh,
            },
          ]}
          onPress={handleScrollToTop}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Scroll to top of franchises"
        >
          <Ionicons name="arrow-up" size={18} color={GOLD_ACCENT} />
        </TouchableOpacity>
      )}

      {/* Low-footprint Scope & Group Switcher */}
      <ScopeAndBrowseSheet
        visible={scopeSheetVisible}
        onClose={() => setScopeSheetVisible(false)}
        scope={scope}
        onSelectScope={setScope}
        groupBy={groupBy}
        onSelectGroupBy={setGroupBy}
        catalogCount={indexedRows.length}
        libraryCount={libraryIds.size}
        pinnedCount={manualPinnedIds.length}
        colors={colors}
        typography={typography}
        radii={radii}
      />

      {/* Discover-parity Filter & Explore Sheet */}
      <FranchiseFilterSheet
        visible={filterSheetVisible}
        onClose={() => setFilterSheetVisible(false)}
        colors={colors}
        typography={typography}
        radii={radii}
        allRows={scopedRows}
        resultCount={filteredRows.length}
        sortMode={sortMode}
        onSortModeChange={setSortMode}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        includeGenreIds={includeGenreIds}
        excludeGenreIds={excludeGenreIds}
        onGenresChange={(inc, exc) => {
          setIncludeGenreIds(inc);
          setExcludeGenreIds(exc);
        }}
        minRating={minRating}
        maxRating={maxRating}
        onRatingChange={(lo, hi) => {
          setMinRating(lo);
          setMaxRating(hi);
        }}
        fromYear={fromYear}
        toYear={toYear}
        onYearRangeChange={(from, to) => {
          setFromYear(from);
          setToYear(to);
        }}
        decadeFilters={decadeFilters}
        excludeDecadeFilters={excludeDecadeFilters}
        onDecadeFiltersChange={(inc, exc) => {
          setDecadeFilters(inc);
          setExcludeDecadeFilters(exc);
        }}
        onToggleDecadeFilter={handleToggleDecade}
        franchiseTypes={franchiseTypes}
        excludeFranchiseTypes={excludeFranchiseTypes}
        onFranchiseTypesChange={(inc, exc) => {
          setFranchiseTypes(inc);
          setExcludeFranchiseTypes(exc);
        }}
        onToggleFranchiseType={handleToggleType}
        regions={regions}
        excludeRegions={excludeRegions}
        onRegionsChange={(inc, exc) => {
          setRegions(inc);
          setExcludeRegions(exc);
        }}
        onToggleRegion={handleToggleRegion}
        sizeFilters={sizeFilters}
        excludeSizeFilters={excludeSizeFilters}
        onSizeFiltersChange={(inc, exc) => {
          setSizeFilters(inc);
          setExcludeSizeFilters(exc);
        }}
        onToggleSizeFilter={handleToggleSize}
        activeFilterCount={activeFilterCount}
        onResetAll={handleResetFilters}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingTop: 0,
  },
  listContentEmpty: {
    flexGrow: 1,
  },
  headerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    elevation: 30,
  },
  headerBar: {
    height: HEADER_BAR_H,
    paddingHorizontal: GRID_PAD,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 6,
  },
  backButton: {
    width: scale(32),
    height: scale(32),
    marginLeft: -scale(8),
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleSwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
  },
  titleText: {
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  modeHint: {
    fontWeight: '600',
    marginLeft: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(14),
  },
  headerIconBtn: {
    width: scale(34),
    height: scale(34),
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  filterBadge: {
    position: 'absolute',
    top: 2,
    right: 0,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterBadgeText: {
    color: '#0C0C0E',
    fontSize: 9.5,
    fontWeight: '900',
  },
  inlineSearchWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: scale(38),
    paddingHorizontal: 12,
    gap: 8,
  },
  inlineSearchInput: {
    flex: 1,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  cancelSearchBtn: {
    paddingLeft: 4,
  },
  activeFiltersStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scale(34),
    paddingHorizontal: GRID_PAD,
    gap: 8,
  },
  activeFiltersContent: {
    gap: 6,
    alignItems: 'center',
  },
  activeFilterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  activeFilterPillText: {
    fontSize: scale(11),
    fontWeight: '700',
  },
  resetAllLink: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  groupHeader: {
    height: GROUP_SECTION_HEIGHT,
    paddingHorizontal: GRID_PAD,
    paddingRight: scale(32),
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingBottom: scale(6),
    gap: 8,
  },
  groupHeaderCopy: {
    flex: 1,
    gap: 1,
  },
  groupHeaderTitle: {
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  groupHeaderSubtitle: {
    fontSize: scale(11),
  },
  groupHeaderCount: {
    fontWeight: '700',
  },
  railRow: {
    height: RAIL_ROW_HEIGHT,
    paddingBottom: RAIL_VERTICAL_PAD,
  },
  railHeader: {
    height: RAIL_HEADER_H,
    paddingHorizontal: GRID_PAD,
    paddingRight: scale(30),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  railTitleBlock: {
    flex: 1,
    gap: 1,
  },
  railTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  railTitle: {
    fontWeight: '700',
    flexShrink: 1,
  },
  typeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  typeBadgeText: {
    fontSize: scale(9.5),
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  railMeta: {
    fontSize: scale(11),
    opacity: 0.82,
  },
  railActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 999,
  },
  partialCount: {
    fontSize: scale(10),
    fontWeight: '800',
  },
  posterStripContent: {
    paddingLeft: GRID_PAD,
    paddingRight: scale(34),
  },
  posterCardWrap: {
    width: POSTER_W,
  },
  posterCardGap: {
    marginLeft: POSTER_GAP,
  },
  posterCardSize: {
    width: POSTER_W,
  },
  posterImgSize: {
    width: POSTER_W,
    height: POSTER_H,
  },
  scrollTopBtn: {
    position: 'absolute',
    right: scale(32),
    width: scale(38),
    height: scale(38),
    borderRadius: scale(19),
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 8,
    zIndex: 34,
  },
  scopeOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  scopeSheet: {
    width: '100%',
    paddingTop: 10,
    paddingHorizontal: scale(20),
  },
  scopeHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignSelf: 'center',
    marginBottom: scale(14),
  },
  scopeEyebrow: {
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: scale(8),
  },
  scopeList: {
    gap: 4,
  },
  scopeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    gap: 10,
    overflow: 'hidden',
  },
  scopeRowLabel: {
    flex: 1,
  },
  scopeRowCount: {
    fontWeight: '700',
  },
  groupPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  groupModePill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    overflow: 'hidden',
  },
  statePanel: {
    alignItems: 'center',
    gap: 10,
    justifyContent: 'center',
    marginHorizontal: GRID_PAD,
    marginTop: 40,
    minHeight: 160,
    paddingHorizontal: 22,
  },
  stateText: {
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'center',
  },
  resetEmptyBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginTop: 4,
  },
});
