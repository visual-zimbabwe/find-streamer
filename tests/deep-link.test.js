import test from 'node:test';
import assert from 'node:assert/strict';

import { parseIncomingMediaUrl, parseTitleUrl } from '../src/lib/shareLinks.js';

test('parseIncomingMediaUrl parses trova:// deep link formats', () => {
  assert.deepStrictEqual(parseIncomingMediaUrl('trova://title/movie/550'), {
    source: 'trova',
    mediaType: 'movie',
    tmdbId: '550',
  });
  assert.deepStrictEqual(parseIncomingMediaUrl('trova://title/tv/1396'), {
    source: 'trova',
    mediaType: 'tv',
    tmdbId: '1396',
  });
  assert.deepStrictEqual(parseIncomingMediaUrl('trova:///title/movie/603?ref=share'), {
    source: 'trova',
    mediaType: 'movie',
    tmdbId: '603',
  });
  assert.deepStrictEqual(parseIncomingMediaUrl('trova://movie/550'), {
    source: 'trova',
    mediaType: 'movie',
    tmdbId: '550',
  });
  assert.deepStrictEqual(parseIncomingMediaUrl('trova://tv/1396/'), {
    source: 'trova',
    mediaType: 'tv',
    tmdbId: '1396',
  });
  assert.deepStrictEqual(parseIncomingMediaUrl('  TROVA://TITLE/MOVIE/27205  '), {
    source: 'trova',
    mediaType: 'movie',
    tmdbId: '27205',
  });
});

test('parseIncomingMediaUrl parses TMDb movie and TV URLs with or without slugs', () => {
  assert.deepStrictEqual(parseIncomingMediaUrl('https://www.themoviedb.org/movie/550-fight-club'), {
    source: 'tmdb',
    mediaType: 'movie',
    tmdbId: '550',
  });
  assert.deepStrictEqual(parseIncomingMediaUrl('https://www.themoviedb.org/tv/1396-breaking-bad'), {
    source: 'tmdb',
    mediaType: 'tv',
    tmdbId: '1396',
  });
  assert.deepStrictEqual(parseIncomingMediaUrl('https://themoviedb.org/movie/603'), {
    source: 'tmdb',
    mediaType: 'movie',
    tmdbId: '603',
  });
  assert.deepStrictEqual(
    parseIncomingMediaUrl('http://www.themoviedb.org/tv/1396-breaking-bad?language=en-US'),
    {
      source: 'tmdb',
      mediaType: 'tv',
      tmdbId: '1396',
    },
  );
});

test('parseIncomingMediaUrl parses IMDb title URLs', () => {
  assert.deepStrictEqual(parseIncomingMediaUrl('https://www.imdb.com/title/tt0137523/'), {
    source: 'imdb',
    imdbId: 'tt0137523',
  });
  assert.deepStrictEqual(parseIncomingMediaUrl('https://imdb.com/title/tt0903747'), {
    source: 'imdb',
    imdbId: 'tt0903747',
  });
  assert.deepStrictEqual(
    parseIncomingMediaUrl('https://m.imdb.com/title/tt0137523/?ref_=nv_sr_srsg_0'),
    {
      source: 'imdb',
      imdbId: 'tt0137523',
    },
  );
  assert.deepStrictEqual(parseIncomingMediaUrl('https://www.imdb.com/title/TT1375666/fullcredits'), {
    source: 'imdb',
    imdbId: 'tt1375666',
  });
});

test('parseIncomingMediaUrl rejects invalid or non-title URLs', () => {
  const invalidUrls = [
    null,
    undefined,
    '',
    '   ',
    12345,
    'trova://settings',
    'trova://title/person/42',
    'trova://movie/not-an-id',
    'trova://movie/550abc',
    'https://www.themoviedb.org/person/287-brad-pitt',
    'https://www.themoviedb.org/movie/fight-club',
    'https://www.themoviedb.org/movie/550abc',
    'https://www.imdb.com/name/nm0000093/',
    'https://www.imdb.com/title/notattid/',
    'https://example.com/movie/550',
  ];

  for (const url of invalidUrls) {
    assert.strictEqual(parseIncomingMediaUrl(url), null, `expected null for ${String(url)}`);
  }
});

test('parseTitleUrl remains backwards compatible for existing callers', () => {
  assert.deepStrictEqual(parseTitleUrl('trova://title/movie/550'), {
    mediaType: 'movie',
    tmdbId: '550',
  });
  assert.deepStrictEqual(parseTitleUrl('https://www.themoviedb.org/tv/1396'), {
    mediaType: 'tv',
    tmdbId: '1396',
  });
});
