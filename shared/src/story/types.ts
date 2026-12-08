import type { RelStage } from '../game/couple.ts';
import type { CrimeKind } from '../game/crime.ts';
import type { Cond, FactionId, MemEffect } from '../game/memory.ts';
export type PlayerId = 'sarang' | 'anna';
export type FlagValue = string | number | boolean;

/** A story character placed in the world. The first matching `where` entry decides where they stand. */
export interface NpcDef {
  id: string;
  name: string;
  /** Avatar id from client/public/models/manifest.json. */
  avatar: string;
  title?: string;
  where: { place: string; hours?: [number, number]; flag?: string; notFlag?: string; quest?: string; action?: string }[];
  /** NPCs who share gossip with this one (NPC_MEMORY.md). */
  knows?: string[];
  /** Starting trust for both players. */
  baseTrust?: number;
}

export interface Choice {
  t: string;
  /** Flags set on the player when picked. */
  set?: Record<string, FlagValue>;
  /** Jump to line index; omitted = next line. */
  next?: number;
  end?: boolean;
  /** Money moved when picked (negative = player pays). Choice is disabled if the player can't afford it. */
  money?: number;
  /** Choice is only offered when this holds (NPC_MEMORY.md). */
  when?: Cond;
  /** Memory effect on the speaking NPC (or `npc`). */
  mem?: MemEffect;
  /**
   * Change to how much your partner can trust you (RELATIONSHIP.md "Trust"). The server applies it from
   * this table, once, and finds the picked choice by its `set` flags, so a choice with `trust` or `big`
   * must set a flag.
   */
  trust?: number;
  /** A decision that concerns you both: making it without your partner beside you costs trust and starts an argument. */
  big?: boolean;
}

export interface Line {
  /** Speaker: npc id, 'me' (the player), 'partner' (the other player) or 'narrator'. */
  s: string;
  t: string;
  choices?: Choice[];
  next?: number;
  end?: boolean;
  /** Gesture the speaking NPC plays. */
  anim?: string;
  /** Line only plays when this holds; otherwise it's skipped (NPC_MEMORY.md). */
  when?: Cond;
  /** Only shown to this player (lines are skipped for the other). */
  only?: PlayerId;
}

export interface DialogueDef {
  id: string;
  /** Delivered as a phone call instead of face to face. */
  phone?: boolean;
  lines: Line[];
}

export type StepDef =
  | { k: 'goto'; place: string; radius?: number; text: string }
  | { k: 'talk'; npc: string; dialogue: string; text: string }
  | { k: 'call'; dialogue: string; text: string }
  | { k: 'buy'; item: string; text: string }
  | { k: 'consume'; item?: string; text: string }
  | { k: 'app'; app: string; text: string }
  | { k: 'take_job'; job?: string; text: string }
  | { k: 'job'; job?: string; tasks: number; text: string }
  | { k: 'money'; amount: number; text: string }
  | { k: 'cook'; recipe?: string; text: string }
  | { k: 'sleep'; text: string }
  | { k: 'wait'; day?: number; hour?: [number, number]; text: string }
  | { k: 'together'; place: string; radius?: number; text: string }
  | { k: 'ride_train'; to?: string; text: string }
  | { k: 'flag'; flag: string; text: string }
  | { k: 'in_jail'; text: string }
  | { k: 'bail_paid'; who?: PlayerId; text: string }
  | { k: 'visit'; text: string }
  // ---- MISSIONS.md additions
  /** A dialogue whose choices set branch/ending flags (same as talk; the name says it matters). */
  | { k: 'choose'; npc: string; dialogue: string; text: string }
  /** Both players play `dialogue` (which sets flag `key`); completes when both picked the same value. Otherwise `argue` plays and they choose again. */
  | { k: 'agree'; key: string; dialogue: string; argue?: string; text: string }
  /** An NPC walks from `from` to `place`; stay within 15 m of them until they arrive. */
  | { k: 'follow' | 'escort'; npc: string; from: string; place: string; text: string }
  /** Catch someone fleeing from `place` within `seconds` (real time). Retry on failure. */
  | { k: 'chase'; target: string; place: string; seconds?: number; text: string }
  /** Bring an item from your bag to a place (it's handed over). */
  | { k: 'deliver'; item: string; place: string; radius?: number; text: string }
  /** The inner step must complete within `seconds` of real time, or the step restarts. */
  | { k: 'timed'; seconds: number; inner: StepDef; text: string }
  | { k: 'stage'; stage: RelStage; text: string }
  | { k: 'rep'; faction: FactionId; min: number; text: string }
  | { k: 'own'; what: 'flat' | 'business' | 'vehicle'; text: string }
  /** A scripted cutscene (shared/src/story/scenes.ts); completes when every participant has watched it. */
  | { k: 'scene'; id: string; text: string }
  /** A text thread from an NPC or unknown number (shared/src/story/texts.ts); a reply advances the step, silence times out. */
  | { k: 'text'; script: string; text: string };

export interface QuestDef {
  id: string;
  title: string;
  /** e.g. "Prologue · Chapter 1" */
  chapter: string;
  act: number;
  /** each = both players do it separately; both = co-op, progress shared. */
  who: PlayerId | 'each' | 'both';
  summary: string;
  requires?: { quests?: string[]; day?: number; hour?: [number, number]; flag?: string; notFlag?: string; any?: string[] };
  steps: StepDef[];
  /** Asymmetric co-op (who 'both'): each player runs their own steps; done when both finish. */
  roles?: Partial<Record<PlayerId, StepDef[]>>;
  /** After completion the first branch whose condition holds becomes available; the others are skipped. */
  branches?: { when: Cond; next: string }[];
  reward?: {
    money?: number; mood?: number; flags?: Record<string, FlagValue>; skill?: [string, number]; stage?: RelStage;
    /** Schedules a market headline by story news id (MARKET.md). */
    news?: string;
    /** Arrest, release or wanted change (CRIME_JAIL.md). */
    crime?: { arrest?: CrimeKind; story?: boolean; release?: boolean; wanted?: number; dirty?: number };
    /** The story takes a player somewhere (place id): the server moves them to the street in front of it. */
    move?: Partial<Record<PlayerId, string>>;
  };
  /** Shown when the quest completes. */
  outro?: string;
  side?: boolean;
  /** Can be played while the partner is offline (arrival chapters). Everything else waits for both. */
  solo?: boolean;
}

/** Replaces {me} and {partner} in story text. */
export function fillText(text: string, me: string, partner: string) {
  return text.replaceAll('{me}', me).replaceAll('{partner}', partner);
}
