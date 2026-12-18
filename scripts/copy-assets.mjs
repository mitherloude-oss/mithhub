import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const rendererSrcDir = path.join(rootDir, 'src', 'renderer');
const rendererDistDir = path.join(rootDir, 'dist', 'renderer');
const assetsDistDir = path.join(rootDir, 'dist', 'assets');

const STATIC_ASSETS = ['index.html', ...fs.readdirSync(rendererSrcDir).filter((name) => name.endsWith('.css'))];

fs.mkdirSync(rendererDistDir, { recursive: true });
fs.mkdirSync(assetsDistDir, { recursive: true });

for (const filename of STATIC_ASSETS) {
  const srcPath = path.join(rendererSrcDir, filename);
  const destPath = path.join(rendererDistDir, filename);

  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, destPath);
  }
}

for (const folder of ['covers', 'logos']) {
  fs.cpSync(path.join(rendererSrcDir, folder), path.join(rendererDistDir, folder), { recursive: true });
}

for (const icon of ['icon.png', 'tray.png']) {
  const iconSrc = path.join(rootDir, 'build', icon);
  if (fs.existsSync(iconSrc)) {
    fs.copyFileSync(iconSrc, path.join(assetsDistDir, icon));
  }
}

// Plain scripts that run inside the isolated ValorIdle page.
fs.cpSync(path.join(rootDir, 'src', 'sim'), path.join(rootDir, 'dist', 'sim'), { recursive: true });
