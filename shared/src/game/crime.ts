/** Crime, police and jail data shared by server and client (see docs/design/CRIME_JAIL.md). */

export type CrimeKind =
  | 'ticketless' | 'shoplift' | 'pickpocket' | 'assault' | 'smuggling' | 'betting' | 'fencing'
  | 'laundering' | 'big_job' | 'insider_trading' | 'bribery' | 'resisting' | 'framed' | 'dine_and_dash' | 'raid';

export interface CrimeDef {
  name: string;
  /** 0 = not a police matter, 1 minor, 2 serious, 3 major. */
  severity: number;
  /** Stars when witnessed by police. */
  wanted: number;
}

export const CRIMES: Record<CrimeKind, CrimeDef> = {
  ticketless: { name: 'Ticketless travel', severity: 0, wanted: 0 },
  shoplift: { name: 'Shoplifting', severity: 1, wanted: 1 },
  pickpocket: { name: 'Pickpocketing', severity: 1, wanted: 1 },
  assault: { name: 'Assault', severity: 2, wanted: 2 },
  smuggling: { name: 'Smuggling', severity: 2, wanted: 3 },
  betting: { name: 'Illegal betting', severity: 2, wanted: 3 },
  fencing: { name: 'Receiving stolen goods', severity: 1, wanted: 1 },
  laundering: { name: 'Money laundering', severity: 3, wanted: 3 },
  big_job: { name: 'Organised crime', severity: 3, wanted: 4 },
  insider_trading: { name: 'Insider trading', severity: 2, wanted: 0 },
  bribery: { name: 'Bribing an officer', severity: 1, wanted: 0 },
  resisting: { name: 'Resisting arrest', severity: 1, wanted: 1 },
  dine_and_dash: { name: 'Leaving without paying', severity: 1, wanted: 1 },
  framed: { name: 'Possession of stolen phones', severity: 3, wanted: 3 },
  raid: { name: 'Found with proceeds of crime (raid)', severity: 3, wanted: 5 },
};

export interface JailTerm {
  /** Game minutes when locked up. */
  since: number;
  /** Game minutes when the sentence ends (null = held until the story or bail releases you). */
  until: number | null;
  story: boolean;
  /** Bail amount (null = no bail possible). */
  bail: number | null;
  /** Days without incident (each takes a day off, up to 30% of the sentence). */
  goodDays: number;
  /** Workshop wages, paid out on release. */
  wages: number;
  /** Where: lock-up at a police station or Arthur Road. */
  where: 'lockup' | 'arthur_road';
  reason: CrimeKind;
  /** Game day of the last workshop shift (one paid shift per day). */
  workedDay: number;
  /** Game day of the last incident (fight). */
  incidentDay: number;
  /** Lawyer hired for the hearing. */
  lawyer: boolean;
  /** Court hearing still to come (sentence not yet decided). */
  hearing: boolean;
  /** Fine charged for a lock-up release. */
  fine: number;
  /** Original sentence length in game minutes (the good-behaviour cap is 30% of it). */
  length: number;
  /** Minutes already taken off for good behaviour. */
  cut?: number;
  /** Game day of the last roll call attended. */
  countDay: number;
  /** Partner visiting right now. */
  visiting: boolean;
}

export interface CrimeState {
  dirty: number;
  wanted: number;
  /** Game minutes the wanted level last rose (decay timer). */
  wantedAt: number;
  /** Game minutes police last had eyes on the player. */
  seenAt: number;
  record: { at: number; crime: CrimeKind; outcome: string }[];
  jail: JailTerm | null;
  /** Day a constable last let something slide or stopped you (once per day). */
  stopDay: number;
  /** Laundering through businesses today (game day + amount). */
  launderDay: number;
  launderedToday: number;
  /** Audit risk 0..100 from laundering and suspicious trades. */
  heat: number;
  /** Stolen goods carried (item id -> qty) waiting for the fence. */
  stolen: Record<string, number>;
  /** A shady job in progress. */
  job: ShadyJob | null;
}

export interface ShadyJob {
  kind: 'smuggling' | 'betting';
  /** Place id to pick up from / drop at. */
  from: string;
  to: string;
  picked: boolean;
  pay: number;
  /** Game minutes deadline. */
  until: number;
}

export function newCrimeState(): CrimeState {
  // (fields listed in CrimeState)
  return {
    dirty: 0, wanted: 0, wantedAt: 0, seenAt: 0, record: [], jail: null, stopDay: 0,
    launderDay: 0, launderedToday: 0, heat: 0, stolen: {}, job: null,
  };
}

export function normalizeCrime(c: Partial<CrimeState> | undefined): CrimeState {
  return { ...newCrimeState(), ...(c ?? {}) };
}

/** Stars decay one per this many game minutes out of police sight. */
export const WANTED_DECAY_MIN = 120;
/** The Crime Branch raid on your home at five stars: seconds of warning at the door (CRIME_JAIL.md). */
export const RAID_WARNING_SECONDS = 20;
/** At four and five stars the wanted level still fades, but this many times slower. */
export const HIGH_STAR_DECAY_FACTOR = 2;
export const HAWALA_CUT = 0.25;
export const BRIBE_PER_STAR = 500;
export const VISITOR_PASS = 50;
export const LEGAL_AID_FEE = 2000;
export const JAIL_WAGE = 50;
export const STORY_BAIL = 25_000;
/** Visiting hours at Arthur Road. */
export const VISIT_HOURS: [number, number][] = [[10, 12], [15, 17]];

export function fineFor(kind: CrimeKind, wanted: number) {
  const sev = CRIMES[kind]?.severity ?? 1;
  return Math.min(5000, 250 + sev * 750 * Math.max(1, wanted));
}

export function isVisitingHours(hour: number) {
  return VISIT_HOURS.some(([a, b]) => hour >= a && hour < b);
}

/** Jail routine slot for a game hour. */
export function jailSlot(hour: number, minute: number): { id: string; label: string } {
  const m = hour * 60 + minute;
  if (m < 6 * 60) return { id: 'sleep', label: 'Lights out' };
  if (m < 6 * 60 + 30) return { id: 'count', label: 'Morning count (yard)' };
  if (m < 9 * 60) return { id: 'breakfast', label: 'Breakfast (mess)' };
  if (m < 13 * 60) return { id: 'work', label: 'Workshop' };
  if (m < 14 * 60) return { id: 'lunch', label: 'Lunch (mess)' };
  if (m < 17 * 60) return { id: 'yard', label: 'Yard time' };
  if (m < 18 * 60 + 30) return { id: 'count', label: 'Evening count (yard)' };
  if (m < 21 * 60) return { id: 'dinner', label: 'Dinner and barrack' };
  return { id: 'sleep', label: 'Lights out' };
}

// ---------------------------------------------------------------- detection and payouts (server-owned, PRINCIPLES E9)
/**
 * Minimum chance a crime is noticed, whatever the client reports. Client reports (police in view,
 * witnesses) can only raise it. Low police rep in the neighbourhood raises it further.
 */
export const DETECTION_MIN: Partial<Record<CrimeKind, number>> = {
  pickpocket: 0.15, shoplift: 0.12, assault: 0.3, smuggling: 0.1, betting: 0.08, fencing: 0.05, laundering: 0.03,
};
/** Chance the attempt itself works, from the mini-game quality (0..1). */
export function attemptChance(kind: CrimeKind, quality: number) {
  const q = Math.max(0, Math.min(1, quality));
  if (kind === 'pickpocket') return 0.3 + 0.6 * q;
  if (kind === 'shoplift') return 0.35 + 0.55 * q;
  return 0.5 + 0.4 * q;
}
/** Pickpocket haul range (cash, rupees) and chance of a phone to fence. */
export const PICKPOCKET_CASH: [number, number] = [50, 800];
export const PICKPOCKET_PHONE_CHANCE = 0.2;
/** What the fence pays for stolen goods: 40% of these values, as dirty money. */
export const STOLEN_VALUES: Record<string, { name: string; value: number }> = {
  stolen_phone: { name: 'Stolen phone', value: 6000 },
  stolen_wallet: { name: 'Stolen wallet', value: 1500 },
};
export const FENCE_RATE = 0.4;
/** Smuggling run pay (dirty), by how fast the drop is made. */
export const SMUGGLING_PAY: [number, number] = [3000, 8000];
export const SMUGGLING_MINUTES = 120;
/** Win chance in a fist fight from mini-game quality, fitness (0..100) and energy (0..100). */
export function fightChance(quality: number, fitness: number, energy: number) {
  return Math.max(0.05, Math.min(0.95, 0.15 + 0.6 * Math.max(0, Math.min(1, quality)) + fitness / 250 + (energy - 50) / 250));
}

// ---------------------------------------------------------------- Arthur Road (interior far off the map, like the chawl)
export const JAIL_ORIGIN = { x: 64000, y: 0, z: 60000 };
/** Spots relative to JAIL_ORIGIN (metres). */
export const JAIL_SPOTS = {
  barrack: { x: 0, z: -14 },
  bunks: { x: 6, z: -16 },
  yard: { x: 0, z: 12 },
  mess: { x: -16, z: -6 },
  workshop: { x: 16, z: -6 },
  phone: { x: -8, z: 4 },
  visitInmate: { x: 22, z: 10 },
  visitVisitor: { x: 22, z: 13.2 },
  lockup: { x: -22, z: 12 },
} as const;
export const JAIL_RADIUS = 40;

export function inJailArea(x: number, z: number) {
  return Math.abs(x - JAIL_ORIGIN.x) < JAIL_RADIUS && Math.abs(z - JAIL_ORIGIN.z) < JAIL_RADIUS;
}
