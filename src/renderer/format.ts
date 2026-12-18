/**
 * Number and time shapes for the screen. No imports and no DOM, so the tests can load it as is.
 */

/** "157,6 M" in Portuguese and Spanish, "157.6 M" in English; always one decimal. */
export function compactNumber(value: number, locale: string): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const one = (n: number): string =>
    n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (abs >= 1e9) return `${sign}${one(abs / 1e9)}\u00a0B`;
  if (abs >= 1e6) return `${sign}${one(abs / 1e6)}\u00a0M`;
  if (abs >= 1e3) return `${sign}${one(abs / 1e3)}\u00a0k`;
  return `${sign}${Math.round(abs).toLocaleString(locale)}`;
}

export type SpanUnit = 'min' | 'h' | 'days' | 'over30';

/** Minutes under an hour, hours up to two days, days up to a month. */
export function supplySpan(hours: number): { value: number; unit: SpanUnit } {
  if (hours < 1) return { value: Math.max(1, Math.round(hours * 60)), unit: 'min' };
  if (hours <= 48) return { value: Math.round(hours), unit: 'h' };
  if (hours <= 30 * 24) return { value: Math.round(hours / 24), unit: 'days' };
  return { value: 30, unit: 'over30' };
}

export type SupplyTone = 'neutral' | 'warn' | 'danger';

/** Below 6 hours it needs attention; at zero it ran out. */
export function supplyTone(hoursLeft: number | null): SupplyTone {
  if (hoursLeft === null) return 'neutral';
  if (hoursLeft <= 0) return 'danger';
  return hoursLeft < 6 ? 'warn' : 'neutral';
}

/** Trainer and Pokémon XP read as one number when their short forms match. */
export function sameShortNumber(a: number, b: number, locale: string): boolean {
  return compactNumber(a, locale) === compactNumber(b, locale);
}

/** "22 min", "3 h 20 min", "4 d": how long until something, for short lines. */
export function shortSpan(ms: number): { hours: number; minutes: number; days: number } {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  return { days, hours: Math.floor((totalMinutes % 1440) / 60), minutes: totalMinutes % 60 };
}

/** The local calendar day the main process uses as history key. */
export function localDayKey(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
