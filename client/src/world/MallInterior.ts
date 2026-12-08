import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BAY, CINEMA_HALF, CINEMA_ORIGIN, CINEMA_SEATS, LEVEL_Y, MALL_DOOR, MALL_HALF, MALL_ORIGIN, MALL_STORES, MALL_VOID, RAMPS, storeFront, type MallStore,
} from '@ml/shared';
import type { Physics } from '../engine/Physics.ts';
import { addGoods, fillShelf, goodsSize, type GoodsKind } from './goodsModels.ts';

interface Rect { x0: number; x1: number; z0: number; z1: number }

/** Removes `hole` from `r`, returning the (up to four) rectangles left. */
function subtract(r: Rect, hole: Rect): Rect[] {
  const x0 = Math.max(r.x0, hole.x0), x1 = Math.min(r.x1, hole.x1), z0 = Math.max(r.z0, hole.z0), z1 = Math.min(r.z1, hole.z1);
  if (x0 >= x1 || z0 >= z1) return [r];
  const out: Rect[] = [];
  if (r.z0 < z0) out.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: z0 });
  if (z1 < r.z1) out.push({ x0: r.x0, x1: r.x1, z0: z1, z1: r.z1 });
  if (r.x0 < x0) out.push({ x0: r.x0, x1: x0, z0, z1 });
  if (x1 < r.x1) out.push({ x0: x1, x1: r.x1, z0, z1 });
  return out;
}

const SIGN_COLS = 4, SIGN_W = 512, SIGN_H = 128;
const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
/** What each plain shop's wall shelves hold, bottom shelf first; kinds on one shelf share its width. */
const SHELF_STOCK: Partial<Record<string, GoodsKind[][]>> = {
  books: [['book_row'], ['book_row', 'toy_box'], ['book_row']],
  toys: [['toy_box'], ['toy_box', 'book_row'], ['toy_box']],
  accessories: [['handbag'], ['handbag', 'watch_tray'], ['headphones', 'handbag']],
  home: [['oil_tin', 'cream_jar'], ['cream_jar', 'water_bottle'], ['oil_tin', 'cream_jar']],
  sports: [['sandal_pair', 'water_bottle'], ['toy_box', 'water_bottle'], ['sandal_pair', 'soft_drink']],
  pets: [['atta_bag', 'toy_box'], ['atta_bag', 'oil_tin'], ['toy_box', 'water_bottle']],
};
const HANGERS = ['shirt_hanger', 'kurta_hanger', 'dress_hanger', 'saree_hanger'] as const;

/**
 * Phoenix Pallazo (PHASE5.md 5B): a three-level atrium hall with 36 brand stores and a six-counter food
 * court, walkable escalator ramps, glass railings and a skylight, plus the cinema screening room. Built
 * procedurally off the map at MALL_ORIGIN; geometry is merged per material and every sign shares one atlas,
 * so the whole mall is a few dozen draw calls.
 */
export class MallInterior {
  readonly group = new THREE.Group();
  readonly cinema = new THREE.Group();
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private screenCtx!: CanvasRenderingContext2D;
  private screenTex!: THREE.CanvasTexture;
  private t = 0;
  /** Frosted glass of the street doors, lit as if by daylight outside. */
  private frost = new THREE.MeshStandardMaterial({ color: 0xdfe9ee, emissive: 0xd6e8f2, emissiveIntensity: 0.6, roughness: 0.35 });
  private mats = {
    floor: new THREE.MeshStandardMaterial({ color: 0xe6dfd2, roughness: 0.22, metalness: 0.05 }),
    floor2: new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.3 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.85 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb8bdc2, roughness: 0.25, metalness: 0.9 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xcfe6ee, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.26 }),
    light: new THREE.MeshBasicMaterial({ color: 0xfff6e2 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x9a7653, roughness: 0.6 }),
    ramp: new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.6, metalness: 0.4 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xf1c40f, roughness: 0.5 }),
    screen: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    seat: new THREE.MeshStandardMaterial({ color: 0x8e1b2c, roughness: 0.9 }),
  };
  private colored = new Map<number, THREE.MeshStandardMaterial>();
  private signMat!: THREE.MeshBasicMaterial;

  constructor(private physics: Physics) {
    const o = MALL_ORIGIN;
    this.group.position.set(o.x, o.y, o.z);
    this.group.name = 'phoenix pallazo';
    this.buildShell();
    this.buildStores();
    this.flush(this.group);
    this.buildLights();
    this.buildCinema();
    this.group.updateMatrixWorld(true);
  }

  // ---------------------------------------------------------------- helpers
  private add(mat: THREE.Material, g: THREE.BufferGeometry) {
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
  }

  private color(c: number, rough = 0.7) {
    const key = c * 10 + Math.round(rough * 10);
    let m = this.colored.get(key);
    if (!m) this.colored.set(key, (m = new THREE.MeshStandardMaterial({ color: c, roughness: rough })));
    return m;
  }

  /** Axis-aligned box in hall-local metres, optionally solid. */
  private box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, mat: THREE.Material, solid = false, origin = MALL_ORIGIN, parts = this.add.bind(this)) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.translate(cx, cy, cz);
    parts(mat, g);
    if (solid) this.physics.addStaticBox(origin.x + cx, origin.y + cy, origin.z + cz, sx / 2, sy / 2, sz / 2);
  }

  private flush(group: THREE.Group) {
    for (const [mat, geos] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.receiveShadow = false;
      group.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.parts.clear();
  }

  // ---------------------------------------------------------------- shell, levels, ramps
  private buildShell() {
    const { x: HX, z: HZ } = MALL_HALF;
    const T = 0.4;
    const holes: Record<number, Rect[]> = {
      0: [],
      1: [{ x0: MALL_VOID.x0, x1: MALL_VOID.x1, z0: MALL_VOID.z0, z1: MALL_VOID.z1 }, { x0: -10.5, x1: 10, z0: 9.6, z1: 13.4 }],
      2: [{ x0: MALL_VOID.x0, x1: MALL_VOID.x1, z0: MALL_VOID.z0, z1: MALL_VOID.z1 }, { x0: -10, x1: 10.5, z0: -13.4, z1: -9.6 }],
    };
    for (const lv of [0, 1, 2] as const) {
      let rects: Rect[] = [{ x0: -HX, x1: HX, z0: -HZ, z1: HZ }];
      for (const h of holes[lv]) rects = rects.flatMap((r) => subtract(r, h));
      for (const r of rects) this.box((r.x0 + r.x1) / 2, LEVEL_Y[lv] - T / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0, T, r.z1 - r.z0, lv === 0 ? this.mats.floor : this.mats.floor2, true);
      // Glass railings round the atrium void on the upper levels
      if (lv > 0) {
        const V = MALL_VOID, y = LEVEL_Y[lv] + 0.55;
        this.box(0, y, V.z0, V.x1 - V.x0, 1.1, 0.06, this.mats.glass, true);
        this.box(0, y, V.z1, V.x1 - V.x0, 1.1, 0.06, this.mats.glass, true);
        this.box(V.x0, y, 0, 0.06, 1.1, V.z1 - V.z0, this.mats.glass, true);
        this.box(V.x1, y, 0, 0.06, 1.1, V.z1 - V.z0, this.mats.glass, true);
        this.box(0, LEVEL_Y[lv] + 1.12, V.z0, V.x1 - V.x0, 0.05, 0.1, this.mats.steel);
        this.box(0, LEVEL_Y[lv] + 1.12, V.z1, V.x1 - V.x0, 0.05, 0.1, this.mats.steel);
        this.box(V.x0, LEVEL_Y[lv] + 1.12, 0, 0.1, 0.05, V.z1 - V.z0, this.mats.steel);
        this.box(V.x1, LEVEL_Y[lv] + 1.12, 0, 0.1, 0.05, V.z1 - V.z0, this.mats.steel);
      }
    }
    // Outer walls to the roof, with the street door in the south wall at ground level
    const H = LEVEL_Y[2] + 5.5;
    this.box(0, H / 2, -HZ - 0.25, HX * 2 + 1, H, 0.5, this.mats.wall, true);
    this.box(-HX - 0.25, H / 2, 0, 0.5, H, HZ * 2, this.mats.wall, true);
    this.box(HX + 0.25, H / 2, 0, 0.5, H, HZ * 2, this.mats.wall, true);
    const door = 3.4;
    const side = (HX - door / 2);
    this.box(-HX + side / 2 - 0.0, H / 2, HZ + 0.25, side, H, 0.5, this.mats.wall, true);
    this.box(HX - side / 2, H / 2, HZ + 0.25, side, H, 0.5, this.mats.wall, true);
    this.box(0, 4.6 + (H - 4.6) / 2, HZ + 0.25, door, H - 4.6, 0.5, this.mats.wall, true);
    this.box(0, 4.6, HZ - 0.05, door + 0.6, 0.12, 0.4, this.mats.yellow);
    // Glass street doors (frosted, daylight behind). Solid, because the mall is built far off the map:
    // an open doorway showed the sea and let you walk out into nothing.
    this.box(0, 2.3, HZ + 0.3, door, 4.6, 0.12, this.frost, true);
    for (const x of [-door / 2, 0, door / 2]) this.box(x, 2.3, HZ + 0.2, 0.1, 4.6, 0.2, this.mats.steel);
    this.box(0, 2.7, HZ + 0.2, door, 0.1, 0.2, this.mats.steel);
    // Roof with a skylight over the atrium
    const roof: Rect[] = subtract({ x0: -HX, x1: HX, z0: -HZ, z1: HZ }, { x0: MALL_VOID.x0 - 1, x1: MALL_VOID.x1 + 1, z0: MALL_VOID.z0 - 1, z1: MALL_VOID.z1 + 1 });
    for (const r of roof) this.box((r.x0 + r.x1) / 2, H + 0.15, (r.z0 + r.z1) / 2, r.x1 - r.x0, 0.3, r.z1 - r.z0, this.mats.wall);
    this.box(0, H + 0.15, 0, MALL_VOID.x1 - MALL_VOID.x0 + 2, 0.1, MALL_VOID.z1 - MALL_VOID.z0 + 2, this.mats.glass);
    // Escalator ramps: real slopes with trimesh colliders, handrails and yellow edge strips
    for (const r of RAMPS) {
      const dx = r.x1 - r.x0, dy = r.y1 - r.y0, len = Math.hypot(dx, dy), wid = r.z1 - r.z0;
      const ang = Math.atan2(dy, dx);
      const m = new THREE.Matrix4().compose(new THREE.Vector3((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2 - 0.15, (r.z0 + r.z1) / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang), new THREE.Vector3(1, 1, 1));
      const surf = new THREE.BoxGeometry(len, 0.3, wid);
      surf.applyMatrix4(m);
      const pos = surf.attributes.position.array as Float32Array;
      const world = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) { world[i] = pos[i] + MALL_ORIGIN.x; world[i + 1] = pos[i + 1] + MALL_ORIGIN.y; world[i + 2] = pos[i + 2] + MALL_ORIGIN.z; }
      this.physics.addStaticMesh(world, new Uint32Array(surf.index!.array));
      this.add(this.mats.ramp, surf);
      for (const zs of [r.z0 + 0.06, r.z1 - 0.06]) {
        for (const [mat, h, th] of [[this.mats.glass, 0.9, 0.04], [this.mats.yellow, 0.02, 0.1]] as const) {
          const g = new THREE.BoxGeometry(len, h, th);
          g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2 + (mat === this.mats.glass ? 0.45 : 0.02), zs), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang), new THREE.Vector3(1, 1, 1)));
          this.add(mat, g);
        }
      }
      // Step ridges along the ramp
      for (let i = 0; i < Math.floor(len / 0.4); i++) {
        const f = (i + 0.5) / Math.floor(len / 0.4);
        const g = new THREE.BoxGeometry(0.04, 0.015, wid - 0.2);
        g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(r.x0 + dx * f, r.y0 + dy * f + 0.005, (r.z0 + r.z1) / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang), new THREE.Vector3(1, 1, 1)));
        this.add(this.mats.dark, g);
      }
    }
    // Door mat and a fountain-ish centrepiece on the ground floor
    this.box(MALL_DOOR.x, 0.02, MALL_DOOR.z - 1, 3, 0.04, 2.4, this.mats.dark);
    const fountain = new THREE.CylinderGeometry(3.2, 3.4, 0.5, 32);
    fountain.translate(0, 0.25, 0);
    this.add(this.mats.steel, fountain);
    const water = new THREE.CylinderGeometry(3.0, 3.0, 0.52, 32);
    water.translate(0, 0.26, 0);
    this.add(this.color(0x4fa6c7, 0.1), water);
    this.physics.addStaticBox(MALL_ORIGIN.x, MALL_ORIGIN.y + 0.25, MALL_ORIGIN.z, 3.2, 0.25, 3.2);
    const spout = new THREE.CylinderGeometry(0.15, 0.3, 3.5, 12);
    spout.translate(0, 2, 0);
    this.add(this.mats.glass, spout);
  }

  // ---------------------------------------------------------------- stores
  private storeAngle(s: MallStore) {
    return s.side === 'N' ? 0 : s.side === 'S' ? Math.PI : s.side === 'W' ? Math.PI / 2 : -Math.PI / 2;
  }

  /** Bay-local (lx across, lz toward the front) → hall-local metres. */
  private toHall(s: MallStore, lx: number, lz: number) {
    const a = this.storeAngle(s), c = Math.cos(a), sn = Math.sin(a);
    return { x: s.x + lx * c + lz * sn, z: s.z - lx * sn + lz * c };
  }

  private bayBox(s: MallStore, lx: number, ly: number, lz: number, w: number, h: number, d: number, mat: THREE.Material, solid = false) {
    const a = this.storeAngle(s);
    const p = this.toHall(s, lx, lz);
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateY(a);
    g.translate(p.x, LEVEL_Y[s.level] + ly, p.z);
    this.add(mat, g);
    if (solid) {
      const swap = Math.abs(Math.sin(a)) > 0.5;
      this.physics.addStaticBox(MALL_ORIGIN.x + p.x, MALL_ORIGIN.y + LEVEL_Y[s.level] + ly, MALL_ORIGIN.z + p.z, (swap ? d : w) / 2, h / 2, (swap ? w : d) / 2);
    }
  }

  // Goods from goodsModels.ts, placed in bay-local coordinates (lx across, lz toward the front, ly above the level floor).
  private goodsAt(s: MallStore, lx: number, ly: number, lz: number, yaw = 0) {
    const p = this.toHall(s, lx, lz);
    return new THREE.Matrix4().compose(new THREE.Vector3(p.x, LEVEL_Y[s.level] + ly, p.z), new THREE.Quaternion().setFromAxisAngle(UP, this.storeAngle(s) + yaw), ONE);
  }

  private put(s: MallStore, kind: GoodsKind, lx: number, ly: number, lz: number, yaw = 0, seed = 1) {
    addGoods((m, g) => this.add(m, g), kind, this.goodsAt(s, lx, ly, lz, yaw), seed);
  }

  private row(s: MallStore, kind: GoodsKind, lx: number, ly: number, lz: number, width: number, seed = 1) {
    fillShelf((m, g) => this.add(m, g), kind, this.goodsAt(s, lx, ly, lz), width, seed);
  }

  /** Wall shelves on the back panel: a wooden board per level, each stocked with its kinds side by side. */
  private wallShelves(s: MallStore, stock: GoodsKind[][], seed: number, ys = [0.5, 1.2, 1.9], cap = 8) {
    const W = BAY.w - 0.8, lz = -BAY.d / 2 + 0.3;
    for (const sx of [-W / 2, W / 2]) this.bayBox(s, sx, 1.2, lz, 0.05, 2.4, 0.4, this.mats.wood);
    stock.forEach((kinds, r) => {
      const ly = ys[r];
      this.bayBox(s, 0, ly, lz, W, 0.05, 0.4, this.mats.wood);
      const seg = W / kinds.length;
      kinds.forEach((k, j) => this.row(s, k, -W / 2 + seg * (j + 0.5), ly + 0.025, lz, Math.min(seg - 0.1, cap * goodsSize(k).w * 1.04), seed + r * 5 + j));
    });
  }

  private buildStores() {
    // One atlas for every sign
    const rows = Math.ceil(MALL_STORES.length / SIGN_COLS);
    const c = document.createElement('canvas');
    c.width = SIGN_COLS * SIGN_W;
    c.height = rows * SIGN_H;
    const ctx = c.getContext('2d')!;
    MALL_STORES.forEach((s, i) => {
      const x = (i % SIGN_COLS) * SIGN_W, y = Math.floor(i / SIGN_COLS) * SIGN_H;
      ctx.fillStyle = '#' + s.color.toString(16).padStart(6, '0');
      ctx.fillRect(x, y, SIGN_W, SIGN_H);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, y + SIGN_H - 26, SIGN_W, 26);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let size = 62;
      ctx.font = `800 ${size}px Inter, Arial, sans-serif`;
      while (ctx.measureText(s.name.toUpperCase()).width > SIGN_W - 40 && size > 24) ctx.font = `800 ${(size -= 4)}px Inter, Arial, sans-serif`;
      ctx.fillText(s.name.toUpperCase(), x + SIGN_W / 2, y + 52);
      ctx.font = '600 22px Inter, Arial, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(labelOf(s), x + SIGN_W / 2, y + SIGN_H - 13);
    });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.signMat = new THREE.MeshBasicMaterial({ map: tex });
    const signGeos: THREE.BufferGeometry[] = [];

    MALL_STORES.forEach((s, i) => {
      const { w, d } = BAY;
      const back = -d / 2, front = d / 2;
      const tint = s.cat === 'food' ? 0xd9c9a8 : 0xefe8dc;
      // Floor patch, back panel in the brand colour, side dividers, counter and shelving
      this.bayBox(s, 0, 0.01, 0, w - 0.1, 0.02, d, this.color(tint, 0.35));
      this.bayBox(s, 0, 1.6, back + 0.06, w - 0.1, 3.2, 0.1, this.color(s.color, 0.8));
      for (const sx of [-w / 2, w / 2]) this.bayBox(s, sx, 1.6, 0, 0.1, 3.2, d, this.mats.wall, true);
      this.bayBox(s, 0, 3.3, 0, w, 0.2, d, this.mats.wall);
      // Sign over the open front (a flat plane in the shared atlas)
      const sg = new THREE.PlaneGeometry(w - 0.3, 1.1);
      const uv = sg.attributes.uv as THREE.BufferAttribute;
      const col = i % SIGN_COLS, row = Math.floor(i / SIGN_COLS);
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / SIGN_COLS, 1 - (row + 1 - uv.getY(k)) / rows);
      const p = this.toHall(s, 0, front + 0.07);
      sg.rotateY(this.storeAngle(s));
      sg.translate(p.x, LEVEL_Y[s.level] + 3.75, p.z);
      signGeos.push(sg);
      this.bayBox(s, 0, 3.75, front, w, 1.2, 0.08, this.color(0x20242a, 0.6));
      // Counter and what's on it / behind it
      this.bayBox(s, 0, 0.5, front - 1.4, 2.6, 1.0, 0.7, this.mats.wood, true);
      this.bayBox(s, 0, 1.03, front - 1.4, 2.7, 0.06, 0.8, this.mats.steel);
      const accent = this.color(s.color, 0.6);
      switch (s.cat) {
        case 'fashion': {
          // Two clothes rails along the side walls, a folded-stock table, mannequins at the back corners
          const l = HANGERS[i % 4], r = HANGERS[(i + 2) % 4], mid = HANGERS[(i + 1) % 4];
          for (const sx of [-1, 1]) {
            this.bayBox(s, sx * 2.55, 1.75, -0.9, 0.04, 0.04, 2.9, this.mats.steel);
            for (const pz of [-2.3, 0.5]) this.bayBox(s, sx * 2.55, 0.875, pz, 0.04, 1.75, 0.04, this.mats.steel);
            for (let k = 0; k < 8; k++) this.put(s, k < 4 ? (sx < 0 ? l : r) : mid, sx * 2.55, 1.75, -2.2 + k * 0.25, 0, i * 31 + k + (sx > 0 ? 100 : 0));
          }
          this.bayBox(s, 0, 0.38, -0.9, 1.8, 0.76, 1.0, this.mats.wood, true);
          for (let k = 0; k < 4; k++) for (let q = 0; q < 2; q++) {
            for (let h = 0; h < 2; h++) this.put(s, k < 2 ? 'tshirt_folded' : 'jeans_folded', -0.66 + k * 0.44, 0.76 + h * (k < 2 ? 0.06 : 0.1), -0.9 - 0.25 + q * 0.5, 0, i * 17 + k * 3 + q + h);
          }
          this.put(s, i % 2 ? 'mannequin_male' : 'mannequin_female', i % 4 < 2 ? -1.55 : 1.55, 0, -1.9, i % 4 < 2 ? 0.3 : -0.3, i);
          break;
        }
        case 'shoes': {
          // Wall shelves of pairs (sandals higher up), and a try-on bench
          const W = w - 0.8, lz = back + 0.3;
          for (const sx of [-W / 2, W / 2]) this.bayBox(s, sx, 1.2, lz, 0.05, 2.4, 0.4, this.mats.wood);
          [0.5, 1.2, 1.9].forEach((ly, r) => {
            this.bayBox(s, 0, ly, lz, W, 0.05, 0.4, this.mats.wood);
            if (r === 1) for (const cx of [-1.3, 1.3]) this.row(s, 'shoe_pair', cx, ly + 0.025, lz, 1.5, i * 9 + (cx > 0 ? 1 : 0));
            else this.row(s, 'sandal_pair', 0, ly + 0.025, lz, 3.6, i * 9 + r);
          });
          this.bayBox(s, 0, 0.22, -0.7, 2.0, 0.44, 0.5, this.color(0x3a3d44, 0.7), true);
          this.put(s, 'shoe_pair', -0.4, 0.44, -0.7, 0.4, i);
          this.put(s, 'shoe_pair', 0.4, 0.44, -0.7, -0.4, i + 3);
          break;
        }
        case 'electronics':
          // TVs on the wall, laptop and phone tables, a phone and laptop on the counter
          for (let k = 0; k < 4; k++) for (const ly of [1.1, 1.75]) this.put(s, 'tv', -2.1 + k * 1.4, ly, back + 0.11, 0, i * 8 + k + (ly > 1.5 ? 4 : 0));
          for (const sx of [-1, 1]) this.bayBox(s, sx * 1.9, 0.4, -0.5, 1.4, 0.8, 0.8, this.color(0xdcd6ca, 0.5), true);
          for (let k = 0; k < 3; k++) this.put(s, 'laptop', -2.3 + k * 0.4, 0.8, -0.35, 0, i + k);
          for (const x of [-2.2, -1.6]) this.put(s, 'headphones', x, 0.8, -0.72, 0, i);
          for (let k = 0; k < 6; k++) this.put(s, 'phone_display', 1.35 + k * 0.2, 0.8, -0.4, 0, i + k);
          for (const x of [1.6, 2.2]) this.put(s, 'headphones', x, 0.8, -0.72, 0, i + 2);
          this.put(s, 'laptop', -0.6, 1.06, front - 1.4, 0, i);
          for (let k = 0; k < 3; k++) this.put(s, 'phone_display', 0.2 + k * 0.2, 1.06, front - 1.4, 0, i + k);
          break;
        case 'jewellery':
          this.bayBox(s, 0, 0.55, back + 1.2, 3.4, 1.1, 0.8, this.mats.glass, true);
          this.bayBox(s, 0, 0.2, back + 1.2, 3.3, 0.35, 0.75, this.color(0x5c3a24, 0.5));
          this.bayBox(s, 0, 0.62, back + 1.2, 3.2, 0.02, 0.7, this.color(0xe6c35c, 0.2));
          for (let k = 0; k < 5; k++) this.put(s, k === 1 || k === 3 ? 'bangle_stack' : 'necklace_set', -1.2 + k * 0.6, 0.63, back + 1.0, 0, i + k);
          for (let k = 0; k < 3; k++) this.put(s, k === 1 ? 'watch_tray' : 'ring_tray', -1 + k * 1, 0.63, back + 1.4, 0, i + k);
          break;
        case 'beauty':
          if (s.service === 'salon') {
            for (const sx of [-1.3, 1.3]) {
              this.bayBox(s, sx, 0.4, back + 1.2, 0.7, 0.8, 0.7, this.color(0x20242a, 0.4));
              this.bayBox(s, sx, 1.4, back + 0.2, 0.9, 1.4, 0.05, this.color(0xcfe3ea, 0.05));
            }
          } else {
            this.wallShelves(s, [['cream_jar', 'perfume_bottle'], ['perfume_bottle', 'lipstick_stand'], ['lipstick_stand', 'cream_jar']], i * 13, [0.7, 1.3, 1.9], 6);
            for (let k = 0; k < 4; k++) this.put(s, k % 2 ? 'lipstick_stand' : 'perfume_bottle', -0.7 + k * 0.45, 1.06, front - 1.4, 0, i + k);
          }
          break;
        case 'food':
          this.bayBox(s, 0, 2.7, back + 0.2, w - 0.6, 0.9, 0.06, this.color(0x1b1b1b, 0.5)); // menu board
          this.bayBox(s, 0, 2.7, back + 0.24, w - 0.8, 0.7, 0.01, accent);
          this.bayBox(s, 0, 0.3, back + 1.0, 3.6, 0.6, 0.9, this.mats.steel);
          break;
        default:
          this.wallShelves(s, SHELF_STOCK[s.cat] ?? SHELF_STOCK.home!, i * 11);
          if (s.cat === 'accessories') for (let k = 0; k < 2; k++) this.put(s, 'watch_tray', -0.4 + k * 0.8, 1.06, front - 1.4, 0, i + k);
      }
      // Light strip
      this.bayBox(s, 0, 3.14, 0, w - 1.2, 0.04, 0.3, this.mats.light);
    });
    // Food-court tables in the middle of the level-2 south strip
    for (let k = 0; k < 6; k++) {
      const x = -12.5 + k * 5, z = 3 + (k % 2) * 3.2;
      this.box(x, LEVEL_Y[2] + 0.72, MALL_HALF.z - 9 + z - 3, 1.1, 0.05, 1.1, this.color(0xd9d2c4, 0.4));
      this.box(x, LEVEL_Y[2] + 0.36, MALL_HALF.z - 9 + z - 3, 0.1, 0.72, 0.1, this.mats.steel);
      for (const [dx, dz] of [[-0.8, 0], [0.8, 0], [0, -0.8], [0, 0.8]]) this.box(x + dx, LEVEL_Y[2] + 0.22, MALL_HALF.z - 9 + z - 3 + dz, 0.4, 0.44, 0.4, this.color([0xc2563a, 0x3a6ea8, 0xd9a21b][k % 3], 0.8));
    }
    // Cinema entrance hall: doors on level 2, west wall
    this.box(-MALL_HALF.x + 0.4, LEVEL_Y[2] + 1.6, 0, 0.3, 3.2, 8, this.color(0x1a1a2e, 0.5));
    this.box(-MALL_HALF.x + 0.6, LEVEL_Y[2] + 3.4, 0, 0.1, 0.9, 6, this.color(0xe0a82e, 0.5), false);
    const g = mergeGeometries(signGeos);
    this.group.add(new THREE.Mesh(g, this.signMat));
  }

  private buildLights() {
    // A few big soft lights instead of one per store: the strips and signs carry the look.
    for (const [lv, intensity] of [[0, 45], [1, 35], [2, 35]] as const) {
      for (const x of [-14, 14]) {
        const l = new THREE.PointLight(0xfff1dc, intensity, 34, 1.4);
        l.position.set(x, LEVEL_Y[lv] + 4, 0);
        this.group.add(l);
      }
    }
  }

  // ---------------------------------------------------------------- cinema
  private buildCinema() {
    const o = CINEMA_ORIGIN, W = CINEMA_HALF.x, D = CINEMA_HALF.z;
    this.cinema.position.set(o.x, o.y, o.z);
    this.cinema.name = 'pallazo cinemas';
    const add = (mat: THREE.Material, g: THREE.BufferGeometry) => this.add(mat, g);
    const b = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, mat: THREE.Material, solid = true) => this.box(cx, cy, cz, sx, sy, sz, mat, solid, o, add);
    const wallMat = this.color(0x1a1420, 0.95);
    b(0, -0.2, 0, W * 2 + 1, 0.4, D * 2 + 1, this.color(0x3a1c24, 0.95));
    b(0, 4.1, 0, W * 2 + 1, 0.2, D * 2 + 1, wallMat, false);
    b(0, 2, -D, W * 2, 4, 0.4, wallMat);
    b(-W, 2, 0, 0.4, 4, D * 2, wallMat);
    b(W, 2, 0, 0.4, 4, D * 2, wallMat);
    b(0, 2, D, W * 2, 4, 0.4, wallMat);
    // Raked seating: two rows on small risers
    for (const [i, s] of CINEMA_SEATS.entries()) {
      const row = i < 6 ? 0 : 1;
      b(s.x, 0.25 + row * 0.2, s.z + 0.2, 1.0, 0.5, 0.5, this.mats.seat, false);
      b(s.x, 0.75 + row * 0.2, s.z + 0.45, 1.0, 0.7, 0.12, this.mats.seat, false);
    }
    b(0, 0.15, 1.8, W * 1.4, 0.3, 2.8, this.color(0x2a1a20, 0.9), false);
    // The screen: an animated canvas
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    this.screenCtx = c.getContext('2d')!;
    this.screenTex = new THREE.CanvasTexture(c);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.mats.screen.map = this.screenTex;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(11, 5), this.mats.screen);
    screen.position.set(0, 2.5, -D + 0.25);
    this.cinema.add(screen);
    this.flush(this.cinema);
    const lamp = new THREE.PointLight(0xffd9a8, 8, 16, 1.6);
    lamp.position.set(0, 3.6, 2);
    this.cinema.add(lamp);
    this.drawScreen(0, false);
    this.cinema.updateMatrixWorld(true);
  }

  /** Redraws the screen: a looping procedural "film" while playing, the title card otherwise. */
  drawScreen(dt: number, playing: boolean) {
    this.t += dt;
    const ctx = this.screenCtx;
    if (!ctx) return;
    if (!playing) {
      ctx.fillStyle = '#10131c';
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = '#f5d98a';
      ctx.textAlign = 'center';
      ctx.font = '700 38px Georgia, serif';
      ctx.fillText('PALLAZO CINEMAS', 256, 110);
      ctx.font = '500 20px Inter, Arial, sans-serif';
      ctx.fillStyle = '#c9c2b0';
      ctx.fillText('Now showing: "Monsoon Express"', 256, 150);
    } else {
      const t = this.t;
      const g = ctx.createLinearGradient(0, 0, 512, 256);
      g.addColorStop(0, `hsl(${(t * 12) % 360}, 55%, 28%)`);
      g.addColorStop(1, `hsl(${(t * 12 + 90) % 360}, 60%, 40%)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 512, 256);
      // A train sliding through rain
      ctx.fillStyle = 'rgba(15,15,25,0.85)';
      const tx = ((t * 120) % 760) - 120;
      for (let k = 0; k < 4; k++) ctx.fillRect(tx - k * 130, 150, 120, 50);
      ctx.fillStyle = 'rgba(255,230,160,0.8)';
      for (let k = 0; k < 4; k++) for (let w = 0; w < 4; w++) ctx.fillRect(tx - k * 130 + 10 + w * 28, 162, 16, 14);
      ctx.strokeStyle = 'rgba(210,225,240,0.55)';
      ctx.lineWidth = 1;
      for (let k = 0; k < 90; k++) {
        const x = (k * 53 + t * 260) % 512, y = (k * 97 + t * 480) % 256;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 5, y + 14);
        ctx.stroke();
      }
    }
    this.screenTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- queries
  contains(p: THREE.Vector3) {
    return Math.abs(p.x - MALL_ORIGIN.x) < MALL_HALF.x + 3 && Math.abs(p.z - MALL_ORIGIN.z) < MALL_HALF.z + 3;
  }

  containsCinema(p: THREE.Vector3) {
    return Math.abs(p.x - CINEMA_ORIGIN.x) < CINEMA_HALF.x + 2 && Math.abs(p.z - CINEMA_ORIGIN.z) < CINEMA_HALF.z + 2;
  }

  /** World position of a store's front (where you stand to shop). */
  front(s: MallStore, out = new THREE.Vector3()) {
    const f = storeFront(s);
    return out.set(MALL_ORIGIN.x + f.x, MALL_ORIGIN.y + LEVEL_Y[s.level], MALL_ORIGIN.z + f.z);
  }

  /** Just inside the street door. */
  doorSpot(out = new THREE.Vector3()) {
    return out.set(MALL_ORIGIN.x + MALL_DOOR.x, MALL_ORIGIN.y, MALL_ORIGIN.z + MALL_DOOR.z - 2.2);
  }
}

function labelOf(s: MallStore) {
  const names: Record<string, string> = {
    fashion: 'Fashion', shoes: 'Footwear', accessories: 'Accessories', jewellery: 'Jewellery', electronics: 'Electronics', home: 'Home & living',
    beauty: s.service === 'salon' ? 'Salon & makeovers' : 'Beauty', books: 'Books', toys: 'Toys', sports: 'Sports & fitness', pets: 'Pets & supplies', food: 'Food court',
  };
  return names[s.cat] ?? s.cat;
}
