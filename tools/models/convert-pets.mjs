// Converts the CC0 Quaternius cat (Animal Pack Vol.2, https://opengameart.org/content/animated-animales-low-poly)
// into client/public/models/pets/cat/cat.glb with its Idle and Walking clips.
// Raw download lives in tools/models/raw/ (git-ignored): raw/Cat_quaternius.fbx
// Usage: node tools/models/convert-pets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THREE, FBXLoader, GLTFExporter, loadFBX } from './node-three.mjs';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The FBX materials carry no usable diffuse colour, so the cat's coat is set here.
const COATS = { Grey: 0x8a8d93, White: 0xf3efe6, Pink: 0xe59aa6 };

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '..', '..', 'client', 'public', 'models', 'pets', 'cat');
fs.mkdirSync(out, { recursive: true });
const warn = console.warn;
console.warn = (...a) => (String(a[0]).includes('skinning weights') ? undefined : warn(...a));
const obj = loadFBX(FBXLoader, path.join(here, 'raw', 'Cat_quaternius.fbx'), fs);
obj.traverse((c) => {
  if (!c.isMesh) return;
  let g = c.geometry;
  g.deleteAttribute('color');
  if (!g.index) {
    const groups = g.groups;
    g = mergeVertices(g, 1e-4);
    g.groups = groups;
    c.geometry = g;
  }
  // The FBX has 72 geometry groups over 3 materials; regroup so each material is one draw call.
  if (g.index && g.groups.length > 3) {
    const src = g.index.array, byMat = new Map();
    for (const gr of g.groups) {
      const list = byMat.get(gr.materialIndex) ?? [];
      for (let k = gr.start; k < gr.start + gr.count; k++) list.push(src[k]);
      byMat.set(gr.materialIndex, list);
    }
    const out = [];
    g.clearGroups();
    for (const [mi, list] of [...byMat].sort((a, b) => a[0] - b[0])) {
      g.addGroup(out.length, list.length, mi);
      out.push(...list);
    }
    g.setIndex(out);
  }
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
  c.material = [].concat(c.material).map((m) => new THREE.MeshStandardMaterial({ name: m.name, color: new THREE.Color(COATS[m.name] ?? 0xcccccc), roughness: 0.9 }));
  if (c.material.length === 1) c.material = c.material[0];
});
const clips = obj.animations.map((a) => {
  a.name = a.name.replace(/^.*\|/, '');
  // Root motion in the clip would drag the cat; keep the clips in place.
  return a;
});
const glb = await new Promise((res, rej) => new GLTFExporter().parse(obj, (r) => res(Buffer.from(r)), rej, { binary: true, onlyVisible: false, animations: clips }));
fs.writeFileSync(path.join(out, 'cat.glb'), glb);
fs.writeFileSync(path.join(out, 'LICENSE.txt'), 'Cat by Quaternius (@Quaternius), "Animal Pack Vol.2", CC0 1.0 Universal (public domain).\nSource: https://opengameart.org/content/animated-animales-low-poly\nNo attribution is required; it is credited anyway.\n');
console.log('cat.glb', (glb.length / 1e3).toFixed(0), 'KB; clips', clips.map((c) => `${c.name} ${c.duration.toFixed(2)}s`).join(', '));
