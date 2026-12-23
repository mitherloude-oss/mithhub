import type { WebContents } from 'electron';
import { readDataFile, writeDataFile } from '../config/safe-file';
import { gameSaveRule } from '../shared/game-saves';
import { VALOR_GAME_ID } from '../shared/summary';
import {
  parseValorScreen,
  rememberValorScreen,
  switchValorScreen,
  valorLightWant,
  type ValorLightMode,
  type ValorScreen,
} from '../shared/valoridle-light';

const RETRY_MS = 10_000;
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
 * makes in the game afterwards stays. Night mode also turns on the game's reduced motion, on every
 * panel, and gives it back when it ends.
 */
export class ValorLight {
  private readonly timer: NodeJS.Timeout;
  /** How each account was before, kept on disk: the game saves its settings with the account. */
  private readonly before = new Map<string, ValorScreen>();
  private readonly done = new WeakMap<WebContents, ValorLightMode>();
  private readonly watched = new WeakSet<WebContents>();
  private readonly busy = new Set<string>();
  private night = false;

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

  /** What is not on the disk (full, for example) is tried again at the next look, or our own choice would pass for the player's. */
  private unsaved = false;

  private save(): void {
    try {
      writeDataFile(this.file, JSON.stringify(Object.fromEntries(this.before)));
      this.unsaved = false;
    } catch {
      this.unsaved = true;
    }
  }

  /** Night mode; it follows the "light fight" option, so an account where it is off stays untouched. */
  setNight(on: boolean): void {
    if (this.night === on) return;
    this.night = on;
    this.sync();
  }

  sync(): void {
    if (this.unsaved) this.save();
    const enabled = this.enabled();
    if (!enabled && this.before.size === 0) return;
    for (const panel of this.panels()) {
      if (panel.contents.isDestroyed() || this.busy.has(panel.profileId)) continue;
      const want = valorLightWant({
        enabled,
        night: this.night,
        alone: panel.alone,
        done: this.done.get(panel.contents),
        saved: this.before.get(panel.profileId),
      });
      if (want) void this.change(panel, want);
    }
  }

  private async change({ profileId, contents }: ValorPanel, want: ValorLightMode): Promise<void> {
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
      const back = this.before.get(profileId) ?? null;
      const code = `(${switchValorScreen.toString()})(document, localStorage, ${JSON.stringify(rule.keyPattern)}, ${JSON.stringify(back)}, ${JSON.stringify(want)})`;
      // A slow page changes anyway: its answer is waited for to the end, or the next try would take the
      // economy for the choice of the player. A page that closes or loads again ends the wait.
      let gone: () => void = () => {};
      const lost = new Promise<null>((resolve) => {
        gone = () => resolve(null);
        contents.once('destroyed', gone);
        contents.once('did-start-loading', gone);
      });
      const was = parseValorScreen(await Promise.race([contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code }]), lost]));
      if (!contents.isDestroyed()) {
        contents.off('destroyed', gone);
        contents.off('did-start-loading', gone);
      }
      if (!was) return;
      this.done.set(contents, want);
      const keep = rememberValorScreen(this.before.get(profileId), was, want);
      if (keep) this.before.set(profileId, keep);
      else this.before.delete(profileId);
      this.save();
    } catch {
      // Only an economy: tried again later.
    } finally {
      this.busy.delete(profileId);
    }
  }
}
