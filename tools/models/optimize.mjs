// Compresses the game's models for the GPU and the download (docs/design/ART-PIPELINE.md, step 3).
// Usage: node tools/models/optimize.mjs [--dry]
//
// Run it after convert.mjs / convert-pets.mjs (which write plain .glb + JPG/PNG), or after dropping a new
// Blender export into client/public/models/. It works in place and skips what is already done.
//
// - Loose textures listed in manifest.json -> .ktx2 (Basis Universal): colour maps ETC1S (sRGB),
//   normal maps UASTC (linear, zstd). Pixels are flipped vertically first, because these avatars' UVs
//   expect three's flipY, which a compressed texture cannot do at upload. Sizes are capped to the budget
//   table (players 2048, everything else 1024). The JPG/PNG is deleted; convert.mjs can make it again.
// - Body colour maps also get a 256 px `<name>.s.jpg`: the game reads skin and clothing colours from
//   pixels on the CPU (measureCloth, VAT torsoHue), and a GPU-compressed texture cannot be read back.
// - Every .glb: dedupe + prune, embedded textures to KTX2 (ETC1S; UASTC for normal maps), and Meshopt
//   compression in lossless mode. No quantization: VAT.ts copies position/normal/uv arrays as Float32.
//
// Decoding needs the shared loader (client/src/engine/loaders.ts) and the Basis transcoder in
// client/public/basis/ (copied from three/examples/jsm/libs/basis by this script).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { encodeToKTX2 } from 'ktx2-encoder';
import { ktx2 } from 'ktx2-encoder/gltf-transform';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const out = path.join(root, 'client', 'public', 'models');
const dry = process.argv.includes('--dry');
const BUDGET = { player: 2048, other: 1024 };
const SAMPLE = 256;

/** Decodes a JPG or PNG to RGBA. */
function decode(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) {
    const p = PNG.sync.read(Buffer.from(buf));
    return { width: p.width, height: p.height, data: new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.length) };
  }
  const j = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  return { width: j.width, height: j.height, data: j.data };
}

/** Box-filters an RGBA image down by whole factors of 2 until both sides fit `max`. */
function shrink(img, max) {
  while (img.width > max || img.height > max) {
    const w = img.width >> 1, h = img.height >> 1, s = img.data, d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
      const i = ((2 * y) * img.width + 2 * x) * 4 + c, r = img.width * 4;
      d[(y * w + x) * 4 + c] = (s[i] + s[i + 4] + s[i + r] + s[i + r + 4] + 2) >> 2;
    }
    img = { width: w, height: h, data: d };
  }
  return img;
}

const encodeOpts = (normal) =>
  normal
    ? { isUASTC: true, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: 1 }
    : { isUASTC: false, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 192, compressionLevel: 2 };

/** One loose texture -> .ktx2 next to it. Returns the new file name (relative like `file`). Avatars share
 * some files across folders (f_chef uses ../f_nurse/f152_head.jpg), so each file is converted once. */
const done = new Map();
async function texture(dir, file, opts) {
  const src = path.join(dir, file);
  if (!done.has(src)) done.set(src, convert(src, file, opts));
  return done.get(src);
}
async function convert(src, file, { normal, max, sample }) {
  const dir = path.dirname(src);
  file = path.basename(file);
  const name = file.replace(/\.(jpe?g|png)$/i, '.ktx2');
  const kb = (fs.statSync(src).size / 1024) | 0;
  let img = shrink(decode(fs.readFileSync(src)), max);
  if (sample) {
    const s = shrink(img, SAMPLE);
    if (!dry) fs.writeFileSync(path.join(dir, file.replace(/\.(jpe?g|png)$/i, '.s.jpg')), jpeg.encode({ ...s, data: Buffer.from(s.data) }, 85).data);
  }
  const ktx = await encodeToKTX2(new Uint8Array(0), {
    ...encodeOpts(normal),
    generateMipmap: true,
    isYFlip: true,
    isKTX2File: true,
    imageDecoder: async () => img,
  });
  if (!dry) {
    fs.writeFileSync(path.join(dir, name), ktx);
    fs.rmSync(src);
  }
  console.log(`  ${file} ${img.width}x${img.height} ${kb}KB -> ${name} ${(ktx.length / 1024) | 0}KB${normal ? ' (UASTC)' : ''}`);
  return name;
}
const rename = async (dir, file, opts) => file.replace(/[^/]+$/, await texture(dir, file, opts));

// ---------------------------------------------------------------- loose textures (manifest)
const manifestFile = path.join(out, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
for (const group of ['avatars', 'animals']) {
  for (const [id, e] of Object.entries(manifest[group] ?? {})) {
    const dir = path.join(out, e.dir);
    const max = e.role === 'player' ? BUDGET.player : BUDGET.other;
    for (const [mat, spec] of Object.entries(e.materials ?? {})) {
      if (spec.map && !spec.map.endsWith('.ktx2')) {
        const sample = /body/i.test(mat) && !spec.alpha;
        const old = spec.map;
        spec.map = await rename(dir, old, { normal: false, max, sample });
        if (sample) spec.sample = old.replace(/\.(jpe?g|png)$/i, '.s.jpg');
      }
      if (spec.normalMap && !spec.normalMap.endsWith('.ktx2')) spec.normalMap = await rename(dir, spec.normalMap, { normal: true, max });
    }
    // Saved after every avatar, so a run that stops halfway leaves the manifest matching the files.
    if (!dry) fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
    console.log(`${group}/${id}`);
  }
}

// ---------------------------------------------------------------- glTF files
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const glbs = [];
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? walk(path.join(d, f.name)) : f.name.endsWith('.glb') && glbs.push(path.join(d, f.name)); };
walk(out);
for (const file of glbs) {
  const doc = await io.read(file);
  if (doc.getRoot().listExtensionsUsed().some((x) => x.extensionName === 'EXT_meshopt_compression')) continue;
  const before = fs.statSync(file).size;
  await doc.transform(
    // Materials stay apart even when identical: the game looks them up by name (manifest.json) to attach textures.
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }),
    // Keep UVs (textures are attached at runtime from manifest.json, so the glb's materials look untextured)
    // and leaf bones (clips animate helper bones that no skin uses).
    prune({ keepAttributes: true, keepLeaves: true }),
    ktx2({ ...encodeOpts(true), slots: /^normalTexture$/, imageDecoder: async (b) => decode(b), generateMipmap: true }),
    ktx2({ ...encodeOpts(false), slots: /^(?!normalTexture$)/, imageDecoder: async (b) => decode(b), generateMipmap: true }),
  );
  // Lossless: meshopt's attribute codec on the existing float data (no quantize step).
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const glb = await io.writeBinary(doc);
  if (!dry) fs.writeFileSync(file, glb);
  console.log(`${path.relative(out, file)} ${(before / 1024) | 0}KB -> ${(glb.length / 1024) | 0}KB`);
}

// ---------------------------------------------------------------- Basis transcoder for KTX2Loader
const basisSrc = path.join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'basis');
const basisOut = path.join(root, 'client', 'public', 'basis');
if (!dry) {
  fs.mkdirSync(basisOut, { recursive: true });
  for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) fs.copyFileSync(path.join(basisSrc, f), path.join(basisOut, f));
}
console.log('done');
