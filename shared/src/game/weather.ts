/**
 * Monsoon weather as a pure function of the game clock, so both players (and the server) see the same sky
 * with nothing to send. Nothing here keeps state between calls except a small cache of per-day rain spells.
 *
 *  - Without `storm`: each day is seeded by its number. About a third of days have one or two rain spells of
 *    1 to 4 game hours (light 0.2 to 0.5, about one in three heavy at 0.7 to 1). Cloud builds about an hour
 *    before a spell. Rain ramps up and down smoothly (under 0.02 per game minute).
 *  - With `storm` (the story's flood): rain 0.85 to 1 drifting slowly, cloud 1, wet 1.
 */

export interface WeatherNow {
  /** 0..1 */
  rain: number;
  /** 0..1 */
  cloud: number;
  /** 0..1 ground wetness: lags the rain and dries over about two game hours. */
  wet: number;
}

interface Spell {
  /** Absolute minute (within the day's own 0..1440 window) where the rain starts to build. */
  start: number;
  /** Minutes of full-strength rain between the ramps. */
  core: number;
  peak: number;
  /** Minutes the rain takes to build up, and again to die away. */
  ramp: number;
  phase: number;
}

/** Share of days that have rain at all. */
const RAINY_DAY_CHANCE = 0.22;
/** Cloud starts building this many minutes before the rain does, and clears this long after it. */
const CLOUD_LEAD = 60;
const CLOUD_TAIL = 60;
/** Minutes the ground takes to dry once the rain has stopped. */
const DRY_MINUTES = 120;

/** A small deterministic random stream (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smooth(x: number) {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

const spellCache = new Map<number, Spell[]>();

function spellsOfDay(day: number): Spell[] {
  const cached = spellCache.get(day);
  if (cached) return cached;
  const rand = rng(Math.imul(day + 1013, 2654435761) ^ 0x9e3779b9);
  rand(); rand();
  const out: Spell[] = [];
  if (rand() < RAINY_DAY_CHANCE) {
    const n = rand() < 0.65 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const heavy = rand() < 0.33;
      const peak = heavy ? 0.7 + rand() * 0.3 : 0.2 + rand() * 0.3;
      const core = 60 + rand() * 180;
      // A stronger spell builds more slowly, which keeps the change per minute small
      const ramp = 30 + peak * 80;
      out.push({ start: rand() * 1440, core, peak, ramp, phase: rand() * Math.PI * 2 });
    }
  }
  if (spellCache.size > 256) spellCache.clear();
  spellCache.set(day, out);
  return out;
}

function spellRain(s: Spell, t: number) {
  const x = t - s.start;
  if (x <= 0 || x >= s.core + 2 * s.ramp) return 0;
  const env = x < s.ramp ? smooth(x / s.ramp) : x < s.ramp + s.core ? 1 : smooth((s.core + 2 * s.ramp - x) / s.ramp);
  return s.peak * env * (1 + 0.06 * Math.sin((t / 70) * Math.PI * 2 + s.phase));
}

function spellCloud(s: Spell, t: number) {
  const level = 0.6 + 0.4 * s.peak;
  const rise = s.start - CLOUD_LEAD;
  const end = s.start + s.core + 2 * s.ramp;
  if (t <= rise || t >= end + CLOUD_TAIL) return 0;
  if (t < s.start + s.ramp) return level * smooth((t - rise) / (CLOUD_LEAD + s.ramp));
  if (t < end) return level;
  return level * smooth((end + CLOUD_TAIL - t) / CLOUD_TAIL);
}

/** Smooth slow noise, 0..1, from hash points every `step` minutes. */
function slowNoise(t: number, step: number, salt: number) {
  const k = Math.floor(t / step);
  const f = smooth(t / step - k);
  const a = rng(Math.imul(k, 374761393) ^ salt)();
  const b = rng(Math.imul(k + 1, 374761393) ^ salt)();
  return a + (b - a) * f;
}

function rainAt(gm: number): number {
  const day = Math.floor(gm / 1440);
  let r = 0;
  for (let d = day - 1; d <= day + 1; d++) {
    const spells = spellsOfDay(d);
    for (let i = 0; i < spells.length; i++) {
      const v = spellRain(spells[i], gm - d * 1440);
      if (v > r) r = v;
    }
  }
  return r > 1 ? 1 : r;
}

function cloudAt(gm: number, rain: number): number {
  const day = Math.floor(gm / 1440);
  let c = 0.1 + 0.2 * slowNoise(gm, 300, 0x51ed270b);
  for (let d = day - 1; d <= day + 1; d++) {
    const spells = spellsOfDay(d);
    for (let i = 0; i < spells.length; i++) {
      const v = spellCloud(spells[i], gm - d * 1440);
      if (v > c) c = v;
    }
  }
  return Math.min(1, Math.max(c, rain));
}

function wetAt(gm: number): number {
  let w = 0;
  // The ground soaks up the last 20 minutes of rain (the lag), then dries over DRY_MINUTES
  for (let s = 0; s <= DRY_MINUTES + 20; s += 10) {
    const t = gm - s;
    let avg = 0;
    for (let k = 0; k < 5; k++) avg += rainAt(t - k * 5);
    avg /= 5;
    const soak = Math.min(1, avg * 2.5);
    const v = soak * (1 - smooth(s / DRY_MINUTES));
    if (v > w) w = v;
  }
  return w;
}

/** The sky at an absolute game time (minutes since the world began). Deterministic. */
export function weatherAt(gameMinutes: number, storm = false): WeatherNow {
  if (storm) {
    const rain = 0.85 + 0.15 * (0.5 * slowNoise(gameMinutes, 25, 0x2545f491) + 0.5 * slowNoise(gameMinutes, 9, 0x6a09e667));
    return { rain: Math.min(1, rain), cloud: 1, wet: 1 };
  }
  const rain = rainAt(gameMinutes);
  return { rain, cloud: cloudAt(gameMinutes, rain), wet: wetAt(gameMinutes) };
}
