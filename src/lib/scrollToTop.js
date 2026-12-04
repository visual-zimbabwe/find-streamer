/**
 * Shared pure logic for scroll-to-top thresholds, ref scrolling, and active-tab
 * re-tap dispatch across browse feeds (Home, Discover, Search, Collections).
 */

export const DEFAULT_SCROLL_TOP_MULTIPLIER = 1.5;
export const DEFAULT_SCROLL_TOP_MIN_OFFSET = 900;
export const SCROLL_TOP_AT_TOP_EPSILON = 24;

/**
 * Computes the vertical offset threshold at which the floating back-to-top
 * button should appear (~1.5 screen heights by default).
 */
export function resolveScrollToTopThreshold({
  viewportHeight,
  multiplier = DEFAULT_SCROLL_TOP_MULTIPLIER,
  fallbackOffset = DEFAULT_SCROLL_TOP_MIN_OFFSET,
} = {}) {
  if (typeof viewportHeight === 'number' && Number.isFinite(viewportHeight) && viewportHeight > 0) {
    return Math.round(viewportHeight * multiplier);
  }
  return fallbackOffset;
}

/**
 * Returns true when the feed is scrolled deep enough to show the floating
 * back-to-top button.
 */
export function shouldShowScrollToTop({
  offsetY,
  viewportHeight,
  multiplier = DEFAULT_SCROLL_TOP_MULTIPLIER,
  fallbackOffset = DEFAULT_SCROLL_TOP_MIN_OFFSET,
} = {}) {
  if (typeof offsetY !== 'number' || !Number.isFinite(offsetY)) {
    return false;
  }
  const threshold = resolveScrollToTopThreshold({
    viewportHeight,
    multiplier,
    fallbackOffset,
  });
  return offsetY >= threshold;
}

/**
 * Returns true when the feed is meaningfully scrolled away from the top.
 * Used to decide whether re-tapping the Search tab scrolls up first vs.
 * immediately focusing the search input.
 */
export function isScrolledFromTop(offsetY, epsilon = SCROLL_TOP_AT_TOP_EPSILON) {
  return typeof offsetY === 'number' && Number.isFinite(offsetY) && offsetY > epsilon;
}

/**
 * Scrolls a React Native FlatList, ScrollView, or SectionList ref back to the
 * top. Returns true if a scroll method was invoked, false otherwise.
 */
export function scrollRefToTop(ref, animated = true) {
  const node = ref?.current;
  if (!node) return false;

  if (typeof node.scrollToOffset === 'function') {
    node.scrollToOffset({ offset: 0, animated });
    return true;
  }

  if (typeof node.scrollTo === 'function') {
    node.scrollTo({ x: 0, y: 0, animated });
    return true;
  }

  const responder = typeof node.getScrollResponder === 'function' ? node.getScrollResponder() : null;
  if (responder && typeof responder.scrollTo === 'function') {
    responder.scrollTo({ x: 0, y: 0, animated });
    return true;
  }

  const innerList = node._wrapperListRef?.getListRef?.();
  if (innerList && typeof innerList.scrollToOffset === 'function') {
    innerList.scrollToOffset({ offset: 0, animated });
    return true;
  }

  return false;
}

/**
 * Creates a lightweight imperative registry so BottomNav active-tab re-taps
 * can scroll a tab's root feed without triggering app-wide context re-renders.
 */
export function createScrollToTopRegistry() {
  const handlers = new Map();

  return {
    register(key, handler) {
      if (!key || !handler) return () => {};
      handlers.set(key, handler);
      return () => {
        if (handlers.get(key) === handler) {
          handlers.delete(key);
        }
      };
    },

    /**
     * Triggers scroll-to-top for `key`.
     * Returns:
     * - `'scrolled'` if the feed was scrolled down and scrollToTop() was called
     * - `'at_top'` if the feed is registered but already at the top
     * - `'unregistered'` if no feed is currently registered for `key`
     */
    trigger(key) {
      const handler = handlers.get(key);
      if (!handler) return 'unregistered';
      const scrolled = typeof handler.isScrolled === 'function' ? Boolean(handler.isScrolled()) : true;
      if (!scrolled) return 'at_top';
      handler.scrollToTop?.();
      return 'scrolled';
    },

    has(key) {
      return handlers.has(key);
    },
  };
}

export const tabScrollToTopRegistry = createScrollToTopRegistry();
