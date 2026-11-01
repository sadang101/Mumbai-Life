import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Procedural vehicle models. Each model is a few merged parts, one per material slot, so traffic can
 * draw every car of a model with a handful of instanced draw calls. All face +z, origin at ground centre.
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

export type VehicleKind = 'hatch' | 'sedan' | 'suv' | 'taxi' | 'auto' | 'bus' | 'scooter' | 'police';

/** Extrude a side profile (z = along the car, y = up) across the given width, with rounded edges. */
function sideExtrude(profile: [number, number][], width: number, bevel = 0.06) {
  const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, width - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  });
  // Shape x -> vehicle z, shape y -> y, extrusion (z) -> vehicle x
  g.rotateY(-Math.PI / 2);
  g.translate(width / 2 - bevel, 0, 0);
  g.computeVertexNormals();
  return g;
}

function wheel(r: number, w: number, x: number, z: number) {
  const tire = new THREE.CylinderGeometry(r, r, w, 18);
  tire.rotateZ(Math.PI / 2);
  tire.translate(x, r, z);
  const rim = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 12);
  rim.rotateZ(Math.PI / 2);
  rim.translate(x, r, z);
  return { tire, rim };
}

function box(w: number, h: number, d: number, x: number, y: number, z: number) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

const merge = (gs: THREE.BufferGeometry[]) => {
  const clean = gs.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
    return n;
  });
  return mergeGeometries(clean)!;
};

function car(kind: 'hatch' | 'sedan' | 'suv' | 'taxi'): VehicleModel {
  const L = kind === 'hatch' ? 3.7 : kind === 'suv' ? 4.5 : kind === 'taxi' ? 4.1 : 4.4;
  const W = kind === 'hatch' ? 1.64 : kind === 'suv' ? 1.85 : 1.72;
  const h = L / 2;
  const sill = kind === 'suv' ? 0.42 : 0.3;
  const belt = kind === 'suv' ? 1.15 : 0.92;
  const roof = kind === 'suv' ? 1.82 : kind === 'taxi' ? 1.5 : 1.45;
  const lower: [number, number][] = kind === 'hatch'
    ? [[-h, sill], [-h, belt - 0.05], [-h + 0.12, belt], [h - 0.75, belt], [h - 0.05, belt - 0.2], [h, sill + 0.1], [h - 0.1, sill]]
    : [[-h, sill], [-h + 0.02, belt - 0.12], [-h + 0.25, belt], [h - 0.85, belt], [h - 0.05, belt - 0.18], [h, sill + 0.1], [h - 0.1, sill]];
  const cabinBack = kind === 'hatch' ? -h + 0.1 : kind === 'suv' ? -h + 0.15 : -h + 0.75;
  const cabinFront = kind === 'hatch' ? h - 0.95 : h - 1.15;
  const cabin: [number, number][] = [
    [cabinBack, belt - 0.02], [cabinBack + (kind === 'hatch' || kind === 'suv' ? 0.12 : 0.4), roof - 0.04], [cabinBack + (kind === 'hatch' || kind === 'suv' ? 0.2 : 0.55), roof],
    [cabinFront - 0.55, roof], [cabinFront, belt - 0.02],
  ];
  const body = sideExtrude(lower, W, 0.08);
  const glass = sideExtrude(cabin, W - 0.12, 0.06);
  // Roof panel in body colour over the glasshouse
  const roofPanel = box(W - 0.2, 0.06, cabinFront - 0.6 - cabinBack - 0.15, 0, roof + 0.01, (cabinFront - 0.6 + cabinBack + 0.25) / 2);
  const r = kind === 'suv' ? 0.36 : 0.3;
  const wx = W / 2 - 0.1, wz = h - 0.7;
  const wheels = [wheel(r, 0.2, -wx, wz), wheel(r, 0.2, wx, wz), wheel(r, 0.2, -wx, -wz), wheel(r, 0.2, wx, -wz)];
  const lights = [box(0.32, 0.12, 0.05, -W / 2 + 0.28, belt - 0.22, h - 0.02), box(0.32, 0.12, 0.05, W / 2 - 0.28, belt - 0.22, h - 0.02)];
  const tails = [box(0.3, 0.14, 0.05, -W / 2 + 0.25, belt - 0.12, -h + 0.01), box(0.3, 0.14, 0.05, W / 2 - 0.25, belt - 0.12, -h + 0.01)];
  const trim = [box(W - 0.3, 0.12, 0.08, 0, sill + 0.12, h - 0.02), box(W - 0.3, 0.14, 0.08, 0, sill + 0.1, -h + 0.02), ...wheels.map((w) => w.rim)];
  const parts: VehicleModel['parts'] = {
    paint: merge(kind === 'taxi' ? [body] : [body, roofPanel]),
    glass,
    trim: merge(trim),
    rubber: merge(wheels.map((w) => w.tire)),
    light: merge(lights),
    tail: merge(tails),
  };
  if (kind === 'taxi') {
    // Kaali-peeli: black body, yellow roof, roof sign
    parts.canopy = merge([roofPanel, box(0.6, 0.18, 0.28, 0, roof + 0.13, -0.1)]);
  }
  return {
    kind, parts, length: L, width: W, wheelRadius: r,
    seats: [new THREE.Vector3(0.36, 0.45, 0.1), new THREE.Vector3(-0.36, 0.45, 0.1), new THREE.Vector3(0.36, 0.45, -0.8)],
    paint: kind === 'taxi' ? 0x151515 : null,
  };
}

function auto(): VehicleModel {
  const L = 2.65, W = 1.32, h = L / 2;
  const tub: [number, number][] = [[-h, 0.28], [-h, 0.95], [-h + 0.15, 1.0], [0.55, 1.0], [h - 0.15, 0.82], [h, 0.55], [h - 0.05, 0.28]];
  const body = sideExtrude(tub, W, 0.07);
  // Yellow canopy: half shell over the cabin
  const canopy = new THREE.CylinderGeometry(W / 2 + 0.02, W / 2 + 0.02, 1.95, 16, 1, true, -Math.PI / 2, Math.PI);
  canopy.rotateX(Math.PI / 2);
  canopy.rotateZ(Math.PI / 2);
  canopy.scale(1, 0.75, 1);
  canopy.translate(0, 1.42, -h + 1.05);
  const back = box(W, 0.55, 0.05, 0, 1.25, -h + 0.06);
  const glass = box(W - 0.15, 0.5, 0.04, 0, 1.36, 0.75);
  glass.rotateX(-0.15);
  const wheels = [wheel(0.23, 0.14, 0, h - 0.3), wheel(0.23, 0.16, -W / 2 + 0.12, -h + 0.45), wheel(0.23, 0.16, W / 2 - 0.12, -h + 0.45)];
  const handle = box(0.8, 0.04, 0.04, 0, 1.05, 0.6);
  const meter = box(0.18, 0.14, 0.1, 0.38, 1.12, 0.4);
  return {
    kind: 'auto',
    parts: {
      paint: body,
      canopy: merge([canopy, back]),
      glass,
      trim: merge([handle, meter, ...wheels.map((w) => w.rim)]),
      rubber: merge(wheels.map((w) => w.tire)),
      light: box(0.18, 0.18, 0.06, 0, 0.75, h + 0.01),
      tail: merge([box(0.15, 0.1, 0.04, -0.45, 0.6, -h - 0.01), box(0.15, 0.1, 0.04, 0.45, 0.6, -h - 0.01)]),
    },
    length: L, width: W, wheelRadius: 0.23,
    seats: [new THREE.Vector3(0, 0.55, 0.35), new THREE.Vector3(-0.3, 0.55, -0.55), new THREE.Vector3(0.3, 0.55, -0.55)],
    paint: 0x1e4d2b,
  };
}

function bus(): VehicleModel {
  const L = 11, W = 2.5, h = L / 2;
  const sideProf: [number, number][] = [[-h, 0.45], [-h, 3.0], [-h + 0.25, 3.15], [h - 0.3, 3.15], [h, 2.9], [h, 0.45]];
  const body = sideExtrude(sideProf, W, 0.1);
  const windows = merge([box(W + 0.02, 0.9, L - 2.2, 0, 2.15, -0.4), box(W - 0.3, 1.2, 0.05, 0, 2.05, h + 0.02)]);
  const wheels = [wheel(0.5, 0.3, -W / 2 + 0.2, h - 2), wheel(0.5, 0.3, W / 2 - 0.2, h - 2), wheel(0.5, 0.3, -W / 2 + 0.2, -h + 2.4), wheel(0.5, 0.3, W / 2 - 0.2, -h + 2.4)];
  return {
    kind: 'bus',
    parts: {
      paint: body,
      glass: windows,
      accent: merge([box(W + 0.03, 0.12, L - 0.4, 0, 1.45, 0), box(W - 0.6, 0.3, 0.06, 0, 2.9, h + 0.02)]),
      trim: merge(wheels.map((w) => w.rim)),
      rubber: merge(wheels.map((w) => w.tire)),
      light: merge([box(0.3, 0.2, 0.05, -0.9, 0.9, h + 0.03), box(0.3, 0.2, 0.05, 0.9, 0.9, h + 0.03)]),
      tail: merge([box(0.3, 0.2, 0.05, -0.9, 0.9, -h - 0.03), box(0.3, 0.2, 0.05, 0.9, 0.9, -h - 0.03)]),
    },
    length: L, width: W, wheelRadius: 0.5,
    seats: [new THREE.Vector3(-0.8, 1.0, h - 1.2), new THREE.Vector3(0.6, 1.0, 0), new THREE.Vector3(-0.6, 1.0, -2)],
    paint: 0xb3121c,
  };
}

function scooter(): VehicleModel {
  // Rear body: a smooth capsule cowl over the engine
  const cowl = new THREE.CapsuleGeometry(0.19, 0.5, 6, 12);
  cowl.rotateX(Math.PI / 2);
  cowl.scale(0.95, 1.15, 1);
  cowl.translate(0, 0.52, -0.38);
  // Front apron: a curved column from the floorboard up to the handlebars
  const apron = sideExtrude([[0.22, 0.28], [0.42, 0.28], [0.6, 0.92], [0.52, 1.0], [0.4, 0.98], [0.3, 0.48]], 0.42, 0.07);
  const floor = sideExtrude([[-0.15, 0.26], [0.3, 0.26], [0.3, 0.34], [-0.15, 0.34]], 0.34, 0.04);
  const fender = new THREE.TorusGeometry(0.29, 0.045, 6, 14, Math.PI * 0.9);
  fender.rotateY(Math.PI / 2);
  fender.rotateX(Math.PI * 0.05);
  fender.translate(0, 0.27, 0.62);
  const seat = new THREE.CapsuleGeometry(0.11, 0.5, 4, 10);
  seat.rotateX(Math.PI / 2);
  seat.scale(1.25, 0.7, 1);
  seat.translate(0, 0.76, -0.33);
  const wheels = [wheel(0.25, 0.1, 0, 0.62), wheel(0.25, 0.12, 0, -0.6)];
  const bar = new THREE.CylinderGeometry(0.022, 0.022, 0.66, 8).rotateZ(Math.PI / 2).translate(0, 1.02, 0.55);
  const grips = merge([new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8).rotateZ(Math.PI / 2).translate(-0.3, 1.02, 0.55), new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8).rotateZ(Math.PI / 2).translate(0.3, 1.02, 0.55)]);
  const mirror = merge([new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5).translate(-0.25, 1.12, 0.55), new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5).translate(0.25, 1.12, 0.55), new THREE.SphereGeometry(0.05, 8, 6).scale(1, 0.7, 0.3).translate(-0.25, 1.23, 0.55), new THREE.SphereGeometry(0.05, 8, 6).scale(1, 0.7, 0.3).translate(0.25, 1.23, 0.55)]);
  return {
    kind: 'scooter',
    parts: {
      paint: merge([cowl, apron, fender]),
      trim: merge([floor, bar, mirror, ...wheels.map((w) => w.rim)]),
      rubber: merge([seat, grips, ...wheels.map((w) => w.tire)]),
      light: new THREE.SphereGeometry(0.07, 10, 8).scale(1, 0.8, 0.5).translate(0, 0.95, 0.62),
      tail: box(0.14, 0.06, 0.04, 0, 0.6, -0.86),
    },
    length: 1.8, width: 0.7, wheelRadius: 0.27,
    seats: [new THREE.Vector3(0, 0.62, -0.25), new THREE.Vector3(0, 0.66, -0.6)],
    paint: null,
  };
}

/** Mumbai Police jeep: white SUV with a blue stripe and a red/blue light bar. */
function police(): VehicleModel {
  const m = car('suv');
  const W = m.width, h = m.length / 2;
  m.parts.stripe = merge([box(W + 0.02, 0.16, m.length - 0.6, 0, 0.82, 0)]);
  m.parts.tail = merge([m.parts.tail!, box(0.5, 0.12, 0.25, -0.28, 1.92, 0.1)]);
  m.parts.light = merge([m.parts.light!, box(0.5, 0.12, 0.25, 0.28, 1.92, 0.1)]);
  m.kind = 'police';
  m.paint = 0xf4f4f4;
  void h;
  return m;
}

let cache: Record<VehicleKind, VehicleModel> | null = null;
export function vehicleModels() {
  cache ??= { hatch: car('hatch'), sedan: car('sedan'), suv: car('suv'), taxi: car('taxi'), auto: auto(), bus: bus(), scooter: scooter(), police: police() };
  return cache;
}

let mats: Record<Slot, THREE.MeshStandardMaterial> | null = null;
export function vehicleMaterials() {
  mats ??= {
    paint: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.32 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1b2630, metalness: 0.4, roughness: 0.08, envMapIntensity: 1.4 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.35 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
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
  return { group: g, model };
}
