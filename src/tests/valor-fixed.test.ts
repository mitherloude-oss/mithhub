import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanFixed, cleanFixedAccounts, fixableHeroes, fixedHeroes, saveWithFixed } from '../shared/valor-fixed';
import { helpFile, helpHeld } from '../shared/valor-help';
import { parseValorSave, transferPlans, valorPlan } from '../shared/valoridle-actions';
import { runSim, simHero, simSave } from './fake-valor-game';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Hero 7 is idle, full of EXP and has an equal in the team: the one the plan picks first. */
const account = (seal = false): Raw => simSave({ heroes: [simHero(7, 2, 3, { lv: 90, ...(seal ? { vs: 1 } : {}) }), simHero(8, 8, 4, { lv: 80 }), simHero(12, 5, 3, { lv: 1 })] }, { cons: { xp50: 1 }, gold: 1000 });
const donors = async (save: string): Promise<number[]> => {
  const { cenarios } = (await runSim('carregador.js', ['--plano'], { save })) as Raw;
  return cenarios.flatMap(({ passar }: Raw) => Object.values(passar).flatMap((rows) => (rows as Raw[]).map(({ de }) => de)));
};

describe('valoridle fixed heroes', () => {
  it('keeps the plan away from who the person fixed', async () => {
    const save = JSON.stringify(account());
    assert.ok((await donors(save)).includes(7));
    assert.ok(!(await donors(saveWithFixed(save, { on: [7], off: [] }))).includes(7));
  });

  it('starts with the seal fixed, until the person lets it go', async () => {
    const save = JSON.stringify(account(true));
    assert.ok(!(await donors(saveWithFixed(save))).includes(7));
    assert.ok((await donors(saveWithFixed(save, { on: [], off: [7] }))).includes(7));
  });

  it('refuses the transfer of a fixed one, even of one that came in a trade', () => {
    const save = parseValorSave(JSON.stringify(account()))!;
    const pair = { fromHeroId: 7, toHeroId: 8, percent: 50 };
    assert.equal(transferPlans(save, [pair], new Set(), new Set([7]))[0].blocked, 'fixed');
    assert.notEqual(transferPlans(save, [pair])[0].blocked, 'fixed');
    assert.deepEqual([...fixedHeroes(save, { on: [8], off: [] })], [8]);
  });

  it('never combines a fixed one', () => {
    const save = JSON.stringify(simSave({ heroes: [20, 21, 22, 23, 24].map((id) => simHero(id, 5, 1, { lv: 1 })) }, {}));
    const going = (fixed: number[]): unknown[] => valorPlan(save, { fuseTo: { gear: 2, pets: 1 } }, new Set(), new Set(), null, new Set(), 0, new Set(fixed))!.fuseHeroes!.items.map(({ id }) => id);
    assert.ok(going([]).length > 0);
    assert.ok(!going([20, 21]).some((id) => id === 20 || id === 21));
  });

  it('does not send a fixed one from another account, and says why', () => {
    const other = account();
    for (const hero of other.heroes) Object.assign(hero, { c: { o: `m${hero.id}` } }, hero.id === 7 ? { lv: 190 } : {});
    const source = { profileId: 'p3', label: 'Conta 3', save: saveWithFixed(JSON.stringify(other), { on: [7], off: [] }) };
    const sent = JSON.parse(helpFile([source])) as Raw[];
    assert.deepEqual([7, 8].map((id) => sent.find((hero) => hero.id % 1000 === id)?.sai), [false, true]);
    assert.equal(helpHeld([source], []).find(({ label }) => label.endsWith('Nv 190'))?.why, 'fixed');
  });

  it('lists the team first, then who has EXP or the seal', () => {
    const rows = fixableHeroes(account(true));
    assert.deepEqual(rows.map(({ inTeam }) => inTeam), [...rows.map(({ inTeam }) => inTeam)].sort((a, b) => Number(b) - Number(a)));
    assert.deepEqual(rows.filter(({ inTeam }) => !inTeam).map(({ id, seal }) => [id, seal]), [[7, true], [8, false]]);
  });

  it('accepts only hero numbers from the screen and the file', () => {
    assert.deepEqual(cleanFixed({ on: [1, 1, -2, 'x', 3.5], off: null }), { on: [1], off: [] });
    assert.deepEqual(cleanFixedAccounts({ p1: { on: [4] }, p2: {}, p3: 7 }), { p1: { on: [4], off: [] } });
    assert.deepEqual(cleanFixedAccounts('x'), {});
  });
});
