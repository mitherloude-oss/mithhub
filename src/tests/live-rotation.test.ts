import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultConfig } from '../config/defaults';
import { validateAndNormalizeConfig } from '../config/store';
import {
  channelLeftFor,
  isAvatarUrl,
  judgeLook,
  planLiveSwitch,
  rankLiveChannels,
  readKickChannel,
  readTwitchPage,
} from '../shared/live-rotation';
import { buildLiveChannelId, buildLiveChannelUrl, type LiveAuthStatus, type LiveChannel, type LivePlatform } from '../shared/lives';

const channel = (platform: LivePlatform, slug: string, changes: Partial<LiveChannel> = {}): LiveChannel => ({
  id: buildLiveChannelId(platform, slug),
  platform,
  slug,
  name: slug,
  url: buildLiveChannelUrl(platform, slug),
  gameIds: ['pokeidle'],
  live: true,
  pinned: false,
  source: 'auto',
  updatedAt: 0,
  ...changes,
});
const auth = (twitch: LiveAuthStatus, kick: LiveAuthStatus): Record<LivePlatform, LiveAuthStatus> => ({ twitch, kick });

const PICTURE = 'https://static-cdn.jtvnw.net/jtv_user_pictures/af7f1cbd-d1a8-4688-bc45-b0758e932e18-profile_image-300x300.png';
const KICK_PICTURE = 'https://files.kick.com/images/user/676/profile_image/conversion/931b4e8f-fullsize.webp';
const twitchPage = (image: string, live = false): string =>
  `<head><meta property="og:image" content="${image}"/></head>${live ? '<script type="application/ld+json">[{"publication":{"isLiveBroadcast":true}}]</script>' : ''}`;

describe('public page of a channel', () => {
  it('tells a live Twitch channel from one that is off, with a small picture', () => {
    const small = PICTURE.replace('300x300', '70x70');
    assert.deepEqual(readTwitchPage(twitchPage(PICTURE, true)), { live: true, avatar: small });
    assert.deepEqual(readTwitchPage(twitchPage(PICTURE)), { live: false, avatar: small });
    assert.deepEqual(readTwitchPage(`<meta content="${PICTURE}" property="og:image"/>`), { live: false, avatar: small });
  });

  it('says nothing about a Twitch page that is not of a channel', () => {
    const nothing = { live: null, avatar: null };
    assert.deepEqual(readTwitchPage(''), nothing);
    assert.deepEqual(readTwitchPage('<title>Twitch</title>'), nothing);
    assert.deepEqual(readTwitchPage(twitchPage('https://static-cdn.jtvnw.net/ttv-static-metadata/twitch_logo3.jpg')), nothing);
  });

  it('reads the Kick answer', () => {
    const user = { profile_pic: KICK_PICTURE };
    assert.deepEqual(readKickChannel({ livestream: { is_live: true }, user }), { live: true, avatar: KICK_PICTURE });
    assert.deepEqual(readKickChannel({ livestream: { id: 1 }, user }), { live: true, avatar: KICK_PICTURE });
    assert.deepEqual(readKickChannel({ livestream: { is_live: false }, user }), { live: false, avatar: KICK_PICTURE });
    assert.deepEqual(readKickChannel({ livestream: null, user: { profile_pic: null } }), { live: false, avatar: null });
    assert.deepEqual(readKickChannel({ error: 'Not Found', status: 404 }), { live: null, avatar: null });
    for (const odd of [null, undefined, 'x', 3, []]) assert.equal(readKickChannel(odd).live, null);
  });

  it('only shows pictures from the two sites', () => {
    assert.ok(isAvatarUrl(PICTURE));
    assert.ok(isAvatarUrl(KICK_PICTURE));
    for (const url of [
      PICTURE.replace('https', 'http'),
      'https://static-cdn.jtvnw.net.evil.com/jtv_user_pictures/a.png',
      'https://evil.com/?x=https://static-cdn.jtvnw.net/jtv_user_pictures/a.png',
      `${PICTURE}" onerror="x`,
      `${PICTURE}?x=1`,
      `${KICK_PICTURE}${'a'.repeat(300)}`,
      null,
      7,
    ]) assert.equal(isAvatarUrl(url), false, String(url));
  });
});

describe('what a look at an open stream means', () => {
  const look = (reached: boolean, live: boolean | null) => ({ reached, live });

  it('never ends a stream because the internet dropped', () => {
    for (const listed of [true, false, null, undefined]) assert.equal(judgeLook(look(false, null), listed, false), null);
  });

  it('trusts the own page over the game list', () => {
    assert.equal(judgeLook(look(true, true), false, false), true);
    assert.equal(judgeLook(look(true, false), true, true), false);
  });

  it('uses the list when the page does not say, but not against a video that is playing', () => {
    assert.equal(judgeLook(look(true, null), true, false), true);
    assert.equal(judgeLook(look(true, null), false, false), false);
    assert.equal(judgeLook(look(true, null), false, true), null);
    assert.equal(judgeLook(look(true, null), undefined, false), null);
  });

  it('notices a page that went to another channel', () => {
    assert.equal(channelLeftFor('https://www.twitch.tv/Gaules', 'twitch', 'gaules'), null);
    assert.equal(channelLeftFor('https://www.twitch.tv/alanzoka', 'twitch', 'gaules'), 'alanzoka');
    assert.equal(channelLeftFor('https://kick.com/some-one', 'kick', 'some_one'), null);
    assert.equal(channelLeftFor('https://kick.com/other', 'kick', 'some_one'), 'other');
    for (const url of ['https://www.twitch.tv/login', 'https://www.twitch.tv/gaules/videos', 'https://id.twitch.tv/x', 'about:blank', '']) {
      assert.equal(channelLeftFor(url, 'twitch', 'gaules'), null, url);
    }
  });
});

describe('what takes the place of a stream that ended', () => {
  const both = auth('authenticated', 'authenticated');
  const swap = (ended: LiveChannel[], open: LiveChannel[], candidates: LiveChannel[], logins = both) =>
    planLiveSwitch(ended, open.map((c) => c.id), candidates, logins).map(({ from, to }) => [from, to.id]);
  const a = channel('twitch', 'aaa');
  const b = channel('twitch', 'bbb');
  const k = channel('kick', 'kkk');

  it('stays on the same platform, and uses the other one when it has to', () => {
    assert.deepEqual(swap([a], [a], [k, b]), [['twitch:aaa', 'twitch:bbb']]);
    assert.deepEqual(swap([a], [a], [k]), [['twitch:aaa', 'kick:kkk']]);
  });

  it('never repeats a channel, opens one already open or one that is off', () => {
    const c = channel('twitch', 'ccc');
    assert.deepEqual(swap([a, b], [a, b], [c, k]), [['twitch:aaa', 'twitch:ccc'], ['twitch:bbb', 'kick:kkk']]);
    assert.deepEqual(swap([a], [a, b], [b]), []);
    assert.deepEqual(swap([a], [a], [channel('twitch', 'off', { live: false }), channel('twitch', 'unknown', { live: null })]), []);
    assert.deepEqual(swap([a], [a], []), []);
  });

  it('prefers where there is a login, since the rest earns nothing', () => {
    assert.deepEqual(swap([k], [k], [channel('kick', 'two'), b], auth('authenticated', 'anonymous')), [['kick:kkk', 'twitch:bbb']]);
    assert.deepEqual(swap([k], [k], [b], auth('anonymous', 'authenticated')), []);
    assert.deepEqual(swap([a], [a], [b], auth('unknown', 'unknown')), [['twitch:aaa', 'twitch:bbb']]);
  });

  it('ranks favorites first and then the channels with more points', () => {
    const fav = channel('twitch', 'fav', { pinned: true });
    assert.deepEqual(rankLiveChannels([a, b, fav], { 'twitch:bbb': 50, 'twitch:aaa': 10 }).map((c) => c.slug), ['fav', 'bbb', 'aaa']);
  });
});

describe('saved stream settings', () => {
  const lives = (changes: Record<string, unknown>) => validateAndNormalizeConfig({ ...createDefaultConfig(), lives: { layoutMode: 'hidden', ...changes } }).lives!;

  it('keeps the choices and drops what nobody could have chosen', () => {
    assert.equal(lives({ checkMinutes: 15 }).checkMinutes, 15);
    assert.equal(lives({ checkMinutes: 0 }).checkMinutes, 0);
    for (const odd of [10, 1, -5, '15', null]) assert.equal(lives({ checkMinutes: odd }).checkMinutes, undefined, String(odd));
    assert.equal(lives({ openOnStart: false }).openOnStart, false);
    assert.equal(lives({ openOnStart: 'false' }).openOnStart, undefined);
    assert.equal(lives({ autoClaimChests: false }).autoClaimChests, false);
    assert.equal(lives({ autoClaimChests: 0 }).autoClaimChests, undefined);
  });

  it('keeps only pictures of known sites, by channel', () => {
    assert.deepEqual(lives({ avatars: { 'twitch:gaules': PICTURE, 'kick:xqc': KICK_PICTURE, 'twitch:evil': 'https://evil.com/a.png', outro: PICTURE } }).avatars, {
      'twitch:gaules': PICTURE,
      'kick:xqc': KICK_PICTURE,
    });
    for (const odd of [null, [], 'x', {}, { a: 1 }]) assert.equal(lives({ avatars: odd }).avatars, undefined);
    const many = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`twitch:canal${i}`, PICTURE]));
    assert.equal(Object.keys(lives({ avatars: many }).avatars!).length, 200);
  });
});
