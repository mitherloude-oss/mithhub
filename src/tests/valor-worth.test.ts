import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { heroPotential, usualPrice, valorWorth } from '../shared/valor-worth';
import { valorHeroName, valorHeroRole, type ValorMarketRow } from '../shared/valoridle-export';

const row = (changes: Partial<ValorMarketRow>): ValorMarketRow => ({ id: 'a', by: 1, pot: 75, kind: 'hero', name: valorHeroName(5), r: 4, info: `${valorHeroRole(5)} · Nv 20`, lines: [], bars: [1], price: 10, cur: 'dia', mode: 'compra', mine: false, ...changes });

describe('valoridle prices', () => {
  // Brax of the account of the owner: the game shows 75 for it.
  const bars = [95, 86, 44, 100, 39, 70];
  const save = JSON.stringify({ party: [1], heroes: [{ id: 1, a: 5, r: 4, lv: 18, b: bars, eq: { arma: 7 } }, { id: 2, a: 5, r: 1, lv: 1, b: bars }], items: [{ id: 7, r: 4, s: 'arma', nm: 'x', rf: 2 }, { id: 8, r: 5, s: 'arma', nm: 'x' }] });

  it('counts the potential like the game', () => {
    assert.equal(heroPotential(bars, 4, valorHeroRole(5)), 75);
  });

  it('takes the middle price of the closest listings, by currency, and never auctions or its own', () => {
    const rows = [row({ price: 10 }), row({ price: 30 }), row({ price: 500 }), row({ price: 1, mode: 'leilao' }), row({ price: 1, mine: true }), row({ price: 1, r: 3 }), row({ price: 900, cur: 'gold', pot: 40 })];
    const worth = valorWorth(save, rows, 5)!;
    assert.deepEqual(worth.team[0].prices, [{ cur: 'dia', price: 30, from: 10, count: 3, like: 'same' }, { cur: 'gold', price: 900, from: 900, count: 1, like: 'near' }]);
    assert.deepEqual([worth.bench.map((one) => one.prices.length), worth.worn.map((one) => one.id), worth.loose.map((one) => one.id)], [[0], [7], [8]]);
  });

  it('says what similar listings cost only when there are enough of them', () => {
    const rows = ['b', 'c', 'd'].map((id, i) => row({ id, price: 20 + i * 10 }));
    assert.equal(usualPrice(row({}), [row({}), ...rows]), 30);
    assert.equal(usualPrice(row({}), rows.slice(1)), null);
  });
});
