import { buildCollectionRowsFromMovies } from './collectionRows';

export { buildCollectionRowsFromMovies };

let cachedRows = null;

function loadCollectionMovies() {
  const rawCollectionMovies =
    typeof require === 'function'
      ? require('../../collection_movies.json')
      : process
          .getBuiltinModule('node:module')
          .createRequire(`${process.cwd()}/src/lib/collectionMovieRows.js`)(
            '../../collection_movies.json',
          );
  return Array.isArray(rawCollectionMovies)
    ? rawCollectionMovies
    : rawCollectionMovies?.default && Array.isArray(rawCollectionMovies.default)
      ? rawCollectionMovies.default
      : [];
}

export function getStaticCollectionRows(limit = Infinity) {
  if (!cachedRows) {
    cachedRows = buildCollectionRowsFromMovies(loadCollectionMovies());
  }
  return Number.isFinite(limit) && limit > 0 ? cachedRows.slice(0, limit) : cachedRows;
}

export async function fetchStaticCollectionRows(limit = Infinity) {
  return getStaticCollectionRows(limit);
}

