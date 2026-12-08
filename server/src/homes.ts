import fs from 'node:fs';
import path from 'node:path';
import {
  FURNITURE_BY_ID, FURNITURE_LIMIT, HOME_AREAS, HOME_MONTH_DAYS, canPlace, inFlat, LOAN_MAX, RENT_DEPOSIT_MONTHS, emi, homePrices, toGameTime,
  type ActionReq, type HomeKind, type HomeListing, type OwnedHome, type PlayerSave,
} from '@ml/shared';
import { config } from './config.ts';
import type { GameEvent } from './events.ts';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const fail = (msg: string): Result => ({ ok: false, msg });
const SOCIETIES = [
  'Sai Krupa CHS', 'Shanti Kunj', 'Gokul Dham', 'Om Sai Apartments', 'Laxmi Niwas', 'Sea Breeze', 'Prabhat Towers', 'Silver Oak CHS',
  'Krishna Kamal', 'Vrindavan Heights', 'Gulmohar Apartments', 'Sagar Darshan', 'Ganesh Prasad', 'Mangal Murti CHS', 'Parijat Bhavan',
  'Anand Vihar', 'Neelkanth Towers', 'Shree Ram Niwas', 'Ashiana', 'Kamdhenu CHS', 'Tulsi Building', 'Rajhans Apartments', 'Sunflower CHS',
  'Jai Hind Society', 'Mahavir Darshan', 'Ocean View', 'Ruby Mansion', 'Navjivan Society', 'Yashodhan', 'Swapna Nagari', 'Dev Ashish',
  'Morya Residency', 'Kailash Parbat', 'Nirmal Niketan', 'Usha Kiran', 'Vasant Vihar CHS', 'Saraswati Sadan', 'Akash Deep', 'Pushpanjali',
  'Hilltop Heights',
];
const KINDS: HomeKind[] = ['1rk', '1bhk', '1bhk', '2bhk'];

function hash(n: number) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 16;
  return Math.imul(x, 0x45d9f3b) >>> 0;
}

/**
 * Homes (PHASE5.md 5C): ~40 listings in real residential buildings near each area's station, renting
 * (deposit + first month), buying with a home loan (income rule), monthly auto-debit with notices,
 * eviction/repossession, joint homes and "set as home". Server-owned throughout (E9).
 */
export class HomesModule implements ServerModule {
  readonly listings: HomeListing[] = [];
  private byId = new Map<string, HomeListing>();
  private lastDay = 0;

  constructor(private host: ModuleHost) {
    this.generate();
  }

  // ---------------------------------------------------------------- listings
  private generate() {
    const mapDir = path.resolve(config.clientDist, '..', 'public', 'map');
    const dir = fs.existsSync(path.join(mapDir, 'chunks')) ? mapDir : path.join(config.clientDist, 'map');
    const size = 250;
    // Every listing gets a distinct name (generated society names otherwise repeat across areas).
    const used = new Set<string>();
    const uniqueName = (base: string, start: number, hood: string) => {
      if (!used.has(base)) return base;
      for (let k = 1; k < SOCIETIES.length; k++) {
        const n = SOCIETIES[(start + k) % SOCIETIES.length];
        if (!used.has(n)) return n;
      }
      return `${base}, ${hood}`;
    };
    for (const area of HOME_AREAS) {
      const st = this.host.places.stations.find((s) => s.n === area.hood);
      if (!st) continue;
      const cx = Math.floor(st.x / size), cz = Math.floor(st.z / size);
      const cands: { id: number; h: number; n?: string; p: number[] }[] = [];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        try {
          const c = JSON.parse(fs.readFileSync(path.join(dir, 'chunks', `${cx + dx}_${cz + dz}.json`), 'utf8'));
          for (const b of c.buildings ?? []) if (b.h >= 9 && b.p?.length >= 6 && polyArea(b.p) > 150) cands.push(b);
        } catch {
          // chunk missing (water, edge of the map)
        }
      }
      cands.sort((a, b) => hash(a.id) - hash(b.id));
      cands.slice(0, 4).forEach((b, i) => {
        const kind: HomeKind = area.sea && i === 3 ? '3bhk' : KINDS[i];
        const floor = 1 + (hash(b.id + 7) % Math.max(2, Math.round(b.h / 3)));
        const sea = !!area.sea && (i === 3 || hash(b.id) % 3 === 0);
        const { rent, price } = homePrices(area, kind, floor, sea);
        const door = doorOf(b.p, st.x, st.z);
        const l: HomeListing = {
          id: `home_${b.id}`, hood: area.hood, kind, floor, sea, rent, price, x: door[0], z: door[1],
          name: uniqueName(
            b.n && !/mandir|temple|school|hospital|station|church|masjid|mall|market|hotel|office|bank|plaza|college|cinema|theatre|police/i.test(b.n) ? b.n : SOCIETIES[hash(b.id) % SOCIETIES.length],
            hash(b.id) % SOCIETIES.length, area.hood,
          ),
        };
        used.add(l.name);
        this.listings.push(l);
        this.byId.set(l.id, l);
      });
    }
    console.log(`[homes] ${this.listings.length} listings`);
  }

  /** Last cook per player (game minutes and position), for cooked_together. */
  private lastCook = new Map<string, { gm: number; x: number; z: number }>();

  on(e: GameEvent) {
    if (e.k !== 'cooked') return;
    const s = this.host.players[e.who];
    if (!s) return;
    const me = { gm: this.host.gameMinutes(), x: s.position[0], z: s.position[2] };
    this.lastCook.set(e.who, me);
    const otherId = this.host.partnerOf(e.who);
    const other = this.lastCook.get(otherId);
    // Same kitchen: both inside a home (a flat or the chawl, both far off the map) and close together.
    const atHome = (x: number) => x > 50_000;
    if (other && me.gm - other.gm <= 30 && atHome(me.x) && atHome(other.x) && Math.hypot(me.x - other.x, me.z - other.z) < 10) {
      this.lastCook.delete(otherId);
      this.lastCook.delete(e.who);
      this.host.emit({ k: 'cooked_together', diners: [otherId, e.who] });
    }
  }

  joined(id: string) {
    this.host.send(id, { t: 'homes', listings: this.listings });
  }

  // ---------------------------------------------------------------- helpers
  private get day() {
    return toGameTime(this.host.gameMinutes()).day;
  }

  private shared() {
    const sh = this.host.shared();
    sh.homes ??= [];
    return sh.homes;
  }

  /** Homes this player can use: their own plus joint ones. */
  homesOf(s: PlayerSave) {
    return [...s.homes, ...this.shared()];
  }

  private taken(id: string) {
    return Object.values(this.host.players).some((p) => p.homes.some((h) => h.id === id)) || this.shared().some((h) => h.id === id);
  }

  private debit(s: PlayerSave | null, joint: boolean, amount: number, text: string) {
    if (joint) {
      const sh = this.host.shared();
      if (sh.joint < amount) return false;
      sh.joint -= amount;
      this.host.jointTxn(s?.id ?? 'sarang', text, -amount);
      this.host.sharedChanged(['joint', 'jointTxns']);
      return true;
    }
    if (!s || s.bank < amount) return false;
    s.bank -= amount;
    this.host.txn(s, text, -amount, 'bank');
    return true;
  }

  private place(s: PlayerSave, home: OwnedHome) {
    if (home.joint) {
      this.shared().push(home);
      this.host.sharedChanged(['homes']);
    } else s.homes.push(home);
    s.flags.has_home = true;
    s.flags.home_id ??= home.id;
  }

  // ---------------------------------------------------------------- actions
  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    switch (a.k) {
      case 'home_rent': return this.rent(s, a.id, a.from === 'joint');
      case 'home_buy': return this.buy(s, a.id, a.from === 'joint', a.years);
      case 'home_pay': return this.payNow(s, a.id);
      case 'buy_furniture': return this.buyFurniture(s, a.item, a.qty, a.from === 'joint');
      case 'furnish': return this.furnish(s, a.home, a.op, a.item, a.uid, a.x, a.z, a.rot);
      case 'set_home': {
        if (a.id !== 'chawl' && !this.homesOf(s).some((h) => h.id === a.id)) return fail('Not your home.');
        if (a.id === 'chawl') delete s.flags.home_id;
        else s.flags.home_id = a.id;
        return { ok: true, msg: a.id === 'chawl' ? 'Home is Shanti Niwas again.' : `Home is now ${this.byId.get(a.id)?.name}.` };
      }
    }
    return undefined;
  }

  // ---------------------------------------------------------------- furniture (build mode)
  private buyFurniture(s: PlayerSave, item: string, qty: number, joint: boolean): Result {
    const def = FURNITURE_BY_ID[item];
    if (!def) return fail('Not sold here.');
    qty = Math.max(1, Math.min(10, Math.floor(qty) || 1));
    const total = def.price * qty;
    if (!this.debit(s, joint, total, `${def.name}${qty > 1 ? ` ×${qty}` : ''}`)) return fail(`That costs ₹${total.toLocaleString('en-IN')}.`);
    s.furnitureStorage[item] = (s.furnitureStorage[item] ?? 0) + qty;
    this.host.emit({ k: 'bought', who: s.id, item, shop: 'furniture', price: total });
    return { ok: true, msg: `${def.name} is in your storage. Press B inside your flat to place it.` };
  }

  private furnish(s: PlayerSave, homeId: string, op: 'place' | 'move' | 'store', item?: string, uid?: string, x = 0, z = 0, rot = 0): Result {
    const home = this.homesOf(s).find((h) => h.id === homeId);
    if (!home) return fail('Not your home.');
    // You can only rearrange a flat from inside one.
    if (!inFlat(s.position[0], s.position[2])) return fail('Go inside the flat first.');
    const layout = (home.furniture ??= []);
    let msg = '';
    if (op === 'place') {
      const def = item ? FURNITURE_BY_ID[item] : undefined;
      if (!def) return fail('Unknown item.');
      if ((s.furnitureStorage[def.id] ?? 0) < 1) return fail("It isn't in your storage.");
      if (layout.length >= FURNITURE_LIMIT) return fail('The flat is full.');
      const c = canPlace(def, x, z, rot, layout);
      if (!c.ok) return fail(c.why ?? 'Not there.');
      s.furnitureStorage[def.id]--;
      if (s.furnitureStorage[def.id] <= 0) delete s.furnitureStorage[def.id];
      layout.push({ uid: `f${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, item: def.id, x, z, rot });
      msg = `${def.name} placed.`;
    } else {
      const i = layout.findIndex((p) => p.uid === uid);
      if (i < 0) return fail('No such piece.');
      const p = layout[i];
      const def = FURNITURE_BY_ID[p.item];
      if (op === 'store') {
        layout.splice(i, 1);
        s.furnitureStorage[p.item] = (s.furnitureStorage[p.item] ?? 0) + 1;
        msg = `${def?.name ?? 'It'} is back in storage.`;
      } else {
        const c = canPlace(def, x, z, rot, layout.filter((o) => o.uid !== uid));
        if (!c.ok) return fail(c.why ?? 'Not there.');
        p.x = x; p.z = z; p.rot = rot;
      }
    }
    // Joint homes live in shared state, which reaches both players at once (live decorating).
    if (home.joint) this.host.sharedChanged(['homes']);
    this.host.dirty(s.id);
    return { ok: true, msg: msg || undefined };
  }

  private rent(s: PlayerSave, id: string, joint: boolean): Result {
    const l = this.byId.get(id);
    if (!l) return fail('No such listing.');
    if (this.taken(id)) return fail('Already taken.');
    const total = l.rent * (1 + RENT_DEPOSIT_MONTHS);
    if (!this.debit(s, joint, total, `Rent + deposit · ${l.name}`)) return fail(`You need ₹${total.toLocaleString('en-IN')} (two months' deposit + the first month) in ${joint ? 'the joint account' : 'your bank'}.`);
    this.place(s, { id, kind: 'rent', since: this.day, nextDue: this.day + HOME_MONTH_DAYS, monthly: l.rent, missed: 0, joint });
    this.host.emit({ k: 'paid', who: s.id, to: 'landlord', amount: total });
    return { ok: true, msg: `Rented ${l.name}, ${l.hood}. Rent ₹${l.rent.toLocaleString('en-IN')} is taken every 30 days.` };
  }

  /** Clean income over the last 7 game days (jobs, business, gifts in), excluding money moved between your own accounts. */
  private income(s: PlayerSave) {
    const since = this.host.gameMinutes() - 7 * 1440;
    return s.txns.filter((t) => t.at >= since && t.amount > 0 && !/ATM|joint account|UPI from|Sold \d|Expiry/i.test(t.text)).reduce((a, t) => a + t.amount, 0);
  }

  private buy(s: PlayerSave, id: string, joint: boolean, years: number): Result {
    const l = this.byId.get(id);
    if (!l) return fail('No such listing.');
    if (this.taken(id)) return fail('Already taken.');
    years = Math.max(5, Math.min(20, Math.round(years) || 15));
    const down = Math.ceil(l.price * (1 - LOAN_MAX));
    const loan = l.price - down;
    const monthly = emi(loan, years);
    const inc = this.income(s);
    if (inc < monthly * 2) return fail(`The bank wants to see income of ₹${(monthly * 2).toLocaleString('en-IN')} over the last week (you have ₹${Math.round(inc).toLocaleString('en-IN')}). EMI would be ₹${monthly.toLocaleString('en-IN')}.`);
    if (!this.debit(s, joint, down, `Down payment · ${l.name}`)) return fail(`The 20% down payment is ₹${down.toLocaleString('en-IN')}.`);
    this.place(s, { id, kind: 'own', since: this.day, nextDue: this.day + HOME_MONTH_DAYS, monthly, loan: { left: loan, months: years * 12 }, missed: 0, joint });
    this.host.emit({ k: 'paid', who: s.id, to: 'builder', amount: down });
    return { ok: true, msg: `Bought ${l.name}! Home loan ₹${loan.toLocaleString('en-IN')} at 8.5%: EMI ₹${monthly.toLocaleString('en-IN')} every 30 days for ${years} years.` };
  }

  private payNow(s: PlayerSave, id: string): Result {
    const h = this.homesOf(s).find((x) => x.id === id);
    if (!h) return fail('Not your home.');
    if (!h.missed) return fail('Nothing overdue.');
    return this.collect(s, h) ? { ok: true, msg: 'Paid. All square with the bank.' } : fail('Not enough money.');
  }

  /** Takes one month's rent/EMI. Returns false if the account is short. */
  private collect(s: PlayerSave | null, h: OwnedHome) {
    if (!h.monthly) return true;
    const l = this.byId.get(h.id);
    if (!this.debit(s, !!h.joint, h.monthly, `${h.kind === 'rent' ? 'Rent' : 'Home loan EMI'} · ${l?.name ?? h.id}`)) return false;
    h.nextDue += HOME_MONTH_DAYS;
    h.missed = 0;
    if (h.loan) {
      const interest = Math.round(h.loan.left * (0.085 / 12));
      h.loan.left = Math.max(0, h.loan.left - (h.monthly - interest));
      h.loan.months--;
      if (h.loan.months <= 0 || h.loan.left <= 0) {
        h.loan = undefined;
        h.monthly = 0;
        if (s) this.host.notify(s.id, `🎉 The home loan on ${l?.name} is paid off. It's all yours.`, 'quest');
      }
    }
    return true;
  }

  // ---------------------------------------------------------------- tick
  tick(dGame: number) {
    if (dGame <= 0) return;
    const day = this.day;
    if (day === this.lastDay) return;
    this.lastDay = day;
    for (const s of Object.values(this.host.players)) for (const h of [...s.homes]) this.due(s, h, () => (s.homes = s.homes.filter((x) => x !== h)));
    const sh = this.shared();
    const payer = Object.values(this.host.players)[0] ?? null;
    for (const h of [...sh]) this.due(payer, h, () => {
      this.host.shared().homes = sh.filter((x) => x !== h);
      this.host.sharedChanged(['homes']);
    });
  }

  private due(s: PlayerSave | null, h: OwnedHome, remove: () => void) {
    if (this.day < h.nextDue || !h.monthly) return;
    if (this.collect(s, h)) {
      if (s) this.host.dirty(s.id);
      return;
    }
    h.missed++;
    h.nextDue += HOME_MONTH_DAYS;
    const l = this.byId.get(h.id);
    const who = h.joint ? Object.keys(this.host.players) : s ? [s.id] : [];
    const what = h.kind === 'rent' ? 'rent' : 'EMI';
    if (h.missed >= 3) {
      remove();
      for (const p of Object.values(this.host.players)) if (p.flags.home_id === h.id) delete p.flags.home_id;
      for (const id of who) this.host.notify(id, h.kind === 'rent' ? `Evicted from ${l?.name}. Your things went to storage.` : `The bank repossessed ${l?.name}.`, 'warn');
    } else if (h.missed === 2) for (const id of who) this.host.notify(id, `⚠ ${h.kind === 'rent' ? 'Eviction' : 'Repossession'} notice: two missed ${what} payments on ${l?.name}. Pay from the Homes app.`, 'warn');
    else for (const id of who) this.host.notify(id, `Missed ${what} on ${l?.name}: not enough in the account.`, 'warn');
    for (const id of who) this.host.dirty(id);
  }
}

function polyArea(p: number[]) {
  let a = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    a += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return Math.abs(a / 2);
}

/** The street door: midpoint of the footprint edge facing the station, stepped 1.5 m outside. */
function doorOf(p: number[], tx: number, tz: number): [number, number] {
  let cx = 0, cz = 0;
  for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; }
  cx /= p.length / 2;
  cz /= p.length / 2;
  let best: [number, number] = [cx, cz], bd = Infinity;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const mx = (p[i] + p[j]) / 2, mz = (p[i + 1] + p[j + 1]) / 2;
    const d = Math.hypot(mx - tx, mz - tz);
    if (d < bd) { bd = d; best = [mx, mz]; }
  }
  const ox = best[0] - cx, oz = best[1] - cz, l = Math.hypot(ox, oz) || 1;
  return [best[0] + (ox / l) * 1.5, best[1] + (oz / l) * 1.5];
}
