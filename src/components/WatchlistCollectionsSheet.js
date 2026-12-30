import React, { memo, useDeferredValue, useMemo, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeProvider';
import { ProgrammeBadge } from './ProgrammeBadge';
import {
  WATCHLIST_STATUSES,
  isInUserLibrary,
  itemInCollection,
} from '../lib/watchlistModel';
import {
  SHEET_GRADIENTS,
  SheetSearchInput,
  SheetSelectionSurface,
} from './StackBottomSheet';

// Show the filter field only once the list is long enough to warrant hunting.
const SEARCH_THRESHOLD = 6;

function resolveCollectionCount(collection, collectionCounts, watchlist) {
  if (!collection) return null;
  if (collectionCounts instanceof Map && collectionCounts.has(collection.id)) {
    const val = collectionCounts.get(collection.id);
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  } else if (
    collectionCounts &&
    typeof collectionCounts === 'object' &&
    typeof collectionCounts[collection.id] === 'number' &&
    Number.isFinite(collectionCounts[collection.id])
  ) {
    return collectionCounts[collection.id];
  }
  if (typeof collection.count === 'number' && Number.isFinite(collection.count)) {
    return collection.count;
  }
  if (typeof collection.itemCount === 'number' && Number.isFinite(collection.itemCount)) {
    return collection.itemCount;
  }
  if (Array.isArray(watchlist)) {
    let count = 0;
    for (const row of watchlist) {
      if (isInUserLibrary(row) && itemInCollection(row, collection.id)) {
        count += 1;
      }
    }
    return count;
  }
  return null;
}

const CollectionRow = memo(function CollectionRow({
  collection,
  itemCount,
  isSelected,
  locked,
  onToggle,
  onEdit,
  colors,
  typography,
}) {
  const isEditableCustom =
    collection.source === 'custom' && !collection.immutable && Boolean(onEdit);
  const titleLabel = itemCount != null ? `${collection.name} · ${itemCount}` : collection.name;

  return (
    <TouchableOpacity
      style={styles.categoryOption}
      activeOpacity={locked ? 1 : 0.72}
      onPress={() => {
        if (!locked) onToggle(collection.id);
      }}
      onLongPress={() => {
        if (!collection.immutable && onEdit) {
          Haptics.selectionAsync();
          onEdit(collection);
        }
      }}
      delayLongPress={380}
      accessibilityRole="checkbox"
      accessibilityLabel={`${isSelected ? 'Remove from' : 'Add to'} ${collection.name}${itemCount != null ? `, ${itemCount} titles` : ''}${isEditableCustom ? ', long-press to edit' : ''}`}
      accessibilityState={{ checked: isSelected, disabled: locked }}
    >
      {isSelected ? <SheetSelectionSurface variant="selectedRow" borderRadius={14} /> : null}
      <View style={styles.categoryCopy}>
        <View style={styles.categoryLabelRow}>
          <Text
            style={[
              styles.categoryOptionTitle,
              {
                color: isSelected ? SHEET_GRADIENTS.selectedRow.textColor : colors.onSurface,
                ...typography.bodyLg,
                fontWeight: isSelected ? '700' : '500',
              },
            ]}
          >
            {titleLabel}
          </Text>
          {locked && (
            <ProgrammeBadge
              label="Default"
              variant="solid"
              size="xs"
              shape="rounded"
              backgroundColor="rgba(212, 168, 83, 0.24)"
              textColor={SHEET_GRADIENTS.selectedRow.textColor}
              style={styles.currentBadge}
              textStyle={styles.currentBadgeText}
            />
          )}
        </View>
        {!!collection.description && (
          <Text
            style={[
              styles.categoryOptionDescription,
              {
                color: isSelected ? 'rgba(248, 222, 149, 0.82)' : colors.onSurfaceVariant,
                ...typography.bodyMd,
              },
            ]}
            numberOfLines={2}
          >
            {collection.description}
          </Text>
        )}
      </View>
      <View style={styles.rowTrailing}>
        {isEditableCustom ? (
          <TouchableOpacity
            style={styles.editIconButton}
            onPress={(event) => {
              event?.stopPropagation?.();
              Haptics.selectionAsync();
              onEdit(collection);
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${collection.name} list`}
          >
            <Ionicons
              name="create-outline"
              size={18}
              color={isSelected ? SHEET_GRADIENTS.selectedRow.iconColor : colors.onSurfaceVariant}
            />
          </TouchableOpacity>
        ) : null}
        {isSelected ? (
          <Ionicons
            name="checkmark"
            size={22}
            color={SHEET_GRADIENTS.selectedRow.iconColor}
          />
        ) : null}
      </View>
    </TouchableOpacity>
  );
});

/**
 * The destination picker behind the bookmark. Every save flows through here —
 * there is no instant save — so it is built for speed: a "Recent" quick-pick
 * row, a search field when lists pile up, lists as the hero with status as a
 * secondary detail, and a pinned primary action. Nothing is committed until the
 * user picks; `committed` reflects whether the row now exists in the library.
 */
export function WatchlistCollectionsSheet({
  item,
  collections,
  collectionCounts,
  watchlist,
  committed = false,
  recentCollectionIds = [],
  onCreateCollection,
  onToggleCollection,
  onEditCollection,
  onSetStatus,
  onSave,
  onRemove,
  onClose,
}) {
  const { theme } = useTheme();
  const { colors, typography, radii, spacing } = theme;
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const selectedCollectionIds = new Set(item?.collectionIds || []);

  const showSearch = collections.length > SEARCH_THRESHOLD;

  const filteredCollections = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return collections;
    return collections.filter((collection) => collection.name.toLowerCase().includes(q));
  }, [collections, deferredQuery]);

  // Recent lists the user hasn't already filed this title into — a one-tap path
  // pre-commit so "pick every time" doesn't mean "scroll every time".
  const recentCollections = useMemo(() => {
    if (committed) return [];
    return recentCollectionIds
      .map((id) => collections.find((collection) => collection.id === id))
      .filter((collection) => collection && !selectedCollectionIds.has(collection.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [committed, recentCollectionIds, collections, item?.collectionIds]);

  const handleCreate = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreateCollection(trimmed);
    setName('');
  };

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.scrollContent}
      >
        <Text
          style={[
            styles.hint,
            { color: colors.onSurfaceVariant, ...typography.bodyMd },
          ]}
        >
          {committed
            ? 'Manage where this lives. Lists can overlap.'
            : 'Choose where this goes. Pick a list or status to save it.'}
        </Text>

        {/* Recent — fast pre-commit path */}
        {recentCollections.length > 0 && (
          <View style={styles.block}>
            <Text
              style={[styles.groupLabel, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
            >
              Recent
            </Text>
            <View style={styles.recentRow}>
              {recentCollections.map((collection) => (
                <TouchableOpacity
                  key={collection.id}
                  style={[
                    styles.recentChip,
                    {
                      backgroundColor: 'rgba(212, 175, 55, 0.12)',
                      borderRadius: radii.full,
                    },
                  ]}
                  onPress={() => onToggleCollection(collection.id)}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                  accessibilityLabel={`Save to ${collection.name}`}
                >
                  <Text
                    style={[styles.recentChipText, { color: colors.onSurface, ...typography.labelSm }]}
                    numberOfLines={1}
                  >
                    {collection.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Lists — the hero */}
        <View style={styles.block}>
          <Text
            style={[styles.groupLabel, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
          >
            Add to a list
          </Text>

          {showSearch && (
            <SheetSearchInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search lists"
              accessibilityLabel="Search lists"
              clearAccessibilityLabel="Clear search"
              style={styles.searchWrap}
            />
          )}

          <View style={styles.categoryList}>
            {filteredCollections.map((collection) => {
              const isSelected = selectedCollectionIds.has(collection.id);
              const locked = collection.immutable && isSelected;
              const itemCount = resolveCollectionCount(collection, collectionCounts, watchlist);
              return (
                <CollectionRow
                  key={collection.id}
                  collection={collection}
                  itemCount={itemCount}
                  isSelected={isSelected}
                  locked={locked}
                  onToggle={onToggleCollection}
                  onEdit={onEditCollection}
                  colors={colors}
                  typography={typography}
                />
              );
            })}

            {filteredCollections.length === 0 && (
              <Text
                style={[
                  styles.emptyHint,
                  { color: colors.onSurfaceVariant, ...typography.bodyMd },
                ]}
              >
                No lists match “{query.trim()}”.
              </Text>
            )}
          </View>

          {/* Create a new list */}
          <SheetSearchInput
            value={name}
            onChangeText={setName}
            placeholder="New list name"
            accessibilityLabel="New list name"
            clearAccessibilityLabel="Clear new list name"
            icon={null}
            returnKeyType="done"
            autoCapitalize="sentences"
            onSubmitEditing={handleCreate}
            style={styles.createWrap}
            rightAction={
              <TouchableOpacity
                style={[
                  styles.createCollectionButton,
                  {
                    backgroundColor: name.trim() ? 'transparent' : 'rgba(212, 168, 83, 0.30)',
                    borderRadius: radii.full,
                  },
                ]}
                onPress={handleCreate}
                disabled={!name.trim()}
                accessibilityRole="button"
                accessibilityLabel="Create list"
                accessibilityState={{ disabled: !name.trim() }}
              >
                {name.trim() ? <SheetSelectionSurface variant="selectedPill" borderRadius={999} /> : null}
                <Ionicons
                  name="add"
                  size={20}
                  color={name.trim() ? SHEET_GRADIENTS.selectedPill.iconColor : colors.onSurfaceVariant}
                />
              </TouchableOpacity>
            }
          />
        </View>

        {/* Status — secondary detail */}
        <View style={styles.block}>
          <Text
            style={[styles.groupLabel, { color: colors.onSurfaceVariant, ...typography.labelSm }]}
          >
            Status
          </Text>
          <View style={styles.statusRow}>
            {WATCHLIST_STATUSES.filter((status) => status.id !== 'dropped').map((status) => {
              const selected = item?.status === status.id;
              return (
                <TouchableOpacity
                  key={status.id}
                  style={[
                    styles.statusChip,
                    {
                      backgroundColor: selected ? 'transparent' : colors.surfaceContainerHighest,
                      borderRadius: radii.full,
                    },
                  ]}
                  onPress={() => onSetStatus(status.id)}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                  accessibilityLabel={`Set status to ${status.label}`}
                  accessibilityState={{ selected }}
                >
                  {selected ? <SheetSelectionSurface variant="selectedPill" borderRadius={999} /> : null}
                  <Text
                    style={[
                      styles.statusChipText,
                      {
                        color: selected ? SHEET_GRADIENTS.selectedPill.textColor : colors.onSurface,
                        ...typography.labelSm,
                      },
                    ]}
                  >
                    {status.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Remove — de-emphasized and kept well clear of the primary action */}
        {committed && (
          <View style={styles.removeWrap}>
            <View style={[styles.removeDivider, { backgroundColor: colors.outlineVariant + '30' }]} />
            <TouchableOpacity
              style={styles.removeLink}
              activeOpacity={0.7}
              onPress={onRemove}
              accessibilityRole="button"
              accessibilityLabel="Remove from library"
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Text style={[styles.removeLinkText, { color: colors.error, ...typography.labelSm }]}>
                Remove from library
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Pinned primary action */}
      <View style={[styles.footer, { borderTopColor: colors.outlineVariant + '30' }]}>
        <TouchableOpacity
          style={[
            styles.primaryButton,
            { borderRadius: radii.full, marginTop: spacing[1] },
          ]}
          onPress={committed ? onClose : onSave}
          accessibilityRole="button"
          accessibilityLabel={committed ? 'Done' : 'Save to library'}
        >
          <SheetSelectionSurface variant="selectedPill" borderRadius={999} />
          <Text
            style={[
              styles.primaryButtonText,
              { color: SHEET_GRADIENTS.selectedPill.textColor, ...typography.labelLg },
            ]}
          >
            {committed ? 'Done' : 'Save to Library'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
  },
  scroll: {
    flex: 1,
    minHeight: 0,
  },
  scrollContent: {
    gap: 18,
    paddingBottom: 12,
  },
  hint: {
    fontWeight: '500',
  },
  block: {
    gap: 10,
  },
  groupLabel: {
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  recentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  recentChip: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  recentChipText: {
    flexShrink: 1,
    fontWeight: '800',
  },
  searchWrap: {
    marginBottom: 4,
  },
  createWrap: {
    marginTop: 6,
  },
  categoryList: {
    gap: 4,
  },
  categoryOption: {
    alignItems: 'center',
    borderRadius: 14,
    flexDirection: 'row',
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
    overflow: 'hidden',
  },
  categoryCopy: {
    flex: 1,
    minWidth: 0,
  },
  rowTrailing: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  editIconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  categoryOptionTitle: {
    fontWeight: '600',
  },
  categoryOptionDescription: {
    lineHeight: 18,
  },
  categoryLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  currentBadge: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  currentBadgeText: {
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  emptyHint: {
    paddingVertical: 8,
  },
  createCollectionButton: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'center',
    width: 36,
    overflow: 'hidden',
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statusChip: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    overflow: 'hidden',
  },
  statusChipText: {
    fontWeight: '800',
  },
  removeWrap: {
    gap: 12,
  },
  removeDivider: {
    height: StyleSheet.hairlineWidth,
  },
  removeLink: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  removeLinkText: {
    fontWeight: '800',
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
    paddingTop: 10,
  },
  primaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
    overflow: 'hidden',
  },
  primaryButtonText: {
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  editSheetRoot: {
    gap: 16,
    paddingTop: 4,
  },
  editActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
  },
  cancelButton: {
    alignItems: 'center',
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: 16,
    flex: 1,
  },
  cancelButtonText: {
    fontWeight: '800',
  },
  deleteButton: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: 16,
    flex: 1,
  },
  deleteLinkButton: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
  },
  deleteButtonText: {
    fontWeight: '800',
  },
  saveButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: 22,
    flex: 1,
    overflow: 'hidden',
  },
  saveButtonText: {
    fontWeight: '900',
    letterSpacing: 0.5,
  },
});

/**
 * Minimalist sheet to rename or delete an existing custom list.
 */
export function EditCollectionSheet({
  collection,
  onSave,
  onDelete,
  onClose,
}) {
  const { theme } = useTheme();
  const { colors, typography, radii } = theme;
  const [name, setName] = useState(collection?.name || '');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave?.(trimmed);
  };

  return (
    <View style={styles.editSheetRoot}>
      <Text style={[styles.hint, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}>
        Rename this list or delete it. Saved titles will stay in your library.
      </Text>

      <View style={styles.block}>
        <Text style={[styles.groupLabel, { color: colors.onSurfaceVariant, ...typography.labelSm }]}>
          List Name
        </Text>
        <SheetSearchInput
          value={name}
          onChangeText={setName}
          placeholder="List name"
          accessibilityLabel="List name"
          clearAccessibilityLabel="Clear list name"
          icon={null}
          returnKeyType="done"
          autoCapitalize="sentences"
          onSubmitEditing={handleSave}
          autoFocus
        />
      </View>

      {!confirmDelete ? (
        <>
          <View style={styles.editActionsRow}>
            <TouchableOpacity
              style={[
                styles.cancelButton,
                {
                  borderColor: colors.outlineVariant,
                  backgroundColor: colors.surfaceContainerHigh,
                  borderRadius: radii.lg,
                },
              ]}
              onPress={() => {
                Haptics.selectionAsync();
                onClose?.();
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Cancel editing list"
            >
              <Text
                style={[
                  styles.cancelButtonText,
                  { color: colors.onSurface, ...typography.labelSm },
                ]}
              >
                Cancel
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.saveButton,
                {
                  backgroundColor: name.trim() ? 'transparent' : colors.surfaceContainerHigh,
                  borderRadius: radii.lg,
                  opacity: name.trim() ? 1 : 0.6,
                },
              ]}
              disabled={!name.trim()}
              onPress={() => {
                Haptics.selectionAsync();
                handleSave();
              }}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Save list name"
            >
              {name.trim() ? <SheetSelectionSurface variant="selectedPill" borderRadius={radii.lg} /> : null}
              <Text
                style={[
                  styles.saveButtonText,
                  {
                    color: name.trim() ? SHEET_GRADIENTS.selectedPill.textColor : colors.onSurfaceVariant,
                    ...typography.labelSm,
                  },
                ]}
              >
                Save
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              styles.deleteLinkButton,
              {
                borderColor: (colors.error || '#CF6679') + '55',
                backgroundColor: (colors.error || '#CF6679') + '12',
                borderRadius: radii.lg,
              },
            ]}
            onPress={() => {
              Haptics.selectionAsync();
              setConfirmDelete(true);
            }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${collection?.name} list`}
          >
            <Text
              style={[
                styles.deleteButtonText,
                { color: colors.error || '#CF6679', ...typography.labelSm },
              ]}
            >
              Delete List
            </Text>
          </TouchableOpacity>
        </>
      ) : (
        <View style={styles.editActionsRow}>
          <TouchableOpacity
            style={[
              styles.cancelButton,
              {
                borderColor: colors.outlineVariant,
                backgroundColor: colors.surfaceContainerHigh,
                borderRadius: radii.lg,
              },
            ]}
            onPress={() => {
              Haptics.selectionAsync();
              setConfirmDelete(false);
            }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Cancel delete"
          >
            <Text
              style={[
                styles.cancelButtonText,
                { color: colors.onSurface, ...typography.labelSm },
              ]}
            >
              Cancel
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.deleteButton,
              {
                backgroundColor: colors.error || '#CF6679',
                borderColor: colors.error || '#CF6679',
                borderRadius: radii.lg,
              },
            ]}
            onPress={() => {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
              onDelete?.();
            }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Confirm delete ${collection?.name} list`}
          >
            <Text
              style={[
                styles.deleteButtonText,
                { color: colors.onError || '#FFFFFF', ...typography.labelSm },
              ]}
            >
              Confirm Delete
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}
