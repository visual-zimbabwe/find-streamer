// @ts-check
import {
  classifyHealth,
  extractHashFromMagnet,
  isArchiveRelease,
  isDeadOrArchiveStream,
  normalizeInfoHash,
  verifyAndEnrichSwarms,
} from './swarmHealth.js';

export { classifyHealth, isArchiveRelease, isDeadOrArchiveStream, normalizeInfoHash };

/**
 * Verified Tier-1 high-speed public trackers (synced from watchtv).
 * Attached to all magnet links to guarantee instant peer discovery on mobile networks.
 */
export const PUBLIC_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://tracker.dler.org:6969/announce',
  'udp://tracker.bittor.pw:1337/announce',
  'udp://explodie.org:6969/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://tracker.internetwarriors.net:1337/announce',
  'http://nyaa.tracker.wf:7777/announce',
  'https://tracker.tamersunion.org:443/announce',
];

export const STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'and', 'or', 'to', 'for', 'on', 'with',
  'at', 'by', 'from', 'del', 'la', 'le', 'il', 'lo', 'un', 'una', 'de',
  'di', 'el', 'los', 'las', 'der', 'die', 'das',
]);

const REQUEST_TIMEOUT_MS = 3500;
const TORRENT_RESULT_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const TORRENT_RESULT_CACHE_MAX = 60;
const _torrentResultCache = new Map();
const _torrentInFlight = new Map();

function getCachedTorrentResult(cacheKey) {
  const entry = _torrentResultCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.at >= TORRENT_RESULT_CACHE_TTL_MS) {
    _torrentResultCache.delete(cacheKey);
    return null;
  }
  _torrentResultCache.delete(cacheKey);
  _torrentResultCache.set(cacheKey, entry);
  return entry.value;
}

function rememberTorrentResult(cacheKey, value) {
  if (!Array.isArray(value) || value.length === 0) return;
  _torrentResultCache.delete(cacheKey);
  _torrentResultCache.set(cacheKey, { value, at: Date.now() });
  while (_torrentResultCache.size > TORRENT_RESULT_CACHE_MAX) {
    const oldestKey = _torrentResultCache.keys().next().value;
    if (oldestKey === undefined) break;
    _torrentResultCache.delete(oldestKey);
  }
}

async function withTorrentResultCache(cacheKey, loader) {
  const cached = getCachedTorrentResult(cacheKey);
  if (cached) return cached;
  if (_torrentInFlight.has(cacheKey)) return _torrentInFlight.get(cacheKey);

  const promise = Promise.resolve()
    .then(loader)
    .then((result) => {
      rememberTorrentResult(cacheKey, result);
      return result;
    })
    .finally(() => {
      if (_torrentInFlight.get(cacheKey) === promise) {
        _torrentInFlight.delete(cacheKey);
      }
    });

  _torrentInFlight.set(cacheKey, promise);
  return promise;
}

/**
 * Sanitizes user search query by stripping punctuation and normalizing spaces.
 * @param {string} query
 * @returns {string}
 */
export function sanitizeQuery(query) {
  if (!query) return '';
  return query
    .replace(/['":?!,]/g, '')
    .replace(/[._\-+/[\](){}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Formats byte values into GiB, MiB, or KiB strings.
 * @param {number | string} bytesVal
 * @returns {string}
 */
export function formatSize(bytesVal) {
  try {
    const b = Number(bytesVal);
    if (!Number.isFinite(b) || b <= 0) return 'N/A';
    if (b >= 1024 * 1024 * 1024) {
      return `${(b / (1024 ** 3)).toFixed(2)} GiB`;
    } else if (b >= 1024 * 1024) {
      return `${(b / (1024 ** 2)).toFixed(1)} MiB`;
    }
    return `${(b / 1024).toFixed(0)} KiB`;
  } catch {
    return 'N/A';
  }
}

export const MAX_SEASON_PACK_BYTES = 75 * 1024 * 1024 * 1024; // 75 GiB storage cap

const MOVIE_RELEASE_STOP_TOKENS = new Set([
  '2160p', '1080p', '1080i', '720p', '576p', '480p', '360p',
  '4k', 'uhd', 'fhd', 'hd', 'sd', '3d', 'sbs', 'hsbs', 'ou',
  'bluray', 'blu', 'ray', 'bdrip', 'brrip', 'bdr', 'webrip', 'web', 'webdl', 'dl',
  'hdtv', 'pdtv', 'dvdrip', 'dvd', 'dvdscr', 'hdrip', 'hdcam', 'cam', 'ts', 'hdts', 'telesync', 'screener', 'scr', 'r5', 'remux',
  'x264', 'x265', 'h264', 'h265', 'hevc', 'avc', 'av1', 'xvid', 'divx', 'mpeg2', 'vc1',
  '10bit', '8bit', 'hdr', 'hdr10', 'hdr10plus', 'dv', 'dovi', 'dolby', 'vision', 'hlg', 'sdr',
  'aac', 'aac2', 'aac5', 'ac3', 'eac3', 'dd', 'dd5', 'ddp', 'ddp5', 'dts', 'dtshd', 'truehd', 'atmos', 'flac', 'mp3', 'opus', 'lpcm', 'pcm',
  'multi', 'dual', 'audio', 'eng', 'english', 'fre', 'french', 'truefrench', 'vff', 'vfq', 'vostfr',
  'ger', 'german', 'spa', 'spanish', 'latino', 'castellano', 'ita', 'italian', 'rus', 'russian',
  'jpn', 'japanese', 'kor', 'korean', 'chi', 'chinese', 'hin', 'hindi', 'tam', 'tamil', 'tel', 'telugu', 'por', 'portuguese', 'dub', 'dubbed',
  'sub', 'subs', 'subbed', 'esub', 'esubs', 'multisub', 'multisubs', 'hc', 'hardsub',
  'yify', 'yts', 'rarbg', 'etrg', 'ettv', 'eztv', 'tgx', 'galaxyrg', 'qxr', 'tigole', 'psa', 'pahe', 'sparks', 'geckos', 'fgt', 'ntb', 'flux', 'cmrg', 'amzn', 'nf', 'dsnp', 'hmax', 'atvp', 'hulu', 'pcok',
  'proper', 'repack', 'rerip', 'internal', 'limited', 'readnfo', 'ntsc', 'pal', 'ws', 'fs', 'mkv', 'mp4', 'avi',
  'extended', 'unrated', 'director', 'directors', 'cut', 'theatrical', 'imax', 'remastered', 'restored',
  'edition', 'anniversary', 'special', 'ultimate', 'collectors', 'collector', 'uncut', 'redux', 'final',
  'criterion', 'open', 'matte', 'dc', 'se', 'ce', 'ee', 'version', 'deluxe', 'complete',
]);

/**
 * Checks whether a byte size exceeds the single-season pack storage cap (75 GiB).
 * @param {number | string | null | undefined} sizeBytes
 * @param {number} [maxBytes]
 * @returns {boolean}
 */
export function isOversizedSeasonPack(sizeBytes, maxBytes = MAX_SEASON_PACK_BYTES) {
  const bytes = Number(sizeBytes);
  return Number.isFinite(bytes) && bytes > maxBytes;
}

/**
 * Detects multi-season / complete-series packs (e.g. "S01-S05", "Seasons 1-5",
 * "Complete Series", "S01 S02") or packs targeting a different season than `targetSeason`.
 * @param {string} name
 * @param {number | string | null} [targetSeason]
 * @returns {boolean}
 */
export function isMultiSeasonOrCompleteSeriesPack(name, targetSeason = null) {
  if (!name) return false;
  const norm = String(name).toLowerCase();

  if (/\b(complete\s+series|complete\s+collection|full\s+series|all\s+seasons)\b/i.test(norm)) {
    return true;
  }

  const wordRange = norm.match(
    /\bseasons?\s*0?(\d{1,2})\s*(?:-|–|to|&|\+|,)\s*(?:season\s*)?0?(\d{1,2})\b/i,
  );
  if (wordRange && Number(wordRange[1]) !== Number(wordRange[2])) {
    return true;
  }

  const codeRange = norm.match(/\bs0?(\d{1,2})\s*(?:-|–|to|&|\+)\s*s?0?(\d{1,2})\b/i);
  if (codeRange && Number(codeRange[1]) !== Number(codeRange[2])) {
    return true;
  }

  const seasons = new Set();
  const seasonRegex = /\b(?:s0?(\d{1,2})(?!\s*e\d)|season\s*0?(\d{1,2})(?!\s*episode))\b/gi;
  let m;
  while ((m = seasonRegex.exec(norm)) !== null) {
    const num = Number(m[1] ?? m[2]);
    if (Number.isFinite(num) && num > 0) {
      seasons.add(num);
    }
  }

  if (seasons.size >= 2) {
    return true;
  }
  if (targetSeason != null && seasons.size === 1 && !seasons.has(Number(targetSeason))) {
    return true;
  }

  return false;
}

function segmentHasSequelSubtitleMismatch(segment, queryWordSet, sigStems) {
  const tokens = sanitizeQuery(segment).toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;

  let boundaryIdx = tokens.length;
  let matchedSigCount = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const inQuery =
      queryWordSet.has(tok) ||
      sigStems.some((stem) => (stem.length <= 3 ? tok === stem : tok === stem || tok.startsWith(stem)));

    if (inQuery) {
      if (!STOP_WORDS.has(tok)) matchedSigCount += 1;
      continue;
    }

    const isYear = /^(?:19\d\d|20\d\d)$/.test(tok);
    const nextIsYear = i + 1 < tokens.length && /^(?:19\d\d|20\d\d)$/.test(tokens[i + 1]);
    if (isYear && !nextIsYear) {
      boundaryIdx = i;
      break;
    }
    if (
      MOVIE_RELEASE_STOP_TOKENS.has(tok) ||
      /^\d+(?:th|st|nd|rd)$/.test(tok) ||
      /^(?:51|71|20|6ch|2ch)$/.test(tok)
    ) {
      boundaryIdx = i;
      break;
    }
  }

  if (matchedSigCount === 0) return false;

  const titlePrefix = tokens.slice(0, boundaryIdx);
  for (const tok of titlePrefix) {
    if (STOP_WORDS.has(tok) || queryWordSet.has(tok)) continue;
    const matchesStem = sigStems.some((stem) =>
      stem.length <= 3 ? tok === stem : tok === stem || tok.startsWith(stem),
    );
    if (!matchesStem) {
      return true;
    }
  }

  return false;
}

/**
 * Returns true when a movie release title contains extra non-technical subtitle
 * or sequel words not present in the queried title (e.g. "The Matrix Reloaded"
 * when searching for "The Matrix").
 * @param {string} releaseName
 * @param {string} query
 * @returns {boolean}
 */
export function hasSequelSubtitleMismatch(releaseName, query) {
  if (!releaseName || !query) return false;
  const normQuery = sanitizeQuery(query).toLowerCase();
  const queryWords = normQuery.split(/\s+/).filter(Boolean);
  if (!queryWords.length) return false;

  const queryWordSet = new Set(queryWords);
  const sigQueryWords = queryWords.filter((w) => !STOP_WORDS.has(w));
  const testWords = sigQueryWords.length ? sigQueryWords : queryWords;
  const sigStems = testWords.map((w) => (w.endsWith('s') && w.length > 3 ? w.slice(0, -1) : w));

  const stripped = String(releaseName).replace(/^(?:\s*\[[^\]]+\]\s*)+/, '');
  // Support dual-language titles separated by " / " (e.g. "Original / English (2019)")
  if (stripped.includes('/')) {
    const segments = stripped.split('/').map((s) => s.trim()).filter(Boolean);
    const matchingSegments = segments.filter((seg) => {
      const segWords = sanitizeQuery(seg).toLowerCase().split(/\s+/).filter(Boolean);
      return sigStems.every((stem) =>
        segWords.some((rw) => (stem.length <= 3 ? rw === stem : rw === stem || rw.startsWith(stem))),
      );
    });
    if (matchingSegments.length > 0) {
      return matchingSegments.every((seg) =>
        segmentHasSequelSubtitleMismatch(seg, queryWordSet, sigStems),
      );
    }
  }

  return segmentHasSequelSubtitleMismatch(stripped, queryWordSet, sigStems);
}

/**
 * Checks if a release name represents a complete season pack or batch.
 * @param {string} name
 * @returns {boolean}
 */
export function isSeasonPack(name) {
  if (!name) return false;
  const norm = name.toLowerCase();
  const packPattern = /\b(complete|season\s*\d+\b|s\d{1,2}(?!\s*e\d{1,2})\b|s\d{1,2}-s\d{1,2}|batch|all\s*episodes|pack)\b/;
  const singleEpPattern = /\bs\d{1,2}e\d{1,2}\b/;

  if (packPattern.test(norm)) {
    if (!singleEpPattern.test(norm)) return true;
    if (norm.includes('complete') || norm.includes('batch') || norm.includes('pack')) return true;
  }
  return false;
}

/**
 * Enhances a bare infohash or existing magnet link with Tier-1 public trackers.
 * @param {string} magnetOrHash
 * @param {string} [displayName]
 * @param {string[]} [extraTrackers]
 * @returns {string}
 */
export function enhanceMagnet(magnetOrHash, displayName = '', extraTrackers = []) {
  if (!magnetOrHash) return '';
  let magnet = magnetOrHash.trim();

  // If bare infohash (SHA-1 40 hex chars or 64 chars)
  if (!magnet.startsWith('magnet:')) {
    const isHash = /^[0-9a-fA-F]{40}$|^[0-9a-fA-F]{64}$/.test(magnet);
    if (isHash) {
      magnet = `magnet:?xt=urn:btih:${magnet}`;
      if (displayName) {
        magnet += `&dn=${encodeURIComponent(displayName)}`;
      }
    } else {
      return magnet;
    }
  }

  const allTrackers = [...PUBLIC_TRACKERS, ...(Array.isArray(extraTrackers) ? extraTrackers : [])];
  // Inject trackers not already present in the magnet URL
  const existingLower = magnet.toLowerCase();
  const seenTrackers = new Set();
  const missingTrackers = allTrackers.filter((tracker) => {
    if (!tracker || seenTrackers.has(tracker)) return false;
    seenTrackers.add(tracker);
    return !existingLower.includes(encodeURIComponent(tracker).toLowerCase()) && !existingLower.includes(tracker.toLowerCase());
  });

  const trackerParams = missingTrackers.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
  return magnet + trackerParams;
}

/**
 * Parses release attributes: resolution, codec, audio/subs tags.
 * @param {string} name
 * @returns {{
 *   resolution: '4K' | '1080p' | '720p' | '480p' | 'HD';
 *   codec: string | null;
 *   is10Bit: boolean;
 *   hasMultiAudio: boolean;
 *   hasSubtitles: boolean;
 * }}
 */
export function parseReleaseAttributes(name, rawTitle = '') {
  const norm = `${name || ''} ${rawTitle || ''}`.toLowerCase();
  const combined = `${name || ''} ${rawTitle || ''}`;

  let resolution = 'HD';
  if (/\b(2160p|4k|uhd)\b/.test(norm)) resolution = '4K';
  else if (/\b(1080p|1080i|fhd)\b/.test(norm)) resolution = '1080p';
  else if (/\b(720p|hd)\b/.test(norm)) resolution = '720p';
  else if (/\b(480p|576p|sd|dvdrip|xvid)\b/.test(norm)) resolution = '480p';

  let codec = null;
  if (/\b(x265|hevc|h265|h\.265)\b/.test(norm)) codec = 'x265';
  else if (/\b(x264|avc|h264|h\.264)\b/.test(norm)) codec = 'x264';

  const is10Bit = /\b(10bit|10-bit)\b/.test(norm);
  const hasMultiAudio = /\b(multi|multisubs?|dual[\s-]audio|multi[\s-]audio)\b/.test(norm);
  const hasSubtitles = /\b(esub|esubs|sub|subs|subbed|vostfr)\b/.test(norm) || hasMultiAudio;

  // Language / Audio Track Detection
  let audioBadge = null;
  if (hasMultiAudio) {
    audioBadge = { text: '🌐 Multi-Audio', isDub: false, lang: 'multi' };
  } else if (/(\u{1F1F7}\u{1F1FA}|🇷🇺|\brussian\b|\brus\b|rutor|rutracker|[\u0400-\u04FF])/u.test(combined)) {
    audioBadge = { text: '🇷🇺 Russian Dub', isDub: true, lang: 'rus' };
  } else if (/(\u{1F1EB}\u{1F1F7}|🇫🇷|\bfrench\b|\btruefrench\b|\bvff?\b|\bvfq\b|torrent9)/iu.test(combined)) {
    audioBadge = { text: '🇫🇷 French Audio', isDub: false, lang: 'fra' };
  } else if (/(\u{1F1EE}\u{1F1F9}|🇮🇹|\bitalian\b|\bita\b|ilcorsaronero)/iu.test(combined)) {
    audioBadge = { text: '🇮🇹 Italian Audio', isDub: true, lang: 'ita' };
  } else if (/(\u{1F1EA}\u{1F1F8}|🇪🇸|\bspanish\b|\bcastellano\b|\blatino\b|\besp\b|mejortorrent|cinecalidad)/iu.test(combined)) {
    audioBadge = { text: '🇪🇸 Spanish Audio', isDub: true, lang: 'spa' };
  } else if (/(\u{1F1E9}\u{1F1EA}|🇩🇪|\bgerman\b|\bdeutsch\b)/iu.test(combined)) {
    audioBadge = { text: '🇩🇪 German Audio', isDub: true, lang: 'deu' };
  } else if (/(\u{1F1E7}\u{1F1F7}|🇧🇷|\u{1F1F5}\u{1F1F9}|🇵🇹|\bportuguese\b|\bpt-br\b|bludv|micoleaodublado)/iu.test(combined)) {
    audioBadge = { text: '🇧🇷 Portuguese Audio', isDub: true, lang: 'por' };
  } else if (/(\u{1F1EF}\u{1F1F5}|🇯🇵|\bjapanese\b|\bjpn\b|nyaasi|anidex)/iu.test(combined)) {
    audioBadge = { text: '🇯🇵 Japanese Audio', isDub: false, lang: 'jpn' };
  } else if (/(\u{1F1F0}\u{1F1F7}|🇰🇷|\bkorean\b|\bkor\b)/iu.test(combined)) {
    audioBadge = { text: '🇰🇷 Korean Audio', isDub: false, lang: 'kor' };
  } else if (/(\u{1F1EC}\u{1F1E7}|🇬🇧|\u{1F1FA}\u{1F1F8}|🇺🇸|\benglish\b|\beng\b)/iu.test(combined)) {
    audioBadge = { text: '🇬🇧 English Audio', isDub: false, lang: 'eng' };
  }

  return {
    resolution,
    codec,
    is10Bit,
    hasMultiAudio,
    hasSubtitles,
    audioBadge,
  };
}

/**
 * Extracts season and episode numbers from release title.
 * Handles: S01E02, s1e2, 1x02, Season 1 Episode 2, etc.
 * @param {string} name
 * @returns {{ season: number | null; episode: number | null }}
 */
export function extractSeasonEpisode(name) {
  if (!name) return { season: null, episode: null };
  const sxe = name.match(/\bS(\d{1,2})[\s._-]?E(\d{1,3})\b/i);
  if (sxe) {
    return {
      season: parseInt(sxe[1], 10),
      episode: parseInt(sxe[2], 10),
    };
  }
  const xMatch = name.match(/\b(\d{1,2})x(\d{1,3})\b/i);
  if (xMatch) {
    return {
      season: parseInt(xMatch[1], 10),
      episode: parseInt(xMatch[2], 10),
    };
  }
  const seWords = name.match(/\bSeason[\s._-]?(\d{1,2})[\s._-]?Episode[\s._-]?(\d{1,3})\b/i);
  if (seWords) {
    return {
      season: parseInt(seWords[1], 10),
      episode: parseInt(seWords[2], 10),
    };
  }
  return { season: null, episode: null };
}

/**
 * Computes a relevance match score between a release name and query criteria.
 * @param {string} releaseName
 * @param {string} query
 * @param {{ season?: number | string; episode?: number | string; year?: number | string }} [options]
 * @returns {number}
 */
export function calculateMatchScore(releaseName, query, options = {}) {
  const normRelease = sanitizeQuery(releaseName).toLowerCase();
  const normQuery = sanitizeQuery(query).toLowerCase();

  const releaseWords = normRelease.split(/\s+/).filter(Boolean);
  const queryWords = normQuery.split(/\s+/).filter(Boolean);

  if (!queryWords.length) return 0;

  const sigQueryWords = queryWords.filter((w) => !STOP_WORDS.has(w));
  const testWords = sigQueryWords.length ? sigQueryWords : queryWords;

  let matchedCount = 0;
  for (const qWord of testWords) {
    const stem = qWord.endsWith('s') && qWord.length > 3 ? qWord.slice(0, -1) : qWord;
    const isShort = stem.length <= 3;
    if (releaseWords.some((rw) => (isShort ? rw === stem : rw === stem || rw.startsWith(stem)))) {
      matchedCount += 1;
    }
  }

  // Must match at least significant query words
  if (matchedCount < testWords.length) return 0;

  let score = 10;
  const queryPhrase = queryWords.join(' ');
  const sigPhrase = testWords.join(' ');

  if (normRelease.includes(queryPhrase)) {
    score += 100;
  } else if (normRelease.includes(sigPhrase)) {
    score += 80;
  }

  // Movie-specific filtering and scoring
  if (options.isMovie) {
    const parsedSe = extractSeasonEpisode(releaseName);
    if (parsedSe.season != null && parsedSe.episode != null) {
      return 0; // Exclude TV episodes
    }
    if (isSeasonPack(releaseName)) {
      return 0; // Exclude season packs
    }
    if (/\b(s\d{1,2}e\d{1,2}|season\s*\d+|complete\s*series)\b/i.test(normRelease)) {
      return 0; // Exclude TV shows
    }
    if (hasSequelSubtitleMismatch(releaseName, query)) {
      return 0; // Reject sequel / subtitle mismatches (e.g. "The Matrix Reloaded" for "The Matrix")
    }

    if (options.year) {
      const targetYear = Number(options.year);
      const yearMatches = normRelease.match(/\b(19\d\d|20\d\d)\b/g);
      if (yearMatches && yearMatches.length > 0) {
        const minDiff = Math.min(
          ...yearMatches.map((y) => Math.abs(Number(y) - targetYear)),
        );
        if (minDiff > 1) {
          return 0; // Exclude different movies
        }
        if (minDiff === 0) {
          score += 60;
        } else if (minDiff === 1) {
          score += 30;
        }
      }
      if (normRelease.includes(`${normQuery} ${options.year}`)) {
        score += 40;
      }
    }
  } else {
    // TV show logic
    // Year bonus
    if (options.year && normRelease.includes(String(options.year))) {
      score += 40;
    }

    // Season Pack bonus & single-season validation
    if (options.season != null && options.episode == null) {
      if (isMultiSeasonOrCompleteSeriesPack(releaseName, Number(options.season))) {
        return 0; // Reject multi-season / complete-series packs for single-season searches
      }
    }
    if (isSeasonPack(releaseName)) {
      score += 30;
    }

    // Episode target validation & bonus
    if (options.episode != null && options.season != null) {
      const sNum = Number(options.season);
      const eNum = Number(options.episode);
      const parsed = extractSeasonEpisode(releaseName);
      if (parsed.season != null && parsed.episode != null) {
        if (parsed.season !== sNum || parsed.episode !== eNum) {
          return 0; // Explicitly reject mismatching season or episode
        }
        score += 180;
      } else {
        const epTokens = [
          `s${String(sNum).padStart(2, '0')}e${String(eNum).padStart(2, '0')}`,
          `s${sNum}e${eNum}`,
          `${sNum}x${String(eNum).padStart(2, '0')}`,
          `${sNum}x${eNum}`,
        ];
        if (epTokens.some((tok) => normRelease.includes(tok))) {
          score += 150;
        } else {
          return 0; // Exclude non-matching releases for episode queries
        }
      }
    }
  }

  return score;
}

/**
 * Fetch torrents from APIBay.
 * @param {string} query
 * @param {string | null} [category]
 * @returns {Promise<Array<{
 *   name: string;
 *   infoHash: string;
 *   seeders: number;
 *   size: number;
 *   source: string;
 *   magnetUrl: string;
 *   imdb?: string | null;
 * }>>}
 */
export async function fetchApibay(query, category = null) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let url = `https://apibay.org/q.php?q=${encodeURIComponent(clean)}`;
    if (category) {
      url += `&cat=${category}`;
    }
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Trova)',
      },
    });
    clearTimeout(timeout);

    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data) || !data.length || data[0].name === 'No results returned') {
      return [];
    }

    return data
      .filter((item) => item.info_hash && item.info_hash !== '0000000000000000000000000000000000000000')
      .map((item) => ({
        name: item.name || 'Unknown Title',
        infoHash: item.info_hash.toLowerCase(),
        seeders: Number(item.seeders) || 0,
        size: Number(item.size) || 0,
        source: 'apibay',
        magnetUrl: enhanceMagnet(item.info_hash, item.name),
        imdb: item.imdb || null,
      }));
  } catch {
    return [];
  }
}

/**
 * Fetch torrents from EZTV API.
 * @param {{ search?: string; imdbId?: string | number; season?: number; episode?: number }} params
 * @returns {Promise<Array<{
 *   name: string;
 *   infoHash: string;
 *   seeders: number;
 *   size: number;
 *   source: string;
 *   magnetUrl: string;
 *   season?: number;
 *   episode?: number;
 * }>>}
 */
export async function fetchEztv({ search, imdbId, season, episode }) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let url = 'https://eztvx.to/api/get-torrents?limit=100';
    if (imdbId) {
      const cleanImdb = String(imdbId).replace(/^tt/, '');
      url += `&imdb_id=${cleanImdb}`;
    } else if (search) {
      const clean = sanitizeQuery(search);
      url += `&search=${encodeURIComponent(clean)}`;
    } else {
      return [];
    }

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Trova)',
      },
    });
    clearTimeout(timeout);

    if (!res.ok) return [];
    const data = await res.json();
    const torrents = data?.torrents;
    if (!Array.isArray(torrents) || !torrents.length) return [];

    return torrents
      .filter((item) => item.hash)
      .map((item) => {
        const itemSeason = Number(item.season) || null;
        const itemEpisode = Number(item.episode) || null;
        const name = item.title || item.filename || 'Unknown Series';
        return {
          name,
          infoHash: item.hash.toLowerCase(),
          seeders: Number(item.seeds) || 0,
          size: Number(item.size_bytes) || 0,
          source: 'eztv',
          magnetUrl: enhanceMagnet(item.magnet_url || item.hash, name),
          season: itemSeason,
          episode: itemEpisode,
        };
      });
  } catch {
    return [];
  }
}

/**
 * Parses byte size string from Torrentio stream title (e.g. "1.54 GB" or "744.37 MB").
 * @param {string} title
 * @returns {number}
 */
export function parseTorrentioSize(title) {
  if (!title) return 0;
  const match = title.match(new RegExp('\\u{1F4BE}\\s*([0-9.]+)\\s*([KMGT]?B)', 'iu'));
  if (!match) return 0;
  const num = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  if (unit === 'GB' || unit === 'GIB') return Math.round(num * 1024 * 1024 * 1024);
  if (unit === 'MB' || unit === 'MIB') return Math.round(num * 1024 * 1024);
  if (unit === 'KB' || unit === 'KIB') return Math.round(num * 1024);
  if (unit === 'TB' || unit === 'TIB') return Math.round(num * 1024 * 1024 * 1024 * 1024);
  return Math.round(num);
}

/**
 * Parses seeder count from Torrentio stream title (e.g. 78 seeds).
 * @param {string} title
 * @returns {number}
 */
export function parseTorrentioSeeders(title) {
  if (!title) return 0;
  const match = title.match(new RegExp('\\u{1F464}\\s*(\\d+)', 'u'));
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * Parses provider source name from Torrentio stream title (e.g. YTS).
 * @param {string} title
 * @returns {string}
 */
export function parseTorrentioSource(title) {
  if (!title) return 'torrentio';
  const match = title.match(new RegExp('\\u{2699}(?:\\u{FE0F})?\\s*([^\\n\\r]+)', 'u'));
  return match ? match[1].trim() : 'torrentio';
}

/**
 * Fetch torrents from Torrentio provider aggregator (1337x, YTS, TorrentGalaxy, Rutracker).
 * @param {{
 *   imdbId: string;
 *   season?: number | string;
 *   episode?: number | string;
 * }} params
 * @returns {Promise<Array<{
 *   name: string;
 *   infoHash: string;
 *   seeders: number;
 *   size: number;
 *   source: string;
 *   magnetUrl: string;
 *   fileIdx?: number | null;
 *   season?: number;
 *   episode?: number;
 * }>>}
 */
export const TORRENTIO_PROVIDERS = [
  'yts',
  'eztv',
  'rarbg',
  '1337x',
  'thepiratebay',
  'kickasstorrents',
  'torrentgalaxy',
  'magnetdl',
  'horriblesubs',
  'nyaasi',
  'tokyotosho',
  'anidex',
  'nekobt',
  'rutor',
  'rutracker',
  'comando',
  'bludv',
  'micoleaodublado',
  'torrent9',
  'ilcorsaronero',
  'mejortorrent',
  'wolfmax4k',
  'cinecalidad',
  'besttorrents',
].join(',');

export async function fetchTorrentio({ imdbId, season, episode }) {
  try {
    if (!imdbId) return [];
    const cleanImdb = String(imdbId).startsWith('tt') ? String(imdbId) : `tt${imdbId}`;
    let url = '';
    const prefix = `https://torrentio.strem.fun/providers=${TORRENTIO_PROVIDERS}`;
    if (season != null && episode != null) {
      url = `${prefix}/stream/series/${cleanImdb}:${season}:${episode}.json`;
    } else {
      url = `${prefix}/stream/movie/${cleanImdb}.json`;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Trova)',
      },
    });
    clearTimeout(timeout);

    if (!res.ok) return [];
    const data = await res.json();
    const streams = data?.streams;
    if (!Array.isArray(streams) || !streams.length) return [];

    return streams
      .filter((item) => item.infoHash)
      .map((item) => {
        const titleStr = item.title || '';
        const lines = titleStr.split('\n').map((l) => l.trim()).filter(Boolean);
        const name = item.behaviorHints?.filename || lines[0] || 'Unknown Release';
        const seeders = parseTorrentioSeeders(titleStr);
        const size = parseTorrentioSize(titleStr);
        const source = parseTorrentioSource(titleStr);
        const extraTrackers = Array.isArray(item.sources)
          ? item.sources
              .filter((s) => typeof s === 'string' && s.startsWith('tracker:'))
              .map((s) => s.slice(8))
          : [];

        return {
          name,
          rawTitle: titleStr,
          infoHash: item.infoHash.toLowerCase(),
          seeders,
          size,
          source: `torrentio (${source})`,
          magnetUrl: enhanceMagnet(item.infoHash, name, extraTrackers),
          fileIdx: typeof item.fileIdx === 'number' ? item.fileIdx : null,
          imdb: imdbId,
          season: season != null ? Number(season) : undefined,
          episode: episode != null ? Number(episode) : undefined,
        };
      });
  } catch {
    return [];
  }
}

/**
 * Resolves IMDb ID by title and optional media type via Cinemeta catalog API.
 * @param {string} title
 * @param {'movie' | 'series'} [type]
 * @returns {Promise<string | null>}
 */
export async function resolveImdbId(title, type = 'movie') {
  try {
    const clean = sanitizeQuery(title);
    if (!clean) return null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const res = await fetch(
      `https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(clean)}.json`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Trova)',
        },
      },
    );
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.metas?.[0]?.imdb_id || data?.metas?.[0]?.id || null;
  } catch {
    return null;
  }
}

function resolutionBonus(res) {
  if (res === '1080p') return 80;
  if (res === '720p') return 60;
  if (res === '4K') return 40;
  if (res === 'HD') return 30;
  return 10;
}

const INDEXER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Trova)',
  Accept: 'application/json, text/plain, application/xml, text/xml, */*',
};

function clampSeeders(raw) {
  const val = Number(raw);
  if (!Number.isFinite(val) || val < 0 || val > 10_000_000) return 0;
  return Math.floor(val);
}

/**
 * Convert human-readable size strings (e.g. '6.6 GiB', '1.45 GB', '750 MB') to integer bytes.
 * @param {string | number | null | undefined} sizeStr
 * @returns {number}
 */
export function parseSizeToBytes(sizeStr) {
  if (typeof sizeStr === 'number') {
    return Number.isFinite(sizeStr) && sizeStr > 0 ? Math.round(sizeStr) : 0;
  }
  if (!sizeStr) return 0;
  const cleaned = String(sizeStr).replace(/&nbsp;/gi, ' ').trim();
  const m = cleaned.match(/([0-9]+(?:\.[0-9]+)?)\s*([KMGT]?i?B)\b/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  const unit = m[2].toLowerCase();
  const multipliers = {
    b: 1,
    kb: 1000,
    kib: 1024,
    mb: 1000 ** 2,
    mib: 1024 ** 2,
    gb: 1000 ** 3,
    gib: 1024 ** 3,
    tb: 1000 ** 4,
    tib: 1024 ** 4,
  };
  return Math.round(val * (multipliers[unit] || 1));
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        ...INDEXER_HEADERS,
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch torrents from Knaben open JSON meta-search API (aggregates 1337x, TPB, RuTor, LimeTorrents, etc.).
 * @param {string} query
 */
export async function fetchKnaben(query) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];
    const res = await fetchWithTimeout('https://api.knaben.org/v1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: clean,
        size: 100,
        order_by: 'seeders',
        order_direction: 'desc',
        hide_unsafe: true,
      }),
    }, REQUEST_TIMEOUT_MS);
    if (!res.ok) return [];
    const data = await res.json();
    const hits = Array.isArray(data?.hits) ? data.hits : [];
    const out = [];
    for (const item of hits) {
      const magnet = item.magnetUrl || '';
      const infoHash = normalizeInfoHash(item.hash || extractHashFromMagnet(magnet));
      if (!infoHash || infoHash.length !== 40) continue;
      const name = item.title || 'Unknown';
      out.push({
        name,
        infoHash,
        seeders: clampSeeders(item.seeders),
        leechers: clampSeeders(item.peers),
        size: Number(item.bytes) || 0,
        source: 'knaben',
        magnetUrl: enhanceMagnet(magnet || infoHash, name),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetch movie torrents from YTS API across mirror domains.
 * @param {string} query
 */
export async function fetchYts(query) {
  const clean = sanitizeQuery(query);
  if (!clean) return [];
  const encoded = encodeURIComponent(clean);
  for (const domain of ['yts.lt', 'yts.bz', 'yts.am']) {
    try {
      const res = await fetchWithTimeout(
        `https://${domain}/api/v2/list_movies.json?query_term=${encoded}&limit=50`,
        {},
        REQUEST_TIMEOUT_MS,
      );
      if (!res.ok) continue;
      const data = await res.json();
      const movies = data?.data?.movies;
      if (!Array.isArray(movies)) return [];
      const out = [];
      for (const movie of movies) {
        const baseTitle = movie.title_long || movie.title || 'Unknown';
        const imdb = movie.imdb_code || null;
        for (const t of movie.torrents || []) {
          const infoHash = normalizeInfoHash(t.hash);
          if (!infoHash || infoHash.length !== 40) continue;
          const name = [baseTitle, t.quality, t.type, t.video_codec, 'YTS'].filter(Boolean).join(' ');
          out.push({
            name,
            infoHash,
            seeders: clampSeeders(t.seeds),
            leechers: clampSeeders(t.peers),
            size: Number(t.size_bytes) || 0,
            source: 'yts',
            magnetUrl: enhanceMagnet(infoHash, name),
            imdb,
          });
        }
      }
      return out;
    } catch {
      continue;
    }
  }
  return [];
}

/**
 * Fetch torrents from TorrentsCSV public API.
 * @param {string} query
 */
export async function fetchTorrentsCsv(query) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];
    const res = await fetchWithTimeout(
      `https://torrents-csv.com/service/search?q=${encodeURIComponent(clean)}&size=100`,
      {},
      REQUEST_TIMEOUT_MS,
    );
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.torrents) ? data.torrents : [];
    return list
      .map((item) => {
        const infoHash = normalizeInfoHash(item.infohash);
        if (!infoHash || infoHash.length !== 40) return null;
        const name = item.name || 'Unknown';
        return {
          name,
          infoHash,
          seeders: clampSeeders(item.seeders),
          leechers: clampSeeders(item.leechers),
          size: Number(item.size_bytes) || 0,
          source: 'torrentscsv',
          magnetUrl: enhanceMagnet(infoHash, name),
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Fetch torrents from SolidTorrents public API.
 * @param {string} query
 */
export async function fetchSolidTorrents(query) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];
    const res = await fetchWithTimeout(
      `https://solidtorrents.to/api/v1/search?q=${encodeURIComponent(clean)}&sort=seeders`,
      {},
      REQUEST_TIMEOUT_MS,
    );
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.results) ? data.results : [];
    return list
      .map((item) => {
        const infoHash = normalizeInfoHash(item.infohash);
        if (!infoHash || infoHash.length !== 40) return null;
        const name = item.title || 'Unknown';
        return {
          name,
          infoHash,
          seeders: clampSeeders(item.seeders),
          leechers: clampSeeders(item.leechers),
          size: Number(item.size) || 0,
          source: 'solidtorrents',
          magnetUrl: enhanceMagnet(item.magnet || infoHash, name),
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Fetch torrents from Nyaa.si RSS feed (great for anime / Asian media).
 * @param {string} query
 */
export async function fetchNyaa(query) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];
    const res = await fetchWithTimeout(
      `https://nyaa.si/?page=rss&q=${encodeURIComponent(clean)}&c=0_0&f=0`,
      {},
      REQUEST_TIMEOUT_MS,
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    const out = [];
    for (const block of items) {
      const hashMatch = block.match(/<nyaa:infoHash>([^<]+)<\/nyaa:infoHash>/i);
      const infoHash = normalizeInfoHash(hashMatch?.[1]);
      if (!infoHash || infoHash.length !== 40) continue;
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const seedMatch = block.match(/<nyaa:seeders>(\d+)<\/nyaa:seeders>/i);
      const leechMatch = block.match(/<nyaa:leechers>(\d+)<\/nyaa:leechers>/i);
      const sizeMatch = block.match(/<nyaa:size>([^<]+)<\/nyaa:size>/i);
      const name = decodeXmlEntities(titleMatch?.[1] || 'Unknown');
      out.push({
        name,
        infoHash,
        seeders: clampSeeders(seedMatch?.[1]),
        leechers: clampSeeders(leechMatch?.[1]),
        size: parseSizeToBytes(sizeMatch?.[1]),
        source: 'nyaa',
        isNyaa: true,
        magnetUrl: enhanceMagnet(infoHash, name),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetch public-domain / archival movies & shows from Internet Archive JSON API.
 * @param {string} query
 */
export async function fetchInternetArchive(query) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];
    const qParam = encodeURIComponent(`title:(${clean}) AND mediatype:movies`);
    const url = `https://archive.org/advancedsearch.php?q=${qParam}&fl[]=identifier,title,year,item_size,btih&rows=25&output=json`;
    const res = await fetchWithTimeout(url, {}, REQUEST_TIMEOUT_MS);
    if (!res.ok) return [];
    const data = await res.json();
    const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
    const out = [];
    for (const doc of docs) {
      const rawBtih = Array.isArray(doc.btih) ? doc.btih[0] : doc.btih;
      const infoHash = normalizeInfoHash(rawBtih);
      if (!infoHash || infoHash.length !== 40) continue;
      const titleBase = Array.isArray(doc.title) ? doc.title[0] : doc.title;
      const name = [titleBase || doc.identifier || 'Unknown', doc.year].filter(Boolean).join(' ');
      out.push({
        name,
        infoHash,
        seeders: 5,
        leechers: 0,
        size: Number(doc.item_size) || 0,
        source: 'archive.org',
        magnetUrl: enhanceMagnet(infoHash, name),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetch anime episodes from SubsPlease JSON API (normalizes 32-char Base32 hashes to 40-char hex).
 * @param {string} query
 */
export async function fetchSubsPlease(query) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];
    const res = await fetchWithTimeout(
      `https://subsplease.org/api/?f=search&tz=UTC&s=${encodeURIComponent(clean)}`,
      {},
      REQUEST_TIMEOUT_MS,
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
    const out = [];
    for (const [key, entry] of Object.entries(data)) {
      if (!entry || !Array.isArray(entry.downloads)) continue;
      for (const dl of entry.downloads) {
        const magnet = dl.magnet || '';
        const infoHash = extractHashFromMagnet(magnet);
        if (!infoHash || infoHash.length !== 40) continue;
        const resLabel = dl.res ? `${dl.res}p` : '';
        const name = `[SubsPlease] ${key}${resLabel ? ` (${resLabel})` : ''}`;
        const xlMatch = magnet.match(/[?&]xl=(\d+)/i);
        out.push({
          name,
          infoHash,
          seeders: 10,
          leechers: 0,
          size: xlMatch ? Number(xlMatch[1]) || 0 : 0,
          source: 'subsplease',
          isNyaa: true,
          magnetUrl: enhanceMagnet(magnet, name),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetch torrents from LimeTorrents RSS feed.
 * @param {string} query
 */
export async function fetchLimeTorrents(query) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];
    const res = await fetchWithTimeout(
      `https://www.limetorrents.lol/searchrss/${encodeURIComponent(clean)}/`,
      {},
      REQUEST_TIMEOUT_MS,
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    const out = [];
    for (const block of items) {
      const hashMatch =
        block.match(/btih:([a-fA-F0-9]{40}|[a-zA-Z2-7]{32})/i) ||
        block.match(/\/([a-fA-F0-9]{40})\.torrent/i);
      const infoHash = normalizeInfoHash(hashMatch?.[1]);
      if (!infoHash || infoHash.length !== 40) continue;
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const sizeAttr = block.match(/<enclosure[^>]*length="(\d+)"/i);
      const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
      const desc = decodeXmlEntities(descMatch?.[1] || '');
      const seedsMatch = desc.match(/Seeds:\s*(\d+)/i);
      const leechMatch = desc.match(/Leechers\s*:?\s*(\d+)/i);
      const name = decodeXmlEntities(titleMatch?.[1] || 'Unknown');
      out.push({
        name,
        infoHash,
        seeders: clampSeeders(seedsMatch?.[1]),
        leechers: clampSeeders(leechMatch?.[1]),
        size: sizeAttr ? Number(sizeAttr[1]) || 0 : 0,
        source: 'limetorrents',
        magnetUrl: enhanceMagnet(infoHash, name),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetch torrents from RuTor public search HTML.
 * @param {string} query
 */
export async function fetchRuTor(query) {
  try {
    const clean = sanitizeQuery(query);
    if (!clean) return [];
    const res = await fetchWithTimeout(
      `https://rutor.info/search/0/0/000/0/${encodeURIComponent(clean)}`,
      {},
      REQUEST_TIMEOUT_MS,
    );
    if (!res.ok) return [];
    const html = await res.text();
    const rows = html.match(/<tr class="(?:gai|tum)">[\s\S]*?<\/tr>/gi) || [];
    const out = [];
    for (const row of rows) {
      const magMatch = row.match(/href="(magnet:\?xt=urn:btih:[^"]+)"/i);
      if (!magMatch) continue;
      const magnet = decodeXmlEntities(magMatch[1]);
      const infoHash = extractHashFromMagnet(magnet);
      if (!infoHash || infoHash.length !== 40) continue;

      const titleMatch = row.match(/<a href="\/torrent\/[^"]+">([\s\S]*?)<\/a>/i);
      const name = decodeXmlEntities((titleMatch?.[1] || 'Unknown').replace(/<[^>]+>/g, ''));
      const sizeMatch = row.match(/<td[^>]*align="right"[^>]*>([^<]*(?:GB|MB|KB|TB|GiB|MiB)[^<]*)<\/td>/i);
      const seedMatch = row.match(/<span class="green"[^>]*>[\s\S]*?(\d+)\s*<\/span>/i);
      const leechMatch = row.match(/<span class="red"[^>]*>[\s\S]*?(\d+)\s*<\/span>/i);

      out.push({
        name,
        infoHash,
        seeders: clampSeeders(seedMatch?.[1]),
        leechers: clampSeeders(leechMatch?.[1]),
        size: parseSizeToBytes(sizeMatch?.[1]),
        source: 'rutor',
        magnetUrl: enhanceMagnet(magnet, name),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Deduplicate raw candidates by normalized 40-char infoHash, merging highest seeders,
 * leechers, fileIdx, imdb, and combined source labels.
 * @param {Array<any>} rawCandidates
 * @returns {Array<any>}
 */
export function deduplicateCandidates(rawCandidates) {
  const merged = new Map();
  for (const item of rawCandidates || []) {
    const infoHash = normalizeInfoHash(item?.infoHash || extractHashFromMagnet(item?.magnetUrl));
    if (!infoHash || infoHash.length !== 40) continue;

    const existing = merged.get(infoHash);
    if (!existing) {
      merged.set(infoHash, {
        ...item,
        infoHash,
        seeders: clampSeeders(item.seeders),
        leechers: clampSeeders(item.leechers),
      });
      continue;
    }

    const nextSeeds = clampSeeders(item.seeders);
    const nextLeech = clampSeeders(item.leechers);
    if (nextSeeds > existing.seeders) {
      existing.seeders = nextSeeds;
    }
    if (nextLeech > (existing.leechers || 0)) {
      existing.leechers = nextLeech;
    }
    if ((!existing.size || existing.size <= 0) && item.size > 0) {
      existing.size = item.size;
    }
    if (existing.fileIdx == null && typeof item.fileIdx === 'number') {
      existing.fileIdx = item.fileIdx;
    }
    if (!existing.imdb && item.imdb) {
      existing.imdb = item.imdb;
    }
    if (item.isNyaa) {
      existing.isNyaa = true;
    }
    if (!existing.isTorrentioExact && item.source?.startsWith('torrentio')) {
      existing.isTorrentioExact = true;
    }
    if (item.source && !String(existing.source || '').includes(item.source)) {
      existing.source = existing.source ? `${existing.source}, ${item.source}` : item.source;
    }
    if (!existing.magnetUrl && item.magnetUrl) {
      existing.magnetUrl = item.magnetUrl;
    }
  }
  return Array.from(merged.values());
}

/**
 * Compute composite health-gated ranking weight (combining watchtv's live-seed,
 * TCP probe, archive, tiny-file gates with Trova's mobile size/subtitle preferences).
 * @param {any} item
 * @param {{ isMovie?: boolean }} [options]
 * @returns {number}
 */
export function computeSwarmRankWeight(item, { isMovie = false } = {}) {
  const seeds =
    item.scrapeVerified && item.liveSeeders != null
      ? item.liveSeeders
      : Number(item.seeders) || 0;
  const leechers =
    item.scrapeVerified && item.liveLeechers != null
      ? item.liveLeechers
      : Number(item.leechers) || 0;

  let weight = (Number(item.score) || 100) * 20 + Math.min(seeds, 300) * 30 + Math.min(leechers, 100) * 1.5;
  weight += resolutionBonus(item.attributes?.resolution);

  if (item.attributes?.codec === 'x265') weight += 30;
  if (/\b(esub|esubs|eng\.sub|english\.sub|multisubs?|multi-subs?|vostfr)\b/i.test(item.name || '')) {
    weight += 25;
  }
  if (/\b(telugu-dub|tamil-dub|hindi-dub|bengali-dub)\b/i.test(item.name || '')) {
    weight -= 100;
  }
  if (item.attributes?.audioBadge?.isDub) {
    weight -= 80;
  }
  if (item.attributes?.hasMultiAudio || item.attributes?.audioBadge?.lang === 'multi') {
    weight += 40;
  }

  if (isMovie && item.size > 0) {
    const sizeGB = item.size / (1024 * 1024 * 1024);
    if (sizeGB >= 0.8 && sizeGB <= 4.5) weight += 80;
    else if (sizeGB > 10) weight -= 200;
    else if (sizeGB > 7) weight -= 100;
  }

  if (item.size > 0 && item.size < 15 * 1024 * 1024) {
    weight *= 0.05;
  }

  if (item.isArchive || isArchiveRelease(item.name)) {
    weight *= 0.08;
  }

  if (item.isSeasonPackFallback) {
    weight *= 0.85;
  }

  if (item.sessionFailed) {
    weight *= 0.001;
  } else if (seeds === 0) {
    weight *= 0.01;
    if (leechers > 0) weight *= 0.5;
  } else if (seeds === 1) {
    weight *= 0.15;
  } else if (seeds === 2) {
    weight *= 0.45;
  } else if (seeds < 10) {
    weight *= 0.8;
  }

  if (item.probe && item.probe.checked) {
    if ((item.probe.fullSeeds || 0) > 0 || (item.probe.peersWithPieces || 0) > 0) {
      weight *= 1.3;
    } else if ((item.probe.handshakesOk || 0) > 0 && seeds > 0) {
      weight *= 1.12;
    } else if (seeds >= 20) {
      weight *= 0.9;
    } else {
      weight *= 0.35;
    }
  }

  return weight;
}

function compareSwarms(a, b, options = {}) {
  const aCode = a.health?.code;
  const bCode = b.health?.code;
  const aPlayable = aCode !== 'DEAD' && aCode !== 'ARCHIVE' && aCode !== 'FAIL';
  const bPlayable = bCode !== 'DEAD' && bCode !== 'ARCHIVE' && bCode !== 'FAIL';
  if (aPlayable !== bPlayable) return aPlayable ? -1 : 1;

  const aSeeds = a.scrapeVerified && a.liveSeeders != null ? a.liveSeeders : a.seeders || 0;
  const bSeeds = b.scrapeVerified && b.liveSeeders != null ? b.liveSeeders : b.seeders || 0;
  const aHasSeeds = aSeeds > 0;
  const bHasSeeds = bSeeds > 0;
  if (aHasSeeds !== bHasSeeds) return aHasSeeds ? -1 : 1;

  return computeSwarmRankWeight(b, options) - computeSwarmRankWeight(a, options);
}

/**
 * High-level search for a specific TV episode across Torrentio, APIBay, EZTV,
 * Knaben, TorrentsCSV, SolidTorrents, Nyaa, SubsPlease, LimeTorrents, and RuTor,
 * with native swarm health verification and Season Pack fallback.
 * @param {{
 *   seriesTitle: string;
 *   originalTitle?: string | null;
 *   seasonNumber: number;
 *   episodeNumber: number;
 *   imdbId?: string | null;
 *   verifyHealth?: boolean;
 * }} params
 */
export async function searchEpisodeTorrents({
  seriesTitle,
  originalTitle,
  seasonNumber,
  episodeNumber,
  imdbId,
  verifyHealth = true,
}) {
  const cacheKey = `ep:${sanitizeQuery(seriesTitle).toLowerCase()}:${sanitizeQuery(originalTitle || '').toLowerCase()}:${seasonNumber}:${episodeNumber}:${imdbId || ''}:${verifyHealth ? 1 : 0}`;
  return withTorrentResultCache(cacheKey, async () => {
  const sStr = String(seasonNumber).padStart(2, '0');
  const eStr = String(episodeNumber).padStart(2, '0');
  const epTag = `S${sStr}E${eStr}`;
  const query = `${seriesTitle} ${epTag}`;

  const cleanTitle = sanitizeQuery(seriesTitle);
  const cleanOriginal =
    originalTitle && sanitizeQuery(originalTitle).toLowerCase() !== cleanTitle.toLowerCase()
      ? sanitizeQuery(originalTitle)
      : '';

  let cleanImdb = imdbId ? (String(imdbId).startsWith('tt') ? String(imdbId) : `tt${imdbId}`) : null;
  if (!cleanImdb && cleanTitle) {
    cleanImdb = await resolveImdbId(cleanTitle, 'series');
  }
  if (!cleanImdb && cleanOriginal) {
    cleanImdb = await resolveImdbId(cleanOriginal, 'series');
  }

  const queries = [
    fetchApibay(query),
    fetchApibay(`${cleanTitle} ${seasonNumber}x${eStr}`),
    fetchEztv({ imdbId: cleanImdb || imdbId, search: `${cleanTitle} ${epTag}` }),
    fetchKnaben(`${cleanTitle} ${epTag}`),
    fetchTorrentsCsv(`${cleanTitle} ${epTag}`),
    fetchSolidTorrents(`${cleanTitle} ${epTag}`),
    fetchNyaa(`${cleanTitle} ${epTag}`),
    fetchSubsPlease(cleanTitle),
    fetchLimeTorrents(`${cleanTitle} ${epTag}`),
    fetchRuTor(`${cleanTitle} ${epTag}`),
  ];

  if (cleanOriginal) {
    queries.push(
      fetchApibay(`${cleanOriginal} ${epTag}`),
      fetchApibay(`${cleanOriginal} ${seasonNumber}x${eStr}`),
      fetchEztv({ imdbId: cleanImdb || imdbId, search: `${cleanOriginal} ${epTag}` }),
      fetchKnaben(`${cleanOriginal} ${epTag}`),
      fetchRuTor(`${cleanOriginal} ${epTag}`),
    );
  }

  if (cleanImdb) {
    queries.push(
      fetchTorrentio({ imdbId: cleanImdb, season: seasonNumber, episode: episodeNumber }),
    );
  }

  const resultsArrays = await Promise.all(queries);
  const mergedCandidates = deduplicateCandidates(resultsArrays.flat());

  const scored = [];
  for (const item of mergedCandidates) {
    const isTorrentioExact = Boolean(item.isTorrentioExact || item.source?.startsWith('torrentio'));

    if (!isTorrentioExact && isSeasonPack(item.name)) {
      const parsed = extractSeasonEpisode(item.name);
      if (parsed.season !== seasonNumber || parsed.episode !== episodeNumber) {
        continue;
      }
    }

    if (item.source === 'eztv' && item.season && item.episode) {
      if (item.season !== seasonNumber || item.episode !== episodeNumber) {
        continue;
      }
    }

    if (!isTorrentioExact) {
      const parsed = extractSeasonEpisode(item.name);
      if (parsed.season != null && parsed.episode != null) {
        if (parsed.season !== seasonNumber || parsed.episode !== episodeNumber) {
          continue;
        }
      }
    }

    const scoreTitle = calculateMatchScore(item.name, cleanTitle, {
      season: seasonNumber,
      episode: episodeNumber,
    });
    const scoreOrig = cleanOriginal
      ? calculateMatchScore(item.name, cleanOriginal, {
          season: seasonNumber,
          episode: episodeNumber,
        })
      : 0;
    let score = Math.max(scoreTitle, scoreOrig);
    if (score <= 0 && isTorrentioExact) {
      score = 80;
    }

    if (score > 0) {
      const attributes = parseReleaseAttributes(item.name, item.rawTitle || '');
      scored.push({
        ...item,
        score,
        formattedSize: formatSize(item.size),
        attributes,
      });
    }
  }

  const enriched = await verifyAndEnrichSwarms(scored, {
    verifyHealth,
    probeTopN: 6,
    preRank: (a, b) => compareSwarms(a, b, { isMovie: false }),
  });

  const healthyEpCount = enriched.filter((s) => !isDeadOrArchiveStream(s)).length;
  if (healthyEpCount < 2) {
    const packs = await searchSeasonPackTorrents({
      seriesTitle,
      originalTitle,
      seasonNumber,
      imdbId: cleanImdb,
      verifyHealth,
    });
    const existingHashes = new Set(enriched.map((s) => s.infoHash));
    const healthyPacks = packs
      .filter((p) => !isDeadOrArchiveStream(p) && !existingHashes.has(p.infoHash))
      .slice(0, 4)
      .map((p) => ({
        ...p,
        isSeasonPackFallback: true,
      }));
    enriched.push(...healthyPacks);
  }

  enriched.sort((a, b) => compareSwarms(a, b, { isMovie: false }));
  return enriched;
  });
}

/**
 * High-level search for complete TV Season Packs across expanded public indexers
 * with native swarm health verification.
 * @param {{
 *   seriesTitle: string;
 *   originalTitle?: string | null;
 *   seasonNumber: number;
 *   imdbId?: string | null;
 *   verifyHealth?: boolean;
 * }} params
 */
export async function searchSeasonPackTorrents({
  seriesTitle,
  originalTitle,
  seasonNumber,
  imdbId,
  verifyHealth = true,
}) {
  const cacheKey = `pack:${sanitizeQuery(seriesTitle).toLowerCase()}:${sanitizeQuery(originalTitle || '').toLowerCase()}:${seasonNumber}:${imdbId || ''}:${verifyHealth ? 1 : 0}`;
  return withTorrentResultCache(cacheKey, async () => {
  const sStr = String(seasonNumber).padStart(2, '0');
  const cleanTitle = sanitizeQuery(seriesTitle);
  const cleanOriginal =
    originalTitle && sanitizeQuery(originalTitle).toLowerCase() !== cleanTitle.toLowerCase()
      ? sanitizeQuery(originalTitle)
      : '';

  const queries = [
    fetchApibay(`${cleanTitle} Season ${seasonNumber}`),
    fetchApibay(`${cleanTitle} S${sStr}`),
    fetchEztv({ imdbId, search: `${cleanTitle} S${sStr}` }),
    fetchKnaben(`${cleanTitle} S${sStr}`),
    fetchKnaben(`${cleanTitle} Season ${seasonNumber}`),
    fetchTorrentsCsv(`${cleanTitle} S${sStr}`),
    fetchSolidTorrents(`${cleanTitle} S${sStr}`),
    fetchNyaa(`${cleanTitle} S${sStr}`),
    fetchLimeTorrents(`${cleanTitle} S${sStr}`),
    fetchRuTor(`${cleanTitle} S${sStr}`),
  ];
  if (cleanOriginal) {
    queries.push(
      fetchApibay(`${cleanOriginal} Season ${seasonNumber}`),
      fetchApibay(`${cleanOriginal} S${sStr}`),
      fetchEztv({ imdbId, search: `${cleanOriginal} S${sStr}` }),
      fetchKnaben(`${cleanOriginal} S${sStr}`),
      fetchRuTor(`${cleanOriginal} S${sStr}`),
    );
  }

  const resultsArrays = await Promise.all(queries);
  const mergedCandidates = deduplicateCandidates(resultsArrays.flat());
  const packs = [];

  for (const item of mergedCandidates) {
    const norm = item.name.toLowerCase();
    const hasSeason =
      norm.includes(`s${sStr}`) ||
      norm.includes(`season ${seasonNumber}`) ||
      norm.includes(`season ${sStr}`);
    if (!hasSeason) continue;

    const isPack = isSeasonPack(item.name) || (item.source === 'eztv' && item.episode === 0);
    if (!isPack) continue;

    if (isMultiSeasonOrCompleteSeriesPack(item.name, seasonNumber)) continue;
    if (isOversizedSeasonPack(item.size)) continue;

    const scoreTitle = calculateMatchScore(item.name, cleanTitle, { season: seasonNumber });
    const scoreOrig = cleanOriginal
      ? calculateMatchScore(item.name, cleanOriginal, { season: seasonNumber })
      : 0;
    const score = Math.max(scoreTitle, scoreOrig);
    if (score <= 0) continue;

    packs.push({
      ...item,
      score,
      formattedSize: formatSize(item.size),
      attributes: parseReleaseAttributes(item.name, item.rawTitle || ''),
    });
  }

  const enriched = await verifyAndEnrichSwarms(packs, {
    verifyHealth,
    probeTopN: 5,
    preRank: (a, b) => compareSwarms(a, b, { isMovie: false }),
  });

  enriched.sort((a, b) => compareSwarms(a, b, { isMovie: false }));
  return enriched;
  });
}

/**
 * High-level search for Movie torrents across Torrentio, APIBay, Knaben, YTS,
 * TorrentsCSV, SolidTorrents, LimeTorrents, RuTor, and Internet Archive,
 * with native swarm health verification.
 * @param {{
 *   title: string;
 *   originalTitle?: string | null;
 *   year?: number | string | null;
 *   imdbId?: string | null;
 *   verifyHealth?: boolean;
 * }} params
 */
export async function searchMovieTorrents({
  title,
  originalTitle,
  year,
  imdbId,
  verifyHealth = true,
}) {
  const cacheKey = `movie:${sanitizeQuery(title).toLowerCase()}:${sanitizeQuery(originalTitle || '').toLowerCase()}:${year || ''}:${imdbId || ''}:${verifyHealth ? 1 : 0}`;
  return withTorrentResultCache(cacheKey, async () => {
  const cleanTitle = sanitizeQuery(title);
  const cleanOriginal =
    originalTitle && sanitizeQuery(originalTitle).toLowerCase() !== cleanTitle.toLowerCase()
      ? sanitizeQuery(originalTitle)
      : '';
  if (!cleanTitle && !cleanOriginal && !imdbId) return [];

  let cleanImdb = imdbId ? (String(imdbId).startsWith('tt') ? String(imdbId) : `tt${imdbId}`) : null;
  if (!cleanImdb && (cleanTitle || cleanOriginal)) {
    cleanImdb = await resolveImdbId(cleanTitle || cleanOriginal, 'movie');
  }
  if (!cleanImdb && cleanOriginal) {
    cleanImdb = await resolveImdbId(cleanOriginal, 'movie');
  }

  const primaryQuery = cleanTitle && year ? `${cleanTitle} ${year}` : cleanTitle;
  const queries = [];

  if (cleanImdb) {
    queries.push(fetchTorrentio({ imdbId: cleanImdb }));
    queries.push(fetchApibay(cleanImdb));
  }
  if (primaryQuery) {
    queries.push(fetchApibay(primaryQuery, '200'));
    queries.push(fetchKnaben(primaryQuery));
    queries.push(fetchYts(cleanTitle));
    queries.push(fetchTorrentsCsv(primaryQuery));
    queries.push(fetchSolidTorrents(primaryQuery));
    queries.push(fetchLimeTorrents(primaryQuery));
    queries.push(fetchRuTor(primaryQuery));
    queries.push(fetchInternetArchive(cleanTitle));
  }
  if (cleanTitle && year) {
    queries.push(fetchApibay(cleanTitle, '200'));
  }
  if (cleanOriginal) {
    const origQuery = year ? `${cleanOriginal} ${year}` : cleanOriginal;
    queries.push(fetchApibay(origQuery, '200'));
    if (year) {
      queries.push(fetchApibay(cleanOriginal, '200'));
    }
    queries.push(fetchKnaben(origQuery));
    queries.push(fetchYts(cleanOriginal));
    queries.push(fetchTorrentsCsv(origQuery));
    queries.push(fetchRuTor(origQuery));
  }

  const resultsArrays = await Promise.all(queries);
  const mergedCandidates = deduplicateCandidates(resultsArrays.flat());

  const scored = [];
  for (const item of mergedCandidates) {
    const isTorrentioMatch = Boolean(item.isTorrentioExact || item.source?.startsWith('torrentio'));

    const scoreTitle = calculateMatchScore(item.name, cleanTitle || title, {
      year,
      isMovie: true,
    });
    const scoreOrig = cleanOriginal
      ? calculateMatchScore(item.name, cleanOriginal, {
          year,
          isMovie: true,
        })
      : 0;
    let score = Math.max(scoreTitle, scoreOrig);

    const sequelMismatchTitle = hasSequelSubtitleMismatch(item.name, cleanTitle || title);
    const sequelMismatchOrig = cleanOriginal
      ? hasSequelSubtitleMismatch(item.name, cleanOriginal)
      : true;

    if (score <= 0 && isTorrentioMatch && cleanImdb && !(sequelMismatchTitle && sequelMismatchOrig)) {
      score = 80;
    }

    if (score <= 0) continue;

    if (cleanImdb && item.imdb && cleanImdb.replace(/^tt/, '') === String(item.imdb).replace(/^tt/, '')) {
      score += 40;
    }

    scored.push({
      ...item,
      score,
      formattedSize: formatSize(item.size),
      attributes: parseReleaseAttributes(item.name, item.rawTitle || ''),
    });
  }

  const enriched = await verifyAndEnrichSwarms(scored, {
    verifyHealth,
    probeTopN: 6,
    preRank: (a, b) => compareSwarms(a, b, { isMovie: true }),
  });

  enriched.sort((a, b) => compareSwarms(a, b, { isMovie: true }));
  return enriched;
  });
}

