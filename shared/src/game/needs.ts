export interface Needs {
  hunger: number;
  energy: number;
  hygiene: number;
  mood: number;
  health: number;
}

export const NEED_KEYS: (keyof Needs)[] = ['hunger', 'energy', 'hygiene', 'mood', 'health'];

/** Change per game hour while awake. */
export const NEED_DECAY: Needs = {
  hunger: -100 / 22,
  energy: -100 / 20,
  hygiene: -100 / 36,
  mood: 0,
  health: 0,
};

/** Energy regained per game hour asleep in a bed. */
export const SLEEP_RATE = 100 / 7;

export function clampNeeds(n: Needs) {
  for (const k of NEED_KEYS) n[k] = Math.max(0, Math.min(100, n[k]));
  return n;
}

/**
 * Mood drifts towards a target set by how well the other needs are looked after; health falls
 * when starving or exhausted and slowly recovers otherwise.
 */
export function tickNeeds(n: Needs, gameHours: number, asleep: boolean) {
  n.hunger += NEED_DECAY.hunger * gameHours * (asleep ? 0.5 : 1);
  n.hygiene += NEED_DECAY.hygiene * gameHours * (asleep ? 0.4 : 1);
  n.energy += asleep ? SLEEP_RATE * gameHours : NEED_DECAY.energy * gameHours;
  const target = 35 + 0.25 * n.hunger + 0.2 * n.energy + 0.2 * n.hygiene - (n.health < 40 ? 20 : 0);
  n.mood += (target - n.mood) * Math.min(1, gameHours * 0.25);
  if (n.hunger <= 0 || n.energy <= 0) n.health -= 4 * gameHours;
  else if (n.hunger > 30 && n.energy > 20) n.health += 1.5 * gameHours;
  return clampNeeds(n);
}

export const DEFAULT_NEEDS: Needs = { hunger: 70, energy: 85, hygiene: 60, mood: 60, health: 100 };
