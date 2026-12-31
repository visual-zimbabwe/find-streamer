import React, { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GENRE_STATE } from '../lib/genreTriState';
import { GOLD_ACCENT } from '../theme/programme';
import { GenreChipSkeleton } from './SkeletonLoaders';
import {
  ACTIVE_GOLD_GRADIENT,
  ACTIVE_GOLD_INK,
  DiscoverChip,
} from './DiscoverChip';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

// Curated featured genres shown inline on Discover so the section stays compact
// and scannable. Any included/excluded genre outside this set is automatically
// pinned inline so active filters are always visible without opening the sheet.
const FEATURED_MOVIE_GENRE_IDS = [18, 35, 53, 28, 878, 80, 27, 10749];
const FEATURED_TV_GENRE_IDS = [18, 35, 80, 10765, 9648, 10759, 99, 16];

const MOVIE_GENRE_CATEGORIES = [
  {
    key: 'essentials',
    label: 'Essentials',
    ids: [18, 35, 10749, 10751, 99],
  },
  {
    key: 'action_thrills',
    label: 'Action & Thrills',
    ids: [28, 12, 53, 80, 9648, 27, 10752],
  },
  {
    key: 'craft',
    label: 'Imagination & Craft',
    ids: [878, 14, 16, 36, 10402, 37, 10770],
  },
];

const TV_GENRE_CATEGORIES = [
  {
    key: 'essentials',
    label: 'Essentials',
    ids: [18, 35, 99, 10751, 10764],
  },
  {
    key: 'action_thrills',
    label: 'Action & Thrills',
    ids: [10759, 80, 9648, 10768],
  },
  {
    key: 'specialty',
    label: 'Imagination & Specialty',
    ids: [10765, 16, 10762, 37, 10763, 10766, 10767],
  },
];

function buildCategorizedGenres(genres, mediaType) {
  const categories = mediaType === 'tv' ? TV_GENRE_CATEGORIES : MOVIE_GENRE_CATEGORIES;
  const byId = new Map((genres || []).map((g) => [g.id, g]));
  const placed = new Set();
  const groups = [];

  for (const cat of categories) {
    const items = [];
    for (const id of cat.ids) {
      const g = byId.get(id);
      if (g && !placed.has(g.id)) {
        placed.add(g.id);
        items.push(g);
      }
    }
    if (items.length > 0) {
      groups.push({ key: cat.key, label: cat.label, items });
    }
  }

  const remaining = (genres || []).filter((g) => !placed.has(g.id));
  if (remaining.length > 0) {
    groups.push({ key: 'more', label: 'More', items: remaining });
  }
  return groups;
}

function GenrePickerModal({
  visible,
  onClose,
  mediaType,
  genres,
  genreIds,
  excludeGenreIds,
  onApplyGenre,
  onClearAll,
  colors: c,
  typography,
  radii,
}) {
  const [query, setQuery] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!visible) return undefined;
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvt, (e) =>
      setKeyboardHeight(e.endCoordinates?.height ?? 0),
    );
    const hideSub = Keyboard.addListener(hideEvt, () => setKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible]);

  const handleClose = () => {
    setQuery('');
    setKeyboardHeight(0);
    onClose();
  };

  const trimmedQuery = query.trim().toLowerCase();

  const filteredFlat = useMemo(() => {
    if (!trimmedQuery) return null;
    return (genres || []).filter((g) => g.name.toLowerCase().includes(trimmedQuery));
  }, [genres, trimmedQuery]);

  const categorizedGroups = useMemo(
    () => buildCategorizedGenres(genres, mediaType),
    [genres, mediaType],
  );

  const activeCount = genreIds.length + excludeGenreIds.length;
  const activeGenres = useMemo(() => {
    const byId = new Map((genres || []).map((g) => [g.id, g]));
    const list = [];
    for (const id of genreIds) {
      const g = byId.get(id);
      if (g) list.push({ ...g, state: GENRE_STATE.INCLUDE });
    }
    for (const id of excludeGenreIds) {
      const g = byId.get(id);
      if (g) list.push({ ...g, state: GENRE_STATE.EXCLUDE });
    }
    return list;
  }, [genres, genreIds, excludeGenreIds]);

  const stateFor = (id) => {
    if (genreIds.includes(id)) return GENRE_STATE.INCLUDE;
    if (excludeGenreIds.includes(id)) return GENRE_STATE.EXCLUDE;
    return GENRE_STATE.NEUTRAL;
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <View style={styles.modalOverlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
        <View style={[styles.modalAnchor, { paddingBottom: keyboardHeight }]}>
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: c.surface,
                borderTopLeftRadius: radii.xl,
                borderTopRightRadius: radii.xl,
                paddingBottom:
                  keyboardHeight > 0
                    ? 16
                    : Math.max(insets.bottom || 0, Platform.OS === 'android' ? 48 : 0) + 16,
              },
            ]}
          >
            {/* Drag handle indicator */}
            <View style={[styles.sheetHandle, { backgroundColor: c.outlineVariant }]} />

            {/* Header */}
            <View style={styles.modalHeader}>
              <Text
                style={[
                  { color: c.onSurface, ...typography.titleMd, fontWeight: '700', flex: 1 },
                ]}
                numberOfLines={1}
              >
                All Genres
                {activeCount > 0 ? (
                  <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm }]}>
                    {`  ·  ${activeCount}`}
                  </Text>
                ) : null}
              </Text>
              {activeCount > 0 && (
                <Pressable
                  onPress={onClearAll}
                  hitSlop={10}
                  style={styles.headerAction}
                  accessibilityRole="button"
                  accessibilityLabel="Clear all genres"
                >
                  <Text style={[{ color: c.onSurfaceVariant, ...typography.labelSm, fontWeight: '700' }]}>
                    Clear
                  </Text>
                </Pressable>
              )}
              <Pressable
                onPress={handleClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Done selecting genres"
              >
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '800' }]}>
                  Done
                </Text>
              </Pressable>
            </View>

            <Text style={[styles.modalHint, { color: c.onSurfaceVariant, ...typography.labelSm }]}>
              Tap to include · Hold to exclude
            </Text>

            {/* Active summary strip */}
            {activeGenres.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.activeStripRow}
                style={styles.activeStripScroll}
              >
                {activeGenres.map((g) => (
                  <DiscoverChip
                    key={`active:${g.id}`}
                    label={g.name}
                    state={g.state}
                    onGesture={(gesture) => onApplyGenre(g.id, gesture)}
                    colors={c}
                    typography={typography}
                  />
                ))}
              </ScrollView>
            )}

            {/* Borderless tonal search input */}
            <View
              style={[
                styles.searchBox,
                { backgroundColor: c.surfaceContainerHighest, borderRadius: radii.md },
              ]}
            >
              <Ionicons
                name="search-outline"
                size={16}
                color={c.onSurfaceVariant}
                style={{ marginRight: 8 }}
              />
              <TextInput
                style={[styles.searchInput, { color: c.onSurface, ...typography.bodyMd }]}
                placeholder="Filter genres…"
                placeholderTextColor={c.onSurfaceVariant}
                selectionColor={GOLD_ACCENT}
                cursorColor={GOLD_ACCENT}
                textAlignVertical="center"
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
              />
              {query.length > 0 && (
                <Pressable
                  onPress={() => setQuery('')}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear genre search"
                >
                  <Ionicons name="close-circle-outline" size={18} color={c.onSurfaceVariant} />
                </Pressable>
              )}
            </View>

            {/* Categorized or filtered genre list */}
            <ScrollView
              style={{ maxHeight: keyboardHeight > 0 ? 240 : 380 }}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {filteredFlat ? (
                filteredFlat.length === 0 ? (
                  <Text
                    style={[
                      styles.emptyText,
                      { color: c.onSurfaceVariant, ...typography.bodyMd },
                    ]}
                  >
                    No matching genres
                  </Text>
                ) : (
                  <View style={styles.chipWrap}>
                    {filteredFlat.map((genre) => (
                      <DiscoverChip
                        key={genre.id}
                        label={genre.name}
                        state={stateFor(genre.id)}
                        onGesture={(gesture) => onApplyGenre(genre.id, gesture)}
                        accessibilityLabel={`${genre.name} genre`}
                        colors={c}
                        typography={typography}
                      />
                    ))}
                  </View>
                )
              ) : (
                categorizedGroups.map((group, idx) => (
                  <View key={group.key} style={idx > 0 ? styles.categoryBlock : undefined}>
                    <Text
                      style={[
                        styles.categoryLabel,
                        { color: c.onSurfaceVariant, ...typography.labelSm },
                      ]}
                    >
                      {group.label}
                    </Text>
                    <View style={styles.chipWrap}>
                      {group.items.map((genre) => (
                        <DiscoverChip
                          key={genre.id}
                          label={genre.name}
                          state={stateFor(genre.id)}
                          onGesture={(gesture) => onApplyGenre(genre.id, gesture)}
                          accessibilityLabel={`${genre.name} genre`}
                          colors={c}
                          typography={typography}
                        />
                      ))}
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Redesigned Genres section for Discover.
 *
 * Displays a compact curated row of top genres (+ any active included/excluded
 * genres automatically pinned inline) with a sleek "+N more" trigger opening a
 * categorized, searchable tri-state Genre Picker sheet.
 */
export const DiscoverGenreSection = React.memo(function DiscoverGenreSection({
  mediaType = 'movie',
  genres = [],
  genresLoading = false,
  genreIds = [],
  genreLogic = 'AND',
  excludeGenreIds = [],
  onApplyGenre,
  onUpdateGenreLogic,
  onClearAll,
  colors: c,
  typography,
  radii,
}) {
  const [modalVisible, setModalVisible] = useState(false);

  const hasAnySelection = genreIds.length > 0 || excludeGenreIds.length > 0;
  const activeCount = genreIds.length + excludeGenreIds.length;

  const { inlineGenres, hiddenCount } = useMemo(() => {
    if (!Array.isArray(genres) || genres.length === 0) {
      return { inlineGenres: [], hiddenCount: 0 };
    }
    const featuredIds =
      mediaType === 'tv' ? FEATURED_TV_GENRE_IDS : FEATURED_MOVIE_GENRE_IDS;
    const byId = new Map(genres.map((g) => [g.id, g]));
    const activeSet = new Set([...genreIds, ...excludeGenreIds]);

    const visible = [];
    const seen = new Set();

    // 1. Always pin any active included/excluded genres first so the user sees
    //    their selections immediately even if they came from the "All Genres" sheet.
    for (const id of [...genreIds, ...excludeGenreIds]) {
      const g = byId.get(id);
      if (g && !seen.has(g.id)) {
        seen.add(g.id);
        visible.push(g);
      }
    }

    // 2. Fill with curated featured genres up to 8 total (or keep all active + featured).
    for (const id of featuredIds) {
      const g = byId.get(id);
      if (g && !seen.has(g.id)) {
        seen.add(g.id);
        visible.push(g);
      }
    }

    // Fallback if TMDB list uses unexpected IDs
    if (visible.length === 0) {
      for (const g of genres.slice(0, 8)) {
        seen.add(g.id);
        visible.push(g);
      }
    }

    const remaining = genres.filter((g) => !seen.has(g.id) && !activeSet.has(g.id)).length;
    return { inlineGenres: visible, hiddenCount: remaining };
  }, [genres, mediaType, genreIds, excludeGenreIds]);

  const stateFor = (id) => {
    if (genreIds.includes(id)) return GENRE_STATE.INCLUDE;
    if (excludeGenreIds.includes(id)) return GENRE_STATE.EXCLUDE;
    return GENRE_STATE.NEUTRAL;
  };

  return (
    <View>
      {/* Section Header */}
      <View style={styles.sectionRow}>
        <View style={styles.sectionTitleWrap}>
          <Text style={[styles.sectionLabel, { color: c.onSurface, ...typography.labelSm }]}>
            Genres
          </Text>
          {activeCount > 0 && (
            <Text style={[styles.activeCountText, { color: GOLD_ACCENT, ...typography.labelSm }]}>
              {activeCount}
            </Text>
          )}
        </View>
        <View style={styles.headerRight}>
          {hasAnySelection && (
            <Pressable
              onPress={onClearAll}
              hitSlop={8}
              style={styles.headerBtn}
              accessibilityRole="button"
              accessibilityLabel="Clear all genre filters"
            >
              <Text style={[{ color: c.onSurfaceVariant, ...typography.labelSm }]}>Clear</Text>
            </Pressable>
          )}
          {genres.length > inlineGenres.length && (
            <Pressable
              onPress={() => setModalVisible(true)}
              hitSlop={8}
              style={styles.headerBtn}
              accessibilityRole="button"
              accessibilityLabel="Browse all genres"
            >
              <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700' }]}>
                All ({genres.length})
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* AND / OR combinator — only shown when 2+ genres are included */}
      {genreIds.length > 1 && (
        <View style={styles.logicRow}>
          <Text style={[{ color: c.onSurfaceVariant, ...typography.labelSm, marginRight: 8 }]}>
            Match
          </Text>
          <View
            style={[
              styles.logicPill,
              { backgroundColor: c.surfaceContainerHighest, borderRadius: 8 },
            ]}
          >
            {['AND', 'OR'].map((mode) => {
              const active = genreLogic === mode;
              return (
                <Pressable
                  key={mode}
                  onPress={() => onUpdateGenreLogic(mode)}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${mode} genre matching`}
                  accessibilityState={{ selected: active }}
                >
                  {active ? (
                    <LinearGradient
                      colors={ACTIVE_GOLD_GRADIENT}
                      start={GRADIENT_START}
                      end={GRADIENT_END}
                      style={[styles.logicOption, { borderRadius: 6 }]}
                    >
                      <Text
                        style={[{ color: ACTIVE_GOLD_INK, ...typography.labelSm, fontWeight: '800' }]}
                      >
                        {mode}
                      </Text>
                    </LinearGradient>
                  ) : (
                    <View style={styles.logicOption}>
                      <Text
                        style={[
                          { color: c.onSurfaceVariant, ...typography.labelSm, fontWeight: '600' },
                        ]}
                      >
                        {mode}
                      </Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
          <Text
            style={[{ color: c.onSurfaceVariant, ...typography.labelSm, marginLeft: 8, flex: 1 }]}
            numberOfLines={1}
          >
            {genreLogic === 'AND' ? 'all included' : 'any included'}
          </Text>
        </View>
      )}

      {/* Curated Inline Chips + "+N more" trigger */}
      {genresLoading ? (
        <GenreChipSkeleton count={8} />
      ) : (
        <View style={styles.chipWrap}>
          {inlineGenres.map((genre) => (
            <DiscoverChip
              key={genre.id}
              label={genre.name}
              state={stateFor(genre.id)}
              onGesture={(gesture) => onApplyGenre(genre.id, gesture)}
              accessibilityLabel={`${genre.name} genre`}
              colors={c}
              typography={typography}
            />
          ))}
          {hiddenCount > 0 && (
            <DiscoverChip
              label={`+${hiddenCount} more`}
              trailingIcon="chevron-forward"
              accentText
              onPress={() => setModalVisible(true)}
              accessibilityLabel={`Browse ${hiddenCount} more genres`}
              colors={c}
              typography={typography}
            />
          )}
        </View>
      )}

      <GenrePickerModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        mediaType={mediaType}
        genres={genres}
        genreIds={genreIds}
        excludeGenreIds={excludeGenreIds}
        onApplyGenre={onApplyGenre}
        onClearAll={onClearAll}
        colors={c}
        typography={typography}
        radii={radii}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sectionTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionLabel: {
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    fontSize: 11,
  },
  activeCountText: {
    fontWeight: '800',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  headerBtn: {
    paddingVertical: 2,
  },
  logicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  logicPill: {
    flexDirection: 'row',
    padding: 2,
  },
  logicOption: {
    minHeight: 28,
    minWidth: 44,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
    justifyContent: 'flex-end',
  },
  modalAnchor: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerAction: {
    marginRight: 16,
  },
  modalHint: {
    marginBottom: 16,
  },
  activeStripScroll: {
    maxHeight: 40,
    marginBottom: 12,
  },
  activeStripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    minHeight: 44,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    minHeight: 36,
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: 4,
    includeFontPadding: false,
  },
  modalScrollContent: {
    paddingBottom: 16,
  },
  categoryBlock: {
    marginTop: 24,
  },
  categoryLabel: {
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    fontSize: 10,
    marginBottom: 8,
  },
  emptyText: {
    textAlign: 'center',
    marginTop: 24,
  },
});
