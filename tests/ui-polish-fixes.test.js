import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const COMPONENTS_DIR = path.resolve(process.cwd(), 'src/components');

function readComponent(name) {
  return fs.readFileSync(path.join(COMPONENTS_DIR, name), 'utf8');
}

function loadFormatAppVersionLabel() {
  const src = readComponent('SettingsView.js');
  const match = src.match(/export function formatAppVersionLabel\([\s\S]*?return build \?[^\n]+\n\}/);
  assert.ok(match, 'formatAppVersionLabel must be exported from SettingsView.js');
  const fnSource = match[0].replace(/^export /, '');
  const sandbox = {};
  vm.runInNewContext(`${fnSource}; this.fn = formatAppVersionLabel;`, sandbox);
  return sandbox.fn;
}

// 1. Android Segmented Control Truncation
test('Segmented filter controls prevent Android bold ANY->AN truncation', () => {
  const controls = [
    'YearFilterControl.js',
    'RuntimeFilterControl.js',
    'TvStatusFilterControl.js',
    'SeasonsFilterControl.js',
  ];

  for (const file of controls) {
    const src = readComponent(file);
    assert.match(src, /hugLabel/, `${file} should use hugLabel to prevent Android glyph clipping`);
    assert.match(src, /numberOfLines=\{1\}/, `${file} should set numberOfLines={1} on mode labels`);
    assert.match(
      src,
      /includeFontPadding:\s*false/,
      `${file} should set includeFontPadding: false on mode text`,
    );
    assert.match(src, /minWidth:\s*scale\(40\)/, `${file} should enforce minWidth on modeBtn`);
  }
});

// 2. Android Safe-Area Scrims & Bottom Sheet Insets
test('Discover and Settings render a top safe-area scrim over scrolled content', () => {
  for (const file of ['DiscoverScreen.js', 'SettingsView.js']) {
    const src = readComponent(file);
    assert.match(src, /styles\.topSafeScrim/, `${file} should render topSafeScrim`);
    assert.match(
      src,
      /height:\s*insets\.top \+ scale\(16\)/,
      `${file} topSafeScrim should cover insets.top + feather`,
    );
    assert.match(src, /pointerEvents="none"/, `${file} topSafeScrim must not intercept touches`);
  }
});

test('Bottom sheets and picker modals reserve bottom safe-area insets for Android nav bar', () => {
  const stackSrc = readComponent('StackBottomSheet.js');
  assert.match(
    stackSrc,
    /isScrollable\s*\?\s*animatedKeyboardInset\.interpolate/,
    'StackBottomSheet should apply effectiveBottomInset paddingBottom on scrollable contentWrap',
  );

  const hubSrc = readComponent('HomeFilterSheets.js');
  assert.match(hubSrc, /useSafeAreaInsets/, 'HomeFilterSheets should read safe-area insets');
  assert.match(
    hubSrc,
    /paddingBottom:\s*Math\.max\(12,\s*insets\.bottom\)/,
    'HomeFiltersHubSheet should apply insets.bottom padding',
  );

  const discoverSrc = readComponent('DiscoverScreen.js');
  assert.match(
    discoverSrc,
    /Math\.max\(insets\.bottom \|\| 0,\s*Platform\.OS === 'android' \? 48 : 0\) \+ 16/,
    'SearchablePickerModal should enforce Android bottom nav bar clearance',
  );
});

// 3. Movie & TV Detail / Tab / Copy Polish
test('Movie Detail runtime, Where to Watch pills, and Cast SEE ALL buttons stay single-line', () => {
  const resultSrc = readComponent('ResultView.js');
  assert.match(resultSrc, /metaItemNoWrap:\s*\{\s*flexShrink:\s*0/, 'ResultView runtime should have flexShrink: 0');
  assert.match(
    resultSrc,
    /styles\.metaItemNoWrap,\s*typography\.labelSm\]\}\s*numberOfLines=\{1\}/,
    'ResultView runtime Text should set numberOfLines={1}',
  );

  const whereSrc = readComponent('WhereToWatchSection.js');
  assert.match(
    whereSrc,
    /filterChip:\s*\{[\s\S]*?flexShrink:\s*0/,
    'WhereToWatchSection filterChip should have flexShrink: 0',
  );
  assert.match(
    whereSrc,
    /filterChipText:\s*\{[\s\S]*?flexShrink:\s*0/,
    'WhereToWatchSection filterChipText should have flexShrink: 0',
  );
  assert.match(
    whereSrc,
    /<Text\s+numberOfLines=\{1\}\s+style=\{\[\s*styles\.filterChipText/,
    'WhereToWatchSection All · N pill text should set numberOfLines={1}',
  );

  const headerSrc = readComponent('ProgrammeSectionHeader.js');
  assert.match(
    headerSrc,
    /actionButton:\s*\{[\s\S]*?flexShrink:\s*0/,
    'ProgrammeSectionHeader actionButton should have flexShrink: 0',
  );
  assert.match(
    headerSrc,
    /actionText:\s*\{[\s\S]*?flexShrink:\s*0/,
    'ProgrammeSectionHeader actionText should have flexShrink: 0',
  );
  assert.match(
    headerSrc,
    /<Text\s+numberOfLines=\{1\}\s+style=\{\[\s*typography\.labelSm,\s*styles\.actionText/,
    'ProgrammeSectionHeader SEE ALL action text should set numberOfLines={1}',
  );
});

test('Detail sticky header fades in early and tab bar prevents underline orphan & right-edge clipping', () => {
  const resultSrc = readComponent('ResultView.js');
  assert.match(
    resultSrc,
    /inputRange:\s*\[HERO_HEIGHT \* 0\.35,\s*HERO_HEIGHT \* 0\.58\]/,
    'stickyBackdropOpacity should fade in early (0.35–0.58 of HERO_HEIGHT)',
  );
  assert.match(
    resultSrc,
    /tabBarContainer:\s*\{[\s\S]*?overflow:\s*'hidden'/,
    'tabBarContainer should clip overflow cleanly',
  );
  assert.doesNotMatch(
    resultSrc,
    /tabUnderline:\s*\{[^}]*position:\s*'absolute'/,
    'tabUnderline should be in-flow beneath text so it cannot orphan below sticky header',
  );
  assert.match(
    resultSrc,
    /\{hugLabel\(tab\.label\)\}/,
    'Detail tab labels should use hugLabel to prevent clipping',
  );
  assert.match(resultSrc, /tabBarRightFade/, 'Detail tab bar should render a subtle right-edge fade');
});

test('Discover SORT, Awards pills, and Share Card prevent edge/bottom clipping', () => {
  const discoverSrc = readComponent('DiscoverScreen.js');
  assert.match(discoverSrc, /\{hugLabel\(opt\.label\)\}/, 'Discover SORT chips should use hugLabel');
  assert.match(discoverSrc, /hScrollRightFade/, 'Discover SORT bar should include right-edge fade');

  const awardsSrc = readComponent('AwardsRailsView.js');
  assert.match(awardsSrc, /\{hugLabel\(group\.label\)\}/, 'Awards pills should use hugLabel');
  assert.match(awardsSrc, /pillsRightFade/, 'Awards pill bar should include right-edge fade');

  const shareCardSrc = readComponent('ShareCard.js');
  assert.match(shareCardSrc, /paddingBottom:\s*22/, 'ShareCard content should have extra bottom padding');
  assert.match(
    shareCardSrc,
    /tagLine:\s*\{[\s\S]*?includeFontPadding:\s*false/,
    'ShareCard tagLine should disable Android font padding',
  );

  const shareSheetSrc = readComponent('ShareOptionsSheet.js');
  assert.match(
    shareSheetSrc,
    /previewAreaHeight - 12/,
    'ShareOptionsSheet previewScale should include vertical safety buffer',
  );
});

// 4. Memory Footprint Caps
test('Card image components use appropriately downsized TMDB renditions and clean WebView teardown', () => {
  const discoverSrc = readComponent('DiscoverScreen.js');
  assert.doesNotMatch(discoverSrc, /posterSize="w780"/, 'Discover grid cards should not request w780');
  assert.match(discoverSrc, /posterSize="w500"/, 'Discover grid cards should request w500');

  const railSrc = readComponent('ContentRail.js');
  assert.match(railSrc, /posterSize="w342"/, 'ContentRail cards should request w342');

  const titleRailSrc = readComponent('TitleRailCard.js');
  assert.match(
    titleRailSrc,
    /tmdbImageAtSize\(item\.posterUrl,\s*'w342'\)/,
    'TitleRailCard should downsize posters to w342',
  );

  const personCardSrc = readComponent('PersonCard.js');
  assert.match(
    personCardSrc,
    /tmdbProfileUrl\(person\.profileUrl,\s*'avatar'\)/,
    'PersonCard should use w185 avatar rendition',
  );

  const mediaArtworkSrc = readComponent('MediaArtwork.js');
  assert.match(
    mediaArtworkSrc,
    /export function clearArtworkMemoryCache\(/,
    'MediaArtwork should expose clearArtworkMemoryCache helper',
  );
  assert.match(mediaArtworkSrc, /allowDownscaling/, 'MediaArtwork should keep allowDownscaling');
  assert.match(mediaArtworkSrc, /recyclingKey=\{uri\}/, 'MediaArtwork should keep recyclingKey');

  const resultSrc = readComponent('ResultView.js');
  assert.match(
    resultSrc,
    /\{trailerVisible \? \(\s*<TrailerModal/,
    'ResultView should only mount TrailerModal when trailerVisible is true',
  );

  const trailerSrc = readComponent('TrailerModal.js');
  assert.match(trailerSrc, /stopLoading\?\.\(\)/, 'TrailerModal should stopLoading on close/unmount');
  assert.match(trailerSrc, /cacheEnabled=\{false\}/, 'TrailerModal WebView should disable cache accumulation');
});

// 5. Quick Polish Wins
test('Settings footer formats version & build dynamically instead of hardcoded v2.4.1 (Build 882)', () => {
  const settingsSrc = readComponent('SettingsView.js');
  assert.doesNotMatch(
    settingsSrc,
    /v2\.4\.1|Build 882/,
    'SettingsView must not contain hardcoded version 2.4.1 / Build 882',
  );
  assert.match(settingsSrc, /expo-constants/, 'SettingsView should read version from expo-constants');

  const formatAppVersionLabel = loadFormatAppVersionLabel();
  assert.equal(
    formatAppVersionLabel({ nativeAppVersion: '1.0.5', nativeBuildVersion: '6' }),
    'Trova v1.0.5 (Build 6)',
  );
  assert.equal(
    formatAppVersionLabel({ configVersion: '1.0.0', configBuildVersion: 12 }),
    'Trova v1.0.0 (Build 12)',
  );
  assert.equal(
    formatAppVersionLabel({ configVersion: '1.0.0' }),
    'Trova v1.0.0',
  );
});

test('Discover SHOWS ADVANCED subtitle hides runtime when mediaType is tv', () => {
  const discoverSrc = readComponent('DiscoverScreen.js');
  assert.match(
    discoverSrc,
    /vm\.filters\.mediaType === 'tv'\s*\?\s*'Release year, sort order'\s*:\s*'Release year, runtime, sort order'/,
    'Discover SHOWS ADVANCED subtitle should omit runtime',
  );
  assert.match(
    discoverSrc,
    /vm\.filters\.mediaType === 'tv'\s*\?\s*'Year or sort customized'\s*:\s*'Year, runtime, or sort customized'/,
    'Discover SHOWS active ADVANCED subtitle should omit runtime',
  );
});

test('AwardsRailsView pluralizes 1 Laureate vs N Laureates correctly', () => {
  const awardsSrc = readComponent('AwardsRailsView.js');
  assert.match(
    awardsSrc,
    /row\.items\.length === 1 \? 'Laureate' : 'Laureates'/,
    'AwardsRailsView should use singular Laureate when count is 1',
  );
});
