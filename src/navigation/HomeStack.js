import React, { useCallback } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import { HomeScreen } from '../components/HomeScreen';
import { CollectionsScreen } from '../components/CollectionsScreen';
import { FilmographyScreen } from '../components/FilmographyScreen';
import { FullCastScreen } from '../components/FullCastScreen';
import {
  useSearch,
  useWatchlist,
  usePeople,
  useNav,
} from '../context/domainContexts';
import { useStackScreenOptions } from './useStackScreenOptions';
import { DetailScreenRoute } from './DetailScreenRoute';
const Stack = createNativeStackNavigator();

function HomeScreenRoute() {
  const navigation = useNavigation();
  const { watchlist, userWatchlistCollections, handleToggleWatchlist } = useWatchlist();
  const { handleSelectDiscoverItem } = useSearch();
  const { homeMediaFilter, setHomeMediaFilter, openCollections, homeSpotlightItems } = useNav();

  const onSelectItem = useCallback(
    (item) => handleSelectDiscoverItem(item, navigation),
    [handleSelectDiscoverItem, navigation],
  );

  return (
    <HomeScreen
      watchlist={watchlist}
      collections={userWatchlistCollections}
      spotlight={homeSpotlightItems}
      onSelectItem={onSelectItem}
      onToggleWatchlist={handleToggleWatchlist}
      mediaFilter={homeMediaFilter}
      onMediaFilterChange={setHomeMediaFilter}
      onOpenCollections={openCollections}
    />
  );
}

function CollectionsScreenRoute() {
  const navigation = useNavigation();
  const { handleSelectDiscoverItem } = useSearch();
  const { handleToggleWatchlist, handleSaveWholeCollection, savedWatchlistKeys } = useWatchlist();

  const onSelectItem = useCallback(
    (item) => handleSelectDiscoverItem(item, navigation),
    [handleSelectDiscoverItem, navigation],
  );
  const onBack = useCallback(() => navigation.goBack(), [navigation]);

  return (
    <CollectionsScreen
      onSelectItem={onSelectItem}
      onToggleWatchlist={handleToggleWatchlist}
      onSaveCollection={handleSaveWholeCollection}
      watchlistIds={savedWatchlistKeys}
      onBack={onBack}
    />
  );
}

function FullCastScreenRoute({ route }) {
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

function FilmographyScreenRoute() {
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

export function HomeStack() {
  const screenOptions = useStackScreenOptions();

  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen name="Home" component={HomeScreenRoute} />
      <Stack.Screen name="Collections" component={CollectionsScreenRoute} />
      <Stack.Screen name="Detail" component={DetailScreenRoute} />
      <Stack.Screen name="FullCast" component={FullCastScreenRoute} />
      <Stack.Screen name="Filmography" component={FilmographyScreenRoute} />
    </Stack.Navigator>
  );
}
