import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createExclusive, ValorActions } from '../main/valor-actions';
import { bestCycle, cleanModes, cycleOffers, cycleRound, cycleSwap, cycleTrades, parseCycle, type ValorCycleOrder, type ValorCyclePlan, type ValorCycleReport } from '../shared/valor-cycle';
import type { ValorAction, ValorSpend } from '../shared/valoridle-swaps';
import { heroLabel, heroTotalXp } from '../shared/valoridle-actions';
import type { ValorMarketRow } from '../shared/valoridle-export';
import { runSim, simHero, simItem, simSave } from './fake-valor-game';

type Raw = Record<string, any>;
const NOW = Date.UTC(2026, 11, 31, 12);
const hero = (id: number, a: number, r: number, lv: number, extra: Raw = {}): Raw => ({ id, a, r, lv, xp: 0, txp: 0, b: [50, 50, 50, 50, 50, 50], ab: [0, 1], eq: {}, pt: '', c: { o: `h${id}` }, ...extra });
/** A DPS and two supports with a piece each; copies of the first support on the bench. */
const account = (extra: Raw = {}): Raw => ({
  v: 1, savedAt: 1, party: [1, 2, 3], gold: 9e6, cons: { xp30: 2 }, set: {}, prog: { max: 10, cur: 5 },
  heroes: [hero(1, 1, 5, 150), hero(2, 2, 5, 140, { eq: { arma: 20 }, pt: 'p', ab: [1, 2] }), hero(3, 3, 5, 120, { eq: { arma: 30 } }), hero(4, 2, 5, 1), hero(5, 2, 3, 1), hero(6, 3, 4, 1)],
  items: [{ id: 20, nm: 'n', s: 'arma', r: 5, eq: 2 }, { id: 30, nm: 'n', s: 'arma', r: 5, eq: 3 }],
  pets: { p: { sp: 'lume', r: 3, ln: [] } },
  ...extra,
});
const report = (extra: Partial<ValorCycleReport> = {}): ValorCycleReport => ({
  finishedAt: NOW, dps: { id: 1, label: 'x', name: 'x' }, level: 150, stop: 400, now: { xp: 10, stage: 1, boss: 1 }, plans: [], best: 'ciclo', shop: { price: 800, day: 2 }, bonus: null, mates: [], pieces: null, spent: { total: 0, day: '', today: 0 }, team: [1, 2, 3], least: 50, ...extra,
});
const plan = (id: ValorCyclePlan['id'], ...farm: number[]): ValorCyclePlan => ({ id, days: farm.map((value, i) => ({ day: [7, 15, 30][i], level: 1, farm: value, xp: 1, boss: 1 })), heroes: id === 'nada' ? 0 : 4, gold: 1 });

describe('cycle of supports', () => {
  it('spends heroes only for a clear gain that does not turn into a loss', () => {
    const none = plan('nada', 100, 1000, 3000);
    assert.equal(bestCycle([none, plan('uma', 110, 1070, 3000), plan('ciclo', 120, 1110, 2950)]), 'ciclo');
    assert.equal(bestCycle([none, plan('uma', 110, 1070, 3000), plan('ciclo', 120, 1110, 2800)]), 'uma');
    // 3% may be the luck of the fights.
    assert.equal(bestCycle([none, plan('ciclo', 120, 1030, 3100)]), 'nada');
    assert.equal(bestCycle([none]), 'nada');
    assert.equal(bestCycle([plan('nada', 0, 0, 0), plan('uma', 0, 0, 0)]), 'nada', 'winning nothing is not a reason to spend');
    assert.deepEqual(cleanModes({ p1: 'xp', p2: 'standard', p3: 'other' }), { p1: 'xp' });
  });

  it('lets the weakest copy in while it goes on, and the best one when it ends', () => {
    const mates = (stop: number): Array<number | undefined> => cycleRound(account(), report({ stop }), undefined, [], NOW)!.steps.map(({ mate }) => mate?.id);
    assert.deepEqual(mates(400), [5, 6]);
    // The first one already takes it there: the good copy stays in the team, and nobody else is spent.
    assert.deepEqual(mates(151), [4]);
    assert.deepEqual([cycleRound(account(), report({ stop: 150 }), undefined, [], NOW)!.over], [true]);
  });

  it('never uses who is fixed, locked, sealed or in another team, and says what is missing', () => {
    const round = (extra: Raw = {}, change: (save: Raw) => void = () => {}, choice?: { on: number[]; off: number[] }) => {
      const save = account(extra);
      change(save);
      return cycleRound(save, report(), choice, [], NOW)!.steps.map(({ fromHeroId, blocked }) => [fromHeroId, blocked]);
    };
    assert.deepEqual(round(), [[2, null], [3, null]]);
    assert.deepEqual(round({}, undefined, { on: [2], off: [] }), [[3, null]]);
    assert.deepEqual(round({}, (save) => void (save.heroes[1].vs = 1)), [[3, null]]);
    assert.deepEqual(round({}, (save) => void (save.heroes[1].lk = 1)), [[3, null]]);
    assert.deepEqual(round({ gbt: [2] }), [[2, null], [3, null]]);
    assert.deepEqual(cycleRound(account({ gbt: [2], pvp: { atk: [2, 3], def: [2, 3] } }), report(), undefined, [], NOW)!.steps.map(({ leave }) => leave), [['atk', 'def', 'gbt'], ['atk', 'def']]);
    // The game never leaves the defense of the PvP empty.
    assert.deepEqual(round({ pvp: { def: [2] } }), [[2, 'teams'], [3, null]]);
    assert.deepEqual(round({ cons: { xp30: 1 } }), [[2, null], [3, 'item']]);
    assert.deepEqual(round({}, (save) => void save.heroes.pop()), [[2, null], [3, 'mate']]);
    // Little EXP to give: tomorrow.
    assert.deepEqual(cycleRound(account(), report({ now: { xp: 1e9, stage: 1, boss: 1 } }), undefined, [], NOW)!.steps, []);
    // The day of the shop is the one of Brasília: at 1 h UTC of the 1st it is still the 31st there.
    const late = Date.UTC(2027, 0, 1, 1);
    assert.equal(cycleRound(account({ xpBuy: { d: '2026-12-31', xp30: 2 } }), report(), undefined, [], late)!.shop, 0);
    assert.equal(cycleRound(account({ xpBuy: { d: '2026-12-30', xp30: 2 } }), report(), undefined, [], late)!.shop, 2);
  });

  it('only speaks of the team that fought, at most two a day, and never leaves another team without anyone', () => {
    const steps = (save: Raw, extra: Partial<ValorCycleReport> = {}) => cycleRound(save, report(extra), undefined, [], NOW)!;
    const out = steps(account({ party: [4, 2, 3] }));
    assert.deepEqual([out.changed, out.steps.length], [true, 0], 'the DPS left the map');
    const other = account();
    other.heroes.push(hero(7, 7, 5, 300));
    other.party = [1, 2, 7];
    assert.deepEqual(steps(other).steps.map(({ fromHeroId }) => fromHeroId), [2], 'who came later was not in the plan');
    const today = '2026-12-31';
    assert.equal(steps(account(), { spent: { total: 1, day: today, today: 1 } }).steps.length, 1);
    assert.deepEqual([steps(account(), { spent: { total: 2, day: today, today: 2 } })].map(({ full, steps: left }) => [full, left.length]), [[true, 0]]);
    assert.equal(steps(account(), { spent: { total: 2, day: '2026-12-30', today: 2 } }).steps.length, 2);
    // One round only: what is left of it comes the next day, and no more than what was fought.
    const once = { best: 'uma' as const, plans: [{ ...plan('uma', 1), heroes: 2 }] };
    assert.equal(steps(account(), { ...once, spent: { total: 1, day: '2026-12-30', today: 1 } }).steps.length, 1);
    // The defense is only the two of them: the second one would leave it empty.
    assert.deepEqual(steps(account({ pvp: { def: [2, 3] } })).steps.map(({ blocked }) => blocked), [null, 'teams']);
    // Worse than the one that fought: it does not count as a copy.
    const weak = account();
    weak.heroes[4].b = [40, 40, 40, 40, 40, 40];
    assert.deepEqual(steps(weak).steps[0].mate?.id, 4);
  });

  it('asks the other accounts only for what this one does not have', () => {
    const save = account();
    save.heroes = save.heroes.filter(({ id }: Raw) => id < 4);
    const name = heroLabel(hero(2, 2, 5, 1)).split(' ')[0];
    const mates = [{ kind: 'hero' as const, id: 9, name, r: 3, level: 7, refine: 0, wornBy: '', uses: [], mark: 'm9', from: 'p3', to: 'p1', spare: false }];
    const [first, second] = cycleRound(save, report({ mates }), undefined, [], NOW)!.steps;
    assert.deepEqual([first.mate?.from, first.mate?.mark, first.blocked, second.blocked], ['p3', 'm9', null, 'mate']);
    assert.equal(cycleRound(save, report({ mates }), undefined, ['p3 hero:9'], NOW)!.steps[0].blocked, 'mate');
    const order: ValorCycleOrder = { dpsId: 1, steps: [{ fromHeroId: 2, fromLabel: first.fromLabel, leave: [], mateId: 0, mateLabel: first.mate!.label, mateMark: 'm9', mateFrom: 'p3' }] };
    assert.deepEqual(cycleTrades({ mates }, 'p1', order)?.accounts.map(({ profileId }) => profileId), ['p1', 'p3']);
    assert.equal(cycleTrades({ mates }, 'p1', { dpsId: 1, steps: [] }), null);
  });

  it('puts the equal one in the same place with everything the other wears', () => {
    assert.deepEqual(cycleSwap(account(), 2, 5), { party: [1, 5, 3], heroes: { 5: { ab: [1, 2], eq: { arma: 20 }, pt: 'p' } } });
    assert.equal(cycleSwap(account(), 2, 6), null, 'another character');
    assert.equal(cycleSwap(account(), 5, 4), null, 'nobody of the team');
    assert.equal(cycleSwap(account({ twt: [5] }), 2, 5), null, 'in use elsewhere');
  });

  it('shows the cheapest listings of each currency, never an auction nor an own one', () => {
    const row = (id: string, price: number, extra: Partial<ValorMarketRow> = {}): ValorMarketRow => ({ id, by: 1, pot: 50, kind: 'hero', name: 'Ellie', r: 3, info: 'x', lines: [], bars: [], price, cur: 'dia', mode: 'compra', mine: false, ...extra });
    const rows = [row('a', 5), row('b', 1), row('c', 3), row('d', 0.5, { mode: 'leilao' }), row('e', 0.5, { mine: true }), row('f', 900, { cur: 'gold' }), row('g', 0.1, { name: 'Rey' }), row('h', 0.1, { r: 2 })];
    assert.deepEqual(cycleOffers(rows, ['Ellie'], 50, 1).rows.map(({ id }) => id), ['b', 'c', 'f']);
    assert.deepEqual(cycleOffers(rows, ['Ellie'], 51, 1).rows, [], 'below what was fought');
  });

  it('fights the three ways at the same days and gives the plan back', async () => {
    const copies = [2, 3, 4, 5].map((a, i) => simHero(20 + i, a, 3, { lv: 1 }));
    const save = simSave({ heroes: copies, items: [simItem(90, 'mouse', 4, 10)] }, { vipEnd: 0 });
    const text = JSON.stringify(save);
    const out = await runSim('ciclo.js', ['--para', '130'], { save: text });
    const { report: made } = parseCycle(JSON.stringify(out), text, 'p1', [], NOW)!;
    assert.equal(made.dps.id, 1);
    assert.equal(made.plans[0].id, 'nada');
    assert.ok(made.plans.length > 1, 'somebody gave');
    for (const { days } of made.plans) assert.deepEqual(days.map(({ day }) => day), [7, 15, 30]);
    const spends = made.plans.find(({ id }) => id !== 'nada')!;
    assert.ok(spends.heroes > 0 && spends.days[0].level >= made.plans[0].days[0].level);
    assert.deepEqual(made.shop, { price: 800, day: 2 });
    // Everybody fixed: only the way that spends nobody is left.
    const held = await runSim('ciclo.js', ['--para', '130'], { save: JSON.stringify({ ...save, heroes: save.heroes.map((one: Raw) => ({ ...one, fixo: 1 })) }) });
    assert.deepEqual(held.planos.map(({ id }: Raw) => id), ['nada']);
  });
});

describe('a round of the cycle', () => {
  /** The game: it obeys the buttons of the team, and consumes a hero only when it is free and naked. */
  function game(save: Raw, options: { refuse?: string; fixed?: number[]; stopAt?: string; lost?: boolean } = {}) {
    const log: string[] = [];
    const press = async (_id: string, action: ValorAction): Promise<void> => {
      if (action.act) log.push(String(action.act));
      save.savedAt += 1;
      if (action.act === options.refuse) return;
      if (action.act === options.stopAt) actions.stop('a');
      const one = (id: unknown): Raw => save.heroes.find((h: Raw) => h.id === id);
      if (action.act === 'partySwap') save.party[action.slot as unknown as number] = action.id;
      if (action.act === 'equipTo') {
        for (const h of save.heroes) for (const [slot, id] of Object.entries(h.eq)) if (id === action.id) delete h.eq[slot];
        one(action.h).eq.arma = action.id;
      }
      if (action.act === 'ptEq') {
        for (const h of save.heroes) if (h.pt === action.id) h.pt = '';
        one(action.h).pt = action.id;
      }
      if (action.act === 'heroFree') {
        assert.ok(!save.party.includes(action.id), 'the place in the map is filled first');
        save.gbt = save.gbt.filter((id: number) => id !== action.id);
      }
      if (action.act === 'abilSet') one(action.id).ab[action.s as unknown as number] = action.i;
    };
    const spend = async (_id: string, order: ValorSpend, go: () => void): Promise<'done'> => {
      go();
      assert.equal(order.kind, 'transfer');
      const { from, to, item } = order as Extract<ValorSpend, { kind: 'transfer' }>;
      const donor = save.heroes.find((h: Raw) => h.id === from);
      assert.ok(!save.party.includes(from) && Object.keys(donor.eq).length === 0, 'the game refuses who is in use');
      log.push(`xfer ${from}`);
      if (options.lost) return 'done';
      save.cons[item] -= 1;
      save.heroes = save.heroes.filter((h: Raw) => h.id !== from);
      const target = save.heroes.find((h: Raw) => h.id === to);
      target.txp = heroTotalXp(target) + 1e9;
      return 'done';
    };
    const actions: ValorActions = new ValorActions({
      read: async () => JSON.stringify(save).padEnd(300), press, spend, inspect: async () => ({ tab: 'jogar', fight: '', needs: null, inputAt: 0 }) as never,
      runExclusive: createExclusive(), onChange: () => {}, wait: () => new Promise((resolve) => setImmediate(resolve)), keep: () => [], keepHeroes: () => [2], keepPets: () => [], fixed: () => ({ on: options.fixed ?? [], off: [] }),
    });
    return { actions, log, save };
  }
  const order = (save: Raw): ValorCycleOrder => ({
    dpsId: 1,
    steps: cycleRound(save, report(), undefined, [], NOW)!.steps.map(({ fromHeroId, fromLabel, leave, mate }) => ({ fromHeroId, fromLabel, leave, mateId: mate!.id, mateLabel: mate!.label, mateMark: mate!.mark, mateFrom: mate!.from })),
  });

  it('dresses each new one before the old one is spent', async () => {
    const made = game(account());
    assert.equal(await made.actions.cycle('a', order(made.save)), 2, made.actions.snapshot.a.error ?? '');
    assert.deepEqual(made.save.party, [1, 5, 6]);
    assert.deepEqual(made.save.heroes.map(({ id }: Raw) => id), [1, 4, 5, 6]);
    const [five, six] = [5, 6].map((id) => made.save.heroes.find((h: Raw) => h.id === id));
    assert.deepEqual([five.eq, five.pt, five.ab, six.eq], [{ arma: 20 }, 'p', [1, 2], { arma: 30 }]);
    assert.ok(made.log.indexOf('equipTo') < made.log.indexOf('xfer 2') && made.log.indexOf('xfer 2') < made.log.lastIndexOf('partySwap'));
    assert.deepEqual([made.save.cons.xp30, made.actions.snapshot.a.done], [0, 2]);
  });

  it('takes the old one out of the other teams the person saw, and stops when the game does not', async () => {
    const made = game(account({ gbt: [2, 1] }));
    assert.equal(await made.actions.cycle('a', order(made.save)), 2, made.actions.snapshot.a.error ?? '');
    assert.deepEqual(made.save.gbt, [1]);
    assert.ok(made.log.indexOf('equipTo') < made.log.indexOf('heroFree') && made.log.indexOf('heroFree') < made.log.indexOf('xfer 2'));
    const held = game(account({ gbt: [2, 1] }), { refuse: 'heroFree' });
    assert.equal(await held.actions.cycle('a', order(held.save)), 0);
    assert.ok(!held.log.some((line) => line.startsWith('xfer')));
    assert.deepEqual([held.save.party, held.save.heroes[1].eq, held.save.heroes[1].pt], [[1, 2, 3], { arma: 20 }, 'p']);
  });

  it('stops without spending anyone when something is not as confirmed', async () => {
    const cases: Array<[string, (save: Raw) => void, object?]> = [
      ['the game refuses a piece', () => {}, { refuse: 'equipTo' }],
      ['no transfer in the bag', (save) => void (save.cons = {})],
      ['fixed meanwhile', () => {}, { fixed: [2] }],
      ['locked meanwhile', (save) => void (save.heroes[1].lk = 1)],
      ['in another team meanwhile', (save) => void (save.gbt = [2])],
      ['the DPS left the team', (save) => void (save.party = [4, 2, 3])],
      ['the copy is gone', (save) => void (save.heroes = save.heroes.filter(({ id }: Raw) => id !== 5))],
      ['another hero has that number', (save) => void (save.heroes[1].a = 7)],
    ];
    for (const [name, change, options] of cases) {
      const save = account();
      const asked = order(save);
      const made = game(save, options);
      change(save);
      assert.equal(await made.actions.cycle('a', asked), 0, name);
      assert.ok(made.actions.snapshot.a.error, name);
      assert.ok(!made.log.some((line) => line.startsWith('xfer')), name);
      assert.ok(save.party.every(Boolean), name);
      assert.deepEqual([save.party.slice(1), save.heroes[1].eq, save.heroes[1].pt], [[2, 3], { arma: 20 }, 'p'], `${name}: the team is as it was`);
    }
  });

  it('puts the team back when the person stops halfway, but not after the transfer was pressed', async () => {
    const made = game(account(), { stopAt: 'equipTo' });
    assert.equal(await made.actions.cycle('a', order(made.save)), 0);
    assert.deepEqual([made.save.party, made.save.heroes[1].eq, made.save.heroes[1].pt, made.save.heroes[4].eq], [[1, 2, 3], { arma: 20 }, 'p', {}]);
    assert.match(made.actions.snapshot.a.error!, /Parado por você.*voltou/);
    // The first one was spent; the second stops and only that step goes back.
    const half = game(account({ cons: { xp30: 1 } }));
    const asked = order(account());
    assert.equal(await half.actions.cycle('a', asked), 1);
    assert.deepEqual(half.save.party, [1, 5, 3]);
    // Pressed and never confirmed: that hero may be gone, so the new one stays dressed.
    const lost = game(account(), { lost: true });
    assert.equal(await lost.actions.cycle('a', order(lost.save)), 0);
    assert.deepEqual([lost.save.party, lost.save.heroes[4].eq], [[1, 5, 3], { arma: 20 }]);
  });

  it('finds by the mark the one that came in a trade', async () => {
    const save = account();
    const asked = order(save);
    asked.steps = [{ ...asked.steps[0], mateId: 0, mateLabel: 'x Nv 1', mateMark: 'h5', mateFrom: 'p3' }];
    save.heroes.find(({ id }: Raw) => id === 5).id = 777;
    const made = game(save);
    assert.equal(await made.actions.cycle('a', asked), 1, made.actions.snapshot.a.error ?? '');
    assert.deepEqual(save.party, [1, 777, 3]);
  });
});
