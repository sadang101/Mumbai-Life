/**
 * Furniture and the placement rules for flats (PHASE5.md 5C). The same rules run on the client (red/green
 * ghost) and the server (the only authority, PRINCIPLES.md E9): an item must be owned, sit on the 0.25 m
 * grid inside the flat's floor, avoid the fixed walls and fittings, and not overlap other furniture.
 */
export type FurnitureModel =
  | 'bed' | 'sofa' | 'armchair' | 'chair' | 'table' | 'coffee' | 'tv' | 'wardrobe' | 'shelf' | 'desk' | 'stool' | 'rug' | 'plant'
  | 'lamp' | 'art' | 'mirror' | 'mandir' | 'jhoola' | 'fridge' | 'tank' | 'petbed' | 'beanbag' | 'cabinet' | 'clock' | 'ac' | 'curtain' | 'dresser' | 'cot';

export type FurnitureCategory = 'Bedroom' | 'Living' | 'Dining' | 'Work' | 'Kitchen' | 'Decor' | 'Pets';

export interface FurnitureDef {
  id: string;
  name: string;
  icon: string;
  category: FurnitureCategory;
  model: FurnitureModel;
  /** Footprint (metres) at rotation 0: width along x, depth along z (front faces +z). */
  w: number;
  d: number;
  /** Height (metres). */
  h: number;
  price: number;
  /** Main colour (0xRRGGBB); models derive accents from it. */
  color: number;
  /** Must sit against a wall (art, TV units, shelves, AC...). */
  wallOnly?: boolean;
  /** Hangs on the wall at this height (metres) instead of standing on the floor. */
  mount?: number;
  /** Lies on the floor and can sit under other furniture (rugs). */
  flat?: boolean;
  /** What it does for you (applied by the systems that care; see Homes). */
  effect?: { sleep?: number; mood?: number; skill?: [string, number] };
}

let list: FurnitureDef[] = [];
const f = (id: string, name: string, icon: string, category: FurnitureCategory, model: FurnitureModel, w: number, d: number, h: number, price: number, color: number, more: Partial<FurnitureDef> = {}) => {
  list.push({ id, name, icon, category, model, w, d, h, price, color, ...more });
};

// Bedroom
f('bed_single', 'Single bed', '🛏', 'Bedroom', 'bed', 1.0, 2.0, 0.55, 8000, 0xa0764a, { effect: { sleep: 1 } });
f('bed_double', 'Double bed', '🛏', 'Bedroom', 'bed', 1.6, 2.0, 0.6, 22000, 0x7b5231, { effect: { sleep: 2 } });
f('bed_king', 'King bed with headboard', '🛏', 'Bedroom', 'bed', 1.9, 2.1, 0.9, 48000, 0x5c3a24, { effect: { sleep: 3 } });
f('bed_steel', 'Steel-frame bed', '🛏', 'Bedroom', 'bed', 1.5, 2.0, 0.5, 9500, 0x4a5058, { effect: { sleep: 1 } });
f('cot_baby', 'Baby cot', '🍼', 'Bedroom', 'cot', 0.7, 1.2, 0.9, 6500, 0xe8d9c0);
f('wardrobe_2', 'Two-door wardrobe', '🚪', 'Bedroom', 'wardrobe', 1.2, 0.6, 2.0, 14000, 0x8a6a4a, { wallOnly: true });
f('wardrobe_3', 'Sliding wardrobe', '🚪', 'Bedroom', 'wardrobe', 1.8, 0.65, 2.1, 26000, 0xd6cfc4, { wallOnly: true });
f('dresser', 'Dresser with mirror', '🪞', 'Bedroom', 'dresser', 1.0, 0.45, 1.5, 9000, 0x9a7653, { wallOnly: true });
f('bedside', 'Bedside table', '🛋', 'Bedroom', 'stool', 0.45, 0.4, 0.5, 2200, 0x8a6a4a);
f('trunk', 'Steel trunk', '🧳', 'Bedroom', 'cabinet', 0.8, 0.45, 0.5, 2800, 0x5d6b73);
f('shoe_rack', 'Shoe rack', '👟', 'Bedroom', 'cabinet', 0.8, 0.3, 0.9, 1800, 0x6b4f35, { wallOnly: true });
// Living
f('sofa_2', 'Two-seater sofa', '🛋', 'Living', 'sofa', 1.6, 0.85, 0.85, 16000, 0x6e8aa8, { effect: { mood: 1 } });
f('sofa_3', 'Three-seater sofa', '🛋', 'Living', 'sofa', 2.1, 0.9, 0.85, 28000, 0x8a5a44, { effect: { mood: 2 } });
f('sofa_l', 'L-shaped sofa', '🛋', 'Living', 'sofa', 2.6, 1.6, 0.85, 54000, 0x44505c, { effect: { mood: 3 } });
f('sofa_cum_bed', 'Sofa-cum-bed', '🛋', 'Living', 'sofa', 1.9, 0.9, 0.8, 19000, 0xa88c6a, { effect: { mood: 1 } });
f('armchair', 'Armchair', '💺', 'Living', 'armchair', 0.85, 0.85, 0.9, 9000, 0xb0623e, { effect: { mood: 1 } });
f('recliner', 'Recliner', '💺', 'Living', 'armchair', 0.95, 0.95, 1.0, 21000, 0x3d3d3d, { effect: { mood: 2 } });
f('beanbag', 'Bean bag', '🟠', 'Living', 'beanbag', 0.9, 0.9, 0.6, 2400, 0xd9803a, { effect: { mood: 1 } });
f('pouf', 'Pouf', '⚪', 'Living', 'stool', 0.45, 0.45, 0.4, 1200, 0xc7ad6a);
f('coffee_table', 'Coffee table', '☕', 'Living', 'coffee', 1.1, 0.6, 0.42, 5500, 0x8a6a4a);
f('coffee_glass', 'Glass coffee table', '☕', 'Living', 'coffee', 1.2, 0.65, 0.4, 7500, 0x9ec7d1);
f('tv_unit', 'TV unit with TV', '📺', 'Living', 'tv', 1.6, 0.45, 1.1, 18000, 0x2b2b2b, { wallOnly: true, effect: { mood: 1 } });
f('tv_wall', 'Wall-mounted TV', '📺', 'Living', 'tv', 1.2, 0.1, 0.7, 24000, 0x111111, { wallOnly: true, mount: 1.0, effect: { mood: 1 } });
f('bookshelf', 'Bookshelf', '📚', 'Living', 'shelf', 0.9, 0.32, 1.8, 8000, 0x7b5231, { wallOnly: true });
f('shelf_wall', 'Wall shelf', '📚', 'Living', 'shelf', 1.0, 0.22, 0.25, 1500, 0x8a6a4a, { wallOnly: true, mount: 1.5 });
f('showcase', 'Glass showcase', '🏺', 'Living', 'cabinet', 1.0, 0.4, 1.7, 17000, 0x5c3a24, { wallOnly: true });
f('console', 'Console table', '🛋', 'Living', 'cabinet', 1.2, 0.35, 0.8, 6500, 0x9a7653, { wallOnly: true });
f('side_table', 'Side table', '🛋', 'Living', 'stool', 0.5, 0.5, 0.55, 2500, 0xa0764a);
f('rug_rect', 'Woven rug', '🟫', 'Living', 'rug', 2.0, 1.4, 0.02, 4000, 0xb5533c, { flat: true });
f('rug_round', 'Round rug', '⭕', 'Living', 'rug', 1.5, 1.5, 0.02, 3200, 0x6a8f7a, { flat: true });
f('rug_runner', 'Runner rug', '🟫', 'Living', 'rug', 2.4, 0.7, 0.02, 2600, 0x9c7b4f, { flat: true });
// Dining
f('dining_4', 'Four-seat dining table', '🍽', 'Dining', 'table', 1.3, 0.8, 0.75, 14000, 0x8a6a4a);
f('dining_6', 'Six-seat dining table', '🍽', 'Dining', 'table', 1.8, 0.9, 0.75, 26000, 0x5c3a24);
f('dining_round', 'Round dining table', '🍽', 'Dining', 'table', 1.2, 1.2, 0.75, 17000, 0xc9b58a);
f('chair_dining', 'Dining chair', '🪑', 'Dining', 'chair', 0.45, 0.45, 0.9, 2200, 0x8a6a4a);
f('chair_cane', 'Cane chair', '🪑', 'Dining', 'chair', 0.5, 0.5, 0.85, 3200, 0xc9a869);
f('bar_stool', 'Bar stool', '🪑', 'Dining', 'stool', 0.4, 0.4, 0.75, 2000, 0x3d3d3d);
f('crockery', 'Crockery unit', '🍽', 'Dining', 'cabinet', 1.1, 0.4, 1.8, 15000, 0x7b5231, { wallOnly: true });
// Work
f('desk', 'Writing desk', '🖥', 'Work', 'desk', 1.2, 0.6, 0.75, 7500, 0xa0764a, { effect: { skill: ['design', 1] } });
f('desk_l', 'L-shaped workstation', '🖥', 'Work', 'desk', 1.6, 1.4, 0.75, 19000, 0x44505c, { effect: { skill: ['design', 2] } });
f('chair_office', 'Office chair', '🪑', 'Work', 'chair', 0.6, 0.6, 1.0, 6000, 0x2b2b2b);
f('bookcase_wide', 'Wide bookcase', '📚', 'Work', 'shelf', 1.6, 0.35, 1.9, 13000, 0x6b4f35, { wallOnly: true });
f('drawing_board', 'Drawing board', '📐', 'Work', 'desk', 1.0, 0.7, 0.9, 5500, 0xe0d8c3, { effect: { skill: ['design', 1] } });
// Kitchen
f('fridge', 'Refrigerator', '🧊', 'Kitchen', 'fridge', 0.65, 0.7, 1.7, 24000, 0xd9dde0, { wallOnly: true });
f('fridge_double', 'Double-door fridge', '🧊', 'Kitchen', 'fridge', 0.85, 0.75, 1.8, 42000, 0x9aa3a8, { wallOnly: true });
f('microwave_stand', 'Microwave stand', '📦', 'Kitchen', 'cabinet', 0.7, 0.45, 1.0, 4500, 0x6b4f35, { wallOnly: true });
f('storage_cabinet', 'Kitchen cabinet', '🗄', 'Kitchen', 'cabinet', 0.9, 0.45, 1.6, 9000, 0xd6cfc4, { wallOnly: true });
f('water_filter', 'Water filter stand', '🚰', 'Kitchen', 'stool', 0.4, 0.4, 1.0, 3500, 0x4a7ba8);
// Decor
f('plant_small', 'Money plant', '🪴', 'Decor', 'plant', 0.4, 0.4, 0.7, 600, 0x3f7d3a);
f('plant_tall', 'Areca palm', '🌴', 'Decor', 'plant', 0.6, 0.6, 1.7, 1800, 0x2f6b34);
f('tulsi', 'Tulsi plant', '🌿', 'Decor', 'plant', 0.45, 0.45, 0.8, 500, 0x4c8a3a);
f('lamp_floor', 'Floor lamp', '💡', 'Decor', 'lamp', 0.4, 0.4, 1.6, 3000, 0xe9c36a);
f('lamp_table', 'Table lamp', '💡', 'Decor', 'lamp', 0.3, 0.3, 0.5, 900, 0xe9c36a);
f('art_canvas', 'Canvas painting', '🖼', 'Decor', 'art', 0.9, 0.05, 0.6, 2500, 0xc2563a, { wallOnly: true, mount: 1.5 });
f('art_madhubani', 'Madhubani print', '🖼', 'Decor', 'art', 0.6, 0.05, 0.8, 1800, 0xd9a21b, { wallOnly: true, mount: 1.4 });
f('mirror_wall', 'Wall mirror', '🪞', 'Decor', 'mirror', 0.6, 0.05, 1.0, 3500, 0x9ec7d1, { wallOnly: true, mount: 1.0 });
f('clock_wall', 'Wall clock', '🕰', 'Decor', 'clock', 0.4, 0.05, 0.4, 800, 0x3d3d3d, { wallOnly: true, mount: 2.0 });
f('curtain', 'Curtains', '🪟', 'Decor', 'curtain', 1.4, 0.1, 2.2, 3000, 0xb5533c, { wallOnly: true });
f('mandir', 'Ganpati mandir corner', '🛕', 'Decor', 'mandir', 0.7, 0.4, 1.3, 9000, 0xc9a869, { wallOnly: true, effect: { mood: 1 } });
f('jhoola', 'Wooden jhoola', '🪑', 'Decor', 'jhoola', 1.6, 0.8, 1.9, 32000, 0x7b5231, { effect: { mood: 3 } });
f('ac_split', 'Split AC', '❄', 'Decor', 'ac', 0.9, 0.22, 0.3, 32000, 0xf1f1ee, { wallOnly: true, mount: 2.2, effect: { sleep: 1 } });
// Pets (Phase 8)
f('pet_bed', 'Pet bed', '🐕', 'Pets', 'petbed', 0.7, 0.5, 0.2, 1500, 0xb0623e);
f('fish_tank', 'Fish tank', '🐠', 'Pets', 'tank', 0.9, 0.4, 0.8, 7000, 0x5aa6c7, { wallOnly: true });

export const FURNITURE: FurnitureDef[] = list;
list = [];
export const FURNITURE_BY_ID: Record<string, FurnitureDef> = Object.fromEntries(FURNITURE.map((d) => [d.id, d]));
export const FURNITURE_CATEGORIES: FurnitureCategory[] = ['Bedroom', 'Living', 'Dining', 'Work', 'Kitchen', 'Decor', 'Pets'];

/** A piece standing in a flat. Position is the centre in flat-local metres; rot is degrees about y (0 = front toward +z). */
export interface Placed {
  uid: string;
  item: string;
  x: number;
  z: number;
  rot: number;
}

export const FURNITURE_LIMIT = 60;
export const GRID = 0.25;

// ---------------------------------------------------------------- floor plan (flat-local metres)
/** Usable floor: just inside the outer walls. */
export const FLAT_FLOOR = { x0: -5.8, x1: 5.8, z0: -4.3, z1: 4.3 };
/** Fixed fittings and inner walls that furniture can't overlap. */
export const FLAT_BLOCKS: { x0: number; x1: number; z0: number; z1: number }[] = [
  { x0: -1.65, x1: -1.35, z0: -4.5, z1: -0.3 }, // bedroom partition, upper
  { x0: -1.65, x1: -1.35, z0: 1.9, z1: 4.5 }, // bedroom partition, lower
  { x0: -6, x1: -1.5, z0: 1.5, z1: 4.5 }, // bathroom
  { x0: 4.7, x1: 6, z0: -3.3, z1: 0.9 }, // kitchen counter
  { x0: 3.4, x1: 5.2, z0: 3.2, z1: 4.5 }, // entrance
];

type Pt = [number, number];

export function footprint(def: Pick<FurnitureDef, 'w' | 'd'>, x: number, z: number, rot: number): Pt[] {
  const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const hw = def.w / 2, hd = def.d / 2;
  return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as Pt[]).map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c] as Pt);
}

function axes(p: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 2; i++) {
    const e: Pt = [p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]];
    const l = Math.hypot(e[0], e[1]) || 1;
    out.push([-e[1] / l, e[0] / l]);
  }
  return out;
}

/** Separating-axis overlap of two convex quads (touching edges don't count). */
export function overlaps(a: Pt[], b: Pt[]) {
  for (const ax of [...axes(a), ...axes(b)]) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of a) { const d = x * ax[0] + z * ax[1]; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const [x, z] of b) { const d = x * ax[0] + z * ax[1]; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 <= b0 + 0.005 || b1 <= a0 + 0.005) return false;
  }
  return true;
}

const rectPts = (r: { x0: number; x1: number; z0: number; z1: number }): Pt[] => [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];

export interface PlaceCheck { ok: boolean; why?: string }

/**
 * May this item stand here? `others` is the rest of the layout (exclude the piece being moved).
 * Used by the build-mode ghost (red/green) and by the server before it saves anything.
 */
export function canPlace(def: FurnitureDef, x: number, z: number, rot: number, others: Placed[]): PlaceCheck {
  const onGrid = (v: number) => Math.abs(v / GRID - Math.round(v / GRID)) < 1e-6;
  if (![x, z, rot].every(Number.isFinite) || !onGrid(x) || !onGrid(z)) return { ok: false, why: 'Off the grid.' };
  if (rot < 0 || rot >= 360 || Math.abs(rot / 15 - Math.round(rot / 15)) > 1e-6) return { ok: false, why: 'Bad rotation.' };
  const pts = footprint(def, x, z, rot);
  const F = FLAT_FLOOR;
  let gap = Infinity;
  // Wall-mounted pieces hang on the wall face, so a thin piece centred on the grid may sit up to 15 cm into it.
  const slack = def.mount ? 0.15 : 1e-6;
  for (const [px, pz] of pts) {
    if (px < F.x0 - slack || px > F.x1 + slack || pz < F.z0 - slack || pz > F.z1 + slack) return { ok: false, why: 'That goes through a wall.' };
  }
  if (def.wallOnly) {
    // Back to a wall: the nearest outer wall must be within 30 cm of the footprint.
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    gap = Math.min(Math.min(...xs) - F.x0, F.x1 - Math.max(...xs), Math.min(...zs) - F.z0, F.z1 - Math.max(...zs));
    if (gap > 0.3) return { ok: false, why: 'This goes against a wall.' };
  }
  if (!def.mount) {
    for (const b of FLAT_BLOCKS) if (overlaps(pts, rectPts(b))) return { ok: false, why: "That's in the way of the wall or fittings." };
  }
  for (const o of others) {
    const od = FURNITURE_BY_ID[o.item];
    if (!od) continue;
    // Wall-mounted pieces hang above floor furniture; rugs go under things (but not under each other).
    if (!!def.mount !== !!od.mount) continue;
    if (def.mount && od.mount && Math.abs(def.mount - od.mount) > 0.8) continue;
    if (!!def.flat !== !!od.flat) continue;
    if (overlaps(pts, footprint(od, o.x, o.z, o.rot))) return { ok: false, why: `Overlaps the ${od.name.toLowerCase()}.` };
  }
  return { ok: true };
}

/** Snaps a free position to the grid. */
export const snap = (v: number) => Math.round(v / GRID) * GRID;

/** The rotation that turns a wall piece's back to the nearest wall (front toward the room). */
export function wallRotation(x: number, z: number) {
  const F = FLAT_FLOOR;
  const gaps: [number, number][] = [[z - F.z0, 0], [F.z1 - z, 180], [x - F.x0, 90], [F.x1 - x, 270]];
  gaps.sort((a, b) => a[0] - b[0]);
  return gaps[0][1];
}
