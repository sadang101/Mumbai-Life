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
  | { k: 'flag'; flag: string; text: string };

export interface QuestDef {
  id: string;
  title: string;
  /** e.g. "Prologue · Chapter 1" */
  chapter: string;
  act: number;
  /** each = both players do it separately; both = co-op, progress shared. */
  who: PlayerId | 'each' | 'both';
  summary: string;
  requires?: { quests?: string[]; day?: number; hour?: [number, number]; flag?: string };
  steps: StepDef[];
  reward?: { money?: number; mood?: number; flags?: Record<string, FlagValue>; skill?: [string, number] };
  /** Shown when the quest completes. */
  outro?: string;
  side?: boolean;
}

/** Replaces {me} and {partner} in story text. */
export function fillText(text: string, me: string, partner: string) {
  return text.replaceAll('{me}', me).replaceAll('{partner}', partner);
}
