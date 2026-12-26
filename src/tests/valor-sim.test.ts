import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';

type Worn = Record<string, Record<string, number>>;
const SIM = path.join(__dirname, '..', 'sim');
const { SLOTS, atributos, regressao, efeitos, criar } = require(path.join(SIM, 'distribuir.js'));

const random = (seed = 7) => (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

describe('who wears each piece', () => {
  it('counts refining as the game does', () => {
    assert.deepEqual(atributos({ rf: 0, st: { atk: 100 }, md: { cdr: 0.1, extraHits: 2 } }, 3), { atk: 109, cdr: 0.1045, extraHits: 2 });
    assert.equal(atributos({ rf: 5, st: { atk: 100 } }, 3).atk, 117);
  });

  it('separates what each attribute is worth out of noisy fights', () => {
    const next = random();
    const X = Array.from({ length: 600 }, () => ({ atk: Math.floor(next() * 30), def: Math.floor(next() * 30) }));
    const { peso } = regressao(X, X.map(({ atk }) => 1 + atk * 0.01 + (next() - 0.5) * 0.3));
    assert.ok(Math.abs(peso.atk - 0.01) < 0.002 && Math.abs(peso.def) < 0.002, JSON.stringify(peso));
  });

  it('separates pieces that fight in random halves, and never invents a gain out of too few fights', () => {
    const fights = (count: number, pieces: number, next: () => number): { X: number[][]; y: number[] } => {
      const X = Array.from({ length: count / 2 }, () => Array.from({ length: pieces }, () => (next() < 0.5 ? 1 : 0))).flatMap((half) => [half, half.map((on) => 1 - on)]);
      return { X, y: X.map((half) => 0.5 + half[0] * 0.05 + (next() - 0.5) * 0.4) };
    };
    const many = fights(6000, 29, random());
    const [first, ...others] = efeitos(many.X, many.y) as Array<{ e: number; v: number }>;
    assert.ok(Math.abs(first.e - 0.05) < 0.01 && Math.sqrt(first.v) < 0.005, JSON.stringify(first));
    assert.ok(others.every(({ e, v }) => Math.abs(e) < 4 * Math.sqrt(v)));
    // 40 fights in mirrored pairs say 20 things about 29 pieces: there is no single answer.
    const few = fights(40, 29, random(3));
    for (const { e, v } of efeitos(few.X, few.y) as Array<{ e: number; v: number }>) assert.ok(Math.abs(e) < 0.5 && v > 0, `${e} ${v}`);
  });

  it('finds a set of four and a swap between two heroes, which one change at a time never showed', () => {
    // Pieces 1-6 and 11-16 are worn; 21-24 are weaker alone, but four of them on hero 1 are worth a lot.
    const ids = SLOTS.map((_: string, slot: number) => [slot + 1, slot + 11, ...(slot < 4 ? [slot + 21] : [])]);
    const pool = Object.fromEntries(SLOTS.map((slot: string, i: number) => [slot, ids[i]]));
    const at = Object.fromEntries(ids.flat().map((id: number) => [id, id > 20 ? { atk: 15 } : id > 10 ? { atk: 25 } : { def: 25 }]));
    const conj = Object.fromEntries(ids.flat().map((id: number) => [id, id > 20 ? 'sombrio' : '']));
    const worn: Worn = { 1: {}, 2: {} };
    SLOTS.forEach((slot: string, i: number) => {
      worn[1][slot] = i + 1;
      worn[2][slot] = i + 11;
    });
    const sum = (eq: Worn, hero: number, key: string): number => SLOTS.reduce((total: number, slot: string) => total + (at[eq[hero][slot]]?.[key] ?? 0), 0);
    const worth = (eq: Worn): number => 1 + sum(eq, 1, 'atk') * 0.004 + sum(eq, 2, 'def') * 0.004 + (SLOTS.filter((slot: string) => conj[eq[1][slot]]).length >= 4 ? 0.5 : 0);
    const next = random();
    const search = criar({ time: [1, 2], pool, at, conj, sorteio: next });
    search.aprender(Array.from({ length: 300 }, () => {
      const eq = search.sortear(worn, true);
      const y = worth(eq) + (next() - 0.5) * 0.1;
      return { eq, y: [y, 0.5, 0.5] };
    }));
    const found: Worn[] = search.candidatos(worn);
    const best = found.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    assert.deepEqual(SLOTS.map((slot: string) => best[1][slot]), [21, 22, 23, 24, 15, 16]);
    assert.equal(sum(best, 2, 'def'), 150);
    for (const eq of found) {
      const used = [1, 2].flatMap((hero) => Object.values(eq[hero]).filter(Boolean));
      assert.equal(new Set(used).size, used.length, 'a piece is never in two heroes');
    }
    assert.equal(search.trocar({ 1: { arma: 1 }, 2: { arma: 11 } }, 1, 'arma', 11)[2].arma, 1);
  });

  it('always puts the whole set of six in the fight, even when the pieces look worse', () => {
    const pool = Object.fromEntries(SLOTS.map((slot: string, i: number) => [slot, [i + 1, i + 11, i + 21]]));
    const ids = SLOTS.flatMap((_: string, i: number) => [i + 1, i + 11, i + 21]);
    const at = Object.fromEntries(ids.map((id: number) => [id, id > 20 ? { atk: 15 } : { atk: 25 }]));
    const conj = Object.fromEntries(ids.map((id: number) => [id, id > 20 ? 'sombrio' : '']));
    const worn: Worn = { 1: Object.fromEntries(SLOTS.map((slot: string, i: number) => [slot, i + 1])), 2: Object.fromEntries(SLOTS.map((slot: string, i: number) => [slot, i + 11])) };
    const search = criar({ time: [1, 2], pool, at, conj, sorteio: random() });
    search.aprender(Array.from({ length: 200 }, () => {
      const eq = search.sortear(worn, true);
      const y = 1 + [1, 2].reduce((total, hero) => total + SLOTS.reduce((sum: number, slot: string) => sum + at[eq[hero][slot]].atk, 0), 0) * 0.004;
      return { eq, y: [y, 0.5, 0.5] };
    }));
    const pieces = (search.candidatos(worn) as Worn[]).flatMap((eq) => [1, 2].map((hero) => Object.values(eq[hero]).filter((id) => conj[id]).length));
    assert.ok(pieces.includes(4) && pieces.includes(6), pieces.join());
  });

  it('sends to the isolated page every file that the simulator asks for', () => {
    const lab = fs.readFileSync(path.join(__dirname, '..', 'main', 'valor-lab.js'), 'utf8');
    for (const file of fs.readdirSync(SIM)) {
      const asked = [...fs.readFileSync(path.join(SIM, file), 'utf8').matchAll(/require\('\.\/([\w-]+)'\)/g)].map((match) => `${match[1]}.js`);
      for (const name of asked.filter((name) => name !== 'motor.js' || file === 'sim.js')) assert.ok(lab.includes(`'${name}'`), `${file} asks for ${name}`);
    }
  });
});
