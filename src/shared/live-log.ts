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
  /** Today channel by channel; the days before it only per platform ("twitch:", "kick:"), which is what the screens show. */
  days: LiveLog;
  /** Points of each channel in all the days kept. */
  channels: Record<string, number>;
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

function perPlatform(amounts: Record<string, number>): Record<string, number> {
  const sums: Record<string, number> = {};
  for (const [id, n] of Object.entries(amounts)) {
    const platform = id.slice(0, id.indexOf(':') + 1);
    sums[platform] = (sums[platform] ?? 0) + n;
  }
  return sums;
}

/** The days before today never change again, so they are added up once. */
let past: { log: LiveLog; today: string; days: LiveLog; channels: Record<string, number> } | null = null;

/** What goes to the screen at every change: 90 days with every channel were two thirds of the whole state. */
export function liveActivity(log: LiveLog, now = Date.now()): LiveActivity {
  const today = localDay(now);
  if (past?.log !== log || past.today !== today) {
    past = { log, today, days: {}, channels: {} };
    for (const [key, day] of Object.entries(log)) {
      if (key === today) continue;
      past.days[key] = { ...day, points: perPlatform(day.points), chests: perPlatform(day.chests), watchedMs: perPlatform(day.watchedMs) };
      for (const [id, n] of Object.entries(day.points)) past.channels[id] = (past.channels[id] ?? 0) + n;
    }
  }
  const channels = { ...past.channels };
  for (const [id, n] of Object.entries(log[today]?.points ?? {})) channels[id] = (channels[id] ?? 0) + n;
  return { since: Object.keys(log).sort()[0] ?? null, days: log[today] ? { ...past.days, [today]: log[today] } : past.days, channels };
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
