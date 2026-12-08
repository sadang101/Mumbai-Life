// npm test -w server: the SQLite store's import, snapshot rotation and backup copy (the data-safety code).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { SNAPSHOT_KEEP, SqliteStore, type WorldSave } from './store.ts';

test('imports world.json, keeps 48 hourly + 30 daily over 40 days, backs up', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ml-store-'));
  const world: WorldSave = { version: 1, gameMinutes: 600, players: {} };
  fs.writeFileSync(path.join(dir, 'world.json'), JSON.stringify(world));
  let t = Date.UTC(2026, 11, 7);
  const s = new SqliteStore(path.join(dir, 'world.db'), () => t);
  const w = s.load()!;
  assert.deepEqual(w, world);
  assert.ok(s.snapshots().some((x) => x.kind === 'import'));

  for (let i = 0; i < 40 * 144; i++) { t += 600_000; w.gameMinutes += 10; s.save(w); }
  const snaps = s.snapshots();
  const n = (k: string) => snaps.filter((x) => x.kind === k).length;
  assert.equal(n('hourly'), SNAPSHOT_KEEP.hourly);
  assert.equal(n('daily'), SNAPSHOT_KEEP.daily);
  assert.equal(s.readSnapshot(snaps[0].id)!.gameMinutes, w.gameMinutes, 'newest snapshot is the last save');
  s.close();

  const s2 = new SqliteStore(path.join(dir, 'world.db'), () => t);
  assert.equal(s2.load()!.gameMinutes, w.gameMinutes);
  s2.backupTo(path.join(dir, 'backups', 'copy.db'));
  const s3 = new SqliteStore(path.join(dir, 'backups', 'copy.db'), () => t);
  assert.equal(s3.load()!.gameMinutes, w.gameMinutes);
  assert.equal(s3.snapshots().length, s2.snapshots().length);
  s2.close();
  s3.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
