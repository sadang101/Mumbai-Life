import {
  HAPPY_PER_DAY, HAPPY_PER_DAY_DOG_NO_WALK, HOME_MOOD_PER_HOUR, HUNGER_PER_DAY, HYGIENE_PER_DAY, MALL_BY_SHOP, MALL_ORIGIN, NEGLECT_DAYS, NEGLECT_LEVEL,
  PET_COOLDOWN, PET_DAY, PET_FOOD, PET_SPECS, STRAY_DAYS, STRAY_FOODS, VET_FEE, VET_INTERVAL_DAYS, WALK_MINUTES,
  streetSpot, cleanPetName, inChawlRoom, inFlat, inMall, newPet, toGameTime,
  type ActionReq, type Pet, type PetKind, type PlayerSave,
} from '@ml/shared';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const fail = (msg: string): Result => ({ ok: false, msg });
const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const clamp = (n: number) => Math.max(0, Math.min(100, n));
const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const NAME = (id: string) => (id === 'sarang' ? 'Sarang' : 'Anna');
const PAWS = 'mall_paws_claws';

/**
 * Pets (PETS.md): the stray you befriend, the shelter cat, the mall pet shop's breeds. The server owns the
 * needs model, prices, cooldowns, and walk checks; the client only animates the animals (E9).
 * Own pets live in PlayerSave.pets; pets you share live in SharedState.pets.
 */
export class PetsModule implements ServerModule {
  private walks = new Map<string, { last: [number, number]; dist: number }>();
  private moodHour = new Map<string, number>();
  private lastHour = -1;

  constructor(private host: ModuleHost) {}

  private get now() {
    return this.host.gameMinutes();
  }

  private get day() {
    return toGameTime(this.now).day;
  }

  // ----------------------------------------------------------------------------- lookup
  private sharedPets() {
    return (this.host.shared().pets ??= []);
  }

  allOf(s: PlayerSave): Pet[] {
    return [...s.pets, ...this.sharedPets()];
  }

  private find(s: PlayerSave, id: string) {
    const pet = this.allOf(s).find((p) => p.id === id);
    return pet && (pet.owner === s.id || pet.owner === 'both') ? pet : undefined;
  }

  private changed(pet: Pet, s?: PlayerSave) {
    if (pet.owner === 'both') this.host.sharedChanged(['pets']);
    else this.host.dirty(pet.owner);
    if (s) this.host.dirty(s.id);
  }

  // ----------------------------------------------------------------------------- places
  private strayPos() {
    return streetSpot(this.host.places.get('chawl_gate') ?? { x: 0, z: 0 }, 3.4, -5);
  }

  private shelterPos() {
    const st = this.host.places.stations.find((x) => x.n === 'Bandra') ?? this.host.places.stations[0];
    if (!st) return { x: 0, z: 0 };
    // Out of the rail corridor: the nearest street shop that is not right on the tracks.
    let best: { x: number; z: number } | undefined, bd = Infinity;
    for (const sh of this.host.places.shops.values()) {
      const d = dist(sh.x, sh.z, st.x, st.z);
      if (d > 60 && d < bd) {
        bd = d;
        best = sh;
      }
    }
    return best ? { x: best.x + 3, z: best.z + 3 } : { x: st.x + 30, z: st.z + 30 };
  }

  private vetPos() {
    const h = this.host.places.get('hospital') ?? { x: 0, z: 0 };
    return { x: h.x, z: h.z };
  }

  joined(id: string) {
    this.host.send(id, { t: 'pets', stray: this.strayPos(), shelter: this.shelterPos(), vet: this.vetPos() });
  }

  private inHomeRoom(s: PlayerSave) {
    return inFlat(s.position[0], s.position[2]) || inChawlRoom(s.position[0], s.position[2]);
  }

  private outdoors(s: PlayerSave) {
    return Math.abs(s.position[0]) < 40000 && Math.abs(s.position[2]) < 40000;
  }

  /** The pet is where you can reach it: with you (or your partner beside you), or at home while you are in the home. */
  private reachable(s: PlayerSave, pet: Pet) {
    if (pet.at === 'with_you') {
      if (pet.walker === s.id) return true;
      const w = pet.walker ? this.host.players[pet.walker] : undefined;
      return !!w && dist(w.position[0], w.position[2], s.position[0], s.position[2]) < 8;
    }
    if (pet.home === 'chawl' && dist(s.position[0], s.position[2], this.host.places.get('chawl_gate')?.x ?? 1e9, this.host.places.get('chawl_gate')?.z ?? 1e9) < 60) return true;
    return this.inHomeRoom(s);
  }

  // ----------------------------------------------------------------------------- actions
  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    switch (a.k) {
      case 'pet_befriend': return this.befriend(s);
      case 'pet_adopt': return this.adopt(s, a.kind, a.name, a.from, !!a.shared);
      case 'pet_name': return this.rename(s, a.id, a.name);
      case 'pet_feed': return this.feed(s, a.id, a.food);
      case 'pet_play': return this.play(s, a.id, 'play');
      case 'pet_pet': return this.play(s, a.id, 'pet');
      case 'pet_bath': return this.bath(s, a.id);
      case 'pet_walk': return this.walk(s, a.id, a.op);
      case 'pet_follow': return this.follow(s, a.id, !!a.on);
      case 'pet_vet': return this.vet(s, a.id, a.from);
    }
    return undefined;
  }

  private befriend(s: PlayerSave): Result {
    const sp = this.strayPos();
    if (s.pets.some((p) => p.kind === 'indie') || this.sharedPets().some((p) => p.kind === 'indie')) return fail('The stray is yours already.');
    if (dist(s.position[0], s.position[2], sp.x, sp.z) > 25) return fail('The stray lives near Shanti Niwas.');
    const food = STRAY_FOODS.find((f) => (s.inventory[f] ?? 0) > 0);
    if (!food) return fail('You need something to feed it: pet food, a vada pav, a bun, biscuits.');
    const day = this.day;
    if (s.strayFed.includes(day)) return fail('It has eaten today. Come back tomorrow.');
    s.inventory[food] -= 1;
    if (s.inventory[food] <= 0) delete s.inventory[food];
    s.strayFed.push(day);
    s.strayFed = s.strayFed.slice(-10);
    const n = new Set(s.strayFed).size;
    this.host.dirty(s.id);
    return { ok: true, msg: n >= STRAY_DAYS ? 'It leans into your leg. It trusts you now. You can adopt it.' : `The stray wolfs it down and wags its tail (${n}/${STRAY_DAYS} days).` };
  }

  private adopt(s: PlayerSave, kind: PetKind, name: string, from: 'bank' | 'joint', shared: boolean): Result {
    // hasOwn: a made-up kind such as "constructor" would otherwise find Object's own members and adopt for free.
    const spec = Object.hasOwn(PET_SPECS, kind) ? PET_SPECS[kind] : undefined;
    if (!spec) return fail('No such pet.');
    const p = s.position;
    if (spec.source === 'stray') {
      const sp = this.strayPos();
      if (dist(p[0], p[2], sp.x, sp.z) > 25) return fail('The stray lives near Shanti Niwas.');
      if (new Set(s.strayFed).size < STRAY_DAYS) return fail(`Feed it on ${STRAY_DAYS} different days first.`);
    } else if (spec.source === 'shelter') {
      const sh = this.shelterPos();
      if (dist(p[0], p[2], sh.x, sh.z) > 40) return fail('Adopt cats at the Bandra animal shelter.');
    } else {
      const st = MALL_BY_SHOP[PAWS];
      if (!st || !inMall(p[0], p[2]) || dist(p[0], p[2], MALL_ORIGIN.x + st.x, MALL_ORIGIN.z + st.z) > 14) return fail('Paws & Claws at Phoenix Pallazo sells these.');
    }
    if (this.allOf(s).length >= 3) return fail('Your home has room for 3 pets.');
    if (shared && !this.host.players[this.host.partnerOf(s.id)]) return fail('You need a partner to share a pet.');
    if (spec.source === 'stray' && (this.allOf(s).some((x) => x.kind === 'indie') || this.host.players[this.host.partnerOf(s.id)]?.pets.some((x) => x.kind === 'indie'))) return fail('The stray has a home already.');
    if (spec.price > 0) {
      if (from === 'joint') {
        const sh = this.host.shared();
        if (sh.joint < spec.price) return fail('Not enough in the joint account.');
        sh.joint -= spec.price;
        this.host.jointTxn(s.id, `${spec.label} adoption`, -spec.price);
        this.host.sharedChanged(['joint', 'jointTxns']);
      } else if (!this.host.pay(s, spec.price, `${spec.label} adoption`)) return fail(`A ${spec.label} is ${rs(spec.price)}.`);
      this.host.emit({ k: 'paid', who: s.id, to: spec.source === 'shop' ? 'paws_claws' : 'bandra_shelter', amount: spec.price });
    }
    const home = typeof s.flags.home_id === 'string' ? s.flags.home_id : 'chawl';
    const pet = newPet(kind, cleanPetName(name, spec.defaultName), shared ? 'both' : s.id, home, this.day, this.now);
    if (shared) {
      this.sharedPets().push(pet);
      this.host.sharedChanged(['pets']);
    } else s.pets.push(pet);
    if (spec.source === 'stray') s.strayFed = [];
    this.host.dirty(s.id);
    const where = home === 'chawl' ? 'Shanti Niwas' : 'your flat';
    return { ok: true, msg: `${pet.name} is yours! It waits at ${where}. Go home and take it with you.` };
  }

  private rename(s: PlayerSave, id: string, name: string): Result {
    const pet = this.find(s, id);
    if (!pet) return fail('No such pet.');
    pet.name = cleanPetName(name, pet.name);
    this.changed(pet, s);
    return { ok: true };
  }

  private feed(s: PlayerSave, id: string, food: string): Result {
    const pet = this.find(s, id);
    const f = Object.hasOwn(PET_FOOD, food) ? PET_FOOD[food] : undefined;
    if (!pet || !f) return fail('Nothing to feed.');
    if (!this.reachable(s, pet)) return fail(`${pet.name} isn't here.`);
    if (pet.hunger > 90) return fail(`${pet.name} isn't hungry.`);
    if ((s.inventory[food] ?? 0) < 1) return fail("You don't have that.");
    s.inventory[food] -= 1;
    if (s.inventory[food] <= 0) delete s.inventory[food];
    pet.hunger = clamp(pet.hunger + f[0]);
    pet.happiness = clamp(pet.happiness + f[1]);
    pet.bond = clamp(pet.bond + 1);
    this.changed(pet, s);
    return { ok: true, msg: `${pet.name} gobbles it up.` };
  }

  private play(s: PlayerSave, id: string, what: 'play' | 'pet'): Result {
    const pet = this.find(s, id);
    if (!pet) return fail('No such pet.');
    if (!this.reachable(s, pet)) return fail(`${pet.name} isn't here.`);
    const key = what === 'play' ? 'lastPlay' : 'lastPet';
    const cd = PET_COOLDOWN[what];
    if (pet[key] != null && this.now - pet[key]! < cd) return fail(`${pet.name} needs a little rest.`);
    pet[key] = this.now;
    pet.happiness = clamp(pet.happiness + (what === 'play' ? 15 : 5));
    pet.bond = clamp(pet.bond + (what === 'play' ? 2 : 1));
    this.changed(pet, s);
    return { ok: true, msg: what === 'play' ? `${pet.name} had a great time.` : `${pet.name} leans in.` };
  }

  private bath(s: PlayerSave, id: string): Result {
    const pet = this.find(s, id);
    if (!pet) return fail('No such pet.');
    if (!this.inHomeRoom(s) || !this.reachable(s, pet)) return fail('Bathe your pet at home.');
    if (pet.hygiene > 90) return fail(`${pet.name} is already clean.`);
    pet.hygiene = 100;
    if (pet.kind !== 'cat') pet.happiness = clamp(pet.happiness - 3);
    pet.bond = clamp(pet.bond + 1);
    this.changed(pet, s);
    return { ok: true, msg: `${pet.name} is sparkling. And a bit offended.` };
  }

  private follow(s: PlayerSave, id: string, on: boolean): Result {
    const pet = this.find(s, id);
    if (!pet) return fail('No such pet.');
    if (on) {
      if (pet.at === 'with_you' && pet.walker === s.id) return { ok: true };
      if (pet.at === 'with_you') return fail(`${NAME(pet.walker ?? '')} has ${pet.name} right now.`);
      if (!this.reachable(s, pet)) return fail(`${pet.name} waits at home. Go and get them.`);
      if (!this.outdoors(s) && !this.inHomeRoom(s)) return fail('Pets stay outdoors with you, or at home.');
      pet.at = 'with_you';
      pet.walker = s.id;
      pet.walkSince = undefined;
    } else {
      pet.at = 'home';
      pet.walker = undefined;
      pet.walkSince = undefined;
      this.walks.delete(pet.id);
    }
    this.changed(pet, s);
    return { ok: true, msg: on ? `${pet.name} trots along.` : `${pet.name} waits at home.` };
  }

  private walk(s: PlayerSave, id: string, op: 'start' | 'end'): Result {
    const pet = this.find(s, id);
    if (!pet) return fail('No such pet.');
    if (pet.kind === 'cat') return fail('Cats do their own walking.');
    if (op === 'start') {
      if (pet.at !== 'with_you' || pet.walker !== s.id) return fail(`Take ${pet.name} with you first.`);
      if (!this.outdoors(s)) return fail('Walks are outdoors.');
      pet.walkSince = this.now;
      this.walks.set(pet.id, { last: [s.position[0], s.position[2]], dist: 0 });
      this.changed(pet, s);
      return { ok: true, msg: `Walk started. Keep going for about ${WALK_MINUTES} minutes.` };
    }
    if (pet.walkSince == null || pet.walker !== s.id) return fail('No walk in progress.');
    const w = this.walks.get(pet.id);
    const mins = this.now - pet.walkSince;
    if (mins < WALK_MINUTES) return fail(`Keep walking (${Math.ceil(WALK_MINUTES - mins)} more minutes).`);
    if (!w || w.dist < 30) return fail('That was more of a stand. Walk a little further.');
    pet.walkSince = undefined;
    this.walks.delete(pet.id);
    pet.lastWalk = this.now;
    pet.happiness = clamp(pet.happiness + 30);
    pet.bond = clamp(pet.bond + 3);
    s.needs.mood = Math.min(100, s.needs.mood + 5);
    s.skills.fitness = Math.min(100, (s.skills.fitness ?? 10) + 0.5);
    s.stats.pet_walks = (s.stats.pet_walks ?? 0) + 1;
    // A shared pet walked with the partner beside you counts as walking it together.
    const pid = this.host.partnerOf(s.id);
    const partner = this.host.players[pid];
    if (pet.owner === 'both' && partner && this.host.online(pid) && this.outdoors(partner) && dist(partner.position[0], partner.position[2], s.position[0], s.position[2]) < 12) {
      partner.needs.mood = Math.min(100, partner.needs.mood + 3);
      this.host.dirty(pid);
      this.host.emit({ k: 'pet_walk_together', diners: [s.id, pid], pet: pet.id });
    }
    this.changed(pet, s);
    return { ok: true, msg: `${pet.name} loved the walk.` };
  }

  private vet(s: PlayerSave, id: string, from: 'bank' | 'joint'): Result {
    const pet = this.find(s, id);
    if (!pet) return fail('No such pet.');
    const v = this.vetPos();
    if (dist(s.position[0], s.position[2], v.x, v.z) > 60) return fail('The vet is at the hospital in Dadar.');
    if (!this.reachable(s, pet)) return fail(`Bring ${pet.name} with you.`);
    if (this.day - pet.lastVet < 1 && pet.health >= 100) return fail(`${pet.name} had a check-up today.`);
    if (from === 'joint') {
      const sh = this.host.shared();
      if (sh.joint < VET_FEE) return fail('Not enough in the joint account.');
      sh.joint -= VET_FEE;
      this.host.jointTxn(s.id, `Vet: ${pet.name}`, -VET_FEE);
      this.host.sharedChanged(['joint', 'jointTxns']);
    } else if (!this.host.pay(s, VET_FEE, `Vet: ${pet.name}`)) return fail(`A vet visit is ${rs(VET_FEE)}.`);
    pet.lastVet = this.day;
    pet.health = clamp(pet.health + 30);
    this.changed(pet, s);
    return { ok: true, msg: `${pet.name} is healthy and vaccinated.` };
  }

  // ----------------------------------------------------------------------------- the clock
  tick(dGame: number) {
    if (dGame <= 0) return;
    const now = this.now;
    const hour = Math.floor(now / 60);
    const hourly = hour !== this.lastHour;
    this.lastHour = hour;
    const seen = new Set<Pet>();
    const live = Object.values(this.host.players);
    for (const p of live) {
      for (const pet of this.allOf(p)) {
        if (seen.has(pet)) continue;
        seen.add(pet);
        this.advance(pet, now, hourly, p);
      }
    }
    // Walks only count while the walker stays outdoors.
    for (const [id, w] of [...this.walks]) {
      const owner = live.find((p) => this.allOf(p).some((x) => x.id === id));
      const pet = owner && this.allOf(owner).find((x) => x.id === id);
      const walker = pet?.walker ? this.host.players[pet.walker] : undefined;
      if (!pet || !walker || !this.host.online(walker.id) || !this.outdoors(walker)) {
        this.walks.delete(id);
        if (pet) pet.walkSince = undefined;
        continue;
      }
      const d = dist(w.last[0], w.last[1], walker.position[0], walker.position[2]);
      if (d < 40) w.dist += d; // a teleport (fast travel) doesn't count
      w.last = [walker.position[0], walker.position[2]];
    }
    // Home comfort: a happy pet at home lifts your mood once per game hour.
    if (hourly) {
      for (const p of live) {
        if (!this.host.online(p.id) || !this.inHomeRoom(p) || this.moodHour.get(p.id) === hour) continue;
        this.moodHour.set(p.id, hour);
        const happy = this.allOf(p).filter((x) => x.at === 'home' && x.happiness >= 60 && x.hunger >= 20).length;
        if (happy) {
          p.needs.mood = Math.min(100, p.needs.mood + Math.min(3, happy * HOME_MOOD_PER_HOUR));
          this.host.dirty(p.id);
        }
      }
    }
  }

  private advance(pet: Pet, now: number, hourly: boolean, viewer: PlayerSave) {
    // A pet walking with someone who logged off goes home.
    if (pet.at === 'with_you' && (!pet.walker || !this.host.online(pet.walker))) {
      pet.at = 'home';
      pet.walker = undefined;
      pet.walkSince = undefined;
      this.walks.delete(pet.id);
    }
    const dt = now - pet.tickedAt;
    if (dt <= 0) return;
    pet.tickedAt = now;
    const day = dt / PET_DAY;
    pet.hunger = clamp(pet.hunger - HUNGER_PER_DAY * day);
    const unwalked = pet.kind !== 'cat' && (pet.lastWalk == null || now - pet.lastWalk > PET_DAY);
    pet.happiness = clamp(pet.happiness - (unwalked ? HAPPY_PER_DAY_DOG_NO_WALK : HAPPY_PER_DAY) * day);
    pet.hygiene = clamp(pet.hygiene - HYGIENE_PER_DAY * day);
    if (this.day - pet.lastVet > VET_INTERVAL_DAYS) pet.health = Math.max(15, pet.health - 5 * day);
    // Neglect: all three needs low for two game days, then health falls; at 0 the pet goes to the shelter.
    const low = pet.hunger < NEGLECT_LEVEL && pet.happiness < NEGLECT_LEVEL && pet.hygiene < NEGLECT_LEVEL;
    const before = pet.neglect;
    pet.neglect = low ? pet.neglect + dt : Math.max(0, pet.neglect - dt * 2);
    const owners = pet.owner === 'both' ? [viewer.id, this.host.partnerOf(viewer.id)] : [pet.owner];
    if (before < PET_DAY && pet.neglect >= PET_DAY) for (const o of owners) this.host.notify(o, `${pet.name} looks miserable. Feed, play and wash ${pet.name} soon.`, 'warn');
    if (pet.neglect > NEGLECT_DAYS * PET_DAY) {
      pet.health = clamp(pet.health - 25 * day);
      if (pet.health <= 0) return this.lose(pet, owners, viewer);
    }
    if (hourly) for (const o of new Set(owners)) if (this.host.players[o]) this.host.dirty(o);
    if (pet.owner === 'both' && hourly) this.host.sharedChanged(['pets']);
  }

  private lose(pet: Pet, owners: string[], viewer: PlayerSave) {
    for (const o of new Set(owners)) {
      const p = this.host.players[o];
      if (!p) continue;
      p.pets = p.pets.filter((x) => x.id !== pet.id);
      this.host.notify(o, `${pet.name} was taken to the shelter. Kaka and Fatima are not happy with you.`, 'warn');
      this.host.emit({ k: 'pet_lost', who: o, pet: pet.id });
      this.host.dirty(o);
    }
    const sh = this.host.shared();
    if (sh.pets) {
      sh.pets = sh.pets.filter((x) => x.id !== pet.id);
      this.host.sharedChanged(['pets']);
    }
    this.walks.delete(pet.id);
    void viewer;
  }
}
