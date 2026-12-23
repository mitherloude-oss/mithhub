import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createExclusive } from '../main/valor-actions';
import { ValorTrades, type TradeButton } from '../main/valor-trade';
import { ValorShare, type ValorOrgReport } from '../shared/valor-org';
import { placeInPage, setupToday, tradeBatches, tradeCost, type ValorTradePage, type ValorTradePut, type ValorTradeRun } from '../shared/valor-trade';
import type { ValorAction } from '../shared/valoridle-swaps';

type Raw = Record<string, any>;
const hero = (id: number, eq: Raw = {}): Raw => ({ id, a: id, r: 5, lv: 90, ab: [0, 1], eq, c: { o: `h${id}` } });
const item = (id: number, o: string, eq = 0): Raw => ({ id, nm: 'n', s: 'arma', r: 5, eq, c: { o } });

/** Two accounts of a pretend game with its trade: only `confirm` and `cancel`, the person's, close one. */
function game(options: { refuse?: string; stranger?: boolean } = {}) {
  const saves: Record<string, Raw> = {
    p1: { v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [hero(1, { arma: 10 })], items: [item(10, 'a', 1), item(11, 'b')] },
    p2: { v: 1, vipEnd: 9e15, party: [1], prog: { max: 1 }, set: {}, pets: {}, heroes: [hero(1, { arma: 10 })], items: [item(10, 'c', 1)] },
  };
  saves.p2.heroes[0].c.o = 'h1b';
  for (const id of ['p1', 'p2']) saves[id].prof = { nick: `nick-${id}` };
  let trade: { id: string; p1: Raw[]; p2: Raw[] } | null = null;
  const said: Record<string, string> = { p1: '', p2: '' };
  const pressed: string[] = [];
  const shown = new Set<string>();
  const chats = new Set<string>();
  const close = (swap: boolean): void => {
    const t = trade!;
    trade = null;
    shown.clear();
    for (const [side, other] of [['p1', 'p2'], ['p2', 'p1']]) for (const thing of t[side as 'p1' | 'p2']) saves[swap ? other : side].items.push({ ...thing, id: 500 + saves[swap ? other : side].items.length, eq: 0 });
  };
  const deps = {
    read: async (id: string) => JSON.stringify(saves[id]).padEnd(300),
    inspect: async () => ({ tab: 'jogar', fight: '', needs: null, inputAt: 0 }),
    press: async (id: string, action: ValorAction) => {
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
      const [mine, theirs] = id === 'p1' ? ['p1', 'p2'] as const : ['p2', 'p1'] as const;
      const t = trade && shown.has(id) ? trade : null;
      const chat = chats.has(id);
      return {
        chat,
        listed: chat,
        friends: chat ? [{ u: theirs, n: `nick-${theirs}` }] : [],
        open: chat && trade ? [{ id: trade.id, n: `nick-${theirs}` }] : [],
        trade: t ? { n: `nick-${theirs}`, mine: t[mine].map((x) => x.c.o), theirs: t[theirs].map((x) => x.c.o) } : null,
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
        trade ??= { id: 't1', p1: [], p2: [] };
        shown.add(id);
      } else if (button.act === 'trShow') shown.add(id);
    },
    put: async (id: string, put: ValorTradePut, go: () => void) => {
      go();
      if (options.stranger) return 'other' as const;
      assert.deepEqual([put.trade, put.nick], [trade!.id, id === 'p1' ? 'nick-p2' : 'nick-p1']);
      pressed.push(`${id} trPut`);
      const at = saves[id].items.findIndex((one: Raw) => one.id === put.id);
      assert.equal(saves[id].items[at].eq, 0, 'the game refuses what is worn');
      trade![id as 'p1' | 'p2'].push(...saves[id].items.splice(at, 1));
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
        assert.deepEqual([made.open()!.p1.map((x) => x.c.o), made.open()!.p2.map((x) => x.c.o)], [['b'], ['c']]);
        setImmediate(made.confirm);
      }
    });
    await trades.start(report, [], 'team');
    assert.equal(trades.snapshot?.error, null);
    assert.deepEqual(seen, ['placing', 'confirm', 'dressing', 'done']);
    const worn = (id: string): string => made.saves[id].items.find((one: Raw) => one.eq === 1).c.o;
    assert.deepEqual([worn('p1'), worn('p2')], ['c', 'b']);
  });

  it('stops when the person cancels, with everything back', async () => {
    const made = game();
    const report = answer(made.saves);
    const trades = start(made, (run) => run.status === 'confirm' && setImmediate(made.cancel));
    await trades.start(report, [], 'team');
    assert.equal(trades.snapshot?.status, 'stopped');
    assert.match(trades.snapshot?.error ?? '', /cancelada/);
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
    assert.deepEqual([waiting.snapshot?.status, waiting.snapshot?.error], ['stopped', null]);
    assert.ok(made.open(), 'the trade stays for the person to decide');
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

  it('never presses confirm or cancel', () => {
    const root = path.join(__dirname, '..', '..', 'src');
    for (const file of ['main/valor-trade.ts', 'shared/valor-trade.ts', 'main/valoridle.ts']) assert.doesNotMatch(readFileSync(path.join(root, file), 'utf8'), /trOkGo|trOffGo|trOk\b|trOff\b/);
  });

  it('spends diamonds only on what the main account receives', () => {
    const move = (from: string, to: string, id: number, r: number, spare = false) => ({ kind: 'item' as const, id, name: String(id), from, to, r, spare });
    const moves = [move('p1', 'p2', 1, 4), ...[2, 3, 4, 5, 6].map((id) => move('p3', 'p1', id, 5)), ...[7, 8].map((id) => move('p1', 'p3', id, 4)), move('p2', 'p3', 9, 5), move('p2', 'p1', 10, 5, true), move('p2', 'p1', 11, 4, true)];
    const report = { accounts: ['p1', 'p2', 'p3'].map((profileId) => ({ profileId })), moves } as unknown as ValorOrgReport;
    const main = tradeBatches(report, [], 'main');
    assert.deepEqual(main.map(({ b, aGives, bGives }) => [b, aGives.length, bGives.length]), [['p3', 2, 4], ['p3', 0, 1]]);
    assert.deepEqual(tradeCost(main), { p1: 2, p3: 2 });
    assert.deepEqual(tradeCost(tradeBatches(report, [], 'team')), { p1: 3, p2: 2, p3: 3 });
    assert.deepEqual(tradeBatches(report, [], 'spareTop').map(({ bGives }) => bGives.map(({ id }) => id)), [[10]]);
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
