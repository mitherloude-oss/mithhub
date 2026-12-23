import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeAlt, joinMemories } from '../main/valor-alt';
import type { ValorLabRun } from '../main/valor-full';
import { altChanged, altGives, altHurts, altMoves, altReserved, altStock, parseKeptAlts, poolAltSave, saveWithoutMoves, type ValorAltSource } from '../shared/valor-alt';

const cert = { o: 'x' };
const B = 100_000_000;
const main = JSON.stringify({ vipEnd: 2000, party: [1], heroes: [{ id: 1, a: 1, r: 4, lv: 90, ab: [0, 1], eq: { arma: 10 }, c: cert }], items: [{ id: 10, s: 'arma', r: 4, eq: 1, c: cert }] });
const source = (extra: object = {}): ValorAltSource => ({
  profileId: 'p2',
  label: 'Conta 2',
  gives: 'all',
  save: JSON.stringify({
    vipEnd: 2000,
    party: [5, 6],
    heroes: [
      { id: 5, a: 2, r: 5, lv: 80, ab: [0, 1], eq: { arma: 20, bota: 25 }, pt: 'p1', c: cert },
      { id: 6, a: 3, r: 4, lv: 80, ab: [0, 1], eq: { arma: 21 }, c: cert },
      { id: 7, a: 3, r: 6, lv: 99, ab: [0, 1], eq: {}, c: cert },
      { id: 8, a: 4, r: 3, lv: 10, ab: [0, 1], eq: {}, c: cert },
    ],
    items: [
      { id: 20, nm: 'n', s: 'arma', r: 5, eq: 5, rf: 2, c: cert },
      { id: 21, nm: 'n', s: 'arma', r: 5, eq: 6, vs: 'selo', c: cert },
      { id: 22, nm: 'n', s: 'arma', r: 5, eq: 0, lk: 1, c: cert },
      { id: 23, nm: 'n', s: 'arma', r: 2, eq: 0, c: cert },
      { id: 24, nm: 'n', s: 'arma', r: 5, eq: 0 },
      { id: 25, nm: 'n', s: 'bota', r: 3, eq: 5, c: cert },
      { id: 26, nm: 'n', s: 'arma', r: 5, eq: 0, c: cert },
    ],
    ...extra,
  }),
});
const teamWith = (...weapons: number[]): { party: number[]; heroes: Record<string, { eq: Record<string, number> }> } => ({ party: weapons.map((_, i) => i + 1), heroes: Object.fromEntries(weapons.map((arma, i) => [i + 1, { eq: { arma } }])) });

describe('valoridle ALT analysis', () => {
  it('puts in the bag only what the game lets out, free, and marked with its account', () => {
    const pool = JSON.parse(poolAltSave(main, [source()]));
    assert.deepEqual(pool.items.map((item: { id: number }) => item.id), [10, B + 20, B + 25, B + 26]);
    assert.deepEqual(pool.heroes.map((hero: { id: number }) => hero.id), [1, B + 5, B + 6, B + 7, B + 8]);
    assert.deepEqual([pool.items[1].eq, pool.items[1].rf, pool.items[1].mk, pool.heroes[1].eq, pool.heroes[1].pt, pool.heroes[1].lv], [0, 2, 'Conta 2 #20', {}, '', 80]);
    assert.equal(pool.items[0].eq, 1);
  });

  it('keeps equal numbers of two accounts apart', () => {
    const sources = [source(), { ...source(), profileId: 'p3', label: 'Conta 3' }];
    const moves = altMoves(teamWith(2 * B + 26), sources);
    assert.deepEqual(moves.map((list) => list.map(({ id }) => id)), [[], [26]]);
  });

  it('tells what is in use there, and only that hurts', () => {
    const { save } = source();
    const [[worn]] = altMoves(teamWith(B + 20), [source()]);
    const [[free]] = altMoves(teamWith(B + 26), [source()]);
    assert.deepEqual([worn.uses, free.uses, free.wornBy], [['team'], [], '']);
    assert.notEqual(worn.wornBy, '');
    assert.deepEqual([altHurts(save, [worn]), altHurts(save, [free])], [true, false]);
  });

  it('gives the place of a hero that left to the best one of another kind, with the pieces that stay', () => {
    const [moves] = altMoves({ party: [B + 5], heroes: { [B + 5]: { eq: { arma: B + 20 } } } }, [source()]);
    const left = JSON.parse(saveWithoutMoves(source().save, moves));
    // Hero 7 is stronger, but its kind is already on the team.
    assert.deepEqual(left.party, [8, 6]);
    const heir = left.heroes.find((hero: { id: number }) => hero.id === 8);
    // The weapon that left gives way to an idle one of the account, taken from whoever had it on the bench.
    assert.deepEqual([heir.eq, heir.pt], [{ bota: 25, arma: 22 }, 'p1']);
    assert.equal(left.items.find((item: { id: number }) => item.id === 22).eq, 8);
    assert.ok(!left.heroes.some((hero: { id: number; eq: { arma?: number } }) => hero.id !== 8 && hero.eq?.arma === 22));
    assert.equal(left.items.find((item: { id: number }) => item.id === 25).eq, 8);
    assert.ok(!left.items.some((item: { id: number }) => item.id === 20));
  });

  it('lets an account below give everything and one above only what is idle', () => {
    const order = ['p1', 'p2', 'p3', 'p4'];
    assert.deepEqual(order.map((main) => order.filter((id) => id !== main).map((id) => altGives(order, main, id))), [
      ['all', 'all', 'all'],
      ['idle', 'all', 'all'],
      ['idle', 'idle', 'all'],
      ['idle', 'idle', 'idle'],
    ]);
    const pool = JSON.parse(poolAltSave(main, [{ ...source(), gives: 'idle' }]));
    assert.deepEqual([pool.items, pool.heroes].map((all) => all.map(({ id }: { id: number }) => id)), [[10, B + 26], [1, B + 7, B + 8]]);
    assert.deepEqual(altStock(source().save), { all: 7, idle: 3 });
  });

  it('protects what is in use anywhere in the game, not only on the map', () => {
    const idle = (extra: object): number => altStock(source(extra).save).idle;
    assert.deepEqual([{ pvp: { def: [7] } }, { pvp: { atk: [7] } }, { gbt: [7] }, { twt: [7] }, { presets: [{ ids: [7] }] }, { twEq: { 5: { arma: 26 } } }, { pdEq: { 5: { arma: 26 } } }].map(idle), [2, 2, 2, 2, 2, 2, 2]);
  });

  it('keeps for an account above what its analysis asked for', async () => {
    const { report } = await analyzeAlt(main, [source()], lab(B + 26).run, options);
    const reserved = new Set(altReserved(report, 'p2', 2000));
    assert.deepEqual([altReserved(report, 'p2', 1000 + 4 * 24 * 3_600_000), altReserved(null, 'p2', 1000)], [[], []]);
    assert.deepEqual([...reserved], ['item:26']);
    assert.ok(!JSON.parse(poolAltSave(main, [{ ...source(), reserved }])).items.some(({ id }: { id: number }) => id === B + 26));
  });

  it('says the answer is old when the main team changed or something left, and survives the disk', async () => {
    const { report } = await analyzeAlt(main, [source()], lab(B + 26).run, options);
    const other = JSON.parse(source().save);
    other.items = other.items.filter(({ id }: { id: number }) => id !== 26);
    const moved = JSON.parse(main);
    moved.heroes[0].eq = {};
    assert.deepEqual([altChanged(report, 'p1', 'p1', main), altChanged(report, 'p1', 'p2', source().save), altChanged(report, 'p1', 'p1', JSON.stringify(moved)), altChanged(report, 'p1', 'p2', JSON.stringify(other)), altChanged(report, 'p1', 'p9', main)], [false, false, true, true, false]);
    assert.deepEqual(parseKeptAlts(JSON.parse(JSON.stringify({ p1: report, bad: { plans: {} }, worse: null }))), new Map([['p1', JSON.parse(JSON.stringify(report))]]));
    assert.equal(parseKeptAlts('x').size, 0);
  });

  /** Always wants this weapon for the main account. */
  const lab = (weapon: number, failLoss = false): { run: ValorLabRun; calls: string[] } => {
    const calls: string[] = [];
    const run: ValorLabRun = async (_entry, args, files) => {
      const pooled = files.save.includes('"mk"');
      const call = args.includes('--memoria') && !pooled ? 'own' : args.includes('--times') ? 'report' : pooled ? (args.includes('--so') ? 'items' : 'full') : 'loss';
      calls.push(call);
      if (call === 'loss' && failLoss) throw new Error('timeout');
      const estado = { party: [1], heroes: { 1: { ab: [0, 1], eq: { arma: pooled ? weapon : 10 } } } };
      return JSON.stringify({ hoje: { farm: 10, chefe: 0.5 }, depois: { farm: 8, chefe: 0.4 }, agora: call === 'report' ? { hoje: { farm: 5, chefe: 0.3 }, depois: { farm: 4, chefe: 0.2 } } : null, push: 49, passos: [], memoria: 'm', estado });
    };
    return { run, calls };
  };
  const options = { memory: '', stopped: () => false, now: () => 1000 };

  it('answers with and without heroes, and measures the account that gives something in use', async () => {
    const { run, calls } = lab(B + 20);
    const { report, memory } = await analyzeAlt(main, [source()], run, options);
    assert.deepEqual(calls, ['own', 'items', 'loss', 'report', 'full']);
    const [account] = report.plans.items.accounts;
    assert.deepEqual(account.loss, { stage: 49, before: { farm: 5, boss: 0.3 }, after: { farm: 4, boss: 0.2 } });
    assert.deepEqual([account.offered, account.held, account.vip, report.mainVip, memory], [7, 3, true, true, 'm']);
  });

  it('hands the fights of one search to the next, unless they are of another level', () => {
    const memory = (niv: number, lutas: object, herdou = true): string => JSON.stringify({ v: 2, niv, herdou, sonda: [niv], lutas });
    assert.deepEqual(JSON.parse(joinMemories(memory(9, { a: 1 }), memory(9, { b: 2 }))).lutas, { a: 1, b: 2 });
    assert.deepEqual(JSON.parse(joinMemories(memory(8, { a: 1 }), memory(9, { b: 2 }))).lutas, { b: 2 });
    // The search refused the first memory: its fights do not come back with the new probes.
    assert.deepEqual(JSON.parse(joinMemories(memory(9, { a: 1 }), memory(9, { b: 2 }, false))).lutas, { b: 2 });
    const many = memory(9, Object.fromEntries(Array.from({ length: 80_000 }, (_, i) => [`k${i}`, 1])));
    assert.equal(joinMemories(many, memory(9, { b: 2 })), memory(9, { b: 2 }));
    assert.deepEqual([joinMemories('kept', undefined), joinMemories('broken', memory(9, {})), joinMemories('', memory(9, {}))], ['kept', memory(9, {}), memory(9, {})]);
  });

  it('does not measure an account that only gives what was free', async () => {
    const { run, calls } = lab(B + 26);
    const { report } = await analyzeAlt(main, [source({ vipEnd: 1 })], run, options);
    assert.deepEqual(calls, ['own', 'items', 'full']);
    assert.deepEqual([report.plans.full.accounts[0].loss, report.plans.full.accounts[0].vip], [null, false]);
  });

  it('keeps the answer when a loss cannot be measured, unless the person stopped', async () => {
    const { report } = await analyzeAlt(main, [source()], lab(B + 20, true).run, options);
    assert.deepEqual([report.plans.full.accounts[0].moves.length, report.plans.full.accounts[0].loss], [1, null]);
    await assert.rejects(analyzeAlt(main, [source()], lab(B + 20, true).run, { ...options, stopped: () => true }), /timeout/);
  });
});
