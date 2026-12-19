import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { currentHubAlerts } from '../shared/hub-alerts';
import { bestChestStage, chestPowerLimit, chestStillDrops } from '../shared/valor-stages';
import { parseValorAnalysis, parseValorStages, summarizeValorSave } from '../shared/valoridle';

describe('valoridle boss chest', () => {
  it('drops only on bosses, up to twice the recommended power', () => {
    assert.equal(chestPowerLimit(9), 2934);
    assert.deepEqual([chestStillDrops(2934, 9), chestStillDrops(2935, 9), chestStillDrops(100, 8), chestStillDrops(0, 9), chestStillDrops(100, 99_999)], [true, false, false, false, false]);
  });

  it('stays in the boss with the most XP among the open ones the team beats with a chest', () => {
    const row = (stage: number, xpPerMinute: number, wins = 1) => ({ stage, xpPerMinute, wins });
    const stages = [row(148, 2000), row(9, 1900), row(159, 1500, 0.6), row(149, 1200), row(139, 1000), row(179, 5000)];
    assert.equal(bestChestStage({ power: 20_000, frontier: 169, stages })?.stage, 149);
    assert.equal(bestChestStage({ power: 20_000, frontier: 169, stages: [row(149, 900, 0.5), row(159, 100, 0.2), row(139, 1, 0)] })?.stage, 149);
    assert.equal(bestChestStage({ power: 9e9, frontier: 169, stages }), null);
  });

  it('reads the simulated stages, with the boss of the frontier apart', () => {
    const fases = [{ fase: 148, xp: 1300, vit: 1, seg: 60 }, { fase: 139, xp: 1200, vit: 1, seg: 50, teto: 43_754, nivel: 60 }, { fase: 169, xp: 10, vit: 0.125, seg: 200, teto: 62_360, nivel: 70 }];
    const read = parseValorStages(JSON.stringify({ atual: fases[0], fases, fronteira: 169, poder: 16_000 }));
    assert.deepEqual([read?.chest?.stage, read?.chest?.chestLevel, read?.wall?.wins, read?.best.length], [139, 60, 0.125, 2]);
  });
});

describe('valoridle wall', () => {
  const save = (prog: object, rend: object): string => JSON.stringify({ party: [], heroes: [], items: [], prog, rend });
  const lost = { t: 900, x: 100, w: 0, l: 4, p: 16_018, at: 2 };

  it('warns only for the boss of the frontier, lost and still being tried', () => {
    const stuck = (prog: object, rend: object) => summarizeValorSave(save(prog, rend))?.stuck;
    assert.deepEqual(stuck({ max: 169, cur: 168, auto: true }, { 169: lost }), { stage: 169, losses: 4 });
    assert.deepEqual(stuck({ max: 169, cur: 169, auto: false }, { 169: lost }), { stage: 169, losses: 4 });
    assert.equal(stuck({ max: 169, cur: 139, auto: false }, { 169: lost }), null);
    assert.equal(stuck({ max: 169, cur: 169, auto: true }, { 169: { ...lost, l: 2 } }), null);
    assert.equal(stuck({ max: 168, cur: 168, auto: true }, { 168: lost }), null);
  });

  it('becomes an alert of the hub, with the simulated chance when there is one', () => {
    const a = summarizeValorSave(save({ max: 169, cur: 169, auto: true }, { 169: lost, 139: { t: 148, x: 2480, w: 1, l: 0, p: 13_931, at: 1 } }))!;
    assert.deepEqual([a.power, a.chestStage?.stage], [16_018, 139]);
    const alerts = (wins?: number) => currentHubAlerts({ pokeidle: {}, valoridle: { a }, valorBoss: { a: wins === undefined ? null : { stage: 169, wins } } }, 1);
    assert.equal(alerts()[0].key, 'valoridle:a:boss-169');
    assert.match(alerts()[0].message, /Travado no chefe da fase 169: 4 derrotas/);
    assert.match(alerts(0.12)[0].message, /12%/);
  });
});

describe('valoridle analysis result', () => {
  const hero = (id: number, lv: number, r: number, more = {}) => ({ id, lv, r, ...more });
  const save = { heroes: [hero(1, 37, 3), hero(2, 1, 5), hero(3, 30, 3, { lk: true }), hero(4, 1, 5), hero(5, 40, 6), hero(6, 1, 5), hero(7, 20, 3), hero(8, 1, 5)], twt: [7] };
  const result = JSON.stringify({
    hoje: {}, depois: {}, passos: [], estado: { party: [2, 4, 6, 8] }, refino: [{ id: 9, heroi: 'Kael', peca: 'Arma: Espada #9', de: 1, ate: 3 }],
    duelos: [[1, 2], [3, 4], [5, 6], [7, 8], [1, 900_000]].map(([idSai, idEntra]) => ({ idSai, idEntra, sai: `s${idSai}`, entra: `e${idEntra}` })),
    cortes: { testados: 24, pecas: 10, itens: 5, herois: 32, copias: 2 }, explica: ['Kael Mítico #2: rende 5% a menos'], paradas: ['Espada #1: melhor uso em Rey', 7],
  });

  it('never offers to spend a hero that is locked, in a team or rarer than who receives', () => {
    const read = parseValorAnalysis(result, 0, 1, JSON.stringify(save))!;
    assert.deepEqual(read.transfers, [{ fromHeroId: 1, toHeroId: 2, fromLabel: 's1', toLabel: 'e2', fromLevel: 37, toLevel: 1 }]);
    assert.deepEqual(read.refine, [{ itemId: 9, hero: 'Kael', label: 'Arma: Espada #9', from: 1, to: 3 }]);
    assert.deepEqual([read.tested, read.skipped, read.stayedOut.length], [{ heroes: 24, items: 10 }, { items: 5, heroes: 32, copies: 2 }, 1]);
    assert.deepEqual(read.spareItems, ['Espada #1: melhor uso em Rey']);
    assert.deepEqual(parseValorAnalysis(result, 0, 1)?.transfers, []);
  });
});
