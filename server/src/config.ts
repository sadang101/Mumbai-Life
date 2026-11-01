import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT } from '@ml/shared';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  port: Number(process.env.PORT ?? DEFAULT_PORT),
  production: process.env.NODE_ENV === 'production',
  /**
   * When false (the default for now) the world clock and simulation freeze while nobody is online.
   * Set WORLD_ALWAYS_RUNNING=1 once the game lives on an always-on server.
   */
  worldAlwaysRunning: process.env.WORLD_ALWAYS_RUNNING === '1',
  dataDir: process.env.DATA_DIR ?? path.join(serverRoot, 'data'),
  configDir: path.join(serverRoot, 'config'),
  /** Built client served in production so the whole game runs on one port. */
  clientDist: path.resolve(serverRoot, '..', 'client', 'dist'),
  autosaveMs: 30_000,
};
