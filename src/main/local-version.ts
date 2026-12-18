import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Versions built on this PC sit side by side: `versoes/<name>/MithHub.exe`, with `versoes/atual.json`
 * naming the newest one. Only a sibling folder can be named, so the file cannot point anywhere else.
 */
export function newerLocalVersion(execPath: string): string | null {
  const versions = path.dirname(path.dirname(execPath));
  try {
    const { pasta } = JSON.parse(fs.readFileSync(path.join(versions, 'atual.json'), 'utf8')) as { pasta?: unknown };
    if (typeof pasta !== 'string' || !/^\d[\d-]*$/.test(pasta)) return null;
    const target = path.join(versions, pasta, path.basename(execPath));
    return path.relative(target, execPath) !== '' && fs.existsSync(target) ? target : null;
  } catch {
    return null;
  }
}

/** This copy sits beside the other versions built on this PC. */
export function isLocalBuild(execPath: string): boolean {
  return fs.existsSync(path.join(path.dirname(path.dirname(execPath)), 'atual.json'));
}
