// Starts the dev server or client from this repo whatever the caller's working directory is
// (a launcher outside the project folder can't use `npm -w`):  node tools/dev-here.mjs server|client
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const which = process.argv[2];
if (which !== 'server' && which !== 'client') {
  console.error('usage: node tools/dev-here.mjs server|client');
  process.exit(1);
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
// Optional third argument: the game server's port, when it is not the default 2567 (the client proxies /ws to it).
const env = { ...process.env };
if (process.argv[3]) env.SERVER_PORT = process.argv[3];
const child = spawn(npm, ['run', 'dev', '-w', which], { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32' });
child.on('exit', (code) => process.exit(code ?? 0));
