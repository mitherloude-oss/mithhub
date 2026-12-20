import * as fs from 'node:fs';
import * as path from 'node:path';
import { clipboard, type WebContents } from 'electron';
import { gameSaveRule, readSaveFromStorage } from '../shared/game-saves';
import { L } from '../shared/messages';
import { VALOR_GAME_ID } from '../shared/summary';
import { bestOffers, defaultValorMarket, matchesValorMarket, pickOffers, pressValorMarket, readValorMarketPage, sellerMark, showValorListing, type ValorMarketFilters, type ValorMarketPage } from '../shared/valor-market';
import { readValorPage, type ValorPageState } from '../shared/valoridle-jobs';
import { createExclusive, type RunExclusive } from './valor-actions';
import { goToListing, readMarketOf, type ValorMarketDeps } from './valor-market';
import { applyValorSetup, assertValorReady, changedSinceAnalysis, freshValorSave, goToValorStage } from './valor-apply';
import { loadValorGame, startValorLab, type ValorLabJob } from './valor-lab';
import {
  emptyValorAnalysis,
  parseValorAnalysis,
  parseValorPets, parseValorStages,
  simulatedBoss,
  summarizeValorSave,
  type ValorAnalysisKind,
  type ValorAnalysisState, type ValorPetGoal,
  type ValorIdleSnapshot,
  type ValorIdleSummary,
} from '../shared/valoridle';
import { usualPrice, valorWorth } from '../shared/valor-worth';
import { readValorMarket, useValorData, valorContext, valorDataBuild, valorSlotName, type ValorCopyReport, type ValorMarketRow } from '../shared/valoridle-export';
import { parseValorSave, valorKeepIds } from '../shared/valoridle-actions';
import { filterValorSetup, parseValorSetup, pressValorAction, setupOfSave, valorActions, type ValorAction, type ValorPart, type ValorSetup } from '../shared/valoridle-swaps';

const POLL_INTERVAL_MS = 60_000;
const FIRST_READ_MS = 8_000;
const READ_TIMEOUT_MS = 5_000;
/** A PC with few cores takes several times longer than a fast one. */
const ANALYSIS_TIMEOUT_MS = 25 * 60_000;
const DATA_TIMEOUT_MS = 60_000;
const ISOLATED_WORLD_ID = 1003;
// A new account's save is small: the content is what is checked.
const MIN_SAVE_CHARS = 200;
const PRESS_GAP_MS = 450;
const PRESS_LIMIT_MS = 15_000;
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
  /** Number on the Market tab. */
  collect: number;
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
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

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

/** Looks at the ValorIdle panels already open in the hub and runs the local analysis tool on request. */
/** The stages take about 5 seconds; a slow computer or a first download takes more. */
const STAGES_WAIT_MS = 60_000;

export class ValorIdleManager {
  private readonly panels = new Map<string, WebContents>();
  private readonly summaries = new Map<string, ValorIdleSummary>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly interval: NodeJS.Timeout;
  private readonly analyses = new Map<string, ValorAnalysisState>();
  private readonly waiting: WaitingJob[] = [];
  private simulating = false;
  private stopLab: (() => void) | null = null;
  private stoppedByUser = false;
  private disposed = false;
  /** By account: the team its last analysis chose, and the setup to go back to after applying it. */
  private readonly wanted = new Map<string, ValorSetup>();
  private readonly before = new Map<string, ValorSetup>();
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
  ) {
    this.interval = setInterval(() => void this.poll(), POLL_INTERVAL_MS);
  }

  get snapshot(): ValorIdleSnapshot {
    return { profiles: Object.fromEntries(this.summaries), analyses: Object.fromEntries(this.analyses), readingMarket: this.reading };
  }

  observe(profileId: string, contents: WebContents): void {
    if (this.disposed) return;
    this.panels.set(profileId, contents);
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
      if (this.summaries.delete(profileId) && !this.disposed) this.onStateChange();
    });
  }

  /** Puts the accounts in line for the simulator, which takes one at a time. */
  async analyze(profileIds: readonly string[], kind: ValorAnalysisKind = 'new', allRarities = false): Promise<void> {
    const free = profileIds.filter((id) => this.stateOf(id).status === 'idle' && !this.isApplying(id));
    if (free.length === 0) throw new Error(profileIds.some((id) => this.isApplying(id)) ? L`Espere as trocas terminarem.` : L`A análise já está rodando.`);
    for (const id of free) {
      this.change(id, { status: 'queued', startedAt: null, kind, error: null, timing: { ...this.stateOf(id).timing, [kind]: { queuedAt: Date.now(), startedAt: null, finishedAt: null } }, ...(kind === 'stages' ? { stages: null } : kind === 'worth' ? { worth: null } : { result: null, resultKind: null, market: null, pets: null, swaps: { ...IDLE_SWAPS } }) });
      if (kind === 'stages' || kind === 'worth') continue;
      this.wanted.delete(id);
      this.before.delete(id);
      this.analyzed.delete(id);
    }
    let market: MarketReading | null = null;
    if (kind === 'market' || kind === 'worth') {
      // The prices need everything that is for sale, not what the person is looking for.
      const turn = this.marketTurn.then(() => this.readMarket(kind === 'worth' ? defaultValorMarket() : this.marketFilters()));
      this.marketTurn = turn.catch(() => undefined);
      try {
        market = await turn;
      } catch (error) {
        for (const id of free) this.change(id, { status: 'idle', error: messageOf(error), ...this.timed(id, kind, true) });
        return;
      }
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
    for (const profileId of free) this.waiting.push({ profileId, kind, allRarities, market });
    void this.simulateAll();
  }

  /** For the farm: the stages only, when nobody is using the simulator, and never waiting long. */
  async simulateStages(profileId: string): Promise<void> {
    if (this.simulating || this.stateOf(profileId).status !== 'idle' || this.isApplying(profileId)) return;
    await this.analyze([profileId], 'stages');
    for (let waited = 0; waited < STAGES_WAIT_MS && !this.disposed && this.stateOf(profileId).status !== 'idle'; waited += 500) await new Promise((resolve) => setTimeout(resolve, 500));
  }

  /** João's stop button: the line empties and the running analysis ends without an error. */
  stopAnalyses(): void {
    for (const job of this.waiting.splice(0)) this.change(job.profileId, { status: 'idle' });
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
      this.change(job.profileId, { status: 'running', startedAt: Date.now(), ...this.timed(job.profileId, job.kind, false) });
      let changes: Partial<ValorAnalysisState>;
      try {
        changes = await this.simulate(job);
      } catch (error) {
        changes = this.stoppedByUser ? {} : { error: messageOf(error) };
        this.stoppedByUser = false;
      }
      this.change(job.profileId, { status: 'idle', ...changes, ...this.timed(job.profileId, job.kind, true) });
    }
    this.simulating = false;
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
      const rows = await this.runExclusive(reader, () => readMarketOf(this.marketDeps, reader, filters, show));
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
    const buy = this.stateOf(profileId).result?.buys.find(({ id }) => id === listing);
    if (!buy) throw new Error(L`Analise esta conta primeiro.`);
    const seen = await this.runExclusive(profileId, () => goToListing(this.marketDeps, profileId, buy));
    // What was read is already old: the next analysis looks again.
    if (seen === 'gone') this.lastMarket = null;
    return seen;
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
      const game = await loadValorGame(this.labDir);
      if (game.build === valorDataBuild()) return;
      const text = await startValorLab(game, { entry: 'dados.js', args: [], files: { save } }, DATA_TIMEOUT_MS).result;
      if (useValorData(text)) await fs.promises.writeFile(file, text, 'utf8');
    } catch (error) {
      console.error('[valoridle] names not refreshed:', error instanceof Error ? error.message : error);
    }
  }

  /** Reads the account and fights with it in the isolated simulator. */
  private async simulate({ profileId, kind, allRarities, market }: WaitingJob): Promise<Partial<ValorAnalysisState>> {
    const page = await this.read(profileId);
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
    await this.keepSave(save);
    const options: Record<ValorAnalysisKind, string[]> = {
      new: [],
      all: ['--itens', 'todos', '--herois', 'todos'],
      market: ['--mercado', 'market'],
      stages: [],
      pets: [],
      worth: [],
    };
    const job: ValorLabJob = {
      entry: kind === 'stages' ? 'fases.js' : kind === 'pets' ? 'pets.js' : 'triagem.js',
      args: ['save', ...options[kind], ...(allRarities && kind !== 'stages' && kind !== 'pets' ? ['--minr', '0'] : [])],
      files: { save, market: JSON.stringify(offers) },
    };
    const startedAt = Date.now();
    const game = await loadValorGame(this.labDir).catch(() => null);
    if (!game) throw new Error(L`Não consegui baixar o código do jogo para simular. Confira a internet e tente de novo.`);
    if (this.disposed) return {};
    let text: string;
    try {
      const lab = startValorLab(game, job, ANALYSIS_TIMEOUT_MS);
      this.stopLab = lab.stop;
      text = await lab.result;
    } catch (error) {
      console.error('[valoridle] analysis stopped:', messageOf(error));
      throw new Error(L`A análise parou antes do fim.`);
    } finally {
      this.stopLab = null;
    }
    if (kind === 'stages') {
      const stages = parseValorStages(text);
      if (!stages) throw new Error(L`A análise parou antes do fim.`);
      return { stages, boss: stages.wall && { stage: stages.wall.stage, wins: stages.wall.wins } };
    }
    if (kind === 'pets') {
      const pets = parseValorPets(text, save);
      if (!pets) throw new Error(L`A análise parou antes do fim.`);
      this.analyzed.set(profileId, save);
      return { pets, resultKind: kind, swaps: { ...IDLE_SWAPS } };
    }
    const result = parseValorAnalysis(text, Date.now(), Math.round((Date.now() - startedAt) / 1000), save);
    if (!result) throw new Error(L`A análise parou antes do fim.`);
    // What is on the Market is not in the account yet: there is nothing to put on.
    const setup = kind !== 'market' && result.steps.length > 0 ? parseValorSetup(text) : null;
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
    return { result, resultKind: kind, market: seen, boss: simulatedBoss(result, summary.frontier) ?? this.stateOf(profileId).boss, swaps: { ...IDLE_SWAPS, total, left: total } };
  }

  private async read(profileId: string, withMarket = false): Promise<PageRead | null> {
    const contents = this.panels.get(profileId);
    if (!contents || contents.isDestroyed() || contents.isCrashed() || contents.isLoadingMainFrame()) return null;
    const rule = gameSaveRule(VALOR_GAME_ID, contents.getURL());
    if (!rule) return null;
    const read: unknown = await Promise.race([
      contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [
        {
          code: `(() => ({
            save: (${readSaveFromStorage.toString()})(localStorage, ${JSON.stringify(rule.keyPattern)}),
            build: [...document.scripts].map((s) => /SITE_BUILD\\s*=\\s*"(\\w+)"/.exec(s.textContent)?.[1]).find(Boolean) ?? null,
            collect: Number(document.querySelector('button.nv[data-tab="mercado"] .tb:not(.sn)')?.textContent) || 0,
            dia: (document.querySelector('.topbar .cur.dia') ?? document.querySelector('.mk-wal .mk-cur.dia'))?.textContent ?? '',
            market: ${withMarket ? `(${readValorMarket.toString()})(document)` : '[]'},
          }))()`,
        },
      ]),
      new Promise((resolve) => setTimeout(resolve, READ_TIMEOUT_MS, null)),
    ]);
    if (!read || typeof read !== 'object') return null;
    const { save, build, market, dia, collect } = read as Record<string, unknown>;
    return {
      save: typeof save === 'string' ? save : null,
      build: typeof build === 'string' ? build : null,
      market: Array.isArray(market) ? (market as ValorMarketRow[]) : [],
      dia: typeof dia === 'string' ? shortNumber(dia) : null,
      collect: typeof collect === 'number' ? collect : 0,
    };
  }

  /** Puts the account, with the context another AI needs, in the clipboard. */
  async copyContext(profileId: string): Promise<ValorCopyReport> {
    const page = await this.read(profileId, true);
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
          await this.runExclusive(id, () => this.applyTo(id, setups.get(id)!, undo, part));
        } catch (error) {
          const { swaps } = this.stateOf(id);
          // Stopped before the first click: nothing changed, so what could be undone still can.
          const started = swaps.status === 'running';
          this.change(id, { swaps: { status: 'partial', left: started ? swaps.left : total, total: started ? swaps.total : total, canUndo: started ? swaps.canUndo : canUndo, error: messageOf(error) } });
        }
      }),
    );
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
      await this.runExclusive(profileId, async () => {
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

  /** For the actions and the farm (valor-actions.ts, valoridle-farm.ts). */
  async readSave(profileId: string): Promise<string | null> {
    return (await this.read(profileId).catch(() => null))?.save ?? null;
  }

  private async inPage<T>(profileId: string, code: string): Promise<T | null> {
    const contents = this.panels.get(profileId);
    if (!contents || contents.isDestroyed() || contents.isCrashed() || contents.isLoadingMainFrame() || !gameSaveRule(VALOR_GAME_ID, contents.getURL())) return null;
    const run = contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code }]) as Promise<T>;
    return Promise.race([run.catch(() => null), new Promise<null>((resolve) => setTimeout(resolve, READ_TIMEOUT_MS, null))]);
  }

  /** What is on the screen of the game: null while the account is closed or loading. */
  async inspect(profileId: string): Promise<ValorPageState | null> {
    return this.inPage<ValorPageState>(profileId, `(${readValorPage.toString()})(document)`);
  }

  /** Items the last analysis puts on or refines: combining leaves them alone. */
  keepIds(profileId: string): number[] {
    return valorKeepIds(this.wanted.get(profileId) ?? null, this.stateOf(profileId).result?.refine);
  }

  /** Heroes of the team the last analysis chose: never consumed by a transfer. */
  keepHeroes(profileId: string): number[] {
    return (this.wanted.get(profileId)?.party ?? []).filter(Boolean);
  }

  async press(profileId: string, action: ValorAction): Promise<void> {
    const contents = this.panels.get(profileId);
    if (!contents || contents.isDestroyed() || contents.isCrashed() || !gameSaveRule(VALOR_GAME_ID, contents.getURL())) throw new Error(L`O jogo fechou no meio das trocas.`);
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

  private async poll(): Promise<void> {
    if (this.disposed || this.panels.size === 0) return;
    await Promise.allSettled(
      [...this.panels.keys()].map(async (profileId) => {
        const page = await this.read(profileId);
        if (!page || this.disposed || !this.panels.has(profileId)) return;
        const summary = page.save ? summarizeValorSave(page.save) : null;
        if (summary) this.summaries.set(profileId, { ...summary, toCollect: page.collect });
        else this.summaries.delete(profileId);
      }),
    );
    if (!this.disposed) this.onStateChange();
  }
}
