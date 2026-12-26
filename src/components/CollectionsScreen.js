import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../theme/ThemeProvider';
import { fetchStaticCollectionRows, getStaticCollectionRows } from '../lib/collectionMovieRows';
import { scale } from '../utils/responsive';
import { FranchiseRailsView } from './FranchiseRailsView';

export function CollectionsScreen({
  onSelectItem,
  onToggleWatchlist,
  onSaveCollection,
  watchlistIds = [],
  onBack,
}) {
  const { theme } = useTheme();
  const { colors, typography, radii } = theme;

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

  return (
    <View style={[styles.rootWrap, { backgroundColor: colors.background }]}>
      <LinearGradient colors={atmosphereColors} style={styles.atmosphereTop} pointerEvents="none" />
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
});
