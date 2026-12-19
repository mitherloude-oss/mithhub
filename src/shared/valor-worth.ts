import { valorHeroName, valorHeroRole, valorItemName, valorRarityName, valorSlotName, type ValorMarketRow } from './valoridle-export';

/** A price guessed from what is for sale now: the middle of the closest listings, in one currency. */
export interface ValorPrice {
  cur: 'dia' | 'gold';
  price: number;
  /** Cheapest of them. */
  from: number;
  count: number;
  /** How alike they are: the same thing, the same with other numbers, or only the same kind. */
  like: 'same' | 'near' | 'kind';
}

export interface ValorWorthRow {
  id: number;
  name: string;
  detail: string;
  prices: ValorPrice[];
}

export interface ValorWorth {
  at: number;
  /** Listings read. */
  read: number;
  team: ValorWorthRow[];
  bench: ValorWorthRow[];
  worn: ValorWorthRow[];
  loose: ValorWorthRow[];
}

/** What a hero or item is compared by. */
interface Thing {
  kind: 'hero' | 'item';
  name: string;
  r: number;
  /** Role of a hero, slot of an item. */
  group: string;
  /** Level of a hero, refine of an item. */
  level: number;
  pot: number;
}

const ENOUGH = 3;
const POT_NEAR = 8;
const LEVEL_NEAR = 20;
const TOP = 5;
/** The Market is read from Épico up. */
const MIN_RARITY = 3;
const STATS = ['atk', 'def', 'as', 'ms', 'crit', 'sup'] as const;
const CAPS = [60, 70, 80, 90, 100, 100, 100, 120, 150];
/** Weights of the game for the potential of each role (`ROLE_W`), in the order of STATS. */
const WEIGHTS: Record<string, number[]> = {
  Tanque: [0.6, 2.2, 0.8, 0.4, 0.5, 0.4],
  DPS: [2.2, 0.5, 1.4, 0.4, 1.4, 0.1],
  Curandeiro: [0.3, 1, 0.8, 0.3, 0.3, 2.4],
  Amplificador: [0.6, 0.9, 1, 0.3, 0.6, 2],
  Supressor: [0.6, 0.9, 1, 0.3, 0.6, 2],
};

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** The "Potencial" the game shows for a hero. */
export function heroPotential(bars: readonly number[], rarity: number, role: string): number {
  const weights = WEIGHTS[role] ?? STATS.map(() => 1);
  const cap = CAPS[rarity] ?? 100;
  const got = weights.reduce((sum, weight, i) => sum + weight * Math.min(1, num(bars[i]) / cap), 0);
  return Math.round((100 * got) / weights.reduce((sum, weight) => sum + weight, 0));
}

const thingOfRow = (row: ValorMarketRow): Thing => ({
  kind: row.kind === 'hero' ? 'hero' : 'item',
  name: row.name.replace(/ \+\d+$/, ''),
  r: row.r,
  group: row.info.split(' · ')[0],
  level: Number((row.kind === 'hero' ? /Nv (\d+)/.exec(row.info) : / \+(\d+)$/.exec(row.name))?.[1] ?? 0),
  pot: row.pot,
});

/** One price for each currency with listings like it, the same steps the game uses for its own suggestion. */
function pricesOf(thing: Thing, rows: ReadonlyArray<{ row: ValorMarketRow; like: Thing }>): ValorPrice[] {
  const kind = rows.filter(({ like }) => like.kind === thing.kind && like.r === thing.r);
  const nearPot = (like: Thing): boolean => Math.abs(like.pot - thing.pot) <= POT_NEAR;
  const steps: Array<[ValorPrice['like'], (like: Thing) => boolean]> =
    thing.kind === 'hero'
      ? [
          ['same', (like) => like.name === thing.name && nearPot(like) && Math.abs(like.level - thing.level) <= LEVEL_NEAR],
          ['near', (like) => like.name === thing.name && nearPot(like)],
          ['near', (like) => like.name === thing.name],
          ['kind', (like) => like.group === thing.group && nearPot(like)],
          ['kind', (like) => like.group === thing.group],
        ]
      : [
          ['same', (like) => like.name === thing.name && like.level === thing.level],
          ['near', (like) => like.name === thing.name && Math.abs(like.level - thing.level) <= 2],
          ['kind', (like) => like.group === thing.group && like.level === thing.level],
          ['kind', (like) => like.group === thing.group],
        ];
  return (['dia', 'gold'] as const).flatMap((cur) => {
    const here = kind.filter(({ row }) => row.cur === cur);
    const tries = steps.map(([like, fits]) => ({ like, found: here.filter((one) => fits(one.like)).map(({ row }) => row.price).sort((a, b) => a - b) }));
    const best = tries.find(({ found }) => found.length >= ENOUGH) ?? tries.find(({ found }) => found.length > 0);
    if (!best) return [];
    const { found, like } = best;
    const half = found.length / 2;
    const middle = found.length % 2 ? found[Math.floor(half)] : Math.round((found[half - 1] + found[half]) / 2);
    return [{ cur, price: middle, from: found[0], count: found.length, like }];
  });
}

const usable = (rows: readonly ValorMarketRow[]): Array<{ row: ValorMarketRow; like: Thing }> =>
  rows.filter((row) => row.kind !== 'other' && row.mode === 'compra' && !row.mine && row.price > 0).map((row) => ({ row, like: thingOfRow(row) }));

/** What others ask for something like this listing, in the same currency; null when there is too little to compare. */
export function usualPrice(row: ValorMarketRow, rows: readonly ValorMarketRow[]): number | null {
  const found = pricesOf(thingOfRow(row), usable(rows.filter((other) => other.id !== row.id && other.cur === row.cur)))[0];
  return found && found.count >= ENOUGH && found.like !== 'kind' ? found.price : null;
}

/** Guessed prices of the best heroes and items of an account: the ones playing and the ones that are not. */
export function valorWorth(saveText: string, market: readonly ValorMarketRow[], at: number): ValorWorth | null {
  let save: Dict;
  try {
    save = dict(JSON.parse(saveText));
  } catch {
    return null;
  }
  if (!Array.isArray(save.heroes) || !Array.isArray(save.items) || !Array.isArray(save.party)) return null;
  const rows = usable(market);
  const heroes = list(save.heroes).map((hero) => {
    const role = valorHeroRole(hero.a);
    return { hero, role, pot: heroPotential(Array.isArray(hero.b) ? (hero.b as number[]) : [], num(hero.r), role) };
  });
  const heroRow = ({ hero, role, pot }: (typeof heroes)[number]): ValorWorthRow => ({
    id: num(hero.id),
    name: valorHeroName(hero.a),
    detail: `${valorRarityName(hero.r)} · Nv ${num(hero.lv)} · Potencial ${pot}`,
    prices: num(hero.r) < MIN_RARITY ? [] : pricesOf({ kind: 'hero', name: valorHeroName(hero.a), r: num(hero.r), group: role, level: num(hero.lv), pot }, rows),
  });
  const party = save.party as unknown[];
  const playing = party.flatMap((id) => heroes.filter(({ hero }) => hero.id === id));
  const bench = heroes.filter((one) => !playing.includes(one)).sort((a, b) => num(b.hero.r) - num(a.hero.r) || b.pot - a.pot || num(b.hero.lv) - num(a.hero.lv));
  const strength = (item: Dict): number => Object.values(dict(item.st)).reduce<number>((sum, value) => sum + num(value), 0);
  const items = list(save.items).sort((a, b) => num(b.r) - num(a.r) || num(b.rf) - num(a.rf) || strength(b) - strength(a));
  const worn = new Set(playing.flatMap(({ hero }) => Object.values(dict(hero.eq))));
  const itemRow = (item: Dict): ValorWorthRow => ({
    id: num(item.id),
    name: `${valorItemName(item.nm)}${num(item.rf) ? ` +${num(item.rf)}` : ''}`,
    detail: `${valorRarityName(item.r)} · ${valorSlotName(item.s)}`,
    prices: num(item.r) < MIN_RARITY ? [] : pricesOf({ kind: 'item', name: valorItemName(item.nm), r: num(item.r), group: valorSlotName(item.s), level: num(item.rf), pot: 0 }, rows),
  });
  return {
    at,
    read: market.length,
    team: playing.slice(0, TOP).map(heroRow),
    bench: bench.slice(0, TOP).map(heroRow),
    worn: items.filter((item) => worn.has(item.id)).slice(0, TOP).map(itemRow),
    loose: items.filter((item) => !worn.has(item.id)).slice(0, TOP).map(itemRow),
  };
}
