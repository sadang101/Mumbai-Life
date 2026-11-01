import * as THREE from 'three';
import { RAIL, runProfile, trainsAt, type RailLineData, type RunProfile, type TrainState } from '@ml/shared';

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
const W = 3.66, FLOOR = 1.05, ROOF = 4.15, R = 0.7;
const LIVERY: Record<string, { band: string; body: string; roof: string }> = {
  WR: { band: '#7a1f2b', body: '#e9e4d8', roof: '#8d8f93' },
  CR: { band: '#e0a100', body: '#ecebe6', roof: '#8d8f93' },
  HR: { band: '#5b3f8c', body: '#e6e6ea', roof: '#8d8f93' },
};

/** Cross-section around the car (left skirt -> roof -> right skirt), as (lateral, height) points. */
function profile() {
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
    // Windows with bars and three doorways each side (always open: it's Mumbai)
    for (let i = 0; i < 12; i++) {
      const x = 30 + i * 82;
      if (Math.abs(x + 28 - 179) < 60 || Math.abs(x + 28 - 512) < 60 || Math.abs(x + 28 - 845) < 60) continue;
      ctx.fillStyle = '#1d2a33';
      ctx.fillRect(x, Math.min(Y(36), Y(64)), 56, 28);
      ctx.strokeStyle = 'rgba(200,200,200,0.5)';
      for (let k = 1; k < 4; k++) {
        ctx.beginPath();
        ctx.moveTo(x, Math.min(Y(36), Y(64)) + k * 7);
        ctx.lineTo(x + 56, Math.min(Y(36), Y(64)) + k * 7);
        ctx.stroke();
      }
    }
    // Door centres at -6.5, 0 and +6.5 m along the car (matches where riders stand)
    for (const dx of [144, 477, 810]) {
      ctx.fillStyle = '#121518';
      ctx.fillRect(dx, Math.min(Y(14), Y(78)), 70, 64);
      ctx.fillStyle = '#d7a400';
      ctx.fillRect(dx - 3, Math.min(Y(14), Y(78)), 3, 64);
      ctx.fillRect(dx + 70, Math.min(Y(14), Y(78)), 3, 64);
    }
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

function capTexture(line: string) {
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
  ctx.fillText(line === 'WR' ? 'S  CHURCHGATE' : line === 'CR' ? 'S  CSMT' : 'S  HARBOUR', 128, 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A 20 m car body centred on the origin, length along +z. */
function carGeometry() {
  const prof = profile();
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
  for (let i = 0; i < capUv.count; i++) capUv.setXY(i, (capPos.getX(i) + W / 2) / W, (capPos.getY(i) - 0.55) / (ROOF - 0.55));
  const front = cap.clone().translate(0, 0, Lh);
  const back = cap.clone().rotateY(Math.PI).translate(0, 0, -Lh);
  // Underframe: bogies as dark blocks
  const under = new THREE.BoxGeometry(W - 0.6, 0.6, RAIL.carLength - 2).translate(0, 0.45, 0);
  return { body: g, caps: [front, back], under };
}

// ------------------------------------------------------------------ the train system
interface LineRuntime {
  data: RailLineData;
  path: TrackPath;
  prof: { 1: RunProfile; [-1]: RunProfile };
  body: THREE.InstancedMesh;
  caps: THREE.InstancedMesh;
}

export interface CarPose {
  pos: THREE.Vector3;
  yaw: number;
  /** Unit vector to the train's right (doors on both sides). */
  right: THREE.Vector3;
}

/** Renders every local train near the player from the shared timetable. */
export class Trains {
  readonly group = new THREE.Group();
  readonly lines = new Map<string, LineRuntime>();
  private under: THREE.InstancedMesh;
  private tmp = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = { x: 0, z: 0, tx: 1, tz: 0 };
  /** Trains currently simulated (all lines/directions), refreshed every frame. */
  current: TrainState[] = [];
  private maxCars = 260;

  constructor(lines: RailLineData[], shadows: boolean) {
    const geo = carGeometry();
    const underMat = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.8, metalness: 0.4 });
    this.under = new THREE.InstancedMesh(geo.under, underMat, this.maxCars);
    this.under.frustumCulled = false;
    this.group.add(this.under);
    const capGeo = geo.caps[0];
    for (const data of lines) {
      const bodyMat = new THREE.MeshStandardMaterial({ map: sideTexture(data.id), roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide });
      const capMat = new THREE.MeshStandardMaterial({ map: capTexture(data.id), roughness: 0.5, metalness: 0.2 });
      const body = new THREE.InstancedMesh(geo.body, bodyMat, this.maxCars);
      const caps = new THREE.InstancedMesh(capGeo, capMat, 40);
      for (const m of [body, caps]) {
        m.castShadow = shadows;
        m.receiveShadow = shadows;
        m.frustumCulled = false;
        m.count = 0;
        this.group.add(m);
      }
      this.lines.set(data.id, { data, path: new TrackPath(data.pts), prof: { 1: runProfile(data, 1), [-1]: runProfile(data, -1) }, body, caps });
    }
  }

  /** Pose of car `i` (0 = leading car) of a train. Each direction runs on its own track 2.2 m to the side. */
  carPose(t: TrainState, i: number, out?: CarPose): CarPose {
    const rt = this.lines.get(t.line)!;
    const offsetAlong = i * (RAIL.carLength + RAIL.carGap) + RAIL.carLength / 2;
    const d = t.d - t.dir * offsetAlong;
    const s = rt.path.sample(d, this.s);
    const fx = s.tx * t.dir, fz = s.tz * t.dir;
    const rx = -fz, rz = fx;
    const lateral = 2.2;
    const o = out ?? { pos: new THREE.Vector3(), yaw: 0, right: new THREE.Vector3() };
    o.pos.set(s.x + rx * lateral, 0.17, s.z + rz * lateral);
    o.yaw = Math.atan2(fx, fz);
    o.right.set(rx, 0, rz);
    return o;
  }

  update(gameMinutes: number, focus: THREE.Vector3, viewDist = 700) {
    this.current = [];
    let under = 0;
    const pose: CarPose = { pos: new THREE.Vector3(), yaw: 0, right: new THREE.Vector3() };
    for (const rt of this.lines.values()) {
      let n = 0, caps = 0;
      for (const dir of [1, -1] as const) {
        for (const t of trainsAt(rt.data, dir, rt.prof[dir], gameMinutes)) {
          this.current.push(t);
          // Cheap reject: head and tail both far away
          const head = rt.path.sample(t.d, this.s);
          if (Math.hypot(head.x - focus.x, head.z - focus.z) > viewDist + 260) continue;
          for (let i = 0; i < RAIL.cars && n < this.maxCars; i++) {
            this.carPose(t, i, pose);
            if (pose.pos.distanceTo(focus) > viewDist) continue;
            this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, pose.yaw);
            this.tmp.compose(pose.pos, this.q, new THREE.Vector3(1, 1, 1));
            rt.body.setMatrixAt(n++, this.tmp);
            if (under < this.maxCars) this.under.setMatrixAt(under++, this.tmp);
            if ((i === 0 || i === RAIL.cars - 1) && caps < 40) {
              // Cab faces: front of the leading car, back of the last car
              if (i === RAIL.cars - 1) this.q.multiply(new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI));
              this.tmp.compose(pose.pos, this.q, new THREE.Vector3(1, 1, 1));
              rt.caps.setMatrixAt(caps++, this.tmp);
            }
          }
        }
      }
      rt.body.count = n;
      rt.caps.count = caps;
      rt.body.instanceMatrix.needsUpdate = true;
      rt.caps.instanceMatrix.needsUpdate = true;
    }
    this.under.count = under;
    this.under.instanceMatrix.needsUpdate = true;
  }

  /** Train standing at a station with a car door within `r` metres of p. */
  boardable(p: THREE.Vector3, r = 5): { train: TrainState; car: number; side: number; along: number } | null {
    const pose: CarPose = { pos: new THREE.Vector3(), yaw: 0, right: new THREE.Vector3() };
    for (const t of this.current) {
      if (t.atStop < 0 || t.leavesIn < 2) continue;
      const rt = this.lines.get(t.line)!;
      if (t.atStop === rt.prof[t.dir].names.length - 1) continue; // terminating here
      for (let i = 0; i < RAIL.cars; i++) {
        this.carPose(t, i, pose);
        const dx = p.x - pose.pos.x, dz = p.z - pose.pos.z;
        if (dx * dx + dz * dz > (RAIL.carLength / 2 + r) ** 2) continue;
        const side = Math.sign(dx * pose.right.x + dz * pose.right.z) || 1;
        const lat = Math.abs(dx * pose.right.x + dz * pose.right.z);
        const fwd = { x: Math.sin(pose.yaw), z: Math.cos(pose.yaw) };
        const along = dx * fwd.x + dz * fwd.z;
        if (lat < W / 2 + r && Math.abs(along) < RAIL.carLength / 2) return { train: t, car: i, side, along };
      }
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
