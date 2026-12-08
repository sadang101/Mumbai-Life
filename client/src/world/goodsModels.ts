import * as THREE from 'three';

/**
 * A kit of shop goods, low-poly but recognisable, with a Mumbai flavour: kirana stock, clothes, and the
 * extras a mall needs (TVs, jewellery, perfume, books). No image files and no real brands: packets carry
 * generic labels ("ATTA", "BASMATI", "GLUCO BISCUITS") drawn on one canvas atlas.
 *
 * Every piece is emitted as non-indexed geometry with position, normal, uv and colour, in the caller's
 * local space, to a sink that gets (material, geometry). All the materials are shared module-level ones,
 * so a shop merges to three draw calls: `goods` (vertex colour x atlas), `shiny` (metal, vertex colour) and
 * `glass` (transparent). Anything merged per material works with them directly.
 *
 * Frame of one unit: base centre at the origin, front faces +z, y up. The HANGING kinds (see isHanging) are
 * the exception: the hook's top is the origin, and the goods hang down to y = -h (goodsSize(kind).h is the
 * hang length). The rail height is the caller's job: place the rail at y and put the unit at y.
 */

export type GoodsSink = (mat: THREE.Material, g: THREE.BufferGeometry) => void;
export type GoodsKind =
  // kirana
  | 'rice_sack' | 'atta_bag' | 'dal_packet' | 'sugar_packet' | 'tea_box' | 'masala_box' | 'oil_bottle' | 'oil_tin'
  | 'poha_packet' | 'biscuit_packet' | 'chips_strip' | 'pav_tray' | 'milk_packet' | 'egg_tray' | 'onion_basket'
  | 'potato_basket' | 'tomato_crate' | 'veg_crate' | 'coconut_pile' | 'banana_bunch' | 'soap_bar' | 'water_bottle'
  | 'soft_drink' | 'sweets_jar'
  // clothes
  | 'shirt_hanger' | 'kurta_hanger' | 'saree_hanger' | 'dress_hanger' | 'tshirt_folded' | 'jeans_folded'
  | 'saree_stack' | 'shoe_pair' | 'sandal_pair' | 'mannequin_male' | 'mannequin_female'
  // mall extras
  | 'tv' | 'phone_display' | 'laptop' | 'headphones' | 'necklace_set' | 'bangle_stack' | 'ring_tray'
  | 'perfume_bottle' | 'lipstick_stand' | 'cream_jar' | 'handbag' | 'watch_tray' | 'book_row' | 'toy_box';

/** Kinds that hang from a hook at the origin (the unit extends from y = 0 down to y = -h). */
const HANGING = new Set<GoodsKind>(['chips_strip', 'shirt_hanger', 'kurta_hanger', 'saree_hanger', 'dress_hanger']);
export const isHanging = (kind: GoodsKind) => HANGING.has(kind);

const SIZES: Record<GoodsKind, [number, number, number]> = {
  rice_sack: [0.46, 0.72, 0.26], atta_bag: [0.3, 0.46, 0.12], dal_packet: [0.14, 0.2, 0.05], sugar_packet: [0.14, 0.2, 0.06],
  tea_box: [0.11, 0.17, 0.07], masala_box: [0.09, 0.12, 0.06], oil_bottle: [0.1, 0.3, 0.1], oil_tin: [0.24, 0.36, 0.2],
  poha_packet: [0.16, 0.24, 0.05], biscuit_packet: [0.14, 0.2, 0.04], chips_strip: [0.2, 0.5, 0.04], pav_tray: [0.5, 0.12, 0.36],
  milk_packet: [0.1, 0.16, 0.05], egg_tray: [0.3, 0.08, 0.3], onion_basket: [0.42, 0.26, 0.42], potato_basket: [0.42, 0.26, 0.42],
  tomato_crate: [0.5, 0.22, 0.36], veg_crate: [0.5, 0.26, 0.36], coconut_pile: [0.46, 0.3, 0.46], banana_bunch: [0.3, 0.36, 0.26],
  soap_bar: [0.09, 0.03, 0.06], water_bottle: [0.08, 0.26, 0.08], soft_drink: [0.07, 0.22, 0.07], sweets_jar: [0.2, 0.28, 0.2],
  shirt_hanger: [0.5, 0.72, 0.1], kurta_hanger: [0.5, 1.0, 0.1], saree_hanger: [0.5, 1.2, 0.12], dress_hanger: [0.46, 1.0, 0.12],
  tshirt_folded: [0.32, 0.06, 0.28], jeans_folded: [0.3, 0.1, 0.34], saree_stack: [0.5, 0.3, 0.36], shoe_pair: [0.3, 0.12, 0.3],
  sandal_pair: [0.28, 0.05, 0.28], mannequin_male: [0.55, 1.85, 0.3], mannequin_female: [0.5, 1.8, 0.28],
  tv: [0.96, 0.58, 0.1], phone_display: [0.1, 0.16, 0.08], laptop: [0.34, 0.24, 0.26], headphones: [0.2, 0.24, 0.12],
  necklace_set: [0.28, 0.36, 0.14], bangle_stack: [0.1, 0.14, 0.1], ring_tray: [0.3, 0.05, 0.2], perfume_bottle: [0.08, 0.16, 0.05],
  lipstick_stand: [0.22, 0.12, 0.1], cream_jar: [0.08, 0.06, 0.08], handbag: [0.32, 0.26, 0.13], watch_tray: [0.3, 0.05, 0.2],
  book_row: [0.5, 0.27, 0.2], toy_box: [0.26, 0.32, 0.2],
};

/** Footprint of one unit in metres (w along x, h up, d along z). */
export function goodsSize(kind: GoodsKind): { w: number; h: number; d: number } {
  const [w, h, d] = SIZES[kind];
  return { w, h, d };
}

// ------------------------------------------------------------------------------------ the label atlas

const CELL = 128, GRID = 8;
const CELLS = {
  white: 0, atta: 1, basmati: 2, dal: 3, sugar: 4, tea: 5, masala: 6, oil: 7, poha: 8, biscuit: 9, chips: 10, milk: 11, soap: 12,
  water: 13, cola: 14, orange: 15, sweets: 16, stripes: 17, checks: 18, border: 19, print: 20, tv1: 21, tv2: 22, phone1: 23,
  phone2: 24, laptop: 25, spine: 26, perfume: 27, cream: 28, toy1: 29, toy2: 30, watch: 31, chips2: 32, wheat: 33, eggs: 34,
} as const;
type Cell = (typeof CELLS)[keyof typeof CELLS];

function drawAtlas() {
  const c = document.createElement('canvas');
  c.width = c.height = CELL * GRID;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  const at = (i: number, fn: () => void) => {
    g.save();
    g.translate((i % GRID) * CELL, Math.floor(i / GRID) * CELL);
    g.beginPath();
    g.rect(0, 0, CELL, CELL);
    g.clip();
    fn();
    g.restore();
  };
  const text = (s: string, y: number, size: number, col = '#fff', stroke = '') => {
    g.font = `800 ${size}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    while (g.measureText(s).width > CELL - 10 && size > 9) g.font = `800 ${--size}px Arial, sans-serif`;
    if (stroke) { g.lineWidth = 4; g.strokeStyle = stroke; g.strokeText(s, CELL / 2, y); }
    g.fillStyle = col;
    g.fillText(s, CELL / 2, y);
  };
  const grad = (a: string, b: string) => {
    const gr = g.createLinearGradient(0, 0, 0, CELL);
    gr.addColorStop(0, a);
    gr.addColorStop(1, b);
    g.fillStyle = gr;
    g.fillRect(0, 0, CELL, CELL);
  };
  /** A packet front: gradient, accent band, title, a line of small print and a round motif. */
  const pack = (i: number, a: string, b: string, title: string, sub: string, accent: string, motif: 'circle' | 'wheat' | 'wave' | 'leaf' | 'drop' = 'circle', tcol = '#fff') =>
    at(i, () => {
      grad(a, b);
      g.fillStyle = accent;
      g.fillRect(0, CELL * 0.62, CELL, CELL * 0.14);
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.beginPath();
      if (motif === 'circle') g.arc(CELL / 2, CELL * 0.24, 16, 0, 7);
      else if (motif === 'drop') { g.moveTo(CELL / 2, CELL * 0.1); g.quadraticCurveTo(CELL / 2 + 24, CELL * 0.3, CELL / 2, CELL * 0.36); g.quadraticCurveTo(CELL / 2 - 24, CELL * 0.3, CELL / 2, CELL * 0.1); }
      else if (motif === 'leaf') { g.ellipse(CELL / 2, CELL * 0.24, 10, 24, 0.6, 0, 7); g.ellipse(CELL / 2 + 6, CELL * 0.24, 10, 24, -0.6, 0, 7); }
      else if (motif === 'wheat') {
        for (let k = 0; k < 5; k++) { g.ellipse(CELL / 2 - 8, CELL * 0.1 + k * 9, 7, 4, -0.5, 0, 7); g.ellipse(CELL / 2 + 8, CELL * 0.1 + k * 9, 7, 4, 0.5, 0, 7); }
      } else { g.moveTo(10, CELL * 0.28); for (let x = 10; x < CELL - 10; x += 14) g.quadraticCurveTo(x + 7, CELL * 0.14, x + 14, CELL * 0.28); g.lineTo(CELL - 10, CELL * 0.4); g.lineTo(10, CELL * 0.4); }
      g.fill();
      text(title, CELL * 0.5 + 18, 26, tcol, 'rgba(0,0,0,0.35)');
      text(sub, CELL * 0.69, 13, tcol);
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.fillRect(14, CELL * 0.86, CELL - 28, 4);
      g.fillRect(24, CELL * 0.91, CELL - 48, 3);
    });
  pack(CELLS.atta, '#d9a441', '#a96b1c', 'ATTA', 'WHOLE WHEAT', '#2d5a2a', 'wheat');
  pack(CELLS.basmati, '#3f7d3b', '#1f4a24', 'BASMATI', 'LONG GRAIN RICE', '#d9a21b', 'leaf');
  pack(CELLS.dal, '#e08a2c', '#b4551a', 'TOOR DAL', 'SPLIT PIGEON PEAS', '#7a2e12', 'circle');
  pack(CELLS.sugar, '#f4f4f0', '#cfd8e6', 'SUGAR', 'FINE CRYSTAL', '#2d6cb4', 'circle', '#1d4a8a');
  pack(CELLS.tea, '#8b1c24', '#561016', 'CHAI', 'STRONG ASSAM TEA', '#d9a21b', 'leaf');
  pack(CELLS.masala, '#c0272d', '#7a1217', 'MASALA', 'GARAM MASALA', '#e8b31c', 'circle');
  pack(CELLS.oil, '#f1c40f', '#d99a0b', 'OIL', 'REFINED SUNFLOWER', '#2c7a3a', 'drop', '#3a2306');
  pack(CELLS.poha, '#f0d46a', '#c79a2c', 'POHA', 'THICK FLAKED RICE', '#b0361f', 'wheat', '#4a2a06');
  pack(CELLS.biscuit, '#2563a8', '#17406f', 'GLUCO', 'BISCUITS', '#f1c40f', 'circle');
  pack(CELLS.chips, '#d93a2b', '#a02015', 'CHIPS', 'MASALA CRUNCH', '#f1c40f', 'wave');
  pack(CELLS.chips2, '#3f9c4c', '#1f6a2e', 'CHIPS', 'SALTED WAFERS', '#f1c40f', 'wave');
  pack(CELLS.milk, '#3c84d6', '#1d56a0', 'MILK', 'TONED  500 ML', '#ffffff', 'drop');
  pack(CELLS.soap, '#e56a9c', '#b83a72', 'SOAP', 'ROSE & MILK', '#ffffff', 'circle');
  pack(CELLS.water, '#5ab4e6', '#2a82b8', 'WATER', 'PACKAGED 1 L', '#ffffff', 'drop');
  pack(CELLS.cola, '#a8161f', '#6a0c12', 'COLA', 'FIZZY DRINK', '#f1f1f1', 'wave');
  pack(CELLS.orange, '#f08a1c', '#c25a08', 'ORANGE', 'FIZZY DRINK', '#f1f1f1', 'wave');
  pack(CELLS.sweets, '#fff3d6', '#f0cf8a', 'MITHAI', 'FRESH SWEETS', '#b0361f', 'circle', '#7a2e12');
  pack(CELLS.wheat, '#e6c072', '#b98b34', 'ATTA', 'CHAKKI FRESH', '#2d5a2a', 'wheat');
  at(CELLS.eggs, () => { grad('#d9c7a0', '#b9a36e'); text('EGGS', 64, 26, '#5b4520'); });
  // Cloth patterns in greyscale: the vertex colour tints them
  at(CELLS.stripes, () => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, CELL, CELL);
    g.fillStyle = '#b9b9b9';
    for (let x = 6; x < CELL; x += 16) g.fillRect(x, 0, 6, CELL);
  });
  at(CELLS.checks, () => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, CELL, CELL);
    g.fillStyle = 'rgba(120,120,120,0.55)';
    for (let x = 0; x < CELL; x += 32) g.fillRect(x, 0, 14, CELL);
    for (let y = 0; y < CELL; y += 32) g.fillRect(0, y, CELL, 14);
  });
  at(CELLS.border, () => {
    // a saree: plain field, a zari border at the bottom and a pallu band at the top
    g.fillStyle = '#e8e8e8';
    g.fillRect(0, 0, CELL, CELL);
    g.fillStyle = '#9a9a9a';
    g.fillRect(0, CELL - 30, CELL, 30);
    g.fillStyle = '#fff';
    for (let x = 4; x < CELL; x += 10) { g.beginPath(); g.moveTo(x, CELL - 26); g.lineTo(x + 4, CELL - 14); g.lineTo(x - 4, CELL - 14); g.fill(); }
    g.fillStyle = '#c7c7c7';
    g.fillRect(0, 0, CELL, 20);
    for (let x = 4; x < CELL; x += 12) { g.fillStyle = '#fff'; g.fillRect(x, 6, 5, 5); }
  });
  at(CELLS.print, () => {
    g.fillStyle = '#f4f4f4';
    g.fillRect(0, 0, CELL, CELL);
    g.fillStyle = '#b8b8b8';
    for (let y = 8; y < CELL; y += 26) for (let x = (y / 26) % 2 ? 6 : 24; x < CELL; x += 36) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.fillStyle = '#8a8a8a'; g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fill(); g.fillStyle = '#b8b8b8'; }
  });
  // Screens
  at(CELLS.tv1, () => {
    grad('#2b78d1', '#12356b');
    g.fillStyle = '#3f9c4c';
    g.fillRect(0, CELL * 0.62, CELL, CELL * 0.38);
    g.fillStyle = '#e6c9a0';
    g.fillRect(CELL * 0.4, CELL * 0.6, CELL * 0.2, CELL * 0.06);
    g.fillStyle = '#fff';
    g.fillRect(8, 8, 46, 12);
    g.fillStyle = '#d9a21b';
    g.fillRect(8, CELL - 20, CELL - 16, 10);
  });
  at(CELLS.tv2, () => {
    const gr = g.createLinearGradient(0, 0, CELL, CELL);
    gr.addColorStop(0, '#e24d6f');
    gr.addColorStop(0.5, '#f0a21c');
    gr.addColorStop(1, '#3a62c4');
    g.fillStyle = gr;
    g.fillRect(0, 0, CELL, CELL);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(CELL * 0.7, CELL * 0.35, 18, 0, 7);
    g.fill();
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.moveTo(0, CELL); g.lineTo(CELL * 0.35, CELL * 0.55); g.lineTo(CELL * 0.6, CELL); g.fill();
  });
  at(CELLS.phone1, () => {
    grad('#1c2a4a', '#0d1426');
    const cols = ['#e24d4d', '#3fb47a', '#3a82e0', '#f0b21c', '#8a4ae0', '#e0709a', '#2fb6c4', '#f0702a'];
    for (let k = 0; k < 12; k++) { g.fillStyle = cols[k % cols.length]; g.beginPath(); g.roundRect(14 + (k % 3) * 36, 22 + Math.floor(k / 3) * 26, 26, 20, 5); g.fill(); }
    g.fillStyle = '#fff';
    g.fillRect(46, 8, 36, 5);
  });
  at(CELLS.phone2, () => {
    grad('#f08a3c', '#a0307a');
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.font = '700 30px Arial';
    g.textAlign = 'center';
    g.fillText('10:24', CELL / 2, 40);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath(); g.moveTo(0, CELL); g.lineTo(CELL * 0.5, CELL * 0.6); g.lineTo(CELL, CELL); g.fill();
  });
  at(CELLS.laptop, () => {
    grad('#3a7ad0', '#1a3a78');
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(10, 12, 60, 8);
    g.fillRect(10, 26, 90, 5);
    g.fillRect(10, 36, 76, 5);
    g.fillStyle = '#e8e8e8';
    g.fillRect(0, CELL - 14, CELL, 14);
  });
  at(CELLS.spine, () => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, CELL, CELL);
    g.fillStyle = '#8a8a8a';
    g.fillRect(0, 18, CELL, 8);
    g.fillRect(0, CELL - 26, CELL, 8);
    g.fillStyle = '#c9c9c9';
    g.fillRect(14, 44, CELL - 28, 6);
    g.fillRect(24, 58, CELL - 48, 5);
    g.fillRect(34, 72, CELL - 68, 5);
  });
  at(CELLS.perfume, () => { grad('#f6e9f0', '#e0b6cc'); g.fillStyle = '#7a2e5a'; g.fillRect(34, 40, 60, 3); text('EAU', 60, 24, '#7a2e5a'); text('DE PARFUM', 82, 14, '#7a2e5a'); });
  at(CELLS.cream, () => { grad('#ffffff', '#e8e8f4'); g.fillStyle = '#3a62c4'; g.fillRect(0, 30, CELL, 14); text('CREAM', 78, 22, '#3a62c4'); });
  at(CELLS.toy1, () => {
    grad('#ffd84a', '#f0a21c');
    g.fillStyle = '#e24d4d'; g.beginPath(); g.arc(46, 64, 20, 0, 7); g.fill();
    g.fillStyle = '#3a82e0'; g.fillRect(62, 52, 40, 30);
    text('TOY', 20, 20, '#fff', 'rgba(0,0,0,0.4)');
  });
  at(CELLS.toy2, () => {
    grad('#7ad0f0', '#3a82c4');
    g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 60, 24, 0, 7); g.fill();
    g.fillStyle = '#c2563a'; g.beginPath(); g.arc(54, 54, 4, 0, 7); g.arc(74, 54, 4, 0, 7); g.fill();
    text('FUN', 20, 20, '#fff', 'rgba(0,0,0,0.4)');
  });
  at(CELLS.watch, () => { g.fillStyle = '#f4f4ee'; g.fillRect(0, 0, CELL, CELL); g.strokeStyle = '#222'; g.lineWidth = 4; g.beginPath(); g.moveTo(64, 64); g.lineTo(64, 28); g.moveTo(64, 64); g.lineTo(90, 70); g.stroke(); for (let k = 0; k < 12; k++) { g.fillStyle = '#222'; g.fillRect(62 + Math.sin((k * Math.PI) / 6) * 52, 62 - Math.cos((k * Math.PI) / 6) * 52, 4, 4); } });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

let mats: { goods: THREE.MeshStandardMaterial; shiny: THREE.MeshStandardMaterial; glass: THREE.MeshStandardMaterial } | null = null;

/** The three shared materials (created on first use). */
export function goodsMaterials() {
  if (!mats) {
    mats = {
      goods: new THREE.MeshStandardMaterial({ map: drawAtlas(), vertexColors: true, roughness: 0.78, metalness: 0 }),
      shiny: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.7 }),
      glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false }),
    };
  }
  return mats;
}

// ------------------------------------------------------------------------------------ builder

interface Opt {
  cell?: Cell;
  /** Box only: colour of the front face when it carries a cell (default white, so the label shows true). */
  front?: number;
  rx?: number; ry?: number; rz?: number;
  sx?: number; sy?: number; sz?: number;
  mat?: 'goods' | 'shiny' | 'glass';
}

const _c = new THREE.Color();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const INSET = 0.004;

function cellUV(cell: number) {
  const s = 1 / GRID;
  return { u0: (cell % GRID) * s + INSET, v0: 1 - (Math.floor(cell / GRID) + 1) * s + INSET, du: s - INSET * 2 };
}

function mulberry(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class B {
  constructor(private sink: GoodsSink, private m: THREE.Matrix4) {}

  private put(g0: THREE.BufferGeometry, col: number, x: number, y: number, z: number, o: Opt, frontCols?: boolean) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (g !== g0) g0.dispose();
    const n = g.getAttribute('position').count;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const colors = new Float32Array(n * 3);
    _c.set(col);
    const white = cellUV(CELLS.white);
    for (let i = 0; i < n; i++) {
      colors[i * 3] = _c.r;
      colors[i * 3 + 1] = _c.g;
      colors[i * 3 + 2] = _c.b;
      if (o.cell !== undefined && !frontCols) {
        const q = cellUV(o.cell);
        uv.setXY(i, q.u0 + uv.getX(i) * q.du, q.v0 + uv.getY(i) * q.du);
      } else if (!frontCols) uv.setXY(i, white.u0 + 0.01, white.v0 + 0.01);
    }
    if (frontCols) {
      // box with a label on the +z face (vertices 24..29 of the non-indexed box)
      const q = cellUV(o.cell!);
      _c.set(o.front ?? 0xffffff);
      for (let i = 0; i < n; i++) {
        if (i >= 24 && i < 30) {
          uv.setXY(i, q.u0 + uv.getX(i) * q.du, q.v0 + uv.getY(i) * q.du);
          colors[i * 3] = _c.r; colors[i * 3 + 1] = _c.g; colors[i * 3 + 2] = _c.b;
        } else uv.setXY(i, white.u0 + 0.01, white.v0 + 0.01);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (o.sx !== undefined || o.sy !== undefined || o.sz !== undefined) g.scale(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
    _e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    _m.makeRotationFromEuler(_e);
    _m.setPosition(x, y, z);
    _m.premultiply(this.m);
    g.applyMatrix4(_m);
    this.sink(goodsMaterials()[o.mat ?? 'goods'], g);
  }

  /** Box centred on (x, y, z). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, col: number, o: Opt = {}) {
    this.put(new THREE.BoxGeometry(w, h, d), col, x, y, z, o, o.cell !== undefined);
  }

  /** Cylinder (rTop, rBottom), centred on (x, y, z). */
  cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, col: number, seg = 8, o: Opt = {}) {
    this.put(new THREE.CylinderGeometry(rt, rb, h, seg), col, x, y, z, o);
  }

  /** A four-sided tapered block (shirt body, skirt): half widths top/bottom along x and z. */
  frus(wt: number, wb: number, dt: number, db: number, h: number, x: number, y: number, z: number, col: number, o: Opt = {}) {
    const k = Math.SQRT2;
    const g = new THREE.CylinderGeometry((wt / 2) * k, (wb / 2) * k, h, 4, 1);
    g.rotateY(Math.PI / 4);
    // x scales by 1, z by the depth ratio against the (square) width
    const zs = (dt + db) / (wt + wb);
    this.put(g, col, x, y, z, { ...o, sz: (o.sz ?? 1) * zs });
  }

  sph(rx: number, ry: number, rz: number, x: number, y: number, z: number, col: number, seg = 8, o: Opt = {}) {
    this.put(new THREE.SphereGeometry(1, seg, Math.max(4, seg - 2)), col, x, y, z, { ...o, sx: rx, sy: ry, sz: rz });
  }

  tor(R: number, r: number, x: number, y: number, z: number, col: number, o: Opt = {}, arc = Math.PI * 2, seg = 12) {
    this.put(new THREE.TorusGeometry(R, r, 5, seg, arc), col, x, y, z, o);
  }

  /** Lathe from [radius, y] pairs, base at y. */
  lathe(pts: [number, number][], x: number, y: number, z: number, col: number, seg = 10, o: Opt = {}) {
    this.put(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(Math.max(0.0005, r), h)), seg), col, x, y, z, o);
  }
}

// ------------------------------------------------------------------------------------ the goods

const pick = <T,>(a: T[], r: () => number) => a[Math.floor(r() * a.length) % a.length];
const CLOTH = [0xc2563a, 0x3a6ea8, 0xe6e1d3, 0x2f5d62, 0x8a4a7a, 0xd9a21b, 0x4c8a3a, 0x7a2e3a, 0x1f3a5f, 0xe0709a, 0x555b66, 0xf1ebdc];
const SAREE = [0xb3263a, 0x1f6f78, 0xd98a1c, 0x5a2a7a, 0x2f7a3a, 0xe0709a, 0x2b4aa0, 0xc2563a, 0x7a1f4a, 0xf0c23a];
const SKIN = 0xe4d8c8;
const GOLD = 0xd9ac3c;

type Build = (b: B, r: () => number) => void;

/** A flat-bottomed upright packet: a box with a label front and a crimped top and bottom. */
function packet(b: B, w: number, h: number, d: number, cell: Cell, body: number, crimp = true) {
  b.box(w, h, d, 0, h / 2, 0, body, { cell });
  if (crimp) {
    b.box(w, 0.014, d * 0.55, 0, h + 0.004, 0, body);
    b.box(w, 0.012, d * 0.5, 0, 0.004, 0, body);
  }
}

const bottle = (b: B, r: number, h: number, col: number, cell: Cell, capCol: number, glass = false) => {
  b.cyl(r, r, h * 0.62, 0, h * 0.31, 0, col, 10, glass ? { mat: 'glass' } : {});
  b.cyl(r * 0.45, r, h * 0.12, 0, h * 0.68, 0, col, 10);
  b.cyl(r * 0.38, r * 0.4, h * 0.2, 0, h * 0.84, 0, col, 8);
  b.cyl(r * 0.45, r * 0.45, h * 0.07, 0, h * 0.97, 0, capCol, 8);
  b.cyl(r * 1.02, r * 1.02, h * 0.3, 0, h * 0.36, 0, 0xffffff, 10, { cell });
};

const BUILD: Record<GoodsKind, Build> = {
  rice_sack(b, r) {
    const fabric = pick([0xe9dcc0, 0xd9c79a, 0xf1ebdc, 0xcdb88a], r);
    b.lathe([[0.001, 0], [0.2, 0.01], [0.23, 0.18], [0.215, 0.45], [0.16, 0.62], [0.09, 0.7], [0.07, 0.72]], 0, 0, 0, fabric, 12, { sz: 0.55 });
    b.box(0.3, 0.3, 0.012, 0, 0.34, 0.125, 0xffffff, { cell: pick([CELLS.basmati, CELLS.dal, CELLS.atta], r) });
    b.box(0.2, 0.025, 0.12, 0, 0.7, 0, fabric);
  },
  atta_bag(b, r) {
    const cell = pick([CELLS.atta, CELLS.wheat], r);
    b.box(0.3, 0.44, 0.1, 0, 0.22, 0, 0xd9a441, { cell });
    b.box(0.3, 0.02, 0.07, 0, 0.455, 0, 0xc08a2c);
    b.sph(0.14, 0.04, 0.045, 0, 0.44, 0, 0xd9a441, 6);
  },
  dal_packet(b, r) { packet(b, 0.14, 0.2, 0.05, pick([CELLS.dal, CELLS.poha, CELLS.basmati], r), 0xe08a2c); },
  sugar_packet(b) { packet(b, 0.14, 0.2, 0.06, CELLS.sugar, 0xf2f2ee); },
  tea_box(b, r) {
    b.box(0.11, 0.17, 0.07, 0, 0.085, 0, 0x8b1c24, { cell: CELLS.tea });
    b.box(0.112, 0.02, 0.072, 0, 0.175, 0, r() > 0.5 ? GOLD : 0x561016);
  },
  masala_box(b, r) {
    b.box(0.09, 0.12, 0.06, 0, 0.06, 0, pick([0xc0272d, 0xe8b31c, 0x2f7a3a], r), { cell: CELLS.masala });
    b.box(0.092, 0.012, 0.062, 0, 0.122, 0, 0xffffff);
  },
  oil_bottle(b, r) { bottle(b, 0.05, 0.3, 0xf1c40f, CELLS.oil, pick([0xc0272d, 0x2c7a3a], r), true); },
  oil_tin(b) {
    b.box(0.22, 0.32, 0.17, 0, 0.16, 0, 0xe8c030, { cell: CELLS.oil, front: 0xffffff });
    b.box(0.2, 0.025, 0.16, 0, 0.33, 0, 0xc9cdd2, { mat: 'shiny' });
    b.tor(0.05, 0.008, 0, 0.36, 0, 0x9a9ea4, { rx: Math.PI / 2, mat: 'shiny' }, Math.PI, 8);
  },
  poha_packet(b) { packet(b, 0.16, 0.24, 0.05, CELLS.poha, 0xf0d46a); },
  biscuit_packet(b) { packet(b, 0.14, 0.2, 0.04, CELLS.biscuit, 0x2563a8); },
  chips_strip(b, r) {
    // six foil packets hung from one hook on a clip strip; the hook is at the origin
    b.cyl(0.004, 0.004, 0.05, 0, -0.025, 0, 0x9a9ea4, 4, { mat: 'shiny' });
    b.box(0.2, 0.012, 0.012, 0, -0.05, 0, 0xc9cdd2, { mat: 'shiny' });
    for (let k = 0; k < 6; k++) {
      const cell = pick([CELLS.chips, CELLS.chips2], r);
      const x = (k % 3) * 0.067 - 0.067, y = -0.12 - Math.floor(k / 3) * 0.18;
      b.box(0.062, 0.16, 0.012, x, y, 0, 0xffffff, { cell });
      b.box(0.062, 0.012, 0.018, x, y + 0.083, 0, 0xcfcfcf);
    }
  },
  pav_tray(b, r) {
    b.box(0.5, 0.03, 0.36, 0, 0.015, 0, 0x8a6a3a);
    for (const s of [-1, 1]) b.box(0.5, 0.06, 0.012, 0, 0.05, s * 0.174, 0x8a6a3a);
    // two rows of soft buns, joined into slabs
    for (let k = 0; k < 4; k++) for (const rz of [-0.085, 0.085]) {
      const x = -0.18 + k * 0.12;
      b.sph(0.056, 0.04, 0.07, x, 0.07, rz, pick([0xd9a45a, 0xe0b06a], r), 7);
      b.box(0.1, 0.012, 0.04, x, 0.095, rz, 0xf0d9a0);
    }
  },
  milk_packet(b) { packet(b, 0.1, 0.16, 0.05, CELLS.milk, 0x3c84d6); },
  egg_tray(b) {
    b.frus(0.3, 0.28, 0.3, 0.28, 0.05, 0, 0.025, 0, 0xb9a98a);
    for (let i = 0; i < 5; i++) for (let k = 0; k < 5; k++) b.sph(0.021, 0.028, 0.021, -0.11 + i * 0.055, 0.065, -0.11 + k * 0.055, 0xe8d8b8, 6);
  },
  onion_basket(b, r) {
    b.cyl(0.21, 0.17, 0.16, 0, 0.08, 0, 0xa8854f, 12);
    b.tor(0.2, 0.012, 0, 0.16, 0, 0x8a6a3a, { rx: Math.PI / 2 }, Math.PI * 2, 12);
    for (let k = 0; k < 22; k++) {
      const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 0.16;
      b.sph(0.05, 0.043, 0.05, Math.cos(a) * rad, 0.17 + r() * 0.07, Math.sin(a) * rad, pick([0xb0356a, 0xc0457a, 0xa02c5e], r), 6);
    }
  },
  potato_basket(b, r) {
    b.cyl(0.21, 0.17, 0.16, 0, 0.08, 0, 0xa8854f, 12);
    b.tor(0.2, 0.012, 0, 0.16, 0, 0x8a6a3a, { rx: Math.PI / 2 }, Math.PI * 2, 12);
    for (let k = 0; k < 20; k++) {
      const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 0.16;
      b.sph(0.058, 0.04, 0.045, Math.cos(a) * rad, 0.17 + r() * 0.06, Math.sin(a) * rad, pick([0xb9965a, 0xa8854a, 0xc2a26a], r), 6, { ry: r() * 3 });
    }
  },
  tomato_crate(b, r) {
    b.box(0.5, 0.14, 0.36, 0, 0.07, 0, 0x9a7653);
    for (let k = 0; k < 4; k++) b.box(0.52, 0.012, 0.372, 0, 0.03 + k * 0.035, 0, 0x7a5a3a);
    for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) b.sph(0.04, 0.035, 0.04, -0.2 + i * 0.08 + (r() - 0.5) * 0.01, 0.16 + r() * 0.03, -0.12 + k * 0.08, pick([0xd2362a, 0xc92a22, 0xe04a2a], r), 6);
  },
  veg_crate(b, r) {
    b.box(0.5, 0.14, 0.36, 0, 0.07, 0, 0x8a6a3a);
    for (let k = 0; k < 4; k++) b.box(0.52, 0.012, 0.372, 0, 0.03 + k * 0.035, 0, 0x6a4a2a);
    // a mix: capsicum, brinjal, chillies, leafy greens
    for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) {
      const x = -0.2 + i * 0.1, z = -0.1 + k * 0.1, t = (i + k) % 3;
      if (t === 0) b.sph(0.04, 0.05, 0.04, x, 0.18, z, pick([0x3f9c3a, 0xd23a2a, 0xf0b21c], r), 6);
      else if (t === 1) b.sph(0.035, 0.07, 0.035, x, 0.17, z, 0x4a2a5e, 6, { rz: 1.2, ry: r() * 3 });
      else b.sph(0.06, 0.04, 0.06, x, 0.17, z, 0x3a8a2e, 6);
    }
  },
  coconut_pile(b, r) {
    const pts: [number, number, number][] = [[-0.12, 0.09, -0.1], [0.12, 0.09, -0.1], [0, 0.09, 0.12], [-0.13, 0.09, 0.1], [0.13, 0.09, 0.1], [0, 0.2, 0], [-0.06, 0.2, 0.08], [0.07, 0.2, 0.06]];
    for (const [x, y, z] of pts) {
      b.sph(0.085, 0.085, 0.085, x, y, z, pick([0x7a5a34, 0x6a4a2a, 0x8a6a3e], r), 7);
      b.sph(0.03, 0.03, 0.01, x + 0.03, y + 0.02, z + 0.08, 0x3a2a14, 5);
    }
  },
  banana_bunch(b) {
    // a stalk and two hands of curved bananas
    b.cyl(0.015, 0.02, 0.2, 0, 0.26, 0, 0x5a7a2a, 6);
    for (let h = 0; h < 2; h++) for (let k = 0; k < 6; k++) {
      const a = (k / 6 - 0.4) * 1.6;
      b.tor(0.1, 0.022, Math.sin(a) * 0.03, 0.16 - h * 0.07, 0.03 + Math.cos(a) * 0.02, k % 2 ? 0xe8c52a : 0xf0d23a, { rx: Math.PI / 2, ry: a * 0.4, rz: Math.PI / 2 + a * 0.5 }, Math.PI * 0.55, 6);
    }
  },
  soap_bar(b) { b.box(0.09, 0.03, 0.06, 0, 0.015, 0, 0xe56a9c, { cell: CELLS.soap, front: 0xffffff }); },
  water_bottle(b) { bottle(b, 0.04, 0.26, 0xcfe8f4, CELLS.water, 0x2a82b8, true); },
  soft_drink(b, r) { bottle(b, 0.035, 0.22, pick([0x6a2a14, 0xf08a1c], r), pick([CELLS.cola, CELLS.orange], r), 0xd9d9d9); },
  sweets_jar(b, r) {
    b.lathe([[0.001, 0], [0.09, 0.01], [0.1, 0.14], [0.09, 0.24], [0.06, 0.26]], 0, 0, 0, 0xffffff, 12, { mat: 'glass' });
    for (let k = 0; k < 14; k++) {
      const a = r() * 6.28, rad = Math.sqrt(r()) * 0.07;
      b.sph(0.03, 0.025, 0.03, Math.cos(a) * rad, 0.04 + r() * 0.15, Math.sin(a) * rad, pick([0xf08a1c, 0xe8c030, 0xd23a5a, 0xf0e0b0], r), 5);
    }
    b.cyl(0.07, 0.07, 0.03, 0, 0.27, 0, 0xc0272d, 10);
    b.sph(0.02, 0.02, 0.02, 0, 0.3, 0, 0xc0272d, 6);
  },

  shirt_hanger(b, r) {
    const col = pick(CLOTH, r), pat = pick([CELLS.stripes, CELLS.checks, CELLS.white, CELLS.white], r);
    hanger(b, 0.42);
    b.frus(0.4, 0.4, 0.07, 0.07, 0.55, 0, -0.38, 0, col, { cell: pat === CELLS.white ? undefined : pat });
    for (const s of [-1, 1]) {
      b.box(0.1, 0.34, 0.06, s * 0.235, -0.27, 0, col, { rz: s * 0.18 });
      b.box(0.1, 0.34, 0.06, s * 0.235, -0.27, 0, col, { rz: s * 0.18 });
      b.box(0.045, 0.02, 0.03, s * 0.03, -0.095, 0.036, 0xf4f4f0, { rz: s * 0.7 });
    }
    b.box(0.012, 0.5, 0.075, 0, -0.38, 0, 0xf4f4f0); // placket
  },
  kurta_hanger(b, r) {
    const col = pick(CLOTH, r), trim = pick([0xd9a21b, 0xf1ebdc, 0x7a2e3a], r);
    hanger(b, 0.4);
    b.frus(0.36, 0.46, 0.07, 0.08, 0.84, 0, -0.55, 0, col, { cell: r() > 0.6 ? CELLS.print : undefined });
    b.box(0.1, 0.02, 0.08, 0, -0.09, 0.005, trim); // mandarin collar
    b.box(0.03, 0.36, 0.075, 0, -0.28, 0, trim); // placket
    b.box(0.5, 0.045, 0.085, 0, -0.95, 0, trim); // hem band
    for (const s of [-1, 1]) b.box(0.09, 0.3, 0.06, s * 0.225, -0.22, 0, col, { rz: s * 0.2 });
  },
  saree_hanger(b, r) {
    const col = pick(SAREE, r);
    hanger(b, 0.46);
    // the cloth hangs in a long fold with the border at the foot and the pallu in pleats
    b.box(0.46, 1.1, 0.03, 0, -0.64, 0, col, { cell: CELLS.border, front: col });
    b.box(0.46, 0.5, 0.05, 0.0, -0.9, 0.03, col, { cell: CELLS.border, front: col });
    for (let k = 0; k < 4; k++) b.box(0.07, 0.62, 0.03, -0.16 + k * 0.105, -0.88, 0.065, col, { cell: CELLS.border, front: col });
  },
  dress_hanger(b, r) {
    const col = pick([0xc2563a, 0x2f5d62, 0x8a4a7a, 0xe0709a, 0x1f3a5f, 0xd9a21b], r);
    hanger(b, 0.36);
    for (const s of [-1, 1]) b.box(0.025, 0.14, 0.02, s * 0.1, -0.15, 0.01, col);
    b.frus(0.22, 0.26, 0.07, 0.07, 0.32, 0, -0.32, 0, col, { cell: r() > 0.5 ? CELLS.print : undefined });
    b.frus(0.26, 0.5, 0.07, 0.12, 0.62, 0, -0.65, 0, col, { cell: r() > 0.5 ? CELLS.print : undefined });
    b.box(0.26, 0.025, 0.075, 0, -0.5, 0.005, 0x2a2420);
  },
  tshirt_folded(b, r) {
    const col = pick(CLOTH, r);
    b.box(0.3, 0.045, 0.26, 0, 0.0225, 0, col);
    b.box(0.3, 0.012, 0.2, 0, 0.051, 0.02, col);
    b.box(0.1, 0.012, 0.03, 0, 0.058, -0.1, 0xf4f4f0);
  },
  jeans_folded(b, r) {
    const col = pick([0x2a4a7a, 0x33527f, 0x1f2f4a, 0x4a6a9a], r);
    b.box(0.28, 0.09, 0.32, 0, 0.045, 0, col);
    b.box(0.28, 0.012, 0.03, 0, 0.096, 0.15, 0x1a2a44);
    b.box(0.06, 0.03, 0.012, 0.08, 0.075, 0.164, 0xd9a21b);
  },
  saree_stack(b, r) {
    for (let k = 0; k < 6; k++) {
      const col = pick(SAREE, r);
      b.box(0.46, 0.045, 0.34, (r() - 0.5) * 0.02, 0.0225 + k * 0.047, (r() - 0.5) * 0.02, col, { cell: CELLS.border, front: col });
    }
  },
  shoe_pair(b, r) {
    const col = pick([0x333333, 0x6a4a2a, 0x2a4a7a, 0xd9d2c4, 0xc2563a, 0xf4f4f0], r);
    const sole = pick([0xf4f4f0, 0x222222, 0x8a6a3a], r);
    for (const s of [-1, 1]) {
      const x = s * 0.075, ang = s * 0.12;
      b.box(0.095, 0.022, 0.285, x, 0.011, 0, sole, { ry: ang });
      b.sph(0.045, 0.04, 0.12, x, 0.045, 0.02, col, 7, { ry: ang });
      b.sph(0.045, 0.045, 0.06, x - Math.sin(ang) * 0.02, 0.065, -0.07, col, 7, { ry: ang }); // ankle collar
      b.box(0.05, 0.004, 0.06, x, 0.074, -0.01, 0xf4f4f0, { ry: ang }); // tongue
    }
  },
  sandal_pair(b, r) {
    const sole = pick([0x6a4a2a, 0x222222, 0xc9b28a], r), strap = pick([0xc2563a, 0x333333, 0xd9a21b, 0x2a4a7a], r);
    for (const s of [-1, 1]) {
      const x = s * 0.07;
      b.box(0.09, 0.02, 0.26, x, 0.01, 0, sole, { ry: s * 0.1 });
      b.box(0.095, 0.014, 0.04, x, 0.03, 0.02, strap, { ry: s * 0.1 });
      b.box(0.095, 0.014, 0.03, x, 0.03, -0.04, strap, { ry: s * 0.1 });
    }
  },
  mannequin_male(b, r) { mannequin(b, r, true); },
  mannequin_female(b, r) { mannequin(b, r, false); },

  tv(b, r) {
    b.box(0.96, 0.54, 0.05, 0, 0.31, 0, 0x15171a, { mat: 'shiny' });
    b.box(0.92, 0.5, 0.004, 0, 0.31, 0.027, 0xffffff, { cell: pick([CELLS.tv1, CELLS.tv2], r) });
    b.box(0.3, 0.03, 0.14, 0, 0.015, 0.0, 0x15171a, { mat: 'shiny' });
    b.box(0.06, 0.04, 0.04, 0, 0.045, 0, 0x15171a);
    b.box(0.03, 0.01, 0.004, 0.4, 0.04, 0.027, 0x3fd07a);
  },
  phone_display(b, r) {
    b.box(0.09, 0.012, 0.07, 0, 0.006, 0, 0x2a2d31);
    b.box(0.075, 0.15, 0.008, 0, 0.09, 0.0, 0x111316, { rx: -0.3, mat: 'shiny' });
    b.box(0.066, 0.135, 0.002, 0, 0.09, 0.005, 0xffffff, { cell: pick([CELLS.phone1, CELLS.phone2], r), rx: -0.3 });
  },
  laptop(b, r) {
    b.box(0.34, 0.016, 0.24, 0, 0.008, 0, 0xaeb3b9, { mat: 'shiny' });
    b.box(0.3, 0.004, 0.1, 0, 0.018, 0.05, 0x23262a);
    b.box(0.34, 0.012, 0.22, 0, 0.115, -0.115, 0xaeb3b9, { rx: -0.3, mat: 'shiny' });
    b.box(0.31, 0.19, 0.002, 0, 0.115, -0.108, 0xffffff, { cell: CELLS.laptop, rx: -0.3 });
    void r;
  },
  headphones(b, r) {
    const col = pick([0x1a1a1a, 0xc2563a, 0x2a4a7a], r);
    b.cyl(0.03, 0.05, 0.1, 0, 0.05, 0, 0x2a2d31, 8);
    b.tor(0.085, 0.01, 0, 0.17, 0, col, {}, Math.PI, 12);
    for (const s of [-1, 1]) b.cyl(0.04, 0.04, 0.03, s * 0.085, 0.14, 0, col, 10, { rz: Math.PI / 2, mat: 'shiny' });
  },
  necklace_set(b, r) {
    const stone = pick([0xc2272d, 0x2f8a5a, 0x2a4a9a, 0xf0f0f0], r);
    b.cyl(0.04, 0.07, 0.12, 0, 0.06, 0, 0x6a3a22, 8); // stand
    b.lathe([[0.07, 0], [0.085, 0.06], [0.07, 0.14], [0.04, 0.2], [0.035, 0.24]], 0, 0.12, 0, 0x1a1418, 10, { sz: 0.7 }); // velvet bust
    b.tor(0.075, 0.006, 0, 0.3, 0.012, GOLD, { rx: Math.PI * 0.62, mat: 'shiny' }, Math.PI, 14);
    for (let k = 0; k < 5; k++) { const a = Math.PI * (0.18 + k * 0.16); b.sph(0.011, 0.011, 0.011, Math.cos(a) * 0.075, 0.3 - Math.sin(a) * 0.05, 0.04, k === 2 ? stone : GOLD, 5, { mat: 'shiny' }); }
    b.tor(0.05, 0.004, 0, 0.255, 0.03, GOLD, { rx: Math.PI * 0.55, mat: 'shiny' }, Math.PI, 10);
    b.sph(0.016, 0.02, 0.01, 0, 0.215, 0.04, stone, 6, { mat: 'shiny' });
  },
  bangle_stack(b, r) {
    b.cyl(0.006, 0.006, 0.14, 0, 0.07, 0, 0x8a6a3a, 5);
    b.cyl(0.04, 0.04, 0.01, 0, 0.005, 0, 0x3a2a1a, 10);
    for (let k = 0; k < 9; k++) b.tor(0.034, 0.006, 0, 0.02 + k * 0.012, 0, k % 3 === 0 ? GOLD : pick([0xc2272d, 0x2f8a5a, 0x2a4a9a, 0xe0709a, 0xd9a21b], r), { rx: Math.PI / 2, mat: 'shiny' }, Math.PI * 2, 12);
  },
  ring_tray(b, r) {
    b.box(0.3, 0.02, 0.2, 0, 0.01, 0, 0x5a1a2a);
    for (let k = 0; k < 8; k++) {
      const x = -0.11 + (k % 4) * 0.075, z = -0.045 + Math.floor(k / 4) * 0.09;
      b.tor(0.014, 0.004, x, 0.03, z, GOLD, { rx: Math.PI / 2 - 0.5, mat: 'shiny' }, Math.PI * 2, 10);
      b.sph(0.007, 0.007, 0.007, x, 0.045, z - 0.007, pick([0xf4f4ff, 0xc2272d, 0x2f8a5a, 0x2a4a9a], r), 5, { mat: 'shiny' });
    }
  },
  perfume_bottle(b, r) {
    const col = pick([0xf0c4d8, 0xc4dcf0, 0xe8d49a, 0xc9a0e0], r);
    b.box(0.07, 0.1, 0.04, 0, 0.055, 0, col, { mat: 'glass' });
    b.box(0.072, 0.045, 0.002, 0, 0.05, 0.021, 0xffffff, { cell: CELLS.perfume });
    b.cyl(0.014, 0.014, 0.02, 0, 0.115, 0, 0xc9cdd2, 8, { mat: 'shiny' });
    b.cyl(0.02, 0.02, 0.04, 0, 0.145, 0, pick([0x1a1a1a, GOLD], r), 8, { mat: 'shiny' });
  },
  lipstick_stand(b, r) {
    b.box(0.22, 0.03, 0.09, 0, 0.015, 0, 0x1a1a1e);
    for (let k = 0; k < 5; k++) {
      const x = -0.088 + k * 0.044;
      b.cyl(0.012, 0.012, 0.045, x, 0.052, 0, 0x2a2420, 8, { mat: 'shiny' });
      b.cyl(0.0105, 0.0105, 0.03, x, 0.09, 0, pick([0xc2272d, 0xb02a5a, 0xd2605a, 0x7a1f3a, 0xe0709a], r), 8, { ry: 0 });
      b.cyl(0.003, 0.0105, 0.012, x, 0.111, 0, 0xc2272d, 8);
    }
  },
  cream_jar(b, r) {
    b.cyl(0.036, 0.036, 0.04, 0, 0.02, 0, 0xf4f4f8, 12, { cell: CELLS.cream });
    b.cyl(0.037, 0.037, 0.02, 0, 0.05, 0, pick([0x3a62c4, GOLD, 0xe0709a], r), 12, { mat: 'shiny' });
  },
  handbag(b, r) {
    const col = pick([0x7a2e3a, 0x2a2420, 0xc2563a, 0xd9c79a, 0x2a4a7a, 0x1f5f4a], r);
    b.frus(0.3, 0.32, 0.12, 0.13, 0.18, 0, 0.09, 0, col);
    b.box(0.31, 0.02, 0.12, 0, 0.17, 0.005, col);
    b.tor(0.08, 0.008, 0, 0.18, 0, 0x2a2420, {}, Math.PI, 10);
    b.box(0.04, 0.025, 0.01, 0, 0.14, 0.066, GOLD, { mat: 'shiny' });
  },
  watch_tray(b, r) {
    b.box(0.3, 0.02, 0.2, 0, 0.01, 0, 0x1a1418);
    for (let k = 0; k < 4; k++) {
      const x = -0.1 + k * 0.067;
      b.cyl(0.026, 0.026, 0.014, x, 0.028, 0, pick([0xc9cdd2, GOLD, 0x2a2d31], r), 12, { rx: -0.0, mat: 'shiny' });
      b.cyl(0.021, 0.021, 0.002, x, 0.036, 0, 0xffffff, 12, { cell: CELLS.watch });
      b.box(0.022, 0.006, 0.07, x, 0.022, 0.06, pick([0x4a2a14, 0x1a1a1a, 0xc9cdd2], r));
      b.box(0.022, 0.006, 0.07, x, 0.022, -0.06, 0x1a1a1a);
    }
  },
  book_row(b, r) {
    let x = -0.24;
    const cols = [0xc2563a, 0x2a4a7a, 0x2f5d62, 0x7a2e3a, 0xd9a21b, 0x4c8a3a, 0x555b66, 0x8a4a7a];
    while (x < 0.22) {
      const t = 0.022 + r() * 0.022, h = 0.18 + r() * 0.08;
      const col = pick(cols, r);
      b.box(t, h, 0.15, x + t / 2, h / 2, 0, col, { cell: CELLS.spine, front: col });
      x += t + 0.002;
    }
  },
  toy_box(b, r) {
    const cell = pick([CELLS.toy1, CELLS.toy2], r);
    b.box(0.24, 0.3, 0.08, 0, 0.15, 0, 0xffd84a, { cell });
    b.box(0.2, 0.15, 0.003, 0, 0.17, 0.042, 0xffffff, { mat: 'glass' });
    b.sph(0.04, 0.045, 0.03, -0.03, 0.13, 0.0, pick([0xc2563a, 0x8a5a36, 0xe0709a], r), 7);
    b.sph(0.03, 0.03, 0.03, -0.03, 0.2, 0.0, pick([0xc2563a, 0x8a5a36, 0xe0709a], r), 7);
  },
};

function hanger(b: B, w: number) {
  b.cyl(0.004, 0.004, 0.05, 0, -0.025, 0, 0x9a9ea4, 4, { mat: 'shiny' });
  for (const s of [-1, 1]) b.box(w / 2, 0.012, 0.012, s * (w / 4), -0.07, 0, 0xb08a5a, { rz: s * 0.12 });
}

function mannequin(b: B, r: () => number, male: boolean) {
  const shirt = pick(CLOTH, r), trouser = male ? pick([0x2a2d36, 0x4a4a52, 0x6a5a44, 0x2a4a7a], r) : 0;
  const dress = pick([0xc2563a, 0x2f5d62, 0x8a4a7a, 0xe0709a, 0x1f3a5f, 0xd9a21b], r);
  b.cyl(0.24, 0.25, 0.025, 0, 0.0125, 0, 0x1a1a1e, 14, { mat: 'shiny' });
  const sc = male ? 1 : 0.96;
  // legs
  if (male) {
    for (const s of [-1, 1]) {
      b.cyl(0.05, 0.065, 0.45, s * 0.07, 0.25, 0, trouser, 8);
      b.cyl(0.036, 0.05, 0.4, s * 0.07, 0.65, 0, trouser, 8);
      b.cyl(0.03, 0.034, 0.1, s * 0.07, 0.07, 0.01, SKIN, 8);
    }
  } else {
    for (const s of [-1, 1]) {
      b.cyl(0.032, 0.04, 0.55, s * 0.065, 0.3, 0, SKIN, 8);
      b.cyl(0.04, 0.052, 0.4, s * 0.065, 0.76, 0, SKIN, 8);
    }
  }
  b.sph(0.13 * sc, 0.1, 0.085, 0, 0.98, 0, male ? trouser : dress, 8);
  // torso as a lathe: hips, waist, chest, shoulders
  const torso: [number, number][] = male
    ? [[0.001, 0], [0.135, 0.02], [0.125, 0.14], [0.14, 0.38], [0.155, 0.5], [0.09, 0.55], [0.045, 0.56]]
    : [[0.001, 0], [0.13, 0.02], [0.1, 0.18], [0.125, 0.34], [0.135, 0.46], [0.08, 0.52], [0.04, 0.53]];
  b.lathe(torso, 0, 0.95, 0, male ? shirt : dress, 12, { sz: 0.62 });
  if (!male) b.lathe([[0.001, 0], [0.12, 0.01], [0.24, 0.5], [0.255, 0.55]], 0, 0.48, 0, dress, 14, { sz: 0.95 }); // skirt to the knee
  // neck, head
  b.cyl(0.035, 0.04, 0.09, 0, 1.52, 0, SKIN, 8);
  b.sph(0.085, 0.11, 0.095, 0, 1.64, 0.005, SKIN, 10);
  if (!male) b.sph(0.092, 0.075, 0.1, 0, 1.69, -0.01, 0x1a1418, 8); // a hint of hair
  // arms hang at the sides, a little bent
  for (const s of [-1, 1]) {
    b.cyl(0.038, 0.034, 0.3, s * (male ? 0.185 : 0.165), 1.33, 0, male ? shirt : (r() > 0.5 ? dress : SKIN), 8, { rz: s * 0.1 });
    b.cyl(0.03, 0.026, 0.27, s * (male ? 0.215 : 0.19), 1.06, 0.015, SKIN, 8, { rz: s * 0.06, rx: -0.1 });
    b.sph(0.03, 0.04, 0.025, s * (male ? 0.228 : 0.2), 0.9, 0.03, SKIN, 6);
  }
}

// ------------------------------------------------------------------------------------ public API

/** One unit: base centre at the origin (hanging kinds: hook at the origin), front +z, then transformed by m. */
export function addGoods(sink: GoodsSink, kind: GoodsKind, m: THREE.Matrix4, seed = 1) {
  BUILD[kind](new B(sink, m), mulberry(Math.floor(seed * 1000) + kind.length * 97));
}

const _unit = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);

/** Units side by side along +x across `width` metres (centred on the origin), front +z, small random jitter. */
export function fillShelf(sink: GoodsSink, kind: GoodsKind, m: THREE.Matrix4, width: number, seed = 1) {
  const { w } = goodsSize(kind);
  const n = Math.max(1, Math.floor(width / (w * 1.04)));
  const step = width / n;
  const r = mulberry(Math.floor(seed * 1000) + 7);
  for (let i = 0; i < n; i++) {
    _pos.set(-width / 2 + (i + 0.5) * step + (r() - 0.5) * Math.min(0.02, (step - w) * 0.5), 0, (r() - 0.5) * 0.012);
    _quat.setFromAxisAngle(_up, (r() - 0.5) * 0.1);
    _unit.compose(_pos, _quat, _one).premultiply(m);
    addGoods(sink, kind, _unit, seed * 13.7 + i * 3.1);
  }
}
