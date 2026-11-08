/**
 * Protocol additions for the market, crime and NPC-memory systems. protocol.ts includes these unions,
 * so they stay in one place instead of spreading across the shared protocol file.
 */
import type { CrimeKind, CrimeState, JailTerm } from './crime.ts';
import type { Candle, MarketState, NewsItem } from './market.ts';
import type { MemoryView } from './memory.ts';
import type { HomeListing } from './homes.ts';

export type MarketAction =
  | { k: 'trade'; symbol: string; side: 'buy' | 'sell'; qty: number; from?: 'bank' | 'joint' }
  | { k: 'option'; underlying: string; type: 'call' | 'put'; strike: number; expiry: number; lots: number; side: 'buy' | 'sell' }
  | { k: 'watch'; symbol: string; on: boolean }
  | { k: 'fno_activate' }
  | { k: 'cancel_order'; index: number };

export type CrimeAction =
  /**
   * An attempt with its mini-game quality. The client may report what it saw (police in view,
   * witnesses), which can only raise the risk; the server rolls success, detection and payout (E9).
   */
  | { k: 'crime'; kind: 'pickpocket' | 'shoplift'; quality: number; target?: string; policeNear?: boolean; witnesses?: number }
  /** A fist fight: the server rolls the result from quality, fitness and energy. `started` = you threw the first punch. */
  | { k: 'fight'; quality: number; started: boolean; policeNear?: boolean; witnesses?: number }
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
  | { k: 'settle_debt'; shop: string };

/** Hand an item from your bag to the partner standing next to you (SPRINT_STREETS §3). */
export type CoupleAction = { k: 'give'; item: string; qty: number };

/** Reply to a story text thread with one of the offered replies (MISSIONS.md §6). */
export type StoryAction = { k: 'text_reply'; thread: string; reply: number } | { k: 'text_read'; thread: string };

/** How a street encounter ended (the outcome must be one the event declares). */
export type CityEventAction = { k: 'city_event'; id: number; outcome: string };

/** Sit-down restaurants (PHASE5 5A). tip = index into TIP_RATES (0, 5, 10%). from 'pay' = cash then bank. */
export type DiningAction =
  | { k: 'dine_sit'; rest: string; table: number; seat: number }
  | { k: 'order'; items: string[] }
  | { k: 'eat_order' }
  | { k: 'pay_bill'; split: boolean; tip: number; from: 'pay' | 'joint' }
  | { k: 'dine_leave' };

/** Homes (PHASE5 5C). id 'chawl' in set_home goes back to Shanti Niwas. */
export type HomeAction =
  | { k: 'home_rent'; id: string; from: 'bank' | 'joint' }
  | { k: 'home_buy'; id: string; from: 'bank' | 'joint'; years: number }
  | { k: 'home_pay'; id: string }
  | { k: 'set_home'; id: string };

export type SystemsAction = MarketAction | CrimeAction | MemoryAction | CoupleAction | CityEventAction | StoryAction | DiningAction | HomeAction;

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
  | { t: 'give'; from: string; to: string; item: string; qty: number }
  /** A street encounter spawned near you (null = it's over). */
  | { t: 'city_event'; ev: { id: number; event: string; x: number; z: number } | null }
  /** All home listings (PHASE5 5C), sent on join. */
  | { t: 'homes'; listings: HomeListing[] };

/** What the partner can see of your crime state (stars over your head). */
export type CrimePublic = Pick<CrimeState, 'wanted'> & { jailed: boolean };
