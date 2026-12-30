// @ts-check
import { normalizeWatchlistItem } from './watchlistModel.js';

/**
 * Zero-dependency RFC-4180 CSV parser.
 * Handles UTF-8 BOM, CRLF/LF/CR line endings, quoted fields with commas or
 * embedded newlines, and escaped double quotes (`""`).
 *
 * @param {string} csvText
 * @returns {string[][]}
 */
export function parseCsvRows(csvText) {
  if (typeof csvText !== 'string' || !csvText.length) return [];

  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  const rows = [];
  let currentRow = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(field);
      rows.push(currentRow);
      currentRow = [];
      field = '';
    } else if (ch === '\n') {
      currentRow.push(field);
      rows.push(currentRow);
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim().length > 0));
}

function normalizeHeaderName(cell) {
  return String(cell || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function buildHeaderIndex(headerRow) {
  const index = new Map();
  headerRow.forEach((cell, i) => {
    const key = normalizeHeaderName(cell);
    if (key && !index.has(key)) {
      index.set(key, i);
    }
  });
  return index;
}

function getField(row, headerIndex, candidates) {
  for (const key of candidates) {
    const col = headerIndex.get(key);
    if (col !== undefined && col < row.length) {
      const value = String(row[col] ?? '').trim();
      if (value) return value;
    }
  }
  return '';
}

function extractYear(raw) {
  if (!raw) return null;
  const match = String(raw).match(/\b((?:18|19|20)\d{2})\b/);
  return match ? match[1] : null;
}

function extractImdbId(raw) {
  if (!raw) return null;
  const match = String(raw).match(/\b(tt\d{5,})\b/i);
  return match ? match[1].toLowerCase() : null;
}

function parseMediaType(rawType, defaultType = 'movie') {
  if (!rawType) return defaultType;
  const lower = String(rawType).trim().toLowerCase();
  if (!lower) return defaultType;
  if (lower === 'tv movie' || lower === 'tvmovie') return 'movie';
  if (
    lower === 'tv' ||
    lower.includes('series') ||
    lower.includes('show') ||
    lower.includes('mini') ||
    lower.includes('tv ') ||
    lower.startsWith('tv')
  ) {
    return 'tv';
  }
  return 'movie';
}

function parseExplicitStatus(rawStatus, fallback = 'saved') {
  if (!rawStatus) return fallback;
  const lower = String(rawStatus).trim().toLowerCase();
  if (!lower) return fallback;
  if (
    lower === 'watched' ||
    lower === 'completed' ||
    lower === 'seen' ||
    lower === 'yes' ||
    lower === 'true' ||
    lower === '1'
  ) {
    return 'watched';
  }
  if (lower === 'watching' || lower === 'in progress' || lower === 'in_progress') {
    return 'watching';
  }
  if (lower === 'dropped' || lower === 'removed' || lower === 'abandoned') {
    return 'dropped';
  }
  if (
    lower === 'saved' ||
    lower === 'watchlist' ||
    lower === 'watch_next' ||
    lower === 'watch next' ||
    lower === 'plan to watch' ||
    lower === 'no' ||
    lower === 'false' ||
    lower === '0'
  ) {
    return 'saved';
  }
  return fallback;
}

function detectFormat(headerIndex) {
  if (
    (headerIndex.has('const') && (headerIndex.has('title') || headerIndex.has('original title'))) ||
    (headerIndex.has('title type') && headerIndex.has('imdb rating'))
  ) {
    return 'imdb';
  }

  if (
    headerIndex.has('letterboxd uri') ||
    (headerIndex.has('name') &&
      headerIndex.has('year') &&
      (headerIndex.has('date') ||
        headerIndex.has('watched date') ||
        headerIndex.has('rating') ||
        headerIndex.has('rewatch') ||
        headerIndex.has('position')))
  ) {
    return 'letterboxd';
  }

  return 'generic';
}

function findHeaderRowIndex(rows) {
  const maxScan = Math.min(rows.length, 6);
  for (let i = 0; i < maxScan; i += 1) {
    const idx = buildHeaderIndex(rows[i]);
    const format = detectFormat(idx);
    if (format === 'imdb' || format === 'letterboxd') {
      return i;
    }
  }
  for (let i = 0; i < maxScan; i += 1) {
    const idx = buildHeaderIndex(rows[i]);
    if (
      idx.has('title') ||
      idx.has('name') ||
      idx.has('film') ||
      idx.has('movie') ||
      idx.has('show')
    ) {
      return i;
    }
  }
  return 0;
}

/**
 * Parses an exported IMDb, Letterboxd, or generic CSV string into normalized
 * media rows ready for TMDB matching and watchlist merging.
 *
 * @param {string} csvText
 * @param {{ fileName?: string }} [options]
 * @returns {{
 *   format: 'imdb' | 'letterboxd' | 'generic',
 *   items: Array<{
 *     title: string,
 *     year: string | null,
 *     imdbId: string | null,
 *     mediaType: 'movie' | 'tv',
 *     status: 'saved' | 'watching' | 'watched' | 'dropped',
 *   }>
 * }}
 */
export function parseMediaCsv(csvText, options = {}) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { format: 'generic', items: [] };
  }

  const headerRowIndex = findHeaderRowIndex(rows);
  const headerRow = rows[headerRowIndex];
  const headerIndex = buildHeaderIndex(headerRow);
  const format = detectFormat(headerIndex);
  const fileName = typeof options?.fileName === 'string' ? options.fileName : '';

  const isLetterboxdWatchedDefault =
    format === 'letterboxd' &&
    (headerIndex.has('watched date') ||
      headerIndex.has('rating') ||
      headerIndex.has('rewatch') ||
      /\b(watched|diary|ratings)\b/i.test(fileName));

  const items = [];

  for (let r = headerRowIndex + 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length === 0) continue;

    let title = '';
    let year = null;
    let imdbId = null;
    let mediaType = 'movie';
    let status = 'saved';

    if (format === 'imdb') {
      title = getField(row, headerIndex, ['title', 'original title', 'name']);
      year = extractYear(getField(row, headerIndex, ['year', 'release date']));
      imdbId = extractImdbId(getField(row, headerIndex, ['const', 'imdb id', 'url']));
      mediaType = parseMediaType(
        getField(row, headerIndex, ['title type', 'type', 'media type']),
        'movie',
      );
      const yourRating = getField(row, headerIndex, ['your rating', 'date rated']);
      const explicitStatus = getField(row, headerIndex, ['status', 'watched']);
      status = explicitStatus
        ? parseExplicitStatus(explicitStatus, yourRating ? 'watched' : 'saved')
        : yourRating
          ? 'watched'
          : 'saved';
    } else if (format === 'letterboxd') {
      title = getField(row, headerIndex, ['name', 'title']);
      year = extractYear(getField(row, headerIndex, ['year', 'release year']));
      imdbId = extractImdbId(getField(row, headerIndex, ['imdb id', 'imdb_id', 'const']));
      mediaType = parseMediaType(
        getField(row, headerIndex, ['type', 'media type', 'title type']),
        'movie',
      );
      const watchedSignal = getField(row, headerIndex, ['watched date', 'rating', 'rewatch']);
      const explicitStatus = getField(row, headerIndex, ['status', 'watched']);
      const defaultLbStatus =
        isLetterboxdWatchedDefault || Boolean(watchedSignal) ? 'watched' : 'saved';
      status = explicitStatus
        ? parseExplicitStatus(explicitStatus, defaultLbStatus)
        : defaultLbStatus;
    } else {
      title = getField(row, headerIndex, ['title', 'name', 'film', 'movie', 'show']);
      year = extractYear(getField(row, headerIndex, ['year', 'release year', 'release_year', 'released']));
      imdbId = extractImdbId(
        getField(row, headerIndex, ['imdbid', 'imdb_id', 'imdb id', 'imdb', 'const', 'url']),
      );
      mediaType = parseMediaType(
        getField(row, headerIndex, ['mediatype', 'media_type', 'media type', 'type', 'title type', 'kind']),
        'movie',
      );
      const explicitStatus = getField(row, headerIndex, ['status', 'watched', 'state']);
      status = parseExplicitStatus(explicitStatus, 'saved');
    }

    if (!title) continue;

    items.push({
      title,
      year,
      imdbId,
      mediaType,
      status,
    });
  }

  return { format, items };
}

function normalizeTitleForMatch(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Picks the best TMDB media candidate for a parsed CSV item.
 *
 * @param {{ title: string, year?: string | null, mediaType?: 'movie' | 'tv' }} csvItem
 * @param {Array<any>} candidates
 */
export function pickBestTmdbMatch(csvItem, candidates = []) {
  const mediaCandidates = (Array.isArray(candidates) ? candidates : []).filter(
    (c) =>
      c &&
      c.tmdbId != null &&
      (c.mediaType === 'movie' || c.mediaType === 'tv') &&
      c.resultType !== 'person',
  );
  if (mediaCandidates.length === 0) return null;

  const targetTitle = normalizeTitleForMatch(csvItem?.title);
  const targetYear = csvItem?.year ? Number(csvItem.year) : null;
  const targetType = csvItem?.mediaType || 'movie';

  let best = null;
  let bestScore = -Infinity;

  for (let i = 0; i < mediaCandidates.length; i += 1) {
    const candidate = mediaCandidates[i];
    let score = 0;

    if (candidate.mediaType === targetType) score += 40;

    const candidateTitle = normalizeTitleForMatch(candidate.title);
    if (candidateTitle && candidateTitle === targetTitle) {
      score += 35;
    } else if (
      candidateTitle &&
      targetTitle &&
      (candidateTitle.includes(targetTitle) || targetTitle.includes(candidateTitle))
    ) {
      score += 15;
    }

    const candidateYear = candidate.year && /^\d{4}$/.test(String(candidate.year))
      ? Number(candidate.year)
      : null;
    if (targetYear && candidateYear) {
      const diff = Math.abs(targetYear - candidateYear);
      if (diff === 0) score += 30;
      else if (diff === 1) score += 15;
      else if (diff > 3) score -= 15;
    }

    // Small tie-breaker favoring TMDB's own rank order
    score -= i * 0.5;

    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

/**
 * Converts a matched TMDB candidate + parsed CSV entry into a normalized
 * WatchlistItem ready to pass to `mergeWatchlistsNoDuplicates`.
 */
export function buildWatchlistItemFromCsvMatch(csvItem, tmdbMatch, format = 'generic') {
  if (!tmdbMatch || tmdbMatch.tmdbId == null) return null;
  const status = csvItem?.status || 'saved';
  const isWatched = status === 'watched';
  const sourceLabel =
    format === 'imdb'
      ? 'IMDb CSV'
      : format === 'letterboxd'
        ? 'Letterboxd CSV'
        : 'CSV Import';

  return normalizeWatchlistItem({
    ...tmdbMatch,
    status,
    watchlistCategoryId: isWatched ? 'watched' : 'watch_next',
    collectionIds: isWatched ? ['watched'] : ['watch_next'],
    ...(csvItem?.imdbId ? { imdbId: csvItem.imdbId } : {}),
    source: sourceLabel,
  });
}
