/**
 * usePosterTheme
 *
 * Extracts a dominant color palette from a movie / TV-show poster and
 * derives a complete, contrast-safe UI palette that can be used to override
 * the global theme inside the ResultView detail screen.
 *
 * Returns `null` while the palette is loading / unavailable so callers can
 * gracefully fall back to the base theme colors.
 */

import { useState, useEffect, useRef } from 'react';
import { getColors } from 'react-native-image-colors';
import { tmdbPlaceholderUrl } from './tmdbImages';
import {
  buildSelectionGradient,
  contrastRatioHex,
  hexToRgb,
  hexWithAlpha,
  hslToRgb,
  relativeLuminance,
  rgbToHex,
  rgbToHsl,
} from '../theme/gradients';

// ─── Helpers ────────────────────────────────────────────────────────────────

const FALLBACK_CINEMA_GOLD = '#D4A853';

/** Returns '#FEFBF6' or '#140E03' — whichever is more readable on `bgHex`. */
function bestTextColor(bgHex) {
  const onLight = contrastRatioHex('#FEFBF6', bgHex);
  const onDark = contrastRatioHex('#140E03', bgHex);
  return onLight >= onDark ? '#FEFBF6' : '#140E03';
}

/** Darken a hex color by `amount` (0–1). */
function darken(hex, amount) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const factor = 1 - Math.max(0, Math.min(1, amount));
  return rgbToHex({ r: rgb.r * factor, g: rgb.g * factor, b: rgb.b * factor });
}

/**
 * Given raw color results from react-native-image-colors, pick the richest
 * editorial accent color. Rejects muddy/desaturated greys and browns so
 * monochrome posters cleanly fall back to Trova cinema gold.
 */
function pickAccent(colorResult) {
  if (!colorResult) return null;

  const candidates = [
    colorResult.vibrant,
    colorResult.lightVibrant,
    colorResult.darkVibrant,
    colorResult.primary, // iOS
    colorResult.dominant,
    colorResult.muted,
  ].filter(Boolean);

  const scored = candidates.map((hex) => {
    const rgb = hexToRgb(hex);
    if (!rgb) return { hex, score: -1, sat: 0 };
    const hsl = rgbToHsl(rgb);
    const lum = relativeLuminance(rgb);
    // Reject near-grey / muddy low-saturation tones
    const satScore = hsl.s < 0.16 ? -0.5 : hsl.s * 1.35;
    // Prefer mid-luminance tones (0.18–0.55) that read vividly on dark cinema canvases
    const lumPenalty = Math.abs(lum - 0.32) * 0.9;
    return { hex, score: satScore - lumPenalty, sat: hsl.s };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.sat < 0.16) return FALLBACK_CINEMA_GOLD;
  return best.hex;
}

function pickMeshColors(accentHex, colorResult) {
  const accentRgb = hexToRgb(accentHex);
  const accentHsl = accentRgb ? rgbToHsl(accentRgb) : { h: 40, s: 0.6, l: 0.55 };

  // Hue-harmonized editorial stops instead of raw muddy muted swatches
  const vibrant = rgbToHex(
    hslToRgb({ h: accentHsl.h, s: Math.min(0.72, Math.max(0.35, accentHsl.s)), l: 0.42 }),
  );
  const analogous = rgbToHex(
    hslToRgb({ h: accentHsl.h + 24, s: Math.min(0.62, Math.max(0.28, accentHsl.s * 0.85)), l: 0.32 }),
  );
  const deep = rgbToHex(
    hslToRgb({ h: accentHsl.h - 14, s: Math.min(0.45, Math.max(0.18, accentHsl.s * 0.6)), l: 0.14 }),
  );
  const baseDark =
    colorResult?.darkMuted || colorResult?.darkVibrant || rgbToHex(hslToRgb({ h: accentHsl.h, s: 0.25, l: 0.08 }));

  return [vibrant, analogous, deep, darken(baseDark, 0.45)];
}

/**
 * Build the full posterTheme palette from an accent hex color.
 * Preserves the poster's hue in a deep cinema-black canvas (never muddy brown/grey)
 * and enforces >= 4.5:1 WCAG AA contrast for primary accents and >= 12:1 for body text.
 */
function buildPalette(accentHex, colorResult) {
  if (!accentHex) return null;

  const accentRgb = hexToRgb(accentHex);
  const baseCandidate =
    colorResult?.darkMuted || colorResult?.background || colorResult?.darkVibrant || accentHex;
  const baseRgb = hexToRgb(baseCandidate) || accentRgb;
  const baseHsl = baseRgb ? rgbToHsl(baseRgb) : { h: 40, s: 0.25, l: 0.05 };

  // Deep hue-tinted cinema-black canvas (L=0.045, capped saturation <= 0.30)
  const bgHue = baseHsl.s >= 0.12 ? baseHsl.h : accentRgb ? rgbToHsl(accentRgb).h : 40;
  const bgSat = Math.min(0.3, Math.max(0.12, baseHsl.s * 0.55));
  const bg = rgbToHex(hslToRgb({ h: bgHue, s: bgSat, l: 0.045 }));
  const surface = rgbToHex(hslToRgb({ h: bgHue, s: bgSat * 0.9, l: 0.075 }));
  const surfaceContainer = rgbToHex(hslToRgb({ h: bgHue, s: bgSat * 0.85, l: 0.105 }));
  const surfaceHigh = rgbToHex(hslToRgb({ h: bgHue, s: bgSat * 0.8, l: 0.135 }));
  const surfaceHighest = rgbToHex(hslToRgb({ h: bgHue, s: bgSat * 0.75, l: 0.175 }));

  // Ensure the accent passes WCAG AA (>= 4.5:1) against the deep cinema canvas
  let primary = accentHex;
  if (accentRgb) {
    const aHsl = rgbToHsl(accentRgb);
    let l = Math.max(0.46, Math.min(0.76, aHsl.l));
    const s = Math.max(0.38, Math.min(0.82, aHsl.s));
    primary = rgbToHex(hslToRgb({ h: aHsl.h, s, l }));
    let iterations = 0;
    while (contrastRatioHex(bg, primary) < 4.5 && l < 0.84 && iterations < 10) {
      l = Math.min(0.84, l + 0.04);
      primary = rgbToHex(hslToRgb({ h: aHsl.h, s, l }));
      iterations += 1;
    }
  }

  const onPrimary = bestTextColor(primary);
  const onSurface = '#F7F4EE';
  const onSurfaceVariant = hexWithAlpha(onSurface, 0.72);
  const outlineVariant = hexWithAlpha(onSurface, 0.16);
  const glass = hexWithAlpha(surface, 0.9);
  const meshColors = pickMeshColors(primary, colorResult);
  const selectionGradient = buildSelectionGradient(primary, { variant: 'solid' });

  return {
    background: bg,
    surface,
    surfaceContainerLow: surface,
    surfaceContainer,
    surfaceContainerHigh: surfaceHigh,
    surfaceContainerHighest: surfaceHighest,
    primary,
    primaryDim: darken(primary, 0.14),
    primaryContainer: hexWithAlpha(primary, 0.18),
    onPrimary,
    onSurface,
    onSurfaceVariant,
    outlineVariant,
    error: '#ff6e84',
    white: '#FEFBF6',
    black: '#010000',
    glass,
    meshColors,
    selectionGradient,
    // Keep original accent for hero scrim reference
    _accentHex: accentHex,
  };
}

// ─── Hook ───────────────────────────────────────────────────────────────────

const PALETTE_CACHE_MAX = 100;
const cache = new Map(); // bounded LRU palette cache keyed by URL

function rememberPalette(key, built) {
  cache.delete(key);
  cache.set(key, built);
  while (cache.size > PALETTE_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export function usePosterTheme(posterUrl) {
  const sampleUrl = posterUrl ? tmdbPlaceholderUrl(posterUrl) || posterUrl : null;
  const cachedPalette = sampleUrl && cache.has(sampleUrl) ? cache.get(sampleUrl) : null;
  const [resolved, setResolved] = useState(() =>
    cachedPalette ? { key: sampleUrl, palette: cachedPalette } : { key: null, palette: null },
  );
  const [loading, setLoading] = useState(false);
  const abortRef = useRef(false);

  useEffect(() => {
    if (!sampleUrl) return undefined;

    if (cache.has(sampleUrl)) {
      return undefined;
    }

    abortRef.current = false;
    let active = true;

    (async () => {
      if (active) setLoading(true);
      try {
        // Sample the tiny w92 rendition (~3KB) instead of full w500 (~80KB):
        // palette extraction is ~10x faster and uses ~30x less bitmap RAM.
        const result = await getColors(sampleUrl, {
          fallback: '#1a1a2e',
          cache: true,
          key: sampleUrl,
          quality: 'low', // faster on Android
          pixelSpacing: 5,
        });

        if (abortRef.current || !active) return;

        const accent = pickAccent(result);
        const built = buildPalette(accent, result);

        if (built) {
          rememberPalette(sampleUrl, built);
          setResolved({ key: sampleUrl, palette: built });
        }
      } catch {
        // Silently fall back to base theme
      } finally {
        if (!abortRef.current && active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      abortRef.current = true;
    };
  }, [sampleUrl]);

  const palette = !sampleUrl
    ? null
    : cachedPalette || (resolved.key === sampleUrl ? resolved.palette : null);

  return { palette, loading: Boolean(sampleUrl && !palette && loading) };
}
