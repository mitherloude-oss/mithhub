import { valorHeroName, valorItemName, valorPetName, valorRarityName, valorSlotName } from './valoridle-export';
import { VALOR_RULES as R } from './valoridle-rules-data';
import type { ValorSetup } from './valoridle-swaps';
import type { ValorChest } from './valoridle';

/** What the analysis suggests beyond the swaps. */
export interface ValorRefineSuggestion {
  itemId: number;
  hero: string;
  label: string;
  from: number;
  to: number;
}

export interface ValorTransferSuggestion {
  fromHeroId: number;
  toHeroId: number;
  fromLabel: string;
  toLabel: string;
  fromLevel: number;
  toLevel: number;
  /** The Transferência this one asks for; without it, the best of the bag. */
  percent?: number;
  /** Comes from another account: the game's mark, that finds it here after the trade; that account and its `orgKey` there. */
  mark?: string;
  /** The one that receives came in a trade too. */
  toMark?: string;
  from?: string;
  key?: string;
  /** 1: with a Transferência that the shop only sells tomorrow. */
  day?: number;
}

export type ValorTransferPair = Pick<ValorTransferSuggestion, 'fromHeroId' | 'toHeroId' | 'percent' | 'mark' | 'toMark'>;

export interface ValorSuggestions {
  refine?: ValorRefineSuggestion[];
  transfers?: ValorTransferSuggestion[];
}

export interface ValorRefineTarget {
  itemId: number;
  to: number;
}

export interface ValorRefineCost {
  /** Exact when every step is sure; otherwise the cost if nothing fails. */
  fragments: number;
  gold: number;
  /** Average with the failures counted. */
  likelyFragments: number;
  likelyGold: number;
  /** The hub stops before spending more than this. */
  maxFragments: number;
  maxGold: number;
  /** Chance of never failing on the way, 0 to 1. */
  noFail: number;
}

export interface ValorPiece {
  itemId: number;
  heroId: number;
  hero: string;
  slot: string;
  name: string;
  rarity: number;
  level: number;
}

export interface ValorRefineRow extends ValorPiece {
  to: number;
  cost: ValorRefineCost;
}

/** A refined piece nobody uses, and what the game gives back for destroying it. */
export interface ValorExtractRow {
  itemId: number;
  slot: string;
  name: string;
  rarity: number;
  level: number;
  fragments: number;
  gold: number;
}
/** The level is the one of the confirmation: a piece refined since then is left alone. */
export type ValorExtractTarget = Pick<ValorExtractRow, 'itemId' | 'level'>;

export interface ValorTransferPlan {
  /** The number it has in this account now. */
  fromHeroId: number;
  toHeroId: number;
  /** Name, rarity and level of the hero that disappears, as the confirmation shows it. */
  fromLabel: string;
  toLabel: string;
  /** Consumable to spend: xp10 to xp80. */
  kind: string;
  percent: number;
  experience: number;
  levelNow: number;
  levelAfter: number;
  mark?: string;
  blocked: null | 'gone' | 'locked' | 'in-use' | 'equipped' | 'wanted' | 'fixed' | 'no-item' | 'same' | 'divine';
}

export type ValorFuseKind = 'item' | 'hero' | 'pet';
/** Items and heroes have a number; pets, the key of the save. */
export type ValorOwnedId = number | string;

export interface ValorFusePlan {
  to: number;
  rows: Array<{ rarity: number; name: string; have: number; chance: number }>;
  /** Items of the account that go in, by name: what the confirmation shows and the only ones used. */
  items: Array<{ id: ValorOwnedId; name: string; rarity: number }>;
  fusions: number;
  /** Average of what is left or created, by rarity, from the ones that can be used. */
  results: Array<{ rarity: number; name: string; count: number }>;
  /** Of the ones that go in, how many are marked as new: never looked at. */
  fresh: number;
  /** Set aside because an analysis wants them. */
  kept: number;
}

export interface ValorPlan {
  gold: number;
  fragments: number;
  pieces: ValorPiece[];
  refine: ValorRefineRow[];
  refineTotal: ValorRefineCost;
  /** Suggested pieces that are no longer in the account, or are already there. */
  refineDone: number;
  /** Refined pieces nobody uses, best paid first. */
  extract: ValorExtractRow[];
  transfers: ValorTransferPlan[];
  /** Transfer consumables in the bag. */
  consumables: Record<string, number>;
  fuse: ValorFusePlan;
  fuseHeroes: ValorFusePlan;
  fusePets: ValorFusePlan;
  chests: ValorChestPlan;
  /** Eggs the page shows ready to open; 0 when it shows none or did not answer. */
  eggs: number;
  /** Boss to farm with the team of now; null when none gives a chest. */
  farmStage: number | null;
}

/** The chests of an account, and whether the game opens them all at once there. */
export interface ValorChestPlan {
  /** By colour, in the order of the game, and the ones of the dungeons. */
  rows: Array<{ kind: ValorChest | 'dungeon'; count: number }>;
  total: number;
  vip: boolean;
}

/** Up to which rarity to combine: items and heroes on one side, pets on the other. Kept for every account. */
export interface ValorFuseGoals {
  gear: number;
  pets: number;
}
export const DEFAULT_FUSE_GOALS: ValorFuseGoals = { gear: 3, pets: 3 };
export function cleanFuseGoals(raw: unknown): ValorFuseGoals {
  const { gear, pets } = dict(raw);
  const goal = (value: unknown, base: number): number => (VALOR_FUSE_TARGETS.some((rarity) => rarity === value) ? (value as number) : base);
  return { gear: goal(gear, DEFAULT_FUSE_GOALS.gear), pets: goal(pets, DEFAULT_FUSE_GOALS.pets) };
}

export type ValorOpenKind = 'all' | 'chests' | 'eggs';
/** Opens chests, eggs or both and combines what comes out, with what was free in the confirmation. */
export interface ValorOpenOrder {
  open: ValorOpenKind;
  goals: ValorFuseGoals;
  /** Of what comes out of the chests. */
  combine: 'item' | 'hero' | 'both';
  items: number[];
  heroes: number[];
  pets: string[];
}

/** What is asked about an account before showing the buttons. */
export interface ValorPlanRequest {
  refine?: ValorRefineTarget[];
  transfers?: ValorTransferPair[];
  fuseTo?: ValorFuseGoals;
}

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const ids = (value: unknown): number[] => (Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id)) : []);

/** A save with its lists ready; null for anything that is not a whole save. */
export function parseValorSave(text: string): Dict | null {
  try {
    const save = dict(JSON.parse(text));
    return Array.isArray(save.heroes) && Array.isArray(save.items) && Array.isArray(save.party) ? save : null;
  } catch {
    return null;
  }
}

export const VALOR_REFINE_MAX = R.refine.max;
export const refineLevel = (item: Dict): number => Math.max(0, Math.min(R.refine.max, Math.floor(num(item.rf))));
const stepCost = (rarity: number, level: number): { fragments: number; gold: number } => ({
  fragments: R.refine.fragments[level] ?? 0,
  gold: Math.round((R.refine.rarityGold[rarity] ?? R.refine.rarityGold[0]) * (R.refine.gold[level] ?? 0)),
});
/** Cost of one try, from the level the piece has. */
export const valorRefineStep = stepCost;

/**
 * Cost of taking a piece from one level to another. A failure takes one level off, and each failure
 * at a step adds to its chance (RF.PITY). The average comes from walking that same rule many times.
 */
export function refineCost(rarity: number, from: number, to: number, misses: Record<string, unknown> = {}): ValorRefineCost {
  const key = JSON.stringify([rarity, from, to, misses]);
  const known = costs.get(key);
  if (known) return known;
  if (costs.size >= 500) costs.clear();
  const cost = walkRefine(rarity, from, to, misses);
  costs.set(key, cost);
  return cost;
}

/** The same question always has the same answer, and the screen asks it again every minute. */
const costs = new Map<string, ValorRefineCost>();

function walkRefine(rarity: number, from: number, to: number, misses: Record<string, unknown>): ValorRefineCost {
  const cost = { fragments: 0, gold: 0, likelyFragments: 0, likelyGold: 0, maxFragments: 0, maxGold: 0, noFail: 1 };
  const chance = (level: number, missed: number): number => Math.min(1, R.refine.chance[level] + R.refine.pity * missed);
  for (let level = from; level < Math.min(to, R.refine.max); level += 1) {
    const step = stepCost(rarity, level);
    cost.fragments += step.fragments;
    cost.gold += step.gold;
    cost.noFail *= chance(level, num(misses[level]));
  }
  if (cost.noFail >= 1) return { ...cost, likelyFragments: cost.fragments, likelyGold: cost.gold, maxFragments: cost.fragments, maxGold: cost.gold };
  const random = seeded(71);
  const runs = 400;
  for (let run = 0; run < runs; run += 1) {
    const missed = new Map(Object.entries(misses).map(([level, count]) => [Number(level), num(count)]));
    for (let level = from, tries = 0; level < to && tries < 2_000; tries += 1) {
      const step = stepCost(rarity, level);
      cost.likelyFragments += step.fragments / runs;
      cost.likelyGold += step.gold / runs;
      if (random() < chance(level, missed.get(level) ?? 0)) {
        missed.delete(level);
        level += 1;
      } else {
        missed.set(level, (missed.get(level) ?? 0) + 1);
        level = Math.max(0, level - 1);
      }
    }
  }
  cost.likelyFragments = Math.round(cost.likelyFragments);
  cost.likelyGold = Math.round(cost.likelyGold);
  return { ...cost, maxFragments: Math.ceil(cost.likelyFragments * 1.5), maxGold: Math.ceil(cost.likelyGold * 1.5) };
}

/** Same numbers for the same question, so the preview does not change while it is being read. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const addCost = (a: ValorRefineCost, b: ValorRefineCost): ValorRefineCost => ({
  fragments: a.fragments + b.fragments,
  gold: a.gold + b.gold,
  likelyFragments: a.likelyFragments + b.likelyFragments,
  likelyGold: a.likelyGold + b.likelyGold,
  maxFragments: a.maxFragments + b.maxFragments,
  maxGold: a.maxGold + b.maxGold,
  noFail: a.noFail * b.noFail,
});
const NO_COST: ValorRefineCost = { fragments: 0, gold: 0, likelyFragments: 0, likelyGold: 0, maxFragments: 0, maxGold: 0, noFail: 1 };

/** The pieces the team is wearing, hero by hero. */
export function teamPieces(save: Dict): ValorPiece[] {
  const items = new Map(list(save.items).map((item) => [item.id, item]));
  const heroes = new Map(list(save.heroes).map((hero) => [hero.id, hero]));
  return ids(save.party).flatMap((id) => {
    const hero = heroes.get(id);
    if (!hero) return [];
    return Object.values(dict(hero.eq)).flatMap((itemId) => {
      const item = items.get(itemId);
      return item ? [pieceOf(item, hero)] : [];
    });
  });
}

function pieceOf(item: Dict, hero: Dict | undefined): ValorPiece {
  return {
    itemId: num(item.id),
    heroId: num(hero?.id),
    hero: hero ? valorHeroName(hero.a) : '',
    slot: valorSlotName(item.s),
    name: valorItemName(item.nm),
    rarity: num(item.r),
    level: refineLevel(item),
  };
}

export function refineRows(save: Dict, targets: readonly ValorRefineTarget[]): ValorRefineRow[] {
  const items = new Map(list(save.items).map((item) => [item.id, item]));
  const heroes = new Map(list(save.heroes).map((hero) => [hero.id, hero]));
  const seen = new Set<number>();
  return targets.flatMap(({ itemId, to }) => {
    const item = items.get(itemId);
    const goal = Math.min(R.refine.max, Math.floor(num(to)));
    if (!item || seen.has(itemId) || refineLevel(item) >= goal) return [];
    seen.add(itemId);
    return [{ ...pieceOf(item, heroes.get(num(item.eq))), to: goal, cost: refineCost(num(item.r), refineLevel(item), goal, dict(item.rpf)) }];
  });
}

/** Experience a hero of this rarity needs to leave the level (`xpReq` of the game). */
export function xpToNext(level: number, rarity: number): number {
  const top = R.xpLevels.length;
  const base = level <= top ? Math.max(10, R.xpLevels[level - 1] ?? 10) : R.xpLast * Math.pow(1.04, level - top);
  return Math.ceil(base * (R.xpRarity[rarity] ?? 1));
}

/** All the experience a hero already got (`heroTotXp`). */
export function heroTotalXp(hero: Dict): number {
  let total = num(hero.xp);
  for (let level = 1; level < num(hero.lv); level += 1) total += xpToNext(level, num(hero.r));
  return Math.max(num(hero.txp), Math.floor(total));
}

export function levelWith(hero: Dict, experience: number): number {
  let level = Math.max(1, num(hero.lv));
  let left = num(hero.xp) + experience;
  for (let guard = 0; guard < 500; guard += 1) {
    const needed = xpToNext(level, num(hero.r));
    if (left < needed) break;
    left -= needed;
    level += 1;
  }
  return level;
}

export const heroLabel = (hero: Dict): string => `${valorHeroName(hero.a)} ${valorRarityName(hero.r)} Nv ${num(hero.lv)}`;

/** Heroes of any team of the game: it refuses to consume them (`heroInUse`). */
export function heroesInUse(save: Dict): Set<number> {
  const pvp = dict(save.pvp);
  const used = new Set<number>([...ids(save.party), ...ids(pvp.atk), ...ids(pvp.def), ...ids(save.gbt), ...ids(save.twt)]);
  const preset = Array.isArray(save.presets) && Number.isSafeInteger(save.dunPs) ? dict(save.presets[save.dunPs as number]) : {};
  for (const id of ids(preset.ids)) used.add(id);
  for (const hero of list(save.heroes)) if (hero.ex) used.add(num(hero.id));
  return used;
}

/** Transfer consumables of the bag, best first. */
export function transferItems(save: Dict): string[] {
  const bag = dict(save.cons);
  return Object.keys(R.transfer)
    .sort((a, b) => R.transfer[b] - R.transfer[a])
    .flatMap((kind) => Array.from({ length: Math.min(99, Math.max(0, Math.floor(num(bag[kind])))) }, () => kind));
}

/** Each pair with the consumable it asks for, or the best one left: the bigger the donor, the bigger the share it gets. */
export function transferPlans(save: Dict, pairs: readonly ValorTransferPair[], wanted: ReadonlySet<number> = new Set(), fixed: ReadonlySet<number> = new Set()): ValorTransferPlan[] {
  const heroes = new Map(list(save.heroes).map((hero) => [num(hero.id), hero]));
  const used = heroesInUse(save);
  const bag = transferItems(save);
  const spent = new Set<number>();
  /** Two donors for the same hero add up. */
  const extra = new Map<number, number>();
  const byMark = new Map(list(save.heroes).map((hero) => [dict(hero.c).o, hero]));
  return pairs
    // One that came in a trade has a new number here: the mark tells which it is.
    .map((one) => {
      const from = one.mark ? byMark.get(one.mark) : heroes.get(one.fromHeroId);
      const to = one.toMark ? byMark.get(one.toMark) : heroes.get(one.toHeroId);
      return { pair: { ...one, fromHeroId: from ? num(from.id) : one.fromHeroId, toHeroId: to ? num(to.id) : one.toHeroId }, from, to };
    })
    .sort((a, b) => (b.from ? heroTotalXp(b.from) : 0) - (a.from ? heroTotalXp(a.from) : 0))
    .map(({ pair, from, to }) => {
      const base = { ...pair, fromLabel: from ? heroLabel(from) : '', toLabel: to ? heroLabel(to) : '', kind: '', percent: 0, experience: 0, levelNow: num(to?.lv), levelAfter: num(to?.lv) };
      if (!from || !to || spent.has(pair.fromHeroId) || spent.has(pair.toHeroId)) return { ...base, blocked: 'gone' as const };
      if (from === to) return { ...base, blocked: 'same' as const };
      if (from.lk) return { ...base, blocked: 'locked' as const };
      if (fixed.has(pair.fromHeroId)) return { ...base, blocked: 'fixed' as const };
      if (num(from.r) >= 7) return { ...base, blocked: 'divine' as const };
      const asked = pair.percent ? bag.findIndex((kind) => Math.round(R.transfer[kind] * 100) === pair.percent) : 0;
      const kind = bag[asked];
      const share = kind ? R.transfer[kind] : (pair.percent ?? 0) / 100;
      const experience = Math.floor(heroTotalXp(from) * share);
      const total = (extra.get(pair.toHeroId) ?? 0) + experience;
      const plan = { ...base, kind: kind ?? '', percent: Math.round(share * 100), experience, levelAfter: levelWith(to, total) };
      if (used.has(pair.fromHeroId)) return { ...plan, blocked: 'in-use' as const };
      // One that was brought here to give its EXP is held for that, not for a team.
      if (wanted.has(pair.fromHeroId) && !pair.mark) return { ...plan, blocked: 'wanted' as const };
      if (Object.values(dict(from.eq)).some(Boolean)) return { ...plan, blocked: 'equipped' as const };
      if (!kind) return { ...plan, blocked: 'no-item' as const };
      bag.splice(asked, 1);
      spent.add(pair.fromHeroId);
      extra.set(pair.toHeroId, total);
      return { ...plan, blocked: null };
    });
}

/** The highest rarity combining can aim for: the game does not combine past Mítico → Supremo. */
export const VALOR_FUSE_TARGETS = [1, 2, 3, 4, 5, 6] as const;

/** Items of the other teams of the game (tower, PvP, saved teams) are worn without `eq`. */
function wornElsewhere(save: Dict): Set<number> {
  const out = new Set<number>();
  const walk = (value: unknown, depth: number): void => {
    if (typeof value === 'number') out.add(value);
    else if (depth < 4 && value !== null && typeof value === 'object') for (const part of Object.values(value)) walk(part, depth + 1);
  };
  for (const key of ['twEq', 'paEq', 'pdEq', 'presets']) walk(save[key], 0);
  for (const hero of list(save.heroes)) walk(hero.eq, 0);
  return out;
}

/** Share of what was spent on a piece that the game gives back when it is extracted (`RF.REFUND`). */
const REFUND = 0.5;

/**
 * Refined pieces nobody uses: what the game extracts, minus the pinned ones, the ones of other teams, the ones
 * the analysis wants, the ones of special sets and the ones with a Selo de Valor, that are worth real money.
 */
export function extractPool(save: Dict, keep: ReadonlySet<number>): ValorExtractRow[] {
  const worn = wornElsewhere(save);
  return list(save.items)
    .filter((item) => (refineLevel(item) > 0 || num(item.rfF) > 0) && !item.eq && !item.lk && !item.pn && !item.vs && !worn.has(num(item.id)) && !keep.has(num(item.id)) && !R.exclusiveItems.includes(String(item.nm)))
    .map((item) => ({ itemId: num(item.id), slot: valorSlotName(item.s), name: valorItemName(item.nm), rarity: num(item.r), level: refineLevel(item), fragments: Math.floor(num(item.rfF) * REFUND), gold: Math.floor(num(item.rfG) * REFUND) }))
    .sort((a, b) => a.rarity - b.rarity || b.fragments - a.fragments || a.itemId - b.itemId);
}

/** At this level the piece gets its extra line. */
export const VALOR_BEST_REFINE = 6;

/** What each piece of the team below +6 would likely cost to get there: the refine analysis weighs its gain against it. */
export function bestRefineCosts(saveText: string): { fragments: number; costs: Record<number, number> } | null {
  const save = parseValorSave(saveText);
  if (!save) return null;
  const rows = refineRows(save, teamPieces(save).map(({ itemId }) => ({ itemId, to: VALOR_BEST_REFINE })));
  return { fragments: num(save.frag), costs: Object.fromEntries(rows.map(({ itemId, cost }) => [itemId, cost.likelyFragments])) };
}

/**
 * Items of one rarity that may be combined: the game's own rule (free, unlocked, not refined, not of a
 * special set), minus the pinned ones, the ones of other teams and the ones the analysis wants.
 */
export function fusePool(save: Dict, rarity: number, keep: ReadonlySet<ValorOwnedId>, kind: ValorFuseKind = 'item'): Array<{ id: ValorOwnedId; fresh: boolean }> {
  if (kind === 'pet') return petPool(save, rarity, keep);
  if (kind === 'hero') return heroPool(save, rarity, keep);
  const worn = wornElsewhere(save);
  const value = (item: Dict): number => Object.values(dict(item.st)).reduce<number>((sum, stat) => sum + num(stat), 0);
  return list(save.items)
    .filter((item) => num(item.r) === rarity && gameFuses(item) && !item.pn && !worn.has(num(item.id)) && !keep.has(num(item.id)))
    .sort((a, b) => value(a) - value(b) || num(a.id) - num(b.id))
    .map((item) => ({ id: num(item.id), fresh: item.nw === true }));
}

/** Heroes that may be combined: never one that was trained, wears something, is in a saved team or is wanted. */
function heroPool(save: Dict, rarity: number, keep: ReadonlySet<ValorOwnedId>): Array<{ id: number; fresh: boolean }> {
  const saved = new Set((Array.isArray(save.presets) ? save.presets : []).flatMap((preset) => ids(dict(preset).ids)));
  const free = new Set(gamePool(save, rarity, 'hero'));
  const value = (hero: Dict): number => (Array.isArray(hero.b) ? hero.b : []).reduce<number>((sum, stat) => sum + num(stat), 0);
  return list(save.heroes)
    .filter((hero) => free.has(num(hero.id)) && num(hero.lv) <= 1 && !saved.has(num(hero.id)) && !keep.has(num(hero.id)) && !Object.values(dict(hero.eq)).some(Boolean))
    .sort((a, b) => value(a) - value(b) || num(a.id) - num(b.id))
    .map((hero) => ({ id: num(hero.id), fresh: hero.nw === true }));
}

/** Pets of the save with their key. */
const petsOf = (save: Dict): Array<[string, Dict]> => Object.entries(dict(save.pets)).map(([key, pet]) => [key, dict(pet)]);

/** Pets that may be combined: never one that is with a hero, shiny, has a skin, is held by a sale or is wanted. */
function petPool(save: Dict, rarity: number, keep: ReadonlySet<ValorOwnedId>): Array<{ id: string; fresh: boolean }> {
  const free = new Set(gamePool(save, rarity, 'pet'));
  return petsOf(save)
    .filter(([key, pet]) => free.has(key) && !pet.sk && !pet.vs && !keep.has(key))
    .sort(([a, one], [b, two]) => String(one.sp).localeCompare(String(two.sp)) || a.localeCompare(b))
    .map(([id]) => ({ id, fresh: false }));
}

const gameFuses = (item: Dict): boolean => !item.lk && !item.eq && refineLevel(item) === 0 && !R.exclusiveItems.includes(String(item.nm));

/** Everything the game itself would take in "Combinar todos" of a rarity, wanted or not. A shiny (`br`) hero or pet never goes in. */
export function gamePool(save: Dict, rarity: number, kind: ValorFuseKind = 'item'): ValorOwnedId[] {
  if (kind === 'pet') {
    const worn = new Set(list(save.heroes).map((hero) => hero.pt));
    return petsOf(save).flatMap(([key, pet]) => (pet.r === rarity && !pet.br && !worn.has(key) ? [key] : []));
  }
  const used = kind === 'hero' ? heroesInUse(save) : null;
  return list(used ? save.heroes : save.items)
    .filter((one) => num(one.r) === rarity && (used ? !one.lk && !one.br && !used.has(num(one.id)) : gameFuses(one)))
    .map((one) => num(one.id));
}

/** Below this rarity, what drops while combining goes in too: the confirmation says so. */
export const FUSE_OPEN_BELOW = 3;

/** What the account has of a kind, by id. */
export function ownedOf(save: Dict, kind: ValorFuseKind): Array<{ id: ValorOwnedId; rarity: number; name: string }> {
  if (kind === 'pet') return petsOf(save).map(([id, pet]) => ({ id, rarity: num(pet.r), name: valorPetName(pet.sp) }));
  return kind === 'hero'
    ? list(save.heroes).map((hero) => ({ id: num(hero.id), rarity: num(hero.r), name: valorHeroName(hero.a) }))
    : list(save.items).map((item) => ({ id: num(item.id), rarity: num(item.r), name: valorItemName(item.nm) }));
}

/** `only` leaves out everything else: what was not in the confirmation. */
export function fusePlan(save: Dict, to: number, keep: ReadonlySet<ValorOwnedId>, only: ReadonlySet<ValorOwnedId> | null = null, kind: ValorFuseKind = 'item'): ValorFusePlan {
  const goal = Math.max(1, Math.min(6, Math.floor(to)));
  const pools = Array.from({ length: goal }, (_, rarity) => fusePool(save, rarity, keep, kind).filter(({ id }) => only?.has(id) ?? true));
  const size = R.fuse.size;
  const random = seeded(17);
  const runs = 200;
  const left = new Array<number>(goal + 1).fill(0);
  let fusions = 0;
  for (let run = 0; run < runs; run += 1) {
    let carried = 0;
    for (let rarity = 0; rarity < goal; rarity += 1) {
      let count = pools[rarity].length + carried;
      carried = 0;
      for (let missed = 0; count >= size; ) {
        fusions += 1 / runs;
        count -= size;
        const up = (R.fuse.pity[rarity] > 0 && missed >= R.fuse.pity[rarity]) || random() < R.fuse.chance[rarity];
        missed = up ? 0 : missed + 1;
        if (up) carried += 1;
        else count += 1;
      }
      left[rarity] += count / runs;
    }
    left[goal] += carried / runs;
  }
  // A rarity with fewer than four only takes part when the one below sends more up.
  let incoming = false;
  const going = pools.map((pool) => {
    const takes = pool.length >= size || (incoming && pool.length > 0);
    incoming = takes;
    return takes ? pool : [];
  });
  const everything = new Set<ValorOwnedId>();
  const names = new Map(ownedOf(save, kind).map((one) => [one.id, one.name]));
  return {
    to: goal,
    rows: pools.map((pool, rarity) => ({ rarity, name: valorRarityName(rarity), have: pool.length, chance: R.fuse.chance[rarity] })),
    items: going.flatMap((pool, rarity) => pool.map(({ id }) => ({ id, name: names.get(id) ?? '', rarity }))),
    fusions: Math.round(fusions),
    results: left.map((count, rarity) => ({ rarity, name: valorRarityName(rarity), count: Math.round(count * 10) / 10 })),
    fresh: going.flat().filter((item) => item.fresh).length,
    kept: Array.from({ length: goal }, (_, rarity) => fusePool(save, rarity, everything, kind).length - pools[rarity].length).reduce((a, b) => a + b, 0),
  };
}

export function valorPlan(saveText: string, request: ValorPlanRequest, keep: ReadonlySet<number>, keepHeroes: ReadonlySet<number>, farmStage: number | null, keepPets: ReadonlySet<string> = new Set(), eggs = 0, fixed: ReadonlySet<number> = new Set()): ValorPlan | null {
  const save = parseValorSave(saveText);
  if (!save) return null;
  const refine = refineRows(save, request.refine ?? []);
  const goals = request.fuseTo ?? DEFAULT_FUSE_GOALS;
  return {
    gold: Math.floor(num(save.gold)),
    fragments: num(save.frag),
    pieces: teamPieces(save),
    refine,
    refineTotal: refine.reduce((sum, row) => addCost(sum, row.cost), NO_COST),
    refineDone: (request.refine?.length ?? 0) - refine.length,
    extract: extractPool(save, keep),
    transfers: transferPlans(save, request.transfers ?? [], keepHeroes, fixed),
    consumables: Object.fromEntries(Object.keys(R.transfer).map((kind) => [kind, num(dict(save.cons)[kind])])),
    fuse: fusePlan(save, goals.gear, keep),
    fuseHeroes: fusePlan(save, goals.gear, new Set([...keepHeroes, ...fixed]), null, 'hero'),
    fusePets: fusePlan(save, goals.pets, keepPets, null, 'pet'),
    chests: chestPlan(save),
    eggs,
    farmStage,
  };
}

const CHESTS: readonly ValorChest[] = ['branco', 'azul', 'dourado', 'vermelho'];

/** Every chest waiting to be opened. */
export function chestPlan(save: Dict, now = Date.now()): ValorChestPlan {
  const rows = [...CHESTS.map((kind) => ({ kind, count: num(dict(save.chests)[kind]) })), { kind: 'dungeon' as const, count: list(save.dchests).length }].filter(({ count }) => count > 0);
  return { rows, total: rows.reduce((sum, { count }) => sum + count, 0), vip: num(save.vipEnd) > now };
}

/** What is full: the game opens a chest only with two free places for items and, outside the dungeons, two for heroes. */
export function chestFull(save: Dict): 'item' | 'hero' | null {
  if (list(save.items).length + 2 > num(save.invCap)) return 'item';
  const heroes = CHESTS.some((kind) => num(dict(save.chests)[kind]) > 0);
  return heroes && list(save.heroes).length + 2 > num(save.heroCap) ? 'hero' : null;
}

/** Ids a combine must leave alone: what the analysis puts on and what it refines. */
export function valorKeepIds(setup: ValorSetup | null, refine: readonly Pick<ValorRefineSuggestion, 'itemId'>[] = []): number[] {
  return [...new Set([...Object.values(setup?.heroes ?? {}).flatMap((hero) => Object.values(hero.eq ?? {})), ...refine.map((row) => row.itemId)])];
}
