import {
  ITEMS, NPC_BY_ID, shopMenu, PAY_LATER_MAX, REGULAR_DISCOUNT, REGULAR_VISITS, SHOP_STOCK, clamp100, normalizeNpcs, toGameTime,
  type ActionReq, type FactionId, type MemEffect, type MemoryTag, type MemoryView, type NpcMemory,
  type PlayerSave, type RepState, type ShopMemory, type WorldNpcs,
} from '@ml/shared';
import type { GameEvent } from './events.ts';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const GAME_DAY = 1440;
/** Mood drifts back to neutral at 10 points per game hour (NPC_MEMORY.md). */
const MOOD_PER_HOUR = 10;
/** Unpaid shop credit turns into `didnt_pay` (and a ban) after 3 game days. */
const DEBT_GRACE_MIN = 3 * GAME_DAY;

/**
 * "The city remembers you." Server-authoritative NPC memory, mood, shop credit and reputation.
 * Subscribes to the event bus instead of being called directly (ARCHITECTURE.md §4, NPC_MEMORY.md).
 * Trust, facts and rep are per player; gossip spreads along each NPC's `knows` list after a day.
 */
export class MemoryModule implements ServerModule {
  readonly state: WorldNpcs;

  constructor(private host: ModuleHost, saved?: WorldNpcs) {
    this.state = normalizeNpcs(saved);
  }

  // ------------------------------------------------------------------ records
  private npc(id: string): NpcMemory {
    let m = this.state.npcs[id];
    if (!m) {
      const base = NPC_BY_ID[id]?.baseTrust ?? 0;
      m = { trust: { sarang: base, anna: base }, mood: 0, facts: [], notes: {} };
      this.state.npcs[id] = m;
    }
    return m;
  }

  /** Trust one NPC has in one player (their base trust until they've met). */
  trustOf(pid: string, npcId: string): number {
    return this.state.npcs[npcId]?.trust[pid] ?? NPC_BY_ID[npcId]?.baseTrust ?? 0;
  }

  private shop(id: string): ShopMemory {
    return (this.state.shops[id] ??= { visits: {}, owes: {}, owedAt: {}, banned: {} });
  }

  private addFact(npcId: string, who: string, tag: MemoryTag, weight: number) {
    const m = this.npc(npcId);
    const now = Math.round(this.host.gameMinutes());
    // The same thing again on the same day refreshes the memory instead of crowding out others
    // (only 12 are kept, and a remembered kindness shouldn't be pushed out by small talk).
    const same = m.facts.findIndex((f) => f.who === who && f.tag === tag && now - f.at < GAME_DAY);
    if (same >= 0) {
      const [f] = m.facts.splice(same, 1);
      f.weight = Math.max(f.weight, weight);
      m.facts.unshift(f);
      return;
    }
    m.facts.unshift({ at: now, who, tag, weight });
    if (m.facts.length > 12) m.facts.length = 12;
  }

  private addTrust(npcId: string, pid: string, delta: number) {
    const m = this.npc(npcId);
    m.trust[pid] = clamp100((m.trust[pid] ?? 0) + delta);
  }

  private rep(pid: string): RepState {
    const p = this.host.players[pid];
    return (p.rep ??= { hoods: {}, factions: {} });
  }

  private addFaction(pid: string, f: FactionId, delta: number) {
    const r = this.rep(pid);
    r.factions[f] = clamp100((r.factions[f] ?? 0) + delta);
  }

  private addStreet(pid: string, hood: string | undefined, delta: number) {
    if (!hood) return;
    const h = (this.rep(pid).hoods[hood] ??= { street: 0, police: 0 });
    h.street = clamp100(h.street + delta);
  }

  private addPolice(pid: string, hood: string | undefined, delta: number) {
    if (!hood) return;
    const h = (this.rep(pid).hoods[hood] ??= { street: 0, police: 0 });
    h.police = clamp100(h.police + delta);
  }

  /** Positive trust each player has earned from chat with each NPC today (key: npc|pid|day). */
  private chatGains = new Map<string, number>();

  /** Applies one memory effect carried by a dialogue choice (or an event). */
  private applyMem(pid: string, speaker: string, mem: MemEffect) {
    const target = mem.npc ?? speaker;
    if (NPC_BY_ID[target]) {
      const weight = Math.max(5, Math.abs(mem.trust ?? 0));
      this.addFact(target, pid, mem.tag, weight);
      let delta = mem.trust ?? 0;
      // Repeatable chats can't be farmed (PRINCIPLES.md E9): at most +6 trust per NPC per game day.
      if (delta > 0) {
        const key = `${target}|${pid}|${Math.floor(this.host.gameMinutes() / GAME_DAY)}`;
        const used = this.chatGains.get(key) ?? 0;
        delta = Math.min(delta, Math.max(0, 6 - used));
        this.chatGains.set(key, used + delta);
        if (this.chatGains.size > 500) this.chatGains.clear();
      }
      if (delta) this.addTrust(target, pid, delta);
      if (mem.tag === 'insulted') this.npc(target).mood = clamp100(this.npc(target).mood - 30);
    }
    if (mem.rep) {
      if (mem.rep.faction) this.addFaction(pid, mem.rep.faction, mem.rep.delta);
      if (mem.rep.hood) this.addStreet(pid, mem.rep.hood, mem.rep.delta);
    }
    this.pushView(pid);
  }

  // ------------------------------------------------------------------ events
  on(e: GameEvent) {
    switch (e.k) {
      case 'bought': return this.onBought(e.who, e.shop);
      case 'paid': return this.onPaid(e.who, e.to, e.tip);
      case 'talked': if (e.mem) for (const m of e.mem) this.applyMem(e.who, e.npc, m); return;
      case 'helped': return this.onHelped(e.who, e.npc, e.hood);
      case 'insulted': return this.onInsulted(e.who, e.npc);
      case 'crime': return this.onCrime(e.who, e.witnesses, e.hood);
      case 'pet_lost':
        // Kaka and Fatima both hear about a pet left to starve.
        this.applyMem(e.who, 'kaka', { tag: 'neglected_pet', trust: -10 });
        this.applyMem(e.who, 'fatima', { tag: 'neglected_pet', trust: -6 });
        return;
      default: return;
    }
  }

  /** Visits++; the 5th visit makes the player a regular (discount + greeting). */
  private onBought(pid: string, shopId?: string) {
    if (!shopId || shopId === 'uts') return;
    const sm = this.shop(shopId);
    sm.visits[pid] = (sm.visits[pid] ?? 0) + 1;
    if (sm.visits[pid] === REGULAR_VISITS) {
      if (NPC_BY_ID[shopId]) {
        this.addFact(shopId, pid, 'regular', 5);
        this.addTrust(shopId, pid, 3);
      }
      this.pushView(pid);
    }
  }

  private onPaid(pid: string, to: string, tip?: boolean) {
    if (!NPC_BY_ID[to]) return;
    this.addTrust(to, pid, tip ? 5 : 2);
    this.addFact(to, pid, tip ? 'tipped' : 'paid', 5);
    this.pushView(pid);
  }

  private onHelped(pid: string, npcId: string, hood?: string) {
    if (NPC_BY_ID[npcId]) {
      this.addTrust(npcId, pid, 15);
      this.addFact(npcId, pid, 'helped', 15); // weight >= 10, so it spreads to `knows`
    }
    this.addStreet(pid, hood, 5);
    this.pushView(pid);
  }

  private onInsulted(pid: string, npcId: string) {
    if (!NPC_BY_ID[npcId]) return;
    this.addTrust(npcId, pid, -15);
    this.npc(npcId).mood = clamp100(this.npc(npcId).mood - 30);
    this.addFact(npcId, pid, 'insulted', 10);
    this.pushView(pid);
  }

  private onCrime(pid: string, witnesses: string[], hood?: string) {
    for (const w of witnesses) {
      if (!NPC_BY_ID[w]) continue;
      this.addFact(w, pid, 'crime_witnessed', 10);
      this.addTrust(w, pid, -10);
    }
    this.addPolice(pid, hood, -10);
    this.pushView(pid);
  }

  // ------------------------------------------------------------------ actions
  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    switch (a.k) {
      case 'pay_later': return this.payLater(s, a.shop, a.item);
      case 'settle_debt': return this.settleDebt(s, a.shop);
      // `helped` / `insulted` are emitted by server-side systems (city events, dialogue), never asked
      // for by a client: a client action here would let anyone farm trust and street rep.
      default: return undefined;
    }
  }

  /** A regular may take up to ₹200 of goods on credit; unpaid for 3 days -> banned. */
  private payLater(s: PlayerSave, shopId: string, itemId: string): Result {
    // Same checks as a normal purchase: a real shop that stocks the item and is open now.
    const shopDef = this.host.places.shops.get(shopId);
    const entry = shopDef ? shopMenu(shopDef, this.host.places.hoodAt(shopDef.x, shopDef.z)).find((e) => e.item === itemId) : undefined;
    if (!shopDef || !entry) return { ok: false, msg: "This shop doesn't sell that." };
    if (shopDef.hours) {
      const h = toGameTime(this.host.gameMinutes()).hour;
      if (h < shopDef.hours[0] || h >= shopDef.hours[1]) return { ok: false, msg: 'Closed right now' };
    }
    const sm = this.shop(shopId);
    if ((sm.visits[s.id] ?? 0) < REGULAR_VISITS) return { ok: false, msg: 'They only give credit to regulars.' };
    if (sm.banned[s.id]) return { ok: false, msg: 'Settle what you owe first.' };
    const price = entry.price;
    if (price <= 0 || price > PAY_LATER_MAX) return { ok: false, msg: 'That is too much to put on credit.' };
    if ((sm.owes[s.id] ?? 0) + price > PAY_LATER_MAX) return { ok: false, msg: 'Your tab is already full.' };
    sm.owes[s.id] = (sm.owes[s.id] ?? 0) + price;
    // The 3-day clock starts with the first unpaid item, not the latest one.
    sm.owedAt[s.id] ??= Math.round(this.host.gameMinutes());
    s.inventory[itemId] = (s.inventory[itemId] ?? 0) + 1;
    this.host.dirty(s.id);
    this.pushView(s.id);
    return { ok: true, msg: `${ITEMS[itemId].name} on your tab (₹${sm.owes[s.id]} owed).` };
  }

  private settleDebt(s: PlayerSave, shopId: string): Result {
    const sm = this.shop(shopId);
    const owed = sm.owes[s.id] ?? 0;
    if (owed <= 0) return { ok: false, msg: 'You owe nothing here.' };
    if (!this.host.pay(s, owed, `Settled tab · ${shopId}`)) return { ok: false, msg: 'Not enough money.' };
    delete sm.owes[s.id];
    delete sm.owedAt[s.id];
    delete sm.banned[s.id];
    if (NPC_BY_ID[shopId]) {
      this.addTrust(shopId, s.id, 5);
      this.addFact(shopId, s.id, 'paid', 5);
    }
    this.pushView(s.id);
    return { ok: true, msg: `Paid off ₹${owed}. All square.` };
  }

  // ------------------------------------------------------------------ tick
  /** Once per real second with game minutes elapsed (0 while the clock is paused). */
  tick(dGame: number) {
    if (dGame <= 0) return;
    const now = this.host.gameMinutes();

    const drift = (dGame / 60) * MOOD_PER_HOUR;
    for (const id in this.state.npcs) {
      const m = this.state.npcs[id];
      if (m.mood > 0) m.mood = Math.max(0, m.mood - drift);
      else if (m.mood < 0) m.mood = Math.min(0, m.mood + drift);
    }

    // Gossip: a heavy fact spreads to the NPC's `knows` list at half weight after a game day.
    for (const id in this.state.npcs) {
      const knows = NPC_BY_ID[id]?.knows;
      if (!knows?.length) continue;
      for (const f of this.state.npcs[id].facts) {
        if (f.spread || f.weight < 10 || now - f.at < GAME_DAY) continue;
        f.spread = true;
        for (const k of knows) {
          if (k === id) continue;
          this.addFact(k, f.who, f.tag, Math.floor(f.weight / 2));
        }
      }
    }

    // Shop credit: unpaid for 3 game days -> banned, and a named keeper loses trust.
    for (const sid in this.state.shops) {
      const sm = this.state.shops[sid];
      for (const pid in sm.owes) {
        const at = sm.owedAt[pid];
        if (sm.owes[pid] > 0 && at != null && now - at >= DEBT_GRACE_MIN) {
          sm.banned[pid] = true;
          delete sm.owes[pid];
          delete sm.owedAt[pid];
          if (NPC_BY_ID[sid]) {
            this.addTrust(sid, pid, -10);
            this.addFact(sid, pid, 'didnt_pay', 10);
          }
          this.pushView(pid);
        }
      }
    }
  }

  // ------------------------------------------------------------------ client sync
  joined(id: string) {
    this.pushView(id);
  }

  /** What one player's client may know: their own trust, fact tags, mood, and shop standing. */
  view(pid: string): MemoryView {
    const trust: Record<string, number> = {};
    const mood: Record<string, number> = {};
    const facts: Record<string, MemoryTag[]> = {};
    for (const id in NPC_BY_ID) {
      const m = this.state.npcs[id];
      if (!m) continue;
      trust[id] = m.trust[pid] ?? 0;
      mood[id] = Math.round(m.mood);
      // Only what this NPC remembers about *this* player; the partner's history is theirs.
      facts[id] = [...new Set(m.facts.filter((f) => f.who === pid).map((f) => f.tag))];
    }
    const regular: string[] = [];
    const banned: string[] = [];
    const owes: Record<string, number> = {};
    for (const sid in this.state.shops) {
      const sm = this.state.shops[sid];
      if ((sm.visits[pid] ?? 0) >= REGULAR_VISITS) regular.push(sid);
      if (sm.banned[pid]) banned.push(sid);
      if ((sm.owes[pid] ?? 0) > 0) owes[sid] = sm.owes[pid];
    }
    return { trust, facts, mood, regular, banned, owes };
  }

  private pushView(pid: string) {
    if (this.host.online(pid)) this.host.send(pid, { t: 'npcs', view: this.view(pid) });
  }

  // ------------------------------------------------------------------ Life hooks
  /** Banned players are turned away at the door with the keeper's line. */
  shopRefuses(pid: string, shopId: string): string | null {
    const sm = this.state.shops[shopId];
    if (!sm?.banned[pid]) return null;
    const keeper = NPC_BY_ID[shopId]?.name;
    return keeper ? `${keeper} won't serve you. Settle up first.` : "They won't serve you here.";
  }

  /** Regulars get 5% off (NPC_MEMORY.md). Street-rep discounts need a shop->hood map (follow-up). */
  priceFactor(pid: string, shopId: string): number {
    const sm = this.state.shops[shopId];
    if (sm && (sm.visits[pid] ?? 0) >= REGULAR_VISITS) return 1 - REGULAR_DISCOUNT;
    return 1;
  }

  // ------------------------------------------------------------------ dev
  describeNpc(npcId: string): string {
    const def = NPC_BY_ID[npcId];
    const m = this.state.npcs[npcId];
    if (!def || !m) return `${npcId}: no memories yet.`;
    const facts = m.facts.map((f) => `${f.tag}(${f.who})`).join(', ') || 'none';
    return `${def.name} — trust sarang ${m.trust.sarang ?? 0}, anna ${m.trust.anna ?? 0}; mood ${Math.round(m.mood)}; facts: ${facts}`;
  }

  describeRep(pid: string): string {
    const r = this.rep(pid);
    const hoods = Object.entries(r.hoods).map(([h, v]) => `${h} street ${v.street}/police ${v.police}`).join('; ') || 'no hood rep';
    const facs = Object.entries(r.factions).map(([f, v]) => `${f} ${v}`).join('; ') || 'no faction standing';
    return `${hoods} | ${facs}`;
  }
}
