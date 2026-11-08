import { CITY_EVENTS, CITY_EVENT_BY_ID, toGameTime, type ActionReq, type CityEventDef, type PlayerSave } from '@ml/shared';
import type { GameEvent } from './events.ts';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

/** Interiors (chawl, jail) live far off the map; no street events there. */
const OFF_MAP = 50000;
/** Game minutes between encounters for a player, and how long one waits for you. */
const GAP: [number, number] = [18, 40];
const LIFETIME = 20;
/**
 * Who sees what happens on the street in each neighbourhood. Helping someone there becomes a fact for
 * this named NPC, which then spreads along their `knows` list (NPC_MEMORY.md gossip).
 */
const HOOD_EYES: Record<string, string> = { Dadar: 'chotu', 'Matunga Road': 'chotu' };

interface Active {
  id: number;
  def: CityEventDef;
  x: number;
  z: number;
  expires: number;
}

/**
 * Street encounters (MISSIONS.md §5). The server decides when and where they happen and what each
 * outcome grants; the client only plays the scene and reports which declared outcome was chosen.
 * Helping someone here is the legitimate source of `helped` events for NPC memory and street rep.
 */
export class CityEventsModule implements ServerModule {
  private timers = new Map<string, number>();
  private active = new Map<string, Active>();
  private nextId = 1;

  constructor(private host: ModuleHost) {}

  tick(dGame: number) {
    if (dGame <= 0) return;
    const now = this.host.gameMinutes();
    const hour = toGameTime(now).hour;
    for (const pid of this.host.onlineIds()) {
      const s = this.host.players[pid];
      const cur = this.active.get(pid);
      if (cur && now > cur.expires) this.end(pid);
      if (this.active.has(pid)) continue;
      const left = (this.timers.get(pid) ?? GAP[0] + Math.random() * 10) - dGame;
      this.timers.set(pid, left);
      if (left > 0) continue;
      this.timers.set(pid, GAP[0] + Math.random() * (GAP[1] - GAP[0]));
      const [x, , z] = s.position;
      // Not indoors, asleep, riding something or in jail.
      if (Math.abs(x) > OFF_MAP || Math.abs(z) > OFF_MAP || s.sleeping || s.flags.riding || s.crime?.jail) continue;
      const pool = CITY_EVENTS.filter((e) => (!e.hours || (hour >= e.hours[0] && hour < e.hours[1])) && (!e.needsFlag || s.flags[e.needsFlag]));
      const def = pick(pool);
      if (!def) continue;
      // A few metres ahead or beside the player; the client snaps to the ground and footpath.
      const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 4;
      const ev: Active = { id: this.nextId++, def, x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, expires: now + LIFETIME };
      this.active.set(pid, ev);
      this.host.send(pid, { t: 'city_event', ev: { id: ev.id, event: def.id, x: ev.x, z: ev.z } });
    }
  }

  /** Development cheat (`/event directions`): start an encounter next to a player now. */
  spawnNow(pid: string, eventId: string) {
    const def = CITY_EVENT_BY_ID[eventId];
    const s = this.host.players[pid];
    if (!def || !s) return false;
    const [x, , z] = s.position;
    const ev: Active = { id: this.nextId++, def, x: x + 4, z: z + 3, expires: this.host.gameMinutes() + LIFETIME };
    this.active.set(pid, ev);
    this.host.send(pid, { t: 'city_event', ev: { id: ev.id, event: def.id, x: ev.x, z: ev.z } });
    return true;
  }

  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    if (a.k !== 'city_event') return undefined;
    const ev = this.active.get(s.id);
    if (!ev || ev.id !== a.id) return { ok: false, msg: 'They have gone.' };
    const out = ev.def.outcomes[a.outcome];
    if (!out) return { ok: false, msg: 'Unknown outcome' };
    if (Math.hypot(s.position[0] - ev.x, s.position[2] - ev.z) > 12) return { ok: false, msg: 'Too far away.' };
    if (out.money && out.money < 0 && !this.host.pay(s, -out.money, ev.def.npc.name)) return { ok: false, msg: 'Not enough money' };
    if (out.money && out.money > 0) this.host.earn(s, out.money, ev.def.npc.name, 'cash');
    if (out.mood) s.needs.mood = Math.max(0, Math.min(100, s.needs.mood + out.mood));
    if (out.flag) s.flags[out.flag] = true;
    if (out.helped) {
      const hood = this.host.places.hoodAt(ev.x, ev.z);
      const e: GameEvent = { k: 'helped', who: s.id, npc: (hood && HOOD_EYES[hood]) ?? `street:${ev.def.id}`, how: ev.def.id, hood };
      this.host.emit(e);
    }
    s.stats.city_events = (s.stats.city_events ?? 0) + 1;
    this.host.dirty(s.id);
    // The NPC lingers briefly on the client after the scene; the server's part is done.
    this.active.delete(s.id);
    return { ok: true };
  }

  private end(pid: string) {
    this.active.delete(pid);
    this.host.send(pid, { t: 'city_event', ev: null });
  }

  /** On join, a fresh countdown and nothing pending from a previous session. */
  joined(pid: string) {
    this.active.delete(pid);
    this.timers.set(pid, 6 + Math.random() * 8);
  }
}

function pick(pool: CityEventDef[]) {
  const total = pool.reduce((a, e) => a + e.weight, 0);
  let r = Math.random() * total;
  for (const e of pool) if ((r -= e.weight) <= 0) return e;
  return pool[pool.length - 1];
}

export { CITY_EVENT_BY_ID };
