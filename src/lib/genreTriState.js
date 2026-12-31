// ─── Genre / Smart-filter tri-state grammar ───────────────────────────────────
// One control, two gestures: TAP toggles "want it" (neutral ↔ include), HOLD
// toggles "don't want it" (any state ↔ exclude). This is the contract that
// replaces the old tap-to-cycle mechanic where reaching EXCLUDE forced a
// transient INCLUDE of the exact genre being rejected. Pure module so the state
// machine is unit-tested independently of React and the view model.

export const GENRE_STATE = {
  NEUTRAL: 'neutral',
  INCLUDE: 'include',
  EXCLUDE: 'exclude',
};

/**
 * Current tri-state of a genre id given the live filters.
 * @param {number|string} id
 * @param {{ genreIds?: any[], excludeGenreIds?: any[] }} filters
 * @returns {'neutral'|'include'|'exclude'}
 */
export function genreStateFor(id, filters = {}) {
  if (Array.isArray(filters.genreIds) && filters.genreIds.includes(id)) return GENRE_STATE.INCLUDE;
  if (Array.isArray(filters.excludeGenreIds) && filters.excludeGenreIds.includes(id)) {
    return GENRE_STATE.EXCLUDE;
  }
  return GENRE_STATE.NEUTRAL;
}

/**
 * Current tri-state of a smart-filter key given the live filters.
 * @param {string} key
 * @param {{ includeSmartTags?: any[], excludeSmartTags?: any[] }} filters
 * @returns {'neutral'|'include'|'exclude'}
 */
export function smartTagStateFor(key, filters = {}) {
  if (Array.isArray(filters.includeSmartTags) && filters.includeSmartTags.includes(key)) {
    return GENRE_STATE.INCLUDE;
  }
  if (Array.isArray(filters.excludeSmartTags) && filters.excludeSmartTags.includes(key)) {
    return GENRE_STATE.EXCLUDE;
  }
  return GENRE_STATE.NEUTRAL;
}

/**
 * Current tri-state of an individual ISO 639-1 language code given the live filters.
 * @param {string} code
 * @param {{ languageCodes?: any[], excludeLanguageCodes?: any[], excludeEnglish?: boolean }} filters
 * @returns {'neutral'|'include'|'exclude'}
 */
export function languageStateFor(code, filters = {}) {
  if (Array.isArray(filters.languageCodes) && filters.languageCodes.includes(code)) {
    return GENRE_STATE.INCLUDE;
  }
  if (Array.isArray(filters.excludeLanguageCodes) && filters.excludeLanguageCodes.includes(code)) {
    return GENRE_STATE.EXCLUDE;
  }
  if (code === 'en' && filters.excludeEnglish) {
    return GENRE_STATE.EXCLUDE;
  }
  return GENRE_STATE.NEUTRAL;
}

/**
 * Current tri-state of a language quick-pick preset id (e.g. 'non_english',
 * 'europe', 'asia', 'africa', 'americas', 'oceania', 'eu', 'nordic', etc.).
 * @param {string} presetId
 * @param {{ includeLanguagePresets?: any[], excludeLanguagePresets?: any[], excludeEnglish?: boolean, includeSmartTags?: any[], excludeSmartTags?: any[] }} filters
 * @returns {'neutral'|'include'|'exclude'}
 */
export function languagePresetStateFor(presetId, filters = {}) {
  if (
    Array.isArray(filters.includeLanguagePresets) &&
    filters.includeLanguagePresets.includes(presetId)
  ) {
    return GENRE_STATE.INCLUDE;
  }
  if (
    Array.isArray(filters.excludeLanguagePresets) &&
    filters.excludeLanguagePresets.includes(presetId)
  ) {
    return GENRE_STATE.EXCLUDE;
  }
  if (presetId === 'non_english') {
    if (
      filters.excludeEnglish ||
      (Array.isArray(filters.includeSmartTags) && filters.includeSmartTags.includes('non_english'))
    ) {
      return GENRE_STATE.INCLUDE;
    }
    if (
      Array.isArray(filters.excludeSmartTags) &&
      filters.excludeSmartTags.includes('non_english')
    ) {
      return GENRE_STATE.EXCLUDE;
    }
  }
  return GENRE_STATE.NEUTRAL;
}

/**
 * Current tri-state of an individual ISO 3166-1 country code given the live filters.
 * @param {string} code
 * @param {{ originCountries?: any[], excludeOriginCountries?: any[] }} filters
 * @returns {'neutral'|'include'|'exclude'}
 */
export function countryStateFor(code, filters = {}) {
  if (Array.isArray(filters.originCountries) && filters.originCountries.includes(code)) {
    return GENRE_STATE.INCLUDE;
  }
  if (
    Array.isArray(filters.excludeOriginCountries) &&
    filters.excludeOriginCountries.includes(code)
  ) {
    return GENRE_STATE.EXCLUDE;
  }
  return GENRE_STATE.NEUTRAL;
}

/**
 * Current tri-state of a country quick-pick preset id (e.g. 'africa', 'europe',
 * 'asia', 'north_america', 'south_america', 'oceania', 'eu', 'nordic', etc.).
 * @param {string} presetId
 * @param {{ includeCountryPresets?: any[], excludeCountryPresets?: any[] }} filters
 * @returns {'neutral'|'include'|'exclude'}
 */
export function countryPresetStateFor(presetId, filters = {}) {
  if (
    Array.isArray(filters.includeCountryPresets) &&
    filters.includeCountryPresets.includes(presetId)
  ) {
    return GENRE_STATE.INCLUDE;
  }
  if (
    Array.isArray(filters.excludeCountryPresets) &&
    filters.excludeCountryPresets.includes(presetId)
  ) {
    return GENRE_STATE.EXCLUDE;
  }
  return GENRE_STATE.NEUTRAL;
}

/**
 * Current tri-state of the "Airing this week" schedule quick pick.
 * @param {{ airingThisWeek?: boolean, excludeAiringThisWeek?: boolean }} filters
 * @returns {'neutral'|'include'|'exclude'}
 */
export function airingStateFor(filters = {}) {
  if (filters.mediaType && filters.mediaType !== 'tv') return GENRE_STATE.NEUTRAL;
  if (filters.airingThisWeek) return GENRE_STATE.INCLUDE;
  if (filters.excludeAiringThisWeek) return GENRE_STATE.EXCLUDE;
  return GENRE_STATE.NEUTRAL;
}

/**
 * The next state for a gesture. Tap toggles include (and clears an exclude);
 * hold toggles exclude (from any state, and clears back to neutral). Exclude is
 * therefore always ONE hold away — never routed through include first.
 * @param {'neutral'|'include'|'exclude'} current
 * @param {'tap'|'hold'} gesture
 * @returns {'neutral'|'include'|'exclude'}
 */
export function reduceTriState(current, gesture) {
  if (gesture === 'tap') {
    return current === GENRE_STATE.INCLUDE || current === GENRE_STATE.EXCLUDE
      ? GENRE_STATE.NEUTRAL
      : GENRE_STATE.INCLUDE;
  }
  // hold
  return current === GENRE_STATE.EXCLUDE ? GENRE_STATE.NEUTRAL : GENRE_STATE.EXCLUDE;
}
