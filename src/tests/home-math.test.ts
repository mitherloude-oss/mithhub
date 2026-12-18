import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { localDay, recentDays, type HistoryCounters, type ProgressHistory } from '../shared/history';

// Built as an ES module for the page; this file is CommonJS, so it loads the built module at run time.
interface HomeMath {
  lastDays(now: Date, count?: number): string[];
  daySeries(
    history: ProgressHistory,
    keys: readonly string[],
    metric: string,
    days: readonly string[],
  ): { days: string[]; totals: number[]; byAccount: number[][]; recorded: boolean[] };
  compareToday(series: { totals: number[]; recorded: boolean[] }): {
    today: number;
    average: number | null;
    earlierDays: number;
    percent: number | null;
  };
}

let m: HomeMath;
before(async () => {
  const load = new Function('url', 'return import(url)') as (url: string) => Promise<HomeMath>;
  m = await load(pathToFileURL(path.join(__dirname, '..', 'renderer', 'home-math.js')).href);
});

const DAYS = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
const account = (days: Record<string, HistoryCounters>): ProgressHistory[string] => ({ owner: 'x', last: {}, days });

describe('days of the home screen', () => {
  it('uses the same day keys the main process writes, across months and years', () => {
    for (const now of [new Date(2026, 11, 18, 0, 1), new Date(2027, 0, 3, 23, 59), new Date(2028, 2, 1, 12)]) {
      assert.deepEqual(m.lastDays(now), recentDays(now.getTime()));
      assert.equal(m.lastDays(now).at(-1), localDay(now.getTime()));
    }
    assert.equal(m.lastDays(new Date(2026, 11, 18)).length, 14);
  });

  it('adds the accounts of a game and keeps what each one did', () => {
    const history = {
      'pokeidle:a': account({ '2026-12-17': { trainerXp: 10 }, '2026-12-18': { trainerXp: 4 } }),
      'pokeidle:b': account({ '2026-12-17': { trainerXp: 5 } }),
      'other:a': account({ '2026-12-17': { trainerXp: 999 } }),
    };
    const series = m.daySeries(history, ['pokeidle:a', 'pokeidle:b', 'pokeidle:missing'], 'trainerXp', DAYS);
    assert.deepEqual(series.totals, [0, 0, 15, 4]);
    assert.deepEqual(series.byAccount, [[0, 0, 10, 4], [0, 0, 5, 0], [0, 0, 0, 0]]);
  });

  it('tells a day with no record from a day with zero', () => {
    const history = { 'p:a': account({ '2026-12-16': { playedMs: 60_000 }, '2026-12-17': { playedMs: 60_000, shiniesCaught: 2 } }) };
    assert.deepEqual(m.daySeries(history, ['p:a'], 'shiniesCaught', DAYS).recorded, [false, true, true, false]);
  });

  it('does not count as zero a day from before the measure existed', () => {
    // Older files have only the XP of the day: nothing is known about the shinies.
    const history = { 'p:a': account({ '2026-12-16': { trainerXp: 10 } }) };
    assert.equal(m.daySeries(history, ['p:a'], 'shiniesCaught', DAYS).recorded[1], false);
    assert.equal(m.daySeries(history, ['p:a'], 'trainerXp', DAYS).recorded[1], true);
  });
});

describe('today against the earlier days', () => {
  const all = [true, true, true, true];

  it('leaves today out of the mean', () => {
    assert.deepEqual(m.compareToday({ totals: [100, 200, 300, 164], recorded: all }), { today: 164, average: 200, earlierDays: 3, percent: 82 });
  });

  it('means only the recorded days, zeros included', () => {
    assert.deepEqual(m.compareToday({ totals: [0, 0, 4, 1], recorded: [false, true, true, true] }), { today: 1, average: 2, earlierDays: 2, percent: 50 });
  });

  it('has nothing to compare on the first day', () => {
    assert.deepEqual(m.compareToday({ totals: [0, 0, 0, 7], recorded: [false, false, false, true] }), { today: 7, average: null, earlierDays: 0, percent: null });
  });

  it('gives no percentage when the earlier days are all zero', () => {
    assert.deepEqual(m.compareToday({ totals: [0, 0, 0, 2], recorded: all }), { today: 2, average: 0, earlierDays: 3, percent: null });
  });

  it('goes over 100% and never rounds real progress down to zero', () => {
    assert.equal(m.compareToday({ totals: [100, 100, 100, 250], recorded: all }).percent, 250);
    assert.equal(m.compareToday({ totals: [1e9, 1e9, 1e9, 1000], recorded: all }).percent, 1);
    assert.equal(m.compareToday({ totals: [100, 100, 100, 0], recorded: all }).percent, 0);
  });
});
