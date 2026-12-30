import React, { memo, useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassIconButton } from './GlassIconButton';
import { useBottomSheetState } from './StackBottomSheet';
import { useBottomNavVisibility } from '../context/BottomNavVisibilityContext';
import { scale } from '../utils/responsive';
import { FADE_MS, GOLD_ACCENT, GOLD_RULE, GRID_PAD } from '../theme/programme';

const BOTTOM_NAV_ROW_H = scale(58);
const BUTTON_CLEARANCE_ABOVE_NAV = scale(14);
const BUTTON_CLEARANCE_EDGE = scale(18);

/**
 * Floating bottom-right glass circle that returns the user to the top of a
 * browse feed. Glides smoothly in lockstep with BottomNav auto-hide and hides
 * whenever a bottom sheet is active.
 */
export const ScrollToTopButton = memo(function ScrollToTopButton({
  visible = false,
  onPress,
  bottomNavFixed = false,
  navVisibleBottomOffset = null,
  accessibilityLabel = 'Scroll back to top',
}) {
  const insets = useSafeAreaInsets();
  const { visible: bottomNavVisible } = useBottomNavVisibility();
  const { sheets } = useBottomSheetState();

  const shouldShow = Boolean(visible) && sheets.length === 0;
  const navShown = bottomNavFixed || bottomNavVisible;

  const baseBottom =
    typeof navVisibleBottomOffset === 'number'
      ? navVisibleBottomOffset
      : insets.bottom + BOTTOM_NAV_ROW_H + BUTTON_CLEARANCE_ABOVE_NAV;
  const hiddenBottom = insets.bottom + BUTTON_CLEARANCE_EDGE;
  const shiftDistance = Math.max(0, baseBottom - hiddenBottom);

  const opacity = useRef(new Animated.Value(shouldShow ? 1 : 0)).current;
  const scaleAnim = useRef(new Animated.Value(shouldShow ? 1 : 0.88)).current;
  const navShiftY = useRef(new Animated.Value(navShown ? 0 : shiftDistance)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: shouldShow ? 1 : 0,
        duration: FADE_MS,
        useNativeDriver: true,
      }),
      Animated.timing(scaleAnim, {
        toValue: shouldShow ? 1 : 0.88,
        duration: FADE_MS,
        useNativeDriver: true,
      }),
    ]).start();
  }, [shouldShow, opacity, scaleAnim]);

  useEffect(() => {
    Animated.timing(navShiftY, {
      toValue: navShown ? 0 : shiftDistance,
      duration: FADE_MS,
      useNativeDriver: true,
    }).start();
  }, [navShown, shiftDistance, navShiftY]);

  return (
    <Animated.View
      pointerEvents={shouldShow ? 'box-none' : 'none'}
      style={[
        styles.container,
        {
          bottom: baseBottom,
          opacity,
          transform: [{ translateY: navShiftY }, { scale: scaleAnim }],
        },
      ]}
    >
      <GlassIconButton
        icon="arrow-up"
        size={44}
        iconSize={20}
        variant="glass"
        iconColor={GOLD_ACCENT}
        borderColor={GOLD_RULE}
        haptic="none"
        onPress={onPress}
        accessibilityLabel={accessibilityLabel}
      />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    right: GRID_PAD,
    zIndex: 900,
  },
});
