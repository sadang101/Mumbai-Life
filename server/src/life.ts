import {
  streetSpot, ITEMS, TEXTS, evalCond, shopMenu, mallShop, mallSellsOutfit, inMall, JOB_BY_ID, OUTFIT_BY_ID, ACCOUNTS, outfitKey, validLook, stageIndex, trustOf, dialogueEffects, PETROL_PRICE, VEHICLE_SPECS, NPC_BY_ID, QUESTS, QUEST_BY_ID, RECIPES, SHOP_STOCK, jobLevel, tickNeeds, toGameTime,
  type ActionReq, type MemoryView, type FlagValue, type PlayerSave, type QuestDef, type SharedState, type StepDef, type StoryEvent,
} from '@ml/shared';
import type { Places } from './places.ts';
import type { GameEvent } from './events.ts';
import type { ModuleRegistry } from './modules.ts';

export interface LifeHost {
  players: Record<string, PlayerSave>;
  online(id: string): boolean;
  gameMinutes(): number;
  partnerOf(id: string): string;
  notify(id: string, text: string, kind: 'info' | 'money' | 'quest' | 'warn'): void;
  dirty(id: string): void;
  teleport(id: string, p: [number, number, number]): void;
  shared(): SharedState;
  sharedChanged(fields: (keyof SharedState)[]): void;
  lookChanged(id: string): void;
  /** Server modules (market, crime, memory) asked before Life's own actions. */
  modules?: ModuleRegistry;
  emit?(e: GameEvent): void;
  /** Shop refuses this player (banned); returns the keeper's line. */
  shopRefuses?(pid: string, shopId: string): string | null;
  /** Price multiplier at a shop (regular / street-rep discounts). */
  priceFactor?(pid: string, shopId: string): number;
  /** Extra pay fraction for a job task (e.g. a desk at home for freelance design). */
  jobBonus?(pid: string, job: string): number;
  /** The player's NPC-memory view, for branch conditions (MISSIONS.md §1). */
  condView?(pid: string): MemoryView | null;
}

type Result = { ok: boolean; msg?: string };
const OK: Result = { ok: true };
const fail = (msg: string): Result => ({ ok: false, msg });

const RENT = 6000;
const HOSPITAL_BILL = 1500;

/**
 * Server-authoritative life simulation: money, needs, jobs and the quest engine.
 * The client asks; this decides.
 */
export class Life {
  private lastTask = new Map<string, number>();

  constructor(private host: LifeHost, private places: Places) {}

  private get day() {
    return toGameTime(this.host.gameMinutes()).day;
  }

  // ------------------------------------------------------------------ money
  /** Pays from cash first, then bank (UPI). Returns false if the player can't afford it. */
  pay(s: PlayerSave, amount: number, text: string) {
    const sh = this.host.shared();
    // With "pay from joint account" switched on, shared money is used first.
    if (s.flags.pay_joint && sh.joint >= amount && amount > 0) {
      sh.joint -= amount;
      this.jointTxn(s.id, text, -amount);
      return true;
    }
    // A NaN or negative amount (a client bug) must never reach the balances.
    if (!(amount >= 0) || s.money + s.bank < amount) return false;
    const fromCash = Math.min(s.money, amount);
    s.money -= fromCash;
    s.bank -= amount - fromCash;
    this.txn(s, text, -amount, fromCash === amount ? 'cash' : 'bank');
    return true;
  }

  earn(s: PlayerSave, amount: number, text: string, acct: 'cash' | 'bank') {
    amount = Math.round(amount);
    if (acct === 'cash') s.money += amount;
    else s.bank += amount;
    this.txn(s, text, amount, acct);
    this.host.notify(s.id, `+₹${amount.toLocaleString('en-IN')} · ${text}`, 'money');
  }

  jointTxn(by: string, text: string, amount: number) {
    const sh = this.host.shared();
    sh.jointTxns.unshift({ at: Math.round(this.host.gameMinutes()), text, amount, by });
    if (sh.jointTxns.length > 80) sh.jointTxns.length = 80;
    this.host.sharedChanged(['joint', 'jointTxns']);
  }

  txn(s: PlayerSave, text: string, amount: number, acct: 'cash' | 'bank') {
    s.txns.unshift({ at: Math.round(this.host.gameMinutes()), text, amount, acct });
    if (s.txns.length > 60) s.txns.length = 60;
  }

  // ------------------------------------------------------------------ actions
  handle(id: string, a: ActionReq): Result {
    const s = this.host.players[id];
    if (!s) return fail('No player');
    const r = this.host.modules?.handle(s, a) ?? this.dispatch(s, a);
    if (r.ok) {
      this.host.dirty(id);
      this.refreshQuests(id);
    }
    return r;
  }

  private dispatch(s: PlayerSave, a: ActionReq): Result {
    switch (a.k) {
      case 'buy': return this.buy(s, a.shop, a.item, Math.max(1, Math.min(10, a.qty | 0)));
      case 'consume': return this.consume(s, a.item);
      case 'cook': return this.cook(s, a.recipe);
      case 'sleep': return this.sleep(s, a.on);
      case 'shower': {
        if (!s.flags.has_home) return fail('You need a home first.');
        const soap = (s.inventory.soap ?? 0) > 0;
        s.needs.hygiene = soap ? 100 : 80;
        s.needs.mood = Math.min(100, s.needs.mood + 5);
        if (soap && Math.random() < 0.25) this.take(s, 'soap', 1);
        return { ok: true, msg: soap ? 'Fresh as a Mumbai morning.' : 'Better. Some soap would help.' };
      }
      case 'take_job': return this.takeJob(s, a.job);
      case 'quit_job': {
        if (s.job.onShift) this.endShift(s);
        s.job.id = null;
        return { ok: true, msg: 'You quit your job.' };
      }
      case 'shift': return a.on ? this.startShift(s) : this.endShift(s);
      case 'task': return this.task(s, a.job, a.quality, a.distance ?? 0);
      case 'story': return this.story(s, a.ev);
      case 'pay_rent': return this.payRent(s);
      case 'bank': {
        const amt = Math.floor(a.amount);
        if (!(amt > 0)) return fail('Invalid amount');
        if (a.op === 'deposit') {
          if (s.money < amt) return fail('Not enough cash');
          s.money -= amt; s.bank += amt;
        } else {
          if (s.bank < amt) return fail('Not enough balance');
          s.bank -= amt; s.money += amt;
        }
        this.txn(s, a.op === 'deposit' ? 'ATM deposit' : 'ATM withdrawal', a.op === 'deposit' ? amt : -amt, 'bank');
        return OK;
      }
      case 'send': return this.send(s, a.to, Math.floor(a.amount), a.note);
      case 'ride': return this.ride(s, a.line, a.station, a.phase);
      case 'buy_vehicle': {
        const spec = VEHICLE_SPECS[a.kind];
        if (!spec) return fail('Unknown vehicle');
        if (s.vehicles.length >= 4) return fail('Your parking spots are full (4 max).');
        if (!this.pay(s, spec.price, `Bought ${spec.name}`)) return fail('Not enough money');
        // Parked on the open ground in front of the building, a little to one side of the door (more for each one you own).
        const gate = this.places.get('chawl_gate') ?? { x: 0, z: 0 };
        const home = streetSpot(gate, 4.2, 3 + s.vehicles.length * 2.2);
        const v = { id: `v${Date.now().toString(36)}`, kind: a.kind, color: a.color >>> 0, fuel: spec.tank / 2, x: home.x, z: home.z, yaw: gate.door ? Math.atan2(-gate.door.nz, gate.door.nx) : 0 };
        s.vehicles.push(v);
        s.stats.vehicles_bought = (s.stats.vehicles_bought ?? 0) + 1;
        return { ok: true, msg: `${spec.name} delivered outside Shanti Niwas! Find it in the Wheels app.` };
      }
      case 'park': {
        const v = s.vehicles.find((x) => x.id === a.id);
        if (!v) return fail('Not your vehicle');
        if (![a.x, a.z, a.yaw, a.fuel].every(Number.isFinite)) return fail('Bad data');
        v.x = a.x; v.z = a.z; v.yaw = a.yaw;
        v.fuel = Math.max(0, Math.min(VEHICLE_SPECS[v.kind].tank, a.fuel));
        return OK;
      }
      case 'refuel': {
        const v = s.vehicles.find((x) => x.id === a.id);
        if (!v) return fail('Not your vehicle');
        const room = VEHICLE_SPECS[v.kind].tank - v.fuel;
        const litres = Math.max(0, Math.min(room, a.litres));
        if (litres < 0.1) return fail('Tank is already full');
        if (!this.pay(s, litres * PETROL_PRICE, `Petrol ${litres.toFixed(1)} L`)) return fail('Not enough money');
        v.fuel += litres;
        return { ok: true, msg: `Filled ${litres.toFixed(1)} L for ₹${Math.round(litres * PETROL_PRICE)}` };
      }
      case 'look': {
        const gender = ACCOUNTS.find((a) => a.id === s.id)!.gender;
        const l = a.look;
        if (!validLook(l, gender)) return fail('Invalid look');
        const creating = !s.look;
        const owned = OUTFIT_BY_ID[l.outfit].starter && (creating || l.hue === 0) || s.wardrobe.includes(outfitKey(l.outfit, l.hue));
        if (!owned) return fail("You don't own that outfit.");
        // Face, skin and hair are picked at creation; afterwards only clothes change (the salon comes later).
        const faceChange = !creating && (l.face !== s.look!.face || l.skin !== s.look!.skin || l.hair !== s.look!.hair);
        // A fresh salon receipt (Glow Salon, Phoenix Pallazo) pays for one change of face, skin or hair.
        if (faceChange && !s.flags.salon_receipt) return fail('Visit a salon to change that.');
        if (faceChange) delete s.flags.salon_receipt;
        s.look = { face: l.face, outfit: l.outfit, hue: l.hue, skin: l.skin, hair: l.hair };
        if (creating) for (const o of Object.values(OUTFIT_BY_ID)) if (o.gender === gender && o.starter) s.wardrobe.push(outfitKey(o.id, 0));
        if (creating && !s.wardrobe.includes(outfitKey(l.outfit, l.hue))) s.wardrobe.push(outfitKey(l.outfit, l.hue));
        this.host.lookChanged(s.id);
        return { ok: true, msg: creating ? undefined : 'Changed outfit.' };
      }
      case 'buy_outfit': {
        const o = OUTFIT_BY_ID[a.outfit];
        const shop = this.places.shops.get(a.shop);
        const atBrand = mallSellsOutfit(a.shop, a.outfit) && inMall(s.position[0], s.position[2]);
        if (!o || !(atBrand || (shop && shop.kind === 'clothes'))) return fail('Not sold here');
        const gender = ACCOUNTS.find((x) => x.id === s.id)!.gender;
        if (o.gender !== gender) return fail('Wrong section');
        if (!Number.isInteger(a.hue) || a.hue < 0 || a.hue > 5) return fail('Unknown colour');
        const key = outfitKey(o.id, a.hue);
        if (s.wardrobe.includes(key)) return fail('You already own this.');
        if (!this.pay(s, o.price, `${o.brand} ${o.name}`)) return fail('Not enough money');
        s.wardrobe.push(key);
        s.stats.outfits = (s.stats.outfits ?? 0) + 1;
        this.questEvent(s.id, 'buy', 'outfit');
        return { ok: true, msg: `Bought ${o.brand} ${o.name}.` };
      }
      case 'joint': {
        const amt = Math.floor(a.amount);
        if (!(amt > 0)) return fail('Invalid amount');
        const sh = this.host.shared();
        if (a.op === 'deposit') {
          if (s.bank < amt) return fail('Not enough in your account');
          s.bank -= amt;
          sh.joint += amt;
          this.txn(s, 'To joint account', -amt, 'bank');
          this.jointTxn(s.id, `Added by ${s.id === 'sarang' ? 'Sarang' : 'Anna'}`, amt);
        } else {
          if (sh.joint < amt) return fail('Not enough in the joint account');
          sh.joint -= amt;
          s.bank += amt;
          this.txn(s, 'From joint account', amt, 'bank');
          this.jointTxn(s.id, `Taken by ${s.id === 'sarang' ? 'Sarang' : 'Anna'}`, -amt);
        }
        return OK;
      }
      case 'pay_joint':
        s.flags.pay_joint = !!a.on;
        return { ok: true, msg: a.on ? 'Purchases now come from the joint account first.' : 'Purchases now come from your own money.' };
      case 'text_reply': return this.textReply(s, a.thread, a.reply);
      case 'text_read': {
        const th = s.threads[a.thread];
        if (th) th.unread = 0;
        return OK;
      }
      case 'fare': {
        // Uber/auto fares are computed client-side from the route; cap them so a bug can't drain an account.
        const amt = Math.min(2000, Math.max(0, Math.round(a.amount)));
        if (!this.pay(s, amt, String(a.text ?? 'Ride').slice(0, 40))) return fail('Not enough money for the fare');
        return { ok: true, msg: `Paid ₹${amt}` };
      }
    }
    return fail('Unknown action');
  }

  private take(s: PlayerSave, item: string, n: number) {
    const have = s.inventory[item] ?? 0;
    if (have < n) return false;
    if (have === n) delete s.inventory[item];
    else s.inventory[item] = have - n;
    return true;
  }

  private give(s: PlayerSave, item: string, n: number) {
    s.inventory[item] = (s.inventory[item] ?? 0) + n;
  }

  private buy(s: PlayerSave, shopId: string, itemId: string, qty: number): Result {
    const item = ITEMS[itemId];
    const shop = shopId === 'uts' ? { id: 'uts', kind: 'uts', name: 'UTS app' } as const : this.places.shops.get(shopId) ?? mallShop(shopId);
    if (!item || !shop) return fail('Not for sale');
    // Mall counters only serve people standing in the mall (PHASE5 5B).
    if (shop.kind.startsWith('mall') && !inMall(s.position[0], s.position[2])) return fail('Go to Phoenix Pallazo first.');
    // Menus and prices come from the shared table (restaurants: cuisine × neighbourhood tier, PHASE5 5A).
    const osm = this.places.shops.get(shopId);
    const menu = shopMenu(shop, osm ? this.places.hoodAt(osm.x, osm.z) : undefined);
    const entry = menu.find((e) => e.item === itemId);
    if (!entry) return fail('This shop doesn\'t sell that');
    if (osm?.hours) {
      const h = toGameTime(this.host.gameMinutes()).hour;
      if (h < osm.hours[0] || h >= osm.hours[1]) return fail('Closed right now');
    }
    const refused = this.host.shopRefuses?.(s.id, shopId);
    if (refused) return fail(refused);
    // Floor, not round: ₹10 × 0.95 would round straight back to ₹10 and cheap food would never be discounted.
    const total = Math.floor(entry.price * qty * (this.host.priceFactor?.(s.id, shopId) ?? 1));
    if (!this.pay(s, total, `${item.name}${qty > 1 ? ` ×${qty}` : ''} · ${shop?.name ?? 'shop'}`)) return fail('Not enough money');
    this.host.emit?.({ k: 'bought', who: s.id, item: itemId, shop: shopId, price: total });
    if (itemId === 'local_pass') {
      s.flags.pass_until = Math.max(Number(s.flags.pass_until ?? 0), this.day) + 30;
      return { ok: true, msg: `Monthly pass valid until Day ${s.flags.pass_until}.` };
    }
    this.give(s, itemId, qty);
    this.questEvent(s.id, 'buy', itemId);
    return { ok: true, msg: `Bought ${item.name}${qty > 1 ? ` ×${qty}` : ''}` };
  }

  private consume(s: PlayerSave, itemId: string): Result {
    const item = ITEMS[itemId];
    if (!item || (item.kind !== 'food' && item.kind !== 'drink')) return fail('You can\'t eat that');
    if (!this.take(s, itemId, 1)) return fail('You don\'t have that');
    const n = s.needs;
    n.hunger = Math.min(100, n.hunger + (item.hunger ?? 0));
    n.energy = Math.min(100, n.energy + (item.energy ?? 0));
    n.mood = Math.min(100, n.mood + (item.mood ?? 0));
    n.health = Math.min(100, n.health + (item.health ?? 0));
    s.stats.meals = (s.stats.meals ?? 0) + 1;
    this.questEvent(s.id, 'consume', itemId);
    return { ok: true, msg: `${item.icon} ${item.name}` };
  }

  private cook(s: PlayerSave, recipeId: string): Result {
    const r = RECIPES.find((x) => x.id === recipeId);
    if (!r) return fail('Unknown recipe');
    if (!s.flags.has_home) return fail('You need a kitchen.');
    if (r.unlock && !s.flags[r.unlock]) return fail('You haven\'t learned this recipe yet.');
    if ((s.skills.cooking ?? 0) < r.skill) return fail(`Needs cooking skill ${r.skill}`);
    for (const [ing, n] of Object.entries(r.needs)) if ((s.inventory[ing] ?? 0) < n) return fail(`Missing ${ITEMS[ing]?.name ?? ing}`);
    for (const [ing, n] of Object.entries(r.needs)) this.take(s, ing, n);
    this.give(s, r.makes, r.servings);
    s.skills.cooking = Math.min(100, (s.skills.cooking ?? 0) + r.xp);
    s.stats.cooked = (s.stats.cooked ?? 0) + 1;
    this.questEvent(s.id, 'cook', recipeId);
    this.host.emit?.({ k: 'cooked', who: s.id, recipe: recipeId });
    return { ok: true, msg: `Cooked ${r.name} (${r.servings} servings). Cooking skill ${Math.round(s.skills.cooking)}.` };
  }

  private sleep(s: PlayerSave, on: boolean): Result {
    // Prisoners sleep in the barrack whether or not they have a home outside.
    if (on && !s.flags.has_home && !s.crime.jail) return fail('You need a bed first.');
    s.sleeping = on;
    if (on) this.questEvent(s.id, 'sleep', '');
    return OK;
  }

  private payRent(s: PlayerSave): Result {
    if (!s.flags.has_home || s.rentDueDay == null) return fail('No rent due.');
    if (s.rentDueDay - this.day > 20) return fail('Rent is already paid for this month.');
    if (!this.pay(s, RENT, 'Rent · Shanti Niwas')) return fail('Not enough money for rent (₹6,000).');
    s.rentDueDay += 30;
    s.flags.rent_paid_1 = true;
    delete s.flags.rent_late;
    return { ok: true, msg: `Rent paid. Next due on Day ${s.rentDueDay}.` };
  }

  private send(s: PlayerSave, to: string, amount: number, note?: string): Result {
    if (!(amount > 0)) return fail('Invalid amount');
    if (to === 'home') {
      if (!this.pay(s, amount, note ?? 'Sent home')) return fail('Not enough money');
      if (s.id === 'sarang' && s.flags.aaji_sick && amount >= 20000) s.flags.sent_aaji = true;
      return { ok: true, msg: `₹${amount.toLocaleString('en-IN')} sent home.` };
    }
    const other = this.host.players[to];
    if (!other || to === s.id) return fail('Unknown person');
    if (s.bank < amount) return fail('Not enough bank balance');
    s.bank -= amount;
    other.bank += amount;
    this.txn(s, `UPI to ${to}`, -amount, 'bank');
    this.txn(other, `UPI from ${s.id}${note ? ` · ${note}` : ''}`, amount, 'bank');
    this.host.notify(to, `₹${amount.toLocaleString('en-IN')} received from ${s.id === 'sarang' ? 'Sarang' : 'Anna'}${note ? `: "${note}"` : ''}`, 'money');
    this.host.dirty(to);
    return { ok: true, msg: 'Sent.' };
  }

  private ride(s: PlayerSave, line: string, station: string, phase: 'board' | 'alight'): Result {
    if (phase === 'board') {
      const pass = Number(s.flags.pass_until ?? 0) >= this.day;
      if (pass) s.flags.ticketless = false;
      else if (this.take(s, 'local_ticket', 1)) s.flags.ticketless = false;
      else s.flags.ticketless = true;
      s.flags.riding = line;
      return { ok: true, msg: s.flags.ticketless ? "No ticket! Hope the TC doesn't check…" : undefined };
    }
    s.flags.riding = false;
    s.stats.train_rides = (s.stats.train_rides ?? 0) + 1;
    let msg: string | undefined;
    if (s.flags.ticketless) {
      s.flags.ticketless = false;
      if (Math.random() < 0.2) {
        const fine = Math.min(250, s.money + s.bank);
        if (fine > 0) this.pay(s, fine, 'TC fine: travelling without ticket');
        msg = `Caught by the TC at ${station}! Fine: ₹${fine}.`;
        s.needs.mood = Math.max(0, s.needs.mood - 8);
      }
    }
    this.questEvent(s.id, 'ride_train', station);
    return { ok: true, msg };
  }

  // ------------------------------------------------------------------ jobs
  private resetJobDay(s: PlayerSave) {
    if (s.job.day !== this.day) {
      s.job.day = this.day;
      s.job.tasksToday = 0;
      s.job.earnedToday = 0;
      s.flags.shift_paid_today = false;
    }
  }

  private takeJob(s: PlayerSave, jobId: string): Result {
    const job = JOB_BY_ID[jobId];
    if (!job) return fail('Unknown job');
    if (job.locked) return fail(job.locked);
    if (job.unlock && !s.flags[job.unlock]) return fail('Not available to you yet.');
    if (s.job.onShift) this.endShift(s);
    s.job.id = jobId;
    this.questEvent(s.id, 'take_job', jobId);
    return { ok: true, msg: `You're now a ${job.name} (${job.employer}).` };
  }

  private startShift(s: PlayerSave): Result {
    const job = s.job.id ? JOB_BY_ID[s.job.id] : null;
    if (!job) return fail('You have no job.');
    this.resetJobDay(s);
    const t = toGameTime(this.host.gameMinutes());
    if (job.days && !job.days.includes((t.day - 1) % 7)) return fail('No work today.');
    if (job.hours && (t.hour < job.hours[0] - 1 || t.hour >= job.hours[1])) return fail(`Shifts run ${job.hours[0]}:00–${job.hours[1]}:00.`);
    if (s.flags.shift_paid_today) return fail('You already worked a shift today.');
    s.job.onShift = true;
    s.job.shiftStartedAt = this.host.gameMinutes();
    if (job.id === 'office_clerk' && t.hour * 60 + t.minute > 10 * 60 + 30) {
      s.job.lateCount++;
      this.host.notify(s.id, `Late! Mrs. Shah noticed. (${s.job.lateCount}/3)`, 'warn');
      if (s.job.lateCount >= 3) {
        s.job.id = null;
        s.job.onShift = false;
        s.job.lateCount = 0;
        return { ok: true, msg: 'Fired for being late three times.' };
      }
    }
    return { ok: true, msg: 'Shift started.' };
  }

  private endShift(s: PlayerSave): Result {
    const job = s.job.id ? JOB_BY_ID[s.job.id] : null;
    if (!job || !s.job.onShift) return fail('Not on shift.');
    s.job.onShift = false;
    if (job.payPerShift > 0 && job.hours) {
      const worked = (this.host.gameMinutes() - s.job.shiftStartedAt) / 60;
      const length = job.hours[1] - job.hours[0];
      const frac = Math.min(1, worked / length);
      const bonus = job.levels[jobLevel(job, s.job.xp[job.id] ?? 0)].payBonus;
      const pay = job.payPerShift * frac * (1 + bonus);
      if (pay >= 20) {
        this.earn(s, pay, `${job.name} shift`, job.id === 'stall_helper' ? 'cash' : 'bank');
        s.job.earnedToday += Math.round(pay);
        s.flags.shift_paid_today = true;
      }
    }
    return { ok: true, msg: 'Shift ended.' };
  }

  private task(s: PlayerSave, jobId: string, quality: number, distance: number): Result {
    const job = JOB_BY_ID[jobId];
    if (!job || s.job.id !== jobId) return fail('Not your job');
    this.resetJobDay(s);
    if (job.hours && !s.job.onShift) return fail('Start your shift first.');
    const now = Date.now();
    const minGap = jobId === 'stall_helper' ? 1500 : jobId === 'freelance_design' ? 15000 : 8000;
    if (now - (this.lastTask.get(s.id) ?? 0) < minGap) return fail('Too fast');
    this.lastTask.set(s.id, now);
    const q = Number.isFinite(quality) ? Math.max(0, Math.min(1, quality)) : 0;
    const xp = s.job.xp[jobId] ?? 0;
    const bonus = job.levels[jobLevel(job, xp)].payBonus;
    s.job.xp[jobId] = xp + 1 + Math.round(q * 2);
    s.job.tasksToday++;
    s.stats[`task_${jobId}`] = (s.stats[`task_${jobId}`] ?? 0) + 1;
    this.questEvent(s.id, 'job', jobId);
    this.host.emit?.({ k: 'job_task', who: s.id, job: jobId, quality: q });
    if (s.job.tasksToday > job.maxTasksPerDay) return { ok: true, msg: 'Done for today: no more pay from this job until tomorrow.' };
    let pay = job.payPerTask * (1 + bonus);
    if (jobId === 'delivery') pay += Math.min(140, Math.max(0, distance) * 0.12) + (q > 0.8 ? 20 + Math.random() * 30 : 0);
    else if (jobId === 'freelance_design') pay *= 0.5 + q;
    else if (jobId === 'stall_helper') pay *= q > 0.7 ? 1.6 : 1;
    pay *= 1 + (this.host.jobBonus?.(s.id, jobId) ?? 0);
    if (pay >= 1) {
      this.earn(s, pay, jobId === 'stall_helper' ? 'Tips' : `${job.name}`, jobId === 'stall_helper' ? 'cash' : 'bank');
      s.job.earnedToday += Math.round(pay);
    }
    return OK;
  }

  // ------------------------------------------------------------------ quests
  private questMatches(q: QuestDef, pid: string) {
    return q.who === 'each' || q.who === 'both' || q.who === pid;
  }

  /**
   * Chapters for two (`who: 'both'`) only move while both of you are online. Your own chapters (work,
   * rent, your own calls and meetings) can be played alone: with the old rule a player testing alone
   * finished the Prologue and then nothing ever started, which read as the game being stuck.
   */
  private storyOpen(q: QuestDef, pid: string) {
    return q.solo || q.who !== 'both' || this.host.online(this.host.partnerOf(pid));
  }

  private requirementsMet(q: QuestDef, s: PlayerSave) {
    const r = q.requires;
    if (!r) return true;
    // A skipped branch counts as not done.
    if (r.quests && !r.quests.every((id) => s.quests[id]?.done && !s.quests[id]?.skipped)) return false;
    if (r.any && !r.any.some((id) => s.quests[id]?.done && !s.quests[id]?.skipped)) return false;
    if (r.notFlag && s.flags[r.notFlag]) return false;
    const t = toGameTime(this.host.gameMinutes());
    if (r.day && t.day < r.day) return false;
    if (r.hour && (t.hour < r.hour[0] || t.hour >= r.hour[1])) return false;
    if (r.flag && !s.flags[r.flag]) return false;
    return true;
  }

  /** Starts newly available quests for a player (and auto-completes satisfied steps). */
  refreshQuests(pid: string) {
    const s = this.host.players[pid];
    for (const q of QUESTS) {
      if (s.quests[q.id] || !this.questMatches(q, pid) || !this.requirementsMet(q, s) || !this.storyOpen(q, pid)) continue;
      s.quests[q.id] = { step: 0, startedAt: this.host.gameMinutes() };
      this.stepStarted(pid, q);
      if (q.who === 'both') {
        const other = this.host.players[this.host.partnerOf(pid)];
        if (other && !other.quests[q.id]) {
          other.quests[q.id] = { step: 0, startedAt: this.host.gameMinutes() };
          this.stepStarted(other.id, q);
        }
        this.host.dirty(other.id);
      }
      this.host.notify(pid, `New ${q.side ? 'side quest' : 'chapter'}: ${q.title}`, 'quest');
      this.host.dirty(pid);
    }
    this.checkAuto(pid);
  }

  private active(pid: string) {
    const s = this.host.players[pid];
    const out: { q: QuestDef; step: StepDef; prog: (typeof s.quests)[string] }[] = [];
    for (const [id, prog] of Object.entries(s.quests)) {
      if (prog.done || prog.roleDone) continue;
      const q = QUEST_BY_ID[id];
      if (!q) continue;
      const step = this.stepOf(pid, q, prog.step);
      if (step) out.push({ q, step, prog });
    }
    return out;
  }

  /** The step a player is on: their role's step in asymmetric co-op quests, the shared list otherwise. */
  private stepOf(pid: string, q: QuestDef, i: number): StepDef | undefined {
    return q.roles ? q.roles[pid as 'sarang' | 'anna']?.[i] : q.steps[i];
  }

  /** A new step began: timers for timed/text/chase steps, and text threads deliver their messages. */
  private stepStarted(pid: string, q: QuestDef) {
    const s = this.host.players[pid];
    const prog = s?.quests[q.id];
    if (!prog) return;
    prog.stepAt = Date.now();
    prog.stepGm = Math.round(this.host.gameMinutes());
    const step = this.stepOf(pid, q, prog.step);
    const inner = step?.k === 'timed' ? step.inner : step;
    if (inner?.k === 'text') this.deliverText(s, inner.script);
  }

  /** Quest finished for a player: rewards, then branches (MISSIONS.md §1). */
  private finishQuest(id: string, q: QuestDef, decider: string) {
    const s = this.host.players[id];
    const prog = s.quests[q.id];
    if (!prog || prog.done) return;
    prog.done = true;
    prog.roleDone = undefined;
    const r = q.reward;
    if (r?.money) this.earn(s, r.money, q.title, 'bank');
    if (r?.mood) s.needs.mood = Math.max(0, Math.min(100, s.needs.mood + r.mood));
    if (r?.flags) Object.assign(s.flags, r.flags);
    if (r?.skill) s.skills[r.skill[0]] = Math.min(100, (s.skills[r.skill[0]] ?? 0) + r.skill[1]);
    if (r?.stage) {
      const sh = this.host.shared();
      if (stageIndex(r.stage) > stageIndex(sh.stage)) {
        sh.stage = r.stage;
        this.host.sharedChanged(['stage']);
      }
    }
    if (q.id === 'p2_room' && s.rentDueDay == null) s.rentDueDay = 10;
    const to = r?.move?.[id as 'sarang' | 'anna'];
    const dest = to ? this.places.get(to) : undefined;
    if (dest && !s.crime.jail) {
      const at = streetSpot(dest, 2.6);
      this.host.teleport(id, [at.x, (dest.y ?? 0) + 1, at.z]);
    }
    this.host.notify(id, `Completed: ${q.title}${q.outro ? ` — ${q.outro}` : ''}`, 'quest');
    if (q.branches?.length) this.branch(id, q, decider);
    this.host.emit?.({ k: 'story', who: id, quest: q.id, step: q.steps.length });
    this.host.dirty(id);
  }

  /**
   * The first branch whose condition holds (judged on the deciding player, so co-op partners branch the
   * same way) stays open; every other branch quest is marked skipped and never starts.
   */
  private branch(id: string, q: QuestDef, decider: string) {
    const d = this.host.players[decider] ?? this.host.players[id];
    const sh = this.host.shared();
    const couple = Math.min(trustOf(sh, 'sarang'), trustOf(sh, 'anna'));
    // Co-op chapters branch on what the two of you did between you (Anna forgave Meera, Sarang paid for
    // Chotu's books): the partner's flags and standing count too, the decider's win where both are set.
    let flags = d.flags;
    let factions = d.rep?.factions ?? {};
    const o = q.who === 'both' ? this.host.players[this.host.partnerOf(d.id)] : undefined;
    if (o) {
      flags = { ...o.flags, ...d.flags };
      factions = { ...factions };
      for (const [f, v] of Object.entries(o.rep?.factions ?? {})) factions[f as keyof typeof factions] = Math.max(factions[f as keyof typeof factions] ?? -100, v ?? 0);
    }
    const ctx = { view: this.host.condView?.(d.id) ?? null, flags, stage: sh.stage, stageIndex, factions, couple };
    const chosen = q.branches!.find((b) => evalCond(b.when, ctx))?.next;
    const s = this.host.players[id];
    for (const b of q.branches!) {
      if (b.next === chosen || s.quests[b.next]) continue;
      s.quests[b.next] = { step: 0, done: true, skipped: true, startedAt: this.host.gameMinutes() };
    }
  }

  private advance(pid: string, q: QuestDef) {
    const apply = (id: string) => {
      const s = this.host.players[id];
      const prog = s.quests[q.id];
      if (!prog || prog.done || prog.roleDone) return;
      prog.step++;
      prog.count = 0;
      const len = q.roles ? (q.roles[id as 'sarang' | 'anna']?.length ?? 0) : q.steps.length;
      if (prog.step < len) {
        this.stepStarted(id, q);
        // Role steps report -1 so systems that react to completed quests (step >= steps.length) ignore them.
        this.host.emit?.({ k: 'story', who: id, quest: q.id, step: q.roles ? -1 : prog.step });
        this.host.dirty(id);
        return;
      }
      if (q.roles) {
        // Asymmetric co-op: this role is done; the quest completes when the partner's is too.
        prog.roleDone = true;
        const otherId = this.host.partnerOf(id);
        const other = this.host.players[otherId]?.quests[q.id];
        if (other?.roleDone) {
          this.finishQuest(id, q, id);
          this.finishQuest(otherId, q, id);
        } else this.host.notify(id, 'Your part is done. Waiting for your partner to finish theirs.', 'quest');
        this.host.dirty(id);
        this.host.dirty(otherId);
        return;
      }
      this.finishQuest(id, q, pid);
    };
    apply(pid);
    if (q.who === 'both' && !q.roles) apply(this.host.partnerOf(pid));
    // A step completing can satisfy the next one immediately (e.g. already have the money).
    this.refreshQuests(pid);
    if (q.who === 'both') this.refreshQuests(this.host.partnerOf(pid));
  }

  // ------------------------------------------------------------------ MISSIONS.md step helpers
  /** Both players must have picked the same value for `key`; otherwise both argue and choose again. */
  private resolveAgree(pid: string, q: QuestDef, step: Extract<StepDef, { k: 'agree' }>) {
    const otherId = this.host.partnerOf(pid);
    const a = this.host.players[pid], b = this.host.players[otherId];
    const va = a.flags[step.key], vb = b?.flags[step.key];
    if (va === undefined) return;
    if (vb === undefined) {
      this.host.notify(pid, 'Waiting for your partner to decide.', 'quest');
      return;
    }
    if (va === vb) {
      this.advance(pid, q);
      return;
    }
    for (const s of [a, b]) {
      delete s.flags[step.key];
      s.flags[`${step.key}_argued`] = Number(s.flags[`${step.key}_argued`] ?? 0) + 1;
      this.host.notify(s.id, "You don't agree. Talk it through and decide again.", 'warn');
      this.host.dirty(s.id);
    }
  }

  /** Who has watched each co-op scene (both must, MISSIONS.md §4). Not persisted: a restart replays it. */
  private sceneSeen = new Map<string, Set<string>>();

  private sceneWatched(pid: string, q: QuestDef, sceneId: string) {
    if (q.who !== 'both' || q.roles) return true;
    const key = `${q.id}:${sceneId}`;
    const seen = this.sceneSeen.get(key) ?? new Set<string>();
    seen.add(pid);
    this.sceneSeen.set(key, seen);
    if (seen.size < 2) {
      this.host.notify(pid, 'Waiting for your partner to see it too.', 'quest');
      return false;
    }
    this.sceneSeen.delete(key);
    return true;
  }

  /**
   * Chase and follow/escort play out on the client (the NPC is client-side), so the server checks what
   * it can (E9): enough time has passed and the player is where the step says. Failure restarts the step.
   */
  private checkPursuit(pid: string, step: Extract<StepDef, { k: 'chase' | 'follow' | 'escort' }>, prog: { stepAt?: number }, ok: boolean) {
    const s = this.host.players[pid];
    if (!ok) {
      prog.stepAt = Date.now();
      this.host.notify(pid, step.k === 'chase' ? 'They got away. Try again.' : 'You lost them. Try again.', 'warn');
      this.host.dirty(pid);
      return false;
    }
    const elapsed = (Date.now() - (prog.stepAt ?? Date.now())) / 1000;
    const near = (id: string, r: number) => {
      const p = this.places.get(id);
      return !!p && Math.hypot(s.position[0] - p.x, s.position[2] - p.z) <= r;
    };
    if (step.k === 'chase') return elapsed >= 4 && near(step.place, 400);
    const a = this.places.get(step.from), b = this.places.get(step.place);
    const minSecs = a && b ? (Math.hypot(a.x - b.x, a.z - b.z) / 3) * 0.6 : 5;
    return elapsed >= minSecs && near(step.place, 30);
  }

  /** Puts a text script's messages into the player's phone thread, with its replies on offer. */
  private deliverText(s: PlayerSave, scriptId: string) {
    const sc = TEXTS[scriptId];
    if (!sc) return;
    const th = (s.threads[sc.from] ??= { name: sc.name, msgs: [], unread: 0 });
    th.name = sc.name;
    const gm = Math.round(this.host.gameMinutes());
    for (const t of sc.lines) th.msgs.push({ me: false, t, gm });
    if (th.msgs.length > 60) th.msgs.splice(0, th.msgs.length - 60);
    th.pending = sc.id;
    th.unread += sc.lines.length;
    this.host.notify(s.id, `💬 ${sc.name}: ${sc.lines[0]}`, 'quest');
    this.host.dirty(s.id);
  }

  /** A reply picked from the offered ones: only that reply's declared flags are set (E9). */
  private textReply(s: PlayerSave, thread: string, reply: number): Result {
    const th = s.threads[thread];
    const sc = th?.pending ? TEXTS[th.pending] : undefined;
    const r = sc?.replies[Math.floor(reply)];
    if (!th || !sc || !r) return fail('Nothing to reply to.');
    th.msgs.push({ me: true, t: r.t, gm: Math.round(this.host.gameMinutes()) });
    th.pending = undefined;
    th.unread = 0;
    for (const [k, v] of Object.entries(r.set ?? {})) s.flags[k] = v;
    this.questEvent(s.id, 'text', sc.id);
    return OK;
  }

  /** Something happened (bought/ate/cooked/worked/talked...). Advance any step waiting for it. */
  questEvent(pid: string, kind: string, value: string) {
    for (const { q, step: outer, prog } of this.active(pid)) {
      if (!this.storyOpen(q, pid)) continue;
      // A timed step completes through its inner step (if still within the time limit).
      const step = outer.k === 'timed' ? outer.inner : outer;
      if (outer.k === 'timed' && Date.now() - (prog.stepAt ?? 0) > outer.seconds * 1000) continue;
      let hit = false;
      switch (step.k) {
        case 'buy': hit = kind === 'buy' && step.item === value; break;
        case 'consume': hit = kind === 'consume' && (!step.item || step.item === value); break;
        case 'cook': hit = kind === 'cook' && (!step.recipe || step.recipe === value); break;
        case 'sleep': hit = kind === 'sleep'; break;
        case 'take_job': hit = kind === 'take_job' && (!step.job || step.job === value); break;
        case 'job':
          if (kind === 'job' && (!step.job || step.job === value)) {
            prog.count = (prog.count ?? 0) + 1;
            hit = prog.count >= step.tasks;
            this.host.dirty(pid);
          }
          break;
        case 'app': hit = kind === 'app' && step.app === value; break;
        case 'goto': hit = kind === 'goto' && step.place === value; break;
        case 'ride_train': hit = kind === 'ride_train' && (!step.to || step.to === value); break;
        case 'talk': hit = kind === 'talk' && step.dialogue === value; break;
        case 'call': hit = kind === 'talk' && step.dialogue === value; break;
        case 'bail_paid': hit = kind === 'bail_paid' && (!step.who || step.who === value); break;
        case 'visit': hit = kind === 'visit'; break;
        case 'choose': hit = kind === 'talk' && step.dialogue === value; break;
        case 'agree':
          if (kind === 'talk' && step.dialogue === value) this.resolveAgree(pid, q, step);
          break;
        case 'text': hit = kind === 'text' && step.script === value; break;
        case 'scene':
          if (kind === 'scene' && step.id === value) hit = this.sceneWatched(pid, q, step.id);
          break;
        case 'chase':
        case 'follow':
        case 'escort':
          if (kind === (step.k === 'escort' ? 'follow' : step.k)) hit = this.checkPursuit(pid, step, prog, value === 'ok');
          break;
      }
      if (hit) this.advance(pid, q);
    }
  }

  private story(s: PlayerSave, ev: StoryEvent): Result {
    if (ev.k === 'talk') {
      // The client reports what its choices produced; keep only what this dialogue can actually grant
      // (a modified client can't claim money, flags or NPC trust a conversation doesn't offer).
      const fx = dialogueEffects(ev.dialogue);
      const money = Math.round(ev.money ?? 0);
      if (!fx.money.has(money)) return fail('That conversation does not involve that money.');
      ev = {
        ...ev,
        choices: Object.fromEntries(Object.entries(ev.choices ?? {}).filter(([k, v]) => fx.flags.get(k)?.has(v))),
        mem: (ev.mem ?? []).filter((m) => fx.mem.has(JSON.stringify(m))).slice(0, 8),
      };
      // Choices set flags; a negative amount is something the player paid during the conversation.
      if (money < 0 && !this.pay(s, -money, `Paid · ${NPC_BY_ID[ev.npc]?.name ?? ev.npc}`)) return fail('Not enough money');
      if (money < 0) this.host.emit?.({ k: 'paid', who: s.id, to: ev.npc, amount: -money });
      if (money > 0) this.earn(s, Math.min(money, 5000), NPC_BY_ID[ev.npc]?.name ?? 'Gift', 'cash');
      for (const [k, v] of Object.entries(ev.choices ?? {})) {
        if (typeof v === 'number' && typeof s.flags[k] === 'number') s.flags[k] = (s.flags[k] as number) + v;
        else s.flags[k] = v as FlagValue;
      }
      if (ev.dialogue === 'chotu_intro' && s.flags.chotu_chai) this.give(s, 'cutting_chai', 1);
      // Kaka hands over the key during the conversation; rent is due by Day 10.
      if (ev.dialogue === 'kaka_room' && !s.flags.has_home) {
        s.flags.has_home = true;
        s.rentDueDay ??= 10;
      }
      this.host.emit?.({ k: 'talked', who: s.id, npc: ev.npc, dialogue: ev.dialogue, choices: ev.choices ?? {}, mem: ev.mem });
      this.questEvent(s.id, 'talk', ev.dialogue);
    } else if (ev.k === 'app') this.questEvent(s.id, 'app', ev.app);
    else if (ev.k === 'goto') this.questEvent(s.id, 'goto', ev.place);
    else if (ev.k === 'scene') this.questEvent(s.id, 'scene', String(ev.id));
    else if (ev.k === 'chase' || ev.k === 'follow') this.questEvent(s.id, ev.k, ev.ok ? 'ok' : 'fail');
    else if (ev.k === 'ride_train') {
      s.stats.train_rides = (s.stats.train_rides ?? 0) + 1;
      this.questEvent(s.id, 'ride_train', ev.to);
    }
    return OK;
  }

  /** Steps that complete on their own: money targets, time windows, flags, togetherness. */
  private checkAuto(pid: string) {
    const s = this.host.players[pid];
    const t = toGameTime(this.host.gameMinutes());
    for (const { q, step: outer, prog } of this.active(pid)) {
      if (!this.storyOpen(q, pid)) continue;
      // Timed steps: too slow restarts the clock (any step that can fail is retryable, MISSIONS.md).
      if (outer.k === 'timed' && Date.now() - (prog.stepAt ?? Date.now()) > outer.seconds * 1000) {
        prog.stepAt = Date.now();
        this.host.notify(pid, 'Too slow! Try again.', 'warn');
        this.host.dirty(pid);
        continue;
      }
      const step = outer.k === 'timed' ? outer.inner : outer;
      let hit = false;
      switch (step.k) {
        case 'money': hit = s.money + s.bank >= step.amount; break;
        case 'stage': hit = stageIndex(this.host.shared().stage) >= stageIndex(step.stage); break;
        case 'rep': hit = (s.rep?.factions[step.faction] ?? 0) >= step.min; break;
        case 'own':
          // A flat counts whether rented or bought, yours or joint (PHASE5 5C). Nothing ever set the old
          // `own_flat` flag, so this step could not complete.
          hit = step.what === 'vehicle' ? s.vehicles.length > 0
            : step.what === 'flat' ? (s.homes?.length ?? 0) + (this.host.shared().homes?.length ?? 0) > 0
            : !!s.flags.own_business;
          break;
        case 'deliver': {
          const place = this.places.get(step.place);
          if (place && Math.hypot(s.position[0] - place.x, s.position[2] - place.z) <= (step.radius ?? 8) && this.take(s, step.item, 1)) hit = true;
          break;
        }
        case 'text': {
          const sc = TEXTS[step.script];
          if (sc?.timeout && this.host.gameMinutes() - (prog.stepGm ?? this.host.gameMinutes()) >= sc.timeout) {
            if (sc.timeoutFlag) s.flags[sc.timeoutFlag] = true;
            const th = s.threads[sc.from];
            if (th) {
              th.pending = undefined;
              th.msgs.push({ me: true, t: '(no reply)', gm: Math.round(this.host.gameMinutes()) });
            }
            hit = true;
          }
          break;
        }
        case 'flag': hit = !!s.flags[step.flag]; break;
        case 'in_jail': hit = !!s.crime.jail; break;
        case 'take_job': hit = !!s.job.id && (!step.job || s.job.id === step.job); break;
        case 'wait':
          hit = (!step.day || t.day >= step.day) && (!step.hour || (t.hour >= step.hour[0] && t.hour < step.hour[1]));
          break;
        case 'together': {
          const other = this.host.players[this.host.partnerOf(pid)];
          const place = this.places.get(step.place);
          if (place && other && this.host.online(other.id)) {
            const r = step.radius ?? 8;
            const near = (p: number[]) => Math.hypot(p[0] - place.x, p[2] - place.z) < r && Math.abs(p[1] - (place.y ?? 0)) < 4;
            hit = near(s.position) && near(other.position);
          }
          break;
        }
      }
      if (hit) {
        this.advance(pid, q);
        return; // advance() re-runs refresh/checks
      }
    }
  }

  // ------------------------------------------------------------------ time
  /** Called once per real second with the game minutes elapsed. */
  tick(pid: string, gameMinutes: number) {
    const s = this.host.players[pid];
    if (!s) return;
    const prevEnergy = s.needs.energy;
    tickNeeds(s.needs, gameMinutes / 60, s.sleeping);
    if (s.sleeping && s.needs.energy >= 100 && prevEnergy < 100) this.host.notify(pid, 'You feel fully rested.', 'info');
    // Rent reminders
    if (s.rentDueDay != null && this.day > s.rentDueDay && !s.flags.rent_late) {
      s.flags.rent_late = true;
      this.host.notify(pid, 'Rent is overdue! Ramu Kaka is disappointed.', 'warn');
      s.needs.mood = Math.max(0, s.needs.mood - 15);
    }
    // Collapse from exhaustion or hunger
    if (s.needs.health <= 0) {
      const hosp = this.places.get('hospital');
      const bill = Math.min(HOSPITAL_BILL, s.money + s.bank);
      if (bill > 0) this.pay(s, bill, 'Hospital bill');
      s.needs = { hunger: 60, energy: 70, hygiene: 50, mood: 25, health: 60 };
      s.sleeping = false;
      // Collapsing in jail means the jail clinic, not a walk out to hospital.
      if (hosp && !s.crime.jail) this.host.teleport(pid, [hosp.x, 1, hosp.z]);
      this.host.notify(pid, `You collapsed and woke up in hospital. Bill: ₹${bill}. Eat and sleep properly!`, 'warn');
    }
    this.checkAuto(pid);
    this.refreshQuests(pid);
    this.host.dirty(pid);
  }
}
