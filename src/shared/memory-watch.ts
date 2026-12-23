/**
 * Memory guard: game pages open for hours keep growing. The hub reloads one page at a time, never the
 * same account twice in RELOAD_AGAIN_MS, and only when the game says it is safe (PokeIdle: nobody
 * playing and no map move or rescue going on; ValorIdle: just saved, no fight, nobody playing and
 * nothing of the hub going on).
 */

/** The same account is not reloaded again before this. */
export const RELOAD_AGAIN_MS = 30 * 60_000;
/** A page touched by the person in this time is not reloaded. */
export const RELOAD_HANDS_OFF_MS = 2 * 60_000;
/** Games the guard looks after. */
export const HEAVY_GAME_IDS = ['pokeidle', 'valoridle'] as const;

export interface PageProcess {
  gameId: string;
  profileId: string;
  pid: number;
}

/** Key of an account of a game: the same profile may play several games. */
export function pageKey(gameId: string, profileId: string): string {
  return `${gameId}:${profileId}`;
}

/** Accounts of `gameId` whose page is above `limitMb`, the heaviest first. `sizeMb` is by pid. */
export function pagesOverLimit(
  sizeMb: ReadonlyMap<number, number>,
  pages: readonly PageProcess[],
  gameId: string,
  limitMb: number,
): string[] {
  const size = (pid: number): number => sizeMb.get(pid) ?? 0;
  return pages
    .filter((page) => page.gameId === gameId && size(page.pid) > limitMb)
    .sort((a, b) => size(b.pid) - size(a.pid))
    .map((page) => page.profileId)
    .filter((profileId, index, list) => list.indexOf(profileId) === index);
}

/** The heavy accounts that were not reloaded in the last `againMs`, in the same order. */
export function dueForReload(
  gameId: string,
  heavy: readonly string[],
  reloadedAt: ReadonlyMap<string, number>,
  now: number,
  againMs = RELOAD_AGAIN_MS,
): string[] {
  return heavy.filter((profileId) => now - (reloadedAt.get(pageKey(gameId, profileId)) ?? -Infinity) >= againMs);
}

/** Nobody touched the page in the last `handsOffMs`, by the newest of the given input times (0: never). */
export function handsOff(now: number, inputAt: readonly number[], handsOffMs = RELOAD_HANDS_OFF_MS): boolean {
  return now - Math.max(0, ...inputAt) >= handsOffMs;
}
