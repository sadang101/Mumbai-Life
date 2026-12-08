import { ITEMS, type MarketState, type PlayerSave, type ServerMsg, type SharedState, type WorldNpcs } from '@ml/shared';
import { EventBus } from './events.ts';
import type { Life } from './life.ts';
import { MarketModule } from './market.ts';
import { MemoryModule } from './memory.ts';
import { CrimeModule } from './crime.ts';
import { DiningModule } from './dining.ts';
import { HomesModule } from './homes.ts';
import { MallModule } from './mall.ts';
import { ZappyModule } from './zappy.ts';
import { PetsModule } from './pets.ts';
import { WeddingModule } from './wedding.ts';
import { ComfortModule } from './comfort.ts';
import { CityEventsModule } from './cityEvents.ts';
import { DatesModule } from './dates.ts';
import { TrustModule } from './trust.ts';
import { ModuleRegistry, type ModuleHost } from './modules.ts';
import type { Places } from './places.ts';

/** What World hands the systems layer (closures over its private parts). */
export interface SystemsWorld {
  players: Record<string, PlayerSave>;
  places: Places;
  life: Life;
  bus: EventBus;
  modules: ModuleRegistry;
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
}

export interface SystemsSave {
  market?: MarketState;
  npcs?: WorldNpcs;
}

/** Builds the server modules (market, NPC memory, crime) and wires them to the event bus. */
export function createSystems(w: SystemsWorld, saved: SystemsSave | null | undefined) {
  const host: ModuleHost = {
    players: w.players,
    places: w.places,
    online: w.online,
    onlineIds: w.onlineIds,
    gameMinutes: w.gameMinutes,
    partnerOf: w.partnerOf,
    notify: w.notify,
    dirty: w.dirty,
    teleport: w.teleport,
    shared: w.shared,
    sharedChanged: w.sharedChanged,
    send: w.send,
    broadcast: w.broadcast,
    emit: (e) => w.bus.emit(e),
    pay: (s, amount, text) => w.life.pay(s, amount, text),
    earn: (s, amount, text, acct) => w.life.earn(s, amount, text, acct),
    txn: (s, text, amount, acct) => w.life.txn(s, text, amount, acct),
    jointTxn: (by, text, amount) => w.life.jointTxn(by, text, amount),
    questEvent: (pid, kind, value) => w.life.questEvent(pid, kind, value),
    trustOf: (pid, npc) => memory.trustOf(pid, npc),
  };
  const market = w.modules.add(new MarketModule(host, saved?.market));
  const memory = w.modules.add(new MemoryModule(host, saved?.npcs));
  const cityEvents = w.modules.add(new CityEventsModule(host));
  w.modules.add(new DatesModule(host));
  const trust = w.modules.add(new TrustModule(host));
  const crime = w.modules.add(new CrimeModule(host));
  w.modules.add(new DiningModule(host, (s, kind) => crime.commit(s, kind)));
  const homes = w.modules.add(new HomesModule(host));
  w.modules.add(new MallModule(host));
  w.modules.add(new ZappyModule(host));
  w.modules.add(new PetsModule(host));
  w.modules.add(new WeddingModule(host));
  const comfort = w.modules.add(new ComfortModule(host, homes));
  // Handing an item to the partner standing next to you (SPRINT_STREETS §3).
  w.modules.add({
    handle(s, a) {
      if (a.k !== 'give') return undefined;
      const to = w.partnerOf(s.id);
      const other = w.players[to];
      const qty = Math.max(1, Math.min(20, Math.floor(a.qty) || 1));
      // hasOwn: an item id such as "constructor" must not find Object's own members.
      const item = Object.hasOwn(ITEMS, a.item) ? ITEMS[a.item] : undefined;
      if (!item) return { ok: false, msg: 'Unknown item' };
      if (!w.online(to)) return { ok: false, msg: 'They are not here.' };
      const [x0, , z0] = s.position, [x1, , z1] = other.position;
      if (Math.hypot(x1 - x0, z1 - z0) > 4) return { ok: false, msg: 'Get closer to hand it over.' };
      if ((s.inventory[a.item] ?? 0) < qty) return { ok: false, msg: "You don't have that." };
      s.inventory[a.item] -= qty;
      if (s.inventory[a.item] <= 0) delete s.inventory[a.item];
      other.inventory[a.item] = (other.inventory[a.item] ?? 0) + qty;
      w.dirty(to);
      w.broadcast({ t: 'give', from: s.id, to, item: a.item, qty });
      const name = (id: string) => (id === 'sarang' ? 'Sarang' : 'Anna');
      w.notify(to, `${name(s.id)} gave you ${item.icon} ${item.name}${qty > 1 ? ` ×${qty}` : ''}`, 'info');
      host.emit({ k: 'interaction', who: s.id, partner: to, kind: 'give', item: a.item });
      return { ok: true, msg: `You gave ${name(to)} ${item.name}${qty > 1 ? ` ×${qty}` : ''}.` };
    },
  });
  w.bus.on((e) => w.modules.on(e));

  return {
    host,
    market,
    memory,
    crime,
    homes,
    shopRefuses(pid: string, shop: string): string | null {
      return memory.shopRefuses(pid, shop);
    },
    priceFactor(pid: string, shop: string): number {
      return memory.priceFactor(pid, shop);
    },
    /** Furniture at home (a desk) can raise job pay (comfort.ts). */
    jobBonus(pid: string, job: string): number {
      return comfort.jobBonus(pid, job);
    },
    save(): SystemsSave {
      return { market: market.state, npcs: memory.state };
    },
    /** Development cheats; returns true if the command was one of ours. */
    dev(id: string, cmd: string, a: string, b: string): boolean {
      const s = w.players[id];
      if (cmd === 'news' && a) {
        market.scheduleStory(a);
        return true;
      }
      if (cmd === 'tip') {
        const t = market.tipNext(id, a || 'lucky');
        w.notify(id, t ? `Tip: ${t}` : 'No headline scheduled.', 'info');
        return true;
      }
      if (cmd === 'bank') {
        s.bank += Number(a) || 0;
        return true;
      }
      // "/salary 60000": counts as income (home loan rule), unlike /bank.
      if (cmd === 'salary') {
        w.life.earn(s, Number(a) || 0, 'Salary (dev)', 'bank');
        return true;
      }
      if (cmd === 'event' && a) {
        w.notify(id, cityEvents.spawnNow(id, a) ? `Encounter: ${a}` : `No event called ${a}`, 'info');
        return true;
      }
      if (cmd === 'npc' && a) {
        w.notify(id, memory.describeNpc(a), 'info');
        return true;
      }
      if (crime.dev(id, cmd, a)) return true;
      if (trust.dev(id, cmd, a, b)) return true;
      if (cmd === 'rep') {
        w.notify(id, memory.describeRep(id), 'info');
        return true;
      }
      void b;
      return false;
    },
  };
}

export type Systems = ReturnType<typeof createSystems>;
