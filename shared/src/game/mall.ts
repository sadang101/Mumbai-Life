import { ITEMS, type ItemDef } from './items.ts';
import { OUTFIT_BY_ID } from './looks.ts';

/**
 * Phoenix Pallazo, the mall (PHASE5.md 5B): a parody of Palladium in Lower Parel with 36 brand stores over
 * three levels, a food court, a salon and a cinema. Layout, brands, stock and prices are shared; the server
 * charges from these tables (PRINCIPLES.md E9) and the client builds the rooms from the same layout.
 */
export const MALL_ORIGIN = { x: 76000, y: 0, z: 60000 };
/** Half-size of the hall (metres). */
export const MALL_HALF = { x: 28, z: 20 };
export const LEVEL_Y = [0, 5.5, 11] as const;
/** The atrium void on levels 1 and 2. */
export const MALL_VOID = { x0: -14, x1: 14, z0: -7, z1: 7 };
/** The escalator ramps (walkable): lane rectangles and their climb. */
export const RAMPS = [
  { from: 0, to: 1, x0: -10, x1: 10, z0: 10, z1: 13, y0: 0, y1: 5.5 },
  { from: 1, to: 2, x0: -10, x1: 10, z0: -13, z1: -10, y0: 5.5, y1: 11 },
] as const;
/** The street door (ground level, south wall) and the real-world entrance (near Palladium's restaurants). */
export const MALL_DOOR = { x: 0, z: 18.5 };
export const MALL_ENTRANCE_PLACE = { x: -1992, z: 2525.5 };

export const CINEMA_ORIGIN = { x: 80000, y: 0, z: 60000 };
export const CINEMA_HALF = { x: 8, z: 7 };
/** Seats: two rows of six, facing the screen at -z. */
export const CINEMA_SEATS: { x: number; z: number }[] = [];
for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) CINEMA_SEATS.push({ x: -3.75 + i * 1.5, z: 1 + row * 1.6 });

export function inMall(x: number, z: number) {
  return Math.abs(x - MALL_ORIGIN.x) < MALL_HALF.x + 3 && Math.abs(z - MALL_ORIGIN.z) < MALL_HALF.z + 3;
}
export function inCinema(x: number, z: number) {
  return Math.abs(x - CINEMA_ORIGIN.x) < CINEMA_HALF.x + 2 && Math.abs(z - CINEMA_ORIGIN.z) < CINEMA_HALF.z + 2;
}

export type MallCategory = 'fashion' | 'shoes' | 'accessories' | 'jewellery' | 'electronics' | 'home' | 'beauty' | 'books' | 'toys' | 'sports' | 'pets' | 'food';

export interface MallStore {
  /** Shop id used in buy / buy_outfit actions: "mall_<slug>". */
  id: string;
  name: string;
  cat: MallCategory;
  level: 0 | 1 | 2;
  side: 'N' | 'S' | 'W' | 'E';
  /** Bay centre in hall-local metres (x east, z south). */
  x: number;
  z: number;
  /** Sign colour (0xRRGGBB). */
  color: number;
  /** Fashion: the outfits this brand sells (OutfitDef ids). */
  outfits?: string[];
  /** Everything else: items sold (ids in ITEMS, registered below). */
  items?: string[];
  /** Food-court counters: the cuisine of the menu. */
  cuisine?: string;
  /** Special services: the salon changes hair/face, the jeweller sells rings, the home store sells furniture. */
  service?: 'salon' | 'rings' | 'furniture' | 'pets';
}

export const BAY = { w: 6, d: 5 };

// ---------------------------------------------------------------- goods (registered as items)
const goods: ItemDef[] = [];
const g = (id: string, name: string, icon: string, price: number) => {
  goods.push({ id, name, icon, kind: 'misc', price });
  return id;
};
const stock = {
  shoes: [
    [g('shoe_sneakers', 'White sneakers', '👟', 3800), g('shoe_loafers', 'Leather loafers', '👞', 5200), g('shoe_sandals', 'Kolhapuri chappals', '🩴', 1400), g('shoe_heels', 'Block heels', '👠', 3600), g('shoe_boots', 'Chelsea boots', '🥾', 6400)],
  ],
  watches: [g('watch_classic', 'Classic watch', '⌚', 6500), g('watch_smart', 'Smart watch', '⌚', 11500), g('watch_gold', 'Gold-plated watch', '⌚', 18500), g('shades', 'Sunglasses', '🕶', 2200), g('bag_leather', 'Leather bag', '👜', 7200), g('wallet', 'Leather wallet', '👛', 1800), g('belt', 'Leather belt', '🧵', 1500)],
  jewellery: [g('ring_silver', 'Silver ring', '💍', 40000), g('ring_gold', 'Gold ring', '💍', 75000), g('ring_solitaire', 'Solitaire engagement ring', '💍', 150000), g('necklace', 'Gold necklace', '📿', 62000), g('earrings', 'Pearl earrings', '✨', 24000), g('bangles', 'Gold bangles', '⭕', 48000)],
  electronics: [g('phone_pear', 'Pear phone', '📱', 74000), g('phone_budget', 'Budget phone', '📱', 14500), g('laptop', 'Laptop', '💻', 68000), g('headphones', 'Headphones', '🎧', 5400), g('tablet', 'Drawing tablet', '🖊', 21000), g('speaker', 'Bluetooth speaker', '🔊', 3600)],
  books: [g('book_novel', 'Bestselling novel', '📖', 450), g('book_cook', 'Cookbook', '📗', 650), g('book_design', 'Design handbook', '📘', 1200), g('book_comic', 'Comic collection', '📕', 550)],
  toys: [g('toy_teddy', 'Teddy bear', '🧸', 900), g('toy_lego', 'Building blocks', '🧱', 2400), g('toy_car', 'Toy car', '🚗', 700), g('toy_puzzle', 'Jigsaw puzzle', '🧩', 800)],
  sports: [g('ball_cricket', 'Cricket bat', '🏏', 2600), g('ball_football', 'Football', '⚽', 900), g('yoga_mat', 'Yoga mat', '🧘', 1100), g('dumbbells', 'Dumbbell set', '🏋', 3200), g('track_shoes', 'Running shoes', '👟', 4500)],
  beauty: [g('perfume', 'Perfume', '🧴', 3200), g('lipstick', 'Lipstick', '💄', 900), g('skin_care', 'Skincare set', '🧴', 2800), g('shaving_kit', 'Shaving kit', '🪒', 1600)],
  home: [g('cushion_set', 'Cushion covers', '🛋', 1800), g('dinner_set', 'Dinner set', '🍽', 4200), g('bedsheets', 'Cotton bedsheets', '🛏', 2400), g('candles', 'Scented candles', '🕯', 900)],
};
for (const it of goods) ITEMS[it.id] ??= it;

// ---------------------------------------------------------------- the 36 stores
type Spec = [name: string, cat: MallCategory, color: number, extra?: Partial<MallStore>];
const ground: Spec[] = [
  ['Naik', 'fashion', 0x111111, { outfits: ['sarang'] }],
  ['Allan Sully', 'fashion', 0x1f3a5f, { outfits: ['m_casual1', 'f_casual2'] }],
  ['H&N', 'fashion', 0xc8102e, { outfits: ['m_casual2', 'anna'] }],
  ["Leevi's", 'fashion', 0x9b1c1c, { outfits: ['m_casual3', 'f_casual3'] }],
  ['Zaara', 'fashion', 0x2b2b2b, { outfits: ['m_casual4', 'f_casual1', 'f_dress'] }],
  ['Abibas', 'fashion', 0x1d1d6b, { outfits: ['m_hoodie'] }],
  ['Eastside', 'fashion', 0x3b7a57, { outfits: ['m_shirt', 'f_student'] }],
  ['FabBharat', 'fashion', 0xb5651d, { outfits: ['m_kurta', 'f_salwar'] }],
  ['Raymund', 'fashion', 0x4a2c2a, { outfits: ['m_office1', 'm_office2', 'f_office1', 'f_office2'] }],
  ['Beeba', 'fashion', 0xc2185b, { outfits: ['f_cardigan'] }],
  ['Pallazo Basics', 'fashion', 0x546e7a, { outfits: ['m_casual2', 'anna', 'f_student', 'm_worker'] }],
  ['Weekend Co.', 'fashion', 0xe07a1f, { outfits: ['m_hoodie', 'm_casual4', 'f_cardigan', 'f_casual3'] }],
  ['Ethnic Edit', 'fashion', 0x8e24aa, { outfits: ['m_kurta', 'f_salwar'] }],
  ['The Suit Room', 'fashion', 0x263238, { outfits: ['m_office2', 'f_office2', 'm_office1', 'f_office1'] }],
  ['Titann Watches', 'accessories', 0x8d6e00, { items: stock.watches.slice(0, 3) }],
  ['Shades & Co.', 'accessories', 0x00838f, { items: ['shades', 'wallet', 'belt'] }],
  ['Bagwala', 'accessories', 0x6d4c41, { items: ['bag_leather', 'wallet', 'belt'] }],
  ['Belt & Braces', 'accessories', 0x37474f, { items: ['belt', 'watch_classic', 'shades'] }],
];
const first: Spec[] = [
  ['Walkr', 'shoes', 0xd32f2f, { items: stock.shoes[0].slice(0, 3) }],
  ['Paces', 'shoes', 0x1565c0, { items: ['shoe_sneakers', 'shoe_loafers', 'shoe_boots'] }],
  ['Sneaker Shed', 'shoes', 0x212121, { items: ['shoe_sneakers', 'track_shoes'] }],
  ['Kolhapuri Co.', 'shoes', 0x8d5524, { items: ['shoe_sandals', 'shoe_heels'] }],
  ['Tanishka Jewellers', 'jewellery', 0xb8860b, { items: ['ring_silver', 'ring_gold', 'ring_solitaire', 'necklace'], service: 'rings' }],
  ['Kalyaan Gold', 'jewellery', 0xa67c00, { items: ['necklace', 'earrings', 'bangles', 'ring_gold'] }],
  ['Pear Store', 'electronics', 0x455a64, { items: ['phone_pear', 'laptop', 'headphones', 'tablet'] }],
  ['Samsong World', 'electronics', 0x1428a0, { items: ['phone_budget', 'tablet', 'speaker', 'headphones'] }],
  ['LapTop Hub', 'electronics', 0x00695c, { items: ['laptop', 'tablet', 'headphones'] }],
  ['Home Nest', 'home', 0x6a994e, { items: stock.home, service: 'furniture' }],
  ['City Ladder', 'home', 0xe65100, { items: ['cushion_set', 'bedsheets', 'candles'], service: 'furniture' }],
  ['Kitchen Karma', 'home', 0xad1457, { items: ['dinner_set', 'candles', 'cushion_set'] }],
  ['Glow Salon', 'beauty', 0xd81b60, { items: ['perfume', 'lipstick'], service: 'salon' }],
  ['Nikka Beauty', 'beauty', 0xec407a, { items: ['perfume', 'lipstick', 'skin_care', 'shaving_kit'] }],
];
const top: Spec[] = [
  ['Crosswordz Books', 'books', 0x2e7d32, { items: stock.books }],
  ['Hamleez', 'toys', 0xf9a825, { items: stock.toys }],
  ['Sportz Arena', 'sports', 0xc62828, { items: stock.sports.slice(0, 3) }],
  ['Fit Factory', 'sports', 0x283593, { items: ['yoga_mat', 'dumbbells', 'track_shoes', 'ball_football'] }],
  // The 37th store (PETS.md): breeds are sold through the pet panel; the counter sells supplies.
  ['Paws & Claws', 'pets', 0x00897b, { items: ['pet_food_premium', 'pet_food'], service: 'pets' }],
];
/** The six food-court counters (level 2, south wall). */
const food: Spec[] = [
  ['Biryani Bazaar', 'food', 0xbf360c, { cuisine: 'mughlai' }],
  ['Dosa Plaza', 'food', 0x558b2f, { cuisine: 'south_indian' }],
  ['Wok Express', 'food', 0xc62828, { cuisine: 'chinese' }],
  ['Pizza Piazza', 'food', 0xe53935, { cuisine: 'pizza' }],
  ['Burger Barn', 'food', 0xf9a825, { cuisine: 'fast_food' }],
  ['Chai & Co.', 'food', 0x6d4c41, { cuisine: 'cafe' }],
];

const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function lay(specs: Spec[], level: 0 | 1 | 2, slots: { side: MallStore['side']; x: number; z: number }[]): MallStore[] {
  return specs.map(([name, cat, color, extra], i) => ({ id: `mall_${slug(name)}`, name, cat, level, color, ...slots[i], ...extra }));
}

const BX = [-18, -12, -6, 0, 6, 12, 18];
const northSouth = (z: number, side: 'N' | 'S') => BX.map((x) => ({ side, x, z }));
const nz = -MALL_HALF.z + BAY.d / 2, sz = MALL_HALF.z - BAY.d / 2;

export const MALL_STORES: MallStore[] = [
  ...lay(ground, 0, [...northSouth(nz, 'N'), ...northSouth(sz, 'S').filter((s) => s.x !== 0), ...[-7, 7].map((z) => ({ side: 'W' as const, x: -MALL_HALF.x + BAY.d / 2, z })), ...[-12, 0, 12].map((z) => ({ side: 'E' as const, x: MALL_HALF.x - BAY.d / 2, z }))].slice(0, ground.length)),
  ...lay(first, 1, [...northSouth(nz, 'N'), ...northSouth(sz, 'S')]),
  ...lay(top, 2, [-18, -12, -6, 0, 6].map((x) => ({ side: 'N' as const, x, z: nz }))),
  ...lay(food, 2, [-15, -9, -3, 3, 9, 15].map((x) => ({ side: 'S' as const, x, z: sz }))),
];

export const MALL_BY_SHOP: Record<string, MallStore> = Object.fromEntries(MALL_STORES.map((s) => [s.id, s]));

/** The brand stores only (the 36 of the spec); food-court counters are extra. */
export const BRAND_STORES = MALL_STORES.filter((s) => s.cat !== 'food');

/** Bay-front point (where you stand to shop) in hall-local metres. */
export function storeFront(s: MallStore) {
  const m = 1.2;
  if (s.side === 'N') return { x: s.x, z: s.z + BAY.d / 2 + m };
  if (s.side === 'S') return { x: s.x, z: s.z - BAY.d / 2 - m };
  if (s.side === 'W') return { x: s.x + BAY.d / 2 + m, z: s.z };
  return { x: s.x - BAY.d / 2 - m, z: s.z };
}

export const SALON_FEE = 1500;
export const MOVIE_TICKET = 350;
/** A film runs this many game minutes (about two real minutes). */
export const MOVIE_MINUTES = 60;

/** What a mall counter sells, by item id and price. Fashion outfits are priced in looks.ts. */
export function mallMenu(shopId: string): { item: string; price: number }[] {
  const s = MALL_BY_SHOP[shopId];
  if (!s?.items) return [];
  return s.items.map((id) => ({ item: id, price: ITEMS[id]?.price ?? 0 })).filter((e) => e.price > 0);
}

/** A mall counter as a shop (kind 'mall', or 'mall_food' for the food court), for the shared buy path. */
export function mallShop(id: string) {
  const s = MALL_BY_SHOP[id];
  return s ? { id, kind: s.cat === 'food' ? 'mall_food' : 'mall', name: s.name } : undefined;
}

/** Does this brand sell the outfit? */
export function mallSellsOutfit(shopId: string, outfit: string) {
  const s = MALL_BY_SHOP[shopId];
  return !!s?.outfits?.includes(outfit) && !!OUTFIT_BY_ID[outfit];
}
