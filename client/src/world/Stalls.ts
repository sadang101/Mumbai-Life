import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Physics } from '../engine/Physics.ts';
import { NPC_STAND_OFFSET, type Place, type ShopPlace } from '../game/PlacesData.ts';

/**
 * Street furniture the story needs to be visible: vendor stalls (Fatima's cart, Chotu's chai stand and
 * one for every street-food seller in the city) and the entrance of Shanti Niwas.
 *
 * Cost: a stall is one shared vertex-coloured mesh, one name board and one glow sprite (3 draw calls),
 * built when you come near and removed when you leave. Nothing here runs per frame.
 */
export interface StallSpec {
  /** Place id the vendor stands at (the stall is built beside it). */
  place: string;
  /** Place id of the customer side, so the cart faces them (optional; otherwise it faces the road). */
  facing?: string;
  title: string;
  sub: string;
  /** Umbrella colour. */
  color: number;
}

/** Vendors from the story who work from a stall. */
export const STALLS: StallSpec[] = [
  { place: 'fatima_stall', facing: 'fatima_stall_side', title: 'FATIMA CHAI', sub: 'kheema pav · bun maska · cutting', color: 0xd94f2b },
  { place: 'chotu_spot', title: 'CHOTU CHAI', sub: 'cutting ₹10 · bun maska', color: 0x2e8b57 },
];

/** Street sellers from the map (places.json shops) that get a cart: kind → board text and umbrella colour. */
const SHOP_STALLS: Record<string, { title: string; sub: string; color: number }> = {
  vada_pav_stall: { title: 'VADA PAV', sub: 'garam · ₹20', color: 0xd94f2b },
  chai_stall: { title: 'CHAI', sub: 'cutting · bun maska', color: 0x2e8b57 },
  chaat_stall: { title: 'CHAAT', sub: 'pani puri · bhel · sev puri', color: 0xd4a017 },
};
/** How many street stalls exist at once, how near they appear and how far they are removed (metres). */
const SHOP_STALL_MAX = 14, SHOP_STALL_NEAR = 150, SHOP_STALL_FAR = 210;

function boardTexture(title: string, sub: string) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 128;
  const x = cv.getContext('2d')!;
  x.fillStyle = '#1d3b5e';
  x.fillRect(0, 0, 512, 128);
  x.strokeStyle = '#f2c14e';
  x.lineWidth = 6;
  x.strokeRect(8, 8, 496, 112);
  x.fillStyle = '#ffd166';
  x.font = 'bold 54px sans-serif';
  x.textAlign = 'center';
  x.fillText(title, 256, 66);
  x.fillStyle = '#fff3d6';
  x.font = '24px sans-serif';
  x.fillText(sub, 256, 104);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let haloTex: THREE.Texture | null = null;
function halo() {
  if (haloTex) return haloTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const x = cv.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,214,140,0.9)');
  g.addColorStop(0.35, 'rgba(255,170,70,0.35)');
  g.addColorStop(1, 'rgba(255,150,40,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return (haloTex = new THREE.CanvasTexture(cv));
}

/** A part with one flat colour baked into its vertices, moved into place. */
function part(geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rot?: [number, number, number]) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (rot) g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < g.attributes.position.count; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

const cartGeos = new Map<number, THREE.BufferGeometry>();
/** The whole handcart as one vertex-coloured geometry (cached per umbrella colour): body, top, wheels, umbrella, tawa, kettle. */
function cartGeometry(umbrella: number) {
  const hit = cartGeos.get(umbrella);
  if (hit) return hit;
  const WOOD = 0x8a5a36, BLUE = 0x2e5d87, STEEL = 0xb8bcc2, DARK = 0x222426, RUBBER = 0x1a1a1a;
  const parts: THREE.BufferGeometry[] = [
    part(new THREE.BoxGeometry(1.7, 0.5, 0.8), BLUE, 0, 0.62, 0),
    part(new THREE.BoxGeometry(1.84, 0.07, 0.94), WOOD, 0, 0.9, 0),
    part(new THREE.CylinderGeometry(0.34, 0.34, 0.07, 16), RUBBER, -0.88, 0.34, -0.05, [0, 0, Math.PI / 2]),
    part(new THREE.CylinderGeometry(0.34, 0.34, 0.07, 16), RUBBER, 0.88, 0.34, -0.05, [0, 0, Math.PI / 2]),
    part(new THREE.BoxGeometry(0.06, 0.34, 0.06), WOOD, -0.6, 0.17, 0.3),
    part(new THREE.BoxGeometry(0.06, 0.34, 0.06), WOOD, 0.6, 0.17, 0.3),
    part(new THREE.CylinderGeometry(0.03, 0.03, 2.0, 8), STEEL, -0.55, 1.95, -0.2),
    // Tawa with a handle, a kettle with a lid and spout, a stack of glasses.
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.035, 18), DARK, 0.5, 0.955, 0),
    part(new THREE.BoxGeometry(0.32, 0.03, 0.05), DARK, 0.88, 0.96, 0),
    part(new THREE.CylinderGeometry(0.11, 0.13, 0.24, 12), STEEL, -0.5, 1.06, 0.15),
    part(new THREE.SphereGeometry(0.09, 10, 6).scale(1, 0.5, 1), STEEL, -0.5, 1.2, 0.15),
    part(new THREE.CylinderGeometry(0.02, 0.035, 0.2, 8), STEEL, -0.36, 1.12, 0.15, [0, 0, -0.9]),
    part(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 8), 0xdfe6ea, 0.05, 0.98, 0.3),
    part(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 8), 0xdfe6ea, 0.14, 0.98, 0.3),
    part(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 8), 0xdfe6ea, 0.095, 0.98, 0.22),
    part(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 4), STEEL, -0.55, 1.78, 0.05, [0.7, 0, 0]),
  ];
  // Umbrella canopy, striped: alternate triangles in the stall's colour and cream.
  const cone = new THREE.ConeGeometry(1.35, 0.5, 16, 1, true).toNonIndexed();
  cone.translate(-0.55, 2.78, -0.2);
  const col = new Float32Array(cone.attributes.position.count * 3);
  const c1 = new THREE.Color(umbrella), c2 = new THREE.Color(0xf4efe4);
  for (let tri = 0; tri < cone.attributes.position.count / 3; tri++) {
    const c = tri % 2 ? c2 : c1;
    for (let v = 0; v < 3; v++) col.set([c.r, c.g, c.b], (tri * 3 + v) * 3);
  }
  cone.setAttribute('color', new THREE.BufferAttribute(col, 3));
  cone.deleteAttribute('uv');
  parts.push(cone);
  const geo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  cartGeos.set(umbrella, geo);
  return geo;
}

let cartMat: THREE.MeshStandardMaterial | null = null, bulbMat: THREE.MeshBasicMaterial | null = null;
const boardMats = new Map<string, THREE.MeshStandardMaterial>();
const BOARD_GEO = new THREE.PlaneGeometry(1.5, 0.375);
const BULB_GEO = new THREE.SphereGeometry(0.055, 10, 8);

/** A handcart stall: 3 draw calls plus a small bulb. Board on the +z side. */
export function buildStall(spec: { title: string; sub: string; color: number }) {
  const g = new THREE.Group();
  cartMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  const cart = new THREE.Mesh(cartGeometry(spec.color), cartMat);
  cart.castShadow = cart.receiveShadow = true;
  const key = `${spec.title}|${spec.sub}`;
  let bm = boardMats.get(key);
  if (!bm) boardMats.set(key, (bm = new THREE.MeshStandardMaterial({ map: boardTexture(spec.title, spec.sub), roughness: 0.7 })));
  const board = new THREE.Mesh(BOARD_GEO, bm);
  board.position.set(0, 0.64, 0.405);
  // The bulb: unlit material and a static halo sprite (no real light).
  bulbMat ??= new THREE.MeshBasicMaterial({ color: 0xffd48a });
  const bulb = new THREE.Mesh(BULB_GEO, bulbMat);
  bulb.position.set(-0.55, 1.68, 0.3);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.95 }));
  sp.position.copy(bulb.position);
  sp.scale.setScalar(1.9);
  g.add(cart, board, bulb, sp);
  return g;
}

function nameBoard(lines: [string, string]) {
  const cv = document.createElement('canvas');
  cv.width = 768;
  cv.height = 192;
  const x = cv.getContext('2d')!;
  x.fillStyle = '#14407a';
  x.fillRect(0, 0, 768, 192);
  x.strokeStyle = '#f4f1e6';
  x.lineWidth = 8;
  x.strokeRect(10, 10, 748, 172);
  x.fillStyle = '#f4f1e6';
  x.textAlign = 'center';
  x.font = 'bold 76px sans-serif';
  x.fillText(lines[0], 384, 96);
  x.font = '34px sans-serif';
  x.fillText(lines[1], 384, 152);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * The entrance of Shanti Niwas, hung on the wall the map says the door is on: a recessed green double
 * door in a stone surround, a step, the enamel name board, a tube light, letter boxes and Kaka's bench.
 * Local axes: +z points out of the wall into the street, origin on the wall at ground level.
 */
function buildChawlDoor() {
  const g = new THREE.Group();
  g.name = 'chawl door';
  const STONE = 0xcfc6b4, GREEN = 0x1f5a4a, GREEN_D = 0x163f34, BRASS = 0xc8a24a, GREY = 0x8d9296, WOODC = 0x7a4f2e, DARKC = 0x15181a;
  const parts: THREE.BufferGeometry[] = [
    // The dark opening behind the doors, then the two leaves standing a little open.
    part(new THREE.BoxGeometry(1.9, 2.5, 0.06), DARKC, 0, 1.25, 0.05),
    part(new THREE.BoxGeometry(0.92, 2.42, 0.06), GREEN, -0.5, 1.23, 0.12, [0, 0.16, 0]),
    part(new THREE.BoxGeometry(0.92, 2.42, 0.06), GREEN, 0.5, 1.23, 0.12, [0, -0.16, 0]),
    // Panels and handles on the leaves.
    part(new THREE.BoxGeometry(0.6, 0.8, 0.03), GREEN_D, -0.5, 1.75, 0.18, [0, 0.16, 0]),
    part(new THREE.BoxGeometry(0.6, 0.8, 0.03), GREEN_D, 0.5, 1.75, 0.18, [0, -0.16, 0]),
    part(new THREE.BoxGeometry(0.6, 0.9, 0.03), GREEN_D, -0.5, 0.7, 0.18, [0, 0.16, 0]),
    part(new THREE.BoxGeometry(0.6, 0.9, 0.03), GREEN_D, 0.5, 0.7, 0.18, [0, -0.16, 0]),
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 8), BRASS, -0.14, 1.2, 0.24),
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 8), BRASS, 0.14, 1.2, 0.24),
    // Stone surround and the step.
    part(new THREE.BoxGeometry(0.26, 2.75, 0.3), STONE, -1.1, 1.375, 0.13),
    part(new THREE.BoxGeometry(0.26, 2.75, 0.3), STONE, 1.1, 1.375, 0.13),
    part(new THREE.BoxGeometry(2.6, 0.3, 0.36), STONE, 0, 2.7, 0.15),
    part(new THREE.BoxGeometry(2.8, 0.16, 0.9), STONE, 0, 0.08, 0.45),
    // Letter boxes on the wall, and the bench where Kaka sits out the afternoon.
    ...[0, 1, 2, 3, 4, 5].map((i) => part(new THREE.BoxGeometry(0.26, 0.2, 0.1), GREY, -2.0 - (i % 3) * 0.3, 1.5 - Math.floor(i / 3) * 0.26, 0.07)),
    part(new THREE.BoxGeometry(1.5, 0.07, 0.4), WOODC, 2.6, 0.46, 0.34),
    part(new THREE.BoxGeometry(0.07, 0.46, 0.36), WOODC, 1.95, 0.23, 0.34),
    part(new THREE.BoxGeometry(0.07, 0.46, 0.36), WOODC, 3.25, 0.23, 0.34),
    // Tube light fitting above the board.
    part(new THREE.BoxGeometry(1.3, 0.05, 0.08), GREY, 0, 3.72, 0.16),
  ];
  const geo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  body.castShadow = body.receiveShadow = true;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshStandardMaterial({ map: nameBoard(['SHANTI NIWAS', 'शांती निवास · 1957']), roughness: 0.5 }));
  board.position.set(0, 3.3, 0.2);
  const tube = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: 0xf2f6ff }));
  tube.position.set(0, 3.67, 0.2);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(), color: 0xdfe8ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5 }));
  sp.position.set(0, 3.6, 0.5);
  sp.scale.set(3.2, 1.6, 1);
  g.add(body, board, tube, sp);
  return g;
}

interface Roads {
  nearest(x: number, z: number, maxDist?: number): { x: number; z: number; dist: number } | null;
}

interface Built {
  group: THREE.Group;
  body: unknown;
  x: number;
  z: number;
}

export class Stalls {
  private built = new Set<string>();
  private shopStalls = new Map<string, Built>();
  private scanIn = 0;

  constructor(
    private scene: THREE.Scene,
    private physics: Physics,
    private place: (id: string) => THREE.Vector3 | null,
    private groundAt: (x: number, z: number, fromY?: number) => number,
    /** Optional: the map's places (for the chawl door), street sellers, and roads (so carts face the street). */
    private world: { places?: () => Record<string, Place>; shops?: () => ShopPlace[]; roads?: () => Roads | null | undefined } = {},
  ) {}

  /** Unit vector from (x,z) towards the nearest road, or a default when there is none nearby. */
  private toRoad(x: number, z: number): [number, number] {
    const n = this.world.roads?.()?.nearest(x, z, 40);
    if (!n || n.dist < 0.05) return [0.86, 0.51];
    return [(n.x - x) / n.dist, (n.z - z) / n.dist];
  }

  private placeCart(spec: { title: string; sub: string; color: number }, x: number, z: number, faceX: number, faceZ: number, fromY: number): Built {
    const y = this.groundAt(x, z, fromY);
    const g = buildStall(spec);
    g.position.set(x, y, z);
    g.rotation.y = Math.atan2(faceX, faceZ);
    this.scene.add(g);
    // The collider is turned with the cart (an axis-aligned box big enough for a turned cart also covered the vendor).
    const body = this.physics.addStaticBox(x, y + 0.6, z, 0.92, 0.6, 0.47, g.rotation.y);
    return { group: g, body, x, z };
  }

  update(player: THREE.Vector3) {
    // ---- story stalls: built once
    for (const s of STALLS) {
      if (this.built.has(s.place)) continue;
      const p = this.place(s.place);
      if (!p || Math.hypot(p.x - player.x, p.z - player.z) > 260) continue;
      this.built.add(s.place);
      // Where the vendor really stands (StoryDirector offsets NPCs from their place).
      const vx = p.x + NPC_STAND_OFFSET.x, vz = p.z + NPC_STAND_OFFSET.z;
      const toward = s.facing ? this.place(s.facing) : null;
      let dx: number, dz: number;
      if (toward && Math.hypot(toward.x - vx, toward.z - vz) >= 0.8) {
        dx = toward.x - vx;
        dz = toward.z - vz;
      } else [dx, dz] = this.toRoad(vx, vz);
      const d = Math.hypot(dx, dz) || 1;
      // The cart stands between the vendor and the customers, its name board facing them.
      this.placeCart(s, vx + (dx / d) * 1.2, vz + (dz / d) * 1.2, dx, dz, p.y + 1.5);
    }

    // ---- the entrance of Shanti Niwas: built once
    if (!this.built.has('chawl_door')) {
      const gate = this.world.places?.().chawl_gate;
      if (gate?.door && Math.hypot(gate.x - player.x, gate.z - player.z) < 260) {
        this.built.add('chawl_door');
        const w = gate.door;
        const g = buildChawlDoor();
        // Ground height a little out from the wall (the wall itself is a collider).
        const y = this.groundAt(w.x + w.nx * 0.8, w.z + w.nz * 0.8, 1.5);
        g.position.set(w.x, Math.max(0, y - 0.02), w.z);
        g.rotation.y = Math.atan2(w.nx, w.nz);
        this.scene.add(g);
      }
    }

    // ---- street sellers: the nearest few get a cart, far ones are removed (checked about once a second)
    if (--this.scanIn > 0) return;
    this.scanIn = 60;
    const shops = this.world.shops?.();
    if (!shops) return;
    for (const [id, b] of this.shopStalls) {
      if (Math.hypot(b.x - player.x, b.z - player.z) <= SHOP_STALL_FAR) continue;
      this.scene.remove(b.group);
      this.physics.remove(b.body as never);
      this.shopStalls.delete(id);
    }
    const near: { s: ShopPlace; d: number }[] = [];
    for (const s of shops) {
      if (!SHOP_STALLS[s.kind] || this.shopStalls.has(s.id)) continue;
      const d = Math.hypot(s.x - player.x, s.z - player.z);
      if (d < SHOP_STALL_NEAR) near.push({ s, d });
    }
    near.sort((a, b) => a.d - b.d);
    for (const { s } of near) {
      if (this.shopStalls.size >= SHOP_STALL_MAX) break;
      // The seller's spot is on the footpath by the kerb. The cart goes on the wall side of it, board to the street.
      const [rx, rz] = this.toRoad(s.x, s.z);
      const x = s.x - rx * 1.0, z = s.z - rz * 1.0;
      // Skip a spot the ground probe can't make sense of (inside a wall, on a roof).
      const y = this.groundAt(x, z, 1.5);
      if (y > 1.2) continue;
      this.shopStalls.set(s.id, this.placeCart(SHOP_STALLS[s.kind], x, z, rx, rz, 1.5));
    }
  }
}
