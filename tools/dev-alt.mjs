// Runs a second dev server + client on other ports with its own save, so two sessions can test
// side by side without sharing a world:  node tools/dev-alt.mjs server|client
// Ports: server 2667, client 5273. Save: server/data/alt/world.json.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const which = process.argv[2];
const env = { ...process.env, PORT: '2667', SERVER_PORT: '2667', CLIENT_PORT: '5273', DATA_DIR: path.join(root, 'server', 'data', 'alt') };
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
if (which !== 'server' && which !== 'client') {
  console.error('usage: node tools/dev-alt.mjs server|client');
  process.exit(1);
}
const child = spawn(npm, ['run', 'dev', '-w', which], { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32' });
child.on('exit', (code) => process.exit(code ?? 0));
