import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateAndNormalizeConfig } from '../config/store';
import { computeLivePanelRects, LIVES_TOOLBAR_HEIGHT } from '../main/live-layout';
import { BOTTOM_BAR_HEIGHT, PANEL_HEADER_HEIGHT, TOP_BAR_HEIGHT } from '../main/layout';
import {
  buildLiveChannelId,
  filterLiveChannelsByEnabledGames,
  GAMES_WITH_LIVE_DISCOVERY,
  isAllowedLiveExternalUrl,
  LIVE_LOW_QUALITY_CHANNEL,
  LIVES_ISOLATED_PROFILE_KEY,
  LIVES_PARTITION,
  parseInterceptableLiveChannelUrl,
  parseLiveChannelInput,
  parseMisterFcLiveState,
  parsePokeAwayPartnersPayload,
  resolveEnabledLiveGameIds,
  selectTargetLiveChannels,
  type LiveChannel, parseChannelPoints, shouldBlockLiveEcoRequest, sortByChannelPoints,
} from '../shared/lives';
import { READ_POINTS_JS } from '../main/live-scripts';

describe('parseLiveChannelInput', () => {
  it('parses full Twitch and Kick URLs cleanly', () => {
    assert.deepEqual(parseLiveChannelInput('https://www.twitch.tv/Gaules'), {
      platform: 'twitch',
      slug: 'Gaules',
      url: 'https://www.twitch.tv/Gaules',
    });
    assert.deepEqual(parseLiveChannelInput('kick.com/yuri-kc'), {
      platform: 'kick',
      slug: 'yuri-kc',
      url: 'https://kick.com/yuri-kc',
    });
  });

  it('parses bare channel names using fallback platform', () => {
    assert.deepEqual(parseLiveChannelInput('@muke', 'kick'), {
      platform: 'kick',
      slug: 'muke',
      url: 'https://kick.com/muke',
    });
    assert.equal(parseLiveChannelInput('https://evil.example.com/foo'), null);
    assert.equal(parseLiveChannelInput('javascript:alert(1)'), null);
  });

  it('builds canonical channel IDs case-insensitively', () => {
    assert.equal(buildLiveChannelId('twitch', 'Gaules'), 'twitch:gaules');
    assert.equal(buildLiveChannelId('kick', 'Yuri-KC'), 'kick:yuri-kc');
  });

  it('intercepts only direct Twitch/Kick channel links and ignores OAuth/login/VOD links', () => {
    assert.deepEqual(parseInterceptableLiveChannelUrl('https://www.twitch.tv/kennzy'), {
      platform: 'twitch',
      slug: 'kennzy',
      url: 'https://www.twitch.tv/kennzy',
    });
    assert.deepEqual(parseInterceptableLiveChannelUrl('https://kick.com/muke'), {
      platform: 'kick',
      slug: 'muke',
      url: 'https://kick.com/muke',
    });
    assert.equal(
      parseInterceptableLiveChannelUrl('https://id.twitch.tv/oauth2/authorize?client_id=123'),
      null,
    );
    assert.equal(
      parseInterceptableLiveChannelUrl('https://id.kick.com/oauth/authorize?client_id=123'),
      null,
    );
    assert.equal(parseInterceptableLiveChannelUrl('https://www.twitch.tv/login'), null);
    assert.equal(parseInterceptableLiveChannelUrl('https://www.twitch.tv/videos/12345'), null);
    assert.equal(parseInterceptableLiveChannelUrl('https://pokeidle.io/app'), null);
  });
});

describe('computeLivePanelRects', () => {
  const topOffset = TOP_BAR_HEIGHT + LIVES_TOOLBAR_HEIGHT;

  it('returns empty rects in hidden mode unless a channel is focused', () => {
    const hiddenRects = computeLivePanelRects({
      width: 1600,
      height: 960,
      topOffset,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      channelIds: ['twitch:kennzy', 'kick:muke'],
      layoutMode: 'hidden',
      focusedChannelId: null,
    });
    assert.equal(hiddenRects.length, 0);

    const focusedRects = computeLivePanelRects({
      width: 1600,
      height: 960,
      topOffset,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      channelIds: ['twitch:kennzy', 'kick:muke'],
      layoutMode: 'hidden',
      focusedChannelId: 'kick:muke',
    });
    assert.equal(focusedRects.length, 1);
    assert.equal(focusedRects[0].width, 1600);
    assert.equal(focusedRects[0].height, 960 - topOffset);
  });

  it('tucks compact mini tiles into the bottom-right corner in mini mode', () => {
    const rects = computeLivePanelRects({
      width: 1600,
      height: 960,
      topOffset,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      channelIds: ['twitch:kennzy', 'kick:muke'],
      layoutMode: 'mini',
      focusedChannelId: null,
    });

    assert.equal(rects.length, 2);
    for (const rect of rects) {
      assert.ok(rect.width <= 340);
      assert.ok(rect.height <= 220);
      assert.ok(rect.x > 800, `expected bottom-right corner x (${rect.x}) > 800`);
      assert.ok(rect.y > 600, `expected bottom-right corner y (${rect.y}) > 600`);
      assert.ok(rect.x + rect.width <= 1600);
      assert.ok(rect.y + rect.height <= 960);
    }

    const withBottom = computeLivePanelRects({
      width: 1600,
      height: 960,
      topOffset,
      bottomOffset: BOTTOM_BAR_HEIGHT,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      channelIds: ['twitch:kennzy', 'kick:muke'],
      layoutMode: 'mini',
      focusedChannelId: null,
    });
    for (const rect of withBottom) {
      assert.ok(rect.y + rect.height <= 960 - BOTTOM_BAR_HEIGHT);
    }
  });

  it('renders up to 6 non-overlapping tiles in mini and grid modes', () => {
    const ids = ['twitch:a', 'twitch:b', 'kick:c', 'twitch:d', 'kick:e', 'twitch:f'];
    for (const layoutMode of ['mini', 'grid'] as const) {
      const rects = computeLivePanelRects({
        width: 1600,
        height: 960,
        topOffset,
        panelHeaderHeight: PANEL_HEADER_HEIGHT,
        channelIds: ids,
        layoutMode,
        focusedChannelId: null,
      });

      assert.equal(rects.length, 6);
      for (const rect of rects) {
        assert.ok(rect.x >= 0 && rect.y >= topOffset);
        assert.ok(rect.x + rect.width <= 1600);
        assert.ok(rect.y + rect.height <= 960);
      }
    }
  });

  it('allows up to 12 maxOpenStreams and defaults out-of-range values to 2 in config normalization', () => {
    const allowedCfg = validateAndNormalizeConfig({
      version: 1,
      activeGameId: 'pokeidle',
      globalMuted: false,
      profiles: [{ id: 'profile-1', label: 'P1', partition: 'persist:profile-1' }],
      games: [
        {
          id: 'pokeidle',
          name: 'PokeIdle',
          url: 'https://pokeidle.io/',
          profileIds: ['profile-1'],
          layoutMode: 'single-full',
        },
      ],
      lives: {
        layoutMode: 'mini',
        muteByDefault: true,
        maxOpenStreams: 12,
        pinnedChannels: [],
      },
    });
    assert.equal(allowedCfg.lives?.maxOpenStreams, 12);

    const overflowCfg = validateAndNormalizeConfig({
      version: 1,
      activeGameId: 'pokeidle',
      globalMuted: false,
      profiles: [{ id: 'profile-1', label: 'P1', partition: 'persist:profile-1' }],
      games: [
        {
          id: 'pokeidle',
          name: 'PokeIdle',
          url: 'https://pokeidle.io/',
          profileIds: ['profile-1'],
          layoutMode: 'single-full',
        },
      ],
      lives: {
        layoutMode: 'mini',
        muteByDefault: true,
        maxOpenStreams: 24,
        pinnedChannels: [],
      },
    });
    assert.equal(overflowCfg.lives?.maxOpenStreams, 2);

    const withLives = (lives: object) =>
      validateAndNormalizeConfig({ ...overflowCfg, lives: { ...overflowCfg.lives, ...lives } }).lives?.maxOpenStreams;
    assert.equal(withLives({ maxOpenStreams: 6 }), 2, 'the old default moves to the new one');
    assert.equal(withLives({ maxOpenStreams: 6, maxOpenStreamsChosen: true }), 6, 'a picked number stays');
  });
});

describe('config store lives support', () => {
  it('reserves persist:lives partition away from game profiles and maps legacy pocket mode to mini', () => {
    const cfg = validateAndNormalizeConfig({
      version: 1,
      activeGameId: 'pokeidle',
      globalMuted: false,
      profiles: [
        { id: 'profile-1', label: 'P1', partition: LIVES_PARTITION },
      ],
      games: [
        {
          id: 'pokeidle',
          name: 'PokeIdle',
          url: 'https://pokeidle.io/',
          profileIds: ['profile-1'],
          layoutMode: 'single-full',
        },
      ],
      lives: {
        layoutMode: 'pocket',
        muteByDefault: true,
        lowQualityTwitch: true,
        maxOpenStreams: 6,
        pinnedChannels: [
          { platform: 'twitch', slug: 'Gaules', name: 'Gaules' },
          { platform: 'twitch', slug: 'gaules' }, // duplicate
          { platform: 'kick', slug: 'yuri-kc' },
        ],
      },
    });

    assert.notEqual(cfg.profiles[0].partition, LIVES_PARTITION);
    assert.equal(cfg.lives?.layoutMode, 'mini');
    assert.equal(cfg.lives?.lowQualityTwitch, true);
    assert.equal(cfg.lives?.maxOpenStreams, 2);
    assert.equal(cfg.lives?.sessionProfileId, 'profile-1');
    assert.equal(cfg.lives?.pinnedChannels.length, 2);
  });

  it('preserves explicit isolated session (null) and falls back when a profile is deleted', () => {
    const isolatedCfg = validateAndNormalizeConfig({
      version: 1,
      activeGameId: 'pokeidle',
      globalMuted: false,
      profiles: [{ id: 'profile-1', label: 'P1', partition: 'persist:profile-1' }],
      games: [
        {
          id: 'pokeidle',
          name: 'PokeIdle',
          url: 'https://pokeidle.io/',
          profileIds: ['profile-1'],
          layoutMode: 'single-full',
        },
      ],
      lives: {
        layoutMode: 'hidden',
        muteByDefault: true,
        maxOpenStreams: 4,
        sessionProfileId: null,
        pinnedChannels: [],
      },
    });
    assert.equal(isolatedCfg.lives?.sessionProfileId, null);

    const staleCfg = validateAndNormalizeConfig({
      ...isolatedCfg,
      lives: {
        ...isolatedCfg.lives,
        sessionProfileId: 'deleted-profile',
      },
    });
    assert.equal(staleCfg.lives?.sessionProfileId, 'profile-1');
  });

  it('validates external live URLs strictly to Twitch/Kick HTTP(S)', () => {
    assert.equal(isAllowedLiveExternalUrl('https://www.twitch.tv/kennzy'), true);
    assert.equal(isAllowedLiveExternalUrl('https://kick.com/muke'), true);
    assert.equal(isAllowedLiveExternalUrl('https://evil.example.com/twitch.tv'), false);
    assert.equal(isAllowedLiveExternalUrl('file:///etc/passwd'), false);
    assert.equal(isAllowedLiveExternalUrl('javascript:alert(1)'), false);
  });

  it('prioritizes authenticated platforms and balances Twitch + Kick without viewer starvation', () => {
    const mk = (
      platform: 'twitch' | 'kick',
      slug: string,
      gameId: string,
      viewers: number,
    ): LiveChannel => ({
      id: `${platform}:${slug}`,
      platform,
      slug,
      name: slug,
      url: platform === 'twitch' ? `https://www.twitch.tv/${slug}` : `https://kick.com/${slug}`,
      gameIds: [gameId],
      live: true,
      viewers,
      pinned: false,
      source: 'auto',
      updatedAt: 1,
    });

    const candidates: LiveChannel[] = [
      mk('kick', 'axt', 'pokeidle', 8000),
      mk('kick', 'biscoitao', 'pokeidle', 7500),
      mk('kick', 'yoda', 'pokeidle', 7000),
      mk('kick', 'yetz', 'pokeidle', 5000),
      mk('twitch', 'kennzy', 'pokeidle', 1600),
      mk('twitch', 'rodil', 'pokeidle', 1200),
      mk('kick', 'muke', 'farmricochet', 50),
      mk('twitch', 'mabiquacks', 'farmricochet', 7),
    ];

    // Case 1: Only Twitch authenticated -> opens Twitch lives across both games, never forces Kick login
    const twitchOnly = selectTargetLiveChannels(
      candidates,
      { twitch: 'authenticated', kick: 'anonymous' },
      4,
    );
    assert.deepEqual(
      twitchOnly.selected.map((c) => c.id),
      ['twitch:kennzy', 'twitch:mabiquacks', 'twitch:rodil'],
    );
    assert.deepEqual(twitchOnly.skippedUnauthenticatedPlatforms, ['kick']);

    // Case 2: Both platforms authenticated across all 3 games -> fills all 6 (game × platform) pairs!
    const withUoIdle: LiveChannel[] = [
      ...candidates,
      mk('twitch', 'uo_t1', 'uoidle', 30),
      mk('kick', 'uo_k1', 'uoidle', 20),
    ];
    const allSix = selectTargetLiveChannels(
      withUoIdle,
      { twitch: 'authenticated', kick: 'authenticated' },
      6,
    );
    assert.equal(allSix.selected.length, 6);
    assert.equal(allSix.selected.filter((c) => c.platform === 'twitch').length, 3);
    assert.equal(allSix.selected.filter((c) => c.platform === 'kick').length, 3);
    assert.ok(allSix.selected.some((c) => c.id === 'twitch:kennzy'));
    assert.ok(allSix.selected.some((c) => c.id === 'kick:axt'));
    assert.ok(allSix.selected.some((c) => c.id === 'twitch:mabiquacks'));
    assert.ok(allSix.selected.some((c) => c.id === 'kick:muke'));
    assert.ok(allSix.selected.some((c) => c.id === 'twitch:uo_t1'));
    assert.ok(allSix.selected.some((c) => c.id === 'kick:uo_k1'));
    assert.deepEqual(allSix.skippedUnauthenticatedPlatforms, []);
  });

  it('parses Poke Away and MisterFC partner payloads cleanly and registers all 6 live-discovery games', () => {
    for (const gid of ['pokeidle', 'farmricochet', 'uoidle', 'pokeaway', 'misterfc', 'mineidle']) {
      assert.ok(GAMES_WITH_LIVE_DISCOVERY.has(gid), `${gid} should support live discovery`);
    }

    const pokeAwayEntries = parsePokeAwayPartnersPayload(
      JSON.stringify({
        partners: [
          {
            provider: 'twitch',
            broadcasterId: '123',
            displayName: 'Bergol',
            channelUrl: 'https://www.twitch.tv/bergolbola',
            status: 'online',
          },
          {
            provider: 'kick',
            broadcasterId: '456',
            displayName: 'StreamerKick',
            channelUrl: 'https://kick.com/streamer-kick',
            status: 'offline',
          },
          {
            provider: 'twitch',
            broadcasterId: '789',
            displayName: 'Invalid',
            channelUrl: 'https://kick.com/wrong-provider',
            status: 'online',
          },
        ],
      }),
    );
    assert.equal(pokeAwayEntries.length, 2);
    assert.deepEqual(pokeAwayEntries[0], {
      platform: 'twitch',
      slug: 'bergolbola',
      name: 'Bergol',
      url: 'https://www.twitch.tv/bergolbola',
      gameId: 'pokeaway',
      live: true,
      viewers: undefined,
      rewardsReady: true,
    });
    assert.equal(pokeAwayEntries[1]?.platform, 'kick');
    assert.equal(pokeAwayEntries[1]?.live, false);

    const misterFc = parseMisterFcLiveState({
      ligado: true,
      parceiros: [
        { login: 'botr0x', nome: 'Botr0x', aoVivo: true, espectadores: 84 },
        { login: 'offline_dev', nome: 'OfflineDev', aoVivo: false },
      ],
    });
    assert.equal(misterFc.enabled, true);
    assert.equal(misterFc.entries.length, 2);
    assert.deepEqual(misterFc.entries[0], {
      platform: 'twitch',
      slug: 'botr0x',
      name: 'Botr0x',
      url: 'https://www.twitch.tv/botr0x',
      gameId: 'misterfc',
      live: true,
      viewers: 84,
      rewardsReady: true,
    });
    assert.equal(misterFc.entries[1]?.live, false);
  });

  it('persists and resolves per-profile enabled live games cleanly and filters channels', () => {
    const cfg = validateAndNormalizeConfig({
      version: 1,
      activeGameId: 'pokeidle',
      globalMuted: false,
      profiles: [
        { id: 'profile-1', label: 'P1', partition: 'persist:profile-1' },
        { id: 'profile-2', label: 'P2', partition: 'persist:profile-2' },
      ],
      games: [
        { id: 'pokeidle', name: 'PokeIdle', url: 'https://pokeidle.io/', profileIds: ['profile-1'], layoutMode: 'single-full' },
        { id: 'uoidle', name: 'UOIdle', url: 'https://uoidle.com/', profileIds: ['profile-1'], layoutMode: 'single-full' },
        { id: 'misterfc', name: 'MisterFC', url: 'https://misterfc.io/', profileIds: ['profile-1'], layoutMode: 'single-full' },
      ],
      lives: {
        layoutMode: 'mini',
        muteByDefault: true,
        maxOpenStreams: 6,
        sessionProfileId: 'profile-1',
        pinnedChannels: [],
        enabledGamesByProfile: {
          'profile-1': ['pokeidle', 'misterfc', 'invalid-game', 'pokeidle'],
          [LIVES_ISOLATED_PROFILE_KEY]: ['uoidle'],
          'deleted-profile': ['pokeidle'],
        },
      },
    });

    assert.deepEqual(cfg.lives?.enabledGamesByProfile, {
      'profile-1': ['pokeidle', 'misterfc'],
      [LIVES_ISOLATED_PROFILE_KEY]: ['uoidle'],
    });

    const supported = ['pokeidle', 'uoidle', 'misterfc'];
    assert.deepEqual(
      resolveEnabledLiveGameIds(cfg.lives?.enabledGamesByProfile, 'profile-1', supported),
      ['pokeidle', 'misterfc'],
    );
    // Unconfigured profile-2 defaults to all supported games
    assert.deepEqual(
      resolveEnabledLiveGameIds(cfg.lives?.enabledGamesByProfile, 'profile-2', supported),
      ['pokeidle', 'uoidle', 'misterfc'],
    );
    assert.deepEqual(
      resolveEnabledLiveGameIds(cfg.lives?.enabledGamesByProfile, null, supported),
      ['uoidle'],
    );

    const channels: LiveChannel[] = [
      { id: 'twitch:a', platform: 'twitch', slug: 'a', name: 'A', url: 'https://www.twitch.tv/a', gameIds: ['pokeidle'], live: true, pinned: false, source: 'auto', updatedAt: 1 },
      { id: 'kick:b', platform: 'kick', slug: 'b', name: 'B', url: 'https://kick.com/b', gameIds: ['uoidle'], live: true, pinned: false, source: 'auto', updatedAt: 1 },
      { id: 'twitch:c', platform: 'twitch', slug: 'c', name: 'C', url: 'https://www.twitch.tv/c', gameIds: ['misterfc'], live: true, pinned: false, source: 'auto', updatedAt: 1 },
    ];
    assert.deepEqual(
      filterLiveChannelsByEnabledGames(channels, ['pokeidle', 'misterfc']).map((c) => c.slug),
      ['a', 'c'],
    );
    assert.deepEqual(filterLiveChannelsByEnabledGames(channels, []), []);
  });
});

describe('lighter lives and channel points', () => {
  it('blocks tracker and widget frames but keeps the player, the login checks and the video ads', () => {
    const frame = (url: string): boolean => shouldBlockLiveEcoRequest(url, 'subFrame');
    assert.equal(frame('https://s.amazon-adsystem.com/iu3'), true);
    assert.equal(frame('https://supervisor.ext-twitch.tv/x'), true);
    assert.equal(frame('https://www.twitch.tv/x'), false);
    assert.equal(frame('https://challenges.cloudflare.com/x'), false);
    assert.equal(frame('https://imasdk.googleapis.com/js/core/bridge.html'), false);
    assert.equal(shouldBlockLiveEcoRequest('https://k.twitchcdn.net/149e9513/fp?x=1', 'subFrame'), false);
    assert.equal(frame('about:blank'), false);
    assert.equal(shouldBlockLiveEcoRequest('https://s.amazon-adsystem.com/iu3', 'script'), false);
  });

  it('reads balances the way Twitch and Kick write them', () => {
    const cases: Array<[string, number | null]> = [
      ['12.345', 12345], ['12,345', 12345], ['980', 980], ['1.2K', 1200], ['1,2 mil', 1200], ['3,4 mi', 3_400_000], ['1\u00a0234', 1234], ['', null], ['sem saldo', null],
    ];
    for (const [text, expected] of cases) assert.equal(parseChannelPoints(text), expected, text);
  });

  it('reads the exact Twitch balance behind the rolling digits, or nothing', () => {
    const read = (fiber: unknown): unknown => {
      const digits = { textContent: '0', ...(fiber ? { __reactFiber$abc: fiber } : {}) };
      const summary = { querySelector: () => digits };
      return new Function('document', `return ${READ_POINTS_JS}`)({ querySelector: (css: string) => (css.includes('community-points-summary') ? summary : null) });
    };
    assert.equal(read({ memoizedProps: {}, return: { memoizedProps: { balance: 12345 }, return: null } }), '12345');
    assert.equal(read({ memoizedProps: {}, return: null }), null);
    assert.equal(read(null), null);
  });

  it('opens first the live channels where the account has more points', () => {
    const order = sortByChannelPoints([{ id: 'twitch:a' }, { id: 'kick:b' }, { id: 'twitch:c' }, { id: 'kick:d' }], { 'twitch:c': 900, 'kick:b': 50 });
    assert.deepEqual(order.map((c) => c.id), ['twitch:c', 'kick:b', 'twitch:a', 'kick:d']);
  });

  it('keeps valid balances in the saved config and drops junk', () => {
    const base = validateAndNormalizeConfig({});
    const { lives } = validateAndNormalizeConfig({
      ...base,
      lives: { ...base.lives, pointsByProfile: { 'profile-1': { 'kick:b': 50, 'x:y': 1, 'twitch:c': 'a' }, ghost: { 'kick:b': 1 } } },
    });
    assert.deepEqual(lives?.pointsByProfile, { 'profile-1': { 'kick:b': 50 } });
  });

  it('asks for the low quality under the same name on both sides', () => {
    const preload = fs.readFileSync(path.join(__dirname, '../preload/live.js'), 'utf8');
    assert.ok(preload.includes(`sendSync('${LIVE_LOW_QUALITY_CHANNEL}')`));
  });

  it('keeps the other accounts with streams of their own, up to twelve each', () => {
    const base = validateAndNormalizeConfig({});
    const ids = base.profiles.map(({ id }) => id);
    const read = (livesByAccount: unknown) => validateAndNormalizeConfig({ ...base, lives: { ...base.lives, sessionProfileId: ids[0], livesByAccount } }).lives?.livesByAccount;
    assert.deepEqual(read({ [ids[0]]: 2, [ids[1]]: 12, [ids[2]]: 13, ghost: 1 }), { [ids[1]]: 12 });
    assert.equal(read({ [ids[1]]: 0 }), undefined);
  });
});
