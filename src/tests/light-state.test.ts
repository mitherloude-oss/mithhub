import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultChanges, validateAndNormalizeConfig } from '../config/store';
import { planLiveLoad, selectTargetLiveChannels, type LiveChannel } from '../shared/lives';
import { toPokeIdleView, type PokeIdleProfileSummary } from '../shared/pokeidle';
import { summarizeHunts, type BestHuntReport, type HuntForecast } from '../shared/pokeidle-hunts';

function hunt(slug: string, xpPerHour: number, extra: Partial<HuntForecast> = {}): HuntForecast {
  return {
    slug,
    name: slug,
    level: 100,
    trainerXpPerKill: 1000,
    pokemonXpPerKill: 1000,
    killsPerHour: 600,
    trainerXpPerHour: xpPerHour,
    pokemonXpPerHour: xpPerHour,
    goldPerHour: 1000,
    measured: false,
    current: false,
    dayType: false,
    danger: 0.5,
    outland: false,
    ...extra,
  };
}

function report(hunts: HuntForecast[]): BestHuntReport {
  return { dayType: null, levelsToCap: 5, calibrated: true, hunts: [...hunts].sort((a, b) => b.trainerXpPerHour - a.trainerXpPerHour) };
}

describe('hunt summary', () => {
  it('advises nothing without maps, the best safe hunt when away, and stays below 3 %', () => {
    assert.equal(summarizeHunts(null), null);
    assert.deepEqual(summarizeHunts(report([]))?.advice, { kind: 'none' });
    const away = summarizeHunts(report([hunt('a', 100), hunt('b', 90)]));
    assert.equal(away?.advice.kind, 'start');
    assert.equal(away?.advice.kind === 'start' && away.advice.hunt.slug, 'a');
    const close = summarizeHunts(report([hunt('a', 102), hunt('b', 100, { current: true })]));
    assert.deepEqual(close?.advice, { kind: 'stay' });
    const better = summarizeHunts(report([hunt('a', 150), hunt('b', 100, { current: true })]));
    assert.equal(better?.advice.kind, 'better');
    assert.equal(better?.advice.kind === 'better' && better.advice.gainPercent, 50);
    // Nothing measured where it is now: a safe map that yields XP is suggested, never "already best".
    const nothing = summarizeHunts(report([hunt('a', 150), hunt('b', 0, { current: true })]));
    assert.equal(nothing?.advice.kind, 'start');
    const there = summarizeHunts(report([hunt('a', 150, { current: true }), hunt('b', 100)]));
    assert.deepEqual(there?.advice, { kind: 'stay' });
  });

  it('never suggests a risky hunt and lists at most 5 safe ones', () => {
    const risky = hunt('boom', 900, { danger: 1.5 });
    const summary = summarizeHunts(report([risky, ...Array.from({ length: 8 }, (_, i) => hunt(`h${i}`, 500 - i)), hunt('now', 100, { current: true })]));
    assert.equal(summary?.advice.kind === 'better' && summary.advice.hunt.slug, 'h0');
    assert.equal(summary?.top.length, 5);
    assert.ok(summary?.top.every((h) => h.slug !== 'boom'));
    assert.equal(summary?.current?.slug, 'now');
    assert.equal(summary?.total, 10);
    const onlyRisky = summarizeHunts(report([risky, hunt('now', 100, { current: true, danger: 2 })]));
    assert.deepEqual(onlyRisky?.advice, { kind: 'stay' });
  });

  it('keeps the state of 4 accounts with ~450 hunts each under 40 KB', () => {
    const many = report(Array.from({ length: 450 }, (_, i) => hunt(`hunt-${i}`, 1_000_000 - i * 1000, { current: i === 200 })));
    const profiles: Record<string, PokeIdleProfileSummary> = {};
    for (let i = 1; i <= 4; i++) {
      profiles[`profile-${i}`] = {
        profileId: `profile-${i}`, status: 'hunting', signedOut: false, huntSlug: null, inSpecialPlace: false, lastActivityAt: 1, nick: 'n', level: 1, levelPercent: 1, huntName: 'x', gold: 1,
        diamonds: 1, activePokemon: null, session: null, supplies: [], ultra: true, bestHunts: many, xpToNext: null, supplyUse: null, outland: null,
      };
    }
    const full = JSON.stringify({ profiles }).length;
    const view = JSON.stringify(toPokeIdleView({ profiles })).length;
    assert.ok(full > 200_000, `full ${full}`);
    assert.ok(view < 40_000, `view ${view}`);
  });
});

const base = {
  version: 1,
  activeGameId: 'pokeidle',
  profiles: [{ id: 'profile-1', label: 'P1', partition: 'persist:profile-1' }],
  games: [{ id: 'pokeidle', name: 'PokeIdle', url: 'https://pokeidle.io/', profileIds: ['profile-1'], layoutMode: 'single-full' }],
};
const lives = (extra: object) => ({ layoutMode: 'mini', muteByDefault: true, pinnedChannels: [], ...extra });

describe('new defaults: 2 streams and muted games', () => {
  it('migrates the stream limit as the table says, and twice gives the same result', () => {
    const limit = (extra: object) => validateAndNormalizeConfig({ ...base, globalMuted: true, lives: lives(extra) }).lives?.maxOpenStreams;
    for (const n of [1, 2, 3, 4, 6, 8, 12]) assert.equal(limit({ maxOpenStreams: n, maxOpenStreamsChosen: true }), n, `chosen ${n}`);
    assert.equal(limit({ maxOpenStreams: 4 }), 2);
    assert.equal(limit({ maxOpenStreams: 6 }), 2);
    for (const n of [1, 3, 8, 10, 12]) assert.equal(limit({ maxOpenStreams: n }), n, `never a default: ${n}`);
    assert.equal(limit({}), 2);
    assert.equal(limit({ maxOpenStreams: 0 }), 2);
    assert.equal(limit({ maxOpenStreams: 'x' }), 2);
    for (const extra of [{ maxOpenStreams: 4 }, { maxOpenStreams: 4, maxOpenStreamsChosen: true }, { maxOpenStreams: 3 }]) {
      const once = validateAndNormalizeConfig({ ...base, globalMuted: false, lives: lives(extra) });
      assert.deepEqual(validateAndNormalizeConfig(once), once);
    }
  });

  it('mutes games unless sound was turned on by choice, and twice gives the same result', () => {
    const muted = (raw: object) => validateAndNormalizeConfig({ ...base, ...raw }).globalMuted;
    assert.equal(muted({ globalMuted: true }), true);
    assert.equal(muted({ globalMuted: true, globalMutedChosen: true }), true);
    assert.equal(muted({ globalMuted: false, globalMutedChosen: true }), false);
    assert.equal(muted({ globalMuted: false }), true);
    assert.equal(muted({}), true);
    for (const raw of [{ globalMuted: false }, { globalMuted: false, globalMutedChosen: true }]) {
      const once = validateAndNormalizeConfig({ ...base, ...raw });
      assert.deepEqual(validateAndNormalizeConfig(once), once);
    }
  });

  it('tells about a changed default once: the migrated file has nothing left to tell', () => {
    const raw = { ...base, globalMuted: false, lives: lives({ maxOpenStreams: 4 }) };
    assert.deepEqual(defaultChanges(raw), { lives: true, sound: true });
    assert.deepEqual(defaultChanges(validateAndNormalizeConfig(raw)), { lives: false, sound: false });
    assert.deepEqual(defaultChanges({ ...base, globalMuted: false, globalMutedChosen: true, lives: lives({ maxOpenStreams: 4, maxOpenStreamsChosen: true }) }), { lives: false, sound: false });
    assert.deepEqual(defaultChanges(null), { lives: false, sound: false });
  });
});

function live(platform: 'twitch' | 'kick', slug: string, gameId: string, isLive: boolean | null = true): LiveChannel {
  return { id: `${platform}:${slug}`, platform, slug, name: slug, url: '', gameIds: [gameId], live: isLive, pinned: false, source: 'auto', updatedAt: 1 };
}
const bothIn = { twitch: 'authenticated', kick: 'authenticated' } as const;

describe('which streams a load opens', () => {
  it('opens one Twitch and one Kick with a limit of 2, even when the first game only has Twitch', () => {
    const candidates = [live('twitch', 't1', 'pokeidle'), live('twitch', 't2', 'pokeidle'), live('kick', 'k1', 'farmricochet')];
    assert.deepEqual(selectTargetLiveChannels(candidates, bothIn, 2).selected.map((c) => c.id), ['twitch:t1', 'kick:k1']);
    const twitchOnly = selectTargetLiveChannels(candidates, { twitch: 'authenticated', kick: 'anonymous' }, 2);
    assert.deepEqual(twitchOnly.selected.map((c) => c.id), ['twitch:t1', 'twitch:t2']);
  });

  it('never goes over the limit when loading again, and replaces a stream that ended', () => {
    const candidates = [live('twitch', 't1', 'pokeidle'), live('twitch', 't2', 'pokeidle'), live('kick', 'k1', 'pokeidle'), live('kick', 'k2', 'pokeidle')];
    const first = planLiveLoad(candidates, bothIn, 2, [], candidates);
    assert.deepEqual(first.toOpen.map((c) => c.id), ['twitch:t1', 'kick:k1']);
    const again = planLiveLoad(candidates, bothIn, 2, ['twitch:t1', 'kick:k1'], candidates);
    assert.deepEqual(again.toOpen, []);
    const ended = [candidates[0], candidates[1], live('kick', 'k1', 'pokeidle', false), candidates[3]];
    const replaced = planLiveLoad(ended.filter((c) => c.live), bothIn, 2, ['twitch:t1', 'kick:k1'], ended);
    assert.deepEqual(replaced.toOpen.map((c) => c.id), ['kick:k2']);
  });
});
