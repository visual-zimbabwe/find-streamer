import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { fetchStaticCollectionRows, getStaticCollectionRows } from '../lib/collectionMovieRows';
import { GOLD_ACCENT, GRID_PAD } from '../theme/programme';
import { scale } from '../utils/responsive';
import { AwardsRailsView } from './AwardsRailsView';
import { FranchiseRailsView } from './FranchiseRailsView';

const COLLECTION_MODES = [
  { id: 'franchises', label: 'Franchises' },
  { id: 'awards', label: 'Awards' },
];

export function CollectionsScreen({
  onSelectItem,
  onToggleWatchlist,
  onSaveCollection,
  watchlistIds = [],
  onBack,
}) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { colors, typography, radii } = theme;

  const [activeMode, setActiveMode] = useState('franchises');
  const [allRows, setAllRows] = useState(() => {
    try {
      return getStaticCollectionRows();
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const savedKeys = useMemo(() => new Set(watchlistIds), [watchlistIds]);
  const atmosphereColors = [colors.surfaceContainerHigh, colors.background];
  const childInsets = useMemo(() => ({ ...insets, top: 0 }), [insets]);

  const loadCollectionRows = useCallback(async () => {
    try {
      const staticRows = getStaticCollectionRows();
      if (staticRows && staticRows.length > 0) {
        setAllRows(staticRows);
        return;
      }
      setLoading(true);
      setError(null);
      const rows = await fetchStaticCollectionRows();
      setAllRows(rows);
    } catch (err) {
      console.error('[CollectionsScreen] failed to load rows:', err);
      setError(err);
      setAllRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (allRows.length === 0) {
      loadCollectionRows();
    }
  }, [loadCollectionRows, allRows.length]);

  const handleSelectMode = useCallback((modeId) => {
    setActiveMode((prev) => {
      if (prev === modeId) return prev;
      Haptics.selectionAsync();
      return modeId;
    });
  }, []);

  return (
    <View style={[styles.rootWrap, { backgroundColor: colors.background }]}>
      <LinearGradient colors={atmosphereColors} style={styles.atmosphereTop} pointerEvents="none" />
      <View style={[styles.modeBar, { paddingTop: insets.top + scale(6) }]}>
        {activeMode === 'awards' && onBack ? (
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync();
              onBack();
            }}
            style={styles.modeBackButton}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
          </TouchableOpacity>
        ) : null}

        <View
          style={[
            styles.segmentedControl,
            {
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: radii.full,
              borderColor: colors.outlineVariant + '40',
            },
          ]}
          accessibilityRole="tablist"
        >
          {COLLECTION_MODES.map((mode) => {
            const isSelected = activeMode === mode.id;
            return (
              <TouchableOpacity
                key={mode.id}
                style={[
                  styles.segmentButton,
                  {
                    borderRadius: radii.full,
                    backgroundColor: isSelected ? GOLD_ACCENT + '24' : 'transparent',
                    borderColor: isSelected ? GOLD_ACCENT : 'transparent',
                  },
                ]}
                onPress={() => handleSelectMode(mode.id)}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={mode.label}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    {
                      color: isSelected ? GOLD_ACCENT : colors.onSurfaceVariant,
                      fontWeight: isSelected ? '800' : '600',
                      ...typography.labelSm,
                    },
                  ]}
                >
                  {mode.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <SafeAreaInsetsContext.Provider value={childInsets}>
        <View style={styles.contentWrap}>
          {activeMode === 'awards' ? (
            <AwardsRailsView
              colors={colors}
              typography={typography}
              radii={radii}
              savedKeys={savedKeys}
              onSelectItem={onSelectItem}
              onToggleWatchlist={onToggleWatchlist}
              onSaveCollection={onSaveCollection}
            />
          ) : (
            <FranchiseRailsView
              allRows={allRows}
              loading={loading}
              error={error}
              onRetry={loadCollectionRows}
              savedKeys={savedKeys}
              colors={colors}
              typography={typography}
              radii={radii}
              onSelectItem={onSelectItem}
              onToggleWatchlist={onToggleWatchlist}
              onSaveCollection={onSaveCollection}
              onBack={onBack}
            />
          )}
        </View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  rootWrap: {
    flex: 1,
  },
  atmosphereTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: scale(280),
    zIndex: 0,
  },
  modeBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    paddingBottom: scale(6),
    paddingHorizontal: GRID_PAD,
    position: 'relative',
    zIndex: 20,
  },
  modeBackButton: {
    left: GRID_PAD,
    position: 'absolute',
    bottom: scale(10),
    padding: scale(4),
  },
  segmentedControl: {
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    padding: scale(3),
  },
  segmentButton: {
    borderWidth: 1,
    minWidth: scale(104),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: scale(16),
    paddingVertical: scale(6),
  },
  segmentLabel: {
    fontSize: scale(12),
    letterSpacing: 0.3,
  },
  contentWrap: {
    flex: 1,
  },
});
