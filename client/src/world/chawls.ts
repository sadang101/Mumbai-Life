import * as THREE from 'three';
import type { BuildingData } from './mapTypes.ts';

/**
 * The chawl archetype (docs/design/CHAWL-AREA.md): long, low, G+2..G+4 blocks in the chawl belt get a
 * pitched Mangalore-tile roof (detail distance), and on their gallery side a common verandah on every upper
 * floor with painted doors and shuttered windows, a stair, drain pipes, dishes, drums and washing (near only).
 * All pieces come from andheri_kit.glb through KitSink; the verandahs, the stair and the railings are also
 * written to the building's collision shell and registered as climbable spots, like the society balconies.
 *
 * Kit frame (docs/design/ART-PIPELINE.md "Chawl kit"): wall pieces have their origin on the wall face at floor
 * level, +z out, x along the wall; the pieces are modelled for 3 m floors and 3 m bays.
 */

/**
 * Storey height and bay width of the facade texture (materials.ts: FACADE_TILE_H / 8 = 25.6 / 8 and FACADE_TILE_W / 8 =
 * 24 / 8; builders.ts calls the first FLOOR). Literals here so the rules stay testable without the renderer.
 */
export const FLOOR = 3.2;
const BAY = 3;
/** Kit pieces are 3 m tall per floor; scale y by this to match the 3.2 m texture floor. */
const FY = FLOOR / 3;

/** Deepest footprint (m) still read as a chawl: a pitched roof over a wider block gets a ridge taller than the storeys. */
export const CHAWL_MAX_DEPTH = 22;
const NOT_CHAWL = new Set(['commercial', 'office', 'industrial', 'retail', 'school', 'hospital', 'train_station', 'transportation', 'warehouse', 'religious', 'temple', 'mosque', 'church']);

// ---------------------------------------------------------------- small helpers (builders.ts keeps its own, unexported)

function hash01(n: number) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x45d9f3b) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function signedArea(p: number[]) {
  let a = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1];
  }
  return a / 2;
}

function pointInPolygon(x: number, z: number, p: number[]) {
  let inside = false;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The smallest-area bounding box of a footprint, axis u along its long side, v = (-uz, ux) across. */
export interface OrientedBox { ux: number; uz: number; vx: number; vz: number; u0: number; u1: number; v0: number; v1: number }

export function orientedBox(p: number[]): OrientedBox | null {
  const n = p.length / 2;
  let best: OrientedBox | null = null, bestArea = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = p[j * 2] - p[i * 2], ez = p[j * 2 + 1] - p[i * 2 + 1], l = Math.hypot(ex, ez);
    if (l < 0.01) continue;
    const ux = ex / l, uz = ez / l, vx = -uz, vz = ux;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const a = p[k * 2] * ux + p[k * 2 + 1] * uz, b = p[k * 2] * vx + p[k * 2 + 1] * vz;
      u0 = Math.min(u0, a); u1 = Math.max(u1, a); v0 = Math.min(v0, b); v1 = Math.max(v1, b);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < bestArea) { bestArea = area; best = { ux, uz, vx, vz, u0, u1, v0, v1 }; }
  }
  if (!best) return null;
  // Long side first: swapping the axes turns u into v and v into -u
  if (best.u1 - best.u0 < best.v1 - best.v0) {
    const { ux, uz, vx, vz, u0, u1, v0, v1 } = best;
    best = { ux: vx, uz: vz, vx: -ux, vz: -uz, u0: v0, u1: v1, v0: -u1, v1: -u0 };
  }
  return best;
}

// ---------------------------------------------------------------- which buildings

/**
 * A chawl: a plain, low, long and narrow residential block. Not multi-part, no courtyard, OSM height under 18 m,
 * not a commercial/institutional type; footprint 150-1500 m², long side at least 1.8 x the short side, at most
 * CHAWL_MAX_DEPTH deep, and at least 80% of its oriented box (so the pitched roof fits). Call it before the
 * height is replaced by `chawlHeight`.
 */
export function isChawl(bd: Pick<BuildingData, 'p' | 'h' | 'mh' | 'hl' | 't'>) {
  if (bd.mh || bd.hl?.length || bd.h >= 18 || NOT_CHAWL.has(bd.t ?? '')) return false;
  const area = Math.abs(signedArea(bd.p));
  if (area < 150 || area > 1500) return false;
  const box = orientedBox(bd.p);
  if (!box) return false;
  const L = box.u1 - box.u0, D = box.v1 - box.v0;
  return D > 0 && L / D >= 1.8 && D <= CHAWL_MAX_DEPTH && area >= 0.8 * L * D;
}

/** G+2 to G+4: 3 to 5 storeys of the facade texture. */
export function chawlHeight(id: number) {
  return (3 + Math.floor(hash01(id * 7 + 3) * 3)) * FLOOR;
}

// ---------------------------------------------------------------- placement helpers

/** What chawls.ts needs of societyKit.ts' KitSink (which fits). Declared here so this file stays free of the renderer's imports. */
export interface ChawlKit {
  add(name: string, m: THREE.Matrix4, tint?: Partial<Record<'plaster' | 'metal_paint' | 'plastic', THREE.Color>>): void;
  box(ax: number, az: number, bx: number, bz: number, y0: number, h: number, t: number, color: THREE.Color): void;
}

/** The collision shell is a triangle soup: builders.ts' GeoBuilder fits this. */
export interface ChawlShell {
  readonly count: number;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number;
  tri(a: number, b: number, c: number): void;
}

export interface ChawlCtx {
  /** The building; `h` is already `chawlHeight(id)`. */
  bd: { id: number; h: number };
  /** Outer ring with positive signed area (builders.ts `outer`). */
  ring: number[];
  /** Facade texture u (m) at the ring's first point: the value `u` has before the wall loop. */
  u0: number;
  /** The building's plaster colour (gables). */
  color: THREE.Color;
  /** Detail-distance kit (roof): builders.ts `kitBase`. */
  base: ChawlKit;
  /** Near kit (galleries, doors, windows, clutter): builders.ts `kitHi`. */
  hi: ChawlKit;
  /** Collision shell: builders.ts `balconyShell`. */
  shell: ChawlShell;
  /** Climbable spots: builders.ts `balconies`. */
  spots: number[];
  /** Does the wall a→b face a road (SegmentIndex.facesRoad). */
  facesRoad(ax: number, az: number, bx: number, bz: number): boolean;
  /** True where nothing blocks a verandah overhang: not inside or against another building. */
  clear(x: number, z: number): boolean;
  /** True where ground clutter may stand: not on a road or footpath, not in a building. */
  ground(x: number, z: number): boolean;
}

/** Transform for a kit piece at (x, y, z) whose +z faces (zx, zz) and whose +x is then (zz, -zx), as builders.ts kitAt, scaled. */
function frame(x: number, y: number, z: number, zx: number, zz: number, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4()
    .makeBasis(new THREE.Vector3(zz * sx, 0, -zx * sx), new THREE.Vector3(0, sy, 0), new THREE.Vector3(zx * sz, 0, zz * sz))
    .setPosition(x, y, z);
}

/** A quad (corners in order round its edge) facing along n. */
function quad(s: ChawlShell, p: number[][], n: number[]) {
  const [p0, p1, p2] = p;
  const cx = (p1[1] - p0[1]) * (p2[2] - p0[2]) - (p1[2] - p0[2]) * (p2[1] - p0[1]);
  const cy = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
  const cz = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
  const i = s.count;
  for (const [x, y, z] of p) s.vert(x, y, z, n[0], n[1], n[2], 0, 0);
  if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) { s.tri(i, i + 1, i + 2); s.tri(i, i + 2, i + 3); } else { s.tri(i, i + 2, i + 1); s.tri(i, i + 3, i + 2); }
}

function triangle(s: ChawlShell, p: number[][], n: number[]) {
  const [p0, p1, p2] = p;
  const cx = (p1[1] - p0[1]) * (p2[2] - p0[2]) - (p1[2] - p0[2]) * (p2[1] - p0[1]);
  const cy = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
  const cz = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
  const i = s.count;
  for (const [x, y, z] of p) s.vert(x, y, z, n[0], n[1], n[2], 0, 0);
  if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) s.tri(i, i + 1, i + 2); else s.tri(i, i + 2, i + 1);
}

/** A ring wall a→b with its outward normal and the facade texture u at a. */
interface Edge { ax: number; az: number; bx: number; bz: number; len: number; dx: number; dz: number; nx: number; nz: number; u: number; road: boolean }

/** The wall's point s m along it, o m out, at height y. */
const at = (e: Edge, s: number, y: number, o: number) => [e.ax + e.dx * s + e.nx * o, y, e.az + e.dz * s + e.nz * o];

/** Sign of the wall direction the pieces' +x runs along on this wall (+1: a→b). */
const lxSign = (e: Edge) => (e.nz * e.dx - e.nx * e.dz > 0 ? 1 : -1);

function wallEdges(ring: number[], u0: number, facesRoad: ChawlCtx['facesRoad']) {
  const n = ring.length / 2, out: Edge[] = [];
  let u = u0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    // Outward normal as builders.ts: winding alone misfires on bad footprints, so probe just outside the wall
    const flip = pointInPolygon((ax + bx) / 2 + dz * 0.08, (az + bz) / 2 - dx * 0.08, ring);
    const s = flip ? -1 : 1;
    out.push({ ax, az, bx, bz, len, dx, dz, nx: s * dz, nz: -s * dx, u, road: facesRoad(ax, az, bx, bz) });
    u += len;
  }
  return out;
}

// ---------------------------------------------------------------- palettes
const col = (hex: number) => new THREE.Color(hex);
const DOOR_COLORS = [0x2a4f8f, 0x2f6b46, 0x6a1f24, 0xc89a2b].map(col);
const RAIL_COLORS = [0x2f6b46, 0x2f55a0, 0x8a8d90].map(col);
const DRUM_COLORS = [0x2f5f9a, 0x1f1f22, 0x3b7a4f, 0xa8402a].map(col);
const SHED_COLORS = [0x8a8d90, 0x9a5a3a, 0x4a6b7a].map(col);
const POST_COLOR = col(0x5a3d26);
/** Terracotta; brightened a third because the roof texture it is drawn with darkens it (as builders.ts' compound walls). */
const TILE_COLOR = col(0x8c3a1f).multiplyScalar(1.5);

// ---------------------------------------------------------------- roof

/** Pitched tile roof over the footprint's oriented box: eave + slope per bay on both long sides, ridge, gables. */
function roof(base: ChawlKit, box: OrientedBox, h: number, color: THREE.Color) {
  const { ux, uz, vx, vz, u0, u1, v0, v1 } = box;
  const L = u1 - u0, half = (v1 - v0) / 2, n = Math.max(1, Math.round(L / BAY)), sx = L / n / BAY;
  const P = (a: number, b: number) => [a * ux + b * vx, a * uz + b * vz];
  const tile = { plaster: TILE_COLOR }, gable = { plaster: color.clone().multiplyScalar(1.5) };
  const sides: [number, number, number][] = [[v0, -vx, -vz], [v1, vx, vz]];
  for (let k = 0; k < n; k++) {
    const uc = u0 + ((k + 0.5) * L) / n;
    for (const [v, zx, zz] of sides) {
      const [x, z] = P(uc, v);
      base.add('roof_tile_eave', frame(x, h, z, zx, zz, sx), tile);
      base.add('roof_tile_slope', frame(x, h, z, zx, zz, sx, half, half), tile);
    }
    const [x, z] = P(uc, (v0 + v1) / 2);
    base.add('roof_tile_ridge', frame(x, h + 0.5 * half, z, vx, vz, sx), tile);
  }
  // Each end wall's triangle is two halves (the piece spans the edge to the ridge)
  for (const ue of [u0, u1]) {
    for (const [v, zx, zz] of sides) {
      const [x, z] = P(ue, v);
      base.add('roof_gable', frame(x, h, z, zx, zz, 1, half, half), gable);
    }
  }
}

// ---------------------------------------------------------------- verandahs and life

interface Bay { e: Edge; c: number; ok: boolean; stair: boolean; idx: number }

const STAIR_LEN = 4.16, GALLERY_D = 1.6, RAIL_H = 1.05;
/** Gallery chance for washing and tarps per bay (CHAWL-AREA.md). */
const LINE_P = 0.25, TARP_P = 0.08;

/**
 * Fills the kits and the collision shell for one chawl. `bd.h` must already be `chawlHeight(id)`; the hook in
 * builders.ts also gives chawls the old-building facade (style 1) and skips their chajjas, grilles, parapet, tanks
 * and hoardings.
 */
export function chawlBuilding(c: ChawlCtx) {
  const { bd, hi, shell } = c;
  const box = orientedBox(c.ring);
  if (!box) return;
  const r = rng(bd.id * 977 + 13);
  const floors = Math.max(2, Math.round(bd.h / FLOOR));
  roof(c.base, box, bd.h, c.color);

  // Which long side carries the galleries: the one facing a road, else the longer one
  const edges = wallEdges(c.ring, c.u0, c.facesRoad);
  const vMid = (box.v0 + box.v1) / 2;
  const sides: Edge[][] = [[], []];
  for (const e of edges) {
    if (e.len < BAY || Math.abs(e.dx * box.ux + e.dz * box.uz) < 0.98) continue;
    sides[(e.ax + e.bx) / 2 * box.vx + (e.az + e.bz) / 2 * box.vz > vMid ? 1 : 0].push(e);
  }
  const sum = (list: Edge[], f: (e: Edge) => boolean = () => true) => list.reduce((s, e) => s + (f(e) ? e.len : 0), 0);
  const road = [sum(sides[0], (e) => e.road), sum(sides[1], (e) => e.road)], total = [sum(sides[0]), sum(sides[1])];
  const g = road[0] !== road[1] ? (road[1] > road[0] ? 1 : 0) : total[0] !== total[1] ? (total[1] > total[0] ? 1 : 0) : r() < 0.5 ? 0 : 1;
  const front = sides[g], back = sides[1 - g];

  // Bays: one per 3 m, lined up with the facade texture's windows. The overhang must be clear of other buildings.
  const bays: Bay[] = [];
  for (const e of front) {
    let s = (((BAY / 2 - e.u) % BAY) + BAY) % BAY;
    if (s < BAY / 2 - 0.25) s += BAY;
    for (; s + BAY / 2 <= e.len + 0.25; s += BAY) {
      const ok = [-BAY / 2, 0, BAY / 2].every((d) => { const [x, , z] = at(e, s + d, 0, GALLERY_D); return c.clear(x, z); });
      bays.push({ e, c: s, ok, stair: false, idx: bays.length });
    }
  }
  if (bays.filter((b) => b.ok).length < 2) return;

  // One stair at a short end of the longest gallery wall: it climbs along the wall to the first-floor gallery
  const longest = front.reduce((a, b) => (b.len > a.len ? b : a));
  const run = bays.filter((b) => b.e === longest);
  const sg = lxSign(longest);
  let stair: { s: number } | null = null;
  if (run.length >= 4) {
    const two = sg > 0 ? run.slice(0, 2) : run.slice(-2);
    // The run ends on a bay edge, so the first-floor gallery starts exactly where the stair tops out
    const s = sg > 0 ? two[0].c - BAY / 2 + 2 * BAY - STAIR_LEN : two[1].c + BAY / 2 - 2 * BAY + STAIR_LEN;
    const free = two.every((b) => b.ok) && [0, STAIR_LEN / 2, STAIR_LEN].every((d) => [0.5, 1.2].every((o) => {
      const [x, , z] = at(longest, s + sg * d, 0, o);
      return c.ground(x, z) && c.clear(x, z);
    }));
    if (free) { for (const b of two) b.stair = true; stair = { s }; }
  }
  const has = (b: Bay | undefined, k: number) => !!b && b.ok && !(k === 1 && b.stair);
  const rail = RAIL_COLORS[Math.floor(r() * RAIL_COLORS.length)];
  const parity = r() < 0.5 ? 0 : 1;

  for (let i = 0; i < bays.length; i++) {
    const b = bays[i], e = b.e, d = lxSign(e);
    if (!b.ok) continue;
    const [wx, , wz] = at(e, b.c, 0, 0);
    const toward = (dir: number) => { const o = bays[i + dir]; return o && o.e === e ? o : undefined; };
    const plus = toward(1), minus = toward(-1), next = d > 0 ? plus : minus;
    for (let k = 1; k < floors; k++) {
      // The first-floor bays in front of the stair have no verandah: the stair lands where the next one starts
      if (k === 1 && b.stair) continue;
      const y = k * FLOOR;
      hi.add('chawl_gallery', frame(wx, y, wz, e.nx, e.nz, 1, FY), { metal_paint: rail });
      // The piece has its post on the -x side only: close the run on its +x end
      if (!has(next, k)) {
        const [px, , pz] = at(e, b.c + d * BAY / 2, 0, 1.5);
        hi.box(px - e.dx * 0.09, pz - e.dz * 0.09, px + e.dx * 0.09, pz + e.dz * 0.09, y, FLOOR, 0.18, POST_COLOR);
      }
      // Railing ends close the run, except onto the stair's landing
      const cap = (o: Bay | undefined) => !has(o, k) && !(k === 1 && o?.stair);
      gallerySolid(shell, e, b.c, y, cap(minus), cap(plus));
      for (const off of [-0.75, 0.75]) { const [sx, , sz] = at(e, b.c + off, 0, 0); c.spots.push(sx, sz, e.nx, e.nz, y); }
      if (r() < LINE_P) hi.add('clothesline', frame(wx, y, wz, e.nx, e.nz, 1, FY));
      if (k < floors - 1 && r() < TARP_P) hi.add('tarp', frame(wx, y, wz, e.nx, e.nz, 1, FY));
      // Doors in every other bay, shuttered windows in the rest, covering the texture's window (x ±0.6, y 0.8-2.4 above the floor)
      const [fx, , fz] = at(e, b.c, 0, 0.01);
      if ((b.idx + parity) % 2 === 0) {
        hi.add('chawl_door', frame(fx, y, fz, e.nx, e.nz, 1.2, 2.4 / 2.18), { metal_paint: DOOR_COLORS[Math.floor(r() * DOOR_COLORS.length)] });
      } else {
        const sy = 1.6 / 1.31; // the piece's window spans y 0.84-2.15
        hi.add('chawl_window', frame(fx, y + 0.8 - 0.84 * sy, fz, e.nx, e.nz, 1.05, sy), { metal_paint: DOOR_COLORS[Math.floor(r() * 2)] });
      }
    }
  }

  if (stair) {
    const e = longest, [ox, , oz] = at(e, stair.s, 0, 0);
    hi.add('chawl_stair', frame(ox, 0, oz, e.nx, e.nz, 1, FY));
    stairSolid(shell, e, stair.s, sg);
  }

  // Shed and drums at the ground floor of the gallery side, only where nothing is on a road or footpath
  const spare = bays.filter((b) => b.ok && !b.stair);
  let shed: Bay | null = null;
  if (spare.length && r() < 0.3) {
    const b = spare[Math.floor(r() * spare.length)];
    if ([-1.4, 0, 1.4].every((d) => { const [x, , z] = at(b.e, b.c + d, 0, 1.7); return c.ground(x, z) && c.clear(x, z); })) {
      const [x, , z] = at(b.e, b.c, 0, 0);
      hi.add('tin_shed', frame(x, 0, z, b.e.nx, b.e.nz), { metal_paint: SHED_COLORS[Math.floor(r() * SHED_COLORS.length)] });
      shed = b;
    }
  }
  const drums: number[][] = [];
  for (let tries = 0, want = 2 + Math.floor(r() * 3); drums.length < want && tries < 14 && front.length; tries++) {
    const e = front[Math.floor(r() * front.length)];
    const s = 1 + r() * Math.max(0, e.len - 2), o = 0.55 + r() * 0.5;
    if (shed && e === shed.e && Math.abs(s - shed.c) < BAY / 2 + 0.4 && o < 2.2) continue;
    if (stair && e === longest && o < 1.7 && s > Math.min(stair.s, stair.s + sg * STAIR_LEN) - 0.5 && s < Math.max(stair.s, stair.s + sg * STAIR_LEN) + 0.5) continue;
    const [x, , z] = at(e, s, 0, o);
    if (!c.ground(x, z) || !c.clear(x, z) || drums.some(([qx, qz]) => Math.hypot(qx - x, qz - z) < 0.8)) continue;
    drums.push([x, z]);
    const a = r() * Math.PI * 2;
    hi.add('water_drum', frame(x, 0, z, Math.sin(a), Math.cos(a)), { plastic: DRUM_COLORS[Math.floor(r() * DRUM_COLORS.length)] });
  }

  // Drain pipe stacks and dishes on the other long side, whose wall has no verandah in front
  if (back.length) {
    const be = back.reduce((a, b) => (b.len > a.len ? b : a));
    let s = (((0 - be.u) % BAY) + BAY) % BAY + BAY * Math.floor(r() * 2);
    for (; s < be.len - 0.3; s += BAY * (2 + Math.floor(r() * 2))) {
      if (s < 0.3) continue;
      const [x, , z] = at(be, s, 0, 0);
      for (let k = 0; k < floors; k++) hi.add('drain_pipe', frame(x, k * FLOOR, z, be.nx, be.nz, 1, FY));
    }
    for (let n = 1 + Math.floor(r() * 2); n > 0; n--) {
      const [x, , z] = at(be, 0.8 + r() * Math.max(0, be.len - 1.6), 0, 0);
      hi.add('dish', frame(x, (1 + Math.floor(r() * (floors - 1))) * FLOOR + 1.4 + r() * 0.8, z, be.nx, be.nz));
    }
  }
}

/** A bay's verandah as collision: walkable top, underside, front edge, and the 1 m railing (both faces); `capMinus`/`capPlus` close its ends (the wall's -d / +d side). */
function gallerySolid(s: ChawlShell, e: Edge, c: number, y: number, capMinus: boolean, capPlus: boolean) {
  const W = (a: number, yy: number, o: number) => at(e, c + a, yy, o);
  const h = BAY / 2, t = 0.12, D = GALLERY_D, n = [e.nx, 0, e.nz], m = [-e.nx, 0, -e.nz];
  quad(s, [W(-h, y, 0), W(h, y, 0), W(h, y, D), W(-h, y, D)], [0, 1, 0]);
  quad(s, [W(-h, y - t, 0), W(-h, y - t, D), W(h, y - t, D), W(h, y - t, 0)], [0, -1, 0]);
  quad(s, [W(-h, y - t, D), W(h, y - t, D), W(h, y, D), W(-h, y, D)], n);
  const o = D - 0.06;
  quad(s, [W(-h, y, o), W(h, y, o), W(h, y + RAIL_H, o), W(-h, y + RAIL_H, o)], n);
  quad(s, [W(h, y, o), W(-h, y, o), W(-h, y + RAIL_H, o), W(h, y + RAIL_H, o)], m);
  for (const [end, a] of [[capMinus, -h], [capPlus, h]] as const) {
    if (!end) continue;
    const out = [e.dx * Math.sign(a), 0, e.dz * Math.sign(a)]; // faces away from the bay
    quad(s, [W(a, y, 0), W(a, y, D), W(a, y + RAIL_H, D), W(a, y + RAIL_H, 0)], out);
    quad(s, [W(a, y, D), W(a, y, 0), W(a, y + RAIL_H, 0), W(a, y + RAIL_H, D)], [-out[0], 0, -out[2]]);
  }
}

/** The stair as a solid ramp (4.16 m along the wall from s, climbing to the first floor, 1 m out): you can walk up it. */
function stairSolid(s: ChawlShell, e: Edge, s0: number, sg: number) {
  const H = 3 * FY, L = STAIR_LEN, lx = [e.dx * sg, 0, e.dz * sg];
  const W = (a: number, y: number, o: number) => at(e, s0 + sg * a, y, o);
  const k = Math.hypot(H, L);
  quad(s, [W(0, 0, 0), W(L, H, 0), W(L, H, 1), W(0, 0, 1)], [(-lx[0] * H) / k, L / k, (-lx[2] * H) / k]);
  triangle(s, [W(0, 0, 1), W(L, 0, 1), W(L, H, 1)], [e.nx, 0, e.nz]);
  quad(s, [W(L, 0, 0), W(L, 0, 1), W(L, H, 1), W(L, H, 0)], lx);
}
