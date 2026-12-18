// Publishes a new version for this PC: tests, packs it next to the previous ones and points to it.
// The open MithHub notices it by itself and shows the "Atualizar agora" button.
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const versions = path.join(root, 'versoes');
const run = (command) => execSync(command, { cwd: root, stdio: 'inherit' });
const stamp = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours() * 10000 + d.getMinutes() * 100 + d.getSeconds()]
  .map((n, i) => String(n).padStart([4, 2, 2, 6][i], '0')).join('-');

run('npm test');
const name = stamp(new Date());
run(`npx electron-builder --win dir --publish never -c.directories.output=versoes/montagem`);
fs.renameSync(path.join(versions, 'montagem', 'win-unpacked'), path.join(versions, name));
const exe = path.join(versions, name, 'MithHub.exe');
if (!fs.existsSync(exe)) throw new Error(`Not built: ${exe}`);
fs.writeFileSync(path.join(versions, 'atual.json'), JSON.stringify({ pasta: name }));

// One shortcut on the desktop, always on the newest version.
const ps = `$s=New-Object -ComObject WScript.Shell; $l=$s.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'MithHub.lnk')); $l.TargetPath=$env:MITHHUB_EXE; $l.WorkingDirectory=Split-Path $env:MITHHUB_EXE; $l.Save()`;
execFileSync('powershell', ['-NoProfile', '-Command', ps], { env: { ...process.env, MITHHUB_EXE: exe }, stdio: 'inherit' });

// Keeps the last 3; a version still open is locked by Windows and simply stays for next time.
const old = fs.readdirSync(versions).filter((n) => /^\d{4}-\d\d-\d\d-\d{6}$/.test(n)).sort().slice(0, -3);
for (const folder of old) {
  const target = path.join(versions, folder);
  try {
    fs.renameSync(target, `${target}-apagar`);
    fs.rmSync(`${target}-apagar`, { recursive: true, force: true });
  } catch {
    console.log(`Kept for now (in use): ${folder}`);
  }
}
console.log(`Published: ${exe}`);
