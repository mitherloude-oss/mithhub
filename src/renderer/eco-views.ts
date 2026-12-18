import type { HunteraAnalyzerItem, HunteraEcoProfileSnapshot } from '../shared/huntera.js';
import type { IdleViewerApi } from '../shared/ipc.js';
import type { MisterFcEcoProfileSnapshot } from '../shared/misterfc.js';
import type { PokeIdleProfileView } from '../shared/pokeidle.js';
import type { HuntForecast, HuntSummary } from '../shared/pokeidle-hunts.js';
import type { GameConfig, ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorChest } from '../shared/valoridle.js';
import type { EcoTranslations } from './eco-i18n.js';
import type { RendererTranslations } from './i18n.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';

export interface EcoViewContext {
  state: ViewerStateSnapshot;
  api: IdleViewerApi;
  tr: RendererTranslations;
  eco: EcoTranslations;
  run: (action: Promise<unknown>) => void;
  openAlertsModal: () => void;
}

export type Tone = 'ok' | 'warn' | 'danger' | 'neutral';
type Child = Node | string | null | undefined | false;

/** "157,6 M" with the decimal mark of the screen language. */
export function formatCompactNumber(value: number): string {
  return compactNumber(value, document.documentElement.lang || 'pt-BR');
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
  return `${mins}m ${String(totalSec % 60).padStart(2, '0')}s`;
}

function formatClock(timestamp: number): string {
  const d = new Date(timestamp);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function percent(value: number, max: number): number {
  return max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
}

export function h(tag: string, className = '', ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  if (className) el.className = className;
  for (const child of children) {
    if (child || child === '') el.append(child as Node | string);
  }
  return el;
}

export function button(label: string, className: string, onClick: () => void, title = ''): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.textContent = label;
  if (title) el.title = title;
  el.addEventListener('click', onClick);
  return el;
}

function card(title: string, aside: Child, ...children: Child[]): HTMLElement {
  return h(
    'section',
    'eco-card',
    h('div', 'eco-card-head', h('h4', '', title), aside ? h('span', 'eco-card-aside', aside) : null),
    ...children,
  );
}

function kpi(label: string, value: string, sub: Child = null, tone: 'accent' | 'muted' | Tone = 'neutral'): HTMLElement {
  return h(
    'div',
    'eco-kpi',
    h('span', 'eco-kpi-label', label),
    h('strong', `eco-kpi-value eco-text--${tone}`, value),
    sub ? h('span', 'eco-kpi-sub', sub) : null,
  );
}

function meter(pct: number, kind: string): HTMLElement {
  const fill = h('div', `eco-meter-fill eco-meter-fill--${kind}`);
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  return h('div', 'eco-meter', fill);
}

function bar(label: string, value: string, pct: number, kind: string): HTMLElement {
  return h(
    'div',
    'eco-bar',
    h('div', 'eco-bar-meta', h('span', '', label), h('span', 'eco-num', value)),
    meter(pct, kind),
  );
}

function row(left: Child, right: string, tone: Tone = 'neutral'): HTMLElement {
  return h('div', 'eco-row', h('span', 'eco-row-main', left), h('span', `eco-num eco-text--${tone}`, right));
}

export function statusPill(text: string, tone: Tone): HTMLElement {
  return h('span', `eco-status eco-status--${tone}`, h('i', 'eco-status-dot'), text);
}

export function emptyNote(text: string): HTMLElement {
  return h('p', 'eco-empty', text);
}

function notice(text: string, ...actions: HTMLElement[]): HTMLElement {
  return h('div', 'eco-notice', h('p', '', text), h('div', 'eco-actions', ...actions));
}

/* -------------------------------------------------------------------------- */
/* Huntera                                                                    */
/* -------------------------------------------------------------------------- */

const FULL_STAMINA_MS = 12 * 3_600_000;
const LOW_STAMINA_MS = 2 * 3_600_000;
const LOW_FREE_HUNT_MS = 15 * 60_000;

function hunteraStatus(ctx: EcoViewContext, eco: HunteraEcoProfileSnapshot): { text: string; tone: Tone } {
  const { tr } = ctx;
  switch (eco.status) {
    case 'connected':
      if (eco.isHunting) return { text: tr.hunteraEcoHunting, tone: 'ok' };
      if (eco.idle?.place === 'dead') return { text: tr.hunteraEcoDead, tone: 'danger' };
      if (eco.idle?.place === 'training') return { text: tr.hunteraEcoTraining, tone: 'warn' };
      return { text: tr.hunteraEcoCity, tone: 'warn' };
    case 'connecting':
      return { text: tr.hunteraEcoConnecting, tone: 'neutral' };
    case 'select-character':
      return { text: tr.hunteraEcoSelectCharTitle, tone: 'warn' };
    case 'auth-required':
      return { text: tr.hunteraEcoAuthRequired, tone: 'danger' };
    case 'challenge-required':
      return { text: tr.hunteraEcoChallengeRequired, tone: 'danger' };
    case 'superseded':
      return { text: tr.hunteraEcoSuperseded, tone: 'danger' };
    default:
      return { text: tr.hunteraEcoError, tone: 'danger' };
  }
}

/** "há 2h 19m · Spider Nest · Motivo provável: sessão grátis acabou" */
function hunteraStatusDetail(ctx: EcoViewContext, eco: HunteraEcoProfileSnapshot): string {
  if (eco.status !== 'connected') return eco.errorMessage ?? '';
  if (eco.isHunting) return eco.huntName ?? '';
  if (!eco.idle) return '';
  const { tr } = ctx;
  const parts = [ctx.eco.stoppedFor(formatDuration(Date.now() - eco.idle.since))];
  if (eco.idle.huntName) parts.push(`${tr.hunteraEcoLastHunt}: ${eco.idle.huntName}`);
  if (eco.idle.reason && eco.idle.place !== 'dead') {
    const label = eco.idle.reasonConfirmed ? tr.hunteraEcoReason : tr.hunteraEcoLikelyReason;
    parts.push(`${label}: ${tr.hunteraEcoEndReasons[eco.idle.reason]}`);
  }
  return parts.join(' · ');
}

function lootRows(items: HunteraAnalyzerItem[], limit: number, negative = false): HTMLElement[] {
  return items
    .slice(0, limit)
    .map((item) =>
      row(
        `${formatCompactNumber(item.count)}× ${item.name}`,
        `${negative ? '-' : ''}${formatCompactNumber(item.value)} gp`,
      ),
    );
}

function hunteraToolbar(ctx: EcoViewContext, eco: HunteraEcoProfileSnapshot): HTMLElement {
  const { state, tr } = ctx;
  const alerts = state.hunteraEco?.alerts;
  const alertsOn = alerts?.enabled !== false;
  const lootBonus = (eco.twitchBonuses?.loot ? 20 : 0) + (eco.twitchBonuses?.follow ? 10 : 0);
  const twitch = [
    lootBonus > 0 ? `+${lootBonus}% loot` : null,
    eco.twitchBonuses?.stamina ? '×1.5 stamina' : null,
  ].filter(Boolean);

  const twitchTag = h('span', 'eco-tag', twitch.length > 0 ? `Twitch: ${twitch.join(' · ')}` : tr.hunteraEcoTvBtn);
  twitchTag.title = tr.hunteraEcoTvTitle;

  return h(
    'div',
    'eco-actions',
    twitchTag,
    button(
      alertsOn ? tr.hunteraEcoAlertsOn : tr.hunteraEcoAlertsOff,
      `btn btn-sm ${alertsOn ? 'btn-secondary' : 'btn-ghost'}`,
      () => ctx.run(ctx.api.hunteraSetAlerts(!alertsOn)),
      tr.hunteraEcoAlertsTitle,
    ),
    button(
      alerts?.discordWebhookEnabled ? 'Discord ON' : 'Discord',
      `btn btn-sm ${alerts?.discordWebhookEnabled ? 'btn-primary' : 'btn-ghost'}`,
      ctx.openAlertsModal,
      tr.hunteraEcoAlertsCfgBtn,
    ),
  );
}

function hunteraKpis(ctx: EcoViewContext, eco: HunteraEcoProfileSnapshot): HTMLElement {
  const { eco: t, tr } = ctx;
  const a = eco.analyzer;
  const local = a.source === 'local';
  const signed = (n: number): string => `${n >= 0 ? '+' : ''}${formatCompactNumber(n)}`;

  // A finished hunt keeps its last rate, so it is dimmed to not read as current.
  const grid = h(
    'div',
    'eco-kpis',
    kpi('XP / h', formatCompactNumber(a.xpPerHour), `${formatCompactNumber(a.experience)} ${t.since(formatDuration(a.durationMs))}`, eco.isHunting ? 'accent' : 'muted'),
    local
      ? kpi('Loot / h', formatCompactNumber(a.profitPerHour), `${formatCompactNumber(a.lootValue)} gp`, eco.isHunting ? 'ok' : 'muted')
      : kpi(
          'Profit / h',
          signed(a.profitPerHour),
          `Balance ${signed(a.balance)}`,
          !eco.isHunting ? 'muted' : a.profitPerHour >= 0 ? 'ok' : 'danger',
        ),
    kpi(t.kills, formatCompactNumber(a.kills)),
    kpi(
      t.stamina,
      eco.staminaMs !== null ? formatDuration(eco.staminaMs) : '—',
      eco.staminaMs !== null ? meter(percent(eco.staminaMs, FULL_STAMINA_MS), eco.staminaMs < LOW_STAMINA_MS ? 'warn' : 'stamina') : null,
      eco.staminaMs !== null && eco.staminaMs < LOW_STAMINA_MS ? 'warn' : 'neutral',
    ),
  );
  if (local) (grid.firstElementChild as HTMLElement).title = tr.hunteraEcoLocalAnalyzer;
  if (eco.huntSessionRemainingMs !== null && eco.huntSessionRemainingMs > 0) {
    grid.append(
      kpi(
        t.freeHunt,
        formatDuration(eco.huntSessionRemainingMs),
        null,
        eco.huntSessionRemainingMs < LOW_FREE_HUNT_MS ? 'warn' : 'neutral',
      ),
    );
  }
  if (eco.gold !== null) {
    grid.append(
      kpi(
        t.wallet,
        formatCompactNumber(eco.gold),
        eco.coins !== null && eco.coins > 0 ? `${formatCompactNumber(eco.coins)} coins` : null,
      ),
    );
  }
  return grid;
}

function hunteraVitals(ctx: EcoViewContext, eco: HunteraEcoProfileSnapshot): HTMLElement {
  const { eco: t, tr } = ctx;
  const xpPct = percent(eco.experience, eco.experienceNeeded);
  const aside = [eco.vocation, eco.xpBonusPercent > 0 ? `+${eco.xpBonusPercent}% XP` : null]
    .filter(Boolean)
    .join(' · ');
  const el = card(
    eco.characterName ? `${eco.characterName} · Lv ${eco.level ?? '?'}` : tr.hunteraEcoSecVitals,
    aside || null,
    bar('HP', `${formatCompactNumber(eco.health)} / ${formatCompactNumber(eco.maxHealth)}`, percent(eco.health, eco.maxHealth), 'hp'),
    bar('MP', `${formatCompactNumber(eco.mana)} / ${formatCompactNumber(eco.maxMana)}`, percent(eco.mana, eco.maxMana), 'mp'),
    eco.experienceNeeded > 0
      ? bar(
          t.levelXp,
          eco.isHunting && eco.timeToLevelMs !== null
            ? `${xpPct}% · ~${formatDuration(eco.timeToLevelMs)}`
            : `${xpPct}%`,
          xpPct,
          'xp',
        )
      : null,
  );
  if (eco.backpack.totalSlots > 0) {
    const pct = percent(eco.backpack.usedSlots, eco.backpack.totalSlots);
    el.append(
      bar(
        t.backpack,
        `${eco.backpack.usedSlots}/${eco.backpack.totalSlots}${eco.freeCapacity !== null ? ` · ${t.freeCapacity(formatCompactNumber(Math.round(eco.freeCapacity / 100)))}` : ''}`,
        pct,
        pct >= 90 ? 'hp' : pct >= 75 ? 'warn' : 'stamina',
      ),
    );
  }
  if (eco.xpScrollMs) {
    el.append(h('div', 'eco-tags', h('span', 'eco-tag', `XP Scroll ${formatDuration(eco.xpScrollMs)}`)));
  }
  return el;
}

function hunteraDetailCards(ctx: EcoViewContext, eco: HunteraEcoProfileSnapshot): HTMLElement[] {
  const { eco: t, tr, state } = ctx;
  const cards: HTMLElement[] = [hunteraVitals(ctx, eco)];

  if (eco.recentAlerts.length > 0) {
    cards.push(
      card(
        tr.hunteraEcoSecAlerts,
        null,
        h('div', 'eco-list', ...eco.recentAlerts.slice(0, 4).map((a) => row(a.message, formatClock(a.timestamp)))),
      ),
    );
  }
  if (eco.analyzer.topLoot.length > 0) {
    cards.push(card(tr.hunteraEcoTopLoot, null, h('div', 'eco-list', ...lootRows(eco.analyzer.topLoot, 4))));
  }
  if (eco.analyzer.topSupplies.length > 0) {
    cards.push(
      card(
        tr.hunteraEcoTopSupplies,
        `-${formatCompactNumber(eco.analyzer.waste)} gp`,
        h('div', 'eco-list', ...lootRows(eco.analyzer.topSupplies, 4, true)),
      ),
    );
  }
  if (eco.satchelSupplies.length > 0) {
    const low = state.hunteraEco?.alerts.lowSupplyThreshold ?? 20;
    cards.push(
      card(
        t.supplies,
        null,
        h(
          'div',
          'eco-list',
          ...eco.satchelSupplies
            .slice(0, 6)
            .map((s) => row(s.name, `${s.count}×`, low > 0 && s.count <= low ? 'warn' : 'neutral')),
        ),
      ),
    );
  }
  if (eco.bestiary.currentHuntMonsters.length > 0) {
    cards.push(
      card(
        tr.hunteraEcoSecBestiary,
        `${eco.bestiary.completed}/${eco.bestiary.total} · +${eco.bestiary.damagePercent}% dmg`,
        ...eco.bestiary.currentHuntMonsters.slice(0, 6).map((m) => {
          const pct = percent(m.kills, Math.max(1, m.killsRequired));
          return bar(
            m.name,
            `${formatCompactNumber(m.kills)}/${formatCompactNumber(m.killsRequired)}`,
            pct,
            pct >= 100 ? 'stamina' : 'xp',
          );
        }),
      ),
    );
  }
  // Untrained skills (level 10, 0%) say nothing about the character.
  const skills = eco.skills
    .filter((s) => s.level > 10 || s.bonus > 0 || s.progressPercent > 0)
    .sort((a, b) => b.level + b.bonus - (a.level + a.bonus))
    .slice(0, 6);
  if (skills.length > 0) {
    cards.push(
      card(
        tr.hunteraEcoSecSkills,
        null,
        h(
          'div',
          'eco-skills',
          ...skills.map((s) =>
            bar(
              s.label,
              `${s.level}${s.bonus > 0 ? ` +${s.bonus}` : ''}`,
              s.progressPercent,
              s.id === 'magic' ? 'mp' : 'xp',
            ),
          ),
        ),
      ),
    );
  }
  const timers = [
    ...eco.preys
      .filter((p) => p.state === 'active')
      .map((p) =>
        row(
          `${p.monsterName ?? `Prey ${p.slotIndex + 1}`} · ${p.percent}% ${p.bonusType ?? ''}`,
          formatDuration(p.remainingMs),
          p.remainingMs < 10 * 60_000 ? 'warn' : 'neutral',
        ),
      ),
    ...eco.imbuements
      .slice(0, 6)
      .map((i) =>
        row(
          `${i.name} T${i.tier} · ${i.itemSlot}`,
          formatDuration(i.remainingMs),
          i.remainingMs < 15 * 60_000 ? 'warn' : 'neutral',
        ),
      ),
  ];
  if (timers.length > 0) {
    cards.push(
      card(`${tr.hunteraEcoSecPreys} & ${tr.hunteraEcoSecImbuements}`, null, h('div', 'eco-list', ...timers)),
    );
  }
  if (eco.party.members.length > 0) {
    cards.push(
      card(
        tr.hunteraEcoSecParty,
        String(eco.party.members.length),
        h(
          'div',
          'eco-list',
          ...eco.party.members.map((m) =>
            row(
              `${m.name}${m.id === eco.party.leaderId ? L` (líder)` : ''} · ${Math.round(m.healthPercent)}% HP`,
              `${formatCompactNumber(m.dps)} DPS${m.hps > 0 ? ` · ${formatCompactNumber(m.hps)} HPS` : ''}`,
            ),
          ),
        ),
      ),
    );
  }
  return cards;
}

function hunteraRouteBanners(eco: HunteraEcoProfileSnapshot): HTMLElement[] {
  const banners: HTMLElement[] = [];
  const route = eco.huntRoute;
  if (route && route.stops.length > 0) {
    const stop = route.stops[route.current] ?? route.stops[0];
    const lap = route.lapTotal > 0 ? L` · Volta ${route.lapAt}/${route.lapTotal}` : '';
    const tier = stop && stop.tier > 0 ? ` (T${stop.tier})` : '';
    banners.push(
      h(
        'div',
        'eco-banner',
        L`Rota de Hunt: ${route.current + 1}/${route.stops.length} · ${stop?.name ?? ''}${tier}${lap}${route.changing ? L` · trocando...` : ''}`,
      ),
    );
  }
  const boss = eco.bossRoute;
  if (boss && boss.itinerary.length > 0) {
    banners.push(
      h(
        'div',
        'eco-banner',
        `Boss Route: ${boss.current + 1}/${boss.itinerary.length} · ${boss.itinerary[boss.current] ?? boss.itinerary[0]}${boss.down ? L` (derrotado)` : ''}`,
      ),
    );
  }
  return banners;
}

export function buildHunteraPanel(ctx: EcoViewContext, eco: HunteraEcoProfileSnapshot): HTMLElement {
  const { tr } = ctx;
  const status = hunteraStatus(ctx, eco);
  const body = h(
    'div',
    'eco-body',
    h(
      'header',
      `eco-hero eco-hero--${status.tone}`,
      h(
        'div',
        'eco-hero-main',
        statusPill(status.text, status.tone),
        h('span', 'eco-hero-detail', eco.status === 'connected' ? hunteraStatusDetail(ctx, eco) : ''),
      ),
      hunteraToolbar(ctx, eco),
    ),
  );

  const openBtn = (): HTMLButtonElement =>
    button(tr.hunteraEcoOpenGameBtn, 'btn btn-primary btn-sm', () =>
      ctx.run(ctx.api.hunteraToggleEco(eco.profileId, false)),
    );
  const retryBtn = (): HTMLButtonElement =>
    button(tr.hunteraEcoReconnectBtn, 'btn btn-secondary btn-sm', () =>
      ctx.run(ctx.api.hunteraReconnectEco(eco.profileId)),
    );

  if (
    eco.status === 'auth-required' ||
    eco.status === 'challenge-required' ||
    eco.status === 'superseded' ||
    eco.status === 'error'
  ) {
    body.append(notice(eco.errorMessage || tr.hunteraEcoError, openBtn(), retryBtn()));
  }

  if (eco.status === 'select-character' || eco.characters.length > 1) {
    body.append(
      h(
        'div',
        'eco-chars',
        eco.status === 'select-character' ? emptyNote(tr.hunteraEcoSelectCharHint) : null,
        ...eco.characters.map((ch) => {
          const selected =
            eco.selectedCharacterId !== null && String(ch.id) === String(eco.selectedCharacterId);
          return button(
            `${ch.name} (Lv ${ch.level}${ch.vocation ? ` · ${ch.vocation}` : ''})${ch.online ? ' · online' : ''}`,
            `huntera-char-chip ${selected ? 'is-selected' : ''}`,
            () => ctx.run(ctx.api.hunteraSelectCharacter(eco.profileId, ch.id)),
          );
        }),
      ),
    );
  }

  const hasTelemetry =
    eco.playerId !== null || eco.maxHealth > 0 || eco.analyzer.durationMs > 0 || eco.isHunting;
  if (!hasTelemetry) {
    if (eco.status === 'connecting') {
      body.append(
        eco.errorMessage
          ? notice(eco.errorMessage, openBtn(), retryBtn())
          : notice(tr.hunteraEcoWaitingData),
      );
      return body;
    }
    if (eco.status !== 'connected') return body;
  }

  body.append(
    ...hunteraRouteBanners(eco),
    hunteraKpis(ctx, eco),
    h('div', 'eco-columns', ...hunteraDetailCards(ctx, eco)),
  );
  return body;
}

/** Totals of the profiles that are hunting right now; finished hunts keep their old rate and must not count. */
export function hunteraLiveTotals(profiles: HunteraEcoProfileSnapshot[]): {
  hunting: number;
  xpPerHour: number;
  profitPerHour: number;
} {
  const hunting = profiles.filter((p) => p.enabled && p.status === 'connected' && p.isHunting);
  return {
    hunting: hunting.length,
    xpPerHour: hunting.reduce((sum, p) => sum + p.analyzer.xpPerHour, 0),
    profitPerHour: hunting.reduce((sum, p) => sum + p.analyzer.profitPerHour, 0),
  };
}

/* -------------------------------------------------------------------------- */
/* All-profiles summary                                                       */
/* -------------------------------------------------------------------------- */

interface SummaryRow {
  tone: Tone;
  cells: Child[];
}

function summaryTable(headers: string[], rows: SummaryRow[]): HTMLElement {
  return h(
    'div',
    'eco-table-wrap',
    h(
      'table',
      'eco-table',
      h('thead', '', h('tr', '', ...headers.map((text) => h('th', '', text)))),
      h(
        'tbody',
        '',
        ...rows.map((r) => h('tr', `eco-tr--${r.tone}`, ...r.cells.map((c) => h('td', '', c)))),
      ),
    ),
  );
}

function stack(main: Child, sub: Child = null): HTMLElement {
  return h('div', 'eco-stack', h('span', 'eco-stack-main', main), sub ? h('span', 'eco-stack-sub', sub) : null);
}

function meterCell(value: string, pct: number, kind: string): HTMLElement {
  return h('div', 'eco-stack eco-stack--meter', h('span', 'eco-num', value), meter(pct, kind));
}

export function profileLabel(state: ViewerStateSnapshot, profileId: ProfileId): string {
  return state.config.profiles.find((p) => p.id === profileId)?.label ?? profileId;
}

function shortTag(profileId: ProfileId): string {
  return profileId.replace('profile-', 'P');
}

function openPanelButton(ctx: EcoViewContext, profileId: ProfileId): HTMLElement {
  return button(ctx.eco.openPanel, 'btn btn-secondary btn-sm', () =>
    ctx.run(ctx.api.setFocusedProfile(profileId)),
  );
}

function buildHunteraSummary(ctx: EcoViewContext, game: GameConfig): HTMLElement {
  const { state, eco: t } = ctx;
  const entries = game.profileIds.map((profileId) => ({
    profileId,
    eco: state.hunteraEco?.profiles[profileId],
  }));
  const active = entries
    .map((e) => e.eco)
    .filter((p): p is HunteraEcoProfileSnapshot => p?.enabled === true);
  const totals = hunteraLiveTotals(active);
  const allLocal = active.every((p) => p.analyzer.source === 'local');
  const sum = (pick: (p: HunteraEcoProfileSnapshot) => number): number =>
    active.reduce((acc, p) => acc + pick(p), 0);

  const rows = entries.map(({ profileId, eco }): SummaryRow => {
    const label = profileLabel(state, profileId);
    if (!eco?.enabled) {
      return {
        tone: 'neutral',
        cells: [
          stack(label, shortTag(profileId)),
          statusPill(t.ecoOff, 'neutral'),
          ...Array.from({ length: 6 }, () => '—'),
          button(t.turnOnEco, 'btn btn-secondary btn-sm', () =>
            ctx.run(ctx.api.hunteraToggleEco(profileId, true)),
          ),
        ],
      };
    }
    const status = hunteraStatus(ctx, eco);
    const a = eco.analyzer;
    const bagPct = percent(eco.backpack.usedSlots, eco.backpack.totalSlots);
    const lowStamina = eco.staminaMs !== null && eco.staminaMs < LOW_STAMINA_MS;
    // A finished hunt keeps its last rate: show it muted so it does not read as current.
    const rate = (value: number, total: string): HTMLElement => {
      const cell = stack(formatCompactNumber(value), total);
      if (!eco.isHunting) cell.classList.add('eco-stack--stale');
      return cell;
    };
    return {
      tone: status.tone,
      cells: [
        stack(
          eco.characterName ? `${eco.characterName} · Lv ${eco.level ?? '?'}` : label,
          eco.characterName ? label : null,
        ),
        h('div', 'eco-stack', statusPill(status.text, status.tone), h('span', 'eco-stack-sub', hunteraStatusDetail(ctx, eco))),
        rate(a.xpPerHour, `${formatCompactNumber(a.experience)} ${t.since(formatDuration(a.durationMs))}`),
        rate(a.profitPerHour, `${formatCompactNumber(a.lootValue)} gp · ${formatCompactNumber(a.kills)} kills`),
        eco.maxHealth > 0
          ? meterCell(`${percent(eco.health, eco.maxHealth)}%`, percent(eco.health, eco.maxHealth), 'hp')
          : '—',
        eco.staminaMs !== null
          ? meterCell(formatDuration(eco.staminaMs), percent(eco.staminaMs, FULL_STAMINA_MS), lowStamina ? 'warn' : 'stamina')
          : '—',
        eco.backpack.totalSlots > 0
          ? meterCell(
              `${eco.backpack.usedSlots}/${eco.backpack.totalSlots}`,
              bagPct,
              bagPct >= 90 ? 'hp' : bagPct >= 75 ? 'warn' : 'stamina',
            )
          : '—',
        eco.gold !== null ? h('span', 'eco-num', formatCompactNumber(eco.gold)) : '—',
        openPanelButton(ctx, profileId),
      ],
    };
  });

  const loot = new Map<string, HunteraAnalyzerItem>();
  for (const p of active) {
    for (const item of p.analyzer.topLoot) {
      const merged = loot.get(item.name) ?? { ...item, count: 0, value: 0 };
      merged.count += item.count;
      merged.value += item.value;
      loot.set(item.name, merged);
    }
  }
  const lootList = [...loot.values()].sort((a, b) => b.value - a.value);
  const alerts = active
    .flatMap((p) => p.recentAlerts.map((alert) => ({ alert, name: p.characterName ?? shortTag(p.profileId) })))
    .sort((a, b) => b.alert.timestamp - a.alert.timestamp);

  return h(
    'div',
    'eco-body eco-body--summary',
    h(
      'div',
      'eco-kpis',
      kpi(t.huntingNow, `${totals.hunting}/${game.profileIds.length}`, null, totals.hunting === game.profileIds.length ? 'ok' : 'warn'),
      kpi(t.xpNow, formatCompactNumber(totals.xpPerHour), null, 'accent'),
      kpi(allLocal ? t.lootNow : t.profitNow, formatCompactNumber(totals.profitPerHour), null, totals.profitPerHour >= 0 ? 'ok' : 'danger'),
      kpi(t.sessionXp, formatCompactNumber(sum((p) => p.analyzer.experience))),
      kpi(t.sessionLoot, formatCompactNumber(sum((p) => p.analyzer.lootValue)), `${formatCompactNumber(sum((p) => p.analyzer.kills))} kills`),
      kpi(t.goldTotal, formatCompactNumber(sum((p) => p.gold ?? 0))),
    ),
    summaryTable(
      [t.account, t.status, 'XP / h', allLocal ? 'Loot / h' : 'Profit / h', 'HP', t.stamina, t.backpack, t.wallet, ''],
      rows,
    ),
    h(
      'div',
      'eco-split',
      card(
        t.alertsAll,
        null,
        alerts.length > 0
          ? h(
              'div',
              'eco-list',
              ...alerts
                .slice(0, 12)
                .map(({ alert, name }) =>
                  row(h('span', '', h('b', 'eco-who', name), ` ${alert.message}`), formatClock(alert.timestamp)),
                ),
            )
          : emptyNote(t.noAlerts),
      ),
      card(
        t.lootAll,
        null,
        lootList.length > 0 ? h('div', 'eco-list', ...lootRows(lootList, 12)) : emptyNote(t.noLoot),
      ),
    ),
  );
}

export const POKE_TONES: Record<PokeIdleProfileView['status'], Tone> = {
  hunting: 'ok',
  stopped: 'danger',
  city: 'warn',
  waiting: 'neutral',
};

export function buildProfileSummary(ctx: EcoViewContext, game: GameConfig): HTMLElement {
  return buildHunteraSummary(ctx, game);
}

/* -------------------------------------------------------------------------- */
/* MisterFC                                                                   */
/* -------------------------------------------------------------------------- */

function remainingUntil(target: number | null, readyText: string): string {
  if (!target) return '—';
  const left = target - Date.now();
  return left <= 0 ? readyText : formatDuration(left);
}

export function buildMisterFcPanel(ctx: EcoViewContext, eco: MisterFcEcoProfileSnapshot): HTMLElement {
  const { eco: t, state } = ctx;
  const m = t.mfc;
  const status: { text: string; tone: Tone } =
    eco.status === 'connected'
      ? { text: eco.trial.active ? m.trialActive : m.connected, tone: 'ok' }
      : eco.status === 'connecting'
        ? { text: m.connecting, tone: 'neutral' }
        : {
            text: eco.status === 'auth-required' ? m.auth : eco.status === 'superseded' ? m.superseded : m.error,
            tone: 'danger',
          };
  const discordOn = state.hunteraEco?.alerts.discordWebhookEnabled === true;

  const crest = h('span', 'eco-crest', eco.clubTag ?? 'FC');
  if (eco.clubColor && /^#[0-9a-f]{6}$/i.test(eco.clubColor)) crest.style.borderColor = eco.clubColor;
  const clubMeta = [
    eco.presidentLevel ? `${m.president} Lv ${eco.presidentLevel}` : null,
    eco.division ? `${m.division} ${eco.division}` : null,
    eco.vip ? 'VIP' : null,
    eco.playersOnline !== null ? m.online(eco.playersOnline.toLocaleString(t.locale)) : null,
  ].filter(Boolean);

  const body = h(
    'div',
    'eco-body eco-body--wide',
    h(
      'header',
      `eco-hero eco-hero--${status.tone}`,
      h(
        'div',
        'eco-hero-main',
        crest,
        stack(eco.clubName ?? 'MisterFC', clubMeta.join(' · ') || null),
        statusPill(status.text, status.tone),
        eco.trial.active && eco.trial.area ? h('span', 'eco-hero-detail', eco.trial.area) : null,
      ),
      h(
        'div',
        'eco-actions',
        button(m.refresh, 'btn btn-sm btn-ghost', () => ctx.run(ctx.api.misterfcReconnectEco(eco.profileId))),
        button(
          discordOn ? 'Discord ON' : 'Discord',
          `btn btn-sm ${discordOn ? 'btn-primary' : 'btn-ghost'}`,
          ctx.openAlertsModal,
        ),
      ),
    ),
  );

  if (eco.status === 'auth-required' || eco.status === 'superseded' || eco.status === 'error') {
    body.append(
      notice(
        eco.errorMessage ?? m.error,
        button(ctx.tr.hunteraEcoOpenGameBtn, 'btn btn-primary btn-sm', () =>
          ctx.run(ctx.api.misterfcToggleEco(eco.profileId, false)),
        ),
        button(ctx.tr.hunteraEcoReconnectBtn, 'btn btn-secondary btn-sm', () =>
          ctx.run(ctx.api.misterfcReconnectEco(eco.profileId)),
        ),
      ),
    );
  }
  if (eco.updatedAt === null) {
    if (eco.status === 'connecting') body.append(notice(t.noData));
    return body;
  }

  const { league, squad, trial, training, sede, wallet } = eco;
  body.append(
    h(
      'div',
      'eco-kpis',
      kpi(m.coins, formatCompactNumber(wallet.coins), trial.active ? m.trialCoins(formatCompactNumber(trial.coins)) : null, 'accent'),
      kpi(m.diamonds, formatCompactNumber(wallet.diamonds)),
      kpi(m.gems, formatCompactNumber(wallet.gems)),
      kpi(
        m.starters,
        squad.starterAvg !== null ? squad.starterAvg.toLocaleString(t.locale) : '—',
        squad.formation ? `${m.formation} ${squad.formation}` : null,
      ),
      kpi(
        m.squad,
        m.athletes(squad.totalAthletes),
        squad.fusionsReady > 0 ? m.fusions(squad.fusionsReady) : null,
      ),
      kpi(
        m.elo,
        league.elo !== null ? league.elo.toLocaleString(t.locale) : '—',
        `${m.record} ${league.wins}-${league.draws}-${league.losses}`,
      ),
      league.dailyLimit > 0
        ? kpi(m.today, `${league.playedToday}/${league.dailyLimit}`, meter(percent(league.playedToday, league.dailyLimit), 'stamina'))
        : null,
    ),
  );

  const results = trial.recentMatches.map((match) => {
    const won = match.result === 'v';
    const lost = match.result === 'd';
    return h(
      'div',
      'eco-match',
      h('span', `eco-result eco-result--${won ? 'win' : lost ? 'loss' : 'draw'}`, won ? m.win : lost ? m.loss : m.draw),
      h('strong', 'eco-num', match.score),
      h('span', 'eco-row-main', match.opponent),
    );
  });

  const prospects = trial.prospectNames
    .map((text) => {
      const parsed = /^(.*) \((\d+)\)$/.exec(text);
      return { name: parsed?.[1] ?? text, overall: parsed ? Number(parsed[2]) : null };
    })
    .sort((a, b) => (b.overall ?? 0) - (a.overall ?? 0));
  const hidden = trial.prospectsCount - prospects.length;

  const maintenance: { text: string; tone: Tone } = sede.maintenanceSuspended
    ? { text: m.maintenanceSuspended, tone: 'danger' }
    : sede.maintenancePaid
      ? { text: m.maintenanceOk, tone: 'ok' }
      : { text: m.maintenanceDue(formatCompactNumber(sede.maintenanceCost)), tone: 'warn' };

  body.append(
    h(
      'div',
      'eco-split eco-split--thirds',
      card(
        m.results,
        trial.active ? null : m.trialStopped,
        results.length > 0 ? h('div', 'eco-list', ...results) : emptyNote(m.noResults),
      ),
      card(
        m.prospects,
        trial.prospectsCount > 0 ? String(trial.prospectsCount) : null,
        prospects.length > 0
          ? h(
              'div',
              'eco-tags',
              ...prospects.map((a) =>
                h('span', 'eco-tag', a.overall !== null ? h('b', '', String(a.overall)) : null, ` ${a.name}`),
              ),
              hidden > 0 ? h('span', 'eco-tag eco-tag--ghost', m.moreProspects(hidden)) : null,
            )
          : emptyNote(m.prospectsHint),
      ),
      h(
        'div',
        'eco-card-stack',
        card(
          m.training,
          m.slots(training.used, training.slots),
          training.active.length > 0
            ? h(
                'div',
                'eco-list',
                ...training.active.map((a) =>
                  row(
                    `${a.name}${a.position ? ` (${a.position})` : ''} · ${a.overall}`,
                    remainingUntil(a.endsAt, m.ready),
                  ),
                ),
              )
            : emptyNote(m.noTraining),
        ),
        card(
          m.hq,
          null,
          h(
            'div',
            'eco-list',
            row(
              sede.activeBuilding
                ? `${m.building}: ${sede.activeBuilding.id} → Lv ${sede.activeBuilding.targetLevel}`
                : m.building,
              sede.activeBuilding ? remainingUntil(sede.activeBuilding.readyAt, m.ready) : m.noBuilding,
            ),
            row(m.maintenance, maintenance.text, maintenance.tone),
          ),
        ),
      ),
    ),
  );

  if (eco.recentAlerts.length > 0) {
    body.append(
      card(
        m.alerts,
        null,
        h('div', 'eco-list', ...eco.recentAlerts.slice(0, 6).map((a) => row(a.message, formatClock(a.timestamp)))),
      ),
    );
  }
  return body;
}
