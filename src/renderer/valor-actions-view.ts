import type { IdleViewerApi } from '../shared/ipc.js';
import type { ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorPlan, ValorPlanRequest, ValorSuggestions, ValorTransferPlan } from '../shared/valoridle-actions.js';
import type { ValorJobKind, ValorJobState } from '../shared/valoridle-jobs.js';
import type { ValorPart } from '../shared/valoridle-swaps.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { patch } from './simple-view.js';

const GAME_ID = 'valoridle';

export const VALOR_ACTION_TOOLS = ['refine', 'fuse', 'farm'] as const;
export type ValorActionTool = (typeof VALOR_ACTION_TOOLS)[number];

const short = (value: number): string => compactNumber(value, document.documentElement.lang || 'pt-BR');

export function valorActionName(tool: ValorActionTool): string {
  if (tool === 'refine') return L`Refinar`;
  return tool === 'fuse' ? L`Combinar` : L`Farm automático`;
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

/** One choice among a few, as small buttons. */
function choices<T>(options: ReadonlyArray<{ value: T; label: string }>, chosen: T, pick: (value: T) => void): HTMLElement {
  return h(
    'div',
    'vt-buttons',
    ...options.map(({ value, label }) => {
      const el = button(label, value === chosen ? 'btn-primary' : 'btn-secondary', () => pick(value));
      el.setAttribute('aria-pressed', String(value === chosen));
      return el;
    }),
  );
}

/** Buttons that choose what of the analysis to apply; 'refine' opens the Forge tool instead. */
export function valorPartButtons(chosen: ValorPart, pick: (part: ValorPart) => void, openRefine: () => void): HTMLElement {
  return choices([...VALOR_PART_CHOICES, 'refine' as const].map((value) => ({ value, label: valorPartName(value) })), chosen, (part) => (part === 'refine' ? openRefine() : pick(part)));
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
  private readonly accounts = new Map<ProfileId, AccountView>();
  private state: ViewerStateSnapshot | null = null;
  private profileId: ProfileId | null = null;
  private tool: ValorActionTool = 'refine';
  /** null refines what the analysis suggested; a number, every piece of the team up to it. */
  private refineTo: number | null = null;
  private fuseTo = 3;
  private fuseKind: 'item' | 'hero' | 'both' = 'item';
  private everyone = false;

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
    private readonly suggestions: (state: ViewerStateSnapshot, profileId: ProfileId) => ValorSuggestions | null,
  ) {}

  update(state: ViewerStateSnapshot, profileId: ProfileId, tool: ValorActionTool): void {
    if (tool !== this.tool || profileId !== this.profileId) for (const view of this.accounts.values()) view.confirming = null;
    Object.assign(this, { state, profileId, tool });
    if (tool !== 'farm') for (const id of this.targets()) this.ask(id);
    const { jobs, farm } = state.valorActions;
    const game = state.config.games.find((g) => g.id === GAME_ID);
    const key = [tool, profileId, this.refineTo, this.fuseTo, this.fuseKind, this.everyone, state.config.language, jobs, farm, game?.valorFarmByProfile, game?.profileIds, [...this.accounts], this.suggestions(state, profileId)];
    patch(this.root, key, () => (tool === 'refine' ? [...this.refineView(), ...this.transferView()] : tool === 'fuse' ? this.fuseView() : this.farmView()));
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
      fuseTo: this.fuseTo,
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
    );
  }

  private risk(): HTMLElement {
    return h('p', 'sv-text--warn', L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada. O hub aperta os botões do próprio jogo. Nunca gasta diamante, compra ou vende.`);
  }

  private confirm(key: string, text: HTMLElement[], label: string, accept: () => void): HTMLElement[] {
    const view = this.view(this.profileId ?? '');
    const set = (confirming: string | null): void => {
      view.confirming = confirming;
      this.refresh();
    };
    if (view.confirming !== key) return [h('div', 'vt-buttons', button(label, 'btn-primary', () => set(key)))];
    const yes = button(L`Aceito o risco, pode fazer`, 'btn-primary', () => {
      set(null);
      accept();
    });
    // Buttons first, the list of what changes under them: no scrolling down to answer (João, 19/12).
    return [this.risk(), h('div', 'vt-buttons', yes, button(L`Cancelar`, 'btn-secondary', () => set(null))), ...text];
  }

  private jobLines(kind: ValorJobKind): HTMLElement[] {
    return this.ids().flatMap((id) => {
      const job = this.job(id, kind);
      if (!job) return [];
      const name = this.name(id);
      const running = job.status === 'running' || job.status === 'waiting';
      const title =
        job.status === 'waiting'
          ? L`${name}: esperando a luta ou a outra ação desta conta terminar.`
          : job.status === 'running'
            ? L`${name}: ${job.done} de ${job.total}. Não mexa nesta conta agora.`
            : job.status === 'done'
              ? L`${name}: pronto.`
              : L`${name}: parou. ${job.error ?? ''}`;
      return [
        h('p', job.status === 'stopped' ? 'sv-text--warn' : 'vt-strong', title),
        ...job.lines.slice(-4).map((line) => h('p', 'sv-dim', line)),
        ...(running ? [h('div', 'vt-buttons', button(L`Parar`, 'btn-secondary', () => this.run(this.api.valorStopJob(id))))] : []),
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
      return error ? [h('p', 'sv-text--warn', `${this.name(id)}: ${error}`)] : [];
    });
  }

  private refineView(): Array<HTMLElement | null> {
    const suggested = this.targets().some((id) => (this.state && this.suggestions(this.state, id)?.refine?.length) ?? 0);
    const rows = this.ready().filter(({ plan }) => plan.refine.length > 0);
    const list = rows.flatMap(({ id, plan }) => {
      const { refineTotal: total } = plan;
      const sure = total.noFail >= 1;
      const poor = plan.fragments < total.fragments || plan.gold < total.gold;
      return [
        h('h3', '', this.name(id)),
        ...plan.refine.map((row) => h('div', 'vt-row', h('span', '', [row.hero, row.name].filter(Boolean).join(' · ')), h('span', 'sv-num', `+${row.level} → +${row.to}`))),
        h('p', '', sure ? L`Custo exato: ${short(total.fragments)} fragmentos e ${short(total.gold)} de ouro.` : L`Custo sem nenhuma falha: ${short(total.fragments)} fragmentos e ${short(total.gold)} de ouro. Na média, ${short(total.likelyFragments)} e ${short(total.likelyGold)}.`),
        sure ? null : h('p', 'sv-text--warn', L`Acima de +3 pode falhar, e cada falha tira 1 nível. Chance de não falhar nenhuma vez: ${Math.round(total.noFail * 100)}%. O hub para se passar de ${short(total.maxFragments)} fragmentos ou ${short(total.maxGold)} de ouro.`),
        h('p', poor ? 'sv-text--warn' : 'sv-dim', poor ? L`A conta tem ${short(plan.fragments)} fragmentos e ${short(plan.gold)} de ouro: refina até onde der e para.` : L`A conta tem ${short(plan.fragments)} fragmentos e ${short(plan.gold)} de ouro.`),
      ].filter((el): el is HTMLElement => el !== null);
    });
    const go = (): void => {
      for (const { id, plan } of rows) {
        const { maxFragments: fragments, maxGold: gold } = plan.refineTotal;
        this.run(this.api.valorRefine(id, plan.refine.map(({ itemId, to }) => ({ itemId, to })), { fragments, gold }));
      }
    };
    return [
      h('h3', '', L`Refino`),
      this.everyoneButtons(),
      choices([{ value: null as number | null, label: L`Da análise` }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((value) => ({ value: value as number | null, label: `+${value}` }))], this.refineTo, (refineTo) => this.set({ refineTo })),
      h('p', 'bm-note', this.refineTo === null ? L`Refina as peças que a análise usou, só até o nível que ela pediu.` : L`Leva cada peça do time até +${this.refineTo}. Quem já passou disso fica como está.`),
      ...this.errors(),
      ...list,
      rows.length === 0 && this.refineTo === null && !suggested ? h('p', 'sv-dim', L`Nenhuma sugestão de refino: rode "Analisar itens e heróis" ou escolha um nível acima.`) : null,
      ...(rows.length > 0 ? this.confirm('refine', [], rows.length > 1 ? L`Refinar em ${rows.length} contas` : L`Refinar ${rows[0].plan.refine.length} peças`, go) : []),
      ...this.jobLines('refine'),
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
    const rows = (plan?.transfers ?? []).flatMap((row) => [
      h('p', '', L`${row.toLabel} recebe a EXP de ${row.fromLabel} e vai do nível ${row.levelNow} para o ${row.levelAfter} (Transferência de ${row.percent}%).`),
      ...(row.blocked
        ? [h('p', 'sv-text--warn', blocked(row))]
        : this.busy(id)
          ? []
          : this.confirm(
              `transfer:${row.fromHeroId}:${row.toHeroId}`,
              [h('p', 'sv-text--warn', L`${row.fromLabel} será CONSUMIDO e some da conta para sempre, junto com 1 Transferência de EXP de ${row.percent}%. Não dá para desfazer.`)],
              L`Transferir e consumir ${row.fromLabel}`,
              () => this.run(this.api.valorTransfer(id, { fromHeroId: row.fromHeroId, toHeroId: row.toHeroId, fromLabel: row.fromLabel })),
            )),
    ]);
    return [h('h3', '', L`Transferência de EXP`), ...(rows.length > 0 ? rows : [h('p', 'sv-dim', L`Nenhuma sugestão da análise para ${this.name(id)}.`)]), ...this.jobLines('transfer')];
  }

  private fuseView(): Array<HTMLElement | null> {
    const kinds = ([['item', L`Itens`], ['hero', L`Heróis`]] as const).filter(([kind]) => this.fuseKind === 'both' || this.fuseKind === kind);
    const ready = this.ready().map(({ id, plan }) => ({ id, plan, parts: kinds.map(([kind, label]) => ({ kind, label, fuse: kind === 'hero' ? plan.fuseHeroes : plan.fuse })) }));
    const rows = ready.filter(({ parts }) => parts.some(({ fuse }) => fuse.fusions > 0));
    const names = ready[0]?.plan.fuse.results ?? [];
    const labels = [L`Incomum`, L`Raro`, L`Épico`, L`Lendário`, L`Mítico`, L`Supremo`];
    const list = ready.flatMap(({ id, parts }) => [
      h('h3', '', this.name(id)),
      ...parts.flatMap(({ label, fuse }) =>
        fuse.fusions === 0
          ? [h('p', 'sv-dim', L`${label}: não há 4 livres da mesma raridade para combinar.`)]
          : [
              h('p', '', L`${label}: usa até ${fuse.items.length} em cerca de ${fuse.fusions} combinações.`),
              h('p', '', L`Deve sobrar, na média: ${fuse.results.map((row) => `${row.count} ${row.name}`).join(', ')}.`),
              fuse.fresh > 0 ? h('p', 'sv-text--warn', L`${fuse.fresh} deles são novos e ainda não foram analisados.`) : null,
              fuse.kept > 0 ? h('p', 'sv-dim', L`${fuse.kept} ficam de fora porque a análise quer usar.`) : null,
            ],
      ),
    ]);
    // From Épico up, exactly what goes in: one that drops after this list stays in the bag.
    const fuseDetails = (): HTMLElement[] => [
      h('p', 'sv-text--warn', L`O que está na lista some e não dá para desfazer. O que sair das combinações também entra nas próximas, até a raridade escolhida, e o que cair abaixo de Épico enquanto combina também.`),
      ...rows.flatMap(({ id, parts }) =>
        parts.filter(({ fuse }) => fuse.fusions > 0).flatMap(({ label, fuse }) => [
          h('p', 'vt-strong', L`${this.name(id)}: serão consumidos (${label})`),
          ...fuse.rows.flatMap(({ rarity, name }) => {
            const count = new Map<string, number>();
            for (const item of fuse.items) if (item.rarity === rarity) count.set(item.name, (count.get(item.name) ?? 0) + 1);
            return count.size > 0 ? [h('p', '', h('strong', '', `${name}: `), [...count].map(([item, times]) => (times > 1 ? `${item} ×${times}` : item)).join(', '))] : [];
          }),
        ]),
      ),
    ];
    return [
      this.everyoneButtons(),
      h('h3', '', L`O que combinar`),
      choices(
        [
          { value: 'item' as const, label: L`Itens` },
          { value: 'hero' as const, label: L`Heróis` },
          { value: 'both' as const, label: L`Os dois` },
        ],
        this.fuseKind,
        (fuseKind) => this.set({ fuseKind }),
      ),
      h('h3', '', L`Combinar até virar`),
      choices(labels.map((label, i) => ({ value: i + 1, label: names[i + 1]?.name ?? label })), this.fuseTo, (fuseTo) => this.set({ fuseTo })),
      h('p', 'bm-note', L`Junta de 4 em 4 tudo que está abaixo da raridade escolhida. Com VIP, usa o "Combinar todos" do jogo quando ele não gasta nada protegido.`),
      this.fuseKind === 'hero' ? null : h('p', 'bm-note', L`Itens que ficam de fora: equipados, com cadeado, fixados, refinados, de outra equipe ou que a análise pediu.`),
      this.fuseKind === 'item' ? null : h('p', 'bm-note', L`Heróis que ficam de fora: acima do nível 1, com item, com cadeado, em qualquer equipe ou expedição, ou que a análise pediu.`),
      ...this.errors(),
      ...list,
      ...(rows.length > 0
        ? this.confirm('fuse', fuseDetails(), rows.length > 1 ? L`Combinar em ${rows.length} contas` : L`Combinar`, () => {
            for (const { id, parts } of rows) {
              const chosen = (kind: 'item' | 'hero'): number[] => parts.filter((part) => part.kind === kind).flatMap(({ fuse }) => fuse.items.map((item) => item.id));
              this.run(this.api.valorFuse(id, this.fuseTo, chosen('item'), chosen('hero')));
            }
          })
        : []),
      ...this.jobLines('fuse'),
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
    const cards = this.ids().flatMap((id) => {
      const on = enabled[id] === true;
      const farm = state.valorActions.farm[id];
      return [
        h('h3', '', this.name(id)),
        h('p', farm?.status === 'stopped' ? 'sv-text--warn' : on ? 'vt-strong' : 'sv-dim', farm?.text ?? (on ? L`Lendo a conta…` : L`Desligado.`)),
        farm?.detail ? h('p', 'sv-dim', farm.detail) : null,
        ...(on
          ? [h('div', 'vt-buttons', button(L`Desligar`, 'btn-secondary', () => this.run(this.api.setValorFarm(id, false))), farm?.paused ? button(L`Continuar agora`, 'btn-secondary', () => this.run(this.api.valorFarmNow(id))) : null)]
          : this.confirm(`farm:${id}`, [], L`Ligar`, () => start([id]))),
        farm && farm.log.length > 0 ? h('details', 'vt-more', h('summary', '', L`Últimas trocas`), ...farm.log.map((row) => h('p', 'sv-dim', `${time.format(row.at)} · ${row.text}`))) : null,
      ];
    });
    return [
      h('p', 'bm-note', L`Avança sozinho até perder. Na primeira derrota vai para o chefe com baú que mais rende XP e farma lá. Tenta de novo depois de 10 e de 20 minutos; se ainda perder, só quando o time ficar mais forte. Se nenhum chefe com baú servir, segue avançando. Para quando você mexe no jogo.`),
      ...(off.length > 1 ? this.confirm('farm:all', [], L`Ligar em todas`, () => start(off)) : []),
      ...cards,
    ];
  }
}
