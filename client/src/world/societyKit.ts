import * as THREE from 'three';
import { gltfLoader } from '../engine/loaders.ts';

/**
 * The Andheri building kit (docs/design/ANDHERI-PILOT.md): balconies, chajjas, compound pieces and street
 * props modelled in Blender (tools/models/raw/kit/andheri_kit.glb, one node per piece, at the origin in game
 * axes). Each piece is flattened to one vertex-coloured geometry, so a chunk can bake any number of placed
 * pieces into a single mesh with one shared material: one draw call for the whole kit per chunk.
 */

/** The kit's shared material names; plaster, metal_paint and plastic take a colour per placement. */
const MATS = ['plaster', 'concrete', 'metal_dark', 'metal_paint', 'glass', 'plastic', 'wood', 'emissive'] as const;
export type KitMat = (typeof MATS)[number];
export type KitTint = Partial<Record<'plaster' | 'metal_paint' | 'plastic', THREE.Color>>;

interface KitPiece {
  pos: Float32Array;
  nor: Float32Array;
  /** Index into MATS per vertex. */
  mat: Uint8Array;
  idx: Uint32Array;
}

const pieces = new Map<string, KitPiece>();
const base: THREE.Color[] = MATS.map(() => new THREE.Color(0.8, 0.8, 0.8));

/** Loads the kit once at startup. Without it (file missing) every `KitSink.add` is a no-op. */
export async function loadSocietyKit() {
  try {
    const gltf = await gltfLoader.loadAsync(`${import.meta.env.BASE_URL}models/kit/andheri_kit.glb`);
    gltf.scene.updateMatrixWorld(true);
    for (const node of gltf.scene.children) {
      const parts: THREE.Mesh[] = [];
      node.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh); });
      if (!parts.length) continue;
      const pos: number[] = [], nor: number[] = [], mat: number[] = [], idx: number[] = [];
      const v = new THREE.Vector3(), nm = new THREE.Matrix3();
      for (const m of parts) {
        const g = m.geometry, mi = Math.max(0, MATS.indexOf((m.material as THREE.Material).name as KitMat));
        base[mi].copy((m.material as THREE.MeshStandardMaterial).color);
        nm.getNormalMatrix(m.matrixWorld);
        const P = g.attributes.position, N = g.attributes.normal, start = pos.length / 3;
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld);
          pos.push(v.x, v.y, v.z);
          v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
          nor.push(v.x, v.y, v.z);
          mat.push(mi);
        }
        if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(start + g.index.getX(i));
        else for (let i = 0; i < P.count; i++) idx.push(start + i);
      }
      pieces.set(node.name, { pos: new Float32Array(pos), nor: new Float32Array(nor), mat: new Uint8Array(mat), idx: new Uint32Array(idx) });
    }
  } catch (e) {
    console.warn('Andheri kit not loaded; societies keep the plain look', e);
  }
}

/** True once the kit is loaded. */
export const kitReady = () => pieces.size > 0;

/** Triangles of one piece (0 if missing): for budgets. */
export const kitTris = (name: string) => (pieces.get(name)?.idx.length ?? 0) / 3;

/** The shared kit material: vertex colours, and emissive parts (tube lights, gate lamps) that glow at night. */
export const kitMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05, emissive: 0xfff1d6, emissiveIntensity: 0 });
kitMaterial.onBeforeCompile = (s) => {
  s.vertexShader = 'attribute float glow;\nvarying float vGlow;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
  s.fragmentShader = 'varying float vGlow;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow;');
};
kitMaterial.customProgramCacheKey = () => 'andheri-kit';

/** Night 0..1 (DayNight): only the emissive parts light up; no real lights. */
export function setKitNight(n: number) {
  kitMaterial.emissiveIntensity = n * 2.2;
}

/**
 * Collects placed kit pieces for one merged mesh. Placements are only recorded (a matrix each) until `build`,
 * so a chunk can keep its near kit as a recipe and make the triangles only while the player is close.
 */
export class KitSink {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  glow: number[] = [];
  idx: number[] = [];
  private ops: (() => void)[] = [];
  private v = new THREE.Vector3();
  private nm = new THREE.Matrix3();

  /** Placements recorded so far. */
  get size() {
    return this.ops.length;
  }

  /** Places piece `name` with transform `m`; tinted materials take their colour from `tint`. */
  add(name: string, m: THREE.Matrix4, tint: KitTint = {}) {
    if (pieces.has(name)) this.ops.push(() => this.place(name, m, tint));
  }

  /** A plain box along a wall (compound walls): a→b at the base, thickness t, height h above y0. */
  box(ax: number, az: number, bx: number, bz: number, y0: number, h: number, t: number, color: THREE.Color) {
    this.ops.push(() => this.placeBox(ax, az, bx, bz, y0, h, t, color));
  }

  private place(name: string, m: THREE.Matrix4, tint: KitTint) {
    const p = pieces.get(name)!;
    const start = this.pos.length / 3, v = this.v;
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < p.mat.length; i++) {
      v.set(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.set(p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]).applyMatrix3(this.nm).normalize();
      this.nor.push(v.x, v.y, v.z);
      const name = MATS[p.mat[i]];
      const c = (tint as Record<string, THREE.Color | undefined>)[name] ?? base[p.mat[i]];
      this.col.push(c.r, c.g, c.b);
      this.glow.push(name === 'emissive' ? 1 : 0);
    }
    for (let i = 0; i < p.idx.length; i++) this.idx.push(start + p.idx[i]);
  }

  private placeBox(ax: number, az: number, bx: number, bz: number, y0: number, h: number, t: number, color: THREE.Color) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) return;
    const m = new THREE.Matrix4().makeRotationY(Math.atan2(-(bz - az), bx - ax));
    m.setPosition((ax + bx) / 2, y0, (az + bz) / 2);
    const hx = len / 2, ht = t / 2;
    // 5 faces (no bottom): ±z long sides, top, ±x ends
    const F: [number[], number[][]][] = [
      [[0, 0, 1], [[-hx, 0, ht], [hx, 0, ht], [hx, h, ht], [-hx, h, ht]]],
      [[0, 0, -1], [[hx, 0, -ht], [-hx, 0, -ht], [-hx, h, -ht], [hx, h, -ht]]],
      [[0, 1, 0], [[-hx, h, ht], [hx, h, ht], [hx, h, -ht], [-hx, h, -ht]]],
      [[1, 0, 0], [[hx, 0, ht], [hx, 0, -ht], [hx, h, -ht], [hx, h, ht]]],
      [[-1, 0, 0], [[-hx, 0, -ht], [-hx, 0, ht], [-hx, h, ht], [-hx, h, -ht]]],
    ];
    this.nm.getNormalMatrix(m);
    const v = this.v;
    for (const [n, q] of F) {
      const start = this.pos.length / 3;
      v.set(n[0], n[1], n[2]).applyMatrix3(this.nm);
      for (const c of q) {
        const w = new THREE.Vector3(c[0], c[1], c[2]).applyMatrix4(m);
        this.pos.push(w.x, w.y, w.z);
        this.nor.push(v.x, v.y, v.z);
        this.col.push(color.r, color.g, color.b);
        this.glow.push(0);
      }
      this.idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
  }

  /** Makes the merged geometry from every placement (null if none). Afterwards `pos`/`idx` hold the triangles. */
  /** Fills pos/nor/col/glow/idx from every placement; true if there are any triangles. */
  expand() {
    this.pos = []; this.nor = []; this.col = []; this.glow = []; this.idx = [];
    for (const op of this.ops) op();
    return this.idx.length > 0;
  }

  build(): THREE.BufferGeometry | null {
    if (!this.expand()) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    this.nor = []; this.col = []; this.glow = [];
    return g;
  }
}
