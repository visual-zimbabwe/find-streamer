import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

/** Scroll thresholds for bottom nav auto-hide (Phase 3). */
export const BOTTOM_NAV_NEAR_TOP = 40;
export const BOTTOM_NAV_NEAR_BOTTOM = 50;
export const BOTTOM_NAV_MIN_DELTA = 8;

const BottomNavVisibilityStateContext = createContext(true);
const BottomNavVisibilitySetterContext = createContext(() => {});

export function BottomNavVisibilityProvider({ children }) {
  const [visible, setVisible] = useState(true);

  return (
    <BottomNavVisibilitySetterContext.Provider value={setVisible}>
      <BottomNavVisibilityStateContext.Provider value={visible}>
        {children}
      </BottomNavVisibilityStateContext.Provider>
    </BottomNavVisibilitySetterContext.Provider>
  );
}

export function useBottomNavVisibilityState() {
  return useContext(BottomNavVisibilityStateContext);
}

export function useBottomNavVisibilitySetter() {
  return useContext(BottomNavVisibilitySetterContext);
}

export function useBottomNavVisibility() {
  const visible = useContext(BottomNavVisibilityStateContext);
  const setVisible = useContext(BottomNavVisibilitySetterContext);
  return useMemo(() => ({ visible, setVisible }), [visible, setVisible]);
}

/**
 * Updates bottom nav visibility from a scroll event.
 * Nav hides after ~40px scroll down; reappears on scroll up or near edges.
 * Returns the new last offset for the caller to store.
 */
export function applyBottomNavScrollVisibility({
  currentOffset,
  lastOffset,
  contentSize,
  layoutMeasurement,
  setVisible,
}) {
  const diff = currentOffset - lastOffset;

  if (contentSize && layoutMeasurement) {
    const contentHeight = contentSize.height;
    const layoutHeight = layoutMeasurement.height;
    const maxOffset = contentHeight - layoutHeight;

    if (currentOffset <= BOTTOM_NAV_NEAR_TOP) {
      setVisible(true);
    } else if (!isNaN(maxOffset) && currentOffset >= maxOffset - BOTTOM_NAV_NEAR_BOTTOM) {
      setVisible(true);
    } else if (currentOffset > BOTTOM_NAV_NEAR_TOP && Math.abs(diff) > BOTTOM_NAV_MIN_DELTA) {
      setVisible(diff < 0);
    }
  } else if (currentOffset <= BOTTOM_NAV_NEAR_TOP) {
    setVisible(true);
  } else if (currentOffset > BOTTOM_NAV_NEAR_TOP && Math.abs(diff) > BOTTOM_NAV_MIN_DELTA) {
    setVisible(diff < 0);
  }

  return currentOffset;
}

/**
 * Custom hook to easily bind scroll handlers to a ScrollView or FlatList.
 * Automatically manages BottomNav visibility based on scroll direction.
 * Subscribes only to the stable setter context so scroll threshold crossings
 * never re-render the scrolling screen.
 */
export function useBottomNavScroll(customOnScroll) {
  const setVisible = useContext(BottomNavVisibilitySetterContext);
  const lastOffset = useRef(0);
  const isScrollingRef = useRef(false);
  const customOnScrollRef = useRef(customOnScroll);
  customOnScrollRef.current = customOnScroll;

  const onScroll = useCallback(
    (event) => {
      const customHandler = customOnScrollRef.current;
      if (!event || !event.nativeEvent) {
        if (customHandler) {
          try {
            customHandler(event);
          } catch (e) {
            // Ignore custom scroll handler errors
          }
        }
        return;
      }

      const contentOffset = event.nativeEvent.contentOffset;
      if (!contentOffset) {
        if (customHandler) {
          try {
            customHandler(event);
          } catch (e) {
            // Ignore
          }
        }
        return;
      }

      const currentOffset = contentOffset.y;
      lastOffset.current = applyBottomNavScrollVisibility({
        currentOffset,
        lastOffset: lastOffset.current,
        contentSize: event.nativeEvent.contentSize,
        layoutMeasurement: event.nativeEvent.layoutMeasurement,
        setVisible,
      });

      if (customHandler) {
        try {
          customHandler(event);
        } catch (e) {
          // Ignore
        }
      }
    },
    [setVisible],
  );

  const onScrollBeginDrag = useCallback(() => {
    isScrollingRef.current = true;
  }, []);

  const onScrollEndDrag = useCallback(() => {
    isScrollingRef.current = false;
  }, []);

  return useMemo(
    () => ({
      onScroll,
      onScrollBeginDrag,
      onScrollEndDrag,
      scrollEventThrottle: 16,
    }),
    [onScroll, onScrollBeginDrag, onScrollEndDrag],
  );
}
