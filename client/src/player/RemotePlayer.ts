import * as THREE from 'three';
import { NET_INTERP_DELAY_MS, type PlayerPublic, type PlayerSnap } from '@ml/shared';
import { nameTag } from './Character.ts';
import type { ActionName, AnimatedCharacter } from '../characters/AnimatedCharacter.ts';
import { buildVehicle, type VehicleKind, type VehicleModel } from '../world/vehicleModels.ts';

interface Sample {
  t: number;
  p: THREE.Vector3;
  r: number;
  a: PlayerSnap['a'];
}

/** The other human player, rendered slightly in the past and interpolated between snapshots. */
export class RemotePlayer {
  readonly position = new THREE.Vector3();
  yaw = 0;
  private samples: Sample[] = [];
  private tag: THREE.Sprite;
  private speed = 0;
  /** Vehicle shown under the partner while they drive or ride ("v:kind:colorhex[:p]"). */
  private vehicle: { key: string; group: THREE.Group; model: VehicleModel; passenger: boolean } | null = null;

  constructor(readonly info: PlayerPublic, readonly character: AnimatedCharacter) {
    this.tag = nameTag(info.displayName, info.id === 'anna' ? '#ff9ac6' : '#8cc8ff');
    this.tag.position.y = this.character.height + 0.35;
    this.character.root.add(this.tag);
  }

  push(s: PlayerSnap) {
    // Activity animations (phone out, sitting...) and vehicles come with every snapshot
    if (s.x?.startsWith('v:')) {
      this.character.setAction('sit');
      this.setVehicle(s.x);
    } else {
      this.setVehicle(null);
      this.character.setAction((s.x as ActionName | undefined) ?? null);
    }
    const sample = { t: performance.now(), p: new THREE.Vector3(...s.p), r: s.r, a: s.a };
    if (!this.samples.length) {
      this.position.copy(sample.p);
      this.yaw = s.r;
    }
    this.samples.push(sample);
    if (this.samples.length > 30) this.samples.shift();
  }

  update(dt: number) {
    const renderT = performance.now() - NET_INTERP_DELAY_MS;
    const s = this.samples;
    if (!s.length) return;
    const prev = this.position.clone();
    let i = s.length - 1;
    while (i > 0 && s[i - 1].t > renderT) i--;
    if (i === 0 || s[i].t <= renderT) {
      // Out of range: hold the closest sample
      const last = s[i];
      this.position.lerp(last.p, 1 - Math.exp(-dt * 10));
      this.yaw = lerpAngle(this.yaw, last.r, 1 - Math.exp(-dt * 10));
      this.character.setAnim(last.a);
    } else {
      const a = s[i - 1], b = s[i];
      const f = (renderT - a.t) / Math.max(1, b.t - a.t);
      this.position.lerpVectors(a.p, b.p, f);
      this.yaw = lerpAngle(a.r, b.r, f);
      this.character.setAnim(f < 0.5 ? a.a : b.a);
    }
    // Smooth the measured speed; per-frame deltas of interpolated motion are noisy.
    const raw = Math.hypot(this.position.x - prev.x, this.position.z - prev.z) / Math.max(dt, 1e-4);
    this.speed += (Math.min(raw, 12) - this.speed) * (1 - Math.exp(-dt * 8));
    this.character.update(dt, this.speed);
    this.character.root.position.copy(this.position);
    this.character.root.rotation.y = this.yaw;
    if (this.vehicle) {
      // The snapshot position is the seat; put the vehicle under it
      const seat = this.vehicle.model.seats[this.vehicle.passenger ? 1 : 0].clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw);
      this.vehicle.group.position.copy(this.position).sub(seat);
      this.vehicle.group.rotation.y = this.yaw;
    }
  }

  private setVehicle(key: string | null) {
    if (this.vehicle?.key === key) return;
    if (this.vehicle) {
      this.vehicle.group.removeFromParent();
      this.vehicle = null;
    }
    if (!key) return;
    const [, kind, color, p] = key.split(':');
    const { group, model } = buildVehicle(kind as VehicleKind, color && color !== '0' ? parseInt(color, 16) : undefined);
    this.character.root.parent?.add(group);
    this.vehicle = { key, group, model, passenger: p === 'p' };
  }

  dispose() {
    this.setVehicle(null);
    this.character.dispose();
    this.character.root.remove(this.tag);
    this.tag.material.map?.dispose();
    this.tag.material.dispose();
  }
}

function lerpAngle(a: number, b: number, f: number) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * f;
}
