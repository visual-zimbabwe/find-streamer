import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXCLUDE_GRADIENT,
  SELECTION_GRADIENT,
  SELECTION_SUBTLE_GRADIENT,
  buildCinemaScrim,
  buildSelectionGradient,
  contrastRatioHex,
  hexToRgb,
  hexWithAlpha,
} from '../src/theme/gradients.js';

test('SELECTION_GRADIENT guarantees WCAG AAA contrast for its ink color', () => {
  assert.equal(SELECTION_GRADIENT.colors.length, 3);
  const ratio = contrastRatioHex(SELECTION_GRADIENT.colors[1], SELECTION_GRADIENT.textColor);
  assert.ok(ratio >= 7, `expected AAA contrast (>=7:1), got ${ratio.toFixed(2)}`);
});

test('SELECTION_SUBTLE_GRADIENT and EXCLUDE_GRADIENT expose 3-stop definitions', () => {
  assert.equal(SELECTION_SUBTLE_GRADIENT.colors.length, 3);
  assert.equal(SELECTION_SUBTLE_GRADIENT.locations.length, 3);
  assert.equal(EXCLUDE_GRADIENT.colors.length, 3);
  assert.equal(EXCLUDE_GRADIENT.locations.length, 3);
});

test('buildSelectionGradient preserves hue and guarantees legible ink on light and dark accents', () => {
  const gold = buildSelectionGradient('#D4A853', { variant: 'solid' });
  assert.equal(gold.colors.length, 3);
  assert.ok(contrastRatioHex(gold.colors[1], gold.textColor) >= 4.5);

  const deepBlue = buildSelectionGradient('#1E3A8A', { variant: 'solid' });
  assert.equal(deepBlue.colors.length, 3);
  assert.ok(contrastRatioHex(deepBlue.colors[1], deepBlue.textColor) >= 4.5);

  const subtle = buildSelectionGradient('#22C55E', { variant: 'subtle' });
  assert.equal(subtle.colors.length, 3);
  assert.equal(subtle.textColor, '#FEFBF6');
  assert.ok(subtle.colors[0].startsWith('rgba('));

  // Invalid hex falls back cleanly to signature gold preset
  assert.deepEqual(buildSelectionGradient('not-a-hex', { variant: 'solid' }), SELECTION_GRADIENT);
});

test('buildCinemaScrim produces smooth multi-stop gradients with zero harsh knees', () => {
  const bottomHero = buildCinemaScrim('#040301', { direction: 'bottom', strength: 'hero' });
  assert.equal(bottomHero.colors.length, 5);
  assert.equal(bottomHero.colors[0], 'transparent');
  assert.equal(bottomHero.colors[4], '#040301');
  assert.deepEqual(bottomHero.locations, [0, 0.22, 0.5, 0.78, 1]);

  const topHero = buildCinemaScrim('#040301', { direction: 'top', strength: 'hero' });
  assert.equal(topHero.colors.length, 4);
  assert.equal(topHero.colors[3], 'transparent');

  const card = buildCinemaScrim('#0B0A07', { direction: 'bottom', strength: 'card' });
  assert.equal(card.colors.length, 5);
  assert.equal(card.colors[0], 'transparent');
});

test('hexToRgb and hexWithAlpha handle 3-char, 6-char, and invalid hex safely', () => {
  assert.deepEqual(hexToRgb('#fff'), { r: 255, g: 255, b: 255 });
  assert.deepEqual(hexToRgb('#D4A853'), { r: 212, g: 168, b: 83 });
  assert.equal(hexToRgb('bad'), null);
  assert.equal(hexToRgb('#12g'), null);
  assert.equal(hexWithAlpha('#D4A853', 0.5), 'rgba(212, 168, 83, 0.5)');
  assert.equal(hexWithAlpha(null, 0.4), 'rgba(4, 3, 1, 0.4)');
});
