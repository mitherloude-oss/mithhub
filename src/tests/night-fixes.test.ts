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
    // The answer came late, and the page still has to be loaded again: once.
    assert.equal(await step(true), 'p');
    assert.equal(await step(true), null);
  });

  it('PokeIdle ULTRA: a late answer never loads the page for what is not wanted anymore', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const ultra = new PokeIdleUltra(path.join(dir, 'ultra-late.json'));
    const { answers, contents } = slowPage('https://pokeidle.io/');
    const step = (want: boolean) => ultra.step([{ profileId: 'p', contents, want, free: true }]);
    const pass = async (want: boolean, ms: number): Promise<string | null> => {
      const asked = step(want);
      await settle();
      mock.timers.tick(ms);
      await settle();
      return asked;
    };
    for (let i = 0; i < 20 && answers.length === 0; i += 1) await pass(true, 60_000);
    // Back to the games before the page answered.
    assert.equal(await pass(false, 5_000), null);
    answers[0]({ was: false, changed: true });
    await settle();
    const back = step(false);
    await settle();
    assert.equal(answers.length, 2, 'asks for the normal look first');
    answers[1]({ was: true, changed: true });
    assert.equal(await back, 'p');
    assert.equal(await step(false), null);
  });

  it('PokeIdle ULTRA: touches nothing while the page waits for the person', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const file = path.join(dir, 'ultra-human.json');
    const ultra = new PokeIdleUltra(file);
    const stored = new Map<string, string>();
    let waiting = true;
    const localStorage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) };
    const document = { querySelector: () => (waiting ? {} : null) };
    const { contents } = slowPage('https://pokeidle.io/');
    Object.assign(contents, { executeJavaScriptInIsolatedWorld: async (_world: number, [{ code }]: Array<{ code: string }>) => new Function('localStorage', 'document', `return ${code}`)(localStorage, document) });
    const step = async (): Promise<string | null> => {
      const asked = ultra.step([{ profileId: 'p', contents, want: true, free: true }]);
      await settle();
      return asked;
    };
    await step();
    mock.timers.tick(5 * 60_000);
    assert.equal(await step(), null);
    assert.equal(stored.size, 0);
    assert.equal(fs.existsSync(file), false);
    waiting = false;
    assert.equal(await step(), 'p');
    assert.equal(stored.size, 1);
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
