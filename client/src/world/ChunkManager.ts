import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Physics } from '../engine/Physics.ts';
import { balconyClimb, buildChunk, type BuildingIndex, type BuildOptions } from './builders.ts';
import type { ChunkData, Manifest } from './mapTypes.ts';
import type { Materials } from './materials.ts';

/** How close (metres, to the chunk's square) small street clutter draws: ANDHERI-PILOT.md "about 80 m". */
const NEAR_DIST = 80;

interface LoadedChunk {
  key: string;
  group: THREE.Group;
  body: RAPIER.RigidBody | null;
  buildings: BuildingIndex;
  balconies: number[];
}

/**
 * Streams map chunks around a focus point: fetches JSON, builds meshes and colliders,
 * and disposes chunks that fall out of range. Builds at most two chunks per frame to avoid hitches.
 */
export class ChunkManager {
  private loaded = new Map<string, LoadedChunk>();
  private pending = new Map<string, Promise<ChunkData | null>>();
  private ready = new Map<string, ChunkData>();
  private available: Set<string>;
  readonly root = new THREE.Group();

  constructor(
    private manifest: Manifest,
    private mats: Materials,
    private physics: Physics,
    private opts: BuildOptions & { radius: number; detailDistance: number },
  ) {
    this.available = new Set(manifest.chunks);
    this.root.name = 'city';
  }

  get size() {
    return this.manifest.chunkSize;
  }

  keyAt(x: number, z: number) {
    return `${Math.floor(x / this.size)}_${Math.floor(z / this.size)}`;
  }

  isLoaded(x: number, z: number) {
    const k = this.keyAt(x, z);
    return this.loaded.has(k) || !this.available.has(k);
  }

  /**
   * True when (x, z) is inside, or within `margin` metres of, a building footprint in a loaded chunk.
   * Footprints are filed under the chunk they were exported with, so neighbours are checked near borders.
   */
  insideBuilding(x: number, z: number, margin = 0) {
    const s = this.size, pad = 40;
    const x0 = Math.floor((x - pad) / s), x1 = Math.floor((x + pad) / s);
    const z0 = Math.floor((z - pad) / s), z1 = Math.floor((z + pad) / s);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const c = this.loaded.get(`${cx}_${cz}`);
        if (c && c.buildings.inside(x, z, margin)) return true;
      }
    }
    return false;
  }

  /** The climb onto or off a balcony from feet at (x, y, z) facing `yaw` (builders.ts balconyClimb), or null. */
  balconyClimb(x: number, y: number, z: number, yaw: number) {
    // A balcony is filed under its building's chunk, so look in the neighbours too
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const c = this.loaded.get(`${Math.floor(x / this.size) + dx}_${Math.floor(z / this.size) + dz}`);
        const path = c && balconyClimb(c.balconies, x, y, z, yaw);
        if (path) return path;
      }
    }
    return null;
  }

  private wanted(x: number, z: number) {
    const s = this.size;
    const cx = Math.floor(x / s), cz = Math.floor(z / s);
    const R = this.opts.radius;
    const out: { key: string; d: number }[] = [];
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const key = `${cx + dx}_${cz + dz}`;
        if (!this.available.has(key)) continue;
        // Distance from focus to chunk centre
        const d = Math.hypot((cx + dx + 0.5) * s - x, (cz + dz + 0.5) * s - z);
        if (d <= (R + 0.5) * s) out.push({ key, d });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  }

  private fetchChunk(key: string) {
    let p = this.pending.get(key);
    if (!p) {
      p = fetch(`/map/chunks/${key}.json?v=${this.manifest.version}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      this.pending.set(key, p);
      p.then((data) => {
        this.pending.delete(key);
        if (data) this.ready.set(key, data);
      });
    }
    return p;
  }

  /** Loads every chunk around a point before the game starts. */
  async preload(x: number, z: number, onProgress?: (f: number) => void) {
    const list = this.wanted(x, z);
    let done = 0;
    await Promise.all(
      list.map(async ({ key }) => {
        await this.fetchChunk(key);
        onProgress?.(++done / list.length / 2);
      }),
    );
    for (let i = 0; i < list.length; i++) {
      this.buildReady(list[i].key);
      onProgress?.(0.5 + (i + 1) / list.length / 2);
      if (i % 3 === 2) await new Promise((r) => setTimeout(r, 0));
    }
  }

  private buildReady(key: string) {
    const data = this.ready.get(key);
    if (!data || this.loaded.has(key)) return false;
    this.ready.delete(key);
    const built = buildChunk(data, this.size, this.manifest.cell, this.mats, this.opts);
    let body: RAPIER.RigidBody | null = null;
    if (built.collider) body = this.physics.addStaticMesh(built.collider.vertices, built.collider.indices);
    if (built.flatLand) {
      const s = this.size;
      const ground = this.physics.addStaticBox((data.cx + 0.5) * s, -0.5, (data.cz + 0.5) * s, s / 2, 0.5, s / 2);
      if (body) {
        // Keep both bodies tied to the chunk: store the ground box on the group for disposal.
        built.group.userData.extraBody = ground;
      } else body = ground;
    }
    this.root.add(built.group);
    this.loaded.set(key, { key, group: built.group, body, buildings: built.buildings, balconies: built.balconies });
    return true;
  }

  /** How far to draw, as a share of the full distance (Game lowers it on a slow device). */
  view = 1;

  update(x: number, z: number) {
    const list = this.wanted(x, z);
    const want = new Set(list.map((w) => w.key));
    for (const { key } of list) if (!this.loaded.has(key) && !this.ready.has(key)) this.fetchChunk(key);
    // Build the nearest ready chunks: two per frame so streets ahead fill in before the player reaches them.
    let built = 0;
    for (const { key } of list) if (this.ready.has(key) && this.buildReady(key) && ++built >= 2) break;
    // Unload chunks well outside the radius (hysteresis avoids thrashing on borders).
    const s = this.size, R = this.opts.radius + 1.5;
    for (const [key, c] of this.loaded) {
      if (want.has(key)) continue;
      const [cx, cz] = key.split('_').map(Number);
      if (Math.hypot((cx + 0.5) * s - x, (cz + 0.5) * s - z) > R * s) this.unload(c);
    }
    for (const key of this.ready.keys()) if (!want.has(key)) this.ready.delete(key);
    // Small props (trees, lamps, tanks, hoardings) only render on nearby chunks; whole chunks beyond the view distance not at all.
    const detailDist = this.opts.detailDistance * this.view;
    const drawDist = (this.opts.radius + 0.5) * s * this.view + s * 0.71;
    let madeKit = 0;
    for (const [key, c] of this.loaded) {
      const [cx, cz] = key.split('_').map(Number);
      const d = Math.hypot((cx + 0.5) * s - x, (cz + 0.5) * s - z);
      c.group.visible = d < drawDist;
      const det = c.group.userData.detail as THREE.Group | undefined;
      if (det) det.visible = d < detailDist;
      // Far stand-ins (walls without chajjas) give way to their merged near version in `detail`.
      for (const o of (c.group.userData.far as THREE.Object3D[] | undefined) ?? []) o.visible = !det?.visible;
      // Street clutter and posters: only while the chunk's square is within NEAR_DIST of the focus.
      const near = c.group.userData.near as THREE.Group | undefined;
      if (!near) continue;
      const dn = Math.hypot(Math.max(0, Math.abs((cx + 0.5) * s - x) - s / 2), Math.max(0, Math.abs((cz + 0.5) * s - z) - s / 2));
      near.visible = dn < NEAR_DIST * this.view;
      // The near kit (builders.ts) is made on arrival, one chunk per frame, and freed well after leaving.
      const make = c.group.userData.nearKit as (() => THREE.Mesh) | undefined;
      const kit = near.userData.kit as THREE.Mesh | undefined;
      if (make && near.visible && !kit && madeKit++ < 1) near.add((near.userData.kit = make()));
      else if (kit && dn > NEAR_DIST + 120) {
        kit.geometry.dispose();
        near.remove(kit);
        near.userData.kit = undefined;
      }
    }
  }

  private unload(c: LoadedChunk) {
    this.root.remove(c.group);
    (c.group.userData.near as THREE.Group | undefined)?.userData.onUnload?.();
    c.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const sm = o as THREE.Sprite;
      if (sm.isSprite) {
        (sm.material as THREE.SpriteMaterial).map?.dispose();
        sm.material.dispose();
      }
    });
    if (c.body) this.physics.remove(c.body);
    if (c.group.userData.extraBody) this.physics.remove(c.group.userData.extraBody);
    this.loaded.delete(c.key);
  }

  get loadedCount() {
    return this.loaded.size;
  }
}
