import * as THREE from 'three';

interface Edge {
  id: number;
  a: number;
  b: number;
  w: number;
  oneway: boolean;
  pts: number[];
  len: number;
  cum: number[];
  /** How far each end is cut back at a junction (the drawn road and its footpaths stop there). */
  trimA: number;
  trimB: number;
}

/** Footpath height above the ground (the road surface sits at 0.04). */
export const PAVEMENT_HEIGHT = 0.15;

/**
 * Footpath width beside a road of carriageway width `w`, the one rule shared by the chunk builder
 * and the crowd (SPRINT_STREETS §1): none on gullies and service lanes (≤ 4 m), 1.4 m on narrow
 * roads, 2.2 m on ordinary roads and 3 m on main roads.
 */
export function pavementWidth(w: number) {
  if (w <= 4) return 0;
  if (w < 6) return 1.4;
  if (w < 9.5) return 2.2;
  return 3;
}

/** Distance from the road centreline to the middle of its footpath (or to the walkable edge of a gully). */
export function pavementOffset(w: number) {
  const pw = pavementWidth(w);
  return pw ? w / 2 + pw / 2 : Math.max(0.3, w / 2 - 0.5);
}

/** A directed traversal of an edge (forward = a -> b). */
export interface Lane {
  edge: number;
  fwd: boolean;
}

/** Drivable road graph from client/public/map/roads.json, with routing and nearest-road lookup. */
export class RoadNetwork {
  readonly edges: Edge[] = [];
  private nodes: number[] = [];
  /** node -> outgoing lanes */
  private out = new Map<number, Lane[]>();
  /** node -> every lane leaving it on foot. */
  private walkOut = new Map<number, Lane[]>();
  private grid = new Map<string, number[]>();
  private static CELL = 60;

  static async load() {
    const r = await fetch('/map/roads.json');
    const d = await r.json();
    return new RoadNetwork(d);
  }

  /** node -> the graph edges meeting there, in order round it ([edge, 0 = edge starts here / 1 = ends here]). */
  private rings = new Map<number, [number, number][]>();

  constructor(d: { nodes: number[]; edges: [number, number, number, number, number[], number?, number?][]; junctions?: [number, [number, number][]][] }) {
    this.nodes = d.nodes;
    for (const [n, ring] of d.junctions ?? []) this.rings.set(n, ring);
    d.edges.forEach(([a, b, w, oneway, pts, trimA = 0, trimB = 0], id) => {
      const cum = [0];
      for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
      const e: Edge = { id, a, b, w, oneway: !!oneway, pts, len: cum[cum.length - 1], cum, trimA, trimB };
      this.edges.push(e);
      for (const [n, fwd] of [[a, true], [b, false]] as const) {
        let l = this.walkOut.get(n);
        if (!l) this.walkOut.set(n, (l = []));
        l.push({ edge: id, fwd });
      }
      this.addOut(a, { edge: id, fwd: true });
      if (!e.oneway) this.addOut(b, { edge: id, fwd: false });
      for (let i = 0; i < pts.length; i += 2) {
        const k = this.key(pts[i], pts[i + 1]);
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        if (list[list.length - 1] !== id) list.push(id);
      }
    });
  }

  private addOut(n: number, l: Lane) {
    let list = this.out.get(n);
    if (!list) this.out.set(n, (list = []));
    list.push(l);
  }

  private key(x: number, z: number) {
    return `${Math.floor(x / RoadNetwork.CELL)},${Math.floor(z / RoadNetwork.CELL)}`;
  }

  nodePos(n: number) {
    return new THREE.Vector2(this.nodes[n * 2], this.nodes[n * 2 + 1]);
  }

  /** End node reached by driving a lane. */
  laneEnd(l: Lane) {
    const e = this.edges[l.edge];
    return l.fwd ? e.b : e.a;
  }

  lanesFrom(node: number) {
    return this.out.get(node) ?? [];
  }

  /** Every way out of a node on foot: footpaths go both ways along one-way roads too. */
  walksFrom(node: number) {
    return this.walkOut.get(node) ?? [];
  }

  /** Point and heading at distance s along a lane, offset sideways (positive = left of travel; India drives on the left). */
  sample(l: Lane, s: number, left: number, out = { x: 0, z: 0, yaw: 0 }) {
    const e = this.edges[l.edge];
    const d = l.fwd ? s : e.len - s;
    const c = e.cum;
    let i = 0;
    while (i < c.length - 2 && c[i + 1] < d) i++;
    const seg = c[i + 1] - c[i] || 1;
    const f = Math.max(0, Math.min(1, (d - c[i]) / seg));
    const ax = e.pts[i * 2], az = e.pts[i * 2 + 1], bx = e.pts[i * 2 + 2], bz = e.pts[i * 2 + 3];
    let tx = (bx - ax) / seg, tz = (bz - az) / seg;
    if (!l.fwd) { tx = -tx; tz = -tz; }
    // Left of travel direction in x-east/z-south space is (tz, -tx)
    out.x = ax + (bx - ax) * f + tz * left;
    out.z = az + (bz - az) * f - tx * left;
    out.yaw = Math.atan2(tx, tz);
    return out;
  }

  laneLength(l: Lane) {
    return this.edges[l.edge].len;
  }

  /** Where a lane's footpath starts and ends (distance along the lane): the road is cut back at junctions. */
  laneSpan(l: Lane) {
    const e = this.edges[l.edge];
    const start = l.fwd ? e.trimA : e.trimB, end = l.fwd ? e.trimB : e.trimA;
    return { start, end: Math.max(start, e.len - end) };
  }

  /** The junction ring at a node (edges in order round it), or undefined for a plain bend or a dead end. */
  ring(node: number) {
    return this.rings.get(node);
  }

  /** Nearest point on any road to (x, z). */
  nearest(x: number, z: number, maxDist = 200): { edge: number; s: number; dist: number; x: number; z: number } | null {
    let best: { edge: number; s: number; dist: number; x: number; z: number } | null = null;
    const n = Math.ceil(maxDist / RoadNetwork.CELL);
    const cx = Math.floor(x / RoadNetwork.CELL), cz = Math.floor(z / RoadNetwork.CELL);
    const seen = new Set<number>();
    for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
      for (const id of this.grid.get(`${cx + dx},${cz + dz}`) ?? []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const e = this.edges[id];
        for (let i = 0; i < e.pts.length - 2; i += 2) {
          const ax = e.pts[i], az = e.pts[i + 1], bx = e.pts[i + 2], bz = e.pts[i + 3];
          const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
          const px = ax + vx * t, pz = az + vz * t;
          const d = Math.hypot(x - px, z - pz);
          if (d < maxDist && (!best || d < best.dist)) best = { edge: id, s: e.cum[i / 2] + Math.sqrt(l2) * t, dist: d, x: px, z: pz };
        }
      }
    }
    return best;
  }

  /**
   * True when (x, z) is on the carriageway of a road other than `except` (within half its width plus margin);
   * with `walk`, its footpaths count too.
   */
  onCarriageway(x: number, z: number, except = -1, margin = 0, walk = false) {
    const cx = Math.floor(x / RoadNetwork.CELL), cz = Math.floor(z / RoadNetwork.CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const id of this.grid.get(`${cx + dx},${cz + dz}`) ?? []) {
        if (id === except) continue;
        const e = this.edges[id];
        const r = e.w / 2 + (walk ? pavementWidth(e.w) : 0) + margin;
        for (let i = 0; i < e.pts.length - 2; i += 2) {
          const ax = e.pts[i], az = e.pts[i + 1], vx = e.pts[i + 2] - ax, vz = e.pts[i + 3] - az;
          // Quick reject on the segment's bounding box
          if (x < Math.min(ax, ax + vx) - r || x > Math.max(ax, ax + vx) + r || z < Math.min(az, az + vz) - r || z > Math.max(az, az + vz) + r) continue;
          const l2 = vx * vx + vz * vz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
          if (Math.hypot(x - ax - vx * t, z - az - vz * t) < r) return true;
        }
      }
    }
    return false;
  }

  /** A* from the road nearest `from` to the road nearest `to`. Returns a polyline [x0,z0,x1,z1,...] or null. */
  route(from: THREE.Vector3, to: THREE.Vector3): { pts: number[]; length: number } | null {
    const s = this.nearest(from.x, from.z), g = this.nearest(to.x, to.z);
    if (!s || !g) return null;
    const se = this.edges[s.edge], ge = this.edges[g.edge];
    const goalNodes = new Set([ge.a, ge.b]);
    const h = (n: number) => Math.hypot(this.nodes[n * 2] - g.x, this.nodes[n * 2 + 1] - g.z);
    const dist = new Map<number, number>(), prev = new Map<number, Lane | null>();
    const open: [number, number][] = [];
    const push = (n: number, d: number, via: Lane | null) => {
      if (d >= (dist.get(n) ?? Infinity)) return;
      dist.set(n, d);
      prev.set(n, via);
      open.push([d + h(n), n]);
    };
    // Leave the start edge towards either end (respecting one-ways)
    push(se.b, se.len - s.s, null);
    if (!se.oneway) push(se.a, s.s, null);
    let reached: number | null = null;
    let iter = 0;
    while (open.length && iter++ < 60000) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [, n] = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      if (goalNodes.has(n)) { reached = n; break; }
      const dn = dist.get(n)!;
      for (const l of this.lanesFrom(n)) push(this.laneEnd(l), dn + this.edges[l.edge].len, l);
    }
    if (reached === null) return null;
    // Rebuild lanes from goal back to start
    const lanes: Lane[] = [];
    let cur = reached;
    while (prev.get(cur)) {
      const l = prev.get(cur)!;
      lanes.unshift(l);
      cur = l.fwd ? this.edges[l.edge].a : this.edges[l.edge].b;
    }
    const pts: number[] = [from.x, from.z, s.x, s.z];
    const addLane = (l: Lane) => {
      const e = this.edges[l.edge];
      const p = e.pts;
      if (l.fwd) for (let i = 0; i < p.length; i += 2) pts.push(p[i], p[i + 1]);
      else for (let i = p.length - 2; i >= 0; i -= 2) pts.push(p[i], p[i + 1]);
    };
    // Partial start edge: from projection to the node we left through
    const startNode = cur;
    const toB = startNode === se.b;
    const sp = se.pts;
    if (toB) { for (let i = 0; i < sp.length; i += 2) if (se.cum[i / 2] > s.s) pts.push(sp[i], sp[i + 1]); }
    else { for (let i = sp.length - 2; i >= 0; i -= 2) if (se.cum[i / 2] < s.s) pts.push(sp[i], sp[i + 1]); }
    for (const l of lanes) addLane(l);
    pts.push(g.x, g.z);
    let length = 0;
    for (let i = 2; i < pts.length; i += 2) length += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    return { pts, length };
  }
}
