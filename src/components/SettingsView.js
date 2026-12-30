import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ScrollView,
  FlatList,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Constants from 'expo-constants';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Path, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomNavScroll } from '../context/BottomNavVisibilityContext';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useTheme } from '../theme/ThemeProvider';
import { trovaAlert } from '../context/AlertContext';
import { trovaToast } from '../context/ToastContext';
import {
  mergeWatchlistsNoDuplicates,
  mergeCollectionsNoDuplicates,
  normalizeImportedWatchlistItems,
  parseWatchlistImportJson,
  stringifyWatchlistExport,
  summarizeBackupImport,
} from '../lib/watchlistBackup';
import {
  buildWatchlistItemFromCsvMatch,
  parseMediaCsv,
  pickBestTmdbMatch,
} from '../lib/csvImport';
import {
  formatQuotaLine,
  formatResetHint,
  getRateQuotaSnapshot,
  subscribeRateQuota,
} from '../lib/apiRateQuota';
import {
  DEFAULT_WHERE_TO_WATCH_COUNTRY,
  FALLBACK_WATCH_REGIONS,
  WHERE_TO_WATCH_SERVICES,
  formatSubscribedServicesSummary,
  loadWhereToWatchPrefs,
  normalizeSubscribedServices,
  saveWhereToWatchPrefs,
  subscribeWhereToWatchPrefs,
} from '../lib/whereToWatch';
import { fetchWatchProviderRegions, searchLiveCandidates } from '../lib/tmdb';
import {
  SHEET_GRADIENTS,
  SheetSearchInput,
  SheetSelectionSurface,
  useBottomSheet,
} from './StackBottomSheet';
import { scale, verticalScale } from '../utils/responsive';
import { GOLD_ACCENT, GOLD_DIM, GRID_PAD } from '../theme/programme';
import { ProgrammeSectionHeader } from './ProgrammeSectionHeader';
import { ProgrammeHairline } from './ProgrammeHairline';

export function formatAppVersionLabel({
  nativeAppVersion,
  nativeBuildVersion,
  configVersion,
  configBuildVersion,
} = {}) {
  const version = String(nativeAppVersion || configVersion || '1.0.0').trim();
  const rawBuild = nativeBuildVersion ?? configBuildVersion;
  const build = rawBuild != null && String(rawBuild).trim() !== '' ? String(rawBuild).trim() : null;
  return build ? `Trova v${version} (Build ${build})` : `Trova v${version}`;
}

function GlassPanel({ children, glassSurface, radii, style }) {
  return (
    <View
      style={[
        styles.glassPanel,
        {
          backgroundColor: glassSurface,
          borderColor: GOLD_DIM,
          borderRadius: radii.lg,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

function PanelDivider() {
  return <ProgrammeHairline style={styles.panelDivider} />;
}

function ActionRow({ icon, label, value = null, onPress, disabled, busy, colors, typography }) {
  return (
    <TouchableOpacity
      style={styles.actionRow}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.78}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}: ${value}` : label}
      accessibilityState={{ disabled: Boolean(disabled) }}
    >
      <View style={styles.actionLeft}>
        <Ionicons name={icon} size={18} color={GOLD_ACCENT} style={styles.actionIcon} />
        <Text style={[styles.actionLabel, { color: colors.onSurface, ...typography.bodyMd }]}>
          {label}
        </Text>
      </View>
      <View style={styles.actionRight}>
        {value ? (
          <Text
            style={[
              styles.actionValue,
              { color: colors.onSurfaceVariant, ...typography.labelSm },
            ]}
            numberOfLines={1}
          >
            {value}
          </Text>
        ) : null}
        {busy ? (
          <ActivityIndicator
            size="small"
            color={GOLD_ACCENT}
            accessibilityLabel={`${label} in progress`}
          />
        ) : (
          <Ionicons name="chevron-forward" size={15} color={GOLD_ACCENT} style={{ opacity: 0.72 }} />
        )}
      </View>
    </TouchableOpacity>
  );
}

let cachedSettingsRegions = null;

function DefaultRegionPickerSheet({ selectedCode, onSelect }) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const [regions, setRegions] = useState(
    () => cachedSettingsRegions || FALLBACK_WATCH_REGIONS,
  );
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    if (cachedSettingsRegions) return undefined;
    let alive = true;
    fetchWatchProviderRegions()
      .then((list) => {
        if (!alive || !Array.isArray(list) || list.length === 0) return;
        cachedSettingsRegions = list;
        setRegions(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return regions;
    return regions.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q),
    );
  }, [regions, deferredQuery]);

  const renderItem = useCallback(
    ({ item }) => {
      const selected = item.code === selectedCode;
      return (
        <TouchableOpacity
          style={styles.regionRow}
          activeOpacity={0.74}
          onPress={() => onSelect(item)}
          accessibilityRole="button"
          accessibilityState={{ selected }}
          accessibilityLabel={`${item.label} (${item.code})`}
        >
          {selected ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
          <Text
            style={[
              styles.regionLabel,
              {
                color: selected ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                ...typography.bodyLg,
                fontWeight: selected ? '700' : '500',
              },
            ]}
            numberOfLines={1}
          >
            {item.label}
          </Text>
          <View style={styles.regionRight}>
            <Text
              style={[
                styles.regionCode,
                {
                  color: selected
                    ? SHEET_GRADIENTS.selectedRow.textColor
                    : colors.onSurfaceVariant,
                  ...typography.labelSm,
                },
              ]}
            >
              {item.code}
            </Text>
            {selected ? (
              <Ionicons
                name="checkmark"
                size={18}
                color={SHEET_GRADIENTS.selectedRow.iconColor}
              />
            ) : null}
          </View>
        </TouchableOpacity>
      );
    },
    [selectedCode, onSelect, colors.onSurface, colors.onSurfaceVariant, typography.bodyLg, typography.labelSm],
  );

  const keyExtractor = useCallback((item) => item.code, []);

  return (
    <View style={styles.regionSheetWrap}>
      <SheetSearchInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search countries…"
        accessibilityLabel="Search streaming regions"
      />
      <FlatList
        data={filtered}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.regionList}
        contentContainerStyle={styles.regionListContent}
        ListEmptyComponent={
          <Text
            style={[
              styles.regionEmpty,
              { color: colors.onSurfaceVariant, ...typography.bodyMd },
            ]}
          >
            No matching countries.
          </Text>
        }
      />
    </View>
  );
}

function SubscribedServicesPickerSheet({ initialSubscribedServices, onChange }) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const [selected, setSelected] = useState(() =>
    normalizeSubscribedServices(initialSubscribedServices),
  );

  const isAll = selected === null;
  const selectedSet = useMemo(() => new Set(selected || []), [selected]);

  const handleSelectAll = useCallback(() => {
    setSelected(null);
    onChange(null);
  }, [onChange]);

  const handleToggleService = useCallback(
    (serviceKey) => {
      setSelected((current) => {
        let next;
        if (current === null) {
          next = [serviceKey];
        } else if (current.includes(serviceKey)) {
          const remaining = current.filter((k) => k !== serviceKey);
          next = normalizeSubscribedServices(remaining);
        } else {
          next = normalizeSubscribedServices([...current, serviceKey]);
        }
        onChange(next);
        return next;
      });
    },
    [onChange],
  );

  const renderItem = useCallback(
    ({ item }) => {
      const checked = !isAll && selectedSet.has(item.key);
      return (
        <TouchableOpacity
          style={styles.regionRow}
          activeOpacity={0.74}
          onPress={() => handleToggleService(item.key)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked }}
          accessibilityLabel={item.label}
        >
          {checked ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
          <Text
            style={[
              styles.regionLabel,
              {
                color: checked ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                ...typography.bodyLg,
                fontWeight: checked ? '700' : '500',
              },
            ]}
            numberOfLines={1}
          >
            {item.label}
          </Text>
          {checked ? (
            <Ionicons
              name="checkmark"
              size={18}
              color={SHEET_GRADIENTS.selectedRow.iconColor}
            />
          ) : null}
        </TouchableOpacity>
      );
    },
    [
      isAll,
      selectedSet,
      handleToggleService,
      colors.onSurface,
      typography.bodyLg,
    ],
  );

  const keyExtractor = useCallback((item) => item.key, []);

  const listHeader = useMemo(
    () => (
      <TouchableOpacity
        style={[styles.regionRow, styles.allServicesRow]}
        activeOpacity={0.74}
        onPress={handleSelectAll}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isAll }}
        accessibilityLabel="All Available Services"
      >
        {isAll ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
        <View style={styles.serviceAllCopy}>
          <Text
            style={[
              styles.regionLabel,
              {
                color: isAll ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                ...typography.bodyLg,
                fontWeight: isAll ? '700' : '600',
              },
            ]}
            numberOfLines={1}
          >
            All Available Services
          </Text>
          <Text
            style={[
              styles.serviceAllSub,
              {
                color: isAll ? 'rgba(248, 222, 149, 0.82)' : colors.onSurfaceVariant,
                ...typography.labelSm,
              },
            ]}
          >
            {`Show availability across all ${WHERE_TO_WATCH_SERVICES.length} streaming services`}
          </Text>
        </View>
        {isAll ? (
          <Ionicons
            name="checkmark"
            size={18}
            color={SHEET_GRADIENTS.selectedRow.iconColor}
          />
        ) : null}
      </TouchableOpacity>
    ),
    [isAll, handleSelectAll, colors.onSurface, colors.onSurfaceVariant, typography.bodyLg, typography.labelSm],
  );

  const listFooter = useMemo(
    () => (
      <Text
        style={[
          styles.regionEmpty,
          { color: colors.onSurfaceVariant, ...typography.labelSm, paddingVertical: scale(12) },
        ]}
      >
        Only selected services appear across Home, Discover, and Title Detail.
      </Text>
    ),
    [colors.onSurfaceVariant, typography.labelSm],
  );

  return (
    <View style={styles.regionSheetWrap}>
      <FlatList
        data={WHERE_TO_WATCH_SERVICES}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        showsVerticalScrollIndicator={false}
        style={styles.regionList}
        contentContainerStyle={styles.regionListContent}
      />
    </View>
  );
}

function QuotaProviderBlock({ title, bodyLines, colors, typography, spacing, isLast }) {
  return (
    <View>
      <View style={styles.quotaBlock}>
        <Text style={[styles.quotaProvider, { color: colors.onSurface, ...typography.bodyMd }]}>
          {title}
        </Text>
        {bodyLines.map((line, i) => (
          <Text
            key={i}
            style={[
              i === 0 ? styles.quotaPrimary : styles.quotaSecondary,
              {
                color: line.tone === 'error' ? colors.error : colors.onSurfaceVariant,
                ...typography.labelSm,
                marginTop: i === 0 ? spacing[2] : spacing[1],
              },
            ]}
          >
            {line.text}
          </Text>
        ))}
      </View>
      {!isLast ? <PanelDivider /> : null}
    </View>
  );
}

function ApiQuotaPanel({ colors, typography, spacing, glassSurface, radii }) {
  const [quota, setQuota] = useState(getRateQuotaSnapshot);

  useEffect(() => subscribeRateQuota(setQuota), []);

  const { tmdb, trakt, omdb } = quota;

  const linesFor = (state) => {
    const out = [];
    if (state.rateLimitedAt) {
      const wait =
        state.retryAfterSec != null && Number.isFinite(state.retryAfterSec)
          ? ` The service asked to wait about ${state.retryAfterSec}s before trying again.`
          : '';
      out.push({ text: `A rate limit (HTTP 429) was hit recently.${wait}`, tone: 'error' });
    }
    const q = formatQuotaLine(state);
    if (q) out.push({ text: q, tone: 'default' });
    else if (!state.rateLimitedAt && state.lastUpdated && state.sessionRequests === undefined) {
      out.push({
        text: 'The last successful call did not include quota headers; limits may still apply on the provider side.',
        tone: 'default',
      });
    } else if (!state.rateLimitedAt && !state.lastUpdated) {
      out.push({
        text: 'No data yet. Search or open titles and values will update from API responses.',
        tone: 'default',
      });
    }
    const resetHint = formatResetHint(state.resetEpochSec);
    if (resetHint && !state.rateLimitedAt) out.push({ text: resetHint, tone: 'default' });
    if (out.length === 0) {
      out.push({ text: 'No quota details available for the last response.', tone: 'default' });
    }
    return out;
  };

  const omdbLines = () => {
    const out = [];
    if (omdb.rateLimitedAt) {
      const wait =
        omdb.retryAfterSec != null && Number.isFinite(omdb.retryAfterSec)
          ? ` Retry after about ${omdb.retryAfterSec}s.`
          : '';
      out.push({ text: `A rate limit (HTTP 429) was hit recently.${wait}`, tone: 'error' });
    }
    const q = formatQuotaLine(omdb);
    if (q) out.push({ text: q, tone: 'default' });
    out.push({
      text: `This session: ${omdb.sessionRequests ?? 0} request(s) (unique titles are cached).`,
      tone: 'default',
    });
    out.push({
      text: `Typical free tier: about ${omdb.documentedDailyMax ?? 1000} calls per day. ${omdb.documentedNote || ''}`,
      tone: 'default',
    });
    return out;
  };

  const providers = [
    { key: 'tmdb', title: 'The Movie Database (TMDB)', lines: linesFor(tmdb) },
    { key: 'trakt', title: 'Trakt', lines: linesFor(trakt) },
    { key: 'omdb', title: 'OMDb', lines: omdbLines() },
  ];

  return (
    <View>
      {providers.map((provider, index) => (
        <QuotaProviderBlock
          key={provider.key}
          title={provider.title}
          bodyLines={provider.lines}
          colors={colors}
          typography={typography}
          spacing={spacing}
          isLast={index === providers.length - 1}
        />
      ))}
    </View>
  );
}

const TMDB_LOGO_PATH =
  'M51.06,66.7h0A17.67,17.67,0,0,1,68.73,49h-.1A17.67,17.67,0,0,1,86.3,66.7h0A17.67,17.67,0,0,1,68.63,84.37h.1A17.67,17.67,0,0,1,51.06,66.7Zm82.67-31.33h32.9A17.67,17.67,0,0,0,184.3,17.7h0A17.67,17.67,0,0,0,166.63,0h-32.9A17.67,17.67,0,0,0,116.06,17.7h0A17.67,17.67,0,0,0,133.73,35.37Zm-113,98h63.9A17.67,17.67,0,0,0,102.3,115.7h0A17.67,17.67,0,0,0,84.63,98H20.73A17.67,17.67,0,0,0,3.06,115.7h0A17.67,17.67,0,0,0,20.73,133.37Zm83.92-49h6.25L125.5,49h-8.35l-8.9,23.2h-.1L99.4,49H90.5Zm32.45,0h7.8V49h-7.8Zm22.2,0h24.95V77.2H167.1V70h15.35V62.8H167.1V56.2h16.25V49h-24ZM10.1,35.4h7.8V6.9H28V0H0V6.9H10.1ZM39,35.4h7.8V20.1H61.9V35.4h7.8V0H61.9V13.2H46.75V0H39Zm41.25,0h25V28.2H88V21h15.35V13.8H88V7.2h16.25V0h-24Zm-79,49H9V57.25h.1l9,27.15H24l9.3-27.15h.1V84.4h7.8V49H29.45l-8.2,23.1h-.1L13,49H1.2Zm112.09,49H126a24.59,24.59,0,0,0,7.56-1.15,19.52,19.52,0,0,0,6.35-3.37,16.37,16.37,0,0,0,4.37-5.5A16.91,16.91,0,0,0,146,115.8a18.5,18.5,0,0,0-1.68-8.25,15.1,15.1,0,0,0-4.52-5.53A18.55,18.55,0,0,0,133.07,99,33.54,33.54,0,0,0,125,98H113.29Zm7.81-28.2h4.6a17.43,17.43,0,0,1,4.67.62,11.68,11.68,0,0,1,3.88,1.88,9,9,0,0,1,2.62,3.18,9.87,9.87,0,0,1,1,4.52,11.92,11.92,0,0,1-1,5.08,8.69,8.69,0,0,1-2.67,3.34,10.87,10.87,0,0,1-4,1.83,21.57,21.57,0,0,1-5,.55H121.1Zm36.14,28.2h14.5a23.11,23.11,0,0,0,4.73-.5,13.38,13.38,0,0,0,4.27-1.65,9.42,9.42,0,0,0,3.1-3,8.52,8.52,0,0,0,1.2-4.68,9.16,9.16,0,0,0-.55-3.2,7.79,7.79,0,0,0-1.57-2.62,8.38,8.38,0,0,0-2.45-1.85,10,10,0,0,0-3.18-1v-.1a9.28,9.28,0,0,0,4.43-2.82,7.42,7.42,0,0,0,1.67-5,8.34,8.34,0,0,0-1.15-4.65,7.88,7.88,0,0,0-3-2.73,12.9,12.9,0,0,0-4.17-1.3,34.42,34.42,0,0,0-4.63-.32h-13.2Zm7.8-28.8h5.3a10.79,10.79,0,0,1,1.85.17,5.77,5.77,0,0,1,1.7.58,3.33,3.33,0,0,1,1.23,1.13,3.22,3.22,0,0,1,.47,1.82,3.63,3.63,0,0,1-.42,1.8,3.34,3.34,0,0,1-1.13,1.2,4.78,4.78,0,0,1-1.57.65,8.16,8.16,0,0,1-1.78.2H165Zm0,14.15h5.9a15.12,15.12,0,0,1,2.05.15,7.83,7.83,0,0,1,2,.55,4,4,0,0,1,1.58,1.17,3.13,3.13,0,0,1,.62,2,3.71,3.71,0,0,1-.47,1.95,4,4,0,0,1-1.23,1.3,4.78,4.78,0,0,1-1.67.7,8.91,8.91,0,0,1-1.83.2h-7Z';

function TmdbLogo({ width = 44 }) {
  const height = (width * 133.4) / 185.04;
  return (
    <Svg
      width={width}
      height={height}
      viewBox="0 0 185.04 133.4"
      accessibilityRole="image"
      accessibilityLabel="The Movie Database logo"
    >
      <Defs>
        <SvgLinearGradient
          id="tmdbGradient"
          x1="0"
          y1="66.7"
          x2="185.04"
          y2="66.7"
          gradientUnits="userSpaceOnUse"
        >
          <Stop offset="0" stopColor="#90cea1" />
          <Stop offset="0.56" stopColor="#3cbec9" />
          <Stop offset="1" stopColor="#00b3e5" />
        </SvgLinearGradient>
      </Defs>
      <Path fill="url(#tmdbGradient)" d={TMDB_LOGO_PATH} />
    </Svg>
  );
}

function CreditBlock({ title, body, colors, typography, isLast, children }) {
  return (
    <View>
      <View style={styles.creditBlock}>
        {children}
        {title ? (
          <Text style={[styles.creditTitle, { color: colors.onSurface, ...typography.bodyMd }]}>
            {title}
          </Text>
        ) : null}
        <Text
          style={[styles.creditBody, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
        >
          {body}
        </Text>
      </View>
      {!isLast ? <PanelDivider /> : null}
    </View>
  );
}

function CreditsPanel({ colors, typography, glassSurface, radii }) {
  return (
    <GlassPanel glassSurface={glassSurface} radii={radii}>
      <CreditBlock
        body="This product uses the TMDB API but is not endorsed or certified by TMDB."
        colors={colors}
        typography={typography}
      >
        <View style={styles.tmdbLogoWrap}>
          <TmdbLogo width={44} />
        </View>
      </CreditBlock>
      <CreditBlock
        title="Streaming availability"
        body="Where-to-watch data is provided by JustWatch."
        colors={colors}
        typography={typography}
      />
      <CreditBlock
        title="Additional data"
        body="Ratings and metadata are sourced from Trakt and OMDb."
        colors={colors}
        typography={typography}
        isLast
      />
    </GlassPanel>
  );
}

export function SettingsView({
  watchlist = [],
  collections = [],
  persistWatchlistChange,
  persistCollectionsChange,
}) {
  const { theme } = useTheme();
  const { colors, spacing, typography, radii } = theme;
  const insets = useSafeAreaInsets();
  const bottomSheet = useBottomSheet();
  const [backupBusy, setBackupBusy] = useState(false);
  const [csvProgress, setCsvProgress] = useState(null);
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false);
  const [wherePrefs, setWherePrefs] = useState({
    countryCode: DEFAULT_WHERE_TO_WATCH_COUNTRY.code,
    countryLabel: DEFAULT_WHERE_TO_WATCH_COUNTRY.label,
    serviceKey: null,
    subscribedServices: null,
  });
  const bottomNavScroll = useBottomNavScroll();

  useEffect(() => {
    let alive = true;
    loadWhereToWatchPrefs().then((prefs) => {
      if (alive && prefs?.countryCode) {
        setWherePrefs(prefs);
      }
    });
    const unsubscribe = subscribeWhereToWatchPrefs((prefs) => {
      if (alive && prefs?.countryCode) {
        setWherePrefs(prefs);
      }
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const handleOpenRegionPicker = useCallback(() => {
    bottomSheet.show(
      (sheetId) => (
        <DefaultRegionPickerSheet
          selectedCode={wherePrefs.countryCode}
          onSelect={(region) => {
            const nextPrefs = {
              countryCode: region.code,
              countryLabel: region.label,
              serviceKey: wherePrefs.serviceKey || null,
              subscribedServices: wherePrefs.subscribedServices ?? null,
            };
            setWherePrefs(nextPrefs);
            void saveWhereToWatchPrefs(nextPrefs);
            bottomSheet.dismiss(sheetId);
            trovaToast.success(`Default region set to ${region.label}`);
          }}
        />
      ),
      {
        title: 'Default Streaming Region',
        centerTitle: true,
        size: 'large',
        scrollable: false,
      },
    );
  }, [bottomSheet, wherePrefs]);

  const handleOpenServicesPicker = useCallback(() => {
    bottomSheet.show(
      () => (
        <SubscribedServicesPickerSheet
          initialSubscribedServices={wherePrefs.subscribedServices}
          onChange={(nextSubscribed) => {
            setWherePrefs((prev) => {
              const nextPrefs = {
                countryCode: prev.countryCode,
                countryLabel: prev.countryLabel,
                serviceKey: prev.serviceKey || null,
                subscribedServices: nextSubscribed,
              };
              void saveWhereToWatchPrefs(nextPrefs);
              return nextPrefs;
            });
          }}
        />
      ),
      {
        title: 'My Streaming Services',
        centerTitle: true,
        size: 'large',
        scrollable: false,
      },
    );
  }, [bottomSheet, wherePrefs.subscribedServices]);

  const toggleDiagnostics = useCallback(() => {
    setDiagnosticsExpanded((prev) => !prev);
  }, []);

  const handleVersionPress = useCallback(() => {
    trovaAlert(
      'System Diagnostics',
      'Trova alert and notification systems are online and calibrated to the gold palette.',
      [
        { text: 'Dismiss', style: 'cancel' },
        {
          text: 'Trigger Toast',
          style: 'default',
          onPress: () => {
            trovaToast.success('Trova gold capsule toast verified!', { title: 'SYSTEM' });
          },
        },
      ],
    );
  }, []);

  const glassSurface = colors.glass;
  const appVersionLabel = useMemo(
    () =>
      formatAppVersionLabel({
        nativeAppVersion: Constants.nativeAppVersion,
        nativeBuildVersion: Constants.nativeBuildVersion,
        configVersion: Constants.expoConfig?.version,
        configBuildVersion:
          Constants.expoConfig?.android?.versionCode ?? Constants.expoConfig?.ios?.buildNumber,
      }),
    [],
  );
  const atmosphereColors = useMemo(
    () => [colors.surfaceContainerHigh, colors.background],
    [colors],
  );

  const handleExportWatchlist = async () => {
    const baseDir = FileSystem.cacheDirectory;
    if (!baseDir) {
      trovaAlert('Export unavailable', 'File storage is not available on this device.');
      return;
    }

    setBackupBusy(true);
    try {
      const json = stringifyWatchlistExport(watchlist, collections);
      const safeDate = new Date().toISOString().slice(0, 10);
      const fileUri = `${baseDir}trova-watchlist-${safeDate}.json`;
      await FileSystem.writeAsStringAsync(fileUri, json, {
        encoding: FileSystem.EncodingType.UTF8,
      });

      const canShare =
        typeof Sharing?.isAvailableAsync === 'function'
          ? await Sharing.isAvailableAsync()
          : false;
      if (!canShare || typeof Sharing?.shareAsync !== 'function') {
        trovaAlert('Sharing unavailable', 'This device cannot open the system share sheet.');
        return;
      }

      await Sharing.shareAsync(fileUri, {
        mimeType: 'application/json',
        dialogTitle: 'Export watchlist',
        UTI: 'public.json',
      });
      trovaToast.success('Watchlist backup exported');
    } catch (err) {
      trovaAlert('Export failed', err?.message || 'Could not export your watchlist.');
    } finally {
      setBackupBusy(false);
    }
  };

  const applyImportedItems = async (items, mode, importedCollections = []) => {
    if (!persistWatchlistChange) return;

    if (mode === 'merge' && (!items || items.length === 0)) {
      trovaAlert('Nothing to merge', 'This file contains no titles to add.');
      return;
    }

    if (mode === 'replace') {
      const next = normalizeImportedWatchlistItems(items);
      const msg =
        next.length === 0
          ? 'Watchlist cleared.'
          : `Watchlist replaced with ${next.length} title${next.length === 1 ? '' : 's'}.`;
      await persistWatchlistChange(next, watchlist, msg, 'bookmark-outline');
      if (persistCollectionsChange && importedCollections.length > 0) {
        await persistCollectionsChange(importedCollections, collections);
      }
      return;
    }

    const diff = summarizeBackupImport(watchlist, items);
    const merged = mergeWatchlistsNoDuplicates(watchlist, items);
    const mergedCollections = mergeCollectionsNoDuplicates(collections, importedCollections);
    let msg;
    if (diff.addedCount === 0 && diff.updatedCount === 0) {
      msg = 'Nothing new was added. Entries from this file were already up to date.';
    } else {
      const parts = [];
      if (diff.addedCount > 0) parts.push(`+${diff.addedCount} new`);
      if (diff.updatedCount > 0) parts.push(`${diff.updatedCount} updated`);
      msg = `Merged backup (${parts.join(' · ')}). Your watchlist now has ${merged.length} entr${merged.length === 1 ? 'y' : 'ies'}.`;
    }
    await persistWatchlistChange(merged, watchlist, msg, 'bookmark-outline');
    if (persistCollectionsChange) {
      await persistCollectionsChange(mergedCollections, collections);
    }
  };

  const promptImportMode = (items, importedCollections = []) => {
    const n = items.length;
    const diff = summarizeBackupImport(watchlist, items);
    const summary =
      n === 0
        ? 'This file contains no titles. You can still replace your watchlist to clear it.'
        : `This backup contains ${n} title${n === 1 ? '' : 's'} (+${diff.addedCount} new · ${diff.updatedCount} updated).`;

    trovaAlert('Import Watchlist', `${summary}\n\nChoose how you would like to apply this file to your library:`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Merge',
        style: 'default',
        onPress: () => {
          void applyImportedItems(items, 'merge', importedCollections);
        },
      },
      {
        text: 'Replace All',
        style: 'destructive',
        onPress: () => {
          trovaAlert(
            'Replace Library?',
            'This removes all titles currently saved on this device and replaces them with the file.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Replace All',
                style: 'destructive',
                onPress: () => {
                  void applyImportedItems(items, 'replace', importedCollections);
                },
              },
            ],
          );
        },
      },
    ]);
  };

  const handleImportWatchlist = async () => {
    setBackupBusy(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets?.length) {
        return;
      }

      const uri = result.assets[0].uri;
      const text = await FileSystem.readAsStringAsync(uri);
      const parsed = parseWatchlistImportJson(text);

      if (!parsed.ok) {
        trovaAlert('Could not import', parsed.error || 'Invalid file.');
        return;
      }

      promptImportMode(parsed.items, parsed.collections || []);
    } catch (err) {
      trovaAlert('Import failed', err?.message || 'Could not read the selected file.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportCsv = async () => {
    setBackupBusy(true);
    setCsvProgress(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets?.length) {
        return;
      }

      const asset = result.assets[0];
      const text = await FileSystem.readAsStringAsync(asset.uri);
      const parsed = parseMediaCsv(text, { fileName: asset.name });

      if (!parsed.items.length) {
        trovaAlert(
          'Nothing to import',
          'No valid movie or TV rows were found in this CSV file.',
        );
        return;
      }

      const total = parsed.items.length;
      const resolved = [];
      let completed = 0;
      const CONCURRENCY = 4;
      let cursor = 0;

      const worker = async () => {
        while (cursor < total) {
          const idx = cursor;
          cursor += 1;
          const csvItem = parsed.items[idx];
          try {
            const primaryQuery = csvItem.year
              ? `${csvItem.title} ${csvItem.year}`
              : csvItem.title;
            let candidates = await searchLiveCandidates(primaryQuery);
            let match = pickBestTmdbMatch(csvItem, candidates);
            if (!match && csvItem.year) {
              candidates = await searchLiveCandidates(csvItem.title);
              match = pickBestTmdbMatch(csvItem, candidates);
            }
            if (match) {
              const built = buildWatchlistItemFromCsvMatch(csvItem, match, parsed.format);
              if (built) resolved.push(built);
            }
          } catch {
            // Skip individual lookup failures so the rest of the CSV still imports.
          } finally {
            completed += 1;
            setCsvProgress(`${completed}/${total}`);
          }
        }
      };

      const workers = Array.from({ length: Math.min(CONCURRENCY, total) }, () => worker());
      await Promise.all(workers);

      if (resolved.length === 0) {
        trovaAlert(
          'No matches found',
          'Could not match any titles from this CSV file on TMDB.',
        );
        return;
      }

      const diff = summarizeBackupImport(watchlist, resolved);
      const merged = mergeWatchlistsNoDuplicates(watchlist, resolved);
      const formatLabel =
        parsed.format === 'imdb'
          ? 'IMDb'
          : parsed.format === 'letterboxd'
            ? 'Letterboxd'
            : 'CSV';
      const unmatched = total - resolved.length;
      const parts = [];
      if (diff.addedCount > 0) parts.push(`+${diff.addedCount} new`);
      if (diff.updatedCount > 0) parts.push(`${diff.updatedCount} updated`);
      if (unmatched > 0) parts.push(`${unmatched} unmatched`);

      const summaryMsg =
        diff.addedCount === 0 && diff.updatedCount === 0
          ? `${formatLabel} CSV: all ${resolved.length} matched title${resolved.length === 1 ? '' : 's'} already up to date${unmatched > 0 ? ` (${unmatched} unmatched)` : ''}.`
          : `${formatLabel} CSV imported (${parts.join(' · ')}).`;

      if (persistWatchlistChange) {
        await persistWatchlistChange(merged, watchlist, summaryMsg, 'document-text-outline');
      } else {
        trovaToast.success(summaryMsg);
      }
    } catch (err) {
      trovaAlert('CSV import failed', err?.message || 'Could not import the selected CSV file.');
    } finally {
      setCsvProgress(null);
      setBackupBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LinearGradient colors={atmosphereColors} style={styles.atmosphereTop} pointerEvents="none" />

      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + scale(12), paddingBottom: insets.bottom + 112 },
        ]}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={Platform.OS === 'android'}
        overScrollMode="never"
        {...bottomNavScroll}
      >
        <ProgrammeSectionHeader
          eyebrow="Preferences"
          title="Settings"
          subtitle="Your Programme Specification"
        />

        <ProgrammeHairline />

        <ProgrammeSectionHeader
          align="left"
          eyebrow="Streaming"
          title="Default Streaming Region"
          subtitle="Set your home country once to pre-configure streaming availability across Home, Discover, and Detail."
          titleVariant="titleMd"
        />
        <GlassPanel glassSurface={glassSurface} radii={radii} style={styles.blockPanel}>
          <ActionRow
            icon="globe-outline"
            label="Default region"
            value={`${wherePrefs.countryLabel} (${wherePrefs.countryCode})`}
            onPress={handleOpenRegionPicker}
            colors={colors}
            typography={typography}
          />
          <PanelDivider />
          <ActionRow
            icon="tv-outline"
            label="My Streaming Services"
            value={formatSubscribedServicesSummary(wherePrefs.subscribedServices)}
            onPress={handleOpenServicesPicker}
            colors={colors}
            typography={typography}
          />
        </GlassPanel>

        <ProgrammeHairline />

        <ProgrammeSectionHeader
          align="left"
          eyebrow="Library"
          title="Watchlist Backup"
          subtitle="Export a JSON backup to move your list to another device, or import a file you exported earlier. Merge adds only titles you do not already have (same movie or show)."
          titleVariant="titleMd"
        />
        <GlassPanel glassSurface={glassSurface} radii={radii} style={styles.blockPanel}>
          <ActionRow
            icon="share-outline"
            label="Export watchlist"
            onPress={handleExportWatchlist}
            disabled={backupBusy}
            busy={backupBusy}
            colors={colors}
            typography={typography}
          />
          <PanelDivider />
          <ActionRow
            icon="download-outline"
            label="Import watchlist"
            onPress={handleImportWatchlist}
            disabled={backupBusy}
            busy={backupBusy && !csvProgress}
            colors={colors}
            typography={typography}
          />
          <PanelDivider />
          <ActionRow
            icon="document-text-outline"
            label="Import IMDb / Letterboxd CSV"
            value={csvProgress}
            onPress={handleImportCsv}
            disabled={backupBusy}
            busy={backupBusy && Boolean(csvProgress)}
            colors={colors}
            typography={typography}
          />
        </GlassPanel>

        <ProgrammeHairline />

        <ProgrammeSectionHeader
          align="left"
          eyebrow="About"
          title="Credits"
          subtitle="Trova is an independent, non-commercial app built on these data providers."
          titleVariant="titleMd"
        />
        <CreditsPanel
          colors={colors}
          typography={typography}
          glassSurface={glassSurface}
          radii={radii}
        />

        <ProgrammeHairline />

        <GlassPanel glassSurface={glassSurface} radii={radii} style={styles.blockPanel}>
          <TouchableOpacity
            style={styles.actionRow}
            onPress={toggleDiagnostics}
            activeOpacity={0.78}
            accessibilityRole="button"
            accessibilityState={{ expanded: diagnosticsExpanded }}
            accessibilityLabel="Diagnostics"
          >
            <View style={styles.actionLeft}>
              <Ionicons name="pulse-outline" size={18} color={GOLD_ACCENT} style={styles.actionIcon} />
              <View style={styles.diagnosticsTitleWrap}>
                <Text style={[styles.actionLabel, { color: colors.onSurface, ...typography.bodyMd }]}>
                  Diagnostics
                </Text>
                <Text
                  style={[
                    styles.diagnosticsSub,
                    { color: colors.onSurfaceVariant, ...typography.labelSm },
                  ]}
                >
                  Test alerts & API rate limits
                </Text>
              </View>
            </View>
            <Ionicons
              name={diagnosticsExpanded ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={GOLD_ACCENT}
              style={{ opacity: 0.78 }}
            />
          </TouchableOpacity>

          {diagnosticsExpanded ? (
            <View>
              <PanelDivider />
              <ActionRow
                icon="notifications-outline"
                label="Test alerts & toasts"
                onPress={handleVersionPress}
                colors={colors}
                typography={typography}
              />
              <PanelDivider />
              <View style={styles.diagnosticsSectionHeader}>
                <Text
                  style={[
                    styles.diagnosticsSectionTitle,
                    { color: GOLD_ACCENT, ...typography.labelSm },
                  ]}
                >
                  API Rate Limits
                </Text>
                <Text
                  style={[
                    styles.diagnosticsSectionSub,
                    { color: colors.onSurfaceVariant, ...typography.labelSm },
                  ]}
                >
                  Live figures from provider headers. If you hit 429, wait before refreshing.
                </Text>
              </View>
              <PanelDivider />
              <ApiQuotaPanel
                colors={colors}
                typography={typography}
                spacing={spacing}
                glassSurface={glassSurface}
                radii={radii}
              />
            </View>
          ) : null}
        </GlassPanel>

        <TouchableOpacity
          onPress={handleVersionPress}
          activeOpacity={0.7}
          style={styles.footer}
          accessibilityRole="button"
          accessibilityLabel="System Diagnostics"
        >
          <Text style={[styles.version, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
            {appVersionLabel}
          </Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Top safe-area scrim so scrolled content never collides with Android status bar icons */}
      <LinearGradient
        colors={[colors.background, colors.background, 'transparent']}
        locations={[0, 0.65, 1]}
        style={[styles.topSafeScrim, { height: insets.top + scale(16) }]}
        pointerEvents="none"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topSafeScrim: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 10,
  },
  atmosphereTop: {
    height: verticalScale(220),
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: GRID_PAD,
  },
  blockPanel: {
    marginBottom: scale(4),
  },
  glassPanel: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    ...Platform.select({
      android: { elevation: 0 },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
      },
    }),
  },
  panelDivider: {
    marginBottom: 0,
    marginHorizontal: scale(16),
  },
  actionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: scale(16),
    paddingVertical: scale(12),
  },
  actionLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    flex: 1,
  },
  actionIcon: {
    marginRight: scale(12),
  },
  actionLabel: {
    fontWeight: '600',
  },
  actionRight: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: scale(8),
  },
  actionValue: {
    fontWeight: '600',
    maxWidth: scale(150),
  },
  diagnosticsTitleWrap: {
    flex: 1,
    gap: 2,
  },
  diagnosticsSub: {
    opacity: 0.78,
  },
  diagnosticsSectionHeader: {
    paddingHorizontal: scale(16),
    paddingVertical: scale(12),
    gap: 4,
  },
  diagnosticsSectionTitle: {
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  diagnosticsSectionSub: {
    lineHeight: 16,
    opacity: 0.85,
  },
  regionSheetWrap: {
    flex: 1,
    gap: scale(10),
  },
  regionList: {
    flex: 1,
  },
  regionListContent: {
    paddingBottom: scale(24),
    gap: 2,
  },
  regionRow: {
    alignItems: 'center',
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: scale(14),
    paddingVertical: scale(10),
  },
  regionLabel: {
    flex: 1,
    marginRight: scale(10),
  },
  regionRight: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: scale(8),
  },
  regionCode: {
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  regionEmpty: {
    paddingVertical: scale(24),
    textAlign: 'center',
  },
  allServicesRow: {
    marginBottom: scale(6),
    minHeight: 56,
  },
  serviceAllCopy: {
    flex: 1,
    marginRight: scale(10),
  },
  serviceAllSub: {
    marginTop: 2,
  },
  quotaBlock: {
    paddingHorizontal: scale(16),
    paddingVertical: scale(14),
  },
  creditBlock: {
    paddingHorizontal: scale(16),
    paddingVertical: scale(14),
  },
  tmdbLogoWrap: {
    marginBottom: scale(10),
  },
  creditTitle: {
    fontWeight: '700',
    marginBottom: scale(4),
  },
  creditBody: {
    lineHeight: 18,
  },
  quotaProvider: {
    fontWeight: '700',
  },
  quotaPrimary: {
    lineHeight: 20,
  },
  quotaSecondary: {
    lineHeight: 16,
  },
  footer: {
    alignItems: 'center',
    marginTop: scale(28),
    paddingBottom: scale(12),
  },
  version: {
    fontWeight: '700',
    letterSpacing: 2,
    opacity: 0.5,
    paddingEnd: 3,
    textTransform: 'uppercase',
  },
});
