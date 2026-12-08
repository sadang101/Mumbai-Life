import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Physics } from '../engine/Physics.ts';
import { box, cylinder, ribs, type Solid } from './DockYard.ts';

/**
 * Sets for story chapters that the map has no place for (Act 4, second half):
 *  - the Gateway Palace's sea deck, where the Black File holds its gala (ch. 39): a wooden deck on
 *    piles over the water, a shamiana with fairy lights, a stage and backdrop, tables and a bar;
 *  - Bhau's "office", which is really the pavement outside it (ch. 43): a tarpaulin, a carrom board,
 *    and a folding table with a cash-counting machine and a red diary.
 * Each is one merged mesh plus a board or two, solid to walk on or into, built when you come near.
 */
interface Roads { nearest(x: number, z: number, max?: number): { x: number; z: number; dist: number } | null }

const mat = () => new THREE.MeshStandardMaterial({ map: ribs(), vertexColors: true, roughness: 0.82, metalness: 0.05 });

function board(w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void) {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = Math.round((1024 * h) / w);
  draw(cv.getContext('2d')!, cv.width, cv.height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
}

/** Puts a set built in its own frame into the world, turned by `yaw`, with its solids. */
function place(scene: THREE.Scene, physics: Physics, group: THREE.Group, solids: Solid[], x: number, y: number, z: number, yaw: number) {
  group.position.set(x, y, z);
  group.rotation.y = yaw;
  scene.add(group);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  for (const s of solids) physics.addStaticBox(x + s.x * cos + s.z * sin, y + s.y, z - s.x * sin + s.z * cos, s.hx, s.hy, s.hz, yaw);
}

// ------------------------------------------------------------------------------------------ the sea deck
const DW = 28, DD = 20; // deck: across, and from the land side (+z) out to sea (-z)
const APRON = 3.5; // the entry ramp back over the promenade
const CREAM = 0xf2e8d0, MAROON = 0x7a1f2b, GOLD = 0xc9a24a, WOOD = 0x8a6a45, DARK = 0x2a2420;

function buildDeck(): { group: THREE.Group; solids: Solid[] } {
  const parts: THREE.BufferGeometry[] = [];
  const solids: Solid[] = [];
  const solid = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => solids.push({ x, y, z, hx, hy, hz });
  // Floor (its top is the set's zero), the apron that reaches back over the shore, and the piles.
  parts.push(box(DW, 0.4, DD, WOOD, 0, -0.4, 0), box(7, 0.4, APRON, WOOD, 0, -0.4, DD / 2 + APRON / 2));
  solid(0, -0.2, 0, DW / 2, 0.2, DD / 2);
  solid(0, -0.2, DD / 2 + APRON / 2, 3.5, 0.2, APRON / 2);
  for (let x = -DW / 2 + 0.7; x < DW / 2; x += 0.7) parts.push(box(0.03, 0.012, DD, 0x6d5236, x, 0, 0));
  for (const px of [-12, -4, 4, 12]) for (const pz of [-8, 0, 8]) parts.push(cylinder(0.28, 4, DARK, px, -4.2, pz));
  // The red carpet, from the apron to the stage.
  parts.push(box(2.4, 0.02, DD / 2 + APRON + 4.5, 0x8e1c24, 0, 0.005, (DD / 2 + APRON - 4.5) / 2));
  // Railings on the three sea sides and beside the entrance.
  const rail = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    parts.push(box(along ? len : 0.08, 0.07, along ? 0.08 : len, 0xf4f1e6, cx, 1.02, cz), box(along ? len : 0.05, 0.05, along ? 0.05 : len, 0xf4f1e6, cx, 0.55, cz));
    for (let t = 0; t <= len + 0.01; t += 2) parts.push(box(0.09, 1.05, 0.09, 0xf4f1e6, x0 + ((x1 - x0) * t) / len, 0, z0 + ((z1 - z0) * t) / len));
    solid(cx, 0.55, cz, along ? len / 2 : 0.08, 0.55, along ? 0.08 : len / 2);
  };
  rail(-DW / 2, -DD / 2, DW / 2, -DD / 2);
  rail(-DW / 2, -DD / 2, -DW / 2, DD / 2);
  rail(DW / 2, -DD / 2, DW / 2, DD / 2);
  rail(-DW / 2, DD / 2, -3.5, DD / 2);
  rail(3.5, DD / 2, DW / 2, DD / 2);
  // The shamiana: poles, a flat cloth roof with two peaks, and a striped valance all round.
  for (const px of [-12.6, -4.2, 4.2, 12.6]) for (const pz of [-8.6, 8.6]) {
    // No poles in front of the stage: the two inner ones at the sea end are left out.
    if (pz < 0 && Math.abs(px) < 5) continue;
    parts.push(cylinder(0.09, 5, CREAM, px, 0, pz), cylinder(0.14, 0.5, GOLD, px, 0, pz));
  }
  parts.push(box(26.4, 0.1, 18.4, CREAM, 0, 5, 0));
  for (const px of [-6.6, 6.6]) {
    const peak = new THREE.ConeGeometry(8.6, 2.2, 4, 1, true).rotateY(Math.PI / 4);
    const n = peak.attributes.position.count;
    const col = new Float32Array(n * 3), uv = peak.attributes.uv as THREE.BufferAttribute;
    const c = new THREE.Color(CREAM);
    for (let i = 0; i < n; i++) {
      col.set([c.r, c.g, c.b], i * 3);
      uv.setXY(i, 0, 0);
    }
    peak.setAttribute('color', new THREE.BufferAttribute(col, 3));
    peak.translate(px, 6.2, 0);
    parts.push(peak);
  }
  for (let i = 0; i < 26; i++) {
    const x = -13 + i + 0.5, c = i % 2 ? MAROON : CREAM;
    parts.push(box(1, 0.55, 0.05, c, x, 4.5, -9.2), box(1, 0.55, 0.05, c, x, 4.5, 9.2));
  }
  for (let i = 0; i < 18; i++) {
    const z = -9 + i + 0.5, c = i % 2 ? CREAM : MAROON;
    parts.push(box(0.05, 0.55, 1, c, -13.2, 4.5, z), box(0.05, 0.55, 1, c, 13.2, 4.5, z));
  }
  // The stage at the sea end, with a skirt, a lectern and the signing table.
  parts.push(box(11, 0.45, 4, DARK, 0, 0, -7.6), box(11.1, 0.4, 0.05, MAROON, 0, 0, -5.58));
  solid(0, 0.225, -7.6, 5.5, 0.225, 2);
  parts.push(box(0.6, 1.1, 0.5, 0x3b2a1e, -2, 0.45, -6.4), box(0.7, 0.06, 0.6, GOLD, -2, 1.55, -6.4));
  parts.push(box(1.8, 0.75, 0.8, 0xf7f4ec, 2, 0.45, -7), box(0.34, 0.03, 0.24, 0xfdfdf8, 1.8, 1.2, -6.9), cylinder(0.012, 0.16, DARK, 2.3, 1.2, -6.9));
  solid(2, 0.8, -7, 0.9, 0.4, 0.4);
  parts.push(box(11, 4, 0.2, 0x1b2330, 0, 0.45, -9.5));
  solid(0, 2.4, -9.5, 5.5, 2, 0.15);
  // Round tables, each with a cloth, a lamp and four chairs; the middle is left clear for the carpet.
  for (const [tx, tz] of [[-8.5, -1.5], [8.5, -1.5], [-8.5, 4.5], [8.5, 4.5], [-4.2, 6.2], [4.2, 6.2]] as const) {
    parts.push(cylinder(0.95, 0.74, 0xf7f4ec, tx, 0, tz), cylinder(0.98, 0.03, 0xfdfdf8, tx, 0.74, tz), cylinder(0.07, 0.28, GOLD, tx, 0.77, tz));
    solid(tx, 0.4, tz, 0.9, 0.4, 0.9);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.6, cx = tx + Math.cos(a) * 1.45, cz = tz + Math.sin(a) * 1.45;
      // A banquet chair: four thin legs, a cushioned seat and a slim back, turned to face the table.
      const chair: THREE.BufferGeometry[] = [box(0.4, 0.06, 0.4, 0xfdfdf8, 0, 0.42, 0), box(0.36, 0.04, 0.36, GOLD, 0, 0.48, 0), box(0.4, 0.5, 0.04, 0xfdfdf8, 0, 0.5, 0.19), box(0.3, 0.3, 0.02, GOLD, 0, 0.6, 0.165)];
      for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]] as const) chair.push(box(0.035, 0.42, 0.035, GOLD, lx, 0, lz));
      for (const part of chair) parts.push(part.rotateY(Math.PI / 2 - a).translate(cx, 0, cz));
    }
  }
  // The bar down one side, with a back shelf of bottles.
  parts.push(box(1, 1.05, 7, 0x3b2a1e, -12.2, 0, 2), box(1.2, 0.06, 7.2, DARK, -12.2, 1.05, 2), box(0.3, 1.9, 6.4, 0x2b1f17, -13.4, 0, 2));
  solid(-12.4, 0.6, 2, 0.8, 0.6, 3.6);
  for (let i = 0; i < 14; i++) parts.push(cylinder(0.045, 0.3, [0x2f6b3a, 0x7a4a1c, 0xcfd6d8, 0x7a1f2b][i % 4], -13.3, 1.9, -0.8 + i * 0.44));

  const geo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(geo, mat());
  mesh.castShadow = mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);

  // Fairy lights along the roof edge and the table lamps: one unlit mesh, so they glow at night.
  const bulbs: THREE.BufferGeometry[] = [];
  const bulb = (x: number, y: number, z: number, r = 0.055) => bulbs.push(new THREE.SphereGeometry(r, 6, 4).translate(x, y, z));
  for (let x = -13; x <= 13; x += 0.5) {
    const sag = 0.12 * Math.sin((x + 13) * Math.PI);
    bulb(x, 4.15 - Math.abs(sag), -9.25);
    bulb(x, 4.15 - Math.abs(sag), 9.25);
  }
  for (let z = -9; z <= 9; z += 0.5) {
    const sag = 0.12 * Math.sin((z + 9) * Math.PI);
    bulb(-13.25, 4.15 - Math.abs(sag), z);
    bulb(13.25, 4.15 - Math.abs(sag), z);
  }
  for (const [tx, tz] of [[-8.5, -1.5], [8.5, -1.5], [-8.5, 4.5], [8.5, 4.5], [-4.2, 6.2], [4.2, 6.2]] as const) bulb(tx, 1.1, tz, 0.09);
  const lights = new THREE.Mesh(mergeGeometries(bulbs)!, new THREE.MeshBasicMaterial({ color: 0xffd98a }));
  for (const b of bulbs) b.dispose();
  group.add(lights);
  const glow = new THREE.PointLight(0xffc98a, 14, 30, 1.5);
  glow.position.set(0, 3.2, -1);
  group.add(glow);

  // The backdrop behind the stage.
  const back = board(10.6, 3.6, (c, W, H) => {
    c.fillStyle = '#1b2330';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = '#c9a24a';
    c.lineWidth = 6;
    c.strokeRect(14, 14, W - 28, H - 28);
    c.textAlign = 'center';
    c.fillStyle = '#c9a24a';
    c.font = '600 34px Georgia, serif';
    c.fillText('M E H T A   V E N T U R E S', W / 2, H * 0.24);
    c.fillStyle = '#f2e8d0';
    c.font = '700 78px Georgia, serif';
    c.fillText('Old Mumbai,', W / 2, H * 0.52);
    c.fillText('in safe hands.', W / 2, H * 0.76);
    c.fillStyle = '#c9a24a';
    c.font = '500 26px Georgia, serif';
    c.fillText('PAREL MILL LANDS  ·  SIGNING CEREMONY', W / 2, H * 0.91);
  });
  back.position.set(0, 2.45, -9.38);
  group.add(back);
  return { group, solids };
}

// ------------------------------------------------------------------------------------------ Bhau's pavement
function buildAdda(): { group: THREE.Group; solids: Solid[] } {
  const parts: THREE.BufferGeometry[] = [];
  const solids: Solid[] = [];
  // x runs along the pavement, +z is the road side. Bhau stands at the origin.
  // A tarpaulin on four bamboo poles.
  for (const px of [-3.6, 3.6]) for (const pz of [-0.9, 1.0]) parts.push(cylinder(0.045, 2.7, 0x9a7b4f, px, 0, pz));
  parts.push(box(7.6, 0.05, 2.3, 0x2f5f9a, 0, 2.7, 0.05), box(7.6, 0.3, 0.04, 0x26507f, 0, 2.42, 1.2));
  // The carrom board on its stand, with a dusting of powder and four plastic stools.
  parts.push(box(0.9, 0.06, 0.9, 0xd9b77a, 2.4, 0.74, 0), box(0.98, 0.07, 0.05, 0x5a3a22, 2.4, 0.75, 0.47), box(0.98, 0.07, 0.05, 0x5a3a22, 2.4, 0.75, -0.47),
    box(0.05, 0.07, 0.98, 0x5a3a22, 2.87, 0.75, 0), box(0.05, 0.07, 0.98, 0x5a3a22, 1.93, 0.75, 0));
  for (const [lx, lz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]] as const) parts.push(box(0.05, 0.74, 0.05, 0x3b2a1e, 2.4 + lx, 0, lz));
  for (const [sx, sz, c] of [[2.4, -0.85, 0xc0392b], [3.3, 0, 0x2d7d4f], [1.5, 0, 0xc0392b], [2.4, 0.8, 0x2d5f8a]] as const) parts.push(cylinder(0.17, 0.44, c, sx, 0, sz));
  for (const [cx, cz, c] of [[2.3, 0.1, 0x111111], [2.5, -0.12, 0xf3ead6], [2.44, 0.14, 0xb5352b], [2.28, -0.1, 0xf3ead6]] as const) parts.push(cylinder(0.022, 0.012, c, cx, 0.8, cz));
  solids.push({ x: 2.4, y: 0.4, z: 0, hx: 0.5, hy: 0.4, hz: 0.5 });
  // The folding table: a cash-counting machine, bundles, a steel glass and the red diary.
  parts.push(box(1.3, 0.04, 0.7, 0x7d8388, -2.2, 0.72, 0), box(0.04, 0.72, 0.04, 0x55595c, -2.8, 0, -0.3), box(0.04, 0.72, 0.04, 0x55595c, -1.6, 0, -0.3),
    box(0.04, 0.72, 0.04, 0x55595c, -2.8, 0, 0.3), box(0.04, 0.72, 0.04, 0x55595c, -1.6, 0, 0.3));
  parts.push(box(0.34, 0.22, 0.28, 0x2b2f33, -2.5, 0.76, -0.1), box(0.3, 0.05, 0.2, 0x9aa1a6, -2.5, 0.98, -0.12));
  for (let i = 0; i < 3; i++) parts.push(box(0.16, 0.05, 0.08, 0x6fa36b, -2.05 + i * 0.02, 0.76 + i * 0.05, 0.16));
  parts.push(box(0.2, 0.035, 0.28, 0xb3202a, -1.8, 0.76, -0.1), cylinder(0.035, 0.1, 0xcfd6d8, -2.15, 0.76, -0.18));
  parts.push(box(0.42, 0.44, 0.42, 0xf4f1e6, -2.2, 0, -0.75), box(0.42, 0.42, 0.05, 0xf4f1e6, -2.2, 0.44, -0.94));
  solids.push({ x: -2.2, y: 0.38, z: 0, hx: 0.65, hy: 0.38, hz: 0.35 });
  const geo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(geo, mat());
  mesh.castShadow = mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  const sign = board(2.6, 0.5, (c, W, H) => {
    c.fillStyle = '#f3ead6';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#7a1f2b';
    c.textAlign = 'center';
    c.font = `800 ${Math.round(H * 0.42)}px system-ui, sans-serif`;
    c.fillText('BHOSALE SEVA KENDRA', W / 2, H * 0.45);
    c.font = `600 ${Math.round(H * 0.26)}px system-ui, sans-serif`;
    c.fillText('भोसले सेवा केंद्र  ·  समाजसेवा', W / 2, H * 0.84);
  });
  sign.position.set(0, 2.42, 1.23);
  group.add(sign);
  return { group, solids };
}

export class StorySets {
  private built = new Set<string>();

  constructor(
    private scene: THREE.Scene,
    private physics: Physics,
    private place: (id: string) => THREE.Vector3 | null,
    private groundAt: (x: number, z: number, fromY?: number) => number,
    private roads: () => Roads | null | undefined,
  ) {}

  private near(id: string, player: THREE.Vector3, r: number) {
    if (this.built.has(id)) return null;
    const p = this.place(id);
    return p && Math.hypot(p.x - player.x, p.z - player.z) < r ? p : null;
  }

  update(player: THREE.Vector3) {
    // The sea deck: its land end (+z) points back at the hotel's pavement.
    const deck = this.near('gala_deck', player, 500);
    const hotel = this.place('hotel_gala');
    if (deck && hotel) {
      this.built.add('gala_deck');
      const { group, solids } = buildDeck();
      const y = this.groundAt(hotel.x, hotel.z, 6) + 0.2;
      place(this.scene, this.physics, group, solids, deck.x, y, deck.z, Math.atan2(hotel.x - deck.x, hotel.z - deck.z));
    }
    // Bhau's pavement: the tarpaulin runs along the kerb, its board facing the road.
    const adda = this.near('bhau_office', player, 300);
    const roads = this.roads();
    if (adda && roads) {
      this.built.add('bhau_office');
      const n = roads.nearest(adda.x, adda.z, 40);
      const yaw = n && n.dist > 0.05 ? Math.atan2(n.x - adda.x, n.z - adda.z) : 0;
      const { group, solids } = buildAdda();
      // Bhau stands a little off the place itself (NPC_STAND_OFFSET); the set is centred on him.
      place(this.scene, this.physics, group, solids, adda.x + 0.6, this.groundAt(adda.x + 0.6, adda.z + 0.6, 4), adda.z + 0.6, yaw);
    }
  }
}
