import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  sanitizeRatingInput,
  normalizeAppliedRating,
  validateRatingRange,
} from '../src/lib/discoverRating.js';

test('sanitizeRatingInput strips non-numeric characters and limits decimals', () => {
  assert.equal(sanitizeRatingInput('6.7abc'), '6.7');
  assert.equal(sanitizeRatingInput('6.75'), '6.7');
  assert.equal(sanitizeRatingInput('6.'), '6.');
  assert.equal(sanitizeRatingInput('12.3'), '12.3');
});

test('normalizeAppliedRating coerces trailing dots and treats zero as empty', () => {
  assert.equal(normalizeAppliedRating(''), null);
  assert.equal(normalizeAppliedRating('0'), null);
  assert.equal(normalizeAppliedRating('0.0'), null);
  assert.equal(normalizeAppliedRating('6.'), 6);
  assert.equal(normalizeAppliedRating('10.0'), 10);
  assert.equal(normalizeAppliedRating('6.7'), 6.7);
});

test('normalizeAppliedRating rejects invalid values', () => {
  assert.ok(Number.isNaN(normalizeAppliedRating('11')));
  assert.ok(Number.isNaN(normalizeAppliedRating('-1')));
  assert.ok(Number.isNaN(normalizeAppliedRating('6.75')));
});

test('validateRatingRange accepts partial and full ranges', () => {
  assert.equal(validateRatingRange('7', '10.0'), null);
  assert.equal(validateRatingRange('6.5', ''), null);
  assert.equal(validateRatingRange('', '7.0'), null);
  assert.equal(validateRatingRange('', ''), null);
  assert.ok(validateRatingRange('8', '7'));
});

test('discover filter controls provide comfortable mobile touch targets (minHeight >= 36 + hitSlop)', () => {
  const controlFiles = [
    '../src/components/YearFilterControl.js',
    '../src/components/RuntimeFilterControl.js',
    '../src/components/RatingFilterControl.js',
    '../src/components/SeasonsFilterControl.js',
    '../src/components/TvStatusFilterControl.js',
  ];

  for (const relPath of controlFiles) {
    const src = fs.readFileSync(new URL(relPath, import.meta.url), 'utf8');
    assert.match(src, /minHeight:\s*scale\(36\)/, `${relPath} should set minHeight: scale(36)`);
    assert.match(src, /hitSlop=\{TOUCH_HIT_SLOP\}/, `${relPath} should set hitSlop on buttons`);
  }
});
