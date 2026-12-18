export interface ReminderTimer {
  id: string;
  label: string;
  gameId: string | null;
  intervalMinutes: number;
  recurring: boolean;
  nextFireAt: number;
  sendToDiscord: boolean;
  enabled: boolean;
}

export interface CreateReminderTimerInput {
  label: string;
  gameId?: string | null;
  intervalMinutes: number;
  recurring?: boolean;
  sendToDiscord?: boolean;
}

export const MAX_REMINDER_TIMERS = 24;

export function normalizeReminderTimers(raw: unknown): ReminderTimer[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ReminderTimer[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : null;
    const label = typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim().slice(0, 80) : null;
    if (!id || !label || seen.has(id)) continue;
    const intervalMinutes =
      typeof rec.intervalMinutes === 'number' && Number.isFinite(rec.intervalMinutes)
        ? Math.max(1, Math.min(1440, Math.round(rec.intervalMinutes)))
        : 30;
    const nextFireAt =
      typeof rec.nextFireAt === 'number' && Number.isFinite(rec.nextFireAt) && rec.nextFireAt > 0
        ? Math.floor(rec.nextFireAt)
        : Date.now() + intervalMinutes * 60_000;
    seen.add(id);
    out.push({
      id,
      label,
      gameId: typeof rec.gameId === 'string' && rec.gameId.trim() ? rec.gameId.trim() : null,
      intervalMinutes,
      recurring: rec.recurring === true,
      nextFireAt,
      sendToDiscord: rec.sendToDiscord === true,
      enabled: rec.enabled !== false,
    });
    if (out.length >= MAX_REMINDER_TIMERS) break;
  }
  return out;
}

/**
 * Pure scheduler tick: finds enabled timers whose `nextFireAt <= now`, advancing
 * recurring timers and disabling one-shot timers without mutating input objects.
 */
export function tickDueReminderTimers(
  timers: readonly ReminderTimer[],
  now: number,
): { due: ReminderTimer[]; nextTimers: ReminderTimer[]; changed: boolean } {
  const due: ReminderTimer[] = [];
  let changed = false;
  const nextTimers = timers.map((timer) => {
    if (!timer.enabled || timer.nextFireAt > now) return timer;
    due.push(timer);
    changed = true;
    const intervalMs = Math.max(1, timer.intervalMinutes) * 60_000;
    if (timer.recurring) {
      let nextFireAt = timer.nextFireAt + intervalMs;
      while (nextFireAt <= now) nextFireAt += intervalMs;
      return { ...timer, nextFireAt };
    }
    return { ...timer, enabled: false };
  });
  return { due, nextTimers, changed };
}
