// Usage: npm run restore -- <snapshot id>        (from npm run backup:list)
//        npm run restore -- <file.json>          (a world.json, e.g. from data/backups/)
// Stop the server first: it would overwrite the restored world on its next autosave.
// The world being replaced is kept as a 'pre-restore' snapshot, so a restore can itself be undone.
import fs from 'node:fs';
import { config } from '../config.ts';
import { SqliteStore, type WorldSave } from '../store.ts';

const arg = process.argv[2];
if (!arg) {
  console.error('Usage: npm run restore -- <snapshot id | world.json file>');
  process.exit(1);
}
if (config.store !== 'sqlite') {
  console.error('restore works on the SQLite store (STORE=sqlite). With the JSON store, copy the file over data/world.json yourself.');
  process.exit(1);
}
// A running server keeps the world in memory and would save over the restore within 30 seconds.
if (await fetch(`http://localhost:${config.port}/health`).then(() => true, () => false)) {
  console.error(`The server is running on port ${config.port}. Stop it first, then restore.`);
  process.exit(1);
}
const store = new SqliteStore();
let world: WorldSave | null;
if (/^\d+$/.test(arg)) {
  world = store.readSnapshot(Number(arg));
  if (!world) {
    console.error(`No snapshot ${arg}. See: npm run backup:list`);
    process.exit(1);
  }
} else {
  world = JSON.parse(fs.readFileSync(arg, 'utf8')) as WorldSave;
  if (!world || typeof world.gameMinutes !== 'number' || !world.players) {
    console.error(`${arg} does not look like a world save.`);
    process.exit(1);
  }
}
const current = store.load();
if (current) store.snapshot(current, 'pre-restore');
store.save(world);
store.close();
console.log(`Restored ${arg} (day ${Math.floor(world.gameMinutes / 1440) + 1}). The previous world is kept as a pre-restore snapshot.`);
