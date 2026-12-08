import * as THREE from 'three';
import { PAVEMENT_HEIGHT, pavementWidth } from './RoadNetwork.ts';

/** Minimal geometry sink (builders.ts GeoBuilder satisfies it). */
export interface GeoSink {
  readonly count: number;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number;
  tri(a: number, b: number, c: number): void;
}

export interface FootpathSinks {
  top: GeoSink;
  /** Kerb faces: one mesh with an atlas (painted black and yellow on main roads, plain concrete elsewhere). */
  kerb: GeoSink;
}

/** Atlas rows (v ranges, padded against filtering bleed): plain concrete below, painted above. */
export const KERB_PLAIN: [number, number] = [0.03, 0.47];
export const KERB_PAINTED: [number, number] = [0.53, 0.97];

/** Road surface height (ribbons are drawn at 0.04). */
const ROAD_Y = 0.04;
/** Footpaths are checked for buildings and crossing roads every this many metres. */
const STEP = 2;

/**
 * Raised footpaths with kerb faces on both sides of a road (SPRINT_STREETS §1).
 * `free(x, z)` says whether the middle of the footpath at (x, z) is open ground (not inside a building
 * or on another road's carriageway); the footpath stops where it isn't.
 */
export function buildFootpaths(
  out: FootpathSinks, p: number[], w: number, painted: boolean, heightBias: number, free: (x: number, z: number) => boolean,
) {
  const pw = pavementWidth(w);
  const n = p.length / 2;
  if (!pw || n < 2) return;
  const h = PAVEMENT_HEIGHT + heightBias;
  // Miter normals at each vertex (left of travel, like builders.ts edges()).
  const nx: number[] = [], nz: number[] = [], miter: number[] = [];
  for (let i = 0; i < n; i++) {
    let ax = 0, az = 0, px = 0, pz = 0;
    if (i > 0) {
      const dx = p[i * 2] - p[i * 2 - 2], dz = p[i * 2 + 1] - p[i * 2 - 1];
      const l = Math.hypot(dx, dz) || 1;
      px = -dz / l; pz = dx / l;
      ax += px; az += pz;
    }
    if (i < n - 1) {
      const dx = p[i * 2 + 2] - p[i * 2], dz = p[i * 2 + 3] - p[i * 2 + 1];
      const l = Math.hypot(dx, dz) || 1;
      const qx = -dz / l, qz = dx / l;
      if (i === 0) { px = qx; pz = qz; }
      ax += qx; az += qz;
    }
    const l = Math.hypot(ax, az) || 1;
    nx.push(ax / l); nz.push(az / l);
    miter.push(Math.min(2.5, 1 / Math.max(0.2, (ax / l) * px + (az / l) * pz)));
  }
  const kerb = out.kerb;
  const kv = painted ? KERB_PAINTED : KERB_PLAIN;
  for (const side of [1, -1]) {
    const inner = (w / 2) * side, outer = (w / 2 + pw) * side, mid = (w / 2 + pw / 2) * side;
    const at = (i: number, off: number) => [p[i * 2] + nx[i] * off * miter[i], p[i * 2 + 1] + nz[i] * off * miter[i]] as const;
    // Run state: the footpath piece currently being extended.
    let run: { ix: number; iz: number; ox: number; oz: number; dist: number } | null = null;
    let acc = 0;
    const close = (ix: number, iz: number, ox: number, oz: number) => {
      if (!run) return;
      cap(kerb, ox, oz, ix, iz, h);
      run = null;
    };
    for (let i = 0; i < n - 1; i++) {
      const [ia0x, ia0z] = at(i, inner), [ib0x, ib0z] = at(i + 1, inner);
      const [oa0x, oa0z] = at(i, outer), [ob0x, ob0z] = at(i + 1, outer);
      const [ma0x, ma0z] = at(i, mid), [mb0x, mb0z] = at(i + 1, mid);
      const segLen = Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]);
      if (segLen < 0.05) continue;
      const k = Math.max(1, Math.ceil(segLen / STEP));
      // Within one segment offset points are collinear, so a run inside it is a single quad.
      let pieceStart = -1;
      const emit = (j0: number, j1: number) => {
        const f0 = j0 / k, f1 = j1 / k;
        const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
        const i0x = lerp(ia0x, ib0x, f0), i0z = lerp(ia0z, ib0z, f0), i1x = lerp(ia0x, ib0x, f1), i1z = lerp(ia0z, ib0z, f1);
        const o0x = lerp(oa0x, ob0x, f0), o0z = lerp(oa0z, ob0z, f0), o1x = lerp(oa0x, ob0x, f1), o1z = lerp(oa0z, ob0z, f1);
        if (!run) {
          run = { ix: i0x, iz: i0z, ox: o0x, oz: o0z, dist: acc + segLen * f0 };
          cap(kerb, i0x, i0z, o0x, o0z, h);
        }
        const d0 = acc + segLen * f0, d1 = acc + segLen * f1;
        hquad(out.top, i0x, i0z, o0x, o0z, o1x, o1z, i1x, i1z, h);
        // Kerb face towards the road, back face towards the buildings.
        vquad(kerb, i0x, i0z, i1x, i1z, ROAD_Y, h, -nx[i] * side, -nz[i] * side, d0, d1, kv);
        vquad(kerb, o0x, o0z, o1x, o1z, 0, h, nx[i] * side, nz[i] * side, d0, d1, KERB_PLAIN);
        run.ix = i1x; run.iz = i1z; run.ox = o1x; run.oz = o1z;
      };
      for (let j = 0; j <= k; j++) {
        const f = j / k;
        const ok = free(ma0x + (mb0x - ma0x) * f, ma0z + (mb0z - ma0z) * f);
        if (ok && pieceStart < 0) pieceStart = j;
        if ((!ok || j === k) && pieceStart >= 0) {
          const end = ok ? j : j - 1;
          if (end > pieceStart) emit(pieceStart, end);
          else if (run) {
            const r = run as { ix: number; iz: number; ox: number; oz: number };
            close(r.ix, r.iz, r.ox, r.oz);
          }
          if (!ok && run) {
            const r = run as { ix: number; iz: number; ox: number; oz: number };
            close(r.ix, r.iz, r.ox, r.oz);
          }
          pieceStart = -1;
        }
      }
      acc += segLen;
    }
    if (run) {
      const r = run as { ix: number; iz: number; ox: number; oz: number };
      close(r.ix, r.iz, r.ox, r.oz);
    }
  }
}

/** Horizontal quad facing up, whatever the winding of the input. */
export function hquad(b: GeoSink, ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number, y: number) {
  const s = b.count;
  b.vert(ax, y, az, 0, 1, 0, ax / 2, az / 2);
  b.vert(bx, y, bz, 0, 1, 0, bx / 2, bz / 2);
  b.vert(cx, y, cz, 0, 1, 0, cx / 2, cz / 2);
  b.vert(dx, y, dz, 0, 1, 0, dx / 2, dz / 2);
  // Normal y of (B-A)×(C-A)
  const up = (bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0;
  if (up) { b.tri(s, s + 1, s + 2); b.tri(s, s + 2, s + 3); }
  else { b.tri(s, s + 2, s + 1); b.tri(s, s + 3, s + 2); }
}

/** Vertical quad from (x0,z0) to (x1,z1), facing (fx, fz). */
export function vquad(b: GeoSink, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, fx: number, fz: number, u0: number, u1: number, v: [number, number] = KERB_PLAIN) {
  const dx = x1 - x0, dz = z1 - z0;
  if (dx * dx + dz * dz < 1e-6) return;
  const l = Math.hypot(fx, fz) || 1;
  fx /= l; fz /= l;
  const s = b.count;
  b.vert(x0, y0, z0, fx, 0, fz, u0, v[0]);
  b.vert(x1, y0, z1, fx, 0, fz, u1, v[0]);
  b.vert(x1, y1, z1, fx, 0, fz, u1, v[1]);
  b.vert(x0, y1, z0, fx, 0, fz, u0, v[1]);
  // (B-A)×(C-A) is proportional to (-dz, 0, dx)
  if (-dz * fx + dx * fz > 0) { b.tri(s, s + 1, s + 2); b.tri(s, s + 2, s + 3); }
  else { b.tri(s, s + 2, s + 1); b.tri(s, s + 3, s + 2); }
}

/** End face of a footpath run (between its inner and outer corners). */
function cap(kerb: GeoSink, ax: number, az: number, bx: number, bz: number, h: number) {
  // Facing: either way is fine for a 15 cm face; draw both so it is never culled.
  const dx = bx - ax, dz = bz - az;
  vquad(kerb, ax, az, bx, bz, 0, h, -dz, dx, 0, 1);
  vquad(kerb, ax, az, bx, bz, 0, h, dz, -dx, 0, 1);
}

// ---------------------------------------------------------------- materials
let cached: { top: THREE.Material; kerb: THREE.Material } | null = null;

/** Kerb atlas: plain concrete in the bottom half, black/yellow blocks (0.5 m each, u = metres) in the top half. */
function kerbTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  // Canvas y runs down, texture v runs up: rows 0-15 are the painted (top) half.
  ctx.fillStyle = '#f1c40f';
  ctx.fillRect(0, 0, 64, 16);
  ctx.fillStyle = '#1d1d1d';
  ctx.fillRect(64, 0, 64, 16);
  ctx.fillStyle = '#a7a39b';
  ctx.fillRect(0, 16, 128, 16);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(126, 16, 2, 16);
  // Grime along the bottom of each half
  for (const y0 of [0, 16]) {
    const g = ctx.createLinearGradient(0, y0 + 16, 0, y0);
    g.addColorStop(0, 'rgba(0,0,0,0.25)');
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, 128, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 16;
  return t;
}

/** Footpath top and kerb materials (the top reuses the flat sidewalk texture). */
export function footpathMaterials(sidewalk: THREE.MeshStandardMaterial) {
  if (cached) return cached;
  const top = new THREE.MeshStandardMaterial({ map: sidewalk.map, color: sidewalk.color.clone(), roughness: 0.95 });
  const kerb = new THREE.MeshStandardMaterial({ map: kerbTexture(), roughness: 0.88 });
  cached = { top, kerb };
  return cached;
}
