import React, { memo, useState, useEffect, useMemo, useCallback, useDeferredValue } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  FlatList,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { fetchWatchProviderRegions } from '../lib/tmdb';
import {
  FALLBACK_WATCH_REGIONS,
  getActiveServiceKeys,
  isAllServicesSelected,
  loadWhereToWatchPrefs,
  subscribeWhereToWatchPrefs,
} from '../lib/whereToWatch';
import { codesForCountryPreset } from '../lib/countryPresets';
import {
  SERVICE_DEFAULT_REGION,
} from '../lib/providerAvailability';
import {
  SHEET_GRADIENTS,
  SheetSearchInput,
  SheetSelectionSurface,
} from './StackBottomSheet';

const GOLD_ACCENT = '#D4A853';
const COUNTRY_ROW_HEIGHT = 50;
let cachedDiscoverRegions = null;

/**
 * Convert an ISO 3166-1 alpha-2 country code (e.g. 'US', 'CA') to its flag emoji.
 */
export function countryCodeToFlag(code) {
  if (typeof code !== 'string') return '';
  const trimmed = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(trimmed)) return '';
  return String.fromCodePoint(
    0x1f1e6 + (trimmed.charCodeAt(0) - 65),
    0x1f1e6 + (trimmed.charCodeAt(1) - 65),
  );
}

/**
 * Resolve what happens when a user taps a streaming service row in Step 1.
 * - Clearing (serviceKey == null) applies immediately.
 * - Region-locked services (CBC Gem CA, BBC iPlayer GB, etc.) apply immediately.
 * - Multi-region services apply in 1 tap when `activeCountry` is already known,
 *   otherwise they advance to Step 2 country selection.
 */
export function resolveStreamingServiceTap({ serviceKey, activeCountry }) {
  if (!serviceKey) {
    return {
      action: 'apply',
      selection: { serviceKey: null, regionCode: null, regionLabel: null },
    };
  }
  const lockedRegion = SERVICE_DEFAULT_REGION[serviceKey];
  if (lockedRegion) {
    return {
      action: 'apply',
      selection: {
        serviceKey,
        regionCode: lockedRegion.code,
        regionLabel: lockedRegion.label,
      },
    };
  }
  if (activeCountry?.code) {
    return {
      action: 'apply',
      selection: {
        serviceKey,
        regionCode: activeCountry.code,
        regionLabel: activeCountry.label || activeCountry.code,
      },
    };
  }
  return { action: 'pick_country', serviceKey };
}

const CONTINENT_OPTIONS = [
  { id: 'all', label: 'All Continents' },
  { id: 'africa', label: 'Africa' },
  { id: 'asia', label: 'Asia' },
  { id: 'europe', label: 'Europe' },
  { id: 'north_america', label: 'North America' },
  { id: 'south_america', label: 'South America' },
  { id: 'oceania', label: 'Australia / Oceania' },
];

const DISCOVER_SERVICES = [
  { key: 'netflix', label: 'Netflix' },
  { key: 'amazon_prime_video', label: 'Prime Video' },
  { key: 'disney_plus', label: 'Disney+' },
  { key: 'apple_tv_plus', label: 'Apple TV+' },
  { key: 'max', label: 'Max' },
  { key: 'hulu', label: 'Hulu' },
  { key: 'paramount_plus', label: 'Paramount+' },
  { key: 'peacock', label: 'Peacock' },
  { key: 'crunchyroll', label: 'Crunchyroll' },
  { key: 'mubi', label: 'MUBI' },
  { key: 'cbc_gem', label: 'CBC Gem', lockedCode: 'CA', lockedLabel: 'Canada' },
  { key: 'bbc_iplayer', label: 'BBC iPlayer', lockedCode: 'GB', lockedLabel: 'United Kingdom' },
  { key: 'channel_4', label: 'Channel 4', lockedCode: 'GB', lockedLabel: 'United Kingdom' },
  { key: 'itvx', label: 'ITVX', lockedCode: 'GB', lockedLabel: 'United Kingdom' },
  { key: 'sbs_on_demand', label: 'SBS On Demand', lockedCode: 'AU', lockedLabel: 'Australia' },
  { key: 'abc_iview', label: 'ABC iview', lockedCode: 'AU', lockedLabel: 'Australia' },
  { key: 'kanopy', label: 'Kanopy' },
];

const CountryRow = memo(function CountryRow({
  region,
  isSelected,
  onSelect,
  textColor,
  typography,
}) {
  const handlePress = useCallback(() => onSelect(region), [onSelect, region]);
  return (
    <TouchableOpacity
      onPress={handlePress}
      style={styles.countryRow}
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`Select ${region.label}`}
    >
      {isSelected ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
      <Text
        style={[
          styles.countryLabel,
          {
            color: isSelected ? SHEET_GRADIENTS.selectedRow.textColor : textColor,
            fontWeight: isSelected ? '700' : '500',
            ...typography.bodyMd,
          },
        ]}
        numberOfLines={1}
      >
        {region.label}
      </Text>
      {isSelected ? (
        <Ionicons name="checkmark" size={18} color={SHEET_GRADIENTS.selectedRow.iconColor} />
      ) : null}
    </TouchableOpacity>
  );
});

const ServiceRow = memo(function ServiceRow({
  label,
  subtext,
  isSelected,
  onPress,
  colors,
  typography,
  accessibilityLabel,
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.serviceRow}
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={accessibilityLabel}
    >
      {isSelected ? <SheetSelectionSurface variant="selectedRow" borderRadius={12} /> : null}
      <View style={styles.serviceCopy}>
        <Text
          style={[
            styles.serviceLabel,
            {
              color: isSelected ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
              fontWeight: isSelected ? '700' : '500',
              ...typography.bodyLg,
            },
          ]}
        >
          {label}
        </Text>
        {subtext ? (
          <Text
            style={[
              styles.serviceSublabel,
              {
                color: isSelected ? 'rgba(248, 222, 149, 0.82)' : colors.onSurfaceVariant,
                ...typography.labelSm,
              },
            ]}
          >
            {subtext}
          </Text>
        ) : null}
      </View>
      {isSelected ? (
        <Ionicons name="checkmark" size={20} color={SHEET_GRADIENTS.selectedRow.iconColor} />
      ) : null}
    </TouchableOpacity>
  );
});

export function DiscoverStreamingSheet({
  selectedServiceKey = null,
  selectedRegionCode = null,
  selectedRegionLabel = null,
  defaultCountry = null,
  subscribedServices: controlledSubscribedServices,
  onSelect,
  onChangeDefaultCountry,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const [localSubscribedServices, setLocalSubscribedServices] = useState(null);
  const subscribedServices =
    controlledSubscribedServices !== undefined
      ? controlledSubscribedServices
      : localSubscribedServices;

  useEffect(() => {
    if (controlledSubscribedServices !== undefined) return undefined;
    let alive = true;
    loadWhereToWatchPrefs()
      .then((prefs) => {
        if (alive) setLocalSubscribedServices(prefs?.subscribedServices ?? null);
      })
      .catch(() => {});
    const unsubscribe = subscribeWhereToWatchPrefs((prefs) => {
      if (alive) setLocalSubscribedServices(prefs?.subscribedServices ?? null);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [controlledSubscribedServices]);

  const visibleServices = useMemo(() => {
    const activeSet = new Set(getActiveServiceKeys(subscribedServices));
    return DISCOVER_SERVICES.filter((service) => activeSet.has(service.key));
  }, [subscribedServices]);

  const isFilteredBySubs = !isAllServicesSelected(subscribedServices);

  // Step 1 = Service selection, Step 2 = Country selection
  const [step, setStep] = useState(1);
  const [pendingService, setPendingService] = useState(selectedServiceKey);
  const [countryPickerMode, setCountryPickerMode] = useState('select_for_service');
  const [activeCountry, setActiveCountry] = useState(() => {
    const isCurrentLocked = selectedServiceKey && Boolean(SERVICE_DEFAULT_REGION[selectedServiceKey]);
    if (!isCurrentLocked && selectedRegionCode) {
      return { code: selectedRegionCode, label: selectedRegionLabel || selectedRegionCode };
    }
    if (defaultCountry?.code) {
      return { code: defaultCountry.code, label: defaultCountry.label || defaultCountry.code };
    }
    if (selectedRegionCode) {
      return { code: selectedRegionCode, label: selectedRegionLabel || selectedRegionCode };
    }
    return null;
  });

  // Region picker states
  const [regions, setRegions] = useState(() => cachedDiscoverRegions);
  const [selectedContinent, setSelectedContinent] = useState('all');
  const [countryQuery, setCountryQuery] = useState('');
  const deferredCountryQuery = useDeferredValue(countryQuery);

  useEffect(() => {
    if (cachedDiscoverRegions) return undefined;
    let alive = true;
    fetchWatchProviderRegions()
      .then((fetched) => {
        if (fetched && fetched.length) {
          cachedDiscoverRegions = fetched;
          if (alive) setRegions(fetched);
        }
      })
      .catch(() => {
        // Fallback list handles failures
      });
    return () => {
      alive = false;
    };
  }, []);

  const allRegions = useMemo(() => {
    return regions || FALLBACK_WATCH_REGIONS;
  }, [regions]);

  const visibleRegions = useMemo(() => {
    let list = allRegions;

    // Filter by continent drill-down if active
    if (selectedContinent !== 'all') {
      const allowedCodes = new Set(codesForCountryPreset(selectedContinent));
      list = list.filter((r) => allowedCodes.has(r.code));
    }

    // Filter by country name search query
    const q = deferredCountryQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) => r.label.toLowerCase().includes(q) || r.code.toLowerCase() === q,
      );
    }

    return list;
  }, [allRegions, selectedContinent, deferredCountryQuery]);

  const handleSelectService = useCallback(
    (service) => {
      const resolution = resolveStreamingServiceTap({
        serviceKey: service?.key || null,
        activeCountry,
      });
      if (resolution.action === 'apply') {
        onSelect(resolution.selection);
        return;
      }

      // Multi-region service with no saved country -> advance to country selection
      setPendingService(resolution.serviceKey);
      setCountryPickerMode('select_for_service');
      setStep(2);
    },
    [activeCountry, onSelect],
  );

  const handleOpenCountryPicker = useCallback(() => {
    setCountryPickerMode('change_default');
    setStep(2);
  }, []);

  const handleSelectCountry = useCallback(
    (region) => {
      const nextCountry = { code: region.code, label: region.label };
      setActiveCountry(nextCountry);

      if (countryPickerMode === 'change_default') {
        onChangeDefaultCountry?.(nextCountry);
        setStep(1);
        return;
      }

      onSelect({
        serviceKey: pendingService,
        regionCode: region.code,
        regionLabel: region.label,
      });
    },
    [countryPickerMode, onChangeDefaultCountry, pendingService, onSelect],
  );

  const highlightedRegionCode = activeCountry?.code || selectedRegionCode;

  const renderCountryRow = useCallback(
    ({ item: region }) => (
      <CountryRow
        region={region}
        isSelected={region.code === highlightedRegionCode}
        onSelect={handleSelectCountry}
        textColor={colors.onSurface}
        typography={typography}
      />
    ),
    [highlightedRegionCode, handleSelectCountry, colors.onSurface, typography],
  );

  const countryKeyExtractor = useCallback((item) => item.code, []);
  const getCountryItemLayout = useCallback(
    (_data, index) => ({
      length: COUNTRY_ROW_HEIGHT,
      offset: COUNTRY_ROW_HEIGHT * index,
      index,
    }),
    [],
  );

  if (step === 2) {
    const serviceObj = DISCOVER_SERVICES.find((s) => s.key === pendingService);
    const serviceTitle = serviceObj ? serviceObj.label : 'Streaming';
    const step2Title =
      countryPickerMode === 'change_default'
        ? 'Select Streaming Country'
        : `Select Country for ${serviceTitle}`;

    return (
      <View style={styles.sheetContent}>
        <View style={styles.stepHeaderRow}>
          <TouchableOpacity
            onPress={() => setStep(1)}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Back to service selection"
          >
            <Text style={[styles.backButtonText, { color: GOLD_ACCENT, ...typography.labelMd }]}>
              Back
            </Text>
          </TouchableOpacity>
          <Text
            style={[styles.stepTitle, { color: colors.onSurface, ...typography.titleSmall }]}
            numberOfLines={1}
          >
            {step2Title}
          </Text>
        </View>

        {/* Continents Drill-down Bar */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.continentsBar}
        >
          {CONTINENT_OPTIONS.map((continent) => {
            const isSelected = selectedContinent === continent.id;
            return (
              <TouchableOpacity
                key={continent.id}
                onPress={() => setSelectedContinent(continent.id)}
                style={[
                  styles.continentTab,
                  isSelected && styles.continentTabActive,
                ]}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`Filter by continent: ${continent.label}`}
              >
                {isSelected ? <SheetSelectionSurface variant="selectedPill" borderRadius={999} /> : null}
                <Text
                  style={[
                    styles.continentTabText,
                    {
                      color: isSelected
                        ? SHEET_GRADIENTS.selectedPill.textColor
                        : colors.onSurfaceVariant,
                      fontWeight: isSelected ? '800' : '600',
                      ...typography.labelSm,
                    },
                  ]}
                >
                  {continent.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Search Countries */}
        <SheetSearchInput
          value={countryQuery}
          onChangeText={setCountryQuery}
          placeholder="Search full country name"
          accessibilityLabel="Search full country name"
          clearAccessibilityLabel="Clear country search"
          style={styles.searchWrap}
        />

        {/* Countries List (virtualized for smooth scroll & fast search filtering) */}
        <FlatList
          data={visibleRegions}
          keyExtractor={countryKeyExtractor}
          renderItem={renderCountryRow}
          getItemLayout={getCountryItemLayout}
          style={styles.countryList}
          nestedScrollEnabled
          removeClippedSubviews
          keyboardShouldPersistTaps="handled"
          initialNumToRender={14}
          maxToRenderPerBatch={14}
          windowSize={5}
          ListEmptyComponent={
            <Text style={[styles.emptyText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
              No countries found.
            </Text>
          }
        />
      </View>
    );
  }

  // Step 1: Services List
  const countryChipLabel = activeCountry?.code
    ? `${countryCodeToFlag(activeCountry.code)} ${activeCountry.code.toUpperCase()} ▾`.trim()
    : 'Select country ▾';

  return (
    <View style={styles.sheetContent}>
      <View style={styles.regionHeaderRow}>
        <Text
          style={[
            styles.regionHeaderLabel,
            { color: colors.onSurfaceVariant, ...typography.labelSm },
          ]}
        >
          REGION
        </Text>
        <TouchableOpacity
          onPress={handleOpenCountryPicker}
          style={[
            styles.countryChip,
            {
              backgroundColor: colors.surfaceContainerHigh,
              borderColor: 'rgba(212, 168, 83, 0.35)',
            },
          ]}
          activeOpacity={0.75}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={
            activeCountry
              ? `Streaming country ${activeCountry.label}. Tap to switch country`
              : 'Select streaming country'
          }
        >
          <Text
            style={[
              styles.countryChipText,
              { color: colors.onSurface, ...typography.labelSm },
            ]}
          >
            {countryChipLabel}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Clear / All Services */}
      <ServiceRow
        label="All Services"
        subtext={
          isFilteredBySubs
            ? 'Browse full catalog without streaming provider filter'
            : 'Browse full catalog without streaming provider filter'
        }
        isSelected={!selectedServiceKey}
        onPress={() => handleSelectService(null)}
        colors={colors}
        typography={typography}
        accessibilityLabel="Show all streaming services"
      />

      {/* Active streaming services (all 17 by default, or user's subscribed subset). */}
      {visibleServices.map((service) => {
        const isSelected = service.key === selectedServiceKey;
        const subtext = service.lockedLabel ? `Available in ${service.lockedLabel} only` : null;

        return (
          <ServiceRow
            key={service.key}
            label={service.label}
            subtext={subtext}
            isSelected={isSelected}
            onPress={() => handleSelectService(service)}
            colors={colors}
            typography={typography}
            accessibilityLabel={`${service.label}${subtext ? `, ${subtext}` : ''}`}
          />
        );
      })}

      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        {isFilteredBySubs
          ? 'Showing your selected streaming services · Manage in Settings.\nOnly includes titles streaming on subscription or free tiers. Rent and buy options are excluded.'
          : 'Only includes titles streaming on subscription or free tiers. Rent and buy options are excluded.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  regionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: 10,
  },
  regionHeaderLabel: {
    fontWeight: '700',
    letterSpacing: 1,
  },
  countryChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countryChipText: {
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  stepHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  backButton: {
    paddingVertical: 6,
    paddingRight: 14,
  },
  backButtonText: {
    letterSpacing: 0.3,
  },
  stepTitle: {
    flex: 1,
    letterSpacing: 0.2,
  },
  continentsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    marginBottom: 10,
    gap: 8,
  },
  continentTab: {
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: 999,
    overflow: 'hidden',
  },
  continentTabActive: {},
  continentTabText: {
    letterSpacing: 0.2,
  },
  searchWrap: {
    marginBottom: 12,
  },
  countryList: {
    maxHeight: 360,
  },
  countryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: COUNTRY_ROW_HEIGHT,
    paddingHorizontal: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  countryLabel: {
    flex: 1,
    letterSpacing: 0.2,
    marginRight: 8,
  },
  serviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 2,
  },
  serviceCopy: {
    flex: 1,
    marginRight: 12,
  },
  serviceLabel: {
    letterSpacing: 0.2,
  },
  serviceSublabel: {
    marginTop: 2,
    letterSpacing: 0.1,
  },
  footnote: {
    marginTop: 18,
    textAlign: 'center',
    lineHeight: 18,
  },
  emptyText: {
    textAlign: 'center',
    paddingVertical: 24,
  },
});
