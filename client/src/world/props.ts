import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Street furniture and decoration assets shared by every chunk: shopfront and hoarding texture atlases,
 * street lamps, light pools and leaf-card trees. Everything is generated procedurally.
 */

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- shopfronts
export const SHOP_COLS = 4;
export const SHOP_ROWS = 4;
/** Height of the ground-floor shop band in metres. */
export const SHOP_HEIGHT = 4.2;

const SHOP_NAMES = [
  ['SHREE GANESH', 'GENERAL STORES'], ['MUMBAI MEDICAL', 'CHEMIST & DRUGGIST'], ['SAI KIRANA', 'PROVISION STORE'],
  ['AMAR JUICE', 'CENTRE'], ['LUCKY', 'RESTAURANT'], ['ASHOK', 'VADA PAV'], ['NEW INDIA', 'TAILORS'],
  ['PATEL', 'ELECTRONICS'], ['KRISHNA', 'SWEETS & FARSAN'], ['ROYAL', 'MOBILE SHOPPE'], ['STAR', 'HAIR SALOON'],
  ['GOMANTAK', 'BHOJANALAYA'], ['JAI HIND', 'HARDWARE'], ['BOMBAY', 'BAKERY'], ['LAXMI', 'JEWELLERS'], ['IRANI', 'CAFE'],
];
const SIGN_COLORS = ['#c1121f', '#0a9396', '#f4a261', '#2a9d8f', '#e9c46a', '#264653', '#7b2cbf', '#d62828', '#1d3557', '#ff7f11', '#2b9348', '#9d0208'];

function shopAtlas() {
  const cell = 256;
  const [c, ctx] = canvas(cell * SHOP_COLS, cell * SHOP_ROWS);
  const [e, ectx] = canvas(cell * SHOP_COLS, cell * SHOP_ROWS);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, e.width, e.height);
  const r = rand(77);
  for (let i = 0; i < SHOP_COLS * SHOP_ROWS; i++) {
    const x0 = (i % SHOP_COLS) * cell, y0 = Math.floor(i / SHOP_COLS) * cell;
    const [name, sub] = SHOP_NAMES[i % SHOP_NAMES.length];
    const col = SIGN_COLORS[Math.floor(r() * SIGN_COLORS.length)];
    // Wall behind
    ctx.fillStyle = '#8a8378';
    ctx.fillRect(x0, y0, cell, cell);
    // Signboard band (top 28%)
    const sh = cell * 0.28;
    ctx.fillStyle = col;
    ctx.fillRect(x0 + 4, y0 + 6, cell - 8, sh);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x0 + 4, y0 + 6, cell - 8, sh * 0.35);
    const light = col === '#e9c46a' || col === '#f4a261';
    ctx.fillStyle = light ? '#1b1b1b' : '#fff8e7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 34px Inter, Arial, sans-serif';
    ctx.fillText(name, x0 + cell / 2, y0 + 6 + sh * 0.42, cell - 20);
    ctx.font = '600 15px Inter, Arial, sans-serif';
    ctx.fillText(sub, x0 + cell / 2, y0 + 6 + sh * 0.8, cell - 24);
    // Sign glow at night
    ectx.fillStyle = col;
    ectx.globalAlpha = 0.8;
    ectx.fillRect(x0 + 4, y0 + 6, cell - 8, sh);
    ectx.globalAlpha = 1;

    // Opening
    const oy = y0 + sh + 14, oh = cell - sh - 20;
    const shutter = r() < 0.35;
    if (shutter) {
      // Rolling shutter, partly up
      const up = 0.25 + r() * 0.5;
      ctx.fillStyle = '#2b2620';
      ctx.fillRect(x0 + 10, oy, cell - 20, oh);
      ctx.fillStyle = '#a7a39b';
      ctx.fillRect(x0 + 10, oy, cell - 20, oh * up);
      ctx.strokeStyle = 'rgba(60,60,60,0.5)';
      for (let y = oy; y < oy + oh * up; y += 6) {
        ctx.beginPath(); ctx.moveTo(x0 + 10, y); ctx.lineTo(x0 + cell - 10, y); ctx.stroke();
      }
    } else {
      // Open shop: interior with shelves of colourful goods
      ctx.fillStyle = '#3a2f25';
      ctx.fillRect(x0 + 10, oy, cell - 20, oh);
      for (let s = 0; s < 4; s++) {
        const sy = oy + 12 + s * (oh / 4.4);
        ctx.fillStyle = '#5b4632';
        ctx.fillRect(x0 + 14, sy + 18, cell - 28, 4);
        for (let k = 0; k < 14; k++) {
          ctx.fillStyle = `hsl(${Math.floor(r() * 360)},${50 + r() * 40}%,${40 + r() * 30}%)`;
          ctx.fillRect(x0 + 16 + k * ((cell - 32) / 14), sy + 2 + r() * 6, (cell - 32) / 14 - 3, 16 - r() * 6);
        }
      }
      // Counter
      ctx.fillStyle = '#6d5a45';
      ctx.fillRect(x0 + 10, oy + oh * 0.72, cell - 20, oh * 0.28);
      ectx.fillStyle = r() < 0.6 ? '#ffd9a0' : '#e8f4ff';
      ectx.globalAlpha = 0.55;
      ectx.fillRect(x0 + 10, oy, cell - 20, oh * 0.72);
      ectx.globalAlpha = 1;
    }
    // Pillars
    ctx.fillStyle = '#9c958a';
    ctx.fillRect(x0, y0, 10, cell);
    ctx.fillRect(x0 + cell - 10, y0, 10, cell);
  }
  return { map: tex(c), emissive: tex(e) };
}

// ---------------------------------------------------------------- hoardings
export const AD_COLS = 2;
export const AD_ROWS = 4;
const ADS: { bg: string[]; title: string; line: string; fg: string }[] = [
  { bg: ['#ff9f1c', '#d00000'], title: 'KESARI CHAI', line: 'Har ghoont mein Mumbai', fg: '#fff' },
  { bg: ['#0b132b', '#3a86ff'], title: 'ZAPPY 5G', line: 'Unlimited data · ₹199/mo', fg: '#fff' },
  { bg: ['#06d6a0', '#118ab2'], title: 'BOMBAY COLA', line: 'Thanda matlab Bombay', fg: '#fff' },
  { bg: ['#f72585', '#7209b7'], title: 'RANGOLI SAREES', line: 'Dadar · Since 1962', fg: '#fff' },
  { bg: ['#14213d', '#fca311'], title: 'DHOOM BIKES', line: 'Ride the city', fg: '#fff' },
  { bg: ['#2b9348', '#007f5f'], title: 'BKC BANK', line: 'Home loans at 7.9%', fg: '#fff' },
  { bg: ['#ffbe0b', '#fb5607'], title: 'MITHAI MAHAL', line: 'Diwali special boxes', fg: '#2b2b2b' },
  { bg: ['#000814', '#e63946'], title: 'SUNRISE CINEMA', line: 'Now showing: SHER-E-BOMBAY', fg: '#fff' },
];

function adAtlas() {
  const w = 512, h = 192;
  const [c, ctx] = canvas(w * AD_COLS, h * AD_ROWS);
  ADS.forEach((ad, i) => {
    const x0 = (i % AD_COLS) * w, y0 = Math.floor(i / AD_COLS) * h;
    const g = ctx.createLinearGradient(x0, y0, x0 + w, y0 + h);
    g.addColorStop(0, ad.bg[0]);
    g.addColorStop(1, ad.bg[1]);
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.arc(x0 + w * 0.85, y0 + h * 0.3, h * 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ad.fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 62px Inter, Arial, sans-serif';
    ctx.fillText(ad.title, x0 + 28, y0 + h * 0.42, w - 56);
    ctx.font = '600 26px Inter, Arial, sans-serif';
    ctx.fillText(ad.line, x0 + 30, y0 + h * 0.75, w - 60);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 6;
    ctx.strokeRect(x0 + 3, y0 + 3, w - 6, h - 6);
  });
  return tex(c);
}

// ---------------------------------------------------------------- trees
function leafCanvas() {
  const [c, ctx] = canvas(256, 256);
  const r = rand(5);
  for (let i = 0; i < 420; i++) {
    const x = 20 + r() * 216, y = 20 + r() * 216;
    const dx = x - 128, dy = y - 128;
    if (dx * dx + dy * dy > 112 * 112) continue;
    ctx.fillStyle = `hsl(${85 + r() * 40},${35 + r() * 30}%,${18 + r() * 28}%)`;
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + r() * 6, 2 + r() * 3, r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  return tex(c);
}

function treeGeometry() {
  const r = rand(11);
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.32, 4.2, 7);
  trunk.translate(0, 2.1, 0);
  parts.push(trunk);
  // A few main branches
  for (let i = 0; i < 4; i++) {
    const b = new THREE.CylinderGeometry(0.06, 0.12, 2.4, 5);
    b.translate(0, 1.2, 0);
    b.rotateZ(0.7 + r() * 0.4);
    b.rotateY((i / 4) * Math.PI * 2 + r());
    b.translate(0, 3.4, 0);
    parts.push(b);
  }
  const wood = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  wood.deleteAttribute('uv');

  // Crown: leaf cards scattered on an ellipsoid shell
  const cards: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 34; i++) {
    const q = new THREE.PlaneGeometry(2.6, 2.6);
    const dir = new THREE.Vector3().randomDirection();
    dir.y = Math.abs(dir.y) * 0.8 + 0.1;
    const p = dir.clone().multiply(new THREE.Vector3(2.6, 1.6, 2.6)).multiplyScalar(0.55 + r() * 0.45);
    q.lookAt(dir);
    q.rotateY(r() * 6);
    q.translate(p.x, 5.4 + p.y, p.z);
    cards.push(q);
  }
  const leaves = mergeGeometries(cards)!;
  // Point leaf normals outward from the crown centre for softer, rounder lighting
  const pos = leaves.attributes.position, nor = leaves.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i) - 5.4, pos.getZ(i)).normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  return { wood, leaves };
}

// ---------------------------------------------------------------- lamps
function lampGeometry() {
  const pole = new THREE.CylinderGeometry(0.07, 0.11, 8, 6);
  pole.translate(0, 4, 0);
  const arm = new THREE.CylinderGeometry(0.05, 0.05, 2.2, 5);
  arm.rotateZ(Math.PI / 2);
  arm.translate(1.0, 7.9, 0);
  const base = new THREE.CylinderGeometry(0.18, 0.22, 0.6, 6);
  base.translate(0, 0.3, 0);
  const frame = mergeGeometries([pole, arm, base].map((g) => g.toNonIndexed()))!;
  frame.deleteAttribute('uv');
  const head = new THREE.BoxGeometry(0.7, 0.16, 0.32);
  head.translate(2.0, 7.85, 0);
  return { frame, head };
}

function glowCanvas() {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,200,120,0.85)');
  g.addColorStop(0.4, 'rgba(255,170,80,0.35)');
  g.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return tex(c);
}

export interface PropAssets {
  shop: THREE.MeshStandardMaterial;
  ads: THREE.MeshStandardMaterial;
  hoardingFrame: THREE.MeshStandardMaterial;
  sidewalk: THREE.MeshStandardMaterial;
  parapet: THREE.MeshStandardMaterial;
  tree: { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry; woodMat: THREE.Material; leafMat: THREE.MeshStandardMaterial };
  lamp: { frame: THREE.BufferGeometry; head: THREE.BufferGeometry; frameMat: THREE.Material; headMat: THREE.MeshStandardMaterial };
  glow: { geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial };
  setNight(n: number): void;
}

export function createProps(footwayMap: THREE.Texture): PropAssets {
  const atlas = shopAtlas();
  const shop = new THREE.MeshStandardMaterial({
    map: atlas.map, emissiveMap: atlas.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85,
  });
  const ads = new THREE.MeshStandardMaterial({ map: adAtlas(), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 });
  ads.emissiveMap = ads.map;
  const hoardingFrame = new THREE.MeshStandardMaterial({ color: 0x3b3f44, metalness: 0.6, roughness: 0.5 });
  const sidewalk = new THREE.MeshStandardMaterial({ map: footwayMap, color: 0xd8d0c4, roughness: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const parapet = new THREE.MeshStandardMaterial({ color: 0xbdb6aa, roughness: 0.95 });

  const t = treeGeometry();
  const leafMat = new THREE.MeshStandardMaterial({ map: leafCanvas(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3828, roughness: 1 });

  const l = lampGeometry();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x55595e, metalness: 0.7, roughness: 0.45 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, emissive: 0xffc27a, emissiveIntensity: 0 });

  const glowGeo = new THREE.PlaneGeometry(14, 14);
  glowGeo.rotateX(-Math.PI / 2);
  const glowMat = new THREE.MeshBasicMaterial({
    map: glowCanvas(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });

  return {
    shop, ads, hoardingFrame, sidewalk, parapet,
    tree: { wood: t.wood, leaves: t.leaves, woodMat, leafMat },
    lamp: { frame: l.frame, head: l.head, frameMat, headMat },
    glow: { geo: glowGeo, mat: glowMat },
    setNight(n) {
      shop.emissiveIntensity = n * 1.3;
      ads.emissiveIntensity = n * 0.55;
      headMat.emissiveIntensity = n * 4;
      glowMat.opacity = n * 0.9;
    },
  };
}
