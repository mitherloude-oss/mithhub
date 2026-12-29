import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { valorBase } from '../shared/valor-base';
import { VALOR_DATA } from '../shared/valoridle-data';

const at = (name: string): number => VALOR_DATA.agents.findIndex((one) => one.name === name);
const hero = (id: number, name: string, r = 4, lv = 100, b = 50): Record<string, unknown> => ({ id, a: at(name), r, lv, b: [b, b] });
const places = (heroes: Record<string, unknown>[], party: number[]): string[] =>
  valorBase(heroes, new Set(party)).map(({ hero: one, wants }) => (one ? `${one.label}${one.inTeam ? ' *' : ''}` : `? ${wants.join()}`));

describe('valoridle base formation', () => {
  it('knows every hero it asks for', () => {
    for (const name of ['Raga', 'Aeron', 'Rey', 'Naja', 'Seraphine', 'Ellie', 'Elyon', 'Koda', 'Isa']) assert.ok(at(name) >= 0, name);
  });

  it('finds the idle DPS of an account that fights without one', () => {
    const heroes = [hero(1, 'Kael', 5), hero(2, 'Elyon'), hero(3, 'Ellie'), hero(4, 'Koda'), hero(5, 'Seraphine'), hero(6, 'Rey', 4, 1), hero(7, 'Aeron', 5, 1)];
    assert.deepEqual(places(heroes, [1, 2, 3, 4, 5]), ['Aeron Mítico Nv 1', 'Seraphine Lendário Nv 100 *', 'Ellie Lendário Nv 100 *', 'Elyon Lendário Nv 100 *', 'Koda Lendário Nv 100 *']);
  });

  it('keeps who already fights, and says who is missing', () => {
    const heroes = [hero(1, 'Rey', 3), hero(2, 'Raga', 5, 1), hero(3, 'Thorum'), hero(4, 'Ellie', 2)];
    assert.deepEqual(places(heroes, [1, 3]), ['Rey Épico Nv 100 *', '? Seraphine', '? Ellie', '? Elyon', 'Thorum Lendário Nv 100 *']);
    assert.deepEqual(places([], []), ['? Raga,Aeron,Rey,Naja', '? Seraphine', '? Ellie', '? Elyon', '? Koda,Isa']);
  });
});
