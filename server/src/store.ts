import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
 * Persistence boundary: a JSON file in development (JsonFileStore), SQLite with a rolling backup history
 * on an always-on host (SqliteStore). Pick with STORE (config.ts).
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

/** How long snapshots are kept (BACKUPS in docs/DEPLOY.md). */
export const SNAPSHOT_KEEP = { hourly: 48, daily: 30 };
const HOUR = 3_600_000;

export interface SnapshotInfo {
  id: number;
  takenAt: number;
  kind: string;
  gameMinutes: number;
  bytes: number;
}

/**
 * The world in SQLite (node:sqlite, built into Node 22: no native module to compile on the host). One row
 * holds the live world; every save also keeps a rolling history in `snapshots`: one an hour for two days
 * and one a day for a month, so a bad day (or a bug) can be rolled back with `npm run restore`. WAL mode:
 * a crash mid-save leaves the last good world.
 *
 * On first start with an empty database it imports data/world.json if there is one.
 */
export class SqliteStore implements WorldStore {
  readonly file: string;
  private db: DatabaseSync;

  constructor(file = path.join(config.dataDir, 'world.db'), private now = () => Date.now()) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS world (id INTEGER PRIMARY KEY CHECK (id = 1), saved_at INTEGER NOT NULL, game_minutes INTEGER NOT NULL, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, taken_at INTEGER NOT NULL, kind TEXT NOT NULL, game_minutes INTEGER NOT NULL, json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS snapshots_kind ON snapshots (kind, taken_at);
    `);
  }

  load(): WorldSave | null {
    const row = this.db.prepare('SELECT json FROM world WHERE id = 1').get() as { json: string } | undefined;
    if (row) return JSON.parse(row.json);
    const legacy = path.join(path.dirname(this.file), 'world.json');
    if (!fs.existsSync(legacy)) return null;
    const world = JSON.parse(fs.readFileSync(legacy, 'utf8')) as WorldSave;
    this.save(world);
    this.snapshot(world, 'import');
    console.log(`[store] imported ${legacy} into ${this.file}`);
    return world;
  }

  save(world: WorldSave) {
    const json = JSON.stringify(world);
    this.db
      .prepare('INSERT INTO world (id, saved_at, game_minutes, json) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET saved_at = excluded.saved_at, game_minutes = excluded.game_minutes, json = excluded.json')
      .run(this.now(), Math.round(world.gameMinutes), json);
    this.rotate(world, json);
  }

  /** Keeps the hourly and daily history and prunes what is past its keep. */
  private rotate(world: WorldSave, json: string) {
    const last = (kind: string) => (this.db.prepare('SELECT MAX(taken_at) AS t FROM snapshots WHERE kind = ?').get(kind) as { t: number | null }).t ?? 0;
    const t = this.now();
    if (t - last('hourly') >= HOUR) this.snapshot(world, 'hourly', json);
    if (t - last('daily') >= 24 * HOUR) this.snapshot(world, 'daily', json);
    for (const [kind, keep] of Object.entries(SNAPSHOT_KEEP)) {
      this.db.prepare('DELETE FROM snapshots WHERE kind = ? AND id NOT IN (SELECT id FROM snapshots WHERE kind = ? ORDER BY taken_at DESC LIMIT ?)').run(kind, kind, keep);
    }
  }

  snapshot(world: WorldSave, kind: string, json = JSON.stringify(world)) {
    this.db.prepare('INSERT INTO snapshots (taken_at, kind, game_minutes, json) VALUES (?, ?, ?, ?)').run(this.now(), kind, Math.round(world.gameMinutes), json);
  }

  snapshots(): SnapshotInfo[] {
    return (this.db.prepare('SELECT id, taken_at, kind, game_minutes, LENGTH(json) AS bytes FROM snapshots ORDER BY taken_at DESC, id DESC').all() as {
      id: number; taken_at: number; kind: string; game_minutes: number; bytes: number;
    }[]).map((r) => ({ id: r.id, takenAt: r.taken_at, kind: r.kind, gameMinutes: r.game_minutes, bytes: r.bytes }));
  }

  readSnapshot(id: number): WorldSave | null {
    const row = this.db.prepare('SELECT json FROM snapshots WHERE id = ?').get(id) as { json: string } | undefined;
    return row ? JSON.parse(row.json) : null;
  }

  /** A consistent copy of the whole database (world and history) in one file, safe while the server runs. */
  backupTo(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) fs.rmSync(file);
    this.db.prepare('VACUUM INTO ?').run(file);
  }

  close() {
    this.db.close();
  }
}

/** STORE=json|sqlite; production defaults to sqlite, development keeps the plain JSON file. */
export function openStore(): WorldStore {
  return config.store === 'sqlite' ? new SqliteStore() : new JsonFileStore();
}
