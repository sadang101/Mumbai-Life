/** Everything a player can own, eat or cook with. Prices in rupees. */

export type ItemKind = 'food' | 'drink' | 'ingredient' | 'misc';

export interface ItemDef {
  id: string;
  name: string;
  icon: string;
  kind: ItemKind;
  price: number;
  /** Need changes when consumed (food/drink). */
  hunger?: number;
  energy?: number;
  mood?: number;
  hygiene?: number;
  health?: number;
  desc?: string;
}

const list: ItemDef[] = [
  // Street food and drinks
  { id: 'cutting_chai', name: 'Cutting chai', icon: '☕', kind: 'drink', price: 10, hunger: 3, energy: 12, mood: 4, desc: 'Half a glass of strong, sweet tea. Fuel of Mumbai.' },
  { id: 'vada_pav', name: 'Vada pav', icon: '🍔', kind: 'food', price: 20, hunger: 22, mood: 3, desc: 'Spiced potato fritter in a pav with chutneys. The Bombay burger.' },
  { id: 'samosa_pav', name: 'Samosa pav', icon: '🥟', kind: 'food', price: 22, hunger: 24, mood: 2 },
  { id: 'misal_pav', name: 'Misal pav', icon: '🍛', kind: 'food', price: 70, hunger: 45, mood: 6, energy: 4 },
  { id: 'kheema_pav', name: 'Kheema pav', icon: '🍲', kind: 'food', price: 110, hunger: 55, mood: 8 },
  { id: 'pav_bhaji', name: 'Pav bhaji', icon: '🥘', kind: 'food', price: 120, hunger: 55, mood: 8 },
  { id: 'bhel_puri', name: 'Bhel puri', icon: '🥗', kind: 'food', price: 40, hunger: 18, mood: 6 },
  { id: 'sev_puri', name: 'Sev puri', icon: '🍘', kind: 'food', price: 50, hunger: 18, mood: 6 },
  { id: 'dosa', name: 'Masala dosa', icon: '🌯', kind: 'food', price: 90, hunger: 45, mood: 6 },
  { id: 'idli', name: 'Idli sambar', icon: '🍚', kind: 'food', price: 60, hunger: 35, mood: 4 },
  { id: 'veg_thali', name: 'Veg thali', icon: '🍱', kind: 'food', price: 160, hunger: 75, mood: 10, health: 2 },
  { id: 'chicken_biryani', name: 'Chicken biryani', icon: '🍗', kind: 'food', price: 240, hunger: 80, mood: 14 },
  { id: 'fish_thali', name: 'Fish thali', icon: '🐟', kind: 'food', price: 320, hunger: 80, mood: 14, health: 3 },
  { id: 'bun_maska', name: 'Bun maska', icon: '🥐', kind: 'food', price: 35, hunger: 15, mood: 5 },
  { id: 'irani_chai', name: 'Irani chai', icon: '🫖', kind: 'drink', price: 30, hunger: 2, energy: 14, mood: 6 },
  { id: 'nimbu_pani', name: 'Nimbu pani', icon: '🍋', kind: 'drink', price: 25, energy: 6, mood: 4, health: 1 },
  { id: 'sugarcane_juice', name: 'Sugarcane juice', icon: '🥤', kind: 'drink', price: 40, energy: 12, mood: 5 },
  { id: 'water_bottle', name: 'Water bottle', icon: '💧', kind: 'drink', price: 20, health: 2, energy: 2 },
  { id: 'banana', name: 'Bananas (2)', icon: '🍌', kind: 'food', price: 15, hunger: 10, health: 1 },
  { id: 'parle_g', name: 'Parle-G biscuits', icon: '🍪', kind: 'food', price: 10, hunger: 8, mood: 2 },

  // Groceries for cooking
  { id: 'rice', name: 'Rice (1 kg)', icon: '🌾', kind: 'ingredient', price: 60 },
  { id: 'dal', name: 'Toor dal (500 g)', icon: '🫘', kind: 'ingredient', price: 80 },
  { id: 'atta', name: 'Wheat atta (1 kg)', icon: '🌾', kind: 'ingredient', price: 50 },
  { id: 'onion', name: 'Onions (1 kg)', icon: '🧅', kind: 'ingredient', price: 40 },
  { id: 'tomato', name: 'Tomatoes (500 g)', icon: '🍅', kind: 'ingredient', price: 30 },
  { id: 'potato', name: 'Potatoes (1 kg)', icon: '🥔', kind: 'ingredient', price: 35 },
  { id: 'eggs', name: 'Eggs (6)', icon: '🥚', kind: 'ingredient', price: 45 },
  { id: 'milk', name: 'Milk (500 ml)', icon: '🥛', kind: 'ingredient', price: 30 },
  { id: 'tea_leaves', name: 'Tea leaves', icon: '🍃', kind: 'ingredient', price: 60 },
  { id: 'sugar', name: 'Sugar (500 g)', icon: '🧂', kind: 'ingredient', price: 25 },
  { id: 'oil', name: 'Cooking oil', icon: '🫗', kind: 'ingredient', price: 90 },
  { id: 'masala', name: 'Masala box', icon: '🌶️', kind: 'ingredient', price: 120 },
  { id: 'poha_flakes', name: 'Poha (500 g)', icon: '🍚', kind: 'ingredient', price: 35 },
  { id: 'pav', name: 'Ladi pav (6)', icon: '🍞', kind: 'ingredient', price: 30 },
  { id: 'chicken', name: 'Chicken (500 g)', icon: '🍗', kind: 'ingredient', price: 160 },
  { id: 'fish', name: 'Pomfret', icon: '🐟', kind: 'ingredient', price: 220 },
  { id: 'coconut', name: 'Coconut', icon: '🥥', kind: 'ingredient', price: 40 },
  { id: 'vegetables', name: 'Mixed vegetables', icon: '🥕', kind: 'ingredient', price: 50 },

  // Home-cooked dishes (made via recipes, not sold)
  { id: 'home_chai', name: 'Home chai', icon: '☕', kind: 'drink', price: 0, hunger: 3, energy: 14, mood: 6 },
  { id: 'poha', name: 'Kanda poha', icon: '🍛', kind: 'food', price: 0, hunger: 40, mood: 8, health: 2 },
  { id: 'dal_rice', name: 'Dal chawal', icon: '🍚', kind: 'food', price: 0, hunger: 60, mood: 8, health: 4 },
  { id: 'egg_bhurji', name: 'Egg bhurji pav', icon: '🍳', kind: 'food', price: 0, hunger: 50, mood: 9, health: 2 },
  { id: 'aloo_sabzi', name: 'Aloo sabzi & roti', icon: '🫓', kind: 'food', price: 0, hunger: 55, mood: 7, health: 3 },
  { id: 'chicken_curry', name: 'Chicken curry & rice', icon: '🍛', kind: 'food', price: 0, hunger: 80, mood: 14, health: 3 },
  { id: 'kerala_fish_curry', name: 'Kerala fish curry', icon: '🐟', kind: 'food', price: 0, hunger: 80, mood: 18, health: 5 },
  { id: 'home_kheema_pav', name: "Fatima's kheema pav", icon: '🍲', kind: 'food', price: 0, hunger: 70, mood: 16 },
  { id: 'veg_pulao', name: 'Veg pulao', icon: '🍚', kind: 'food', price: 0, hunger: 65, mood: 10, health: 4 },

  // Travel
  { id: 'local_ticket', name: 'Local train ticket', icon: '🎫', kind: 'misc', price: 10, desc: 'Second class, single journey on any line.' },
  { id: 'local_pass', name: 'Monthly pass', icon: '🪪', kind: 'misc', price: 150, desc: 'Unlimited second-class travel for 30 days.' },

  // Misc
  { id: 'soap', name: 'Soap & shampoo', icon: '🧼', kind: 'misc', price: 60, desc: 'Needed for a proper bath.' },
  { id: 'rose', name: 'Rose', icon: '🌹', kind: 'misc', price: 30 },
  { id: 'ganpati_modak', name: 'Modak box', icon: '🍡', kind: 'food', price: 150, hunger: 20, mood: 15 },
];

export const ITEMS: Record<string, ItemDef> = Object.fromEntries(list.map((i) => [i.id, i]));

/** What each kind of seller stocks. */
export const SHOP_STOCK: Record<string, string[]> = {
  chai_stall: ['cutting_chai', 'bun_maska', 'parle_g', 'water_bottle'],
  vada_pav_stall: ['vada_pav', 'samosa_pav', 'cutting_chai', 'water_bottle'],
  fatima_stall: ['cutting_chai', 'kheema_pav', 'bun_maska', 'vada_pav', 'misal_pav'],
  chaat_stall: ['bhel_puri', 'sev_puri', 'pav_bhaji', 'nimbu_pani', 'sugarcane_juice'],
  udupi: ['dosa', 'idli', 'cutting_chai', 'veg_thali'],
  irani_cafe: ['irani_chai', 'bun_maska', 'kheema_pav', 'water_bottle'],
  restaurant: ['veg_thali', 'chicken_biryani', 'fish_thali', 'pav_bhaji', 'water_bottle'],
  kirana: ['rice', 'dal', 'atta', 'onion', 'tomato', 'potato', 'eggs', 'milk', 'tea_leaves', 'sugar', 'oil', 'masala', 'poha_flakes', 'pav', 'vegetables', 'coconut', 'soap', 'water_bottle', 'parle_g', 'banana'],
  fish_market: ['fish', 'chicken', 'eggs'],
  flower: ['rose'],
  /** The UTS mobile ticketing app (bought from anywhere on the phone). */
  uts: ['local_ticket', 'local_pass'],
};
