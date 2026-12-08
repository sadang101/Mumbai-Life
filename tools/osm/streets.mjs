// Street geometry for the map build: one shape for every road, shared by what is drawn (chunk roads,
// footpaths, junction patches) and what moves on it (the road graph for traffic and pedestrians), so
// nobody walks or drives off the road they can see.
//
//  1. Roads are split at junction nodes into pieces.
//  2. Each piece is cleaned: small digitising wobbles are removed (simplify), and every remaining bend
//     is rounded into a curve (a fillet sized to the road), so roads no longer zig-zag.
//  3. At each junction the pieces are cut back where they would overlap, and the hole is filled with
//     one junction patch: an outline that follows each road's edges with rounded kerb corners between
//     neighbouring roads. Overlapping ribbons (lane markings and kerb stripes crossing each other,
//     footpath slabs in the middle of the junction) are what made junctions look broken.
//  4. For walkers: footpath corner pieces around each kerb corner, and zebra crossings across each road
//     at busy junctions.

const DEG = Math.PI / 180;

/** Douglas-Peucker on [[x, z], ...]. */
export function simplifyPts(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, az] = pts[a], [bx, bz] = pts[b];
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dz * pts[i][0] - dx * pts[i][1] + bx * az - bz * ax) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * Rounds every interior corner of a polyline into a curve. The curve's radius aims for `radius` but is
 * limited so it uses at most 45% of either neighbouring segment (curves at consecutive corners never
 * overlap). Nearly straight corners (< 3 degrees) are dropped. The end points never move.
 */
export function filletPts(pts, radius) {
  if (pts.length < 3) return pts;
  // Drop near-duplicate points first.
  const p = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const q = p[p.length - 1];
    if (Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]) > 0.3 || i === pts.length - 1) p.push(pts[i]);
  }
  if (p.length < 3) return p;
  const out = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const [ax, az] = p[i - 1], [vx, vz] = p[i], [bx, bz] = p[i + 1];
    const l0 = Math.hypot(vx - ax, vz - az), l1 = Math.hypot(bx - vx, bz - vz);
    if (l0 < 1e-6 || l1 < 1e-6) continue;
    const d0x = (vx - ax) / l0, d0z = (vz - az) / l0, d1x = (bx - vx) / l1, d1z = (bz - vz) / l1;
    const cos = Math.max(-1, Math.min(1, d0x * d1x + d0z * d1z));
    const turn = Math.acos(cos);
    if (turn < 3 * DEG) continue;
    const tanHalf = Math.tan(Math.min(turn, 170 * DEG) / 2);
    const T = Math.min(radius * tanHalf, 0.45 * l0, 0.45 * l1);
    if (T < 0.15) { out.push([vx, vz]); continue; }
    // Quadratic Bezier from the entry tangent point through the corner to the exit tangent point.
    const sx = vx - d0x * T, sz = vz - d0z * T, ex = vx + d1x * T, ez = vz + d1z * T;
    const n = Math.max(2, Math.ceil(turn / (12 * DEG)));
    for (let k = 0; k <= n; k++) {
      const t = k / n, u = 1 - t;
      out.push([u * u * sx + 2 * u * t * vx + t * t * ex, u * u * sz + 2 * u * t * vz + t * t * ez]);
    }
  }
  out.push(p[p.length - 1]);
  return out;
}

export function polyLength(p) {
  let L = 0;
  for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return L;
}

/** The polyline from distance a to distance b along it (a < b). */
export function subPolyline(p, a, b) {
  const out = [];
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const [x0, z0] = p[i - 1], [x1, z1] = p[i];
    const L = Math.hypot(x1 - x0, z1 - z0);
    const s0 = acc, s1 = acc + L;
    if (s1 >= a && s0 <= b && L > 0) {
      const f0 = Math.max(0, (a - s0) / L), f1 = Math.min(1, (b - s0) / L);
      const P0 = [x0 + (x1 - x0) * f0, z0 + (z1 - z0) * f0];
      if (!out.length) out.push(P0);
      out.push([x0 + (x1 - x0) * f1, z0 + (z1 - z0) * f1]);
    }
    acc = s1;
  }
  return out;
}

/** Point at distance d from the start of p, and the unit direction there. */
function along(p, d) {
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const [x0, z0] = p[i - 1], [x1, z1] = p[i];
    const L = Math.hypot(x1 - x0, z1 - z0);
    if (acc + L >= d || i === p.length - 1) {
      const f = L > 0 ? Math.max(0, Math.min(1, (d - acc) / L)) : 0;
      return { x: x0 + (x1 - x0) * f, z: z0 + (z1 - z0) * f, dx: L > 0 ? (x1 - x0) / L : 1, dz: L > 0 ? (z1 - z0) / L : 0 };
    }
    acc += L;
  }
  return { x: p[0][0], z: p[0][1], dx: 1, dz: 0 };
}

/** Intersection of lines P + s*u and Q + t*v. Returns {s, t} or null when (nearly) parallel. */
function intersect(px, pz, ux, uz, qx, qz, vx, vz) {
  const det = ux * vz - uz * vx;
  if (Math.abs(det) < 1e-4) return null;
  const dx = qx - px, dz = qz - pz;
  return { s: (dx * vz - dz * vx) / det, t: (dx * uz - dz * ux) / det };
}

/** Bezier from a via control c to b, n segments (inclusive of both ends). */
function quad(a, c, b, n) {
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
}

/** Fillet radius for a road of carriageway width w: wide roads sweep, lanes turn tight. */
export const bendRadius = (w) => Math.max(7, Math.min(36, w * 1.6 + 4));

/**
 * Builds pieces and junctions.
 *  roads: [{ id, nodes: [nodeId...], pts: [[x,z]...] (same length as nodes), w, pw (footpath width), major }]
 * Returns { pieces: [{ road, a, b, pts, trimA, trimB }], junctions: [{ node, x, z, poly, corners, zebras, ends }] }.
 */
export function buildStreets(roads) {
  // ---- junction nodes: any node shared by two roads, or where a road ends on another
  const uses = new Map();
  for (const r of roads) r.nodes.forEach((n, i) => uses.set(n, (uses.get(n) ?? 0) + (i === 0 || i === r.nodes.length - 1 ? 2 : 1)));
  const pieces = [];
  for (const r of roads) {
    let start = 0;
    for (let i = 1; i < r.nodes.length; i++) {
      if (i < r.nodes.length - 1 && (uses.get(r.nodes[i]) ?? 0) < 2) continue;
      const raw = r.pts.slice(start, i + 1);
      if (raw.length >= 2) {
        const clean = filletPts(simplifyPts(raw, 1.2), bendRadius(r.w));
        const len = polyLength(clean);
        if (len > 0.5) pieces.push({ road: r, a: r.nodes[start], b: r.nodes[i], pts: clean, len, trimA: 0, trimB: 0 });
      }
      start = i;
    }
  }

  // ---- ends meeting at each node
  const at = new Map();
  for (const pc of pieces) {
    for (const end of ['a', 'b']) {
      const node = pc[end];
      const p = end === 'a' ? pc.pts : [...pc.pts].reverse();
      // Direction away from the node, measured a little way in (the first segment can be a stub).
      const probe = along(p, Math.min(8, pc.len * 0.4));
      const ox = p[0][0], oz = p[0][1];
      let ux = probe.x - ox, uz = probe.z - oz;
      const ul = Math.hypot(ux, uz) || 1;
      ux /= ul; uz /= ul;
      let list = at.get(node);
      if (!list) at.set(node, (list = []));
      list.push({ pc, end, x: ox, z: oz, ux, uz, ang: Math.atan2(uz, ux), h: pc.road.w / 2, pw: pc.road.pw, major: pc.road.major, trim: 0 });
    }
  }

  const junctions = [];
  for (const [node, ends] of at) {
    if (ends.length < 2) continue;
    ends.sort((p, q) => p.ang - q.ang);
    const k = ends.length;
    if (k === 2) {
      // Two roads continuing (an OSM way split, or a gentle bend): no junction unless it really turns.
      let d = Math.abs(ends[1].ang - ends[0].ang);
      if (d > Math.PI) d = 2 * Math.PI - d;
      if (d > 150 * DEG) continue;
    }
    const x = ends[0].x, z = ends[0].z;
    const maxH = Math.max(...ends.map((e) => e.h));
    // Trim each end so it stops before its neighbours' carriageways.
    const corners = [];
    for (let i = 0; i < k; i++) {
      const A = ends[i], B = ends[(i + 1) % k];
      let phi = B.ang - A.ang;
      if (i === k - 1) phi += 2 * Math.PI;
      // A's edge facing the sector is on its +90 degree side, B's on its -90 degree side.
      const aNx = -A.uz, aNz = A.ux, bNx = B.uz, bNz = -B.ux;
      const hit = intersect(x + aNx * A.h, z + aNz * A.h, A.ux, A.uz, x + bNx * B.h, z + bNz * B.h, B.ux, B.uz);
      const convex = phi < 172 * DEG && hit && hit.s > -0.5 && hit.t > -0.5;
      const nearNode = hit && Math.abs(hit.s) < 3 * maxH && Math.abs(hit.t) < 3 * maxH;
      corners.push({ A, B, phi, hit: convex ? hit : null, miter: !convex && nearNode && phi < 330 * DEG ? hit : null });
      if (convex) {
        // The kerb corner's radius: about half the narrower road, 1.5 to 5 m (cut back that far past the corner).
        const m = Math.max(1.5, Math.min(5, 0.5 * Math.min(A.h, B.h) + 1));
        A.trim = Math.max(A.trim, hit.s + m);
        B.trim = Math.max(B.trim, hit.t + m);
      }
    }
    for (const e of ends) {
      const others = ends.filter((o) => o !== e).map((o) => o.h);
      const need = Math.max(e.trim, (others.length ? Math.max(...others) : 0) * 0.6 + 0.8);
      e.trim = Math.min(need, e.pc.len * 0.45, 40);
      if (e.end === 'a') e.pc.trimA = Math.max(e.pc.trimA, e.trim);
      else e.pc.trimB = Math.max(e.pc.trimB, e.trim);
    }
    // ---- the patch outline, going round the node: each road's mouth, then the kerb to the next road
    const mouth = (e, side) => [x + e.ux * e.trim + (side > 0 ? -e.uz : e.uz) * e.h, z + e.uz * e.trim + (side > 0 ? e.ux : -e.ux) * e.h];
    const poly = [mouth(ends[0], -1)];
    const kerbs = [];
    for (let i = 0; i < k; i++) {
      const c = corners[i];
      const A = c.A, B = c.B;
      const a1 = mouth(A, +1), b0 = mouth(B, -1);
      poly.push(a1);
      let edge;
      if (c.hit) {
        const cx = x + A.ux * c.hit.s + -A.uz * A.h, cz = z + A.uz * c.hit.s + A.ux * A.h;
        edge = quad(a1, [cx, cz], b0, Math.max(3, Math.ceil(c.phi / (12 * DEG)) + 2));
      } else if (c.miter && c.miter.s < A.trim && c.miter.t < B.trim) {
        const mx = x + A.ux * c.miter.s + -A.uz * A.h, mz = z + A.uz * c.miter.s + A.ux * A.h;
        edge = [a1, [mx, mz], b0];
      } else edge = [a1, b0];
      for (let j = 1; j < edge.length; j++) poly.push(edge[j]);
      kerbs.push({ i, edge, convex: !!c.hit });
    }
    // The last corner ends on the first end's -side point, which opened the outline: drop the repeat.
    poly.pop();
    // ---- footpath corners (only where both roads have footpaths)
    const footCorners = [];
    for (let i = 0; i < k; i++) {
      const c = corners[i], A = c.A, B = c.B;
      if (!A.pw || !B.pw) continue;
      const kerb = kerbs[i].edge;
      // The outer edge: the same corner pushed out by the footpath widths.
      const ha = A.h + A.pw, hb = B.h + B.pw;
      const ao = [x + A.ux * A.trim + -A.uz * ha, z + A.uz * A.trim + A.ux * ha];
      const bo = [x + B.ux * B.trim + B.uz * hb, z + B.uz * B.trim + -B.ux * hb];
      let outer;
      const hit = intersect(x - A.uz * ha, z + A.ux * ha, A.ux, A.uz, x + B.uz * hb, z - B.ux * hb, B.ux, B.uz);
      if (c.hit && hit) outer = quad(ao, [x + A.ux * hit.s - A.uz * ha, z + A.uz * hit.s + A.ux * ha], bo, kerb.length - 1);
      else if (c.miter && hit) {
        const m = [x + A.ux * hit.s - A.uz * ha, z + A.uz * hit.s + A.ux * ha];
        outer = kerb.length === 3 ? [ao, m, bo] : resample([ao, m, bo], kerb.length);
      } else outer = resample([ao, bo], kerb.length);
      footCorners.push({ inner: kerb, outer, major: A.major || B.major });
    }
    // ---- zebra crossings: across each road at junctions of three or more roads with footpaths
    const zebras = [];
    if (k >= 3) {
      for (const e of ends) {
        if (!e.pw || e.pc.len < e.trim + 8) continue;
        zebras.push({ x: x + e.ux * (e.trim + 1.9), z: z + e.uz * (e.trim + 1.9), ux: e.ux, uz: e.uz, w: e.h * 2, depth: 2.8 });
      }
    }
    junctions.push({ node, x, z, poly, footCorners, zebras, ends: ends.map((e) => ({ pc: e.pc, end: e.end, trim: e.trim, ux: e.ux, uz: e.uz, h: e.h, pw: e.pw, major: e.major })) });
  }
  return { pieces, junctions };
}

/** n points evenly along polyline p (used to give two edges of a strip the same number of points). */
function resample(p, n) {
  const L = polyLength(p);
  const out = [];
  for (let k = 0; k < n; k++) {
    const q = along(p, (L * k) / (n - 1));
    out.push([q.x, q.z]);
  }
  return out;
}
