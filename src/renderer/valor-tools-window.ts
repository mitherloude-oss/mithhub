import type { IdleViewerApi } from '../shared/ipc.js';
import type { GameConfig, ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorAnalysisKind, ValorAnalysisState, ValorIdleSummary } from '../shared/valoridle.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { patch } from './simple-view.js';
import type { IconName } from './icons.js';

const GAME_ID = 'valoridle';

const lang = (): string => document.documentElement.lang || 'pt-BR';
const short = (value: number): string => compactNumber(value, lang());
const percent = (value: number): string => `${Math.round(value * 100)}%`;

export const VALOR_TOOLS = ['new', 'all', 'stages', 'market', 'copy'] as const;
export type ValorTool = (typeof VALOR_TOOLS)[number];

export const VALOR_TOOL_ICONS: Record<ValorTool, IconName> = { new: 'search', all: 'shield', stages: 'trend', market: 'tag', copy: 'copy' };

export function valorToolName(tool: ValorTool): string {
  switch (tool) {
    case 'new':
      return L`Analisar itens e heróis`;
    case 'all':
      return L`Melhores itens PvE`;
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
  private readonly tabs = h('div', 'modal-tabs bm-tabs');
  private readonly intro = h('p', 'bm-note');
  private readonly action = h('button', 'btn btn-primary btn-sm') as HTMLButtonElement;
  private readonly body = h('div', 'vt-result');
  private readonly swaps = h('div', 'vt-result');
  private readonly closeBtn = h('button', 'modal-close-btn', '✕') as HTMLButtonElement;
  private tool: ValorTool = 'new';
  private profileId: ProfileId | null = null;
  private open = false;
  private state: ViewerStateSnapshot | null = null;
  private copied = '';
  /** The risk is accepted again for each list of changes. */
  private confirming = false;
  /** The game takes a few seconds to confirm a change of stage. */
  private going = false;

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
  ) {
    this.root.id = 'valor-tools';
    this.title.id = 'valor-tools-title';
    this.root.setAttribute('aria-labelledby', this.title.id);
    this.tabs.setAttribute('role', 'tablist');
    this.body.setAttribute('role', 'status');
    this.closeBtn.type = this.action.type = 'button';
    this.closeBtn.addEventListener('click', () => this.close());
    this.action.addEventListener('click', () => this.start());
    this.root.append(
      h('div', 'modal-header', this.title, this.closeBtn),
      h('div', 'modal-body bm-body', this.tabs, this.intro, this.action, this.body, this.swaps),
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
    this.tool = tool;
    this.copied = '';
    this.confirming = false;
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
    if (!here || !game || !this.profileId || !game.profileIds.includes(this.profileId)) {
      this.close();
      return;
    }
    const pid = this.profileId;
    const save = state.valorIdle.profiles[pid];
    const { analysis } = state.valorIdle;
    const language = state.config.language;
    this.title.textContent = valorToolName(this.tool);
    this.closeBtn.title = L`Fechar (Esc)`;
    this.closeBtn.setAttribute('aria-label', L`Fechar`);
    this.updateTabs(state, game, pid);
    this.intro.textContent = this.introText(save);

    const mine = this.tool !== 'copy' && analysis.profileId === pid && analysis.kind === this.tool;
    const busy = analysis.running || analysis.swaps.status === 'running';
    this.action.disabled = !save || (this.tool !== 'copy' && busy);
    this.action.textContent = this.tool === 'copy' ? L`Copiar tudo` : busy ? L`Analisando…` : this.tool === 'stages' ? L`Simular as fases` : L`Analisar`;
    patch(this.body, [this.tool, pid, mine ? analysis : busy, save?.stages, save?.stage, save?.advancing, this.going, this.copied, Boolean(save), language], () => this.result(save, analysis, mine, busy));
    const list = mine && !analysis.running && analysis.swaps.total > 0;
    if (!list || analysis.swaps.status !== 'idle') this.confirming = false;
    patch(this.swaps, [list, analysis.swaps, this.confirming, language], () => (list ? this.swapControls(analysis) : []));
  }

  private start(): void {
    const pid = this.profileId;
    if (!pid) return;
    if (this.tool !== 'copy') {
      this.confirming = false;
      this.run(this.api.valorAnalyze(pid, this.tool satisfies ValorAnalysisKind));
      return;
    }
    this.run(
      this.api.valorCopy(pid).then(({ items, heroes, market, chars }) => {
        this.copied = [L`Copiado: ${heroes} heróis, ${items} itens e ${market} anúncios (${short(chars)} letras).`, L`Abra o Claude ou o ChatGPT, cole com Ctrl+V e envie.`, market === 0 ? L`O Mercado não estava aberto. Para incluir, abra o Mercado no jogo e copie de novo.` : ''].join('\n');
        if (this.state) this.update(this.state);
      }),
    );
  }

  private goTo(stage: number | null): void {
    const pid = this.profileId;
    if (!pid || this.going) return;
    const set = (on: boolean): void => {
      this.going = on;
      if (this.state) this.update(this.state);
    };
    set(true);
    this.run(this.api.valorStage(pid, stage).finally(() => set(false)));
  }

  /** One stage and its yield, with the button that takes the team there. */
  private stageRow(label: string, row: { stage: number; xpPerMinute: number; wins: number; seconds?: number }, save: ValorIdleSummary | undefined): HTMLElement {
    const here = save?.stage === row.stage && !save.advancing;
    const go = h('button', 'btn btn-secondary btn-sm', here ? L`Aqui` : L`Ir`) as HTMLButtonElement;
    go.type = 'button';
    go.disabled = this.going || here || !save || row.stage > save.frontier;
    go.setAttribute('aria-label', L`Ir para ${label}`);
    go.addEventListener('click', () => this.goTo(row.stage));
    return h('div', 'vt-row vt-row--go', h('span', '', label), h('span', 'sv-num', [L`${short(row.xpPerMinute)}/min · vence ${percent(row.wins)}`, row.seconds ? `${row.seconds} s` : ''].filter(Boolean).join(' · ')), go);
  }

  private stageNote(save: ValorIdleSummary): HTMLElement[] {
    if (this.going) return [h('p', 'vt-strong', L`Trocando de fase no jogo…`)];
    const note = h('p', 'bm-note', L`"Ir" aperta o botão da fase no jogo e desliga o "Avançar sozinho", para o time ficar farmando nela. Os termos do ValorIdle proíbem robôs: use por sua conta e risco.`);
    if (save.advancing) return [note];
    const back = h('button', 'btn btn-secondary btn-sm', L`Voltar a avançar`) as HTMLButtonElement;
    back.type = 'button';
    back.title = L`Vai para a fronteira e liga o "Avançar sozinho" do jogo`;
    back.addEventListener('click', () => this.goTo(null));
    return [note, h('div', 'vt-buttons', back)];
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
          this.copied = '';
          if (this.state) this.update(this.state);
        });
        return tab;
      }),
    );
  }

  private introText(save: ValorIdleSummary | undefined): string {
    if (!save) return L`Entre na conta do ValorIdle aqui no hub. A primeira leitura leva até 1 minuto.`;
    switch (this.tool) {
      case 'new':
        return L`Testa em luta os ${save.newItems} itens e ${save.newHeroes} heróis novos e mostra o que trocar.`;
      case 'all':
        return L`Testa em luta tudo que está na mochila, não só o que é novo. Compara vitórias e XP, não o Poder.`;
      case 'stages':
        return L`Onde o seu time ganha mais XP por minuto.`;
      case 'market':
        return L`Abra o Mercado no jogo, filtre o que quer e toque em "Ver mais anúncios". A análise testa o que estiver na tela.`;
      default:
        return L`Copia time, heróis, itens, pets, regras do jogo e os anúncios do Mercado que estiverem na tela. Seu nick e seu login não vão junto.`;
    }
  }

  private result(save: ValorIdleSummary | undefined, analysis: ValorAnalysisState, mine: boolean, busy: boolean): Array<HTMLElement | null> {
    if (this.tool === 'copy') return this.copied.split('\n').filter(Boolean).map((line, i) => h('p', i === 0 ? 'vt-strong' : '', line));
    const out: Array<HTMLElement | null> = [];
    if (mine && analysis.running) out.push(h('p', 'sv-dim', L`Simulando as lutas. Costuma levar de 1 a 4 minutos; em PC com poucos núcleos, até 20.`));
    else if (busy && !mine) out.push(h('p', 'sv-dim', L`Outra análise está rodando. Espere ela terminar.`));
    if (mine && analysis.error) out.push(h('p', 'sv-text--warn', analysis.error));
    const fact = (label: string, value: string): HTMLElement => h('div', 'vt-row', h('span', '', label), h('span', 'sv-num', value));
    if (this.tool === 'stages') {
      const { stages } = analysis;
      if (save && (save.stages.length > 0 || (mine && stages))) out.push(...this.stageNote(save));
      if (mine && stages) {
        const best = stages.best[0];
        const gain = best && stages.now.xpPerMinute > 0 ? Math.round((best.xpPerMinute / stages.now.xpPerMinute - 1) * 100) : 0;
        out.push(
          h('h3', '', L`Simulado com o time de hoje`),
          fact(L`Agora: ${stages.now.name}`, L`${short(stages.now.xpPerMinute)}/min · vence ${percent(stages.now.wins)}`),
          ...stages.best.map((row, i) => this.stageRow(`${i + 1}º ${row.name}`, row, save)),
          gain > 0 ? h('p', 'vt-strong', L`Melhor: ${best.name}, +${gain}% de XP.`) : null,
        );
      }
      if (save && save.stages.length > 0) {
        out.push(h('h3', '', L`Medido pelo jogo`), h('p', 'bm-note', L`Média de tudo que já foi jogado em cada fase. Fases antigas foram medidas com o time daquela época.`), ...save.stages.map((row) => this.stageRow(row.name, row, save)));
      } else if (save) out.push(h('p', 'sv-dim', L`O jogo ainda não mediu nenhuma fase.`));
      return out;
    }
    const { result } = analysis;
    if (!mine || !result || analysis.running) return out;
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
        h('p', 'bm-note', L`Acima, todos no mesmo nível, para escolher o time que fica melhor depois de subir.`),
        fact(L`No nível de hoje: XP/min`, `${short(before.farm)} → ${short(after.farm)}`),
        fact(L`No nível de hoje: chefe ${result.bossStage}`, `${percent(before.boss)} → ${percent(after.boss)}`),
      );
      if (behind.length > 0) out.push(h('p', 'sv-text--warn', L`Suba antes de trocar, ou use as Transferências de EXP: ${behind.join(', ')}.`));
    }
    if (result.steps.length > 0) out.push(h('h3', '', this.tool === 'market' ? L`Vale comprar` : L`O que muda`), h('ol', 'sv-steps', ...result.steps.map((step) => h('li', '', step))));
    else out.push(h('p', '', this.tool === 'market' ? L`Nenhum anúncio da tela melhora o seu time.` : L`Nenhuma troca: o time de hoje continua o melhor.`));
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
    if (result.rejected.length > 0) {
      const more = h('details', 'vt-more', h('summary', '', L`Testados que não entraram (${result.rejected.length})`), ...result.rejected.map((line) => h('p', 'sv-dim', line)));
      out.push(more);
    }
    return out;
  }

  /** The button comes only after an analysis with changes, and puts on exactly the list above it. */
  private swapControls({ swaps }: ValorAnalysisState): HTMLElement[] {
    const pid = this.profileId;
    const button = (label: string, className: string, onClick: () => void): HTMLButtonElement => {
      const el = h('button', `btn ${className} btn-sm`, label) as HTMLButtonElement;
      el.type = 'button';
      el.addEventListener('click', onClick);
      return el;
    };
    const apply = (undo: boolean): void => {
      if (pid) this.run(this.api.valorApply(pid, undo));
    };
    const setConfirming = (on: boolean): void => {
      this.confirming = on;
      if (this.state) this.update(this.state);
    };
    if (swaps.status === 'running') return [h('p', '', L`Aplicando no jogo: faltam ${swaps.left} de ${swaps.total}. Não mexa no jogo agora.`)];
    if (this.confirming) {
      return [
        h('p', 'sv-text--warn', L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada. O hub vai apertar os botões do jogo para fazer as trocas da lista. Refino, venda e compra continuam com você.`),
        h('div', 'vt-buttons', button(L`Aceito o risco, aplicar`, 'btn-primary', () => apply(false)), button(L`Cancelar`, 'btn-secondary', () => setConfirming(false))),
      ];
    }
    const text = {
      idle: '',
      done: L`Pronto: o jogo confirmou todas as trocas.`,
      partial: L`Faltaram ${swaps.left} de ${swaps.total} mudanças. Termine o chefe ou a masmorra e tente de novo.`,
      undone: L`Desfeito: o time voltou a ser como era.`,
    }[swaps.status];
    return [
      ...(text ? [h('p', swaps.status === 'partial' ? 'sv-text--warn' : 'vt-strong', text)] : []),
      h(
        'div',
        'vt-buttons',
        swaps.status === 'done' ? null : button(L`Aplicar trocas no jogo`, 'btn-primary', () => setConfirming(true)),
        swaps.canUndo ? button(L`Desfazer`, 'btn-secondary', () => apply(true)) : null,
      ),
    ];
  }
}
