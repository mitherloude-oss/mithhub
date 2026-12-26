import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultConfig } from '../config/defaults';
import { validateAndNormalizeConfig } from '../config/store';
import { currentHubAlerts, HEAVY_PAGE_MB } from '../shared/hub-alerts';
import { dueForReload, handsOff, pageKey, pagesOverLimit, RELOAD_AGAIN_MS, RELOAD_HANDS_OFF_MS, type PageProcess } from '../shared/memory-watch';

const pages: PageProcess[] = [
  { gameId: 'pokeidle', profileId: 'a', pid: 1 },
  { gameId: 'valoridle', profileId: 'a', pid: 2 },
  { gameId: 'valoridle', profileId: 'b', pid: 3 },
  { gameId: 'valoridle', profileId: 'c', pid: 4 },
  { gameId: 'farmricochet', profileId: 'a', pid: 5 },
];
const sizes = new Map([
  [1, 3_000],
  [2, 2_500],
  [3, 7_400],
  [4, 600],
  [5, 9_000],
]);

describe('memory guard', () => {
  it('finds the pages of one game over the limit, the heaviest first', () => {
    assert.deepEqual(pagesOverLimit(sizes, pages, 'valoridle', HEAVY_PAGE_MB), ['b', 'a']);
    assert.deepEqual(pagesOverLimit(sizes, pages, 'pokeidle', HEAVY_PAGE_MB), ['a']);
    // A game the guard does not look after is never asked for.
    assert.deepEqual(pagesOverLimit(sizes, pages, 'valoridle', 10_000), []);
  });

  it('counts a page whose process is gone as empty, and lists an account once', () => {
    const twice = [...pages, { gameId: 'valoridle', profileId: 'b', pid: 9 }];
    assert.deepEqual(pagesOverLimit(new Map([[3, 4_000], [9, 5_000]]), twice, 'valoridle', HEAVY_PAGE_MB), ['b']);
  });

  it('reloads the same account at most every 30 minutes, apart for each game', () => {
    const now = 10 * RELOAD_AGAIN_MS;
    const reloadedAt = new Map([
      [pageKey('valoridle', 'b'), now - RELOAD_AGAIN_MS + 1],
      [pageKey('pokeidle', 'a'), now - 1],
    ]);
    assert.deepEqual(dueForReload('valoridle', ['b', 'a'], reloadedAt, now), ['a']);
    assert.deepEqual(dueForReload('valoridle', ['b', 'a'], reloadedAt, now + 1), ['b', 'a']);
    assert.deepEqual(dueForReload('pokeidle', ['a'], reloadedAt, now), []);
    // Never reloaded: due at once, even right after the hub opened.
    assert.deepEqual(dueForReload('valoridle', ['c'], new Map(), 0), ['c']);
  });

  it('waits for the newest touch of the page, by the page or by the hub', () => {
    const now = 10 * RELOAD_HANDS_OFF_MS;
    assert.equal(handsOff(now, []), true);
    assert.equal(handsOff(now, [0, 0]), true);
    assert.equal(handsOff(now, [0, now - 1_000]), false);
    assert.equal(handsOff(now, [now - 1_000, 0]), false);
    assert.equal(handsOff(now, [now - RELOAD_HANDS_OFF_MS, now - 3 * RELOAD_HANDS_OFF_MS]), true);
  });

  it('warns about a heavy ValorIdle page as about a PokeIdle one', () => {
    const alerts = currentHubAlerts({ pokeidle: {}, valoridle: {}, heavy: ['a'], valorHeavy: ['b'] }, 0);
    assert.deepEqual(alerts.map(({ key, gameId }) => [key, gameId]), [
      ['pokeidle:a:memory', 'pokeidle'],
      ['valoridle:b:memory', 'valoridle'],
    ]);
    assert.equal(alerts[0].message, alerts[1].message);
  });
});

describe('old night mode setting', () => {
  it('becomes Ultra Eco for whoever left it on', () => {
    const read = (nightMode?: unknown) => {
      const { ultraGameIds, summaryGameIds } = validateAndNormalizeConfig({ ...createDefaultConfig(), nightMode });
      return [ultraGameIds?.includes('pokeidle'), summaryGameIds?.includes('pokeidle') === true];
    };
    assert.deepEqual([read(), read(false), read('yes')], [[undefined, false], [undefined, false], [undefined, false]]);
    assert.deepEqual(read(true), [true, true]);
  });
});
