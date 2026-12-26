import type { EcoLevel } from '../shared/eco-level.js';
import type { AppConfig, GameConfig } from '../shared/types.js';
import type { LiveChannel, LivesSnapshot } from '../shared/lives.js';

/** Games that have Eco and Ultra Eco (src/shared/eco-level.ts); one opened in the browser has nothing to stop. */
const ECO_GAMES = new Set(['pokeidle', 'valoridle']);

export function hasEcoLevels(game: Pick<GameConfig, 'id' | 'launchMode'> | undefined): boolean {
  return game !== undefined && ECO_GAMES.has(game.id) && game.launchMode !== 'external';
}

export function ecoLevelOf(config: Pick<AppConfig, 'summaryGameIds' | 'ultraGameIds'>, gameId: string): EcoLevel {
  if (config.summaryGameIds?.includes(gameId) !== true) return 'off';
  return config.ultraGameIds?.includes(gameId) === true ? 'ultra' : 'eco';
}

/** The level every game that has one is in, or null: they differ, or there is none. */
export function sharedEcoLevel(config: Pick<AppConfig, 'games' | 'summaryGameIds' | 'ultraGameIds'>): EcoLevel | null {
  const levels = new Set(config.games.filter(hasEcoLevels).map(({ id }) => ecoLevelOf(config, id)));
  return levels.size === 1 ? [...levels][0] : null;
}

/**
 * Open lives beyond the limit, in the order they would be closed. Kept first: one per platform, then
 * pinned ones, then the most channel points, then the oldest open.
 */
export function livesOverLimit(
  openIds: readonly string[],
  channels: readonly Pick<LiveChannel, 'id' | 'platform' | 'pinned'>[],
  points: Readonly<Record<string, number>>,
  limit: number,
): string[] {
  const known = new Map(channels.map((c) => [c.id, c]));
  const rank = (id: string): [number, number, number] => [known.get(id)?.pinned ? 0 : 1, -(points[id] ?? 0), openIds.indexOf(id)];
  const byRank = [...openIds].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  const platformOf = (id: string): string => known.get(id)?.platform ?? id.split(':')[0];
  const firstPerPlatform: string[] = [];
  for (const id of byRank) if (!firstPerPlatform.some((kept) => platformOf(kept) === platformOf(id))) firstPerPlatform.push(id);
  const keepOrder = [...firstPerPlatform, ...byRank.filter((id) => !firstPerPlatform.includes(id))];
  return keepOrder.slice(Math.max(1, limit));
}

/** The same, for all the accounts: each one has its own limit and its own points. */
export function livesOverLimits({ accounts, panels, openChannelIds, discoveredChannels }: Pick<LivesSnapshot, 'accounts' | 'panels' | 'openChannelIds' | 'discoveredChannels'>): string[] {
  const points = Object.fromEntries(openChannelIds.map((id) => [id, panels[id]?.points ?? 0]));
  return accounts.flatMap(({ id, max }) => livesOverLimit(openChannelIds.filter((live) => panels[live]?.accountId === id), discoveredChannels, points, max));
}

export interface UsageSample {
  at: number;
  cpuPercent: number;
  ramBytes: number;
}

export interface UsageComparison {
  kind: 'same' | 'changed';
  cpuBefore: number;
  cpuAfter: number;
  ramBefore: number;
  ramAfter: number;
  /** Change in percent of the value before; negative is less use. */
  cpuChange: number;
  ramChange: number;
}

const BEFORE_MS = 60_000;
const SETTLE_MS = 30_000;
const AFTER_MS = 60_000;
/** A gap longer than this means the window was hidden: that time does not count. */
const MAX_GAP_MS = 10_000;
const SAME_PERCENT = 5;

function average(samples: readonly UsageSample[]): { cpu: number; ram: number } | null {
  if (samples.length === 0) return null;
  return {
    cpu: samples.reduce((sum, s) => sum + s.cpuPercent, 0) / samples.length,
    ram: samples.reduce((sum, s) => sum + s.ramBytes, 0) / samples.length,
  };
}

export function compareUsage(before: readonly UsageSample[], after: readonly UsageSample[]): UsageComparison | null {
  const a = average(before);
  const b = average(after);
  if (!a || !b) return null;
  const change = (from: number, to: number): number => (from > 0 ? ((to - from) / from) * 100 : to > 0 ? 100 : 0);
  const cpuChange = change(a.cpu, b.cpu);
  const ramChange = change(a.ram, b.ram);
  return {
    kind: Math.abs(cpuChange) < SAME_PERCENT && Math.abs(ramChange) < SAME_PERCENT ? 'same' : 'changed',
    cpuBefore: a.cpu,
    cpuAfter: b.cpu,
    ramBefore: a.ram,
    ramAfter: b.ram,
    cpuChange,
    ramChange,
  };
}

export type UsageWatchState =
  | { phase: 'idle' }
  | { phase: 'settling' | 'after'; before: UsageSample[]; visibleMs: number; after: UsageSample[]; lastAt: number }
  | { phase: 'done'; result: UsageComparison | null };

/**
 * Before and after a change: the average of up to 60 s before it, 30 s to settle, then 60 s after.
 * Only time with the window visible counts; a new change starts over.
 */
export class UsageWatch {
  private recent: UsageSample[] = [];
  state: UsageWatchState = { phase: 'idle' };

  changed(now: number): void {
    const before = this.recent.filter((s) => now - s.at <= BEFORE_MS);
    this.state = { phase: 'settling', before, visibleMs: 0, after: [], lastAt: now };
  }

  add(sample: UsageSample): void {
    this.recent = [...this.recent.filter((s) => sample.at - s.at <= BEFORE_MS), sample];
    const state = this.state;
    if (state.phase !== 'settling' && state.phase !== 'after') return;
    const step = Math.max(0, Math.min(MAX_GAP_MS, sample.at - state.lastAt));
    const visibleMs = state.visibleMs + step;
    if (state.phase === 'settling') {
      this.state = visibleMs >= SETTLE_MS ? { ...state, phase: 'after', visibleMs: 0, lastAt: sample.at } : { ...state, visibleMs, lastAt: sample.at };
      return;
    }
    const after = [...state.after, sample];
    this.state = visibleMs >= AFTER_MS ? { phase: 'done', result: compareUsage(state.before, after) } : { ...state, after, visibleMs, lastAt: sample.at };
  }
}
