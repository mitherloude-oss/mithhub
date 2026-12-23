import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { createExclusive } from '../main/valor-actions';
import { ValorFarm } from '../main/valoridle-farm';
import { parseValorStages } from '../shared/valoridle';
import { chooseFarmStage, decideFarm, FARM_KEPT_PHASE_MS, farmMemoryToKeep, newFarmMemory, restoreFarmMemory, type FarmMemory, type FarmRead } from '../shared/valoridle-farm';
import type { ValorPageState } from '../shared/valoridle-jobs';

const MIN = 60_000;
const NOW = 1e12;

describe('farm memory kept on disk', () => {
  const learned = (): FarmMemory => ({
    ...newFarmMemory(NOW - 30 * MIN),
    phase: 'farm',
    stage: 359,
    command: { stage: 359, from: 300, at: NOW - MIN, tries: 1 },
    pause: { until: NOW + 5 * MIN, why: 'person' },
    block: { stage: 429, level: 150, power: 154_000, setup: 'x', tries: 2, at: NOW - 20 * MIN },
    base: { stage: 359, t: 100, w: 3, l: 0 },
    chest: { mark: 9, play: 500, wins: 3 },
    measures: { 359: { seconds: 87, wins: 1, power: 154_000 } },
    hard: { 389: 150_000 },
    dry: { 339: true },
  });

  it('never keeps a pause nor a change still waiting', () => {
    const kept = JSON.parse(JSON.stringify(farmMemoryToKeep(learned(), NOW)));
    assert.deepEqual([kept.at, kept.memory.pause, kept.memory.command], [NOW, null, null]);
    const back = restoreFarmMemory(kept, NOW + MIN)!;
    assert.deepEqual(back, { ...learned(), pause: null, command: null });
  });

  it('forgets where the team was when it was written long ago, and keeps what was learned', () => {
    const kept = JSON.parse(JSON.stringify(farmMemoryToKeep(learned(), NOW)));
    const back = restoreFarmMemory(kept, NOW + FARM_KEPT_PHASE_MS + 1)!;
    assert.deepEqual([back.phase, back.stage, back.base, back.chest, back.since], [null, null, null, null, NOW + FARM_KEPT_PHASE_MS + 1]);
    assert.deepEqual([back.block, back.measures, back.hard, back.dry], [learned().block, learned().measures, learned().hard, learned().dry]);
    // A clock that went back is not trusted either.
    assert.equal(restoreFarmMemory(kept, NOW - MIN)!.phase, null);
  });

  it('drops what is not a kept memory and the rows that make no sense', () => {
    assert.equal(restoreFarmMemory(undefined, NOW), null);
    assert.equal(restoreFarmMemory({ at: 'x', memory: {} }, NOW), null);
    const back = restoreFarmMemory({ at: NOW, memory: { measures: { 9: { seconds: 'a' }, x: { seconds: 1, wins: 1, power: 1 }, 19: { seconds: 1, wins: 1, power: 1 } }, phase: 'farm', block: { stage: 9 }, dry: { 9: 1 } } }, NOW)!;
    assert.deepEqual([back.measures, back.phase, back.block, back.dry], [{ 19: { seconds: 1, wins: 1, power: 1 } }, null, null, {}]);
  });
});

describe('farm in the background', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'farm-keep-'));
  after(() => fs.rmSync(folder, { recursive: true, force: true }));

  const start = (options: { file?: string | null; simulate?: (id: string, workers: number) => Promise<boolean | void>; wait?: (ms: number) => Promise<void> } = {}) => {
    const save = JSON.stringify({ party: [1], heroes: [{ id: 1, lv: 40 }], items: [], prog: { max: 20, cur: 9, auto: false }, rend: { 9: { t: 100, w: 2, l: 0, p: 300, at: 5 } } });
    const calls: string[] = [];
    let changes = 0;
    let on = ['a'];
    const farm = new ValorFarm({
      read: async () => save,
      press: async (id, action) => void calls.push(`press:${action.act ?? action.chg}`),
      inspect: async () => {
        calls.push('inspect');
        return { tab: '', fight: '', needs: null, inputAt: 0 } satisfies ValorPageState;
      },
      wake: async () => void calls.push('wake'),
      runExclusive: createExclusive(),
      onChange: () => void (changes += 1),
      now: () => NOW,
      wait: options.wait,
      enabled: () => on,
      turnOff: () => undefined,
      notify: () => undefined,
      simulated: () => null,
      simulate: options.simulate,
      memoryFile: options.file ?? null,
    });
    farm.dispose();
    Object.assign(farm, { disposed: false });
    return { farm, calls, changes: () => changes, off: () => void (on = []) };
  };

  it('wakes the page before looking at it or pressing, and tells the screen only what changed', async () => {
    const world = start();
    await world.farm.step('a');
    assert.deepEqual(world.calls, ['wake', 'inspect', 'wake', 'inspect', 'press:auto', 'press:goFront']);
    const told = world.changes();
    // Pressed already: the game is asked to confirm, and the screen keeps the same line.
    await world.farm.step('a');
    await world.farm.step('a');
    assert.ok(world.changes() - told <= 1);
    assert.equal(world.farm.isBusy('a'), false);
  });

  it('simulates on two workers by day and one at night, and decides nothing while it goes on', async () => {
    const asked: number[] = [];
    let finish = (): void => undefined;
    const world = start({ simulate: (_id, workers) => new Promise<boolean>((resolve) => { asked.push(workers); finish = () => resolve(true); }), wait: async () => undefined });
    await world.farm.step('a');
    assert.deepEqual([asked, world.calls.filter((call) => call.startsWith('press')), world.farm.snapshot.a.status], [[2], [], 'running']);
    await world.farm.step('a');
    assert.deepEqual([asked, world.calls.filter((call) => call.startsWith('press'))], [[2], []]);
    finish();
    await new Promise((resolve) => setImmediate(resolve));
    world.farm.setNight(true);
    world.farm.setNight(true);
    // The last simulation was just asked: at night the next one waits two hours.
    await world.farm.step('a');
    assert.deepEqual(asked, [2]);
    assert.ok(world.calls.includes('press:goFront'));
    const night = start({ simulate: async (_id, workers) => void asked.push(workers), wait: async () => undefined });
    night.farm.setNight(true);
    await night.farm.step('a');
    assert.deepEqual(asked, [2, 1]);
    night.farm.setNight(false);
    night.farm.dispose();
    world.farm.dispose();
  });

  it('tries the simulator again at the next look when another account held it', async () => {
    let tries = 0;
    const world = start({ simulate: async () => ((tries += 1), false) });
    await world.farm.step('a');
    await world.farm.step('a');
    assert.equal(tries, 2);
  });

  it('keeps what it decided on disk, and forgets it when the person switches it off', async () => {
    const file = path.join(folder, 'farm.json');
    const world = start({ file });
    await world.farm.step('a');
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual([kept.a.at, kept.a.memory.phase, kept.a.memory.command, kept.a.memory.pause], [NOW, 'push', null, null]);
    const again = start({ file });
    assert.equal((again.farm as unknown as { kept: Map<string, unknown> }).kept.has('a'), true);
    again.off();
    again.farm.restart('a');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {});
  });
});

/**
 * fases.js --farm leaves out the long round of the frontier boss the team only loses to. Both outputs below
 * came from the same save (frontier 429, team at 359): the one with --farm has the same rows, without 429.
 * The stage the farm picks, and when it moves, stay the same.
 */
describe('farm simulation without the frontier boss', () => {
  const rows = '{"fase":379,"xp":2637,"vit":1,"seg":102,"teto":632978,"nivel":159},{"fase":369,"xp":2587,"vit":1,"seg":93,"teto":583704,"nivel":156},{"fase":359,"xp":2515,"vit":1,"seg":87,"teto":540348,"nivel":153},{"fase":349,"xp":2432,"vit":1,"seg":80,"teto":500079,"nivel":150},{"fase":389,"xp":2329,"vit":1,"seg":127,"teto":811959,"nivel":169},{"fase":339,"xp":2316,"vit":1,"seg":76,"teto":462714,"nivel":147}';
  const output = (frontierRow: boolean): string =>
    `{"atual":{"fase":359,"xp":2515,"vit":1,"seg":87,"teto":540348,"nivel":153},"fases":[${rows}${frontierRow ? ',{"fase":429,"xp":302,"vit":0.16666666666666666,"seg":201,"teto":1345655,"nivel":189}' : ''}],"fronteira":429,"poder":154123}`;
  const hint = (frontierRow: boolean) => {
    const stages = parseValorStages(output(frontierRow))!;
    return { power: stages.power, rows: stages.best };
  };
  const read = (frontierRow: boolean, stage = 359): FarmRead => ({
    frontier: 429,
    stage,
    advancing: false,
    play: 50_000,
    level: 150,
    power: 154_123,
    setup: 'x',
    runs: { 359: { t: 870, w: 10, l: 0, p: 154_123, at: 9 }, 429: { t: 1206, w: 0, l: 6, p: 154_123, at: 8 }, 300: { t: 400, w: 8, l: 0, p: 150_000, at: 1 } },
    chestMark: 3,
    asleep: false,
    simulated: hint(frontierRow),
  });

  it('has the same rows apart from the frontier boss', () => {
    assert.deepEqual(hint(true).rows.filter((row) => row.stage !== 429), hint(false).rows);
  });

  it('picks the same stage and moves at the same moment', () => {
    const block = { stage: 429, level: 150, power: 154_123, setup: 'x', tries: 3, at: NOW - 10 * MIN };
    const memories: FarmMemory[] = [
      newFarmMemory(NOW),
      { ...newFarmMemory(NOW), block },
      { ...newFarmMemory(NOW - 30 * MIN), phase: 'farm', stage: 359, block },
      { ...newFarmMemory(NOW - 30 * MIN), phase: 'farm', stage: 359, block, measures: { 359: { seconds: 120, wins: 1, power: 154_123 } } },
      { ...newFarmMemory(NOW - 5 * MIN), phase: 'push', stage: null, base: { stage: 429, t: 0, w: 0, l: 0 } },
    ];
    for (const memory of memories) {
      assert.equal(chooseFarmStage(read(true), memory), chooseFarmStage(read(false), memory));
      const [full, light] = [decideFarm(read(true), memory, NOW), decideFarm(read(false), memory, NOW)];
      assert.deepEqual([light.action, light.text, light.event, light.memory], [full.action, full.text, full.event, full.memory]);
    }
    assert.equal(chooseFarmStage(read(false), newFarmMemory(NOW)), 379);
  });
});
