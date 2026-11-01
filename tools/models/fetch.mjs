// Downloads the Rocketbox avatars, animals and animations listed in models.json into raw/.
// Only colour (and opacity) textures are fetched; normal/specular maps are skipped to keep things light,
// except for the two player characters who get normal maps too.
// Usage: node tools/models/fetch.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'models.json'), 'utf8'));
const tree = JSON.parse(fs.readFileSync(path.join(here, 'rocketbox-tree.json'), 'utf8')).tree;
const raw = path.join(here, 'raw');
const FOLDERS = {
  static: 'Assets/Animations/all_animations_max_motextr_static/',
  xy: 'Assets/Animations/all_animations_max_motextr_xy/',
  xyz: 'Assets/Animations/all_animations_max_motextr_xyz/',
};

const jobs = [];
for (const [id, a] of [...Object.entries(cfg.avatars), ...Object.entries(cfg.animals)]) {
  const player = a.role === 'player';
  for (const f of tree) {
    if (f.type !== 'blob' || !f.path.startsWith(a.path + '/')) continue;
    const name = f.path.split('/').pop();
    const keep =
      (/\/Export\/[^/]+\.fbx$/.test(f.path) && !name.includes('_facial')) ||
      /_color\.tga$/i.test(name) ||
      /opacity/i.test(name) ||
      (player && /_(body|head)_normal\.tga$/i.test(name));
    if (keep) jobs.push({ url: cfg.source + f.path, out: path.join(raw, 'avatars', id, name), size: f.size });
  }
}
for (const [id, v] of Object.entries(cfg.animations)) {
  for (const g of ['m', 'f']) {
    const [folder, name] = v[g].split('/');
    jobs.push({ url: cfg.source + FOLDERS[folder] + name + '.max.fbx', out: path.join(raw, 'anims', `${g}_${id}.fbx`), size: 0 });
  }
}

let done = 0, bytes = 0;
const total = jobs.length;
async function worker() {
  while (jobs.length) {
    const j = jobs.shift();
    if (fs.existsSync(j.out) && (!j.size || fs.statSync(j.out).size === j.size)) { done++; continue; }
    fs.mkdirSync(path.dirname(j.out), { recursive: true });
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(j.url, { signal: AbortSignal.timeout(180_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(j.out + '.part', buf);
        fs.renameSync(j.out + '.part', j.out);
        bytes += buf.length;
        break;
      } catch (e) {
        if (attempt === 3) console.error(`FAILED ${j.url}: ${e.message}`);
        else await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
      }
    }
    if (++done % 20 === 0) console.log(`${done}/${total} files, ${(bytes / 1e6).toFixed(0)} MB`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`done: ${done}/${total} files, ${(bytes / 1e6).toFixed(0)} MB downloaded`);
