import type { IdleViewerApi } from '../shared/ipc.js';
import type { PokeIdleOutland, PokeIdleProfileView, PokeIdleSessionTotals, PokeIdleSupplyKind, PokeIdleSupplyUse } from '../shared/pokeidle.js';
import type { AutoHuntStep } from '../shared/pokeidle-autohunt.js';
import type { BestHuntReport, HuntForecast, HuntSummary } from '../shared/pokeidle-hunts.js';
import type { AccountGoal, GameConfig, PanelRect, ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorChest, ValorIdleSummary } from '../shared/valoridle.js';
import { arenaLeft, bestStage, dungeonsToday, guildBossLeft, nextChests, playedToday, stageTime } from './valor-facts.js';
import { getEcoTranslations } from './eco-i18n.js';
import { h } from './eco-views.js';
import type { HistoryMetric } from '../shared/history.js';
import { compactNumber, formatDay, formatNumber, localDayKey, sameShortNumber, shortSpan, supplySpan, supplyTone } from './format.js';
import { compareToday, daySeries, lastDays } from './home-math.js';
import { L } from './messages.js';
import { confirmRenamed, openRenameField } from './profile-rename.js';

export interface SimpleViewHost {
  api: IdleViewerApi;
  run(action: Promise<unknown>): void;
  /** Opens the Usage window. */
  openUsage(): void;
  /** Memory of the open streams, from the last measurement. */
  livesRamBytes(): number | null;
  openHome(): void;
}

type Kind = 'hunting' | 'human' | 'stopped' | 'city' | 'loading' | 'signin' | 'broken';
type Child = Node | string | null | undefined | false;

const lang = (): string => document.documentElement.lang || 'pt-BR';
const num = (value: number): string => formatNumber(value, lang());
const short = (value: number): string => compactNumber(value, lang());

/** Rebuilds an element's children only when what it shows changed. */
const shown = new WeakMap<Element, string>();
export function patch(el: HTMLElement, data: unknown, build: () => Child[]): void {
  const signature = JSON.stringify(data);
  if (shown.get(el) === signature) return;
  shown.set(el, signature);
  el.replaceChildren(...build().filter((c): c is Node | string => Boolean(c) || c === ''));
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function span(className: string, ...children: Child[]): HTMLElement {
  return h('span', className, ...children);
}

function days(n: number): string {
  return n === 1 ? L`1 dia` : L`${n} dias`;
}

/** "22 min", "3 h 20 min", "4 dias". */
export function spanText(ms: number): string {
  const { days: d, hours, minutes } = shortSpan(ms);
  if (d >= 2) return days(d);
  const totalHours = d * 24 + hours;
  if (totalHours === 0) return `${minutes} min`;
  return minutes > 0 && totalHours < 10 ? `${totalHours} h ${minutes} min` : `${totalHours} h`;
}

function supplyLeft(use: PokeIdleSupplyUse): { text: string; tone: 'neutral' | 'warn' | 'danger' } {
  if (!use.selected) return { text: L`Nenhuma selecionada`, tone: 'neutral' };
  if (use.hoursLeft === null) return { text: '', tone: 'neutral' };
  if (use.hoursLeft <= 0) return { text: L`Acabou`, tone: 'danger' };
  const { value, unit } = supplySpan(use.hoursLeft);
  const tone = supplyTone(use.hoursLeft);
  if (unit === 'over30') return { text: L`mais de 30 dias`, tone };
  const amount = unit === 'min' ? `${value} min` : unit === 'h' ? `${value} h` : days(value);
  return { text: L`cerca de ${amount}`, tone };
}

/** What a hunt yields for the goal: kills in the Outland, where only the number of kills matters. */
const worth = (hunt: HuntForecast, goal: AccountGoal): number => (goal === 'outland' ? (hunt.outland ? hunt.killsPerHour : 0) : hunt.trainerXpPerHour);

export function huntRate(hunt: HuntForecast, goal: AccountGoal): string {
  return goal === 'outland' ? L`${num(hunt.killsPerHour)} abates/h` : `${short(hunt.trainerXpPerHour)}/h`;
}

/** Hunts that serve the goal, best first. */
export function goalHunts(hunts: readonly HuntForecast[], goal: AccountGoal): readonly HuntForecast[] {
  return goal === 'outland' ? hunts.filter((hunt) => hunt.outland).sort((a, b) => b.killsPerHour - a.killsPerHour) : hunts;
}

export function gainOver(hunt: HuntForecast, current: HuntForecast | null, goal: AccountGoal): number | null {
  const here = current ? worth(current, goal) : 0;
  return here > 0 ? Math.round((worth(hunt, goal) / here - 1) * 100) : null;
}

/** A Pokémon or hunt name that copies itself on click, to paste in the game's search. */
export function copyName(name: string): HTMLElement {
  const btn = h('button', 'copy-name', name) as HTMLButtonElement;
  btn.type = 'button';
  btn.title = L`Copiar "${name}"`;
  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    void navigator.clipboard.writeText(name).then(() => {
      btn.classList.add('is-copied');
      btn.dataset.copied = L`Copiado`;
      setTimeout(() => btn.classList.remove('is-copied'), 1_200);
    });
  });
  return btn;
}

/** "a cada 9 h", "a cada 4 dias": how often a drop of this chance comes at this pace. */
function every(chance: number, killsPerHour: number): string {
  const hours = chance > 0 && killsPerHour > 0 ? 1 / (chance * killsPerHour) : 0;
  return hours > 0 ? spanText(hours * 3_600_000) : '—';
}

/** The Outland tier in use, when a better one is open, and how often the rare drops should come. */
export function outlandLines(outland: PokeIdleOutland | null, current: HuntForecast | null): HTMLElement[] {
  if (!outland) return [h('p', 'sv-note', L`A Outland abre no nível 150 do treinador.`)];
  const times = (n: number): string => n.toLocaleString(lang(), { maximumFractionDigits: 2 });
  const { chosen, best, next } = outland;
  const lines = [
    h('p', 'sv-note', best.number > chosen.number
      ? L`Você está na Outland ${chosen.number} (raros ×${times(chosen.rareMultiplier)}). Seu nível já abre a Outland ${best.number} (raros ×${times(best.rareMultiplier)}): escolha no mapa do jogo.`
      : L`Outland ${chosen.number}: raros ×${times(chosen.rareMultiplier)}, a melhor do seu nível.`),
  ];
  if (best.number > chosen.number) lines[0].classList.add('sv-text--warn');
  if (next && best.number === chosen.number) lines.push(h('p', 'sv-note sv-dim', L`Próxima: Outland ${next.number} (raros ×${times(next.rareMultiplier)}) no nível ${num(next.level)}.`));
  if (current?.outland) {
    lines.push(h('p', 'sv-note sv-dim', L`Neste ritmo, em média: um Boss Token a cada ${every(outland.bossTokenChance, current.killsPerHour)} e um fragmento a cada ${every(outland.fragmentChance, current.killsPerHour)}, sem contar seus bônus.`));
  }
  return lines;
}

function supplyName(kind: PokeIdleSupplyKind): string {
  return kind === 'ball' ? L`Bolas` : kind === 'potion' ? L`Poções` : L`Revives`;
}

function shinyCount(n: number): string {
  return n === 1 ? L`1 shiny` : L`${num(n)} shinies`;
}

function profileName(state: ViewerStateSnapshot, profileId: ProfileId): string {
  return state.config.profiles.find((p) => p.id === profileId)?.label ?? profileId;
}

function goalOf(game: GameConfig, profileId: ProfileId): AccountGoal {
  return game.goalByProfile?.[profileId] ?? 'xp';
}

function tipsOn(game: GameConfig, profileId: ProfileId): boolean {
  return game.mapTipsByProfile?.[profileId] !== false;
}

export const stepText = (step: AutoHuntStep): string =>
  step === 'leaving'
    ? L`Saindo da luta...`
    : step === 'healing'
      ? L`Curando a equipe...`
      : step === 'going'
        ? L`Indo para o mapa...`
        : L`O mapa novo não abriu: voltando para o anterior...`;

/** Everything a PokeIdle card can be, in plain words and a color. */
function pokeKind(state: ViewerStateSnapshot, game: GameConfig, profileId: ProfileId, data: PokeIdleProfileView | undefined): { kind: Kind; error: string; crashed: boolean } {
  const panel = state.panels[`${game.id}:${profileId}`];
  if (panel?.isCrashed) return { kind: 'broken', error: L`A conta travou.`, crashed: true };
  if (panel?.errorText) return { kind: 'broken', error: L`A conta não carregou.`, crashed: false };
  if (data && (data.nick || data.session)) {
    if (data.humanCheck) return { kind: 'human', error: '', crashed: false };
    if (data.status === 'hunting') return { kind: 'hunting', error: '', crashed: false };
    if (data.status === 'stopped') return { kind: 'stopped', error: '', crashed: false };
    if (data.status === 'city') return { kind: 'city', error: '', crashed: false };
    return { kind: 'loading', error: '', crashed: false };
  }
  if (data?.signedOut && panel && !panel.isLoading) return { kind: 'signin', error: '', crashed: false };
  return { kind: 'loading', error: '', crashed: false };
}

const KIND_TONE: Record<Kind, string> = {
  hunting: 'ok',
  stopped: 'danger',
  human: 'danger',
  city: 'warn',
  loading: 'neutral',
  signin: 'neutral',
  broken: 'danger',
};

function statusWord(kind: Kind): string {
  switch (kind) {
    case 'hunting':
      return L`Caçando`;
    case 'stopped':
      return L`Parado`;
    case 'human':
      return L`Pede verificação`;
    case 'city':
      return L`Fora da caça`;
    case 'signin':
      return L`Sem login`;
    case 'broken':
      return L`Com problema`;
    default:
      return L`Lendo`;
  }
}

interface DetailParts {
  title: HTMLElement;
  left: HTMLElement;
  right: HTMLElement;
  fullBtn: HTMLButtonElement;
  /** ValorIdle: starts the analysis. */
  actionBtn: HTMLButtonElement | null;
}

interface MapLine {
  tag: string;
  name: string;
  copy?: boolean;
  rate?: string;
  /** "+70%" or "−6%" against the current map, or that the current one is the best. */
  gain?: string;
  better?: boolean;
  current?: boolean;
  /** A sentence instead of a map. */
  note?: string;
}

/** The account's ring: one value from 0 to 100 around the main number. Never rebuilt, only updated. */
interface Ring {
  el: HTMLElement;
  arc: SVGCircleElement;
  value: HTMLElement;
  label: HTMLElement;
  entered: boolean;
}

interface RingData {
  /** 0 to 100, or null when there is nothing to show yet: the track stays empty. */
  percent: number | null;
  value: string;
  label: string;
  /** The same in words, for who cannot see the arc. */
  spoken: string;
  words?: boolean;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** A little over --motion-fill. */
const RING_ENTRANCE_MS = 900;

function buildRing(): Ring {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  const circle = (className: string): SVGCircleElement => {
    const el = document.createElementNS(SVG_NS, 'circle');
    el.setAttribute('class', className);
    el.setAttribute('cx', '50');
    el.setAttribute('cy', '50');
    el.setAttribute('r', '46');
    el.setAttribute('pathLength', '100');
    return el;
  };
  const arc = circle('sv-ring-arc');
  arc.setAttribute('stroke-dasharray', '0 100');
  svg.append(circle('sv-ring-track'), arc);
  const value = span('sv-ring-value');
  const label = span('sv-ring-label');
  const el = h('div', 'sv-ring', svg as unknown as HTMLElement, h('div', 'sv-ring-text', value, label));
  el.setAttribute('role', 'img');
  return { el, arc, value, label, entered: false };
}

function setRing(ring: Ring, data: RingData): void {
  const percent = data.percent === null ? 0 : Math.max(0, Math.min(100, data.percent));
  const dash = `${percent.toFixed(1)} 100`;
  if (ring.arc.getAttribute('stroke-dasharray') !== dash) ring.arc.setAttribute('stroke-dasharray', dash);
  if (!ring.entered && percent > 0) {
    ring.entered = true;
    // Once per card: without the class, coming back to this screen does not play it again.
    ring.arc.classList.add('is-entering');
    window.setTimeout(() => ring.arc.classList.remove('is-entering'), RING_ENTRANCE_MS);
  }
  setText(ring.value, data.value);
  setText(ring.label, data.label);
  ring.value.classList.toggle('is-words', data.words === true);
  ring.value.classList.toggle('is-long', data.words !== true && data.value.length > 7);
  if (ring.el.getAttribute('aria-label') !== data.spoken) ring.el.setAttribute('aria-label', data.spoken);
}

/**
 * A full supply bar is 24 hours of hunting or more: whoever looks once a day sees at a glance what
 * will not last until tomorrow, and the warning color (under 6 hours) starts at a quarter of the bar.
 */
const SUPPLY_BAR_HOURS = 24;

interface Bar {
  el: HTMLElement;
  name: HTMLElement;
  count: HTMLElement;
  left: HTMLElement;
  fill: HTMLElement;
}

interface BarData {
  name: string;
  count: string;
  left: string;
  /** null: the pace is unknown, so no bar is drawn (an empty bar would read as "ran out"). */
  percent: number | null;
  tone: 'neutral' | 'warn' | 'danger';
}

function buildBar(): Bar {
  const bar: Bar = { el: h('div', 'sv-bar'), name: span('sv-bar-name'), count: h('b', ''), left: span('sv-bar-left'), fill: h('i', '') };
  bar.el.append(h('div', 'sv-bar-text', span('', bar.name, ' ', bar.count), bar.left), h('div', 'sv-bar-track', bar.fill));
  return bar;
}

function setBar(bar: Bar, data: BarData): void {
  setText(bar.name, data.name);
  setText(bar.count, data.count);
  setText(bar.left, data.left);
  if (bar.el.dataset.tone !== data.tone) bar.el.dataset.tone = data.tone;
  bar.el.classList.toggle('is-unknown', data.percent === null);
  const width = `${Math.max(0, Math.min(100, data.percent ?? 0)).toFixed(1)}%`;
  if (bar.fill.dataset.width !== width) {
    bar.fill.dataset.width = width;
    bar.fill.style.width = width;
  }
}

interface Fact {
  el: HTMLElement;
  label: HTMLElement;
  value: HTMLElement;
}

type FactData = [label: string, value: string, danger?: boolean];

function buildFact(): Fact {
  const label = span('sv-stat-label');
  const value = span('sv-stat-value');
  return { el: h('div', 'sv-stat', label, value), label, value };
}

function setFacts(facts: readonly Fact[], data: readonly FactData[]): void {
  facts.forEach((fact, i) => {
    const row = data[i];
    if (!row) return;
    setText(fact.label, row[0]);
    setText(fact.value, row[1]);
    fact.value.classList.toggle('sv-text--danger', row[2] === true);
  });
}

/** Days on a card: a week fits with every number written, so nothing needs the mouse. */
const WEEK_DAYS = 7;

interface Week {
  el: HTMLElement;
  title: HTMLElement;
  note: HTMLElement;
  columns: Array<{ value: HTMLElement; bar: HTMLElement; day: HTMLElement }>;
}

function buildWeek(): Week {
  const title = h('h3', '');
  const note = span('sv-dim');
  const columns = Array.from({ length: WEEK_DAYS }, () => ({ value: h('b', ''), bar: h('i', ''), day: span('') }));
  const days = h('div', 'sv-week', ...columns.map((c) => h('div', 'sv-week-day', h('div', 'sv-week-plot', c.value, c.bar), c.day)));
  columns[WEEK_DAYS - 1].bar.className = 'is-today';
  return { el: h('section', 'sv-row sv-sec sv-extra-week', h('div', 'sv-row-head', title, note), days), title, note, columns };
}

/** What a card adds when the screen has room, from the fullest; the first that fits is used. */
const EXTRAS = ['week a b', 'week a', 'week', 'a b', 'a', ''];
/** Bars shorter than this say nothing; taller than this only look big. */
const WEEK_BARS_MIN = 30;
const WEEK_BARS_MAX = 120;

interface SideItem {
  value: string;
  label: string;
  lead?: boolean;
  copy?: boolean;
  after?: string;
}

interface Card {
  el: HTMLElement;
  nameBtn: HTMLButtonElement;
  goal: HTMLSelectElement | null;
  status: HTMLElement;
  ring: Ring;
  side: HTMLElement;
  tips: HTMLInputElement | null;
  tipsBox: HTMLElement | null;
  mapNote: HTMLElement;
  maps: HTMLElement;
  bars: Bar[];
  facts: Fact[];
  week: Week;
  chips: HTMLElement;
  wallet: HTMLElement;
  openBtn: HTMLButtonElement;
  moreBtn: HTMLButtonElement;
}

/** Results of every account of a game, without drawing the game. Stays mounted between updates. */
export class SimpleView {
  readonly root = h('div', 'panel-cell sv-cell');
  private readonly body = h('div', 'eco-body sv-body');
  private readonly top = h('div', 'sv-top');
  private readonly alerts = h('div', 'sv-alerts');
  private readonly grid = h('div', 'sv-grid');
  private readonly details = h('section', 'sv-details');
  private readonly cards = new Map<ProfileId, Card>();
  private buildKey = '';
  private state: ViewerStateSnapshot | null = null;
  private game: GameConfig | null = null;
  private openDetails: ProfileId | null = null;
  private editing: ProfileId | null = null;
  private fullList: { profileId: ProfileId; report: BestHuntReport | null; loading: boolean } | null = null;
  private readonly fullListEl = h('div', 'sv-full-list');
  private detailsKey = '';
  private fitKey = '';
  private parts: DetailParts | null = null;

  constructor(private readonly host: SimpleViewHost) {
    this.root.append(this.body);
    this.body.append(this.top, this.alerts, this.grid, this.details);
    this.details.hidden = true;
  }

  render(state: ViewerStateSnapshot, game: GameConfig, area: Pick<PanelRect, 'x' | 'y' | 'width' | 'height'>): void {
    this.state = state;
    this.game = game;
    const style = this.root.style;
    const px = (n: number): string => `${n}px`;
    if (style.left !== px(area.x)) style.left = px(area.x);
    if (style.top !== px(area.y)) style.top = px(area.y);
    if (style.width !== px(area.width)) style.width = px(area.width);
    if (style.height !== px(area.height)) style.height = px(area.height);
    if (this.body.style.height !== px(area.height)) this.body.style.height = px(area.height);

    const key = JSON.stringify([game.id, state.config.language, game.profileIds]);
    if (key !== this.buildKey) {
      this.buildKey = key;
      this.buildCards(game);
      if (this.openDetails && !game.profileIds.includes(this.openDetails)) this.openDetails = null;
      this.fullList = null;
      this.detailsKey = '';
    }
    this.renderTop(state, game);
    this.renderAlerts(state, game);
    for (const profileId of game.profileIds) {
      const card = this.cards.get(profileId);
      if (!card) continue;
      if (game.id === 'valoridle') this.updateValorCard(card, state, game, profileId);
      else this.updatePokeCard(card, state, game, profileId);
    }
    this.renderDetails(state, game);
    this.fitExtras(JSON.stringify([key, area.width, area.height, this.alerts.offsetHeight]));
  }

  /** Fills the space left under the cards with more information, and takes it back when it would scroll. */
  private fitExtras(key: string): void {
    if (this.root.offsetHeight === 0) return;
    const limit = this.body.clientHeight - parseFloat(getComputedStyle(this.body).paddingBottom);
    const left = (): number => limit - (this.grid.offsetTop + this.grid.offsetHeight);
    if (key === this.fitKey && (!this.grid.dataset.extra || left() >= 0)) return;
    this.fitKey = key;
    this.grid.style.setProperty('--sv-week-bars', `${WEEK_BARS_MIN}px`);
    for (const extra of EXTRAS) {
      this.grid.dataset.extra = extra;
      if (left() >= 0) break;
    }
    const bars = Math.min(WEEK_BARS_MAX, WEEK_BARS_MIN + Math.max(0, left() - 6));
    this.grid.style.setProperty('--sv-week-bars', `${Math.floor(bars)}px`);
  }

  /** Starts renaming an account from outside (F2 on the sidebar uses its own field). */
  rename(profileId: ProfileId): void {
    const card = this.cards.get(profileId);
    if (card) this.startRename(card, profileId);
  }

  private buildCards(game: GameConfig): void {
    this.cards.clear();
    this.grid.dataset.count = String(Math.min(game.profileIds.length, 5));
    this.grid.replaceChildren(
      ...game.profileIds.map((profileId) => {
        const card = this.buildCard(game, profileId);
        this.cards.set(profileId, card);
        return card.el;
      }),
    );
  }

  /** The frame of a card is made once; updates only change the texts, the ring and the bars in it. */
  private buildCard(game: GameConfig, profileId: ProfileId): Card {
    const poke = game.id === 'pokeidle';
    const nameBtn = document.createElement('button');
    nameBtn.type = 'button';
    nameBtn.className = 'sv-name';
    nameBtn.addEventListener('click', () => this.startRename(card, profileId));
    let goal: HTMLSelectElement | null = null;
    let tips: HTMLInputElement | null = null;
    let tipsBox: HTMLElement | null = null;
    if (poke) {
      goal = document.createElement('select');
      goal.className = 'sv-goal';
      goal.setAttribute('aria-label', L`Objetivo da conta`);
      goal.title = L`Objetivo da conta`;
      goal.append(new Option('XP', 'xp'), new Option('Shiny', 'shiny'), new Option('Outland', 'outland'));
      goal.addEventListener('change', () => {
        const value = (goal?.value ?? 'xp') as AccountGoal;
        if (this.game) this.host.run(this.host.api.setAccountGoal(this.game.id, profileId, value));
      });

      tips = document.createElement('input');
      tips.type = 'checkbox';
      tips.className = 'switch';
      tips.setAttribute('role', 'switch');
      tips.addEventListener('change', () => {
        if (this.game && tips) this.host.run(this.host.api.setMapTips(this.game.id, profileId, tips.checked));
      });
      tipsBox = h('label', 'sv-switch', span('', L`Sugerir mapa`), tips);
    }

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn btn-secondary btn-sm';
    openBtn.addEventListener('click', () => this.openAccount(profileId));
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'btn btn-ghost btn-sm sv-more';
    moreBtn.addEventListener('click', () => this.toggleDetails(profileId));

    const ring = buildRing();
    const status = h('div', 'sv-row sv-row--status');
    const side = h('div', 'sv-side');
    const mapNote = span('sv-dim');
    const maps = h('div', 'sv-maps');
    const bars = Array.from({ length: poke ? 3 : 2 }, buildBar);
    const facts = Array.from({ length: poke ? 15 : 12 }, buildFact);
    if (poke) facts.slice(9).forEach((fact, i) => fact.el.classList.add(i < 3 ? 'sv-extra-a' : 'sv-extra-b'));
    const week = buildWeek();
    const chips = h('div', 'sv-chips');
    const wallet = h('div', 'sv-wallet');
    const title = (text: string): HTMLElement => h('h3', '', text);
    const section = (...children: Child[]): HTMLElement => h('section', 'sv-row sv-sec', ...children);
    const barNote = poke ? span('sv-dim sv-note', L`barra cheia: 24 h ou mais`) : null;
    if (barNote) barNote.title = L`Quanto tempo de caça o estoque ainda dá, no ritmo desta sessão.`;

    const el = h(
      'article',
      'sv-card',
      h('div', 'sv-row sv-row--name', nameBtn, goal ? span('sv-goal-box', goal) : null),
      status,
      h('div', 'sv-row sv-row--ring', h('div', 'sv-hero', ring.el, side)),
      section(h('div', 'sv-row-head', span('sv-head-title', title(poke ? L`Mapa` : L`Progresso`), ' ', mapNote), tipsBox), maps),
      section(h('div', 'sv-row-head', title(poke ? L`Suprimentos` : L`Espaço`), barNote), ...bars.map((bar) => bar.el)),
      section(title(poke ? L`Sessão` : L`Conta`), h('div', 'sv-stats', ...facts.map((fact) => fact.el))),
      h('section', 'sv-row sv-sec sv-drops', title(poke ? L`Drops raros` : L`Baús`), chips),
      week.el,
      h('div', 'sv-row sv-foot', wallet, openBtn, moreBtn),
    );
    el.dataset.profile = profileId;

    const card: Card = { el, nameBtn, goal, status, ring, side, tips, tipsBox, mapNote, maps, bars, facts, week, chips, wallet, openBtn, moreBtn };
    return card;
  }

  /** Actions read the state of now, never the one from when the card was built. */
  private openAccount(profileId: ProfileId): void {
    const { state, game } = this;
    if (!state || !game) return;
    const panel = state.panels[`${game.id}:${profileId}`];
    if (panel?.isCrashed || panel?.errorText) {
      this.host.run(this.host.api.recoverPanel(game.id, profileId));
      return;
    }
    this.host.run(this.host.api.setFocusedProfile(profileId));
  }

  private toggleDetails(profileId: ProfileId): void {
    this.openDetails = this.openDetails === profileId ? null : profileId;
    if (this.state && this.game) this.render(this.state, this.game, this.currentArea());
    if (this.openDetails) this.details.scrollIntoView({ block: 'nearest' });
  }

  private currentArea(): Pick<PanelRect, 'x' | 'y' | 'width' | 'height'> {
    const s = this.root.style;
    return { x: parseFloat(s.left) || 0, y: parseFloat(s.top) || 0, width: parseFloat(s.width) || 0, height: parseFloat(s.height) || 0 };
  }

  private startRename(card: Card, profileId: ProfileId): void {
    const { state } = this;
    if (!state || this.editing) return;
    this.editing = profileId;
    const nick = this.game?.id === 'pokeidle' ? (state.pokeIdleSummary.profiles[profileId]?.nick ?? null) : null;
    openRenameField({
      anchor: card.nameBtn,
      state,
      profileId,
      nick,
      api: this.host.api,
      run: this.host.run,
      onClose: (saved) => {
        this.editing = null;
        if (saved) confirmRenamed(card.nameBtn);
        else card.nameBtn.focus();
      },
    });
  }

  private renderTop(state: ViewerStateSnapshot, game: GameConfig): void {
    const lives = state.lives.openChannelIds.length;
    const ram = lives > 0 ? this.host.livesRamBytes() : null;
    const facts: string[] = [];
    if (game.profileIds.length > 1 && game.id === 'pokeidle') {
      const views = game.profileIds.map((id) => ({ id, data: state.pokeIdleSummary.profiles[id] }));
      const hunting = views.filter((v) => v.data?.status === 'hunting' && v.data.session);
      facts.push(L`${hunting.length} de ${game.profileIds.length} caçando`);
      const xp = hunting.reduce((sum, v) => sum + (v.data?.session?.trainerXpPerHour ?? 0), 0);
      if (xp > 0) facts.push(`${short(xp)} XP/h`);
      const shinyAccounts = views.filter((v) => goalOf(game, v.id) === 'shiny');
      if (shinyAccounts.length > 0) {
        facts.push(shinyCount(shinyAccounts.reduce((sum, v) => sum + (v.data?.session?.shiniesCaught ?? 0), 0)));
      }
      if (hunting.length > 0) {
        const allProfit = hunting.every((v) => v.data?.session?.profitPerHour !== null);
        const total = hunting.reduce((sum, v) => sum + ((allProfit ? v.data?.session?.profitPerHour : v.data?.session?.goldPerHour) ?? 0), 0);
        facts.push(`${allProfit ? L`Lucro/h` : L`Ouro bruto/h`} ${short(total)}`);
      }
    }
    patch(this.top, [game.name, facts, lives, ram === null ? null : Math.round(ram / 1e8)], () => {
      const livesBtn =
        lives > 0
          ? (() => {
              const btn = h('button', 'btn btn-ghost btn-sm sv-lives') as HTMLButtonElement;
              btn.type = 'button';
              btn.textContent = L`Lives: ${lives} · ${ram === null ? '—' : `${(ram / 1024 ** 3).toLocaleString(lang(), { maximumFractionDigits: 1, minimumFractionDigits: 1 })} GB`}`;
              btn.title = L`Abre a janela Consumo`;
              btn.addEventListener('click', () => this.host.openUsage());
              return btn;
            })()
          : null;
      return [h('h2', 'sv-title', game.name), facts.length > 0 ? span('sv-top-facts', facts.join(' · ')) : null, livesBtn];
    });
  }

  private renderAlerts(state: ViewerStateSnapshot, game: GameConfig): void {
    const list = state.attention.filter((a) => a.gameId === game.id);
    patch(this.alerts, [state.config.language, list.map((a) => [a.key, a.message, profileName(state, a.profileId)])], () => {
      const rows: Child[] = list.slice(0, 2).map((alert) => {
        const open = h('button', 'btn btn-secondary btn-sm', L`Ver jogo`) as HTMLButtonElement;
        open.type = 'button';
        open.addEventListener('click', () => this.host.run(this.host.api.setFocusedProfile(alert.profileId)));
        return h('div', 'sv-alert', span('sv-alert-text', h('strong', '', `${profileName(state, alert.profileId)}:`), ` ${alert.message}`), open);
      });
      const extra = list.length - 2;
      if (extra > 0) {
        const more = h('button', 'btn btn-ghost btn-sm sv-alert-more', extra === 1 ? L`+1 aviso` : L`+${extra} avisos`) as HTMLButtonElement;
        more.type = 'button';
        more.addEventListener('click', () => this.host.openHome());
        rows.push(more);
      }
      return rows;
    });
    this.alerts.hidden = list.length === 0;
  }

  private updateName(card: Card, state: ViewerStateSnapshot, profileId: ProfileId): void {
    const label = profileName(state, profileId);
    setText(card.nameBtn, label);
    const title = `${label} · ${L`Mudar nome (F2)`}`;
    if (card.nameBtn.title !== title) card.nameBtn.title = title;
  }

  private updateButtons(card: Card, kind: Kind, profileId: ProfileId): void {
    setText(card.openBtn, kind === 'broken' ? L`Recarregar conta` : kind === 'signin' ? L`Abrir jogo` : L`Ver jogo`);
    const needed = kind === 'broken' || kind === 'signin' || kind === 'human';
    card.openBtn.classList.toggle('btn-primary', needed);
    card.openBtn.classList.toggle('btn-secondary', !needed);
    const open = this.openDetails === profileId;
    setText(card.moreBtn, open ? L`Fechar informações` : L`Mais informações`);
    if (card.moreBtn.getAttribute('aria-expanded') !== String(open)) card.moreBtn.setAttribute('aria-expanded', String(open));
    card.el.classList.toggle('is-open', open);
  }

  private setLook(card: Card, kind: Kind, tone: string, goal: AccountGoal): void {
    const { dataset } = card.el;
    if (dataset.kind !== kind) dataset.kind = kind;
    if (dataset.tone !== tone) dataset.tone = tone;
    if (dataset.goal !== goal) dataset.goal = goal;
  }

  private updateStatus(card: Card, kind: Kind, word: string, time: string, right: string): void {
    patch(card.status, [kind, word, time, right], () => [
      span(`sv-dot sv-dot--${KIND_TONE[kind]}`),
      span('sv-status', word),
      time ? span('sv-dim', time) : null,
      right ? span('sv-dim sv-nick', right) : null,
    ]);
  }

  /** What sits beside the ring: a few facts, each with its name under it, or one sentence. */
  private updateSide(card: Card, content: readonly SideItem[] | string): void {
    patch(card.side, [content, this.state?.config.language], () =>
      typeof content === 'string'
        ? [h('p', 'sv-message', content)]
        : content.map((item) =>
            h(
              'div',
              `sv-side-item${item.lead ? ' sv-side-item--lead' : ''}`,
              h('div', '', item.copy ? copyName(item.value) : h('b', '', item.value), item.after ? span('sv-dim', ` ${item.after}`) : null),
              span('sv-dim', item.label),
            ),
          ),
    );
  }

  private updatePokeCard(card: Card, state: ViewerStateSnapshot, game: GameConfig, profileId: ProfileId): void {
    const raw = state.pokeIdleSummary.profiles[profileId];
    const { kind, error, crashed } = pokeKind(state, game, profileId, raw);
    const goal = goalOf(game, profileId);
    // A crashed or signed-out account may still carry old numbers: they are not shown as current.
    const data = kind === 'broken' || kind === 'signin' || kind === 'loading' ? undefined : raw;
    const s = data?.session ?? null;
    const hunting = kind === 'hunting';
    const label = profileName(state, profileId);
    this.setLook(card, kind, KIND_TONE[kind], goal);
    if (this.editing !== profileId) this.updateName(card, state, profileId);
    if (card.goal && document.activeElement !== card.goal && card.goal.value !== goal) card.goal.value = goal;

    const stoppedFor = kind === 'stopped' && data?.lastActivityAt ? spanText(Date.now() - data.lastActivityAt) : null;
    const who = [raw?.nick && raw.nick !== label ? raw.nick : null, data?.ultra ? 'Ultra' : null].filter(Boolean).join(' · ');
    const move = data ? state.autoHunt[profileId] : undefined;
    const step = move?.step ? stepText(move.step) : '';
    // A map change in progress explains the account being out of the hunt, unless it needs the player.
    const word = kind === 'human' ? statusWord(kind) : move?.rescuing ? L`Voltando para a caça...` : step || (stoppedFor ? L`Parado há ${stoppedFor}` : statusWord(kind));
    this.updateStatus(card, kind, word, move?.rescuing && step ? step : s ? L`sessão de ${spanText(s.durationMs)}` : '', who);

    const level = data?.level ?? null;
    const percent = data?.levelPercent ?? null;
    const eta = hunting && data?.xpToNext && s && s.trainerXpPerHour > 0 ? spanText((data.xpToNext / s.trainerXpPerHour) * 3_600_000) : null;
    const levelText = level !== null ? L`Nv ${num(level)}` : '—';
    const percentText = percent !== null ? `${Math.floor(percent)}%` : '';
    const ring = this.ringText(kind, goal, s, crashed);
    setRing(card.ring, {
      ...ring,
      percent,
      spoken: `${ring.value} ${ring.label}${level !== null && percentText ? `. ${L`${levelText}, ${percentText} do caminho para o próximo`}` : ''}`,
    });

    if (kind === 'signin') this.updateSide(card, L`Entre na conta para começar`);
    else if (kind === 'broken') this.updateSide(card, error);
    else if (kind === 'loading') this.updateSide(card, L`Lendo a conta...`);
    else {
      const trainer = hunting && s ? short(s.trainerXpPerHour) : '—';
      const pokemon = hunting && s ? short(s.pokemonXpPerHour) : '—';
      const active = data?.activePokemon ?? null;
      this.updateSide(card, [
        { value: levelText, after: percentText, label: eta ? L`próximo em ${eta}` : L`nível do treinador`, lead: true },
        ...(trainer !== pokemon ? [{ value: trainer, label: L`XP treinador/h` }, { value: pokemon, label: L`XP Pokémon/h` }] : [{ value: trainer, label: L`XP/h` }]),
        active
          ? { value: active.name, copy: true, label: active.level !== null ? L`ativo, Nv ${num(active.level)}` : L`Pokémon ativo` }
          : { value: '—', label: L`Pokémon ativo` },
      ]);
    }

    const tips = tipsOn(game, profileId);
    if (card.tips && card.tipsBox) {
      if (card.tipsBox.hidden !== (goal === 'shiny')) card.tipsBox.hidden = goal === 'shiny';
      if (document.activeElement !== card.tips && card.tips.checked !== tips) card.tips.checked = tips;
    }
    const maps = data?.hunts ?? null;
    const auto = goal !== 'shiny' && game.autoHuntByProfile?.[profileId] === true;
    const estimate = goal !== 'shiny' && tips && maps !== null && !maps.calibrated;
    setText(card.mapNote, auto ? L`Auto XP ligado` : estimate ? L`(estimativa)` : '');
    this.updateMaps(card.maps, this.mapLines(kind, goal, tips, data?.huntName ?? null, maps, s));

    // Balls first for shiny hunters.
    const order: PokeIdleSupplyKind[] = goal === 'shiny' ? ['ball', 'potion', 'revive'] : ['potion', 'ball', 'revive'];
    order.forEach((k, i) => {
      const use = data?.supplyUse?.[k];
      const left = use ? supplyLeft(use) : null;
      setBar(card.bars[i], {
        name: supplyName(k),
        count: !use ? '—' : use.selected ? num(use.stock) : '',
        left: left ? left.text || L`sem previsão` : '',
        percent: use?.selected && use.hoursLeft !== null ? (use.hoursLeft / SUPPLY_BAR_HOURS) * 100 : null,
        tone: left?.tone ?? 'neutral',
      });
    });

    const today = state.history[`${game.id}:${profileId}`]?.days[localDayKey(new Date())];
    const todayValue = goal === 'shiny' ? today?.shiniesCaught : today?.trainerXp;
    const profit = s?.profitPerHour ?? null;
    // Profit is the gold minus what the used items cost, so the cost comes back from the two.
    const spent = s && profit !== null ? Math.max(0, s.gold - (profit * Math.max(s.durationMs, 60_000)) / 3_600_000) : null;
    const gold = (k: PokeIdleSupplyKind): string => {
      const value = data?.spentGold?.[k] ?? null;
      return value !== null ? short(value) : '—';
    };
    setFacts(card.facts, [
      [L`Lucro/h`, profit !== null ? short(profit) : '—', profit !== null && profit < 0],
      [L`Ouro bruto/h`, s ? short(s.goldPerHour) : '—'],
      [L`Gasto`, spent !== null ? short(spent) : '—'],
      [L`Abates`, s ? num(s.kills) : '—'],
      [L`Abates/h`, s ? num(s.killsPerHour) : '—'],
      [L`Capturas`, s ? num(s.captures) : '—'],
      [L`Shinies vistos`, s ? num(s.shiniesSeen) : '—'],
      [L`Shinies pegos`, s ? num(s.shiniesCaught) : '—'],
      [goal === 'shiny' ? L`Shinies hoje` : L`XP hoje`, todayValue !== undefined ? short(todayValue) : '—'],
      [L`Gasto poções`, gold('potion')],
      [L`Gasto bolas`, gold('ball')],
      [L`Caçando hoje`, today?.huntedMs !== undefined ? spanText(today.huntedMs) : '—'],
      [L`XP por abate`, s ? short(s.xpPerKill) : '—'],
      [L`Shinies 7 dias`, num(daySeries(state.history, [`${game.id}:${profileId}`], 'shiniesCaught', lastDays(new Date(), WEEK_DAYS)).totals.reduce((sum, n) => sum + n, 0))],
      [L`Gasto revives`, gold('revive')],
    ]);
    this.updateWeek(card, state, `${game.id}:${profileId}`, goal === 'shiny' ? 'captures' : 'trainerXp');

    const names = getEcoTranslations(state.config.language ?? 'pt-BR').poke.dropNames;
    this.updateDrops(card, profileId, s ? s.drops.map((d) => `${names[d.id]} ×${num(d.count)}`) : null);
    this.updateWallet(card, [
      [L`Ouro`, typeof data?.gold === 'number' ? short(data.gold) : '—'],
      [L`Diamantes`, typeof data?.diamonds === 'number' ? num(data.diamonds) : '—'],
    ]);
    this.updateButtons(card, kind, profileId);
  }

  /** One bar per day of the last week, each with its number. Today is still running, so the mean leaves it out. */
  private updateWeek(card: Card, state: ViewerStateSnapshot, key: string, metric: HistoryMetric): void {
    const { week } = card;
    const days = lastDays(new Date(), WEEK_DAYS);
    const series = daySeries(state.history, [key], metric, days);
    const { average } = compareToday(series);
    const max = Math.max(...series.totals);
    setText(week.title, metric === 'captures' ? L`Capturas em 7 dias` : L`XP em 7 dias`);
    setText(week.note, average ? L`média ${short(Math.round(average))} por dia` : '');
    week.columns.forEach((column, i) => {
      const value = series.totals[i];
      // Three digits are enough here, and they fit the narrow column: "283 M", "1,2 B".
      setText(column.value, value > 0 ? short(Number(value.toPrecision(3))).replace(/[.,]0(?=\s|$)/, '') : series.recorded[i] ? '0' : '—');
      const height = value > 0 ? `max(3px, calc(var(--sv-week-bars) * ${(value / max).toFixed(3)}))` : '0px';
      if (column.bar.dataset.height !== height) {
        column.bar.dataset.height = height;
        column.bar.style.height = height;
      }
      setText(column.day, i === WEEK_DAYS - 1 ? L`hoje` : formatDay(days[i], lang(), 'weekday').replace('.', ''));
    });
  }

  /** The number in the middle of the ring and its caption, or the state when there is no pace. */
  private ringText(kind: Kind, goal: AccountGoal, s: PokeIdleSessionTotals | null, crashed: boolean): Pick<RingData, 'value' | 'label' | 'words'> {
    const word = (value: string, label = ''): Pick<RingData, 'value' | 'label' | 'words'> => ({ value, label, words: true });
    if (kind === 'human') return word(L`Pede verificação`);
    if (kind === 'stopped') return word(L`Parado`, L`sem caçar`);
    if (kind === 'city') return word(L`Fora da caça`);
    if (kind === 'signin') return word(L`Sem login`);
    if (kind === 'broken') return word(crashed ? L`Travou` : L`Não abriu`);
    if (kind === 'loading') return word(L`Lendo`);
    if (goal === 'shiny') return { value: s ? num(s.shiniesCaught) : '—', label: s?.shiniesCaught === 1 ? L`shiny capturado` : L`shinies capturados` };
    if (goal === 'outland') return { value: s ? num(s.killsPerHour) : '—', label: L`abates/h` };
    return { value: s ? short(s.trainerXpPerHour) : '—', label: L`XP/h` };
  }

  /** At most two rare drops by name; the rest is one click away, so the card never grows. */
  private updateDrops(card: Card, profileId: ProfileId, items: readonly string[] | null): void {
    patch(card.chips, [items, this.state?.config.language], () => {
      if (!items) return [span('sv-dim', '—')];
      if (items.length === 0) return [span('sv-dim', L`Nenhum na sessão`)];
      const named = items.slice(0, items.length > 2 ? 1 : 2);
      const rest = items.slice(named.length);
      const chips: Child[] = named.map((text) => span('sv-chip', text));
      if (rest.length > 0) {
        const more = h('button', 'sv-chip sv-chip--more', L`mais ${rest.length}`) as HTMLButtonElement;
        more.type = 'button';
        more.title = rest.join(', ');
        more.addEventListener('click', () => {
          if (this.openDetails !== profileId) this.toggleDetails(profileId);
        });
        chips.push(more);
      }
      return chips;
    });
  }

  private updateWallet(card: Card, items: ReadonlyArray<readonly [label: string, value: string]>): void {
    patch(card.wallet, items, () => items.map(([label, value]) => span('', `${label} `, h('b', '', value))));
  }

  private updateMaps(el: HTMLElement, lines: readonly MapLine[]): void {
    patch(el, [lines, this.state?.config.language], () =>
      lines.map((line) =>
        line.note !== undefined
          ? h('p', 'sv-dim', line.note)
          : h(
              'div',
              `sv-map${line.current ? ' sv-map--current' : ''}`,
              span('sv-map-tag', line.tag),
              span('sv-map-name', line.copy ? copyName(line.name) : line.name),
              span('sv-map-rate', line.rate, line.gain ? span(line.better ? 'sv-map-gain' : 'sv-map-loss', ` ${line.gain}`) : null),
            ),
      ),
    );
  }

  /** The current hunt and the two best safe ones, never more than three lines. */
  private mapLines(kind: Kind, goal: AccountGoal, tips: boolean, huntName: string | null, maps: HuntSummary | null, s: PokeIdleSessionTotals | null): MapLine[] {
    const current = maps?.current ?? null;
    const top = maps?.top ?? [];
    const best = goal !== 'shiny' && tips && current !== null && top[0]?.slug === current.slug;
    const now: MapLine = {
      tag: L`Agora`,
      name: current?.name ?? huntName ?? (kind === 'city' ? L`Fora da caça` : '—'),
      copy: current !== null || huntName !== null,
      rate: current ? huntRate(current, goal) : '',
      gain: best ? L`o melhor` : '',
      better: best,
      current: true,
    };
    const note = (text: string): MapLine => ({ tag: '', name: '', note: text });
    if (goal === 'shiny') {
      // No XP map is suggested to shiny hunters: what matters to them is how rare the finds are.
      const oneIn = (found: number): string => (s && found > 0 ? L`1 a cada ${num(Math.round(s.kills / found))} abates` : '—');
      return [now, { tag: L`Captura`, name: oneIn(s?.captures ?? 0) }, { tag: 'Shiny', name: s?.shiniesSeen === 0 ? L`nenhum visto na sessão` : oneIn(s?.shiniesSeen ?? 0) }];
    }
    if (!tips) return [now, note(L`Sugestões de mapa desligadas.`)];
    if (kind === 'loading' || kind === 'signin' || kind === 'broken') return [now];
    if (top.length === 0) return [now, note(L`Esperando os mapas do jogo`)];
    const others = top
      .filter((hunt) => hunt.slug !== current?.slug)
      .slice(0, 2)
      .map((hunt): MapLine => {
        const gain = gainOver(hunt, current, goal) ?? 0;
        return {
          tag: `${top.indexOf(hunt) + 1}º`,
          name: hunt.name,
          copy: true,
          rate: huntRate(hunt, goal),
          gain: gain === 0 ? '' : gain > 0 ? `+${num(gain)}%` : `−${num(-gain)}%`,
          better: gain > 0,
        };
      });
    return [now, ...others];
  }

  private updateValorCard(card: Card, state: ViewerStateSnapshot, game: GameConfig, profileId: ProfileId): void {
    const save: ValorIdleSummary | undefined = state.valorIdle.profiles[profileId];
    const panel = state.panels[`${game.id}:${profileId}`];
    const kind: Kind = panel?.isCrashed || panel?.errorText ? 'broken' : save ? 'hunting' : 'loading';
    const read = kind === 'hunting' && save ? save : null;
    if (this.editing !== profileId) this.updateName(card, state, profileId);

    // The bag is the one number of this game with a real total, and a full bag loses the loot.
    const toneOf = (used: number, cap: number): BarData['tone'] => (cap <= 0 || used < cap * 0.95 ? 'neutral' : used >= cap ? 'danger' : 'warn');
    const bagTone = read ? toneOf(read.items, read.itemCap) : 'neutral';
    this.setLook(card, kind, read ? (bagTone === 'neutral' ? 'ok' : bagTone) : KIND_TONE[kind], 'xp');
    const vipLeft = read?.vipEnd ? read.vipEnd - Date.now() : 0;
    this.updateStatus(card, kind, read ? L`Jogando` : statusWord(kind), '', read ? (vipLeft > 0 ? L`VIP por ${spanText(vipLeft)}` : L`Sem VIP`) : '');

    const ring: Pick<RingData, 'value' | 'label' | 'words'> = read
      ? { value: `${num(read.items)}/${num(read.itemCap)}`, label: bagTone === 'danger' ? L`mochila cheia` : bagTone === 'warn' ? L`mochila quase cheia` : L`itens na mochila` }
      : { value: kind === 'broken' ? (panel?.isCrashed ? L`Travou` : L`Não abriu`) : L`Lendo`, label: '', words: true };
    setRing(card.ring, { ...ring, percent: read && read.itemCap > 0 ? (read.items / read.itemCap) * 100 : null, spoken: `${ring.value} ${ring.label}`.trim() });

    if (kind === 'broken') this.updateSide(card, panel?.isCrashed ? L`A conta travou.` : L`A conta não carregou.`);
    else if (!read) this.updateSide(card, L`Entre na conta do ValorIdle aqui no hub. A primeira leitura leva até 1 minuto.`);
    else {
      this.updateSide(card, [
        { value: short(read.xpPerMinute), label: L`XP por minuto`, lead: true },
        { value: short(read.goldPerMinute), label: L`ouro por minuto` },
        { value: num(read.partyLevel), label: L`nível do time` },
      ]);
    }

    card.maps.classList.add('sv-maps--wide');
    this.updateMaps(card.maps, [
      { tag: L`Agora`, name: read ? L`Fase ${read.stage}` : '—', current: true },
      { tag: L`Fronteira`, name: read ? L`Fase ${read.frontier}` : '—' },
      { tag: L`Melhor XP`, name: read ? bestStage(read) : '—', ...(read?.stages[0] ? { rate: `${read.stages[0].seconds} s` } : {}) },
      { tag: L`Tempo por fase`, name: read ? stageTime(read) : '—' },
      { tag: L`Próximos baús`, name: read ? nextChests(read) : '—' },
    ]);
    const boost = (end: number | null): string => (end !== null && end > Date.now() ? spanText(end - Date.now()) : L`desligado`);
    const space = (name: string, used: number | undefined, cap: number | undefined): BarData =>
      used === undefined || !cap
        ? { name, count: '—', left: '', percent: null, tone: 'neutral' }
        : { name, count: `${num(used)}/${num(cap)}`, left: used >= cap ? L`sem espaço` : L`cabem mais ${num(cap - used)}`, percent: (used / cap) * 100, tone: toneOf(used, cap) };
    setBar(card.bars[0], space(L`Mochila`, read?.items, read?.itemCap));
    setBar(card.bars[1], space(L`Heróis`, read?.heroes, read?.heroCap));
    setFacts(card.facts, [
      [L`Itens novos`, read ? num(read.newItems) : '—'],
      [L`Heróis novos`, read ? num(read.newHeroes) : '—'],
      [L`Fragmentos`, read ? short(read.fragments) : '—'],
      [L`Masmorras hoje`, read ? L`${dungeonsToday(read)} de 2` : '—'],
      [L`Boost de EXP`, read ? boost(read.boosts.xp) : '—'],
      [L`Boost de ouro`, read ? boost(read.boosts.gold) : '—'],
      [read?.king?.kind === 'rainha' ? L`Rainha` : L`Rei`, read?.king ? L`Nv ${num(read.king.level)}` : '—'],
      [L`Lutas de arena`, read ? L`sobram ${arenaLeft(read)}` : '—'],
      [L`Chefe da guild`, read && guildBossLeft(read) !== null ? L`sobram ${guildBossLeft(read)}` : '—'],
      [L`Jogado hoje`, read ? playedToday(read) : '—'],
      ['Pets', read ? num(read.pets) : '—'],
      [L`XP do passe`, read ? num(read.passXp) : '—'],
    ]);

    const chestNames: Array<[ValorChest, string]> = [['branco', L`Branco`], ['azul', L`Azul`], ['dourado', L`Dourado`], ['vermelho', L`Vermelho`]];
    const chests = read ? chestNames.filter(([id]) => read.chests[id] > 0).map(([id, name]) => `${name} ×${num(read.chests[id])}`) : null;
    if (chests && read && read.dungeonChests > 0) chests.push(`${L`De masmorra`} ×${num(read.dungeonChests)}`);
    patch(card.chips, [chests, state.config.language], () =>
      !chests ? [span('sv-dim', '—')] : chests.length === 0 ? [span('sv-dim', L`Nenhum`)] : chests.map((text) => span('sv-chip', text)),
    );
    this.updateWeek(card, state, `${game.id}:${profileId}`, 'heroXp');
    this.updateWallet(card, [[L`Ouro`, read ? short(read.gold) : '—']]);
    this.updateButtons(card, kind, profileId);
  }

  private renderDetails(state: ViewerStateSnapshot, game: GameConfig): void {
    const profileId = this.openDetails;
    if (this.details.hidden !== (profileId === null)) this.details.hidden = profileId === null;
    if (profileId === null) {
      // Closed details leave nothing behind: the full list alone can be thousands of elements.
      if (this.detailsKey) {
        this.detailsKey = '';
        this.parts = null;
        this.fullList = null;
        this.fullListEl.replaceChildren();
        this.details.replaceChildren();
      }
      return;
    }
    const goal = game.id === 'pokeidle' ? goalOf(game, profileId) : 'xp';
    const key = JSON.stringify([profileId, game.id, goal, state.config.language]);
    if (key !== this.detailsKey) {
      this.detailsKey = key;
      this.buildDetails(game, profileId, goal);
    }
    const parts = this.parts;
    if (!parts) return;
    setText(parts.title, `${profileName(state, profileId)} · ${L`Mais informações`}`);
    if (game.id === 'valoridle') this.updateValorDetails(state, profileId, parts);
    else this.updatePokeDetails(state, profileId, goal, parts);
  }

  /**
   * The frame of the details is made once per account and goal; updates only refill the parts, so
   * the focused button, the scroll and the full map list stay where they are.
   */
  private buildDetails(game: GameConfig, profileId: ProfileId, goal: AccountGoal): void {
    const button = (label: string, className: string, onClick: () => void): HTMLButtonElement => {
      const btn = h('button', className, label) as HTMLButtonElement;
      btn.type = 'button';
      btn.addEventListener('click', onClick);
      return btn;
    };
    const parts: DetailParts = {
      title: h('h3', ''),
      left: h('div', 'sv-details-part'),
      right: h('div', 'sv-details-part'),
      fullBtn: button('', 'btn btn-secondary btn-sm', () => this.loadFullList(profileId)),
      actionBtn: null,
    };
    if (this.fullList?.profileId !== profileId) {
      this.fullList = null;
      this.fullListEl.replaceChildren();
    }
    const close = button(L`Fechar informações`, 'btn btn-ghost btn-sm', () => this.toggleDetails(profileId));
    const head = h('header', 'sv-details-head', parts.title, close);
    let leftCol: HTMLElement | null;
    let rightCol: HTMLElement;
    if (game.id === 'valoridle') {
      parts.actionBtn = button(L`Analisar novos`, 'btn btn-primary btn-sm', () => this.host.run(this.host.api.valorAnalyze(profileId)));
      parts.actionBtn.title = L`Testa em luta os itens e heróis novos. Nada é trocado no jogo.`;
      leftCol = h('div', 'sv-details-col', h('h4', '', L`Conta`), parts.left);
      rightCol = h('div', 'sv-details-col sv-analysis', h('div', 'sv-row-head', h('h4', '', L`Melhor time com o que chegou`), parts.actionBtn), parts.right);
    } else {
      leftCol = goal !== 'shiny' ? h('div', 'sv-details-col', h('h4', '', goal === 'outland' ? L`Melhores mapas da Outland` : L`Melhores mapas para XP`), parts.left, parts.fullBtn, this.fullListEl) : null;
      rightCol = h('div', 'sv-details-col', parts.right);
    }
    this.parts = parts;
    this.details.replaceChildren(head, h('div', 'sv-details-cols', leftCol, rightCol));
  }

  private loadFullList(profileId: ProfileId): void {
    this.fullList = { profileId, report: null, loading: true };
    if (this.parts) this.parts.fullBtn.hidden = true;
    this.fullListEl.replaceChildren(h('p', 'sv-dim', L`Lendo a conta...`));
    this.host.run(
      this.host.api.getHuntRanking(profileId).then((report) => {
        if (this.fullList?.profileId !== profileId) return;
        this.fullList = { profileId, report, loading: false };
        // Filled once: later updates leave it alone, so reading it is never interrupted.
        this.fullListEl.replaceChildren(report ? huntTable(goalHunts(report.hunts, this.game ? goalOf(this.game, profileId) : 'xp')) : h('p', 'sv-dim', L`Esperando os mapas do jogo`));
      }),
    );
  }

  private updatePokeDetails(state: ViewerStateSnapshot, profileId: ProfileId, goal: AccountGoal, parts: DetailParts): void {
    const data = state.pokeIdleSummary.profiles[profileId];
    const maps = data?.hunts ?? null;
    const language = state.config.language;
    if (goal !== 'shiny') {
      const listed = maps ? [...maps.top, ...(maps.current && !maps.top.some((x) => x.slug === maps.current?.slug) ? [maps.current] : [])] : [];
      patch(parts.left, [maps, goal, data?.outland, language], () => [
        ...(goal === 'outland' ? outlandLines(data?.outland ?? null, maps?.current ?? null) : []),
        maps ? huntTable(listed) : h('p', 'sv-dim', L`Esperando os mapas do jogo`),
        maps && maps.levelsToCap <= 0
          ? h('p', 'sv-note', L`Pokémon no limite de nível (treinador +5). O XP continua inteiro, mas acima disso o jogo não deixa usar ele.`)
          : null,
        maps
          ? h(
              'p',
              'sv-note sv-dim',
              maps.calibrated
                ? L`XP por abate é exato. Abates/h é medido onde você já caçou 5 minutos e estimado nos outros, pela força do seu Pokémon, tipos e tipo do dia.`
                : L`Ainda sem medida da força do seu Pokémon: os abates/h são uma estimativa inicial. Melhora após 5 minutos caçando.`,
            )
          : null,
      ]);
      const total = maps?.total ?? 0;
      setText(parts.fullBtn, L`Ver todos os ${total} mapas`);
      parts.fullBtn.hidden = !maps || total <= listed.length || this.fullList?.profileId === profileId;
    }
    const t = getEcoTranslations(language ?? 'pt-BR');
    const s = data?.session ?? null;
    patch(parts.right, [data?.supplies, s, data?.ultra, Boolean(data?.nick), language], () => {
      const fact = (label: string, value: string): HTMLElement => h('div', 'sv-fact', span('', label), span(''), span('sv-num', value));
      const supplies = (data?.supplies ?? []).map((item) =>
        h(
          'div',
          `sv-fact${item.selected && item.count === 0 ? ' sv-text--danger' : ''}`,
          span('', item.name),
          span('sv-dim', item.selected ? L`na automação` : L`só na mochila`),
          span('sv-num', num(item.count)),
        ),
      );
      return [
        h('h4', '', L`Suprimentos`),
        supplies.length > 0 ? h('div', 'sv-facts', ...supplies) : h('p', 'sv-dim', L`Nenhum suprimento lido ainda.`),
        h('h4', '', L`Sessão`),
        s
          ? h(
              'div',
              'sv-facts',
              fact(L`Tempo`, spanText(s.durationMs)),
              fact(L`XP por abate`, num(s.xpPerKill)),
              fact(L`XP do treinador`, num(s.trainerXp)),
              fact(L`XP do Pokémon`, num(s.pokemonXp)),
              fact(L`Ouro bruto`, num(s.gold)),
              s.profitPerHour !== null ? fact(L`Lucro/h`, num(s.profitPerHour)) : null,
              fact(L`Abates`, num(s.kills)),
              fact(L`Capturas`, num(s.captures)),
              fact(L`Shinies vistos`, num(s.shiniesSeen)),
              fact(L`Shinies capturados`, num(s.shiniesCaught)),
              ...s.drops.map((d) => fact(t.poke.dropNames[d.id], num(d.count))),
            )
          : h('p', 'sv-dim', L`Comece uma caça para ver a sessão.`),
        data?.nick && data.ultra === false
          ? h('p', 'sv-note', L`Para economizar ainda mais, ligue no jogo: Configurações › Desempenho › ULTRA Economia.`)
          : null,
      ];
    });
  }

  private updateValorDetails(state: ViewerStateSnapshot, profileId: ProfileId, parts: DetailParts): void {
    const save = state.valorIdle.profiles[profileId];
    const { analysis } = state.valorIdle;
    const language = state.config.language;
    patch(parts.left, [save, language], () => {
      const fact = (label: string, value: string): HTMLElement => h('div', 'sv-fact', span('', label), span(''), span('sv-num', value));
      return save
        ? [
            h(
              'div',
              'sv-facts',
              fact(L`Fronteira`, String(save.frontier)),
              fact(L`Fase ${save.stage}`, ''),
              fact(L`Nível do time`, String(save.partyLevel)),
              fact(L`Itens`, `${save.items}/${save.itemCap}`),
              fact(L`Heróis`, `${save.heroes}/${save.heroCap}`),
              fact(L`Ouro`, `${num(save.gold)} · ${short(save.goldPerMinute)}/min`),
            ),
          ]
        : [h('p', 'sv-dim', L`Entre na conta do ValorIdle aqui no hub. A primeira leitura leva até 1 minuto.`)];
    });
    if (!parts.actionBtn) return;
    setText(parts.actionBtn, analysis.running ? L`Analisando…` : L`Analisar novos`);
    parts.actionBtn.disabled = analysis.running;
    const pending = save ? save.newItems + save.newHeroes : 0;
    patch(parts.right, [analysis, pending, language], () => {
      const { result } = analysis;
      const pct = (value: number): string => `${Math.round(value * 100)}%`;
      const fact = (label: string, value: string): HTMLElement => h('div', 'sv-fact', span('', label), span(''), span('sv-num', value));
      return [
        analysis.running
          ? h('p', 'sv-dim', L`Simulando as lutas. Costuma levar de 1 a 4 minutos; em PC com poucos núcleos, até 20.`)
          : analysis.error
            ? h('p', 'sv-note sv-text--warn', analysis.error)
            : !result
              ? h('p', 'sv-dim', L`${pending} item(ns) e herói(s) novos esperando análise.`)
              : null,
        result && !analysis.running
          ? h(
              'div',
              'sv-facts',
              fact(L`XP/min no farm`, `${short(result.before.farm)} → ${short(result.after.farm)}`),
              fact(L`Vitória no chefe ${result.bossStage}`, `${pct(result.before.boss)} → ${pct(result.after.boss)}`),
              fact(L`Vitória no chefe ${result.nextBossStage}`, `${pct(result.before.nextBoss)} → ${pct(result.after.nextBoss)}`),
            )
          : null,
        result && !analysis.running
          ? result.steps.length > 0
            ? h('ol', 'sv-steps', ...result.steps.map((step) => h('li', '', step)))
            : h('p', '', L`Nenhuma troca: o time de hoje continua o melhor.`)
          : null,
      ];
    });
  }
}

/** The hunt list of the details and of the best-map window. */
export function huntTable(hunts: readonly HuntForecast[]): HTMLElement {
  const pokemonColumn = hunts.some((hunt) => !sameShortNumber(hunt.trainerXpPerHour, hunt.pokemonXpPerHour, lang()));
  const head = [L`Mapa`, L`XP/abate`, L`Abates/h`, pokemonColumn ? L`XP treinador/h` : L`XP/h`, ...(pokemonColumn ? [L`XP Pokémon/h`] : []), L`Ouro bruto/h`];
  return h(
    'div',
    'sv-table-wrap',
    h(
      'table',
      'hunt-table',
      h('thead', '', h('tr', '', ...head.map((name) => h('th', '', name)))),
      h(
        'tbody',
        '',
        ...hunts.map((hunt) => {
          const risky = hunt.danger >= 1.5;
          const notes = [
            L`Nv ${num(hunt.level)}`,
            hunt.current ? L`Você está aqui` : null,
            hunt.measured ? L`Medido` : L`Estimado`,
            hunt.dayType ? L`Tipo do dia: selvagem 2× mais forte` : null,
            risky ? L`Risco de desmaiar: bate ${Math.round(hunt.danger * 10) / 10}× o que aguenta bem` : null,
          ].filter(Boolean);
          return h(
            'tr',
            hunt.current ? 'is-current' : '',
            h('td', '', h('strong', '', copyName(hunt.name)), h('small', risky ? 'is-risky' : '', notes.join(' · '))),
            h('td', '', num(hunt.trainerXpPerKill)),
            h('td', '', num(hunt.killsPerHour)),
            h('td', '', h('strong', '', short(hunt.trainerXpPerHour))),
            pokemonColumn ? h('td', '', short(hunt.pokemonXpPerHour)) : null,
            h('td', '', short(hunt.goldPerHour)),
          );
        }),
      ),
    ),
  );
}
