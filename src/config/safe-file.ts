import * as fs from 'node:fs';
import * as path from 'node:path';

const BACKUP_EVERY_MS = 24 * 3_600_000;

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

/** Writes through a temporary file and, once a day, keeps the previous good version as `.bak`. */
export function writeDataFile(file: string, text: string): void {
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
    const backup = `${file}.bak`;
    const age = Date.now() - (fs.statSync(backup, { throwIfNoEntry: false })?.mtimeMs ?? 0);
    if (Math.abs(age) >= BACKUP_EVERY_MS) {
      const current = readText(file);
      if (current !== null && parse(current) !== undefined) fs.writeFileSync(backup, current, 'utf8');
    }
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}
