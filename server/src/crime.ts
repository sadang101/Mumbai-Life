import {
  CRIMES, DETECTION_MIN, FENCE_RATE, HAWALA_CUT, JAIL_ORIGIN, JAIL_SPOTS, JAIL_WAGE, LEGAL_AID_FEE, PICKPOCKET_CASH, PICKPOCKET_PHONE_CHANCE,
  QUEST_BY_ID, SHOP_STOCK, ITEMS, SMUGGLING_MINUTES, SMUGGLING_PAY, STOLEN_VALUES, STORY_BAIL, VISITOR_PASS, WANTED_DECAY_MIN, BRIBE_PER_STAR, RAID_WARNING_SECONDS, HIGH_STAR_DECAY_FACTOR,
  NPCS, attemptChance, fightChance, fineFor, inChawlRoom, inFlat, inJailArea, isVisitingHours, jailSlot, toGameTime,
  type ActionReq, type CrimeKind, type JailTerm, type PlayerSave,
} from '@ml/shared';
import type { GameEvent } from './events.ts';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const fail = (msg: string): Result => ({ ok: false, msg });
/** Seconds between crime attempts / fights (no spamming the dice). */
const ATTEMPT_GAP_MS = 4000;
const LOCKUP_MIN = 120;
const NAME = (id: string) => (id === 'sarang' ? 'Sarang' : 'Anna');

/**
 * Crime, wanted level, arrests, court, bail and Arthur Road jail (CRIME_JAIL.md). Server-authoritative:
 * the client sends attempts with mini-game quality and what it saw; every outcome, payout and penalty
 * is rolled here from server-owned tables (PRINCIPLES.md E9).
 */
export class CrimeModule implements ServerModule {
  private lastAttempt = new Map<string, number>();
  private lastDay = new Map<string, number>();

  constructor(private host: ModuleHost) {}

  private get now() {
    return this.host.gameMinutes();
  }

  private get today() {
    return toGameTime(this.now).day;
  }

  private near(s: PlayerSave, place: string, r: number) {
    const p = this.host.places.get(place);
    return !!p && Math.hypot(s.position[0] - p.x, s.position[2] - p.z) <= r;
  }

  private hood(s: PlayerSave) {
    return this.host.places.hoodAt(s.position[0], s.position[2]);
  }

  private policeRep(s: PlayerSave) {
    const h = this.hood(s);
    return h ? s.rep.hoods[h]?.police ?? 0 : 0;
  }

  private jailPos(spot: keyof typeof JAIL_SPOTS): [number, number, number] {
    const p = JAIL_SPOTS[spot];
    return [JAIL_ORIGIN.x + p.x, JAIL_ORIGIN.y + 0.2, JAIL_ORIGIN.z + p.z];
  }

  // ---------------------------------------------------------------- state broadcast
  private sendPolice(s: PlayerSave, state?: 'clear' | 'search' | 'chase' | 'arrest' | 'raid') {
    const w = s.crime.wanted;
    this.host.broadcast({ t: 'police', who: s.id, wanted: w, state: state ?? (w === 0 ? 'clear' : w >= 2 ? 'chase' : 'search') });
  }

  private sendJail(s: PlayerSave) {
    this.host.broadcast({ t: 'jail', who: s.id, state: s.crime.jail });
  }

  joined(id: string) {
    // The joiner learns both players' stars and jail state.
    for (const s of Object.values(this.host.players)) {
      this.host.send(id, { t: 'police', who: s.id, wanted: s.crime.wanted, state: s.crime.wanted ? 'search' : 'clear' });
      this.host.send(id, { t: 'jail', who: s.id, state: s.crime.jail });
    }
    // Someone who logged out in jail wakes up in jail.
    const s = this.host.players[id];
    const j = s?.crime.jail;
    if (j && !inJailArea(s.position[0], s.position[2])) this.host.teleport(id, this.jailPos(j.where === 'lockup' ? 'lockup' : 'barrack'));
  }

  // ---------------------------------------------------------------- wanted
  /** A crime was noticed: stars rise (one more where police rep is very low), the city remembers. */
  private raiseWanted(s: PlayerSave, kind: CrimeKind) {
    const def = CRIMES[kind];
    const stars = Math.min(5, def.wanted + (this.policeRep(s) < -40 ? 1 : 0));
    const hood = this.hood(s);
    if (stars > s.crime.wanted) s.crime.wanted = stars;
    s.crime.wantedAt = s.crime.seenAt = this.now;
    s.crime.record.unshift({ at: Math.round(this.now), crime: kind, outcome: 'seen' });
    if (s.crime.record.length > 30) s.crime.record.length = 30;
    this.host.emit({ k: 'crime', who: s.id, crime: kind, place: { x: s.position[0], z: s.position[2] }, witnesses: this.namedWitnesses(s), hood, seen: true });
    this.sendPolice(s);
  }

  /** Story NPCs whose current spot is within 30 m: they saw it, and the city's memory takes over. */
  private namedWitnesses(s: PlayerSave) {
    const hour = toGameTime(this.now).hour;
    const out: string[] = [];
    for (const def of NPCS) {
      const w = def.where.find((e) => !e.hours || (hour >= e.hours[0] && hour < e.hours[1]));
      const p = w && this.host.places.get(w.place);
      if (p && Math.hypot(p.x - s.position[0], p.z - s.position[2]) < 30) out.push(def.id);
    }
    return out;
  }

  /** Server-side detection: a floor per crime kind and neighbourhood; client reports can only raise it. */
  private detected(s: PlayerSave, kind: CrimeKind, policeNear?: boolean, witnesses?: number, failed = false) {
    let p = (DETECTION_MIN[kind] ?? 0.1) + (this.policeRep(s) < -20 ? 0.1 : 0);
    if (policeNear) p = Math.max(p, 0.9);
    p = Math.max(p, Math.min(0.85, Math.max(0, Math.floor(witnesses ?? 0)) * 0.08));
    if (failed) p = Math.min(0.97, p + 0.4);
    return Math.random() < p;
  }

  private gate(s: PlayerSave) {
    if (s.crime.jail) return fail("You're locked up.");
    const now = Date.now();
    if (now - (this.lastAttempt.get(s.id) ?? 0) < ATTEMPT_GAP_MS) return fail('Too soon. People are watching.');
    this.lastAttempt.set(s.id, now);
    return null;
  }

  /** Another system reports a crime it detected itself (dine and dash). */
  commit(s: PlayerSave, kind: CrimeKind) {
    this.raiseWanted(s, kind);
    this.host.dirty(s.id);
  }

  // ---------------------------------------------------------------- arrest and release
  arrest(s: PlayerSave, kind: CrimeKind, story = false) {
    if (s.crime.jail) return;
    this.raids.delete(s.id);
    const before = s.crime.wanted;
    // A raid takes the black money in the house (decided here from the save, once: the jail check above stops a repeat).
    const seized = kind === 'raid' ? Math.max(0, Math.floor(s.crime.dirty)) : 0;
    if (seized > 0) {
      s.stats.raid_seized = (s.stats.raid_seized ?? 0) + seized;
      this.host.notify(s.id, `The police found ₹${seized.toLocaleString('en-IN')} of black money and took it.`, 'warn');
    }
    // Cash and dirty money on you are seized; the bank is safe.
    if (s.money > 0) this.host.txn(s, 'Seized by police', -s.money, 'cash');
    s.money = 0;
    s.crime.dirty = 0;
    s.crime.stolen = {};
    s.crime.job = null;
    s.crime.wanted = 0;
    s.sleeping = false;
    s.flags.riding = false;
    s.crime.record.unshift({ at: Math.round(this.now), crime: kind, outcome: story ? 'arrested (framed)' : 'arrested' });
    const sev = CRIMES[kind]?.severity ?? 1;
    const base: JailTerm = {
      since: Math.round(this.now), until: null, story, bail: null, goodDays: 0, wages: 0, where: 'arthur_road', reason: kind,
      workedDay: 0, incidentDay: 0, lawyer: false, hearing: false, fine: 0, length: 0, countDay: 0, visiting: false,
    };
    if (story) {
      s.crime.jail = { ...base, bail: STORY_BAIL };
      this.host.teleport(s.id, this.jailPos('barrack'));
    } else if (before <= 2 && sev <= 2) {
      // Petty: a fine and two hours in the lock-up.
      const fine = Math.min(fineFor(kind, before), s.bank);
      if (fine > 0) {
        s.bank -= fine;
        this.host.txn(s, `Fine: ${CRIMES[kind].name}`, -fine, 'bank');
        this.host.emit({ k: 'paid', who: s.id, to: 'police', amount: fine });
      }
      s.crime.jail = { ...base, where: 'lockup', until: Math.round(this.now) + LOCKUP_MIN, fine, length: LOCKUP_MIN };
      this.host.teleport(s.id, this.jailPos('lockup'));
    } else {
      // Serious: Arthur Road, sentence decided at the hearing.
      s.crime.jail = { ...base, hearing: true };
      this.host.teleport(s.id, this.jailPos('barrack'));
    }
    this.host.emit({ k: 'arrested', who: s.id });
    this.sendPolice(s, 'arrest');
    this.sendJail(s);
    const partner = this.host.partnerOf(s.id);
    this.host.notify(partner, `📞 ${NAME(s.id)} has been arrested${story ? ' and taken to Arthur Road Jail' : ''}.`, 'warn');
    this.host.notify(s.id, story ? 'You have been arrested. Arthur Road Jail.' : s.crime.jail.where === 'lockup' ? `Arrested. Fine ₹${s.crime.jail.fine}; two hours in the lock-up.` : 'Arrested. You will face a hearing.', 'warn');
    this.host.dirty(s.id);
  }

  release(s: PlayerSave, why: string) {
    const j = s.crime.jail;
    if (!j) return;
    s.crime.jail = null;
    if (j.wages > 0) {
      s.bank += j.wages;
      this.host.txn(s, 'Jail workshop wages', j.wages, 'bank');
    }
    if (j.where === 'lockup') {
      const ps = this.host.places.nearestPoliceStation(s.position[0], s.position[2]);
      const gate = this.host.places.get('jail_gate');
      const at = ps ?? gate;
      if (at) this.host.teleport(s.id, [at.x, 1, at.z]);
    } else {
      const gate = this.host.places.get('jail_gate');
      if (gate) this.host.teleport(s.id, [gate.x, 1, gate.z]);
    }
    this.host.emit({ k: 'released', who: s.id });
    this.sendJail(s);
    this.host.notify(s.id, `Released (${why}).${j.wages ? ` Workshop wages ₹${j.wages} paid into your account.` : ''}`, 'quest');
    this.host.notify(this.host.partnerOf(s.id), `${NAME(s.id)} is out of jail.`, 'quest');
    this.host.dirty(s.id);
  }

  // ---------------------------------------------------------------- raid
  /** Real-time start of each home raid warning, by player. */
  private raids = new Map<string, number>();

  /** At five stars inside your own home: a knock, a 20-second warning, then arrest at the door. */
  private raidCheck(s: PlayerSave) {
    const c = s.crime;
    // Only a home counts: your chawl room or a flat. (Any interior used to: walking into the mall or a
    // restaurant at five stars started a "home raid".)
    const home = inChawlRoom(s.position[0], s.position[2]) || inFlat(s.position[0], s.position[2]);
    const on = c.wanted >= 5 && !c.jail && home;
    const started = this.raids.get(s.id);
    if (!on) {
      if (started != null) {
        this.raids.delete(s.id);
        this.sendPolice(s);
        this.host.notify(s.id, 'The constables at the door give up and leave.', 'info');
      }
      return;
    }
    if (started == null) {
      this.raids.set(s.id, Date.now());
      this.sendPolice(s, 'raid');
      this.host.notify(s.id, `🚨 Police! Open the door! You have ${RAID_WARNING_SECONDS} seconds.`, 'warn');
      return;
    }
    if (Date.now() - started >= RAID_WARNING_SECONDS * 1000) {
      this.arrest(s, 'raid');
      this.host.dirty(s.id);
    }
  }

  // ---------------------------------------------------------------- tick
  tick(dGame: number) {
    if (dGame <= 0) return;
    const now = this.now;
    for (const id of this.host.onlineIds()) {
      const s = this.host.players[id];
      const c = s.crime;
      // Stars fade out of police sight (faster at home). 4★ and 5★ fade too, but twice as slowly: there is always a way out that isn't jail.
      if (c.wanted > 0) {
        const atHome = s.position[0] > 50000 && !inJailArea(s.position[0], s.position[2]);
        const every = (atHome ? WANTED_DECAY_MIN / 2 : WANTED_DECAY_MIN) * (c.wanted >= 4 ? HIGH_STAR_DECAY_FACTOR : 1);
        if (now - Math.max(c.seenAt, c.wantedAt) >= every) {
          c.wanted--;
          c.wantedAt = now;
          this.sendPolice(s);
          if (!c.wanted) this.host.notify(id, 'The police have lost interest in you.', 'info');
          this.host.dirty(id);
        }
      }
      this.raidCheck(s);
      const j = c.jail;
      if (!j) continue;
      // The jail feeds you at breakfast, lunch and dinner (plain, but enough).
      const slot = jailSlot(toGameTime(now).hour, toGameTime(now).minute).id;
      if ((slot === 'breakfast' || slot === 'lunch' || slot === 'dinner' || j.where === 'lockup') && s.needs.hunger < 45) s.needs.hunger = 45;
      if (j.until != null && now >= j.until) {
        this.release(s, j.where === 'lockup' ? 'lock-up time done' : 'sentence served');
        continue;
      }
      // Good behaviour: a day with the roll call attended and no incident takes a day off (max 30%).
      const day = this.today;
      const last = this.lastDay.get(id) ?? day;
      if (day !== last && j.where === 'arthur_road' && !j.hearing) {
        const y = day - 1;
        // Up to a day off per good day, never more than 30% of the sentence in total.
        const off = Math.min(1440, Math.floor(j.length * 0.3 - (j.cut ?? 0)));
        if (j.countDay === y && j.incidentDay !== y && j.until != null && off > 0) {
          j.goodDays++;
          j.cut = (j.cut ?? 0) + off;
          j.until -= off;
          this.host.notify(id, `Good behaviour: ${off >= 1440 ? 'a day' : `${Math.round(off / 60)} hours`} off your sentence.`, 'info');
          this.sendJail(s);
        }
      }
      this.lastDay.set(id, day);
    }
  }

  // ---------------------------------------------------------------- story hooks
  on(e: GameEvent) {
    if (e.k !== 'story') return;
    const q = QUEST_BY_ID[e.quest];
    const c = q?.reward?.crime;
    if (!q || !c || e.step < q.steps.length) return;
    const s = this.host.players[e.who];
    if (!s) return;
    if (c.dirty) s.crime.dirty += c.dirty;
    if (c.wanted != null) {
      s.crime.wanted = Math.max(0, Math.min(5, c.wanted));
      s.crime.wantedAt = s.crime.seenAt = this.now;
      this.sendPolice(s);
    }
    if (c.arrest) this.arrest(s, c.arrest, !!c.story);
    if (c.release) this.release(s, 'the court let you go');
    this.host.dirty(s.id);
  }

  // ---------------------------------------------------------------- actions
  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    switch (a.k) {
      case 'crime': return this.attempt(s, a.kind, a.quality, a.target, a.policeNear, a.witnesses);
      case 'fight': return this.fight(s, a.quality, a.started, a.policeNear, a.witnesses);
      case 'police': return this.police(s, a.ev);
      case 'bribe': return this.bribe(s);
      case 'pay_fine': return fail('Fines are charged when you are booked.');
      case 'bail': return this.bail(s, a.who, a.from);
      case 'hire_lawyer': return this.lawyer(s, a.from);
      case 'plead': return this.plead(s, a.plea);
      case 'launder': return this.launder(s, a.amount, a.via);
      case 'jail_task': return this.jailTask(s, a.quality);
      case 'jail_count': return this.jailCount(s);
      case 'visit': return this.visit(s, a.op);
      case 'shady': return this.shady(s, a.op, a.kind);
      case 'fence': return this.fence(s);
    }
    return undefined;
  }

  private attempt(s: PlayerSave, kind: 'pickpocket' | 'shoplift', quality: number, target?: string, policeNear?: boolean, witnesses?: number): Result {
    if (kind !== 'pickpocket' && kind !== 'shoplift') return fail('Unknown crime');
    const g = this.gate(s);
    if (g) return g;
    let shopId: string | undefined;
    if (kind === 'shoplift') {
      const shop = target ? this.host.places.shops.get(target) : undefined;
      if (!shop || Math.hypot(shop.x - s.position[0], shop.z - s.position[2]) > 8) return fail('There is no counter here.');
      shopId = shop.id;
    }
    const ok = Math.random() < attemptChance(kind, Number(quality) || 0);
    const seen = this.detected(s, kind, policeNear, witnesses, !ok);
    let msg: string;
    if (ok) {
      if (kind === 'pickpocket') {
        const cash = Math.round(PICKPOCKET_CASH[0] + Math.random() * (PICKPOCKET_CASH[1] - PICKPOCKET_CASH[0]));
        s.money += cash;
        this.host.txn(s, 'Picked a pocket', cash, 'cash');
        msg = `You lifted ₹${cash}.`;
        if (Math.random() < PICKPOCKET_PHONE_CHANCE) {
          s.crime.stolen.stolen_phone = (s.crime.stolen.stolen_phone ?? 0) + 1;
          msg += ' And a phone (the pawn shop near Crawford Market buys those).';
        }
      } else {
        const stock = (SHOP_STOCK[this.host.places.shops.get(shopId!)!.kind] ?? []).filter((i) => (ITEMS[i]?.price ?? 0) > 0 && ITEMS[i].price <= 300);
        const item = stock[Math.floor(Math.random() * stock.length)];
        if (!item) return fail('Nothing small enough to pocket.');
        s.inventory[item] = (s.inventory[item] ?? 0) + 1;
        msg = `You pocketed ${ITEMS[item].icon} ${ITEMS[item].name}.`;
      }
    } else msg = kind === 'pickpocket' ? 'They felt your hand. "Chor! Chor!"' : 'The shopkeeper saw you!';
    s.stats[`crime_${kind}`] = (s.stats[`crime_${kind}`] ?? 0) + 1;
    if (seen) {
      this.raiseWanted(s, kind);
      msg += ' Someone saw you.';
    }
    return { ok: true, msg };
  }

  private fight(s: PlayerSave, quality: number, started: boolean, policeNear?: boolean, witnesses?: number): Result {
    const g = this.gate(s);
    if (g && !s.crime.jail) return g;
    const win = Math.random() < fightChance(Number(quality) || 0, s.skills.fitness ?? 10, s.needs.energy);
    s.needs.energy = Math.max(0, s.needs.energy - 8);
    let msg: string;
    if (win) {
      s.needs.mood = Math.min(100, s.needs.mood + 4);
      s.skills.fitness = Math.min(100, (s.skills.fitness ?? 10) + 1);
      msg = 'You won the fight.';
    } else {
      s.needs.health = Math.max(5, s.needs.health - 20);
      msg = 'You lost the fight.';
      if (s.money > 0 && Math.random() < 0.3) {
        const lost = Math.round(s.money * (0.2 + Math.random() * 0.4));
        s.money -= lost;
        this.host.txn(s, 'Robbed in a fight', -lost, 'cash');
        msg += ` They took ₹${lost}.`;
      }
    }
    const j = s.crime.jail;
    if (j) {
      // In jail a fight is an incident: no good-behaviour day, and a day added.
      j.incidentDay = this.today;
      if (j.until != null) j.until += 1440;
      this.sendJail(s);
      return { ok: true, msg: msg + ' The guards add a day to your sentence.' };
    }
    if (started && this.detected(s, 'assault', policeNear, witnesses)) {
      this.raiseWanted(s, 'assault');
      msg += ' The police are on their way.';
    }
    return { ok: true, msg };
  }

  private police(s: PlayerSave, ev: 'contact' | 'seen' | 'escaped'): Result {
    const c = s.crime;
    if (ev === 'seen' && c.wanted > 0) c.seenAt = this.now;
    // Being caught only ever hurts the reporter, so the client's "contact" is enough.
    if (ev === 'contact' && c.wanted > 0 && !c.jail && !s.flags.riding) {
      this.arrest(s, c.record[0]?.crime ?? 'resisting');
      return { ok: true };
    }
    return { ok: true };
  }

  private bribe(s: PlayerSave): Result {
    const c = s.crime;
    if (c.wanted < 1 || c.wanted > 2) return fail(c.wanted ? 'Too hot for a bribe.' : 'Nobody is after you.');
    if (this.policeRep(s) <= -30) return fail('This constable knows you. He won\'t take it.');
    const amount = BRIBE_PER_STAR * c.wanted;
    // Black money first, then your own.
    const fromDirty = Math.min(c.dirty, amount);
    if (fromDirty < amount && !this.host.pay(s, amount - fromDirty, 'Chai-paani for the constable')) return fail(`You need ₹${amount}.`);
    c.dirty -= fromDirty;
    c.wanted = 0;
    this.sendPolice(s);
    this.host.emit({ k: 'paid', who: s.id, to: 'police', amount });
    this.host.emit({ k: 'crime', who: s.id, crime: 'bribery', place: { x: s.position[0], z: s.position[2] }, witnesses: [], hood: this.hood(s), seen: false });
    return { ok: true, msg: `₹${amount} changed hands. "I didn't see anything."` };
  }

  private debit(s: PlayerSave, from: 'bank' | 'joint', amount: number, text: string) {
    if (from === 'joint') {
      const sh = this.host.shared();
      if (sh.joint < amount) return false;
      sh.joint -= amount;
      this.host.jointTxn(s.id, text, -amount);
      this.host.sharedChanged(['joint', 'jointTxns']);
      return true;
    }
    if (s.bank < amount) return false;
    s.bank -= amount;
    this.host.txn(s, text, -amount, 'bank');
    return true;
  }

  private bail(payer: PlayerSave, who: string, from: 'bank' | 'joint'): Result {
    const t = this.host.players[who];
    const j = t?.crime.jail;
    if (!t || !j) return fail('Nobody to bail out.');
    if (j.hearing) return fail('Bail is set at the hearing first.');
    if (j.bail == null) return fail('No bail for this.');
    if (j.story && t.flags.bail_allowed !== true) return fail("The court hasn't granted bail yet.");
    if (!this.debit(payer, from, j.bail, `Bail for ${NAME(who)}`)) return fail(`Bail is ₹${j.bail.toLocaleString('en-IN')}. Not enough ${from === 'joint' ? 'in the joint account' : 'in your account'}.`);
    this.host.emit({ k: 'paid', who: payer.id, to: 'court', amount: j.bail });
    this.release(t, payer.id === who ? 'bail paid' : `${NAME(payer.id)} paid your bail`);
    this.host.questEvent(payer.id, 'bail_paid', who);
    if (payer.id !== who) this.host.questEvent(who, 'bail_paid', who);
    this.host.dirty(payer.id);
    return { ok: true, msg: `Bail paid. ${NAME(who)} is free.` };
  }

  private lawyer(s: PlayerSave, from: 'bank' | 'joint'): Result {
    // The prisoner or the partner can hire legal aid before the hearing.
    const t = s.crime.jail ? s : this.host.players[this.host.partnerOf(s.id)];
    const j = t.crime.jail;
    if (!j?.hearing) return fail('No hearing coming up.');
    if (j.lawyer) return fail('A lawyer is already on the case.');
    if (!this.debit(s, from, LEGAL_AID_FEE, 'Legal aid lawyer')) return fail(`Legal aid costs ₹${LEGAL_AID_FEE}.`);
    j.lawyer = true;
    this.sendJail(t);
    return { ok: true, msg: 'A legal-aid lawyer will speak for you at the hearing.' };
  }

  private plead(s: PlayerSave, plea: 'guilty' | 'not_guilty'): Result {
    const j = s.crime.jail;
    if (!j?.hearing) return fail('No hearing now.');
    const sev = Math.max(1, CRIMES[j.reason]?.severity ?? 1);
    j.hearing = false;
    let days: number;
    let msg: string;
    if (plea === 'not_guilty') {
      if (Math.random() < (j.lawyer ? 0.5 : 0.2)) {
        this.release(s, 'acquitted');
        return { ok: true, msg: 'Not guilty! The case falls apart in court.' };
      }
      days = sev * 3 * (j.lawyer ? 0.6 : 1);
      msg = 'Found guilty.';
    } else {
      days = sev * (j.lawyer ? 0.7 : 1);
      msg = 'You pleaded guilty.';
    }
    days = Math.max(1, Math.round(days));
    j.until = Math.round(this.now) + days * 1440;
    j.length = days * 1440;
    j.bail = Math.min(200_000, Math.max(5000, 5000 * sev * (plea === 'guilty' ? 1 : 1.5)));
    this.sendJail(s);
    return { ok: true, msg: `${msg} ${days} day${days > 1 ? 's' : ''} in Arthur Road. Bail ₹${j.bail.toLocaleString('en-IN')}.` };
  }

  private launder(s: PlayerSave, amount: number, via: 'business' | 'hawala'): Result {
    if (via === 'business') return fail("You don't own a business yet.");
    if (!this.near(s, 'dongri_contact', 25)) return fail('The hawala man works out of a lane in Dongri.');
    amount = Math.floor(amount);
    if (!(amount >= 1000)) return fail('He doesn\'t bother with less than ₹1,000.');
    if (amount > s.crime.dirty) return fail("You don't have that much black money.");
    s.crime.dirty -= amount;
    const clean = Math.floor(amount * (1 - HAWALA_CUT));
    s.bank += clean;
    this.host.txn(s, 'Consulting fee (via Dongri)', clean, 'bank');
    s.crime.heat = Math.min(100, s.crime.heat + amount / 20000);
    // Hawala raids happen.
    if (Math.random() < 0.04) this.raiseWanted(s, 'laundering');
    return { ok: true, msg: `₹${amount.toLocaleString('en-IN')} in, ₹${clean.toLocaleString('en-IN')} clean in your bank (25% cut).` };
  }

  private jailTask(s: PlayerSave, quality: number): Result {
    const j = s.crime.jail;
    if (!j || j.where !== 'arthur_road') return fail('Not in jail.');
    const t = toGameTime(this.now);
    if (jailSlot(t.hour, t.minute).id !== 'work') return fail('The workshop is open 9 AM–1 PM.');
    if (j.workedDay === t.day) return fail('You have done your shift today.');
    j.workedDay = t.day;
    const pay = Math.round(JAIL_WAGE * (0.6 + 0.4 * Math.max(0, Math.min(1, Number(quality) || 0))));
    j.wages += pay;
    this.sendJail(s);
    return { ok: true, msg: `Shift done. ₹${pay} into your jail account (₹${j.wages} total, paid on release).` };
  }

  private jailCount(s: PlayerSave): Result {
    const j = s.crime.jail;
    if (!j || j.where !== 'arthur_road') return fail('Not in jail.');
    const t = toGameTime(this.now);
    if (jailSlot(t.hour, t.minute).id !== 'count') return fail('Roll call is at 6:00 AM and 5:00 PM.');
    const yard = this.jailPos('yard');
    if (Math.hypot(s.position[0] - yard[0], s.position[2] - yard[2]) > 14) return fail('Stand in the yard for the count.');
    j.countDay = t.day;
    this.sendJail(s);
    return { ok: true, msg: '"Present." Counted.' };
  }

  private visit(s: PlayerSave, op: 'start' | 'end'): Result {
    const pid = this.host.partnerOf(s.id);
    const p = this.host.players[pid];
    const j = p.crime.jail;
    if (op === 'end') {
      if (!j?.visiting) return fail('No visit going on.');
      j.visiting = false;
      const gate = this.host.places.get('jail_gate');
      const visitor = s.crime.jail ? p : s;
      const inmate = s.crime.jail ? s : p;
      if (gate) this.host.teleport(visitor.id, [gate.x, 1, gate.z]);
      this.host.teleport(inmate.id, this.jailPos('barrack'));
      this.sendJail(inmate);
      return { ok: true, msg: 'Visiting time is over.' };
    }
    if (s.crime.jail) return fail('You are the one inside.');
    if (!j || j.where !== 'arthur_road' || j.hearing) return fail(`${NAME(pid)} isn't in Arthur Road.`);
    if (!this.host.online(pid)) return fail(`${NAME(pid)} isn't available right now.`);
    if (!this.near(s, 'jail_gate', 20)) return fail('Visitors come to the jail gate.');
    if (!isVisitingHours(toGameTime(this.now).hour)) return fail('Visiting hours are 10–12 and 3–5.');
    if (!this.host.pay(s, VISITOR_PASS, 'Visitor pass · Arthur Road')) return fail(`A visitor pass is ₹${VISITOR_PASS}.`);
    j.visiting = true;
    this.host.teleport(s.id, this.jailPos('visitVisitor'));
    this.host.teleport(pid, this.jailPos('visitInmate'));
    this.host.questEvent(s.id, 'visit', pid);
    this.sendJail(p);
    this.host.notify(pid, `${NAME(s.id)} came to visit.`, 'quest');
    return { ok: true, msg: 'Visiting room. Press E at the glass to leave.' };
  }

  private shady(s: PlayerSave, op: 'take' | 'pick' | 'drop' | 'abandon', kind?: 'smuggling' | 'betting'): Result {
    const c = s.crime;
    if (c.jail) return fail("You're locked up.");
    if (op === 'abandon') {
      c.job = null;
      return { ok: true, msg: 'You dumped the package.' };
    }
    if (op === 'take') {
      if (kind === 'betting') return fail('The betting book opens later in the story.');
      if (c.job) return fail('Finish the job you have.');
      if (!this.near(s, 'bhau_office', 20)) return fail("Bhau's men give out work at his office.");
      c.job = { kind: 'smuggling', from: 'docks_pickup', to: 'dongri_contact', picked: false, pay: 0, until: Math.round(this.now) + SMUGGLING_MINUTES };
      return { ok: true, msg: 'Pick up a package at the docks and get it to Dongri. Two hours. Don\'t get stopped.' };
    }
    const job = c.job;
    if (!job) return fail('No job.');
    if (this.now > job.until) {
      c.job = null;
      return fail('Too slow. Bhau is not happy.');
    }
    if (op === 'pick') {
      if (job.picked) return fail('You already have it.');
      if (!this.near(s, job.from, 20)) return fail('The pickup is at the docks.');
      job.picked = true;
      if (this.detected(s, 'smuggling')) {
        c.job = null;
        this.raiseWanted(s, 'smuggling');
        return { ok: true, msg: 'Customs patrol! Run!' };
      }
      return { ok: true, msg: 'Package in hand. Now Dongri.' };
    }
    if (!job.picked) return fail('Pick it up first.');
    if (!this.near(s, job.to, 20)) return fail('The drop is in Dongri.');
    const left = (job.until - this.now) / SMUGGLING_MINUTES;
    const pay = Math.round(SMUGGLING_PAY[0] + (SMUGGLING_PAY[1] - SMUGGLING_PAY[0]) * Math.max(0, Math.min(1, left)));
    c.job = null;
    c.dirty += pay;
    if (this.detected(s, 'smuggling')) this.raiseWanted(s, 'smuggling');
    this.host.emit({ k: 'paid', who: 'bhau', to: s.id, amount: pay });
    return { ok: true, msg: `Delivered. ₹${pay.toLocaleString('en-IN')} in black money.` };
  }

  private fence(s: PlayerSave): Result {
    if (!this.near(s, 'pawn_shop', 20)) return fail('The fence works out of a pawn shop near Crawford Market.');
    let total = 0;
    for (const [k, n] of Object.entries(s.crime.stolen)) total += (STOLEN_VALUES[k]?.value ?? 0) * n * FENCE_RATE;
    if (!total) return fail('Nothing to sell.');
    total = Math.round(total);
    s.crime.stolen = {};
    s.crime.dirty += total;
    if (this.detected(s, 'fencing')) this.raiseWanted(s, 'fencing');
    return { ok: true, msg: `The fence pays ₹${total.toLocaleString('en-IN')}, no questions asked.` };
  }

  // ---------------------------------------------------------------- dev
  dev(id: string, cmd: string, a: string): boolean {
    const s = this.host.players[id];
    if (cmd === 'wanted') {
      s.crime.wanted = Math.max(0, Math.min(5, Number(a) || 0));
      s.crime.wantedAt = s.crime.seenAt = this.now;
      if (s.crime.wanted) s.crime.record.unshift({ at: Math.round(this.now), crime: 'pickpocket', outcome: 'dev' });
      this.sendPolice(s);
    } else if (cmd === 'dirty') s.crime.dirty += Number(a) || 0;
    else if (cmd === 'arrest') {
      // "/arrest smuggling" arrests at that crime's stars (3★+ goes to court); "/arrest framed" is the story arrest.
      const kind = (a as CrimeKind) in CRIMES ? (a as CrimeKind) : 'framed';
      s.crime.wanted = Math.max(s.crime.wanted, CRIMES[kind].wanted);
      this.arrest(s, kind, kind === 'framed');
    }
    else if (cmd === 'release') this.release(s, 'dev');
    else return false;
    this.host.dirty(id);
    return true;
  }
}
