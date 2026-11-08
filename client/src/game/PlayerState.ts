import { QUEST_BY_ID, normalizeShared, type ActionReq, type DirectMessage, type MemoryView, type PartnerView, type PlayerSave, type QuestDef, type SharedState, type StepDef } from '@ml/shared';
import type { Connection } from '../net/Connection.ts';

type Listener = () => void;

/**
 * The client's copy of its own save (kept in sync by 'me' messages) plus the partner's
 * public bits. UI subscribes with onChange; game code asks the server to do things with act().
 */
export class PlayerState {
  save: PlayerSave;
  partner: PartnerView | null;
  /** Joint account, messages and relationship. */
  shared: SharedState;
  /** This player's slice of NPC memory (trust, fact tags, shop standing), pushed by the server. */
  memoryView: MemoryView | null = null;
  private listeners = new Set<Listener>();
  onMessage?: (m: DirectMessage) => void;
  private pending = new Map<number, (r: { ok: boolean; msg?: string }) => void>();
  private nextId = 1;
  onNotify?: (text: string, kind: string) => void;
  onTeleport?: (p: [number, number, number]) => void;

  constructor(private conn: Connection, save: PlayerSave, partner?: PartnerView, shared?: SharedState) {
    this.save = save;
    this.partner = partner ?? null;
    this.shared = normalizeShared(shared);
    conn.on('shared', (m) => {
      Object.assign(this.shared, m.shared);
      this.emit();
    });
    conn.on('dm', (m) => {
      this.shared.messages.push(m.msg);
      if (this.shared.messages.length > 400) this.shared.messages.shift();
      if (m.msg.from === this.save.id) this.shared.readUpTo[this.save.id] = m.msg.id;
      this.onMessage?.(m.msg);
      this.emit();
    });
    conn.on('me', (m) => {
      Object.assign(this.save, m.save);
      this.emit();
    });
    conn.on('partner', (m) => {
      this.partner = m.view;
      this.emit();
    });
    conn.on('npcs', (m) => {
      this.memoryView = m.view;
      this.emit();
    });
    conn.on('ack', (m) => {
      const cb = this.pending.get(m.id);
      this.pending.delete(m.id);
      cb?.({ ok: m.ok, msg: m.msg });
    });
    conn.on('notify', (m) => this.onNotify?.(m.text, m.kind));
    conn.on('teleport', (m) => this.onTeleport?.(m.p));
  }

  onChange(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  emit() {
    for (const l of this.listeners) l();
  }

  /** Sends an action; resolves with the server's verdict (and toasts failures). */
  act(a: ActionReq, quiet = false): Promise<{ ok: boolean; msg?: string }> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, (r) => {
        if (!quiet && r.msg) this.onNotify?.(r.msg, r.ok ? 'info' : 'warn');
        resolve(r);
      });
      this.conn.send({ t: 'act', id, a });
      setTimeout(() => {
        if (this.pending.delete(id)) resolve({ ok: false, msg: 'No response from server' });
      }, 8000);
    });
  }

  get money() {
    return this.save.money;
  }

  /** Messages from the partner you haven't opened yet. */
  get unread() {
    const upTo = this.shared.readUpTo[this.save.id] ?? 0;
    return this.shared.messages.filter((m) => m.id > upTo && m.from !== this.save.id).length;
  }

  markRead() {
    const last = this.shared.messages[this.shared.messages.length - 1];
    if (!last || (this.shared.readUpTo[this.save.id] ?? 0) >= last.id) return;
    this.shared.readUpTo[this.save.id] = last.id;
    this.conn.send({ t: 'dm_read', upTo: last.id });
    this.emit();
  }

  /** Active (started, unfinished) quests in story order, with their current step. */
  activeQuests(): { q: QuestDef; step: StepDef; index: number; count: number }[] {
    const out: { q: QuestDef; step: StepDef; index: number; count: number }[] = [];
    for (const [id, prog] of Object.entries(this.save.quests)) {
      if (prog.done || prog.roleDone) continue;
      const q = QUEST_BY_ID[id];
      // Asymmetric co-op quests: this player's own role steps (MISSIONS.md §3).
      const step = q?.roles ? q.roles[this.save.id as 'sarang' | 'anna']?.[prog.step] : q?.steps[prog.step];
      if (q && step) out.push({ q, step, index: prog.step, count: prog.count ?? 0 });
    }
    return out.sort((a, b) => Number(!!a.q.side) - Number(!!b.q.side) || a.q.act - b.q.act);
  }

  /** The step waiting on a given kind of thing, e.g. talk to an NPC. */
  stepWaiting(pred: (s: StepDef) => boolean) {
    return this.activeQuests().find((a) => pred(a.step));
  }
}
