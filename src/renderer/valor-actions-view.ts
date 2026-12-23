import type { IdleViewerApi } from '../shared/ipc.js';
import type { ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorFusePlan, ValorPlan, ValorPlanRequest, ValorSuggestions, ValorTransferPlan } from '../shared/valoridle-actions.js';
import type { ValorJobKind, ValorJobState } from '../shared/valoridle-jobs.js';
import type { ValorPart } from '../shared/valoridle-swaps.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { card, choices, group, howItWorks, notice, progress, rarityChip, risk } from './panel-parts.js';
import { keepFolds, patch } from './simple-view.js';

const GAME_ID = 'valoridle';

export const VALOR_ACTION_TOOLS = ['refine', 'fuse', 'chests', 'farm'] as const;
export type ValorActionTool = (typeof VALOR_ACTION_TOOLS)[number];

const short = (value: number): string => compactNumber(value, document.documentElement.lang || 'pt-BR');

export function valorActionName(tool: ValorActionTool): string {
  switch (tool) {
    case 'refine':
      return L`Refinar`;
    case 'fuse':
      return L`Combinar`;
    case 'chests':
      return L`Abrir todos os baús`;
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
  private tool: ValorActionTool = 'refine';
  /** null refines what the analysis suggested; a number, every piece of the team up to it. */
  private refineTo: number | null = null;
  private fuseTo = 3;
  private fuseKind: 'item' | 'hero' | 'pet' | 'both' = 'item';
  private chestTo = 3;
  /** Chests give items and heroes, and either one without room stops them. */
  private chestKind: 'item' | 'hero' | 'both' = 'both';
  private everyone = false;

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
    private readonly suggestions: (state: ViewerStateSnapshot, profileId: ProfileId) => ValorSuggestions | null,
  ) {}

  update(state: ViewerStateSnapshot, profileId: ProfileId, tool: ValorActionTool): void {
    const same = tool === this.tool && profileId === this.profileId;
    if (!same) for (const view of this.accounts.values()) view.confirming = null;
    Object.assign(this, { state, profileId, tool });
    if (tool !== 'farm') for (const id of this.targets()) this.ask(id);
    const { jobs, farm } = state.valorActions;
    const game = state.config.games.find((g) => g.id === GAME_ID);
    const key = [tool, profileId, this.refineTo, this.fuseTo, this.fuseKind, this.chestTo, this.chestKind, this.everyone, state.config.language, jobs, farm, game?.valorFarmByProfile, game?.profileIds, state.config.profiles.map(({ label }) => label),
      // Only what is drawn: `asked` changes with every save, with the same numbers on screen.
      [...this.accounts].map(([id, { plan, error, confirming }]) => [id, plan, error, confirming]),
      this.targets().map((id) => [id, this.suggestions(state, id)?.refine, this.suggestions(state, id)?.transfers, Boolean(state.valorIdle.analyses[id]?.pets)]),
    ];
    const draw = (): void => patch(this.root, key, () => {
      this.footParts = [];
      const body = tool === 'refine' ? [...this.refineView(), ...this.transferView()] : tool === 'fuse' ? this.fuseView() : tool === 'chests' ? this.chestsView() : this.farmView();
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
      refine: to === null ? (found?.refine ?? []).map((row) => ({ itemId: row.itemId, to: row.to })) : pieces.filter((piece) => piece.level < to).map((piece) => ({ itemId: piece.itemId, to })),
      transfers: (found?.transfers ?? []).map(({ fromHeroId, toHeroId }) => ({ fromHeroId, toHeroId })),
      fuseTo: this.tool === 'chests' ? this.chestTo : this.fuseTo,
    };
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

  private refineView(): Array<HTMLElement | null> {
    const suggested = this.targets().some((id) => (this.state && this.suggestions(this.state, id)?.refine?.length) ?? 0);
    const rows = this.ready().filter(({ plan }) => plan.refine.length > 0);
    const list = rows.map(({ id, plan }) => {
      const { refineTotal: total } = plan;
      const sure = total.noFail >= 1;
      const poor = plan.fragments < total.fragments || plan.gold < total.gold;
      const money = (label: string, fragments: number, gold: number): HTMLElement => h('div', 'pn-cost', h('span', '', label), h('b', '', short(fragments)), h('b', '', short(gold)));
      return card(
        this.name(id),
        plan.refine.length === 1 ? L`1 peça` : L`${plan.refine.length} peças`,
        h('div', 'pn-lines', ...plan.refine.map((row) => h('div', 'pn-line', h('span', '', [row.hero, row.name].filter(Boolean).join(' · ')), h('b', '', `+${row.level} → +${row.to}`)))),
        h('div', 'pn-costs', h('div', 'pn-cost pn-stage--head', h('span', ''), h('span', '', L`Fragmentos`), h('span', '', L`Ouro`)), money(sure ? L`Custo exato` : L`Custo sem nenhuma falha`, total.fragments, total.gold), sure ? null : money(L`Custo na média`, total.likelyFragments, total.likelyGold), money(L`A conta tem`, plan.fragments, plan.gold)),
        sure ? null : notice('warn', L`Acima de +3 pode falhar, e cada falha tira 1 nível. Chance de não falhar nenhuma vez: ${Math.round(total.noFail * 100)}%. O hub para se passar de ${short(total.maxFragments)} fragmentos ou ${short(total.maxGold)} de ouro.`),
        poor ? notice('warn', L`Falta saldo: refina até onde der e para.`) : null,
      );
    });
    const go = (): void => {
      for (const { id, plan } of rows) {
        const { maxFragments: fragments, maxGold: gold } = plan.refineTotal;
        this.run(this.api.valorRefine(id, plan.refine.map(({ itemId, to }) => ({ itemId, to })), { fragments, gold }));
      }
    };
    if (rows.length > 0) this.footParts.push(...this.confirm('refine', [], rows.length > 1 ? L`Refinar em ${rows.length} contas` : L`Refinar peças (${rows[0].plan.refine.length})`, go, true));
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

  private transferView(): Array<HTMLElement | null> {
    const id = this.profileId ?? '';
    const plan = this.accounts.get(id)?.plan;
    const blocked = (row: ValorTransferPlan): string =>
      ({
        gone: L`Um dos dois heróis não está mais na conta.`,
        same: L`Um dos dois heróis não está mais na conta.`,
        locked: L`${row.fromLabel} está com cadeado no jogo.`,
        'in-use': L`${row.fromLabel} está em uma equipe. Tire antes de transferir.`,
        equipped: L`${row.fromLabel} está com itens equipados. Tire os itens antes de transferir.`,
        wanted: L`${row.fromLabel} está no time que a análise recomendou.`,
        'no-item': L`A conta não tem Transferência de EXP. O hub não compra.`,
        divine: L`O jogo não deixa consumir este herói.`,
      })[row.blocked ?? 'gone'];
    const rows = (plan?.transfers ?? []).map((row) =>
      card(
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
                () => this.run(this.api.valorTransfer(id, { fromHeroId: row.fromHeroId, toHeroId: row.toHeroId, fromLabel: row.fromLabel })),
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

  private rarityChoices(value: number, set: (to: number) => void, names: ValorFusePlan['results']): HTMLElement {
    return choices([1, 2, 3, 4, 5, 6].map((rarity) => ({ value: rarity, label: this.rarityName(rarity, names) })), value, set, L`Combinar até virar`);
  }

  private chestsView(): Array<HTMLElement | null> {
    const colours: Record<ValorPlan['chests']['rows'][number]['kind'], string> = { branco: L`Branco`, azul: L`Azul`, dourado: L`Dourado`, vermelho: L`Vermelho`, dungeon: L`Masmorra` };
    const ready = this.ready().map(({ id, plan }) => ({ id, plan, parts: ([['item', L`Itens`, plan.fuse], ['hero', L`Heróis`, plan.fuseHeroes]] as const).filter(([kind]) => this.chestKind === 'both' || this.chestKind === kind).map(([kind, label, fuse]) => ({ kind, label, fuse })) }));
    const rows = ready.filter(({ plan }) => plan.chests.total > 0 && plan.chests.vip);
    const total = rows.reduce((sum, { plan }) => sum + plan.chests.total, 0);
    const asking = rows.length > 0 && this.asking('chests');
    if (rows.length > 0) {
      this.footParts.push(
        ...this.confirm('chests', [], rows.length > 1 ? L`Abrir ${total} baús em ${rows.length} contas` : L`Abrir ${total} baús`, () => {
          for (const { id, parts } of rows) {
            const free = (kind: 'item' | 'hero') => parts.filter((part) => part.kind === kind).flatMap(({ fuse }) => fuse.items.map((item) => item.id as number));
            this.run(this.api.valorChests(id, this.chestTo, free('item'), free('hero'), this.chestKind));
          }
        }, true),
      );
    }
    if (asking) {
      return [
        notice('bad', L`Tudo que sair dos baús abaixo de ${this.rarityName(this.chestTo, rows[0].plan.fuse.results)} é combinado e some, junto com o que já está livre na conta. Não dá para desfazer.`),
        this.chestTo > 3 ? notice('warn', L`Você escolheu acima de Épico: Épicos ou melhores que saírem agora também combinam, sem você ver antes.`) : null,
        ...rows.flatMap(({ id, parts }) => this.usedCards(id, parts, (label) => L`${this.name(id)}: já livres na conta (${label})`)),
      ];
    }
    return [
      this.everyoneButtons(),
      choices(
        [
          { value: 'both' as const, label: L`Itens e heróis` },
          { value: 'item' as const, label: L`Itens` },
          { value: 'hero' as const, label: L`Heróis` },
        ],
        this.chestKind,
        (chestKind) => this.set({ chestKind }),
        L`O que combinar`,
      ),
      this.rarityChoices(this.chestTo, (chestTo) => this.set({ chestTo }), ready[0]?.plan.fuse.results ?? []),
      ...this.jobLines('chests'),
      ...this.errors(),
      ...ready.map(({ id, plan: { chests }, parts }) =>
        card(
          this.name(id),
          chests.total > 0 ? L`${chests.total} baús` : null,
          chests.total === 0 ? h('p', 'sv-dim', L`Nenhum baú para abrir.`) : h('div', 'pn-lines', ...chests.rows.map(({ kind, count }) => h('div', 'pn-line', h('span', '', colours[kind]), h('b', '', String(count))))),
          chests.total > 0 && !chests.vip ? notice('warn', L`Sem VIP, o jogo não abre todos de uma vez: abra pela aba Baús.`) : null,
          ...(chests.total > 0 && chests.vip ? parts.filter(({ fuse }) => fuse.fusions > 0).map(({ label, fuse }) => h('div', 'pn-line', h('span', 'sv-dim', label), h('span', 'sv-dim', L`${fuse.items.length} já livres combinam junto`))) : []),
        ),
      ),
      howItWorks(
        L`Abre os baús com o "Abrir todos os baús" do próprio jogo. Quando a mochila enche, combina de 4 em 4 o que está abaixo da raridade escolhida, libera espaço e continua até acabar.`,
        L`O que sair da raridade escolhida para cima fica guardado. O que está em uso, com cadeado, refinado ou que a análise pediu não entra.`,
        L`O jogo libera uma quantidade de baús por hora. Se ele parar antes, o que faltou continua guardado.`,
      ),
    ];
  }

  private fuseView(): Array<HTMLElement | null> {
    const kinds = ([['item', L`Itens`], ['hero', L`Heróis`], ['pet', L`Pets`]] as const).filter(([kind]) => this.fuseKind === 'both' || this.fuseKind === kind);
    const ready = this.ready().map(({ id, plan }) => ({ id, plan, parts: kinds.map(([kind, label]) => ({ kind, label, fuse: kind === 'hero' ? plan.fuseHeroes : kind === 'pet' ? plan.fusePets : plan.fuse })) }));
    const rows = ready.filter(({ parts }) => parts.some(({ fuse }) => fuse.fusions > 0));
    const names = ready[0]?.plan.fuse.results ?? [];
    const fresh = ready.reduce((sum, { parts }) => sum + parts.reduce((n, { fuse }) => n + (fuse.fusions > 0 ? fuse.fresh : 0), 0), 0);
    /** Only the pet analysis knows which free pet is worth keeping. */
    const blind = ready.filter(({ id, parts }) => parts.some(({ kind, fuse }) => kind === 'pet' && fuse.fusions > 0) && !this.state?.valorIdle.analyses[id]?.pets).map(({ id }) => id);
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
            this.run(this.api.valorFuse(id, this.fuseTo, chosen('item') as number[], chosen('hero') as number[], chosen('pet') as string[]));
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
      this.rarityChoices(this.fuseTo, (fuseTo) => this.set({ fuseTo }), names),
      ...this.jobLines('fuse'),
      ...this.errors(),
      fresh > 0 ? notice('warn', L`Novos ainda sem análise: ${fresh}. Analise a conta antes, para não gastar algo bom.`) : null,
      blind.length > 0 ? notice('warn', L`Pets sem análise: ${blind.map((id) => this.name(id)).join(', ')}. Em "Analisar conta", use "Só pets" antes, para o hub guardar os bons.`) : null,
      ...list,
      howItWorks(
        L`Junta de 4 em 4 tudo que está abaixo da raridade escolhida. Com VIP, usa o "Combinar todos" do jogo quando ele não gasta nada protegido.`,
        this.fuseKind !== 'item' && this.fuseKind !== 'both' ? null : L`Itens que ficam de fora: equipados, com cadeado, fixados, refinados, de outra equipe ou que a análise pediu.`,
        this.fuseKind !== 'hero' && this.fuseKind !== 'both' ? null : L`Heróis que ficam de fora: acima do nível 1, com item, com cadeado, em qualquer equipe ou expedição, ou que a análise pediu.`,
        this.fuseKind !== 'pet' && this.fuseKind !== 'both' ? null : L`Pets que ficam de fora: com algum herói, com skin, presos em uma venda ou que a análise escolheu.`,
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
      howItWorks(L`Avança sozinho até perder. Na primeira derrota vai para o chefe com baú que mais rende XP e farma lá. Tenta de novo depois de 10 e de 20 minutos; se ainda perder, só quando o time ficar mais forte. Se nenhum chefe com baú servir, segue avançando. Para quando você mexe no jogo.`),
    ];
  }
}
