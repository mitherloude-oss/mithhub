import type { IdleViewerApi } from '../shared/ipc.js';
import type { GameConfig, ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorPetGoal, ValorAnalysisKind, ValorAnalysisResult, ValorAnalysisState, ValorIdleSummary, ValorTiming } from '../shared/valoridle.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { patch } from './simple-view.js';
import type { IconName } from './icons.js';
import type { ValorPlan } from '../shared/valoridle-actions.js';
import type { ValorPart } from '../shared/valoridle-swaps.js';
import { ValorMarketView } from './valor-market-view.js';
import { VALOR_ACTION_TOOLS, valorActionName, ValorActionsView, valorPartButtons, valorPartName, type ValorActionTool } from './valor-actions-view.js';

const GAME_ID = 'valoridle';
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

export const VALOR_TOOLS = ['new', 'all', 'pets', 'stages', 'market', 'copy', ...VALOR_ACTION_TOOLS] as const;
export type ValorTool = (typeof VALOR_TOOLS)[number];

const isAction = (tool: ValorTool): tool is ValorActionTool => (VALOR_ACTION_TOOLS as readonly string[]).includes(tool);

export const VALOR_TOOL_ICONS: Record<ValorTool, IconName> = { new: 'search', all: 'shield', pets: 'people', stages: 'trend', market: 'tag', copy: 'copy', refine: 'edit', fuse: 'plus', farm: 'play' };

export function valorToolName(tool: ValorTool): string {
  if (isAction(tool)) return valorActionName(tool);
  switch (tool) {
    case 'new':
      return L`Analisar itens e heróis`;
    case 'all':
      return L`Melhores itens PvE`;
    case 'pets':
      return L`Melhores pets`;
    case 'stages':
      return L`Melhor fase para XP`;
    case 'market':
      return L`Analisar mercado`;
    default:
      return L`Copiar para a IA`;
  }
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
  private readonly body = h('div', 'vt-result');
  private readonly swaps = h('div', 'vt-result');
  private readonly all = h('div', 'vt-result');
  /** Lists of changes of other accounts the person opened. */
  private readonly openLists = new Set<string>();
  private readonly rarities = h('input', '') as HTMLInputElement;
  private readonly raritiesText = h('span', '');
  private readonly raritiesRow = h('label', 'bm-note', this.rarities, ' ', this.raritiesText);
  private readonly closeBtn = h('button', 'modal-close-btn', '✕') as HTMLButtonElement;
  private tool: ValorTool = 'new';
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
    this.root.id = 'valor-tools';
    setInterval(() => {
      if (this.open && this.state && this.tick(this.state)) this.refresh();
    }, 1000);
    this.title.id = 'valor-tools-title';
    this.root.setAttribute('aria-labelledby', this.title.id);
    this.tabs.setAttribute('role', 'tablist');
    this.body.setAttribute('role', 'status');
    this.closeBtn.type = this.action.type = 'button';
    this.rarities.type = 'checkbox';
    this.closeBtn.addEventListener('click', () => this.close());
    this.action.addEventListener('click', () => this.start());
    this.root.append(
      h('div', 'modal-header', h('div', 'vt-heading', this.title, this.account), this.closeBtn),
      h('div', 'modal-body bm-body', this.tabs, this.intro, this.market.root, this.action, this.raritiesRow, this.all, this.body, this.swaps, this.actions.root),
    );
    document.body.append(this.root);
  }

  get isOpen(): boolean {
    return this.open;
  }

  isShowing(tool: ValorTool): boolean {
    return this.open && this.tool === tool;
  }

  async show(state: ViewerStateSnapshot, tool: ValorTool): Promise<void> {
    const game = state.config.games.find((g) => g.id === GAME_ID);
    if (!game || game.profileIds.length === 0) return;
    const focused = state.focusedProfileId;
    const keep = this.profileId && game.profileIds.includes(this.profileId) ? this.profileId : game.profileIds[0];
    this.profileId = focused && game.profileIds.includes(focused) ? focused : keep;
    this.part = 'all';
    this.tool = tool;
    this.copied.clear();
    this.farmOff.clear();
    this.confirming.clear();
    this.everything.clear();
    this.open = true;
    this.root.classList.remove('hidden');
    this.update(state);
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
    this.state = state;
    if (!this.open) return;
    const game = state.config.games.find((g) => g.id === GAME_ID);
    const here = state.activeSection === 'games' && state.config.activeGameId === GAME_ID;
    const focused = state.focusedProfileId;
    if (focused && game?.profileIds.includes(focused)) this.profileId = focused;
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
    this.intro.textContent = acting && save ? '' : this.introText(save);
    this.actions.root.hidden = !acting || !save;
    this.action.hidden = this.body.hidden = this.swaps.hidden = acting;
    this.raritiesRow.hidden = acting || this.tool === 'copy' || this.tool === 'stages' || this.tool === 'market' || this.tool === 'pets';
    this.market.root.hidden = this.tool !== 'market' || !save;
    if (this.tool === 'market') this.market.update(state);
    this.raritiesText.textContent = L`Testar também as raridades baixas (demora mais)`;
    if (isAction(this.tool)) {
      this.all.hidden = true;
      if (save) this.actions.update(state, pid, this.tool);
      return;
    }
    this.action.disabled = !save || (this.tool !== 'copy' && !this.isFree(analysis));
    this.action.textContent = this.tool === 'copy' ? L`Copiar tudo` : analysis?.status === 'queued' ? L`Na fila…` : analysis?.status === 'running' ? L`Analisando…` : this.tool === 'stages' ? L`Simular as fases` : this.tool === 'market' && this.market.mode === 'worth' ? L`Ver os preços` : L`Analisar`;
    const copied = this.copied.get(pid) ?? '';
    patch(this.body, [analysis && analysis.status !== 'idle' ? Math.floor(Date.now() / 1000) : 0, this.tool, this.market.mode, pid, this.confirming.has(`${pid}:xp`), this.confirming.has(`${pid}:boss`), analysis, save?.stages, save?.chestStage, save?.power, save?.stage, save?.advancing, save?.stuck, copied, Boolean(save), language, this.farms(pid), this.farmOff.has(pid), ...(this.tool === 'market' ? [save?.gold, state.valorIdle.readingMarket, [...this.market.seen]] : [])], () => [
      ...(this.tool === 'copy' ? copied.split('\n').filter(Boolean).map((line, i) => h('p', i === 0 ? 'vt-strong' : '', line)) : this.result(save, analysis)),
    ]);
    const list = analysis !== null && analysis.status === 'idle' && analysis.resultKind === this.tool && analysis.swaps.total > 0 ? analysis.swaps : null;
    if (!list || this.isApplying(analysis)) {
      this.confirming.delete(pid);
      this.everything.delete(pid);
    }
    patch(this.swaps, [pid, list, this.confirming.has(pid), this.everything.get(pid), this.part, language], () => (list ? this.swapControls(pid, list) : []));
    this.updateAll(state, game);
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

  /** Changes every second while an account waits or fights, so the clocks on screen go on. */
  private tick(state: ViewerStateSnapshot): number {
    return Object.values(state.valorIdle.analyses).some((one) => one.status !== 'idle') ? Math.floor(Date.now() / 1000) : 0;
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
    if (tool === 'stages' || tool === 'worth' || analysis.resultKind !== tool) return [];
    return analysis.result?.steps ?? [];
  }

  /** The Market tool has two analyses. */
  private kind(tool: ValorAnalysisKind): ValorAnalysisKind {
    return tool === 'market' ? this.market.mode : tool;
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
    const read = game.profileIds.filter((id) => state.valorIdle.profiles[id]);
    const rows = read.map((id) => ({ id, label: this.labelOf(id), analysis: state.valorIdle.analyses[id] ?? null }));
    const shown = tool !== 'copy' && read.length > 1;
    const ready = tool === 'stages' || tool === 'pets' ? [] : rows.filter(({ analysis }) => analysis?.resultKind === tool && this.isFree(analysis) && analysis.swaps.left > 0).map(({ id }) => id);
    if (ready.length === 0) this.confirming.delete(ALL);
    // Pets: one button per goal, for the accounts whose result for that goal changes something.
    const petReady = (goal: ValorPetGoal): ProfileId[] =>
      tool !== 'pets' ? [] : rows.filter(({ analysis }) => analysis?.resultKind === 'pets' && analysis.pets && this.isFree(analysis) && analysis.pets[goal].rows.some((row) => row.changes)).map(({ id }) => id);
    const petGoals = [['xp', L`Usar os pets de XP em todas`], ['boss', L`Usar os pets de passar de fase em todas`]] as const;
    const petLists = petGoals.map(([goal, label]) => ({ goal, label, ids: petReady(goal), key: `${ALL}:${goal}` }));
    for (const { ids, key } of petLists) if (ids.length === 0) this.confirming.delete(key);
    patch(this.all, [this.tick(state), shown, tool, tool === 'worth' ? this.profileId : null, rows, ready, this.confirming.has(ALL), petLists.map(({ ids, key }) => [ids, this.confirming.has(key)]), state.config.language], () => {
      if (!shown) return [];
      const start = this.button(tool === 'worth' ? L`Ver os preços em todas as contas` : L`Analisar todas as contas`, 'btn-secondary', () => this.run(this.api.valorAnalyze(read, tool, this.rarities.checked)));
      start.disabled = !rows.some(({ analysis }) => this.isFree(analysis));
      const stop = this.button(L`Parar a análise`, 'btn-secondary', () => this.run(this.api.valorStop()));
      stop.disabled = rows.every(({ analysis }) => this.isFree(analysis));
      const started = rows.filter(({ analysis }) => analysis !== null && (analysis.kind === tool || (tool === 'stages' ? analysis.stages : tool === 'worth' ? analysis.worth : analysis.resultKind === tool)));
      return [
        h('h3', '', L`Todas as contas`),
        this.totalLine(this.round(started.map(({ analysis }) => analysis!), tool)),
        ...petLists.flatMap(({ goal, label, ids, key }) =>
          ids.length === 0
            ? []
            : this.confirming.has(key)
              ? this.riskQuestion(key, L`Contas: ${ids.map((id) => this.labelOf(id)).join(', ')}.`, () =>
                  // One account after the other: the game of each one is changed by itself.
                  this.run(ids.reduce<Promise<unknown>>((before, id) => before.then(() => this.api.valorPets(id, goal)), Promise.resolve())),
                )
              : [h('div', 'vt-buttons', this.button(`${label} (${ids.length})`, 'btn-primary', () => this.setConfirming(key, true)))],
        ),
        ...(this.confirming.has(ALL)
          ? this.riskQuestion(ALL, `${valorPartName(this.part)}. ${L`Contas: ${ready.map((id) => this.labelOf(id)).join(', ')}.`}`, () => this.run(this.api.valorApply(ready, false, this.part)))
          : [h('div', 'vt-buttons', start, stop, ready.length > 0 ? this.button(L`Aplicar em todas (${ready.length})`, 'btn-primary', () => this.setConfirming(ALL, true)) : null)]),
        ...started.map(({ id, label, analysis }) => {
          const line = h('p', '', h('strong', '', `${label}: `), this.accountLine(analysis!, tool));
          const changes = this.changesOf(analysis!, tool);
          // What each account will change, right under the buttons; open while the question is asked.
          if (changes.length > 0 && analysis!.status === 'idle') {
            const asking = this.confirming.has(ALL) || petLists.some(({ key, ids }) => this.confirming.has(key) && ids.includes(id));
            const box = h('details', 'vt-more', h('summary', '', h('strong', '', `${label}: `), this.accountLine(analysis!, tool)), h('ul', 'sv-steps', ...changes.map((text) => h('li', '', text))));
            const details = box as HTMLDetailsElement;
            // The list is drawn again every second while an account runs: what the person opened stays open.
            const mark = `${tool}:${id}`;
            details.open = asking || this.openLists.has(mark);
            details.addEventListener('toggle', () => (details.open ? this.openLists.add(mark) : this.openLists.delete(mark)));
            return box;
          }
          // The whole list of the other accounts, one touch away; the one on screen is already below.
          if (tool !== 'worth' || !analysis?.worth || analysis.status !== 'idle' || id === this.profileId) return line;
          const prices = h('details', 'vt-more', h('summary', '', L`Ver ${label}`), ...this.market.worth(analysis.worth)) as HTMLDetailsElement;
          prices.open = this.openLists.has(`worth:${id}`);
          prices.addEventListener('toggle', () => (prices.open ? this.openLists.add(`worth:${id}`) : this.openLists.delete(`worth:${id}`)));
          return prices;
        }),
      ];
    });
  }

  /** One account in one line: where it is in the queue, or what came out. */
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
    const done = times.every((time) => time.finishedAt);
    const end = done ? Math.max(...times.map((time) => time.finishedAt!)) : Date.now();
    const sum = times.reduce((total, time) => total + ((time.finishedAt ?? (time.startedAt ? Date.now() : 0)) - (time.startedAt ?? time.finishedAt ?? 0)), 0);
    return h('p', 'vt-strong', done ? L`Todas: ${duration(end - begin)} do início ao fim · soma das análises: ${duration(sum)} · média por conta: ${duration(sum / times.length)}` : L`Todas: ${duration(end - begin)} até agora`);
  }

  private accountLine(analysis: ValorAnalysisState, tool: ValorAnalysisKind): string {
    const line = this.accountState(analysis, tool);
    const time = analysis.timing[tool];
    if (!time) return line;
    if (analysis.kind === tool && analysis.status === 'running' && time.startedAt) return `${line} · ${duration(Date.now() - time.startedAt)}`;
    return analysis.status === 'idle' && time.finishedAt ? `${line} · ${duration(time.finishedAt - (time.startedAt ?? time.queuedAt))}` : line;
  }

  private accountState(analysis: ValorAnalysisState, tool: ValorAnalysisKind): string {
    if (analysis.kind === tool && analysis.status === 'queued') return L`na fila`;
    if (analysis.kind === tool && analysis.status === 'running') return L`analisando`;
    if (analysis.kind === tool && analysis.error) return analysis.error;
    if (tool === 'pets' || tool === 'worth') return L`pronto · toque na conta para ver`;
    if (tool === 'stages') return analysis.stages?.chest ? L`pronto · fica na fase ${analysis.stages.chest.stage}, ${short(analysis.stages.chest.xpPerMinute)}/min` : L`pronto · nenhum chefe com baú que o time vença`;
    const { result, swaps } = analysis;
    if (!result) return '';
    if (swaps.status === 'queued') return L`trocas na fila`;
    if (swaps.status === 'running') return L`aplicando: faltam ${swaps.left} de ${swaps.total}`;
    if (swaps.status === 'done') return L`trocas feitas`;
    if (swaps.status === 'partial') return [L`faltaram ${swaps.left} de ${swaps.total}`, swaps.error].filter(Boolean).join(' · ');
    if (result.steps.length === 0) return tool === 'market' ? L`pronto · nada para comprar` : L`pronto · nenhuma troca`;
    return L`pronto · ${result.steps.length} mudanças · XP ${short(result.before.farm)} → ${short(result.after.farm)}/min · chefe ${result.bossStage}: ${percent(result.before.boss)} → ${percent(result.after.boss)}`;
  }

  private petsResult(analysis: ValorAnalysisState | null): HTMLElement[] {
    const pid = this.profileId;
    const pets = analysis?.pets;
    if (!pid || !pets) return [];
    const { swaps } = analysis;
    const busy = !this.isFree(analysis);
    const goals = [['xp', L`Para ganhar XP`], ['boss', L`Para passar de fase`]] as const;
    return goals.flatMap(([goal, title]) => {
      const { stage, before, after, rows } = pets[goal];
      const changes = rows.some((row) => row.changes);
      const key = `${pid}:${goal}`;
      const done = pets.applied === goal && swaps.status === 'done';
      const status =
        pets.applied !== goal ? '' : swaps.status === 'queued' ? L`As trocas desta conta estão na fila.` : swaps.status === 'running' ? L`Aplicando no jogo: faltam ${swaps.left} de ${swaps.total}. Não mexa no jogo agora.` : done ? L`Pronto: o jogo confirmou todas as trocas.` : swaps.status === 'undone' ? L`Desfeito: o time voltou a ser como era.` : (swaps.error ?? '');
      const gain = goal === 'xp' ? L`XP/min: ${short(before.xp)} → ${short(after.xp)}` : L`Vitórias: ${percent(before.wins)} → ${percent(after.wins)} · vida tirada do chefe: ${percent(before.damage)} → ${percent(after.damage)}`;
      return [
        h('h3', '', title),
        h('p', 'bm-note', L`Testado em ${stage}.`),
        ...(changes ? [h('p', 'vt-strong', gain)] : [h('p', '', L`Os pets de hoje já são os melhores: nenhuma troca rende 1% ou mais.`)]),
        ...rows.map((row) => h('p', row.changes ? '' : 'sv-dim', h('strong', '', `${row.hero}: `), row.to || L`sem pet`, row.changes ? L` (hoje: ${row.from || L`sem pet`})` : '')),
        ...(status ? [h('p', swaps.status === 'partial' ? 'sv-text--warn' : 'vt-strong', status)] : []),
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
      ];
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
    if (this.farms(pid)) return h('p', 'sv-text--warn', L`O farm automático está ligado nesta conta. Escolher uma fase aqui desliga ele.`);
    return this.farmOff.has(pid) ? h('p', 'sv-text--warn', L`Farm automático desligado em ${this.labelOf(pid)}: o time fica na fase que você escolheu.`) : null;
  }

  /** One stage and its yield, with the button that takes the team there. */
  private stageRow(label: string, row: { stage: number; xpPerMinute: number; wins: number; seconds: number }, save: ValorIdleSummary | undefined, moving: boolean): HTMLElement {
    const here = save?.stage === row.stage && !save.advancing;
    const go = this.button(here ? L`Aqui` : L`Ir`, 'btn-secondary', () => this.goTo(row.stage));
    go.disabled = moving || here || !save || row.stage > save.frontier;
    go.setAttribute('aria-label', L`Ir para ${label}`);
    return h('div', 'vt-row vt-row--go', h('span', '', label), h('span', 'sv-num', [L`${short(row.xpPerMinute)}/min · vence ${percent(row.wins)}`, row.seconds ? `${row.seconds} s` : ''].filter(Boolean).join(' · ')), go);
  }

  private stageNote(save: ValorIdleSummary, moving: ValorAnalysisState['moving']): HTMLElement[] {
    if (moving) return [h('p', 'vt-strong', moving === 'late' ? L`Troca no fim da luta: esperando o jogo aceitar.` : L`Trocando de fase no jogo…`)];
    const note = h('p', 'bm-note', L`"Ir" aperta o botão da fase no jogo e desliga o "Avançar sozinho", para o time ficar farmando nela. Os termos do ValorIdle proíbem robôs: use por sua conta e risco.`);
    if (save.advancing) return [note];
    const back = this.button(L`Voltar a avançar`, 'btn-secondary', () => this.goTo(null));
    back.title = L`Vai para a fronteira e liga o "Avançar sozinho" do jogo`;
    return [note, h('div', 'vt-buttons', back)];
  }

  /** The boss to stay in, how long its chest lasts, and the other stages below it. */
  private stagesResult(save: ValorIdleSummary | undefined, analysis: ValorAnalysisState | null): Array<HTMLElement | null> {
    const simulated = analysis?.stages ?? null;
    const move = analysis?.moving ?? null;
    const moving = move !== null;
    const out: Array<HTMLElement | null> = save && (save.stages.length > 0 || simulated) ? [this.farmNote(), ...this.stageNote(save, move)] : [];
    const best = simulated ? simulated.chest : (save?.chestStage ?? null);
    const power = simulated ? simulated.power : (save?.power ?? null);
    if (best) {
      const level = simulated?.chest?.chestLevel ?? null;
      out.push(
        h('h3', '', L`Recomendada: chefe com baú`),
        this.stageRow(best.name, best, save, moving),
        h('p', 'bm-note', L`Cada vitória pode dar baú: 70% Dourado (um a cada 15 min de jogo), 10% Vermelho, 20% Azul.`),
      );
      if (best.chestPower !== null && power !== null) {
        out.push(
          h(
            'p',
            '',
            level === null
              ? L`O baú continua caindo aqui até o time passar do Poder ${short(best.chestPower)} (hoje ${short(power)}).`
              : L`O baú continua caindo aqui até o time passar do Poder ${short(best.chestPower)}, perto do nível ${level} (hoje ${short(power)}).`,
          ),
        );
      }
      if (best.wins < 0.9) out.push(h('p', 'sv-text--warn', L`Nenhum chefe com baú é seguro hoje: nesta o time ainda perde parte das lutas.`));
    } else if (simulated || (save && save.stages.length > 0)) out.push(h('p', 'sv-text--warn', L`Nenhuma fase de chefe com baú que o time vença apareceu aqui.`));
    if (simulated) {
      const others = simulated.best.filter((row) => row.stage !== best?.stage && row.wins > 0);
      out.push(h('h3', '', L`Outros chefes com baú, simulados com o time de hoje`), h('p', '', L`Agora: ${simulated.now.name}, ${short(simulated.now.xpPerMinute)}/min · vence ${percent(simulated.now.wins)}`), ...others.map((row) => this.stageRow(row.name, row, save, moving)));
    }
    if (save && save.stages.length > 0) {
      const rows = save.stages.filter((row) => row.wins > 0 && (simulated || row.stage !== best?.stage));
      out.push(h('h3', '', L`Medido pelo jogo`), h('p', 'bm-note', L`Só chefes que ainda dão baú. É a média de tudo que já foi jogado em cada um, também com times antigos.`), ...rows.map((row) => this.stageRow(row.name, row, save, moving)));
    } else if (save) out.push(h('p', 'sv-dim', L`O jogo ainda não mediu nenhum chefe com baú.`));
    return out;
  }

  private updateTabs(state: ViewerStateSnapshot, game: GameConfig, pid: ProfileId): void {
    const focused = state.focusedProfileId;
    const shown = focused && game.profileIds.includes(focused) ? [focused] : game.profileIds;
    const names = shown.map((id) => state.config.profiles.find((p) => p.id === id)?.label ?? id);
    this.tabs.hidden = shown.length < 2;
    patch(this.tabs, [shown, names, pid], () =>
      shown.map((id, i) => {
        const tab = h('button', `modal-tab${id === pid ? ' active' : ''}`, names[i]) as HTMLButtonElement;
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(id === pid));
        tab.addEventListener('click', () => {
          this.profileId = id;
          this.refresh();
        });
        return tab;
      }),
    );
  }

  private introText(save: ValorIdleSummary | undefined): string {
    if (!save) return L`Entre na conta do ValorIdle aqui no hub. A primeira leitura leva até 1 minuto.`;
    switch (this.tool) {
      case 'new':
        return L`Testa em luta todos os heróis fora do time, os ${save.newItems} itens novos e as peças livres do nível das que o time usa.`;
      case 'all':
        return L`Testa em luta tudo que está na mochila, não só o que é novo. Compara vitórias e XP, não o Poder.`;
      case 'pets':
        return L`Luta com cada pet em cada herói do time de hoje e mostra quem fica com qual, para ganhar XP e para passar de fase. Bônus de EXP, ouro e movimento valem para o time todo, mas só o maior conta.`;
      case 'stages':
        return L`O chefe com baú onde o seu time ganha mais XP por minuto.`;
      case 'market':
        if (this.market.mode === 'worth') return L`Mostra por quanto estão vendendo coisas parecidas com os seus 5 heróis do time, 5 do banco, 5 itens em uso e 5 parados. Não simula lutas: leva cerca de 1 minuto.`;
        return L`O hub abre o Mercado em uma conta, lê os anúncios e volta para a aba de antes. A leitura vale para todas as contas.`;
      default:
        return L`Copia time, heróis, itens, pets, regras do jogo e os anúncios do Mercado que estiverem na tela. Seu nick e seu login não vão junto.`;
    }
  }

  private result(save: ValorIdleSummary | undefined, analysis: ValorAnalysisState | null): Array<HTMLElement | null> {
    const out: Array<HTMLElement | null> = [];
    if (save?.stuck) {
      const { stage, losses } = save.stuck;
      out.push(h('p', 'sv-text--warn', analysis?.boss?.stage === stage ? L`Travado no chefe da fase ${stage}: ${losses} derrotas, nenhuma vitória. Chance simulada: ${percent(analysis.boss.wins)}.` : L`Travado no chefe da fase ${stage}: ${losses} derrotas, nenhuma vitória.`));
    }
    const worth = this.tool === 'market' && this.market.mode === 'worth';
    if (analysis?.kind === (worth ? 'worth' : this.tool)) {
      const reading = this.tool === 'market' && this.state ? this.market.reading(this.state) : '';
      const time = analysis.timing[analysis.kind];
      if (analysis.status === 'queued') out.push(h('p', 'sv-dim', reading || L`Na fila: o hub simula uma conta por vez.`), ...(time ? [h('p', 'sv-num', L`Na fila há ${duration(Date.now() - time.queuedAt)}`)] : []));
      if (analysis.status === 'running') out.push(h('p', 'sv-dim', L`Simulando as lutas. Costuma levar de 1 a 4 minutos; em PC com poucos núcleos, até 20.`), ...(time?.startedAt ? [h('p', 'vt-strong', L`Analisando há ${duration(Date.now() - time.startedAt)}`)] : []));
      if (analysis.status === 'idle' && time?.finishedAt) out.push(h('p', 'bm-note', this.tookText(time)));
      if (analysis.error) out.push(h('p', 'sv-text--warn', analysis.error));
    }
    if (worth) return [...out, ...(analysis?.worth ? this.market.worth(analysis.worth) : [])];
    if (this.tool === 'pets') return [...out, ...this.petsResult(analysis)];
    if (this.tool === 'stages') return [...out, ...this.stagesResult(save, analysis)];
    if (!analysis?.result || analysis.resultKind !== this.tool) return out;
    return [...out, ...this.teamResult(analysis.result, save, analysis)];
  }

  private teamResult(result: ValorAnalysisResult, save: ValorIdleSummary | undefined, analysis: ValorAnalysisState): Array<HTMLElement | null> {
    const out: Array<HTMLElement | null> = [];
    const fact = (label: string, value: string): HTMLElement => h('div', 'vt-row', h('span', '', label), h('span', 'sv-num', value));
    out.push(
      fact(L`XP/min no farm`, `${short(result.before.farm)} → ${short(result.after.farm)}`),
      fact(L`Vitória no chefe ${result.bossStage}`, `${percent(result.before.boss)} → ${percent(result.after.boss)}`),
      fact(L`Vitória no chefe ${result.nextBossStage}`, `${percent(result.before.nextBoss)} → ${percent(result.after.nextBoss)}`),
    );
    if (result.today && result.steps.length > 0) {
      const { before, after } = result.today;
      // A hero who already wins at the level of today needs no leveling first.
      const ready = result.duels.filter((duel) => duel.winsFrom !== null && duel.winsFrom <= duel.enterLevel);
      const behind = result.today.behind.filter((line) => !ready.some((duel) => duel.enters.startsWith(`${line.split(' (')[0]} `)));
      out.push(
        h('p', 'bm-note', L`Acima, todos no mesmo nível e com todas as peças no mínimo em +3, antes e depois, para a escolha ser justa.`),
        fact(L`Com o nível e o refino de hoje: XP/min`, `${short(before.farm)} → ${short(after.farm)}`),
        fact(L`Com o nível e o refino de hoje: chefe ${result.bossStage}`, `${percent(before.boss)} → ${percent(after.boss)}`),
      );
      if (behind.length > 0) out.push(h('p', 'sv-text--warn', L`Suba antes de trocar, ou use as Transferências de EXP: ${behind.join(', ')}.`));
    }
    const stepText = (step: string): string => {
      const piece = result.refine.find(({ itemId }) => step.endsWith(`#${itemId}`));
      return piece ? L`${step} (refinar de +${piece.from} até +${piece.to})` : step;
    };
    if (result.steps.length > 0) out.push(h('h3', '', this.tool === 'market' ? L`Vale comprar` : L`O que muda`), h('ol', 'sv-steps', ...result.steps.map((step, i) => {
      const buy = result.buys.find((row) => row.step === i);
      return buy && this.profileId ? this.market.step(this.profileId, stepText(step), buy, save?.gold ?? null, analysis.market?.dia ?? null, analysis.status !== 'idle') : h('li', '', stepText(step));
    })), ...this.market.bill(result, save?.gold ?? null, analysis.market?.dia ?? null));
    else out.push(h('p', '', this.tool === 'market' ? L`Nenhum anúncio com esses filtros melhora o seu time.` : L`Nenhuma troca: o time de hoje continua o melhor.`));
    for (const duel of result.duels) {
      const same = L`No mesmo nível, ${duel.enters} rende ${Math.round(duel.better * 100)}% a mais que ${duel.leaves}.`;
      const when =
        duel.enterLevel >= duel.leaveLevel
          ? L`Já pode trocar hoje.`
          : duel.winsFrom === null
            ? L`Hoje está no nível ${duel.enterLevel}: só compensa perto do nível ${duel.leaveLevel} do outro.`
            : duel.winsFrom <= duel.enterLevel
              ? L`Já ganha mesmo no nível ${duel.enterLevel} de hoje.`
              : L`Hoje está no nível ${duel.enterLevel}: passa a ganhar a partir do nível ${duel.winsFrom}.`;
      out.push(h('p', 'vt-duel', same, ' ', h('strong', '', when)));
    }
    if (result.refine.length > 0) {
      out.push(
        h('h3', '', L`Precisam de refino`),
        h('p', 'sv-text--warn', L`Aplicar as trocas não refina. O ganho com o refino de hoje está na linha "Com o nível e o refino de hoje".`),
        ...result.refine.map((piece) => h('p', '', L`${piece.hero} · ${piece.label}: de +${piece.from} até +${piece.to}`)),
      );
    }
    for (const move of result.transfers) {
      out.push(h('p', 'vt-duel', L`${move.fromLabel} (nível ${move.fromLevel}) pode passar EXP para ${move.toLabel} (nível ${move.toLevel}) com uma Transferência de EXP. O jogo apaga o herói que passa.`));
    }
    const { tested, skipped } = result;
    if (analysis.market) out.push(h('p', 'bm-note', L`Lidos no Mercado: ${analysis.market.read} anúncios. Foram para o teste os ${analysis.market.tested} mais promissores: use os filtros para testar outros.`));
    out.push(h('p', 'bm-note', L`Testados: ${tested.heroes} heróis e ${tested.items} itens.`));
    if (skipped.items + skipped.heroes + skipped.copies > 0) {
      out.push(h('p', 'bm-note', L`O teste é de Épico para cima. Ficaram de fora ${skipped.items} itens e ${skipped.heroes} heróis de raridade menor, e ${skipped.copies} cópias mais fracas de um herói que você tem. Raridade menor só entra quando faltam Épicos.`));
    }
    if (result.balance) out.push(h('p', 'bm-note', result.balance));
    if (result.overBudget?.length) out.push(h('h3', '', L`Também valeriam, mas passam do seu saldo`), ...result.overBudget.map((line) => h('p', 'sv-dim', line)));
    if (result.carries?.length) out.push(h('h3', '', L`Quem carrega o time no chefe`), ...result.carries.map((line) => h('p', 'sv-dim', line)));
    if (result.stayedOut.length > 0) out.push(h('h3', '', L`Mais raros que ficaram de fora`), ...result.stayedOut.map((line) => h('p', 'sv-dim', line)));
    if (result.spareItems.length > 0) out.push(h('h3', '', L`Itens raros sem dono`), ...result.spareItems.map((line) => h('p', 'sv-dim', line)));
    if (result.rejected.length > 0) {
      const more = h('details', 'vt-more', h('summary', '', L`Testados que não entraram (${result.rejected.length})`), ...result.rejected.map((line) => h('p', 'sv-dim', line)));
      out.push(more);
    }
    return out;
  }

  private button(label: string, className: string, onClick: () => void): HTMLButtonElement {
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
      h('p', 'sv-text--warn', L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada. O hub vai apertar os botões do jogo para fazer as trocas da lista. Este botão não refina, vende nem compra.`),
      ...(detail ? [h('p', '', detail)] : []),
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
        h('li', '', L`Aplicar no jogo as ${swaps.left} mudanças da lista acima.`),
        h(
          'li',
          '',
          refine.length === 0
            ? L`Refinar: nada a fazer.`
            : L`Refinar ${refine.map((row) => `${row.name} (+${row.level} → +${row.to})`).join(', ')}. Gasta no máximo ${short(cost.maxFragments)} fragmentos e ${short(cost.maxGold)} de ouro.`,
        ),
        h('li', '', farmStage === null ? L`Ficar na fase de hoje: nenhum chefe com baú serve para o time.` : L`Ir para a fase de chefe com baú que mais rende: hoje, a ${farmStage}. Depois da primeira luta, confere se o baú ainda cai com o time novo.`),
      ),
      ...(poor ? [h('p', 'sv-text--warn', L`Faltam fragmentos ou ouro para todo o refino: ele vai parar no meio, e a fase não muda.`)] : []),
      h('p', 'sv-text--warn', L`Cada etapa só começa quando o jogo confirma a anterior. Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada.`),
      h('div', 'vt-buttons', this.button(L`Aceito o risco, pode fazer`, 'btn-primary', go), this.button(L`Cancelar`, 'btn-secondary', close)),
    ];
  }

  /** The button comes only after an analysis with changes, and puts on exactly the list above it. */
  private swapControls(pid: ProfileId, swaps: ValorAnalysisState['swaps']): HTMLElement[] {
    const apply = (undo: boolean): void => this.runFor(pid, this.api.valorApply([pid], undo, this.part));
    if (swaps.status === 'queued') return [h('p', '', L`As trocas desta conta estão na fila.`)];
    const parts = valorPartButtons(
      this.part,
      (part) => {
        this.part = part;
        this.confirming.delete(pid);
        this.refresh();
      },
      () => {
        if (this.state) this.run(this.show(this.state, 'refine'));
      },
    );
    if (swaps.status === 'running') return [h('p', '', L`Aplicando no jogo: faltam ${swaps.left} de ${swaps.total}. Não mexa no jogo agora.`)];
    if (this.confirming.has(pid)) return this.riskQuestion(pid, '', () => apply(false));
    const all = this.everything.get(pid);
    if (all) return this.everythingQuestion(pid, all, swaps);
    const text = {
      idle: '',
      done: L`Pronto: o jogo confirmou todas as trocas.`,
      partial: L`Faltaram ${swaps.left} de ${swaps.total} mudanças. Termine o chefe ou a masmorra e tente de novo.`,
      undone: L`Desfeito: o time voltou a ser como era.`,
    }[swaps.status];
    const whole = swaps.status === 'done' && swaps.left === 0;
    return [
      ...(text ? [h('p', swaps.status === 'partial' ? 'sv-text--warn' : 'vt-strong', text)] : []),
      ...(swaps.error ? [h('p', 'sv-text--warn', swaps.error)] : []),
      parts,
      h(
        'div',
        'vt-buttons',
        whole ? null : this.button(L`Aplicar trocas no jogo`, 'btn-primary', () => this.setConfirming(pid, true)),
        whole ? null : this.button(L`Aplicar tudo e farmar`, 'btn-secondary', () => this.askEverything(pid)),
        swaps.canUndo ? this.button(L`Desfazer`, 'btn-secondary', () => apply(true)) : null,
      ),
    ];
  }
}
