import * as fs from 'node:fs';

const MAX_BYTES = 200_000;

/** Keeps what went wrong for later; the file starts over when it grows. Never throws. */
export function noteError(file: string, error: unknown, now = new Date()): void {
  try {
    const big = (fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES;
    const text = `${now.toISOString()} ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`;
    if (big) fs.writeFileSync(file, text, 'utf8');
    else fs.appendFileSync(file, text, 'utf8');
  } catch {
    // Nothing else to do.
  }
}
