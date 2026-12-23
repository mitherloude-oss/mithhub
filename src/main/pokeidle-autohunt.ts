import { readDataFile, writeDataFile } from '../config/safe-file';
import type { PokeIdleProfileSummary } from '../shared/pokeidle';
import {
  AUTO_HUNT_HANDS_OFF_MS,
  AUTO_HUNT_REFUSED_MS,
  appendAutoHuntLog,
  decideAutoHunt,
  FALLS_MAX,
  FALLS_WINDOW_MS,
  huntShortcutUrl,
  leaveFightCost,
  newAutoHuntMemory,
  normalizeAutoHuntSaved,
  noteMoment,
  observeHunt,
  reloadWait,
  RESCUE_EXPIRE_MS,
  RESCUE_MAX_TRIES,
  rescueWait,
  settleMoment,
  settleSwap,
  startSwap,
  type AutoHuntEntry,
  type AutoHuntMemory,
  type AutoHuntSaved,
  type AutoHuntStatus,
  type AutoHuntStep,
} from '../shared/pokeidle-autohunt';
import type { AppConfig } from '../shared/types';

const RESCUE_LATER_MS = 60 * 60_000;
const TICK_MS = 15_000;
const GAME_ID = 'pokeidle';
const LEAVE_LIMIT_MS = 30_000;
const HEAL_MS = 3_000;
/** The page loads, logs in and asks for the hunt: past this it is asked again. */
const ARRIVE_LIMIT_MS = 25_000;
const GO_TRIES = 3;
const PRESS_AGAIN_MS = 12_000;
const HEAL_LIMIT_MS = 15_000;
/** Longer than for a move: whoever is using an account in the city may want to be there. */
const RESCUE_HANDS_OFF_MS = 5 * 60_000;
/** Opening the hub is the player's moment: a rescue from before waits this long. */
const RESCUE_BOOT_MS = 5 * 60_000;
/** Still in the old hunt after this: the game never took the account out of it. */
const RESCUE_FORGET_MS = 3 * 60_000;
const STRANDED_MS = 10 * 60_000;
/** A click this close to leaving the hunt means the player left it on purpose. */
const ON_PURPOSE_MS = 2 * 60_000;
/** Hunting for this long after a reload means it worked, so the next stop starts counting again. */
const RELOAD_WORKED_MS = 10 * 60_000;
const LOOK_MS = 1_500;
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 'blocked': another dialog is open; 'human': the game wants a person; 'lost': the page did not answer. */
export type GameStepResult = 'pressed' | 'blocked' | 'human' | 'lost' | 'unknown';

interface AutoHuntDeps {
  file: string;
  config: () => AppConfig;
  account: (profileId: string) => PokeIdleProfileSummary | undefined;
  /** When the player last clicked or typed in the account's page. */
  lastInputAt: (profileId: string) => number;
  /** Presses the game's own buttons: "Desistir do Combate" and its confirmation, or "Curar equipe". */
  press: (profileId: string, step: 'leave' | 'heal') => Promise<GameStepResult>;
  /** Loads the address in the account's page; false when the page is not open. */
  navigate: (profileId: string, url: string) => boolean;
  /** Loads the account's page again; does nothing when it is not open. */
  reload: (profileId: string) => void;
  /** The move is over: a later reload of the page must not repeat it. */
  forgetShortcut: (profileId: string) => void;
  /** Saves Auto XP off for the account (after repeated failures). */
  turnOff: (profileId: string) => void;
  onChange: () => void;
  /** False while the PC has no connection: nothing is tried then, so no try is wasted. */
  online?: () => boolean;
}

/** Runs the automatic map for the PokeIdle accounts that have it on. */
export class AutoHuntEngine {
  private readonly memory = new Map<string, AutoHuntMemory>();
  private readonly saved: AutoHuntSaved;
  private readonly startedAt = new Map<string, number>();
  private readonly statuses = new Map<string, AutoHuntStatus>();
  private readonly gaveUp = new Set<string>();
  private readonly steps = new Map<string, AutoHuntStep>();
  /** Accounts with a move or a rescue running, from its start to its end. */
  private readonly running = new Set<string>();
  /** Moves whose tries all ended without the game taking the account to the hunt. */
  private readonly over = new Map<string, true | 'held'>();
  /** Last hunt each account was seen in, to know where one that fell in the city came from. */
  private readonly lastHunt = new Map<string, { slug: string; nick: string }>();
  private readonly falls = new Map<string, number[]>();
  private readonly tooStrong = new Set<string>();
  private readonly stops = new Map<string, { since: number | null; tries: number; huntingSince: number | null }>();
  private disposed = false;
  private readonly timer: NodeJS.Timeout;
  private lastSignature = '';

  constructor(private readonly deps: AutoHuntDeps) {
    this.saved = this.load();
    for (const rescue of Object.values(this.saved.rescues)) rescue.nextAt = Date.now() + RESCUE_BOOT_MS;
    this.timer = setInterval(() => this.tick(Date.now()), TICK_MS);
  }

  /** A move or a rescue is going on in the page, or a move is waiting to settle: it must not be reloaded now. */
  isBusy(profileId: string): boolean {
    return this.running.has(profileId) || this.steps.has(profileId) || (this.memory.get(profileId)?.pending ?? null) !== null;
  }

  log(profileId: string): AutoHuntEntry[] {
    return (this.saved.logs[profileId] ?? []).map((entry) => ({ ...entry }));
  }

  get snapshot(): Record<string, AutoHuntStatus> {
    return Object.fromEntries([...this.statuses].map(([id, status]) => [id, { ...status }]));
  }

  /** Called when the player switches Auto XP for an account. */
  toggled(profileId: string, enabled: boolean): void {
    // Touching the switch answers the "turned off" alert either way.
    this.gaveUp.delete(profileId);
    const rescue = this.saved.rescues[profileId];
    if (!enabled && rescue) {
      // Off: the move does not go on, but the account is not left in the city either.
      if (rescue.fromSlug) rescue.toSlug = rescue.fromSlug;
      else delete this.saved.rescues[profileId];
      this.save();
    }
    if (enabled) {
      // Turning it on is the player's own moment to decide.
      const memory = this.memory.get(profileId);
      if (memory) this.memory.set(profileId, { ...memory, failures: 0, retryAt: null, due: true });
    }
    this.tick(Date.now());
  }

  /** The player asked to go to a hunt now. Returns false when the page cannot take it. */
  goTo(profileId: string, slug: string): boolean {
    const now = Date.now();
    const game = this.deps.config().games.find((g) => g.id === GAME_ID);
    const account = this.deps.account(profileId);
    const memory = this.memory.get(profileId) ?? newAutoHuntMemory(now);
    const target = account?.bestHunts?.hunts.find((hunt) => hunt.slug === slug);
    if (!game || !account?.nick || account.inSpecialPlace || !target || target.current || memory.pending || this.steps.has(profileId)) return false;
    if (account.inHouse || account.humanCheck || account.sessionTaken) return false;
    delete this.saved.refused[profileId]?.[slug];
    // Left in the city by an earlier move: the way back is now to the hunt the player chose.
    const rescue = this.saved.rescues[profileId];
    if (rescue) {
      Object.assign(rescue, { toSlug: slug, tries: 0 });
      this.save();
    }
    this.memory.set(profileId, startSwap(memory, account.huntSlug ?? '', slug, now, true));
    this.addEntry(profileId, {
      at: now,
      fromSlug: account.huntSlug ?? '',
      fromName: account.huntName ?? '—',
      toSlug: slug,
      toName: target.name,
      gainPercent: null,
      result: 'pending',
    });
    void this.move(profileId, account.huntSlug ?? '', slug, game.url);
    return true;
  }

  /**
   * The game refuses a new hunt in the middle of a fight, so a move is what the player does by hand:
   * give up the fight, heal the team at the Center, then go. When the new hunt never opens, the account
   * goes back to the one it left. Where the account is always comes from the game's own messages.
   */
  private async move(profileId: string, fromSlug: string, toSlug: string, gameUrl: string): Promise<void> {
    await this.run(profileId, async () => {
      this.step(profileId, 'leaving');
      const left = await this.leave(profileId, fromSlug, toSlug);
      if (left !== 'city') return left;
      return this.travel(profileId, [toSlug, fromSlug].filter(Boolean), gameUrl);
    });
  }

  /** Takes back to a hunt an account that a move left in the city. Nothing is lost by going from there. */
  private async rescue(profileId: string, gameUrl: string): Promise<void> {
    const rescue = this.saved.rescues[profileId];
    if (!rescue) return;
    rescue.left = true;
    rescue.tries += 1;
    this.save();
    const refused = this.refusedBy(profileId, Date.now());
    const slugs = [...new Set([rescue.toSlug, rescue.fromSlug])].filter((slug) => slug && !refused.has(slug));
    await this.run(profileId, () => this.travel(profileId, slugs.length > 0 ? slugs : [rescue.fromSlug || rescue.toSlug], gameUrl));
  }

  private async run(profileId: string, work: () => Promise<'over' | 'held'>): Promise<void> {
    let end: 'over' | 'held' = 'over';
    this.startedAt.set(profileId, Date.now());
    this.running.add(profileId);
    try {
      end = await work();
    } catch {
      // A page that closed or crashed on the way ends the move; the rescue takes it from there.
    } finally {
      this.running.delete(profileId);
      this.steps.delete(profileId);
      const rescue = this.saved.rescues[profileId];
      if (rescue) rescue.nextAt = Date.now() + rescueWait(rescue.tries);
      this.over.set(profileId, end === 'held' ? 'held' : true);
      if (!this.disposed) this.tick(Date.now());
      this.over.delete(profileId);
    }
  }

  private step(profileId: string, name: AutoHuntStep): void {
    this.steps.set(profileId, name);
    this.tick(Date.now());
  }

  /** Gives up the fight and waits for the game to say the account is in the city. */
  private async leave(profileId: string, fromSlug: string, toSlug: string): Promise<'city' | 'over' | 'held'> {
    const account = (): PokeIdleProfileSummary | undefined => this.deps.account(profileId);
    let pressed = false;
    for (const until = Date.now() + LEAVE_LIMIT_MS; Date.now() < until && !this.disposed; await wait(LOOK_MS)) {
      const now = account();
      if (now?.status === 'city') return 'city';
      if (now?.inSpecialPlace || now?.humanCheck || now?.sessionTaken) return pressed ? 'over' : 'held';
      // Saved first: if the hub closes right after the press, the account is still looked after.
      if (!pressed) {
        this.saved.rescues[profileId] = { fromSlug, toSlug, at: Date.now(), tries: 0, nextAt: 0, left: false, nick: now?.nick ?? '' };
        this.save();
      }
      const answer = await this.deps.press(profileId, 'leave');
      if (answer === 'pressed' || answer === 'lost') pressed = true;
      else if (!pressed) {
        delete this.saved.rescues[profileId];
        this.save();
        if (answer !== 'unknown') return 'held';
      }
      // Given up once, only look for a while: the button is not pressed twice in a row.
      for (const look = Date.now() + PRESS_AGAIN_MS; pressed && Date.now() < look && !this.disposed; await wait(LOOK_MS)) {
        if (account()?.status === 'city') return 'city';
      }
    }
    return pressed ? 'over' : 'held';
  }

  /** From the city: heals the team and tries the hunts in order. The first is the one wanted. */
  private async travel(profileId: string, slugs: string[], gameUrl: string): Promise<'over'> {
    const account = (): PokeIdleProfileSummary | undefined => this.deps.account(profileId);
    this.step(profileId, 'healing');
    const rescue = this.saved.rescues[profileId];
    if (rescue) rescue.left = true;
    for (const until = Date.now() + HEAL_LIMIT_MS; Date.now() < until && !this.disposed; ) {
      const answer = await this.deps.press(profileId, 'heal');
      if (answer === 'human') return 'over';
      await wait(HEAL_MS);
      if (answer === 'pressed' && account()?.fainted !== true) break;
    }
    const wanted = slugs[0];
    let refused = false;
    for (const slug of slugs) {
      // Auto XP was turned off on the way: only the old hunt is left.
      const now = this.saved.rescues[profileId];
      if (now && slug !== now.toSlug && slug !== now.fromSlug) continue;
      this.step(profileId, slug === wanted ? 'going' : 'returning');
      const there = await this.reach(profileId, slug, gameUrl);
      if (there === 'refused' && slug === wanted) refused = true;
      if (there === 'refused' || there === 'failed') continue;
      if (there === 'arrived' && refused) this.refuse(profileId, wanted);
      return 'over';
    }
    return 'over';
  }

  /**
   * 'stopped': the player took over, the game asked for a person, or the page is gone. 'refused': the
   * game was answering in the last try and still did not go; with the network down it is only 'failed'.
   */
  private async reach(profileId: string, slug: string, gameUrl: string): Promise<'arrived' | 'refused' | 'failed' | 'stopped'> {
    const place = (): string | null => this.deps.account(profileId)?.huntSlug ?? null;
    let answered = false;
    for (let i = 0; i < GO_TRIES && !this.disposed; i++) {
      const account = this.deps.account(profileId);
      if (account?.humanCheck || account?.sessionTaken || account?.inSpecialPlace) return 'stopped';
      if (this.deps.lastInputAt(profileId) > (this.startedAt.get(profileId) ?? 0)) return 'stopped';
      if (!this.deps.navigate(profileId, huntShortcutUrl(gameUrl, slug))) return 'stopped';
      const asked = Date.now();
      for (const until = Date.now() + ARRIVE_LIMIT_MS; Date.now() < until && !this.disposed; await wait(LOOK_MS)) {
        const now = place();
        if (now === slug) return 'arrived';
        // Another hunt: the player went there on the way.
        if (now !== null) return 'stopped';
      }
      answered = (this.deps.account(profileId)?.lastFrameAt ?? 0) > asked + LOOK_MS;
    }
    return this.disposed ? 'stopped' : answered ? 'refused' : 'failed';
  }

  private refuse(profileId: string, slug: string): void {
    this.saved.refused[profileId] = { ...this.saved.refused[profileId], [slug]: Date.now() };
    this.save();
  }

  private refusedBy(profileId: string, now: number): Set<string> {
    return new Set(Object.entries(this.saved.refused[profileId] ?? {}).filter(([, at]) => now - at < AUTO_HUNT_REFUSED_MS).map(([slug]) => slug));
  }

  /** Ends a rescue once the account hunts again; says whether it is time for another try. */
  private checkRescue(profileId: string, account: PokeIdleProfileSummary | undefined, now: number): boolean {
    const rescue = this.saved.rescues[profileId];
    if (!rescue || this.steps.has(profileId) || !account?.nick) return false;
    if (account.nick !== rescue.nick || now - rescue.at > RESCUE_EXPIRE_MS) {
      delete this.saved.rescues[profileId];
      this.save();
      return false;
    }
    if (account.status === 'city') {
      rescue.left = true;
      // Given up on, it is still tried once in a while: what was in the way may be over.
      const due = rescue.nextAt + (rescue.tries < RESCUE_MAX_TRIES ? 0 : RESCUE_LATER_MS);
      return this.deps.online?.() !== false && !account.inHouse && !account.humanCheck && !account.sessionTaken && now >= due && now - this.deps.lastInputAt(profileId) >= RESCUE_HANDS_OFF_MS;
    }
    if (account.inSpecialPlace || (account.huntSlug && (rescue.left || now - rescue.at > RESCUE_FORGET_MS))) {
      const log = this.saved.logs[profileId];
      const last = log?.at(-1);
      if (log && last && last.toSlug === rescue.toSlug && account.huntSlug === rescue.toSlug) log[log.length - 1] = { ...last, result: 'done' };
      delete this.saved.rescues[profileId];
      this.save();
      this.deps.forgetShortcut(profileId);
    }
    return false;
  }

  /**
   * An account that was hunting and is in the city without the hub or the player taking it there lost
   * the whole team: it heals and goes back through the same steps as a move that did not finish.
   */
  private noticeFall(profileId: string, account: PokeIdleProfileSummary | undefined, moving: boolean, now: number): void {
    if (!account?.nick) return;
    if (account.huntSlug) {
      this.lastHunt.set(profileId, { slug: account.huntSlug, nick: account.nick });
      if (account.status === 'hunting') this.tooStrong.delete(profileId);
      return;
    }
    // Somewhere else by choice: a boss, the house, or another device in charge of the account.
    if (account.inSpecialPlace || account.inHouse || account.sessionTaken) this.lastHunt.delete(profileId);
    const from = this.lastHunt.get(profileId);
    if (!from || account.status !== 'city') return;
    this.lastHunt.delete(profileId);
    if (moving || this.saved.rescues[profileId] || from.nick !== account.nick || this.deps.config().returnToHunt === false) return;
    if (now - this.deps.lastInputAt(profileId) < ON_PURPOSE_MS) return;
    const potions = account.supplies?.filter((supply) => supply.kind === 'potion' && supply.selected) ?? [];
    // Without potions it would only fall again; that has its own alert.
    if (potions.length > 0 && potions.every((supply) => supply.count === 0)) return;
    const falls = [...(this.falls.get(profileId) ?? []).filter((at) => now - at < FALLS_WINDOW_MS), now];
    this.falls.set(profileId, falls);
    if (falls.length > FALLS_MAX) {
      this.tooStrong.add(profileId);
      return;
    }
    this.saved.rescues[profileId] = { fromSlug: from.slug, toSlug: from.slug, at: now, tries: 0, nextAt: now + rescueWait(0), left: true, nick: account.nick };
    this.save();
  }

  /** Accounts that keep losing the whole team, so the hub stopped taking them back. */
  get keepFalling(): string[] {
    return [...this.tooStrong].filter((id) => this.deps.account(id)?.status === 'city');
  }

  /** Says whether a stopped account should be loaded again now. Never with the human check or the login open: those are for a person. */
  private shouldReload(profileId: string, account: PokeIdleProfileSummary | undefined, moving: boolean, now: number): boolean {
    const stop = this.stops.get(profileId) ?? { since: null, tries: 0, huntingSince: null };
    this.stops.set(profileId, stop);
    const stopped = Boolean(account?.nick) && (account?.status === 'stopped' || account?.sessionTaken === true);
    if (!stopped) {
      stop.since = null;
      stop.huntingSince = account?.status === 'hunting' ? (stop.huntingSince ?? now) : null;
      if (stop.huntingSince !== null && now - stop.huntingSince >= RELOAD_WORKED_MS) stop.tries = 0;
      return false;
    }
    stop.huntingSince = null;
    stop.since ??= now;
    if (this.deps.online?.() === false || this.deps.config().reloadStopped === false || moving || account?.humanCheck || account?.signedOut || now - stop.since < reloadWait(stop.tries)) return false;
    return now - this.deps.lastInputAt(profileId) >= RESCUE_HANDS_OFF_MS;
  }

  /** Accounts a move left in the city some time ago: still being tried, or given up on. */
  stranded(now: number, givenUp: boolean): string[] {
    return Object.entries(this.saved.rescues).filter(([id, r]) => r.left && now - r.at >= STRANDED_MS && r.tries >= RESCUE_MAX_TRIES === givenUp && this.deps.account(id)?.status === 'city').map(([id]) => id);
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
  }

  tick(now: number): void {
    const game = this.deps.config().games.find((g) => g.id === GAME_ID);
    if (!game) return;
    // An account taken out in the middle of a move must not hold the others.
    for (const id of this.memory.keys()) if (!game.profileIds.includes(id)) this.memory.delete(id);
    const pending = new Set([...this.memory].filter(([, m]) => m.pending).map(([id]) => id));
    const started: Array<[string, string, string]> = [];
    const rescues: string[] = [];
    let reload: string | null = null;
    for (const profileId of game.profileIds) {
      const account = this.deps.account(profileId);
      let memory = observeHunt(this.memory.get(profileId) ?? newAutoHuntMemory(now), account?.huntSlug ?? null, now);
      memory = noteMoment(memory, account);
      const settled = settleSwap(memory, account?.huntSlug ?? null, now, this.over.get(profileId) ?? false);
      memory = settled.memory;
      if (settled.result) {
        this.finishEntry(profileId, settled.result);
        this.deps.forgetShortcut(profileId);
      }
      if (settled.result !== null) pending.delete(profileId);
      if (settled.giveUp) {
        this.gaveUp.add(profileId);
        this.deps.turnOff(profileId);
      }
      const enabled = game.autoHuntByProfile?.[profileId] === true;
      const moving = memory.pending !== null || this.steps.has(profileId);
      this.noticeFall(profileId, account, moving, now);
      // One at a time: when the game's server goes down, every account stops together.
      if (this.shouldReload(profileId, account, moving, now)) reload ??= profileId;
      if (this.checkRescue(profileId, account, now) && !memory.pending && pending.size === 0 && this.steps.size === 0 && rescues.length === 0) rescues.push(profileId);
      const decision = decideAutoHunt({
        enabled,
        goal: game.goalByProfile?.[profileId] ?? 'xp',
        account,
        inUse: now - this.deps.lastInputAt(profileId) < AUTO_HUNT_HANDS_OFF_MS,
        otherPending: rescues.length > 0 || [...pending, ...this.steps.keys()].some((id) => id !== profileId),
        refused: this.refusedBy(profileId, now),
        memory,
        now,
      });
      memory = settleMoment(memory, decision);
      if (decision.kind === 'swap' && account?.huntSlug) {
        memory = startSwap(memory, decision.from.slug, decision.target.slug, now);
        pending.add(profileId);
        this.addEntry(profileId, {
          at: now,
          fromSlug: decision.from.slug,
          fromName: decision.from.name,
          toSlug: decision.target.slug,
          toName: decision.target.name,
          gainPercent: decision.gainPercent,
          result: 'pending',
        });
        started.push([profileId, decision.from.slug, decision.target.slug]);
      }
      this.memory.set(profileId, memory);
      const waiting = decision.kind === 'wait' ? decision : null;
      this.statuses.set(profileId, {
        step: this.steps.get(profileId) ?? null,
        leaveCost: leaveFightCost(account, account?.bestHunts?.hunts.find((hunt) => hunt.current)?.trainerXpPerHour ?? 0),
        enabled,
        reason: decision.kind === 'swap' ? 'pending' : decision.reason,
        targetName: (decision.kind === 'swap' ? decision.target : waiting?.target)?.name ?? null,
        gainPercent: decision.kind === 'swap' ? decision.gainPercent : (waiting?.gainPercent ?? null),
        last: this.saved.logs[profileId]?.at(-1) ?? null,
        stoppedAfterFailures: this.gaveUp.has(profileId),
        rescuing: this.saved.rescues[profileId]?.left === true && this.saved.rescues[profileId].tries < RESCUE_MAX_TRIES,
      });
    }
    for (const id of Object.keys(this.saved.rescues)) if (!game.profileIds.includes(id)) delete this.saved.rescues[id];
    for (const id of [...this.statuses.keys()]) if (!game.profileIds.includes(id)) this.statuses.delete(id);
    for (const id of rescues) void this.rescue(id, game.url);
    const stop = reload === null ? undefined : this.stops.get(reload);
    if (reload !== null && stop) {
      Object.assign(stop, { since: now, tries: stop.tries + 1 });
      this.deps.reload(reload);
    }
    for (const [profileId, from, to] of started) void this.move(profileId, from, to, game.url);
    const signature = JSON.stringify(this.snapshot);
    if (signature !== this.lastSignature) {
      this.lastSignature = signature;
      this.deps.onChange();
    }
  }

  private addEntry(profileId: string, entry: AutoHuntEntry): void {
    this.saved.logs[profileId] = appendAutoHuntLog(this.saved.logs[profileId] ?? [], entry);
    this.save();
  }

  private finishEntry(profileId: string, result: 'done' | 'failed' | 'held'): void {
    const log = this.saved.logs[profileId];
    const last = log?.at(-1);
    if (!log || !last || last.result !== 'pending') return;
    // Nothing happened in the game, so there is nothing to tell.
    if (result === 'held') log.pop();
    else log[log.length - 1] = { ...last, result };
    this.save();
  }

  private load(): AutoHuntSaved {
    try {
      return normalizeAutoHuntSaved(readDataFile(this.deps.file));
    } catch {
      return { logs: {}, rescues: {}, refused: {} };
    }
  }

  private save(): void {
    try {
      writeDataFile(this.deps.file, JSON.stringify({ ...this.saved.logs, _rescues: this.saved.rescues, _refused: this.saved.refused }));
    } catch {
      // A log that failed to save only loses history; moves keep working.
    }
  }
}
