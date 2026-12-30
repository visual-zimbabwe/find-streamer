const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  getAwardsCeremonies,
  getTvAwardsCeremonies,
  getCeremonyById,
  getTvCeremonyById,
  getWinnersForCeremony,
  getTvWinnersForCeremony,
  getAllAwardWinners,
  getAllTvAwardWinners,
  getAllHonorsWinners,
  getAwardWinnerItem,
  getTvAwardWinnerItem,
  getAwardsForMovie,
  getAwardsForTv,
  getAwardCeremonyRows,
  getTvAwardCeremonyRows,
  getPrestigeTopWinners,
} = require('../src/lib/awardsCatalog.js');

test('getAwardsCeremonies returns 63 prestigious ceremonies with metadata', () => {
  const ceremonies = getAwardsCeremonies();
  assert.ok(Array.isArray(ceremonies));
  assert.equal(ceremonies.length, 63);

  const cannes = ceremonies.find((c) => c.id === 'cannes');
  assert.ok(cannes);
  assert.equal(cannes.name, 'Festival de Cannes');
  assert.equal(cannes.awardName, "Palme d'Or");
  assert.equal(cannes.country, 'France');
  assert.equal(cannes.wikidataId, 'Q179887');
  assert.ok(cannes.winnersCount > 100);

  const bafta = ceremonies.find((c) => c.id === 'bafta_film');
  assert.ok(bafta);
  assert.equal(bafta.shortName, 'BAFTA Film');
  assert.equal(bafta.founded, 1948);
  assert.ok(bafta.winnersCount >= 70);

  const munich = ceremonies.find((c) => c.id === 'filmfest_munchen');
  assert.ok(munich);
  assert.equal(munich.shortName, 'Filmfest München');
  assert.equal(munich.country, 'Germany');
  assert.ok(munich.winnersCount >= 10);

  const csa = ceremonies.find((c) => c.id === 'canadian_screen_awards');
  assert.ok(csa);
  assert.equal(csa.shortName, 'Canadian Screen');
  assert.equal(csa.country, 'Canada');
  assert.ok(csa.winnersCount >= 40);

  // Verify newly added Global Cinema Honors expansion ceremonies
  const expectedNewIds = [
    'oscars_animated',
    'oscars_documentary',
    'golden_globe_drama',
    'golden_globe_comedy',
    'critics_choice_movie',
    'sag_cast',
    'pga_film',
    'dga_film',
    'bifa_film',
    'lfcc_film',
    'cahiers_du_cinema',
    'kinema_junpo',
    'asian_film_awards',
    'baeksang_film',
    'platino_film',
    'fespaco',
  ];
  for (const id of expectedNewIds) {
    const c = ceremonies.find((x) => x.id === id);
    assert.ok(c, `Missing ceremony: ${id}`);
    assert.ok(c.winnersCount >= 10, `Expected >=10 winners for ${id}, got ${c.winnersCount}`);
    assert.ok(c.wikidataId, `Missing wikidataId for ${id}`);
  }
});

test('getCeremonyById returns correct ceremony and winners', () => {
  const cannes = getCeremonyById('cannes');
  assert.ok(cannes);
  assert.equal(cannes.id, 'cannes');
  assert.ok(Array.isArray(cannes.winners));

  const anora = cannes.winners.find((w) => w.title === 'Anora');
  assert.ok(anora);
  assert.equal(anora.awardYear, '2024');
  assert.equal(anora.position, 1);
  assert.equal(anora.director, 'Sean Baker');
  assert.ok(anora.posterUrl);
  assert.ok(anora.ratingValue > 0);
});

test('getWinnersForCeremony respects limit', () => {
  const allWinners = getWinnersForCeremony('cannes');
  const topFive = getWinnersForCeremony('cannes', 5);
  assert.equal(topFive.length, 5);
  assert.deepEqual(topFive, allWinners.slice(0, 5));
});

test('getAllAwardWinners returns unique winning films with awards history', () => {
  const all = getAllAwardWinners();
  assert.ok(Array.isArray(all));
  assert.ok(all.length >= 1000);

  // Check Parasite (ID 496243)
  const parasite = all.find((m) => m.id === 496243);
  assert.ok(parasite);
  assert.equal(parasite.title, 'Parasite');
  assert.ok(Array.isArray(parasite.awards));
  assert.ok(parasite.awards.length >= 2); // Cannes Palme d'Or + Oscar Best Picture / International
});

test('getAwardWinnerItem and getAwardsForMovie lookup by tmdbId', () => {
  const parasite = getAwardWinnerItem(496243);
  assert.ok(parasite);
  assert.equal(parasite.title, 'Parasite');

  const awards = getAwardsForMovie(496243);
  assert.ok(Array.isArray(awards));
  const hasCannes = awards.some((a) => a.ceremonyId === 'cannes');
  assert.ok(hasCannes);
});

test('getAwardCeremonyRows formats rows compatible with ContentRail', () => {
  const rows = getAwardCeremonyRows();
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, 63);

  const row = rows[0];
  assert.ok(row.category);
  assert.ok(row.category.id.startsWith('award_'));
  assert.ok(row.category.label);
  assert.equal(row.category.isAwardCeremony, true);
  assert.ok(Array.isArray(row.items));
  assert.ok(row.items.length > 0);
  assert.ok(row.items[0].id);
  assert.ok(row.items[0].title);
  assert.ok(row.items[0].posterUrl);
});

test('getPrestigeTopWinners returns multi-award winning titles', () => {
  const top10 = getPrestigeTopWinners(10);
  assert.equal(top10.length, 10);
  // Multi-award winners should have at least 2 awards
  assert.ok(top10[0].awards.length >= 2);
});

test('getTvAwardsCeremonies returns 40 prestigious TV ceremonies with metadata', () => {
  const tvCeremonies = getTvAwardsCeremonies();
  assert.ok(Array.isArray(tvCeremonies));
  assert.equal(tvCeremonies.length, 40);

  const emmyDrama = tvCeremonies.find((c) => c.id === 'emmy_drama');
  assert.ok(emmyDrama);
  assert.equal(emmyDrama.awardName, 'Outstanding Drama Series');
  assert.equal(emmyDrama.mediaType, 'tv');
  assert.ok(emmyDrama.winnersCount >= 25);

  const baeksang = tvCeremonies.find((c) => c.id === 'baeksang_tv_drama');
  assert.ok(baeksang);
  assert.equal(baeksang.country, 'South Korea');
  assert.ok(baeksang.winnersCount >= 15);
});

test('getTvAwardCeremonyRows and getAllTvAwardWinners format TV series with originalLanguageCode', () => {
  const tvRows = getTvAwardCeremonyRows();
  assert.equal(tvRows.length, 40);
  assert.equal(tvRows[0].category.isAwardCeremony, true);
  assert.equal(tvRows[0].category.isTvAwardCeremony, true);
  assert.equal(tvRows[0].items[0].mediaType, 'tv');
  assert.ok(tvRows[0].items[0].originalLanguageCode);

  const allTv = getAllTvAwardWinners();
  assert.ok(allTv.length >= 400);

  const allCombined = getAwardCeremonyRows('all');
  assert.equal(allCombined.length, 103);

  const allHonorsWinners = getAllHonorsWinners();
  assert.equal(allHonorsWinners.length, getAllAwardWinners().length + allTv.length);
});

test('CollectionsScreen surfaces AwardsRailsView via Franchises | Awards segmented toggle defaulting to franchises', () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, '..', 'src', 'components', 'CollectionsScreen.js'),
    'utf8',
  );

  assert.match(src, /import\s+\{\s*AwardsRailsView\s*\}\s+from\s+'\.\/AwardsRailsView'/);
  assert.match(src, /useState\('franchises'\)/);
  assert.match(src, /id:\s*'franchises',\s*label:\s*'Franchises'/);
  assert.match(src, /id:\s*'awards',\s*label:\s*'Awards'/);
  assert.match(src, /activeMode === 'awards'\s*\?\s*\(\s*<AwardsRailsView/);
});

test('AwardsRailsView handleJumpToCeremony resets activeGroup and searchQuery when ceremony is filtered out', () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, '..', 'src', 'components', 'AwardsRailsView.js'),
    'utf8',
  );

  const jumpFnMatch = src.match(
    /const handleJumpToCeremony = useCallback\([\s\S]*?\n\s*\],\n\s*\);/,
  );
  assert.ok(jumpFnMatch, 'handleJumpToCeremony should be defined');
  const jumpFn = jumpFnMatch[0];

  assert.match(jumpFn, /setActiveGroup\('all'\)/);
  assert.match(jumpFn, /setSearchQuery\(''\)/);
  assert.match(jumpFn, /pendingJumpCeremonyIdRef\.current = ceremonyId/);
  assert.match(src, /onScrollToIndexFailed=\{handleScrollToIndexFailed\}/);
});
