import { BOND_QUIET_DAYS, STAGE_BOND_FLOOR, toGameTime } from '@ml/shared';
import type { GameEvent } from './events.ts';
import type { ModuleHost, ServerModule } from './modules.ts';

/** Bond each kind of date gives (RELATIONSHIP.md "Dates"). One date counts per game day. */
const DATE_BOND = { dinner: 10, movie: 8, sunset: 8, cooking: 6, walk: 6, streetFood: 6 } as const;

/** Places where simply being there together at the right hour is the date. */
const SPOT_DATES: { place: string; from: number; to: number; radius: number; minutes: number; what: string; bond: number }[] = [
  // Sunset in Mumbai is about 18:45; the hour either side is when the sea wall fills up.
  { place: 'marine_drive', from: 17.5, to: 19.5, radius: 90, minutes: 5, what: 'Sunset at Marine Drive', bond: DATE_BOND.sunset },
  { place: 'juhu_beach', from: 17, to: 20, radius: 220, minutes: 6, what: 'Sunset on Juhu Beach', bond: DATE_BOND.sunset },
  // Couples on the Bandstand rocks and the Gateway in the evening lights.
  { place: 'bandstand', from: 16, to: 22, radius: 160, minutes: 8, what: 'A walk along Bandstand', bond: DATE_BOND.walk },
  { place: 'gateway', from: 17, to: 23, radius: 140, minutes: 8, what: 'An evening at the Gateway of India', bond: DATE_BOND.walk },
];

/** Street food bought by both within this many game minutes, standing this close, is a date. */
const STREET_FOOD_KINDS = new Set(['chai_stall', 'vada_pav_stall', 'chaat_stall', 'fatima_stall']);
const STREET_FOOD_WINDOW = 30;
const STREET_FOOD_NEAR = 25;
/** A rose handed to the partner: a small bond bonus, once per game day. */
const GIFT_BOND = 3;

const PLAYERS = ['sarang', 'anna'];

/**
 * Dates and the bond between the two players (RELATIONSHIP.md).
 *  - Things you finish together count as a date: a shared restaurant meal (`meal_finished` with both
 *    of you at the table), cooking together at home (`cooked_together`), a film (`movie_finished`),
 *    and standing together at Marine Drive around sunset. One date counts per game day.
 *  - Bond fades by 1 a game day after 3 game days with nothing done together, never below the floor
 *    of the stage you have reached, and never while one of you has been away.
 */
export class DatesModule implements ServerModule {
  /** Game minutes the two have stood together at each spot date this visit. */
  private spotMinutes = new Map<string, number>();
  /** Game minute each player last bought street food (in memory: a restart just forgets a half-made date). */
  private lastStreetFood = new Map<string, number>();

  constructor(private host: ModuleHost) {}

  on(e: GameEvent) {
    const both = (ids: string[]) => PLAYERS.every((p) => ids.includes(p));
    if (e.k === 'meal_finished' && both(e.diners)) {
      const name = this.host.places.shops.get(e.rest)?.name ?? 'a restaurant';
      this.date(`Dinner at ${name}`, DATE_BOND.dinner);
    } else if (e.k === 'cooked_together' && both(e.diners)) {
      this.date('Cooking together at home', DATE_BOND.cooking);
    } else if (e.k === 'movie_finished' && both(e.diners)) {
      this.date('A film together at Pallazo Cinemas', DATE_BOND.movie);
    } else if (e.k === 'bought' && e.shop && STREET_FOOD_KINDS.has(this.host.places.shops.get(e.shop)?.kind ?? '')) {
      this.streetFood(e.who);
    } else if (e.k === 'interaction' || e.k === 'pet_walk_together') {
      this.host.shared().lastTogetherDay = this.day();
      if (e.k === 'interaction' && e.kind === 'give' && e.item === 'rose') this.gift(e.who);
    }
  }

  tick(dGame: number) {
    if (dGame <= 0) return;
    this.spots(dGame);
    this.fade();
  }

  private day() {
    return Math.floor(this.host.gameMinutes() / 1440);
  }

  /** Both online, outdoors and within `radius` of the spot during its hours: after `minutes` it is a date. */
  private spots(dGame: number) {
    const [a, b] = PLAYERS.map((id) => (this.host.online(id) ? this.host.players[id] : undefined));
    const t = toGameTime(this.host.gameMinutes());
    const hour = t.hour + t.minute / 60;
    for (const sp of SPOT_DATES) {
      const at = this.host.places.get(sp.place);
      const here = (p: typeof a) => !!p && !!at && !p.sleeping && Math.hypot(p.position[0] - at.x, p.position[2] - at.z) <= sp.radius;
      if (!at || hour < sp.from || hour >= sp.to || !here(a) || !here(b)) {
        this.spotMinutes.delete(sp.place);
        continue;
      }
      // A time jump (sleeping, a dev command) must not count as an hour spent on the sea wall.
      const spent = (this.spotMinutes.get(sp.place) ?? 0) + Math.min(dGame, 2);
      this.spotMinutes.set(sp.place, spent);
      if (spent >= sp.minutes) {
        this.spotMinutes.delete(sp.place);
        this.date(sp.what, sp.bond);
      }
    }
  }

  /** Both bought street food (a stall, not a restaurant) within half an hour, side by side. */
  private streetFood(who: string) {
    const now = this.host.gameMinutes();
    this.lastStreetFood.set(who, now);
    const other = PLAYERS.find((p) => p !== who)!;
    const t = this.lastStreetFood.get(other);
    const [a, b] = [this.host.players[who], this.host.players[other]];
    if (t == null || now - t > STREET_FOOD_WINDOW || !a || !b || !this.host.online(other)) return;
    if (Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]) > STREET_FOOD_NEAR) return;
    this.lastStreetFood.clear();
    this.date('Street food together', DATE_BOND.streetFood);
  }

  /** A rose for the partner: +3 bond, once per game day (separate from dates). */
  private gift(who: string) {
    const sh = this.host.shared();
    const day = this.day();
    if (sh.lastGiftDay === day) return;
    sh.lastGiftDay = day;
    sh.bond = Math.min(100, sh.bond + GIFT_BOND);
    this.host.sharedChanged(['bond', 'lastGiftDay']);
    const other = PLAYERS.find((p) => p !== who)!;
    this.host.notify(other, `🌹 A rose. You smile for the rest of the day. (bond +${GIFT_BOND})`, 'quest');
    this.host.notify(who, `🌹 They loved the rose. (bond +${GIFT_BOND})`, 'quest');
  }

  /** Once per game day: bond drops by 1 if you have done nothing together for a while. */
  private fade() {
    const sh = this.host.shared();
    const day = this.day();
    const seen = (sh.seenDay ??= {});
    for (const id of this.host.onlineIds()) seen[id] = day;
    if (sh.decayDay === day) return;
    sh.decayDay = day;
    // Nothing fades while one of you has been away for more than a game day (never punish an absence).
    if (PLAYERS.some((id) => day - (seen[id] ?? -99) > 1)) return;
    // No record yet (an older save): the count starts today.
    if (sh.lastTogetherDay == null) sh.lastTogetherDay = day;
    if (day - sh.lastTogetherDay <= BOND_QUIET_DAYS) return;
    const floor = STAGE_BOND_FLOOR[sh.stage] ?? 0;
    if (sh.bond <= floor) return;
    sh.bond = Math.max(floor, sh.bond - 1);
    this.host.sharedChanged(['bond']);
    for (const id of this.host.onlineIds()) this.host.notify(id, 'You two haven’t done anything together in days. (bond −1)', 'info');
  }

  private date(what: string, bond: number) {
    const sh = this.host.shared();
    const day = this.day();
    sh.lastTogetherDay = day;
    if (sh.lastDateDay === day) return;
    sh.lastDateDay = day;
    sh.bond = Math.min(100, sh.bond + bond);
    // Bond alone carries you to close friends (the same thresholds as interactions in world.ts).
    if (sh.stage === 'strangers' && sh.bond >= 10) sh.stage = 'friends';
    if (sh.stage === 'friends' && sh.bond >= 40) sh.stage = 'close';
    this.host.sharedChanged(['bond', 'stage', 'lastDateDay']);
    for (const id of PLAYERS) {
      const s = this.host.players[id];
      s.stats.dates = (s.stats.dates ?? 0) + 1;
      s.needs.mood = Math.min(100, s.needs.mood + 8);
      this.host.dirty(id);
      this.host.notify(id, `💞 ${what}. That felt like a date. (bond +${bond})`, 'quest');
    }
  }
}
