import { csmt } from './csmt.ts';
import { gateway } from './gateway.ts';
import { hajiAli } from './hajiAli.ts';
import { marineDrive } from './marineDrive.ts';
import { seaLink } from './seaLink.ts';
import { taj } from './taj.ts';
import type { LandmarkDef } from './types.ts';

/** Every landmark in the game. Add new ones here (one line each). */
export const LANDMARKS: LandmarkDef[] = [gateway, csmt, taj, seaLink, hajiAli, marineDrive];

/** OSM buildings that a landmark replaces: builders.ts leaves them out of chunk meshes and colliders. */
export const HIDDEN_BUILDINGS = new Set<number>(LANDMARKS.flatMap((l) => l.hide ?? []));
