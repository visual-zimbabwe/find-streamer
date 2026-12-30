import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const COMPONENTS_DIR = path.resolve(process.cwd(), 'src/components');

function readComponent(name) {
  return fs.readFileSync(path.join(COMPONENTS_DIR, name), 'utf8');
}

function loadComputeEffectiveKeyboardInset() {
  const src = readComponent('StackBottomSheet.js');
  const match = src.match(
    /export function computeEffectiveKeyboardInset\([\s\S]*?\n\}/,
  );
  assert.ok(match, 'computeEffectiveKeyboardInset must be exported from StackBottomSheet.js');
  const fnSource = match[0].replace(/^export /, '');
  const sandbox = {};
  vm.runInNewContext(`${fnSource}; this.fn = computeEffectiveKeyboardInset;`, sandbox);
  return sandbox.fn;
}

test('computeEffectiveKeyboardInset avoids double-padding under Android adjustResize', () => {
  const computeEffectiveKeyboardInset = loadComputeEffectiveKeyboardInset();

  // Keyboard closed -> 0
  assert.equal(computeEffectiveKeyboardInset(900, 900, 0), 0);
  assert.equal(computeEffectiveKeyboardInset(900, 900, -10), 0);

  // Android adjustResize: window already shrank by full keyboard height (320dp)
  assert.equal(computeEffectiveKeyboardInset(900, 580, 320), 0);

  // Edge-to-edge / iOS: window did NOT shrink when keyboard opened
  assert.equal(computeEffectiveKeyboardInset(900, 900, 340), 340);

  // Partial shrink (e.g., navigation bar inset difference)
  assert.equal(computeEffectiveKeyboardInset(900, 620, 320), 40);

  // Fallback when base height is unavailable
  assert.equal(computeEffectiveKeyboardInset(0, 0, 300), 300);
});

test('StackBottomSheet wires shared gradients, SheetSearchInput, and keyboard inset helper', () => {
  const src = readComponent('StackBottomSheet.js');
  assert.match(src, /from '\.\.\/theme\/gradients'/);
  assert.match(src, /export const SHEET_GRADIENTS =/);
  assert.match(src, /export const SheetSelectionSurface = memo/);
  assert.match(src, /zIndex:\s*-1/);
  assert.match(src, /export const SheetSearchInput = memo/);
  assert.match(src, /textAlignVertical="center"/);
  assert.match(src, /includeFontPadding:\s*false/);
  assert.match(src, /cursorColor=\{GOLD_ACCENT\}/);
  assert.match(src, /selectionColor=\{GOLD_ACCENT\}/);
});

test('All search/input bottom sheets use SheetSearchInput or Android-safe TextInput props', () => {
  const sheetsWithSearch = [
    'HomeFilterSheets.js',
    'DiscoverStreamingSheet.js',
    'CollectionFindSheet.js',
    'FranchiseFilterSheet.js',
    'WatchlistCollectionsSheet.js',
    'WhereToWatchSheets.js',
    'ShareOptionsSheet.js',
  ];

  for (const file of sheetsWithSearch) {
    const src = readComponent(file);
    assert.match(
      src,
      /<SheetSearchInput\b/,
      `${file} should render SheetSearchInput for crisp typing visibility`,
    );
  }

  // Sheets with custom numeric TextInputs must set Android-safe vertical alignment & cursor
  for (const file of ['CollectionFindSheet.js', 'FranchiseNavigatorSheet.js']) {
    const src = readComponent(file);
    assert.match(src, /textAlignVertical="center"/, `${file} TextInput needs textAlignVertical`);
    assert.match(src, /includeFontPadding:\s*false/, `${file} TextInput needs includeFontPadding: false`);
    assert.match(src, /cursorColor=\{GOLD_ACCENT\}/, `${file} TextInput needs cursorColor`);
    assert.match(src, /computeEffectiveKeyboardInset/, `${file} needs keyboard inset avoidance`);
  }
});

test('All selection sheets use SheetSelectionSurface gradients for active states', () => {
  const selectionSheets = [
    'HomeFilterSheets.js',
    'DiscoverStreamingSheet.js',
    'CollectionFindSheet.js',
    'WatchlistCollectionsSheet.js',
    'WhereToWatchSheets.js',
    'FranchiseNavigatorSheet.js',
    'FranchiseFilterSheet.js',
    'ShareOptionsSheet.js',
  ];

  for (const file of selectionSheets) {
    const src = readComponent(file);
    assert.match(
      src,
      /<SheetSelectionSurface\b/,
      `${file} should render SheetSelectionSurface for active selection gradients`,
    );
  }
});

test('Detail media sheets apply ExpoImage downscaling and recyclingKey', () => {
  for (const file of ['BasedOnSheet.js', 'SeasonDetailSheet.js']) {
    const src = readComponent(file);
    assert.match(src, /allowDownscaling/, `${file} ExpoImage should enable allowDownscaling`);
    assert.match(src, /recyclingKey=/, `${file} ExpoImage should set recyclingKey`);
  }
});

test('StackBottomSheet respects showCloseButton: false even when centerTitle is true', () => {
  const src = readComponent('StackBottomSheet.js');
  assert.match(
    src,
    /sheet\.options\.showCloseButton === undefined \? true : Boolean\(sheet\.options\.showCloseButton\)/,
    'showCloseButton must only default to true when undefined and must not be forced on by centerTitle',
  );
  assert.doesNotMatch(
    src,
    /Boolean\(sheet\.options\.showCloseButton \|\| centerTitle\)/,
    'centerTitle must not override explicit showCloseButton: false',
  );
});
