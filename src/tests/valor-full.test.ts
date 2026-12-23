import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeWholeAccount, type ValorLabRun } from '../main/valor-full';
import { parseValorSetup, saveWithSetup, setupOfSave, valorActions } from '../shared/valoridle-swaps';

const save = JSON.stringify({
  party: [1, 2],
  heroes: [
    { id: 1, a: 1, ab: [0, 1], eq: { arma: 10 }, pt: 'p1' },
    { id: 2, a: 2, ab: [0, 1], eq: { arma: 11 } },
    { id: 3, a: 3, ab: [0, 1], eq: {} },
  ],
  items: [{ id: 10, s: 'arma', eq: 1 }, { id: 11, s: 'arma', eq: 2 }, { id: 12, s: 'arma', eq: 0 }],
  pets: { p1: { sp: 'lume', r: 1, ln: ['xp'] }, p2: { sp: 'lume', r: 2, ln: ['xp'] } },
});
const weapon = (text: string, id: number): number | undefined => setupOfSave(text)!.heroes[id].eq?.arma;
const petOf = (text: string, id: number): string => setupOfSave(text)!.heroes[id].pt ?? '';

/** A simulator that wants weapon 12 on hero 1 and, only after seeing pet p2 there, weapon 10 on hero 2. */
function lab(fail: (calls: string[]) => boolean = () => false): { run: ValorLabRun; calls: string[] } {
  const calls: string[] = [];
  const state = (text: string, change: (eq: Record<number, number | undefined>) => void): object => {
    const eq: Record<number, number | undefined> = { 1: weapon(text, 1), 2: weapon(text, 2) };
    change(eq);
    return { party: [1, 2], heroes: { 1: { ab: [0, 1], eq: { arma: eq[1] }, pt: petOf(text, 1) }, 2: { ab: [0, 1], eq: { arma: eq[2] }, pt: petOf(text, 2) } } };
  };
  const run: ValorLabRun = async (entry, args, files) => {
    calls.push(entry === 'pets.js' ? 'pets' : args.includes('--sempre') ? 'report' : args.includes('--times') ? 'judge' : 'search');
    if (fail(calls)) throw new Error('timeout');
    if (entry === 'pets.js') {
      const better = { fase: 9, antes: {}, depois: {}, pets: [{ heroi: 1, de: petOf(files.save, 1), para: 'p2' }, { heroi: 2, de: petOf(files.save, 2), para: petOf(files.save, 2) }] };
      return JSON.stringify({ xp: better, chefe: better });
    }
    if (args.includes('--times')) return JSON.stringify({ hoje: {}, depois: {}, passos: ['report'], estado: JSON.parse(files.times)[0] });
    return JSON.stringify({ hoje: {}, depois: {}, passos: ['x'], fora: ['last'], memoria: `m${calls.length}`, estado: state(files.save, (eq) => {
      eq[1] = 12;
      if (petOf(files.save, 1) === 'p2') eq[2] = 10;
    }) });
  };
  return { run, calls };
}
const options = { args: [], memory: '', stopped: () => false };

describe('valoridle whole analysis', () => {
  it('moves pieces and pets in the save without leaving two owners', () => {
    const after = saveWithSetup(save, { party: [1, 3], heroes: { 1: { eq: { arma: 11 } }, 3: { ab: [1, 0], eq: { arma: 10 }, pt: 'p1' } } })!;
    const raw = JSON.parse(after);
    assert.deepEqual(raw.items.map((item: { eq: number }) => item.eq), [3, 1, 0]);
    assert.deepEqual([weapon(after, 2), petOf(after, 1), petOf(after, 3), raw.party], [undefined, '', 'p1', [1, 3]]);
  });

  it('searches again until nothing changes, and asking again after applying gives nothing', async () => {
    const first = lab();
    const { text } = await analyzeWholeAccount(save, first.run, options);
    const answer = JSON.parse(text);
    assert.deepEqual(first.calls, ['search', 'pets', 'judge', 'search', 'pets', 'search', 'report']);
    assert.equal(answer.convergiu, true);
    assert.equal(answer.passos.length, 2);
    assert.match(answer.passos[1], /Pet: sai .*, entra /);
    assert.deepEqual(answer.fora, ['last']);
    const applied = saveWithSetup(save, answer.estado)!;
    assert.deepEqual(valorActions(applied, parseValorSetup(text)!), []);
    const again = JSON.parse((await analyzeWholeAccount(applied, lab().run, options)).text);
    assert.deepEqual([again.passos, again.convergiu], [[], true]);
  });

  it('says which place ended empty, so that no piece is counted in two heroes', async () => {
    // One weapon for two heroes: the search gives it to 1, and 2 ends without any.
    const poor = JSON.stringify({ party: [1, 2], heroes: [{ id: 1, a: 1, ab: [0, 1], eq: {} }, { id: 2, a: 2, ab: [0, 1], eq: { arma: 10 } }], items: [{ id: 10, s: 'arma', eq: 2 }], pets: {} });
    const asked: Array<Array<{ heroes: Record<string, { eq: Record<string, number> }> }>> = [];
    const run: ValorLabRun = async (_entry, args, files) => {
      if (!args.includes('--times')) return JSON.stringify({ hoje: {}, depois: {}, passos: ['x'], estado: { party: [1, 2], heroes: { 1: { ab: [0, 1], eq: { arma: 10 } }, 2: { ab: [0, 1], eq: { arma: 0 } } } } });
      asked.push(JSON.parse(files.times));
      return JSON.stringify({ hoje: {}, depois: {}, passos: [], estado: JSON.parse(files.times)[0] });
    };
    await analyzeWholeAccount(poor, run, options);
    assert.equal(asked.length, 1);
    assert.deepEqual([asked[0][0].heroes[1].eq.arma, asked[0][0].heroes[2].eq.arma], [10, 0]);
  });

  it('keeps what it found when a later search fails, but not when the person stops it', async () => {
    const later = (calls: string[]): boolean => calls.filter((call) => call === 'search').length === 2 && calls.at(-1) === 'search';
    const kept = JSON.parse((await analyzeWholeAccount(save, lab(later).run, options)).text);
    assert.deepEqual([kept.convergiu, kept.passos.length], [false, 2]);
    await assert.rejects(analyzeWholeAccount(save, lab(later).run, { ...options, stopped: () => true }), /timeout/);
    await assert.rejects(analyzeWholeAccount(save, lab(() => true).run, options), /timeout/);
  });
});
