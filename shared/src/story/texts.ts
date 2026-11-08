import type { FlagValue } from './types.ts';

/**
 * Phone-driven story (MISSIONS.md §6): text threads from story NPCs and unknown numbers. A `text` quest
 * step delivers a script's messages into the player's thread; picking a reply sets only the flags that
 * reply declares (PRINCIPLES.md E9) and completes the step. Silence past `timeout` sets `timeoutFlag`
 * and completes it too (the "ignore" branch).
 */
export interface TextScript {
  id: string;
  /** Thread key: an NPC id, or 'unknown' for an unknown number. */
  from: string;
  /** Name shown on the thread. */
  name: string;
  lines: string[];
  replies: { t: string; set?: Record<string, FlagValue> }[];
  /** Game minutes before silence counts as an answer. */
  timeout?: number;
  timeoutFlag?: string;
}

const list: TextScript[] = [];

export const TEXTS: Record<string, TextScript> = Object.fromEntries(list.map((s) => [s.id, s]));

export function registerTexts(defs: TextScript[]) {
  for (const d of defs) TEXTS[d.id] = d;
}

/** One phone thread in a player's save. */
export interface TextThread {
  name: string;
  msgs: { me: boolean; t: string; gm: number }[];
  /** Script whose replies are on offer right now. */
  pending?: string;
  unread: number;
}
