import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useBottomNavVisibility } from '../context/BottomNavVisibilityContext';
import {
  DEFAULT_SCROLL_TOP_MULTIPLIER,
  isScrolledFromTop,
  scrollRefToTop,
  shouldShowScrollToTop,
  tabScrollToTopRegistry,
} from '../lib/scrollToTop';

/**
 * Shared scroll-to-top state, scroll handler, and active-tab registration.
 *
 * Tracks scroll offset in a ref so scrolling never causes per-frame re-renders;
 * state only flips when crossing the floating-button visibility threshold.
 */
export function useScrollToTop({
  listRef,
  tabKey = null,
  multiplier = DEFAULT_SCROLL_TOP_MULTIPLIER,
} = {}) {
  const { setVisible: setBottomNavVisible } = useBottomNavVisibility();
  const [showScrollToTop, setShowScrollToTop] = useState(false);
  const showRef = useRef(false);
  const offsetYRef = useRef(0);
  const viewportHeightRef = useRef(Dimensions.get('window').height);

  const onScroll = useCallback(
    (event) => {
      const offsetY = event?.nativeEvent?.contentOffset?.y;
      if (typeof offsetY !== 'number' || !Number.isFinite(offsetY)) return;
      offsetYRef.current = offsetY;

      const measuredHeight = event?.nativeEvent?.layoutMeasurement?.height;
      if (typeof measuredHeight === 'number' && measuredHeight > 0) {
        viewportHeightRef.current = measuredHeight;
      }

      const nextShow = shouldShowScrollToTop({
        offsetY,
        viewportHeight: viewportHeightRef.current,
        multiplier,
      });

      if (nextShow !== showRef.current) {
        showRef.current = nextShow;
        setShowScrollToTop(nextShow);
      }
    },
    [multiplier],
  );

  const scrollToTop = useCallback(
    ({ haptic = true } = {}) => {
      const didScroll = scrollRefToTop(listRef, true);
      if (didScroll) {
        setBottomNavVisible(true);
        if (haptic) {
          Haptics.selectionAsync();
        }
      }
      return didScroll;
    },
    [listRef, setBottomNavVisible],
  );

  useEffect(() => {
    if (!tabKey) return undefined;
    return tabScrollToTopRegistry.register(tabKey, {
      isScrolled: () => isScrolledFromTop(offsetYRef.current),
      scrollToTop: () => scrollToTop({ haptic: false }),
    });
  }, [tabKey, scrollToTop]);

  return {
    showScrollToTop,
    onScroll,
    scrollToTop,
  };
}
