import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SMART_FILTER_KEYS,
  REGION_QUICK_PICK_FILTERS,
  VIBE_QUICK_PICK_FILTERS,
  smartFilterKeywordIds,
  smartFilterExcludeKeywordIds,
  smartFilterLanguageCodes,
  resolveEffectiveLanguageFilter,
  resolveEffectiveOriginCountries,
  buildDiscoverQueryParams,
  isAnimeItem,
  isExcludedBySmartFilters,
  extractItemCountryCodes,
  hasIncludedOriginCountry,
  hasExcludedOriginCountry,
  shouldAugmentCountryCoproductions,
  splitCoproductionLanguageBuckets,
  resolveCoproductionHubCountries,
  sortDiscoverResults,
  mergeAndDedupeCoproductionResults,
  isSmartFilterApplicableToMediaType,
  ANIME_KEYWORD_ID,
  BASED_ON_BOOK_KEYWORD_ID,
  TRUE_STORY_KEYWORD_ID,
  STAND_UP_KEYWORD_ID,
} from '../src/lib/smartFilters.js';
import { EU_COUNTRY_CODES, NORDIC_COUNTRY_CODES, LATIN_AMERICA_COUNTRY_CODES } from '../src/lib/countryPresets.js';
import { EU_LANGUAGE_CODES } from '../src/lib/languagePresets.js';

// ─── Catalogue ─────────────────────────────────────────────────────────────────

test('all regional, vibe, and legacy smart filters are registered', () => {
  assert.deepEqual(
    [...SMART_FILTER_KEYS].sort(),
    [
      'africa',
      'anime',
      'asia',
      'based_on_book',
      'bollywood',
      'chinese',
      'eu',
      'hidden_gems',
      'japanese',
      'korean',
      'latin_america',
      'middle_east',
      'miniseries',
      'non_english',
      'nordic',
      'stand_up',
      'true_story',
      'under_100m',
    ],
  );
  assert.deepEqual(
    REGION_QUICK_PICK_FILTERS.map((f) => f.key),
    ['non_english', 'eu', 'middle_east', 'asia', 'africa', 'nordic', 'latin_america'],
  );
  assert.deepEqual(
    VIBE_QUICK_PICK_FILTERS.map((f) => f.key),
    ['miniseries', 'under_100m', 'anime', 'based_on_book', 'true_story', 'stand_up', 'hidden_gems'],
  );
});

// ─── Include & Exclude Keyword Helpers ─────────────────────────────────────────

test('keyword-kind filters expose their keyword id on include and exclude', () => {
  assert.deepEqual(smartFilterKeywordIds(['anime']), [ANIME_KEYWORD_ID]);
  assert.deepEqual(smartFilterKeywordIds(['based_on_book', 'true_story', 'stand_up']), [
    BASED_ON_BOOK_KEYWORD_ID,
    TRUE_STORY_KEYWORD_ID,
    STAND_UP_KEYWORD_ID,
  ]);
  assert.deepEqual(smartFilterKeywordIds(['korean', 'eu']), []);
  assert.deepEqual(smartFilterExcludeKeywordIds(['anime', 'stand_up']), [
    ANIME_KEYWORD_ID,
    STAND_UP_KEYWORD_ID,
  ]);
});

test('language-kind filters expose their ISO codes; anime contributes none', () => {
  assert.deepEqual(smartFilterLanguageCodes(['korean']), ['ko']);
  assert.deepEqual(smartFilterLanguageCodes(['japanese']), ['ja']);
  assert.deepEqual(smartFilterLanguageCodes(['chinese']), ['zh', 'cn']);
  assert.deepEqual(smartFilterLanguageCodes(['bollywood']), ['hi']);
  assert.deepEqual(smartFilterLanguageCodes(['anime']), []);
});

test('European Union smart filter includes all 23 non-English official EU languages and never English', () => {
  const euLangs = smartFilterLanguageCodes(['eu']);
  assert.ok(!euLangs.includes('en'), 'EU language filter must strictly exclude English');
  const officialNonEnglishEu = [
    'bg', 'hr', 'cs', 'da', 'nl', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'ga',
    'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'ro', 'sk', 'sl', 'es', 'sv',
  ];
  for (const code of officialNonEnglishEu) {
    assert.ok(euLangs.includes(code), `EU languages should include ${code}`);
  }
  assert.deepEqual(euLangs, EU_LANGUAGE_CODES);
});

test('Middle East, Asian, African, Nordic, and Latin America filters expose their regional languages without English', () => {
  for (const key of ['eu', 'middle_east', 'asia', 'africa', 'nordic', 'latin_america']) {
    const codes = smartFilterLanguageCodes([key]);
    assert.ok(codes.length > 0, `${key} should resolve to non-empty language codes`);
    assert.ok(!codes.includes('en'), `${key} must not include English ('en')`);
  }
  const nonEnglish = resolveEffectiveLanguageFilter({ includeSmartTags: ['non_english'] });
  assert.ok(nonEnglish.withOriginalLanguage.length > 20);
  assert.ok(!nonEnglish.withOriginalLanguage.includes('en'));
});

// ─── Effective Language Set Algebra (Include \ Exclude) ────────────────────────

test('resolveEffectiveLanguageFilter computes Included \\ Excluded set difference', () => {
  // Include EU, exclude French and German -> EU languages minus fr & de
  const res = resolveEffectiveLanguageFilter({
    includeSmartTags: ['eu'],
    excludeLanguageCodes: ['fr', 'de'],
  });
  assert.ok(!res.withOriginalLanguage.includes('fr'));
  assert.ok(!res.withOriginalLanguage.includes('de'));
  assert.ok(res.withOriginalLanguage.includes('da'));
  assert.ok(res.withOriginalLanguage.includes('it'));
  assert.ok(!res.withOriginalLanguage.includes('en'));
});

test('resolveEffectiveLanguageFilter with only exclusions subtracts from ALL_DISCOVER_LANGUAGE_CODES', () => {
  // Hold to exclude European Union -> English and non-EU languages remain included!
  const res = resolveEffectiveLanguageFilter({
    excludeSmartTags: ['eu'],
  });
  assert.ok(res.withOriginalLanguage.includes('en'), 'English remains when only EU is excluded');
  assert.ok(res.withOriginalLanguage.includes('ja'), 'Japanese remains when only EU is excluded');
  assert.ok(!res.withOriginalLanguage.includes('fr'), 'French is removed when EU is excluded');
  assert.ok(!res.withOriginalLanguage.includes('da'), 'Danish is removed when EU is excluded');
});

test('holding Non-English to exclude resolves strictly to English-only', () => {
  const res = resolveEffectiveLanguageFilter({
    excludeSmartTags: ['non_english'],
  });
  assert.deepEqual(res.withOriginalLanguage, ['en']);
});

// ─── Effective Origin Country Resolution ──────────────────────────────────────

test('European Union smart filter scopes with_origin_country to all 27 EU member states', () => {
  const { withOriginCountries } = resolveEffectiveOriginCountries({
    includeSmartTags: ['eu'],
  });
  assert.equal(withOriginCountries.length, 27);
  assert.deepEqual(withOriginCountries, EU_COUNTRY_CODES);
  assert.ok(withOriginCountries.includes('FR'));
  assert.ok(withOriginCountries.includes('DE'));
  assert.ok(withOriginCountries.includes('DK'));
  assert.ok(withOriginCountries.includes('IE'));
  assert.ok(!withOriginCountries.includes('GB'), 'UK is not an EU member state');
  assert.ok(!withOriginCountries.includes('US'));
});

test('combining EU with Asian or Middle East unions partner country codes so cross-region queries work', () => {
  const { withOriginCountries } = resolveEffectiveOriginCountries({
    includeSmartTags: ['eu', 'middle_east'],
  });
  assert.ok(withOriginCountries.includes('FR'));
  assert.ok(withOriginCountries.includes('TR'));
  assert.ok(withOriginCountries.includes('LB'));
});

test('Nordic and Latin America smart filters scope with_origin_country to their member countries', () => {
  assert.deepEqual(
    resolveEffectiveOriginCountries({ includeSmartTags: ['nordic'] }).withOriginCountries,
    NORDIC_COUNTRY_CODES,
  );
  assert.deepEqual(
    resolveEffectiveOriginCountries({ includeSmartTags: ['latin_america'] }).withOriginCountries,
    LATIN_AMERICA_COUNTRY_CODES,
  );
});

// ─── Sort Count Invariance in buildDiscoverQueryParams ────────────────────────

test('sortBy NEVER changes vote_count.gte or any filter predicate in buildDiscoverQueryParams', () => {
  const sorts = [
    'popularity.desc',
    'vote_average.desc',
    'primary_release_date.desc',
    'primary_release_date.asc',
    'revenue.desc',
  ];

  const baseFilters = {
    mediaType: 'movie',
    minRating: 7,
    maxRating: 10,
    includeSmartTags: ['eu'],
    excludeGenreIds: [27],
  };

  const baseline = buildDiscoverQueryParams({ ...baseFilters, sortBy: 'popularity.desc' });
  assert.equal(baseline.params['vote_count.gte'], 20);

  for (const sortBy of sorts) {
    const built = buildDiscoverQueryParams({ ...baseFilters, sortBy });
    const { sort_by: _s1, ...restBaseline } = baseline.params;
    const { sort_by: _s2, ...restBuilt } = built.params;
    assert.deepEqual(
      restBuilt,
      restBaseline,
      `Filter query params for sortBy=${sortBy} must be 100% identical to popularity.desc`,
    );
  }
});

// ─── Vibe & Format Query Params ───────────────────────────────────────────────

test('vibe & format smart filters set exact TMDB discover parameters on include and exclude', () => {
  // Miniseries on TV
  const miniInc = buildDiscoverQueryParams({ mediaType: 'tv', includeSmartTags: ['miniseries'] });
  assert.equal(miniInc.params.with_type, '2');
  const miniExc = buildDiscoverQueryParams({ mediaType: 'tv', excludeSmartTags: ['miniseries'] });
  assert.equal(miniExc.params.with_type, '0|4');

  // Under 100m on Movie
  const shortInc = buildDiscoverQueryParams({ mediaType: 'movie', includeSmartTags: ['under_100m'] });
  assert.equal(shortInc.params['with_runtime.gte'], 60);
  assert.equal(shortInc.params['with_runtime.lte'], 100);
  const shortExc = buildDiscoverQueryParams({ mediaType: 'movie', excludeSmartTags: ['under_100m'] });
  assert.equal(shortExc.params['with_runtime.gte'], 101);

  // Hidden Gems
  const gemsInc = buildDiscoverQueryParams({ mediaType: 'movie', includeSmartTags: ['hidden_gems'] });
  assert.equal(gemsInc.params['vote_average.gte'], 7.5);
  assert.equal(gemsInc.params['vote_count.gte'], 50);
  assert.equal(gemsInc.params['vote_count.lte'], 500);
  const gemsExc = buildDiscoverQueryParams({ mediaType: 'movie', excludeSmartTags: ['hidden_gems'] });
  assert.equal(gemsExc.params['vote_count.gte'], 500);

  // African lowers vote_count.gte floor to 5 so African cinema isn't starved
  const africaInc = buildDiscoverQueryParams({ mediaType: 'movie', includeSmartTags: ['africa'] });
  assert.equal(africaInc.params['vote_count.gte'], 5);
});

test('isSmartFilterApplicableToMediaType scopes miniseries to TV and under_100m to Movie', () => {
  assert.equal(isSmartFilterApplicableToMediaType('miniseries', 'tv'), true);
  assert.equal(isSmartFilterApplicableToMediaType('miniseries', 'movie'), false);
  assert.equal(isSmartFilterApplicableToMediaType('under_100m', 'movie'), true);
  assert.equal(isSmartFilterApplicableToMediaType('under_100m', 'tv'), false);
  assert.equal(isSmartFilterApplicableToMediaType('eu', 'movie'), true);
  assert.equal(isSmartFilterApplicableToMediaType('eu', 'tv'), true);
});

// ─── Anime & Post-fetch Predicates ────────────────────────────────────────────

test('isAnimeItem requires Japanese original language AND the Animation genre', () => {
  assert.equal(isAnimeItem({ original_language: 'ja', genre_ids: [16] }), true);
  assert.equal(isAnimeItem({ original_language: 'ja', genre_ids: [18] }), false);
  assert.equal(isAnimeItem({ original_language: 'en', genre_ids: [16] }), false);
});

test('isExcludedBySmartFilters drops excluded languages, origin countries, or anime', () => {
  assert.equal(isExcludedBySmartFilters({ original_language: 'ko' }, ['korean']), true);
  assert.equal(isExcludedBySmartFilters({ original_language: 'cn' }, ['chinese']), true);
  assert.equal(isExcludedBySmartFilters({ original_language: 'hi' }, ['bollywood']), true);
  assert.equal(
    isExcludedBySmartFilters({ original_language: 'fr', origin_country: ['FR'] }, ['eu']),
    true,
  );
  assert.equal(
    isExcludedBySmartFilters({ original_language: 'ja', genre_ids: [16] }, ['anime']),
    true,
  );
  assert.equal(isExcludedBySmartFilters({ original_language: 'ko' }, []), false);
});

test('tvStatus: buildDiscoverQueryParams sets with_status for TV shows and ignores for movies', () => {
  const tvRet = buildDiscoverQueryParams({ mediaType: 'tv', tvStatus: 'returning' });
  assert.equal(tvRet.params.with_status, '0');

  const tvEnded = buildDiscoverQueryParams({ mediaType: 'tv', tvStatus: 'ended' });
  assert.equal(tvEnded.params.with_status, '3');

  const tvAll = buildDiscoverQueryParams({ mediaType: 'tv', tvStatus: 'all' });
  assert.equal(tvAll.params.with_status, undefined);

  const tvEmpty = buildDiscoverQueryParams({ mediaType: 'tv', tvStatus: '' });
  assert.equal(tvEmpty.params.with_status, undefined);

  // Numeric codes
  const tvCode0 = buildDiscoverQueryParams({ mediaType: 'tv', tvStatus: '0' });
  assert.equal(tvCode0.params.with_status, '0');

  const tvCode3 = buildDiscoverQueryParams({ mediaType: 'tv', tvStatus: '3' });
  assert.equal(tvCode3.params.with_status, '3');

  // Ignored on movies
  const movieEnded = buildDiscoverQueryParams({ mediaType: 'movie', tvStatus: 'ended' });
  assert.equal(movieEnded.params.with_status, undefined);
});

test('combining European Union with English intersects EU origin countries with English language (TV and Movies)', () => {
  for (const mediaType of ['tv', 'movie']) {
    const built = buildDiscoverQueryParams({
      mediaType,
      includeSmartTags: ['eu'],
      languageCodes: ['en'],
    });
    assert.equal(
      built.params.with_original_language,
      'en',
      `${mediaType}: EU + English must filter to English language only`,
    );
    assert.equal(
      built.params.with_origin_country,
      EU_COUNTRY_CODES.join('|'),
      `${mediaType}: EU + English must retain EU origin countries so US/global titles are excluded`,
    );
  }
});

test('combining Asian, Middle East, or African quick picks with English scopes with_origin_country (TV and Movies)', () => {
  for (const [regionKey, expectedCountry] of [
    ['asia', 'JP'],
    ['middle_east', 'TR'],
    ['africa', 'ZA'],
  ]) {
    for (const mediaType of ['tv', 'movie']) {
      const built = buildDiscoverQueryParams({
        mediaType,
        includeSmartTags: [regionKey],
        languageCodes: ['en'],
      });
      assert.equal(built.params.with_original_language, 'en');
      const countries = (built.params.with_origin_country || '').split('|');
      assert.ok(
        countries.includes(expectedCountry),
        `${mediaType}: ${regionKey} + English must scope with_origin_country to include ${expectedCountry}`,
      );
      assert.ok(
        !countries.includes('US'),
        `${mediaType}: ${regionKey} + English must not include US`,
      );
    }
  }
});

test('manual originCountries takes precedence over broad region country expansion', () => {
  const built = buildDiscoverQueryParams({
    mediaType: 'movie',
    includeSmartTags: ['eu'],
    languageCodes: ['fr'],
    originCountries: ['FR'],
  });
  assert.equal(built.params.with_original_language, 'fr');
  assert.equal(built.params.with_origin_country, 'FR');
});

test('buildDiscoverQueryParams defaults release/air date ceiling to today unless toYear or airingThisWeek is set', () => {
  const fixedNow = new Date(2026, 4, 15); // 2026-05-15

  const defaultMovie = buildDiscoverQueryParams({ mediaType: 'movie' }, fixedNow);
  assert.equal(defaultMovie.params['primary_release_date.lte'], '2026-05-15');

  const explicitFutureMovie = buildDiscoverQueryParams(
    { mediaType: 'movie', toYear: '2027' },
    fixedNow,
  );
  assert.equal(explicitFutureMovie.params['primary_release_date.lte'], '2027-12-31');

  const futureFromOnly = buildDiscoverQueryParams(
    { mediaType: 'movie', fromYear: '2027' },
    fixedNow,
  );
  assert.equal(futureFromOnly.params['primary_release_date.gte'], '2027-01-01');
  assert.equal(futureFromOnly.params['primary_release_date.lte'], undefined);

  const defaultTv = buildDiscoverQueryParams({ mediaType: 'tv' }, fixedNow);
  assert.equal(defaultTv.params['first_air_date.lte'], '2026-05-15');

  const airingTv = buildDiscoverQueryParams({ mediaType: 'tv', airingThisWeek: true }, fixedNow);
  assert.equal(airingTv.params['first_air_date.lte'], undefined);
});

// ─── Continent Quick Picks for Country & Language Filters ────────────────────

test('Country = Africa + Language = Europe cross-filter matches films like Dao (French, Senegal & Guinea-Bissau)', () => {
  for (const mediaType of ['movie', 'tv']) {
    const built = buildDiscoverQueryParams({
      mediaType,
      includeCountryPresets: ['africa'],
      includeLanguagePresets: ['europe'],
    });
    const countries = (built.params.with_origin_country || '').split('|');
    const languages = (built.params.with_original_language || '').split('|');

    assert.ok(countries.includes('SN'), `${mediaType}: Africa includes Senegal`);
    assert.ok(countries.includes('GW'), `${mediaType}: Africa includes Guinea-Bissau`);
    assert.ok(!countries.includes('FR'), `${mediaType}: Language=Europe must not pollute Country with FR`);

    assert.ok(languages.includes('fr'), `${mediaType}: Europe languages include French`);
    assert.ok(languages.includes('es'), `${mediaType}: Europe languages include Spanish`);
    assert.ok(languages.includes('de'), `${mediaType}: Europe languages include German`);
    assert.ok(languages.includes('it'), `${mediaType}: Europe languages include Italian`);
    assert.equal(built.params['vote_count.gte'], 5, 'Africa country preset lowers vote floor to 5');
  }
});

test('Co-production exclusion: Country = Africa (include) + Europe (exclude) excludes Dao (SN + GW + FR)', () => {
  const built = buildDiscoverQueryParams({
    mediaType: 'movie',
    includeCountryPresets: ['africa'],
    excludeCountryPresets: ['europe'],
  });
  const includedCountries = (built.params.with_origin_country || '').split('|');
  assert.ok(includedCountries.includes('SN'));
  assert.ok(includedCountries.includes('GW'));
  assert.ok(built.excludedOriginCountries.includes('FR'));
  assert.ok(built.excludedOriginCountries.includes('DE'));

  // Dao via origin_country
  const daoOriginOnly = { original_language: 'fr', origin_country: ['SN', 'GW', 'FR'] };
  assert.equal(
    isExcludedBySmartFilters(daoOriginOnly, [], {
      excludedOriginCountries: built.excludedOriginCountries,
    }),
    true,
    'Co-production with FR in origin_country must be excluded when Europe is excluded',
  );

  // Dao via movie /movie/{id} production_countries (raw /discover/movie omits origin_country)
  const daoRawMovie = { original_language: 'fr' };
  const daoDetailCountries = extractItemCountryCodes({
    origin_country: ['FR'],
    production_countries: [
      { iso_3166_1: 'SN', name: 'Senegal' },
      { iso_3166_1: 'GW', name: 'Guinea-Bissau' },
      { iso_3166_1: 'FR', name: 'France' },
    ],
  });
  assert.deepEqual(daoDetailCountries.sort(), ['FR', 'GW', 'SN']);
  assert.equal(
    hasExcludedOriginCountry(daoRawMovie, built.excludedOriginCountries, daoDetailCountries),
    true,
    'Co-production with FR in production_countries must be excluded when Europe is excluded',
  );

  // Pure African film (Senegal & Guinea-Bissau only) must be kept
  const pureAfricanFilm = { original_language: 'fr', origin_country: ['SN', 'GW'] };
  assert.equal(
    isExcludedBySmartFilters(pureAfricanFilm, [], {
      excludedOriginCountries: built.excludedOriginCountries,
    }),
    false,
    'Pure African film without European co-production must NOT be excluded',
  );
});

test('Country = Europe (include) + individual France (exclude) removes FR from query and excludes DE+FR co-productions', () => {
  const built = buildDiscoverQueryParams({
    mediaType: 'movie',
    includeCountryPresets: ['europe'],
    excludeOriginCountries: ['FR'],
  });
  const includedCountries = (built.params.with_origin_country || '').split('|');
  assert.ok(includedCountries.includes('DE'));
  assert.ok(!includedCountries.includes('FR'));
  assert.deepEqual(built.excludedOriginCountries, ['FR']);

  assert.equal(
    hasExcludedOriginCountry({ origin_country: ['DE', 'FR'] }, built.excludedOriginCountries),
    true,
  );
  assert.equal(
    hasExcludedOriginCountry({ origin_country: ['DE'] }, built.excludedOriginCountries),
    false,
  );
});

test('Language filter Non-English and continent include/exclude set algebra', () => {
  // Include Non-English
  const nonEn = resolveEffectiveLanguageFilter({ includeLanguagePresets: ['non_english'] });
  assert.ok(nonEn.withOriginalLanguage.length > 20);
  assert.ok(!nonEn.withOriginalLanguage.includes('en'));
  assert.ok(nonEn.excludedLanguageCodes.includes('en'));

  // Exclude Non-English -> English-only
  const enOnly = resolveEffectiveLanguageFilter({ excludeLanguagePresets: ['non_english'] });
  assert.deepEqual(enOnly.withOriginalLanguage, ['en']);

  // Americas + Non-English -> excludes 'en', keeps 'es', 'pt', 'fr'
  const americasNonEn = resolveEffectiveLanguageFilter({
    includeLanguagePresets: ['americas', 'non_english'],
  });
  assert.ok(!americasNonEn.withOriginalLanguage.includes('en'));
  assert.ok(americasNonEn.withOriginalLanguage.includes('es'));
  assert.ok(americasNonEn.withOriginalLanguage.includes('pt'));
  assert.ok(americasNonEn.withOriginalLanguage.includes('fr'));

  // Include Europe, exclude Nordic -> keeps French/German, drops Danish/Swedish
  const europeMinusNordic = resolveEffectiveLanguageFilter({
    includeLanguagePresets: ['europe'],
    excludeLanguagePresets: ['nordic'],
  });
  assert.ok(europeMinusNordic.withOriginalLanguage.includes('fr'));
  assert.ok(europeMinusNordic.withOriginalLanguage.includes('de'));
  assert.ok(!europeMinusNordic.withOriginalLanguage.includes('da'));
  assert.ok(!europeMinusNordic.withOriginalLanguage.includes('sv'));

  // Exclude Asia only -> English & European languages remain, Japanese/Korean excluded
  const noAsia = resolveEffectiveLanguageFilter({
    excludeLanguagePresets: ['asia'],
  });
  assert.ok(noAsia.withOriginalLanguage.includes('en'));
  assert.ok(noAsia.withOriginalLanguage.includes('fr'));
  assert.ok(!noAsia.withOriginalLanguage.includes('ja'));
  assert.ok(!noAsia.withOriginalLanguage.includes('ko'));
});

// ─── Co-Production Augmentation Helpers & Guardrails ─────────────────────────

test('hasIncludedOriginCountry matches co-productions listed only in production_countries (Dao)', () => {
  const africaBuilt = buildDiscoverQueryParams({
    mediaType: 'movie',
    includeCountryPresets: ['africa'],
    languageCodes: ['fr'],
    fromYear: '2025',
    sortBy: 'vote_average.desc',
  });
  const daoDetails = extractItemCountryCodes({
    origin_country: ['FR'],
    production_countries: [
      { iso_3166_1: 'FR', name: 'France' },
      { iso_3166_1: 'GW', name: 'Guinea-Bissau' },
      { iso_3166_1: 'SN', name: 'Senegal' },
    ],
  });
  assert.equal(
    hasIncludedOriginCountry({ id: 1135582, original_language: 'fr' }, africaBuilt.withOriginCountries, daoDetails),
    true,
    'Dao must match Africa via production_countries (GW, SN)',
  );

  // Co-production exclusion takes precedence when Europe is also excluded
  const africaNotEurope = buildDiscoverQueryParams({
    mediaType: 'movie',
    includeCountryPresets: ['africa'],
    excludeCountryPresets: ['europe'],
    languageCodes: ['fr'],
    fromYear: '2025',
    sortBy: 'vote_average.desc',
  });
  assert.equal(
    hasIncludedOriginCountry({ id: 1135582 }, africaNotEurope.withOriginCountries, daoDetails),
    true,
  );
  assert.equal(
    hasExcludedOriginCountry({ id: 1135582 }, africaNotEurope.excludedOriginCountries, daoDetails),
    true,
    'Dao must still be excluded when Europe is excluded because FR is in its countries',
  );
});

test('shouldAugmentCountryCoproductions enforces broad-query guardrails', () => {
  // Narrowed by language + year -> augment
  assert.equal(
    shouldAugmentCountryCoproductions({
      with_origin_country: 'SN|GW',
      with_original_language: 'fr',
      'primary_release_date.gte': '2025-01-01',
    }),
    true,
  );
  // Narrowed by genre alone -> augment
  assert.equal(
    shouldAugmentCountryCoproductions({ with_origin_country: 'SN|GW', with_genres: '18' }),
    true,
  );
  // Broad query: Country only, no narrowing predicates -> do NOT scan unbounded catalog
  assert.equal(
    shouldAugmentCountryCoproductions({
      with_origin_country: 'SN|GW',
      'vote_count.gte': 5,
      sort_by: 'popularity.desc',
    }),
    false,
  );
  // No include country filter -> false
  assert.equal(
    shouldAugmentCountryCoproductions({ with_original_language: 'fr' }),
    false,
  );
});

test('mergeAndDedupeCoproductionResults deduplicates by mediaType:tmdbId and sorts by active sortBy', () => {
  const primary = [
    { mediaType: 'movie', tmdbId: 1218412, title: 'Promised Sky', ratingValue: 6.2, popularity: 30, releaseDate: '2026-01-28' },
    { mediaType: 'movie', tmdbId: 869048, title: 'Atoman', ratingValue: 3.3, popularity: 50, releaseDate: '2025-04-08' },
  ];
  const augmented = [
    // Duplicate of primary -> must not be duplicated or counted in addedCount
    { mediaType: 'movie', tmdbId: 1218412, title: 'Promised Sky (dup)', ratingValue: 6.2, popularity: 30, releaseDate: '2026-01-28' },
    // New co-production -> must be inserted in rating order between 6.2 and 3.3
    { mediaType: 'movie', tmdbId: 1135582, title: 'Dao', ratingValue: 4.2, popularity: 12, releaseDate: '2026-04-29' },
  ];

  const byRating = mergeAndDedupeCoproductionResults({
    primaryItems: primary,
    augmentedItems: augmented,
    sortBy: 'vote_average.desc',
  });
  assert.equal(byRating.addedCount, 1);
  assert.deepEqual(
    byRating.results.map((r) => r.tmdbId),
    [1218412, 1135582, 869048],
  );
  assert.equal(byRating.results[0].title, 'Promised Sky', 'Primary item wins on collision');

  const byNewest = sortDiscoverResults(byRating.results, 'primary_release_date.desc');
  assert.deepEqual(
    byNewest.map((r) => r.tmdbId),
    [1135582, 1218412, 869048],
  );

  const byPopularity = sortDiscoverResults(byRating.results, 'popularity.desc');
  assert.deepEqual(
    byPopularity.map((r) => r.tmdbId),
    [869048, 1218412, 1135582],
  );
});

test('splitCoproductionLanguageBuckets splits 2..6 explicit languages and skips single or broad presets', () => {
  assert.deepEqual(splitCoproductionLanguageBuckets('fr|en'), ['fr', 'en']);
  assert.deepEqual(splitCoproductionLanguageBuckets('fr|en|es|pt'), ['fr', 'en', 'es', 'pt']);
  assert.deepEqual(splitCoproductionLanguageBuckets('fr|fr|en'), ['fr', 'en']);
  assert.equal(splitCoproductionLanguageBuckets('fr'), null);
  assert.equal(splitCoproductionLanguageBuckets(''), null);
  assert.equal(splitCoproductionLanguageBuckets('fr|en|de|es|it|pt|nl'), null);
});

test('individual African originCountries (SN, GW) lower vote_count.gte to 5 while non-African countries keep 20', () => {
  const sn = buildDiscoverQueryParams({ mediaType: 'movie', originCountries: ['SN'], languageCodes: ['fr'] });
  assert.equal(sn.params['vote_count.gte'], 5);
  const gw = buildDiscoverQueryParams({ mediaType: 'movie', originCountries: ['GW'] });
  assert.equal(gw.params['vote_count.gte'], 5);
  const fr = buildDiscoverQueryParams({ mediaType: 'movie', originCountries: ['FR'], languageCodes: ['fr'] });
  assert.equal(fr.params['vote_count.gte'], 20);
});

test('resolveCoproductionHubCountries excludes already-included and excluded origin countries', () => {
  const africaHubs = resolveCoproductionHubCountries(['SN', 'GW'], []);
  assert.ok(africaHubs.includes('FR'));
  assert.ok(africaHubs.includes('PT'));
  assert.ok(africaHubs.includes('QA'));

  const africaNotEuropeHubs = resolveCoproductionHubCountries(
    ['SN', 'GW'],
    ['FR', 'BE', 'CH', 'PT', 'NL', 'DE'],
  );
  assert.deepEqual(africaNotEuropeHubs, ['QA']);

  const frNotIncluded = resolveCoproductionHubCountries(['FR'], []);
  assert.ok(!frNotIncluded.includes('FR'));
});
