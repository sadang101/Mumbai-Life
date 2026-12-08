import http from 'node:http';
import { WebSocketServer } from 'ws';
import { ACCOUNTS, NET_SEND_HZ, registerDevQuests, type ClientMsg } from '@ml/shared';
import { loadAccounts, verifyPasscode } from './accounts.ts';
import { config } from './config.ts';
import { openStore } from './store.ts';
import { serveStatic } from './static.ts';
import { World, send } from './world.ts';

// Dev-only test quests for the quest-engine features (MISSIONS.md), never in production.
if (!config.production) registerDevQuests();
const accounts = loadAccounts();
const world = new World(openStore());

// ---------------------------------------------------------------- static client (production, compressed: static.ts)
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, online: world.sessions.size }));
    return;
  }
  serveStatic(config.clientDist, urlPath, req, res);
});

// ---------------------------------------------------------------- websocket
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const failedLogins = new Map<string, { count: number; until: number }>();

wss.on('connection', (socket, req) => {
  // The last entry is the one our proxy added; earlier ones are whatever the client sent.
  const fwd = config.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()!.trim() : '';
  const ip = fwd || req.socket.remoteAddress || '?';
  let playerId: string | null = null;
  const authTimer = setTimeout(() => !playerId && socket.close(), 15_000);

  socket.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return send(socket, { t: 'error', code: 'bad_msg', message: 'Invalid message' });
    }
    // Valid JSON is not yet a message: `null` or a number here used to crash the whole server.
    if (!msg || typeof msg !== 'object') return send(socket, { t: 'error', code: 'bad_msg', message: 'Invalid message' });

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
    try {
      world.handle(playerId, msg);
    } catch (e) {
      console.error('[server] message failed', playerId, (msg as { t?: unknown }).t, e);
    }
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
  try {
    world.tick(now - last);
  } catch (e) {
    console.error('[server] tick failed', e);
  }
  last = now;
}, 1000 / NET_SEND_HZ);
setInterval(() => world.autosave(), config.autosaveMs);

function shutdown() {
  console.log('[server] saving and shutting down');
  world.persist();
  process.exit(0);
}
process.on('SIGINT', shutdown);
// Anything else that slips through: save what we have, then exit so systemd/Docker restarts a clean process.
process.on('uncaughtException', (e) => {
  console.error('[server] uncaught', e);
  try { world.persist(); } catch (err) { console.error('[server] save after crash failed', err); }
  process.exit(1);
});
process.on('SIGTERM', shutdown);

server.listen(config.port, config.host, () => {
  console.log(`[server] Mumbai Life server on http://localhost:${config.port}  (ws: /ws)`);
  console.log(`[server] world ${config.worldAlwaysRunning ? 'always running' : 'pauses when nobody is online'}`);
});
