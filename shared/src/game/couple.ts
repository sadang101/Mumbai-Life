import type { OwnedHome } from './homes.ts';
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
];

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
  /** Joint homes, paid from the joint account (PHASE5 5C). */
  homes?: OwnedHome[];
}

export function newShared(): SharedState {
  return { joint: 0, jointTxns: [], messages: [], readUpTo: {}, bond: 0, stage: 'strangers' };
}

export function normalizeShared(s: Partial<SharedState> | undefined): SharedState {
  return { ...newShared(), ...(s ?? {}) };
}
