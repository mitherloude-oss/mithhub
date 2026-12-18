/** Games whose save can be read from an open screen, for tools on this PC. */
export interface GameSaveRule {
  /** The panel must be on this site; anything else (a login page, for example) is refused. */
  host: string;
  /** Only this localStorage entry leaves the page: logins and tokens live in the same storage. */
  keyPattern: string;
}

const GAME_SAVES: Readonly<Record<string, GameSaveRule>> = {
  valoridle: { host: 'valoridle.com.br', keyPattern: '^valor-idle-save-v1:[^:]+$' },
};

export function gameSaveRule(gameId: string, pageUrl: string): GameSaveRule | null {
  const rule = Object.hasOwn(GAME_SAVES, gameId) ? GAME_SAVES[gameId] : undefined;
  if (!rule) return null;
  try {
    const { protocol, hostname } = new URL(pageUrl);
    return protocol === 'https:' && hostname.replace(/^www\./, '') === rule.host ? rule : null;
  } catch {
    return null;
  }
}

/** Runs inside the page: returns the save text without its key, which carries the account id. */
export function readSaveFromStorage(
  storage: Pick<Storage, 'length' | 'key' | 'getItem'>,
  keyPattern: string,
): string | null {
  const pattern = new RegExp(keyPattern);
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key !== null && pattern.test(key)) return storage.getItem(key);
  }
  return null;
}
