import { ITEMS, SHOP_STOCK, type ItemDef } from './items.ts';
import { MALL_BY_SHOP, mallMenu } from './mall.ts';

/**
 * Restaurant menus (PHASE5.md 5A): cuisine × price tier. Menus and prices are the same table on the
 * server and the client; the server charges from it (PRINCIPLES.md E9), the client only displays it.
 */
export type Cuisine =
  | 'maharashtrian' | 'south_indian' | 'north_indian' | 'mughlai' | 'chinese' | 'seafood' | 'irani' | 'fast_food' | 'pizza' | 'cafe';
export type Tier = 'low' | 'mid' | 'high';

export const CUISINE_NAMES: Record<Cuisine, string> = {
  maharashtrian: 'Maharashtrian', south_indian: 'South Indian', north_indian: 'North Indian', mughlai: 'Mughlai',
  chinese: 'Indian-Chinese', seafood: 'Seafood · Malvani', irani: 'Irani café', fast_food: 'Fast food', pizza: 'Pizza', cafe: 'Café',
};

const TIER_PRICE: Record<Tier, number> = { low: 0.8, mid: 1, high: 1.6 };
/** Neighbourhoods (nearest station) by price tier; everything else is mid. */
const HIGH = new Set(['Colaba', 'Churchgate', 'Marine Lines', 'Lower Parel', 'Mahalaxmi', 'Bandra', 'Khar Road', 'Santa Cruz', 'Charni Road']);
const LOW = new Set(['Kurla', 'Sion', 'Chuna Bhatti', 'Govandi', 'Sewri', 'Cotton Green', 'Reay Road', 'Dockyard Road', 'Chinchpokli', 'Currey Road', 'Tilak Nagar', 'Vidyavihar', 'Ghatkopar', 'Masjid', 'Sandhurst Road', 'Guru Tegh Bahadur Nagar']);

export function tierOf(hood: string | undefined): Tier {
  if (!hood) return 'mid';
  return HIGH.has(hood) ? 'high' : LOW.has(hood) ? 'low' : 'mid';
}

type MenuItem = Omit<ItemDef, 'kind'> & { kind?: ItemDef['kind'] };
const m = (id: string, name: string, icon: string, price: number, hunger: number, mood = 3, extra: Partial<ItemDef> = {}): MenuItem => ({ id: `menu_${id}`, name, icon, price, hunger, mood, ...extra });

/** Base (mid-tier) menus; 6–9 items each. */
const MENU_DEFS: Record<Cuisine, MenuItem[]> = {
  maharashtrian: [
    m('misal', 'Misal pav', '🍛', 90, 35, 5), m('thalipeeth', 'Thalipeeth', '🫓', 80, 30), m('sabudana_vada', 'Sabudana vada', '🧆', 60, 22),
    m('pithla_bhakri', 'Pithla bhakri', '🍽', 110, 40, 4), m('veg_thali_m', 'Maharashtrian thali', '🍱', 180, 60, 7), m('puran_poli', 'Puran poli', '🥞', 70, 20, 8),
    m('solkadhi', 'Sol kadhi', '🥤', 40, 5, 4, { kind: 'drink' }), m('kokum', 'Kokum sharbat', '🍹', 35, 3, 4, { kind: 'drink' }),
  ],
  south_indian: [
    m('masala_dosa', 'Masala dosa', '🌯', 90, 35, 5), m('idli_sambar', 'Idli sambar', '🍚', 60, 25), m('medu_vada', 'Medu vada', '🍩', 55, 20),
    m('uttapam', 'Onion uttapam', '🥞', 95, 35), m('rava_dosa', 'Rava masala dosa', '🌯', 110, 38, 6), m('meals', 'South Indian meals', '🍱', 170, 60, 7),
    m('filter_coffee', 'Filter coffee', '☕', 35, 2, 5, { kind: 'drink', energy: 12 }),
  ],
  north_indian: [
    m('paneer_butter', 'Paneer butter masala', '🍛', 220, 40, 7), m('dal_makhani', 'Dal makhani', '🥘', 180, 38, 5), m('butter_naan', 'Butter naan', '🫓', 45, 12),
    m('chole_bhature', 'Chole bhature', '🍛', 150, 45, 6), m('jeera_rice', 'Jeera rice', '🍚', 120, 30), m('lassi', 'Sweet lassi', '🥛', 70, 8, 6, { kind: 'drink' }),
    m('gulab_jamun', 'Gulab jamun', '🍮', 60, 8, 8),
  ],
  mughlai: [
    m('chicken_biryani_m', 'Chicken dum biryani', '🍛', 260, 55, 8), m('mutton_biryani', 'Mutton biryani', '🍛', 340, 58, 9), m('seekh_kebab', 'Seekh kebab', '🍢', 220, 30, 6),
    m('nalli_nihari', 'Nalli nihari', '🥘', 320, 50, 8), m('roomali', 'Roomali roti', '🫓', 30, 10), m('phirni', 'Phirni', '🍮', 80, 8, 7),
    m('malpua', 'Malpua', '🥞', 90, 12, 8),
  ],
  chinese: [
    m('hakka', 'Veg hakka noodles', '🍜', 160, 38, 5), m('schezwan_rice', 'Schezwan fried rice', '🍚', 170, 40, 5), m('manchurian', 'Gobi manchurian', '🥡', 150, 30, 5),
    m('chilli_chicken', 'Chilli chicken', '🍗', 220, 35, 6), m('momos', 'Steamed momos', '🥟', 120, 25, 5), m('sweet_corn', 'Sweet corn soup', '🍲', 110, 15, 4),
  ],
  seafood: [
    m('fish_thali_m', 'Malvani fish thali', '🍱', 320, 60, 8), m('bombil_fry', 'Bombil fry', '🐟', 220, 30, 7), m('prawn_curry', 'Prawn curry rice', '🦐', 340, 50, 8),
    m('surmai', 'Surmai tawa fry', '🐟', 380, 40, 8), m('crab', 'Crab masala', '🦀', 520, 45, 9), m('neer_dosa', 'Neer dosa', '🥞', 60, 15),
    m('solkadhi_s', 'Sol kadhi', '🥤', 50, 5, 4, { kind: 'drink' }),
  ],
  irani: [
    m('bun_maska_i', 'Bun maska', '🍞', 45, 18, 5), m('irani_chai_i', 'Irani chai', '☕', 30, 2, 5, { kind: 'drink', energy: 10 }), m('kheema_pav_i', 'Kheema pav', '🍛', 140, 40, 7),
    m('berry_pulav', 'Berry pulav', '🍚', 290, 50, 9), m('mutton_dhansak', 'Mutton dhansak', '🥘', 320, 52, 8), m('caramel_custard', 'Caramel custard', '🍮', 110, 10, 8),
    m('raspberry_soda', 'Raspberry soda', '🥤', 60, 2, 6, { kind: 'drink' }),
  ],
  fast_food: [
    m('veg_burger', 'Veg burger', '🍔', 120, 30, 5), m('chicken_burger', 'Chicken burger', '🍔', 160, 34, 6), m('fries', 'Peri-peri fries', '🍟', 110, 18, 5),
    m('frankie', 'Chicken frankie', '🌯', 120, 30, 6), m('cold_coffee', 'Cold coffee', '🥤', 120, 6, 6, { kind: 'drink', energy: 8 }), m('sundae', 'Chocolate sundae', '🍨', 110, 8, 8),
  ],
  pizza: [
    m('margherita', 'Margherita pizza', '🍕', 280, 45, 6), m('farmhouse', 'Farmhouse pizza', '🍕', 360, 50, 7), m('pepperoni', 'Chicken pepperoni pizza', '🍕', 420, 52, 8),
    m('garlic_bread', 'Garlic bread', '🥖', 150, 18, 5), m('pasta', 'Penne arrabbiata', '🍝', 320, 40, 6), m('coke', 'Bombay Cola', '🥤', 60, 2, 3, { kind: 'drink' }),
  ],
  cafe: [
    m('cappuccino', 'Cappuccino', '☕', 180, 3, 6, { kind: 'drink', energy: 14 }), m('latte', 'Café latte', '☕', 200, 4, 6, { kind: 'drink', energy: 12 }), m('croissant', 'Butter croissant', '🥐', 160, 15, 6),
    m('sandwich', 'Grilled sandwich', '🥪', 220, 30, 5), m('pancakes', 'Pancakes', '🥞', 280, 32, 8), m('brownie', 'Walnut brownie', '🍫', 180, 12, 9),
    m('iced_tea', 'Lemon iced tea', '🍹', 160, 3, 5, { kind: 'drink' }),
  ],
};

// Register menu items alongside the other items (consume() looks them up in ITEMS).
for (const list of Object.values(MENU_DEFS)) {
  for (const it of list) ITEMS[it.id] ??= { kind: 'food', ...it } as ItemDef;
}

/** Kinds that use cuisine menus; stalls and shops keep their SHOP_STOCK lists. */
const MENU_KINDS = new Set(['restaurant', 'udupi', 'irani_cafe']);

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A restaurant's cuisine from its kind, OSM cuisine tag, then its name; otherwise a stable pick. */
/** Sit-down restaurants (dining.ts) have a set cuisine whatever their name or tags say. */
const CUISINE_OVERRIDE: Record<string, Cuisine> = {
  n11451935139: 'maharashtrian', // Adarsha, the Dadar thali house
  n6367115268: 'south_indian', // Rama Nayak's, Matunga
  n3366415293: 'chinese', // Mamagoto, Kala Ghoda
  n3290997483: 'cafe', // Flurys, Colaba
  n7229657887: 'north_indian', // Firki, Lower Parel
  n13082053987: 'mughlai', // New Riyaz, Bandra
  n5221682037: 'mughlai', // Noor Mohammadi, Mohammed Ali Road
  n4759553023: 'south_indian', // Shiv Sagar, Vile Parle
  n3994771759: 'seafood', // Poonam, Marine Lines
};

export function cuisineOf(shop: { id: string; kind: string; name: string; cu?: string }): Cuisine {
  if (CUISINE_OVERRIDE[shop.id]) return CUISINE_OVERRIDE[shop.id];
  if (shop.kind === 'udupi') return 'south_indian';
  if (shop.kind === 'irani_cafe') return 'irani';
  const t = `${shop.cu ?? ''} ${shop.name}`.toLowerCase();
  const has = (...w: string[]) => w.some((x) => t.includes(x));
  if (has('coffee', 'cafe', 'café', 'bakery', 'starbucks')) return 'cafe';
  if (has('pizza', 'italian', 'pasta')) return 'pizza';
  if (has('burger', 'american', 'sandwich', 'frankie', 'mcdonald', 'kfc', 'fast')) return 'fast_food';
  if (has('chinese', 'asian', 'asain', 'thai', 'momo', 'noodle')) return 'chinese';
  if (has('seafood', 'fish', 'malvani', 'goan', 'konkan', 'coastal', 'gomantak')) return 'seafood';
  if (has('moghlai', 'mughlai', 'biryani', 'kebab', 'lebanese', 'arab')) return 'mughlai';
  if (has('udupi', 'south', 'idli', 'dosa', 'madras')) return 'south_indian';
  if (has('regional', 'maharashtrian', 'misal', 'thali', 'vada')) return 'maharashtrian';
  if (has('punjabi', 'dhaba', 'north', 'indian')) return 'north_indian';
  const pool: Cuisine[] = ['maharashtrian', 'north_indian', 'south_indian', 'chinese', 'north_indian', 'mughlai', 'seafood'];
  return pool[hash(shop.id) % pool.length];
}

export interface MenuEntry { item: string; price: number }

/** What a shop sells and for how much. The server charges these prices; the client shows them. */
export function shopMenu(shop: { id: string; kind: string; name: string; cu?: string }, hood?: string): MenuEntry[] {
  // Mall counters: goods from the mall tables; the food court sells its cuisine's menu at mid prices.
  if (shop.kind === 'mall') return mallMenu(shop.id);
  if (shop.kind === 'mall_food') {
    const cu = MALL_BY_SHOP[shop.id]?.cuisine as Cuisine | undefined;
    return cu ? MENU_DEFS[cu].map((it) => ({ item: it.id, price: Math.round(it.price / 5) * 5 })) : [];
  }
  if (MENU_KINDS.has(shop.kind)) {
    const k = TIER_PRICE[tierOf(hood)];
    return MENU_DEFS[cuisineOf(shop)].map((it) => ({ item: it.id, price: Math.max(10, Math.round((it.price * k) / 5) * 5) }));
  }
  return (SHOP_STOCK[shop.kind] ?? []).map((id) => ({ item: id, price: ITEMS[id]?.price ?? 0 })).filter((e) => e.price > 0);
}

/** Rail stations for neighbourhood lookups (set once by server and client from the map manifest). */
let stations: { n: string; x: number; z: number }[] = [];
export function setMenuStations(list: { n: string; x: number; z: number }[]) {
  stations = list;
}
export function hoodOf(x: number, z: number) {
  let best: string | undefined, bd = Infinity;
  for (const s of stations) {
    const d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < bd) { bd = d; best = s.n; }
  }
  return best;
}
