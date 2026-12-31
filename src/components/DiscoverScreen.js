import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  Animated,
  Modal,
  Pressable,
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
  LoadMoreSkeleton,
  PickerListSkeleton,
  SkeletonBlock,
} from './SkeletonLoaders';
import { resolveLanguageLabel } from '../lib/languages';
import {
  LANGUAGE_QUICK_PICK_PRESETS,
  findPreset,
} from '../lib/languagePresets';
import {
  COUNTRY_QUICK_PICK_PRESETS,
  findCountryPreset,
} from '../lib/countryPresets';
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
  languagePresetStateFor,
  countryPresetStateFor,
  airingStateFor,
  reduceTriState,
} from '../lib/genreTriState';
import {
  formatRatingRange,
  formatYearRange,
  formatRuntimeRange,
  formatSeasonsRange,
  formatSeasonsCountLabel,
  formatTvStatus,
} from '../lib/discoverRanges';
import { RatingFilterControl } from './RatingFilterControl';
import { YearFilterControl } from './YearFilterControl';
import { RuntimeFilterControl } from './RuntimeFilterControl';
import { SeasonsFilterControl } from './SeasonsFilterControl';
import { TvStatusFilterControl } from './TvStatusFilterControl';
import { shouldPrefetchNextPage } from '../lib/discoverPagination';
import { hugLabel } from '../utils/labelText';
import { scale } from '../utils/responsive';
import { GOLD_ACCENT, GRID_PAD, GRID_GAP, FADE_MS, GRID_COL_W } from '../theme/programme';
import { ProgrammeSectionHeader } from './ProgrammeSectionHeader';
import { ProgrammeHairline } from './ProgrammeHairline';
import { GridPosterCard } from './GridPosterCard';
import { useBottomSheet } from './StackBottomSheet';
import { DiscoverStreamingSheet } from './DiscoverStreamingSheet';
import {
  ACTIVE_GOLD_GRADIENT,
  ACTIVE_GOLD_INK,
  DiscoverChip,
  EXCLUDED_CHIP_BG,
  EXCLUDED_CHIP_TEXT,
} from './DiscoverChip';
import { DiscoverGenreSection } from './DiscoverGenreSection';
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

const DOCUMENTARY_GENRE_ID = 99;
const PICKER_ROW_GRADIENT = ['rgba(212, 168, 83, 0.22)', 'rgba(212, 168, 83, 0.04)'];
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };
const HORIZONTAL_GRADIENT_END = { x: 1, y: 0 };
const RIPPLE_SUBTLE = { color: 'rgba(212, 168, 83, 0.16)', borderless: false };
const RIPPLE_PRIMARY = { color: 'rgba(17, 14, 8, 0.18)', borderless: false };

const discoverKeyExtractor = (item) => `${item.tmdbId}-${item.mediaType}`;

function labelForLanguageCode(code, languages) {
  const match = Array.isArray(languages) ? languages.find((l) => l.code === code) : null;
  return match?.label || resolveLanguageLabel(code);
}

function labelForLanguagePreset(presetId) {
  if (presetId === 'non_english') return 'Non-English';
  const match =
    LANGUAGE_QUICK_PICK_PRESETS.find((p) => p.id === presetId) || findPreset(presetId);
  return match?.label || presetId;
}

function labelForCountryPreset(presetId) {
  const match =
    COUNTRY_QUICK_PICK_PRESETS.find((p) => p.id === presetId) || findCountryPreset(presetId);
  return match?.label || presetId;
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
          <Pressable
            key={tab.key}
            style={styles.mediaTab}
            onPress={() => {
              if (!active) {
                Haptics.selectionAsync();
                onChange(tab.key);
              }
            }}
            android_ripple={RIPPLE_SUBTLE}
            accessibilityRole="tab"
            accessibilityLabel={tab.key === 'movie' ? 'Show movie filters' : 'Show TV show filters'}
            accessibilityState={{ selected: active }}
          >
            <View style={styles.mediaTabInner}>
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
            </View>
            {active && (
              <LinearGradient
                colors={ACTIVE_GOLD_GRADIENT}
                start={GRADIENT_START}
                end={HORIZONTAL_GRADIENT_END}
                style={styles.mediaTabUnderline}
              />
            )}
          </Pressable>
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
    <Pressable
      onPress={onPress}
      android_ripple={RIPPLE_SUBTLE}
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
    </Pressable>
  );
});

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

const SelectedChip = React.memo(({ label, onRemove, typography }) => (
  <Pressable
    onPress={onRemove}
    android_ripple={RIPPLE_PRIMARY}
    style={pickerStyles.selectedChipShell}
    accessibilityRole="button"
    accessibilityLabel={`Remove ${label}`}
  >
    <LinearGradient
      colors={ACTIVE_GOLD_GRADIENT}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={pickerStyles.selectedChip}
    >
      <Text
        style={[{ color: ACTIVE_GOLD_INK, ...typography.labelSm, fontWeight: '800' }]}
        numberOfLines={1}
      >
        {label}
      </Text>
      <Ionicons name="close" size={13} color={ACTIVE_GOLD_INK} style={{ marginLeft: 4 }} />
    </LinearGradient>
  </Pressable>
));

function SearchablePickerModal({
  visible,
  onClose,
  title,
  items,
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
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
        <View style={[{ flex: 1, justifyContent: 'flex-end' }, { paddingBottom: keyboardHeight }]}>
          <View
            style={[
              pickerStyles.sheet,
              {
                backgroundColor: colors.surface,
                borderTopLeftRadius: radii.xl,
                borderTopRightRadius: radii.xl,
                paddingBottom:
                  keyboardHeight > 0
                    ? 16
                    : Math.max(insets.bottom || 0, Platform.OS === 'android' ? 48 : 0) + 16,
              },
            ]}
          >
            <View style={[pickerStyles.sheetHandle, { backgroundColor: colors.outlineVariant }]} />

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
                  <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm }]}>
                    {`  ·  ${selectedCodes.length}`}
                  </Text>
                ) : null}
              </Text>
              {hasSelection && (
                <Pressable
                  onPress={handleClear}
                  hitSlop={10}
                  style={{ marginRight: 16 }}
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
                </Pressable>
              )}
              <Pressable
                onPress={handleClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Done selecting ${title.toLowerCase()}`}
              >
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '800' }]}>
                  Done
                </Text>
              </Pressable>
            </View>

            {/* Selected chips */}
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
                    typography={typography}
                  />
                ))}
              </ScrollView>
            )}

            {/* Borderless tonal search input */}
            <View
              style={[
                pickerStyles.searchBox,
                {
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: radii.md,
                },
              ]}
            >
              <Ionicons
                name="search-outline"
                size={16}
                color={colors.onSurfaceVariant}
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
                <Pressable
                  onPress={() => setQuery('')}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear picker search"
                >
                  <Ionicons name="close-circle-outline" size={18} color={colors.onSurfaceVariant} />
                </Pressable>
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

// ─── Sticky Footer (solid tonal bar + top fade scrim + paired text/filled actions) ───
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

  useEffect(() => {
    Animated.timing(footerTranslate, {
      toValue: navVisible ? 0 : footerH + 24,
      duration: FADE_MS,
      useNativeDriver: true,
    }).start();
  }, [navVisible, footerH, footerTranslate]);

  return (
    <Animated.View
      style={[
        styles.stickyFooter,
        {
          backgroundColor: colors.surface,
          paddingBottom: insetBottom + scale(54) + 12,
          transform: [{ translateY: footerTranslate }],
        },
      ]}
      onLayout={onFooterLayout}
    >
      {/* Top fade scrim so scrolled content tucks smoothly beneath the solid bar */}
      <LinearGradient
        colors={['transparent', colors.surface]}
        style={styles.stickyFooterFade}
        pointerEvents="none"
      />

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
        {/* Borderless M3 Text Button — subordinate to primary filled Search */}
        <Pressable
          style={({ pressed }) => [styles.resetBtn, pressed && styles.resetBtnPressed]}
          onPress={onReset}
          android_ripple={RIPPLE_SUBTLE}
          accessibilityRole="button"
          accessibilityLabel="Reset discover filters"
        >
          <Text
            style={[styles.actionBtnText, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
          >
            Reset
          </Text>
        </Pressable>

        {/* Primary filled M3 action button */}
        <View style={styles.searchBtnWrap}>
          <Pressable
            style={({ pressed }) => [
              styles.searchBtnPressable,
              { borderRadius: radii.lg },
              pressed && !searchDisabled && { opacity: 0.9 },
            ]}
            onPress={onSearch}
            disabled={searchDisabled}
            android_ripple={RIPPLE_PRIMARY}
            accessibilityRole="button"
            accessibilityLabel={searchAccessibilityLabel}
            accessibilityState={{ disabled: searchDisabled }}
          >
            {!zeroMatches || loading ? (
              <LinearGradient
                colors={ACTIVE_GOLD_GRADIENT}
                start={GRADIENT_START}
                end={GRADIENT_END}
                style={[styles.searchBtn, { borderRadius: radii.lg }]}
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
                    backgroundColor: colors.surfaceContainerHighest,
                    borderRadius: radii.lg,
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
          </Pressable>
        </View>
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

  const [recentLanguageCodes, setRecentLanguageCodes] = useState([]);
  const [recentCountryCodes, setRecentCountryCodes] = useState([]);

  const [footerH, setFooterH] = useState(scale(128));
  const handleFooterLayout = useCallback((e) => {
    setFooterH(e.nativeEvent.layout.height);
  }, []);

  const resultsAnchorYRef = useRef(0);
  const handleResultsAnchorLayout = useCallback((e) => {
    resultsAnchorYRef.current = e.nativeEvent.layout.y;
  }, []);

  const scrollToResults = useCallback(() => {
    const y = resultsAnchorYRef.current;
    if (y > 0 && scrollRef.current?.scrollToOffset) {
      scrollRef.current.scrollToOffset({
        offset: Math.max(0, y - 8),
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

  const sortOptions = useMemo(() => {
    const base = vm.filters.mediaType === 'movie' ? SORT_OPTIONS_MOVIE : SORT_OPTIONS_TV;
    if (vm.filters.mediaType === 'tv' && vm.filters.airingThisWeek) {
      return [...base, AIR_DATE_SORT_OPTION];
    }
    return base;
  }, [vm.filters.mediaType, vm.filters.airingThisWeek]);

  const validSortValues = sortOptions.map((o) => o.value);
  const displayedSortBy = validSortValues.includes(vm.filters.sortBy)
    ? vm.filters.sortBy
    : 'popularity.desc';

  const vibeQuickPicks = useMemo(
    () =>
      VIBE_QUICK_PICK_FILTERS.filter((f) =>
        isSmartFilterApplicableToMediaType(f.key, vm.filters.mediaType),
      ),
    [vm.filters.mediaType],
  );

  const suggestedLanguageCodes = useMemo(
    () => [...recommendedLanguageCodes, ...POPULAR_LANGUAGE_CODES],
    [recommendedLanguageCodes],
  );

  const selectedLanguageCodes = vm.filters.languageCodes || [];
  const excludedLanguageCodes = vm.filters.excludeLanguageCodes || [];
  const includeLanguagePresets = vm.filters.includeLanguagePresets || [];
  const excludeLanguagePresets = vm.filters.excludeLanguagePresets || [];

  const selectedOriginCountries = vm.filters.originCountries || [];
  const excludedOriginCountries = vm.filters.excludeOriginCountries || [];
  const includeCountryPresets = vm.filters.includeCountryPresets || [];
  const excludeCountryPresets = vm.filters.excludeCountryPresets || [];

  const includeSmartTags = vm.filters.includeSmartTags || [];
  const excludeSmartTags = vm.filters.excludeSmartTags || [];

  const languageActive =
    selectedLanguageCodes.length > 0 ||
    excludedLanguageCodes.length > 0 ||
    includeLanguagePresets.length > 0 ||
    excludeLanguagePresets.length > 0 ||
    !!vm.filters.excludeEnglish;

  const languagePickerActive =
    selectedLanguageCodes.length > 0 || excludedLanguageCodes.length > 0;

  const languagePickerLabel = useMemo(() => {
    const parts = [];
    if (selectedLanguageCodes.length > 0) {
      parts.push(buildMultiLabel(vm.languages, selectedLanguageCodes, '', 'languages'));
    }
    if (excludedLanguageCodes.length > 0) {
      const exLabel = buildMultiLabel(vm.languages, excludedLanguageCodes, '', 'languages');
      parts.push(`Not ${exLabel}`);
    }
    if (parts.length === 0) return 'Pick specific language…';
    return parts.join(' · ');
  }, [selectedLanguageCodes, excludedLanguageCodes, vm.languages]);

  const languageSummaryValue = useMemo(() => {
    const parts = [];
    includeLanguagePresets.forEach((id) => parts.push(labelForLanguagePreset(id)));
    excludeLanguagePresets.forEach((id) => parts.push(`Not ${labelForLanguagePreset(id)}`));
    if (vm.filters.excludeEnglish && !includeLanguagePresets.includes('non_english')) {
      parts.push('Non-English');
    }
    if (selectedLanguageCodes.length > 0) {
      parts.push(buildMultiLabel(vm.languages, selectedLanguageCodes, '', 'more'));
    }
    if (excludedLanguageCodes.length > 0) {
      parts.push(`Not ${buildMultiLabel(vm.languages, excludedLanguageCodes, '', 'more')}`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }, [
    includeLanguagePresets,
    excludeLanguagePresets,
    vm.filters.excludeEnglish,
    selectedLanguageCodes,
    excludedLanguageCodes,
    vm.languages,
  ]);

  const countryActive =
    selectedOriginCountries.length > 0 ||
    excludedOriginCountries.length > 0 ||
    includeCountryPresets.length > 0 ||
    excludeCountryPresets.length > 0;

  const countryPickerActive =
    selectedOriginCountries.length > 0 || excludedOriginCountries.length > 0;

  const countryPickerLabel = useMemo(() => {
    const parts = [];
    if (selectedOriginCountries.length > 0) {
      parts.push(buildMultiLabel(vm.countries, selectedOriginCountries, '', 'countries'));
    }
    if (excludedOriginCountries.length > 0) {
      const exLabel = buildMultiLabel(vm.countries, excludedOriginCountries, '', 'countries');
      parts.push(`Not ${exLabel}`);
    }
    if (parts.length === 0) return 'Pick specific country…';
    return parts.join(' · ');
  }, [selectedOriginCountries, excludedOriginCountries, vm.countries]);

  const countrySummaryValue = useMemo(() => {
    const parts = [];
    includeCountryPresets.forEach((id) => parts.push(labelForCountryPreset(id)));
    excludeCountryPresets.forEach((id) => parts.push(`Not ${labelForCountryPreset(id)}`));
    if (selectedOriginCountries.length > 0) {
      parts.push(buildMultiLabel(vm.countries, selectedOriginCountries, '', 'more'));
    }
    if (excludedOriginCountries.length > 0) {
      parts.push(`Not ${buildMultiLabel(vm.countries, excludedOriginCountries, '', 'more')}`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }, [
    includeCountryPresets,
    excludeCountryPresets,
    selectedOriginCountries,
    excludedOriginCountries,
    vm.countries,
  ]);

  const [defaultCountry, setDefaultCountry] = useState(null);
  const [subscribedServices, setSubscribedServices] = useState(null);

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

  useEffect(() => {
    vm.loadGenres(vm.filters.mediaType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vm.filters.mediaType]);

  useEffect(() => {
    vm.loadLanguages();
    vm.loadCountries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const applyLanguagePreset = useCallback(
    (presetId, gesture) => {
      const current = languagePresetStateFor(presetId, filtersRef.current);
      const target = reduceTriState(current, gesture);
      if (target === current) return;
      if (target === GENRE_STATE.INCLUDE) {
        vm.toggleIncludeLanguagePreset(presetId);
      } else if (target === GENRE_STATE.EXCLUDE) {
        vm.toggleExcludeLanguagePreset(presetId);
      } else if (current === GENRE_STATE.INCLUDE) {
        vm.toggleIncludeLanguagePreset(presetId);
      } else {
        vm.toggleExcludeLanguagePreset(presetId);
      }
    },
    [vm.toggleIncludeLanguagePreset, vm.toggleExcludeLanguagePreset],
  );

  const applyCountryPreset = useCallback(
    (presetId, gesture) => {
      const current = countryPresetStateFor(presetId, filtersRef.current);
      const target = reduceTriState(current, gesture);
      if (target === current) return;
      if (target === GENRE_STATE.INCLUDE) {
        vm.toggleIncludeCountryPreset(presetId);
      } else if (target === GENRE_STATE.EXCLUDE) {
        vm.toggleExcludeCountryPreset(presetId);
      } else if (current === GENRE_STATE.INCLUDE) {
        vm.toggleIncludeCountryPreset(presetId);
      } else {
        vm.toggleExcludeCountryPreset(presetId);
      }
    },
    [vm.toggleIncludeCountryPreset, vm.toggleExcludeCountryPreset],
  );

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
  const handleClearLanguage = useCallback(() => {
    if (typeof vm.clearLanguageFilters === 'function') {
      vm.clearLanguageFilters();
    } else {
      vm.clearPreset();
    }
  }, [vm.clearLanguageFilters, vm.clearPreset]);
  const handleClearLanguagePicker = useCallback(() => {
    vm.updateFilters({ languageCodes: [], excludeLanguageCodes: [] });
  }, [vm.updateFilters]);
  const handleClearCountry = useCallback(() => {
    if (typeof vm.clearCountryFilters === 'function') {
      vm.clearCountryFilters();
    } else {
      vm.updateFilters({
        originCountries: [],
        excludeOriginCountries: [],
        includeCountryPresets: [],
        excludeCountryPresets: [],
        activeCountryPreset: null,
      });
    }
  }, [vm.clearCountryFilters, vm.updateFilters]);
  const handleClearCountryPicker = useCallback(() => {
    vm.updateFilters({ originCountries: [], excludeOriginCountries: [] });
  }, [vm.updateFilters]);
  const handleClearStreaming = useCallback(() => {
    vm.updateFilters({
      watchServiceKey: null,
      watchRegion: null,
      watchRegionLabel: null,
    });
  }, [vm.updateFilters]);

  const filterSurface = colors.surfaceContainerHighest;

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

    (f.includeLanguagePresets || []).forEach((presetId) => {
      pills.push({
        key: `inc-lang-preset:${presetId}`,
        label: labelForLanguagePreset(presetId),
        excluded: false,
        onRemove: () => vm.toggleIncludeLanguagePreset(presetId),
      });
    });
    (f.excludeLanguagePresets || []).forEach((presetId) => {
      pills.push({
        key: `exc-lang-preset:${presetId}`,
        label: `Not ${labelForLanguagePreset(presetId)}`,
        excluded: true,
        onRemove: () => vm.toggleExcludeLanguagePreset(presetId),
      });
    });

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
      !(f.includeLanguagePresets || []).includes('non_english') &&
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

    (f.includeCountryPresets || []).forEach((presetId) => {
      pills.push({
        key: `inc-country-preset:${presetId}`,
        label: labelForCountryPreset(presetId),
        excluded: false,
        onRemove: () => vm.toggleIncludeCountryPreset(presetId),
      });
    });
    (f.excludeCountryPresets || []).forEach((presetId) => {
      pills.push({
        key: `exc-country-preset:${presetId}`,
        label: `Not ${labelForCountryPreset(presetId)}`,
        excluded: true,
        onRemove: () => vm.toggleExcludeCountryPreset(presetId),
      });
    });

    (f.originCountries || []).forEach((code) => {
      pills.push({
        key: `country:${code}`,
        label: countryNameByCode.get(code) || code,
        excluded: false,
        onRemove: () =>
          typeof vm.toggleIncludeCountry === 'function'
            ? vm.toggleIncludeCountry(code)
            : vm.toggleFilterValue('originCountries', code),
      });
    });
    (f.excludeOriginCountries || []).forEach((code) => {
      pills.push({
        key: `exc-country:${code}`,
        label: `Not ${countryNameByCode.get(code) || code}`,
        excluded: true,
        onRemove: () =>
          typeof vm.toggleExcludeCountry === 'function'
            ? vm.toggleExcludeCountry(code)
            : vm.toggleFilterValue('excludeOriginCountries', code),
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
    vm.toggleIncludeLanguagePreset,
    vm.toggleExcludeLanguagePreset,
    vm.toggleIncludeLanguage,
    vm.toggleExcludeLanguage,
    vm.toggleIncludeCountryPreset,
    vm.toggleExcludeCountryPreset,
    vm.toggleIncludeCountry,
    vm.toggleExcludeCountry,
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

        {/* Single unified tri-state gesture hint for all filter chips below */}
        <GestureLegendRow colors={c} typography={typography} />

        <View style={styles.filterBand}>
          <QuickPicksSection
            vibeFilters={vibeQuickPicks}
            filters={vm.filters}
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
          <DiscoverGenreSection
            mediaType={vm.filters.mediaType}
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

        {/* Language: Non-English + continent/region quick picks (tri-state) + specific picker */}
        <View style={styles.filterBand}>
          <View style={styles.sectionRow}>
            <Text style={[styles.sectionLabelInline, { color: c.onSurface, ...typography.labelSm }]}>
              Language
            </Text>
            {languageActive ? (
              <Pressable
                onPress={handleClearLanguage}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear all language filters"
              >
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700' }]}>
                  Clear
                </Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.chipWrap}>
            {LANGUAGE_QUICK_PICK_PRESETS.map((preset) => (
              <DiscoverChip
                key={`lang-preset:${preset.id}`}
                label={preset.label}
                state={languagePresetStateFor(preset.id, vm.filters)}
                onGesture={(gesture) => applyLanguagePreset(preset.id, gesture)}
                accessibilityLabel={`${preset.label} language filter`}
                colors={c}
                typography={typography}
              />
            ))}
          </View>
          <View style={styles.pickerSpacer}>
            <InlinePickerButton
              label={languagePickerLabel}
              active={languagePickerActive}
              onOpen={handleOpenLangModal}
              onClear={handleClearLanguagePicker}
              accessibilityLabel={`Language, ${languageSummaryValue || languagePickerLabel}`}
              clearAccessibilityLabel="Clear specific language selection"
              surface={filterSurface}
              colors={c}
              typography={typography}
              radii={radii}
            />
          </View>
        </View>

        <FilterDivider />

        {/* Country: continent/region quick picks (tri-state) + specific picker */}
        <View style={styles.filterBand}>
          <View style={styles.sectionRow}>
            <Text style={[styles.sectionLabelInline, { color: c.onSurface, ...typography.labelSm }]}>
              Country
            </Text>
            {countryActive ? (
              <Pressable
                onPress={handleClearCountry}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear all country filters"
              >
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700' }]}>
                  Clear
                </Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.chipWrap}>
            {COUNTRY_QUICK_PICK_PRESETS.map((preset) => (
              <DiscoverChip
                key={`country-preset:${preset.id}`}
                label={preset.label}
                state={countryPresetStateFor(preset.id, vm.filters)}
                onGesture={(gesture) => applyCountryPreset(preset.id, gesture)}
                accessibilityLabel={`${preset.label} country filter`}
                colors={c}
                typography={typography}
              />
            ))}
          </View>
          <View style={styles.pickerSpacer}>
            <InlinePickerButton
              label={countryPickerLabel}
              active={countryPickerActive}
              onOpen={handleOpenCountryModal}
              onClear={handleClearCountryPicker}
              accessibilityLabel={`Country, ${countrySummaryValue || countryPickerLabel}`}
              clearAccessibilityLabel="Clear specific country selection"
              surface={filterSurface}
              colors={c}
              typography={typography}
              radii={radii}
            />
          </View>
        </View>

        <FilterDivider />

        {/* Streaming Service & Region */}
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
          <Pressable
            style={styles.advancedToggle}
            onPress={() => {
              Haptics.selectionAsync();
              setAdvancedExpanded((open) => !open);
            }}
            android_ripple={RIPPLE_SUBTLE}
            accessibilityRole="button"
            accessibilityLabel={`${advancedExpanded ? 'Collapse' : 'Expand'} advanced filters`}
            accessibilityState={{ expanded: advancedExpanded }}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={[styles.sectionLabelInline, { color: c.onSurface, ...typography.labelSm }]}
              >
                Advanced
              </Text>
              {advancedCriteriaActive ? (
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, marginTop: 4 }]}>
                  {vm.filters.mediaType === 'tv'
                    ? 'Year or sort customized'
                    : 'Year, runtime, or sort customized'}
                </Text>
              ) : (
                <Text style={[{ color: c.onSurfaceVariant, ...typography.labelSm, marginTop: 4 }]}>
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
          </Pressable>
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
      c,
      typography,
      radii,
      vibeQuickPicks,
      applySmartTag,
      applyAiringQuickPick,
      applyGenre,
      applyLanguagePreset,
      applyCountryPreset,
      handleUpdateGenreLogic,
      clearGenreFilters,
      handleRatingChange,
      handleTvStatusChange,
      handleSeasonsChange,
      languageActive,
      languagePickerActive,
      languagePickerLabel,
      languageSummaryValue,
      handleOpenLangModal,
      handleClearLanguage,
      handleClearLanguagePicker,
      filterSurface,
      countryActive,
      countryPickerActive,
      countryPickerLabel,
      countrySummaryValue,
      handleOpenCountryModal,
      handleClearCountry,
      handleClearCountryPicker,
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
          { paddingTop: insets.top + 16, paddingBottom: footerH + 32 },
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

      {/* ── Language Picker Modal ── */}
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
        onClear={handleClearLanguagePicker}
        loading={vm.languagesLoading}
        colors={c}
        typography={typography}
        radii={radii}
      />

      {/* ── Country Picker Modal ── */}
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
          if (typeof vm.toggleIncludeCountry === 'function') {
            vm.toggleIncludeCountry(code);
          } else {
            vm.toggleFilterValue('originCountries', code);
          }
        }}
        onClear={handleClearCountryPicker}
        loading={vm.countriesLoading}
        colors={c}
        typography={typography}
        radii={radii}
      />

      {/* ── Sticky action bar: Reset (borderless text) + Search (primary filled) ── */}
      <ScrollToTopButton
        visible={showScrollToTop}
        onPress={scrollToTop}
        navVisibleBottomOffset={footerH + 16}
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

// ─── Single Unified Tri-State Gesture Hint ────────────────────────────────────
function GestureLegendRow({ colors: c, typography }) {
  return (
    <View style={styles.legendRow}>
      <View style={[styles.legendDot, { backgroundColor: GOLD_ACCENT }]}>
        <Ionicons name="checkmark" size={10} color={ACTIVE_GOLD_INK} />
      </View>
      <Text style={[styles.legendText, { color: c.onSurfaceVariant, ...typography.labelSm }]}>
        Tap to include
      </Text>
      <View style={[styles.legendDot, { backgroundColor: EXCLUDED_CHIP_BG, marginLeft: 16 }]}>
        <Ionicons name="close" size={10} color={EXCLUDED_CHIP_TEXT} />
      </View>
      <Text style={[styles.legendText, { color: c.onSurfaceVariant, ...typography.labelSm }]}>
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
}) {
  return (
    <DiscoverChip
      label={label}
      state={state}
      onGesture={onGesture}
      accessibilityLabel={`${label} ${accessibilityCategory}`}
      colors={c}
      typography={typography}
    />
  );
});

// ─── Quick Picks Section (Vibes & Formats only — Language & Region live in their own filters) ───
const QuickPicksSection = React.memo(function QuickPicksSection({
  vibeFilters,
  filters,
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
    (filters.includeSmartTags && filters.includeSmartTags.length > 0) ||
    (filters.excludeSmartTags && filters.excludeSmartTags.length > 0) ||
    !!filters.airingThisWeek ||
    !!filters.excludeAiringThisWeek ||
    documentaryState !== GENRE_STATE.NEUTRAL;

  const activeSmartSummaries = useMemo(() => {
    const items = [];
    vibeFilters.forEach((f) => {
      if (filters.includeSmartTags?.includes(f.key)) {
        items.push({ key: f.key, label: f.label, text: f.includeDescription, included: true });
      } else if (filters.excludeSmartTags?.includes(f.key)) {
        items.push({ key: f.key, label: f.label, text: f.excludeDescription, included: false });
      }
    });
    return items;
  }, [vibeFilters, filters.includeSmartTags, filters.excludeSmartTags]);

  return (
    <View>
      <View style={styles.sectionRow}>
        <Text style={[styles.sectionLabelInline, { color: c.onSurface, ...typography.labelSm }]}>
          Quick picks
        </Text>
        {hasAnyQuickPick && (
          <Pressable
            onPress={() => {
              onClearAll();
              if (documentaryState !== GENRE_STATE.NEUTRAL) {
                onApplyGenre(
                  DOCUMENTARY_GENRE_ID,
                  documentaryState === GENRE_STATE.INCLUDE ? 'tap' : 'hold',
                );
              }
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear all quick picks"
          >
            <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700' }]}>
              Clear
            </Text>
          </Pressable>
        )}
      </View>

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
        />
      </View>

      {activeSmartSummaries.length > 0 && (
        <View style={{ marginTop: 8 }}>
          {activeSmartSummaries.map((item) => {
            const accentColor = item.included ? GOLD_ACCENT : c.onSurfaceVariant;
            return (
              <View
                key={item.key}
                style={[
                  styles.smartTagInfo,
                  {
                    backgroundColor: c.surfaceContainer,
                    borderRadius: radii.md,
                    borderLeftColor: accentColor,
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

// ─── Inline Picker Button (borderless M3 tonal surface) ───────────────────────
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
    <View
      style={[
        styles.pickerButtonShell,
        {
          backgroundColor: active ? 'rgba(212, 168, 83, 0.12)' : surface,
          borderRadius: radii.md,
        },
      ]}
    >
      <Pressable
        style={({ pressed }) => [styles.pickerButton, pressed && { opacity: 0.85 }]}
        onPress={onOpen}
        android_ripple={RIPPLE_SUBTLE}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        {icon ? (
          <Ionicons
            name={icon}
            size={16}
            color={active ? GOLD_ACCENT : c.onSurfaceVariant}
            style={{ marginRight: 8 }}
          />
        ) : null}
        <Text
          style={[
            {
              flex: 1,
              color: active ? c.onSurface : c.onSurfaceVariant,
              ...typography.bodyMd,
              fontWeight: active ? '600' : '400',
            },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {active && (
          <Pressable
            onPress={onClear}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={clearAccessibilityLabel}
          >
            <Ionicons name="close-circle-outline" size={16} color={c.onSurfaceVariant} />
          </Pressable>
        )}
        <Ionicons
          name="chevron-down-outline"
          size={16}
          color={active ? GOLD_ACCENT : c.onSurfaceVariant}
          style={{ marginLeft: 8 }}
        />
      </Pressable>
    </View>
  );
});

// ─── Sort Control (compact borderless M3 chips) ───────────────────────────────
const SortByControl = React.memo(function SortByControl({
  sortOptions,
  displayedSortBy,
  onChange,
  colors: c,
  typography,
}) {
  return (
    <View style={styles.hScrollWrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.hScroll}
        contentContainerStyle={styles.hChipRow}
      >
        {sortOptions.map((opt) => {
          const active = displayedSortBy === opt.value;
          return (
            <DiscoverChip
              key={opt.value}
              label={hugLabel(opt.label)}
              selected={active}
              uppercase
              onPress={() => onChange(opt.value)}
              accessibilityLabel={`Sort by ${opt.label}`}
              colors={c}
              typography={typography}
            />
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

// ─── Active Filter Pill Strip (tonal, borderless M3 chips) ───────────────────
const ActiveFilterPillStrip = React.memo(function ActiveFilterPillStrip({
  pills,
  onEditFilters,
  colors: c,
  typography,
}) {
  if (!pills || pills.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.activePillsScroll}
      contentContainerStyle={styles.activePillsRow}
    >
      <DiscoverChip
        label="Edit Filters"
        leadingIcon="options-outline"
        accentText
        onPress={onEditFilters}
        accessibilityLabel="Edit filters, scroll to top"
        colors={c}
        typography={typography}
      />

      {pills.map((pill) => (
        <DiscoverChip
          key={pill.key}
          label={pill.label}
          state={pill.excluded ? GENRE_STATE.EXCLUDE : GENRE_STATE.NEUTRAL}
          trailingIcon="close"
          onPress={pill.onRemove}
          accessibilityLabel={`Remove ${pill.label} filter`}
          colors={c}
          typography={typography}
        />
      ))}
    </ScrollView>
  );
});

// ─── Results View ─────────────────────────────────────────────────────────────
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
    if (vm.trendingLoading && vm.trendingResults.length === 0) {
      return {
        ...empty,
        headerNode: <ProgrammeSectionHeader eyebrow="TRENDING" title="Trending now" />,
        emptyNode: <ResultsSkeleton count={4} />,
      };
    }
    if (vm.trendingResults.length > 0) {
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
                { backgroundColor: c.surfaceContainerHighest, borderRadius: radii.full },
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
                { backgroundColor: c.surfaceContainerHighest, borderRadius: radii.full },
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
                { backgroundColor: c.surfaceContainerHighest, borderRadius: radii.full },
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
      />
    </View>
  );

  const footerNode = (
    <View>
      {!loading && loadingMore && <LoadMoreSkeleton />}

      {!loading && !loadingMore && loadMoreError ? (
        <Pressable
          style={[
            styles.loadMoreBtn,
            styles.loadMoreErrorBtn,
            { backgroundColor: c.error + '16', borderRadius: radii.md },
          ]}
          onPress={() => {
            clearLoadMoreError();
            loadMore();
          }}
          android_ripple={RIPPLE_SUBTLE}
          accessibilityRole="button"
          accessibilityLabel="Retry loading more results"
        >
          <Ionicons name="refresh-outline" size={16} color={c.error} />
          <Text
            style={[{ color: c.error, ...typography.labelSm, fontWeight: '800', marginLeft: 8 }]}
          >
            Couldn't load more. Tap to retry.
          </Text>
        </Pressable>
      ) : (
        !loading &&
        !loadingMore &&
        hasMore && (
          <Pressable
            style={[
              styles.loadMoreBtn,
              { backgroundColor: c.surfaceContainerHighest, borderRadius: radii.md },
            ]}
            onPress={loadMore}
            android_ripple={RIPPLE_SUBTLE}
            accessibilityRole="button"
            accessibilityLabel="Load more results"
          >
            <Ionicons name="chevron-down-outline" size={16} color={GOLD_ACCENT} />
            <Text
              style={[
                { color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700', marginLeft: 8 },
              ]}
            >
              Load More
            </Text>
          </Pressable>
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

  const isAirDay = showAirDay && !!item.airDay;
  const leadMeta = isAirDay ? item.airDay : item.year ? String(item.year) : null;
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
  if (value) {
    return (
      <View style={styles.rangeLabelRow}>
        <Text
          style={[
            styles.sectionLabelInline,
            { color: colors.onSurface, ...typography.labelSm },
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
    backgroundColor: 'rgba(0,0,0,0.56)',
    justifyContent: 'flex-end',
  },
  sheet: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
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
    minHeight: 44,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    minHeight: 36,
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: 4,
    includeFontPadding: false,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    height: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.16)',
  },
  sectionHeader: {
    height: 40,
    justifyContent: 'flex-end',
    paddingBottom: 8,
    paddingHorizontal: 8,
  },
  selectedScroll: {
    maxHeight: 40,
    marginBottom: 12,
  },
  selectedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 8,
  },
  selectedChipShell: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 32,
  },
});

// ─── Main Styles (strict 8dp vertical/internal rhythm) ────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    paddingHorizontal: GRID_PAD,
  },

  mediaTabsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 24,
    marginBottom: 8,
  },
  mediaTab: {
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 8,
    position: 'relative',
    borderRadius: 8,
    overflow: 'hidden',
  },
  mediaTabInner: {
    flexDirection: 'row',
    alignItems: 'center',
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
    bottom: 0,
    height: 2,
    width: '100%',
    borderRadius: 1,
  },

  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    marginBottom: 8,
  },
  legendDot: {
    width: 16,
    height: 16,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  legendText: {
    fontWeight: '600',
  },

  filterBand: {
    paddingVertical: 16,
  },
  advancedToggle: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 48,
    borderRadius: 8,
    overflow: 'hidden',
  },
  filterHairline: {
    marginBottom: 0,
  },
  resultsHairline: {
    marginBottom: 24,
    marginTop: 8,
  },

  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sectionLabel: {
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: 16,
    paddingEnd: 2,
    textTransform: 'uppercase',
    fontSize: 11,
  },
  sectionLabelInline: {
    fontWeight: '800',
    letterSpacing: 1.2,
    paddingEnd: 2,
    textTransform: 'uppercase',
    fontSize: 11,
  },

  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pickerSpacer: {
    marginTop: 12,
  },
  smartTagInfo: {
    padding: 12,
    borderLeftWidth: 2,
    marginBottom: 8,
  },

  hScrollWrap: {
    position: 'relative',
    marginHorizontal: -GRID_PAD,
  },
  hScroll: {
    marginBottom: 0,
  },
  hChipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
    paddingLeft: GRID_PAD,
    paddingRight: GRID_PAD + 24,
  },
  hScrollRightFade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: 24,
  },
  topSafeScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },

  pickerButtonShell: {
    overflow: 'hidden',
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 48,
  },

  rangeLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 12,
  },
  rangeReadout: {
    fontWeight: '800',
    letterSpacing: 0.4,
    fontSize: 11,
  },

  validationText: { flex: 1 },

  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: GRID_PAD,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(212, 168, 83, 0.14)',
    zIndex: 20,
  },
  stickyFooterFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -24,
    height: 24,
  },
  validationBannerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    marginBottom: 12,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    minWidth: 88,
    minHeight: 48,
    borderRadius: 12,
    overflow: 'hidden',
  },
  resetBtnPressed: {
    opacity: 0.65,
  },
  searchBtnWrap: {
    flex: 1,
  },
  searchBtnPressable: {
    overflow: 'hidden',
    width: '100%',
  },
  searchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    minHeight: 48,
    width: '100%',
  },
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
    paddingVertical: 64,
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

  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 12,
  },
  activePillsScroll: {
    marginBottom: 16,
  },
  activePillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
    paddingRight: GRID_PAD,
  },
  resultsHeaderBadges: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
  countBadge: { paddingHorizontal: 12, paddingVertical: 6 },
  enrichmentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  enrichmentDot: {
    borderRadius: 7,
    height: 14,
    width: 14,
  },

  gridCard: { width: GRID_COL_W },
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
    minHeight: 48,
    overflow: 'hidden',
  },
  loadMoreErrorBtn: { paddingHorizontal: 12 },
  endText: {
    textAlign: 'center',
    marginTop: 24,
    letterSpacing: 1,
    paddingEnd: 2,
    textTransform: 'uppercase',
    fontSize: 10,
    fontWeight: '700',
  },
});
