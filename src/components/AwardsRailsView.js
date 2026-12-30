import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { ContentRail } from './ContentRail';
import { GlassIconButton } from './GlassIconButton';
import { ProgrammeSectionHeader } from './ProgrammeSectionHeader';
import { ProgrammeBadge } from './ProgrammeBadge';
import {
  getAwardCeremonyRows,
  getAwardsCeremonies,
  getTvAwardsCeremonies,
  getAllHonorsWinners,
} from '../lib/awardsCatalog';
import { watchlistEntryKey } from '../lib/watchlistModel';
import { GOLD_ACCENT, GOLD_DIM, GRID_PAD } from '../theme/programme';
import { hugLabel } from '../utils/labelText';
import { scale } from '../utils/responsive';

const CEREMONY_GROUPS = [
  { id: 'all', label: 'All Honors' },
  { id: 'big_three', label: 'The Big Three' },
  { id: 'academies', label: 'Academies' },
  { id: 'television', label: 'Television' },
  { id: 'critics', label: 'Critics Circles' },
  { id: 'festivals', label: 'Festivals' },
  { id: 'world', label: 'World Cinema' },
];

const GROUP_CEREMONY_IDS = {
  big_three: new Set(['cannes', 'venice', 'berlin']),
  academies: new Set([
    'oscars_picture',
    'oscars_international',
    'oscars_animated',
    'oscars_documentary',
    'golden_globe_drama',
    'golden_globe_comedy',
    'sag_cast',
    'pga_film',
    'dga_film',
    'bafta_film',
    'bafta_british',
    'bifa_film',
    'cesar',
    'goya',
    'efa',
    'david_di_donatello',
    'deutscher_filmpreis',
    'asian_film_awards',
    'japan_academy',
    'blue_dragon',
    'baeksang_film',
    'golden_horse',
    'hong_kong_awards',
    'platino_film',
    'ariel',
    'guldbagge',
    'bodil',
    'brazilian_cinema',
    'canadian_screen_awards',
    'aacta',
    'national_film_awards_india',
  ]),
  television: new Set(getTvAwardsCeremonies().map((c) => c.id)),
  critics: new Set([
    'critics_choice_movie',
    'nyfcc',
    'nbr',
    'lafca',
    'nsfc',
    'lfcc_film',
    'cahiers_du_cinema',
    'kinema_junpo',
    'spirit_awards',
    'gotham_awards',
    'critics_choice_tv',
    'tca_program_of_year',
    'acs_france',
  ]),
  festivals: new Set([
    'sundance',
    'tiff',
    'locarno',
    'san_sebastian',
    'karlovy_vary',
    'rotterdam',
    'filmfest_munchen',
    'london_film_fest',
    'busan_new_currents',
    'sydney_film_fest',
    'goteborg',
    'sitges',
    'annecy_animation',
    'fespaco',
    'series_mania',
    'canneseries',
    'monte_carlo_tv',
    'banff_rockie',
    'annecy_annie_tv_animation',
  ]),
  world: new Set([
    'tokyo',
    'mar_del_plata',
    'iffi',
    'shanghai',
    'aacta_international',
    'david_di_donatello',
    'deutscher_filmpreis',
    'asian_film_awards',
    'japan_academy',
    'kinema_junpo',
    'blue_dragon',
    'baeksang_film',
    'golden_horse',
    'hong_kong_awards',
    'platino_film',
    'ariel',
    'guldbagge',
    'bodil',
    'brazilian_cinema',
    'fespaco',
    'cahiers_du_cinema',
    'canadian_screen_awards',
    'national_film_awards_india',
    'busan_new_currents',
    'sydney_film_fest',
    'goteborg',
    'sitges',
    'filmfest_munchen',
    'baeksang_tv_drama',
    'blue_dragon_series',
    'seoul_drama_awards',
    'tokyo_drama_awards',
    'golden_bell_tv',
    'grimme_preis',
    'deutscher_fernsehpreis',
    'premios_feroz_tv',
    'premios_ondas_tv',
    'premios_platino_tv',
    'nastri_dargento_serie',
  ]),
};

const AwardsSearchBar = React.memo(function AwardsSearchBar({
  searchQuery,
  onChangeSearch,
  onClearSearch,
  colors,
  typography,
  radii,
}) {
  return (
    <View
      style={[
        styles.searchBox,
        {
          backgroundColor: colors.surfaceContainerHigh,
          borderRadius: radii.lg,
        },
      ]}
    >
      <Ionicons name="search-outline" size={17} color={GOLD_ACCENT} style={styles.searchIcon} />
      <TextInput
        style={[styles.searchInput, { color: colors.onSurface, ...typography.bodyMd }]}
        placeholder="Search ceremonies, laureates & directors…"
        placeholderTextColor={colors.onSurfaceVariant}
        value={searchQuery}
        onChangeText={onChangeSearch}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityLabel="Search awards and laureates"
      />
      {searchQuery.length > 0 && (
        <TouchableOpacity
          onPress={onClearSearch}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
        >
          <Ionicons name="close-circle" size={17} color={colors.onSurfaceVariant} />
        </TouchableOpacity>
      )}
    </View>
  );
});

const AwardsHeader = React.memo(function AwardsHeader({
  ceremoniesCount,
  winnersCount,
  searchQuery,
  onChangeSearch,
  onClearSearch,
  activeGroup,
  onSelectGroup,
  onOpenNavigator,
  colors,
  typography,
  radii,
}) {
  return (
    <View style={styles.headerContainer}>
      <ProgrammeSectionHeader
        eyebrow="GLOBAL CINEMA HONORS"
        title="Prestigious Awards & Laureates"
        subtitle={`${ceremoniesCount} Premier Honors · ${winnersCount.toLocaleString()} Acclaimed Laureates`}
        titleVariant="titleLg"
        align="center"
      />

      <AwardsSearchBar
        searchQuery={searchQuery}
        onChangeSearch={onChangeSearch}
        onClearSearch={onClearSearch}
        colors={colors}
        typography={typography}
        radii={radii}
      />

      <View style={styles.filterRow}>
        <View style={styles.pillsScrollWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillsScroll}
          >
            {CEREMONY_GROUPS.map((group) => {
              const isSelected = activeGroup === group.id;
              return (
                <TouchableOpacity
                  key={group.id}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: isSelected ? GOLD_ACCENT + '24' : colors.surfaceContainerHigh,
                      borderColor: isSelected ? GOLD_ACCENT : 'transparent',
                      borderRadius: radii.full,
                    },
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    onSelectGroup(group.id);
                  }}
                  activeOpacity={0.78}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.filterPillText,
                      {
                        color: isSelected ? GOLD_ACCENT : colors.onSurfaceVariant,
                        fontWeight: isSelected ? '800' : '600',
                        ...typography.labelSm,
                      },
                    ]}
                  >
                    {hugLabel(group.label)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <LinearGradient
            colors={['transparent', colors.background]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.pillsRightFade}
            pointerEvents="none"
          />
        </View>

        <TouchableOpacity
          style={[
            styles.fastIndexButton,
            {
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: radii.full,
            },
          ]}
          onPress={() => {
            Haptics.selectionAsync();
            onOpenNavigator();
          }}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Open ceremony navigator"
        >
          <Ionicons name="list-outline" size={16} color={GOLD_ACCENT} />
          <Text style={[styles.fastIndexText, { color: colors.onSurface, ...typography.labelSm }]}>
            Ceremonies
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
});

const getAwardRankBadge = (film) => film.awardYear || null;
const ceremonyKeyExtractor = (item) => item.category.id;
const navigatorKeyExtractor = (item) => item.id;

const AwardRailRow = React.memo(function AwardRailRow({
  row,
  colors,
  typography,
  radii,
  savedKeys,
  onSelectItem,
  onSaveCollection,
}) {
  const cat = row.category;
  const savedCount = useMemo(
    () =>
      savedKeys && row.items
        ? row.items.filter((item) => savedKeys.has(watchlistEntryKey(item))).length
        : 0,
    [savedKeys, row.items],
  );
  const isFullySaved = savedCount === row.items.length && row.items.length > 0;
  const isPartiallySaved = savedCount > 0 && !isFullySaved;

  const handleSaveAll = useCallback(() => {
    onSaveCollection?.({
      id: cat.id,
      title: cat.fullName || cat.label,
      items: row.items,
    });
  }, [onSaveCollection, cat.id, cat.fullName, cat.label, row.items]);

  const headerRight = useMemo(
    () =>
      onSaveCollection ? (
        <TouchableOpacity
          style={[
            styles.saveAllButton,
            {
              backgroundColor: isFullySaved ? GOLD_ACCENT + '24' : colors.surfaceContainerHigh,
              borderRadius: radii.full,
            },
          ]}
          onPress={handleSaveAll}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`Save all ${row.items.length} films from ${cat.label}`}
        >
          <Text
            style={[
              styles.saveAllText,
              {
                color: isFullySaved || isPartiallySaved ? GOLD_ACCENT : colors.onSurfaceVariant,
                ...typography.labelSm,
              },
            ]}
          >
            {isFullySaved
              ? `Saved (${savedCount})`
              : isPartiallySaved
              ? `Save (${savedCount}/${row.items.length})`
              : `Save All`}
          </Text>
        </TouchableOpacity>
      ) : null,
    [
      onSaveCollection,
      isFullySaved,
      isPartiallySaved,
      savedCount,
      row.items.length,
      cat.label,
      colors.surfaceContainerHigh,
      colors.onSurfaceVariant,
      radii.full,
      typography.labelSm,
      handleSaveAll,
    ],
  );

  const subtitle = useMemo(() => {
    const subtitleParts = [cat.awardName];
    if (cat.country) subtitleParts.push(cat.country);
    if (cat.founded) subtitleParts.push(`Est. ${cat.founded}`);
    subtitleParts.push(
      `${row.items.length} ${row.items.length === 1 ? 'Laureate' : 'Laureates'}`,
    );
    return subtitleParts.join(' · ');
  }, [cat.awardName, cat.country, cat.founded, row.items.length]);

  return (
    <ContentRail
      title={cat.fullName || cat.label}
      subtitle={subtitle}
      data={row.items}
      colors={colors}
      typography={typography}
      radii={radii}
      showMediaType={false}
      showCaption={false}
      showHairline={false}
      titleCase
      onSelectItem={onSelectItem}
      onToggleWatchlist={null}
      saved={savedKeys}
      getItemRankBadge={getAwardRankBadge}
      headerRight={headerRight}
    />
  );
});

export function AwardsRailsView({
  colors,
  typography,
  radii,
  savedKeys,
  onSelectItem,
  onToggleWatchlist,
  onSaveCollection,
  onHeaderScroll,
}) {
  const insets = useSafeAreaInsets();
  const listRef = useRef(null);

  const [activeGroup, setActiveGroup] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [navigatorVisible, setNavigatorVisible] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const pendingJumpCeremonyIdRef = useRef(null);

  const allCeremonyRows = useMemo(() => getAwardCeremonyRows('all'), []);
  const allCeremoniesMeta = useMemo(
    () => [...getAwardsCeremonies(), ...getTvAwardsCeremonies()],
    [],
  );
  const allWinners = useMemo(() => getAllHonorsWinners(), []);

  // Filter rows by active group and search query
  const filteredRows = useMemo(() => {
    let rows = allCeremonyRows;

    // Filter by group
    if (activeGroup !== 'all' && GROUP_CEREMONY_IDS[activeGroup]) {
      const allowed = GROUP_CEREMONY_IDS[activeGroup];
      rows = rows.filter((r) => allowed.has(r.category.ceremonyId));
    }

    // Filter by search query
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      rows = rows
        .map((r) => {
          const cat = r.category;
          const ceremonyMatches =
            cat.label.toLowerCase().includes(q) ||
            cat.fullName.toLowerCase().includes(q) ||
            cat.awardName.toLowerCase().includes(q) ||
            (cat.country && cat.country.toLowerCase().includes(q));

          if (ceremonyMatches) {
            return r;
          }

          // Filter matching films inside ceremony
          const matchingItems = r.items.filter(
            (item) =>
              item.title.toLowerCase().includes(q) ||
              (item.originalTitle && item.originalTitle.toLowerCase().includes(q)) ||
              (item.director && item.director.toLowerCase().includes(q)) ||
              (item.awardYear && String(item.awardYear).includes(q)),
          );

          if (matchingItems.length > 0) {
            return {
              ...r,
              items: matchingItems,
            };
          }
          return null;
        })
        .filter(Boolean);
    }

    return rows;
  }, [allCeremonyRows, activeGroup, searchQuery]);

  const handleScroll = useCallback(
    (event) => {
      onHeaderScroll?.(event);
      const y = event?.nativeEvent?.contentOffset?.y ?? 0;
      const shouldShow = y > 400;
      if (shouldShow !== showBackToTop) {
        setShowBackToTop(shouldShow);
      }
    },
    [onHeaderScroll, showBackToTop],
  );

  const handleScrollToTop = useCallback(() => {
    Haptics.selectionAsync();
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  const handleJumpToCeremony = useCallback(
    (ceremonyId) => {
      setNavigatorVisible(false);
      Haptics.selectionAsync();

      const index = filteredRows.findIndex((r) => r.category.ceremonyId === ceremonyId);
      if (index >= 0) {
        pendingJumpCeremonyIdRef.current = null;
        listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.1 });
        return;
      }

      const existsInAll = allCeremonyRows.some((r) => r.category.ceremonyId === ceremonyId);
      if (existsInAll) {
        pendingJumpCeremonyIdRef.current = ceremonyId;
        setActiveGroup('all');
        setSearchQuery('');
      }
    },
    [filteredRows, allCeremonyRows],
  );

  useEffect(() => {
    const pendingId = pendingJumpCeremonyIdRef.current;
    if (!pendingId) return;
    const index = filteredRows.findIndex((r) => r.category.ceremonyId === pendingId);
    if (index >= 0) {
      pendingJumpCeremonyIdRef.current = null;
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.1 });
    }
  }, [filteredRows]);

  const handleScrollToIndexFailed = useCallback((info) => {
    const offset = Math.max(0, info.averageItemLength * info.index);
    listRef.current?.scrollToOffset({ offset, animated: false });
    setTimeout(() => {
      listRef.current?.scrollToIndex({
        index: info.index,
        animated: true,
        viewPosition: 0.1,
      });
    }, 80);
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
  }, []);

  const handleOpenNavigator = useCallback(() => {
    setNavigatorVisible(true);
  }, []);

  const listHeader = useMemo(
    () => (
      <AwardsHeader
        ceremoniesCount={allCeremoniesMeta.length}
        winnersCount={allWinners.length}
        searchQuery={searchQuery}
        onChangeSearch={setSearchQuery}
        onClearSearch={handleClearSearch}
        activeGroup={activeGroup}
        onSelectGroup={setActiveGroup}
        onOpenNavigator={handleOpenNavigator}
        colors={colors}
        typography={typography}
        radii={radii}
      />
    ),
    [
      allCeremoniesMeta.length,
      allWinners.length,
      searchQuery,
      activeGroup,
      handleClearSearch,
      handleOpenNavigator,
      colors,
      typography,
      radii,
    ],
  );

  const renderRailItem = useCallback(
    ({ item: row }) => (
      <AwardRailRow
        row={row}
        colors={colors}
        typography={typography}
        radii={radii}
        savedKeys={savedKeys}
        onSelectItem={onSelectItem}
        onSaveCollection={onSaveCollection}
      />
    ),
    [colors, typography, radii, savedKeys, onSelectItem, onSaveCollection],
  );

  const renderNavigatorItem = useCallback(
    ({ item: c }) => (
      <TouchableOpacity
        style={[styles.navigatorItem, { borderBottomColor: colors.outlineVariant + '33' }]}
        onPress={() => handleJumpToCeremony(c.id)}
        activeOpacity={0.7}
      >
        <View style={styles.navigatorItemLeft}>
          <View style={styles.navigatorItemText}>
            <Text
              style={[
                styles.navigatorItemTitle,
                { color: colors.onSurface, ...typography.bodyMd, fontWeight: '700' },
              ]}
            >
              {c.name}
            </Text>
            <Text
              style={[
                styles.navigatorItemSubtitle,
                { color: colors.onSurfaceVariant, ...typography.labelSm },
              ]}
            >
              {c.awardName} · {c.country} ({c.winnersCount}{' '}
              {c.winnersCount === 1 ? 'film' : 'films'})
            </Text>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={16} color={GOLD_ACCENT} />
      </TouchableOpacity>
    ),
    [
      colors.outlineVariant,
      colors.onSurface,
      colors.onSurfaceVariant,
      typography.bodyMd,
      typography.labelSm,
      handleJumpToCeremony,
    ],
  );

  const renderEmpty = () => (
    <View style={styles.emptyContainer}>
      <Ionicons name="ribbon-outline" size={36} color={GOLD_ACCENT} style={{ opacity: 0.8 }} />
      <Text style={[styles.emptyTitle, { color: colors.onSurface, ...typography.titleMd }]}>
        No Honors Found
      </Text>
      <Text style={[styles.emptySubtitle, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
        No ceremonies or award laureates match "{searchQuery}". Try searching for a director, country, or another festival.
      </Text>
    </View>
  );

  return (
    <View style={styles.root}>
      <FlatList
        ref={listRef}
        data={filteredRows}
        renderItem={renderRailItem}
        keyExtractor={ceremonyKeyExtractor}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={renderEmpty}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: insets.top + scale(12),
            paddingBottom: insets.bottom + 120,
          },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        scrollEventThrottle={16}
        initialNumToRender={3}
        maxToRenderPerBatch={2}
        windowSize={3}
        removeClippedSubviews={Platform.OS === 'android'}
        overScrollMode="never"
        decelerationRate="normal"
      />

      {/* Back to Top Floating Button */}
      {showBackToTop && (
        <View style={[styles.backToTopWrap, { bottom: insets.bottom + 76 }]}>
          <TouchableOpacity
            style={[
              styles.backToTopButton,
              {
                backgroundColor: colors.surfaceContainerHigh,
                borderColor: GOLD_DIM,
                borderRadius: radii.full,
              },
            ]}
            onPress={handleScrollToTop}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Scroll to top"
          >
            <Ionicons name="arrow-up" size={18} color={GOLD_ACCENT} />
          </TouchableOpacity>
        </View>
      )}

      {/* Ceremony Navigator Modal */}
      <Modal
        visible={navigatorVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setNavigatorVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setNavigatorVisible(false)}>
          <View
            style={[
              styles.navigatorModal,
              {
                backgroundColor: colors.surfaceContainerHigh,
                borderRadius: radii.xl,
                borderColor: GOLD_DIM,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.onSurface, ...typography.titleMd }]}>
                Jump to Ceremony
              </Text>
              <TouchableOpacity
                onPress={() => setNavigatorVisible(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </TouchableOpacity>
            </View>

            <FlatList
              data={allCeremoniesMeta}
              keyExtractor={navigatorKeyExtractor}
              renderItem={renderNavigatorItem}
              style={styles.navigatorScroll}
              showsVerticalScrollIndicator={false}
              initialNumToRender={15}
              maxToRenderPerBatch={15}
              windowSize={5}
              removeClippedSubviews={Platform.OS === 'android'}
            />
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 0,
  },
  headerContainer: {
    paddingTop: scale(8),
    marginBottom: scale(8),
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: GRID_PAD,
    marginTop: scale(14),
    marginBottom: scale(12),
    paddingHorizontal: scale(14),
    paddingVertical: scale(8),
  },
  searchIcon: {
    marginRight: scale(10),
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    fontSize: scale(14),
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: GRID_PAD,
    gap: 8,
  },
  pillsScrollWrap: {
    flex: 1,
    position: 'relative',
    minWidth: 0,
  },
  pillsScroll: {
    gap: 8,
    paddingRight: scale(24),
  },
  pillsRightFade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: scale(20),
  },
  filterPill: {
    paddingHorizontal: scale(14),
    paddingVertical: scale(6),
    borderWidth: 1,
    flexShrink: 0,
  },
  filterPillText: {
    fontSize: scale(12),
    includeFontPadding: false,
  },
  fastIndexButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: scale(12),
    paddingVertical: scale(6),
  },
  fastIndexText: {
    fontWeight: '700',
    fontSize: scale(12),
  },
  saveAllButton: {
    paddingHorizontal: scale(12),
    paddingVertical: scale(4),
  },
  saveAllText: {
    fontWeight: '700',
    fontSize: scale(11),
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: scale(32),
    paddingVertical: scale(64),
    gap: 12,
  },
  emptyTitle: {
    fontWeight: '800',
  },
  emptySubtitle: {
    textAlign: 'center',
  },
  backToTopWrap: {
    position: 'absolute',
    right: scale(20),
    zIndex: 99,
  },
  backToTopButton: {
    width: scale(40),
    height: scale(40),
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: scale(20),
  },
  navigatorModal: {
    width: '100%',
    maxHeight: '75%',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scale(18),
    paddingVertical: scale(16),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  modalTitle: {
    fontWeight: '800',
  },
  navigatorScroll: {
    paddingHorizontal: scale(14),
  },
  navigatorItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: scale(12),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  navigatorItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  navigatorItemText: {
    flex: 1,
    gap: 2,
  },
  navigatorItemTitle: {
    fontSize: scale(14),
  },
  navigatorItemSubtitle: {
    fontSize: scale(12),
  },
});
