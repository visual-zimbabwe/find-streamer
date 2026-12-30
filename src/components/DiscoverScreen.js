import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  Animated,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  TextInput,
  FlatList,
  Keyboard,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { watchlistEntryKey } from '../lib/watchlistModel';
import { useBottomNavScroll, useBottomNavVisibility } from '../context/BottomNavVisibilityContext';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { ScrollToTopButton } from './ScrollToTopButton';
import { EmptyState } from './EmptyState';
import {
  ResultsSkeleton,
  GenreChipSkeleton,
  LoadMoreSkeleton,
  PickerListSkeleton,
  SkeletonBlock,
} from './SkeletonLoaders';
import { resolveLanguageLabel } from '../lib/languages';
import {
  REGION_QUICK_PICK_FILTERS,
  VIBE_QUICK_PICK_FILTERS,
  isSmartFilterApplicableToMediaType,
} from '../lib/smartFilters';
import {
  buildPickerSections,
  pushRecent,
  POPULAR_LANGUAGE_CODES,
  POPULAR_COUNTRY_CODES,
  ITEM_HEIGHT as PICKER_ITEM_HEIGHT,
} from '../lib/discoverPickerSections';
import {
  loadRecentLanguageCodes,
  saveRecentLanguageCodes,
  loadRecentCountryCodes,
  saveRecentCountryCodes,
} from '../lib/discoverRecentsStorage';
import {
  GENRE_STATE,
  genreStateFor,
  smartTagStateFor,
  languageStateFor,
  airingStateFor,
  reduceTriState,
} from '../lib/genreTriState';
import {
  RATING_MIN,
  RATING_MAX,
  RATING_STEP,
  YEAR_MIN,
  yearMax,
  RUNTIME_MIN,
  RUNTIME_MAX,
  RUNTIME_STEP,
  ratingLowFromFilters,
  ratingHighFromFilters,
  ratingFiltersFromRange,
  yearLowFromFilters,
  yearHighFromFilters,
  yearFiltersFromRange,
  runtimeLowFromFilters,
  runtimeHighFromFilters,
  runtimeFiltersFromRange,
  formatRatingRange,
  formatYearRange,
  formatRuntimeRange,
  formatSeasonsRange,
  formatSeasonsCountLabel,
  formatTvStatus,
  RATING_DISTRIBUTION,
  YEAR_DISTRIBUTION,
} from '../lib/discoverRanges';
import { RatingFilterControl } from './RatingFilterControl';
import { YearFilterControl } from './YearFilterControl';
import { RuntimeFilterControl } from './RuntimeFilterControl';
import { SeasonsFilterControl } from './SeasonsFilterControl';
import { TvStatusFilterControl } from './TvStatusFilterControl';
import { shouldPrefetchNextPage } from '../lib/discoverPagination';
import { hugLabel } from '../utils/labelText';
import { scale } from '../utils/responsive';
import { GOLD_ACCENT, GOLD_DIM, GRID_PAD, GRID_GAP, FADE_MS, GRID_COL_W } from '../theme/programme';
import { ProgrammeSectionHeader } from './ProgrammeSectionHeader';
import { ProgrammeHairline } from './ProgrammeHairline';
import { GridPosterCard } from './GridPosterCard';
import { useBottomSheet } from './StackBottomSheet';
import { DiscoverStreamingSheet } from './DiscoverStreamingSheet';
import {
  getActiveServiceKeys,
  getServiceLabel,
  isAllServicesSelected,
  loadWhereToWatchPrefs,
  saveWhereToWatchPrefs,
  subscribeWhereToWatchPrefs,
} from '../lib/whereToWatch';

// ─── Sort Options (media-type-aware) ──────────────────────────────────────────
const SORT_OPTIONS_MOVIE = [
  { value: 'popularity.desc', label: 'Most Popular' },
  { value: 'vote_average.desc', label: 'Highest Rated' },
  { value: 'primary_release_date.desc', label: 'Newest First' },
  { value: 'primary_release_date.asc', label: 'Oldest First' },
  { value: 'revenue.desc', label: 'Most Revenue' },
];

const SORT_OPTIONS_TV = [
  { value: 'popularity.desc', label: 'Most Popular' },
  { value: 'vote_average.desc', label: 'Highest Rated' },
  { value: 'first_air_date.desc', label: 'Newest First' },
  { value: 'first_air_date.asc', label: 'Oldest First' },
];

const AIR_DATE_SORT_OPTION = { value: 'air_date.asc', label: 'Air Date' };

// Default Quick Pick languages when the user's Highly Recommend list is empty,
// ensuring English, French, and Danish are always one tap/hold away.
const DEFAULT_QUICK_PICK_LANGUAGE_CODES = ['en', 'fr', 'da'];
const DOCUMENTARY_GENRE_ID = 99;
const ACTIVE_GOLD_GRADIENT = ['#ECCB7D', '#D4A853', '#B5842D'];
const ACTIVE_GOLD_INK = '#110E08';
const PICKER_ROW_GRADIENT = ['rgba(212, 168, 83, 0.22)', 'rgba(212, 168, 83, 0.04)'];
const EXCLUDED_CHIP_BG = 'rgba(217, 107, 107, 0.14)';
const EXCLUDED_CHIP_BORDER = 'rgba(217, 107, 107, 0.48)';
const EXCLUDED_CHIP_TEXT = '#E6A8A8';
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };
const HORIZONTAL_GRADIENT_END = { x: 1, y: 0 };
const COUNTRY_SCOPED_SMART_TAG_KEYS = new Set(
  REGION_QUICK_PICK_FILTERS.filter(
    (f) => Array.isArray(f.originCountries) && f.originCountries.length > 0,
  ).map((f) => f.key),
);
const discoverKeyExtractor = (item) => `${item.tmdbId}-${item.mediaType}`;

// Resolve an ISO 639-1 code to a human label using the TMDB language list the vm
// already loads; falls back to the resolved language name before that list arrives.
function labelForLanguageCode(code, languages) {
  const match = Array.isArray(languages) ? languages.find((l) => l.code === code) : null;
  return match?.label || resolveLanguageLabel(code);
}

function buildMultiLabel(items, selectedCodes, emptyLabel, noun) {
  if (!selectedCodes.length) return emptyLabel;

  const labels = selectedCodes
    .map((code) => items.find((item) => item.code === code)?.label || code)
    .filter(Boolean);

  if (labels.length <= 2) return labels.join(', ');
  return `${labels.slice(0, 2).join(', ')} +${labels.length - 2} ${noun}`;
}

function FilterDivider() {
  return <ProgrammeHairline style={styles.filterHairline} />;
}

const MediaTypeTabs = React.memo(function MediaTypeTabs({ mediaType, onChange, colors, typography }) {
  const tabs = [
    { key: 'movie', label: 'Movies', icon: 'film-outline' },
    { key: 'tv', label: 'Shows', icon: 'tv-outline' },
  ];

  return (
    <View style={styles.mediaTabsRow}>
      {tabs.map((tab) => {
        const active = mediaType === tab.key;
        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.mediaTab}
            onPress={() => {
              if (!active) {
                Haptics.selectionAsync();
                onChange(tab.key);
              }
            }}
            activeOpacity={0.78}
            accessibilityRole="tab"
            accessibilityLabel={tab.key === 'movie' ? 'Show movie filters' : 'Show TV show filters'}
            accessibilityState={{ selected: active }}
          >
            <Ionicons
              name={tab.icon}
              size={14}
              color={active ? GOLD_ACCENT : colors.onSurfaceVariant}
              style={{ marginRight: 6 }}
            />
            <Text
              style={[
                styles.mediaTabLabel,
                {
                  color: active ? colors.onSurface : colors.onSurfaceVariant,
                  ...typography.labelSm,
                },
                active && styles.mediaTabLabelActive,
              ]}
            >
              {tab.label}
            </Text>
            {active && (
              <LinearGradient
                colors={ACTIVE_GOLD_GRADIENT}
                start={GRADIENT_START}
                end={HORIZONTAL_GRADIENT_END}
                style={styles.mediaTabUnderline}
              />
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
});

// ─── Searchable Picker Modal ───────────────────────────────────────────────────
const PickerItem = React.memo(({ item, active, onPress, colors, typography }) => {
  const rowContent = (
    <>
      <Text
        numberOfLines={1}
        style={[
          {
            flex: 1,
            color: active ? GOLD_ACCENT : colors.onSurface,
            ...typography.bodyMd,
            fontWeight: active ? '700' : '400',
          },
        ]}
      >
        {item.label}
      </Text>
      {active && <Ionicons name="checkmark" size={18} color={GOLD_ACCENT} />}
    </>
  );

  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
    >
      {active ? (
        <LinearGradient
          colors={PICKER_ROW_GRADIENT}
          start={GRADIENT_START}
          end={HORIZONTAL_GRADIENT_END}
          style={pickerStyles.pickerRow}
        >
          {rowContent}
        </LinearGradient>
      ) : (
        <View style={pickerStyles.pickerRow}>{rowContent}</View>
      )}
    </TouchableOpacity>
  );
});

// The pinned-section header row (RECENT / SUGGESTED / ALL …). A fixed height so
// the layout table's getItemLayout stays exact against the taller item rows.
const PickerSectionHeader = React.memo(({ label, colors, typography }) => (
  <View style={pickerStyles.sectionHeader}>
    <Text
      style={[
        {
          color: colors.onSurfaceVariant,
          ...typography.labelSm,
          fontWeight: '800',
          letterSpacing: 1,
        },
      ]}
    >
      {label}
    </Text>
  </View>
));

// A removable chip for one current selection — the sheet's live, always-visible
// answer to "what have I picked?", so the selection is never a scavenger hunt for
// checkmarks down the list. Tapping the × drops it.
const SelectedChip = React.memo(({ label, onRemove, colors, typography, radii }) => (
  <TouchableOpacity
    onPress={onRemove}
    activeOpacity={0.8}
    accessibilityRole="button"
    accessibilityLabel={`Remove ${label}`}
  >
    <LinearGradient
      colors={ACTIVE_GOLD_GRADIENT}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={[pickerStyles.selectedChip, { borderRadius: radii.full }]}
    >
      <Text
        style={[{ color: ACTIVE_GOLD_INK, ...typography.labelSm, fontWeight: '800' }]}
        numberOfLines={1}
      >
        {label}
      </Text>
      <Ionicons name="close" size={13} color={ACTIVE_GOLD_INK} style={{ marginLeft: 5 }} />
    </LinearGradient>
  </TouchableOpacity>
));

function SearchablePickerModal({
  visible,
  onClose,
  title,
  items, // [{ code, label }] — a leading { code: null } "Any" sentinel is ignored
  selectedCodes = [],
  recentCodes = [],
  suggestedCodes = [],
  allLabel = 'ALL',
  onToggle,
  onClear,
  loading,
  colors,
  typography,
  radii,
}) {
  const [query, setQuery] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const insets = useSafeAreaInsets();

  // Lift the bottom-anchored sheet above the soft keyboard. A React Native Modal
  // runs in its own window that does NOT resize with the keyboard (adjustResize
  // on the activity doesn't reach it), so KeyboardAvoidingView is unreliable
  // here — as the filtered list shrinks the sheet collapses to a short bar that
  // the keyboard then covers. Tracking the keyboard height and reserving that
  // much space below the sheet keeps the search box and results on screen.
  useEffect(() => {
    if (!visible) return undefined;
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvt, (e) =>
      setKeyboardHeight(e.endCoordinates?.height ?? 0),
    );
    const hideSub = Keyboard.addListener(hideEvt, () => setKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible]);

  // Typed rows (Recent → Suggested → All, or flat matches while searching) plus
  // the per-index layout table for getItemLayout. See discoverPickerSections.
  const { rows, layout } = useMemo(
    () =>
      buildPickerSections({
        items,
        selectedCodes,
        recentCodes,
        suggestedCodes,
        query,
        allLabel,
      }),
    [items, selectedCodes, recentCodes, suggestedCodes, query, allLabel],
  );

  // Selected options, in selection order, for the chip strip. Resolved against
  // the full item list so a code always renders with its human label.
  const selectedItems = useMemo(() => {
    const byCode = new Map((items || []).map((it) => [it.code, it]));
    return selectedCodes.map((code) => ({ code, label: byCode.get(code)?.label || code }));
  }, [items, selectedCodes]);

  const handleClose = () => {
    setQuery('');
    setKeyboardHeight(0);
    onClose();
  };

  const handleClear = () => {
    Haptics.selectionAsync();
    onClear();
    setQuery('');
  };

  const handleSelect = useCallback(
    (code) => {
      Haptics.selectionAsync();
      onToggle(code);
    },
    [onToggle],
  );

  const renderRow = useCallback(
    ({ item }) => {
      if (item.type === 'header') {
        return <PickerSectionHeader label={item.label} colors={colors} typography={typography} />;
      }
      const active = selectedCodes.includes(item.code);
      return (
        <PickerItem
          item={item}
          active={active}
          onPress={() => handleSelect(item.code)}
          colors={colors}
          typography={typography}
        />
      );
    },
    [selectedCodes, colors, typography, handleSelect],
  );

  const getItemLayout = useCallback(
    (_, index) =>
      layout[index] || { length: PICKER_ITEM_HEIGHT, offset: PICKER_ITEM_HEIGHT * index, index },
    [layout],
  );

  const keyExtractor = useCallback(
    (item, index) => (item.type === 'header' ? `h:${item.label}:${index}` : `i:${item.code}`),
    [],
  );

  const hasSelection = selectedCodes.length > 0;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <View style={pickerStyles.overlay}>
        {/* Reserve the keyboard's height below the sheet so it rides just above
            the keyboard instead of being covered when the list shrinks. */}
        <View style={[{ flex: 1, justifyContent: 'flex-end' }, { paddingBottom: keyboardHeight }]}>
          <View
            style={[
              pickerStyles.sheet,
              {
                backgroundColor: colors.surface,
                borderRadius: radii.xl,
                // The safe-area inset only matters when the keyboard is down; when
                // it's up the reserved keyboardHeight already clears the nav bar.
                // On Android Modal windows, insets.bottom can report 0 under 3-button nav,
                // so enforce a minimum 48dp floor on Android.
                paddingBottom:
                  keyboardHeight > 0
                    ? 16
                    : Math.max(insets.bottom || 0, Platform.OS === 'android' ? 48 : 0) + 16,
              },
            ]}
          >
            {/* Header: title (with a live selection count) + Clear (when any) + Done */}
            <View style={pickerStyles.sheetHeader}>
              <Text
                style={[
                  { color: colors.onSurface, ...typography.titleMd, fontWeight: '700', flex: 1 },
                ]}
                numberOfLines={1}
              >
                {title}
                {hasSelection ? (
                  <Text style={[{ color: colors.onSurfaceVariant, ...typography.labelSm }]}>
                    {`  ·  ${selectedCodes.length}`}
                  </Text>
                ) : null}
              </Text>
              {hasSelection && (
                <TouchableOpacity
                  onPress={handleClear}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={{ marginRight: 20 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Clear ${title.toLowerCase()} selection`}
                >
                  <Text
                    style={[
                      { color: colors.onSurfaceVariant, ...typography.labelSm, fontWeight: '700' },
                    ]}
                  >
                    Clear
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={handleClose}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={`Done selecting ${title.toLowerCase()}`}
              >
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '800' }]}>
                  Done
                </Text>
              </TouchableOpacity>
            </View>

            {/* Selected chips — the always-visible summary of the current picks */}
            {hasSelection && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={pickerStyles.selectedRow}
                style={pickerStyles.selectedScroll}
              >
                {selectedItems.map((it) => (
                  <SelectedChip
                    key={it.code}
                    label={it.label}
                    onRemove={() => handleSelect(it.code)}
                    colors={colors}
                    typography={typography}
                    radii={radii}
                  />
                ))}
              </ScrollView>
            )}

            {/* Search input */}
            <View
              style={[
                pickerStyles.searchBox,
                {
                  backgroundColor: colors.surfaceContainerHigh,
                  borderColor: GOLD_DIM,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderRadius: radii.md,
                },
              ]}
            >
              <Ionicons
                name="search-outline"
                size={16}
                color={GOLD_ACCENT}
                style={{ marginRight: 8 }}
              />
              <TextInput
                style={[
                  pickerStyles.searchInput,
                  { color: colors.onSurface, ...typography.bodyMd },
                ]}
                placeholder="Search…"
                placeholderTextColor={colors.onSurfaceVariant}
                selectionColor={GOLD_ACCENT}
                cursorColor={GOLD_ACCENT}
                textAlignVertical="center"
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
              />
              {query.length > 0 && (
                <TouchableOpacity
                  onPress={() => setQuery('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Clear picker search"
                >
                  <Ionicons name="close-circle-outline" size={18} color={colors.onSurfaceVariant} />
                </TouchableOpacity>
              )}
            </View>

            {loading ? (
              <PickerListSkeleton count={8} />
            ) : (
              <FlatList
                data={rows}
                keyExtractor={keyExtractor}
                style={{ maxHeight: keyboardHeight > 0 ? 260 : 380 }}
                contentContainerStyle={{ paddingBottom: 16 }}
                keyboardShouldPersistTaps="handled"
                renderItem={renderRow}
                initialNumToRender={20}
                maxToRenderPerBatch={20}
                windowSize={11}
                getItemLayout={getItemLayout}
                ListEmptyComponent={
                  <Text
                    style={[
                      {
                        color: colors.onSurfaceVariant,
                        ...typography.bodyMd,
                        textAlign: 'center',
                        marginTop: 24,
                      },
                    ]}
                  >
                    No matches found
                  </Text>
                }
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Sticky Footer (isolated from DiscoverScreen so nav auto-hide only re-renders this bar) ───
const DiscoverStickyFooter = React.memo(function DiscoverStickyFooter({
  colors,
  typography,
  radii,
  insetBottom,
  footerH,
  onFooterLayout,
  validationError,
  onReset,
  onSearch,
  loading,
  zeroMatches,
  searchDisabled,
  searchLabel,
  searchAccessibilityLabel,
}) {
  const { visible: navVisible } = useBottomNavVisibility();
  const footerTranslate = useRef(new Animated.Value(0)).current;

  // Slide the footer down in concert with the bottom nav. Mirrors BottomNav's own
  // RN-Animated translateY, which is the one place native-driver translate is
  // proven reliable here.
  useEffect(() => {
    Animated.timing(footerTranslate, {
      toValue: navVisible ? 0 : footerH + scale(24),
      duration: FADE_MS,
      useNativeDriver: true,
    }).start();
  }, [navVisible, footerH, footerTranslate]);

  return (
    <Animated.View
      style={[
        styles.stickyFooter,
        {
          backgroundColor: colors.background,
          paddingBottom: insetBottom + scale(54) + scale(10),
          transform: [{ translateY: footerTranslate }],
        },
      ]}
      onLayout={onFooterLayout}
    >
      {validationError && (
        <View
          style={[
            styles.validationBannerFooter,
            { backgroundColor: colors.error + '18', borderRadius: radii.md },
          ]}
        >
          <Ionicons name="warning-outline" size={16} color={colors.error} />
          <Text style={[styles.validationText, { color: colors.error, ...typography.bodyMd }]}>
            {validationError}
          </Text>
        </View>
      )}

      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[styles.resetBtn, { borderRadius: radii.md, borderColor: GOLD_DIM }]}
          onPress={onReset}
          accessibilityRole="button"
          accessibilityLabel="Reset discover filters"
        >
          <Text
            style={[styles.actionBtnText, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
          >
            Reset
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={{ flex: 2 }}
          onPress={onSearch}
          activeOpacity={0.85}
          disabled={searchDisabled}
          accessibilityRole="button"
          accessibilityLabel={searchAccessibilityLabel}
          accessibilityState={{ disabled: searchDisabled }}
        >
          {!zeroMatches || loading ? (
            <LinearGradient
              colors={ACTIVE_GOLD_GRADIENT}
              start={GRADIENT_START}
              end={GRADIENT_END}
              style={[styles.searchBtn, { borderRadius: radii.md }]}
            >
              {loading ? (
                <View style={styles.searchBtnLoader}>
                  <SkeletonBlock style={StyleSheet.absoluteFill} />
                </View>
              ) : (
                <Text
                  style={[
                    styles.actionBtnText,
                    {
                      color: ACTIVE_GOLD_INK,
                      ...typography.labelSm,
                    },
                  ]}
                >
                  {searchLabel}
                </Text>
              )}
            </LinearGradient>
          ) : (
            <View
              style={[
                styles.searchBtn,
                {
                  backgroundColor: colors.surfaceContainerHigh,
                  borderRadius: radii.md,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: GOLD_DIM,
                },
              ]}
            >
              <Text
                style={[
                  styles.actionBtnText,
                  {
                    color: colors.onSurfaceVariant,
                    ...typography.labelSm,
                  },
                ]}
              >
                {searchLabel}
              </Text>
            </View>
          )}
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
});

// ─── Main Component ────────────────────────────────────────────────────────────

export function DiscoverScreen({
  onSelectItem,
  vm,
  onToggleWatchlist,
  watchlistIds = [],
  recommendedLanguageCodes = [],
}) {
  const { theme } = useTheme();
  const { colors, typography, radii } = theme;
  const c = colors;
  const insets = useSafeAreaInsets();
  const scrollRef = useRef(null);
  const {
    showScrollToTop,
    onScroll: onScrollToTop,
    scrollToTop,
  } = useScrollToTop({ listRef: scrollRef, tabKey: 'discover' });
  const bottomNavScroll = useBottomNavScroll(onScrollToTop);

  const bottomSheet = useBottomSheet();

  const [langModalVisible, setLangModalVisible] = useState(false);
  const [countryModalVisible, setCountryModalVisible] = useState(false);
  const [advancedExpanded, setAdvancedExpanded] = useState(false);
  const watchlistIdSet = useMemo(() => new Set(watchlistIds), [watchlistIds]);

  // Recent language / country picks, persisted so a returning user sees what they
  // chose last time instead of a cold alphabetical scroll (see
  // discoverRecentsStorage). Loaded once on mount; pushed on each add.
  const [recentLanguageCodes, setRecentLanguageCodes] = useState([]);
  const [recentCountryCodes, setRecentCountryCodes] = useState([]);

  // Sticky footer height for list padding & scroll-to-top clearance.
  // Bottom-nav visibility and translate animation live inside DiscoverStickyFooter.
  const [footerH, setFooterH] = useState(scale(120));
  const handleFooterLayout = useCallback((e) => {
    setFooterH(e.nativeEvent.layout.height);
  }, []);

  // Y offset of the results section inside ListHeaderComponent so tapping
  // Search smoothly scrolls past the filter controls straight to the results.
  const resultsAnchorYRef = useRef(0);
  const handleResultsAnchorLayout = useCallback((e) => {
    resultsAnchorYRef.current = e.nativeEvent.layout.y;
  }, []);

  const scrollToResults = useCallback(() => {
    const y = resultsAnchorYRef.current;
    if (y > 0 && scrollRef.current?.scrollToOffset) {
      scrollRef.current.scrollToOffset({
        offset: Math.max(0, y - scale(8)),
        animated: true,
      });
    }
  }, []);

  const handleSearch = useCallback(() => {
    vm.search({
      onStart: () => {
        requestAnimationFrame(() => {
          scrollToResults();
        });
      },
    });
  }, [vm.search, scrollToResults]);

  // Sort options depend on mediaType and airing filter
  const sortOptions = useMemo(() => {
    const base = vm.filters.mediaType === 'movie' ? SORT_OPTIONS_MOVIE : SORT_OPTIONS_TV;
    if (vm.filters.mediaType === 'tv' && vm.filters.airingThisWeek) {
      return [...base, AIR_DATE_SORT_OPTION];
    }
    return base;
  }, [vm.filters.mediaType, vm.filters.airingThisWeek]);

  // Ensure current sortBy is valid for the current media type
  const validSortValues = sortOptions.map((o) => o.value);
  const displayedSortBy = validSortValues.includes(vm.filters.sortBy)
    ? vm.filters.sortBy
    : 'popularity.desc';

  // Personalized top languages from Highly Recommend (falling back to English,
  // French, Danish so those favourites are always immediately reachable).
  const quickPickLanguages = useMemo(() => {
    const baseCodes =
      Array.isArray(recommendedLanguageCodes) && recommendedLanguageCodes.length > 0
        ? recommendedLanguageCodes
        : DEFAULT_QUICK_PICK_LANGUAGE_CODES;
    // Ensure English, French, Danish are always present alongside personalized top picks
    const mergedCodes = [...new Set([...baseCodes, ...DEFAULT_QUICK_PICK_LANGUAGE_CODES])];
    return mergedCodes.map((code) => ({
      code,
      label: labelForLanguageCode(code, vm.languages),
    }));
  }, [recommendedLanguageCodes, vm.languages]);

  // Vibes & Formats quick picks applicable to the active mediaType (Movies vs Shows).
  const vibeQuickPicks = useMemo(
    () =>
      VIBE_QUICK_PICK_FILTERS.filter((f) =>
        isSmartFilterApplicableToMediaType(f.key, vm.filters.mediaType),
      ),
    [vm.filters.mediaType],
  );

  // Suggested languages for the picker's pinned group: the user's own top
  // languages first (the same signal Quick Picks runs on), then the static
  // popular set as a fallback so a thin recommend list still yields a useful
  // short list. Country has no per-user signal, so its Suggested group is just
  // the popular set.
  const suggestedLanguageCodes = useMemo(
    () => [...recommendedLanguageCodes, ...POPULAR_LANGUAGE_CODES],
    [recommendedLanguageCodes],
  );

  const selectedLanguageCodes = vm.filters.languageCodes || [];
  const excludedLanguageCodes = vm.filters.excludeLanguageCodes || [];
  const selectedOriginCountries = vm.filters.originCountries || [];
  const includeSmartTags = vm.filters.includeSmartTags || [];
  const excludeSmartTags = vm.filters.excludeSmartTags || [];

  const activeRegionTags = useMemo(
    () =>
      REGION_QUICK_PICK_FILTERS.filter(
        (f) => includeSmartTags.includes(f.key) || excludeSmartTags.includes(f.key),
      ),
    [includeSmartTags, excludeSmartTags],
  );

  const languageActive =
    selectedLanguageCodes.length > 0 ||
    excludedLanguageCodes.length > 0 ||
    !!vm.filters.excludeEnglish ||
    activeRegionTags.length > 0;

  const languageLabel = useMemo(() => {
    const parts = [];
    activeRegionTags.forEach((f) => {
      const isEx = excludeSmartTags.includes(f.key);
      parts.push(isEx ? `Not ${f.label}` : f.label);
    });
    if (vm.filters.excludeEnglish && !includeSmartTags.includes('non_english')) {
      parts.push('Non-English');
    }
    if (selectedLanguageCodes.length > 0) {
      parts.push(buildMultiLabel(vm.languages, selectedLanguageCodes, '', 'languages'));
    }
    if (excludedLanguageCodes.length > 0) {
      const exLabel = buildMultiLabel(vm.languages, excludedLanguageCodes, '', 'languages');
      parts.push(`Not ${exLabel}`);
    }
    if (parts.length === 0) return 'Any Language';
    return parts.join(' · ');
  }, [
    activeRegionTags,
    excludeSmartTags,
    includeSmartTags,
    vm.filters.excludeEnglish,
    selectedLanguageCodes,
    excludedLanguageCodes,
    vm.languages,
  ]);

  const activeCountryScopedTags = useMemo(
    () =>
      REGION_QUICK_PICK_FILTERS.filter(
        (f) =>
          Array.isArray(f.originCountries) &&
          f.originCountries.length > 0 &&
          (includeSmartTags.includes(f.key) || excludeSmartTags.includes(f.key)),
      ),
    [includeSmartTags, excludeSmartTags],
  );

  const countryActive = selectedOriginCountries.length > 0 || activeCountryScopedTags.length > 0;
  const countryLabel = useMemo(() => {
    const parts = [];
    activeCountryScopedTags.forEach((f) => {
      const isEx = excludeSmartTags.includes(f.key);
      parts.push(isEx ? `Not ${f.label}` : `${f.label} (${f.originCountries.length})`);
    });
    if (selectedOriginCountries.length > 0) {
      parts.push(buildMultiLabel(vm.countries, selectedOriginCountries, '', 'countries'));
    }
    if (parts.length === 0) return 'Any Country';
    return parts.join(' · ');
  }, [activeCountryScopedTags, excludeSmartTags, selectedOriginCountries, vm.countries]);

  const [defaultCountry, setDefaultCountry] = useState(null);
  const [subscribedServices, setSubscribedServices] = useState(null);

  // Load remembered country & subscribed services preferences and react live
  useEffect(() => {
    let alive = true;
    const applyPrefs = (prefs) => {
      if (!alive || !prefs) return;
      if (prefs.countryCode) {
        setDefaultCountry({ code: prefs.countryCode, label: prefs.countryLabel });
      }
      setSubscribedServices(prefs.subscribedServices ?? null);
    };
    loadWhereToWatchPrefs()
      .then(applyPrefs)
      .catch(() => {});
    const unsubscribe = subscribeWhereToWatchPrefs(applyPrefs);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  // Clear active streaming service filter if the user unsubscribed from it in Settings
  useEffect(() => {
    const activeServiceKey = vm.filters.watchServiceKey;
    if (!activeServiceKey || isAllServicesSelected(subscribedServices)) return;
    const activeSet = new Set(getActiveServiceKeys(subscribedServices));
    if (!activeSet.has(activeServiceKey)) {
      vm.updateFilters({
        watchServiceKey: null,
        watchRegion: null,
        watchRegionLabel: null,
      });
    }
  }, [subscribedServices, vm.filters.watchServiceKey, vm.updateFilters]);

  const streamingActive = Boolean(vm.filters.watchServiceKey);
  const streamingLabel = useMemo(() => {
    if (!vm.filters.watchServiceKey) return 'All Services';
    const sName = getServiceLabel(vm.filters.watchServiceKey);
    const rName = vm.filters.watchRegionLabel || vm.filters.watchRegion || '';
    return rName ? `${sName} · ${rName}` : sName;
  }, [vm.filters.watchServiceKey, vm.filters.watchRegion, vm.filters.watchRegionLabel]);

  const handleChangeDefaultCountry = useCallback((country) => {
    if (!country?.code) return;
    setDefaultCountry(country);
    saveWhereToWatchPrefs({
      countryCode: country.code,
      countryLabel: country.label || country.code,
      serviceKey: filtersRef.current?.watchServiceKey || null,
    });
  }, []);

  const openStreamingSheet = useCallback(() => {
    bottomSheet.show(
      (sheetId) => (
        <DiscoverStreamingSheet
          selectedServiceKey={vm.filters.watchServiceKey}
          selectedRegionCode={vm.filters.watchRegion || defaultCountry?.code}
          selectedRegionLabel={vm.filters.watchRegionLabel || defaultCountry?.label}
          defaultCountry={defaultCountry}
          subscribedServices={subscribedServices}
          onChangeDefaultCountry={handleChangeDefaultCountry}
          onSelect={({ serviceKey, regionCode, regionLabel }) => {
            vm.updateFilters({
              watchServiceKey: serviceKey,
              watchRegion: regionCode,
              watchRegionLabel: regionLabel,
            });
            if (regionCode && regionLabel) {
              setDefaultCountry({ code: regionCode, label: regionLabel });
              saveWhereToWatchPrefs({
                countryCode: regionCode,
                countryLabel: regionLabel,
                serviceKey: serviceKey || null,
              });
            }
            bottomSheet.dismiss(sheetId);
          }}
        />
      ),
      {
        title: 'Streaming',
        centerTitle: true,
        showCloseButton: false,
        size: 'large',
        scrollable: true,
      },
    );
  }, [
    bottomSheet,
    vm.filters.watchServiceKey,
    vm.filters.watchRegion,
    vm.filters.watchRegionLabel,
    vm.updateFilters,
    defaultCountry,
    subscribedServices,
    handleChangeDefaultCountry,
  ]);

  const advancedCriteriaActive =
    !!vm.filters.fromYear ||
    !!vm.filters.toYear ||
    !!vm.filters.minRuntime ||
    !!vm.filters.maxRuntime ||
    vm.filters.sortBy !== 'popularity.desc';

  // Load genres whenever mediaType changes (filter cleanup on switch happens
  // atomically inside vm.setMediaType so preview never sees half-migrated state).
  useEffect(() => {
    vm.loadGenres(vm.filters.mediaType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vm.filters.mediaType]);

  // Preload languages & countries on mount
  useEffect(() => {
    vm.loadLanguages();
    vm.loadCountries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load persisted recent picks once on mount.
  useEffect(() => {
    let alive = true;
    loadRecentLanguageCodes().then((codes) => {
      if (alive) setRecentLanguageCodes(codes);
    });
    loadRecentCountryCodes().then((codes) => {
      if (alive) setRecentCountryCodes(codes);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Record a picked code into the persisted recents (add-only: removing a
  // selection leaves history intact). Fire-and-forget the write.
  const rememberRecentLanguage = useCallback((code) => {
    setRecentLanguageCodes((prev) => {
      const next = pushRecent(prev, code);
      saveRecentLanguageCodes(next);
      return next;
    });
  }, []);

  const rememberRecentCountry = useCallback((code) => {
    setRecentCountryCodes((prev) => {
      const next = pushRecent(prev, code);
      saveRecentCountryCodes(next);
      return next;
    });
  }, []);

  // Two-gesture genre grammar (see genreTriState): TAP toggles "want it"
  // (neutral \u2194 include, and clears an exclude), HOLD toggles "don't want it"
  // (any state \u2192 exclude, exclude \u2192 neutral). The vm's toggle* helpers are pure
  // include / exclude toggles that also clear the opposite group, so driving the
  // chip to the reducer's target is a direct call \u2014 exclude is never routed
  // through a transient include of the genre being rejected.
  const filtersRef = useRef(vm.filters);
  filtersRef.current = vm.filters;

  const applyGenre = useCallback(
    (id, gesture) => {
      const current = genreStateFor(id, filtersRef.current);
      const target = reduceTriState(current, gesture);
      if (target === current) return;
      if (target === GENRE_STATE.INCLUDE) {
        vm.toggleGenre(id);
      } else if (target === GENRE_STATE.EXCLUDE) {
        vm.toggleExcludeGenre(id);
      } else if (current === GENRE_STATE.INCLUDE) {
        vm.toggleGenre(id);
      } else {
        vm.toggleExcludeGenre(id);
      }
    },
    [vm.toggleGenre, vm.toggleExcludeGenre],
  );

  // Same two-gesture grammar for a smart filter, over its include / exclude groups.
  const applySmartTag = useCallback(
    (key, gesture) => {
      const current = smartTagStateFor(key, filtersRef.current);
      const target = reduceTriState(current, gesture);
      if (target === current) return;
      if (target === GENRE_STATE.INCLUDE) {
        vm.toggleIncludeSmartTag(key);
      } else if (target === GENRE_STATE.EXCLUDE) {
        vm.toggleSmartTag(key);
      } else if (current === GENRE_STATE.INCLUDE) {
        vm.toggleIncludeSmartTag(key);
      } else {
        vm.toggleSmartTag(key);
      }
    },
    [vm.toggleIncludeSmartTag, vm.toggleSmartTag],
  );

  // Same two-gesture grammar for individual Quick Pick languages (English, French, Danish, …).
  const applyLanguageQuickPick = useCallback(
    (code, gesture) => {
      const current = languageStateFor(code, filtersRef.current);
      const target = reduceTriState(current, gesture);
      if (target === current) return;
      if (target === GENRE_STATE.INCLUDE) {
        rememberRecentLanguage(code);
        vm.toggleIncludeLanguage(code);
      } else if (target === GENRE_STATE.EXCLUDE) {
        vm.toggleExcludeLanguage(code);
      } else if (current === GENRE_STATE.INCLUDE) {
        vm.toggleIncludeLanguage(code);
      } else {
        vm.toggleExcludeLanguage(code);
      }
    },
    [rememberRecentLanguage, vm.toggleIncludeLanguage, vm.toggleExcludeLanguage],
  );

  // Same two-gesture grammar for "Airing this week" schedule Quick Pick.
  const applyAiringQuickPick = useCallback(
    (gesture) => {
      const current = airingStateFor(filtersRef.current);
      const target = reduceTriState(current, gesture);
      if (target === current) return;
      vm.setAiringState(target);
    },
    [vm.setAiringState],
  );

  const clearGenreFilters = useCallback(() => {
    vm.updateFilters({ genreIds: [], excludeGenreIds: [] });
  }, [vm.updateFilters]);

  const handleUpdateGenreLogic = useCallback(
    (v) => vm.updateFilter('genreLogic', v),
    [vm.updateFilter],
  );
  const handleRatingChange = useCallback(
    (lo, hi) => vm.updateFilters({ minRating: lo, maxRating: hi }),
    [vm.updateFilters],
  );
  const handleTvStatusChange = useCallback(
    (status) => vm.updateFilter('tvStatus', status),
    [vm.updateFilter],
  );
  const handleSeasonsChange = useCallback(
    (minS, maxS) => vm.updateFilters({ minSeasons: minS, maxSeasons: maxS }),
    [vm.updateFilters],
  );
  const handleYearChange = useCallback(
    (fromY, toY) => vm.updateFilters({ fromYear: fromY, toYear: toY }),
    [vm.updateFilters],
  );
  const handleRuntimeChange = useCallback(
    (minR, maxR) => vm.updateFilters({ minRuntime: minR, maxRuntime: maxR }),
    [vm.updateFilters],
  );
  const handleSortChange = useCallback(
    (value) => vm.updateFilter('sortBy', value),
    [vm.updateFilter],
  );
  const handleOpenLangModal = useCallback(() => setLangModalVisible(true), []);
  const handleOpenCountryModal = useCallback(() => setCountryModalVisible(true), []);
  const handleClearCountry = useCallback(() => {
    const f = filtersRef.current;
    vm.updateFilters({
      originCountries: [],
      excludeOriginCountries: [],
      activeCountryPreset: null,
      includeSmartTags: (f.includeSmartTags || []).filter(
        (key) => !COUNTRY_SCOPED_SMART_TAG_KEYS.has(key),
      ),
      excludeSmartTags: (f.excludeSmartTags || []).filter(
        (key) => !COUNTRY_SCOPED_SMART_TAG_KEYS.has(key),
      ),
    });
  }, [vm.updateFilters]);
  const handleClearStreaming = useCallback(() => {
    vm.updateFilters({
      watchServiceKey: null,
      watchRegion: null,
      watchRegionLabel: null,
    });
  }, [vm.updateFilters]);

  const filterSurface = colors.glass;

  // ── Search button: live count + stale-aware label ──────────────────────────
  const previewCount = vm.previewCount;
  const hasPreview = previewCount != null;
  const zeroMatches = hasPreview && previewCount === 0;
  const searchDisabled = vm.loading || zeroMatches;
  const countText = hasPreview
    ? `${vm.previewCountEstimated && previewCount > 0 ? '~' : ''}${previewCount.toLocaleString()}`
    : null;
  const searchLabel = zeroMatches
    ? 'No matches'
    : vm.resultsStale
      ? countText
        ? `Update · ${countText}`
        : 'Update'
      : countText
        ? `Search · ${countText}`
        : 'Search';
  const searchAccessibilityLabel = zeroMatches
    ? 'No titles match these filters'
    : `${vm.resultsStale ? 'Update results' : 'Search'}${
        hasPreview ? `, ${previewCount} titles` : ''
      }`;

  // Rec #1(a): the whole screen is now a single virtualized FlatList — the filter
  // stack rides in ListHeaderComponent, the poster grid is the list data, and
  // `onEndReached` prefetches the next page so a browse session never stops under
  // the thumb. The old manual "Load More" button survives as a fast-flick fallback
  // and the retry affordance (see buildResultsView). Virtualization is what makes
  // auto-prefetch safe: without recycling, auto-loading would grow an unbounded
  // tree of mounted poster cards — the very tree the tap-friction used to bound.
  const handleEndReached = useCallback(() => {
    if (
      !shouldPrefetchNextPage({
        hasSearched: vm.hasSearched,
        loading: vm.loading,
        loadingMore: vm.loadingMore,
        loadMoreError: vm.loadMoreError,
        hasMore: vm.hasMore,
      })
    ) {
      return;
    }
    vm.loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vm.hasSearched, vm.loading, vm.loadingMore, vm.loadMoreError, vm.hasMore, vm.loadMore]);

  const activeFilterPills = useMemo(() => {
    const pills = [];
    const f = vm.filters;
    const genreNameById = new Map((vm.genres || []).map((g) => [g.id, g.name]));
    const smartByKey = new Map(
      [...REGION_QUICK_PICK_FILTERS, ...VIBE_QUICK_PICK_FILTERS].map((s) => [s.key, s.label]),
    );
    const countryNameByCode = new Map((vm.countries || []).map((ct) => [ct.code, ct.label]));

    (f.includeSmartTags || []).forEach((key) => {
      pills.push({
        key: `inc-smart:${key}`,
        label: smartByKey.get(key) || key,
        excluded: false,
        onRemove: () => vm.toggleIncludeSmartTag(key),
      });
    });
    (f.excludeSmartTags || []).forEach((key) => {
      pills.push({
        key: `exc-smart:${key}`,
        label: `Not ${smartByKey.get(key) || key}`,
        excluded: true,
        onRemove: () => vm.toggleSmartTag(key),
      });
    });

    if (f.mediaType === 'tv' && f.airingThisWeek) {
      pills.push({
        key: 'airing:inc',
        label: 'Airing this week',
        excluded: false,
        onRemove: () => vm.setAiringState('neutral'),
      });
    } else if (f.mediaType === 'tv' && f.excludeAiringThisWeek) {
      pills.push({
        key: 'airing:exc',
        label: 'Not airing this week',
        excluded: true,
        onRemove: () => vm.setAiringState('neutral'),
      });
    }

    (f.genreIds || []).forEach((id) => {
      pills.push({
        key: `inc-genre:${id}`,
        label: genreNameById.get(id) || `Genre ${id}`,
        excluded: false,
        onRemove: () => vm.toggleGenre(id),
      });
    });
    (f.excludeGenreIds || []).forEach((id) => {
      pills.push({
        key: `exc-genre:${id}`,
        label: `Not ${genreNameById.get(id) || `Genre ${id}`}`,
        excluded: true,
        onRemove: () => vm.toggleExcludeGenre(id),
      });
    });

    const ratingText = formatRatingRange(f.minRating, f.maxRating);
    if (ratingText && ratingText !== 'Any') {
      pills.push({
        key: 'rating',
        label: `Rating ${ratingText}`,
        excluded: false,
        onRemove: () => vm.updateFilters({ minRating: '0', maxRating: '10.0' }),
      });
    }

    if (f.mediaType === 'tv' && f.tvStatus) {
      const statusText = formatTvStatus(f.tvStatus);
      if (statusText && statusText !== 'Any') {
        pills.push({
          key: 'tv-status',
          label: statusText,
          excluded: false,
          onRemove: () => vm.updateFilter('tvStatus', ''),
        });
      }
    }

    if (f.mediaType === 'tv' && (f.minSeasons || f.maxSeasons)) {
      const seasonsText = formatSeasonsRange(f.minSeasons, f.maxSeasons);
      if (seasonsText && seasonsText !== 'Any') {
        pills.push({
          key: 'seasons',
          label: seasonsText,
          excluded: false,
          onRemove: () => vm.updateFilters({ minSeasons: '', maxSeasons: '' }),
        });
      }
    }

    (f.languageCodes || []).forEach((code) => {
      pills.push({
        key: `inc-lang:${code}`,
        label: labelForLanguageCode(code, vm.languages),
        excluded: false,
        onRemove: () => vm.toggleIncludeLanguage(code),
      });
    });
    (f.excludeLanguageCodes || []).forEach((code) => {
      pills.push({
        key: `exc-lang:${code}`,
        label: `Not ${labelForLanguageCode(code, vm.languages)}`,
        excluded: true,
        onRemove: () => vm.toggleExcludeLanguage(code),
      });
    });
    if (
      f.excludeEnglish &&
      !(f.includeSmartTags || []).includes('non_english') &&
      !(f.excludeLanguageCodes || []).includes('en')
    ) {
      pills.push({
        key: 'exc-en',
        label: 'Non-English',
        excluded: false,
        onRemove: () => vm.updateFilters({ excludeEnglish: false, activePreset: null }),
      });
    }

    (f.originCountries || []).forEach((code) => {
      pills.push({
        key: `country:${code}`,
        label: countryNameByCode.get(code) || code,
        excluded: false,
        onRemove: () => vm.toggleFilterValue('originCountries', code),
      });
    });

    if (f.watchServiceKey) {
      const sName = getServiceLabel(f.watchServiceKey);
      const rCode = f.watchRegion || '';
      pills.push({
        key: 'streaming',
        label: rCode ? `${sName} · ${rCode}` : sName,
        excluded: false,
        onRemove: handleClearStreaming,
      });
    }

    if (f.fromYear || f.toYear) {
      const yearText = formatYearRange(f.fromYear, f.toYear);
      if (yearText && yearText !== 'Any') {
        pills.push({
          key: 'year',
          label: yearText,
          excluded: false,
          onRemove: () => vm.updateFilters({ fromYear: '', toYear: '' }),
        });
      }
    }

    if (f.mediaType === 'movie' && (f.minRuntime || f.maxRuntime)) {
      const runtimeText = formatRuntimeRange(f.minRuntime, f.maxRuntime);
      if (runtimeText && runtimeText !== 'Any') {
        pills.push({
          key: 'runtime',
          label: runtimeText,
          excluded: false,
          onRemove: () => vm.updateFilters({ minRuntime: '', maxRuntime: '' }),
        });
      }
    }

    if (
      displayedSortBy !== 'popularity.desc' &&
      !(f.mediaType === 'tv' && f.airingThisWeek && displayedSortBy === 'air_date.asc')
    ) {
      const sortOpt = sortOptions.find((o) => o.value === displayedSortBy);
      if (sortOpt) {
        pills.push({
          key: 'sort',
          label: sortOpt.label,
          excluded: false,
          onRemove: () => vm.updateFilter('sortBy', 'popularity.desc'),
        });
      }
    }

    return pills;
  }, [
    vm.filters,
    vm.genres,
    vm.languages,
    vm.countries,
    vm.toggleIncludeSmartTag,
    vm.toggleSmartTag,
    vm.setAiringState,
    vm.toggleGenre,
    vm.toggleExcludeGenre,
    vm.updateFilters,
    vm.updateFilter,
    vm.toggleIncludeLanguage,
    vm.toggleExcludeLanguage,
    vm.toggleFilterValue,
    handleClearStreaming,
    displayedSortBy,
    sortOptions,
  ]);

  const rv = buildResultsView({
    vm,
    colors: c,
    typography,
    radii,
    activeFilterPills,
    onEditFilters: scrollToTop,
  });

  const renderGridItem = useCallback(
    ({ item }) => (
      <DiscoverCard
        item={item}
        colors={c}
        typography={typography}
        radii={radii}
        onSelectItem={onSelectItem}
        onToggleWatchlist={onToggleWatchlist}
        isSaved={watchlistIdSet.has(watchlistEntryKey(item))}
        showAirDay={rv.showAirDay}
      />
    ),
    [c, typography, radii, onSelectItem, onToggleWatchlist, watchlistIdSet, rv.showAirDay],
  );

  // The filter stack + the results/trending section header. Memoized so
  // scroll-driven state changes (showScrollToTop, navVisible, footerH) and
  // watchlist toggles never re-render the entire filter tree during scrolling.
  const listHeader = useMemo(
    () => (
      <>
        <ProgrammeSectionHeader
          eyebrow="DISCOVER"
          title="Find something to watch"
          subtitle="Start with a vibe, or fine-tune below"
        />

        <MediaTypeTabs
          mediaType={vm.filters.mediaType}
          onChange={vm.setMediaType}
          colors={c}
          typography={typography}
        />

        <View style={styles.filterBand}>
          <QuickPicksSection
            languages={quickPickLanguages}
            regionFilters={REGION_QUICK_PICK_FILTERS}
            vibeFilters={vibeQuickPicks}
            filters={vm.filters}
            onApplyLanguage={applyLanguageQuickPick}
            onApplySmartTag={applySmartTag}
            onApplyAiring={applyAiringQuickPick}
            onApplyGenre={applyGenre}
            onClearAll={vm.clearQuickPicks}
            colors={c}
            typography={typography}
            radii={radii}
          />
        </View>

        <FilterDivider />

        <View style={styles.filterBand}>
          <GenreFilterSection
            genres={vm.genres}
            genresLoading={vm.genresLoading}
            genreIds={vm.filters.genreIds}
            genreLogic={vm.filters.genreLogic}
            excludeGenreIds={vm.filters.excludeGenreIds}
            onApplyGenre={applyGenre}
            onUpdateGenreLogic={handleUpdateGenreLogic}
            onClearAll={clearGenreFilters}
            colors={c}
            typography={typography}
            radii={radii}
          />
        </View>

        <FilterDivider />

        <View style={styles.filterBand}>
          <SectionLabel
            label="Rating"
            value={formatRatingRange(vm.filters.minRating, vm.filters.maxRating)}
            colors={c}
            typography={typography}
          />
          <RatingFilterControl
            minRating={vm.filters.minRating}
            maxRating={vm.filters.maxRating}
            onChange={handleRatingChange}
            colors={c}
            typography={typography}
          />
        </View>

        {vm.filters.mediaType === 'tv' && (
          <>
            <FilterDivider />

            <View style={styles.filterBand}>
              <SectionLabel
                label="Status"
                value={formatTvStatus(vm.filters.tvStatus)}
                colors={c}
                typography={typography}
              />
              <TvStatusFilterControl
                tvStatus={vm.filters.tvStatus}
                onChange={handleTvStatusChange}
                colors={c}
                typography={typography}
              />
            </View>

            <FilterDivider />

            <View style={styles.filterBand}>
              <SectionLabel
                label="Seasons"
                value={formatSeasonsRange(vm.filters.minSeasons, vm.filters.maxSeasons)}
                colors={c}
                typography={typography}
              />
              <SeasonsFilterControl
                minSeasons={vm.filters.minSeasons}
                maxSeasons={vm.filters.maxSeasons}
                onChange={handleSeasonsChange}
                colors={c}
                typography={typography}
              />
            </View>
          </>
        )}

        <FilterDivider />

        <View style={styles.filterBand}>
          <SectionLabel label="Language" colors={c} typography={typography} />
          <InlinePickerButton
            icon="language-outline"
            label={languageLabel}
            active={languageActive}
            onOpen={handleOpenLangModal}
            onClear={vm.clearPreset}
            accessibilityLabel={`Language, ${languageLabel}`}
            clearAccessibilityLabel="Clear language filter"
            surface={filterSurface}
            colors={c}
            typography={typography}
            radii={radii}
          />
        </View>

        {/* Country (origin) — now offered for movies and TV alike. */}
        <FilterDivider />
        <View style={styles.filterBand}>
          <SectionLabel label="Country" colors={c} typography={typography} />
          <InlinePickerButton
            icon="globe-outline"
            label={countryLabel}
            active={countryActive}
            onOpen={handleOpenCountryModal}
            onClear={handleClearCountry}
            accessibilityLabel={`Country, ${countryLabel}`}
            clearAccessibilityLabel="Clear country filter"
            surface={filterSurface}
            colors={c}
            typography={typography}
            radii={radii}
          />
        </View>

        {/* Streaming Service & Region */}
        <FilterDivider />
        <View style={styles.filterBand}>
          <SectionLabel
            label="Streaming"
            value={streamingActive ? vm.filters.watchRegionLabel || vm.filters.watchRegion : null}
            colors={c}
            typography={typography}
          />
          <InlinePickerButton
            icon="play-circle-outline"
            label={streamingLabel}
            active={streamingActive}
            onOpen={openStreamingSheet}
            onClear={handleClearStreaming}
            accessibilityLabel={`Streaming service, ${streamingLabel}`}
            clearAccessibilityLabel="Clear streaming filter"
            surface={filterSurface}
            colors={c}
            typography={typography}
            radii={radii}
          />
        </View>

        <FilterDivider />

        <View style={styles.filterBand}>
          <TouchableOpacity
            style={styles.advancedToggle}
            onPress={() => {
              Haptics.selectionAsync();
              setAdvancedExpanded((open) => !open);
            }}
            activeOpacity={0.78}
            accessibilityRole="button"
            accessibilityLabel={`${advancedExpanded ? 'Collapse' : 'Expand'} advanced filters`}
            accessibilityState={{ expanded: advancedExpanded }}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionLabel, { color: c.onSurface, ...typography.labelSm }]}>
                Advanced
              </Text>
              {advancedCriteriaActive ? (
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, marginTop: 2 }]}>
                  {vm.filters.mediaType === 'tv'
                    ? 'Year or sort customized'
                    : 'Year, runtime, or sort customized'}
                </Text>
              ) : (
                <Text style={[{ color: c.onSurfaceVariant, ...typography.labelSm, marginTop: 2 }]}>
                  {vm.filters.mediaType === 'tv'
                    ? 'Release year, sort order'
                    : 'Release year, runtime, sort order'}
                </Text>
              )}
            </View>
            <Ionicons
              name={advancedExpanded ? 'chevron-up-outline' : 'chevron-down-outline'}
              size={16}
              color={advancedCriteriaActive ? GOLD_ACCENT : c.onSurfaceVariant}
            />
          </TouchableOpacity>
        </View>

        {advancedExpanded && (
          <>
            <View style={styles.filterBand}>
              <SectionLabel
                label="Release Year"
                value={formatYearRange(vm.filters.fromYear, vm.filters.toYear)}
                colors={c}
                typography={typography}
              />
              <YearFilterControl
                fromYear={vm.filters.fromYear}
                toYear={vm.filters.toYear}
                onChange={handleYearChange}
                colors={c}
                typography={typography}
              />
            </View>

            {vm.filters.mediaType === 'movie' && (
              <>
                <FilterDivider />

                <View style={styles.filterBand}>
                  <SectionLabel
                    label="Runtime"
                    value={formatRuntimeRange(vm.filters.minRuntime, vm.filters.maxRuntime)}
                    colors={c}
                    typography={typography}
                  />
                  <RuntimeFilterControl
                    minRuntime={vm.filters.minRuntime}
                    maxRuntime={vm.filters.maxRuntime}
                    onChange={handleRuntimeChange}
                    colors={c}
                    typography={typography}
                  />
                </View>
              </>
            )}

            <FilterDivider />

            <View style={styles.filterBand}>
              <SectionLabel label="Sort" colors={c} typography={typography} />
              <SortByControl
                sortOptions={sortOptions}
                displayedSortBy={displayedSortBy}
                onChange={handleSortChange}
                colors={c}
                typography={typography}
                radii={radii}
              />
            </View>
          </>
        )}

        <View onLayout={handleResultsAnchorLayout}>
          <ProgrammeHairline style={styles.resultsHairline} />
          {rv.headerNode}
        </View>
      </>
    ),
    [
      vm.filters,
      vm.setMediaType,
      vm.clearQuickPicks,
      vm.genres,
      vm.genresLoading,
      vm.clearPreset,
      c,
      typography,
      radii,
      quickPickLanguages,
      vibeQuickPicks,
      applyLanguageQuickPick,
      applySmartTag,
      applyAiringQuickPick,
      applyGenre,
      handleUpdateGenreLogic,
      clearGenreFilters,
      handleRatingChange,
      handleTvStatusChange,
      handleSeasonsChange,
      languageLabel,
      languageActive,
      handleOpenLangModal,
      filterSurface,
      countryLabel,
      countryActive,
      handleOpenCountryModal,
      handleClearCountry,
      streamingActive,
      streamingLabel,
      openStreamingSheet,
      handleClearStreaming,
      advancedExpanded,
      advancedCriteriaActive,
      handleYearChange,
      handleRuntimeChange,
      sortOptions,
      displayedSortBy,
      handleSortChange,
      handleResultsAnchorLayout,
      rv.headerNode,
    ],
  );

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <FlatList
        ref={scrollRef}
        style={[styles.root, { backgroundColor: c.background }]}
        data={rv.gridData}
        numColumns={2}
        columnWrapperStyle={rv.gridData.length ? styles.gridColumnWrapper : undefined}
        keyExtractor={discoverKeyExtractor}
        renderItem={renderGridItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={rv.emptyNode}
        ListFooterComponent={rv.footerNode}
        onEndReached={handleEndReached}
        onEndReachedThreshold={1}
        removeClippedSubviews={Platform.OS === 'android'}
        initialNumToRender={4}
        maxToRenderPerBatch={6}
        windowSize={5}
        updateCellsBatchingPeriod={50}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + scale(12), paddingBottom: footerH + scale(16) },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        {...bottomNavScroll}
      />

      {/* Top safe-area scrim so scrolled content never collides with Android status bar icons */}
      <LinearGradient
        colors={[c.background, c.background, 'transparent']}
        locations={[0, 0.65, 1]}
        style={[styles.topSafeScrim, { height: insets.top + scale(16) }]}
        pointerEvents="none"
      />

      {/* ── Language Picker Modal (kept as Modal for keyboard support) ── */}
      <SearchablePickerModal
        visible={langModalVisible}
        onClose={() => setLangModalVisible(false)}
        title="Select Language"
        items={vm.languages}
        selectedCodes={selectedLanguageCodes}
        recentCodes={recentLanguageCodes}
        suggestedCodes={suggestedLanguageCodes}
        allLabel="ALL LANGUAGES"
        onToggle={(code) => {
          if (!selectedLanguageCodes.includes(code)) rememberRecentLanguage(code);
          vm.toggleIncludeLanguage(code);
        }}
        onClear={() => vm.clearPreset()}
        loading={vm.languagesLoading}
        colors={c}
        typography={typography}
        radii={radii}
      />

      {/* ── Country Picker Modal (kept as Modal for keyboard support) ── */}
      <SearchablePickerModal
        visible={countryModalVisible}
        onClose={() => setCountryModalVisible(false)}
        title="Select Country"
        items={vm.countries}
        selectedCodes={selectedOriginCountries}
        recentCodes={recentCountryCodes}
        suggestedCodes={POPULAR_COUNTRY_CODES}
        allLabel="ALL COUNTRIES"
        onToggle={(code) => {
          if (!selectedOriginCountries.includes(code)) rememberRecentCountry(code);
          vm.toggleFilterValue('originCountries', code);
        }}
        onClear={() => vm.updateFilter('originCountries', [])}
        loading={vm.countriesLoading}
        colors={c}
        typography={typography}
        radii={radii}
      />

      {/* ── Sticky action bar: Reset + Search (with live count) ── */}
      <ScrollToTopButton
        visible={showScrollToTop}
        onPress={scrollToTop}
        navVisibleBottomOffset={footerH + scale(12)}
      />
      <DiscoverStickyFooter
        colors={c}
        typography={typography}
        radii={radii}
        insetBottom={insets.bottom}
        footerH={footerH}
        onFooterLayout={handleFooterLayout}
        validationError={vm.validationError}
        onReset={vm.resetFilters}
        onSearch={handleSearch}
        loading={vm.loading}
        zeroMatches={zeroMatches}
        searchDisabled={searchDisabled}
        searchLabel={searchLabel}
        searchAccessibilityLabel={searchAccessibilityLabel}
      />
    </View>
  );
}

// ─── Shared Tri-State Legend & Quick Pick Chip ────────────────────────────────
// Maps each gesture to the exact chip styling it produces:
//   TAP  → Gold pill with checkmark (Included)
//   HOLD → Struck-out muted grey pill with close icon (Excluded)

function GestureLegendRow({ colors: c, typography, radii }) {
  return (
    <View style={genreStyles.legendRow}>
      <LinearGradient
        colors={ACTIVE_GOLD_GRADIENT}
        start={GRADIENT_START}
        end={GRADIENT_END}
        style={[genreStyles.legendSwatch, { borderRadius: radii.full }]}
      >
        <Ionicons name="checkmark" size={11} color={ACTIVE_GOLD_INK} />
      </LinearGradient>
      <Text style={[genreStyles.legendText, { color: c.onSurfaceVariant, ...typography.labelSm }]}>
        Tap to include
      </Text>
      <View
        style={[
          genreStyles.legendSwatch,
          {
            backgroundColor: EXCLUDED_CHIP_BG,
            borderRadius: radii.full,
            borderWidth: 1,
            borderColor: EXCLUDED_CHIP_BORDER,
            marginLeft: 18,
          },
        ]}
      >
        <Ionicons name="close" size={11} color={EXCLUDED_CHIP_TEXT} />
      </View>
      <Text style={[genreStyles.legendText, { color: c.onSurfaceVariant, ...typography.labelSm }]}>
        Hold to exclude
      </Text>
    </View>
  );
}

const TriStateQuickPickChip = React.memo(function TriStateQuickPickChip({
  label,
  state,
  onGesture,
  accessibilityCategory = 'quick pick',
  colors: c,
  typography,
  radii,
}) {
  const included = state === GENRE_STATE.INCLUDE;
  const excluded = state === GENRE_STATE.EXCLUDE;

  let chipBg = c.surfaceContainerHigh;
  let chipBorder = { borderWidth: 1, borderColor: GOLD_DIM };
  let textColor = c.onSurfaceVariant;
  let icon = null;
  let iconColor = null;

  if (included) {
    chipBg = GOLD_ACCENT;
    chipBorder = { overflow: 'hidden' };
    textColor = ACTIVE_GOLD_INK;
    icon = 'checkmark';
    iconColor = ACTIVE_GOLD_INK;
  } else if (excluded) {
    chipBg = EXCLUDED_CHIP_BG;
    chipBorder = { borderWidth: 1, borderColor: EXCLUDED_CHIP_BORDER };
    textColor = EXCLUDED_CHIP_TEXT;
    icon = 'close';
    iconColor = EXCLUDED_CHIP_TEXT;
  }

  const chipInner = (
    <>
      {icon && (
        <Ionicons name={icon} size={12} color={iconColor} style={{ marginRight: 3 }} />
      )}
      <Text
        style={[
          styles.chipText,
          { color: textColor, ...typography.labelSm },
          excluded && styles.chipTextExcluded,
        ]}
      >
        {label}
      </Text>
    </>
  );

  return (
    <TouchableOpacity
      onPress={() => {
        Haptics.selectionAsync();
        onGesture('tap');
      }}
      onLongPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onGesture('hold');
      }}
      delayLongPress={220}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${accessibilityCategory}${
        included ? ', included' : excluded ? ', excluded' : ''
      }`}
      accessibilityHint="Tap to include, long-press to exclude"
      accessibilityState={{ selected: included || excluded }}
      accessibilityActions={[{ name: 'longpress', label: excluded ? 'Clear' : 'Exclude' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'longpress') onGesture('hold');
      }}
    >
      {included ? (
        <LinearGradient
          colors={ACTIVE_GOLD_GRADIENT}
          start={GRADIENT_START}
          end={GRADIENT_END}
          style={[styles.chip, { borderRadius: radii.full }]}
        >
          {chipInner}
        </LinearGradient>
      ) : (
        <View
          style={[
            styles.chip,
            { borderRadius: radii.full, backgroundColor: chipBg },
            chipBorder,
          ]}
        >
          {chipInner}
        </View>
      )}
    </TouchableOpacity>
  );
});

// ─── Quick Picks Section ───────────────────────────────────────────────────────
// Unified two-gesture tri-state grammar across:
//   1. Languages & Regions (English, French, Danish, …, Non-English, European Union,
//      Middle East, Asian, African, Nordic, Latin America)
//   2. Vibes & Formats (Airing this week, Miniseries / Under 100m, Anime,
//      Based on a Book, True Story, Stand-Up, Hidden Gems, Documentary)

const QuickPicksSection = React.memo(function QuickPicksSection({
  languages,
  regionFilters,
  vibeFilters,
  filters,
  onApplyLanguage,
  onApplySmartTag,
  onApplyAiring,
  onApplyGenre,
  onClearAll,
  colors: c,
  typography,
  radii,
}) {
  const documentaryState = genreStateFor(DOCUMENTARY_GENRE_ID, filters);
  const airingState = airingStateFor(filters);

  const hasAnyQuickPick =
    (filters.languageCodes && filters.languageCodes.length > 0) ||
    (filters.excludeLanguageCodes && filters.excludeLanguageCodes.length > 0) ||
    !!filters.excludeEnglish ||
    (filters.includeSmartTags && filters.includeSmartTags.length > 0) ||
    (filters.excludeSmartTags && filters.excludeSmartTags.length > 0) ||
    !!filters.airingThisWeek ||
    !!filters.excludeAiringThisWeek ||
    documentaryState !== GENRE_STATE.NEUTRAL;

  // Build concise descriptions for any active smart tags so the user can see
  // exactly how regional & vibe filters scope the query (e.g. EU's 23 non-English
  // languages + 27 EU member states).
  const activeSmartSummaries = useMemo(() => {
    const items = [];
    const allSmart = [...regionFilters, ...vibeFilters];
    allSmart.forEach((f) => {
      if (filters.includeSmartTags?.includes(f.key)) {
        items.push({ key: f.key, label: f.label, text: f.includeDescription, included: true });
      } else if (filters.excludeSmartTags?.includes(f.key)) {
        items.push({ key: f.key, label: f.label, text: f.excludeDescription, included: false });
      }
    });
    return items;
  }, [regionFilters, vibeFilters, filters.includeSmartTags, filters.excludeSmartTags]);

  return (
    <View>
      <View style={styles.sectionRow}>
        <SectionLabel label="Quick picks" colors={c} typography={typography} />
        {hasAnyQuickPick && (
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync();
              onClearAll();
              if (documentaryState !== GENRE_STATE.NEUTRAL) {
                onApplyGenre(
                  DOCUMENTARY_GENRE_ID,
                  documentaryState === GENRE_STATE.INCLUDE ? 'tap' : 'hold',
                );
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Clear all quick picks"
          >
            <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm }]}>Clear all</Text>
          </TouchableOpacity>
        )}
      </View>

      <GestureLegendRow colors={c} typography={typography} radii={radii} />

      {/* Sub-group 1: Languages & Regions */}
      <Text
        style={[
          styles.quickPickSubheader,
          { color: c.onSurfaceVariant, ...typography.labelSm },
        ]}
      >
        LANGUAGES & REGIONS
      </Text>
      <View style={styles.chipWrap}>
        {regionFilters.map((region) => (
          <TriStateQuickPickChip
            key={region.key}
            label={region.label}
            state={smartTagStateFor(region.key, filters)}
            onGesture={(gesture) => onApplySmartTag(region.key, gesture)}
            accessibilityCategory="region filter"
            colors={c}
            typography={typography}
            radii={radii}
          />
        ))}
        {languages.map((lang) => (
          <TriStateQuickPickChip
            key={`lang:${lang.code}`}
            label={lang.label}
            state={languageStateFor(lang.code, filters)}
            onGesture={(gesture) => onApplyLanguage(lang.code, gesture)}
            accessibilityCategory="language filter"
            colors={c}
            typography={typography}
            radii={radii}
          />
        ))}
      </View>

      {/* Sub-group 2: Vibes & Formats */}
      <Text
        style={[
          styles.quickPickSubheader,
          { color: c.onSurfaceVariant, ...typography.labelSm, marginTop: 10 },
        ]}
      >
        VIBES & FORMATS
      </Text>
      <View style={styles.chipWrap}>
        {filters.mediaType === 'tv' && (
          <TriStateQuickPickChip
            key="airing-this-week"
            label="Airing this week"
            state={airingState}
            onGesture={onApplyAiring}
            accessibilityCategory="schedule filter"
            colors={c}
            typography={typography}
            radii={radii}
          />
        )}
        {vibeFilters.map((vibe) => (
          <TriStateQuickPickChip
            key={vibe.key}
            label={vibe.label}
            state={smartTagStateFor(vibe.key, filters)}
            onGesture={(gesture) => onApplySmartTag(vibe.key, gesture)}
            accessibilityCategory="vibe filter"
            colors={c}
            typography={typography}
            radii={radii}
          />
        ))}
        <TriStateQuickPickChip
          key="genre:documentary"
          label="Documentary"
          state={documentaryState}
          onGesture={(gesture) => onApplyGenre(DOCUMENTARY_GENRE_ID, gesture)}
          accessibilityCategory="genre filter"
          colors={c}
          typography={typography}
          radii={radii}
        />
      </View>

      {activeSmartSummaries.length > 0 && (
        <View style={{ marginTop: 6 }}>
          {activeSmartSummaries.map((item) => {
            const accentColor = item.included ? GOLD_ACCENT : c.onSurfaceVariant;
            return (
              <View
                key={item.key}
                style={[
                  genreStyles.smartTagInfo,
                  {
                    backgroundColor: accentColor + '10',
                    borderRadius: radii.sm,
                    borderLeftColor: accentColor,
                    marginLeft: 0,
                    marginBottom: 6,
                  },
                ]}
              >
                <Text style={[{ color: c.onSurfaceVariant, ...typography.labelSm }]}>
                  <Text style={{ color: item.included ? GOLD_ACCENT : c.onSurface, fontWeight: '700' }}>
                    {`${item.label}: `}
                  </Text>
                  {item.text}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
});

// ─── Inline Picker Button ──────────────────────────────────────────────────────
// The Language / Country control: opens a searchable value picker, shows the
// current selection, and offers an inline clear. Replaces the old nested
// "Language & Country" sheet-that-opened-another-sheet.

const InlinePickerButton = React.memo(function InlinePickerButton({
  icon,
  label,
  active,
  onOpen,
  onClear,
  accessibilityLabel,
  clearAccessibilityLabel,
  surface,
  colors: c,
  typography,
  radii,
}) {
  return (
    <TouchableOpacity
      style={[
        styles.pickerButton,
        {
          backgroundColor: surface,
          borderRadius: radii.md,
          borderColor: active ? GOLD_ACCENT + '55' : GOLD_DIM,
        },
      ]}
      onPress={onOpen}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Ionicons
        name={icon}
        size={16}
        color={active ? GOLD_ACCENT : c.onSurfaceVariant}
        style={{ marginRight: 8 }}
      />
      <Text
        style={[
          { flex: 1, color: active ? c.onSurface : c.onSurfaceVariant, ...typography.bodyMd },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {active && (
        <TouchableOpacity
          onPress={onClear}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={clearAccessibilityLabel}
        >
          <Ionicons name="close-circle-outline" size={16} color={c.onSurfaceVariant} />
        </TouchableOpacity>
      )}
      <Ionicons
        name="chevron-down-outline"
        size={16}
        color={c.onSurfaceVariant}
        style={{ marginLeft: 4 }}
      />
    </TouchableOpacity>
  );
});

// ─── More Filters Bottom Sheet ───────────────────────────────────────────────

const SortByControl = React.memo(function SortByControl({ sortOptions, displayedSortBy, onChange, colors: c, typography, radii }) {
  return (
    <View style={styles.hScrollWrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.hScroll, { marginBottom: 8 }]}
        contentContainerStyle={styles.hChipRow}
      >
        {sortOptions.map((opt) => {
          const active = displayedSortBy === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              onPress={() => {
                Haptics.selectionAsync();
                onChange(opt.value);
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Sort by ${opt.label}`}
              accessibilityState={{ selected: active }}
            >
              {active ? (
                <LinearGradient
                  colors={ACTIVE_GOLD_GRADIENT}
                  start={GRADIENT_START}
                  end={GRADIENT_END}
                  style={[styles.chip, { borderRadius: radii.md }]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.chipTextUpper,
                      { color: ACTIVE_GOLD_INK, ...typography.labelSm },
                    ]}
                  >
                    {hugLabel(opt.label)}
                  </Text>
                </LinearGradient>
              ) : (
                <View
                  style={[
                    styles.chip,
                    {
                      borderRadius: radii.md,
                      backgroundColor: c.surfaceContainerHigh,
                      borderWidth: 1,
                      borderColor: GOLD_DIM,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.chipTextUpper,
                      { color: c.onSurfaceVariant, ...typography.labelSm },
                    ]}
                  >
                    {hugLabel(opt.label)}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <LinearGradient
        colors={['transparent', c.background]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.hScrollRightFade}
        pointerEvents="none"
      />
    </View>
  );
});

// ─── Genre Filter Section ─────────────────────────────────────────────────────
// One two-gesture grammar for the whole section: TAP a genre (or smart filter)
// to include it, LONG-PRESS to exclude it. Tap again clears an include; long-
// press again (or tap) clears an exclude. No tabs, no per-tab colour remapping —
// a chip means exactly one thing at all times, and exclude is always one gesture
// away instead of routed through a transient include.

const GenreFilterSection = React.memo(function GenreFilterSection({
  genres,
  genresLoading,
  genreIds,
  genreLogic,
  excludeGenreIds,
  onApplyGenre,
  onUpdateGenreLogic,
  onClearAll,
  colors: c,
  typography,
  radii,
}) {
  const hasAnySelection = genreIds.length > 0 || excludeGenreIds.length > 0;

  return (
    <View>
      {/* ── Section header ── */}
      <View style={styles.sectionRow}>
        <SectionLabel label="Genres" colors={c} typography={typography} />
        {hasAnySelection && (
          <TouchableOpacity
            onPress={onClearAll}
            accessibilityRole="button"
            accessibilityLabel="Clear all genre filters"
          >
            <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm }]}>Clear all</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ── Legend: the single explainer for the section — maps each gesture to
          the exact chip styling it produces (a struck grey chip = excluded). ── */}
      <GestureLegendRow colors={c} typography={typography} radii={radii} />

      {/* ── AND / OR logic — governs how included genres combine. Only shown with
          2+ included genres, where the combinator actually changes results. ── */}
      {genreIds.length > 1 && (
        <View style={[genreStyles.logicRow]}>
          <Text style={[{ color: c.onSurfaceVariant, ...typography.labelSm, marginRight: 8 }]}>
            Match:
          </Text>
          <View
            style={[
              styles.logicPill,
              { backgroundColor: c.surfaceContainerHigh, borderRadius: radii.full },
            ]}
          >
            {['AND', 'OR'].map((mode) => {
              const active = genreLogic === mode;
              return (
                <TouchableOpacity
                  key={mode}
                  onPress={() => {
                    if (genreLogic !== mode) {
                      Haptics.selectionAsync();
                    }
                    onUpdateGenreLogic(mode);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${mode} genre matching`}
                  accessibilityState={{ selected: active }}
                >
                  {active ? (
                    <LinearGradient
                      colors={ACTIVE_GOLD_GRADIENT}
                      start={GRADIENT_START}
                      end={GRADIENT_END}
                      style={[styles.logicOption, { borderRadius: radii.full }]}
                    >
                      <Text
                        style={[
                          {
                            color: ACTIVE_GOLD_INK,
                            ...typography.labelSm,
                            fontWeight: '700',
                          },
                        ]}
                      >
                        {mode}
                      </Text>
                    </LinearGradient>
                  ) : (
                    <View style={styles.logicOption}>
                      <Text
                        style={[
                          {
                            color: c.onSurfaceVariant,
                            ...typography.labelSm,
                            fontWeight: '700',
                          },
                        ]}
                      >
                        {mode}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
          <Text
            style={[{ color: c.onSurfaceVariant, ...typography.labelSm, marginLeft: 8, flex: 1 }]}
            numberOfLines={1}
          >
            {genreLogic === 'AND' ? 'all included genres' : 'any included genre'}
          </Text>
        </View>
      )}

      {/* ── Genre chips (tri-state) ── */}
      {genresLoading ? (
        <GenreChipSkeleton count={10} />
      ) : (
        <View style={styles.chipWrap}>
          {genres.map((genre) => {
            const included = genreIds.includes(genre.id);
            const excluded = excludeGenreIds.includes(genre.id);
            let chipBg = c.surfaceContainerHigh;
            let chipBorder = { borderWidth: 1, borderColor: GOLD_DIM };
            let textColor = c.onSurfaceVariant;
            let icon = null;
            let iconColor = null;
            if (included) {
              chipBg = GOLD_ACCENT;
              chipBorder = { overflow: 'hidden' };
              textColor = ACTIVE_GOLD_INK;
              icon = 'checkmark';
              iconColor = ACTIVE_GOLD_INK;
            } else if (excluded) {
              chipBg = EXCLUDED_CHIP_BG;
              chipBorder = { borderWidth: 1, borderColor: EXCLUDED_CHIP_BORDER };
              textColor = EXCLUDED_CHIP_TEXT;
              icon = 'close';
              iconColor = EXCLUDED_CHIP_TEXT;
            }

            const genreChipInner = (
              <>
                {icon && (
                  <Ionicons name={icon} size={12} color={iconColor} style={{ marginRight: 3 }} />
                )}
                <Text
                  style={[
                    styles.chipText,
                    { color: textColor, ...typography.labelSm },
                    excluded && styles.chipTextExcluded,
                  ]}
                >
                  {genre.name}
                </Text>
              </>
            );

            return (
              <TouchableOpacity
                key={genre.id}
                onPress={() => {
                  Haptics.selectionAsync();
                  onApplyGenre(genre.id, 'tap');
                }}
                onLongPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onApplyGenre(genre.id, 'hold');
                }}
                delayLongPress={220}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`${genre.name} genre${
                  included ? ', included' : excluded ? ', excluded' : ''
                }`}
                accessibilityHint="Tap to include, long-press to exclude"
                accessibilityState={{ selected: included || excluded }}
                accessibilityActions={[
                  { name: 'longpress', label: excluded ? 'Clear' : 'Exclude' },
                ]}
                onAccessibilityAction={(e) => {
                  if (e.nativeEvent.actionName === 'longpress') onApplyGenre(genre.id, 'hold');
                }}
              >
                {included ? (
                  <LinearGradient
                    colors={ACTIVE_GOLD_GRADIENT}
                    start={GRADIENT_START}
                    end={GRADIENT_END}
                    style={[styles.chip, { borderRadius: radii.full }]}
                  >
                    {genreChipInner}
                  </LinearGradient>
                ) : (
                  <View
                    style={[
                      styles.chip,
                      { borderRadius: radii.full, backgroundColor: chipBg },
                      chipBorder,
                    ]}
                  >
                    {genreChipInner}
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
});

// ─── Active Filter Pill Strip ─────────────────────────────────────────────────
const ActiveFilterPillStrip = React.memo(function ActiveFilterPillStrip({
  pills,
  onEditFilters,
  colors: c,
  typography,
  radii,
}) {
  if (!pills || pills.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.activePillsScroll}
      contentContainerStyle={styles.activePillsRow}
    >
      <TouchableOpacity
        onPress={() => {
          Haptics.selectionAsync();
          onEditFilters?.();
        }}
        activeOpacity={0.8}
        style={[
          styles.editFiltersPill,
          {
            backgroundColor: GOLD_ACCENT + '18',
            borderColor: GOLD_ACCENT + '55',
            borderRadius: radii.full,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Edit filters, scroll to top"
      >
        <Ionicons
          name="options-outline"
          size={13}
          color={GOLD_ACCENT}
          style={{ marginRight: 5 }}
        />
        <Text style={[styles.activePillText, { color: GOLD_ACCENT, ...typography.labelSm }]}>
          Edit Filters
        </Text>
      </TouchableOpacity>

      {pills.map((pill) => (
        <TouchableOpacity
          key={pill.key}
          onPress={() => {
            Haptics.selectionAsync();
            pill.onRemove?.();
          }}
          activeOpacity={0.8}
          style={[
            styles.activeFilterPill,
            {
              backgroundColor: pill.excluded ? EXCLUDED_CHIP_BG : c.surfaceContainerHigh,
              borderColor: pill.excluded ? EXCLUDED_CHIP_BORDER : GOLD_DIM,
              borderRadius: radii.full,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${pill.label} filter`}
        >
          <Text
            style={[
              styles.activePillText,
              {
                color: pill.excluded ? EXCLUDED_CHIP_TEXT : c.onSurface,
                ...typography.labelSm,
              },
              pill.excluded && styles.chipTextExcluded,
            ]}
            numberOfLines={1}
          >
            {pill.label}
          </Text>
          <Ionicons
            name="close"
            size={13}
            color={pill.excluded ? EXCLUDED_CHIP_TEXT : c.onSurfaceVariant}
            style={{ marginLeft: 5 }}
          />
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
});

// ─── Results View ─────────────────────────────────────────────────────────────
// Computes the four FlatList slots — the grid data, the section header (rides in
// ListHeaderComponent under the filters), the empty/placeholder node, and the
// footer (load-more / retry / end-of-results) — for whichever state Discover is
// in. Pure: it builds elements but mounts nothing, so the parent FlatList owns
// scrolling and virtualization.
function buildResultsView({
  vm,
  colors: c,
  typography,
  radii,
  activeFilterPills = [],
  onEditFilters,
}) {
  const {
    loading,
    error,
    errorInfo,
    clearError,
    hasSearched,
    results,
    totalResults,
    hasMore,
    loadingMore,
    loadMore,
    loadMoreError,
    clearLoadMoreError,
    enrichingResults,
  } = vm;

  const empty = {
    gridData: [],
    headerNode: null,
    emptyNode: null,
    footerNode: null,
    showAirDay: false,
  };

  // Only skeleton on a first search. A refine keeps the previous grid on screen
  // (see search() — it no longer blanks results) and swaps under an inline
  // "updating" badge instead of flickering to a skeleton.
  if (loading && results.length === 0) {
    return {
      ...empty,
      headerNode: <ProgrammeSectionHeader eyebrow="RESULTS" title="Searching" />,
      emptyNode: <ResultsSkeleton count={4} />,
    };
  }

  if (error) {
    return {
      ...empty,
      emptyNode: (
        <View style={styles.stateBox}>
          <EmptyState
            variant={errorInfo?.severity === 'offline' ? 'offline' : 'service'}
            title={errorInfo?.title || 'Something went wrong'}
            description={error}
            primaryAction={{
              label: 'Refresh',
              icon: 'refresh-outline',
              onPress: () => {
                clearError();
                vm.search();
              },
              accessibilityLabel: 'Refresh discover results',
            }}
            compact
          />
        </View>
      ),
    };
  }

  if (!hasSearched) {
    // Pre-search: show the Trakt trending rail already fetched on mount instead
    // of a blank prompt — the screen gives value on arrival. Falls back to the
    // prompt only if trending is genuinely unavailable.
    if (vm.trendingLoading && vm.trendingResults.length === 0) {
      return {
        ...empty,
        headerNode: <ProgrammeSectionHeader eyebrow="TRENDING" title="Trending now" />,
        emptyNode: <ResultsSkeleton count={4} />,
      };
    }
    if (vm.trendingResults.length > 0) {
      // The trending rail is a single fixed page, so it has no footer and
      // onEndReached is inert here (handleEndReached bails when !hasSearched).
      return {
        ...empty,
        gridData: vm.trendingResults,
        headerNode: (
          <View style={styles.resultsHeader}>
            <ProgrammeSectionHeader
              eyebrow="TRENDING"
              title="Trending now"
              subtitle="Popular this week — or set your filters and search"
            />
          </View>
        ),
      };
    }
    return {
      ...empty,
      emptyNode: (
        <View style={styles.stateBox}>
          <View style={[styles.stateIconCircle, { backgroundColor: GOLD_ACCENT + '15' }]}>
            <Ionicons name="telescope-outline" size={48} color={GOLD_ACCENT} />
          </View>
          <Text style={[styles.stateEyebrow, { color: GOLD_ACCENT, ...typography.labelSm }]}>
            PROGRAMME
          </Text>
          <Text
            style={[
              { color: c.onSurface, ...typography.titleLg, textAlign: 'center', marginBottom: 8 },
            ]}
          >
            Set your filters
          </Text>
          <Text style={[{ color: c.onSurfaceVariant, ...typography.bodyMd, textAlign: 'center' }]}>
            Adjust the filters above and tap "Search" to explore.
          </Text>
        </View>
      ),
    };
  }

  if (results.length === 0) {
    const airingFilterActive = vm.filters.airingThisWeek && vm.filters.mediaType === 'tv';

    return {
      ...empty,
      emptyNode: (
        <View style={styles.stateBox}>
          <EmptyState
            variant="empty"
            title={
              airingFilterActive
                ? 'Nothing airing in the next 7 days with these filters'
                : 'No matches found'
            }
            description={
              airingFilterActive
                ? 'Nothing is scheduled this week under these filters. Try clearing a few, or check back as new episodes are announced.'
                : "We couldn't find anything with those filters. Clear a few choices and search again."
            }
            primaryAction={{
              label: 'Clear Filters',
              icon: 'close-circle-outline',
              onPress: vm.resetFilters,
              accessibilityLabel: 'Clear discover filters',
            }}
            secondaryAction={{
              label: 'Search Again',
              onPress: vm.search,
              accessibilityLabel: 'Search again with current filters',
            }}
            compact
          />
        </View>
      ),
    };
  }

  const airingFilterActive = vm.filters.airingThisWeek && vm.filters.mediaType === 'tv';
  // The airing count is now server-truthful (air_date window returns a real
  // total_results), so it's the same honest `totalResults` every other query uses
  // — no more "however many of page 1 survived the client sieve".
  const resultCount = totalResults;

  const headerNode = (
    <View>
      <View style={styles.resultsHeader}>
        <ProgrammeSectionHeader eyebrow="RESULTS" title="Programme" />
        <View style={styles.resultsHeaderBadges}>
          {loading && (
            <View
              style={[
                styles.enrichmentBadge,
                {
                  backgroundColor: c.surfaceContainerHigh,
                  borderRadius: radii.full,
                  borderColor: GOLD_DIM,
                },
              ]}
            >
              <SkeletonBlock style={styles.enrichmentDot} />
              <Text
                style={[
                  {
                    color: c.onSurfaceVariant,
                    ...typography.labelSm,
                    fontWeight: '700',
                    marginLeft: 6,
                  },
                ]}
              >
                updating
              </Text>
            </View>
          )}
          {vm.resultsStale && !loading && (
            <View
              style={[
                styles.countBadge,
                { backgroundColor: c.surfaceContainerHigh, borderRadius: radii.full },
              ]}
            >
              <Text style={[{ color: c.onSurfaceVariant, ...typography.labelSm, fontWeight: '700' }]}>
                Filters changed
              </Text>
            </View>
          )}
          {enrichingResults && (
            <View
              style={[
                styles.enrichmentBadge,
                {
                  backgroundColor: c.surfaceContainerHigh,
                  borderRadius: radii.full,
                  borderColor: GOLD_DIM,
                },
              ]}
            >
              <SkeletonBlock style={styles.enrichmentDot} />
              <Text
                style={[
                  {
                    color: c.onSurfaceVariant,
                    ...typography.labelSm,
                    fontWeight: '700',
                    marginLeft: 6,
                  },
                ]}
              >
                ratings
              </Text>
            </View>
          )}
          <View
            style={[
              styles.countBadge,
              { backgroundColor: GOLD_ACCENT + '18', borderRadius: radii.full },
            ]}
          >
            <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700' }]}>
              {vm.totalResultsEstimated && resultCount > 0 ? '~' : ''}
              {resultCount.toLocaleString()} found
            </Text>
          </View>
        </View>
      </View>
      <ActiveFilterPillStrip
        pills={activeFilterPills}
        onEditFilters={onEditFilters}
        colors={c}
        typography={typography}
        radii={radii}
      />
    </View>
  );

  // Footer: the load-more skeleton while a page is in flight (auto or manual),
  // then either the inline retry (on a failed page) or the manual "Load More"
  // fallback (Rec #1 keeps it for a fast flick past the prefetch trigger), then
  // the honest end-of-results line.
  const footerNode = (
    <View>
      {!loading && loadingMore && <LoadMoreSkeleton />}

      {!loading && !loadingMore && loadMoreError ? (
        <TouchableOpacity
          style={[
            styles.loadMoreBtn,
            styles.loadMoreErrorBtn,
            {
              backgroundColor: c.error + '12',
              borderRadius: radii.md,
              borderColor: c.error + '44',
            },
          ]}
          onPress={() => {
            clearLoadMoreError();
            loadMore();
          }}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Retry loading more results"
        >
          <Ionicons name="refresh-outline" size={16} color={c.error} />
          <Text
            style={[{ color: c.error, ...typography.labelSm, fontWeight: '800', marginLeft: 6 }]}
          >
            Couldn't load more. Tap to retry.
          </Text>
        </TouchableOpacity>
      ) : (
        !loading &&
        !loadingMore &&
        hasMore && (
          <TouchableOpacity
            style={[
              styles.loadMoreBtn,
              {
                backgroundColor: c.surfaceContainerHigh,
                borderRadius: radii.md,
                borderColor: GOLD_DIM,
              },
            ]}
            onPress={loadMore}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Load more results"
          >
            <Ionicons name="chevron-down-outline" size={16} color={GOLD_ACCENT} />
            <Text
              style={[
                { color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700', marginLeft: 6 },
              ]}
            >
              Load More
            </Text>
          </TouchableOpacity>
        )
      )}

      {!loading && !hasMore && results.length > 0 && (
        <Text style={[styles.endText, { color: c.onSurfaceVariant, ...typography.labelSm }]}>
          — End of results —
        </Text>
      )}
    </View>
  );

  return {
    gridData: results,
    headerNode,
    emptyNode: null,
    footerNode,
    showAirDay: airingFilterActive,
  };
}

// A result tile: the poster (with its always-visible bookmark button) plus an
// OMDb ratings footnote. Saving goes through the one visible bookmark control on
// the poster — there is no hidden swipe gesture; a swipe-action is a list-row
// idiom that only fought the grid's own vertical scroll here.

const DiscoverCard = React.memo(function DiscoverCard({
  item,
  colors: c,
  typography,
  radii,
  onSelectItem,
  onToggleWatchlist,
  isSaved,
  showAirDay = false,
}) {
  const handlePress = useCallback(() => onSelectItem?.(item), [onSelectItem, item]);
  const handleToggle = useCallback(
    () => onToggleWatchlist?.(item),
    [onToggleWatchlist, item],
  );
  const omdb = item.omdbRatings || {};
  const imdbRating = omdb.imdbRating ? omdb.imdbRating.replace('/10', '') : null;
  const rottenTomatoes = omdb.rottenTomatoes || null;

  // The poster already letters the title (and MediaArtwork renders it in-frame for
  // the posterless tail), so we drop GridPosterCard's caption entirely — no title,
  // no media-type icon/label. All surviving metadata is one line we own here.
  // Lead with the air day (only under the TV "airing this week" filter) or the
  // release year; IMDb / Rotten Tomatoes follow. Content rating (PG-13/R/TV-MA) is
  // intentionally gone.
  const isAirDay = showAirDay && !!item.airDay;
  const leadMeta = isAirDay ? item.airDay : item.year ? String(item.year) : null;
  // Ratings trail the lead; under the airing filter the lead is the air day,
  // rendered gold + bold so the grid reads as a chronological agenda rather than
  // a poster wall with a date buried in grey.
  const seasonsLabel =
    item.mediaType === 'tv' && item.numberOfSeasons
      ? formatSeasonsCountLabel(item.numberOfSeasons)
      : null;
  const restParts = [
    seasonsLabel,
    imdbRating ? `IMDb ${imdbRating}` : null,
    rottenTomatoes ? `RT ${rottenTomatoes}` : null,
  ].filter(Boolean);

  return (
    <TouchableOpacity
      style={styles.gridCard}
      onPress={handlePress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`Open details for ${item.title}`}
    >
      <GridPosterCard
        item={item}
        colors={c}
        typography={typography}
        radii={radii}
        pressable={false}
        showCaption={false}
        posterSize="w500"
        saved={isSaved}
        onToggleWatchlist={onToggleWatchlist ? handleToggle : undefined}
      />
      {(leadMeta || restParts.length > 0) && (
        <Text
          style={[styles.omdbMetaLine, { color: c.onSurfaceVariant, ...typography.labelSm }]}
          numberOfLines={1}
        >
          {leadMeta ? (
            isAirDay ? (
              <Text style={{ color: GOLD_ACCENT, fontWeight: '700' }}>{leadMeta}</Text>
            ) : (
              leadMeta
            )
          ) : null}
          {leadMeta && restParts.length > 0 ? ' · ' : ''}
          {restParts.join(' · ')}
        </Text>
      )}
    </TouchableOpacity>
  );
});

// ─── Micro Components ──────────────────────────────────────────────────────────

const SectionLabel = React.memo(function SectionLabel({ label, value, colors, typography }) {
  // With a `value`, the label carries a live readout on the right — the current
  // range made legible (e.g. "RATING · 7+"), so a bound like the default 7.0 floor
  // announces itself instead of hiding inside a control.
  if (value) {
    return (
      <View style={styles.rangeLabelRow}>
        <Text
          style={[
            styles.sectionLabel,
            { color: colors.onSurface, ...typography.labelSm, marginBottom: 0 },
          ]}
        >
          {label}
        </Text>
        <Text style={[styles.rangeReadout, { color: GOLD_ACCENT, ...typography.labelSm }]}>
          {value}
        </Text>
      </View>
    );
  }
  return (
    <Text style={[styles.sectionLabel, { color: colors.onSurface, ...typography.labelSm }]}>
      {label}
    </Text>
  );
});

// ─── Picker Sheet Styles ───────────────────────────────────────────────────────

const pickerStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 46,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    minHeight: 36,
    fontSize: 16,
    lineHeight: 20,
    paddingVertical: 4,
    includeFontPadding: false,
  },
  // Fixed height (not minHeight) so the getItemLayout offset table stays exact;
  // labels are numberOfLines={1} so a long name can't grow the row.
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    height: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.2)',
  },
  sectionHeader: {
    height: 40,
    justifyContent: 'flex-end',
    paddingBottom: 8,
    paddingHorizontal: 4,
  },
  selectedScroll: {
    maxHeight: 44,
    marginBottom: 8,
  },
  selectedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
    paddingRight: 8,
  },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
  },
});

const genreStyles = StyleSheet.create({
  tabRow: {
    flexDirection: 'row',
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  legendSwatch: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  legendText: {
    fontWeight: '600',
  },
  infoBanner: {
    flexDirection: 'row',
    padding: 12,
    borderLeftWidth: 4,
    marginBottom: 16,
  },
  smartTagsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  smartTagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  smartTagBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginLeft: 12,
  },
  smartTagInfo: {
    padding: 12,
    borderLeftWidth: 2,
    marginBottom: 12,
    marginLeft: 8,
  },
});

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1 },
  atmosphereTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: scale(220),
    zIndex: 0,
  },
  content: {
    paddingHorizontal: GRID_PAD,
  },

  mediaTabsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: scale(28),
    marginBottom: scale(4),
  },
  mediaTab: {
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: scale(4),
    position: 'relative',
  },
  mediaTabLabel: {
    fontWeight: '600',
    letterSpacing: 1,
    paddingEnd: 2,
    textTransform: 'uppercase',
  },
  mediaTabLabelActive: {
    fontWeight: '800',
  },
  mediaTabUnderline: {
    position: 'absolute',
    bottom: 2,
    height: 2,
    width: '100%',
    borderRadius: 1,
  },

  filterBand: {
    paddingVertical: scale(14),
  },
  advancedToggle: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 48,
  },
  filterHairline: {
    marginBottom: 0,
  },
  resultsHairline: {
    marginBottom: scale(24),
    marginTop: scale(8),
  },

  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: scale(12),
  },
  sectionLabel: {
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: scale(12),
    paddingEnd: 2,
    textTransform: 'uppercase',
    fontSize: scale(11),
  },

  logicPill: { flexDirection: 'row', padding: 3 },
  logicOption: {
    minHeight: 44,
    minWidth: 48,
    paddingHorizontal: 12,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },

  presetRow: { flexDirection: 'row', gap: 8, paddingVertical: 4, paddingRight: GRID_PAD },
  presetCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    minHeight: 44,
  },
  presetLabel: {
    fontWeight: '800',
    letterSpacing: 0.4,
    fontSize: scale(12),
  },
  quickPickSubheader: {
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 8,
    paddingHorizontal: 2,
    textTransform: 'uppercase',
    fontSize: scale(10),
  },
  quickPickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    minHeight: 42,
  },

  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    minHeight: 44,
    justifyContent: 'center',
  },
  chipText: { fontWeight: '700' },
  chipTextExcluded: { textDecorationLine: 'line-through' },
  chipTextUpper: {
    fontWeight: '800',
    letterSpacing: 0.6,
    paddingEnd: 2,
    textTransform: 'uppercase',
    fontSize: scale(10),
    includeFontPadding: false,
  },
  hScrollWrap: {
    position: 'relative',
    marginHorizontal: -GRID_PAD,
  },
  hScroll: { marginBottom: 4 },
  hChipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
    paddingLeft: GRID_PAD,
    paddingRight: GRID_PAD + scale(24),
  },
  hScrollRightFade: {
    position: 'absolute',
    top: 0,
    bottom: 8,
    right: 0,
    width: scale(24),
  },
  topSafeScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },

  moreFiltersBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 4,
    minHeight: 48,
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 4,
    minHeight: 48,
  },

  rangeLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: scale(12),
    gap: 12,
  },
  rangeReadout: {
    fontWeight: '800',
    letterSpacing: 0.4,
    fontSize: scale(11),
  },

  validationText: { flex: 1 },

  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: GRID_PAD,
    paddingTop: scale(12),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.08)',
    zIndex: 20,
  },
  validationBannerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    marginBottom: 12,
  },
  actionRow: { flexDirection: 'row', gap: 12 },
  resetBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 48,
  },
  searchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    minHeight: 48,
    width: '100%',
  },
  // Shared label styling for the two footer actions (Reset / Search). Now that
  // both are text-only, the button's own justifyContent centres the label — no
  // flex:1 width hack needed to balance a vanished icon.
  actionBtnText: {
    fontWeight: '800',
    letterSpacing: 0.8,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  searchBtnLoader: {
    borderRadius: 8,
    height: 16,
    overflow: 'hidden',
    width: 16,
  },

  stateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 32,
  },
  stateEyebrow: {
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 8,
    paddingEnd: 3,
    textTransform: 'uppercase',
  },
  stateIconCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },

  resultsSection: { marginBottom: 32 },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: scale(12),
    gap: 12,
  },
  activePillsScroll: {
    marginBottom: scale(16),
  },
  activePillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
    paddingRight: GRID_PAD,
  },
  editFiltersPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: scale(34),
    borderWidth: 1,
  },
  activeFilterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 7,
    minHeight: scale(34),
    borderWidth: 1,
  },
  activePillText: {
    fontWeight: '700',
  },
  resultsHeaderBadges: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: scale(4) },
  countBadge: { paddingHorizontal: 12, paddingVertical: 5 },
  enrichmentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  enrichmentDot: {
    borderRadius: 7,
    height: 14,
    width: 14,
  },

  gridCard: { width: GRID_COL_W },
  resultsGrid: {
    paddingHorizontal: 0,
  },
  // 2-up poster rows in the FlatList: one GRID_GAP between the columns and one
  // below each row, matching the old PosterGrid `gap`. Each card is a fixed
  // GRID_COL_W, so a lone trailing item stays left-aligned (no spacer needed).
  gridColumnWrapper: {
    gap: GRID_GAP,
    marginBottom: GRID_GAP,
  },
  omdbMetaLine: { marginTop: 4, fontWeight: '600', letterSpacing: 0.2 },

  loadMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    marginTop: 24,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 48,
  },
  loadMoreErrorBtn: { paddingHorizontal: 12 },
  endText: {
    textAlign: 'center',
    marginTop: 24,
    letterSpacing: 1,
    paddingEnd: 2,
    textTransform: 'uppercase',
    fontSize: scale(10),
    fontWeight: '700',
  },
  streamingTextButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  streamingTextLabel: {
    letterSpacing: 0.2,
  },
  streamingClearButton: {
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
});
