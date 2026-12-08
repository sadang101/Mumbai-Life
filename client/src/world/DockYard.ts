import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Physics } from '../engine/Physics.ts';

/**
 * The yard behind Godown 7 at Mazagaon Dock (STORY.md ch. 41, "Missing"): the map has only bare dock
 * land there, so the set is built here. Shipping containers stand on three sides of the story spot,
 * open towards the dock gate; behind them is the godown's corrugated shed with its name board, and to one
 * side a yellow gantry crane, the landmark Anna is told to run past.
 *
 * One merged mesh (2 draw calls with the board), solid to walk into, built when you come within 450 m
 * and kept: it is far from everywhere else in the story.
 */
const RIB = 0.3; // metres per corrugation

let ribTex: THREE.Texture | null = null;
/** A strip of light and shadow, repeated along a wall, reads as corrugated steel. Texel 0 is plain. */
export function ribs() {
  if (ribTex) return ribTex;
  const shade = [1, 0.97, 0.88, 0.76, 0.7, 0.78, 0.9, 0.98];
  const data = new Uint8Array(shade.length * 4);
  shade.forEach((s, i) => data.set([s * 255, s * 255, s * 255, 255], i * 4));
  const t = new THREE.DataTexture(data, shade.length, 1, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return (ribTex = t);
}

/** A box of one colour. `ribbed` runs corrugation along its long walls; plain parts sample the flat texel. */
export function box(w: number, h: number, d: number, color: number, x: number, y: number, z: number, ribbed = false) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    // Faces come in fours: +x, -x (u runs along depth), +y, -y, +z, -z (u runs along width).
    const along = i < 8 ? d : w;
    uv.setXY(i, ribbed && (i < 8 || i >= 16) ? (uv.getX(i) * along) / RIB : 0, 0);
  }
  const c = new THREE.Color(color);
  const col = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.translate(x, y + h / 2, z);
  return g;
}

export function cylinder(r: number, h: number, color: number, x: number, y: number, z: number) {
  const g = new THREE.CylinderGeometry(r, r, h, 14);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0, 0);
  const c = new THREE.Color(color);
  const col = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.translate(x, y + h / 2, z);
  return g;
}

/** A solid thing in the yard, in the yard's own frame (x across, z away from the gate): centre and half sizes. */
export interface Solid { x: number; y: number; z: number; hx: number; hy: number; hz: number }

const CW = 2.44, CH = 2.6, L40 = 12.2, L20 = 6.06;

function buildYard(): { group: THREE.Group; solids: Solid[] } {
  const parts: THREE.BufferGeometry[] = [];
  const solids: Solid[] = [];
  /** A container lying along z (or along x when `across`), with a darker door end and corner posts. */
  const container = (len: number, color: number, x: number, y: number, z: number, across = false) => {
    const w = across ? len : CW, d = across ? CW : len;
    parts.push(box(w, CH, d, color, x, y, z, true));
    // Top and bottom rails, a shade darker, so stacked boxes read as separate.
    const dark = new THREE.Color(color).multiplyScalar(0.62).getHex();
    parts.push(box(w + 0.06, 0.16, d + 0.06, dark, x, y, z), box(w + 0.06, 0.16, d + 0.06, dark, x, y + CH - 0.16, z));
    solids.push({ x, y: y + CH / 2, z, hx: w / 2, hy: CH / 2, hz: d / 2 });
  };
  // Two long sides, open towards the gate (-z); the story spot is at the origin.
  container(L40, 0x9c3b2e, -7.6, 0, 5);
  container(L40, 0x2d5f8a, 7.6, 0, 5);
  container(L20, 0xc46a2b, -7.6, CH, 7.5);
  container(L20, 0x8a8f94, 7.6, CH, 2.6);
  // The back: two short boxes side by side and a long one across the top.
  container(L20, 0x3f7d5a, -3.2, 0, 12.6, true);
  container(L20, 0x7a2f3a, 3.2, 0, 12.6, true);
  container(L40, 0x2d5f8a, 0, CH, 12.6, true);
  // Godown 7 itself: a corrugated shed behind the containers, with a low pitched roof.
  parts.push(box(30, 8.5, 12, 0x6f7f86, 0, 0, 22.5, true), box(31, 0.5, 13, 0x4c575c, 0, 8.5, 22.5));
  parts.push(box(8, 4.4, 0.3, 0x3a4347, -6, 0, 16.4)); // a shut roller door
  solids.push({ x: 0, y: 4.5, z: 22.5, hx: 15, hy: 4.5, hz: 6 });
  // Drums and pallets, where somebody was working this morning.
  for (const [dx, dz, c] of [[-4.6, 9.6, 0x2d5f8a], [-3.7, 9.9, 0x2d5f8a], [-4.2, 8.8, 0xb8442f], [4.8, 9.4, 0x3b3f42]] as const) {
    parts.push(cylinder(0.3, 0.9, c, dx, 0, dz), cylinder(0.31, 0.05, 0x1e2022, dx, 0.3, dz), cylinder(0.31, 0.05, 0x1e2022, dx, 0.6, dz));
    solids.push({ x: dx, y: 0.45, z: dz, hx: 0.3, hy: 0.45, hz: 0.3 });
  }
  for (let i = 0; i < 4; i++) parts.push(box(1.2, 0.14, 1, 0x9a7b4f, 4.2, i * 0.16, 6.2));
  solids.push({ x: 4.2, y: 0.32, z: 6.2, hx: 0.6, hy: 0.32, hz: 0.5 });
  // The yellow gantry crane, off to one side: two leg frames, a long boom, a cabin and a hook block.
  const Y = 0xe2b21c, K = 0x1f2326;
  const cx = 26;
  for (const lz of [-1, 13]) {
    for (const lx of [-6, 6]) {
      parts.push(box(0.9, 19, 0.9, Y, cx + lx, 0, lz));
      solids.push({ x: cx + lx, y: 9.5, z: lz, hx: 0.5, hy: 9.5, hz: 0.5 });
      parts.push(box(2.2, 0.8, 2.6, K, cx + lx, 0, lz));
    }
    parts.push(box(13, 0.9, 0.9, Y, cx, 18.1, lz), box(13, 0.6, 0.6, Y, cx, 9, lz));
  }
  parts.push(box(1.4, 1.4, 44, Y, cx, 19, 4), box(1, 1, 44, Y, cx - 3.2, 19.2, 4), box(1, 1, 44, Y, cx + 3.2, 19.2, 4));
  parts.push(box(3, 2.6, 3.4, 0xf4f1e6, cx + 1.2, 16.2, 2), box(3.1, 0.9, 3.5, K, cx + 1.2, 17.4, 2));
  parts.push(box(0.12, 9, 0.12, K, cx, 9.4, -9), box(1.4, 0.9, 0.9, Y, cx, 8.6, -9));
  for (let i = 0; i < 6; i++) parts.push(box(1.45, 0.5, 1.2, K, cx, 19, -16 + i * 8));

  const geo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: ribs(), vertexColors: true, roughness: 0.78, metalness: 0.15 }));
  mesh.castShadow = mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);

  // The name board over the roller door, facing the yard.
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 128;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#e9e4d3';
  c.fillRect(0, 0, 512, 128);
  c.strokeStyle = '#27323a';
  c.lineWidth = 6;
  c.strokeRect(5, 5, 502, 118);
  c.fillStyle = '#27323a';
  c.textAlign = 'center';
  c.font = '800 54px system-ui, sans-serif';
  c.fillText('GODOWN 7', 256, 62);
  c.font = '600 28px system-ui, sans-serif';
  c.fillText('गोदाम क्र. ७  ·  MAZAGAON DOCK', 256, 104);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  board.position.set(-6, 6.4, 16.42);
  board.rotation.y = Math.PI;
  group.add(board);
  return { group, solids };
}

export class DockYard {
  private built = false;

  constructor(
    private scene: THREE.Scene,
    private physics: Physics,
    private place: (id: string) => THREE.Vector3 | null,
    private groundAt: (x: number, z: number, fromY?: number) => number,
  ) {}

  update(player: THREE.Vector3) {
    if (this.built) return;
    const p = this.place('docks_godown');
    if (!p || Math.hypot(p.x - player.x, p.z - player.z) > 450) return;
    this.built = true;
    // The yard opens towards the dock gate (the way out) and backs away from it.
    const gate = this.place('docks_pickup');
    let ax = 0.6, az = 0.8;
    const far = gate ? Math.hypot(p.x - gate.x, p.z - gate.z) : 0;
    if (gate && far > 1) {
      ax = (p.x - gate.x) / far;
      az = (p.z - gate.z) / far;
    }
    const yaw = Math.atan2(ax, az);
    const y = this.groundAt(p.x, p.z, 6);
    const { group, solids } = buildYard();
    group.position.set(p.x, y, p.z);
    group.rotation.y = yaw;
    this.scene.add(group);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    for (const s of solids) {
      // Yard frame to world: a turn about the vertical axis by `yaw`.
      const wx = p.x + s.x * cos + s.z * sin, wz = p.z - s.x * sin + s.z * cos;
      this.physics.addStaticBox(wx, y + s.y, wz, s.hx, s.hy, s.hz, yaw);
    }
  }
}
