import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Physics } from '../engine/Physics.ts';

/**
 * The wedding venues (shared/src/story/wedding.ts, STORY.md ch. 37), dressed for the day: haldi on the
 * chawl terrace, the sangeet shamiana, the mandap on Shivaji Park, the vows on Mount Mary's forecourt,
 * and the reception lawn outside the Dome. Each is built in its scene's own frame (the couple at the
 * origin, the cameras on the +z side, the scene's fixed `turn` as yaw) while its quest is running, and
 * taken down, solids included, once it is done. Every set is one vertex-coloured mesh, one unlit mesh for
 * the lights (bulbs, LED floor, fire, candles) and a canvas board or two.
 */

type Geo = THREE.BufferGeometry;
interface Solid { x: number; y: number; z: number; hx: number; hy: number; hz: number }
interface Kit { parts: Geo[]; glow: Geo[]; solids: Solid[]; boards: THREE.Mesh[] }

// ------------------------------------------------------------------------------------------ helpers
function tint(g: Geo, color: number) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
/** A box standing on y (its bottom), centred on x/z. */
const bx = (w: number, h: number, d: number, c: number, x: number, y: number, z: number) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), c);
const cyl = (r: number, h: number, c: number, x: number, y: number, z: number, seg = 12, r2 = r) => tint(new THREE.CylinderGeometry(r2, r, h, seg).translate(x, y + h / 2, z), c);
const ball = (r: number, c: number, x: number, y: number, z: number, seg = 6) => tint(new THREE.SphereGeometry(r, seg, Math.max(3, seg - 2)).translate(x, y, z), c);
const cone = (r: number, h: number, c: number, x: number, y: number, z: number, seg = 8) => tint(new THREE.ConeGeometry(r, h, seg).translate(x, y + h / 2, z), c);
/** A gable: a triangular prism `w` wide at the base, `h` high, `d` deep, its base on y. */
function prism(w: number, h: number, d: number, c: number, x: number, y: number, z: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.closePath();
  return tint(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(x, y, z - d / 2), c);
}

const MARIGOLD = [0xf39c12, 0xf7b731, 0xe67e22, 0xfbd34d];
const LEAF = 0x2f7d32, WHITE = 0xf7f4ec, GOLD = 0xc9a24a, MAROON = 0x7a1f2b, CREAM = 0xf2e8d0, WOOD = 0x8a6a45, DARK = 0x2a2420;

/** A string of marigolds (or bulbs) hanging between two points with a sag. */
function festoon(k: Kit, a: [number, number, number], b: [number, number, number], sag: number, step = 0.12, glow = false, colors = MARIGOLD) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.max(2, Math.round(len / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = Math.sin(t * Math.PI) * sag;
    const p: [number, number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - s, a[2] + (b[2] - a[2]) * t];
    (glow ? k.glow : k.parts).push(ball(glow ? 0.045 : 0.07, colors[i % colors.length], p[0], p[1], p[2], glow ? 5 : 6));
  }
}
/** A hanging marigold strand (a ladi), from y down `h` metres, ending in a tassel. */
function ladi(k: Kit, x: number, y: number, z: number, h: number) {
  for (let t = 0; t < h; t += 0.09) k.parts.push(ball(0.05, MARIGOLD[Math.floor(t / 0.09) % 4], x, y - t, z, 5));
  k.parts.push(ball(0.06, 0xd63031, x, y - h - 0.04, z, 5));
}
/** Mango-leaf toran: a cord with green leaves hanging point-down. */
function toran(k: Kit, x0: number, x1: number, y: number, z: number) {
  k.parts.push(bx(x1 - x0, 0.02, 0.02, 0xc0392b, (x0 + x1) / 2, y, z));
  for (let x = x0 + 0.1; x < x1; x += 0.2) k.parts.push(tint(new THREE.ConeGeometry(0.06, 0.28, 3).rotateX(Math.PI).translate(x, y - 0.14, z), LEAF));
}
/** A plastic or banquet chair facing `yaw` (0 = facing -z). */
function chair(k: Kit, x: number, z: number, yaw: number, seat: number, frame: number) {
  const g = [bx(0.42, 0.05, 0.42, seat, 0, 0.42, 0), bx(0.42, 0.48, 0.04, seat, 0, 0.47, 0.19)];
  for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]] as const) g.push(bx(0.035, 0.42, 0.035, frame, lx, 0, lz));
  for (const p of g) k.parts.push(p.rotateY(yaw).translate(x, 0, z));
}
/** A round table with a cloth, a centrepiece of flowers, and chairs round it. */
function roundTable(k: Kit, x: number, z: number, cloth: number, n = 6) {
  k.parts.push(cyl(0.9, 0.74, cloth, x, 0, z, 16), cyl(0.12, 0.08, GOLD, x, 0.74, z), ball(0.14, 0xe84393, x, 0.9, z));
  k.solids.push({ x, y: 0.37, z, hx: 0.85, hy: 0.37, hz: 0.85 });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    chair(k, x + Math.sin(a) * 1.35, z + Math.cos(a) * 1.35, a, WHITE, GOLD);
  }
}
/** Tent poles with a striped cloth roof, a scalloped valance and fairy lights along the edge. */
function shamiana(k: Kit, w: number, d: number, h: number, c1: number, c2: number, skipFront = false) {
  for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 4) for (const z of [-d / 2, d / 2]) {
    if (skipFront && z > 0 && Math.abs(x) < w / 4 + 0.1) continue;
    k.parts.push(cyl(0.07, h, CREAM, x, 0, z, 8), cyl(0.12, 0.4, GOLD, x, 0, z, 8));
  }
  for (const x of [-w / 2, w / 2]) k.parts.push(cyl(0.07, h, CREAM, x, 0, 0, 8));
  const stripes = 12;
  for (let i = 0; i < stripes; i++) k.parts.push(bx(w / stripes, 0.06, d, i % 2 ? c1 : c2, -w / 2 + (i + 0.5) * (w / stripes), h, 0));
  // A low peak along the middle, so the roof reads as cloth, not a slab.
  k.parts.push(tint(new THREE.CylinderGeometry(0.01, d / 2, 1.1, 4, 1, true).rotateY(Math.PI / 4).scale(w / d, 1, 1).translate(0, h + 0.6, 0), c2));
  for (let i = 0; i < Math.round(w / 0.6); i++) {
    const x = -w / 2 + 0.3 + i * 0.6, c = i % 2 ? c1 : c2;
    k.parts.push(bx(0.6, 0.45, 0.03, c, x, h - 0.45, -d / 2), bx(0.6, 0.45, 0.03, c, x, h - 0.45, d / 2));
  }
  for (let i = 0; i < Math.round(d / 0.6); i++) {
    const z = -d / 2 + 0.3 + i * 0.6, c = i % 2 ? c2 : c1;
    k.parts.push(bx(0.03, 0.45, 0.6, c, -w / 2, h - 0.45, z), bx(0.03, 0.45, 0.6, c, w / 2, h - 0.45, z));
  }
  const bulbs = [0xfff1b0, 0xffd27a];
  for (const z of [-d / 2 - 0.05, d / 2 + 0.05]) for (let x = -w / 2; x < w / 2 - 0.01; x += w / 4) festoon(k, [x, h - 0.5, z], [x + w / 4, h - 0.5, z], 0.25, 0.3, true, bulbs);
  for (const x of [-w / 2 - 0.05, w / 2 + 0.05]) for (let z = -d / 2; z < d / 2 - 0.01; z += d / 2) festoon(k, [x, h - 0.5, z], [x, h - 0.5, z + d / 2], 0.25, 0.3, true, bulbs);
  // Strings across the inside, from pole tops to the middle.
  for (const [x0, z0] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) festoon(k, [x0, h - 0.1, z0], [0, h + 0.4, 0], 0.4, 0.35, true, bulbs);
}

function board(w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, lit = false) {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = Math.max(64, Math.round((1024 * h) / w));
  draw(cv.getContext('2d')!, cv.width, cv.height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = lit ? new THREE.MeshBasicMaterial({ map: tex }) : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}
/** A floral backdrop with the couple's initials. */
function backdrop(title: string, sub: string, bg: string, fg: string) {
  return board(7, 3, (c, W, H) => {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, bg);
    g.addColorStop(1, '#1b0d12');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    // Flowers down both sides and along the top
    for (let i = 0; i < 160; i++) {
      const side = i % 3, t = (i * 0.61803) % 1;
      const x = side === 0 ? 20 + t * 90 : side === 1 ? W - 20 - t * 90 : 100 + t * (W - 200);
      const y = side === 2 ? 20 + ((i * 37) % 60) : 20 + t * (H - 40);
      c.fillStyle = ['#f39c12', '#fbd34d', '#e84393', '#ffffff', '#e67e22'][i % 5];
      c.beginPath();
      c.arc(x, y, 9 + (i % 4) * 3, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = fg;
    c.textAlign = 'center';
    c.font = `italic 700 ${Math.round(H * 0.3)}px Georgia, serif`;
    c.fillText(title, W / 2, H * 0.55);
    c.font = `600 ${Math.round(H * 0.09)}px Georgia, serif`;
    c.fillText(sub, W / 2, H * 0.78);
  }, true);
}

// ------------------------------------------------------------------------------------------ haldi
/** The chawl terrace: clothes lines turned marigold lines, a durrie, the paats, haldi bowls, Ramu Kaka's photo. */
function haldi(): Kit {
  const k: Kit = { parts: [], glow: [], solids: [], boards: [] };
  // Durrie (yellow and red striped cotton rug) and a rangoli in front of it
  for (let i = 0; i < 8; i++) k.parts.push(bx(0.4, 0.015, 3, i % 2 ? 0xf1c40f : 0xc0392b, -1.4 + i * 0.4, 0, -0.2));
  const rangoli = board(1.6, 1.6, (c, W) => {
    c.clearRect(0, 0, W, W);
    const ring = (r: number, n: number, col: string, s: number) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        c.fillStyle = col;
        c.beginPath();
        c.ellipse(W / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r, s, s * 0.55, a, 0, Math.PI * 2);
        c.fill();
      }
    };
    ring(420, 24, '#e84393', 70);
    ring(320, 18, '#f39c12', 70);
    ring(210, 12, '#27ae60', 70);
    ring(110, 8, '#2980b9', 60);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(W / 2, W / 2, 50, 0, Math.PI * 2);
    c.fill();
  });
  (rangoli.material as THREE.MeshStandardMaterial).transparent = true;
  rangoli.rotation.x = -Math.PI / 2;
  rangoli.position.set(0, 0.02, 1.9);
  k.boards.push(rangoli);
  // Two low wooden paats for the couple, with a steel lota each
  for (const x of [-0.45, 0.45]) k.parts.push(bx(0.55, 0.12, 0.4, 0x9c6b3c, x, 0, -0.9), cyl(0.07, 0.14, 0xc8ccd0, x + 0.2, 0.12, -0.9, 10, 0.05));
  // Low brass table with bowls of haldi paste, kumkum, mango leaves
  k.parts.push(bx(0.9, 0.25, 0.5, GOLD, -2.5, 0, -1));
  for (const [x, c] of [[-2.75, 0xf1c40f], [-2.5, 0xf39c12], [-2.25, 0xc0392b]] as const) k.parts.push(cyl(0.1, 0.06, GOLD, x, 0.25, -1, 12, 0.13), cyl(0.1, 0.02, c, x, 0.3, -1, 12));
  // Clothes-line poles, now strung with marigolds. The terrace is an L: the quarter at +x, -z is a drop
  // to the lower roof, so the lines keep to the other three.
  for (const [x, z] of [[-4, -3.2], [-1.3, -3.2], [-4, 3], [4, 3], [4, 2]]) k.parts.push(cyl(0.04, 2.3, 0x7f8c8d, x, 0, z, 6));
  festoon(k, [-4, 2.25, -3.2], [-1.3, 2.25, -3.2], 0.15);
  festoon(k, [-4, 2.25, 3], [4, 2.25, 3], 0.3);
  festoon(k, [-4, 2.2, -3.2], [-4, 2.2, 3], 0.3);
  festoon(k, [-1.3, 2.25, -3.2], [4, 2.25, 2], 0.5);
  festoon(k, [-4, 2.25, 3], [-1.3, 2.25, -3.2], 0.45);
  for (let z = -2.8; z < 3; z += 0.5) ladi(k, -4, 2.0 - Math.sin(((z + 3.2) / 6.2) * Math.PI) * 0.3, z, 0.7);
  for (let x = -3.7; x < -1.4; x += 0.5) ladi(k, x, 2.1, -3.2, 0.6);
  toran(k, -2, 2, 2.05, 3);
  // A saree drying on the side line, for the chawl in it
  k.parts.push(bx(0.02, 1.1, 1.6, 0x8e44ad, -4, 0.95, 1.3));
  // Ramu Kaka's corner: a small table, his framed photo with a fresh garland, a cutting chai, an agarbatti
  k.parts.push(bx(0.7, 0.7, 0.45, WOOD, -3.3, 0, -3.3), bx(0.5, 0.62, 0.04, GOLD, -3.3, 0.7, -3.42));
  const photo = board(0.42, 0.54, (c, W, H) => {
    c.fillStyle = '#d8cbb0';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#5b4636';
    c.beginPath();
    c.ellipse(W / 2, H * 0.4, W * 0.2, H * 0.18, 0, 0, Math.PI * 2);
    c.fill();
    c.fillRect(W * 0.22, H * 0.6, W * 0.56, H * 0.4);
    c.fillStyle = '#ffffff';
    c.fillRect(W * 0.3, H * 0.27, W * 0.4, H * 0.03); // the moustache's grey
  });
  photo.position.set(-3.3, 1.01, -3.395);
  k.boards.push(photo);
  for (let a = 0; a < Math.PI; a += Math.PI / 16) k.parts.push(ball(0.04, MARIGOLD[Math.round(a * 5) % 4], -3.3 + Math.cos(a) * 0.24, 1.32 - Math.sin(a) * 0.38, -3.37, 5));
  k.parts.push(cyl(0.03, 0.08, 0xd9c7a1, -3.05, 0.7, -3.15, 8, 0.035), cyl(0.004, 0.25, 0x7b3f00, -3.5, 0.7, -3.2, 4));
  // Red plastic chairs for the aunties, and a steel bucket of water for after
  for (const [x, z, yaw] of [[-2.9, 1.6, 2.2], [-3.1, 0.4, 1.7], [3.2, 2.6, -2.3], [2.2, 4.4, -2.8]] as const) chair(k, x, z, yaw, 0xc0392b, 0xc0392b);
  k.parts.push(cyl(0.2, 0.32, 0xb8bdc2, 3.6, 0, 4.2, 12, 0.24));
  return k;
}

// ------------------------------------------------------------------------------------------ sangeet
/** The sangeet shamiana: a stage with a backdrop, a DJ on one side and a dhol on the other, an LED floor. */
function sangeet(): Kit {
  const k: Kit = { parts: [], glow: [], solids: [], boards: [] };
  shamiana(k, 18, 14, 4.6, 0xc0392b, 0xf1c40f, true);
  // Stage at the back
  k.parts.push(bx(9, 0.5, 3.2, DARK, 0, 0, -5.4), bx(9.05, 0.45, 0.04, MAROON, 0, 0, -3.8));
  k.solids.push({ x: 0, y: 0.25, z: -5.4, hx: 4.5, hy: 0.25, hz: 1.6 });
  const bd = backdrop('Sarang ♥ Anna', 'SANGEET NIGHT', '#6c1236', '#ffe08a');
  bd.position.set(0, 2.4, -6.95);
  k.boards.push(bd);
  k.parts.push(bx(7.4, 3.4, 0.1, GOLD, 0, 0.6, -7.06));
  // DJ console stage-left: a table, decks, a laptop, speaker stacks, a light bar
  k.parts.push(bx(1.8, 0.9, 0.7, 0x1e1e1e, -3, 0.5, -5.2), bx(0.5, 0.05, 0.4, 0x333333, -3.45, 1.4, -5.2), bx(0.5, 0.05, 0.4, 0x333333, -2.55, 1.4, -5.2));
  k.parts.push(bx(0.36, 0.02, 0.26, 0x95a5a6, -3, 1.42, -5.2), bx(0.36, 0.24, 0.02, 0x95a5a6, -3, 1.43, -5.33));
  for (const x of [-4.3, 4.3]) for (const y of [0.5, 1.4]) k.parts.push(bx(0.7, 0.9, 0.6, 0x111111, x, y, -5.6), cyl(0.2, 0.02, 0x444444, x, y + 0.45, -5.29, 14));
  for (let i = 0; i < 6; i++) k.glow.push(ball(0.08, [0xff2d55, 0x34c3ff, 0x8e44ad][i % 3], -3.8 + i * 0.32, 2.4, -4.0));
  // Dhol stage-right on its strap stand, and a tasha
  k.parts.push(tint(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 16).rotateZ(Math.PI / 2).translate(3, 1.4, -5), 0xd35400), bx(0.05, 0.9, 0.05, DARK, 3, 0.5, -5));
  k.parts.push(cyl(0.22, 0.12, 0xbdc3c7, 3.6, 1.05, -5.2, 14));
  // LED dance floor in the middle (unlit: it glows)
  for (let i = -3; i < 3; i++) for (let j = -2; j < 3; j++) {
    const c = [0xff2d55, 0xffd60a, 0x34c3ff, 0x8e44ad, 0x2ecc71][(i * 7 + j * 3 + 21) % 5];
    k.glow.push(tint(new THREE.BoxGeometry(0.96, 0.02, 0.96).translate(i + 0.5, 0.01, j), c));
  }
  // Round tables down both sides, chairs along the front
  for (const z of [-2, 1.5, 4.5]) for (const x of [-6.8, 6.8]) roundTable(k, x, z, z === 1.5 ? 0xf5c6d6 : WHITE, 5);
  // Marigold ladis hanging all along the front valance
  for (let x = -8.6; x <= 8.6; x += 0.45) ladi(k, x, 4.1, 7, 0.9);
  // Entrance arch at the front
  for (const x of [-1.6, 1.6]) k.parts.push(cyl(0.12, 3, WHITE, x, 0, 7.4, 10));
  festoon(k, [-1.6, 3, 7.4], [1.6, 3, 7.4], -0.6, 0.09);
  return k;
}

// ------------------------------------------------------------------------------------------ mandap
/** The mandap on Shivaji Park: four banana-stem pillars, a draped canopy, the havan kund, seats for both families. */
function mandap(): Kit {
  const k: Kit = { parts: [], glow: [], solids: [], boards: [] };
  // Platform with a red carpet edge
  // Wider than deep, so no pillar stands on the diagonal the close-up cameras look along.
  k.parts.push(bx(5.8, 0.2, 4.6, CREAM, 0, 0, -0.6), bx(5.9, 0.05, 4.7, MAROON, 0, 0, -0.6));
  k.solids.push({ x: 0, y: 0.1, z: -0.6, hx: 2.9, hy: 0.1, hz: 2.3 });
  // Pillars wrapped in banana stems and marigolds
  for (const [x, z] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 1.2], [2.5, 1.2]] as const) {
    k.parts.push(cyl(0.1, 3.3, GOLD, x, 0.2, z, 10), cyl(0.16, 2.2, 0x9ccc65, x, 0.2, z, 10));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      k.parts.push(tint(new THREE.PlaneGeometry(0.35, 1.6).rotateY(a).translate(x + Math.sin(a) * 0.2, 2.2, z + Math.cos(a) * 0.2), LEAF));
    }
    for (let y = 0.4; y < 2.2; y += 0.12) k.parts.push(ball(0.06, MARIGOLD[Math.round(y * 9) % 4], x + Math.cos(y * 9) * 0.17, y + 0.2, z + Math.sin(y * 9) * 0.17, 5));
  }
  // Canopy: a frame, a red and gold cloth roof with a crown, and torans on all four sides
  k.parts.push(bx(5.4, 0.12, 4.1, GOLD, 0, 3.5, -0.65));
  k.parts.push(tint(new THREE.ConeGeometry(3.4, 1.4, 4, 1, true).rotateY(Math.PI / 4).scale(1.2, 1, 0.92).translate(0, 4.3, -0.65), MAROON), cone(0.25, 0.6, GOLD, 0, 5, -0.65, 8));
  for (const z of [-2.65, 1.35]) {
    toran(k, -2.5, 2.5, 3.45, z);
    for (let x = -2.3; x <= 2.3; x += 0.38) ladi(k, x, 3.42, z, 0.75);
  }
  for (const x of [-2.65, 2.65]) for (let z = -2.3; z <= 1.1; z += 0.4) ladi(k, x, 3.42, z, 0.75);
  // The havan kund (a stepped brick fire pit), the fire, the priest's thali and kalash
  k.parts.push(bx(0.7, 0.12, 0.7, 0xa04000, 0, 0.2, -0.8), bx(0.5, 0.12, 0.5, 0xb5651d, 0, 0.32, -0.8));
  k.glow.push(cone(0.16, 0.42, 0xff8c1a, 0, 0.44, -0.8, 7), cone(0.09, 0.3, 0xffe066, 0, 0.44, -0.8, 6));
  k.parts.push(cyl(0.22, 0.03, GOLD, 0.7, 0.2, -1.6, 16), cyl(0.12, 0.25, GOLD, -0.7, 0.2, -1.6, 12, 0.08), ball(0.1, 0xf1c40f, -0.7, 0.55, -1.6));
  // Low seats for the couple and the priest
  for (const x of [-0.4, 0.4]) k.parts.push(bx(0.5, 0.1, 0.4, MAROON, x, 0.2, -0.05));
  k.parts.push(bx(0.6, 0.1, 0.5, 0xf1c40f, 0, 0.2, -1.6));
  // Both families' chairs in front, either side of the aisle (the bride's side and the groom's side)
  for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
    chair(k, -1.4 - i * 0.6, 3.6 + row * 1.0, 0, 0xc0392b, GOLD);
    chair(k, 1.4 + i * 0.6, 3.6 + row * 1.0, 0, 0xc0392b, GOLD);
  }
  // The aisle carpet and a flower arch at the entrance
  k.parts.push(bx(1.6, 0.02, 7.2, MAROON, 0, 0, 5.2));
  for (const x of [-1.2, 1.2]) k.parts.push(cyl(0.1, 2.8, WHITE, x, 0, 8.8, 10));
  festoon(k, [-1.2, 2.8, 8.8], [1.2, 2.8, 8.8], -0.55, 0.08);
  // The shehnai and tabla players' durrie to one side
  k.parts.push(bx(2, 0.02, 1.4, 0x2471a3, -5, 0, -1.5), cyl(0.12, 0.2, 0x5d4037, -4.7, 0.02, -1.4, 12), cyl(0.1, 0.18, 0x5d4037, -4.45, 0.02, -1.4, 12));
  k.parts.push(tint(new THREE.CylinderGeometry(0.06, 0.015, 0.5, 8).rotateX(Math.PI / 2.5).translate(-5.4, 0.35, -1.4), 0x6e2c00));
  // Banana-leaf buffet line behind the guests
  k.parts.push(bx(5, 0.75, 0.7, WHITE, 0, 0, 11));
  for (let x = -2.2; x <= 2.2; x += 0.55) k.parts.push(cyl(0.2, 0.15, 0xbdc3c7, x, 0.75, 11, 12));
  k.solids.push({ x: 0, y: 0.4, z: 11, hx: 2.5, hy: 0.4, hz: 0.35 });
  return k;
}

// ------------------------------------------------------------------------------------------ church
/** Mount Mary: the basilica's twin-spired front behind a forecourt laid out for the vows. */
function church(): Kit {
  const k: Kit = { parts: [], glow: [], solids: [], boards: [] };
  const STONE = 0xe8e2d4, TRIM = 0xc9c0ad, ROOF = 0x8d5b4c;
  const fz = -9; // the facade's front
  // Steps up to the doors
  for (let i = 0; i < 4; i++) k.parts.push(bx(8 - i * 0.6, 0.18, 0.5, TRIM, 0, i * 0.18, fz + 2 - i * 0.5));
  k.solids.push({ x: 0, y: 0.36, z: fz + 1.25, hx: 4, hy: 0.36, hz: 1 });
  // The front: a gabled centre between two square towers with spires
  k.parts.push(bx(9, 13, 1.2, STONE, 0, 0, fz - 0.6));
  k.parts.push(prism(9.4, 3.4, 1.2, STONE, 0, 13, fz - 0.6));
  for (const x of [-6.2, 6.2]) {
    k.parts.push(bx(3.4, 19, 3.4, STONE, x, 0, fz - 1.7), bx(3.6, 0.3, 3.6, TRIM, x, 13, fz - 1.7), bx(3.6, 0.3, 3.6, TRIM, x, 19, fz - 1.7));
    k.parts.push(cone(2.0, 8, STONE, x, 19.3, fz - 1.7, 8), ball(0.3, GOLD, x, 27.6, fz - 1.7), bx(0.12, 1.2, 0.12, GOLD, x, 27.8, fz - 1.7), bx(0.7, 0.12, 0.12, GOLD, x, 28.4, fz - 1.7));
    for (const y of [4, 9, 15.5]) k.parts.push(bx(0.9, 2.4, 0.1, 0x2c3e50, x, y, fz + 0.02));
    k.solids.push({ x, y: 9.5, z: fz - 1.7, hx: 1.7, hy: 9.5, hz: 1.7 });
  }
  k.solids.push({ x: 0, y: 6.5, z: fz - 0.6, hx: 4.5, hy: 6.5, hz: 0.6 });
  // The nave behind, with its pitched roof
  k.parts.push(bx(10, 9, 18, STONE, 0, 0, fz - 10.2), prism(11, 3.4, 18.4, ROOF, 0, 9, fz - 10.2));
  k.solids.push({ x: 0, y: 4.5, z: fz - 10.2, hx: 5, hy: 4.5, hz: 9 });
  // The pointed-arch doorway, the rose window (lit), the cross on the gable
  k.parts.push(bx(2.4, 4.2, 0.1, 0x3e2723, 0, 0.72, fz + 0.02), prism(2.4, 1.4, 0.1, 0x3e2723, 0, 4.92, fz + 0.02));
  k.parts.push(prism(3, 1.8, 0.14, TRIM, 0, 4.92, fz - 0.02), bx(3, 4.2, 0.14, TRIM, 0, 0.72, fz - 0.02));
  const rose = board(3, 3, (c, W) => {
    c.fillStyle = '#1a1a40';
    c.fillRect(0, 0, W, W);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      c.fillStyle = ['#2e86de', '#c0392b', '#f1c40f', '#27ae60'][i % 4];
      c.beginPath();
      c.moveTo(W / 2, W / 2);
      c.arc(W / 2, W / 2, W * 0.46, a, a + Math.PI / 9);
      c.fill();
    }
    c.fillStyle = '#f5e6b0';
    c.beginPath();
    c.arc(W / 2, W / 2, W * 0.12, 0, Math.PI * 2);
    c.fill();
    c.globalCompositeOperation = 'destination-in';
    c.beginPath();
    c.arc(W / 2, W / 2, W * 0.48, 0, Math.PI * 2);
    c.fill();
  }, true);
  (rose.material as THREE.MeshBasicMaterial).transparent = true;
  rose.position.set(0, 9, fz + 0.03);
  k.boards.push(rose);
  k.parts.push(bx(0.16, 1.4, 0.16, GOLD, 0, 16.2, fz - 0.6), bx(0.8, 0.16, 0.16, GOLD, 0, 16.9, fz - 0.6));
  // Forecourt: a white aisle runner, flower stands, white chairs for the guests
  k.parts.push(bx(1.5, 0.02, 12, WHITE, 0, 0, 2.5));
  for (let row = 0; row < 4; row++) for (let i = 0; i < 4; i++) {
    chair(k, -1.6 - i * 0.6, 2.4 + row * 1.1, 0, WHITE, 0xbdc3c7);
    chair(k, 1.6 + i * 0.6, 2.4 + row * 1.1, 0, WHITE, 0xbdc3c7);
  }
  for (let row = 0; row < 4; row++) for (const x of [-0.95, 0.95]) {
    const z = 2.4 + row * 1.1;
    k.parts.push(cyl(0.025, 1, GOLD, x, 0, z, 6), ball(0.16, row % 2 ? 0xffffff : 0xf8c8dc, x, 1.1, z));
  }
  // The altar table behind Father D'Souza: white cloth, a cross, candles; a flower arch over the couple
  k.parts.push(bx(1.8, 0.9, 0.7, WHITE, 0, 0, -2.5), bx(1.9, 0.02, 0.8, GOLD, 0, 0.9, -2.5), bx(0.05, 0.5, 0.05, GOLD, 0, 0.92, -2.7), bx(0.25, 0.05, 0.05, GOLD, 0, 1.25, -2.7));
  for (const x of [-0.7, -0.45, 0.45, 0.7]) {
    k.parts.push(cyl(0.025, 0.28, WHITE, x, 0.92, -2.5, 8));
    k.glow.push(cone(0.018, 0.06, 0xffd27a, x, 1.2, -2.5, 6));
  }
  k.solids.push({ x: 0, y: 0.45, z: -2.5, hx: 0.9, hy: 0.45, hz: 0.35 });
  // The flower arch stands just behind the couple, framing them and the priest, clear of the close-up cameras.
  for (const x of [-1.6, 1.6]) k.parts.push(cyl(0.06, 2.5, WHITE, x, 0, -0.9, 8));
  festoon(k, [-1.6, 2.5, -0.9], [1.6, 2.5, -0.9], -0.7, 0.08, false, [0xffffff, 0xf8c8dc, 0xffffff, 0xd5f5e3]);
  // Candle stands along the steps
  for (const x of [-3.5, 3.5]) {
    k.parts.push(cyl(0.05, 1.3, GOLD, x, 0, fz + 3, 8));
    k.glow.push(cone(0.03, 0.08, 0xffd27a, x, 1.42, fz + 3, 6));
  }
  return k;
}

// ------------------------------------------------------------------------------------------ reception
/** The reception lawn outside the Dome: the Dome itself behind, a stage, a lit canopy, tables and counters. */
function reception(): Kit {
  const k: Kit = { parts: [], glow: [], solids: [], boards: [] };
  // The lawn itself (the plot is bare earth on the map)
  k.parts.push(bx(30, 0.03, 26, 0x4a7a32, 0, 0, 1.5));
  // The Dome behind the stage: a white drum and shallow dome, lit round its base
  k.parts.push(cyl(13, 4, 0xe9ecef, 0, 0, -26, 40), tint(new THREE.SphereGeometry(13.5, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1).translate(0, 4, -26), 0xf4f6f7));
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    k.glow.push(tint(new THREE.BoxGeometry(0.6, 0.25, 0.1).rotateY(a).translate(Math.sin(a) * 13.05, 3.5, -26 + Math.cos(a) * 13.05), 0x9ad0ff));
  }
  k.solids.push({ x: 0, y: 6, z: -26, hx: 9.2, hy: 6, hz: 9.2 });
  // Stage with the couple's sofa and a lit backdrop
  k.parts.push(bx(10, 0.6, 4, 0x1c1c28, 0, 0, -8), bx(10.05, 0.55, 0.04, GOLD, 0, 0, -6));
  k.solids.push({ x: 0, y: 0.3, z: -8, hx: 5, hy: 0.3, hz: 2 });
  const bd = backdrop('S ♥ A', 'WELCOME TO OUR RECEPTION', '#0e2a47', '#f7e7b0');
  bd.position.set(0, 2.9, -9.85);
  k.boards.push(bd);
  k.parts.push(bx(7.6, 3.6, 0.12, GOLD, 0, 1.1, -9.95));
  k.parts.push(bx(2.4, 0.45, 0.8, 0xf5f0e1, 0, 0.6, -8.6), bx(2.4, 0.6, 0.2, 0xf5f0e1, 0, 1.05, -9), bx(0.25, 0.35, 0.8, GOLD, -1.25, 0.6, -8.6), bx(0.25, 0.35, 0.8, GOLD, 1.25, 0.6, -8.6));
  for (const x of [-4.4, 4.4]) k.parts.push(cyl(0.35, 1.4, WHITE, x, 0.6, -7.2, 14), ball(0.55, 0xf8c8dc, x, 2.4, -7.2, 10));
  // Dance floor (white tiles, unlit edge) and the light canopy: poles round the lawn with strings to a centre mast
  for (let i = -4; i < 4; i++) for (let j = -3; j < 4; j++) k.parts.push(bx(0.98, 0.03, 0.98, (i + j) % 2 ? 0xffffff : 0xe0e0e0, i + 0.5, 0, j));
  k.parts.push(cyl(0.1, 7, 0xbdc3c7, 0, 0, -3.5, 8));
  const warm = [0xfff1b0, 0xffe08a, 0xfff7d6];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, px = Math.sin(a) * 12, pz = Math.cos(a) * 10;
    k.parts.push(cyl(0.06, 4.2, 0x95a5a6, px, 0, pz, 6));
    festoon(k, [px, 4.2, pz], [0, 6.9, -3.5], 0.6, 0.35, true, warm);
  }
  // Round tables round the floor, out of the way of the guests standing near it
  for (const [x, z] of [[-8, -2], [-8, 2.5], [-7.5, 7], [8, -2], [8, 2.5], [7.5, 7], [-3, 8.5], [3, 8.5]] as const) {
    roundTable(k, x, z, WHITE, 6);
    k.glow.push(cyl(0.04, 0.08, 0xffd27a, x, 0.82, z + 0.3, 8));
  }
  // Fatima Aunty's kheema counter and the dessert counter, with chafing dishes and boards
  for (const [x, label, bg] of [[-11.5, "FATIMA'S KHEEMA PAV", '#7a1f2b'], [11.5, 'JALEBI · RABDI · KULFI', '#1e5631']] as const) {
    k.parts.push(bx(1, 0.9, 4.2, WHITE, x, 0, 1), bx(1.1, 0.05, 4.3, GOLD, x, 0.9, 1));
    for (let z = -0.4; z <= 2.4; z += 0.7) k.parts.push(cyl(0.22, 0.18, 0xc8ccd0, x, 0.95, z, 14), cyl(0.2, 0.06, 0xdfe4ea, x, 1.13, z, 14, 0.12));
    k.solids.push({ x, y: 0.45, z: 1, hx: 0.5, hy: 0.45, hz: 2.1 });
    const sign = board(2.4, 0.5, (c, W, H) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#ffe9b0';
      c.textAlign = 'center';
      c.font = `800 ${Math.round(H * 0.5)}px system-ui, sans-serif`;
      c.fillText(label, W / 2, H * 0.68);
    });
    sign.position.set(x + (x < 0 ? -0.2 : 0.2), 2.1, 1);
    sign.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
    k.boards.push(sign);
    k.parts.push(bx(0.06, 2.3, 0.06, GOLD, x + (x < 0 ? -0.3 : 0.3), 0, -0.1), bx(0.06, 2.3, 0.06, GOLD, x + (x < 0 ? -0.3 : 0.3), 0, 2.1));
  }
  // A flower-arch entrance at the front of the lawn
  for (const x of [-1.8, 1.8]) k.parts.push(cyl(0.14, 3.2, WHITE, x, 0, 12, 10));
  festoon(k, [-1.8, 3.2, 12], [1.8, 3.2, 12], -0.7, 0.09, false, [0xffffff, 0xf8c8dc, 0xe84393]);
  return k;
}

// ------------------------------------------------------------------------------------------ the sets
/** `turn` must equal the scene's `turn` in shared/src/story/wedding.ts, so the cameras and the set agree. */
const SETS: { id: string; place: string; quest: string; turn: number; build: () => Kit }[] = [
  { id: 'haldi', place: 'terrace', quest: 'w2_haldi', turn: 0, build: haldi },
  { id: 'sangeet', place: 'sangeet_hall', quest: 'w3_sangeet', turn: 0, build: sangeet },
  { id: 'mandap', place: 'wedding_mandap', quest: 'w4_mandap', turn: 0, build: mandap },
  { id: 'church', place: 'mount_mary', quest: 'w5_church', turn: -Math.PI / 2, build: church },
  { id: 'reception', place: 'reception_hall', quest: 'w6_reception', turn: Math.PI, build: reception },
];

const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 });
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

export class WeddingSets {
  private live = new Map<string, { group: THREE.Group; bodies: RAPIER.RigidBody[] }>();

  constructor(
    private scene: THREE.Scene,
    private physics: Physics,
    private place: (id: string) => THREE.Vector3 | null,
    private groundAt: (x: number, z: number, fromY?: number) => number,
    /** True while the quest is under way (started, not done). */
    private active: (quest: string) => boolean,
  ) {}

  update(player: THREE.Vector3) {
    for (const def of SETS) {
      const p = this.place(def.place);
      const want = !!p && this.active(def.quest) && Math.hypot(p.x - player.x, p.z - player.z) < 600;
      const have = this.live.get(def.id);
      if (want && !have) this.build(def, p!);
      else if (!want && have) this.takeDown(def.id);
    }
  }

  private build(def: (typeof SETS)[number], at: THREE.Vector3) {
    const k = def.build();
    const group = new THREE.Group();
    group.name = `wedding set ${def.id}`;
    // Extrusions come non-indexed and the primitives indexed; mergeGeometries wants one kind.
    const flat = (list: Geo[]) => list.map((g) => (g.index ? g.toNonIndexed() : g));
    const solid = mergeGeometries(flat(k.parts))!;
    const mesh = new THREE.Mesh(solid, solidMat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    if (k.glow.length) group.add(new THREE.Mesh(mergeGeometries(flat(k.glow))!, glowMat));
    for (const p of [...k.parts, ...k.glow]) p.dispose();
    for (const b of k.boards) group.add(b);
    // The terrace has its own height in the place data; elsewhere the set stands on the ground.
    const y = at.y > 0.5 ? at.y : this.groundAt(at.x, at.z, 3);
    group.position.set(at.x, y, at.z);
    group.rotation.y = def.turn;
    this.scene.add(group);
    const c = Math.cos(def.turn), s = Math.sin(def.turn);
    const bodies = k.solids.map((b) => this.physics.addStaticBox(at.x + b.x * c + b.z * s, y + b.y, at.z - b.x * s + b.z * c, b.hx, b.hy, b.hz, def.turn));
    this.live.set(def.id, { group, bodies });
  }

  private takeDown(id: string) {
    const set = this.live.get(id)!;
    set.group.removeFromParent();
    set.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      // The two shared materials stay; boards own theirs.
      if (o.material !== solidMat && o.material !== glowMat) {
        (o.material as THREE.MeshStandardMaterial).map?.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    for (const b of set.bodies) this.physics.remove(b);
    this.live.delete(id);
  }
}
