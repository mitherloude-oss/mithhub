import * as fs from 'node:fs';
import * as path from 'node:path';
import { app, clipboard, powerMonitor, type WebContents } from 'electron';
import { readDataFile, writeDataFile } from '../config/safe-file';
import { gameSaveRule, readSaveFromStorage } from '../shared/game-saves';
import { L } from '../shared/messages';
import { VALOR_GAME_ID } from '../shared/summary';
import { bestOffers, defaultValorMarket, matchesValorMarket, pickOffers, pressValorMarket, readValorMarketPage, saveWithDiamonds, sellerMark, showValorListing, type ValorMarketFilters, type ValorMarketPage } from '../shared/valor-market';
import { readValorPage, type ValorPageState } from '../shared/valoridle-jobs';
import { createExclusive, type RunExclusive } from './valor-actions';
import { goToListing, readMarketOf, type ValorMarketDeps } from './valor-market';
import { applyValorSetup, assertValorReady, changedSinceAnalysis, freshValorSave, goToValorStage } from './valor-apply';
import { analyzeCarry } from './valor-carry';
import { analyzeWholeAccount } from './valor-full';
import type { ValorCarryReport } from '../shared/valor-carry';
import { leanValorGame, personAnalysisCores, startValorLab, type ValorLabJob } from './valor-lab';
import {
  emptyValorAnalysis,
  parseValorAnalysis,
  parseValorPets, parseValorRefine, parseValorStages,
  simulatedBoss,
  summarizeValorSave,
  type ValorAnalysisKind,
  VALOR_PET_GOALS, type ValorAnalysisResult, type ValorAnalysisState, type ValorPetGoal,
  type ValorIdleSnapshot,
  type ValorIdleSummary,
  type ValorStagesResult,
  type ValorTiming,
} from '../shared/valoridle';
import { altChanged, altGives, altReserved, parseKeptAlts, RESERVE_MS, saveWithoutMoves, type ValorAltReport, type ValorAltSource } from '../shared/valor-alt';
import { orgGone, orgHolds, orgPassing, parseKeptOrg, type ValorOrgReports, type ValorOrgSource } from '../shared/valor-org';
import { helpDonors, helpHolds, parseKeptHelp, type ValorHelpSource } from '../shared/valor-help';
import { analyzeAlt, joinMemories } from './valor-alt';
import { analyzeOrg } from './valor-org';
import { acceptInPage, placeInPage, readValorTrade, tradeChoices, type ValorTradeAccept, type ValorTradeAccepted, type ValorTradeChoice, type ValorTradeSource, type ValorTradePage, type ValorTradePlaced, type ValorTradePut, type ValorTradeRun } from '../shared/valor-trade';
import type { TradeButton } from './valor-trade';
import { usualPrice, valorWorth } from '../shared/valor-worth';
import { readValorMarket, useValorData, valorContext, valorDataBuild, valorSlotName, type ValorCopyReport, type ValorMarketRow } from '../shared/valoridle-export';
import { saveWithFixed, type ValorFixedChoice } from '../shared/valor-fixed';
import { cycleHolds, cycleOffers, cycleOutside, cycleRound, parseCycle, shopDay, type ValorCycleRound } from '../shared/valor-cycle';
import { bestRefineCosts, parseValorSave, valorKeepIds } from '../shared/valoridle-actions';
import { samePower } from '../shared/valoridle-farm';
import { fillGaps, filterValorSetup, parseValorSetup, pressValorAction, setupOfSave, spendInPage, valorActions, type ValorAction, type ValorPart, type ValorSetup, type ValorSpend, type ValorSpent } from '../shared/valoridle-swaps';

const POLL_INTERVAL_MS = 60_000;
/** Night mode: the summary is only for the morning, and the 15-minute alert comes a few minutes later. */
const NIGHT_POLL_MS = 5 * 60_000;
const FIRST_READ_MS = 8_000;
const READ_TIMEOUT_MS = 5_000;
/** A PC with few cores takes several times longer than a fast one. */
const ANALYSIS_TIMEOUT_MS = 25 * 60_000;
/** The farm's simulation runs on fewer workers, so it takes longer; a stuck one must not hold the line for long. */
const STAGES_TIMEOUT_MS = 15 * 60_000;
/** Workers of the farm's simulation: a third of the memory of eight, and no burst over the games and lives. */
const FARM_WORKERS = 2;
const NIGHT_FARM_WORKERS = 1;
/** The game saves every 30 s: this long without a new save, a page that answers may be asleep. */
const STALL_MS = 3 * 60_000;
const STALL_LOOKS = 3;
/** Safe to reload: what was played since this save is at most this. */
const RELOAD_SAVED_MS = 20_000;
const PERSON_MS = 2 * 60_000;
const DATA_TIMEOUT_MS = 60_000;
const ISOLATED_WORLD_ID = 1003;
// A new account's save is small: the content is what is checked.
const MIN_SAVE_CHARS = 200;
const PRESS_GAP_MS = 450;
const PRESS_LIMIT_MS = 15_000;
/** The page gives up before the hub does: what it still did is answered in time. */
const PRESS_MARGIN_MS = 2_000;
/** The accounts analyzed one after the other use the same reading of the Market. */
const MARKET_FRESH_MS = 5 * 60_000;
/** Measured: 400 listings took 7 minutes to fight for one account. */
const MARKET_TESTED = 120;
const IDLE_SWAPS = { status: 'idle', left: 0, total: 0, canUndo: false, error: null } as const;

interface PageRead {
  save: string | null;
  build: string | null;
  market: ValorMarketRow[];
  /** Diamonds shown by the game: they are kept in the server, not in the save. */
  dia: number | null;
  /** Number on the Market tab; null when it was not read (asleep, the drawing is old). */
  collect: number | null;
}

/** What one reading of the page needs: the save alone is in the storage, the rest is on the screen. */
interface ReadWants {
  /** Screen numbers too; without `wake` they are left out of a hidden page. */
  screen?: boolean;
  wake?: boolean;
  market?: boolean;
  build?: boolean;
}

/** The last stage simulation of an account, kept on disk so a restart does not fight it again. */
interface KeptStages {
  build: string;
  at: number;
  stages: ValorStagesResult;
  timing: ValorTiming | null;
}

export interface ValorIdleOptions {
  /** File of the kept stage simulations; null keeps none. By default in the hub's data folder. */
  stagesFile?: string | null;
  /** A hidden page may sleep: woken before its screen is read or pressed. Reading the save needs none. */
  wake?: (profileId: string) => Promise<void>;
  /** The accounts in the order of the profiles, the most protected first; `off` ones give nothing. */
  accounts?: () => ReadonlyArray<{ id: string; label: string; off: boolean }>;
  /** Heroes the person fixed in an account: they never turn into EXP. */
  fixed?: (profileId: string) => ValorFixedChoice | undefined;
  /** The page answers, but the game has not saved for minutes. */
  stalled?: (profileId: string) => void;
  /** It was told as stalled, and saved again. */
  saving?: (profileId: string) => void;
  /** The hub starts (true) and ends (false) something in the page: live on the screen, never asleep nor behind its picture. */
  hold?: (profileId: string, on: boolean) => void;
}

/** A file in the hub's data folder; null outside the app (tests). */
export function dataFile(name: string): string | null {
  try {
    return path.join(app.getPath('userData'), name);
  } catch {
    return null;
  }
}

function savedAtOf(save: string | null): number | null {
  try {
    const at = (JSON.parse(save ?? '') as { savedAt?: unknown }).savedAt;
    return typeof at === 'number' && Number.isFinite(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}

/** A kept simulation as read from the disk: anything else is dropped. */
export function parseKeptStages(raw: unknown): Map<string, KeptStages> {
  const kept = new Map<string, KeptStages>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return kept;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const one = value as Partial<KeptStages> | null;
    const stages = one?.stages as Partial<ValorStagesResult> | undefined;
    if (!one || typeof one.build !== 'string' || !one.build || typeof one.at !== 'number' || !stages || typeof stages.power !== 'number' || !Array.isArray(stages.best) || !stages.now) continue;
    kept.set(id, { build: one.build, at: one.at, stages: stages as ValorStagesResult, timing: one.timing && typeof one.timing.queuedAt === 'number' ? one.timing : null });
  }
  return kept;
}

interface MarketReading {
  profileId: string;
  key: string;
  at: number;
  rows: ValorMarketRow[];
}

/** An account waiting for its turn in the simulator. */
interface WaitingJob {
  profileId: string;
  kind: ValorAnalysisKind;
  allRarities: boolean;
  market: MarketReading | null;
  /** Asked by the farm, with this many workers; null: asked by the person, with all the PC allows. */
  workers: number | null;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
/** Seconds since the person last touched the PC; 0 (in use) where it cannot be read. */
function idleSeconds(): number {
  try {
    return powerMonitor.getSystemIdleTime();
  } catch {
    return 0;
  }
}

function stamp(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** "1,23K" as the game writes it; null when there is no number. */
function shortNumber(text: string): number | null {
  const match = /([\d.]+(?:,\d+)?)\s*([KMB])?/.exec(text);
  return match && Math.round(Number(match[1].replace(/\./g, '').replace(',', '.')) * { '': 1, K: 1e3, M: 1e6, B: 1e9 }[(match[2] ?? '') as '' | 'K' | 'M' | 'B']);
}

function nickOf(save: string): string {
  const nick = (JSON.parse(save) as { prof?: { nick?: unknown } }).prof?.nick;
  return typeof nick === 'string' ? nick : '';
}

/** One DPS carrying the team, with the EXP of its own account or of the ones below too. */
const isCarry = (kind: ValorAnalysisKind | null): boolean => kind === 'carry' || kind === 'carryAll';

/** Every account organized in one go, with or without heroes. */
const isOrg = (kind: ValorAnalysisKind): boolean => kind === 'org' || kind === 'orgItems';

/** The trades planned again: what is left, or where it is, changed. */
function withTrades(state: ValorAnalysisState): ValorAnalysisState {
  const plan = (report: ValorTradeSource | null | undefined): ValorTradeChoice[] => (report ? tradeChoices(report, state.orgGone, state.orgAway) : []);
  return { ...state, orgTrades: { items: plan(state.org.items), heroes: plan(state.org.heroes), xp: plan(state.carry?.help?.trades), cycle: plan(state.cycle?.pieces) } };
}

/** Looks at the ValorIdle panels already open in the hub and runs the local analysis tool on request. */
export class ValorIdleManager {
  private readonly panels = new Map<string, WebContents>();
  private readonly summaries = new Map<string, ValorIdleSummary>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private interval: NodeJS.Timeout;
  private night = false;
  private nightEveryGame = false;
  /** SITE_BUILD of each page, read once per load. */
  private readonly builds = new WeakMap<WebContents, string>();
  /** Last save time of each account and when the hub saw it change. */
  private readonly saving = new Map<string, { savedAt: number; seen: number; looks: number; told: boolean }>();
  private readonly stagesFile: string | null;
  /** The fights of each account's last analysis: the next one does not fight them again. Null in tests. */
  private readonly memoryDir: string | null;
  /** On disk, by account. */
  private readonly keptStages: Map<string, KeptStages>;
  /** The last ALT analysis of each account, kept because the ones below must not take what it asked for. */
  private readonly altsFile: string | null;
  /** The last general analysis: long to make, and the trades of it may take days. */
  private readonly orgFile: string | null;
  /** The last plan of each account with EXP from the others: its transfers may take two days. */
  private readonly helpFile: string | null;
  /** Kept ones not shown yet: each waits for its page to tell the build. */
  private readonly restored: Map<string, KeptStages>;
  /** Build of the code each account's last analysis fought with. */
  private readonly labBuilds = new Map<string, string>();
  private readonly analyses = new Map<string, ValorAnalysisState>();
  private readonly waiting: WaitingJob[] = [];
  private simulating = false;
  /**
   * Accounts whose stages the farm simulates behind the scenes. They stay 'idle' on screen, so the
   * person can still analyse, put pets on or apply while the farm waits for its numbers.
   */
  private readonly farmJobs = new Set<string>();
  /** The farm's job that runs now; a request of the person stops it and it comes back later. */
  private farmRunning: string | null = null;
  /** The farm's job just stopped for the person: no error, and it goes back in line. */
  private preempted: string | null = null;
  private stopLab: (() => void) | null = null;
  private stoppedByUser = false;
  private disposed = false;
  /** By account: the team its last analysis chose, and the setup to go back to after applying it. */
  /** By account, the heroes the cycle spent on the last day it did. */
  private readonly cycleDay = new Map<string, { day: string; today: number }>();
  private readonly wanted = new Map<string, ValorSetup>();
  /** What the general analysis still counts on in each account. */
  private readonly orgHeld = new Map<string, { item: number[]; hero: number[] }>();
  private readonly before = new Map<string, ValorSetup>();
  /** `runExclusive` for what looks at the screen or presses: the page stays awake and live from start to end. */
  readonly onPage: RunExclusive = (profileId, work) =>
    this.runExclusive(profileId, async () => {
      await this.options.wake?.(profileId).catch(() => undefined);
      this.options.hold?.(profileId, true);
      try {
        return await work();
      } finally {
        this.options.hold?.(profileId, false);
      }
    });

  /** One action at a time in each account; accounts never wait for each other. */
  readonly runExclusive: RunExclusive = async (profileId, work) => {
    this.inUse.set(profileId, (this.inUse.get(profileId) ?? 0) + 1);
    try {
      return await this.turns(profileId, work);
    } finally {
      this.inUse.set(profileId, this.inUse.get(profileId)! - 1);
    }
  };
  private readonly turns = createExclusive();
  private readonly inUse = new Map<string, number>();
  private readonly moves = new Map<string, object>();
  /** By account, the save its analysis was made from: what changed since then is not touched. */
  private readonly analyzed = new Map<string, string>();
  private reading: { profileId: string; read: number } | null = null;
  private lastMarket: MarketReading | null = null;
  private marketTurn: Promise<unknown> = Promise.resolve();
  private readonly deps = {
    read: (profileId: string) => this.readSave(profileId),
    press: (profileId: string, action: ValorAction) => this.press(profileId, action),
    inspect: (profileId: string) => this.inspect(profileId),
  };
  private readonly marketDeps: ValorMarketDeps = {
    ...this.deps,
    look: (id) => this.inPage<ValorMarketPage>(id, `(${readValorMarketPage.toString()})(document)`),
    step: async (id, step, asks) => {
      const done = await this.inPage<boolean>(id, `(${pressValorMarket.toString()})(document, ${JSON.stringify(step)}, ${asks})`);
      await new Promise((resolve) => setTimeout(resolve, PRESS_GAP_MS));
      return done === true;
    },
    rows: async (id) => (await this.inPage<ValorMarketRow[]>(id, `(${readValorMarket.toString()})(document)`)) ?? [],
    point: async (id, listing) => (await this.inPage<boolean>(id, `(${showValorListing.toString()})(document, ${JSON.stringify(listing)})`)) === true,
  };

  constructor(
    private readonly labDir: string,
    /** Where a copy of each analyzed save goes; null keeps none. */
    private readonly savesDir: string | null,
    private readonly onStateChange: () => void,
    private readonly marketFilters: () => ValorMarketFilters = defaultValorMarket,
    private readonly options: ValorIdleOptions = {},
  ) {
    this.stagesFile = options.stagesFile === undefined ? dataFile('valoridle-fases.json') : options.stagesFile;
    this.memoryDir = options.stagesFile === null ? null : dataFile('valoridle-memoria');
    this.keptStages = parseKeptStages(this.stagesFile ? readDataFile(this.stagesFile) : undefined);
    this.restored = new Map(this.keptStages);
    this.altsFile = options.stagesFile === null ? null : dataFile('valoridle-alt.json');
    for (const [id, alt] of parseKeptAlts(this.altsFile ? readDataFile(this.altsFile) : undefined)) this.analyses.set(id, { ...emptyValorAnalysis(), alt });
    this.orgFile = options.stagesFile === null ? null : dataFile('valoridle-organizar.json');
    const org = parseKeptOrg(this.orgFile ? readDataFile(this.orgFile) : undefined);
    if (org) this.analyses.set(org.profileId, withTrades({ ...this.stateOf(org.profileId), org: org.reports }));
    this.helpFile = options.stagesFile === null ? null : dataFile('valoridle-passar-xp.json');
    for (const [id, { carry, result }] of parseKeptHelp(this.helpFile ? readDataFile(this.helpFile) : undefined, Date.now())) this.analyses.set(id, withTrades({ ...this.stateOf(id), kind: 'carryAll', resultKind: 'carryAll', carry, result }));
    this.interval = setInterval(() => void this.poll(), POLL_INTERVAL_MS);
  }

  /**
   * Ultra Eco in ValorIdle: the summary is read every 5 minutes, and the farm's simulation takes one worker.
   * `everyGame`: in the others too, so an analysis may use the whole processor; with one being played, it may not.
   */
  setNight(on: boolean, everyGame = on): void {
    this.nightEveryGame = everyGame;
    if (this.night === on || this.disposed) return;
    this.night = on;
    clearInterval(this.interval);
    this.interval = setInterval(() => void this.poll(), on ? NIGHT_POLL_MS : POLL_INTERVAL_MS);
  }

  /** How many times the person pressed stop: whoever started before it knows it has to end. */
  private stops = 0;

  /** Set by who puts the trades together. */
  trading: ValorTradeRun | null = null;

  get snapshot(): ValorIdleSnapshot {
    return { profiles: Object.fromEntries(this.summaries), analyses: Object.fromEntries(this.analyses), readingMarket: this.reading, trading: this.trading, senders: this.senders() };
  }

  /** Who sends EXP to each account; the ones the person left out send to nobody. */
  private senders(): Record<string, string[]> {
    const accounts = this.options.accounts?.() ?? [];
    const off = new Set(accounts.filter((account) => account.off).map(({ id }) => id));
    const order = accounts.map(({ id }) => id);
    return Object.fromEntries(order.map((id) => [id, helpDonors(order, id).filter((one) => !off.has(one))] as const).filter(([, from]) => from.length > 0));
  }

  observe(profileId: string, contents: WebContents): void {
    if (this.disposed) return;
    this.panels.set(profileId, contents);
    contents.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) this.builds.delete(contents);
    });
    contents.on('did-finish-load', () => {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        void this.poll();
      }, FIRST_READ_MS);
      this.timers.add(timer);
    });
    contents.once('destroyed', () => {
      if (this.panels.get(profileId) !== contents) return;
      this.panels.delete(profileId);
      this.saving.delete(profileId);
      if (this.summaries.delete(profileId) && !this.disposed) this.onStateChange();
    });
  }

  /** Puts the accounts in line for the simulator, which takes one at a time. */
  analyze(profileIds: readonly string[], kind: ValorAnalysisKind = 'new', allRarities = false): Promise<void> {
    return this.queue(profileIds, kind, allRarities, null);
  }

  private async queue(profileIds: readonly string[], kind: ValorAnalysisKind, allRarities: boolean, workers: number | null): Promise<void> {
    const free = profileIds.filter((id) => this.stateOf(id).status === 'idle' && !this.isApplying(id));
    if (free.length === 0) throw new Error(profileIds.some((id) => this.isApplying(id)) ? L`Espere as trocas terminarem.` : L`A análise já está rodando.`);
    if (workers !== null && kind === 'stages') {
      // The farm's own simulation: in line behind everything, without making the account look busy.
      for (const id of free) if (!this.farmJobs.has(id)) {
        this.farmJobs.add(id);
        this.waiting.push({ profileId: id, kind, allRarities, market: null, workers });
      }
      void this.simulateAll();
      return;
    }
    for (const id of free) {
      this.change(id, { status: 'queued', startedAt: null, kind, error: null, timing: { ...this.stateOf(id).timing, [kind]: { queuedAt: Date.now(), startedAt: null, finishedAt: null } }, ...(kind === 'alt' || isOrg(kind) ? {} : kind === 'refine' ? { refine: null } : kind === 'stages' ? { stages: null } : kind === 'worth' ? { worth: null } : { ...(isCarry(kind) ? { carry: null, orgTrades: { ...this.stateOf(id).orgTrades, xp: [] } } : kind === 'cycle' ? { cycle: null, cycleOffers: null, orgTrades: { ...this.stateOf(id).orgTrades, cycle: [] } } : {}), result: null, resultKind: null, market: null, pets: null, swaps: { ...IDLE_SWAPS } }) });
      if (kind === 'stages' || kind === 'worth' || kind === 'alt' || kind === 'refine' || isOrg(kind)) continue;
      this.wanted.delete(id);
      this.before.delete(id);
      this.analyzed.delete(id);
    }
    const asked = this.stops;
    let market: MarketReading | null = null;
    if (kind === 'market' || kind === 'worth') {
      // The prices need everything that is for sale, not what the person is looking for.
      const turn = this.marketTurn.then(() => this.readMarket(kind === 'worth' ? defaultValorMarket() : this.marketFilters()));
      this.marketTurn = turn.catch(() => undefined);
      try {
        market = await turn;
      } catch (error) {
        if (asked === this.stops) for (const id of free) this.change(id, { status: 'idle', error: messageOf(error), ...this.timed(id, kind, true) });
        return;
      }
      if (asked !== this.stops) return;
    }
    if (kind === 'worth') {
      // No fights: it does not wait for the simulator.
      await Promise.all(
        free.map(async (id) => {
          const page = await this.read(id).catch(() => null);
          const worth = page?.save && market ? valorWorth(page.save, market.rows, market.at) : null;
          this.change(id, { status: 'idle', ...this.timed(id, kind, true), ...(worth ? { worth } : { error: L`Não achei o save: abra o ValorIdle no hub e entre na conta.` }) });
        }),
      );
      return;
    }
    this.preemptFarm();
    // Ahead of the farm's jobs, after the person's own ones already waiting.
    const at = this.waiting.findIndex((job) => this.isFarmJob(job));
    const jobs = free.map((profileId) => ({ profileId, kind, allRarities, market, workers }));
    this.waiting.splice(at < 0 ? this.waiting.length : at, 0, ...jobs);
    void this.simulateAll();
  }

  /**
   * The person goes first: the farm's simulation that runs stops and goes back in line. Before its lab
   * starts, simulate() stops it as soon as it does.
   */
  private preemptFarm(): void {
    if (this.farmRunning === null) return;
    this.preempted = this.farmRunning;
    this.stopLab?.();
  }

  private isFarmJob(job: WaitingJob): boolean {
    return job.kind === 'stages' && job.workers !== null && this.farmJobs.has(job.profileId);
  }

  /**
   * For the farm: the stages only, when nobody is using the simulator, on few workers. Resolves when it
   * ends; false when it did not start.
   */
  async simulateStages(profileId: string, workers?: number): Promise<boolean> {
    if (this.farmJobs.has(profileId) || this.stateOf(profileId).status !== 'idle' || this.isApplying(profileId)) return false;
    await this.queue([profileId], 'stages', false, workers ?? (this.night ? NIGHT_FARM_WORKERS : FARM_WORKERS));
    while (!this.disposed && this.farmJobs.has(profileId)) await new Promise((resolve) => setTimeout(resolve, 1_000));
    return true;
  }

  /**
   * For the memory guard: may this page be reloaded now without losing anything? Only
   * right after the game saved, with no fight of its own, nobody asked for, nobody playing and nothing
   * of the hub going on in it. `hubInputAt` is the hub's own record of the last touch: the page's one
   * starts only at its first look after a load.
   */
  async reloadCheck(profileId: string, hubInputAt = 0): Promise<{ ok: boolean; why: string }> {
    const no = (why: string): { ok: boolean; why: string } => ({ ok: false, why });
    const busy = (): string =>
      this.inUse.get(profileId) || this.moves.has(profileId) || this.reading?.profileId === profileId ? 'busy' : this.stateOf(profileId).status !== 'idle' || this.isApplying(profileId) || this.farmRunning === profileId ? 'analysis' : '';
    if (busy()) return no(busy());
    const page = await this.glance(profileId);
    if (!page) return no('closed');
    if (page.needs) return no(page.needs);
    if (page.fight) return no('fight');
    if (Date.now() - Math.max(page.inputAt, hubInputAt) < PERSON_MS) return no('person');
    const savedAt = savedAtOf(await this.readSave(profileId));
    if (savedAt === null || Math.abs(Date.now() - savedAt) >= RELOAD_SAVED_MS) return no('save');
    // Something may have started while the page was looked at.
    if (busy()) return no(busy());
    return { ok: true, why: '' };
  }

  /** The farm's simulation of this account has not started: another one is in the simulator. */
  farmInLine(profileId: string): boolean {
    return this.farmJobs.has(profileId) && this.farmRunning !== profileId;
  }

  /** The stop button: the line empties and the running analysis ends without an error. */
  stopAnalyses(): void {
    this.stops += 1;
    // Still reading the Market, before the line: it does not get into it.
    for (const [id, { status }] of this.analyses) if (status === 'queued') this.change(id, { status: 'idle' });
    for (const job of this.waiting.splice(0)) {
      if (this.isFarmJob(job)) this.farmJobs.delete(job.profileId);
      else this.change(job.profileId, { status: 'idle' });
    }
    if (this.farmRunning !== null) this.farmJobs.delete(this.farmRunning);
    // The farm's simulation that was giving way is not put back in line either.
    this.preempted = null;
    this.stoppedByUser = this.stopLab !== null;
    this.stopLab?.();
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.interval);
    for (const timer of this.timers) clearTimeout(timer);
    this.stopLab?.();
    this.panels.clear();
    this.summaries.clear();
  }

  private stateOf(profileId: string): ValorAnalysisState {
    return this.analyses.get(profileId) ?? emptyValorAnalysis();
  }

  private change(profileId: string, changes: Partial<ValorAnalysisState>): void {
    this.analyses.set(profileId, { ...this.stateOf(profileId), ...changes });
    if (!this.disposed) this.onStateChange();
  }

  private isApplying(profileId: string): boolean {
    const { status } = this.stateOf(profileId).swaps;
    return status === 'queued' || status === 'running';
  }

  /** Marks the start of the fights, or the end, of the last analysis of this kind. */
  private timed(profileId: string, kind: ValorAnalysisKind, end: boolean): Pick<ValorAnalysisState, 'timing'> {
    const { timing } = this.stateOf(profileId);
    const now = Date.now();
    const was = timing[kind] ?? { queuedAt: now, startedAt: null, finishedAt: null };
    return { timing: { ...timing, [kind]: end ? { ...was, startedAt: was.startedAt ?? was.queuedAt, finishedAt: now } : { ...was, startedAt: now } } };
  }

  private async simulateAll(): Promise<void> {
    if (this.simulating) return;
    this.simulating = true;
    for (let job = this.waiting.shift(); job && !this.disposed; job = this.waiting.shift()) {
      const farm = this.isFarmJob(job);
      if (farm && this.isApplying(job.profileId)) {
        // Its account is changing its team: it reads the save once that ends.
        this.waiting.push(job);
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        continue;
      }
      if (farm) this.farmRunning = job.profileId;
      // The farm's simulation leaves the account free on screen: only the person's own work shows as busy.
      this.change(job.profileId, { ...(farm ? {} : { status: 'running' as const, startedAt: Date.now() }), ...this.timed(job.profileId, job.kind, false) });
      let changes: Partial<ValorAnalysisState>;
      try {
        changes = await this.simulate(job);
      } catch (error) {
        if (farm && this.preempted === job.profileId) {
          // Stopped so the person could go first: back in line, after what the person asked for.
          this.preempted = null;
          this.stoppedByUser = false;
          this.waiting.push(job);
          continue;
        }
        if (farm) console.error('[valoridle] farm simulation stopped:', messageOf(error));
        changes = this.stoppedByUser || farm ? {} : { error: messageOf(error) };
        this.stoppedByUser = false;
      } finally {
        if (farm && this.farmRunning === job.profileId) this.farmRunning = null;
      }
      if (farm) {
        this.farmJobs.delete(job.profileId);
        // It ended before the stop arrived: nothing to put back in line.
        if (this.preempted === job.profileId) this.preempted = null;
      }
      this.change(job.profileId, { ...(farm ? {} : { status: 'idle' as const }), ...changes, ...this.timed(job.profileId, job.kind, true) });
      if (job.kind === 'stages' && changes.stages) this.keepStages(job.profileId);
    }
    this.simulating = false;
  }

  /** The new simulation replaces the kept one; written only now, never at each look. */
  private keepStages(profileId: string): void {
    const { stages, timing } = this.stateOf(profileId);
    const build = this.labBuilds.get(profileId);
    this.restored.delete(profileId);
    if (!stages || !build) return;
    this.keptStages.set(profileId, { build, at: Date.now(), stages, timing: timing.stages ?? null });
    this.writeKept();
  }

  private writeKept(): void {
    if (!this.stagesFile) return;
    try {
      writeDataFile(this.stagesFile, JSON.stringify(Object.fromEntries(this.keptStages)));
    } catch (error) {
      console.error('[valoridle] stages not kept:', messageOf(error));
    }
  }

  /** The page told its build: a kept simulation of the same build comes back, one of another is dropped. */
  private confirmBuild(profileId: string, build: string): void {
    const kept = this.restored.get(profileId);
    if (!kept) return;
    this.restored.delete(profileId);
    if (kept.build !== build) {
      this.keptStages.delete(profileId);
      this.writeKept();
      return;
    }
    const state = this.stateOf(profileId);
    // A newer one was made meanwhile.
    if (state.stages || state.status !== 'idle') return;
    // Shown with the time it was made, not as a new analysis.
    const timing = kept.timing ?? { queuedAt: kept.at, startedAt: kept.at, finishedAt: kept.at };
    this.change(profileId, { stages: kept.stages, boss: state.boss ?? (kept.stages.wall && { stage: kept.stages.wall.stage, wins: kept.stages.wall.wins }), timing: { ...state.timing, stages: timing } });
  }

  /** An account with nothing going on: a long refine or a dungeon in one does not hold the Market of the others. */
  private async freeAccount(): Promise<string> {
    for (const id of this.panels.keys()) {
      if (this.inUse.get(id)) continue;
      const page = await this.inspect(id);
      const save = page && !page.needs && !page.fight ? parseValorSave((await this.readSave(id)) ?? '') : null;
      if (save && !save.sleep) return id;
    }
    return '';
  }

  /** Every account sees the same Market: the first one that is ready reads for all, and no other is touched. */
  private async readMarket(filters: ValorMarketFilters): Promise<MarketReading> {
    const key = JSON.stringify(filters);
    if (this.lastMarket?.key === key && Date.now() - this.lastMarket.at < MARKET_FRESH_MS) return this.lastMarket;
    let reader = await this.freeAccount();
    let problem: unknown = new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
    for (const id of reader ? [] : this.panels.keys()) {
      try {
        await assertValorReady(this.deps, id);
        reader = id;
        break;
      } catch (error) {
        problem = error;
      }
    }
    if (!reader) throw problem;
    const show = (read: number): void => {
      this.reading = { profileId: reader, read };
      if (!this.disposed) this.onStateChange();
    };
    show(0);
    try {
      const rows = await this.onPage(reader, () => readMarketOf(this.marketDeps, reader, filters, show));
      const reading = { profileId: reader, key, at: Date.now(), rows: rows.filter((row) => matchesValorMarket(row, filters, valorSlotName(filters.slot))) };
      this.lastMarket = reading;
      return reading;
    } finally {
      this.reading = null;
      if (!this.disposed) this.onStateChange();
    }
  }

  /** One click of the person: shows a listing of the last analysis in the Market of this account. Never opens, buys or bids. */
  async showListing(profileId: string, listing: string): Promise<'found' | 'gone' | 'unseen'> {
    const { result, cycleOffers: offers } = this.stateOf(profileId);
    const buy = result?.buys.find(({ id }) => id === listing) ?? offers?.rows.find(({ id }) => id === listing);
    if (!buy) throw new Error(L`Analise esta conta primeiro.`);
    const seen = await this.onPage(profileId, () => goToListing(this.marketDeps, profileId, buy));
    // What was read is already old: the next analysis looks again.
    if (seen === 'gone') this.lastMarket = null;
    return seen;
  }

  /** What the cycle does today, from the save of now and what is still in the other accounts. */
  async cycleRound(profileId: string): Promise<ValorCycleRound | null> {
    const { cycle, orgGone } = this.stateOf(profileId);
    const save = cycle ? parseValorSave((await this.readSave(profileId)) ?? '') : null;
    return cycle && save ? cycleRound(save, cycle, this.options.fixed?.(profileId), orgGone, Date.now()) : null;
  }

  /** One click of the person: the cheapest listings of these heroes. Reads the Market as the analysis does, and never buys. */
  async findMates(profileId: string, names: readonly string[]): Promise<void> {
    const { cycle } = this.stateOf(profileId);
    if (!cycle) throw new Error(L`Analise esta conta primeiro.`);
    const { at, rows, profileId: reader } = await this.readMarket({ ...defaultValorMarket(), kind: 'hero' });
    const own = sellerMark(nickOf((await this.readSave(profileId)) ?? '{}'));
    this.change(profileId, { cycleOffers: cycleOffers(rows.filter((row) => (reader === profileId ? !row.mine : row.by !== own)).map((row) => ({ ...row, mine: false })), names, cycle.least, at) });
  }

  /** A round ended, whole or not: the team is another one, and what the analysis wanted to put on no longer fits. */
  cycled(profileId: string, spent: number): void {
    if (spent === 0) return;
    const { cycle, resultKind } = this.stateOf(profileId);
    const day = shopDay(Date.now());
    const before = this.cycleDay.get(profileId);
    const now = { day, today: (before?.day === day ? before.today : 0) + spent };
    this.cycleDay.set(profileId, now);
    this.wanted.delete(profileId);
    this.before.delete(profileId);
    this.analyzed.delete(profileId);
    this.change(profileId, { swaps: { ...IDLE_SWAPS }, boss: null, ...(cycle ? { cycle: { ...cycle, spent: { total: cycle.spent.total + spent, ...now }, bonus: cycle.bonus && { ...cycle.bonus, change: null } } } : {}), ...(resultKind === 'cycle' ? {} : { result: null, resultKind: null }) });
  }

  private async keepSave(save: string): Promise<void> {
    if (!this.savesDir || !fs.existsSync(this.savesDir)) return;
    try {
      const file = path.join(this.savesDir, `save-${stamp(new Date())}.json`);
      await fs.promises.writeFile(file, save, 'utf8');
      await fs.promises.copyFile(file, path.join(this.savesDir, 'save-atual.json'));
    } catch {
      // The copy is a convenience: the analysis does not need it.
    }
  }

  /** New heroes, items and skills come with a game update: the names are read again from its own code. */
  private async refreshNames(save: string, build: string | null): Promise<void> {
    if (!build || build === valorDataBuild()) return;
    const file = path.join(this.labDir, 'nomes.json');
    try {
      const kept = await fs.promises.readFile(file, 'utf8').catch(() => '');
      if (kept.includes(`"build":"${build}"`) && useValorData(kept)) return;
      const game = await leanValorGame(this.labDir, build);
      if (game.build === valorDataBuild()) return;
      const text = await startValorLab(game, { entry: 'dados.js', args: [], files: { save } }, DATA_TIMEOUT_MS).result;
      if (useValorData(text)) await fs.promises.writeFile(file, text, 'utf8');
    } catch (error) {
      console.error('[valoridle] names not refreshed:', error instanceof Error ? error.message : error);
    }
  }

  /** Reads the account and fights with it in the isolated simulator. */
  private async simulate({ profileId, kind, allRarities, market, workers }: WaitingJob): Promise<Partial<ValorAnalysisState>> {
    const asked = this.stops;
    // The diamonds on screen only count for the Market: the other analyses leave a sleeping page alone.
    const page = await this.read(profileId, { screen: market !== null, wake: market !== null, build: true });
    const save = page?.save;
    const summary = save && save.length >= MIN_SAVE_CHARS ? summarizeValorSave(save) : null;
    if (!save || !summary) throw new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
    const own = sellerMark(nickOf(save));
    const offers = pickOffers(
      bestOffers((market?.rows ?? []).filter((row) => (market?.profileId === profileId ? !row.mine : row.by !== own)).map((row) => ({ ...row, mine: false }))),
      MARKET_TESTED,
      { gold: summary.gold, dia: page.dia },
    );
    if (kind === 'market' && offers.length === 0) throw new Error(L`Nenhum anúncio com esses filtros. Mude os filtros e tente de novo.`);
    if (kind === 'pets' && summary.pets === 0) throw new Error(L`Esta conta ainda não tem pets.`);
    const costs = kind === 'refine' ? bestRefineCosts(save) : null;
    if (costs && Object.keys(costs.costs).length === 0) throw new Error(L`Todas as peças do time já estão no +6 ou acima.`);
    const others = kind === 'alt' ? await this.otherAccounts(profileId) : [];
    const everyone = isOrg(kind) ? await this.everyAccount(profileId, save) : [];
    const sources = kind === 'carryAll' ? await this.sendingAccounts(profileId) : [];
    await this.keepSave(save);
    const options: Record<ValorAnalysisKind, string[]> = {
      new: ['--itens', 'todos', '--herois', 'todos'],
      heroes: ['--itens', 'nada', '--herois', 'todos', '--so', 'herois'],
      items: ['--itens', 'todos', '--herois', 'nada', '--so', 'itens'],
      itemsPets: ['--itens', 'todos', '--herois', 'nada', '--so', 'itens'],
      market: ['--mercado', 'market'],
      stages: [],
      pets: [],
      worth: [],
      alt: [],
      org: [],
      orgItems: [],
      refine: [],
      carry: [],
      carryAll: [],
      cycle: [],
    };
    const byFarm = workers !== null && kind === 'stages';
    const startedAt = Date.now();
    // The code of the build this very page runs: while it is the one in memory, nothing is downloaded or parsed.
    const game = await leanValorGame(this.labDir, page.build).catch(() => null);
    if (!game) throw new Error(L`Não consegui baixar o código do jogo para simular. Confira a internet e tente de novo.`);
    if (this.disposed) return {};
    // Stopped while it was still reading the save or the game's code.
    if (asked !== this.stops) return {};
    this.labBuilds.set(profileId, game.build);
    // A whole analysis opens several labs: stop has to hold between them too.
    let stopped = false;
    let stopOne: (() => void) | null = null;
    this.stopLab = () => {
      stopped = true;
      stopOne?.();
    };
    const fight = async (entry: ValorLabJob['entry'], args: string[], files: Record<string, string>): Promise<string> => {
      if (stopped || this.disposed) throw new Error('stopped');
      const began = Date.now();
      const cores = workers !== null ? 2 * workers : personAnalysisCores(idleSeconds(), this.nightEveryGame);
      const lab = startValorLab(game, { entry, args: ['save', ...args], files, maxCores: cores }, workers !== null ? STAGES_TIMEOUT_MS : ANALYSIS_TIMEOUT_MS);
      stopOne = lab.stop;
      // Asked to give way while it was still reading the save or the game's code.
      if (byFarm && this.preempted === profileId) lab.stop();
      return lab.result.finally(() => {
        stopOne = null;
        console.log(`[valoridle] lab ${kind} ${entry} for ${workers !== null ? 'farm' : 'person'}: ${lab.cores} cores, ${Math.round((Date.now() - began) / 1000)} s, build ${game.build}`);
      });
    };
    const low = allRarities ? ['--minr', '0'] : [];
    const memory = this.fightMemory(profileId, game.build) ?? '';
    let text: string;
    let carry: ValorCarryReport | null = null;
    try {
      if (kind === 'stages') {
        // The farm reads no line of the frontier boss it keeps losing to: those fights are left out.
        text = await fight('fases.js', byFarm ? ['--farm'] : [], { save });
      } else if (kind === 'pets') {
        text = await fight('pets.js', [], { save });
      } else if (costs) {
        text = await fight('refino.js', ['--custos', 'custos', '--saldo', String(costs.fragments)], { save, custos: JSON.stringify(costs.costs) });
      } else if (kind === 'new' || kind === 'itemsPets') {
        // Pieces and pets are searched in turns, each on the team the other left, like the whole account.
        const whole = await analyzeWholeAccount(save, fight, { args: [...options[kind], ...low], memory, stopped: () => stopped || this.disposed });
        text = whole.text;
        this.keepFightMemory(profileId, game.build, whole.memory);
      } else if (kind === 'carry') {
        ({ report: carry, text } = await analyzeCarry(this.withFixed(profileId, save), fight, { args: low }));
      } else if (kind === 'carryAll') {
        const main = { profileId, label: this.options.accounts?.().find(({ id }) => id === profileId)?.label ?? profileId, save: this.withFixed(profileId, save) };
        ({ report: carry, text } = await analyzeCarry(main.save, fight, { args: low, help: { main, sources }, stopped: () => stopped || this.disposed }));
      } else if (kind === 'cycle') {
        // The accounts below lend their idle pieces and heroes to the plan; without any, it is of this account alone.
        const lent = (this.senders()[profileId]?.length ?? 0) > 0 ? await this.sendingAccounts(profileId).catch(() => []) : [];
        const marked = this.withFixed(profileId, save);
        const answer = parseCycle(await fight('ciclo.js', lent.length > 0 ? ['--outras', 'outras'] : [], { save: marked, ...(lent.length > 0 ? { outras: cycleOutside(lent) } : {}) }), marked, profileId, lent, Date.now());
        if (!answer) throw new Error('no cycle');
        const { setup } = answer;
        // The limit of the day is of the account, not of the plan.
        const report = { ...answer.report, spent: { ...answer.report.spent, ...this.cycleDay.get(profileId) } };
        const left = (setup && valorActions(save, setup)?.length) ?? 0;
        if (setup && left > 0) {
          this.wanted.set(profileId, setup);
          this.analyzed.set(profileId, save);
        }
        return { cycle: report, resultKind: kind, orgTrades: withTrades({ ...this.stateOf(profileId), cycle: report }).orgTrades, swaps: { ...IDLE_SWAPS, total: left, left } };
      } else if (kind === 'alt') {
        const { report, memory: fights } = await analyzeAlt(save, others, fight, { memory, stopped: () => stopped || this.disposed });
        this.keepFightMemory(profileId, game.build, fights);
        this.keepAlt(profileId, report);
        return { alt: report, altChanged: [] };
      } else if (isOrg(kind)) {
        const report = await analyzeOrg(everyone, fight, { heroes: kind === 'org', memory, stopped: () => stopped || this.disposed });
        const org: ValorOrgReports = { ...this.stateOf(profileId).org, [report.heroes ? 'heroes' : 'items']: report };
        this.keepOrg(profileId, org);
        return { org, orgTrades: withTrades({ ...this.stateOf(profileId), org }).orgTrades };
      } else if (kind === 'items' || kind === 'heroes') {
        // The same memory as the whole analysis: what one fought, the others do not fight again.
        text = await fight('triagem.js', [...options[kind], ...low, '--memoria', 'memoria'], { save, memoria: memory });
        this.keepFightMemory(profileId, game.build, joinMemories(memory, (JSON.parse(text) as { memoria?: unknown }).memoria));
      } else {
        text = await fight('triagem.js', [...options[kind], ...low], { save: saveWithDiamonds(save, page.dia), market: JSON.stringify(offers) });
      }
    } catch (error) {
      console.error('[valoridle] analysis stopped:', messageOf(error));
      throw new Error(L`A análise parou antes do fim.`);
    } finally {
      this.stopLab = null;
    }
    if (kind === 'stages') {
      const stages = parseValorStages(text);
      if (!stages) throw new Error(L`A análise parou antes do fim.`);
      // The team changed while the farm's run fought (an apply, pets): its numbers are of the old one.
      const power = byFarm ? summarizeValorSave((await this.readSave(profileId)) ?? '')?.power : null;
      if (power && !samePower(stages.power, power)) {
        console.log(`[valoridle] farm stages dropped: power ${stages.power}, account now ${power}`);
        return {};
      }
      // The farm's run may leave the frontier boss out: the chance on screen stays the one before.
      return { stages, boss: stages.wall ? { stage: stages.wall.stage, wins: stages.wall.wins } : byFarm ? this.stateOf(profileId).boss : null };
    }
    if (kind === 'refine') {
      const refine = parseValorRefine(text, save);
      if (!refine) throw new Error(L`A análise parou antes do fim.`);
      return { refine };
    }
    if (kind === 'pets') {
      const pets = parseValorPets(text, save);
      if (!pets) throw new Error(L`A análise parou antes do fim.`);
      this.analyzed.set(profileId, save);
      return { pets, resultKind: kind, swaps: { ...IDLE_SWAPS } };
    }
    const result = parseValorAnalysis(text, Date.now(), Math.round((Date.now() - startedAt) / 1000), save);
    if (!result) throw new Error(L`A análise parou antes do fim.`);
    if (carry) result.transfers = carry.plan.gives.map(({ fromHeroId, toHeroId, fromLabel, toLabel, percent, mark, from, key, day }) => ({ fromHeroId, toHeroId, fromLabel, toLabel, fromLevel: 0, toLevel: 0, percent, ...(mark ? { mark, from, key } : {}), ...(carry!.plan.whole ? { toMark: carry!.plan.whole.mark } : {}), ...(day ? { day } : {}) }));
    // What is on the Market is not in the account yet: there is nothing to put on.
    // Neither is the hero that comes from another account: the team is put on at the end of the trades.
    const setup = kind !== 'market' && !carry?.plan.whole && !carry?.plan.guest && result.steps.length > 0 ? parseValorSetup(text) : null;
    if (setup) {
      this.wanted.set(profileId, setup);
      this.analyzed.set(profileId, save);
    }
    const total = (setup && valorActions(save, setup)?.length) ?? 0;
    if (market) {
      for (const buy of result.buys) {
        const row = market.rows.find(({ id }) => id === buy.id);
        buy.usual = row ? usualPrice(row, market.rows) : null;
      }
    }
    const seen = market && { readAt: market.at, read: market.rows.length, tested: offers.length, dia: page.dia };
    if (carry?.help) this.keepHelp(profileId, carry, result);
    const xp = carry ? { carry, orgTrades: withTrades({ ...this.stateOf(profileId), carry }).orgTrades } : {};
    return { ...xp, result, resultKind: kind, market: seen, boss: simulatedBoss(result, summary.frontier) ?? this.stateOf(profileId).boss, swaps: { ...IDLE_SWAPS, total, left: total } };
  }

  /** The other accounts open in the hub, read now from what the game saved, each with what its place lets it give. No page is touched. */
  private async otherAccounts(main: string): Promise<ValorAltSource[]> {
    const accounts = this.options.accounts?.() ?? [...this.panels.keys()].map((id) => ({ id, label: id, off: false }));
    const order = accounts.map(({ id }) => id);
    const above = order.slice(0, Math.max(0, order.indexOf(main)));
    const found: ValorAltSource[] = [];
    for (const { id, label, off } of accounts) {
      if (id === main || off || !this.panels.has(id)) continue;
      const save = (await this.read(id).catch(() => null))?.save;
      if (!save || save.length < MIN_SAVE_CHARS || !summarizeValorSave(save)) continue;
      const reserved = new Set(above.flatMap((one) => altReserved(this.stateOf(one).alt, id, Date.now())));
      found.push({ profileId: id, label, save, gives: altGives(order, main, id), reserved });
    }
    if (found.length === 0) throw new Error(L`Abra no hub pelo menos mais uma conta do ValorIdle: é das outras contas que saem os heróis e itens.`);
    return found;
  }

  private withFixed(profileId: string, save: string): string {
    return saveWithFixed(save, this.options.fixed?.(profileId));
  }

  /** Someone fixed is among the heroes these trades take out of an account. */
  fixedLeaves(moves: ReadonlyArray<{ kind: string; id: number; from: string }>): boolean {
    return moves.some(({ kind, id, from }) => kind === 'hero' && this.options.fixed?.(from)?.on.includes(id) === true);
  }

  /** The accounts that send EXP to this one, read now, without what an account above was already promised. No page is touched. */
  private async sendingAccounts(main: string): Promise<ValorHelpSource[]> {
    const accounts = this.options.accounts?.() ?? [];
    const from = this.senders()[main] ?? [];
    if (from.length === 0) throw new Error(L`Esta conta não recebe XP das outras: quem recebe são as primeiras da lista de perfis.`);
    const above = accounts.slice(0, Math.max(0, accounts.findIndex(({ id }) => id === main)));
    const found: ValorHelpSource[] = [];
    for (const id of from) {
      const save = this.panels.has(id) ? (await this.read(id).catch(() => null))?.save : null;
      if (!save || save.length < MIN_SAVE_CHARS || !summarizeValorSave(save)) continue;
      const promised = above.flatMap((one) => {
        const help = this.stateOf(one.id).carry?.help;
        return help && Date.now() - help.trades.finishedAt < RESERVE_MS ? help.trades.moves.filter((move) => move.from === id) : [];
      });
      found.push({ profileId: id, label: accounts.find((account) => account.id === id)!.label, save: this.withFixed(id, promised.length > 0 ? saveWithoutMoves(save, promised) : save) });
    }
    if (found.length === 0) throw new Error(L`Abra no hub as contas que mandam XP: nenhuma delas está aberta agora.`);
    return found;
  }

  /** Every account that takes part, in the order of the profiles, the main one first. No page is touched. */
  private async everyAccount(main: string, mainSave: string): Promise<ValorOrgSource[]> {
    const accounts = this.options.accounts?.() ?? [...this.panels.keys()].map((id) => ({ id, label: id, off: false }));
    const found: ValorOrgSource[] = [{ profileId: main, label: accounts.find(({ id }) => id === main)?.label ?? main, save: mainSave }];
    for (const { id, label, off } of accounts) {
      if (id === main || off || !this.panels.has(id)) continue;
      const save = (await this.read(id).catch(() => null))?.save;
      if (save && save.length >= MIN_SAVE_CHARS && summarizeValorSave(save)) found.push({ profileId: id, label, save });
    }
    if (found.length < 2) throw new Error(L`Abra no hub pelo menos mais uma conta do ValorIdle: é das outras contas que saem os heróis e itens.`);
    return found;
  }

  /** A trade was made: the accounts are read again before anything else touches what arrived. */
  traded(profileId: string, save: string): void {
    if (this.watchOrg(profileId, save) && !this.disposed) this.onStateChange();
  }

  /** Trades of the general analysis that the person already made. */
  private watchOrg(profileId: string, save: string): boolean {
    let changed = false;
    const held: { item: number[]; hero: number[] } = { item: [], hero: [] };
    for (const [main, state] of this.analyses) {
      const orgs = [state.org.items, state.org.heroes].flatMap((report) => report ?? []);
      const help = state.carry?.help;
      const { cycle } = state;
      const reports = [...orgs, ...(help ? [help.trades] : []), ...(cycle ? [{ moves: [...cycle.mates, ...(cycle.pieces?.moves ?? [])] }] : [])];
      if (reports.length === 0) continue;
      const orgNow = [...state.orgGone.filter((key) => !key.startsWith(`${profileId} `)), ...new Set(reports.flatMap((report) => orgGone(report, profileId, save)))].sort();
      const passing = reports.flatMap((report) => orgPassing(report, profileId, save));
      const awayNow = Object.fromEntries([...Object.entries(state.orgAway).filter(([, at]) => at !== profileId), ...passing.map((key) => [key, profileId] as const)].sort(([a], [b]) => (a < b ? -1 : 1)));
      for (const { item, hero } of orgs.map((report) => orgHolds(report, profileId, save, Date.now()))) {
        held.item.push(...item);
        held.hero.push(...hero);
      }
      if (help && Date.now() - help.trades.finishedAt < RESERVE_MS) held.hero.push(...helpHolds(help, save));
      if (cycle && Date.now() - cycle.finishedAt < RESERVE_MS) held.hero.push(...cycleHolds(cycle, profileId, save));
      if (orgNow.join() === state.orgGone.join() && JSON.stringify(awayNow) === JSON.stringify(state.orgAway)) continue;
      this.analyses.set(main, withTrades({ ...state, orgGone: orgNow, orgAway: awayNow }));
      changed = true;
    }
    this.orgHeld.set(profileId, held);
    return changed;
  }

  private keepOrg(profileId: string, reports: ValorOrgReports): void {
    if (!this.orgFile) return;
    try {
      writeDataFile(this.orgFile, JSON.stringify({ profileId, reports }));
    } catch (error) {
      console.error('[valoridle] general analysis not kept:', messageOf(error));
    }
  }

  private keepHelp(profileId: string, carry: ValorCarryReport, result: ValorAnalysisResult): void {
    if (!this.helpFile) return;
    const others = Object.fromEntries([...this.analyses].flatMap(([id, state]) => (state.carry?.help && state.result && state.resultKind === 'carryAll' ? [[id, { carry: state.carry, result: state.result }]] : [])));
    try {
      writeDataFile(this.helpFile, JSON.stringify({ ...others, [profileId]: { carry, result } }));
    } catch (error) {
      console.error('[valoridle] plan of EXP not kept:', messageOf(error));
    }
  }

  /** An account that changed since an ALT analysis read it: the screen says the answer is old. */
  private watchAlts(profileId: string, save: string): boolean {
    let changed = false;
    for (const [main, state] of this.analyses) {
      if (!state.alt) continue;
      const now = altChanged(state.alt, main, profileId, save);
      if (now === state.altChanged.includes(profileId)) continue;
      this.analyses.set(main, { ...state, altChanged: now ? [...state.altChanged, profileId] : state.altChanged.filter((id) => id !== profileId) });
      changed = true;
    }
    return changed;
  }

  private keepAlt(profileId: string, report: ValorAltReport): void {
    if (!this.altsFile) return;
    const all = Object.fromEntries([...this.analyses].flatMap(([id, { alt }]) => (alt ? [[id, alt]] : [])));
    try {
      writeDataFile(this.altsFile, JSON.stringify({ ...all, [profileId]: report }));
    } catch (error) {
      console.error('[valoridle] alt not kept:', messageOf(error));
    }
  }

  private memoryFile(profileId: string): string | null {
    return this.memoryDir && path.join(this.memoryDir, `${profileId.replace(/[^\w-]/g, '_')}.json`);
  }

  /** The fights kept from this account's last analysis, for the same build of the game. */
  private fightMemory(profileId: string, build: string): string | null {
    const file = this.memoryFile(profileId);
    try {
      const kept = file ? (JSON.parse(fs.readFileSync(file, 'utf8')) as { build?: unknown; fights?: unknown }) : null;
      return kept && kept.build === build && typeof kept.fights === 'string' ? kept.fights : null;
    } catch {
      return null;
    }
  }

  /** Keeps the fights of the last analysis on disk (a few MB a account). */
  private keepFightMemory(profileId: string, build: string, fights: string | null): void {
    const file = this.memoryFile(profileId);
    if (!file || fights === null) return;
    const temporary = `${file}.${process.pid}.tmp`;
    void fs.promises
      .mkdir(path.dirname(file), { recursive: true })
      .then(() => fs.promises.writeFile(temporary, JSON.stringify({ build, fights }), 'utf8'))
      .then(() => fs.promises.rename(temporary, file))
      .catch((error: unknown) => console.error('[valoridle] fight memory not kept:', messageOf(error)));
  }

  /**
   * One reading of the page. The save comes from the storage, which needs no drawing. The build is
   * looked for once per load, in the small scripts only: the game's own are megabytes long.
   */
  private async read(profileId: string, wants: ReadWants = {}): Promise<PageRead | null> {
    const contents = this.panels.get(profileId);
    if (!contents || contents.isDestroyed() || contents.isCrashed() || contents.isLoadingMainFrame()) return null;
    const rule = gameSaveRule(VALOR_GAME_ID, contents.getURL());
    if (!rule) return null;
    if (wants.wake) await this.options.wake?.(profileId).catch(() => undefined);
    if (contents.isDestroyed()) return null;
    const known = this.builds.get(contents) ?? null;
    // A kept simulation waits for the build: the farm's first look already brings it.
    const scan = !known && (wants.build === true || this.restored.has(profileId));
    const read: unknown = await Promise.race([
      contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [
        {
          code: `(() => {
            const screen = ${wants.screen === true} && (${wants.wake === true} || !document.hidden);
            const build = () => {
              for (const s of document.scripts) {
                if ((s.firstChild?.length ?? 0) > 4096) continue;
                const found = /SITE_BUILD\\s*=\\s*"(\\w+)"/.exec(s.textContent ?? '');
                if (found) return found[1];
              }
              return null;
            };
            return {
              save: (${readSaveFromStorage.toString()})(localStorage, ${JSON.stringify(rule.keyPattern)}),
              build: ${scan} ? build() : null,
              collect: screen && document.querySelector('button.nv[data-tab="mercado"]') ? Number(document.querySelector('button.nv[data-tab="mercado"] .tb:not(.sn)')?.textContent) || 0 : null,
              dia: screen ? (document.querySelector('.topbar .cur.dia') ?? document.querySelector('.mk-wal .mk-cur.dia'))?.textContent ?? '' : null,
              market: ${wants.market ? `(${readValorMarket.toString()})(document)` : '[]'},
            };
          })()`,
        },
      ]),
      new Promise((resolve) => setTimeout(resolve, READ_TIMEOUT_MS, null)),
    ]);
    if (!read || typeof read !== 'object') return null;
    const { save, build, market, dia, collect } = read as Record<string, unknown>;
    const found = typeof build === 'string' && build ? build : null;
    if (found && !contents.isDestroyed()) this.builds.set(contents, found);
    const pageBuild = known ?? found;
    if (pageBuild) this.confirmBuild(profileId, pageBuild);
    return {
      save: typeof save === 'string' ? save : null,
      build: pageBuild,
      market: Array.isArray(market) ? (market as ValorMarketRow[]) : [],
      dia: typeof dia === 'string' ? shortNumber(dia) : null,
      collect: typeof collect === 'number' ? collect : null,
    };
  }

  /** Puts the account, with the context another AI needs, in the clipboard. */
  async copyContext(profileId: string): Promise<ValorCopyReport> {
    const page = await this.read(profileId, { screen: true, wake: true, market: true, build: true });
    if (page?.save) await this.refreshNames(page.save, page.build);
    const context = page?.save ? valorContext(page.save, page.market, Date.now(), page.build) : null;
    if (!context) throw new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
    clipboard.writeText(context.text);
    return context.report;
  }

  /**
   * Puts on exactly what the analysis on screen shows, or goes back to how it was before. Several
   * accounts go at the same time: the one that fails says why in its own state and the rest go on.
   */
  async applySwaps(profileIds: readonly string[], undo: boolean, part: ValorPart = 'all'): Promise<void> {
    const setups = undo ? this.before : this.wanted;
    const ready = profileIds.filter((id) => setups.has(id) && this.stateOf(id).status === 'idle' && !this.isApplying(id));
    if (ready.length === 0) throw new Error(profileIds.some((id) => this.isApplying(id)) ? L`Espere as trocas terminarem.` : L`Analise esta conta primeiro.`);
    for (const id of ready) this.change(id, { swaps: { ...this.stateOf(id).swaps, status: 'queued', error: null } });
    await Promise.all(
      ready.map(async (id) => {
        const { total, canUndo } = this.stateOf(id).swaps;
        try {
          await this.onPage(id, () => this.applyTo(id, setups.get(id)!, undo, part));
        } catch (error) {
          const { swaps } = this.stateOf(id);
          // Stopped before the first click: nothing changed, so what could be undone still can.
          const started = swaps.status === 'running';
          this.change(id, { swaps: { status: 'partial', left: started ? swaps.left : total, total: started ? swaps.total : total, canUndo: started ? swaps.canUndo : canUndo, error: messageOf(error) } });
        }
      }),
    );
  }

  /** One click of the person: the best idle piece of the account in each empty place of the team. Nobody loses a piece. */
  async fillTeam(profileId: string): Promise<void> {
    if (this.isApplying(profileId)) throw new Error(L`Espere as trocas terminarem.`);
    await this.onPage(profileId, async () => {
      const save = await freshValorSave(this.deps, profileId);
      const setup = fillGaps(save);
      if (!setup) throw new Error(L`Não há peça solta para as vagas vazias desta conta.`);
      if (!valorActions(save, setup)) throw new Error(L`Um herói do time está em expedição: preencha as vagas quando ele voltar.`);
      await applyValorSetup(this.deps, profileId, setup);
    });
  }

  /** Puts on the pets of one goal of the last pet analysis; heroes, items and skills stay as they are. */
  async applyPets(profileId: string, goal: ValorPetGoal): Promise<void> {
    const { pets, resultKind } = this.stateOf(profileId);
    const save = this.analyzed.get(profileId);
    const now = save && resultKind === 'pets' ? setupOfSave(save) : null;
    if (!pets || !now) throw new Error(L`Analise esta conta primeiro.`);
    if (this.isApplying(profileId)) throw new Error(L`Espere as trocas terminarem.`);
    const setup: ValorSetup = { party: now.party, heroes: Object.fromEntries(pets[goal].rows.filter((row) => row.key).map((row) => [row.heroId, { pt: row.key }])) };
    this.wanted.set(profileId, setup);
    this.change(profileId, { pets: { ...pets, applied: goal } });
    await this.applySwaps([profileId], false);
  }

  private async applyTo(profileId: string, whole: ValorSetup, undo: boolean, part: ValorPart): Promise<void> {
    const start = await freshValorSave(this.deps, profileId);
    const analyzed = this.analyzed.get(profileId);
    const refine = this.stateOf(profileId).result?.refine;
    if (!undo && analyzed && changedSinceAnalysis(analyzed, start, whole, refine)) throw new Error(L`A conta mudou desde a análise: analise de novo antes de aplicar.`);
    const setup = undo ? whole : filterValorSetup(start, whole, part);
    if (!setup) throw new Error(L`A conta mudou desde a análise: analise de novo antes de aplicar.`);
    const now = setupOfSave(start);
    let total = 0;
    const report = (status: ValorAnalysisState['swaps']['status'], left: number): void =>
      this.change(profileId, { swaps: { status, left, total, canUndo: !undo && this.before.has(profileId), error: null } });
    await applyValorSetup(this.deps, profileId, setup, {
      strict: undo,
      onProgress: (left, all) => {
        // One part after the other, or a second try, still goes back to the first start.
        if (!undo && now && !this.before.has(profileId)) this.before.set(profileId, now);
        total = all;
        // The farm's simulation of this account would describe the old team: it starts over after this.
        if (all > 0 && this.farmRunning === profileId) this.preemptFarm();
        // Another team fights from now on: the chance measured with the old one no longer holds.
        this.change(profileId, { boss: null });
        report('running', left);
      },
    });
    if (undo) this.before.delete(profileId);
    // After one part, or after undoing, there is still something of the analysis to put on.
    const wanted = this.wanted.get(profileId);
    const save = wanted && (undo || part !== 'all') ? await this.readSave(profileId) : null;
    report(undo ? 'undone' : 'done', save && wanted ? (valorActions(save, wanted)?.length ?? 0) : 0);
  }

  /** One click of the person: plays the chosen stage, or goes back to the frontier (null). */
  async goToStage(profileId: string, stage: number | null): Promise<void> {
    // Asked again before its turn came: only the last choice counts.
    const choice = {};
    this.moves.set(profileId, choice);
    this.change(profileId, { moving: 'now' });
    try {
      await this.onPage(profileId, async () => {
        if (this.moves.get(profileId) !== choice) return;
        const save = await goToValorStage(this.deps, profileId, stage, () => this.stateOf(profileId).moving !== 'late' && this.change(profileId, { moving: 'late' }));
        const now = summarizeValorSave(save);
        if (now) this.summaries.set(profileId, now);
      });
    } finally {
      if (this.moves.get(profileId) === choice) {
        this.moves.delete(profileId);
        this.change(profileId, { moving: null });
      }
    }
  }

  /** For the actions and the farm (valor-actions.ts, valoridle-farm.ts): the save alone, without waking the page. */
  async readSave(profileId: string): Promise<string | null> {
    return (await this.read(profileId).catch(() => null))?.save ?? null;
  }

  /** The page of an account, awake; null while it is closed or loading. */
  private async openPage(profileId: string, awake = true): Promise<WebContents | null> {
    const open = (contents: WebContents | undefined): contents is WebContents =>
      !!contents && !contents.isDestroyed() && !contents.isCrashed() && !contents.isLoadingMainFrame() && !!gameSaveRule(VALOR_GAME_ID, contents.getURL());
    if (!open(this.panels.get(profileId))) return null;
    if (awake) await this.options.wake?.(profileId).catch(() => undefined);
    const contents = this.panels.get(profileId);
    return open(contents) ? contents : null;
  }

  /** Reads or changes the screen of the game: a sleeping page is woken first, or the drawing would be old. */
  private async inPage<T>(profileId: string, code: string, awake = true): Promise<T | null> {
    const contents = await this.openPage(profileId, awake);
    if (!contents) return null;
    const run = contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code }]) as Promise<T>;
    return Promise.race([run.catch(() => null), new Promise<null>((resolve) => setTimeout(resolve, READ_TIMEOUT_MS, null))]);
  }

  /** What the game shows of its friends and trades. */
  tradePage(profileId: string): Promise<ValorTradePage | null> {
    return this.inPage<ValorTradePage>(profileId, `(${readValorTrade.toString()})(document)`);
  }

  /** A button of the trade window. Unlike `press`, the window stays open: the person has to see it. */
  async tapTrade(profileId: string, button: TradeButton): Promise<void> {
    if (!(await this.openPage(profileId))) throw new Error(L`O jogo fechou no meio das trocas.`);
    await this.inPage(profileId, `(${pressValorAction.toString()})(document, ${JSON.stringify(button)})`);
    await new Promise((resolve) => setTimeout(resolve, PRESS_GAP_MS));
  }

  /**
   * One script that looks and presses: nothing of the person nor of the game fits in between. Never in a page
   * that is loading, or the click would wait and land in the next one; and a page that wakes up later than
   * the hub waited does nothing.
   */
  private async inOneGo<T extends string>(profileId: string, code: (until: number) => string, go: () => void): Promise<T> {
    const contents = await this.openPage(profileId);
    if (!contents) throw new Error(L`O jogo fechou no meio das trocas.`);
    go();
    const silent = (): Error => new Error(L`O jogo parou de responder: recarregue a conta e tente de novo.`);
    let limit: NodeJS.Timeout | undefined;
    const answer: unknown = await Promise.race([
      contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code: code(Date.now() + PRESS_LIMIT_MS - PRESS_MARGIN_MS) }]),
      new Promise((_resolve, reject) => (limit = setTimeout(() => reject(silent()), PRESS_LIMIT_MS))),
    ]).finally(() => clearTimeout(limit));
    if (typeof answer !== 'string') throw silent();
    await new Promise((resolve) => setTimeout(resolve, PRESS_GAP_MS));
    return answer as T;
  }

  /** A click that spends or consumes. */
  spend(profileId: string, order: ValorSpend, go: () => void): Promise<ValorSpent> {
    return this.inOneGo(profileId, (until) => `(${spendInPage.toString()})(document, ${JSON.stringify(order)}, ${until}, ${pressValorAction.toString()}, ${readValorPage.toString()})`, go);
  }

  /** One object into one trade. */
  putInTrade(profileId: string, put: ValorTradePut, go: () => void): Promise<ValorTradePlaced> {
    return this.inOneGo(profileId, (until) => `(${placeInPage.toString()})(document, ${JSON.stringify(put)}, ${until}, ${pressValorAction.toString()}, ${readValorTrade.toString()}, ${readValorPage.toString()})`, go);
  }

  /** Confirms one trade between the person's own accounts; only asked when they turned it on. */
  acceptTrade(profileId: string, order: ValorTradeAccept, go: () => void): Promise<ValorTradeAccepted> {
    return this.inOneGo(profileId, (until) => `(${acceptInPage.toString()})(document, ${JSON.stringify(order)}, ${until}, ${pressValorAction.toString()}, ${readValorTrade.toString()}, ${readValorPage.toString()})`, go);
  }

  /** What is on the screen of the game: null while the account is closed or loading. */
  async inspect(profileId: string): Promise<ValorPageState | null> {
    return this.inPage<ValorPageState>(profileId, `(${readValorPage.toString()})(document)`);
  }

  /**
   * A routine look: a sleeping page stays asleep, because waking it makes the game send its save and call
   * its server. Only the fight tag may be old by then, so that one is confirmed awake.
   */
  async glance(profileId: string): Promise<ValorPageState | null> {
    const page = await this.inPage<ValorPageState>(profileId, `(${readValorPage.toString()})(document)`, false);
    return page?.fight && page.hidden ? this.inspect(profileId) : page;
  }

  /** Items the last analysis puts on or refines, or that the general one counts on: combining leaves them alone. */
  keepIds(profileId: string): number[] {
    return [...valorKeepIds(this.wanted.get(profileId) ?? null, this.stateOf(profileId).result?.refine), ...(this.orgHeld.get(profileId)?.item ?? [])];
  }

  /** Heroes of the team the last analysis chose: never consumed by a transfer. */
  keepHeroes(profileId: string): number[] {
    return [...(this.wanted.get(profileId)?.party ?? []).filter(Boolean), ...(this.orgHeld.get(profileId)?.hero ?? [])];
  }

  /** Pets the last analyses chose, for any goal: combining leaves them alone. */
  keepPets(profileId: string): string[] {
    const { pets } = this.stateOf(profileId);
    const chosen = pets ? VALOR_PET_GOALS.flatMap((goal) => pets[goal].rows.map((row) => row.key)) : [];
    return [...new Set([...Object.values(this.wanted.get(profileId)?.heroes ?? {}).map((hero) => hero.pt ?? ''), ...chosen])].filter(Boolean);
  }

  async press(profileId: string, action: ValorAction): Promise<void> {
    const contents = this.panels.get(profileId);
    if (!contents || contents.isDestroyed() || contents.isCrashed() || !gameSaveRule(VALOR_GAME_ID, contents.getURL())) throw new Error(L`O jogo fechou no meio das trocas.`);
    await this.options.wake?.(profileId).catch(() => undefined);
    if (contents.isDestroyed()) throw new Error(L`O jogo fechou no meio das trocas.`);
    // Each change opens a window in the game (the hero, or "pass the items?"): it is closed unanswered.
    // A switch opens none, and must leave alone the one the person may have open.
    const code = (action.chg ? [action] : [action, { act: 'closeModal' }]).map((step) => `(${pressValorAction.toString()})(document, ${JSON.stringify(step)});`).join('');
    let limit: NodeJS.Timeout | undefined;
    try {
      // Without a limit, a frozen page would keep the turn of the account until the hub closes.
      await Promise.race([
        contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code }]),
        new Promise((_resolve, reject) => {
          limit = setTimeout(() => reject(new Error(L`O jogo parou de responder: recarregue a conta e tente de novo.`)), PRESS_LIMIT_MS);
        }),
      ]);
    } finally {
      clearTimeout(limit);
    }
    await new Promise((resolve) => setTimeout(resolve, PRESS_GAP_MS));
  }

  /** The summary of each account; the screen hears only of what changed. Never wakes a page. */
  private async poll(): Promise<void> {
    if (this.disposed || this.panels.size === 0) return;
    let changed = false;
    await Promise.allSettled(
      [...this.panels.keys()].map(async (profileId) => {
        const page = await this.read(profileId, { screen: true, build: true });
        if (!page || this.disposed || !this.panels.has(profileId)) return;
        const was = this.summaries.get(profileId);
        const summary = page.save ? summarizeValorSave(page.save) : null;
        // A sleeping page draws nothing new: the number read while awake stays.
        const next = summary && { ...summary, toCollect: page.collect ?? was?.toCollect };
        if (next) this.summaries.set(profileId, next);
        else this.summaries.delete(profileId);
        if (JSON.stringify(next ?? null) !== JSON.stringify(was ?? null)) changed = true;
        this.watchSaving(profileId, summary?.savedAt ?? null);
        if (page.save && summary && this.watchAlts(profileId, page.save)) changed = true;
        if (page.save && summary && this.watchOrg(profileId, page.save)) changed = true;
      }),
    );
    if (changed && !this.disposed) this.onStateChange();
  }

  /** Safety net: a page that answers but stopped saving is told to whoever keeps pages awake. */
  private watchSaving(profileId: string, savedAt: number | null): void {
    const now = Date.now();
    const last = this.saving.get(profileId);
    if (savedAt === null) {
      this.saving.delete(profileId);
      return;
    }
    if (!last || last.savedAt !== savedAt) {
      this.saving.set(profileId, { savedAt, seen: now, looks: 1, told: false });
      if (last?.told) this.options.saving?.(profileId);
      return;
    }
    last.looks += 1;
    // The clock alone is not enough: after the PC slept for an hour, the first look finds an old save in a healthy game.
    if (last.looks < STALL_LOOKS || now - last.seen < STALL_MS) return;
    last.told = true;
    this.options.stalled?.(profileId);
  }
}
