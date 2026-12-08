import { STARTING_MONEY } from '../constants.ts';
import type { PlayerSave, Vec3 } from '../protocol.ts';
import { DEFAULT_NEEDS } from './needs.ts';
import { normalizeCrime } from './crime.ts';
import { normalizePortfolio } from './market.ts';
import { normalizeRep } from './memory.ts';

export function newSave(id: string, spawn: Vec3): PlayerSave {
  return normalizeSave({ id, position: spawn, yaw: 0, money: STARTING_MONEY, createdAt: Date.now(), lastSeen: 0 } as PlayerSave);
}

/** Fills in fields added after a save was written, so old saves keep working. */
export function normalizeSave(s: PlayerSave): PlayerSave {
  s.bank ??= 0;
  s.needs = { ...DEFAULT_NEEDS, ...(s.needs ?? {}) };
  s.inventory ??= {};
  const defaults: PlayerSave['job'] = { id: null, xp: {}, onShift: false, shiftStartedAt: 0, day: 0, tasksToday: 0, earnedToday: 0, lateCount: 0 };
  s.job = Object.assign(defaults, s.job ?? {});
  s.skills ??= { cooking: 0, driving: 0, design: s.id === 'anna' ? 20 : 0, fitness: 10 };
  s.quests ??= {};
  s.flags ??= {};
  s.rentDueDay ??= null;
  s.sleeping ??= false;
  s.txns ??= [];
  s.vehicles ??= [];
  s.stats ??= {};
  s.look ??= null;
  s.wardrobe ??= [];
  s.portfolio = normalizePortfolio(s.portfolio);
  s.crime = normalizeCrime(s.crime);
  s.rep = normalizeRep(s.rep);
  s.threads ??= {};
  s.dining ??= null;
  s.homes ??= [];
  s.furnitureStorage ??= {};
  s.orders ??= [];
  s.pets ??= [];
  s.strayFed ??= [];
  return s;
}
