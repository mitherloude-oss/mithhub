import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { AutoHuntEngine, type GameStepResult } from '../main/pokeidle-autohunt';
import type { PokeIdleProfileSummary } from '../shared/pokeidle';
import type { AppConfig } from '../shared/types';

const MIN = 60_000;
const realImmediate = setImmediate;

/** A stand-in for the game: what its server would answer to the buttons and to the hunt address. */
function world(dir: string, options: { refuse?: string[]; afterLeave?: () => void } = {}) {
  const game = { hunt: 'old', city: false, fainted: false, human: false, offline: false, xpLost: 0, loads: 0, reloads: 0, stopped: false, special: false, potions: 100, input: 0, frame: 0, nick: 'a', taken: false };
  const hunts = [['new', 200], ['third', 120], ['old', 100]] as const;
  const config = { games: [{ id: 'pokeidle', url: 'https://pokeidle.io/', profileIds: ['p'], autoHuntByProfile: { p: true } as Record<string, boolean> }], returnToHunt: undefined as boolean | undefined, reloadStopped: undefined as boolean | undefined };
  const server = (run: () => void): void => void setTimeout(() => { if (!game.offline) game.frame = Date.now(); if (!game.human && !game.offline) run(); }, 400);
  const account = (): PokeIdleProfileSummary =>
    ({
      status: game.city ? 'city' : game.stopped ? 'stopped' : 'hunting', supplies: [{ id: 1, kind: 'potion', name: 'x', count: game.potions, selected: true }], nick: game.nick, lastFrameAt: game.frame, sessionTaken: game.taken, level: 10, levelPercent: 1, xpToNext: 100, activePokemon: { id: '1', name: 'x', level: 10, shiny: false },
      huntSlug: game.city ? null : game.hunt, huntName: game.hunt, inSpecialPlace: game.special, humanCheck: game.human, fainted: game.fainted,
      bestHunts: {
        dayType: null, levelsToCap: 1, calibrated: true,
        hunts: hunts.map(([slug, xp]) => ({
          slug, name: slug, level: 100, trainerXpPerKill: 1, pokemonXpPerKill: 1, killsPerHour: 1, trainerXpPerHour: xp, pokemonXpPerHour: xp,
          goldPerHour: 1, danger: 0.5, measured: true, current: !game.city && game.hunt === slug, dayType: false, outland: false,
        })),
      },
    }) as unknown as PokeIdleProfileSummary;
  const start = (): AutoHuntEngine =>
    new AutoHuntEngine({
      file: path.join(dir, 'auto-xp.json'),
      config: () => config as unknown as AppConfig,
      account,
      lastInputAt: () => game.input,
      press: (_id, step): Promise<GameStepResult> => {
        if (game.human) return Promise.resolve('human');
        server(() => {
          if (step === 'heal') game.fainted = false;
          else if (!game.city) {
            Object.assign(game, { city: true, fainted: true, xpLost: game.xpLost + 1 });
            options.afterLeave?.();
          }
        });
        return Promise.resolve('pressed');
      },
      navigate: (_id, url) => {
        game.loads += 1;
        const slug = new URL(url).searchParams.get('hunt') ?? '';
        setTimeout(() => server(() => { if (game.city && !options.refuse?.includes(slug)) Object.assign(game, { hunt: slug, city: false }); }), 3000);
        return true;
      },
      reload: () => { game.reloads += 1; },
      forgetShortcut: () => {},
      turnOff: () => { config.games[0].autoHuntByProfile = {}; },
      onChange: () => {},
    });
  return { game, start, config };
}

async function run(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 500) {
    mock.timers.tick(500);
    for (let i = 0; i < 3; i++) await new Promise((resolve) => realImmediate(resolve));
  }
}

const still = { hunt: 'new' };

describe('a map move never leaves the account in the city', () => {
  let dir = '';
  const engines: AutoHuntEngine[] = [];
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mithhub-auto-'));
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_797_500_000_000 });
  });
  afterEach(() => {
    engines.splice(0).forEach((engine) => engine.dispose());
    mock.timers.reset();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const open = (w: ReturnType<typeof world>): AutoHuntEngine => {
    const engine = w.start();
    engines.push(engine);
    return engine;
  };

  it('gives up, heals and goes', async () => {
    const w = world(dir);
    const engine = open(w);
    await run(2 * MIN);
    assert.deepEqual([w.game.hunt, w.game.city, w.game.fainted, w.game.xpLost], ['new', false, false, 1]);
    assert.equal(engine.log('p').at(-1)?.result, 'done');
  });

  it('finishes the move after the hub was closed in the middle', async () => {
    const w = world(dir);
    const first = open(w);
    for (let i = 0; i < 300 && !w.game.city; i++) await run(500);
    assert.equal(w.game.city, true);
    first.dispose();
    const second = open(w);
    await run(MIN);
    assert.equal(w.game.city, true, 'gives the player some minutes first');
    await run(6 * MIN);
    assert.deepEqual([w.game.hunt, w.game.city, w.game.xpLost], ['new', false, 1]);
    assert.equal(second.log('p').at(-1)?.result, 'done');
  });

  it('waits for the human check without reloading, then goes back by itself', async () => {
    const w: ReturnType<typeof world> = world(dir, { afterLeave: () => { w.game.human = true; } });
    const engine = open(w);
    await run(12 * MIN);
    assert.deepEqual([w.game.city, w.game.loads], [true, 0]);
    assert.deepEqual(engine.stranded(Date.now(), false), ['p']);
    w.game.human = false;
    await run(7 * MIN);
    assert.equal(w.game.city, false);
    assert.equal(w.game.xpLost, 1);
  });

  it('returns after the connection came back', async () => {
    const w: ReturnType<typeof world> = world(dir, { afterLeave: () => { w.game.offline = true; setTimeout(() => { w.game.offline = false; }, 10 * MIN); } });
    open(w);
    await run(20 * MIN);
    assert.deepEqual([w.game.city, w.game.xpLost], [false, 1]);
  });

  it('pays only once for a map the game refuses', async () => {
    const w = world(dir, { refuse: ['new'] });
    open(w);
    await run(60 * MIN);
    assert.equal(w.game.city, false);
    assert.ok(w.game.xpLost <= 2, `lost ${w.game.xpLost} times`);
    const before = w.game.xpLost;
    await run(60 * MIN);
    assert.equal(w.game.xpLost, before);
  });

  it('tries only once an hour after some tries, and never while the account is open somewhere else', async () => {
    const w: ReturnType<typeof world> = world(dir, { afterLeave: () => { w.game.offline = true; } });
    const engine = open(w);
    await run(3 * 60 * MIN);
    const { loads } = w.game;
    assert.ok(loads <= 90, `reloaded ${loads} times`);
    assert.deepEqual(engine.stranded(Date.now(), true), ['p']);
    await run(60 * MIN);
    assert.ok(w.game.loads - loads <= 8, `reloaded ${w.game.loads - loads} times in an hour`);
    // Whatever was in the way is over: the account does not stay in the city until someone comes.
    w.game.offline = false;
    await run(70 * MIN);
    assert.equal(w.game.city, false);

    const other: ReturnType<typeof world> = world(fs.mkdtempSync(path.join(dir, 'x')), { afterLeave: () => { other.game.taken = true; } });
    open(other);
    await run(30 * MIN);
    assert.equal(other.game.loads, 0);
  });

  it('goes where the player asks even when an earlier move left the account in the city', async () => {
    const w: ReturnType<typeof world> = world(dir, { afterLeave: () => { if (w.game.xpLost === 1) w.game.offline = true; } });
    const engine = open(w);
    await run(30 * MIN);
    assert.equal(w.game.city, true);
    w.game.offline = false;
    w.config.games[0].autoHuntByProfile = {};
    for (let i = 0; i < 600 && !engine.goTo('p', 'third'); i++) await run(500);
    await run(3 * MIN);
    assert.deepEqual([w.game.city, w.game.hunt], [false, 'third']);
  });

  it('does not let an account taken out in the middle of a move hold the others', async () => {
    const w: ReturnType<typeof world> = world(dir, { afterLeave: () => { w.game.offline = true; } });
    const engine = open(w);
    for (let i = 0; i < 300 && !w.game.city; i++) await run(500);
    w.config.games[0].profileIds = ['q'];
    await run(20 * MIN);
    assert.equal(engine.isBusy('p'), false);
  });

  it('forgets an account that is now another login', async () => {
    const w = world(dir);
    const first = open(w);
    for (let i = 0; i < 300 && !w.game.city; i++) await run(500);
    first.dispose();
    w.game.nick = 'other';
    open(w);
    await run(20 * MIN);
    assert.deepEqual([w.game.city, w.game.loads], [true, 0]);
  });

  it('only goes back to the old map when Auto XP is turned off on the way', async () => {
    const w = world(dir);
    const engine = open(w);
    for (let i = 0; i < 300 && !w.game.city; i++) await run(500);
    w.config.games[0].autoHuntByProfile = {};
    engine.toggled('p', false);
    await run(3 * MIN);
    assert.deepEqual([w.game.city, w.game.hunt], [false, 'old']);
  });

  it('does not blame a good map for a network that was down', async () => {
    const w: ReturnType<typeof world> = world(dir, { afterLeave: () => { if (w.game.xpLost > 1) return; w.game.offline = true; setTimeout(() => { w.game.offline = false; }, 100_000); } });
    open(w);
    await run(100 * MIN);
    assert.equal(w.game.hunt, 'new');
  });

  it('leaves alone an account the player took to another hunt on the way', async () => {
    const w = world(dir, { refuse: ['new'] });
    open(w);
    for (let i = 0; i < 400 && !w.game.loads; i++) await run(500);
    Object.assign(w.game, { hunt: 'third', city: false, fainted: false, input: Date.now() });
    const loads = w.game.loads;
    await run(4 * MIN);
    assert.deepEqual([w.game.hunt, w.game.loads], ['third', loads]);
  });

  /** The whole team lost: the game takes the account to the city by itself. */
  const fall = (w: ReturnType<typeof world>): void => void Object.assign(w.game, { city: true, fainted: true });

  it('heals and goes back to the same hunt after the team falls', async () => {
    const w = world(dir);
    Object.assign(w.game, still);
    w.config.games[0].autoHuntByProfile = {};
    open(w);
    await run(MIN);
    fall(w);
    await run(3 * MIN);
    assert.deepEqual([w.game.hunt, w.game.city, w.game.fainted, w.game.xpLost], ['new', false, false, 0]);
  });

  it('tells the memory guard while a move or a rescue goes on', async () => {
    const w = world(dir);
    const engine = open(w);
    for (let i = 0; i < 300 && !w.game.city; i++) await run(500);
    assert.equal(engine.isBusy('p'), true, 'moving');
    await run(2 * MIN);
    assert.deepEqual([w.game.hunt, engine.isBusy('p')], ['new', false]);
    w.config.games[0].autoHuntByProfile = {};
    fall(w);
    let rescued = false;
    for (let i = 0; i < 600 && w.game.city; i++) {
      await run(500);
      rescued ||= engine.isBusy('p');
    }
    assert.deepEqual([w.game.city, rescued], [false, true]);
    await run(MIN);
    assert.equal(engine.isBusy('p'), false);
  });

  it('leaves in the city whoever went there by choice, or where going back is no use', async () => {
    const cases: Array<[string, (w: ReturnType<typeof world>) => void]> = [
      ['clicked just before', (w) => { w.game.input = Date.now(); }],
      ['turned off', (w) => { w.config.returnToHunt = false; }],
      ['no potions', (w) => { w.game.potions = 0; }],
      ['another login', (w) => { w.game.nick = 'other'; }],
    ];
    for (const [name, change] of cases) {
      const w = world(fs.mkdtempSync(path.join(dir, 'c')));
      Object.assign(w.game, still);
      open(w);
      await run(MIN);
      change(w);
      fall(w);
      await run(20 * MIN);
      assert.deepEqual([w.game.city, w.game.loads], [true, 0], name);
    }
  });

  it('stops going back to a hunt where the team keeps falling', async () => {
    const w = world(dir);
    Object.assign(w.game, still);
    const engine = open(w);
    await run(MIN);
    for (let i = 0; i < 3; i++) {
      fall(w);
      await run(4 * MIN);
      assert.equal(w.game.city, false, `fall ${i + 1}`);
    }
    assert.deepEqual(engine.keepFalling, []);
    fall(w);
    await run(20 * MIN);
    assert.equal(w.game.city, true);
    assert.deepEqual(engine.keepFalling, ['p']);
  });

  it('reloads a stopped account, less often each time, and never over the human check', async () => {
    const w = world(dir);
    Object.assign(w.game, still);
    open(w);
    await run(MIN);
    w.game.stopped = true;
    await run(9 * MIN);
    assert.equal(w.game.reloads, 0);
    await run(2 * MIN);
    assert.equal(w.game.reloads, 1);
    await run(15 * MIN);
    assert.equal(w.game.reloads, 1);
    await run(6 * MIN);
    assert.equal(w.game.reloads, 2);
    w.game.stopped = false;
    await run(11 * MIN);
    w.game.stopped = true;
    await run(11 * MIN);
    assert.equal(w.game.reloads, 3, 'starts over after it worked');

    for (const change of [(o: ReturnType<typeof world>) => { o.game.human = true; }, (o: ReturnType<typeof world>) => { o.config.reloadStopped = false; }]) {
      const other = world(fs.mkdtempSync(path.join(dir, 'r')));
      Object.assign(other.game, still, { stopped: true });
      change(other);
      open(other);
      await run(90 * MIN);
      assert.equal(other.game.reloads, 0);
    }
  });
});
