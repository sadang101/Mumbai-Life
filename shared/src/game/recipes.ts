/** Home cooking. Ingredients are consumed; one cook makes `servings` portions. */
export interface RecipeDef {
  id: string;
  name: string;
  makes: string;
  servings: number;
  needs: Record<string, number>;
  /** Game minutes at the stove. */
  minutes: number;
  /** Cooking skill needed (0-100) and gained. */
  skill: number;
  xp: number;
  /** Unlocked by a story flag instead of being known from the start. */
  unlock?: string;
}

export const RECIPES: RecipeDef[] = [
  { id: 'home_chai', name: 'Chai', makes: 'home_chai', servings: 2, needs: { milk: 1, tea_leaves: 1, sugar: 1 }, minutes: 10, skill: 0, xp: 2 },
  { id: 'poha', name: 'Kanda poha', makes: 'poha', servings: 2, needs: { poha_flakes: 1, onion: 1, oil: 1 }, minutes: 20, skill: 0, xp: 4 },
  { id: 'egg_bhurji', name: 'Egg bhurji pav', makes: 'egg_bhurji', servings: 2, needs: { eggs: 1, onion: 1, pav: 1 }, minutes: 15, skill: 5, xp: 5 },
  { id: 'dal_rice', name: 'Dal chawal', makes: 'dal_rice', servings: 3, needs: { rice: 1, dal: 1, masala: 1 }, minutes: 40, skill: 5, xp: 6 },
  { id: 'aloo_sabzi', name: 'Aloo sabzi & roti', makes: 'aloo_sabzi', servings: 3, needs: { potato: 1, atta: 1, oil: 1, masala: 1 }, minutes: 45, skill: 10, xp: 7 },
  { id: 'veg_pulao', name: 'Veg pulao', makes: 'veg_pulao', servings: 3, needs: { rice: 1, vegetables: 1, masala: 1 }, minutes: 35, skill: 15, xp: 8 },
  { id: 'chicken_curry', name: 'Chicken curry & rice', makes: 'chicken_curry', servings: 3, needs: { chicken: 1, onion: 1, tomato: 1, masala: 1, rice: 1 }, minutes: 60, skill: 25, xp: 12 },
  { id: 'kerala_fish_curry', name: 'Kerala fish curry', makes: 'kerala_fish_curry', servings: 3, needs: { fish: 1, coconut: 1, masala: 1, rice: 1 }, minutes: 50, skill: 20, xp: 14, unlock: 'recipe_kerala_fish' },
  { id: 'home_kheema_pav', name: "Fatima's kheema pav", makes: 'home_kheema_pav', servings: 3, needs: { chicken: 1, onion: 1, masala: 1, pav: 1 }, minutes: 55, skill: 20, xp: 14, unlock: 'recipe_kheema' },
];
