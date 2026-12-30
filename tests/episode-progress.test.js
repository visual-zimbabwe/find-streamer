import assert from 'node:assert/strict';
import test from 'node:test';

import {
  EPISODE_PROGRESS_STORAGE_KEY,
  episodeKey,
  getNextEpisodeToWatch,
  isEpisodeWatched,
  loadAllEpisodeProgress,
  loadShowEpisodeProgress,
  saveShowEpisodeProgress,
  showProgressKey,
  toggleEpisodeWatched,
} from '../src/lib/episodeProgress.js';

function createMemoryStorage(initialEntries = []) {
  const store = new Map(initialEntries);
  return {
    store,
    async getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async setItem(key, value) {
      store.set(key, value);
    },
  };
}

test('episodeKey formats canonical S{season}E{episode} keys and rejects invalid inputs', () => {
  assert.equal(episodeKey(1, 1), 'S1E1');
  assert.equal(episodeKey(2, 12), 'S2E12');
  assert.equal(episodeKey(0, 1), 'S0E1');
  assert.equal(episodeKey(-1, 1), null);
  assert.equal(episodeKey(1, 0), null);
  assert.equal(episodeKey(1.5, 1), null);
  assert.equal(episodeKey(null, 1), null);
  assert.equal(showProgressKey(1396), 'tv:1396');
  assert.equal(showProgressKey(''), null);
});

test('isEpisodeWatched checks membership safely across empty and populated progress', () => {
  assert.equal(isEpisodeWatched(null, 1, 1), false);
  assert.equal(isEpisodeWatched({}, 1, 1), false);

  const progress = {
    watched: ['S1E1', 'S1E2'],
    lastWatched: { season: 1, episode: 2, updatedAt: '2026-01-01T00:00:00.000Z' },
  };
  assert.equal(isEpisodeWatched(progress, 1, 1), true);
  assert.equal(isEpisodeWatched(progress, 1, 2), true);
  assert.equal(isEpisodeWatched(progress, 1, 3), false);
  assert.equal(isEpisodeWatched(progress, 2, 1), false);
});

test('toggleEpisodeWatched marks and unmarks episodes purely and updates lastWatched', () => {
  const t1 = '2026-01-01T10:00:00.000Z';
  const t2 = '2026-01-01T11:00:00.000Z';
  const t3 = '2026-01-01T12:00:00.000Z';

  const initial = { watched: [], lastWatched: null };
  const afterS1E1 = toggleEpisodeWatched(initial, 1, 1, t1);
  assert.deepEqual(initial, { watched: [], lastWatched: null });
  assert.deepEqual(afterS1E1, {
    watched: ['S1E1'],
    lastWatched: { season: 1, episode: 1, updatedAt: t1 },
  });

  const afterS1E2 = toggleEpisodeWatched(afterS1E1, 1, 2, t2);
  assert.deepEqual(afterS1E2, {
    watched: ['S1E1', 'S1E2'],
    lastWatched: { season: 1, episode: 2, updatedAt: t2 },
  });

  // Unwatching an earlier episode keeps lastWatched pointing at S1E2
  const afterUnwatchE1 = toggleEpisodeWatched(afterS1E2, 1, 1, t3);
  assert.deepEqual(afterUnwatchE1, {
    watched: ['S1E2'],
    lastWatched: { season: 1, episode: 2, updatedAt: t2 },
  });

  // Unwatching the lastWatched episode clears lastWatched when none remain
  const afterUnwatchAll = toggleEpisodeWatched(afterUnwatchE1, 1, 2, t3);
  assert.deepEqual(afterUnwatchAll, {
    watched: [],
    lastWatched: null,
  });

  // Unwatching the latest when another remains falls back to the remaining episode
  const afterUnwatchE2 = toggleEpisodeWatched(afterS1E2, 1, 2, t3);
  assert.deepEqual(afterUnwatchE2, {
    watched: ['S1E1'],
    lastWatched: { season: 1, episode: 1, updatedAt: t3 },
  });
});

test('getNextEpisodeToWatch returns S1E1 for unwatched shows and skips Season 0 specials', () => {
  const seasons = [
    { seasonNumber: 0, episodeCount: 4 },
    { seasonNumber: 1, episodeCount: 8 },
    { seasonNumber: 2, episodeCount: 10 },
  ];

  assert.deepEqual(getNextEpisodeToWatch(null, seasons), { seasonNumber: 1, episodeNumber: 1 });
  assert.deepEqual(getNextEpisodeToWatch({ watched: [], lastWatched: null }, seasons), {
    seasonNumber: 1,
    episodeNumber: 1,
  });
  assert.deepEqual(getNextEpisodeToWatch(null, []), { seasonNumber: 1, episodeNumber: 1 });
});

test('getNextEpisodeToWatch advances mid-season and skips already-watched episodes', () => {
  const seasons = [
    { seasonNumber: 1, episodeCount: 6 },
    { seasonNumber: 2, episodeCount: 6 },
  ];

  const midSeason = {
    watched: ['S1E1', 'S1E2', 'S1E3'],
    lastWatched: { season: 1, episode: 3, updatedAt: '2026-01-01T00:00:00.000Z' },
  };
  assert.deepEqual(getNextEpisodeToWatch(midSeason, seasons), {
    seasonNumber: 1,
    episodeNumber: 4,
  });

  // If S1E4 was already watched earlier, jump to S1E5
  const withSkip = {
    watched: ['S1E1', 'S1E4', 'S1E3'],
    lastWatched: { season: 1, episode: 3, updatedAt: '2026-01-01T00:00:00.000Z' },
  };
  assert.deepEqual(getNextEpisodeToWatch(withSkip, seasons), {
    seasonNumber: 1,
    episodeNumber: 5,
  });
});

test('getNextEpisodeToWatch rolls over to the next season when a season is complete', () => {
  const seasons = [
    { seasonNumber: 1, episodeCount: 3 },
    { seasonNumber: 2, episodeCount: 4 },
  ];

  const endOfSeason1 = {
    watched: ['S1E1', 'S1E2', 'S1E3'],
    lastWatched: { season: 1, episode: 3, updatedAt: '2026-01-01T00:00:00.000Z' },
  };
  assert.deepEqual(getNextEpisodeToWatch(endOfSeason1, seasons), {
    seasonNumber: 2,
    episodeNumber: 1,
  });
});

test('getNextEpisodeToWatch falls back to earlier unwatched episodes and returns null when all watched', () => {
  const seasons = [
    { seasonNumber: 1, episodeCount: 2 },
    { seasonNumber: 2, episodeCount: 2 },
  ];

  // Watched finale first, earlier episodes still unwatched
  const watchedFinaleOnly = {
    watched: ['S2E2'],
    lastWatched: { season: 2, episode: 2, updatedAt: '2026-01-01T00:00:00.000Z' },
  };
  assert.deepEqual(getNextEpisodeToWatch(watchedFinaleOnly, seasons), {
    seasonNumber: 1,
    episodeNumber: 1,
  });

  // All episodes watched across all seasons
  const allWatched = {
    watched: ['S1E1', 'S1E2', 'S2E1', 'S2E2'],
    lastWatched: { season: 2, episode: 2, updatedAt: '2026-01-01T00:00:00.000Z' },
  };
  assert.equal(getNextEpisodeToWatch(allWatched, seasons), null);
});

test('storage round-trip persists multiple shows under tv:<tmdbId> keys and handles corrupt data', async () => {
  const storage = createMemoryStorage();
  const t1 = '2026-02-01T00:00:00.000Z';
  const t2 = '2026-02-02T00:00:00.000Z';

  // Empty initially
  assert.deepEqual(await loadShowEpisodeProgress(1396, storage), {
    watched: [],
    lastWatched: null,
  });

  // Save two distinct shows
  const bbProgress = toggleEpisodeWatched(null, 1, 1, t1);
  const sopranosProgress = toggleEpisodeWatched(
    toggleEpisodeWatched(null, 1, 1, t1),
    1,
    2,
    t2,
  );

  await saveShowEpisodeProgress(1396, bbProgress, storage);
  await saveShowEpisodeProgress(1398, sopranosProgress, storage);

  const loadedBB = await loadShowEpisodeProgress(1396, storage);
  const loadedSopranos = await loadShowEpisodeProgress(1398, storage);
  assert.deepEqual(loadedBB, bbProgress);
  assert.deepEqual(loadedSopranos, sopranosProgress);

  const all = await loadAllEpisodeProgress(storage);
  assert.deepEqual(Object.keys(all).sort(), ['tv:1396', 'tv:1398']);
  assert.deepEqual(all['tv:1396'], bbProgress);
  assert.deepEqual(all['tv:1398'], sopranosProgress);

  // Clearing a show removes it cleanly without disturbing other shows
  await saveShowEpisodeProgress(1396, { watched: [], lastWatched: null }, storage);
  assert.deepEqual(await loadShowEpisodeProgress(1396, storage), {
    watched: [],
    lastWatched: null,
  });
  const afterClear = await loadAllEpisodeProgress(storage);
  assert.deepEqual(Object.keys(afterClear), ['tv:1398']);

  // Corrupt JSON fails gracefully
  const corruptStorage = createMemoryStorage([[EPISODE_PROGRESS_STORAGE_KEY, '{not-json']]);
  assert.deepEqual(await loadAllEpisodeProgress(corruptStorage), {});
  assert.deepEqual(await loadShowEpisodeProgress(1396, corruptStorage), {
    watched: [],
    lastWatched: null,
  });
});
