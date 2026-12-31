import type { IdleViewerApi } from '../shared/ipc.js';
import type { GameConfig, ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorPetGoal, ValorAnalysisKind, ValorAnalysisResult, ValorAnalysisState, ValorIdleSummary, ValorTiming } from '../shared/valoridle.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { card, choices, compare, group, howItWorks, notice, progress, readStep, risk, thing, tiles } from './panel-parts.js';
import { keepFolds, patch } from './simple-view.js';
import type { IconName } from './icons.js';
import type { ValorPlan } from '../shared/valoridle-actions.js';
import type { ValorTradeStep } from '../shared/valor-trade.js';
import type { ValorPart } from '../shared/valoridle-swaps.js';
import { ValorAltView, type AltDonor } from './valor-alt-view.js';
import { carryBase, carryView, carryWhy, fixedCard } from './valor-carry-view.js';
import { cycleView, modeChoice } from './valor-cycle-view.js';
import type { ValorCycleRound } from '../shared/valor-cycle.js';
import { orgView } from './valor-org-view.js';
import { ValorMarketView } from './valor-market-view.js';
import { VALOR_ACTION_TOOLS, VALOR_PART_CHOICES, valorActionName, ValorActionsView, valorPartName, type ValorActionTool } from './valor-actions-view.js';

const GAME_ID = 'valoridle';
/** From this lead on, the analyses that put everyone at the same level no longer see the team as it fights. */
const CARRY_LEAD = 50;
const ALL = '*';

const lang = (): string => document.documentElement.lang || 'pt-BR';
const short = (value: number): string => compactNumber(value, lang());
/** 45 s, 3 min 12 s, 1 h 4 min: the same in every language of the app. */
const duration = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
};
const percent = (value: number): string => `${Math.round(value * 100)}%`;

export const VALOR_TOOLS = ['new', 'carry', 'alt', 'stages', 'market', 'copy', ...VALOR_ACTION_TOOLS] as const;
export type ValorTool = (typeof VALOR_TOOLS)[number];

const isAction = (tool: ValorTool): tool is ValorActionTool => (VALOR_ACTION_TOOLS as readonly string[]).includes(tool);

export const VALOR_TOOL_ICONS: Record<ValorTool, IconName> = { new: 'search', carry: 'trend', alt: 'people', stages: 'trend', market: 'tag', copy: 'copy', refine: 'edit', fuse: 'plus', chests: 'box', farm: 'play' };

export function valorToolName(tool: ValorTool): string {
  if (isAction(tool)) return valorActionName(tool);
  switch (tool) {
    case 'new':
      return L`Analisar conta`;
    case 'carry':
      return L`Passar XP`;
    case 'alt':
      return L`Análise ALT`;
    case 'stages':
      return L`Melhor fase para XP`;
    case 'market':
      return L`Analisar mercado`;
    default:
      return L`Copiar para a IA`;
  }
}

/** What of the account to analyze: 'new' is everything, one list for heroes, skills, items and pets. */
const VALOR_SCOPES = ['new', 'heroes', 'items', 'pets'] as const;
/** Items and pets can be on at the same time: then they fight together. */
type ValorScope = (typeof VALOR_SCOPES)[number] | 'itemsPets';
const scopeName = (scope: (typeof VALOR_SCOPES)[number]): string => ({ new: L`Tudo`, heroes: L`Só heróis`, items: L`Itens`, pets: L`Pets` })[scope];
const pressedScopes = (scope: ValorScope): ReadonlyArray<(typeof VALOR_SCOPES)[number]> => (scope === 'itemsPets' ? ['items', 'pets'] : [scope]);
/** The scope after a click: items and pets turn on and off on their own, and one of them always stays on. */
function nextScope(now: ValorScope, clicked: (typeof VALOR_SCOPES)[number]): ValorScope {
  if (clicked !== 'items' && clicked !== 'pets') return clicked;
  const other = clicked === 'items' ? 'pets' : 'items';
  return now === other ? 'itemsPets' : now === 'itemsPets' ? other : clicked;
}

/** ValorIdle's panel beside the game: one tool at a time, always about one account. */
export class ValorToolsWindow {
  private readonly root = h('aside', 'bm-side hidden');
  private readonly title = h('h2', 'bm-title');
  /** Whose numbers these are, always in sight. */
  private readonly account = h('span', 'vt-account');
  private readonly tabs = h('div', 'modal-tabs bm-tabs');
  private readonly intro = h('p', 'bm-note');
  private readonly action = h('button', 'btn btn-primary btn-sm') as HTMLButtonElement;
  /** Next to the button of the account: stops the analysis that runs and empties the line. */
  private readonly stopBtn = h('button', 'btn btn-secondary btn-sm') as HTMLButtonElement;
  private readonly body = h('div', 'vt-result');
  /** For screen readers: how the analysis goes, in one short line. */
  private readonly said = h('p', 'sr-only');
  /** Times that go on by themselves: each second only their text changes, never the buttons and boxes around them. */
  private readonly clocks = new Map<HTMLElement, () => string>();
  /** Tool and account the body was drawn for. */
  private drawn = '';
  private readonly swaps = h('div', 'vt-result');
  private readonly all = h('div', 'vt-result');
  /** Lists of changes of other accounts the person opened. */
  private readonly openLists = new Set<string>();
  private readonly rarities = h('input', '') as HTMLInputElement;
  private readonly raritiesText = h('span', '');
  private readonly raritiesRow = h('label', 'bm-note', this.rarities, ' ', this.raritiesText);
  private readonly closeBtn = h('button', 'modal-close-btn', '✕') as HTMLButtonElement;
  private readonly scroller: HTMLElement;
  private tool: ValorTool = 'new';
  private scope: ValorScope = 'new';
  private readonly scopes = h('div', 'vt-result');
  private profileId: ProfileId | null = null;
  private open = false;
  private state: ViewerStateSnapshot | null = null;
  /** By account, like everything here: one account never shows or blocks what is of another. */
  private readonly copied = new Map<ProfileId, string>();
  /** Accounts, or ALL, whose risk question is open. It is asked again for each list of changes. */
  private readonly confirming = new Set<string>();
  /** Refine, combine and farm. */
  private readonly actions: ValorActionsView;
  private readonly market: ValorMarketView;
  private readonly alt: ValorAltView;
  /** Who the ALT analysis makes stronger; the first account of the game until the person picks another. */
  private altMain: ProfileId | null = null;
  /** Every account in one go, or one of them in detail. */
  private altMode: 'org' | 'alt' = 'org';
  /** Which trades of "Organizar todas" are on the screen; the cheapest ones until the person picks others. */
  private tradeStep: ValorTradeStep | null = null;
  /** Heroes arrive with their level: only items is what pays today. */
  private orgHeroes = false;
  /** "Passar XP" with the accounts below sending too; what the last plan used until the person picks. */
  private carryAll: boolean | null = null;
  /** "Ciclo de apoios" instead of the plan of today; what the last analysis was until the person picks. */
  private cycleOn: boolean | null = null;
  /** By account, what the cycle does today and the state it was read for. */
  private readonly rounds = new Map<ProfileId, { asked: string; round: ValorCycleRound | null }>();
  /** By listing of the Market, what happened when the person asked to see it. */
  private readonly seen = new Map<string, string>();
  private part: ValorPart = 'all';
  /** Accounts whose automatic farm was turned off by choosing a stage here. */
  private readonly farmOff = new Set<ProfileId>();
  /** By account, what "Aplicar tudo e farmar" is asking about. */
  private readonly everything = new Map<ProfileId, ValorPlan>();

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
  ) {
    this.actions = new ValorActionsView(api, run, (state, id) => state.valorIdle.analyses[id]?.result ?? null);
    this.market = new ValorMarketView(api, run, () => this.refresh());
    this.alt = new ValorAltView(() => this.refresh(), (id) => this.labelOf(id), (id, on) => this.run(this.api.setValorAltDonor(id, on)));
    this.root.id = 'valor-tools';
    setInterval(() => {
      for (const [el, text] of this.clocks) {
        if (!el.isConnected) this.clocks.delete(el);
        else if (this.open) el.textContent = text();
      }
    }, 1000);
    this.title.id = 'valor-tools-title';
    this.root.setAttribute('aria-labelledby', this.title.id);
    this.tabs.setAttribute('role', 'tablist');
    this.said.setAttribute('role', 'status');
    this.closeBtn.type = this.action.type = 'button';
    this.rarities.type = 'checkbox';
    this.closeBtn.addEventListener('click', () => this.close());
    this.action.addEventListener('click', () => this.start());
    this.stopBtn.type = 'button';
    this.stopBtn.addEventListener('click', () => void this.run(this.api.valorStop()));
    this.root.append(
      h('div', 'modal-header', h('div', 'vt-heading', this.title, this.account), this.closeBtn),
      this.tabs,
      (this.scroller = h('div', 'modal-body bm-body', this.scopes, this.intro, this.market.root, this.raritiesRow, this.said, this.body, this.actions.root, this.all)),
      h('div', 'pn-foot', this.swaps, h('div', 'vt-buttons pn-foot-main', this.action, this.stopBtn), this.actions.foot),
    );
    document.body.append(this.root);
  }

  get isOpen(): boolean {
    return this.open;
  }

  isShowing(tool: ValorTool): boolean {
    return this.open && this.tool === tool;
  }

  /** `picked`: chosen here inside, so the mode of the account does not send it to the other tool. */
  async show(state: ViewerStateSnapshot, wanted: ValorTool, picked = false): Promise<void> {
    const game = state.config.games.find((g) => g.id === GAME_ID);
    if (!game || game.profileIds.length === 0) return;
    const focused = state.focusedProfileId;
    const keep = this.profileId && game.profileIds.includes(this.profileId) ? this.profileId : game.profileIds[0];
    this.profileId = focused && game.profileIds.includes(focused) ? focused : keep;
    this.part = 'all';
    this.tool = wanted === 'new' && !picked && state.config.valorMode?.[this.profileId] === 'xp' ? 'carry' : wanted;
    this.copied.clear();
    this.farmOff.clear();
    this.confirming.clear();
    this.everything.clear();
    this.open = true;
    this.root.classList.remove('hidden');
    this.update(state);
    this.scroller.scrollTop = 0;
    await this.api.setSidePanel(true);
    this.action.focus();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.root.classList.add('hidden');
    this.run(this.api.setSidePanel(false));
  }

  update(state: ViewerStateSnapshot): void {
    this.stopBtn.textContent = L`Parar a análise`;
    this.state = state;
    if (!this.open) return;
    const game = state.config.games.find((g) => g.id === GAME_ID);
    const here = state.activeSection === 'games' && state.config.activeGameId === GAME_ID;
    const focused = state.focusedProfileId;
    if (this.tool === 'alt' && game) {
      // Not the account on screen: a click there would send everything to the wrong one.
      if (!this.altMain || !game.profileIds.includes(this.altMain)) this.altMain = this.altOrder(state, game)[0] ?? null;
      this.profileId = this.altMode === 'org' ? (this.altOrder(state, game)[0] ?? null) : this.altMain;
    } else if (focused && game?.profileIds.includes(focused)) {
      // Another account came to the screen: it opens in its own way.
      if (this.profileId !== focused && this.tool === 'new' && state.config.valorMode?.[focused] === 'xp') this.tool = 'carry';
      this.profileId = focused;
    }
    if (!here || !game || !this.profileId || !game.profileIds.includes(this.profileId)) {
      this.close();
      return;
    }
    const pid = this.profileId;
    const save = state.valorIdle.profiles[pid];
    const analysis = state.valorIdle.analyses[pid] ?? null;
    const language = state.config.language;
    this.title.textContent = valorToolName(this.tool);
    this.account.textContent = this.labelOf(pid);
    this.closeBtn.title = L`Fechar (Esc)`;
    this.closeBtn.setAttribute('aria-label', L`Fechar`);
    this.updateTabs(state, game, pid);
    const acting = isAction(this.tool);
    // Once there is a result, the explanation gives it the room.
    const answered = analysis !== null && (this.tool === 'alt' ? (this.altMode === 'alt' ? analysis.alt : this.orgReport(analysis)) !== null : this.shows('cycle') ? analysis.cycle !== null : this.shows(analysis.resultKind));
    this.intro.textContent = save && (acting || answered) ? '' : this.introText(save);
    // The plan of who passes EXP ends with the buttons that do it.
    const passing = this.tool === 'carry' && analysis?.status === 'idle' && this.shows(analysis.resultKind) && (analysis.result?.transfers.length ?? 0) > 0;
    this.actions.root.hidden = !save || !(acting || passing);
    this.actions.foot.hidden = !acting || !save;
    this.action.hidden = this.body.hidden = this.swaps.hidden = acting;
    this.raritiesRow.hidden = acting || this.tool === 'copy' || this.tool === 'stages' || this.tool === 'market' || this.tool === 'alt' || this.shows('pets') || this.shows('cycle');
    const senders = this.tool === 'carry' ? (state.valorIdle.senders[pid] ?? []) : [];
    const receivers = this.tool === 'carry' ? Object.keys(state.valorIdle.senders).filter((id) => state.valorIdle.senders[id].includes(pid)) : [];
    this.scopes.hidden = !((this.tool === 'new' || this.tool === 'carry') && save) && this.tool !== 'alt';
    const names = this.altOrder(state, game).map((id) => ({ value: id, label: this.labelOf(id) }));
    const donors = this.tool === 'alt' ? this.altDonors(state, game, pid) : [];
    patch(this.scopes, [this.tool === 'alt' && this.altMode, this.orgHeroes, this.scope, pid, names, donors, senders, receivers, this.tool, this.kind('carry'), language], () => this.tool === 'carry' ? [
      this.modes(true),
      choices([{ value: false, label: L`Passar XP agora` }, { value: true, label: L`Ciclo de apoios` }], this.kind('carry') === 'cycle', (on) => {
        this.cycleOn = on;
        this.confirming.clear();
        this.refresh();
        this.scroller.scrollTop = 0;
      }, L`O que fazer com a XP`),
      senders.length > 0 && this.kind('carry') !== 'cycle' ? choices([{ value: false, label: L`Só desta conta` }, { value: true, label: L`Também das contas abaixo` }], this.kind('carry') === 'carryAll', (all) => {
        this.carryAll = all;
        this.confirming.clear();
        this.refresh();
      }, L`De onde vem a XP`) : null,
      senders.length > 0 && this.kind('carry') === 'carryAll' ? h('p', 'sv-dim', L`Mandam XP para ${this.labelOf(pid)}: ${senders.map((id) => this.labelOf(id)).join(', ')}.`) : null,
      receivers.length > 0 && this.kind('carry') !== 'cycle' ? h('p', 'sv-dim', L`Esta conta pode mandar XP para ${receivers.map((id) => this.labelOf(id)).join(', ')}: abra "Passar XP" lá.`) : null,
    ] : this.tool === 'alt' ? [
      choices([{ value: 'org' as const, label: L`Organizar todas` }, { value: 'alt' as const, label: L`Fortalecer uma` }], this.altMode, (mode) => {
        this.altMode = mode;
        this.refresh();
        this.scroller.scrollTop = 0;
      }, L`O que analisar`),
      this.altMode === 'org' ? choices([{ value: false, label: L`Só itens` }, { value: true, label: L`Itens e heróis` }], this.orgHeroes, (heroes) => {
        this.orgHeroes = heroes;
        this.refresh();
      }, L`O que pode trocar de conta`) : choices(names, pid, (id) => {
        this.altMain = id;
        this.refresh();
      }, L`Conta a fortalecer`),
      donors.length > 0 ? this.alt.donors(donors, this.altMode === 'org') : notice('warn', L`Só há uma conta do ValorIdle no hub: a análise ALT precisa de pelo menos duas.`),
    ] : [
      this.modes(false),
      choices(VALOR_SCOPES.map((value) => ({ value, label: scopeName(value) })), pressedScopes(this.scope), (scope) => {
        this.scope = nextScope(this.scope, scope);
        this.confirming.clear();
        this.everything.clear();
        this.refresh();
      }, L`O que analisar`),
    ]);
    this.market.root.hidden = this.tool !== 'market' || !save;
    if (this.tool === 'market') this.market.update(state);
    this.raritiesText.textContent = L`Testar também as raridades baixas (demora mais)`;
    if (isAction(this.tool)) {
      this.all.hidden = this.stopBtn.hidden = true;
      if (save) this.actions.update(state, pid, this.tool);
      return;
    }
    if (save && passing) this.actions.update(state, pid, 'transfer');
    this.action.disabled = !save || (this.tool === 'alt' && !donors.some(({ on, stock }) => on && stock !== null)) || (this.tool !== 'copy' && !this.isFree(analysis));
    this.stopBtn.hidden = acting || this.tool === 'copy' || this.isFree(analysis);
    this.action.textContent = this.tool === 'copy' ? L`Copiar tudo` : analysis?.status === 'queued' ? L`Na fila…` : analysis?.status === 'running' ? L`Analisando…` : this.tool === 'stages' ? L`Simular as fases` : this.tool === 'carry' ? L`Montar o plano` : this.tool === 'alt' ? this.altMode === 'org' ? (this.orgReport(analysis) ? L`Analisar de novo` : L`Organizar todas as contas`) : L`Fazer a análise ALT` : this.tool === 'market' && this.market.mode === 'worth' ? L`Ver os preços` : L`Analisar`;
    const copied = this.copied.get(pid) ?? '';
    const own = analysis && this.shows(analysis.kind) ? analysis : null;
    const said = this.tool === 'copy' ? copied.split('\n')[0] : own?.status === 'queued' ? L`Na fila…` : own?.status === 'running' ? L`Analisando…` : own ? (own.error ?? (own.timing[own.kind]?.finishedAt ? L`Pronto` : '')) : '';
    if (this.said.textContent !== said) this.said.textContent = said;
    const drawBody = (): void => patch(this.body, [this.tool, this.scope, this.market.mode, this.alt.plan, this.altMode, this.orgHeroes, this.tool === 'alt' ? [Object.keys(state.valorIdle.profiles), state.valorIdle.trading, this.tradeStep] : this.tool === 'carry' ? [this.kind('carry'), state.valorIdle.trading, save?.fixable, state.config.valorFixed?.[pid ?? ''], this.kind('carry') === 'cycle' ? [this.roundOf(state, pid), state.valorActions.jobs[pid]?.kind === 'cycle' ? state.valorActions.jobs[pid] : null, this.confirming.has(`cycle:${pid}`), state.config.valorTradeAccept, state.valorIdle.readingMarket !== null, [...this.seen]] : null] : null, pid, this.confirming.has(`${pid}:xp`), this.confirming.has(`${pid}:boss`), this.confirming.has(`fill:${pid}`), save?.bare, analysis, save?.stages, save?.chestStage, save?.frontier, save?.power, save?.stage, save?.advancing, save?.stuck, copied, Boolean(save), language, this.farms(pid), this.farmOff.has(pid), ...(this.tool === 'market' ? [save?.gold, state.valorIdle.readingMarket, [...this.market.seen]] : [])], () => [
      ...(this.tool === 'copy' ? copied.split('\n').filter(Boolean).map((line, i) => h('p', i === 0 ? 'vt-strong' : '', line)) : this.result(save, analysis)),
    ]);
    // The same tool and account: what was opened there stays open when a number changes.
    const drawn = `${this.tool}:${pid}`;
    if (this.drawn === drawn) keepFolds(this.body, drawBody);
    else drawBody();
    this.drawn = drawn;
    const list = analysis !== null && analysis.status === 'idle' && this.shows(analysis.resultKind) && analysis.swaps.total > 0 ? analysis.swaps : null;
    if (!list || this.isApplying(analysis)) {
      this.confirming.delete(pid);
      this.everything.delete(pid);
    }
    const applying = list !== null && !(list.status === 'done' && list.left === 0);
    this.action.classList.toggle('btn-primary', !applying);
    this.action.classList.toggle('btn-secondary', applying);
    this.action.hidden = acting || (list !== null && (this.confirming.has(pid) || this.everything.has(pid)));
    if (applying && this.tool !== 'copy' && this.isFree(analysis)) this.action.textContent = L`Analisar de novo`;
    patch(this.swaps, [pid, list, this.confirming.has(pid), this.everything.get(pid), this.part, language], () => (list ? this.swapControls(pid, list) : []));
    this.updateAll(state, game);
  }

  /** The profiles in their order: the first is the main account and the most protected. */
  private altOrder(state: ViewerStateSnapshot, game: GameConfig): ProfileId[] {
    return state.config.profiles.map(({ id }) => id).filter((id) => game.profileIds.includes(id));
  }

  /** An account below the one chosen gives everything; one above it, only what is idle. */
  private altDonors(state: ViewerStateSnapshot, game: GameConfig, main: ProfileId): AltDonor[] {
    const order = this.altOrder(state, game);
    return order.filter((id) => id !== main).map((id) => {
      const gives = order.indexOf(id) > order.indexOf(main) ? 'all' : 'idle';
      return { id, gives, on: game.valorAltOffByProfile?.[id] !== true, stock: state.valorIdle.profiles[id]?.tradable[gives] ?? null };
    });
  }

  private orgReport(analysis: ValorAnalysisState | null): ValorAnalysisState['org']['items'] {
    return analysis?.org[this.orgHeroes ? 'heroes' : 'items'] ?? null;
  }

  private isApplying(analysis: ValorAnalysisState | null): boolean {
    return analysis !== null && (analysis.swaps.status === 'queued' || analysis.swaps.status === 'running');
  }

  private isFree(analysis: ValorAnalysisState | null): boolean {
    return analysis === null || (analysis.status === 'idle' && !this.isApplying(analysis));
  }

  private labelOf(id: ProfileId): string {
    return this.state?.config.profiles.find((profile) => profile.id === id)?.label ?? id;
  }

  private refresh(): void {
    if (this.state) this.update(this.state);
  }

  private setConfirming(key: string, on: boolean): void {
    if (on) this.confirming.add(key);
    else this.confirming.delete(key);
    this.refresh();
  }

  /** Says which account it was: by the time it fails, another one may be on the screen. */
  private runFor(pid: ProfileId, action: Promise<unknown>): void {
    this.run(
      action.catch((error: unknown) => {
        const text = (error instanceof Error ? error.message : '').replace(/^Error invoking remote method '[^']*':\s*(?:\w*Error:\s*)?/, '');
        throw new Error(`${this.labelOf(pid)}: ${text || L`Erro ao executar ação.`}`);
      }),
    );
  }

  private clock(tag: string, className: string, text: () => string): HTMLElement {
    const el = h(tag, className, text());
    this.clocks.set(el, text);
    return el;
  }

  /** How long since then, going on. */
  private since(at: number): HTMLElement {
    return this.clock('span', '', () => duration(Date.now() - at));
  }

  /** The accounts of the last round of this kind: asked within a minute of each other. */
  private round(analyses: ValorAnalysisState[], tool: ValorAnalysisKind): ValorTiming[] {
    const times = analyses.flatMap((one) => (one.timing[tool] ? [one.timing[tool]!] : []));
    const last = Math.max(0, ...times.map((time) => time.queuedAt));
    return times.filter((time) => last - time.queuedAt < 60_000);
  }

  /** The changes of one account in short lines: what "apply in all" will do there. */
  private changesOf(analysis: ValorAnalysisState, tool: ValorAnalysisKind): string[] {
    if (tool === 'pets') {
      const pets = analysis.resultKind === 'pets' ? analysis.pets : null;
      if (!pets) return [];
      return (['xp', 'boss'] as const).flatMap((goal) =>
        pets[goal].rows.filter((row) => row.changes).map((row) => `${goal === 'xp' ? L`XP` : L`Fase`} · ${row.hero}: ${row.from || L`sem pet`} → ${row.to || L`sem pet`}`),
      );
    }
    if (tool === 'stages' || tool === 'worth' || tool === 'alt' || analysis.resultKind !== tool) return [];
    return analysis.result?.steps ?? [];
  }

  /** The Market tool has two analyses, and the one of the account four. */
  private kind(tool: ValorAnalysisKind): ValorAnalysisKind {
    return tool === 'market' ? this.market.mode : tool === 'alt' ? (this.altMode === 'alt' ? 'alt' : this.orgHeroes ? 'org' : 'orgItems') : tool === 'new' ? this.scope : tool === 'carry' ? this.carryKind() : tool;
  }

  /** With the accounts below only where there is someone below to send. */
  private carryKind(): 'carry' | 'carryAll' | 'cycle' {
    const { senders, analyses } = this.state?.valorIdle ?? {};
    const id = this.profileId;
    if (this.cycleOn ?? (id && analyses?.[id]?.resultKind === 'cycle')) return 'cycle';
    if (!id || !senders?.[id]?.length) return 'carry';
    return (this.carryAll ?? analyses?.[id]?.resultKind === 'carryAll') ? 'carryAll' : 'carry';
  }

  /** Which way this account is analyzed: each one has its own rules, and they are never mixed. */
  private modes(xp: boolean): HTMLElement {
    return modeChoice(xp, (on) => {
      const [pid, state] = [this.profileId, this.state];
      if (!pid || !state || on === xp) return;
      this.run(this.api.setValorMode(pid, on ? 'xp' : 'standard'));
      this.run(this.show(state, on ? 'carry' : 'new', true));
    });
  }

  /** What the cycle does today; asked again when the save, the fixed heroes or the trades change, with the last one on the screen meanwhile. */
  private roundOf(state: ViewerStateSnapshot, pid: ProfileId): ValorCycleRound | null {
    const { cycle, orgGone } = state.valorIdle.analyses[pid] ?? {};
    if (!cycle) return null;
    const asked = JSON.stringify([state.valorIdle.profiles[pid]?.savedAt, cycle.finishedAt, cycle.spent, orgGone, state.config.valorFixed?.[pid], state.valorActions.jobs[pid]?.status]);
    const kept = this.rounds.get(pid);
    if (kept?.asked !== asked) {
      const next = { asked, round: kept?.round ?? null };
      this.rounds.set(pid, next);
      this.api.valorCycleRound(pid).then(
        (round) => {
          if (this.rounds.get(pid) !== next) return;
          // Something else than what the person was confirming: they look again.
          const lines = (one: ValorCycleRound | null): string => JSON.stringify(one?.steps.map(({ fromHeroId, mate, leave, blocked }) => [fromHeroId, mate?.id, mate?.mark, leave, blocked]));
          if (lines(round) !== lines(next.round)) this.confirming.delete(`cycle:${pid}`);
          next.round = round;
          this.refresh();
        },
        () => undefined,
      );
    }
    return this.rounds.get(pid)?.round ?? null;
  }

  private cycleResult(state: ViewerStateSnapshot, pid: ProfileId, analysis: ValorAnalysisState): Array<HTMLElement | null> {
    const { cycle } = analysis;
    if (!cycle) return [];
    const [key, job] = [`cycle:${pid}`, state.valorActions.jobs[pid]];
    return cycleView(cycle, {
      labelOf: (id) => this.labelOf(id),
      round: this.roundOf(state, pid),
      offers: analysis.cycleOffers,
      reading: state.valorIdle.readingMarket !== null,
      job: job?.kind === 'cycle' ? job : null,
      applies: analysis.resultKind === 'cycle',
      trading: state.valorIdle.trading,
      helped: (state.valorIdle.senders[pid]?.length ?? 0) > 0,
      accept: state.config.valorTradeAccept === true,
      confirming: this.confirming.has(key),
      confirm: (on) => this.setConfirming(key, on),
      go: (order) => this.runFor(pid, this.api.valorCycleGo(pid, order)),
      stop: () => {
        this.run(this.api.valorTradeStop());
        this.run(this.api.valorStopJob(pid));
      },
      look: (names) => this.runFor(pid, this.api.valorCycleOffers(pid, names)),
      open: (id) =>
        this.runFor(
          pid,
          this.api.valorListing(pid, id).then((seen) => {
            this.seen.set(id, seen === 'found' ? L`Está na tela do jogo, com contorno amarelo.` : seen === 'gone' ? L`Esse anúncio já foi vendido ou expirou.` : L`Não achei esse anúncio na lista do jogo. Procure de novo.`);
            this.refresh();
          }),
        ),
      seen: this.seen,
      setAccept: (on) => this.run(this.api.setValorTradeAccept(on)),
      trades: {
        plan: 'cycle',
        main: pid,
        run: state.valorIdle.trading,
        choices: analysis.orgTrades.cycle,
        accept: state.config.valorTradeAccept === true,
        step: null,
        pick: () => undefined,
        start: (step) => this.run(this.api.valorTrade(pid, 'cycle', step)),
        stop: () => this.run(this.api.valorTradeStop()),
      },
    });
  }

  /** Is this analysis the one on screen? */
  private shows(kind: ValorAnalysisKind | null): boolean {
    return this.tool !== 'copy' && !isAction(this.tool) && kind === this.kind(this.tool);
  }

  private start(): void {
    const pid = this.profileId;
    if (!pid) return;
    if (isAction(this.tool)) return;
    if (this.tool === 'market') this.market.seen.clear();
    if (this.tool !== 'copy') {
      this.runFor(pid, this.api.valorAnalyze([pid], this.kind(this.tool), this.rarities.checked));
      return;
    }
    this.runFor(
      pid,
      this.api.valorCopy(pid).then(({ items, heroes, market, chars }) => {
        this.copied.set(pid, [L`Copiado: ${heroes} heróis, ${items} itens e ${market} anúncios (${short(chars)} letras).`, L`Abra o Claude ou o ChatGPT, cole com Ctrl+V e envie.`, market === 0 ? L`O Mercado não estava aberto. Para incluir, abra o Mercado no jogo e copie de novo.` : ''].join('\n'));
        this.refresh();
      }),
    );
  }

  /** The same tool for every account of the game: the line for the simulator, the results and one button to apply. */
  private updateAll(state: ViewerStateSnapshot, game: GameConfig): void {
    if (isAction(this.tool)) return;
    const tool = this.tool === 'copy' ? this.tool : this.kind(this.tool);
    this.all.hidden = false;
    // With help, the ones that receive, in their order: the first one picks before the second.
    const read = (tool === 'carryAll' ? this.altOrder(state, game).filter((id) => state.valorIdle.senders[id]) : game.profileIds).filter((id) => state.valorIdle.profiles[id]);
    const rows = read.map((id) => ({ id, label: this.labelOf(id), analysis: state.valorIdle.analyses[id] ?? null }));
    const shown = tool !== 'copy' && this.tool !== 'alt' && read.length > 1;
    const ready = tool === 'stages' || tool === 'pets' ? [] : rows.filter(({ analysis }) => analysis?.resultKind === tool && this.isFree(analysis) && analysis.swaps.left > 0).map(({ id }) => id);
    if (ready.length === 0) this.confirming.delete(ALL);
    // Pets: one button per goal, for the accounts whose result for that goal changes something.
    const petReady = (goal: ValorPetGoal): ProfileId[] =>
      tool !== 'pets' ? [] : rows.filter(({ analysis }) => analysis?.resultKind === 'pets' && analysis.pets && this.isFree(analysis) && analysis.pets[goal].rows.some((row) => row.changes)).map(({ id }) => id);
    const petGoals = [['xp', L`Usar os pets de XP em todas`], ['boss', L`Usar os pets de passar de fase em todas`]] as const;
    const petLists = petGoals.map(([goal, label]) => ({ goal, label, ids: petReady(goal), key: `${ALL}:${goal}` }));
    for (const { ids, key } of petLists) if (ids.length === 0) this.confirming.delete(key);
    patch(this.all, [shown, this.part, tool, tool === 'worth' ? this.profileId : null, rows, ready, this.confirming.has(ALL), petLists.map(({ ids, key }) => [ids, this.confirming.has(key)]), state.config.language], () => {
      if (!shown) return [];
      const start = this.button(tool === 'worth' ? L`Ver os preços em todas as contas` : tool === 'carryAll' ? L`Montar o plano de quem recebe` : L`Analisar todas as contas`, 'btn-secondary', () => this.run(this.api.valorAnalyze(read, tool, this.rarities.checked)));
      start.disabled = !rows.some(({ analysis }) => this.isFree(analysis));
      const stop = this.button(L`Parar a análise`, 'btn-secondary', () => this.run(this.api.valorStop()));
      stop.disabled = rows.every(({ analysis }) => this.isFree(analysis));
      const started = rows.filter(({ analysis }) => analysis !== null && (analysis.kind === tool || (tool === 'stages' ? analysis.stages : tool === 'worth' ? analysis.worth : analysis.resultKind === tool)));
      return [
        h('h3', 'pn-title', L`Todas as contas`),
        this.totalLine(this.round(started.map(({ analysis }) => analysis!), tool)),
        ...petLists.flatMap(({ goal, label, ids, key }) =>
          ids.length === 0
            ? []
            : this.confirming.has(key)
              ? this.riskQuestion(key, L`Contas: ${ids.map((id) => this.labelOf(id)).join(', ')}.`, () =>
                  // One account after the other: the game of each one is changed by itself, and one that fails says so and lets the next go.
                  void ids.reduce<Promise<unknown>>(
                    (before, id) =>
                      before.then(() => {
                        const job = this.api.valorPets(id, goal);
                        this.runFor(id, job);
                        return job.catch(() => undefined);
                      }),
                    Promise.resolve(),
                  ),
                )
              : [h('div', 'vt-buttons', this.button(`${label} (${ids.length})`, 'btn-primary', () => this.setConfirming(key, true)))],
        ),
        ...(this.confirming.has(ALL)
          ? this.riskQuestion(ALL, `${valorPartName(this.part)}. ${L`Contas: ${ready.map((id) => this.labelOf(id)).join(', ')}.`}`, () => this.run(this.api.valorApply(ready, false, this.part)))
          : [h('div', 'vt-buttons', start, stop.disabled ? null : stop, ready.length > 0 ? this.button(L`Aplicar em todas (${ready.length})`, 'btn-primary', () => this.setConfirming(ALL, true)) : null)]),
        ...started.map(({ id, label, analysis }) => {
          const one = analysis!;
          const changes = one.status === 'idle' ? this.changesOf(one, tool) : [];
          const prices = tool === 'worth' && one.worth && one.status === 'idle' && id !== this.profileId ? this.market.worth(one.worth) : [];
          // What each account will change, one touch away; open while the question is asked.
          const asking = this.confirming.has(ALL) || petLists.some(({ key, ids }) => this.confirming.has(key) && ids.includes(id));
          const mark = `${tool}:${id}`;
          const box = changes.length > 0 ? group(L`O que muda`, changes.map((text) => this.stepLine(text)), asking || this.openLists.has(mark)) : prices.length > 0 ? group(L`Preços`, prices, this.openLists.has(mark)) : null;
          // The list is drawn again when any account changes: what the person opened stays open.
          box?.addEventListener('toggle', () => ((box as HTMLDetailsElement).open ? this.openLists.add(mark) : this.openLists.delete(mark)));
          const time = one.timing[tool];
          const took = !time?.startedAt ? null : time.finishedAt ? duration(time.finishedAt - time.startedAt) : this.since(time.startedAt);
          return card(label, took, h('p', one.kind === tool && one.error ? 'sv-text--warn' : '', this.accountState(one, tool)), box);
        }),
      ];
    });
  }

  /** How long one account took, and how long it waited for the others before that. */
  private tookText({ queuedAt, startedAt, finishedAt }: ValorTiming): string {
    const ran = duration((finishedAt ?? Date.now()) - (startedAt ?? queuedAt));
    const waited = (startedAt ?? queuedAt) - queuedAt;
    return waited >= 1000 ? L`Levou ${ran} (mais ${duration(waited)} na fila).` : L`Levou ${ran}.`;
  }

  /** The whole round of accounts asked together: from the first asked to the last done, and the sum of each one. */
  private totalLine(times: ValorTiming[]): HTMLElement | null {
    if (times.length < 2) return null;
    const begin = Math.min(...times.map((time) => time.queuedAt));
    if (!times.every((time) => time.finishedAt)) return this.clock('p', 'vt-strong', () => L`Todas: ${duration(Date.now() - begin)} até agora`);
    const end = Math.max(...times.map((time) => time.finishedAt!));
    const sum = times.reduce((total, time) => total + time.finishedAt! - (time.startedAt ?? time.finishedAt!), 0);
    return h('p', 'vt-strong', L`Todas: ${duration(end - begin)} do início ao fim · soma das análises: ${duration(sum)} · média por conta: ${duration(sum / times.length)}`);
  }

  /** One change, in short: who, where and what comes in. */
  private stepLine(text: string): HTMLElement {
    const step = readStep(text);
    if (!step) return h('p', '', text);
    return h('p', 'pn-short', h('b', '', step.slot ? `${step.hero} · ${step.slot}` : step.kind === 'skills' ? step.hero : L`Entra`), ' ', step.kind === 'skills' ? step.detail : thing(step.to));
  }

  /** One account in one line: where it is in the queue, or what came out. */
  private accountState(analysis: ValorAnalysisState, tool: ValorAnalysisKind): string {
    if (analysis.kind === tool && analysis.status === 'queued') return L`na fila`;
    if (analysis.kind === tool && analysis.status === 'running') return L`analisando`;
    if (analysis.kind === tool && analysis.error) return analysis.error;
    if (tool === 'pets' || tool === 'worth') return L`pronto · toque na conta para ver`;
    if (tool === 'stages') return analysis.stages?.chest ? L`pronto · fica na fase ${analysis.stages.chest.stage}, ${short(analysis.stages.chest.xpPerMinute)}/min` : L`pronto · nenhum chefe com baú que o time vença`;
    const { result, swaps } = analysis;
    if (!result) return L`ainda não analisada`;
    if (swaps.status === 'queued') return L`trocas na fila`;
    if (swaps.status === 'running') return L`aplicando: faltam ${swaps.left} de ${swaps.total}`;
    if (swaps.status === 'done') return L`trocas feitas`;
    if (swaps.status === 'partial') return [L`faltaram ${swaps.left} de ${swaps.total}`, swaps.error].filter(Boolean).join(' · ');
    if (tool === 'carry' || tool === 'carryAll') {
      const plan = analysis.carry;
      if (!plan) return L`pronto · toque na conta para ver`;
      return plan.pays ? L`pronto · ${plan.plan.carrier.name} carrega · em 7 dias, XP ${short(plan.same.xp)} → ${short(plan.plan.week.xp)}/min` : L`pronto · hoje não compensa passar XP`;
    }
    if (result.steps.length === 0) return tool === 'market' ? L`pronto · nada para comprar` : L`pronto · nenhuma troca`;
    return L`pronto · mudanças: ${result.steps.length} · XP ${short(result.before.farm)} → ${short(result.after.farm)}/min · chefe ${result.bossStage}: ${percent(result.before.boss)} → ${percent(result.after.boss)}`;
  }

  private petsResult(analysis: ValorAnalysisState | null): HTMLElement[] {
    const pid = this.profileId;
    const pets = analysis?.pets;
    if (!pid || !pets) return [];
    const { swaps } = analysis;
    const busy = !this.isFree(analysis);
    const goals = [['xp', L`Para ganhar XP`], ['boss', L`Para passar de fase`]] as const;
    return goals.map(([goal, title]) => {
      const { stage, before, after, rows } = pets[goal];
      const changes = rows.some((row) => row.changes);
      const key = `${pid}:${goal}`;
      const done = pets.applied === goal && swaps.status === 'done';
      const status =
        pets.applied !== goal ? '' : swaps.status === 'queued' ? L`As trocas desta conta estão na fila.` : swaps.status === 'running' ? L`Aplicando no jogo: faltam ${swaps.left} de ${swaps.total}. Não mexa no jogo agora.` : done ? L`Pronto: o jogo confirmou todas as trocas.` : swaps.status === 'undone' ? L`Desfeito: o time voltou a ser como era.` : (swaps.error ?? '');
      const gain =
        goal === 'xp'
          ? tiles(compare(L`XP/min`, short(before.xp), short(after.xp), after.xp - before.xp))
          : tiles(compare(L`Vitórias`, percent(before.wins), percent(after.wins), after.wins - before.wins), compare(L`Vida tirada do chefe`, percent(before.damage), percent(after.damage), after.damage - before.damage));
      return card(
        title,
        null,
        h('p', 'sv-dim', L`Testado em ${stage}.`),
        changes ? gain : notice('good', L`Os pets de hoje já são os melhores: nenhuma troca rende 1% ou mais.`),
        h(
          'div',
          'pn-lines',
          ...rows.map((row) => h('div', 'pn-line', h('span', '', row.hero), row.changes ? h('span', '', h('small', '', `${row.from || L`sem pet`} → `), h('b', 'sv-text--good', row.to || L`sem pet`)) : h('span', 'sv-dim', row.to || L`sem pet`))),
        ),
        ...(status ? [notice(swaps.status === 'partial' ? 'warn' : done ? 'good' : 'plain', status)] : []),
        ...(this.confirming.has(key) && !busy
          ? this.riskQuestion(key, '', () => this.runFor(pid, this.api.valorPets(pid, goal)))
          : [
              h(
                'div',
                'vt-buttons',
                // Asked again after the other goal was put on: "no change" was measured against the pets of before.
                (changes || (pets.applied !== null && pets.applied !== goal)) && !busy && !done ? this.button(L`Usar estes pets`, 'btn-primary', () => this.setConfirming(key, true)) : null,
                pets.applied === goal && swaps.canUndo && !busy ? this.button(L`Desfazer`, 'btn-secondary', () => this.runFor(pid, this.api.valorApply([pid], true, 'all'))) : null,
              ),
            ]),
      );
    });
  }

  private goTo(stage: number | null): void {
    const pid = this.profileId;
    if (!pid) return;
    if (this.farms(pid)) this.farmOff.add(pid);
    this.runFor(pid, this.api.valorStage(pid, stage));
  }

  private farms(pid: ProfileId): boolean {
    return this.state?.config.games.find((game) => game.id === GAME_ID)?.valorFarmByProfile?.[pid] === true;
  }

  private farmNote(): HTMLElement | null {
    const pid = this.profileId;
    if (!pid) return null;
    if (this.farms(pid)) return notice('warn', L`O farm automático está ligado nesta conta. Escolher uma fase aqui desliga ele.`);
    return this.farmOff.has(pid) ? notice('warn', L`Farm automático desligado em ${this.labelOf(pid)}: o time fica na fase que você escolheu.`) : null;
  }

  /** One stage and its yield, with the button that takes the team there. */
  private stageRow(label: string, row: { stage: number; xpPerMinute: number; wins: number; seconds: number }, save: ValorIdleSummary | undefined, moving: boolean): HTMLElement {
    const here = save?.stage === row.stage && !save.advancing;
    const go = this.button(here ? L`Aqui` : L`Ir`, 'btn-secondary', () => this.goTo(row.stage));
    go.disabled = moving || here || !save || row.stage > save.frontier;
    go.setAttribute('aria-label', L`Ir para ${label}`);
    const power = row.wins >= 0.9 ? 'good' : row.wins >= 0.5 ? 'warn' : 'danger';
    return h(
      'div',
      `pn-stage${here ? ' is-here' : ''}`,
      h('b', '', label),
      h('span', 'pn-num', L`${short(row.xpPerMinute)}/min`),
      h('span', `pn-num sv-text--${power}`, percent(row.wins)),
      h('span', 'pn-num sv-dim', row.seconds ? `${row.seconds} s` : ''),
      go,
    );
  }

  private stageTable(rows: HTMLElement[]): HTMLElement {
    return h('div', 'pn-stages', h('div', 'pn-stage pn-stage--head', h('span', '', L`Fase`), h('span', 'pn-num', L`XP`), h('span', 'pn-num', L`Vence`), h('span', 'pn-num', L`Luta`), h('span', '')), ...rows);
  }

  /** The boss to stay in, how long its chest lasts, and the other stages below it. */
  private stagesResult(save: ValorIdleSummary | undefined, analysis: ValorAnalysisState | null): Array<HTMLElement | null> {
    const simulated = analysis?.stages ?? null;
    const move = analysis?.moving ?? null;
    const moving = move !== null;
    const known = Boolean(save && (save.stages.length > 0 || simulated));
    const out: Array<HTMLElement | null> = known ? [this.farmNote(), move ? notice('plain', move === 'late' ? L`Troca no fim da luta: esperando o jogo aceitar.` : L`Trocando de fase no jogo…`) : null] : [];
    const best = simulated ? simulated.chest : (save?.chestStage ?? null);
    const power = simulated ? simulated.power : (save?.power ?? null);
    if (best) {
      const level = simulated?.chest?.chestLevel ?? null;
      const here = save?.stage === best.stage && !save.advancing;
      const go = this.button(here ? L`O time já está aqui` : L`Ir para esta fase`, 'btn-primary', () => this.goTo(best.stage));
      go.disabled = moving || here || !save || best.stage > save.frontier;
      const line = (label: string, value: string): HTMLElement => h('div', 'pn-line', h('span', '', label), h('b', '', value));
      out.push(
        h(
          'section',
          'pn-card pn-card--best',
          h('span', 'pn-label', L`Recomendada: chefe com baú`),
          h('h3', '', best.name),
          h('div', 'pn-tiles', h('div', 'pn-tile', h('span', 'pn-tile-label', L`XP por minuto`), h('b', '', short(best.xpPerMinute))), h('div', 'pn-tile', h('span', 'pn-tile-label', L`Vence`), h('b', best.wins >= 0.9 ? 'sv-text--good' : 'sv-text--warn', percent(best.wins)))),
          best.chestPower !== null && power !== null ? h('div', 'pn-lines', line(L`O baú cai até o Poder`, short(best.chestPower)), line(L`Poder do time hoje`, short(power)), level === null ? null : line(L`O baú acaba perto do nível`, String(level))) : null,
          best.wins < 0.9 ? notice('warn', L`Nenhum chefe com baú é seguro hoje: nesta o time ainda perde parte das lutas.`) : null,
          h('div', 'vt-buttons', go),
        ),
      );
    } else if (known) out.push(notice('warn', L`Nenhuma fase de chefe com baú que o time vença apareceu aqui.`));
    if (simulated) {
      const others = simulated.best.filter((row) => row.stage !== best?.stage && row.wins > 0);
      out.push(
        card(
          L`Outros chefes, com o time de hoje`,
          null,
          h('div', 'pn-line', h('span', '', L`Agora: ${simulated.now.name}`), h('b', '', L`${short(simulated.now.xpPerMinute)}/min · ${percent(simulated.now.wins)}`)),
          others.length > 0 ? this.stageTable(others.map((row) => this.stageRow(row.name, row, save, moving))) : null,
        ),
      );
    }
    if (save && save.stages.length > 0) {
      const rows = save.stages.filter((row) => row.wins > 0 && (simulated || row.stage !== best?.stage));
      if (rows.length > 0) out.push(card(L`Medido pelo jogo`, null, h('p', 'sv-dim', L`Média de tudo que já foi jogado, também com times antigos.`), this.stageTable(rows.map((row) => this.stageRow(row.name, row, save, moving)))));
    } else if (save) out.push(h('p', 'pn-empty', L`O jogo ainda não mediu nenhum chefe com baú.`));
    if (save && known && !save.advancing && !moving) {
      const back = this.button(L`Voltar a avançar`, 'btn-secondary', () => this.goTo(null));
      back.title = L`Vai para a fronteira e liga o "Avançar sozinho" do jogo`;
      out.push(h('div', 'vt-buttons', back));
    }
    if (known) {
      out.push(
        risk(L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada.`, L`"Ir" aperta o botão da fase no jogo e desliga o "Avançar sozinho", para o time ficar farmando nela. Os termos do ValorIdle proíbem robôs: use por sua conta e risco.`),
        howItWorks(L`Cada vitória pode dar baú: 70% Dourado (um a cada 15 min de jogo), 10% Vermelho, 20% Azul.`, L`Só chefes que ainda dão baú. É a média de tudo que já foi jogado em cada um, também com times antigos.`),
      );
    }
    return out;
  }

  private updateTabs(state: ViewerStateSnapshot, game: GameConfig, pid: ProfileId): void {
    const focused = state.focusedProfileId;
    const shown = focused && game.profileIds.includes(focused) ? [focused] : game.profileIds;
    const names = shown.map((id) => state.config.profiles.find((p) => p.id === id)?.label ?? id);
    this.tabs.hidden = shown.length < 2 || this.tool === 'alt';
    this.account.hidden = !this.tabs.hidden;
    patch(this.tabs, [shown, names, pid], () =>
      shown.map((id, i) => {
        const tab = h('button', `modal-tab${id === pid ? ' active' : ''}`, names[i]) as HTMLButtonElement;
        tab.type = 'button';
        tab.title = names[i];
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(id === pid));
        tab.addEventListener('click', () => {
          this.profileId = id;
          this.refresh();
          this.scroller.scrollTop = 0;
        });
        return tab;
      }),
    );
  }

  private introText(save: ValorIdleSummary | undefined): string {
    if (!save) return L`Entre na conta do ValorIdle aqui no hub. A primeira leitura leva até 1 minuto.`;
    switch (this.tool === 'copy' || isAction(this.tool) ? 'copy' : this.kind(this.tool)) {
      case 'new':
        return L`Testa em luta o time inteiro de uma vez: heróis, habilidades, itens e pets juntos, até nada mais melhorar. Sai uma lista só. Costuma levar de 5 a 15 minutos por conta.`;
      case 'heroes':
        return L`Testa em luta os heróis fora do time e as habilidades. Quem entra fica com as peças e o pet de quem sai.`;
      case 'items':
        return L`Testa em luta as peças livres e as do time, sem mudar heróis, habilidades nem pets.`;
      case 'itemsPets':
        return L`Testa em luta as peças e os pets juntos, sem mudar heróis nem habilidades. Sai uma lista só. Costuma levar de 5 a 15 minutos por conta.`;
      case 'pets':
        return L`Luta com cada pet em cada herói do time de hoje e mostra quem fica com qual, para ganhar XP e para passar de fase. Bônus de EXP, ouro e movimento valem para o time todo, mas só o maior conta.`;
      case 'carry':
        return L`Junta a XP num DPS só, como faz o topo do servidor. Diz quem carrega, quem passa a XP e qual time usar, com os níveis de verdade. Só analisa: nada é transferido. Costuma levar de 5 a 15 minutos.`;
      case 'carryAll':
        return L`O mesmo plano, com os heróis das contas abaixo passando XP para esta. Mostra o que vem de cada uma, o que volta e quanto elas perdem. Só analisa: nada é transferido. Costuma levar de 15 a 40 minutos.`;
      case 'cycle':
        return L`Testa em luta se vale gastar os apoios do time para subir o DPS mais rápido, com apoios novos no lugar. Compara com não gastar ninguém, em 7, 15 e 30 dias. Só analisa: nada é gasto. Costuma levar de 1 a 5 minutos.`;
      case 'stages':
        return L`O chefe com baú onde o seu time ganha mais XP por minuto.`;
      case 'alt':
        return L`Junta o que as outras contas podem dar e testa em luta o que deixa esta conta mais forte. Mostra o ganho dela e quanto as outras perdem. Só analisa: nada é transferido. Costuma levar de 20 a 40 minutos.`;
      case 'orgItems':
        return L`Divide os itens de todas as contas de uma vez: a primeira fica com os melhores, depois a segunda, e assim por diante. Cada uma mantém os heróis de hoje. O que sobra vai para a primeira combinar. Só analisa: nada é transferido.`;
      case 'org':
        return L`Divide heróis e itens de todas as contas de uma vez: a primeira fica com o melhor time, depois a segunda, e assim por diante. O que sobra vai para a primeira combinar. Só analisa: nada é transferido. É a mais demorada: pode passar de 1 hora.`;
      case 'worth':
        return L`Mostra por quanto estão vendendo coisas parecidas com os seus 5 heróis do time, 5 do banco, 5 itens em uso e 5 parados. Não simula lutas: leva cerca de 1 minuto.`;
      case 'market':
        return L`O hub abre o Mercado em uma conta, lê os anúncios e volta para a aba de antes. A leitura vale para todas as contas.`;
      default:
        return L`Copia time, heróis, itens, pets, regras do jogo e os anúncios do Mercado que estiverem na tela. Seu nick e seu login não vão junto.`;
    }
  }

  private result(save: ValorIdleSummary | undefined, analysis: ValorAnalysisState | null): Array<HTMLElement | null> {
    const out: Array<HTMLElement | null> = [];
    if (save?.stuck) {
      const { stage, losses } = save.stuck;
      out.push(notice('warn', analysis?.boss?.stage === stage ? L`Travado no chefe da fase ${stage}: ${losses} derrotas, nenhuma vitória. Chance simulada: ${percent(analysis.boss.wins)}.` : L`Travado no chefe da fase ${stage}: ${losses} derrotas, nenhuma vitória.`));
    }
    if (save?.bare?.length && this.profileId) {
      const [pid, key] = [this.profileId, `fill:${this.profileId}`];
      const busy = ['queued', 'running'].includes(analysis?.swaps.status ?? '');
      out.push(
        card(
          L`Vagas de peça vazias`,
          String(save.bare.length),
          h('div', 'pn-lines', ...save.bare.map(({ hero, slot }) => h('div', 'pn-line', h('span', '', hero), h('b', 'sv-text--warn', slot)))),
          notice('warn', L`O time está lutando mais fraco do que pode. Preencha antes de analisar.`),
          ...(busy ? [] : this.confirming.has(key) ? this.riskQuestion(key, L`Usa a melhor peça solta da conta em cada vaga. Ninguém perde peça.`, () => this.runFor(pid, this.api.valorFill(pid))) : [h('div', 'vt-buttons', this.button(L`Preencher vagas`, 'btn-primary', () => this.setConfirming(key, true)))]),
        ),
      );
    }
    if (save && save.lead >= CARRY_LEAD && (this.tool === 'new' && this.scope !== 'pets')) {
      out.push(
        this.scope === 'new' ? notice('plain', L`Neste time um herói está ${save.lead} níveis acima dos outros. Para juntar ainda mais XP nele, use "Passar XP".`) : notice('warn', L`Neste time um herói está ${save.lead} níveis acima dos outros. Aqui todos lutam no mesmo nível: para um time assim, use "Passar XP".`),
        h('div', 'vt-buttons', this.button(L`Abrir Passar XP`, 'btn-secondary', () => this.state && this.run(this.show(this.state, 'carry')))),
      );
    } else if (save?.base?.length && !save.base[0].hero?.inTeam && this.tool === 'new' && this.scope !== 'pets') {
      out.push(
        notice('warn', L`Este time não tem DPS. O topo do servidor joga com um DPS só, que recebe a XP dos outros: veja em "Passar XP".`),
        h('div', 'vt-buttons', this.button(L`Abrir Passar XP`, 'btn-secondary', () => this.state && this.run(this.show(this.state, 'carry')))),
      );
    }
    const worth = this.tool === 'market' && this.market.mode === 'worth';
    if (analysis && this.shows(analysis.kind)) {
      const reading = this.tool === 'market' && this.state ? this.market.reading(this.state) : '';
      const time = analysis.timing[analysis.kind];
      if (analysis.status === 'queued') out.push(card(L`Na fila`, time ? this.since(time.queuedAt) : null, h('p', 'sv-dim', reading || L`Na fila: o hub simula uma conta por vez.`)));
      if (analysis.status === 'running') out.push(card(L`Simulando as lutas`, time?.startedAt ? this.since(time.startedAt) : null, h('div', 'pn-busy', h('i', '')), h('p', 'sv-dim', analysis.kind === 'org' || analysis.kind === 'orgItems' ? L`Monta uma conta de cada vez e pode passar de 1 hora. Pode usar o hub enquanto isso.` : analysis.kind === 'alt' ? L`Costuma levar de 20 a 40 minutos; em PC com poucos núcleos, mais. Pode usar o hub enquanto isso.` : analysis.kind === 'carryAll' ? L`Costuma levar de 15 a 40 minutos; em PC com poucos núcleos, mais. Pode usar o hub enquanto isso.` : analysis.kind === 'new' || analysis.kind === 'carry' ? L`Costuma levar de 5 a 15 minutos; em PC com poucos núcleos, mais.` : L`Costuma levar de 1 a 4 minutos; em PC com poucos núcleos, até 20.`)));
      if (analysis.error) out.push(notice('warn', analysis.error));
      if (analysis.status === 'idle' && time?.finishedAt && this.tool === 'stages') out.push(h('p', 'bm-note', this.tookText(time)));
    }
    if (worth) return [...out, ...(analysis?.worth ? this.market.worth(analysis.worth) : [])];
    if (this.tool === 'alt') {
      const pid = this.profileId;
      const org = this.altMode === 'org' ? this.orgReport(analysis) : null;
      if (this.altMode === 'org') {
        if (!analysis || !org) return out;
        const closed = (this.state?.config.games.find((game) => game.id === GAME_ID)?.profileIds ?? []).filter((id) => !org.accounts.some(({ profileId }) => profileId === id));
        const made = card(L`Última análise`, new Date(org.finishedAt).toLocaleString(lang(), { dateStyle: 'short', timeStyle: 'short' }), h('p', 'sv-dim', L`Vale para as contas como estavam nessa hora.`));
        return [...out, made, ...orgView(org, analysis.orgGone, closed, (id) => this.labelOf(id), {
          plan: org.heroes ? 'heroes' : 'items',
          main: org.accounts[0]?.profileId ?? '',
          run: this.state?.valorIdle.trading ?? null,
          choices: analysis.orgTrades[org.heroes ? 'heroes' : 'items'],
          step: this.tradeStep,
          accept: this.state?.config.valorTradeAccept === true,
          pick: (step) => {
            this.tradeStep = step;
            this.refresh();
          },
          start: (step) => pid && this.run(this.api.valorTrade(pid, org.heroes ? 'heroes' : 'items', step)),
          stop: () => this.run(this.api.valorTradeStop()),
        })];
      }
      const report = analysis?.alt ?? null;
      if (!analysis || !report || !pid) return out;
      const closed = (this.state?.config.games.find((game) => game.id === GAME_ID)?.profileIds ?? []).filter((id) => id !== pid && !report.plans.full.accounts.some(({ profileId }) => profileId === id));
      const made = card(L`Última análise`, new Date(report.plans.full.result.finishedAt).toLocaleString(lang(), { dateStyle: 'short', timeStyle: 'short' }), h('p', 'sv-dim', L`Vale para as contas como estavam nessa hora.`));
      return [...out, made, ...this.alt.render(report, pid, closed, analysis.altChanged, ({ result }) => this.teamResult(result, save, { ...analysis, kind: 'alt', resultKind: 'alt', market: null }))];
    }
    if (this.shows('pets')) return [...out, ...this.petsResult(analysis)];
    if (this.shows('cycle') && this.state && this.profileId && analysis) out.push(...this.cycleResult(this.state, this.profileId, analysis));
    else if (this.tool === 'carry' && save?.base?.length) out.push(carryBase(save.base));
    if (this.tool === 'carry' && save?.fixable?.length && this.profileId) {
      const pid = this.profileId;
      out.push(fixedCard(save.fixable, this.state?.config.valorFixed?.[pid] ?? { on: [], off: [] }, (choice) => this.run(this.api.setValorFixed(pid, choice))));
    }
    if (this.shows('cycle')) return out;
    if (this.tool === 'stages') return [...out, ...this.stagesResult(save, analysis)];
    if (!analysis?.result || !this.shows(analysis.resultKind)) return this.tool === 'carry' && save ? [...out, carryWhy()] : out;
    if (this.tool === 'carry') return [...out, ...this.carryResult(save, analysis, analysis.result)];
    return [...out, ...this.teamResult(analysis.result, save, analysis)];
  }

  /** One change of the list: what it is about, what leaves and what comes in. */
  private stepCard(text: string, number: number, refine: { from: number; to: number } | undefined): HTMLElement {
    const step = readStep(text);
    const line = (label: string, value: Node): HTMLElement => h('div', 'pn-line', h('span', '', label), value);
    const forge = refine ? line(L`Refinar`, h('b', 'sv-text--warn', `+${refine.from} → +${refine.to}`)) : null;
    if (!step) return card(String(number), null, h('p', '', text), forge);
    const what = step.kind === 'hero' ? L`Herói` : step.kind === 'skills' ? L`Habilidades` : step.slot;
    return card(
      h('span', '', h('i', 'pn-order', String(number)), step.hero),
      what,
      h(
        'div',
        'pn-lines',
        step.from ? line(L`Sai`, thing(step.from)) : null,
        step.to ? line(L`Entra`, thing(step.to)) : null,
        step.detail ? line(step.kind === 'hero' ? L`Habilidades` : L`Usar`, h('b', '', step.detail)) : null,
        forge,
      ),
    );
  }

  /** The plan first, and the changes of the team one touch away: the button that puts them on is at the foot. */
  private carryResult(save: ValorIdleSummary | undefined, analysis: ValorAnalysisState, result: ValorAnalysisResult): Array<HTMLElement | null> {
    const report = analysis.carry;
    if (!report) return [];
    const { stage } = report.plan.day;
    const here = save?.stage === stage && !save.advancing;
    const go = this.button(here ? L`O time já está aqui` : L`Ir para esta fase`, 'btn-secondary', () => this.goTo(stage));
    go.disabled = analysis.moving !== null || here || !save || stage > save.frontier;
    const time = analysis.resultKind ? analysis.timing[analysis.resultKind] : undefined;
    const pid = this.profileId ?? '';
    const controls = report.help
      ? {
          labelOf: (id: string) => this.labelOf(id),
          gone: analysis.orgGone,
          trades: {
            plan: 'xp' as const,
            main: pid,
            run: this.state?.valorIdle.trading ?? null,
            choices: analysis.orgTrades.xp,
            accept: this.state?.config.valorTradeAccept === true,
            step: null,
            pick: () => undefined,
            start: (step: ValorTradeStep) => this.run(this.api.valorTrade(pid, 'xp', step)),
            stop: () => this.run(this.api.valorTradeStop()),
          },
        }
      : null;
    return [
      ...carryView(report, result.steps.length, h('div', '', this.farmNote(), h('div', 'vt-buttons', go)), controls),
      group(L`O que muda no time`, result.steps.map((step, i) => this.stepCard(step, i + 1, result.refine.find(({ itemId }) => step.endsWith(`#${itemId}`))))),
      time?.finishedAt ? h('p', 'bm-note', this.tookText(time)) : null,
    ];
  }

  private teamResult(result: ValorAnalysisResult, save: ValorIdleSummary | undefined, analysis: ValorAnalysisState): Array<HTMLElement | null> {
    const out: Array<HTMLElement | null> = [];
    const { before, after, steps, today } = result;
    const buying = this.tool === 'market';
    const wins = (stage: number, from: number, to: number): HTMLElement => compare(L`Chefe ${stage}`, percent(from), percent(to), Math.round(to * 100) - Math.round(from * 100));
    const now = today && steps.length > 0 ? today : null;
    const time = analysis.kind ? analysis.timing[analysis.kind] : undefined;
    if (result.emptyPlaces) out.push(notice('warn', L`Seu time tem vaga vazia, e a análise só troca, não preenche. Coloque um herói nela no jogo e analise de novo.`));
    if (steps.length === 0) out.push(notice('good', buying ? L`Nenhum anúncio com esses filtros melhora o seu time.` : analysis.resultKind === 'new' && result.settled !== false ? L`Seu time já está no melhor que encontrei: nada para trocar.` : L`Nenhuma troca: o time de hoje continua o melhor.`));
    out.push(
      card(
        now ? L`Com o nível e o refino de hoje` : L`Seu time`,
        null,
        now
          ? tiles(compare(L`XP/min`, short(now.before.farm), short(now.after.farm), now.after.farm - now.before.farm), wins(result.bossStage, now.before.boss, now.after.boss))
          : tiles(compare(L`XP/min`, short(before.farm), short(after.farm), after.farm - before.farm), wins(result.bossStage, before.boss, after.boss), wins(result.nextBossStage, before.nextBoss, after.nextBoss)),
      ),
    );
    if (now) {
      out.push(
        card(
          result.inAWeek ? L`Com o nível de daqui a 7 dias` : L`Com todos no mesmo nível`,
          null,
          tiles(compare(L`XP/min`, short(before.farm), short(after.farm), after.farm - before.farm), wins(result.bossStage, before.boss, after.boss), wins(result.nextBossStage, before.nextBoss, after.nextBoss)),
          h('p', 'sv-dim', L`Todas as peças no mínimo em +3, antes e depois, para a escolha ser justa.`),
        ),
      );
      // A hero who already wins at the level of today needs no leveling first.
      const ready = result.duels.filter((duel) => duel.winsFrom !== null && duel.winsFrom <= duel.enterLevel);
      const behind = now.behind.filter((line) => !ready.some((duel) => duel.enters.startsWith(`${line.split(' (')[0]} `)));
      if (behind.length > 0) out.push(notice('warn', L`Suba antes de trocar, ou use as Transferências de EXP: ${behind.join(', ')}.`));
      if (behind.length > 0 && analysis.resultKind === 'new') out.push(h('p', 'sv-dim', L`As trocas contam com esse herói já no nível. Para melhorar hoje, sem treinar ninguém, marque "Itens".`));
    }
    if ((analysis.resultKind === 'new' || analysis.resultKind === 'itemsPets') && result.settled === false) out.push(notice('warn', L`A busca parou no limite de tempo, antes de esgotar as trocas. Analisar de novo depois de aplicar ainda pode achar mais.`));
    if (steps.length > 0) {
      out.push(h('h3', 'pn-title', buying ? L`Vale comprar` : L`O que muda`, h('span', 'pn-count', String(steps.length))));
      const refineOf = (step: string): { from: number; to: number } | undefined => result.refine.find(({ itemId }) => step.endsWith(`#${itemId}`));
      steps.forEach((step, i) => {
        const buy = result.buys.find((row) => row.step === i);
        out.push(buy && this.profileId ? this.market.step(this.profileId, step, buy, save?.gold ?? null, analysis.market?.dia ?? null, analysis.status !== 'idle') : this.stepCard(step, i + 1, refineOf(step)));
      });
      out.push(...this.market.bill(result, save?.gold ?? null, analysis.market?.dia ?? null));
    }
    for (const duel of result.duels) {
      const today = duel.enterLevel >= duel.leaveLevel || (duel.winsFrom !== null && duel.winsFrom <= duel.enterLevel);
      const when =
        duel.enterLevel >= duel.leaveLevel
          ? L`Já pode trocar hoje.`
          : duel.winsFrom === null
            ? L`Hoje está no nível ${duel.enterLevel}: só compensa perto do nível ${duel.leaveLevel} do outro.`
            : duel.winsFrom <= duel.enterLevel
              ? L`Já ganha mesmo no nível ${duel.enterLevel} de hoje.`
              : L`Hoje está no nível ${duel.enterLevel}: passa a ganhar a partir do nível ${duel.winsFrom}.`;
      out.push(notice(today ? 'good' : 'warn', h('b', '', when), ' ', result.inAWeek ? L`Em 7 dias, com o nível que cada um vai ter, ${duel.enters} rende ${Math.round(duel.better * 100)}% a mais que ${duel.leaves}.` : L`No mesmo nível, ${duel.enters} rende ${Math.round(duel.better * 100)}% a mais que ${duel.leaves}.`));
    }
    if (result.refine.length > 0) {
      out.push(
        card(
          L`Precisam de refino`,
          String(result.refine.length),
          h('div', 'pn-lines', ...result.refine.map((piece) => h('div', 'pn-line', h('span', '', `${piece.hero} · ${piece.label}`), h('b', '', `+${piece.from} → +${piece.to}`)))),
          notice('warn', L`Aplicar as trocas não refina. O ganho sem refinar é o do primeiro quadro, "Com o nível e o refino de hoje".`),
          h('div', 'vt-buttons', this.button(L`Abrir o refino`, 'btn-secondary', () => this.state && this.run(this.show(this.state, 'refine')))),
        ),
      );
    }
    for (const move of result.transfers) {
      out.push(
        card(
          L`Transferência de EXP`,
          null,
          h('div', 'pn-lines', h('div', 'pn-line', h('span', '', L`Passa`), h('b', '', L`${move.fromLabel} (nível ${move.fromLevel})`)), h('div', 'pn-line', h('span', '', L`Recebe`), h('b', '', L`${move.toLabel} (nível ${move.toLevel})`))),
          notice('bad', L`O jogo apaga o herói que passa.`),
        ),
      );
    }
    /** "Name: rest", with the name standing out. */
    const named = (line: string): HTMLElement => {
      const at = line.indexOf(': ');
      return at < 0 ? h('p', '', line) : h('div', 'pn-named', thing(line.slice(0, at)), h('span', '', line.slice(at + 2)));
    };
    const { tested, skipped } = result;
    out.push(
      group(L`Quem carrega o time no chefe`, (result.carries ?? []).map(named), true),
      group(L`Também valeriam, mas passam do seu saldo`, (result.overBudget ?? []).map(named)),
      group(L`Mais raros que ficaram de fora`, result.stayedOut.map(named)),
      group(L`Itens raros sem dono`, result.spareItems.map(named)),
      group(L`Testados que não entraram`, result.rejected.map(named)),
      howItWorks(
        time?.finishedAt ? this.tookText(time) : null,
        analysis.market ? L`Lidos no Mercado: ${analysis.market.read} anúncios. Foram para o teste os ${analysis.market.tested} mais promissores: use os filtros para testar outros.` : null,
        L`Testados: ${tested.heroes} heróis e ${tested.items} itens.`,
        skipped.items + skipped.heroes + skipped.copies > 0 ? L`O teste é de Épico para cima. Ficaram de fora ${skipped.items} itens e ${skipped.heroes} heróis de raridade menor, e ${skipped.copies} cópias mais fracas de um herói que você tem. Raridade menor só entra quando faltam Épicos.` : null,
        result.balance,
      ),
    );
    return out;
  }

  private button(label: string, className: string, onClick: () => unknown): HTMLButtonElement {
    const el = h('button', `btn ${className} btn-sm`, label) as HTMLButtonElement;
    el.type = 'button';
    el.addEventListener('click', onClick);
    return el;
  }

  private riskQuestion(key: string, detail: string, apply: () => void): HTMLElement[] {
    const accept = (): void => {
      this.setConfirming(key, false);
      apply();
    };
    return [
      ...(detail ? [h('p', '', detail)] : []),
      risk(L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada.`, L`O hub vai apertar os botões do jogo para fazer as trocas da lista. Este botão não refina, vende nem compra.`),
      h('div', 'vt-buttons', this.button(L`Aceito o risco, aplicar`, 'btn-primary', accept), this.button(L`Cancelar`, 'btn-secondary', () => this.setConfirming(key, false))),
    ];
  }

  /** The cost and the stage come from the save of now, and the question lists all that will happen. */
  private askEverything(pid: ProfileId): void {
    const refine = this.state?.valorIdle.analyses[pid]?.result?.refine ?? [];
    this.runFor(
      pid,
      this.api.valorPlan(pid, { refine: refine.map(({ itemId, to }) => ({ itemId, to })) }).then((plan) => {
        this.everything.set(pid, plan);
        this.refresh();
      }),
    );
  }

  private everythingQuestion(pid: ProfileId, plan: ValorPlan, swaps: ValorAnalysisState['swaps']): HTMLElement[] {
    const { refine, refineTotal: cost, farmStage } = plan;
    const close = (): void => {
      this.everything.delete(pid);
      this.refresh();
    };
    const go = (): void => {
      close();
      this.runFor(pid, this.api.valorEverything(pid, refine.map(({ itemId, to }) => ({ itemId, to })), { fragments: cost.maxFragments, gold: cost.maxGold }));
    };
    const poor = plan.fragments < cost.fragments || plan.gold < cost.gold;
    return [
      h('p', 'vt-strong', L`${this.labelOf(pid)}: o hub vai fazer, nesta ordem`),
      h(
        'ol',
        'sv-steps',
        h('li', '', L`Aplicar no jogo as mudanças da lista acima (${swaps.left}).`),
        h(
          'li',
          '',
          refine.length === 0
            ? L`Refinar: nada a fazer.`
            : L`Refinar ${refine.map((row) => `${row.name} (+${row.level} → +${row.to})`).join(', ')}. Gasta no máximo ${short(cost.maxFragments)} fragmentos e ${short(cost.maxGold)} de ouro.`,
        ),
        h('li', '', farmStage === null ? L`Ficar na fase de hoje: nenhum chefe com baú serve para o time.` : L`Ir para a fase de chefe com baú que mais rende: hoje, a ${farmStage}. Depois da primeira luta, confere se o baú ainda cai com o time novo.`),
      ),
      ...(poor ? [notice('warn', L`Faltam fragmentos ou ouro para todo o refino: ele vai parar no meio, e a fase não muda.`)] : []),
      risk(L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada.`, L`Cada etapa só começa quando o jogo confirma a anterior.`),
      h('div', 'vt-buttons', this.button(L`Aceito o risco, pode fazer`, 'btn-primary', go), this.button(L`Cancelar`, 'btn-secondary', close)),
    ];
  }

  /** The button comes only after an analysis with changes, and puts on exactly the list above it. */
  private swapControls(pid: ProfileId, swaps: ValorAnalysisState['swaps']): Array<HTMLElement | null> {
    const apply = (undo: boolean): void => this.runFor(pid, this.api.valorApply([pid], undo, this.part));
    if (swaps.status === 'queued') return [h('p', '', L`As trocas desta conta estão na fila.`)];
    const parts = h('select', 'pn-part') as HTMLSelectElement;
    parts.setAttribute('aria-label', L`O que aplicar`);
    parts.append(...VALOR_PART_CHOICES.map((part) => new Option(valorPartName(part), part, false, part === this.part)));
    parts.addEventListener('change', () => {
      this.part = parts.value as ValorPart;
      this.confirming.delete(pid);
      this.refresh();
    });
    if (swaps.status === 'running') return [progress(swaps.total - swaps.left, swaps.total), notice('warn', L`Aplicando no jogo: faltam ${swaps.left} de ${swaps.total}. Não mexa no jogo agora.`)];
    if (this.confirming.has(pid)) return this.riskQuestion(pid, '', () => apply(false));
    const all = this.everything.get(pid);
    if (all) return this.everythingQuestion(pid, all, swaps);
    const text = {
      idle: '',
      done: L`Pronto: o jogo confirmou todas as trocas.`,
      partial: L`Mudanças que faltaram: ${swaps.left} de ${swaps.total}. Termine o chefe ou a masmorra e tente de novo.`,
      undone: L`Desfeito: o time voltou a ser como era.`,
    }[swaps.status];
    const whole = swaps.status === 'done' && swaps.left === 0;
    return [
      ...(text ? [notice(swaps.status === 'partial' ? 'warn' : 'good', text)] : []),
      ...(swaps.error ? [notice('warn', swaps.error)] : []),
      h(
        'div',
        'vt-buttons',
        whole ? null : parts,
        whole ? null : this.button(L`Aplicar trocas no jogo`, 'btn-primary', () => this.setConfirming(pid, true)),
        whole || this.shows('cycle') ? null : this.button(L`Aplicar tudo e farmar`, 'btn-secondary', () => this.askEverything(pid)),
        swaps.canUndo ? this.button(L`Desfazer`, 'btn-secondary', () => apply(true)) : null,
      ),
    ];
  }
}
