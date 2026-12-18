import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateAndNormalizeConfig } from '../config/store';
import { currentHubAlerts } from '../shared/hub-alerts';
import {
  AUTO_HUNT_LOG_SIZE,
  appendAutoHuntLog,
  decideAutoHunt,
  huntShortcutUrl,
  leaveFightCost,
  newAutoHuntMemory,
  normalizeAutoHuntLogs,
  noteMoment,
  observeHunt,
  settleMoment,
  settleSwap,
  startSwap,
  type AutoHuntAccount,
  type AutoHuntEntry,
  type AutoHuntInput,
} from '../shared/pokeidle-autohunt';
import type { BestHuntReport, HuntForecast } from '../shared/pokeidle-hunts';

const T0 = 1_797_500_000_000;
const MIN = 60_000;

function hunt(slug: string, xp: number, extra: Partial<HuntForecast> = {}): HuntForecast {
  return {
    slug, name: slug.toUpperCase(), level: 100, trainerXpPerKill: 1, pokemonXpPerKill: 1, killsPerHour: 1,
    trainerXpPerHour: xp, pokemonXpPerHour: xp, goldPerHour: 1, danger: 0.5, measured: false, current: false, dayType: false, outland: false,
    ...extra,
  } as HuntForecast;
}

function account(hunts: HuntForecast[], extra: Partial<AutoHuntAccount> = {}): AutoHuntAccount {
  return {
    status: 'hunting', nick: 'A', huntSlug: 'now', inSpecialPlace: false,
    bestHunts: { calibrated: true, levelsToCap: 5, dayType: null, hunts } as unknown as BestHuntReport,
    ...extra,
  };
}

const here = hunt('now', 100, { current: true, measured: true });
const better = hunt('far', 150);
/** Some minutes in the current hunt, with a moment to decide open. */
const settled = { ...newAutoHuntMemory(T0 - 10 * MIN), slug: 'now', slugSince: T0 - 10 * MIN, due: true };

function input(extra: Partial<AutoHuntInput> = {}): AutoHuntInput {
  return { enabled: true, goal: 'xp', account: account([better, here]), inUse: false, otherPending: false, memory: settled, now: T0, ...extra };
}

const reason = (i: AutoHuntInput): string => {
  const d = decideAutoHunt(i);
  return d.kind === 'swap' ? `swap:${d.target.slug}:${d.gainPercent}` : d.reason;
};

describe('Auto XP decides like the rules say', () => {
  it('moves when every rule holds', () => {
    assert.equal(reason(input()), 'swap:far:50');
  });

  it('waits for a level-up when giving up the fight would cost more than the map pays back', () => {
    // 10% of the XP made in the level: half of a level of 200 is 10 XP, 6 min at 100/h.
    const half = leaveFightCost({ levelPercent: 50, xpToNext: 100 }, 100);
    assert.equal(half?.xp, 10);
    assert.equal(Math.round(half?.minutes ?? 0), 6);
    assert.equal(leaveFightCost({ levelPercent: null, xpToNext: 100 }, 100), null);
    // +50%: 6 min lost come back in 12; with 12 min lost they need 24, over the limit.
    assert.equal(reason(input({ account: account([better, here], { levelPercent: 50, xpToNext: 100 }) })), 'swap:far:50');
    assert.equal(reason(input({ account: account([better, here], { levelPercent: 50, xpToNext: 200 }) })), 'level-up');
    assert.equal(reason(input({ account: account([better, here], { levelPercent: 0, xpToNext: 400 }) })), 'swap:far:50');
  });

  it('ends a move as soon as every try is over', () => {
    const moving = startSwap(settled, 'now', 'far', T0);
    assert.equal(settleSwap(moving, 'now', T0 + MIN).result, null);
    assert.equal(settleSwap(moving, 'now', T0 + MIN, true).result, 'failed');
    assert.equal(settleSwap(moving, 'far', T0 + MIN, true).result, 'done');
  });

  it('is off by default and never acts on a Shiny account', () => {
    assert.equal(reason(input({ enabled: false })), 'off');
    assert.equal(reason(input({ goal: 'shiny' })), 'shiny');
  });

  it('needs no measure of the current hunt, only a moment after arriving', () => {
    const unmeasured = account([better, hunt('now', 100, { current: true, measured: false })]);
    assert.equal(reason(input({ account: unmeasured })), 'swap:far:50');
    assert.equal(reason(input({ memory: { ...settled, slugSince: T0 - 44_000 } })), 'arriving');
    assert.equal(reason(input({ memory: { ...settled, slugSince: T0 - 45_000 } })), 'swap:far:50');
  });

  it('a hunt the player picked by hand is judged again without the 30-minute pause', () => {
    const moved = observeHunt({ ...settled, due: false, lastSwapAt: T0 - MIN }, 'other', T0);
    assert.equal(moved.slugSince, T0);
    assert.equal(moved.due, true);
    assert.equal(moved.lastSwapAt, null);
    assert.equal(observeHunt(settled, 'now', T0), settled);
  });

  it('in the Outland goal, goes to the Outland and then to the most kills per hour', () => {
    const slow = hunt('brave', 10, { outland: true, killsPerHour: 500 });
    const fast = hunt('psy', 10, { outland: true, killsPerHour: 900 });
    assert.equal(reason(input({ goal: 'outland', account: account([better, here, slow, fast]) })), 'swap:psy:null');
    const inside = account([better, { ...slow, slug: 'now', current: true }, fast]);
    assert.equal(reason(input({ goal: 'outland', account: inside })), 'swap:psy:80');
  });

  it('never moves out of Boss, Torre, Safari, Místico, home or city, nor when stopped', () => {
    assert.equal(reason(input({ account: account([better, here], { inSpecialPlace: true }) })), 'special-place');
    assert.equal(reason(input({ account: account([better, here], { status: 'city', huntSlug: null }) })), 'city');
    assert.equal(reason(input({ account: account([better, here], { status: 'stopped' }) })), 'not-hunting');
    assert.equal(reason(input({ account: undefined })), 'no-data');
  });

  it('never reloads the account the player is clicking in', () => {
    assert.equal(reason(input({ inUse: true })), 'in-use');
  });

  it('only goes to a safe map with at least 10 % more XP', () => {
    assert.equal(reason(input({ account: account([hunt('far', 109), here]) })), 'small-gain');
    assert.equal(reason(input({ account: account([hunt('far', 110), here]) })), 'swap:far:10');
    assert.equal(reason(input({ account: account([hunt('risky', 500, { danger: 1.5 }), better, here]) })), 'swap:far:50');
    assert.equal(reason(input({ account: account([hunt('risky', 500, { danger: 2 }), here]) })), 'best-already');
    assert.equal(reason(input({ account: account([here, hunt('low', 50)]) })), 'best-already');
  });

  it('moves at most once in 30 minutes, and one account at a time', () => {
    assert.equal(reason(input({ memory: { ...settled, lastSwapAt: T0 - 29 * MIN } })), 'cooldown');
    assert.equal(reason(input({ memory: { ...settled, lastSwapAt: T0 - 30 * MIN } })), 'swap:far:50');
    assert.equal(reason(input({ otherPending: true })), 'busy');
  });

  it('follows the day type: the same rule decides with the new ranking', () => {
    const dayChanged = account([hunt('typed', 300, { dayType: true }), better, here]);
    assert.equal(reason(input({ account: dayChanged })), 'swap:typed:200');
  });
});

describe('Auto XP decides only when something relevant changed', () => {
  const leveled = (trainer: number, pokemon: number, extra: Partial<AutoHuntAccount> = {}): AutoHuntAccount =>
    account([better, here], { level: trainer, activePokemon: { id: '7', name: 'Pika', level: pokemon, shiny: false }, ...extra });

  it('does not decide without an event, even with a better map in sight', () => {
    const quiet = { ...settled, due: false, moment: null, measuredSlug: 'now' };
    let memory = noteMoment(quiet, leveled(50, 40));
    assert.equal(memory.due, false);
    memory = noteMoment(memory, leveled(50, 40));
    const decision = decideAutoHunt(input({ memory, account: leveled(50, 40), now: T0 + MIN }));
    assert.equal(decision.kind, 'wait');
    assert.equal(decision.kind === 'wait' && decision.reason, 'next-event');
    assert.equal(decision.kind === 'wait' && decision.target?.slug, 'far');
  });

  it('decides after the Pokémon or the trainer levels up, or the active Pokémon or the day type changes', () => {
    const quiet = noteMoment({ ...settled, due: false, measuredSlug: 'now' }, leveled(50, 40));
    assert.equal(quiet.due, false);
    for (const changed of [
      leveled(50, 41),
      leveled(51, 40),
      account([better, here], { level: 50, activePokemon: { id: '8', name: 'Eevee', level: 40, shiny: false } }),
      leveled(50, 40, { bestHunts: { calibrated: true, levelsToCap: 5, dayType: 'fire', hunts: [better, here] } as unknown as BestHuntReport }),
    ]) {
      const memory = noteMoment(quiet, changed);
      assert.equal(memory.due, true);
      assert.equal(reason(input({ memory, account: changed, now: T0 + MIN })), 'swap:far:50');
    }
  });

  it('a page still loading is not a level-up', () => {
    const quiet = noteMoment({ ...settled, due: false, measuredSlug: 'now' }, leveled(50, 40));
    const loading = noteMoment(quiet, leveled(50, 40, { nick: null, activePokemon: null, level: null }));
    assert.equal(noteMoment(loading, leveled(50, 40)).due, false);
  });

  it('decides again when the pace of the current hunt is first measured', () => {
    const arrived = { ...observeHunt(newAutoHuntMemory(T0), 'now', T0), due: false };
    const unmeasured = account([better, hunt('now', 100, { current: true, measured: false })]);
    assert.equal(noteMoment(arrived, unmeasured).due, false);
    const measured = noteMoment(arrived, account([better, here]));
    assert.equal(measured.due, true);
    const after = settleMoment(measured, decideAutoHunt(input({ memory: measured, now: T0 + 10 * MIN, account: account([hunt('far', 105), here]) })));
    assert.equal(after.due, false);
    assert.equal(noteMoment(after, account([better, here])).due, false);
  });

  it('keeps the moment until the account can be judged', () => {
    for (const held of [input({ account: undefined }), input({ account: account([better, here], { status: 'stopped' }) }), input({ memory: { ...settled, slugSince: T0 } })]) {
      assert.equal(settleMoment(settled, decideAutoHunt(held)).due, true);
    }
  });

  it('keeps the moment while only the screen, another move or the 30 minutes hold it back', () => {
    const focused = decideAutoHunt(input({ inUse: true }));
    assert.equal(settleMoment(settled, focused).due, true);
    const small = decideAutoHunt(input({ account: account([hunt('far', 105), here]) }));
    assert.equal(settleMoment(settled, small).due, false);
  });
});

describe('Auto XP checks every move', () => {
  it('confirms when the game reports the new hunt', () => {
    const moving = startSwap(settled, 'now', 'far', T0);
    assert.equal(reason(input({ memory: moving })), 'pending');
    const done = settleSwap(moving, 'far', T0 + 20_000);
    assert.equal(done.result, 'done');
    assert.equal(done.memory.pending, null);
    assert.equal(done.memory.failures, 0);
  });

  it('waits some minutes when the game did not take it in 4 min, and gives up after 3 in a row', () => {
    let memory = startSwap(settled, 'now', 'far', T0);
    assert.equal(settleSwap(memory, 'now', T0 + 239_000).result, null);
    let check = settleSwap(memory, 'now', T0 + 240_000);
    assert.equal(check.result, 'failed');
    assert.equal(check.giveUp, false);
    assert.equal(reason(input({ memory: check.memory, now: T0 + 8 * MIN })), 'after-failure');
    assert.equal(reason(input({ memory: check.memory, now: T0 + 10 * MIN, account: account([better, here]) })) === 'after-failure', false);
    memory = check.memory;
    for (let i = 2; i <= 3; i++) {
      memory = startSwap({ ...memory, retryAt: null }, 'now', 'far', T0);
      check = settleSwap(memory, 'now', T0 + 240_000);
      memory = check.memory;
    }
    assert.equal(memory.failures, 3);
    assert.equal(check.giveUp, true);
  });

  it('a move the player asked for never counts as a failure of the automatic ones', () => {
    const check = settleSwap(startSwap(settled, 'now', 'far', T0, true), 'now', T0 + 240_000);
    assert.equal(check.result, 'failed');
    assert.equal(check.memory.failures, 0);
    assert.equal(check.memory.retryAt, null);
  });

  it('raises a normal hub alert when it gave up on an account', () => {
    const alerts = currentHubAlerts({ pokeidle: {}, valoridle: {}, autoHuntStopped: ['profile-1'] }, T0);
    assert.deepEqual(alerts.map((a) => a.key), ['pokeidle:profile-1:auto-xp-off']);
  });

  it('uses the game address with its hunt shortcut', () => {
    assert.equal(huntShortcutUrl('https://pokeidle.io/', 'war-heracross'), 'https://pokeidle.io/app?hunt=war-heracross');
    assert.equal(huntShortcutUrl('https://pokeidle.io/?x=1', 'a b'), 'https://pokeidle.io/app?x=1&hunt=a+b');
  });

  it('keeps the last 20 moves and drops broken saved ones', () => {
    const entry = (i: number): AutoHuntEntry => ({ at: i, fromSlug: 'a', fromName: 'A', toSlug: 'b', toName: 'B', gainPercent: 12, result: 'done' });
    let log: AutoHuntEntry[] = [];
    for (let i = 0; i < 25; i++) log = appendAutoHuntLog(log, entry(i));
    assert.equal(log.length, AUTO_HUNT_LOG_SIZE);
    assert.equal(log[0].at, 5);
    assert.deepEqual(normalizeAutoHuntLogs({ p: [entry(1), { at: 'x' }, null], q: 'bad' }), { p: [entry(1)] });
    assert.deepEqual(normalizeAutoHuntLogs('nope'), {});
  });
});

describe('Auto XP setting per account', () => {
  it('is off unless saved on, and survives saving', () => {
    const raw = {
      version: 1,
      activeGameId: 'pokeidle',
      profiles: [{ id: 'profile-1', label: 'A', partition: 'persist:profile-1' }],
      games: [{ id: 'pokeidle', name: 'PokeIdle', url: 'https://pokeidle.io/', profileIds: ['profile-1'], layoutMode: 'grid-2x2', autoHuntByProfile: { 'profile-1': true } }],
    };
    assert.deepEqual(validateAndNormalizeConfig(raw).games[0].autoHuntByProfile, { 'profile-1': true });
    const off = validateAndNormalizeConfig({ ...raw, games: [{ ...raw.games[0], autoHuntByProfile: undefined }] });
    assert.equal(off.games[0].autoHuntByProfile, undefined);
  });
});
