import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { COLORWAYS, HAIR_COLORS, SKIN_TONES, type Look } from '@ml/shared';
import { gltfLoader, ktx2Loader } from '../engine/loaders.ts';

/** Shapes of client/public/models/manifest.json (written by tools/models/convert.mjs, textures made .ktx2 by optimize.mjs). */
export interface AvatarEntry {
  file: string;
  dir: string;
  gender: 'male' | 'female';
  role: 'player' | 'crowd' | 'police';
  height: number;
  verts: number;
  /** `sample`: a small JPG of the colour map, for reading colours on the CPU (a compressed texture cannot be read back). */
  materials: Record<string, { map?: string; normalMap?: string; alpha?: boolean; sample?: string }>;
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

const isHeadMat = (name: string) => /head|opacity|hair/i.test(name);

/** Index buffer holding only the geometry groups whose material passes `keep`. */
function subsetGeometry(src: THREE.BufferGeometry, mats: THREE.Material[], keep: (m: THREE.Material) => boolean) {
  const geo = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) geo.setAttribute(name, src.attributes[name]);
  const index: number[] = [];
  const kept: THREE.Material[] = [];
  const srcIndex = src.index!;
  for (const g of src.groups) {
    const m = mats[g.materialIndex ?? 0];
    if (!keep(m)) continue;
    geo.addGroup(index.length, g.count, kept.length);
    for (let i = g.start; i < g.start + g.count; i++) index.push(srcIndex.getX(i));
    kept.push(m);
  }
  geo.setIndex(index);
  geo.computeBoundingSphere();
  return { geo, mats: kept };
}

/** Body regions for recolouring: clothes only, could be bare skin (arms, legs, neck), always skin (hands). */
export const ZONE_CLOTH = 0, ZONE_MAYBE = 1, ZONE_SKIN = 2;
const zoneOfBone = (name: string) =>
  /Hand|Finger/i.test(name) ? ZONE_SKIN : /Forearm|UpperArm|Calf|Foot|Toe|Neck|Clavicle|Head/i.test(name) ? ZONE_MAYBE : ZONE_CLOTH;

/** Per-vertex zone from the bone each vertex follows most. */
export function addSkinZones(geo: THREE.BufferGeometry, skeleton: THREE.Skeleton) {
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  if (!si || !sw || geo.attributes.aZone) return;
  const zones = new Float32Array(si.count);
  for (let v = 0; v < si.count; v++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(v, k);
      if (w > bw) { bw = w; best = si.getComponent(v, k); }
    }
    zones[v] = zoneOfBone(skeleton.bones[best]?.name ?? '');
  }
  geo.setAttribute('aZone', new THREE.BufferAttribute(zones, 1));
}

export interface ClothInfo {
  /** Skin colour of this body texture (HSV), measured on the hands. */
  skin: THREE.Vector3;
  /** Main garment hue (0..1), for aiming colourways at real colours. */
  clothHue: number;
}

const rgbToHsv = (r: number, g: number, b: number) => {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, max > 0 ? d / max : 0, max] as const;
};

/** Samples the body texture at hand vertices (skin) and clothing vertices (dominant hue). */
const clothCache = new Map<string, Promise<ClothInfo>>();
export function measureCloth(key: string, tex: THREE.Texture | null | undefined, geo: THREE.BufferGeometry): Promise<ClothInfo> {
  const fallback: ClothInfo = { skin: new THREE.Vector3(0.06, 0.4, 0.7), clothHue: 0.6 };
  if (!tex) return Promise.resolve(fallback);
  let p = clothCache.get(key);
  if (p) return p;
  p = new Promise<ClothInfo>((resolve) => {
    const run = () => {
      try {
        const img = (tex.userData.sample ?? tex.image) as HTMLImageElement;
        const S = 256;
        const c = document.createElement('canvas');
        c.width = c.height = S;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, S, S);
        const px = ctx.getImageData(0, 0, S, S).data;
        const uv = geo.attributes.uv, zone = geo.attributes.aZone;
        const skin: number[][] = [];
        const hueBins = new Float32Array(36);
        const index = geo.index!;
        const seen = new Set<number>();
        for (let i = 0; i < index.count; i++) {
          const v = index.getX(i);
          if (seen.has(v)) continue;
          seen.add(v);
          const u = uv.getX(v) - Math.floor(uv.getX(v)), w = uv.getY(v) - Math.floor(uv.getY(v));
          const x = Math.min(S - 1, Math.floor(u * S)), y = Math.min(S - 1, Math.floor((1 - w) * S));
          const o = (y * S + x) * 4;
          const [h, s, val] = rgbToHsv(px[o] / 255, px[o + 1] / 255, px[o + 2] / 255);
          const z = zone.getX(v);
          if (z === ZONE_SKIN) skin.push([h > 0.5 ? h - 1 : h, s, val]);
          else if (z === ZONE_CLOTH && s > 0.18 && val > 0.12) hueBins[Math.floor(h * 36) % 36] += s * val;
        }
        const med = (k: number) => skin.map((a) => a[k]).sort((a, b) => a - b)[Math.floor(skin.length / 2)];
        let bestBin = 0;
        for (let i = 1; i < 36; i++) if (hueBins[i] > hueBins[bestBin]) bestBin = i;
        const total = hueBins.reduce((a, b) => a + b, 0);
        resolve({
          skin: skin.length > 8 ? new THREE.Vector3((med(0) + 1) % 1, med(1), med(2)) : fallback.skin,
          clothHue: total > 0 ? (bestBin + 0.5) / 36 : fallback.clothHue,
        });
      } catch {
        resolve(fallback);
      }
    };
    const iv = setInterval(() => {
      const im = (tex.userData.sample ?? tex.image) as HTMLImageElement | undefined;
      if (im?.complete && im.naturalWidth) {
        clearInterval(iv);
        run();
      }
    }, 60);
    setTimeout(() => {
      clearInterval(iv);
      resolve(fallback);
    }, 20000);
  });
  clothCache.set(key, p);
  return p;
}

/**
 * Recolours an avatar material in the shader. Body: hands are skin, arms/legs/neck are skin where they
 * match the hands' colour, the rest is clothing, rotated to the colourway's target hue. Head: skin tone.
 * Hair: hair colour.
 */
function tintMaterial(mat: THREE.MeshStandardMaterial, kind: 'body' | 'head' | 'hair', look: Look, cloth?: Promise<ClothInfo>) {
  const m = mat.clone();
  const skin = new THREE.Vector3(...SKIN_TONES[look.skin]?.rgb ?? [1, 1, 1]);
  const hair = new THREE.Vector3(...HAIR_COLORS[look.hair]?.rgb ?? [1, 1, 1]);
  const cw = COLORWAYS[look.hue] ?? COLORWAYS[0];
  if (kind === 'hair') {
    m.color.setRGB(hair.x, hair.y, hair.z);
    return m;
  }
  const uniforms = {
    uSkin: { value: skin }, uHue: { value: 0 }, uSat: { value: kind === 'body' ? cw.sat : 1 }, uHead: { value: kind === 'head' ? 1 : 0 },
    uSkinRef: { value: new THREE.Vector3(0.06, 0.4, 0.7) },
    uClothHue: { value: -1 },
  };
  cloth?.then((c) => {
    uniforms.uSkinRef.value.copy(c.skin);
    uniforms.uClothHue.value = c.clothHue;
    if (kind === 'body' && cw.target != null) uniforms.uHue.value = cw.target - c.clothHue;
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'attribute float aZone;\nvarying float vZone;\nvoid main() {\n  vZone = aZone;')
    sh.fragmentShader = sh.fragmentShader
      .replace(
        'void main() {',
        `uniform vec3 uSkin; uniform float uHue; uniform float uSat; uniform float uHead; uniform vec3 uSkinRef; uniform float uClothHue;
        varying float vZone;
        vec3 ml_rgb2hsv(vec3 c) {
          vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
          vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
          vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
          float d = q.x - min(q.w, q.y);
          return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
        }
        vec3 ml_hsv2rgb(vec3 c) {
          vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
          return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
        }
        void main() {`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 srgb = pow(max(diffuseColor.rgb, 0.0), vec3(1.0 / 2.2));
          vec3 hsv = ml_rgb2hsv(srgb);
          float dh = abs(hsv.x - uSkinRef.x); dh = min(dh, 1.0 - dh);
          float looksSkin = smoothstep(0.06, 0.03, dh) * smoothstep(0.22, 0.12, abs(hsv.y - uSkinRef.y)) * smoothstep(0.4, 0.25, abs(hsv.z - uSkinRef.z));
          float skinMask = vZone > 1.5 ? 1.0 : vZone > 0.5 ? looksSkin : 0.0;
          skinMask = max(skinMask, uHead);
          vec3 cloth = srgb;
          if (uHue != 0.0 || uSat != 1.0) {
            // Only the main garment (its hue band) changes; jeans, shoes and prints keep their colours.
            float gh = abs(hsv.x - uClothHue); gh = min(gh, 1.0 - gh);
            float garment = uClothHue < 0.0 ? 1.0 : smoothstep(0.14, 0.07, gh) * smoothstep(0.06, 0.15, hsv.y);
            vec3 turned = ml_hsv2rgb(vec3(fract(hsv.x + uHue + 1.0), clamp(hsv.y * uSat, 0.0, 1.0), hsv.z));
            cloth = mix(srgb, turned, garment);
          }
          vec3 outc = mix(cloth, srgb * uSkin, skinMask);
          diffuseColor.rgb = pow(max(outc, 0.0), vec3(2.2));
        }`,
      );
  };
  m.customProgramCacheKey = () => `ml_tint_${kind}`;
  return m;
}

/**
 * Loads avatars and animation clips once and hands out independent, animatable clones.
 * Textures and geometry are shared between clones; materials are shared unless a clone asks for its own.
 */
export class AvatarLibrary {
  manifest!: ModelManifest;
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

  /**
   * Loads a texture and hands it to `set`: .ktx2 through the shared KTX2 loader, anything else as an image.
   * `waits` gets a promise that settles when it has arrived (or failed), so callers can hold a character back
   * until it has its colours. `sample` (a small JPG of the same picture) is kept in `userData.sample` for
   * reading colours on the CPU.
   */
  private loadTexture(url: string, srgb: boolean, waits: Promise<void>[], set: (t: THREE.Texture) => void, sample?: string) {
    waits.push(new Promise<void>((done) => {
      const setup = (t: THREE.Texture) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = this.anisotropy;
        if (sample) {
          const im = new Image();
          im.src = sample;
          t.userData.sample = im;
        }
        set(t);
      };
      // optimize.mjs flips .ktx2 pixels when encoding, so they need no flipY (compressed textures can't have one).
      if (url.endsWith('.ktx2')) ktx2Loader.load(url, (t) => (setup(t), done()), undefined, () => done());
      else {
        const t = this.tex.load(url, () => done(), undefined, () => done());
        // UVs come from the original FBX (via GLTFExporter, unchanged), which expect flipped textures.
        t.flipY = true;
        setup(t);
      }
    }));
  }

  /** Loads (once) the avatar template with its textured materials. */
  template(id: string): Promise<THREE.Object3D> {
    let p = this.templates.get(id);
    if (!p) {
      const e = this.entry(id);
      if (!e) return Promise.reject(new Error(`Unknown avatar ${id}`));
      p = gltfLoader.loadAsync(BASE + e.file).then(async (g) => {
        const root = g.scene;
        // A material whose colour map has not arrived yet draws black, so the template is not handed out until its maps are in.
        const waits: Promise<void>[] = [];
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
            if (spec.map) this.loadTexture(BASE + e.dir + spec.map, true, waits, (t) => (s.map = t), spec.sample && BASE + e.dir + spec.sample);
            if (spec.normalMap) this.loadTexture(BASE + e.dir + spec.normalMap, false, waits, (t) => (s.normalMap = t));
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
        await Promise.all(waits);
        return root;
      });
      this.templates.set(id, p);
    }
    return p;
  }

  /**
   * A player character: clothes (body) from the outfit avatar and head + hair from the face avatar, both
   * skinned to the outfit's skeleton. The head keeps its own bind matrices, so it sits on the outfit's neck.
   */
  async composite(look: Look) {
    const [outfitTpl, faceTpl] = await Promise.all([this.template(look.outfit), this.template(look.face)]);
    const obj = SkeletonUtils.clone(outfitTpl);
    let body: THREE.SkinnedMesh | null = null;
    obj.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && !body) body = o as THREE.SkinnedMesh;
    });
    let face: THREE.SkinnedMesh | null = null;
    faceTpl.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && !face) face = o as THREE.SkinnedMesh;
    });
    if (!body || !face) return obj;
    const b = body as THREE.SkinnedMesh, f = face as THREE.SkinnedMesh;
    const bodyMats = ([] as THREE.Material[]).concat(b.material);
    const faceMats = ([] as THREE.Material[]).concat(f.material);
    const bodyPart = subsetGeometry(b.geometry, bodyMats, (m) => !isHeadMat(m.name));
    const facePart = subsetGeometry(f.geometry, faceMats, (m) => isHeadMat(m.name));

    b.geometry = bodyPart.geo;
    addSkinZones(bodyPart.geo, b.skeleton);
    const bodyMap = (bodyPart.mats.find((m) => /body/i.test(m.name)) as THREE.MeshStandardMaterial | undefined)?.map;
    const cloth = measureCloth(look.outfit, bodyMap, bodyPart.geo);
    b.material = bodyPart.mats.map((m) => tintMaterial(m as THREE.MeshStandardMaterial, 'body', look, cloth));

    const byName = new Map<string, THREE.Bone>();
    obj.traverse((o) => {
      if ((o as THREE.Bone).isBone) byName.set(o.name, o as THREE.Bone);
    });
    const bones = f.skeleton.bones.map((bone) => byName.get(bone.name) ?? b.skeleton.bones[0]);
    const skeleton = new THREE.Skeleton(bones, f.skeleton.boneInverses.map((m) => m.clone()));
    const head = new THREE.SkinnedMesh(
      facePart.geo,
      facePart.mats.map((m) => tintMaterial(m as THREE.MeshStandardMaterial, /opacity|hair/i.test(m.name) ? 'hair' : 'head', look)),
    );
    head.name = 'head';
    facePart.geo.setAttribute('aZone', new THREE.BufferAttribute(new Float32Array(facePart.geo.attributes.position.count).fill(ZONE_SKIN), 1));
    head.position.copy(f.position);
    head.quaternion.copy(f.quaternion);
    head.scale.copy(f.scale);
    head.castShadow = true;
    head.receiveShadow = true;
    head.frustumCulled = false;
    b.parent!.add(head);
    head.bind(skeleton, f.bindMatrix.clone());
    return obj;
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
