import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  DECADE_PRESETS,
  FRANCHISE_SIZE_OPTIONS,
  getAvailableFranchiseGenres,
  getFranchiseTypeCounts,
  getRegionCounts,
} from '../lib/collectionFilters';
import {
  FRANCHISE_GROUP_OPTIONS,
  FRANCHISE_REGIONS,
  FRANCHISE_SORT_OPTIONS,
  FRANCHISE_TYPES,
  MOVIE_GENRE_LIST,
} from '../lib/franchiseTaxonomy';
import { GENRE_STATE } from '../lib/genreTriState';
import { applyTriStateSelection, TMDB_GENRE_LABELS } from '../lib/homeFilters';
import { GOLD_ACCENT, GOLD_DIM } from '../theme/programme';
import { scale, verticalScale } from '../utils/responsive';
import { RatingFilterControl } from './RatingFilterControl';
import { YearFilterControl } from './YearFilterControl';
import {
  SHEET_GRADIENTS,
  SheetSearchInput,
  SheetSelectionSurface,
  computeEffectiveKeyboardInset,
} from './StackBottomSheet';

const EXCLUDE_ACCENT = '#FF8A8A';

const HubRow = memo(function HubRow({ icon, label, value, active, onPress, colors, typography }) {
  return (
    <TouchableOpacity
      style={styles.hubRow}
      activeOpacity={0.74}
      onPress={() => {
        Haptics.selectionAsync();
        onPress?.();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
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

const TriStateGenreRow = memo(function TriStateGenreRow({
  genre,
  state,
  onPress,
  onLongPress,
  colors,
  typography,
}) {
  const isIncluded = state === GENRE_STATE.INCLUDE;
  const isExcluded = state === GENRE_STATE.EXCLUDE;

  return (
    <TouchableOpacity
      style={styles.optionRow}
      activeOpacity={0.74}
      onPress={() => {
        Haptics.selectionAsync();
        onPress(genre.id);
      }}
      onLongPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onLongPress(genre.id);
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: isIncluded }}
      accessibilityLabel={`${genre.label}, ${state}`}
    >
      {isIncluded ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
      {isExcluded ? <SheetSelectionSurface variant="excludedRow" borderRadius={12} /> : null}
      <View style={styles.optionCopy}>
        <Text
          style={[
            styles.optionLabel,
            {
              color: isIncluded
                ? SHEET_GRADIENTS.selectedRow.textColor
                : isExcluded
                  ? SHEET_GRADIENTS.excludedRow.textColor
                  : colors.onSurface,
              ...typography.bodyMd,
              fontWeight: isIncluded || isExcluded ? '700' : '500',
            },
          ]}
        >
          {genre.label}
        </Text>
      </View>
      {genre.count != null && (
        <Text
          style={[
            styles.optionCount,
            { color: colors.onSurfaceVariant, ...typography.labelSm },
          ]}
        >
          {genre.count}
        </Text>
      )}
      {isIncluded && (
        <Ionicons
          name="checkmark-circle"
          size={18}
          color={SHEET_GRADIENTS.selectedRow.iconColor}
        />
      )}
      {isExcluded && (
        <Ionicons
          name="close-circle"
          size={18}
          color={SHEET_GRADIENTS.excludedRow.iconColor}
        />
      )}
    </TouchableOpacity>
  );
});

/**
 * Compact Discover-parity filter & browse hub for Franchises.
 * Follows Trova's HomeFilterSheets drill-down pattern so zero canvas space is
 * wasted on stacked control bars.
 */
export function FranchiseFilterSheet({
  visible,
  initialSubpage = 'hub', // 'hub' | 'genres' | 'rating' | 'year' | 'types' | 'regions' | 'size' | 'sort'
  onClose,
  colors,
  typography,
  radii,
  allRows = [],
  resultCount = 0,
  sortMode = 'popular',
  onSortModeChange,
  groupBy = 'popular',
  onGroupByChange,
  includeGenreIds = [],
  excludeGenreIds = [],
  onGenresChange,
  minRating = '0',
  maxRating = '10.0',
  onRatingChange,
  fromYear = '',
  toYear = '',
  onYearRangeChange,
  decadeFilters = [],
  onToggleDecadeFilter,
  franchiseTypes = [],
  onToggleFranchiseType,
  regions = [],
  onToggleRegion,
  sizeFilters = [],
  onToggleSizeFilter,
  activeFilterCount = 0,
  onResetAll,
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [baseWindowHeight, setBaseWindowHeight] = useState(windowHeight);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [subpage, setSubpage] = useState(initialSubpage);
  const [genreQuery, setGenreQuery] = useState('');
  const [regionQuery, setRegionQuery] = useState('');

  useEffect(() => {
    if (!visible) return undefined;
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardHeight(Math.round(e?.endCoordinates?.height || 0));
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
      setBaseWindowHeight(windowHeight);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible, windowHeight]);

  const handleClose = useCallback(() => {
    setSubpage(initialSubpage || 'hub');
    setGenreQuery('');
    setRegionQuery('');
    setKeyboardHeight(0);
    onClose?.();
  }, [initialSubpage, onClose]);

  const effectiveKeyboardInset = computeEffectiveKeyboardInset(
    baseWindowHeight,
    windowHeight,
    keyboardHeight,
  );

  const typeCounts = useMemo(() => getFranchiseTypeCounts(allRows), [allRows]);
  const regionCounts = useMemo(() => getRegionCounts(allRows), [allRows]);
  const availableGenres = useMemo(() => {
    const derived = getAvailableFranchiseGenres(allRows);
    if (derived.length > 0) return derived;
    return MOVIE_GENRE_LIST.map((g) => ({ ...g, count: null }));
  }, [allRows]);

  const filteredGenres = useMemo(() => {
    const q = genreQuery.trim().toLowerCase();
    if (!q) return availableGenres;
    return availableGenres.filter((g) => g.label.toLowerCase().includes(q));
  }, [availableGenres, genreQuery]);

  const filteredRegions = useMemo(() => {
    const q = regionQuery.trim().toLowerCase();
    if (!q) return FRANCHISE_REGIONS;
    return FRANCHISE_REGIONS.filter(
      (r) =>
        r.label.toLowerCase().includes(q) || r.description.toLowerCase().includes(q),
    );
  }, [regionQuery]);

  const handleGenreGesture = useCallback(
    (genreId, gesture) => {
      const next = applyTriStateSelection(includeGenreIds, excludeGenreIds, genreId, gesture);
      onGenresChange?.(next.include, next.exclude);
    },
    [includeGenreIds, excludeGenreIds, onGenresChange],
  );

  const genreSummary = useMemo(() => {
    const parts = [];
    if (includeGenreIds.length > 0) {
      parts.push(
        includeGenreIds
          .slice(0, 2)
          .map((id) => TMDB_GENRE_LABELS[id] || id)
          .join(', ') + (includeGenreIds.length > 2 ? ` +${includeGenreIds.length - 2}` : ''),
      );
    }
    if (excludeGenreIds.length > 0) {
      parts.push(`No ${excludeGenreIds.map((id) => TMDB_GENRE_LABELS[id] || id).slice(0, 2).join(', ')}`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'All genres';
  }, [includeGenreIds, excludeGenreIds]);

  const ratingActive = (parseFloat(minRating) || 0) > 0 || (parseFloat(maxRating) || 10) < 10;
  const ratingSummary = useMemo(() => {
    if (!ratingActive) return 'Any rating';
    const lo = parseFloat(minRating) || 0;
    const hi = parseFloat(maxRating) || 10;
    if (lo > 0 && hi < 10) return `${lo.toFixed(1)} – ${hi.toFixed(1)} ★`;
    if (lo > 0) return `${lo.toFixed(1)}+ ★`;
    return `Up to ${hi.toFixed(1)} ★`;
  }, [ratingActive, minRating, maxRating]);

  const yearActive = Boolean(fromYear || toYear || decadeFilters.length > 0);
  const yearSummary = useMemo(() => {
    if (fromYear && toYear) return fromYear === toYear ? fromYear : `${fromYear}–${toYear}`;
    if (fromYear) return `From ${fromYear}`;
    if (toYear) return `Up to ${toYear}`;
    if (decadeFilters.length > 0) return decadeFilters.join(', ');
    return 'All years';
  }, [fromYear, toYear, decadeFilters]);

  const typeSummary = useMemo(() => {
    if (franchiseTypes.length === 0) return 'All types';
    return franchiseTypes
      .map((key) => FRANCHISE_TYPES.find((t) => t.key === key)?.label || key)
      .join(', ');
  }, [franchiseTypes]);

  const regionSummary = useMemo(() => {
    if (regions.length === 0) return 'All regions';
    return regions.join(', ');
  }, [regions]);

  const sizeSummary = useMemo(() => {
    if (sizeFilters.length === 0) return 'Any length';
    return sizeFilters
      .map((key) => FRANCHISE_SIZE_OPTIONS.find((s) => s.key === key)?.label || key)
      .join(', ');
  }, [sizeFilters]);

  const sortAndGroupSummary = useMemo(() => {
    const sortLabel = FRANCHISE_SORT_OPTIONS.find((s) => s.key === sortMode)?.label || 'Popular';
    const groupLabel = FRANCHISE_GROUP_OPTIONS.find((g) => g.key === groupBy)?.label || 'Featured';
    return `${sortLabel} · ${groupLabel}`;
  }, [sortMode, groupBy]);

  const subpageTitle = useMemo(() => {
    switch (subpage) {
      case 'genres':
        return 'Genres';
      case 'rating':
        return 'Rating';
      case 'year':
        return 'Year & Era';
      case 'types':
        return 'Franchise Type';
      case 'regions':
        return 'Region';
      case 'size':
        return 'Franchise Size';
      case 'sort':
        return 'Sort & Group';
      default:
        return 'Filter & Explore';
    }
  }, [subpage]);

  const sheetMaxHeight = Math.round(windowHeight * 0.88);
  const scrollMaxHeight = sheetMaxHeight - verticalScale(140) - insets.bottom;

  if (!visible) return null;

  return (
    <Modal visible animationType="slide" transparent onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={handleClose} />
        <View
          style={[
            styles.sheet,
            {
              maxHeight: sheetMaxHeight,
              backgroundColor: colors.surface,
              borderTopLeftRadius: radii.xl,
              borderTopRightRadius: radii.xl,
              paddingBottom: insets.bottom + 14,
            },
          ]}
        >
          {/* Sheet Header */}
          <View style={styles.sheetHeader}>
            <View style={styles.headerLeft}>
              {subpage !== 'hub' && (
                <TouchableOpacity
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSubpage('hub');
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={styles.backBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Back to filters"
                >
                  <Ionicons name="chevron-back" size={20} color={GOLD_ACCENT} />
                </TouchableOpacity>
              )}
              <View>
                <Text style={[styles.eyebrow, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                  Franchises
                </Text>
                <Text style={[{ color: colors.onSurface, ...typography.titleMd, fontWeight: '800' }]}>
                  {subpageTitle}
                </Text>
              </View>
            </View>

            <View style={styles.headerRight}>
              {activeFilterCount > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    Haptics.selectionAsync();
                    onResetAll?.();
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={styles.resetLink}
                  accessibilityRole="button"
                  accessibilityLabel="Reset all franchise filters"
                >
                  <Text style={[{ color: colors.onSurfaceVariant, ...typography.labelSm, fontWeight: '700' }]}>
                    Reset
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={handleClose}
                style={[styles.donePill, { borderRadius: radii.full }]}
                accessibilityRole="button"
                accessibilityLabel={`Show ${resultCount} franchises`}
              >
                <SheetSelectionSurface variant="selectedPill" borderRadius={999} />
                <Text
                  style={[
                    {
                      color: SHEET_GRADIENTS.selectedPill.textColor,
                      ...typography.labelSm,
                      fontWeight: '800',
                    },
                  ]}
                >
                  Show {resultCount.toLocaleString()}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            style={[styles.scroll, { maxHeight: scrollMaxHeight }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={[
              styles.scrollBody,
              effectiveKeyboardInset > 0
                ? { paddingBottom: effectiveKeyboardInset + scale(24) }
                : null,
            ]}
          >
            {/* HUB VIEW */}
            {subpage === 'hub' && (
              <View style={styles.hubList}>
                <HubRow
                  icon="swap-vertical-outline"
                  label="Sort & Group"
                  value={sortAndGroupSummary}
                  active={sortMode !== 'popular' || groupBy !== 'popular'}
                  onPress={() => setSubpage('sort')}
                  colors={colors}
                  typography={typography}
                />
                <HubRow
                  icon="layers-outline"
                  label="Franchise Type"
                  value={typeSummary}
                  active={franchiseTypes.length > 0}
                  onPress={() => setSubpage('types')}
                  colors={colors}
                  typography={typography}
                />
                <HubRow
                  icon="globe-outline"
                  label="Region"
                  value={regionSummary}
                  active={regions.length > 0}
                  onPress={() => setSubpage('regions')}
                  colors={colors}
                  typography={typography}
                />
                <HubRow
                  icon="pricetags-outline"
                  label="Genres"
                  value={genreSummary}
                  active={includeGenreIds.length > 0 || excludeGenreIds.length > 0}
                  onPress={() => setSubpage('genres')}
                  colors={colors}
                  typography={typography}
                />
                <HubRow
                  icon="star-outline"
                  label="Rating"
                  value={ratingSummary}
                  active={ratingActive}
                  onPress={() => setSubpage('rating')}
                  colors={colors}
                  typography={typography}
                />
                <HubRow
                  icon="calendar-outline"
                  label="Year & Era"
                  value={yearSummary}
                  active={yearActive}
                  onPress={() => setSubpage('year')}
                  colors={colors}
                  typography={typography}
                />
                <HubRow
                  icon="film-outline"
                  label="Size"
                  value={sizeSummary}
                  active={sizeFilters.length > 0}
                  onPress={() => setSubpage('size')}
                  colors={colors}
                  typography={typography}
                />

                {activeFilterCount > 0 && (
                  <TouchableOpacity
                    style={[styles.resetButton, { borderColor: GOLD_DIM }]}
                    activeOpacity={0.75}
                    onPress={() => {
                      Haptics.selectionAsync();
                      onResetAll?.();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Reset all filters"
                  >
                    <Ionicons name="refresh-outline" size={16} color={GOLD_ACCENT} />
                    <Text style={[{ color: GOLD_ACCENT, ...typography.labelMd, fontWeight: '700' }]}>
                      Reset all filters
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* SORT & GROUP SUBPAGE */}
            {subpage === 'sort' && (
              <View style={styles.subpageContent}>
                <Text style={[styles.sectionLabel, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
                  Sort Order
                </Text>
                <View style={styles.optionList}>
                  {FRANCHISE_SORT_OPTIONS.map((opt) => {
                    const active = sortMode === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={styles.optionRow}
                        activeOpacity={0.75}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onSortModeChange?.(opt.key);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        {active ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
                        <Ionicons
                          name={opt.icon}
                          size={17}
                          color={active ? SHEET_GRADIENTS.selectedRow.iconColor : colors.onSurfaceVariant}
                        />
                        <Text
                          style={[
                            styles.optionLabel,
                            {
                              color: active ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                              ...typography.bodyMd,
                              fontWeight: active ? '700' : '500',
                            },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {active && (
                          <Ionicons
                            name="checkmark-circle"
                            size={18}
                            color={SHEET_GRADIENTS.selectedRow.iconColor}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text
                  style={[
                    styles.sectionLabel,
                    { color: colors.onSurfaceVariant, ...typography.labelSm, marginTop: scale(10) },
                  ]}
                >
                  Group By
                </Text>
                <View style={styles.optionList}>
                  {FRANCHISE_GROUP_OPTIONS.map((opt) => {
                    const active = groupBy === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={styles.optionRow}
                        activeOpacity={0.75}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onGroupByChange?.(opt.key);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        {active ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
                        <View style={styles.optionCopy}>
                          <Text
                            style={[
                              styles.optionLabel,
                              {
                                color: active ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                                ...typography.bodyMd,
                                fontWeight: active ? '700' : '600',
                              },
                            ]}
                          >
                            {opt.label}
                          </Text>
                          <Text
                            style={[
                              styles.optionSublabel,
                              { color: colors.onSurfaceVariant, ...typography.labelSm },
                            ]}
                          >
                            {opt.description}
                          </Text>
                        </View>
                        {active && (
                          <Ionicons
                            name="checkmark-circle"
                            size={18}
                            color={SHEET_GRADIENTS.selectedRow.iconColor}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* FRANCHISE TYPE SUBPAGE */}
            {subpage === 'types' && (
              <View style={styles.subpageContent}>
                <Text style={[styles.helperCopy, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
                  Select one or more franchise structures to focus your shelf.
                </Text>
                <View style={styles.optionList}>
                  {FRANCHISE_TYPES.map((typeDef) => {
                    const active = franchiseTypes.includes(typeDef.key);
                    const count = typeCounts[typeDef.key] || 0;
                    return (
                      <TouchableOpacity
                        key={typeDef.key}
                        style={styles.optionRow}
                        activeOpacity={0.75}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onToggleFranchiseType?.(typeDef.key);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${typeDef.label}: ${typeDef.definition}, ${count} franchises`}
                      >
                        {active ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
                        <Ionicons
                          name={typeDef.icon}
                          size={18}
                          color={active ? SHEET_GRADIENTS.selectedRow.iconColor : colors.onSurfaceVariant}
                        />
                        <View style={styles.optionCopy}>
                          <Text
                            style={[
                              styles.optionLabel,
                              {
                                color: active ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                                ...typography.bodyMd,
                                fontWeight: active ? '700' : '600',
                              },
                            ]}
                          >
                            {typeDef.label}
                          </Text>
                          <Text
                            style={[
                              styles.optionSublabel,
                              { color: colors.onSurfaceVariant, ...typography.labelSm },
                            ]}
                          >
                            {typeDef.definition}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.optionCount,
                            { color: active ? GOLD_ACCENT : colors.onSurfaceVariant, ...typography.labelSm },
                          ]}
                        >
                          {count}
                        </Text>
                        {active && (
                          <Ionicons
                            name="checkmark-circle"
                            size={18}
                            color={SHEET_GRADIENTS.selectedRow.iconColor}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* REGION SUBPAGE */}
            {subpage === 'regions' && (
              <View style={styles.subpageContent}>
                <SheetSearchInput
                  value={regionQuery}
                  onChangeText={setRegionQuery}
                  placeholder="Search regions (e.g. Nordic, East Asia)…"
                  accessibilityLabel="Search regions"
                />
                <View style={styles.optionList}>
                  {filteredRegions.map((region) => {
                    const active = regions.includes(region.key);
                    const count = regionCounts[region.key] || 0;
                    return (
                      <TouchableOpacity
                        key={region.key}
                        style={styles.optionRow}
                        activeOpacity={0.75}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onToggleRegion?.(region.key);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${region.label}, ${count} franchises`}
                      >
                        {active ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
                        <View style={styles.optionCopy}>
                          <Text
                            style={[
                              styles.optionLabel,
                              {
                                color: active ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                                ...typography.bodyMd,
                                fontWeight: active ? '700' : '600',
                              },
                            ]}
                          >
                            {region.label}
                          </Text>
                          {Boolean(region.description) && (
                            <Text
                              style={[
                                styles.optionSublabel,
                                { color: colors.onSurfaceVariant, ...typography.labelSm },
                              ]}
                              numberOfLines={1}
                            >
                              {region.description}
                            </Text>
                          )}
                        </View>
                        <Text
                          style={[
                            styles.optionCount,
                            { color: active ? GOLD_ACCENT : colors.onSurfaceVariant, ...typography.labelSm },
                          ]}
                        >
                          {count}
                        </Text>
                        {active && (
                          <Ionicons
                            name="checkmark-circle"
                            size={18}
                            color={SHEET_GRADIENTS.selectedRow.iconColor}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* GENRES SUBPAGE (TRI-STATE) */}
            {subpage === 'genres' && (
              <View style={styles.subpageContent}>
                <SheetSearchInput
                  value={genreQuery}
                  onChangeText={setGenreQuery}
                  placeholder="Search genres…"
                  accessibilityLabel="Search franchise genres"
                />
                <View style={styles.legendRow}>
                  <View style={styles.legendItem}>
                    <Ionicons name="checkmark" size={13} color={GOLD_ACCENT} />
                    <Text style={[styles.legendText, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
                      Tap to include
                    </Text>
                  </View>
                  <Text style={{ color: colors.onSurfaceVariant }}>·</Text>
                  <View style={styles.legendItem}>
                    <Ionicons name="close" size={13} color={EXCLUDE_ACCENT} />
                    <Text style={[styles.legendText, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
                      Hold to exclude
                    </Text>
                  </View>
                </View>
                <View style={styles.optionList}>
                  {filteredGenres.map((genre) => {
                    const state = includeGenreIds.includes(genre.id)
                      ? GENRE_STATE.INCLUDE
                      : excludeGenreIds.includes(genre.id)
                        ? GENRE_STATE.EXCLUDE
                        : GENRE_STATE.NEUTRAL;
                    return (
                      <TriStateGenreRow
                        key={genre.id}
                        genre={genre}
                        state={state}
                        onPress={(id) => handleGenreGesture(id, 'tap')}
                        onLongPress={(id) => handleGenreGesture(id, 'hold')}
                        colors={colors}
                        typography={typography}
                      />
                    );
                  })}
                </View>
              </View>
            )}

            {/* RATING SUBPAGE */}
            {subpage === 'rating' && (
              <View style={styles.subpageContent}>
                <RatingFilterControl
                  minRating={minRating}
                  maxRating={maxRating}
                  onChange={(lo, hi) => onRatingChange?.(lo, hi)}
                  colors={colors}
                  typography={typography}
                />
              </View>
            )}

            {/* YEAR & ERA SUBPAGE */}
            {subpage === 'year' && (
              <View style={styles.subpageContent}>
                <YearFilterControl
                  fromYear={fromYear}
                  toYear={toYear}
                  onChange={(from, to) => onYearRangeChange?.(from, to)}
                  colors={colors}
                  typography={typography}
                />
                <Text
                  style={[
                    styles.sectionLabel,
                    { color: colors.onSurfaceVariant, ...typography.labelSm, marginTop: scale(12) },
                  ]}
                >
                  Quick Decades
                </Text>
                <View style={styles.pillWrap}>
                  {DECADE_PRESETS.map((preset) => {
                    const active = decadeFilters.includes(preset.key);
                    return (
                      <TouchableOpacity
                        key={preset.key}
                        style={[
                          styles.chipPill,
                          {
                            backgroundColor: active ? 'transparent' : colors.surfaceContainerHigh,
                            borderRadius: radii.full,
                          },
                        ]}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onToggleDecadeFilter?.(preset.key);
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
                          {preset.key}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* SIZE SUBPAGE */}
            {subpage === 'size' && (
              <View style={styles.subpageContent}>
                <Text style={[styles.helperCopy, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
                  Filter by total number of films in the franchise.
                </Text>
                <View style={styles.pillWrap}>
                  {FRANCHISE_SIZE_OPTIONS.map((opt) => {
                    const active = sizeFilters.includes(opt.key);
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[
                          styles.chipPill,
                          {
                            backgroundColor: active ? 'transparent' : colors.surfaceContainerHigh,
                            borderRadius: radii.full,
                          },
                        ]}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onToggleSizeFilter?.(opt.key);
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
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    paddingTop: 16,
    paddingHorizontal: scale(20),
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: scale(14),
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  backBtn: {
    padding: 4,
    marginLeft: -6,
  },
  eyebrow: {
    fontWeight: '800',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  resetLink: {
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  donePill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    overflow: 'hidden',
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollBody: {
    paddingBottom: scale(20),
  },
  hubList: {
    gap: scale(6),
  },
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scale(12),
    paddingVertical: scale(12),
    borderRadius: 12,
    gap: scale(12),
    overflow: 'hidden',
  },
  hubIconWrap: {
    width: scale(34),
    height: scale(34),
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  hubIconWrapActive: {
    backgroundColor: 'rgba(212,168,83,0.16)',
  },
  hubCopy: {
    flex: 1,
    gap: 2,
  },
  hubLabel: {
    fontSize: scale(14),
  },
  hubValue: {
    fontSize: scale(11.5),
  },
  resetButton: {
    marginTop: scale(10),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: scale(11),
    borderRadius: 12,
    borderWidth: 1,
  },
  subpageContent: {
    gap: scale(10),
  },
  sectionLabel: {
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  helperCopy: {
    lineHeight: scale(17),
  },
  optionList: {
    gap: scale(4),
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scale(12),
    paddingVertical: scale(11),
    borderRadius: 12,
    gap: scale(10),
    overflow: 'hidden',
  },
  optionCopy: {
    flex: 1,
    gap: 1,
  },
  optionLabel: {
    flex: 1,
  },
  optionSublabel: {
    fontSize: scale(11),
  },
  optionCount: {
    fontWeight: '700',
    fontSize: scale(11.5),
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendText: {
    fontSize: scale(11),
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    overflow: 'hidden',
  },
});
