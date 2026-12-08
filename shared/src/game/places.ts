/** A door on a building's street wall: where it is, and which way is out (unit vector). */
export interface DoorSpot { x: number; z: number; nx: number; nz: number }

/**
 * A spot on the street in front of a place: `out` metres straight out of its door and `along` metres
 * sideways along the wall. Places without a door fall back to a small fixed offset.
 * Arrivals (leaving home, "I'm stuck", a delivered scooter) use this so nothing lands inside the wall.
 */
export function streetSpot(place: { x: number; z: number; door?: DoorSpot }, out = 2.6, along = 0) {
  const d = place.door;
  if (!d) return { x: place.x + 1.5 + along, z: place.z + 1.5 };
  return { x: d.x + d.nx * out - d.nz * along, z: d.z + d.nz * out + d.nx * along };
}
