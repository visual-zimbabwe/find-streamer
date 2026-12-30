import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  SERVICE_LABELS,
  flagForCountryCode,
  serviceLabelsForRow,
} from '../lib/providerAvailability';
import {
  buildWatchProviderUrl,
  filterAvailabilityByServices,
  getActiveServiceKeys,
  isAllServicesSelected,
  loadWhereToWatchPrefs,
  saveWhereToWatchPrefs,
  subscribeWhereToWatchPrefs,
} from '../lib/whereToWatch';
import { GOLD_ACCENT, GOLD_DIM } from '../theme/programme';
import { hugLabel } from '../utils/labelText';
import { ProgrammeEyebrowLabel } from './ProgrammeSectionHeader';
import { useBottomSheet } from './StackBottomSheet';
import { WhereToWatchCountrySheet } from './WhereToWatchSheets';

/** Countries rendered before the user asks for the full list. */
const COLLAPSED_ROW_COUNT = 8;

function joinWithOr(names) {
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
}

/**
 * Global availability atlas for one title: every country where it streams free
 * (subscription / ad-supported), filterable by service.
 *
 * Deliberately *not* localised down to the viewer's country — showing the whole
 * world is the point of this section. The viewer's own country is called out in
 * a status line so that answer is always one glance away, however long the list
 * gets and wherever the country falls alphabetically.
 *
 * Mount with `key={tmdbId}` so filter/expand state resets between titles.
 */
export function WhereToWatchSection({
  rows,
  providerSummary = [],
  confidence,
  isTv,
  tmdbId,
  mediaType,
  colors,
  typography,
  showHeader = false,
  onPlayNow,
  homeCountry: controlledHomeCountry,
  onHomeCountryChange,
  subscribedServices: controlledSubscribedServices,
  totalUnfilteredRowCount = 0,
}) {
  const { show: showSheet, dismiss: dismissSheet } = useBottomSheet();
  const [serviceFilter, setServiceFilter] = useState(null);
  const [showAllCountries, setShowAllCountries] = useState(false);
  const [localHomeCountry, setLocalHomeCountry] = useState(null);
  const [localSubscribedServices, setLocalSubscribedServices] = useState(null);
  const homeCountry = controlledHomeCountry ?? localHomeCountry;
  const subscribedServices =
    controlledSubscribedServices !== undefined
      ? controlledSubscribedServices
      : localSubscribedServices;

  // Reuses the country and subscribed services persisted in whereToWatchPrefs.
  useEffect(() => {
    let cancelled = false;
    loadWhereToWatchPrefs().then((prefs) => {
      if (cancelled) return;
      if (!controlledHomeCountry && prefs?.countryCode) {
        setLocalHomeCountry({ code: prefs.countryCode, label: prefs.countryLabel });
      }
      if (controlledSubscribedServices === undefined) {
        setLocalSubscribedServices(prefs?.subscribedServices ?? null);
      }
    });
    const unsubscribe = subscribeWhereToWatchPrefs((prefs) => {
      if (cancelled) return;
      if (!controlledHomeCountry && prefs?.countryCode) {
        setLocalHomeCountry({ code: prefs.countryCode, label: prefs.countryLabel });
      }
      if (controlledSubscribedServices === undefined) {
        setLocalSubscribedServices(prefs?.subscribedServices ?? null);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [controlledHomeCountry, controlledSubscribedServices]);

  const activeServiceFilter =
    serviceFilter &&
    (isAllServicesSelected(subscribedServices) ||
      getActiveServiceKeys(subscribedServices).includes(serviceFilter))
      ? serviceFilter
      : null;

  const handleOpenCountryPicker = useCallback(() => {
    Haptics.selectionAsync();
    let sheetId;
    const handleSelectCountry = (region) => {
      if (!region?.code) return;
      const nextCountry = { code: region.code, label: region.label };
      setLocalHomeCountry(nextCountry);
      onHomeCountryChange?.(nextCountry);
      loadWhereToWatchPrefs().then((prefs) => {
        saveWhereToWatchPrefs({
          countryCode: nextCountry.code,
          countryLabel: nextCountry.label,
          serviceKey: prefs?.serviceKey ?? null,
        });
      });
      if (sheetId) dismissSheet(sheetId);
    };
    sheetId = showSheet(
      <WhereToWatchCountrySheet
        selectedCode={homeCountry?.code || null}
        onSelect={handleSelectCountry}
      />,
      {
        title: 'Your Country',
        centerTitle: true,
        showCloseButton: false,
        size: 'large',
        scrollable: true,
        dismissOnBackdrop: true,
      },
    );
  }, [dismissSheet, homeCountry?.code, onHomeCountryChange, showSheet]);

  const handleOpenProvider = useCallback(
    (countryCode, serviceKey = null) => {
      const url = buildWatchProviderUrl({
        tmdbId,
        mediaType: mediaType || (isTv ? 'tv' : 'movie'),
        countryCode,
        serviceKey,
      });
      if (!url) return;
      Haptics.selectionAsync();
      Linking.openURL(url).catch(() => {});
    },
    [isTv, mediaType, tmdbId],
  );

  const allRows = useMemo(
    () => filterAvailabilityByServices(rows || [], subscribedServices),
    [rows, subscribedServices],
  );

  const filteredProviderSummary = useMemo(
    () => filterAvailabilityByServices(providerSummary, subscribedServices),
    [providerSummary, subscribedServices],
  );

  const availableProviders = useMemo(
    () => filteredProviderSummary.filter((provider) => provider.count > 0),
    [filteredProviderSummary],
  );

  const hasUnsubscribedAvailability =
    !isAllServicesSelected(subscribedServices) &&
    allRows.length === 0 &&
    (totalUnfilteredRowCount > 0 || (rows?.length || 0) > 0);

  const filteredRows = useMemo(
    () => (activeServiceFilter ? allRows.filter((row) => row.providers[activeServiceFilter]) : allRows),
    [allRows, activeServiceFilter],
  );

  const visibleRows = showAllCountries ? filteredRows : filteredRows.slice(0, COLLAPSED_ROW_COUNT);
  const hiddenRowCount = filteredRows.length - visibleRows.length;

  const homeRow = useMemo(
    () => (homeCountry ? allRows.find((row) => row.code === homeCountry.code) : null),
    [allRows, homeCountry],
  );

  const handleServicePress = useCallback((key) => {
    Haptics.selectionAsync();
    setShowAllCountries(false);
    setServiceFilter((current) => (current === key ? null : key));
  }, []);

  const handleShowAll = useCallback(() => {
    Haptics.selectionAsync();
    setShowAllCountries(true);
  }, []);

  const filterLabel = activeServiceFilter ? SERVICE_LABELS[activeServiceFilter] : null;

  // Availability in the viewer's own country, under the current filter.
  let homeStatus = null;
  if (homeCountry) {
    const homeServices = serviceLabelsForRow(homeRow);
    const streamsHere = activeServiceFilter
      ? Boolean(homeRow?.providers[activeServiceFilter])
      : homeServices.length > 0;

    let detail;
    if (streamsHere) {
      detail = activeServiceFilter ? filterLabel : homeServices.join(', ');
    } else if (activeServiceFilter) {
      detail = `Not on ${filterLabel} here`;
    } else {
      detail = 'Not on subscription services here right now';
    }
    homeStatus = { streamsHere, detail };
  }

  return (
    <View style={styles.section}>
      {showHeader ? <ProgrammeEyebrowLabel eyebrow="Where To Watch" /> : null}

      {isTv && confidence === 'episode' ? (
        <View style={[styles.confidenceRow, !showHeader && { marginTop: 0 }]}>
          <Ionicons name="shield-checkmark-outline" size={14} color={GOLD_ACCENT} />
          <Text
            style={[styles.confidenceText, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
          >
            Every episode checked — not just the series listing
          </Text>
        </View>
      ) : null}

      {allRows.length === 0 ? (
        <View style={styles.availabilityEmpty}>
          <View style={styles.availabilityEmptyBody}>
            <Text
              style={[
                styles.availabilityEmptyTitle,
                { color: colors.onSurface, ...typography.bodyMd },
              ]}
            >
              {hasUnsubscribedAvailability
                ? 'Not on your selected streaming services.'
                : 'Not on major subscription services right now.'}
            </Text>
            {hasUnsubscribedAvailability ? (
              <Text
                style={[
                  styles.availabilityEmptyText,
                  { color: colors.onSurfaceVariant, ...typography.labelSm },
                ]}
              >
                Not on your selected streaming services · Manage in Settings.
              </Text>
            ) : isTv ? (
              <Text
                style={[
                  styles.availabilityEmptyText,
                  { color: colors.onSurfaceVariant, ...typography.labelSm },
                ]}
              >
                {`Select a season in the Seasons tab to stream directly in Trova. Subscription tracking covers ${joinWithOr(
                  Object.values(SERVICE_LABELS),
                )}.`}
              </Text>
            ) : (
              <Text
                style={[
                  styles.availabilityEmptyText,
                  { color: colors.onSurfaceVariant, ...typography.labelSm },
                ]}
              >
                {'Use '}
                <Text
                  style={{ color: GOLD_ACCENT, fontWeight: '700' }}
                  onPress={onPlayNow}
                >
                  Play Now
                </Text>
                {` above to stream directly in Trova. Subscription tracking covers ${joinWithOr(
                  Object.values(SERVICE_LABELS),
                )}.`}
              </Text>
            )}
          </View>
        </View>
      ) : (
        <>
          {availableProviders.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterScroll}
            >
              <TouchableOpacity
                style={[
                  styles.filterChip,
                  { borderColor: colors.outlineVariant },
                  !activeServiceFilter && styles.filterChipActive,
                ]}
                onPress={() => handleServicePress(null)}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={`Show all services, ${allRows.length} countries`}
                accessibilityState={{ selected: !activeServiceFilter }}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.filterChipText,
                    {
                      color: !activeServiceFilter ? GOLD_ACCENT : colors.onSurfaceVariant,
                      ...typography.labelSm,
                    },
                  ]}
                >
                  {hugLabel(`All · ${allRows.length}`)}
                </Text>
              </TouchableOpacity>

              {availableProviders.map((provider) => {
                const isActive = activeServiceFilter === provider.key;
                return (
                  <TouchableOpacity
                    key={provider.key}
                    style={[
                      styles.filterChip,
                      { borderColor: colors.outlineVariant },
                      isActive && styles.filterChipActive,
                    ]}
                    onPress={() => handleServicePress(provider.key)}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel={`${provider.label}, ${provider.count} ${
                      provider.count === 1 ? 'country' : 'countries'
                    }`}
                    accessibilityState={{ selected: isActive }}
                  >
                    {provider.logoUrl ? (
                      <Image
                        source={{ uri: provider.logoUrl }}
                        style={styles.filterChipLogo}
                        importantForAccessibility="no"
                      />
                    ) : (
                      <View
                        style={[styles.dot, { backgroundColor: provider.fallbackColor }]}
                        importantForAccessibility="no"
                      />
                    )}
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.filterChipText,
                        {
                          color: isActive ? GOLD_ACCENT : colors.onSurfaceVariant,
                          ...typography.labelSm,
                        },
                      ]}
                    >
                      {hugLabel(`${provider.label} · ${provider.count}`)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}

          {homeStatus ? (
            <TouchableOpacity
              onPress={handleOpenCountryPicker}
              activeOpacity={0.78}
              style={[
                styles.homeStatus,
                {
                  backgroundColor: colors.surfaceContainer,
                  borderColor: homeStatus.streamsHere ? GOLD_DIM : colors.outlineVariant,
                },
              ]}
              accessible
              accessibilityRole="button"
              accessibilityLabel={`In your country, ${homeCountry.label}: ${homeStatus.detail}`}
              accessibilityHint="Opens country picker to change your home country"
            >
              <View style={styles.homeStatusBody}>
                <Text
                  style={[
                    styles.homeStatusLabel,
                    { color: colors.onSurfaceVariant, ...typography.labelSm },
                  ]}
                >
                  {`${
                    flagForCountryCode(homeCountry.code)
                      ? `${flagForCountryCode(homeCountry.code)} `
                      : ''
                  }Your country · ${homeCountry.label}`}
                </Text>
                <Text
                  style={[
                    styles.homeStatusDetail,
                    {
                      color: homeStatus.streamsHere ? GOLD_ACCENT : colors.onSurfaceVariant,
                      ...typography.bodyMd,
                    },
                  ]}
                  numberOfLines={2}
                >
                  {homeStatus.detail}
                </Text>
              </View>
              <View style={styles.homeStatusAction} importantForAccessibility="no">
                <Text
                  style={[
                    styles.homeStatusChangeText,
                    { color: colors.onSurfaceVariant, ...typography.labelSm },
                  ]}
                >
                  Change
                </Text>
                <Ionicons name="chevron-forward" size={14} color={colors.onSurfaceVariant} />
              </View>
            </TouchableOpacity>
          ) : null}

          <View style={styles.table}>
            {visibleRows.map((row, rowIndex) => {
              const isHome = homeCountry ? row.code === homeCountry.code : false;
              const rowServices = serviceLabelsForRow(row);
              const flag = flagForCountryCode(row.code);
              return (
                <View
                  key={row.code}
                  style={[
                    styles.tableRow,
                    rowIndex > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: GOLD_DIM,
                    },
                    isHome && styles.tableRowHome,
                  ]}
                >
                  <TouchableOpacity
                    onPress={() => handleOpenProvider(row.code, activeServiceFilter)}
                    activeOpacity={0.72}
                    style={styles.countryTrigger}
                    accessibilityRole="button"
                    accessibilityLabel={`${row.country}${
                      isHome ? ', your country' : ''
                    }: ${rowServices.join(', ')}. Opens watch options.`}
                  >
                    {flag ? (
                      <Text style={styles.countryFlag} importantForAccessibility="no">
                        {flag}
                      </Text>
                    ) : null}
                    <Text
                      style={[
                        styles.countryName,
                        {
                          color: isHome ? GOLD_ACCENT : colors.onSurface,
                          ...typography.bodyMd,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {row.country}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.providerBadges}>
                    {filteredProviderSummary.map((provider) =>
                      row.providers[provider.key] ? (
                        <TouchableOpacity
                          key={provider.key}
                          onPress={() => handleOpenProvider(row.code, provider.key)}
                          activeOpacity={0.72}
                          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                          accessibilityRole="button"
                          accessibilityLabel={`Watch on ${provider.label} in ${row.country}`}
                        >
                          {provider.logoUrl ? (
                            <Image
                              source={{ uri: provider.logoUrl }}
                              style={[styles.serviceLogo, { borderColor: provider.fallbackColor }]}
                            />
                          ) : (
                            <View
                              style={[styles.dot, { backgroundColor: provider.fallbackColor }]}
                            />
                          )}
                        </TouchableOpacity>
                      ) : null,
                    )}
                  </View>
                </View>
              );
            })}
          </View>

          {hiddenRowCount > 0 ? (
            <TouchableOpacity
              onPress={handleShowAll}
              style={[styles.showAllButton, { borderColor: colors.outlineVariant }]}
              activeOpacity={0.78}
              accessibilityRole="button"
              accessibilityLabel={`Show all ${filteredRows.length} countries`}
            >
              <Text style={[styles.showAllText, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                {`Show all ${filteredRows.length} countries`}
              </Text>
              <Ionicons name="chevron-down" size={14} color={GOLD_ACCENT} />
            </TouchableOpacity>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: 40,
  },
  confidenceRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14,
    marginTop: -6,
  },
  confidenceText: {
    flex: 1,
    fontWeight: '600',
  },
  filterScroll: {
    gap: 8,
    paddingRight: 24,
  },
  filterChip: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    flexShrink: 0,
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  filterChipActive: {
    backgroundColor: GOLD_ACCENT + '18',
    borderColor: GOLD_ACCENT,
  },
  filterChipLogo: {
    borderRadius: 5,
    height: 18,
    width: 18,
  },
  filterChipText: {
    flexShrink: 0,
    fontWeight: '700',
    includeFontPadding: false,
  },
  homeStatus: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  homeStatusBody: {
    flex: 1,
  },
  homeStatusLabel: {
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 2,
    textTransform: 'uppercase',
  },
  homeStatusDetail: {
    fontWeight: '700',
  },
  homeStatusAction: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  homeStatusChangeText: {
    fontWeight: '700',
  },
  table: {
    marginTop: 16,
    overflow: 'hidden',
  },
  tableRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 4,
    paddingVertical: 11,
  },
  tableRowHome: {
    borderLeftColor: GOLD_ACCENT,
    borderLeftWidth: 2,
    paddingLeft: 10,
  },
  countryTrigger: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    minWidth: 0,
  },
  countryFlag: {
    fontSize: 16,
  },
  countryName: {
    flex: 1,
    fontWeight: '500',
  },
  providerBadges: {
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    borderRadius: 4,
    height: 8,
    width: 8,
  },
  serviceLogo: {
    borderRadius: 6,
    borderWidth: 1.5,
    height: 24,
    width: 24,
  },
  availabilityEmpty: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 8,
  },
  availabilityEmptyBody: {
    flex: 1,
  },
  availabilityEmptyTitle: {
    fontWeight: '700',
    marginBottom: 6,
  },
  availabilityEmptyText: {
    fontWeight: '500',
    lineHeight: 20,
  },
  showAllButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  showAllText: {
    fontWeight: '800',
  },
});
