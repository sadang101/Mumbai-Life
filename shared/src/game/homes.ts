/**
 * Homes (PHASE5.md 5C): listings in real residential buildings, renting with a deposit, buying with a
 * home loan, auto-debited rent and EMIs, eviction and repossession. Prices follow ECONOMY.md (scaled
 * for the game). The server generates listings and owns every payment (PRINCIPLES.md E9).
 */
import type { Placed } from './furniture.ts';

export type HomeKind = '1rk' | '1bhk' | '2bhk' | '3bhk';

export const HOME_KIND_NAMES: Record<HomeKind, string> = { '1rk': '1 RK', '1bhk': '1 BHK', '2bhk': '2 BHK', '3bhk': '3 BHK' };

/** Areas with listings: station (neighbourhood) → 1BHK monthly rent and purchase price. */
export const HOME_AREAS: { hood: string; rent: number; price: number; sea?: boolean }[] = [
  { hood: 'Dadar', rent: 12_000, price: 2_500_000 },
  { hood: 'Parel', rent: 14_000, price: 3_000_000 },
  { hood: 'Matunga', rent: 13_000, price: 2_700_000 },
  { hood: 'Kurla', rent: 9_000, price: 1_800_000 },
  { hood: 'Bandra', rent: 22_000, price: 4_000_000, sea: true },
  { hood: 'Andheri', rent: 15_000, price: 3_000_000 },
  { hood: 'Ghatkopar', rent: 12_000, price: 2_400_000 },
  { hood: 'Churchgate', rent: 25_000, price: 5_500_000, sea: true },
  { hood: 'Lower Parel', rent: 20_000, price: 4_500_000, sea: true },
  { hood: 'Mahim Junction', rent: 13_000, price: 2_600_000, sea: true },
  // The suburbs (full-city map, Dec 2026): appended so the older listings keep their names.
  { hood: 'Chembur', rent: 13_000, price: 2_700_000 },
  { hood: 'Goregaon', rent: 14_000, price: 2_900_000 },
  { hood: 'Malad', rent: 13_000, price: 2_600_000 },
  { hood: 'Borivali', rent: 13_000, price: 2_600_000 },
  { hood: 'Mulund', rent: 12_000, price: 2_400_000 },
];

const SIZE: Record<HomeKind, number> = { '1rk': 0.6, '1bhk': 1, '2bhk': 1.7, '3bhk': 2.8 };

export interface HomeListing {
  id: string;
  hood: string;
  kind: HomeKind;
  /** Building name (real name when OSM has one). */
  name: string;
  /** Street door (where you enter). */
  x: number;
  z: number;
  floor: number;
  sea: boolean;
  rent: number;
  price: number;
}

export function homePrices(area: (typeof HOME_AREAS)[number], kind: HomeKind, floor: number, sea: boolean) {
  const k = SIZE[kind] * (1 + Math.max(0, floor - 2) * 0.01) * (sea ? 1.6 : 1);
  return { rent: Math.round((area.rent * k) / 500) * 500, price: Math.round((area.price * k) / 50_000) * 50_000 };
}

/** Deposit + first month when renting. */
export const RENT_DEPOSIT_MONTHS = 2;
export const HOME_MONTH_DAYS = 30;
export const LOAN_RATE = 0.085;
export const LOAN_MAX = 0.8;

/** Monthly EMI for a loan of `principal` over `years` (one game month = 30 game days). */
export function emi(principal: number, years: number) {
  const r = LOAN_RATE / 12, n = Math.round(years * 12);
  return Math.round((principal * r * (1 + r) ** n) / ((1 + r) ** n - 1));
}

/** A home you rent or own (PlayerSave.homes, or SharedState.homes for a joint home). */
export interface OwnedHome {
  id: string;
  kind: 'rent' | 'own';
  since: number;
  /** Game day the next rent or EMI is due. */
  nextDue: number;
  /** Monthly payment (rent, or EMI while a loan is open). */
  monthly: number;
  /** Loan outstanding and months left (owned homes). */
  loan?: { left: number; months: number };
  missed: number;
  /** Shared by both players (paid from the joint account). */
  joint?: boolean;
  /** Furniture standing in the flat (PHASE5 5C). */
  furniture?: Placed[];
}

/** The flat interior, far off the map (one template for now; PHASE5 5C). */
export const FLAT_ORIGIN = { x: 72000, y: 0, z: 60000 };
export const FLAT_HALF = { x: 6, z: 4.5 };
export function inFlat(x: number, z: number) {
  return Math.abs(x - FLAT_ORIGIN.x) < FLAT_HALF.x + 1.5 && Math.abs(z - FLAT_ORIGIN.z) < FLAT_HALF.z + 1.5;
}
