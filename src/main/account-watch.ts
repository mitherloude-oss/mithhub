import { goodNews, type GoodNewsInput, type GoodNewsKind, type GoodNewsMemory } from '../shared/good-news';
import { Notification, type BaseWindow } from 'electron';
import { readDataFile, writeDataFile } from '../config/safe-file';
import { shouldForwardUniversalAlert } from '../shared/discord-bridge';
import {
  accountTotals,
  addOpenTime,
  localDay,
  normalizeHistory,
  recentDays,
  recordProgress,
  type AccountTotals,
  type HistoryAccount,
  type ProgressHistory,
} from '../shared/history';
import {
  normalizeHappenings,
  recordAlerts,
  recordLiveSwitch,
  trimHappenings,
  type Happening,
  type HappeningLog,
  type HuntHappening,
} from '../shared/happenings';
import { currentHubAlerts, newHubAlerts, type HubAlert, type HubAlertInput } from '../shared/hub-alerts';

const CHECK_INTERVAL_MS = 15_000;
const SAVE_INTERVAL_MS = 60_000;
/** The same problem coming and going does not become a stream of notifications. */
const REPEAT_AFTER_MS = 10 * 60_000;
/** The screen gets the newest; the file keeps the rest. */
const HAPPENINGS_SHOWN = 60;

interface AccountWatchOptions {
  goodNewsInput: () => GoodNewsInput;
  goodNewsOn: (kind: GoodNewsKind) => boolean;
  window: BaseWindow;
  historyFile: string;
  happeningsFile: string;
  /** Map moves of the last days, kept by the Auto XP. */
  huntMoves: () => HuntHappening[];
  lastLiveSwitch: () => { at: number; fromName: string; toName: string } | null;
  read: () => HubAlertInput;
  /** Accounts with their page open and working now, as `${gameId}:${profileId}`. */
  openAccounts: () => string[];
  alertsEnabled: () => boolean;
  /** "Game · Profile", as the player named them. */
  describe: (gameId: string, profileId: string) => string;
  openAccount: (gameId: string, profileId: string) => void;
  sendDiscord: (title: string, description: string) => void;
  onStateChange: () => void;
}

/** Follows the open accounts: warns about problems and keeps the daily progress on disk. */
export class AccountWatch {
  private readonly history: ProgressHistory;
  private readonly happened: HappeningLog;
  private readonly sent = new Map<string, number>();
  private readonly timer: NodeJS.Timeout;
  private active: HubAlert[] = [];
  private dirty = false;
  private savedAt = 0;
  private checkedAt = Date.now();
  private goodMemory: GoodNewsMemory | null = null;
  /** The log of happenings has something the file does not. */
  private logDirty = false;
  /** The history only moves at each check, but the screen asks for it many times in between. */
  private shown: { day: string; recent: ProgressHistory; totals: Record<string, AccountTotals> } | null = null;

  constructor(private readonly options: AccountWatchOptions) {
    this.history = normalizeHistory(readDataFile(options.historyFile));
    this.happened = normalizeHappenings(readDataFile(options.happeningsFile), Date.now());
    this.timer = setInterval(() => this.check(), CHECK_INTERVAL_MS);
  }

  get attention(): HubAlert[] {
    return this.active.map((alert) => ({ ...alert }));
  }

  /** Newest first. */
  get happenings(): Happening[] {
    const all: Happening[] = [...this.happened.items, ...this.options.huntMoves()];
    return all.sort((a, b) => b.at - a.at).slice(0, HAPPENINGS_SHOWN).map((item) => ({ ...item }));
  }

  get recentHistory(): ProgressHistory {
    return this.forScreen().recent;
  }

  get totals(): Record<string, AccountTotals> {
    return this.forScreen().totals;
  }

  private forScreen(): NonNullable<AccountWatch['shown']> {
    const now = Date.now();
    const day = localDay(now);
    if (this.shown?.day !== day) this.shown = { day, recent: this.recentOf(now), totals: accountTotals(this.history, now) };
    return this.shown;
  }

  private recentOf(now: number): ProgressHistory {
    const shown = new Set(recentDays(now));
    return Object.fromEntries(
      Object.entries(this.history).map(([key, account]): [string, HistoryAccount] => [
        key,
        {
          ...account,
          days: Object.fromEntries(Object.entries(account.days).filter(([day]) => shown.has(day))),
        },
      ]),
    );
  }

  dispose(): void {
    clearInterval(this.timer);
    this.save();
  }

  /** Accounts seen hunting since the hub opened. */
  private readonly hunted = new Set<string>();

  private check(): void {
    const now = Date.now();
    this.good();
    this.shown = null;
    const read = this.options.read();
    for (const [profileId, account] of Object.entries(read.pokeidle)) if (account.status === 'hunting') this.hunted.add(profileId);
    const input = { ...read, huntedSinceStart: [...this.hunted] };
    this.record(input, now);
    // A longer gap means the PC was asleep: that time was not played.
    const elapsed = Math.min(Math.max(0, now - this.checkedAt), CHECK_INTERVAL_MS * 2);
    this.checkedAt = now;
    for (const key of this.options.openAccounts()) {
      const [gameId, profileId] = key.split(':');
      addOpenTime(this.history, key, elapsed, gameId === 'pokeidle' ? read.pokeidle[profileId]?.status === 'hunting' : null, now);
      this.dirty = true;
    }
    const previous = new Set(this.active.map((alert) => alert.key));
    const current = currentHubAlerts(input, now);
    const fresh = newHubAlerts(previous, current);
    const logged = recordAlerts(this.happened, current, now);
    const switched = recordLiveSwitch(this.happened, this.options.lastLiveSwitch());
    if (logged || switched) trimHappenings(this.happened, now);
    // While a problem lasts, the time of the last save tells when it was last seen.
    if (logged || switched || current.length > 0) this.logDirty = true;
    const changed = logged || switched || fresh.length > 0 || current.length !== this.active.length;
    this.active = current;
    if (changed || this.logDirty) this.dirty = true;
    if (now - this.savedAt >= SAVE_INTERVAL_MS) this.save();
    if (this.options.alertsEnabled()) {
      for (const alert of fresh) {
        if (shouldForwardUniversalAlert(this.sent, alert.key, now, REPEAT_AFTER_MS)) this.notify(alert);
      }
    }
    if (changed) this.options.onStateChange();
  }

  /** Good things since the last check: one notification each, as each kind is turned on. */
  private good(): void {
    const { news, memory } = goodNews(this.goodMemory, this.options.goodNewsInput());
    this.goodMemory = memory;
    for (const item of news) if (this.options.goodNewsOn(item.kind)) this.notify({ key: `good:${item.kind}`, gameId: item.gameId, profileId: item.profileId, message: item.message });
  }

  private notify(alert: HubAlert): void {
    const title = this.options.describe(alert.gameId, alert.profileId);
    this.options.sendDiscord(title, alert.message);
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title, body: alert.message });
    notification.on('click', () => {
      const { window } = this.options;
      if (window.isDestroyed()) return;
      if (!window.isVisible()) window.show();
      if (window.isMinimized()) window.restore();
      window.focus();
      this.options.openAccount(alert.gameId, alert.profileId);
    });
    notification.show();
  }

  private record(input: HubAlertInput, now: number): void {
    for (const [profileId, { nick, session }] of Object.entries(input.pokeidle)) {
      if (!nick || !session) continue;
      const { trainerXp, gold, captures, pokemonXp, shiniesSeen, shiniesCaught } = session;
      const counters = { trainerXp, gold, captures, pokemonXp, shiniesSeen, shiniesCaught, rareDrops: session.drops.reduce((sum, drop) => sum + drop.count, 0) };
      this.dirty = recordProgress(this.history, `pokeidle:${profileId}`, nick.toLowerCase(), counters, now) || this.dirty;
    }
    for (const [profileId, save] of Object.entries(input.valoridle)) {
      const counters = { heroXp: Math.round(save.totalXp) };
      this.dirty = recordProgress(this.history, `valoridle:${profileId}`, '', counters, now) || this.dirty;
    }
  }

  private save(): void {
    if (!this.dirty) return;
    try {
      const now = Date.now();
      writeDataFile(this.options.historyFile, JSON.stringify(this.history));
      if (this.logDirty) {
        this.happened.savedAt = now;
        writeDataFile(this.options.happeningsFile, JSON.stringify(this.happened));
        this.logDirty = false;
      }
      this.dirty = false;
      this.savedAt = now;
    } catch {
      // Tried again at the next check.
    }
  }
}
