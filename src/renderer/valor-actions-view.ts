import type { IdleViewerApi } from '../shared/ipc.js';
import type { ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorExtractRow, ValorFuseGoals, ValorFusePlan, ValorOpenKind, ValorPlan, ValorPlanRequest, ValorSuggestions, ValorTransferPlan, ValorTransferSuggestion } from '../shared/valoridle-actions.js';
import type { ValorJobKind, ValorJobState } from '../shared/valoridle-jobs.js';
import type { ValorAnalysisState, ValorRefineReport, ValorRefineReturn } from '../shared/valoridle.js';
import type { ValorPart } from '../shared/valoridle-swaps.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { card, choices, compare, group, howItWorks, notice, progress, RARITIES, rarityChip, risk, tiles } from './panel-parts.js';
import { keepFolds, patch } from './simple-view.js';

const GAME_ID = 'valoridle';

export const VALOR_ACTION_TOOLS = ['refine', 'fuse', 'chests', 'farm'] as const;
export type ValorActionTool = (typeof VALOR_ACTION_TOOLS)[number];

/** Where a piece gets its extra line, and what the refine analysis measures. */
const BEST = 6;
/** Pieces in sight; the others stay folded. */
const BEST_SHOWN = 8;

const short = (value: number): string => compactNumber(value, document.documentElement.lang || 'pt-BR');

export function valorActionName(tool: ValorActionTool): string {
  switch (tool) {
    case 'refine':
      return L`Refinar`;
    case 'fuse':
      return L`Combinar`;
    case 'chests':
      return L`Abrir baús e ovos`;
    default:
      return L`Farm automático`;
  }
}

/** Part of the analysis to put on, in the order of the buttons. */
export const VALOR_PART_CHOICES: readonly ValorPart[] = ['all', 'gear', 'items', 'heroes', 'skills'];
export function valorPartName(part: ValorPart): string {
  switch (part) {
    case 'all':
      return L`Tudo`;
    case 'gear':
      return L`Itens e heróis`;
    case 'items':
      return L`Só itens`;
    case 'heroes':
      return L`Só heróis`;
    case 'skills':
      return L`Só habilidades`;
    default:
      return L`Só refino`;
  }
}

function button(label: string, className: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const el = h('button', `btn ${className} btn-sm`, label) as HTMLButtonElement;
  el.type = 'button';
  el.disabled = disabled;
  el.addEventListener('click', onClick);
  return el;
}

/** What is open in the screen of one account: never shared, so one account does not lock another. */
interface AccountView {
  plan: ValorPlan | null;
  error: string;
  asked: string;
  confirming: string | null;
}

/** Forge, EXP transfer and automatic farm: receives the state and the API, knows nothing about the analysis screen. */
export class ValorActionsView {
  readonly root = h('div', 'vt-result');
  /** The main button of the tool, always in sight under the scroll. */
  readonly foot = h('div', 'pn-foot-part');
  private footParts: HTMLElement[] = [];
  private readonly accounts = new Map<ProfileId, AccountView>();
  private state: ViewerStateSnapshot | null = null;
  private profileId: ProfileId | null = null;
  private tool: ValorActionTool | 'transfer' = 'refine';
  /** null refines what the analysis suggested; a number, every piece of the team up to it. */
  private refineTo: number | null = null;
  /** Refine, find out what pays the most at +6, or destroy the refined pieces nobody uses. */
  private refineMode: 'refine' | 'best' | 'extract' = 'refine';
  /** By account and mode, the pieces the person ticked or unticked; the others follow the suggestion. */
  private readonly ticks = new Map<string, boolean>();
  /** Extract up to this rarity. */
  private extractTo = 3;
  private fuseKind: 'item' | 'hero' | 'pet' | 'both' = 'item';
  private openKind: ValorOpenKind = 'all';
  /** Chests give items and heroes, and either one without room stops them. */
  private chestKind: 'item' | 'hero' | 'both' = 'both';
  private everyone = false;

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
    private readonly suggestions: (state: ViewerStateSnapshot, profileId: ProfileId) => ValorSuggestions | null,
  ) {}

  /** 'transfer' is only the EXP transfers, under the plan that asked for them. */
  update(state: ViewerStateSnapshot, profileId: ProfileId, tool: ValorActionTool | 'transfer'): void {
    const same = tool === this.tool && profileId === this.profileId;
    if (!same) for (const view of this.accounts.values()) view.confirming = null;
    Object.assign(this, { state, profileId, tool });
    if (tool !== 'farm') for (const id of this.targets()) this.ask(id);
    const { jobs, farm } = state.valorActions;
    const game = state.config.games.find((g) => g.id === GAME_ID);
    const key = [tool, profileId, this.refineTo, this.refineMode, this.extractTo, [...this.ticks], this.goals(), this.fuseKind, this.openKind, this.chestKind, this.everyone, state.config.language, jobs, farm, game?.valorFarmByProfile, game?.profileIds, state.config.profiles.map(({ label }) => label),
      // Only what is drawn: `asked` changes with every save, with the same numbers on screen.
      [...this.accounts].map(([id, { plan, error, confirming }]) => [id, plan, error, confirming]),
      this.targets().map((id) => [id, this.suggestions(state, id)?.refine, this.suggestions(state, id)?.transfers, Boolean(state.valorIdle.analyses[id]?.pets), Boolean(state.valorIdle.analyses[id]?.result), ...(this.refineMode === 'best' ? [state.valorIdle.analyses[id]?.status, state.valorIdle.analyses[id]?.kind, state.valorIdle.analyses[id]?.error, state.valorIdle.analyses[id]?.refine] : [])]),
    ];
    const draw = (): void => patch(this.root, key, () => {
      this.footParts = [];
      const body = tool === 'transfer' ? this.transferView() : tool === 'refine' ? this.forgeView() : tool === 'fuse' ? this.fuseView() : tool === 'chests' ? this.chestsView() : this.farmView();
      const drawFoot = (): void => this.foot.replaceChildren(...this.footParts);
      if (same) keepFolds(this.foot, drawFoot);
      else drawFoot();
      return body;
    });
    if (same) keepFolds(this.root, draw);
    else draw();
  }

  private refresh(): void {
    if (this.state && this.profileId) this.update(this.state, this.profileId, this.tool);
  }

  private set(changes: Partial<Pick<ValorActionsView, never>> & Record<string, unknown>): void {
    Object.assign(this, changes);
    for (const view of this.accounts.values()) view.confirming = null;
    this.refresh();
  }

  private view(id: ProfileId): AccountView {
    const view = this.accounts.get(id) ?? { plan: null, error: '', asked: '', confirming: null };
    this.accounts.set(id, view);
    return view;
  }

  private ids(): ProfileId[] {
    return this.state?.config.games.find((g) => g.id === GAME_ID)?.profileIds ?? [];
  }

  private targets(): ProfileId[] {
    if (!this.everyone) return this.profileId ? [this.profileId] : [];
    return this.ids().filter((id) => this.state?.valorIdle.profiles[id]);
  }

  private name(id: ProfileId): string {
    return this.state?.config.profiles.find((p) => p.id === id)?.label ?? id;
  }

  private job(id: ProfileId, kind?: ValorJobKind): ValorJobState | null {
    const job = this.state?.valorActions.jobs[id];
    return job && (!kind || job.kind === kind) ? job : null;
  }

  private busy(id: ProfileId): boolean {
    const status = this.job(id)?.status;
    return status === 'waiting' || status === 'running';
  }

  private request(id: ProfileId): ValorPlanRequest {
    const found = this.state ? this.suggestions(this.state, id) : null;
    const pieces = this.accounts.get(id)?.plan?.pieces ?? [];
    const to = this.refineTo;
    return {
      refine: this.refineMode === 'best' ? this.bestOf(id).filter((piece) => this.ticked(id, piece.itemId, this.suggested(id).has(piece.itemId))).map(({ itemId }) => ({ itemId, to: BEST })) : to === null ? (found?.refine ?? []).map((row) => ({ itemId: row.itemId, to: row.to })) : pieces.filter((piece) => piece.level < to).map((piece) => ({ itemId: piece.itemId, to })),
      transfers: (found?.transfers ?? []).map(({ fromHeroId, toHeroId, percent, mark }) => ({ fromHeroId, toHeroId, percent, ...(mark ? { mark } : {}) })),
      fuseTo: this.goals(),
    };
  }

  /** Up to which rarity to combine: the same choice in both tools and in every account, kept for the next time. */
  private goals(): ValorFuseGoals {
    return this.state?.config.valorFuseTo ?? { gear: 3, pets: 3 };
  }

  private setGoals(changes: Partial<ValorFuseGoals>): void {
    const valorFuseTo = { ...this.goals(), ...changes };
    if (this.state) this.state = { ...this.state, config: { ...this.state.config, valorFuseTo } };
    this.set({});
    this.run(this.api.setValorFuseTo(valorFuseTo));
  }

  /** The numbers on screen come from the save of now: asked again when the choice or the account changes. */
  private ask(id: ProfileId, force = false): void {
    const view = this.view(id);
    if (this.busy(id)) return;
    const request = this.request(id);
    const summary = this.state?.valorIdle.profiles[id];
    const key = JSON.stringify([request, this.job(id)?.status, this.job(id)?.kind, summary]);
    if (!force && view.asked === key) return;
    view.asked = key;
    this.api.valorPlan(id, request).then(
      (plan) => {
        if (view.asked !== key) return;
        Object.assign(view, { plan, error: '' });
        this.refresh();
      },
      (error: unknown) => {
        Object.assign(view, { plan: null, error: error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error) });
        this.refresh();
      },
    );
  }

  private everyoneButtons(): HTMLElement | null {
    if (this.ids().length < 2) return null;
    return choices(
      [
        { value: false, label: L`Só ${this.name(this.profileId ?? '')}` },
        { value: true, label: L`Todas as contas` },
      ],
      this.everyone,
      (everyone) => this.set({ everyone }),
      L`Contas`,
    );
  }

  private risk(): HTMLElement {
    return risk(L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada.`, L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada. O hub aperta os botões do próprio jogo. Nunca gasta diamante, compra ou vende.`);
  }

  private asking(key: string): boolean {
    return this.view(this.profileId ?? '').confirming === key;
  }

  /** Asks before acting: the button, then the warning with the answer in the same place. */
  private confirm(key: string, text: HTMLElement[], label: string, accept: () => void, main = false): HTMLElement[] {
    const view = this.view(this.profileId ?? '');
    const set = (confirming: string | null): void => {
      view.confirming = confirming;
      this.refresh();
    };
    if (view.confirming !== key) return [h('div', 'vt-buttons', button(label, main ? 'btn-primary' : 'btn-secondary', () => set(key)))];
    const yes = button(L`Aceito o risco, pode fazer`, 'btn-primary', () => {
      set(null);
      accept();
    });
    return [...text, this.risk(), h('div', 'vt-buttons', yes, button(L`Cancelar`, 'btn-secondary', () => set(null)))];
  }

  private jobLines(kind: ValorJobKind): HTMLElement[] {
    return this.ids().flatMap((id) => {
      const job = this.job(id, kind);
      if (!job) return [];
      const running = job.status === 'running' || job.status === 'waiting';
      const state = job.status === 'waiting' ? L`Na fila` : job.status === 'running' ? L`${job.done} de ${job.total}` : job.status === 'done' ? L`Pronto` : L`Parou`;
      return [
        card(
          this.name(id),
          state,
          running ? progress(job.done, job.total) : null,
          job.status === 'waiting' ? h('p', 'sv-dim', L`Esperando a luta ou a outra ação desta conta terminar.`) : null,
          job.status === 'running' ? notice('warn', L`Não mexa nesta conta agora.`) : null,
          job.status === 'stopped' && job.error ? notice('warn', job.error) : null,
          ...job.lines.slice(-4).map((line) => h('p', 'sv-dim', line)),
          running ? h('div', 'vt-buttons', button(L`Parar`, 'btn-secondary', () => this.run(this.api.valorStopJob(id)))) : null,
        ),
      ];
    });
  }

  private ready(): Array<{ id: ProfileId; plan: ValorPlan }> {
    return this.targets().flatMap((id) => {
      const plan = this.accounts.get(id)?.plan;
      return plan && !this.busy(id) ? [{ id, plan }] : [];
    });
  }

  private errors(): HTMLElement[] {
    return this.targets().flatMap((id) => {
      const error = this.accounts.get(id)?.error;
      return error ? [notice('warn', `${this.name(id)}: ${error}`)] : [];
    });
  }

  private forgeView(): Array<HTMLElement | null> {
    const mode = choices(
      [
        { value: 'refine' as const, label: L`Refinar` },
        { value: 'best' as const, label: L`Melhores no +6` },
        { value: 'extract' as const, label: L`Extrair parados` },
      ],
      this.refineMode,
      (refineMode) => this.set({ refineMode }),
      L`O que fazer`,
    );
    return [mode, ...(this.refineMode === 'best' ? this.bestView() : this.refineMode === 'extract' ? this.extractView() : [...this.refineView(), ...this.transferView()])];
  }

  private ticked(id: ProfileId, itemId: number, suggested: boolean): boolean {
    return this.ticks.get(`${this.refineMode}:${id}:${itemId}`) ?? suggested;
  }

  /** A line with a box to leave the piece in or out. */
  private tickLine(id: ProfileId, itemId: number, suggested: boolean, text: HTMLElement, side: HTMLElement): HTMLElement {
    const box = h('input', '') as HTMLInputElement;
    box.type = 'checkbox';
    box.checked = this.ticked(id, itemId, suggested);
    box.addEventListener('change', () => {
      this.ticks.set(`${this.refineMode}:${id}:${itemId}`, box.checked);
      this.set({});
    });
    return h('label', 'pn-line pn-tick', h('span', '', box, ' ', text), side);
  }

  private analysis(id: ProfileId): ValorAnalysisState | undefined {
    return this.state?.valorIdle.analyses[id];
  }

  /** Of the last refine analysis, what is still in the team, below +6 and at the level it had. */
  private bestOf(id: ProfileId): ValorRefineReturn[] {
    const now = new Map((this.accounts.get(id)?.plan?.pieces ?? []).map((piece) => [piece.itemId, piece.level]));
    return (this.analysis(id)?.refine?.pieces ?? []).filter((piece) => now.get(piece.itemId) === piece.from && piece.from < BEST);
  }

  /** The ones that fought together: they fit in the fragments the account had. */
  private suggested(id: ProfileId): ReadonlySet<number> {
    return new Set(this.analysis(id)?.refine?.together?.itemIds ?? []);
  }

  private bestView(): Array<HTMLElement | null> {
    const ids = this.targets();
    const waiting = (id: ProfileId): boolean => ['queued', 'running'].includes(this.analysis(id)?.status ?? 'idle');
    const free = ids.filter((id) => !waiting(id));
    const start = (label: string, main: boolean): HTMLElement => button(label, main ? 'btn-primary' : 'btn-secondary', () => this.run(this.api.valorAnalyze(free, 'refine')));
    const found = this.ready().filter(({ id }) => this.bestOf(id).length > 0 && !waiting(id));
    const chosen = found.filter(({ plan }) => plan.refine.length > 0);
    if (chosen.length > 0) this.footParts.push(...this.refineButtons(chosen));
    if (free.length > 0 && !this.asking('refine')) this.footParts.push(h('div', 'vt-buttons', start(found.length > 0 ? L`Analisar de novo` : free.length > 1 ? L`Analisar o refino de ${free.length} contas` : L`Analisar o refino`, chosen.length === 0)));
    // What is about to be spent, alone on the screen: the list with the results would push it out of sight.
    if (this.asking('refine')) return chosen.map(({ id, plan }) => this.costCard(id, plan));
    const percent = (value: number): string => `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1).replace('.', ',')}%`;
    return [
      this.everyoneButtons(),
      ...this.jobLines('refine'),
      ...this.errors(),
      ...ids.filter(waiting).map((id) =>
        card(this.name(id), this.analysis(id)?.status === 'queued' ? L`Na fila` : L`Analisando…`, h('p', 'sv-dim', L`Milhares de lutas com as peças do time no +6. Costuma levar de 4 a 10 minutos por conta.`), h('div', 'vt-buttons', button(L`Parar`, 'btn-secondary', () => this.run(this.api.valorStop())))),
      ),
      ...free.flatMap((id) => {
        const { error, kind } = this.analysis(id) ?? {};
        return error && kind === 'refine' ? [notice('warn', `${this.name(id)}: ${error}`)] : [];
      }),
      ...found.flatMap(({ id, plan }) => {
        const report = this.analysis(id)!.refine as ValorRefineReport;
        const costs = new Map(plan.refine.map((row) => [row.itemId, row.cost]));
        const { together } = report;
        const line = (piece: ValorRefineReturn): HTMLElement =>
          this.tickLine(
            id,
            piece.itemId,
            this.suggested(id).has(piece.itemId),
            h('span', '', `${piece.hero} · ${piece.name} `, rarityChip(piece.rarity, RARITIES[piece.rarity] ?? ''), h('small', 'pn-tick-note', `+${piece.from} → +${BEST}${costs.has(piece.itemId) ? ` · ${L`${short(costs.get(piece.itemId)!.likelyFragments)} fragmentos na média`}` : ''}`)),
            piece.gain > 2 * piece.margin ? h('b', 'sv-text--good', percent(piece.gain)) : h('span', 'sv-dim', L`sem ganho claro`),
          );
        const pieces = this.bestOf(id);
        const clear = pieces.filter((piece) => piece.gain > 2 * piece.margin).slice(0, BEST_SHOWN);
        const rest = pieces.filter((piece) => !clear.includes(piece));
        return [
          card(
            this.name(id),
            null,
            h('p', 'sv-dim', L`${report.farm} e chefe ${report.boss}`),
            clear.length > 0 ? h('div', 'pn-lines', ...clear.map(line)) : h('p', 'sv-dim', L`Nenhuma peça mostrou ganho claro no +6: guarde os fragmentos.`),
            group(L`Rendem menos ou ficam no empate`, rest.map(line)),
            together && together.gain > 2 * together.margin ? h('p', 'sv-dim', together.itemIds.length > 1 ? L`Com as ${together.itemIds.length} sugeridas juntas:` : L`Com a sugerida:`) : null,
            together && together.gain > 2 * together.margin
              ? tiles(compare(L`XP/min`, short(together.xp[0]), short(together.xp[1]), together.xp[1] - together.xp[0]), compare(L`Vida tirada do chefe`, `${Math.round(together.damage[0] * 100)}%`, `${Math.round(together.damage[1] * 100)}%`, together.damage[1] - together.damage[0]))
              : null,
          ),
          plan.refine.length > 0 ? this.costCard(id, plan, L`Custo das marcadas`) : null,
        ];
      }),
      found.length === 0 && !ids.some(waiting) ? h('p', 'pn-empty', L`Mostra quais peças do time mais rendem no +6, pelo que custam em fragmentos.`) : null,
      howItWorks(
        L`Cada luta põe metade das peças do time no +6, sorteadas, com todos os heróis no mesmo nível. No fim, a conta separa quanto cada peça rendeu, somando XP por minuto e chefes.`,
        L`No +6 a peça ganha uma linha extra sorteada (atributo ou efeito). O ganho mostrado é a média de todas as linhas possíveis: a sua pode sair melhor ou pior.`,
        L`A ordem é pelo ganho por fragmento. Rode antes "Analisar conta" e aplique, para não gastar em peça que vai sair do time.`,
        L`Acima de +3 cada tentativa pode falhar e tirar 1 nível. O hub continua até o +6 e para no limite de gasto que você confirmar.`,
      ),
    ];
  }

  private extractView(): Array<HTMLElement | null> {
    const inside = (row: ValorExtractRow): boolean => row.rarity <= this.extractTo;
    const all = this.ready().filter(({ plan }) => plan.extract.length > 0);
    const rows = all.map(({ id, plan }) => ({ id, plan, list: plan.extract.filter(inside), going: plan.extract.filter((row) => inside(row) && this.ticked(id, row.itemId, true)) }));
    const chosen = rows.filter(({ going }) => going.length > 0);
    const sum = (list: ValorExtractRow[], key: 'fragments' | 'gold'): number => list.reduce((total, row) => total + row[key], 0);
    const count = chosen.reduce((total, { going }) => total + going.length, 0);
    const title = (row: ValorExtractRow): HTMLElement => h('span', '', `${row.name} +${row.level} `, rarityChip(row.rarity, RARITIES[row.rarity] ?? ''));
    if (chosen.length > 0) {
      this.footParts.push(
        ...this.confirm('extract', [], chosen.length > 1 ? L`Extrair ${count} itens em ${chosen.length} contas` : count === 1 ? L`Extrair 1 item` : L`Extrair ${count} itens`, () => {
          for (const { id, going } of chosen) this.run(this.api.valorExtract(id, going.map(({ itemId, level }) => ({ itemId, level }))));
        }, true),
      );
    }
    if (chosen.length > 0 && this.asking('extract')) {
      return [
        notice('bad', count === 1 ? L`O item abaixo será DESTRUÍDO e não volta. Não dá para desfazer.` : L`Os ${count} itens abaixo serão DESTRUÍDOS e não voltam. Não dá para desfazer.`),
        ...chosen.map(({ id, going }) => card(this.name(id), L`+${short(sum(going, 'fragments'))} fragmentos`, h('div', 'pn-lines', ...going.map((row) => h('div', 'pn-line', title(row), h('b', '', `+${row.fragments}`)))))),
      ];
    }
    const blind = chosen.filter(({ id }) => !this.analysis(id)?.result).map(({ id }) => this.name(id));
    return [
      this.everyoneButtons(),
      choices([1, 2, 3, 4, 5, 6].map((rarity) => ({ value: rarity, label: RARITIES[rarity] })), this.extractTo, (extractTo) => this.set({ extractTo }), L`Extrair até a raridade`),
      ...this.jobLines('extract'),
      ...this.errors(),
      blind.length > 0 ? notice('warn', L`Sem análise da conta: ${blind.join(', ')}. Rode "Analisar conta" antes, para o hub guardar as peças boas.`) : null,
      ...rows.map(({ id, plan, list, going }) =>
        card(
          this.name(id),
          L`${going.length} de ${plan.extract.length}`,
          list.length > 0 ? h('div', 'pn-lines', ...list.map((row) => this.tickLine(id, row.itemId, true, title(row), h('b', '', `+${row.fragments}`)))) : h('p', 'sv-dim', L`Nenhum item refinado parado até essa raridade.`),
          list.length > 0 ? tiles(compare(L`Fragmentos`, short(plan.fragments), short(plan.fragments + sum(going, 'fragments')), sum(going, 'fragments')), compare(L`Ouro`, short(plan.gold), short(plan.gold + sum(going, 'gold')), sum(going, 'gold'))) : null,
        ),
      ),
      all.length === 0 && this.ready().length > 0 ? h('p', 'pn-empty', L`Nenhum item refinado parado.`) : null,
      howItWorks(
        L`Usa o "Extrair" da Forja: destrói o item e devolve metade dos fragmentos e do ouro gastos nele. Um +3 devolve 30 fragmentos.`,
        L`Só mostra item refinado que ninguém usa. Ficam de fora os equipados, com cadeado, fixados, de outras equipes, com Selo de Valor, de conjuntos especiais e os que a última análise pediu.`,
      ),
    ];
  }

  private refineView(): Array<HTMLElement | null> {
    const suggested = this.targets().some((id) => (this.state && this.suggestions(this.state, id)?.refine?.length) ?? 0);
    const rows = this.ready().filter(({ plan }) => plan.refine.length > 0);
    const list = rows.map(({ id, plan }) => this.costCard(id, plan));
    if (rows.length > 0) this.footParts.push(...this.refineButtons(rows));
    return [
      this.everyoneButtons(),
      choices([{ value: null as number | null, label: L`Da análise` }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((value) => ({ value: value as number | null, label: `+${value}` }))], this.refineTo, (refineTo) => this.set({ refineTo }), L`Refinar até`),
      h('p', 'bm-note', this.refineTo === null ? L`Refina as peças que a análise usou, só até o nível que ela pediu.` : L`Leva cada peça do time até +${this.refineTo}. Quem já passou disso fica como está.`),
      ...this.jobLines('refine'),
      ...this.errors(),
      ...list,
      rows.length === 0 && this.refineTo === null && !suggested ? h('p', 'pn-empty', L`Nenhuma sugestão de refino: rode "Analisar conta" ou escolha um nível acima.`) : null,
    ];
  }

  /** What the refines of one account cost, what it has and what can go wrong. */
  private costCard(id: ProfileId, plan: ValorPlan, title = this.name(id)): HTMLElement {
    const { refineTotal: total } = plan;
    const sure = total.noFail >= 1;
    const poor = plan.fragments < total.fragments || plan.gold < total.gold;
    const money = (label: string, fragments: number, gold: number): HTMLElement => h('div', 'pn-cost', h('span', '', label), h('b', '', short(fragments)), h('b', '', short(gold)));
    return card(
      title,
      plan.refine.length === 1 ? L`1 peça` : L`${plan.refine.length} peças`,
      h('div', 'pn-lines', ...plan.refine.map((row) => h('div', 'pn-line', h('span', '', [row.hero, row.name].filter(Boolean).join(' · ')), h('b', '', `+${row.level} → +${row.to}`)))),
      h('div', 'pn-costs', h('div', 'pn-cost pn-stage--head', h('span', ''), h('span', '', L`Fragmentos`), h('span', '', L`Ouro`)), money(sure ? L`Custo exato` : L`Custo sem nenhuma falha`, total.fragments, total.gold), sure ? null : money(L`Custo na média`, total.likelyFragments, total.likelyGold), money(L`A conta tem`, plan.fragments, plan.gold)),
      sure ? null : notice('warn', L`Acima de +3 pode falhar, e cada falha tira 1 nível. Chance de não falhar nenhuma vez: ${Math.round(total.noFail * 100)}%. O hub para se passar de ${short(total.maxFragments)} fragmentos ou ${short(total.maxGold)} de ouro.`),
      poor ? notice('warn', L`Falta saldo: refina até onde der e para.`) : !sure && (plan.fragments < total.likelyFragments || plan.gold < total.likelyGold) ? notice('warn', L`O saldo está abaixo do custo na média: pode acabar no meio e deixar a peça abaixo do nível pedido.`) : null,
    );
  }

  private refineButtons(rows: ReadonlyArray<{ id: ProfileId; plan: ValorPlan }>): HTMLElement[] {
    const go = (): void => {
      for (const { id, plan } of rows) {
        const { maxFragments: fragments, maxGold: gold } = plan.refineTotal;
        this.run(this.api.valorRefine(id, plan.refine.map(({ itemId, to }) => ({ itemId, to })), { fragments, gold }));
      }
    };
    return this.confirm('refine', [], rows.length > 1 ? L`Refinar em ${rows.length} contas` : L`Refinar peças (${rows[0].plan.refine.length})`, go, true);
  }

  private transferView(): Array<HTMLElement | null> {
    const id = this.profileId ?? '';
    const plan = this.accounts.get(id)?.plan;
    const asked = (this.state && this.suggestions(this.state, id)?.transfers) ?? [];
    const askedOf = (row: ValorTransferPlan): ValorTransferSuggestion | undefined => asked.find((one) => (row.mark ? one.mark === row.mark : one.percent && one.fromHeroId === row.fromHeroId));
    /** Where one that comes from another account is while it did not arrive; empty when it already came and gave its EXP. */
    const waits = (row: ValorTransferPlan): string => {
      const one = askedOf(row);
      const { orgGone = [], orgAway = {} } = this.analysis(id) ?? {};
      if (!one?.key || !one.from) return '';
      if (!orgGone.includes(one.key)) return one.from;
      return orgAway[one.key] && orgAway[one.key] !== id ? orgAway[one.key] : '';
    };
    const blocked = (row: ValorTransferPlan): string =>
      ({
        gone: L`Um dos dois heróis não está mais na conta.`,
        same: L`Um dos dois heróis não está mais na conta.`,
        locked: L`${row.fromLabel} está com cadeado no jogo.`,
        'in-use': L`${row.fromLabel} está em uma equipe. Tire antes de transferir.`,
        equipped: L`${row.fromLabel} está com itens equipados. Tire os itens antes de transferir.`,
        wanted: L`${row.fromLabel} está no time que a análise recomendou.`,
        fixed: L`${row.fromLabel} está marcado como fixo. Desmarque em Heróis fixos para usar.`,
        'no-item': askedOf(row)?.day ? L`Falta a Transferência de EXP de ${row.percent}%: a Loja volta a vender amanhã. O hub não compra.` : row.percent > 0 ? L`Falta a Transferência de EXP de ${row.percent}%: compre na Loja do jogo. O hub não compra.` : L`A conta não tem Transferência de EXP. O hub não compra.`,
        divine: L`O jogo não deixa consumir este herói.`,
      })[row.blocked ?? 'gone'];
    /** The plan of "Passar XP" says how much each one gives: there, a donor that is gone has already given it. */
    const done = (row: ValorTransferPlan): string => (row.blocked === 'gone' && row.toLabel && !row.fromLabel ? (askedOf(row)?.fromLabel ?? '') : '');
    const rows = (plan?.transfers ?? []).map((row) => done(row) && waits(row) ? notice('plain', L`${done(row)} ainda está em ${this.name(waits(row))}: faça a troca antes.`) : done(row) ? notice('good', L`Feito: ${done(row)} não está mais na conta.`) :
      row.blocked === 'gone' ? notice('warn', blocked(row)) : card(
        row.toLabel,
        L`nível ${row.levelNow} → ${row.levelAfter}`,
        h('p', '', L`Recebe a EXP de ${row.fromLabel} (Transferência de ${row.percent}%).`),
        ...(row.blocked
          ? [notice('warn', blocked(row))]
          : this.busy(id)
            ? []
            : this.confirm(
                `transfer:${row.fromHeroId}:${row.toHeroId}`,
                [notice('bad', L`${row.fromLabel} será CONSUMIDO e some da conta para sempre, junto com 1 Transferência de EXP de ${row.percent}%. Não dá para desfazer.`)],
                L`Transferir e consumir ${row.fromLabel}`,
                () => this.run(this.api.valorTransfer(id, { fromHeroId: row.fromHeroId, toHeroId: row.toHeroId, fromLabel: row.fromLabel, percent: row.percent, ...(row.mark ? { mark: row.mark } : {}) })),
              )),
      ),
    );
    return [h('h3', 'pn-title', L`Transferência de EXP`), ...this.jobLines('transfer'), ...(rows.length > 0 ? rows : [h('p', 'pn-empty', L`Nenhuma sugestão da análise para ${this.name(id)}.`)])];
  }

  /** By kind and rarity, what is about to be consumed. */
  private usedCards(id: ProfileId, parts: ReadonlyArray<{ label: string; fuse: ValorFusePlan }>, title: (label: string) => string): HTMLElement[] {
    return parts.filter(({ fuse }) => fuse.fusions > 0).map(({ label, fuse }) =>
      card(
        title(label),
        String(fuse.items.length),
        ...fuse.rows.flatMap(({ rarity, name }) => {
          const count = new Map<string, number>();
          for (const item of fuse.items) if (item.rarity === rarity) count.set(item.name, (count.get(item.name) ?? 0) + 1);
          return count.size > 0 ? [h('div', 'pn-used', rarityChip(rarity, name), h('span', '', [...count].map(([item, times]) => (times > 1 ? `${item} ×${times}` : item)).join(', ')))] : [];
        }),
      ),
    );
  }

  private rarityName(rarity: number, names: ValorFusePlan['results']): string {
    return names.find((row) => row.rarity === rarity)?.name ?? [L`Incomum`, L`Raro`, L`Épico`, L`Lendário`, L`Mítico`, L`Supremo`][rarity - 1];
  }

  /** One line for what the chosen kinds share, and another for the pets, that go up at another pace. */
  private rarityChoices(gear: 'item' | 'hero' | 'both' | null, pets: boolean, names: ValorFusePlan['results']): HTMLElement[] {
    const line = (key: keyof ValorFuseGoals, label: string): HTMLElement =>
      choices([1, 2, 3, 4, 5, 6].map((rarity) => ({ value: rarity, label: this.rarityName(rarity, names) })), this.goals()[key], (to) => this.setGoals({ [key]: to }), label);
    const label = gear === 'item' ? L`Itens: combinar até virar` : gear === 'hero' ? L`Heróis: combinar até virar` : L`Itens e heróis: combinar até virar`;
    return [...(gear ? [line('gear', label)] : []), ...(pets ? [line('pets', L`Pets: combinar até virar`)] : [])];
  }

  /** Pets of accounts whose analysis did not say which ones are good. */
  private blindPets(ready: ReadonlyArray<{ id: ProfileId; parts: ReadonlyArray<{ kind: string; fuse: ValorFusePlan }> }>): HTMLElement | null {
    const blind = ready.filter(({ id, parts }) => parts.some(({ kind, fuse }) => kind === 'pet' && fuse.fusions > 0) && !this.state?.valorIdle.analyses[id]?.pets).map(({ id }) => this.name(id));
    return blind.length > 0 ? notice('warn', L`Pets sem análise: ${blind.join(', ')}. Em "Analisar conta", marque "Pets" antes, para o hub guardar os bons.`) : null;
  }

  private chestsView(): Array<HTMLElement | null> {
    const colours: Record<ValorPlan['chests']['rows'][number]['kind'], string> = { branco: L`Branco`, azul: L`Azul`, dourado: L`Dourado`, vermelho: L`Vermelho`, dungeon: L`Masmorra` };
    const goals = this.goals();
    const [chestsToo, eggsToo] = [this.openKind !== 'eggs', this.openKind !== 'chests'];
    const ready = this.ready().map(({ id, plan }) => {
      // Without VIP the game does not open the chests all at once; the eggs, it does.
      const chests = chestsToo && plan.chests.vip ? plan.chests.total : 0;
      const eggs = eggsToo ? plan.eggs : 0;
      const open: ValorOpenKind = !eggsToo ? 'chests' : chests === 0 ? 'eggs' : 'all';
      const parts = [
        ...(['item', 'hero'] as const).filter((kind) => open !== 'eggs' && (this.chestKind === 'both' || this.chestKind === kind)).map((kind) => (kind === 'item' ? { kind, label: L`Itens`, fuse: plan.fuse } : { kind, label: L`Heróis`, fuse: plan.fuseHeroes })),
        ...(eggsToo ? [{ kind: 'pet' as const, label: L`Pets`, fuse: plan.fusePets }] : []),
      ];
      return { id, plan, open, chests, eggs, parts };
    });
    const rows = ready.filter(({ chests, eggs }) => chests + eggs > 0);
    const count = (chests: number, eggs: number): string =>
      [chests === 1 ? L`1 baú` : chests > 1 ? L`${chests} baús` : '', eggs === 1 ? L`1 ovo` : eggs > 1 ? L`${eggs} ovos` : ''].filter(Boolean).join(' + ');
    const sum = (key: 'chests' | 'eggs'): number => rows.reduce((total, row) => total + row[key], 0);
    const asking = rows.length > 0 && this.asking('chests');
    if (rows.length > 0) {
      const all = count(sum('chests'), sum('eggs'));
      this.footParts.push(
        ...this.confirm('chests', [], rows.length > 1 ? L`Abrir ${all} em ${rows.length} contas` : L`Abrir ${all}`, () => {
          for (const { id, open, parts } of rows) {
            const free = (kind: 'item' | 'hero' | 'pet') => parts.filter((part) => part.kind === kind).flatMap(({ fuse }) => fuse.items.map((item) => item.id));
            this.run(this.api.valorOpen(id, { open, goals, combine: this.chestKind, items: free('item') as number[], heroes: free('hero') as number[], pets: free('pet') as string[] }));
          }
        }, true),
      );
    }
    if (asking) {
      const names = rows[0].plan.fuse.results;
      const [opensChests, opensPets] = [sum('chests') > 0, rows.some(({ open }) => open !== 'chests')];
      return [
        opensChests ? notice('bad', L`Tudo que sair dos baús abaixo de ${this.rarityName(goals.gear, names)} é combinado e some, junto com o que já está livre na conta. Não dá para desfazer.`) : null,
        opensPets ? notice('bad', L`Todo pet livre abaixo de ${this.rarityName(goals.pets, names)}, dos ovos ou que já estava na conta, é combinado e some. Não dá para desfazer.`) : null,
        (opensChests && goals.gear > 3) || (opensPets && goals.pets > 3) ? notice('warn', L`Você escolheu acima de Épico: Épicos ou melhores que saírem agora também combinam, sem você ver antes.`) : null,
        ...rows.flatMap(({ id, parts }) => this.usedCards(id, parts, (label) => L`${this.name(id)}: já livres na conta (${label})`)),
      ];
    }
    return [
      this.everyoneButtons(),
      choices(
        [
          { value: 'all' as const, label: L`Tudo` },
          { value: 'chests' as const, label: L`Só baús` },
          { value: 'eggs' as const, label: L`Só ovos` },
        ],
        this.openKind,
        (openKind) => this.set({ openKind }),
        L`O que abrir`,
      ),
      chestsToo
        ? choices(
            [
              { value: 'both' as const, label: L`Itens e heróis` },
              { value: 'item' as const, label: L`Itens` },
              { value: 'hero' as const, label: L`Heróis` },
            ],
            this.chestKind,
            (chestKind) => this.set({ chestKind }),
            L`Dos baús, combinar`,
          )
        : null,
      ...this.rarityChoices(chestsToo ? this.chestKind : null, eggsToo, ready[0]?.plan.fuse.results ?? []),
      ...this.jobLines('chests'),
      ...this.errors(),
      this.blindPets(ready),
      ...ready.map(({ id, plan, chests, eggs, parts }) => {
        const line = (name: string, value: string): HTMLElement => h('div', 'pn-line', h('span', '', name), h('b', '', value));
        return card(
          this.name(id),
          count(chests, eggs) || null,
          chestsToo && plan.chests.total === 0 ? h('p', 'sv-dim', L`Nenhum baú para abrir.`) : null,
          eggsToo && plan.eggs === 0 ? h('p', 'sv-dim', L`Nenhum ovo para abrir.`) : null,
          h('div', 'pn-lines', ...(chestsToo ? plan.chests.rows.map((row) => line(colours[row.kind], String(row.count))) : []), ...(eggs > 0 ? [line(L`Ovos`, String(eggs))] : [])),
          chestsToo && plan.chests.total > 0 && !plan.chests.vip ? notice('warn', L`Sem VIP, o jogo não abre todos de uma vez: abra pela aba Baús.`) : null,
          ...(chests + eggs > 0 ? parts.filter(({ fuse }) => fuse.fusions > 0).map(({ label, fuse }) => h('div', 'pn-line', h('span', 'sv-dim', label), h('span', 'sv-dim', L`${fuse.items.length} já livres combinam junto`))) : []),
        );
      }),
      howItWorks(
        chestsToo ? L`Abre os baús com o "Abrir todos os baús" do próprio jogo. Quando a mochila enche, combina de 4 em 4 o que está abaixo da raridade escolhida, libera espaço e continua até acabar.` : null,
        eggsToo ? L`Abre os ovos comuns de 10 em 10 na aba Pets e depois combina os pets de 4 em 4. Com VIP, o jogo choca e abre os ovos raros sozinho; sem VIP, o hub abre os que estão prontos e põe os guardados na incubadora. Nunca usa acelerador nem diamante.` : null,
        L`O que sair da raridade escolhida para cima fica guardado. O que está em uso, com cadeado, refinado ou que a análise pediu não entra.`,
        eggsToo ? L`Pets que ficam de fora: Brilhantes, com algum herói, com skin, presos em uma venda ou que a análise escolheu.` : null,
        chestsToo ? L`O jogo libera uma quantidade de baús por hora. Se ele parar antes, o que faltou continua guardado.` : null,
      ),
    ];
  }

  private fuseView(): Array<HTMLElement | null> {
    const kinds = ([['item', L`Itens`], ['hero', L`Heróis`], ['pet', L`Pets`]] as const).filter(([kind]) => this.fuseKind === 'both' || this.fuseKind === kind);
    const ready = this.ready().map(({ id, plan }) => ({ id, plan, parts: kinds.map(([kind, label]) => ({ kind, label, fuse: kind === 'hero' ? plan.fuseHeroes : kind === 'pet' ? plan.fusePets : plan.fuse })) }));
    const rows = ready.filter(({ parts }) => parts.some(({ fuse }) => fuse.fusions > 0));
    const names = ready[0]?.plan.fuse.results ?? [];
    const fresh = ready.reduce((sum, { parts }) => sum + parts.reduce((n, { fuse }) => n + (fuse.fusions > 0 ? fuse.fresh : 0), 0), 0);
    const list = ready.map(({ id, parts }) =>
      card(
        this.name(id),
        null,
        ...parts.flatMap(({ label, fuse }) =>
          fuse.fusions === 0
            ? [h('div', 'pn-line', h('span', '', label), h('span', 'sv-dim', L`nada para combinar`))]
            : [
                h('div', 'pn-line', h('b', '', label), h('span', '', L`usa até ${fuse.items.length} · cerca de ${fuse.fusions} combinações`)),
                h('div', 'pn-chips', h('span', 'sv-dim', L`Deve sobrar, na média`), ...fuse.results.filter((row) => row.count > 0).map((row) => rarityChip(row.rarity, row.name, row.count))),
                fuse.kept > 0 ? h('p', 'sv-dim', L`${fuse.kept} ficam de fora porque a análise quer usar.`) : null,
              ],
        ),
      ),
    );
    // From Épico up, exactly what goes in: one that drops after this list stays in the bag.
    const asking = rows.length > 0 && this.asking('fuse');
    const consumed = (): HTMLElement[] => [
      notice('bad', L`O que está na lista some e não dá para desfazer. O que sair das combinações também entra nas próximas, até a raridade escolhida, e o que cair abaixo de Épico enquanto combina também.`),
      ...rows.flatMap(({ id, parts }) =>
        this.usedCards(id, parts, (label) => L`${this.name(id)}: serão consumidos (${label})`),
      ),
    ];
    if (rows.length > 0) {
      this.footParts.push(
        ...this.confirm('fuse', [], rows.length > 1 ? L`Combinar em ${rows.length} contas` : L`Combinar`, () => {
          for (const { id, parts } of rows) {
            const chosen = (kind: 'item' | 'hero' | 'pet') => parts.filter((part) => part.kind === kind).flatMap(({ fuse }) => fuse.items.map((item) => item.id));
            this.run(this.api.valorFuse(id, this.goals(), chosen('item') as number[], chosen('hero') as number[], chosen('pet') as string[]));
          }
        }, true),
      );
    }
    if (asking) return consumed();
    return [
      this.everyoneButtons(),
      choices(
        [
          { value: 'item' as const, label: L`Itens` },
          { value: 'hero' as const, label: L`Heróis` },
          { value: 'pet' as const, label: L`Pets` },
          { value: 'both' as const, label: L`Tudo` },
        ],
        this.fuseKind,
        (fuseKind) => this.set({ fuseKind }),
        L`O que combinar`,
      ),
      ...this.rarityChoices(this.fuseKind === 'pet' ? null : this.fuseKind, this.fuseKind === 'pet' || this.fuseKind === 'both', names),
      ...this.jobLines('fuse'),
      ...this.errors(),
      fresh > 0 ? notice('warn', L`Novos ainda sem análise: ${fresh}. Analise a conta antes, para não gastar algo bom.`) : null,
      this.blindPets(ready),
      ...list,
      howItWorks(
        L`Junta de 4 em 4 tudo que está abaixo da raridade escolhida. Com VIP, usa o "Combinar todos" do jogo quando ele não gasta nada protegido.`,
        this.fuseKind !== 'item' && this.fuseKind !== 'both' ? null : L`Itens que ficam de fora: equipados, com cadeado, fixados, refinados, de outra equipe ou que a análise pediu.`,
        this.fuseKind !== 'hero' && this.fuseKind !== 'both' ? null : L`Heróis que ficam de fora: Brilhantes, acima do nível 1, com item, com cadeado, em qualquer equipe ou expedição, ou que a análise pediu.`,
        this.fuseKind !== 'pet' && this.fuseKind !== 'both' ? null : L`Pets que ficam de fora: Brilhantes, com algum herói, com skin, presos em uma venda ou que a análise escolheu.`,
      ),
    ];
  }

  private farmView(): Array<HTMLElement | null> {
    const state = this.state!;
    const enabled = state.config.games.find((g) => g.id === GAME_ID)?.valorFarmByProfile ?? {};
    const time = new Intl.DateTimeFormat(document.documentElement.lang || 'pt-BR', { hour: '2-digit', minute: '2-digit' });
    const off = this.ids().filter((id) => !enabled[id]);
    const start = (ids: ProfileId[]): void => {
      for (const id of ids) this.run(this.api.setValorFarm(id, true));
    };
    const cards = this.ids().map((id) => {
      const on = enabled[id] === true;
      const farm = state.valorActions.farm[id];
      const text = farm?.text ?? (on ? L`Lendo a conta…` : L`Desligado.`);
      return card(
        this.name(id),
        h('span', on ? 'pn-on' : '', on ? L`Ligado` : L`Desligado`),
        farm?.status === 'stopped' ? notice('warn', text) : on ? h('p', 'vt-strong', text) : null,
        farm?.detail ? h('p', 'sv-dim', farm.detail) : null,
        ...(on
          ? [h('div', 'vt-buttons', button(L`Desligar`, 'btn-secondary', () => this.run(this.api.setValorFarm(id, false))), farm?.paused ? button(L`Continuar agora`, 'btn-secondary', () => this.run(this.api.valorFarmNow(id))) : null)]
          : this.confirm(`farm:${id}`, [], L`Ligar`, () => start([id]))),
        farm ? group(L`Últimas trocas`, farm.log.map((row) => `${time.format(row.at)} · ${row.text}`)) : null,
      );
    });
    if (off.length > 1) this.footParts.push(...this.confirm('farm:all', [], L`Ligar em todas`, () => start(off), true));
    return [
      ...cards,
      notice('warn', L`Cada chefe vencido faz as fases de trás renderem menos XP, e isso não volta. Para subir de nível mais rápido, fique na melhor fase de XP e só avance quando ela chegar perto da fronteira.`),
      howItWorks(L`Avança sozinho até perder. Na primeira derrota vai para o chefe com baú que mais rende XP e farma lá. Tenta de novo depois de 10 e de 20 minutos; se ainda perder, só quando o time ficar mais forte. Se nenhum chefe com baú servir, segue avançando. Para quando você mexe no jogo.`),
    ];
  }
}
