import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { trovaToast as toastiva } from '../lib/trovaToast';
import { GOLD_ACCENT } from '../theme/programme';
import { MediaArtwork } from './MediaArtwork';
import { ProgrammeEyebrowLabel } from './ProgrammeSectionHeader';
import { fetchSeasonEpisodes } from '../lib/tmdb';
import {
  isDeadOrArchiveStream,
  searchEpisodeTorrents,
  searchSeasonPackTorrents,
} from '../lib/torrentSearchEngine';
import { launchStream } from '../lib/streamLauncher';
import { useDownloads } from '../lib/downloadManager';
import {
  isEpisodeWatched,
  loadShowEpisodeProgress,
  saveShowEpisodeProgress,
  toggleEpisodeWatched,
} from '../lib/episodeProgress';

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count || 0} ${(count || 0) === 1 ? singular : plural}`;
}

function formatAirDate(airDate) {
  if (!airDate) return null;
  try {
    const d = new Date(`${airDate}T00:00:00`);
    if (Number.isNaN(d.getTime())) return airDate;
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return airDate;
  }
}

/**
 * Enhanced Season Hub: provides interactive episode browsing, episode-level
 * playback source resolution, offline 75 GB storage downloads, and complete Season Pack binge mode.
 */
export function SeasonDetailSheetContent({
  season,
  seriesTitle,
  originalTitle,
  seriesTmdbId,
  imdbId,
  seriesYear,
  seriesPosterUrl,
  colors,
  typography,
  onProgressChange,
}) {
  const [episodes, setEpisodes] = useState([]);
  const [episodesLoading, setEpisodesLoading] = useState(true);
  const [episodeProgress, setEpisodeProgress] = useState({ watched: [], lastWatched: null });
  const [launchingStreamKey, setLaunchingStreamKey] = useState(null);

  // Season Pack state
  const [seasonPacks, setSeasonPacks] = useState([]);
  const [seasonPackLoading, setSeasonPackLoading] = useState(false);
  const [showSeasonPackDrawer, setShowSeasonPackDrawer] = useState(false);
  const [showAllSeasonPacks, setShowAllSeasonPacks] = useState(false);

  // Per-episode streaming states: { [episodeNumber]: resultsArray }
  const [episodeSources, setEpisodeSources] = useState({});
  const [loadingEpisodes, setLoadingEpisodes] = useState({});
  const [expandedEpisodeSources, setExpandedEpisodeSources] = useState({});
  const [showAllEpisodeSources, setShowAllEpisodeSources] = useState({});
  const [expandedOverview, setExpandedOverview] = useState({});

  const {
    usedBytes,
    startDownload,
    pauseDownload,
    pauseByInfoHash,
    resumeDownload,
    resumeByInfoHash,
    deleteDownload,
    deleteByInfoHash,
    playDownloaded,
    getForMedia,
    getSeasonDownloads,
    formatBytes,
    formatSpeed,
  } = useDownloads();

  // Fetch season episodes from TMDb
  useEffect(() => {
    let cancelled = false;
    if (seriesTmdbId && season?.seasonNumber != null) {
      setEpisodesLoading(true);
      fetchSeasonEpisodes(seriesTmdbId, season.seasonNumber).then((eps) => {
        if (!cancelled) {
          setEpisodes(eps);
          setEpisodesLoading(false);
        }
      });
    } else {
      setEpisodesLoading(false);
    }
    return () => {
      cancelled = true;
    };
  }, [seriesTmdbId, season?.seasonNumber]);

  // Load persisted watched progress for this show
  useEffect(() => {
    let cancelled = false;
    if (seriesTmdbId != null) {
      loadShowEpisodeProgress(seriesTmdbId).then((progress) => {
        if (!cancelled) {
          setEpisodeProgress(progress);
        }
      });
    } else {
      setEpisodeProgress({ watched: [], lastWatched: null });
    }
    return () => {
      cancelled = true;
    };
  }, [seriesTmdbId]);

  const handleToggleWatched = useCallback(
    async (episodeNum) => {
      if (season?.seasonNumber == null) return;
      Haptics.selectionAsync();
      const updated = toggleEpisodeWatched(episodeProgress, season.seasonNumber, episodeNum);
      setEpisodeProgress(updated);
      if (seriesTmdbId != null) {
        await saveShowEpisodeProgress(seriesTmdbId, updated);
        onProgressChange?.(updated);
      }
    },
    [episodeProgress, season?.seasonNumber, seriesTmdbId, onProgressChange],
  );

  // Pre-fetch top season pack in the background
  useEffect(() => {
    let cancelled = false;
    if (seriesTitle && season?.seasonNumber != null) {
      setSeasonPackLoading(true);
      searchSeasonPackTorrents({
        seriesTitle,
        originalTitle,
        seasonNumber: season.seasonNumber,
        imdbId,
      }).then((packs) => {
        if (!cancelled) {
          setSeasonPacks(packs);
          setSeasonPackLoading(false);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [seriesTitle, originalTitle, season?.seasonNumber, imdbId]);

  const healthySeasonPacks = seasonPacks.filter((p) => !isDeadOrArchiveStream(p));
  const hiddenSeasonPackCount = seasonPacks.length - healthySeasonPacks.length;
  const visibleSeasonPacks =
    showAllSeasonPacks || !healthySeasonPacks.length ? seasonPacks : healthySeasonPacks;
  const topSeasonPack = healthySeasonPacks[0] || seasonPacks[0] || null;
  const seasonDownloads = getSeasonDownloads({
    imdbId,
    tmdbId: seriesTmdbId,
    season: season?.seasonNumber,
  });
  const seasonCompletedCount = seasonDownloads.filter((d) => d.state === 'completed').length;
  const seasonActiveCount = seasonDownloads.filter(
    (d) => d.state === 'downloading' || d.state === 'resolving',
  ).length;

  // Stream launch helper (auto opens mpv.android with auto-play in landscape)
  const handleLaunchStream = useCallback(
    async (magnetUrl, releaseName, fileIdx, episodeNum, streamKey) => {
      if (launchingStreamKey) return;
      const key = streamKey || `${episodeNum ?? 'season'}:${magnetUrl}`;
      Haptics.selectionAsync();
      setLaunchingStreamKey(key);
      try {
        await launchStream({
          magnetUrl,
          title: releaseName,
          mediaTitle: seriesTitle,
          originalTitle,
          year: seriesYear,
          tmdbId: seriesTmdbId,
          fileIdx,
          imdbId,
          season: season?.seasonNumber,
          episode: episodeNum,
        });
      } finally {
        setLaunchingStreamKey(null);
      }
    },
    [
      launchingStreamKey,
      imdbId,
      season?.seasonNumber,
      seriesTitle,
      originalTitle,
      seriesYear,
      seriesTmdbId,
    ],
  );

  const handleStartEpisodeDownload = useCallback(
    async (source, ep) => {
      if (!source?.magnetUrl) return;
      Haptics.selectionAsync();
      const epNum = ep?.episodeNumber || 0;
      const episodeTitles =
        !ep && episodes.length
          ? episodes.reduce((acc, item) => {
              if (item?.episodeNumber && item?.name) {
                acc[String(item.episodeNumber)] = item.name;
              }
              return acc;
            }, {})
          : undefined;

      await startDownload({
        magnet: source.magnetUrl,
        infoHash: source.infoHash,
        fileIdx: source.fileIdx,
        title: seriesTitle,
        releaseName: source.name,
        mediaType: 'tv',
        tmdbId: seriesTmdbId,
        imdbId,
        year: season?.year || seriesYear,
        posterUrl: season?.posterUrl || seriesPosterUrl || ep?.stillUrl || '',
        season: season?.seasonNumber || 0,
        episode: epNum,
        episodeTitle: ep?.name || '',
        episodeTitles,
        quality: source.attributes?.resolution || '',
        codec: source.attributes?.codec || '',
      });
    },
    [
      startDownload,
      episodes,
      seriesTitle,
      seriesTmdbId,
      imdbId,
      season?.year,
      season?.posterUrl,
      season?.seasonNumber,
      seriesYear,
      seriesPosterUrl,
    ],
  );

  // Toggle season pack drawer
  const handleToggleSeasonPack = useCallback(() => {
    Haptics.selectionAsync();
    if (!seasonPacks.length && !seasonPackLoading && seriesTitle && season?.seasonNumber != null) {
      setSeasonPackLoading(true);
      searchSeasonPackTorrents({
        seriesTitle,
        originalTitle,
        seasonNumber: season.seasonNumber,
        imdbId,
      }).then((packs) => {
        setSeasonPacks(packs);
        setSeasonPackLoading(false);
        setShowSeasonPackDrawer(true);
      });
    } else {
      setShowSeasonPackDrawer((prev) => !prev);
    }
  }, [seasonPacks.length, seasonPackLoading, seriesTitle, originalTitle, season?.seasonNumber, imdbId]);

  const fetchSourcesForEpisode = useCallback(
    async (epNum) => {
      if (episodeSources[epNum]) return episodeSources[epNum];
      setLoadingEpisodes((prev) => ({ ...prev, [epNum]: true }));
      try {
        const sources = await searchEpisodeTorrents({
          seriesTitle,
          originalTitle,
          seasonNumber: season.seasonNumber,
          episodeNumber: epNum,
          imdbId,
        });
        setEpisodeSources((prev) => ({ ...prev, [epNum]: sources }));
        return sources;
      } finally {
        setLoadingEpisodes((prev) => ({ ...prev, [epNum]: false }));
      }
    },
    [episodeSources, seriesTitle, originalTitle, season?.seasonNumber, imdbId],
  );

  // 1-tap smart launch: auto-picks & launches the best healthy stream for an episode
  const handleQuickPlayEpisode = useCallback(
    async (ep) => {
      const epNum = ep.episodeNumber;
      if (launchingStreamKey || loadingEpisodes[epNum]) return;
      Haptics.selectionAsync();
      try {
        const sources = await fetchSourcesForEpisode(epNum);
        const healthy = sources.filter((s) => !isDeadOrArchiveStream(s));
        const best = healthy[0] || sources[0] || null;

        if (!best) {
          toastiva.info(`No sources found for Episode ${epNum}`);
          return;
        }
        if (best.seeders === 0) {
          toastiva.info('Warning: Swarm has 0 seeders. Buffering may fail.');
        }

        await handleLaunchStream(
          best.magnetUrl,
          best.name,
          best.fileIdx,
          epNum,
          `ep-quick-${epNum}`,
        );
      } catch {
        toastiva.info(`Unable to query sources for Episode ${epNum}`);
      }
    },
    [launchingStreamKey, loadingEpisodes, fetchSourcesForEpisode, handleLaunchStream],
  );

  // Fetch and expand sources drawer for manual release selection
  const handleToggleEpisodeSources = useCallback(
    async (ep) => {
      Haptics.selectionAsync();
      const epNum = ep.episodeNumber;

      // If already expanded, toggle collapse
      if (expandedEpisodeSources[epNum]) {
        setExpandedEpisodeSources((prev) => ({ ...prev, [epNum]: false }));
        return;
      }

      // If already fetched, just expand
      if (episodeSources[epNum]) {
        setExpandedEpisodeSources((prev) => ({ ...prev, [epNum]: true }));
        return;
      }

      try {
        const sources = await fetchSourcesForEpisode(epNum);
        setExpandedEpisodeSources((prev) => ({ ...prev, [epNum]: true }));

        if (!sources.length) {
          toastiva.info(`No sources found for Episode ${epNum}`);
        }
      } catch {
        toastiva.info(`Unable to query sources for Episode ${epNum}`);
      }
    },
    [expandedEpisodeSources, episodeSources, fetchSourcesForEpisode],
  );

  if (!season) return null;

  const metaParts = [season.year, pluralize(season.episodeCount, 'episode')].filter(Boolean);

  return (
    <ScrollView showsVerticalScrollIndicator={false} style={styles.scroll}>
      {/* Header */}
      <View style={styles.header}>
        <MediaArtwork
          uri={season.posterUrl}
          style={styles.poster}
          accessibilityLabel={`${season.name} poster`}
          title={season.name}
          icon="tv-outline"
          instant
        />
        <View style={styles.headerBody}>
          <Text
            style={[styles.seriesTitle, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
            numberOfLines={1}
          >
            {seriesTitle}
          </Text>
          <Text
            style={[styles.seasonName, { color: colors.onSurface, ...typography.titleMd }]}
            numberOfLines={2}
          >
            {season.name}
          </Text>
          <Text
            style={[styles.seasonMeta, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
          >
            {metaParts.join(' · ')}
          </Text>
          {season.ratingValue ? (
            <View style={styles.ratingRow}>
              <Text style={[styles.ratingText, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                {season.ratingValue.toFixed(1)}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Play Season Pack (Binge Mode) Action Bar */}
      <View style={styles.seasonPackContainer}>
        <TouchableOpacity
          style={styles.seasonPackHeader}
          onPress={handleToggleSeasonPack}
          activeOpacity={0.7}
        >
          <View style={styles.seasonPackTextCol}>
            <Text style={[styles.seasonPackTitle, { color: GOLD_ACCENT, ...typography.labelMd }]}>
              Play Season Pack (Binge Mode)
            </Text>
            <Text
              style={[
                styles.seasonPackSubtitle,
                { color: colors.onSurfaceVariant, ...typography.labelSm },
              ]}
              numberOfLines={1}
            >
              {seasonActiveCount > 0
                ? `Downloading ${seasonCompletedCount}/${seasonDownloads.length} episodes to device...`
                : seasonCompletedCount > 0
                ? `${seasonCompletedCount} of ${seasonDownloads.length} episodes downloaded · Ready offline`
                : seasonPackLoading
                ? 'Searching peer swarms for season pack...'
                : topSeasonPack
                ? `${topSeasonPack.health?.badge ? `${topSeasonPack.health.badge} · ` : ''}${topSeasonPack.attributes?.resolution} · ${topSeasonPack.formattedSize} · ${topSeasonPack.scrapeVerified ? '' : '~'}${topSeasonPack.seeders} seeds`
                : 'Play complete season in one continuous playlist'}
            </Text>
          </View>
          {seasonPackLoading ? (
            <ActivityIndicator size="small" color={GOLD_ACCENT} />
          ) : (
            <Text style={[styles.streamPrimaryText, { color: GOLD_ACCENT, ...typography.labelSm }]}>
              {showSeasonPackDrawer ? 'Hide' : 'Show'}
            </Text>
          )}
        </TouchableOpacity>

        {/* Season Pack Drawer */}
        {showSeasonPackDrawer && (
          <View style={styles.seasonPackDrawer}>
            {!seasonPacks.length ? (
              <Text
                style={[
                  styles.emptySourcesText,
                  { color: colors.onSurfaceVariant, ...typography.labelSm },
                ]}
              >
                No season pack torrents found for this season.
              </Text>
            ) : (
              <>
                {visibleSeasonPacks.slice(0, showAllSeasonPacks ? 8 : 3).map((pack) => {
                const packEntries = getSeasonDownloads({
                  infoHash: pack.infoHash,
                  season: season.seasonNumber,
                });
                const completedPackEps = packEntries.filter((d) => d.state === 'completed');
                const activePackEps = packEntries.filter(
                  (d) => d.state === 'downloading' || d.state === 'resolving',
                );
                const pausedPackEps = packEntries.filter(
                  (d) => d.state === 'paused' || d.state === 'error',
                );
                const isPackCompleted =
                  packEntries.length > 0 && completedPackEps.length === packEntries.length;
                const isPackActive = activePackEps.length > 0;
                const isPackPaused = !isPackActive && pausedPackEps.length > 0;

                const packTotalBytes = packEntries.reduce((s, d) => s + (d.totalBytes || 0), 0);
                const packCompletedBytes = packEntries.reduce(
                  (s, d) => s + (d.completedBytes || 0),
                  0,
                );
                const packSpeedBps = packEntries.reduce((s, d) => s + (d.speedBps || 0), 0);
                const packPct =
                  packTotalBytes > 0
                    ? Math.round((packCompletedBytes / packTotalBytes) * 100)
                    : 0;

                return (
                  <View key={pack.infoHash} style={styles.sourceItem}>
                    <View style={styles.sourceMetaRow}>
                      <Text
                        style={[styles.sourceName, { color: colors.onSurface, ...typography.bodySm }]}
                        numberOfLines={2}
                      >
                        {pack.name}
                      </Text>
                      <View style={styles.badgeRow}>
                        {pack.health?.badge && (
                          <Text
                            style={[
                              styles.attrBadge,
                              { color: pack.health.color || GOLD_ACCENT, ...typography.labelSm },
                            ]}
                          >
                            {pack.health.badge}
                          </Text>
                        )}
                        <Text
                          style={[
                            styles.qualityBadge,
                            { color: GOLD_ACCENT, ...typography.labelSm },
                          ]}
                        >
                          {pack.attributes?.resolution}
                        </Text>
                        {pack.attributes?.codec && (
                          <Text
                            style={[
                              styles.attrBadge,
                              { color: colors.onSurfaceVariant, ...typography.labelSm },
                            ]}
                          >
                            {pack.attributes.codec}
                          </Text>
                        )}
                        {pack.attributes?.audioBadge && (
                          <View
                            style={[
                              styles.langBadgeWrap,
                              {
                                backgroundColor: pack.attributes.audioBadge.isDub
                                  ? (colors.error || '#CF6679') + '22'
                                  : GOLD_ACCENT + '20',
                                borderColor: pack.attributes.audioBadge.isDub
                                  ? (colors.error || '#CF6679') + '55'
                                  : GOLD_ACCENT + '55',
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.langBadgeText,
                                {
                                  color: pack.attributes.audioBadge.isDub
                                    ? colors.error || '#CF6679'
                                    : GOLD_ACCENT,
                                  ...typography.labelSm,
                                },
                              ]}
                            >
                              {pack.attributes.audioBadge.text}
                            </Text>
                          </View>
                        )}
                        <Text
                          style={[
                            styles.seedBadge,
                            {
                              color:
                                pack.seeders >= 20
                                  ? '#4CAF50'
                                  : pack.seeders > 0
                                  ? '#E5A93C'
                                  : colors.onSurfaceVariant,
                              ...typography.labelSm,
                            },
                          ]}
                        >
                          {pack.scrapeVerified ? `${pack.seeders} seeds` : `~${pack.seeders} seeds`}
                        </Text>
                        <Text
                          style={[
                            styles.sizeBadge,
                            { color: colors.onSurfaceVariant, ...typography.labelSm },
                          ]}
                        >
                          {pack.formattedSize}
                        </Text>
                      </View>
                      {packEntries.length > 0 ? (
                        <Text
                          style={[
                            styles.episodeDownloadStatus,
                            {
                              color: isPackCompleted ? GOLD_ACCENT : colors.onSurfaceVariant,
                              ...typography.labelSm,
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {isPackCompleted
                            ? `${completedPackEps.length} episodes downloaded · ${formatBytes(
                                packTotalBytes || packCompletedBytes,
                              )} · Ready offline`
                            : isPackActive
                            ? `Downloading ${completedPackEps.length}/${
                                packEntries.length
                              } episodes (${packPct}%) · ${formatBytes(packCompletedBytes)}${
                                packTotalBytes > 0 ? ` / ${formatBytes(packTotalBytes)}` : ''
                              }${packSpeedBps > 0 ? ` · ${formatSpeed(packSpeedBps)}` : ''}`
                            : `Paused (${completedPackEps.length}/${
                                packEntries.length
                              } episodes ready) · ${formatBytes(packCompletedBytes)}`}
                        </Text>
                      ) : null}
                    </View>

                    <View style={styles.sourceActionsRow}>
                      <TouchableOpacity
                        style={styles.streamPrimaryBtn}
                        disabled={Boolean(launchingStreamKey)}
                        onPress={() => {
                          if (completedPackEps.length > 0) {
                            Haptics.selectionAsync();
                            playDownloaded(completedPackEps[0]);
                          } else {
                            handleLaunchStream(
                              pack.magnetUrl,
                              pack.name,
                              pack.fileIdx,
                              undefined,
                              `pack-${pack.infoHash}`,
                            );
                          }
                        }}
                        activeOpacity={0.7}
                      >
                        {launchingStreamKey === `pack-${pack.infoHash}` ? (
                          <ActivityIndicator size="small" color={GOLD_ACCENT} style={styles.inlineSpinner} />
                        ) : null}
                        <Text style={[styles.streamPrimaryText, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                          {launchingStreamKey === `pack-${pack.infoHash}`
                            ? 'Launching...'
                            : completedPackEps.length > 0
                            ? `Play Episode ${completedPackEps[0].episode || 1}`
                            : 'Play Season'}
                        </Text>
                      </TouchableOpacity>

                      {isPackCompleted ? (
                        <TouchableOpacity
                          style={styles.streamSecondaryBtn}
                          onPress={() => {
                            Haptics.selectionAsync();
                            deleteByInfoHash(pack.infoHash);
                          }}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              styles.streamSecondaryText,
                              { color: colors.onSurfaceVariant, ...typography.labelSm },
                            ]}
                          >
                            Delete Season Pack
                          </Text>
                        </TouchableOpacity>
                      ) : isPackActive ? (
                        <>
                          <TouchableOpacity
                            style={styles.streamSecondaryBtn}
                            onPress={() => {
                              Haptics.selectionAsync();
                              pauseByInfoHash(pack.infoHash);
                            }}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.streamSecondaryText,
                                { color: GOLD_ACCENT, ...typography.labelSm },
                              ]}
                            >
                              Pause Pack
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.streamSecondaryBtn}
                            onPress={() => {
                              Haptics.selectionAsync();
                              deleteByInfoHash(pack.infoHash);
                            }}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.streamSecondaryText,
                                { color: colors.onSurfaceVariant, ...typography.labelSm },
                              ]}
                            >
                              Cancel Pack
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : isPackPaused ? (
                        <>
                          <TouchableOpacity
                            style={styles.streamSecondaryBtn}
                            onPress={() => {
                              Haptics.selectionAsync();
                              resumeByInfoHash(pack.infoHash, `${seriesTitle} ${season.name}`);
                            }}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.streamSecondaryText,
                                { color: GOLD_ACCENT, ...typography.labelSm },
                              ]}
                            >
                              Resume Pack
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.streamSecondaryBtn}
                            onPress={() => {
                              Haptics.selectionAsync();
                              deleteByInfoHash(pack.infoHash);
                            }}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.streamSecondaryText,
                                { color: colors.onSurfaceVariant, ...typography.labelSm },
                              ]}
                            >
                              Delete Pack
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <TouchableOpacity
                          style={styles.streamSecondaryBtn}
                          onPress={() => handleStartEpisodeDownload(pack, null)}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              styles.streamSecondaryText,
                              { color: colors.onSurface, ...typography.labelSm },
                            ]}
                          >
                            Download Season
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
                {hiddenSeasonPackCount > 0 && healthySeasonPacks.length > 0 && (
                  <TouchableOpacity
                    style={styles.streamSecondaryBtn}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setShowAllSeasonPacks((prev) => !prev);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.streamSecondaryText,
                        { color: colors.onSurfaceVariant, ...typography.labelSm },
                      ]}
                    >
                      {showAllSeasonPacks
                        ? 'Hide dead / low-seed packs'
                        : `Show ${hiddenSeasonPackCount} dead / low-seed pack${hiddenSeasonPackCount === 1 ? '' : 's'}`}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>
        )}
      </View>

      {/* Season Synopsis */}
      {season.overview ? (
        <View style={styles.synopsisBlock}>
          <ProgrammeEyebrowLabel eyebrow="Synopsis" />
          <Text style={[styles.overview, { color: colors.onSurface, ...typography.bodyMd }]}>
            {season.overview}
          </Text>
        </View>
      ) : null}

      {/* Episodes Section Header */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, typography.labelMd, { color: GOLD_ACCENT }]}>
          Episodes {episodes.length ? `(${episodes.length})` : ''}
        </Text>
        <Text style={[styles.storageText, typography.labelSm, { color: colors.onSurfaceVariant }]}>
          {formatBytes(usedBytes)} / 75 GB used
        </Text>
      </View>

      {/* Episodes List */}
      <View style={styles.episodesContainer}>
        {episodesLoading ? (
          <View style={styles.loaderCenter}>
            <ActivityIndicator size="small" color={GOLD_ACCENT} />
            <Text
              style={[
                styles.loaderText,
                { color: colors.onSurfaceVariant, ...typography.labelSm },
              ]}
            >
              Loading episodes from TMDb...
            </Text>
          </View>
        ) : !episodes.length ? (
          <View style={styles.emptyEpisodes}>
            <Text
              style={[
                styles.emptyEpisodesText,
                { color: colors.onSurfaceVariant, ...typography.bodyMd },
              ]}
            >
              No episode details available for this season.
            </Text>
          </View>
        ) : (
          episodes.map((ep) => {
            const epNum = ep.episodeNumber;
            const isLoadingStream = Boolean(loadingEpisodes[epNum]);
            const sources = episodeSources[epNum] || [];
            const isExpanded = Boolean(expandedEpisodeSources[epNum]);
            const isOverviewExpanded = Boolean(expandedOverview[epNum]);
            const formattedDate = formatAirDate(ep.airDate);
            const metaTokens = [
              formattedDate,
              ep.runtimeMinutes ? `${ep.runtimeMinutes}m` : null,
              ep.rating ? `${ep.rating}/10` : null,
            ].filter(Boolean);

            const epDownload = getForMedia({
              imdbId,
              tmdbId: seriesTmdbId,
              season: season.seasonNumber,
              episode: epNum,
            });
            const isEpCompleted = epDownload?.state === 'completed';
            const isEpActive =
              epDownload?.state === 'downloading' || epDownload?.state === 'resolving';
            const isEpPaused = epDownload?.state === 'paused' || epDownload?.state === 'error';
            const isWatched = isEpisodeWatched(episodeProgress, season.seasonNumber, epNum);
            const isLaunchingQuick = launchingStreamKey === `ep-quick-${epNum}`;

            return (
              <View key={ep.id || epNum} style={styles.episodeCard}>
                {/* Top: Still + Metadata */}
                <View style={styles.episodeRow}>
                  {ep.stillUrl ? (
                    <ExpoImage
                      source={ep.stillUrl}
                      recyclingKey={ep.stillUrl}
                      cachePolicy="memory-disk"
                      allowDownscaling
                      style={styles.episodeStill}
                      contentFit="cover"
                      transition={200}
                    />
                  ) : (
                    <View style={styles.episodePlaceholder}>
                      <Text style={{ color: colors.onSurfaceVariant, ...typography.labelSm }}>
                        {`EP ${String(epNum).padStart(2, '0')}`}
                      </Text>
                    </View>
                  )}

                  <View style={styles.episodeBody}>
                    <View style={styles.episodeHeaderRow}>
                      <Text style={[styles.episodeNumTag, { color: GOLD_ACCENT }]}>
                        EPISODE {String(epNum).padStart(2, '0')}
                      </Text>
                      <TouchableOpacity
                        style={styles.watchedToggleBtn}
                        onPress={() => handleToggleWatched(epNum)}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel={
                          isWatched
                            ? `Mark Episode ${epNum} unwatched`
                            : `Mark Episode ${epNum} watched`
                        }
                        accessibilityState={{ checked: isWatched }}
                      >
                        <Text
                          style={[
                            styles.watchedToggleText,
                            {
                              color: isWatched ? GOLD_ACCENT : colors.onSurfaceVariant,
                              ...typography.labelSm,
                            },
                          ]}
                        >
                          {isWatched ? '✓ Watched' : 'Mark Watched'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Text
                      style={[
                        styles.episodeTitle,
                        { color: colors.onSurface, ...typography.titleSm },
                      ]}
                      numberOfLines={2}
                    >
                      {ep.name}
                    </Text>
                    {metaTokens.length > 0 && (
                      <Text
                        style={[
                          styles.episodeMeta,
                          { color: colors.onSurfaceVariant, ...typography.labelSm },
                        ]}
                      >
                        {metaTokens.join(' · ')}
                      </Text>
                    )}
                  </View>
                </View>

                {/* Synopsis */}
                {ep.overview ? (
                  <View style={styles.episodeOverviewContainer}>
                    <Text
                      style={[
                        styles.episodeOverviewText,
                        { color: colors.onSurfaceVariant, ...typography.bodySm },
                      ]}
                      numberOfLines={isOverviewExpanded ? 0 : 2}
                    >
                      {ep.overview}
                    </Text>
                    {ep.overview.length > 100 && (
                      <TouchableOpacity
                        onPress={() =>
                          setExpandedOverview((prev) => ({
                            ...prev,
                            [epNum]: !prev[epNum],
                          }))
                        }
                        style={styles.moreBtn}
                      >
                        <Text style={[styles.moreBtnText, { color: GOLD_ACCENT }]}>
                          {isOverviewExpanded ? 'Less' : 'More'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : null}

                {/* Episode Download Status Banner (if downloaded or downloading) */}
                {epDownload ? (
                  <Text
                    style={[
                      styles.episodeDownloadStatus,
                      { color: isEpCompleted ? GOLD_ACCENT : colors.onSurfaceVariant, ...typography.labelSm },
                    ]}
                    numberOfLines={1}
                  >
                    {isEpCompleted
                      ? `Downloaded on device · ${formatBytes(
                          epDownload.totalBytes || epDownload.completedBytes,
                        )} · Ready offline`
                      : isEpActive
                      ? `Downloading ${Math.round((epDownload.progress || 0) * 100)}% · ${formatBytes(
                          epDownload.completedBytes,
                        )}${epDownload.totalBytes > 0 ? ` / ${formatBytes(epDownload.totalBytes)}` : ''}${
                          epDownload.speedBps > 0 ? ` · ${formatSpeed(epDownload.speedBps)}` : ''
                        }`
                      : epDownload.state === 'error'
                      ? epDownload.error || 'Download failed'
                      : `Paused at ${Math.round((epDownload.progress || 0) * 100)}% · ${formatBytes(
                          epDownload.completedBytes,
                        )}`}
                  </Text>
                ) : null}

                {/* Action Row: Play Downloaded / Stream Episode / Delete */}
                <View style={styles.episodeActionRow}>
                  {isEpCompleted && (
                    <TouchableOpacity
                      style={styles.streamEpisodeButton}
                      onPress={() => {
                        Haptics.selectionAsync();
                        playDownloaded(epDownload);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.streamEpisodeButtonText,
                          { color: GOLD_ACCENT, ...typography.labelMd },
                        ]}
                      >
                        Play Downloaded
                      </Text>
                    </TouchableOpacity>
                  )}

                  {isEpActive && (
                    <TouchableOpacity
                      style={styles.streamEpisodeButton}
                      onPress={() => {
                        Haptics.selectionAsync();
                        pauseDownload(epDownload.id);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.streamEpisodeButtonText,
                          { color: colors.onSurface, ...typography.labelMd },
                        ]}
                      >
                        Pause
                      </Text>
                    </TouchableOpacity>
                  )}

                  {isEpPaused && (
                    <TouchableOpacity
                      style={styles.streamEpisodeButton}
                      onPress={() => {
                        Haptics.selectionAsync();
                        resumeDownload(epDownload.id, `${seriesTitle} S${season.seasonNumber}E${epNum}`);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.streamEpisodeButtonText,
                          { color: GOLD_ACCENT, ...typography.labelMd },
                        ]}
                      >
                        Resume
                      </Text>
                    </TouchableOpacity>
                  )}

                  {epDownload && (
                    <TouchableOpacity
                      style={styles.streamEpisodeButton}
                      onPress={() => {
                        Haptics.selectionAsync();
                        deleteDownload(epDownload.id);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.streamEpisodeButtonText,
                          { color: colors.onSurfaceVariant, ...typography.labelMd },
                        ]}
                      >
                        {isEpCompleted ? 'Delete Download' : 'Cancel Download'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {!isEpCompleted && (
                    <TouchableOpacity
                      style={styles.streamEpisodeButton}
                      disabled={Boolean(launchingStreamKey) || isLoadingStream}
                      onPress={() => handleQuickPlayEpisode(ep)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Play Episode ${epNum}`}
                    >
                      {isLoadingStream || isLaunchingQuick ? (
                        <ActivityIndicator size="small" color={GOLD_ACCENT} />
                      ) : null}
                      <Text
                        style={[
                          styles.streamEpisodeButtonText,
                          {
                            color: GOLD_ACCENT,
                            ...typography.labelMd,
                          },
                        ]}
                      >
                        {isLaunchingQuick
                          ? 'Launching...'
                          : isLoadingStream
                          ? 'Searching Swarms...'
                          : 'Play Episode'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={styles.streamEpisodeButton}
                    disabled={isLoadingStream}
                    onPress={() => handleToggleEpisodeSources(ep)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isExpanded
                        ? `Hide sources for Episode ${epNum}`
                        : `Show sources for Episode ${epNum}`
                    }
                  >
                    <Text
                      style={[
                        styles.streamEpisodeButtonText,
                        {
                          color: colors.onSurfaceVariant,
                          ...typography.labelMd,
                        },
                      ]}
                    >
                      {isExpanded
                        ? 'Hide Sources'
                        : isEpCompleted
                        ? 'Other Sources'
                        : 'Sources'}
                    </Text>
                    {sources.length > 0 && !isExpanded && (
                      <Text
                        style={[
                          styles.sourceCountBadge,
                          { color: colors.onSurfaceVariant, ...typography.labelSm },
                        ]}
                      >
                        {sources.length}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>

                {/* Expanded Stream Sources Drawer */}
                {isExpanded && (() => {
                  const healthyEpSources = sources.filter((s) => !isDeadOrArchiveStream(s));
                  const hiddenEpCount = sources.length - healthyEpSources.length;
                  const showAllForEp = Boolean(showAllEpisodeSources[epNum]);
                  const visibleEpSources =
                    showAllForEp || !healthyEpSources.length ? sources : healthyEpSources;

                  return (
                  <View style={styles.episodeSourcesDrawer}>
                    {!sources.length ? (
                      <Text
                        style={[
                          styles.emptySourcesText,
                          { color: colors.onSurfaceVariant, ...typography.labelSm },
                        ]}
                      >
                        No active sources found for this episode.
                      </Text>
                    ) : (
                      <>
                        {visibleEpSources.slice(0, showAllForEp ? 10 : 5).map((source) => {
                        const srcDownload = getForMedia({
                          infoHash: source.infoHash,
                          season: season.seasonNumber,
                          episode: epNum,
                        });
                        const isSrcCompleted = srcDownload?.state === 'completed';
                        const isSrcActive =
                          srcDownload?.state === 'downloading' || srcDownload?.state === 'resolving';
                        const isSrcPaused = srcDownload?.state === 'paused';

                        return (
                          <View key={source.infoHash} style={styles.sourceItem}>
                            <View style={styles.sourceMetaRow}>
                              <Text
                                style={[
                                  styles.sourceName,
                                  { color: colors.onSurface, ...typography.bodySm },
                                ]}
                                numberOfLines={2}
                              >
                                {source.name}
                              </Text>
                              <View style={styles.badgeRow}>
                                {source.health?.badge && (
                                  <Text
                                    style={[
                                      styles.attrBadge,
                                      { color: source.health.color || GOLD_ACCENT, ...typography.labelSm },
                                    ]}
                                  >
                                    {source.health.badge}
                                  </Text>
                                )}
                                {source.isSeasonPackFallback && (
                                  <Text
                                    style={[
                                      styles.attrBadge,
                                      { color: GOLD_ACCENT, ...typography.labelSm },
                                    ]}
                                  >
                                    Season Pack
                                  </Text>
                                )}
                                <Text
                                  style={[
                                    styles.qualityBadge,
                                    { color: GOLD_ACCENT, ...typography.labelSm },
                                  ]}
                                >
                                  {source.attributes?.resolution}
                                </Text>
                                {source.attributes?.codec && (
                                  <Text
                                    style={[
                                      styles.attrBadge,
                                      { color: colors.onSurfaceVariant, ...typography.labelSm },
                                    ]}
                                  >
                                    {source.attributes.codec}
                                  </Text>
                                )}
                                {source.attributes?.audioBadge && (
                                  <View
                                    style={[
                                      styles.langBadgeWrap,
                                      {
                                        backgroundColor: source.attributes.audioBadge.isDub
                                          ? (colors.error || '#CF6679') + '22'
                                          : GOLD_ACCENT + '20',
                                        borderColor: source.attributes.audioBadge.isDub
                                          ? (colors.error || '#CF6679') + '55'
                                          : GOLD_ACCENT + '55',
                                      },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.langBadgeText,
                                        {
                                          color: source.attributes.audioBadge.isDub
                                            ? colors.error || '#CF6679'
                                            : GOLD_ACCENT,
                                          ...typography.labelSm,
                                        },
                                      ]}
                                    >
                                      {source.attributes.audioBadge.text}
                                    </Text>
                                  </View>
                                )}
                                <Text
                                  style={[
                                    styles.seedBadge,
                                    {
                                      color:
                                        source.seeders >= 20
                                          ? '#4CAF50'
                                          : source.seeders > 0
                                          ? '#E5A93C'
                                          : colors.onSurfaceVariant,
                                      ...typography.labelSm,
                                    },
                                  ]}
                                >
                                  {source.scrapeVerified
                                    ? `${source.seeders} seeds`
                                    : `~${source.seeders} seeds`}
                                </Text>
                                <Text
                                  style={[
                                    styles.sizeBadge,
                                    { color: colors.onSurfaceVariant, ...typography.labelSm },
                                  ]}
                                >
                                  {source.formattedSize}
                                </Text>
                              </View>
                            </View>

                            <View style={styles.sourceActionsRow}>
                              <TouchableOpacity
                                style={styles.streamPrimaryBtn}
                                disabled={Boolean(launchingStreamKey)}
                                onPress={() => {
                                  if (isSrcCompleted) {
                                    Haptics.selectionAsync();
                                    playDownloaded(srcDownload);
                                  } else {
                                    handleLaunchStream(
                                      source.magnetUrl,
                                      source.name,
                                      source.fileIdx,
                                      epNum,
                                      `ep-${epNum}-${source.infoHash}`,
                                    );
                                  }
                                }}
                                activeOpacity={0.7}
                              >
                                {launchingStreamKey === `ep-${epNum}-${source.infoHash}` ? (
                                  <ActivityIndicator
                                    size="small"
                                    color={GOLD_ACCENT}
                                    style={styles.inlineSpinner}
                                  />
                                ) : null}
                                <Text
                                  style={[
                                    styles.streamPrimaryText,
                                    { color: GOLD_ACCENT, ...typography.labelSm },
                                  ]}
                                >
                                  {launchingStreamKey === `ep-${epNum}-${source.infoHash}`
                                    ? 'Launching...'
                                    : isSrcCompleted
                                    ? 'Play Downloaded'
                                    : 'Play'}
                                </Text>
                              </TouchableOpacity>

                              {isSrcCompleted ? (
                                <TouchableOpacity
                                  style={styles.streamSecondaryBtn}
                                  onPress={() => {
                                    Haptics.selectionAsync();
                                    deleteDownload(srcDownload.id);
                                  }}
                                  activeOpacity={0.7}
                                >
                                  <Text
                                    style={[
                                      styles.streamSecondaryText,
                                      { color: colors.onSurfaceVariant, ...typography.labelSm },
                                    ]}
                                  >
                                    Delete Download
                                  </Text>
                                </TouchableOpacity>
                              ) : isSrcActive ? (
                                <>
                                  <TouchableOpacity
                                    style={styles.streamSecondaryBtn}
                                    onPress={() => {
                                      Haptics.selectionAsync();
                                      pauseDownload(srcDownload.id);
                                    }}
                                    activeOpacity={0.7}
                                  >
                                    <Text
                                      style={[
                                        styles.streamSecondaryText,
                                        { color: GOLD_ACCENT, ...typography.labelSm },
                                      ]}
                                    >
                                      {`Downloading ${Math.round((srcDownload.progress || 0) * 100)}% · Pause`}
                                    </Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={styles.streamSecondaryBtn}
                                    onPress={() => {
                                      Haptics.selectionAsync();
                                      deleteDownload(srcDownload.id);
                                    }}
                                    activeOpacity={0.7}
                                  >
                                    <Text
                                      style={[
                                        styles.streamSecondaryText,
                                        { color: colors.onSurfaceVariant, ...typography.labelSm },
                                      ]}
                                    >
                                      Cancel
                                    </Text>
                                  </TouchableOpacity>
                                </>
                              ) : isSrcPaused ? (
                                <>
                                  <TouchableOpacity
                                    style={styles.streamSecondaryBtn}
                                    onPress={() => {
                                      Haptics.selectionAsync();
                                      resumeDownload(
                                        srcDownload.id,
                                        `${seriesTitle} S${season.seasonNumber}E${epNum}`,
                                      );
                                    }}
                                    activeOpacity={0.7}
                                  >
                                    <Text
                                      style={[
                                        styles.streamSecondaryText,
                                        { color: GOLD_ACCENT, ...typography.labelSm },
                                      ]}
                                    >
                                      {`Resume (${Math.round((srcDownload.progress || 0) * 100)}%)`}
                                    </Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={styles.streamSecondaryBtn}
                                    onPress={() => {
                                      Haptics.selectionAsync();
                                      deleteDownload(srcDownload.id);
                                    }}
                                    activeOpacity={0.7}
                                  >
                                    <Text
                                      style={[
                                        styles.streamSecondaryText,
                                        { color: colors.onSurfaceVariant, ...typography.labelSm },
                                      ]}
                                    >
                                      Delete
                                    </Text>
                                  </TouchableOpacity>
                                </>
                              ) : (
                                <TouchableOpacity
                                  style={styles.streamSecondaryBtn}
                                  onPress={() => handleStartEpisodeDownload(source, ep)}
                                  activeOpacity={0.7}
                                >
                                  <Text
                                    style={[
                                      styles.streamSecondaryText,
                                      { color: colors.onSurface, ...typography.labelSm },
                                    ]}
                                  >
                                    Download
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        );
                      })}
                        {hiddenEpCount > 0 && healthyEpSources.length > 0 && (
                          <TouchableOpacity
                            style={styles.streamSecondaryBtn}
                            onPress={() => {
                              Haptics.selectionAsync();
                              setShowAllEpisodeSources((prev) => ({
                                ...prev,
                                [epNum]: !prev[epNum],
                              }));
                            }}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.streamSecondaryText,
                                { color: colors.onSurfaceVariant, ...typography.labelSm },
                              ]}
                            >
                              {showAllForEp
                                ? 'Hide dead / low-seed sources'
                                : `Show ${hiddenEpCount} dead / low-seed source${hiddenEpCount === 1 ? '' : 's'}`}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </>
                    )}
                  </View>
                  );
                })()}
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 16,
  },
  poster: {
    aspectRatio: 2 / 3,
    borderRadius: 10,
    width: 92,
  },
  headerBody: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  seriesTitle: {
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  seasonName: {
    fontWeight: '800',
  },
  seasonMeta: {
    fontWeight: '600',
  },
  ratingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    marginTop: 2,
  },
  ratingText: {
    fontWeight: '800',
  },
  seasonPackContainer: {
    marginBottom: 16,
  },
  seasonPackHeader: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 0,
    paddingVertical: 8,
  },
  seasonPackTextCol: {
    flex: 1,
  },
  seasonPackTitle: {
    fontWeight: '700',
  },
  seasonPackSubtitle: {
    marginTop: 2,
  },
  seasonPackDrawer: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingHorizontal: 0,
    paddingVertical: 4,
  },
  synopsisBlock: {
    marginBottom: 20,
  },
  overview: {
    fontWeight: '400',
    lineHeight: 24,
  },
  sectionHeaderRow: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: {
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  storageText: {
    fontWeight: '500',
  },
  episodesContainer: {
    gap: 20,
    paddingBottom: 40,
  },
  loaderCenter: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 36,
  },
  loaderText: {
    fontWeight: '500',
  },
  emptyEpisodes: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 36,
  },
  emptyEpisodesText: {
    textAlign: 'center',
  },
  episodeCard: {
    paddingBottom: 16,
  },
  episodeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  episodeStill: {
    aspectRatio: 16 / 9,
    borderRadius: 8,
    width: 120,
  },
  episodePlaceholder: {
    alignItems: 'center',
    aspectRatio: 16 / 9,
    borderRadius: 8,
    justifyContent: 'center',
    width: 120,
  },
  episodeBody: {
    flex: 1,
    gap: 3,
  },
  episodeHeaderRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  watchedToggleBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  watchedToggleText: {
    fontWeight: '700',
  },
  inlineSpinner: {
    marginRight: 6,
  },
  episodeNumTag: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  episodeTitle: {
    fontWeight: '700',
    lineHeight: 20,
  },
  episodeMeta: {
    fontWeight: '500',
    marginTop: 2,
  },
  episodeOverviewContainer: {
    marginTop: 8,
  },
  episodeOverviewText: {
    fontWeight: '400',
    lineHeight: 20,
  },
  moreBtn: {
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  moreBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  episodeDownloadStatus: {
    fontWeight: '600',
    marginTop: 6,
  },
  episodeActionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
    marginTop: 8,
  },
  streamEpisodeButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'transparent',
    borderWidth: 0,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 0,
    paddingVertical: 4,
  },
  streamEpisodeButtonText: {
    fontWeight: '700',
  },
  sourceCountBadge: {
    marginLeft: 6,
  },
  episodeSourcesDrawer: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    marginTop: 6,
    paddingHorizontal: 0,
    paddingVertical: 2,
  },
  emptySourcesText: {
    paddingVertical: 10,
    textAlign: 'center',
  },
  sourceItem: {
    gap: 8,
    paddingVertical: 8,
  },
  sourceMetaRow: {
    gap: 4,
  },
  sourceName: {
    fontWeight: '600',
    lineHeight: 18,
  },
  badgeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  qualityBadge: {
    fontWeight: '800',
  },
  langBadgeWrap: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langBadgeText: {
    fontWeight: '700',
  },
  attrBadge: {
    fontWeight: '600',
  },
  seedBadge: {
    fontWeight: '700',
  },
  sizeBadge: {
    fontWeight: '500',
  },
  sourceActionsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
    marginTop: 2,
  },
  streamPrimaryBtn: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    flexDirection: 'row',
    paddingHorizontal: 0,
    paddingVertical: 4,
  },
  streamPrimaryText: {
    color: GOLD_ACCENT,
    fontWeight: '700',
  },
  streamSecondaryBtn: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    flexDirection: 'row',
    paddingHorizontal: 0,
    paddingVertical: 4,
  },
  streamSecondaryText: {
    fontWeight: '700',
  },
});
