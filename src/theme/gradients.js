// @ts-check
/**
 * Shared selection, scrim, and accent gradient helpers for Trova.
 *
 * Pure JS (no React Native imports) so it can be unit-tested directly in Node
 * and consumed by Home, Discover, Bottom Sheets, and Detail screens with
 * `expo-linear-gradient`.
 */

const GOLD_ACCENT = '#D4A853';

/** Parse #RGB or #RRGGBB into { r, g, b } (0–255). */
export function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return null;
  const trimmed = hex.trim();
  if (!trimmed.startsWith('#')) return null;
  const clean = trimmed.slice(1);
  if (!/^[0-9a-fA-F]+$/.test(clean)) return null;
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (clean.length === 6) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

/** Convert { r, g, b } (0–255) to #rrggbb. */
export function rgbToHex({ r, g, b }) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

/** Convert { r, g, b } (0–255) to { h (0–360), s (0–1), l (0–1) }. */
export function rgbToHsl({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h, s, l };
}

/** Convert { h (0–360), s (0–1), l (0–1) } to { r, g, b } (0–255). */
export function hslToRgb({ h, s, l }) {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));
  if (sn === 0) {
    const v = Math.round(ln * 255);
    return { r: v, g: v, b: v };
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue2rgb = (t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return {
    r: Math.round(hue2rgb(hn + 1 / 3) * 255),
    g: Math.round(hue2rgb(hn) * 255),
    b: Math.round(hue2rgb(hn - 1 / 3) * 255),
  };
}

/** Convert a hex color to rgba(r, g, b, alpha). */
export function hexWithAlpha(hex, alpha) {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(4, 3, 1, ${alpha})`;
  const a = Math.max(0, Math.min(1, Number(alpha) || 0));
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Number(a.toFixed(3))})`;
}

/** Relative luminance per WCAG 2.1. */
export function relativeLuminance(rgb) {
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

/** WCAG 2.1 contrast ratio between two hex colors. */
export function contrastRatioHex(hexA, hexB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return 1;
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * Signature champagne-to-burnished-gold gradient for solid active pills,
 * primary CTAs, and selected media tabs.
 */
export const SELECTION_GRADIENT = Object.freeze({
  colors: Object.freeze(['#E6C16E', '#D4A853', '#B5862F']),
  locations: Object.freeze([0, 0.55, 1]),
  start: Object.freeze({ x: 0, y: 0 }),
  end: Object.freeze({ x: 1, y: 1 }),
  textColor: '#140E03',
  borderColor: 'rgba(230, 193, 110, 0.65)',
});

/**
 * Rich tonal gold wash for full-width selected sheet rows and list items where
 * a solid gold fill would be overpowering. Keeps warm-white text at >12:1 contrast.
 */
export const SELECTION_SUBTLE_GRADIENT = Object.freeze({
  colors: Object.freeze([
    'rgba(226, 184, 98, 0.30)',
    'rgba(212, 168, 83, 0.16)',
    'rgba(181, 134, 47, 0.06)',
  ]),
  locations: Object.freeze([0, 0.55, 1]),
  start: Object.freeze({ x: 0, y: 0 }),
  end: Object.freeze({ x: 1, y: 0.6 }),
  textColor: '#FEFBF6',
  borderColor: 'rgba(230, 193, 110, 0.55)',
});

/**
 * Refined crimson-velvet gradient for tri-state excluded filters.
 */
export const EXCLUDE_GRADIENT = Object.freeze({
  colors: Object.freeze([
    'rgba(255, 75, 64, 0.32)',
    'rgba(204, 44, 36, 0.18)',
    'rgba(140, 24, 20, 0.07)',
  ]),
  locations: Object.freeze([0, 0.55, 1]),
  start: Object.freeze({ x: 0, y: 0 }),
  end: Object.freeze({ x: 1, y: 1 }),
  textColor: '#FFE8E6',
  borderColor: 'rgba(255, 96, 86, 0.55)',
});

/**
 * Build a hue-preserving, WCAG-legible selection gradient from any hex accent
 * (defaults to Trova gold). Never produces muddy grey/brown stops.
 *
 * @param {string | null | undefined} accentHex
 * @param {{ variant?: 'solid' | 'subtle' }} [options]
 */
export function buildSelectionGradient(accentHex, { variant = 'solid' } = {}) {
  const rgb = hexToRgb(accentHex || GOLD_ACCENT);
  if (!rgb) {
    return variant === 'subtle' ? SELECTION_SUBTLE_GRADIENT : SELECTION_GRADIENT;
  }

  const hsl = rgbToHsl(rgb);
  const sat = Math.max(0.32, Math.min(0.85, hsl.s || 0.55));

  if (variant === 'subtle') {
    const lightStop = rgbToHex(hslToRgb({ h: hsl.h, s: sat, l: Math.min(0.68, Math.max(0.52, hsl.l + 0.08)) }));
    const midStop = rgbToHex(hslToRgb({ h: hsl.h, s: sat, l: Math.min(0.58, Math.max(0.42, hsl.l)) }));
    const deepStop = rgbToHex(hslToRgb({ h: hsl.h, s: sat * 0.85, l: Math.max(0.28, hsl.l - 0.12) }));
    return {
      colors: [hexWithAlpha(lightStop, 0.32), hexWithAlpha(midStop, 0.16), hexWithAlpha(deepStop, 0.06)],
      locations: [0, 0.55, 1],
      start: { x: 0, y: 0 },
      end: { x: 1, y: 0.6 },
      textColor: '#FEFBF6',
      borderColor: hexWithAlpha(lightStop, 0.55),
    };
  }

  const hi = rgbToHex(hslToRgb({ h: hsl.h, s: Math.min(0.82, sat + 0.06), l: Math.min(0.74, Math.max(0.58, hsl.l + 0.09)) }));
  const mid = rgbToHex(hslToRgb({ h: hsl.h, s: sat, l: Math.min(0.62, Math.max(0.46, hsl.l)) }));
  const lo = rgbToHex(hslToRgb({ h: hsl.h, s: Math.min(0.85, sat + 0.04), l: Math.max(0.34, hsl.l - 0.1) }));

  const darkInk = '#140E03';
  const lightInk = '#FEFBF6';
  const textColor =
    contrastRatioHex(mid, darkInk) >= contrastRatioHex(mid, lightInk) ? darkInk : lightInk;

  return {
    colors: [hi, mid, lo],
    locations: [0, 0.55, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
    textColor,
    borderColor: hexWithAlpha(hi, 0.65),
  };
}

/**
 * Build a smooth 5-stop cubic-eased scrim over hero artwork or cards to prevent
 * banding and keep overlaid typography effortlessly legible.
 *
 * @param {string | null | undefined} baseHex
 * @param {{ direction?: 'bottom' | 'top', strength?: 'hero' | 'card' }} [options]
 */
export function buildCinemaScrim(baseHex, { direction = 'bottom', strength = 'hero' } = {}) {
  const hex = hexToRgb(baseHex) ? baseHex : '#040301';

  if (direction === 'top') {
    const peak = strength === 'hero' ? 0.52 : 0.4;
    return {
      colors: [
        hexWithAlpha(hex, peak),
        hexWithAlpha(hex, peak * 0.55),
        hexWithAlpha(hex, peak * 0.18),
        'transparent',
      ],
      locations: [0, 0.35, 0.7, 1],
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
    };
  }

  if (strength === 'card') {
    return {
      colors: [
        'transparent',
        hexWithAlpha(hex, 0.14),
        hexWithAlpha(hex, 0.48),
        hexWithAlpha(hex, 0.84),
        hexWithAlpha(hex, 0.96),
      ],
      locations: [0, 0.25, 0.54, 0.82, 1],
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
    };
  }

  // Hero bottom scrim: gentle fade into solid canvas with zero harsh knee.
  return {
    colors: [
      'transparent',
      hexWithAlpha(hex, 0.16),
      hexWithAlpha(hex, 0.54),
      hexWithAlpha(hex, 0.88),
      hex,
    ],
    locations: [0, 0.22, 0.5, 0.78, 1],
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
  };
}
