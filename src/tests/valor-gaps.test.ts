import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptySlots, fillGaps, saveFilled, VALOR_SLOTS } from '../shared/valoridle-swaps';

const item = (id: number, s: string, r: number, rf = 0): Record<string, unknown> => ({ id, s, r, rf, nm: 'n' });
/** Hero 1 has only the weapon; 2 has everything; 3 is away; 4, out of the team, wears the best helmet. */
const save = () => ({
  party: [1, 2, 3, 0],
  heroes: [
    { id: 1, eq: { arma: 10, mouse: 99 } },
    { id: 2, eq: Object.fromEntries(VALOR_SLOTS.map((slot, i) => [slot, 20 + i])) },
    { id: 3, eq: {}, ex: 1 },
    { id: 4, eq: { habilidade: 30 } },
  ],
  items: [item(10, 'arma', 4), ...VALOR_SLOTS.map((slot, i) => item(20 + i, slot, 4)), item(30, 'habilidade', 6, 9), item(31, 'habilidade', 5), item(32, 'habilidade', 5, 3), item(33, 'mouse', 3)],
});

describe('empty places of the team', () => {
  it('finds them, a piece that is gone included, and leaves who is away alone', () => {
    assert.deepEqual(emptySlots(save()).map(({ heroId, slot }) => `${heroId} ${slot}`), ['1 habilidade', '1 mouse', '1 mousepad', '1 teclado', '1 idolo']);
  });

  it('fills with the best idle piece and takes nothing from anybody', () => {
    const text = JSON.stringify(save());
    assert.deepEqual(fillGaps(text), { party: [1, 2, 3, 0], heroes: { 1: { eq: { habilidade: 32, mouse: 33 } } } });
    const after = JSON.parse(saveFilled(text));
    assert.deepEqual([after.heroes[0].eq, after.heroes[3].eq], [{ arma: 10, habilidade: 32, mouse: 33 }, { habilidade: 30 }]);
  });

  it('has nothing to do with a whole team, or with no idle piece', () => {
    const whole = JSON.stringify({ ...save(), party: [2] });
    assert.deepEqual([fillGaps(whole), saveFilled(whole)], [null, whole]);
    assert.equal(fillGaps(JSON.stringify({ ...save(), items: [] })), null);
  });
});
