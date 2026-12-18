import type { HistoryCounters, HistoryMetric } from '../shared/history.js';
import type { IdleViewerApi } from '../shared/ipc.js';
import type { ViewerStateSnapshot } from '../shared/types.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { sumOf } from './live-activity.js';
import { L } from './messages.js';
import { spanText } from './simple-view.js';

const lang = (): string => document.documentElement.lang || 'pt-BR';
const num = (value: number): string => Math.round(value).toLocaleString(lang());
const dateOf = (key: string): string => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString(lang(), { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Beyond this, the accounts that played least share one line. */
const ACCOUNTS_SHOWN = 8;

/** Played time always in hours: "90 h" compares at a glance, "3 dias" does not. */
export function hoursText(ms: number): string {
  return ms < 36_000_000 ? spanText(ms) : `${Math.round(ms / 3_600_000).toLocaleString(lang())} h`;
}

/** "Perfil": what this PC has done in the hub. Nothing here leaves the computer. */
export class ProfileView {
  private readonly nameInput = document.createElement('input');
  private readonly badge = h('span', 'pf-badge');
  private readonly since = h('span');
  private readonly content = h('div', 'pf-content');
  private signature = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly tabEl: HTMLElement,
    api: IdleViewerApi,
    run: (action: Promise<unknown>) => void,
  ) {
    this.nameInput.className = 'pf-name';
    this.nameInput.maxLength = 40;
    this.nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.nameInput.blur();
    });
    this.nameInput.addEventListener('change', () => run(api.setPlayerName(this.nameInput.value)));
    root.append(
      h('div', 'home-inner', h('header', 'pf-head', this.badge, h('div', 'pf-head-text', this.nameInput, this.since)), this.content),
    );
    tabEl.addEventListener('click', () => run(api.setActiveSection('profile')));
  }

  render(state: ViewerStateSnapshot): void {
    const active = state.activeSection === 'profile';
    this.root.classList.toggle('hidden', !active || state.modalOpen);
    this.tabEl.classList.toggle('active', active);
    if (!active) return;
    const name = state.config.playerName ?? '';
    this.nameInput.placeholder = L`Seu nome`;
    this.nameInput.setAttribute('aria-label', L`Seu nome no hub`);
    if (document.activeElement !== this.nameInput && this.nameInput.value !== name) this.nameInput.value = name;
    this.badge.textContent = (name || 'M').slice(0, 1).toUpperCase();

    const { totals } = state;
    const live = state.lives.activity;
    const minutes = Object.entries(totals).map(([key, t]) => [key, Math.floor((t.all.playedMs ?? 0) / 60_000), t.all.captures, t.all.shiniesCaught, t.all.rareDrops, t.week.trainerXp]);
    const signature = JSON.stringify([state.config.language, state.config.games.map((g) => [g.id, g.name, g.profileIds]), state.config.profiles, minutes, Object.entries(live.days).map(([day, d]) => [day, d.points, d.chests, Math.floor(sumOf(d.watchedMs) / 60_000)])]);
    if (signature === this.signature) return;
    this.signature = signature;

    const firstDays = [...Object.values(totals).map((t) => t.since), live.since].filter((day): day is string => day !== null).sort();
    this.since.textContent = firstDays[0] ? L`Contando desde ${dateOf(firstDays[0])}. Tudo fica só neste computador.` : L`Tudo fica só neste computador.`;

    const accounts = state.config.games.flatMap((game) =>
      game.profileIds.map((id) => ({
        key: `${game.id}:${id}`,
        game: game.name,
        name: state.config.profiles.find((p) => p.id === id)?.label ?? id,
        poke: game.id === 'pokeidle',
      })),
    );
    const sum = (period: 'all' | 'week' | 'today', metric: HistoryMetric): number =>
      accounts.reduce((total, { key }) => total + ((totals[key]?.[period] as HistoryCounters | undefined)?.[metric] ?? 0), 0);
    const played = accounts
      .map((account) => ({ ...account, ms: totals[account.key]?.all.playedMs ?? 0 }))
      .filter((account) => account.ms > 0)
      .sort((a, b) => b.ms - a.ms);
    const perPlatform = (platform: string): { total: number; best: string | null } => {
      const byChannel = new Map<string, number>();
      for (const day of Object.values(live.days)) {
        for (const [id, n] of Object.entries(day.points)) if (id.startsWith(`${platform}:`)) byChannel.set(id, (byChannel.get(id) ?? 0) + n);
      }
      const best = [...byChannel].sort((a, b) => b[1] - a[1])[0];
      return { total: [...byChannel.values()].reduce((a, b) => a + b, 0), best: best ? best[0].slice(platform.length + 1) : null };
    };
    const twitch = perPlatform('twitch');
    const kick = perPlatform('kick');
    const everyDay = Object.values(live.days);

    const stat = (label: string, value: string, note = '', main = false): HTMLElement =>
      h('div', `pf-stat${main ? ' pf-stat--main' : ''}`, h('span', '', label), h('strong', '', value), note ? h('small', '', note) : null);
    const card = (title: string, wide: boolean, ...children: HTMLElement[]): HTMLElement => h('section', `pf-card${wide ? ' pf-card--wide' : ''}`, h('h3', 'home-title', title), ...children);
    const stats = (...items: HTMLElement[]): HTMLElement => h('div', 'pf-stats', ...items);
    const pokeAccounts = accounts.filter((account) => account.poke);
    const shown = played.length > ACCOUNTS_SHOWN ? played.slice(0, ACCOUNTS_SHOWN - 1) : played;
    const others = played.slice(shown.length);
    const othersMs = others.reduce((total, account) => total + account.ms, 0);
    const longest = Math.max(played[0]?.ms ?? 1, othersMs);
    const bar = (name: string, game: string, ms: number): HTMLElement => {
      const fill = h('i');
      fill.style.width = `${(ms / longest) * 100}%`;
      return h('div', 'pf-bar', h('span', '', h('b', '', name), game ? ` ${game}` : null), h('strong', '', hoursText(ms)), h('div', '', fill));
    };
    this.content.replaceChildren(
      card(
        L`Horas de jogo`,
        false,
        stats(
          stat(L`Total`, hoursText(sum('all', 'playedMs')), played.length > 1 ? L`Soma de ${played.length} contas` : '', true),
          stat(L`Últimos 7 dias`, hoursText(sum('week', 'playedMs'))),
          stat(L`Hoje`, hoursText(sum('today', 'playedMs'))),
        ),
        played.length > 0
          ? h('div', 'pf-bars', ...shown.map((account) => bar(account.name, account.game, account.ms)), ...(others.length > 0 ? [bar(L`Outras ${others.length} contas`, '', othersMs)] : []))
          : h('p', 'home-note', L`As horas de cada conta aparecem aqui quando um jogo ficar aberto.`),
      ),
      card(
        L`Lives`,
        false,
        stats(
          stat(L`Lives assistidas`, hoursText(everyDay.reduce((total, day) => total + sumOf(day.watchedMs), 0)), '', true),
          stat(L`Baús da Twitch`, num(everyDay.reduce((total, day) => total + sumOf(day.chests, 'twitch:'), 0))),
        ),
        stats(
          stat(L`Pontos na Twitch`, num(twitch.total), twitch.best ? L`Mais pontos em ${twitch.best}` : ''),
          stat(L`Pontos na Kick`, num(kick.total), kick.best ? L`Mais pontos em ${kick.best}` : ''),
        ),
      ),
      ...(pokeAccounts.length > 0
        ? [
            card(
              L`Achados no PokeIdle`,
              true,
              stats(
                stat(L`Shinies capturados`, num(sum('all', 'shiniesCaught'))),
                stat(L`Drops raros`, num(sum('all', 'rareDrops')), L`Tokens, fragmentos, ossos e tickets`),
                stat(L`Capturas`, num(sum('all', 'captures'))),
              ),
              h(
                'table',
                'pf-table',
                h('thead', '', h('tr', '', ...[L`Conta`, L`Horas`, L`XP em 7 dias`, L`Shinies`, L`Drops raros`].map((text) => h('th', '', text)))),
                h(
                  'tbody',
                  '',
                  ...pokeAccounts.map(({ key, name }) => {
                    const t = totals[key];
                    return h('tr', '', h('td', '', name), h('td', '', hoursText(t?.all.playedMs ?? 0)), h('td', '', compactNumber(t?.week.trainerXp ?? 0, lang())), h('td', '', num(t?.all.shiniesCaught ?? 0)), h('td', '', num(t?.all.rareDrops ?? 0)));
                  }),
                ),
              ),
            ),
          ]
        : []),
    );
  }
}
