import {
  DINING_TABLES, ITEMS, SIT_DOWN_BY_SHOP, TIP_RATES, cookMinutes, inDiningRoom, shopMenu,
  type ActionReq, type PlayerSave,
} from '@ml/shared';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const fail = (msg: string): Result => ({ ok: false, msg });
const NAME = (id: string) => (id === 'sarang' ? 'Sarang' : 'Anna');

/**
 * Sit-down restaurants (PHASE5.md 5A): seating, orders against the restaurant's own menu and prices,
 * kitchen timing, eating, the bill (split, tip, joint account), dine-and-dash, and a meal_finished event.
 * Everything that costs or grants is decided here (E9); the client walks, sits and shows plates.
 */
export class DiningModule implements ServerModule {
  constructor(private host: ModuleHost, private commitCrime: (s: PlayerSave, kind: 'dine_and_dash') => void) {}

  private get now() {
    return this.host.gameMinutes();
  }

  private menu(rest: string) {
    const shop = this.host.places.shops.get(rest);
    return shop ? shopMenu(shop, this.host.places.hoodAt(shop.x, shop.z)) : [];
  }

  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    switch (a.k) {
      case 'dine_sit': return this.sit(s, a.rest, a.table, a.seat);
      case 'order': return this.order(s, a.items);
      case 'eat_order': return this.eat(s);
      case 'pay_bill': return this.pay(s, !!a.split, a.tip, a.from);
      case 'dine_leave': return this.leave(s);
    }
    return undefined;
  }

  private sit(s: PlayerSave, rest: string, table: number, seat: number): Result {
    if (!SIT_DOWN_BY_SHOP[rest] || !this.host.places.shops.get(rest)) return fail('Not a sit-down restaurant.');
    if (!inDiningRoom(s.position[0], s.position[2])) return fail('Go inside first.');
    const t = DINING_TABLES[Math.floor(table)];
    if (!t || (seat !== 0 && seat !== 1)) return fail('No such table.');
    const partner = this.host.players[this.host.partnerOf(s.id)];
    const pd = partner?.dining;
    if (pd && pd.rest === rest && pd.table === table && pd.seat === seat) return fail('That seat is taken.');
    if (s.dining && s.dining.rest !== rest && s.dining.bill > 0) return fail('Settle your other bill first.');
    // Moving tables inside the same restaurant keeps your orders.
    if (s.dining && s.dining.rest === rest) {
      s.dining.table = table;
      s.dining.seat = seat;
    } else s.dining = { rest, table, seat, orders: [], eaten: 0, bill: 0, ateAndPaid: false };
    return { ok: true };
  }

  private order(s: PlayerSave, items: string[]): Result {
    const d = s.dining;
    if (!d) return fail('Sit down first.');
    if (!Array.isArray(items) || !items.length || items.length > 8) return fail('Order between 1 and 8 dishes.');
    if (d.orders.length + items.length > 12) return fail('That is enough food for the table.');
    const menu = this.menu(d.rest);
    const now = Math.round(this.now);
    let total = 0;
    for (const id of items) {
      const e = menu.find((m) => m.item === id);
      if (!e) return fail("That isn't on the menu.");
      const drink = ITEMS[id]?.kind === 'drink';
      d.orders.push({ item: id, price: e.price, readyAt: now + cookMinutes(id, drink) });
      total += e.price;
    }
    d.bill += total;
    return { ok: true, msg: `Ordered. ₹${total.toLocaleString('en-IN')} on your bill.` };
  }

  private eat(s: PlayerSave): Result {
    const d = s.dining;
    if (!d) return fail('Sit down first.');
    const ready = d.orders.slice(d.eaten).filter((o) => o.readyAt <= this.now);
    if (!ready.length) return fail(d.orders.length > d.eaten ? 'The food is still coming.' : 'Nothing to eat. Order something.');
    for (const o of ready) {
      const it = ITEMS[o.item];
      const n = s.needs;
      n.hunger = Math.min(100, n.hunger + (it?.hunger ?? 0));
      n.energy = Math.min(100, n.energy + (it?.energy ?? 0));
      n.mood = Math.min(100, n.mood + (it?.mood ?? 0) + 2);
      n.health = Math.min(100, n.health + (it?.health ?? 0));
    }
    // Eat in order: everything ready up to the first plate still cooking.
    let i = d.eaten;
    while (i < d.orders.length && d.orders[i].readyAt <= this.now) i++;
    d.eaten = i;
    s.stats.restaurant_meals = (s.stats.restaurant_meals ?? 0) + 1;
    return { ok: true, msg: 'Delicious.' };
  }

  private pay(s: PlayerSave, split: boolean, tip: number, from: 'pay' | 'joint'): Result {
    const d = s.dining;
    if (!d) return fail('No bill.');
    const partner = this.host.players[this.host.partnerOf(s.id)];
    const pd = partner?.dining;
    const sameTable = !!pd && pd.rest === d.rest && pd.table === d.table;
    // Not split: you pay the whole table (yours and your partner's).
    const covers = !split && sameTable && pd!.bill > 0;
    const base = d.bill + (covers ? pd!.bill : 0);
    if (base <= 0) return fail('Nothing to pay.');
    const rate = TIP_RATES[Math.max(0, Math.min(TIP_RATES.length - 1, Math.floor(tip)))];
    const amount = Math.round(base * (1 + rate));
    const name = this.host.places.shops.get(d.rest)?.name ?? 'Restaurant';
    if (from === 'joint') {
      const sh = this.host.shared();
      if (sh.joint < amount) return fail('Not enough in the joint account.');
      sh.joint -= amount;
      this.host.jointTxn(s.id, `${name} bill`, -amount);
      this.host.sharedChanged(['joint', 'jointTxns']);
    } else if (!this.host.pay(s, amount, `${name} bill${rate ? ` (+${rate * 100}% tip)` : ''}`)) return fail(`The bill is ₹${amount.toLocaleString('en-IN')}. Not enough money.`);
    this.host.emit({ k: 'paid', who: s.id, to: d.rest, amount, tip: rate > 0 });
    d.bill = 0;
    if (d.eaten > 0) d.ateAndPaid = true;
    if (covers) {
      pd!.bill = 0;
      if (pd!.eaten > 0) pd!.ateAndPaid = true;
      this.host.notify(partner!.id, `${NAME(s.id)} paid for your meal.`, 'info');
      this.host.dirty(partner!.id);
    }
    this.mealFinished(s);
    return { ok: true, msg: `Paid ₹${amount.toLocaleString('en-IN')}.${covers ? ` You covered ${NAME(partner!.id)} too.` : ''}` };
  }

  /**
   * The table's meal is over once everyone seated there has eaten and nothing is owed: emits
   * `meal_finished` with the diners. Date credit and bond live in the relationship system (RELATIONSHIP.md).
   */
  private mealFinished(s: PlayerSave) {
    const d = s.dining!;
    const p = this.host.players[this.host.partnerOf(s.id)];
    const pd = p?.dining;
    const together = !!pd && pd.rest === d.rest && pd.table === d.table;
    if (!d.ateAndPaid || d.bill > 0 || (together && (pd!.bill > 0 || pd!.eaten === 0))) return;
    const diners = together && pd!.ateAndPaid ? [s.id, p.id] : [s.id];
    this.host.emit({ k: 'meal_finished', rest: d.rest, table: d.table, diners });
  }

  private leave(s: PlayerSave): Result {
    const d = s.dining;
    if (!d) return { ok: true };
    s.dining = null;
    if (d.bill > 0) {
      // Walking out on the bill is a crime (CRIME_JAIL.md: dine and dash, ★1).
      this.commitCrime(s, 'dine_and_dash');
      return { ok: true, msg: '"Oye! Bill kaun dega?" The waiter is shouting after you.' };
    }
    return { ok: true };
  }

  /** Someone who walks out of the dining room without using the door still dashed. */
  tick() {
    for (const id of this.host.onlineIds()) {
      const s = this.host.players[id];
      if (s.dining && !inDiningRoom(s.position[0], s.position[2])) {
        this.leave(s);
        this.host.dirty(id);
      }
    }
  }
}
