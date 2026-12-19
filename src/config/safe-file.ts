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
 * aside as `.danificado` and the last daily copy is used instead. Undefined when there is nothing.
 */
export function readDataFile(file: string): unknown {
  const text = readText(file);
  if (text === null) return undefined;
  const value = parse(text);
  if (value !== undefined) return value;
  try {
    fs.copyFileSync(file, `${file}.danificado`);
  } catch {
    // Keeping the damaged file is a courtesy; the copy is still used.
  }
  return parse(readText(`${file}.bak`));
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
    fs.renameSync(temporary, file);
    const saved = fs.statSync(file, { throwIfNoEntry: false });
    if (saved) written.set(file, { hash, size: saved.size, mtimeMs: saved.mtimeMs });
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}
