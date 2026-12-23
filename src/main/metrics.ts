import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { app, type BaseWindow } from 'electron';
import {
  aggregateEntityMetrics,
  ownRamKb,
  type LiveProcessRef,
  type PanelProcessRef,
  type ProcessMetricSample,
  type SystemMetricsSnapshot,
} from '../shared/metrics';
import { type DiaryMode, DIARY_EVERY_MS, DIARY_MAX_BYTES, diaryLine, diaryTail, type DiaryProcess } from '../shared/consumption-diary';

export interface ResourceMetricsProviders {
  getPanelProcessIds: () => PanelProcessRef[];
  getLiveProcessIds: () => LiveProcessRef[];
  /** For the diary: the economy level in use. */
  getMode?: () => DiaryMode;
}

const RAM_POLL_MS = 5_000;
/** Night mode: the Usage numbers move less often. */
const NIGHT_RAM_POLL_MS = 30_000;
/** Walking every profile and cache folder is heavy, and the size barely moves in a minute. */
const DISK_POLL_MS = 10 * 60_000;

/**
 * Computes total size in bytes of a directory recursively, ignoring transient
 * lock/permission errors safely (Electron/Chromium constantly rotates cache files).
 */
export async function computeDirectorySize(rootDir: string, maxDepth = 8): Promise<number> {
  let total = 0;

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        try {
          const stat = await fs.stat(fullPath);
          total += stat.size;
        } catch {
          // ignore files deleted mid-scan
        }
      }
    }
  }

  await walk(rootDir, 0);
  return total;
}

export class ResourceMonitor {
  private timer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;
  private diskScanInFlight = false;
  private lastDiskScanAt = 0;
  private cachedHubDiskBytes = 0;
  private cachedDiskFreeBytes: number | null = null;
  private cachedDiskTotalBytes: number | null = null;
  private prevCpuTotals: { idle: number; total: number } | null = null;
  private latest: SystemMetricsSnapshot;
  private night = false;
  private diaryTimer: ReturnType<typeof setInterval> | null = null;
  private diaryWriting = false;
  /** Processor seconds of each process at the last diary line. */
  private readonly diaryCpu = new Map<number, { at: number; seconds: number }>();

  constructor(
    private readonly window: BaseWindow,
    private readonly userDataDir: string,
    private readonly onUpdate: (metrics: SystemMetricsSnapshot) => void,
    private readonly providers?: ResourceMetricsProviders,
  ) {
    this.latest = this.collectRamOnly();
  }

  get snapshot(): SystemMetricsSnapshot {
    return this.latest;
  }

  start(): void {
    if (this.disposed || this.timer) return;
    void this.refresh(true);
    this.startPolling();
  }

  /** Night mode: the numbers on screen are read every 30 s instead of 5 s. */
  setNight(on: boolean): void {
    if (this.night === on || this.disposed) return;
    this.night = on;
    if (this.timer) this.startPolling();
  }

  /**
   * Every 10 minutes, one line with what each account, stream and the GPU process use, appended to
   * `file` on this PC only. Runs with the window hidden too: the night is what it is for.
   */
  startDiary(file: string): void {
    if (this.disposed || this.diaryTimer) return;
    this.diaryTimer = setInterval(() => void this.writeDiary(file), DIARY_EVERY_MS);
  }

  private startPolling(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.disposed || this.window.isDestroyed()) return;
      if (!this.window.isVisible() || this.window.isMinimized()) return;
      const shouldScanDisk = Date.now() - this.lastDiskScanAt >= DISK_POLL_MS;
      void this.refresh(shouldScanDisk);
    }, this.night ? NIGHT_RAM_POLL_MS : RAM_POLL_MS);
  }

  private async writeDiary(file: string): Promise<void> {
    if (this.disposed || this.diaryWriting) return;
    this.diaryWriting = true;
    try {
      const processes: DiaryProcess[] = app.getAppMetrics().map((proc) => ({
        pid: proc.pid,
        type: proc.type,
        ramKb: ownRamKb(proc.memory?.workingSetSize ?? 0, proc.memory?.privateBytes),
        privateKb: proc.memory?.privateBytes ?? proc.memory?.workingSetSize ?? 0,
        cpuSeconds: typeof proc.cpu?.cumulativeCPUUsage === 'number' ? proc.cpu.cumulativeCPUUsage : null,
        cpuPercent: proc.cpu?.percentCPUUsage ?? 0,
      }));
      const line = diaryLine({
        now: Date.now(),
        night: this.night,
        mode: this.providers?.getMode?.(),
        cores: os.cpus().length,
        freeBytes: os.freemem(),
        processes,
        panels: this.providers?.getPanelProcessIds() ?? [],
        lives: this.providers?.getLiveProcessIds() ?? [],
        previous: this.diaryCpu,
      });
      await fs.appendFile(file, `${JSON.stringify(line)}\n`, 'utf8');
      // Read back only when it is already too big: once every couple of weeks.
      if ((await fs.stat(file)).size > DIARY_MAX_BYTES) {
        const tail = diaryTail(await fs.readFile(file, 'utf8'));
        if (tail !== null) await fs.writeFile(file, tail, 'utf8');
      }
    } catch (error) {
      console.error('[metrics] consumption diary not written:', error instanceof Error ? error.message : error);
    } finally {
      this.diaryWriting = false;
    }
  }

  async refresh(includeDisk = false): Promise<SystemMetricsSnapshot> {
    if (this.disposed) return this.latest;

    if (includeDisk && !this.diskScanInFlight) {
      this.diskScanInFlight = true;
      try {
        const [hubBytes, fsStats] = await Promise.all([
          computeDirectorySize(this.userDataDir),
          fs.statfs(this.userDataDir).catch(() => null),
        ]);
        this.cachedHubDiskBytes = hubBytes;
        if (fsStats) {
          this.cachedDiskFreeBytes = Number(fsStats.bavail) * Number(fsStats.bsize);
          this.cachedDiskTotalBytes = Number(fsStats.blocks) * Number(fsStats.bsize);
        }
        this.lastDiskScanAt = Date.now();
      } finally {
        this.diskScanInFlight = false;
      }
    }

    this.latest = this.collectRamOnly();
    if (!this.disposed) {
      this.onUpdate(this.latest);
    }
    return this.latest;
  }

  private sampleSystemCpuPercent(): number | null {
    try {
      const cpus = os.cpus();
      if (!cpus || cpus.length === 0) return null;
      let idle = 0;
      let total = 0;
      for (const cpu of cpus) {
        idle += cpu.times.idle;
        total +=
          cpu.times.user +
          cpu.times.nice +
          cpu.times.sys +
          cpu.times.idle +
          cpu.times.irq;
      }
      const prev = this.prevCpuTotals;
      this.prevCpuTotals = { idle, total };
      if (!prev) return null;
      const totalDiff = total - prev.total;
      const idleDiff = idle - prev.idle;
      if (totalDiff <= 0) return null;
      return Math.min(100, Math.max(0, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)));
    } catch {
      return null;
    }
  }

  private readLinuxProcessPssKb(pid: number): number | null {
    if (process.platform !== 'linux' || !Number.isInteger(pid) || pid <= 0) return null;
    try {
      const content = fsSync.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
      const match = content.match(/^Pss:\s+(\d+)/m);
      return match ? Number(match[1]) : null;
    } catch {
      return null;
    }
  }

  private collectRamOnly(): SystemMetricsSnapshot {
    let appRamKb = 0;
    let rawCpuPercent = 0;
    let processCount = 0;
    const byPid = new Map<number, ProcessMetricSample>();
    try {
      const metrics = app.getAppMetrics();
      processCount = metrics.length;
      for (const proc of metrics) {
        // Use true non-double-counted memory:
        // - Linux: PSS from /proc/<pid>/smaps_rollup (avoids counting shared Chromium libs N times)
        // - Windows/macOS: close to what the Task Manager shows (see ownRamKb)
        const pssKb = this.readLinuxProcessPssKb(proc.pid);
        let procRamKb: number;
        if (pssKb !== null) {
          procRamKb = pssKb;
        } else {
          procRamKb = ownRamKb(proc.memory?.workingSetSize ?? 0, proc.memory?.privateBytes);
        }
        const procRawCpu = proc.cpu?.percentCPUUsage ?? 0;
        appRamKb += procRamKb;
        rawCpuPercent += procRawCpu;
        if (proc.pid > 0) {
          byPid.set(proc.pid, {
            ramBytes: Math.max(0, Math.round(procRamKb * 1024)),
            // Electron already divides by the number of logical cores.
            cpuPercent: Math.min(100, Math.max(0, procRawCpu)),
          });
        }
      }
    } catch {
      // ignore if app metrics unavailable
    }

    let panelRefs: PanelProcessRef[] = [];
    let liveRefs: LiveProcessRef[] = [];
    try {
      panelRefs = this.providers?.getPanelProcessIds() ?? [];
      liveRefs = this.providers?.getLiveProcessIds() ?? [];
    } catch {
      // ignore provider lookup errors during teardown
    }

    const entities = aggregateEntityMetrics(byPid, panelRefs, liveRefs);

    const appCpuPercent = Math.min(
      100,
      Math.max(0, Math.round(rawCpuPercent * 10) / 10),
    );
    const systemCpuPercent = this.sampleSystemCpuPercent();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();

    return {
      appCpuPercent,
      systemCpuPercent,
      appRamBytes: Math.max(0, Math.round(appRamKb * 1024)),
      appProcessCount: processCount,
      systemRamUsedBytes: Math.max(0, totalMem - freeMem),
      systemRamTotalBytes: totalMem,
      hubDiskBytes: this.cachedHubDiskBytes,
      diskFreeBytes: this.cachedDiskFreeBytes,
      diskTotalBytes: this.cachedDiskTotalBytes,
      byGame: entities.byGame,
      byPanel: entities.byPanel,
      lives: entities.lives,
      byLive: entities.byLive,
      updatedAt: Date.now(),
    };
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.diaryTimer) {
      clearInterval(this.diaryTimer);
      this.diaryTimer = null;
    }
  }
}
