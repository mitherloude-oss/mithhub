import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronBin = require('electron');

const args = ['.'];
if (process.platform === 'linux' && process.env.ELECTRON_USE_SANDBOX !== '1') {
  args.push('--no-sandbox');
}

const child = spawn(String(electronBin), args, {
  stdio: 'inherit',
  windowsHide: false,
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
