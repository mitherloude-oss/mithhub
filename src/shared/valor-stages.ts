import { valorBossPower } from './valoridle-export';

/** The last stage of each world ("Fase 10") has the boss. */
export const isValorBoss = (stage: number): boolean => Number.isSafeInteger(stage) && stage >= 0 && stage % 10 === 9;

/**
 * Repeated wins over a boss only give a chest while the team's power is at most twice the recommended
 * one of the stage (the game's `BOSS_WORTHY`). There is no halfway: above it the chest is zero.
 */
const WORTHY = 2;
/** Enough wins to leave the team there. */
const SAFE_WINS = 0.9;

/** Highest team power that still gets the chest of this boss; null for a stage without one. */
export function chestPowerLimit(stage: number): number | null {
  const power = isValorBoss(stage) ? valorBossPower(stage) : null;
  return power === null ? null : power * WORTHY;
}

export function chestStillDrops(power: number, stage: number): boolean {
  const limit = chestPowerLimit(stage);
  return limit !== null && power > 0 && power <= limit;
}

export interface ChestStageRow {
  stage: number;
  /** Already worth less for the lost fights and for the distance to the frontier. */
  xpPerMinute: number;
  /** Share of the fights won, 0 to 1. */
  wins: number;
}

/**
 * Where to stay: the boss with the most XP among the open ones the team beats and whose chest still
 * drops. When none is safe, the same among the ones it beats sometimes: look at `wins`.
 */
export function bestChestStage<T extends ChestStageRow>({ power, frontier, stages }: { power: number; frontier: number; stages: readonly T[] }): T | null {
  const open = stages.filter(({ stage, wins }) => stage <= frontier && wins > 0 && chestStillDrops(power, stage));
  const safe = open.filter(({ wins }) => wins >= SAFE_WINS);
  return (safe.length > 0 ? safe : open).reduce<T | null>((best, row) => (best === null || row.xpPerMinute > best.xpPerMinute ? row : best), null);
}
