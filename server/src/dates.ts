import type { GameEvent } from './events.ts';
import type { ModuleHost, ServerModule } from './modules.ts';

/** Bond a date gives (RELATIONSHIP.md "Dates"); once per game day. */
const DATE_BOND = 10;

/**
 * Dates (RELATIONSHIP.md): things the two of you finish together count as a date: v1 is a shared
 * restaurant meal (`meal_finished` with both of you at the table) and cooking together at home
 * (`cooked_together`, from HomesModule). More date types (sunset at Marine Drive, the cinema) plug in
 * here as further events.
 */
export class DatesModule implements ServerModule {
  constructor(private host: ModuleHost) {}

  on(e: GameEvent) {
    if (e.k === 'meal_finished' && e.diners.includes('sarang') && e.diners.includes('anna')) {
      const name = this.host.places.shops.get(e.rest)?.name ?? 'a restaurant';
      this.date(`Dinner at ${name}`);
    } else if (e.k === 'cooked_together' && e.diners.includes('sarang') && e.diners.includes('anna')) {
      this.date('Cooking together at home');
    }
  }

  private date(what: string) {
    const sh = this.host.shared();
    const day = Math.floor(this.host.gameMinutes() / 1440);
    if (sh.lastDateDay === day) return;
    sh.lastDateDay = day;
    sh.bond = Math.min(100, sh.bond + DATE_BOND);
    // Bond alone carries you to close friends (the same thresholds as interactions in world.ts).
    if (sh.stage === 'strangers' && sh.bond >= 10) sh.stage = 'friends';
    if (sh.stage === 'friends' && sh.bond >= 40) sh.stage = 'close';
    this.host.sharedChanged(['bond', 'stage', 'lastDateDay']);
    for (const id of ['sarang', 'anna']) {
      const s = this.host.players[id];
      s.stats.dates = (s.stats.dates ?? 0) + 1;
      s.needs.mood = Math.min(100, s.needs.mood + 8);
      this.host.dirty(id);
      this.host.notify(id, `💞 ${what}. That felt like a date. (bond +${DATE_BOND})`, 'quest');
    }
  }
}
