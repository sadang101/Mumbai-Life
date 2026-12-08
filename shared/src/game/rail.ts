/**
 * Mumbai suburban timetable, computed purely from the world clock so every client (and the server)
 * agrees on where every train is without sending anything over the network.
 *
 * Rail time is measured in "world seconds": game minutes × 2 (the clock runs 1 game minute per 2 real
 * seconds), so trains move at believable real-time speeds while the day passes 30× faster.
 */

export interface RailLineData {
  id: string;
  name: string;
  color: string;
  length: number;
  /** Flat [x0, z0, x1, z1, ...] path along the track. */
  pts: number[];
  stops: { n: string; d: number }[];
}

export const RAIL = {
  /** Cruise speed (m/s). Faster than the real average so rides take minutes, not an hour. */
  speed: 26,
  // Mumbai EMUs pull away at ~0.6–0.8 m/s² and brake about the same (the run profile is symmetric).
  accel: 0.8,
  /** Seconds standing at each station. */
  dwell: 22,
  /** Seconds between departures from each terminus. */
  headway: 150,
  cars: 12,
  carLength: 20,
  carGap: 1,
  /** Service hours in game minutes after midnight: 04:30 → 01:00 next day. */
  firstDeparture: 4.5 * 60,
  lastDeparture: 24.5 * 60,
};

export const worldSeconds = (gameMinutes: number) => gameMinutes * 2;

function segmentTime(d: number) {
  const { speed: v, accel: a } = RAIL;
  return d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a);
}

function segmentPos(d: number, t: number) {
  const { speed: v, accel: a } = RAIL;
  const T = segmentTime(d);
  if (d >= (v * v) / a) {
    const ta = v / a;
    if (t < ta) return 0.5 * a * t * t;
    if (t < T - ta) return 0.5 * a * ta * ta + v * (t - ta);
    const r = T - t;
    return d - 0.5 * a * r * r;
  }
  const half = T / 2;
  if (t < half) return 0.5 * a * t * t;
  const r = T - t;
  return d - 0.5 * a * r * r;
}

/** Arrival/departure offsets (seconds from leaving the origin) for one direction of a line. */
export interface RunProfile {
  /** Stop distances along the path in travel order. */
  stopD: number[];
  names: string[];
  arrive: number[];
  depart: number[];
  total: number;
}

/** Length of a whole train, head to tail. */
export const TRAIN_LENGTH = RAIL.cars * (RAIL.carLength + RAIL.carGap) - RAIL.carGap;

export function runProfile(line: RailLineData, dir: 1 | -1): RunProfile {
  const stops = dir === 1 ? line.stops : [...line.stops].reverse();
  // A train stops with its middle at the station (the platform), not its head; at the ends of the line
  // it can't overhang the track, so it stops as far in as it fits.
  const half = TRAIN_LENGTH / 2;
  const stopD = stops.map((s) =>
    dir === 1 ? Math.min(line.length, Math.max(TRAIN_LENGTH, s.d + half)) : Math.max(0, Math.min(line.length - TRAIN_LENGTH, s.d - half)));
  const arrive: number[] = [], depart: number[] = [];
  let t = 0;
  for (let i = 0; i < stops.length; i++) {
    if (i > 0) t += segmentTime(Math.abs(stopD[i] - stopD[i - 1]));
    arrive.push(t);
    t += RAIL.dwell; // (at the terminus too: everybody gets off before the train is gone)
    depart.push(t);
  }
  return { stopD, names: stops.map((s) => s.n), arrive, depart, total: t };
}

export interface TrainState {
  key: string;
  line: string;
  dir: 1 | -1;
  /** Departure number (unique per line+dir). */
  k: number;
  /** Distance of the head of the train along the line path. */
  d: number;
  /** Index of the stop it is standing at, or -1 while moving. */
  atStop: number;
  /** Index of the next stop it will reach. */
  nextStop: number;
  /** Seconds until it leaves the current stop (when atStop >= 0). */
  leavesIn: number;
}

/** Departure index k leaves the origin at worldSecond = dayStart + k * headway, within service hours. */
function departureTime(dayIndex: number, k: number) {
  return worldSeconds(dayIndex * 1440 + RAIL.firstDeparture) + k * RAIL.headway;
}

const departuresPerDay = Math.floor(worldSeconds(RAIL.lastDeparture - RAIL.firstDeparture) / RAIL.headway) + 1;

/** Every train on a line in one direction at world time `now` (game minutes). */
export function trainsAt(line: RailLineData, dir: 1 | -1, prof: RunProfile, gameMinutes: number): TrainState[] {
  const now = worldSeconds(gameMinutes);
  const out: TrainState[] = [];
  const day = Math.floor(gameMinutes / 1440);
  for (const dDay of [-1, 0]) {
    const di = day + dDay;
    // Only departures whose run overlaps `now`
    const kMin = Math.max(0, Math.ceil((now - prof.total - departureTime(di, 0)) / RAIL.headway));
    const kMax = Math.min(departuresPerDay - 1, Math.floor((now - departureTime(di, 0)) / RAIL.headway));
    for (let k = kMin; k <= kMax; k++) {
      const t = now - departureTime(di, k);
      if (t < 0 || t > prof.total) continue;
      out.push(stateAt(line, dir, prof, t, `${line.id}${dir}_${di}_${k}`, k));
    }
  }
  return out;
}

function stateAt(line: RailLineData, dir: 1 | -1, prof: RunProfile, t: number, key: string, k: number): TrainState {
  const n = prof.stopD.length;
  for (let i = 0; i < n; i++) {
    if (t <= prof.depart[i]) {
      if (t >= prof.arrive[i]) {
        return { key, line: line.id, dir, k, d: prof.stopD[i], atStop: i, nextStop: Math.min(i + 1, n - 1), leavesIn: prof.depart[i] - t };
      }
      // Between stop i-1 and i
      const from = prof.stopD[i - 1], to = prof.stopD[i];
      const s = segmentPos(Math.abs(to - from), t - prof.depart[i - 1]);
      return { key, line: line.id, dir, k, d: from + Math.sign(to - from) * s, atStop: -1, nextStop: i, leavesIn: 0 };
    }
  }
  return { key, line: line.id, dir, k, d: prof.stopD[n - 1], atStop: n - 1, nextStop: n - 1, leavesIn: 0 };
}

/** Next departures from a station (by name) on a line, in game minutes. */
export function nextDepartures(line: RailLineData, dir: 1 | -1, prof: RunProfile, station: string, gameMinutes: number, count = 4) {
  const i = prof.names.indexOf(station);
  if (i < 0 || i === prof.names.length - 1) return [];
  const now = worldSeconds(gameMinutes);
  const out: { at: number; arriveEnd: number }[] = [];
  const day = Math.floor(gameMinutes / 1440);
  for (const di of [day - 1, day, day + 1]) {
    for (let k = 0; k < departuresPerDay && out.length < count; k++) {
      const leave = departureTime(di, k) + prof.depart[i];
      if (leave < now) continue;
      out.push({ at: leave / 2, arriveEnd: (departureTime(di, k) + prof.arrive[prof.names.length - 1]) / 2 });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, count);
}

/** Travel time in game minutes between two stops on the same run. */
export function travelMinutes(prof: RunProfile, from: string, to: string) {
  const a = prof.names.indexOf(from), b = prof.names.indexOf(to);
  if (a < 0 || b <= a) return null;
  return (prof.arrive[b] - prof.depart[a]) / 2;
}
