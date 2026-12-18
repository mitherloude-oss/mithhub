import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { aggregateEntityMetrics, formatBytesCompact } from '../shared/metrics';
import { computeDirectorySize } from '../main/metrics';

test('formatBytesCompact formats MB and GB readably', () => {
  assert.equal(formatBytesCompact(0), '0 MB');
  assert.equal(formatBytesCompact(450 * 1024 * 1024), '450 MB');
  assert.equal(formatBytesCompact(1.5 * 1024 * 1024 * 1024), '1.5 GB');
  assert.equal(formatBytesCompact(148.4 * 1024 * 1024 * 1024), '148 GB');
});

test('computeDirectorySize sums nested files safely', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'idle-viewer-metrics-'));
  try {
    await fs.writeFile(path.join(dir, 'a.bin'), Buffer.alloc(1024));
    await fs.mkdir(path.join(dir, 'sub'));
    await fs.writeFile(path.join(dir, 'sub', 'b.bin'), Buffer.alloc(2048));
    const size = await computeDirectorySize(dir);
    assert.equal(size, 3072);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('aggregateEntityMetrics attributes CPU and RAM per panel, game tab and live without double-counting', () => {
  const mb = 1024 * 1024;
  const byPid = new Map([
    [101, { ramBytes: 300 * mb, cpuPercent: 2.5 }],
    [102, { ramBytes: 200 * mb, cpuPercent: 1.5 }],
    [201, { ramBytes: 400 * mb, cpuPercent: 4.0 }],
    [301, { ramBytes: 250 * mb, cpuPercent: 3.2 }],
    [302, { ramBytes: 150 * mb, cpuPercent: 1.8 }],
  ]);

  const result = aggregateEntityMetrics(
    byPid,
    [
      { key: 'pokeidle:profile-1', gameId: 'pokeidle', profileId: 'profile-1', pid: 101 },
      { key: 'pokeidle:profile-2', gameId: 'pokeidle', profileId: 'profile-2', pid: 102 },
      // Two panels sharing the same OS PID should split per panel and never double-count in byGame
      { key: 'uoidle:profile-1', gameId: 'uoidle', profileId: 'profile-1', pid: 201 },
      { key: 'uoidle:profile-2', gameId: 'uoidle', profileId: 'profile-2', pid: 201 },
      // Missing/unreported PID degrades cleanly to 0
      { key: 'mineidle:profile-1', gameId: 'mineidle', profileId: 'profile-1', pid: 999 },
    ],
    [
      { channelId: 'twitch:kennzy', pid: 301 },
      { channelId: 'kick:rodil', pid: 302 },
    ],
  );

  assert.deepEqual(result.byGame.pokeidle, {
    cpuPercent: 4,
    ramBytes: 500 * mb,
    processCount: 2,
  });
  assert.deepEqual(result.byPanel['pokeidle:profile-1'], {
    cpuPercent: 2.5,
    ramBytes: 300 * mb,
    processCount: 1,
  });
  assert.deepEqual(result.byGame.uoidle, {
    cpuPercent: 4,
    ramBytes: 400 * mb,
    processCount: 1,
  });
  assert.deepEqual(result.byPanel['uoidle:profile-1'], {
    cpuPercent: 2,
    ramBytes: 200 * mb,
    processCount: 1,
  });
  assert.deepEqual(result.byPanel['mineidle:profile-1'], {
    cpuPercent: 0,
    ramBytes: 0,
    processCount: 0,
  });
  assert.equal(result.byGame.mineidle, undefined);

  assert.deepEqual(result.lives, {
    cpuPercent: 5,
    ramBytes: 400 * mb,
    processCount: 2,
  });
  assert.deepEqual(result.byLive['twitch:kennzy'], {
    cpuPercent: 3.2,
    ramBytes: 250 * mb,
    processCount: 1,
  });
});
