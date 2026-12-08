import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { JAIL_ORIGIN, JAIL_SPOTS } from '@ml/shared';
import type { Physics } from '../engine/Physics.ts';

/**
 * Arthur Road Jail, built off the map at JAIL_ORIGIN like the chawl interior (CRIME_JAIL.md): a walled
 * compound with the barrack, mess, workshop, yard, visiting room (glass between the two sides),
 * lock-up and phone booth. Geometry is merged per material so the whole jail is a handful of draws.
 */
export class JailInterior {
  readonly group = new THREE.Group();
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private mats = {
    floor: new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.95 }),
    yard: new THREE.MeshStandardMaterial({ color: 0xb59a74, roughness: 1 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xd8cfbd, roughness: 0.9 }),
    outer: new THREE.MeshStandardMaterial({ color: 0x8c7f6c, roughness: 0.95 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x4b5258, roughness: 0.5, metalness: 0.7 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x7a5434, roughness: 0.8 }),
    blanket: new THREE.MeshStandardMaterial({ color: 0x5b6b4a, roughness: 1 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xcfe3ea, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.9 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb4bbc0, roughness: 0.35, metalness: 0.85 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x3d5a6e, roughness: 0.55, metalness: 0.6 }),
    conc: new THREE.MeshStandardMaterial({ color: 0x8f8b84, roughness: 1 }),
    dado: new THREE.MeshStandardMaterial({ color: 0x5d7f86, roughness: 0.9 }),
    tile: new THREE.MeshStandardMaterial({ color: 0x8fb3ad, roughness: 0.4 }),
    clay: new THREE.MeshStandardMaterial({ color: 0xb5553a, roughness: 0.9 }),
    tube: new THREE.MeshBasicMaterial({ color: 0xfffbea }),
    shaft: new THREE.MeshBasicMaterial({ color: 0xfff1c0, transparent: true, opacity: 0.07, depthWrite: false }),
  };
  private colored = new Map<number, THREE.MeshStandardMaterial>();

  constructor(private physics: Physics) {
    const o = JAIL_ORIGIN;
    this.group.position.set(o.x, o.y, o.z);
    this.group.name = 'arthur road jail';
    // Ground
    this.box(0, -0.25, 0, 80, 0.5, 80, this.mats.floor);
    this.box(0, 0.01, 16, 52, 0.02, 28, this.mats.yard, false);
    // Outer wall
    for (const [x, z, sx, sz] of [[0, -38, 80, 1], [0, 38, 80, 1], [-38, 0, 1, 80], [38, 0, 1, 80]]) this.box(x, 3.5, z, sx, 7, sz, this.mats.outer);
    this.barrack();
    // Mess: x -24..-10, z -14..2, long tables
    this.walls(-24, -14, -10, 2, 3.2, 3, 'east');
    for (let i = 0; i < 3; i++) {
      this.box(-17, 0.75, -10 + i * 4, 9, 0.08, 1, this.mats.wood);
      for (const dz of [-0.9, 0.9]) this.box(-17, 0.42, -10 + i * 4 + dz, 9, 0.06, 0.35, this.mats.wood);
    }
    this.box(-23.2, 1, -6, 1, 2, 6, this.mats.metal); // serving counter
    // Workshop: x 10..24, z -14..2, benches
    this.walls(10, -14, 24, 2, 3.2, 3, 'west');
    for (let i = 0; i < 3; i++) this.box(17, 0.85, -10 + i * 4, 6, 0.1, 1.4, this.mats.wood);
    // Visiting room: x 16..28, z 6..18 with a glass partition at z = 11.6
    this.walls(16, 6, 28, 18, 3.2, 0, 'none');
    this.box(22, 0.5, 11.6, 12, 1, 0.3, this.mats.wall);
    this.box(22, 2.1, 11.6, 12, 2.2, 0.06, this.mats.glass);
    for (const z of [10.2, 13]) this.box(22, 0.45, z, 0.6, 0.08, 0.6, this.mats.wood, false);
    // Lock-up: bars
    this.walls(-28, 8, -16, 16, 3.2, 0, 'none');
    for (let x = -27.5; x <= -16.5; x += 0.35) this.box(x, 1.6, 8, 0.06, 3.2, 0.06, this.mats.metal, false);
    this.box(-22, 1.6, 8, 12, 3.2, 0.1, this.mats.glass); // invisible-ish collider behind the bars
    this.box(-26.5, 0.4, 14.5, 2, 0.1, 0.8, this.mats.wood);
    // Phone booth
    const ph = JAIL_SPOTS.phone;
    this.box(ph.x, 1.2, ph.z - 0.5, 1.2, 2.4, 0.08, this.mats.metal);
    this.box(ph.x, 1.4, ph.z - 0.4, 0.25, 0.35, 0.12, this.mats.paint, false);
    // Yard: count line and cricket stumps
    const y = JAIL_SPOTS.yard;
    this.box(y.x, 0.03, y.z, 14, 0.02, 0.25, this.mats.paint, false);
    for (const dz of [-9, 9]) for (const dx of [-0.12, 0, 0.12]) this.box(y.x + dx, 0.36, y.z + dz, 0.04, 0.7, 0.04, this.mats.wood, false);
    // Watch tower
    this.box(34, 4, 34, 3, 8, 3, this.mats.outer);

    for (const [mat, geos] of this.parts) {
      const g = mergeGeometries(geos);
      const m = new THREE.Mesh(g, mat);
      m.castShadow = mat !== this.mats.glass;
      m.receiveShadow = true;
      this.group.add(m);
    }
    for (const geos of this.parts.values()) for (const g of geos) g.dispose();
    this.parts.clear();
    this.group.updateMatrixWorld(true);
  }

  private add(mat: THREE.Material, g: THREE.BufferGeometry) {
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }

  /** Axis-aligned box in jail-local metres; collidable unless told otherwise. */
  private box(x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: THREE.Material, collide = true) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.translate(x, y, z);
    this.add(mat, g);
    if (collide) this.solid(x, y, z, sx, sy, sz);
  }

  /** Collider only (no visible geometry). */
  private solid(x: number, y: number, z: number, sx: number, sy: number, sz: number) {
    this.physics.addStaticBox(JAIL_ORIGIN.x + x, JAIL_ORIGIN.y + y, JAIL_ORIGIN.z + z, sx / 2, sy / 2, sz / 2);
  }

  /** Visual-only box turned by `ry` (yaw), `rz` (roll) and `rx` (pitch), in that order of significance for small tilts. */
  private boxR(x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: THREE.Material, ry = 0, rz = 0, rx = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1)));
    this.add(mat, g);
  }

  /** Visual-only upright cylinder (or cone when radii differ). */
  private cyl(x: number, y: number, z: number, rt: number, rb: number, h: number, mat: THREE.Material, seg = 10) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.translate(x, y, z);
    this.add(mat, g);
  }

  private tint(c: number, rough = 0.95) {
    let m = this.colored.get(c);
    if (!m) this.colored.set(c, (m = new THREE.MeshStandardMaterial({ color: c, roughness: rough })));
    return m;
  }

  /**
   * Barrack: x -10..10, z -22..-6 (inside faces at +-9.875 / -21.875 / -6.125), one solid collider per wall.
   * Windowed side and back walls, a barred front with an open gate in the middle, steel double-decker bunks
   * (same footprints as before), a flat roof with beams, fans and tube lights, a squat-toilet corner behind a
   * half wall, a water matka and some belongings. The fans are static: shortcut, spin them only if it shows.
   */
  private barrack() {
    const m = this.mats, H = 3.2, X = 10, Z0 = -22, Z1 = -6;
    // Floor slab and roof
    this.box(0, 0.012, (Z0 + Z1) / 2, 19.7, 0.024, 15.7, m.conc, false);
    this.box(0, H + 0.14, (Z0 + Z1) / 2, 20.6, 0.28, 16.6, m.wall, false);
    for (const z of [-20, -16.5, -13, -9.5, -7]) this.box(0, H - 0.12, z, 19.8, 0.24, 0.22, m.conc, false);
    // Side and back walls with high barred windows
    this.holedWall(-X, true, Z0, Z1, [-20, -17, -14, -11, -8]);
    this.holedWall(X, true, Z0, Z1, [-20, -17, -14, -11, -8]);
    this.holedWall(Z0, false, -X, X, [-6, -3, 3, 6]);
    for (const [x, z, sx, sz] of [[-X + 0.14, (Z0 + Z1) / 2, 0.03, 15.7], [X - 0.14, (Z0 + Z1) / 2, 0.03, 15.7], [0, Z0 + 0.14, 19.7, 0.03]]) this.box(x, 0.6, z, sx, 1.2, sz, m.dado, false);
    // Front: dwarf wall with bars to the roof, a 3 m gap with the gate swung open inside
    const gate = 1.5;
    for (const sx of [-1, 1]) {
      const x0 = sx * gate, x1 = sx * X, mid = (x0 + x1) / 2, len = X - gate;
      this.box(mid, 0.5, Z1, len, 1.0, 0.25, m.wall, false);
      this.box(mid, 1.05, Z1, len, 0.06, 0.12, m.metal, false);
      this.box(mid, H - 0.05, Z1, len, 0.1, 0.12, m.metal, false);
      for (let k = 0; k < Math.floor(len / 0.13); k++) this.box(x0 + sx * (0.1 + k * 0.13), 2.1, Z1, 0.03, 2.1, 0.03, m.metal, false);
      this.solid(mid, H / 2, Z1, len, H, 0.25);
    }
    for (const sx of [-1, 1]) this.box(sx * gate, H / 2, Z1, 0.12, H, 0.16, m.frame, false);
    this.box(0, 2.9, Z1, gate * 2, 0.1, 0.14, m.frame, false);
    // the open gate leaf: a barred frame folded back along the right post, with a chain and padlock on the post
    this.box(gate + 0.06, 1.1, Z1 - 0.8, 0.05, 0.06, 1.55, m.frame, false);
    this.box(gate + 0.06, 2.1, Z1 - 0.8, 0.05, 0.06, 1.55, m.frame, false);
    for (const dz of [-1.5, -0.1]) this.box(gate + 0.06, 1.6, Z1 + dz, 0.05, 1.0, 0.06, m.frame, false);
    for (let k = 0; k < 6; k++) this.box(gate + 0.06, 1.6, Z1 - 0.2 - k * 0.25, 0.03, 1.0, 0.03, m.metal, false);
    this.box(gate - 0.02, 1.2, Z1 - 0.05, 0.04, 0.16, 0.04, m.steel, false);
    this.box(gate - 0.02, 1.1, Z1 - 0.05, 0.08, 0.1, 0.06, m.steel, false);
    // Roof lights and fans
    for (const sx of [-1, 1]) for (const z of [-18, -14, -10]) {
      this.box(sx * 4.5, H - 0.03, z, 0.12, 0.05, 1.3, m.tube, false);
      this.box(sx * 4.5, H - 0.07, z, 0.16, 0.03, 1.4, m.steel, false);
    }
    for (const [fx, fz] of [[-3, -17.5], [3, -17.5], [-3, -11], [3, -11]]) this.fan(fx, fz, H - 0.12);
    for (const [lx, lz] of [[0, -17], [0, -10.5]]) {
      const l = new THREE.PointLight(0xfff0d6, 14, 15, 1.3);
      l.position.set(lx, 2.7, lz);
      this.group.add(l);
    }
    // Bunks: 6 per side, aisle between; 1.5 m gaps between bunks keep the 'bunks' spot (6,-16) clear
    const bedCol = [0x6f8aa6, 0x8a8f5a, 0xa6746a, 0x7d7d7a, 0x5f7f6a, 0xb59a74];
    const blanket = [0x5b6b4a, 0x6b6f66, 0x7a5a3c, 0x4e5f72];
    for (let i = 0; i < 6; i++) for (const side of [-1, 1] as const) {
      const x = side * 7, z = -20 + i * 2.4, n = i * 2 + (side > 0 ? 1 : 0);
      this.solid(x, 1.0, z, 2.1, 2.0, 0.9);
      for (const deck of [0.35, 1.45]) {
        this.box(x, deck, z, 2.1, 0.08, 0.9, m.frame, false);
        for (const dz of [-0.43, 0.43]) this.box(x, deck + 0.02, z + dz, 2.1, 0.12, 0.04, m.frame, false);
        const lo = deck < 1;
        this.box(x, deck + 0.07, z, 1.96, 0.07, 0.8, this.tint(bedCol[(n + (lo ? 0 : 3)) % 6]), false);
        this.box(x + side * 0.72, deck + 0.13, z, 0.42, 0.09, 0.32, this.tint(0xe9e6dc), false); // pillow, head to the wall
        const bk = blanket[(n + (lo ? 1 : 2)) % 4];
        if ((n + (lo ? 0 : 1)) % 3) this.box(x - side * 0.68, deck + 0.15, z, 0.5, 0.1, 0.6, this.tint(bk, 1), false); // folded at the foot
        else this.box(x - side * 0.1, deck + 0.12, z + 0.05, 1.1, 0.06, 0.7, this.tint(bk, 1), false); // spread over the legs
      }
      for (const dx of [-1.03, 1.03]) for (const dz of [-0.43, 0.43]) this.box(x + dx, 0.99, z + dz, 0.06, 1.98, 0.06, m.frame, false);
      this.box(x, 1.8, z - 0.43, 2.0, 0.04, 0.04, m.frame, false);
      // ladder on the aisle end
      const lx = x - side * 1.1;
      for (const dz of [-0.17, 0.17]) this.box(lx, 0.75, z + dz, 0.04, 1.5, 0.04, m.metal, false);
      for (let r = 0; r < 5; r++) this.box(lx, 0.25 + r * 0.28, z, 0.04, 0.04, 0.34, m.metal, false);
      // belongings: a cloth bag under the bunk, slippers and a steel plate by it
      const kit = [0x7b5d3b, 0x3f5d7a, 0x8a4a3a, 0x4a6b4a];
      if (n % 2 === 0) this.box(x + side * 0.4, 0.16, z, 0.5, 0.28, 0.3, this.tint(kit[n % 4], 1), false);
      else {
        this.box(x - side * 0.3, 0.14, z + 0.1, 0.42, 0.22, 0.3, this.tint(kit[(n + 1) % 4], 1), false);
        this.box(x + side * 0.5, 0.22, z - 0.12, 0.3, 0.06, 0.2, this.tint(0x8c7f6c, 1), false);
      }
      const sc = n % 2 ? 0x2e5d8c : 0xc9622f;
      for (const dz of [-0.1, 0.1]) this.boxR(lx - side * 0.35, 0.02, z + 0.62 + dz, 0.1, 0.03, 0.26, this.tint(sc, 0.8), side * 0.15 * (dz > 0 ? 1 : -1));
      if (n % 3 === 0) {
        this.cyl(x - side * 0.2, 0.46, z - 0.2, 0.15, 0.15, 0.02, m.steel, 14);
        this.cyl(x - side * 0.2, 0.48, z - 0.2, 0.09, 0.09, 0.02, m.steel, 14);
        this.cyl(x - side * 0.45, 0.47, z + 0.2, 0.035, 0.03, 0.09, m.steel, 8);
      }
    }
    // Squat-toilet corner at the back, behind an L of half walls
    this.box(-0.7, 0.55, -19.6, 3.6, 1.1, 0.16, m.wall);
    this.box(-2.5, 0.55, -20.8, 0.16, 1.1, 2.4, m.wall);
    this.box(-0.7, 1.12, -19.6, 3.7, 0.05, 0.22, m.conc, false);
    this.box(-0.65, 0.75, Z0 + 0.15, 3.7, 1.5, 0.03, m.tile, false);
    this.box(-1.0, 0.03, -21.0, 0.7, 0.06, 0.95, m.tile, false);
    this.box(-1.0, 0.065, -21.1, 0.28, 0.03, 0.42, this.tint(0x15171a), false);
    for (const dx of [-0.2, 0.2]) this.box(-1.0 + dx, 0.075, -20.8, 0.18, 0.04, 0.3, m.steel, false);
    this.box(0.3, 0.6, Z0 + 0.14, 0.04, 0.04, 0.12, m.metal, false);
    this.cyl(0.3, 0.3, -21.7, 0.02, 0.02, 0.6, m.metal, 6);
    this.cyl(0.3, 0.17, -21.35, 0.17, 0.14, 0.3, this.tint(0x3a6ea8, 0.5), 12);
    this.cyl(0.55, 0.06, -21.3, 0.05, 0.045, 0.1, this.tint(0x3a6ea8, 0.5), 8);
    // Water matka on a slab by the front-left corner, with steel tumblers and a lid
    this.box(-9.35, 0.3, -7.6, 0.9, 0.6, 1.5, m.conc);
    const pot = new THREE.SphereGeometry(0.3, 14, 10);
    pot.scale(1, 0.9, 1);
    pot.translate(-9.35, 0.87, -8.0);
    this.add(m.clay, pot);
    this.cyl(-9.35, 1.17, -8.0, 0.13, 0.17, 0.1, m.clay, 12);
    this.cyl(-9.35, 1.24, -8.0, 0.17, 0.17, 0.03, m.steel, 12);
    for (let k = 0; k < 3; k++) this.cyl(-9.35, 0.67, -7.3 + k * 0.17, 0.045, 0.035, 0.12, m.steel, 8);
    this.box(-9.3, 0.62, -7.05, 0.3, 0.03, 0.3, m.steel, false);
    // Light shafts from the side windows
    for (const side of [-1, 1]) for (const wz of [-20, -14, -8]) {
      this.boxR(side * 8.2, 1.5, wz, 4.3, 0.02, 1.1, m.shaft, 0, side * Math.atan2(2.3, 3.4));
    }
  }

  /** A ceiling fan hanging from the roof: downrod, hub and three blades. */
  private fan(x: number, z: number, top: number) {
    this.box(x, top - 0.12, z, 0.03, 0.24, 0.03, this.mats.metal, false);
    this.cyl(x, top - 0.28, z, 0.12, 0.12, 0.08, this.mats.metal, 10);
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3 + 0.3;
      this.boxR(x + Math.cos(a) * 0.4, top - 0.3, z - Math.sin(a) * 0.4, 0.62, 0.015, 0.13, this.mats.paint, a, 0, 0.04);
    }
  }

  /**
   * One wall of the barrack, built from pieces so windows can be open: runs along z at x = `fixed` when
   * `alongZ`, else along x at z = `fixed`, from `a` to `b`. One collider for the whole wall, bars in each window.
   */
  private holedWall(fixed: number, alongZ: boolean, a: number, b: number, holes: number[], hw = 1.2, y0 = 2.05, y1 = 2.95, h = 3.2) {
    const t = 0.25, m = this.mats;
    const piece = (u0: number, u1: number, ya: number, yb: number) => {
      const len = u1 - u0, u = (u0 + u1) / 2, y = (ya + yb) / 2;
      if (len <= 0.001) return;
      if (alongZ) this.box(fixed, y, u, t, yb - ya, len, m.wall, false);
      else this.box(u, y, fixed, len, yb - ya, t, m.wall, false);
    };
    piece(a, b, 0, y0);
    piece(a, b, y1, h);
    let prev = a;
    for (const c of holes) { piece(prev, c - hw / 2, y0, y1); prev = c + hw / 2; }
    piece(prev, b, y0, y1);
    const bar = (u: number, y: number, su: number, sy: number) => (alongZ ? this.box(fixed, y, u, 0.03, sy, su, m.metal, false) : this.box(u, y, fixed, su, sy, 0.03, m.metal, false));
    for (const c of holes) {
      for (const y of [y0 + 0.03, y1 - 0.03]) bar(c, y, hw, 0.05);
      for (let k = 0; k < 9; k++) bar(c - hw / 2 + 0.07 + k * ((hw - 0.14) / 8), (y0 + y1) / 2, 0.03, y1 - y0);
      const sill = alongZ ? [fixed, y0 - 0.03, c, 0.4, 0.06, hw + 0.1] : [c, y0 - 0.03, fixed, hw + 0.1, 0.06, 0.4];
      this.box(sill[0], sill[1], sill[2], sill[3], sill[4], sill[5], m.conc, false);
    }
    if (alongZ) this.solid(fixed, h / 2, (a + b) / 2, t, h, b - a);
    else this.solid((a + b) / 2, h / 2, fixed, b - a, h, t);
  }

  /** Four walls of a room with a door gap of `door` metres on one side (default: the +z side). */
  private walls(x0: number, z0: number, x1: number, z1: number, h: number, door: number, doorSide: 'south' | 'east' | 'west' | 'none' = 'south') {
    const t = 0.25;
    const seg = (ax: number, az: number, bx: number, bz: number, gap: boolean) => {
      const len = Math.hypot(bx - ax, bz - az);
      const horiz = az === bz;
      if (!gap || door <= 0) {
        this.box((ax + bx) / 2, h / 2, (az + bz) / 2, horiz ? len : t, h, horiz ? t : len, this.mats.wall);
        return;
      }
      const half = (len - door) / 2;
      if (horiz) {
        this.box(ax + half / 2, h / 2, az, half, h, t, this.mats.wall);
        this.box(bx - half / 2, h / 2, az, half, h, t, this.mats.wall);
      } else {
        this.box(ax, h / 2, az + half / 2, t, h, half, this.mats.wall);
        this.box(ax, h / 2, bz - half / 2, t, h, half, this.mats.wall);
      }
    };
    seg(x0, z0, x1, z0, false);
    seg(x0, z1, x1, z1, doorSide === 'south');
    seg(x0, z0, x0, z1, doorSide === 'west');
    seg(x1, z0, x1, z1, doorSide === 'east');
  }

  contains(p: THREE.Vector3) {
    return Math.abs(p.x - JAIL_ORIGIN.x) < 40 && Math.abs(p.z - JAIL_ORIGIN.z) < 40;
  }

  /** World position of a named spot. */
  spot(name: keyof typeof JAIL_SPOTS, out = new THREE.Vector3()) {
    const s = JAIL_SPOTS[name];
    return out.set(JAIL_ORIGIN.x + s.x, JAIL_ORIGIN.y, JAIL_ORIGIN.z + s.z);
  }
}
