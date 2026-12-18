import type { HistoryMetric, ProgressHistory } from '../shared/history.js';
import { localDayKey } from './format.js';

/**
 * Sums behind the home screen. No DOM, so the tests can load it as is.
 */

export const HOME_DAYS = 14;

/** The last `count` local dates, oldest first: same keys the main process writes. */
export function lastDays(now: Date, count = HOME_DAYS): string[] {
  return Array.from({ length: count }, (_, i) =>
    localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - i), 12)),
  );
}

export interface DaySeries {
  days: string[];
  /** All accounts together, one number per day. */
  totals: number[];
  /** One line per account, in the order received. */
  byAccount: number[][];
  /** False on days the hub did not follow this game: those are "no record", not zero. */
  recorded: boolean[];
}

export function daySeries(history: ProgressHistory, keys: readonly string[], metric: HistoryMetric, days: readonly string[]): DaySeries {
  const byAccount = keys.map((key) => days.map((day) => history[key]?.days[day]?.[metric] ?? 0));
  const totals = days.map((_, i) => byAccount.reduce((sum, values) => sum + values[i], 0));
  const recorded = days.map((day, i) => totals[i] > 0 || keys.some((key) => (history[key]?.days[day]?.playedMs ?? 0) > 0));
  return { days: [...days], totals, byAccount, recorded };
}

export interface TodayComparison {
  today: number;
  /** Mean of the earlier recorded days; today never enters it. Null without any. */
  average: number | null;
  /** How many earlier days entered the mean. */
  earlierDays: number;
  /** Today against that mean. Null without earlier days, or when they are all zero. */
  percent: number | null;
}

/** The last day of the series is today, still running, so it is compared and never averaged. */
export function compareToday(series: Pick<DaySeries, 'totals' | 'recorded'>): TodayComparison {
  const last = series.totals.length - 1;
  const today = series.totals[last] ?? 0;
  const earlier = series.totals.filter((_, i) => i < last && series.recorded[i]);
  if (earlier.length === 0) return { today, average: null, earlierDays: 0, percent: null };
  const average = earlier.reduce((sum, value) => sum + value, 0) / earlier.length;
  const percent = average > 0 ? Math.round((today / average) * 100) : null;
  // "0%" would say nothing was done.
  return { today, average, earlierDays: earlier.length, percent: percent === 0 && today > 0 ? 1 : percent };
}
