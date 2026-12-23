import { BaseWindow, BrowserWindow, dialog, session, shell, type Session, type WebContents } from 'electron';
import {
  isAllowedLiveExternalUrl,
  LIVES_PARTITION,
  type LiveAuthStatus,
  type LivePlatform,
} from '../shared/lives';
import { restrictWebNavigation } from './popups';
import {
  attachGoogle400Recovery,
  configureCleanSession,
  getCleanChromeUserAgent,
  isGoogleEmbeddedRejectionUrl,
} from './sessions';
import { L } from '../shared/messages';

export { isGoogleEmbeddedRejectionUrl };

export function getLivesSession(partition: string = LIVES_PARTITION): Session {
  const safePartition =
    typeof partition === 'string' && partition.startsWith('persist:')
      ? partition
      : LIVES_PARTITION;
  return configureCleanSession(session.fromPartition(safePartition));
}

export async function checkPlatformAuth(
  platform: LivePlatform,
  partition: string = LIVES_PARTITION,
): Promise<LiveAuthStatus> {
  const liveSession = getLivesSession(partition);
  try {
    if (platform === 'twitch') {
      const cookies = await liveSession.cookies.get({ domain: 'twitch.tv' });
      const hasAuthToken = cookies.some(
        (c) => c.name === 'auth-token' && typeof c.value === 'string' && c.value.trim().length > 8,
      );
      return hasAuthToken ? 'authenticated' : 'anonymous';
    }

    const cookies = await liveSession.cookies.get({ domain: 'kick.com' });
    const sessionCookie = cookies.find(
      (c) =>
        c.name === 'session_token' &&
        typeof c.value === 'string' &&
        c.value.trim().length > 8,
    );
    if (sessionCookie) {
      // Confirm with Kick user endpoint using Bearer token (decoded from session_token) when reachable.
      try {
        const bearer = decodeURIComponent(sessionCookie.value);
        const res = await liveSession.fetch('https://kick.com/api/v1/user', {
          credentials: 'include',
          headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json' },
          signal: AbortSignal.timeout(3500),
        });
        if (res.status === 401) return 'anonymous';
        if (res.ok) {
          const data = (await res.json()) as { id?: unknown; username?: unknown } | null;
          if (data && (data.id !== undefined || data.username)) return 'authenticated';
        }
      } catch {
        // Network/CF fallback to session_token presence
      }
      return 'authenticated';
    }
    return 'anonymous';
  } catch {
    return 'unknown';
  }
}

export async function checkAllLiveAuth(
  partition: string = LIVES_PARTITION,
): Promise<Record<LivePlatform, LiveAuthStatus>> {
  const [twitch, kick] = await Promise.all([
    checkPlatformAuth('twitch', partition),
    checkPlatformAuth('kick', partition),
  ]);
  return { twitch, kick };
}

/** Below this a page is too small to read. */
const READABLE_ZOOM = 0.5;

/**
 * Chromium shares the zoom per session and host, so hidden Kick streams can leave kick.com tiny:
 * a window a person reads goes back to its normal size once it loads.
 */
function keepReadable(contents: WebContents): void {
  contents.on('did-finish-load', () => {
    if (!contents.isDestroyed() && contents.getZoomFactor() < READABLE_ZOOM) contents.setZoomFactor(1);
  });
}

export class LiveAuthManager {
  private readonly loginWindows = new Map<string, BrowserWindow>();

  /** onWindowsChange: a login window opened or closed. */
  constructor(
    private readonly parent: BaseWindow,
    private readonly onWindowsChange?: () => void,
  ) {}

  hasLoginWindow(platform: LivePlatform): boolean {
    return [...this.loginWindows].some(([key, win]) => key.endsWith(`|${platform}`) && !win.isDestroyed());
  }

  async openLoginWindow(
    platform: LivePlatform,
    partition: string = LIVES_PARTITION,
    onAuthenticated?: (platform: LivePlatform) => void,
    onGoogleBlocked?: (platform: LivePlatform) => void,
    accountName?: string,
  ): Promise<LiveAuthStatus> {
    const windowKey = `${partition}|${platform}`;
    const existing = this.loginWindows.get(windowKey);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.focus();
      return checkPlatformAuth(platform, partition);
    }

    const liveSession = getLivesSession(partition);
    const cleanUa = getCleanChromeUserAgent(liveSession.getUserAgent());
    const loginUrl =
      platform === 'twitch' ? 'https://www.twitch.tv/login' : 'https://kick.com/';
    const platformLabel = platform === 'twitch' ? 'Twitch' : 'Kick';
    const title = accountName ? L`Entrar na ${platformLabel} com a conta ${accountName}` : L`Entrar na ${platformLabel} — MithHub`;

    return new Promise<LiveAuthStatus>((resolve) => {
      const win = new BrowserWindow({
        parent: this.parent,
        width: 560,
        height: 740,
        title,
        autoHideMenuBar: true,
        webPreferences: {
          session: liveSession,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      this.loginWindows.set(windowKey, win);
      // Before it loads, so the streams of that session stop using the tiny zoom first.
      this.onWindowsChange?.();
      keepReadable(win.webContents);
      win.webContents.setUserAgent(cleanUa);
      restrictWebNavigation(win.webContents);
      attachGoogle400Recovery(win.webContents);

      let googlePromptShown = false;
      const handleGoogleBlocked = (rejectedWindow: BrowserWindow, isChildPopup: boolean) => {
        if (googlePromptShown || win.isDestroyed()) return;
        googlePromptShown = true;
        onGoogleBlocked?.(platform);

        if (isChildPopup && !rejectedWindow.isDestroyed()) {
          rejectedWindow.close();
        }
        if (!win.isDestroyed()) {
          win.focus();
        }

        void dialog
          .showMessageBox(win, {
            type: 'info',
            title: L`Login com Google na ${platformLabel}`,
            message: L`O Google bloqueou "Continuar com Google" nesta sessão do app.`,
            detail:
              L`Isso é uma restrição oficial do próprio Google para logins novos em apps desktop (Electron).\n\n` +
              L`Como entrar agora sem perder sua conta nem seus drops:\n` +
              L`• Na barra de Lives, selecione em "Sessão" um perfil (P1–P4) onde o Google já esteja logado; ou\n` +
              L`• Entre na ${platformLabel} com seu e-mail/usuário e senha (se criou a conta pelo Google, use "Esqueci a senha" com o mesmo Gmail uma vez só para criar uma senha — o vínculo com o Google continua igual).\n` +
              L`• Se preferir, você também pode abrir as lives direto no Chrome/Edge pelo botão ↗.`,
            buttons: [L`Entrar com E-mail na ${platformLabel}`, L`Abrir ${platformLabel} no Navegador`],
            defaultId: 0,
            cancelId: 0,
          })
          .then(({ response }) => {
            if (response === 1 && isAllowedLiveExternalUrl(loginUrl)) {
              void shell.openExternal(loginUrl);
            } else if (!win.isDestroyed()) {
              if (!isChildPopup) {
                void win.loadURL(loginUrl).catch(() => {});
              }
              win.focus();
            }
          })
          .catch(() => {});
      };

      const watchGoogleRejection = (
        contents: WebContents,
        ownerWindow: BrowserWindow,
        isChildPopup: boolean,
      ) => {
        const inspectUrl = (url: string) => {
          if (isGoogleEmbeddedRejectionUrl(url)) {
            handleGoogleBlocked(ownerWindow, isChildPopup);
          }
        };
        contents.on('did-navigate', (_event, url) => inspectUrl(url));
        contents.on('did-redirect-navigation', (_event, url) => inspectUrl(url));
      };

      watchGoogleRejection(win.webContents, win, false);

      const childPopups = new Set<BrowserWindow>();
      win.webContents.setWindowOpenHandler(({ url }) => {
        if (url !== '' && url !== 'about:blank' && !/^https?:\/\//i.test(url)) {
          return { action: 'deny' };
        }
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: win,
            modal: false,
            width: 520,
            height: 680,
            autoHideMenuBar: true,
            webPreferences: {
              session: liveSession,
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
            },
          },
        };
      });
      win.webContents.on('did-create-window', (child) => {
        childPopups.add(child);
        keepReadable(child.webContents);
        child.webContents.setUserAgent(cleanUa);
        restrictWebNavigation(child.webContents);
        attachGoogle400Recovery(child.webContents);
        watchGoogleRejection(child.webContents, child, true);
        child.once('closed', () => childPopups.delete(child));
      });
      win.on('page-title-updated', (event) => event.preventDefault());

      let settled = false;
      let pollTimer: NodeJS.Timeout | null = null;
      const finish = (status: LiveAuthStatus) => {
        if (settled) return;
        settled = true;
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        resolve(status);
      };

      let checking = false;
      const checkAndAutoClose = async () => {
        if (settled || checking || win.isDestroyed()) return;
        checking = true;
        const status = await checkPlatformAuth(platform, partition).finally(() => (checking = false));
        if (settled) return;
        if (status === 'authenticated') {
          onAuthenticated?.(platform);
          finish('authenticated');
          if (!win.isDestroyed()) win.close();
        }
      };

      win.webContents.on('did-navigate', () => {
        void checkAndAutoClose();
      });
      win.webContents.on('did-navigate-in-page', () => {
        void checkAndAutoClose();
      });
      pollTimer = setInterval(() => {
        void checkAndAutoClose();
      }, 2000);

      win.once('closed', () => {
        for (const child of childPopups) {
          if (!child.isDestroyed()) child.destroy();
        }
        if (this.loginWindows.get(windowKey) === win) this.loginWindows.delete(windowKey);
        this.onWindowsChange?.();
        if (!settled) {
          void checkPlatformAuth(platform, partition).then((status) => {
            if (status === 'authenticated') onAuthenticated?.(platform);
            finish(status);
          });
        }
      });

      void win.loadURL(loginUrl).catch((error: NodeJS.ErrnoException) => {
        if (error?.code === 'ERR_ABORTED') return;
        if (!win.isDestroyed()) win.destroy();
      });
    });
  }

  dispose(): void {
    for (const win of this.loginWindows.values()) {
      if (!win.isDestroyed()) win.destroy();
    }
    this.loginWindows.clear();
  }
}
