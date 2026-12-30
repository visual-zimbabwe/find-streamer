import React, {
  forwardRef,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { HomeFilterBar } from './HomeFilterBar';
import {
  getUserWatchlistCollections,
  isDefaultCollectionId,
  resolveLanguageLabel,
  watchlistEntryKey,
} from '../lib/watchlistModel';
import { useBottomNavScroll } from '../context/BottomNavVisibilityContext';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { ScrollToTopButton } from './ScrollToTopButton';
import { useWhereToWatchFilter } from '../hooks/useWhereToWatchFilter';
import {
  FALLBACK_WATCH_REGIONS,
  formatAvailabilityProgressLabel,
  getActiveServiceKeys,
  getServiceLabel,
  isAllServicesSelected,
  isWhereTriStateNarrowing,
  loadWhereToWatchPrefs,
  subscribeWhereToWatchPrefs,
} from '../lib/whereToWatch';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchTitleFilterMeta } from '../lib/tmdb';
import { useBottomSheet } from './StackBottomSheet';
import {
  HomeCountrySheet,
  HomeFiltersHubSheet,
  HomeGenreSheet,
  HomeLanguageSheet,
  HomeRatingSheet,
  HomeRuntimeSheet,
  HomeSeasonsSheet,
  HomeServiceSheet,
  HomeTvStatusSheet,
  HomeYearSheet,
} from './HomeFilterSheets';
import {
  buildAtmosphereGradientColors,
  buildHomeWhereScopeItems,
  countActiveHomeFilters,
  ensureHomeTvMetaForItems,
  formatHomeGenreSummary,
  formatHomeRatingSummary,
  formatHomeRuntimeSummary,
  formatHomeSeasonsSummary,
  formatHomeTvStatusSummary,
  formatHomeYearSummary,
  formatTriStateSummary,
  getAvailableHomeGenres,
  getAvailableHomeLanguages,
  getFreshHomeTvMeta,
  isRatingFilterActive,
  isRuntimeFilterActive,
  isSeasonsFilterActive,
  isTvStatusFilterActive,
  isYearFilterActive,
  matchesHomeGenreFilter,
  matchesHomeLanguageFilter,
  matchesHomeRatingFilter,
  matchesHomeRuntimeFilter,
  matchesHomeSeasonsFilter,
  matchesHomeTvStatusFilter,
  matchesHomeYearFilter,
  resolveHomeMediaFilterAutoScope,
  selectFilteredHeroPool,
  sortFilteredRailItems,
} from '../lib/homeFilters';
import { ContentRail } from './ContentRail';
import { scale, verticalScale } from '../utils/responsive';
import { loadRailSortPrefs, saveRailSortPrefs } from '../lib/storage';
import { sortRailItems, toggleRailSortMode } from '../lib/railSort';
import { GOLD_ACCENT, GOLD_DIM, GRID_PAD } from '../theme/programme';
import { HomeFeedSkeleton } from './SkeletonLoaders';
import {
  getAwardCeremonyRows,
  getTvAwardCeremonyRows,
  getAllAwardWinners,
  getAllTvAwardWinners,
  getAllHonorsWinners,
} from '../lib/awardsCatalog';
import { ProgrammeSectionHeader } from './ProgrammeSectionHeader';
import { CinematicCardDeck } from './CinematicCardDeck';
import { MediaArtwork } from './MediaArtwork';
import { useDownloads } from '../lib/downloadManager';
import { trovaAlert } from '../context/AlertContext';

const HEADER_BODY_H = scale(96);
const FILTER_STRIP_H = scale(38);
const FILTERED_HERO_MAX = 12;
const HERO_ATMOSPHERE_HIDE_Y = verticalScale(460);
const EMPTY_FEED_ROWS = [];
const HOME_TV_META_STORAGE_KEY = 'find-streamer/home-tv-meta/v1';

export { ContentRail } from './ContentRail';
export { CinematicCardDeck } from './CinematicCardDeck';

const getAwardRankBadge = (film) => film.awardYear || null;

const getDownloadRankBadge = (film) => {
  const entries = film.downloadEntries;
  if (Array.isArray(entries) && entries.length > 1) {
    const done = entries.filter((e) => e.state === 'completed').length;
    if (done === entries.length) return `${entries.length} Eps`;
    return `${done}/${entries.length} Eps`;
  }
  const dl = film.downloadEntry;
  if (!dl) return null;
  if (dl.state === 'completed') return 'Ready';
  return `${Math.round((dl.progress || 0) * 100)}%`;
};

/**
 * Isolated ambient gradient header so hero card color crossfades never
 * re-render HomeScreen or its 100+ rails, only mounts the second
 * LinearGradient layer during active 700ms transitions, and unmounts the
 * gradient entirely once scrolled past the hero (eliminating full-width
 * translucent GPU overdraw during vertical rail scrolling).
 */
const AmbientAtmosphere = memo(
  forwardRef(function AmbientAtmosphere(_props, ref) {
    const [ambientA, setAmbientA] = useState(GOLD_ACCENT);
    const [ambientB, setAmbientB] = useState(null);
    const [visible, setVisible] = useState(true);
    const ambientFade = useRef(new Animated.Value(0)).current;
    const currentAmbientRef = useRef(GOLD_ACCENT);
    const visibleRef = useRef(true);

    useImperativeHandle(
      ref,
      () => ({
        setColor(newHex) {
          if (!newHex || newHex === currentAmbientRef.current) return;
          setAmbientB(newHex);
          ambientFade.setValue(0);
          Animated.timing(ambientFade, {
            toValue: 1,
            duration: 700,
            easing: Easing.bezier(0.25, 0.1, 0.25, 1),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              currentAmbientRef.current = newHex;
              setAmbientA(newHex);
              setAmbientB(null);
              ambientFade.setValue(0);
            }
          });
        },
        setScrolledPastHero(pastHero) {
          const nextVisible = !pastHero;
          if (nextVisible !== visibleRef.current) {
            visibleRef.current = nextVisible;
            setVisible(nextVisible);
          }
        },
      }),
      [ambientFade],
    );

    const gradientA = useMemo(() => buildAtmosphereGradientColors(ambientA), [ambientA]);
    const gradientB = useMemo(
      () => (ambientB ? buildAtmosphereGradientColors(ambientB) : null),
      [ambientB],
    );

    if (!visible) return null;

    return (
      <View style={styles.atmosphereContainer} pointerEvents="none">
        <LinearGradient
          colors={gradientA.colors}
          locations={gradientA.locations}
          style={styles.atmosphereLayer}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
        />
        {gradientB ? (
          <Animated.View style={[styles.atmosphereLayer, { opacity: ambientFade }]}>
            <LinearGradient
              colors={gradientB.colors}
              locations={gradientB.locations}
              style={StyleSheet.absoluteFillObject}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
            />
          </Animated.View>
        ) : null}
      </View>
    );
  }),
);

/**
 * Memoized rail row wrapper so each ContentRail receives stable callback
 * references (avoiding per-render inline arrow functions in FlatList renderItem).
 */
const HomeRailRow = memo(function HomeRailRow({
  category,
  items,
  sortMode = null,
  isFirstAwardRail,
  colors,
  typography,
  radii,
  onToggleRailSort,
  onSelectItem,
  onOpenDownloadedItem,
}) {
  const isSortable = !category.isDownloadedRail;
  const sortId = category.ceremonyId || category.id;

  const handleSortPress = useCallback(() => {
    onToggleRailSort(sortId);
  }, [onToggleRailSort, sortId]);

  const subtitle =
    category.subtitle ||
    (category.awardName
      ? `${category.awardName}${category.country ? ` · ${category.country}` : ''}`
      : null);

  return (
    <ContentRail
      title={category.fullName || category.label}
      subtitle={subtitle}
      data={items}
      colors={colors}
      typography={typography}
      radii={radii}
      showMediaType={false}
      showCaption={false}
      showHairline={false}
      titleCase
      style={isFirstAwardRail ? styles.firstAwardRail : undefined}
      onPress={isSortable ? handleSortPress : undefined}
      sortMode={isSortable ? sortMode || 'rating' : null}
      onSelectItem={category.isDownloadedRail ? onOpenDownloadedItem : onSelectItem}
      getItemRankBadge={
        category.isAwardCeremony
          ? getAwardRankBadge
          : category.isDownloadedRail
            ? getDownloadRankBadge
            : undefined
      }
    />
  );
});

const DownloadedItemSheetContent = memo(function DownloadedItemSheetContent({
  sheetId,
  railItem,
  initialEntries,
  colors,
  typography,
  onDismiss,
  onSelectItem,
}) {
  const {
    downloads,
    playDownloaded,
    pauseDownload,
    pauseByInfoHash,
    resumeDownload,
    resumeByInfoHash,
    deleteDownload,
    deleteByInfoHash,
    formatBytes,
    formatSpeed,
  } = useDownloads();

  const initialIds = useMemo(
    () => new Set((initialEntries || []).map((e) => e.id).filter(Boolean)),
    [initialEntries],
  );

  const liveEntries = useMemo(() => {
    if (!Array.isArray(downloads) || downloads.length === 0) return [];
    const matched = downloads.filter((d) => initialIds.has(d.id));
    if (matched.length > 0) {
      return matched.sort((a, b) => (Number(a.episode) || 0) - (Number(b.episode) || 0));
    }
    return [];
  }, [downloads, initialIds]);

  const entries = liveEntries.length > 0 ? liveEntries : initialEntries || [];
  const dl = entries[0];
  if (!dl) return null;

  const isMultiEpisode = entries.length > 1;

  if (isMultiEpisode) {
    const completedEps = entries.filter((e) => e.state === 'completed');
    const activeEps = entries.filter(
      (e) => e.state === 'downloading' || e.state === 'resolving',
    );
    const pausedEps = entries.filter((e) => e.state === 'paused' || e.state === 'error');
    const totalBytes = entries.reduce((sum, e) => sum + (e.totalBytes || 0), 0);
    const completedBytes = entries.reduce((sum, e) => sum + (e.completedBytes || 0), 0);
    const speedBps = entries.reduce((sum, e) => sum + (e.speedBps || 0), 0);
    const pct = totalBytes > 0 ? Math.round((completedBytes / totalBytes) * 100) : 0;

    return (
      <View style={styles.downloadedSheetWrap}>
        <View style={styles.downloadedSheetHeader}>
          <MediaArtwork
            uri={dl.posterUrl}
            style={styles.downloadedSheetPoster}
            accessibilityLabel={`${railItem.title} poster`}
            title={railItem.title}
            instant
          />
          <View style={styles.downloadedSheetMetaCol}>
            <Text
              style={[
                styles.downloadedSheetTitle,
                { color: colors.onSurface, ...typography.titleMd },
              ]}
              numberOfLines={2}
            >
              {`${dl.title} · Season ${dl.season}`}
            </Text>
            <Text
              style={[
                styles.downloadedSheetSub,
                { color: colors.onSurfaceVariant, ...typography.labelSm },
              ]}
              numberOfLines={1}
            >
              {`${entries.length} episodes in pack`}
            </Text>
            <Text
              style={[
                styles.downloadedSheetSub,
                { color: GOLD_ACCENT, ...typography.labelSm },
              ]}
            >
              {completedEps.length === entries.length
                ? `${entries.length} episodes · ${formatBytes(
                    totalBytes || completedBytes,
                  )} · Ready offline`
                : activeEps.length > 0
                ? `Downloading ${completedEps.length}/${entries.length} episodes (${pct}%) · ${formatBytes(
                    completedBytes,
                  )}${totalBytes > 0 ? ` / ${formatBytes(totalBytes)}` : ''}${
                    speedBps > 0 ? ` · ${formatSpeed(speedBps)}` : ''
                  }`
                : `Paused (${completedEps.length}/${entries.length} episodes ready) · ${formatBytes(
                    completedBytes,
                  )}`}
            </Text>
          </View>
        </View>

        <View style={styles.downloadedSheetActions}>
          {activeEps.length > 0 && dl.infoHash && (
            <TouchableOpacity
              style={styles.downloadedActionBtn}
              onPress={() => {
                Haptics.selectionAsync();
                pauseByInfoHash(dl.infoHash);
              }}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.downloadedSecondaryText,
                  { color: colors.onSurface, ...typography.labelMd },
                ]}
              >
                Pause All
              </Text>
            </TouchableOpacity>
          )}

          {activeEps.length === 0 && pausedEps.length > 0 && dl.infoHash && (
            <TouchableOpacity
              style={styles.downloadedActionBtn}
              onPress={() => {
                Haptics.selectionAsync();
                resumeByInfoHash(dl.infoHash, railItem.title);
              }}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.downloadedPrimaryText,
                  { color: GOLD_ACCENT, ...typography.labelMd },
                ]}
              >
                Resume All
              </Text>
            </TouchableOpacity>
          )}

          {dl.infoHash && (
            <TouchableOpacity
              style={styles.downloadedActionBtn}
              onPress={() => {
                Haptics.selectionAsync();
                trovaAlert(
                  'Delete Season Pack?',
                  `Remove all ${entries.length} downloaded episodes of ${dl.title} Season ${dl.season} from this device?`,
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete Season Pack',
                      style: 'destructive',
                      onPress: () => {
                        deleteByInfoHash(dl.infoHash);
                        onDismiss(sheetId);
                      },
                    },
                  ],
                );
              }}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.downloadedSecondaryText,
                  { color: colors.onSurfaceVariant, ...typography.labelMd },
                ]}
              >
                Delete Season Pack
              </Text>
            </TouchableOpacity>
          )}

          {(dl.tmdbId || dl.imdbId) && (
            <TouchableOpacity
              style={styles.downloadedActionBtn}
              onPress={() => {
                Haptics.selectionAsync();
                onDismiss(sheetId);
                onSelectItem?.({
                  id: dl.tmdbId || dl.imdbId,
                  tmdbId: dl.tmdbId || undefined,
                  imdbId: dl.imdbId || undefined,
                  title: dl.title,
                  year: dl.year,
                  mediaType: dl.mediaType || 'tv',
                  posterUrl: dl.posterUrl,
                });
              }}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.downloadedSecondaryText,
                  { color: colors.onSurface, ...typography.labelMd },
                ]}
              >
                Open Title Page
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.downloadedEpisodesList}>
          {entries.map((epItem) => {
            const epDone = epItem.state === 'completed';
            const epActive =
              epItem.state === 'downloading' || epItem.state === 'resolving';
            const epPaused = epItem.state === 'paused' || epItem.state === 'error';
            const epLabel = `Episode ${String(epItem.episode || 1).padStart(2, '0')}${
              epItem.episodeTitle ? ` · ${epItem.episodeTitle}` : ''
            }`;

            return (
              <View key={epItem.id} style={styles.downloadedEpisodeRow}>
                <Text
                  style={[
                    styles.downloadedEpisodeTitle,
                    { color: colors.onSurface, ...typography.labelMd },
                  ]}
                  numberOfLines={1}
                >
                  {epLabel}
                </Text>
                <Text
                  style={[
                    styles.downloadedSheetSub,
                    {
                      color: epDone ? GOLD_ACCENT : colors.onSurfaceVariant,
                      ...typography.labelSm,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {epDone
                    ? `${formatBytes(
                        epItem.totalBytes || epItem.completedBytes,
                      )} · Ready offline`
                    : epActive
                    ? `Downloading ${Math.round(
                        (epItem.progress || 0) * 100,
                      )}% · ${formatBytes(epItem.completedBytes)}${
                        epItem.totalBytes > 0
                          ? ` / ${formatBytes(epItem.totalBytes)}`
                          : ''
                      }`
                    : `Paused at ${Math.round((epItem.progress || 0) * 100)}%`}
                </Text>
                <View style={styles.downloadedSheetActions}>
                  {(epDone || epItem.completedBytes > 0) && (
                    <TouchableOpacity
                      style={styles.downloadedActionBtn}
                      onPress={() => {
                        Haptics.selectionAsync();
                        onDismiss(sheetId);
                        playDownloaded(epItem);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.downloadedPrimaryText,
                          { color: GOLD_ACCENT, ...typography.labelSm },
                        ]}
                      >
                        {epDone ? 'Play Downloaded' : 'Play Now'}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {epActive && (
                    <TouchableOpacity
                      style={styles.downloadedActionBtn}
                      onPress={() => {
                        Haptics.selectionAsync();
                        pauseDownload(epItem.id);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.downloadedSecondaryText,
                          { color: colors.onSurface, ...typography.labelSm },
                        ]}
                      >
                        Pause
                      </Text>
                    </TouchableOpacity>
                  )}
                  {epPaused && (
                    <TouchableOpacity
                      style={styles.downloadedActionBtn}
                      onPress={() => {
                        Haptics.selectionAsync();
                        resumeDownload(epItem.id, epLabel);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.downloadedPrimaryText,
                          { color: GOLD_ACCENT, ...typography.labelSm },
                        ]}
                      >
                        Resume
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.downloadedActionBtn}
                    onPress={() => {
                      Haptics.selectionAsync();
                      trovaAlert(
                        'Delete Episode?',
                        `Remove ${epLabel} from offline downloads?`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: () => {
                              deleteDownload(epItem.id);
                              if (entries.length <= 1) {
                                onDismiss(sheetId);
                              }
                            },
                          },
                        ],
                      );
                    }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.downloadedSecondaryText,
                        { color: colors.onSurfaceVariant, ...typography.labelSm },
                      ]}
                    >
                      Delete
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  const isCompleted = dl.state === 'completed';
  const isActive = dl.state === 'downloading' || dl.state === 'resolving';
  const isPaused = dl.state === 'paused' || dl.state === 'error';

  return (
    <View style={styles.downloadedSheetWrap}>
      <View style={styles.downloadedSheetHeader}>
        <MediaArtwork
          uri={dl.posterUrl}
          style={styles.downloadedSheetPoster}
          accessibilityLabel={`${railItem.title} poster`}
          title={railItem.title}
          instant
        />
        <View style={styles.downloadedSheetMetaCol}>
          <Text
            style={[styles.downloadedSheetTitle, { color: colors.onSurface, ...typography.titleMd }]}
            numberOfLines={2}
          >
            {railItem.title}
          </Text>
          {dl.episodeTitle ? (
            <Text
              style={[styles.downloadedSheetSub, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
              numberOfLines={1}
            >
              {dl.episodeTitle}
            </Text>
          ) : null}
          <Text
            style={[styles.downloadedSheetSub, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
            numberOfLines={2}
          >
            {dl.releaseName || railItem.title}
          </Text>
          <Text
            style={[styles.downloadedSheetSub, { color: GOLD_ACCENT, ...typography.labelSm }]}
          >
            {isCompleted
              ? `${formatBytes(dl.totalBytes || dl.completedBytes)} · Ready offline`
              : isActive
              ? `Downloading ${Math.round((dl.progress || 0) * 100)}% · ${formatBytes(
                  dl.completedBytes,
                )}${dl.totalBytes > 0 ? ` / ${formatBytes(dl.totalBytes)}` : ''}${
                  dl.speedBps > 0 ? ` · ${formatSpeed(dl.speedBps)}` : ''
                }`
              : `Paused at ${Math.round((dl.progress || 0) * 100)}% · ${formatBytes(
                  dl.completedBytes,
                )}`}
          </Text>
        </View>
      </View>

      <View style={styles.downloadedSheetActions}>
        {(isCompleted || dl.completedBytes > 0) && (
          <TouchableOpacity
            style={styles.downloadedActionBtn}
            onPress={() => {
              Haptics.selectionAsync();
              onDismiss(sheetId);
              playDownloaded(dl);
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.downloadedPrimaryText, { color: GOLD_ACCENT, ...typography.labelMd }]}>
              {isCompleted ? 'Play Downloaded' : 'Play Now'}
            </Text>
          </TouchableOpacity>
        )}

        {isActive && (
          <TouchableOpacity
            style={styles.downloadedActionBtn}
            onPress={() => {
              Haptics.selectionAsync();
              pauseDownload(dl.id);
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.downloadedSecondaryText, { color: colors.onSurface, ...typography.labelMd }]}>
              Pause
            </Text>
          </TouchableOpacity>
        )}

        {isPaused && (
          <TouchableOpacity
            style={styles.downloadedActionBtn}
            onPress={() => {
              Haptics.selectionAsync();
              resumeDownload(dl.id, railItem.title);
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.downloadedPrimaryText, { color: GOLD_ACCENT, ...typography.labelMd }]}>
              Resume
            </Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.downloadedActionBtn}
          onPress={() => {
            Haptics.selectionAsync();
            const actionTitle = isCompleted ? 'Delete Download' : 'Cancel Download';
            trovaAlert(
              `${actionTitle}?`,
              `Remove ${railItem.title} from offline downloads?`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: actionTitle,
                  style: 'destructive',
                  onPress: () => {
                    deleteDownload(dl.id);
                    onDismiss(sheetId);
                  },
                },
              ],
            );
          }}
          activeOpacity={0.7}
        >
          <Text
            style={[
              styles.downloadedSecondaryText,
              { color: colors.onSurfaceVariant, ...typography.labelMd },
            ]}
          >
            {isCompleted ? 'Delete Download' : 'Cancel Download'}
          </Text>
        </TouchableOpacity>

        {(dl.tmdbId || dl.imdbId) && (
          <TouchableOpacity
            style={styles.downloadedActionBtn}
            onPress={() => {
              Haptics.selectionAsync();
              onDismiss(sheetId);
              onSelectItem?.({
                id: dl.tmdbId || dl.imdbId,
                tmdbId: dl.tmdbId || undefined,
                imdbId: dl.imdbId || undefined,
                title: dl.title,
                year: dl.year,
                mediaType: dl.mediaType || 'movie',
                posterUrl: dl.posterUrl,
              });
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.downloadedSecondaryText, { color: colors.onSurface, ...typography.labelMd }]}>
              Open Title Page
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
});

export const HomeScreen = memo(function HomeScreen({
  watchlist = [],
  collections = [],
  spotlight = [],
  onSelectItem,
  onOpenCollections,
  mediaFilter = null,
  onMediaFilterChange,
}) {
  const { theme } = useTheme();
  const { colors, typography, radii } = theme;
  const insets = useSafeAreaInsets();
  const bottomSheet = useBottomSheet();
  const { show: showBottomSheet, dismiss: dismissBottomSheet, update: updateBottomSheet } =
    bottomSheet;
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const headerScrolledRef = useRef(false);
  const listRef = useRef(null);
  const atmosphereRef = useRef(null);
  const {
    showScrollToTop,
    onScroll: onScrollToTop,
    scrollToTop,
  } = useScrollToTop({ listRef, tabKey: 'home' });
  const handleHomeScroll = useCallback(
    (event) => {
      onScrollToTop(event);
      const y = event?.nativeEvent?.contentOffset?.y ?? 0;
      const scrolled = y > 24;
      if (scrolled !== headerScrolledRef.current) {
        headerScrolledRef.current = scrolled;
        setHeaderScrolled(scrolled);
      }
      atmosphereRef.current?.setScrolledPastHero(y > HERO_ATMOSPHERE_HIDE_Y);
    },
    [onScrollToTop],
  );
  const bottomNavScroll = useBottomNavScroll(handleHomeScroll);
  const headerOffset = insets.top + HEADER_BODY_H;

  // ─── Home filters (Genre, Runtime, Language, Country, Service).
  // Genre, Language, Country, and Service all support tap-to-include and
  // hold-to-exclude (matching Discover's tri-state grammar).
  const [includeCountries, setIncludeCountries] = useState([]); // string[] ISO codes
  const [excludeCountries, setExcludeCountries] = useState([]); // string[] ISO codes
  const [countryLabelByCode, setCountryLabelByCode] = useState(() =>
    Object.fromEntries(FALLBACK_WATCH_REGIONS.map((r) => [r.code, r.label])),
  );
  const [includeServices, setIncludeServices] = useState([]); // string[] service keys
  const [excludeServices, setExcludeServices] = useState([]); // string[] service keys
  const [subscribedServices, setSubscribedServices] = useState(null); // null = all, string[] = subset

  useEffect(() => {
    let alive = true;
    const applyPrefs = (prefs) => {
      if (!alive || !prefs) return;
      setSubscribedServices(prefs.subscribedServices ?? null);
    };
    loadWhereToWatchPrefs().then(applyPrefs).catch(() => {});
    const unsubscribe = subscribeWhereToWatchPrefs(applyPrefs);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (isAllServicesSelected(subscribedServices)) return;
    const activeSet = new Set(getActiveServiceKeys(subscribedServices));
    setIncludeServices((prev) => {
      const next = prev.filter((key) => activeSet.has(key));
      return next.length === prev.length ? prev : next;
    });
    setExcludeServices((prev) => {
      const next = prev.filter((key) => activeSet.has(key));
      return next.length === prev.length ? prev : next;
    });
  }, [subscribedServices]);
  const [includeLanguages, setIncludeLanguages] = useState([]); // string[] ISO codes / 'other'
  const [excludeLanguages, setExcludeLanguages] = useState([]); // string[] ISO codes / 'other'
  const [homeGenreIds, setHomeGenreIds] = useState([]); // number[] included genres
  const [excludeGenreIds, setExcludeGenreIds] = useState([]); // number[] excluded genres
  const [homeGenreLogic, setHomeGenreLogic] = useState('OR'); // 'OR' | 'AND'
  const [homeFromYear, setHomeFromYear] = useState(''); // string year | '' = any
  const [homeToYear, setHomeToYear] = useState(''); // string year | '' = any
  const [homeMinRating, setHomeMinRating] = useState(''); // string rating | '' = any
  const [homeMaxRating, setHomeMaxRating] = useState(''); // string rating | '' = any
  const [homeMinRuntime, setHomeMinRuntime] = useState(''); // string minutes | '' = any
  const [homeMaxRuntime, setHomeMaxRuntime] = useState(''); // string minutes | '' = any
  const [homeMinSeasons, setHomeMinSeasons] = useState(''); // string seasons | '' = any
  const [homeMaxSeasons, setHomeMaxSeasons] = useState(''); // string seasons | '' = any
  const [homeTvStatus, setHomeTvStatus] = useState(''); // '' | 'returning' | 'ended'

  // Runtime is movies-only; Seasons & Show Status are TV-only (matching Discover).
  const handleMediaFilterChange = useCallback(
    (nextMediaFilter) => {
      startTransition(() => {
        if (nextMediaFilter === 'tv') {
          setHomeMinRuntime('');
          setHomeMaxRuntime('');
        } else if (nextMediaFilter === 'movie') {
          setHomeMinSeasons('');
          setHomeMaxSeasons('');
          setHomeTvStatus('');
        } else {
          setHomeMinRuntime('');
          setHomeMaxRuntime('');
          setHomeMinSeasons('');
          setHomeMaxSeasons('');
          setHomeTvStatus('');
        }
        onMediaFilterChange?.(nextMediaFilter);
      });
    },
    [onMediaFilterChange],
  );

  const handleRegionsLoaded = useCallback((regions) => {
    if (!Array.isArray(regions) || regions.length === 0) return;
    setCountryLabelByCode((prev) => {
      const next = { ...prev };
      regions.forEach((r) => {
        if (r?.code && r?.label) next[r.code] = r.label;
      });
      return next;
    });
  }, []);

  const effectiveMinRuntime = mediaFilter === 'tv' ? '' : homeMinRuntime;
  const effectiveMaxRuntime = mediaFilter === 'tv' ? '' : homeMaxRuntime;
  const effectiveMinSeasons = mediaFilter === 'movie' ? '' : homeMinSeasons;
  const effectiveMaxSeasons = mediaFilter === 'movie' ? '' : homeMaxSeasons;
  const effectiveTvStatus = mediaFilter === 'movie' ? '' : homeTvStatus;
  const whereActive = isWhereTriStateNarrowing({
    includeCountries,
    excludeCountries,
    includeServices,
    excludeServices,
  });
  const genreActive = homeGenreIds.length > 0 || excludeGenreIds.length > 0;
  const yearActive = isYearFilterActive(homeFromYear, homeToYear);
  const ratingActive = isRatingFilterActive(homeMinRating, homeMaxRating);
  const languageActive = includeLanguages.length > 0 || excludeLanguages.length > 0;
  const runtimeActive = isRuntimeFilterActive(effectiveMinRuntime, effectiveMaxRuntime);
  const seasonsActive = isSeasonsFilterActive(effectiveMinSeasons, effectiveMaxSeasons);
  const tvStatusActive = isTvStatusFilterActive(effectiveTvStatus);
  const tvMetaFilterActive = seasonsActive || tvStatusActive;
  const activeFilterCount = countActiveHomeFilters({
    genreIds: homeGenreIds,
    excludeGenreIds,
    fromYear: homeFromYear,
    toYear: homeToYear,
    minRating: homeMinRating,
    maxRating: homeMaxRating,
    minRuntime: effectiveMinRuntime,
    maxRuntime: effectiveMaxRuntime,
    minSeasons: effectiveMinSeasons,
    maxSeasons: effectiveMaxSeasons,
    tvStatus: effectiveTvStatus,
    includeLanguages,
    excludeLanguages,
    includeCountries,
    excludeCountries,
    includeServices,
    excludeServices,
  });
  const isFiltered = activeFilterCount > 0;

  const resetAllHomeFilters = useCallback(() => {
    startTransition(() => {
      setHomeGenreIds([]);
      setExcludeGenreIds([]);
      setHomeGenreLogic('OR');
      setHomeFromYear('');
      setHomeToYear('');
      setHomeMinRating('');
      setHomeMaxRating('');
      setHomeMinRuntime('');
      setHomeMaxRuntime('');
      setHomeMinSeasons('');
      setHomeMaxSeasons('');
      setHomeTvStatus('');
      setIncludeLanguages([]);
      setExcludeLanguages([]);
      setIncludeCountries([]);
      setExcludeCountries([]);
      setIncludeServices([]);
      setExcludeServices([]);
    });
  }, []);

  const [railSortPrefs, setRailSortPrefs] = useState({});

  useEffect(() => {
    let active = true;
    loadRailSortPrefs().then((saved) => {
      if (active && saved && typeof saved === 'object') {
        setRailSortPrefs(saved);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleToggleRailSort = useCallback((railId) => {
    if (!railId) return;
    setRailSortPrefs((prev) => {
      const current = prev[railId] || 'rating';
      const next = toggleRailSortMode(current);
      const updated = { ...prev, [railId]: next };
      saveRailSortPrefs(updated);
      return updated;
    });
  }, []);

  const honorsPool = useMemo(() => {
    if (mediaFilter === 'movie') return getAllAwardWinners();
    if (mediaFilter === 'tv') return getAllTvAwardWinners();
    return getAllHonorsWinners();
  }, [mediaFilter]);

  const availableLanguages = useMemo(
    () => getAvailableHomeLanguages(watchlist, collections, honorsPool, mediaFilter),
    [watchlist, collections, honorsPool, mediaFilter],
  );

  const whereScopeItems = useMemo(
    () => buildHomeWhereScopeItems(watchlist, honorsPool, mediaFilter),
    [watchlist, honorsPool, mediaFilter],
  );

  const totalLibraryTitlesCount = whereScopeItems.length;

  const availableGenres = useMemo(
    () => getAvailableHomeGenres(whereScopeItems, mediaFilter),
    [whereScopeItems, mediaFilter],
  );

  // Prioritize visible top-of-Home rails (Watch Next, Maybe Later, then rest of
  // watchlist) so availability matches appear on screen first during enrichment.
  const priorityAvailabilityKeys = useMemo(() => {
    const keys = [];
    const seen = new Set();
    const addKey = (item) => {
      if (!item) return;
      if (mediaFilter && item.mediaType !== mediaFilter) return;
      const key = watchlistEntryKey(item);
      if (key && !seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    };
    const list = Array.isArray(watchlist) ? watchlist : [];
    list.filter((it) => it?.category === 'watch_next').forEach(addKey);
    list.filter((it) => it?.category === 'maybe_later').forEach(addKey);
    list.forEach(addKey);
    return keys;
  }, [watchlist, mediaFilter]);

  const {
    matches: whereMatches,
    checking: whereChecking,
    progress: whereProgress,
    scopeCount,
  } = useWhereToWatchFilter({
    items: whereScopeItems,
    active: whereActive,
    includeCountries,
    excludeCountries,
    includeServices,
    excludeServices,
    subscribedServices,
    collectionIds: null,
    priorityKeys: priorityAvailabilityKeys,
    trackProgress: true,
  });

  // Cache-first TV metadata (numberOfSeasons + seriesStatus) resolver for Home
  // TV filters — only activates when Seasons or Show Status is set.
  const [tvMetaMap, setTvMetaMap] = useState(null);
  const [tvMetaChecking, setTvMetaChecking] = useState(false);
  const tvMetaCacheRef = useRef(null);
  const tvMetaRunIdRef = useRef(0);

  useEffect(() => {
    if (!tvMetaFilterActive) {
      setTvMetaChecking(false);
      return undefined;
    }
    let alive = true;
    tvMetaRunIdRef.current += 1;
    const runId = tvMetaRunIdRef.current;

    (async () => {
      if (!tvMetaCacheRef.current) {
        try {
          const raw = await AsyncStorage.getItem(HOME_TV_META_STORAGE_KEY);
          const parsed = raw ? JSON.parse(raw) : {};
          tvMetaCacheRef.current = parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
          tvMetaCacheRef.current = {};
        }
        if (!alive || runId !== tvMetaRunIdRef.current) return;
      }
      const cache = tvMetaCacheRef.current;
      const tvItems = whereScopeItems.filter((it) => it?.mediaType === 'tv');

      const publishSnapshot = () => {
        const now = Date.now();
        const snapshot = new Map();
        for (const item of tvItems) {
          const key = watchlistEntryKey(item);
          if (!key) continue;
          const meta = getFreshHomeTvMeta(cache, key, now);
          if (meta) snapshot.set(key, meta);
        }
        setTvMetaMap(snapshot);
      };

      setTvMetaChecking(true);
      publishSnapshot();

      let lastPublishAt = Date.now();
      await ensureHomeTvMetaForItems(tvItems, {
        cache,
        fetchMeta: fetchTitleFilterMeta,
        shouldContinue: () => alive && runId === tvMetaRunIdRef.current,
        onProgress: () => {
          if (!alive || runId !== tvMetaRunIdRef.current) return;
          const nowTs = Date.now();
          if (nowTs - lastPublishAt > 800) {
            lastPublishAt = nowTs;
            publishSnapshot();
          }
        },
      });

      if (!alive || runId !== tvMetaRunIdRef.current) return;
      setTvMetaChecking(false);
      publishSnapshot();
      try {
        await AsyncStorage.setItem(HOME_TV_META_STORAGE_KEY, JSON.stringify(cache));
      } catch {
        // Persistence is best-effort.
      }
    })();

    return () => {
      alive = false;
    };
  }, [tvMetaFilterActive, whereScopeItems]);

  // Per-rail sort cache so toggling sort on one rail keeps every other rail's
  // `items` array reference identical (preventing 100+ redundant re-renders).
  const sortedRailCacheRef = useRef(new Map());

  const getCachedSortedItems = useCallback(
    (railId, items, sortMode) => {
      const cache = sortedRailCacheRef.current;
      const prev = cache.get(railId);
      if (
        prev &&
        prev.sortMode === sortMode &&
        prev.filtered === isFiltered &&
        prev.items.length === items.length &&
        prev.items.every((it, idx) => it === items[idx])
      ) {
        return prev.sorted;
      }
      const sorted = isFiltered
        ? sortFilteredRailItems(items, sortMode)
        : sortRailItems(items, sortMode);
      cache.set(railId, { sortMode, filtered: isFiltered, items, sorted });
      return sorted;
    },
    [isFiltered],
  );

  const watchlistRows = useMemo(() => {
    const matchedKeys = whereMatches?.keys || null;
    const allCollections =
      Array.isArray(collections) && collections.length > 0
        ? collections
        : getUserWatchlistCollections();

    // Built-in legacy categories render at the top in fixed sequence;
    // custom user watchlists render at the bottom, sorted newest-first.
    const systemCollections = allCollections.filter(
      (c) => c.source === 'legacy' || !c.source || isDefaultCollectionId(c.id),
    );
    const customCollections = allCollections
      .filter((c) => c.source === 'custom' && !isDefaultCollectionId(c.id))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    const orderedCollections = [...systemCollections, ...customCollections];

    // Single O(N) pass over watchlist to bucket filtered items by collectionId.
    const byCollectionId = new Map();
    for (const w of watchlist || []) {
      if (!w || !Array.isArray(w.collectionIds) || w.collectionIds.length === 0) continue;
      if (mediaFilter && w.mediaType !== mediaFilter) continue;
      if (matchedKeys && !matchedKeys.has(watchlistEntryKey(w))) continue;
      if (languageActive && !matchesHomeLanguageFilter(w, includeLanguages, excludeLanguages)) {
        continue;
      }
      if (genreActive && !matchesHomeGenreFilter(w, homeGenreIds, excludeGenreIds, homeGenreLogic)) {
        continue;
      }
      if (yearActive && !matchesHomeYearFilter(w, homeFromYear, homeToYear)) {
        continue;
      }
      if (ratingActive && !matchesHomeRatingFilter(w, homeMinRating, homeMaxRating)) {
        continue;
      }
      if (runtimeActive && !matchesHomeRuntimeFilter(w, effectiveMinRuntime, effectiveMaxRuntime)) {
        continue;
      }
      if (
        seasonsActive &&
        !matchesHomeSeasonsFilter(w, effectiveMinSeasons, effectiveMaxSeasons, tvMetaMap)
      ) {
        continue;
      }
      if (tvStatusActive && !matchesHomeTvStatusFilter(w, effectiveTvStatus, tvMetaMap)) {
        continue;
      }
      for (const colId of w.collectionIds) {
        let bucket = byCollectionId.get(colId);
        if (!bucket) {
          bucket = [];
          byCollectionId.set(colId, bucket);
        }
        bucket.push(w);
      }
    }

    const rows = [];
    for (const collection of orderedCollections) {
      const items = byCollectionId.get(collection.id);
      if (!items || items.length === 0) continue;
      const sortMode = railSortPrefs[collection.id] || 'rating';
      const sorted = getCachedSortedItems(collection.id, items, sortMode);
      rows.push({
        category: {
          id: collection.id,
          label: collection.name,
          icon: collection.icon,
        },
        sortMode,
        items: sorted,
      });
    }
    return rows;
  }, [
    collections,
    watchlist,
    mediaFilter,
    whereMatches,
    languageActive,
    includeLanguages,
    excludeLanguages,
    genreActive,
    homeGenreIds,
    excludeGenreIds,
    homeGenreLogic,
    yearActive,
    homeFromYear,
    homeToYear,
    ratingActive,
    homeMinRating,
    homeMaxRating,
    runtimeActive,
    effectiveMinRuntime,
    effectiveMaxRuntime,
    seasonsActive,
    effectiveMinSeasons,
    effectiveMaxSeasons,
    tvStatusActive,
    effectiveTvStatus,
    tvMetaMap,
    railSortPrefs,
    getCachedSortedItems,
  ]);

  const filterAndSortHonorsRows = useCallback(
    (rows) => {
      const matchedKeys = whereMatches?.keys || null;
      return rows
        .map((r) => {
          let items = r.items;
          if (matchedKeys) {
            items = items.filter((item) => matchedKeys.has(watchlistEntryKey(item)));
          }
          if (languageActive) {
            items = items.filter((item) =>
              matchesHomeLanguageFilter(item, includeLanguages, excludeLanguages),
            );
          }
          if (genreActive) {
            items = items.filter((item) =>
              matchesHomeGenreFilter(item, homeGenreIds, excludeGenreIds, homeGenreLogic),
            );
          }
          if (yearActive) {
            items = items.filter((item) => matchesHomeYearFilter(item, homeFromYear, homeToYear));
          }
          if (ratingActive) {
            items = items.filter((item) =>
              matchesHomeRatingFilter(item, homeMinRating, homeMaxRating),
            );
          }
          if (runtimeActive) {
            items = items.filter((item) =>
              matchesHomeRuntimeFilter(item, effectiveMinRuntime, effectiveMaxRuntime),
            );
          }
          if (seasonsActive) {
            items = items.filter((item) =>
              matchesHomeSeasonsFilter(item, effectiveMinSeasons, effectiveMaxSeasons, tvMetaMap),
            );
          }
          if (tvStatusActive) {
            items = items.filter((item) =>
              matchesHomeTvStatusFilter(item, effectiveTvStatus, tvMetaMap),
            );
          }
          if (items.length === 0) return null;
          const ceremonyId = r.category.ceremonyId || r.category.id;
          const sortMode = railSortPrefs[ceremonyId] || 'rating';
          const sorted = getCachedSortedItems(ceremonyId, items, sortMode);
          return {
            ...r,
            sortMode,
            items: sorted,
          };
        })
        .filter(Boolean);
    },
    [
      languageActive,
      includeLanguages,
      excludeLanguages,
      genreActive,
      homeGenreIds,
      excludeGenreIds,
      homeGenreLogic,
      yearActive,
      homeFromYear,
      homeToYear,
      ratingActive,
      homeMinRating,
      homeMaxRating,
      runtimeActive,
      effectiveMinRuntime,
      effectiveMaxRuntime,
      seasonsActive,
      effectiveMinSeasons,
      effectiveMaxSeasons,
      tvStatusActive,
      effectiveTvStatus,
      tvMetaMap,
      railSortPrefs,
      whereMatches,
      getCachedSortedItems,
    ],
  );

  const awardCeremonyRows = useMemo(() => {
    if (mediaFilter === 'tv') return [];
    return filterAndSortHonorsRows(getAwardCeremonyRows('movie'));
  }, [mediaFilter, filterAndSortHonorsRows]);

  const tvAwardCeremonyRows = useMemo(() => {
    if (mediaFilter === 'movie' || runtimeActive) return [];
    return filterAndSortHonorsRows(getTvAwardCeremonyRows());
  }, [mediaFilter, runtimeActive, filterAndSortHonorsRows]);

  const {
    downloads,
    usedBytes,
    formatBytes,
  } = useDownloads();

  const downloadedRow = useMemo(() => {
    if (!Array.isArray(downloads) || downloads.length === 0) return null;
    const filtered = downloads.filter((d) => {
      if (mediaFilter && d.mediaType !== mediaFilter) return false;
      return true;
    });
    if (filtered.length === 0) return null;

    const groups = new Map();
    filtered.forEach((d) => {
      const seasonNum = Number(d.season) || 0;
      if (seasonNum > 0) {
        const seriesKey = d.imdbId || d.tmdbId || d.infoHash || d.title || d.id;
        const groupKey = `tv_${seriesKey}_s${seasonNum}`;
        if (!groups.has(groupKey)) {
          groups.set(groupKey, []);
        }
        groups.get(groupKey).push(d);
      } else {
        groups.set(`movie_${d.id}`, [d]);
      }
    });

    const items = [];
    groups.forEach((groupEntries, groupKey) => {
      groupEntries.sort((a, b) => (Number(a.episode) || 0) - (Number(b.episode) || 0));
      const d = groupEntries[0];
      const isMultiEp = groupEntries.length > 1 || (Number(d.season) > 0 && Number(d.episode) === 0);
      items.push({
        id: `dl_${groupKey}`,
        tmdbId: d.tmdbId || undefined,
        imdbId: d.imdbId || undefined,
        title: isMultiEp
          ? `${d.title} · S${String(d.season).padStart(2, '0')}`
          : d.season > 0 && d.episode > 0
          ? `${d.title} S${String(d.season).padStart(2, '0')}E${String(d.episode).padStart(2, '0')}`
          : d.title || 'Downloaded Video',
        year: d.year || '',
        mediaType: d.mediaType || 'movie',
        posterUrl: d.posterUrl || null,
        downloadEntry: d,
        downloadEntries: groupEntries,
      });
    });

    return {
      category: {
        id: 'downloaded_offline_row',
        label: 'Downloaded',
        subtitle: `${formatBytes(usedBytes)} of 75 GB used`,
        isDownloadedRail: true,
      },
      items,
    };
  }, [downloads, mediaFilter, usedBytes, formatBytes]);

  const feedRows = useMemo(() => {
    const list = [];
    if (downloadedRow && !isFiltered) {
      list.push(downloadedRow);
    }
    list.push(...watchlistRows);
    // If we have movie award ceremony rails
    if (awardCeremonyRows.length > 0) {
      list.push({
        id: 'awards_header_row',
        category: { id: 'awards_header_row' },
        isAwardsHeader: true,
        headerEyebrow: 'GLOBAL CINEMA HONORS',
        items: [],
      });
      awardCeremonyRows.forEach((r, idx) => {
        list.push(idx === 0 ? { ...r, isFirstAwardRail: true } : r);
      });
    }
    // If we have TV award ceremony rails
    if (tvAwardCeremonyRows.length > 0) {
      list.push({
        id: 'tv_awards_header_row',
        category: { id: 'tv_awards_header_row' },
        isAwardsHeader: true,
        headerEyebrow: 'GLOBAL TELEVISION HONORS',
        items: [],
      });
      tvAwardCeremonyRows.forEach((r, idx) => {
        list.push(idx === 0 ? { ...r, isFirstAwardRail: true } : r);
      });
    }
    return list;
  }, [downloadedRow, watchlistRows, awardCeremonyRows, tvAwardCeremonyRows, isFiltered]);

  // The hero pool: the curated rotating spotlight when unfiltered; the matched
  // library titles themselves when a filter is on (ranked by Bayesian credibility
  // and guaranteed never to duplicate the first rail's #1 card as Hero #1).
  const heroPool = useMemo(() => {
    if (!isFiltered) return spotlight;
    return selectFilteredHeroPool(
      watchlistRows,
      awardCeremonyRows,
      tvAwardCeremonyRows,
      FILTERED_HERO_MAX,
    );
  }, [isFiltered, spotlight, watchlistRows, awardCeremonyRows, tvAwardCeremonyRows]);

  const hasHeroItems = heroPool.length > 0;

  // Android back: close any open bottom sheet first, then clear all active Home
  // filters in one press before clearing mediaFilter or leaving Home.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (bottomSheet?.hasOpenSheet) {
        return bottomSheet.dismissTopSheet();
      }
      if (activeFilterCount > 0) {
        resetAllHomeFilters();
        return true;
      }
      if (mediaFilter) {
        onMediaFilterChange?.(null);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [bottomSheet, activeFilterCount, resetAllHomeFilters, mediaFilter, onMediaFilterChange]);

  const filtersHubSheetIdRef = useRef(null);

  const openGenreSheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeGenreSheet
          genres={availableGenres}
          initialIncludeIds={homeGenreIds}
          initialExcludeIds={excludeGenreIds}
          initialGenreLogic={homeGenreLogic}
          totalCount={totalLibraryTitlesCount}
          onChange={(nextInc, nextExc) => {
            startTransition(() => {
              setHomeGenreIds(nextInc);
              setExcludeGenreIds(nextExc);
            });
          }}
          onGenreLogicChange={(nextLogic) => {
            startTransition(() => {
              setHomeGenreLogic(nextLogic);
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Genre',
        centerTitle: true,
        showCloseButton: false,
        size: 'large',
        scrollable: false,
      },
    );
  }, [
    showBottomSheet,
    dismissBottomSheet,
    availableGenres,
    homeGenreIds,
    excludeGenreIds,
    homeGenreLogic,
    totalLibraryTitlesCount,
  ]);

  const openYearSheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeYearSheet
          initialFromYear={homeFromYear}
          initialToYear={homeToYear}
          onChange={(nextFrom, nextTo) => {
            startTransition(() => {
              setHomeFromYear(nextFrom || '');
              setHomeToYear(nextTo || '');
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Release year',
        centerTitle: true,
        showCloseButton: false,
        size: 'medium',
        scrollable: true,
      },
    );
  }, [showBottomSheet, dismissBottomSheet, homeFromYear, homeToYear]);

  const openRatingSheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeRatingSheet
          initialMinRating={homeMinRating}
          initialMaxRating={homeMaxRating}
          onChange={(nextMin, nextMax) => {
            startTransition(() => {
              setHomeMinRating(nextMin || '');
              setHomeMaxRating(nextMax || '');
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Rating',
        centerTitle: true,
        showCloseButton: false,
        size: 'medium',
        scrollable: true,
      },
    );
  }, [showBottomSheet, dismissBottomSheet, homeMinRating, homeMaxRating]);

  const openRuntimeSheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeRuntimeSheet
          initialMinRuntime={effectiveMinRuntime}
          initialMaxRuntime={effectiveMaxRuntime}
          onChange={(nextMin, nextMax) => {
            const minVal = nextMin || '';
            const maxVal = nextMax || '';
            const nextScope = resolveHomeMediaFilterAutoScope(
              mediaFilter,
              'runtime',
              isRuntimeFilterActive(minVal, maxVal),
            );
            startTransition(() => {
              setHomeMinRuntime(minVal);
              setHomeMaxRuntime(maxVal);
              if (nextScope !== mediaFilter) {
                setHomeMinSeasons('');
                setHomeMaxSeasons('');
                setHomeTvStatus('');
                onMediaFilterChange?.(nextScope);
              }
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Runtime',
        centerTitle: true,
        showCloseButton: false,
        size: 'medium',
        scrollable: true,
      },
    );
  }, [
    showBottomSheet,
    dismissBottomSheet,
    effectiveMinRuntime,
    effectiveMaxRuntime,
    mediaFilter,
    onMediaFilterChange,
  ]);

  const openSeasonsSheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeSeasonsSheet
          initialMinSeasons={effectiveMinSeasons}
          initialMaxSeasons={effectiveMaxSeasons}
          onChange={(nextMin, nextMax) => {
            const minVal = nextMin || '';
            const maxVal = nextMax || '';
            const nextScope = resolveHomeMediaFilterAutoScope(
              mediaFilter,
              'tv',
              isSeasonsFilterActive(minVal, maxVal),
            );
            startTransition(() => {
              setHomeMinSeasons(minVal);
              setHomeMaxSeasons(maxVal);
              if (nextScope !== mediaFilter) {
                setHomeMinRuntime('');
                setHomeMaxRuntime('');
                onMediaFilterChange?.(nextScope);
              }
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Seasons',
        centerTitle: true,
        showCloseButton: false,
        size: 'medium',
        scrollable: true,
      },
    );
  }, [
    showBottomSheet,
    dismissBottomSheet,
    effectiveMinSeasons,
    effectiveMaxSeasons,
    mediaFilter,
    onMediaFilterChange,
  ]);

  const openTvStatusSheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeTvStatusSheet
          initialTvStatus={effectiveTvStatus}
          onChange={(nextStatus) => {
            const statusVal = nextStatus || '';
            const nextScope = resolveHomeMediaFilterAutoScope(
              mediaFilter,
              'tv',
              isTvStatusFilterActive(statusVal),
            );
            startTransition(() => {
              setHomeTvStatus(statusVal);
              if (nextScope !== mediaFilter) {
                setHomeMinRuntime('');
                setHomeMaxRuntime('');
                onMediaFilterChange?.(nextScope);
              }
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Show status',
        centerTitle: true,
        showCloseButton: false,
        size: 'medium',
        scrollable: true,
      },
    );
  }, [showBottomSheet, dismissBottomSheet, effectiveTvStatus, mediaFilter, onMediaFilterChange]);

  const openLanguageSheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeLanguageSheet
          languages={availableLanguages}
          initialIncludeCodes={includeLanguages}
          initialExcludeCodes={excludeLanguages}
          totalCount={totalLibraryTitlesCount}
          onChange={(nextInc, nextExc) => {
            startTransition(() => {
              setIncludeLanguages(nextInc);
              setExcludeLanguages(nextExc);
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Original language',
        centerTitle: true,
        showCloseButton: false,
        size: 'large',
        scrollable: false,
      },
    );
  }, [
    showBottomSheet,
    dismissBottomSheet,
    availableLanguages,
    includeLanguages,
    excludeLanguages,
    totalLibraryTitlesCount,
  ]);

  const openCountrySheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeCountrySheet
          initialIncludeCodes={includeCountries}
          initialExcludeCodes={excludeCountries}
          onRegionsLoaded={handleRegionsLoaded}
          onChange={(nextInc, nextExc) => {
            startTransition(() => {
              setIncludeCountries(nextInc);
              setExcludeCountries(nextExc);
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Streaming region',
        centerTitle: true,
        showCloseButton: false,
        size: 'large',
        scrollable: false,
      },
    );
  }, [
    showBottomSheet,
    dismissBottomSheet,
    includeCountries,
    excludeCountries,
    handleRegionsLoaded,
  ]);

  const openServiceSheet = useCallback(() => {
    showBottomSheet(
      (sheetId) => (
        <HomeServiceSheet
          initialIncludeKeys={includeServices}
          initialExcludeKeys={excludeServices}
          subscribedServices={subscribedServices}
          onChange={(nextInc, nextExc) => {
            startTransition(() => {
              setIncludeServices(nextInc);
              setExcludeServices(nextExc);
            });
          }}
          onDone={() => dismissBottomSheet(sheetId)}
        />
      ),
      {
        title: 'Streaming service',
        centerTitle: true,
        showCloseButton: false,
        size: 'large',
        scrollable: false,
      },
    );
  }, [showBottomSheet, dismissBottomSheet, includeServices, excludeServices, subscribedServices]);

  const renderFiltersHubContent = useCallback(
    () => (
      <HomeFiltersHubSheet
        mediaFilter={mediaFilter}
        includeGenreIds={homeGenreIds}
        excludeGenreIds={excludeGenreIds}
        genreLogic={homeGenreLogic}
        fromYear={homeFromYear}
        toYear={homeToYear}
        minRating={homeMinRating}
        maxRating={homeMaxRating}
        minRuntime={effectiveMinRuntime}
        maxRuntime={effectiveMaxRuntime}
        minSeasons={effectiveMinSeasons}
        maxSeasons={effectiveMaxSeasons}
        tvStatus={effectiveTvStatus}
        includeLanguages={includeLanguages}
        excludeLanguages={excludeLanguages}
        includeCountries={includeCountries}
        excludeCountries={excludeCountries}
        countryLabelByCode={countryLabelByCode}
        includeServices={includeServices}
        excludeServices={excludeServices}
        onOpenGenre={openGenreSheet}
        onOpenYear={openYearSheet}
        onOpenRating={openRatingSheet}
        onOpenRuntime={openRuntimeSheet}
        onOpenSeasons={openSeasonsSheet}
        onOpenTvStatus={openTvStatusSheet}
        onOpenLanguage={openLanguageSheet}
        onOpenCountry={openCountrySheet}
        onOpenService={openServiceSheet}
        onResetAll={resetAllHomeFilters}
      />
    ),
    [
      mediaFilter,
      homeGenreIds,
      excludeGenreIds,
      homeGenreLogic,
      homeFromYear,
      homeToYear,
      homeMinRating,
      homeMaxRating,
      effectiveMinRuntime,
      effectiveMaxRuntime,
      effectiveMinSeasons,
      effectiveMaxSeasons,
      effectiveTvStatus,
      includeLanguages,
      excludeLanguages,
      includeCountries,
      excludeCountries,
      countryLabelByCode,
      includeServices,
      excludeServices,
      openGenreSheet,
      openYearSheet,
      openRatingSheet,
      openRuntimeSheet,
      openSeasonsSheet,
      openTvStatusSheet,
      openLanguageSheet,
      openCountrySheet,
      openServiceSheet,
      resetAllHomeFilters,
    ],
  );

  // Keep the open Filters hub sheet live-synced as sub-sheets mutate filter state.
  // Depends only on stable `updateBottomSheet` (NOT the full `bottomSheet` context
  // object, which changes identity when sheets mutate).
  useEffect(() => {
    if (filtersHubSheetIdRef.current) {
      updateBottomSheet(filtersHubSheetIdRef.current, renderFiltersHubContent());
    }
  }, [updateBottomSheet, renderFiltersHubContent]);

  const openFiltersHubSheet = useCallback(() => {
    const id = showBottomSheet(() => renderFiltersHubContent(), {
      title: 'Filters',
      centerTitle: true,
      showCloseButton: false,
      size: 'large',
      scrollable: true,
      onClose: () => {
        if (filtersHubSheetIdRef.current === id) {
          filtersHubSheetIdRef.current = null;
        }
      },
    });
    filtersHubSheetIdRef.current = id;
  }, [showBottomSheet, renderFiltersHubContent]);

  const handleHeroColorChange = useCallback((newHex) => {
    atmosphereRef.current?.setColor(newHex);
  }, []);

  const openDownloadedItemSheet = useCallback(
    (railItem) => {
      const dl = railItem?.downloadEntry;
      const entries =
        Array.isArray(railItem?.downloadEntries) && railItem.downloadEntries.length > 0
          ? railItem.downloadEntries
          : dl
          ? [dl]
          : [];
      if (!dl || entries.length === 0) {
        onSelectItem?.(railItem);
        return;
      }
      Haptics.selectionAsync();
      const isMultiEpisode = entries.length > 1;

      bottomSheet.show(
        (sheetId) => (
          <DownloadedItemSheetContent
            sheetId={sheetId}
            railItem={railItem}
            initialEntries={entries}
            colors={colors}
            typography={typography}
            onDismiss={bottomSheet.dismiss}
            onSelectItem={onSelectItem}
          />
        ),
        {
          title: 'Downloaded on Device',
          centerTitle: true,
          showCloseButton: false,
          size: isMultiEpisode ? 'large' : 'medium',
          scrollable: isMultiEpisode,
        },
      );
    },
    [bottomSheet, colors, typography, onSelectItem],
  );

  const renderRail = useCallback(
    ({ item }) => {
      if (item.isAwardsHeader) {
        return (
          <View style={styles.awardsHeaderSection}>
            <ProgrammeSectionHeader
              eyebrow={item.headerEyebrow || 'GLOBAL CINEMA HONORS'}
              align="left"
              style={styles.awardsProgrammeHeader}
            />
          </View>
        );
      }

      return (
        <HomeRailRow
          category={item.category}
          items={item.items}
          sortMode={item.sortMode}
          isFirstAwardRail={Boolean(item.isFirstAwardRail)}
          colors={colors}
          typography={typography}
          radii={radii}
          onToggleRailSort={handleToggleRailSort}
          onSelectItem={onSelectItem}
          onOpenDownloadedItem={openDownloadedItemSheet}
        />
      );
    },
    [
      colors,
      typography,
      radii,
      onSelectItem,
      openDownloadedItemSheet,
      handleToggleRailSort,
    ],
  );

  const railKeyExtractor = useCallback((item) => item.category?.id || item.id, []);

  const activeFilterPills = useMemo(() => {
    const pills = [];
    if (genreActive) {
      pills.push({
        key: 'genre',
        label: formatHomeGenreSummary(homeGenreIds, excludeGenreIds, homeGenreLogic),
        onRemove: () => {
          startTransition(() => {
            setHomeGenreIds([]);
            setExcludeGenreIds([]);
            setHomeGenreLogic('OR');
          });
        },
      });
    }
    if (yearActive) {
      pills.push({
        key: 'year',
        label: formatHomeYearSummary(homeFromYear, homeToYear),
        onRemove: () => {
          startTransition(() => {
            setHomeFromYear('');
            setHomeToYear('');
          });
        },
      });
    }
    if (ratingActive) {
      pills.push({
        key: 'rating',
        label: `★ ${formatHomeRatingSummary(homeMinRating, homeMaxRating)}`,
        onRemove: () => {
          startTransition(() => {
            setHomeMinRating('');
            setHomeMaxRating('');
          });
        },
      });
    }
    if (runtimeActive) {
      pills.push({
        key: 'runtime',
        label: formatHomeRuntimeSummary(effectiveMinRuntime, effectiveMaxRuntime),
        onRemove: () => {
          startTransition(() => {
            setHomeMinRuntime('');
            setHomeMaxRuntime('');
          });
        },
      });
    }
    if (seasonsActive) {
      pills.push({
        key: 'seasons',
        label: formatHomeSeasonsSummary(effectiveMinSeasons, effectiveMaxSeasons),
        onRemove: () => {
          startTransition(() => {
            setHomeMinSeasons('');
            setHomeMaxSeasons('');
          });
        },
      });
    }
    if (tvStatusActive) {
      pills.push({
        key: 'tvStatus',
        label: formatHomeTvStatusSummary(effectiveTvStatus),
        onRemove: () => {
          startTransition(() => {
            setHomeTvStatus('');
          });
        },
      });
    }
    if (languageActive) {
      const resolveLangName = (code) =>
        code === 'other' ? 'Other' : resolveLanguageLabel(code) || code;
      const summary = formatTriStateSummary(
        includeLanguages.map(resolveLangName),
        excludeLanguages.map(resolveLangName),
        '',
      );
      if (summary) {
        pills.push({
          key: 'language',
          label: summary,
          onRemove: () => {
            startTransition(() => {
              setIncludeLanguages([]);
              setExcludeLanguages([]);
            });
          },
        });
      }
    }
    if (includeCountries.length > 0 || excludeCountries.length > 0) {
      const summary = formatTriStateSummary(
        includeCountries.map((c) => countryLabelByCode[c] || c),
        excludeCountries.map((c) => countryLabelByCode[c] || c),
        '',
      );
      if (summary) {
        pills.push({
          key: 'country',
          label: summary,
          onRemove: () => {
            startTransition(() => {
              setIncludeCountries([]);
              setExcludeCountries([]);
            });
          },
        });
      }
    }
    if (includeServices.length > 0 || excludeServices.length > 0) {
      const summary = formatTriStateSummary(
        includeServices.map(getServiceLabel),
        excludeServices.map(getServiceLabel),
        '',
      );
      if (summary) {
        pills.push({
          key: 'service',
          label: summary,
          onRemove: () => {
            startTransition(() => {
              setIncludeServices([]);
              setExcludeServices([]);
            });
          },
        });
      }
    }
    return pills;
  }, [
    genreActive,
    homeGenreIds,
    excludeGenreIds,
    homeGenreLogic,
    yearActive,
    homeFromYear,
    homeToYear,
    ratingActive,
    homeMinRating,
    homeMaxRating,
    runtimeActive,
    effectiveMinRuntime,
    effectiveMaxRuntime,
    seasonsActive,
    effectiveMinSeasons,
    effectiveMaxSeasons,
    tvStatusActive,
    effectiveTvStatus,
    languageActive,
    includeLanguages,
    excludeLanguages,
    includeCountries,
    excludeCountries,
    countryLabelByCode,
    includeServices,
    excludeServices,
  ]);

  const checkingLabel = whereChecking
    ? formatAvailabilityProgressLabel(whereProgress)
    : tvMetaChecking
      ? 'Checking availability…'
      : null;
  const showActiveFilterStrip =
    (activeFilterCount > 0 && activeFilterPills.length > 0) || Boolean(checkingLabel);
  const filterContext = activeFilterPills.map((p) => p.label).filter(Boolean).join(' · ');

  // While a filter is crawling, show skeleton only if no cached matches exist yet.
  // As soon as matches are available, the feed renders immediately and updates smoothly.
  const isWhereInitialCrawl = whereChecking && !whereMatches?.keys?.size;
  const isTvMetaInitialCrawl = tvMetaChecking && !tvMetaMap?.size;
  const isInitialFilterCrawl = isWhereInitialCrawl || isTvMetaInitialCrawl;
  const showFeedSkeleton = isInitialFilterCrawl || (!hasHeroItems && !isFiltered);
  const listHeader = useMemo(
    () => (
      <View
        style={styles.spotlightSection}
        accessibilityLabel="Spotlight titles"
      >
        {showFeedSkeleton ? (
          <View style={styles.skeletonWrap}>
            <HomeFeedSkeleton />
          </View>
        ) : hasHeroItems ? (
          <CinematicCardDeck
            items={heroPool}
            onSelectItem={onSelectItem}
            onActiveColorChange={handleHeroColorChange}
          />
        ) : null}
      </View>
    ),
    [showFeedSkeleton, hasHeroItems, heroPool, onSelectItem, handleHeroColorChange],
  );

  const renderWhereEmpty = useCallback(() => {
    if (!isFiltered || whereChecking || tvMetaChecking) return null;
    return (
      <View
        style={[
          styles.whereEmptyBox,
          { backgroundColor: colors.glass, borderColor: GOLD_DIM, borderRadius: radii.lg },
        ]}
      >
        <Ionicons
          name={whereActive ? 'eye-off-outline' : 'options-outline'}
          size={22}
          color={GOLD_ACCENT}
        />
        <Text style={[styles.whereEmptyTitle, { color: colors.onSurface, ...typography.titleMd }]}>
          No matching titles
        </Text>
        <Text style={[styles.whereEmptyText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
          None of your {scopeCount || totalLibraryTitlesCount} titles match your current filters{filterContext ? ` (${filterContext})` : ''}.
        </Text>
        <TouchableOpacity
          style={{
            marginTop: 10,
            paddingHorizontal: 16,
            paddingVertical: 8,
          }}
          activeOpacity={0.75}
          onPress={resetAllHomeFilters}
          accessibilityRole="button"
          accessibilityLabel="Reset all home filters"
        >
          <Text style={[typography.labelMd, { color: GOLD_ACCENT, fontWeight: '700' }]}>
            Reset filters
          </Text>
        </TouchableOpacity>
      </View>
    );
  }, [
    isFiltered,
    whereChecking,
    tvMetaChecking,
    colors.glass,
    colors.onSurface,
    colors.onSurfaceVariant,
    radii.lg,
    whereActive,
    typography.titleMd,
    typography.bodyMd,
    typography.labelMd,
    scopeCount,
    totalLibraryTitlesCount,
    filterContext,
    resetAllHomeFilters,
  ]);

  const listContentContainerStyle = useMemo(
    () => [
      styles.scrollInner,
      {
        paddingTop: headerOffset + (showActiveFilterStrip ? FILTER_STRIP_H : 0),
        paddingBottom: insets.bottom + 112,
      },
    ],
    [headerOffset, showActiveFilterStrip, insets.bottom],
  );

  const feedData = isInitialFilterCrawl ? EMPTY_FEED_ROWS : feedRows;

  return (
    <View style={[styles.rootWrap, { backgroundColor: colors.background }]}>
      <AmbientAtmosphere ref={atmosphereRef} />

      <HomeFilterBar
        headerScrolled={headerScrolled}
        mediaFilter={mediaFilter}
        onMediaFilterChange={handleMediaFilterChange}
        onOpenCollections={onOpenCollections}
        activeFilterCount={activeFilterCount}
        activeFilterPills={activeFilterPills}
        onClearAllFilters={resetAllHomeFilters}
        checkingLabel={checkingLabel}
        onOpenFilters={openFiltersHubSheet}
        onWordmarkPress={scrollToTop}
      />

      <FlatList
        ref={listRef}
        style={styles.scroll}
        data={feedData}
        renderItem={renderRail}
        keyExtractor={railKeyExtractor}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={renderWhereEmpty}
        contentContainerStyle={listContentContainerStyle}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={false}
        initialNumToRender={3}
        maxToRenderPerBatch={2}
        updateCellsBatchingPeriod={50}
        windowSize={3}
        nestedScrollEnabled
        overScrollMode="never"
        decelerationRate="normal"
        {...bottomNavScroll}
      />
      <ScrollToTopButton visible={showScrollToTop} onPress={scrollToTop} />
    </View>
  );
});

const styles = StyleSheet.create({
  rootWrap: { flex: 1 },
  atmosphereContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: HERO_ATMOSPHERE_HIDE_Y,
    overflow: 'hidden',
  },
  atmosphereLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  scroll: { flex: 1 },
  scrollInner: {},

  spotlightSection: {
    paddingHorizontal: 0,
    marginBottom: scale(18),
  },
  awardsHeaderSection: {
    paddingHorizontal: GRID_PAD,
    marginTop: scale(28),
    marginBottom: 0,
  },
  awardsProgrammeHeader: {
    marginBottom: 0,
  },
  firstAwardRail: {
    marginTop: scale(8),
  },
  skeletonWrap: {
    paddingHorizontal: GRID_PAD,
  },

  whereEmptyBox: {
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
    marginHorizontal: GRID_PAD,
    marginTop: scale(24),
    padding: scale(20),
  },
  whereEmptyTitle: {
    fontWeight: '800',
  },
  whereEmptyText: {
    textAlign: 'center',
  },
  downloadedSheetWrap: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    gap: 16,
    paddingBottom: 16,
  },
  downloadedSheetHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 14,
  },
  downloadedSheetPoster: {
    borderRadius: 8,
    height: 96,
    width: 64,
  },
  downloadedSheetMetaCol: {
    flex: 1,
    gap: 4,
  },
  downloadedSheetTitle: {
    fontWeight: '700',
  },
  downloadedSheetSub: {
    fontWeight: '500',
  },
  downloadedSheetActions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 20,
  },
  downloadedActionBtn: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingHorizontal: 0,
    paddingVertical: 6,
  },
  downloadedPrimaryText: {
    fontWeight: '700',
  },
  downloadedSecondaryText: {
    fontWeight: '700',
  },
  downloadedEpisodesList: {
    gap: 14,
    marginTop: 4,
  },
  downloadedEpisodeRow: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    gap: 4,
    paddingVertical: 4,
  },
  downloadedEpisodeTitle: {
    fontWeight: '700',
  },
});
