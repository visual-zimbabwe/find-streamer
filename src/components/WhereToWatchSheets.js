// Sheet contents for the watchlist Where-to-Watch filter: country picker,
// service picker, and collection scope picker. Each component owns its local
// UI state and reports the final choice through a callback, so the sheets stay
// correct even though StackBottomSheet snapshots its content when shown.

import React, { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { GOLD_ACCENT } from '../theme/programme';
import { ProgrammeBadge } from './ProgrammeBadge';
import { fetchWatchProviderRegions } from '../lib/tmdb';
import {
  FALLBACK_WATCH_REGIONS,
  WHERE_TO_WATCH_SERVICES,
  getActiveServiceKeys,
  isAllServicesSelected,
  loadWhereToWatchPrefs,
  subscribeWhereToWatchPrefs,
} from '../lib/whereToWatch';
import { resolveLanguageLabel } from '../lib/languages';
import {
  SHEET_GRADIENTS,
  SheetSearchInput,
  SheetSelectionSurface,
} from './StackBottomSheet';

let cachedWhereRegions = null;

const OptionRow = memo(function OptionRow({
  label,
  sublabel,
  selected,
  onPress,
  leading,
  accessibilityLabel,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;

  return (
    <TouchableOpacity
      style={styles.optionRow}
      activeOpacity={0.72}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ selected }}
    >
      {selected ? <SheetSelectionSurface variant="selectedRow" borderRadius={14} /> : null}
      {leading}
      <View style={styles.optionCopy}>
        <Text
          style={[
            styles.optionLabel,
            {
              color: selected ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
              ...typography.bodyLg,
              fontWeight: selected ? '700' : '500',
            },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {!!sublabel && (
          <Text
            style={[
              styles.optionSublabel,
              {
                color: selected ? 'rgba(248, 222, 149, 0.82)' : colors.onSurfaceVariant,
                ...typography.labelSm,
              },
            ]}
            numberOfLines={1}
          >
            {sublabel}
          </Text>
        )}
      </View>
      {selected ? (
        <Ionicons name="checkmark" size={20} color={SHEET_GRADIENTS.selectedRow.iconColor} />
      ) : null}
    </TouchableOpacity>
  );
});

export function WhereToWatchCountrySheet({ selectedCode, onSelect, allowAll = false }) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const [regions, setRegions] = useState(() => cachedWhereRegions);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    if (cachedWhereRegions) return undefined;
    let alive = true;
    fetchWatchProviderRegions()
      .then((fetched) => {
        if (fetched.length) {
          cachedWhereRegions = fetched;
          if (alive) setRegions(fetched);
        }
      })
      .catch(() => {
        // Fallback list is already on screen; nothing to do.
      });
    return () => {
      alive = false;
    };
  }, []);

  const visibleRegions = useMemo(() => {
    const base = regions || FALLBACK_WATCH_REGIONS;
    const trimmed = deferredQuery.trim().toLowerCase();
    if (!trimmed) return base;
    return base.filter(
      (region) =>
        region.label.toLowerCase().includes(trimmed) || region.code.toLowerCase() === trimmed,
    );
  }, [regions, deferredQuery]);

  return (
    <View style={styles.sheetContent}>
      <SheetSearchInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search countries"
        accessibilityLabel="Search countries"
        clearAccessibilityLabel="Clear country search"
        style={styles.searchWrap}
      />

      {allowAll && !query.trim() ? (
        <OptionRow
          label="All Countries"
          sublabel="Show everything in your library"
          selected={!selectedCode}
          onPress={() => onSelect({ code: null, label: 'All countries' })}
          accessibilityLabel="Show titles from all countries"
        />
      ) : null}

      {visibleRegions.map((region) => (
        <OptionRow
          key={region.code}
          label={region.label}
          selected={region.code === selectedCode}
          onPress={() => onSelect(region)}
          accessibilityLabel={`Filter availability for ${region.label}`}
        />
      ))}

      {visibleRegions.length === 0 && (
        <Text style={[styles.emptyText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
          No countries match that search.
        </Text>
      )}
    </View>
  );
}

export function WhereToWatchServiceSheet({
  selectedKey,
  onSelect,
  subscribedServices: controlledSubscribedServices,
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
    loadWhereToWatchPrefs().then((prefs) => {
      if (alive) setLocalSubscribedServices(prefs?.subscribedServices ?? null);
    });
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
    return WHERE_TO_WATCH_SERVICES.filter((service) => activeSet.has(service.key));
  }, [subscribedServices]);

  const isFilteredBySubs = !isAllServicesSelected(subscribedServices);

  return (
    <View style={styles.sheetContent}>
      <OptionRow
        label="Any Service"
        sublabel={
          isFilteredBySubs
            ? 'Match titles on any of your selected streaming services'
            : 'Match titles on any tracked streaming service'
        }
        selected={!selectedKey}
        onPress={() => onSelect(null)}
        accessibilityLabel="Match any streaming service"
      />
      {visibleServices.map((service) => (
        <OptionRow
          key={service.key}
          label={service.label}
          selected={service.key === selectedKey}
          onPress={() => onSelect(service.key)}
          accessibilityLabel={`Only show titles on ${service.label}`}
        />
      ))}
      <Text style={[styles.footnote, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
        {isFilteredBySubs
          ? 'Showing your selected streaming services · Manage in Settings.'
          : 'Availability data by TMDB · JustWatch. Rent and buy options are not included.'}
      </Text>
    </View>
  );
}

export function WhereToWatchLanguageSheet({
  languages = [],
  selectedCode = null,
  onSelect,
  totalCount = 0,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const normalizedLanguages = useMemo(() => {
    return (languages || []).map((lang) => {
      const resolvedLabel =
        lang.isOther || lang.code === 'other'
          ? 'Other'
          : resolveLanguageLabel(lang.code) || lang.label;
      return {
        ...lang,
        label: resolvedLabel,
      };
    });
  }, [languages]);

  const visibleLanguages = useMemo(() => {
    const trimmed = deferredQuery.trim().toLowerCase();
    if (!trimmed) return normalizedLanguages;
    return normalizedLanguages.filter(
      (lang) =>
        lang.label.toLowerCase().includes(trimmed) ||
        lang.code.toLowerCase().includes(trimmed),
    );
  }, [normalizedLanguages, deferredQuery]);

  return (
    <View style={styles.sheetContent}>
      {languages.length > 5 && (
        <SheetSearchInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search languages"
          accessibilityLabel="Search languages"
          clearAccessibilityLabel="Clear language search"
          style={styles.searchWrap}
        />
      )}

      {!query.trim() && (
        <OptionRow
          label="All Languages"
          sublabel={
            totalCount > 0
              ? `Show all ${totalCount} saved ${totalCount === 1 ? 'title' : 'titles'}`
              : 'Show everything in your library'
          }
          selected={!selectedCode}
          onPress={() => onSelect(null)}
          accessibilityLabel="Show titles in all languages"
        />
      )}

      {visibleLanguages.map((lang) => {
        const isSelected = selectedCode === lang.code;
        const sublabel = lang.isOther
          ? `${lang.count} ${lang.count === 1 ? 'title' : 'titles'} with no language`
          : `${lang.count} ${lang.count === 1 ? 'title' : 'titles'} in library`;

        return (
          <OptionRow
            key={lang.code}
            label={lang.label}
            sublabel={sublabel}
            selected={isSelected}
            onPress={() => onSelect(lang)}
            accessibilityLabel={`Filter to ${lang.label} titles (${lang.count})`}
          />
        );
      })}

      {visibleLanguages.length === 0 && languages.length > 0 && (
        <Text style={[styles.emptyText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
          No languages match that search.
        </Text>
      )}

      {languages.length === 0 && (
        <Text style={[styles.emptyText, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
          No saved titles in your library yet.
        </Text>
      )}
    </View>
  );
}

export function WhereToWatchCollectionsSheet({ collections, selectedIds, onApply }) {
  const { theme } = useTheme();
  const { colors, typography, radii } = theme;
  const allIds = useMemo(() => collections.map((collection) => collection.id), [collections]);
  const [selected, setSelected] = useState(
    () => new Set(selectedIds?.length ? selectedIds : allIds),
  );

  const allSelected = selected.size === allIds.length;

  const toggle = (collectionId) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(collectionId)) {
        next.delete(collectionId);
      } else {
        next.add(collectionId);
      }
      return next;
    });
  };

  return (
    <View style={styles.sheetContent}>
      <OptionRow
        label="All Collections"
        sublabel="Search across your entire library"
        selected={allSelected}
        onPress={() => setSelected(new Set(allIds))}
        accessibilityLabel="Search across all collections"
        leading={
          <ProgrammeBadge
            icon="albums-outline"
            iconSize={16}
            iconColor={GOLD_ACCENT}
            variant="subtle"
            size="lg"
            shape="circle"
            style={styles.leadingBadge}
          />
        }
      />
      {collections.map((collection) => (
        <OptionRow
          key={collection.id}
          label={collection.name}
          selected={selected.has(collection.id)}
          onPress={() => toggle(collection.id)}
          accessibilityLabel={`${selected.has(collection.id) ? 'Exclude' : 'Include'} ${collection.name}`}
          leading={
            <ProgrammeBadge
              icon={collection.icon || 'albums-outline'}
              iconSize={16}
              iconColor={GOLD_ACCENT}
              variant="subtle"
              size="lg"
              shape="circle"
              style={styles.leadingBadge}
            />
          }
        />
      ))}

      <TouchableOpacity
        style={[
          styles.applyButton,
          {
            backgroundColor: selected.size ? 'transparent' : colors.surfaceContainerHigh,
            borderRadius: radii.full,
          },
        ]}
        disabled={!selected.size}
        onPress={() => onApply(allSelected ? null : Array.from(selected))}
        accessibilityRole="button"
        accessibilityLabel="Apply collection selection"
        accessibilityState={{ disabled: !selected.size }}
      >
        {selected.size ? <SheetSelectionSurface variant="selectedPill" borderRadius={999} /> : null}
        <Text
          style={[
            styles.applyButtonText,
            {
              color: selected.size ? SHEET_GRADIENTS.selectedPill.textColor : colors.onSurfaceVariant,
              ...typography.labelSm,
            },
          ]}
        >
          {selected.size ? `Search ${allSelected ? 'All' : selected.size} Collection${allSelected || selected.size !== 1 ? 's' : ''}` : 'Pick at least one'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetContent: {
    gap: 4,
    paddingBottom: 8,
  },
  searchWrap: {
    marginBottom: 8,
  },
  optionRow: {
    alignItems: 'center',
    borderRadius: 14,
    flexDirection: 'row',
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: 'hidden',
  },
  optionCopy: {
    flex: 1,
    minWidth: 0,
  },
  optionLabel: {
    fontWeight: '600',
  },
  optionSublabel: {
    fontWeight: '500',
    letterSpacing: 0.3,
    marginTop: 2,
    opacity: 0.8,
  },
  leadingBadge: {
    alignItems: 'center',
    backgroundColor: 'rgba(212, 175, 55, 0.12)',
    borderRadius: 18,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  leadingBadgeText: {
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  serviceDot: {
    borderRadius: 6,
    height: 12,
    width: 12,
  },
  emptyText: {
    paddingVertical: 16,
    textAlign: 'center',
  },
  footnote: {
    marginTop: 10,
    textAlign: 'center',
    opacity: 0.7,
  },
  applyButton: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    minHeight: 50,
    overflow: 'hidden',
  },
  applyButtonText: {
    fontWeight: '900',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
});
