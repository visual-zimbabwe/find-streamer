// Unified Home Filters sheets:
// - HomeFiltersHubSheet: 5 uniform drill-down rows (Genre, Runtime, Language, Country, Service)
// - HomeGenreSheet, HomeLanguageSheet, HomeCountrySheet, HomeServiceSheet:
//   consistent multi-select tri-state sheets (tap to include, hold to exclude)
// - HomeRuntimeSheet: wraps Discover's RuntimeFilterControl (ANY / UNDER / OVER / BETWEEN)

import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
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
  formatTriStateSummary,
  isRuntimeFilterActive,
  triStateOf,
} from '../lib/homeFilters';
import { RuntimeFilterControl } from './RuntimeFilterControl';

const EXCLUDE_ACCENT = '#E57373';
const EXCLUDE_BG = 'rgba(229, 115, 115, 0.12)';

function HubRow({ icon, label, value, active, onPress, accessibilityLabel }) {
  const { theme } = useTheme();
  const { colors, typography } = theme;

  return (
    <TouchableOpacity
      style={[styles.hubRow, active && styles.hubRowActive]}
      activeOpacity={0.72}
      onPress={() => {
        Haptics.selectionAsync();
        onPress?.();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || `${label}: ${value}`}
    >
      <View style={[styles.hubIconWrap, active && styles.hubIconWrapActive]}>
        <Ionicons
          name={icon}
          size={18}
          color={active ? GOLD_ACCENT : colors.onSurfaceVariant}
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
              color: active ? GOLD_ACCENT : colors.onSurfaceVariant,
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
        color={active ? GOLD_ACCENT : colors.onSurfaceVariant}
      />
    </TouchableOpacity>
  );
}

export function HomeFiltersHubSheet({
  mediaFilter = null,
  includeGenreIds = [],
  excludeGenreIds = [],
  minRuntime = '',
  maxRuntime = '',
  includeLanguages = [],
  excludeLanguages = [],
  includeCountries = [],
  excludeCountries = [],
  countryLabelByCode = {},
  includeServices = [],
  excludeServices = [],
  onOpenGenre,
  onOpenRuntime,
  onOpenLanguage,
  onOpenCountry,
  onOpenService,
  onResetAll,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;

  const genreActive = includeGenreIds.length > 0 || excludeGenreIds.length > 0;
  const runtimeActive = mediaFilter !== 'tv' && isRuntimeFilterActive(minRuntime, maxRuntime);
  const languageActive = includeLanguages.length > 0 || excludeLanguages.length > 0;
  const countryActive = includeCountries.length > 0 || excludeCountries.length > 0;
  const serviceActive = includeServices.length > 0 || excludeServices.length > 0;

  const activeCount = countActiveHomeFilters({
    genreIds: includeGenreIds,
    excludeGenreIds,
    minRuntime: mediaFilter === 'tv' ? '' : minRuntime,
    maxRuntime: mediaFilter === 'tv' ? '' : maxRuntime,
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
      ) : null}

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
  const [include, setInclude] = useState(() =>
    Array.isArray(initialInclude) ? [...initialInclude] : [],
  );
  const [exclude, setExclude] = useState(() =>
    Array.isArray(initialExclude) ? [...initialExclude] : [],
  );
  const [query, setQuery] = useState('');

  const visibleOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(trimmed) ||
        String(opt.searchKey || '').toLowerCase().includes(trimmed),
    );
  }, [options, query]);

  const handleGesture = (value, gesture) => {
    if (gesture === 'hold') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } else {
      Haptics.selectionAsync();
    }
    const next = applyTriStateSelection(include, exclude, value, gesture);
    setInclude(next.include);
    setExclude(next.exclude);
    onChange?.(next.include, next.exclude);
  };

  const handleReset = () => {
    Haptics.selectionAsync();
    setInclude([]);
    setExclude([]);
    onChange?.([], []);
  };

  const totalActive = include.length + exclude.length;
  const isAll = totalActive === 0;

  return (
    <View style={styles.sheetContent}>
      <TriStateLegend colors={colors} typography={typography} />

      {Boolean(searchPlaceholder) && options.length > 6 && (
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.onSurfaceVariant} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={searchPlaceholder}
            placeholderTextColor={colors.onSurfaceVariant}
            style={[styles.searchInput, { color: colors.onSurface, ...typography.bodyLg }]}
            autoCorrect={false}
            accessibilityLabel={searchPlaceholder}
          />
          {query.length > 0 && (
            <TouchableOpacity
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close-circle" size={18} color={colors.onSurfaceVariant} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {!query.trim() && (
        <TouchableOpacity
          style={[styles.optionRow, isAll && styles.optionRowSelected]}
          activeOpacity={0.72}
          onPress={handleReset}
          accessibilityRole="button"
          accessibilityState={{ selected: isAll }}
          accessibilityLabel={allLabel}
        >
          <View style={styles.optionCopy}>
            <Text
              style={[
                styles.optionLabel,
                {
                  color: isAll ? GOLD_ACCENT : colors.onSurface,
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
                  { color: colors.onSurfaceVariant, ...typography.labelSm },
                ]}
              >
                {allSublabel}
              </Text>
            )}
          </View>
          {isAll ? <Ionicons name="checkmark" size={20} color={GOLD_ACCENT} /> : null}
        </TouchableOpacity>
      )}

      {visibleOptions.map((opt) => {
        const state = triStateOf(opt.value, include, exclude);
        const isInc = state === GENRE_STATE.INCLUDE;
        const isExc = state === GENRE_STATE.EXCLUDE;
        return (
          <TouchableOpacity
            key={String(opt.value)}
            style={[
              styles.optionRow,
              isInc && styles.optionRowSelected,
              isExc && styles.optionRowExcluded,
            ]}
            activeOpacity={0.72}
            delayLongPress={260}
            onPress={() => handleGesture(opt.value, 'tap')}
            onLongPress={() => handleGesture(opt.value, 'hold')}
            accessibilityRole="button"
            accessibilityState={{ selected: isInc }}
            accessibilityLabel={`${opt.label}${isInc ? ', included' : isExc ? ', excluded' : ''}`}
          >
            <View style={styles.optionCopy}>
              <Text
                style={[
                  styles.optionLabel,
                  {
                    color: isInc ? GOLD_ACCENT : isExc ? EXCLUDE_ACCENT : colors.onSurface,
                    ...typography.bodyLg,
                    fontWeight: isInc || isExc ? '700' : '500',
                  },
                  isExc && styles.optionLabelExcluded,
                ]}
                numberOfLines={1}
              >
                {opt.label}
              </Text>
              {!!opt.sublabel && (
                <Text
                  style={[
                    styles.optionSublabel,
                    {
                      color: isExc ? 'rgba(229, 115, 115, 0.72)' : colors.onSurfaceVariant,
                      ...typography.labelSm,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {opt.sublabel}
                </Text>
              )}
            </View>
            {isInc ? <Ionicons name="checkmark" size={20} color={GOLD_ACCENT} /> : null}
            {isExc ? <Ionicons name="close" size={20} color={EXCLUDE_ACCENT} /> : null}
          </TouchableOpacity>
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
          style={[styles.doneButton, { borderColor: GOLD_DIM }]}
          activeOpacity={0.78}
          onPress={() => {
            Haptics.selectionAsync();
            onDone();
          }}
          accessibilityRole="button"
          accessibilityLabel="Done"
        >
          <Text style={[styles.doneText, { color: GOLD_ACCENT, ...typography.labelMd }]}>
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
  const [regions, setRegions] = useState(null);

  useEffect(() => {
    let alive = true;
    fetchWatchProviderRegions()
      .then((fetched) => {
        if (alive && fetched.length) {
          setRegions(fetched);
          onRegionsLoaded?.(fetched);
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
          style={[styles.doneButton, { borderColor: GOLD_DIM }]}
          activeOpacity={0.78}
          onPress={() => {
            Haptics.selectionAsync();
            onDone();
          }}
          accessibilityRole="button"
          accessibilityLabel="Done setting runtime"
        >
          <Text style={[styles.doneText, { color: GOLD_ACCENT, ...typography.labelMd }]}>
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
  },
  hubRowActive: {
    backgroundColor: 'rgba(212, 168, 83, 0.10)',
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
    backgroundColor: 'rgba(212, 168, 83, 0.16)',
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
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: 'rgba(212, 168, 83, 0.10)',
  },
  doneText: {
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    minHeight: 50,
  },
  optionRowSelected: {
    backgroundColor: 'rgba(212, 168, 83, 0.12)',
  },
  optionRowExcluded: {
    backgroundColor: EXCLUDE_BG,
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
