import React, { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../theme/ThemeProvider';

const PREFETCH_TRACK_MAX = 400;
const _prefetchedUris = new Set();
const LOW_RES_TMDB_PLACEHOLDER_RE = /^https:\/\/image\.tmdb\.org\/t\/p\/w92\//;

/**
 * Prefetch one or more image URIs into expo-image's cache with bounded session
 * deduplication so callers never spam native prefetch queues.
 *
 * Defaults to `'disk'` rather than `'memory-disk'`: on Android/Glide, memory
 * prefetching decodes at `SIZE_ORIGINAL` which bloats the GPU texture cache
 * and still misses Glide's view-sized memory cache key when the card mounts.
 * Disk prefetching eliminates network latency with zero GPU texture bloat.
 *
 * @param {string | Array<string | null | undefined>} uris
 * @param {'disk' | 'memory-disk' | 'memory'} [cachePolicy='disk']
 */
export function prefetchMediaArtwork(uris, cachePolicy = 'disk') {
  const list = Array.isArray(uris) ? uris : [uris];
  const pending = [];
  for (const uri of list) {
    if (!uri || typeof uri !== 'string' || _prefetchedUris.has(uri)) continue;
    _prefetchedUris.add(uri);
    pending.push(uri);
    if (_prefetchedUris.size > PREFETCH_TRACK_MAX) {
      const oldest = _prefetchedUris.values().next().value;
      if (oldest !== undefined) _prefetchedUris.delete(oldest);
    }
  }
  if (!pending.length) return Promise.resolve(false);
  return Image.prefetch(pending, cachePolicy).catch(() => false);
}

/**
 * Release decoded bitmaps from expo-image's in-memory cache and reset session
 * prefetch tracking to cap native heap / graphics memory footprint.
 */
export function clearArtworkMemoryCache() {
  _prefetchedUris.clear();
  if (typeof Image.clearMemoryCache === 'function') {
    return Image.clearMemoryCache().catch(() => false);
  }
  return Promise.resolve(false);
}

export const MediaArtwork = memo(function MediaArtwork({
  uri,
  style,
  resizeMode = 'cover',
  icon = 'image-outline',
  accessibilityLabel,
  title,
  compactFallback = false,
  instant = false,
  priority = 'normal',
  /**
   * Artwork to hold the frame while `uri` loads — normally a URL the app has
   * already decoded elsewhere. The detail hero prefers a clean textless still
   * chosen from `images.backdrops`, which is by definition a cache miss, so
   * without this the hero sat black for a measured 800ms after the rest of the
   * page had painted while the poster from the tapped row went unused.
   */
  placeholder = null,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const [failedUri, setFailedUri] = useState(null);
  const shouldLoadImage = Boolean(uri) && failedUri !== uri;

  useEffect(() => {
    if (!uri) {
      setFailedUri(null);
      return;
    }
    // If the URI changes, reset failure state to attempt loading the new image
    if (uri !== failedUri) {
      setFailedUri(null);
    }
  }, [uri]);

  useEffect(() => {
    if (failedUri) {
      // Retry loading the image after a 7-second delay to handle transient network hiccups
      const timer = setTimeout(() => {
        setFailedUri(null);
      }, 7000);
      return () => clearTimeout(timer);
    }
  }, [failedUri]);

  if (shouldLoadImage) {
    // Skip uncached TMDB `w92` remote placeholders: on high-DPI phones (560dpi)
    // they upscale 6x, look blurry, and double every card's Glide decode count.
    // Real already-decoded placeholders (e.g. a tapped card's `w500` poster held
    // while the Detail hero backdrop loads) are preserved.
    const effectivePlaceholder =
      placeholder &&
      placeholder !== uri &&
      !LOW_RES_TMDB_PLACEHOLDER_RE.test(placeholder)
        ? placeholder
        : undefined;
    const fit =
      resizeMode === 'stretch' ? 'fill' : resizeMode === 'center' ? 'none' : resizeMode;

    return (
      <Image
        source={uri}
        style={[{ backgroundColor: colors.surfaceContainerLow }, style]}
        contentFit={fit}
        placeholder={effectivePlaceholder}
        placeholderContentFit={fit}
        transition={instant ? 0 : 180}
        cachePolicy="memory-disk"
        allowDownscaling
        priority={priority}
        recyclingKey={uri}
        onError={() => setFailedUri(uri)}
        accessible={Boolean(accessibilityLabel)}
        accessibilityLabel={accessibilityLabel}
      />
    );
  }

  const fallbackTitle =
    title ||
    accessibilityLabel?.replace(/\s+(poster|artwork|profile photo)$/i, '') ||
    'Find Streamer';

  return (
    <View
      style={[style, styles.fallback, { backgroundColor: colors.surfaceContainerHighest }]}
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel || 'Artwork unavailable'}
    >
      <LinearGradient
        colors={[colors.surfaceContainerHighest, colors.surfaceContainerHigh, colors.background]}
        style={StyleSheet.absoluteFill}
      />
      <View
        style={[
          compactFallback ? styles.compactMark : styles.mark,
          { borderColor: colors.primary + '66', backgroundColor: colors.primary + '18' },
        ]}
      >
        <Ionicons name={icon} size={compactFallback ? 18 : 28} color={colors.primary} />
      </View>
      {!compactFallback && (
        <Text
          style={[styles.title, { color: colors.onSurface, ...typography.labelSm }]}
          numberOfLines={3}
          adjustsFontSizeToFit
          minimumFontScale={0.72}
        >
          {fallbackTitle}
        </Text>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    padding: 12,
  },
  mark: {
    alignItems: 'center',
    borderRadius: 28,
    borderWidth: 1,
    height: 56,
    justifyContent: 'center',
    marginBottom: 12,
    width: 56,
  },
  compactMark: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  title: {
    fontWeight: '900',
    letterSpacing: 0.7,
    textAlign: 'center',
  },
});
