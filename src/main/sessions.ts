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

const GOOGLE_LOGIN = 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F';
const isGoogleAccounts = (url: string): boolean => /^https:\/\/accounts\.google\.com\//i.test(url);

/**
 * Google answers 400 for a request a site wrote wrong, and also for its own damaged cookies (switching
 * accounts). Only its own address tells them apart: when that is refused too, the cookies go, once.
 */
export function attachGoogle400Recovery(contents: WebContents): void {
  let step: 'watching' | 'asked' | 'checking' | 'done' = 'watching';
  const refused = async (): Promise<void> => {
    if (step === 'watching') step = 'asked';
    else if (step === 'checking') {
      step = 'done';
      await clearGoogleAuthCookies(contents.session);
    } else return;
    if (!contents.isDestroyed()) void contents.loadURL(GOOGLE_LOGIN).catch(() => {});
  };
  contents.on('page-title-updated', (_event, title) => {
    if (/error\s*400/i.test(title) && isGoogleAccounts(contents.getURL())) void refused();
  });
  contents.on('did-navigate', (_event, url, httpResponseCode) => {
    // The title of the first error page comes after its address: it must not count as the second answer.
    if (step === 'asked') step = 'checking';
    else if (step === 'checking') step = 'done';
    if (httpResponseCode === 400 && isGoogleAccounts(url)) void refused();
  });
}

/** When the person last touched each page: a save the server takes long to build arrives without the click. */
const touchedAt = new WeakMap<WebContents, number>();
export const noteTouch = (contents: WebContents): void => void touchedAt.set(contents, Date.now());
export const touchedLately = (contents: WebContents): boolean => Date.now() - (touchedAt.get(contents) ?? 0) < 30_000;

export function configureCleanSession(targetSession: Session): Session {
  if (!configuredSessions.has(targetSession)) {
    const allowedPermissions = new Set([
      'storage-access',
      'clipboard-sanitized-write',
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
    targetSession.on('will-download', (event, item, contents) => {
      if (item.hasUserGesture() || (contents && touchedLately(contents))) return;
      event.preventDefault();
      console.warn('[download] cancelled, nobody asked for it:', item.getFilename());
    });
    configuredSessions.add(targetSession);
  }
  return targetSession;
}

export function getProfileSession(profile: ProfileConfig): Session {
  return configureCleanSession(session.fromPartition(profile.partition));
}
