// Unified Home Filters sheets:
// - HomeFiltersHubSheet: 5 uniform drill-down rows (Genre, Runtime, Language, Country, Service)
// - HomeGenreSheet, HomeLanguageSheet, HomeCountrySheet, HomeServiceSheet:
//   consistent multi-select tri-state sheets (tap to include, hold to exclude)
// - HomeRuntimeSheet: wraps Discover's RuntimeFilterControl (ANY / UNDER / OVER / BETWEEN)

import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeProvider';
import { GOLD_ACCENT, GOLD_DIM } from '../theme/programme';
import {
  FALLBACK_WATCH_REGIONS,
  WHERE_TO_WATCH_SERVICES,
  getServiceLabel,
} from '../lib/whereToWatch';
import { fetchWatchProviderRegions } from '../lib/tmdb';
import { resolveLanguageLabel } from '../lib/languages';
import { GENRE_STATE } from '../lib/genreTriState';
import {
  applyTriStateSelection,
  countActiveHomeFilters,
  formatHomeGenreSummary,
  formatHomeRuntimeSummary,
  formatHomeSeasonsSummary,
  formatHomeTvStatusSummary,
  formatTriStateSummary,
  isRuntimeFilterActive,
  isSeasonsFilterActive,
  isTvStatusFilterActive,
} from '../lib/homeFilters';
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

const HubRow = memo(function HubRow({ icon, label, value, active, onPress, accessibilityLabel }) {
  const { theme } = useTheme();
  const { colors, typography } = theme;

  return (
    <TouchableOpacity
      style={styles.hubRow}
      activeOpacity={0.72}
      onPress={() => {
        Haptics.selectionAsync();
        onPress?.();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || `${label}: ${value}`}
    >
      {active ? <SheetSelectionSurface variant="activeHubRow" borderRadius={12} /> : null}
      <View style={[styles.hubIconWrap, active && styles.hubIconWrapActive]}>
        <Ionicons
          name={icon}
          size={18}
          color={active ? SHEET_GRADIENTS.activeHubRow.iconColor : colors.onSurfaceVariant}
        />
      </View>
      <View style={styles.hubCopy}>
        <Text
          style={[
            styles.hubLabel,
            { color: colors.onSurface, ...typography.bodyLg, fontWeight: '600' },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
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

  const genreActive = includeGenreIds.length > 0 || excludeGenreIds.length > 0;
  const runtimeActive = mediaFilter !== 'tv' && isRuntimeFilterActive(minRuntime, maxRuntime);
  const seasonsActive = mediaFilter === 'tv' && isSeasonsFilterActive(minSeasons, maxSeasons);
  const tvStatusActive = mediaFilter === 'tv' && isTvStatusFilterActive(tvStatus);
  const languageActive = includeLanguages.length > 0 || excludeLanguages.length > 0;
  const countryActive = includeCountries.length > 0 || excludeCountries.length > 0;
  const serviceActive = includeServices.length > 0 || excludeServices.length > 0;

  const activeCount = countActiveHomeFilters({
    genreIds: includeGenreIds,
    excludeGenreIds,
    minRuntime: mediaFilter === 'tv' ? '' : minRuntime,
    maxRuntime: mediaFilter === 'tv' ? '' : maxRuntime,
    minSeasons: mediaFilter === 'tv' ? minSeasons : '',
    maxSeasons: mediaFilter === 'tv' ? maxSeasons : '',
    tvStatus: mediaFilter === 'tv' ? tvStatus : '',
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
    <View style={styles.sheetContent}>
      <HubRow
        icon="pricetags-outline"
        label="Genre"
        value={formatHomeGenreSummary(includeGenreIds, excludeGenreIds)}
        active={genreActive}
        onPress={onOpenGenre}
      />

      {mediaFilter !== 'tv' ? (
        <HubRow
          icon="time-outline"
          label="Runtime"
          value={formatHomeRuntimeSummary(minRuntime, maxRuntime)}
          active={runtimeActive}
          onPress={onOpenRuntime}
        />
      ) : (
        <>
          <HubRow
            icon="layers-outline"
            label="Seasons"
            value={formatHomeSeasonsSummary(minSeasons, maxSeasons)}
            active={seasonsActive}
            onPress={onOpenSeasons}
          />
          <HubRow
            icon="radio-outline"
            label="Status"
            value={formatHomeTvStatusSummary(tvStatus)}
            active={tvStatusActive}
            onPress={onOpenTvStatus}
          />
        </>
      )}

      <HubRow
        icon="language-outline"
        label="Language"
        value={languageSummary}
        active={languageActive}
        onPress={onOpenLanguage}
      />

      <HubRow
        icon="globe-outline"
        label="Country"
        value={countrySummary}
        active={countryActive}
        onPress={onOpenCountry}
      />

      <HubRow
        icon="tv-outline"
        label="Service"
        value={serviceSummary}
        active={serviceActive}
        onPress={onOpenService}
      />

      {activeCount > 0 ? (
        <TouchableOpacity
          style={[styles.resetButton, { borderColor: GOLD_DIM }]}
          activeOpacity={0.75}
          onPress={() => {
            Haptics.selectionAsync();
            onResetAll?.();
          }}
          accessibilityRole="button"
          accessibilityLabel="Reset all home filters"
        >
          <Ionicons name="refresh-outline" size={16} color={GOLD_ACCENT} />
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
  onChange,
  onDone,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const [selection, setSelection] = useState(() => ({
    include: Array.isArray(initialInclude) ? [...initialInclude] : [],
    exclude: Array.isArray(initialExclude) ? [...initialExclude] : [],
  }));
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
      if (gesture === 'hold') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } else {
        Haptics.selectionAsync();
      }
      setSelection((prev) => {
        const next = applyTriStateSelection(prev.include, prev.exclude, value, gesture);
        onChange?.(next.include, next.exclude);
        return { include: next.include, exclude: next.exclude };
      });
    },
    [onChange],
  );

  const handleReset = useCallback(() => {
    Haptics.selectionAsync();
    setSelection({ include: [], exclude: [] });
    onChange?.([], []);
  }, [onChange]);

  const totalActive = include.length + exclude.length;
  const isAll = totalActive === 0;

  return (
    <View style={styles.sheetContent}>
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

      {!query.trim() && (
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
          {isAll ? <Ionicons name="checkmark" size={20} color={SHEET_GRADIENTS.selectedRow.iconColor} /> : null}
        </TouchableOpacity>
      )}

      {visibleOptions.map((opt) => {
        const state = includeSet.has(opt.value)
          ? GENRE_STATE.INCLUDE
          : excludeSet.has(opt.value)
            ? GENRE_STATE.EXCLUDE
            : GENRE_STATE.NEUTRAL;
        return (
          <TriStateOptionRow
            key={String(opt.value)}
            value={opt.value}
            label={opt.label}
            sublabel={opt.sublabel}
            state={state}
            colors={colors}
            typography={typography}
            onGesture={handleGesture}
          />
        );
      })}

      {visibleOptions.length === 0 && (
        <Text style={[styles.emptyText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
          {emptySearchText}
        </Text>
      )}

      {!!footnote && (
        <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
          {footnote}
        </Text>
      )}

      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={() => {
            Haptics.selectionAsync();
            onDone();
          }}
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
  totalCount = 0,
  onChange,
  onDone,
}) {
  const options = useMemo(
    () =>
      (genres || []).map((g) => ({
        value: g.id,
        label: g.label,
        sublabel: g.count === 1 ? '1 title' : `${g.count} titles`,
      })),
    [genres],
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
  onChange,
  onDone,
}) {
  const options = useMemo(
    () =>
      WHERE_TO_WATCH_SERVICES.map((service) => ({
        value: service.key,
        label: service.label,
        searchKey: service.key,
      })),
    [],
  );

  return (
    <TriStateOptionList
      options={options}
      initialInclude={initialIncludeKeys}
      initialExclude={initialExcludeKeys}
      allLabel="All Services"
      allSublabel="Match titles across any streaming service"
      footnote="Availability data by TMDB · JustWatch. Rent and buy options are not included."
      onChange={onChange}
      onDone={onDone}
    />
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
  const [minRuntime, setMinRuntime] = useState(initialMinRuntime || '');
  const [maxRuntime, setMaxRuntime] = useState(initialMaxRuntime || '');

  const handleChange = (nextMin, nextMax) => {
    setMinRuntime(nextMin || '');
    setMaxRuntime(nextMax || '');
    onChange?.(nextMin || '', nextMax || '');
  };

  return (
    <View style={styles.sheetContent}>
      <RuntimeFilterControl
        minRuntime={minRuntime}
        maxRuntime={maxRuntime}
        onChange={handleChange}
        colors={colors}
        typography={typography}
      />
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        Applies to movies on Home. TV shows are hidden while a runtime filter is active.
      </Text>
      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={() => {
            Haptics.selectionAsync();
            onDone();
          }}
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
  const [minSeasons, setMinSeasons] = useState(initialMinSeasons || '');
  const [maxSeasons, setMaxSeasons] = useState(initialMaxSeasons || '');

  const handleChange = (nextMin, nextMax) => {
    setMinSeasons(nextMin || '');
    setMaxSeasons(nextMax || '');
    onChange?.(nextMin || '', nextMax || '');
  };

  return (
    <View style={styles.sheetContent}>
      <SeasonsFilterControl
        minSeasons={minSeasons}
        maxSeasons={maxSeasons}
        onChange={handleChange}
        colors={colors}
        typography={typography}
      />
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        Filter TV shows on Home by number of seasons.
      </Text>
      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={() => {
            Haptics.selectionAsync();
            onDone();
          }}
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
  const [tvStatus, setTvStatus] = useState(initialTvStatus || '');

  const handleChange = (nextStatus) => {
    const normalized = nextStatus || '';
    setTvStatus(normalized);
    onChange?.(normalized);
  };

  return (
    <View style={styles.sheetContent}>
      <TvStatusFilterControl
        tvStatus={tvStatus}
        onChange={handleChange}
        colors={colors}
        typography={typography}
      />
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        Filter TV shows on Home by returning or ended status.
      </Text>
      {onDone ? (
        <TouchableOpacity
          style={styles.doneButton}
          activeOpacity={0.82}
          onPress={() => {
            Haptics.selectionAsync();
            onDone();
          }}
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
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    minHeight: 58,
    overflow: 'hidden',
  },
  hubIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  hubIconWrapActive: {
    backgroundColor: 'rgba(212, 168, 83, 0.22)',
  },
  hubCopy: {
    flex: 1,
    gap: 2,
  },
  hubLabel: {
    letterSpacing: 0.1,
  },
  hubValue: {
    letterSpacing: 0.2,
  },
  resetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: 'rgba(212, 168, 83, 0.08)',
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
