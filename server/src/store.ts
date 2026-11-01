import fs from 'node:fs';
import path from 'node:path';
import type { MarketState, PlayerSave, SharedState, WorldNpcs } from '@ml/shared';
import { config } from './config.ts';

export interface WorldSave {
  version: 1;
  gameMinutes: number;
  players: Record<string, PlayerSave>;
  /** Joint account, messages and relationship (added after version 1 saves; may be missing). */
  shared?: SharedState;
  /** Prices, candles and news (MARKET.md). */
  market?: MarketState;
  /** NPC memory of each player (NPC_MEMORY.md). */
  npcs?: WorldNpcs;
}

/**
 * Persistence boundary. Phase 1 uses a JSON file; when the game moves to an always-on
 * host this interface gets a database-backed implementation instead.
 */
export interface WorldStore {
  load(): WorldSave | null;
  save(world: WorldSave): void;
}

export class JsonFileStore implements WorldStore {
  private file = path.join(config.dataDir, 'world.json');

  load(): WorldSave | null {
    if (!fs.existsSync(this.file)) return null;
    return JSON.parse(fs.readFileSync(this.file, 'utf8'));
  }

  save(world: WorldSave) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(world, null, 2));
    fs.renameSync(tmp, this.file);
  }
}
