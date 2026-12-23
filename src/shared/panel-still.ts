/**
 * ValorIdle accounts side by side: the one in use keeps its fight on screen, and the others show a
 * picture of their page, taken again from time to time. A page behind a picture sleeps like any hidden
 * page: the game goes on, only its drawing stops.
 */

/** Without a click, scroll or key this long, an account that is not the last one used becomes a picture. */
export const STILL_AFTER_MS = 60_000;
/** A page just loaded, or just left by a job of the hub, stays live this long. */
export const STILL_LOAD_MS = 45_000;
/**
 * Each picture is taken again this often. Not less: the page has to be shown for it, and each time
 * ValorIdle is shown and hidden it calls its server, at times with its whole save. A sleeping page would give a
 * picture without that, but with the stage and the gold of when it fell asleep.
 */
export const STILL_REFRESH_MS = 5 * 60_000;
/** After a picture that did not come out, the page stays live this long. */
export const STILL_RETRY_MS = 30_000;
/** How often the panels are looked at; at most one picture is taken each time. */
export const STILL_TICK_MS = 5_000;

export interface StillPanel {
  id: string;
  /** Last click, scroll or key; 0 when never. */
  inputAt: number;
  /** Nothing may cover or hide the page before this time. */
  liveUntil: number;
  /** Loading, crashed, with an error or a window of its own open, or under a job of the hub. */
  busy: boolean;
  /** When its picture was taken; null while it is live. */
  stillAt: number | null;
}

/** The account in use: the last one touched, or the first when none was. */
export function panelInUse(panels: readonly StillPanel[]): string | null {
  let best: StillPanel | undefined;
  for (const panel of panels) if (!best || panel.inputAt > best.inputAt) best = panel;
  return best?.id ?? null;
}

/** Panels that must show the live page now, and the one whose picture is due. */
export function stillPlan(enabled: boolean, panels: readonly StillPanel[], now: number): { live: string[]; take: string | null } {
  const used = panelInUse(panels);
  const may = (panel: StillPanel): boolean =>
    enabled && panels.length > 1 && panel.id !== used && !panel.busy && now >= panel.liveUntil && now - panel.inputAt >= STILL_AFTER_MS;
  const due = panels
    .filter((panel) => may(panel) && (panel.stillAt === null || now - panel.stillAt >= STILL_REFRESH_MS))
    .sort((a, b) => (a.stillAt ?? 0) - (b.stillAt ?? 0));
  return { live: panels.filter((panel) => panel.stillAt !== null && !may(panel)).map(({ id }) => id), take: due[0]?.id ?? null };
}
