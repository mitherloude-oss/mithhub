/** What the account had before the hub made its fight light, to give it back later. */
export interface ValorScreen {
  eco: boolean;
  gfx: string;
}

const GFX = ['auto', 'alta', 'media', 'baixa'];

export function parseValorScreen(raw: unknown): ValorScreen | null {
  if (!raw || typeof raw !== 'object') return null;
  const { eco, gfx } = raw as Record<string, unknown>;
  return typeof eco === 'boolean' && typeof gfx === 'string' && GFX.includes(gfx) ? { eco, gfx } : null;
}

/**
 * Runs inside the game page. Uses only the game's own settings, "Modo economia" and "Qualidade gráfica":
 * the fight goes on the same and only its drawing changes. Returns how they were, or null when the game
 * has not started yet. `back` gives back what was there, leaving alone what the player changed meanwhile.
 */
export function switchValorScreen(doc: Document, storage: Storage, keyPattern: string, back: ValorScreen | null): ValorScreen | null {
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
  const now = { eco: doc.body.classList.contains('eco'), gfx: typeof set.gfx === 'string' ? set.gfx : 'auto' };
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
  const gfx = back ? (now.gfx === 'baixa' ? back.gfx : now.gfx) : 'baixa';
  const eco = back ? now.eco && back.eco : true;
  if (gfx !== now.gfx) change('gfx', gfx, false);
  if (eco !== now.eco) change('eco', 'on', eco);
  return now;
}
