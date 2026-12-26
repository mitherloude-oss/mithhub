import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { GameConfig } from '../shared/types';

// The renderer is built as ES modules; this file is CommonJS, so it loads the built module at run time.
// Its types are restated here: importing them would compile the renderer file a second time as CommonJS.
namespace Economy {
  export interface UsageComparison {
    kind: 'same' | 'changed';
    cpuBefore: number;
    cpuAfter: number;
    ramBefore: number;
    ramAfter: number;
    cpuChange: number;
    ramChange: number;
  }
  export interface UsageWatch {
    state: { phase: 'idle' } | { phase: 'settling' | 'after' } | { phase: 'done'; result: UsageComparison | null };
    changed(now: number): void;
    add(sample: { at: number; cpuPercent: number; ramBytes: number }): void;
  }
  interface Levels {
    summaryGameIds?: string[];
    ultraGameIds?: string[];
  }
  export interface Module {
    hasEcoLevels(game: GameConfig | undefined): boolean;
    ecoLevelOf(config: Levels, gameId: string): string;
    sharedEcoLevel(config: Levels & { games: GameConfig[] }): string | null;
    livesOverLimit(openIds: readonly string[], channels: readonly { id: string; platform: string; pinned: boolean }[], points: Record<string, number>, limit: number): string[];
    UsageWatch: new () => UsageWatch;
  }
}

let e: Economy.Module;
before(async () => {
  const file = pathToFileURL(path.join(__dirname, '..', 'renderer', 'economy.js')).href;
  const load = new Function('url', 'return import(url)') as (url: string) => Promise<Economy.Module>;
  e = await load(file);
});

const game = (id: string, extra: Partial<GameConfig> = {}): GameConfig =>
  ({ id, name: id, url: 'https://x/', profileIds: ['profile-1'], layoutMode: 'grid-2x2', ...extra }) as GameConfig;

describe('economy mode', () => {
  it('shows the level of each game, and one for all only when they agree', () => {
    const games = [game('pokeidle'), game('valoridle'), game('huntera'), game('other', { launchMode: 'external' })];
    assert.deepEqual(games.filter(e.hasEcoLevels).map(({ id }) => id), ['pokeidle', 'valoridle']);
    assert.equal(e.hasEcoLevels(game('valoridle', { launchMode: 'external' })), false);
    const mixed = { games, summaryGameIds: ['pokeidle'], ultraGameIds: ['pokeidle'] };
    assert.deepEqual([e.ecoLevelOf(mixed, 'pokeidle'), e.ecoLevelOf(mixed, 'valoridle'), e.sharedEcoLevel(mixed)], ['ultra', 'off', null]);
    assert.equal(e.sharedEcoLevel({ games }), 'off');
    assert.equal(e.sharedEcoLevel({ games, summaryGameIds: ['pokeidle', 'valoridle'] }), 'eco');
    assert.equal(e.sharedEcoLevel({ games: [game('huntera')] }), null);
  });

  it('closes the right lives: keeps one per platform, then pinned, then points, then the oldest', () => {
    const channels = [
      { id: 'twitch:a', platform: 'twitch' as const, pinned: false },
      { id: 'twitch:b', platform: 'twitch' as const, pinned: true },
      { id: 'twitch:c', platform: 'twitch' as const, pinned: false },
      { id: 'kick:d', platform: 'kick' as const, pinned: false },
    ];
    const open = ['twitch:a', 'twitch:b', 'twitch:c', 'kick:d'];
    assert.deepEqual(e.livesOverLimit(open, channels, { 'twitch:c': 500 }, 2), ['twitch:c', 'twitch:a']);
    assert.deepEqual(e.livesOverLimit(open, channels, {}, 3), ['twitch:c']);
    assert.deepEqual(e.livesOverLimit(open, channels, {}, 4), []);
  });
});

describe('before and after a change', () => {
  const S = 5_000;
  const feed = (watch: Economy.UsageWatch, from: number, to: number, cpu: number, ram: number): void => {
    for (let at = from; at <= to; at += S) watch.add({ at, cpuPercent: cpu, ramBytes: ram });
  };

  it('says it got better, worse or almost the same', () => {
    const run = (cpuAfter: number, ramAfter: number): Economy.UsageComparison | null => {
      const watch = new e.UsageWatch();
      feed(watch, 0, 60_000, 20, 1000);
      watch.changed(60_000);
      feed(watch, 65_000, 300_000, cpuAfter, ramAfter);
      const state = watch.state;
      assert.ok(state.phase === 'done');
      return state.result;
    };
    const better = run(10, 980);
    assert.equal(better?.kind, 'changed');
    assert.equal(Math.round(better?.cpuChange ?? 0), -50);
    const worse = run(30, 1000);
    assert.equal(worse?.kind, 'changed');
    assert.equal(Math.round(worse?.cpuChange ?? 0), 50);
    assert.equal(run(20.5, 1010)?.kind, 'same');
  });

  it('waits 30 s and measures 60 s, ignores the settling time, pauses while hidden and starts over on a new change', () => {
    const watch = new e.UsageWatch();
    const phase = (): string => watch.state.phase;
    feed(watch, 0, 60_000, 20, 1000);
    watch.changed(60_000);
    feed(watch, 65_000, 90_000, 90, 9000);
    assert.equal(phase(), 'after');
    // Hidden for ten minutes: no samples, and the gap does not count as measured time.
    feed(watch, 700_000, 740_000, 10, 1000);
    assert.equal(phase(), 'after');
    feed(watch, 745_000, 770_000, 10, 1000);
    assert.equal(phase(), 'done');
    const state = watch.state;
    const result = state.phase === 'done' ? state.result : null;
    assert.equal(Math.round(result?.cpuAfter ?? 0), 10);
    watch.changed(800_000);
    assert.equal(phase(), 'settling');
  });
});
