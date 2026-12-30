import React, { memo } from 'react';
import {
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { buildScorecardItems } from '../lib/programmeScorecardModel';
import { metacriticBadge, rottenTomatoesFresh } from '../lib/ratingBadges';

const RT_FRESH_COLOR = '#FF5238';
const RT_ROTTEN_COLOR = '#6AC24B';

/**
 * ProgrammeScorecard
 *
 * High-discipline multi-source rating scorecard for Trova's Programme Detail
 * view. Unifies third-party rating services (TMDb, IMDb, Rotten Tomatoes,
 * Metacritic) into a single horizontal strip with subtle vertical dividers,
 * restrained Fresh/Rotten and Metacritic green/yellow/red color cues, and
 * deep linking.
 */
export const ProgrammeScorecard = memo(function ProgrammeScorecard({
  tmdbRating,
  tmdbUrl,
  imdbRating,
  imdbUrl,
  rottenTomatoes,
  rottenTomatoesUrl,
  metascore,
  metacriticUrl,
  title,
  style,
}) {
  const items = buildScorecardItems({
    tmdbRating,
    tmdbUrl,
    imdbRating,
    imdbUrl,
    rottenTomatoes,
    rottenTomatoesUrl,
    metascore,
    metacriticUrl,
    title,
  });

  if (items.length === 0) {
    return null;
  }

  return (
    <View style={[styles.container, style]}>
      {items.map((item, index) => {
        const handlePress = () => {
          if (!item.url) return;
          try {
            Haptics.selectionAsync();
          } catch {
            // Non-critical if unsupported
          }
          Linking.openURL(item.url).catch(() => {});
        };

        const isRt = item.key === 'rt';
        const isMeta = item.key === 'meta';
        const rtAccent = isRt
          ? rottenTomatoesFresh(item.value)
            ? RT_FRESH_COLOR
            : RT_ROTTEN_COLOR
          : null;
        const metaColors = isMeta ? metacriticBadge(item.value) : null;

        return (
          <React.Fragment key={item.key}>
            {index > 0 && <View style={styles.divider} />}
            <TouchableOpacity
              onPress={handlePress}
              disabled={!item.url}
              activeOpacity={0.72}
              style={[styles.item, index === 0 && styles.firstItem]}
              accessibilityRole="button"
              accessibilityLabel={item.a11yLabel}
            >
              {isRt ? (
                <View
                  style={[styles.rtDot, { backgroundColor: rtAccent }]}
                  importantForAccessibility="no"
                />
              ) : null}
              <Text style={styles.label}>{item.label}</Text>
              {isMeta ? (
                <View
                  style={[
                    styles.metaPill,
                    {
                      backgroundColor: `${metaColors.bg}24`,
                      borderColor: `${metaColors.bg}88`,
                    },
                  ]}
                >
                  <Text style={[styles.value, { color: metaColors.bg }]}>{item.value}</Text>
                </View>
              ) : (
                <Text style={[styles.value, isRt && { color: rtAccent }]}>{item.value}</Text>
              )}
            </TouchableOpacity>
          </React.Fragment>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderColor: 'transparent',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  firstItem: {
    paddingLeft: 0,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  label: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  value: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  rtDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  metaPill: {
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
});
