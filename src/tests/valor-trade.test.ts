import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createExclusive } from '../main/valor-actions';
import { ValorTrades, type TradeButton } from '../main/valor-trade';
import { orgGone, orgHolds, orgPassing, ValorShare, type ValorOrgReport } from '../shared/valor-org';
import { acceptInPage, placeInPage, setupToday, teamWithout, tradeBatches, tradeChoices, type ValorTradeAccept, type ValorTradePage, type ValorTradePut, type ValorTradeRun } from '../shared/valor-trade';
import { firstKey, planTrades, straightTrades, tradeCost, type ValorTradeMove } from '../shared/valor-trade-plan';
import type { ValorAction } from '../shared/valoridle-swaps';

type Raw = Record<string, any>;
const hero = (id: number, eq: Raw = {}): Raw => ({ id, a: id, r: 5, lv: 90, ab: [0, 1], eq, c: { o: `h${id}` } });
const item = (id: number, o: string, eq = 0): Raw => ({ id, nm: 'n', s: 'arma', r: 5, eq, c: { o } });

/** Accounts of a pretend game with its trade, one at a time: only `confirm` and `cancel`, the person's, close it. */
function game(options: { refuse?: string; stranger?: boolean; saves?: Record<string, Raw> } = {}) {
  const saves: Record<string, Raw> = options.saves ?? {
    p1: { v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [hero(1, { arma: 10 })], items: [item(10, 'a', 1), item(11, 'b')] },
    p2: { v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [hero(1, { arma: 10 })], items: [item(10, 'c', 1)] },
  };
  if (!options.saves) saves.p2.heroes[0].c.o = 'h1b';
  const ids = Object.keys(saves);
  for (const id of ids) saves[id].prof = { nick: `nick-${id}` };
  let trade: { id: string; sides: [string, string]; gives: Record<string, Raw[]> } | null = null;
  const otherOf = (id: string): string | null => (trade?.sides.includes(id) ? trade.sides.find((one) => one !== id)! : null);
  const said: Record<string, string> = Object.fromEntries(ids.map((id) => [id, '']));
  const pressed: string[] = [];
  const shown = new Set<string>();
  const chats = new Set<string>();
  let fresh = 500;
  const close = (swap: boolean): void => {
    const t = trade!;
    trade = null;
    shown.clear();
    const [a, b] = t.sides;
    for (const [side, other] of [[a, b], [b, a]]) for (const thing of t.gives[side]) saves[swap ? other : side][thing.ab ? 'heroes' : 'items'].push({ ...thing, id: (fresh += 1), eq: thing.ab ? {} : 0 });
  };
  const deps = {
    read: async (id: string) => JSON.stringify(saves[id]).padEnd(300),
    inspect: async () => ({ tab: 'jogar', fight: '', needs: null, inputAt: 0 }),
    press: async (id: string, action: ValorAction) => {
      if (action.act === 'partySwap') {
        saves[id].party[action.slot as unknown as number] = action.id;
        pressed.push(`${id} partySwap ${action.id}`);
      }
      if (action.act === 'eqRemove') {
        const wearer = saves[id].heroes.find((one: Raw) => one.id === action.h);
        saves[id].items.find((one: Raw) => one.id === wearer.eq[action.slot!]).eq = 0;
        delete wearer.eq[action.slot!];
      }
      if (action.act === 'equipTo') {
        const wearer = saves[id].heroes.find((one: Raw) => one.id === action.h);
        wearer.eq.arma = action.id;
        saves[id].items.forEach((one: Raw) => (one.eq = one.id === action.id ? wearer.id : 0));
      }
    },
    look: async (id: string): Promise<ValorTradePage> => {
      const theirs = otherOf(id);
      const t = trade && theirs && shown.has(id) ? trade : null;
      const chat = chats.has(id);
      return {
        chat,
        listed: chat,
        friends: chat ? ids.filter((one) => one !== id).map((one) => ({ u: one, n: `nick-${one}` })) : [],
        open: chat && trade && theirs ? [{ id: trade.id, n: `nick-${theirs}` }] : [],
        trade: t ? { n: `nick-${theirs}`, mine: t.gives[id].map((x) => x.c.o), theirs: t.gives[theirs!].map((x) => x.c.o) } : null,
        refused: false,
        said: said[id],
      };
    },
    tap: async (id: string, button: TradeButton) => {
      pressed.push(`${id} ${button.act}`);
      if (button.act === 'chatOpen') chats.add(id);
      else if (button.act === 'chatToggle') chats.delete(id);
      else if (button.act === 'chatTab' || button.act === 'trBack') return;
      else if (button.act === 'trOpenU') {
        if (options.refuse) return void (said[id] = options.refuse);
        trade ??= { id: 't1', sides: [id, button.u], gives: { [id]: [], [button.u]: [] } };
        shown.add(id);
      } else if (button.act === 'trShow') shown.add(id);
    },
    put: async (id: string, put: ValorTradePut, go: () => void) => {
      go();
      if (options.stranger) return 'other' as const;
      assert.deepEqual([put.trade, put.nick], [trade!.id, `nick-${otherOf(id)}`]);
      pressed.push(`${id} trPut`);
      if (put.kind === 'hero') {
        assert.ok(!saves[id].party.includes(put.id), 'the game refuses who is in the team');
        const from = saves[id].heroes.findIndex((one: Raw) => one.id === put.id);
        // The pieces stay in the account.
        for (const one of saves[id].items) if (one.eq === put.id) one.eq = 0;
        trade!.gives[id].push(...saves[id].heroes.splice(from, 1));
        return 'done' as const;
      }
      const at = saves[id].items.findIndex((one: Raw) => one.id === put.id);
      assert.equal(saves[id].items[at].eq, 0, 'the game refuses what is worn');
      trade!.gives[id].push(...saves[id].items.splice(at, 1));
      return 'done' as const;
    },
  };
  return { deps, saves, pressed, confirm: () => close(true), cancel: () => close(false), open: () => trade };
}

const sources = (saves: Record<string, Raw>) => ['p1', 'p2'].map((id) => ({ profileId: id, label: id, save: JSON.stringify(saves[id]) }));
/** Account 1 takes the weapon in use in account 2, and gives its spare one back. */
function answer(saves: Record<string, Raw>): ValorOrgReport {
  const share = new ValorShare(sources(saves), false);
  share.settle(0, { party: [1], heroes: { 1: { ab: [0, 1], eq: { arma: 2 * 100_000_000 + 10 } } } });
  share.settle(1, { party: [1], heroes: { 1: { ab: [0, 1], eq: { arma: 1 * 100_000_000 + 11 } } } });
  const moves = share.moves(0);
  return { heroes: false, finishedAt: 1, seconds: 1, moves, accounts: [0, 1].map((at) => share.account(at, moves, null, 0)) };
}

const start = (made: ReturnType<typeof game>, onRun: (run: ValorTradeRun) => void = () => {}) =>
  new ValorTrades({ ...made.deps, runExclusive: createExclusive(), wait: () => new Promise((resolve) => setImmediate(resolve)), labelOf: (id) => id, onChange: onRun });

describe('valoridle trades', () => {
  it('places both sides, waits for the person, and then puts the teams on', async () => {
    const made = game();
    const report = answer(made.saves);
    const seen: string[] = [];
    const trades = start(made, (run) => {
      if (seen.at(-1) !== run.status) seen.push(run.status);
      if (run.status === 'confirm') {
        assert.deepEqual([made.open()!.gives.p1.map((x) => x.c.o), made.open()!.gives.p2.map((x) => x.c.o)], [['b'], ['c']]);
        setImmediate(made.confirm);
      }
    });
    await trades.start(report, [], 'team');
    assert.equal(trades.snapshot?.error, null);
    assert.deepEqual(seen, ['placing', 'confirm', 'dressing', 'done']);
    const worn = (id: string): string => made.saves[id].items.find((one: Raw) => one.eq === 1).c.o;
    assert.deepEqual([worn('p1'), worn('p2')], ['c', 'b']);
  });

  it('brings the heroes that give EXP: out of the team first, the idle copy goes back, and only who sent gets a team', async () => {
    const made = game({
      saves: {
        p1: { v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [hero(1), { ...hero(2), a: 7, lv: 1, c: { o: 'copy' } }], items: [] },
        p2: { v: 1, vipEnd: 9e15, party: [1, 2], prog: { max: 1 }, set: {}, pets: {}, heroes: [{ ...hero(1, { arma: 10 }), a: 7, c: { o: 'giver' } }, { ...hero(2), a: 2, c: { o: 'stays' } }, { ...hero(3), a: 2, c: { o: 'same' } }, { ...hero(4), a: 4, r: 4, c: { o: 'heir' } }], items: [item(10, 'x', 1)] },
      },
    });
    const move = (id: number, mark: string, from: string, to: string) => ({ kind: 'hero' as const, id, name: mark, r: 5, level: 1, refine: 0, wornBy: '', uses: [], mark, from, to, spare: false });
    const setup = { party: ['o:copy', 'o:stays'], heroes: { 'o:copy': { ab: [0, 1], eq: { arma: 'o:x' }, pt: '' } } } as unknown as ValorOrgReport['accounts'][number]['setup'];
    const plan = { clear: true, moves: [move(1, 'giver', 'p2', 'p1'), move(2, 'copy', 'p1', 'p2')], accounts: [{ profileId: 'p1' }, { profileId: 'p2', setup }] };
    const [choice, ...more] = tradeChoices(plan, []);
    assert.deepEqual([more.length, choice.trades.length, choice.cost], [0, 1, [['p1', 1], ['p2', 1]]]);
    const trades = start(made, (run) => run.status === 'confirm' && setImmediate(made.confirm));
    await trades.start(plan, [], choice.step, {}, 'xp');
    assert.deepEqual([trades.snapshot?.error, trades.snapshot?.status, trades.snapshot?.plan, trades.snapshot?.main], [null, 'done', 'xp', 'p1']);
    // Hero 3 is the same character as one that stays: only 4 could take the place.
    assert.equal(made.pressed.find((line) => line.includes('partySwap')), 'p2 partySwap 4');
    assert.ok(made.saves.p1.heroes.some((one: Raw) => one.c.o === 'giver'));
    assert.deepEqual(made.saves.p1.party, [1]);
    const copy = made.saves.p2.heroes.find((one: Raw) => one.c.o === 'copy');
    assert.deepEqual([made.saves.p2.party, copy.eq], [[copy.id, 2], { arma: 10 }]);
  });

  it('puts back the team of who was going to send when the person cancels', async () => {
    const made = game({
      saves: {
        p1: { v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [hero(1)], items: [] },
        p2: { v: 1, vipEnd: 9e15, party: [1, 2], prog: { max: 1 }, set: {}, pets: {}, heroes: [{ ...hero(1, { arma: 10 }), a: 7, c: { o: 'giver' } }, { ...hero(2), c: { o: 'stays' } }, { ...hero(4), c: { o: 'heir' } }], items: [item(10, 'x', 1)] },
      },
    });
    const plan = { clear: true, moves: [{ kind: 'hero' as const, id: 1, name: 'giver', r: 5, level: 1, refine: 0, wornBy: '', uses: [], mark: 'giver', from: 'p2', to: 'p1', spare: false }], accounts: [{ profileId: 'p1' }, { profileId: 'p2' }] };
    let during: number[] = [];
    const trades = start(made, (run) => {
      if (run.status !== 'confirm') return;
      during = [...made.saves.p2.party];
      setImmediate(made.cancel);
    });
    await trades.start(plan, [], 'team', {}, 'xp');
    assert.match(trades.snapshot?.error ?? '', /cancelada/);
    const giver = made.saves.p2.heroes.find((one: Raw) => one.c.o === 'giver');
    assert.deepEqual([during, made.saves.p2.party, giver.eq], [[4, 2], [giver.id, 2], { arma: 10 }]);
  });

  it('says so when nobody can take the place of who leaves', () => {
    const save = { party: [1, 2], heroes: [{ ...hero(1), c: { o: 'giver' } }, hero(2), { ...hero(3), a: 2 }], items: [] };
    assert.deepEqual(teamWithout(JSON.stringify(save), [{ mark: 'giver' }]), { setup: { party: [1, 2], heroes: {} }, empty: 1 });
    assert.equal(teamWithout(JSON.stringify(save), [{ mark: 'other' }]), null);
  });

  it('stops when the person cancels, with everything back', async () => {
    const made = game();
    const report = answer(made.saves);
    const trades = start(made, (run) => run.status === 'confirm' && setImmediate(made.cancel));
    await trades.start(report, [], 'team');
    assert.equal(trades.snapshot?.status, 'stopped');
    assert.match(trades.snapshot?.error ?? '', /cancelada/);
    // The weapon that was taken off for the trade is on again.
    const armed = (id: string): string | undefined => made.saves[id].items.find((one: Raw) => one.id === made.saves[id].heroes[0].eq.arma)?.c.o;
    assert.deepEqual([armed('p1'), armed('p2')], ['a', 'c']);
    // Another round finds the piece by its mark, although its number changed.
    const again = start(made, (run) => run.status === 'confirm' && setImmediate(made.confirm));
    await again.start(report, [], 'team');
    assert.equal(again.snapshot?.error, null);
    assert.equal(again.snapshot?.status, 'done');
  });

  it('says what the game answered when it refuses, and stops on request while waiting', async () => {
    const refused = start(game({ refuse: 'Vocês não são amigos.' }));
    const made = game();
    await refused.start(answer(made.saves), [], 'team');
    assert.match(refused.snapshot?.error ?? '', /Vocês não são amigos/);
    const waiting: ValorTrades = start(made, (run) => run.status === 'confirm' && waiting.stop());
    await waiting.start(answer(made.saves), [], 'team');
    assert.equal(waiting.snapshot?.status, 'stopped');
    assert.match(waiting.snapshot?.error ?? '', /^Vagas de peça vazias em p2: \d\.$/);
    assert.ok(made.open(), 'the trade stays for the person to decide');
    // Its weapon waits inside the trade and there is no other: the person hears that the place is empty.
    assert.deepEqual(made.saves.p2.heroes[0].eq, {});
  });

  it('keeps the team it already dressed when a piece is missing in another account', async () => {
    const made = game({
      saves: {
        p1: { v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [hero(1, { arma: 10 })], items: [item(10, 'a', 1), item(11, 'b')] },
        p2: { v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [{ ...hero(1, { arma: 10 }), c: { o: 'old' } }, { ...hero(3), c: { o: 'new' } }], items: [item(10, 'c', 1)] },
      },
    });
    const move = (id: number, mark: string, from: string, to: string, wornBy = '') => ({ kind: 'item', id, name: mark, r: 5, level: 0, refine: 0, wornBy, uses: [], mark, from, to, spare: false });
    const team = (who: string, eq: Record<string, string>) => ({ party: [who], heroes: { [who]: { ab: [0, 1], eq, pt: '' } } });
    const report = {
      heroes: false, finishedAt: 1, seconds: 1,
      moves: [move(11, 'b', 'p1', 'p2'), move(10, 'c', 'p2', 'p1', 'x')],
      accounts: [{ profileId: 'p1', setup: team('o:h1', { arma: 'o:c', mouse: 'o:gone' }) }, { profileId: 'p2', setup: team('o:new', { arma: 'o:b' }) }],
    } as unknown as Parameters<ValorTrades['start']>[0];
    const trades = start(made, (run) => run.status === 'confirm' && setImmediate(made.confirm));
    await trades.start(report, [], 'team');
    assert.match(trades.snapshot?.error ?? '', /Montei os times/);
    // The error is of p1: p2 stays with the team of the plan, and not with the old one without the pieces it gave.
    assert.deepEqual(made.saves.p2.party, [3]);
  });

  it('puts nothing in the trade of somebody else, and opens the right one when the window was closed', async () => {
    const page = (n: string | null): ValorTradePage => ({ chat: true, listed: true, friends: [], open: [], trade: n === null ? null : { n, mine: [], theirs: [] }, refused: false, said: '' });
    const put: ValorTradePut = { trade: 't1', nick: 'nick-p2', kind: 'item', id: 7 };
    for (const [first, second, answer, presses] of [
      ['Estranho', 'nick-p2', 'other', []],
      [null, 'nick-p2', 'done', ['trShow', 'trPut']],
      ['nick-p2', 'Nick-P2', 'done', ['trShow', 'trPut']],
      [null, null, 'loading', ['trShow']],
      [null, 'Estranho', 'other', ['trShow']],
    ] as Array<[string | null, string | null, string, string[]]>) {
      const pressed: string[] = [];
      const run = placeInPage({} as Document, put, Infinity, (_doc, action) => void pressed.push(String(action.act)), () => page(pressed.length === 0 ? first : second), () => ({ needs: null }));
      assert.deepEqual([run, pressed], [answer, presses]);
    }
    const made = game({ stranger: true });
    const trades = start(made);
    await trades.start(answer(made.saves), [], 'team');
    assert.equal(trades.snapshot?.status, 'stopped');
    assert.match(trades.snapshot?.error ?? '', /outra troca foi aberta/);
    assert.ok(!made.pressed.some((line) => line.endsWith('trPut')));
  });

  it('with pieces still to come, no place of the team that was filled ends empty', () => {
    const who = (id: number, eq: Raw): Raw => ({ ...hero(id, eq), eq });
    const save = { party: [1, 2, 0], pets: {}, heroes: [who(1, { arma: 10 }), who(2, { arma: 11 }), who(3, {}), who(4, {})], items: [item(10, 'a', 1), item(11, 'b', 2), item(12, 'c')] };
    const plan = (party: string[], eq: Record<string, string>) => ({ party, heroes: Object.fromEntries(Object.entries(eq).map(([id, arma]) => [`o:${id}`, { ab: [0, 1], eq: { arma }, pt: '' }])) }) as unknown as Parameters<typeof setupToday>[1];
    const arms = (setup: ReturnType<typeof setupToday>['setup']) => Object.fromEntries(Object.entries(setup.heroes).map(([id, { eq }]) => [id, eq?.arma]));
    // Hero 1 waits for a piece that did not come, and hero 2 takes the one it wears: they trade.
    const swap = setupToday(JSON.stringify(save), plan(['o:h1', 'o:h2', ''], { h1: 'o:not-here', h2: 'o:a' }));
    assert.deepEqual([swap.missing, arms(swap.setup)], [1, { 1: 11, 2: 10 }]);
    // Nothing to give back: it stays where it is.
    const bare = setupToday(JSON.stringify({ ...save, party: [1, 3, 0] }), plan(['o:h1', 'o:h3', ''], { h1: 'o:not-here', h3: 'o:a' }));
    assert.deepEqual(arms(bare.setup), { 1: undefined, 3: undefined });
    // Everything arrived: exactly the plan.
    const whole = setupToday(JSON.stringify(save), plan(['o:h1', 'o:h2', ''], { h1: 'o:c', h2: 'o:a' }));
    assert.deepEqual([whole.missing, arms(whole.setup)], [0, { 1: 12, 2: 10 }]);
    // What still leaves this account stays on until the trade, or until the piece of the plan arrives.
    const due = [{ kind: 'item', id: 10, mark: 'a', name: 'a', from: 'p2', to: 'p3', r: 5, spare: false }] as unknown as Parameters<typeof setupToday>[2];
    assert.deepEqual(arms(setupToday(JSON.stringify(save), plan(['o:h1', 'o:h2', ''], { h1: 'o:c', h2: 'o:not-here' }), due).setup), { 1: 12, 2: undefined });
    assert.deepEqual(arms(setupToday(JSON.stringify(save), plan(['o:h1', 'o:h2', ''], { h1: 'o:not-here', h2: 'o:not-here' }), due).setup)[1], 10);
    // The same piece in two heroes, a save the game itself undoes: it still ends.
    const twice = { ...save, party: [1, 2, 3], heroes: [who(1, { arma: 10 }), who(2, { arma: 11 }), who(3, { arma: 11 }), who(4, {})] };
    assert.equal(setupToday(JSON.stringify(twice), plan(['o:h1', 'o:h2', 'o:h3'], { h1: 'o:not-here', h2: 'o:not-here', h3: 'o:b' })).missing, 2);
    // Only the main account traded: here nobody leaves the team, and the empty place is filled.
    const other = plan(['o:h3', 'o:h2', 'o:h4'], { h3: 'o:a', h2: 'o:not-here', h4: 'o:c' });
    assert.deepEqual(setupToday(JSON.stringify(save), other, [], true).setup.party, [1, 2, 4]);
    assert.deepEqual(arms(setupToday(JSON.stringify(save), other, [], true).setup), { 1: undefined, 2: undefined, 4: 12 });
    assert.deepEqual(setupToday(JSON.stringify(save), other).setup.party, [3, 2, 4]);
  });

  it('confirms by itself only when the person let it, and only what they approved', async () => {
    for (const on of [false, true]) {
      const made = game();
      const accepted: ValorTradeAccept[] = [];
      const seen: string[] = [];
      const trades = new ValorTrades({
        ...made.deps, runExclusive: createExclusive(), wait: () => new Promise((resolve) => setImmediate(resolve)), labelOf: (id) => id,
        accepts: () => on,
        accept: async (_id, order, go) => {
          go();
          if (accepted.push(order) === 2) setImmediate(made.confirm);
          return 'done';
        },
        onChange: ({ status }) => {
          if (seen.at(-1) !== status) seen.push(status);
          if (status === 'confirm') setImmediate(made.confirm);
        },
      });
      await trades.start(answer(made.saves), [], 'team');
      assert.equal(trades.snapshot?.error, null);
      assert.equal(seen.includes('confirm'), !on);
      assert.deepEqual(accepted, on ? [{ trade: 't1', nick: 'nick-p2', mine: ['b'], theirs: ['c'] }, { trade: 't1', nick: 'nick-p1', mine: ['c'], theirs: ['b'] }] : []);
    }
    const made = game();
    const odd = new ValorTrades({ ...made.deps, runExclusive: createExclusive(), wait: () => new Promise((resolve) => setImmediate(resolve)), labelOf: (id) => id, onChange: () => {}, accepts: () => true, accept: async () => 'changed' });
    await odd.start(answer(made.saves), [], 'team');
    assert.equal(odd.snapshot?.status, 'stopped');
    assert.match(odd.snapshot?.error ?? '', /não é a que você aprovou/);
    assert.doesNotMatch(odd.snapshot?.error ?? '', /pode já ter confirmado/);
    // One side is already confirmed when the other goes wrong: the person has to know.
    const half = game();
    let asked = 0;
    const late = new ValorTrades({ ...half.deps, runExclusive: createExclusive(), wait: () => new Promise((resolve) => setImmediate(resolve)), labelOf: (id) => id, onChange: () => {}, accepts: () => true, accept: async () => ((asked += 1) === 1 ? 'done' : 'changed') });
    await late.start(answer(half.saves), [], 'team');
    assert.match(late.snapshot?.error ?? '', /p1 pode já ter confirmado/);
  });

  it('in the cycle takes nothing off anyone: what is in use since the plan stops the round', async () => {
    const made = game();
    const [wearer] = made.saves.p2.heroes;
    wearer.eq = { arma: 10 };
    const moves = answer(made.saves).moves.filter(({ from }) => from === 'p2').slice(0, 1).map((move) => ({ ...move, id: 10, mark: 'c' }));
    const trades = start(made);
    await trades.start({ clear: true, moves, accounts: [{ profileId: 'p1' }, { profileId: 'p2' }] }, [], 'team', {}, 'cycle');
    assert.match(trades.snapshot?.error ?? '', /está em uso em p2/);
    assert.deepEqual(wearer.eq, { arma: 10 });
  });

  it('looks at both sides of the trade before the button that confirms', () => {
    const order: ValorTradeAccept = { trade: 't1', nick: 'Ana', mine: ['a', 'b'], theirs: ['c'] };
    const run = (trade: object | null, text: string, extra: { needs?: string; until?: number; disabled?: boolean } = {}): [string, string[]] => {
      const pressed: string[] = [];
      const doc = { querySelector: () => (text ? { textContent: text, disabled: extra.disabled === true } : null) } as unknown as Document;
      const answer = acceptInPage(doc, order, extra.until ?? Infinity, (_doc, action) => void pressed.push(String(action.act)), () => ({ trade }) as ValorTradePage, () => ({ needs: extra.needs ?? null }));
      return [answer, pressed];
    };
    const good = { n: 'ana', mine: ['b', 'a'], theirs: ['c'] };
    assert.deepEqual(run(good, 'Confirmar troca'), ['done', ['trShow', 'trOkGo']]);
    // The same button takes the acceptance back: once is enough.
    assert.deepEqual(run(good, 'Desfazer confirmar'), ['done', ['trShow']]);
    assert.deepEqual(run(good, 'Confirmar troca', { disabled: true }), ['loading', ['trShow']]);
    assert.deepEqual(run(good, 'Outro botão'), ['loading', ['trShow']]);
    assert.deepEqual(run(good, ''), ['loading', ['trShow']]);
    assert.deepEqual(run(null, 'Confirmar troca'), ['loading', ['trShow']]);
    assert.deepEqual(run({ ...good, n: 'Bia' }, 'Confirmar troca'), ['other', ['trShow']]);
    for (const wrong of [{ mine: ['a'] }, { mine: ['a', 'b', 'x'] }, { theirs: [] }, { theirs: ['d'] }]) assert.deepEqual(run({ ...good, ...wrong }, 'Confirmar troca'), ['changed', ['trShow']]);
    assert.deepEqual(run(good, 'Confirmar troca', { needs: 'captcha' }), ['person', []]);
    assert.deepEqual(run(good, 'Confirmar troca', { until: 1 }), ['late', []]);
  });

  it('confirms in one place only, and never cancels', () => {
    const root = path.join(__dirname, '..', '..', 'src');
    for (const file of ['main/valor-trade.ts', 'main/valoridle.ts', 'main/ipc.ts']) assert.doesNotMatch(readFileSync(path.join(root, file), 'utf8'), /trOkGo|trOffGo|trOk\b|trOff\b/);
    const shared = readFileSync(path.join(root, 'shared/valor-trade.ts'), 'utf8');
    assert.equal(shared.match(/act: 'trOkGo'/g)?.length, 1);
    assert.doesNotMatch(shared, /trOffGo|trOff\b/);
  });

  it('spends diamonds only on what the main account receives', () => {
    const move = (from: string, to: string, id: number, r: number, spare = false) => ({ kind: 'item' as const, id, name: String(id), from, to, r, spare });
    const moves = [move('p1', 'p2', 1, 4), ...[2, 3, 4, 5, 6].map((id) => move('p3', 'p1', id, 5)), ...[7, 8].map((id) => move('p1', 'p3', id, 4)), move('p2', 'p3', 9, 5), move('p2', 'p1', 10, 5, true), move('p2', 'p1', 11, 4, true)];
    const report = { accounts: ['p1', 'p2', 'p3'].map((profileId) => ({ profileId })), moves } as unknown as ValorOrgReport;
    const main = tradeBatches(report, [], 'main');
    assert.deepEqual(main.map(({ b, aGives, bGives }) => [b, aGives.length, bGives.length]), [['p3', 2, 4], ['p3', 0, 1]]);
    assert.deepEqual(tradeCost(main), { p1: 2, p3: 2 });
    assert.deepEqual(tradeCost(tradeBatches(report, [], 'team')), { p1: 3, p2: 2, p3: 3 });
    // The Mythic leftover needs its trade, with the teams; the Legendary one only uses the room left in it.
    assert.deepEqual(tradeBatches(report, [], 'spareTop').flatMap(({ bGives }) => bGives.filter(({ spare }) => spare).map(({ id }) => id)), [10, 11]);
    assert.equal(tradeBatches(report, [], 'spareTop').length, tradeBatches(report, [], 'team').length);
  });

  /** Every object really is where the trade takes it from, no side gives more than four, and all of `must` arrives. */
  const follow = (moves: readonly ValorTradeMove[], batches: ReturnType<typeof planTrades>): void => {
    const at = new Map(moves.map((move) => [firstKey(move), move.from]));
    for (const { a, b, aGives, bGives } of batches)
      for (const [from, to, gives] of [[a, b, aGives], [b, a, bGives]] as const) {
        assert.ok(gives.length <= 4);
        for (const move of gives) assert.equal(at.get(firstKey(move)), from, 'the piece is not there yet');
        for (const move of gives) at.set(firstKey(move), to);
      }
    for (const move of moves) assert.equal(at.get(firstKey(move)), move.to);
  };
  const thing = (from: string, to: string, id: number, extra: Raw = {}): ValorTradeMove => ({ kind: 'item', id, name: String(id), from, to, r: 5, level: 0, refine: 0, wornBy: '', uses: [], spare: false, mark: `m${id}`, ...extra });

  it('lets a piece pass through another account instead of making a trade only for it', () => {
    const moves = [...[1, 2, 3].map((id) => thing('p1', 'p2', id)), ...[4, 5, 6].map((id) => thing('p2', 'p3', id)), thing('p1', 'p3', 7)];
    const batches = planTrades(['p1', 'p2', 'p3'], moves);
    assert.deepEqual([batches.length, straightTrades(moves)], [2, 3]);
    follow(moves, batches);
    assert.deepEqual(batches.map(({ a, b }) => `${a} ${b}`), ['p1 p2', 'p2 p3']);
    // Heroes, and pieces without the mark of the game, only go straight.
    for (const extra of [{ kind: 'hero' as const }, { mark: '' }]) assert.equal(planTrades(['p1', 'p2', 'p3'], moves.map((move) => ({ ...move, ...extra }))).length, 3);
  });

  it('never costs more than going straight, and always arrives', () => {
    let seed = 7;
    const dice = (n: number): number => Math.floor((seed = (seed * 1103515245 + 12345) % 2147483648) / 65_536) % n;
    let spared = 0;
    for (let round = 0; round < 150; round += 1) {
      const order = ['p1', 'p2', 'p3', 'p4', 'p5'].slice(0, 2 + dice(4));
      const moves = Array.from({ length: 1 + dice(45) }, (_, id) => {
        const from = dice(order.length);
        return thing(order[from], order[(from + 1 + dice(order.length - 1)) % order.length], id, { kind: dice(5) === 0 ? 'hero' : 'item', r: 4 + dice(3), spare: dice(2) === 0 });
      });
      const batches = planTrades(order, moves);
      follow(moves, batches);
      spared += straightTrades(moves) - batches.length;
      assert.ok(batches.length <= straightTrades(moves));
    }
    assert.ok(spared > 100, `only ${spared} trades spared`);
  });

  it('takes leftovers along for free, but not into a full bag, and plans them with the teams', () => {
    const moves = [thing('p2', 'p1', 1), ...[2, 3, 4, 5].map((id) => thing('p2', 'p1', id, { spare: true, r: id === 2 ? 5 : 4 }))];
    const report = (itemsMax: number): ValorOrgReport => ({ accounts: [{ profileId: 'p1', bag: { items: 105, itemsMax, heroes: 1, heroesMax: 9 } }, { profileId: 'p2' }], moves }) as unknown as ValorOrgReport;
    const [team, all, ...rest] = tradeChoices(report(200), []);
    assert.deepEqual([team.step, team.trades.length, team.rides, all.step, all.trades.length, rest.length], ['spareTop', 1, 2, 'spare', 2, 0]);
    assert.deepEqual(all.cost, [['p1', 2], ['p2', 2]]);
    // 105 is the bag with the four leftovers: only one more fits in 102.
    assert.deepEqual(tradeBatches(report(102), [], 'team').map(({ bGives }) => bGives.map(({ id }) => id)), [[1, 2]]);
    assert.deepEqual(tradeChoices(report(200), moves.map(({ from, id }) => `${from} item:${id}`)), []);
  });

  it('passes a piece on in the second trade, and goes on from where a stopped round left it', async () => {
    const account = (n: number, items: Raw[]): Raw => ({ v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [{ ...hero(1), c: { o: `h${n}` } }], items });
    const saves = { p1: account(1, [1, 2, 3, 7].map((id) => item(id, `m${id}`))), p2: account(2, [4, 5, 6].map((id) => item(id, `m${id}`))), p3: account(3, []) };
    const moves = [...[1, 2, 3].map((id) => thing('p1', 'p2', id)), ...[4, 5, 6].map((id) => thing('p2', 'p3', id)), thing('p1', 'p3', 7)];
    const accounts = ['p1', 'p2', 'p3'].map((profileId) => ({ profileId, setup: { party: [], heroes: {} } }));
    const report = { heroes: false, finishedAt: 1, seconds: 1, accounts, moves } as unknown as ValorOrgReport;
    const made = game({ saves });
    const marks = (id: string): string[] => made.saves[id].items.map((one: Raw) => one.c.o).sort();
    let confirmed = 0;
    const first: ValorTrades = start(made, (run) => run.status === 'confirm' && (confirmed += 1) === 1 ? void setImmediate(made.confirm) : run.status === 'confirm' && setImmediate(made.cancel));
    await first.start(report, [], 'team');
    assert.match(first.snapshot?.error ?? '', /cancelada/);
    assert.deepEqual([marks('p2'), marks('p3')], [['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'], []]);
    // The hub reads the accounts again: 7 left the first one and waits in the second.
    const text = (id: string): string => JSON.stringify(made.saves[id]);
    const gone = ['p1', 'p2', 'p3'].flatMap((id) => orgGone(report, id, text(id)));
    assert.deepEqual([orgPassing(report, 'p2', text('p2')), orgPassing(report, 'p3', text('p3'))], [['p1 item:7'], []]);
    assert.deepEqual(orgHolds(report, 'p2', text('p2'), 2).item.map((id) => made.saves.p2.items.find((one: Raw) => one.id === id).c.o), ['m7']);
    assert.deepEqual(orgHolds(report, 'p2', text('p2'), 9e9).item, []);
    assert.deepEqual(gone, ['p1 item:1', 'p1 item:2', 'p1 item:3', 'p1 item:7']);
    let trades = 0;
    const again = start(made, (run) => run.status === 'confirm' && (trades += 1) > 0 && setImmediate(made.confirm));
    await again.start(report, gone, 'team', { 'p1 item:7': 'p2' });
    assert.equal(trades, 1);
    assert.deepEqual([marks('p1'), marks('p2'), marks('p3')], [[], ['m1', 'm2', 'm3'], ['m4', 'm5', 'm6', 'm7']]);
  });

  it('groups up to four each way and leaves out what already left', () => {
    const made = game();
    const report = answer(made.saves);
    const [batch, ...rest] = tradeBatches(report, [], 'team');
    assert.equal(rest.length, 0);
    assert.deepEqual([batch.aGives.length, batch.bGives.length], [1, 1]);
    assert.equal(tradeBatches(report, ['p1 item:11', 'p2 item:10'], 'team').length, 0);
    assert.equal(setupToday(JSON.stringify(made.saves.p1), report.accounts[0].setup!).missing, 1);
  });
});
