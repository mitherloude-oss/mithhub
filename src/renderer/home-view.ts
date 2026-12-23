import type { HistoryMetric } from '../shared/history.js';
import type { Happening } from '../shared/happenings.js';
import type { HubAlert } from '../shared/hub-alerts.js';
import type { IdleViewerApi } from '../shared/ipc.js';
import type { GameConfig, ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import { describeAccount, describeGame } from './account-line.js';
import { button, h, profileLabel } from './eco-views.js';
import { compactNumber, formatDay, formatNumber } from './format.js';
import { compareToday, daySeries, HOME_DAYS, lastDays, type DaySeries } from './home-math.js';
import { icon } from './icons.js';
import { L } from './messages.js';
import { hoursText } from './profile-view.js';
import { homeFacts, todoToday } from './valor-facts.js';

/** Longer than the entrance movement; the class goes away after it, so data updates never replay it. */
const ENTRANCE_MS = 900;
const SVG = 'http://www.w3.org/2000/svg';
const RING_RADIUS = 44;
const TODAY = HOME_DAYS - 1;

const lang = (): string => document.documentElement.lang || 'pt-BR';

function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function setAttr(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

/** What each game can show per day. A game without its own reading still has the hours. */
function metricsOf(game: GameConfig): HistoryMetric[] {
  if (game.id === 'pokeidle') return ['trainerXp', 'shiniesCaught', 'rareDrops', 'gold', 'playedMs'];
  if (game.id === 'valoridle') return ['heroXp', 'playedMs'];
  return ['playedMs'];
}

function metricTexts(metric: HistoryMetric): { tab: string; caption: string; unit: string } {
  switch (metric) {
    case 'shiniesCaught':
      return { tab: L`Shinies`, caption: L`Shinies capturados por dia`, unit: 'shinies' };
    case 'rareDrops':
      return { tab: L`Drops raros`, caption: L`Drops raros por dia`, unit: L`drops raros` };
    case 'gold':
      return { tab: L`Ouro`, caption: L`Ouro bruto por dia`, unit: L`ouro bruto` };
    case 'playedMs':
      return { tab: L`Horas`, caption: L`Horas jogadas por dia`, unit: L`jogadas` };
    case 'heroXp':
      return { tab: 'XP', caption: L`XP do herói mais forte por dia`, unit: 'XP' };
    default:
      return { tab: 'XP', caption: L`XP do treinador por dia`, unit: 'XP' };
  }
}

function amount(metric: HistoryMetric, value: number): string {
  if (metric === 'playedMs') return hoursText(value);
  if (value >= 1000) return compactNumber(value, lang());
  // Only means have a fraction, and "1,3 shinies" says more than "1".
  return formatNumber(value, lang(), value < 100 ? 1 : 0);
}

const shortDay = (day: string): string => formatDay(day, lang(), 'short');
const longDay = (day: string): string => formatDay(day, lang(), 'long');

const shinyCount = (n: number): string => (n === 1 ? L`1 shiny hoje` : L`${n} shinies hoje`);

interface DayDetail {
  title: string;
  value: string;
  rows: Array<[string, string]>;
}

interface SectionHost {
  open(gameId: string, profileId: ProfileId | null): void;
  showDay(anchor: HTMLElement, detail: DayDetail): void;
  hideDay(): void;
  /** Another measure was picked: keep it and draw again with the state at hand. */
  choose(gameId: string, metric: HistoryMetric): void;
}

interface AccountRow {
  root: HTMLElement;
  name: HTMLElement;
  goal: HTMLElement;
  status: HTMLElement;
  statusText: HTMLElement;
  rate: HTMLElement;
  today: HTMLElement;
}

/**
 * One game of the home screen. Built once and then updated in place: the state arrives several
 * times a minute, and nothing may move under the pointer or lose the keyboard focus.
 */
class GameSection {
  readonly root: HTMLElement;
  private readonly metrics: HistoryMetric[];
  private readonly name = h('h3');
  private readonly summary = h('span', 'home-summary');
  private readonly tabs = new Map<HistoryMetric, HTMLButtonElement>();
  private readonly tabsEl = h('div', 'home-tabs');
  private readonly note = h('p', 'home-note');
  private readonly arc: SVGCircleElement;
  private readonly todayEl: HTMLElement;
  private readonly todayValue = h('strong');
  private readonly todayUnit = h('span');
  private readonly percent = h('strong', 'home-percent');
  private readonly average = h('span');
  private readonly second = h('span');
  private readonly running = h('span');
  private readonly caption = h('span', 'home-cap');
  private readonly bars = h('div', 'home-bars');
  private readonly averageLine = h('i', 'home-average');
  private readonly averageLabel = h('span', 'home-average-label');
  private readonly slots: Array<{ root: HTMLElement; bar: HTMLElement; peak: HTMLElement; day: HTMLElement }> = [];
  private readonly rows = new Map<ProfileId, AccountRow>();
  private readonly extra = h('div', 'home-extra hidden');
  private extraSignature = '';
  private details: DayDetail[] = [];
  /** Day under the pointer or the focus, so an update also refreshes its details. */
  private shownDay: number | null = null;

  constructor(
    game: GameConfig,
    private metric: HistoryMetric,
    private readonly host: SectionHost,
  ) {
    this.metrics = metricsOf(game);
    for (const id of this.metrics) {
      const tab = button(metricTexts(id).tab, 'home-tab', () => {
        this.metric = id;
        this.host.choose(game.id, id);
      });
      this.tabs.set(id, tab);
      this.tabsEl.append(tab);
    }
    this.tabsEl.setAttribute('role', 'group');

    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');
    const circle = (className: string): SVGCircleElement => {
      const el = document.createElementNS(SVG, 'circle');
      for (const [name, value] of Object.entries({ class: className, cx: 50, cy: 50, r: RING_RADIUS, pathLength: 100 })) el.setAttribute(name, String(value));
      svg.append(el);
      return el;
    };
    circle('home-ring-track');
    this.arc = circle('home-ring-arc');
    const ring = h('div', 'home-ring', h('div', 'home-ring-text', this.todayValue, this.todayUnit));
    ring.prepend(svg);
    this.todayEl = h(
      'div',
      'home-today',
      h('span', 'home-cap', L`Hoje`),
      h('div', 'home-today-in', ring, h('div', 'home-today-text', this.percent, this.average, this.second, this.running)),
    );

    const days = h('div', 'home-days');
    for (let i = 0; i < HOME_DAYS; i++) {
      const slot = { root: h('div', 'home-slot'), bar: h('i', 'home-bar'), peak: h('span', 'home-peak'), day: h('span') };
      slot.root.append(slot.bar, slot.peak);
      slot.root.tabIndex = i === TODAY ? 0 : -1;
      slot.root.setAttribute('role', 'img');
      for (const event of ['pointerenter', 'focus']) slot.root.addEventListener(event, () => this.showDay(i));
      for (const event of ['pointerleave', 'blur']) slot.root.addEventListener(event, () => this.hideDay());
      slot.root.addEventListener('keydown', (event) => this.moveDay(event, i));
      this.slots.push(slot);
      this.bars.append(slot.root);
      days.append(slot.day);
    }
    this.slots[TODAY].bar.classList.add('home-bar--today');
    this.slots[TODAY].day.className = 'home-day-today';
    this.bars.setAttribute('role', 'group');
    this.bars.append(this.averageLine);
    const chart = h('div', 'home-chart', this.caption, h('div', 'home-plot', this.bars, h('div', 'home-gutter', this.averageLabel), days));

    const accounts = h('div', 'home-accounts', h('div', 'home-accounts-head', h('span', 'home-cap', L`Contas`), h('span', 'home-cap', L`Hoje`)));
    for (const profileId of game.profileIds) {
      const row: AccountRow = {
        root: button('', 'home-account', () => this.host.open(game.id, profileId)),
        name: h('b'),
        goal: h('span', 'home-goal'),
        status: h('span', 'home-status'),
        statusText: h('span'),
        rate: h('span', 'home-rate'),
        today: h('span', 'home-account-today'),
      };
      row.status.append(h('i'), row.statusText);
      row.root.append(h('span', 'home-account-name', row.name, row.goal), row.status, row.rate, row.today);
      this.rows.set(profileId, row);
      accounts.append(row.root);
    }

    this.root = h(
      'article',
      'home-game',
      h(
        'header',
        'home-game-head',
        this.name,
        this.summary,
        this.tabsEl,
        button(L`Abrir`, 'btn btn-secondary btn-sm', () => this.host.open(game.id, null)),
      ),
      h('div', 'home-game-body', this.todayEl, chart, this.note, accounts),
      this.extra,
    );
  }

  /** Returns whether the game has anything recorded. */
  update(state: ViewerStateSnapshot, game: GameConfig, days: readonly string[]): boolean {
    const keys = game.profileIds.map((id) => `${game.id}:${id}`);
    const { metric } = this;
    const texts = metricTexts(metric);
    const series = daySeries(state.history, keys, metric, days);
    const empty = !this.metrics.some((m) => daySeries(state.history, keys, m, days).recorded.includes(true));

    setText(this.name, game.name);
    // A game never opened is one quiet line, after the ones in use.
    const unused = empty && !keys.some((key) => state.panels[key]);
    this.root.classList.toggle('is-unused', unused);
    this.root.classList.toggle('is-empty', empty);
    const hunted = huntedTime(state, keys, days[TODAY]);
    setText(this.summary, unused ? unusedText(game) : [describeGame(state, game), hunted && L`hoje caçou ${hoursText(hunted.hunted)} de ${hoursText(hunted.open)} abertas`].filter(Boolean).join(' · '));
    setText(this.note, empty ? emptyText(game) : '');
    this.tabsEl.classList.toggle('hidden', empty || this.metrics.length < 2);
    setAttr(this.tabsEl, 'aria-label', L`Medida de ${game.name}`);
    for (const [id, tab] of this.tabs) setAttr(tab, 'aria-pressed', String(id === metric));

    const names = game.profileIds.map((id) => profileLabel(state, id));
    const pokemon = metric === 'trainerXp' ? daySeries(state.history, keys, 'pokemonXp', days).totals : null;
    this.details = this.describeDays(names, series, pokemon);
    if (metric === 'playedMs') {
      days.forEach((day, i) => {
        const time = huntedTime(state, keys, day);
        if (time) this.details[i].rows.push([L`Caçando`, hoursText(time.hunted)]);
      });
    }
    this.drawToday(series, texts.unit, pokemon?.[TODAY] ?? 0);
    this.drawChart(series, texts.caption);
    game.profileIds.forEach((id, i) => this.drawAccount(state, game, id, names[i], series.byAccount[i][TODAY], days[TODAY]));
    if (game.id === 'valoridle') this.drawValor(state, game, names);
    if (this.shownDay !== null) this.showDay(this.shownDay);
    return !empty;
  }

  /** What the game says of each account right now, under the days. */
  private drawValor(state: ViewerStateSnapshot, game: GameConfig, names: readonly string[]): void {
    const accounts = game.profileIds.flatMap((id, i) => {
      const save = state.valorIdle.profiles[id];
      return save ? [{ name: names[i], facts: homeFacts(save), todo: todoToday(save) }] : [];
    });
    this.extra.classList.toggle('hidden', accounts.length === 0);
    const pending = accounts.filter(({ todo }) => todo !== '');
    const turns = Math.ceil((86_400_000 - ((Date.now() - 3 * 3_600_000) % 86_400_000)) / 3_600_000);
    const signature = JSON.stringify([accounts, turns]);
    if (signature === this.extraSignature) return;
    this.extraSignature = signature;
    if (accounts.length === 0) return;
    // Only accounts in a guild have its boss: the titles come from the one with most to say.
    const titles = accounts.reduce((most, { facts }) => (facts.length > most.length ? facts : most), accounts[0].facts).map(([label]) => label);
    // One account reads better as a sheet; more of them, as one line each under the same titles.
    this.extra.replaceChildren(
      h(
        'div',
        'home-todo',
        h('h4', '', pending.length === 0 ? L`Tudo feito por hoje nas contas lidas.` : L`Falta fazer hoje (o dia vira em ${turns} h)`),
        h('div', 'home-todo-cards', ...pending.map(({ name, todo }) => h('div', '', h('strong', '', name), h('ul', '', ...todo.split(' · ').map((one) => h('li', '', one)))))),
      ),
      accounts.length === 1
        ? h('dl', '', ...accounts[0].facts.map(([label, value]) => h('div', '', h('dt', '', label), h('dd', '', value))))
        : h(
            'table',
            '',
            h('thead', '', h('tr', '', h('th', '', L`Conta`), ...titles.map((label) => h('th', '', label)))),
            h('tbody', '', ...accounts.map(({ name, facts }) => h('tr', '', h('th', '', name), ...titles.map((label) => h('td', '', facts.find(([own]) => own === label)?.[1] ?? '—'))))),
          ),
    );
  }

  private drawToday(series: DaySeries, unit: string, pokemon: number): void {
    const { today, average, earlierDays, percent } = compareToday(series);
    const value = amount(this.metric, today);
    setText(this.todayValue, value);
    this.todayValue.classList.toggle('is-long', value.length > 7);
    setText(this.todayUnit, unit);
    this.todayEl.classList.toggle('no-ring', percent === null);
    // The mean is the full turn; a better day keeps it full and the text says by how much.
    setAttr(this.arc, 'stroke-dasharray', `${Math.min(100, percent ?? 0)} 100`);
    setText(this.percent, percent === null ? '' : L`${percent}% da média por dia`);
    setText(
      this.average,
      average === null
        ? L`Sem dias anteriores para comparar. A comparação aparece amanhã.`
        : percent === null
          ? L`Nada nos dias anteriores para comparar.`
          : earlierDays === 1
            ? L`Média: ${amount(this.metric, average)} (1 dia)`
            : L`Média: ${amount(this.metric, average)} (${earlierDays} dias)`,
    );
    const pokemonText = amount('pokemonXp', pokemon);
    setText(this.second, pokemon > 0 && pokemonText !== value ? L`XP dos Pokémon: ${pokemonText}` : '');
    setText(this.running, percent === null ? '' : L`O dia ainda não acabou`);
  }

  private drawChart(series: DaySeries, caption: string): void {
    const { average } = compareToday(series);
    const max = Math.max(...series.totals);
    const peak = max > 0 ? series.totals.lastIndexOf(max) : -1;
    setText(this.caption, caption);
    setAttr(this.bars, 'aria-label', L`${caption}, últimos ${HOME_DAYS} dias. Use as setas para andar pelos dias.`);
    this.slots.forEach((slot, i) => {
      const value = series.totals[i];
      const height = value > 0 ? `max(3px, ${((value / max) * 100).toFixed(1)}%)` : '0px';
      slot.bar.style.height = height;
      slot.peak.style.bottom = height;
      setText(slot.peak, i === peak ? amount(this.metric, value) : '');
      // Every other day, counted from today, so the dates never touch each other.
      setText(slot.day, i === TODAY ? L`hoje` : (TODAY - i) % 2 === 0 ? shortDay(series.days[i]) : '');
      const { title, value: text, rows } = this.details[i];
      setAttr(slot.root, 'aria-label', [`${title}: ${text}`, ...rows.map(([name, part]) => `${name} ${part}`)].join('. '));
    });
    const shown = average !== null && average > 0;
    this.averageLine.classList.toggle('hidden', !shown);
    this.averageLabel.classList.toggle('hidden', !shown);
    if (!shown) return;
    const bottom = `${((average / max) * 100).toFixed(1)}%`;
    this.averageLine.style.bottom = bottom;
    this.averageLabel.style.bottom = bottom;
    setText(this.averageLabel, `${L`média`}\n${amount(this.metric, average)}`);
  }

  private describeDays(names: readonly string[], series: DaySeries, pokemon: readonly number[] | null): DayDetail[] {
    return series.days.map((day, i) => {
      const title = i === TODAY ? L`Hoje até agora` : longDay(day);
      if (!series.recorded[i]) return { title, value: L`sem registro`, rows: [] };
      const value = amount(this.metric, series.totals[i]);
      const rows = names.length > 1 ? names.map((name, n): [string, string] => [name, amount(this.metric, series.byAccount[n][i])]) : [];
      const second = pokemon ? amount('pokemonXp', pokemon[i]) : value;
      if (pokemon && pokemon[i] > 0 && second !== value) rows.push([L`XP dos Pokémon`, second]);
      return { title, value, rows };
    });
  }

  private drawAccount(state: ViewerStateSnapshot, game: GameConfig, profileId: ProfileId, name: string, gained: number, today: string): void {
    const row = this.rows.get(profileId);
    if (!row) return;
    const line = describeAccount(state, game, profileId);
    const goal = game.id === 'pokeidle' ? (game.goalByProfile?.[profileId] ?? 'xp') : 'xp';
    setText(row.name, name);
    setText(row.goal, goal === 'shiny' ? 'Shiny' : goal === 'outland' ? 'Outland' : '');
    setAttr(row.goal, 'data-goal', goal);
    setAttr(row.status, 'data-tone', line.tone);
    setText(row.statusText, line.status);
    // A shiny account is remembered by its catches, whatever the measure on screen.
    const shinies = state.history[`${game.id}:${profileId}`]?.days[today]?.shiniesCaught ?? 0;
    setText(row.rate, goal !== 'shiny' ? line.rate : this.metric === 'shiniesCaught' ? '' : shinyCount(shinies));
    setText(row.today, amount(this.metric, gained));
    setAttr(row.root, 'title', [L`Abrir ${name}`, ...line.facts].join(' · '));
  }

  private showDay(index: number): void {
    const detail = this.details[index];
    if (!detail) return;
    this.shownDay = index;
    this.host.showDay(this.slots[index].root, detail);
  }

  private hideDay(): void {
    this.shownDay = null;
    this.host.hideDay();
  }

  /** One Tab stop per chart; the arrows walk the days. */
  private moveDay(event: KeyboardEvent, index: number): void {
    const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: TODAY }[event.key];
    if (target === undefined || !this.slots[target]) return;
    event.preventDefault();
    this.slots[index].root.tabIndex = -1;
    this.slots[target].root.tabIndex = 0;
    this.slots[target].root.focus();
  }
}

/** Null on days without the measure: that is not the same as no hunting. Only accounts that have it count. */
function huntedTime(state: ViewerStateSnapshot, keys: readonly string[], day: string): { hunted: number; open: number } | null {
  const measured = keys.map((key) => state.history[key]?.days[day]).filter((gained) => gained?.huntedMs !== undefined);
  if (measured.length === 0) return null;
  return {
    hunted: measured.reduce((sum, gained) => sum + (gained.huntedMs ?? 0), 0),
    open: measured.reduce((sum, gained) => sum + (gained.playedMs ?? 0), 0),
  };
}

function unusedText(game: GameConfig): string {
  return game.launchMode === 'external' ? L`Abre no navegador, então o hub não conta as horas dele.` : L`Fechado, nada registrado ainda.`;
}

function emptyText(game: GameConfig): string {
  if (game.id === 'pokeidle') return L`Aqui aparecem XP, shinies, drops raros, ouro e horas de cada dia. Começa quando uma conta entrar no jogo.`;
  if (game.id === 'valoridle') return L`Aqui aparecem o XP e as horas de cada dia. Começa quando uma conta entrar no jogo.`;
  return L`Aqui aparecem as horas jogadas de cada dia. A contagem começou agora.`;
}

/** Already stopped or run out, against something that is only coming. */
const URGENT = /:(human|stranded|abandoned|falls|session-taken|stopped|ball|potion|revive|stuck|signed-out|items-full|heroes-full)$/;
/** The game waits for a person: nothing else goes on until it is answered. */
const HUMAN = /:human$/;

/** "03:12" today, "ontem 23:40", "16/12 10:05". */
function clock(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(lang(), { hour: '2-digit', minute: '2-digit' });
  const now = new Date();
  const days = Math.round((new Date(now).setHours(12, 0, 0, 0) - new Date(at).setHours(12, 0, 0, 0)) / 86_400_000);
  return days === 0 ? time : days === 1 ? L`ontem ${time}` : `${date.toLocaleDateString(lang(), { day: '2-digit', month: '2-digit' })} ${time}`;
}

function describeHappening(state: ViewerStateSnapshot, item: Happening): { who: string; what: string; end: string } {
  if (item.kind === 'live') return { who: L`Lives`, what: L`${item.fromName} saiu do ar, entrou ${item.toName}.`, end: '' };
  const gameId = item.kind === 'hunt' ? 'pokeidle' : item.gameId;
  const game = state.config.games.find((g) => g.id === gameId)?.name ?? gameId;
  const who = `${game} · ${profileLabel(state, item.profileId)}`;
  if (item.kind === 'alert') {
    return { who, what: item.message, end: item.open ? L`ainda agora` : item.until === null ? '' : L`até ${clock(item.until)}` };
  }
  const what =
    item.result === 'failed' ? L`A troca de ${item.fromName} para ${item.toName} não deu certo.` : item.result === 'pending' ? L`Trocando de ${item.fromName} para ${item.toName}.` : L`Trocou de ${item.fromName} para ${item.toName}.`;
  return { who, what, end: '' };
}

/** First screen: what needs the player, then one section per game with today, the days and the accounts. */
export class HomeView {
  private readonly title = h('h2');
  private readonly calm = h('span', 'home-calm');
  private readonly alerts = h('div', 'home-alerts');
  private readonly welcome = h('section', 'home-welcome hidden');
  private welcomeSignature = '';
  private readonly lightNotice = h('section', 'home-welcome hidden');
  private readonly newest = h('div', 'home-event');
  private readonly events = h('div', 'home-events');
  private readonly toggle = button('', 'btn btn-ghost btn-sm', () => this.toggleEvents());
  private readonly happened: HTMLElement;
  private eventsOpen = false;
  private eventsSignature = '';
  private readonly gamesEl = h('div', 'home-games');
  private readonly tip = h('div', 'home-tip hidden');
  private readonly inner: HTMLElement;
  private readonly sections = new Map<string, { signature: string; section: GameSection }>();
  /** Measure picked in each game, kept while the app is open. */
  private readonly chosen = new Map<string, HistoryMetric>();
  private alertsSignature = '';
  private order = '';
  private wasActive = false;
  private entrance = 0;
  private state: ViewerStateSnapshot | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly tabEl: HTMLElement,
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
  ) {
    this.tip.setAttribute('aria-hidden', 'true');
    this.happened = h('section', 'home-happened hidden', h('div', 'home-happened-head', this.newest, this.toggle), this.events);
    this.inner = h('div', 'home-inner home-main', h('header', 'home-top', this.title, this.calm, this.alerts), this.welcome, this.lightNotice, this.happened, this.gamesEl, this.tip);
    root.append(this.inner);
    // An alert that went away while the pointer was on the list leaves as soon as the pointer does.
    for (const event of ['pointerleave', 'focusout']) this.alerts.addEventListener(event, () => setTimeout(() => this.state && this.drawAlerts(this.state)));
    tabEl.addEventListener('click', () => this.run(this.api.setActiveSection('home')));
  }

  render(state: ViewerStateSnapshot): void {
    this.state = state;
    const active = state.activeSection === 'home';
    this.root.classList.toggle('hidden', !active || state.modalOpen);
    this.tabEl.classList.toggle('active', active);
    this.tabEl.classList.toggle('has-attention', state.attention.length > 0);
    if (active && !this.wasActive) this.enter();
    this.wasActive = active;
    if (!active) return;
    setText(this.title, L`Início`);
    this.drawWelcome(state);
    this.drawAlerts(state);
    this.drawHappenings(state);
    this.drawLightNotice(state);
    this.drawGames(state);
  }

  /** It comes on, and touches the game's own settings: the person has to know, and how to stop it. */
  private drawLightNotice(state: ViewerStateSnapshot): void {
    const { config } = state;
    const accounts = config.games.find((game) => game.id === 'valoridle')?.profileIds.length ?? 0;
    const show = accounts > 1 && config.valorLight !== false && config.valorLightNotice !== false;
    this.lightNotice.classList.toggle('hidden', !show);
    if (!show || this.lightNotice.lang === (config.language ?? 'pt-BR')) return;
    this.lightNotice.lang = config.language ?? 'pt-BR';
    const close = (): Promise<unknown> => this.api.setHubSwitch('valorLightNotice', false);
    this.lightNotice.replaceChildren(
      h(
        'div',
        'home-welcome-head',
        h('h3', '', L`Luta leve no ValorIdle está ligada`),
        h('div', 'home-welcome-actions', button(L`Entendi`, 'btn btn-primary btn-sm', () => this.run(close())), button(L`Desligar`, 'btn btn-secondary btn-sm', () => this.run(this.api.setHubSwitch('valorLight', false).then(close)))),
      ),
      h('p', '', L`Com as contas lado a lado, o hub liga o Modo economia e a qualidade baixa do próprio jogo, e o PC trabalha bem menos. O farm continua igual. Em tela cheia, a luta volta. Os termos do jogo proíbem automação: o risco é da sua conta. Dá para mudar em Configurar.`),
    );
  }

  /** A new installation: how to start, and what each person wants the hub to do alone. */
  private drawWelcome(state: ViewerStateSnapshot): void {
    const { config, lives } = state;
    this.welcome.classList.toggle('hidden', config.firstSteps !== true);
    if (config.firstSteps !== true) return;
    const choices: Array<[on: boolean, name: string, note: string, change: (on: boolean) => Promise<unknown>]> = [
      [config.returnToHunt !== false, L`Voltar para a caça no PokeIdle`, L`Se a equipe cair, cura e volta para o mesmo mapa.`, (on) => this.api.setHubSwitch('returnToHunt', on)],
      [config.reloadStopped !== false, L`Recarregar conta parada no PokeIdle`, L`Depois de 10 min. Tira a conta do celular, se estiver aberta lá.`, (on) => this.api.setHubSwitch('reloadStopped', on)],
      [config.autoSimple !== false, L`Ir para o Eco`, L`Depois de 10 min sem usar o hub. O PC trabalha menos. As contas do PokeIdle recarregam, uma por vez.`, (on) => this.api.setHubSwitch('autoSimple', on)],
      [lives.openOnStart, L`Abrir as lives ao iniciar o app`, L`Precisa entrar na Twitch ou na Kick na tela Lives.`, (on) => this.api.livesSetOpenOnStart(on)],
      [lives.autoClaimChests, L`Pegar o baú da Twitch e a recompensa da Kick`, L`Só o que é grátis. As plataformas não permitem automação.`, (on) => this.api.livesSetAutoClaim(on)],
    ];
    const signature = JSON.stringify([config.language, choices.map(([on]) => on)]);
    if (signature === this.welcomeSignature) return;
    const focused = [...this.welcome.querySelectorAll('input')].findIndex((input) => input === document.activeElement);
    this.welcomeSignature = signature;
    this.welcome.replaceChildren(
      h('div', 'home-welcome-head', h('h3', '', L`Bem-vindo ao MithHub`), button(L`Pronto`, 'btn btn-primary btn-sm', () => this.run(this.api.setHubSwitch('firstSteps', false)))),
      h('p', '', L`Abra um jogo na barra da esquerda e entre na sua conta. Para mais contas, use Configurar, aba Contas. Cada conta guarda o próprio login, só neste PC.`),
      h('p', '', L`Ligue só o que você quer que o hub faça sozinho. Alguns jogos e sites proíbem automação, então o risco é da sua conta. Dá para mudar depois em Configurar e em Lives.`),
      h(
        'div',
        'home-welcome-choices',
        ...choices.map(([on, name, note, change]) => {
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.className = 'switch';
          input.setAttribute('role', 'switch');
          input.checked = on;
          input.addEventListener('change', () => this.run(change(input.checked)));
          return h('label', 'set-row', h('span', 'set-text', h('strong', '', name), h('small', '', note)), input);
        }),
      ),
    );
    if (focused >= 0) this.welcome.querySelectorAll('input')[focused]?.focus();
  }

  /** The ring and the bars grow once, when the screen is opened. */
  private enter(): void {
    window.clearTimeout(this.entrance);
    this.root.classList.add('is-entering');
    this.entrance = window.setTimeout(() => this.root.classList.remove('is-entering'), ENTRANCE_MS);
  }

  private open(gameId: string, profileId: ProfileId | null): void {
    const game = this.state?.config.games.find((g) => g.id === gameId);
    const focus = game && game.launchMode !== 'external' && game.profileIds.length > 1 ? profileId : null;
    this.run(this.api.switchGame(gameId, focus));
  }

  private readonly host: SectionHost = {
    open: (gameId, profileId) => this.open(gameId, profileId),
    showDay: (anchor, detail) => this.showDay(anchor, detail),
    hideDay: () => this.tip.classList.add('hidden'),
    choose: (gameId, metric) => {
      this.chosen.set(gameId, metric);
      if (this.state) this.render(this.state);
    },
  };

  private drawGames(state: ViewerStateSnapshot): void {
    const { games, language } = state.config;
    const days = lastDays(new Date());
    for (const game of games) {
      const signature = JSON.stringify([language, game.profileIds]);
      if (this.sections.get(game.id)?.signature === signature) continue;
      // A game where every account hunts shinies opens on them.
      const onlyShiny = game.id === 'pokeidle' && game.profileIds.length > 0 && game.profileIds.every((id) => game.goalByProfile?.[id] === 'shiny');
      const metric = this.chosen.get(game.id) ?? (onlyShiny ? 'shiniesCaught' : metricsOf(game)[0]);
      this.sections.set(game.id, { signature, section: new GameSection(game, metric, this.host) });
      this.order = '';
    }
    const order = JSON.stringify([language, games.map((game) => game.id)]);
    if (order !== this.order) {
      this.order = order;
      for (const id of this.sections.keys()) if (!games.some((game) => game.id === id)) this.sections.delete(id);
      this.tip.classList.add('hidden');
      this.gamesEl.replaceChildren(
        ...(games.length > 0
          ? games.map((game) => this.sections.get(game.id)!.section.root)
          : [h('p', 'home-note', L`Nenhum jogo no hub ainda. Escolha um no Catálogo ou use Adicionar jogo.`)]),
      );
    }
    const used = games.filter((game) => this.sections.get(game.id)!.section.update(state, game, days));
    if (used.length === 0 && games.length > 0 && state.attention.length === 0) setText(this.calm, L`Abra um jogo e cada dia dele passa a aparecer aqui.`);
  }

  private toggleEvents(): void {
    this.eventsOpen = !this.eventsOpen;
    this.eventsSignature = '';
    if (this.state) this.drawHappenings(this.state);
  }

  /** What went on lately: the newest in one line, the rest on demand. What still lasts is in the alerts above. */
  private drawHappenings(state: ViewerStateSnapshot): void {
    const items = state.happenings;
    const newest = items.find((item) => item.kind !== 'alert' || !item.open);
    this.happened.classList.toggle('hidden', !newest);
    this.gamesEl.classList.toggle('has-happened', Boolean(newest));
    if (!newest) return;
    const signature = JSON.stringify([state.config.language, state.config.games.map((game) => game.name), state.config.profiles, items, this.eventsOpen, new Date().getDate()]);
    if (signature === this.eventsSignature || (this.eventsSignature !== '' && this.events.matches(':hover'))) return;
    this.eventsSignature = signature;
    const cells = (item: Happening): HTMLElement[] => {
      const { who, what, end } = describeHappening(state, item);
      return [h('time', '', clock(item.at)), h('b', '', who), h('span', '', what), h('small', '', end)];
    };
    this.newest.replaceChildren(h('h3', '', L`Últimos acontecimentos`), ...(this.eventsOpen ? [] : cells(newest)));
    this.events.replaceChildren(...(this.eventsOpen ? items.map((item) => h('div', 'home-event', ...cells(item))) : []));
    this.events.classList.toggle('hidden', !this.eventsOpen);
    this.toggle.classList.toggle('hidden', items.length < 2);
    setText(this.toggle, this.eventsOpen ? L`Recolher` : L`Ver todos`);
    setAttr(this.toggle, 'aria-expanded', String(this.eventsOpen));
  }

  private drawAlerts(state: ViewerStateSnapshot): void {
    const open = Object.keys(state.panels).length > 0;
    setText(this.calm, state.attention.length > 0 ? '' : open ? L`Nenhum aviso agora.` : L`Nenhum jogo aberto agora.`);
    const groups = new Map<string, HubAlert[]>();
    for (const alert of state.attention) {
      const key = `${alert.gameId}:${alert.profileId}`;
      groups.set(key, [...(groups.get(key) ?? []), alert]);
    }
    const data = [...groups.values()].map((alerts) => ({
      gameId: alerts[0].gameId,
      profileId: alerts[0].profileId,
      game: state.config.games.find((game) => game.id === alerts[0].gameId)?.name ?? alerts[0].gameId,
      account: profileLabel(state, alerts[0].profileId),
      text: alerts.map((alert) => alert.message).join(' '),
      urgent: alerts.some((alert) => URGENT.test(alert.key)),
      human: alerts.some((alert) => HUMAN.test(alert.key)),
    }));
    data.sort((a, b) => Number(b.human) - Number(a.human) || Number(b.urgent) - Number(a.urgent));
    const signature = JSON.stringify([state.config.language, data]);
    if (signature === this.alertsSignature || (this.alertsSignature !== '' && this.alerts.matches(':hover, :focus-within'))) return;
    this.alertsSignature = signature;
    this.alerts.replaceChildren(
      ...data.map((alert) =>
        h(
          'div',
          `home-alert${alert.urgent ? ' home-alert--urgent' : ''}`,
          icon('alert'),
          h('p', '', h('strong', '', `${alert.game} · ${alert.account}`), ` ${alert.text}`),
          button(L`Abrir`, `btn ${alert.human ? 'btn-primary' : 'btn-secondary'} btn-sm`, () => this.open(alert.gameId, alert.profileId), L`Abrir ${alert.account}`),
        ),
      ),
    );
  }

  /** One box for all charts, above the day (or below, when there is no room), inside the page. */
  private showDay(anchor: HTMLElement, detail: DayDetail): void {
    const { tip } = this;
    tip.replaceChildren(
      h('div', 'home-tip-head', h('span', '', detail.title), h('strong', '', detail.value)),
      ...detail.rows.map(([name, value]) => h('div', '', h('span', '', name), h('b', '', value))),
    );
    tip.classList.remove('hidden');
    const page = this.inner.getBoundingClientRect();
    const view = this.root.getBoundingClientRect();
    const slot = anchor.getBoundingClientRect();
    const left = slot.left + slot.width / 2 - tip.offsetWidth / 2;
    const above = slot.top - tip.offsetHeight - 8;
    tip.style.left = `${Math.min(Math.max(left, page.left), page.right - tip.offsetWidth) - page.left}px`;
    tip.style.top = `${(above >= view.top + 4 ? above : slot.bottom + 28) - page.top}px`;
  }
}
