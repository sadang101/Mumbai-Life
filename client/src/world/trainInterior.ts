import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RAIL } from '@ml/shared';

/**
 * Inside a Mumbai local (second class): a floor, facing steel benches in bays between the doors with
 * luggage racks above, grab poles and a hanging-handle rail at each doorway, tube lights and ceiling
 * fans. Everything is in car-local metres: x across (+ = the car's right), y up from the car's base
 * (the pose's y), z along the car (+ = forward). One merged, vertex-coloured mesh per car (drawn as an
 * InstancedMesh for the cars near the player), plus the fan blades, which spin.
 *
 * Also where people sit and stand (`seatSpots`, `standSpots`) so passengers can be placed in it.
 */
export const CAR_W = 3.66;
export const CAR_FLOOR = 1.05;
export const CAR_ROOF = 4.15;
export const DOOR_Z = [-6.5, 0, 6.5];
const HALF = RAIL.carLength / 2;
/** Seat height above the floor, bench depth, and the gap from a bench's back to the facing one's. */
const SEAT_H = 0.46, SEAT_D = 0.46, BAY = 1.72;

function colored(g: THREE.BufferGeometry, color: number) {
  const n = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const col = new Float32Array(n.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
  n.setAttribute('color', new THREE.BufferAttribute(col, 3));
  n.deleteAttribute('uv');
  return n;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number) => colored(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), color);
const rod = (r: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', color: number) => {
  const g = new THREE.CylinderGeometry(r, r, len, 8);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return colored(g.translate(x, y, z), color);
};

/** The stretches of the car between doorways, where the benches go. */
function seatRuns(): [number, number][] {
  const runs: [number, number][] = [];
  const gaps = [-HALF + 0.35, ...DOOR_Z.flatMap((d) => [d - 0.95, d + 0.95]), HALF - 0.35];
  for (let i = 0; i < gaps.length; i += 2) runs.push([gaps[i], gaps[i + 1]]);
  return runs;
}

/** Bays (pairs of facing benches) along a run: z of the first bench's back. */
function bays(): number[] {
  const out: number[] = [];
  for (const [a, b] of seatRuns()) {
    const n = Math.floor((b - a) / BAY);
    if (n < 1) continue;
    const start = a + (b - a - n * BAY) / 2;
    for (let k = 0; k < n; k++) out.push(start + k * BAY);
  }
  return out;
}

/** Seat positions: where a sitter's root stands (feet on the floor at the seat's front edge) and which way they face. */
export interface Spot { x: number; z: number; yaw: number }

export function seatSpots(): Spot[] {
  const out: Spot[] = [];
  for (const z0 of bays()) {
    for (const side of [1, -1]) {
      for (const x of [0.66, 1.08, 1.5]) {
        // The bench at the bay's start faces forward (+z), the one at its end faces back.
        out.push({ x: x * side, z: z0 + SEAT_D - 0.06, yaw: 0 });
        out.push({ x: x * side, z: z0 + BAY - SEAT_D + 0.06, yaw: Math.PI });
      }
    }
  }
  return out;
}

/** Standing room: the doorway vestibules and the aisle. */
export function standSpots(): Spot[] {
  const out: Spot[] = [];
  for (const d of DOOR_Z) {
    for (const [x, dz] of [[-0.9, -0.45], [0.95, 0.4], [-0.25, 0.55], [0.35, -0.6], [1.25, -0.2], [-1.3, 0.25]]) out.push({ x, z: d + dz, yaw: Math.atan2(-x, -dz) + Math.PI });
  }
  for (const z0 of bays()) out.push({ x: (Math.random() - 0.5) * 0.3, z: z0 + BAY / 2, yaw: Math.random() < 0.5 ? 0 : Math.PI });
  return out;
}

/** Fan positions (two per bay, either side of the aisle). */
export function fanSpots(): [number, number][] {
  const out: [number, number][] = [];
  for (const z0 of bays()) out.push([0.95, z0 + BAY / 2], [-0.95, z0 + BAY / 2]);
  return out;
}

const STEEL = 0xb7bcc0, STEEL_DARK = 0x7f858a, FLOOR = 0x5b5f5c, RACK = 0x9aa0a4, PANEL = 0xc9d3cc, LIGHT = 0xfdfbef, FAN = 0x3d4a52, POLE = 0xd8dcde;

export function interiorGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const F = CAR_FLOOR;
  // Floor (ridged rubber look from a darker strip down the aisle)
  parts.push(box(CAR_W - 0.16, 0.04, RAIL.carLength - 0.2, 0, F - 0.04, 0, FLOOR));
  parts.push(box(0.7, 0.005, RAIL.carLength - 0.4, 0, F, 0, 0x4a4e4b));
  // End walls with a gangway door
  for (const z of [-HALF + 0.08, HALF - 0.08]) {
    parts.push(box(CAR_W - 0.2, CAR_ROOF - F - 0.5, 0.06, 0, F, z, PANEL));
    parts.push(box(0.8, 1.95, 0.08, 0, F, z, 0x8a9590));
  }
  for (const z0 of bays()) {
    for (const side of [1, -1]) {
      const x0 = 0.43 * side, x1 = 1.73 * side, xc = (x0 + x1) / 2, bw = Math.abs(x1 - x0);
      for (const [zb, dir] of [[z0, 1], [z0 + BAY, -1]] as const) {
        // Steel bench: seat pan, front lip, legs, and a back rising from the bench's back edge.
        const zs = zb + (SEAT_D / 2) * dir;
        parts.push(box(bw, 0.05, SEAT_D, xc, F + SEAT_H - 0.05, zs, STEEL));
        parts.push(box(bw, 0.12, 0.03, xc, F + SEAT_H - 0.16, zb + (SEAT_D - 0.02) * dir, STEEL_DARK));
        parts.push(box(bw, 0.6, 0.05, xc, F + SEAT_H, zb + 0.03 * dir, STEEL));
        for (const lx of [x0 + 0.08 * side, x1 - 0.08 * side]) parts.push(box(0.05, SEAT_H - 0.05, 0.05, lx, F, zs, STEEL_DARK));
      }
      // Luggage rack above the bay, along the wall
      parts.push(box(0.5, 0.03, BAY - 0.2, 1.48 * side, F + 1.95, z0 + BAY / 2, RACK));
      parts.push(rod(0.015, BAY - 0.2, 1.24 * side, F + 1.99, z0 + BAY / 2, 'z', RACK));
      // Tube light over the bay
      parts.push(box(0.09, 0.05, 1.2, 1.05 * side, CAR_ROOF - 0.12, z0 + BAY / 2, LIGHT));
    }
    // Fan cages (the blades are a separate, spinning mesh)
    for (const [fx] of [[0.95], [-0.95]]) {
      parts.push(rod(0.05, 0.22, fx, CAR_ROOF - 0.22, z0 + BAY / 2, 'y', FAN));
      const ring = new THREE.TorusGeometry(0.36, 0.012, 4, 20).rotateX(Math.PI / 2).translate(fx, CAR_ROOF - 0.36, z0 + BAY / 2);
      parts.push(colored(ring, FAN));
    }
  }
  // Doorways: a pole in the middle of each, rails overhead with hanging handles
  for (const d of DOOR_Z) {
    for (const side of [1, -1]) parts.push(rod(0.025, CAR_ROOF - F - 0.15, 1.45 * side, F + (CAR_ROOF - F - 0.15) / 2, d, 'y', POLE));
    parts.push(rod(0.02, CAR_W - 0.6, 0, CAR_ROOF - 0.42, d - 0.55, 'x', POLE));
    parts.push(rod(0.02, CAR_W - 0.6, 0, CAR_ROOF - 0.42, d + 0.55, 'x', POLE));
    for (let k = -3; k <= 3; k++) {
      for (const dz of [-0.55, 0.55]) {
        parts.push(rod(0.008, 0.22, k * 0.42, CAR_ROOF - 0.55, d + dz, 'y', 0x2d2d2d));
        parts.push(colored(new THREE.TorusGeometry(0.06, 0.012, 4, 10).translate(k * 0.42, CAR_ROOF - 0.72, d + dz), 0xe7c84a));
      }
    }
  }
  // A rail down the aisle at ceiling height
  for (const side of [1, -1]) parts.push(rod(0.02, RAIL.carLength - 1, 0.3 * side, CAR_ROOF - 0.42, 0, 'z', POLE));
  const geo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return geo;
}

/** Three blades, pointing out from the fan's centre (rotated about y each frame). */
export function fanBladeGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const b = new THREE.BoxGeometry(0.3, 0.01, 0.08).translate(0.17, 0, 0).rotateY((k / 3) * Math.PI * 2);
    parts.push(colored(b, 0x55636b));
  }
  parts.push(colored(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10), FAN));
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g;
}

/** Inside wall and ceiling texture: the same layout as the outside (windows and doors cut out). */
export function liningTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c9d3cc';
  ctx.fillRect(0, 0, 1024, 256);
  // Ceiling (v 0.375..0.625 = canvas rows 96..160): cream, with vent slots
  ctx.fillStyle = '#eeebdf';
  ctx.fillRect(0, 88, 1024, 80);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let x = 20; x < 1024; x += 64) ctx.fillRect(x, 124, 26, 6);
  const side = (flip: boolean) => {
    const Y = (v: number) => (flip ? 256 - v : v);
    const row = (a: number, b: number) => [Math.min(Y(a), Y(b)), Math.abs(Y(b) - Y(a))] as const;
    // Dado (lower wall) darker
    ctx.fillStyle = '#7d8a83';
    const [dy, dh] = row(0, 34);
    ctx.fillRect(0, dy, 1024, dh);
    windowsAndDoors(ctx, Y);
  };
  side(true);
  side(false);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Cuts the windows (with their bars) and the doorways out of a car side texture. The same
 * positions as the painted windows used to have, so outside and inside line up.
 */
export function windowsAndDoors(ctx: CanvasRenderingContext2D, Y: (v: number) => number) {
  for (let i = 0; i < 12; i++) {
    const x = 30 + i * 82;
    if (Math.abs(x + 28 - 179) < 60 || Math.abs(x + 28 - 512) < 60 || Math.abs(x + 28 - 845) < 60) continue;
    const y0 = Math.min(Y(36), Y(64));
    ctx.clearRect(x, y0, 56, 28);
    // Horizontal bars, and a frame
    ctx.fillStyle = 'rgba(150,156,160,1)';
    for (let k = 1; k < 4; k++) ctx.fillRect(x, y0 + k * 7 - 1, 56, 2);
    ctx.fillRect(x, y0, 56, 2);
    ctx.fillRect(x, y0 + 26, 56, 2);
    ctx.fillRect(x, y0, 2, 28);
    ctx.fillRect(x + 54, y0, 2, 28);
  }
  for (const dx of [144, 477, 810]) {
    const y0 = Math.min(Y(14), Y(78));
    ctx.clearRect(dx, y0, 70, 64);
  }
}
