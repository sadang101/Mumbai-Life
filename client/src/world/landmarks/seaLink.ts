import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuiltLandmark, LandmarkCtx, LandmarkDef, LandmarkSite, Solid } from './types.ts';

/**
 * The Bandra-Worli Sea Link (Rajiv Gandhi Sea Link). World-anchored: the site is the bridge's midpoint and the
 * model is built in coordinates relative to it (ground y 0).
 *
 * The road surface itself is already drawn by the map chunks (two flat carriageways, 16 m each, centres 25 m
 * apart, at y 0.04 over a sea that sits at y -0.7). This adds what the chunks don't: the box-girder deck edges
 * and the median, crash barriers, piers, deck lamps, and the two cable-stayed towers (the 126 m inverted-Y
 * tower over the Bandra channel and the smaller 55 m one over the Worli channel) with their stay cables and
 * blinking aircraft lights. Six draw calls: concrete, tower concrete, cables, lamp posts, lamp glow, red lights.
 *
 * The centreline below was chained from the chunk files' 'Rajiv Gandhi Sea Link' ways (the middle line of the two
 * carriageways, simplified; coordinates are relative to the site, 0.1 m rounding).
 */

/** Middle line, flat [x, z, ...], metres from the site, running from the Bandra end to the Worli end. */
const LINE = [1187.4, -1340.7, 1156.5, -1324.4, 1125.5, -1308.1, 1094.6, -1291.9, 
  1063.7, -1275.6, 1032.8, -1259.3, 1010.6, -1248.3, 988.4, -1237.3, 
  954.6, -1221.2, 920.8, -1205.2, 887, -1189.1, 853.2, -1173, 
  824.6, -1160.6, 795.9, -1148.1, 767.3, -1135.7, 738.6, -1123.2, 
  706.1, -1108.4, 673.5, -1093.7, 641, -1078.9, 608.5, -1064.2, 
  575.9, -1049.4, 543.4, -1034.7, 510.8, -1019.9, 488.2, -1008.9, 
  465.7, -997.1, 443.2, -985.3, 421, -972.8, 399.3, -959.5, 
  378.4, -945.3, 358.1, -930.2, 338.4, -914.1, 319.5, -896.9, 
  301.4, -878.9, 284, -859.9, 267.6, -840.3, 252, -820.2, 
  237.2, -799.5, 223.4, -778.3, 210.6, -756.4, 198.8, -734, 
  187.8, -711, 177.6, -687.7, 168.4, -664, 160.3, -639.9, 
  153.5, -615.4, 146.8, -591, 137.2, -552.5, 127.7, -514, 
  118.1, -475.6, 108.5, -437.1, 99, -398.6, 89.4, -360.1, 
  79.9, -321.6, 70.3, -283.1, 60.7, -244.6, 51.2, -206.1, 
  41.6, -167.7, 32.1, -129.2, 22.5, -90.7, 12.9, -52.2, 
  3.4, -13.7, -6.2, 24.8, -15.7, 63.3, -25.3, 101.7, 
  -34.9, 140.2, -44.4, 178.7, -54, 217.2, -63.5, 255.7, 
  -73.1, 294.2, -82.6, 332.7, -92.2, 371.2, -101.8, 409.6, 
  -111.3, 448.1, -120.9, 486.6, -130.4, 525.1, -140, 563.6, 
  -149.6, 602.1, -159.1, 640.6, -168.7, 679.1, -178.2, 717.5, 
  -187.8, 756, -197.4, 794.5, -206.9, 833, -216.5, 871.5, 
  -226, 910, -235.6, 948.5, -245.2, 986.9, -254.7, 1025.4, 
  -264.3, 1063.9, -273.8, 1102.4, -283.4, 1140.9, -292.9, 1179.4, 
  -302.5, 1217.9, -312.1, 1256.4, -321.6, 1294.8, -331.2, 1333.3, 
  -340.7, 1371.8, -350.3, 1410.3, -359.9, 1448.8, -369.4, 1487.3, 
  -379, 1525.8, -388.5, 1564.3, -398.1, 1602.7, -407.7, 1641.2, 
  -413.4, 1665.5, -419.1, 1689.8, -423.7, 1714.1, -429.3, 1750.6, 
  -434.8, 1787.1, -439.2, 1809.8, -443.5, 1832.4, -446, 1850.7, 
  -446.6, 1868.6, -446, 1889.1];
/** Length of the line. */
const TOTAL = 3885.2;
/** The line is over open water from this distance along it onwards (before it, the road is on land). */
const WATER_FROM = 670;
/** Distance along the line of the Bandra (large) and Worli (small) towers. */
const BANDRA_TOWER_S = 1500;
const WORLI_TOWER_S = 3350;

const SITE_X = -2805.6;
const SITE_Z = -1635.4;

/** Carriageway centres are 25 m apart, each 16 m wide: outer road edges at +-20.5, median gap +-4.5. */
const OUTER = 20.95;
const DECK_HALF = 21.4;
/** Barrier lines: both outer edges and both sides of the median (the cable anchors live in between). */
const BARRIERS = [-OUTER, -4.3, 4.3, OUTER];

const V3 = THREE.Vector3;
type V3 = THREE.Vector3;

// ---------------------------------------------------------------------------- the line

const PX: number[] = [];
const PZ: number[] = [];
const CUM: number[] = [0];
for (let i = 0; i < LINE.length; i += 2) {
  PX.push(LINE[i]);
  PZ.push(LINE[i + 1]);
  if (i) CUM.push(CUM[CUM.length - 1] + Math.hypot(LINE[i] - LINE[i - 2], LINE[i + 1] - LINE[i - 1]));
}

function posAt(s: number): [number, number] {
  const c = Math.max(0, Math.min(TOTAL, s));
  let i = 0;
  while (i < CUM.length - 2 && CUM[i + 1] < c) i++;
  const t = (c - CUM[i]) / (CUM[i + 1] - CUM[i] || 1);
  return [PX[i] + (PX[i + 1] - PX[i]) * t, PZ[i] + (PZ[i + 1] - PZ[i]) * t];
}

interface Frame {
  x: number;
  z: number;
  /** Unit tangent (direction of travel along the line). */
  tx: number;
  tz: number;
  /** Unit sideways (right-hand along +x offsets): (tz, -tx). */
  nx: number;
  nz: number;
  /** Local turn so that local +z is the tangent. */
  yaw: number;
}

function frameAt(s: number): Frame {
  const [x, z] = posAt(s);
  const [x0, z0] = posAt(s - 6);
  const [x1, z1] = posAt(s + 6);
  const L = Math.hypot(x1 - x0, z1 - z0) || 1;
  const tx = (x1 - x0) / L, tz = (z1 - z0) / L;
  return { x, z, tx, tz, nx: tz, nz: -tx, yaw: Math.atan2(tx, tz) };
}

/** Stations along the line between two distances: every original vertex, and never more than 20 m apart. */
function stations(a: number, b: number) {
  const out = [a];
  for (const c of CUM) if (c > a + 1 && c < b - 1) out.push(c);
  out.push(b);
  const dense: number[] = [out[0]];
  for (let i = 1; i < out.length; i++) {
    const n = Math.max(1, Math.ceil((out[i] - out[i - 1]) / 20));
    for (let k = 1; k <= n; k++) dense.push(out[i - 1] + ((out[i] - out[i - 1]) * k) / n);
  }
  return dense;
}

// ---------------------------------------------------------------------------- geometry helpers

function triGeo(pos: number[], nrm: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

/** Sweep a closed cross-section (x sideways, y up) along the line between two distances, offset sideways by `off`. */
function sweep(profile: [number, number][], off: number, ss: number[]) {
  const pos: number[] = [];
  const nrm: number[] = [];
  let cx = 0, cy = 0;
  for (const [x, y] of profile) { cx += x; cy += y; }
  cx /= profile.length;
  cy /= profile.length;
  const frames = ss.map(frameAt);
  const P = (f: Frame, x: number, y: number) => new V3(f.x + f.nx * (off + x), y, f.z + f.nz * (off + x));
  for (let i = 0; i < ss.length - 1; i++) {
    const a = frames[i], b = frames[i + 1];
    for (let j = 0; j < profile.length; j++) {
      const [x0, y0] = profile[j], [x1, y1] = profile[(j + 1) % profile.length];
      let ex = y1 - y0, ey = -(x1 - x0);
      if (ex * ((x0 + x1) / 2 - cx) + ey * ((y0 + y1) / 2 - cy) < 0) { ex = -ex; ey = -ey; }
      const p0 = P(a, x0, y0), p1 = P(a, x1, y1), p2 = P(b, x1, y1), p3 = P(b, x0, y0);
      const out = new V3(a.nx * ex, ey, a.nz * ex).normalize();
      const quad = [p0, p1, p2, p0, p2, p3];
      const n = new V3().subVectors(p1, p0).cross(new V3().subVectors(p2, p0));
      const order = n.dot(out) >= 0 ? [0, 1, 2, 3, 4, 5] : [0, 2, 1, 3, 5, 4];
      for (const k of order) {
        pos.push(quad[k].x, quad[k].y, quad[k].z);
        nrm.push(out.x, out.y, out.z);
      }
    }
  }
  return triGeo(pos, nrm);
}

/** A tapered round-ish prism between two points (ends have radius rA and rB), stretched sx across and sz along. */
function prism(a: V3, b: V3, rA: number, rB: number, sx: number, sz: number, seg = 8) {
  const dir = new V3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(rB, rA, len, seg, 1, false);
  g.scale(sx, 1, sz);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateY(yaw);
  return g.translate(x, y, z);
}

function clean(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
  return n;
}

const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map(clean))!;

// ---------------------------------------------------------------------------- towers

interface TowerSpec {
  s: number;
  /** Total height above the deck. */
  h: number;
  /** Height where the two legs meet the single shaft. */
  merge: number;
  /** Deck length each side that the stays reach. */
  span: number;
  /** Stays per plane per side. */
  stays: number;
  /** Where the stays leave the shaft (bottom and top heights). */
  y0: number;
  y1: number;
  /** Shaft size across and along at the merge, and at the top (half widths). */
  leg: number;
}

function buildTower(spec: TowerSpec, detail: boolean) {
  const f = frameAt(spec.s);
  const concrete: THREE.BufferGeometry[] = [];
  const cables: THREE.BufferGeometry[] = [];
  const reds: THREE.BufferGeometry[] = [];
  const solids: Solid[] = [];
  const M = new THREE.Matrix4().makeRotationY(f.yaw).setPosition(f.x, 0, f.z);
  const seg = detail ? 10 : 6;
  const legX = 2.9;
  for (const sx of [-1, 1]) {
    // Lower leg: straight up from a pile cap, then leaning in to meet the other at the shaft (the inverted Y)
    const kneeY = spec.merge * 0.34;
    concrete.push(prism(new V3(sx * legX, -3, 0), new V3(sx * legX, kneeY, 0), spec.leg * 0.62, spec.leg * 0.58, 1.05, 1.9, seg));
    concrete.push(prism(new V3(sx * legX, kneeY, 0), new V3(sx * 0.35, spec.merge, 0), spec.leg * 0.58, spec.leg * 0.74, 1.05, 1.9, seg));
    solids.push({ x: f.x + f.nx * sx * legX, y: kneeY / 2, z: f.z + f.nz * sx * legX, hx: spec.leg * 0.62 * 1.05, hy: kneeY / 2, hz: spec.leg * 0.62 * 1.9, yaw: f.yaw });
  }
  // Shaft: tapers to the top, with a cap
  concrete.push(prism(new V3(0, spec.merge - 1, 0), new V3(0, spec.h, 0), spec.leg * 0.78, spec.leg * 0.42, 1.0, 1.8, seg));
  concrete.push(prism(new V3(0, spec.h - 0.2, 0), new V3(0, spec.h + 2.4, 0), spec.leg * 0.46, spec.leg * 0.16, 1.0, 1.8, seg));
  if (detail) {
    // A cross-beam between the legs just above the deck and one at the knee
    concrete.push(boxAt(2 * legX, 1.6, 3.2, 0, 7.5, 0));
    concrete.push(boxAt(2 * legX, 1.3, 3.0, 0, spec.merge * 0.34 + 2, 0));
    // Pile cap under the legs (hidden in the sea, it closes the foot of the tower)
    concrete.push(boxAt(2 * legX + 5, 2.0, 9, 0, -2, 0));
  }
  const tower = merge(concrete);
  tower.applyMatrix4(M);
  // Aircraft warning lights on the cap and halfway up
  for (const [y, z] of [[spec.h + 2.7, 0], [spec.merge, 0]] as [number, number][]) {
    const lamp = new THREE.SphereGeometry(0.55, 8, 6);
    lamp.translate(0, y, z);
    lamp.applyMatrix4(M);
    reds.push(lamp);
  }
  // Stay cables: two planes (just inside each carriageway edge), semi-fan to both sides along the deck
  const cr = detail ? 0.13 : 0.18;
  for (const side of [-1, 1]) {
    for (let k = 0; k < spec.stays; k++) {
      const t = k / (spec.stays - 1);
      const anchorY = spec.y1 - t * (spec.y1 - spec.y0);
      // The top stay reaches farthest: semi-fan
      const dist = spec.span - t * (spec.span - 26);
      for (const plane of [-1, 1]) {
        const top = new V3(f.x + f.nx * plane * 1.0, anchorY, f.z + f.nz * plane * 1.0);
        const df = frameAt(spec.s + side * dist);
        const bot = new V3(df.x + df.nx * plane * 3.4, 0.3, df.z + df.nz * plane * 3.4);
        cables.push(prism(bot, top, cr, cr, 1, 1, detail ? 5 : 4));
      }
    }
  }
  return { tower, cables, reds, solids };
}

/** Asphalt with white edge lines and dashed lane lines: one tile is a 16 m wide carriageway, 12 m long. */
function roadTex() {
  const W = 256, H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3c3d41';
  g.fillRect(0, 0, W, H);
  let a = 91;
  for (let i = 0; i < 1800; i++) {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    const x = a % W, y = (a >>> 12) % H, v = 52 + ((a >>> 20) % 22);
    g.fillStyle = `rgb(${v},${v},${v + 3})`;
    g.fillRect(x, y, 2, 2);
  }
  g.fillStyle = '#e8e6df';
  g.fillRect(W * 0.025, 0, 5, H);
  g.fillRect(W * 0.975 - 5, 0, 5, H);
  for (const u of [0.25, 0.5, 0.75]) g.fillRect(W * u - 2, 0, 4, H * 0.3);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The flat top of one carriageway: a strip `half` either side of the offset line, at height y, UVs for roadTex. */
function strip(off: number, half: number, y: number, ss: number[]) {
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [];
  const fr = ss.map(frameAt);
  for (let i = 0; i < ss.length - 1; i++) {
    const a = fr[i], b = fr[i + 1];
    const P = (f: Frame, o: number) => [f.x + f.nx * (off + o), y, f.z + f.nz * (off + o)];
    const q = [P(a, -half), P(a, half), P(b, half), P(b, -half)];
    const uvs = [[0, ss[i] / 12], [1, ss[i] / 12], [1, ss[i + 1] / 12], [0, ss[i + 1] / 12]];
    // Up-facing winding: flip when the first triangle's normal points down
    const e1 = [q[1][0] - q[0][0], q[1][2] - q[0][2]], e2 = [q[2][0] - q[0][0], q[2][2] - q[0][2]];
    const order = e1[1] * e2[0] - e1[0] * e2[1] > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const k of order) {
      pos.push(...q[k]);
      nrm.push(0, 1, 0);
      uv.push(...uvs[k]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

// ---------------------------------------------------------------------------- build

function build(_site: LandmarkSite, ctx: LandmarkCtx): BuiltLandmark {
  const detail = ctx.quality !== 'low';
  const group = new THREE.Group();
  const solids: Solid[] = [];

  const mats = {
    // Polygon offsets push the deck back behind the chunk's own road ribbon (which lies 4 cm above) so they never z-fight
    concrete: new THREE.MeshStandardMaterial({ color: 0xb4afa5, roughness: 0.88, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }),
    road: new THREE.MeshStandardMaterial({ map: roadTex(), roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }),
    tower: new THREE.MeshStandardMaterial({ color: 0xc9c5bb, roughness: 0.8, metalness: 0.02, emissive: 0xffe0b0, emissiveIntensity: 0 }),
    cable: new THREE.MeshStandardMaterial({ color: 0xe9e5d6, roughness: 0.45, metalness: 0.3, emissive: 0xaecbff, emissiveIntensity: 0 }),
    post: new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.6, metalness: 0.6 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x2a2620, emissive: 0xffd49a, emissiveIntensity: 0.05, roughness: 0.5 }),
    red: new THREE.MeshStandardMaterial({ color: 0x400808, emissive: 0xff2a1a, emissiveIntensity: 0.2, roughness: 0.4 }),
  };

  // The deck is built over the water only; on land the road already sits on the ground
  const s0 = Math.max(0, WATER_FROM - 10);
  const ss = stations(s0, TOTAL);

  const deck: THREE.BufferGeometry[] = [];
  // Box girder: flat top, a short vertical edge, then sloping in under the carriageways
  deck.push(sweep([[-DECK_HALF, 0], [DECK_HALF, 0], [DECK_HALF, -0.55], [DECK_HALF - 5.5, -1.7], [DECK_HALF - 8, -2.7], [-DECK_HALF + 8, -2.7], [-DECK_HALF + 5.5, -1.7], [-DECK_HALF, -0.55]], 0, ss));
  // Crash barriers (jersey profile): both edges and the median
  const jersey: [number, number][] = [[-0.3, 0], [0.3, 0], [0.24, 0.35], [0.13, 0.95], [-0.13, 0.95], [-0.24, 0.35]];
  for (const off of BARRIERS) deck.push(sweep(jersey, off, ss));
  // Piers: two round columns and a cap beam every 50 m over the water (not under the cable-stayed spans)
  if (detail) {
    for (let s = Math.ceil(WATER_FROM / 50) * 50 + 30; s < TOTAL - 20; s += 50) {
      if (Math.abs(s - BANDRA_TOWER_S) < 270 || Math.abs(s - WORLI_TOWER_S) < 140) continue;
      const f = frameAt(s);
      for (const sx of [-1, 1]) {
        const col = new THREE.CylinderGeometry(1.5, 2.1, 7.5, 12);
        col.translate(f.x + f.nx * sx * 8, -6.4, f.z + f.nz * sx * 8);
        deck.push(col);
      }
      const cap = boxAt(24, 1.5, 3.4, 0, -3.5, 0, 0);
      cap.rotateY(f.yaw);
      cap.translate(f.x, 0, f.z);
      deck.push(cap);
    }
  }

  // Towers
  const bandra = buildTower({ s: BANDRA_TOWER_S, h: 126, merge: 58, span: 250, stays: 12, y0: 76, y1: 119, leg: 2.2 }, detail);
  const worli = buildTower({ s: WORLI_TOWER_S, h: 55, merge: 25, span: 135, stays: 8, y0: 33, y1: 50, leg: 1.4 }, detail);
  const towerGeo = merge([bandra.tower, worli.tower]);
  const cableGeo = merge([...bandra.cables, ...worli.cables]);
  const redGeo = merge([...bandra.reds, ...worli.reds]);
  solids.push(...bandra.solids, ...worli.solids);

  // Lamps: posts on both outer edges every 40 m (80 m on low), staggered, with a glowing head on an arm
  const posts: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [];
  const step = detail ? 40 : 80;
  for (let s = Math.ceil(s0 / step) * step, i = 0; s < TOTAL; s += step, i++) {
    const side = i % 2 ? 1 : -1;
    const f = frameAt(s);
    if (Math.abs(s - BANDRA_TOWER_S) < 12 || Math.abs(s - WORLI_TOWER_S) < 12) continue;
    const bx = f.x + f.nx * side * (OUTER + 0.1), bz = f.z + f.nz * side * (OUTER + 0.1);
    const pole = new THREE.CylinderGeometry(0.1, 0.16, 9.2, detail ? 8 : 5);
    pole.translate(bx, 4.6, bz);
    posts.push(pole);
    // arm leaning in over the road
    const ax = bx - f.nx * side * 1.7, az = bz - f.nz * side * 1.7;
    posts.push(prism(new V3(bx, 9.1, bz), new V3(ax, 9.45, az), 0.07, 0.05, 1, 1, 5));
    heads.push(boxAt(0.95, 0.14, 0.38, ax, 9.3, az, f.yaw));
  }
  const postGeo = merge(posts);
  const headGeo = merge(heads);

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean, receive: boolean) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast && ctx.shadows;
    m.receiveShadow = receive && ctx.shadows;
    m.frustumCulled = false;
    group.add(m);
    return m;
  };
  add(merge(deck), mats.concrete, false, true);
  add(merge([strip(-12.5, 8, 0.01, ss), strip(12.5, 8, 0.01, ss)]), mats.road, false, true);
  add(towerGeo, mats.tower, true, true);
  add(cableGeo, mats.cable, false, false);
  add(postGeo, mats.post, false, false);
  add(headGeo, mats.glow, false, false);
  add(redGeo, mats.red, false, false);

  // Collisions: both outer barriers and the median over the water, in pieces that follow the curve
  const sd = stations(s0, TOTAL).filter((_, i) => i % 2 === 0);
  if (sd[sd.length - 1] !== TOTAL) sd.push(TOTAL);
  for (let i = 0; i < sd.length - 1; i++) {
    const [ax, az] = posAt(sd[i]);
    const [bx, bz] = posAt(sd[i + 1]);
    const f = frameAt((sd[i] + sd[i + 1]) / 2);
    const len = Math.hypot(bx - ax, bz - az);
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    const yaw = Math.atan2(bx - ax, bz - az);
    for (const off of BARRIERS) {
      solids.push({ x: cx + f.nx * off, y: 0.6, z: cz + f.nz * off, hx: 0.35, hy: 0.6, hz: len / 2 + 0.6, yaw });
    }
    // The deck itself, so it can be walked on whether or not the chunks have drawn their road yet
    solids.push({ x: cx, y: -0.3, z: cz, hx: DECK_HALF, hy: 0.3, hz: len / 2 + 0.6, yaw });
  }

  let t = 0;
  return {
    group,
    solids,
    tick(dt: number, night: number) {
      t += dt;
      mats.glow.emissiveIntensity = 0.05 + night * 3.2;
      // Floodlit at night, as the real bridge is: the cables glow cool white, the tower warm
      mats.cable.emissiveIntensity = night * 0.7;
      mats.tower.emissiveIntensity = night * 0.16;
      // The red lights blink slowly all the time, brighter at night
      const on = Math.sin(t * 3.6) > -0.15 ? 1 : 0.15;
      mats.red.emissiveIntensity = 0.15 + on * (0.5 + night * 3.5);
    },
  };
}

export const seaLink: LandmarkDef = {
  id: 'sea-link',
  name: 'Bandra-Worli Sea Link',
  site: { x: SITE_X, z: SITE_Z, yaw: 0, w: 0, d: 0 },
  radius: 2300,
  build,
};
