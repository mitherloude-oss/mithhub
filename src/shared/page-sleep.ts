/**
 * Game pages off the screen sleep like a background browser tab: no drawing, and the page knows it is
 * hidden. The game clocks go on (the app keeps timers unthrottled), and a read that needs the page
 * drawn wakes it first.
 */

/** Games whose hidden pages may sleep. */
export const SLEEPY_GAME_IDS: readonly string[] = ['valoridle', 'pokeidle'];

/** A woken page gets this long to draw again: at least one ValorIdle HUD tick (250 ms) after waking. */
export const WAKE_SETTLE_MS = 500;
/** A woken page stays awake this long after the last wake call. */
export const WAKE_HOLD_MS = 20_000;
/** One look at ValorIdle needs no more than this; a job keeps the page awake by itself (keepAwake). */
export const VALOR_HOLD_MS = 4_000;
/** A page that just loaded stays awake this long, so the game starts as it always did. */
export const LOAD_AWAKE_MS = 30_000;
/** A panel parked for the control bridge goes back to the window after this long without commands. */
export const PARKING_IDLE_MS = 60_000;

export interface PageSleepState {
  gameId: string;
  /** On the screen in the hub's layout. */
  displayed: boolean;
  /** Under a control bridge command. */
  controlled: boolean;
  /** In its own hidden window for the control bridge. */
  parked: boolean;
  /** Asked never to sleep. */
  keepAwake: boolean;
  /** Woken until this time (ms). */
  awakeUntil: number;
  now: number;
}

export function pageShouldSleep(page: PageSleepState): boolean {
  return (
    SLEEPY_GAME_IDS.includes(page.gameId) &&
    !page.displayed &&
    !page.controlled &&
    !page.parked &&
    !page.keepAwake &&
    page.now >= page.awakeUntil
  );
}

/** The latest of the current wake and a new one: a short wake never cuts a longer one. */
export function wakeDeadline(current: number, now: number, holdMs: number): number {
  const hold = Number.isFinite(holdMs) ? Math.max(0, holdMs) : WAKE_HOLD_MS;
  return Math.max(current, now + hold);
}

/** Night mode: hidden game pages yield the CPU to what is on the screen. */
export function pageLowPriority(page: { night: boolean; gameId: string; displayed: boolean; controlled: boolean }): boolean {
  return page.night && SLEEPY_GAME_IDS.includes(page.gameId) && !page.displayed && !page.controlled;
}
