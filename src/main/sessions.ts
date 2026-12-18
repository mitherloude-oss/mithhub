import { app, session, type Session, type WebContents } from 'electron';
import type { ProfileConfig } from '../shared/types';

const configuredSessions = new WeakSet<Session>();
let allowGameNotifications = false;

export function setAllowGameNotifications(enabled: boolean): void {
  allowGameNotifications = enabled;
}

export function isGoogleEmbeddedRejectionUrl(url: string): boolean {
  if (!url) return false;
  return (
    /^https:\/\/accounts\.google\.com\/.*\/signin\/rejected/i.test(url) ||
    (/^https:\/\/accounts\.google\.com\//i.test(url) && /disallowed_useragent/i.test(url))
  );
}

export function getCleanChromeUserAgent(rawUa?: string): string {
  const base = rawUa || app.userAgentFallback || '';
  const cleaned = base
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*mithhub\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || base;
}

export async function clearGoogleAuthCookies(profileSession: Session): Promise<number> {
  const all = await profileSession.cookies.get({});
  const googleCookies = all.filter((cookie) => {
    const domain = (cookie.domain || '').toLowerCase();
    return (
      domain === 'google.com' ||
      domain.endsWith('.google.com') ||
      domain === 'googleusercontent.com' ||
      domain.endsWith('.googleusercontent.com')
    );
  });

  let removed = 0;
  for (const cookie of googleCookies) {
    const host = (cookie.domain || '').replace(/^\./, '');
    if (!host) continue;
    const protocol = cookie.secure ? 'https' : 'http';
    const cookiePath = cookie.path || '/';
    const url = `${protocol}://${host}${cookiePath}`;
    try {
      await profileSession.cookies.remove(url, cookie.name);
      removed += 1;
    } catch {
      // ignore individual cookie removal failure
    }
  }
  return removed;
}

export function attachGoogle400Recovery(contents: WebContents, fallbackUrl?: string): void {
  let recoveredOnce = false;

  const maybeRecover = async (currentUrl: string, isError400: boolean): Promise<void> => {
    if (recoveredOnce || !isError400 || contents.isDestroyed()) return;
    if (!/^https:\/\/accounts\.google\.com\//i.test(currentUrl)) return;
    recoveredOnce = true;
    await clearGoogleAuthCookies(contents.session);
    if (contents.isDestroyed()) return;
    const targetUrl =
      fallbackUrl ||
      'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F';
    void contents.loadURL(targetUrl).catch(() => {});
  };

  contents.on('page-title-updated', (_event, title) => {
    if (/error\s*400/i.test(title)) {
      void maybeRecover(contents.getURL(), true);
    }
  });

  contents.on('did-navigate', (_event, url, httpResponseCode) => {
    if (httpResponseCode === 400) {
      void maybeRecover(url, true);
    }
  });
}

export function configureCleanSession(targetSession: Session): Session {
  if (!configuredSessions.has(targetSession)) {
    const allowedPermissions = new Set([
      'storage-access',
      'clipboard-sanitized-write',
      'clipboard-read',
      'fullscreen',
    ]);
    targetSession.setPermissionRequestHandler((_contents, permission, callback) => {
      callback(
        allowedPermissions.has(permission) ||
          (allowGameNotifications && permission === 'notifications'),
      );
    });
    targetSession.setPermissionCheckHandler(
      (_contents, permission) =>
        allowedPermissions.has(permission) ||
        (allowGameNotifications && permission === 'notifications'),
    );
    configuredSessions.add(targetSession);
  }
  return targetSession;
}

export function getProfileSession(profile: ProfileConfig): Session {
  return configureCleanSession(session.fromPartition(profile.partition));
}
