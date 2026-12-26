import { valorHeroName, valorItemName } from './valoridle-export';
import type { ValorAnalysisResult } from './valoridle';
import type { ValorSetup } from './valoridle-swaps';

/** One account of the ALT analysis, as it was read. */
export interface ValorAltSource {
  profileId: string;
  label: string;
  save: string;
  /** An account below the main one gives everything; one above it, only what is idle. */
  gives: ValorAltGives;
  /** Things the last analysis of an account above asked for: they wait for it. */
  reserved?: ReadonlySet<string>;
}

export type ValorAltGives = 'all' | 'idle';

/** Accounts in the order of the profiles: the first is the most protected. */
export const altGives = (order: readonly string[], main: string, donor: string): ValorAltGives => (order.indexOf(donor) > order.indexOf(main) ? 'all' : 'idle');

/** Something that leaves an account for the main one. */
export interface ValorAltMove {
  kind: 'hero' | 'item';
  /** Its number in the account it is in. */
  id: number;
  name: string;
  r: number;
  level: number;
  refine: number;
  /** The hero that wears it there; empty for a hero or a free piece. */
  wornBy: string;
  /** Where the game uses the hero, or the hero that wears the piece; empty when it is idle. */
  uses: ValorAltUse[];
}

/** Places of the game where a hero can be in use. */
export type ValorAltUse = 'team' | 'pvp' | 'guild' | 'tower' | 'preset' | 'expedition';

export interface ValorAltScore {
  farm: number;
  boss: number;
}

export interface ValorAltAccount {
  profileId: string;
  gives: ValorAltGives;
  moves: ValorAltMove[];
  /** Same fights, with the best team it makes from what it keeps; null when nothing in use leaves or it was not measured. */
  loss: { stage: number; before: ValorAltScore; after: ValorAltScore } | null;
  /** The game trades only between accounts with VIP. */
  vip: boolean;
  /** What could be offered, and what the game does not let out: seal of value, lock of the person or no certificate. */
  offered: number;
  held: number;
  /** Left out by the order of the accounts: in use in one above, or kept for one above. */
  spared: number;
  reserved: number;
}

/** 'items' keeps the heroes of today, so it already pays now; 'full' also brings heroes, that may have to level up first. */
export const VALOR_ALT_PLANS = ['items', 'full'] as const;
export type ValorAltPlanKind = (typeof VALOR_ALT_PLANS)[number];

export interface ValorAltPlan {
  result: ValorAnalysisResult;
  accounts: ValorAltAccount[];
}

export interface ValorAltReport {
  plans: Record<ValorAltPlanKind, ValorAltPlan>;
  mainVip: boolean;
  /** Team, pieces and skills of the main account when it was read. */
  mainTeam: string;
  /** Changes the main account can make with what it already has; they are not a gain of the trades. */
  ownChanges: number;
}

/** Numbers of the objects of another account start here, one block for each account. */
export const BLOCK = 100_000_000;
/** The game takes up to 4 objects of each side in one trade. */
export const TRADE_MAX = 4;
/** Epic: the same floor as every other analysis. */
export const MIN_RARITY = 3;

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** What the game accepts in a trade between friends: certified by the server, without the seal of value, not locked. */
export const tradable = (thing: Dict): boolean => !thing.vs && !thing.lk && Boolean(dict(thing.c).o);
export const hasVip = (save: Dict, now: number): boolean => num(save.vipEnd) > now;

export const altKey = (kind: ValorAltMove['kind'], id: unknown): string => `${kind}:${num(id)}`;

/** Where each hero is in use, by the rule the game has for selling one. Saved teams count too: they are ready to go back. */
export function heroUses(save: Dict): Map<number, ValorAltUse[]> {
  const uses = new Map<number, ValorAltUse[]>();
  const add = (ids: unknown, use: ValorAltUse): void => {
    for (const id of Array.isArray(ids) ? ids.map(num) : []) if (id && !uses.get(id)?.includes(use)) uses.set(id, [...(uses.get(id) ?? []), use]);
  };
  const pvp = dict(save.pvp);
  add(save.party, 'team');
  add(pvp.atk, 'pvp');
  add(pvp.def, 'pvp');
  add(save.gbt, 'guild');
  add(save.twt, 'tower');
  for (const preset of list(save.presets)) add(preset.ids, 'preset');
  add(list(save.heroes).filter((hero) => hero.ex).map((hero) => hero.id), 'expedition');
  return uses;
}

/** Pieces in use: on a hero in use, or in the set kept for the Tower or for PvP. */
export function itemUses(save: Dict, heroes: Map<number, ValorAltUse[]>): Map<number, ValorAltUse[]> {
  const uses = new Map<number, ValorAltUse[]>();
  for (const hero of list(save.heroes)) {
    const where = heroes.get(num(hero.id));
    if (where) for (const id of Object.values(dict(hero.eq))) uses.set(num(id), where);
  }
  for (const [key, use] of [['twEq', 'tower'], ['paEq', 'pvp'], ['pdEq', 'pvp']] as const)
    for (const set of Object.values(dict(save[key]))) for (const id of Object.values(dict(set))) uses.set(num(id), [...new Set([...(uses.get(num(id)) ?? []), use])]);
  return uses;
}

/** What one account can give, and why each other thing stays. The only place that decides it. */
function giving({ save: text, gives, reserved }: Pick<ValorAltSource, 'save' | 'gives' | 'reserved'>): { save: Dict; heroes: Dict[]; items: Dict[]; held: number; spared: number; reserved: number; uses: { hero: Map<number, ValorAltUse[]>; item: Map<number, ValorAltUse[]> } } {
  const save = dict(JSON.parse(text));
  const hero = heroUses(save);
  const uses = { hero, item: itemUses(save, hero) };
  const count = { held: 0, spared: 0, reserved: 0 };
  const pick = (kind: ValorAltMove['kind'], things: unknown): Dict[] =>
    list(things).filter((thing) => {
      if (num(thing.r) < MIN_RARITY) return false;
      const why = !tradable(thing) ? 'held' : gives === 'idle' && uses[kind].has(num(thing.id)) ? 'spared' : reserved?.has(altKey(kind, thing.id)) ? 'reserved' : null;
      if (why) count[why] += 1;
      return why === null;
    });
  return { save, heroes: pick('hero', save.heroes), items: pick('item', save.items), ...count, uses };
}

/** How many things an account could give, all of them and only the idle ones. */
export function altStock(text: string): Record<ValorAltGives, number> {
  const count = (gives: ValorAltGives): number => {
    const { heroes, items } = giving({ save: text, gives });
    return heroes.length + items.length;
  };
  return { all: count('all'), idle: count('idle') };
}

/** Team, pieces and skills in one text, to tell whether they changed. */
export function altTeam(text: string): string {
  const save = dict(JSON.parse(text));
  const party = Array.isArray(save.party) ? save.party.map(num) : [];
  const heroes = new Map(list(save.heroes).map((hero) => [num(hero.id), hero]));
  return JSON.stringify(party.map((id) => [id, heroes.get(id)?.ab, Object.entries(dict(heroes.get(id)?.eq)).sort()]));
}

/** Whether this account is no longer the one of the report: another team in the main one, or something to give that left or is now in use above. */
export function altChanged(report: ValorAltReport, main: string, profileId: string, text: string): boolean {
  if (profileId === main) return altTeam(text) !== report.mainTeam;
  const accounts = Object.values(report.plans).flatMap((plan) => plan.accounts.filter((account) => account.profileId === profileId));
  if (accounts.length === 0) return false;
  const { heroes, items } = giving({ save: text, gives: accounts[0].gives });
  const there = new Set([...heroes.map(({ id }) => altKey('hero', id)), ...items.map(({ id }) => altKey('item', id))]);
  return accounts.some(({ moves }) => moves.some(({ kind, id }) => !there.has(altKey(kind, id))));
}

/** The main account's save with everything the others could give, each thing marked with where it is. */
export function poolAltSave(mainSave: string, sources: readonly ValorAltSource[]): string {
  const save = dict(JSON.parse(mainSave));
  const items = list(save.items);
  const heroes = list(save.heroes);
  sources.forEach((source, at) => {
    const { label } = source;
    const from = giving(source);
    const mark = (thing: Dict): Dict => ({ ...thing, id: (at + 1) * BLOCK + num(thing.id), mk: `${label} #${num(thing.id)}`, nw: false });
    items.push(...from.items.map((item) => ({ ...mark(item), eq: 0 })));
    // A hero is traded without its pieces and its pet.
    heroes.push(...from.heroes.map((hero) => ({ ...mark(hero), eq: {}, pt: '' })));
  });
  return JSON.stringify({ ...save, items, heroes });
}

/** What the chosen team takes from each account. */
export function altMoves(team: ValorSetup, sources: readonly ValorAltSource[]): ValorAltMove[][] {
  const used = new Set(team.party.flatMap((id) => [id, ...Object.values(team.heroes[String(id)]?.eq ?? {})]));
  return sources.map((source, at) => {
    const { save, uses } = giving(source);
    const base = (at + 1) * BLOCK;
    const heroes = list(save.heroes);
    const names = new Map(heroes.map((hero) => [num(hero.id), valorHeroName(hero.a)]));
    const row = (kind: ValorAltMove['kind'], thing: Dict, name: string, wornBy: string): ValorAltMove => ({ kind, id: num(thing.id), name, r: num(thing.r), level: num(thing.lv), refine: num(thing.rf), wornBy, uses: uses[kind].get(num(thing.id)) ?? [] });
    return [
      ...heroes.filter((hero) => used.has(base + num(hero.id))).map((hero) => row('hero', hero, valorHeroName(hero.a), '')),
      ...list(save.items).filter((item) => used.has(base + num(item.id))).map((item) => row('item', item, valorItemName(item.nm), names.get(num(item.eq)) ?? '')),
    ];
  });
}

/** Whether the team of that account feels it: a hero of the team, or a piece one of them wears. */
export function altHurts(save: string, moves: readonly ValorAltMove[]): boolean {
  const raw = dict(JSON.parse(save));
  const party = new Set(Array.isArray(raw.party) ? raw.party.map(num) : []);
  const worn = new Set(list(raw.heroes).filter((hero) => party.has(num(hero.id))).flatMap((hero) => Object.values(dict(hero.eq)).map(num)));
  return moves.some(({ kind, id }) => (kind === 'hero' ? party.has(id) : worn.has(id)));
}

/**
 * The account after giving those things away. The best hero left, of another kind than the ones of the
 * team, takes the empty place with the pieces that stay; the simulator then looks for something better.
 */
export function saveWithoutMoves(text: string, moves: readonly ValorAltMove[]): string {
  const save = dict(JSON.parse(text));
  const gone = (kind: ValorAltMove['kind']): Set<number> => new Set(moves.filter((move) => move.kind === kind).map(({ id }) => id));
  const [goneHeroes, goneItems] = [gone('hero'), gone('item')];
  const stays = (eq: unknown): Dict => Object.fromEntries(Object.entries(dict(eq)).filter(([, id]) => !goneItems.has(num(id))));
  const all = list(save.heroes);
  const heroes = all.filter((hero) => !goneHeroes.has(num(hero.id))).map((hero) => ({ ...hero, eq: stays(hero.eq) }) as Dict);
  const items = list(save.items).filter((item) => !goneItems.has(num(item.id)));
  const party = (Array.isArray(save.party) ? save.party : []).map(num);
  const kinds = new Set(heroes.filter((hero) => party.includes(num(hero.id))).map((hero) => hero.a));
  const next = party.map((id) => {
    if (!id || !goneHeroes.has(id)) return id;
    const heir = heroes.filter((hero) => !kinds.has(hero.a)).sort((a, b) => num(b.r) - num(a.r) || num(b.lv) - num(a.lv))[0];
    if (!heir) return 0;
    kinds.add(heir.a);
    // The pet stays in the account too: without it the loss would look bigger than it is.
    const left = all.find((hero) => num(hero.id) === id);
    heir.eq = { ...dict(heir.eq), ...stays(left?.eq) };
    if (left?.pt) heir.pt = left.pt;
    return num(heir.id);
  });
  // An empty place takes the best idle piece of the account: the person would never leave it empty.
  const team = heroes.filter((hero) => next.includes(num(hero.id)));
  const worn = new Set(team.flatMap((hero) => Object.values(dict(hero.eq)).map(num)));
  for (const slot of new Set(items.map((item) => String(item.s))))
    for (const hero of team) {
      if (num(dict(hero.eq)[slot])) continue;
      const best = items.filter((item) => item.s === slot && !worn.has(num(item.id))).sort((a, b) => num(b.r) - num(a.r) || num(b.rf) - num(a.rf))[0];
      if (!best) break;
      worn.add(num(best.id));
      for (const other of heroes) if (num(dict(other.eq)[slot]) === num(best.id)) other.eq = { ...dict(other.eq), [slot]: 0 };
      hero.eq = { ...dict(hero.eq), [slot]: num(best.id) };
    }
  const owner = new Map(heroes.flatMap((hero) => Object.values(dict(hero.eq)).map((id) => [num(id), num(hero.id)] as const)));
  return JSON.stringify({ ...save, heroes, party: next, items: items.map((item) => ({ ...item, eq: owner.get(num(item.id)) ?? 0 })) });
}

/** What the report says of an account before any fight. */
export function altAccount(source: ValorAltSource, moves: ValorAltMove[], now: number): ValorAltAccount {
  const { save, heroes, items, held, spared, reserved } = giving(source);
  return { profileId: source.profileId, gives: source.gives, moves, loss: null, vip: hasVip(save, now), offered: heroes.length + items.length, held, spared, reserved };
}

export const altMainVip = (save: string, now: number): boolean => hasVip(dict(JSON.parse(save)), now);

/** After this an analysis no longer holds anything back: the person did not go for it. */
export const RESERVE_MS = 3 * 24 * 3_600_000;

/** What an account waits for from another: nobody below it may take it first. */
export function altReserved(report: ValorAltReport | null, donor: string, now: number): string[] {
  if (!report || now - report.plans.full.result.finishedAt > RESERVE_MS) return [];
  return Object.values(report.plans).flatMap((plan) => plan.accounts.filter(({ profileId }) => profileId === donor).flatMap(({ moves }) => moves.map(({ kind, id }) => altKey(kind, id))));
}

/** Kept on disk between two openings of the hub; anything that is not a whole report is dropped. */
export function parseKeptAlts(raw: unknown): Map<string, ValorAltReport> {
  const whole = (value: unknown): boolean => {
    const plan = dict(value);
    return Array.isArray(dict(plan.result).steps) && typeof dict(plan.result).finishedAt === 'number' && Array.isArray(plan.accounts) && list(plan.accounts).every((account) => Array.isArray(account.moves) && (account.gives === 'all' || account.gives === 'idle'));
  };
  return new Map(Object.entries(dict(raw)).filter(([, value]) => typeof dict(value).mainTeam === 'string' && VALOR_ALT_PLANS.every((kind) => whole(dict(dict(value).plans)[kind])))) as Map<string, ValorAltReport>;
}
