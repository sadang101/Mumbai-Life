/** Pets (PETS.md): the animals, what they cost, and the needs model. Prices and rates are server-owned (E9). */
import { ITEMS, SHOP_STOCK, type ItemDef } from './items.ts';

export type PetKind = 'indie' | 'cat' | 'labrador' | 'beagle' | 'shepherd' | 'pug';
export type PetSource = 'stray' | 'shelter' | 'shop';

export interface PetSpec {
  kind: PetKind;
  label: string;
  species: 'dog' | 'cat';
  /** Which model file: Rocketbox 'dog_beagle' / 'dog_shepherd', or the CC0 'cat'. */
  model: 'dog_beagle' | 'dog_shepherd' | 'cat';
  /** Size relative to the base model. */
  scale: number;
  /** Colour multiplied over the model's own texture (0xffffff = unchanged). */
  tint: number;
  price: number;
  source: PetSource;
  /** Name suggested in the naming box. */
  defaultName: string;
}

export const PET_SPECS: Record<PetKind, PetSpec> = {
  indie: { kind: 'indie', label: 'Indie dog', species: 'dog', model: 'dog_beagle', scale: 1.1, tint: 0xd9a066, price: 0, source: 'stray', defaultName: 'Bhidu' },
  cat: { kind: 'cat', label: 'Cat', species: 'cat', model: 'cat', scale: 1, tint: 0xffffff, price: 1500, source: 'shelter', defaultName: 'Chiku' },
  labrador: { kind: 'labrador', label: 'Labrador', species: 'dog', model: 'dog_beagle', scale: 1.25, tint: 0xf0c66a, price: 35000, source: 'shop', defaultName: 'Goldie' },
  beagle: { kind: 'beagle', label: 'Beagle', species: 'dog', model: 'dog_beagle', scale: 1, tint: 0xffffff, price: 25000, source: 'shop', defaultName: 'Snoopy' },
  shepherd: { kind: 'shepherd', label: 'German Shepherd', species: 'dog', model: 'dog_shepherd', scale: 1, tint: 0xffffff, price: 45000, source: 'shop', defaultName: 'Rex' },
  pug: { kind: 'pug', label: 'Pug', species: 'dog', model: 'dog_beagle', scale: 0.8, tint: 0xe8c9a0, price: 30000, source: 'shop', defaultName: 'Mochi' },
};

/** What the partner's client is told about a pet that is out with you (so it can show it beside you). */
export interface PartnerPet {
  id: string;
  kind: PetKind;
  name: string;
}

export interface Pet {
  id: string;
  kind: PetKind;
  name: string;
  /** A player id, or 'both' for a pet you share. */
  owner: string;
  /** Home id the pet lives at ('chawl' = Shanti Niwas). */
  home: string;
  hunger: number;
  happiness: number;
  hygiene: number;
  health: number;
  bond: number;
  /** Game day adopted. */
  adopted: number;
  /** Game minute of the last walk. */
  lastWalk?: number;
  /** 'home' waits at home; 'with_you' follows `walker` outdoors on foot. */
  at: 'home' | 'with_you';
  walker?: string;
  /** Game minute a walk started (server checks the 10-minute minimum on end). */
  walkSince?: number;
  lastPlay?: number;
  lastPet?: number;
  /** Game day of the last vet visit. */
  lastVet: number;
  /** Game minutes with all three needs under 20 (neglect clock). */
  neglect: number;
  /** Game minute the pet last had its needs updated. */
  tickedAt: number;
}

// ---------------------------------------------------------------- needs
export const PET_DAY = 1440;
export const HUNGER_PER_DAY = 20;
export const HAPPY_PER_DAY = 15;
export const HAPPY_PER_DAY_DOG_NO_WALK = 25;
export const HYGIENE_PER_DAY = 10;
/** Needs under this for NEGLECT_DAYS game days: health falls. */
export const NEGLECT_LEVEL = 20;
export const NEGLECT_DAYS = 2;
export const VET_FEE = 1500;
export const VET_INTERVAL_DAYS = 30;
export const WALK_MINUTES = 10;
export const STRAY_DAYS = 3;
export const NAME_MAX = 12;
export const PET_COOLDOWN = { play: 10, pet: 4 } as const;
/** A pet at home with a happy pet lifts the owner's mood this much each game hour (max +3). */
export const HOME_MOOD_PER_HOUR = 1;

// ---------------------------------------------------------------- items
const items: ItemDef[] = [
  { id: 'pet_food', name: 'Pet food (day portion)', icon: '🦴', kind: 'misc', price: 120, desc: 'A day of kibble and rice for a dog or a cat.' },
  { id: 'pet_food_premium', name: 'Premium pet food', icon: '🥩', kind: 'misc', price: 300, desc: 'The good stuff from the pet shop. Keeps them fuller and happier.' },
];
for (const it of items) ITEMS[it.id] ??= it;
// Day portions of pet food are sold at every kirana.
if (!SHOP_STOCK.kirana.includes('pet_food')) SHOP_STOCK.kirana.push('pet_food');

/** What a feeding does: [hunger, happiness]. */
export const PET_FOOD: Record<string, [number, number]> = {
  pet_food: [50, 0],
  pet_food_premium: [80, 6],
};

/** Foods a stray accepts when you're making friends. */
export const STRAY_FOODS = ['pet_food', 'pet_food_premium', 'vada_pav', 'bun_maska', 'parle_g', 'pav', 'samosa_pav'];

// ---------------------------------------------------------------- places
/** Rooms where a pet can be bathed: your flat, or the chawl room. */
export function inChawlRoom(x: number, z: number) {
  return Math.abs(x - 60000) < 40 && Math.abs(z - 60000) < 40;
}

export function newPet(kind: PetKind, name: string, owner: string, home: string, day: number, gameMinutes: number): Pet {
  return {
    id: `${kind}${Math.floor(Math.random() * 1e6).toString(36)}`, kind, name, owner, home,
    hunger: 70, happiness: 80, hygiene: 85, health: 100, bond: 0, adopted: day,
    at: 'home', lastVet: day, neglect: 0, tickedAt: gameMinutes,
  };
}

export function cleanPetName(s: unknown, fallback: string) {
  const t = String(s ?? '').replace(/[<>\n\r\t]/g, '').trim().slice(0, NAME_MAX);
  return t || fallback;
}
