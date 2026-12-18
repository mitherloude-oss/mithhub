import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { app, shell } from 'electron';
import { isValidHttpUrl } from '../config/store';
import {
  buildExternalBrowserArgs,
  isSafeBrowserProfileDirectory,
  parseBrowserProfileSpec,
  resolveExternalProfileDir,
  type DetectedBrowserProfile,
  type ExternalBrowserBounds,
  type ExternalBrowserId,
} from '../shared/external-browser';
import { L } from '../shared/messages';

export interface ExternalBrowserLaunchResult {
  browserName: string;
  isolated: boolean;
  usedExistingProfile: boolean;
  profileDirectory?: string;
  profileDir?: string;
}

export interface BrowserCandidate {
  id: ExternalBrowserId;
  name: string;
  executablePath: string;
  userDataDir: string;
}

function getBrowserUserDataDir(id: ExternalBrowserId): string {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    switch (id) {
      case 'chrome':
        return path.join(localAppData, 'Google', 'Chrome', 'User Data');
      case 'edge':
        return path.join(localAppData, 'Microsoft', 'Edge', 'User Data');
      case 'brave':
        return path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data');
      case 'chromium':
        return path.join(localAppData, 'Chromium', 'User Data');
    }
  }
  if (process.platform === 'darwin') {
    const appSupport = path.join(home, 'Library', 'Application Support');
    switch (id) {
      case 'chrome':
        return path.join(appSupport, 'Google', 'Chrome');
      case 'edge':
        return path.join(appSupport, 'Microsoft Edge');
      case 'brave':
        return path.join(appSupport, 'BraveSoftware', 'Brave-Browser');
      case 'chromium':
        return path.join(appSupport, 'Chromium');
    }
  }
  const configHome = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  switch (id) {
    case 'chrome':
      return path.join(configHome, 'google-chrome');
    case 'edge':
      return path.join(configHome, 'microsoft-edge');
    case 'brave':
      return path.join(configHome, 'BraveSoftware', 'Brave-Browser');
    case 'chromium':
      return path.join(configHome, 'chromium');
  }
}

function getBrowserCandidates(): BrowserCandidate[] {
  if (process.platform === 'win32') {
    const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const localAppData = process.env.LOCALAPPDATA || '';
    const list: BrowserCandidate[] = [
      { id: 'chrome', name: 'Google Chrome', executablePath: path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'), userDataDir: getBrowserUserDataDir('chrome') },
      { id: 'chrome', name: 'Google Chrome', executablePath: path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'), userDataDir: getBrowserUserDataDir('chrome') },
      { id: 'edge', name: 'Microsoft Edge', executablePath: path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), userDataDir: getBrowserUserDataDir('edge') },
      { id: 'edge', name: 'Microsoft Edge', executablePath: path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), userDataDir: getBrowserUserDataDir('edge') },
      { id: 'brave', name: 'Brave', executablePath: path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'), userDataDir: getBrowserUserDataDir('brave') },
    ];
    if (localAppData) {
      list.splice(
        2,
        0,
        { id: 'chrome', name: 'Google Chrome', executablePath: path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'), userDataDir: getBrowserUserDataDir('chrome') },
      );
      list.push({
        id: 'brave',
        name: 'Brave',
        executablePath: path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        userDataDir: getBrowserUserDataDir('brave'),
      });
    }
    return list;
  }

  if (process.platform === 'darwin') {
    return [
      { id: 'chrome', name: 'Google Chrome', executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', userDataDir: getBrowserUserDataDir('chrome') },
      { id: 'edge', name: 'Microsoft Edge', executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', userDataDir: getBrowserUserDataDir('edge') },
      { id: 'brave', name: 'Brave', executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', userDataDir: getBrowserUserDataDir('brave') },
      { id: 'chromium', name: 'Chromium', executablePath: '/Applications/Chromium.app/Contents/MacOS/Chromium', userDataDir: getBrowserUserDataDir('chromium') },
    ];
  }

  return [
    { id: 'chrome', name: 'Google Chrome', executablePath: '/usr/bin/google-chrome', userDataDir: getBrowserUserDataDir('chrome') },
    { id: 'chrome', name: 'Google Chrome', executablePath: '/usr/bin/google-chrome-stable', userDataDir: getBrowserUserDataDir('chrome') },
    { id: 'edge', name: 'Microsoft Edge', executablePath: '/usr/bin/microsoft-edge', userDataDir: getBrowserUserDataDir('edge') },
    { id: 'edge', name: 'Microsoft Edge', executablePath: '/usr/bin/microsoft-edge-stable', userDataDir: getBrowserUserDataDir('edge') },
    { id: 'brave', name: 'Brave', executablePath: '/usr/bin/brave-browser', userDataDir: getBrowserUserDataDir('brave') },
    { id: 'chromium', name: 'Chromium', executablePath: '/usr/bin/chromium', userDataDir: getBrowserUserDataDir('chromium') },
    { id: 'chromium', name: 'Chromium', executablePath: '/usr/bin/chromium-browser', userDataDir: getBrowserUserDataDir('chromium') },
  ];
}

export function findInstalledChromiumBrowsers(): BrowserCandidate[] {
  const seen = new Set<ExternalBrowserId>();
  const found: BrowserCandidate[] = [];
  for (const candidate of getBrowserCandidates()) {
    if (seen.has(candidate.id)) continue;
    try {
      if (fs.existsSync(candidate.executablePath)) {
        seen.add(candidate.id);
        found.push(candidate);
      }
    } catch {
      // ignore inaccessible paths
    }
  }
  return found;
}

export function findInstalledChromiumBrowser(preferredId?: ExternalBrowserId | null): BrowserCandidate | null {
  const all = findInstalledChromiumBrowsers();
  if (preferredId) {
    const exact = all.find((entry) => entry.id === preferredId);
    if (exact) return exact;
  }
  return all[0] ?? null;
}

/**
 * Lists existing profile directories (Default, Profile 1, ...) of installed Chromium browsers
 * by reading ONLY the non-sensitive `profile.info_cache` display names from `Local State`.
 * Never reads cookies, passwords, tokens, or history.
 */
export function listInstalledBrowserProfiles(): DetectedBrowserProfile[] {
  const browsers = findInstalledChromiumBrowsers();
  const profiles: DetectedBrowserProfile[] = [];

  for (const browser of browsers) {
    const localStatePath = path.join(browser.userDataDir, 'Local State');
    try {
      if (!fs.existsSync(localStatePath)) continue;
      const raw = fs.readFileSync(localStatePath, 'utf8');
      const parsed = JSON.parse(raw) as {
        profile?: { info_cache?: Record<string, { name?: unknown }> };
      };
      const cache = parsed?.profile?.info_cache;
      if (!cache || typeof cache !== 'object') continue;

      const entries = Object.entries(cache)
        .filter(([dirName]) => isSafeBrowserProfileDirectory(dirName) && dirName !== 'System Profile')
        .sort(([a], [b]) => {
          if (a === 'Default') return -1;
          if (b === 'Default') return 1;
          return a.localeCompare(b, undefined, { numeric: true });
        });

      for (const [dirName, info] of entries) {
        const friendlyName =
          typeof info?.name === 'string' && info.name.trim().length > 0 ? info.name.trim() : dirName;
        const suffix = friendlyName.toLowerCase() === dirName.toLowerCase() ? '' : ` (${dirName})`;
        profiles.push({
          id: `${browser.id}:${dirName}`,
          browserId: browser.id,
          browserName: browser.name,
          profileDirectory: dirName,
          displayName: `${browser.name} · ${friendlyName}${suffix}`,
        });
      }
    } catch {
      // ignore unreadable or malformed Local State
    }
  }

  return profiles;
}

function spawnDetachedSafe(executablePath: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(executablePath, args, {
        detached: true,
        stdio: 'ignore',
      });
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      child.once('error', () => done(false));
      child.once('spawn', () => {
        child.unref();
        done(true);
      });
    } catch {
      resolve(false);
    }
  });
}

export async function openProfileInExternalBrowser(options: {
  url: string;
  profileId: string;
  browserProfileSpec?: string | null;
  userDataDir?: string;
  bounds?: ExternalBrowserBounds;
  muted?: boolean;
  normalWindow?: boolean;
}): Promise<ExternalBrowserLaunchResult> {
  if (!isValidHttpUrl(options.url)) {
    throw new Error(L`URL inválida para abrir no navegador externo.`);
  }

  const parsedSpec = parseBrowserProfileSpec(options.browserProfileSpec);
  const browser = findInstalledChromiumBrowser(parsedSpec?.browserId ?? null);
  if (!browser) {
    await shell.openExternal(options.url);
    return { browserName: L`navegador padrão`, isolated: false, usedExistingProfile: false };
  }

  let args: string[];
  let profileDir: string | undefined;
  let usedExistingProfile = false;
  let profileDirectory: string | undefined;

  if (parsedSpec && (!parsedSpec.browserId || parsedSpec.browserId === browser.id)) {
    usedExistingProfile = true;
    profileDirectory = parsedSpec.profileDirectory;
    args = buildExternalBrowserArgs({
      url: options.url,
      profileDirectory,
      bounds: options.bounds,
      muted: options.muted,
      normalWindow: options.normalWindow,
    });
  } else {
    const baseDir = options.userDataDir || app.getPath('userData');
    profileDir = resolveExternalProfileDir(baseDir, browser.id, options.profileId);
    fs.mkdirSync(profileDir, { recursive: true });
    args = buildExternalBrowserArgs({
      url: options.url,
      profileDir,
      bounds: options.bounds,
      muted: options.muted,
      normalWindow: options.normalWindow,
    });
  }

  const spawned = await spawnDetachedSafe(browser.executablePath, args);
  if (!spawned) {
    await shell.openExternal(options.url);
    return { browserName: L`navegador padrão`, isolated: false, usedExistingProfile: false };
  }

  return {
    browserName: browser.name,
    isolated: true,
    usedExistingProfile,
    profileDirectory,
    profileDir,
  };
}
