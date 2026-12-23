import type { IdleViewerApi } from '../shared/ipc.js';
import type { SystemMetricsSnapshot } from '../shared/metrics.js';
import type { ViewerStateSnapshot } from '../shared/types.js';
import { economyStatus, livesOverLimits, UsageWatch, type UsageComparison } from './economy.js';
import { h } from './eco-views.js';
import { L } from './messages.js';

/** Same as MAX_LIVES_PER_ACCOUNT in shared. */
const MOST_LIVES = 12;

function lang(): string {
  return document.documentElement.lang || 'pt-BR';
}

function memory(bytes: number): string {
  const mb = bytes / 1024 ** 2;
  if (mb < 1024) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toLocaleString(lang(), { maximumFractionDigits: 1, minimumFractionDigits: 1 })} GB`;
}

function percent(value: number): string {
  return `${Math.round(value).toLocaleString(lang())}%`;
}

function signed(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded).toLocaleString(lang())} %`;
}

export function usageResultText(result: UsageComparison | null): string {
  if (!result) return L`Sem medida suficiente para comparar.`;
  if (result.kind === 'same') return L`Quase não mudou.`;
  return L`Processador ${signed(result.cpuChange)} (${percent(result.cpuBefore)} → ${percent(result.cpuAfter)}), memória ${signed(result.ramChange)} (${memory(result.ramBefore)} → ${memory(result.ramAfter)}).`;
}

/**
 * Fixed block at the top of Consumo. Built once; each update only changes texts and values, so the
 * switch and the select keep focus while the rest of the window is redrawn every 5 s.
 */
export class EconomyPanel {
  readonly root: HTMLElement;
  private readonly now = h('p', 'econ-now');
  private readonly input = document.createElement('input');
  private readonly switchNote = h('small', '');
  private readonly ultra = document.createElement('input');
  private readonly ultraNote = h('small', '');
  private readonly limit = document.createElement('select');
  private readonly offer = h('div', 'econ-offer');
  private readonly weight = h('span', 'econ-note');
  private readonly result = h('p', 'econ-result');
  private readonly watch = new UsageWatch();
  private state: ViewerStateSnapshot | null = null;
  private offerSignature = '';
  /** The change being measured also turns PokeIdle's ULTRA on, which only starts after the measure ends. */
  private ultraLater = false;

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
  ) {
    this.input.type = 'checkbox';
    this.input.className = 'switch';
    this.input.setAttribute('role', 'switch');
    this.input.addEventListener('change', () => this.toggle(this.input.checked));
    const sw = h('label', 'set-row', h('span', 'set-text', h('strong', '', L`Eco`), this.switchNote), this.input);

    this.limit.className = 'input econ-limit';
    for (let value = 1; value <= MOST_LIVES; value += 1) {
      const option = document.createElement('option');
      option.value = String(value);
      option.textContent = String(value);
      this.limit.append(option);
    }
    this.limit.addEventListener('change', () => {
      const value = Number(this.limit.value);
      if (!Number.isInteger(value) || value < 1) return;
      this.measure(false);
      this.run(this.api.livesSetMaxOpenStreams(value));
    });
    const limitLabel = h('label', 'set-row', h('span', 'set-text', h('strong', '', L`Lives abertas ao carregar`)), this.limit);

    this.ultra.type = 'checkbox';
    this.ultra.className = 'switch';
    this.ultra.setAttribute('role', 'switch');
    this.ultra.addEventListener('change', () => this.run(this.api.setEcoLevel(this.ultra.checked ? 'ultra' : 'off')));
    const ultraLabel = h('label', 'set-row', h('span', 'set-text', h('strong', '', L`Ultra Eco`), this.ultraNote), this.ultra);

    this.root = h(
      'section',
      'econ-panel',
      h('h3', 'econ-title', L`Gasto de agora`),
      this.now,
      sw,
      ultraLabel,
      limitLabel,
      this.offer,
      this.result,
    );
    this.root.setAttribute('aria-label', L`Modo econômico`);
  }

  private measure(ultraLater: boolean): void {
    this.ultraLater = ultraLater;
    this.watch.changed(Date.now());
  }

  private toggle(on: boolean): void {
    const state = this.state;
    if (!state) return;
    const status = economyStatus(state.config.games, state.config.summaryGameIds);
    this.measure(on && status.gameIds.includes('pokeidle') && !(state.config.summaryGameIds ?? []).includes('pokeidle'));
    this.result.textContent = L`Medindo. O resultado aparece em cerca de 1 min e meio.`;
    this.run(Promise.all(status.gameIds.map((id) => this.api.setGameSummary(id, on))));
  }

  update(state: ViewerStateSnapshot, metrics: SystemMetricsSnapshot | null): void {
    this.state = state;
    if (metrics) {
      const games = Object.values(metrics.byGame).reduce((sum, g) => sum + g.ramBytes, 0);
      this.now.textContent = L`Jogos ${memory(games)} · Lives ${memory(metrics.lives.ramBytes)} · Total ${memory(metrics.appRamBytes)} · Processador ${percent(metrics.appCpuPercent)}`;
    } else {
      this.now.textContent = '…';
    }

    const status = economyStatus(state.config.games, state.config.summaryGameIds);
    const none = status.gameIds.length === 0;
    this.input.disabled = none;
    this.input.checked = !none && status.on === status.gameIds.length;
    this.input.indeterminate = status.on > 0 && status.on < status.gameIds.length;
    this.switchNote.textContent = none
      ? L`Nenhum jogo aberto no hub tem o Eco (PokeIdle ou ValorIdle).`
      : status.on > 0 && status.on < status.gameIds.length
        ? L`Ligado em ${status.on} de ${status.gameIds.length} jogos.`
        : L`Mostra só os resultados no PokeIdle e no ValorIdle e para de desenhar esses jogos. Eles continuam rodando. O PokeIdle também liga a ULTRA Economia dele, que usa bem menos memória, recarregando uma conta por vez.`;

    this.ultra.checked = state.config.ultraEco === true;
    this.ultraNote.textContent =
      state.config.valorLight === false
        ? L`O nível mais leve: só os números em todos os jogos, e tudo desenha e lê menos. O PokeIdle liga a ULTRA Economia dele, recarregando uma conta por vez. Ao sair, volta como estava.`
        : L`O nível mais leve: só os números em todos os jogos, e tudo desenha e lê menos. O PokeIdle liga a ULTRA Economia dele, recarregando uma conta por vez, e o ValorIdle liga o "Reduzir movimento". Ao sair, volta como estava.`;

    const lives = state.lives;
    if (document.activeElement !== this.limit) this.limit.value = String(lives.maxOpenStreams);
    this.renderOffer(state);
    this.renderResult();
  }

  addSample(metrics: SystemMetricsSnapshot): void {
    this.watch.add({ at: metrics.updatedAt, cpuPercent: metrics.appCpuPercent, ramBytes: metrics.appRamBytes });
    this.renderResult();
  }

  private renderResult(): void {
    const watch = this.watch.state;
    if (watch.phase === 'idle') this.result.textContent = '';
    else if (watch.phase === 'done') this.result.textContent = [L`Antes e depois:`, usageResultText(watch.result), this.ultraLater ? L`Ainda falta a ULTRA Economia do PokeIdle, que liga alguns minutos depois.` : ''].filter(Boolean).join(' ');
    else this.result.textContent = L`Medindo. O resultado aparece em cerca de 1 min e meio.`;
  }

  private renderOffer(state: ViewerStateSnapshot): void {
    const lives = state.lives;
    const extra = livesOverLimits(lives);
    const signature = extra.join('|');
    if (signature === this.offerSignature) return;
    this.offerSignature = signature;
    this.offer.replaceChildren();
    if (extra.length === 0) return;
    const names = new Intl.ListFormat(lang(), { type: 'conjunction' }).format(
      extra.map((id) => lives.discoveredChannels.find((c) => c.id === id)?.name ?? id.split(':')[1] ?? id),
    );
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'btn btn-secondary btn-sm';
    close.textContent = extra.length === 1 ? L`Fechar 1 live: ${names}` : L`Fechar ${extra.length} lives: ${names}`;
    close.addEventListener('click', () => {
      this.measure(false);
      this.run(extra.reduce<Promise<unknown>>((chain, id) => chain.then(() => this.api.livesCloseChannel(id)), Promise.resolve()));
    });
    this.weight.textContent = '';
    this.offer.append(h('span', 'econ-note', L`Há mais lives abertas que o limite.`), close, this.weight);
  }

  /** Measured weight of the lives the button would close, added next to it. */
  weigh(metrics: SystemMetricsSnapshot): void {
    const state = this.state;
    if (!state || !this.offerSignature) return;
    const extra = this.offerSignature.split('|');
    const bytes = extra.reduce((sum, id) => sum + (metrics.byLive[id]?.ramBytes ?? 0), 0);
    const cpu = extra.reduce((sum, id) => sum + (metrics.byLive[id]?.cpuPercent ?? 0), 0);
    this.weight.textContent = bytes > 0 ? L`Juntas usam ${memory(bytes)} e ${percent(cpu)} do processador.` : '';
  }
}
