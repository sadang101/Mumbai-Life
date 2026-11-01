import * as THREE from 'three';
import type { ChunkData } from './mapTypes.ts';
import { FACADE_TILE_H, FACADE_TILE_W, ROAD_TEX_LENGTH, type Materials } from './materials.ts';
import { AD_COLS, AD_ROWS, SHOP_COLS, SHOP_HEIGHT, SHOP_ROWS } from './props.ts';
import { buildFootpaths, footpathMaterials } from './pavements.ts';
import { PAVEMENT_HEIGHT, pavementWidth } from './RoadNetwork.ts';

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

/** Triangle soup for a chunk's static physics collider. */
export class ColliderSoup {
  pos: number[] = [];
  idx: number[] = [];
  add(b: GeoBuilder, from = 0) {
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
  stats: { buildings: number; tris: number };
}

export interface BuildOptions {
  shadows: boolean;
  trees: boolean;
}

export function buildChunk(data: ChunkData, size: number, cell: number, mats: Materials, opts: BuildOptions): BuiltChunk {
  const group = new THREE.Group();
  group.name = `chunk ${data.cx},${data.cz}`;
  const soup = new ColliderSoup();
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
  const detail = new THREE.Group();
  detail.name = 'detail';
  group.add(detail);
  group.userData.detail = detail;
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
  // Raised footpaths with kerbs (SPRINT_STREETS §1): tops, painted kerbs (main roads), plain kerbs.
  const fpTop = new GeoBuilder(), fpPaint = new GeoBuilder(), fpPlain = new GeoBuilder();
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
      buildFootpaths({ top: fpTop, kerbPainted: fpPaint, kerbPlain: fpPlain }, r.p, r.w, isMajor, (roadNo++ % 3) * 0.003, footFree);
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
        if (!blocked(x, z, 0.8)) {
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
        if (rr() < 0.55 && !blocked(x, z, 2.5)) treePts.push(x, z);
        nextTree += 11 + rr() * 16;
      }
      acc += len;
    }
  }
  addMesh(walks.build(), mats.props.sidewalk, 1);
  const fm = footpathMaterials(mats.props.sidewalk);
  addMesh(fpTop.build(), fm.top, 1);
  addMesh(fpPaint.build(), fm.painted, 1);
  addMesh(fpPlain.build(), fm.plain, 1);
  soup.add(fpTop);
  soup.add(fpPaint);
  soup.add(fpPlain);
  addMesh(foot.build(), mats.footway, 1);
  addMesh(plain.build(), mats.roadPlain, 2);
  addMesh(minor.build(), mats.roadMinor, 2);
  addMesh(major.build(), mats.roadMajor, 3);
  soup.add(bridges);

  // ---------------- railways (Indian broad gauge: 1.676 m)
  const ballast = new GeoBuilder(), rails = new GeoBuilder();
  for (const r of data.rails) {
    if (r.tu) continue;
    ribbon(ballast, r.p, 3.4, 0.03, 4);
    ribbon(rails, r.p, 0.09, 0.17, 10, 0.84);
    ribbon(rails, r.p, 0.09, 0.17, 10, -0.84);
  }
  addMesh(ballast.build(), mats.ballast, 1);
  addMesh(rails.build(), mats.rail, 4);

  // ---------------- platforms
  const plat = new GeoBuilder();
  for (const p of data.platforms) {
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
  const roofs = new GeoBuilder(), shops = new GeoBuilder(), parapets = new GeoBuilder();
  const adBoards = new GeoBuilder(), adFrames = new GeoBuilder();
  const tanks: THREE.Matrix4[] = [];
  for (const bd of data.buildings) {
    const r = hash01(bd.id);
    const tall = bd.h > 40;
    const style = bd.t === 'commercial' || bd.t === 'office' || (tall && r < 0.5) ? 2 : bd.h < 14 && r < 0.55 ? 1 : 0;
    const color = style === 2 ? GLASS_COLORS[Math.floor(r * 97) % GLASS_COLORS.length] : WALL_COLORS[Math.floor(r * 997) % WALL_COLORS.length];
    const roofColor = ROOF_COLORS[Math.floor(r * 53) % ROOF_COLORS.length];
    const wb = walls[style];
    const y0 = bd.mh ?? 0;
    const outer = signedArea(bd.p) > 0 ? bd.p : reversed(bd.p);
    const rings = [outer, ...(bd.hl ?? []).map((h) => (signedArea(h) < 0 ? h : reversed(h)))];
    const canShop = y0 === 0 && bd.h > 6.5 && style !== 2;
    let u = Math.floor(r * 8) * (FACADE_TILE_W / 8);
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
        } else {
          wallQuad(wb, ax, az, bx, bz, y0, bd.h, flip, u / FACADE_TILE_W, FACADE_TILE_W, FACADE_TILE_H, color);
        }
        u += len;
      }
    });
    flatPolygon(roofs, outer, rings.slice(1), bd.h, 6, roofColor);
    const area = Math.abs(signedArea(outer));
    // Roof parapet (outside and inside faces)
    if (bd.h > 5 && area > 40) {
      const n = outer.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = outer[i * 2], az = outer[i * 2 + 1], bx = outer[j * 2], bz = outer[j * 2 + 1];
        wallQuad(parapets, ax, az, bx, bz, bd.h, bd.h + 0.9, false, 0, 4, 4);
        wallQuad(parapets, ax, az, bx, bz, bd.h, bd.h + 0.9, true, 0, 4, 4);
      }
    }
    // Rooftop water tanks: the classic Mumbai skyline detail.
    const bb = bbox(outer);
    if (bd.h > 7 && area > 60 && r > 0.35) {
      const rt = rng(bd.id);
      const count = 1 + Math.floor(rt() * Math.min(3, area / 150));
      for (let k = 0, tries = 0; k < count && tries < 10; tries++) {
        const x = bb.x0 + 1.5 + rt() * Math.max(0, bb.x1 - bb.x0 - 3);
        const z = bb.z0 + 1.5 + rt() * Math.max(0, bb.z1 - bb.z0 - 3);
        if (!pointInPolygon(x, z, outer)) continue;
        const s = 0.8 + rt() * 0.5;
        tanks.push(tmp.compose(new THREE.Vector3(x, bd.h + 0.7 * s, z), quat.identity(), new THREE.Vector3(s, s, s)).clone());
        k++;
      }
    }
    // Rooftop hoardings on some mid-rise buildings
    if (bd.h > 9 && bd.h < 45 && area > 150 && r > 0.93) {
      const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2;
      if (pointInPolygon(cx, cz, outer)) hoarding(adBoards, adFrames, outer, cx, cz, bd.h, Math.floor(r * 1e6));
    }
  }
  for (let s = 0; s < walls.length; s++) {
    addMesh(walls[s].build(), mats.facades[s], 0, true);
    soup.add(walls[s]);
  }
  addMesh(shops.build(), mats.props.shop, 0, true);
  soup.add(shops);
  addMesh(roofs.build(), mats.roof, 0, true);
  soup.add(roofs);
  addMesh(parapets.build(), mats.props.parapet, 0, true);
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
    group.add(stationSign(s.n, s.k, s.x, s.z));
  }

  return {
    group,
    collider: soup.idx.length ? { vertices: new Float32Array(soup.pos), indices: new Uint32Array(soup.idx) } : null,
    flatLand,
    buildings: bIndex,
    stats: { buildings: data.buildings.length, tris },
  };
}

const TANK_GEO = new THREE.CylinderGeometry(0.75, 0.75, 1.4, 10);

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
function hoarding(board: GeoBuilder, frame: GeoBuilder, ring: number[], cx: number, cz: number, h: number, seed: number) {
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
  /** True when (x,z) lies on a road surface (within half its width plus margin). */
  near(x: number, z: number, margin: number) {
    const list = this.cells.get(`${Math.floor(x / SegmentIndex.S)},${Math.floor(z / SegmentIndex.S)}`);
    if (!list) return false;
    for (const [sx, sz, tx, tz, w] of list) {
      const dx = tx - sx, dz = tz - sz;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - sx) * dx + (z - sz) * dz) / l2));
      if (Math.hypot(x - (sx + dx * t), z - (sz + dz * t)) < w / 2 + margin) return true;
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
