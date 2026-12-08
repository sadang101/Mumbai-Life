import * as THREE from 'three';
import { TRAIN_LENGTH, type RailLineData } from '@ml/shared';

/**
 * Where each suburban line's own pair of tracks runs. The map traces every line through the real track
 * network, so lines that share a corridor (Western and Harbour from Mahim to Goregaon, Harbour and the
 * Kurla branch out of CSMT) came out on the very same track and their trains drove through each other.
 * Here each line gets a centreline of its own: resampled every STEP metres and, where it would run on top
 * of a line laid out before it, moved sideways by whole SLOTs (13 m: room for a track pair and a shared
 * island platform), easing in and out over a couple of hundred metres.
 */
export const STEP = 10;
/** Each direction's track centre from the line's centreline (trains run on these). */
export const TRACK_GAP = 2.2;
/** Spacing between the centrelines of lines that share a corridor. */
export const SLOT = 13;
/** Closer than this to another (roughly parallel) line's centreline counts as on top of it. */
const CLASH = 12.5;

/** Segments of laid-out lines on a 25 m grid, for "is a track near here" questions. */
export class SegIndex {
  private cells = new Map<number, number[]>();
  private segs: number[] = [];
  private readonly cell = 25;
  private key(ix: number, iz: number) {
    return (ix + 32768) * 65536 + (iz + 32768);
  }
  add(ax: number, az: number, bx: number, bz: number) {
    const id = this.segs.length / 4;
    this.segs.push(ax, az, bx, bz);
    const c = this.cell;
    const x0 = Math.floor(Math.min(ax, bx) / c), x1 = Math.floor(Math.max(ax, bx) / c);
    const z0 = Math.floor(Math.min(az, bz) / c), z1 = Math.floor(Math.max(az, bz) / c);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = this.key(ix, iz);
      let l = this.cells.get(k);
      if (!l) this.cells.set(k, (l = []));
      l.push(id);
    }
  }
  addPath(pts: number[]) {
    for (let i = 0; i + 3 < pts.length; i += 2) this.add(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
  }
  /**
   * Distance to the nearest segment, or Infinity beyond `r` (r up to a couple of cells). With a direction
   * (tx, tz), only segments within ~30° of parallel to it count (a line crossing over is not a clash).
   */
  dist(x: number, z: number, r: number, tx = 0, tz = 0) {
    const c = this.cell;
    let best = Infinity;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c), z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    const s = this.segs;
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      for (const id of this.cells.get(this.key(ix, iz)) ?? []) {
        const ax = s[id * 4], az = s[id * 4 + 1], vx = s[id * 4 + 2] - ax, vz = s[id * 4 + 3] - az;
        const l2 = vx * vx + vz * vz || 1;
        if ((tx || tz) && Math.abs(vx * tx + vz * tz) < 0.85 * Math.sqrt(l2)) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
        const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
        if (d < best) best = d;
      }
    }
    return best <= r ? best : Infinity;
  }
}

/** A polyline resampled every STEP metres, with unit normals pointing to the right of increasing distance. */
export function resample(pts: number[]) {
  const n = pts.length / 2;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]));
  const total = cum[n - 1];
  const count = Math.max(2, Math.ceil(total / STEP) + 1);
  const P: number[] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const d = Math.min(total, k * STEP);
    while (seg < n - 2 && cum[seg + 1] < d) seg++;
    const f = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    P.push(pts[seg * 2] + (pts[seg * 2 + 2] - pts[seg * 2]) * f, pts[seg * 2 + 1] + (pts[seg * 2 + 3] - pts[seg * 2 + 1]) * f);
  }
  return { P, N: normals(P), total };
}

/** Unit normals (to the right of travel: (-tz, tx)), averaged over a few neighbours so curves stay smooth. */
export function normals(P: number[]) {
  const n = P.length / 2, N: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
    const tx = P[b * 2] - P[a * 2], tz = P[b * 2 + 1] - P[a * 2 + 1];
    const l = Math.hypot(tx, tz) || 1;
    N.push(-tz / l, tx / l);
  }
  return N;
}

/** Each line with its own centreline (`pts`, every STEP m), stop distances and length measured along it. */
export function layoutLines(lines: RailLineData[]): { lines: RailLineData[]; index: SegIndex } {
  const index = new SegIndex();
  const placed = new SegIndex();
  const out: RailLineData[] = [];
  for (const line of lines) {
    const { P, N } = resample(line.pts);
    const n = P.length / 2;
    // 1. Per sample: the first sideways slot that keeps clear of the lines already laid out.
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (const c of [0, SLOT, -SLOT, 2 * SLOT, -2 * SLOT]) {
        // Tangent from the normal: (tx, tz) = (nz, -nx).
        if (placed.dist(P[i * 2] + N[i * 2] * c, P[i * 2 + 1] + N[i * 2 + 1] * c, CLASH, N[i * 2 + 1], -N[i * 2]) === Infinity) { raw[i] = c; break; }
      }
    }
    // 2. Hold a shift 150 m past where the clash ends, then ease it over ±100 m, so the tracks bend gently.
    const held = Float64Array.from(raw);
    const hold = 15;
    for (let i = 0; i < n; i++) {
      if (raw[i] !== 0) continue;
      let v = 0, best = Infinity;
      for (let k = Math.max(0, i - hold); k <= Math.min(n - 1, i + hold); k++) if (raw[k] !== 0 && Math.abs(k - i) < best) { best = Math.abs(k - i); v = raw[k]; }
      held[i] = v;
    }
    const ease = 10;
    const off = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, w = 0;
      for (let k = Math.max(0, i - ease); k <= Math.min(n - 1, i + ease); k++) { s += held[k]; w++; }
      off[i] = s / w;
    }
    const pts: number[] = [];
    for (let i = 0; i < n; i++) pts.push(P[i * 2] + N[i * 2] * off[i], P[i * 2 + 1] + N[i * 2 + 1] * off[i]);
    const cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]));
    // Stops keep their place: the same sample (every STEP m of the old path) on the new one.
    const along = (d: number) => {
      const k = Math.min(n - 1.001, Math.max(0, d / STEP));
      const i = Math.floor(k);
      return cum[i] + (cum[i + 1] - cum[i]) * (k - i);
    };
    placed.addPath(pts);
    index.addPath(pts);
    out.push({ ...line, pts, length: cum[n - 1], stops: line.stops.map((s) => ({ n: s.n, d: Math.round(along(s.d) * 10) / 10 })) });
  }
  return { lines: out, index };
}

/** Platform: inner edge from the line's centreline, width, height of the top. */
export const PLAT_IN = TRACK_GAP + 1.83 + 0.12;
export const PLAT_W = SLOT - 2 * PLAT_IN;
export const PLAT_H = 1.0;
export const PLAT_HALF = TRAIN_LENGTH / 2 + 8;
export const RAMP = 12;

/** Where a train stands with its middle at a stop: at the ends of the line it stops as far in as it fits (see runProfile). */
export const stationMiddle = (line: Line, d: number) => Math.max(TRAIN_LENGTH / 2, Math.min(line.length - TRAIN_LENGTH / 2, d));

export class Line {
  readonly cum: Float64Array;
  constructor(readonly data: RailLineData) {
    const p = data.pts, n = p.length / 2;
    this.cum = new Float64Array(n);
    for (let i = 1; i < n; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
  }
  get length() {
    return this.cum[this.cum.length - 1];
  }
  /** Point, unit tangent and right-hand normal at distance d (clamped). */
  at(d: number) {
    const c = this.cum, p = this.data.pts;
    d = Math.max(0, Math.min(c[c.length - 1], d));
    let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] <= d) lo = mid;
      else hi = mid;
    }
    const seg = c[hi] - c[lo] || 1, f = (d - c[lo]) / seg;
    const tx = (p[hi * 2] - p[lo * 2]) / seg, tz = (p[hi * 2 + 1] - p[lo * 2 + 1]) / seg;
    return { x: p[lo * 2] + (p[hi * 2] - p[lo * 2]) * f, z: p[lo * 2 + 1] + (p[hi * 2 + 1] - p[lo * 2 + 1]) * f, tx, tz, nx: -tz, nz: tx, yaw: Math.atan2(tx, tz) };
  }
  /** World point at distance d, lateral offset l (+ = right), height y. */
  pt(d: number, l: number, y: number, out = new THREE.Vector3()) {
    const a = this.at(d);
    return out.set(a.x + a.nx * l, y, a.z + a.nz * l);
  }
}

/**
 * The stretch [d0, d1] of a platform (side ±1 of a station whose middle is at dc) that keeps clear of
 * other lines' trains (`others`: their centrelines), ramps included; null when even the middle isn't.
 * (Where one line crosses another at a shallow angle its tracks would otherwise run over the platform.)
 */
export function platformSpan(line: Line, others: SegIndex, dc: number, side: 1 | -1): [number, number] | null {
  // A car's side is TRACK_GAP + 1.83 from its line's centreline.
  const clear = (s: number) => {
    for (let l = PLAT_IN; l <= PLAT_IN + PLAT_W + 0.01; l += PLAT_W / 5) {
      const p = line.pt(s, side * l, 0);
      if (others.dist(p.x, p.z, TRACK_GAP + 1.9) !== Infinity) return false;
    }
    return true;
  };
  if (!clear(dc)) return null;
  const edge = (dir: 1 | -1) => {
    const end = dir > 0 ? Math.min(line.length, dc + PLAT_HALF + RAMP) : Math.max(0, dc - PLAT_HALF - RAMP);
    for (let s = dc; dir * (end - s) > 0; s += dir * 4) if (!clear(s)) return s - dir * (RAMP + 4);
    return dir > 0 ? Math.min(line.length, dc + PLAT_HALF) : Math.max(0, dc - PLAT_HALF);
  };
  return [edge(-1), edge(1)];
}
