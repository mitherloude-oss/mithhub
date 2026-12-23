// Sends a new version to the friends: tests, builds the installer, checks that nothing personal is in
// it and publishes it on GitHub Releases. Each installed MithHub looks there once an hour.
//   npm run amigos -- "what changed"            publishes the version in package.json
//   npm run amigos -- "what changed" --ensaio   does everything except publishing
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const rehearsal = args.includes('--ensaio');
const notes = args.find((arg) => !arg.startsWith('--'));
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const repo = /OWN_REPO: string \| null = '([\w.-]+\/[\w.-]+)'/.exec(fs.readFileSync(path.join(root, 'src/shared/updater.ts'), 'utf8'))?.[1];
const tag = `v${version}`;
// Never through a shell: the notes are free text.
const ghLocal = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'gh', 'bin', 'gh.exe');
const gh = (...params) => execFileSync(fs.existsSync(ghLocal) ? ghLocal : 'gh', params, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

if (!notes) stop('Diga o que mudou: npm run amigos -- "o que mudou"');
if (!rehearsal) {
  if (!repo) stop('Falta o endereço: preencha OWN_REPO em src/shared/updater.ts com "usuario/repositorio".');
  try {
    gh('auth', 'status');
  } catch {
    stop('Falta entrar no GitHub: instale o GitHub CLI e rode "gh auth login".');
  }
  // Friends only get a version with a higher number, so a repeated one would reach nobody.
  let last = null;
  try {
    last = JSON.parse(gh('release', 'view', '--repo', repo, '--json', 'tagName')).tagName;
  } catch {
    // The first release: there is nothing to compare with.
  }
  const number = (text) => text.replace(/^v/, '').split('.').reduce((sum, part) => sum * 1000 + Number(part), 0);
  if (last && number(tag) <= number(last)) stop(`Os amigos já têm a ${last}. Aumente "version" em package.json antes de publicar.`);
}

execSync('npm test', { cwd: root, stdio: 'inherit' });
const out = path.join('versoes', 'amigos');
fs.rmSync(path.join(root, out), { recursive: true, force: true });
execSync(`npx electron-builder --win nsis --x64 --publish never -c.directories.output=${out.replace('\\', '/')}`, { cwd: root, stdio: 'inherit' });

const installer = path.join(root, out, `MithHub-${version}-Setup-Win64.exe`);
if (!fs.existsSync(installer)) stop(`Not built: ${installer}`);

// The app's own files, uncompressed inside app.asar, must not name this PC or its owner.
const packed = fs.readFileSync(path.join(root, out, 'win-unpacked', 'resources', 'app.asar')).toString('latin1');
const { username, homedir } = os.userInfo();
// Words only this PC knows (names, for example), one per line; see subir-codigo.mjs.
const privateWords = path.join(root, 'versoes', 'palavras-privadas.txt');
const names = fs.existsSync(privateWords) ? fs.readFileSync(privateWords, 'utf8').split(/\r?\n/).filter(Boolean).map((word) => Buffer.from(word, 'utf8').toString('latin1')) : [];
for (const text of [...names, homedir, homedir.replaceAll('\\', '/'), homedir.replaceAll('\\', '\\\\'), `\\${username}\\`, `/${username}/`, '@gmail.com', 'discord.com/api/webhooks/1']) {
  if (packed.toLowerCase().includes(text.toLowerCase())) stop('Parei: há um dado deste PC dentro do instalador. Nada foi publicado.');
}
const bytes = fs.readFileSync(installer);
console.log(`Installer: ${installer}\n${(bytes.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(bytes).digest('hex')}`);
if (rehearsal) {
  console.log('Rehearsal: nothing was published.');
} else {
  gh('release', 'create', tag, installer, '--repo', repo, '--title', `MithHub ${version}`, '--notes', notes, '--latest');
  console.log(`Published: https://github.com/${repo}/releases/latest`);
}
