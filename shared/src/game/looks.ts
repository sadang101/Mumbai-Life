import type { Gender } from '../constants.ts';

/** How a player's character looks. Head and hair come from `face`, clothes from `outfit` (both avatar ids). */
export interface Look {
  face: string;
  outfit: string;
  /** Outfit colourway index into COLORWAYS (0 = as designed). */
  hue: number;
  /** Index into SKIN_TONES. */
  skin: number;
  /** Index into HAIR_COLORS. */
  hair: number;
}

/** Faces to choose from in the character creator (avatars without helmets, caps or uniforms on the head). */
export const FACES: Record<Gender, string[]> = {
  male: ['sarang', 'm_casual1', 'm_casual2', 'm_casual3', 'm_casual4', 'm_hoodie', 'm_kurta', 'm_office1', 'm_office2', 'm_shirt', 'm_worker'],
  female: ['anna', 'f_cardigan', 'f_casual1', 'f_casual2', 'f_casual3', 'f_dress', 'f_office1', 'f_office2', 'f_salwar', 'f_student'],
};

export interface OutfitDef {
  /** Avatar whose body (clothes) is used. */
  id: string;
  gender: Gender;
  name: string;
  brand: string;
  price: number;
  /** Free at character creation. */
  starter?: boolean;
}

export const OUTFITS: OutfitDef[] = [
  { id: 'sarang', gender: 'male', name: 'Zip hoodie & jeans', brand: 'Naik', price: 2400, starter: true },
  { id: 'm_casual1', gender: 'male', name: 'Polo & chinos', brand: 'Allan Sully', price: 2900, starter: true },
  { id: 'm_casual2', gender: 'male', name: 'Graphic tee & jeans', brand: 'H&N', price: 1600, starter: true },
  { id: 'm_casual3', gender: 'male', name: 'Check shirt & jeans', brand: "Leevi's", price: 2600 },
  { id: 'm_casual4', gender: 'male', name: 'Weekend layers', brand: 'Zaara', price: 3400 },
  { id: 'm_hoodie', gender: 'male', name: 'Pullover hoodie', brand: 'Abibas', price: 2200 },
  { id: 'm_shirt', gender: 'male', name: 'Linen shirt', brand: 'Eastside', price: 1900 },
  { id: 'm_kurta', gender: 'male', name: 'Cotton kurta', brand: 'FabBharat', price: 2100 },
  { id: 'm_office1', gender: 'male', name: 'Office formals', brand: 'Raymund', price: 4800 },
  { id: 'm_office2', gender: 'male', name: 'Two-piece suit', brand: 'Raymund', price: 9500 },
  { id: 'm_worker', gender: 'male', name: 'Workwear', brand: 'Dadar Market', price: 900 },
  { id: 'anna', gender: 'female', name: 'Tee & jeans', brand: 'H&N', price: 1800, starter: true },
  { id: 'f_casual1', gender: 'female', name: 'Casual top & jeans', brand: 'Zaara', price: 2600, starter: true },
  { id: 'f_student', gender: 'female', name: 'College casuals', brand: 'Eastside', price: 1500, starter: true },
  { id: 'f_casual2', gender: 'female', name: 'Shirt & trousers', brand: 'Allan Sully', price: 2800 },
  { id: 'f_casual3', gender: 'female', name: 'Weekend layers', brand: "Leevi's", price: 3100 },
  { id: 'f_cardigan', gender: 'female', name: 'Cardigan set', brand: 'Beeba', price: 2900 },
  { id: 'f_dress', gender: 'female', name: 'Midi dress', brand: 'Zaara', price: 3900 },
  { id: 'f_salwar', gender: 'female', name: 'Salwar kameez', brand: 'FabBharat', price: 3200 },
  { id: 'f_office1', gender: 'female', name: 'Office blazer', brand: 'Raymund', price: 5200 },
  { id: 'f_office2', gender: 'female', name: 'Business suit', brand: 'Raymund', price: 8900 },
];

export const OUTFIT_BY_ID: Record<string, OutfitDef> = Object.fromEntries(OUTFITS.map((o) => [o.id, o]));

/**
 * Clothing colourways. `target` is the hue (0..1) the outfit's main garment is turned to (other garments
 * rotate by the same amount); `sat` scales saturation. Skin is left alone. `swatch` is for the UI.
 */
export const COLORWAYS: { name: string; target: number | null; sat: number; swatch: string }[] = [
  { name: 'Original', target: null, sat: 1, swatch: '' },
  { name: 'Ocean', target: 0.6, sat: 1.1, swatch: '#2f6fd6' },
  { name: 'Forest', target: 0.38, sat: 0.95, swatch: '#2e8b57' },
  { name: 'Maroon', target: 0.97, sat: 1.15, swatch: '#8b1e3f' },
  { name: 'Mustard', target: 0.12, sat: 1.25, swatch: '#d4a017' },
  { name: 'Charcoal', target: null, sat: 0.12, swatch: '#4a4a4a' },
];

/** Multipliers on the avatar's own skin texture. */
export const SKIN_TONES: { name: string; rgb: [number, number, number] }[] = [
  { name: 'Fair', rgb: [1.12, 1.07, 1.03] },
  { name: 'Wheatish', rgb: [1, 1, 1] },
  { name: 'Brown', rgb: [0.88, 0.82, 0.77] },
  { name: 'Dusky', rgb: [0.76, 0.68, 0.62] },
  { name: 'Dark', rgb: [0.62, 0.54, 0.49] },
];

export const HAIR_COLORS: { name: string; rgb: [number, number, number] }[] = [
  { name: 'Natural', rgb: [1, 1, 1] },
  { name: 'Black', rgb: [0.38, 0.36, 0.35] },
  { name: 'Brown', rgb: [0.85, 0.66, 0.5] },
  { name: 'Burgundy', rgb: [0.9, 0.45, 0.42] },
];

export const DEFAULT_LOOK: Record<string, Look> = {
  sarang: { face: 'sarang', outfit: 'sarang', hue: 0, skin: 1, hair: 0 },
  anna: { face: 'anna', outfit: 'anna', hue: 0, skin: 1, hair: 0 },
};

export const outfitKey = (outfit: string, hue: number) => `${outfit}|${hue}`;

/** Checks a look is made of valid parts for this gender. Ownership is checked by the server. */
export function validLook(l: Look, gender: Gender) {
  return (
    !!l &&
    FACES[gender].includes(l.face) &&
    OUTFIT_BY_ID[l.outfit]?.gender === gender &&
    Number.isInteger(l.hue) && l.hue >= 0 && l.hue < COLORWAYS.length &&
    Number.isInteger(l.skin) && l.skin >= 0 && l.skin < SKIN_TONES.length &&
    Number.isInteger(l.hair) && l.hair >= 0 && l.hair < HAIR_COLORS.length
  );
}
