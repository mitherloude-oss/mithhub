import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { READ_PLAYER_JS } from '../main/live-scripts';
import {
  decodedFps,
  FOCUS_RELOAD_AFTER_MS,
  kickHiddenBounds,
  liveMaySleep,
  livePollMs,
  LIVE_NIGHT_POLL_MS,
  LIVE_POLL_MS,
  NIGHT_RELOAD_AFTER_MS,
  nextHighLooks,
  pickNightReload,
  QUALITY_FIX_EVERY_MS,
  quietReloadDue,
  readPlayerLook,
  RELOAD_AFTER_GAIN_MS,
  RELOAD_WAIT_MAX_MS,
  shouldFixQuality,
  sleepBroke,
  watchedStep,
  type QuietReloadLook,
} from '../shared/lives';

const runPlayer = (videos: object[], innerWidth = 1280, hidden = true): unknown =>
  new Function('document', 'window', `return ${READ_PLAYER_JS}`)({ querySelectorAll: () => videos, hidden }, { innerWidth });

describe('READ_PLAYER_JS', () => {
  it("reads Kick's stream and not another video of the page", () => {
    const extra = { readyState: 4, videoWidth: 1920, videoHeight: 1080, currentTime: 3, paused: false, muted: true };
    const own = { ...extra, id: 'video-player', videoWidth: 284, videoHeight: 160, muted: false, volume: 1 };
    const look = readPlayerLook(runPlayer([extra, own] as never));
    assert.deepEqual([look?.height, look?.status, look?.others], [160, 'playing', 1]);
    assert.equal(readPlayerLook(runPlayer([own] as never))?.others, 0);
  });

  it('reads the size, the frames and the page besides the status', () => {
    const video = {
      readyState: 4,
      videoWidth: 284,
      videoHeight: 160,
      paused: false,
      muted: false,
      volume: 0.5,
      currentTime: 12.5,
      getVideoPlaybackQuality: () => ({ totalVideoFrames: 900 }),
    };
    const raw = runPlayer([video]);
    assert.deepEqual(raw, ['playing', 12.5, 284, 160, 900, 1280, true, null, 0]);
    assert.deepEqual(readPlayerLook(raw), { status: 'playing', time: 12.5, width: 284, height: 160, frames: 900, pageWidth: 1280, hidden: true, kept: null, others: 0 });
  });

  it('says paused, and unknown without a video', () => {
    const paused = { readyState: 4, videoWidth: 1920, videoHeight: 1080, paused: true, currentTime: 3 };
    assert.equal(readPlayerLook(runPlayer([paused]))?.status, 'paused');
    assert.equal(readPlayerLook(runPlayer([paused]))?.frames, null);
    assert.deepEqual(readPlayerLook(runPlayer([], 320, false)), { status: 'unknown', time: null, width: null, height: null, frames: null, pageWidth: 320, hidden: false, kept: null, others: 0 });
  });
});

describe('readPlayerLook', () => {
  it('accepts the old short answer and refuses junk', () => {
    assert.deepEqual(readPlayerLook(['player-muted', 4]), { status: 'player-muted', time: 4, width: null, height: null, frames: null, pageWidth: null, hidden: null, kept: null, others: 0 });
    assert.equal(readPlayerLook(null), null);
    assert.equal(readPlayerLook(['dancing', 1]), null);
    assert.equal(readPlayerLook({}), null);
    assert.equal(readPlayerLook(['playing', Number.NaN, -1, 'x'])?.time, null);
  });

  it('turns decoded frames into frames per second', () => {
    assert.equal(decodedFps(100, 340, 8000), 30);
    assert.equal(decodedFps(null, 340, 8000), null);
    // A reloaded page starts counting again.
    assert.equal(decodedFps(900, 10, 8000), null);
    assert.equal(decodedFps(1, 2, 0), null);
  });
});

describe('Twitch quality check', () => {
  it('counts looks in a row above 160p only while the low quality is asked', () => {
    assert.equal(nextHighLooks(0, 720, true), 1);
    assert.equal(nextHighLooks(1, 1080, true), 2);
    assert.equal(nextHighLooks(2, 160, true), 0);
    assert.equal(nextHighLooks(2, null, true), 0);
    assert.equal(nextHighLooks(1, 1080, false), 0);
  });

  it('reloads after two looks, at most once an hour, and gives up on a channel without a low quality', () => {
    const now = 10 * QUALITY_FIX_EVERY_MS;
    assert.equal(shouldFixQuality(1, 0, now), false);
    assert.equal(shouldFixQuality(2, 0, now), true);
    assert.equal(shouldFixQuality(2, now - QUALITY_FIX_EVERY_MS + 1, now), false);
    assert.equal(shouldFixQuality(2, now - QUALITY_FIX_EVERY_MS, now, 1), true);
    assert.equal(shouldFixQuality(5, 0, now, 2), false);
  });
});

describe('quiet reloads', () => {
  const now = 1_000_000_000;
  const base: QuietReloadLook = {
    want: { reason: 'focus', after: now - 1 },
    focused: false,
    loading: false,
    crashed: false,
    raided: false,
    chestPending: false,
    earnedAt: now - 10_000,
  };

  it('happens right after points arrived', () => {
    assert.equal(quietReloadDue(base, false, now), true);
    assert.equal(quietReloadDue({ ...base, earnedAt: now - RELOAD_AFTER_GAIN_MS }, false, now), false);
    assert.equal(quietReloadDue({ ...base, earnedAt: 0, want: { reason: 'night', after: now - RELOAD_WAIT_MAX_MS } }, false, now), true);
  });

  it('never cuts a redemption, a chest, a raid or the stream on the screen', () => {
    assert.equal(quietReloadDue(base, true, now), false);
    assert.equal(quietReloadDue({ ...base, chestPending: true }, false, now), false);
    assert.equal(quietReloadDue({ ...base, raided: true }, false, now), false);
    assert.equal(quietReloadDue({ ...base, focused: true }, false, now), false);
    assert.equal(quietReloadDue({ ...base, loading: true }, false, now), false);
    assert.equal(quietReloadDue({ ...base, crashed: true }, false, now), false);
    assert.equal(quietReloadDue({ ...base, want: undefined }, false, now), false);
  });

  it('loads a stopped video at once, still never in the middle of something', () => {
    const stopped: QuietReloadLook = { ...base, earnedAt: 0, want: { reason: 'stopped', after: now } };
    assert.equal(quietReloadDue(stopped, false, now), true);
    assert.equal(quietReloadDue(stopped, true, now), false);
    assert.equal(quietReloadDue({ ...stopped, chestPending: true }, false, now), false);
    assert.equal(quietReloadDue({ ...stopped, raided: true }, false, now), false);
    assert.equal(quietReloadDue({ ...stopped, loading: true }, false, now), false);
  });

  it('waits a little after leaving the screen', () => {
    assert.equal(quietReloadDue({ ...base, want: { reason: 'focus', after: now + FOCUS_RELOAD_AFTER_MS } }, false, now), false);
  });

  it('at night picks the page loaded longest ago, one at a time', () => {
    const old = now - NIGHT_RELOAD_AFTER_MS;
    const panels = [
      { id: 'a', loadedAt: old + 5, focused: false, busy: false },
      { id: 'b', loadedAt: old - 5, focused: false, busy: false },
      { id: 'c', loadedAt: now - 60_000, focused: false, busy: false },
    ];
    assert.equal(pickNightReload(panels, now), 'b');
    assert.equal(pickNightReload([...panels, { id: 'd', loadedAt: now, focused: false, busy: true }], now), null);
    assert.equal(pickNightReload(panels.map((p) => ({ ...p, focused: p.id === 'b' })), now), null);
    assert.equal(pickNightReload([panels[2]], now), null);
  });
});

describe('night sleep', () => {
  const hidden = { platform: 'twitch' as const, displayed: false, held: false, broken: false, loading: false, crashed: false, status: 'playing' as const };

  it('only slows down hidden Twitch streams that play', () => {
    assert.equal(liveMaySleep(hidden), true);
    assert.equal(liveMaySleep({ ...hidden, status: 'player-muted' }), true);
    assert.equal(liveMaySleep({ ...hidden, platform: 'kick' }), false);
    assert.equal(liveMaySleep({ ...hidden, displayed: true }), false);
    assert.equal(liveMaySleep({ ...hidden, held: true }), false);
    assert.equal(liveMaySleep({ ...hidden, broken: true }), false);
    assert.equal(liveMaySleep({ ...hidden, loading: true }), false);
    assert.equal(liveMaySleep({ ...hidden, crashed: true }), false);
    assert.equal(liveMaySleep({ ...hidden, status: 'paused' }), false);
    assert.equal(liveMaySleep({ ...hidden, status: 'unknown' }), false);
  });

  it('gives up on a stream whose video stopped while asleep', () => {
    const fine = { asleep: true, answered: true, paused: false, still: false, earning: true };
    assert.equal(sleepBroke(fine), false);
    assert.equal(sleepBroke({ ...fine, earning: null }), false);
    assert.equal(sleepBroke({ ...fine, paused: true }), true);
    assert.equal(sleepBroke({ ...fine, still: true }), true);
    assert.equal(sleepBroke({ ...fine, answered: false }), true);
    assert.equal(sleepBroke({ ...fine, earning: false }), true);
    assert.equal(sleepBroke({ ...fine, asleep: false, paused: true }), false);
  });

  it('looks less often and still counts all the time watched', () => {
    assert.equal(livePollMs(false), LIVE_POLL_MS);
    assert.equal(livePollMs(true), LIVE_NIGHT_POLL_MS);
    assert.equal(watchedStep(20_000, LIVE_NIGHT_POLL_MS), 20_000);
    assert.equal(watchedStep(20_000, LIVE_POLL_MS), 20_000);
    assert.equal(watchedStep(10 * 60_000, LIVE_NIGHT_POLL_MS), 60_000);
    assert.equal(watchedStep(-5, LIVE_POLL_MS), 0);
  });
});

describe('kickHiddenBounds', () => {
  it('keeps the page 1280 CSS pixels wide at the zoom in use', () => {
    assert.deepEqual(kickHiddenBounds(0.25), { width: 320, height: 180 });
    assert.deepEqual(kickHiddenBounds(0.55), { width: 704, height: 396 });
    assert.deepEqual(kickHiddenBounds(1), { width: 1280, height: 720 });
    for (const zoom of [0.25, 0.3, 0.4, 0.55, 0.7, 1]) assert.ok(kickHiddenBounds(zoom).width / zoom >= 1280 - 1e-6);
  });

  it('never goes past the full size', () => {
    assert.deepEqual(kickHiddenBounds(2), { width: 1280, height: 720 });
    assert.deepEqual(kickHiddenBounds(0), { width: 1280, height: 720 });
    assert.deepEqual(kickHiddenBounds(Number.NaN), { width: 1280, height: 720 });
  });
});
