import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TMDB_IMAGE_PRESETS,
  tmdbBackdropUrl,
  tmdbImageAtSize,
  tmdbLogoUrl,
  tmdbPlaceholderUrl,
  tmdbPosterUrl,
  tmdbProfileUrl,
} from '../src/lib/tmdbImages.js';

// Every mapper in tmdb.js bakes `w500` into `posterUrl`. Search draws the same
// field at three different sizes, so the rewrite has to be exact and has to
// leave non-TMDb art alone.

test('rewrites a poster rendition', () => {
  assert.equal(
    tmdbImageAtSize('https://image.tmdb.org/t/p/w500/abc.jpg', 'w342'),
    'https://image.tmdb.org/t/p/w342/abc.jpg',
  );
});

test('rewrites upward for the top match', () => {
  assert.equal(
    tmdbImageAtSize('https://image.tmdb.org/t/p/w500/abc.jpg', 'w780'),
    'https://image.tmdb.org/t/p/w780/abc.jpg',
  );
});

test('rewrites an original, which is what the old top-match card pulled', () => {
  assert.equal(
    tmdbImageAtSize('https://image.tmdb.org/t/p/original/abc.jpg', 'w780'),
    'https://image.tmdb.org/t/p/w780/abc.jpg',
  );
});

test('leaves non-TMDb artwork untouched', () => {
  const commons = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Poster.jpg';
  assert.equal(tmdbImageAtSize(commons, 'w342'), commons);
});

test('a missing poster stays missing rather than becoming a broken URL', () => {
  assert.equal(tmdbImageAtSize(null, 'w342'), null);
  assert.equal(tmdbImageAtSize(undefined, 'w342'), null);
});

test('only the rendition segment changes, never a path that looks like one', () => {
  assert.equal(
    tmdbImageAtSize('https://image.tmdb.org/t/p/w500/w500original.jpg', 'w342'),
    'https://image.tmdb.org/t/p/w342/w500original.jpg',
  );
});

test('rewrites height-based renditions like h632 as well as width-based renditions', () => {
  assert.equal(
    tmdbImageAtSize('https://image.tmdb.org/t/p/h632/profile.jpg', 'w185'),
    'https://image.tmdb.org/t/p/w185/profile.jpg',
  );
  assert.equal(
    tmdbImageAtSize('https://image.tmdb.org/t/p/w185/profile.jpg', 'h632'),
    'https://image.tmdb.org/t/p/h632/profile.jpg',
  );
  assert.equal(
    tmdbImageAtSize('https://image.tmdb.org/t/p/original/still.jpg', 'w1280'),
    'https://image.tmdb.org/t/p/w1280/still.jpg',
  );
});

test('high-DPI preset helpers map surfaces to crisp TMDB sizes', () => {
  const poster = 'https://image.tmdb.org/t/p/w500/poster.jpg';
  const backdrop = 'https://image.tmdb.org/t/p/original/backdrop.jpg';
  const profile = 'https://image.tmdb.org/t/p/w185/person.jpg';
  const logo = 'https://image.tmdb.org/t/p/w500/logo.png';

  assert.equal(tmdbPosterUrl(poster, 'thumb'), 'https://image.tmdb.org/t/p/w342/poster.jpg');
  assert.equal(tmdbPosterUrl(poster, 'rail'), 'https://image.tmdb.org/t/p/w500/poster.jpg');
  assert.equal(tmdbPosterUrl(poster, 'grid'), 'https://image.tmdb.org/t/p/w780/poster.jpg');
  assert.equal(tmdbPosterUrl(poster, 'hero'), 'https://image.tmdb.org/t/p/w780/poster.jpg');

  assert.equal(tmdbBackdropUrl(backdrop, 'card'), 'https://image.tmdb.org/t/p/w780/backdrop.jpg');
  assert.equal(
    tmdbBackdropUrl(backdrop, 'banner'),
    'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
  );
  assert.equal(
    tmdbBackdropUrl(backdrop, 'hero'),
    'https://image.tmdb.org/t/p/original/backdrop.jpg',
  );

  assert.equal(tmdbProfileUrl(profile, 'avatar'), 'https://image.tmdb.org/t/p/w185/person.jpg');
  assert.equal(tmdbProfileUrl(profile, 'card'), 'https://image.tmdb.org/t/p/h632/person.jpg');

  assert.equal(tmdbLogoUrl(logo, 'inline'), 'https://image.tmdb.org/t/p/w500/logo.png');
  assert.equal(tmdbLogoUrl(logo, 'hero'), 'https://image.tmdb.org/t/p/original/logo.png');

  assert.equal(tmdbPlaceholderUrl(poster), 'https://image.tmdb.org/t/p/w92/poster.jpg');
  assert.equal(tmdbPlaceholderUrl(null), null);
  assert.equal(TMDB_IMAGE_PRESETS.posterHero, 'w780');
});
