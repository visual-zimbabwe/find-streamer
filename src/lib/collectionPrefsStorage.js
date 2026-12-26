import AsyncStorage from '@react-native-async-storage/async-storage';

const KEYS = {
  searchQuery: 'find-streamer/collections/search-query',
  pinnedIds: 'find-streamer/collections/pinned-ids',
  sectionCollapsed: 'find-streamer/collections/section-collapsed',
  viewPrefs: 'find-streamer/franchises/view-prefs',
};

const DEFAULT_SECTION_COLLAPSED = {
  library: true,
  pinned: true,
};

const DEFAULT_VIEW_PREFS = {
  scope: 'catalog',
  groupBy: 'popular',
  sortMode: 'popular',
};

export async function loadCollectionSearchQuery() {
  const value = await AsyncStorage.getItem(KEYS.searchQuery);
  return typeof value === 'string' ? value : '';
}

export async function saveCollectionSearchQuery(query) {
  await AsyncStorage.setItem(KEYS.searchQuery, query || '');
}

export async function loadPinnedCollectionIds() {
  const raw = await AsyncStorage.getItem(KEYS.pinnedIds);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function savePinnedCollectionIds(ids) {
  await AsyncStorage.setItem(KEYS.pinnedIds, JSON.stringify(ids));
}

export async function loadCollectionSectionCollapsed() {
  const raw = await AsyncStorage.getItem(KEYS.sectionCollapsed);
  if (!raw) return { ...DEFAULT_SECTION_COLLAPSED };
  try {
    const parsed = JSON.parse(raw);
    return {
      library: parsed.library !== false,
      pinned: parsed.pinned !== false,
    };
  } catch {
    return { ...DEFAULT_SECTION_COLLAPSED };
  }
}

export async function saveCollectionSectionCollapsed(state) {
  await AsyncStorage.setItem(
    KEYS.sectionCollapsed,
    JSON.stringify({
      library: state.library !== false,
      pinned: state.pinned !== false,
    }),
  );
}

export async function loadFranchiseViewPrefs() {
  const raw = await AsyncStorage.getItem(KEYS.viewPrefs);
  if (!raw) return { ...DEFAULT_VIEW_PREFS };
  try {
    const parsed = JSON.parse(raw);
    return {
      scope: ['catalog', 'library', 'pinned'].includes(parsed.scope) ? parsed.scope : 'catalog',
      groupBy: ['popular', 'type', 'region', 'az'].includes(parsed.groupBy)
        ? parsed.groupBy
        : 'popular',
      sortMode: ['popular', 'rating', 'az', 'count', 'newest'].includes(parsed.sortMode)
        ? parsed.sortMode
        : 'popular',
    };
  } catch {
    return { ...DEFAULT_VIEW_PREFS };
  }
}

export async function saveFranchiseViewPrefs(prefs) {
  await AsyncStorage.setItem(
    KEYS.viewPrefs,
    JSON.stringify({
      scope: prefs?.scope || 'catalog',
      groupBy: prefs?.groupBy || 'popular',
      sortMode: prefs?.sortMode || 'popular',
    }),
  );
}
