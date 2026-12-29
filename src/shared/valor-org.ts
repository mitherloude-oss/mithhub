import { altKey, BLOCK, hasVip, heroUses, itemUses, MIN_RARITY, RESERVE_MS, saveWithoutMoves, tradable, TRADE_MAX, type ValorAltMove, type ValorAltScore } from './valor-alt';
import { heroTotalXp, levelWith } from './valoridle-actions';
import { valorAbilityNames, valorHeroName, valorHeroRole, valorItemName, valorSlotName } from './valoridle-export';
import { VALOR_RULES } from './valoridle-rules-data';
import type { ValorSetup } from './valoridle-swaps';

/** One account to organize, in the order of the profiles: the first is the main one. */
export interface ValorOrgSource {
  profileId: string;
  label: string;
  save: string;
}

/** Something that changes account, straight from where it is to where it ends. */
export interface ValorOrgMove extends ValorAltMove {
  from: string;
  to: string;
  /** Nobody uses it: it only goes to the main account to be combined there. */
  spare: boolean;
  /** The game's own mark of the object, that goes with it to the other account. Older answers have none. */
  mark?: string;
}

/**
 * A team told by marks: `o:` the game's mark, that survives a trade, or `i:` the number in the account,
 * for what has no mark and so never leaves it.
 */
export interface ValorOrgSetup {
  party: string[];
  heroes: Record<string, { ab: number[]; eq: Record<string, string>; pt: string }>;
}

export interface ValorOrgPiece {
  slot: string;
  name: string;
  r: number;
  id: number;
  /** The account it comes from; empty when it is already there. */
  from: string;
  /** Changes hero inside the account, or comes from its bag. */
  fresh: boolean;
}

export interface ValorOrgHero {
  name: string;
  r: number;
  level: number;
  id: number;
  from: string;
  fresh: boolean;
  abilities: string[];
  pieces: ValorOrgPiece[];
}

/** A hero nobody uses that hands its EXP to one that arrives low. The game deletes who gives, in the account of who receives. */
export interface ValorOrgFeed {
  to: number;
  toName: string;
  level: number;
  from: string;
  id: number;
  name: string;
  r: number;
  donorLevel: number;
  /** Where its account uses it today. Older answers have none. */
  uses?: ValorAltMove['uses'];
  /** Level it reaches with each transfer of the game, and how many of it that account has. */
  options: Array<{ percent: number; level: number; owned: number }>;
}

export interface ValorOrgAccount {
  profileId: string;
  vip: boolean;
  team: ValorOrgHero[];
  /** The team of today and the last one in the same fights, with the levels of today, and `leveled` with every hero at the same one; null when they could not be measured. */
  score: { stage: number; before: ValorAltScore; after: ValorAltScore; leveled: { before: ValorAltScore; after: ValorAltScore } } | null;
  /** Strongest level of the team of today: a hero that arrives far below it has to level up. */
  level: number;
  /** After every trade, and how many fit. 0 when the save does not tell. */
  bag: { items: number; itemsMax: number; heroes: number; heroesMax: number };
  /** What the game does not let out: it only competed for a place in its own account. */
  held: number;
  feeds: ValorOrgFeed[];
  /** Trades it does without, and how many pieces of the others were left out for it. Older answers have none. */
  thrift?: ValorThrift | null;
  /** The final team, to put on after the trades. Older answers have none. */
  setup?: ValorOrgSetup;
}

/** Pieces of other accounts that added too little for the diamonds of a trade. */
export interface ValorThrift {
  trades: number;
  pieces: number;
}

export interface ValorOrgReport {
  /** Heroes could change account too; without them every team keeps its own, and nothing depends on leveling up. */
  heroes: boolean;
  finishedAt: number;
  seconds: number;
  accounts: ValorOrgAccount[];
  moves: ValorOrgMove[];
}

/** Below this many levels of difference the EXP of another hero is not worth a transfer. */
const LOW_LEVEL = 10;
/** Levels that a giver from another account has to add to be worth its place in a trade. */
const NEAR_LEVELS = 3;
/** The game does not let a Divine hero be the one that is spent. */
const DIVINE = 7;
/** A rarer one is worth more whole than spent, though the game would take it. */
const GIVE_RARITY = 5;
/** Every transfer of the game. Gold buys the ones up to 30%; the others come from prizes, packs and diamonds. */
const TRANSFERS = ['xp10', 'xp20', 'xp30', 'xp50', 'xp80'] as const;

/** The last answer of each way to split: only the pieces, or heroes too. */
export interface ValorOrgReports {
  items: ValorOrgReport | null;
  heroes: ValorOrgReport | null;
}

/** Legendary: from here up, what nobody uses goes to the main account. */
const SPARE_RARITY = 4;

/** For the search (`--trocas`): the block of numbers of each account, and the free places by account, both from the pool. */
export const tradePrice = (free: ReadonlyMap<number, number> = new Map()): string => JSON.stringify({ bloco: BLOCK, vagas: Object.fromEntries([...free].map(([at, count]) => [at + 1, count])) });

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);
type Kind = ValorAltMove['kind'];
const markOf = (raw: Dict): string => (typeof dict(raw.c).o === 'string' ? (dict(raw.c).o as string) : '');

interface Thing {
  kind: Kind;
  /** Position of the account it is in today. */
  at: number;
  id: number;
  raw: Dict;
  /** The game lets it out and it is worth testing in another account. */
  moves: boolean;
  uses: ValorAltMove['uses'];
  wornBy: string;
  /** In use only outside the map team (PvP, Tower, expedition): no search here looks at it, so it is no leftover. */
  apart: boolean;
}

/**
 * Who ends with each thing. Accounts are settled in order: the first chooses among everything, the next
 * among what is left, with what the ones before stopped using. A thing has one owner, so nothing can be
 * promised twice.
 */
export class ValorShare {
  private readonly things: Thing[];
  private readonly saves: Dict[];
  /** Position of the account each settled thing ends in. */
  private readonly owner = new Map<Thing, number>();
  private readonly teams: ValorSetup[] = [];
  /** Who hands its EXP, and the hero that takes it. */
  private feeding: Map<Thing, { at: number; hero: Thing }> | null = null;

  constructor(private readonly sources: readonly ValorOrgSource[], private readonly heroes = true) {
    this.saves = sources.map(({ save }) => dict(JSON.parse(save)));
    this.things = this.saves.flatMap((save, at) => {
      const heroes = heroUses(save);
      const items = itemUses(save, heroes);
      const names = new Map(list(save.heroes).map((hero) => [num(hero.id), valorHeroName(hero.a)]));
      const row = (kind: Kind, raw: Dict): Thing => {
        const id = num(raw.id);
        const uses = (kind === 'hero' ? heroes : items).get(id) ?? [];
        return { kind, at, id, raw, uses, moves: tradable(raw) && num(raw.r) >= MIN_RARITY, wornBy: kind === 'item' ? (names.get(num(raw.eq)) ?? '') : '', apart: uses.length > 0 && !uses.includes('team') };
      };
      return [...list(save.heroes).map((hero) => row('hero', hero)), ...list(save.items).map((item) => row('item', item))];
    });
  }

  /** Things of this account that another one, settled before, already took. */
  lost(at: number): ValorAltMove[] {
    return this.things.filter((thing) => thing.at === at && (this.owner.get(thing) ?? at) !== at).map((thing) => this.row(thing));
  }

  /** What this account chooses from: its own things that are still there and all that the others may give now. */
  pool(at: number): string {
    const save = dict(JSON.parse(saveWithoutMoves(this.sources[at].save, this.lost(at))));
    // One already settled gives only what it stopped using, and never what it keeps for PvP or the Tower.
    const free = this.things.filter((thing) => thing.at !== at && thing.moves && (this.heroes || thing.kind === 'item') && !this.owner.has(thing) && (thing.at > at || !thing.apart));
    return this.withThings(save, free);
  }

  /**
   * What the search has to know of the price: how the things of the others are told apart, and how many of each
   * one still come for free, in the room of the trades that already take something of this account away.
   */
  price(at: number): string {
    const taken = (by: number): number => this.things.filter((thing) => thing.at === at && this.owner.get(thing) === by).length;
    return tradePrice(new Map(this.sources.flatMap((_, by): Array<[number, number]> => (by === at ? [] : [[by, TRADE_MAX * Math.ceil(taken(by) / TRADE_MAX)]]))));
  }

  /** The save of today with what the final team brings in: both teams can fight from it. */
  today(at: number): string {
    return this.withThings(dict(JSON.parse(this.sources[at].save)), this.things.filter((thing) => thing.at !== at && this.owner.get(thing) === at));
  }

  /** This team is the last word for the account: what is in it has an owner now. */
  settle(at: number, team: ValorSetup): void {
    const ids = { hero: new Set(team.party.filter(Boolean)), item: new Set(team.party.flatMap((id) => Object.values(team.heroes[String(id)]?.eq ?? {}))) };
    for (const thing of this.things) if (ids[thing.kind].has(this.number(thing, at)) && !this.owner.has(thing)) this.owner.set(thing, at);
    this.teams[at] = team;
  }

  /**
   * The strongest hero left over for the DPS, and then for each one that ends far below its team: EXP on the one that
   * carries is worth more than spread. The first accounts choose first. The game takes a giver of any rarity,
   * and one that comes from another account has to be something it lets out.
   */
  private feeds(now: number): Map<Thing, { at: number; hero: Thing }> {
    if (this.feeding) return this.feeding;
    const feeding = new Map<Thing, { at: number; hero: Thing }>();
    const level = (thing: Thing): number => num(thing.raw.lv);
    const reach = (donor: Thing, hero: Thing): number => levelWith(hero.raw, Math.floor(heroTotalXp(donor.raw) * VALOR_RULES.transfer.xp50));
    const free = this.things.filter((thing) => thing.kind === 'hero' && !this.owner.has(thing) && !thing.apart && !thing.raw.lk && num(thing.raw.r) < DIVINE);
    for (const at of this.sources.keys()) {
      const team = this.things.filter((thing) => thing.kind === 'hero' && this.owner.get(thing) === at);
      const goal = this.level(at);
      const carry = team.filter((one) => valorHeroRole(one.raw.a) === 'DPS').sort((a, b) => level(b) - level(a))[0];
      for (const hero of team.filter((one) => one === carry || goal - level(one) >= LOW_LEVEL).sort((a, b) => Number(b === carry) - Number(a === carry) || level(a) - level(b))) {
        const donor = free
          .filter((one) => !feeding.has(one) && num(one.raw.r) <= Math.max(GIVE_RARITY, num(hero.raw.r)) && (one.at === at ? !(one.raw.vs && num(one.raw.vl) > now) : tradable(one.raw)))
          // One that is already there saves a trade: it only loses to one that takes the hero clearly further.
          .sort((a, b) => reach(b, hero) + NEAR_LEVELS * Number(b.at === at) - reach(a, hero) - NEAR_LEVELS * Number(a.at === at) || heroTotalXp(b.raw) - heroTotalXp(a.raw))[0];
        if (donor && reach(donor, hero) - level(hero) >= LOW_LEVEL) feeding.set(donor, { at, hero });
      }
    }
    return (this.feeding = feeding);
  }

  private level(at: number): number {
    const party = new Set((Array.isArray(this.saves[at].party) ? (this.saves[at].party as unknown[]) : []).map(num));
    return Math.max(0, ...list(this.saves[at].heroes).filter((hero) => party.has(num(hero.id))).map((hero) => num(hero.lv)));
  }

  /** Every trade: first what makes a team, then what nobody uses, on its way to the main account. */
  moves(now: number): ValorOrgMove[] {
    const feeds = this.feeds(now);
    const go = (thing: Thing, to: number, spare: boolean): ValorOrgMove => ({ ...this.row(thing), mark: markOf(thing.raw), from: this.sources[thing.at].profileId, to: this.sources[to].profileId, spare });
    const used = this.things.flatMap((thing) => (this.owner.has(thing) && this.owner.get(thing) !== thing.at ? [go(thing, this.owner.get(thing)!, false)] : []));
    const food = [...feeds].flatMap(([thing, { at }]) => (thing.at === at ? [] : [go(thing, at, false)]));
    const spare = this.things.filter((thing) => thing.at > 0 && !this.owner.has(thing) && !feeds.has(thing) && !thing.apart && thing.moves && num(thing.raw.r) >= SPARE_RARITY);
    return [...used, ...food, ...spare.map((thing) => go(thing, 0, true))];
  }

  account(at: number, moves: readonly ValorOrgMove[], score: ValorOrgAccount['score'], now: number): ValorOrgAccount {
    const save = this.saves[at];
    const { profileId } = this.sources[at];
    const mine = this.things.filter((thing) => thing.at === at);
    const count = (kind: Kind): number => mine.filter((thing) => thing.kind === kind).length + moves.filter((move) => move.kind === kind && move.to === profileId).length - moves.filter((move) => move.kind === kind && move.from === profileId).length;
    const party = new Set((Array.isArray(save.party) ? save.party : []).map(num));
    return {
      profileId,
      vip: hasVip(save, now),
      team: this.team(at, party),
      score,
      level: this.level(at),
      bag: { items: count('item'), itemsMax: num(save.invCap), heroes: count('hero'), heroesMax: num(save.heroCap) },
      held: mine.filter(({ raw }) => !tradable(raw) && num(raw.r) >= MIN_RARITY).length,
      feeds: this.feedsOf(at, now),
      setup: this.setup(at),
    };
  }

  private feedsOf(at: number, now: number): ValorOrgFeed[] {
    // Each one takes the best transfer of the bag, so the next is not told of one already spent.
    const bag = new Map(TRANSFERS.map((kind) => [kind, num(dict(this.saves[at].cons)[kind])]));
    return [...this.feeds(now)].filter(([, feed]) => feed.at === at).map(([donor, { hero }]) => {
      const options = TRANSFERS.map((kind) => ({ percent: Math.round(VALOR_RULES.transfer[kind] * 100), level: levelWith(hero.raw, Math.floor(heroTotalXp(donor.raw) * VALOR_RULES.transfer[kind])), owned: bag.get(kind)! }));
      const best = [...TRANSFERS].reverse().find((kind) => bag.get(kind)! > 0);
      if (best) bag.set(best, bag.get(best)! - 1);
      return { to: hero.id, toName: valorHeroName(hero.raw.a), level: num(hero.raw.lv), from: donor.at === at ? '' : this.sources[donor.at].profileId, id: donor.id, name: valorHeroName(donor.raw.a), r: num(donor.raw.r), donorLevel: num(donor.raw.lv), uses: donor.uses, options };
    });
  }

  private team(at: number, party: ReadonlySet<number>): ValorOrgHero[] {
    const team = this.teams[at];
    const find = (kind: Kind, id: number): Thing | undefined => this.things.find((thing) => thing.kind === kind && this.number(thing, at) === id);
    const from = (thing: Thing): string => (thing.at === at ? '' : this.sources[thing.at].profileId);
    return team.party.flatMap((id) => {
      const hero = find('hero', id);
      if (!hero) return [];
      const setup = team.heroes[String(id)] ?? {};
      const pieces = Object.entries(setup.eq ?? {}).flatMap(([slot, itemId]) => {
        const item = itemId ? find('item', itemId) : undefined;
        return item ? [{ slot: valorSlotName(slot), name: valorItemName(item.raw.nm), r: num(item.raw.r), id: item.id, from: from(item), fresh: item.at !== at || num(dict(hero.raw.eq)[slot]) !== item.id }] : [];
      });
      return [{ name: valorHeroName(hero.raw.a), r: num(hero.raw.r), level: num(hero.raw.lv), id: hero.id, from: from(hero), fresh: hero.at !== at || !party.has(hero.id), abilities: valorAbilityNames(hero.raw.a, setup.ab ?? []), pieces }];
    });
  }

  private setup(at: number): ValorOrgSetup {
    const { party, heroes } = this.teams[at];
    const ref = (kind: Kind, number: number): string => {
      const thing = number ? this.things.find((one) => one.kind === kind && this.number(one, at) === number) : undefined;
      return !thing ? '' : markOf(thing.raw) ? `o:${markOf(thing.raw)}` : `i:${thing.id}`;
    };
    return {
      party: party.map((id) => ref('hero', id)),
      heroes: Object.fromEntries(
        party.filter(Boolean).map((id) => {
          const { ab = [], eq = {}, pt = '' } = heroes[String(id)] ?? {};
          return [ref('hero', id), { ab, eq: Object.fromEntries(Object.entries(eq).flatMap(([slot, item]) => (ref('item', item) ? [[slot, ref('item', item)]] : []))), pt }];
        }),
      ),
    };
  }

  private row({ kind, id, raw, uses, wornBy }: Thing): ValorAltMove {
    return { kind, id, name: kind === 'hero' ? valorHeroName(raw.a) : valorItemName(raw.nm), r: num(raw.r), level: num(raw.lv), refine: num(raw.rf), wornBy, uses };
  }

  /** Its number in the save this account fights with. */
  private number(thing: Thing, at: number): number {
    return thing.at === at ? thing.id : (thing.at + 1) * BLOCK + thing.id;
  }

  private withThings(save: Dict, things: readonly Thing[]): string {
    const of = (kind: Kind, extra: Dict): Dict[] =>
      things.filter((thing) => thing.kind === kind).map((thing) => ({ ...thing.raw, ...extra, id: (thing.at + 1) * BLOCK + thing.id, mk: `${this.sources[thing.at].label} #${thing.id}`, nw: false }));
    // A hero is traded without its pieces and its pet.
    return JSON.stringify({ ...save, heroes: [...list(save.heroes), ...of('hero', { eq: {}, pt: '' })], items: [...list(save.items), ...of('item', { eq: 0 })] });
  }
}

export const orgKey = ({ from, kind, id }: Pick<ValorOrgMove, 'from' | 'kind' | 'id'>): string => `${from} ${altKey(kind, id)}`;

/** Trades already made: what had to leave this account is no longer in it. */
export function orgGone(report: Pick<ValorOrgReport, 'moves'>, profileId: string, text: string): string[] {
  const mine = report.moves.filter(({ from }) => from === profileId);
  if (mine.length === 0) return [];
  const save = dict(JSON.parse(text));
  // By the mark: what comes back from a cancelled trade has another number.
  const there = new Set((['hero', 'item'] as const).flatMap((kind) => list(kind === 'hero' ? save.heroes : save.items).flatMap((thing) => [altKey(kind, thing.id), `${kind} ${markOf(thing)}`])));
  return mine.filter(({ kind, id, mark }) => !there.has(mark ? `${kind} ${mark}` : altKey(kind, id))).map(orgKey);
}

/** Things of the report that are in this account only on their way to another: the round stopped before the trade that takes them on. */
export function orgPassing(report: Pick<ValorOrgReport, 'moves'>, profileId: string, text: string): string[] {
  const moves = report.moves.filter(({ from, to, mark }) => mark && from !== profileId && to !== profileId);
  if (moves.length === 0) return [];
  const save = dict(JSON.parse(text));
  const here = { hero: new Set(list(save.heroes).map(markOf)), item: new Set(list(save.items).map(markOf)) };
  return moves.filter(({ kind, mark }) => here[kind].has(mark!)).map(orgKey);
}

/** What the answer still counts on in this account, by its number there: combining and extracting leave it alone while the answer is new. */
export function orgHolds(report: ValorOrgReport, profileId: string, text: string, now: number): { item: number[]; hero: number[] } {
  if (now - report.finishedAt > RESERVE_MS) return { item: [], hero: [] };
  const save = dict(JSON.parse(text));
  const passing = new Set(orgPassing(report, profileId, text));
  const wanted = { item: new Set<string>(), hero: new Set<string>() };
  for (const { kind, mark, from, id } of report.moves) if (passing.has(orgKey({ from, kind, id }))) wanted[kind].add(`o:${mark}`);
  for (const account of report.accounts) {
    // Without a mark the number only means something in its own account.
    const mine = (ref: string): boolean => ref.startsWith('o:') || (account.profileId === profileId && ref !== '');
    for (const ref of account.setup?.party ?? []) if (mine(ref)) wanted.hero.add(ref);
    for (const { eq } of Object.values(account.setup?.heroes ?? {})) for (const ref of Object.values(eq)) if (mine(ref)) wanted.item.add(ref);
  }
  const of = (kind: Kind, things: unknown): number[] => list(things).filter((thing) => wanted[kind].has(markOf(thing) ? `o:${markOf(thing)}` : `i:${num(thing.id)}`)).map((thing) => num(thing.id));
  return { item: of('item', save.items), hero: of('hero', save.heroes) };
}

function wholeOrg(report: unknown): ValorOrgReport | null {
  const { finishedAt, accounts, moves, heroes } = dict(report);
  const whole = typeof finishedAt === 'number' && typeof heroes === 'boolean' && Array.isArray(moves) && list(moves).every(({ from, to, uses }) => typeof from === 'string' && typeof to === 'string' && Array.isArray(uses)) && Array.isArray(accounts) && accounts.length > 0 && list(accounts).every(({ team, bag, score, feeds }) => Array.isArray(feeds) && (score === null || typeof dict(dict(score).leveled).before === 'object') && Array.isArray(team) && list(team).every(({ pieces, abilities }) => Array.isArray(pieces) && Array.isArray(abilities)) && typeof dict(bag).items === 'number');
  return whole ? (report as ValorOrgReport) : null;
}

/** Kept on disk between two openings of the hub; anything that is not a whole report is dropped. */
export function parseKeptOrg(raw: unknown): { profileId: string; reports: ValorOrgReports } | null {
  const { profileId, reports } = dict(raw);
  const kept = { items: wholeOrg(dict(reports).items), heroes: wholeOrg(dict(reports).heroes) };
  return typeof profileId === 'string' && (kept.items || kept.heroes) ? { profileId, reports: kept } : null;
}
