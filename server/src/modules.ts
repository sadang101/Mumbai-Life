import type { ActionReq, ClientMsg, PlayerSave, ServerMsg, SharedState } from '@ml/shared';
import type { GameEvent } from './events.ts';
import type { Places } from './places.ts';

export type Result = { ok: boolean; msg?: string };

/** What a server module may touch. Modules never reach into World or each other directly. */
export interface ModuleHost {
  players: Record<string, PlayerSave>;
  places: Places;
  online(id: string): boolean;
  onlineIds(): string[];
  gameMinutes(): number;
  partnerOf(id: string): string;
  notify(id: string, text: string, kind: 'info' | 'money' | 'quest' | 'warn'): void;
  dirty(id: string): void;
  teleport(id: string, p: [number, number, number]): void;
  shared(): SharedState;
  sharedChanged(fields: (keyof SharedState)[]): void;
  send(id: string, msg: ServerMsg): void;
  broadcast(msg: ServerMsg): void;
  emit(e: GameEvent): void;
  /** Pays through Life (cash then bank, or joint first when toggled). */
  pay(s: PlayerSave, amount: number, text: string): boolean;
  earn(s: PlayerSave, amount: number, text: string, acct: 'cash' | 'bank'): void;
  /** Logs a bank/cash line without moving money (the module moved it). */
  txn(s: PlayerSave, text: string, amount: number, acct: 'cash' | 'bank'): void;
  jointTxn(by: string, text: string, amount: number): void;
  /** Feeds a quest-step event to the quest engine (e.g. 'bail_paid'). */
  questEvent(pid: string, kind: string, value: string): void;
  /** An NPC's trust in a player (NPC memory). */
  trustOf(pid: string, npc: string): number;
}

export interface ServerModule {
  /** Handles the ActionReq kinds this module owns; undefined for kinds it doesn't own. */
  handle?(s: PlayerSave, a: ActionReq): Result | undefined;
  /** Client messages other than 'act' (e.g. market_history). Return true if handled. */
  message?(id: string, msg: ClientMsg): boolean;
  /** Once per real second with game minutes elapsed (only while the clock runs). */
  tick?(dGame: number): void;
  on?(e: GameEvent): void;
  /** A player connected (send them module state). */
  joined?(id: string): void;
}

export class ModuleRegistry {
  readonly list: ServerModule[] = [];

  add<T extends ServerModule>(m: T): T {
    this.list.push(m);
    return m;
  }

  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    for (const m of this.list) {
      const r = m.handle?.(s, a);
      if (r) return r;
    }
    return undefined;
  }

  message(id: string, msg: ClientMsg) {
    for (const m of this.list) if (m.message?.(id, msg)) return true;
    return false;
  }

  tick(dGame: number) {
    for (const m of this.list) {
      try {
        m.tick?.(dGame);
      } catch (e) {
        console.error('[modules] tick failed', e);
      }
    }
  }

  on(e: GameEvent) {
    for (const m of this.list) m.on?.(e);
  }

  joined(id: string) {
    for (const m of this.list) m.joined?.(id);
  }
}
