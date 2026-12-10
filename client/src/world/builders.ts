import * as THREE from 'three';
import type { ChunkData } from './mapTypes.ts';
import { FACADE_TILE_H, FACADE_TILE_W, ROAD_TEX_LENGTH, type Materials } from './materials.ts';
import { AD_COLS, AD_ROWS, SHOP_COLS, SHOP_HEIGHT, SHOP_ROWS } from './props.ts';
import { buildFootpaths, footpathMaterials } from './pavements.ts';
import { buildJunction, decodeJunction, zebraMaterial } from './junctions.ts';
import { PAVEMENT_HEIGHT, pavementWidth } from './RoadNetwork.ts';
import { HIDDEN_BUILDINGS } from './landmarks/registry.ts';
import { inAndheri, inChawlBelt } from './areas.ts';
import { chawlBuilding, chawlHeight, isChawl } from './chawls.ts';
import { KitSink, kitMaterial, kitReady } from './societyKit.ts';
import { addFootObstacles, buildClutter } from './streetClutter.ts';

/** Accumulates triangles for one merged mesh. */
class GeoBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  get count() {
    return this.pos.length / 3;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c?: THREE.Color) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    if (c) this.col.push(c.r, c.g, c.b);
    return this.count - 1;
  }

  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** A new builder holding both builders' triangles (both must have vertex colours, or neither). */
function concat(a: GeoBuilder, b: GeoBuilder) {
  const out = new GeoBuilder();
  out.pos = a.pos.concat(b.pos);
  out.nor = a.nor.concat(b.nor);
  out.uv = a.uv.concat(b.uv);
  out.col = a.col.concat(b.col);
  const base = a.count;
  out.idx = a.idx.concat(b.idx.map((i) => i + base));
  return out;
}

/** Triangle soup for a chunk's static physics collider. */
export class ColliderSoup {
  pos: number[] = [];
  idx: number[] = [];
  add(b: { pos: number[]; idx: number[] }, from = 0) {
    const base = this.pos.length / 3;
    for (let i = from * 3; i < b.pos.length; i++) this.pos.push(b.pos[i]);
    for (const i of b.idx) if (i >= from) this.idx.push(i - from + base);
  }
}

function hash01(n: number) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x45d9f3b) >>> 0;
  x ^= x >>> 16;
  // `^` yields a signed int; without >>> 0 half the ids hashed negative, which picked no colour
  // (black buildings) and forced the low-rise style.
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

// ---------------------------------------------------------------- polylines
/** Left/right edge points of a polyline offset by `offset` with a given width. */
function edges(p: number[], offset: number, width: number) {
  const n = p.length / 2;
  const L: number[] = [], R: number[] = [], dist: number[] = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1];
    if (i > 0) acc += Math.hypot(x - p[i * 2 - 2], z - p[i * 2 - 1]);
    dist.push(acc);
    // Normals of the segments before and after this point
    let nx = 0, nz = 0, px = 0, pz = 0;
    if (i > 0) {
      const dx = x - p[i * 2 - 2], dz = z - p[i * 2 - 1];
      const l = Math.hypot(dx, dz) || 1;
      px = -dz / l; pz = dx / l;
      nx += px; nz += pz;
    }
    if (i < n - 1) {
      const dx = p[i * 2 + 2] - x, dz = p[i * 2 + 3] - z;
      const l = Math.hypot(dx, dz) || 1;
      const qx = -dz / l, qz = dx / l;
      if (i === 0) { px = qx; pz = qz; }
      nx += qx; nz += qz;
    }
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl; nz /= nl;
    const miter = Math.min(2.5, 1 / Math.max(0.2, nx * px + nz * pz));
    const a = (offset + width / 2) * miter, b = (offset - width / 2) * miter;
    L.push(x + nx * a, z + nz * a);
    R.push(x + nx * b, z + nz * b);
  }
  return { L, R, dist };
}

function ribbon(b: GeoBuilder, p: number[], width: number, y: number, vLen: number, offset = 0) {
  if (p.length < 4) return;
  const { L, R, dist } = edges(p, offset, width);
  const start = b.count;
  for (let i = 0; i < dist.length; i++) {
    b.vert(L[i * 2], y, L[i * 2 + 1], 0, 1, 0, 0, dist[i] / vLen);
    b.vert(R[i * 2], y, R[i * 2 + 1], 0, 1, 0, 1, dist[i] / vLen);
  }
  for (let i = 0; i < dist.length - 1; i++) {
    const l0 = start + i * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
    b.tri(l0, l1, r0);
    b.tri(r0, l1, r1);
  }
}

/** Round patch under a road end so ribbons meeting at a junction or a bend don't leave notches. */
function roadCap(b: GeoBuilder, x: number, z: number, width: number, y: number, vLen: number) {
  const r = width / 2, n = width > 8 ? 14 : 10;
  const c = b.count;
  b.vert(x, y, z, 0, 1, 0, 0.5, 0);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    b.vert(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 0, 1, 0, 0.5 + Math.cos(a) * 0.5, (Math.sin(a) * r) / vLen);
  }
  for (let i = 0; i < n; i++) b.tri(c, c + 1 + ((i + 1) % n), c + 1 + i);
}

/** A raised strip (e.g. a platform built from a line): top surface plus both side walls. */
function raisedRibbon(b: GeoBuilder, p: number[], width: number, h: number) {
  if (p.length < 4) return;
  const { L, R, dist } = edges(p, 0, width);
  ribbon(b, p, width, h, 4);
  for (const [side, flip] of [[L, true], [R, false]] as const) {
    for (let i = 0; i < dist.length - 1; i++) {
      wallQuad(b, side[i * 2], side[i * 2 + 1], side[i * 2 + 2], side[i * 2 + 3], 0, h, flip, 0, 4, 4);
    }
  }
}

// ---------------------------------------------------------------- polygons
function signedArea(p: number[]) {
  let a = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1];
  }
  return a / 2;
}

function reversed(p: number[]) {
  const out: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i], p[i + 1]);
  return out;
}

const toV2 = (p: number[]) => {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < p.length; i += 2) out.push(new THREE.Vector2(p[i], p[i + 1]));
  return out;
};

/** Drops repeated / near-coincident consecutive points, which make earcut give up. */
function cleanRing(p: number[]) {
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 2) {
    const n = out.length;
    if (n && Math.hypot(p[i] - out[n - 2], p[i + 1] - out[n - 1]) < 0.02) continue;
    out.push(p[i], p[i + 1]);
  }
  if (out.length >= 4 && Math.hypot(out[0] - out[out.length - 2], out[1] - out[out.length - 1]) < 0.02) out.length -= 2;
  return out;
}

/** Horizontal polygon facing up. UVs are world metres / uvScale. */
function flatPolygon(b: GeoBuilder, outer: number[], holes: number[][] | undefined, y: number, uvScale: number, color?: THREE.Color) {
  const ring = cleanRing(outer);
  if (ring.length < 6) return;
  const contour = toV2(ring);
  const holeV = (holes ?? []).map(cleanRing).filter((h) => h.length >= 6).map(toV2);
  let faces: number[][] = [];
  try {
    faces = THREE.ShapeUtils.triangulateShape(contour, holeV);
  } catch {
    faces = [];
  }
  const all = contour.concat(...holeV);
  if (!faces.length) {
    // Earcut rejected the footprint (self-intersecting): fan from the centroid so the roof still exists.
    const c = new THREE.Vector2();
    for (const v of contour) c.add(v);
    c.divideScalar(contour.length);
    all.push(c);
    const ci = all.length - 1;
    for (let i = 0; i < contour.length; i++) faces.push([ci, i, (i + 1) % contour.length]);
  }
  const start = b.count;
  for (const v of all) b.vert(v.x, y, v.y, 0, 1, 0, v.x / uvScale, v.y / uvScale, color);
  for (const [a, c, d] of faces) {
    const A = all[a], B = all[c], C = all[d];
    const up = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y);
    if (up >= 0) b.tri(start + a, start + c, start + d);
    else b.tri(start + a, start + d, start + c);
  }
}

/**
 * Vertical quad from (ax,az) to (bx,bz), between y0 and y1. With a ring whose signed area is positive,
 * flip=false makes it face outward.
 */
function wallQuad(
  b: GeoBuilder, ax: number, az: number, bx: number, bz: number, y0: number, y1: number,
  flip: boolean, u0: number, uScale: number, vScale: number, color?: THREE.Color,
) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return;
  let nx = dz / len, nz = -dx / len;
  if (flip) { nx = -nx; nz = -nz; }
  const u1 = u0 + len / uScale;
  const i = b.count;
  b.vert(ax, y0, az, nx, 0, nz, u0, y0 / vScale, color);
  b.vert(bx, y0, bz, nx, 0, nz, u1, y0 / vScale, color);
  b.vert(bx, y1, bz, nx, 0, nz, u1, y1 / vScale, color);
  b.vert(ax, y1, az, nx, 0, nz, u0, y1 / vScale, color);
  if (!flip) { b.tri(i, i + 2, i + 1); b.tri(i, i + 3, i + 2); }
  else { b.tri(i, i + 1, i + 2); b.tri(i, i + 2, i + 3); }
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

function bbox(p: number[]) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
    z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
  }
  return { x0, z0, x1, z1 };
}

// ---------------------------------------------------------------- palettes
// Mumbai facades: whitewash, cream, faded pastels, monsoon-stained greys.
const WALL_COLORS = [
  0xf2efe6, 0xe9e2d0, 0xd9d4c7, 0xeadfc8, 0xc9c8c2, 0xe8d8b8, 0xd8c7a7, 0xbfc7c9,
  0xe6cfc4, 0xd2dbc6, 0xc7d4dc, 0xf0e2b6, 0xdcc3a2, 0xb5b0a6, 0xe0d6e8, 0xa9b8a4,
].map((c) => new THREE.Color(c));
const GLASS_COLORS = [0xd5e3ee, 0xc4d6dc, 0xe2e9ee, 0xb9cbd9, 0xd0dccd].map((c) => new THREE.Color(c));
/** Roof parapets: the old plain parapet material's colour, now as a vertex colour on the roof mesh. */
const PARAPET_COLOR = new THREE.Color(0xbdb6aa);
const ROOF_COLORS = [0xa29d93, 0x8f8a82, 0xb5aea2, 0x7d7a74, 0x9a8f7f, 0x6e7b86].map((c) => new THREE.Color(c));

const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);
const MINOR = new Set(['tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street', 'road']);
const FOOT = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'corridor', 'track']);

// ---------------------------------------------------------------- chunk
export interface BuiltChunk {
  group: THREE.Group;
  collider: { vertices: Float32Array; indices: Uint32Array } | null;
  /** True when the chunk's ground is a flat land square (collider uses a cheap box instead). */
  flatLand: boolean;
  /** Footprint lookup kept alive with the chunk so the crowd can keep off buildings. */
  buildings: BuildingIndex;
  /** Balconies you can climb onto: [x, z, nx, nz, floor y] per balcony, x/z the wall point under its middle. */
  balconies: number[];
  stats: { buildings: number; tris: number };
}

export interface BuildOptions {
  shadows: boolean;
  trees: boolean;
  /** Buildings whose roof you can stand on (the chawl terrace): their parapet gets a collider. */
  solidRoofs?: Set<number>;
  /** True near the suburban lines' own tracks (Railway.ts): the map's rails and platforms there make way. */
  railCorridor?: (x: number, z: number, r: number) => boolean;
  /**
   * The citywide road check (RoadNetwork.onCarriageway; `walk` adds the footpaths). A chunk's own road list
   * misses roads filed under its neighbours, so compound walls near a chunk border use this too.
   */
  onRoad?: (x: number, z: number, margin: number, walk: boolean) => boolean;
  /** True inside (or within `margin` of) a footprint in another loaded chunk (ChunkManager.insideBuilding). */
  insideBuilding?: (x: number, z: number, margin: number) => boolean;
}

/** A footprint reaching onto the tracks or platforms: a corner, an edge's middle or the centre within 9 m of a line. */
function overRailway(p: number[], near: (x: number, z: number, r: number) => boolean) {
  const n = p.length / 2;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    cx += p[i * 2]; cz += p[i * 2 + 1];
    if (near(p[i * 2], p[i * 2 + 1], 9) || near((p[i * 2] + p[j * 2]) / 2, (p[i * 2 + 1] + p[j * 2 + 1]) / 2, 9)) return true;
  }
  return near(cx / n, cz / n, 9);
}

/** The parts of a polyline whose segments keep clear of the corridor (`near` true for a segment's midpoint). */
function clearRuns(p: number[], near: (x: number, z: number) => boolean) {
  const runs: number[][] = [];
  let cur: number[] = [];
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (near((p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)) {
      if (cur.length >= 4) runs.push(cur);
      cur = [];
      continue;
    }
    if (!cur.length) cur.push(p[i], p[i + 1]);
    cur.push(p[i + 2], p[i + 3]);
  }
  if (cur.length >= 4) runs.push(cur);
  return runs;
}

export function buildChunk(data: ChunkData, size: number, cell: number, mats: Materials, opts: BuildOptions): BuiltChunk {
  const group = new THREE.Group();
  group.name = `chunk ${data.cx},${data.cz}`;
  const soup = new ColliderSoup();
  // Posts, trunks, tanks and clutter: one box each in the collider (SOLID-WORLD.md A), never drawn.
  const solids = new GeoBuilder();
  const ox = data.cx * size, oz = data.cz * size;
  let tris = 0;

  const addMesh = (geo: THREE.BufferGeometry | null, mat: THREE.Material, order = 0, cast = false, receive = true) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = order;
    m.castShadow = cast && opts.shadows;
    m.receiveShadow = receive && opts.shadows;
    m.matrixAutoUpdate = false;
    group.add(m);
    tris += (geo.index?.count ?? 0) / 3;
    return m;
  };

  // ---------------- terrain
  let flatLand = false;
  if (data.water === undefined) {
    flatLand = true;
    const b = new GeoBuilder();
    const i = b.count;
    b.vert(ox, 0, oz, 0, 1, 0, ox, oz);
    b.vert(ox + size, 0, oz, 0, 1, 0, ox + size, oz);
    b.vert(ox + size, 0, oz + size, 0, 1, 0, ox + size, oz + size);
    b.vert(ox, 0, oz + size, 0, 1, 0, ox, oz + size);
    b.tri(i, i + 2, i + 1);
    b.tri(i, i + 3, i + 2);
    addMesh(b.build(), mats.ground, 0);
  } else if (data.water !== 'all') {
    const V = size / cell + 1;
    const mask = data.water;
    const b = new GeoBuilder();
    for (let vz = 0; vz < V; vz++) {
      for (let vx = 0; vx < V; vx++) {
        const x = ox + vx * cell, z = oz + vz * cell;
        const wet = mask.charCodeAt(vz * V + vx) === 49;
        b.vert(x, wet ? -4 : 0, z, 0, 1, 0, x, z);
      }
    }
    for (let vz = 0; vz < V - 1; vz++) {
      for (let vx = 0; vx < V - 1; vx++) {
        const a = vz * V + vx, c = a + 1, d = a + V, e = d + 1;
        const w = (k: number) => mask.charCodeAt(k) === 49;
        if (w(a) && w(c) && w(d) && w(e)) continue;
        b.tri(a, d, c);
        b.tri(c, d, e);
      }
    }
    const geo = b.build();
    if (geo) {
      geo.computeVertexNormals();
      addMesh(geo, mats.ground, 0);
      soup.add(b);
    }
  }

  // ---------------- spatial helpers for placing props
  const bIndex = new BuildingIndex(data.buildings);
  const roadIndex = new SegmentIndex();
  const anyRoad = new SegmentIndex();
  for (const r of data.roads) {
    if (r.tu || FOOT.has(r.k)) continue;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      anyRoad.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w);
      if ((MAJOR.has(r.k) || MINOR.has(r.k)) && r.w >= 6) roadIndex.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w);
    }
  }
  for (const r of data.rails) for (let i = 0; i < r.p.length - 2; i += 2) anyRoad.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], 5);
  const blocked = (x: number, z: number, m: number) => bIndex.inside(x, z, m) || anyRoad.near(x, z, 0.6);
  // Kerbside props (lamp posts, tree pits) stand 0.5 m off their own carriageway, so `blocked` (road
  // surface + 0.6 m) rejected every one of them. Only a building or another road's surface rules a spot out.
  const kerbBlocked = (x: number, z: number, m: number) => bIndex.inside(x, z, m) || anyRoad.near(x, z, 0.1);
  const detail = new THREE.Group();
  detail.name = 'detail';
  group.add(detail);
  group.userData.detail = detail;
  // Small things drawn only within ~80 m (ChunkManager NEAR_DIST): kit balconies, chajjas, gates; street clutter.
  const near = new THREE.Group();
  near.name = 'near';
  group.add(near);
  group.userData.near = near;
  const tmp = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);

  // ---------------- green areas and park trees
  const green = new GeoBuilder(), pitch = new GeoBuilder(), sand = new GeoBuilder();
  const treePts: number[] = [...data.trees];
  for (const g of data.green) {
    const target = g.k === 'pitch' ? pitch : g.k === 'beach' ? sand : green;
    flatPolygon(target, signedArea(g.p) > 0 ? g.p : reversed(g.p), undefined, 0.02, 8);
    if (opts.trees && (g.k === 'park' || g.k === 'wood' || g.k === 'cemetery' || g.k === 'scrub')) {
      const bb = bbox(g.p);
      const area = Math.abs(signedArea(g.p));
      const n = Math.min(70, Math.floor(area / (g.k === 'wood' ? 110 : 300)));
      const r = rng(Math.floor(bb.x0 * 31 + bb.z0 * 17));
      for (let i = 0, tries = 0; i < n && tries < n * 4; tries++) {
        const x = bb.x0 + r() * (bb.x1 - bb.x0), z = bb.z0 + r() * (bb.z1 - bb.z0);
        if (pointInPolygon(x, z, g.p) && !blocked(x, z, 1.5)) { treePts.push(x, z); i++; }
      }
    }
  }
  addMesh(green.build(), mats.grass, 1);
  addMesh(pitch.build(), mats.pitch, 1);
  addMesh(sand.build(), mats.sand, 1);

  // ---------------- creeks / nallahs
  const creek = new GeoBuilder();
  for (const w of data.waterLines) ribbon(creek, w.p, w.w, 0.03, 20);
  addMesh(creek.build(), mats.creek, 1);

  // ---------------- roads, pavements, street lights and roadside trees
  const major = new GeoBuilder(), minor = new GeoBuilder(), plain = new GeoBuilder(), foot = new GeoBuilder();
  const walks = new GeoBuilder(), bridges = new GeoBuilder();
  // Raised footpaths with kerbs (SPRINT_STREETS §1): tops, and one kerb mesh (atlas: painted / plain).
  const fpTop = new GeoBuilder(), fpKerb = new GeoBuilder();
  const footFree = (x: number, z: number) => !bIndex.inside(x, z, 0.4) && !anyRoad.near(x, z, 0.15);
  let roadNo = 0;
  const lamps: THREE.Matrix4[] = [], glows: THREE.Matrix4[] = [];
  const rr = rng(data.cx * 92821 + data.cz * 68917);
  for (const r of data.roads) {
    if (r.tu) continue;
    const isMajor = MAJOR.has(r.k), isMinor = MINOR.has(r.k);
    const target = isMajor ? major : isMinor ? (r.w >= 6 ? minor : plain) : FOOT.has(r.k) ? foot : plain;
    const vLen = target === foot ? 4 : ROAD_TEX_LENGTH;
    ribbon(target, r.p, r.w, 0.04, vLen);
    if (r.p.length >= 4 && target !== foot) {
      roadCap(target, r.p[0], r.p[1], r.w, 0.04, vLen);
      roadCap(target, r.p[r.p.length - 2], r.p[r.p.length - 1], r.w, 0.04, vLen);
    }
    if (r.b) { ribbon(bridges, r.p, r.w, 0.04, vLen); continue; }
    // Tiny height steps keep overlapping corners of crossing footpaths from z-fighting.
    if ((isMajor || isMinor) && pavementWidth(r.w) > 0) {
      buildFootpaths({ top: fpTop, kerb: fpKerb }, r.p, r.w, isMajor, (roadNo++ % 3) * 0.003, footFree);
    }
    if (!(isMajor || isMinor) || r.w < 6) continue;
    const walkW = pavementWidth(r.w);
    // Walk along the road dropping lamps (alternating sides) and trees.
    const lampEvery = isMajor ? 28 : 36;
    let nextLamp = rr() * lampEvery, nextTree = rr() * 14, side = rr() < 0.5 ? 1 : -1, acc = 0;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len, nx = -dz, nz = dx;
      while (nextLamp < acc + len) {
        const t = nextLamp - acc;
        const off = r.w / 2 + 0.5;
        const x = ax + dx * t + nx * off * side, z = az + dz * t + nz * off * side;
        if (!kerbBlocked(x, z, 0.5)) {
          // Arm (+x local) points back over the road
          quat.setFromAxisAngle(UP, Math.atan2(nz * side, -nx * side));
          lamps.push(tmp.compose(new THREE.Vector3(x, footFree(x, z) ? PAVEMENT_HEIGHT : 0, z), quat, one).clone());
          glows.push(tmp.compose(new THREE.Vector3(x - nx * side * 2, 0.06, z - nz * side * 2), new THREE.Quaternion(), one).clone());
        }
        side = -side;
        nextLamp += lampEvery * (0.85 + rr() * 0.3);
      }
      while (opts.trees && walkW >= 2.2 && nextTree < acc + len) {
        const t = nextTree - acc;
        const s = rr() < 0.5 ? 1 : -1;
        // Tree pits sit at the kerb, leaving the middle of the footpath for walking.
        const off = r.w / 2 + 0.55;
        const x = ax + dx * t + nx * off * s, z = az + dz * t + nz * off * s;
        if (rr() < 0.55 && !kerbBlocked(x, z, 1.3)) treePts.push(x, z);
        nextTree += 11 + rr() * 16;
      }
      acc += len;
    }
  }
  // Junctions: one patch where the cut-back roads meet, kerb corners with footpaths round them, zebras.
  const jPatch = new GeoBuilder(), zebras = new GeoBuilder();
  for (const raw of data.junctions ?? []) buildJunction(decodeJunction(raw), jPatch, { top: fpTop, kerb: fpKerb }, zebras, footFree);
  addMesh(jPatch.build(), mats.roadPlain, 4);
  addMesh(zebras.build(), zebraMaterial(), 5);
  addMesh(walks.build(), mats.props.sidewalk, 1);
  const fm = footpathMaterials(mats.props.sidewalk);
  addMesh(fpTop.build(), fm.top, 1);
  addMesh(fpKerb.build(), fm.kerb, 1);
  soup.add(fpTop);
  soup.add(fpKerb);
  addMesh(foot.build(), mats.footway, 1);
  addMesh(plain.build(), mats.roadPlain, 2);
  addMesh(minor.build(), mats.roadMinor, 2);
  addMesh(major.build(), mats.roadMajor, 3);
  soup.add(bridges);

  // ---------------- railways (Indian broad gauge: 1.676 m)
  const ballast = new GeoBuilder(), rails = new GeoBuilder();
  const corridor = opts.railCorridor;
  for (const r of data.rails) {
    if (r.tu) continue;
    for (const p of corridor ? clearRuns(r.p, (x, z) => corridor(x, z, 9.5)) : [r.p]) {
      ribbon(ballast, p, 3.4, 0.03, 4);
      ribbon(rails, p, 0.09, 0.17, 10, 0.84);
      ribbon(rails, p, 0.09, 0.17, 10, -0.84);
    }
  }
  addMesh(ballast.build(), mats.ballast, 1);
  addMesh(rails.build(), mats.rail, 4);

  // ---------------- platforms
  const plat = new GeoBuilder();
  for (const p of data.platforms) {
    if (corridor) {
      // A platform the trains would run through (or one standing where the line's own station is) goes.
      let cx = 0, cz = 0, clash = false;
      for (let i = 0; i < p.p.length; i += 2) {
        cx += p.p[i]; cz += p.p[i + 1];
        if (corridor(p.p[i], p.p[i + 1], 6)) clash = true;
      }
      const n = p.p.length / 2;
      if (clash || corridor(cx / n, cz / n, 12)) continue;
    }
    if (p.closed) {
      const ring = signedArea(p.p) > 0 ? p.p : reversed(p.p);
      flatPolygon(plat, ring, undefined, 0.9, 2.5);
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        wallQuad(plat, ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1], 0, 0.9, false, 0, 4, 4);
      }
    } else {
      raisedRibbon(plat, p.p, 6, 0.9);
    }
  }
  addMesh(plat.build(), mats.platform, 0, true);
  soup.add(plat);

  // ---------------- buildings
  const walls = mats.facades.map(() => new GeoBuilder());
  // Sunshade ledges (chajjas) over each floor's windows: only drawn on nearby chunks (the detail group).
  const ledges = mats.facades.map(() => new GeoBuilder());
  const doors = new GeoBuilder(), grilles = new GeoBuilder();
  // Balconies' collision shell (slab and the three sides' outer faces), not drawn
  const balconyShell = new GeoBuilder(), balconies: number[] = [];
  const roofs = new GeoBuilder(), shops = new GeoBuilder(), parapets = new GeoBuilder(), parapetWalls = new GeoBuilder();
  const adBoards = new GeoBuilder(), adFrames = new GeoBuilder();
  const tanks: THREE.Matrix4[] = [];
  // Andheri pilot (ANDHERI-PILOT.md): housing societies get kit balconies/chajjas/gates (near), compounds and
  // roof cabins (detail). One kit mesh each; compound walls also go to the collider and to `compoundWalls`.
  const andheri = kitReady() && inAndheri((data.cx + 0.5) * size, (data.cz + 0.5) * size);
  // Chawl belt (CHAWL-AREA.md): old G+2..G+4 chawls get kit galleries, stairs and tiled roofs (chawls.ts).
  const chawlArea = kitReady() && inChawlBelt((data.cx + 0.5) * size, (data.cz + 0.5) * size);
  const kitBase = new KitSink(), kitHi = new KitSink(), chawlRoof = new KitSink();
  const compoundWalls: CompoundWall[] = [];
  // Compounds near a chunk border must also see the neighbours' roads and buildings (BuildOptions).
  const compoundRoad = (x: number, z: number, m: number, walk = false) => anyRoad.near(x, z, m, walk) || !!opts.onRoad?.(x, z, m, walk);
  const compoundInside = (x: number, z: number, m: number) => bIndex.inside(x, z, m) || !!opts.insideBuilding?.(x, z, m);
  for (const bd of data.buildings) {
    // A hand-built landmark stands here instead (landmarks/registry.ts).
    if (HIDDEN_BUILDINGS.has(bd.id)) continue;
    // Nothing stands on the suburban tracks or their platforms (a map station hall over the lines would swallow the trains).
    if (corridor && overRailway(bd.p, corridor)) continue;
    const r = hash01(bd.id);
    const society = andheri && isSociety(bd);
    const chawl = chawlArea && !society && !opts.solidRoofs?.has(bd.id) && isChawl(bd);
    // G+4 to G+7: 5-8 storeys of the facade texture.
    if (society) bd.h = (5 + Math.floor(hash01(bd.id * 7 + 3) * 4)) * FLOOR;
    if (chawl) bd.h = chawlHeight(bd.id);
    const tall = bd.h > 40;
    const style = chawl ? 1 : society ? 0 : bd.t === 'commercial' || bd.t === 'office' || (tall && r < 0.5) ? 2 : bd.h < 14 && r < 0.55 ? 1 : 0;
    const color = style === 2 ? GLASS_COLORS[Math.floor(r * 97) % GLASS_COLORS.length] : WALL_COLORS[Math.floor(r * 997) % WALL_COLORS.length];
    const roofColor = ROOF_COLORS[Math.floor(r * 53) % ROOF_COLORS.length];
    const wb = walls[style];
    const y0 = bd.mh ?? 0;
    const outer = signedArea(bd.p) > 0 ? bd.p : reversed(bd.p);
    const rings = [outer, ...(bd.hl ?? []).map((h) => (signedArea(h) < 0 ? h : reversed(h)))];
    const canShop = y0 === 0 && bd.h > 6.5 && style !== 2;
    let u = Math.floor(r * 8) * (FACADE_TILE_W / 8);
    const u0 = u;
    // One entrance per plastered building with its ground floor at street level: on the longest wall that
    // isn't a row of shops, preferring one that faces a road.
    let doorAt = -1;
    if (style !== 2 && y0 === 0 && bd.h > 3.2) {
      let best = 0;
      const n = outer.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const len = Math.hypot(outer[j * 2] - outer[i * 2], outer[j * 2 + 1] - outer[i * 2 + 1]);
        const road = roadIndex.facesRoad(outer[i * 2], outer[i * 2 + 1], outer[j * 2], outer[j * 2 + 1]);
        if (len < 3.2 || (canShop && road && len > 3.5)) continue;
        const score = len + (road ? 100 : 0);
        if (score > best) { best = score; doorAt = i; }
      }
    }
    rings.forEach((ring, ri) => {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        // Winding alone misfires on self-intersecting OSM footprints: probe just outside this wall
        // and flip it if the probe lands inside the building (or outside the courtyard, for holes).
        const px = (ax + bx) / 2 + ((bz - az) / len) * 0.08, pz = (az + bz) / 2 - ((bx - ax) / len) * 0.08;
        const flip = ri === 0 ? pointInPolygon(px, pz, ring) : !pointInPolygon(px, pz, ring);
        const shop = canShop && ri === 0 && len > 3.5 && roadIndex.facesRoad(ax, az, bx, bz);
        if (shop) {
          if (flip) shopBays(shops, bx, bz, ax, az, len, (bd.id % 9973) * 31 + i);
          else shopBays(shops, ax, az, bx, bz, len, (bd.id % 9973) * 31 + i);
          wallQuad(wb, ax, az, bx, bz, SHOP_HEIGHT, bd.h, flip, u / FACADE_TILE_W, FACADE_TILE_W, FACADE_TILE_H, color);
        } else if (ri === 0 && i === doorAt) {
          entrance(wb, doors, ax, az, bx, bz, len, u, bd.h, flip, color, bd.id);
        } else {
          wallQuad(wb, ax, az, bx, bz, y0, bd.h, flip, u / FACADE_TILE_W, FACADE_TILE_W, FACADE_TILE_H, color);
        }
        if (society && ri === 0 && len > 2.5 && (i === doorAt || roadIndex.facesRoad(ax, az, bx, bz))) {
          // A society's street sides: kit chajjas per window, balconies on the entrance wall (near tier)
          societyWall(kitHi, balconyShell, balconies, ax, az, bx, bz, len, u, shop ? SHOP_HEIGHT : y0, bd.h, flip, color, bd.id * 131 + i, i === doorAt);
        } else if (!chawl && style !== 2 && ri === 0 && len > 2.5) {
          // Chajjas over the windows of each floor (plastered buildings, outer walls)
          const lo = shop ? SHOP_HEIGHT : y0;
          for (let y = Math.ceil((lo - 2.7) / FLOOR) * FLOOR + 2.7; y < bd.h - 0.5; y += FLOOR) {
            // (the door's own canopy stands in for the ground-floor one)
            if (y > lo + 1.5 && !(i === doorAt && y < FLOOR)) ledge(ledges[style], ax, az, bx, bz, flip, y, style === 1 ? 0.35 : 0.45, color);
          }
          // (a society's back walls keep the plain ledges only: its balconies are kit pieces)
          if (!society) bayExtras(ledges[style], grilles, balconyShell, balconies, ax, az, bx, bz, len, u, lo, bd.h, flip, style, color, bd.id * 131 + i);
        }
        u += len;
      }
    });
    flatPolygon(roofs, outer, rings.slice(1), bd.h, 6, roofColor);
    if (chawl) {
      chawlBuilding({
        bd, ring: outer, u0, color, base: chawlRoof, hi: kitHi, shell: balconyShell, spots: balconies,
        facesRoad: (ax, az, bx, bz) => roadIndex.facesRoad(ax, az, bx, bz),
        clear: (x, z) => !compoundInside(x, z, 0.3),
        ground: (x, z) => !compoundRoad(x, z, 0, true) && !compoundInside(x, z, 0.15),
      });
    }
    if (society) {
      societyCompound(kitBase, kitHi, balconyShell, compoundWalls, opts.trees ? treePts : null, outer, bd.id, bd.h, color, roadIndex, compoundRoad, compoundInside);
    }
    const area = Math.abs(signedArea(outer));
    // Roof parapet (outside and inside faces)
    if (bd.h > 5 && area > 40 && !chawl) {
      const n = outer.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = outer[i * 2], az = outer[i * 2 + 1], bx = outer[j * 2], bz = outer[j * 2 + 1];
        wallQuad(parapets, ax, az, bx, bz, bd.h, bd.h + 0.9, false, 0, 4, 4, PARAPET_COLOR);
        wallQuad(parapets, ax, az, bx, bz, bd.h, bd.h + 0.9, true, 0, 4, 4, PARAPET_COLOR);
        // Without this you could walk straight off the terrace during the rooftop chapters.
        if (opts.solidRoofs?.has(bd.id)) wallQuad(parapetWalls, ax, az, bx, bz, bd.h, bd.h + 1.6, false, 0, 4, 4);
      }
    }
    // Rooftop water tanks: the classic Mumbai skyline detail.
    const bb = bbox(outer);
    if (bd.h > 7 && area > 60 && r > 0.35 && !chawl) {
      const rt = rng(bd.id);
      const count = 1 + Math.floor(rt() * Math.min(3, area / 150));
      for (let k = 0, tries = 0; k < count && tries < 10; tries++) {
        const x = bb.x0 + 1.5 + rt() * Math.max(0, bb.x1 - bb.x0 - 3);
        const z = bb.z0 + 1.5 + rt() * Math.max(0, bb.z1 - bb.z0 - 3);
        if (!pointInPolygon(x, z, outer)) continue;
        const s = 0.8 + rt() * 0.5;
        tanks.push(tmp.compose(new THREE.Vector3(x, bd.h + 0.7 * s, z), quat.identity(), new THREE.Vector3(s, s, s)).clone());
        hull(solids, x, z, 0, 1, TANK_R * s, TANK_R * s, TANK_H * s, bd.h);
        k++;
      }
    }
    // Rooftop hoardings on some mid-rise buildings
    if (bd.h > 9 && bd.h < 45 && area > 150 && r > 0.93 && !chawl) {
      const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2;
      if (pointInPolygon(cx, cz, outer)) hoarding(adBoards, adFrames, solids, outer, cx, cz, bd.h, Math.floor(r * 1e6));
    }
  }
  // Draw calls: near chunks draw walls and chajjas as one mesh (in `detail`); far chunks draw the walls alone
  // (`far`, hidden by ChunkManager while `detail` shows). The walls' few hundred triangles are stored twice.
  const far: THREE.Object3D[] = [];
  group.userData.far = far;
  for (let s = 0; s < walls.length; s++) {
    const wm = addMesh(walls[s].build(), mats.facades[s], 0, true);
    soup.add(walls[s]);
    if (!ledges[s].idx.length) continue;
    if (wm) far.push(wm);
    const nm = addMesh(concat(walls[s], ledges[s]).build(), mats.facades[s], 0, true);
    if (nm) detail.add(nm);
  }
  soup.add(balconyShell);
  // Kit: compound walls and roof cabins to the detail distance (solid, shadowed); balconies, chajjas and gates near.
  // Compound walls and roof cabins ride in the roof mesh (vertex-coloured too): no extra draw call.
  const kitInto = (sink: KitSink, gb: GeoBuilder) => {
    if (!sink.expand()) return;
    const { pos: p, nor, col } = sink, base = gb.count;
    for (let i = 0; i < p.length; i += 3) {
      gb.vert(p[i], p[i + 1], p[i + 2], nor[i], nor[i + 1], nor[i + 2], (p[i] + p[i + 2]) / 4, p[i + 1] / 4);
      gb.col.push(col[i], col[i + 1], col[i + 2]);
    }
    for (const i of sink.idx) gb.idx.push(base + i);
  };
  kitInto(kitBase, roofs);
  // Chawl tile roofs: their own roof-material mesh, without shadows or a collider (the flat roof under them
  // already collides). Shadowed and in the soup they cost about as much again as drawing them (CHAWL-AREA.md).
  const chawlRoofs = new GeoBuilder();
  kitInto(chawlRoof, chawlRoofs);
  addMesh(chawlRoofs.build(), mats.roof);
  // The near kit is built only while the chunk is near (ChunkManager), and dropped again after: memory.
  if (kitHi.size) {
    group.userData.nearKit = () => {
      const m = new THREE.Mesh(kitHi.build()!, kitMaterial);
      kitHi.pos = [];
      kitHi.idx = [];
      m.matrixAutoUpdate = false;
      m.receiveShadow = opts.shadows;
      return m;
    };
  }
  const gm = addMesh(grilles.build(), mats.grille);
  if (gm) detail.add(gm);
  addMesh(doors.build(), mats.door, 0, true);
  soup.add(doors);
  addMesh(shops.build(), mats.props.shop, 0, true);
  soup.add(shops);
  // Parapets share the roof mesh (one draw call); only the roofs themselves go to the collider.
  addMesh(concat(roofs, parapets).build(), mats.roof, 0, true);
  soup.add(roofs);
  soup.add(parapetWalls);
  const adMesh = addMesh(adBoards.build(), mats.props.ads, 0, true);
  const adFrameMesh = addMesh(adFrames.build(), mats.props.hoardingFrame, 0, true);
  for (const m of [adMesh, adFrameMesh]) if (m) detail.add(m);

  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], cast: boolean) => {
    if (!list.length) return null;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.castShadow = cast && opts.shadows;
    inst.receiveShadow = opts.shadows;
    inst.computeBoundingSphere();
    detail.add(inst);
    return inst;
  };
  instanced(TANK_GEO, mats.tank, tanks, true);
  instanced(mats.props.lamp.frame, mats.props.lamp.frameMat, lamps, true);
  if (lamps.length) {
    const lampGeo = mats.props.lamp.frame;
    if (!lampGeo.boundingBox) lampGeo.computeBoundingBox();
    const top = lampGeo.boundingBox!.max.y;
    for (const m of lamps) post(solids, m.elements[12], m.elements[14], 0.1, top, m.elements[13]);
  }
  instanced(mats.props.lamp.head, mats.props.lamp.headMat, lamps, false);
  const glowMesh = instanced(mats.props.glow.geo, mats.props.glow.mat, glows, false);
  if (glowMesh) glowMesh.renderOrder = 5;

  // ---------------- trees
  if (opts.trees && treePts.length) {
    const count = treePts.length / 2;
    const trunks = new THREE.InstancedMesh(mats.props.tree.wood, mats.props.tree.woodMat, count);
    const crowns = new THREE.InstancedMesh(mats.props.tree.leaves, mats.props.tree.leafMat, count);
    const r = rng(data.cx * 7919 + data.cz * 104729);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const s = 0.75 + r() * 0.7;
      tmp.compose(
        new THREE.Vector3(treePts[i * 2], 0, treePts[i * 2 + 1]),
        quat.setFromAxisAngle(UP, r() * 6.28),
        new THREE.Vector3(s, s * (0.85 + r() * 0.35), s),
      );
      trunks.setMatrixAt(i, tmp);
      post(solids, treePts[i * 2], treePts[i * 2 + 1], 0.25, 2.5);
      crowns.setMatrixAt(i, tmp);
      crowns.setColorAt(i, c.setHSL(0.22 + r() * 0.1, 0.35 + r() * 0.25, 0.42 + r() * 0.2));
    }
    for (const m of [trunks, crowns]) {
      m.castShadow = opts.shadows;
      m.receiveShadow = opts.shadows;
      m.computeBoundingSphere();
      detail.add(m);
    }
  }

  // ---------------- station name boards
  for (const s of data.stations) {
    // Suburban stations have their own boards on the platforms now (Railway.ts).
    if (s.k === 'rail' && corridor?.(s.x, s.z, 120)) continue;
    group.add(stationSign(s.n, s.k, s.x, s.z));
  }

  // Andheri street clutter and posters (streetClutter.ts, Sonnet's part): along footpaths and on compound walls.
  if (inAndheri((data.cx + 0.5) * size, (data.cz + 0.5) * size)) buildClutter({ data, size, near, footFree, kerbBlocked, walls: compoundWalls, solid: (cx, cz, fx, fz, hw, hl, h) => hull(solids, cx, cz, fx, fz, hw, hl, h) });
  soup.add(solids);
  // Trunks and lamp posts on a footpath go on the crowd's obstacle map too (Crowd steers round them); the map
  // entries leave with the chunk (near's onUnload).
  if (!(globalThis as any).__noTreeObs) {
  const onFootpath = (x: number, z: number) => compoundRoad(x, z, 0, true) && !compoundRoad(x, z, 0);
  const posts: { x: number; z: number; r: number }[] = [];
  if (opts.trees) for (let i = 0; i < treePts.length; i += 2) if (onFootpath(treePts[i], treePts[i + 1])) posts.push({ x: treePts[i], z: treePts[i + 1], r: 0.35 });
  for (const m of lamps) if (onFootpath(m.elements[12], m.elements[14])) posts.push({ x: m.elements[12], z: m.elements[14], r: 0.2 });
  if (posts.length) addFootObstacles(near, posts);
  }
  // The walk bot (dev/walkBot.ts) probes compound walls and checks cars against them.
  group.userData.compoundWalls = compoundWalls;

  return {
    group,
    collider: soup.idx.length ? { vertices: new Float32Array(soup.pos), indices: new Uint32Array(soup.idx) } : null,
    flatLand,
    buildings: bIndex,
    balconies,
    stats: { buildings: data.buildings.length, tris },
  };
}

/** Storey height of the facade texture (FACADE_TILE_H / 8 floors); floors start at y = 0. */
const FLOOR = FACADE_TILE_H / 8;
/** A spot on the facade texture that is plain wall (left edge of a bay, upper part of a floor). */
const WALL_U = 0.006, WALL_V = 0.985;

/** Outward normal of a wall a→b, the same convention as wallQuad. */
function wallNormal(ax: number, az: number, bx: number, bz: number, flip: boolean) {
  const len = Math.hypot(bx - ax, bz - az);
  const s = flip ? -1 : 1;
  return [(s * (bz - az)) / len, (-s * (bx - ax)) / len];
}

/** A quad (corners in order round its edge) facing along n, with the plain wall texture. */
function slab(b: GeoBuilder, p: number[][], n: number[], color?: THREE.Color, uv?: number[][]) {
  const [p0, p1, p2] = p;
  const cx = (p1[1] - p0[1]) * (p2[2] - p0[2]) - (p1[2] - p0[2]) * (p2[1] - p0[1]);
  const cy = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
  const cz = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
  const i = b.count;
  p.forEach(([x, y, z], k) => b.vert(x, y, z, n[0], n[1], n[2], uv ? uv[k][0] : WALL_U, uv ? uv[k][1] : WALL_V, color));
  // Counter-clockwise seen from the side n points to (three's front face)
  if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) { b.tri(i, i + 1, i + 2); b.tri(i, i + 2, i + 3); }
  else { b.tri(i, i + 2, i + 1); b.tri(i, i + 3, i + 2); }
}

/** A thin concrete ledge sticking out `depth` m from the wall a→b at height y (top face, front, underside). */
function ledge(b: GeoBuilder, ax: number, az: number, bx: number, bz: number, flip: boolean, y: number, depth: number, color: THREE.Color) {
  const [nx, nz] = wallNormal(ax, az, bx, bz, flip);
  const ox = nx * depth, oz = nz * depth, t = 0.09;
  slab(b, [[ax, y, az], [bx, y, bz], [bx + ox, y, bz + oz], [ax + ox, y, az + oz]], [0, 1, 0], color);
  slab(b, [[ax + ox, y - t, az + oz], [bx + ox, y - t, bz + oz], [bx + ox, y, bz + oz], [ax + ox, y, az + oz]], [nx, 0, nz], color);
  slab(b, [[ax, y - t, az], [ax + ox, y - t, az + oz], [bx + ox, y - t, bz + oz], [bx, y - t, bz]], [0, -1, 0], color);
}

/** Balcony half-width along the wall and depth out from it. */
const BALCONY_W = 1.3, BALCONY_D = 1.1;

/**
 * Where a player with feet at (x, y, z) facing `yaw` climbs to from `spots` (BuiltChunk.balconies):
 * facing the wall under a balcony 1.5-3.7 m up, onto it; standing on a balcony facing out, over its
 * front rail. Returns the path for the feet, [over the rail, end], or null.
 */
export function balconyClimb(spots: number[], x: number, y: number, z: number, yaw: number): THREE.Vector3[] | null {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  let best: THREE.Vector3[] | null = null, bestY = Infinity;
  for (let i = 0; i < spots.length; i += 5) {
    const px = spots[i], pz = spots[i + 1], nx = spots[i + 2], nz = spots[i + 3], fy = spots[i + 4];
    const rx = x - px, rz = z - pz;
    // Along the wall (either way: the balcony is symmetric) and out from it
    const s = -rx * nz + rz * nx, o = rx * nx + rz * nz;
    if (Math.abs(s) > BALCONY_W - 0.15 || o < -0.1 || o > BALCONY_D + 0.9) continue;
    const sc = Math.max(-BALCONY_W + 0.45, Math.min(BALCONY_W - 0.45, s));
    const at = (oo: number, yy: number) => new THREE.Vector3(px - nz * sc + nx * oo, yy, pz + nx * sc + nz * oo);
    const out = fx * nx + fz * nz, dy = fy - y;
    if (out < -0.3 && dy > 1.5 && dy < 3.7 && fy < bestY) {
      bestY = fy;
      best = [at(BALCONY_D + 0.4, fy + 1.15), at(BALCONY_D / 2, fy + 0.02)];
    } else if (out > 0.5 && Math.abs(dy) < 0.3 && o < BALCONY_D) {
      // Over the rail and clear of the balcony below, then down
      return [at(o, fy + 1.15), at(BALCONY_D + 0.55, fy + 1.15)];
    }
  }
  return best;
}

const GRILLE_COLORS = [0x2f4a3a, 0xd6d6ce, 0x6b3b2a, 0x55585c, 0x2f4660].map((c) => new THREE.Color(c));

/**
 * Balconies (whole columns of bays, plain blocks only; a parapet or a railing) and box grilles (single windows) on the wall a→b
 * above `lo`, lined up with the facade texture's windows: 3 m bays from u at a, a window centred in each.
 */
function bayExtras(lb: GeoBuilder, gb: GeoBuilder, shell: GeoBuilder, spots: number[], ax: number, az: number, bx: number, bz: number, len: number, u: number, lo: number, h: number, flip: boolean, style: number, color: THREE.Color, seed: number) {
  const [nx, nz] = wallNormal(ax, az, bx, bz, flip);
  const dx = (bx - ax) / len, dz = (bz - az) / len;
  // A point s m along the wall, o m out from it; N is a direction in the same frame
  const at = (s: number, y: number, o: number) => [ax + dx * s + nx * o, y, az + dz * s + nz * o];
  const N = (ds: number, dn: number) => [dx * ds + nx * dn, 0, dz * ds + nz * dn];
  const rr = rng(seed);
  const gc = GRILLE_COLORS[Math.floor(rr() * GRILLE_COLORS.length)];
  const hw = (style === 1 ? 0.6 : 0.96) + 0.08, top = style === 1 ? 2.44 : 2.6;
  const first = Math.max(FLOOR, Math.ceil((lo - 0.7) / FLOOR) * FLOOR);
  const UP = [0, 1, 0], DOWN = [0, -1, 0], SOLID = [[0.02, 0.5], [0.02, 0.5], [0.02, 0.5], [0.02, 0.5]];
  // A grille panel from (s0,o0) to (s1,o1) between heights y0 and y1, bars running up
  const bars = (s0: number, o0: number, s1: number, o1: number, y0: number, y1: number, n: number[]) => {
    const w = Math.hypot(s1 - s0, o1 - o0) / 0.5, t = (y1 - y0) / 0.5;
    slab(gb, [at(s0, y0, o0), at(s1, y0, o1), at(s1, y1, o1), at(s0, y1, o0)], n, gc, [[0, 0], [w, 0], [w, t], [0, t]]);
  };
  // A wall face from (s0,o0) to (s1,o1), plain plaster
  const face = (s0: number, o0: number, s1: number, o1: number, y0: number, y1: number, n: number[]) =>
    slab(lb, [at(s0, y0, o0), at(s1, y0, o1), at(s1, y1, o1), at(s0, y1, o0)], n, color);
  const cap = (b: GeoBuilder, s0: number, o0: number, s1: number, o1: number, y: number, n: number[], c: THREE.Color, uv?: number[][]) =>
    slab(b, [at(s0, y, o0), at(s1, y, o0), at(s1, y, o1), at(s0, y, o1)], n, c, uv);
  for (let c = Math.ceil((u - 1.5) / 3) * 3 + 1.5 - u; c < len; c += 3) {
    const balcony = style === 0 && rr() < 0.12 && c >= 1.3 && c + 1.3 <= len;
    // Half the balcony columns have a steel railing instead of a solid parapet
    const rail = balcony && rr() < 0.5;
    if (!balcony && (c < hw || c + hw > len)) continue;
    for (let base = first; base + top + 0.2 < h; base += FLOOR) {
      if (balcony) {
        // Floor slab 1.1 m deep, then a 1 m parapet 0.1 m thick round its three open sides
        const W = BALCONY_W, D = BALCONY_D, t = 0.1, y0 = base + 0.03, y1 = base + 1.1;
        const [px, , pz] = at(c - W, 0, 0), [qx, , qz] = at(c + W, 0, 0);
        ledge(lb, px, pz, qx, qz, flip, base + 0.12, D, color);
        ledge(shell, px, pz, qx, qz, flip, base + 0.12, D, color);
        const [mx, , mz] = at(c, 0, 0);
        spots.push(mx, mz, nx, nz, base + 0.12);
        // (a solid parapet's top, so the railings stop you just the same)
        for (const [s0, o0, s1, o1] of [[c - W, D, c + W, D], [c - W, 0, c - W, D], [c + W, 0, c + W, D]]) {
          slab(shell, [at(s0, base + 0.12, o0), at(s1, base + 0.12, o1), at(s1, base + 1.12, o1), at(s0, base + 1.12, o0)], N(o1 === o0 ? 0 : s0 < c ? -1 : 1, o1 === o0 ? 1 : 0));
        }
        if (rail) {
          // Bars 1 m tall round the three open sides, under a 5 cm handrail
          const r0 = base + 0.12, r1 = r0 + 1, hr = 0.05;
          bars(c - W, D, c + W, D, r0, r1, N(0, 1));
          bars(c - W, 0, c - W, D, r0, r1, N(-1, 0));
          bars(c + W, 0, c + W, D, r0, r1, N(1, 0));
          cap(gb, c - W, D - hr, c + W, D, r1, UP, gc, SOLID);
          cap(gb, c - W, 0, c - W + hr, D - hr, r1, UP, gc, SOLID);
          cap(gb, c + W - hr, 0, c + W, D - hr, r1, UP, gc, SOLID);
          continue;
        }
        face(c - W, D, c + W, D, y0, y1, N(0, 1));
        face(c - W + t, D - t, c + W - t, D - t, y0, y1, N(0, -1));
        face(c - W, 0, c - W, D, y0, y1, N(-1, 0));
        face(c - W + t, 0, c - W + t, D - t, y0, y1, N(1, 0));
        face(c + W, 0, c + W, D, y0, y1, N(1, 0));
        face(c + W - t, 0, c + W - t, D - t, y0, y1, N(-1, 0));
        cap(lb, c - W, D - t, c + W, D, y1, UP, color);
        cap(lb, c - W, 0, c - W + t, D - t, y1, UP, color);
        cap(lb, c + W - t, 0, c + W, D - t, y1, UP, color);
      } else if (rr() < 0.3) {
        // Box grille 0.25 m deep round the window, solid top and bottom
        const G = 0.25, y0 = base + 0.72, y1 = base + top;
        bars(c - hw, G, c + hw, G, y0, y1, N(0, 1));
        bars(c - hw, 0, c - hw, G, y0, y1, N(-1, 0));
        bars(c + hw, 0, c + hw, G, y0, y1, N(1, 0));
        cap(gb, c - hw, 0, c + hw, G, y1, UP, gc, SOLID);
        cap(gb, c - hw, 0, c + hw, G, y0, DOWN, gc, SOLID);
      }
    }
  }
}

// ---------------------------------------------------------------- Andheri housing societies (ANDHERI-PILOT.md)

/** A straight run of compound wall, world metres; (nx, nz) points out, away from the building. */
export interface CompoundWall { ax: number; az: number; bx: number; bz: number; h: number; nx: number; nz: number }

const NOT_SOCIETY = new Set(['commercial', 'office', 'industrial', 'retail', 'school', 'hospital', 'train_station', 'transportation', 'warehouse', 'religious', 'temple', 'mosque', 'church']);
/** A society block: plain residential footprint of 120-1500 m², at ground level, not a tower. */
function isSociety(bd: ChunkData['buildings'][number]) {
  if (bd.mh || bd.hl?.length || bd.h >= 26 || NOT_SOCIETY.has(bd.t ?? '')) return false;
  const a = Math.abs(signedArea(bd.p));
  return a >= 120 && a <= 1500;
}

const BALCONIES = ['balcony_open', 'balcony_enclosed', 'balcony_parapet'];
const CURTAIN_COLORS = [0xb8463c, 0xd9b45a, 0x4f7aa0, 0x7a9a5a, 0xc9c2b4, 0x8a4f7a].map((c) => new THREE.Color(c));
const GATE_COLORS = [new THREE.Color(0.1, 0.3, 0.28), new THREE.Color(0.08, 0.1, 0.22), new THREE.Color(0.32, 0.1, 0.08), new THREE.Color(0.12, 0.12, 0.12)];
const BOARD_COLORS = [0x1d4f91, 0x7a1f1f, 0xe8e2d0, 0x1f5a3a].map((c) => new THREE.Color(c));
const KIT_ONE = new THREE.Vector3(1, 1, 1), KIT_UP = new THREE.Vector3(0, 1, 0);
/** Height of the procedural compound wall (the kit's wall_2m is 1.92 m). */
const COMPOUND_H = 1.9;
const COMPOUND_PLASTER = new THREE.Color(0.7, 0.64, 0.55);

const SCOOTER_COLORS = [0xe8e6e0, 0x1a1a1c, 0x9b1b1e, 0x1f3f7a, 0x7d8085, 0x5a1a2a].map((c) => new THREE.Color(c));
const CAR_COLORS = [0xeeeeea, 0xa9adb2, 0x18191b, 0x6a1820, 0x24406e].map((c) => new THREE.Color(c));
const TAIL_RED = new THREE.Color(0.55, 0.04, 0.04);

/**
 * An invisible solid box for the collider (parked vehicles, posts, tanks, clutter): centre (cx, cz), facing
 * (fx, fz), half sizes, height `h` above its base `y0`. 10 triangles.
 */
function hull(shell: GeoBuilder, cx: number, cz: number, fx: number, fz: number, hw: number, hl: number, h: number, y0 = 0, top = true) {
  const sx = fz, sz = -fx;
  const c = (a: number, b: number, y: number) => [cx + sx * a * hw + fx * b * hl, y0 + y, cz + sz * a * hw + fz * b * hl];
  for (const [a0, b0, a1, b1, n] of [[-1, 1, 1, 1, [fx, 0, fz]], [1, -1, -1, -1, [-fx, 0, -fz]], [1, 1, 1, -1, [sx, 0, sz]], [-1, -1, -1, 1, [-sx, 0, -sz]]] as [number, number, number, number, number[]][]) {
    slab(shell, [c(a0, b0, 0), c(a1, b1, 0), c(a1, b1, h), c(a0, b0, h)], n);
  }
  if (top) slab(shell, [c(-1, -1, h), c(1, -1, h), c(1, 1, h), c(-1, 1, h)], [0, 1, 0]);
}

/**
 * A round post (trunk, lamp post, hoarding leg) for the collider: an open three-sided prism whose faces stand
 * `r` from the centre, from `y0` up `h`. 6 triangles; nobody stands on top of these.
 */
function post(shell: GeoBuilder, x: number, z: number, r: number, h: number, y0 = 0) {
  const R = 2 * r; // circumradius of a triangle with inradius r
  const p = [0, 1, 2].map((k) => [x + R * Math.cos(k * 2.0944), z + R * Math.sin(k * 2.0944)]);
  for (let k = 0; k < 3; k++) {
    const [ax, az] = p[k], [bx, bz] = p[(k + 1) % 3];
    const mx = (ax + bx) / 2 - x, mz = (az + bz) / 2 - z, l = Math.hypot(mx, mz);
    slab(shell, [[ax, y0, az], [bx, y0, bz], [bx, y0 + h, bz], [ax, y0 + h, az]], [mx / l, 0, mz / l]);
  }
}

/** World transform for a kit piece at (x, y, z) whose +z faces (nx, nz). */
function kitAt(x: number, y: number, z: number, nx: number, nz: number) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(KIT_UP, Math.atan2(nx, nz)), KIT_ONE);
}

/**
 * A society's street-side wall a→b: a kit chajja over every window, and on its entrance wall one
 * balcony stack, lined up with the facade texture's 3 m bays like bayExtras. Balconies stay climbable
 * (collision shell and `spots`, as bayExtras).
 */
function societyWall(hi: KitSink, shell: GeoBuilder, spots: number[], ax: number, az: number, bx: number, bz: number, len: number, u: number, lo: number, h: number, flip: boolean, color: THREE.Color, seed: number, front: boolean) {
  const [nx, nz] = wallNormal(ax, az, bx, bz, flip);
  const dx = (bx - ax) / len, dz = (bz - az) / len;
  const at = (s: number, y: number, o: number) => [ax + dx * s + nx * o, y, az + dz * s + nz * o];
  const N = (ds: number, dn: number) => [dx * ds + nx * dn, 0, dz * ds + nz * dn];
  const rr = rng(seed);
  const metal = GRILLE_COLORS[Math.floor(rr() * GRILLE_COLORS.length)];
  const first = Math.max(FLOOR, Math.ceil((lo - 0.7) / FLOOR) * FLOOR);
  const W = BALCONY_W, D = BALCONY_D;
  let stacks = 0;
  for (let c = Math.ceil((u - 1.5) / 3) * 3 + 1.5 - u; c < len; c += 3) {
    const balcony = front && stacks < 1 && c >= 1.4 && c + 1.4 <= len && rr() < 0.4;
    if (balcony) stacks++;
    const piece = BALCONIES[Math.floor(rr() * BALCONIES.length)];
    if (!balcony && (c < 1.15 || c + 1.15 > len)) continue;
    const [wx, , wz] = at(c, 0, 0);
    for (let base = first; base + 2.8 < h; base += FLOOR) {
      if (!balcony) {
        // Kit chajja: top at y 0, mounted just above the window head (2.6 m above the floor).
        hi.add('chajja_2m', kitAt(wx, base + 2.7, wz, nx, nz));
        continue;
      }
      const y = base + 0.12;
      hi.add(piece, kitAt(wx, y, wz, nx, nz), { plaster: color, metal_paint: metal, plastic: CURTAIN_COLORS[Math.floor(rr() * CURTAIN_COLORS.length)] });
      // Climbable, and solid like bayExtras' balconies: slab plus the three open sides 1 m up.
      const [px, , pz] = at(c - W, 0, 0), [qx, , qz] = at(c + W, 0, 0);
      ledge(shell, px, pz, qx, qz, flip, y, D, color);
      spots.push(wx, wz, nx, nz, y);
      for (const [s0, o0, s1, o1] of [[c - W, D, c + W, D], [c - W, 0, c - W, D], [c + W, 0, c + W, D]]) {
        slab(shell, [at(s0, y, o0), at(s1, y, o1), at(s1, y + 1, o1), at(s0, y + 1, o0)], N(o1 === o0 ? 0 : s0 < c ? -1 : 1, o1 === o0 ? 1 : 0));
      }
    }
  }
}

/**
 * A society's compound: a plastered wall round the footprint's oriented bounding box, 2-4 m out, broken
 * wherever it would reach a road or another building; on the side facing a road, a sliding gate between two
 * lamp pillars, a watchman cabin inside and a name board on the wall. Plus a roof cabin and a yard tree.
 */
function societyCompound(base: KitSink, hi: KitSink, shell: GeoBuilder, out: CompoundWall[], trees: number[] | null, ring: number[], id: number, h: number, color: THREE.Color, roads: SegmentIndex, onRoad: (x: number, z: number, margin: number, walk?: boolean) => boolean, inside: (x: number, z: number, margin: number) => boolean) {
  const rr = rng(id * 977 + 5);
  const n = ring.length / 2;
  // Orientation from the longest edge
  let ux = 1, uz = 0, best = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ex = ring[j * 2] - ring[i * 2], ez = ring[j * 2 + 1] - ring[i * 2 + 1], l = Math.hypot(ex, ez);
    if (l > best) { best = l; ux = ex / l; uz = ez / l; }
  }
  const vx = -uz, vz = ux;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const a = ring[i * 2] * ux + ring[i * 2 + 1] * uz, b = ring[i * 2] * vx + ring[i * 2 + 1] * vz;
    u0 = Math.min(u0, a); u1 = Math.max(u1, a); v0 = Math.min(v0, b); v1 = Math.max(v1, b);
  }
  const P = (a: number, b: number) => [a * ux + b * vx, a * uz + b * vz];
  const [cx, cz] = P((u0 + u1) / 2, (v0 + v1) / 2);

  // Roof cabin (lift/stair head) near the middle of the roof, if the roof is big enough there.
  const inRoof = (x: number, z: number) => pointInPolygon(x, z, ring);
  if ([[0, 0], [1.9, 1.9], [-1.9, 1.9], [1.9, -1.9], [-1.9, -1.9]].every(([a, b]) => inRoof(cx + a * ux + b * vx, cz + a * uz + b * vz))) {
    base.add('roof_cabin', kitAt(cx, h, cz, vx, vz), { plaster: color, metal_paint: GATE_COLORS[3] });
  }

  const d = 2 + rr() * 2;
  u0 -= d; u1 += d; v0 -= d; v1 += d;
  const corners = [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
  // (plaster tone; brightened because the roof texture it is drawn with darkens it)
  const wallColor = COMPOUND_PLASTER.clone().lerp(color, 0.35).multiplyScalar(1.35);
  // Gate side: the edge that faces a road (longest if several), else the one whose middle is nearest a road.
  const edges = corners.map((A, e) => {
    const B = corners[(e + 1) % 4], len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
    let enx = (B[1] - A[1]) / len, enz = -(B[0] - A[0]) / len;
    if (enx * (mx - cx) + enz * (mz - cz) < 0) { enx = -enx; enz = -enz; }
    const near = [3, 6, 10, 16].find((r) => onRoad(mx + enx * r, mz + enz * r, 0)) ?? 99;
    return { A, B, len, nx: enx, nz: enz, score: roads.facesRoad(A[0], A[1], B[0], B[1]) ? 1000 + len : -near };
  });
  const gateEdge = edges.reduce((b, e) => (e.score > b.score ? e : b), edges[0]);
  // Wall stops 1.5 m short of a carriageway and 0.3 m behind its footpath (walkers use the whole width, Crowd
  // walkOffset), and at other buildings.
  const free = (x: number, z: number) => !onRoad(x, z, 1.5) && !onRoad(x, z, 0.3, true) && !inside(x, z, 0.4);
  const STEP = 0.5, GATE_HALF = 2.6;
  const parked: number[] = [];

  for (const e of edges) {
    const tx = (e.B[0] - e.A[0]) / e.len, tz = (e.B[1] - e.A[1]) / e.len;
    const pt = (s: number) => [e.A[0] + tx * s, e.A[1] + tz * s];
    const steps = Math.floor(e.len / STEP);
    const ok: boolean[] = [];
    for (let k = 0; k <= steps; k++) { const [x, z] = pt(k * STEP); ok.push(free(x, z)); }
    const okAt = (s: number) => ok[Math.max(0, Math.min(steps, Math.round(s / STEP)))];
    // Gate: as near the middle as the ground allows
    let gate = -1;
    if (e === gateEdge && e.len > 2 * GATE_HALF + 2) {
      for (let off = 0; off < e.len / 2 - GATE_HALF - 0.5 && gate < 0; off += 1) {
        for (const g of [e.len / 2 + off, e.len / 2 - off]) {
          let clear = true;
          for (let s = g - GATE_HALF; s <= g + GATE_HALF; s += STEP) if (!okAt(s)) { clear = false; break; }
          if (clear) { gate = g; break; }
        }
      }
    }
    // Wall runs: stretches of free samples, minus the gate opening
    let start = -1;
    for (let k = 0; k <= steps + 1; k++) {
      const s = k * STEP;
      const on = k <= steps && ok[k] && !(gate >= 0 && Math.abs(s - gate) < GATE_HALF);
      if (on && start < 0) start = s;
      if (!on && start >= 0) {
        const end = Math.min(e.len, s - STEP);
        if (end - start >= 1) {
          const [ax, az] = pt(start), [bx, bz] = pt(end);
          base.box(ax, az, bx, bz, 0, COMPOUND_H, 0.2, wallColor);
          out.push({ ax, az, bx, bz, h: COMPOUND_H, nx: e.nx, nz: e.nz });
        }
        start = -1;
      }
    }
    if (gate < 0) continue;
    const [gx, gz] = pt(gate);
    hi.add('gate', kitAt(gx, 0, gz, e.nx, e.nz), { metal_paint: GATE_COLORS[Math.floor(rr() * 3)] });
    for (const s of [gate - 2.33, gate + 2.33]) { const [x, z] = pt(s); hi.add('pillar', kitAt(x, 0, z, e.nx, e.nz), { plaster: wallColor }); }
    // Watchman cabin just inside, beside the gate; name board on the wall on the other side.
    const side = rr() < 0.5 ? 1 : -1;
    const [wx, wz] = pt(gate + side * 3.9);
    if (okAt(gate + side * 3.9) && !inside(wx - e.nx * 1.6, wz - e.nz * 1.6, 1)) {
      hi.add('watchman_cabin', kitAt(wx - e.nx * 1.6, 0, wz - e.nz * 1.6, e.nx, e.nz), { plaster: color, plastic: BOARD_COLORS[2], metal_paint: GATE_COLORS[3] });
    }
    if (okAt(gate - side * 4) && okAt(gate - side * 5)) {
      const [bx, bz] = pt(gate - side * 4.5);
      hi.add('name_board', kitAt(bx + e.nx * 0.1, 1.1, bz + e.nz * 0.1, e.nx, e.nz), { plastic: BOARD_COLORS[Math.floor(rr() * BOARD_COLORS.length)] });
    }
    // Parked inside along the gate wall, away from the cabin: 1-2 scooters nose to the wall, sometimes a car.
    // Solid (collider hull in `shell`); each spot is kept off the building, the roads and the wall run.
    const spot = (s: number, o: number) => { const [x, z] = pt(s); return [x - e.nx * o, z - e.nz * o]; };
    const yard = (s: number, o: number) => {
      const [x, z] = spot(s, o);
      return s > 0.4 && s < e.len - 0.4 && okAt(s) && !inside(x, z, 0.3);
    };
    const scooters = 1 + Math.floor(rr() * 2);
    let s = gate - side * 3.4;
    for (let k = 0; k < scooters; k++, s -= side * 0.9) {
      if (!yard(s, 0.4) || !yard(s, 2.1)) break;
      const [x, z] = spot(s, 1.25);
      hi.add('parked_scooter', kitAt(x, 0, z, e.nx, e.nz), { metal_paint: SCOOTER_COLORS[Math.floor(rr() * SCOOTER_COLORS.length)], plastic: TAIL_RED });
      hull(shell, x, z, e.nx, e.nz, 0.32, 0.9, 1.1);
      parked.push(x, z);
    }
    s -= side * 2.6;
    if (rr() < 0.4 && [s - 2.1, s, s + 2.1].every((q) => yard(q, 0.5) && yard(q, 2.1))) {
      const [x, z] = spot(s, 1.3), tx = (e.B[0] - e.A[0]) / e.len, tz = (e.B[1] - e.A[1]) / e.len;
      hi.add('parked_car', kitAt(x, 0, z, tx * side, tz * side), { metal_paint: CAR_COLORS[Math.floor(rr() * CAR_COLORS.length)], plastic: TAIL_RED });
      hull(shell, x, z, tx, tz, 0.8, 2.1, 1.5);
      parked.push(x, z);
    }
  }

  // One tree in the yard, clear of the building and the walls.
  if (trees) {
    for (let k = 0; k < 6; k++) {
      const [x, z] = P(u0 + 1.5 + rr() * (u1 - u0 - 3), v0 + 1.5 + rr() * (v1 - v0 - 3));
      const clear = parked.every((v, i) => i % 2 || Math.hypot(v - x, parked[i + 1] - z) > 3);
      if (clear && !inside(x, z, 2.2) && free(x, z)) { trees.push(x, z); break; }
    }
  }
}

const DOOR_COLORS = [0x3d2a1e, 0x1f4a4f, 0x5a2324, 0x50555a, 0x2d3b2a].map((c) => new THREE.Color(c));

/**
 * The wall a→b with a door cut into it: the wall around the opening, the opening's sides and top set
 * back 0.3 m, a two-leaf door at the back, and a concrete canopy over it. Centred on a window bay,
 * so the facade's windows line up around it.
 */
function entrance(wb: GeoBuilder, doors: GeoBuilder, ax: number, az: number, bx: number, bz: number, len: number, u: number, h: number, flip: boolean, color: THREE.Color, id: number) {
  // (as wide as a ground-floor window plus its frame, so none of the painted window shows beside it)
  const bay = FACADE_TILE_W / 8, hw = 0.98, top = 2.62, back = 0.3;
  // Middle of the bay nearest the wall's middle (u counts metres along the facade texture)
  let sc = Math.round((u + len / 2 - bay / 2) / bay) * bay + bay / 2 - u;
  sc = Math.max(hw + 0.3, Math.min(len - hw - 0.3, sc));
  const tx = (bx - ax) / len, tz = (bz - az) / len;
  const at = (s: number) => [ax + tx * s, az + tz * s];
  const [l0x, l0z] = at(sc - hw), [l1x, l1z] = at(sc + hw);
  const U = (s: number) => (u + s) / FACADE_TILE_W;
  wallQuad(wb, ax, az, l0x, l0z, 0, h, flip, U(0), FACADE_TILE_W, FACADE_TILE_H, color);
  wallQuad(wb, l1x, l1z, bx, bz, 0, h, flip, U(sc + hw), FACADE_TILE_W, FACADE_TILE_H, color);
  wallQuad(wb, l0x, l0z, l1x, l1z, top, h, flip, U(sc - hw), FACADE_TILE_W, FACADE_TILE_H, color);
  const [nx, nz] = wallNormal(ax, az, bx, bz, flip);
  const bx0 = -nx * back, bz0 = -nz * back;
  const shade = color.clone().multiplyScalar(0.8);
  // Sides of the opening (facing into it) and its top (facing down), then the door at the back
  slab(wb, [[l0x, 0, l0z], [l0x + bx0, 0, l0z + bz0], [l0x + bx0, top, l0z + bz0], [l0x, top, l0z]], [tx, 0, tz], shade);
  slab(wb, [[l1x + bx0, 0, l1z + bz0], [l1x, 0, l1z], [l1x, top, l1z], [l1x + bx0, top, l1z + bz0]], [-tx, 0, -tz], shade);
  slab(wb, [[l0x, top, l0z], [l0x + bx0, top, l0z + bz0], [l1x + bx0, top, l1z + bz0], [l1x, top, l1z]], [0, -1, 0], shade);
  const dc = DOOR_COLORS[id % DOOR_COLORS.length];
  const door = (s0: number, s1: number, y0: number, y1: number, off: number, c: THREE.Color) => {
    const [x0, z0] = at(s0), [x1, z1] = at(s1);
    const ox = bx0 + nx * off, oz = bz0 + nz * off;
    slab(doors, [[x0 + ox, y0, z0 + oz], [x1 + ox, y0, z1 + oz], [x1 + ox, y1, z1 + oz], [x0 + ox, y1, z0 + oz]], [nx, 0, nz], c);
  };
  door(sc - hw, sc + hw, 0, top, 0, dc);
  door(sc - 0.025, sc + 0.025, 0.05, top - 0.05, 0.01, dc.clone().multiplyScalar(0.45));
  door(sc - hw + 0.12, sc - 0.12, 1.5, 2.3, 0.01, dc.clone().multiplyScalar(1.5));
  door(sc + 0.12, sc + hw - 0.12, 1.5, 2.3, 0.01, dc.clone().multiplyScalar(1.5));
  // Canopy over the door
  const [c0x, c0z] = at(Math.max(0, sc - hw - 0.4)), [c1x, c1z] = at(Math.min(len, sc + hw + 0.4));
  ledge(wb, c0x, c0z, c1x, c1z, flip, top + 0.3, 0.9, color);
}

const TANK_R = 0.75, TANK_H = 1.4;
const TANK_GEO = new THREE.CylinderGeometry(TANK_R, TANK_R, TANK_H, 10);

/** Ground-floor shop bays (~5 m wide) along one wall, each a random cell of the shopfront atlas. */
function shopBays(b: GeoBuilder, ax: number, az: number, bx: number, bz: number, len: number, seed: number) {
  const n = Math.max(1, Math.round(len / 5));
  const dx = (bx - ax) / n, dz = (bz - az) / n;
  // Outward normal for a positive-area ring, same convention as wallQuad
  const NX = (bz - az) / len, NZ = -(bx - ax) / len;
  const r = rng(seed);
  for (let k = 0; k < n; k++) {
    const cell = Math.floor(r() * SHOP_COLS * SHOP_ROWS);
    const cu = cell % SHOP_COLS, cv = Math.floor(cell / SHOP_COLS);
    const u0 = cu / SHOP_COLS + 0.004, u1 = (cu + 1) / SHOP_COLS - 0.004;
    const v1 = 1 - cv / SHOP_ROWS - 0.004, v0 = 1 - (cv + 1) / SHOP_ROWS + 0.004;
    const x0 = ax + dx * k, z0 = az + dz * k, x1 = x0 + dx, z1 = z0 + dz;
    const i = b.count;
    b.vert(x0, 0, z0, NX, 0, NZ, u1, v0);
    b.vert(x1, 0, z1, NX, 0, NZ, u0, v0);
    b.vert(x1, SHOP_HEIGHT, z1, NX, 0, NZ, u0, v1);
    b.vert(x0, SHOP_HEIGHT, z0, NX, 0, NZ, u1, v1);
    b.tri(i, i + 2, i + 1);
    b.tri(i, i + 3, i + 2);
  }
}

/** A billboard on two posts, aligned with the building's longest edge. */
function hoarding(board: GeoBuilder, frame: GeoBuilder, solid: GeoBuilder, ring: number[], cx: number, cz: number, h: number, seed: number) {
  let best = 0, dir = [1, 0];
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = ring[j * 2] - ring[i * 2], dz = ring[j * 2 + 1] - ring[i * 2 + 1];
    const l = Math.hypot(dx, dz);
    if (l > best) { best = l; dir = [dx / l, dz / l]; }
  }
  const w = Math.min(12, Math.max(6, best * 0.8)), H = w * 0.36;
  const cell = seed % (AD_COLS * AD_ROWS);
  const cu = cell % AD_COLS, cv = Math.floor(cell / AD_COLS);
  const u0 = cu / AD_COLS, u1 = (cu + 1) / AD_COLS, v1 = 1 - cv / AD_ROWS, v0 = 1 - (cv + 1) / AD_ROWS;
  const hx = (dir[0] * w) / 2, hz = (dir[1] * w) / 2;
  const yb = h + 2.2, yt = yb + H;
  const nx = dir[1], nz = -dir[0];
  for (const side of [1, -1]) {
    // Each face: U runs towards the right of someone looking at it.
    const ax = cx - hx * side, az = cz - hz * side, bx = cx + hx * side, bz = cz + hz * side;
    const i = board.count;
    board.vert(ax, yb, az, nx * side, 0, nz * side, u1, v0);
    board.vert(bx, yb, bz, nx * side, 0, nz * side, u0, v0);
    board.vert(bx, yt, bz, nx * side, 0, nz * side, u0, v1);
    board.vert(ax, yt, az, nx * side, 0, nz * side, u1, v1);
    board.tri(i, i + 2, i + 1);
    board.tri(i, i + 3, i + 2);
  }
  // Posts
  for (const f of [-0.35, 0.35]) {
    const px = cx + hx * 2 * f, pz = cz + hz * 2 * f;
    const s = 0.12;
    wallQuad(frame, px - s, pz - s, px + s, pz - s, h, yb + 0.2, true, 0, 4, 4);
    wallQuad(frame, px + s, pz - s, px + s, pz + s, h, yb + 0.2, true, 0, 4, 4);
    wallQuad(frame, px + s, pz + s, px - s, pz + s, h, yb + 0.2, true, 0, 4, 4);
    wallQuad(frame, px - s, pz + s, px - s, pz - s, h, yb + 0.2, true, 0, 4, 4);
    post(solid, px, pz, s, yb + 0.2 - h, h);
  }
}

/** Grid index of building footprints for "is this point inside a building?" checks. */
export class BuildingIndex {
  private cells = new Map<string, number[][]>();
  private static S = 25;
  constructor(buildings: ChunkData['buildings']) {
    const S = BuildingIndex.S;
    for (const b of buildings) {
      const bb = bbox(b.p);
      for (let x = Math.floor(bb.x0 / S); x <= Math.floor(bb.x1 / S); x++) {
        for (let z = Math.floor(bb.z0 / S); z <= Math.floor(bb.z1 / S); z++) {
          const k = `${x},${z}`;
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, (list = []));
          list.push(b.p);
        }
      }
    }
  }
  /** True if (x,z) is inside, or within `margin` metres of, a building. */
  inside(x: number, z: number, margin = 0) {
    const S = BuildingIndex.S;
    const probes = margin > 0 ? [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]] : [[0, 0]];
    for (const [ox, oz] of probes) {
      const list = this.cells.get(`${Math.floor((x + ox) / S)},${Math.floor((z + oz) / S)}`);
      if (list) for (const p of list) if (pointInPolygon(x + ox, z + oz, p)) return true;
    }
    return false;
  }
}

/** Grid index of road centreline segments, used to find building walls that face a road. */
class SegmentIndex {
  private cells = new Map<string, number[][]>();
  private static S = 30;
  add(ax: number, az: number, bx: number, bz: number, w: number) {
    const S = SegmentIndex.S;
    const seg = [ax, az, bx, bz, w];
    const x0 = Math.floor((Math.min(ax, bx) - 15) / S), x1 = Math.floor((Math.max(ax, bx) + 15) / S);
    const z0 = Math.floor((Math.min(az, bz) - 15) / S), z1 = Math.floor((Math.max(az, bz) + 15) / S);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const k = `${x},${z}`;
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(seg);
      }
    }
  }
  /** True when (x,z) lies on a road surface (within half its width plus margin); with `walk`, its footpaths count too. */
  near(x: number, z: number, margin: number, walk = false) {
    const list = this.cells.get(`${Math.floor(x / SegmentIndex.S)},${Math.floor(z / SegmentIndex.S)}`);
    if (!list) return false;
    for (const [sx, sz, tx, tz, w] of list) {
      const dx = tx - sx, dz = tz - sz;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - sx) * dx + (z - sz) * dz) / l2));
      if (Math.hypot(x - (sx + dx * t), z - (sz + dz * t)) < w / 2 + (walk ? pavementWidth(w) : 0) + margin) return true;
    }
    return false;
  }

  /** A wall faces a road when its midpoint is near a roughly parallel road. */
  facesRoad(ax: number, az: number, bx: number, bz: number) {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const len = Math.hypot(bx - ax, bz - az);
    const ex = (bx - ax) / len, ez = (bz - az) / len;
    const list = this.cells.get(`${Math.floor(mx / SegmentIndex.S)},${Math.floor(mz / SegmentIndex.S)}`);
    if (!list) return false;
    for (const [sx, sz, tx, tz, w] of list) {
      const dx = tx - sx, dz = tz - sz;
      const l2 = dx * dx + dz * dz;
      if (l2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((mx - sx) * dx + (mz - sz) * dz) / l2));
      const d = Math.hypot(mx - (sx + dx * t), mz - (sz + dz * t));
      if (d > w / 2 + 12 || d < w / 2) continue;
      const l = Math.sqrt(l2);
      if (Math.abs((dx / l) * ex + (dz / l) * ez) > 0.8) return true;
    }
    return false;
  }
}

function stationSign(name: string, kind: string, x: number, z: number) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Indian Railways station board: yellow with black text
  ctx.fillStyle = kind === 'rail' ? '#f4c430' : kind === 'metro' ? '#1d70b8' : '#7b2d8e';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 120);
  ctx.fillStyle = kind === 'rail' ? '#111' : '#fff';
  ctx.font = '800 60px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.toUpperCase(), 256, 68, 480);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sprite.position.set(x, 16, z);
  sprite.scale.set(24, 6, 1);
  sprite.renderOrder = 10;
  return sprite;
}
