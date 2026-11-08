import * as THREE from 'three';
import type { AvatarLibrary } from './AvatarLibrary.ts';

/**
 * Vertex Animation Textures: bake a skinned avatar's clips into float textures (one texel per vertex per
 * frame) so hundreds of animated people can be drawn with a single instanced draw call per avatar.
 * Each instance picks a clip and phase through per-instance attributes; the vertex shader fetches and
 * blends the two nearest baked frames.
 */

export interface BakedClip {
  name: string;
  /** First frame row (in frames) inside the texture. */
  offset: number;
  frames: number;
  fps: number;
}

export interface BakedAvatar {
  id: string;
  geometry: THREE.BufferGeometry;
  /** Decimated version for people far away: same vertices (so the same VAT texels), fewer triangles. */
  lod: THREE.BufferGeometry;
  materials: THREE.Material[];
  clips: BakedClip[];
  height: number;
  /** Shared uniforms; update `uTime` once per frame. */
  uniforms: { uTime: { value: number } };
}

const CLIPS: { name: string; seconds: number; fps: number }[] = [
  // Few frames per clip; the shader blends neighbouring frames so motion stays smooth.
  { name: 'walk', seconds: 0, fps: 13 },   // 0 seconds = whole clip (one stride cycle)
  { name: 'idle', seconds: 4, fps: 3 },
  { name: 'phone_text', seconds: 4, fps: 3 },
  { name: 'talk', seconds: 3, fps: 4 },
];

export const VAT_CLIP = { walk: 0, idle: 1, phone: 2, talk: 3 } as const;

export async function bakeAvatar(lib: AvatarLibrary, id: string): Promise<BakedAvatar | null> {
  const root = await lib.instance(id);
  root.updateMatrixWorld(true);
  // glTF splits a multi-material avatar into one skinned mesh per material (body, head, hair...)
  const parts: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) parts.push(o as THREE.SkinnedMesh);
  });
  if (!parts.length) return null;
  const entry = lib.entry(id);
  const gender = entry.gender;
  const mixer = new THREE.AnimationMixer(root);
  const bip = root.getObjectByName('Bip01');
  const pelvisY = bip?.position.y ?? 90;

  const starts: number[] = [];
  let vcount = 0;
  for (const m of parts) {
    starts.push(vcount);
    vcount += m.geometry.attributes.position.count;
  }
  const plan: { name: string; frames: number; fps: number; clip: THREE.AnimationClip; duration: number }[] = [];
  for (const c of CLIPS) {
    const info = lib.clipFor(gender, c.name, pelvisY) ?? lib.clipFor(gender, 'idle', pelvisY);
    if (!info) continue;
    const duration = c.seconds > 0 ? Math.min(c.seconds, info.clip.duration) : info.clip.duration;
    plan.push({ name: c.name, frames: Math.max(2, Math.round(duration * c.fps)), fps: c.fps, clip: info.clip, duration });
  }
  const totalFrames = plan.reduce((s, p) => s + p.frames, 0);
  const W = 2048;
  const rowsPerFrame = Math.ceil(vcount / W);
  const H = rowsPerFrame * totalFrames;
  // Half floats halve GPU memory (~4 MB per avatar)
  const pos = new Uint16Array(new ArrayBuffer(W * H * 8));
  const nrm = new Uint16Array(new ArrayBuffer(W * H * 8));
  const half = THREE.DataUtils.toHalfFloat;

  // Per-part temporary geometry for recomputing normals from skinned positions
  const tmps = parts.map((m) => {
    const g = new THREE.BufferGeometry();
    const a = new THREE.Float32BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3), 3);
    g.setAttribute('position', a);
    if (m.geometry.index) g.setIndex(m.geometry.index);
    return { g, a };
  });

  const v = new THREE.Vector3();
  const clips: BakedClip[] = [];
  let frameRow = 0;
  for (const p of plan) {
    const action = mixer.clipAction(p.clip);
    mixer.stopAllAction();
    action.reset().play();
    clips.push({ name: p.name, offset: frameRow, frames: p.frames, fps: p.fps });
    for (let f = 0; f < p.frames; f++) {
      mixer.setTime((f / p.frames) * p.duration);
      root.updateMatrixWorld(true);
      const base = frameRow * rowsPerFrame * W;
      parts.forEach((m, k) => {
        m.skeleton.update();
        const { g, a } = tmps[k];
        const n = a.count;
        for (let i = 0; i < n; i++) {
          m.getVertexPosition(i, v);
          v.applyMatrix4(m.matrixWorld);
          a.setXYZ(i, v.x, v.y, v.z);
        }
        g.computeVertexNormals();
        const nAttr = g.attributes.normal;
        for (let i = 0; i < n; i++) {
          const o = (base + starts[k] + i) * 4;
          pos[o] = half(a.getX(i)); pos[o + 1] = half(a.getY(i)); pos[o + 2] = half(a.getZ(i)); pos[o + 3] = half(1);
          nrm[o] = half(nAttr.getX(i)); nrm[o + 1] = half(nAttr.getY(i)); nrm[o + 2] = half(nAttr.getZ(i)); nrm[o + 3] = 0;
        }
      });
      frameRow++;
      if (f % 6 === 5) await new Promise((r) => setTimeout(r, 0)); // stay responsive while baking
    }
    action.stop();
  }
  mixer.uncacheRoot(root);

  const mk = (data: Uint16Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    return t;
  };
  const posTex = mk(pos), nrmTex = mk(nrm);

  // Static merged geometry (all parts) + a vertex id attribute, no skinning; one group per part
  const position = new Float32Array(vcount * 3), normal = new Float32Array(vcount * 3), uv = new Float32Array(vcount * 2);
  const index: number[] = [];
  const geo = new THREE.BufferGeometry();
  const srcMats: THREE.MeshStandardMaterial[] = [];
  parts.forEach((m, k) => {
    const g = m.geometry;
    position.set(g.attributes.position.array as Float32Array, starts[k] * 3);
    normal.set(g.attributes.normal.array as Float32Array, starts[k] * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, starts[k] * 2);
    const first = index.length;
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(g.index.getX(i) + starts[k]);
    else for (let i = 0; i < g.attributes.position.count; i++) index.push(i + starts[k]);
    // Keep each part's material groups (merged avatars have one group per material)
    const partMats = Array.isArray(m.material) ? m.material : [m.material];
    if (g.groups.length) for (const gr of g.groups) geo.addGroup(first + gr.start, gr.count, srcMats.length + (gr.materialIndex ?? 0));
    else geo.addGroup(first, index.length - first, srcMats.length);
    srcMats.push(...(partMats as THREE.MeshStandardMaterial[]));
  });
  geo.setIndex(index);
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const vid = new Float32Array(vcount);
  for (let i = 0; i < vcount; i++) vid[i] = i;
  geo.setAttribute('vid', new THREE.BufferAttribute(vid, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.2);
  // Dominant bone per vertex (part index keeps different skeletons apart) for the LOD clustering.
  const dom = new Int32Array(vcount);
  parts.forEach((m, k) => {
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    for (let i = 0; i < m.geometry.attributes.position.count; i++) {
      let best = 0, bw = -1;
      if (si && sw) for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; best = si.getComponent(i, c); } }
      dom[starts[k] + i] = k * 1000 + best;
    }
  });
  const lod = buildLod(geo, dom, LOD_TRIANGLES);

  const uniforms = { uTime: { value: 0 } };
  const clipData = new Float32Array(16);
  clips.forEach((c, i) => clipData.set([c.offset, c.frames, c.fps, 0], i * 4));
  const materials = srcMats.map((m) => {
    const mat = m.clone();
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPos = { value: posTex };
      shader.uniforms.uNrm = { value: nrmTex };
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uClips = { value: clipData };
      shader.uniforms.uRows = { value: rowsPerFrame };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float vid;
          attribute vec4 aAnim; // x: clip index, y: phase (s), z: playback speed
          uniform sampler2D uPos;
          uniform sampler2D uNrm;
          uniform float uTime;
          uniform vec4 uClips[4];
          uniform float uRows;
          ivec2 vatTexel(float frame) {
            float idx = frame * uRows * 2048.0 + vid;
            return ivec2(int(mod(idx, 2048.0)), int(floor(idx / 2048.0)));
          }`)
        .replace('#include <beginnormal_vertex>', `
          vec4 clipInfo = uClips[int(aAnim.x)];
          float ft = (uTime * aAnim.z + aAnim.y) * clipInfo.z;
          float f0 = mod(floor(ft), clipInfo.y);
          float f1 = mod(f0 + 1.0, clipInfo.y);
          float fb = fract(ft);
          vec3 vatP = mix(texelFetch(uPos, vatTexel(clipInfo.x + f0), 0).xyz, texelFetch(uPos, vatTexel(clipInfo.x + f1), 0).xyz, fb);
          vec3 objectNormal = normalize(mix(texelFetch(uNrm, vatTexel(clipInfo.x + f0), 0).xyz, texelFetch(uNrm, vatTexel(clipInfo.x + f1), 0).xyz, fb));
          #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
          #endif`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vatP;');
    };
    mat.customProgramCacheKey = () => `vat-${id}-${m.name}`;
    return mat;
  });

  return { id, geometry: geo, lod, materials, clips, height: entry.height, uniforms };
}

/** Target triangle count for far crowd people. */
const LOD_TRIANGLES = 1500;

/**
 * Vertex-clustering decimation on the rest pose. Vertices that share a grid cell, a material group,
 * a dominant bone and a rough normal direction collapse onto one representative *existing* vertex,
 * so the result indexes the same vertex buffer (and the same VAT texels via `vid`): no remap, no
 * new vertices. Bone and normal keys stop arms welding to the torso and front/back surfaces merging.
 * The cell size is searched so the result lands just under `target` triangles.
 */
function buildLod(geo: THREE.BufferGeometry, dom: Int32Array, target: number): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const index = geo.index!.array as ArrayLike<number>;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
  const octant = (i: number) => {
    const x = nrm.getX(i), y = nrm.getY(i), z = nrm.getZ(i);
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    return ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5);
  };
  const decimate = (cell: number) => {
    const out: number[] = [];
    const groups: { start: number; count: number; materialIndex: number }[] = [];
    for (const g of geo.groups) {
      const rep = new Map<string, number>();
      const map = (v: number) => {
        const key = `${dom[v]}|${octant(v)}|${Math.floor((pos.getX(v) - bb.min.x) / cell)}|${Math.floor((pos.getY(v) - bb.min.y) / cell)}|${Math.floor((pos.getZ(v) - bb.min.z) / cell)}`;
        let r = rep.get(key);
        if (r === undefined) rep.set(key, (r = v));
        return r;
      };
      const start = out.length;
      for (let i = g.start; i < g.start + g.count; i += 3) {
        const a = map(index[i]), b = map(index[i + 1]), c = map(index[i + 2]);
        if (a !== b && b !== c && a !== c) out.push(a, b, c);
      }
      groups.push({ start, count: out.length - start, materialIndex: g.materialIndex ?? 0 });
    }
    return { out, groups };
  };
  let lo = size / 600, hi = size / 8;
  let best = decimate(hi);
  for (let it = 0; it < 12; it++) {
    const mid = (lo + hi) / 2;
    const r = decimate(mid);
    if (r.out.length / 3 > target) lo = mid;
    else { hi = mid; best = r; }
  }
  const lod = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'vid']) lod.setAttribute(name, geo.attributes[name]);
  lod.setIndex(best.out);
  for (const g of best.groups) if (g.count) lod.addGroup(g.start, g.count, g.materialIndex);
  lod.boundingSphere = geo.boundingSphere!.clone();
  return lod;
}
