import React, { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { AppHeader } from '../components/AppHeader';
import { BottomNav } from '../components/BottomNav';
import { StatePanel } from '../components/StatePanel';
import { ErrorBanner } from '../components/ErrorBanner';
import { BottomSheetPortal, useBottomSheetState } from '../components/StackBottomSheet';
import { TrovaAlertPortal } from '../components/TrovaAlert';
import { TrovaToastPortal } from '../components/TrovaToast';
import { HeroTransitionProvider } from '../components/HeroTransition';
import { useStatus, useSearch, useNav } from '../context/domainContexts';
import { RootTabs } from './RootTabs';
import { navigationRef, getFocusedRouteName, getCurrentTabId, canStackPop } from './navigationRef';
import { navigationTheme } from './navigationTheme';
import { tabScrollToTopRegistry } from '../lib/scrollToTop';

const IMMERSIVE_ROUTES = new Set(['Home', 'Collections', 'Detail', 'FullCast', 'Filmography']);
/** Tool tabs use ProgrammeSectionHeader — no AppHeader wordmark on top. */
const TOOL_TAB_ROUTES = new Set(['Search', 'Discover', 'Settings']);

const ShellErrorOverlay = React.memo(function ShellErrorOverlay() {
  const { theme } = useTheme();
  const { error, errorInfo } = useStatus();
  const { handleSearch, query } = useSearch();

  if (!error) return null;

  return (
    <View style={[styles.mainOverlay, { backgroundColor: theme.colors.background }]}>
      <StatePanel
        type={
          errorInfo?.severity === 'offline'
            ? 'offline'
            : errorInfo?.severity === 'service'
              ? 'service'
              : 'error'
        }
        title={errorInfo?.title || 'Search Error'}
        description={error}
        onRetry={() => handleSearch(query)}
        actionLabel="Refresh"
      />
    </View>
  );
});

const ShellOfflineBanner = React.memo(function ShellOfflineBanner() {
  const { offlineBanner, setOfflineBanner } = useStatus();

  return (
    <ErrorBanner
      placement="top"
      title={offlineBanner?.title}
      message={offlineBanner?.message}
      icon="cloud-offline-outline"
      onDismiss={() => setOfflineBanner(null)}
    />
  );
});

const ShellBottomNav = React.memo(function ShellBottomNav({
  activeTab,
  focusedRoute,
  stackCanPop,
}) {
  const { handleTabPress } = useNav();
  const { requestSearchFocus } = useSearch();
  const { sheets } = useBottomSheetState();

  // Re-tapping the active tab while on its root feed smoothly scrolls back to
  // the top. On Search, if the user is scrolled down we scroll to top first;
  // once at the top, tapping Search focuses the search field.
  const onTabPress = useCallback(
    (tab) => {
      if (tab === activeTab && !stackCanPop) {
        if (tab === 'search' && focusedRoute === 'Search') {
          const result = tabScrollToTopRegistry.trigger('search');
          if (result !== 'scrolled') {
            requestSearchFocus();
          }
          return;
        }
        if (
          (tab === 'home' && focusedRoute === 'Home') ||
          (tab === 'discover' && focusedRoute === 'Discover')
        ) {
          tabScrollToTopRegistry.trigger(tab);
          return;
        }
      }
      handleTabPress(tab);
      if (tab === 'search') {
        requestSearchFocus();
      }
    },
    [activeTab, focusedRoute, stackCanPop, handleTabPress, requestSearchFocus],
  );

  const bottomNavFixed = activeTab === 'search' && focusedRoute === 'Search';

  return (
    <BottomNav
      activeTab={activeTab}
      onTabPress={onTabPress}
      fixed={bottomNavFixed}
      hidden={sheets.length > 0}
    />
  );
});

function AppShellInner({ rootNavState }) {
  const { theme } = useTheme();
  const { colors } = theme;
  const insets = useSafeAreaInsets();
  const { goBack } = useNav();

  const activeTab = getCurrentTabId(rootNavState);
  const focusedRoute = getFocusedRouteName(rootNavState);
  const stackCanPop = canStackPop(rootNavState);

  const showAppHeader =
    !IMMERSIVE_ROUTES.has(focusedRoute) && !TOOL_TAB_ROUTES.has(focusedRoute) && stackCanPop;
  const showBack = stackCanPop;
  // No full-screen loading overlay: opening a title pushes the Detail screen on
  // the tap and fills it in there, and a search submit is reported by the search
  // panel's own inline loader. The overlay this replaced was excluded from six of
  // the eight views precisely because it was answering two different questions.

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <HeroTransitionProvider>
        {showAppHeader && (
          <View style={{ paddingTop: insets.top }}>
            <AppHeader showBack={showBack} onBack={goBack} centeredTitleOnly />
          </View>
        )}

        <View style={styles.mainContent}>
          <RootTabs />
          <ShellErrorOverlay />
        </View>

        <ShellOfflineBanner />

        <ShellBottomNav
          activeTab={activeTab}
          focusedRoute={focusedRoute}
          stackCanPop={stackCanPop}
        />
        <BottomSheetPortal />
        <TrovaAlertPortal />
        <TrovaToastPortal />
      </HeroTransitionProvider>
    </View>
  );
}

export function AppNavigationRoot() {
  const { onNavigationReady } = useNav();
  const [rootNavState, setRootNavState] = useState(() => {
    return navigationRef.isReady() ? navigationRef.getRootState() : null;
  });

  const syncNavState = useCallback((state) => {
    const newState = state ?? (navigationRef.isReady() ? navigationRef.getRootState() : null);
    setRootNavState(newState);
  }, []);

  const handleReady = useCallback(() => {
    syncNavState();
    onNavigationReady?.();
  }, [onNavigationReady, syncNavState]);

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navigationTheme}
      onReady={handleReady}
      onStateChange={syncNavState}
    >
      <AppShellInner rootNavState={rootNavState} />
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
  },
  mainOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10,
  },
});
