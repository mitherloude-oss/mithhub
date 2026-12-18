import type { HubAlert } from './hub-alerts';

/** What happened to the accounts lately, for whoever comes back to the computer. Kept only on this PC. */
export interface AlertHappening {
  kind: 'alert';
  key: string;
  gameId: string;
  profileId: string;
  message: string;
  at: number;
  /** When it stopped being a problem; null while it lasts, or when the hub closed before knowing. */
  until: number | null;
  open: boolean;
}

export interface LiveHappening {
  kind: 'live';
  at: number;
  fromName: string;
  toName: string;
}

export interface HuntHappening {
  kind: 'hunt';
  at: number;
  profileId: string;
  fromName: string;
  toName: string;
  result: 'pending' | 'done' | 'failed';
}

/** Kept in the hub's own file; the map moves already live in the Auto XP file. */
export type LoggedHappening = AlertHappening | LiveHappening;
export type Happening = LoggedHappening | HuntHappening;

export const HAPPENINGS_KEPT = 200;
export const HAPPENINGS_KEPT_MS = 3 * 86_400_000;
/** The same problem back within this time is the same event, not another line. */
const SAME_EVENT_MS = 10 * 60_000;

export interface HappeningLog {
  savedAt: number;
  items: LoggedHappening[];
}

function lastAlert(log: HappeningLog, key: string): AlertHappening | undefined {
  for (let i = log.items.length - 1; i >= 0; i--) {
    const item = log.items[i];
    if (item.kind === 'alert' && item.key === key) return item;
  }
  return undefined;
}

/** Opens, closes and reopens the alerts of the log from what is wrong right now. Oldest first. */
export function recordAlerts(log: HappeningLog, current: readonly HubAlert[], now: number): boolean {
  let changed = false;
  const active = new Set(current.map((alert) => alert.key));
  for (const item of log.items) {
    if (item.kind !== 'alert' || !item.open || active.has(item.key)) continue;
    item.open = false;
    item.until = now;
    changed = true;
  }
  for (const { key, gameId, profileId, message } of current) {
    const last = lastAlert(log, key);
    if (last?.open) continue;
    changed = true;
    // Null `until` on a closed one: the hub went away with the problem still there.
    if (last && now - (last.until ?? log.savedAt) < SAME_EVENT_MS) Object.assign(last, { open: true, until: null });
    else log.items.push({ kind: 'alert', key, gameId, profileId, message, at: now, until: null, open: true });
  }
  return changed;
}

export function recordLiveSwitch(log: HappeningLog, last: { at: number; fromName: string; toName: string } | null): boolean {
  if (!last || log.items.some((item) => item.kind === 'live' && item.at >= last.at)) return false;
  log.items.push({ kind: 'live', at: last.at, fromName: last.fromName, toName: last.toName });
  return true;
}

/** Drops what is too old or too much; what still lasts stays. */
export function trimHappenings(log: HappeningLog, now: number): void {
  const recent = log.items.filter((item) => now - item.at <= HAPPENINGS_KEPT_MS || (item.kind === 'alert' && item.open));
  log.items = recent.sort((a, b) => a.at - b.at).slice(-HAPPENINGS_KEPT);
}

/** Accepts only what this module writes. Problems still open when the hub closed have no known end. */
export function normalizeHappenings(value: unknown, now: number): HappeningLog {
  const raw = value !== null && typeof value === 'object' ? (value as { savedAt?: unknown; items?: unknown }) : {};
  const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 300;
  const time = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= now;
  const items = (Array.isArray(raw.items) ? raw.items : []).flatMap((entry): LoggedHappening[] => {
    if (entry === null || typeof entry !== 'object') return [];
    const item = entry as Record<string, unknown>;
    if (!time(item.at)) return [];
    if (item.kind === 'live') return text(item.fromName) && text(item.toName) ? [{ kind: 'live', at: item.at, fromName: item.fromName, toName: item.toName }] : [];
    const { key, gameId, profileId, message, at, until } = item;
    if (item.kind !== 'alert' || !text(key) || !text(gameId) || !text(profileId) || !text(message)) return [];
    return [{ kind: 'alert', key, gameId, profileId, message, at, until: time(until) ? until : null, open: false }];
  });
  const log = { savedAt: time(raw.savedAt) ? raw.savedAt : 0, items };
  trimHappenings(log, now);
  return log;
}
