import fs from 'node:fs';
import { THREE, FBXLoader, loadFBX } from './node-three.mjs';
const file = process.argv[2];
const o = loadFBX(FBXLoader, file, fs);
const box = new THREE.Box3().setFromObject(o);
console.log('bbox', box.min.toArray().map((v) => v.toFixed(1)), box.max.toArray().map((v) => v.toFixed(1)));
console.log('root scale', o.scale.toArray(), 'children', o.children.map((c) => `${c.type}:${c.name}`).join(', '));
o.traverse((c) => {
  if (c.isSkinnedMesh || c.isMesh) {
    const mats = [].concat(c.material).map((m) => `${m.type}:${m.name}`);
    console.log('mesh', c.name, c.isSkinnedMesh ? 'skinned' : '', 'verts', c.geometry.attributes.position.count, 'groups', c.geometry.groups.length, 'attrs', Object.keys(c.geometry.attributes).join(','), 'mats', mats.join(' | '), 'bones', c.skeleton?.bones.length);
  }
});
const bones = [];
o.traverse((c) => c.isBone && bones.push(c.name));
console.log('bones', bones.length, bones.slice(0, 12).join(' '), '...');
for (const a of o.animations) {
  console.log('clip', a.name, a.duration.toFixed(2), 'tracks', a.tracks.length, a.tracks.slice(0, 4).map((t) => t.name).join(' '));
  for (const t of a.tracks) if (t.name.endsWith('.position')) {
    const v = t.values, n = v.length / 3;
    console.log('  pos', t.name, 'first', [v[0], v[1], v[2]].map((x) => x.toFixed(1)), 'last', [v[n * 3 - 3], v[n * 3 - 2], v[n * 3 - 1]].map((x) => x.toFixed(1)));
  }
}
