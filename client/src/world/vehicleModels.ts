import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gltfLoader } from '../engine/loaders.ts';

/** The 'sit' clip puts the hips this far above the feet (chair height); seats are given at the cushion. */
export const SIT_HIP = 0.55;

/**
 * Procedural vehicle models. Each model is a few merged parts, one per material slot, so traffic can
 * draw every car of a model with a handful of instanced draw calls. All face +z, origin at ground centre,
 * left of travel is +x (traffic keeps left). Parts that would share a plane with the body (glass panes,
 * stripes, plates, lights) are offset 8 to 20 mm from it so nothing z-fights.
 *
 * Slots: paint (body colour, per instance), glass, trim (chrome/metal), rubber (tyres, pillars, black
 * plastic), light (headlamps), tail (rear lamps), canopy (yellow: taxi roof, auto hood, yellow plates),
 * accent (cream/white: bus band, white plates, signs), stripe (blue: police).
 */
export type Slot = 'paint' | 'glass' | 'trim' | 'rubber' | 'light' | 'tail' | 'canopy' | 'accent' | 'stripe';

export interface VehicleModel {
  kind: VehicleKind;
  parts: Partial<Record<Slot, THREE.BufferGeometry>>;
  length: number;
  width: number;
  wheelRadius: number;
  /** Where a rider sits (driver) and passengers. */
  seats: THREE.Vector3[];
  /** Fixed paint (taxi, auto, bus) or null for random colours. */
  paint: number | null;
}

export type VehicleKind = 'hatch' | 'sedan' | 'suv' | 'taxi' | 'auto' | 'bus' | 'scooter' | 'police' | 'bicycle';

/** Bevel of the body slabs: the silhouette in the middle of a slab is this much larger than the profile; the side caps are exact. */
const B = 0.04;
const V3 = THREE.Vector3;
type V3 = THREE.Vector3;

/** Extrude a side profile (z = along the car, y = up) across the given width, with rounded edges. */
function sideExtrude(profile: [number, number][], width: number, bevel = B) {
  const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, width - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  // Shape x -> vehicle z, shape y -> y, extrusion (z) -> vehicle x
  g.rotateY(-Math.PI / 2);
  g.translate(width / 2 - bevel, 0, 0);
  g.computeVertexNormals();
  return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

function cyl(r: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', seg = 10, r2 = r) {
  const g = new THREE.CylinderGeometry(r2, r, len, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return g.translate(x, y, z);
}

const merge = (gs: THREE.BufferGeometry[]) => {
  const clean = gs.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
    return n;
  });
  return mergeGeometries(clean)!;
};

/** A flat convex polygon facing `out` (fan triangulated, winding fixed to match). */
function pane(pts: THREE.Vector3[], out: THREE.Vector3) {
  const pos: number[] = [];
  const nrm: number[] = [];
  const n = new V3().subVectors(pts[1], pts[0]).cross(new V3().subVectors(pts[2], pts[0]));
  const flip = n.dot(out) < 0;
  const o = out.clone().normalize();
  for (let i = 1; i < pts.length - 1; i++) {
    const tri = flip ? [pts[0], pts[i + 1], pts[i]] : [pts[0], pts[i], pts[i + 1]];
    for (const p of tri) {
      pos.push(p.x, p.y, p.z);
      nrm.push(o.x, o.y, o.z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

/** A polygon given in side view (z, y), placed on both sides of the vehicle at |x| = x. */
function sidePanes(poly: [number, number][], x: number) {
  const mk = (sx: number) => pane(poly.map(([z, y]) => new V3(sx * x, y, z)), new V3(sx, 0, 0));
  return [mk(1), mk(-1)];
}

/** A tyre (rounded sidewall), a metal rim and a dark hub cap, axis along x, resting exactly on y = 0. */
function wheel(r: number, w: number, x: number, z: number) {
  const rim = r * 0.58;
  const pts = [
    new THREE.Vector2(rim * 0.9, -w / 2), new THREE.Vector2(r * 0.9, -w / 2), new THREE.Vector2(r * 0.985, -w * 0.36), new THREE.Vector2(r, -w * 0.15),
    new THREE.Vector2(r, w * 0.15), new THREE.Vector2(r * 0.985, w * 0.36), new THREE.Vector2(r * 0.9, w / 2), new THREE.Vector2(rim * 0.9, w / 2),
  ];
  const tire = new THREE.LatheGeometry(pts, 20);
  tire.rotateZ(Math.PI / 2);
  tire.translate(x, r, z);
  const rimG = new THREE.CylinderGeometry(rim, rim, w + 0.016, 14);
  rimG.rotateZ(Math.PI / 2);
  rimG.translate(x, r, z);
  const hub = new THREE.CylinderGeometry(rim * 0.42, rim * 0.42, w + 0.04, 10);
  hub.rotateZ(Math.PI / 2);
  hub.translate(x, r, z);
  return { tire, rim: rimG, hub };
}

type Wheel = ReturnType<typeof wheel>;
const wheelParts = (ws: Wheel[]) => ({ rubber: [...ws.map((w) => w.tire), ...ws.map((w) => w.hub)], trim: ws.map((w) => w.rim) });

/** Points of a wheel-arch notch cut into the underside of a side profile, going towards +z. */
function arch(zw: number, wr: number, yb: number, ra: number): [number, number][] {
  const dy = yb - wr;
  if (Math.abs(dy) >= ra) return [];
  const c = Math.sqrt(ra * ra - dy * dy);
  const t0 = Math.atan2(dy, c);
  const out: [number, number][] = [[zw - c, yb]];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = Math.PI - t0 - (i / n) * (Math.PI - 2 * t0);
    out.push([zw + ra * Math.cos(t), wr + ra * Math.sin(t)]);
  }
  out.push([zw + c, yb]);
  return out;
}

// ---------------------------------------------------------------------------- cars

interface CarSpec {
  L: number;
  W: number;
  /** Cabin (greenhouse) width. */
  Wc: number;
  sill: number;
  belt: number;
  beltRear: number;
  roof: number;
  /** Cabin z: rear base, rear top, front top, front base. */
  r0: number;
  r1: number;
  f1: number;
  f0: number;
  hoodDrop: number;
  wr: number;
  ww: number;
  wzF: number;
  wzR: number;
  /** z of the B pillars (splits the door windows). */
  pillars: number[];
  suv?: boolean;
  taxi?: boolean;
  police?: boolean;
  hatch?: boolean;
  seatsY: number;
}

const SPECS: Record<'hatch' | 'sedan' | 'suv' | 'taxi' | 'police', CarSpec> = {
  hatch: { L: 3.7, W: 1.66, Wc: 1.5, sill: 0.3, belt: 0.92, beltRear: 0.92, roof: 1.48, r0: -1.78, r1: -1.52, f1: 0.62, f0: 1.0, hoodDrop: 0.24, wr: 0.3, ww: 0.2, wzF: 1.12, wzR: -1.1, pillars: [-0.18], hatch: true, seatsY: 0.45 },
  sedan: { L: 4.4, W: 1.74, Wc: 1.56, sill: 0.3, belt: 0.92, beltRear: 0.86, roof: 1.46, r0: -0.98, r1: -0.62, f1: 0.58, f0: 1.14, hoodDrop: 0.26, wr: 0.31, ww: 0.21, wzF: 1.32, wzR: -1.3, pillars: [-0.02], seatsY: 0.45 },
  suv: { L: 4.5, W: 1.86, Wc: 1.72, sill: 0.42, belt: 1.16, beltRear: 1.16, roof: 1.84, r0: -2.2, r1: -2.12, f1: 0.82, f0: 1.02, hoodDrop: 0.22, wr: 0.37, ww: 0.24, wzF: 1.4, wzR: -1.35, pillars: [-0.5, 0.2], suv: true, seatsY: 0.55 },
  taxi: { L: 4.1, W: 1.58, Wc: 1.42, sill: 0.3, belt: 0.95, beltRear: 0.9, roof: 1.5, r0: -1.0, r1: -0.9, f1: 0.5, f0: 0.62, hoodDrop: 0.2, wr: 0.3, ww: 0.17, wzF: 1.28, wzR: -1.18, pillars: [-0.18], taxi: true, seatsY: 0.45 },
  police: { L: 4.5, W: 1.86, Wc: 1.72, sill: 0.42, belt: 1.16, beltRear: 1.16, roof: 1.84, r0: -2.2, r1: -2.12, f1: 0.82, f0: 1.02, hoodDrop: 0.22, wr: 0.37, ww: 0.24, wzF: 1.4, wzR: -1.35, pillars: [-0.5, 0.2], suv: true, police: true, seatsY: 0.55 },
};

/** Letters for the POLICE lettering, 3 x 5 pixels each (row 0 = top). */
const GLYPHS: Record<string, string[]> = {
  P: ['111', '101', '111', '100', '100'], O: ['111', '101', '101', '101', '111'], L: ['100', '100', '100', '100', '111'],
  I: ['111', '010', '010', '010', '111'], C: ['111', '100', '100', '100', '111'], E: ['111', '100', '111', '100', '111'],
};

function lettering(text: string, x: number, y: number, z0: number, px: number, sx: number) {
  const out: THREE.BufferGeometry[] = [];
  let z = z0;
  for (const ch of text) {
    const gl = GLYPHS[ch];
    gl.forEach((row, ry) => [...row].forEach((c, cx) => {
      if (c === '1') out.push(box(0.012, px * 0.92, px * 0.92, sx * x, y - ry * px, z - sx * cx * px));
    }));
    z -= sx * 4 * px;
  }
  return out;
}

function car(kind: 'hatch' | 'sedan' | 'suv' | 'taxi' | 'police'): VehicleModel {
  const s = SPECS[kind];
  const { L, W, Wc, sill, belt, beltRear, roof, r0, r1, f1, f0, hoodDrop, wr, ww, wzF, wzR } = s;
  const h = L / 2;
  const ra = wr + 0.08;
  const yb = sill;
  // ---- lower body (side profile) with wheel arches
  const prof: [number, number][] = [[-h + 0.06, yb]];
  prof.push(...arch(wzR, wr, yb, ra), ...arch(wzF, wr, yb, ra));
  prof.push([h - 0.06, yb], [h, yb + 0.16], [h, belt - hoodDrop], [h - 0.16, belt - hoodDrop + 0.08], [f0 + 0.1, belt - 0.02], [f0 - 0.1, belt]);
  prof.push([r0 + 0.1, belt]);
  if (s.hatch || s.suv) prof.push([-h + 0.05, beltRear], [-h, beltRear - 0.12], [-h, yb + 0.2]);
  else prof.push([r0 - 0.2, beltRear], [-h + 0.2, beltRear], [-h, beltRear - 0.14], [-h, yb + 0.2]);
  const body = sideExtrude(prof, W, B);
  // Dark fill inside each wheel arch (so you never see through the car), behind the wheels.
  const fills = [wzR, wzF].map((zw) => box(W - 0.46, ra + 0.02, 2 * ra, 0, yb + (ra - 0.02) / 2 + 0.02, zw));
  // ---- cabin (dark pillars) and roof plate
  const cab: [number, number][] = [[r0, belt - 0.07], [r1, roof], [f1, roof], [f0, belt - 0.07]];
  const cabin = sideExtrude(cab, Wc, 0.03);
  const roofPlate = sideExtrude([[r1 - 0.03, roof + 0.0], [r1 + 0.04, roof + 0.045], [f1 - 0.04, roof + 0.045], [f1 + 0.03, roof + 0.0]], Wc + 0.02, 0.012);
  // ---- glass: side panes between pillars, raked windscreens
  const slope = (y: number, zb: number, zt: number) => zb + ((zt - zb) * (y - (belt - 0.07))) / (roof - (belt - 0.07));
  const y0 = belt + 0.06, y1 = roof - 0.06;
  const rear = (y: number) => slope(y, r0, r1) + 0.1;
  const front = (y: number) => slope(y, f0, f1) - 0.1;
  const edges = [rear(y0), ...s.pillars.map((z) => z - 0.035), front(y0)];
  const glassParts: THREE.BufferGeometry[] = [];
  const bounds = [rear, ...s.pillars.map((z) => (_y: number) => z), front];
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = i === 0 ? rear : (y: number) => bounds[i](y) + 0.035;
    const b = i === bounds.length - 2 ? front : (y: number) => bounds[i + 1](y) - 0.035;
    glassParts.push(...sidePanes([[a(y0), y0], [a(y1), y1], [b(y1), y1], [b(y0), y0]], Wc / 2 + 0.012));
  }
  void edges;
  const wx = Wc / 2 - 0.09;
  const nF = new V3(0, f0 - f1, roof - belt).normalize();
  const nR = new V3(0, r0 - r1, -(roof - belt)).normalize();
  const pt = (x: number, y: number, zb: number, zt: number, n: V3, off: number) => new V3(x, y, slope(y, zb, zt)).addScaledVector(n, off);
  glassParts.push(pane([pt(-wx, y0, f0, f1, nF, 0.014), pt(wx, y0, f0, f1, nF, 0.014), pt(wx - 0.03, y1, f0, f1, nF, 0.014), pt(-wx + 0.03, y1, f0, f1, nF, 0.014)], nF));
  glassParts.push(pane([pt(-wx, y0, r0, r1, nR, 0.014), pt(wx, y0, r0, r1, nR, 0.014), pt(wx - 0.03, y1, r0, r1, nR, 0.014), pt(-wx + 0.03, y1, r0, r1, nR, 0.014)], nR));
  // ---- wheels
  const wxp = W / 2 - ww / 2 - 0.035;
  const ws: Wheel[] = [wheel(wr, ww, -wxp, wzF), wheel(wr, ww, wxp, wzF), wheel(wr, ww, -wxp, wzR), wheel(wr, ww, wxp, wzR)];
  const wp = wheelParts(ws);
  // ---- front and rear ends (flat faces sit at h + B)
  const fz = h + B, rz = -h - B;
  const hlx = W / 2 - 0.3;
  const lights: THREE.BufferGeometry[] = s.taxi
    ? [cyl(0.1, 0.07, -hlx + 0.08, belt - 0.3, fz - 0.015, 'z', 14), cyl(0.1, 0.07, hlx - 0.08, belt - 0.3, fz - 0.015, 'z', 14)]
    : [box(0.36, 0.13, 0.07, -hlx, belt - 0.3, fz - 0.015), box(0.36, 0.13, 0.07, hlx, belt - 0.3, fz - 0.015)];
  const tails: THREE.BufferGeometry[] = [box(0.3, 0.15, 0.06, -(W / 2 - 0.26), belt - 0.2, rz + 0.012), box(0.3, 0.15, 0.06, W / 2 - 0.26, belt - 0.2, rz + 0.012)];
  const paintParts: THREE.BufferGeometry[] = [body];
  const trim: THREE.BufferGeometry[] = [...wp.trim];
  const rubber: THREE.BufferGeometry[] = [cabin, ...fills, ...wp.rubber];
  const canopy: THREE.BufferGeometry[] = [];
  const accent: THREE.BufferGeometry[] = [];
  const stripe: THREE.BufferGeometry[] = [];
  // bumpers
  if (s.taxi) {
    trim.push(box(W + 0.04, 0.12, 0.12, 0, yb + 0.16, fz + 0.03), box(W + 0.04, 0.12, 0.12, 0, yb + 0.16, rz - 0.03));
    for (let i = -3; i <= 3; i++) trim.push(box(0.03, 0.2, 0.03, i * 0.08, belt - 0.4, fz + 0.01));
  } else {
    paintParts.push(box(W - 0.02, 0.2, 0.1, 0, yb + 0.12, fz - 0.01), box(W - 0.02, 0.2, 0.1, 0, yb + 0.12, rz + 0.01));
    rubber.push(box(W - 0.5, 0.07, 0.04, 0, yb + 0.05, fz + 0.03), box(W - 0.5, 0.07, 0.04, 0, yb + 0.05, rz - 0.03));
    // grille: dark panel framed in metal
    rubber.push(box(0.84, 0.17, 0.03, 0, belt - 0.32, fz + 0.002));
    trim.push(box(0.9, 0.025, 0.04, 0, belt - 0.215, fz + 0.012), box(0.9, 0.025, 0.04, 0, belt - 0.425, fz + 0.012));
  }
  // number plates: white at the front, yellow at the rear of taxis
  accent.push(box(0.46, 0.115, 0.012, 0, yb + 0.3, fz + (s.taxi ? 0.095 : 0.062)));
  (s.taxi ? canopy : accent).push(box(0.46, 0.115, 0.012, 0, beltRear - 0.44, rz - (s.taxi ? 0.095 : 0.016)));
  // door handles and side mirrors
  const mirrorZ = front(belt) + 0.12;
  for (const sx of [-1, 1]) {
    for (const z of [...s.pillars.map((p) => p - 0.28), s.pillars[s.pillars.length - 1] + 0.28]) trim.push(box(0.014, 0.025, 0.12, sx * (W / 2 + 0.008), belt - 0.1, z));
    rubber.push(box(0.1, 0.1, 0.06, sx * (W / 2 + 0.1), belt + 0.12, mirrorZ), box(0.1, 0.02, 0.02, sx * (W / 2 + 0.03), belt + 0.08, mirrorZ));
    // wheel-arch lips
    for (const zw of [wzF, wzR]) rubber.push(box(0.025, 0.04, 2 * ra - 0.04, sx * (W / 2 + 0.012), yb + ra * 0.62, zw));
  }
  if (s.taxi) {
    // Premier Padmini: black body, yellow roof, a roof sign
    canopy.push(roofPlate, box(Wc - 0.5, 0.16, 0.06, 0, roof + 0.045, f1 + 0.02));
    accent.push(box(0.62, 0.17, 0.26, 0, roof + 0.13, -0.05));
    rubber.push(box(0.64, 0.03, 0.28, 0, roof + 0.045, -0.05));
    trim.push(box(0.9, 0.04, 0.04, 0, belt - 0.12, fz + 0.01));
  } else {
    paintParts.push(roofPlate);
  }
  if (s.suv) {
    // roof rails and a rear-mounted spare wheel
    trim.push(box(0.03, 0.03, r1 - f1 - 1.2 > 0 ? 1 : 2.4, -(Wc / 2 - 0.1), roof + 0.075, -0.6), box(0.03, 0.03, 2.4, Wc / 2 - 0.1, roof + 0.075, -0.6));
    const sp = cyl(0.33, 0.2, 0, 0.98, rz - 0.12, 'z', 16);
    rubber.push(sp);
    trim.push(cyl(0.18, 0.215, 0, 0.98, rz - 0.12, 'z', 12));
  }
  if (s.police) {
    // white Bolero-type jeep: blue band, POLICE lettering and a light bar
    for (const sx of [-1, 1]) stripe.push(box(0.012, 0.1, L - 1.5, sx * (W / 2 + 0.012), belt - 0.3, -0.05));
    stripe.push(...lettering('POLICE', W / 2 + 0.014, belt - 0.02, 0.85, 0.05, 1), ...lettering('POLICE', W / 2 + 0.014, belt - 0.02, -0.85, 0.05, -1));
    rubber.push(box(1.0, 0.05, 0.3, 0, roof + 0.07, 0.28));
    paintParts.push(box(1.0, 0.0001, 0.0001, 0, 0, 0));
    tails.push(box(0.42, 0.1, 0.26, -0.26, roof + 0.12, 0.28));
    stripe.push(box(0.42, 0.1, 0.26, 0.26, roof + 0.12, 0.28));
    // bull bar
    trim.push(box(W - 0.5, 0.05, 0.05, 0, yb + 0.32, fz + 0.12), box(0.05, 0.3, 0.05, -(W / 2 - 0.5), yb + 0.2, fz + 0.1), box(0.05, 0.3, 0.05, W / 2 - 0.5, yb + 0.2, fz + 0.1));
  }
  const parts: VehicleModel['parts'] = {
    paint: merge(paintParts),
    glass: merge(glassParts),
    trim: merge(trim),
    rubber: merge(rubber),
    light: merge(lights),
    tail: merge(tails),
  };
  if (canopy.length) parts.canopy = merge(canopy);
  if (accent.length) parts.accent = merge(accent);
  if (stripe.length) parts.stripe = merge(stripe);
  const sy = s.seatsY;
  return {
    kind: kind === 'police' ? 'police' : kind, parts, length: L, width: W, wheelRadius: wr,
    seats: [new V3(0.36, sy, 0.1), new V3(-0.36, sy, 0.1), new V3(0.36, sy, -0.8)],
    paint: kind === 'taxi' ? 0x151515 : kind === 'police' ? 0xf4f4f4 : null,
  };
}

// ---------------------------------------------------------------------------- auto rickshaw

function auto(): VehicleModel {
  // Bajaj RE: black lower body, yellow roof that curves down at the back, open sides, one front wheel
  // under a narrow nose with a single headlamp, handlebar and a framed windscreen, a bench for three.
  const L = 2.6, h = L / 2, W = 1.18;
  const fz = h + B, rz = -h - B;
  // Passenger tub: a tall block at the back (engine cover behind the bench), the floor in front of it.
  const tub = sideExtrude([[-h, 0.34], [-h, 1.02], [-h + 0.1, 1.1], [-h + 0.28, 1.1], [-h + 0.32, 0.44], [-0.1, 0.44], [-0.1, 0.34]], W, B);
  const floor = box(W - 0.14, 0.1, 0.62, 0, 0.36, 0.2);
  const sills = [-1, 1].map((sx) => box(0.07, 0.17, 1.2, sx * (W / 2 - 0.07), 0.52, -0.62));
  // Nose: narrow, sloping down to the headlamp, bottom raised over the front wheel.
  const nose = sideExtrude([[0.42, 0.34], [0.42, 1.0], [0.56, 1.06], [0.96, 0.98], [1.22, 0.86], [h, 0.68], [h - 0.03, 0.54], [1.12, 0.52], [0.78, 0.52], [0.7, 0.34]], 0.72, B);
  const mudguard = new THREE.CylinderGeometry(0.31, 0.31, 0.16, 14, 1, true, 0, Math.PI);
  mudguard.rotateZ(Math.PI / 2);
  mudguard.rotateY(Math.PI / 2);
  mudguard.translate(0, 0.4, 1.0);
  // Yellow roof: a convex dome that falls away at the back (double-sided surface).
  const roofG = roofSurface(0.7, -1.3, 0.62);
  const brow = box(1.34, 0.045, 0.2, 0, 1.55, 0.57);
  const rearCurtain = pane([new V3(-0.64, 1.3, -1.325), new V3(0.64, 1.3, -1.325), new V3(0.62, 1.0, -1.34), new V3(-0.62, 1.0, -1.34)], new V3(0, 0, -1));
  const stripeY = [-1, 1].map((sx) => box(0.012, 0.055, 0.8, sx * (W / 2 + 0.006), 0.8, -0.78));
  // Windscreen: glass in a thin frame, leaning back.
  const wsB = new V3(0, 1.06, 0.58), wsT = new V3(0, 1.6, 0.4);
  const wsGlass = pane([new V3(-0.5, wsB.y, wsB.z + 0.01), new V3(0.5, wsB.y, wsB.z + 0.01), new V3(0.49, wsT.y, wsT.z + 0.01), new V3(-0.49, wsT.y, wsT.z + 0.01)], new V3(0, 0.3, 1));
  const frame: THREE.BufferGeometry[] = [
    box(1.06, 0.035, 0.035, 0, 1.06, 0.585), box(1.04, 0.035, 0.035, 0, 1.61, 0.395),
    cyl(0.017, 0.56, -0.52, 1.33, 0.49, 'y'), cyl(0.017, 0.56, 0.52, 1.33, 0.49, 'y'), cyl(0.012, 0.5, 0, 1.33, 0.492, 'y'),
  ];
  frame.forEach((g, i) => { if (i >= 2) g.rotateX(0); });
  // Posts: front pair beside the windscreen, a middle pair at the back of the driver, a rear pair.
  const posts = [-1, 1].flatMap((sx) => [
    cyl(0.02, 0.58, sx * 0.62, 1.28, 0.5, 'y'), cyl(0.02, 1.0, sx * 0.62, 1.04, -0.22, 'y'), cyl(0.02, 0.4, sx * 0.62, 1.2, -1.25, 'y'),
  ]);
  // Grab rails along each side of the bench.
  const rails = [-1, 1].map((sx) => cyl(0.014, 1.05, sx * 0.63, 1.1, -0.72, 'z'));
  // Seats
  const bench = [box(W - 0.2, 0.12, 0.46, 0, 0.52, -0.72), box(W - 0.2, 0.5, 0.09, 0, 0.84, -0.99)];
  const driver = [box(0.5, 0.1, 0.36, 0, 0.5, 0.24), box(0.5, 0.36, 0.07, 0, 0.72, 0.08)];
  // Wheels: one at the front, two at the back.
  const ws = [wheel(0.24, 0.12, 0, 1.0), wheel(0.24, 0.15, -0.56, -0.78), wheel(0.24, 0.15, 0.56, -0.78)];
  const wp = wheelParts(ws);
  const fork = [-1, 1].map((sx) => cyl(0.014, 0.58, sx * 0.1, 0.5, 0.97, 'y'));
  // Handlebar, grips, mirrors, meter.
  const bar = cyl(0.02, 0.7, 0, 1.12, 0.5, 'x');
  const grips = [-1, 1].map((sx) => cyl(0.03, 0.12, sx * 0.34, 1.12, 0.5, 'x'));
  const mirrors = [-1, 1].flatMap((sx) => [cyl(0.01, 0.3, sx * 0.4, 1.28, 0.55, 'y'), box(0.09, 0.07, 0.02, sx * 0.4, 1.45, 0.55)]);
  const meter = box(0.16, 0.12, 0.08, 0.14, 1.04, 0.62);
  const rearBumper = box(W - 0.1, 0.07, 0.06, 0, 0.4, rz - 0.01);
  const frontBumper = box(0.5, 0.06, 0.06, 0, 0.52, fz + 0.005);
  const headlamp = cyl(0.1, 0.07, 0, 0.78, fz - 0.015, 'z', 14);
  const rearPlate = box(0.4, 0.13, 0.012, 0, 0.7, rz - 0.012);
  return {
    kind: 'auto',
    parts: {
      paint: merge([tub, floor, ...sills, nose, mudguard]),
      canopy: merge([roofG, brow, rearCurtain, ...stripeY, rearPlate]),
      glass: merge([wsGlass, box(0.6, 0.14, 0.014, 0, 1.2, -1.318)]),
      trim: merge([bar, ...mirrors, meter, rearBumper, frontBumper, ...rails, ...fork, ...wp.trim, ...frame]),
      rubber: merge([...posts, ...grips, ...bench, ...driver, ...wp.rubber]),
      light: headlamp,
      tail: merge([box(0.15, 0.1, 0.05, -0.42, 0.84, rz + 0.01), box(0.15, 0.1, 0.05, 0.42, 0.84, rz + 0.01)]),
    },
    length: L, width: 1.3, wheelRadius: 0.24,
    seats: [new V3(0, 0.62, 0.22), new V3(-0.3, 0.62, -0.72), new V3(0.3, 0.62, -0.72)],
    paint: 0x161616,
  };
}

/** A thin convex dome, falling away to the back: the auto's canopy. */
function roofSurface(halfW: number, zBack: number, zFront: number) {
  const nz = 16, nx = 10;
  const pos: number[] = [];
  const idx: number[] = [];
  const yAt = (z: number) => 1.76 - 0.42 * Math.pow(Math.max(0, (-0.25 - z) / 1.05), 2) - 0.2 * Math.pow(Math.max(0, z / 0.62), 2);
  for (let i = 0; i <= nz; i++) {
    const z = zBack + ((zFront - zBack) * i) / nz;
    for (let j = 0; j <= nx; j++) {
      const x = -halfW + (2 * halfW * j) / nx;
      pos.push(x, yAt(z) - 0.14 * Math.pow(x / halfW, 2), z);
    }
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nx; j++) {
    const a = i * (nx + 1) + j, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------- bus

function bus(): VehicleModel {
  // BEST single-decker: red, cream band, window rows with pillars, a front door, a lit destination board.
  const L = 11, W = 2.5, h = L / 2;
  const wr = 0.5, ww = 0.3, wzF = h - 2.1, wzR = -h + 2.3;
  const yb = 0.42, ra = 0.62;
  const prof: [number, number][] = [[-h + 0.1, yb]];
  prof.push(...arch(wzR, wr, yb, ra), ...arch(wzF, wr, yb, ra));
  prof.push([h - 0.1, yb], [h, yb + 0.14], [h, 2.9], [h - 0.12, 3.2], [h - 0.6, 3.3], [-h + 0.5, 3.3], [-h + 0.05, 3.2], [-h, 2.9], [-h, yb + 0.14]);
  const body = sideExtrude(prof, W, 0.08);
  const fills = [wzR, wzF].map((zw) => box(W - 0.6, ra + 0.02, 2 * ra, 0, yb + ra / 2 + 0.02, zw));
  const fz = h + 0.08, rz = -h - 0.08;
  const sx0 = W / 2 + 0.012;
  const glass: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  // Windows: panes 0.95 wide with 0.16 pillars, from the rear to the front door.
  const wy0 = 1.38, wy1 = 2.55;
  const doorZ0 = h - 1.5, doorZ1 = h - 0.45;
  for (let z = -h + 0.7; z + 0.95 < h - 0.5; z += 1.11) {
    const z1 = z + 0.95;
    glass.push(pane([new V3(-sx0, wy0, z), new V3(-sx0, wy1, z), new V3(-sx0, wy1, z1), new V3(-sx0, wy0, z1)], new V3(-1, 0, 0)));
    if (z1 < doorZ0 - 0.1 || z > doorZ1 + 0.1) glass.push(pane([new V3(sx0, wy0, z), new V3(sx0, wy1, z), new V3(sx0, wy1, z1), new V3(sx0, wy0, z1)], new V3(1, 0, 0)));
  }
  // Front door opening on the left (+x): a dark recess with a glazed upper half and a step.
  dark.push(pane([new V3(sx0, 0.62, doorZ0), new V3(sx0, 2.6, doorZ0), new V3(sx0, 2.6, doorZ1), new V3(sx0, 0.62, doorZ1)], new V3(1, 0, 0)));
  glass.push(pane([new V3(sx0 + 0.012, 1.5, doorZ0 + 0.1), new V3(sx0 + 0.012, 2.5, doorZ0 + 0.1), new V3(sx0 + 0.012, 2.5, doorZ1 - 0.1), new V3(sx0 + 0.012, 1.5, doorZ1 - 0.1)], new V3(1, 0, 0)));
  // Windscreen: two panes with a centre pillar, and the destination board above.
  for (const sx of [-1, 1]) glass.push(pane([new V3(sx * 0.07, 1.5, fz + 0.012), new V3(sx * 0.07, 2.68, fz + 0.012), new V3(sx * 1.13, 2.68, fz + 0.012), new V3(sx * 1.13, 1.5, fz + 0.012)], new V3(0, 0, 1)));
  dark.push(box(1.98, 0.36, 0.02, 0, 2.95, fz + 0.01));
  const boardLit = pane([new V3(-0.9, 2.82, fz + 0.025), new V3(0.9, 2.82, fz + 0.025), new V3(0.9, 3.08, fz + 0.025), new V3(-0.9, 3.08, fz + 0.025)], new V3(0, 0, 1));
  glass.push(pane([new V3(-1.1, 1.5, rz - 0.012), new V3(1.1, 1.5, rz - 0.012), new V3(1.1, 2.6, rz - 0.012), new V3(-1.1, 2.6, rz - 0.012)], new V3(0, 0, -1)));
  // Cream band below the windows (broken at the door) and a thin one above the skirt.
  const accent: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const s = sx * (W / 2 + 0.01);
    if (sx < 0) accent.push(box(0.014, 0.24, L - 0.6, s, 1.14, 0));
    else accent.push(box(0.014, 0.24, doorZ0 + h - 0.4, s, 1.14, (doorZ0 - h + 0.3) / 2), box(0.014, 0.24, h - 0.3 - doorZ1, s, 1.14, (h - 0.3 + doorZ1) / 2));
    accent.push(box(0.014, 0.08, L - 0.5, s, 0.58, 0));
  }
  accent.push(box(0.7, 0.14, 0.02, 0, 0.62, fz + 0.012), box(0.5, 0.12, 0.012, 0, 0.78, rz - 0.01));
  // roof vents
  accent.push(box(0.9, 0.08, 0.7, 0, 3.34, 1.5), box(0.9, 0.08, 0.7, 0, 3.34, -2.5));
  const ws = [wheel(wr, ww, -(W / 2 - 0.3), wzF), wheel(wr, ww, W / 2 - 0.3, wzF), wheel(wr, ww, -(W / 2 - 0.3), wzR), wheel(wr, ww, W / 2 - 0.3, wzR)];
  const wp = wheelParts(ws);
  const lights = [-1, 1].map((sx) => cyl(0.14, 0.07, sx * 0.9, 0.86, fz - 0.005, 'z', 14));
  const tails = [-1, 1].map((sx) => box(0.2, 0.7, 0.05, sx * 1.0, 1.0, rz + 0.012));
  const bumpF = box(W + 0.04, 0.24, 0.16, 0, 0.58, fz + 0.04);
  const bumpR = box(W + 0.04, 0.24, 0.16, 0, 0.58, rz - 0.04);
  const mirrors = [-1, 1].flatMap((sx) => [box(0.1, 0.34, 0.06, sx * (W / 2 + 0.22), 2.2, fz - 0.4), box(0.22, 0.02, 0.02, sx * (W / 2 + 0.1), 2.05, fz - 0.4)]);
  return {
    kind: 'bus',
    parts: {
      paint: body,
      glass: merge([...glass, boardLit]),
      accent: merge(accent),
      trim: merge([...wp.trim, bumpF, bumpR]),
      rubber: merge([...wp.rubber, ...fills, ...dark, ...mirrors, box(2.0, 0.02, 0.4, 0, 0.45, h - 0.2)]),
      light: merge(lights),
      tail: merge(tails),
    },
    length: L, width: W, wheelRadius: wr,
    seats: [new V3(-0.8, 1.0, h - 1.2), new V3(0.6, 1.0, 0), new V3(-0.6, 1.0, -2)],
    paint: 0xb3121c,
  };
}

// ---------------------------------------------------------------------------- scooter

function scooter(): VehicleModel {
  // Activa-style: leg shield with headlamp, flat floorboard, a curved rear cowl, long seat, fenders.
  const cowl = new THREE.CapsuleGeometry(0.19, 0.5, 6, 12);
  cowl.rotateX(Math.PI / 2);
  cowl.scale(0.95, 1.15, 1);
  cowl.translate(0, 0.52, -0.38);
  const apron = sideExtrude([[0.22, 0.28], [0.42, 0.28], [0.6, 0.92], [0.52, 1.0], [0.4, 0.98], [0.3, 0.48]], 0.42, 0.07);
  const floor = sideExtrude([[-0.15, 0.26], [0.3, 0.26], [0.3, 0.34], [-0.15, 0.34]], 0.34, 0.04);
  // Fenders: thin arcs over the top of each wheel (angle measured from straight up, towards the front)
  const arcBand = (zc: number, t0: number, t1: number, w: number) => {
    const ro = 0.3, ri = 0.27, n = 8;
    const prof: [number, number][] = [];
    for (let k = 0; k <= n; k++) { const t = t0 + ((t1 - t0) * k) / n; prof.push([zc + ro * Math.sin(t), 0.25 + ro * Math.cos(t)]); }
    for (let k = n; k >= 0; k--) { const t = t0 + ((t1 - t0) * k) / n; prof.push([zc + ri * Math.sin(t), 0.25 + ri * Math.cos(t)]); }
    return sideExtrude(prof, w, 0.01);
  };
  const fender = arcBand(0.62, -0.9, 1.1, 0.13);
  const rearFender = arcBand(-0.6, -1.5, 0.9, 0.15);
  const seat = new THREE.CapsuleGeometry(0.11, 0.5, 4, 10);
  seat.rotateX(Math.PI / 2);
  seat.scale(1.25, 0.7, 1);
  seat.translate(0, 0.76, -0.33);
  const ws = [wheel(0.25, 0.1, 0, 0.62), wheel(0.25, 0.12, 0, -0.6)];
  const wp = wheelParts(ws);
  const bar = cyl(0.022, 0.66, 0, 1.02, 0.55, 'x', 8);
  const grips = [-0.3, 0.3].map((x) => cyl(0.03, 0.12, x, 1.02, 0.55, 'x', 8));
  const mirror = [-1, 1].flatMap((sx) => [cyl(0.01, 0.14, sx * 0.24, 1.1, 0.5, 'y', 5), box(0.09, 0.06, 0.015, sx * 0.25, 1.2, 0.5)]);
  // Headlamp housing on top of the shield
  const lampHousing = new THREE.CapsuleGeometry(0.1, 0.22, 4, 10);
  lampHousing.rotateZ(Math.PI / 2);
  lampHousing.scale(1, 1, 0.9);
  lampHousing.translate(0, 1.0, 0.56);
  const fork = [-1, 1].map((sx) => cyl(0.014, 0.62, sx * 0.07, 0.62, 0.6, 'y', 6));
  return {
    kind: 'scooter',
    parts: {
      paint: merge([cowl, apron, fender, rearFender, lampHousing]),
      trim: merge([floor, bar, ...mirror, ...fork, ...wp.trim, box(0.18, 0.06, 0.04, 0, 0.5, -0.84)]),
      rubber: merge([seat, ...grips, ...wp.rubber]),
      light: new THREE.SphereGeometry(0.075, 10, 8).scale(1.2, 0.9, 0.5).translate(0, 1.0, 0.65),
      tail: box(0.14, 0.06, 0.04, 0, 0.6, -0.86),
    },
    length: 1.8, width: 0.7, wheelRadius: 0.27,
    // Measured in game: at y 0.62 the pelvis sat 0.29 m inside the seat and the toes 0.29 m under the floorboard.
    seats: [new V3(0, 0.91, -0.25), new V3(0, 0.95, -0.6)],
    paint: null,
  };
}

// ---------------------------------------------------------------------------- bicycle

/** A tube from a to b (for frames and rods). */
function tube(a: V3, b: V3, r: number, seg = 6) {
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), seg);
  g.rotateX(Math.PI / 2);
  g.lookAt(b.clone().sub(a));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

const BIKE_R = 0.34;
/** Axles and bottom bracket of the bicycle (the spinning parts turn about these). */
export const BIKE_FRONT = new V3(0, BIKE_R, 0.56), BIKE_REAR = new V3(0, BIKE_R, -0.58), BIKE_CRANK = new V3(0, 0.3, -0.02);

/** One wheel (tyre, rim, spokes, hub) centred on its axle, turning about x. */
export function bicycleWheelParts() {
  const tire = new THREE.TorusGeometry(BIKE_R - 0.02, 0.022, 6, 28).rotateY(Math.PI / 2);
  const rim = [new THREE.TorusGeometry(BIKE_R - 0.05, 0.01, 4, 28).rotateY(Math.PI / 2), cyl(0.03, 0.1, 0, 0, 0, 'x', 8)];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    rim.push(tube(new V3((k % 2 ? 0.03 : -0.03), 0, 0), new V3(0, Math.sin(a) * (BIKE_R - 0.05), Math.cos(a) * (BIKE_R - 0.05)), 0.003, 3));
  }
  return { rubber: merge([tire]), trim: merge(rim) };
}

/** Chainring and the two cranks with pedals, centred on the bottom bracket, turning about x. */
export function bicycleCrankParts() {
  const ring = new THREE.TorusGeometry(0.09, 0.012, 4, 20).rotateY(Math.PI / 2).translate(0.06, 0, 0);
  const arms = [tube(new V3(0.07, 0, 0), new V3(0.08, 0.17, 0), 0.012), tube(new V3(-0.07, 0, 0), new V3(-0.08, -0.17, 0), 0.012)];
  const pedals = [box(0.1, 0.025, 0.08, 0.13, 0.17, 0), box(0.1, 0.025, 0.08, -0.13, -0.17, 0)];
  return { trim: merge([ring, ...arms]), rubber: merge(pedals) };
}

/**
 * A black Indian roadster (the Atlas / Hero kind): diamond frame, rod brakes, a rear carrier, a bell
 * and a front basket. The wheels and the crank are separate spinning meshes (see buildVehicle).
 */
function bicycle(): VehicleModel {
  const head = new V3(0, 0.98, 0.4), headLow = new V3(0, 0.82, 0.43), seat = new V3(0, 0.9, -0.2), bb = BIKE_CRANK;
  const frame = [
    tube(head, seat, 0.017), tube(headLow, bb, 0.02), tube(bb, seat, 0.018), tube(head, headLow, 0.022),
    tube(bb, BIKE_REAR, 0.011), tube(seat, BIKE_REAR, 0.011),
  ];
  for (const sx of [-0.05, 0.05]) frame.push(tube(new V3(0, 0.83, 0.43), new V3(sx, BIKE_R, 0.56), 0.011));
  // Mudguards (arcs over each wheel) and the chain guard
  const guard = (c: V3, a0: number, a1: number) => new THREE.TorusGeometry(BIKE_R + 0.04, 0.03, 3, 14, a1 - a0).scale(1, 1, 1).rotateZ(a0).rotateY(Math.PI / 2).translate(c.x, c.y, c.z);
  const paint = merge([...frame, guard(BIKE_FRONT, 0.2, 2.1), guard(BIKE_REAR, 0.5, 2.6), box(0.02, 0.1, 0.55, 0.09, 0.32, -0.3)]);
  // Handlebar: stem, swept-back bar, grips, bell; saddle on its post; carrier rack; basket
  const bar = [tube(head, new V3(0, 1.1, 0.36), 0.014), tube(new V3(-0.3, 1.1, 0.28), new V3(0.3, 1.1, 0.28), 0.012), tube(new V3(-0.3, 1.1, 0.28), new V3(-0.31, 1.1, 0.2), 0.012), tube(new V3(0.3, 1.1, 0.28), new V3(0.31, 1.1, 0.2), 0.012)];
  const rack = [tube(new V3(-0.07, 0.78, -0.25), new V3(-0.07, 0.78, -0.78), 0.008), tube(new V3(0.07, 0.78, -0.25), new V3(0.07, 0.78, -0.78), 0.008)];
  for (const z of [-0.35, -0.55, -0.75]) rack.push(tube(new V3(-0.07, 0.78, z), new V3(0.07, 0.78, z), 0.006));
  for (const sx of [-0.07, 0.07]) rack.push(tube(new V3(sx, 0.78, -0.72), new V3(sx * 0.6, BIKE_R, -0.58), 0.007));
  const post = tube(seat, new V3(0, 0.96, -0.22), 0.013);
  const bell = cyl(0.028, 0.025, 0.2, 1.12, 0.3, 'y', 10);
  const basket: THREE.BufferGeometry[] = [];
  for (const [w, h, d, x, y, z] of [[0.34, 0.2, 0.01, 0, 0.98, 0.64], [0.34, 0.2, 0.01, 0, 0.98, 0.42], [0.01, 0.2, 0.22, 0.17, 0.98, 0.53], [0.01, 0.2, 0.22, -0.17, 0.98, 0.53], [0.34, 0.01, 0.22, 0, 0.88, 0.53]] as const) basket.push(box(w, h, d, x, y, z));
  const saddle = new THREE.CapsuleGeometry(0.07, 0.16, 4, 10);
  saddle.rotateX(Math.PI / 2);
  saddle.scale(1.2, 0.5, 1);
  saddle.translate(0, 0.99, -0.21);
  return {
    kind: 'bicycle',
    parts: {
      paint,
      trim: merge([...bar, ...rack, post, bell, ...basket]),
      rubber: merge([saddle, ...[-0.3, 0.3].map((x) => cyl(0.02, 0.1, x, 1.1, 0.24, 'z', 8))]),
      tail: box(0.06, 0.04, 0.02, 0, 0.74, -0.8),
    },
    length: 1.8, width: 0.62, wheelRadius: BIKE_R,
    seats: [new V3(0, 1.0, -0.22), new V3(0, 0.82, -0.52)],
    paint: 0x16181a,
  };
}

let cache: Record<VehicleKind, VehicleModel> | null = null;
export function vehicleModels() {
  cache ??= { hatch: car('hatch'), sedan: car('sedan'), suv: car('suv'), taxi: car('taxi'), auto: auto(), bus: bus(), scooter: scooter(), police: car('police'), bicycle: bicycle() };
  return cache;
}

/** Slot geometry per LOD (near to far) for kinds with a Blender model; traffic picks one by distance. */
export const vehicleLods: Partial<Record<VehicleKind, VehicleModel['parts'][]>> = {};

const SLOTS = new Set<string>(['paint', 'glass', 'trim', 'rubber', 'light', 'tail', 'canopy', 'accent', 'stripe']);

/**
 * Swaps in the Blender-made models (docs/design/ART-PIPELINE.md): `<kind>.glb` with nodes `<kind>_LOD0..2`,
 * each holding meshes whose materials are named by slot. Same conventions as the procedural model (faces +z,
 * +x left, origin at ground centre), so seats, size and colliders stay. LOD0 becomes the model's `parts`.
 * Call before Traffic is built; if the file fails to load, the procedural model stays.
 */
export async function loadVehicleModels() {
  for (const kind of ['auto', 'taxi', 'bus', 'scooter'] as const) {
    try {
      const gltf = await gltfLoader.loadAsync(`/models/vehicles/${kind}/${kind}.glb`);
      gltf.scene.updateMatrixWorld(true);
      const lods: VehicleModel['parts'][] = [];
      for (let i = 0; ; i++) {
        const node = gltf.scene.getObjectByName(`${kind}_LOD${i}`);
        if (!node) break;
        const bySlot: Partial<Record<Slot, THREE.BufferGeometry[]>> = {};
        node.traverse((o) => {
          const m = o as THREE.Mesh;
          const slot = (m.material as THREE.Material | undefined)?.name;
          if (m.isMesh && slot && SLOTS.has(slot)) (bySlot[slot as Slot] ??= []).push(m.geometry.clone().applyMatrix4(m.matrixWorld));
        });
        lods.push(Object.fromEntries(Object.entries(bySlot).map(([s, gs]) => [s, merge(gs!)])));
      }
      if (!lods.length) throw new Error(`no ${kind}_LOD0 node`);
      const model = vehicleModels()[kind];
      model.parts = lods[0];
      vehicleLods[kind] = lods;
      // The Blender taxi is right-hand drive (steering wheel at x -0.36, +x is left): the driver (seats[0]) sits there.
      if (kind === 'taxi') for (const seat of model.seats.slice(0, 2)) seat.x = -seat.x;
    } catch (e) {
      console.warn(`Vehicle model ${kind}.glb not loaded, keeping the procedural one`, e);
    }
  }
}

let mats: Record<Slot, THREE.MeshStandardMaterial> | null = null;
export function vehicleMaterials() {
  mats ??= {
    paint: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.45, roughness: 0.38 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x3b5266, metalness: 0.3, roughness: 0.1, envMapIntensity: 1.4, emissive: 0x0e1a24, emissiveIntensity: 0.5 }),
    trim: new THREE.MeshStandardMaterial({ color: 0xb0b6bc, metalness: 0.8, roughness: 0.35 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
    light: new THREE.MeshStandardMaterial({ color: 0xfff6dd, emissive: 0xfff2c8, emissiveIntensity: 0.3 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x8a0d0d, emissive: 0xff2020, emissiveIntensity: 0.3 }),
    canopy: new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.6, side: THREE.DoubleSide }),
    accent: new THREE.MeshStandardMaterial({ color: 0xf1e6c8, roughness: 0.6 }),
    stripe: new THREE.MeshStandardMaterial({ color: 0x1d4fa3, roughness: 0.5 }),
  };
  return mats;
}

/** Brightens headlights and tail lights at night. */
export function setVehicleNight(n: number) {
  const m = vehicleMaterials();
  m.light.emissiveIntensity = 0.3 + n * 3;
  m.tail.emissiveIntensity = 0.3 + n * 1.5;
}

export const CAR_COLORS = [0xf2f2f2, 0xd8d8d8, 0x9aa3ab, 0x2b2f33, 0x8b1e1e, 0x1f4e8c, 0x7a6a4f, 0xc9c1b0, 0x3c5c3a, 0xe0d6c2];

let bikeSpinners: { wheel: ReturnType<typeof bicycleWheelParts>; crank: ReturnType<typeof bicycleCrankParts> } | null = null;

/** A single standalone vehicle mesh group (for the player's own vehicle and ride-hail cars). */
export function buildVehicle(kind: VehicleKind, color?: number) {
  const model = vehicleModels()[kind];
  const m = vehicleMaterials();
  const g = new THREE.Group();
  for (const [slot, geo] of Object.entries(model.parts) as [Slot, THREE.BufferGeometry][]) {
    let mat: THREE.Material = m[slot];
    if (slot === 'paint') {
      const p = m.paint.clone();
      p.color.setHex(color ?? model.paint ?? 0xdddddd);
      mat = p;
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  if (kind === 'bicycle') {
    // Wheels and crank as their own meshes, so a ridden bicycle can spin them (named for the rider's code).
    const spin = (name: string, at: THREE.Vector3, parts: Partial<Record<Slot, THREE.BufferGeometry>>) => {
      const sg = new THREE.Group();
      sg.name = name;
      sg.position.copy(at);
      for (const [slot, geo] of Object.entries(parts) as [Slot, THREE.BufferGeometry][]) {
        const mesh = new THREE.Mesh(geo, m[slot]);
        mesh.castShadow = true;
        sg.add(mesh);
      }
      g.add(sg);
    };
    bikeSpinners ??= { wheel: bicycleWheelParts(), crank: bicycleCrankParts() };
    spin('wheelF', BIKE_FRONT, bikeSpinners.wheel);
    spin('wheelR', BIKE_REAR, bikeSpinners.wheel);
    spin('crank', BIKE_CRANK, bikeSpinners.crank);
  }
  return { group: g, model };
}
