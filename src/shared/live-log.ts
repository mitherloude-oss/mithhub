import { localDay } from './history';

/** What the streams earned each day, kept only on this PC. Channels are keyed by live channel id. */
export interface LiveDay {
  points: Record<string, number>;
  chests: Record<string, number>;
  watchedMs: Record<string, number>;
  lastChestAt: number | null;
  lastPointsAt: number | null;
}

export type LiveLog = Record<string, LiveDay>;
export type LiveGain = 'points' | 'chests' | 'watchedMs';

export const LIVE_LOG_DAYS_KEPT = 90;

export interface LiveActivity {
  /** First day with anything recorded. */
  since: string | null;
  days: LiveLog;
}

export function addLiveGain(log: LiveLog, gain: LiveGain, channelId: string, amount: number, now: number): void {
  if (!(amount > 0)) return;
  const key = localDay(now);
  const day = (log[key] ??= { points: {}, chests: {}, watchedMs: {}, lastChestAt: null, lastPointsAt: null });
  day[gain][channelId] = (day[gain][channelId] ?? 0) + amount;
  if (gain === 'chests') day.lastChestAt = now;
  if (gain === 'points') day.lastPointsAt = now;
  const days = Object.keys(log).sort();
  for (const old of days.slice(0, Math.max(0, days.length - LIVE_LOG_DAYS_KEPT))) delete log[old];
}

export function liveActivity(log: LiveLog): LiveActivity {
  return { since: Object.keys(log).sort()[0] ?? null, days: log };
}

/** A stream earning nothing for this long while it plays deserves a look. */
export const NOT_EARNING_AFTER_MS = 20 * 60_000;

/** Accepts only what this module writes; anything else in the file is dropped. */
export function normalizeLiveLog(raw: unknown): LiveLog {
  const log: LiveLog = {};
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return log;
  const amounts = (value: unknown): Record<string, number> =>
    Object.fromEntries(
      Object.entries(value !== null && typeof value === 'object' ? value : {}).filter(
        (entry): entry is [string, number] =>
          /^(twitch|kick):[\w-]{2,40}$/.test(entry[0]) && typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > 0,
      ),
    );
  const time = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);
  for (const [day, value] of Object.entries(raw)) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || value === null || typeof value !== 'object') continue;
    const rec = value as Record<string, unknown>;
    log[day] = {
      points: amounts(rec.points),
      chests: amounts(rec.chests),
      watchedMs: amounts(rec.watchedMs),
      lastChestAt: time(rec.lastChestAt),
      lastPointsAt: time(rec.lastPointsAt),
    };
  }
  return log;
}
