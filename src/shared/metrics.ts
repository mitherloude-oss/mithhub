export interface EntityMetrics {
  /** Normalized CPU usage (0-100%) across processes owned by this entity. */
  cpuPercent: number;
  /** True non-double-counted RAM (PSS on Linux, estimated own memory on Windows/macOS) in bytes. */
  ramBytes: number;
  /** Number of distinct OS renderer processes contributing to this entity. */
  processCount: number;
}

export interface ProcessMetricSample {
  /** True non-double-counted RAM in bytes for this OS PID. */
  ramBytes: number;
  /** Normalized CPU usage (0-100%) for this OS PID. */
  cpuPercent: number;
}

export interface PanelProcessRef {
  key: string;
  gameId: string;
  profileId: string;
  pid: number;
}

export interface LiveProcessRef {
  channelId: string;
  pid: number;
}

export interface SystemMetricsSnapshot {
  /** Normalized CPU usage (0-100%) across all Idle Multi-Viewer processes. */
  appCpuPercent: number;
  /** Total system CPU usage (0-100%) across all cores, or null on first sample. */
  systemCpuPercent: number | null;
  /** Total working-set RAM used by Idle Multi-Viewer processes (bytes). */
  appRamBytes: number;
  /** Number of Electron/Chromium processes currently running for the app. */
  appProcessCount: number;
  /** System memory currently used (bytes). */
  systemRamUsedBytes: number;
  /** Total system memory (bytes). */
  systemRamTotalBytes: number;
  /** Disk space used by the hub's userData folder (cache + sessions + extensions, bytes). */
  hubDiskBytes: number;
  /** Free space available on the drive hosting userData (bytes), or null if unavailable. */
  diskFreeBytes: number | null;
  /** Total capacity of the drive hosting userData (bytes), or null if unavailable. */
  diskTotalBytes: number | null;
  /** Aggregated CPU + RAM per game tab (keyed by gameId, deduplicated by OS PID). */
  byGame: Record<string, EntityMetrics>;
  /** Individual CPU + RAM per open game panel (keyed by `${gameId}:${profileId}`). */
  byPanel: Record<string, EntityMetrics>;
  /** Aggregated CPU + RAM across all open live streams (deduplicated by OS PID). */
  lives: EntityMetrics;
  /** Individual CPU + RAM per open live channel (keyed by channelId). */
  byLive: Record<string, EntityMetrics>;
  /** Timestamp of this sample (ms). */
  updatedAt: number;
}

/**
 * Memory a process has only for itself, near the Task Manager's number. The private bytes also count
 * what was only reserved, and the working set repeats the program files every process shares: about
 * 90 MB and 7% more, measured over the 22 processes of an open hub (within 10% of the total).
 */
export function ownRamKb(workingSetKb: number, privateKb = 0): number {
  if (workingSetKb <= 0) return Math.max(0, privateKb);
  const own = Math.max(5 * 1024, workingSetKb * 0.93 - 90 * 1024);
  return Math.min(own, workingSetKb, privateKb > 0 ? privateKb : Infinity);
}

function roundCpu(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

/**
 * Attributes per-PID CPU and RAM samples to individual panels, game tabs, and
 * live streams without double-counting shared OS processes.
 */
export function aggregateEntityMetrics(
  byPid: ReadonlyMap<number, ProcessMetricSample>,
  panels: readonly PanelProcessRef[],
  lives: readonly LiveProcessRef[],
): {
  byGame: Record<string, EntityMetrics>;
  byPanel: Record<string, EntityMetrics>;
  lives: EntityMetrics;
  byLive: Record<string, EntityMetrics>;
} {
  // Count how many views share each PID so individual panel badges sum cleanly
  // to their parent tab total if Chromium ever reuses a renderer process.
  const pidShareCount = new Map<number, number>();
  for (const p of panels) {
    if (p.pid > 0) pidShareCount.set(p.pid, (pidShareCount.get(p.pid) ?? 0) + 1);
  }
  for (const l of lives) {
    if (l.pid > 0) pidShareCount.set(l.pid, (pidShareCount.get(l.pid) ?? 0) + 1);
  }

  const byPanel: Record<string, EntityMetrics> = {};
  const gamePids = new Map<string, Set<number>>();

  for (const p of panels) {
    const sample = byPid.get(p.pid);
    const shares = Math.max(1, pidShareCount.get(p.pid) ?? 1);
    byPanel[p.key] = sample
      ? {
          cpuPercent: roundCpu(sample.cpuPercent / shares),
          ramBytes: Math.max(0, Math.round(sample.ramBytes / shares)),
          processCount: 1,
        }
      : { cpuPercent: 0, ramBytes: 0, processCount: 0 };

    if (p.pid > 0 && sample) {
      let set = gamePids.get(p.gameId);
      if (!set) {
        set = new Set<number>();
        gamePids.set(p.gameId, set);
      }
      set.add(p.pid);
    }
  }

  const byGame: Record<string, EntityMetrics> = {};
  for (const [gameId, pids] of gamePids) {
    let cpu = 0;
    let ram = 0;
    for (const pid of pids) {
      const sample = byPid.get(pid);
      if (!sample) continue;
      cpu += sample.cpuPercent;
      ram += sample.ramBytes;
    }
    byGame[gameId] = {
      cpuPercent: roundCpu(cpu),
      ramBytes: Math.max(0, Math.round(ram)),
      processCount: pids.size,
    };
  }

  const byLive: Record<string, EntityMetrics> = {};
  const livePids = new Set<number>();
  for (const l of lives) {
    const sample = byPid.get(l.pid);
    const shares = Math.max(1, pidShareCount.get(l.pid) ?? 1);
    byLive[l.channelId] = sample
      ? {
          cpuPercent: roundCpu(sample.cpuPercent / shares),
          ramBytes: Math.max(0, Math.round(sample.ramBytes / shares)),
          processCount: 1,
        }
      : { cpuPercent: 0, ramBytes: 0, processCount: 0 };

    if (l.pid > 0 && sample) {
      livePids.add(l.pid);
    }
  }

  let liveCpu = 0;
  let liveRam = 0;
  for (const pid of livePids) {
    const sample = byPid.get(pid);
    if (!sample) continue;
    liveCpu += sample.cpuPercent;
    liveRam += sample.ramBytes;
  }

  return {
    byGame,
    byPanel,
    lives: {
      cpuPercent: roundCpu(liveCpu),
      ramBytes: Math.max(0, Math.round(liveRam)),
      processCount: livePids.size,
    },
    byLive,
  };
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) {
    return `${Math.round(mb)} MB`;
  }
  const gb = mb / 1024;
  return gb >= 100 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
}
