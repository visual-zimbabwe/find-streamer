import React, { memo } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeProvider';
import { scale } from '../utils/responsive';
import { fonts, goldScale } from '../theme/tokens';

const TAB_UNDERLINE_GRADIENT = [
  'rgba(212, 168, 83, 0.20)',
  '#F2CF83',
  '#D4A853',
  'rgba(212, 168, 83, 0.20)',
];

const NAV_SETS = {
  home: [
    { key: 'movie', label: 'Movies' },
    { key: 'tv', label: 'Shows' },
    { key: 'collections', label: 'Collections' },
  ],
  collectionsRoot: [
    { key: 'collections', label: 'Universes' },
    { key: 'imdb_top100', label: 'Top 100 IMDb' },
  ],
  imdbTop100: [
    { key: 'collections', label: 'Universes' },
    { key: 'movie', label: 'Movies' },
    { key: 'tv', label: 'Shows' },
  ],
};

function OverlayNav({ selectedKey, onSelect, navSet }) {
  const insets = useSafeAreaInsets();
  const items = NAV_SETS[navSet] || NAV_SETS.home;

  return (
    <View style={[styles.homeTopNav, { top: insets.top + 8 }]} pointerEvents="box-none">
      <Text style={styles.homeWordmark} accessibilityRole="header">
        Trova
      </Text>
      <View style={styles.glassBar}>
        {items.map((item) => {
          const selected = selectedKey === item.key;
          return (
            <TouchableOpacity
              key={item.key}
              style={styles.typePill}
              onPress={() => {
                Haptics.selectionAsync();
                onSelect?.(item.key, selected);
              }}
              activeOpacity={0.78}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`Show ${item.label}`}
            >
              <Text style={[styles.typePillText, selected && styles.typePillTextSelected]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const ProgrammeNav = memo(function ProgrammeNav({
  selectedKey,
  onSelect,
  navSet,
  headerScrolled = false,
  onWordmarkPress,
}) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const items = NAV_SETS[navSet] || NAV_SETS.home;
  const onLightBackdrop = !headerScrolled;

  return (
    <View
      style={[styles.programmeHeader, { paddingTop: insets.top + scale(10) }]}
      pointerEvents="box-none"
    >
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
        <View style={[StyleSheet.absoluteFillObject, styles.programmeHeaderScrim]} />
      )}
      <View style={styles.programmeHeaderInner}>
        {onWordmarkPress ? (
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={onWordmarkPress}
            hitSlop={{ top: 6, bottom: 4, left: 24, right: 24 }}
            accessibilityRole="button"
            accessibilityLabel="Trova, scroll to top"
          >
            <Text
              style={[
                styles.programmeWordmark,
                onLightBackdrop ? styles.programmeWordmarkLight : { color: colors.onSurface },
              ]}
            >
              Trova
            </Text>
          </TouchableOpacity>
        ) : (
          <Text
            style={[
              styles.programmeWordmark,
              onLightBackdrop ? styles.programmeWordmarkLight : { color: colors.onSurface },
            ]}
            accessibilityRole="header"
          >
            Trova
          </Text>
        )}
        <View style={styles.programmeTabRow}>
          {items.map((item) => {
            const selected = selectedKey === item.key;
            return (
              <TouchableOpacity
                key={item.key}
                style={styles.programmeTabHit}
                onPress={() => {
                  Haptics.selectionAsync();
                  onSelect?.(item.key, selected);
                }}
                activeOpacity={0.78}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={`Show ${item.label}`}
              >
                <Text
                  style={[
                    styles.programmeTabText,
                    typography.labelSm,
                    onLightBackdrop
                      ? styles.programmeTabTextLight
                      : { color: colors.onSurfaceVariant },
                    selected &&
                      (onLightBackdrop
                        ? styles.programmeTabTextSelectedLight
                        : { color: colors.onSurface, fontWeight: '800' }),
                  ]}
                >
                  {item.label}
                </Text>
                {selected ? (
                  <LinearGradient
                    colors={TAB_UNDERLINE_GRADIENT}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={styles.programmeTabUnderline}
                  />
                ) : (
                  <View style={styles.programmeTabUnderlineSpacer} />
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </View>
  );
});

export function HomeTopNav({
  selectedKey = null,
  onSelect,
  navSet = 'home',
  variant = 'programme',
  headerScrolled = false,
  onWordmarkPress,
}) {
  if (variant === 'programme') {
    return (
      <ProgrammeNav
        selectedKey={selectedKey}
        onSelect={onSelect}
        navSet={navSet}
        headerScrolled={headerScrolled}
        onWordmarkPress={onWordmarkPress}
      />
    );
  }
  return <OverlayNav selectedKey={selectedKey} onSelect={onSelect} navSet={navSet} />;
}

const styles = StyleSheet.create({
  homeTopNav: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 10,
    paddingHorizontal: 20,
  },
  homeWordmark: {
    color: goldScale[1],
    fontFamily: fonts.wordmark,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    fontStyle: 'italic',
    letterSpacing: 0,
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8,
    marginBottom: 10,
  },
  glassBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 22,
    paddingVertical: 2,
  },
  typePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 60,
    paddingHorizontal: 0,
    paddingVertical: 4,
    backgroundColor: 'transparent',
  },
  typePillText: {
    color: 'rgba(254, 251, 246, 0.76)',
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  typePillTextSelected: {
    color: goldScale[1],
    fontWeight: '900',
  },

  programmeHeader: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    zIndex: 20,
    overflow: 'hidden',
  },
  programmeHeaderScrim: {
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  programmeHeaderInner: {
    alignItems: 'center',
    paddingHorizontal: scale(22),
    paddingBottom: scale(12),
  },
  programmeWordmark: {
    fontFamily: fonts.wordmark,
    fontSize: scale(28),
    lineHeight: scale(34),
    fontWeight: '700',
    fontStyle: 'italic',
    letterSpacing: -0.3,
    marginBottom: scale(10),
    textAlign: 'center',
  },
  programmeWordmarkLight: {
    color: goldScale[1],
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8,
  },
  programmeTabRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: scale(20),
  },
  programmeTabHit: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 2,
  },
  programmeTabText: {
    fontWeight: '600',
    letterSpacing: 0.6,
    paddingEnd: 2,
    textTransform: 'uppercase',
    fontSize: scale(11),
  },
  programmeTabTextLight: {
    color: 'rgba(254, 251, 246, 0.80)',
  },
  programmeTabTextSelectedLight: {
    color: goldScale[1],
    fontWeight: '800',
  },
  programmeTabUnderline: {
    alignSelf: 'stretch',
    height: 2,
    marginTop: 6,
    borderRadius: 1,
  },
  programmeTabUnderlineSpacer: {
    height: 2,
    marginTop: 6,
  },
});
