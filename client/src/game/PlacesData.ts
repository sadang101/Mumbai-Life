import * as THREE from 'three';

/** `door`: the wall a building's entrance is on (midpoint, outward normal, wall length). */
export interface Place { x: number; z: number; y?: number; name?: string; building?: number; door?: { x: number; z: number; nx: number; nz: number; len: number } }
export interface ShopPlace { id: string; kind: string; name: string; x: number; z: number; hours?: [number, number]; cu?: string }
export interface AtmPlace { id: string; name: string; x: number; z: number }

/** A story NPC stands this far from its place (so it never stands exactly on a quest marker). */
export const NPC_STAND_OFFSET = { x: 0.6, z: 0.6 };

/** Where interiors live: far outside the map so they never overlap the city. */
export const INTERIOR_ORIGIN = new THREE.Vector3(60000, 0, 60000);

/** Gameplay places from client/public/map/places.json, plus interior locations. */
export class PlacesData {
  places: Record<string, Place> = {};
  shops: ShopPlace[] = [];
  atms: AtmPlace[] = [];

  async load() {
    const r = await fetch('/map/places.json');
    if (!r.ok) return;
    const d = await r.json();
    this.places = d.places;
    this.shops = d.shops;
    this.atms = d.atms;
  }

  /** Resolves a place id to a world position. 'home' is the player's own room. */
  pos(id: string, me: string): THREE.Vector3 | null {
    if (id === 'home') return homeSpot(me);
    const p = this.places[id];
    return p ? new THREE.Vector3(p.x, p.y ?? 0, p.z) : null;
  }

  name(id: string) {
    if (id === 'home') return 'Your room';
    return this.places[id]?.name ?? id.replace(/_/g, ' ');
  }
}

/** Centre of a player's chawl room (rooms are laid out side by side in the interior block). */
export function homeSpot(me: string) {
  return INTERIOR_ORIGIN.clone().add(new THREE.Vector3(me === 'anna' ? 4.2 : -4.2, 0, -3.2));
}
