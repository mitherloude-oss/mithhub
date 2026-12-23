import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createExclusive } from '../main/valor-actions';
import { ValorFarm } from '../main/valoridle-farm';
import { bossGivesChest, bossPower, chooseFarmStage, decideFarm, FARM_HANDS_OFF_MS, isBossStage, newFarmMemory, readFarm, type FarmMemory, type FarmRead } from '../shared/valoridle-farm';
import { chestStillDrops } from '../shared/valor-stages';
import type { ValorPageState } from '../shared/valoridle-jobs';

const MIN = 60_000;

/** The campaign of the game (campPlan): auto goes up on a win and trains three times on a defeat. */
class Campaign {
  now = 1_000_000;
  max: number;
  cur: number;
  auto = true;
  training = 0;
  play = 0;
  chest = 0;
  chestAt = -1e9;
  level = 40;
  setup = 'a';
  chests = true;
  experience = 0;
  runs: FarmRead['runs'] = {};
  constructor(frontier: number, public power: number, private readonly growth = 0, private readonly random = (): number => 0.5) {
    this.max = this.cur = frontier;
  }
  /** Power needed grows between one boss and the next. */
  needed(stage: number): number {
    return bossPower(stage - (stage % 10) + 9) * (isBossStage(stage) ? 1 : 0.7);
  }
  fight(): void {
    const ratio = this.power / this.needed(this.cur);
    const seconds = 12 + 75 / ratio;
    const won = ratio > 0.75 + this.random() * 0.1;
    const run = (this.runs[this.cur] ??= { t: 0, w: 0, l: 0, p: 0, at: 0 });
    run.t += seconds;
    run[won ? 'w' : 'l'] += 1;
    this.now += seconds * 1000;
    this.play += seconds;
    Object.assign(run, { p: Math.round(this.power), at: this.now });
    this.power *= 1 + this.growth * seconds;
    if (won && isBossStage(this.cur) && this.chests && bossGivesChest(this.cur, this.power) && this.play - this.chestAt > 900) {
      this.chestAt = this.play;
      this.chest += 1;
    }
    if (won) this.experience += 1;
    if (won && this.cur === this.max) this.max += 1;
    if (!this.auto) return;
    if (!won) {
      this.cur = Math.max(0, this.cur - 1);
      this.training = 3;
    } else if (this.training > 1) this.training -= 1;
    else {
      this.training = 0;
      this.cur = Math.min(this.max, this.cur + 1);
    }
  }
  get read(): FarmRead {
    return { frontier: this.max, stage: this.cur, advancing: this.auto, play: this.play, level: this.level, power: Math.round(Math.max(0, ...Object.values(this.runs).filter((r) => r.at === Math.max(...Object.values(this.runs).map((one) => one.at))).map((r) => r.p))), setup: this.setup, runs: structuredClone(this.runs), chestMark: this.chest, asleep: false };
  }
}

function play(world: Campaign, hours: number, memory: FarmMemory = newFarmMemory(world.now)) {
  const events: string[] = [];
  const moves: Array<{ at: number; kind: string; stage: number | null }> = [];
  const end = world.now + hours * 60 * MIN;
  while (world.now < end) {
    world.fight();
    const decision = decideFarm(world.read, memory, world.now);
    memory = decision.memory;
    if (decision.event) events.push(decision.event);
    if (decision.action.kind === 'stay') continue;
    moves.push({ at: world.now, kind: decision.action.kind, stage: decision.action.kind === 'stage' ? decision.action.stage : null });
    world.auto = decision.action.kind === 'advance';
    world.training = 0;
    world.cur = decision.action.kind === 'stage' ? decision.action.stage : world.max;
  }
  return { events, moves, memory };
}

describe('where to farm', () => {
  it('takes a beaten boss that still gives the chest', () => {
    const power = bossPower(49) * 1.5;
    const world = new Campaign(60, power);
    world.fight();
    const choice = chooseFarmStage(world.read, newFarmMemory(0))!;
    assert.ok(isBossStage(choice) && choice < 60 && chestStillDrops(power, choice));
  });

  it('recommends no stage when no boss was beaten or the team is too strong for every chest', () => {
    assert.equal(chooseFarmStage(new Campaign(5, 10).read, newFarmMemory(0)), null);
    const strong = new Campaign(30, bossPower(29) * 2.1);
    strong.fight();
    assert.equal(chooseFarmStage(strong.read, newFarmMemory(0)), null);
  });

  it('follows the same chest rule as the rest of the hub', () => {
    for (let stage = 0; stage < 400; stage += 1) if (isBossStage(stage)) for (const times of [0.5, 1.99, 2, 2.01, 5]) assert.equal(bossGivesChest(stage, bossPower(stage) * times), chestStillDrops(bossPower(stage) * times, stage), `stage ${stage}`);
  });

  it('leaves out a boss that stopped giving the chest or that it loses to', () => {
    const world = new Campaign(60, bossPower(59));
    world.fight();
    const first = chooseFarmStage(world.read, newFarmMemory(0))!;
    assert.notEqual(chooseFarmStage(world.read, { ...newFarmMemory(0), dry: { [first]: true } }), first);
    assert.notEqual(chooseFarmStage(world.read, { ...newFarmMemory(0), hard: { [first]: world.read.power } }), first);
  });
});

describe('automatic farm', () => {
  it('keeps advancing, without stopping anywhere, when no boss gives a chest', () => {
    const world = new Campaign(5, bossPower(9) * 0.3);
    const { moves, events } = play(world, 10);
    assert.deepEqual([moves, world.auto], [[], true]);
    assert.ok(events.length <= 3, events.join());
  });

  it('leaves a boss that it starts to lose to', () => {
    const world = new Campaign(69, bossPower(69) * 0.6);
    const { memory } = play(world, 2);
    const stage = world.cur;
    world.power = bossPower(stage) * 0.7;
    const after = play(world, 4, memory);
    assert.ok(after.events.some((event) => event.includes('ainda é difícil')), after.events.join());
    assert.ok(world.cur < stage && isBossStage(world.cur) && !world.auto);
  });

  it('advances, gets stuck at the boss and settles on a boss with a chest', () => {
    const world = new Campaign(50, bossPower(69) * 0.7);
    const { events, memory } = play(world, 3);
    assert.equal(world.max, 69);
    assert.ok(events.some((event) => event.includes('Perdeu do chefe 69')));
    assert.ok(memory.phase === 'farm' && isBossStage(world.cur) && world.cur < 69 && !world.auto);
    assert.ok(world.chest > 3);
  });

  it('runs for five days without going back and forth, and keeps passing bosses while it grows', () => {
    let seed = 7;
    const world = new Campaign(50, bossPower(69) * 0.7, 2e-6, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    const grown = bossPower(69) * 0.7 * Math.exp(2e-6 * 5 * 86_400);
    const { moves, memory } = play(world, 120);
    assert.ok(moves.length < 120, `${moves.length} moves`);
    assert.ok(world.needed(world.max) * 0.75 > grown * 0.75, `stopped at ${world.max}`);
    assert.ok(memory.phase !== null);
    const farming = moves.filter((move) => move.kind === 'stage');
    for (let i = 2; i < farming.length; i += 1) assert.ok(farming[i].at - farming[i - 2].at > 15 * MIN, 'changes too fast');
  });

  it('goes to the chest boss with the most experience at the first defeat, never to the stage before', () => {
    const world = new Campaign(69, bossPower(69) * 0.6);
    world.fight();
    const best = { stage: 49, seconds: 40, wins: 1 };
    const read = { ...world.read, simulated: { power: world.read.power, rows: [39, 49, 59].map((stage) => ({ ...best, stage, seconds: stage === 49 ? 40 : 90 })) } };
    const decision = decideFarm(read, newFarmMemory(world.now), world.now);
    assert.deepEqual(decision.action, { kind: 'stage', stage: 49 });
    const tries = play(world, 1, decision.memory).moves.filter((move) => move.kind === 'advance').map((move) => move.at);
    assert.equal(tries.length, 2, 'two more tries in the first hour');
  });

  it('waits longer after each failure with the same team, and never gives up', () => {
    const world = new Campaign(69, bossPower(69) * 0.6);
    const { moves } = play(world, 60);
    const tries = moves.filter((move) => move.kind === 'advance').map((move) => move.at);
    assert.ok(tries.length >= 5 && tries.length <= 12, `${tries.length} tries`);
  });

  it('tries the boss again soon when the team changes', () => {
    const world = new Campaign(69, bossPower(69) * 0.6);
    const { memory } = play(world, 2);
    assert.equal(memory.phase, 'farm');
    world.setup = 'b';
    const after = play(world, 0.2, memory);
    assert.ok(after.events.some((event) => event.includes('O time mudou')));
  });

  it('changes stage when the chest stops', () => {
    const world = new Campaign(69, bossPower(69) * 0.6);
    const { memory } = play(world, 2);
    world.chests = false;
    const stage = world.cur;
    const after = play(world, 2, memory);
    assert.ok(after.events.some((event) => event.includes(`A fase ${stage} parou de dar baú`)));
  });

  it('leaves the stage alone for ten minutes when the person changes it', () => {
    const world = new Campaign(69, bossPower(69) * 0.6);
    const { memory } = play(world, 2);
    world.cur = 12;
    let decision = decideFarm(world.read, memory, world.now);
    assert.deepEqual([decision.action.kind, decision.memory.pause?.why], ['stay', 'person']);
    decision = decideFarm(world.read, decision.memory, world.now + FARM_HANDS_OFF_MS - 1);
    assert.equal(decision.action.kind, 'stay');
    decision = decideFarm(world.read, decision.memory, world.now + FARM_HANDS_OFF_MS + 1);
    assert.equal(decision.action.kind, 'stage');
  });

  it('respects the person also while its own change was not confirmed yet', () => {
    const world = new Campaign(69, bossPower(69) * 0.6);
    const { memory } = play(world, 2);
    world.setup = 'b';
    const asked = decideFarm(world.read, memory, world.now + 5 * MIN);
    assert.equal(asked.action.kind, 'advance');
    world.cur = 12;
    const after = decideFarm(world.read, asked.memory, world.now + 6 * MIN);
    assert.deepEqual([after.action.kind, after.memory.pause?.why], ['stay', 'person']);
  });

  it('asks three times and then waits when the game does not obey', () => {
    const world = new Campaign(69, bossPower(69) * 0.6);
    world.auto = false;
    let memory = newFarmMemory(world.now);
    let asked = 0;
    for (let i = 0; i < 15; i += 1) {
      const decision = decideFarm(world.read, memory, world.now + i * MIN);
      memory = decision.memory;
      if (decision.action.kind !== 'stay') asked += 1;
    }
    assert.deepEqual([asked, memory.pause?.why], [3, 'refused']);
  });
});

it('reads the save and notices a refine in the team', () => {
  const save = { party: [1], heroes: [{ id: 1, lv: 40, ab: [0, 1], eq: { arma: 5 } }], items: [{ id: 5, r: 2, rf: 0 }], prog: { max: 20, cur: 9, auto: false }, rend: { 9: { t: 100, w: 2, l: 0, p: 300, at: 5 } }, cd: { dourado: 900 }, play: 10 };
  const before = readFarm(JSON.stringify(save))!;
  save.items[0].rf = 1;
  assert.deepEqual([before.power, before.level, before.chestMark], [300, 40, 900]);
  assert.notEqual(readFarm(JSON.stringify(save))!.setup, before.setup);
  assert.equal(readFarm('{}'), null);
});

describe('farm engine', () => {
  const start = (page: Record<string, Partial<ValorPageState> | null>) => {
    const save = JSON.stringify({ party: [1], heroes: [{ id: 1, lv: 40 }], items: [], prog: { max: 20, cur: 9, auto: false } });
    const pressed: string[] = [];
    const notes: string[] = [];
    let on = Object.keys(page);
    const runExclusive = createExclusive();
    const farm = new ValorFarm({
      read: async () => save,
      press: async (id, action) => void pressed.push(`${id}:${action.act ?? action.chg}`),
      inspect: async (id) => (page[id] ? { tab: '', fight: '', needs: null, inputAt: 0, ...page[id] } : null),
      runExclusive,
      onChange: () => undefined,
      now: () => 1e9,
      enabled: () => on,
      turnOff: (id) => { on = on.filter((one) => one !== id); },
      notify: (_id, text) => void notes.push(text),
      // The hub saw a touch that the page, just loaded, did not.
      inputAt: (id) => (id === 'e' ? 1e9 - 1000 : 0),
    });
    farm.dispose();
    Object.assign(farm, { disposed: false });
    return { farm, pressed, notes, runExclusive, enabled: () => on };
  };

  it('presses nothing when the person touched the game while it simulated or waited its turn', async () => {
    const page: Record<string, Partial<ValorPageState>> = { a: {} };
    const world = start(page);
    let free = (): void => undefined;
    const held = world.runExclusive('a', () => new Promise<void>((resolve) => { free = resolve; }));
    const step = world.farm.step('a');
    await new Promise((resolve) => setTimeout(resolve, 5));
    page.a = { inputAt: 1e9 - 1000 };
    free();
    await Promise.all([held, step]);
    assert.deepEqual([world.pressed, world.farm.snapshot.a.status], [[], 'waiting']);
    assert.match(world.farm.snapshot.a.text, /mexendo no jogo/);
    page.a = {};
    await world.farm.step('a');
    assert.ok(world.pressed.length > 0, 'the same account untouched is pressed');
  });

  it('presses nothing in a closed account, another fight, a login or while the person plays', async () => {
    const world = start({ a: null, b: { fight: 'Masmorra' }, c: { needs: 'login' }, d: { inputAt: 1e9 - 1000 }, e: {} });
    await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => world.farm.step(id)));
    assert.deepEqual([world.pressed, world.notes.length, world.farm.snapshot.c.status, world.farm.snapshot.e.status], [[], 1, 'waiting', 'waiting']);
  });

  it('turns itself off when the game asks for a human', async () => {
    const world = start({ a: { needs: 'human' }, b: {} });
    await Promise.all([world.farm.step('a'), world.farm.step('b')]);
    assert.deepEqual([world.enabled(), world.farm.snapshot.a.status, world.notes.length], [['b'], 'stopped', 1]);
    assert.deepEqual(world.pressed, ['b:auto', 'b:goFront']);
  });

  it('waits for a refine of the same account without holding the others', async () => {
    const world = start({ a: {}, b: {} });
    let finish = (): void => undefined;
    const refine = world.runExclusive('a', () => new Promise<void>((resolve) => { finish = resolve; }));
    const waiting = world.farm.step('a');
    await world.farm.step('b');
    assert.deepEqual(world.pressed, ['b:auto', 'b:goFront']);
    finish();
    await Promise.all([refine, waiting]);
    assert.equal(world.pressed.length, 4);
  });
});
