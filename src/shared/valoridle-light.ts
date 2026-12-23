/** What the account had before the hub made its fight light, to give it back later. */
export interface ValorScreen {
  eco: boolean;
  gfx: string;
  /** The game's "Reduce motion", kept only while night mode changed it. Older files have none. */
  rm?: boolean;
}

/** light: accounts side by side; night: light plus reduced motion; full: what the account had. */
export type ValorLightMode = 'light' | 'night' | 'full';

const GFX = ['auto', 'alta', 'media', 'baixa'];

export function parseValorScreen(raw: unknown): ValorScreen | null {
  if (!raw || typeof raw !== 'object') return null;
  const { eco, gfx, rm } = raw as Record<string, unknown>;
  if (typeof eco !== 'boolean' || typeof gfx !== 'string' || !GFX.includes(gfx)) return null;
  return typeof rm === 'boolean' ? { eco, gfx, rm } : { eco, gfx };
}

/**
 * Runs inside the game page. Uses only the game's own settings, "Modo economia", "Qualidade gráfica"
 * and, at night, "Reduzir movimento": the fight goes on the same and only its drawing changes. Returns
 * how they were, or null when the game has not started yet. `back` gives back what was there, leaving
 * alone what the player changed meanwhile. Without `mode`, `back` alone picks light (null) or full.
 */
export function switchValorScreen(
  doc: Document,
  storage: Storage,
  keyPattern: string,
  back: ValorScreen | null,
  mode?: ValorLightMode,
): ValorScreen | null {
  if (!doc.getElementById('hudEco') || doc.getElementById('title')) return null;
  const pattern = new RegExp(keyPattern);
  let set: Record<string, unknown> | null = null;
  let newest = -1;
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key === null || !pattern.test(key)) continue;
    try {
      const save = JSON.parse(storage.getItem(key) ?? 'null') as { savedAt?: number; set?: Record<string, unknown> } | null;
      if (save && (save.savedAt ?? 0) > newest) {
        newest = save.savedAt ?? 0;
        set = save.set ?? {};
      }
    } catch {
      // Not a save.
    }
  }
  if (!set) return null;
  const target = mode ?? (back ? 'full' : 'light');
  const restore = target === 'full' ? back : null;
  // The class shows the motion in use: the game follows the system's choice while the account has none.
  const withRm = target === 'night' || back?.rm !== undefined;
  const now: ValorScreen = { eco: doc.body.classList.contains('eco'), gfx: typeof set.gfx === 'string' ? set.gfx : 'auto' };
  if (withRm) now.rm = doc.body.classList.contains('rm');
  const change = (name: string, value: string, checked: boolean): void => {
    const field = doc.createElement('input');
    field.type = 'checkbox';
    field.style.display = 'none';
    field.dataset.chg = name;
    field.value = value;
    field.checked = checked;
    doc.body.appendChild(field);
    field.dispatchEvent(new Event('change', { bubbles: true }));
    field.remove();
  };
  const gfx = target !== 'full' ? 'baixa' : restore ? (now.gfx === 'baixa' ? restore.gfx : now.gfx) : now.gfx;
  const eco = target !== 'full' ? true : restore ? now.eco && restore.eco : now.eco;
  if (gfx !== now.gfx) change('gfx', gfx, false);
  if (eco !== now.eco) change('eco', 'on', eco);
  if (now.rm !== undefined) {
    const rm = target === 'night' ? true : back?.rm !== undefined && now.rm ? back.rm : now.rm;
    if (rm !== now.rm) change('rm', 'on', rm);
  }
  return now;
}

/**
 * Which change a ValorIdle panel needs, or null. `alone` is null while the panel is hidden. Night mode
 * also reaches hidden panels, and a panel left with reduced motion gets it back even while hidden.
 */
export function valorLightWant(panel: {
  enabled: boolean;
  night: boolean;
  alone: boolean | null;
  done: ValorLightMode | undefined;
  saved: ValorScreen | undefined;
}): ValorLightMode | null {
  const { enabled, night, alone, done, saved } = panel;
  const nightLeft = done === 'night' || saved?.rm !== undefined;
  if (enabled && !night && alone === null && !nightLeft) return null;
  const want: ValorLightMode = enabled && night ? 'night' : enabled && alone !== true ? 'light' : 'full';
  if (done === want || (want === 'full' && !saved)) return null;
  return want;
}

/**
 * What to keep on disk after a change, from what was kept and how the page was just before it; null
 * forgets the account. Light keeps the economy and the graphics; night adds the motion it found;
 * leaving night drops the motion it gave back.
 */
export function rememberValorScreen(saved: ValorScreen | undefined, was: ValorScreen, want: ValorLightMode): ValorScreen | null {
  if (want === 'full') return null;
  if (!saved) return want === 'night' ? { eco: was.eco, gfx: was.gfx, rm: was.rm ?? false } : { eco: was.eco, gfx: was.gfx };
  if (want === 'night' && saved.rm === undefined) return { ...saved, rm: was.rm ?? false };
  if (want === 'light' && saved.rm !== undefined) return { eco: saved.eco, gfx: saved.gfx };
  return saved;
}
