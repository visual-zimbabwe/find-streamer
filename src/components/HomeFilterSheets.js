// Unified Home Filters sheets:
// - HomeFiltersHubSheet: uniform borderless drill-down rows
//   (Genre, Release Year, Rating, Runtime, Seasons, Status, Language, Country, Service)
// - HomeGenreSheet, HomeLanguageSheet, HomeCountrySheet, HomeServiceSheet:
//   virtualized multi-select tri-state sheets (tap to include, hold to exclude)
// - HomeYearSheet, HomeRatingSheet, HomeRuntimeSheet, HomeSeasonsSheet, HomeTvStatusSheet:
//   wrap Discover's tactile controls so Home and Discover share one grammar.

import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { GOLD_ACCENT } from '../theme/programme';
import {
  FALLBACK_WATCH_REGIONS,
  WHERE_TO_WATCH_SERVICES,
  getActiveServiceKeys,
  getServiceLabel,
  isAllServicesSelected,
} from '../lib/whereToWatch';
import { fetchWatchProviderRegions } from '../lib/tmdb';
import { resolveLanguageLabel } from '../lib/languages';
import { GENRE_STATE } from '../lib/genreTriState';
import {
  applyTriStateSelection,
  countActiveHomeFilters,
  formatHomeGenreSummary,
  formatHomeRatingSummary,
  formatHomeRuntimeSummary,
  formatHomeSeasonsSummary,
  formatHomeTvStatusSummary,
  formatHomeYearSummary,
  formatTriStateSummary,
  isRatingFilterActive,
  isRuntimeFilterActive,
  isSeasonsFilterActive,
  isTvStatusFilterActive,
  isYearFilterActive,
} from '../lib/homeFilters';
import { YearFilterControl } from './YearFilterControl';
import { RatingFilterControl } from './RatingFilterControl';
import { RuntimeFilterControl } from './RuntimeFilterControl';
import { SeasonsFilterControl } from './SeasonsFilterControl';
import { TvStatusFilterControl } from './TvStatusFilterControl';
import {
  SHEET_GRADIENTS,
  SheetSearchInput,
  SheetSelectionSurface,
} from './StackBottomSheet';

const EXCLUDE_ACCENT = '#FF8A8A';
let cachedWatchRegions = null;

const HubRow = memo(function HubRow({
  label,
  value,
  scopeTag = null,
  active,
  onPress,
  accessibilityLabel,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;

  return (
    <TouchableOpacity
      style={styles.hubRow}
      activeOpacity={0.72}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel || `${label}${scopeTag ? ` (${scopeTag})` : ''}: ${value}`
      }
    >
      {active ? <SheetSelectionSurface variant="activeHubRow" borderRadius={12} /> : null}
      <View style={styles.hubCopy}>
        <View style={styles.hubLabelRow}>
          <Text
            style={[
              styles.hubLabel,
              { color: colors.onSurface, ...typography.bodyLg, fontWeight: '600' },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
          {scopeTag ? (
            <Text
              style={[
                styles.hubScopeTag,
                { color: colors.onSurfaceVariant, ...typography.labelSm },
              ]}
              numberOfLines={1}
            >
              {scopeTag}
            </Text>
          ) : null}
        </View>
        <Text
          style={[
            styles.hubValue,
            {
              color: active ? SHEET_GRADIENTS.activeHubRow.textColor : colors.onSurfaceVariant,
              ...typography.labelSm,
              fontWeight: active ? '700' : '500',
            },
          ]}
          numberOfLines={1}
        >
          {value}
        </Text>
      </View>
      <Ionicons
        name="chevron-forward"
        size={18}
        color={active ? SHEET_GRADIENTS.activeHubRow.iconColor : colors.onSurfaceVariant}
      />
    </TouchableOpacity>
  );
});

export function HomeFiltersHubSheet({
  mediaFilter = null,
  includeGenreIds = [],
  excludeGenreIds = [],
  genreLogic = 'OR',
  fromYear = '',
  toYear = '',
  minRating = '',
  maxRating = '',
  minRuntime = '',
  maxRuntime = '',
  minSeasons = '',
  maxSeasons = '',
  tvStatus = '',
  includeLanguages = [],
  excludeLanguages = [],
  includeCountries = [],
  excludeCountries = [],
  countryLabelByCode = {},
  includeServices = [],
  excludeServices = [],
  onOpenGenre,
  onOpenYear,
  onOpenRating,
  onOpenRuntime,
  onOpenSeasons,
  onOpenTvStatus,
  onOpenLanguage,
  onOpenCountry,
  onOpenService,
  onResetAll,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const insets = useSafeAreaInsets();

  const isAll = !mediaFilter;
  const genreActive = includeGenreIds.length > 0 || excludeGenreIds.length > 0;
  const yearActive = isYearFilterActive(fromYear, toYear);
  const ratingActive = isRatingFilterActive(minRating, maxRating);
  const runtimeActive = mediaFilter !== 'tv' && isRuntimeFilterActive(minRuntime, maxRuntime);
  const seasonsActive = mediaFilter !== 'movie' && isSeasonsFilterActive(minSeasons, maxSeasons);
  const tvStatusActive = mediaFilter !== 'movie' && isTvStatusFilterActive(tvStatus);
  const languageActive = includeLanguages.length > 0 || excludeLanguages.length > 0;
  const countryActive = includeCountries.length > 0 || excludeCountries.length > 0;
  const serviceActive = includeServices.length > 0 || excludeServices.length > 0;

  const activeCount = countActiveHomeFilters({
    genreIds: includeGenreIds,
    excludeGenreIds,
    fromYear,
    toYear,
    minRating,
    maxRating,
    minRuntime: mediaFilter === 'tv' ? '' : minRuntime,
    maxRuntime: mediaFilter === 'tv' ? '' : maxRuntime,
    minSeasons: mediaFilter === 'movie' ? '' : minSeasons,
    maxSeasons: mediaFilter === 'movie' ? '' : maxSeasons,
    tvStatus: mediaFilter === 'movie' ? '' : tvStatus,
    includeLanguages,
    excludeLanguages,
    includeCountries,
    excludeCountries,
    includeServices,
    excludeServices,
  });

  const resolveLangName = (code) =>
    code === 'other' ? 'Other' : resolveLanguageLabel(code) || code;
  const resolveCountryName = (code) => countryLabelByCode[code] || code;

  const languageSummary = formatTriStateSummary(
    includeLanguages.map(resolveLangName),
    excludeLanguages.map(resolveLangName),
    'All languages',
  );
  const countrySummary = formatTriStateSummary(
    includeCountries.map(resolveCountryName),
    excludeCountries.map(resolveCountryName),
    'All countries',
  );
  const serviceSummary = formatTriStateSummary(
    includeServices.map(getServiceLabel),
    excludeServices.map(getServiceLabel),
    'All services',
  );

  return (
    <View style={[styles.sheetContent, { paddingBottom: Math.max(12, insets.bottom) }]}>
      <HubRow
        label="Genre"
        value={formatHomeGenreSummary(includeGenreIds, excludeGenreIds, genreLogic)}
        active={genreActive}
        onPress={onOpenGenre}
      />

      <HubRow
        label="Release Year"
        value={formatHomeYearSummary(fromYear, toYear)}
        active={yearActive}
        onPress={onOpenYear}
      />

      <HubRow
        label="Rating"
        value={formatHomeRatingSummary(minRating, maxRating)}
        active={ratingActive}
        onPress={onOpenRating}
      />

      {mediaFilter !== 'tv' ? (
        <HubRow
          label="Runtime"
          scopeTag={isAll ? 'Movies only' : null}
          value={formatHomeRuntimeSummary(minRuntime, maxRuntime)}
          active={runtimeActive}
          onPress={onOpenRuntime}
        />
      ) : null}

      {mediaFilter !== 'movie' ? (
        <>
          <HubRow
            label="Seasons"
            scopeTag={isAll ? 'Shows only' : null}
            value={formatHomeSeasonsSummary(minSeasons, maxSeasons)}
            active={seasonsActive}
            onPress={onOpenSeasons}
          />
          <HubRow
            label="Status"
            scopeTag={isAll ? 'Shows only' : null}
            value={formatHomeTvStatusSummary(tvStatus)}
            active={tvStatusActive}
            onPress={onOpenTvStatus}
          />
        </>
      ) : null}

      <HubRow
        label="Language"
        value={languageSummary}
        active={languageActive}
        onPress={onOpenLanguage}
      />

      <HubRow
        label="Country"
        value={countrySummary}
        active={countryActive}
        onPress={onOpenCountry}
      />

      <HubRow
        label="Service"
        value={serviceSummary}
        active={serviceActive}
        onPress={onOpenService}
      />

      {activeCount > 0 ? (
        <TouchableOpacity
          style={styles.resetButton}
          activeOpacity={0.75}
          onPress={onResetAll}
          accessibilityRole="button"
          accessibilityLabel="Reset all home filters"
        >
          <Text style={[styles.resetText, { color: GOLD_ACCENT, ...typography.labelMd }]}>
            Reset all filters
          </Text>
        </TouchableOpacity>
      ) : (
        <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
          Tap to include or hold to exclude across Genre, Language, Country, and Service.
        </Text>
      )}
    </View>
  );
}

function TriStateLegend({ colors, typography }) {
  return (
    <View style={styles.legendRow} pointerEvents="none">
      <View style={styles.legendItem}>
        <Ionicons name="checkmark" size={13} color={GOLD_ACCENT} />
        <Text style={[styles.legendText, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
          Tap to include
        </Text>
      </View>
      <Text style={[styles.legendDot, { color: colors.onSurfaceVariant }]}>·</Text>
      <View style={styles.legendItem}>
        <Ionicons name="close" size={13} color={EXCLUDE_ACCENT} />
        <Text style={[styles.legendText, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
          Hold to exclude
        </Text>
      </View>
    </View>
  );
}

const TriStateOptionRow = memo(function TriStateOptionRow({
  value,
  label,
  sublabel,
  state,
  colors,
  typography,
  onGesture,
}) {
  const isInc = state === GENRE_STATE.INCLUDE;
  const isExc = state === GENRE_STATE.EXCLUDE;

  const handleTap = useCallback(() => onGesture(value, 'tap'), [onGesture, value]);
  const handleHold = useCallback(() => onGesture(value, 'hold'), [onGesture, value]);

  return (
    <TouchableOpacity
      style={styles.optionRow}
      activeOpacity={0.72}
      delayLongPress={260}
      onPress={handleTap}
      onLongPress={handleHold}
      accessibilityRole="button"
      accessibilityState={{ selected: isInc }}
      accessibilityLabel={`${label}${isInc ? ', included' : isExc ? ', excluded' : ''}`}
    >
      {isInc ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
      {isExc ? <SheetSelectionSurface variant="excludedRow" borderRadius={12} /> : null}
      <View style={styles.optionCopy}>
        <Text
          style={[
            styles.optionLabel,
            {
              color: isInc
                ? SHEET_GRADIENTS.selectedRow.textColor
                : isExc
                  ? SHEET_GRADIENTS.excludedRow.textColor
                  : colors.onSurface,
              ...typography.bodyLg,
              fontWeight: isInc || isExc ? '700' : '500',
            },
            isExc && styles.optionLabelExcluded,
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {!!sublabel && (
          <Text
            style={[
              styles.optionSublabel,
              {
                color: isExc
                  ? 'rgba(255, 164, 164, 0.80)'
                  : isInc
                    ? 'rgba(248, 222, 149, 0.82)'
                    : colors.onSurfaceVariant,
                ...typography.labelSm,
              },
            ]}
            numberOfLines={1}
          >
            {sublabel}
          </Text>
        )}
      </View>
      {isInc ? <Ionicons name="checkmark" size={20} color={SHEET_GRADIENTS.selectedRow.iconColor} /> : null}
      {isExc ? <Ionicons name="close" size={20} color={SHEET_GRADIENTS.excludedRow.iconColor} /> : null}
    </TouchableOpacity>
  );
});

function TriStateOptionList({
  options = [],
  initialInclude = [],
  initialExclude = [],
  allLabel = 'All',
  allSublabel = '',
  searchPlaceholder = '',
  emptySearchText = 'No matches.',
  footnote = '',
  topControl = null,
  onChange,
  onDone,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const insets = useSafeAreaInsets();
  const [selection, setSelection] = useState(() => ({
    include: Array.isArray(initialInclude) ? [...initialInclude] : [],
    exclude: Array.isArray(initialExclude) ? [...initialExclude] : [],
  }));
  const selectionRef = useRef(selection);
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);
  const { include, exclude } = selection;
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const includeSet = useMemo(() => new Set(include), [include]);
  const excludeSet = useMemo(() => new Set(exclude), [exclude]);

  const visibleOptions = useMemo(() => {
    const trimmed = deferredQuery.trim().toLowerCase();
    if (!trimmed) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(trimmed) ||
        String(opt.searchKey || '').toLowerCase().includes(trimmed),
    );
  }, [options, deferredQuery]);

  const handleGesture = useCallback(
    (value, gesture) => {
      const prev = selectionRef.current;
      const next = applyTriStateSelection(prev.include, prev.exclude, value, gesture);
      const updated = { include: next.include, exclude: next.exclude };
      selectionRef.current = updated;
      setSelection(updated);
      onChange?.(updated.include, updated.exclude);
    },
    [onChange],
  );

  const handleReset = useCallback(() => {
    const cleared = { include: [], exclude: [] };
    selectionRef.current = cleared;
    setSelection(cleared);
    onChange?.([], []);
  }, [onChange]);

  const totalActive = include.length + exclude.length;
  const isAll = totalActive === 0;
  const trimmedQuery = query.trim();

  const renderOption = useCallback(
    ({ item: opt }) => {
      const state = includeSet.has(opt.value)
        ? GENRE_STATE.INCLUDE
        : excludeSet.has(opt.value)
          ? GENRE_STATE.EXCLUDE
          : GENRE_STATE.NEUTRAL;
      return (
        <TriStateOptionRow
          value={opt.value}
          label={opt.label}
          sublabel={opt.sublabel}
          state={state}
          colors={colors}
          typography={typography}
          onGesture={handleGesture}
        />
      );
    },
    [includeSet, excludeSet, colors, typography, handleGesture],
  );

  const optionKeyExtractor = useCallback((opt) => String(opt.value), []);

  const listHeader = useMemo(() => {
    if (trimmedQuery) return null;
    return (
      <TouchableOpacity
        style={styles.optionRow}
        activeOpacity={0.72}
        onPress={handleReset}
        accessibilityRole="button"
        accessibilityState={{ selected: isAll }}
        accessibilityLabel={allLabel}
      >
        {isAll ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
        <View style={styles.optionCopy}>
          <Text
            style={[
              styles.optionLabel,
              {
                color: isAll ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                ...typography.bodyLg,
                fontWeight: isAll ? '700' : '500',
              },
            ]}
          >
            {allLabel}
          </Text>
          {!!allSublabel && (
            <Text
              style={[
                styles.optionSublabel,
                {
                  color: isAll ? 'rgba(248, 222, 149, 0.82)' : colors.onSurfaceVariant,
                  ...typography.labelSm,
                },
              ]}
            >
              {allSublabel}
            </Text>
          )}
        </View>
        {isAll ? (
          <Ionicons name="checkmark" size={20} color={SHEET_GRADIENTS.selectedRow.iconColor} />
        ) : null}
      </TouchableOpacity>
    );
  }, [trimmedQuery, handleReset, isAll, allLabel, allSublabel, colors, typography]);

  const listFooter = useMemo(
    () =>
      footnote ? (
        <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
          {footnote}
        </Text>
      ) : null,
    [footnote, colors.onSurfaceVariant, typography.labelSm],
  );

  const listEmpty = useMemo(
    () => (
      <Text style={[styles.emptyText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
        {emptySearchText}
      </Text>
    ),
    [emptySearchText, colors.onSurfaceVariant, typography.bodyMd],
  );

  return (
    <View style={[styles.virtualSheetWrap, { paddingBottom: Math.max(8, insets.bottom) }]}>
      <TriStateLegend colors={colors} typography={typography} />

      {Boolean(searchPlaceholder) && options.length > 6 && (
        <SheetSearchInput
          value={query}
          onChangeText={setQuery}
          placeholder={searchPlaceholder}
          accessibilityLabel={searchPlaceholder}
          clearAccessibilityLabel="Clear search"
          style={styles.searchWrap}
        />
      )}

      {typeof topControl === 'function' ? topControl({ include, exclude }) : topControl}

      <FlatList
        data={visibleOptions}
        renderItem={renderOption}
        keyExtractor={optionKeyExtractor}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        ListEmptyComponent={listEmpty}
        style={styles.optionList}
        contentContainerStyle={styles.optionListContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        updateCellsBatchingPeriod={40}
        windowSize={7}
      />

      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done"
        >
          <SheetSelectionSurface variant="selectedPill" borderRadius={12} />
          <Text
            style={[
              styles.doneText,
              { color: SHEET_GRADIENTS.selectedPill.textColor, ...typography.labelMd },
            ]}
          >
            {totalActive > 0 ? `Done (${totalActive} active)` : 'Done'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function HomeGenreSheet({
  genres = [],
  initialIncludeIds = [],
  initialExcludeIds = [],
  initialGenreLogic = 'OR',
  totalCount = 0,
  onChange,
  onGenreLogicChange,
  onDone,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const [genreLogic, setGenreLogic] = useState(initialGenreLogic === 'AND' ? 'AND' : 'OR');

  const handleSelectLogic = useCallback(
    (mode) => {
      setGenreLogic(mode);
      onGenreLogicChange?.(mode);
    },
    [onGenreLogicChange],
  );

  const options = useMemo(
    () =>
      (genres || []).map((g) => ({
        value: g.id,
        label: g.label,
        sublabel: g.count === 1 ? '1 title' : `${g.count} titles`,
      })),
    [genres],
  );

  const renderLogicToggle = useCallback(
    ({ include }) => {
      if (!include || include.length < 2) return null;
      return (
        <View style={styles.logicRow}>
          <Text style={[styles.logicLabel, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
            Match
          </Text>
          {['OR', 'AND'].map((mode) => {
            const selected = genreLogic === mode;
            return (
              <TouchableOpacity
                key={mode}
                style={styles.logicBtn}
                activeOpacity={0.72}
                onPress={() => handleSelectLogic(mode)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Match ${mode === 'AND' ? 'all' : 'any'} selected genres`}
              >
                <Text
                  style={[
                    styles.logicBtnText,
                    typography.labelSm,
                    { color: selected ? GOLD_ACCENT : colors.onSurfaceVariant },
                    selected && styles.logicBtnTextActive,
                  ]}
                >
                  {mode === 'AND' ? 'All (AND)' : 'Any (OR)'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      );
    },
    [genreLogic, handleSelectLogic, colors.onSurfaceVariant, typography.labelSm],
  );

  return (
    <TriStateOptionList
      options={options}
      initialInclude={initialIncludeIds}
      initialExclude={initialExcludeIds}
      allLabel="All Genres"
      allSublabel={
        totalCount > 0
          ? `Show all ${totalCount} ${totalCount === 1 ? 'title' : 'titles'}`
          : 'Include every genre'
      }
      searchPlaceholder="Search genres"
      emptySearchText="No genres match that search."
      topControl={renderLogicToggle}
      onChange={onChange}
      onDone={onDone}
    />
  );
}

export function HomeLanguageSheet({
  languages = [],
  initialIncludeCodes = [],
  initialExcludeCodes = [],
  totalCount = 0,
  onChange,
  onDone,
}) {
  const options = useMemo(
    () =>
      (languages || []).map((lang) => {
        const label =
          lang.isOther || lang.code === 'other'
            ? 'Other'
            : resolveLanguageLabel(lang.code) || lang.label;
        return {
          value: lang.code,
          label,
          searchKey: lang.code,
          sublabel: lang.count === 1 ? '1 title' : `${lang.count} titles`,
        };
      }),
    [languages],
  );

  return (
    <TriStateOptionList
      options={options}
      initialInclude={initialIncludeCodes}
      initialExclude={initialExcludeCodes}
      allLabel="All Languages"
      allSublabel={
        totalCount > 0
          ? `Show all ${totalCount} ${totalCount === 1 ? 'title' : 'titles'}`
          : 'Include every language'
      }
      searchPlaceholder="Search languages"
      emptySearchText="No languages match that search."
      onChange={onChange}
      onDone={onDone}
    />
  );
}

export function HomeCountrySheet({
  initialIncludeCodes = [],
  initialExcludeCodes = [],
  onRegionsLoaded,
  onChange,
  onDone,
}) {
  const [regions, setRegions] = useState(() => cachedWatchRegions);

  useEffect(() => {
    if (cachedWatchRegions) {
      onRegionsLoaded?.(cachedWatchRegions);
      return undefined;
    }
    let alive = true;
    fetchWatchProviderRegions()
      .then((fetched) => {
        if (fetched.length) {
          cachedWatchRegions = fetched;
          if (alive) {
            setRegions(fetched);
            onRegionsLoaded?.(fetched);
          }
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [onRegionsLoaded]);

  const options = useMemo(
    () =>
      (regions || FALLBACK_WATCH_REGIONS).map((region) => ({
        value: region.code,
        label: region.label,
        searchKey: region.code,
      })),
    [regions],
  );

  return (
    <TriStateOptionList
      options={options}
      initialInclude={initialIncludeCodes}
      initialExclude={initialExcludeCodes}
      allLabel="All Countries"
      allSublabel="Show titles across all streaming regions"
      searchPlaceholder="Search countries"
      emptySearchText="No countries match that search."
      footnote="Availability data by TMDB · JustWatch."
      onChange={onChange}
      onDone={onDone}
    />
  );
}

export function HomeServiceSheet({
  initialIncludeKeys = [],
  initialExcludeKeys = [],
  subscribedServices = null,
  onChange,
  onDone,
}) {
  const isFilteredBySubs = !isAllServicesSelected(subscribedServices);
  const options = useMemo(() => {
    const activeSet = new Set(getActiveServiceKeys(subscribedServices));
    return WHERE_TO_WATCH_SERVICES.filter((service) => activeSet.has(service.key)).map(
      (service) => ({
        value: service.key,
        label: service.label,
        searchKey: service.key,
      }),
    );
  }, [subscribedServices]);

  return (
    <TriStateOptionList
      options={options}
      initialInclude={initialIncludeKeys}
      initialExclude={initialExcludeKeys}
      allLabel="All Services"
      allSublabel={
        isFilteredBySubs
          ? 'Match titles across your selected streaming services'
          : 'Match titles across any streaming service'
      }
      footnote={
        isFilteredBySubs
          ? 'Showing your selected streaming services · Manage in Settings.'
          : 'Availability data by TMDB · JustWatch. Rent and buy options are not included.'
      }
      onChange={onChange}
      onDone={onDone}
    />
  );
}

export function HomeYearSheet({
  initialFromYear = '',
  initialToYear = '',
  onChange,
  onDone,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const insets = useSafeAreaInsets();
  const [fromYear, setFromYear] = useState(initialFromYear || '');
  const [toYear, setToYear] = useState(initialToYear || '');

  const handleChange = (nextFrom, nextTo) => {
    setFromYear(nextFrom || '');
    setToYear(nextTo || '');
    onChange?.(nextFrom || '', nextTo || '');
  };

  return (
    <View style={[styles.sheetContent, { paddingBottom: Math.max(12, insets.bottom) }]}>
      <YearFilterControl
        fromYear={fromYear}
        toYear={toYear}
        onChange={handleChange}
        colors={colors}
        typography={typography}
      />
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        Filter movies and TV shows on Home by release year.
      </Text>
      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done setting release year"
        >
          <SheetSelectionSurface variant="selectedPill" borderRadius={12} />
          <Text
            style={[
              styles.doneText,
              { color: SHEET_GRADIENTS.selectedPill.textColor, ...typography.labelMd },
            ]}
          >
            Done
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function HomeRatingSheet({
  initialMinRating = '',
  initialMaxRating = '',
  onChange,
  onDone,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const insets = useSafeAreaInsets();
  const [minRating, setMinRating] = useState(initialMinRating || '');
  const [maxRating, setMaxRating] = useState(initialMaxRating || '');

  const handleChange = (nextMin, nextMax) => {
    setMinRating(nextMin || '');
    setMaxRating(nextMax || '');
    onChange?.(nextMin || '', nextMax || '');
  };

  return (
    <View style={[styles.sheetContent, { paddingBottom: Math.max(12, insets.bottom) }]}>
      <RatingFilterControl
        minRating={minRating}
        maxRating={maxRating}
        onChange={handleChange}
        colors={colors}
        typography={typography}
      />
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        Filter movies and TV shows on Home by rating.
      </Text>
      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done setting rating"
        >
          <SheetSelectionSurface variant="selectedPill" borderRadius={12} />
          <Text
            style={[
              styles.doneText,
              { color: SHEET_GRADIENTS.selectedPill.textColor, ...typography.labelMd },
            ]}
          >
            Done
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function HomeRuntimeSheet({
  initialMinRuntime = '',
  initialMaxRuntime = '',
  onChange,
  onDone,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const insets = useSafeAreaInsets();
  const [minRuntime, setMinRuntime] = useState(initialMinRuntime || '');
  const [maxRuntime, setMaxRuntime] = useState(initialMaxRuntime || '');

  const handleChange = (nextMin, nextMax) => {
    setMinRuntime(nextMin || '');
    setMaxRuntime(nextMax || '');
    onChange?.(nextMin || '', nextMax || '');
  };

  return (
    <View style={[styles.sheetContent, { paddingBottom: Math.max(12, insets.bottom) }]}>
      <RuntimeFilterControl
        minRuntime={minRuntime}
        maxRuntime={maxRuntime}
        onChange={handleChange}
        colors={colors}
        typography={typography}
      />
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        Applies to movies on Home. Setting a runtime automatically focuses Home on Movies.
      </Text>
      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done setting runtime"
        >
          <SheetSelectionSurface variant="selectedPill" borderRadius={12} />
          <Text
            style={[
              styles.doneText,
              { color: SHEET_GRADIENTS.selectedPill.textColor, ...typography.labelMd },
            ]}
          >
            Done
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function HomeSeasonsSheet({
  initialMinSeasons = '',
  initialMaxSeasons = '',
  onChange,
  onDone,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const insets = useSafeAreaInsets();
  const [minSeasons, setMinSeasons] = useState(initialMinSeasons || '');
  const [maxSeasons, setMaxSeasons] = useState(initialMaxSeasons || '');

  const handleChange = (nextMin, nextMax) => {
    setMinSeasons(nextMin || '');
    setMaxSeasons(nextMax || '');
    onChange?.(nextMin || '', nextMax || '');
  };

  return (
    <View style={[styles.sheetContent, { paddingBottom: Math.max(12, insets.bottom) }]}>
      <SeasonsFilterControl
        minSeasons={minSeasons}
        maxSeasons={maxSeasons}
        onChange={handleChange}
        colors={colors}
        typography={typography}
      />
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        Applies to TV shows on Home. Setting seasons automatically focuses Home on Shows.
      </Text>
      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done setting seasons"
        >
          <SheetSelectionSurface variant="selectedPill" borderRadius={12} />
          <Text
            style={[
              styles.doneText,
              { color: SHEET_GRADIENTS.selectedPill.textColor, ...typography.labelMd },
            ]}
          >
            Done
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function HomeTvStatusSheet({
  initialTvStatus = '',
  onChange,
  onDone,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const insets = useSafeAreaInsets();
  const [tvStatus, setTvStatus] = useState(initialTvStatus || '');

  const handleChange = (nextStatus) => {
    const normalized = nextStatus || '';
    setTvStatus(normalized);
    onChange?.(normalized);
  };

  return (
    <View style={[styles.sheetContent, { paddingBottom: Math.max(12, insets.bottom) }]}>
      <TvStatusFilterControl
        tvStatus={tvStatus}
        onChange={handleChange}
        colors={colors}
        typography={typography}
      />
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        Applies to TV shows on Home. Setting show status automatically focuses Home on Shows.
      </Text>
      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done setting show status"
        >
          <SheetSelectionSurface variant="selectedPill" borderRadius={12} />
          <Text
            style={[
              styles.doneText,
              { color: SHEET_GRADIENTS.selectedPill.textColor, ...typography.labelMd },
            ]}
          >
            Done
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheetContent: {
    paddingBottom: 12,
    gap: 4,
  },
  virtualSheetWrap: {
    flex: 1,
    minHeight: 0,
    paddingBottom: 8,
  },
  optionList: {
    flex: 1,
    minHeight: 0,
  },
  optionListContent: {
    paddingBottom: 12,
    gap: 4,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingBottom: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendText: {
    letterSpacing: 0.2,
  },
  legendDot: {
    opacity: 0.5,
  },
  logicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  logicLabel: {
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  logicBtn: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  logicBtnText: {
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  logicBtnTextActive: {
    fontWeight: '800',
  },
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    minHeight: 56,
    overflow: 'hidden',
  },
  hubCopy: {
    flex: 1,
    gap: 2,
  },
  hubLabelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  hubLabel: {
    letterSpacing: 0.1,
  },
  hubScopeTag: {
    letterSpacing: 0.2,
    opacity: 0.72,
  },
  hubValue: {
    letterSpacing: 0.2,
  },
  resetButton: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    paddingVertical: 12,
  },
  resetText: {
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  doneButton: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    paddingVertical: 13,
    borderRadius: 12,
    overflow: 'hidden',
  },
  doneText: {
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  searchWrap: {
    marginBottom: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    minHeight: 50,
    overflow: 'hidden',
  },
  optionCopy: {
    flex: 1,
    gap: 2,
  },
  optionLabel: {
    letterSpacing: 0.1,
  },
  optionLabelExcluded: {
    textDecorationLine: 'line-through',
  },
  optionSublabel: {
    letterSpacing: 0.1,
  },
  emptyText: {
    textAlign: 'center',
    paddingVertical: 20,
  },
  footnote: {
    marginTop: 12,
    paddingHorizontal: 10,
    lineHeight: 18,
  },
});
