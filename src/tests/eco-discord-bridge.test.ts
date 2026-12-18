import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatUniversalCrashNotice,
  formatUniversalGameNotification,
  GAME_NOTIFICATION_CONSOLE_PREFIX,
  parseGameNotificationConsoleMessage,
  shouldForwardUniversalAlert,
} from '../shared/discord-bridge';
import { shouldBlockLiveEcoRequest } from '../shared/lives';

describe('live eco request blocker', () => {
  it('blocks chat websockets, emote CDNs, avatars and thumbnails', () => {
    assert.equal(shouldBlockLiveEcoRequest('wss://irc-ws.chat.twitch.tv/'), true);
    assert.equal(shouldBlockLiveEcoRequest('wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679'), true);
    assert.equal(shouldBlockLiveEcoRequest('https://cdn.7tv.app/emote/abc/1x.webp'), true);
    assert.equal(shouldBlockLiveEcoRequest('https://cdn.betterttv.net/emote/123/1x'), true);
    assert.equal(shouldBlockLiveEcoRequest('https://static-cdn.jtvnw.net/emoticons/v2/42/default/dark/1.0'), true);
    assert.equal(shouldBlockLiveEcoRequest('https://static-cdn.jtvnw.net/jtv_user_pictures/abc-profile_image-70x70.png'), true);
    assert.equal(shouldBlockLiveEcoRequest('https://files.kick.com/images/user/123/profile_image/a.webp'), true);
  });

  it('never blocks HLS video, playback, auth, GQL or drop tracking endpoints', () => {
    assert.equal(shouldBlockLiveEcoRequest('https://usher.ttvnw.net/api/channel/hls/hunteratv.m3u8'), false);
    assert.equal(shouldBlockLiveEcoRequest('https://video-edge-abc.gru02.abs.hls.ttvnw.net/v1/segment/123.ts'), false);
    assert.equal(shouldBlockLiveEcoRequest('https://fa723fc1b171.us-west-2.playback.live-video.net/api/video/v1/chunk.m4s'), false);
    assert.equal(shouldBlockLiveEcoRequest('https://gql.twitch.tv/gql'), false);
    assert.equal(shouldBlockLiveEcoRequest('https://spade.twitch.tv/track'), false);
    assert.equal(shouldBlockLiveEcoRequest('https://www.twitch.tv/hunteratv'), false);
    assert.equal(shouldBlockLiveEcoRequest('https://kick.com/api/v2/channels/foo'), false);
  });
});

describe('universal discord alert bridge', () => {
  it('parses valid game notification console payloads and rejects unrelated console logs', () => {
    assert.equal(parseGameNotificationConsoleMessage('normal log'), null);
    assert.equal(parseGameNotificationConsoleMessage(GAME_NOTIFICATION_CONSOLE_PREFIX + 'not-json'), null);
    assert.deepEqual(
      parseGameNotificationConsoleMessage(
        GAME_NOTIFICATION_CONSOLE_PREFIX + JSON.stringify({ title: '  Boss vivo!  ', body: 'Drop em 5m' }),
      ),
      { title: 'Boss vivo!', body: 'Drop em 5m' },
    );
  });

  it('enforces per-key cooldown anti-spam window', () => {
    const map = new Map<string, number>();
    assert.equal(shouldForwardUniversalAlert(map, 'crash:pokeidle:p1', 1000, 60_000), true);
    assert.equal(shouldForwardUniversalAlert(map, 'crash:pokeidle:p1', 30_000, 60_000), false);
    assert.equal(shouldForwardUniversalAlert(map, 'crash:pokeidle:p1', 62_000, 60_000), true);
  });

  it('formats crash and game notification Discord embeds cleanly', () => {
    const crash = formatUniversalCrashNotice({
      gameName: 'PokeIdle',
      profileLabel: 'Perfil 1',
      reason: 'oom',
      autoRecovering: true,
    });
    assert.match(crash.title, /PokeIdle/);
    assert.match(crash.description, /oom/);
    assert.match(crash.description, /Auto-recuperação/);

    const notif = formatUniversalGameNotification({
      gameName: 'Milky Way Idle',
      profileLabel: 'Perfil 2',
      title: 'Action Queue Empty',
      body: 'Cheesemaking finished',
    });
    assert.match(notif.title, /Milky Way Idle/);
    assert.match(notif.description, /Action Queue Empty/);
  });
});
