import {
  ITEMS, TIP_RATES, ZAPPY_ETA, ZAPPY_EXPIRE, ZAPPY_KINDS, ZAPPY_MAX_ACTIVE, ZAPPY_PACK, ZAPPY_RADIUS, ZAPPY_REACH, shopMenu, zappyQuote,
  type ActionReq, type PlayerSave, type ZappyOrder,
} from '@ml/shared';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const fail = (msg: string): Result => ({ ok: false, msg });
const NAME = (id: string) => (id === 'sarang' ? 'Sarang' : 'Anna');
const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const roll = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/**
 * Zappy Eats ordering (PHASE5.md 5A). You order from the phone; the server prices it from the restaurant's
 * own menu (E9), adds the delivery fee and platform fee, and either hands it to your partner when they are
 * riding for Zappy (♥, they are paid the fee and tip) or sends a bot rider who arrives at the eta.
 * Food reaches the bag only on a verified collection or hand-over.
 */
export class ZappyModule implements ServerModule {
  /** Players currently riding for Zappy Eats (set from the Jobs/Delivery toggle). */
  private shift = new Set<string>();
  private nextId = 1;

  constructor(private host: ModuleHost) {
    for (const p of Object.values(host.players)) for (const o of p.orders ?? []) this.nextId = Math.max(this.nextId, o.id + 1);
  }

  private get now() {
    return this.host.gameMinutes();
  }

  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    switch (a.k) {
      case 'zappy_order': return this.order(s, a);
      case 'zappy_collect': return this.collect(s, a.id);
      case 'zappy_cancel': return this.cancel(s, a.id);
      case 'zappy_shift': return this.setShift(s, !!a.on);
      case 'zappy_pickup': return this.pickup(s, a.id);
      case 'zappy_handover': return this.handover(s, a.id);
    }
    return undefined;
  }

  joined(id: string) {
    this.sendJobs(id);
  }

  // ----------------------------------------------------------------------------- ordering
  private order(s: PlayerSave, a: Extract<ActionReq, { k: 'zappy_order' }>): Result {
    if (s.crime.jail) return fail('No phone signal in lock-up.');
    const shop = this.host.places.shops.get(a.shop);
    if (!shop || !(ZAPPY_KINDS as readonly string[]).includes(shop.kind)) return fail('That restaurant is not on Zappy Eats.');
    if (!this.isOpen(shop.hours)) return fail(`${shop.name} is closed right now.`);
    if (!Array.isArray(a.items) || !a.items.length || a.items.length > 10) return fail('Order between 1 and 10 dishes.');
    if (![a.x, a.z].every(Number.isFinite)) return fail('Pick where to deliver.');
    const [px, , pz] = s.position;
    if (dist(shop.x, shop.z, px, pz) > ZAPPY_RADIUS) return fail('That restaurant is too far from you (3 km).');
    const d = dist(shop.x, shop.z, a.x, a.z);
    if (d > ZAPPY_RADIUS + 1500) return fail('Zappy does not deliver that far.');
    if (s.orders.length >= ZAPPY_MAX_ACTIVE) return fail(`You already have ${ZAPPY_MAX_ACTIVE} orders on the way.`);
    const menu = shopMenu(shop, this.host.places.hoodAt(shop.x, shop.z));
    let sub = 0;
    for (const id of a.items) {
      const e = menu.find((m) => m.item === id);
      if (!e) return fail("That isn't on the menu.");
      sub += e.price;
    }
    const tipRate = TIP_RATES[Math.max(0, Math.min(TIP_RATES.length - 1, Math.floor(a.tip) || 0))];
    const q = zappyQuote(sub, d, tipRate);
    const label = String(a.label ?? '').replace(/[<>]/g, '').slice(0, 40) || 'Your location';
    if (a.from === 'joint') {
      const sh = this.host.shared();
      if (sh.joint < q.total) return fail('Not enough in the joint account.');
      sh.joint -= q.total;
      this.host.jointTxn(s.id, `Zappy Eats · ${shop.name}`, -q.total);
      this.host.sharedChanged(['joint', 'jointTxns']);
    } else if (!this.host.pay(s, q.total, `Zappy Eats · ${shop.name}`)) return fail(`The total is ${rs(q.total)}. Not enough money.`);
    this.host.emit({ k: 'paid', who: s.id, to: 'zappy_eats', amount: q.total, tip: q.tip > 0 });
    const now = this.now;
    const o: ZappyOrder = {
      id: this.nextId++, shop: shop.id, shopName: shop.name, sx: shop.x, sz: shop.z, items: [...a.items], paid: q.total,
      x: a.x, z: a.z, label, customer: s.id, placedAt: now,
      readyAt: now + roll(ZAPPY_PACK[0], ZAPPY_PACK[1]),
      eta: now + Math.min(ZAPPY_ETA[1], roll(ZAPPY_ETA[0], ZAPPY_ETA[0] + 10) + (d / ZAPPY_RADIUS) * 15),
      rider: 'bot', picked: false, tip: q.tip, fee: q.fee, state: 'cooking',
    };
    const partner = this.host.partnerOf(s.id);
    if (this.canRide(partner)) {
      o.rider = partner;
      this.host.notify(partner, `♥ ${NAME(s.id)} ordered from ${shop.name}. Pick it up and bring it over!`, 'quest');
    }
    s.orders.push(o);
    this.sendJobs(partner);
    return {
      ok: true,
      msg: o.rider === 'bot'
        ? `Order placed. ${rs(q.total)}. A rider will arrive in about ${Math.round(o.eta - now)} minutes.`
        : `Order placed. ${NAME(o.rider)} is on shift and will bring it ♥.`,
    };
  }

  private isOpen(hours?: [number, number]) {
    if (!hours) return true;
    const h = Math.floor((this.now / 60) % 24);
    return h >= hours[0] && h < hours[1];
  }

  private canRide(id: string) {
    const p = this.host.players[id];
    if (!p || !this.host.online(id) || !this.shift.has(id) || p.crime.jail || p.sleeping) return false;
    return this.jobsFor(id).filter((o) => !o.picked).length < 2;
  }

  private cancel(s: PlayerSave, id: number): Result {
    const o = s.orders.find((x) => x.id === id);
    if (!o) return fail('No such order.');
    if (o.picked || o.state !== 'cooking') return fail('The rider already has it.');
    s.orders = s.orders.filter((x) => x.id !== id);
    const back = Math.floor(o.paid * 0.7);
    this.host.earn(s, back, `Zappy Eats refund (${o.shopName})`, 'bank');
    this.sendJobs(this.host.partnerOf(s.id));
    return { ok: true, msg: `Cancelled. ${rs(back)} refunded (30% kept for the kitchen).` };
  }

  // ----------------------------------------------------------------------------- bot delivery
  private collect(s: PlayerSave, id: number): Result {
    const o = s.orders.find((x) => x.id === id);
    if (!o) return fail('No such order.');
    if (o.state !== 'arrived' || o.rider !== 'bot') return fail('The rider has not arrived yet.');
    const [px, , pz] = s.position;
    if (dist(px, pz, o.x, o.z) > ZAPPY_REACH) return fail('Go to the delivery spot to collect it.');
    this.deliverFood(s, o);
    return { ok: true, msg: 'Collected. Enjoy! Your food is in the bag.' };
  }

  private deliverFood(s: PlayerSave, o: ZappyOrder) {
    for (const it of o.items) s.inventory[it] = (s.inventory[it] ?? 0) + 1;
    s.orders = s.orders.filter((x) => x.id !== o.id);
    s.stats.zappy_orders = (s.stats.zappy_orders ?? 0) + 1;
    this.host.emit({ k: 'bought', who: s.id, item: o.items[0], shop: o.shop, price: o.paid });
    this.host.dirty(s.id);
  }

  // ----------------------------------------------------------------------------- partner rider
  private setShift(s: PlayerSave, on: boolean): Result {
    if (on) this.shift.add(s.id);
    else {
      this.shift.delete(s.id);
      this.dropJobs(s.id);
    }
    this.sendJobs(s.id);
    return { ok: true };
  }

  /** Orders the partner took but did not pick up go back to bot riders when they go off shift or offline. */
  private dropJobs(riderId: string) {
    const c = this.host.players[this.host.partnerOf(riderId)];
    if (!c) return;
    let n = 0;
    for (const o of c.orders) {
      if (o.rider === riderId && !o.picked) {
        o.rider = 'bot';
        n++;
      }
    }
    if (n) {
      this.host.notify(c.id, 'Your Zappy order is back with a regular rider.', 'info');
      this.host.dirty(c.id);
    }
    this.sendJobs(riderId);
  }

  jobsFor(riderId: string): ZappyOrder[] {
    const c = this.host.players[this.host.partnerOf(riderId)];
    return c ? c.orders.filter((o) => o.rider === riderId) : [];
  }

  private sendJobs(riderId: string) {
    if (!this.host.players[riderId]) return;
    this.host.send(riderId, { t: 'zappy', jobs: this.shift.has(riderId) ? this.jobsFor(riderId) : [] });
  }

  private findJob(rider: PlayerSave, id: number) {
    const c = this.host.players[this.host.partnerOf(rider.id)];
    return { c, o: c?.orders.find((x) => x.id === id && x.rider === rider.id) };
  }

  private pickup(s: PlayerSave, id: number): Result {
    const { o } = this.findJob(s, id);
    if (!o || !this.shift.has(s.id)) return fail('That order is not yours.');
    if (o.picked) return { ok: true };
    if (dist(s.position[0], s.position[2], o.sx, o.sz) > ZAPPY_REACH + 4) return fail('Go to the restaurant counter.');
    if (this.now < o.readyAt) return fail(`Still being packed. Ready in ${Math.ceil(o.readyAt - this.now)} min.`);
    o.picked = true;
    this.host.dirty(this.host.partnerOf(s.id));
    this.sendJobs(s.id);
    return { ok: true, msg: `Picked up. Deliver to ${NAME(o.customer)} (${o.label}).` };
  }

  private handover(s: PlayerSave, id: number): Result {
    const { c, o } = this.findJob(s, id);
    if (!c || !o || !this.shift.has(s.id)) return fail('That order is not yours.');
    if (!o.picked) return fail('Pick it up first.');
    if (dist(s.position[0], s.position[2], o.x, o.z) > ZAPPY_REACH) return fail('Not at the delivery spot yet.');
    const late = Math.max(0, this.now - o.eta);
    const quality = late <= 0 ? 1 : Math.max(0.3, 1 - late / 40);
    // The rider is paid the delivery fee the customer paid, plus the tip (nothing is created from thin air).
    const pay = Math.round((o.fee + o.tip) * (0.7 + 0.3 * quality));
    this.host.earn(s, pay, `Zappy Eats delivery ♥ ${NAME(c.id)}`, 'bank');
    s.needs.mood = Math.min(100, s.needs.mood + 5);
    this.deliverFood(c, o);
    this.host.notify(c.id, `♥ ${NAME(s.id)} delivered your order. Enjoy!`, 'quest');
    this.host.emit({ k: 'job_task', who: s.id, job: 'delivery', quality });
    this.host.emit({ k: 'interaction', who: s.id, partner: c.id, kind: 'zappy_delivery' });
    this.host.dirty(s.id);
    this.sendJobs(s.id);
    return { ok: true, msg: `Delivered! You earned ${rs(pay)} ♥` };
  }

  // ----------------------------------------------------------------------------- the clock
  tick(dGame: number) {
    if (dGame <= 0) return;
    const now = this.now;
    for (const id of [...this.shift]) {
      if (!this.host.online(id)) {
        this.shift.delete(id);
        this.dropJobs(id);
      }
    }
    for (const c of Object.values(this.host.players)) {
      if (!c.orders?.length) continue;
      let changed = false;
      for (const o of [...c.orders]) {
        // The rider is no longer on shift (server restart, logged off): the order goes to a regular rider.
        if (o.rider !== 'bot' && !o.picked && !this.shift.has(o.rider)) {
          o.rider = 'bot';
          changed = true;
        }
        // A partner who is too slow: the regular rider takes over once the eta passes by 40 minutes.
        if (o.rider !== 'bot' && now > o.eta + 40 && !o.picked) {
          o.rider = 'bot';
          changed = true;
        }
        if (o.rider === 'bot' && o.state === 'cooking' && now >= o.eta) {
          o.state = 'arrived';
          o.arrivedAt = now;
          changed = true;
          if (this.host.online(c.id)) this.host.notify(c.id, `🛵 Your Zappy rider is at ${o.label}. Go and collect it!`, 'quest');
        }
        if (o.state === 'arrived' && o.arrivedAt != null && now - o.arrivedAt > ZAPPY_EXPIRE) {
          c.orders = c.orders.filter((x) => x.id !== o.id);
          const back = Math.floor(o.paid * 0.5);
          this.host.earn(c, back, `Zappy Eats refund (${o.shopName})`, 'bank');
          if (this.host.online(c.id)) this.host.notify(c.id, `Nobody collected the ${o.shopName} order. ${rs(back)} refunded.`, 'warn');
          changed = true;
        }
      }
      if (changed) {
        this.host.dirty(c.id);
        this.sendJobs(this.host.partnerOf(c.id));
      }
    }
  }
}

void ITEMS;
