import assert from 'node:assert/strict';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { goToListing, readMarketOf, type ValorMarketDeps } from '../main/valor-market';
import { bestOffers, cleanValorMarket, defaultValorMarket, matchesValorMarket, pickOffers, sellerMark, type ValorMarketStep } from '../shared/valor-market';
import type { ValorMarketRow } from '../shared/valoridle-export';

const row = (changes: Partial<ValorMarketRow> = {}): ValorMarketRow => ({ id: 'a', by: 1, pot: 0, kind: 'item', name: 'Bota de Ferro', r: 4, info: 'Bota', lines: ['+50 Defesa'], bars: [], price: 10, cur: 'dia', mode: 'compra', mine: false, ...changes });

/** A Market of a few pages that only answers after the second look, like the server. */
function market(rows: ValorMarketRow[], options: { pages?: number; touchAfter?: number; needs?: 'human'; tab?: string } = {}) {
  const steps: ValorMarketStep[] = [];
  let [tab, shown, kind, looks, clock] = [options.tab ?? 'itens', 1, '', 0, 0];
  const visible = (): ValorMarketRow[] => rows.filter((one) => !kind || one.kind === kind).slice(0, shown * 2);
  const pages = options.pages ?? 1;
  const touched = (): boolean => options.touchAfter !== undefined && steps.length >= options.touchAfter;
  const deps: ValorMarketDeps = {
    read: async () => null,
    press: async (_id, action) => {
      if (action.act === 'closeModal') return;
      assert.equal(action.act, 'tab');
      tab = String(action.tab);
    },
    inspect: async () => ({ tab, fight: '', needs: touched() ? (options.needs ?? null) : null, inputAt: touched() && !options.needs ? 1 : 0 }),
    wait: async (ms) => void (clock += ms),
    look: async () => ({ tab: tab === 'mercado' ? 'buy' : '', ready: (looks += 1) % 2 === 0, error: '', more: shown < pages, shown: visible().length, kind, query: 'x', filters: { r: '4', cur: '', sort: 'new' } }),
    step: async (_id, step) => {
      steps.push(step);
      if ('act' in step && step.act === 'open') tab = 'mercado';
      if ('act' in step && step.act === 'mkKind') [kind, shown] = [step.v, 1];
      if ('act' in step && step.act === 'mkMore') shown += 1;
      return true;
    },
    rows: async () => visible(),
    point: async (_id, id) => visible().some((one) => one.id === id),
  };
  return { deps, steps, tab: () => tab, clock: () => clock };
}

describe('valoridle market', () => {
  it('keeps only known filters and at least one rarity', () => {
    assert.deepEqual(cleanValorMarket({ kind: 'x', rarities: [], pot: 61, maxGold: -1, auctions: 1, slot: '"]', sort: 'pd' }), defaultValorMarket());
    const chosen = { kind: 'hero', rarities: [5, 6], pot: 75, cur: 'dia', maxGold: 0, maxDia: 40, auctions: true, slot: 'arma', sort: 'pa' };
    assert.deepEqual(cleanValorMarket({ ...chosen, rarities: [6, 5, 9], other: 1 }), chosen);
  });

  it('filters by rarity, price, kind of listing, slot and potential', () => {
    const base = defaultValorMarket();
    const ok = (one: Partial<ValorMarketRow>, filters = {}): boolean => matchesValorMarket(row(one), { ...base, ...filters }, 'Bota');
    assert.equal(ok({}), true);
    assert.deepEqual([ok({ r: 2 }), ok({ r: 7 }), ok({ r: 7 }, { rarities: [5] }), ok({ mode: 'leilao' }), ok({ mode: 'leilao' }, { auctions: true })], [false, true, false, false, true]);
    assert.deepEqual([ok({}, { maxDia: 9 }), ok({ cur: 'gold' }, { maxDia: 9 }), ok({}, { cur: 'gold' }), ok({ id: '' }), ok({ kind: 'other' })], [false, true, false, false, false]);
    assert.deepEqual([ok({ info: 'Arma' }, { slot: 'teclado' }), ok({ kind: 'hero', pot: 68 }, { pot: 60 }), ok({ kind: 'hero', pot: 68 }, { pot: 75 })], [false, true, false]);
  });

  it('drops only what costs the same or more without being better in anything', () => {
    const left = bestOffers([
      row({ id: 'caro', price: 20 }),
      row({ id: 'barato' }),
      row({ id: 'forte', price: 30, lines: ['+60 Defesa'] }),
      row({ id: 'ouro', price: 99, cur: 'gold' }),
      row({ id: 'outro', price: 99, lines: ['+50 Ataque'] }),
    ]);
    assert.deepEqual(left.map(({ id }) => id), ['barato', 'forte', 'ouro', 'outro']);
  });

  it('tests a few of every slot when there are too many, with half for what the account can pay', () => {
    const boots = Array.from({ length: 20 }, (_, i) => row({ id: `bota${i}`, price: 500, lines: [`+${i} Defesa`] }));
    const some = [...boots, row({ id: 'barata', price: 5, r: 3 }), row({ id: 'arma', info: 'Arma', price: 500, r: 3 })];
    assert.deepEqual(pickOffers(some, 4, { gold: 0, dia: 50 }).map(({ id }) => id), ['barata', 'bota19', 'arma', 'bota18']);
    assert.equal(pickOffers(some, 99, { gold: 0, dia: null }).length, some.length);
  });

  it('marks the seller without keeping the name', () => {
    assert.equal(sellerMark(' Zezão ') === sellerMark('Zezão'), true);
    assert.notEqual(sellerMark('Zezão'), sellerMark('Zezao'));
  });

  it('opens the Market, reads both kinds with a limit and a pause, and puts everything back', async () => {
    const many = Array.from({ length: 60 }, (_, i) => row({ id: String(i), kind: i % 2 ? 'hero' : 'item' }));
    const game = market(many, { pages: 99 });
    const read = await readMarketOf(game.deps, 'a', { ...defaultValorMarket(), pot: 75 });
    assert.equal(read.length, 24);
    assert.equal(game.steps.filter((step) => 'act' in step && step.act === 'mkMore').length, 10);
    assert.ok(game.clock() > 10 * 1_500);
    assert.equal(game.tab(), 'itens');
    const last = game.steps.slice(-3);
    assert.deepEqual(last, [{ act: 'mkClear' }, { filter: 'r', v: '4' }, { query: 'x' }]);
    assert.deepEqual(game.steps.filter((step) => 'filter' in step).slice(0, 3), [{ filter: 'r', v: '3' }, { filter: 'mode', v: 'fix' }, { filter: 'pot', v: '75' }]);
  });

  it('stops and leaves the screen alone when the person uses the game or a human check shows up', async () => {
    for (const [options, reason] of [[{ touchAfter: 4 }, /Você mexeu/], [{ touchAfter: 4, needs: 'human' as const }, /verificação de humano/]] as const) {
      const game = market([row()], options);
      await assert.rejects(readMarketOf(game.deps, 'a', defaultValorMarket()), reason);
      assert.deepEqual([game.steps.length, game.tab()], [4, 'mercado']);
    }
  });

  it('finds a listing on a later page and says when it is gone', async () => {
    const rows = Array.from({ length: 9 }, (_, i) => row({ id: String(i), name: 'Bota de Ferro +3' }));
    const game = market(rows, { pages: 5 });
    assert.equal(await goToListing(game.deps, 'a', rows[7]), 'found');
    assert.equal(game.tab(), 'mercado');
    assert.ok(game.steps.some((step) => 'query' in step && step.query === 'Bota de Ferro'));
    assert.equal(await goToListing(market(rows).deps, 'a', row({ id: 'vendido' })), 'gone');
    assert.equal(await goToListing(market(rows, { pages: 99 }).deps, 'a', row({ id: 'vendido' })), 'unseen');
  });

  it('adds up what is missing in each currency', async () => {
    const load = new Function('file', 'return import(file)') as (file: string) => Promise<{ marketBill: (buys: unknown[], cur: string, balance: number | null) => unknown }>;
    const { marketBill } = await load(pathToFileURL(path.join(__dirname, '..', 'renderer', 'valor-market-view.js')).href);
    const buys = [{ cur: 'dia', price: 30 }, { cur: 'dia', price: 40 }, { cur: 'gold', price: 9 }];
    assert.deepEqual(marketBill(buys, 'dia', 50), { total: 70, missing: 20 });
    assert.deepEqual([marketBill(buys, 'gold', 50), marketBill(buys, 'dia', null)], [{ total: 9, missing: 0 }, { total: 70, missing: null }]);
  });
});
