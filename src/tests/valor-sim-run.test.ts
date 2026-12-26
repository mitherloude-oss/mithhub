import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runSim, simHero, simItem, simSave } from './fake-valor-game';

/** The whole search with few fights: enough for a made-up game where the numbers are far apart. */
const SEARCH = ['--itens', 'todos', '--herois', 'todos', '--lutas', '3000', '--esforco', '0.05', '--rapido'];
const REMEMBER = [...SEARCH, '--memoria', 'memoria'];
const run = async (save: object, memory: string | null = null, args = SEARCH) => {
  const answer = await runSim('triagem.js', memory === null ? args : [...args, '--memoria', 'memoria'], { save: JSON.stringify(save), ...(memory === null ? {} : { memoria: memory }) });
  const { memoria, ...rest } = answer;
  return { answer: rest, memory: memoria as string, kept: memoria === undefined ? null : JSON.parse(memoria) };
};
const bag = () => simSave({ heroes: [simHero(6, 6, 5)], items: [simItem(20, 'arma', 5, 90, { rf: 3 }), simItem(21, 'arma', 4, 50)] });
/** The one change of the account: hero 2 with weapon 21, and the one it had loose or sold. */
const changed = (sold = false) => {
  const save = bag();
  const [old, next] = [12, 21].map((id) => save.items.find((item: { id: number }) => item.id === id));
  Object.assign(old, { eq: 0 });
  Object.assign(next, { eq: 2 });
  save.heroes.find((hero: { id: number }) => hero.id === 2).eq.arma = 21;
  if (sold) save.items = save.items.filter((item: { id: number }) => item.id !== 12);
  return save;
};

describe('valoridle simulator, whole runs', () => {
  it('answers the same with the fights it remembers, and fights again what a refine changed', async () => {
    const first = await run(bag(), '');
    assert.deepEqual([first.kept.v, first.kept.herdou, first.kept.sonda.length], [2, false, 4]);
    const again = await run(bag(), first.memory);
    assert.deepEqual([again.answer, again.kept.herdou], [first.answer, true]);
    assert.deepEqual(again.kept.sonda, first.kept.sonda);
    // A piece of the team already above the least refine of the search goes from +3 to +9.
    const refined = bag();
    refined.items.find((item: { id: number }) => item.id === 11).rf = 9;
    const [with_, without] = [await run(refined, first.memory), await run(refined, '')];
    assert.equal(with_.kept.herdou, true);
    assert.notDeepEqual(without.answer.hoje, first.answer.hoje);
    assert.deepEqual(with_.answer, without.answer);
  });

  it('keeps probes for the next time also when the team is another one', async () => {
    const first = await run(bag(), '');
    const second = await run(changed(), first.memory);
    assert.deepEqual([second.kept.herdou, second.kept.sonda.length], [true, 4]);
    assert.deepEqual(second.answer, (await run(changed(), '')).answer);
    assert.equal((await run(changed(), second.memory)).kept.herdou, true);
  });

  it('drops a memory of sold pieces, of the old format or that makes no sense, without stopping', async () => {
    const [first, clean] = [await run(bag(), ''), await run(changed(true), '')];
    for (const memory of [first.memory, JSON.stringify({ ...clean.kept, v: 1 }), '{', JSON.stringify({ ...clean.kept, sonda: [null] })]) {
      const { answer, kept } = await run(changed(true), memory);
      assert.deepEqual([answer, kept.herdou], [clean.answer, false]);
    }
  });

  it('ends with an empty place in the team, and leaves it where it is', async () => {
    const save = { ...bag(), party: [1, null, 3, 4, 5] };
    const { answer } = await run(save, null, SEARCH.filter((arg) => arg !== '--rapido'));
    assert.deepEqual([answer.vazias, answer.estado.party.length, answer.estado.party[1]], [1, 5, 0]);
    // 6 is the best of the bench: it takes the place of one that is there, and the line tells of whom.
    const at = answer.estado.party.indexOf(6);
    assert.ok(at >= 0 && at !== 1);
    assert.ok(answer.passos.some((step: string) => step.startsWith(`Heroi6 Mítico #6 no lugar de Heroi${save.party[at]} `)), answer.passos.join('\n'));
    assert.deepEqual([(await run(bag())).answer.vazias], [0]);
    const stages = await runSim('fases.js', [], { save: JSON.stringify(save) });
    assert.ok(stages.poder > 0 && stages.fases.length > 0);
    const pets = await runSim('pets.js', [], { save: JSON.stringify(save) });
    assert.deepEqual(pets.xp.pets.map(({ heroi }: { heroi: number }) => heroi), [1, 3, 4, 5]);
  });

  it('compares a team that lost a hero with nobody to take the place', async () => {
    const save = bag();
    const heroes = Object.fromEntries([1, 2, 3, 4].map((id) => [id, { ab: [0, 1], eq: { arma: 10 + id } }]));
    const answer = await runSim('triagem.js', ['--itens', 'nada', '--herois', 'nada', '--times', 'times', '--sempre', '--rapido'], { save: JSON.stringify(save), times: JSON.stringify([{ party: [1, 2, 3, 4, 0], heroes }]) });
    assert.deepEqual(answer.estado.party, [1, 2, 3, 4, 0]);
    assert.ok(answer.depois.farm < answer.hoje.farm);
  });

  it('takes every better copy of the heroes of the team, and goes on to the end', async () => {
    // The search of the whole team only knows the copies of the team: the better ones have to be there before it starts.
    const save = simSave({ heroes: [simHero(21, 1, 6), simHero(22, 2, 6), simHero(23, 3, 6), simHero(6, 6, 5)], items: [simItem(20, 'arma', 5, 90, { rf: 3 })] });
    const { answer } = await run(save, null, SEARCH.filter((arg) => arg !== '--rapido').map((arg) => (arg === '3000' ? '9000' : arg)));
    for (const id of [21, 22, 23]) assert.ok(answer.estado.party.includes(id), JSON.stringify(answer.estado.party));
    assert.ok(Object.values(answer.estado.heroes as Record<string, { eq: { arma: number } }>).some(({ eq }) => eq.arma === 20));
  });

  it('answers when the team wins nothing, and when there is hardly any time to search', async () => {
    const lost = { ...bag(), prog: { cur: 900, max: 900 } };
    const beaten = (await run(lost, null, SEARCH.filter((arg) => arg !== '--rapido'))).answer;
    assert.equal(beaten.estado.party.length, 5);
    assert.doesNotMatch([...beaten.explica, ...beaten.fora].join('\n'), /NaN|Infinity/);
    const { answer } = await run(bag(), null, SEARCH.filter((arg) => arg !== '--rapido').map((arg) => (arg === '3000' ? '100' : arg)));
    assert.equal(answer.estado.party.length, 5);
  });

  it('changes only pieces when only the pieces may change, and never repeats one', async () => {
    const { answer } = await run(bag(), null, [...SEARCH.map((arg, k) => (k === 3 ? 'nada' : arg)), '--so', 'itens']);
    assert.deepEqual([...answer.estado.party].sort(), [1, 2, 3, 4, 5]);
    const worn = Object.values(answer.estado.heroes as Record<string, { ab: number[]; eq: { arma: number } }>);
    for (const { ab } of worn) assert.deepEqual(ab, [0, 1]);
    const pieces = worn.map(({ eq }) => eq.arma).filter(Boolean);
    assert.ok(pieces.includes(20) && new Set(pieces).size === pieces.length, pieces.join());
  });

  it('leaves out a piece of another account that would open a trade for almost nothing', async () => {
    const block = 100_000_000;
    const bring = async (atk: number, free: Record<string, number>): Promise<[boolean, unknown]> => {
      const items = [...[20, 21, 22, 23, 24].map((id) => simItem(id, 'arma', 5, 90, { rf: 3 })), simItem(block + 30, 'arma', 5, atk, { rf: 3 })];
      const args = ['--itens', 'todos', '--herois', 'nada', '--so', 'itens', '--lutas', '6000', '--esforco', '0.1', '--rapido', '--trocas', 'trocas'];
      const { estado, economia } = await runSim('triagem.js', args, { save: JSON.stringify(simSave({ items })), trocas: JSON.stringify({ bloco: block, vagas: free }) });
      return [Object.values<{ eq: { arma: number } }>(estado.heroes).some(({ eq }) => eq.arma > block), economia];
    };
    // Worth almost the same as what the account has; the same piece in a trade that is already paid; and one that is worth it.
    const [little, paid, much] = await Promise.all([bring(92, {}), bring(92, { 1: 4 }), bring(400, {})]);
    assert.deepEqual([little, paid, much], [[false, { trocas: 1, pecas: 1 }], [true, null], [true, null]]);
  });

  it('never puts in the team a hero that is out on an expedition, and still tests the free copy', async () => {
    const save = simSave({ heroes: [simHero(6, 6, 6, { ex: 'e1' }), simHero(7, 6, 5)] });
    const { answer } = await run(save);
    assert.ok(answer.estado.party.includes(7) && !answer.estado.party.includes(6), JSON.stringify(answer.estado.party));
    assert.ok(answer.explica.some((line: string) => /#6: está em expedição/.test(line)), answer.explica.join('\n'));
    // One that comes from another account leaves the expedition before the trade.
    const borrowed = simSave({ heroes: [simHero(6, 6, 6, { ex: 'e1', mk: 'Conta 2 #6' })] });
    assert.ok((await run(borrowed)).answer.estado.party.includes(6));
  });
});

describe('valoridle Market search', () => {
  const offer = (id: string, r: number, atk: number, price: number, cur: 'gold' | 'dia', kind: 'item' | 'hero' = 'item') =>
    kind === 'item'
      ? { id, kind, name: 'couraca', r, info: 'Peitoral', bars: [], lines: [`+${atk} Ataque`], price, cur, mode: 'compra', mine: false }
      : { id, kind, name: 'Heroi8', r, info: 'dps · Nv 90', bars: [90, 90, 90, 90, 90, 90], lines: [], price, cur, mode: 'compra', mine: false };
  const buy = async (offers: object[], change: object) => {
    const { compras, caros, saldo } = await runSim('triagem.js', ['--mercado', 'market', '--lutas', '3000', '--esforco', '0.1', '--rapido'], { save: JSON.stringify(simSave({}, change)), market: JSON.stringify(offers) });
    return { ids: compras.map(({ id }: { id: string }) => id).sort() as string[], spent: compras.reduce((sum: number, { price }: { price: number }) => sum + price, 0) as number, caros: caros as string[], saldo: saldo as string };
  };

  it('only suggests what the account can pay, all together', async () => {
    const offers = [offer('caro', 5, 300, 5000, 'gold'), offer('a', 4, 120, 600, 'gold'), offer('b', 4, 110, 600, 'gold'), offer('c', 4, 100, 300, 'gold')];
    const rich = await buy(offers, { gold: 1e6 });
    assert.ok(rich.ids.includes('caro') && rich.ids.length === 4, rich.ids.join());
    const poor = await buy(offers, { gold: 1000 });
    assert.ok(!poor.ids.includes('caro') && poor.ids.length > 0 && poor.spent <= 1000, `${poor.ids.join()} = ${poor.spent}`);
    assert.deepEqual((await buy(offers, { gold: 10 })).ids, []);
  });

  it('counts the diamonds it is told, and refuses nothing when they are unknown', async () => {
    const offers = [offer('heroi', 6, 0, 40, 'dia', 'hero')];
    assert.deepEqual((await buy(offers, { dia: 50 })).ids, ['heroi']);
    const short = await buy(offers, { dia: 39 });
    assert.deepEqual([short.ids, short.caros.length], [[], 1]);
    assert.match(short.caros[0], /custa 40 diamantes e sobram 39/);
    const unknown = await buy(offers, { dia: null });
    assert.deepEqual(unknown.ids, ['heroi']);
    assert.match(unknown.saldo, /Não consegui ler os diamantes/);
  });
});
