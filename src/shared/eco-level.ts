/**
 * Two levels of economy. Eco: the accounts' numbers take the place of the games, which sleep and keep
 * running, and PokeIdle uses its own "ULTRA Economia". Ultra Eco: Eco in every game and a slower pace for everything.
 */
export type EcoLevel = 'off' | 'eco' | 'ultra';

/** Games with the numbers view. */
export const ECO_GAME_IDS: readonly string[] = ['pokeidle', 'valoridle'];

interface EcoConfig {
  activeGameId: string;
  games: ReadonlyArray<{ id: string }>;
  summaryGameIds?: string[];
  ultraEco?: boolean;
}

/** The settings after choosing a level in the game on screen. */
export function withEcoLevel<T extends EcoConfig>(config: T, level: EcoLevel): T {
  const ids = new Set(config.summaryGameIds ?? []);
  // Ultra Eco covers every game, so leaving it for the games uncovers every one.
  if (level === 'off' && config.ultraEco) for (const id of ECO_GAME_IDS) ids.delete(id);
  else if (level === 'off') ids.delete(config.activeGameId);
  else if (level === 'eco') ids.add(config.activeGameId);
  else for (const { id } of config.games) if (ECO_GAME_IDS.includes(id)) ids.add(id);
  return { ...config, summaryGameIds: [...ids], ultraEco: level === 'ultra' ? true : undefined };
}

/** The choice has to last this long before a PokeIdle page is loaded again to turn its ULTRA on. */
export const ULTRA_SETTLE_MS = 2 * 60_000;
/** Giving the normal look back is what the person is waiting for: only long enough to ignore a passing click. */
export const ULTRA_BACK_MS = 2_000;

/**
 * What to do with an account's ULTRA. `before` is what it had when the hub turned it on (undefined:
 * the hub did not touch it). Once turned on it is not insisted on: a player who leaves it is respected.
 */
export function ultraStep(page: { want: boolean; sinceMs: number; before: boolean | undefined }): 'on' | 'off' | null {
  if (page.sinceMs < (page.want ? ULTRA_SETTLE_MS : ULTRA_BACK_MS)) return null;
  if (page.want) return page.before === undefined ? 'on' : null;
  return page.before === undefined ? null : 'off';
}

/**
 * Whether an account should be in the game's ULTRA now. Whoever asked to see the games gets their normal
 * look: ULTRA is for accounts nobody is looking at.
 */
export function wantsUltra(now: { ultraEco: boolean; windowHidden: boolean; numbersOnly: boolean; openAlone: boolean }): boolean {
  return (now.ultraEco && now.windowHidden) || (now.numbersOnly && !now.openAlone);
}

/**
 * Runs in the page. Writes the game's own preference, which it reads when the account connects.
 * Returns how it was, and whether it changed.
 */
export function writeUltra(storage: Storage, key: string, step: 'on' | 'off', before: boolean): { was: boolean; changed: boolean } {
  const was = storage.getItem(key) === '1';
  const next = step === 'on' ? true : was && before;
  if (next !== was) storage.setItem(key, next ? '1' : '0');
  return { was, changed: next !== was };
}

/** Only makes the game's own human check visible over its ULTRA screen; answering it is up to the person. */
export const ULTRA_SHOWS_HUMAN_CHECK =
  'html.modo-ultra body > #desafio-humano#desafio-humano { display: flex !important; align-items: center; justify-content: center; z-index: 99999; }';
