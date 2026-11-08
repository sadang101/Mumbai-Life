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
  };

  constructor(private physics: Physics) {
    const o = JAIL_ORIGIN;
    this.group.position.set(o.x, o.y, o.z);
    this.group.name = 'arthur road jail';
    // Ground
    this.box(0, -0.25, 0, 80, 0.5, 80, this.mats.floor);
    this.box(0, 0.01, 16, 52, 0.02, 28, this.mats.yard, false);
    // Outer wall
    for (const [x, z, sx, sz] of [[0, -38, 80, 1], [0, 38, 80, 1], [-38, 0, 1, 80], [38, 0, 1, 80]]) this.box(x, 3.5, z, sx, 7, sz, this.mats.outer);
    // Barrack: x -10..10, z -22..-6, door in the middle of the yard-side wall
    this.walls(-10, -22, 10, -6, 3.2, 3);
    for (let i = 0; i < 6; i++) for (const side of [-1, 1]) {
      const x = side * 7, z = -20 + i * 2.4;
      this.box(x, 0.35, z, 2.1, 0.12, 0.9, this.mats.metal);
      this.box(x, 0.45, z, 2.0, 0.08, 0.85, this.mats.blanket, false);
      this.box(x, 1.45, z, 2.1, 0.12, 0.9, this.mats.metal, false);
    }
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

  /** Axis-aligned box in jail-local metres; collidable unless told otherwise. */
  private box(x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: THREE.Material, collide = true) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.translate(x, y, z);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
    if (collide) this.physics.addStaticBox(JAIL_ORIGIN.x + x, JAIL_ORIGIN.y + y, JAIL_ORIGIN.z + z, sx / 2, sy / 2, sz / 2);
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
