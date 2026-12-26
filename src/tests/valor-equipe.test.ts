import assert from 'node:assert/strict';
import * as path from 'node:path';
import { describe, it } from 'node:test';

const SIM = path.join(__dirname, '..', 'sim');
const { criarEquipe, forcaDe, forcaDaLuta, quantosTimes } = require(path.join(SIM, 'equipe.js'));
const { SLOTS } = require(path.join(SIM, 'distribuir.js'));

type Worn = Record<string, Record<string, number>>;
interface Team {
  time: number[];
  ab: Record<string, number[]>;
  eq: Worn;
}
const random = (seed = 7) => (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

/** Eight heroes: 1-5 are today's team. 6 and 7 are only good together, and only with the support pieces nobody wears today. */
const heroes = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, a: i, fn: ['tank', 'dps', 'dps', 'apoio', 'debuffer', 'apoio', 'apoio', 'dps'][i], n: 3 }));
const ids = SLOTS.map((_: string, slot: number) => Array.from({ length: 8 }, (_unused, k) => 100 * (slot + 1) + k));
const pool = Object.fromEntries(SLOTS.map((slot: string, i: number) => [slot, ids[i]]));
const at = Object.fromEntries(ids.flat().map((id: number) => [id, id % 100 < 5 ? { atk: 20 } : { sup: 20 }]));
const conj = Object.fromEntries(ids.flat().map((id: number) => [id, id % 100 >= 6 ? 'sagrado' : '']));
const today: Team = { time: [1, 2, 3, 4, 5], ab: Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, [0, 1]])), eq: Object.fromEntries([1, 2, 3, 4, 5].map((id, k) => [id, Object.fromEntries(SLOTS.map((slot: string, i: number) => [slot, ids[i][k]]))])) };

const total = (team: Team, id: number, key: string): number => SLOTS.reduce((sum: number, slot: string) => sum + (at[team.eq[id][slot]]?.[key] ?? 0), 0);
/** The stage a team reaches in this made-up game. */
function reach(team: Team): number {
  let stage = 300;
  for (const id of team.time) {
    stage += (id === 6 || id === 7 ? total(team, id, 'sup') * 0.25 : id === 8 ? 0 : total(team, id, 'atk') * 0.15) + (team.ab[id].includes(2) ? 4 : 0);
  }
  if (team.time.includes(6) !== team.time.includes(7)) stage -= 30;
  if (team.time.includes(6) && team.time.includes(7)) stage += 25;
  if (!team.time.includes(1)) stage -= 40;
  return stage;
}
const sampleOf = (x: Team, next: () => number) => ({ x, farm: reach(x) / 300 + (next() - 0.5) * 0.1, forca: reach(x) + (next() - 0.5) * 20 });
const engine = (next: () => number, extra: object = {}) => criarEquipe({ herois: heroes, pool, at, conj, sorteio: next, tamanho: 5, ...extra });
function whole(team: Team): void {
  const worn = team.time.flatMap((id) => Object.values(team.eq[id])).filter(Boolean);
  assert.equal(new Set(worn).size, worn.length, 'a piece on two heroes');
  assert.equal(new Set(team.time).size, team.time.length, 'a hero twice');
  for (const id of team.time) {
    assert.deepEqual(Object.keys(team.eq[id]).sort(), [...SLOTS].sort());
    assert.ok(team.ab[id].length === 2 && team.ab[id][0] !== team.ab[id][1]);
    for (const slot of SLOTS) assert.ok(team.eq[id][slot] === 0 || pool[slot].includes(team.eq[id][slot]), 'a piece in the wrong place');
  }
}

describe('the whole team at once', () => {
  it('finds two heroes that only pay when they come together, with their own pieces', () => {
    const next = random();
    const search = engine(next);
    search.aprender(Array.from({ length: 150 }, (_, k) => sampleOf(k % 2 ? search.perto(today) : search.aoAcaso(), next)));
    for (let round = 0; round < 5; round += 1) search.aprender((search.propor(60, round > 3 ? 0.5 : 1) as Team[]).map((x) => sampleOf(x, next)));
    const found: Team[] = search.candidatos();
    found.forEach(whole);
    const best = found.reduce((a, b) => (reach(b) > reach(a) ? b : a));
    assert.ok(best.time.includes(6) && best.time.includes(7) && best.time.includes(1), best.time.join());
    assert.ok(total(best, 6, 'sup') + total(best, 7, 'sup') >= 140, 'the supports did not get the support pieces');
    // One change at a time never gets there: each of the two alone makes the team of today worse.
    for (const [comes, leaves] of [[6, 4], [7, 4], [6, 5], [7, 5]]) {
      const one: Team = JSON.parse(JSON.stringify(today));
      one.time[one.time.indexOf(leaves)] = comes;
      one.eq[comes] = one.eq[leaves];
      one.ab[comes] = [0, 1];
      assert.ok(reach(one) < reach(today));
    }
    assert.ok(reach(best) > reach(today) + 20);
    // The best team without some heroes, to know what each one is worth; and one hero of the bench in the first proposals.
    assert.ok((search.candidatos({ sem: [6, 8] }) as Team[]).every(({ time }) => !time.includes(6) && !time.includes(8)));
    const forced: Team[] = search.propor(3, 0.5, [[8], today.time]);
    assert.ok(forced[0].time.includes(8));
    assert.deepEqual([...forced[1].time].sort(), today.time);
    // A hero that does not pay its training is out of every proposal from then on.
    search.barrar(6);
    for (const team of [...(search.propor(20) as Team[]), ...(search.candidatos() as Team[])]) assert.ok(!team.time.includes(6));
  });

  it('never repeats a piece, even with fewer pieces than heroes and in every kind of draw', () => {
    const next = random(3);
    const few = { ...pool, arma: ids[0].slice(0, 3), idolo: [] };
    const start: Team = JSON.parse(JSON.stringify(today));
    for (const id of start.time) {
      start.eq[id].idolo = 0;
      if (!few.arma.includes(start.eq[id].arma)) start.eq[id].arma = 0;
    }
    const search = engine(next, { pool: few });
    const drawn: Team[] = Array.from({ length: 80 }, (_, k) => (k % 2 ? search.perto(start) : search.aoAcaso()));
    drawn.forEach(whole);
    search.aprender(drawn.map((x) => sampleOf(x, next)));
    (search.propor(10) as Team[]).forEach(whole);
    (search.vizinhos(start, 10) as Team[]).forEach(whole);
    (search.candidatos({ pedidos: [{ com: [8] }] }) as Team[]).forEach(whole);
    assert.ok((search.candidatos({ geral: 0, farm: 0, chefe: 0, pedidos: [{ com: [8] }] }) as Team[]).every(({ time }) => time.includes(8)));
  });

  it('keeps heroes and skills still when only the pieces may change', () => {
    const next = random(5);
    const search = criarEquipe({ herois: heroes.slice(0, 5), pool, at, conj, sorteio: next, tamanho: 5, fixas: today.ab });
    assert.equal(search.times, 1);
    search.aprender(Array.from({ length: 60 }, () => sampleOf(search.perto(today), next)));
    for (const team of [...(search.propor(5) as Team[]), ...(search.candidatos() as Team[]), ...(search.vizinhos(today, 5) as Team[])]) {
      whole(team);
      assert.deepEqual([...team.time].sort(), today.time);
      assert.deepEqual(team.ab, today.ab);
    }
  });

  it('dresses the team again only with the pieces it may use', () => {
    const next = random();
    const search = engine(next);
    search.aprender(Array.from({ length: 150 }, () => sampleOf(search.perto(today, 0), next)));
    const all = new Set<number>(ids.flat());
    const first = search.vestirSo(today, all) as Team;
    whole(first);
    const gone = [first.eq[2][SLOTS[0]], first.eq[3][SLOTS[1]]];
    const without = search.vestirSo(today, new Set([...all].filter((id) => !gone.includes(id)))) as Team;
    whole(without);
    assert.ok(!without.time.some((id) => Object.values(without.eq[id]).some((piece) => gone.includes(piece))));
    assert.ok(search.prever(without) <= search.prever(first) + 1e-9);
    // Four pieces left for five heroes.
    assert.equal(search.vestirSo(today, new Set([...all].filter((id) => !ids[0].slice(4).includes(id)))), null);
  });

  it('measures each copy of a character, never puts two in a team, and does not trust the rarest', () => {
    const next = random(11);
    // 9 is another copy of hero 2, and 10 of hero 6: the first fights much worse, the second a bit better.
    const both = [...heroes, { ...heroes[1], id: 9 }, { ...heroes[5], id: 10 }];
    const asOne = (team: Team): Team => {
      const same = (id: number): number => (id === 9 ? 2 : id === 10 ? 6 : id);
      return { time: team.time.map(same), ab: Object.fromEntries(team.time.map((id) => [same(id), team.ab[id]])), eq: Object.fromEntries(team.time.map((id) => [same(id), team.eq[id]])) };
    };
    const far = (team: Team): number => reach(asOne(team)) - (team.time.includes(9) ? 40 : 0) + (team.time.includes(10) ? 12 : 0);
    const search = criarEquipe({ herois: both, pool, at, conj, sorteio: next, tamanho: 5 });
    assert.equal(search.times, quantosTimes([1, 2, 1, 1, 1, 2, 1, 1], 5));
    const learn = (teams: Team[]): void => {
      for (const { time } of teams) assert.ok(!(time.includes(2) && time.includes(9)) && !(time.includes(6) && time.includes(10)), time.join());
      search.aprender(teams.map((x) => ({ x, farm: 1, forca: far(x) + (next() - 0.5) * 20 })));
    };
    learn(Array.from({ length: 200 }, (_, k) => (k % 2 ? search.perto(today) : search.aoAcaso())));
    for (let round = 0; round < 5; round += 1) learn(search.propor(60, round > 3 ? 0.5 : 1));
    const best = (search.candidatos() as Team[]).reduce((a, b) => (far(b) > far(a) ? b : a));
    assert.ok(!best.time.includes(9) && best.time.includes(10), best.time.join());
  });

  it('reads how far a team goes out of one fight', () => {
    assert.equal(forcaDe(499, 0.51), 499);
    assert.equal(forcaDe(499, 1), 524);
    assert.equal(forcaDe(499, 0), 439);
    // A quick win says more than a slow one, and a near miss more than a rout.
    const [quick, slow, near, rout] = [{ win: 1, bf: 0, d: 150 }, { win: 1, bf: 0, d: 240 }, { win: 0, bf: 0.05, d: 240 }, { win: 0, bf: 0.95, d: 90 }].map((fight) => forcaDaLuta(499, fight));
    assert.ok(quick > slow && slow > near && near > rout, [quick, slow, near, rout].join());
    const seen = Array.from({ length: 101 }, (_, k) => forcaDe(499, k / 100));
    assert.ok(seen.every((stage, k) => Number.isFinite(stage) && (k === 0 || stage >= seen[k - 1])));
  });
});
