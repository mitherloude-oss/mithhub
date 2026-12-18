import * as path from 'node:path';

export interface ExternalBrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ExternalBrowserId = 'chrome' | 'edge' | 'brave' | 'chromium';

export interface DetectedBrowserProfile {
  /** Canonical spec stored in ProfileConfig.chromeProfileHint, e.g. "chrome:Default" or "edge:Profile 1". */
  id: string;
  browserId: ExternalBrowserId;
  browserName: string;
  profileDirectory: string;
  displayName: string;
}

export interface ParsedBrowserProfileSpec {
  browserId: ExternalBrowserId | null;
  profileDirectory: string;
}

const VALID_BROWSER_IDS = new Set<ExternalBrowserId>(['chrome', 'edge', 'brave', 'chromium']);

export function sanitizeProfileSlug(profileId: string): string {
  const safe = profileId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return safe || 'profile-1';
}

export function isSafeBrowserProfileDirectory(dirName: string): boolean {
  const trimmed = dirName.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) return false;
  return /^[A-Za-z0-9 _.-]+$/.test(trimmed);
}

/**
 * Parses `chromeProfileHint` values such as:
 * - "chrome:Default" / "edge:Profile 1" -> { browserId: 'chrome' | 'edge', profileDirectory }
 * - "Default" / "Profile 7" (legacy bare hint) -> { browserId: null, profileDirectory }
 * Returns null if empty/invalid (falls back to isolated hub profile).
 */
export function parseBrowserProfileSpec(raw?: string | null): ParsedBrowserProfileSpec | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const colonIndex = trimmed.indexOf(':');
  if (colonIndex > 0) {
    const prefix = trimmed.slice(0, colonIndex).trim().toLowerCase() as ExternalBrowserId;
    const dir = trimmed.slice(colonIndex + 1).trim();
    if (VALID_BROWSER_IDS.has(prefix) && isSafeBrowserProfileDirectory(dir)) {
      return { browserId: prefix, profileDirectory: dir };
    }
    return null;
  }

  if (isSafeBrowserProfileDirectory(trimmed)) {
    return { browserId: null, profileDirectory: trimmed };
  }

  return null;
}

export function resolveExternalProfileDir(
  userDataDir: string,
  browserId: ExternalBrowserId,
  profileId: string,
): string {
  const slug = sanitizeProfileSlug(profileId);
  return path.join(userDataDir, 'browser-profiles', browserId, slug);
}

export function buildExternalBrowserArgs(options: {
  url: string;
  profileDir?: string;
  profileDirectory?: string;
  bounds?: ExternalBrowserBounds;
  muted?: boolean;
  normalWindow?: boolean;
}): string[] {
  const args: string[] = [];

  if (options.profileDirectory) {
    args.push(`--profile-directory=${options.profileDirectory}`);
  } else if (options.profileDir) {
    args.push(
      `--user-data-dir=${options.profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
    );
  }

  if (options.bounds) {
    const x = Math.round(options.bounds.x);
    const y = Math.round(options.bounds.y);
    const width = Math.max(360, Math.round(options.bounds.width));
    const height = Math.max(280, Math.round(options.bounds.height));
    args.push(`--window-position=${x},${y}`, `--window-size=${width},${height}`);
  }

  if (options.muted) {
    args.push('--mute-audio');
  }

  args.push(options.normalWindow ? options.url : `--app=${options.url}`);
  return args;
}
