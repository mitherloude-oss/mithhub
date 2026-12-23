/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { calls, folder, withFakeElectron } from './fake-electron';

const { AppUpdater } = withFakeElectron<any>('../main/updater');
const open = async (file: string, args: string[] = []): Promise<string[]> => {
  calls.length = 0;
  await new AppUpdater({}, () => {}).handOver(file, args);
  return [...calls];
};

describe('opening the new version', () => {
  it('stays the only hub and shows the file when Windows refuses it', async () => {
    const refused = path.join(folder, 'refused.exe');
    fs.writeFileSync(refused, 'not a program');
    assert.deepEqual(await open(refused), ['release', 'lock', 'show']);
    assert.deepEqual(await open(path.join(folder, 'missing.exe')), ['release', 'lock', 'show']);
  });
  it('leaves only after the new one opened', async () => {
    assert.deepEqual(await open(process.execPath, ['-e', '0']), ['release', 'quit']);
  });
});
