import type { OwnedHome } from './homes.ts';
import type { Pet } from './pets.ts';
/** Where Sarang and Anna are as a couple. The story moves them along; bond moves within a stage. */
export type RelStage = 'strangers' | 'friends' | 'close' | 'dating' | 'engaged' | 'married';

export const REL_STAGES: { id: RelStage; name: string }[] = [
  { id: 'strangers', name: 'Strangers' },
  { id: 'friends', name: 'Friends' },
  { id: 'close', name: 'Close friends' },
  { id: 'dating', name: 'Dating' },
  { id: 'engaged', name: 'Engaged' },
  { id: 'married', name: 'Married' },
];

export const stageIndex = (s: RelStage) => REL_STAGES.findIndex((x) => x.id === s);

export interface InteractionDef {
  id: string;
  label: string;
  icon: string;
  /** Lowest relationship stage that allows it. */
  stage: RelStage;
  /** Needs the partner to accept. */
  ask: boolean;
  /** Bond points gained (once per game hour per interaction). */
  bond: number;
  /** Seconds the animation plays. */
  duration: number;
  /** Partner stands this far away (centre to centre), facing you; for holding hands, beside you on your right. */
  distance: number;
}

export const INTERACTIONS: InteractionDef[] = [
  { id: 'wave', label: 'Wave', icon: '👋', stage: 'strangers', ask: false, bond: 0, duration: 2.5, distance: 0 },
  { id: 'namaste', label: 'Namaste', icon: '🙏', stage: 'strangers', ask: false, bond: 0, duration: 2, distance: 0 },
  { id: 'highfive', label: 'High five', icon: '✋', stage: 'friends', ask: true, bond: 2, duration: 1.8, distance: 0.85 },
  { id: 'dance', label: 'Dance together', icon: '💃', stage: 'friends', ask: true, bond: 3, duration: 8, distance: 1.2 },
  { id: 'laugh', label: 'Share a joke', icon: '😂', stage: 'friends', ask: true, bond: 2, duration: 4, distance: 1.1 },
  { id: 'hug', label: 'Hug', icon: '🤗', stage: 'close', ask: true, bond: 4, duration: 3.5, distance: 0.5 },
  // Hold hands and carry are links: they last until either of you lets go (SPRINT_STREETS §3).
  { id: 'hold', label: 'Hold hands', icon: '🤝', stage: 'dating', ask: true, bond: 3, duration: 6, distance: 0.6 },
  { id: 'carry', label: 'Pick up', icon: '🫶', stage: 'close', ask: true, bond: 4, duration: 0, distance: 0.4 },
  { id: 'kiss', label: 'Kiss', icon: '💋', stage: 'dating', ask: true, bond: 6, duration: 3, distance: 0.42 },
  { id: 'askout', label: 'Ask out on a date', icon: '🌹', stage: 'close', ask: true, bond: 5, duration: 3, distance: 1 },
  // RELATIONSHIP.md "Proposal": needs a ring from the mall jeweller and a strong bond.
  { id: 'propose', label: 'Propose', icon: '💍', stage: 'dating', ask: true, bond: 10, duration: 5, distance: 0.9 },
];

/** Why trust moved (newest last, kept short; shown on the couple card). */
export interface TrustNote {
  day: number;
  who: string;
  by: number;
  why: string;
}

/** Where each player's trust starts (0–100). */
export const TRUST_START = 50;
/** At or below this, the "Something's wrong" chapter opens (RELATIONSHIP.md). */
export const TRUST_LOW = 30;
/** Your partner's trust in you needed before you can propose. Below the start value on purpose: only broken trust blocks it. */
export const PROPOSE_TRUST = 40;
/** Trust lost for making a `big` decision without your partner beside you. */
export const TRUST_ALONE_COST = 10;
/** "Beside you" for a big decision, in metres. */
export const BIG_DECISION_RANGE = 30;
/** Trust each of you gets back by finishing "Something's wrong". */
export const TRUST_MAKE_UP = 20;
/** Bond never fades below this for the stage you have reached. */
export const STAGE_BOND_FLOOR: Record<RelStage, number> = { strangers: 0, friends: 10, close: 40, dating: 60, engaged: 60, married: 70 };
/** Game days without doing anything together before bond starts to fade (1 a day). */
export const BOND_QUIET_DAYS = 3;

/** How far `id` can be trusted by their partner (0–100). */
export function trustOf(sh: SharedState, id: string) {
  return sh.trust?.[id] ?? TRUST_START;
}

/** Rings that make a proposal possible (sold by the mall's jewellers, PHASE5 5B). */
export const RING_ITEMS = ['ring_solitaire', 'ring_gold', 'ring_silver'];
/** Bond needed before a proposal can be made (trust joins this when RELATIONSHIP trust lands). */
export const PROPOSE_BOND = 85;

export const INTERACTION_BY_ID: Record<string, InteractionDef> = Object.fromEntries(INTERACTIONS.map((i) => [i.id, i]));

/** A text message between the two players. */
export interface DirectMessage {
  id: number;
  from: string;
  text: string;
  /** Real time (ms) it was sent. */
  at: number;
  /** Game minutes when it was sent. */
  gm: number;
}

/** World state that belongs to both players. */

export interface SharedState {
  joint: number;
  jointTxns: { at: number; text: string; amount: number; by: string }[];
  messages: DirectMessage[];
  /** Messages each player has read up to (message id). */
  readUpTo: Record<string, number>;
  bond: number;
  stage: RelStage;
  /** Game day of the last date (dates give bond once per day, RELATIONSHIP.md). */
  lastDateDay?: number;
  /** Game day the last rose was given (server/src/dates.ts: one gift bonus a day). */
  lastGiftDay?: number;
  /** Joint homes, paid from the joint account (PHASE5 5C). */
  homes?: OwnedHome[];
  /** Pets you share (PETS.md). */
  pets?: Pet[];
  /** How far each of you can be trusted by the other, 0–100 (RELATIONSHIP.md "Trust"). Missing = 50. */
  trust?: Record<string, number>;
  trustLog?: TrustNote[];
  /** Game day of the last thing you did together (an interaction, a date). Bond fades after a few quiet days. */
  lastTogetherDay?: number;
  /** Last game day the fade was checked. */
  decayDay?: number;
  /** Last game day each of you was online. Nothing fades while one of you is away. */
  seenDay?: Record<string, number>;
}

export function newShared(): SharedState {
  return { joint: 0, jointTxns: [], messages: [], readUpTo: {}, bond: 0, stage: 'strangers' };
}

export function normalizeShared(s: Partial<SharedState> | undefined): SharedState {
  return { ...newShared(), ...(s ?? {}) };
}
