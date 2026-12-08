import * as THREE from 'three';
import { column, dome, finial, footprintCap, footprintWalls, merge, prismCollider, signedArea, sphere } from './kit.ts';
import type { P2 } from './kit.ts';
import type { BuiltLandmark, LandmarkCtx, LandmarkDef, Solid } from './types.ts';

/**
 * Haji Ali Dargah, off Worli: a white marble shrine on a paved islet in the sea, reached by a 4.6 m causeway.
 *
 * Site: the middle of the islet (the three OSM buildings it replaces), yaw 0 so local +z is south, the side the
 * causeway arrives from; the causeway runs away from the islet's south wall towards the shore (Lala Lajpatrai
 * Marg is beyond its end). Built in metres from the site, ground y 0; the paved platform is a hair above 0.
 *
 * What is here: the platform (a concrete plinth down into the water, marble paving), an arcaded white wall along
 * its west and north sides and a low sea wall along the south and east sides with a gate for the causeway; the
 * domed shrine (a lathe onion dome on a drum, four corner kiosks) and the smaller hall block with three domes,
 * the 26 m main minaret and two small ones by the gate, green flags; and the causeway (deck, rails, piles in the
 * water, lamp posts) as far as the shore. Warm floodlighting at night.
 *
 * Eight draw calls: arcade walls, marble, paving, concrete, gold, green flags, lamp posts, lamp glow.
 */

/** The islet's outline (the big OSM polygon), metres from the site. */
const PLAT: P2[] = [
  [-26.5, -35.3], [-31.9, 34.9], [-21, 35.6], [10, 40.7], [31.2, 43.5], [31.9, -42.9], [-5.8, -41.8], [-6.1, -36.2],
];
/** Which edges (PLAT[i] to PLAT[i + 1]) carry the tall arcaded wall; the others are the low sea wall. */
const TALL_EDGE = [true, false, false, false, false, true, true, true];
/** The edge with the gate (the causeway lands here) and where along x. */
const GATE_EDGE = 2;
const GATE_X = -2.3;
const GATE_HALF = 2.6;

/** Causeway centreline from the islet's south wall to the shore, flat [x, z, ...], metres from the site. */
const WAY = [-2.3, 37.5, -3.6, 45.4, -4.8, 53.3, -5.8, 61.2, -6, 69, -5, 76.8, -2.8, 84.4, 0.4, 91.7, 3.9, 98.8, 7.6, 106,
  11.2, 113.1, 14.9, 120.2, 18.5, 127.3, 22.2, 134.4, 25.8, 141.5, 29.5, 148.7, 33.1, 155.8, 36.8, 162.9, 40.4, 170,
  44.1, 177.1, 47.7, 184.3, 51.4, 191.4, 55, 198.5, 58.6, 205.6, 62.1, 212.8, 65.3, 220.1, 68.4, 227.5, 71.4, 234.9,
  74.5, 242.3, 77.5, 249.7, 80.5, 257.1, 83.7, 264.5, 87.1, 271.7, 90.6, 278.9, 94.1, 286.1, 97.1, 293.4, 99.4, 300.8,
  101.1, 307.3, 102.5, 312.6];
/** Along the causeway, the stretch that is over the sea (piles go here). */
const SEA_FROM = 70;
const SEA_TO = 258;

const DECK_HALF = 2.3;
const RAIL_OFF = 2.12;
const TOP = 0.06; // the platform surface, a hair above the flat ground

type Kind = 'facade' | 'marble' | 'paving' | 'concrete' | 'gold' | 'green' | 'post' | 'glow';

// ------------------------------------------------------------------------------------ textures

function cv(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** White Makrana-style marble: a warm white with faint grey veins. */
function marbleTex(base = '#f3f0e8', seed = 5) {
  const S = 256;
  const { c, g } = cv(S, S);
  const r = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(205,200,188,${0.04 + r() * 0.07})`;
    g.beginPath();
    g.arc(r() * S, r() * S, 6 + r() * 22, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 24; i++) {
    g.strokeStyle = `rgba(110,118,126,${0.05 + r() * 0.08})`;
    g.lineWidth = 0.6 + r() * 1.3;
    g.beginPath();
    let x = r() * S, y = r() * S;
    g.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (r() - 0.5) * 90;
      y += (r() - 0.2) * 70;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return tex(c);
}

/** Large paving slabs: 2 m slabs, four to a tile (8 m). */
function pavingTex() {
  const S = 512;
  const { c, g } = cv(S, S);
  const r = rng(77);
  const n = 4, cell = S / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = 206 + Math.floor(r() * 26);
    g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
    g.fillRect(x * cell, y * cell, cell, cell);
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = `rgba(120,115,105,${0.04 + r() * 0.06})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x * cell + r() * cell, y * cell + r() * cell);
      g.lineTo(x * cell + r() * cell, y * cell + r() * cell);
      g.stroke();
    }
  }
  g.fillStyle = 'rgba(70,62,52,0.55)';
  for (let i = 0; i <= n; i++) {
    g.fillRect(i * cell - 1.5, 0, 3, S);
    g.fillRect(0, i * cell - 1.5, S, 3);
  }
  return tex(c);
}

function archPath(g: CanvasRenderingContext2D, cx: number, bottom: number, w: number, h: number) {
  const half = w / 2, spring = bottom - h + w * 0.62;
  g.beginPath();
  g.moveTo(cx - half, bottom);
  g.lineTo(cx - half, spring);
  g.quadraticCurveTo(cx - half, bottom - h + w * 0.12, cx, bottom - h);
  g.quadraticCurveTo(cx + half, bottom - h + w * 0.12, cx + half, spring);
  g.lineTo(cx + half, bottom);
  g.closePath();
}

/** One bay of the arcade, 4 m wide and 3 m tall: a pointed arch recess in white marble, lit warm at night. */
function arcadeTex() {
  const W = 512, H = 384;
  const m = cv(W, H);
  m.g.drawImage(marbleTex('#f4f1e9', 9).image as HTMLCanvasElement, 0, 0, W, H);
  const g = m.g;
  // Plinth band, cornice with dentils, pilasters
  g.fillStyle = '#dcd6c7';
  g.fillRect(0, H - 20, W, 20);
  g.fillStyle = '#e7e2d4';
  g.fillRect(0, 0, W, 26);
  g.fillStyle = '#cdc6b5';
  for (let x = 6; x < W; x += 22) g.fillRect(x, 26, 10, 8);
  g.fillStyle = '#e9e4d7';
  g.fillRect(0, 34, 20, H - 54);
  g.fillRect(W - 20, 34, 20, H - 54);
  g.strokeStyle = 'rgba(120,112,98,0.5)';
  g.lineWidth = 2;
  g.strokeRect(20, 34, W - 40, H - 54);
  const cx = W / 2, bottom = H - 22;
  g.fillStyle = '#d3ccba';
  archPath(g, cx, bottom, 300, 290);
  g.fill();
  g.fillStyle = '#7b7260';
  archPath(g, cx, bottom, 270, 266);
  g.fill();
  const rec = g.createLinearGradient(0, bottom - 266, 0, bottom);
  rec.addColorStop(0, '#4a4234');
  rec.addColorStop(1, '#2b261d');
  g.fillStyle = rec;
  archPath(g, cx, bottom, 250, 246);
  g.fill();
  // The emissive map: the recess glows (lamps behind the arches), the rest stays dark.
  const e = cv(W, H);
  // A faint warm wash over the whole wall so the floodlit marble reads as one piece, the recess brighter
  e.g.fillStyle = '#3d3226';
  e.g.fillRect(0, 0, W, H);
  const eg = e.g.createLinearGradient(0, bottom - 246, 0, bottom);
  eg.addColorStop(0, '#ffcf8a');
  eg.addColorStop(1, '#b86a28');
  e.g.fillStyle = eg;
  archPath(e.g, cx, bottom, 250, 246);
  e.g.fill();
  return { map: tex(m.c), emissive: tex(e.c) };
}

// ------------------------------------------------------------------------------------ geometry helpers

/** A box from y0 with UVs for the arcade: u in 4 m bays along each wall, v in 3 m bands up from y0. */
function bayBox(w: number, h: number, d: number, cx: number, y0: number, cz: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, (x + w / 2) / 4, (z + d / 2) / 4);
    else if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, (z + d / 2) / 4, (y + h / 2) / 3);
    else uv.setXY(i, (x + w / 2) / 4, (y + h / 2) / 3);
  }
  g.translate(cx, y0 + h / 2, cz);
  return g;
}

function boxG(w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (yaw) g.rotateY(yaw);
  return g.translate(x, y, z);
}

/** Turns a geometry about y by `rot` and moves it to (x, z): places a part built round its own origin. */
function place(g: THREE.BufferGeometry, x: number, z: number, rot: number) {
  if (rot) g.rotateY(rot);
  return g.translate(x, 0, z);
}

function flagG(x: number, y: number, z: number, yaw: number, w = 1.7, h = 1.0) {
  const g = new THREE.PlaneGeometry(w, h, 6, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) + w / 2) / w;
    p.setZ(i, Math.sin(u * Math.PI * 2.2) * 0.14 * u);
  }
  g.translate(w / 2, -h / 2, 0);
  g.rotateY(yaw);
  return g.translate(x, y, z);
}

// ------------------------------------------------------------------------------------ the causeway line

const WX: number[] = [];
const WZ: number[] = [];
const WC: number[] = [0];
for (let i = 0; i < WAY.length; i += 2) {
  WX.push(WAY[i]);
  WZ.push(WAY[i + 1]);
  if (i) WC.push(WC[WC.length - 1] + Math.hypot(WAY[i] - WAY[i - 2], WAY[i + 1] - WAY[i - 1]));
}
const WLEN = WC[WC.length - 1];

function wayAt(s: number) {
  const c = Math.max(0, Math.min(WLEN, s));
  let i = 0;
  while (i < WC.length - 2 && WC[i + 1] < c) i++;
  const t = (c - WC[i]) / (WC[i + 1] - WC[i] || 1);
  const x = WX[i] + (WX[i + 1] - WX[i]) * t, z = WZ[i] + (WZ[i + 1] - WZ[i]) * t;
  const tx = WX[i + 1] - WX[i], tz = WZ[i + 1] - WZ[i];
  const l = Math.hypot(tx, tz) || 1;
  return { x, z, tx: tx / l, tz: tz / l, nx: tz / l, nz: -tx / l };
}

/** Frames at each vertex of the line (mitred: the tangent is the average of the two neighbouring segments). */
function vertexFrames() {
  const out: { x: number; z: number; nx: number; nz: number }[] = [];
  for (let i = 0; i < WX.length; i++) {
    const a = Math.max(0, i - 1), b = Math.min(WX.length - 1, i + 1);
    let tx = WX[b] - WX[a], tz = WZ[b] - WZ[a];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    out.push({ x: WX[i], z: WZ[i], nx: tz, nz: -tx });
  }
  return out;
}

/** Sweeps a cross-section (x sideways, y up) along the whole causeway line, offset sideways by `off`. */
function ribbon(profile: [number, number][], off: number) {
  const pos: number[] = [], nrm: number[] = [];
  let cx = 0, cy = 0;
  for (const [x, y] of profile) { cx += x; cy += y; }
  cx /= profile.length;
  cy /= profile.length;
  const F = vertexFrames();
  const P = (f: (typeof F)[number], x: number, y: number) => new THREE.Vector3(f.x + f.nx * (off + x), y, f.z + f.nz * (off + x));
  for (let i = 0; i < F.length - 1; i++) {
    const a = F[i], b = F[i + 1];
    for (let j = 0; j < profile.length; j++) {
      const [x0, y0] = profile[j], [x1, y1] = profile[(j + 1) % profile.length];
      let ex = y1 - y0, ey = -(x1 - x0);
      if (ex * ((x0 + x1) / 2 - cx) + ey * ((y0 + y1) / 2 - cy) < 0) { ex = -ex; ey = -ey; }
      const p0 = P(a, x0, y0), p1 = P(a, x1, y1), p2 = P(b, x1, y1), p3 = P(b, x0, y0);
      const out = new THREE.Vector3(a.nx * ex, ey, a.nz * ex).normalize();
      const quad = [p0, p1, p2, p0, p2, p3];
      const n = new THREE.Vector3().subVectors(p1, p0).cross(new THREE.Vector3().subVectors(p2, p0));
      const order = n.dot(out) >= 0 ? [0, 1, 2, 3, 4, 5] : [0, 2, 1, 3, 5, 4];
      for (const k of order) {
        pos.push(quad[k].x, quad[k].y, quad[k].z);
        nrm.push(out.x, out.y, out.z);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

// ------------------------------------------------------------------------------------ the model

function build(_site: unknown, ctx: LandmarkCtx): BuiltLandmark {
  const low = ctx.quality === 'low';
  const seg = low ? 16 : ctx.quality === 'medium' ? 24 : 32;
  const group = new THREE.Group();
  const solids: Solid[] = [];
  const parts: Record<Kind, THREE.BufferGeometry[]> = { facade: [], marble: [], paving: [], concrete: [], gold: [], green: [], post: [], glow: [] };
  const put = (k: Kind, g: THREE.BufferGeometry | null | undefined) => { if (g) parts[k].push(g); };

  // ---- the platform: marble paving over a concrete plinth that goes down into the water
  put('concrete', footprintWalls(PLAT, -2, TOP, 8, 8));
  put('paving', footprintCap(PLAT, TOP, 8));

  // ---- perimeter walls: arcaded on the west and north sides, a low sea wall along the south and east
  const outSign = signedArea(PLAT) > 0 ? 1 : -1;
  const wallPiece = (a: P2, b: P2, tall: boolean) => {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.5) return;
    const ox = (outSign * dz) / len, oz = (-outSign * dx) / len;
    const inset = 0.45;
    const cx = (a[0] + b[0]) / 2 - ox * inset, cz = (a[1] + b[1]) / 2 - oz * inset;
    const L = len + 0.6;
    const yaw = Math.atan2(-dz, dx);
    const h = tall ? 3 : 1.1;
    const g = bayBox(L, h, 0.6, 0, TOP, 0);
    g.rotateY(yaw);
    g.translate(cx, 0, cz);
    put(tall ? 'facade' : 'marble', g);
    // coping
    put('marble', boxG(L + 0.1, 0.22, 0.95, cx, TOP + h + 0.11, cz, yaw));
    solids.push({ x: cx, y: TOP + h / 2, z: cz, hx: L / 2, hy: h / 2, hz: 0.35, yaw });
  };
  for (let i = 0; i < PLAT.length; i++) {
    const a = PLAT[i], b = PLAT[(i + 1) % PLAT.length];
    const tall = TALL_EDGE[i];
    if (i === GATE_EDGE) {
      // Two pieces with the gate between them
      const t = (GATE_X - a[0]) / (b[0] - a[0]);
      const dt = GATE_HALF / Math.hypot(b[0] - a[0], b[1] - a[1]);
      const at = (u: number): P2 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
      wallPiece(a, at(t - dt), tall);
      wallPiece(at(t + dt), b, tall);
    } else wallPiece(a, b, tall);
  }
  // Corner piers topped with a ball
  for (let i = 0; i < PLAT.length; i++) {
    const [x, z] = PLAT[i];
    const tall = TALL_EDGE[i] || TALL_EDGE[(i + PLAT.length - 1) % PLAT.length];
    const h = tall ? 3.7 : 1.7;
    put('marble', boxG(0.9, h, 0.9, x, TOP + h / 2, z));
    put('marble', sphere(0.42, x, TOP + h + 0.4, z, 10));
  }

  // ---- the shrine: a white marble hall, a drum and a lathe onion dome, four corner kiosks
  const SH = { x: 11.8, z: -6.8, rot: 0.203 };
  {
    const s: THREE.BufferGeometry[] = [], f: THREE.BufferGeometry[] = [], gd: THREE.BufferGeometry[] = [];
    s.push(boxG(13.6, 0.5, 17.6, 0, TOP + 0.25, 0));
    f.push(bayBox(12, 6, 16, 0, TOP + 0.5, 0));
    s.push(boxG(12.7, 0.4, 16.7, 0, TOP + 6.7, 0));
    s.push(column(4.3, 1.5, 0, TOP + 6.9, 0, 16));
    s.push(column(4.7, 0.25, 0, TOP + 6.9, 0, 16));
    s.push(column(4.5, 0.25, 0, TOP + 8.4, 0, 16));
    s.push(dome(4.2, 7.4, 0, TOP + 8.4, 0, 'onion', seg));
    gd.push(finial(0, TOP + 15.8, 0, 1.2)!);
    // A porch on the south face (towards the causeway) with its own small dome
    s.push(boxG(5.6, 4.2, 1.4, 0, TOP + 2.7, 8.7));
    s.push(boxG(6.2, 0.35, 1.8, 0, TOP + 4.95, 8.7));
    if (!low) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = sx * 5.5, z = sz * 7.5;
        s.push(column(0.55, 2.4, x, TOP + 6.9, z, 8));
        s.push(dome(0.95, 1.3, x, TOP + 9.3, z, 'onion', 12));
        gd.push(finial(x, TOP + 10.5, z, 0.5)!);
      }
    }
    for (const g of s) put('marble', place(g, SH.x, SH.z, SH.rot));
    for (const g of f) put('facade', place(g, SH.x, SH.z, SH.rot));
    for (const g of gd) put('gold', place(g, SH.x, SH.z, SH.rot));
    solids.push({ x: SH.x, y: TOP + 3.5, z: SH.z, hx: 6.3, hy: 3.5, hz: 8.3, yaw: SH.rot });
  }

  // ---- the hall block to the north: a plainer arcaded block with three small domes
  {
    const B = { x: 12.6, z: -26, rot: 0.04 };
    const s: THREE.BufferGeometry[] = [], f: THREE.BufferGeometry[] = [], gd: THREE.BufferGeometry[] = [];
    s.push(boxG(12.8, 0.5, 12.8, 0, TOP + 0.25, 0));
    f.push(bayBox(12, 6, 12, 0, TOP + 0.5, 0));
    s.push(boxG(12.6, 0.4, 12.6, 0, TOP + 6.7, 0));
    for (const x of [-3.6, 0, 3.6]) {
      s.push(column(1.7, 0.7, x, TOP + 6.9, 0, 12));
      s.push(dome(1.7, 2.2, x, TOP + 7.6, 0, 'hemi', Math.max(12, seg - 8)));
      gd.push(finial(x, TOP + 9.7, 0, 0.55)!);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * 5.7, z = sz * 5.7;
      s.push(column(0.5, 7.6, x, TOP + 0.5, z, 8));
      s.push(dome(0.85, 1.2, x, TOP + 8.1, z, 'onion', 12));
      gd.push(finial(x, TOP + 9.2, z, 0.45)!);
    }
    for (const g of s) put('marble', place(g, B.x, B.z, B.rot));
    for (const g of f) put('facade', place(g, B.x, B.z, B.rot));
    for (const g of gd) put('gold', place(g, B.x, B.z, B.rot));
    solids.push({ x: B.x, y: TOP + 3.5, z: B.z, hx: 6.4, hy: 3.5, hz: 6.4, yaw: B.rot });
  }

  // ---- minarets: a square base, an octagonal shaft that tapers, a balcony, an upper shaft, a domed cupola
  const minaret = (x: number, z: number, H: number, b: number) => {
    const y0 = TOP;
    put('marble', boxG(b, 0.28 * H, b, x, y0 + 0.14 * H, z));
    put('marble', boxG(b * 1.18, 0.4, b * 1.18, x, y0 + 0.28 * H, z));
    put('marble', column(b * 0.4, 0.48 * H, x, y0 + 0.28 * H + 0.2, z, 8, b * 0.29));
    const yb = y0 + 0.76 * H;
    put('marble', column(b * 0.8, 0.4, x, yb, z, 12));
    put('marble', column(b * 0.72, 0.3, x, yb + 0.4, z, 12));
    put('marble', column(b * 0.26, 0.14 * H, x, yb + 0.7, z, 8, b * 0.22));
    put('marble', dome(b * 0.4, 0.06 * H, x, yb + 0.7 + 0.14 * H, z, 'onion', 12));
    put('gold', finial(x, yb + 0.7 + 0.2 * H, z, 0.025 * H)!);
    solids.push({ x, y: y0 + H / 2, z, hx: b * 0.55, hy: H / 2, hz: b * 0.55 });
  };
  minaret(23.5, -8, 26, 2.6);
  minaret(-11, 33.8, 14, 1.8);
  minaret(4.2, 36.2, 14, 1.8);

  // ---- the gate: two pillars with domes, green flags above
  const gateZ = (x: number) => {
    const a = PLAT[GATE_EDGE], b = PLAT[(GATE_EDGE + 1) % PLAT.length];
    return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]) - 0.45;
  };
  const gateXs = [GATE_X - GATE_HALF - 0.4, GATE_X + GATE_HALF + 0.4];
  for (const x of gateXs) {
    const z = gateZ(x);
    put('marble', boxG(0.9, 4, 0.9, x, TOP + 2, z));
    put('marble', boxG(1.2, 0.3, 1.2, x, TOP + 4.1, z));
    put('marble', dome(0.7, 0.9, x, TOP + 4.25, z, 'onion', 12));
    put('glow', sphere(0.2, x, TOP + 3.2, z + 0.5, 8));
    solids.push({ x, y: TOP + 2, z, hx: 0.5, hy: 2, hz: 0.5 });
  }

  // ---- green flags on tall poles
  if (!low) {
    const flags: [number, number, number, number, number][] = [
      [gateXs[0], gateZ(gateXs[0]), 5.2, 2.6, 0.5],
      [gateXs[1], gateZ(gateXs[1]), 5.2, 2.6, -0.4],
      [PLAT[0][0], PLAT[0][1], 3.7, 2.0, 0.2],
      [PLAT[5][0], PLAT[5][1], 3.7, 2.0, 2.9],
      [PLAT[3][0], PLAT[3][1], 1.7, 2.0, 1.2],
      [PLAT[4][0], PLAT[4][1], 1.7, 2.0, 2.2],
    ];
    for (const [x, z, y0, h, yaw] of flags) {
      const base = TOP + y0 + 0.6;
      put('gold', new THREE.CylinderGeometry(0.05, 0.06, h + 1.4, 6).translate(x, base + (h + 1.4) / 2 - 0.4, z));
      put('green', flagG(x, base + h + 0.9, z, yaw));
    }
  }

  // ---- the causeway: deck, rails, piles in the sea, lamp posts
  put('concrete', ribbon([[-DECK_HALF, 0.08], [DECK_HALF, 0.08], [DECK_HALF, -0.1], [DECK_HALF - 0.3, -0.58], [-DECK_HALF + 0.3, -0.58], [-DECK_HALF, -0.1]], 0));
  for (const side of [-1, 1]) {
    const o = side * RAIL_OFF;
    put('marble', ribbon([[-0.045, 0.93], [0.045, 0.93], [0.045, 1.03], [-0.045, 1.03]], o));
    put('marble', ribbon([[-0.03, 0.5], [0.03, 0.5], [0.03, 0.56], [-0.03, 0.56]], o));
    const step = low ? 6 : 3;
    for (let s = 0; s <= WLEN; s += step) {
      const f = wayAt(s);
      put('marble', boxG(0.1, 0.95, 0.1, f.x + f.nx * o, 0.08 + 0.475, f.z + f.nz * o, Math.atan2(-f.tz, f.tx)));
    }
  }
  // Rail collision, in 12 m pieces that follow the curve
  for (let s = 0; s < WLEN; s += 12) {
    const s1 = Math.min(WLEN, s + 12);
    const a = wayAt(s), b = wayAt(s1), m = wayAt((s + s1) / 2);
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    for (const side of [-1, 1]) {
      solids.push({ x: (a.x + b.x) / 2 + m.nx * side * RAIL_OFF, y: 0.55, z: (a.z + b.z) / 2 + m.nz * side * RAIL_OFF, hx: 0.08, hy: 0.55, hz: len / 2 + 0.2, yaw });
    }
    // The deck you walk on: most of the causeway is over the sea, where the map has no ground to stand on.
    solids.push({ x: (a.x + b.x) / 2, y: 0.08 - 0.3, z: (a.z + b.z) / 2, hx: DECK_HALF, hy: 0.3, hz: len / 2 + 0.2, yaw });
  }
  if (!low) {
    for (let s = SEA_FROM; s <= SEA_TO; s += 9) {
      const f = wayAt(s);
      for (const side of [-1, 1]) {
        put('concrete', new THREE.CylinderGeometry(0.3, 0.34, 3, 8).translate(f.x + f.nx * side * 1.55, -1.95, f.z + f.nz * side * 1.55));
      }
      // A cross beam under the deck on each pile pair
      put('concrete', boxG(3.9, 0.3, 0.5, f.x, -0.7, f.z, Math.atan2(-f.nz, f.nx)));
    }
  }
  // Lamp posts every 30 m, alternating sides, the head leaning over the walkway
  for (let s = 16, k = 0; s < WLEN; s += low ? 60 : 30, k++) {
    const f = wayAt(s);
    const side = k % 2 ? 1 : -1;
    const bx = f.x + f.nx * side * (RAIL_OFF - 0.25), bz = f.z + f.nz * side * (RAIL_OFF - 0.25);
    put('post', new THREE.CylinderGeometry(0.07, 0.1, 5.2, 6).translate(bx, 0.08 + 2.6, bz));
    const hx = bx - f.nx * side * 1.1, hz = bz - f.nz * side * 1.1;
    put('post', boxG(1.2, 0.07, 0.07, (bx + hx) / 2, 5.25, (bz + hz) / 2, Math.atan2(-f.nz, f.nx)));
    put('glow', boxG(0.55, 0.12, 0.26, hx, 5.2, hz, Math.atan2(-f.nz, f.nx)));
  }

  // ---- materials and meshes
  const arcade = arcadeTex();
  const marbleMap = marbleTex();
  const pave = pavingTex();
  const mats: Record<Kind, THREE.MeshStandardMaterial> = {
    facade: new THREE.MeshStandardMaterial({ map: arcade.map, emissiveMap: arcade.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.7, metalness: 0 }),
    marble: new THREE.MeshStandardMaterial({ map: marbleMap, roughness: 0.42, metalness: 0.02, emissive: 0xffead0, emissiveIntensity: 0.07, side: THREE.DoubleSide }),
    paving: new THREE.MeshStandardMaterial({ map: pave, roughness: 0.75, metalness: 0, emissive: 0xffd9a0, emissiveIntensity: 0 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xb2ada1, roughness: 0.9, metalness: 0 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9aa45, roughness: 0.32, metalness: 0.85, emissive: 0x6a4a10, emissiveIntensity: 0 }),
    green: new THREE.MeshStandardMaterial({ color: 0x1f8c4f, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x0f5a2c, emissiveIntensity: 0 }),
    post: new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.6, metalness: 0.6 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x2a2620, emissive: 0xffd49a, emissiveIntensity: 0.05, roughness: 0.5 }),
  };
  const solid = (k: Kind) => k !== 'glow' && k !== 'green';
  for (const k of Object.keys(parts) as Kind[]) {
    const geo = merge(parts[k]);
    if (!geo) continue;
    const m = new THREE.Mesh(geo, mats[k]);
    m.castShadow = ctx.shadows && solid(k);
    m.receiveShadow = ctx.shadows && (k === 'paving' || k === 'concrete' || k === 'facade' || k === 'marble');
    group.add(m);
  }

  return {
    group,
    solids,
    // The platform floor (the island is partly sea on the map).
    meshes: [prismCollider(PLAT, TOP)],
    tick(_dt, night) {
      // Floodlit once it is dark: the marble glows warm, the arches are lit from behind, the lamps come on
      const k = Math.max(0, (night - 0.3) / 0.7);
      mats.facade.emissiveIntensity = 0.95 * k;
      mats.marble.emissiveIntensity = 0.07 + 0.2 * k;
      mats.green.emissiveIntensity = 0.8 * k;
      mats.paving.emissiveIntensity = 0.1 * k;
      mats.gold.emissiveIntensity = 0.5 * k;
      mats.glow.emissiveIntensity = 0.05 + 3.2 * k;
    },
  };
}

export const hajiAli: LandmarkDef = {
  id: 'haji-ali',
  name: 'Haji Ali Dargah',
  hide: [48741850, 384553865, 970357483, 1349899600],
  site: { x: -3580.8, z: 3875.4, yaw: 0, w: 64, d: 86 },
  radius: 1400,
  build,
};
