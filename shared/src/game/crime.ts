/** Crime, police and jail data shared by server and client (see docs/design/CRIME_JAIL.md). */

export type CrimeKind =
  | 'ticketless' | 'shoplift' | 'pickpocket' | 'assault' | 'smuggling' | 'betting' | 'fencing'
  | 'laundering' | 'big_job' | 'insider_trading' | 'bribery' | 'resisting' | 'framed';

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
  framed: { name: 'Possession of stolen phones', severity: 3, wanted: 3 },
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
  /** Fine to pay for a lock-up release. */
  fine: number;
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
export const HAWALA_CUT = 0.25;
export const BRIBE_PER_STAR = 500;
export const VISITOR_PASS = 50;
export const LEGAL_AID_FEE = 2000;
export const JAIL_WAGE = 50;
export const STORY_BAIL = 150_000;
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
