import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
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
