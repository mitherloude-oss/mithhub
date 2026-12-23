import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { WebContents } from 'electron';
import { createDefaultConfig } from '../config/defaults';
import { readDataFile, writeDataFile } from '../config/safe-file';
import { isExportedConfig, sanitizeConfigForExport } from '../config/store';
import { noteError } from '../main/error-log';
import { PokeIdleUltra } from '../main/pokeidle-ultra';
import { ValorLight } from '../main/valor-light';

let dir = '';
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mithhub-noite-'));
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  fs.rmSync(dir, { recursive: true, force: true });
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

describe('data files that cannot be read', () => {
  it('uses the daily copy when the file is gone', () => {
    const file = path.join(dir, 'config.json');
    fs.writeFileSync(`${file}.bak`, '{"a":1}');
    assert.deepEqual(readDataFile(file), { a: 1 });
    assert.equal(readDataFile(path.join(dir, 'nothing.json')), undefined);
  });

  it('never writes over a file it could not read without keeping it', () => {
    const file = path.join(dir, 'config.json');
    fs.writeFileSync(file, '{"mine":true}');
    fs.writeFileSync(`${file}.bak`, '{"old":true}');
    const nodeFs = createRequire(__filename)('node:fs') as typeof fs;
    const real = nodeFs.readFileSync;
    const held = mock.method(nodeFs, 'readFileSync', ((name: string, ...rest: unknown[]) => {
      if (name === file) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return (real as (...args: unknown[]) => unknown)(name, ...rest);
    }) as typeof fs.readFileSync);
    assert.deepEqual(readDataFile(file), { old: true });
    held.mock.restore();
    writeDataFile(file, '{"new":true}');
    assert.equal(fs.readFileSync(`${file}.danificado`, 'utf8'), '{"mine":true}');
    assert.equal(fs.readFileSync(file, 'utf8'), '{"new":true}');
  });

  it('only imports what the hub exported', () => {
    assert.equal(isExportedConfig(JSON.parse(JSON.stringify(sanitizeConfigForExport(createDefaultConfig())))), true);
    for (const other of [{}, [], null, { version: 1 }, { version: 1, profiles: [], games: [] }, { name: 'package' }]) assert.equal(isExportedConfig(other), false);
  });

  it('keeps errors in a file that does not grow forever', () => {
    const file = path.join(dir, 'erros.log');
    for (let i = 0; i < 300; i += 1) noteError(file, 'x'.repeat(1_000));
    assert.ok(fs.statSync(file).size < 210_000);
    noteError(path.join(dir, 'no', 'folder', 'x.log'), new Error('quiet'));
  });
});

/** A page whose answer comes when the test wants. */
function slowPage(url: string) {
  const answers: Array<(value: unknown) => void> = [];
  const page = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isLoadingMainFrame: () => false,
    isCrashed: () => false,
    getURL: () => url,
    executeJavaScriptInIsolatedWorld: () => new Promise((resolve) => answers.push(resolve)),
  });
  return { answers, contents: page as unknown as WebContents, page };
}

describe('a slow page never loses what the player had chosen', () => {
  it('PokeIdle ULTRA: the late answer is kept, and nobody asks twice', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const file = path.join(dir, 'ultra.json');
    const ultra = new PokeIdleUltra(file);
    const { answers, contents } = slowPage('https://pokeidle.io/');
    const step = (want: boolean) => ultra.step([{ profileId: 'p', contents, want, free: true }]);
    const wait = async (ms: number): Promise<void> => {
      mock.timers.tick(ms);
      await settle();
    };
    await step(true);
    for (let i = 0; i < 20 && answers.length === 0; i += 1) {
      void step(true);
      await wait(60_000);
    }
    assert.equal(answers.length, 1);
    void step(true);
    await wait(10_000);
    assert.equal(answers.length, 1, 'still waiting for the first answer');
    answers[0]({ was: false, changed: true });
    await settle();
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { p: false });
  });

  it('ValorIdle light fight: waits for the answer instead of asking again', async () => {
    mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
    const file = path.join(dir, 'light.json');
    const { answers, contents, page } = slowPage('https://valoridle.com.br/');
    const light = new ValorLight(file, () => true, () => [{ profileId: 'p', contents, alone: false }]);
    light.sync();
    for (let i = 0; i < 6; i += 1) {
      mock.timers.tick(10_000);
      await settle();
    }
    assert.equal(answers.length, 1);
    answers[0]({ eco: false, gfx: 'alta' });
    await settle();
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { p: { eco: false, gfx: 'alta' } });
    assert.equal(page.listenerCount('destroyed'), 0);
    light.dispose();
  });
});
