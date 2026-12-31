import type { ValorOrgReports } from './valor-org';
import type { ValorTradeChoice, ValorTradeRun, ValorTradePlanKind } from './valor-trade';
import { altStock, type ValorAltGives, type ValorAltReport } from './valor-alt';
import { valorBase, type ValorBaseSlot } from './valor-base';
import type { ValorCarryReport } from './valor-carry';
import type { ValorWorth } from './valor-worth';
import { bestChestStage, chestPowerLimit, chestStillDrops, isValorBoss } from './valor-stages';
import { valorStageName, valorHeroName, valorItemName, valorPetText, valorSlotName } from './valoridle-export';
import { emptySlots } from './valoridle-swaps';
import { fixableHeroes, type ValorFixable } from './valor-fixed';
import type { ValorCycleOffers, ValorCycleReport } from './valor-cycle';

/** Read-only overview of a ValorIdle save: counters only, never the account id. */
export interface ValorIdleSummary {
  /** When the game last saved; stops moving when the game is stuck or logged out. */
  savedAt: number | null;
  /** Things of Epic or better the game lets out in a trade: all of them, and only the idle ones. */
  tradable: Record<ValorAltGives, number>;
  frontier: number;
  /** The game's "Avançar sozinho": each win moves the team to the next stage. */
  advancing: boolean;
  stage: number;
  partyLevel: number;
  /** How many levels the strongest of the team is above the middle of the others: a big one is a hero carrying. */
  lead: number;
  /** Places of the team without a piece: whose, and which. */
  bare: Array<{ hero: string; slot: string }>;
  /** The formation of the top of the server, with who of this account takes each place. */
  base: ValorBaseSlot[];
  /** Who the person can fix, so that it never turns into EXP. */
  fixable: ValorFixable[];
  /** Total experience of the strongest hero: only goes up, so days can be compared. */
  totalXp: number;
  xpPerMinute: number;
  goldPerMinute: number;
  gold: number;
  fragments: number;
  items: number;
  itemCap: number;
  heroes: number;
  heroCap: number;
  newItems: number;
  newHeroes: number;
  chests: Record<ValorChest, number>;
  /** When the game lets each chest drop again, if the account keeps playing. */
  chestReadyAt: Record<ValorChest, number>;
  /** Chests won in dungeons, kept apart by the game. */
  dungeonChests: number;
  /** Fights left on the day the game noted; guild boss is null without a guild. */
  daily: { day: string; arena: number; guildBoss: number | null };
  /** Seconds with the game fighting, by the game's day. */
  played: Record<string, number>;
  /** Average time of a fight in the last stages played. */
  secondsPerStage: number | null;
  vipEnd: number | null;
  /** When each boost ends; null when it is off or was never used. */
  boosts: { xp: number | null; gold: number | null };
  /** Dungeon runs already done, and the game's day they belong to. */
  dungeons: { day: string; done: number };
  king: { kind: 'rei' | 'rainha'; level: number } | null;
  pets: number;
  /** Experience of the season pass. */
  passXp: number;
  /** Yield the game itself measured in each stage, best experience first. */
  stages: ValorStageYield[];
  /** Power of the team in its last fight; null before the first one. */
  power: number | null;
  /** Among the measured stages, the boss that still gives a chest and the most experience. */
  chestStage: ValorStageYield | null;
  /** The boss of the frontier, when the team keeps losing to it. */
  stuck: { stage: number; losses: number } | null;
  /** Number on the Market tab of the game: sales to receive and bids that others passed. */
  toCollect?: number;
}

export interface ValorStageYield {
  stage: number;
  name: string;
  xpPerMinute: number;
  goldPerMinute: number;
  minutes: number;
  /** Average time of one run of the stage. */
  seconds: number;
  /** Share of the fights won, 0 to 1. */
  wins: number;
  /** Highest team power that still gets the chest here; null when the stage has no boss. */
  chestPower: number | null;
}

/** Losses without a single win that make a boss a wall. */
const STUCK_LOSSES = 3;

/** Dungeon runs the game gives per day. */
export const VALOR_DUNGEONS_PER_DAY = 2;

/** The game's day turns at midnight in Brasília, wherever the player is. */
export function valorDay(now: number): string {
  return new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);
}

/** Runs done today: yesterday's count is worth nothing. */
export function valorDungeonsToday(dungeons: ValorIdleSummary['dungeons'], now: number): number {
  return dungeons.day === valorDay(now) ? Math.min(dungeons.done, VALOR_DUNGEONS_PER_DAY) : 0;
}

export const VALOR_CHESTS = ['branco', 'azul', 'dourado', 'vermelho'] as const;
export type ValorChest = (typeof VALOR_CHESTS)[number];

export interface ValorAnalysisScore {
  farm: number;
  boss: number;
  nextBoss: number;
}

export interface ValorAnalysisResult {
  finishedAt: number;
  seconds: number;
  bossStage: number;
  nextBossStage: number;
  before: ValorAnalysisScore;
  after: ValorAnalysisScore;
  /** Ready-to-follow steps in Portuguese, exactly as the analysis tool writes them. */
  steps: string[];
  /** Steps that are a listing of the Market, to buy by hand. */
  buys: ValorBuy[];
  rejected: string[];
  /** Both teams with the levels of today, when the new one has a hero still behind; else null. */
  duels: ValorDuel[];
  today: { before: ValorAnalysisScore; after: ValorAnalysisScore; behind: string[] } | null;
  /** Pieces the fights counted as already refined; nothing here refines them. */
  refine: ValorRefine[];
  /** Heroes that come in below the level of the one that leaves, which can give its EXP (the game consumes it). */
  transfers: ValorTransfer[];
  /** What fought for a place. */
  tested: { heroes: number; items: number };
  /** Left out before fighting: weak items, weak heroes and weaker copies of the same hero. */
  skipped: { items: number; heroes: number; copies: number };
  /** Why each hero rarer than the one it would replace stayed out, as the tool writes it. */
  stayedOut: string[];
  /** Share of the boss damage and of the heal and shield of each hero in the suggested team. */
  carries?: string[];
  /** Market buys that would help but cost more than the account has left (up to 3). */
  overBudget?: string[];
  /** False when the search ended before running out of changes: asking again may find more. */
  settled?: boolean;
  /** The fights used the levels of a week from now, and not the same level for everybody. */
  inAWeek?: boolean;
  /** Places of the team with nobody: the analysis only swaps, so it does not fill them. */
  emptyPlaces?: number;
  /** Balance in diamonds and gold, and what the suggested buys cost in each. */
  balance?: string;
  /** The best use of each rare piece that is still free and what it would lose or gain there, as the tool writes it. */
  spareItems: string[];
}

export interface ValorBuy {
  /** Place in `steps`. */
  step: number;
  id: string;
  kind: 'hero' | 'item';
  name: string;
  r: number;
  price: number;
  cur: 'dia' | 'gold';
  mode: 'compra' | 'leilao';
  /** Middle price of listings like it; null when there are too few. */
  usual?: number | null;
}

export interface ValorRefine {
  itemId: number;
  hero: string;
  label: string;
  from: number;
  to: number;
}

export interface ValorTransfer {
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

/** A hero that comes in against the one that leaves. */
export interface ValorDuel {
  enters: string;
  leaves: string;
  enterLevel: number;
  leaveLevel: number;
  /** How much better at the same level: XP and bosses together, 0.1 = 10%. */
  better: number;
  /** Level from which it already beats the other as it is today; null when it needs more than that level. */
  winsFrom: number | null;
}

/** What the analysis looks at: the whole account ('new'), only its heroes, items or pets, items and pets fighting together ('itemsPets'), the Market, the stages or who passes EXP to whom ('carry'; 'carryAll' with the accounts below sending heroes). */
export const VALOR_ANALYSES = ['new', 'heroes', 'items', 'pets', 'itemsPets', 'market', 'worth', 'stages', 'alt', 'org', 'orgItems', 'refine', 'carry', 'carryAll', 'cycle'] as const;
export type ValorAnalysisKind = (typeof VALOR_ANALYSES)[number];

export const VALOR_PET_GOALS = ['xp', 'boss'] as const;
export type ValorPetGoal = (typeof VALOR_PET_GOALS)[number];

/** One piece of the team of today, taken to +6. */
export interface ValorRefineReturn {
  itemId: number;
  hero: string;
  name: string;
  rarity: number;
  from: number;
  /** XP per minute plus the bosses, on the scale of the whole analysis: 0.05 is 5%. */
  gain: number;
  /** Error of `gain`: below twice this it may be luck. */
  margin: number;
}

/** Which pieces of the team give the most at +6 for what they likely cost, best first. */
export interface ValorRefineReport {
  farm: string;
  boss: string;
  pieces: ValorRefineReturn[];
  /** The best ones that fit in the fragments of the account (or the best one), fighting together. */
  together: { itemIds: number[]; gain: number; margin: number; xp: [number, number]; wins: [number, number]; damage: [number, number] } | null;
}

/** Fights of the team of today, with the pets it has and with the ones suggested. */
export interface ValorPetPlan {
  stage: string;
  before: { xp: number; wins: number; damage: number };
  after: { xp: number; wins: number; damage: number };
  /** One row for each hero of the team; `key` is the pet in the save, empty for none. */
  rows: Array<{ heroId: number; hero: string; from: string; to: string; key: string; changes: boolean }>;
}

export interface ValorStageResult {
  stage: number;
  name: string;
  xpPerMinute: number;
  wins: number;
  seconds: number;
  /** Highest team power that still gets the boss chest here; null when the stage has no boss. */
  chestPower: number | null;
  /** The same as a level of the strongest hero, with the whole team going up together. */
  chestLevel: number | null;
}

export interface ValorStagesResult {
  now: ValorStageResult;
  /** Best experience first. */
  best: ValorStageResult[];
  /** The one to stay in: a boss the team beats, with the chest still dropping. */
  chest: ValorStageResult | null;
  /** The boss the account still has to beat, when it is at one. */
  wall: ValorStageResult | null;
  power: number;
}

export interface ValorSwapState {
  status: 'idle' | 'queued' | 'running' | 'done' | 'partial' | 'undone';
  /** Changes the game has not confirmed yet. */
  left: number;
  total: number;
  canUndo: boolean;
  /** Why the last try stopped. */
  error: string | null;
}

/** When the last analysis of one kind was asked, began to fight and ended, in ms. */
export interface ValorTiming {
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

/** What each account has: its last result and its stages stay until the next analysis of the same account. */
export interface ValorAnalysisState {
  /** Only one fights at a time; the others wait. */
  status: 'idle' | 'queued' | 'running';
  startedAt: number | null;
  /** By kind of analysis, so each tool shows how long its own last run took. */
  timing: Partial<Record<ValorAnalysisKind, ValorTiming>>;
  /** Of the last analysis asked for. */
  kind: ValorAnalysisKind;
  error: string | null;
  result: ValorAnalysisResult | null;
  /** Which analysis made `result`. */
  resultKind: ValorAnalysisKind | null;
  /** What the Market search had and what was left to fight; null in the other analyses. */
  market: { readAt: number; read: number; tested: number; dia: number | null } | null;
  stages: ValorStagesResult | null;
  /** Guessed prices of what the account has. */
  worth: ValorWorth | null;
  /** Best pets for each goal; `applied` is the goal whose pets were last asked for. */
  pets: (Record<ValorPetGoal, ValorPetPlan> & { applied: ValorPetGoal | null }) | null;
  /** Which pieces pay the most at +6. */
  refine: ValorRefineReport | null;
  /** One DPS carrying the team: who gives it EXP, and the numbers at the real levels. Its team is in `result`. */
  carry: ValorCarryReport | null;
  /** Supports that give their EXP and are replaced: whether it pays, and until when. */
  cycle: ValorCycleReport | null;
  /** What the Market had for the places of the cycle, when the person looked. */
  cycleOffers: ValorCycleOffers | null;
  /** What the other accounts would give to this one, and what it costs them. */
  alt: ValorAltReport | null;
  /** Accounts that are no longer as that analysis saw them. */
  altChanged: string[];
  /** Every account organized in one go; only the main account has it. */
  org: ValorOrgReports;
  /** Things of those answers that already left their account, by `orgKey`. */
  orgGone: string[];
  /** Of those, the ones that stopped halfway, and the account each one is in. */
  orgAway: Record<string, string>;
  /** What the person can ask to be traded, already planned with the fewest diamonds. */
  orgTrades: Record<ValorTradePlanKind, ValorTradeChoice[]>;
  /** Simulated chance of the team of today against the boss of the frontier. */
  boss: { stage: number; wins: number } | null;
  swaps: ValorSwapState;
  /** The hub is changing the stage in the game; 'late' while the game is still to obey. */
  moving: 'now' | 'late' | null;
}

export interface ValorIdleSnapshot {
  profiles: Record<string, ValorIdleSummary>;
  /** By account; one without an entry was never analyzed. */
  analyses: Record<string, ValorAnalysisState>;
  /** The account whose Market the hub is reading for all, and how many listings it has so far. */
  readingMarket: { profileId: string; read: number } | null;
  /** The trades the hub is putting together, or how the last round ended. */
  trading: ValorTradeRun | null;
  /** Which accounts send EXP to each one, by the order of the profiles; one that gets from nobody has no entry. */
  senders: Record<string, string[]>;
}

export function emptyValorAnalysis(): ValorAnalysisState {
  return {
    status: 'idle',
    startedAt: null,
    timing: {},
    kind: 'new',
    error: null,
    result: null,
    resultKind: null,
    market: null,
    stages: null,
    carry: null,
    cycle: null,
    cycleOffers: null,
    worth: null,
    pets: null,
    refine: null,
    alt: null,
    altChanged: [],
    org: { items: null, heroes: null },
    orgGone: [],
    orgAway: {},
    orgTrades: { items: [], heroes: [], xp: [], cycle: [] },
    boss: null,
    swaps: { status: 'idle', left: 0, total: 0, canUndo: false, error: null },
    moving: null,
  };
}

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {};
const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(n) ? n : 0;
};
const time = (value: unknown): number | null => (num(value) > 0 ? num(value) : null);

/** How many of the last stages tell the pace of today. */
const RECENT_STAGES = 10;

/** Returns null for anything that is not a complete save, so nothing is shown or stored from it. */
export function summarizeValorSave(text: string): ValorIdleSummary | null {
  let save: Dict;
  try {
    save = dict(JSON.parse(text));
  } catch {
    return null;
  }
  if (!Array.isArray(save.heroes) || !Array.isArray(save.items) || !Array.isArray(save.party)) return null;
  const heroes = save.heroes.map(dict);
  const items = save.items.map(dict);
  const party = new Set<unknown>(save.party);
  const prog = dict(save.prog);
  const stats = dict(save.stats);
  const chests = dict(save.chests);
  const boosts = dict(save.bst);
  const dungeons = dict(save.dung);
  const king = dict(save.rei);
  const cooldowns = dict(save.cd);
  const savedAt = num(save.savedAt);
  const guild = dict(save.guild);
  const dailyDay = dict(save.daily).day;
  const runs = Object.entries(dict(save.rend))
    .map(([stage, value]) => ({ stage: Number(stage), row: dict(value) }))
    .filter(({ stage, row }) => Number.isSafeInteger(stage) && stage >= 0 && num(row.t) > 0)
    .map(({ stage, row }) => ({ stage, row, fights: num(row.w) + num(row.l) }));
  const recent = runs.filter(({ fights }) => fights > 0).sort((a, b) => num(b.row.at) - num(a.row.at)).slice(0, RECENT_STAGES);
  const recentFights = recent.reduce((sum, { fights }) => sum + fights, 0);
  const frontier = num(prog.max);
  // The game notes the team's power at the end of each fight.
  const power = recent.map(({ row }) => num(row.p)).find((value) => value > 0) ?? null;
  const wall = runs.find(({ stage }) => stage === frontier);
  const losses = wall && isValorBoss(frontier) && num(wall.row.w) === 0 ? num(wall.row.l) : 0;
  // With "Avançar sozinho" a loss sends the team to train one stage below before trying again.
  const trying = prog.auto === true || num(prog.cur) === frontier;
  const stages = runs
    // The game itself ignores anything under 30 seconds; a whole fight shorter than that still says something.
    .filter(({ row, fights }) => num(row.t) >= 30 || (num(row.t) >= 15 && fights > 0))
    .map(({ stage, row, fights }) => ({
      stage,
      name: valorStageName(stage),
      xpPerMinute: Math.round((num(row.x) / num(row.t)) * 60),
      goldPerMinute: Math.round((num(row.g) / num(row.t)) * 60),
      minutes: Math.round(num(row.t) / 60),
      seconds: Math.round(num(row.t) / Math.max(1, fights)),
      wins: fights > 0 ? num(row.w) / fights : 1,
      chestPower: chestPowerLimit(stage),
    }))
    .sort((a, b) => b.xpPerMinute - a.xpPerMinute);
  const levels = heroes.filter((hero) => party.has(hero.id)).map((hero) => num(hero.lv)).sort((a, b) => b - a);
  const rest = levels.slice(1);
  return {
    savedAt: time(save.savedAt),
    frontier,
    advancing: prog.auto === true,
    stage: num(prog.cur),
    partyLevel: levels[0] ?? 0,
    bare: emptySlots(save).map(({ heroId, slot }) => ({ hero: valorHeroName(heroes.find((hero) => hero.id === heroId)?.a), slot: valorSlotName(slot) })),
    base: valorBase(heroes, party),
    fixable: fixableHeroes(save),
    lead: rest.length > 0 ? Math.round(levels[0] - (rest[(rest.length - 1) >> 1] + rest[rest.length >> 1]) / 2) : 0,
    totalXp: Math.max(0, ...heroes.map((hero) => num(hero.txp))),
    xpPerMinute: Math.round(num(stats.xpRate) * 60),
    goldPerMinute: Math.round(num(stats.goldRate) * 60),
    gold: num(save.gold),
    fragments: num(save.frag),
    items: items.length,
    itemCap: num(save.invCap),
    heroes: heroes.length,
    heroCap: num(save.heroCap),
    newItems: items.filter((item) => item.nw === true).length,
    newHeroes: heroes.filter((hero) => hero.nw === true).length,
    chests: Object.fromEntries(VALOR_CHESTS.map((id) => [id, num(chests[id])])) as Record<ValorChest, number>,
    // The wait counts time played, not the clock: while the account plays, both walk together.
    chestReadyAt: Object.fromEntries(VALOR_CHESTS.map((id) => [id, savedAt + Math.max(0, num(cooldowns[id]) - num(save.play)) * 1000])) as Record<ValorChest, number>,
    dungeonChests: Array.isArray(save.dchests) ? save.dchests.length : 0,
    daily: {
      day: typeof dailyDay === 'string' ? dailyDay : '',
      arena: num(dict(save.arena).left),
      guildBoss: typeof guild.name === 'string' && guild.name !== '' && guild.boss ? num(dict(guild.boss).left) : null,
    },
    played: Object.fromEntries(Object.entries(dict(dict(save.ptime).d)).filter(([, day]) => Array.isArray(day)).map(([day, parts]) => [day, num((parts as unknown[])[0])])),
    secondsPerStage: recentFights > 0 ? recent.reduce((sum, { row }) => sum + num(row.t), 0) / recentFights : null,
    vipEnd: time(save.vipEnd),
    boosts: { xp: time(boosts.xp), gold: time(boosts.gold) },
    // A day noted without a count is one run: the game reads it the same way.
    dungeons: { day: typeof dungeons.day === 'string' ? dungeons.day : '', done: dungeons.day ? num(dungeons.n) || 1 : 0 },
    king: num(king.lv) > 0 ? { kind: king.g === 'rainha' ? 'rainha' : 'rei', level: num(king.lv) } : null,
    pets: Object.keys(dict(save.pets)).length,
    passXp: num(dict(save.bp).xp),
    stages: stages.filter(({ stage, chestPower }) => (power === null ? chestPower !== null : chestStillDrops(power, stage))).slice(0, 8),
    power,
    chestStage: power === null ? null : bestChestStage({ power, frontier, stages }),
    tradable: altStock(text),
    stuck: trying && losses >= STUCK_LOSSES ? { stage: frontier, losses } : null,
  };
}

/** Chance of the team of today against this boss, when the analysis fought it. */
export function simulatedBoss(result: ValorAnalysisResult, stage: number): ValorAnalysisState['boss'] {
  const { before } = result.today ?? result;
  if (stage === result.bossStage) return { stage, wins: before.boss };
  return stage === result.nextBossStage ? { stage, wins: before.nextBoss } : null;
}

function score(value: unknown): ValorAnalysisScore {
  const raw = dict(value);
  return { farm: num(raw.farm), boss: num(raw.chefe), nextBoss: num(raw.chefe2) };
}

/** Reads the file written by the stage tool (`fases.js`). */
export function parseValorPets(text: string, saveText: string): ValorAnalysisState['pets'] {
  let raw: Dict;
  let save: Dict;
  try {
    [raw, save] = [dict(JSON.parse(text)), dict(JSON.parse(saveText))];
  } catch {
    return null;
  }
  const heroes = new Map((Array.isArray(save.heroes) ? save.heroes : []).map((hero) => [num(dict(hero).id), dict(hero).a]));
  const plan = (value: unknown): ValorPetPlan | null => {
    const { fase, antes, depois, pets } = dict(value);
    if (!antes || !depois || !Array.isArray(pets) || pets.length === 0) return null;
    const score = (one: unknown): ValorPetPlan['before'] => ({ xp: num(dict(one).xp), wins: num(dict(one).vit), damage: num(dict(one).dano) });
    return {
      stage: valorStageName(num(fase)),
      before: score(antes),
      after: score(depois),
      rows: pets.slice(0, 5).map((one) => {
        const { heroi, de, para } = dict(one);
        const key = typeof para === 'string' ? para : '';
        return { heroId: num(heroi), hero: valorHeroName(heroes.get(num(heroi))), from: valorPetText(dict(save.pets)[String(de)]), to: valorPetText(dict(save.pets)[key]), key, changes: de !== para };
      }),
    };
  };
  const [xp, boss] = [plan(raw.xp), plan(raw.chefe)];
  return xp && boss ? { xp, boss, applied: null } : null;
}

/** Reads the file written by the refine tool (`refino.js`). */
export function parseValorRefine(text: string, saveText: string): ValorRefineReport | null {
  let raw: Dict;
  let save: Dict;
  try {
    [raw, save] = [dict(JSON.parse(text)), dict(JSON.parse(saveText))];
  } catch {
    return null;
  }
  if (!Array.isArray(raw.pecas) || !Array.isArray(save.items) || !Array.isArray(save.heroes)) return null;
  const items = new Map(save.items.map((item) => [num(dict(item).id), dict(item)]));
  const wearer = new Map(save.heroes.map(dict).flatMap((hero) => Object.values(dict(hero.eq)).map((id) => [num(id), hero] as const)));
  const pair = (value: unknown): [number, number] => (Array.isArray(value) ? [num(value[0]), num(value[1])] : [0, 0]);
  const juntas = dict(raw.juntas);
  return {
    farm: valorStageName(num(raw.fase)),
    boss: valorStageName(num(raw.chefe)),
    pieces: raw.pecas.slice(0, 40).flatMap((one) => {
      const { id, ganho, margem } = dict(one);
      const item = items.get(num(id));
      if (!item) return [];
      return [{ itemId: num(id), hero: valorHeroName(wearer.get(num(id))?.a), name: valorItemName(item.nm), rarity: num(item.r), from: Math.max(0, Math.floor(num(item.rf))), gain: num(ganho), margin: num(margem) }];
    }),
    together: Array.isArray(juntas.ids) ? { itemIds: juntas.ids.map(num), gain: num(juntas.ganho), margin: num(juntas.margem), xp: pair(juntas.xp), wins: pair(juntas.vit), damage: pair(juntas.dano) } : null,
  };
}

export function parseValorStages(text: string): ValorStagesResult | null {
  let raw: Dict;
  try {
    raw = dict(JSON.parse(text));
  } catch {
    return null;
  }
  if (!raw.atual || !Array.isArray(raw.fases)) return null;
  const row = (value: unknown): ValorStageResult => {
    const { fase, xp, vit, seg, teto, nivel } = dict(value);
    return { stage: num(fase), name: valorStageName(num(fase)), xpPerMinute: num(xp), wins: num(vit), seconds: num(seg), chestPower: num(teto) || null, chestLevel: num(nivel) || null };
  };
  const stages = raw.fases.slice(0, 30).map(row);
  const [power, frontier] = [num(raw.poder), num(raw.fronteira)];
  return {
    now: row(raw.atual),
    best: stages.filter(({ stage }) => chestStillDrops(power, stage)).slice(0, 8),
    chest: bestChestStage({ power, frontier, stages }),
    wall: stages.find(({ stage }) => stage === frontier && isValorBoss(stage)) ?? null,
    power,
  };
}

/** Celestial and Divino heroes cannot give EXP. */
const FIRST_DIVINE = 7;

/**
 * A hero that enters far behind can take the EXP of the one it replaces: the game deletes the giver, so
 * it is only offered for one that is free in every way the game asks, and not rarer than who receives.
 */
function transfersOf(duels: readonly Dict[], newTeam: readonly unknown[], saveText: string, now: number): ValorTransfer[] {
  let save: Dict;
  try {
    save = dict(JSON.parse(saveText));
  } catch {
    return [];
  }
  const heroes = new Map((Array.isArray(save.heroes) ? save.heroes.map(dict) : []).map((hero) => [num(hero.id), hero]));
  const pvp = dict(save.pvp);
  // PvP, guild boss, tower and saved teams; a hero out on an expedition has `ex`.
  const saved = Array.isArray(save.presets) ? save.presets.map((preset) => dict(preset).ids) : [];
  const teams = [newTeam, pvp.atk, pvp.def, save.gbt, save.twt, ...saved].flatMap((team) => (Array.isArray(team) ? team.map(num) : []));
  return duels.flatMap((duel) => {
    const [from, to] = [heroes.get(num(duel.idSai)), heroes.get(num(duel.idEntra))];
    if (!from || !to || num(from.lv) <= num(to.lv)) return [];
    const locked = from.lk === true || Boolean(from.ex) || (Boolean(from.vs) && num(from.vl) > now);
    if (locked || teams.includes(num(from.id)) || num(from.r) > num(to.r) || num(from.r) >= FIRST_DIVINE) return [];
    return [{ fromHeroId: num(from.id), toHeroId: num(to.id), fromLabel: String(duel.sai ?? ''), toLabel: String(duel.entra ?? ''), fromLevel: num(from.lv), toLevel: num(to.lv) }];
  });
}

/** Reads the file written by the analysis tool (`triagem.js`); `save` is the one it fought with. */
export function parseValorAnalysis(text: string, finishedAt: number, seconds: number, save = ''): ValorAnalysisResult | null {
  let raw: Dict;
  try {
    raw = dict(JSON.parse(text));
  } catch {
    return null;
  }
  if (!raw.hoje || !raw.depois || !Array.isArray(raw.passos)) return null;
  const lines = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string').slice(0, 60) : [];
  return {
    finishedAt,
    seconds,
    bossStage: num(raw.push),
    nextBossStage: num(raw.push2),
    before: score(raw.hoje),
    after: score(raw.depois),
    steps: lines(raw.passos),
    buys: (Array.isArray(raw.compras) ? raw.compras.map(dict) : []).slice(0, 60).map((buy) => ({
      step: num(buy.passo),
      id: String(buy.id ?? ''),
      kind: buy.kind === 'hero' ? ('hero' as const) : ('item' as const),
      name: String(buy.name ?? ''),
      r: num(buy.r),
      price: num(buy.price),
      cur: buy.cur === 'dia' ? ('dia' as const) : ('gold' as const),
      mode: buy.mode === 'leilao' ? ('leilao' as const) : ('compra' as const),
    })),
    rejected: lines(raw.fora),
    duels: (Array.isArray(raw.duelos) ? raw.duelos.map(dict) : []).slice(0, 5).map((duel) => ({
      enters: String(duel.entra ?? ''),
      leaves: String(duel.sai ?? ''),
      enterLevel: num(duel.nivelEntra),
      leaveLevel: num(duel.nivelSai),
      better: num(duel.melhor),
      winsFrom: typeof duel.aPartir === 'number' ? duel.aPartir : null,
    })),
    refine: (Array.isArray(raw.refino) ? raw.refino.map(dict) : []).slice(0, 30).map((piece) => ({ itemId: num(piece.id), hero: String(piece.heroi ?? ''), label: String(piece.peca ?? ''), from: num(piece.de), to: num(piece.ate) })),
    transfers: transfersOf(Array.isArray(raw.duelos) ? raw.duelos.map(dict) : [], (dict(raw.estado).party as unknown[] | undefined) ?? [], save, finishedAt),
    tested: { heroes: num(dict(raw.cortes).testados), items: num(dict(raw.cortes).pecas) },
    stayedOut: lines(raw.explica),
    carries: lines(raw.carrega),
    overBudget: lines(raw.caros),
    settled: raw.convergiu !== false,
    inAWeek: raw.semana === true,
    emptyPlaces: num(raw.vazias),
    balance: typeof raw.saldo === 'string' && raw.saldo ? raw.saldo : undefined,
    spareItems: lines(raw.paradas),
    skipped: { items: num(dict(raw.cortes).itens), heroes: num(dict(raw.cortes).herois), copies: num(dict(raw.cortes).copias) },
    today: raw.agora ? { before: score(dict(raw.agora).hoje), after: score(dict(raw.agora).depois), behind: lines(dict(raw.agora).baixos) } : null,
  };
}

export const VALOR_SITE = 'https://valoridle.com.br/';
const MAX_GAME_FILES = 200;

/** Reads, from the game's own page, which build is on air and the scripts it is made of. */
export function parseValorBuild(html: string): { build: string; urls: string[] } | null {
  const build = /SITE_BUILD = "([0-9a-f]{6,40})"/.exec(html)?.[1];
  const start = html.indexOf('var M = [');
  const end = html.indexOf('}]', start);
  if (!build || start < 0 || end < 0) return null;
  try {
    const list: unknown = JSON.parse(html.slice(start + 8, end + 2));
    if (!Array.isArray(list)) return null;
    const urls = list.filter((file: { l?: unknown }) => !file.l).map((file: { u?: unknown }) => new URL(String(file.u), VALOR_SITE));
    if (urls.length === 0 || urls.length > MAX_GAME_FILES || urls.some((url) => url.origin !== new URL(VALOR_SITE).origin)) return null;
    return { build, urls: urls.map(String) };
  } catch {
    return null;
  }
}
