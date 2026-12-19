import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import type { BaseWindow } from 'electron';
import { AccountWatch } from '../main/account-watch';
import { leanValorCode, simulatorCores } from '../main/valor-lab';

const GB = 1024 ** 3;

describe('simulator threads', () => {
  it('uses fewer only when memory is short', () => {
    assert.equal(simulatorCores(16, 16 * GB), 16);
    assert.equal(simulatorCores(8, 4 * GB), 8);
    assert.equal(simulatorCores(16, 1 * GB), 8);
    assert.equal(simulatorCores(2, 1 * GB), 2);
    assert.equal(simulatorCores(16, 0), 2);
  });

  it('takes the pictures out of the game code without changing what it does', () => {
    const source = 'const art="data:image/webp;base64,UklGRvoCAABXRUJQ", star="★ 💎";[star, /[★]/.test(star), `✦`].join()';
    const lean = leanValorCode(source);
    assert.ok(!lean.includes('UklG') && !/[^\x00-\xff]/.test(lean));
    assert.equal((0, eval)(lean), (0, eval)(source.replaceAll('const art', 'var art')));
  });
});

describe('daily progress on disk', () => {
  it('writes the log of happenings only with something to tell, and totals follow each check', (t) => {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: new Date(2026, 5, 10, 12).getTime() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mithhub-watch-'));
    const historyFile = path.join(dir, 'historico.json');
    const happeningsFile = path.join(dir, 'acontecimentos.json');
    const pass = (seconds: number): void => {
      for (let s = 0; s < seconds; s += 15) t.mock.timers.tick(15_000);
    };
    let stopped: string[] = [];
    const watch = new AccountWatch({
      window: {} as BaseWindow,
      historyFile,
      happeningsFile,
      huntMoves: () => [],
      goodNewsInput: () => ({ pokeidle: {}, valoridle: {}, analyses: {} }),
      goodNewsOn: () => true,
      lastLiveSwitch: () => null,
      read: () => ({ pokeidle: {}, valoridle: {}, autoHuntStopped: stopped }),
      openAccounts: () => ['pokeidle:profile-1'],
      alertsEnabled: () => false,
      describe: () => '',
      openAccount: () => {},
      sendDiscord: () => {},
      onStateChange: () => {},
    });
    try {
      const played = (): number | undefined => watch.totals['pokeidle:profile-1']?.all.playedMs;
      pass(15);
      assert.equal(played(), 15_000);
      assert.equal(watch.totals, watch.totals);
      pass(60);
      assert.equal(played(), 75_000);
      assert.equal(watch.recentHistory['pokeidle:profile-1'].days['2026-06-10'].playedMs, 75_000);
      assert.ok(fs.existsSync(historyFile));
      assert.equal(fs.existsSync(happeningsFile), false);

      stopped = ['profile-1'];
      pass(60);
      const log = (): { savedAt: number; items: unknown[] } => JSON.parse(fs.readFileSync(happeningsFile, 'utf8'));
      assert.equal(log().items.length, 1);
      const seen = log().savedAt;
      pass(60);
      assert.equal(log().savedAt, seen + 60_000);

      stopped = [];
      pass(60);
      const ended = log().savedAt;
      pass(120);
      assert.equal(log().savedAt, ended);
      watch.dispose();
      const saved = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
      assert.equal(saved['pokeidle:profile-1'].days['2026-06-10'].playedMs, played());
    } finally {
      watch.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
