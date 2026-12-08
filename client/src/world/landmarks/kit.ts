import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Shared pieces for the landmark models: stone textures drawn on canvases (no image files), pointed
 * arches, domes, footprint walls with tiled facades, roof caps and the collision prism of a footprint.
 */

export type P2 = [number, number];

// ---------------------------------------------------------------- geometry helpers
export function merge(list: (THREE.BufferGeometry | null | undefined)[]) {
  const geos = list.filter((g): g is THREE.BufferGeometry => !!g).map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of geos) {
    // mergeGeometries needs the same attributes everywhere.
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((g.getAttribute('position').count) * 2), 2));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
  }
  return geos.length ? mergeGeometries(geos, false) : null;
}

/** A box with its centre at (x, y, z), optionally turned about y. */
export function box(w: number, h: number, d: number, x: number, y: number, z: number, rotY = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

/** An upright prism (octagonal turret, column) standing on y0. */
export function column(r: number, h: number, x: number, y0: number, z: number, sides = 8, rTop = r) {
  const g = new THREE.CylinderGeometry(rTop, r, h, sides, 1);
  if (sides === 8) g.rotateY(Math.PI / 8);
  g.translate(x, y0 + h / 2, z);
  return g;
}

/**
 * A dome as a lathe. `kind`: 'hemi' a half sphere, 'onion' bulging past its base then drawn to a point,
 * 'pointed' a slightly pointed (Gothic / Indo-Saracenic) profile. Base radius r, height h, standing on y0.
 */
export function dome(r: number, h: number, x: number, y0: number, z: number, kind: 'hemi' | 'onion' | 'pointed' = 'hemi', segs = 24) {
  const pts: THREE.Vector2[] = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let rr: number, yy: number;
    if (kind === 'onion') {
      // Bulge to 1.15 r at a third of the way up, then a long concave neck to the tip.
      const a = t * Math.PI;
      rr = r * (t < 0.35 ? 1 + 0.15 * Math.sin((t / 0.35) * (Math.PI / 2)) : 1.15 * Math.pow(Math.cos(((t - 0.35) / 0.65) * (Math.PI / 2)), 1.25));
      yy = h * t;
      void a;
    } else if (kind === 'pointed') {
      const a = t * (Math.PI / 2);
      rr = r * Math.cos(a);
      yy = h * Math.pow(Math.sin(a), 0.85);
    } else {
      const a = t * (Math.PI / 2);
      rr = r * Math.cos(a);
      yy = h * Math.sin(a);
    }
    pts.push(new THREE.Vector2(Math.max(0.001, rr), yy));
  }
  const g = new THREE.LatheGeometry(pts, segs);
  g.translate(x, y0, z);
  return g;
}

/** A finial: a stack of small spheres and a spike. */
export function finial(x: number, y0: number, z: number, s = 1) {
  return merge([
    sphere(0.35 * s, x, y0 + 0.3 * s, z),
    sphere(0.22 * s, x, y0 + 0.85 * s, z),
    cone(0.12 * s, 1.1 * s, x, y0 + 1.05 * s, z),
  ]);
}

export function sphere(r: number, x: number, y: number, z: number, segs = 10) {
  const g = new THREE.SphereGeometry(r, segs, Math.max(6, segs - 4));
  g.translate(x, y, z);
  return g;
}

export function cone(r: number, h: number, x: number, y0: number, z: number, sides = 8) {
  const g = new THREE.ConeGeometry(r, h, sides);
  g.translate(x, y0 + h / 2, z);
  return g;
}

/**
 * The outline of a slab of width w and height h (centred on x 0, standing on y 0) with a pointed arch
 * opening of width aw rising to ah (springing at ah - aw * 0.55), as one contour. Extrude it to get a
 * wall with a passage through it.
 */
export function archedWallShape(w: number, h: number, aw: number, ah: number, cx = 0) {
  const s = new THREE.Shape();
  const half = aw / 2, spring = ah - aw * 0.62;
  s.moveTo(-w / 2, 0);
  s.lineTo(cx - half, 0);
  s.lineTo(cx - half, spring);
  // Two circular arcs meeting at the apex (a two-centred pointed arch).
  s.quadraticCurveTo(cx - half, ah - aw * 0.12, cx, ah);
  s.quadraticCurveTo(cx + half, ah - aw * 0.12, cx + half, spring);
  s.lineTo(cx + half, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h);
  s.lineTo(-w / 2, h);
  s.lineTo(-w / 2, 0);
  return s;
}

/** Extrudes a shape drawn in the x-y plane `depth` metres along z, centred on z = zc; UVs are metres / tile. */
export function extrude(shape: THREE.Shape, depth: number, zc: number, tile = 4, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 10 });
  g.translate(0, 0, zc - depth / 2);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
  return g;
}

/**
 * Box-projected UVs in metres / tile from each vertex's position and normal (walls take x or z with y,
 * flat faces x with z), so stone blocks keep one size on every piece of a merged model.
 */
export function projectUV(g: THREE.BufferGeometry, tile: number) {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ay > ax && ay > az) uv.set([x / tile, z / tile], i * 2);
    else if (ax > az) uv.set([z / tile, y / tile], i * 2);
    else uv.set([x / tile, y / tile], i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Flat-shaded copy (each triangle its own normal): ribbed domes, octagonal drums. */
export function facet(g: THREE.BufferGeometry) {
  const f = g.index ? g.toNonIndexed() : g;
  f.deleteAttribute('normal');
  f.computeVertexNormals();
  return f;
}

/** Mirrors a geometry across x = 0 (keeps faces facing out). */
export function mirrorX(g: THREE.BufferGeometry) {
  const m = g.clone();
  m.scale(-1, 1, 1);
  // Scaling by -1 turns the triangles inside out: swap two corners of each.
  const src = m.index ? m.toNonIndexed() : m;
  const p = src.getAttribute('position') as THREE.BufferAttribute;
  const nm = src.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uv = src.getAttribute('uv') as THREE.BufferAttribute | undefined;
  for (const a of [p, nm, uv]) {
    if (!a) continue;
    for (let i = 0; i < a.count; i += 3) {
      for (let k = 0; k < a.itemSize; k++) {
        const t = a.getComponent(i + 1, k);
        a.setComponent(i + 1, k, a.getComponent(i + 2, k));
        a.setComponent(i + 2, k, t);
      }
    }
  }
  return src;
}

// ---------------------------------------------------------------- footprints
export function signedArea(pts: P2[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length];
    a += x0 * z1 - x1 * z0;
  }
  return a / 2;
}

/** World footprint (flat x, z list) into the landmark's local frame. */
export function toLocal(flat: number[], site: { x: number; z: number; yaw: number }): P2[] {
  const c = Math.cos(site.yaw), s = Math.sin(site.yaw);
  const out: P2[] = [];
  for (let i = 0; i < flat.length; i += 2) {
    const dx = flat[i] - site.x, dz = flat[i + 1] - site.z;
    // Inverse of world = site + (x c + z s, -x s + z c).
    out.push([dx * c - dz * s, dx * s + dz * c]);
  }
  return out;
}

/**
 * Walls round a footprint from y0 to y1, facing out, with UVs in tiles: u along the wall (tileW metres
 * per tile, continuing round the building), v up (tileH per tile, from y0).
 */
export function footprintWalls(pts: P2[], y0: number, y1: number, tileW: number, tileH: number) {
  const ring = signedArea(pts) > 0 ? pts : [...pts].reverse();
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  let u = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    // With a positive (counter-clockwise in x-z) ring, outward is to the left of travel in x-z, i.e. (dz, -dx).
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const u0 = u / tileW, u1 = (u + len) / tileW, v1 = (y1 - y0) / tileH;
    const A = [ax, y0, az, u0, 0], B = [bx, y0, bz, u1, 0], C = [bx, y1, bz, u1, v1], D = [ax, y1, az, u0, v1];
    for (let [p0, p1, p2] of [[A, B, C], [A, C, D]]) {
      // Face normal of the triangle; flip it if it points into the building.
      const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
      const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
      const fx = e1y * e2z - e1z * e2y, fz = e1x * e2y - e1y * e2x;
      if (fx * nx + fz * nz < 0) [p1, p2] = [p2, p1];
      for (const q of [p0, p1, p2]) {
        pos.push(q[0], q[1], q[2]);
        uv.push(q[3], q[4]);
        nor.push(nx, 0, nz);
      }
    }
    u += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** A flat cap (roof or floor) over a footprint at height y, facing up; UVs in metres / tile. */
export function footprintCap(pts: P2[], y: number, tile = 6) {
  const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  for (const [a, b, c] of tris) {
    const A = pts[a], B = pts[b], C = pts[c];
    // Upward: the y of (B - A) x (C - A) must be positive.
    const up = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) > 0;
    for (const P of up ? [A, B, C] : [A, C, B]) {
      pos.push(P[0], y, P[1]);
      uv.push(P[0] / tile, P[1] / tile);
      nor.push(0, 1, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** Collision prism of a footprint (walls and roof), local frame. */
export function prismCollider(pts: P2[], h: number) {
  const g = merge([footprintWalls(pts, 0, h, 10, 10), footprintCap(pts, h)])!;
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const vertices = new Float32Array(p.array as ArrayLike<number>);
  const indices = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) indices[i] = i;
  return { vertices, indices };
}

/** Points every `step` metres along a footprint's edges (pinnacles, merlons), with the edge's outward normal. */
export function alongEdges(pts: P2[], step: number, inset = 0) {
  const ring = signedArea(pts) > 0 ? pts : [...pts].reverse();
  const out: { x: number; z: number; nx: number; nz: number }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < step * 0.6) continue;
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      out.push({ x: ax + (bx - ax) * t - nx * inset, z: az + (bz - az) * t - nz * inset, nx, nz });
    }
  }
  return out;
}

// ---------------------------------------------------------------- textures
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toTex(c: HTMLCanvasElement, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Ashlar stone: blocks with fine joints and a little colour variation. */
export function ashlar(base: string, seed: number, rows = 8, size = 512) {
  const { c, g } = canvas(size, size);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  const r = rand(seed);
  const rh = size / rows;
  for (let y = 0; y < rows; y++) {
    let x = y % 2 ? -rh * 0.8 : 0;
    while (x < size) {
      const w = rh * (1.4 + r() * 1.3);
      const shade = 0.88 + r() * 0.2;
      g.fillStyle = `rgba(${shade > 1 ? 255 : 0},${shade > 1 ? 255 : 0},${shade > 1 ? 255 : 0},${Math.abs(1 - shade) * 0.6})`;
      g.fillRect(x, y * rh, w, rh);
      g.fillStyle = 'rgba(60,45,30,0.35)';
      g.fillRect(x, y * rh, 1.5, rh);
      x += w;
    }
    g.fillStyle = 'rgba(60,45,30,0.4)';
    g.fillRect(0, y * rh, size, 1.5);
  }
  // Weathering: soft dark streaks from the top (the monsoon look).
  for (let i = 0; i < 40; i++) {
    const x = r() * size, w = 4 + r() * 18;
    const grad = g.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, 'rgba(40,40,35,0.18)');
    grad.addColorStop(1, 'rgba(40,40,35,0)');
    g.fillStyle = grad;
    g.fillRect(x, 0, w, size * (0.3 + r() * 0.7));
  }
  return toTex(c);
}

function pointedArchPath(g: CanvasRenderingContext2D, cx: number, bottom: number, w: number, h: number) {
  const half = w / 2, spring = bottom - h + w * 0.62;
  g.beginPath();
  g.moveTo(cx - half, bottom);
  g.lineTo(cx - half, spring);
  g.quadraticCurveTo(cx - half, bottom - h + w * 0.12, cx, bottom - h);
  g.quadraticCurveTo(cx + half, bottom - h + w * 0.12, cx + half, spring);
  g.lineTo(cx + half, bottom);
  g.closePath();
}

export interface FacadeTex {
  map: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  /** Metres of wall one tile covers. */
  tileW: number;
  tileH: number;
}

/**
 * Victorian Gothic bay (CSMT): sandstone with bands of blue-grey basalt, a tall pointed window with
 * white stone tracery and a roundel above, one storey per tile.
 */
export function gothicBay(seed = 7): FacadeTex {
  const S = 512;
  const { c, g } = canvas(S, S);
  const stone = ashlar('#c9a47a', seed, 10, S).image as HTMLCanvasElement;
  g.drawImage(stone, 0, 0);
  // Blue-grey basalt bands and a cornice line.
  g.fillStyle = '#6f7b80';
  g.fillRect(0, S - 46, S, 46);
  g.fillRect(0, 34, S, 14);
  g.fillStyle = '#e8e0cf';
  g.fillRect(0, 26, S, 8);
  g.fillRect(0, S - 54, S, 8);
  // Pilasters at the bay edges.
  g.fillStyle = 'rgba(232,224,207,0.9)';
  g.fillRect(0, 48, 18, S - 102);
  g.fillRect(S - 18, 48, 18, S - 102);
  // The window: white surround, dark glass, tracery.
  const cx = S / 2, bottom = S - 70, w = 180, h = 330;
  g.fillStyle = '#efe7d6';
  pointedArchPath(g, cx, bottom + 10, w + 36, h + 28);
  g.fill();
  g.fillStyle = '#7d5a3c';
  pointedArchPath(g, cx, bottom + 4, w + 14, h + 10);
  g.fill();
  g.fillStyle = '#26303a';
  pointedArchPath(g, cx, bottom, w, h);
  g.fill();
  g.strokeStyle = '#efe7d6';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(cx, bottom);
  g.lineTo(cx, bottom - h + 70);
  g.moveTo(cx - w / 2, bottom - 120);
  g.lineTo(cx + w / 2, bottom - 120);
  g.stroke();
  g.beginPath();
  g.arc(cx, bottom - h + 82, 30, 0, Math.PI * 2);
  g.stroke();
  // Emissive: lit glass at night, a warm glow in most windows.
  const e = canvas(S, S);
  e.g.fillStyle = '#000';
  e.g.fillRect(0, 0, S, S);
  if (rand(seed * 3)() < 0.85) {
    e.g.fillStyle = '#ffcf86';
    pointedArchPath(e.g, cx, bottom, w, h);
    e.g.fill();
    e.g.strokeStyle = '#000';
    e.g.lineWidth = 7;
    e.g.beginPath();
    e.g.moveTo(cx, bottom);
    e.g.lineTo(cx, bottom - h + 70);
    e.g.moveTo(cx - w / 2, bottom - 120);
    e.g.lineTo(cx + w / 2, bottom - 120);
    e.g.stroke();
  }
  return { map: toTex(c), emissive: toTex(e.c), tileW: 6, tileH: 6.5 };
}

/**
 * Indo-Saracenic hotel bay (the Taj): cream stone, a round-headed window with a deep red surround and a
 * white balcony rail, one storey per tile.
 */
export function palaceBay(seed = 11): FacadeTex {
  const S = 512;
  const { c, g } = canvas(S, S);
  const stone = ashlar('#e6d6b6', seed, 8, S).image as HTMLCanvasElement;
  g.drawImage(stone, 0, 0);
  g.fillStyle = 'rgba(255,250,240,0.55)';
  g.fillRect(0, 0, S, 22);
  const cx = S / 2, bottom = S - 96, w = 200, h = 300;
  // Red-brown arch surround with a white keystone line.
  g.fillStyle = '#a2472d';
  g.beginPath();
  g.moveTo(cx - w / 2 - 26, bottom + 6);
  g.lineTo(cx - w / 2 - 26, bottom - h + w / 2 + 10);
  g.arc(cx, bottom - h + w / 2 + 10, w / 2 + 26, Math.PI, 0);
  g.lineTo(cx + w / 2 + 26, bottom + 6);
  g.closePath();
  g.fill();
  g.fillStyle = '#2a2724';
  g.beginPath();
  g.moveTo(cx - w / 2, bottom);
  g.lineTo(cx - w / 2, bottom - h + w / 2 + 10);
  g.arc(cx, bottom - h + w / 2 + 10, w / 2, Math.PI, 0);
  g.lineTo(cx + w / 2, bottom);
  g.closePath();
  g.fill();
  // Window bars (French windows) and a fanlight.
  g.strokeStyle = '#d8cdb8';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(cx, bottom);
  g.lineTo(cx, bottom - h + w / 2 + 10);
  g.moveTo(cx - w / 2, bottom - h + w / 2 + 10);
  g.lineTo(cx + w / 2, bottom - h + w / 2 + 10);
  g.stroke();
  // Balcony: a white slab and balusters.
  g.fillStyle = '#f4efe6';
  g.fillRect(cx - w / 2 - 40, bottom, w + 80, 16);
  g.fillRect(cx - w / 2 - 40, bottom - 60, w + 80, 8);
  for (let x = cx - w / 2 - 36; x < cx + w / 2 + 40; x += 16) g.fillRect(x, bottom - 52, 6, 52);
  // Floor band.
  g.fillStyle = '#c9b48f';
  g.fillRect(0, S - 30, S, 30);
  const e = canvas(S, S);
  e.g.fillStyle = '#000';
  e.g.fillRect(0, 0, S, S);
  e.g.fillStyle = '#ffd59a';
  e.g.beginPath();
  e.g.moveTo(cx - w / 2, bottom);
  e.g.lineTo(cx - w / 2, bottom - h + w / 2 + 10);
  e.g.arc(cx, bottom - h + w / 2 + 10, w / 2, Math.PI, 0);
  e.g.lineTo(cx + w / 2, bottom);
  e.g.closePath();
  e.g.fill();
  return { map: toTex(c), emissive: toTex(e.c), tileW: 5.5, tileH: 4.2 };
}

/** A carved lattice (jali) band: stone with a repeating pierced pattern drawn dark. */
export function jali(base: string, seed = 3) {
  const S = 256;
  const { c, g } = canvas(S, S);
  g.drawImage(ashlar(base, seed, 4, S).image as HTMLCanvasElement, 0, 0);
  g.fillStyle = 'rgba(40,30,20,0.75)';
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
    const px = x * 32 + 16, py = y * 64 + 32;
    g.beginPath();
    g.ellipse(px, py, 9, 22, 0, 0, Math.PI * 2);
    g.fill();
  }
  return toTex(c);
}

/** Stone material from a texture; `repeat` metres per tile is baked into the UVs, not here. */
export function stoneMat(map: THREE.Texture, opts: { emissive?: THREE.Texture; rough?: number; color?: number } = {}) {
  return new THREE.MeshStandardMaterial({
    map,
    color: opts.color ?? 0xffffff,
    roughness: opts.rough ?? 0.88,
    metalness: 0,
    emissiveMap: opts.emissive ?? null,
    emissive: new THREE.Color(opts.emissive ? 0xffffff : 0x000000),
    emissiveIntensity: 0,
  });
}

export function shadowed<T extends THREE.Object3D>(o: T, cast: boolean) {
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) {
      m.castShadow = cast;
      m.receiveShadow = cast;
    }
  });
  return o;
}
