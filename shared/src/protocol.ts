import type { Gender } from './constants.ts';
import type { Needs } from './game/needs.ts';
import type { DirectMessage, SharedState } from './game/couple.ts';
import type { Look } from './game/looks.ts';
import type { FlagValue } from './story/types.ts';
import type { ClockState } from './time.ts';
import type { CrimeState } from './game/crime.ts';
import type { Portfolio } from './game/market.ts';
import type { MemEffect, RepState } from './game/memory.ts';
import type { TextThread } from './story/texts.ts';
import type { DiningState } from './game/dining.ts';
import type { OwnedHome } from './game/homes.ts';
import type { ZappyOrder } from './game/zappy.ts';
import type { PartnerPet, Pet } from './game/pets.ts';
import type { SystemsAction, SystemsClientMsg, SystemsServerMsg } from './game/systems.ts';

export type Vec3 = [number, number, number];
export type AnimState = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'climb';
export type ViewMode = 'third' | 'first';

export interface JobState {
  id: string | null;
  xp: Record<string, number>;
  onShift: boolean;
  shiftStartedAt: number;
  /** Game day the counters below belong to. */
  day: number;
  tasksToday: number;
  earnedToday: number;
  lateCount: number;
}

export interface QuestProgress {
  step: number;
  done?: boolean;
  startedAt: number;
  /** Per-step counters, e.g. tasks completed towards a 'job' step. */
  count?: number;
  /** Branch not taken: never starts (MISSIONS.md). */
  skipped?: boolean;
  /** Asymmetric co-op: this player's role is finished, waiting for the partner. */
  roleDone?: boolean;
  /** Real time (ms) the current step began (timed steps) and game minutes (text timeouts). */
  stepAt?: number;
  stepGm?: number;
}

export interface Txn {
  at: number;
  text: string;
  amount: number;
  /** 'cash' or 'bank' */
  acct: 'cash' | 'bank';
}

export interface OwnedVehicle {
  id: string;
  kind: 'scooter' | 'hatch' | 'sedan' | 'suv';
  color: number;
  /** Litres in the tank. */
  fuel: number;
  x: number;
  z: number;
  yaw: number;
}

/** Everything the server keeps about a player between sessions. */
export interface PlayerSave {
  id: string;
  position: Vec3;
  yaw: number;
  /** Cash in wallet. */
  money: number;
  bank: number;
  needs: Needs;
  inventory: Record<string, number>;
  job: JobState;
  skills: Record<string, number>;
  quests: Record<string, QuestProgress>;
  flags: Record<string, FlagValue>;
  /** Game day by which the next rent must be paid (null = no home yet). */
  rentDueDay: number | null;
  sleeping: boolean;
  txns: Txn[];
  vehicles: OwnedVehicle[];
  stats: Record<string, number>;
  /** Null until the player has made their character. */
  look: Look | null;
  /** Owned outfits as outfitKey(outfit, hue). */
  wardrobe: string[];
  /** Stocks and options (MARKET.md). */
  portfolio: Portfolio;
  /** Dirty money, wanted level, record, jail (CRIME_JAIL.md). */
  crime: CrimeState;
  /** Neighbourhood and faction reputation (NPC_MEMORY.md). */
  rep: RepState;
  /** Phone text threads from story NPCs and unknown numbers (MISSIONS.md §6), by sender. */
  threads: Record<string, TextThread>;
  /** Seated at a sit-down restaurant (PHASE5 5A): orders, bill. */
  dining: DiningState | null;
  /** Flats you rent or own on your own (joint ones are in SharedState.homes). */
  homes: OwnedHome[];
  /** Furniture bought but not placed, by item id. */
  furnitureStorage: Record<string, number>;
  /** Zappy Eats orders you placed that haven't been collected yet. */
  orders: ZappyOrder[];
  /** Pets you own alone (shared ones are in SharedState.pets). */
  pets: Pet[];
  /** Game days you fed the stray near the chawl. */
  strayFed: number[];
  createdAt: number;
  lastSeen: number;
}

/** What everyone can see about a player. */
export interface PlayerPublic {
  id: string;
  displayName: string;
  gender: Gender;
  online: boolean;
  look?: Look | null;
}

/** Compact per-tick movement snapshot. */
export interface PlayerSnap {
  id: string;
  p: Vec3;
  r: number;
  a: AnimState;
  /** Current activity animation (sit, phone...) if any. */
  x?: string;
}

/** Client-reported story events; the server checks them against active quest steps. */
export type StoryEvent =
  | { k: 'talk'; npc: string; dialogue: string; choices: Record<string, FlagValue>; money: number; mem?: MemEffect[] }
  | { k: 'app'; app: string }
  | { k: 'goto'; place: string }
  | { k: 'ride_train'; to: string }
  /** MISSIONS.md: a scene finished playing; a chase or follow ended (ok = caught / arrived). */
  | { k: 'scene'; id: string }
  | { k: 'chase'; ok: boolean }
  | { k: 'follow'; ok: boolean };

export type ActionReq =
  | { k: 'buy'; shop: string; item: string; qty: number }
  | { k: 'consume'; item: string }
  | { k: 'cook'; recipe: string }
  | { k: 'sleep'; on: boolean }
  | { k: 'shower' }
  | { k: 'take_job'; job: string }
  | { k: 'quit_job' }
  | { k: 'shift'; on: boolean }
  | { k: 'task'; job: string; quality: number; distance?: number }
  | { k: 'story'; ev: StoryEvent }
  | { k: 'pay_rent' }
  | { k: 'bank'; op: 'deposit' | 'withdraw'; amount: number }
  | { k: 'send'; to: string; amount: number; note?: string }
  | { k: 'ride'; line: string; station: string; phase: 'board' | 'alight' }
  | { k: 'fare'; amount: number; text: string }
  | { k: 'buy_vehicle'; kind: OwnedVehicle['kind']; color: number }
  | { k: 'park'; id: string; x: number; z: number; yaw: number; fuel: number }
  | { k: 'refuel'; id: string; litres: number }
  | { k: 'look'; look: Look }
  | { k: 'buy_outfit'; shop: string; outfit: string; hue: number }
  | { k: 'joint'; op: 'deposit' | 'withdraw'; amount: number }
  | { k: 'pay_joint'; on: boolean }
  | SystemsAction;

export type CallOp = 'ring' | 'accept' | 'decline' | 'end' | 'signal';
export type EmoteOp = 'ask' | 'accept' | 'decline' | 'play';

// ---------------------------------------------------------------- client -> server
export type ClientMsg =
  | { t: 'auth'; name: string; passcode: string }
  | { t: 'state'; p: Vec3; r: number; a: AnimState; x?: string }
  | { t: 'chat'; text: string }
  | { t: 'dm'; text: string }
  | { t: 'dm_read'; upTo: number }
  | { t: 'call'; op: CallOp; data?: unknown }
  | { t: 'emote'; op: EmoteOp; kind: string }
  | { t: 'act'; id: number; a: ActionReq }
  | { t: 'ping'; c: number }
  | SystemsClientMsg;

// ---------------------------------------------------------------- server -> client
export type ServerMsg =
  | { t: 'welcome'; you: PlayerPublic; save: PlayerSave; players: PlayerPublic[]; snaps: PlayerSnap[]; clock: ClockState; partnerSave?: PartnerView; shared: SharedState }
  | { t: 'error'; code: 'bad_auth' | 'rate_limited' | 'kicked' | 'bad_msg'; message: string }
  | { t: 'snap'; s: number; players: PlayerSnap[] }
  | { t: 'presence'; player: PlayerPublic }
  | { t: 'clock'; clock: ClockState }
  | { t: 'chat'; from: string; text: string; at: number }
  | { t: 'pong'; c: number; s: number }
  /** Updated fields of your own save. */
  | { t: 'me'; save: Partial<PlayerSave> }
  /** Result of an 'act' request. */
  | { t: 'ack'; id: number; ok: boolean; msg?: string }
  | { t: 'notify'; text: string; kind: 'info' | 'money' | 'quest' | 'warn' }
  | { t: 'partner'; view: PartnerView }
  | { t: 'teleport'; p: Vec3 }
  | { t: 'shared'; shared: Partial<SharedState> }
  | { t: 'dm'; msg: DirectMessage }
  | { t: 'call'; from: string; op: CallOp; data?: unknown }
  | { t: 'emote'; from: string; op: EmoteOp; kind: string; at?: { p: Vec3; r: number } }
  | SystemsServerMsg;

/** The bits of the partner's state your client needs (co-op quests, sleeping, money transfers). */
export interface PartnerView {
  id: string;
  sleeping: boolean;
  quests: Record<string, QuestProgress>;
  flags: Record<string, FlagValue>;
  /** Your partner's own pets that are out with them right now (shared pets are in SharedState). */
  pets?: PartnerPet[];
}
