import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseValorBuild, summarizeValorSave, parseValorStages } from '../shared/valoridle';
import { valorContext, valorStageName, type ValorMarketRow, useValorData, valorDataBuild } from '../shared/valoridle-export';
import { VALOR_DATA } from '../shared/valoridle-data';
import { parseValorSetup, setupOfSave, valorActions, isOnValorStage, valorStageActions } from '../shared/valoridle-swaps';

const save = {
  party: [1, 2, null, null, null],
  heroes: [
    { id: 1, a: 0, r: 4, b: [10, 20, 30, 40, 50, 60], lv: 80, ab: [0, 1], eq: { arma: 11 }, pt: 'p1' },
    { id: 2, a: 2, r: 5, b: [90, 1, 1, 1, 1, 1], lv: 75, ab: [0, 1], eq: {} },
    { id: 3, a: 99, r: 3, b: [1, 1, 1, 1, 1, 1], lv: 1, ab: [0, 1], eq: {}, nw: true },
  ],
  items: [
    { id: 11, s: 'arma', r: 4, nm: 'Cajado Arcano', st: { atk: 100 }, rf: 3, eq: 1 },
    { id: 12, s: 'habilidade', r: 5, nm: 'Diadema Arcano', md: { cdr: 0.1 }, nw: true },
    { id: 13, s: 'idolo', r: 5, nm: 'Anel Lunar', idl: [{ k: 'bossDmg', v: 0.2 }] },
  ],
  pets: { p1: { sp: 'fagulha', r: 2, ln: ['critDmg'] } },
  prog: { cur: 0, max: 549 },
  prof: { nick: 'SegredoDoNick' },
  guild: { name: 'GuildaSecreta' },
  rend: { '10': { t: 600, x: 6000, g: 1200, w: 9, l: 1 }, '20': { t: 10, x: 9999, w: 1, l: 0 }, '30': { t: 60, x: 1000, g: 0, w: 1, l: 1 }, '39': { t: 60, x: 900, g: 0, w: 1, l: 1 }, '19': { t: 600, x: 5000, g: 0, w: 9, l: 1 } },
};
const text = JSON.stringify(save);
const offer: ValorMarketRow = { id: 'a', by: 0, pot: 0, kind: 'item', name: 'Anel Rúnico', r: 5, info: 'Acessório', lines: ['+20% de dano crítico'], bars: [], price: 12, cur: 'dia', mode: 'leilao', mine: false };

describe('valoridle text for an AI', () => {
  it('names team, items, pets, sets and listings, and leaves the player out', () => {
    const { text: out, report } = valorContext(text, [offer, { ...offer, mine: true }], 0, null)!;
    for (const part of ['Isa', 'Raga', '#11 Cajado Rúnico +3', '+109 Ataque', 'Recarga das habilidades', 'Dano crítico +2,7%', 'conjunto Rúnico', 'leilão, lance de 12 diamantes', 'Herói nº 99 (novo)', 'Fique Perfeita']) assert.ok(out.includes(part), part);
    assert.ok(!/SegredoDoNick|GuildaSecreta|undefined|NaN|\[object/.test(out));
    assert.deepEqual([report.heroes, report.items, report.market], [3, 3, 1]);
    assert.equal(valorContext('{}', [], 0, null), null);
  });

  it('warns when the game is newer than the dictionary', () => {
    assert.match(valorContext(text, [], 0, 'outra')!.text, /foi atualizado depois/);
  });
});

describe('valoridle stages', () => {
  it('names the stage as the game does and ranks only bosses that still give a chest', () => {
    assert.match(valorStageName(549), /Mundo 15 · Fase 10$/);
    assert.deepEqual(summarizeValorSave(text)?.stages.map(({ stage, xpPerMinute, wins }) => [stage, xpPerMinute, wins]), [[39, 900, 0.5], [19, 500, 0.9]]);
    const read = parseValorStages(JSON.stringify({ atual: { fase: 5, xp: 10, vit: 1 }, fases: [{ fase: 3, xp: 99, vit: 1 }, { fase: 19, xp: 20, vit: 1 }], poder: 1, fronteira: 30 }));
    assert.deepEqual([read?.now.stage, read?.best[0].xpPerMinute], [5, 20]);
    assert.equal(parseValorStages('x'), null);
  });
});

describe('valoridle swaps', () => {
  const result = JSON.stringify({ estado: { party: [1, 3, null, null, null], heroes: { 1: { ab: [1, 2], eq: { arma: 11, habilidade: 12, mouse: 0 }, pt: 'p1' }, 3: { ab: [0, 1], eq: { idolo: 13 }, pt: '' } } } });
  const setup = parseValorSetup(result)!;

  it('presses only what is different, team first', () => {
    assert.deepEqual(valorActions(text, setup), [
      { act: 'partySwap', id: 3, slot: 1 },
      { act: 'equipTo', id: 12, h: 1 },
      { act: 'abilSet', id: 1, i: 1, s: 0 },
      { act: 'abilSet', id: 1, i: 2, s: 1 },
      { act: 'equipTo', id: 13, h: 3 },
    ]);
  });

  it('has nothing to press when the account already matches, and goes back to how it was', () => {
    const after = structuredClone(save) as typeof save & { heroes: Array<Record<string, unknown>> };
    after.party = [1, 3, null, null, null];
    Object.assign(after.heroes[0], { ab: [1, 2], eq: { arma: 11, habilidade: 12 } });
    Object.assign(after.heroes[2], { eq: { idolo: 13 } });
    assert.deepEqual(valorActions(JSON.stringify(after), setup), []);
    assert.deepEqual(valorActions(JSON.stringify(after), setupOfSave(text)!, true), [
      { act: 'partySwap', id: 2, slot: 1 },
      { act: 'eqRemove', h: 1, slot: 'habilidade' },
      { act: 'abilSet', id: 1, i: 0, s: 0 },
      { act: 'abilSet', id: 1, i: 1, s: 1 },
      { act: 'eqRemove', h: 3, slot: 'idolo' },
    ]);
  });

  it('tells how far the strongest hero is above the middle of the team', () => {
    assert.equal(summarizeValorSave(text)?.lead, 5);
    assert.equal(summarizeValorSave(JSON.stringify({ ...save, party: [1] }))?.lead, 0);
  });

  it('refuses when a hero or an item is gone', () => {
    assert.equal(valorActions(JSON.stringify({ ...save, items: save.items.slice(0, 1) }), setup), null);
    assert.equal(valorActions(JSON.stringify({ ...save, heroes: save.heroes.slice(0, 2) }), setup), null);
    // Out on an expedition the game would empty the place instead of putting it there.
    const away = save.heroes.map((hero) => (setup.party.includes(hero.id) && !save.party.includes(hero.id) ? { ...hero, ex: 'e1' } : hero));
    assert.ok(away.some((hero) => 'ex' in hero));
    assert.equal(valorActions(JSON.stringify({ ...save, heroes: away }), setup), null);
    assert.equal(parseValorSetup('{}'), null);
  });

  it('takes the game code only from the game site', () => {
    const page = (url: string): string => `SITE_BUILD = "bfd29042f0"; var M = [{"n":"a","u":"${url}"},{"n":"b","u":"b.js","l":1}];`;
    assert.deepEqual(parseValorBuild(page('js/a.js')), { build: 'bfd29042f0', urls: ['https://valoridle.com.br/js/a.js'] });
    assert.equal(parseValorBuild(page('https://outro.site/a.js')), null);
    assert.equal(parseValorBuild('<html></html>'), null);
  });

  it('takes the list of a newer game version, and refuses a broken one', () => {
    assert.equal(useValorData('{"build":"x","agents":[]}'), false);
    assert.equal(valorDataBuild(), VALOR_DATA.build);
    assert.equal(useValorData(JSON.stringify({ ...VALOR_DATA, build: 'nova' })), true);
    assert.equal(valorDataBuild(), 'nova');
    assert.equal(useValorData(JSON.stringify(VALOR_DATA)), true);
  });

  it('goes to a stage and stays there, or goes back to moving on', () => {
    assert.deepEqual(valorStageActions(44), [{ chg: 'auto', on: 0 }, { act: 'goStage', s: 44 }]);
    assert.deepEqual(valorStageActions(null), [{ chg: 'auto', on: 1 }, { act: 'goFront' }]);
    const at = (cur: number, auto: boolean): string => JSON.stringify({ prog: { cur, auto, max: 60 } });
    assert.equal(isOnValorStage(at(44, false), 44), true);
    assert.equal(isOnValorStage(at(44, true), 44), false);
    assert.equal(isOnValorStage(at(60, true), null), true);
  });
});
