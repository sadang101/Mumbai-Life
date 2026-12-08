import * as THREE from 'three';
import type { Physics } from '../../engine/Physics.ts';
import { LANDMARKS } from './registry.ts';
import type { BuiltLandmark, LandmarkCtx, LandmarkDef } from './types.ts';

/**
 * Builds each landmark (registry.ts) the first time you come within its radius, one per frame, and keeps
 * it: there are only a handful and they are seen from far away. Adds their collision boxes and meshes in
 * world space, and ticks them (night lights).
 */
export class Landmarks {
  private built = new Map<string, BuiltLandmark>();
  private failed = new Set<string>();

  constructor(private scene: THREE.Scene, private physics: Physics, private ctx: LandmarkCtx, private defs: LandmarkDef[] = LANDMARKS) {}

  update(player: THREE.Vector3, dt: number, night: number) {
    let next: LandmarkDef | null = null, best = Infinity;
    for (const d of this.defs) {
      if (this.built.has(d.id) || this.failed.has(d.id)) continue;
      const dist = Math.hypot(d.site.x - player.x, d.site.z - player.z);
      if (dist < (d.radius ?? 1600) && dist < best) {
        best = dist;
        next = d;
      }
    }
    if (next) this.build(next);
    for (const b of this.built.values()) b.tick?.(dt, night);
  }

  /** Landmarks built so far (for tests and the dev overlay). */
  get names() {
    return [...this.built.keys()];
  }

  private build(d: LandmarkDef) {
    let b: BuiltLandmark;
    try {
      b = d.build(d.site, this.ctx);
    } catch (e) {
      // One broken model must not take the city down with it.
      console.error(`landmark ${d.id} failed to build`, e);
      this.failed.add(d.id);
      return;
    }
    const { x, z, yaw } = d.site;
    b.group.name = `landmark ${d.id}`;
    b.group.position.set(x, 0, z);
    b.group.rotation.y = yaw;
    this.scene.add(b.group);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    for (const s of b.solids ?? []) {
      this.physics.addStaticBox(x + s.x * cos + s.z * sin, s.y, z - s.x * sin + s.z * cos, s.hx, s.hy, s.hz, yaw + (s.yaw ?? 0));
    }
    for (const m of b.meshes ?? []) {
      const v = new Float32Array(m.vertices.length);
      for (let i = 0; i < v.length; i += 3) {
        const lx = m.vertices[i], ly = m.vertices[i + 1], lz = m.vertices[i + 2];
        v[i] = x + lx * cos + lz * sin;
        v[i + 1] = ly;
        v[i + 2] = z - lx * sin + lz * cos;
      }
      this.physics.addStaticMesh(v, m.indices);
    }
    this.built.set(d.id, b);
  }
}
