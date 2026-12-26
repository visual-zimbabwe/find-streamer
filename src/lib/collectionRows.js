// Pure collection-row grouping/sorting logic. Kept free of the bundled
// `collection_movies.json` import so it can be unit-tested under the Node test
// runner (which rejects JSON imports without an import attribute). The static
// dataset is wired in by collectionMovieRows.js.

const TMDB_POSTER_BASE_URL = 'https://image.tmdb.org/t/p/w500';
const TMDB_BACKDROP_BASE_URL = 'https://image.tmdb.org/t/p/original';

export const FRANCHISE_TYPES = [
  'franchise',
  'saga',
  'trilogy',
  'series',
  'anthology',
  'duology',
];

const VALID_FRANCHISE_TYPES = new Set(FRANCHISE_TYPES);

function imageUrl(baseUrl, path) {
  return path ? `${baseUrl}${path}` : null;
}

function normalizeFranchiseType(rawType, itemCount) {
  if (typeof rawType === 'string' && VALID_FRANCHISE_TYPES.has(rawType)) {
    return rawType;
  }
  if (itemCount === 2) return 'duology';
  if (itemCount === 3) return 'trilogy';
  return 'series';
}

function computeFallbackPopularityScore(totalVotes, maxVotes, maxPopularity, avgRating, count) {
  const voteScore =
    Math.log10(Math.max(totalVotes, 1)) * 180 + Math.log10(Math.max(maxVotes, 1)) * 90;
  const popScore = Math.min(maxPopularity || 0, 250) * 1.5;
  const ratingScore = (avgRating || 0) * 25;
  const countScore = Math.min(count, 12) * 8;
  return Math.round((voteScore + popScore + ratingScore + countScore) * 10) / 10;
}

function mapCollectionMovie(item) {
  const collection = item?.collection;
  if (!item?.id || !item?.title || !collection?.id) return null;

  const year = item.release_date ? item.release_date.slice(0, 4) : 'N/A';
  const ratingValue = typeof item.vote_average === 'number' ? item.vote_average : 0;
  const rating = ratingValue > 0 ? `${ratingValue.toFixed(1)}/10` : 'N/A';
  const voteCount = typeof item.vote_count === 'number' ? item.vote_count : 0;
  const popularity = typeof item.popularity === 'number' ? item.popularity : 0;
  const genreIds = Array.isArray(item.genre_ids)
    ? item.genre_ids.filter((g) => typeof g === 'number')
    : [];
  const originalLanguage =
    typeof item.original_language === 'string' && item.original_language
      ? item.original_language
      : '';
  const runtime =
    typeof item.runtime === 'number' && Number.isFinite(item.runtime) && item.runtime > 0
      ? item.runtime
      : null;

  return {
    mediaType: 'movie',
    tmdbId: item.id,
    title: item.title,
    year,
    releaseDate: item.release_date || '',
    synopsis: 'No synopsis available.',
    posterUrl: imageUrl(TMDB_POSTER_BASE_URL, item.poster_path || collection.poster_path),
    backdropUrl: imageUrl(TMDB_BACKDROP_BASE_URL, collection.backdrop_path),
    ratingValue,
    rating,
    voteCount,
    popularity,
    genreIds,
    originalLanguage,
    runtime,
    collectionId: collection.id,
    collectionName: collection.name || 'Movie Collection',
    collectionPosterPath: collection.poster_path || null,
    collectionBackdropPath: collection.backdrop_path || null,
    collectionFranchiseType: collection.franchise_type || null,
    collectionRegion: collection.region || null,
    collectionPopularityScore:
      typeof collection.popularity_score === 'number' && Number.isFinite(collection.popularity_score)
        ? collection.popularity_score
        : null,
    collectionOriginCountries: Array.isArray(collection.origin_countries)
      ? collection.origin_countries.filter((c) => typeof c === 'string' && c)
      : [],
    collectionAvgRuntime:
      typeof collection.avg_runtime === 'number' &&
      Number.isFinite(collection.avg_runtime) &&
      collection.avg_runtime > 0
        ? collection.avg_runtime
        : null,
  };
}

export function buildCollectionRowsFromMovies(movies = [], limit = Infinity) {
  const list = Array.isArray(movies)
    ? movies
    : (movies?.default && Array.isArray(movies.default) ? movies.default : []);
  const rowsByCollectionId = new Map();
  const movieIdsByCollectionId = new Map();

  for (const rawItem of list) {
    const item = mapCollectionMovie(rawItem);
    if (!item) continue;

    if (!rowsByCollectionId.has(item.collectionId)) {
      rowsByCollectionId.set(item.collectionId, {
        id: item.collectionId,
        title: item.collectionName,
        posterUrl: imageUrl(TMDB_POSTER_BASE_URL, item.collectionPosterPath || item.posterUrl),
        backdropUrl: imageUrl(TMDB_BACKDROP_BASE_URL, item.collectionBackdropPath),
        firstMovie: item,
        firstMovieRatingValue: item.ratingValue || 0,
        items: [],
        _rawFranchiseType: item.collectionFranchiseType,
        _rawRegion: item.collectionRegion,
        _rawPopularityScore: item.collectionPopularityScore,
        _rawOriginCountries: item.collectionOriginCountries,
        _rawAvgRuntime: item.collectionAvgRuntime,
      });
      movieIdsByCollectionId.set(item.collectionId, new Set());
    }

    const seenMovieIds = movieIdsByCollectionId.get(item.collectionId);
    if (seenMovieIds.has(item.tmdbId)) continue;

    seenMovieIds.add(item.tmdbId);
    rowsByCollectionId.get(item.collectionId).items.push(item);
  }

  const rows = [...rowsByCollectionId.values()]
    .filter((row) => row.items.length > 1)
    .map((row) => {
      // Sort movies chronologically within each collection
      row.items.sort((a, b) => (a.releaseDate || '').localeCompare(b.releaseDate || ''));
      row.firstMovie = row.items[0];
      row.firstMovieRatingValue = row.firstMovie?.ratingValue || 0;

      const ratedItems = row.items.filter((item) => item.ratingValue > 0);
      const totalScore = ratedItems.reduce((acc, curr) => acc + curr.ratingValue, 0);
      const avgRating = ratedItems.length > 0 ? totalScore / ratedItems.length : 0;
      row.avgRating = avgRating > 0 ? avgRating.toFixed(1) : 'N/A';
      row.avgRatingValue = avgRating;

      const validYears = row.items
        .map((item) => parseInt(item.year, 10))
        .filter((y) => !isNaN(y) && y > 1900);
      if (validYears.length > 0) {
        const minYear = Math.min(...validYears);
        const maxYear = Math.max(...validYears);
        row.yearStart = minYear;
        row.yearEnd = maxYear;
        row.yearSpan = minYear === maxYear ? `${minYear}` : `${minYear}–${maxYear}`;
      } else {
        row.yearStart = null;
        row.yearEnd = null;
        row.yearSpan = '';
      }

      const totalVotes = row.items.reduce((acc, curr) => acc + (curr.voteCount || 0), 0);
      const maxVotes = Math.max(...row.items.map((curr) => curr.voteCount || 0), 0);
      const maxPopularity = Math.max(...row.items.map((curr) => curr.popularity || 0), 0);
      row.totalVotes = totalVotes;
      row.maxVotes = maxVotes;
      row.maxPopularity = maxPopularity;

      // Bayesian Acclaim score for statistically sound ranking
      const C = 6.2;
      const m = 150;
      row.bayesianScore =
        totalVotes > 0
          ? (totalVotes / (totalVotes + m)) * (avgRating || C) + (m / (totalVotes + m)) * C
          : avgRating;

      // Aggregate genres & languages ordered by frequency across movies
      const genreCounts = new Map();
      const langCounts = new Map();
      const runtimes = [];
      for (const item of row.items) {
        for (const gid of item.genreIds || []) {
          genreCounts.set(gid, (genreCounts.get(gid) || 0) + 1);
        }
        if (item.originalLanguage) {
          langCounts.set(item.originalLanguage, (langCounts.get(item.originalLanguage) || 0) + 1);
        }
        if (item.runtime != null) {
          runtimes.push(item.runtime);
        }
      }

      row.genreIds = [...genreCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .map(([gid]) => gid);
      row.originalLanguages = [...langCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([lang]) => lang);

      row.franchiseType = normalizeFranchiseType(row._rawFranchiseType, row.items.length);
      row.region =
        typeof row._rawRegion === 'string' && row._rawRegion.trim()
          ? row._rawRegion.trim()
          : 'International';
      row.originCountries = row._rawOriginCountries || [];
      row.avgRuntime =
        row._rawAvgRuntime != null
          ? row._rawAvgRuntime
          : runtimes.length > 0
            ? Math.round(runtimes.reduce((a, b) => a + b, 0) / runtimes.length)
            : null;
      row.popularityScore =
        row._rawPopularityScore != null
          ? row._rawPopularityScore
          : computeFallbackPopularityScore(
              totalVotes,
              maxVotes,
              maxPopularity,
              avgRating,
              row.items.length,
            );

      delete row._rawFranchiseType;
      delete row._rawRegion;
      delete row._rawPopularityScore;
      delete row._rawOriginCountries;
      delete row._rawAvgRuntime;

      row.hasArt = row.items.some((item) => item.posterUrl != null) || Boolean(row.posterUrl);
      return row;
    })
    .sort((a, b) => b.firstMovieRatingValue - a.firstMovieRatingValue);

  return Number.isFinite(limit) && limit > 0 ? rows.slice(0, limit) : rows;
}
