import React, { useCallback, useEffect, useRef } from 'react';
import { View, ScrollView, StyleSheet, Platform } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SearchPanel } from '../components/SearchPanel';
import { SearchField } from '../components/SearchField';
import { MatchResults, SearchResultsLoading } from '../components/MatchResults';
import { EmptyState } from '../components/EmptyState';
import { FilmographyScreen } from '../components/FilmographyScreen';
import { FullCastScreen } from '../components/FullCastScreen';
import { RailListScreen } from '../components/RailListScreen';
import { useSearch, useDetail, useWatchlist, useNav, usePeople } from '../context/domainContexts';
import { useStackScreenOptions } from './useStackScreenOptions';
import { DetailScreenRoute } from './DetailScreenRoute';
import { useBottomNavScroll } from '../context/BottomNavVisibilityContext';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { useTheme } from '../theme/ThemeProvider';
import {
  PICKED_FOR_YOU_MOVIES_RAIL_ID,
  PICKED_FOR_YOU_TV_RAIL_ID,
  isPickedForYouRailId,
} from '../lib/pickedForYou';
import { scale } from '../utils/responsive';
import { GRID_PAD, SCROLL_BOTTOM_PAD } from '../theme/programme';

const Stack = createNativeStackNavigator();

function SearchMainScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { theme } = useTheme();
  const { colors } = theme;
  const scrollRef = useRef(null);
  const {
    showScrollToTop,
    onScroll: onScrollToTop,
    scrollToTop,
  } = useScrollToTop({ listRef: scrollRef, tabKey: 'search' });
  const bottomNavScroll = useBottomNavScroll(onScrollToTop);
  const {
    query,
    handleQueryChange,
    handleSearch,
    results,
    searchPhase,
    searchError,
    submittedQuery,
    typeResults,
    typeLoading,
    liveSearchError,
    retryLiveSearch,
    handleTypeSelect,
    handleSelectMatch,
    clearSearch,
    loading,
    searchFocusSignal,
  } = useSearch();
  const { recentViewed, removeRecentViewed, clearRecentViewed } = useDetail();
  const { watchlist, handleToggleWatchlist, savedWatchlistKeys } = useWatchlist();
  const { handleTabPress } = useNav();
  const searchInputRef = useRef(null);

  const atmosphereColors = [colors.surfaceContainerHigh, colors.background];
  const showLoadingState = searchPhase === 'loading';
  const showResults = searchPhase === 'results' && results.length > 0;
  const showEmptyState = searchPhase === 'empty';
  const showErrorState = searchPhase === 'error';
  const focusSearchInput = useCallback(() => searchInputRef.current?.focus(), []);
  const prevQueryRef = useRef(query);
  const prevPhaseRef = useRef(searchPhase);

  // Auto-scroll to top whenever the search query changes (or a search is
  // submitted) so live Matches / empty states never render off-screen above
  // the viewport when the user was scrolled down into the idle rails.
  useEffect(() => {
    const queryChanged = prevQueryRef.current !== query;
    const phaseChanged = prevPhaseRef.current !== searchPhase;
    prevQueryRef.current = query;
    prevPhaseRef.current = searchPhase;
    if (queryChanged || (phaseChanged && searchPhase !== 'idle')) {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [query, searchPhase]);

  // Re-pressing the Search tab while already on this screen is the "I came here
  // to type" gesture. Arriving from another tab deliberately does not focus:
  // the idle rails are the point of the landing state.
  useEffect(() => {
    if (!searchFocusSignal) return undefined;
    const timer = setTimeout(() => {
      focusSearchInput();
    }, 60);
    return () => clearTimeout(timer);
  }, [searchFocusSignal, focusSearchInput]);

  // Clearing is a prelude to typing again, never an exit — so the ✕ hands the
  // field straight back rather than dropping the user on a dead idle screen.
  const handleClear = useCallback(() => {
    clearSearch();
    focusSearchInput();
  }, [clearSearch, focusSearchInput]);

  const onSubmitSearch = useCallback(
    () => handleSearch(query, navigation),
    [handleSearch, query, navigation],
  );
  const onSelectMatch = useCallback(
    (match) => handleSelectMatch(match, navigation),
    [handleSelectMatch, navigation],
  );
  const onTypeSelect = useCallback(
    (match) => handleTypeSelect(match, navigation),
    [handleTypeSelect, navigation],
  );
  const onSeeAllRail = useCallback(
    (params) => navigation.navigate('RailList', params),
    [navigation],
  );
  const onGoDiscover = useCallback(() => handleTabPress('discover'), [handleTabPress]);
  const onRetrySearch = useCallback(
    () => handleSearch(submittedQuery, navigation),
    [handleSearch, submittedQuery, navigation],
  );

  return (
    <View style={[searchStyles.root, { backgroundColor: colors.background }]}>
      {/*
        Docked. The field used to be the first item of the scroll content, so
        refining a query — the commonest thing anyone does after searching —
        cost a scroll back past the results grid, three rails and a header.
        The gradient resolves to the page background at the dock's lower edge,
        so content scrolling under it has nothing to seam against.
      */}
      <View style={[searchStyles.dock, { paddingTop: insets.top + scale(8) }]}>
        <LinearGradient
          colors={atmosphereColors}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <SearchField
          ref={searchInputRef}
          value={query}
          onChangeText={handleQueryChange}
          onSubmit={onSubmitSearch}
          onClear={handleClear}
          busy={Boolean(loading || typeLoading)}
          busyLabel={loading ? `Searching for ${submittedQuery}` : 'Searching'}
        />
      </View>

      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        contentContainerStyle={[
          searchStyles.scrollContent,
          {
            paddingBottom: insets.bottom + SCROLL_BOTTOM_PAD,
          },
        ]}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={Platform.OS === 'android'}
        overScrollMode="never"
        {...bottomNavScroll}
      >
        <SearchPanel
          value={query}
          recentViewed={recentViewed}
          onPickRecentViewed={onSelectMatch}
          onRemoveRecentViewed={removeRecentViewed}
          onClearRecentViewed={clearRecentViewed}
          hideHistory={searchPhase !== 'idle'}
          typeResults={typeResults}
          typeLoading={typeLoading}
          liveSearchError={liveSearchError}
          onRetryLiveSearch={retryLiveSearch}
          onTypeSelect={onTypeSelect}
          submittedQuery={submittedQuery}
          onToggleWatchlist={handleToggleWatchlist}
          savedWatchlistKeys={savedWatchlistKeys}
          watchlist={watchlist}
          onSeeAllRail={onSeeAllRail}
        />
        {showLoadingState && <SearchResultsLoading query={submittedQuery} />}
        {showResults && (
          <MatchResults
            matches={results}
            onSelect={onSelectMatch}
            onToggleWatchlist={handleToggleWatchlist}
            watchlistIds={savedWatchlistKeys}
          />
        )}
        {showEmptyState && (
          <EmptyState
            variant="empty"
            title={`No results found for '${submittedQuery}'`}
            description="Try checking the spelling, using a shorter title, or browsing Discover."
            primaryAction={{
              label: 'Edit Search',
              icon: 'create-outline',
              onPress: focusSearchInput,
              accessibilityLabel: `Edit search for ${submittedQuery}`,
            }}
            secondaryAction={{
              label: 'Discover',
              onPress: onGoDiscover,
              accessibilityLabel: 'Go to Discover',
            }}
            compact
          />
        )}
        {showErrorState && (
          <EmptyState
            variant={
              searchError?.severity === 'offline'
                ? 'offline'
                : searchError?.severity === 'service'
                  ? 'service'
                  : 'error'
            }
            title={searchError?.title || 'Unable to search right now'}
            description={searchError?.message || 'Please try your search again.'}
            primaryAction={{
              label: 'Try Again',
              icon: 'refresh-outline',
              onPress: onRetrySearch,
              accessibilityLabel: `Retry search for ${submittedQuery}`,
            }}
            secondaryAction={{
              label: 'Edit Search',
              onPress: focusSearchInput,
              accessibilityLabel: `Edit search for ${submittedQuery}`,
            }}
            compact
          />
        )}
      </ScrollView>
      <ScrollToTopButton
        visible={showScrollToTop}
        onPress={scrollToTop}
        bottomNavFixed
      />
    </View>
  );
}

function SearchFullCastScreen({ route }) {
  const navigation = useNavigation();
  const { handlePersonPress } = usePeople();
  const { title, cast, crew } = route.params || {};

  const onBack = useCallback(() => navigation.goBack(), [navigation]);
  const onPersonPress = useCallback(
    (personId, personName, role) => handlePersonPress(personId, personName, role, navigation),
    [handlePersonPress, navigation],
  );

  return (
    <FullCastScreen
      title={title}
      cast={cast}
      crew={crew}
      onBack={onBack}
      onPersonPress={onPersonPress}
    />
  );
}

function SearchRailListScreen({ route }) {
  const navigation = useNavigation();
  const { handleSelectMatch } = useSearch();
  const { watchlist, handleToggleWatchlist, savedWatchlistKeys } = useWatchlist();
  const { railId, title, region = null } = route.params || {};

  const onSelectItem = useCallback(
    (item) => handleSelectMatch(item, navigation),
    [handleSelectMatch, navigation],
  );

  if (!railId) return null;

  const eyebrow =
    railId === PICKED_FOR_YOU_MOVIES_RAIL_ID
      ? 'Movies For You'
      : railId === PICKED_FOR_YOU_TV_RAIL_ID
        ? 'TV For You'
        : isPickedForYouRailId(railId)
          ? 'For You'
          : railId === 'now-playing'
            ? 'In Cinemas'
            : 'Trending';

  return (
    <RailListScreen
      railId={railId}
      title={title}
      region={region}
      eyebrow={eyebrow}
      watchlist={watchlist}
      onSelectItem={onSelectItem}
      onToggleWatchlist={handleToggleWatchlist}
      savedKeys={savedWatchlistKeys}
    />
  );
}

function SearchFilmographyScreen() {
  const navigation = useNavigation();
  const {
    filmographyPerson,
    filmographyResults,
    filmographyRails,
    filmographyLoading,
    handleSelectFilmographyItem,
  } = usePeople();

  const onSelectItem = useCallback(
    (item) => handleSelectFilmographyItem(item, navigation),
    [handleSelectFilmographyItem, navigation],
  );
  const onBack = useCallback(() => navigation.goBack(), [navigation]);

  if (!filmographyPerson) return null;

  return (
    <FilmographyScreen
      personName={filmographyPerson.name}
      role={filmographyPerson.role}
      profileUrl={filmographyPerson.profileUrl}
      total={filmographyPerson.total}
      currentTmdbId={filmographyPerson.currentTmdbId}
      results={filmographyResults}
      rails={filmographyRails}
      onSelectItem={onSelectItem}
      loading={filmographyLoading}
      onBack={onBack}
    />
  );
}

export function SearchStack() {
  const screenOptions = useStackScreenOptions();

  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen name="Search" component={SearchMainScreen} />
      <Stack.Screen name="Detail" component={DetailScreenRoute} />
      <Stack.Screen name="FullCast" component={SearchFullCastScreen} />
      <Stack.Screen name="RailList" component={SearchRailListScreen} />
      <Stack.Screen name="Filmography" component={SearchFilmographyScreen} />
    </Stack.Navigator>
  );
}

const searchStyles = StyleSheet.create({
  root: {
    flex: 1,
  },
  dock: {
    paddingBottom: scale(8),
    paddingHorizontal: GRID_PAD,
    zIndex: 2,
  },
  scrollContent: {
    paddingTop: scale(4),
  },
});
