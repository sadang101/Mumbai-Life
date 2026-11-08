/**
 * Sit-down restaurants (PHASE5.md 5A): real OSM restaurants you can walk into, sit at a table, order,
 * wait for plates, eat and pay. Menus come from menus.ts (the restaurant's cuisine and tier); the
 * server times the kitchen and charges the bill (PRINCIPLES.md E9).
 */
export type DiningTemplate = 'family' | 'udupi' | 'irani' | 'bar' | 'fine' | 'cafe' | 'foodcourt';

export interface SitDownDef {
  /** OSM shop id in places.json (stable across map builds of the same data). */
  shop: string;
  /** Display name (the real restaurant's name is used when the shop exists). */
  label: string;
  template: DiningTemplate;
}

/** v1: all templates use the `family` interior until the others are built. */
export const SIT_DOWN: SitDownDef[] = [
  { shop: 'n11451935139', label: 'Adarsha Family Restaurant (Dadar W)', template: 'family' },
  { shop: 'n6367115268', label: "Rama Nayak's Shrikrishna Boarding (Matunga)", template: 'udupi' },
  { shop: 'n3366415293', label: 'Mamagoto (Kala Ghoda)', template: 'cafe' },
  { shop: 'n3290997483', label: 'Flurys (Colaba)', template: 'cafe' },
  { shop: 'n7229657887', label: 'Firki (Lower Parel)', template: 'fine' },
  { shop: 'n13082053987', label: 'New Riyaz (Bandra)', template: 'family' },
  { shop: 'n5221682037', label: 'Noor Mohammadi Hotel (Mohammed Ali Road)', template: 'family' },
  { shop: 'n4759553023', label: 'Shiv Sagar (Vile Parle)', template: 'family' },
  { shop: 'n3994771759', label: 'Poonam (Marine Lines)', template: 'family' },
];

export const SIT_DOWN_BY_SHOP: Record<string, SitDownDef> = Object.fromEntries(SIT_DOWN.map((d) => [d.shop, d]));

/** The dining room, far off the map like the chawl. One shared room for now (signage changes by restaurant). */
export const DINING_ORIGIN = { x: 68000, y: 0, z: 60000 };
export const DINING_HALF = 12;
/** Tables: centre (relative to the origin) and the two chair spots facing each other. */
export const DINING_TABLES: { x: number; z: number; seats: [number, number][] }[] = [];
for (let row = 0; row < 2; row++) {
  for (let col = 0; col < 4; col++) {
    const x = -6 + col * 4, z = -3 + row * 5.5;
    DINING_TABLES.push({ x, z, seats: [[x, z - 0.75], [x, z + 0.75]] });
  }
}
export const DINING_DOOR = { x: 0, z: 9.5 };
export const DINING_KITCHEN = { x: 0, z: -9.5 };

export function inDiningRoom(x: number, z: number) {
  return Math.abs(x - DINING_ORIGIN.x) < DINING_HALF + 2 && Math.abs(z - DINING_ORIGIN.z) < DINING_HALF + 2;
}

/** Kitchen time in game minutes for a dish (drinks are quick, mains slower); stable per item. */
export function cookMinutes(item: string, drink: boolean) {
  if (drink) return 2;
  let h = 0;
  for (let i = 0; i < item.length; i++) h = (h * 31 + item.charCodeAt(i)) >>> 0;
  return 3 + (h % 4);
}

export const TIP_RATES = [0, 0.05, 0.1] as const;
/** Bond for eating out together, once per game day. */
export const DATE_BOND = 10;

export interface DiningOrder { item: string; price: number; readyAt: number }

/** A player's table session (server-owned, sent on `me`). */
export interface DiningState {
  rest: string;
  table: number;
  seat: number;
  orders: DiningOrder[];
  /** Orders already eaten (index count). */
  eaten: number;
  /** Unpaid amount for this player's own orders. */
  bill: number;
  /** Ate and paid at least one dish this visit (for the date credit). */
  ateAndPaid: boolean;
}
