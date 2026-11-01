import * as THREE from 'three';

export interface Interactable {
  id: string;
  pos: THREE.Vector3;
  radius: number;
  /** Prompt text, e.g. "Buy food". Return null to hide (not available right now). */
  label: () => string | null;
  act: () => void;
  /** Higher wins when several are in range (may change with game state). */
  priority?: number | (() => number);
  /** For things that move (other players): returns the current position, or null if absent. */
  track?: () => THREE.Vector3 | null;
}

/**
 * Keeps every "walk up and press E" thing in the world and finds the best one in range each frame.
 * Static sets (shops, ATMs) are bucketed in a grid; dynamic ones (NPCs, job targets) are checked directly.
 */
export class Interactions {
  private grid = new Map<string, Interactable[]>();
  private dynamic = new Map<string, Interactable>();
  private static CELL = 30;
  current: Interactable | null = null;
  currentLabel = '';

  addStatic(i: Interactable) {
    const k = this.key(i.pos.x, i.pos.z);
    let list = this.grid.get(k);
    if (!list) this.grid.set(k, (list = []));
    list.push(i);
  }

  set(i: Interactable) {
    this.dynamic.set(i.id, i);
  }

  remove(id: string) {
    this.dynamic.delete(id);
  }

  private key(x: number, z: number) {
    return `${Math.floor(x / Interactions.CELL)},${Math.floor(z / Interactions.CELL)}`;
  }

  update(p: THREE.Vector3) {
    let best: Interactable | null = null, bestScore = Infinity, bestLabel = '';
    const consider = (i: Interactable) => {
      if (i.track) {
        const t = i.track();
        if (!t) return;
        i.pos.copy(t);
      }
      const dx = i.pos.x - p.x, dz = i.pos.z - p.z, dy = Math.abs(i.pos.y - p.y);
      const d = Math.hypot(dx, dz);
      if (d > i.radius || dy > 3) return;
      const label = i.label();
      if (!label) return;
      const pr = typeof i.priority === 'function' ? i.priority() : i.priority ?? 0;
      const score = d - pr * 10;
      if (score < bestScore) { bestScore = score; best = i; bestLabel = label; }
    };
    const cx = Math.floor(p.x / Interactions.CELL), cz = Math.floor(p.z / Interactions.CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) this.grid.get(`${cx + dx},${cz + dz}`)?.forEach(consider);
    this.dynamic.forEach(consider);
    this.current = best;
    this.currentLabel = bestLabel;
  }

  /** Static interactables within a radius (for minimap icons). */
  near(p: THREE.Vector3, r: number) {
    const out: Interactable[] = [];
    const n = Math.ceil(r / Interactions.CELL);
    const cx = Math.floor(p.x / Interactions.CELL), cz = Math.floor(p.z / Interactions.CELL);
    for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
      for (const i of this.grid.get(`${cx + dx},${cz + dz}`) ?? []) if (i.pos.distanceTo(p) < r) out.push(i);
    }
    return out;
  }
}
