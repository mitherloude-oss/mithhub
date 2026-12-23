import type { IdleViewerApi } from '../shared/ipc.js';
import type { AutoHuntReason, AutoHuntStatus, AutoHuntStep } from '../shared/pokeidle-autohunt.js';
import type { HuntForecast } from '../shared/pokeidle-hunts.js';
import type { AccountGoal, GameConfig, ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { notice } from './panel-parts.js';
import { copyName, gainOver, goalHunts, huntRate, huntTable, outlandLines, patch, stepText } from './simple-view.js';

const GAME_ID = 'pokeidle';

const lang = (): string => document.documentElement.lang || 'pt-BR';
const short = (value: number): string => compactNumber(value, lang());

/** The order the engine follows; 'returning' is the way back when the new map did not open. */
const STEPS: readonly AutoHuntStep[] = ['leaving', 'healing', 'going'];

export function reasonText(reason: AutoHuntReason | null): string {
  switch (reason) {
    case 'off':
      return L`Auto XP desligado nesta conta.`;
    case 'shiny':
      return L`Conta de Shiny: o hub não troca o mapa dela.`;
    case 'no-data':
      return L`Esperando a conta enviar dados.`;
    case 'special-place':
      return L`A conta está no Boss, na Torre, no Safari ou no Místico.`;
    case 'city':
      return L`A conta está fora da caça.`;
    case 'not-hunting':
      return L`A conta não está caçando.`;
    case 'in-use':
      return L`Você está mexendo nesta conta: a troca espera 1 min sem cliques nela.`;
    case 'no-maps':
      return L`Esperando os mapas do jogo`;
    case 'arriving':
      return L`Acabou de chegar neste mapa: decide em menos de 1 min.`;
    case 'best-already':
      return L`Você já está no melhor mapa`;
    case 'small-gain':
      return L`O melhor mapa rende menos de 10% a mais: fica onde está.`;
    case 'level-up':
      return L`Espera subir de nível: sair da luta agora custaria XP demais.`;
    case 'cooldown':
      return L`Uma troca a cada 30 min no máximo.`;
    case 'busy':
      return L`Outra conta está trocando agora.`;
    case 'pending':
      return L`Trocando: esperando o jogo confirmar.`;
    case 'after-failure':
      return L`O jogo não aceitou a troca. Tenta de novo em alguns minutos.`;
    case 'human-check':
      return L`O jogo pediu a verificação de humano: abra a conta e responda.`;
    case 'next-event':
      return L`Troca na próxima subida de nível do Pokémon ou do treinador.`;
    default:
      return '';
  }
}

/** Accounts of the game that can use Auto XP (Shiny accounts never do). */
export function autoXpAccounts(game: GameConfig): ProfileId[] {
  return game.profileIds.filter((id) => game.goalByProfile?.[id] !== 'shiny');
}

/**
 * "Melhor mapa" window: the current and best maps of each account, its Auto XP switch and the last
 * move. It sits beside the games, which give it room instead of hiding: game pages are drawn above
 * the hub's HTML, so nothing can float over them.
 */
export class BestMapWindow {
  private readonly root = h('aside', 'bm-side hidden');
  private readonly title = h('h2', 'bm-title');
  private readonly tabs = h('div', 'modal-tabs bm-tabs');
  private readonly body = h('div', 'modal-body bm-body');
  private readonly maps = h('div', 'bm-maps');
  private readonly status = h('div', 'bm-status');
  private readonly stepsBox = h('details', 'pn-more') as HTMLDetailsElement;
  private readonly steps: HTMLElement[];
  private readonly stepNow = h('p', 'sr-only');
  private readonly fullBtn = h('button', 'btn btn-secondary btn-sm') as HTMLButtonElement;
  private readonly fullList = h('div', 'bm-full');
  private readonly autoInput = document.createElement('input');
  private readonly autoBox: HTMLElement;
  private profileId: ProfileId | null = null;
  private shownSignature = '';
  private readonly translate: () => void;
  private language: string | undefined = '';
  private open = false;
  private changing = false;
  private state: ViewerStateSnapshot | null = null;

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
  ) {
    this.root.id = 'best-map-modal';
    this.title.id = 'best-map-title';
    this.root.setAttribute('aria-labelledby', this.title.id);
    const close = h('button', 'modal-close-btn', '✕') as HTMLButtonElement;
    close.type = 'button';
    close.addEventListener('click', () => this.close());
    this.tabs.setAttribute('role', 'tablist');

    this.autoInput.type = 'checkbox';
    this.autoInput.className = 'switch';
    this.autoInput.setAttribute('role', 'switch');
    this.autoInput.addEventListener('change', () => {
      if (this.profileId) this.run(this.api.setAutoHunt(GAME_ID, this.profileId, this.autoInput.checked));
    });
    const autoName = h('span', '');
    this.autoBox = h('label', 'sv-switch bm-auto', autoName, this.autoInput);

    this.fullBtn.type = 'button';
    this.fullBtn.addEventListener('click', () => this.loadFull());

    const names = [0, 1, 2].map(() => h('span', ''));
    this.steps = names.map((name, i) => h('li', '', h('span', 'bm-step-mark', String(i + 1)), name, h('span', 'bm-step-state')));
    const stepsTitle = h('summary', '');
    const note = h('p', '');
    this.stepNow.setAttribute('role', 'status');
    this.stepsBox.append(stepsTitle, h('ol', 'bm-steps', ...this.steps), note);

    this.body.append(
      this.maps,
      this.status,
      this.stepNow,
      this.stepsBox,
      this.fullBtn,
      this.fullList,
    );
    this.root.append(h('div', 'modal-header', this.title, close), this.tabs, this.body, h('div', 'pn-foot', h('div', 'pn-foot-part', this.autoBox)));
    document.body.append(this.root);
    this.translate = () => {
      close.title = L`Fechar (Esc)`;
      close.setAttribute('aria-label', L`Fechar`);
      autoName.textContent = L`Auto XP nesta conta`;
      [L`Sair da luta`, L`Curar a equipe`, L`Ir para o mapa`].forEach((text, i) => names[i].textContent = text);
      stepsTitle.textContent = L`Como a troca acontece`;
      note.textContent = L`O jogo percebe que foi um programa: os termos permitem, mas ele pode pedir a verificação de humano.`;
    };
  }

  get width(): number {
    return this.root.offsetWidth;
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** Opens on one account, or on the first one when none is given. */
  async show(state: ViewerStateSnapshot, profileId: ProfileId | null): Promise<void> {
    const game = state.config.games.find((g) => g.id === GAME_ID);
    if (!game || game.profileIds.length === 0) return;
    this.open = true;
    this.profileId = profileId && game.profileIds.includes(profileId) ? profileId : game.profileIds[0];
    this.resetFull();
    this.root.classList.remove('hidden');
    this.update(state);
    await this.api.setSidePanel(true);
    this.autoInput.focus();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.root.classList.add('hidden');
    this.resetFull();
    this.run(this.api.setSidePanel(false));
  }

  update(state: ViewerStateSnapshot): void {
    this.state = state;
    if (!this.open) return;
    if (this.language !== state.config.language) {
      this.language = state.config.language;
      this.translate();
    }
    const game = state.config.games.find((g) => g.id === GAME_ID);
    const here = state.activeSection === 'games' && state.config.activeGameId === GAME_ID;
    if (!here || !game || !this.profileId || !game.profileIds.includes(this.profileId)) {
      this.close();
      return;
    }
    const label = (id: ProfileId): string => state.config.profiles.find((p) => p.id === id)?.label ?? id;
    const focused = state.focusedProfileId;
    // With one account on screen the panel is about that account only; with the grid, one tab each.
    const tabIds = focused && game.profileIds.includes(focused) ? [focused] : game.profileIds;
    if (!tabIds.includes(this.profileId)) {
      this.profileId = tabIds[0];
      this.resetFull();
    }
    // Read only now: the switch and the buttons act on this account.
    const pid = this.profileId;
    this.title.textContent = tabIds.length === 1 ? `${L`Melhor mapa`} · ${label(pid)}` : L`Melhor mapa`;
    const tabSig = JSON.stringify([tabIds.map(label), pid, state.config.language]);
    if (tabSig !== this.shownSignature) {
      this.shownSignature = tabSig;
      this.tabs.hidden = tabIds.length < 2;
      this.tabs.replaceChildren(
        ...tabIds.map((id) => {
          const tab = h('button', `modal-tab${id === pid ? ' active' : ''}`, label(id)) as HTMLButtonElement;
          tab.type = 'button';
          tab.title = label(id);
          tab.setAttribute('role', 'tab');
          tab.setAttribute('aria-selected', String(id === pid));
          tab.addEventListener('click', () => {
            if (this.profileId === id) return;
            this.profileId = id;
            this.resetFull();
            if (this.state) this.update(this.state);
          });
          return tab;
        }),
      );
    }

    const goal: AccountGoal = game.goalByProfile?.[pid] ?? 'xp';
    const shiny = goal === 'shiny';
    const auto: AutoHuntStatus | undefined = state.autoHunt[pid];
    const data = state.pokeIdleSummary.profiles[pid];
    const hunts = data?.hunts ?? null;
    this.autoBox.hidden = shiny;
    this.stepsBox.hidden = shiny;
    if (this.root.dataset.goal !== goal) this.root.dataset.goal = goal;
    this.updateSteps(auto?.step ?? null);
    const enabled = game.autoHuntByProfile?.[pid] === true;
    if (document.activeElement !== this.autoInput || this.autoInput.checked !== enabled) this.autoInput.checked = enabled;

    this.updateMaps(hunts?.current ?? null, hunts?.top ?? [], data?.huntName ?? null, goal, pid, data?.inHouse === true || data?.humanCheck === true);
    // One entry per line; the screen is only touched when a text changes.
    const lines: Array<[className: string, text: string]> = [];
    if (goal === 'outland') for (const el of outlandLines(data?.outland ?? null, hunts?.current ?? null)) lines.push([el.className, el.textContent ?? '']);
    const human = data?.humanCheck === true;
    if (human) lines.push(['sv-text--danger', reasonText('human-check')]);
    else if (data?.inHouse && !shiny) lines.push(['sv-text--warn', L`A conta está em casa: saia de casa no jogo primeiro.`]);
    if (auto?.rescuing && !human) lines.push(['sv-text--warn', auto.step ? L`Voltando para a caça...` : L`Voltando para a caça: o hub tenta de novo a cada 5 min.`]);
    const cost = auto?.leaveCost;
    if (auto?.step === 'returning') lines.push(['sv-text--warn', stepText(auto.step)]);
    else if (!auto?.step && cost && cost.xp > 0 && !shiny) lines.push(['sv-dim', L`Trocar agora custa ${short(cost.xp)} de XP do treinador (${Math.max(1, Math.round(cost.minutes))} min de caça). Logo depois de subir de nível é quase zero.`]);
    if (shiny) lines.push(['', reasonText('shiny')]);
    else if (!auto?.step && auto?.enabled && auto.reason !== 'human-check') {
      const why = reasonText(auto.reason);
      const target = auto.targetName && auto.gainPercent !== null && auto.gainPercent > 0 && auto.reason !== 'best-already' ? ` ${L`Melhor agora: ${auto.targetName}, +${auto.gainPercent}%.`}` : '';
      if (why) lines.push(['', `${why}${target}`]);
    }
    if (auto?.stoppedAfterFailures) lines.push(['sv-text--warn', L`O Auto XP foi desligado: o jogo não aceitou a troca de mapa 3 vezes.`]);
    const last = auto?.last;
    if (last) {
      const time = new Date(last.at).toLocaleTimeString(lang(), { hour: '2-digit', minute: '2-digit' });
      const result = last.result === 'done' ? L`confirmada` : last.result === 'failed' ? L`o jogo não aceitou a troca` : L`esperando o jogo`;
      lines.push(['sv-dim', L`Última troca: ${time}, ${last.fromName} → ${last.toName} (${result}).`]);
    }
    patch(this.status, lines, () => lines.map(([className, text]) => (className === 'sv-text--warn' ? notice('warn', text) : className === 'sv-text--danger' ? notice('bad', text) : h('p', className, text))));

    const total = hunts?.total ?? 0;
    this.fullBtn.textContent = L`Ver todos os ${total} mapas`;
    this.fullBtn.hidden = shiny || total === 0 || this.fullList.childElementCount > 0;
  }

  /** Which stage the change is in; nothing is marked while no change runs. */
  private updateSteps(step: AutoHuntStep | null): void {
    const now = step ? STEPS.indexOf(step) : -1;
    // Opens by itself when a change starts; closed again only by the person.
    if (now >= 0 && !this.changing) this.stepsBox.open = true;
    this.changing = now >= 0;
    this.steps.forEach((li, i) => {
      const stage = step === 'returning' ? 'idle' : i === now ? 'now' : i < now ? 'done' : 'idle';
      if (li.dataset.stage === stage) return;
      li.dataset.stage = stage;
      if (stage === 'now') li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
      const state = li.lastElementChild;
      if (state) state.textContent = stage === 'now' ? L`agora` : stage === 'done' ? L`feito` : '';
    });
    const spoken = step ? stepText(step) : '';
    if (this.stepNow.textContent !== spoken) this.stepNow.textContent = spoken;
  }

  private updateMaps(current: HuntForecast | null, top: readonly HuntForecast[], huntName: string | null, goal: AccountGoal, pid: ProfileId, blocked: boolean): void {
    const others = goal === 'shiny' ? [] : top.filter((hunt) => hunt.slug !== current?.slug).slice(0, 2);
    const auto = this.state?.autoHunt[pid];
    const busy = blocked || auto?.reason === 'pending' || Boolean(auto?.step) || (auto?.last?.result === 'pending' && Date.now() - auto.last.at < 240_000);
    const rows = others.map((hunt) => {
      const gain = gainOver(hunt, current, goal) ?? 0;
      return { slug: hunt.slug, tag: `${top.indexOf(hunt) + 1}º`, name: hunt.name, level: hunt.level, rate: huntRate(hunt, goal), gain: gain > 0 ? `+${gain.toLocaleString(lang())}%` : '' };
    });
    const now = { name: current?.name ?? huntName, rate: current ? huntRate(current, goal) : '' };
    patch(this.maps, [pid, now, rows, busy, goal, this.state?.config.language], () => {
      const level = (n: number): string => L`Nv ${n.toLocaleString(lang())}`;
      return [
        h(
          'div',
          'bm-row bm-row--current',
          h('span', 'sv-map-tag', L`Agora`),
          h('span', 'bm-row-name', now.name ? copyName(now.name) : '—'),
          h('span', 'bm-row-rate', [current ? level(current.level) : '', now.rate].filter(Boolean).join(' · ')),
        ),
        ...rows.map((row) =>
          h(
            'div',
            'bm-row',
            h('span', 'sv-map-tag', row.tag),
            h('span', 'bm-row-name', copyName(row.name)),
            h('span', 'bm-row-rate', `${level(row.level)} · ${row.rate}`, row.gain ? h('span', 'sv-map-gain', ` ${row.gain}`) : null),
            this.goButton(pid, row.slug, busy),
          ),
        ),
        rows.length === 0 && goal !== 'shiny' ? h('p', 'sv-dim', current ? L`Você já está no melhor mapa` : L`Esperando os mapas do jogo`) : null,
      ];
    });
  }

  private goButton(pid: ProfileId, slug: string, busy: boolean): HTMLElement {
    const btn = h('button', 'btn btn-secondary btn-sm bm-go', L`Ir agora`) as HTMLButtonElement;
    btn.type = 'button';
    btn.title = L`Sai da luta, cura a equipe e leva a conta para este mapa.`;
    btn.disabled = busy;
    btn.addEventListener('click', () => this.run(this.api.goToHunt(pid, slug)));
    return btn;
  }

  private loadFull(): void {
    const pid = this.profileId;
    if (!pid) return;
    this.fullBtn.hidden = true;
    this.fullList.replaceChildren(h('p', 'sv-dim', L`Lendo a conta...`));
    this.run(
      this.api.getHuntRanking(pid).then((report) => {
        if (this.profileId !== pid || !this.open) return;
        this.fullList.replaceChildren(report ? huntTable(goalHunts(report.hunts, this.state?.config.games.find((g) => g.id === GAME_ID)?.goalByProfile?.[pid] ?? 'xp')) : h('p', 'sv-dim', L`Esperando os mapas do jogo`));
      }),
    );
  }

  private resetFull(): void {
    this.fullList.replaceChildren();
    this.shownSignature = '';
  }
}
