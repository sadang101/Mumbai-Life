import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLAT_HALF, FLAT_ORIGIN } from '@ml/shared';
import type { Physics } from '../engine/Physics.ts';

/**
 * A 1BHK flat (PHASE5.md 5C): living room with windows onto the city (or the sea), a bedroom behind a
 * partition, an open kitchen counter and a bathroom. Empty apart from a mattress; furniture comes from
 * the build mode. Built off the map at FLAT_ORIGIN and shared by every listing for now.
 */
export class FlatInterior {
  readonly group = new THREE.Group();
  /** Placed furniture (build mode renders the current home's layout here, in flat-local metres). */
  readonly layout = new THREE.Group();
  private ceiling!: THREE.Mesh;
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private view: THREE.Mesh;
  private viewCtx: CanvasRenderingContext2D;
  private viewTex: THREE.CanvasTexture;
  readonly spots = {
    door: new THREE.Vector3(),
    bed: new THREE.Vector3(),
    stove: new THREE.Vector3(),
    shower: new THREE.Vector3(),
  };
  private mats = {
    floor: new THREE.MeshStandardMaterial({ color: 0xd9cdb8, roughness: 0.45 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xf5f1e8, roughness: 0.9 }),
    accent: new THREE.MeshStandardMaterial({ color: 0x9fb8ad, roughness: 0.9 }),
    tile: new THREE.MeshStandardMaterial({ color: 0xdfe8ec, roughness: 0.3 }),
    counter: new THREE.MeshStandardMaterial({ color: 0x3b3b3b, roughness: 0.25 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.6 }),
    mattress: new THREE.MeshStandardMaterial({ color: 0xe9e4f2, roughness: 0.95 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x6d6d6d, roughness: 0.4, metalness: 0.6 }),
    light: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e6, emissiveIntensity: 2 }),
  };

  constructor(physics: Physics) {
    const o = FLAT_ORIGIN, W = FLAT_HALF.x, D = FLAT_HALF.z;
    this.group.position.set(o.x, o.y, o.z);
    this.group.name = 'flat';
    const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: THREE.Material, collide = true) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      g.translate(x, y, z);
      let list = this.parts.get(mat);
      if (!list) this.parts.set(mat, (list = []));
      list.push(g);
      if (collide) physics.addStaticBox(o.x + x, o.y + y, o.z + z, sx / 2, sy / 2, sz / 2);
    };
    const H = 3;
    box(0, -0.2, 0, W * 2 + 1, 0.4, D * 2 + 1, this.mats.floor);
    // Back wall (windows) at z = -D: solid below 1 m and above 2.4 m, glass gaps between.
    box(0, 0.5, -D, W * 2, 1, 0.2, this.mats.wall);
    box(0, 2.7, -D, W * 2, 0.6, 0.2, this.mats.wall, false);
    for (const x of [-W, -2.2, 2.2, W]) box(x, 1.7, -D, 0.6, 1.4, 0.2, this.mats.wall, false);
    physics.addStaticBox(o.x, o.y + 1.7, o.z - D, W, 0.7, 0.1);
    // Side walls and the front wall with the entrance door at x = 4
    box(-W, H / 2, 0, 0.2, H, D * 2, this.mats.accent);
    box(W, H / 2, 0, 0.2, H, D * 2, this.mats.wall);
    box(-1, H / 2, D, W * 2 - 2.4, H, 0.2, this.mats.wall);
    box(W - 0.6, H / 2, D, 1.2, H, 0.2, this.mats.wall);
    box(4.2, 2.6, D, 1.2, 0.8, 0.2, this.mats.wall, false);
    // The front door itself. Solid: the flat is built far off the map, and the open gap let you walk
    // out into nothing.
    box(4.3, 1.1, D, 1.0, 2.2, 0.08, this.mats.wood);
    box(3.92, 1.05, D - 0.07, 0.04, 0.14, 0.05, this.mats.frame, false);
    // Bedroom partition (x = -1.5) with a doorway, and the bathroom (front-left corner)
    box(-1.5, H / 2, -2.4, 0.15, H, 4.2, this.mats.wall);
    box(-1.5, H / 2, 3.2, 0.15, H, 2.6, this.mats.wall);
    box(-3.8, H / 2, 1.6, 4.4, H, 0.15, this.mats.wall);
    box(-4.2, 0.01, 3.1, 3.4, 0.02, 2.6, this.mats.tile, false);
    box(-5.4, 1.2, 4.2, 0.6, 2.4, 0.4, this.mats.tile, false);
    // Kitchen counter along the right wall with a hob
    box(W - 0.45, 0.45, -1.2, 0.8, 0.9, 4, this.mats.wood);
    box(W - 0.45, 0.92, -1.2, 0.86, 0.05, 4.1, this.mats.counter, false);
    box(W - 0.45, 0.96, -2.4, 0.5, 0.02, 0.5, this.mats.frame, false);
    // Mattress in the bedroom
    box(-3.8, 0.12, -2.6, 2, 0.24, 1.6, this.mats.mattress, false);
    // Lights
    for (const [x, z] of [[2, 0], [-3.8, -1.5]]) box(x, H - 0.03, z, 0.8, 0.04, 0.8, this.mats.light, false);
    for (const [mat, geos] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.parts.clear();
    // The ceiling is its own mesh so build mode can lift it for the overhead view.
    this.ceiling = new THREE.Mesh(new THREE.BoxGeometry(W * 2 + 1, 0.2, D * 2 + 1), this.mats.wall);
    this.ceiling.position.set(0, H + 0.1, 0);
    this.group.add(this.ceiling, this.layout);
    const lamp = new THREE.PointLight(0xfff1dc, 14, 14, 1.5);
    lamp.position.set(0.5, 2.6, 0);
    this.group.add(lamp);
    // The view out of the windows: a painted backdrop a few metres outside.
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    this.viewCtx = c.getContext('2d')!;
    this.viewTex = new THREE.CanvasTexture(c);
    this.viewTex.colorSpace = THREE.SRGBColorSpace;
    this.view = new THREE.Mesh(new THREE.PlaneGeometry(20, 5), new THREE.MeshBasicMaterial({ map: this.viewTex }));
    this.view.position.set(0, 1.8, -D - 3);
    this.group.add(this.view);
    this.setView(false);
    this.spots.door.set(o.x + 4.2, o.y, o.z + D - 0.9);
    this.spots.bed.set(o.x - 3.8, o.y, o.z - 1.4);
    this.spots.stove.set(o.x + W - 1.3, o.y, o.z - 2.4);
    this.spots.shower.set(o.x - 4.4, o.y, o.z + 3.1);
    this.group.updateMatrixWorld(true);
  }

  setCeiling(on: boolean) {
    this.ceiling.visible = on;
  }

  /** City skyline or the Arabian Sea outside the windows. */
  setView(sea: boolean) {
    const ctx = this.viewCtx;
    const sky = ctx.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#7fb3d9');
    sky.addColorStop(1, '#e8dcc6');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1024, 256);
    if (sea) {
      ctx.fillStyle = '#4f7f99';
      ctx.fillRect(0, 150, 1024, 106);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      for (let i = 0; i < 40; i++) ctx.fillRect((i * 97) % 1024, 160 + ((i * 53) % 90), 30, 2);
    }
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let x = 0; x < 1024;) {
      const w = 30 + rnd() * 70, h = sea ? 20 + rnd() * 50 : 60 + rnd() * 150;
      ctx.fillStyle = `hsl(30, 8%, ${55 + rnd() * 20}%)`;
      ctx.fillRect(x, (sea ? 150 : 256) - h, w - 4, h);
      ctx.fillStyle = 'rgba(40,50,60,0.35)';
      for (let wy = (sea ? 150 : 256) - h + 6; wy < (sea ? 146 : 250); wy += 10) for (let wx = x + 4; wx < x + w - 8; wx += 9) ctx.fillRect(wx, wy, 4, 5);
      x += w;
    }
    this.viewTex.needsUpdate = true;
  }

  contains(p: THREE.Vector3) {
    return Math.abs(p.x - FLAT_ORIGIN.x) < FLAT_HALF.x + 1.5 && Math.abs(p.z - FLAT_ORIGIN.z) < FLAT_HALF.z + 1.5;
  }
}
