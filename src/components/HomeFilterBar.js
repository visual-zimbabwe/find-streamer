import React, { memo, useCallback } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { scale } from '../utils/responsive';
import { GOLD_ACCENT } from '../theme/programme';

const ACTIVE_UNDERLINE_GRADIENT = [
  'rgba(212, 168, 83, 0.15)',
  '#F0C97A',
  '#D4A853',
  'rgba(212, 168, 83, 0.15)',
];
const ACTIVE_BADGE_GRADIENT = ['#F2CF83', '#D4A853'];

/**
 * Home's browse header: the wordmark over a single navigation row with
 *   Movies · Shows · Franchises ›  — centered on screen
 *   [options icon + optional badge] — bare icon pinned to the far right
 */
const Chip = memo(function Chip({
  label,
  active,
  trailingIcon,
  onPress,
  accessibilityLabel,
  accessibilityRole = 'button',
  selected,
}) {
  const { theme } = useTheme();
  const { typography } = theme;
  const handlePress = useCallback(() => {
    onPress?.();
  }, [onPress]);
  return (
    <TouchableOpacity
      style={styles.chip}
      activeOpacity={0.78}
      onPress={handlePress}
      accessibilityRole={accessibilityRole}
      accessibilityState={accessibilityRole === 'tab' ? { selected } : undefined}
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.chipRow}>
        <Text
          style={[
            styles.chipText,
            typography.labelSm,
            { color: active ? '#F2CF83' : 'rgba(254,251,246,0.88)' },
            active && styles.chipTextActive,
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {trailingIcon ? (
          <Ionicons
            name={trailingIcon}
            size={12}
            color={active ? '#F2CF83' : 'rgba(254,251,246,0.65)'}
          />
        ) : null}
      </View>
      {active ? (
        <LinearGradient
          colors={ACTIVE_UNDERLINE_GRADIENT}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.chipUnderline}
        />
      ) : (
        <View style={styles.chipUnderlineSpacer} />
      )}
    </TouchableOpacity>
  );
});

export const HomeFilterBar = memo(function HomeFilterBar({
  headerScrolled = false,
  mediaFilter = null,
  onMediaFilterChange,
  onOpenCollections,
  activeFilterCount = 0,
  activeFilterPills = [],
  onClearAllFilters,
  checkingLabel = null,
  onOpenFilters,
  onWordmarkPress,
}) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { colors, fonts, typography } = theme;

  const filtersActive = activeFilterCount > 0;
  const showActiveStrip =
    (filtersActive && Array.isArray(activeFilterPills) && activeFilterPills.length > 0) ||
    Boolean(checkingLabel);

  const toggleMovies = useCallback(() => {
    onMediaFilterChange?.(mediaFilter === 'movie' ? null : 'movie');
  }, [mediaFilter, onMediaFilterChange]);

  const toggleShows = useCallback(() => {
    onMediaFilterChange?.(mediaFilter === 'tv' ? null : 'tv');
  }, [mediaFilter, onMediaFilterChange]);

  const handleOpenFilters = useCallback(() => {
    onOpenFilters?.();
  }, [onOpenFilters]);

  return (
    <View style={[styles.header, { paddingTop: insets.top + scale(10) }]} pointerEvents="box-none">
      {headerScrolled ? (
        Platform.OS === 'ios' ? (
          <BlurView
            intensity={72}
            tint="dark"
            style={StyleSheet.absoluteFillObject}
            experimentalBlurMethod="dimezisBlurView"
          />
        ) : (
          <View style={[StyleSheet.absoluteFillObject, { backgroundColor: colors.glass }]} />
        )
      ) : (
        // A solid-at-top, fading-down scrim: gives the wordmark and chips a
        // reliable dark backing and masks the hero card's baked-in title so it
        // can't bleed through behind the chips.
        <LinearGradient
          colors={['rgba(0,0,0,0.9)', 'rgba(0,0,0,0.72)', 'rgba(0,0,0,0)']}
          locations={[0, 0.6, 1]}
          style={StyleSheet.absoluteFillObject}
        />
      )}

      {onWordmarkPress ? (
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onWordmarkPress}
          hitSlop={{ top: 6, bottom: 4, left: 24, right: 24 }}
          accessibilityRole="button"
          accessibilityLabel="Trova, scroll to top"
        >
          <Text style={[styles.wordmark, { fontFamily: fonts.wordmark }]}>Trova</Text>
        </TouchableOpacity>
      ) : (
        <Text style={[styles.wordmark, { fontFamily: fonts.wordmark }]} accessibilityRole="header">
          Trova
        </Text>
      )}

      <View style={styles.navRow}>
        <View style={styles.centerNav}>
          <Chip
            label="Movies"
            accessibilityRole="tab"
            selected={mediaFilter === 'movie'}
            active={mediaFilter === 'movie'}
            onPress={toggleMovies}
            accessibilityLabel="Show movies"
          />
          <Chip
            label="Shows"
            accessibilityRole="tab"
            selected={mediaFilter === 'tv'}
            active={mediaFilter === 'tv'}
            onPress={toggleShows}
            accessibilityLabel="Show TV shows"
          />
          <Chip
            label="Franchises"
            trailingIcon="chevron-forward"
            onPress={onOpenCollections}
            accessibilityLabel="Open Franchises"
          />
        </View>

        <TouchableOpacity
          style={styles.filterIconButton}
          activeOpacity={0.75}
          onPress={handleOpenFilters}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={
            filtersActive
              ? `Filters, ${activeFilterCount} active. Open home filters`
              : 'Open home filters'
          }
        >
          <Ionicons
            name="options-outline"
            size={20}
            color={filtersActive ? GOLD_ACCENT : 'rgba(255,255,255,0.82)'}
          />
          {filtersActive ? (
            <LinearGradient
              colors={ACTIVE_BADGE_GRADIENT}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.filterBadge}
              pointerEvents="none"
            >
              <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
            </LinearGradient>
          ) : null}
        </TouchableOpacity>
      </View>

      {showActiveStrip ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.activeStrip}
          contentContainerStyle={styles.activeStripContent}
          accessibilityLabel="Active home filters"
        >
          {checkingLabel ? (
            <View
              style={styles.checkingPill}
              accessibilityRole="progressbar"
              accessibilityLabel={checkingLabel}
            >
              <ActivityIndicator size="small" color={GOLD_ACCENT} style={styles.checkingSpinner} />
              <Text
                style={[styles.checkingPillText, typography.labelSm]}
                numberOfLines={1}
              >
                {checkingLabel}
              </Text>
            </View>
          ) : null}

          {filtersActive
            ? activeFilterPills.map((pill) => (
                <TouchableOpacity
                  key={pill.key}
                  style={styles.activePill}
                  activeOpacity={0.75}
                  onPress={pill.onRemove}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${pill.label} filter`}
                >
                  <Text
                    style={[styles.activePillText, typography.labelSm]}
                    numberOfLines={1}
                  >
                    {pill.label}
                  </Text>
                  <Ionicons name="close" size={12} color="#F2CF83" />
                </TouchableOpacity>
              ))
            : null}

          {filtersActive && onClearAllFilters ? (
            <TouchableOpacity
              style={styles.clearAllPill}
              activeOpacity={0.75}
              onPress={onClearAllFilters}
              accessibilityRole="button"
              accessibilityLabel="Clear all home filters"
            >
              <Text style={[styles.clearAllPillText, typography.labelSm]} numberOfLines={1}>
                Clear all
              </Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    zIndex: 20,
    overflow: 'hidden',
    paddingBottom: scale(10),
  },
  wordmark: {
    color: '#fff',
    fontFamily: Platform.select({ android: 'serif', ios: 'Georgia', default: 'serif' }),
    fontSize: scale(28),
    lineHeight: scale(34),
    fontWeight: '700',
    fontStyle: 'italic',
    letterSpacing: -0.3,
    marginBottom: scale(10),
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8,
  },
  navRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: scale(52),
    minHeight: 36,
  },
  centerNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scale(18),
  },
  // No fill and no border: the row reads as type sitting in the header, not as
  // controls floated on top of it. Active/idle live entirely on text colour and
  // weight, so nothing pops out of the surface. The padding that remains is
  // touch target, not decoration.
  chip: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: scale(4),
    paddingVertical: 5,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipUnderline: {
    alignSelf: 'stretch',
    height: 2,
    marginTop: 4,
    borderRadius: 1,
  },
  chipUnderlineSpacer: {
    height: 2,
    marginTop: 4,
  },
  chipText: {
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  // Weight carries the selected state alongside the gold, so it doesn't rest on
  // colour alone now that the fill is gone.
  chipTextActive: {
    fontWeight: '800',
  },
  filterIconButton: {
    position: 'absolute',
    right: scale(14),
    minWidth: 40,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadge: {
    position: 'absolute',
    top: 1,
    right: 2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: GOLD_ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: {
    color: '#0A0908',
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '800',
  },
  activeStrip: {
    marginTop: scale(6),
    maxHeight: scale(32),
  },
  activeStripContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: scale(8),
    paddingHorizontal: scale(16),
    paddingVertical: scale(2),
  },
  activePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: scale(10),
    paddingVertical: scale(4),
    borderRadius: 999,
    backgroundColor: 'rgba(212, 168, 83, 0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(212, 168, 83, 0.42)',
  },
  activePillText: {
    color: '#F2CF83',
    fontWeight: '700',
    maxWidth: scale(180),
  },
  clearAllPill: {
    paddingHorizontal: scale(10),
    paddingVertical: scale(4),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  clearAllPillText: {
    color: 'rgba(254, 251, 246, 0.88)',
    fontWeight: '700',
  },
  checkingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 6,
    paddingHorizontal: scale(10),
    paddingVertical: scale(4),
    borderRadius: 999,
    backgroundColor: 'rgba(18, 16, 14, 0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(212, 168, 83, 0.32)',
  },
  checkingSpinner: {
    transform: [{ scale: 0.72 }],
  },
  checkingPillText: {
    color: 'rgba(254, 251, 246, 0.85)',
    fontWeight: '600',
    includeFontPadding: false,
  },
});
