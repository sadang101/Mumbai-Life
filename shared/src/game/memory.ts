/** NPC memory, reputation and dialogue conditions (see docs/design/NPC_MEMORY.md). */
import type { RelStage } from './couple.ts';
import type { FlagValue } from '../story/types.ts';

/** Nearest rail station name, e.g. 'Dadar'. */
export type Neighbourhood = string;
export type FactionId = 'syndicate' | 'red_circle' | 'dockyard' | 'black_file' | 'crime_branch';

export const FACTIONS: { id: FactionId; name: string; desc: string }[] = [
  { id: 'syndicate', name: 'The Syndicate', desc: 'Organised crime behind legitimate fronts' },
  { id: 'red_circle', name: 'The Red Circle', desc: 'Political corruption' },
  { id: 'dockyard', name: 'Dockyard Boys', desc: 'Street gang of the docks' },
  { id: 'black_file', name: 'The Black File', desc: 'Influential people with secrets' },
  { id: 'crime_branch', name: 'Mumbai Crime Branch', desc: 'Police, honest and otherwise' },
];

export type MemoryTag =
  | 'paid' | 'didnt_pay' | 'tipped' | 'helped' | 'insulted' | 'lied' | 'betrayed' | 'saved'
  | 'regular' | 'gift' | 'crime_witnessed' | 'snitched' | 'kept_secret' | 'romance_seen' | 'neglected_pet';

export interface MemoryFact { at: number; who: string; tag: MemoryTag; weight: number; spread?: boolean }

export interface NpcMemory {
  /** -100..100 per player. */
  trust: Record<string, number>;
  /** Short-term mood, -100..100, drifts back to 0. */
  mood: number;
  /** Notable facts, newest first, max 12. */
  facts: MemoryFact[];
  notes: Record<string, FlagValue>;
}

export interface ShopMemory {
  visits: Record<string, number>;
  owes: Record<string, number>;
  /** Game minutes the debt was taken (for the 3-day rule). */
  owedAt: Record<string, number>;
  banned: Record<string, boolean>;
}

export interface WorldNpcs {
  npcs: Record<string, NpcMemory>;
  shops: Record<string, ShopMemory>;
}

export interface RepState {
  hoods: Record<Neighbourhood, { street: number; police: number }>;
  factions: Partial<Record<FactionId, number>>;
}

export function newRep(): RepState {
  return { hoods: {}, factions: {} };
}

export function normalizeRep(r: Partial<RepState> | undefined): RepState {
  return { ...newRep(), ...(r ?? {}) };
}

export function normalizeNpcs(w: Partial<WorldNpcs> | undefined): WorldNpcs {
  return { npcs: w?.npcs ?? {}, shops: w?.shops ?? {} };
}

export const REGULAR_VISITS = 5;
export const REGULAR_DISCOUNT = 0.05;
export const STREET_DISCOUNT = 0.05;
export const PAY_LATER_MAX = 200;

/** Memory effect carried by a dialogue choice: applied to the speaking NPC, or `npc`. */
export interface MemEffect {
  tag: MemoryTag;
  trust?: number;
  npc?: string;
  rep?: { faction?: FactionId; hood?: string; delta: number };
}

/** Condition on a dialogue line or choice. */
export interface Cond {
  trust?: [string, number];
  trustBelow?: [string, number];
  fact?: [string, MemoryTag];
  flag?: string;
  notFlag?: string;
  /** Flag equals a value (story branches: { flagIs: ['bag_choice', 'kadam'] }). */
  flagIs?: [string, FlagValue];
  stage?: RelStage;
  rep?: [FactionId, number];
  /** Mood of an NPC below a value. */
  moodBelow?: [string, number];
  /** Trust between the two of you (the lower of the two scores, 0–100) at least / below a value. */
  couple?: number;
  coupleBelow?: number;
  /** Every one of these holds / at least one holds (endings combine several flags). */
  all?: Cond[];
  any?: Cond[];
}

/** What a player's client knows about NPC memory: their own trust and fact tags only. */
export interface MemoryView {
  trust: Record<string, number>;
  facts: Record<string, MemoryTag[]>;
  mood: Record<string, number>;
  /** Shop ids where the player is a regular / banned / owes money. */
  regular: string[];
  banned: string[];
  owes: Record<string, number>;
}

export interface CondContext {
  view: MemoryView | null;
  flags: Record<string, FlagValue>;
  stage: RelStage;
  stageIndex: (s: RelStage) => number;
  factions: Partial<Record<FactionId, number>>;
  /** Trust between the two players (the lower score); absent counts as the starting 50. */
  couple?: number;
}

export function evalCond(c: Cond | undefined, ctx: CondContext): boolean {
  if (!c) return true;
  const v = ctx.view;
  if (c.trust && (v?.trust[c.trust[0]] ?? 0) < c.trust[1]) return false;
  if (c.trustBelow && (v?.trust[c.trustBelow[0]] ?? 0) >= c.trustBelow[1]) return false;
  if (c.fact && !(v?.facts[c.fact[0]] ?? []).includes(c.fact[1])) return false;
  if (c.flag && !ctx.flags[c.flag]) return false;
  if (c.notFlag && ctx.flags[c.notFlag]) return false;
  if (c.flagIs && ctx.flags[c.flagIs[0]] !== c.flagIs[1]) return false;
  if (c.stage && ctx.stageIndex(ctx.stage) < ctx.stageIndex(c.stage)) return false;
  if (c.rep && (ctx.factions[c.rep[0]] ?? 0) < c.rep[1]) return false;
  if (c.moodBelow && (v?.mood[c.moodBelow[0]] ?? 0) >= c.moodBelow[1]) return false;
  const couple = ctx.couple ?? 50;
  if (c.couple != null && couple < c.couple) return false;
  if (c.coupleBelow != null && couple >= c.coupleBelow) return false;
  if (c.all && !c.all.every((x) => evalCond(x, ctx))) return false;
  if (c.any && !c.any.some((x) => evalCond(x, ctx))) return false;
  return true;
}

export const clamp100 = (n: number) => Math.max(-100, Math.min(100, n));
