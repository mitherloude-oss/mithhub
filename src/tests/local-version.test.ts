import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { it } from 'node:test';
import { newerLocalVersion } from '../main/local-version';

it('finds the version built last and never leaves the versions folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mithhub-versions-'));
  try {
    const exe = (name: string): string => path.join(root, name, 'MithHub.exe');
    const point = (pasta: unknown): void => fs.writeFileSync(path.join(root, 'atual.json'), JSON.stringify({ pasta }));
    for (const name of ['1-1', '2-2']) {
      fs.mkdirSync(path.join(root, name));
      fs.writeFileSync(exe(name), '');
    }
    assert.equal(newerLocalVersion(exe('1-1')), null);
    point('2-2');
    assert.equal(newerLocalVersion(exe('1-1')), exe('2-2'));
    assert.equal(newerLocalVersion(exe('2-2')), null);
    for (const bad of ['3-3', '../2-2', '', 5]) {
      point(bad);
      assert.equal(newerLocalVersion(exe('1-1')), null);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
