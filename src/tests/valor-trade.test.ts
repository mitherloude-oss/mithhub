import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createExclusive } from '../main/valor-actions';
import { ValorTrades, type TradeButton } from '../main/valor-trade';
import { ValorShare, type ValorOrgReport } from '../shared/valor-org';
import { setupToday, tradeBatches, tradeCost, type ValorTradePage, type ValorTradeRun } from '../shared/valor-trade';
import type { ValorAction } from '../shared/valoridle-swaps';

type Raw = Record<string, any>;
const hero = (id: number, eq: Raw = {}): Raw => ({ id, a: id, r: 5, lv: 90, ab: [0, 1], eq, c: { o: `h${id}` } });
const item = (id: number, o: string, eq = 0): Raw => ({ id, nm: 'n', s: 'arma', r: 5, eq, c: { o } });

/** Two accounts of a pretend game with its trade: only `confirm` and `cancel`, the person's, close one. */
function game(options: { refuse?: string } = {}) {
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
      else {
        const at = saves[id].items.findIndex((one: Raw) => one.id === button.id);
        assert.equal(saves[id].items[at].eq, 0, 'the game refuses what is worn');
        trade![id as 'p1' | 'p2'].push(...saves[id].items.splice(at, 1));
      }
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
