import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { applyRefineAndFarm, createExclusive, ValorActions } from '../main/valor-actions';
import { bestRefineCosts, chestFull, chestPlan, extractPool, fusePlan, fusePool, heroTotalXp, levelWith, parseValorSave, refineCost, transferPlans, valorKeepIds, xpToNext, type ValorOpenOrder } from '../shared/valoridle-actions';
import { bossPower, farmStageOf } from '../shared/valoridle-farm';
import { parseValorRefine } from '../shared/valoridle';
import { readValorPage } from '../shared/valoridle-jobs';
import { VALOR_RULES } from '../shared/valoridle-rules-data';
import { filterValorSetup, spendInPage, valorActions, type ValorAction, type ValorSetup, type ValorSpend } from '../shared/valoridle-swaps';

type Item = { id: number; s: string; r: number; nm: string; eq: number; lk?: boolean; pn?: number; nw?: boolean; rf?: number; rfF?: number; rfG?: number; vs?: string; st?: Record<string, number> };
type Hero = { id: number; a: number; r: number; lv: number; xp: number; txp: number; ab: number[]; eq: Record<string, number>; pt?: string; lk?: boolean };
interface World { heroes: Hero[]; items: Item[]; party: number[]; gold: number; frag: number; cons: Record<string, number>; vipEnd: number; pets: Record<string, object>; presets: unknown[]; fgLog?: object[]; chests?: Record<'branco' | 'azul' | 'dourado' | 'vermelho', number>; dchests?: object[]; invCap?: number; heroCap?: number }

const item = (id: number, r: number, extra: Partial<Item> = {}): Item => ({ id, s: 'arma', r, nm: 'Arco e Flecha', eq: 0, ...extra });
const hero = (id: number, lv: number, extra: Partial<Hero> = {}): Hero => ({ id, a: id % 14, r: 2, lv, xp: 0, txp: 0, ab: [0, 1], eq: {}, ...extra });
const world = (extra: Partial<World> = {}): World => ({ heroes: [hero(1, 50, { eq: { arma: 101 }, pt: 'p1' }), hero(2, 40, { eq: { arma: 102 } }), hero(3, 1)], items: [item(101, 4, { eq: 1 }), item(102, 4, { eq: 2 }), item(103, 4)], party: [1, 2], gold: 1e6, frag: 500, cons: { xp20: 1, xp80: 1 }, vipEnd: 0, pets: { p1: {}, p2: {} }, presets: [], ...extra });
const both = (to: number) => ({ gear: to, pets: to });
const chests = (to: number, combine: ValorOpenOrder['combine']): ValorOpenOrder => ({ open: 'chests', goals: both(to), combine, items: [], heroes: [], pets: [] });
const text = (save: World): string => JSON.stringify(save);
const parsed = (save: World) => parseValorSave(text(save))!;

/** The Forge and the transfer of the game, as its code does them, for a save kept here. */
function game(saves: Record<string, World>, options: { fail?: boolean; mute?: boolean; delay?: number; wanted?: number[]; drop?: Item; fights?: number; onWait?: () => void; onRead?: () => void; answers?: string; slowMs?: number; /** What comes out of each chest, and how many the server still gives. */ loot?: () => Partial<Item>; quota?: number; refuses?: string; /** The server does not extract. */ keeps?: boolean; /** The Pets tab of each account; `most` pets fit, `shut` is a server that opens nothing. */ eggs?: Record<string, { common: number; ready: number; waiting: number; most: number; shut?: boolean }> } = {}) {
  const log: string[] = [];
  const picks: Record<string, { sel: number; r: number; pick: number[] }> = {};
  let clock = 0;
  let next = 1000;
  const petPick: string[] = [];
  let said: string | null = null;
  let needs: 'human' | 'login' | null = null;
  /** The server of the game still working on a click. */
  let working: { at: number; end: () => Promise<void> } | null = null;
  const press = async (id: string, action: ValorAction): Promise<void> => {
    const save = saves[id];
    const ui = (picks[id] ??= { sel: 0, r: 0, pick: [] });
    log.push(`${id}:${action.act}`);
    await new Promise((resolve) => setTimeout(resolve, options.delay ?? 0));
    if (action.act === 'tab') tabs[id] = String(action.tab);
    if (options.mute) return;
    if (action.act === 'fgGo') ui.sel = Number(action.id);
    if (action.act === 'fgRefine') {
      const it = save.items.find((one) => one.id === ui.sel)!;
      const level = it.rf ?? 0;
      save.frag -= VALOR_RULES.refine.fragments[level];
      save.gold -= VALOR_RULES.refine.rarityGold[it.r] * VALOR_RULES.refine.gold[level];
      it.rfF = (it.rfF ?? 0) + VALOR_RULES.refine.fragments[level];
      it.rf = options.fail && level >= 3 ? level - 1 : level + 1;
    }
    if (action.act === 'fgR') Object.assign(ui, { r: Number(action.v), pick: [] });
    if (action.act === 'fgPick') ui.pick.push(Number(action.id));
    if (action.act === 'fgFuse') {
      save.items = [...save.items.filter((one) => !ui.pick.includes(one.id)), item(next++, ui.r + 1)];
      ui.pick = [];
      if (options.drop) save.items.push(options.drop);
      delete options.drop;
    }
    if (action.act === 'fgFuseAll') {
      const pool = save.items.filter((one) => one.r === ui.r && !one.lk && !one.eq && !one.rf && one.nm !== 'Presa da Hidra');
      for (let i = 0; i + 4 <= pool.length; i += 4) {
        const made = item(next++, ui.r + (i % 8 === 0 ? 1 : 0));
        save.items = [...save.items.filter((one) => !pool.slice(i, i + 4).includes(one)), made];
        save.fgLog = [{ k: 'fu', kind: 'item', r: ui.r, to: made.r, up: made.r - ui.r, id: made.id }, ...(save.fgLog ?? [])];
      }
    }
    if (action.act === 'fgPetPick') petPick.push(String(action.id));
    const consume = (keys: string[], up: boolean): void => {
      const rarity = (save.pets[keys[0]] as { r: number }).r;
      for (const key of keys) delete save.pets[key];
      save.pets[`new${next++}`] = { sp: 'lume', r: rarity + (up ? 1 : 0), ln: [] };
    };
    if (action.act === 'fgPetFuse') consume(petPick.splice(0), true);
    if (action.act === 'fgPetFuseAll') {
      const worn = save.heroes.map((one) => one.pt);
      const pool = Object.keys(save.pets).filter((key) => (save.pets[key] as { r: number }).r === ui.r && !worn.includes(key));
      for (let i = 0; i + 4 <= pool.length; i += 4) consume(pool.slice(i, i + 4), i % 8 === 0);
    }
    if (action.act === 'closeModal') said = null;
    if (action.act === 'openAllVip') {
      said = options.refuses ?? '';
      const most = Math.min(200, options.quota ?? Infinity);
      for (let given = 0; given < most; given += 1) {
        const colour = (['vermelho', 'dourado', 'azul', 'branco'] as const).find((one) => save.chests![one] > 0);
        if (!colour || save.items.length + 2 > save.invCap! || save.heroes.length + 2 > save.heroCap!) break;
        save.chests![colour] -= 1;
        save.items.push(item(next++, 0, options.loot?.()));
        if (options.quota !== undefined) options.quota -= 1;
      }
    }
    if (action.act === 'xferDo') {
      const from = save.heroes.find((one) => one.id === action.src)!;
      const to = save.heroes.find((one) => one.id === action.id)!;
      const amount = Math.floor(heroTotalXp({ ...from }) * VALOR_RULES.transfer[String(action.k)]);
      save.heroes = save.heroes.filter((one) => one !== from);
      save.cons[String(action.k)] -= 1;
      to.lv = levelWith({ ...to }, amount);
      to.txp += amount;
    }
  };
  const tabs: Record<string, string> = {};
  const room = (id: string): number => Math.max(0, options.eggs![id].most - Object.keys(saves[id].pets).length);
  /** Up to 10 common ones per click, the hatched ones one by one, as in the game. */
  const eggs = (id: string, what: 'common' | 'ready' | 'waiting'): void => {
    const one = options.eggs![id];
    log.push(`${id}:${what}`);
    if (one.shut) return;
    const count = what === 'common' ? Math.min(10, one.common, room(id)) : 1;
    one[what] -= count;
    if (what !== 'waiting') for (let i = 0; i < count; i += 1) saves[id].pets[`egg${next++}`] = { sp: 'lume', r: 0, ln: [], ...(next % 9 === 0 ? { br: 1 } : {}) };
  };
  const actions = new ValorActions({
    read: async (id) => (options.onRead?.(), saves[id] ? text(saves[id]) : null),
    press,
    spend: async (id, order, go) => {
      go();
      if (options.answers) return log.push(`${id}:${options.answers}`), options.answers as 'other';
      if (order.kind === 'chests') await press(id, { act: 'openAllVip' });
      else if (order.kind === 'eggs') eggs(id, order.what);
      else if (order.kind === 'transfer') await press(id, { act: 'xferDo', id: order.to, src: order.from, k: order.item, sure: 1 });
      else if (order.kind === 'refine' && options.slowMs) {
        if (working) return log.push(`${id}:busy`), 'busy';
        working = { at: clock + options.slowMs, end: async () => { for (const act of ['fgGo', 'fgRefine'] as const) await press(id, { act, id: order.id }); } };
      } else if (order.kind === 'refine') for (const act of ['fgGo', 'fgRefine'] as const) await press(id, { act, id: order.id });
      else if (order.kind === 'extract') {
        const at = saves[id].items.findIndex((one) => one.id === order.id);
        log.push(`${id}:extract:${order.id}:${order.level}:${order.fragments}`);
        if (options.keeps) return 'done';
        saves[id].frag += order.fragments;
        saves[id].items.splice(at, 1);
      } else {
        const [pick, one, all] = order.what === 'pet' ? (['fgPetPick', 'fgPetFuse', 'fgPetFuseAll'] as const) : (['fgPick', 'fgFuse', 'fgFuseAll'] as const);
        await press(id, { act: 'fgR', v: order.rarity });
        if (!order.all) for (const piece of order.ids) await press(id, { act: pick, id: piece });
        await press(id, { act: order.all ? all : one });
      }
      return 'done';
    },
    inspect: async (id) => ({ ...(options.eggs?.[id] ? { eggsLeft: options.eggs[id].common + options.eggs[id].ready, eggs: tabs[id] === 'pets' ? { ...options.eggs[id], room: room(id), busy: false } : null } : {}), tab: 'itens', fight: (options.fights ?? 0) > 0 && (options.fights! -= 1) >= 0 ? 'Masmorra' : '', needs, inputAt: 0, chests: said }),
    runExclusive: createExclusive(),
    keep: () => [205],
    keepHeroes: () => options.wanted ?? [],
    keepPets: () => ['good'],
    onChange: () => undefined,
    now: () => clock,
    wait: async (ms) => { clock += ms; if (working && clock >= working.at) { const { end } = working; working = null; await end(); } options.onWait?.(); await new Promise((resolve) => setImmediate(resolve)); },
  });
  return { actions, log, ask: (what: typeof needs) => { needs = what; } };
}

describe('part of the analysis', () => {
  const setup: ValorSetup = { party: [1, 3], heroes: { 1: { ab: [2, 3], eq: { arma: 103 }, pt: 'p2' }, 3: { ab: [4, 1], eq: { arma: 101 } } } };
  const acts = (part: Parameters<typeof filterValorSetup>[2]) => (valorActions(text(world()), filterValorSetup(text(world()), setup, part)!) ?? []).map((one) => `${one.act}:${one.id}:${one.h ?? one.slot ?? one.i}`);

  it('puts on only what was chosen', () => {
    assert.equal(acts('all').length, 8);
    assert.deepEqual(acts('items'), ['equipTo:103:1', 'ptEq:p2:1']);
    assert.deepEqual(acts('skills'), ['abilSet:1:2', 'abilSet:1:3']);
    assert.deepEqual(acts('refine'), []);
    assert.ok(!acts('gear').some((one) => one.startsWith('abilSet:1')));
    assert.ok(acts('gear').includes('partySwap:3:1') && acts('gear').includes('equipTo:103:1'));
  });

  it('gives who enters the pieces of who leaves when only heroes change', () => {
    assert.deepEqual(acts('heroes'), ['partySwap:3:1', 'equipTo:102:3', 'abilSet:3:4', 'abilSet:3:1']);
  });
});

describe('refine', () => {
  it('costs what the Forge charges', () => {
    const sure = refineCost(4, 0, 3);
    assert.deepEqual([sure.fragments, sure.gold, sure.noFail, sure.maxFragments], [60, 6000 * 7, 1, 60]);
    const risky = refineCost(4, 3, 5);
    assert.ok(risky.fragments === 90 && risky.likelyFragments > 90 && risky.maxFragments > risky.likelyFragments);
    assert.ok(Math.abs(risky.noFail - 0.8 * 0.65) < 1e-9);
  });

  it('stops at the level asked and goes back to the tab', async () => {
    const save = world();
    const { actions, log } = game({ a: save });
    await actions.refine('a', [{ itemId: 101, to: 2 }], { fragments: 30, gold: 18_000 });
    assert.equal(save.items[0].rf, 2);
    assert.deepEqual([actions.snapshot.a.status, save.frag, log.at(-1)], ['done', 470, 'a:tab']);
  });

  it('never spends past the confirmed cost, and gives up after three clicks without an answer', async () => {
    const save = world({ frag: 100_000, gold: 1e9 });
    save.items[0].rf = 3;
    const failing = game({ a: save }, { fail: true });
    await failing.actions.refine('a', [{ itemId: 101, to: 5 }], { fragments: 200, gold: 1e9 });
    assert.equal(failing.actions.snapshot.a.status, 'stopped');
    assert.ok(100_000 - save.frag <= 200);
    const mute = game({ a: world() }, { mute: true });
    await mute.actions.refine('a', [{ itemId: 101, to: 2 }], { fragments: 30, gold: 18_000 });
    assert.equal(mute.log.filter((one) => one.endsWith('fgRefine')).length, 3);
    assert.equal(mute.actions.snapshot.a.status, 'stopped');
  });

  it('goes on when the server of the game takes longer than one look', async () => {
    for (const slowMs of [30_000, 80_000, 150_000]) {
      const save = world();
      const { actions, log } = game({ a: save }, { slowMs });
      await actions.refine('a', [{ itemId: 101, to: 2 }], { fragments: 1000, gold: 1e9 });
      assert.deepEqual([actions.snapshot.a.status, save.items[0].rf, log.filter((line) => line === 'a:fgRefine').length], ['done', 2, 2], String(slowMs));
    }
  });

  it('stops when something is missing or the game wants a person', async () => {
    const poor = game({ a: world({ frag: 15 }) });
    await poor.actions.refine('a', [{ itemId: 101, to: 2 }], { fragments: 30, gold: 18_000 });
    assert.match(poor.actions.snapshot.a.error ?? '', /fragmentos/);
    const human = game({ a: world() });
    human.ask('human');
    await human.actions.refine('a', [{ itemId: 101, to: 2 }], { fragments: 30, gold: 18_000 });
    assert.deepEqual([human.log, human.actions.snapshot.a.status], [[], 'stopped']);
  });
});

describe('combine', () => {
  const ALL = Array.from({ length: 2000 }, (_, id) => id);
  const bag = (): World => world({ items: [item(101, 4, { eq: 1 }), ...Array.from({ length: 12 }, (_, i) => item(201 + i, 0)), item(301, 0, { lk: true }), item(302, 0, { pn: 1 }), item(303, 0, { rf: 1 }), item(304, 0, { nm: 'Presa da Hidra' }), item(401, 2)], presets: [{ eq: { 1: { arma: 206 } } }] });

  it('leaves out what is worn, locked, pinned, refined, of another team or wanted', () => {
    assert.deepEqual(fusePool(parsed(bag()), 0, new Set([205])).map((one) => one.id), [201, 202, 203, 204, 207, 208, 209, 210, 211, 212]);
    const plan = fusePlan(parsed(bag()), 3, new Set([205]));
    assert.deepEqual([plan.rows.map((row) => row.have), plan.kept], [[10, 0, 1], 1]);
    assert.ok(plan.fusions >= 2 && plan.results.length === 4);
  });

  it('leaves out heroes that are trained, dressed, locked, in any team or wanted', () => {
    const hero = (id: number, more: Record<string, unknown> = {}) => ({ id, a: 1, r: 0, lv: 1, b: [id], eq: {}, ...more });
    const heroes = [hero(1), hero(2), hero(3), hero(4), hero(5, { lv: 20 }), hero(6, { eq: { arma: 9 } }), hero(7, { lk: true }), hero(8, { ex: 1 }), hero(9), hero(10), hero(11), hero(12, { r: 1 })];
    const save = { heroes, items: [], party: [9], presets: [{ ids: [10] }] } as unknown as Parameters<typeof fusePool>[0];
    assert.deepEqual(fusePool(save, 0, new Set([11]), 'hero').map((one) => one.id), [1, 2, 3, 4]);
    const plan = fusePlan(save, 1, new Set([11]), null, 'hero');
    assert.deepEqual([plan.items.map((one) => one.id), plan.fusions, plan.kept], [[1, 2, 3, 4], 1, 1]);
  });

  it('runs four accounts at once, each with its own state', async () => {
    const saves = { a: bag(), b: bag(), c: bag(), d: { ...bag(), items: [] } };
    const { actions, log } = game(saves, { delay: 1 });
    await Promise.all(Object.keys(saves).map((id) => actions.fuse(id, both(3), ALL)));
    assert.deepEqual(Object.values(actions.snapshot).map((job) => job.status), ['done', 'done', 'done', 'stopped']);
    for (const id of ['a', 'b', 'c'] as const) {
      const left = saves[id].items.map((one) => one.id);
      assert.ok([101, 205, 206, 301, 302, 303, 304].every((one) => left.includes(one)));
      assert.equal(fusePool(parsed(saves[id]), 0, new Set([205])).length, 2);
    }
    const starts = ['a', 'b', 'c'].map((id) => log.indexOf(`${id}:fgFuse`));
    const ends = ['a', 'b', 'c'].map((id) => log.lastIndexOf(`${id}:fgFuse`));
    assert.ok(Math.max(...starts) < Math.min(...ends));
  });

  it('consumes only what was in the confirmation, even when the same kind drops meanwhile', async () => {
    const save = bag();
    const shown = fusePlan(parsed(save), 1, new Set([205])).items;
    assert.deepEqual([shown.length, shown[0].name, shown[0].rarity], [10, 'Arco do Andarilho', 0]);
    const { actions } = game({ a: save }, { drop: item(900, 0) });
    await actions.fuse('a', both(1), [201, 202, 203, 204, 101, 301]);
    assert.equal(actions.snapshot.a.status, 'done');
    assert.deepEqual(save.items.filter((one) => one.id < 1000).map((one) => one.id), [101, 205, 206, 207, 208, 209, 210, 211, 212, 301, 302, 303, 304, 401, 900]);
  });

  it('uses "Combinar todos" of the game with VIP, and never when it would take a wanted item', async () => {
    const free = (): World => world({ vipEnd: 9e15, items: [item(101, 4, { eq: 1 }), ...Array.from({ length: 40 }, (_, i) => item(301 + i, 0)), item(401, 3)] });
    const wanted = free();
    wanted.items.push(item(205, 0));
    const { actions, log } = game({ a: free(), b: wanted });
    await Promise.all(['a', 'b'].map((id) => actions.fuse(id, both(3), ALL)));
    const count = (act: string): number => log.filter((line) => line === act).length;
    assert.deepEqual([actions.snapshot.a.status, actions.snapshot.b.status], ['done', 'done']);
    assert.ok(count('a:fgFuseAll') >= 3 && count('a:fgFuse') <= 3, log.filter((line) => line.startsWith('a')).join());
    assert.equal(log.slice(0, log.indexOf('b:fgFuse')).filter((line) => line === 'b:fgFuseAll').length, 0);
    assert.ok(wanted.items.some((one) => one.id === 205));
  });

  it('combines pets, and leaves out the ones with a hero, with a skin, on sale or wanted', async () => {
    const pet = (r: number, more: object = {}) => ({ sp: 'rubi', r, ln: ['dano'], ...more });
    const kennel = (vipEnd: number, extra: Record<string, object>): World =>
      world({ vipEnd, pets: { p1: pet(0), ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${i}`, pet(0)])), ...extra } });
    const held = { good: pet(0), skin: pet(0, { sk: 'fenix' }), sale: pet(0, { vs: 'x', vl: 9e15 }) };
    const plan = fusePlan(parsed(kennel(0, held)), 1, new Set(['good']), null, 'pet');
    assert.deepEqual([plan.items.length, plan.items[0], plan.fusions, plan.kept], [9, { id: 'k0', name: 'Rubi', rarity: 0 }, 2, 1]);
    const saves = { a: kennel(9e15, held), b: kennel(9e15, {}) };
    const { actions, log } = game(saves);
    const all = Array.from({ length: 9 }, (_, i) => `k${i}`);
    await Promise.all((['a', 'b'] as const).map((id) => actions.fuse(id, { gear: 6, pets: 1 }, [], [], all)));
    assert.deepEqual([actions.snapshot.a.status, actions.snapshot.b.status], ['done', 'done']);
    for (const key of ['p1', ...Object.keys(held)]) assert.ok(key in saves.a.pets, key);
    assert.ok('p1' in saves.b.pets && log.includes('b:fgPetFuseAll') && !log.includes('a:fgPetFuseAll'));
    assert.equal(log.filter((line) => line === 'a:fgPetFuse').length, 2);
    assert.equal(Object.keys(saves.a.pets).length, 4 + 1 + 2);
  });

  it('holds only the account that is busy', async () => {
    const { actions } = game({ a: bag(), b: bag() }, { delay: 2 });
    const first = actions.fuse('a', both(3), ALL);
    await assert.rejects(actions.refine('a', [{ itemId: 101, to: 1 }], { fragments: 10, gold: 6000 }));
    await actions.refine('b', [{ itemId: 101, to: 1 }], { fragments: 10, gold: 6000 });
    assert.equal(actions.snapshot.b.status, 'done');
    await first;
  });
});

describe('experience transfer', () => {
  it('uses the best consumable and predicts the level', () => {
    const save = world({ party: [2, 3] });
    save.heroes[0].eq = {};
    const [plan] = transferPlans(parsed(save), [{ fromHeroId: 1, toHeroId: 3 }]);
    const total = Array.from({ length: 49 }, (_, i) => xpToNext(i + 1, 2)).reduce((a, b) => a + b, 0);
    assert.deepEqual([plan.kind, plan.blocked, plan.experience], ['xp80', null, Math.floor(total * 0.8)]);
    assert.ok(plan.levelAfter > 40 && plan.levelAfter < 50);
  });

  it('never consumes a hero in a team, locked, with items or chosen by the analysis', async () => {
    const pair = { fromHeroId: 1, toHeroId: 3 };
    const reason = (save: World, wanted: number[] = []) => transferPlans(parsed(save), [pair], new Set(wanted))[0].blocked;
    assert.equal(reason(world()), 'in-use');
    assert.equal(reason(world({ party: [2, 3] })), 'equipped');
    const free = world({ party: [2, 3] });
    free.heroes[0].eq = {};
    assert.deepEqual([reason(free), reason(free, [1])], [null, 'wanted']);
    const { actions, log } = game({ a: free }, { wanted: [1] });
    await actions.transfer('a', { ...pair, fromLabel: transferPlans(parsed(free), [pair])[0].fromLabel });
    assert.deepEqual([actions.snapshot.a.status, log.includes('a:xferDo'), free.heroes.length], ['stopped', false, 3]);
    free.heroes[0].lk = true;
    assert.equal(reason(free), 'locked');
  });

  it('consumes only the hero that was confirmed', async () => {
    const save = world({ party: [2, 3] });
    save.heroes[0].eq = {};
    const { actions, log } = game({ a: save });
    const { fromLabel, levelAfter } = transferPlans(parsed(save), [{ fromHeroId: 1, toHeroId: 3 }])[0];
    await actions.transfer('a', { fromHeroId: 1, toHeroId: 3, fromLabel: 'Outro Comum Nv 9' });
    assert.deepEqual([actions.snapshot.a.status, log.includes('a:xferDo')], ['stopped', false]);
    await actions.transfer('a', { fromHeroId: 1, toHeroId: 3, fromLabel });
    assert.deepEqual([actions.snapshot.a.status, save.heroes.map((one) => one.id), save.heroes[1].lv], ['done', [2, 3], levelAfter]);
  });
});

describe('extract', () => {
  const idle = (): World => world({
    presets: [{ eq: { arma: 908 } }],
    items: [
      item(101, 4, { eq: 1, rf: 3, rfF: 60, rfG: 42_000 }), item(102, 4, { eq: 2 }), item(205, 3, { rf: 3, rfF: 60, rfG: 17_500 }),
      item(901, 3, { rf: 3, rfF: 60, rfG: 17_500 }), item(902, 5, { rf: 4, rfF: 141, rfG: 9_001 }), item(903, 0, { rfF: 90, rfG: 11 }),
      item(904, 3), item(905, 3, { rf: 3, rfF: 60, lk: true }), item(906, 3, { rf: 3, rfF: 60, pn: 1 }), item(907, 3, { rf: 3, rfF: 60, vs: 'x' }), item(908, 3, { rf: 3, rfF: 60 }), item(909, 3, { rf: 3, rfF: 60, nm: 'Presa da Hidra' }),
    ],
  });

  it('offers only refined pieces nobody uses, with half of what was spent on them', () => {
    const rows = extractPool(parsed(idle()), new Set([205]));
    assert.deepEqual(rows.map(({ itemId, level, fragments, gold }) => [itemId, level, fragments, gold]), [[903, 0, 45, 5], [901, 3, 30, 8750], [902, 4, 70, 4500]]);
  });

  it('destroys only what was confirmed, still idle and at the same level', async () => {
    const save = idle();
    const { actions, log } = game({ a: save });
    await actions.extract('a', [{ itemId: 901, level: 3 }, { itemId: 902, level: 3 }, { itemId: 205, level: 3 }, { itemId: 101, level: 3 }]);
    assert.deepEqual([actions.snapshot.a.status, actions.snapshot.a.done, save.frag], ['done', 1, 530]);
    assert.deepEqual(log.filter((line) => line.includes('extract')), ['a:extract:901:3:30']);
    assert.ok([101, 205, 902].every((id) => save.items.some((one) => one.id === id)) && !save.items.some((one) => one.id === 901));
    await actions.extract('a', [{ itemId: 101, level: 3 }]);
    assert.match(actions.snapshot.a.error ?? '', /Nada para extrair/);
  });

  it('stops at the first one the game does not confirm, and leaves out the one put on meanwhile', async () => {
    const both = [{ itemId: 901, level: 3 }, { itemId: 902, level: 4 }];
    const held = game({ a: idle() }, { keeps: true });
    await held.actions.extract('a', both);
    assert.match(held.actions.snapshot.a.error ?? '', /não confirmou a extração/);
    assert.equal(held.log.filter((line) => line.includes('extract')).length, 1);
    const save = idle();
    const worn = game({ a: save }, { onWait: () => void (save.items.find((one) => one.id === 902)!.eq = 1) });
    await worn.actions.extract('a', both);
    assert.deepEqual([worn.actions.snapshot.a.status, save.items.some((one) => one.id === 902)], ['done', true]);
    assert.match(worn.actions.snapshot.a.lines.join(), /ficou de fora/);
  });
});

describe('refine analysis', () => {
  it('fights in the same isolated place as the other analyses', () => {
    const lab = readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'valor-lab.ts'), 'utf8');
    assert.match(lab, /SOURCES = \[[^\]]*'refino\.js'/);
  });

  it('asks the price to +6 of each piece of the team, and reads what each one pays', () => {
    const save = world({ party: [1, 2] });
    save.items[0].rf = 6;
    save.items[1].rf = 3;
    const { fragments, costs } = bestRefineCosts(text(save))!;
    assert.deepEqual([fragments, Object.keys(costs)], [500, ['102']]);
    assert.equal(costs[102], refineCost(4, 3, 6).likelyFragments);
    const out = { fase: 9, chefe: 19, pecas: [{ id: 102, ganho: 0.04, margem: 0.01 }, { id: 999, ganho: 1, margem: 0 }], juntas: { ids: [102], ganho: 0.05, margem: 0.01, xp: [10, 12], vit: [0.5, 0.6], dano: [0.8, 0.9] } };
    const report = parseValorRefine(JSON.stringify(out), text(save))!;
    assert.deepEqual(report.pieces.map(({ itemId, rarity, from, gain, margin }) => [itemId, rarity, from, gain, margin]), [[102, 4, 3, 0.04, 0.01]]);
    assert.deepEqual(report.together?.wins, [0.5, 0.6]);
    assert.equal(parseValorRefine('{', text(save)), null);
  });
});

describe('clicks that spend', () => {
  /** The Forge of the game as its screen shows it: one choice for everybody. */
  function forge(more: { eats?: number; disabled?: boolean; needs?: string; label?: string; side?: Record<string, string> } = {}) {
    const ui = { tab: 'refino', kind: 'item', r: 0, sel: 0, pick: [] as string[] };
    const pool: Record<string, string[]> = { item: ['1', '2', '3', '4', '5'], hero: ['11', '12', '13', '14'], pet: ['a', 'b', 'c', 'd'] };
    const pressed: string[] = [];
    const el = (id: string) => ({ dataset: { id }, disabled: more.disabled === true, textContent: more.label ?? 'Refinar para +3' });
    const find = (selector: string) => {
      const what = selector.replace('#panel ', '').replace(':not([data-same])', '');
      if (what === '[data-act="fgKind"].on') return [el(ui.kind)];
      if (what === '[data-act="fgR"].on') return [el(String(ui.r))];
      if (what === '[data-act="fgSel"].on') return ui.sel ? [el(String(ui.sel))] : [];
      if (what === '[data-act="fgTab"].on') return [el(ui.tab)];
      if (what.startsWith('.fg-side ')) return [{ textContent: (more.side ?? { h3: 'Arco +3', '.fg-cost b': '+30' })[what.slice(9)] ?? '' }];
      if (what === '.fg-pick [data-id]') return ui.pick.map(el);
      if (what === '.fg-grid.wide [data-id]') return pool[ui.kind].map(el);
      return [el('')];
    };
    const doc = { querySelectorAll: find, querySelector: (selector: string) => find(selector)[0] ?? null } as unknown as Document;
    const press = (_doc: Document, action: Record<string, string | number | undefined>): void => {
      // Right after a drag the game swallows one click.
      if (more.eats && more.eats-- > 0) return;
      const { act } = action;
      if (act === 'fgKind') Object.assign(ui, { kind: String(action.v), pick: [] });
      else if (act === 'fgR') Object.assign(ui, { r: Number(action.v), pick: [] });
      else if (act === 'fgPick' || act === 'fgPetPick') ui.pick.push(String(action.id));
      else if (act === 'fgGo' || act === 'fgSel') ui.sel = Number(action.id);
      else if (act === 'fgTab') Object.assign(ui, { tab: String(action.v), sel: 0 });
      else if (act !== 'tab' && act !== 'closeModal') pressed.push(String(act));
    };
    return { ui, pool, pressed, run: (order: ValorSpend, until = Infinity) => spendInPage(doc, order, until, press, () => ({ needs: more.needs ?? null })) };
  }
  const four: ValorSpend = { kind: 'fuse', what: 'item', rarity: 0, ids: [1, 2, 3, 4], all: false };

  it('chooses again whatever the person or a reload left chosen', () => {
    const { ui, pressed, run } = forge();
    Object.assign(ui, { kind: 'hero', r: 3, pick: ['11'] });
    assert.deepEqual([run(four), pressed, ui.kind, ui.pick], ['done', ['fgFuse'], 'item', ['1', '2', '3', '4']]);
  });

  it('presses nothing when the Forge shows anything else than what was confirmed', () => {
    const all = (ids: number[]): ValorSpend => ({ kind: 'fuse', what: 'item', rarity: 0, ids, all: true });
    for (const [made, order, answer] of [
      [forge(), all([1, 2, 3, 4]), 'other'], // 5 was unlocked after the save was read
      [forge({ eats: 1 }), { kind: 'refine', id: 7, level: 2 }, 'other'], // the click that chooses was swallowed
      [forge(), { kind: 'refine', id: 7, level: 1 }, 'other'], // somebody already refined it
      [forge({ disabled: true }), { kind: 'refine', id: 7, level: 2 }, 'busy'],
      [forge({ label: 'Melhorar' }), { kind: 'refine', id: 7, level: 2 }, 'other'],
      [forge({ needs: 'human' }), four, 'person'],
    ] as Array<[ReturnType<typeof forge>, ValorSpend, string]>) assert.deepEqual([made.run(order), made.pressed], [answer, []]);
    const swallowed = forge({ eats: 3 });
    swallowed.ui.kind = 'hero';
    assert.deepEqual([swallowed.run(four), swallowed.pressed], ['other', []]);
    const late = forge();
    assert.deepEqual([late.run(four, Date.now() - 1), late.pressed], ['late', []]);
    const right = forge();
    assert.deepEqual([right.run(all([1, 2, 3, 4, 5])), right.run({ kind: 'refine', id: 7, level: 2 }), right.pressed], ['done', 'done', ['fgFuseAll', 'fgRefine']]);
  });

  it('extracts only the piece on screen, free, at the level and for the fragments confirmed', () => {
    const order: ValorSpend = { kind: 'extract', id: 7, level: 3, fragments: 30 };
    const good = { h3: 'Arco +3', '.fg-cost b': '+30' };
    for (const side of [{ ...good, h3: 'Arco +4' }, { ...good, h3: 'Arco' }, { ...good, '.fg-cost b': '+45' }, { ...good, '.fg-danger': 'Atenção: será DESTRUÍDO. Ele está equipado e vai sair do herói.' }]) {
      const made = forge({ side });
      assert.deepEqual([made.run(order), made.pressed], ['other', []], JSON.stringify(side));
    }
    const locked = forge({ disabled: true });
    assert.deepEqual([locked.run(order), locked.pressed], ['busy', []]);
    const right = forge();
    assert.deepEqual([right.run(order), right.pressed, right.ui.sel], ['done', ['fgExtract'], 7]);
  });

  it('opens eggs only with a button the Pets tab shows ready', () => {
    const run = (buttons: Array<{ disabled?: boolean; dataset: Record<string, string> }>, what: 'common' | 'ready' | 'waiting') => {
      const pressed: object[] = [];
      const doc = { querySelectorAll: () => buttons, querySelector: () => null } as unknown as Document;
      return [spendInPage(doc, { kind: 'eggs', what }, Infinity, (_doc, action) => void pressed.push(action), () => ({ needs: null })), pressed.filter((one) => !/tab|closeModal/.test(JSON.stringify(one)))];
    };
    assert.deepEqual(run([{ dataset: { n: '1' } }, { dataset: { n: '10' } }], 'common'), ['done', [{ act: 'etrOpen', n: '10' }]]);
    assert.deepEqual(run([{ dataset: { i: '2' } }], 'ready'), ['done', [{ act: 'ptHatch', i: '2' }]]);
    assert.deepEqual(run([{ dataset: {}, disabled: true }], 'waiting'), ['busy', []]);
    assert.deepEqual(run([], 'common'), ['other', []]);
  });

  it('are pressed only there', () => {
    const source = readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'valor-actions.ts'), 'utf8');
    assert.doesNotMatch(source, /fgRefine|fgExtract|fgFuse|fgPetFuse|xferDo|openAllVip|etrOpen|ptHatch|ptInc/);
  });

  it('"Parar" is heard during a fight and while the save is read', async () => {
    const free = (): World => { const save = world({ party: [2, 3] }); save.heroes[0].eq = {}; return save; };
    const { fromLabel } = transferPlans(parsed(free()), [{ fromHeroId: 1, toHeroId: 3 }])[0];
    for (const when of ['onWait', 'onRead'] as const) {
      const save = free();
      const options: Parameters<typeof game>[1] = { fights: when === 'onWait' ? 3 : 0 };
      const { actions, log } = game({ a: save }, options);
      // In the reading: the last one, after the game was made to save (the press without `act`).
      options[when] = () => void ((when === 'onWait' || log.includes('a:undefined')) && actions.stop('a'));
      await actions.transfer('a', { fromHeroId: 1, toHeroId: 3, fromLabel });
      assert.deepEqual([actions.snapshot.a.status, log.includes('a:xferDo'), save.heroes.length], ['stopped', false, 3], when);
    }
  });

  it('gives up after a few tries that the Forge did not accept', async () => {
    const save = world();
    const { actions, log } = game({ a: save }, { answers: 'other' });
    await actions.refine('a', [{ itemId: 101, to: 2 }], { fragments: 30, gold: 18_000 });
    assert.deepEqual([actions.snapshot.a.status, log.filter((line) => line === 'a:other').length, save.frag], ['stopped', 3, 500]);
    assert.match(actions.snapshot.a.error ?? '', /Forja/);
  });
});

describe('every chest', () => {
  const full = (more: Partial<World> = {}): World => world({ vipEnd: 9e15, chests: { branco: 663, azul: 169, dourado: 80, vermelho: 9 }, dchests: [], invCap: 200, heroCap: 200, ...more });
  const opens = (log: string[]): number => log.filter((line) => line === 'a:openAllVip').length;

  it('counts them by colour, and knows what stops the game', () => {
    const plan = chestPlan(parsed(full({ dchests: [{ c: 'azul', slot: 'arma' }], chests: { branco: 3, azul: 0, dourado: 1, vermelho: 0 } })), 1);
    assert.deepEqual([plan.rows, plan.total, plan.vip], [[{ kind: 'branco', count: 3 }, { kind: 'dourado', count: 1 }, { kind: 'dungeon', count: 1 }], 5, true]);
    assert.equal(chestFull(parsed(full())), null);
    assert.equal(chestFull(parsed(full({ invCap: 4 }))), 'item');
    assert.equal(chestFull(parsed(full({ heroCap: 4 }))), 'hero');
    // Only items come out of the ones of the dungeons.
    assert.equal(chestFull(parsed(full({ heroCap: 4, chests: { branco: 0, azul: 0, dourado: 0, vermelho: 0 }, dchests: [{ c: 'azul', slot: 'arma' }] }))), null);
  });

  it('opens and combines in turns until none is left, and keeps what was wanted', async () => {
    const save = full();
    save.items.push(item(205, 0), item(206, 0, { lk: true }));
    const { actions, log } = game({ a: save });
    await actions.open('a', chests(3, 'both'));
    const state = actions.snapshot.a;
    assert.deepEqual([state.status, state.error, chestPlan(parsed(save)).total, state.done, state.total], ['done', null, 0, 921, 921]);
    assert.ok(opens(log) >= 5 && save.items.length < 60, `${opens(log)} ${save.items.length}`);
    for (const rarity of [0, 1, 2]) assert.ok(fusePool(parsed(save), rarity, new Set([205])).length < 4, String(rarity));
    for (const id of [101, 102, 205, 206]) assert.ok(save.items.some((one) => one.id === id), String(id));
    assert.equal(log.at(-1), 'a:tab');
  });

  it('leaves alone what comes out at the chosen rarity or above', async () => {
    let made = 0;
    const save = full({ chests: { branco: 60, azul: 0, dourado: 0, vermelho: 0 } });
    const { actions } = game({ a: save }, { loot: () => ({ r: (made += 1) % 2 ? 0 : 3 }) });
    await actions.open('a', chests(3, 'both'));
    assert.equal(actions.snapshot.a.status, 'done');
    assert.ok(save.items.filter((one) => one.r === 3).length >= 30);
  });

  it('above Epic takes the Epics of the chests, never the ones that were there and were not confirmed', async () => {
    const save = full({ chests: { branco: 8, azul: 0, dourado: 0, vermelho: 0 } });
    save.items.push(...[401, 402, 403, 404].map((id) => item(id, 3)));
    const { actions } = game({ a: save }, { loot: () => ({ r: 3 }) });
    await actions.open('a', chests(4, 'item'));
    assert.equal(actions.snapshot.a.status, 'done');
    assert.deepEqual(save.items.filter((one) => one.r === 3).map((one) => one.id), [401, 402, 403, 404]);
  });

  it('stops and says how many stay when there is no room, no more from the server, no VIP or no chest', async () => {
    const stopped = async (save: World, options: Parameters<typeof game>[1], what: 'item' | 'both' = 'both') => {
      const { actions, log } = game({ a: save }, options);
      await actions.open('a', chests(3, what));
      assert.equal(actions.snapshot.a.status, 'stopped');
      return { error: actions.snapshot.a.error ?? '', clicks: opens(log) };
    };
    assert.match((await stopped(full({ invCap: 60 }), { loot: () => ({ r: 4 }) })).error, /Mochila cheia.*: 86\d baús/);
    assert.match((await stopped(full({ heroCap: 4 }), {}, 'item')).error, /Sem vagas de herói.*: 921 baús/);
    const hour = await stopped(full(), { quota: 300, refuses: 'O servidor libera 90 Baús Brancos por hora.' });
    assert.match(hour.error, /621 continuam guardados\. O servidor libera 90/);
    assert.ok(hour.clicks <= 6, String(hour.clicks));
    assert.deepEqual(await stopped(full({ vipEnd: 0 }), {}).then(({ error, clicks }) => [/VIP/.test(error), clicks]), [true, 0]);
    assert.match((await stopped(full({ chests: { branco: 0, azul: 0, dourado: 0, vermelho: 0 } }), {})).error, /Não há baús/);
  });

  describe('eggs', () => {
    const pet = (r = 0, more: object = {}) => ({ sp: 'rubi', r, ln: ['dano'], ...more });
    const nest = (more: Partial<World> = {}): World => full({ pets: { p1: pet(), good: pet(), shiny: pet(0, { br: 1 }) }, ...more });
    const order = (open: ValorOpenOrder['open'], pets: string[] = []): ValorOpenOrder => ({ open, goals: { gear: 5, pets: 3 }, combine: 'both', items: [], heroes: [], pets });
    const free = (save: World, below: number): number => Object.values(save.pets).filter((one) => { const { r, br } = one as { r: number; br?: number }; return r < below && !br; }).length;

    it('opens them all, combines the pets that came out and touches no chest', async () => {
      const save = nest();
      const eggs = { a: { common: 30, ready: 2, waiting: 1, most: 20 } };
      const { actions, log } = game({ a: save }, { eggs });
      assert.equal((await actions.plan('a', {}))?.eggs, 32);
      await actions.open('a', order('eggs'));
      const state = actions.snapshot.a;
      assert.deepEqual([state.status, state.error, state.done, state.total], ['done', null, 32, 32]);
      assert.deepEqual([eggs.a.common, eggs.a.ready, eggs.a.waiting, opens(log)], [0, 0, 0, 0]);
      for (const key of ['p1', 'good', 'shiny']) assert.ok(key in save.pets, key);
      // At most 3 left over in each of the three rarities, besides the two kept.
      assert.ok(free(save, 3) <= 2 + 9, String(free(save, 3)));
      assert.ok(Object.values(save.pets).filter((one) => (one as { br?: number }).br).length >= 3);
    });

    it('takes the free pets that were there only when they were in the confirmation', async () => {
      const save = nest({ vipEnd: 0, pets: { p1: pet(), ...Object.fromEntries(['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'].map((key) => [key, pet()])) } });
      const { actions } = game({ a: save }, { eggs: { a: { common: 0, ready: 0, waiting: 0, most: 80 } } });
      await actions.open('a', order('eggs', ['k1', 'k2', 'k3', 'k4']));
      assert.equal(actions.snapshot.a.status, 'done');
      assert.deepEqual(['k1', 'k4', 'k5', 'k8'].map((key) => key in save.pets), [false, false, true, true]);
    });

    it('opens the eggs and the chests in one go, each with its own rarity', async () => {
      const save = nest({ chests: { branco: 40, azul: 0, dourado: 0, vermelho: 0 } });
      const { actions, log } = game({ a: save }, { loot: () => ({ r: 3 }), eggs: { a: { common: 12, ready: 0, waiting: 0, most: 80 } } });
      await actions.open('a', order('all'));
      const state = actions.snapshot.a;
      assert.deepEqual([state.status, state.error, state.done, state.total], ['done', null, 52, 52]);
      assert.ok(log.indexOf('a:common') < log.indexOf('a:openAllVip'));
      assert.ok(save.items.filter((one) => one.r === 3).length < 4);
    });

    it('what stops the eggs does not stop the chests, and is said at the end', async () => {
      const save = nest({ chests: { branco: 8, azul: 0, dourado: 0, vermelho: 0 } });
      const { actions, log } = game({ a: save }, { eggs: { a: { common: 5, ready: 0, waiting: 0, most: 80, shut: true } } });
      await actions.open('a', order('all'));
      assert.deepEqual([actions.snapshot.a.status, chestPlan(parsed(save)).total, log.filter((line) => line === 'a:common').length], ['stopped', 0, 2]);
      assert.match(actions.snapshot.a.error ?? '', /mais ovos agora: 5 continuam/);
    });

    it('stops when no pet fits and none can be combined, when there is none, and when the tab does not load', async () => {
      const error = async (save: World, eggs: NonNullable<Parameters<typeof game>[1]>['eggs']): Promise<string> => {
        const { actions } = game({ a: save }, { eggs });
        await actions.open('a', order('eggs'));
        assert.equal(actions.snapshot.a.status, 'stopped');
        return actions.snapshot.a.error ?? '';
      };
      assert.match(await error(nest(), { a: { common: 7, ready: 0, waiting: 0, most: 3 } }), /Sem espaço para mais pets.*: 7 ovos/);
      assert.match(await error(nest(), { a: { common: 0, ready: 0, waiting: 0, most: 80 } }), /Não há ovos/);
      assert.match(await error(nest(), {}), /não mostrou os pets/);
    });

    it('"Parar" in the eggs does not go on to the chests', async () => {
      const options: Parameters<typeof game>[1] = { eggs: { a: { common: 30, ready: 0, waiting: 0, most: 80 } } };
      const { actions, log } = game({ a: nest() }, options);
      options.onRead = () => void (log.includes('a:common') && actions.stop('a'));
      await actions.open('a', order('all'));
      assert.deepEqual([actions.snapshot.a.status, opens(log)], ['stopped', 0]);
    });
  });

  it('"Parar" is heard between two openings', async () => {
    const save = full();
    const options: Parameters<typeof game>[1] = {};
    const { actions, log } = game({ a: save }, options);
    options.onWait = () => void (opens(log) > 0 && actions.stop('a'));
    await actions.open('a', chests(3, 'both'));
    assert.deepEqual([actions.snapshot.a.status, opens(log)], ['stopped', 1]);
  });

  it('presses only the button of the game that is on, and hears what it says after', () => {
    const run = (button: { on: boolean; disabled: boolean } | null) => {
      const pressed: string[] = [];
      const doc = { querySelectorAll: () => [], querySelector: () => button && { disabled: button.disabled, classList: { contains: () => button.on } } } as unknown as Document;
      return [spendInPage(doc, { kind: 'chests' }, Infinity, (_doc, { act }) => void pressed.push(String(act)), () => ({ needs: null })), pressed.includes('openAllVip')];
    };
    assert.deepEqual([run({ on: true, disabled: false }), run({ on: false, disabled: false }), run({ on: true, disabled: true }), run(null)], [['done', true], ['other', false], ['busy', false], ['other', false]]);
    const says = (toasts: string[], stop?: string | null) => {
      const el = { querySelector: () => (stop ? { textContent: stop } : null) };
      return readValorPage({ defaultView: null, querySelectorAll: (what: string) => (what.includes('toast') ? toasts.map((textContent) => ({ textContent })) : []), querySelector: (what: string) => (what.includes('#cxg') && stop !== undefined ? el : null) } as unknown as Document).chests;
    };
    assert.deepEqual([says(['+1 Baú Azul! Abra na aba Baús.', 'Abrindo muitos baús seguidos: continua em 5s…']), says([], null), says([], 'Sem espaço'), says(['O servidor liberou o máximo de baús desta hora.'])], [null, '', 'Sem espaço', 'O servidor liberou o máximo de baús desta hora.']);
  });
});

describe('apply, refine and farm', () => {
  const save = (extra: object): string => JSON.stringify({ party: [1], heroes: [{ id: 1, lv: 40 }], items: [], prog: { max: 60, cur: 59, auto: false }, rend: { 59: { t: 100, w: 2, l: 0, p: bossPower(59), at: 5 } }, ...extra });
  const run = async (options: { status?: string; refine?: string | null; saves?: string[] }) => {
    const log: string[] = [];
    const saves = options.saves ?? [save({})];
    const error = await applyRefineAndFarm({
      apply: async () => (log.push('apply'), { status: options.status ?? 'done', error: null }),
      refine: async () => (log.push('refine'), options.refine ?? null),
      read: async () => (saves.length > 1 ? saves.shift()! : saves[0]),
      goTo: async (stage) => void log.push(`go ${stage}`),
      wait: async () => undefined,
    }).then(() => null, (reason: Error) => reason.message);
    return { log, error };
  };

  it('starts each step only after the one before was confirmed', async () => {
    assert.deepEqual((await run({ status: 'partial' })).log, ['apply']);
    const poor = await run({ refine: 'Faltam fragmentos' });
    assert.deepEqual(poor.log, ['apply', 'refine']);
    assert.match(poor.error ?? '', /Faltam fragmentos/);
    assert.deepEqual((await run({})).log, ['apply', 'refine', 'go 59']);
  });

  it('changes boss after the first fight when the stronger team loses the chest', async () => {
    const weak = (at: number, power: number): string => save({ prog: { max: 80, cur: 59, auto: false }, rend: { 59: { t: 100, w: 2, l: 0, p: power, at } } });
    const first = farmStageOf(weak(5, bossPower(59) * 1.9));
    const strong = save({ prog: { max: 80, cur: first, auto: false }, rend: { [String(first)]: { t: 100, w: 3, l: 0, p: bossPower(79) * 1.9, at: 9 } } });
    const { log } = await run({ saves: [weak(5, bossPower(59) * 1.9), weak(5, bossPower(59) * 1.9), strong] });
    assert.deepEqual(log, ['apply', 'refine', `go ${first}`, 'go 79']);
    assert.notEqual(first, 79);
  });
});

it('keeps what the analysis puts on and refines', () => {
  assert.deepEqual(valorKeepIds({ party: [1], heroes: { 1: { eq: { arma: 5 } } } }, [{ itemId: 7 }]), [5, 7]);
});
