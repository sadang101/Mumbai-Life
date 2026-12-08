import * as THREE from 'three';
import { KERB_PAINTED, KERB_PLAIN, hquad, vquad, type FootpathSinks, type GeoSink } from './pavements.ts';
import { PAVEMENT_HEIGHT } from './RoadNetwork.ts';

/**
 * Junctions (tools/osm/streets.mjs cuts every road back where it meets others; this fills the hole).
 * The map stores each junction compactly: [x, z, then per road end in order round the node:
 * ux, uz (direction away from the node), half width, footpath width, cut-back distance, main road].
 * From that this draws one asphalt patch whose outline follows each road's edges with rounded kerb
 * corners between neighbouring roads, the footpath round each kerb corner, and zebra crossings.
 */
export interface JunctionEnd { ux: number; uz: number; h: number; pw: number; trim: number; major: boolean; zebra: boolean }
export interface Junction { x: number; z: number; ends: JunctionEnd[] }

export function decodeJunction(a: number[]): Junction {
  const ends: JunctionEnd[] = [];
  for (let i = 2; i + 5 < a.length; i += 6) ends.push({ ux: a[i], uz: a[i + 1], h: a[i + 2], pw: a[i + 3], trim: a[i + 4], major: (a[i + 5] & 1) === 1, zebra: (a[i + 5] & 2) === 2 });
  return { x: a[0], z: a[1], ends };
}

type P = [number, number];
const DEG = Math.PI / 180;

function intersect(px: number, pz: number, ux: number, uz: number, qx: number, qz: number, vx: number, vz: number) {
  const det = ux * vz - uz * vx;
  if (Math.abs(det) < 1e-4) return null;
  const dx = qx - px, dz = qz - pz;
  return { s: (dx * vz - dz * vx) / det, t: (dx * uz - dz * ux) / det };
}

function quad(a: P, c: P, b: P, n: number): P[] {
  const out: P[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
}

function lerpLine(a: P, b: P, n: number): P[] {
  const out: P[] = [];
  for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / (n - 1), a[1] + ((b[1] - a[1]) * k) / (n - 1)]);
  return out;
}

/** A point at distance `along` from the node on end e, offset `side` metres to its +90 degree side. */
function at(j: Junction, e: JunctionEnd, along: number, side: number): P {
  return [j.x + e.ux * along - e.uz * side, j.z + e.uz * along + e.ux * side];
}

export interface JunctionShape {
  /** Outline of the asphalt patch, round the node. */
  poly: P[];
  /** Per gap between end i and end i+1: the kerb line, and the footpath's outer line (same point count) when both roads have footpaths. */
  corners: { inner: P[]; outer: P[] | null; major: boolean; convex: boolean; i: number }[];
}

/** The outline; the same rules the map tool used to cut the roads back. */
export function junctionShape(j: Junction): JunctionShape {
  const ends = j.ends, k = ends.length;
  const maxH = Math.max(...ends.map((e) => e.h));
  const ang = ends.map((e) => Math.atan2(e.uz, e.ux));
  const poly: P[] = [at(j, ends[0], ends[0].trim, -ends[0].h)];
  const corners: JunctionShape['corners'] = [];
  for (let i = 0; i < k; i++) {
    const A = ends[i], B = ends[(i + 1) % k];
    let phi = ang[(i + 1) % k] - ang[i];
    if (i === k - 1) phi += 2 * Math.PI;
    if (phi <= 0) phi += 2 * Math.PI;
    const hit = intersect(j.x - A.uz * A.h, j.z + A.ux * A.h, A.ux, A.uz, j.x + B.uz * B.h, j.z - B.ux * B.h, B.ux, B.uz);
    const convex = !!hit && phi < 172 * DEG && hit.s > -0.5 && hit.t > -0.5;
    const nearNode = !!hit && Math.abs(hit.s) < 3 * maxH && Math.abs(hit.t) < 3 * maxH;
    const miter = !convex && nearNode && phi < 330 * DEG && hit!.s < A.trim && hit!.t < B.trim;
    const a1 = at(j, A, A.trim, A.h), b0 = at(j, B, B.trim, -B.h);
    poly.push(a1);
    let edge: P[];
    if (convex) edge = quad(a1, at(j, A, hit!.s, A.h), b0, Math.max(3, Math.ceil(phi / (20 * DEG)) + 2));
    else if (miter) edge = [a1, at(j, A, hit!.s, A.h), b0];
    else edge = [a1, b0];
    for (let m = 1; m < edge.length; m++) poly.push(edge[m]);
    let outer: P[] | null = null;
    if (A.pw && B.pw) {
      const ha = A.h + A.pw, hb = B.h + B.pw;
      const ao = at(j, A, A.trim, ha), bo = at(j, B, B.trim, -hb);
      const oh = intersect(j.x - A.uz * ha, j.z + A.ux * ha, A.ux, A.uz, j.x + B.uz * hb, j.z - B.ux * hb, B.ux, B.uz);
      if (convex && oh) outer = quad(ao, at(j, A, oh.s, ha), bo, edge.length - 1);
      else if (miter && oh) outer = [ao, at(j, A, oh.s, ha), bo];
      else outer = lerpLine(ao, bo, edge.length);
    }
    corners.push({ inner: edge, outer, major: A.major || B.major, convex, i });
  }
  poly.pop();
  return { poly, corners };
}

let zebraMat: THREE.MeshStandardMaterial | null = null;
/** Zebra paint: drawn over the road ribbons (render order above them). */
export function zebraMaterial() {
  zebraMat ??= new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return zebraMat;
}

const ROAD_Y = 0.04;

/**
 * Draws one junction: the patch into `patch` (world-planar UVs), the corner footpaths into the footpath
 * sinks (only where `free` says the ground is open), and zebra crossings into `zebra`.
 */
export function buildJunction(j: Junction, patch: GeoSink, foot: FootpathSinks, zebra: GeoSink, free: (x: number, z: number) => boolean) {
  if (j.ends.length < 2) return;
  const { poly, corners } = junctionShape(j);
  // ---- the patch, a hair above the road ribbons. Triangulated properly (ear clipping): the kerb
  // corners curve inwards, and a simple fan from the node spilled wedges of asphalt over the footpaths.
  const y = 0.046;
  const first = patch.count;
  for (const [x, z] of poly) patch.vert(x, y, z, 0, 1, 0, x / 7, z / 7);
  const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
    // Upward facing whatever the winding: the y of (B-A)x(C-A).
    const [ax, az] = poly[a], [bx, bz] = poly[b], [cx, cz] = poly[c];
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0) patch.tri(first + a, first + b, first + c);
    else patch.tri(first + a, first + c, first + b);
  }
  // ---- footpath round each kerb corner
  const h = PAVEMENT_HEIGHT + 0.001;
  for (const cr of corners) {
    if (!cr.outer) continue;
    const inn = cr.inner, out = cr.outer;
    let dist = 0;
    for (let i = 0; i < inn.length - 1; i++) {
      const mx = (inn[i][0] + inn[i + 1][0] + out[i][0] + out[i + 1][0]) / 4, mz = (inn[i][1] + inn[i + 1][1] + out[i][1] + out[i + 1][1]) / 4;
      const seg = Math.hypot(inn[i + 1][0] - inn[i][0], inn[i + 1][1] - inn[i][1]);
      if (free(mx, mz)) {
        hquad(foot.top, inn[i][0], inn[i][1], out[i][0], out[i][1], out[i + 1][0], out[i + 1][1], inn[i + 1][0], inn[i + 1][1], h);
        // Kerb face towards the junction, back face away from it.
        const fx = j.x - (inn[i][0] + inn[i + 1][0]) / 2, fz = j.z - (inn[i][1] + inn[i + 1][1]) / 2;
        vquad(foot.kerb, inn[i][0], inn[i][1], inn[i + 1][0], inn[i + 1][1], ROAD_Y, h, fx, fz, dist, dist + seg, cr.major ? KERB_PAINTED : KERB_PLAIN);
        vquad(foot.kerb, out[i][0], out[i][1], out[i + 1][0], out[i + 1][1], 0, h, -fx, -fz, dist, dist + seg, KERB_PLAIN);
      }
      dist += seg;
    }
  }
  // ---- zebra crossings, where the map says one fits (see tools/osm/build.mjs)
  {
    for (const e of j.ends) {
      if (!e.zebra || e.h < 2.5) continue;
      const mid = e.trim + 1.9, half = 1.4;
      for (let o = -e.h + 0.55; o <= e.h - 0.5; o += 0.9) {
        const p0 = at(j, e, mid - half, o), p1 = at(j, e, mid + half, o), p2 = at(j, e, mid + half, o + 0.45), p3 = at(j, e, mid - half, o + 0.45);
        hquad(zebra, p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1], 0.05);
      }
    }
  }
}
