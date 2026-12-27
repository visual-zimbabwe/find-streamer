// @ts-check

/**
 * @typedef {'w92'|'w154'|'w185'|'w300'|'w342'|'w500'|'h632'|'w780'|'w1280'|'original'} TmdbImageSize
 */

/**
 * High-DPI TMDB size presets tuned for flagship Android displays (3x–4x density,
 * 1080px–1440px wide) to avoid blurry upscaling without blowing bitmap memory.
 */
export const TMDB_IMAGE_PRESETS = Object.freeze({
  placeholder: 'w92',
  posterThumb: 'w342',
  posterRail: 'w500',
  posterGrid: 'w780',
  posterHero: 'w780',
  backdropCard: 'w780',
  backdropBanner: 'w1280',
  backdropHero: 'w1280',
  profileAvatar: 'w185',
  profileCard: 'h632',
  logoInline: 'w500',
  logoHero: 'w500',
});

/**
 * Re-point a TMDb image URL at a different rendition.
 *
 * Every mapper in `tmdb.js` bakes `w500` into `posterUrl` because that is the
 * right size for the 2-column grid. It is the wrong size everywhere else: the
 * live search grid draws the same poster at roughly a third of the width, and
 * the Top Match card draws it at nearly double. Rewriting the path costs
 * nothing and keeps a single poster field on the model.
 *
 * Anything that isn't a TMDb image path is returned untouched, so callers can
 * pass through Wikidata/Commons art and local fallbacks without checking first.
 *
 * @param {string | null | undefined} url
 * @param {TmdbImageSize} size
 * @returns {string | null}
 */
export function tmdbImageAtSize(url, size) {
  if (!url) return null;
  return url.replace(/(https:\/\/image\.tmdb\.org\/t\/p\/)(w\d+|h\d+|original)(\/)/, `$1${size}$3`);
}

/**
 * Select a high-DPI poster rendition for the target display surface.
 * @param {string | null | undefined} url
 * @param {'thumb'|'rail'|'grid'|'hero'} [variant='grid']
 * @returns {string | null}
 */
export function tmdbPosterUrl(url, variant = 'grid') {
  const size =
    variant === 'hero'
      ? TMDB_IMAGE_PRESETS.posterHero
      : variant === 'thumb'
        ? TMDB_IMAGE_PRESETS.posterThumb
        : variant === 'rail'
          ? TMDB_IMAGE_PRESETS.posterRail
          : TMDB_IMAGE_PRESETS.posterGrid;
  return tmdbImageAtSize(url, size);
}

/**
 * Select a high-DPI backdrop rendition for the target display surface.
 * @param {string | null | undefined} url
 * @param {'card'|'banner'|'hero'} [variant='hero']
 * @returns {string | null}
 */
export function tmdbBackdropUrl(url, variant = 'hero') {
  const size =
    variant === 'card'
      ? TMDB_IMAGE_PRESETS.backdropCard
      : variant === 'banner'
        ? TMDB_IMAGE_PRESETS.backdropBanner
        : TMDB_IMAGE_PRESETS.backdropHero;
  return tmdbImageAtSize(url, size);
}

/**
 * Select a high-DPI profile photo rendition.
 * @param {string | null | undefined} url
 * @param {'avatar'|'card'} [variant='card']
 * @returns {string | null}
 */
export function tmdbProfileUrl(url, variant = 'card') {
  const size =
    variant === 'avatar' ? TMDB_IMAGE_PRESETS.profileAvatar : TMDB_IMAGE_PRESETS.profileCard;
  return tmdbImageAtSize(url, size);
}

/**
 * Select a crisp logo rendition. Uses `w500` PNGs for fast decode and crisp
 * rendering on mobile displays without pulling multi-MB `original` assets.
 * @param {string | null | undefined} url
 * @param {'inline'|'hero'} [variant='hero']
 * @returns {string | null}
 */
export function tmdbLogoUrl(url, variant = 'hero') {
  const size = variant === 'inline' ? TMDB_IMAGE_PRESETS.logoInline : TMDB_IMAGE_PRESETS.logoHero;
  return tmdbImageAtSize(url, size);
}

/**
 * Tiny `w92` rendition suitable for fast color extraction or low-res placeholders.
 * @param {string | null | undefined} url
 * @returns {string | null}
 */
export function tmdbPlaceholderUrl(url) {
  return tmdbImageAtSize(url, TMDB_IMAGE_PRESETS.placeholder);
}
