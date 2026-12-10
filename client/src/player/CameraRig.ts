import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Physics } from '../engine/Physics.ts';
import type { ViewMode } from '@ml/shared';

/** Third-person orbit camera with wall collision, plus a first-person mode. */
export class CameraRig {
  yaw = Math.PI;
  pitch = 0.25;
  distance = 4.2;
  mode: ViewMode = 'third';
  private current = new THREE.Vector3();
  private focus = new THREE.Vector3();
  private initialized = false;

  constructor(readonly camera: THREE.PerspectiveCamera, private physics: Physics) {}

  /** Player settings (menu): how fast the view turns, and whether pushing up looks down. */
  lookSpeed = 1;
  invertY = false;
  /** True when (x, z) is inside a building footprint (Game sets it from ChunkManager.insideBuilding). */
  inside?: (x: number, z: number) => boolean;

  /** dx/dy: look delta in pixels. */
  look(dx: number, dy: number, sensitivity = 0.0025) {
    sensitivity *= this.lookSpeed;
    this.yaw -= dx * sensitivity;
    this.pitch += dy * sensitivity * (this.mode === 'first' ? -1 : 1) * (this.invertY ? -1 : 1);
    if (this.mode === 'first') this.pitch = THREE.MathUtils.clamp(this.pitch, -1.35, 1.35);
    else this.pitch = THREE.MathUtils.clamp(this.pitch, -0.6, 1.35);
  }

  zoom(steps: number) {
    this.distance = THREE.MathUtils.clamp(this.distance * (1 + steps * 0.12), 1.6, 14);
  }

  toggle() {
    this.mode = this.mode === 'third' ? 'first' : 'third';
    this.pitch = this.mode === 'first' ? 0 : 0.25;
  }

  /** Moves the camera with a moving floor (a train), so smoothing doesn't leave it behind. */
  shift(dx: number, dy: number, dz: number) {
    this.focus.x += dx; this.focus.y += dy; this.focus.z += dz;
    this.current.x += dx; this.current.y += dy; this.current.z += dz;
  }

  /**
   * `limit`, when given: the farthest the camera may sit from `origin` along `dir` (keeps it inside a
   * train car, whose walls have no collider).
   */
  update(dt: number, target: THREE.Vector3, eyeHeight: number, exclude: RAPIER.Collider, limit?: (origin: THREE.Vector3, dir: THREE.Vector3) => number) {
    if (this.mode === 'first') {
      this.camera.position.set(target.x, target.y + eyeHeight, target.z);
      // Look direction: forward = (sin yaw, 0, cos yaw), pitch up = positive
      const cp = Math.cos(this.pitch);
      this.camera.lookAt(
        target.x + Math.sin(this.yaw) * cp,
        target.y + eyeHeight + Math.sin(this.pitch),
        target.z + Math.cos(this.yaw) * cp,
      );
      this.initialized = false;
      return;
    }

    const k = this.initialized ? 1 - Math.exp(-dt * 18) : 1;
    this.focus.lerp(new THREE.Vector3(target.x, target.y + eyeHeight * 0.92, target.z), this.initialized ? 1 - Math.exp(-dt * 25) : 1);

    // Camera sits behind the look direction
    const cp = Math.cos(this.pitch);
    const dir = new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    // Over-the-shoulder offset to the right
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    // The shoulder offset must not poke through a wall beside the player.
    const shoulder = this.physics.castRay(this.focus.x, this.focus.y, this.focus.z, right.x, 0, right.z, 0.55, exclude);
    const origin = this.focus.clone().addScaledVector(right, Math.min(0.35, Math.max(0, shoulder - 0.2)));
    const hit = this.physics.castRay(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, this.distance + 0.25, exclude);
    let dist = Math.max(0.3, Math.min(this.distance, hit - 0.25, limit ? limit(origin, dir) : Infinity));
    const desired = origin.clone().addScaledVector(dir, dist);
    // Never end up inside a building's footprint (the walls are culled there and show floating ledges): pull in until outside.
    // (Not when the player is in one themselves, e.g. on a roof or balcony.)
    const playerIn = !!this.inside?.(target.x, target.z);
    const blocked = (p: THREE.Vector3) => !playerIn && !!this.inside?.(p.x, p.z);
    for (let i = 0; i < 6 && dist > 0.3 && blocked(desired); i++) {
      dist = Math.max(0.3, dist * 0.6);
      desired.copy(origin).addScaledVector(dir, dist);
    }
    // Snap in quickly when blocked, ease out when free
    if (dist < this.current.distanceTo(origin)) this.current.copy(desired);
    else this.current.lerp(desired, k);
    if (!this.initialized || blocked(this.current)) this.current.copy(desired);
    this.initialized = true;

    this.camera.position.copy(this.current);
    this.camera.lookAt(origin.x - dir.x, origin.y - dir.y * 0.4, origin.z - dir.z);
  }
}
