import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RAIL } from '@ml/shared';

/**
 * The running gear and fittings of a Mumbai EMU car, in car-local metres (x across, y up from the rail
 * top, z along, + = forward), vertex-coloured so each part is one instanced draw for every car:
 *  - kit: two bogies (side frames, springs, four wheels each), underframe boxes, couplers, roof vents;
 *  - pantograph: the diamond on the roof of the motor coaches;
 *  - cab: the driving end's nose, pilot, coupler, wipers, horn, number box (on the car's +z end);
 *  - cab lamps: headlights and marker lights (emissive, brighter at night).
 */
const HALF = RAIL.carLength / 2;
const DARK = 0x2a2c2f, STEEL = 0x55595e, WHEEL = 0x3d3a37, RIM = 0x8d8a85, SPRING = 0x6f4b2a, ROOF = 0x7d8085;

function colored(g: THREE.BufferGeometry, color: number) {
  const n = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const col = new Float32Array(n.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
  n.setAttribute('color', new THREE.BufferAttribute(col, 3));
  n.deleteAttribute('uv');
  return n;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number) => colored(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const cyl = (r: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', color: number, seg = 12) => {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return colored(g.translate(x, y, z), color);
};
const done = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  return g;
};

/** Gauge 1.676 m: wheel centres 0.84 m either side. */
const WX = 0.84, WR = 0.46;

export function kitGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  for (const bz of [-HALF + 2.6, HALF - 2.6]) {
    // Side frames outside the wheels, a bolster across, springs on top
    for (const sx of [-1, 1]) {
      parts.push(box(0.16, 0.34, 2.9, sx * 1.06, 0.55, bz, DARK));
      parts.push(box(0.1, 0.1, 3.2, sx * 1.06, 0.76, bz, STEEL));
      for (const dz of [-0.55, 0.55]) parts.push(cyl(0.12, 0.3, sx * 1.06, 0.88, bz + dz, 'y', SPRING, 8));
    }
    parts.push(box(2.0, 0.22, 0.5, 0, 0.7, bz, DARK));
    for (const az of [-1.1, 1.1]) {
      parts.push(cyl(0.07, 1.9, 0, WR, bz + az, 'x', STEEL, 8));
      for (const sx of [-1, 1]) {
        parts.push(cyl(WR, 0.12, sx * WX, WR, bz + az, 'x', WHEEL, 16));
        parts.push(cyl(WR * 0.62, 0.13, sx * WX, WR, bz + az, 'x', RIM, 12));
        parts.push(box(0.2, 0.2, 0.26, sx * 1.06, WR, bz + az, STEEL));
      }
    }
  }
  // Underframe: traction gear, tanks and battery boxes between the bogies, a sole bar along each side
  for (const sx of [-1, 1]) parts.push(box(0.12, 0.22, RAIL.carLength - 0.6, sx * 1.62, 0.78, 0, DARK));
  for (const [z, w, l, h] of [[-3.2, 2.2, 2.6, 0.55], [0.4, 2.4, 3.2, 0.6], [3.6, 1.8, 1.8, 0.45], [-0.9, 0.9, 1.2, 0.5]] as const) {
    parts.push(box(w, h, l, 0, 0.95 - h / 2, z, 0x34373b));
  }
  parts.push(cyl(0.28, 1.4, 0.6, 0.6, 2.2, 'z', 0x4a4d52, 10));
  // Couplers and buffer beams at both ends
  for (const s of [-1, 1]) {
    parts.push(box(2.6, 0.3, 0.12, 0, 0.8, s * (HALF - 0.05), DARK));
    parts.push(box(0.26, 0.26, 0.5, 0, 0.82, s * (HALF + 0.12), STEEL));
  }
  // Roof: a run of round ventilators and a conduit along the top
  for (let k = 0; k < 8; k++) {
    const z = -HALF + 1.6 + k * ((RAIL.carLength - 3.2) / 7);
    const v = new THREE.SphereGeometry(0.28, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 4.13, z);
    parts.push(colored(v, ROOF));
  }
  parts.push(cyl(0.05, RAIL.carLength - 2, 0.55, 4.18, 0, 'z', 0x5a5e63, 6));
  return done(parts);
}

/** Folded-down diamond pantograph with its insulators (on the roof of a motor coach, near its front). */
export function pantographGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const z = HALF - 4;
  parts.push(box(1.6, 0.12, 1.6, 0, 4.2, z, 0x3b3e42));
  for (const sx of [-0.6, 0.6]) for (const sz of [-0.6, 0.6]) parts.push(cyl(0.07, 0.3, sx, 4.38, z + sz, 'y', 0x9b6a3c, 8));
  // Two arms up to the head at 5.55 m (the contact wire is at 5.6)
  const arm = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(0.03, 0.03, len, 6);
    g.rotateX(Math.PI / 2);
    g.lookAt(b.clone().sub(a));
    return colored(g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), 0x8e9297);
  };
  for (const sx of [-0.45, 0.45]) {
    parts.push(arm(sx, 4.5, z - 0.5, sx * 0.3, 5.05, z + 0.5));
    parts.push(arm(sx * 0.3, 5.05, z + 0.5, sx * 0.6, 5.5, z - 0.05));
  }
  parts.push(box(1.9, 0.05, 0.25, 0, 5.55, z - 0.05, 0x2f3236));
  return done(parts);
}

/** The cab end's furniture, on the +z face of the car (rotated 180° for the rear cab). */
export function cabGeometry(band: number) {
  const parts: THREE.BufferGeometry[] = [];
  const f = HALF;
  // Nose: a shallow box below the windscreen, in the line's colour, and a pilot (cowcatcher) under it
  parts.push(box(3.3, 0.9, 0.22, 0, 1.4, f + 0.1, band));
  parts.push(box(3.2, 0.12, 0.3, 0, 1.92, f + 0.12, 0xe9e4d8));
  parts.push(box(2.9, 0.45, 0.35, 0, 0.45, f + 0.2, 0x2a2c2f));
  parts.push(box(0.3, 0.3, 0.5, 0, 0.8, f + 0.35, 0x55595e));
  // Windscreen visor and pillars
  parts.push(box(3.3, 0.1, 0.25, 0, 3.05, f + 0.1, 0x2a2c2f));
  for (const sx of [-1.62, 0, 1.62]) parts.push(box(0.08, 1.05, 0.1, sx, 2.5, f + 0.04, 0x2a2c2f));
  // Wipers, horn, number box over the windscreen
  for (const sx of [-0.8, 0.8]) parts.push(box(0.04, 0.7, 0.03, sx, 2.3, f + 0.1, 0x111111));
  parts.push(cyl(0.07, 0.35, -1.1, 3.3, f + 0.05, 'z', 0x777b80, 8));
  parts.push(box(1.1, 0.28, 0.1, 0, 3.35, f + 0.06, 0x101418));
  // Hand rails either side of the cab door
  for (const sx of [-1.75, 1.75]) parts.push(cyl(0.025, 1.4, sx, 1.9, f - 1.2, 'y', 0xc8ccd0, 6));
  return done(parts);
}

/** Headlights (two low, one high) and red marker lamps: emissive, so they glow under bloom at night. */
export function cabLampGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const f = HALF + 0.22;
  for (const sx of [-1.25, 1.25]) parts.push(colored(new THREE.CircleGeometry(0.13, 14).translate(sx, 1.55, f), 0xfff4d6));
  parts.push(colored(new THREE.CircleGeometry(0.16, 14).translate(0, 3.6, f - 0.1), 0xfff4d6));
  for (const sx of [-1.25, 1.25]) parts.push(colored(new THREE.CircleGeometry(0.07, 10).translate(sx * 0.82, 1.55, f), 0xff3020));
  return done(parts);
}
