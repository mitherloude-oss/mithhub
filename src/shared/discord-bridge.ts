import { L } from './messages';

export const GAME_NOTIFICATION_CONSOLE_PREFIX = '__IMV_GAME_NOTIF__:';

export interface ParsedGameNotification {
  title: string;
  body: string;
}

/**
 * Strictly read-only passive observer injected into game pages to capture
 * browser `Notification` events without modifying gameplay or exposing any
 * Electron/Node APIs to untrusted pages.
 */
export const GAME_NOTIFICATION_OBSERVER_SCRIPT = `(() => {
  if (window.__imvNotifBridgeInstalled) return;
  window.__imvNotifBridgeInstalled = true;
  const PREFIX = ${JSON.stringify(GAME_NOTIFICATION_CONSOLE_PREFIX)};
  const emit = (title, body) => {
    try {
      const t = typeof title === 'string' ? title.trim().slice(0, 140) : '';
      const b = typeof body === 'string' ? body.trim().slice(0, 300) : '';
      if (!t && !b) return;
      console.debug(PREFIX + JSON.stringify({ title: t, body: b }));
    } catch {}
  };
  try {
    const Orig = window.Notification;
    if (typeof Orig === 'function') {
      const Wrapped = function Notification(title, options) {
        emit(title, options && typeof options === 'object' ? options.body : '');
        return new Orig(title, options);
      };
      Wrapped.prototype = Orig.prototype;
      Object.defineProperty(Wrapped, 'permission', {
        get() { return Orig.permission; },
        configurable: true,
      });
      if (typeof Orig.requestPermission === 'function') {
        Wrapped.requestPermission = Orig.requestPermission.bind(Orig);
      }
      if ('maxActions' in Orig) {
        Object.defineProperty(Wrapped, 'maxActions', {
          get() { return Orig.maxActions; },
          configurable: true,
        });
      }
      window.Notification = Wrapped;
    }
  } catch {}
  try {
    if (typeof ServiceWorkerRegistration === 'function' && ServiceWorkerRegistration.prototype.showNotification) {
      const origShow = ServiceWorkerRegistration.prototype.showNotification;
      ServiceWorkerRegistration.prototype.showNotification = function(title, options) {
        emit(title, options && typeof options === 'object' ? options.body : '');
        return origShow.call(this, title, options);
      };
    }
  } catch {}
})();`;

export function parseGameNotificationConsoleMessage(message: string): ParsedGameNotification | null {
  if (typeof message !== 'string' || !message.startsWith(GAME_NOTIFICATION_CONSOLE_PREFIX)) {
    return null;
  }
  const jsonPart = message.slice(GAME_NOTIFICATION_CONSOLE_PREFIX.length).trim();
  if (!jsonPart || jsonPart.length > 1024) return null;
  try {
    const parsed = JSON.parse(jsonPart) as { title?: unknown; body?: unknown };
    if (!parsed || typeof parsed !== 'object') return null;
    const title = typeof parsed.title === 'string' ? parsed.title.trim().slice(0, 140) : '';
    const body = typeof parsed.body === 'string' ? parsed.body.trim().slice(0, 300) : '';
    if (!title && !body) return null;
    return { title: title || L`Alerta do jogo`, body };
  } catch {
    return null;
  }
}

/**
 * Pure per-key anti-spam cooldown helper for universal Discord forwarding.
 */
export function shouldForwardUniversalAlert(
  lastSentByKey: Map<string, number>,
  key: string,
  now: number,
  cooldownMs: number,
): boolean {
  const prev = lastSentByKey.get(key);
  if (prev !== undefined && now - prev < cooldownMs) {
    return false;
  }
  lastSentByKey.set(key, now);
  if (lastSentByKey.size > 200) {
    for (const [entryKey, ts] of lastSentByKey) {
      if (now - ts >= cooldownMs) lastSentByKey.delete(entryKey);
    }
  }
  return true;
}

export function formatUniversalCrashNotice(params: {
  gameName: string;
  profileLabel: string;
  reason: string;
  autoRecovering: boolean;
}): { title: string; description: string } {
  const recoveryText = params.autoRecovering
    ? L`Auto-recuperação agendada automaticamente.`
    : L`Abra o hub para recarregar o painel.`;
  return {
    title: L`💥 Aba travou — ${params.gameName} (${params.profileLabel})`,
    description: L`Motivo: \`${params.reason || 'crashed'}\`. ${recoveryText}`,
  };
}

export function formatUniversalGameNotification(params: {
  gameName: string;
  profileLabel: string;
  title: string;
  body: string;
}): { title: string; description: string } {
  const desc = params.body
    ? `**${params.title}**\n${params.body}`
    : params.title;
  return {
    title: `🔔 ${params.gameName} (${params.profileLabel})`,
    description: desc,
  };
}
