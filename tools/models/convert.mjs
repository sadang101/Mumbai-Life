// Converts downloaded Rocketbox FBX avatars, animals and animations into web-ready assets.
// Usage: node tools/models/convert.mjs
//
// Output (client/public/models/):
//   manifest.json                     avatar list, material -> texture mapping, heights, clip info
//   avatars/<id>/<id>.glb             skinned mesh (no textures, centimetre units, root scale 0.01)
//   avatars/<id>/*.jpg|png            colour (+normal for players) textures at 1024 px
//   anims/<m|f>.json                  in-place animation clips per gender (three.js clip JSON)
//
// Skin and hair tones are shifted towards South Asian tones during conversion ("skin"/"hair" strength
// in models.json), and the police uniform is recoloured to Mumbai Police khaki.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { THREE, FBXLoader, GLTFExporter, loadFBX } from './node-three.mjs';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'models.json'), 'utf8'));
const raw = path.join(here, 'raw');
const out = path.join(root, 'client', 'public', 'models');
const only = process.argv[2];

// Silence FBXLoader's texture warnings; we handle textures ourselves.
const warn = console.warn;
console.warn = (...a) => (String(a[0]).includes('TGA loader') ? undefined : warn(...a));

// ---------------------------------------------------------------- images
function readTGA(file) {
  const b = fs.readFileSync(file);
  const idLen = b[0], type = b[2], w = b.readUInt16LE(12), h = b.readUInt16LE(14), bpp = b[16], desc = b[17];
  const topOrigin = (desc & 0x20) !== 0;
  const px = bpp / 8;
  const data = new Uint8Array(w * h * 4);
  let p = 18 + idLen;
  const put = (i, o) => {
    data[o] = b[i + 2];
    data[o + 1] = b[i + 1];
    data[o + 2] = b[i];
    data[o + 3] = px === 4 ? b[i + 3] : 255;
  };
  const total = w * h;
  const pixelOut = (n) => {
    const x = n % w, y = Math.floor(n / w);
    const yy = topOrigin ? y : h - 1 - y;
    return (yy * w + x) * 4;
  };
  if (type === 2) {
    for (let n = 0; n < total; n++, p += px) put(p, pixelOut(n));
  } else if (type === 10) {
    let n = 0;
    while (n < total) {
      const c = b[p++];
      const count = (c & 0x7f) + 1;
      if (c & 0x80) {
        for (let k = 0; k < count; k++) put(p, pixelOut(n++));
        p += px;
      } else {
        for (let k = 0; k < count; k++, p += px) put(p, pixelOut(n++));
      }
    }
  } else throw new Error(`Unsupported TGA type ${type} in ${file}`);
  return { w, h, data };
}

function downsample(img, target) {
  let { w, h, data } = img;
  while (w > target) {
    const nw = w >> 1, nh = h >> 1;
    const d = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        for (let c = 0; c < 4; c++) {
          const i = ((y * 2) * w + x * 2) * 4 + c;
          d[(y * nw + x) * 4 + c] = (data[i] + data[i + 4] + data[i + w * 4] + data[i + w * 4 + 4] + 2) >> 2;
        }
      }
    }
    w = nw; h = nh; data = d;
  }
  return { w, h, data };
}

const isSkin = (r, g, b) => r > 95 && g > 40 && b > 20 && Math.max(r, g, b) - Math.min(r, g, b) > 15 && r - g > 12 && r > b;
const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Shifts skin pixels towards a warm brown while keeping their shading. */
function tintSkin(img, strength) {
  if (strength <= 0) return;
  const d = img.data;
  let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (isSkin(d[i], d[i + 1], d[i + 2])) { sum += lum(d[i], d[i + 1], d[i + 2]); n++; }
  if (!n) return;
  const mean = sum / n;
  const base = [150, 100, 72];
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (!isSkin(r, g, b)) continue;
    const k = lum(r, g, b) / mean;
    for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, Math.max(0, d[i + c] + (base[c] * k - d[i + c]) * strength));
  }
}

/** Darkens hair (opacity textures) towards black-brown. */
function darkenHair(img, strength) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const l = lum(d[i], d[i + 1], d[i + 2]) / 255;
    const target = [22 + 40 * l, 16 + 28 * l, 12 + 20 * l];
    for (let c = 0; c < 3; c++) d[i + c] += (target[c] - d[i + c]) * strength;
  }
}

/** Recolours blue uniform fabric to Mumbai Police khaki. */
function khaki(img) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (b === max && b - r > 12 && (max - min) / (max || 1) > 0.12) {
      const k = lum(r, g, b) / 110;
      d[i] = Math.min(255, 196 * k);
      d[i + 1] = Math.min(255, 168 * k);
      d[i + 2] = Math.min(255, 112 * k);
    }
  }
}

function writeJPG(img, file, quality = 85) {
  const enc = jpeg.encode({ data: Buffer.from(img.data), width: img.w, height: img.h }, quality);
  fs.writeFileSync(file, enc.data);
}

function writePNG(img, file) {
  const png = new PNG({ width: img.w, height: img.h });
  png.data = Buffer.from(img.data);
  fs.writeFileSync(file, PNG.sync.write(png));
}

// ---------------------------------------------------------------- glb export
function exportGLB(object) {
  return new Promise((resolve, reject) => {
    new GLTFExporter().parse(object, (r) => resolve(Buffer.from(r)), reject, { binary: true, onlyVisible: false });
  });
}

function cleanMesh(obj) {
  const remove = [];
  obj.traverse((c) => {
    if (c.isLight || c.isCamera) remove.push(c);
    if (c.isMesh) {
      const g = c.geometry;
      g.deleteAttribute('color');
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
      const merged = mergeVertices(g, 1e-4);
      merged.groups = g.groups;
      c.geometry = merged;
      const mats = [].concat(c.material).map((m) => {
        const s = new THREE.MeshStandardMaterial({ name: m.name, roughness: 0.8 });
        if (/opacity|hair/i.test(m.name)) { s.transparent = true; s.alphaTest = 0.4; s.side = THREE.DoubleSide; }
        return s;
      });
      c.material = Array.isArray(c.material) ? mats : mats[0];
    }
  });
  for (const r of remove) r.parent.remove(r);
}

// ---------------------------------------------------------------- avatars
const manifest = fs.existsSync(path.join(out, 'manifest.json'))
  ? JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'))
  : { avatars: {}, animals: {}, anims: {} };
manifest.license = cfg.license;

/** Materials whose texture is missing from the raw download: material name -> map path relative to the avatar's own folder. */
const FALLBACK_MAPS = {
  f110_A_head: '../f_nurse/f152_head.jpg', // Female chef: no head texture shipped; the nurse's head texture stands in
};

async function convertAvatar(id, a, kind) {
  const dir = path.join(raw, 'avatars', id);
  if (!fs.existsSync(dir)) { console.warn(`skip ${id}: not downloaded`); return; }
  const fbx = fs.readdirSync(dir).find((f) => f.endsWith('.fbx'));
  if (!fbx) { console.warn(`skip ${id}: no fbx`); return; }
  const files = fs.readdirSync(dir);
  const outDir = path.join(out, kind, id);
  fs.mkdirSync(outDir, { recursive: true });

  const obj = loadFBX(FBXLoader, path.join(dir, fbx), fs);
  cleanMesh(obj);
  const box = new THREE.Box3().setFromObject(obj);
  let verts = 0;
  const materials = {};
  obj.traverse((c) => {
    if (!c.isMesh) return;
    verts += c.geometry.attributes.position.count;
    for (const m of [].concat(c.material)) {
      const base = m.name.replace(/^.*?_/, (s) => s); // keep full name, e.g. f008_body
      const colorFile = files.find((f) => f.toLowerCase() === `${base}_color.tga`.toLowerCase());
      const entry = {};
      if (colorFile) {
        const isOpacity = /opacity/i.test(base);
        const player = a.role === 'player';
        const img = downsample(readTGA(path.join(dir, colorFile)), isOpacity && !player ? 512 : 1024);
        if (isOpacity) {
          darkenHair(img, a.hair ?? 0.8);
          writePNG(img, path.join(outDir, `${base}.png`));
          entry.map = `${base}.png`;
          entry.alpha = true;
        } else {
          if (/head|body/i.test(base)) tintSkin(img, a.skin ?? 0.7);
          if (a.khaki && /body/i.test(base)) khaki(img);
          writeJPG(img, path.join(outDir, `${base}.jpg`));
          entry.map = `${base}.jpg`;
        }
      }
      const normalFile = files.find((f) => f.toLowerCase() === `${base}_normal.tga`.toLowerCase());
      if (normalFile) {
        writeJPG(downsample(readTGA(path.join(dir, normalFile)), 1024), path.join(outDir, `${base}_n.jpg`), 90);
        entry.normalMap = `${base}_n.jpg`;
      }
      // Some downloads ship a material without its texture (the chef's head): use the named fallback and say so.
      if (!entry.map && FALLBACK_MAPS[m.name]) {
        entry.map = FALLBACK_MAPS[m.name];
        console.warn(`warning: ${id}: no texture for material ${m.name} in the raw download; using ${entry.map}`);
      }
      materials[m.name] = entry;
    }
  });
  obj.scale.setScalar(0.01);
  const glb = await exportGLB(obj);
  fs.writeFileSync(path.join(outDir, `${id}.glb`), glb);
  const entry = {
    file: `${kind}/${id}/${id}.glb`,
    dir: `${kind}/${id}/`,
    gender: a.gender,
    role: a.role,
    height: +(box.max.y / 100).toFixed(3),
    verts,
    materials,
  };
  (kind === 'avatars' ? manifest.avatars : manifest.animals)[id] = entry;
  const clips = obj.animations?.filter((c) => c.duration > 0.1).map((c) => c.name);
  if (kind === 'animals' && clips?.length) entry.clips = clips;
  console.log(`${id}: ${verts} verts, ${(glb.length / 1e6).toFixed(2)} MB glb, height ${entry.height} m, mats ${Object.keys(materials).join(',')}`);
}

// ---------------------------------------------------------------- animations

/** Bone names of the body skeleton (the animation files also carry facial bones we don't skin to). */
function bodyBones() {
  const names = new Set();
  for (const id of ['sarang', 'anna']) {
    const dir = path.join(raw, 'avatars', id);
    const fbx = fs.readdirSync(dir).find((f) => f.endsWith('.fbx'));
    loadFBX(FBXLoader, path.join(dir, fbx), fs).traverse((c) => c.isBone && names.add(c.name));
  }
  return names;
}

function convertClips(gender) {
  const clips = [];
  let restY = 0;
  const bones = bodyBones();
  for (const [name, v] of Object.entries(cfg.animations)) {
    const file = path.join(raw, 'anims', `${gender}_${name}.fbx`);
    if (!fs.existsSync(file)) { console.warn(`missing anim ${gender}_${name}`); continue; }
    const obj = loadFBX(FBXLoader, file, fs);
    const clip = obj.animations.reduce((a, b) => (b.duration > a.duration ? b : a));
    clip.name = name;
    const rootMotion = v[gender].startsWith('xy/') || v[gender].startsWith('xyz/');
    let speed = 0;
    // Keep only bone rotations plus the root position: per-bone position tracks would override each
    // avatar's own proportions, and facial bones aren't part of the body skeleton.
    clip.tracks = clip.tracks.filter((t) => {
      const [bone, prop] = t.name.split('.');
      if (!bones.has(bone)) return false;
      return prop === 'quaternion' || (prop === 'position' && bone === 'Bip01');
    });
    for (const t of clip.tracks) {
      if (t.name !== 'Bip01.position') continue;
      const vals = t.values, n = vals.length / 3;
      if (!restY) restY = vals[1];
      if (rootMotion && n > 1) {
        // Remove horizontal travel (x/z) so the clip plays in place; keep the vertical bob.
        const dx = vals[n * 3 - 3] - vals[0], dz = vals[n * 3 - 1] - vals[2];
        const T = t.times[n - 1] - t.times[0] || 1;
        speed = Math.hypot(dx, dz) / T / 100; // cm/s -> m/s
        for (let i = 0; i < n; i++) {
          const f = (t.times[i] - t.times[0]) / T;
          vals[i * 3] -= vals[0] + dx * f;
          vals[i * 3 + 2] -= vals[2] + dz * f;
        }
      }
    }
    // Resample to a fixed rate: locomotion keeps 30 fps, slower gestures 20 fps.
    const fps = rootMotion || clip.duration < 2 ? 30 : 20;
    const frames = Math.max(2, Math.round(clip.duration * fps) + 1);
    const tracks = [];
    for (const t of clip.tracks) {
      const [bone, prop] = t.name.split('.');
      const size = prop === 'position' ? 3 : 4;
      const interp = t.createInterpolant();
      const samples = new Float32Array(frames * size);
      for (let f = 0; f < frames; f++) samples.set(interp.evaluate(Math.min(clip.duration, f / fps)), f * size);
      // Constant tracks (most fingers) are stored as a single frame.
      let constant = true;
      for (let i = size; i < samples.length && constant; i++) if (Math.abs(samples[i] - samples[i % size]) > 2e-4) constant = false;
      tracks.push({ bone, prop, data: constant ? samples.slice(0, size) : samples });
    }
    clips.push({ name, duration: clip.duration, fps, frames, speed: +speed.toFixed(3), tracks });
  }
  // Binary layout: quaternions as Int16 (x32767), the root position as Float32 (cm).
  const header = { restPelvisY: restY, clips: [] };
  const chunks = [];
  let offset = 0;
  for (const c of clips) {
    const h = { name: c.name, duration: +c.duration.toFixed(4), fps: c.fps, frames: c.frames, speed: c.speed, tracks: [] };
    for (const t of c.tracks) {
      const n = t.data.length / (t.prop === 'position' ? 3 : 4);
      let buf;
      if (t.prop === 'position') buf = Buffer.from(new Float32Array(t.data).buffer);
      else buf = Buffer.from(Int16Array.from(t.data, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)).buffer);
      // Keep every block 4-byte aligned so Float32Array views work on the client.
      const pad = (4 - (buf.length % 4)) % 4;
      h.tracks.push({ bone: t.bone, prop: t.prop, n, offset });
      chunks.push(buf, Buffer.alloc(pad));
      offset += buf.length + pad;
    }
    header.clips.push(h);
  }
  const dir = path.join(out, 'anims');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${gender}.bin`), Buffer.concat(chunks));
  fs.writeFileSync(path.join(dir, `${gender}.json`), JSON.stringify(header));
  manifest.anims[gender] = {
    header: `anims/${gender}.json`,
    data: `anims/${gender}.bin`,
    clips: Object.fromEntries(header.clips.map((c) => [c.name, { duration: c.duration, speed: c.speed }])),
  };
  console.log(`anims ${gender}: ${clips.length} clips, ${(offset / 1e6).toFixed(2)} MB binary`);
}

for (const [id, a] of Object.entries(cfg.avatars)) if (!only || only === id) await convertAvatar(id, a, 'avatars');
for (const [id, a] of Object.entries(cfg.animals)) if (!only || only === id) await convertAvatar(id, { ...a, skin: 0, hair: 0 }, 'animals');
if (!only || only === 'anims') { convertClips('m'); convertClips('f'); }
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log('wrote manifest');
