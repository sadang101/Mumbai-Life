import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { ACCOUNTS, NET_SEND_HZ, type ClientMsg } from '@ml/shared';
import { loadAccounts, verifyPasscode } from './accounts.ts';
import { config } from './config.ts';
import { JsonFileStore } from './store.ts';
import { World, send } from './world.ts';

const accounts = loadAccounts();
const world = new World(new JsonFileStore());

// ---------------------------------------------------------------- static client (production)
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, online: world.sessions.size }));
    return;
  }
  const root = config.clientDist;
  let file = path.normalize(path.join(root, urlPath));
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(404).end('Client not built. In development open the Vite dev server instead.');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

// ---------------------------------------------------------------- websocket
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const failedLogins = new Map<string, { count: number; until: number }>();

wss.on('connection', (socket, req) => {
  const ip = req.socket.remoteAddress ?? '?';
  let playerId: string | null = null;
  const authTimer = setTimeout(() => !playerId && socket.close(), 15_000);

  socket.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return send(socket, { t: 'error', code: 'bad_msg', message: 'Invalid message' });
    }

    if (!playerId) {
      if (msg.t !== 'auth') return;
      const lock = failedLogins.get(ip);
      if (lock && lock.until > Date.now()) {
        return send(socket, { t: 'error', code: 'rate_limited', message: 'Too many attempts. Wait a minute.' });
      }
      const name = String(msg.name ?? '').toLowerCase().trim();
      const ok = ACCOUNTS.some((a) => a.id === name) && verifyPasscode(accounts[name], String(msg.passcode ?? ''));
      if (!ok) {
        const entry = { count: (lock?.count ?? 0) + 1, until: 0 };
        if (entry.count >= 5) entry.until = Date.now() + 60_000;
        failedLogins.set(ip, entry);
        return send(socket, { t: 'error', code: 'bad_auth', message: 'Wrong name or passcode.' });
      }
      failedLogins.delete(ip);
      clearTimeout(authTimer);
      playerId = name;
      world.join(name, socket);
      return;
    }
    world.handle(playerId, msg);
  });

  socket.on('close', () => {
    clearTimeout(authTimer);
    if (playerId) world.leave(playerId, socket);
  });
});

// ---------------------------------------------------------------- loops
let last = Date.now();
setInterval(() => {
  const now = Date.now();
  world.tick(now - last);
  last = now;
}, 1000 / NET_SEND_HZ);
setInterval(() => world.autosave(), config.autosaveMs);

function shutdown() {
  console.log('[server] saving and shutting down');
  world.persist();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(config.port, () => {
  console.log(`[server] Mumbai Life server on http://localhost:${config.port}  (ws: /ws)`);
  console.log(`[server] world ${config.worldAlwaysRunning ? 'always running' : 'pauses when nobody is online'}`);
});
