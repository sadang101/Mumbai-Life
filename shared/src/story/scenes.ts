/**
 * Cutscenes for `scene` quest steps (MISSIONS.md §4). v1: an ordered list of shots, each with a camera
 * move, a look target, a duration, actor placements and an optional caption line. Positions are metres
 * relative to the scene's place (x east, z south, y up).
 */

export interface SceneActor {
  /** Stays the same actor across shots (moved if placed again). */
  id: string;
  /** Avatar id from client/public/models/manifest.json. */
  avatar: string;
  at: [number, number];
  yaw?: number;
  /** Animation (ActionName) or 'walk' / 'run' to move to the next shot's spot. */
  anim?: string;
}

export interface SceneShot {
  /** Seconds. */
  dur: number;
  cam: { from: [number, number, number]; to?: [number, number, number] };
  look: [number, number, number];
  actors?: SceneActor[];
  /** Caption at the bottom (speaker name and line). */
  line?: { name: string; t: string };
}

export interface SceneDef {
  id: string;
  /** Place id the scene happens at. */
  place: string;
  /** Start when the player (and, for co-op quests, the partner) is this close to the place. */
  radius?: number;
  /**
   * Fixed orientation (radians) for scenes that must face something in particular (the sea). Without it
   * the game turns the scene to whichever of four directions gives the most open view.
   */
  turn?: number;
  /**
   * Or face a place: the scene's +z (the side the cameras are written on) points towards this place,
   * so the cameras look away from it. Used where the set was built facing something (the dock yard
   * opens towards the dock gate). 'road' faces the nearest road instead (a set built along a kerb).
   */
  face?: string;
  /** Vehicles parked in the scene for as long as it plays (a van at the gate, police jeeps). */
  vehicles?: { kind: 'hatch' | 'sedan' | 'suv' | 'taxi' | 'auto' | 'police'; at: [number, number]; yaw?: number; color?: number }[];
  shots: SceneShot[];
}

const list: SceneDef[] = [];

export const SCENES: Record<string, SceneDef> = Object.fromEntries(list.map((s) => [s.id, s]));

/** Adds scenes (story or dev). */
export function registerScenes(defs: SceneDef[]) {
  for (const d of defs) SCENES[d.id] = d;
}
