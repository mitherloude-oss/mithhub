import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateAndNormalizeConfig } from '../config/store';
import { findSameSite, normalizeInvite, parseGameLink, startAddress, suggestGameName } from '../shared/game-link';
import { accountTotals, addToToday, localDay, type ProgressHistory } from '../shared/history';
import { addLiveGain, LIVE_LOG_DAYS_KEPT, liveActivity, normalizeLiveLog, type LiveLog } from '../shared/live-log';
import { createPokeIdleTracker, ingestPokeIdleFrame, summarizePokeIdleTracker } from '../shared/pokeidle';
import { huntsForGoal, summarizeHunts, type BestHuntReport, type HuntForecast } from '../shared/pokeidle-hunts';

const NOW = new Date(2026, 11, 18, 12).getTime();
const DAY = 86_400_000;

describe('stream earnings', () => {
  it('adds chests, points and time to today, per channel', () => {
    const log: LiveLog = {};
    addLiveGain(log, 'chests', 'twitch:rodil', 1, NOW);
    addLiveGain(log, 'chests', 'twitch:rodil', 1, NOW + 60_000);
    addLiveGain(log, 'points', 'kick:axt', 30, NOW);
    addLiveGain(log, 'points', 'kick:axt', 0, NOW);
    const day = log[localDay(NOW)];
    assert.deepEqual(day.chests, { 'twitch:rodil': 2 });
    assert.equal(day.lastChestAt, NOW + 60_000);
    assert.deepEqual(day.points, { 'kick:axt': 30 });
    assert.equal(liveActivity(log).since, localDay(NOW));
  });

  it('sends today channel by channel and the days before only per platform, with the same totals', () => {
    const log: LiveLog = {};
    addLiveGain(log, 'points', 'kick:axt', 30, NOW - DAY);
    addLiveGain(log, 'points', 'kick:rodil', 20, NOW - DAY);
    addLiveGain(log, 'points', 'twitch:rodil', 5, NOW - DAY);
    addLiveGain(log, 'points', 'kick:axt', 7, NOW);
    const sent = liveActivity(log, NOW);
    assert.deepEqual(sent.days[localDay(NOW - DAY)].points, { 'kick:': 50, 'twitch:': 5 });
    assert.deepEqual(sent.days[localDay(NOW)].points, { 'kick:axt': 7 });
    assert.deepEqual(sent.channels, { 'kick:axt': 37, 'kick:rodil': 20, 'twitch:rodil': 5 });
    assert.deepEqual(log[localDay(NOW - DAY)].points, { 'kick:axt': 30, 'kick:rodil': 20, 'twitch:rodil': 5 });
    addLiveGain(log, 'points', 'kick:axt', 3, NOW);
    assert.equal(liveActivity(log, NOW).channels['kick:axt'], 40);
    assert.deepEqual(liveActivity(log, NOW + DAY).days[localDay(NOW)].points, { 'kick:': 10 });
  });

  it('keeps 90 days and drops anything malformed from the file', () => {
    const log: LiveLog = {};
    for (let i = 0; i < LIVE_LOG_DAYS_KEPT + 5; i++) addLiveGain(log, 'watchedMs', 'twitch:a1', 1000, NOW + i * DAY);
    assert.equal(Object.keys(log).length, LIVE_LOG_DAYS_KEPT);
    const read = normalizeLiveLog({ '2026-12-18': { chests: { 'twitch:ok': 3, 'x y': 1, 'kick:bad': 'a' }, lastChestAt: 'x' }, nope: {} });
    assert.deepEqual(read, { '2026-12-18': { chests: { 'twitch:ok': 3 }, points: {}, watchedMs: {}, lastChestAt: null, lastPointsAt: null } });
    assert.deepEqual(normalizeLiveLog(null), {});
  });

  it('claims chests unless turned off, and opens streams hidden in a new install', () => {
    const base = { version: 1, activeGameId: 'pokeidle', profiles: [{ id: 'profile-1', label: 'A', partition: 'persist:profile-1' }], games: [] };
    assert.equal(validateAndNormalizeConfig({ ...base, lives: {} }).lives?.autoClaimChests, undefined);
    assert.equal(validateAndNormalizeConfig({ ...base, lives: { autoClaimChests: false } }).lives?.autoClaimChests, false);
    assert.equal(validateAndNormalizeConfig({ ...base, lives: {} }).lives?.layoutMode, 'hidden');
  });
});

describe('profile totals', () => {
  it('sums everything, the last 7 days and today', () => {
    const history: ProgressHistory = {};
    addToToday(history, 'pokeidle:profile-1', 'playedMs', 1000, NOW - 20 * DAY);
    addToToday(history, 'pokeidle:profile-1', 'playedMs', 500, NOW - 2 * DAY);
    addToToday(history, 'pokeidle:profile-1', 'playedMs', 250, NOW);
    const totals = accountTotals(history, NOW)['pokeidle:profile-1'];
    assert.equal(totals.all.playedMs, 1750);
    assert.equal(totals.week.playedMs, 750);
    assert.equal(totals.today.playedMs, 250);
    assert.equal(totals.since, localDay(NOW - 20 * DAY));
  });
});

describe('Outland goal', () => {
  const hunt = (slug: string, extra: Partial<HuntForecast>): HuntForecast => ({
    slug, name: slug, level: 150, trainerXpPerKill: 1, pokemonXpPerKill: 1, killsPerHour: 1, trainerXpPerHour: 1, pokemonXpPerHour: 1,
    goldPerHour: 1, measured: false, current: false, dayType: false, danger: 0.1, outland: false, ...extra,
  });
  const report: BestHuntReport = {
    dayType: null, levelsToCap: 5, calibrated: true,
    hunts: [hunt('xp', { trainerXpPerHour: 900, current: true }), hunt('slow', { outland: true, killsPerHour: 500 }), hunt('fast', { outland: true, killsPerHour: 900 })],
  };

  it('ranks Outland hunts by kills and sends an account outside to the best one', () => {
    assert.deepEqual(huntsForGoal(report.hunts, 'outland').map((x) => x.slug), ['fast', 'slow']);
    const summary = summarizeHunts(report, 'outland');
    assert.equal(summary?.total, 2);
    assert.deepEqual(summary?.advice.kind === 'start' && summary.advice.hunt.slug, 'fast');
    assert.equal(summarizeHunts(report)?.advice.kind, 'stay');
  });

  it('knows the tier in use, the best one open and the next', () => {
    const tracker = createPokeIdleTracker('profile-1', 0);
    const frame = (level: number, outlandTier?: number): void =>
      ingestPokeIdleFrame(tracker, JSON.stringify({ t: 'welcome', hunts: [], estado: { cheio: true, nick: 'a', level, outlandTier, pokemons: [] } }), 1);
    frame(1133, 101);
    let outland = summarizePokeIdleTracker(tracker, 2).outland;
    assert.equal(outland?.chosen.number, 1);
    assert.equal(outland?.best.number, 4);
    assert.equal(outland?.next?.level, 1250);
    frame(1133, 104);
    outland = summarizePokeIdleTracker(tracker, 2).outland;
    assert.equal(outland?.chosen.rareMultiplier, 1.25);
    assert.ok(Math.abs((outland?.bossTokenChance ?? 0) - 0.000125) < 1e-9);
    frame(100);
    assert.equal(summarizePokeIdleTracker(tracker, 2).outland, null);
  });
});

describe('adding a game by its link', () => {
  it('accepts only https links and finds a game that is already there', () => {
    assert.equal(parseGameLink('http://jogo.com'), null);
    assert.equal(parseGameLink('javascript:alert(1)'), null);
    const url = parseGameLink('https://www.pokeidle.io/app?x=1');
    assert.ok(url);
    assert.equal(findSameSite(url, [{ id: 'pokeidle', url: 'https://pokeidle.io/' }])?.id, 'pokeidle');
    assert.equal(findSameSite(url, [{ id: 'other', url: 'https://outro.com/' }]), undefined);
  });

  it('suggests the name from the page title or the address', () => {
    const url = new URL('https://meujogo.com.br/');
    assert.equal(suggestGameName('<title> Meu &amp; Jogo\n Idle </title>', url), 'Meu & Jogo Idle');
    assert.equal(suggestGameName(null, url), 'Meujogo');
  });

  it('uses the invite only in an account that never entered', () => {
    assert.equal(normalizeInvite('pokeidle', 'amigo-1'), 'https://pokeidle.io/?ref=amigo-1');
    assert.equal(normalizeInvite('pokeidle', 'a b'), null);
    assert.equal(normalizeInvite('pokeidle', 'https://pokeidle.io/?ref=x'), null);
    assert.equal(normalizeInvite('outro', 'codigo'), null);
    assert.equal(normalizeInvite('outro', ''), '');
    const game = { url: 'https://pokeidle.io/', inviteUrl: 'https://pokeidle.io/?ref=amigo-1' };
    assert.equal(startAddress(game, false), game.inviteUrl);
    assert.equal(startAddress(game, true), game.url);
    assert.equal(startAddress({ url: game.url }, false), game.url);
  });
});

describe('the name suggested for a pasted game', () => {
  it('leaves alone a character that does not exist', () => {
    const name = (title: string): string => suggestGameName(`<title>${title}</title>`, new URL('https://idle.example/'));
    assert.equal(name('Jogo &#9999999; bom'), 'Jogo &#9999999; bom');
    assert.equal(name('Jogo &#233; bom'), 'Jogo é bom');
  });
});
