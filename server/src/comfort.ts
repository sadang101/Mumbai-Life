import { FURNITURE_BY_ID, SLEEP_RATE, inFlat, type OwnedHome, type PlayerSave } from '@ml/shared';
import type { ModuleHost, ServerModule } from './modules.ts';

/** Faster energy recovery per sleep point (a king bed with AC is +60%). */
const SLEEP_BONUS = 0.15;
const SLEEP_CAP = 4;
/** Mood points per game hour per comfort point while awake at home; never pushes past MOOD_CAP. */
const MOOD_PER_HOUR = 0.6;
const MOOD_CAP_SCORE = 10;
const MOOD_CAP = 95;
/** Freelance design pay bonus per desk level when working from home (max +30%). */
const DESK_BONUS = 0.1;
const DESK_CAP = 3;

export interface Comfort {
  sleep: number;
  mood: number;
  skill: Record<string, number>;
}

/**
 * What your furniture does for you (PHASE5.md 5C; the Economy and Toy lenses: decorating should pay off
 * in play, not just look nice). Effects come from the furniture data, are computed on the server from
 * the placed layout of the home you're in, and only apply while you're inside it.
 */
export class ComfortModule implements ServerModule {
  constructor(
    private host: ModuleHost,
    private homes: { homesOf(s: PlayerSave): OwnedHome[] },
  ) {}

  /** The home a player is standing in: their set home, while they're inside the flat interior. */
  private homeFor(s: PlayerSave) {
    if (!inFlat(s.position[0], s.position[2])) return null;
    const id = s.flags.home_id;
    if (typeof id !== 'string') return null;
    return this.homes.homesOf(s).find((h) => h.id === id) ?? null;
  }

  comfort(home: OwnedHome): Comfort {
    let bed = 0, sleepExtra = 0, mood = 0;
    const skill: Record<string, number> = {};
    for (const p of home.furniture ?? []) {
      const e = FURNITURE_BY_ID[p.item]?.effect;
      if (!e) continue;
      // Only the best bed counts (you sleep in one); other sleep items (AC) add up.
      if (e.sleep) FURNITURE_BY_ID[p.item].model === 'bed' ? (bed = Math.max(bed, e.sleep)) : (sleepExtra += e.sleep);
      if (e.mood) mood += e.mood;
      if (e.skill) skill[e.skill[0]] = Math.max(skill[e.skill[0]] ?? 0, e.skill[1]);
    }
    return { sleep: Math.min(SLEEP_CAP, bed + sleepExtra), mood: Math.min(MOOD_CAP_SCORE, mood), skill };
  }

  tick(dGame: number) {
    if (dGame <= 0) return;
    const hours = dGame / 60;
    for (const pid of this.host.onlineIds()) {
      const s = this.host.players[pid];
      const home = this.homeFor(s);
      if (!home) continue;
      const c = this.comfort(home);
      if (s.sleeping && c.sleep > 0) {
        s.needs.energy = Math.min(100, s.needs.energy + SLEEP_RATE * hours * SLEEP_BONUS * c.sleep);
        this.host.dirty(pid);
      } else if (!s.sleeping && c.mood > 0 && s.needs.mood < MOOD_CAP) {
        s.needs.mood = Math.min(MOOD_CAP, s.needs.mood + MOOD_PER_HOUR * c.mood * hours);
        this.host.dirty(pid);
      }
    }
  }

  /** Extra pay for a job task done at home (a desk for freelance design). */
  jobBonus(pid: string, job: string) {
    if (job !== 'freelance_design') return 0;
    const s = this.host.players[pid];
    const home = s && this.homeFor(s);
    if (!home) return 0;
    return DESK_BONUS * Math.min(DESK_CAP, this.comfort(home).skill.design ?? 0);
  }
}
