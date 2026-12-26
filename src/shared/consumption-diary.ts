/**
 * Consumption diary: every 10 minutes one JSON line with the memory and processor of each game
 * account, each stream and the GPU process, kept only on this PC. It shows how a page grows over a
 * night (a leak goes up in a straight line; a page that only needs a reload goes back down).
 */

import type { EcoLevel } from './eco-level';

export const DIARY_EVERY_MS = 10 * 60_000;
/** About two weeks of lines; past this the oldest go. */
export const DIARY_MAX_BYTES = 2 * 1024 * 1024;
/** What stays after a cut, so the file is not cut again at every line. */
export const DIARY_KEEP_BYTES = Math.round(1.5 * 1024 * 1024);

export interface DiaryProcess {
  pid: number;
  /** Electron's process type: 'Browser', 'Tab', 'GPU', 'Utility'... */
  type: string;
  /** Own memory, near the Task Manager's number. */
  ramKb: number;
  /** What the memory guard compares with HEAVY_PAGE_MB. */
  privateKb: number;
  /** Total seconds of processor since the process started; null when Electron does not tell. */
  cpuSeconds: number | null;
  /** Fallback: Electron's average since the last reading, already divided by the cores. */
  cpuPercent: number;
}

export interface DiaryUse {
  /** MB */
  ram: number;
  /** MB, private bytes */
  priv: number;
  /** % of the whole processor, averaged since the previous line when possible */
  cpu: number;
}

export interface DiaryMode {
  /** ultra (every game), eco (numbers on screen), games (a game drawn on screen) or other (another tab, or the hub in the tray); older lines have night. */
  level: 'night' | 'ultra' | 'eco' | 'games' | 'other';
  /** The level of each game. Older lines have none: their ultra was for every game. */
  byGame?: Record<string, EcoLevel>;
  /** PokeIdle accounts with the game's own ULTRA on. */
  pokeUltra: string[];
}

/** How a stream was at a line: without it nobody can tell what sleeping or a smaller video saved. */
export interface DiaryLiveLook {
  asleep: boolean;
  /** What the page itself was told. */
  hidden: boolean | null;
  height: number | null;
  fps: number | null;
  /** The quality Kick's page has written down. */
  kept?: string;
  /** Other videos that were playing in Kick's page. */
  others?: number;
}

export interface DiaryLine {
  at: string;
  night: boolean;
  /** How the hub was at this line, to compare levels later. Older lines have none. */
  mode?: DiaryMode;
  /** Whole hub. */
  total: DiaryUse;
  gpu: DiaryUse | null;
  main: DiaryUse | null;
  /** By `${gameId}:${profileId}`. */
  games: Record<string, DiaryUse>;
  /** By channel id. */
  lives: Record<string, DiaryUse & Partial<DiaryLiveLook>>;
  /** Free memory of the PC, MB. */
  freeMb: number;
}

export interface DiaryInput {
  now: number;
  night: boolean;
  mode?: DiaryMode;
  cores: number;
  freeBytes: number;
  processes: readonly DiaryProcess[];
  panels: ReadonlyArray<{ gameId: string; profileId: string; pid: number }>;
  lives: ReadonlyArray<{ channelId: string; pid: number; look?: DiaryLiveLook }>;
  /** Processor seconds of each pid at the previous line, updated in place for the next one. */
  previous: Map<number, { at: number; seconds: number }>;
}

const mb = (kb: number): number => Math.round(Math.max(0, kb) / 1024);
const oneDecimal = (value: number): number => Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;

/** Average processor between two readings of the same process, as a % of the whole machine. */
export function cpuBetween(
  before: { at: number; seconds: number } | undefined,
  now: number,
  seconds: number | null,
  cores: number,
): number | null {
  if (!before || seconds === null || !Number.isFinite(seconds) || now <= before.at || seconds < before.seconds) return null;
  return oneDecimal(((seconds - before.seconds) / ((now - before.at) / 1000) / Math.max(1, cores)) * 100);
}

/** One line of the diary; `previous` keeps the processor seconds of every pid seen. */
export function diaryLine(input: DiaryInput): DiaryLine {
  const { now, cores, previous } = input;
  const byPid = new Map<number, { ramKb: number; privateKb: number; cpu: number }>();
  const seen = new Set<number>();
  for (const proc of input.processes) {
    const cpu = cpuBetween(previous.get(proc.pid), now, proc.cpuSeconds, cores) ?? oneDecimal(proc.cpuPercent);
    if (proc.cpuSeconds !== null && Number.isFinite(proc.cpuSeconds)) previous.set(proc.pid, { at: now, seconds: proc.cpuSeconds });
    seen.add(proc.pid);
    byPid.set(proc.pid, { ramKb: proc.ramKb, privateKb: proc.privateKb, cpu });
  }
  for (const pid of previous.keys()) if (!seen.has(pid)) previous.delete(pid);

  const sum = (pids: Iterable<number>): DiaryUse => {
    let ram = 0;
    let priv = 0;
    let cpu = 0;
    for (const pid of new Set(pids)) {
      const found = byPid.get(pid);
      if (!found) continue;
      ram += found.ramKb;
      priv += found.privateKb;
      cpu += found.cpu;
    }
    return { ram: mb(ram), priv: mb(priv), cpu: oneDecimal(cpu) };
  };
  const ofType = (type: string): DiaryUse | null => {
    const pids = input.processes.filter((proc) => proc.type === type).map((proc) => proc.pid);
    return pids.length > 0 ? sum(pids) : null;
  };
  const grouped = <T>(items: readonly T[], key: (item: T) => string, pid: (item: T) => number): Record<string, DiaryUse> => {
    const pids = new Map<string, number[]>();
    // A page whose process is gone is not written.
    for (const item of items) if (byPid.has(pid(item))) pids.set(key(item), [...(pids.get(key(item)) ?? []), pid(item)]);
    return Object.fromEntries([...pids].sort(([a], [b]) => a.localeCompare(b)).map(([name, list]) => [name, sum(list)]));
  };
  const looks = new Map(input.lives.map((live) => [live.channelId, live.look]));
  return {
    at: new Date(now).toISOString(),
    night: input.night,
    ...(input.mode ? { mode: input.mode } : {}),
    total: sum(byPid.keys()),
    gpu: ofType('GPU'),
    main: ofType('Browser'),
    games: grouped(input.panels, (panel) => `${panel.gameId}:${panel.profileId}`, (panel) => panel.pid),
    lives: Object.fromEntries(Object.entries(grouped(input.lives, (live) => live.channelId, (live) => live.pid)).map(([id, use]) => [id, { ...use, ...looks.get(id) }])),
    freeMb: Math.round(Math.max(0, input.freeBytes) / 1024 ** 2),
  };
}

/**
 * The newest part of a diary that grew past `maxBytes`, starting at a whole line; null when it is
 * still small enough. Sizes are counted in UTF-8 bytes.
 */
export function diaryTail(text: string, maxBytes = DIARY_MAX_BYTES, keepBytes = DIARY_KEEP_BYTES): string | null {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= maxBytes) return null;
  const start = bytes.length - Math.min(keepBytes, maxBytes);
  // The first line break at or after the cut: never half a line, never half a character.
  let cut = bytes.indexOf(0x0a, start);
  if (cut < 0) return '';
  cut += 1;
  return new TextDecoder().decode(bytes.subarray(cut));
}
