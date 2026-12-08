import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DINING_DOOR, DINING_HALF, DINING_KITCHEN, DINING_ORIGIN, DINING_TABLES } from '@ml/shared';
import type { Physics } from '../engine/Physics.ts';

/**
 * The `family` dining room (PHASE5.md 5A): a warm, busy Mumbai family restaurant with eight tables,
 * a cash counter, a kitchen door with a hatch, tube lights and wall menus. Built off the map at
 * DINING_ORIGIN; geometry merged per material. The sign shows whichever restaurant you walked into.
 */
export class RestaurantInterior {
  readonly group = new THREE.Group();
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private signCtx: CanvasRenderingContext2D;
  private signTex: THREE.CanvasTexture;
  private mats = {
    floor: new THREE.MeshStandardMaterial({ color: 0xb98d5f, roughness: 0.7 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xf3e3c3, roughness: 0.9 }),
    dado: new THREE.MeshStandardMaterial({ color: 0x8a3b2b, roughness: 0.6 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.55 }),
    top: new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.35 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.25, metalness: 0.85 }),
    /** Frosted glass of the street door, lit as if by daylight outside. */
    door: new THREE.MeshStandardMaterial({ color: 0xdfe9ee, emissive: 0xd6e8f2, emissiveIntensity: 0.6, roughness: 0.35 }),
    light: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 2.2 }),
    plant: new THREE.MeshStandardMaterial({ color: 0x3f7d3a, roughness: 0.8 }),
    pot: new THREE.MeshStandardMaterial({ color: 0x9c5b34, roughness: 0.8 }),
  };

  constructor(physics: Physics) {
    const o = DINING_ORIGIN, H = DINING_HALF;
    this.group.position.set(o.x, o.y, o.z);
    this.group.name = 'dining room';
    const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: THREE.Material, collide = true, round = 0) => {
      const g = round ? roundedBox(sx, sy, sz, round) : new THREE.BoxGeometry(sx, sy, sz);
      g.translate(x, y, z);
      let list = this.parts.get(mat);
      if (!list) this.parts.set(mat, (list = []));
      list.push(g);
      if (collide) physics.addStaticBox(o.x + x, o.y + y, o.z + z, sx / 2, sy / 2, sz / 2);
    };
    const cyl = (x: number, y: number, z: number, r: number, h: number, mat: THREE.Material, collide = false) => {
      const g = new THREE.CylinderGeometry(r, r, h, 20);
      g.translate(x, y, z);
      let list = this.parts.get(mat);
      if (!list) this.parts.set(mat, (list = []));
      list.push(g);
      if (collide) physics.addStaticBox(o.x + x, o.y + y, o.z + z, r, h / 2, r);
    };
    // Shell
    box(0, -0.25, 0, H * 2 + 2, 0.5, H * 2 + 2, this.mats.floor);
    box(0, 4.1, 0, H * 2 + 2, 0.2, H * 2 + 2, this.mats.wall, false);
    for (const [x, z, sx, sz] of [[0, -H, H * 2, 0.3], [-H, 0, 0.3, H * 2], [H, 0, 0.3, H * 2]] as const) {
      box(x, 2, z, sx, 4, sz, this.mats.wall);
      box(x, 0.6, z + (z ? Math.sign(-z) * 0.02 : 0), sx === 0.3 ? 0.32 : sx, 1.2, sz === 0.3 ? 0.32 : sz, this.mats.dado, false);
    }
    // Front wall with a door gap at DINING_DOOR
    const gap = 2.4;
    const seg = (H * 2 - gap) / 2;
    box(-H + seg / 2, 2, H, seg, 4, 0.3, this.mats.wall);
    box(H - seg / 2, 2, H, seg, 4, 0.3, this.mats.wall);
    box(0, 3.5, H, gap, 1, 0.3, this.mats.wall, false);
    // Street door: frosted glass double doors. Solid, because the room is built far off the map: an
    // open doorway showed the sea and let you walk out and fall.
    box(0, 1.5, H + 0.05, gap, 3, 0.08, this.mats.door);
    box(0, 1.5, H, 0.08, 3, 0.16, this.mats.steel, false);
    box(0, 3.02, H, gap, 0.08, 0.16, this.mats.steel, false);
    for (const x of [-0.14, 0.14]) box(x, 1.15, H - 0.08, 0.04, 0.5, 0.04, this.mats.steel, false);
    // Tables and chairs
    for (const t of DINING_TABLES) {
      box(t.x, 0.76, t.z, 1.6, 0.06, 1.0, this.mats.top, false, 0.03);
      box(t.x, 0.38, t.z, 0.12, 0.76, 0.12, this.mats.steel, false);
      box(t.x, 0.02, t.z, 0.7, 0.04, 0.5, this.mats.steel, false);
      physics.addStaticBox(o.x + t.x, o.y + 0.4, o.z + t.z, 0.8, 0.4, 0.5);
      for (const [sx, sz] of t.seats) {
        const back = Math.sign(sz - t.z);
        box(sx, 0.45, sz + back * 0.05, 0.5, 0.06, 0.48, this.mats.wood, false, 0.02);
        box(sx, 0.85, sz + back * 0.27, 0.5, 0.75, 0.05, this.mats.wood, false, 0.02);
        for (const [dx, dz] of [[-0.21, -0.19], [0.21, -0.19], [-0.21, 0.19], [0.21, 0.19]]) box(sx + dx, 0.22, sz + back * 0.05 + dz, 0.04, 0.44, 0.04, this.mats.steel, false);
      }
    }
    // Cash counter and kitchen hatch
    box(-8.5, 0.55, 8, 3, 1.1, 1, this.mats.wood, true, 0.04);
    box(-8.5, 1.12, 8, 3.1, 0.05, 1.1, this.mats.top, false);
    box(DINING_KITCHEN.x, 1.1, DINING_KITCHEN.z + 1.4, 4, 0.08, 0.6, this.mats.steel, false);
    box(DINING_KITCHEN.x, 1.05, DINING_KITCHEN.z + 0.6, 6, 0.06, 1.0, this.mats.steel, false);
    // Tube lights and plants
    for (const z of [-5, 1, 6]) for (const x of [-6, 0, 6]) box(x, 3.95, z, 1.3, 0.06, 0.12, this.mats.light, false);
    for (const [x, z] of [[-11, 10.5], [11, 10.5], [11, -10.5]]) {
      cyl(x, 0.3, z, 0.3, 0.6, this.mats.pot, true);
      const g = new THREE.SphereGeometry(0.55, 14, 10);
      g.translate(x, 1.05, z);
      this.parts.get(this.mats.plant)?.push(g) ?? this.parts.set(this.mats.plant, [g]);
    }
    for (const [mat, geos] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.receiveShadow = true;
      mesh.castShadow = mat !== this.mats.light;
      this.group.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.parts.clear();
    // Name board over the kitchen and two wall menus
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 160;
    this.signCtx = c.getContext('2d')!;
    this.signTex = new THREE.CanvasTexture(c);
    this.signTex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.1), new THREE.MeshStandardMaterial({ map: this.signTex, emissive: 0xffffff, emissiveMap: this.signTex, emissiveIntensity: 0.6 }));
    sign.position.set(0, 3.1, -H + 0.17);
    this.group.add(sign);
    const light = new THREE.PointLight(0xfff0d0, 25, 22, 1.6);
    light.position.set(0, 3.6, 0);
    this.group.add(light);
    this.setName('Restaurant');
    this.group.updateMatrixWorld(true);
  }

  /** Shows the restaurant you walked into on the board. */
  setName(name: string) {
    const ctx = this.signCtx;
    ctx.fillStyle = '#7a1f12';
    ctx.fillRect(0, 0, 1024, 160);
    ctx.strokeStyle = '#f2c14e';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 1008, 144);
    ctx.fillStyle = '#ffe9b0';
    ctx.font = '700 64px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.length > 30 ? name.slice(0, 29) + '…' : name, 512, 82);
    this.signTex.needsUpdate = true;
  }

  contains(p: THREE.Vector3) {
    return Math.abs(p.x - DINING_ORIGIN.x) < DINING_HALF + 2 && Math.abs(p.z - DINING_ORIGIN.z) < DINING_HALF + 2;
  }

  world(x: number, z: number, out = new THREE.Vector3()) {
    return out.set(DINING_ORIGIN.x + x, DINING_ORIGIN.y, DINING_ORIGIN.z + z);
  }

  door(out = new THREE.Vector3()) {
    return this.world(DINING_DOOR.x, DINING_DOOR.z - 1.5, out);
  }
}

/** A box with bevelled edges (furniture shouldn't look like crates). */
function roundedBox(sx: number, sy: number, sz: number, r: number) {
  const g = new THREE.BoxGeometry(sx, sy, sz, 2, 2, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const hx = sx / 2 - r, hy = sy / 2 - r, hz = sz / 2 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const cx = Math.max(-hx, Math.min(hx, v.x)), cy = Math.max(-hy, Math.min(hy, v.y)), cz = Math.max(-hz, Math.min(hz, v.z));
    const d = new THREE.Vector3(v.x - cx, v.y - cy, v.z - cz);
    if (d.lengthSq() > 1e-9) d.setLength(r);
    p.setXYZ(i, cx + d.x, cy + d.y, cz + d.z);
  }
  g.computeVertexNormals();
  return g;
}
