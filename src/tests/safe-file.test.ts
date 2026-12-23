import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, mock } from 'node:test';
import { createDefaultConfig } from '../config/defaults';
import { loadConfig, saveConfig } from '../config/store';
import { readDataFile, writeDataFile } from '../config/safe-file';

function inFolder(run: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mithhub-safe-'));
  try {
    run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('a file held by another program', () => {
  /** The rename fails with `code` the first `times` times. */
  const save = (dir: string, code: string, times: number, text: string): { tries: number; failed: boolean } => {
    const real = fs.renameSync;
    let tries = 0;
    const held = mock.method(require('node:fs'), 'renameSync', (from: string, to: string) => {
      tries += 1;
      if (tries <= times) throw Object.assign(new Error(code), { code });
      real(from, to);
    });
    let failed = false;
    try {
      writeDataFile(path.join(dir, 'a.json'), text);
    } catch {
      failed = true;
    } finally {
      held.mock.restore();
    }
    return { tries, failed };
  };

  it('waits a moment for it, and does not wait again while it stays held', () =>
    inFolder((dir) => {
      const read = (): unknown => readDataFile(path.join(dir, 'a.json'));
      assert.deepEqual(save(dir, 'EPERM', 2, '{"n":1}'), { tries: 3, failed: false });
      assert.deepEqual(read(), { n: 1 });
      assert.deepEqual(save(dir, 'EBUSY', 99, '{"n":2}'), { tries: 5, failed: true });
      assert.deepEqual(save(dir, 'EBUSY', 99, '{"n":3}'), { tries: 1, failed: true });
      assert.deepEqual(read(), { n: 1 });
      assert.deepEqual(fs.readdirSync(dir).filter((name) => name.endsWith('.tmp')), []);
      assert.deepEqual(save(dir, 'EBUSY', 0, '{"n":4}'), { tries: 1, failed: false });
      assert.deepEqual(save(dir, 'ENOSPC', 99, '{"n":5}'), { tries: 1, failed: true });
      assert.deepEqual(read(), { n: 4 });
    }));
});

describe('data files of the hub', () => {
  it('keeps one copy a day and uses it when the file is damaged', () =>
    inFolder((dir) => {
      const file = path.join(dir, 'historico.json');
      assert.equal(readDataFile(file), undefined);
      writeDataFile(file, '{"day":1}');
      writeDataFile(file, '{"day":2}');
      writeDataFile(file, '{"day":3}');
      assert.deepEqual(readDataFile(file), { day: 3 });
      assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{"day":1}');
      fs.writeFileSync(file, '');
      assert.deepEqual(readDataFile(file), { day: 1 });
      assert.equal(fs.readFileSync(`${file}.danificado`, 'utf8'), '');
      assert.deepEqual(fs.readdirSync(dir).sort(), ['historico.json', 'historico.json.bak', 'historico.json.danificado']);
    }));

  it('does not write the same text again, unless the file changed or the daily copy is due', () =>
    inFolder((dir) => {
      const file = path.join(dir, 'config.json');
      writeDataFile(file, '{"a":1}');
      writeDataFile(file, '{"a":2}');
      const past = new Date(Date.now() - 60_000);
      const isRewritten = (): boolean => {
        const before = fs.statSync(file).ino;
        writeDataFile(file, '{"a":2}');
        return fs.statSync(file).ino !== before;
      };
      assert.equal(isRewritten(), false);
      fs.writeFileSync(file, '{"a":9}');
      fs.utimesSync(file, past, past);
      assert.equal(isRewritten(), true);
      assert.deepEqual(readDataFile(file), { a: 2 });
      fs.rmSync(file);
      writeDataFile(file, '{"a":2}');
      assert.deepEqual(readDataFile(file), { a: 2 });
      const old = new Date(Date.now() - 3 * 86_400_000);
      fs.utimesSync(`${file}.bak`, old, old);
      assert.equal(isRewritten(), true);
      assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{"a":2}');
    }));

  it('never replaces a good copy with a damaged file', () =>
    inFolder((dir) => {
      const file = path.join(dir, 'config.json');
      writeDataFile(file, '{"a":1}');
      writeDataFile(file, '{"a":2}');
      const old = new Date(Date.now() - 3 * 86_400_000);
      fs.utimesSync(`${file}.bak`, old, old);
      fs.writeFileSync(file, '\0\0\0');
      writeDataFile(file, '{"a":3}');
      assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{"a":1}');
    }));

  it('gives back the names of the accounts after a damaged configuration', () =>
    inFolder((dir) => {
      const file = path.join(dir, 'config.json');
      const base = createDefaultConfig();
      const named = { ...base, profiles: base.profiles.map((p, i) => ({ ...p, label: `Nome ${i}` })) };
      saveConfig(file, named);
      saveConfig(file, named);
      fs.writeFileSync(file, '{"profiles": [');
      assert.equal(loadConfig(file).profiles[0].label, 'Nome 0');
    }));
});
