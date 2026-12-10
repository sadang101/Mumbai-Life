/**
 * Map areas in world metres, for look rules that apply to one part of the city (docs/design/ANDHERI-PILOT.md).
 * Projected from tools/osm/areas.json the way tools/osm/build.mjs does (x east, z south of Dadar station).
 */

/** OSM area `andheri` (Santacruz / Vile Parle / Airport / Andheri): lat 19.075–19.135, lon 72.815–72.875. */
const ANDHERI = { x0: -2936, x1: 3378, z0: -12959, z1: -6325 };

/** True when world point (x, z) lies in the Andheri pilot area. */
export function inAndheri(x: number, z: number) {
  return x >= ANDHERI.x0 && x <= ANDHERI.x1 && z >= ANDHERI.z0 && z <= ANDHERI.z1;
}

/**
 * The chawl belt (docs/design/CHAWL-AREA.md): Girgaon, Byculla, Lalbaug, Parel, Worli (BDD), Naigaon, Dadar east.
 * One box over parts of the `central` and `south` OSM areas: lat 18.950-19.022, lon 72.812-72.848.
 */
const CHAWL_BELT = { x0: -3252, x1: 537, z0: -464, z1: 7497 };

/** True when world point (x, z) lies in the chawl belt. */
export function inChawlBelt(x: number, z: number) {
  return x >= CHAWL_BELT.x0 && x <= CHAWL_BELT.x1 && z >= CHAWL_BELT.z0 && z <= CHAWL_BELT.z1;
}
