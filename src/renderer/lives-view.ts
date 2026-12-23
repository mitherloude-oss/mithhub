import type { IdleViewerApi } from '../shared/ipc.js';
import type { LiveDay } from '../shared/live-log.js';
import type { LiveBonus, LiveRedeemChoice } from '../shared/live-redeem.js';
import type { LiveAccountState, LiveChannel, LiveLayoutMode, LivePanelRuntimeState, LivePlatform, LivesSnapshot } from '../shared/lives.js';
import type { GameConfig, ViewerStateSnapshot } from '../shared/types.js';
import { button, formatCompactNumber, h, type Tone } from './eco-views.js';
import { lastDays } from './home-math.js';
import { icon, type IconName } from './icons.js';
import { bonusName, LiveActivityPanel, num, platformName, redemptionPlace, redemptionTime, setText } from './live-activity.js';
import { L } from './messages.js';
import { howItWorks } from './panel-parts.js';

/** Same values as LIVE_CHECK_CHOICES and LIVE_STREAM_LIMIT_CHOICES in shared (the renderer imports only types from there). */
const CHECK_CHOICES = [0, 10, 15] as const;
const LIMIT_CHOICES: readonly number[] = [1, 2, 3, 4, 6, 8, 10, 12];
const PLATFORMS: readonly LivePlatform[] = ['twitch', 'kick'];
const ISOLATED = '__isolated__';
/** Twitch credits points in this many streams of an account at the same time. */
const TWITCH_AT_ONCE = 2;
/** Same values as MAX_LIVES_PER_ACCOUNT and MAX_OPEN_LIVE_STREAMS in shared. */
const PER_ACCOUNT: readonly number[] = Array.from({ length: 13 }, (_, n) => n);
const LIVES_AT_ONCE = 48;
/** Memory of one stream in 160p, measured with the hub open. */
const GB_PER_LIVE = 0.45;
/** Past this, the note about the memory turns into a warning. */
const HEAVY_GB = 6;
/** Same bonuses and prices as LIVE_BONUS_COSTS in shared. */
const BONUS_COSTS: Record<LivePlatform, ReadonlyArray<[LiveBonus, number]>> = {
  twitch: [['xp', 300], ['capture', 500], ['shiny', 1000]],
  kick: [['xp', 200], ['capture', 500], ['shiny', 1000]],
};

const lang = (): string => document.documentElement.lang || 'pt-BR';
const clock = (at: number): string => new Date(at).toLocaleTimeString(lang(), { hour: '2-digit', minute: '2-digit' });

export interface LivesViewHost {
  api: IdleViewerApi;
  run: (action: Promise<unknown>, errorMessage?: string) => void;
  loadOnline: () => void;
  /** Account picked for the channels opened by hand. */
  openAs?: () => string | undefined;
  /** Memory and processor of one stream; the app keeps it up to date. */
  metricsPill: (channelId: string, name: string) => HTMLElement;
}

interface RowModel {
  id: string;
  name: string;
  platform: LivePlatform;
  avatar: string | null;
  open: boolean;
  muted: boolean;
  pinned: boolean;
  live: boolean;
  status: string;
  tone: Tone;
  hint: string;
  facts: string;
  points: string;
  today: string;
}

function iconButton(name: IconName, onClick: () => void): HTMLButtonElement {
  const el = button('', 'lv-icon-btn', onClick);
  el.append(icon(name));
  return el;
}

function label(el: HTMLElement, text: string): void {
  if (el.title === text) return;
  el.title = text;
  el.setAttribute('aria-label', text);
}

/** Whether the stream is on and earning, in words. */
function panelStatus(panel: LivePanelRuntimeState, lives: LivesSnapshot): { text: string; tone: Tone; hint?: string } {
  if (panel.isCrashed || panel.errorText) return { text: L`A página falhou`, tone: 'danger', hint: L`Clique em recarregar.` };
  if (lives.check.waiting.includes(panel.channelId)) return { text: L`A live acabou`, tone: 'warn', hint: L`Nenhuma outra está ao vivo agora.` };
  if (panel.raidedTo) return { text: L`A página foi para ${panel.raidedTo}`, tone: 'warn', hint: L`O streamer mandou a audiência para outro canal. Recarregar volta para este.` };
  if (panel.live === false) return { text: L`Fora do ar`, tone: 'warn' };
  if (panel.playerStatus === 'paused') return { text: L`Parada`, tone: 'warn', hint: L`O vídeo não está andando. Recarregue ou abra para ver.` };
  if (panel.playerStatus === 'unknown') return { text: L`Carregando`, tone: 'neutral' };
  if ((lives.accounts.find(({ id }) => id === panel.accountId)?.auth ?? lives.auth)[panel.platform] === 'anonymous') return { text: L`Tocando sem login`, tone: 'warn', hint: L`Sem entrar na ${platformName(panel.platform)} não se ganha ponto.` };
  if (panel.earning === false) return { text: L`Tocando sem ganhar`, tone: 'warn', hint: L`Tocando há mais de 20 min sem o saldo subir. Confira o login e se o canal tem pontos ligados.` };
  if (panel.playerStatus === 'player-muted') return { text: L`Tocando, muda no site`, tone: 'warn', hint: L`O som está desligado no próprio site. Abra a live e ligue o som dela.` };
  return panel.earning ? { text: L`Tocando e ganhando`, tone: 'ok' } : { text: L`Tocando`, tone: 'ok' };
}

/** One channel. It stays the same element for as long as the channel is listed. */
class ChannelRow {
  readonly root = h('li', 'lv-row');
  private readonly initial = h('span', 'lv-initial');
  private readonly avatar = h('span', 'lv-avatar', this.initial);
  private readonly name = h('strong', 'lv-name');
  private readonly platform = h('span', '');
  private readonly status = h('span', 'lv-status');
  private readonly facts = h('span', 'lv-row-facts');
  private readonly points = h('strong', '');
  private readonly today = h('span', '');
  private readonly mute: HTMLButtonElement;
  private readonly pins: HTMLButtonElement[];
  private readonly openActions: HTMLElement;
  private readonly otherActions: HTMLElement;
  private readonly open: HTMLButtonElement;
  private readonly firstLine = h('div', 'lv-who-line', this.name, this.platform);
  private image: HTMLImageElement | null = null;
  private metrics: HTMLElement | null = null;
  private signature = '';

  constructor(
    private readonly id: string,
    private readonly host: LivesViewHost,
  ) {
    const { api, run } = host;
    const external = (): HTMLButtonElement => {
      const el = iconButton('external', () => run(api.livesOpenExternal(id), L`Erro ao abrir no navegador.`));
      label(el, L`Abrir no navegador`);
      return el;
    };
    const pin = (): HTMLButtonElement => iconButton('pin', () => run(api.livesTogglePin(id)));
    this.pins = [pin(), pin()];
    this.mute = iconButton('sound', () => run(api.livesToggleMute(id)));
    const reload = iconButton('reload', () => run(api.livesReloadChannel(id)));
    label(reload, L`Recarregar`);
    const close = iconButton('close', () => run(api.livesCloseChannel(id)));
    label(close, L`Fechar live`);
    this.open = button(L`Abrir`, 'btn btn-secondary btn-sm', () => run(api.livesOpenChannelById(id, host.openAs?.())));
    this.openActions = h(
      'div',
      'lv-actions',
      button(L`Ver com chat`, 'btn btn-secondary btn-sm', () => run(api.livesSetFocused(id))),
      this.mute,
      this.pins[0],
      reload,
      external(),
      close,
    );
    this.otherActions = h('div', 'lv-actions', this.open, this.pins[1], external());
    this.root.append(
      this.avatar,
      h('div', 'lv-who', this.firstLine, h('div', 'lv-who-line', this.status, this.facts)),
      h('div', 'lv-numbers', this.points, this.today),
      h('div', 'lv-row-end', this.openActions, this.otherActions),
    );
  }

  update(model: RowModel): void {
    const signature = JSON.stringify(model);
    if (signature === this.signature) return;
    this.signature = signature;
    setText(this.name, model.name);
    this.platform.className = `lv-platform lv-platform--${model.platform}`;
    setText(this.platform, platformName(model.platform));
    this.status.dataset.tone = model.tone;
    setText(this.status, model.status);
    this.status.title = model.hint;
    setText(this.facts, model.facts);
    this.facts.title = model.facts;
    setText(this.points, model.points);
    setText(this.today, model.today);
    this.avatar.classList.toggle('is-live', model.live);
    this.showPicture(model);

    this.openActions.hidden = !model.open;
    this.otherActions.hidden = model.open;
    this.open.title = L`Abrir ${model.name}`;
    const sound = model.muted ? 'off' : 'on';
    if (this.mute.dataset.sound !== sound) {
      this.mute.dataset.sound = sound;
      this.mute.replaceChildren(icon(model.muted ? 'soundOff' : 'sound'));
    }
    label(this.mute, model.muted ? L`Ligar o som` : L`Silenciar`);
    for (const pin of this.pins) {
      pin.setAttribute('aria-pressed', String(model.pinned));
      label(pin, model.pinned ? L`Tirar dos favoritos` : L`Fixar nos favoritos`);
    }
    if (model.open && !this.metrics) {
      this.metrics = this.host.metricsPill(this.id, model.name);
      this.metrics.classList.add('lv-metrics');
      this.firstLine.append(this.metrics);
    } else if (!model.open && this.metrics) {
      this.metrics.remove();
      this.metrics = null;
    }
  }

  /** The row moved or the pressed button gave way to others: the keyboard stays on this channel. */
  keepFocus(was: HTMLElement): void {
    if (document.activeElement === was && was.checkVisibility()) return;
    const actions = this.openActions.hidden ? this.otherActions : this.openActions;
    (was.checkVisibility() ? was : actions.querySelector('button'))?.focus({ preventScroll: true });
  }

  private showPicture(model: RowModel): void {
    setText(this.initial, (/[\p{L}\p{N}]/u.exec(model.name)?.[0] ?? '?').toUpperCase());
    if (model.avatar === (this.image?.src ?? null) || model.avatar === this.avatar.dataset.failed) return;
    this.image?.remove();
    this.image = null;
    if (!model.avatar) return;
    const image = document.createElement('img');
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.alt = L`Foto de ${model.name}`;
    image.addEventListener('error', () => {
      this.avatar.dataset.failed = model.avatar!;
      image.remove();
      if (this.image === image) this.image = null;
    });
    image.src = model.avatar;
    this.image = image;
    this.avatar.append(image);
  }
}

/** A titled part of the list: open, live now, off. */
class ChannelGroup {
  readonly list = h('ul', 'lv-list');
  readonly title = h('h3', 'lv-group-title');
  readonly root: HTMLElement;

  constructor(cards: boolean, ...actions: HTMLElement[]) {
    this.list.classList.toggle('lv-list--cards', cards);
    this.root = h('div', 'lv-group', h('div', 'lv-group-head', this.title, h('div', 'lv-group-actions', ...actions)), this.list);
  }

  /** Moves only what is out of place. */
  set(title: string, rows: ChannelRow[]): void {
    setText(this.title, title);
    let cursor = this.list.firstElementChild;
    for (const { root } of rows) {
      if (root === cursor) {
        cursor = cursor.nextElementSibling;
        continue;
      }
      this.list.insertBefore(root, cursor);
    }
    while (cursor) {
      const next = cursor.nextElementSibling;
      cursor.remove();
      cursor = next;
    }
  }
}

function segments(name: string, ...buttons: HTMLButtonElement[]): HTMLElement {
  const el = h('div', 'view-seg', ...buttons);
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', name);
  return el;
}

function switchInput(change: (input: HTMLInputElement) => void): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.className = 'switch';
  input.setAttribute('role', 'switch');
  input.addEventListener('change', () => change(input));
  return input;
}

const switchRow = (input: HTMLInputElement, ...text: Array<string | HTMLElement>): HTMLElement =>
  h('label', 'lv-switch', input, h('span', '', ...text));

/** One account: how many streams it keeps open and its own logins. */
class AccountRow {
  readonly root = h('div', 'lv-account');
  private readonly name = h('strong', '');
  private readonly games = h('span', 'lv-note');
  private readonly count = document.createElement('select');
  private readonly open = h('span', 'lv-note');
  private readonly logins: Record<LivePlatform, HTMLButtonElement>;
  private readonly bonuses: Record<LivePlatform, HTMLButtonElement[]>;
  private readonly bonusNotes: Record<LivePlatform, HTMLElement> = { twitch: h('span', 'lv-note'), kick: h('span', 'lv-note') };
  private readonly last = h('span', 'lv-note');
  private readonly bonusBox = h('div', 'lv-account-bonus');
  private readonly offNote = h('p', 'lv-note');
  private redeem: LiveRedeemChoice = { twitch: [], kick: [] };
  private main = false;

  constructor(
    private readonly id: string,
    { api, run }: LivesViewHost,
  ) {
    const login = (platform: LivePlatform): HTMLButtonElement => {
      const el = button('', 'btn btn-secondary btn-sm lv-login', () =>
        run(id === ISOLATED ? api.livesOpenLogin(platform) : api.livesOpenLogin(platform, id), L`Erro ao abrir o login.`),
      );
      el.append(h('i', 'lv-dot'), h('span', ''));
      return el;
    };
    this.logins = { twitch: login('twitch'), kick: login('kick') };
    this.count.className = 'input lv-limit';
    this.count.addEventListener('change', () => {
      const count = Number(this.count.value);
      run(this.main ? api.livesSetMaxOpenStreams(count) : api.livesSetAccount(this.id, count));
    });
    const chips = (platform: LivePlatform): HTMLButtonElement[] =>
      BONUS_COSTS[platform].map(([bonus, cost]) => {
        const el = button(`${bonusName(bonus)} · ${num(cost)}`, 'lv-chip', () => {
          const chosen = this.redeem[platform];
          run(api.livesSetRedeem(this.id, platform, chosen.includes(bonus) ? chosen.filter((one) => one !== bonus) : [...chosen, bonus]));
        });
        el.title = L`1 hora de bônus no PokeIdle por ${num(cost)} pontos do canal`;
        return el;
      });
    this.bonuses = { twitch: chips('twitch'), kick: chips('kick') };
    const lines = PLATFORMS.map((platform) => {
      const line = h('div', 'lv-redeem', h('span', 'lv-note', L`Resgatar na ${platformName(platform)}`), h('div', 'lv-inline', ...this.bonuses[platform]), this.bonusNotes[platform]);
      line.setAttribute('role', 'group');
      line.setAttribute('aria-label', L`Resgatar na ${platformName(platform)}`);
      return line;
    });
    this.bonusBox.append(...lines, this.last);
    this.offNote.textContent = L`Escolha quantas lives esta conta mantém abertas para ligar os resgates.`;
    this.root.append(
      h('div', 'lv-account-head', h('div', 'lv-account-who', this.name, this.games), h('label', 'lv-inline', h('span', 'lv-note', L`Manter abertas`), this.count), h('div', 'lv-inline', this.logins.twitch, this.logins.kick), this.open),
      this.bonusBox,
      this.offNote,
    );
  }

  update(account: LiveAccountState, name: string, games: string, mainLimit: number): void {
    setText(this.name, name);
    setText(this.games, account.main ? L`Conta principal` : games);
    this.main = account.main;
    const choices = account.main ? PER_ACCOUNT.slice(1) : PER_ACCOUNT;
    if (this.count.options.length !== choices.length) {
      this.count.replaceChildren(...choices.map((n) => new Option(n === 0 ? L`Nenhuma` : n === 1 ? L`1 live` : L`${n} lives`, String(n))));
    }
    label(this.count, L`Lives de ${name}`);
    if (document.activeElement !== this.count || this.count.value === '') this.count.value = String(account.main ? mainLimit : account.max);
    for (const platform of PLATFORMS) {
      const on = account.auth[platform] === 'authenticated';
      this.logins[platform].hidden = account.max === 0;
      this.logins[platform].classList.toggle('is-on', on);
      setText(this.logins[platform].lastElementChild as HTMLElement, on ? L`${platformName(platform)} conectada` : L`Entrar na ${platformName(platform)}`);
    }
    this.redeem = account.redeem;
    const off = account.max === 0;
    this.bonusBox.hidden = off;
    this.offNote.hidden = !off;
    for (const platform of PLATFORMS) {
      this.bonuses[platform].forEach((el, i) => {
        el.setAttribute('aria-pressed', String(account.redeem[platform].includes(BONUS_COSTS[platform][i][0])));
        el.disabled = off;
      });
      const note = off ? null : account.redeemNotes[platform];
      setText(this.bonusNotes[platform], note?.text ?? '');
      this.bonusNotes[platform].classList.toggle('is-warn', note?.problem === true);
    }
    const last = account.lastRedemption;
    this.last.hidden = !last;
    setText(this.last, last ? L`Último: ${bonusName(last.bonus)} em ${redemptionPlace(last)}, ${redemptionTime(last.at)}` : '');
    setText(this.open, account.max === 0 ? '' : account.open === 1 ? L`1 aberta` : L`${account.open} abertas`);
  }
}

/** Everything on the page, built once per language and then only updated. */
class LivesPage {
  readonly root = h('div', 'lv-inner');
  private readonly rows = new Map<string, ChannelRow>();
  private readonly summary = h('p', 'lv-note');
  private readonly logins: Record<LivePlatform, HTMLButtonElement>;
  private readonly load: HTMLButtonElement;
  private readonly back: HTMLButtonElement;
  private readonly modes: Record<LiveLayoutMode, HTMLButtonElement>;
  private readonly checks: HTMLButtonElement[];
  private readonly checkNow: HTMLButtonElement;
  private readonly checkedAt = h('span', 'lv-note');
  private readonly claim: HTMLInputElement;
  private readonly onStart: HTMLInputElement;
  private readonly limit = document.createElement('select');
  private readonly limitNote: HTMLElement;
  private readonly waiting = h('p', 'lv-event is-warn');
  private readonly lastSwitch = h('p', 'lv-event');
  private readonly eco: HTMLInputElement;
  private readonly lowQuality: HTMLInputElement;
  private readonly session = document.createElement('select');
  private readonly games = h('div', 'lv-games');
  private readonly accounts = h('div', 'lv-accounts');
  private readonly accountsNote = h('p', 'lv-note');
  private readonly accountTabs = h('div', 'pn-seg');
  private accountTabsSignature = '';
  private account: string | null = null;
  private readonly autoBox = h('details', 'lv-card lv-auto') as HTMLDetailsElement;
  private readonly autoState = h('span', 'lv-note');
  private readonly accountRows = new Map<string, AccountRow>();
  private readonly openAs = document.createElement('select');
  private openAsSignature = '';
  private gamesSignature = '';
  private sessionSignature = '';
  private readonly refresh: HTMLButtonElement;
  private readonly refreshedAt = h('span', 'lv-note');
  private readonly resume: HTMLButtonElement;
  private readonly open: ChannelGroup;
  private readonly live = new ChannelGroup(false);
  private readonly off: ChannelGroup;
  private readonly offToggle: HTMLButtonElement;
  private offShown = false;
  private readonly empty = h('div', 'lv-empty');
  private emptySignature = '';
  private readonly activity = new LiveActivityPanel();
  private state!: ViewerStateSnapshot;

  constructor(private readonly host: LivesViewHost) {
    host.openAs = () => (this.openAs.hidden ? undefined : this.openAs.value);
    const { api, run } = host;
    const login = (platform: LivePlatform): HTMLButtonElement => {
      const el = button('', 'btn btn-secondary btn-sm lv-login', () => run(api.livesOpenLogin(platform), L`Erro ao abrir o login.`));
      el.append(h('i', 'lv-dot'), h('span', ''));
      return el;
    };
    this.logins = { twitch: login('twitch'), kick: login('kick') };
    this.load = button(
      L`Carregar lives online`,
      'btn btn-primary',
      host.loadOnline,
      L`Busca quem está ao vivo entre os parceiros dos jogos e abre até o limite escolhido`,
    );
    this.back = button(L`Voltar aos vídeos`, 'btn btn-secondary', () => run(api.livesSetCatalogOpen(false)));

    const mode = (value: LiveLayoutMode, text: string, title: string): HTMLButtonElement =>
      button(text, 'view-seg-btn', () => run(api.livesSetLayout(value)), title);
    this.modes = {
      hidden: mode('hidden', L`Sem vídeo`, L`As lives tocam em segundo plano, sem aparecer`),
      mini: mode('mini', L`No cantinho`, L`Vídeos pequenos no canto da tela`),
      grid: mode('grid', L`Em grade`, L`Vídeos grandes lado a lado`),
    };

    this.checks = CHECK_CHOICES.map((minutes) =>
      button(minutes === 0 ? L`Desligado` : L`${minutes} min`, 'view-seg-btn', () => run(api.livesSetCheckMinutes(minutes))),
    );
    this.checkNow = button(L`Conferir agora`, 'lv-link', () => run(api.livesCheckNow()));
    this.claim = switchInput((input) => run(api.livesSetAutoClaim(input.checked)));
    this.onStart = switchInput((input) => run(api.livesSetOpenOnStart(input.checked)));
    this.eco = switchInput(() => run(api.livesToggleEco()));
    this.lowQuality = switchInput(() => run(api.livesToggleLowQuality()));

    this.limitNote = h('span', 'lv-note', L`A Twitch só conta pontos em ${TWITCH_AT_ONCE} lives por vez.`);
    this.limit.className = 'input lv-limit';
    this.limit.setAttribute('aria-label', L`Lives ao mesmo tempo`);
    this.limit.append(...LIMIT_CHOICES.map((n) => new Option(String(n), String(n))));
    this.limit.addEventListener('change', () => run(api.livesSetMaxOpenStreams(Number(this.limit.value))));
    this.session.className = 'input';
    this.session.setAttribute('aria-label', L`Conta usada nas lives`);
    this.session.addEventListener('change', () =>
      run(api.livesSetSessionProfile(this.session.value === ISOLATED ? null : this.session.value), L`Erro ao trocar a sessão das lives.`),
    );

    this.refresh = button(L`Atualizar lista`, 'btn btn-secondary btn-sm', () => run(api.livesDiscover(true), L`Erro ao atualizar lista de lives.`));
    this.resume = button('', 'btn btn-secondary', () => run(api.livesRestoreHibernated()));
    this.open = new ChannelGroup(
      true,
      button(L`Silenciar todas`, 'btn btn-secondary btn-sm', () => run(api.livesMuteAll())),
      button(
        L`Pausar todas`,
        'btn btn-secondary btn-sm',
        () => run(api.livesHibernateAll()),
        L`Fecha as lives e guarda quais eram, para reabrir com um clique. Pausadas não ganham pontos.`,
      ),
      button(L`Fechar todas`, 'btn btn-secondary btn-sm', () => run(api.livesCloseAll())),
    );
    this.offToggle = button('', 'btn btn-secondary btn-sm', () => {
      this.offShown = !this.offShown;
      this.renderChannels(this.state, this.refresh.disabled);
    });
    this.off = new ChannelGroup(false, this.offToggle);
    this.off.list.id = 'lives-off-list';
    this.offToggle.setAttribute('aria-controls', this.off.list.id);
    for (const line of [this.waiting, this.lastSwitch]) line.setAttribute('role', 'status');

    this.root.append(
      h('header', 'lv-head', h('div', '', h('h1', 'lv-h1', L`Lives`), this.summary), h('div', 'lv-logins', this.logins.twitch, this.logins.kick)),
      h(
        'div',
        'lv-tools',
        this.load,
        this.back,
        this.addForm(),
        h('div', 'lv-mode', h('span', 'lv-note', L`Vídeo na tela`), segments(L`Vídeo na tela`, this.modes.hidden, this.modes.mini, this.modes.grid)),
      ),
      this.waiting,
      this.lastSwitch,
      h(
        'div',
        'lv-cols',
        h(
          'div',
          'lv-main',
          h(
            'section',
            'lv-card lv-channels',
            h('div', 'lv-card-head', h('h2', 'lv-title', L`Canais`), h('div', 'lv-inline', this.refreshedAt, this.refresh)),
            this.resume,
            this.open.root,
            this.live.root,
            this.off.root,
            this.empty,
          ),
          this.accountsCard(),
          this.automation(),
        ),
        this.activity.root,
      ),
    );
  }

  private automation(): HTMLElement {
    const check = L`Conferir e trocar a live que acabar`;
    const group = (title: string, ...rows: Array<HTMLElement | null>): HTMLElement => h('div', 'lv-option', h('h3', 'lv-group-title', title), ...rows);
    this.autoBox.append(
      h('summary', '', h('span', 'lv-title', L`Automático e opções`), this.autoState),
      h(
        'div',
        'lv-options',
        group(L`O que o hub faz sozinho`, switchRow(this.claim, L`Pegar o baú da Twitch e a recompensa diária da Kick`), switchRow(this.onStart, L`Abrir as lives ao iniciar o app`)),
        group(check, segments(check, ...this.checks), h('span', 'lv-inline', this.checkedAt, this.checkNow)),
        group(L`Economia`, switchRow(this.eco, L`Modo Eco: sem chat nem emotes enquanto a live não está aberta na tela`), switchRow(this.lowQuality, L`Vídeo na menor qualidade (160p), para gastar menos`)),
        group(L`Limite`, h('label', 'lv-inline', L`Lives ao mesmo tempo`, this.limit), this.limitNote),
        group(L`Conta usada nas lives`, this.session, h('span', 'lv-note', L`As lives usam o login da Twitch e da Kick guardado nesta conta.`)),
        h(
          'div',
          'lv-option lv-games-field',
          h(
            'div',
            'lv-inline',
            h('h3', 'lv-group-title', L`De quais jogos carregar lives`),
            button(L`Todos`, 'lv-link', () => this.setGames((enabled) => this.state.lives.supportedGameIds.forEach((id) => enabled.add(id)))),
            button(L`Nenhum`, 'lv-link', () => this.setGames((enabled) => enabled.clear())),
          ),
          this.games,
        ),
      ),
    );
    return this.autoBox;
  }

  private accountsCard(): HTMLElement {
    this.accountTabs.setAttribute('role', 'group');
    this.accountTabs.setAttribute('aria-label', L`Conta`);
    return h(
      'section',
      'lv-card',
      h('div', 'lv-card-head', h('h2', 'lv-title', L`Lives e resgates por conta`), this.accountsNote),
      this.accountTabs,
      this.accounts,
      howItWorks(
        L`Cada conta usa o próprio login da Twitch e da Kick, e um canal nunca abre em duas contas ao mesmo tempo. Escolha quantas lives cada uma mantém abertas.`,
        L`Resgatar troca os pontos do canal por 1 hora de bônus no PokeIdle, e as horas somam. Com mais de um marcado na mesma plataforma, eles se revezam em cada canal. A Twitch ou a Kick precisa estar vinculada na sua ficha do jogo. O hub nunca usa Bits nem dinheiro.`,
        L`Na Kick os pontos caem sozinhos e não existe baú. Não precisa seguir o canal: basta assistir com a conta conectada.`,
      ),
      h('p', 'lv-note is-warn', L`A Twitch pune audiência falsa. Usar mais de uma conta sua é por sua conta e risco.`),
    );
  }

  /** One account at a time; the others stay one touch away, with how many streams each one has. */
  private showAccount(state: ViewerStateSnapshot): void {
    const { accounts } = state.lives;
    if (!accounts.some(({ id }) => id === this.account)) this.account = (accounts.find(({ main }) => main) ?? accounts[0])?.id ?? null;
    const tabs = accounts.map(({ id, open, max }) => [id, accountName(state, id), max === 0 ? '' : `${open}/${max}`]);
    const signature = JSON.stringify([tabs, this.account]);
    for (const [id, row] of this.accountRows) row.root.hidden = id !== this.account;
    if (signature === this.accountTabsSignature) return;
    this.accountTabsSignature = signature;
    const focused = this.accountTabs.contains(document.activeElement);
    this.accountTabs.hidden = accounts.length < 2;
    this.accountTabs.replaceChildren(
      ...tabs.map(([id, name, count]) => {
        const tab = button(name, '', () => {
          this.account = id;
          this.showAccount(this.state);
        });
        if (count) tab.append(h('span', 'lv-tab-count', count));
        tab.setAttribute('aria-pressed', String(id === this.account));
        return tab;
      }),
    );
    if (focused) this.accountTabs.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  private renderAccounts(state: ViewerStateSnapshot): void {
    const { lives } = state;
    const ids = new Set(lives.accounts.map(({ id }) => id));
    for (const [id, row] of this.accountRows) {
      if (ids.has(id)) continue;
      row.root.remove();
      this.accountRows.delete(id);
    }
    for (const account of lives.accounts) {
      let row = this.accountRows.get(account.id);
      if (!row) {
        row = new AccountRow(account.id, this.host);
        this.accountRows.set(account.id, row);
      }
      if (this.accounts.children[lives.accounts.indexOf(account)] !== row.root) this.accounts.insertBefore(row.root, this.accounts.children[lives.accounts.indexOf(account)] ?? null);
      const games = state.config.games.filter((game) => game.profileIds.includes(account.id)).map((game) => game.name);
      row.update(account, accountName(state, account.id), games.join(', '), lives.maxOpenStreams);
    }
    this.showAccount(state);
    const on = lives.accounts.filter(({ max }) => max > 0);
    const total = on.reduce((sum, { max }) => sum + max, 0);
    const memory = Math.min(total, LIVES_AT_ONCE) * GB_PER_LIVE;
    const gb = memory.toLocaleString(lang(), { maximumFractionDigits: 1 });
    const twitchNote = on.some(({ max }) => max > 2) ? ` ${L`A Twitch só conta pontos em ${TWITCH_AT_ONCE} lives por vez em cada conta.`}` : '';
    setText(this.accountsNote, (memory > HEAVY_GB ? L`Total escolhido: ${total}, cerca de ${gb} GB de memória. É bastante: o PC pode ficar lento.` : L`Total escolhido: ${total}, cerca de ${gb} GB de memória.`) + twitchNote);
    this.accountsNote.classList.toggle('is-warn', memory > HEAVY_GB);

    this.openAs.hidden = on.length < 2;
    const options = on.map(({ id }) => [id, L`Abrir em ${accountName(state, id)}`]);
    const signature = JSON.stringify(options);
    if (signature === this.openAsSignature) return;
    this.openAsSignature = signature;
    const picked = this.openAs.value;
    this.openAs.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
    if (on.some(({ id }) => id === picked)) this.openAs.value = picked;
  }

  private setGames(change: (enabled: Set<string>) => void): void {
    const { supportedGameIds, enabledGameIds } = this.state.lives;
    const enabled = new Set(enabledGameIds);
    change(enabled);
    const next = supportedGameIds.filter((id) => enabled.has(id));
    this.host.run(this.host.api.livesSetEnabledGames(next.length === supportedGameIds.length ? null : next));
  }

  private addForm(): HTMLElement {
    const platform = document.createElement('select');
    platform.className = 'input';
    platform.setAttribute('aria-label', L`Plataforma do canal`);
    platform.append(...PLATFORMS.map((value) => new Option(platformName(value), value)));
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'input';
    input.autocomplete = 'off';
    input.placeholder = L`Nome do canal ou link`;
    input.setAttribute('aria-label', L`Nome do canal ou link`);
    const submit = h('button', 'btn btn-secondary', L`Abrir canal`) as HTMLButtonElement;
    submit.type = 'submit';
    this.openAs.className = 'input';
    this.openAs.setAttribute('aria-label', L`Conta que abre o canal`);
    const form = h('form', 'lv-add', platform, input, this.openAs, submit) as HTMLFormElement;
    form.noValidate = true;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) {
        input.focus();
        this.host.run(Promise.reject(new Error()), L`Escreva o nome do canal ou cole o link.`);
        return;
      }
      this.host.run(
        this.host.api.livesOpenChannel(text, platform.value as LivePlatform, false, this.host.openAs?.()).then(() => (input.value = '')),
        L`Canal inválido. Informe o nome ou link da Twitch/Kick.`,
      );
    });
    return form;
  }

  render(state: ViewerStateSnapshot, searching: boolean): void {
    this.state = state;
    const { lives } = state;
    const liveNow = lives.discoveredChannels.filter((channel) => channel.live === true).length;
    const openCount = lives.openChannelIds.length;
    const waiting = liveNow === 0 && lives.sources.some((source) => source.gameId === 'pokeidle' && source.status === 'waiting-game');
    setText(
      this.summary,
      openCount === 0 && liveNow === 0
        ? L`Assista aos parceiros dos seus jogos e junte pontos para os bônus`
        : waiting
          ? L`Abertas: ${openCount}. Esperando o PokeIdle mandar a lista de canais.`
          : L`Abertas: ${openCount}. Canais ao vivo: ${liveNow}.`,
    );
    for (const platform of PLATFORMS) {
      const on = lives.auth[platform] === 'authenticated';
      this.logins[platform].classList.toggle('is-on', on);
      setText(
        this.logins[platform].lastElementChild as HTMLElement,
        on ? L`${platformName(platform)} conectada` : L`Entrar na ${platformName(platform)}`,
      );
    }
    this.load.disabled = searching;
    setText(this.load, searching ? L`Buscando lives...` : L`Carregar lives online`);
    this.back.hidden = !(lives.catalogOpen && openCount > 0 && lives.layoutMode !== 'hidden');
    for (const [value, btn] of Object.entries(this.modes)) btn.setAttribute('aria-pressed', String(lives.layoutMode === value));
    this.renderAutomation(lives);
    this.renderOptions(state);
    this.renderAccounts(state);
    this.renderChannels(state, searching);
    this.activity.render(state);
  }

  private renderAutomation(lives: LivesSnapshot): void {
    const { check, checkMinutes } = lives;
    this.checks.forEach((btn, i) => btn.setAttribute('aria-pressed', String(CHECK_CHOICES[i] === checkMinutes)));
    setText(this.checkedAt, check.running ? L`Conferindo...` : check.at ? L`Conferido às ${clock(check.at)}` : L`Ainda não conferido`);
    this.checkNow.disabled = check.running || lives.openChannelIds.length === 0;
    this.claim.checked = lives.autoClaimChests;
    this.onStart.checked = lives.openOnStart;
    const limit = String(LIMIT_CHOICES.find((n) => n >= lives.maxOpenStreams) ?? 12);
    if (this.limit.value !== limit) this.limit.value = limit;
    setText(
      this.autoState,
      [checkMinutes > 0 ? L`confere a cada ${checkMinutes} min` : L`não troca sozinho`, lives.autoClaimChests ? L`pega os baús` : L`não pega os baús`, lives.openOnStart ? L`abre com o app` : ''].filter(Boolean).join(' · '),
    );
    this.limitNote.hidden = lives.openChannelIds.filter((id) => id.startsWith('twitch:')).length <= TWITCH_AT_ONCE;

    const names = check.waiting.map((id) => lives.panels[id]?.name ?? id).join(', ');
    const waiting = check.offline
      ? L`A Twitch e a Kick não responderam na última conferência. Nada foi trocado.`
      : names
        ? [L`A live de ${names} acabou e nenhuma outra está ao vivo agora.`, checkMinutes > 0 ? L`Confiro de novo em ${checkMinutes} min.` : ''].join(' ').trim()
        : '';
    setText(this.waiting, waiting);
    this.waiting.hidden = waiting === '';
    const last = check.lastSwitch;
    setText(this.lastSwitch, last ? L`A live de ${last.fromName} acabou às ${clock(last.at)}. Abri ${last.toName}.` : '');
    this.lastSwitch.hidden = !last;
  }

  private renderOptions(state: ViewerStateSnapshot): void {
    const { lives } = state;
    this.eco.checked = lives.ecoMode;
    this.lowQuality.checked = lives.lowQualityTwitch;

    const options = [...state.config.profiles.map((p) => [p.id, p.label]), [ISOLATED, L`Separada dos jogos`]];
    const sessionSignature = JSON.stringify(options);
    if (sessionSignature !== this.sessionSignature) {
      this.sessionSignature = sessionSignature;
      this.session.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
    }
    const session = lives.sessionProfileId ?? ISOLATED;
    if (this.session.value !== session) this.session.value = session;

    const enabled = new Set(lives.enabledGameIds);
    const games = lives.supportedGameIds.map((id) => [id, gameName(state.config.games, id), sourceNote(lives, id)]);
    const gamesSignature = JSON.stringify(games);
    if (gamesSignature !== this.gamesSignature) {
      this.gamesSignature = gamesSignature;
      const focused = this.games.contains(document.activeElement) ? (document.activeElement as HTMLInputElement).value : null;
      this.games.replaceChildren(
        ...games.map(([id, name, note]) => {
          const input = switchInput(({ checked }) => this.setGames((set) => (checked ? set.add(id) : set.delete(id))));
          input.value = id;
          return switchRow(input, name, h('span', 'lv-note', note));
        }),
      );
      if (focused) this.games.querySelector<HTMLInputElement>(`input[value="${focused}"]`)?.focus({ preventScroll: true });
    }
    for (const input of this.games.querySelectorAll('input')) input.checked = enabled.has(input.value);
  }

  private renderChannels(state: ViewerStateSnapshot, searching: boolean): void {
    const { lives } = state;
    const focused = document.activeElement as HTMLElement | null;
    const focusedRow = [...this.rows.values()].find(({ root }) => root.contains(focused));
    this.refresh.disabled = searching;
    setText(this.refreshedAt, lives.lastDiscoveredAt ? L`Lista das ${clock(lives.lastDiscoveredAt)}` : '');
    this.resume.hidden = !(lives.hibernatedCount > 0 && lives.openChannelIds.length === 0);
    setText(this.resume, lives.hibernatedCount === 1 ? L`Reabrir a live pausada` : L`Reabrir as ${lives.hibernatedCount} lives pausadas`);

    const known = new Map(lives.discoveredChannels.map((channel) => [channel.id, channel]));
    const isOpen = new Set(lives.openChannelIds);
    const rank = (a: LiveChannel, b: LiveChannel): number =>
      Number(b.pinned) - Number(a.pinned) ||
      (lives.points[b.id] ?? 0) - (lives.points[a.id] ?? 0) ||
      (b.viewers ?? 0) - (a.viewers ?? 0) ||
      a.name.localeCompare(b.name);
    const others = lives.discoveredChannels.filter((channel) => !isOpen.has(channel.id)).sort(rank);
    const day = lives.activity.days[lastDays(new Date(), 1)[0]];
    const rowsOf = (channels: Array<{ id: string }>): ChannelRow[] =>
      channels.map(({ id }) => {
        let row = this.rows.get(id);
        if (!row) this.rows.set(id, (row = new ChannelRow(id, this.host)));
        row.update(rowModel(state, id, known.get(id), lives.panels[id], day));
        return row;
      });

    const order = (id: string): number => lives.accounts.findIndex((account) => account.id === lives.panels[id].accountId);
    const open = lives.openChannelIds.filter((id) => lives.panels[id]).sort((a, b) => order(a) - order(b)).map((id) => ({ id }));
    const live = others.filter((channel) => channel.live === true);
    const off = others.filter((channel) => channel.live !== true);
    const onlyOff = open.length + live.length === 0;
    this.open.root.hidden = open.length === 0;
    this.open.set(L`Abertas (${open.length})`, rowsOf(open));
    this.live.root.hidden = live.length === 0;
    this.live.set(L`Ao vivo agora (${live.length})`, rowsOf(live));
    const offShown = this.offShown || onlyOff;
    this.off.root.hidden = off.length === 0;
    this.offToggle.hidden = onlyOff;
    setText(this.offToggle, offShown ? L`Esconder` : L`Mostrar`);
    this.offToggle.setAttribute('aria-expanded', String(offShown));
    this.off.list.hidden = !offShown;
    this.off.set(L`Fora do ar (${off.length})`, offShown ? rowsOf(off) : []);
    if (focused) focusedRow?.keepFocus(focused);
    for (const id of this.rows.keys()) if (!isOpen.has(id) && !known.has(id)) this.rows.delete(id);

    this.renderEmpty(lives, open.length + others.length === 0);
  }

  /** First use: what each game still needs before its partners show up. */
  private renderEmpty(lives: LivesSnapshot, empty: boolean): void {
    this.empty.hidden = !empty;
    if (!empty) return;
    const notes = lives.sources.filter((source) => source.message).map((source) => [source.gameName, source.message!]);
    const signature = JSON.stringify(notes);
    if (signature === this.emptySignature) return;
    this.emptySignature = signature;
    this.empty.replaceChildren(
      h('strong', '', L`Nenhum canal na lista ainda`),
      h('p', 'lv-note', L`Clique em "Carregar lives online" para buscar os parceiros dos seus jogos, ou abra um canal pelo nome.`),
      ...notes.map(([name, note]) => h('p', 'lv-note', h('strong', '', name), ` ${note}`)),
    );
  }
}

function accountName(state: ViewerStateSnapshot, id: string): string {
  return id === ISOLATED ? L`Separada dos jogos` : (state.config.profiles.find((profile) => profile.id === id)?.label ?? id);
}

function gameName(games: readonly GameConfig[], id: string): string {
  return games.find((game) => game.id === id)?.name ?? id;
}

function sourceNote(lives: LivesSnapshot, gameId: string): string {
  const source = lives.sources.find((s) => s.gameId === gameId);
  if (!source) return '';
  return source.status === 'ok' ? L`${source.liveCount} ao vivo de ${source.totalCount}` : source.message ?? '';
}

function rowModel(
  state: ViewerStateSnapshot,
  id: string,
  channel: LiveChannel | undefined,
  panel: LivePanelRuntimeState | undefined,
  day: LiveDay | undefined,
): RowModel {
  const { lives } = state;
  const source = (panel ?? channel)!;
  const live = panel?.live ?? channel?.live ?? null;
  const status: ReturnType<typeof panelStatus> = panel
    ? panelStatus(panel, lives)
    : live === true
      ? { text: L`Ao vivo`, tone: 'ok' }
      : { text: live === false ? L`Fora do ar` : L`Sem informação`, tone: 'neutral' };
  const games = (channel ?? panel)!.gameIds.map((gameId) => (gameId === 'manual' ? L`Adicionado por você` : gameName(state.config.games, gameId)));
  const viewers = live === true && channel?.viewers !== undefined ? L`${num(channel.viewers)} assistindo` : null;
  const points = panel?.points ?? lives.points[id];
  const gained = day?.points[id] ?? 0;
  const chests = day?.chests[id] ?? 0;
  const claimed = chests === 0 ? null : source.platform === 'kick' ? L`recompensa diária` : chests === 1 ? L`1 baú` : L`${num(chests)} baús`;
  return {
    id,
    name: source.name,
    platform: source.platform,
    avatar: lives.avatars[id] ?? null,
    open: panel !== undefined,
    muted: panel?.isMuted ?? true,
    pinned: source.pinned,
    live: live === true,
    status: status.text,
    tone: status.tone,
    hint: status.hint ?? '',
    facts: [panel && lives.accounts.filter(({ max }) => max > 0).length > 1 ? accountName(state, panel.accountId) : null, viewers, ...games].filter(Boolean).join(' · '),
    points: points === undefined || points === null ? '' : L`${formatCompactNumber(points)} pontos`,
    today: [gained > 0 ? L`+${num(gained)} hoje` : null, claimed].filter(Boolean).join(' · '),
  };
}

/** The page gives way to the videos in the grid and to a stream opened on the whole screen. */
export function livesPageShown(state: ViewerStateSnapshot): boolean {
  const { openChannelIds, catalogOpen, focusedChannelId, layoutMode } = state.lives;
  return openChannelIds.length === 0 || catalogOpen || (focusedChannelId === null && layoutMode !== 'grid');
}

/** The streams screen: what is open, who is live, the automation and what it all earned. */
export class LivesView {
  private page: LivesPage | null = null;
  private language = '';
  private searching = false;
  private state: ViewerStateSnapshot | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: LivesViewHost,
  ) {}

  setSearching(searching: boolean): void {
    if (searching === this.searching) return;
    this.searching = searching;
    if (this.state) this.render(this.state);
  }

  render(state: ViewerStateSnapshot): void {
    this.state = state;
    const shown = state.activeSection === 'lives' && !state.modalOpen && livesPageShown(state);
    this.root.classList.toggle('hidden', !shown);
    if (!shown) return;
    const language = lang();
    if (!this.page || this.language !== language) {
      this.language = language;
      this.page = new LivesPage(this.host);
      this.root.replaceChildren(this.page.root);
    }
    // In the corner the videos sit over the page: it gets room to scroll past them.
    const { panelRects, catalogOpen } = state.lives;
    const top = catalogOpen || panelRects.length === 0 ? null : Math.min(...panelRects.map((rect) => rect.y));
    this.root.style.setProperty('--lv-covered', top === null ? '0px' : `${Math.max(0, window.innerHeight - top)}px`);
    this.page.render(state, this.searching);
  }
}
