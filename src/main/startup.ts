import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { app } from 'electron';
import { L } from '../shared/messages';

function getLinuxAutostartPath(): string {
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'autostart', 'mithhub.desktop');
}

function escapeDesktopExec(value: string): string {
  return /[\s"\\]/.test(value) ? `"${value.replace(/(["\\])/g, '\\$1')}"` : value;
}

/**
 * Configures OS-level startup launch (Windows/macOS via Electron login item
 * settings, Linux via standard XDG ~/.config/autostart/*.desktop entry).
 */
export function applyLaunchAtLogin(enabled: boolean, minimized: boolean): void {
  try {
    if (process.platform === 'win32' || process.platform === 'darwin') {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        args: minimized ? ['--minimized'] : [],
      });
      return;
    }

    if (process.platform === 'linux') {
      const desktopPath = getLinuxAutostartPath();
      if (!enabled) {
        if (fs.existsSync(desktopPath)) {
          fs.unlinkSync(desktopPath);
        }
        return;
      }

      const execBin = process.env.APPIMAGE || process.execPath;
      const execArgs = minimized ? ' --minimized' : '';
      const content = [
        '[Desktop Entry]',
        'Type=Application',
        'Version=1.0',
        'Name=MithHub',
        L`Comment=Hub multi-perfil leve para jogos idle de navegador`,
        `Exec=${escapeDesktopExec(execBin)}${execArgs}`,
        'Terminal=false',
        'X-GNOME-Autostart-enabled=true',
        '',
      ].join('\n');

      fs.mkdirSync(path.dirname(desktopPath), { recursive: true });
      fs.writeFileSync(desktopPath, content, 'utf8');
    }
  } catch {
    // Never crash app if OS autostart permission is restricted
  }
}

export function shouldStartMinimized(argv: readonly string[] = process.argv): boolean {
  return argv.includes('--minimized');
}
