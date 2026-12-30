import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Minimal synchronous React hook harness so we can test usePeopleController
// directly under `node --test` without a React Native runtime.
const hookStates = [];
let hookCursor = 0;

function resetHooks() {
  hookStates.length = 0;
  hookCursor = 0;
}

function renderHook(fn) {
  hookCursor = 0;
  return fn();
}

const mockTmdb = {
  fetchPersonFilmography: async () => ({ results: [], rails: [], profileUrl: null, total: 0 }),
  fetchProductionCompanyCatalog: async () => ({ results: [], profileUrl: null, total: 0 }),
};

const pushedRoutes = [];
const mockNavRef = {
  pushOnCurrentTab(screenName, params) {
    pushedRoutes.push({ via: 'tab', screenName, params });
  },
};

globalThis.__PEOPLE_TEST_HOOKS__ = {
  useState(initial) {
    const idx = hookCursor++;
    if (!(idx in hookStates)) {
      hookStates[idx] = typeof initial === 'function' ? initial() : initial;
    }
    const setState = (updater) => {
      hookStates[idx] = typeof updater === 'function' ? updater(hookStates[idx]) : updater;
    };
    return [hookStates[idx], setState];
  },
  useCallback(fn) {
    hookCursor++;
    return fn;
  },
  useRef(initial) {
    const idx = hookCursor++;
    if (!(idx in hookStates)) {
      hookStates[idx] = { current: initial };
    }
    return hookStates[idx];
  },
};
globalThis.__PEOPLE_TEST_TMDB__ = mockTmdb;
globalThis.__PEOPLE_TEST_NAV__ = mockNavRef;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react' && context.parentURL?.includes('usePeopleController.js')) {
      return { url: 'people-test://react', shortCircuit: true };
    }
    if (specifier === '../lib/tmdb' && context.parentURL?.includes('usePeopleController.js')) {
      return { url: 'people-test://tmdb', shortCircuit: true };
    }
    if (
      specifier === '../navigation/navigationRef' &&
      context.parentURL?.includes('usePeopleController.js')
    ) {
      return { url: 'people-test://nav', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'people-test://react') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          export const useState = (...a) => globalThis.__PEOPLE_TEST_HOOKS__.useState(...a);
          export const useCallback = (...a) => globalThis.__PEOPLE_TEST_HOOKS__.useCallback(...a);
          export const useRef = (...a) => globalThis.__PEOPLE_TEST_HOOKS__.useRef(...a);
        `,
      };
    }
    if (url === 'people-test://tmdb') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          export const fetchPersonFilmography = (...a) => globalThis.__PEOPLE_TEST_TMDB__.fetchPersonFilmography(...a);
          export const fetchProductionCompanyCatalog = (...a) => globalThis.__PEOPLE_TEST_TMDB__.fetchProductionCompanyCatalog(...a);
        `,
      };
    }
    if (url === 'people-test://nav') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          export const pushOnCurrentTab = (...a) => globalThis.__PEOPLE_TEST_NAV__.pushOnCurrentTab(...a);
        `,
      };
    }
    return nextLoad(url, context);
  },
});

const { usePeopleController } = await import('../src/hooks/usePeopleController.js');

function createMockNavigation() {
  const stack = [];
  return {
    stack,
    push(screenName, params) {
      stack.push({ screenName, params });
    },
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('Person A -> Person B -> Back preserves Person A entry keyed by filmographyId', async () => {
  resetHooks();
  const nav = createMockNavigation();
  const errors = [];
  const deps = {
    openResolvedDetail: async () => {},
    handleRequestError: (err, msg) => errors.push({ err, msg }),
    setOfflineBanner: () => {},
  };

  mockTmdb.fetchPersonFilmography = async (id, name) => ({
    results: [{ tmdbId: id * 10, title: `${name} Film` }],
    rails: [{ key: 'acting', title: 'Acting', items: [{ tmdbId: id * 10 }] }],
    profileUrl: `https://img/${id}.jpg`,
    total: 1,
  });

  let ctl = renderHook(() => usePeopleController(deps));
  await ctl.handlePersonPress(101, 'Person A', 'cast', nav);
  ctl = renderHook(() => usePeopleController(deps));

  assert.equal(nav.stack.length, 1);
  const idA = nav.stack[0].params.filmographyId;
  assert.ok(idA);
  assert.equal(ctl.filmographies[idA].person.name, 'Person A');
  assert.equal(ctl.filmographies[idA].results[0].title, 'Person A Film');
  assert.equal(ctl.filmographyPerson.name, 'Person A');

  // Navigate to Person B on top of Person A
  await ctl.handlePersonPress(202, 'Person B', 'director', nav);
  ctl = renderHook(() => usePeopleController(deps));

  assert.equal(nav.stack.length, 2);
  const idB = nav.stack[1].params.filmographyId;
  assert.notEqual(idA, idB);

  // Person A's entry is untouched while Person B is active
  assert.equal(ctl.filmographies[idA].person.name, 'Person A');
  assert.equal(ctl.filmographies[idA].results[0].title, 'Person A Film');
  assert.equal(ctl.filmographies[idB].person.name, 'Person B');
  assert.equal(ctl.filmographies[idB].results[0].title, 'Person B Film');
  assert.equal(ctl.filmographyPerson.name, 'Person B');

  // Back out of Person B (screen unmounts and calls releaseFilmography)
  ctl.releaseFilmography(idB);
  ctl = renderHook(() => usePeopleController(deps));

  assert.equal(ctl.filmographies[idB], undefined);
  assert.equal(ctl.filmographies[idA].person.name, 'Person A');
  // Backward-compatible flat fields fall back to Person A
  assert.equal(ctl.filmographyPerson.name, 'Person A');
  assert.equal(ctl.filmographyResults[0].title, 'Person A Film');
  assert.equal(errors.length, 0);
});

test('out-of-order async filmography fetches resolve into their own push IDs without cross-overwriting', async () => {
  resetHooks();
  const nav = createMockNavigation();
  const deps = {
    openResolvedDetail: async () => {},
    handleRequestError: () => {},
    setOfflineBanner: () => {},
  };

  const deferredA = createDeferred();
  const deferredB = createDeferred();
  mockTmdb.fetchPersonFilmography = (id) => (id === 301 ? deferredA.promise : deferredB.promise);

  let ctl = renderHook(() => usePeopleController(deps));
  const pA = ctl.handlePersonPress(301, 'Slow Actor', 'cast', nav);
  ctl = renderHook(() => usePeopleController(deps));
  const idA = nav.stack[0].params.filmographyId;
  assert.equal(ctl.filmographies[idA].loading, true);

  const pB = ctl.handlePersonPress(302, 'Fast Actor', 'cast', nav);
  ctl = renderHook(() => usePeopleController(deps));
  const idB = nav.stack[1].params.filmographyId;
  assert.equal(ctl.filmographies[idB].loading, true);

  // Person B resolves first
  deferredB.resolve({
    results: [{ tmdbId: 2, title: 'Fast Film' }],
    rails: [],
    profileUrl: 'https://img/fast.jpg',
    total: 1,
  });
  await pB;
  ctl = renderHook(() => usePeopleController(deps));

  assert.equal(ctl.filmographies[idB].loading, false);
  assert.equal(ctl.filmographies[idB].results[0].title, 'Fast Film');
  assert.equal(ctl.filmographies[idA].loading, true);
  assert.equal(ctl.filmographies[idA].person.name, 'Slow Actor');

  // Person A resolves second — fills idA without touching idB
  deferredA.resolve({
    results: [{ tmdbId: 1, title: 'Slow Film' }],
    rails: [],
    profileUrl: 'https://img/slow.jpg',
    total: 1,
  });
  await pA;
  ctl = renderHook(() => usePeopleController(deps));

  assert.equal(ctl.filmographies[idA].loading, false);
  assert.equal(ctl.filmographies[idA].results[0].title, 'Slow Film');
  assert.equal(ctl.filmographies[idB].results[0].title, 'Fast Film');
});

test('releasing a screen mid-flight ignores late resolution and suppresses error handler', async () => {
  resetHooks();
  const nav = createMockNavigation();
  const errors = [];
  const deps = {
    openResolvedDetail: async () => {},
    handleRequestError: (err, msg) => errors.push({ err, msg }),
    setOfflineBanner: () => {},
  };

  const deferred = createDeferred();
  mockTmdb.fetchPersonFilmography = () => deferred.promise;

  let ctl = renderHook(() => usePeopleController(deps));
  const pending = ctl.handlePersonPress(401, 'Cancelled Person', 'cast', nav);
  ctl = renderHook(() => usePeopleController(deps));
  const id = nav.stack[0].params.filmographyId;

  ctl.releaseFilmography(id);
  deferred.reject(new Error('network down'));
  await pending;
  ctl = renderHook(() => usePeopleController(deps));

  assert.equal(ctl.filmographies[id], undefined);
  assert.equal(errors.length, 0);
});

test('handleCollectionPress and handleCompanyPress push distinct filmographyId entries', async () => {
  resetHooks();
  const nav = createMockNavigation();
  const deps = {
    openResolvedDetail: async () => {},
    handleRequestError: () => {},
    setOfflineBanner: () => {},
  };

  mockTmdb.fetchProductionCompanyCatalog = async () => ({
    results: [{ tmdbId: 99, title: 'A24 Film' }],
    profileUrl: 'https://img/a24.png',
    total: 42,
  });

  let ctl = renderHook(() => usePeopleController(deps));
  await ctl.handleCompanyPress(501, 'A24', 'https://img/a24.png', nav);
  ctl = renderHook(() => usePeopleController(deps));
  const companyId = nav.stack[0].params.filmographyId;

  ctl.handleCollectionPress(
    { id: 601, name: 'Dune Collection', posterUrl: null, parts: [{ tmdbId: 1 }, { tmdbId: 2 }] },
    1,
    nav,
  );
  ctl = renderHook(() => usePeopleController(deps));
  const collectionId = nav.stack[1].params.filmographyId;

  assert.notEqual(companyId, collectionId);
  assert.equal(ctl.filmographies[companyId].person.name, 'A24');
  assert.equal(ctl.filmographies[companyId].person.total, 42);
  assert.equal(ctl.filmographies[collectionId].person.name, 'Dune Collection');
  assert.equal(ctl.filmographies[collectionId].results.length, 2);
});
