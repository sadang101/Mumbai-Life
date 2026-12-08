// Usage: npm run backup                 (a dated copy of the whole database in data/backups/)
//        npm run backup:list            (the hourly and daily snapshots kept inside it)
// Safe while the server runs. Uses STORE / DATA_DIR like the server (config.ts).
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.ts';
import { SqliteStore } from '../store.ts';

const dir = path.join(config.dataDir, 'backups');
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
if (config.store !== 'sqlite') {
  const src = path.join(config.dataDir, 'world.json');
  if (!fs.existsSync(src)) {
    console.error(`Nothing to back up: ${src} does not exist.`);
    process.exit(1);
  }
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `world-${stamp}.json`);
  fs.copyFileSync(src, out);
  console.log(`Backed up ${src} -> ${out}`);
  process.exit(0);
}
const store = new SqliteStore();
if (process.argv.includes('--list')) {
  const rows = store.snapshots();
  if (!rows.length) console.log('No snapshots yet (the first save makes one).');
  for (const s of rows) {
    console.log(`${String(s.id).padStart(5)}  ${new Date(s.takenAt).toISOString().replace('T', ' ').slice(0, 16)}  ${s.kind.padEnd(7)}  day ${Math.floor(s.gameMinutes / 1440) + 1}  ${(s.bytes / 1024).toFixed(0)} KB`);
  }
} else {
  const out = path.join(dir, `world-${stamp}.db`);
  store.backupTo(out);
  console.log(`Backed up ${store.file} -> ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
}
store.close();
