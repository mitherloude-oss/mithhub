import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BaseWindow,
  Menu,
  nativeImage,
  Notification,
  Tray,
  type MenuItemConstructorOptions,
  type NativeImage,
} from 'electron';
import { formatTrayVersion, TRAY_STRINGS, type AppLanguage } from '../shared/i18n';
import { L } from '../shared/messages';

export interface AppTrayActions {
  /** The window went to the tray maximized (true), or is back (false). */
  onMaximizedHidden: (hidden: boolean) => void;
  getLanguage: () => AppLanguage;
  isGlobalMuted: () => boolean;
  onToggleGlobalMute: () => void;
  onHibernateInactive: () => Promise<number>;
  /** The games that have Ultra Eco, and whether each one is in it. */
  ultraEcoGames?: () => Array<{ id: string; name: string; on: boolean }>;
  onSetUltraEco?: (gameIds: string[], on: boolean) => void;
  onCheckUpdates: () => void;
  onInstallUpdate: () => void;
  onQuit: () => void;
}

const DEFAULT_WINDOW_TITLE = 'MithHub';

function resolveTrayIconPath(): string | null {
  const candidates = [
    // Close-up of the icon: the whole picture is unreadable at tray size.
    path.join(__dirname, '../assets/tray.png'),
    path.join(__dirname, '../assets/icon.png'),
    path.join(__dirname, '../../build/icon.png'),
    path.join(process.cwd(), 'build/icon.png'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * Overlays a bright emerald notification dot in the top-right corner of the tray icon.
 * Electron nativeImage.toBitmap() uses BGRA byte order on little-endian platforms.
 */
function createBadgedTrayIcon(base: NativeImage): NativeImage {
  try {
    const { width, height } = base.getSize();
    if (width < 8 || height < 8) return base;
    const raw = Buffer.from(base.toBitmap());
    if (raw.length < width * height * 4) return base;

    const radius = Math.max(3.2, Math.min(width, height) * 0.24);
    const borderRadius = radius + 1.15;
    const cx = width - borderRadius - 0.3;
    const cy = borderRadius + 0.3;

    // Bright emerald fill (#22c55e) with dark slate ring (#0f172a)
    const fillB = 0x5e;
    const fillG = 0xc5;
    const fillR = 0x22;
    const ringB = 0x2a;
    const ringG = 0x17;
    const ringR = 0x0f;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > borderRadius + 0.6) continue;

        const offset = (y * width + x) * 4;
        if (dist <= radius) {
          raw[offset] = fillB;
          raw[offset + 1] = fillG;
          raw[offset + 2] = fillR;
          raw[offset + 3] = 0xff;
        } else if (dist <= borderRadius) {
          raw[offset] = ringB;
          raw[offset + 1] = ringG;
          raw[offset + 2] = ringR;
          raw[offset + 3] = 0xff;
        } else {
          const alpha = Math.max(0, Math.min(1, 1 - (dist - borderRadius) / 0.6));
          const inv = 1 - alpha;
          raw[offset] = Math.round(raw[offset] * inv + ringB * alpha);
          raw[offset + 1] = Math.round(raw[offset + 1] * inv + ringG * alpha);
          raw[offset + 2] = Math.round(raw[offset + 2] * inv + ringR * alpha);
          raw[offset + 3] = Math.min(255, Math.round(raw[offset + 3] * inv + 255 * alpha));
        }
      }
    }

    return nativeImage.createFromBitmap(raw, { width, height });
  } catch {
    return base;
  }
}

export class AppTray {
  private tray: Tray | null = null;
  private baseIcon: NativeImage | null = null;
  private badgedIcon: NativeImage | null = null;
  private hideHintShown = false;
  private availableVersion: string | null = null;
  private notifiedVersion: string | null = null;
  private activeUpdateNotification: Notification | null = null;

  constructor(
    private readonly window: BaseWindow,
    private readonly actions: AppTrayActions,
  ) {
    this.init();
  }

  private init(): void {
    const iconPath = resolveTrayIconPath();
    if (!iconPath) return;

    try {
      const image = nativeImage.createFromPath(iconPath).resize({ width: 20, height: 20 });
      this.baseIcon = image;
      this.badgedIcon = createBadgedTrayIcon(image);
      this.tray = new Tray(image);
      this.tray.setToolTip(TRAY_STRINGS[this.actions.getLanguage()].tooltip);
      this.tray.on('click', () => this.toggleWindow());
      this.tray.on('double-click', () => this.showWindow());
      this.tray.on('balloon-click', () => {
        this.showWindow();
      });
      this.refreshMenu();
    } catch {
      this.tray = null;
    }
  }

  get available(): boolean {
    return this.tray !== null;
  }

  setUpdateAvailable(version: string | null): void {
    const clean = version ? version.trim().replace(/^v/i, '') : null;
    const next = clean && clean.length > 0 ? clean : null;
    const changed = this.availableVersion !== next;
    this.availableVersion = next;

    this.updateWindowTitle();
    this.updateTrayIconAndTooltip();
    if (changed) {
      this.refreshMenu();
    }

    if (next && next !== this.notifiedVersion) {
      this.notifiedVersion = next;
      this.notifyUpdateAvailable(next);
    }
  }

  private updateWindowTitle(): void {
    if (this.window.isDestroyed()) return;
    const strings = TRAY_STRINGS[this.actions.getLanguage()];
    const title = this.availableVersion
      ? formatTrayVersion(strings.windowTitleUpdate, this.availableVersion)
      : DEFAULT_WINDOW_TITLE;
    try {
      this.window.setTitle(title);
    } catch {
      // ignore
    }
  }

  private updateTrayIconAndTooltip(): void {
    if (!this.tray) return;
    const strings = TRAY_STRINGS[this.actions.getLanguage()];
    const tooltip = this.availableVersion
      ? formatTrayVersion(strings.tooltipUpdateAvailable, this.availableVersion)
      : strings.tooltip;
    try {
      this.tray.setToolTip(tooltip);
      const targetIcon =
        this.availableVersion && this.badgedIcon ? this.badgedIcon : this.baseIcon;
      if (targetIcon) {
        this.tray.setImage(targetIcon);
      }
    } catch {
      // ignore
    }
  }

  private notifyUpdateAvailable(version: string): void {
    const strings = TRAY_STRINGS[this.actions.getLanguage()];
    const title = formatTrayVersion(strings.updateNotifyTitle, version);
    const body = strings.updateNotifyBody;

    try {
      if (Notification.isSupported()) {
        const notification = new Notification({
          title,
          body,
          icon: this.baseIcon ?? undefined,
          silent: false,
        });
        notification.on('click', () => {
          this.showWindow();
          this.actions.onInstallUpdate();
        });
        notification.on('close', () => {
          if (this.activeUpdateNotification === notification) {
            this.activeUpdateNotification = null;
          }
        });
        this.activeUpdateNotification = notification;
        notification.show();
        return;
      }

      if (process.platform === 'win32' && this.tray) {
        this.tray.displayBalloon({
          title,
          content: body,
        });
      }
    } catch {
      // ignore notification errors on headless/restricted desktops
    }
  }

  showWindow(): void {
    if (this.window.isDestroyed()) return;
    if (this.window.isMinimized()) this.window.restore();
    this.window.show();
    this.window.focus();
    this.refreshMenu();
  }

  /** Maximizes the window the next time it shows. */
  maximizeOnShow(): void {
    this.window.once('show', () => {
      this.actions.onMaximizedHidden(false);
      this.window.maximize();
    });
  }

  hideToTray(notifyFirstTime = true): void {
    if (this.window.isDestroyed()) return;
    // A window only hidden keeps its pages drawing at full speed; minimized first, they stop and the games' clocks go on.
    if (this.window.isMaximized()) {
      this.actions.onMaximizedHidden(true);
      this.maximizeOnShow();
    }
    this.window.minimize();
    this.window.hide();
    this.refreshMenu();

    if (notifyFirstTime && !this.hideHintShown) {
      this.hideHintShown = true;
      const strings = TRAY_STRINGS[this.actions.getLanguage()];
      try {
        if (process.platform === 'win32' && this.tray) {
          this.tray.displayBalloon({
            title: strings.balloonTitle,
            content: strings.balloonBody,
          });
        } else if (Notification.isSupported()) {
          new Notification({
            title: strings.notifyTitle,
            body: strings.notifyBody,
            silent: true,
          }).show();
        }
      } catch {
        // ignore notification errors on headless/restricted desktops
      }
    }
  }

  toggleWindow(): void {
    if (this.window.isDestroyed()) return;
    if (this.window.isVisible() && !this.window.isMinimized()) {
      this.hideToTray(false);
    } else {
      this.showWindow();
    }
  }

  /** One game: a single choice. More: one for each, after the one for all of them. */
  private ultraEcoItems(): MenuItemConstructorOptions[] {
    const games = this.actions.ultraEcoGames?.() ?? [];
    const item = (label: string, of: typeof games): MenuItemConstructorOptions => {
      const on = of.every((game) => game.on);
      return { label, type: 'checkbox', checked: on, click: () => this.actions.onSetUltraEco?.(of.map(({ id }) => id), !on) };
    };
    if (games.length === 0) return [];
    if (games.length === 1) return [item(L`Ultra Eco`, games)];
    return [{ label: L`Ultra Eco`, submenu: [item(L`Todos os jogos`, games), { type: 'separator' }, ...games.map((game) => item(game.name, [game]))] }];
  }

  refreshMenu(): void {
    this.updateWindowTitle();
    if (!this.tray) return;
    const strings = TRAY_STRINGS[this.actions.getLanguage()];
    this.updateTrayIconAndTooltip();
    const isVisible = !this.window.isDestroyed() && this.window.isVisible() && !this.window.isMinimized();
    const muted = this.actions.isGlobalMuted();

    const template: MenuItemConstructorOptions[] = [];
    if (this.availableVersion) {
      template.push(
        {
          label: formatTrayVersion(strings.updateMenuItem, this.availableVersion),
          click: () => {
            this.showWindow();
            this.actions.onInstallUpdate();
          },
        },
        { type: 'separator' },
      );
    }

    template.push(
      {
        label: isVisible ? strings.hideToTray : strings.showApp,
        click: () => this.toggleWindow(),
      },
      { type: 'separator' },
      {
        label: muted ? strings.unmuteGlobal : strings.muteGlobal,
        click: () => this.actions.onToggleGlobalMute(),
      },
      {
        label: strings.hibernateRam,
        click: () => {
          void this.actions.onHibernateInactive();
        },
      },
      ...this.ultraEcoItems(),
      {
        label: strings.checkUpdates,
        click: () => {
          this.showWindow();
          this.actions.onCheckUpdates();
        },
      },
      { type: 'separator' },
      {
        label: strings.quitAll,
        click: () => this.actions.onQuit(),
      },
    );

    const menu = Menu.buildFromTemplate(template);
    this.tray.setContextMenu(menu);
  }

  dispose(): void {
    this.activeUpdateNotification = null;
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
