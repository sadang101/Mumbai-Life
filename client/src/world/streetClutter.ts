import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ChunkData } from './mapTypes.ts';
import { POSTER_COUNT, posterMaterial, posterQuad } from './posters.ts';
import { PAVEMENT_HEIGHT, pavementWidth } from './RoadNetwork.ts';
import { KitSink, kitMaterial, kitReady } from './societyKit.ts';

/**
 * Street clutter for the Andheri pilot (docs/design/ANDHERI-PILOT.md): BMC bins, handcarts, junction boxes and
 * police barricades scattered along footpaths, and fictional posters pasted on compound walls.
 *
 * The four pieces are kit pieces (societyKit.ts, loaded once by loadSocietyKit). A chunk's pieces go into one
 * KitSink and become one mesh on the shared kit material (vertex colours, no per-piece tint materials); its
 * posters become one more mesh on the shared poster atlas material: two draw calls per near chunk whatever the
 * count. Everything goes into `ctx.near`, which ChunkManager shows only within about 80 m. No real lights.
 *
 * Kit frame: origin at ground centre, front toward +z. Sizes (m): bin 0.66 x 1.06, handcart 1.08 x 0.85 x 2.35
 * (w x h x length along z), junction_box 0.9 x 1.38 x 0.5, barricade 1.96 x 1.0 (long side along x).
 */

export interface ClutterWall {
  /** A plain stretch of compound-wall face in world metres. */
  ax: number; az: number; bx: number; bz: number;
  /** Wall top height. */
  h: number;
  /** Outward normal (away from the building, toward the road). */
  nx: number; nz: number;
}

export interface ClutterCtx {
  data: ChunkData;
  size: number;
  near: THREE.Group;
  footFree(x: number, z: number): boolean;
  kerbBlocked(x: number, z: number, margin: number): boolean;
  walls: ClutterWall[];
  /** Adds a solid box to the chunk's collider: centre, facing, half width, half length, height (builders.ts `hull`). */
  solid(cx: number, cz: number, fx: number, fz: number, hw: number, hl: number, h: number): void;
}

type Kind = 'bin' | 'handcart' | 'junction_box' | 'barricade';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Same road classes as builders.ts: only roads with kerbed footpaths get clutter.
const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);
const MINOR = new Set(['tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street', 'road']);

/** Footprint half sizes (across, along the piece's z) used to keep a piece clear of buildings and roads. */
const HALF: Record<Kind, [number, number]> = { bin: [0.33, 0.33], handcart: [0.54, 1.18], junction_box: [0.45, 0.25], barricade: [0.98, 0.15] };
/** Heights (m) of the kit pieces, for their colliders. */
const HEIGHT: Record<Kind, number> = { bin: 1.06, handcart: 0.85, junction_box: 1.38, barricade: 1.0 };
const col = (hex: number) => new THREE.Color(hex);
const BIN_TINT = [col(0x2f6fb0), col(0x3b8f4f), col(0x2f6fb0), col(0x3b8f4f)];
const BOX_TINT = [col(0x7d8f7a), col(0x9a9486), col(0x6f7f90)];
const BARRICADE_TINT = [col(0xe8e4d8), col(0xe8e4d8), col(0xe0b020)];
const UP = new THREE.Vector3(0, 1, 0);

const MAX_PIECES = 40, MAX_POSTERS = 60;

/** Footpath clutter that walkers steer round (Crowd), by 2 m cell (`obstacleKey`); a chunk's entries go when it unloads. */
export const footObstacles = new Map<number, { x: number; z: number; r: number }[]>();
/** Same grid and hash as Crowd's own (HASH_CELL 2). */
export const obstacleKey = (x: number, z: number) => Math.floor(x / 2) * 73856093 ^ Math.floor(z / 2) * 19349663;
/**
 * Puts footpath obstacles (trees, lamp posts, clutter) on the crowd's map, and takes them off again when the
 * chunk unloads (ChunkManager.unload calls `near.userData.onUnload`). `r` is the steering radius, not the solid size.
 */
export function addFootObstacles(near: THREE.Group, list: { x: number; z: number; r: number }[]) {
  const owned: [number, { x: number; z: number; r: number }][] = [];
  for (const o of list) {
    const k = obstacleKey(o.x, o.z);
    let cell = footObstacles.get(k);
    if (!cell) footObstacles.set(k, (cell = []));
    cell.push(o);
    owned.push([k, o]);
  }
  const prev = near.userData.onUnload as (() => void) | undefined;
  near.userData.onUnload = () => {
    prev?.();
    for (const [k, ob] of owned) {
      const cell = footObstacles.get(k);
      if (!cell) continue;
      const i = cell.indexOf(ob);
      if (i >= 0) cell.splice(i, 1);
      if (!cell.length) footObstacles.delete(k);
    }
  };
}

/** Steering radius per piece (about half its longest side). */
const OBSTACLE_R: Record<Kind, number> = { bin: 0.45, junction_box: 0.5, handcart: 0.9, barricade: 1.0 };
/** Walls are 0.2 m thick about their line (builders.ts), so the outer face is 0.1 m out; posters sit 2 cm proud of it. */
const FACE = 0.12;

/** Fills `ctx.near` with this chunk's street clutter and wall posters. Call once per built chunk in the Andheri area. */
export function buildClutter(ctx: ClutterCtx): void {
  const { data, near } = ctx;
  const r = rng(data.cx * 73856093 ^ data.cz * 19349663 ^ 0x5bd1e995);
  const sink = new KitSink();
  let pieces = 0;
  const obstacles: { x: number; z: number; r: number }[] = [];

  // ---------------- pieces along the footpaths
  if (kitReady()) {
    for (const road of data.roads) {
      if (road.tu || road.b || road.w < 6 || !(MAJOR.has(road.k) || MINOR.has(road.k))) continue;
      const walkW = pavementWidth(road.w);
      if (walkW < 1.6) continue;
      for (const side of [-1, 1]) {
        let next = r() * 25;
        let acc = 0;
        for (let i = 0; i < road.p.length - 2 && pieces < MAX_PIECES; i += 2) {
          const ax = road.p[i], az = road.p[i + 1], bx = road.p[i + 2], bz = road.p[i + 3];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.01) continue;
          const dx = (bx - ax) / len, dz = (bz - az) / len, nx = -dz * side, nz = dx * side; // (nx, nz): from the road toward this footpath
          while (next < acc + len && pieces < MAX_PIECES) {
            const t = next - acc;
            next += 14 + r() * 28;
            const roll = r();
            const kind: Kind | null = roll < 0.34 ? 'bin' : roll < 0.52 ? 'handcart' : roll < 0.7 ? 'junction_box' : roll < 0.8 ? 'barricade' : null;
            if (!kind) continue;
            // Across the footpath: kerbside for carts and barricades, mostly kerbside for bins, wall side for boxes
            const wall = kind === 'junction_box' || (kind === 'bin' && r() < 0.35);
            const [hw, hl] = HALF[kind];
            const lateral = wall ? walkW - hw - 0.15 : hw + 0.35;
            const off = road.w / 2 + Math.min(Math.max(lateral, hw + 0.1), walkW - hw - 0.05);
            const cx = ax + dx * t + nx * off, cz = az + dz * t + nz * off;
            // Facing: carts lie along the kerb, the rest face the road (barricade's long side runs along the kerb)
            const alongRoad = kind === 'handcart';
            const fx = alongRoad ? dx * (r() < 0.5 ? 1 : -1) : -nx, fz = alongRoad ? dz * (r() < 0.5 ? 1 : -1) : -nz;
            const yaw = Math.atan2(fx, fz);
            // Keep the whole footprint on the footpath and off buildings
            const sx = -fz, sz = fx; // local +x in world
            let ok = true;
            for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
              const px = cx + sx * hw * a + fx * hl * b, pz = cz + sz * hw * a + fz * hl * b;
              if (!ctx.footFree(px, pz) || ctx.kerbBlocked(px, pz, 0.2)) { ok = false; break; }
            }
            if (!ok) continue;
            const pick = Math.floor(r() * 8);
            const tint = kind === 'bin' ? { plastic: BIN_TINT[pick % BIN_TINT.length] } : kind === 'junction_box' ? { metal_paint: BOX_TINT[pick % BOX_TINT.length] }
              : kind === 'barricade' ? { metal_paint: BARRICADE_TINT[pick % BARRICADE_TINT.length], plastic: BARRICADE_TINT[pick % BARRICADE_TINT.length] } : {};
            const s = 0.94 + r() * 0.12;
            sink.add(kind, new THREE.Matrix4().compose(new THREE.Vector3(cx, PAVEMENT_HEIGHT, cz), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(s, s, s)), tint);
            obstacles.push({ x: cx, z: cz, r: OBSTACLE_R[kind] });
            ctx.solid(cx, cz, fx, fz, hw * s, hl * s, PAVEMENT_HEIGHT + HEIGHT[kind] * s);
            pieces++;
          }
          acc += len;
        }
      }
    }
  }
  addFootObstacles(near, obstacles);
  const geo = sink.build();
  if (geo) {
    const mesh = new THREE.Mesh(geo, kitMaterial);
    mesh.matrixAutoUpdate = false;
    near.add(mesh);
  }

  // ---------------- posters on compound walls
  const quads: THREE.BufferGeometry[] = [];
  let wi = 0;
  for (const w of ctx.walls) {
    const rw = rng((data.cx * 92821 ^ data.cz * 68917) + wi++ * 2654435761 + Math.round(w.ax * 7 + w.az * 13));
    const L = Math.hypot(w.bx - w.ax, w.bz - w.az);
    if (L < 1.3 || quads.length >= MAX_POSTERS) continue;
    const ux = (w.bx - w.ax) / L, uz = (w.bz - w.az) / L;
    // About one poster per 4 m of wall (0 on short stubs), at most one per 1.5 m, spread left to right so they never overlap
    const count = Math.min(Math.floor(L / 1.5), Math.round((L / 4) * (0.4 + rw() * 0.9)), 8);
    const slot = L / Math.max(count, 1);
    for (let k = 0; k < count; k++) {
      const width = 0.5 + rw() * 0.35;
      const idx = Math.floor(rw() * POSTER_COUNT);
      const t = Math.min(Math.max(slot * (k + 0.5) + (rw() - 0.5) * (slot - width) * 0.6, width / 2 + 0.05), L - width / 2 - 0.05);
      const ph = width / 0.7; // upper bound on height (the narrowest poster is 0.7 as wide as it is tall)
      const yc = Math.min(Math.max(0.55 + ph / 2 + rw() * 0.25, 0.4 + ph / 2), w.h - 0.12 - ph / 2);
      quads.push(posterQuad(idx, w.ax + ux * t + w.nx * FACE, Math.max(yc, 0.5), w.az + uz * t + w.nz * FACE, w.nx, w.nz, width));
    }
  }
  if (quads.length) {
    const g = mergeGeometries(quads);
    for (const q of quads) q.dispose();
    if (g) {
      const mesh = new THREE.Mesh(g, posterMaterial());
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = false;
      near.add(mesh);
    }
  }
}
