// Sends the code, without this folder's history, to the repository in OWN_REPO.
//   npm run codigo -- "what changed"            copies, checks and pushes
//   npm run codigo -- "what changed" --ensaio   copies and checks, without pushing
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const message = args.find((arg) => !arg.startsWith('--'));
const stop = (text) => {
  console.error(text);
  process.exit(1);
};
if (!message) stop('Diga o que mudou: npm run codigo -- "o que mudou"');
const repo = /OWN_REPO: string \| null = '([\w.-]+\/[\w.-]+)'/.exec(fs.readFileSync(path.join(root, 'src/shared/updater.ts'), 'utf8'))?.[1];
if (!repo) stop('Falta o endereço em OWN_REPO, em src/shared/updater.ts.');
const ghLocal = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'gh', 'bin', 'gh.exe');
const ghPath = fs.existsSync(ghLocal) ? ghLocal : 'gh';
const copy = path.join(root, 'versoes', 'codigo-github');
const run = (file, params, cwd = copy) => execFileSync(file, params, { cwd, encoding: 'utf8' }).trim();
// The sign-in comes from the GitHub CLI: nothing is written in the repository or in the git settings.
const git = (...params) => run('git', ['-c', 'credential.helper=', '-c', `credential.helper=!"${ghPath.replaceAll('\\', '/')}" auth git-credential`, '-c', 'core.autocrlf=false', ...params]);

if (!fs.existsSync(path.join(copy, '.git'))) {
  fs.mkdirSync(copy, { recursive: true });
  git('init', '-b', 'main');
  git('remote', 'add', 'origin', `https://github.com/${repo}.git`);
}
try {
  git('fetch', 'origin', 'main');
  git('reset', '--mixed', 'origin/main');
} catch {
  // Nothing there yet: this is the first time.
}
for (const name of fs.readdirSync(copy)) if (name !== '.git') fs.rmSync(path.join(copy, name), { recursive: true, force: true });

const { username, homedir } = os.userInfo();
const personal = [homedir, homedir.replaceAll('\\', '/'), homedir.replaceAll('\\', '\\\\'), `\\${username}\\`, `/${username}/`].map((text) => text.toLowerCase());
// Words only this PC knows (names, for example), one per line. The files are read as latin1, and so are they.
const privateWords = path.join(root, 'versoes', 'palavras-privadas.txt');
if (fs.existsSync(privateWords)) {
  personal.push(...fs.readFileSync(privateWords, 'utf8').split(/\r?\n/).filter(Boolean).map((word) => Buffer.from(word, 'utf8').toString('latin1').toLowerCase()));
}
const files = run('git', ['ls-files', '-co', '--exclude-standard', '-z'], root).split('\0').filter((name) => name && !name.startsWith('.github/') && name !== 'distribuicao/README.md');
for (const name of files) {
  const from = path.join(root, name);
  if (!fs.existsSync(from)) continue;
  const bytes = fs.readFileSync(from);
  const text = bytes.toString('latin1').toLowerCase();
  // The checks themselves name what they look for.
  const bad = personal.some((part) => text.includes(part)) || (/[\w.]+@gmail\.com|gh[opsu]_[a-z0-9]{30}/.test(text) && !name.startsWith('scripts/'));
  if (bad) stop(`Parei: há um dado deste PC em ${name}. Nada foi enviado.`);
  // The front page is about this version; the original one stays in docs.
  const to = path.join(copy, name === 'README.md' ? 'docs/README-original.md' : name);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, bytes);
}
fs.copyFileSync(path.join(root, 'distribuicao/README.md'), path.join(copy, 'README.md'));
git('add', '-A');
if (!git('status', '--porcelain')) stop('Nada mudou desde o último envio.');
const who = JSON.parse(run(ghPath, ['api', 'user']));
// The author is the GitHub account with its private address, never the e-mail of this PC.
const author = ['-c', `user.name=${who.login}`, '-c', `user.email=${who.id}+${who.login}@users.noreply.github.com`];
if (args.includes('--ensaio')) {
  console.log(`Rehearsal: ${git('diff', '--cached', '--shortstat')}`);
} else {
  git(...author, 'commit', '-q', '-m', message, '-m', 'Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>');
  git('push', '-u', 'origin', 'main');
  console.log(`Sent: https://github.com/${repo}`);
}
