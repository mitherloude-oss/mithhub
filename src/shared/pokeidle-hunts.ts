/**
 * Which hunt gives the most XP for the Pokémon that is fighting now.
 *
 * XP per kill is the game's own formula times the bonus the server reports, so it is exact. The pace
 * (kills per hour) is measured on the hunts the account has played and estimated for the others.
 */

import type { AccountGoal } from './types';

const TYPES = [
  'NORMAL', 'FIRE', 'WATER', 'GRASS', 'ELECTRIC', 'ICE', 'FIGHTING', 'POISON', 'GROUND',
  'FLYING', 'PSYCHIC', 'BUG', 'ROCK', 'GHOST', 'DRAGON', 'DARK', 'STEEL', 'FAIRY',
] as const;

/** [types], [hp, atk, def, spAtk, spDef], moves as [type, special, learn level, power per second]. */
export type SpeciesRow = [number[], number[], Array<[number, number, number, number]>];
export type SpeciesTable = Record<string, SpeciesRow>;
export type TypeChart = Record<string, Record<string, number>>;

export interface HuntInfo {
  slug: string;
  name: string;
  level: number;
  species: Array<{ id: number; points: number }>;
  /** In the Outland: every hunt has the same rare drops, so the pace is what counts. */
  outland?: boolean;
}

export interface HuntFighter {
  speciesId: number;
  level: number;
  ivs: Record<string, unknown>;
}

/** A pace seen in the game, with how heavy the fight was at that moment. */
export interface HuntPace {
  killsPerHour: number;
  load: number;
  kills: number;
  at: number;
}

export interface HuntForecast {
  slug: string;
  name: string;
  level: number;
  trainerXpPerKill: number;
  pokemonXpPerKill: number;
  killsPerHour: number;
  trainerXpPerHour: number;
  pokemonXpPerHour: number;
  goldPerHour: number;
  measured: boolean;
  current: boolean;
  /** Wild Pokémon of today's type: twice the attack, defense and HP. */
  dayType: boolean;
  /** How much harder they hit than on hunts known to be safe; above 1.5 fainting becomes likely. */
  danger: number;
  outland: boolean;
}

export interface BestHuntReport {
  dayType: string | null;
  /** The Pokémon may be at most 5 levels above the trainer. */
  levelsToCap: number;
  /** False until this account's own pace is known: the estimates use an average Pokémon. */
  calibrated: boolean;
  hunts: HuntForecast[];
}

export const POKEMON_LEVEL_MARGIN = 5;
/** Typical strength factor seen on ordinary Pokémon, until the account has its own measurement. */
const DEFAULT_FACTOR = 1.4;
/** Fights shorter than this are one-hit kills and say nothing about strength. */
const INFORMATIVE_FIGHT_SECONDS = 0.4;
/** Threat that real accounts withstand without stopping (Charizard 608 on Scizor 470, Shiftry 1129 on Whiscash 700). */
const SAFE_THREAT = 0.0093;
const AVERAGE_IV = 16;
const HP_IN_COMBAT = 12;
const SAME_TYPE: Record<string, number> = {
  FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, GRASS: 0.5, ICE: 0.5, POISON: 0.5, PSYCHIC: 0.5, DARK: 0.5, STEEL: 0.5, GHOST: 2, DRAGON: 2,
};

/** The game's XP table: what one wild Pokémon of this level is worth before bonuses. */
export function xpOfLevel(level: number): number {
  return level <= 150 ? Math.floor((6 * level * level) / 10) + 8 : Math.round(13_500 * (level / 150) ** 1.25);
}

/** Gold per kill by level, with the usual loot sale (15%). */
export function goldOfLevel(level: number): number {
  return 36 * Math.max(1, level) ** (Math.log(6000 / 36) / Math.log(5000)) * 1.15;
}

function effectiveness(attack: string, defenders: readonly number[], chart: TypeChart): number {
  return defenders.reduce((total, index) => {
    const defender = TYPES[index];
    return total * (defender === attack ? (SAME_TYPE[attack] ?? 1) : (chart[attack]?.[defender] ?? 1));
  }, 1);
}

interface Side {
  row: SpeciesRow;
  level: number;
  ivs: Record<string, unknown>;
}

function stat(side: Side, index: number, key: string): number {
  const iv = Number(side.ivs[key]);
  return ((side.row[1][index] + 2 * (iv > 0 ? iv : AVERAGE_IV)) * side.level) / 100;
}

function hasType(side: Side, type: string | null): boolean {
  return type !== null && side.row[0].some((index) => TYPES[index] === type);
}

/** Relative seconds one side needs to defeat the other; only ratios between fights matter. */
function secondsToDefeat(attacker: Side, defender: Side, chart: TypeChart): number {
  const reach = (2 * attacker.level) / 5 + 2;
  let damage = 0;
  for (const [type, special, learnLevel, power] of attacker.row[2]) {
    if (learnLevel > attacker.level) continue;
    const sameType = attacker.row[0].includes(type) ? 1.5 : 1;
    const ratio = special
      ? stat(attacker, 3, 'spAtk') / stat(defender, 4, 'spDef')
      : stat(attacker, 1, 'atk') / stat(defender, 2, 'def');
    damage += (power * sameType * effectiveness(TYPES[type], defender.row[0], chart) * reach * ratio) / 50;
  }
  return (stat(defender, 0, 'hp') * HP_IN_COMBAT) / Math.max(damage, 0.01);
}

/** Walking and waiting for the next wave, which strength does not shorten. */
function overheadSeconds(hunt: HuntInfo): number {
  const points = hunt.species.reduce((sum, s) => sum + s.points, 0) || 1;
  return 3.3 + 2.6 / Math.min(16, Math.max(1, points));
}

interface FightConditions {
  fighter: HuntFighter;
  species: SpeciesTable;
  chart: TypeChart;
  dayType: string | null;
  /** Newcomers do not face stronger wild Pokémon on their type's day. */
  shielded: boolean;
}

/** Average fight against this hunt's Pokémon: seconds to win and how hard they hit. */
export function huntFight(hunt: HuntInfo, c: FightConditions): { load: number; threat: number } | null {
  const row = c.species[c.fighter.speciesId];
  if (!row) return null;
  const mine: Side = { row, level: c.fighter.level, ivs: c.fighter.ivs };
  const mineBoosted = hasType(mine, c.dayType);
  let weight = 0;
  let load = 0;
  let threat = 0;
  for (const { id, points } of hunt.species) {
    const wildRow = c.species[id];
    if (!wildRow) continue;
    const wild: Side = { row: wildRow, level: hunt.level, ivs: {} };
    const wildBoosted = !c.shielded && hasType(wild, c.dayType);
    load += (points * secondsToDefeat(mine, wild, c.chart) * (wildBoosted ? 4 : 1)) / (mineBoosted ? 2 : 1);
    threat += ((points / secondsToDefeat(wild, mine, c.chart)) * (wildBoosted ? 2 : 1)) / (mineBoosted ? 4 : 1);
    weight += points;
  }
  return weight > 0 ? { load: load / weight, threat: threat / weight } : null;
}

/** Strength factor behind a measured pace, or null when the kills were too quick to tell. */
function factorOf(pace: HuntPace, hunt: HuntInfo): number | null {
  const fight = 3600 / pace.killsPerHour - overheadSeconds(hunt);
  return fight >= INFORMATIVE_FIGHT_SECONDS && pace.load > 0 ? fight / pace.load : null;
}

export interface RankHuntsInput extends FightConditions {
  hunts: readonly HuntInfo[];
  currentSlug: string | null;
  trainerLevel: number;
  trainerBonus: number;
  pokemonBonus: number;
  paces: Record<string, HuntPace>;
}

export function rankHunts(input: RankHuntsInput): BestHuntReport {
  const bySlug = new Map(input.hunts.map((hunt) => [hunt.slug, hunt]));
  const factors = new Map<string, number>();
  for (const [slug, pace] of Object.entries(input.paces)) {
    const hunt = bySlug.get(slug);
    const factor = hunt ? factorOf(pace, hunt) : null;
    if (factor !== null) factors.set(slug, factor);
  }
  const latest = [...factors.keys()].sort((a, b) => input.paces[b].at - input.paces[a].at)[0];
  const general =
    (input.currentSlug !== null ? factors.get(input.currentSlug) : undefined) ??
    (latest !== undefined ? factors.get(latest) : undefined);
  const currentHunt = input.currentSlug !== null ? bySlug.get(input.currentSlug) : undefined;
  const safeThreat = Math.max(SAFE_THREAT, (currentHunt && huntFight(currentHunt, input)?.threat) ?? 0);

  const hunts: HuntForecast[] = [];
  for (const hunt of input.hunts) {
    if (hunt.level > input.trainerLevel) continue;
    const fight = huntFight(hunt, input);
    if (!fight) continue;
    const pace = input.paces[hunt.slug];
    const own = factors.get(hunt.slug);
    // A quick one-hit hunt stays at its measured pace, plus what the fight grew heavier since then (a weaker
    // Pokémon); the factor covers strength changes elsewhere.
    const killsPerHour =
      pace && own === undefined
        ? 3600 / (3600 / pace.killsPerHour + (general ?? DEFAULT_FACTOR) * Math.max(0, fight.load - pace.load))
        : 3600 / (overheadSeconds(hunt) + (own ?? general ?? DEFAULT_FACTOR) * fight.load);
    const base = xpOfLevel(hunt.level);
    const trainerXpPerKill = Math.round(base * input.trainerBonus);
    const pokemonXpPerKill = Math.round(base * input.pokemonBonus);
    hunts.push({
      slug: hunt.slug,
      name: hunt.name,
      level: hunt.level,
      trainerXpPerKill,
      pokemonXpPerKill,
      killsPerHour: Math.round(killsPerHour),
      trainerXpPerHour: Math.round(killsPerHour * trainerXpPerKill),
      pokemonXpPerHour: Math.round(killsPerHour * pokemonXpPerKill),
      goldPerHour: Math.round(killsPerHour * goldOfLevel(hunt.level)),
      measured: pace !== undefined,
      current: hunt.slug === input.currentSlug,
      dayType: !input.shielded && hunt.species.some((s) => input.species[s.id]?.[0].some((i) => TYPES[i] === input.dayType)),
      danger: fight.threat / safeThreat,
      outland: hunt.outland === true,
    });
  }
  hunts.sort((a, b) => b.trainerXpPerHour - a.trainerXpPerHour);
  return {
    dayType: input.dayType,
    levelsToCap: input.trainerLevel + POKEMON_LEVEL_MARGIN - input.fighter.level,
    calibrated: general !== undefined,
    hunts,
  };
}

/** Above this the wild Pokémon hit hard enough that fainting becomes likely: never suggested. */
export const RISKY_DANGER = 1.5;
/** A better hunt must beat the current one by this much to be worth the move. */
export const WORTH_MOVING_PERCENT = 3;
const TOP_SHOWN = 5;

export type HuntAdvice =
  | { kind: 'none' }
  | { kind: 'start'; hunt: HuntForecast }
  | { kind: 'stay' }
  | { kind: 'better'; hunt: HuntForecast; gainPercent: number };

/** What the screen needs from a ranking: a few hunts instead of hundreds. */
export interface HuntSummary {
  calibrated: boolean;
  levelsToCap: number;
  dayType: string | null;
  /** How many hunts the account can enter. */
  total: number;
  /** Best safe hunts, best first. */
  top: HuntForecast[];
  current: HuntForecast | null;
  advice: HuntAdvice;
}

/** What a hunt is worth for the account's goal: kills in the Outland, XP everywhere else. */
export function huntValue(hunt: HuntForecast, goal: AccountGoal): number {
  return goal === 'outland' ? (hunt.outland ? hunt.killsPerHour : 0) : hunt.trainerXpPerHour;
}

/** Hunts that serve the goal, best first. */
export function huntsForGoal(hunts: readonly HuntForecast[], goal: AccountGoal): readonly HuntForecast[] {
  if (goal !== 'outland') return hunts;
  return hunts.filter((hunt) => hunt.outland).sort((a, b) => b.killsPerHour - a.killsPerHour);
}

export function isSafeHunt(hunt: HuntForecast): boolean {
  return hunt.danger < RISKY_DANGER;
}

export function summarizeHunts(report: BestHuntReport | null, goal: AccountGoal = 'xp'): HuntSummary | null {
  if (!report) return null;
  const fitting = huntsForGoal(report.hunts, goal);
  const safe = fitting.filter(isSafeHunt);
  const current = report.hunts.find((hunt) => hunt.current) ?? null;
  const best = safe[0];
  let advice: HuntAdvice;
  if (!best) advice = current ? { kind: 'stay' } : { kind: 'none' };
  else if (!current) advice = { kind: 'start', hunt: best };
  else {
    if (best.current) advice = { kind: 'stay' };
    // Nothing measured where it is now: any safe map that yields XP is the way to go.
    else if (huntValue(current, goal) <= 0) advice = huntValue(best, goal) > 0 ? { kind: 'start', hunt: best } : { kind: 'stay' };
    else {
      const gainPercent = Math.round((huntValue(best, goal) / huntValue(current, goal) - 1) * 100);
      advice = gainPercent < WORTH_MOVING_PERCENT ? { kind: 'stay' } : { kind: 'better', hunt: best, gainPercent };
    }
  }
  return {
    calibrated: report.calibrated,
    levelsToCap: report.levelsToCap,
    dayType: report.dayType,
    total: fitting.length,
    top: safe.slice(0, TOP_SHOWN),
    current,
    advice,
  };
}
