import type { WebContents } from 'electron';
import { readDataFile, writeDataFile } from '../config/safe-file';
import { gameSaveRule } from '../shared/game-saves';
import { VALOR_GAME_ID } from '../shared/summary';
import { parseValorScreen, switchValorScreen, type ValorScreen } from '../shared/valoridle-light';

const RETRY_MS = 10_000;
const ANSWER_MS = 5_000;
const ISOLATED_WORLD_ID = 1003;

/** One ValorIdle panel; `alone` is null while the panel is hidden, when nothing needs to change. */
export interface ValorPanel {
  profileId: string;
  contents: WebContents;
  alone: boolean | null;
}

/**
 * Optional: ValorIdle accounts side by side use the game's own economy mode, and the fight is drawn
 * again when one account takes the whole screen. Each change is made once, so a choice the player
 * makes in the game afterwards stays.
 */
export class ValorLight {
  private readonly timer: NodeJS.Timeout;
  /** How each account was before, kept on disk: the game saves its settings with the account. */
  private readonly before = new Map<string, ValorScreen>();
  private readonly done = new WeakMap<WebContents, 'light' | 'full'>();
  private readonly watched = new WeakSet<WebContents>();
  private readonly busy = new Set<string>();

  constructor(
    private readonly file: string,
    private readonly enabled: () => boolean,
    private readonly panels: () => ValorPanel[],
  ) {
    const saved = readDataFile(file);
    if (saved && typeof saved === 'object') {
      for (const [id, raw] of Object.entries(saved)) {
        const screen = parseValorScreen(raw);
        if (screen) this.before.set(id, screen);
      }
    }
    this.timer = setInterval(() => this.sync(), RETRY_MS);
  }

  dispose(): void {
    clearInterval(this.timer);
  }

  sync(): void {
    const enabled = this.enabled();
    if (!enabled && this.before.size === 0) return;
    for (const panel of this.panels()) {
      if (panel.contents.isDestroyed() || this.busy.has(panel.profileId)) continue;
      if (enabled && panel.alone === null) continue;
      const want = enabled && panel.alone === false ? 'light' : 'full';
      if (this.done.get(panel.contents) === want || (want === 'full' && !this.before.has(panel.profileId))) continue;
      void this.change(panel, want);
    }
  }

  private async change({ profileId, contents }: ValorPanel, want: 'light' | 'full'): Promise<void> {
    const rule = gameSaveRule(VALOR_GAME_ID, contents.getURL());
    if (!rule || contents.isLoadingMainFrame() || contents.isCrashed()) return;
    if (!this.watched.has(contents)) {
      this.watched.add(contents);
      contents.on('did-start-navigation', (event) => {
        if (event.isMainFrame && !event.isSameDocument) this.done.delete(contents);
      });
    }
    this.busy.add(profileId);
    try {
      const back = want === 'full' ? (this.before.get(profileId) ?? null) : null;
      const code = `(${switchValorScreen.toString()})(document, localStorage, ${JSON.stringify(rule.keyPattern)}, ${JSON.stringify(back)})`;
      const was = parseValorScreen(
        await Promise.race([
          contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code }]),
          new Promise((resolve) => setTimeout(resolve, ANSWER_MS, null)),
        ]),
      );
      if (!was) return;
      this.done.set(contents, want);
      if (want === 'full') this.before.delete(profileId);
      else if (!this.before.has(profileId)) this.before.set(profileId, was);
      writeDataFile(this.file, JSON.stringify(Object.fromEntries(this.before)));
    } catch {
      // Only an economy: tried again later.
    } finally {
      this.busy.delete(profileId);
    }
  }
}
