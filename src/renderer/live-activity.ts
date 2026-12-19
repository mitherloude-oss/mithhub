import type { LiveDay } from '../shared/live-log.js';
import type { LiveBonus, LiveRedemption } from '../shared/live-redeem.js';
import type { LivePlatform } from '../shared/lives.js';
import type { ViewerStateSnapshot } from '../shared/types.js';
import { button, h } from './eco-views.js';
import { lastDays } from './home-math.js';
import { L } from './messages.js';
import { spanText } from './simple-view.js';

const RANGES = [7, 30, 90] as const;
const DAYS_LISTED = 7;

const lang = (): string => document.documentElement.lang || 'pt-BR';
export const num = (value: number): string => Math.round(value).toLocaleString(lang());
const shortDay = (key: string): string => `${key.slice(8)}/${key.slice(5, 7)}`;

export const platformName = (platform: LivePlatform): string => (platform === 'twitch' ? 'Twitch' : 'Kick');

export function bonusName(bonus: LiveBonus): string {
  return { xp: L`+15% XP`, capture: L`+15% Captura`, shiny: L`+15% Shiny` }[bonus];
}

/** "AxT (Kick)": the stream whose points were used. */
export function redemptionPlace({ channelId, name }: LiveRedemption): string {
  const [platform, slug] = channelId.split(':');
  return `${name ?? slug} (${platformName(platform as LivePlatform)})`;
}

/** Only the hour for today, the day too for the others. */
export function redemptionTime(at: number): string {
  const date = new Date(at);
  const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  return isToday(date) ? date.toLocaleTimeString(lang(), time) : date.toLocaleString(lang(), { day: '2-digit', month: '2-digit', ...time });
}

const isToday = (date: Date): boolean => date.toDateString() === new Date().toDateString();

/** All channels together, or only the ones of a platform ("twitch:"). */
export const sumOf = (amounts: Record<string, number> | undefined, prefix = ''): number =>
  Object.entries(amounts ?? {}).reduce((sum, [id, n]) => (id.startsWith(prefix) ? sum + n : sum), 0);

/** Writes only when it changed, so an update costs nothing and never moves the selection. */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

class Fact {
  readonly root: HTMLElement;
  private readonly value = h('strong', 'lv-fact-value');
  private readonly note = h('span', 'lv-fact-note');

  constructor(label: string) {
    this.root = h('div', 'lv-fact', h('span', 'lv-fact-label', label), this.value, this.note);
  }

  set(value: string, note = ''): void {
    setText(this.value, value);
    setText(this.note, note);
    this.note.hidden = note === '';
  }
}

/** What the streams earned: today at a glance, and the days before it. */
export class LiveActivityPanel {
  readonly root = h('div', 'lv-side');
  private readonly points: Fact;
  private readonly chests: Fact;
  private readonly watched: Fact;
  private readonly playing: Fact;
  private readonly rangeButtons: HTMLButtonElement[];
  private readonly total = h('strong', 'lv-total');
  private readonly rangeLabel = h('span', 'lv-fact-label');
  private readonly best = h('span', 'lv-fact-note');
  private readonly chart = h('div', 'lv-chart');
  private readonly axis: HTMLElement;
  private readonly readout = h('span', '');
  private readonly firstDay = h('span', '');
  private readonly empty: HTMLElement;
  private readonly list = h('ul', 'lv-days');
  private readonly redeemed = h('p', 'lv-fact-note');
  private readonly redeemedList = h('ul', 'lv-days lv-redeemed');
  private redeemedSignature = '';
  private range: number = RANGES[0];
  private signature = '';
  private days: Record<string, LiveDay> = {};

  constructor() {
    this.points = new Fact(L`Pontos`);
    this.chests = new Fact(L`Baús`);
    this.watched = new Fact(L`Tempo assistido`);
    this.playing = new Fact(L`Tocando agora`);
    this.empty = h('p', 'lv-note', L`Os ganhos aparecem aqui conforme as lives tocam.`);
    this.rangeButtons = RANGES.map((days) =>
      button(L`${days} dias`, 'view-seg-btn', () => {
        this.range = days;
        this.drawHistory();
      }),
    );
    const ranges = h('div', 'view-seg', ...this.rangeButtons);
    ranges.setAttribute('role', 'group');
    ranges.setAttribute('aria-label', L`Período do histórico`);
    this.chart.setAttribute('role', 'img');
    this.chart.addEventListener('pointerover', (event) => {
      const tip = (event.target as HTMLElement).closest<HTMLElement>('.lv-slot')?.dataset.tip;
      if (tip) setText(this.readout, tip);
    });
    this.chart.addEventListener('pointerleave', () => setText(this.readout, ''));
    this.axis = h('div', 'lv-axis', this.firstDay, this.readout, h('span', '', L`hoje`));
    this.root.append(
      h('section', 'lv-card', h('h2', 'lv-title', L`Hoje`), h('div', 'lv-facts', this.points.root, this.chests.root, this.watched.root, this.playing.root)),
      h('section', 'lv-card', h('div', 'lv-card-head', h('h2', 'lv-title', L`Resgates`), this.redeemed), this.redeemedList),
      h(
        'section',
        'lv-card',
        h('div', 'lv-card-head', h('h2', 'lv-title', L`Histórico`), ranges),
        h('div', 'lv-history-total', h('div', '', this.rangeLabel, this.total), this.best),
        this.chart,
        this.axis,
        this.list,
        this.empty,
      ),
    );
  }

  render(state: ViewerStateSnapshot): void {
    const { activity, openChannelIds, panels } = state.lives;
    const [todayKey] = lastDays(new Date(), 1);
    const today: LiveDay | undefined = activity.days[todayKey];
    const twitch = sumOf(today?.points, 'twitch:');
    const kick = sumOf(today?.points, 'kick:');
    const rewards = sumOf(today?.chests, 'kick:');
    this.points.set(`+${num(twitch + kick)}`, twitch > 0 && kick > 0 ? L`Twitch ${num(twitch)}, Kick ${num(kick)}` : '');
    this.chests.set(num(sumOf(today?.chests, 'twitch:')), rewards > 0 ? L`e a recompensa diária da Kick` : '');
    this.watched.set(spanText(sumOf(today?.watchedMs)), L`Soma dos canais`);
    const playing = openChannelIds.filter((id) => ['playing', 'player-muted'].includes(panels[id]?.playerStatus ?? '')).length;
    this.playing.set(L`${playing} de ${openChannelIds.length}`);

    this.renderRedeemed(state);

    // Watched time moves every few seconds; a whole minute is what shows.
    const shown = Object.entries(activity.days).map(([day, d]) => [day, d.points, d.chests, Math.floor(sumOf(d.watchedMs) / 60_000)]);
    const signature = JSON.stringify([todayKey, shown]);
    if (signature === this.signature) return;
    this.signature = signature;
    this.days = activity.days;
    this.drawHistory();
  }

  /** What the points bought, newest first. */
  private renderRedeemed(state: ViewerStateSnapshot): void {
    const { redemptions, accounts } = state.lives;
    const today = redemptions.filter(({ at }) => isToday(new Date(at)));
    const spent = today.reduce((sum, { cost }) => sum + cost, 0);
    setText(this.redeemed, today.length === 0 ? L`Nenhum hoje` : today.length === 1 ? L`1 hoje, ${num(spent)} pontos` : L`${today.length} hoje, ${num(spent)} pontos`);
    this.redeemedList.hidden = redemptions.length === 0;
    const names = new Map(state.config.profiles.map(({ id, label }) => [id, label]));
    const signature = JSON.stringify([redemptions, [...names], accounts.length, new Date().toDateString()]);
    if (signature === this.redeemedSignature) return;
    this.redeemedSignature = signature;
    this.redeemedList.replaceChildren(
      ...redemptions.map((one) =>
        h(
          'li',
          'lv-redeemed-row',
          h('strong', '', bonusName(one.bonus)),
          h('span', '', redemptionTime(one.at)),
          h('span', 'lv-redeemed-place', [redemptionPlace(one), names.get(one.account) ?? L`Separada dos jogos`].join(' · ')),
          h('span', '', L`${num(one.cost)} pontos`),
        ),
      ),
    );
  }

  private drawHistory(): void {
    this.rangeButtons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(RANGES[i] === this.range)));
    const keys = lastDays(new Date(), this.range);
    const values = keys.map((key) => sumOf(this.days[key]?.points));
    const total = values.reduce((sum, n) => sum + n, 0);
    const top = Math.max(...values);
    setText(this.rangeLabel, L`Pontos em ${this.range} dias`);
    setText(this.total, `+${num(total)}`);
    const best = top > 0 ? L`Melhor dia: +${num(top)} em ${shortDay(keys[values.indexOf(top)])}` : '';
    setText(this.best, best);
    setText(this.firstDay, shortDay(keys[0]));
    this.chart.setAttribute('aria-label', [L`Pontos por dia`, best].filter(Boolean).join('. '));

    // The same bars stay and only change height; other ones appear when the period changes.
    if (this.chart.childElementCount !== keys.length) {
      this.chart.replaceChildren(...keys.map(() => h('span', 'lv-slot', h('i', 'lv-bar'))));
    }
    keys.forEach((key, i) => {
      const slot = this.chart.children[i] as HTMLElement;
      slot.dataset.tip = `${shortDay(key)}: +${num(values[i])}`;
      (slot.firstElementChild as HTMLElement).style.height = `${values[i] > 0 ? Math.max(3, (values[i] / top) * 100) : 0}%`;
    });

    // Today is in the card above, so the list starts yesterday.
    const earlier = lastDays(new Date(), DAYS_LISTED + 1).reverse().slice(1).filter((key) => this.days[key]);
    this.list.replaceChildren(
      ...earlier.map((key) => {
        const day = this.days[key];
        const chests = sumOf(day.chests, 'twitch:');
        return h(
          'li',
          'lv-day',
          h('span', 'lv-day-name', this.dayName(key)),
          h('strong', '', `+${num(sumOf(day.points))}`),
          h('span', '', chests === 1 ? L`1 baú` : L`${num(chests)} baús`),
          h('span', '', spanText(sumOf(day.watchedMs))),
        );
      }),
    );
    this.list.hidden = earlier.length === 0;
    this.empty.hidden = total > 0 || earlier.length > 0;
    this.chart.hidden = this.axis.hidden = !this.empty.hidden;
  }

  private dayName(key: string): string {
    if (key === lastDays(new Date(), 2)[0]) return L`Ontem`;
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day, 12).toLocaleDateString(lang(), { weekday: 'short', day: '2-digit', month: '2-digit' });
  }
}
