import type { WebContents } from 'electron';
import { readDataFile, writeDataFile } from '../config/safe-file';
import { ultraStep, writeUltra } from '../shared/eco-level';
import { POKEIDLE_ULTRA_KEY, POKEIDLE_WAITS_SELECTOR } from '../shared/pokeidle';

const ISOLATED_WORLD_ID = 1002;
const ANSWER_MS = 4_000;

/**
 * Eco and Ultra Eco in PokeIdle: the game's own "ULTRA Economia" preference, written once per account and
 * given back when they end. The game reads it when it connects, so the page is loaded again,
 * one account at a time and only when the caller says it is safe.
 */
export class PokeIdleUltra {
  /** What each account had before, kept on disk. */
  private readonly before = new Map<string, boolean>();
  /** By account, what is wanted now and since when. */
  private readonly wanted = new Map<string, { on: boolean; since: number }>();
  private busy = false;
  /** Asked and not answered yet. Asking again would read our own choice as the player's. */
  private readonly asked = new Set<string>();
  /** The preference changed and the page was not loaded again yet: a late answer, or an account that was not free. */
  private readonly owed = new Set<string>();

  constructor(private readonly file: string) {
    const saved = readDataFile(file);
    if (saved && typeof saved === 'object') {
      for (const [id, value] of Object.entries(saved)) if (typeof value === 'boolean') this.before.set(id, value);
    }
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

  private sinceMs(profileId: string, on: boolean): number {
    const now = Date.now();
    let choice = this.wanted.get(profileId);
    if (choice?.on !== on) this.wanted.set(profileId, (choice = { on, since: now }));
    return now - choice.since;
  }

  /** The first account of `pages` that needs a change gets it. Returns the account to load again, or null. */
  async step(pages: ReadonlyArray<{ profileId: string; contents: WebContents; want: boolean; free: boolean }>): Promise<string | null> {
    if (this.busy) return null;
    this.busy = true;
    if (this.unsaved) this.save();
    try {
      for (const { profileId, contents, want, free } of pages) {
        const step = ultraStep({ want, sinceMs: this.sinceMs(profileId, want), before: this.before.get(profileId) });
        const owed = this.owed.has(profileId) && want === this.before.has(profileId);
        if ((!step && !owed) || !free || this.asked.has(profileId) || contents.isDestroyed() || contents.isLoadingMainFrame() || contents.isCrashed()) continue;
        if (!/^https:\/\/([a-z0-9-]+\.)*pokeidle\.io\//i.test(contents.getURL())) continue;
        if (owed) {
          this.owed.delete(profileId);
          return profileId;
        }
        const code = `document.querySelector(${JSON.stringify(POKEIDLE_WAITS_SELECTOR)}) ? null : (${writeUltra.toString()})(localStorage, ${JSON.stringify(POKEIDLE_ULTRA_KEY)}, ${JSON.stringify(step)}, ${this.before.get(profileId) === true})`;
        this.asked.add(profileId);
        this.owed.delete(profileId);
        // Kept even when it comes too late for this round.
        const answer = contents
          .executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code }])
          .catch(() => null)
          .then((given: { was?: unknown; changed?: unknown } | null) => {
            this.asked.delete(profileId);
            if (!given || typeof given.was !== 'boolean') return;
            if (given.changed === true) this.owed.add(profileId);
            if (step === 'on') this.before.set(profileId, given.was);
            else this.before.delete(profileId);
            this.save();
          })
          .catch(() => undefined);
        await Promise.race([answer, new Promise<void>((resolve) => setTimeout(resolve, ANSWER_MS))]);
        if (this.owed.delete(profileId)) return profileId;
      }
      return null;
    } finally {
      this.busy = false;
    }
  }
}
