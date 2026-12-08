import * as THREE from 'three';
import { RAIL, runProfile, trainsAt, worldSeconds, type RailLineData, type RunProfile, type TrainState } from '@ml/shared';
import { TRACK_GAP } from './railLayout.ts';
import { fanBladeGeometry, fanSpots, interiorGeometry, liningTexture, seatSpots, standSpots, windowsAndDoors, type Spot } from './trainInterior.ts';
import { cabGeometry, cabLampGeometry, kitGeometry, pantographGeometry } from './trainModel.ts';

/** Polyline with arc-length lookup. */
export class TrackPath {
  readonly cum: Float64Array;
  constructor(readonly pts: number[]) {
    const n = pts.length / 2;
    this.cum = new Float64Array(n);
    for (let i = 1; i < n; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
  }
  get length() {
    return this.cum[this.cum.length - 1];
  }
  /** Position and unit tangent at distance d. */
  sample(d: number, out = { x: 0, z: 0, tx: 1, tz: 0 }) {
    const c = this.cum;
    d = Math.max(0, Math.min(c[c.length - 1], d));
    let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] <= d) lo = mid;
      else hi = mid;
    }
    const seg = c[hi] - c[lo] || 1;
    const f = (d - c[lo]) / seg;
    const ax = this.pts[lo * 2], az = this.pts[lo * 2 + 1], bx = this.pts[hi * 2], bz = this.pts[hi * 2 + 1];
    out.x = ax + (bx - ax) * f;
    out.z = az + (bz - az) * f;
    out.tx = (bx - ax) / seg;
    out.tz = (bz - az) / seg;
    return out;
  }
}

// ------------------------------------------------------------------ car model
const W = 3.66, FLOOR = 1.05, R = 0.7;
const CAR_W_OUT = W, ROOF_OUT = 4.15;
/** Height of a car's floor above its pose (riders stand on it). */
export const TRAIN_FLOOR = FLOOR;
const LIVERY: Record<string, { band: string; body: string; roof: string }> = {
  WR: { band: '#7a1f2b', body: '#e9e4d8', roof: '#8d8f93' },
  CR: { band: '#e0a100', body: '#ecebe6', roof: '#8d8f93' },
  HR: { band: '#5b3f8c', body: '#e6e6ea', roof: '#8d8f93' },
};

/** Cross-section around the car (left skirt -> roof -> right skirt), as (lateral, height) points. `inset` shrinks it (the inside lining). */
function profile(inset = 0) {
  const W = CAR_W_OUT - inset * 2, ROOF = ROOF_OUT - inset;
  const pts: [number, number][] = [];
  pts.push([-W / 2 + 0.15, 0.55], [-W / 2, FLOOR], [-W / 2, ROOF - R]);
  for (let i = 1; i < 8; i++) {
    const a = Math.PI - (i / 8) * (Math.PI / 2);
    pts.push([-W / 2 + R + Math.cos(a) * R, ROOF - R + Math.sin(a) * R]);
  }
  pts.push([-W / 2 + R, ROOF], [W / 2 - R, ROOF]);
  for (let i = 1; i < 8; i++) {
    const a = Math.PI / 2 - (i / 8) * (Math.PI / 2);
    pts.push([W / 2 - R + Math.cos(a) * R, ROOF - R + Math.sin(a) * R]);
  }
  pts.push([W / 2, ROOF - R], [W / 2, FLOOR], [W / 2 - 0.15, 0.55]);
  return pts;
}

function sideTexture(line: string) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const L = LIVERY[line] ?? LIVERY.WR;
  // v: 0 (bottom of one side) .. 0.5 (roof centre) .. 1 (bottom of the other side); u along the car.
  ctx.fillStyle = L.body;
  ctx.fillRect(0, 0, 1024, 256);
  const side = (y0: number, flip: boolean) => {
    const Y = (v: number) => (flip ? 256 - y0 - v : y0 + v);
    // Skirt and band
    ctx.fillStyle = '#3b3d41';
    ctx.fillRect(0, Math.min(Y(0), Y(14)), 1024, 14);
    ctx.fillStyle = L.band;
    ctx.fillRect(0, Math.min(Y(16), Y(30)), 1024, 14);
    ctx.fillRect(0, Math.min(Y(70), Y(78)), 1024, 8);
    // Windows with bars and three open doorways each side (always open: it's Mumbai), cut out of the
    // texture so the inside shows through. Door centres at -6.5, 0 and +6.5 m (where riders stand).
    for (const dx of [144, 477, 810]) {
      ctx.fillStyle = '#d7a400';
      ctx.fillRect(dx - 3, Math.min(Y(14), Y(78)), 3, 64);
      ctx.fillRect(dx + 70, Math.min(Y(14), Y(78)), 3, 64);
    }
    windowsAndDoors(ctx, (v) => Y(v));
  };
  side(0, true);
  side(0, false);
  // Roof
  ctx.fillStyle = L.roof;
  ctx.fillRect(0, 96, 1024, 64);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (let x = 0; x < 1024; x += 128) ctx.fillRect(x + 50, 116, 30, 24);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function capTexture(line: string, dest: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const L = LIVERY[line] ?? LIVERY.WR;
  ctx.fillStyle = L.body;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = L.band;
  ctx.fillRect(0, 170, 256, 30);
  ctx.fillStyle = '#18222a';
  ctx.fillRect(28, 50, 200, 80);
  ctx.fillStyle = '#ffeaa0';
  ctx.beginPath(); ctx.arc(50, 215, 12, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(206, 215, 12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#111';
  ctx.font = '800 26px Inter, sans-serif';
  ctx.textAlign = 'center';
  // Destination board: S (slow) and where this train is going
  let size = 26;
  const text = `S  ${dest.replace(/\s*\(.*\)/, '').replace(/^Mumbai /, '').toUpperCase()}`;
  ctx.font = `800 ${size}px Inter, sans-serif`;
  while (ctx.measureText(text).width > 236 && size > 12) ctx.font = `800 ${--size}px Inter, sans-serif`;
  ctx.fillText(text, 128, 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A 20 m car body centred on the origin, length along +z (`inset` > 0: the inside lining, no caps needed). */
function carGeometry(inset = 0) {
  const prof = profile(inset);
  const per = [0];
  for (let i = 1; i < prof.length; i++) per.push(per[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const total = per[per.length - 1];
  const Lh = RAIL.carLength / 2;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i < prof.length; i++) {
    const [x, y] = prof[i];
    for (const z of [-Lh, Lh]) {
      pos.push(x, y, z);
      uv.push((z + Lh) / RAIL.carLength, per[i] / total);
    }
  }
  for (let i = 0; i < prof.length - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // End caps
  const shape = new THREE.Shape(prof.map(([x, y]) => new THREE.Vector2(x, y)));
  const cap = new THREE.ShapeGeometry(shape);
  const capPos = cap.attributes.position;
  const capUv = cap.attributes.uv;
  for (let i = 0; i < capUv.count; i++) capUv.setXY(i, (capPos.getX(i) + W / 2) / W, (capPos.getY(i) - 0.55) / (ROOF_OUT - 0.55));
  const front = cap.clone().translate(0, 0, Lh);
  const back = cap.clone().rotateY(Math.PI).translate(0, 0, -Lh);
  return { body: g, caps: [front, back] };
}

// ------------------------------------------------------------------ the train system
interface LineRuntime {
  data: RailLineData;
  path: TrackPath;
  prof: { 1: RunProfile; [-1]: RunProfile };
  body: THREE.InstancedMesh;
  /** Cab faces (with the destination board), one set per direction. */
  caps: { 1: THREE.InstancedMesh; [-1]: THREE.InstancedMesh };
  /** Plain end walls of every car (the gaps between cars are open). */
  ends: THREE.InstancedMesh;
  cab: THREE.InstancedMesh;
}

export interface CarPose {
  pos: THREE.Vector3;
  yaw: number;
  /** Unit vector to the train's right (doors on both sides). */
  right: THREE.Vector3;
}

/** A car near the player, for collisions: centre, heading, size and the train's speed (m/s). */
export interface CarBox { x: number; z: number; yaw: number; len: number; wid: number; speed: number; key: string; car: number }

const ONE = new THREE.Vector3(1, 1, 1);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const TURN = new THREE.Matrix4().makeRotationY(Math.PI);

/** Renders every local train near the player from the shared timetable. */
export class Trains {
  readonly group = new THREE.Group();
  readonly lines = new Map<string, LineRuntime>();
  private kit: THREE.InstancedMesh;
  private panto: THREE.InstancedMesh;
  private lamps: THREE.InstancedMesh;
  private lampMat: THREE.MeshStandardMaterial;
  private tmp = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private qRoll = new THREE.Quaternion();
  private s = { x: 0, z: 0, tx: 1, tz: 0 };
  /** Trains currently simulated (all lines/directions), refreshed every frame. */
  current: TrainState[] = [];
  private maxCars = 260;
  /** Inside the cars near the player: lining, fittings, spinning fans (see trainInterior.ts). */
  private lining: THREE.InstancedMesh;
  private fittings: THREE.InstancedMesh;
  private fans: THREE.InstancedMesh;
  private fanAt = fanSpots();
  private maxInside = 36;
  private fanAngle = 0;
  private seats = seatSpots();
  private stands = standSpots();
  /** People in the cars near the player this frame (world positions; Crowd draws them). */
  readonly passengers: { x: number; y: number; z: number; yaw: number; sit: boolean; seed: number }[] = [];
  /** Cars within 60 m of the player this frame (for collisions). */
  readonly nearCars: CarBox[] = [];
  /** Where the player stands inside a car: nobody else is drawn on that spot. */
  exclude: { x: number; z: number } | null = null;
  private lastTime = performance.now();
  /** Speed of each train (m/s along the track), from how far it moved since the last frame. */
  private speeds = new Map<string, { d: number; at: number; v: number }>();
  private worldT = 0;
  private tmpEnd = new THREE.Matrix4();

  constructor(lines: RailLineData[], shadows: boolean) {
    const geo = carGeometry();
    const vc = (opts: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.35, ...opts });
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number, cast = shadows) => {
      const im = new THREE.InstancedMesh(g, m, n);
      im.frustumCulled = false;
      im.count = 0;
      im.castShadow = cast;
      im.receiveShadow = shadows;
      this.group.add(im);
      return im;
    };
    this.kit = inst(kitGeometry(), vc(), this.maxCars);
    this.panto = inst(pantographGeometry(), vc({ metalness: 0.6, roughness: 0.4 }), Math.ceil(this.maxCars / 3));
    this.lampMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.3 });
    this.lamps = inst(cabLampGeometry(), this.lampMat, 40, false);
    // Inside: the lining (a slightly smaller shell, same window cut-outs), the fittings and the fans.
    this.lining = inst(carGeometry(0.07).body, new THREE.MeshStandardMaterial({ map: liningTexture(), roughness: 0.8, alphaTest: 0.5, side: THREE.DoubleSide, emissive: 0x1a1d1b }), this.maxInside, false);
    this.fittings = inst(interiorGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35, emissive: 0x1c1c1c }), this.maxInside, false);
    this.fans = inst(fanBladeGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 }), this.maxInside * this.fanAt.length, false);
    for (const data of lines) {
      const L = LIVERY[data.id] ?? LIVERY.WR;
      const bodyMat = new THREE.MeshStandardMaterial({ map: sideTexture(data.id), roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide, alphaTest: 0.5 });
      const capMat = (dest: string) => new THREE.MeshStandardMaterial({ map: capTexture(data.id, dest), roughness: 0.5, metalness: 0.2 });
      const endMat = new THREE.MeshStandardMaterial({ color: L.body, roughness: 0.6, metalness: 0.2 });
      this.lines.set(data.id, {
        data, path: new TrackPath(data.pts), prof: { 1: runProfile(data, 1), [-1]: runProfile(data, -1) },
        body: inst(geo.body, bodyMat, this.maxCars), ends: inst(geo.caps[0], endMat, this.maxCars * 2),
        caps: { 1: inst(geo.caps[0], capMat(data.stops[data.stops.length - 1].n), 40), [-1]: inst(geo.caps[0], capMat(data.stops[0].n), 40) },
        cab: inst(cabGeometry(new THREE.Color(L.band).getHex()), vc(), 40),
      });
    }
  }

  /** Brighter headlights at night (0 = day, 1 = night), and the tube lights on inside the cars. */
  setNight(n: number) {
    this.lampMat.emissiveIntensity = 0.4 + n * 2.6;
    for (const m of [this.lining.material, this.fittings.material] as THREE.MeshStandardMaterial[]) m.emissiveIntensity = 1 + n * 5;
  }

  /** Pose of car `i` (0 = leading car) of a train. Each direction runs on its own track TRACK_GAP to the side. */
  carPose(t: TrainState, i: number, out?: CarPose): CarPose {
    const rt = this.lines.get(t.line)!;
    const offsetAlong = i * (RAIL.carLength + RAIL.carGap) + RAIL.carLength / 2;
    const d = t.d - t.dir * offsetAlong;
    const s = rt.path.sample(d, this.s);
    const fx = s.tx * t.dir, fz = s.tz * t.dir;
    const rx = -fz, rz = fx;
    const o = out ?? { pos: new THREE.Vector3(), yaw: 0, right: new THREE.Vector3() };
    o.pos.set(s.x + rx * TRACK_GAP, 0.17, s.z + rz * TRACK_GAP);
    o.yaw = Math.atan2(fx, fz);
    o.right.set(rx, 0, rz);
    return o;
  }

  /** How fast a train is going (m/s), 0 when unknown. */
  speedOf(key: string) {
    return this.speeds.get(key)?.v ?? 0;
  }

  update(gameMinutes: number, focus: THREE.Vector3, viewDist = 700) {
    this.current = [];
    let kit = 0, panto = 0, lamps = 0, inside = 0, fans = 0;
    const now = performance.now();
    const realDt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.fanAngle += realDt * 14;
    this.lastTime = now;
    this.worldT = worldSeconds(gameMinutes);
    this.passengers.length = 0;
    this.nearCars.length = 0;
    // How full: packed in the rush hours, a few people late at night.
    const hour = (gameMinutes / 60) % 24;
    const full = hour >= 8 && hour < 11 || hour >= 17.5 && hour < 21 ? 1 : hour >= 6 && hour < 23 ? 0.55 : 0.2;
    const fanM = new THREE.Matrix4(), fanQ = new THREE.Quaternion(), local = new THREE.Vector3();
    const pose: CarPose = { pos: new THREE.Vector3(), yaw: 0, right: new THREE.Vector3() };
    const seen = new Set<string>();
    for (const rt of this.lines.values()) {
      let n = 0, caps = 0, ends = 0;
      const capsByDir = { 1: 0, [-1]: 0 } as Record<1 | -1, number>;
      for (const dir of [1, -1] as const) {
        for (const t of trainsAt(rt.data, dir, rt.prof[dir], gameMinutes)) {
          this.current.push(t);
          seen.add(t.key);
          const sp = this.speeds.get(t.key);
          if (!sp) this.speeds.set(t.key, { d: t.d, at: this.worldT, v: t.atStop >= 0 ? 0 : RAIL.speed });
          else if (this.worldT - sp.at > 0.05) {
            const v = Math.abs(t.d - sp.d) / (this.worldT - sp.at);
            // A clock jump (sleeping, a dev command) is not speed.
            sp.v = v > RAIL.speed * 1.5 ? sp.v : sp.v + (v - sp.v) * 0.5;
            sp.d = t.d;
            sp.at = this.worldT;
          }
          const speed = this.speeds.get(t.key)!.v;
          // Cheap reject: head and tail both far away
          const head = rt.path.sample(t.d, this.s);
          if (Math.hypot(head.x - focus.x, head.z - focus.z) > viewDist + 260) continue;
          for (let i = 0; i < RAIL.cars && n < this.maxCars; i++) {
            this.carPose(t, i, pose);
            const dist = pose.pos.distanceTo(focus);
            if (dist > viewDist) continue;
            // A little roll on the move: the cars rock on their springs (none when standing).
            const roll = Math.sin(this.worldT * 1.7 + i * 1.3 + t.k) * 0.012 * Math.min(1, speed / 15);
            this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, pose.yaw).multiply(this.qRoll.setFromAxisAngle(Z_AXIS, roll));
            this.tmp.compose(pose.pos, this.q, ONE);
            rt.body.setMatrixAt(n++, this.tmp);
            if (kit < this.maxCars) this.kit.setMatrixAt(kit++, this.tmp);
            if (i % 3 === 1 && panto < this.panto.instanceMatrix.count) this.panto.setMatrixAt(panto++, this.tmp);
            if (dist < 60) this.nearCars.push({ x: pose.pos.x, z: pose.pos.z, yaw: pose.yaw, len: RAIL.carLength, wid: 3.66, speed, key: t.key, car: i });
            // Ends: the cab on the outer end of the first and last cars, a plain wall elsewhere.
            for (const end of [1, -1] as const) {
              const cabEnd = (i === 0 && end === 1) || (i === RAIL.cars - 1 && end === -1);
              const m = end === 1 ? this.tmp : this.tmpEnd.copy(this.tmp).multiply(TURN);
              if (cabEnd && caps < 40 && capsByDir[t.dir] < 40) {
                rt.caps[t.dir].setMatrixAt(capsByDir[t.dir]++, m);
                rt.cab.setMatrixAt(caps++, m);
                if (end === 1 && lamps < 40) this.lamps.setMatrixAt(lamps++, m);
              } else if (!cabEnd && ends < rt.ends.instanceMatrix.count) rt.ends.setMatrixAt(ends++, m);
            }
            // Cars close by get an inside: lining, fittings, fans, and (closer still) passengers.
            if (dist < 80 && inside < this.maxInside) {
              this.lining.setMatrixAt(inside, this.tmp);
              this.fittings.setMatrixAt(inside, this.tmp);
              inside++;
              for (const [fx, fz] of this.fanAt) {
                fanQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.fanAngle + fx * 3 + fz);
                fanM.compose(local.set(fx, 4.15 - 0.36, fz), fanQ, ONE);
                fanM.premultiply(this.tmp);
                this.fans.setMatrixAt(fans++, fanM);
              }
              if (dist < 55) this.fillCar(t, i, pose, full);
            }
          }
        }
      }
      for (const [m, c] of [[rt.body, n], [rt.caps[1], capsByDir[1]], [rt.caps[-1], capsByDir[-1]], [rt.cab, caps], [rt.ends, ends]] as const) {
        m.count = c;
        m.instanceMatrix.needsUpdate = true;
      }
    }
    for (const k of this.speeds.keys()) if (!seen.has(k)) this.speeds.delete(k);
    for (const [m, c] of [[this.kit, kit], [this.panto, panto], [this.lamps, lamps], [this.lining, inside], [this.fittings, inside], [this.fans, fans]] as const) {
      m.count = c;
      m.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Passengers for one car: the same people every time you look (seeded by the train and car), more
   * of them in the rush hours. Seats fill first, then the doorways and the aisle.
   */
  private fillCar(t: TrainState, car: number, pose: CarPose, full: number) {
    let seed = 0;
    for (let k = 0; k < t.key.length; k++) seed = (seed * 31 + t.key.charCodeAt(k)) | 0;
    seed = (seed * 131 + car * 7919) | 0;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) | 0;
      return ((seed >>> 8) & 0xffff) / 0x10000;
    };
    const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
    const floor = pose.pos.y + FLOOR;
    const ex = this.exclude;
    const put = (sp: Spot, sit: boolean) => {
      // Car-local (x across, z along) to world: a turn by the car's yaw.
      const x = pose.pos.x + sp.x * c + sp.z * s, z = pose.pos.z - sp.x * s + sp.z * c;
      const seedP = (rnd() * 1e9) | 0;
      if (ex && (x - ex.x) ** 2 + (z - ex.z) ** 2 < 0.7 * 0.7) return;
      this.passengers.push({ x, y: floor, z, yaw: pose.yaw + sp.yaw, sit, seed: seedP });
    };
    for (const sp of this.seats) if (rnd() < 0.25 + full * 0.75) put(sp, true);
    const standing = full >= 1 ? 1 : full * 0.35;
    for (const sp of this.stands) if (rnd() < standing) put(sp, false);
  }

  /** Train standing at a station (or just pulling out) with a car door within `r` metres of p. */
  boardable(p: THREE.Vector3, r = 5, maxSpeed = 0): { train: TrainState; car: number; side: number; along: number } | null {
    // (Only cars near the player can be boarded: nearCars, gathered in update.)
    for (const c of this.nearCars) {
      const t = this.find(c.key);
      if (!t) continue;
      const rt = this.lines.get(t.line)!;
      if (t.atStop >= 0) {
        if (t.leavesIn < 2 && maxSpeed === 0) continue;
        if (t.atStop === rt.prof[t.dir].names.length - 1) continue; // terminating here
      } else if (c.speed > maxSpeed) continue;
      // Car frame: forward (sin, cos), right (-cos, sin), as in carPose.
      const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw);
      const dx = p.x - c.x, dz = p.z - c.z;
      const lat = -dx * cs + dz * sn, along = dx * sn + dz * cs;
      if (Math.abs(lat) < W / 2 + r && Math.abs(along) < RAIL.carLength / 2) return { train: t, car: c.car, side: Math.sign(lat) || 1, along };
    }
    return null;
  }

  /** Re-finds a train by key in the current frame. */
  find(key: string) {
    return this.current.find((t) => t.key === key) ?? null;
  }

  profile(line: string, dir: 1 | -1) {
    return this.lines.get(line)!.prof[dir];
  }
}
