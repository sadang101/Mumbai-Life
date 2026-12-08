import type { CrimeKind, FlagValue, MemEffect } from '@ml/shared';

/**
 * Everything meaningful that happens in the world, emitted once on the server. Systems (NPC memory,
 * reputation, crime, missions, market) subscribe instead of calling each other (ARCHITECTURE.md §4).
 */
export type GameEvent =
  | { k: 'bought'; who: string; item: string; shop?: string; price: number }
  /** Money paid to an NPC or institution (hafta, bribes, rent, fines, bail). */
  | { k: 'paid'; who: string; to: string; amount: number; tip?: boolean }
  | { k: 'talked'; who: string; npc: string; dialogue: string; choices: Record<string, FlagValue>; mem?: MemEffect[] }
  | { k: 'helped'; who: string; npc: string; how: string; hood?: string }
  | { k: 'insulted'; who: string; npc: string }
  | { k: 'crime'; who: string; crime: CrimeKind; place: { x: number; z: number }; witnesses: string[]; hood?: string; seen: boolean }
  | { k: 'arrested' | 'released'; who: string }
  | { k: 'job_task'; who: string; job: string; quality: number }
  | { k: 'interaction'; who: string; partner: string; kind: string; item?: string }
  /** A quest step completed; `step` equals the step count when the whole quest is done. */
  | { k: 'story'; who: string; quest: string; step: number }
  /** A table finished a meal and paid (PHASE5 5A); `diners` are the players who ate there. Dates hang off this (RELATIONSHIP.md). */
  | { k: 'meal_finished'; rest: string; table: number; diners: string[] }
  /** The film ended and these players watched it from their seats (PHASE5 5B; dates hang off it). */
  | { k: 'movie_finished'; diners: string[] }
  /** Someone cooked a recipe (at a home kitchen). */
  | { k: 'cooked'; who: string; recipe: string }
  /** Both players cooked within 30 game minutes at the same home kitchen (PHASE5 5C; dates hang off it). */
  | { k: 'cooked_together'; diners: string[] }
  /** Both partners walked the same shared pet at the same time (PETS.md; dates hang off it). */
  | { k: 'pet_walk_together'; diners: string[]; pet: string }
  /** A neglected pet went to the shelter. */
  | { k: 'pet_lost'; who: string; pet: string }
  | { k: 'market_trade'; who: string; symbol: string; side: 'buy' | 'sell'; value: number; tip?: string };

type Listener = (e: GameEvent) => void;

export class EventBus {
  private listeners: Listener[] = [];
  /** Guards against an event handler emitting events that loop forever. */
  private depth = 0;

  on(l: Listener) {
    this.listeners.push(l);
    return () => {
      this.listeners = this.listeners.filter((x) => x !== l);
    };
  }

  emit(e: GameEvent) {
    if (this.depth > 8) {
      console.warn('[events] dropped (too deep)', e.k);
      return;
    }
    this.depth++;
    try {
      for (const l of this.listeners) {
        try {
          l(e);
        } catch (err) {
          console.error('[events] listener failed on', e.k, err);
        }
      }
    } finally {
      this.depth--;
    }
  }
}
