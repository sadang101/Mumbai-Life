import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Physics } from '../engine/Physics.ts';
import { addGoods, fillShelf, goodsSize, type GoodsKind } from './goodsModels.ts';

export type ShopLayout = 'kirana' | 'clothes';

/**
 * Walk-in rooms for street shops: a stocked kirana (open sacks, baskets, a fridge, packets to the ceiling
 * behind the counter) and a clothes shop (wall rails, folded stacks, a saree gaddi, trial rooms). One room
 * per layout, built off the map like the restaurant; the board shows whichever shop you walked into.
 * Room frame: floor centre at the origin, street door on the +z wall.
 */
export const SHOP_ROOMS: Record<ShopLayout, { origin: THREE.Vector3; hx: number; hz: number }> = {
  kirana: { origin: new THREE.Vector3(70000, 0, 60000), hx: 4, hz: 4.5 },
  clothes: { origin: new THREE.Vector3(70000, 0, 60100), hx: 5, hz: 5.5 },
};

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
/** Frame at (x, y, z) turned by yaw (front +z becomes (sin yaw, 0, cos yaw)). */
const at = (x: number, y: number, z: number, yaw = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), ONE);

export class ShopInterior {
  readonly group = new THREE.Group();
  readonly hx: number;
  readonly hz: number;
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private signCtx: CanvasRenderingContext2D;
  private signTex: THREE.CanvasTexture;
  private o: THREE.Vector3;
  private seed = 1;
  private m = {
    tile: new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.5 }),
    plank: new THREE.MeshStandardMaterial({ color: 0xa8794e, roughness: 0.6 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xd4e6cf, roughness: 0.9 }),
    pink: new THREE.MeshStandardMaterial({ color: 0xf2e0de, roughness: 0.9 }),
    dado: new THREE.MeshStandardMaterial({ color: 0xf4f4ef, roughness: 0.3 }),
    ceiling: new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.95 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.6 }),
    teak: new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.5 }),
    top: new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.35 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.25, metalness: 0.85 }),
    shutter: new THREE.MeshStandardMaterial({ color: 0x7c8288, roughness: 0.5, metalness: 0.6 }),
    white: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }),
    fridge: new THREE.MeshStandardMaterial({ color: 0xc8202a, roughness: 0.4 }),
    curtain: new THREE.MeshStandardMaterial({ color: 0x7a1f3d, roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xcfe6ee, roughness: 0.06, transparent: true, opacity: 0.3, depthWrite: false }),
    mirror: new THREE.MeshStandardMaterial({ color: 0xdde6ea, roughness: 0.04, metalness: 1 }),
    /** Frosted street door, lit as if by daylight outside. */
    door: new THREE.MeshStandardMaterial({ color: 0xdfe9ee, emissive: 0xd6e8f2, emissiveIntensity: 0.6, roughness: 0.35 }),
    light: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 2.2 }),
    cold: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdff0ff, emissiveIntensity: 0.5 }),
  };

  constructor(private physics: Physics, readonly layout: ShopLayout) {
    const room = SHOP_ROOMS[layout];
    this.o = room.origin;
    this.hx = room.hx;
    this.hz = room.hz;
    this.group.position.copy(this.o);
    this.group.name = `${layout} shop`;
    if (layout === 'kirana') this.kirana();
    else this.clothes();
    for (const [mat, geos] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.parts.clear();
    // Name board on the back wall
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 160;
    this.signCtx = c.getContext('2d')!;
    this.signTex = new THREE.CanvasTexture(c);
    this.signTex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.72), new THREE.MeshStandardMaterial({ map: this.signTex, emissive: 0xffffff, emissiveMap: this.signTex, emissiveIntensity: 0.55 }));
    sign.position.set(layout === 'kirana' ? 0 : -0.75, 3.0, -this.hz + 0.17);
    this.group.add(sign);
    const light = new THREE.PointLight(0xfff0d8, layout === 'kirana' ? 3 : 4, 12, 2);
    light.position.set(0, 2.2, 0);
    this.group.add(light);
    this.setName(layout === 'kirana' ? 'General Stores' : 'Fashion');
    this.group.updateMatrixWorld(true);
  }

  setName(name: string) {
    const ctx = this.signCtx;
    const kirana = this.layout === 'kirana';
    ctx.fillStyle = kirana ? '#f2c14e' : '#3b1030';
    ctx.fillRect(0, 0, 1024, 160);
    ctx.strokeStyle = kirana ? '#b3261e' : '#e8c27a';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 1008, 144);
    ctx.fillStyle = kirana ? '#8a1c12' : '#f6e3b4';
    ctx.font = '700 66px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.length > 28 ? name.slice(0, 27) + '…' : name, 512, 84);
    this.signTex.needsUpdate = true;
  }

  contains(p: THREE.Vector3) {
    return Math.abs(p.x - this.o.x) < this.hx + 2 && Math.abs(p.z - this.o.z) < this.hz + 2;
  }

  world(x: number, z: number, out = new THREE.Vector3()) {
    return out.set(this.o.x + x, this.o.y, this.o.z + z);
  }

  /** Just inside the street door. */
  door(out = new THREE.Vector3()) {
    return this.world(0, this.hz - 1.3, out);
  }

  // ---------------------------------------------------------------- helpers
  private add(mat: THREE.Material, g: THREE.BufferGeometry) {
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }

  /** Geometry placed by m; a collider from its world bounds when solid. */
  private put(mat: THREE.Material, g: THREE.BufferGeometry, m: THREE.Matrix4 | null, solid = false) {
    if (m) g.applyMatrix4(m);
    this.add(mat, g);
    if (solid) {
      g.computeBoundingBox();
      const b = g.boundingBox!, c = b.getCenter(new THREE.Vector3()), h = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      this.physics.addStaticBox(this.o.x + c.x, this.o.y + c.y, this.o.z + c.z, h.x, h.y, h.z);
    }
  }

  private box(x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: THREE.Material, solid = false, m: THREE.Matrix4 | null = null) {
    const g = new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
    this.put(mat, g, m, solid);
  }

  private rod(x0: number, x1: number, y: number, z: number, r: number, mat: THREE.Material, m: THREE.Matrix4 | null = null) {
    const g = new THREE.CylinderGeometry(r, r, x1 - x0, 10).rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, z);
    this.put(mat, g, m);
  }

  private goods = (mat: THREE.Material, g: THREE.BufferGeometry) => this.add(mat, g);

  private unit(kind: GoodsKind, m: THREE.Matrix4) {
    addGoods(this.goods, kind, m, this.seed++);
  }

  private row(kind: GoodsKind, m: THREE.Matrix4, width: number) {
    fillShelf(this.goods, kind, m, width, this.seed++);
  }

  /** A stack of `n` of a flat kind (folded clothes, trays) on a surface at (x, y, z) of frame m. */
  private stack(kind: GoodsKind, n: number, x: number, y: number, z: number, m: THREE.Matrix4) {
    const h = goodsSize(kind).h;
    for (let i = 0; i < n; i++) this.unit(kind, m.clone().multiply(at(x + (i % 2) * 0.01, y + i * h, z, (i % 3 - 1) * 0.04)));
  }

  /** Walls, dado, ceiling, front wall with a frosted door. */
  private shell(floor: THREE.Material, wall: THREE.Material) {
    const { hx, hz } = this;
    this.box(0, -0.25, 0, hx * 2 + 0.6, 0.5, hz * 2 + 0.6, floor, true);
    this.box(0, 3.5, 0, hx * 2 + 0.6, 0.2, hz * 2 + 0.6, this.m.ceiling);
    for (const [x, z, sx, sz] of [[0, -hz, hx * 2, 0.3], [-hx, 0, 0.3, hz * 2], [hx, 0, 0.3, hz * 2]] as const) {
      this.box(x, 1.7, z, sx, 3.4, sz, wall, true);
      this.box(x - Math.sign(x) * 0.02, 0.6, z - Math.sign(z) * 0.02, sx === 0.3 ? 0.3 : sx, 1.2, sz === 0.3 ? 0.3 : sz, this.m.dado);
    }
    const gap = 2.6, seg = (hx * 2 - gap) / 2;
    for (const s of [-1, 1]) this.box(s * (hx - seg / 2), 1.7, hz, seg, 3.4, 0.3, wall, true);
    this.box(0, 3.15, hz, gap, 0.7, 0.3, wall);
    // Frosted door, solid: the room is off the map and an open doorway would show the void.
    this.box(0, 1.4, hz + 0.05, gap, 2.8, 0.08, this.m.door, true);
    this.box(0, 1.4, hz - 0.02, 0.08, 2.8, 0.12, this.m.steel);
    // The rolled-up shutter over the door, as on every Mumbai shop
    this.rod(-gap / 2 - 0.1, gap / 2 + 0.1, 2.95, hz - 0.3, 0.2, this.m.shutter);
    for (const s of [-1, 1]) this.box(s * (gap / 2 + 0.05), 1.45, hz - 0.2, 0.08, 2.9, 0.1, this.m.shutter);
  }

  /** Wall shelving in frame m (base centre, front +z): a closed plinth, uprights per bay, a board per level. */
  private shelving(m: THREE.Matrix4, width: number, depth: number, levels: GoodsKind[][], ys: number[]) {
    const bays = Math.max(...levels.map((l) => l.length));
    const bw = width / bays;
    this.box(0, ys[0] / 2, 0, width, ys[0], depth, this.m.wood, true, m);
    this.box(0, 1.5, -depth / 2 + 0.015, width, 3.0, 0.03, this.m.teak, false, m);
    for (let i = 0; i <= bays; i++) this.box(-width / 2 + i * bw, 1.55, 0, 0.04, 3.1 - ys[0], depth, this.m.wood, false, m);
    ys.forEach((y, r) => {
      if (r) this.box(0, y - 0.015, 0, width, 0.03, depth, this.m.wood, false, m);
      levels[r]?.forEach((kind, b) => {
        const d = goodsSize(kind).d;
        const cx = -width / 2 + (b + 0.5) * (width / levels[r].length);
        const w = width / levels[r].length - 0.08;
        // Two rows deep when the goods are thin, so the shelf looks full.
        for (const z of d < depth / 2.2 ? [depth / 2 - d / 2 - 0.03, depth / 2 - d * 1.6 - 0.05] : [depth / 2 - d / 2 - 0.03]) {
          this.row(kind, m.clone().multiply(at(cx, y, z)), w);
        }
      });
    });
  }

  // ---------------------------------------------------------------- kirana
  private kirana() {
    const { hx, hz } = this;
    this.shell(this.m.tile, this.m.wall);
    // Behind the counter: packets to the ceiling on the back wall and the left wall.
    this.shelving(at(0, 0, -hz + 0.4), hx * 2 - 0.4, 0.45, [
      ['oil_tin', 'atta_bag', 'atta_bag'],
      ['dal_packet', 'sugar_packet', 'poha_packet'],
      ['biscuit_packet', 'tea_box', 'masala_box'],
      ['oil_bottle', 'water_bottle', 'soap_bar'],
      ['tea_box', 'biscuit_packet', 'masala_box'],
    ], [0.45, 0.95, 1.45, 1.95, 2.45]);
    this.shelving(at(-hx + 0.38, 0, -2.75, Math.PI / 2), 2.3, 0.42, [
      ['sugar_packet', 'dal_packet'], ['poha_packet', 'biscuit_packet'], ['masala_box', 'tea_box'], ['soap_bar', 'oil_bottle'],
    ], [0.45, 1.0, 1.55, 2.1]);
    // The counter across the shop, glass case of sweets on the left, scale and cash box on the right.
    const cx = -0.6, cz = -1.0, cw = 5.6;
    this.box(cx, 0.5, cz, cw, 1.0, 0.75, this.m.teak, true);
    this.box(cx, 1.015, cz, cw + 0.08, 0.03, 0.83, this.m.top);
    const glass = this.m.glass;
    this.box(cx - 1.6, 1.2, cz, 2.2, 0.34, 0.6, glass);
    this.row('sweets_jar', at(cx - 1.6, 1.03, cz), 2.0);
    this.box(cx + 1.0, 1.06, cz, 0.36, 0.06, 0.3, this.m.steel);
    this.put(this.m.steel, new THREE.CylinderGeometry(0.15, 0.15, 0.02, 20), at(cx + 1.0, 1.32, cz));
    this.box(cx + 1.0, 1.2, cz - 0.1, 0.04, 0.24, 0.04, this.m.steel);
    this.box(cx + 2.1, 1.09, cz - 0.15, 0.4, 0.12, 0.3, this.m.wood);
    this.unit('banana_bunch', at(cx + 2.5, 1.03, cz + 0.1, 0.4));
    // Chips and namkeen strips hanging from a rod over the counter.
    this.rod(cx - 2.6, cx + 1.6, 2.4, cz, 0.015, this.m.steel);
    this.row('chips_strip', at(cx - 0.5, 2.4, cz), 4.0);
    // Customer side: open rice sacks along the right wall, then a stepped platform of vegetables.
    for (let i = 0; i < 4; i++) this.unit('rice_sack', at(hx - 0.45, 0, -0.2 + i * 0.52, -Math.PI / 2));
    this.physics.addStaticBox(this.o.x + hx - 0.45, 0.36, this.o.z + 0.58, 0.2, 0.36, 1.05);
    for (const [y, x, d] of [[0.15, hx - 0.55, 0.9], [0.45, hx - 0.3, 0.45]] as const) this.box(x, y, 2.9, d, 0.3, 1.9, this.m.wood, true);
    this.unit('onion_basket', at(hx - 0.75, 0.3, 2.3, -Math.PI / 2));
    this.unit('potato_basket', at(hx - 0.75, 0.3, 2.9, -Math.PI / 2));
    this.unit('tomato_crate', at(hx - 0.75, 0.3, 3.5, -Math.PI / 2));
    this.unit('veg_crate', at(hx - 0.32, 0.6, 2.4, -Math.PI / 2));
    this.unit('veg_crate', at(hx - 0.32, 0.6, 3.0, -Math.PI / 2));
    this.unit('coconut_pile', at(hx - 0.32, 0.6, 3.55, -Math.PI / 2));
    // Cold-drinks fridge on the left wall, glass door facing the aisle.
    const fm = at(-hx + 0.55, 0, 0.6, Math.PI / 2);
    // Hollow cabinet (back, sides, top, plinth) so the bottles show through the glass door.
    this.physics.addStaticBox(this.o.x - this.hx + 0.55, 0.95, this.o.z + 0.6, 0.35, 0.95, 0.45);
    this.box(0, 0.95, -0.33, 0.9, 1.9, 0.04, this.m.fridge, false, fm);
    for (const x of [-0.43, 0.43]) this.box(x, 0.95, 0, 0.04, 1.9, 0.7, this.m.fridge, false, fm);
    this.box(0, 1.88, 0, 0.9, 0.04, 0.7, this.m.fridge, false, fm);
    this.box(0, 0.08, 0, 0.9, 0.16, 0.7, this.m.fridge, false, fm);
    this.box(0, 1.0, -0.22, 0.8, 1.6, 0.03, this.m.cold, false, fm);
    for (const [y, kind] of [[0.25, 'water_bottle'], [0.62, 'milk_packet'], [1.0, 'soft_drink'], [1.38, 'soft_drink']] as const) {
      this.box(0, y - 0.01, 0.18, 0.8, 0.02, 0.32, this.m.steel, false, fm);
      this.row(kind, fm.clone().multiply(at(0, y, 0.22)), 0.76);
    }
    this.box(0, 1.0, 0.36, 0.84, 1.66, 0.02, glass, false, fm);
    this.box(0, 1.82, 0.36, 0.9, 0.12, 0.04, this.m.white, false, fm);
    // A low table by the door: egg trays, pav and bananas.
    this.box(-hx + 0.6, 0.35, 2.9, 0.9, 0.7, 1.3, this.m.wood, true);
    this.stack('egg_tray', 4, -hx + 0.6, 0.7, 2.6, at(0, 0, 0));
    this.stack('pav_tray', 2, -hx + 0.6, 0.7, 3.2, at(0, 0, 0));
    // Tube lights
    for (const [x, z] of [[-1.8, -2.6], [1.8, -2.6], [-1.5, 1.6], [1.5, 1.6]]) this.box(x, 3.37, z, 1.3, 0.06, 0.12, this.m.light);
  }

  // ---------------------------------------------------------------- clothes
  private clothes() {
    const { hx, hz } = this;
    this.shell(this.m.plank, this.m.pink);
    const glass = this.m.glass;
    // Left wall: two rails of shirts, face out.
    const lm = at(-hx + 0.15, 0, -0.5, Math.PI / 2);
    this.box(0, 1.6, 0, 6.2, 2.6, 0.05, this.m.white, false, lm);
    for (const [y, kind] of [[2.25, 'shirt_hanger'], [1.25, 'shirt_hanger']] as const) {
      this.rod(-3, 3, y, 0.3, 0.015, this.m.steel, lm);
      this.row(kind, lm.clone().multiply(at(0, y, 0.3)), 5.8);
    }
    this.physics.addStaticBox(this.o.x - hx + 0.45, 1.2, this.o.z - 0.5, 0.3, 1.2, 3.1);
    // Right wall: kurtas over dresses, then a shoe shelf, then a long mirror.
    const rm = at(hx - 0.15, 0, -1.5, -Math.PI / 2);
    this.box(0, 1.6, 0, 4.2, 2.6, 0.05, this.m.white, false, rm);
    for (const [y, kind] of [[2.35, 'kurta_hanger'], [1.2, 'dress_hanger']] as const) {
      this.rod(-2, 2, y, 0.3, 0.015, this.m.steel, rm);
      this.row(kind, rm.clone().multiply(at(0, y, 0.3)), 3.8);
    }
    this.physics.addStaticBox(this.o.x + hx - 0.45, 1.2, this.o.z - 1.5, 0.3, 1.2, 2.1);
    this.shelving(at(hx - 0.35, 0, 2.0, -Math.PI / 2), 1.8, 0.4, [
      ['shoe_pair', 'sandal_pair'], ['sandal_pair', 'shoe_pair'], ['shoe_pair', 'shoe_pair'], ['sandal_pair', 'sandal_pair'],
    ], [0.3, 0.75, 1.2, 1.65]);
    this.box(hx - 0.17, 1.25, 4.1, 0.03, 2.0, 0.8, this.m.mirror);
    this.box(hx - 0.16, 1.25, 4.1, 0.04, 2.1, 0.9, this.m.teak);
    // Back wall: pigeonholes of sarees over a white gaddi where the salesman unfolds them.
    this.shelving(at(-1.3, 0, -hz + 0.4), 5.2, 0.45, [
      ['saree_stack', 'saree_stack', 'saree_stack', 'saree_stack'],
      ['saree_stack', 'saree_stack', 'saree_stack', 'saree_stack'],
      ['saree_stack', 'saree_stack', 'saree_stack', 'saree_stack'],
      ['saree_stack', 'saree_stack', 'saree_stack', 'saree_stack'],
    ], [0.5, 1.0, 1.5, 2.0]);
    this.box(-1.3, 0.2, -hz + 1.35, 4.6, 0.4, 1.3, this.m.white, true);
    for (const x of [-3.2, -1.3, 0.6]) this.put(this.m.white, new THREE.CylinderGeometry(0.13, 0.13, 0.9, 12).rotateZ(Math.PI / 2), at(x, 0.53, -hz + 0.8));
    for (const [x, ry] of [[-2.2, 0.3], [-0.4, -0.2]] as const) this.unit('saree_stack', at(x, 0.4, -hz + 1.45, ry));
    this.unit('saree_stack', at(0.6, 0.4, -hz + 1.6, 0.1));
    // Cash counter at the back right, sarees on a rail behind it.
    this.box(3.3, 0.5, -3.3, 2.6, 1.0, 0.7, this.m.teak, true);
    this.box(3.3, 1.015, -3.3, 2.68, 0.03, 0.78, this.m.top);
    this.box(3.9, 1.09, -3.35, 0.4, 0.12, 0.3, this.m.wood);
    this.box(2.7, 1.04, -3.3, 0.5, 0.02, 0.35, this.m.white);
    this.rod(2.0, 4.6, 2.3, -hz + 0.35, 0.015, this.m.steel);
    this.row('saree_hanger', at(3.3, 2.3, -hz + 0.35), 2.5);
    // Tables of folded T-shirts and jeans.
    for (const [x, z, kind] of [[-1.4, -0.4, 'tshirt_folded'], [1.6, 0.9, 'jeans_folded']] as const) {
      this.box(x, 0.4, z, 1.7, 0.8, 1.05, this.m.teak, true);
      const h = goodsSize(kind).h;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
        this.stack(kind, Math.round(0.24 / h) + ((i + j) % 3), x - 0.6 + i * 0.4, 0.8, z - 0.22 + j * 0.46, at(0, 0, 0));
      }
    }
    // Trial rooms in the front-left corner, curtains half drawn.
    for (const z of [3.1, 4.3]) this.box(-hx + 1.1, 1.2, z, 2.0, 2.4, 0.06, this.m.white, true);
    this.box(-hx + 1.1, 2.42, 4.3, 2.0, 0.04, 2.4, this.m.white);
    for (const [z, w] of [[3.4, 0.55], [4.6, 0.55]]) this.box(-hx + 2.08, 1.15, z + w / 2, 0.04, 2.1, w, this.m.curtain);
    // Mannequins either side of the walk-in, turned to greet you.
    for (const [x, kind] of [[-2.0, 'mannequin_female'], [2.2, 'mannequin_male']] as const) {
      this.box(x, 0.05, hz - 1.0, 0.7, 0.1, 0.7, this.m.teak, true);
      this.unit(kind, at(x, 0.1, hz - 1.0, Math.atan2(-x, -2.5)));
    }
    // A glass display of folded stoles near the counter
    this.box(0.9, 0.45, -2.6, 1.2, 0.9, 0.55, glass, true);
    this.stack('tshirt_folded', 3, 0.7, 0.9, -2.6, at(0, 0, 0));
    // Downlights
    for (const x of [-3, 0, 3]) for (const z of [-3, 0, 3]) this.box(x, 3.37, z, 0.5, 0.04, 0.5, this.m.light);
  }
}
