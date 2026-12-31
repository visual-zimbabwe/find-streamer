/**
 * Presentation helpers for the detail screen's title metadata.
 *
 * Two jobs, both pulled out of ResultView so they can be unit-tested:
 *
 *  - `spokenRuntime` turns the compact "2h 28m" pill into something a screen
 *    reader says as words. The pills are decorative `View`s, so without an
 *    explicit label TalkBack reads the raw glyphs.
 *  - `buildTitleDetailRows` shapes the Wikidata origin fields into label/value
 *    rows. These used to be the last two pills in the hero's horizontal
 *    scroller, where measurement put the country pill fully off-screen on 58%
 *    of titles; down-page they get a full-width line each.
 */

/**
 * Pre-`scaleFont` size for the collapsed sticky-bar title, tiered by length.
 *
 * The bar gives the title 216dp after the back button, the share/bookmark pair
 * and 8dp of clearance from the back circle. Measured against 100 popular TMDb
 * titles with the shipped `Manrope_700Bold` advances, a flat 18 (→17dp on a
 * 384dp screen) clips 21 of them; one step down to 15 (→14dp) takes that to 14,
 * and most of the rest are titles like "Secret Mission - Undercover Agents Never
 * Back Down!" that clip at any legible size. A third tier at 13dp only rescued
 * three more, which is not worth a 13dp top-bar title.
 *
 * Deterministic tiers rather than `adjustsFontSizeToFit` for the same reason the
 * hero title uses them: RN-Android under-measures custom-font text width.
 */
export function stickyTitleFontSize(title) {
  return (title || '').length <= 20 ? 18 : 15;
}

/** "2h 28m" is fine to read but terrible to hear — say it in words instead. */
export function spokenRuntime(minutes) {
  const total = Number(minutes);
  if (!Number.isFinite(total) || total <= 0) return null;

  const hours = Math.floor(total / 60);
  const mins = Math.round(total % 60);
  const parts = [];
  if (hours) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  if (mins) parts.push(`${mins} ${mins === 1 ? 'minute' : 'minutes'}`);
  return parts.join(' ');
}

/** Non-empty, de-duplicated, order-preserving. Wikidata repeats values freely. */
function cleanList(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const out = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * Rows for the Details section. Returns [] when there's nothing to say, which
 * is the caller's signal to render no section at all rather than an empty one.
 *
 * Accepts optional `extra` (e.g. `{ productionCountries: result.productionCountries }`)
 * to append a separate third row for TMDB production countries without merging
 * them into the Wikidata origin-country row.
 */
export function buildTitleDetailRows(wikiData, extra = {}) {
  const languages = cleanList(wikiData?.languages);
  const countries = cleanList(wikiData?.countries);
  const productionCountries = cleanList(
    extra?.productionCountries ?? wikiData?.productionCountries,
  );

  const rows = [];
  if (languages.length) {
    rows.push({
      key: 'language',
      label: languages.length === 1 ? 'Language' : 'Languages',
      value: languages.join(', '),
    });
  }
  if (countries.length) {
    rows.push({
      key: 'country',
      label: countries.length === 1 ? 'Country' : 'Countries',
      value: countries.join(', '),
    });
  }
  if (productionCountries.length) {
    rows.push({
      key: 'productionCountry',
      label: productionCountries.length === 1 ? 'Production Country' : 'Production Countries',
      value: productionCountries.join(', '),
    });
  }
  return rows;
}

/**
 * Tab configuration for ResultView.
 * 'Where to Watch' is always present as the primary tab.
 * 'Seasons' is conditionally present for TV series with season details.
 * 'Cast', 'More Like This', and 'Details' provide focused, Netflix-grade content sections.
 */
export function buildDetailTabs({ hasSeasonDetails = false } = {}) {
  const tabs = [{ id: 'watch', label: 'Where to Watch' }];
  if (hasSeasonDetails) {
    tabs.push({ id: 'seasons', label: 'Seasons' });
  }
  tabs.push({ id: 'cast', label: 'Cast' });
  tabs.push({ id: 'similar', label: 'More Like This' });
  tabs.push({ id: 'details', label: 'Details' });
  return tabs;
}

