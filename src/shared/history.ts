/** Daily progress per account, kept only on this PC. */
export const HISTORY_METRICS = ['trainerXp', 'gold', 'captures', 'heroXp', 'pokemonXp', 'shiniesSeen', 'shiniesCaught', 'rareDrops', 'playedMs', 'huntedMs'] as const;
export type HistoryMetric = (typeof HISTORY_METRICS)[number];
export type HistoryCounters = Partial<Record<HistoryMetric, number>>;

/** Totals of the account, not of a session: a smaller reading is another save, never a restart from zero. */
const LIFETIME_METRICS: ReadonlySet<HistoryMetric> = new Set(['heroXp']);

export interface HistoryAccount {
  /** Who was playing: another login in the same profile starts a new baseline. */
  owner: string;
  last: HistoryCounters;
  /** Local date (YYYY-MM-DD) -> how much each counter grew that day. */
  days: Record<string, HistoryCounters>;
}

/** Keyed by `${gameId}:${profileId}`. */
export type ProgressHistory = Record<string, HistoryAccount>;

export const HISTORY_DAYS_KEPT = 90;
export const HISTORY_DAYS_SHOWN = 14;

export function localDay(now: number): string {
  const d = new Date(now);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The last `count` local dates, oldest first. */
export function recentDays(now: number, count = HISTORY_DAYS_SHOWN): string[] {
  const d = new Date(now);
  return Array.from({ length: count }, (_, i) =>
    localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (count - 1 - i), 12).getTime()),
  );
}

/**
 * Adds one reading of counters that only grow. The first reading is just the starting point, and a
 * session counter that went down was restarted by the game (a new hunt), so it counts from zero.
 */
export function recordProgress(
  history: ProgressHistory,
  key: string,
  owner: string,
  counters: HistoryCounters,
  now: number,
): boolean {
  const account = history[key];
  if (!account || account.owner !== owner) {
    history[key] = { owner, last: { ...counters }, days: account?.days ?? {} };
    return true;
  }
  const day = localDay(now);
  let changed = false;
  for (const metric of HISTORY_METRICS) {
    const value = counters[metric];
    if (value === undefined) continue;
    const previous = account.last[metric];
    if (value === previous) continue;
    account.last[metric] = value;
    changed = true;
    if (previous === undefined) continue;
    const gained = value > previous ? value - previous : LIFETIME_METRICS.has(metric) ? 0 : value;
    if (gained <= 0) continue;
    const today = (account.days[day] ??= {});
    today[metric] = (today[metric] ?? 0) + gained;
  }
  const days = Object.keys(account.days).sort();
  for (const old of days.slice(0, Math.max(0, days.length - HISTORY_DAYS_KEPT))) delete account.days[old];
  return changed;
}

/** Adds time (or anything measured by the hub itself) straight to today. */
export function addToToday(history: ProgressHistory, key: string, metric: HistoryMetric, amount: number, now: number): void {
  if (!(amount > 0)) return;
  const account = (history[key] ??= { owner: '', last: {}, days: {} });
  const today = (account.days[localDay(now)] ??= {});
  today[metric] = (today[metric] ?? 0) + amount;
}

/**
 * Time with the account open and, when the game tells, the part of it spent hunting (`hunting` null
 * when it does not). The hunt starts on a whole day, so a half-measured one never looks idle.
 */
export function addOpenTime(history: ProgressHistory, key: string, amount: number, hunting: boolean | null, now: number): void {
  const before = history[key]?.days[localDay(now)];
  const counts = hunting !== null && (!before?.playedMs || before.huntedMs !== undefined);
  addToToday(history, key, 'playedMs', amount, now);
  const today = history[key]?.days[localDay(now)];
  if (counts && today?.playedMs) today.huntedMs = (today.huntedMs ?? 0) + (hunting && amount > 0 ? amount : 0);
}

export interface AccountTotals {
  since: string | null;
  all: HistoryCounters;
  week: HistoryCounters;
  today: HistoryCounters;
}

/** Sums of everything kept, the last 7 days and today, per account. */
export function accountTotals(history: ProgressHistory, now: number): Record<string, AccountTotals> {
  const today = localDay(now);
  const week = new Set(recentDays(now, 7));
  const add = (to: HistoryCounters, from: HistoryCounters): void => {
    for (const metric of HISTORY_METRICS) if (from[metric]) to[metric] = (to[metric] ?? 0) + (from[metric] ?? 0);
  };
  return Object.fromEntries(
    Object.entries(history).map(([key, account]) => {
      const totals: AccountTotals = { since: Object.keys(account.days).sort()[0] ?? null, all: {}, week: {}, today: {} };
      for (const [day, gained] of Object.entries(account.days)) {
        add(totals.all, gained);
        if (week.has(day)) add(totals.week, gained);
        if (day === today) add(totals.today, gained);
      }
      return [key, totals];
    }),
  );
}

function counters(value: unknown): HistoryCounters {
  const raw = value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const result: HistoryCounters = {};
  for (const metric of HISTORY_METRICS) {
    const n = raw[metric];
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) result[metric] = n;
  }
  return result;
}

/** Accepts only what this module writes; anything else in the file is dropped. */
export function normalizeHistory(value: unknown): ProgressHistory {
  const result: ProgressHistory = {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return result;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[\w-]+:[\w-]+$/.test(key) || entry === null || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const days: HistoryAccount['days'] = {};
    for (const [day, gained] of Object.entries((raw.days ?? {}) as Record<string, unknown>)) {
      if (/^\d{4}-\d\d-\d\d$/.test(day)) days[day] = counters(gained);
    }
    result[key] = { owner: typeof raw.owner === 'string' ? raw.owner : '', last: counters(raw.last), days };
  }
  return result;
}
