/**
 * Protocol additions for the market, crime and NPC-memory systems. protocol.ts includes these unions,
 * so they stay in one place instead of spreading across the shared protocol file.
 */
import type { CrimeKind, CrimeState, JailTerm } from './crime.ts';
import type { Candle, MarketState, NewsItem } from './market.ts';
import type { MemoryView } from './memory.ts';

export type MarketAction =
  | { k: 'trade'; symbol: string; side: 'buy' | 'sell'; qty: number; from?: 'bank' | 'joint' }
  | { k: 'option'; underlying: string; type: 'call' | 'put'; strike: number; expiry: number; lots: number; side: 'buy' | 'sell' }
  | { k: 'watch'; symbol: string; on: boolean }
  | { k: 'fno_activate' }
  | { k: 'cancel_order'; index: number };

export type CrimeAction =
  /** An attempt; the client says what it saw (police in view, witnesses), the server rolls the outcome. */
  | { k: 'crime'; kind: CrimeKind; target?: string; policeNear?: boolean; witnesses?: number; hood?: string; x?: number; z?: number }
  | { k: 'fight'; result: 'win' | 'lose'; npc?: string; policeNear?: boolean; witnesses?: number; hood?: string; x?: number; z?: number }
  | { k: 'police'; ev: 'contact' | 'seen' | 'escaped'; x?: number; z?: number }
  | { k: 'bribe'; amount: number }
  | { k: 'pay_fine' }
  | { k: 'bail'; who: string; from: 'bank' | 'joint' }
  | { k: 'hire_lawyer'; from: 'bank' | 'joint' }
  | { k: 'plead'; plea: 'guilty' | 'not_guilty' }
  | { k: 'launder'; amount: number; via: 'business' | 'hawala' }
  | { k: 'jail_task'; quality: number }
  | { k: 'jail_count' }
  | { k: 'visit'; op: 'start' | 'end' }
  | { k: 'shady'; op: 'take' | 'pick' | 'drop' | 'abandon'; kind?: 'smuggling' | 'betting'; quality?: number }
  | { k: 'fence' };

export type MemoryAction =
  | { k: 'pay_later'; shop: string; item: string }
  | { k: 'settle_debt'; shop: string }
  | { k: 'helped'; npc: string; how: string; hood: string }
  | { k: 'insult'; npc: string };

/** Hand an item from your bag to the partner standing next to you (SPRINT_STREETS §3). */
export type CoupleAction = { k: 'give'; item: string; qty: number };

export type SystemsAction = MarketAction | CrimeAction | MemoryAction | CoupleAction;

/** Walking hand in hand, or one partner carrying the other. The follower's client places them beside the leader. */
export type LinkKind = 'hold' | 'carry';
export interface LinkState { leader: string; follower: string; kind: LinkKind }

export type SystemsClientMsg =
  /** End the current link (let go / put down). Links start through the emote ask/accept flow. */
  | { t: 'link'; op: 'end' }
  | { t: 'market_history'; symbol: string }
  /** Sent once the client has finished loading: modules resend their state (it may have arrived before handlers existed). */
  | { t: 'sync' };

export type SystemsServerMsg =
  /** Changed prices, once per game minute while the market is open. */
  | { t: 'market'; at: number; prices: Record<string, number> }
  /** Full market summary (on join and at each open/close). */
  | { t: 'market_state'; state: Pick<MarketState, 'prices' | 'open' | 'prevClose' | 'halted' | 'news'> }
  | { t: 'news'; item: NewsItem }
  | { t: 'market_history'; symbol: string; hourly: Candle[]; daily: Candle[] }
  | { t: 'police'; who: string; wanted: number; state: 'clear' | 'search' | 'chase' | 'arrest' }
  | { t: 'jail'; who: string; state: JailTerm | null }
  | { t: 'npcs'; view: MemoryView }
  | { t: 'link'; link: LinkState | null }
  /** Both clients play the handover animation. */
  | { t: 'give'; from: string; to: string; item: string; qty: number };

/** What the partner can see of your crime state (stars over your head). */
export type CrimePublic = Pick<CrimeState, 'wanted'> & { jailed: boolean };
