import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HAPPENINGS_KEPT, normalizeHappenings, recordAlerts, recordLiveSwitch, trimHappenings, type HappeningLog } from '../shared/happenings';
import { addOpenTime, recordProgress, type ProgressHistory } from '../shared/history';
import type { HubAlert } from '../shared/hub-alerts';

const T0 = new Date(2026, 11, 18, 3).getTime();
const MIN = 60_000;
const DAY = 86_400_000;
const alert = (kind: string, profileId = 'profile-1'): HubAlert => ({ key: `pokeidle:${profileId}:${kind}`, gameId: 'pokeidle', profileId, message: kind });
const empty = (): HappeningLog => ({ savedAt: 0, items: [] });

describe('what happened while away', () => {
  it('keeps when each alert started and ended', () => {
    const log = empty();
    assert.equal(recordAlerts(log, [alert('stopped')], T0), true);
    assert.equal(recordAlerts(log, [alert('stopped')], T0 + MIN), false);
    assert.equal(recordAlerts(log, [], T0 + 20 * MIN), true);
    assert.deepEqual(log.items, [{ kind: 'alert', ...alert('stopped'), at: T0, until: T0 + 20 * MIN, open: false }]);
  });

  it('joins a problem that comes and goes, and splits one that returns later', () => {
    const log = empty();
    for (let i = 0; i < 6; i++) recordAlerts(log, i % 2 ? [] : [alert('low-ball')], T0 + i * MIN);
    assert.equal(log.items.length, 1);
    recordAlerts(log, [alert('low-ball')], T0 + 60 * MIN);
    assert.equal(log.items.length, 2);
  });

  it('does not invent an end for what was open when the hub closed', () => {
    const log = empty();
    recordAlerts(log, [alert('stopped')], T0);
    log.savedAt = T0 + MIN;
    const back = normalizeHappenings(JSON.parse(JSON.stringify(log)), T0 + 2 * MIN);
    assert.deepEqual(back.items.map((item) => item.kind === 'alert' && [item.open, item.until]), [[false, null]]);
    // A quick restart continues the same event; hours later it is a new one.
    recordAlerts(back, [alert('stopped')], T0 + 3 * MIN);
    assert.equal(back.items.length, 1);
    const late = normalizeHappenings(JSON.parse(JSON.stringify(log)), T0 + 300 * MIN);
    recordAlerts(late, [alert('stopped')], T0 + 300 * MIN);
    assert.equal(late.items.length, 2);
  });

  it('writes each switch of stream once', () => {
    const log = empty();
    const change = { at: T0, fromName: 'a', toName: 'b' };
    assert.equal(recordLiveSwitch(log, null), false);
    assert.equal(recordLiveSwitch(log, change), true);
    assert.equal(recordLiveSwitch(log, change), false);
  });

  it('keeps three days and two hundred items, and drops junk from the file', () => {
    const log = empty();
    for (let i = 0; i < 250; i++) log.items.push({ kind: 'live', at: T0 - i * 1000, fromName: 'a', toName: 'b' });
    log.items.push({ kind: 'live', at: T0 - 4 * DAY, fromName: 'old', toName: 'b' });
    trimHappenings(log, T0);
    assert.equal(log.items.length, HAPPENINGS_KEPT);
    assert.equal(log.items.at(-1)?.at, T0);
    const junk = normalizeHappenings({ items: [null, 3, { kind: 'alert', at: T0 }, { kind: 'live', at: T0 + DAY, fromName: 'a', toName: 'b' }, { kind: 'live', at: 'x' }] }, T0);
    assert.deepEqual(junk.items, []);
    assert.deepEqual(normalizeHappenings(undefined, T0).items, []);
  });
});

describe('counters of the history', () => {
  it('moves the starting point when the hero XP drops, without adding the total again', () => {
    const history: ProgressHistory = {};
    const add = (heroXp: number): boolean => recordProgress(history, 'valoridle:profile-1', '', { heroXp }, T0);
    add(1_000_000);
    add(1_000_500);
    add(900_000);
    assert.deepEqual(history['valoridle:profile-1'].days['2026-12-18'], { heroXp: 500 });
    add(900_100);
    assert.deepEqual(history['valoridle:profile-1'].days['2026-12-18'], { heroXp: 600 });
  });

  it('counts hunting beside open time, with a true zero', () => {
    const history: ProgressHistory = {};
    addOpenTime(history, 'pokeidle:a', 1000, false, T0);
    assert.deepEqual(history['pokeidle:a'].days['2026-12-18'], { playedMs: 1000, huntedMs: 0 });
    addOpenTime(history, 'pokeidle:a', 1000, true, T0);
    assert.deepEqual(history['pokeidle:a'].days['2026-12-18'], { playedMs: 2000, huntedMs: 1000 });
    addOpenTime(history, 'other:a', 1000, null, T0);
    assert.deepEqual(history['other:a'].days['2026-12-18'], { playedMs: 1000 });
  });

  it('starts counting the hunt on a whole day, never in the middle of one', () => {
    const history: ProgressHistory = { 'pokeidle:a': { owner: '', last: {}, days: { '2026-12-18': { playedMs: 5000 } } } };
    addOpenTime(history, 'pokeidle:a', 1000, true, T0);
    assert.deepEqual(history['pokeidle:a'].days['2026-12-18'], { playedMs: 6000 });
    addOpenTime(history, 'pokeidle:a', 1000, true, T0 + DAY);
    assert.deepEqual(history['pokeidle:a'].days['2026-12-19'], { playedMs: 1000, huntedMs: 1000 });
  });
});
