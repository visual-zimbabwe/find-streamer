import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Keyboard,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DECADE_PRESETS,
  SIZE_BUCKETS,
  SIZE_FILTER_KEYS,
  buildJumpToNames,
  validateCustomDecadeRange,
} from '../lib/collectionFilters';
import { GOLD_ACCENT, GOLD_DIM } from '../theme/programme';
import { scale } from '../utils/responsive';
import { MediaListRow } from './MediaListRow';
import {
  SHEET_GRADIENTS,
  SheetSearchInput,
  SheetSelectionSurface,
  computeEffectiveKeyboardInset,
} from './StackBottomSheet';

const SHEET_HEADER_HEIGHT = 52;

const FilterChip = memo(function FilterChip({ label, active, onPress, colors, typography, radii }) {
  return (
    <TouchableOpacity
      style={[
        styles.chip,
        {
          backgroundColor: active ? 'transparent' : colors.surfaceContainerHigh,
          borderColor: active ? 'transparent' : GOLD_DIM,
          borderRadius: radii.full,
        },
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      {active ? <SheetSelectionSurface variant="selectedPill" borderRadius={999} /> : null}
      <Text
        style={[
          {
            color: active ? SHEET_GRADIENTS.selectedPill.textColor : colors.onSurface,
            ...typography.labelSm,
            fontWeight: active ? '800' : '700',
          },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
});

export function CollectionFindSheet({
  visible,
  onClose,
  colors,
  typography,
  radii,
  searchQuery,
  onSearchQueryChange,
  sizeFilters,
  onToggleSizeFilter,
  decadeFilters,
  onToggleDecadeFilter,
  customDecadeRange,
  onCustomDecadeRangeChange,
  onResetFilters,
  filteredRows,
  onJumpTo,
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const scrollRef = useRef(null);
  const scrollContentRef = useRef(null);
  const customDecadeRef = useRef(null);
  const minInputRef = useRef(null);
  const maxInputRef = useRef(null);
  const scrollTimerRef = useRef(null);
  const baseWindowHeightRef = useRef(windowHeight);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [showCustomDecade, setShowCustomDecade] = useState(
    customDecadeRange?.min != null || customDecadeRange?.max != null,
  );

  useEffect(() => {
    if (keyboardHeight === 0 && windowHeight > 0) {
      baseWindowHeightRef.current = windowHeight;
    }
  }, [keyboardHeight, windowHeight]);

  const effectiveKeyboardInset = computeEffectiveKeyboardInset(
    baseWindowHeightRef.current,
    windowHeight,
    keyboardHeight,
  );

  const sheetMaxHeight = Math.round(windowHeight * 0.88);
  const scrollMaxHeight = sheetMaxHeight - SHEET_HEADER_HEIGHT - insets.bottom - 32;

  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0);
      return undefined;
    }

    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    });

    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, [visible]);

  const jumpToNames = useMemo(() => buildJumpToNames(filteredRows), [filteredRows]);

  const customDecadeError = useMemo(
    () => (showCustomDecade ? validateCustomDecadeRange(customDecadeRange) : null),
    [showCustomDecade, customDecadeRange],
  );

  const handleClose = useCallback(() => {
    onClose?.();
  }, [onClose]);

  const handleReset = useCallback(() => {
    setShowCustomDecade(false);
    onResetFilters?.();
  }, [onResetFilters]);

  const handleJump = useCallback(
    (rowId) => {
      onJumpTo?.(rowId);
      handleClose();
    },
    [handleClose, onJumpTo],
  );

  const scrollToCustomDecade = useCallback(() => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      if (!customDecadeRef.current || !scrollContentRef.current) return;
      customDecadeRef.current.measureLayout(
        scrollContentRef.current,
        (_x, y) => {
          scrollRef.current?.scrollTo({
            y: Math.max(0, y - 24),
            animated: true,
          });
        },
        () => {},
      );
    }, 120);
  }, []);

  const handleYearFocus = useCallback(() => {
    scrollToCustomDecade();
  }, [scrollToCustomDecade]);

  const updateCustomField = useCallback(
    (field, value) => {
      const digits = value.replace(/[^\d]/g, '');
      const parsed = digits.length ? Number.parseInt(digits, 10) : null;
      let next = {
        ...customDecadeRange,
        [field]: Number.isFinite(parsed) ? parsed : null,
      };

      if (next.min != null && next.max != null && next.min > next.max) {
        next = { min: next.max, max: next.min };
        requestAnimationFrame(() => {
          if (field === 'min') {
            maxInputRef.current?.focus();
          } else {
            minInputRef.current?.focus();
          }
        });
      }

      onCustomDecadeRangeChange?.(next);
    },
    [customDecadeRange, onCustomDecadeRangeChange],
  );

  const renderJumpItem = useCallback(
    ({ item }) => (
      <MediaListRow
        title={item.title}
        colors={colors}
        typography={typography}
        onPress={() => handleJump(item.id)}
        accessibilityRole="button"
        accessibilityLabel={`Jump to ${item.title}`}
        showDivider
        dividerColor={GOLD_DIM}
        chevronSize={16}
        chevronColor={GOLD_ACCENT}
        paddingHorizontal={0}
        paddingVertical={12}
        imageVariant="none"
      />
    ),
    [colors, typography, handleJump],
  );

  if (!visible) return null;

  return (
    <Modal visible animationType="slide" transparent onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <View style={styles.keyboardWrap}>
          <View
            style={[
              styles.sheet,
              {
                maxHeight: sheetMaxHeight,
                backgroundColor: colors.surface,
                borderTopLeftRadius: radii.xl,
                borderTopRightRadius: radii.xl,
                paddingBottom: insets.bottom + 16,
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <View>
                <Text style={[styles.sheetEyebrow, { color: GOLD_ACCENT, ...typography.labelSm }]}>
                  Find
                </Text>
                <Text
                  style={[{ color: colors.onSurface, ...typography.titleMd, fontWeight: '800' }]}
                >
                  Collection
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleClose}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Close find collection"
              >
                <Text style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '800' }]}>
                  Done
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={scrollRef}
              style={[styles.sheetScroll, { maxHeight: scrollMaxHeight }]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.sheetBody,
                effectiveKeyboardInset > 0
                  ? { paddingBottom: effectiveKeyboardInset + 20 }
                  : null,
              ]}
            >
              <View ref={scrollContentRef} collapsable={false}>
                <SheetSearchInput
                  value={searchQuery}
                  onChangeText={onSearchQueryChange}
                  placeholder="Search franchises…"
                  accessibilityLabel="Search franchise collections"
                  clearAccessibilityLabel="Clear franchise search"
                />

                <View style={styles.filterSection}>
                  <View style={styles.filterHeaderRow}>
                    <Text
                      style={[
                        styles.filterEyebrow,
                        { color: colors.onSurface, ...typography.labelSm },
                      ]}
                    >
                      Size
                    </Text>
                    <TouchableOpacity
                      onPress={handleReset}
                      accessibilityRole="button"
                      accessibilityLabel="Reset filters"
                    >
                      <Text
                        style={[{ color: GOLD_ACCENT, ...typography.labelSm, fontWeight: '700' }]}
                      >
                        Reset
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.chipRow}>
                    {SIZE_FILTER_KEYS.map((sizeKey) => (
                      <FilterChip
                        key={sizeKey}
                        label={SIZE_BUCKETS[sizeKey].label}
                        active={sizeFilters.includes(sizeKey)}
                        onPress={() => onToggleSizeFilter(sizeKey)}
                        colors={colors}
                        typography={typography}
                        radii={radii}
                      />
                    ))}
                  </View>
                </View>

                <View style={styles.filterSection}>
                  <Text
                    style={[
                      styles.filterEyebrow,
                      { color: colors.onSurface, ...typography.labelSm },
                    ]}
                  >
                    Decade
                  </Text>
                  <View style={styles.chipRow}>
                    {DECADE_PRESETS.map((preset) => (
                      <FilterChip
                        key={preset.key}
                        label={preset.key}
                        active={decadeFilters.includes(preset.key)}
                        onPress={() => onToggleDecadeFilter(preset.key)}
                        colors={colors}
                        typography={typography}
                        radii={radii}
                      />
                    ))}
                    <FilterChip
                      label="Custom…"
                      active={showCustomDecade}
                      onPress={() => setShowCustomDecade((prev) => !prev)}
                      colors={colors}
                      typography={typography}
                      radii={radii}
                    />
                  </View>
                  {showCustomDecade && (
                    <View ref={customDecadeRef} collapsable={false}>
                      <View style={styles.customRangeRow}>
                        <TextInput
                          ref={minInputRef}
                          style={[
                            styles.yearInput,
                            {
                              borderRadius: radii.md,
                            },
                          ]}
                          placeholder="From"
                          placeholderTextColor="#9E988E"
                          selectionColor={GOLD_ACCENT}
                          cursorColor={GOLD_ACCENT}
                          underlineColorAndroid="transparent"
                          textAlignVertical="center"
                          keyboardType="number-pad"
                          maxLength={4}
                          value={
                            customDecadeRange?.min != null ? String(customDecadeRange.min) : ''
                          }
                          onFocus={handleYearFocus}
                          onChangeText={(value) => updateCustomField('min', value)}
                          accessibilityLabel="Custom decade from year"
                        />
                        <Text style={{ color: colors.onSurfaceVariant, ...typography.bodyMd }}>
                          –
                        </Text>
                        <TextInput
                          ref={maxInputRef}
                          style={[
                            styles.yearInput,
                            {
                              borderRadius: radii.md,
                            },
                          ]}
                          placeholder="To"
                          placeholderTextColor="#9E988E"
                          selectionColor={GOLD_ACCENT}
                          cursorColor={GOLD_ACCENT}
                          underlineColorAndroid="transparent"
                          textAlignVertical="center"
                          keyboardType="number-pad"
                          maxLength={4}
                          value={
                            customDecadeRange?.max != null ? String(customDecadeRange.max) : ''
                          }
                          onFocus={handleYearFocus}
                          onChangeText={(value) => updateCustomField('max', value)}
                          accessibilityLabel="Custom decade to year"
                        />
                      </View>
                      {customDecadeError && (
                        <View
                          style={[
                            styles.validationBanner,
                            { backgroundColor: colors.error + '18', borderRadius: radii.md },
                          ]}
                        >
                          <Ionicons name="warning-outline" size={16} color={colors.error} />
                          <Text style={[{ color: colors.error, ...typography.bodyMd, flex: 1 }]}>
                            {customDecadeError}
                          </Text>
                        </View>
                      )}
                    </View>
                  )}
                </View>

                <View style={styles.filterSection}>
                  <Text
                    style={[
                      styles.filterEyebrow,
                      { color: colors.onSurface, ...typography.labelSm },
                    ]}
                  >
                    Jump to
                  </Text>
                  <FlatList
                    data={jumpToNames}
                    keyExtractor={(item) => String(item.id)}
                    renderItem={renderJumpItem}
                    scrollEnabled={false}
                    keyboardShouldPersistTaps="handled"
                    initialNumToRender={12}
                    maxToRenderPerBatch={16}
                    windowSize={5}
                    ListEmptyComponent={
                      <Text
                        style={[
                          {
                            color: colors.onSurfaceVariant,
                            ...typography.bodyMd,
                            textAlign: 'center',
                            marginTop: 12,
                          },
                        ]}
                      >
                        No collections match your filters.
                      </Text>
                    }
                  />
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  keyboardWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    paddingTop: 16,
    paddingHorizontal: scale(22),
  },
  sheetScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    minHeight: SHEET_HEADER_HEIGHT,
  },
  sheetEyebrow: {
    fontWeight: '800',
    letterSpacing: 1.2,
    paddingEnd: 2,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  sheetBody: {
    paddingBottom: 8,
    gap: 16,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchIcon: {
    marginRight: 8,
  },
  filterSection: {
    gap: 10,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  filterEyebrow: {
    fontWeight: '800',
    letterSpacing: 0.8,
    paddingEnd: 2,
    textTransform: 'uppercase',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  customRangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  yearInput: {
    flex: 1,
    minHeight: 46,
    backgroundColor: '#14110C',
    borderWidth: 1,
    borderColor: 'rgba(212, 168, 83, 0.28)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 16,
    lineHeight: 22,
    color: '#FEFBF6',
    fontWeight: '600',
    includeFontPadding: false,
  },
  validationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    marginTop: 8,
  },
});
