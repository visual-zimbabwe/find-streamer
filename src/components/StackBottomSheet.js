/**
 * StackBottomSheet — Trova's custom implementation of the expo-stack-bottom-sheet pattern.
 *
 * Programme design system: theme-aware glass surfaces, gold hairlines, editorial
 * eyebrow + title headers, restrained timing-based motion (no spring bounce).
 *
 * Architecture mirrors rit3zh/expo-stack-bottom-sheet:
 *   - BottomSheetProvider  — React context that owns the sheet stack
 *   - useBottomSheet()     — hook to show / dismiss sheets
 *   - BottomSheetPortal    — drop-in <View> that renders the sheet stack on top of everything
 *
 * Usage:
 *   // In App.js, wrap everything with <BottomSheetProvider>
 *   // At the bottom of App.js root view add <BottomSheetPortal />
 *
 *   // Anywhere:
 *   const { show, dismiss, dismissAll } = useBottomSheet();
 *   const id = show(<MyContent />, {
 *     eyebrow: 'CAST',
 *     title: 'Actor Name',
 *     subtitle: 'Filmography',
 *     size: 'medium',
 *   });
 */

import React, {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  PanResponder,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { scale } from '../utils/responsive';
import { GOLD_ACCENT } from '../theme/programme';
import {
  EXCLUDE_GRADIENT,
  SELECTION_GRADIENT,
  SELECTION_SUBTLE_GRADIENT,
} from '../theme/gradients';

const SIZE_HEIGHT_RATIO = {
  compact: 0.42,
  small: 0.44,
  medium: 0.62,
  large: 0.78,
  full: 0.90,
};

const STACK_OFFSET = 14;
const SHEET_SIDE_GUTTER = 0;
const CONTENT_BOTTOM_GAP = scale(20);
const H_PAD = scale(20);

const ENTRANCE_MS = 240;
const EXIT_MS = 220;
const STACK_MS = 220;

const EASE_OUT = Easing.out(Easing.cubic);

/**
 * Compute extra bottom inset needed for the soft keyboard without double-counting
 * when Android's `windowSoftInputMode="adjustResize"` has already shrunk `windowHeight`.
 */
export function computeEffectiveKeyboardInset(
  baseWindowHeight,
  currentWindowHeight,
  keyboardHeight,
) {
  const kh = Math.max(0, Math.round(Number(keyboardHeight) || 0));
  if (kh === 0) return 0;
  const baseH = Number(baseWindowHeight) || 0;
  const curH = Number(currentWindowHeight) || 0;
  if (baseH <= 0 || curH <= 0) return kh;
  const windowShrunkBy = Math.max(0, Math.round(baseH - curH));
  return Math.max(0, kh - windowShrunkBy);
}

/**
 * Shared selection gradient palettes for all Trova bottom sheets.
 * Tuned to Trova's warm gold brand scale with WCAG-compliant text contrast.
 */
export const SHEET_GRADIENTS = {
  selectedRow: {
    colors: SELECTION_SUBTLE_GRADIENT.colors,
    locations: SELECTION_SUBTLE_GRADIENT.locations,
    start: SELECTION_SUBTLE_GRADIENT.start,
    end: SELECTION_SUBTLE_GRADIENT.end,
    textColor: '#F8DE95',
    iconColor: '#E6C16E',
  },
  excludedRow: {
    colors: EXCLUDE_GRADIENT.colors,
    locations: EXCLUDE_GRADIENT.locations,
    start: EXCLUDE_GRADIENT.start,
    end: EXCLUDE_GRADIENT.end,
    textColor: EXCLUDE_GRADIENT.textColor,
    iconColor: '#FF8A8A',
  },
  selectedPill: {
    colors: SELECTION_GRADIENT.colors,
    locations: SELECTION_GRADIENT.locations,
    start: SELECTION_GRADIENT.start,
    end: SELECTION_GRADIENT.end,
    textColor: SELECTION_GRADIENT.textColor,
    iconColor: SELECTION_GRADIENT.textColor,
  },
  activeHubRow: {
    colors: SELECTION_SUBTLE_GRADIENT.colors,
    locations: SELECTION_SUBTLE_GRADIENT.locations,
    start: SELECTION_SUBTLE_GRADIENT.start,
    end: SELECTION_SUBTLE_GRADIENT.end,
    textColor: '#F8DE95',
    iconColor: '#E6C16E',
  },
};

/**
 * Lightweight gradient background for active/selected sheet rows & pills.
 * Only mount when active so idle rows incur zero gradient draw cost.
 *
 * When rendered with `children`, wraps children directly inside `LinearGradient`
 * (physically guaranteeing foreground content draws above the gradient on Android Fabric).
 * When rendered as an absolute-fill sibling, sets `zIndex: -1` so Android Fabric
 * always sorts it behind foreground siblings even when conditionally mounted.
 */
export const SheetSelectionSurface = memo(function SheetSelectionSurface({
  variant = 'selectedRow',
  colors: customColors,
  locations: customLocations,
  start,
  end,
  borderRadius = 12,
  style,
  children,
}) {
  const preset = SHEET_GRADIENTS[variant] || SHEET_GRADIENTS.selectedRow;
  if (children !== undefined) {
    return (
      <LinearGradient
        colors={customColors || preset.colors}
        locations={customLocations || preset.locations}
        start={start || preset.start}
        end={end || preset.end}
        style={[{ borderRadius }, style]}
      >
        {children}
      </LinearGradient>
    );
  }
  return (
    <LinearGradient
      colors={customColors || preset.colors}
      locations={customLocations || preset.locations}
      start={start || preset.start}
      end={end || preset.end}
      style={[StyleSheet.absoluteFill, { borderRadius, zIndex: -1 }, style]}
      pointerEvents="none"
    />
  );
});

/**
 * High-contrast, Android-safe TextInput bar for all bottom sheets.
 * Guarantees zero vertical clipping, crisp warm-white text, visible cursor,
 * clear (x) button, and focus-ring feedback.
 */
export const SheetSearchInput = memo(function SheetSearchInput({
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
  clearAccessibilityLabel = 'Clear input',
  icon = 'search-outline',
  returnKeyType = 'search',
  onSubmitEditing,
  onFocus,
  onBlur,
  autoFocus = false,
  autoCapitalize = 'none',
  keyboardType,
  maxLength,
  inputRef,
  rightAction,
  style,
}) {
  const [focused, setFocused] = useState(false);

  const handleFocus = useCallback(
    (e) => {
      setFocused(true);
      onFocus?.(e);
    },
    [onFocus],
  );

  const handleBlur = useCallback(
    (e) => {
      setFocused(false);
      onBlur?.(e);
    },
    [onBlur],
  );

  const handleClear = useCallback(() => {
    onChangeText?.('');
  }, [onChangeText]);

  return (
    <View
      style={[
        sheetStyles.searchBox,
        focused && sheetStyles.searchBoxFocused,
        style,
      ]}
    >
      {icon ? (
        <Ionicons
          name={icon}
          size={18}
          color={focused ? GOLD_ACCENT : '#B5AEA2'}
          style={sheetStyles.searchIcon}
        />
      ) : null}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#9E988E"
        selectionColor={GOLD_ACCENT}
        cursorColor={GOLD_ACCENT}
        underlineColorAndroid="transparent"
        textAlignVertical="center"
        autoCorrect={false}
        autoCapitalize={autoCapitalize}
        autoFocus={autoFocus}
        returnKeyType={returnKeyType}
        keyboardType={keyboardType}
        maxLength={maxLength}
        onSubmitEditing={onSubmitEditing}
        onFocus={handleFocus}
        onBlur={handleBlur}
        style={sheetStyles.searchInput}
        accessibilityLabel={accessibilityLabel || placeholder}
      />
      {Boolean(value) && String(value).length > 0 ? (
        <TouchableOpacity
          onPress={handleClear}
          accessibilityRole="button"
          accessibilityLabel={clearAccessibilityLabel}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={sheetStyles.searchClearBtn}
        >
          <Ionicons name="close-circle" size={19} color="#C7C1B6" />
        </TouchableOpacity>
      ) : null}
      {rightAction}
    </View>
  );
});

// ─── Contexts ─────────────────────────────────────────────────────────────────
// Split into a stable actions context (never changes identity when sheets open,
// stack, or update — so callers like HomeScreen / MobileApp do NOT re-render)
// and a reactive state context (consumed by BottomSheetPortal and any UI that
// wants to react to sheet count changes).
const BottomSheetActionsCtx = createContext(undefined);
const BottomSheetStateCtx = createContext(undefined);

export function useBottomSheet() {
  const ctx = useContext(BottomSheetActionsCtx);
  if (!ctx) throw new Error('useBottomSheet must be used inside <BottomSheetProvider>');
  return ctx;
}

export function useBottomSheetState() {
  const ctx = useContext(BottomSheetStateCtx);
  if (!ctx) throw new Error('useBottomSheetState must be used inside <BottomSheetProvider>');
  return ctx;
}

// ─── Provider ─────────────────────────────────────────────────────────────────
export function BottomSheetProvider({ children }) {
  const [sheets, setSheets] = useState([]);
  const sheetsRef = useRef(sheets);
  useEffect(() => {
    sheetsRef.current = sheets;
  }, [sheets]);
  const dismissHandlersRef = useRef(new Map());

  const registerDismissHandler = useCallback((id, fn) => {
    if (!id) return () => {};
    dismissHandlersRef.current.set(id, fn);
    return () => {
      if (dismissHandlersRef.current.get(id) === fn) {
        dismissHandlersRef.current.delete(id);
      }
    };
  }, []);

  const show = useCallback((content, options = {}) => {
    const id = Math.random().toString(36).slice(2, 9);
    setSheets((prev) => [
      ...prev,
      {
        id,
        content: typeof content === 'function' ? content(id) : content,
        options: {
          size: 'medium',
          title: '',
          eyebrow: '',
          subtitle: '',
          centerTitle: undefined,
          showCloseButton: undefined,
          dismissOnBackdrop: true,
          scrollable: false,
          ...options,
        },
      },
    ]);
    return id;
  }, []);

  const update = useCallback((id, content) => {
    setSheets((prev) => {
      let found = false;
      const next = prev.map((sheet) => {
        if (sheet.id !== id) return sheet;
        found = true;
        return { ...sheet, content };
      });
      return found ? next : prev;
    });
  }, []);

  const updateOptions = useCallback((id, optionsPatch) => {
    setSheets((prev) => {
      let found = false;
      const next = prev.map((sheet) => {
        if (sheet.id !== id) return sheet;
        found = true;
        return {
          ...sheet,
          options: {
            ...sheet.options,
            ...optionsPatch,
          },
        };
      });
      return found ? next : prev;
    });
  }, []);

  const dismiss = useCallback((id) => {
    Keyboard.dismiss();
    dismissHandlersRef.current.delete(id);
    setSheets((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const dismissTopSheet = useCallback(() => {
    const current = sheetsRef.current;
    if (current.length === 0) return false;
    const top = current[current.length - 1];
    if (!top) return false;
    const animatedDismiss = dismissHandlersRef.current.get(top.id);
    if (typeof animatedDismiss === 'function') {
      animatedDismiss();
    } else {
      dismiss(top.id);
      top.options?.onClose?.();
    }
    return true;
  }, [dismiss]);

  const dismissAll = useCallback(() => {
    Keyboard.dismiss();
    dismissHandlersRef.current.clear();
    setSheets([]);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || sheets.length === 0) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      return dismissTopSheet();
    });
    return () => sub.remove();
  }, [sheets.length, dismissTopSheet]);

  const actionsValue = useMemo(
    () => ({
      show,
      update,
      updateOptions,
      dismiss,
      dismissTopSheet,
      dismissAll,
      registerDismissHandler,
      get hasOpenSheet() {
        return sheetsRef.current.length > 0;
      },
      get sheets() {
        return sheetsRef.current;
      },
    }),
    [show, update, updateOptions, dismiss, dismissTopSheet, dismissAll, registerDismissHandler],
  );

  const stateValue = useMemo(
    () => ({
      sheets,
      hasOpenSheet: sheets.length > 0,
    }),
    [sheets],
  );

  return (
    <BottomSheetActionsCtx.Provider value={actionsValue}>
      <BottomSheetStateCtx.Provider value={stateValue}>
        {children}
      </BottomSheetStateCtx.Provider>
    </BottomSheetActionsCtx.Provider>
  );
}

// ─── Individual Sheet ─────────────────────────────────────────────────────────
const Sheet = memo(function Sheet({
  sheet,
  index,
  totalSheets,
  backdropOpacity,
  onDismiss,
  registerDismissHandler,
}) {
  const { theme } = useTheme();
  const { colors, typography } = theme;
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const effectiveBottomInset = Math.max(
    insets.bottom || 0,
    Platform.OS === 'android' ? 48 : 24,
  );

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const baseWindowHeightRef = useRef(windowHeight);
  const animatedKeyboardInset = useRef(new Animated.Value(0)).current;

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

  useEffect(() => {
    Animated.timing(animatedKeyboardInset, {
      toValue: effectiveKeyboardInset,
      duration: effectiveKeyboardInset > 0 ? 180 : 160,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start();
  }, [effectiveKeyboardInset, animatedKeyboardInset]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onShow = (e) => {
      const kh = Math.round(e?.endCoordinates?.height || 0);
      setKeyboardHeight(kh);
    };

    const onHide = () => {
      setKeyboardHeight(0);
    };

    const subShow = Keyboard.addListener(showEvent, onShow);
    const subHide = Keyboard.addListener(hideEvent, onHide);

    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);

  const translateY = useRef(new Animated.Value(windowHeight)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  const sheetSurface = colors.surfaceContainerHighest || '#1E1E22';

  const [measuredContentHeight, setMeasuredContentHeight] = useState(0);
  const size = sheet.options.size || 'medium';
  const isAuto = size === 'auto';
  const heightRatio = SIZE_HEIGHT_RATIO[size] || SIZE_HEIGHT_RATIO.medium;
  const topClearance = Math.max(insets.top + 12, size === 'full' ? 24 : 48);

  const calculatedHeight =
    isAuto && measuredContentHeight > 0
      ? Math.min(
          windowHeight - topClearance,
          Math.max(scale(220), measuredContentHeight + effectiveBottomInset + scale(24)),
        )
      : Math.min(
          windowHeight - topClearance,
          Math.round(windowHeight * heightRatio) + effectiveBottomInset,
        );

  const isKeyboardVisible = keyboardHeight > 0;
  const sheetHeight = isKeyboardVisible
    ? windowHeight - topClearance
    : calculatedHeight;

  const handleContentLayout = useCallback(
    (e) => {
      if (isAuto) {
        const h = Math.round(e.nativeEvent.layout.height);
        if (h > 0 && Math.abs(h - measuredContentHeight) > 6) {
          setMeasuredContentHeight(h);
        }
      }
    },
    [isAuto, measuredContentHeight],
  );

  const getTargetY = (depth = index) => -Math.min(depth * STACK_OFFSET, STACK_OFFSET * 3);

  useEffect(() => {
    const startEntrance = () => {
      if (index === 0 && backdropOpacity) {
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: ENTRANCE_MS,
          easing: EASE_OUT,
          useNativeDriver: true,
        }).start();
      }
      Animated.parallel(
        [
          Animated.timing(opacityAnim, {
            toValue: 1,
            duration: ENTRANCE_MS,
            easing: EASE_OUT,
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: getTargetY(),
            duration: ENTRANCE_MS,
            easing: EASE_OUT,
            useNativeDriver: true,
          }),
        ],
        // See the note on the exit group below: these two values are also driven
        // by the stack/resize effects and the drag gesture, so the group must not
        // be allowed to stop animations it did not start.
        { stopTogether: false },
      ).start();
    };

    if (index === 0) {
      startEntrance();
      return undefined;
    }
    const timer = setTimeout(startEntrance, index * 40);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const prevIndex = useRef(index);
  const prevLayoutRef = useRef({ windowHeight, sheetHeight, effectiveBottomInset });
  useEffect(() => {
    const prevLayout = prevLayoutRef.current;
    const indexChanged = prevIndex.current !== index;
    const layoutChanged =
      prevLayout.windowHeight !== windowHeight ||
      prevLayout.sheetHeight !== sheetHeight ||
      prevLayout.effectiveBottomInset !== effectiveBottomInset;

    if (!indexChanged && !layoutChanged) return;

    prevIndex.current = index;
    prevLayoutRef.current = { windowHeight, sheetHeight, effectiveBottomInset };

    Animated.timing(translateY, {
      toValue: getTargetY(),
      duration: STACK_MS,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, windowHeight, sheetHeight, effectiveBottomInset]);

  // The close button, the drag gesture and the backdrop can all ask for the same
  // dismissal. Without this latch a second request builds a second `parallel`
  // over the same values; starting its first child stops the first group's, and
  // that group's callback still fires — unmounting the sheet mid-slide and
  // detaching the values out from under the animation that replaced it.
  const isDismissing = useRef(false);

  const dismissWithAnimation = useCallback(() => {
    Keyboard.dismiss();
    if (isDismissing.current) return;
    isDismissing.current = true;

    const isTop = index === 0;
    Animated.parallel(
      [
        Animated.timing(opacityAnim, {
          toValue: 0,
          duration: EXIT_MS,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: windowHeight + sheetHeight,
          duration: ENTRANCE_MS + 40,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        ...(isTop && totalSheets === 1 && backdropOpacity
          ? [
              Animated.timing(backdropOpacity, {
                toValue: 0,
                duration: EXIT_MS,
                useNativeDriver: true,
              }),
            ]
          : []),
      ],
      // `backdropOpacity` is shared with whichever sheet is on top, so another
      // sheet's entrance can stop this group's fade-out. Under the default
      // `stopTogether: true` that stop cascades into this sheet's own slide and
      // fade, ending the exit instantly. Each timing here is independent; let
      // them end on their own and only run the callback once all three have.
      { stopTogether: false },
    ).start(() => {
      onDismiss(sheet.id);
      sheet.options.onClose?.();
    });
  }, [
    index,
    totalSheets,
    sheet,
    backdropOpacity,
    onDismiss,
    opacityAnim,
    translateY,
    windowHeight,
    sheetHeight,
  ]);

  useEffect(() => {
    if (!registerDismissHandler) return undefined;
    return registerDismissHandler(sheet.id, dismissWithAnimation);
  }, [registerDismissHandler, sheet.id, dismissWithAnimation]);

  const gestureStartY = useRef(0);
  const indexRef = useRef(index);
  const getTargetYRef = useRef(getTargetY);
  const dismissWithAnimationRef = useRef(dismissWithAnimation);
  useEffect(() => {
    indexRef.current = index;
    getTargetYRef.current = getTargetY;
    dismissWithAnimationRef.current = dismissWithAnimation;
  }, [index, getTargetY, dismissWithAnimation]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        indexRef.current === 0 &&
        !isDismissing.current &&
        g.dy > 6 &&
        Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
      onPanResponderGrant: () => {
        gestureStartY.current = getTargetYRef.current();
      },
      onPanResponderMove: (_, g) => {
        if (indexRef.current !== 0 || g.dy <= 0) return;
        translateY.setValue(gestureStartY.current + g.dy);
      },
      onPanResponderRelease: (_, g) => {
        if (indexRef.current !== 0) return;
        if (g.dy > 70 || g.vy > 0.8) {
          dismissWithAnimationRef.current();
        } else {
          Animated.timing(translateY, {
            toValue: getTargetYRef.current(),
            duration: 220,
            easing: EASE_OUT,
            useNativeDriver: true,
          }).start();
        }
      },
    }),
  ).current;

  const animStyle = {
    opacity: opacityAnim,
    transform: [{ translateY }],
    zIndex: 2000 - index,
  };

  const isScrollable = sheet.options.scrollable === true;
  const { eyebrow, title, subtitle } = sheet.options;
  const centerTitle =
    sheet.options.centerTitle ?? (!eyebrow && !subtitle && !!title);
  // Default to showing Close when unspecified, but respect explicit `showCloseButton: false`
  // even when `centerTitle` is true (e.g. filter sheets that render their own Done action).
  const showCloseButton =
    sheet.options.showCloseButton === undefined ? true : Boolean(sheet.options.showCloseButton);
  const showHeader = eyebrow || title || subtitle || showCloseButton;

  return (
    <Animated.View
      style={[
        sheetStyles.sheet,
        animStyle,
        {
          height: sheetHeight,
          left: SHEET_SIDE_GUTTER,
          right: SHEET_SIDE_GUTTER,
          backgroundColor: sheetSurface,
          borderTopLeftRadius: scale(28),
          borderTopRightRadius: scale(28),
          borderTopColor: 'rgba(212, 168, 83, 0.22)',
        },
      ]}
      {...pan.panHandlers}
    >
      <View style={sheetStyles.handleRow}>
        <View style={sheetStyles.handle} />
      </View>

      {showHeader && centerTitle ? (
        <View style={sheetStyles.centeredHeaderWrap}>
          <View style={sheetStyles.centeredHeaderRow}>
            <Text
              style={[
                sheetStyles.centeredTitle,
                { color: colors.onSurface, ...typography.titleMedium, fontWeight: '700' },
              ]}
              numberOfLines={1}
            >
              {title}
            </Text>
            {showCloseButton && (
              <TouchableOpacity
                style={sheetStyles.centeredCloseBtn}
                onPress={dismissWithAnimation}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Close sheet"
              >
                <Text
                  style={[
                    typography.labelSm,
                    { color: colors.onSurfaceVariant, fontWeight: '700' },
                  ]}
                >
                  Close
                </Text>
              </TouchableOpacity>
            )}
          </View>
          <View
            style={[
              sheetStyles.headerRule,
              { backgroundColor: colors.outlineVariant + '33' },
            ]}
          />
        </View>
      ) : showHeader ? (
        <>
          <View style={[sheetStyles.header, { paddingHorizontal: H_PAD }]}>
            <View style={sheetStyles.headerTextBlock}>
              {!!eyebrow && (
                <Text
                  style={[sheetStyles.eyebrow, { color: GOLD_ACCENT, ...typography.labelSm }]}
                  numberOfLines={1}
                >
                  {eyebrow}
                </Text>
              )}
              {!!title && (
                <Text
                  style={[sheetStyles.title, { color: colors.onSurface, ...typography.titleLg }]}
                  numberOfLines={2}
                >
                  {title}
                </Text>
              )}
              {!!subtitle && (
                <Text
                  style={[
                    sheetStyles.subtitle,
                    { color: colors.onSurfaceVariant, ...typography.bodyMd },
                  ]}
                  numberOfLines={2}
                >
                  {subtitle}
                </Text>
              )}
            </View>
            {showCloseButton && (
              <TouchableOpacity
                onPress={dismissWithAnimation}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Close sheet"
              >
                <Text
                  style={[
                    typography.labelSm,
                    { color: colors.onSurfaceVariant, fontWeight: '700' },
                  ]}
                >
                  Close
                </Text>
              </TouchableOpacity>
            )}
          </View>
          <View
            style={[
              sheetStyles.headerRule,
              { backgroundColor: colors.outlineVariant + '33', marginHorizontal: H_PAD },
            ]}
          />
        </>
      ) : null}

      <Animated.View
        style={[
          sheetStyles.contentWrap,
          {
            paddingHorizontal: H_PAD,
            paddingBottom: isScrollable
              ? animatedKeyboardInset.interpolate({
                  inputRange: [0, 1000],
                  outputRange: [
                    isKeyboardVisible ? scale(12) : effectiveBottomInset,
                    1000 + scale(12),
                  ],
                })
              : animatedKeyboardInset.interpolate({
                  inputRange: [0, 1000],
                  outputRange: [
                    isKeyboardVisible ? scale(12) : effectiveBottomInset + CONTENT_BOTTOM_GAP,
                    1000 + scale(12),
                  ],
                }),
          },
        ]}
        onLayout={isAuto ? handleContentLayout : undefined}
      >
        {isScrollable ? (
          <ScrollView
            style={sheetStyles.scroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            nestedScrollEnabled
            contentInsetAdjustmentBehavior="never"
            contentContainerStyle={[
              sheetStyles.scrollContent,
              {
                paddingBottom: isKeyboardVisible
                  ? scale(20)
                  : CONTENT_BOTTOM_GAP + scale(16),
              },
            ]}
          >
            {typeof sheet.content === 'string' ? (
              <Text
                style={[sheetStyles.text, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}
              >
                {sheet.content}
              </Text>
            ) : (
              sheet.content
            )}
          </ScrollView>
        ) : typeof sheet.content === 'string' ? (
          <Text
            style={[sheetStyles.text, { color: colors.onSurfaceVariant, ...typography.bodyMd }]}
          >
            {sheet.content}
          </Text>
        ) : (
          sheet.content
        )}
      </Animated.View>
    </Animated.View>
  );
});

// ─── Portal (renders all sheets + shared backdrop) ────────────────────────────
export function BottomSheetPortal() {
  const { sheets } = useBottomSheetState();
  const { dismiss, dismissTopSheet, registerDismissHandler } = useBottomSheet();
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (sheets.length === 0) {
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: EXIT_MS,
        useNativeDriver: true,
      }).start();
    }
  }, [sheets.length, backdropOpacity]);

  if (sheets.length === 0) return null;

  const handleDismissTop = () => {
    if (sheets.length > 0) {
      dismissTopSheet();
    }
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View
        style={[sheetStyles.backdrop, { opacity: backdropOpacity }]}
        pointerEvents={sheets.length > 0 ? 'auto' : 'none'}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            Keyboard.dismiss();
            const top = sheets[sheets.length - 1];
            if (top?.options?.dismissOnBackdrop !== false) {
              handleDismissTop();
            }
          }}
        />
      </Animated.View>

      {sheets.map((sheet, i) => {
        // `depth` is 0 for the sheet on top. Both the entrance fade-in and the
        // exit fade-out gate on `index === 0`, so the backdrop has to belong to
        // the same sheet those gates name — handing it to the bottom-most sheet
        // instead meant a sheet that mounts while the last one is fading out
        // could never fade the backdrop back in.
        const depth = sheets.length - 1 - i;
        return (
          <Sheet
            key={sheet.id}
            sheet={sheet}
            index={depth}
            totalSheets={sheets.length}
            backdropOpacity={depth === 0 ? backdropOpacity : undefined}
            onDismiss={dismiss}
            registerDismissHandler={registerDismissHandler}
          />
        );
      })}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const sheetStyles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    zIndex: 1999,
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    elevation: Platform.OS === 'android' ? 6 : 0,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#14110C',
    borderWidth: 1,
    borderColor: 'rgba(212, 168, 83, 0.24)',
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 48,
    gap: 10,
  },
  searchBoxFocused: {
    backgroundColor: '#18140E',
    borderColor: GOLD_ACCENT,
  },
  searchIcon: {
    flexShrink: 0,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingVertical: Platform.OS === 'android' ? 6 : 8,
    paddingHorizontal: 0,
    fontSize: 16,
    lineHeight: 22,
    color: '#FEFBF6',
    fontWeight: '500',
    includeFontPadding: false,
  },
  searchClearBtn: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: scale(10),
    paddingBottom: scale(10),
    flexShrink: 0,
  },
  handle: {
    width: scale(36),
    height: 4,
    borderRadius: 2,
    backgroundColor: '#5E5E5E',
  },
  centeredHeaderWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: scale(2),
    flexShrink: 0,
    width: '100%',
  },
  centeredHeaderRow: {
    width: '100%',
    minHeight: scale(36),
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: scale(10),
  },
  centeredTitle: {
    textAlign: 'center',
    paddingHorizontal: scale(56),
  },
  centeredCloseBtn: {
    position: 'absolute',
    right: H_PAD,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: scale(14),
    paddingTop: scale(4),
    paddingBottom: scale(12),
    flexShrink: 0,
  },
  headerTextBlock: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: 4,
    paddingEnd: 2,
    textTransform: 'uppercase',
  },
  title: {
    fontWeight: '900',
  },
  subtitle: {
    marginTop: 4,
  },
  headerRule: {
    height: StyleSheet.hairlineWidth,
    marginBottom: scale(8),
    flexShrink: 0,
    width: '100%',
  },
  contentWrap: {
    flex: 1,
    minHeight: 0,
    paddingTop: scale(4),
  },
  scroll: {
    flex: 1,
    minHeight: 0,
  },
  scrollContent: {
    flexGrow: 1,
  },
  text: {
    lineHeight: 22,
  },
});
