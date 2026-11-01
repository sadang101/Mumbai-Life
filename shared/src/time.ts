import { GAME_MINUTES_PER_REAL_SECOND } from './constants.ts';

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export interface ClockState {
  /** Total game minutes since the world began (day 1, 00:00 = 0). */
  gameMinutes: number;
  /** Whether time is currently advancing on the server. */
  running: boolean;
  /** Game minutes per real second. */
  rate: number;
}

export interface GameTime {
  day: number;
  weekday: (typeof WEEKDAYS)[number];
  hour: number;
  minute: number;
  /** 0..1 fraction of the current day. */
  dayFraction: number;
}

export function toGameTime(gameMinutes: number): GameTime {
  const dayIndex = Math.floor(gameMinutes / 1440);
  const minuteOfDay = gameMinutes - dayIndex * 1440;
  return {
    day: dayIndex + 1,
    weekday: WEEKDAYS[dayIndex % 7],
    hour: Math.floor(minuteOfDay / 60),
    minute: Math.floor(minuteOfDay % 60),
    dayFraction: minuteOfDay / 1440,
  };
}

export function formatClock(gameMinutes: number, twelveHour = true): string {
  const { hour, minute } = toGameTime(gameMinutes);
  const mm = String(minute).padStart(2, '0');
  if (!twelveHour) return `${String(hour).padStart(2, '0')}:${mm}`;
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${mm} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** Advance a clock by a real-time duration. */
export function advanceClock(clock: ClockState, realMs: number): number {
  return clock.running ? clock.gameMinutes + (realMs / 1000) * clock.rate : clock.gameMinutes;
}

export const DEFAULT_RATE = GAME_MINUTES_PER_REAL_SECOND;
