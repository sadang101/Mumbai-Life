import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Shapes of client/public/models/manifest.json (written by tools/models/convert.mjs). */
export interface AvatarEntry {
  file: string;
  dir: string;
  gender: 'male' | 'female';
  role: 'player' | 'crowd' | 'police';
  height: number;
  verts: number;
  materials: Record<string, { map?: string; normalMap?: string; alpha?: boolean }>;
}

interface AnimHeader {
  restPelvisY: number;
  clips: {
    name: string;
    duration: number;
    fps: number;
    frames: number;
    speed: number;
    tracks: { bone: string; prop: 'quaternion' | 'position'; n: number; offset: number }[];
  }[];
}

export interface ModelManifest {
  avatars: Record<string, AvatarEntry>;
  animals: Record<string, AvatarEntry>;
  anims: Record<'m' | 'f', { header: string; data: string; clips: Record<string, { duration: number; speed: number }> }>;
}

export interface ClipInfo {
  clip: THREE.AnimationClip;
  /** Root travel speed of the original motion in m/s (0 for in-place clips). */
  speed: number;
}

const BASE = '/models/';

/**
 * glTF splits a multi-material skinned mesh into one mesh per primitive (7-11 for Rocketbox avatars),
 * all sharing one vertex buffer. Recombine them into a single SkinnedMesh with one geometry group per
 * material: 3 draw calls per character instead of ~10, and one vertex set for VAT baking.
 */
function mergeSkinnedParts(root: THREE.Object3D) {
  const parts: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) parts.push(o as THREE.SkinnedMesh);
  });
  if (parts.length < 2) return;
  const shared = parts[0].geometry.attributes.position;
  if (!parts.every((p) => p.geometry.attributes.position === shared && p.skeleton === parts[0].skeleton)) return;
  const byMat = new Map<string, { mat: THREE.Material; idx: number[] }>();
  for (const p of parts) {
    const mat = p.material as THREE.Material;
    let e = byMat.get(mat.name);
    if (!e) byMat.set(mat.name, (e = { mat, idx: [] }));
    const index = p.geometry.index;
    if (index) for (let i = 0; i < index.count; i++) e.idx.push(index.getX(i));
  }
  const src = parts[0].geometry;
  const geo = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) geo.setAttribute(name, src.attributes[name]);
  const index: number[] = [];
  const mats: THREE.Material[] = [];
  for (const { mat, idx } of byMat.values()) {
    geo.addGroup(index.length, idx.length, mats.length);
    for (const i of idx) index.push(i);
    mats.push(mat);
  }
  geo.setIndex(index);
  geo.computeBoundingSphere();
  const first = parts[0];
  const merged = new THREE.SkinnedMesh(geo, mats);
  merged.name = 'body';
  merged.position.copy(first.position);
  merged.quaternion.copy(first.quaternion);
  merged.scale.copy(first.scale);
  first.parent!.add(merged);
  merged.bind(first.skeleton, first.bindMatrix);
  for (const p of parts) p.removeFromParent();
}

/**
 * Loads avatars and animation clips once and hands out independent, animatable clones.
 * Textures and geometry are shared between clones; materials are shared unless a clone asks for its own.
 */
export class AvatarLibrary {
  manifest!: ModelManifest;
  private gltf = new GLTFLoader();
  private tex = new THREE.TextureLoader();
  private templates = new Map<string, Promise<THREE.Object3D>>();
  private clips: Record<'m' | 'f', Map<string, ClipInfo>> = { m: new Map(), f: new Map() };
  private restPelvis: Record<'m' | 'f', number> = { m: 90, f: 90 };
  private anisotropy = 4;

  async init(anisotropy = 4) {
    this.anisotropy = anisotropy;
    this.manifest = await (await fetch(BASE + 'manifest.json')).json();
    await Promise.all((['m', 'f'] as const).map((g) => this.loadClips(g)));
  }

  private async loadClips(g: 'm' | 'f') {
    const info = this.manifest.anims[g];
    const [header, data] = await Promise.all([
      fetch(BASE + info.header).then((r) => r.json() as Promise<AnimHeader>),
      fetch(BASE + info.data).then((r) => r.arrayBuffer()),
    ]);
    this.restPelvis[g] = header.restPelvisY;
    for (const c of header.clips) {
      const times = new Float32Array(c.frames);
      for (let i = 0; i < c.frames; i++) times[i] = Math.min(c.duration, i / c.fps);
      const tracks: THREE.KeyframeTrack[] = [];
      for (const t of c.tracks) {
        if (t.prop === 'position') {
          const v = new Float32Array(data, t.offset, t.n * 3);
          tracks.push(new THREE.VectorKeyframeTrack(`${t.bone}.position`, t.n === 1 ? [0] : times, v));
        } else {
          const q = new Int16Array(data, t.offset, t.n * 4);
          const v = new Float32Array(q.length);
          for (let i = 0; i < q.length; i++) v[i] = q[i] / 32767;
          // Re-normalise after quantisation
          for (let i = 0; i < v.length; i += 4) {
            const l = Math.hypot(v[i], v[i + 1], v[i + 2], v[i + 3]) || 1;
            v[i] /= l; v[i + 1] /= l; v[i + 2] /= l; v[i + 3] /= l;
          }
          tracks.push(new THREE.QuaternionKeyframeTrack(`${t.bone}.quaternion`, t.n === 1 ? [0] : times, v));
        }
      }
      this.clips[g].set(c.name, { clip: new THREE.AnimationClip(c.name, c.duration, tracks), speed: c.speed });
    }
  }

  clip(gender: 'male' | 'female', name: string): ClipInfo | undefined {
    return this.clips[gender === 'male' ? 'm' : 'f'].get(name);
  }

  /** Clip with the root bob rescaled for an avatar whose pelvis rests at a different height. */
  clipFor(gender: 'male' | 'female', name: string, pelvisY: number): ClipInfo | undefined {
    const base = this.clip(gender, name);
    if (!base) return undefined;
    const ratio = pelvisY / this.restPelvis[gender === 'male' ? 'm' : 'f'];
    if (Math.abs(ratio - 1) < 0.01) return base;
    const clip = base.clip.clone();
    for (const t of clip.tracks) {
      if (t.name !== 'Bip01.position') continue;
      const v = (t.values = Float32Array.from(t.values));
      for (let i = 1; i < v.length; i += 3) v[i] *= ratio;
    }
    return { clip, speed: base.speed * ratio };
  }

  ids(filter: (e: AvatarEntry) => boolean) {
    return Object.entries(this.manifest.avatars).filter(([, e]) => filter(e)).map(([id]) => id);
  }

  entry(id: string) {
    return this.manifest.avatars[id] ?? this.manifest.animals[id];
  }

  private loadTexture(url: string, srgb: boolean) {
    const t = this.tex.load(url);
    // UVs come from the original FBX (via GLTFExporter, unchanged), which expect flipped textures.
    t.flipY = true;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = this.anisotropy;
    return t;
  }

  /** Loads (once) the avatar template with its textured materials. */
  template(id: string): Promise<THREE.Object3D> {
    let p = this.templates.get(id);
    if (!p) {
      const e = this.entry(id);
      if (!e) return Promise.reject(new Error(`Unknown avatar ${id}`));
      p = this.gltf.loadAsync(BASE + e.file).then((g) => {
        const root = g.scene;
        // Child avatars name their biped "Bip02"; the shared clips target "Bip01". Skeletons bind by
        // reference, so renaming is safe and lets every clip drive every avatar.
        root.traverse((o) => {
          if (o.name.startsWith('Bip02')) o.name = 'Bip01' + o.name.slice(5);
        });
        mergeSkinnedParts(root);
        root.traverse((o) => {
          const m = o as THREE.SkinnedMesh;
          if (!m.isMesh) return;
          m.castShadow = true;
          m.receiveShadow = true;
          m.frustumCulled = false; // skinned bounds are unreliable; characters are culled by distance instead
          const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
          const fixed = mats.map((mat) => {
            const spec = e.materials[mat.name] ?? {};
            const s = new THREE.MeshStandardMaterial({ name: mat.name, roughness: 0.75, metalness: 0 });
            if (spec.map) s.map = this.loadTexture(BASE + e.dir + spec.map, true);
            if (spec.normalMap) s.normalMap = this.loadTexture(BASE + e.dir + spec.normalMap, false);
            if (spec.alpha) {
              s.alphaTest = 0.45;
              s.side = THREE.DoubleSide;
              s.roughness = 0.6;
            }
            if (/head/i.test(mat.name)) s.roughness = 0.62;
            return s;
          });
          m.material = Array.isArray(m.material) ? fixed : fixed[0];
        });
        return root;
      });
      this.templates.set(id, p);
    }
    return p;
  }

  async instance(id: string, ownMaterials = false) {
    const tpl = await this.template(id);
    const obj = SkeletonUtils.clone(tpl);
    if (ownMaterials) {
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
      });
    }
    return obj;
  }
}
