import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseValorPets } from '../shared/valoridle';

describe('valoridle pets', () => {
  const save = JSON.stringify({ heroes: [{ id: 3, a: 1 }, { id: 4, a: 2 }], pets: { p1: { sp: 'lume', r: 1, ln: ['xp'] } } });
  const goal = { fase: 149, antes: { xp: 10, vit: 1, dano: 1 }, depois: { xp: 12, vit: 1, dano: 1 }, pets: [{ heroi: 3, de: 'p1', para: '' }, { heroi: 4, de: '', para: 'p1' }] };

  it('names who gets which pet for each goal', () => {
    const pets = parseValorPets(JSON.stringify({ xp: goal, chefe: goal }), save)!;
    assert.deepEqual([pets.xp.before.xp, pets.xp.after.xp, pets.applied], [10, 12, null]);
    assert.deepEqual(pets.boss.rows.map((row) => [row.heroId, row.key, row.changes]), [[3, '', true], [4, 'p1', true]]);
    assert.match(pets.xp.rows[1].to, /Incomum \(EXP/);
    assert.equal(pets.xp.rows[1].from, '');
  });

  it('refuses a result that stopped halfway', () => {
    assert.equal(parseValorPets(JSON.stringify({ xp: goal }), save), null);
    assert.equal(parseValorPets('{', save), null);
  });
});
