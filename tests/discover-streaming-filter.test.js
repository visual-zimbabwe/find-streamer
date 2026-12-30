import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SERVICE_LABELS,
  SERVICE_DEFAULT_REGION,
  isRegionLockedService,
  isServiceAvailableInRegion,
  getProviderIdsForService,
} from '../src/lib/providerAvailability.js';
import { buildDiscoverQueryParams } from '../src/lib/smartFilters.js';

test('providerAvailability: service definitions and provider ID mappings', () => {
  // Exactly 17 streaming services
  assert.equal(Object.keys(SERVICE_LABELS).length, 17);
  assert.equal(SERVICE_LABELS.disney_plus, 'Disney+');
  assert.equal(SERVICE_LABELS.apple_tv_plus, 'Apple TV+');
  assert.equal(SERVICE_LABELS.hulu, 'Hulu');
  assert.equal(SERVICE_LABELS.peacock, 'Peacock');
  assert.equal(SERVICE_LABELS.crunchyroll, 'Crunchyroll');
  assert.equal(SERVICE_LABELS.mubi, 'MUBI');
  assert.equal(SERVICE_LABELS.paramount_plus, 'Paramount+');
  assert.equal(SERVICE_LABELS.cbc_gem, 'CBC Gem');
  assert.equal(SERVICE_LABELS.bbc_iplayer, 'BBC iPlayer');
  assert.equal(SERVICE_LABELS.channel_4, 'Channel 4');
  assert.equal(SERVICE_LABELS.itvx, 'ITVX');
  assert.equal(SERVICE_LABELS.sbs_on_demand, 'SBS On Demand');
  assert.equal(SERVICE_LABELS.abc_iview, 'ABC iview');
  assert.equal(SERVICE_LABELS.kanopy, 'Kanopy');
  assert.equal(SERVICE_LABELS.netflix, 'Netflix');
  assert.equal(SERVICE_LABELS.amazon_prime_video, 'Prime Video');
  assert.equal(SERVICE_LABELS.max, 'Max');

  // Verify provider IDs exist for all 17 services
  for (const key of Object.keys(SERVICE_LABELS)) {
    const ids = getProviderIdsForService(key);
    assert.ok(Array.isArray(ids), `Provider IDs for ${key} must be an array`);
    assert.ok(ids.length > 0, `Provider IDs for ${key} must not be empty`);
  }

  // Check specific notable IDs
  assert.ok(getProviderIdsForService('netflix').includes(8));
  assert.ok(getProviderIdsForService('amazon_prime_video').includes(9));
  assert.ok(getProviderIdsForService('amazon_prime_video').includes(119));
  assert.ok(getProviderIdsForService('disney_plus').includes(337));
  assert.ok(getProviderIdsForService('apple_tv_plus').includes(350));
  assert.ok(getProviderIdsForService('hulu').includes(15));
  assert.ok(getProviderIdsForService('peacock').includes(386));
  assert.ok(getProviderIdsForService('crunchyroll').includes(283));
  assert.ok(getProviderIdsForService('mubi').includes(11));
  assert.ok(getProviderIdsForService('paramount_plus').includes(2303) || getProviderIdsForService('paramount_plus').includes(531));
  assert.deepEqual(getProviderIdsForService('kanopy'), [191]);
});

test('providerAvailability: region-locking and automatic default region resolution', () => {
  // Paramount+ is multi-region (unlocked)
  assert.equal(isRegionLockedService('paramount_plus'), false);
  assert.equal(isServiceAvailableInRegion('paramount_plus', 'US'), true);
  assert.equal(isServiceAvailableInRegion('paramount_plus', 'CA'), true);
  assert.equal(isServiceAvailableInRegion('paramount_plus', 'FR'), true);
  assert.equal(SERVICE_DEFAULT_REGION.paramount_plus, undefined);

  // CBC Gem is locked to CA only
  assert.equal(isRegionLockedService('cbc_gem'), true);
  assert.equal(isServiceAvailableInRegion('cbc_gem', 'CA'), true);
  assert.equal(isServiceAvailableInRegion('cbc_gem', 'US'), false);
  assert.deepEqual(SERVICE_DEFAULT_REGION.cbc_gem, { code: 'CA', label: 'Canada' });

  // BBC iPlayer, Channel 4, ITVX are locked to GB only
  assert.equal(isServiceAvailableInRegion('bbc_iplayer', 'GB'), true);
  assert.equal(isServiceAvailableInRegion('bbc_iplayer', 'US'), false);
  assert.equal(isServiceAvailableInRegion('channel_4', 'GB'), true);
  assert.equal(isServiceAvailableInRegion('channel_4', 'AU'), false);
  assert.equal(isServiceAvailableInRegion('itvx', 'GB'), true);
  assert.equal(isServiceAvailableInRegion('itvx', 'FR'), false);

  // SBS On Demand and ABC iview are locked to AU only
  assert.equal(isServiceAvailableInRegion('sbs_on_demand', 'AU'), true);
  assert.equal(isServiceAvailableInRegion('sbs_on_demand', 'US'), false);
  assert.equal(isServiceAvailableInRegion('abc_iview', 'AU'), true);
  assert.equal(isServiceAvailableInRegion('abc_iview', 'GB'), false);

  // Multi-region services (Netflix, Prime, Max, Kanopy) are available globally
  assert.equal(isRegionLockedService('netflix'), false);
  assert.equal(isServiceAvailableInRegion('netflix', 'US'), true);
  assert.equal(isServiceAvailableInRegion('netflix', 'FR'), true);
  assert.equal(isServiceAvailableInRegion('netflix', 'JP'), true);
  assert.equal(isServiceAvailableInRegion('amazon_prime_video', 'CA'), true);
  assert.equal(isServiceAvailableInRegion('max', 'US'), true);
  assert.equal(isRegionLockedService('kanopy'), false);
  assert.equal(SERVICE_DEFAULT_REGION.kanopy, undefined);
  assert.equal(isServiceAvailableInRegion('kanopy', 'US'), true);
  assert.equal(isServiceAvailableInRegion('kanopy', 'CA'), true);
  assert.equal(isServiceAvailableInRegion('kanopy', 'GB'), true);
  assert.equal(isServiceAvailableInRegion('kanopy', 'AU'), true);
});

test('smartFilters: buildDiscoverQueryParams includes monetization gating and providers', () => {
  // When no streaming filter is active: no provider params are attached
  const queryWithoutStreaming = buildDiscoverQueryParams({
    mediaType: 'movie',
    watchRegion: null,
    watchProviders: [],
  });
  assert.equal(queryWithoutStreaming.params.watch_region, undefined);
  assert.equal(queryWithoutStreaming.params.with_watch_providers, undefined);
  assert.equal(queryWithoutStreaming.params.with_watch_monetization_types, undefined);

  // When streaming filter is active: watch_region, with_watch_providers, and monetization gating are attached
  const queryWithStreaming = buildDiscoverQueryParams({
    mediaType: 'movie',
    watchRegion: 'US',
    watchProviders: [8, 1796],
  });
  assert.equal(queryWithStreaming.params.watch_region, 'US');
  assert.equal(queryWithStreaming.params.with_watch_providers, '8|1796');
  assert.equal(queryWithStreaming.params.with_watch_monetization_types, 'flatrate|free|ads');
});

test('smartFilters: buildDiscoverQueryParams handles Paramount+ US locked query', () => {
  const pplusIds = getProviderIdsForService('paramount_plus');
  const queryParamount = buildDiscoverQueryParams({
    mediaType: 'tv',
    watchRegion: 'US',
    watchProviders: pplusIds,
  });
  assert.equal(queryParamount.params.watch_region, 'US');
  assert.equal(queryParamount.params.with_watch_providers, pplusIds.join('|'));
  assert.equal(queryParamount.params.with_watch_monetization_types, 'flatrate|free|ads');
});

test('smartFilters: buildDiscoverQueryParams handles Kanopy multi-region query', () => {
  const kanopyIds = getProviderIdsForService('kanopy');
  const queryKanopy = buildDiscoverQueryParams({
    mediaType: 'movie',
    watchRegion: 'CA',
    watchProviders: kanopyIds,
  });
  assert.equal(queryKanopy.params.watch_region, 'CA');
  assert.equal(queryKanopy.params.with_watch_providers, '191');
  assert.equal(queryKanopy.params.with_watch_monetization_types, 'flatrate|free|ads');
});

test('DiscoverStreamingSheet supports 1-tap selection with saved defaultCountry and header country chip', () => {
  const sheetSrc = fs.readFileSync(
    new URL('../src/components/DiscoverStreamingSheet.js', import.meta.url),
    'utf8',
  );
  assert.match(sheetSrc, /export function countryCodeToFlag\(/);
  assert.match(sheetSrc, /export function resolveStreamingServiceTap\(/);
  assert.match(sheetSrc, /defaultCountry\s*=\s*null/);
  assert.match(sheetSrc, /countryChip/);
  assert.match(sheetSrc, /handleOpenCountryPicker/);
  for (const key of ['disney_plus', 'apple_tv_plus', 'hulu', 'peacock', 'crunchyroll', 'mubi']) {
    assert.match(sheetSrc, new RegExp(`key:\\s*'${key}'`), `DISCOVER_SERVICES must include ${key}`);
  }
  assert.match(sheetSrc, /\{\s*key:\s*'paramount_plus',\s*label:\s*'Paramount\+'\s*\}/);
});

test('DiscoverScreen implements auto-scroll, active filter pills, bordered Streaming row, no picker autoFocus, and TV-only Airing this week', () => {
  const screenSrc = fs.readFileSync(
    new URL('../src/components/DiscoverScreen.js', import.meta.url),
    'utf8',
  );
  // Auto-scroll to results on Search
  assert.match(screenSrc, /scrollToResults/);
  assert.match(screenSrc, /handleResultsAnchorLayout/);
  assert.match(screenSrc, /onSearch=\{handleSearch\}/);
  // Active filter pill strip with Edit Filters
  assert.match(screenSrc, /ActiveFilterPillStrip/);
  assert.match(screenSrc, /Edit Filters/);
  // Bordered InlinePickerButton for Streaming
  assert.match(screenSrc, /icon="play-circle-outline"/);
  assert.match(screenSrc, /onOpen=\{openStreamingSheet\}/);
  // No autoFocus in SearchablePickerModal
  assert.doesNotMatch(screenSrc, /\bautoFocus\b/);
  // Airing this week gated on TV mediaType
  assert.match(
    screenSrc,
    /filters\.mediaType === 'tv' && \(\s*<TriStateQuickPickChip[\s\S]*?label="Airing this week"/,
  );
});
