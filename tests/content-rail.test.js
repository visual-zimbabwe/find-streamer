import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SRC_DIR = path.resolve(process.cwd(), 'src');

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_DIR, relPath), 'utf8');
}

function loadExportedFn(src, fnName) {
  const re = new RegExp(`export function ${fnName}\\([\\s\\S]*?\\n\\}`);
  const match = src.match(re);
  assert.ok(match, `${fnName} must be exported`);
  const fnSource = match[0].replace(/^export /, '');
  const sandbox = { FOCAL_STEP: 164, GRID_PAD: 22 };
  vm.runInNewContext(`${fnSource}; this.fn = ${fnName};`, sandbox);
  return sandbox.fn;
}

test('buildRailItemKeys produces stable unique keys for normal, multi-year, and exact-duplicate items', () => {
  const src = readSrc('components/ContentRail.js');
  const buildRailItemKeys = loadExportedFn(src, 'buildRailItemKeys');

  const items = [
    { mediaType: 'movie', tmdbId: 100 },
    { mediaType: 'tv', tmdbId: 1399, awardYear: 2015 },
    { mediaType: 'tv', tmdbId: 1399, awardYear: 2016 },
    { mediaType: 'tv', tmdbId: 1399, awardYear: 2018 },
    { mediaType: 'movie', tmdbId: 1018, awardYear: 2001 },
    { mediaType: 'movie', tmdbId: 1018, awardYear: 2001 },
  ];

  const keys = buildRailItemKeys(items);
  assert.deepEqual(keys, [
    'movie-100',
    'tv-1399-2015',
    'tv-1399-2016',
    'tv-1399-2018',
    'movie-1018-2001',
    'movie-1018-2001#1',
  ]);
  assert.equal(new Set(keys).size, items.length);
});

test('buildRailItemKeys guarantees zero duplicate keys across every movie and TV award ceremony', () => {
  const src = readSrc('components/ContentRail.js');
  const buildRailItemKeys = loadExportedFn(src, 'buildRailItemKeys');

  for (const catalogFile of ['data/awards_catalog.json', 'data/tv_awards_catalog.json']) {
    const catalog = JSON.parse(readSrc(catalogFile));
    for (const ceremony of catalog.ceremonies || []) {
      const winners = ceremony.winners || [];
      const keys = buildRailItemKeys(winners);
      assert.equal(
        new Set(keys).size,
        winners.length,
        `${catalogFile} ceremony "${ceremony.id}" must have unique rail keys`,
      );
    }
  }
});

test('computeRailItemLayout produces uniform step width and exact start-padded offsets', () => {
  const src = readSrc('components/ContentRail.js');
  const computeRailItemLayout = loadExportedFn(src, 'computeRailItemLayout');

  assert.deepEqual({ ...computeRailItemLayout(0, 164, 22) }, { length: 164, offset: 22, index: 0 });
  assert.deepEqual({ ...computeRailItemLayout(1, 164, 22) }, { length: 164, offset: 186, index: 1 });
  assert.deepEqual({ ...computeRailItemLayout(5, 164, 24) }, { length: 164, offset: 844, index: 5 });
});

test('ContentRail avoids Android snapToInterval oscillation and uses healthy virtualization window', () => {
  const src = readSrc('components/ContentRail.js');
  assert.doesNotMatch(src, /\bsnapToInterval=/, 'ContentRail should not use snapToInterval');
  assert.match(src, /windowSize=\{5\}/);
  assert.match(src, /initialNumToRender=\{5\}/);
  assert.match(src, /maxToRenderPerBatch=\{5\}/);
  assert.match(src, /computeRailItemLayout/);
  assert.match(src, /buildRailItemKeys/);
});

test('StackBottomSheet splits actions and state contexts and prevents mount animation contention', () => {
  const src = readSrc('components/StackBottomSheet.js');
  assert.match(src, /const BottomSheetActionsCtx = createContext/);
  assert.match(src, /const BottomSheetStateCtx = createContext/);
  assert.match(src, /export function useBottomSheetState\(/);
  assert.match(src, /get hasOpenSheet\(\)/);
  assert.match(src, /get sheets\(\)/);
  assert.match(src, /const \{ sheets \} = useBottomSheetState\(\)/);
  assert.match(src, /const prevLayoutRef = useRef/);
});

test('useWhereToWatchFilter gates 120ms progress state updates behind opt-in trackProgress', () => {
  const src = readSrc('hooks/useWhereToWatchFilter.js');
  assert.match(src, /trackProgress = false/);
  assert.match(src, /if \(trackProgress && \(nowTs - lastProgressAt > 120/);
});

test('ContentRail renders a visible sort affordance pill next to sortable rail titles', () => {
  const src = readSrc('components/ContentRail.js');
  assert.match(src, /sortMode = null/);
  assert.match(src, /onPress && sortMode/);
  assert.match(src, /name="swap-vertical"/);
  assert.match(src, /sortMode === 'year' \? 'Year' : 'Rating'/);
});

test('CinematicCardDeck formats editorial caption parts and renders pagination pips on the active hero card', () => {
  const src = readSrc('components/CinematicCardDeck.js');
  const formatHeroCaptionParts = loadExportedFn(src, 'formatHeroCaptionParts');

  assert.deepEqual(
    { ...formatHeroCaptionParts({ title: 'Parasite', year: '2019', ratingValue: 8.5 }) },
    { title: 'Parasite', meta: '2019 · ★ 8.5' },
  );
  assert.deepEqual(
    { ...formatHeroCaptionParts({ name: 'Shōgun', firstAirDate: '2024-02-27', rating: '8.7/10' }) },
    { title: 'Shōgun', meta: '2024 · ★ 8.7' },
  );
  assert.deepEqual(
    { ...formatHeroCaptionParts({ title: 'Untitled', year: 'N/A', ratingValue: 0 }) },
    { title: 'Untitled', meta: '' },
  );

  assert.match(src, /styles\.captionOverlay/);
  assert.match(src, /styles\.pipRow/);
  assert.match(src, /styles\.pipActive/);
});
