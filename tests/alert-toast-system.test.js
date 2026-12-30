import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  trovaAlert,
  registerAlertDispatcher,
} from '../src/context/AlertContext.js';
import {
  trovaToast,
  registerToastDispatcher,
} from '../src/context/ToastContext.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const readSource = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('trovaAlert dispatches to registered dispatcher with normalized payload', () => {
  let captured = null;
  const unregister = registerAlertDispatcher((payload) => {
    captured = payload;
  });

  trovaAlert('Test Title', 'Test Message', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Confirm', style: 'default' },
  ]);

  assert.ok(captured, 'Alert should be captured by registered dispatcher');
  assert.equal(captured.title, 'Test Title');
  assert.equal(captured.message, 'Test Message');
  assert.equal(captured.buttons.length, 2);
  assert.equal(captured.buttons[0].text, 'Cancel');

  unregister();
});

test('trovaToast dispatches success, error, warning, and info correctly', () => {
  const events = [];
  const unregister = registerToastDispatcher((toast) => {
    events.push(toast);
  });

  trovaToast.success('Saved to Watchlist', { title: 'LIBRARY', haptic: false });
  trovaToast.error('Network Error');
  trovaToast.warning('Low Seeders');
  trovaToast.info('Playback Started');

  assert.equal(events.length, 4);

  assert.equal(events[0].type, 'success');
  assert.equal(events[0].message, 'Saved to Watchlist');
  assert.equal(events[0].title, 'LIBRARY');
  assert.equal(events[0].icon, 'checkmark-circle-outline');
  assert.equal(events[0].haptic, false);

  assert.equal(events[1].type, 'error');
  assert.equal(events[1].message, 'Network Error');
  assert.equal(events[1].icon, 'alert-circle-outline');

  assert.equal(events[2].type, 'warning');
  assert.equal(events[2].message, 'Low Seeders');

  assert.equal(events[3].type, 'info');
  assert.equal(events[3].message, 'Playback Started');

  unregister();
});

test('trovaToast dismiss sends null toast data', () => {
  let captured = 'init';
  const unregister = registerToastDispatcher((toast) => {
    captured = toast;
  });

  trovaToast.dismiss();
  assert.equal(captured, null);

  unregister();
});

test('typography tokens define titleMedium and labelMd', () => {
  const src = readSource('src/theme/tokens.js');
  assert.match(
    src,
    /titleMedium:\s*\{[\s\S]*?fontFamily:\s*fonts\.heading[\s\S]*?\}/,
    'typography.titleMedium should be defined with fonts.heading',
  );
  assert.match(
    src,
    /labelMd:\s*\{[\s\S]*?fontSize:\s*scaleFont\(14\)[\s\S]*?fontFamily:\s*fonts\.label[\s\S]*?\}/,
    'typography.labelMd should be defined with ~14px scaleFont and fonts.label',
  );
});

test('TrovaToast runs entrance animation for silent toasts (haptic false or none)', () => {
  const src = readSource('src/components/TrovaToast.js');
  assert.doesNotMatch(
    src,
    /if\s*\(\s*toastVisible\s*&&\s*activeToast\?\.haptic/,
    'toastVisible entrance branch must not be gated by haptic setting',
  );
  assert.match(
    src,
    /if\s*\(\s*toastVisible\s*\)\s*\{\s*if\s*\(\s*activeToast\?\.haptic\s*!==\s*false\s*&&\s*activeToast\?\.haptic\s*!==\s*'none'\s*\)/,
    'only the haptics trigger should be gated by activeToast.haptic inside if (toastVisible)',
  );
});

test('TrovaAlert applies zIndex inside style rather than as a JSX prop', () => {
  const src = readSource('src/components/TrovaAlert.js');
  assert.doesNotMatch(src, /<View[^>]*\bzIndex=\{9998\}/, 'zIndex must not be a JSX prop on View');
  assert.match(src, /zIndex:\s*9998/, 'zIndex: 9998 should be set in the View style');
});

test('SkeletonBlock animates opacity (not backgroundColor) when useNativeDriver is true', () => {
  const src = readSource('src/components/SkeletonLoaders.js');
  assert.match(src, /useNativeDriver:\s*true/);
  assert.doesNotMatch(
    src,
    /const\s+backgroundColor\s*=\s*shimmerAnim\.interpolate/,
    'backgroundColor must not be interpolated on a native-driver Animated.Value',
  );
  assert.match(
    src,
    /const\s+opacity\s*=\s*shimmerAnim\.interpolate/,
    'SkeletonBlock should animate opacity on the native driver',
  );
});

test('EmptyState respects useReduceMotion before starting infinite animations', () => {
  const src = readSource('src/components/EmptyState.js');
  assert.match(src, /import\s*\{\s*useReduceMotion\s*\}\s*from\s*'\.\.\/hooks\/useReduceMotion'/);
  assert.match(src, /const\s+reduceMotion\s*=\s*useReduceMotion\(\)/);
  assert.match(src, /if\s*\(\s*reduceMotion\s*\)/);
});
