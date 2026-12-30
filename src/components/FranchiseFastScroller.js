import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { GOLD_ACCENT } from '../theme/programme';
import { scale } from '../utils/responsive';

/**
 * Right-edge fast-scroll scrubber & section jump rail for Franchises.
 *
 * Supports two modes seamlessly:
 * 1. Discrete section stops (A–Z, By Type, By Region): displays compact right-edge
 *    jump markers and teleports directly to each section's precomputed offset.
 * 2. Continuous proportional scrub (Popular / Top Rated / Most Movies / Newest):
 *    displays an unobtrusive right-edge thumb track that zips across 2,000+
 *    franchises in a single finger drag with a live floating gold preview pill.
 */
export const FranchiseFastScroller = memo(
  forwardRef(function FranchiseFastScroller(
    {
      mode = 'continuous', // 'stops' | 'continuous'
      stops = [],
      scrollProgress = 0, // 0..1 (optional fallback; prefer imperative ref.setScrollProgress)
      maxScrollOffset = 0,
      totalCount = 0,
      getPreviewForRatio,
      onScrubToOffset,
      topInset = 0,
      bottomInset = 0,
      colors,
      typography,
      radii,
    },
    ref,
  ) {
    const trackRef = useRef(null);
    const trackMetricsRef = useRef({ y: 0, height: 1 });
    const lastStopKeyRef = useRef(null);
    const lastHapticIndexRef = useRef(-1);
    const draggingRef = useRef(false);
    const progressAnim = useRef(new Animated.Value(Math.max(0, Math.min(1, scrollProgress)))).current;

    const [dragging, setDragging] = useState(false);
    const [dragRatio, setDragRatio] = useState(0);
    const [hudLabel, setHudLabel] = useState('');
    const [hudSublabel, setHudSublabel] = useState('');

    useEffect(() => {
      if (!draggingRef.current) {
        progressAnim.setValue(Math.max(0, Math.min(1, scrollProgress)));
      }
    }, [scrollProgress, progressAnim]);

    useImperativeHandle(
      ref,
      () => ({
        setScrollProgress(ratio) {
          if (draggingRef.current) return;
          const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
          progressAnim.setValue(clamped);
        },
      }),
      [progressAnim],
    );

    const thumbTop = useMemo(
      () =>
        progressAnim.interpolate({
          inputRange: [0, 1],
          outputRange: ['0%', '90%'],
          extrapolate: 'clamp',
        }),
      [progressAnim],
    );

  const visibleStops = useMemo(() => {
    if (mode !== 'stops' || !Array.isArray(stops) || stops.length === 0) return [];
    return stops;
  }, [mode, stops]);

  const measureTrack = useCallback(() => {
    trackRef.current?.measureInWindow?.((_x, y, _w, h) => {
      if (h > 0) {
        trackMetricsRef.current = { y, height: h };
      }
    });
  }, []);

  const handleTouchAtPageY = useCallback(
    (pageY) => {
      const { y, height } = trackMetricsRef.current;
      if (height <= 0) return;
      const ratio = Math.max(0, Math.min(1, (pageY - y) / height));
      progressAnim.setValue(ratio);
      setDragRatio(ratio);

      if (mode === 'stops' && visibleStops.length > 0) {
        const idx = Math.min(
          visibleStops.length - 1,
          Math.max(0, Math.floor(ratio * visibleStops.length)),
        );
        const stop = visibleStops[idx];
        if (stop && stop.key !== lastStopKeyRef.current) {
          lastStopKeyRef.current = stop.key;
          Haptics.selectionAsync();
          setHudLabel(stop.label);
          setHudSublabel(stop.detail || '');
          onScrubToOffset?.(stop.offset);
        }
        return;
      }

      if (maxScrollOffset > 0) {
        const targetOffset = Math.round(ratio * maxScrollOffset);
        onScrubToOffset?.(targetOffset);

        const bucket = Math.floor(ratio * 24);
        if (bucket !== lastHapticIndexRef.current) {
          lastHapticIndexRef.current = bucket;
          Haptics.selectionAsync();
        }

        const preview = getPreviewForRatio?.(ratio);
        if (preview) {
          setHudLabel(preview.title || '');
          setHudSublabel(preview.subtitle || '');
        }
      }
    },
    [mode, visibleStops, maxScrollOffset, onScrubToOffset, getPreviewForRatio, progressAnim],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          lastStopKeyRef.current = null;
          lastHapticIndexRef.current = -1;
          draggingRef.current = true;
          setDragging(true);
          const pageY = evt.nativeEvent.pageY;
          trackRef.current?.measureInWindow?.((_x, y, _w, h) => {
            if (h > 0) {
              trackMetricsRef.current = { y, height: h };
            }
            handleTouchAtPageY(pageY);
          });
        },
        onPanResponderMove: (evt) => {
          handleTouchAtPageY(evt.nativeEvent.pageY);
        },
        onPanResponderRelease: () => {
          draggingRef.current = false;
          setDragging(false);
          lastStopKeyRef.current = null;
        },
        onPanResponderTerminate: () => {
          draggingRef.current = false;
          setDragging(false);
          lastStopKeyRef.current = null;
        },
      }),
    [handleTouchAtPageY],
  );

  // Hide scrubber if there are too few items to benefit from fast-scrolling
  if (totalCount < 8 && visibleStops.length < 3) return null;

  return (
    <View
      style={[
        styles.container,
        {
          top: topInset + scale(12),
          bottom: bottomInset + scale(84),
        },
      ]}
      pointerEvents="box-none"
    >
      {/* Floating HUD preview bubble while scrubbing */}
      {dragging && Boolean(hudLabel) && (
        <View
          style={[
            styles.hudBubble,
            {
              backgroundColor: colors.surfaceContainerHigh || '#1B1B20',
              borderColor: GOLD_ACCENT + '66',
              borderRadius: radii.lg,
              top: `${Math.max(4, Math.min(82, dragRatio * 100))}%`,
            },
          ]}
          pointerEvents="none"
        >
          <Text
            style={[styles.hudTitle, { color: GOLD_ACCENT, ...typography.labelMd }]}
            numberOfLines={1}
          >
            {hudLabel}
          </Text>
          {Boolean(hudSublabel) && (
            <Text
              style={[styles.hudSubtitle, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
              numberOfLines={1}
            >
              {hudSublabel}
            </Text>
          )}
        </View>
      )}

      {/* Right-edge interactive touch rail */}
      <View
        ref={trackRef}
        onLayout={measureTrack}
        style={styles.touchTrack}
        accessibilityRole="adjustable"
        accessibilityLabel="Fast scroll franchises"
        {...panResponder.panHandlers}
      >
        {mode === 'stops' && visibleStops.length > 0 ? (
          <View
            style={[
              styles.stopsRail,
              dragging && { backgroundColor: 'rgba(20, 20, 24, 0.72)' },
            ]}
          >
            {visibleStops.map((stop) => {
              const isShort = stop.shortLabel.length <= 2;
              return (
                <Text
                  key={stop.key}
                  style={[
                    styles.stopText,
                    isShort ? styles.stopTextLetter : styles.stopTextCompact,
                    { color: dragging ? GOLD_ACCENT : 'rgba(255,255,255,0.52)' },
                  ]}
                  numberOfLines={1}
                >
                  {stop.shortLabel}
                </Text>
              );
            })}
          </View>
        ) : (
          <View style={styles.continuousRail}>
            <View
              style={[
                styles.trackLine,
                { backgroundColor: dragging ? GOLD_ACCENT + '38' : 'rgba(255,255,255,0.12)' },
              ]}
            />
            <Animated.View
              style={[
                styles.thumb,
                dragging && styles.thumbActive,
                {
                  top: thumbTop,
                  backgroundColor: dragging ? GOLD_ACCENT : 'rgba(212, 168, 83, 0.65)',
                },
              ]}
            />
          </View>
        )}
      </View>
    </View>
  );
  }),
);

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    right: 0,
    zIndex: 35,
    elevation: 35,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  touchTrack: {
    width: scale(28),
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: scale(6),
  },
  stopsRail: {
    width: scale(22),
    maxHeight: '100%',
    borderRadius: 999,
    paddingVertical: scale(6),
    alignItems: 'center',
    justifyContent: 'space-evenly',
    flex: 1,
  },
  stopText: {
    fontWeight: '800',
    textAlign: 'center',
  },
  stopTextLetter: {
    fontSize: scale(9),
    lineHeight: scale(11),
  },
  stopTextCompact: {
    fontSize: scale(7.5),
    lineHeight: scale(10),
    letterSpacing: -0.2,
  },
  continuousRail: {
    width: scale(14),
    height: '86%',
    alignItems: 'center',
    position: 'relative',
  },
  trackLine: {
    width: 2.5,
    height: '100%',
    borderRadius: 2,
  },
  thumb: {
    position: 'absolute',
    width: 5,
    height: scale(34),
    borderRadius: 4,
  },
  thumbActive: {
    width: 7,
    height: scale(44),
  },
  hudBubble: {
    position: 'absolute',
    right: scale(36),
    maxWidth: scale(210),
    paddingHorizontal: scale(14),
    paddingVertical: scale(8),
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 10,
  },
  hudTitle: {
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  hudSubtitle: {
    marginTop: 1,
    fontSize: scale(10.5),
    fontWeight: '600',
  },
});
