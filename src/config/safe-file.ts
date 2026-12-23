import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const BACKUP_EVERY_MS = 24 * 3_600_000;

/** What this run last wrote to each file, to not write the same thing again. */
const written = new Map<string, { hash: string; size: number; mtimeMs: number }>();

const hashOf = (text: string): string => createHash('sha1').update(text, 'utf8').digest('base64');

/** The file is still exactly what this run wrote: nobody changed, damaged or removed it since. */
function isUntouched(file: string, hash: string): boolean {
  const last = written.get(file);
  if (last?.hash !== hash) return false;
  const now = fs.statSync(file, { throwIfNoEntry: false });
  return now !== undefined && now.size === last.size && now.mtimeMs === last.mtimeMs;
}

const isBackupDue = (backup: string): boolean =>
  Math.abs(Date.now() - (fs.statSync(backup, { throwIfNoEntry: false })?.mtimeMs ?? 0)) >= BACKUP_EVERY_MS;

const readText = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

/** Files that are there but could not be read, held by an antivirus for example: never written over without a copy. */
const locked = new Set<string>();

/** Like `readText`, giving a file held by another program up to a second to be let go. */
function readPatiently(file: string): string | null {
  for (let tries = 0; ; tries += 1) {
    try {
      const text = fs.readFileSync(file, 'utf8');
      locked.delete(file);
      return text;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      if (tries === 9) {
        locked.add(file);
        return null;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

function parse(text: string | null): unknown {
  if (text === null) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads a data file of the hub. A damaged one (the PC lost power while writing, for example) is kept
 * aside as `.danificado` and the last daily copy is used instead, as when the file is gone or cannot
 * be read. Undefined when there is nothing.
 */
export function readDataFile(file: string): unknown {
  const text = readPatiently(file);
  if (text === null) return parse(readText(`${file}.bak`));
  const value = parse(text);
  if (value !== undefined) return value;
  try {
    fs.copyFileSync(file, `${file}.danificado`);
  } catch {
    // Keeping the damaged file is a courtesy; the copy is still used.
  }
  return parse(readText(`${file}.bak`));
}

/** Files still held after a whole wait: the next saves try only once, so a long hold does not stop the screen again. */
const held = new Set<string>();

/** The rename, giving another program (antivirus, backup) up to 0.2 s to let the file go. The whole hub waits: keep it short. */
function renamePatiently(from: string, to: string): void {
  for (let tries = 0; ; tries += 1) {
    try {
      fs.renameSync(from, to);
      held.delete(to);
      return;
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '') || held.has(to)) throw error;
      if (tries === 4) {
        held.add(to);
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

/**
 * Writes through a temporary file and, once a day, keeps the previous good version as `.bak`. The same
 * text again writes nothing, except when the daily copy is due.
 */
export function writeDataFile(file: string, text: string): void {
  const backup = `${file}.bak`;
  const hash = hashOf(text);
  if (!isBackupDue(backup) && isUntouched(file, hash)) return;
  written.delete(file);
  if (locked.has(file)) {
    // Throws while it is still held: what is in there was never read, so it is not lost to a new one.
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.danificado`);
    locked.delete(file);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    const handle = fs.openSync(temporary, 'w');
    try {
      fs.writeFileSync(handle, text, 'utf8');
      // On the disk before the rename: losing power right after must not leave an empty file.
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    if (isBackupDue(backup)) {
      const current = readText(file);
      if (current !== null && parse(current) !== undefined) fs.writeFileSync(backup, current, 'utf8');
    }
    renamePatiently(temporary, file);
    const saved = fs.statSync(file, { throwIfNoEntry: false });
    if (saved) written.set(file, { hash, size: saved.size, mtimeMs: saved.mtimeMs });
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}
