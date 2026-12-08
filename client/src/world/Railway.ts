import * as THREE from 'three';
import { RAIL, TRAIN_LENGTH, worldSeconds, type RailLineData, type RunProfile } from '@ml/shared';
import type { Physics } from '../engine/Physics.ts';
import type { Materials } from './materials.ts';
import { Line, TRACK_GAP, PLAT_H, PLAT_HALF, PLAT_IN, PLAT_W, RAMP, SegIndex, platformSpan, stationMiddle } from './railLayout.ts';
export { PLAT_H, PLAT_IN, PLAT_W };

/**
 * The suburban railway as the trains see it: each line's own pair of tracks (ballast, sleepers, rails,
 * overhead-wire portals) and a station at every stop, built to line up with where the trains stand:
 * two side platforms (shared as an island where two lines run side by side), ramps at the ends, a
 * canopy with columns, benches, name boards, a train indicator, a booking office, a tea stall and a
 * foot overbridge with stairs. People wait on the platforms and are gone when a train has just left.
 *
 * Geometry is merged per piece of line (600 m) and per station, so the far ones cost nothing (hidden)
 * and the near ones a few draw calls each.
 */

const FOB_H = PLAT_H + 7.2;
/** The footbridge: how far past the station's middle, half its width, and the length of its stairs. */
const FOB_AT = 50, FOB_HALF = 1.8, STAIR_RUN = 15;
const PIECE = 600;

const C = (hex: number) => new THREE.Color(hex);
const COL = {
  rail: C(0x8a8580), railTop: C(0xc9c6c0), mast: C(0x6d7378), wire: C(0x2c2c2c),
  edge: C(0xd9b21f), side: C(0x8e8679), roofTop: C(0x5b7b58), roofUnder: C(0xd6cfbd), column: C(0x3f5c6d),
  bench: C(0x8d969c), benchDark: C(0x5d656b), office: C(0xe6dcc4), officeBand: C(0x7a1f2b), window: C(0x2b3a45),
  stall: C(0xc25b2a), stallTop: C(0xe7b53a), fob: C(0x9a958b), fobRail: C(0x3f5c6d), step: C(0xb0aa9e),
  tube: C(0xfffbe8), fixture: C(0x50565b),
};

/** Grows one merged mesh: positions, normals, uvs and vertex colours. */
class Geo {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  vert(x: number, y: number, z: number, n: THREE.Vector3, u = 0, v = 0, c = COL.side) {
    this.pos.push(x, y, z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.col.push(c.r, c.g, c.b);
    return this.pos.length / 3 - 1;
  }
  /** Quad p0 p1 p2 p3 (in order round the edge), wound to face `n`. */
  quad(p: THREE.Vector3[], n: THREE.Vector3, c = COL.side, uv?: number[]) {
    const i = this.pos.length / 3;
    p.forEach((q, k) => this.vert(q.x, q.y, q.z, n, uv?.[k * 2] ?? 0, uv?.[k * 2 + 1] ?? 0, c));
    this.v.subVectors(p[1], p[0]).cross(this.w.subVectors(p[2], p[0]));
    if (this.v.dot(n) >= 0) this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else this.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  /** Any three.js geometry, painted one colour, moved by `m`. */
  add(g: THREE.BufferGeometry, c: THREE.Color, m?: THREE.Matrix4) {
    if (m) g.applyMatrix4(m);
    const base = this.pos.length / 3;
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push(0, 0);
      this.col.push(c.r, c.g, c.b);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    g.dispose();
  }
  /** A box `w` across (local x), `h` tall (from y up), `l` along (local z), standing at (x, y, z) facing yaw. */
  box(x: number, y: number, z: number, yaw: number, w: number, h: number, l: number, c: THREE.Color) {
    this.add(new THREE.BoxGeometry(w, h, l), c, new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y + h / 2, z));
  }
  get empty() {
    return this.idx.length === 0;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** A laid-out line with arc length, for positions along it. */
export interface StationPlatform {
  station: string;
  line: string;
  /** +1: the right of the line (trains in direction 1 stop here), -1: the left. */
  side: 1 | -1;
  /** Centre of the platform's middle, and its heading (along the line). */
  x: number;
  z: number;
  yaw: number;
}

interface Waiter { x: number; z: number; yaw: number; sit: boolean; seed: number; order: number }
interface WaitGroup { line: string; station: string; dir: 1 | -1; x: number; z: number; people: Waiter[] }
interface Piece { obj: THREE.Object3D; x: number; z: number; r: number }

export class Railway {
  readonly group = new THREE.Group();
  readonly platforms: StationPlatform[] = [];
  private pieces: Piece[] = [];
  /** Track, built only when you come near (all of it is ~100 MB of vertices) and freed again far away. */
  private tracks: { line: Line; d0: number; d1: number; x: number; z: number; r: number; obj: THREE.Group | null }[] = [];
  private waits: WaitGroup[] = [];
  private lampMat = new THREE.MeshStandardMaterial({ color: 0xfffbe8, emissive: 0xfff6d8, emissiveIntensity: 0.2 });
  private structMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.2 });
  private sleeperMat: THREE.MeshStandardMaterial;
  /** The platform paving, glowing a little at night (as if under the station lights; no real lights, they cost every pixel). */
  private platMat: THREE.MeshStandardMaterial;
  private profiles = new Map<string, { 1: RunProfile; [-1]: RunProfile }>();

  constructor(lines: RailLineData[], private index: SegIndex, physics: Physics, private mats: Materials, private shadows: boolean, profiles: (id: string, dir: 1 | -1) => RunProfile) {
    this.sleeperMat = new THREE.MeshStandardMaterial({ map: sleeperTexture(), alphaTest: 0.5, roughness: 0.95, color: 0xb9b4aa });
    this.platMat = mats.platform.clone();
    this.platMat.emissive.setHex(0x3a3228);
    this.platMat.emissiveMap = this.platMat.map;
    this.platMat.emissiveIntensity = 0;
    for (const data of lines) {
      this.profiles.set(data.id, { 1: profiles(data.id, 1), [-1]: profiles(data.id, -1) });
      const line = new Line(data);
      for (let d0 = 0; d0 < line.length; d0 += PIECE) {
        const d1 = Math.min(line.length, d0 + PIECE), mid = line.at((d0 + d1) / 2);
        this.tracks.push({ line, d0, d1, x: mid.x, z: mid.z, r: (d1 - d0) / 2 + 20, obj: null });
      }
    }
    const done: { x: number; z: number }[] = [];
    for (const data of lines) {
      const line = new Line(data);
      const others = new SegIndex();
      for (const o of lines) if (o !== data) others.addPath(o.pts);
      for (const s of data.stops) this.buildStation(line, s.n, stationMiddle(line, s.d), done, physics, others);
    }
  }

  /** True when (x, z) is within r metres of any line's centreline (the map's own rails and platforms there make way). */
  near(x: number, z: number, r: number) {
    return this.index.dist(x, z, r) !== Infinity;
  }

  /** Brighter platform lights at night. */
  setNight(n: number) {
    this.lampMat.emissiveIntensity = 0.2 + n * 2.2;
    this.platMat.emissiveIntensity = n * 1.4;
  }

  /** Shows the pieces near the player, hides the rest. */
  update(focus: THREE.Vector3, viewDist: number) {
    for (const p of this.pieces) p.obj.visible = Math.hypot(p.x - focus.x, p.z - focus.z) < viewDist + p.r;
    let builds = 0;
    for (const t of this.tracks) {
      const far = Math.hypot(t.x - focus.x, t.z - focus.z) - viewDist - t.r;
      // A couple of pieces a frame at most, so a long jump doesn't stall one frame.
      if (far < 0 && !t.obj && builds++ < 2) this.group.add((t.obj = this.buildTrack(t.line, t.d0, t.d1)));
      else if (far > 400 && t.obj) {
        t.obj.removeFromParent();
        t.obj.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        t.obj = null;
      }
      if (t.obj) t.obj.visible = far < 0;
    }
  }

  // ------------------------------------------------------------------ track
  private buildTrack(line: Line, d0: number, d1: number) {
    const ballast = new Geo(), sleepers = new Geo(), steel = new Geo();
    const step = 5;
    const n = Math.max(1, Math.ceil((d1 - d0) / step));
    for (let k = 0; k < n; k++) {
      const s0 = d0 + ((d1 - d0) * k) / n, s1 = d0 + ((d1 - d0) * (k + 1)) / n;
      // Ballast bed under both tracks (u across, v along like the map's own ballast)
      ballast.quad([line.pt(s0, -4.4, 0.045), line.pt(s0, 4.4, 0.045), line.pt(s1, 4.4, 0.045), line.pt(s1, -4.4, 0.045)], UP, COL.side, [0, s0 / 4, 2.6, s0 / 4, 2.6, s1 / 4, 0, s1 / 4]);
      for (const t of [-TRACK_GAP, TRACK_GAP]) {
        sleepers.quad([line.pt(s0, t - 1.35, 0.09), line.pt(s0, t + 1.35, 0.09), line.pt(s1, t + 1.35, 0.09), line.pt(s1, t - 1.35, 0.09)], UP, COL.side, [0, s0 / 0.65, 1, s0 / 0.65, 1, s1 / 0.65, 0, s1 / 0.65]);
        for (const r of [-0.84, 0.84]) {
          // Rail: a shiny head and the two sides of the web
          steel.quad([line.pt(s0, t + r - 0.035, 0.17), line.pt(s0, t + r + 0.035, 0.17), line.pt(s1, t + r + 0.035, 0.17), line.pt(s1, t + r - 0.035, 0.17)], UP, COL.railTop);
          for (const e of [-0.035, 0.035]) {
            const at = line.at(s0);
            steel.quad([line.pt(s0, t + r + e, 0.08), line.pt(s1, t + r + e, 0.08), line.pt(s1, t + r + e, 0.17), line.pt(s0, t + r + e, 0.17)], new THREE.Vector3(at.nx * Math.sign(e), 0, at.nz * Math.sign(e)), COL.rail);
          }
        }
      }
      // Contact and messenger wires over each track (thin vertical strips, both faces)
      for (const t of [-TRACK_GAP, TRACK_GAP]) {
        for (const [y, h] of [[5.6, 0.03], [7.0, 0.025]]) {
          const at = line.at(s0), nrm = new THREE.Vector3(at.nx, 0, at.nz);
          const q = [line.pt(s0, t, y), line.pt(s1, t, y), line.pt(s1, t, y + h), line.pt(s0, t, y + h)];
          steel.quad(q, nrm, COL.wire);
          steel.quad(q.map((v) => v.clone()), nrm.clone().negate(), COL.wire);
        }
      }
    }
    // Overhead-wire portals every 60 m: two masts and a beam across, droppers to the wires
    const first = Math.ceil(d0 / 60) * 60;
    for (let s = first; s < d1; s += 60) {
      const at = line.at(s);
      if (this.nearStationEnd(line, s)) continue;
      for (const l of [-5.2, 5.2]) steel.box(at.x + at.nx * l, 0, at.z + at.nz * l, at.yaw, 0.28, 8.2, 0.28, COL.mast);
      const beam = new THREE.BoxGeometry(10.8, 0.35, 0.3);
      steel.add(beam, COL.mast, new THREE.Matrix4().makeRotationY(at.yaw).setPosition(at.x, 7.8, at.z));
      for (const t of [-TRACK_GAP, TRACK_GAP]) steel.box(at.x + at.nx * t, 5.6, at.z + at.nz * t, at.yaw, 0.04, 2.0, 0.04, COL.wire);
    }
    const grp = new THREE.Group();
    const add = (g: Geo, m: THREE.Material, order = 0) => {
      if (g.empty) return;
      const mesh = new THREE.Mesh(g.build(), m);
      mesh.receiveShadow = this.shadows;
      mesh.renderOrder = order;
      grp.add(mesh);
    };
    add(ballast, this.mats.ballast, 1);
    add(sleepers, this.sleeperMat, 2);
    add(steel, this.structMat, 3);
    return grp;
  }

  /** Stations are built later; leave the footbridge spans clear of portals. */
  private stationDs = new Map<string, number[]>();
  private nearStationEnd(line: Line, s: number) {
    let list = this.stationDs.get(line.data.id);
    if (!list) this.stationDs.set(line.data.id, (list = line.data.stops.map((st) => stationMiddle(line, st.d))));
    return list.some((d) => Math.abs(s - (d + FOB_AT)) < 10);
  }

  private addPiece(obj: THREE.Object3D, x: number, z: number, r: number) {
    this.group.add(obj);
    this.pieces.push({ obj, x, z, r });
  }

  // ------------------------------------------------------------------ stations
  private buildStation(line: Line, name: string, dc: number, done: { x: number; z: number }[], physics: Physics, others: SegIndex) {
    const top = new Geo(), struct = new Geo(), coll = new Geo(), lamps = new Geo(), boards = new Geo();
    const centre = line.at(dc);
    const built: (1 | -1)[] = [];
    // The footbridge needs both platforms whole under its stairs.
    let bridge = true;
    for (const side of [1, -1] as const) {
      const span = platformSpan(line, others, dc, side);
      if (!span || span[0] > dc + FOB_AT - FOB_HALF - STAIR_RUN - 2 || span[1] < dc + FOB_AT + FOB_HALF + 2) bridge = false;
      // Too short where another line's tracks cut across it: no platform on this side.
      if (!span || span[1] - span[0] < 60) continue;
      // The overhead-wire masts standing on this platform (buildTrack's portals) are solid.
      for (let s = Math.ceil(span[0] / 60) * 60; s <= span[1]; s += 60) {
        if (this.nearStationEnd(line, s)) continue;
        const p = line.pt(s, side * 5.2, 0);
        physics.addStaticBox(p.x, 4.1, p.z, 0.14, 4.1, 0.14, line.at(s).yaw);
      }
      const [d0, d1] = span;
      const mid = line.pt(dc, side * (PLAT_IN + PLAT_W / 2), 0);
      // Two lines side by side share the platform between them (an island): build it once.
      if (done.some((p) => Math.hypot(p.x - mid.x, p.z - mid.z) < 6)) continue;
      done.push({ x: mid.x, z: mid.z });
      built.push(side);
      this.platform(line, side, d0, d1, top, struct, coll);
      this.furnish(line, side, dc, d0, d1, struct, lamps, boards, physics);
      this.platforms.push({ station: name, line: line.data.id, side, x: mid.x, z: mid.z, yaw: centre.yaw });
      this.addWaiters(line, side, dc, d0, d1, name);
    }
    if (!built.length) return;
    if (bridge) this.footbridge(line, dc + FOB_AT, struct, coll);
    const grp = new THREE.Group();
    grp.name = `station ${name} ${line.data.id}`;
    const add = (g: Geo, m: THREE.Material, cast: boolean) => {
      if (g.empty) return;
      const mesh = new THREE.Mesh(g.build(), m);
      mesh.castShadow = cast && this.shadows;
      mesh.receiveShadow = this.shadows;
      grp.add(mesh);
    };
    add(top, this.platMat, false);
    add(struct, this.structMat, true);
    add(lamps, this.lampMat, false);
    add(boards, boardMaterial(name), false);
    this.addPiece(grp, centre.x, centre.z, PLAT_HALF + 40);
    if (!coll.empty) {
      const g = coll.build();
      physics.addStaticMesh(new Float32Array(g.attributes.position.array), new Uint32Array(g.index!.array));
      g.dispose();
    }
  }

  /** Height of the platform top at distance d: level along the platform, down a ramp at each end. */
  private platY(d: number, d0: number, d1: number) {
    if (d < d0) return Math.max(0.02, PLAT_H * (1 - (d0 - d) / RAMP));
    if (d > d1) return Math.max(0.02, PLAT_H * (1 - (d - d1) / RAMP));
    return PLAT_H;
  }

  private platform(line: Line, side: 1 | -1, d0: number, d1: number, top: Geo, struct: Geo, coll: Geo) {
    const a0 = Math.max(0, d0 - RAMP), a1 = Math.min(line.length, d1 + RAMP);
    const inner = side * PLAT_IN, outer = side * (PLAT_IN + PLAT_W);
    const n = Math.ceil((a1 - a0) / 4);
    for (let k = 0; k < n; k++) {
      const s0 = a0 + ((a1 - a0) * k) / n, s1 = a0 + ((a1 - a0) * (k + 1)) / n;
      const y0 = this.platY(s0, d0, d1), y1 = this.platY(s1, d0, d1);
      const q = [line.pt(s0, inner, y0), line.pt(s0, outer, y0), line.pt(s1, outer, y1), line.pt(s1, inner, y1)];
      const uv = q.flatMap((v) => [v.x / 2.5, v.z / 2.5]);
      top.quad(q, UP, COL.side, uv);
      coll.quad(q.map((v) => v.clone()), UP);
      // Yellow safety line along the edge, and the edge faces down to the track bed
      const e = 0.35 * side;
      struct.quad([line.pt(s0, inner, y0 + 0.006), line.pt(s0, inner + e, y0 + 0.006), line.pt(s1, inner + e, y1 + 0.006), line.pt(s1, inner, y1 + 0.006)], UP, COL.edge);
      for (const [l, out] of [[inner, -side], [outer, side]] as const) {
        const at = line.at(s0), nrm = new THREE.Vector3(at.nx * out, 0, at.nz * out);
        const w = [line.pt(s0, l, 0), line.pt(s1, l, 0), line.pt(s1, l, y1), line.pt(s0, l, y0)];
        struct.quad(w, nrm, COL.side);
        coll.quad(w.map((v) => v.clone()), nrm);
      }
    }
  }

  private furnish(line: Line, side: 1 | -1, dc: number, d0: number, d1: number, struct: Geo, lamps: Geo, boards: Geo, physics: Physics) {
    const mid = side * (PLAT_IN + PLAT_W / 2), outerEdge = side * (PLAT_IN + PLAT_W);
    const H = PLAT_H;
    // The footbridge stairs come down the middle of the platform: keep columns, benches and boards off them.
    const stairs = (s: number) => s > dc + FOB_AT - FOB_HALF - STAIR_RUN - 1.5 && s < dc + FOB_AT + FOB_HALF + 1.5;
    // Canopy over the middle 150 m: columns down the middle, a roof sloping away from the track.
    const c0 = Math.max(d0 + 10, dc - 75), c1 = Math.min(d1 - 10, dc + 75);
    const roofIn = side * (PLAT_IN - 0.15), roofOut = side * (PLAT_IN + PLAT_W + 0.3);
    const yIn = H + 4.2, yOut = H + 3.7;
    const n = Math.ceil((c1 - c0) / 5);
    for (let k = 0; k < n; k++) {
      const s0 = c0 + ((c1 - c0) * k) / n, s1 = c0 + ((c1 - c0) * (k + 1)) / n;
      const t = [line.pt(s0, roofIn, yIn), line.pt(s0, roofOut, yOut), line.pt(s1, roofOut, yOut), line.pt(s1, roofIn, yIn)];
      struct.quad(t, UP, COL.roofTop);
      struct.quad(t.map((v) => v.clone().setY(v.y - 0.12)), UP.clone().negate(), COL.roofUnder);
      // Tube lights under the roof, every 5 m on alternate sides of the columns
      const at = line.at(s0 + 2.5);
      const lx = at.x + at.nx * (mid + (k % 2 ? 1.2 : -1.2)), lz = at.z + at.nz * (mid + (k % 2 ? 1.2 : -1.2));
      struct.box(lx, H + 3.62, lz, at.yaw, 0.12, 0.06, 1.3, COL.fixture);
      lamps.box(lx, H + 3.58, lz, at.yaw, 0.07, 0.04, 1.2, COL.tube);
    }
    for (let s = c0; s <= c1 + 0.1; s += 10) {
      if (stairs(s)) continue;
      const at = line.at(s);
      const x = at.x + at.nx * mid, z = at.z + at.nz * mid;
      struct.box(x, H, z, at.yaw, 0.26, 4.0 - 0.05, 0.26, COL.column);
      struct.box(x, H + 3.4, z, at.yaw, PLAT_W * 0.8, 0.18, 0.18, COL.column);
      physics.addStaticBox(x, H + 2, z, 0.13, 2, 0.13, at.yaw);
    }
    // Benches between the columns, backs to the column line, facing the track
    for (let s = c0 + 5; s < c1; s += 20) {
      if (stairs(s)) continue;
      const at = line.at(s);
      const l = mid - side * 0.5;
      const x = at.x + at.nx * l, z = at.z + at.nz * l;
      const face = at.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      struct.box(x, H + 0.42, z, face, 1.9, 0.05, 0.46, COL.bench);
      const back = new THREE.Vector3(-Math.sin(face), 0, -Math.cos(face)).multiplyScalar(0.22);
      struct.box(x + back.x, H + 0.45, z + back.z, face, 1.9, 0.45, 0.05, COL.bench);
      for (const e of [-0.8, 0.8]) struct.box(x + Math.cos(face) * e, H, z - Math.sin(face) * e, face, 0.06, 0.42, 0.4, COL.benchDark);
    }
    // Booking office and a tea stall on the platform, out of the way at the back edge
    const office = (s: number, w: number, l: number, h: number, body: THREE.Color, band: THREE.Color) => {
      if (s < d0 + l || s > d1 - l) return;
      const at = line.at(s);
      const lat = outerEdge - side * (w / 2 + 0.3);
      const x = at.x + at.nx * lat, z = at.z + at.nz * lat;
      struct.box(x, H, z, at.yaw, w, h, l, body);
      struct.box(x, H + h, z, at.yaw, w + 0.4, 0.25, l + 0.4, band);
      // A window on the side facing the platform
      const wx = x - at.nx * side * (w / 2 + 0.01), wz = z - at.nz * side * (w / 2 + 0.01);
      struct.box(wx, H + 1.0, wz, at.yaw, 0.04, 1.0, l * 0.6, COL.window);
      physics.addStaticBox(x, H + h / 2, z, w / 2, h / 2, l / 2, at.yaw);
    };
    office(dc - 95, 2.6, 7, 3.0, COL.office, COL.officeBand);
    office(dc + 20, 1.8, 2.4, 2.3, COL.stall, COL.stallTop);
    // Name boards: hanging under the canopy every 40 m and standing at both platform ends (both faces).
    const board = (s: number, lat: number, y: number, w: number, h: number) => {
      const at = line.at(s);
      const x = at.x + at.nx * lat, z = at.z + at.nz * lat;
      for (const f of [1, -1]) {
        const nrm = new THREE.Vector3(at.nx * f, 0, at.nz * f);
        const u = f > 0 ? [0, 1, 1, 0] : [1, 0, 0, 1];
        const p = (along: number, up: number) => new THREE.Vector3(x + at.tx * along + nrm.x * 0.03, y + up, z + at.tz * along + nrm.z * 0.03);
        boards.quad([p(-w / 2, 0), p(w / 2, 0), p(w / 2, h), p(-w / 2, h)], nrm, COL.tube, [u[0], 0, u[1], 0, u[1], 0.5, u[0], 0.5]);
      }
      struct.box(x, y - 0.05, z, at.yaw, 0.05, h + 0.1, w + 0.1, COL.fixture);
    };
    for (let s = c0 + 20; s < c1; s += 40) if (!stairs(s)) board(s, mid, H + 2.75, 2.8, 0.62);
    for (const s of [d0 + 6, d1 - 6]) {
      const at = line.at(s);
      board(s, mid, H + 1.6, 3.4, 0.75);
      for (const e of [-1.5, 1.5]) struct.box(at.x + at.nx * mid + at.tx * e, H, at.z + at.nz * mid + at.tz * e, at.yaw, 0.08, 1.6, 0.08, COL.fixture);
    }
    // Train indicator over the middle (the board texture's lower half)
    if (dc - 30 > d0 + 10) {
      const at = line.at(dc - 30);
      const x = at.x + at.nx * mid, z = at.z + at.nz * mid;
      for (const f of [1, -1]) {
        const nrm = new THREE.Vector3(at.tx * f, 0, at.tz * f);
        const lat = new THREE.Vector3(at.nx, 0, at.nz);
        const p = (a: number, up: number) => new THREE.Vector3(x + lat.x * a + nrm.x * 0.08, H + 2.6 + up, z + lat.z * a + nrm.z * 0.08);
        const u = f > 0 ? [1, 0] : [0, 1];
        boards.quad([p(-1.6, 0), p(1.6, 0), p(1.6, 0.8), p(-1.6, 0.8)], nrm, COL.tube, [u[0], 0.52, u[1], 0.52, u[1], 1, u[0], 1]);
      }
      struct.box(x, H + 2.55, z, at.yaw + Math.PI / 2, 3.3, 0.9, 0.12, COL.fixture);
    }
  }

  /** Foot overbridge across both tracks at distance s, with stairs down to each platform. */
  private footbridge(line: Line, s: number, struct: Geo, coll: Geo) {
    const half = FOB_HALF, span = PLAT_IN + PLAT_W - 0.4;
    const at = line.at(s);
    const deck = [line.pt(s - half, -span, FOB_H), line.pt(s - half, span, FOB_H), line.pt(s + half, span, FOB_H), line.pt(s + half, -span, FOB_H)];
    struct.quad(deck, UP, COL.fob);
    struct.quad(deck.map((v) => v.clone().setY(FOB_H - 0.3)), UP.clone().negate(), COL.fob);
    coll.quad(deck.map((v) => v.clone()), UP);
    // Side walls (parapets) along both edges of the deck, open on the near side where the stairs come up
    const mid = PLAT_IN + PLAT_W / 2, sw = 1.2, run = STAIR_RUN, steps = 24;
    const runs: [number, number, number][] = [[half, -span, span], [-half, -span, -mid - sw], [-half, -mid + sw, mid - sw], [-half, mid + sw, span]];
    for (const [e, l0, l1] of runs) {
      const w = [line.pt(s + e, l0, FOB_H - 0.3), line.pt(s + e, l1, FOB_H - 0.3), line.pt(s + e, l1, FOB_H + 1.15), line.pt(s + e, l0, FOB_H + 1.15)];
      const nrm = new THREE.Vector3(at.tx * Math.sign(e), 0, at.tz * Math.sign(e));
      struct.quad(w, nrm, COL.fobRail);
      struct.quad(w.map((v) => v.clone()), nrm.clone().negate(), COL.fobRail);
      coll.quad(w.map((v) => v.clone()), nrm.clone().negate());
    }
    // End walls, so nobody walks off the ends of the deck
    for (const l of [-span, span]) {
      const w = [line.pt(s - half, l, FOB_H - 0.3), line.pt(s + half, l, FOB_H - 0.3), line.pt(s + half, l, FOB_H + 1.15), line.pt(s - half, l, FOB_H + 1.15)];
      const nrm = new THREE.Vector3(at.nx * Math.sign(l), 0, at.nz * Math.sign(l));
      struct.quad(w, nrm, COL.fobRail);
      struct.quad(w.map((v) => v.clone()), nrm.clone().negate(), COL.fobRail);
      coll.quad(w.map((v) => v.clone()), nrm.clone().negate());
    }
    // Roof over the deck, on four posts
    const roof = [line.pt(s - half - 0.3, -span, FOB_H + 3), line.pt(s - half - 0.3, span, FOB_H + 3), line.pt(s + half + 0.3, span, FOB_H + 3), line.pt(s + half + 0.3, -span, FOB_H + 3)];
    struct.quad(roof, UP, COL.roofTop);
    struct.quad(roof.map((v) => v.clone().setY(v.y - 0.1)), UP.clone().negate(), COL.roofUnder);
    for (const e of [-half, half]) for (const l of [-span, span]) {
      const p = line.pt(s + e, l, 0);
      struct.box(p.x, FOB_H, p.z, at.yaw, 0.15, 3, 0.15, COL.column);
      struct.box(p.x, 0, p.z, at.yaw, 0.4, FOB_H - 0.3, 0.4, COL.column);
    }
    // Stairs: from the deck edge down along each platform (steps to look at, a ramp to walk on)
    for (const side of [1, -1]) {
      const l = side * mid;
      for (let k = 0; k < steps; k++) {
        const y = PLAT_H + ((FOB_H - PLAT_H) * (steps - k)) / steps;
        const sa = s - half - (run * k) / steps, sb = s - half - (run * (k + 1)) / steps;
        const p = line.at((sa + sb) / 2);
        struct.box(p.x + p.nx * l, PLAT_H, p.z + p.nz * l, p.yaw, sw * 2, y - PLAT_H, Math.abs(sa - sb) + 0.01, COL.step);
      }
      const r = [line.pt(s - half - run, l - sw, PLAT_H), line.pt(s - half - run, l + sw, PLAT_H), line.pt(s - half, l + sw, FOB_H), line.pt(s - half, l - sw, FOB_H)];
      coll.quad(r, UP);
      // Handrail walls either side of the stairs
      for (const e of [-sw, sw]) {
        const a0 = line.at(s - half), nrm = new THREE.Vector3(a0.nx * Math.sign(e), 0, a0.nz * Math.sign(e));
        const w = [line.pt(s - half - run, l + e, PLAT_H), line.pt(s - half, l + e, FOB_H), line.pt(s - half, l + e, FOB_H + 1.1), line.pt(s - half - run, l + e, PLAT_H + 1.1)];
        struct.quad(w, nrm, COL.fobRail);
        struct.quad(w.map((v) => v.clone()), nrm.clone().negate(), COL.fobRail);
        coll.quad(w.map((v) => v.clone()), nrm);
      }
    }
  }

  // ------------------------------------------------------------------ people waiting
  private addWaiters(line: Line, side: 1 | -1, dc: number, d0: number, d1: number, station: string) {
    let seed = 0;
    for (const ch of station + line.data.id + side) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) | 0;
      return ((seed >>> 8) & 0xffff) / 0x10000;
    };
    const people: Waiter[] = [];
    const mid = side * (PLAT_IN + PLAT_W / 2);
    for (let k = 0; k < 70; k++) {
      // Most stand near the edge where the doors will be; some by the columns.
      let s = dc + (rnd() - 0.5) * (TRAIN_LENGTH - 20);
      if (s > dc + FOB_AT - FOB_HALF - STAIR_RUN - 1.5 && s < dc + FOB_AT + FOB_HALF + 1.5) s -= STAIR_RUN + FOB_HALF * 2 + 3;
      if (s < d0 + 3 || s > d1 - 3) continue;
      const lat = side * (PLAT_IN + 0.8 + rnd() * (PLAT_W - 2.0));
      const at = line.at(s);
      const face = at.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2) + (rnd() - 0.5) * 1.2;
      people.push({ x: at.x + at.nx * lat, z: at.z + at.nz * lat, yaw: face, sit: false, seed: (rnd() * 1e9) | 0, order: rnd() });
    }
    // Some on the benches
    // (on the benches: the same spots as in furnish)
    const c0 = Math.max(d0 + 10, dc - 75), c1 = Math.min(d1 - 10, dc + 75);
    for (let s = c0 + 5; s < c1; s += 20) {
      if (s > dc + FOB_AT - FOB_HALF - STAIR_RUN - 1.5 && s < dc + FOB_AT + FOB_HALF + 1.5) continue;
      const at = line.at(s);
      const l = mid - side * 0.5;
      const face = at.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      for (const e of [-0.55, 0, 0.55]) {
        if (rnd() < 0.4) continue;
        const fx = Math.cos(face) * e - Math.sin(face) * 0.05, fz = -Math.sin(face) * e - Math.cos(face) * 0.05;
        people.push({ x: at.x + at.nx * l + fx, z: at.z + at.nz * l + fz, yaw: face, sit: true, seed: (rnd() * 1e9) | 0, order: rnd() * 0.5 });
      }
    }
    const c = line.pt(dc, mid, 0);
    this.waits.push({ line: line.data.id, station, dir: side, x: c.x, z: c.z, people });
  }

  /**
   * People waiting on the platforms near `focus` (added to the train passengers list, which the crowd
   * draws). The platform fills up after a train leaves and empties while the next one stands there.
   */
  addWaiting(out: { x: number; y: number; z: number; yaw: number; sit: boolean; seed: number }[], focus: THREE.Vector3, gameMinutes: number, max = 90) {
    const now = worldSeconds(gameMinutes);
    const hour = (gameMinutes / 60) % 24;
    const busy = hour >= 8 && hour < 11 || hour >= 17.5 && hour < 21 ? 1 : hour >= 6 && hour < 23 ? 0.5 : 0.12;
    const inService = gameMinutes % 1440 >= RAIL.firstDeparture - 10 || gameMinutes % 1440 < RAIL.lastDeparture - 1440 + 60;
    let added = 0;
    for (const w of this.waits) {
      if (Math.hypot(w.x - focus.x, w.z - focus.z) > 190) continue;
      const prof = this.profiles.get(w.line)?.[w.dir];
      const i = prof ? prof.names.indexOf(w.station) : -1;
      let fill = 0.15;
      if (prof && i >= 0 && i < prof.names.length - 1 && inService) {
        const dayStart = worldSeconds(Math.floor(gameMinutes / 1440) * 1440 + RAIL.firstDeparture);
        const phase = (((now - dayStart - prof.depart[i]) % RAIL.headway) + RAIL.headway) % RAIL.headway;
        const wait = RAIL.headway - RAIL.dwell;
        fill = phase < wait ? phase / wait : (RAIL.headway - phase) / RAIL.dwell;
      }
      for (const p of w.people) {
        if (added >= max) return;
        if (p.order > fill * busy * (p.sit ? 1.6 : 1)) continue;
        if ((p.x - focus.x) ** 2 + (p.z - focus.z) ** 2 > 70 * 70) continue;
        out.push({ x: p.x, y: PLAT_H, z: p.z, yaw: p.yaw, sit: p.sit, seed: p.seed });
        added++;
      }
    }
  }
}

/** Concrete sleepers on a transparent strip (alpha-tested), one per texture repeat. */
function sleeperTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 64, 64);
  g.fillStyle = '#a8a39a';
  g.fillRect(0, 20, 64, 22);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, 38, 64, 4);
  g.fillStyle = '#5c5146';
  for (const x of [13, 47]) g.fillRect(x - 3, 22, 6, 18);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const boardCache = new Map<string, THREE.MeshStandardMaterial>();
/**
 * One texture per station: the top half is the yellow Indian Railways name board (English and
 * Devanagari-style band), the bottom half the orange-on-black train indicator.
 */
function boardMaterial(name: string) {
  let m = boardCache.get(name);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2c618';
  g.fillRect(0, 128, 512, 128);
  g.strokeStyle = '#111';
  g.lineWidth = 6;
  g.strokeRect(6, 134, 500, 116);
  g.fillStyle = '#111';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const up = name.toUpperCase();
  let size = 54;
  g.font = `800 ${size}px Inter, Arial, sans-serif`;
  while (g.measureText(up).width > 470 && size > 20) g.font = `800 ${--size}px Inter, Arial, sans-serif`;
  g.fillText(up, 256, 178);
  g.font = '600 22px Inter, Arial, sans-serif';
  g.fillText('MUMBAI SUBURBAN RAILWAY', 256, 228, 470);
  // Indicator
  g.fillStyle = '#0b0b0b';
  g.fillRect(0, 0, 512, 124);
  g.fillStyle = '#ff9b1a';
  g.font = '700 30px "Courier New", monospace';
  g.textAlign = 'left';
  g.fillText('SLOW   12 CAR   PF', 18, 34);
  g.fillText(up.slice(0, 16), 18, 74);
  g.fillStyle = '#ff4d1a';
  g.fillText('ON TIME', 18, 108);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.15, side: THREE.FrontSide });
  boardCache.set(name, m);
  return m;
}
