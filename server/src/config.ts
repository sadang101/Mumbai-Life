import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT } from '@ml/shared';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  port: Number(process.env.PORT ?? DEFAULT_PORT),
  /** Listen address; HOST=127.0.0.1 behind a proxy on the same machine (unset: every interface). */
  host: process.env.HOST,
  production: process.env.NODE_ENV === 'production',
  /**
   * When false (the default for now) the world clock and simulation freeze while nobody is online.
   * Set WORLD_ALWAYS_RUNNING=1 once the game lives on an always-on server.
   */
  worldAlwaysRunning: process.env.WORLD_ALWAYS_RUNNING === '1',
  dataDir: process.env.DATA_DIR ?? path.join(serverRoot, 'data'),
  /** Where the world is kept: 'sqlite' (world.db, with snapshots) or 'json' (world.json). */
  store: (process.env.STORE ?? (process.env.NODE_ENV === 'production' ? 'sqlite' : 'json')) as 'sqlite' | 'json',
  /**
   * Behind a reverse proxy (Caddy, nginx, Cloudflare Tunnel) every socket comes from the proxy; set
   * TRUST_PROXY=1 so login throttling uses the client address from X-Forwarded-For instead.
   */
  trustProxy: process.env.TRUST_PROXY === '1',
  /** accounts.json (hashed passcodes) and, in development, dev-seed.json. On a host, keep it next to the data. */
  configDir: process.env.CONFIG_DIR ?? path.join(serverRoot, 'config'),
  /** Built client served in production so the whole game runs on one port. */
  clientDist: path.resolve(serverRoot, '..', 'client', 'dist'),
  autosaveMs: 30_000,
};
