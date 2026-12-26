import { TRADE_MAX } from './valor-alt';
import { orgKey, type ValorOrgMove } from './valor-org';

/** One object in one trade. It may only pass through an account, when the trades already made have room for it. */
export interface ValorTradeMove extends ValorOrgMove {
  /** The account it still goes to after this trade. */
  then?: string;
  /** The account it left first, when it already passed through another. */
  origin?: string;
}

/** One trade between two accounts, already with what each side gives. */
export interface ValorTradeBatch {
  a: string;
  b: string;
  aGives: ValorTradeMove[];
  bGives: ValorTradeMove[];
}

/** The object by the account it left first: the same key in every trade it takes part in. */
export const firstKey = ({ kind, from, origin, id }: ValorTradeMove): string => orgKey({ kind, from: origin ?? from, id });

/** Heroes first, then the rarest: the same order the screen lists them in. */
const byWeight = (a: ValorOrgMove, b: ValorOrgMove): number => Number(a.spare) - Number(b.spare) || Number(b.kind === 'hero') - Number(a.kind === 'hero') || b.r - a.r;

interface Pass {
  i: number;
  j: number;
  via: number;
}
/** How many trades each pair of accounts makes, and what passes through a third one. */
interface Plan {
  trades: number[];
  passes: Pass[];
}

/** Plans looked at in each round, and rounds of each search for a way: a plan is made again at every change of the state. */
const WIDTH = 24;
const TRIES = 400;

/** The pairs of `n` accounts, and the place of each one in the list. */
function pairsOf(n: number): { pairs: Array<[number, number]>; at: number[][] } {
  const pairs: Array<[number, number]> = [];
  const at = Array.from({ length: n }, () => Array<number>(n).fill(-1));
  for (let i = 0; i < n; i += 1)
    for (let j = i + 1; j < n; j += 1) {
      at[i][j] = at[j][i] = pairs.length;
      pairs.push([i, j]);
    }
  return { pairs, at };
}

/**
 * Whether everything arrives with these trades: what does not fit straight goes through a third account.
 * Between two pairs the order is always the same one, so whoever has to receive first does.
 */
function waysFor(trades: readonly number[], wanted: readonly number[][], loose: readonly number[][], at: readonly number[][]): Pass[] | null {
  const n = wanted.length;
  const free = wanted.map((row, i) => row.map((count, j) => (i === j ? 0 : TRADE_MAX * trades[at[i][j]] - count)));
  const left: Array<[number, number]> = [];
  for (let i = 0; i < n; i += 1)
    for (let j = 0; j < n; j += 1) {
      if (i === j || free[i][j] >= 0) continue;
      if (-free[i][j] > loose[i][j]) return null;
      for (let k = free[i][j]; k < 0; k += 1) left.push([i, j]);
      free[i][j] = 0;
    }
  const after = new Map<number, number[]>();
  /** Whether `to` already has to come before `from`. */
  const reaches = (from: number, to: number, seen = new Set<number>()): boolean => from === to || (!seen.has(from) && (seen.add(from), (after.get(from) ?? []).some((next) => reaches(next, to, seen))));
  const passes: Pass[] = [];
  let tries = 0;
  const place = (k: number): boolean => {
    if (k === left.length) return true;
    if ((tries += 1) > TRIES) return false;
    const [i, j] = left[k];
    for (let via = 0; via < n; via += 1) {
      if (via === i || via === j || free[i][via] <= 0 || free[via][j] <= 0) continue;
      const [first, second] = [at[i][via], at[via][j]];
      if (reaches(second, first)) continue;
      free[i][via] -= 1;
      free[via][j] -= 1;
      after.set(first, [...(after.get(first) ?? []), second]);
      passes.push({ i, j, via });
      if (place(k + 1)) return true;
      passes.pop();
      after.get(first)!.pop();
      free[i][via] += 1;
      free[via][j] += 1;
    }
    return false;
  };
  return place(0) ? passes : null;
}

/** The fewest trades that take everything where it goes; among equals, the one with the fewest objects passing. */
function fewest(wanted: readonly number[][], loose: readonly number[][], pairs: ReadonlyArray<readonly [number, number]>, at: readonly number[][]): Plan {
  const straight: Plan = { trades: pairs.map(([i, j]) => Math.ceil(Math.max(wanted[i][j], wanted[j][i]) / TRADE_MAX)), passes: [] };
  let best = straight;
  let round = [straight];
  while (round.length > 0) {
    const next = new Map<string, Plan>();
    const look = (trades: number[]): void => {
      const key = trades.join();
      if (next.has(key)) return;
      const passes = waysFor(trades, wanted, loose, at);
      if (passes) next.set(key, { trades, passes });
    };
    const change = (trades: readonly number[], ...changes: Array<[number, number]>): number[] => {
      const made = trades.slice();
      for (const [pair, by] of changes) made[pair] += by;
      return made;
    };
    for (const { trades } of round) {
      const made = trades.flatMap((count, pair) => (count > 0 ? [pair] : []));
      for (const p of made) look(change(trades, [p, -1]));
      // Two less for one more: with many accounts there are too many ways to look at all of them.
      if (pairs.length <= 15) for (const p of made) for (const q of made) if (p < q || (p === q && trades[p] > 1)) for (const r of pairs.keys()) if (r !== p && r !== q) look(change(trades, [p, -1], [q, -1], [r, 1]));
    }
    round = [...next.values()].sort((a, b) => a.passes.length - b.passes.length).slice(0, WIDTH);
    if (round.length > 0) best = round[0];
  }
  return best;
}

/**
 * The trades that take every `must` where it goes with the fewest diamonds. What fits in the room left
 * rides along: `extra` never makes a trade, and only goes straight.
 */
export function planTrades(order: readonly string[], must: readonly ValorTradeMove[], extra: readonly ValorTradeMove[] = []): ValorTradeBatch[] {
  const n = order.length;
  const index = new Map(order.map((id, i) => [id, i]));
  const { pairs, at } = pairsOf(n);
  const lists = Array.from({ length: n }, () => Array.from({ length: n }, () => [] as ValorTradeMove[]));
  for (const move of must) {
    const [i, j] = [index.get(move.from), index.get(move.to)];
    if (i !== undefined && j !== undefined && i !== j) lists[i][j].push(move);
  }
  for (const row of lists) for (const list of row) list.sort(byWeight);
  // Only a piece passes: a hero that waits in another account could be used or spent there. Without the game's mark it could not be found again.
  const passable = ({ kind, mark, origin, then }: ValorTradeMove): boolean => kind === 'item' && Boolean(mark) && !origin && !then;
  const { trades, passes } = fewest(lists.map((row) => row.map((list) => list.length)), lists.map((row) => row.map((list) => list.filter(passable).length)), pairs, at);

  for (const { i, j, via } of passes) {
    // The one that matters least takes the longer way.
    const list = lists[i][j];
    const [move] = list.splice(list.lastIndexOf(list.filter(passable).at(-1)!), 1);
    lists[i][via].push({ ...move, to: order[via], then: move.to });
    lists[via][j].push({ ...move, from: order[via], origin: move.from });
  }
  const made = pairs.flatMap(([i, j], pair) => {
    const [go, back] = [lists[i][j].sort(byWeight), lists[j][i].sort(byWeight)];
    const part = (list: ValorTradeMove[], k: number): ValorTradeMove[] => list.slice(k * TRADE_MAX, (k + 1) * TRADE_MAX);
    return Array.from({ length: trades[pair] }, (_, k) => ({ a: order[i], b: order[j], aGives: part(go, k), bGives: part(back, k) })).filter(({ aGives, bGives }) => aGives.length + bGives.length > 0);
  });
  for (const move of extra.slice().sort(byWeight)) {
    const batch = made.find(({ a, b, aGives, bGives }) => (a === move.from && b === move.to && aGives.length < TRADE_MAX) || (b === move.from && a === move.to && bGives.length < TRADE_MAX));
    if (batch) (batch.a === move.from ? batch.aGives : batch.bGives).push(move);
  }
  return inOrder(made, order[0]);
}

/** What makes the main account's team first, then the other teams, then the leftovers; and always after the trade that brings what this one passes on. */
function inOrder(batches: ValorTradeBatch[], main: string): ValorTradeBatch[] {
  const brings = new Map(batches.flatMap((batch) => [...batch.aGives, ...batch.bGives].filter(({ then }) => then).map((move) => [firstKey(move), batch] as const)));
  const needs = new Map(batches.map((batch) => [batch, [...batch.aGives, ...batch.bGives].filter(({ origin }) => origin).map((move) => brings.get(firstKey(move)))]));
  const weight = ({ aGives, bGives }: ValorTradeBatch): number => {
    const team = [...aGives, ...bGives].filter(({ spare }) => !spare);
    return team.some(({ to, then }) => (then ?? to) === main) ? 0 : team.length > 0 ? 1 : 2;
  };
  const left = batches.slice().sort((a, b) => weight(a) - weight(b));
  const done: ValorTradeBatch[] = [];
  while (left.length > 0) {
    const at = left.findIndex((batch) => needs.get(batch)!.every((one) => !one || done.includes(one)));
    done.push(...left.splice(Math.max(0, at), 1));
  }
  return done;
}

/** How many trades it would take with every object going straight to its account. */
export function straightTrades(must: readonly ValorOrgMove[]): number {
  const ways = new Map<string, number>();
  for (const { from, to } of must) ways.set(`${from} ${to}`, (ways.get(`${from} ${to}`) ?? 0) + 1);
  // Each pair counts once, by the way that carries more.
  return [...ways].reduce((sum, [way, count]) => {
    const [from, to] = way.split(' ');
    const back = ways.get(`${to} ${from}`) ?? 0;
    return count > back || (count === back && from < to) ? sum + Math.ceil(count / TRADE_MAX) : sum;
  }, 0);
}

/** Diamonds by account: the game takes one from each side of a trade. */
export function tradeCost(batches: readonly ValorTradeBatch[]): Record<string, number> {
  const cost: Record<string, number> = {};
  for (const { a, b } of batches) for (const id of [a, b]) cost[id] = (cost[id] ?? 0) + 1;
  return cost;
}
