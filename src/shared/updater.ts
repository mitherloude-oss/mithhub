export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'up-to-date'
  | 'error';

export interface UpdateSnapshot {
  currentVersion: string;
  latestVersion: string | null;
  status: UpdateStatus;
  releaseUrl: string;
  releaseNotes: string | null;
  assetName: string | null;
  downloadPercent: number;
  error: string | null;
  /** The release is of this hub, so one click installs it; false only announces the original project. */
  canInstall: boolean;
}

export interface GithubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
  /** 'sha256:<hex>', computed by GitHub when the file was uploaded. */
  digest?: string | null;
}

/** The downloaded file must be byte by byte the one in the release. */
export function matchesDigest(digest: string | null | undefined, sha256Hex: string): boolean {
  const match = /^sha256:([0-9a-f]{64})$/i.exec(digest ?? '');
  return match !== null && match[1].toLowerCase() === sha256Hex.toLowerCase();
}

const UPSTREAM_REPO = 'muinoscaio/idle-multi-viewer';
/** "user/repository" with MithHub's own releases; null until there is one. Written by `npm run amigos`. */
export const OWN_REPO: string | null = 'mitherloude-oss/mithhub';
/** Repository whose releases are watched. */
export const GITHUB_REPO: string = OWN_REPO ?? UPSTREAM_REPO;
/**
 * This hub is a modified copy: installing an upstream release would replace it with the original app.
 * While the watched repository is the original one, updates are only announced, never downloaded.
 */
export const CAN_INSTALL_UPDATES = GITHUB_REPO !== UPSTREAM_REPO;
export const GITHUB_RELEASES_LATEST_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

export function normalizeSemver(raw: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(raw.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Returns > 0 if `latest` is newer than `current`, 0 if equal, < 0 if older.
 */
export function compareSemver(latest: string, current: string): number {
  const a = normalizeSemver(latest);
  const b = normalizeSemver(current);
  if (!a || !b) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

export function isTrustedGithubDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

export function selectReleaseAsset(
  assets: readonly GithubReleaseAsset[],
  platform: NodeJS.Platform,
  isWindowsPortable: boolean,
): GithubReleaseAsset | null {
  const valid = assets.filter(
    (asset) =>
      typeof asset.name === 'string' &&
      typeof asset.browser_download_url === 'string' &&
      isTrustedGithubDownloadUrl(asset.browser_download_url),
  );

  if (platform === 'win32') {
    const portable = valid.find((a) => /portable.*win64\.exe$/i.test(a.name));
    const setup = valid.find((a) => /setup.*win64\.exe$/i.test(a.name));
    if (isWindowsPortable) return portable ?? setup ?? null;
    return setup ?? portable ?? null;
  }

  if (platform === 'linux') {
    return valid.find((a) => /\.AppImage$/i.test(a.name)) ?? null;
  }

  if (platform === 'darwin') {
    return valid.find((a) => /\.dmg$/i.test(a.name)) ?? null;
  }

  return null;
}

export interface LinuxAppImageEnvCheck {
  hasFuseDevice: boolean;
  hasLibFuse2: boolean;
  noNewPrivs: boolean;
  appArmorRestrictsUserNs: boolean;
  parentUsedNoSandbox: boolean;
}

export interface LinuxAppImageLaunchPlan {
  args: string[];
  extractAndRun: boolean;
}

/**
 * Decides safe launch flags for a downloaded Linux AppImage so auto-update works
 * on Ubuntu 22.04/24.04+ (missing libfuse2 or AppArmor userns restrictions) and
 * inside NoNewPrivs environments where SUID fusermount cannot run.
 */
export function buildLinuxAppImageLaunchPlan(
  check: LinuxAppImageEnvCheck,
): LinuxAppImageLaunchPlan {
  const extractAndRun =
    !check.hasFuseDevice || !check.hasLibFuse2 || check.noNewPrivs;
  const args: string[] = [];
  if (check.appArmorRestrictsUserNs || check.parentUsedNoSandbox) {
    args.push('--no-sandbox');
  }
  return { args, extractAndRun };
}
