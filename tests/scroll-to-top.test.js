import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCROLL_TOP_MIN_OFFSET,
  DEFAULT_SCROLL_TOP_MULTIPLIER,
  SCROLL_TOP_AT_TOP_EPSILON,
  createScrollToTopRegistry,
  isScrolledFromTop,
  resolveScrollToTopThreshold,
  scrollRefToTop,
  shouldShowScrollToTop,
} from '../src/lib/scrollToTop.js';

test('resolveScrollToTopThreshold scales by 1.5x viewport height and falls back safely', () => {
  assert.equal(resolveScrollToTopThreshold({ viewportHeight: 800 }), Math.round(800 * DEFAULT_SCROLL_TOP_MULTIPLIER));
  assert.equal(resolveScrollToTopThreshold({ viewportHeight: 900, multiplier: 2 }), 1800);
  assert.equal(resolveScrollToTopThreshold({ viewportHeight: 0 }), DEFAULT_SCROLL_TOP_MIN_OFFSET);
  assert.equal(resolveScrollToTopThreshold({ viewportHeight: NaN }), DEFAULT_SCROLL_TOP_MIN_OFFSET);
  assert.equal(resolveScrollToTopThreshold(), DEFAULT_SCROLL_TOP_MIN_OFFSET);
});

test('shouldShowScrollToTop flips true at ~1.5x viewport height and handles invalid offsets', () => {
  assert.equal(shouldShowScrollToTop({ offsetY: 0, viewportHeight: 800 }), false);
  assert.equal(shouldShowScrollToTop({ offsetY: 1199, viewportHeight: 800 }), false);
  assert.equal(shouldShowScrollToTop({ offsetY: 1200, viewportHeight: 800 }), true);
  assert.equal(shouldShowScrollToTop({ offsetY: 2400, viewportHeight: 800 }), true);
  assert.equal(shouldShowScrollToTop({ offsetY: null, viewportHeight: 800 }), false);
  assert.equal(shouldShowScrollToTop({ offsetY: NaN, viewportHeight: 800 }), false);
});

test('isScrolledFromTop distinguishes near-top from scrolled feeds', () => {
  assert.equal(isScrolledFromTop(0), false);
  assert.equal(isScrolledFromTop(SCROLL_TOP_AT_TOP_EPSILON), false);
  assert.equal(isScrolledFromTop(SCROLL_TOP_AT_TOP_EPSILON + 1), true);
  assert.equal(isScrolledFromTop(undefined), false);
});

test('scrollRefToTop supports FlatList, ScrollView, SectionList, and empty refs', () => {
  assert.equal(scrollRefToTop(null), false);
  assert.equal(scrollRefToTop({ current: null }), false);

  let flatListArgs = null;
  const flatListRef = {
    current: {
      scrollToOffset(args) {
        flatListArgs = args;
      },
    },
  };
  assert.equal(scrollRefToTop(flatListRef, true), true);
  assert.deepEqual(flatListArgs, { offset: 0, animated: true });

  let scrollViewArgs = null;
  const scrollViewRef = {
    current: {
      scrollTo(args) {
        scrollViewArgs = args;
      },
    },
  };
  assert.equal(scrollRefToTop(scrollViewRef, false), true);
  assert.deepEqual(scrollViewArgs, { x: 0, y: 0, animated: false });

  let responderArgs = null;
  const sectionListRef = {
    current: {
      getScrollResponder() {
        return {
          scrollTo(args) {
            responderArgs = args;
          },
        };
      },
    },
  };
  assert.equal(scrollRefToTop(sectionListRef, true), true);
  assert.deepEqual(responderArgs, { x: 0, y: 0, animated: true });
});

test('createScrollToTopRegistry handles scrolled, at_top, unregistered, and safe unregister', () => {
  const registry = createScrollToTopRegistry();
  assert.equal(registry.trigger('home'), 'unregistered');

  let scrolled = false;
  let calls = 0;
  const handlerA = {
    isScrolled: () => scrolled,
    scrollToTop: () => {
      calls += 1;
    },
  };

  const unregisterA = registry.register('search', handlerA);
  assert.equal(registry.has('search'), true);
  assert.equal(registry.trigger('search'), 'at_top');
  assert.equal(calls, 0);

  scrolled = true;
  assert.equal(registry.trigger('search'), 'scrolled');
  assert.equal(calls, 1);

  // Registering a newer handler before the old one unmounts must not be clobbered.
  let callsB = 0;
  const handlerB = {
    isScrolled: () => true,
    scrollToTop: () => {
      callsB += 1;
    },
  };
  const unregisterB = registry.register('search', handlerB);
  unregisterA();
  assert.equal(registry.trigger('search'), 'scrolled');
  assert.equal(callsB, 1);

  unregisterB();
  assert.equal(registry.trigger('search'), 'unregistered');
});
