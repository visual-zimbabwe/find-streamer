import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { GENRE_STATE } from '../lib/genreTriState';
import { goldGrayScale } from '../theme/tokens';
import { GOLD_ACCENT } from '../theme/programme';

export const ACTIVE_GOLD_GRADIENT = ['#ECCB7D', '#D4A853', '#B5842D'];
export const ACTIVE_GOLD_INK = '#110E08';
export const EXCLUDED_CHIP_BG = 'rgba(217, 107, 107, 0.18)';
export const EXCLUDED_CHIP_TEXT = '#E8A8A8';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };
const CHIP_HIT_SLOP = { top: 6, bottom: 6, left: 2, right: 2 };

const RIPPLE_INACTIVE = { color: 'rgba(212, 168, 83, 0.20)', borderless: false };
const RIPPLE_INCLUDED = { color: 'rgba(17, 14, 8, 0.18)', borderless: false };
const RIPPLE_EXCLUDED = { color: 'rgba(217, 107, 107, 0.26)', borderless: false };

/**
 * Material 3 Filter Chip for Discover.
 *
 * - Compact 32dp height, 8dp corner radius, snug padding (8dp/12dp).
 * - Tonal surface elevation only — zero borders on inactive chips.
 * - Supports tri-state (`state`: neutral | include | exclude) with tap/hold,
 *   or simple binary (`selected`, `onPress`) for action/sort chips.
 */
export const DiscoverChip = React.memo(function DiscoverChip({
  label,
  state = GENRE_STATE.NEUTRAL,
  selected = false,
  onGesture,
  onPress,
  leadingIcon = null,
  trailingIcon = null,
  uppercase = false,
  accentText = false,
  accessibilityLabel,
  accessibilityHint,
  colors: c,
  typography,
  style,
}) {
  const included = state === GENRE_STATE.INCLUDE || selected;
  const excluded = state === GENRE_STATE.EXCLUDE;

  const isTriState = typeof onGesture === 'function';
  const effectiveLeadingIcon = included
    ? leadingIcon || (isTriState ? 'checkmark' : null)
    : excluded
      ? 'close'
      : leadingIcon;

  const bgColor = excluded
    ? EXCLUDED_CHIP_BG
    : accentText
      ? 'rgba(212, 168, 83, 0.14)'
      : c.surfaceContainerHighest;

  const textColor = included
    ? ACTIVE_GOLD_INK
    : excluded
      ? EXCLUDED_CHIP_TEXT
      : accentText
        ? GOLD_ACCENT
        : goldGrayScale[10];

  const iconColor = included
    ? ACTIVE_GOLD_INK
    : excluded
      ? EXCLUDED_CHIP_TEXT
      : accentText
        ? GOLD_ACCENT
        : c.onSurfaceVariant;

  const ripple = included
    ? RIPPLE_INCLUDED
    : excluded
      ? RIPPLE_EXCLUDED
      : RIPPLE_INACTIVE;

  const innerContent = (
    <View
      style={[
        styles.chipContent,
        effectiveLeadingIcon ? styles.chipContentWithLeading : null,
        trailingIcon ? styles.chipContentWithTrailing : null,
      ]}
    >
      {effectiveLeadingIcon ? (
        <Ionicons
          name={effectiveLeadingIcon}
          size={13}
          color={iconColor}
          style={styles.leadingIcon}
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.chipText,
          typography.labelSm,
          uppercase && styles.chipTextUpper,
          { color: textColor },
          excluded && styles.chipTextExcluded,
        ]}
      >
        {label}
      </Text>
      {trailingIcon ? (
        <Ionicons
          name={trailingIcon}
          size={13}
          color={iconColor}
          style={styles.trailingIcon}
        />
      ) : null}
    </View>
  );

  return (
    <View style={[styles.chipShell, { backgroundColor: included ? 'transparent' : bgColor }, style]}>
      <Pressable
        onPress={() => {
          if (isTriState) {
            onGesture('tap');
          } else {
            onPress?.();
          }
        }}
        onLongPress={isTriState ? () => onGesture('hold') : undefined}
        delayLongPress={220}
        hitSlop={CHIP_HIT_SLOP}
        android_ripple={ripple}
        style={({ pressed }) => [styles.pressable, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={
          accessibilityLabel ||
          `${label}${included ? ', included' : excluded ? ', excluded' : ''}`
        }
        accessibilityHint={
          accessibilityHint || (isTriState ? 'Tap to include, long-press to exclude' : undefined)
        }
        accessibilityState={{ selected: included || excluded }}
        accessibilityActions={
          isTriState
            ? [{ name: 'longpress', label: excluded ? 'Clear' : 'Exclude' }]
            : undefined
        }
        onAccessibilityAction={
          isTriState
            ? (e) => {
                if (e.nativeEvent.actionName === 'longpress') onGesture('hold');
              }
            : undefined
        }
      >
        {included ? (
          <LinearGradient
            colors={ACTIVE_GOLD_GRADIENT}
            start={GRADIENT_START}
            end={GRADIENT_END}
            style={styles.gradientFill}
          >
            {innerContent}
          </LinearGradient>
        ) : (
          innerContent
        )}
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  chipShell: {
    borderRadius: 8,
    overflow: 'hidden',
    minHeight: 32,
  },
  pressable: {
    minHeight: 32,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.84,
  },
  gradientFill: {
    minHeight: 32,
    justifyContent: 'center',
  },
  chipContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 32,
  },
  chipContentWithLeading: {
    paddingLeft: 8,
  },
  chipContentWithTrailing: {
    paddingRight: 8,
  },
  leadingIcon: {
    marginRight: 4,
  },
  trailingIcon: {
    marginLeft: 4,
  },
  chipText: {
    fontWeight: '600',
    includeFontPadding: false,
  },
  chipTextUpper: {
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  chipTextExcluded: {
    textDecorationLine: 'line-through',
  },
});
