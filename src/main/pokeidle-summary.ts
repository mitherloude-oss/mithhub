import type { WebContents } from 'electron';
import { readDataFile, writeDataFile } from '../config/safe-file';
import {
  createPokeIdleTracker,
  ingestPokeIdleFrame,
  ingestPokeIdleStorage,
  POKEIDLE_LOGIN_SELECTOR,
  POKEIDLE_SESSION_KEY_PREFIX,
  POKEIDLE_ULTRA_KEY,
  normalizePaces,
  summarizePokeIdleTracker,
  updateBestHunts,
  type PokeIdleProfileSummary,
  type PokeIdleSummarySnapshot,
  type PokeIdleTracker,
} from '../shared/pokeidle';
import type { BestHuntReport, HuntPace, SpeciesTable } from '../shared/pokeidle-hunts';
import { SPECIES_JSON } from '../shared/pokeidle-species-data';

const POLL_INTERVAL_MS = 5_000;
/** Night mode: the pages are read less often; the hunt itself is read from the game's messages. */
const NIGHT_POLL_INTERVAL_MS = 15_000;
/** A page that does not answer within this is skipped until the next read. */
const READ_TIMEOUT_MS = 4_000;
const SAVE_PACES_MS = 60_000;
const ISOLATED_WORLD_ID = 1002;

/** Reads only the hunt-session counters and the economy switch; login tokens in localStorage are never touched. */
const READ_SESSIONS_SCRIPT = `(() => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key === ${JSON.stringify(POKEIDLE_ULTRA_KEY)} || key.startsWith(${JSON.stringify(POKEIDLE_SESSION_KEY_PREFIX)}))) {
      out[key] = localStorage.getItem(key);
    }
  }
  return out;
})()`;

function isPokeIdlePage(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'pokeidle.io' || host.endsWith('.pokeidle.io');
  } catch {
    return false;
  }
}

/** Passive, read-only tracker of the PokeIdle panels already open in the hub. */
export class PokeIdleSummaryManager {
  private readonly entries = new Map<string, { contents: WebContents; tracker: PokeIdleTracker }>();
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private disposed = false;
  private night = false;
  private readonly species = JSON.parse(SPECIES_JSON) as SpeciesTable;
  /** Measured kills per hour, by nick and hunt. */
  private readonly paces: Record<string, Record<string, HuntPace>>;
  private pacesDirty = false;
  private pacesSavedAt = 0;

  constructor(
    private readonly isVisible: () => boolean,
    private readonly onStateChange: () => void,
    private readonly pacesFile: string,
  ) {
    this.paces = this.loadPaces();
  }

  get snapshot(): PokeIdleSummarySnapshot {
    const now = Date.now();
    const profiles: PokeIdleSummarySnapshot['profiles'] = {};
    for (const [profileId, { tracker }] of this.entries) {
      profiles[profileId] = summarizePokeIdleTracker(tracker, now);
    }
    return { profiles };
  }

  /** One account only: what Auto XP asks for many times a minute. */
  account(profileId: string): PokeIdleProfileSummary | undefined {
    const entry = this.entries.get(profileId);
    return entry ? summarizePokeIdleTracker(entry.tracker, Date.now()) : undefined;
  }

  /** The page waits for a person: the human check, the login, or "Jogar aqui" with the account open in another place. */
  waitsForPerson(profileId: string): boolean {
    const tracker = this.entries.get(profileId)?.tracker;
    return tracker?.humanCheck === true || tracker?.sessionTaken === true || tracker?.loginShown === true;
  }

  /** Night mode reads the pages every 15 s instead of 5 s; Auto XP keeps its own pace. */
  setNight(on: boolean): void {
    if (this.night === on) return;
    this.night = on;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.startTimer();
    }
  }

  /** Every hunt the account can enter, or null before the game sent its maps. */
  ranking(profileId: string): BestHuntReport | null {
    return this.entries.get(profileId)?.tracker.bestHunts ?? null;
  }

  /** Call after the live-discovery observer, which owns enabling the debugger Network domain. */
  observe(profileId: string, contents: WebContents): void {
    if (this.disposed || contents.isDestroyed()) return;
    const tracker = createPokeIdleTracker(profileId);
    this.entries.set(profileId, { contents, tracker });

    const onMessage = (
      _event: Electron.Event,
      method: string,
      params: Record<string, unknown>,
    ): void => {
      if (method !== 'Network.webSocketFrameReceived') return;
      const payload = (params.response as { payloadData?: unknown } | undefined)?.payloadData;
      if (typeof payload === 'string') ingestPokeIdleFrame(tracker, payload);
    };
    contents.debugger.on('message', onMessage);
    contents.once('destroyed', () => {
      if (this.entries.get(profileId)?.contents === contents) this.entries.delete(profileId);
    });

    if (!this.timer) this.startTimer();
  }

  private startTimer(): void {
    if (this.disposed) return;
    this.timer = setInterval(() => void this.poll(), this.night ? NIGHT_POLL_INTERVAL_MS : POLL_INTERVAL_MS);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.savePaces();
    this.entries.clear();
  }

  private loadPaces(): Record<string, Record<string, HuntPace>> {
    try {
      return normalizePaces(readDataFile(this.pacesFile));
    } catch {
      return {};
    }
  }

  private savePaces(): void {
    if (!this.pacesDirty) return;
    try {
      writeDataFile(this.pacesFile, JSON.stringify(this.paces));
      this.pacesDirty = false;
    } catch (err) {
      console.error('Failed to save PokeIdle paces:', err);
    }
    this.pacesSavedAt = Date.now();
  }

  private refreshBestHunts(tracker: PokeIdleTracker): void {
    const nick = tracker.storedNick ?? tracker.profileId;
    if (updateBestHunts(tracker, this.species, (this.paces[nick] ??= {}), Date.now())) this.pacesDirty = true;
  }

  private async poll(): Promise<void> {
    if (this.polling || this.disposed || this.entries.size === 0) return;
    this.polling = true;
    try {
      await Promise.allSettled(
        [...this.entries.values()].map(async ({ contents, tracker }) => {
          if (contents.isDestroyed() || contents.isLoadingMainFrame() || contents.isCrashed()) return;
          if (!isPokeIdlePage(contents.getURL())) return;
          const raw: unknown = await Promise.race([
            contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [
              { code: `[${READ_SESSIONS_SCRIPT}, Boolean(document.querySelector('#desafio-humano')), Boolean(document.querySelector('#sessao-tomada:not(.hidden)')), Boolean(document.querySelector('${POKEIDLE_LOGIN_SELECTOR}'))]` },
            ]),
            new Promise((resolve) => setTimeout(resolve, READ_TIMEOUT_MS, null)),
          ]);
          if (Array.isArray(raw)) {
            tracker.humanCheck = raw[1] === true;
            tracker.sessionTaken = raw[2] === true;
            tracker.loginShown = raw[3] === true;
            ingestPokeIdleStorage(tracker, raw[0] as Record<string, string>);
          }
          this.refreshBestHunts(tracker);
        }),
      );
    } finally {
      this.polling = false;
    }
    if (Date.now() - this.pacesSavedAt >= SAVE_PACES_MS) this.savePaces();
    if (!this.disposed && this.isVisible()) this.onStateChange();
  }
}
