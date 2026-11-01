import * as THREE from 'three';
import { RAIL, VEHICLE_SPECS, type OwnedVehicle } from '@ml/shared';
import type { ActionName } from '../characters/AnimatedCharacter.ts';
import type { Input } from '../engine/Input.ts';
import type { Physics } from '../engine/Physics.ts';
import type { CameraRig } from '../player/CameraRig.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import type { RoadNetwork } from '../world/RoadNetwork.ts';
import type { Traffic } from '../world/Traffic.ts';
import type { Trains } from '../world/Trains.ts';
import { buildVehicle, type VehicleKind, type VehicleModel } from '../world/vehicleModels.ts';
import type { Interactions } from './Interactions.ts';
import type { PlayerState } from './PlayerState.ts';

export type Mode = 'walk' | 'train' | 'drive' | 'ride';

export interface TransportHost {
  scene: THREE.Scene;
  physics: Physics;
  player: LocalPlayer;
  rig: CameraRig;
  input: Input;
  state: PlayerState;
  inter: Interactions;
  trains: Trains;
  roads: RoadNetwork;
  traffic: Traffic;
  notify: (text: string, kind?: string) => void;
  groundAt: (x: number, z: number, fromY?: number) => number;
  gameMinutes: () => number;
}

interface Parked {
  v: OwnedVehicle;
  group: THREE.Group;
}

export interface RideType { id: 'auto' | 'go'; name: string; kind: VehicleKind; base: number; perKm: number; speed: number }
export const RIDE_TYPES: RideType[] = [
  { id: 'auto', name: 'Auto', kind: 'auto', base: 26, perKm: 17, speed: 11 },
  { id: 'go', name: 'Uber Go', kind: 'taxi', base: 60, perKm: 24, speed: 14 },
];

/** Trains, own vehicles and ride-hailing. Owns the player while they're not walking. */
export class Transport {
  mode: Mode = 'walk';
  private parked = new Map<string, Parked>();
  // train
  private ride?: { key: string; car: number; side: number; along: number; line: string };
  // driving
  private drive?: { v: OwnedVehicle; group: THREE.Group; model: VehicleModel; speed: number; yaw: number; pos: THREE.Vector3; steer: number; dist: number };
  // ride-hail
  private hail?: {
    type: RideType; dest: THREE.Vector3; destName: string; group: THREE.Group; model: VehicleModel;
    route: number[]; cum: number[]; s: number; phase: 'coming' | 'waiting' | 'riding'; pos: THREE.Vector3; yaw: number; fareKm: number;
  };
  private trainPose = { pos: new THREE.Vector3(), yaw: 0, right: new THREE.Vector3() };
  /** Pressing E while moving brakes to a stop, then gets out. */
  private exitRequested = false;
  private lastLookTime = 0;

  constructor(private h: TransportHost) {
    h.state.onChange(() => this.syncParked());
    this.syncParked();
    h.inter.set({
      id: 'train_board', pos: new THREE.Vector3(), radius: 6, priority: 4,
      track: () => (this.mode === 'walk' ? h.player.position : null),
      label: () => {
        if (this.mode !== 'walk') return null;
        const b = h.trains.boardable(h.player.position, 3);
        if (!b) return null;
        const prof = h.trains.profile(b.train.line, b.train.dir);
        const line = h.trains.lines.get(b.train.line)!.data;
        return `Board ${line.name} local → ${prof.names[prof.names.length - 1]}`;
      },
      act: () => this.boardTrain(),
    });
  }

  /** Text for the activity animation field sent to the partner. */
  activity(): string | undefined {
    if (this.mode === 'drive' && this.drive) return `v:${this.drive.v.kind}:${this.drive.v.color.toString(16)}`;
    if (this.mode === 'ride' && this.hail?.phase === 'riding') return `v:${this.hail.type.kind}:0:p`;
    if (this.mode === 'train') return 'idle2';
    return undefined;
  }

  // ------------------------------------------------------------------ parked vehicles
  private syncParked() {
    const owned = this.h.state.save.vehicles ?? [];
    for (const [id, p] of this.parked) {
      if (!owned.find((v) => v.id === id) || this.drive?.v.id === id) {
        this.h.scene.remove(p.group);
        this.parked.delete(id);
        this.h.inter.remove(`veh_${id}`);
      }
    }
    for (const v of owned) {
      if (this.parked.has(v.id) || this.drive?.v.id === v.id) continue;
      const { group } = buildVehicle(v.kind, v.color);
      group.position.set(v.x, this.h.groundAt(v.x, v.z) + 0.04, v.z);
      group.rotation.y = v.yaw;
      this.h.scene.add(group);
      this.parked.set(v.id, { v, group });
      const spec = VEHICLE_SPECS[v.kind];
      this.h.inter.set({
        id: `veh_${v.id}`, pos: group.position, radius: v.kind === 'scooter' ? 2.2 : 3.2, priority: 3,
        label: () => (this.mode === 'walk' ? `${v.kind === 'scooter' ? 'Ride' : 'Drive'} your ${spec.name.replace('Used ', '')} (fuel ${v.fuel.toFixed(1)} L)` : null),
        act: () => this.startDriving(v.id),
      });
    }
  }

  vehicleLocations() {
    return [...this.parked.values()].map((p) => ({ x: p.group.position.x, z: p.group.position.z, kind: p.v.kind }));
  }

  // ------------------------------------------------------------------ trains
  private async boardTrain() {
    const b = this.h.trains.boardable(this.h.player.position, 3);
    if (!b) return;
    const doors = [-RAIL.carLength / 2 + 3.5, 0, RAIL.carLength / 2 - 3.5];
    const along = doors.reduce((best, d) => (Math.abs(d - b.along) < Math.abs(best - b.along) ? d : best), 0);
    this.ride = { key: b.train.key, car: b.car, side: b.side, along, line: b.train.line };
    this.mode = 'train';
    const prof = this.h.trains.profile(b.train.line, b.train.dir);
    await this.h.state.act({ k: 'ride', line: b.train.line, station: prof.names[b.train.atStop], phase: 'board' });
    this.h.notify('You squeeze into the doorway. Hold on tight! (E at a stop to get off, J to skip to the next stop)');
  }

  private trainInfo() {
    if (!this.ride) return null;
    const t = this.h.trains.find(this.ride.key);
    if (!t) return null;
    const prof = this.h.trains.profile(t.line, t.dir);
    return { t, prof };
  }

  private alight(skipTo?: number) {
    const info = this.trainInfo();
    const ride = this.ride!;
    let station = '';
    if (info && skipTo === undefined) {
      this.h.trains.carPose(info.t, ride.car, this.trainPose);
      station = info.prof.names[info.t.atStop];
      const p = this.trainPose.pos.clone().addScaledVector(this.trainPose.right, ride.side * (RAIL.carLength * 0 + 3.2));
      p.y = this.h.groundAt(p.x, p.z, 3) + 0.05;
      this.h.player.teleport(p);
    } else if (info && skipTo !== undefined) {
      // Fast travel: step off at a later stop as if the ride happened
      const line = this.h.trains.lines.get(info.t.line)!;
      station = info.prof.names[skipTo];
      const s = line.path.sample(info.prof.stopD[skipTo]);
      const right = { x: -s.tz * info.t.dir, z: s.tx * info.t.dir };
      const p = new THREE.Vector3(s.x + right.x * (2.2 + 3.2 * ride.side), 3, s.z + right.z * (2.2 + 3.2 * ride.side));
      p.y = this.h.groundAt(p.x, p.z, 3) + 0.05;
      this.h.player.teleport(p);
    }
    this.mode = 'walk';
    this.ride = undefined;
    this.h.player.character.setAction(null);
    if (station) this.h.state.act({ k: 'ride', line: ride.line, station, phase: 'alight' });
  }

  // ------------------------------------------------------------------ driving
  private startDriving(id: string) {
    const p = this.parked.get(id);
    if (!p) return;
    const v = p.v;
    if (v.fuel <= 0.05) this.h.notify('Tank is empty! Push it to a petrol pump… or buy fuel nearby.', 'warn');
    this.h.scene.remove(p.group);
    this.parked.delete(id);
    this.h.inter.remove(`veh_${id}`);
    const { group, model } = buildVehicle(v.kind, v.color);
    this.h.scene.add(group);
    this.drive = { v: { ...v }, group, model, speed: 0, yaw: v.yaw, pos: new THREE.Vector3(v.x, this.h.groundAt(v.x, v.z), v.z), steer: 0, dist: 0 };
    this.mode = 'drive';
    this.h.rig.distance = v.kind === 'scooter' ? 4.5 : 7;
    this.h.rig.yaw = v.yaw;
    this.h.notify(`${v.kind === 'scooter' ? 'Riding' : 'Driving'} · W/S throttle & brake · A/D steer · Space handbrake · E to get out`);
  }

  private stopDriving() {
    const d = this.drive!;
    const side = new THREE.Vector3(Math.cos(d.yaw), 0, -Math.sin(d.yaw)).multiplyScalar(d.model.width / 2 + 0.8);
    const exit = d.pos.clone().add(side);
    exit.y = this.h.groundAt(exit.x, exit.z, d.pos.y + 2) + 0.05;
    this.h.player.teleport(exit);
    this.h.player.character.setAction(null);
    this.h.scene.remove(d.group);
    const v = d.v;
    v.x = Math.round(d.pos.x * 100) / 100;
    v.z = Math.round(d.pos.z * 100) / 100;
    v.yaw = d.yaw;
    this.h.state.act({ k: 'park', id: v.id, x: v.x, z: v.z, yaw: v.yaw, fuel: v.fuel }, true);
    // Show it parked immediately (the server echo will confirm)
    const local = this.h.state.save.vehicles.find((x) => x.id === v.id);
    if (local) Object.assign(local, v);
    this.drive = undefined;
    this.mode = 'walk';
    this.h.rig.distance = 4.2;
    this.syncParked();
  }

  private updateDriving(dt: number) {
    const d = this.drive!;
    const spec = VEHICLE_SPECS[d.v.kind];
    const inp = this.h.input;
    const throttle = inp.move.y, steerIn = -inp.move.x;
    const hasFuel = d.v.fuel > 0;
    const accel = d.v.kind === 'scooter' ? 3.2 : 3.6;
    if (throttle > 0 && hasFuel) d.speed += accel * throttle * dt * (1 - Math.max(0, d.speed) / spec.top);
    else if (throttle < 0) d.speed += (d.speed > 0.5 ? -9 : -2.5) * -throttle * dt;
    else d.speed -= Math.sign(d.speed) * Math.min(Math.abs(d.speed), 1.4 * dt);
    if (inp.jumpHeld || this.exitRequested) d.speed -= Math.sign(d.speed) * Math.min(Math.abs(d.speed), 12 * dt);
    d.speed = Math.max(-5, Math.min(spec.top, d.speed));
    const maxSteer = 0.6 / (1 + Math.abs(d.speed) * 0.08);
    d.steer += (steerIn * maxSteer - d.steer) * Math.min(1, dt * 6);
    const wheelbase = d.model.length * 0.62;
    d.yaw += (d.speed / wheelbase) * Math.tan(d.steer) * dt;

    // Collisions: rays ahead (or behind) against the city, and footprints of traffic
    const dir = new THREE.Vector3(Math.sin(d.yaw), 0, Math.cos(d.yaw)).multiplyScalar(Math.sign(d.speed) || 1);
    const step = Math.abs(d.speed) * dt;
    const reach = d.model.length / 2 + 0.3 + step;
    const side = new THREE.Vector3(dir.z, 0, -dir.x).multiplyScalar(d.model.width / 2 - 0.1);
    let blocked = false;
    for (const off of [0, 1, -1]) {
      const o = d.pos.clone().addScaledVector(side, off);
      if (this.h.physics.castRay(o.x, d.pos.y + 0.7, o.z, dir.x, 0, dir.z, reach, this.h.player.collider) < reach) blocked = true;
    }
    if (!blocked) {
      for (const f of this.h.traffic.footprints()) {
        const dx = f.x - (d.pos.x + dir.x * reach * 0.6), dz = f.z - (d.pos.z + dir.z * reach * 0.6);
        if (Math.hypot(dx, dz) < (f.len + d.model.length) / 2.4) { blocked = true; break; }
      }
    }
    if (blocked) {
      if (Math.abs(d.speed) > 6) this.h.notify('Crash! Watch the road.', 'warn');
      d.speed = -d.speed * 0.25;
    } else {
      d.pos.addScaledVector(dir, step);
      d.dist += step;
    }
    const gy = this.h.groundAt(d.pos.x, d.pos.z, d.pos.y + 1.5);
    d.pos.y += (gy - d.pos.y) * Math.min(1, dt * 10);
    // Fuel
    d.v.fuel = Math.max(0, d.v.fuel - (step / 1000) / spec.mileage);
    if (d.v.fuel === 0 && hasFuel) this.h.notify('Out of petrol!', 'warn');

    d.group.position.copy(d.pos);
    d.group.rotation.y = d.yaw;
    // Lean the scooter into turns
    d.group.rotation.z = d.v.kind === 'scooter' ? -d.steer * Math.min(1, Math.abs(d.speed) / 8) * 0.5 : 0;
    const seat = d.model.seats[0].clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, d.yaw).add(d.pos);
    this.h.player.carry(dt, seat, d.yaw, d.v.kind === 'scooter' ? 'sit' : 'sit');
    this.followCamera(dt, d.pos, d.yaw, d.v.kind === 'scooter' ? 1.5 : 1.6, Math.abs(d.speed));
  }

  /** Gentle auto-chase: swing the camera behind the vehicle when the player isn't looking around. */
  private followCamera(dt: number, pos: THREE.Vector3, yaw: number, eye: number, speed: number) {
    if (performance.now() - this.lastLookTime > 1500 && speed > 1) {
      const dy = Math.atan2(Math.sin(yaw - this.h.rig.yaw), Math.cos(yaw - this.h.rig.yaw));
      this.h.rig.yaw += dy * Math.min(1, dt * 2.5);
    }
    this.h.rig.update(dt, pos, eye, this.h.player.collider);
  }

  noteLook(dx: number, dy: number) {
    if (Math.abs(dx) + Math.abs(dy) > 0.5) this.lastLookTime = performance.now();
  }

  /** Petrol pump nearby (driving only). */
  refuelHere() {
    if (!this.drive) return;
    const room = VEHICLE_SPECS[this.drive.v.kind].tank - this.drive.v.fuel;
    this.h.state.act({ k: 'refuel', id: this.drive.v.id, litres: room }).then((r) => {
      if (r.ok && this.drive) this.drive.v.fuel += room;
    });
  }

  get driving() {
    return this.drive;
  }

  // ------------------------------------------------------------------ ride hailing
  quote(type: RideType, dest: THREE.Vector3) {
    const r = this.h.roads.route(this.h.player.position, dest);
    if (!r) return null;
    const km = r.length / 1000;
    return { km, fare: Math.round(type.base + type.perKm * km), minutes: Math.max(2, Math.round((r.length / type.speed) / 2)) };
  }

  requestRide(type: RideType, dest: THREE.Vector3, destName: string) {
    if (this.hail) this.cancelRide();
    if (this.mode !== 'walk') return this.h.notify('Finish your current trip first.', 'warn');
    const p = this.h.player.position;
    // Driver starts ~250 m away on a road and drives to you
    const ang = Math.random() * Math.PI * 2;
    const from = new THREE.Vector3(p.x + Math.cos(ang) * 250, 0, p.z + Math.sin(ang) * 250);
    const route = this.h.roads.route(from, p);
    if (!route) return this.h.notify('No drivers near you right now.', 'warn');
    const { group, model } = buildVehicle(type.kind);
    this.h.scene.add(group);
    const cum = [0];
    for (let i = 2; i < route.pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(route.pts[i] - route.pts[i - 2], route.pts[i + 1] - route.pts[i - 1]));
    const destRoute = this.h.roads.route(p, dest);
    this.hail = {
      type, dest, destName, group, model, route: route.pts.slice(2), cum: cum.slice(1).map((c) => c - cum[1]), s: 0, phase: 'coming',
      pos: new THREE.Vector3(route.pts[2], 0, route.pts[3]), yaw: 0, fareKm: (destRoute?.length ?? 0) / 1000,
    };
    const eta = Math.max(1, Math.round(route.length / 14 / 2));
    this.h.notify(`${type.name} booked! Driver Ramesh is ${eta} min away. Fare ~₹${Math.round(type.base + type.perKm * this.hail.fareKm)}.`);
    this.h.inter.set({
      id: 'hail', pos: this.hail.pos, radius: 3.5, priority: 4,
      label: () => (this.hail?.phase === 'waiting' && this.mode === 'walk' ? `Get in the ${type.name}` : null),
      act: () => this.startHailRide(),
    });
  }

  cancelRide() {
    if (!this.hail) return;
    this.h.scene.remove(this.hail.group);
    this.h.inter.remove('hail');
    if (this.mode === 'ride') this.mode = 'walk';
    this.hail = undefined;
  }

  private startHailRide() {
    const hl = this.hail!;
    const r = this.h.roads.route(hl.pos, hl.dest);
    if (!r) {
      this.h.notify('Driver: "Arre, no road goes there, boss."', 'warn');
      return this.cancelRide();
    }
    hl.route = r.pts;
    hl.cum = [0];
    for (let i = 2; i < r.pts.length; i += 2) hl.cum.push(hl.cum[hl.cum.length - 1] + Math.hypot(r.pts[i] - r.pts[i - 2], r.pts[i + 1] - r.pts[i - 1]));
    hl.s = 0;
    hl.phase = 'riding';
    hl.fareKm = r.length / 1000;
    this.mode = 'ride';
    this.h.rig.distance = 7;
    this.h.notify(`Heading to ${hl.destName}. (J to skip the ride)`);
  }

  private finishHailRide() {
    const hl = this.hail!;
    const fare = Math.round(hl.type.base + hl.type.perKm * hl.fareKm);
    this.h.state.act({ k: 'fare', amount: fare, text: `${hl.type.name} to ${hl.destName}` });
    const exit = hl.pos.clone().add(new THREE.Vector3(Math.cos(hl.yaw), 0, -Math.sin(hl.yaw)).multiplyScalar(-(hl.model.width / 2 + 0.8)));
    exit.y = this.h.groundAt(exit.x, exit.z, 3) + 0.05;
    this.h.player.teleport(exit);
    this.h.player.character.setAction(null);
    this.mode = 'walk';
    this.h.rig.distance = 4.2;
    const g = hl.group;
    this.h.inter.remove('hail');
    this.hail = undefined;
    setTimeout(() => this.h.scene.remove(g), 4000);
  }

  private moveAlong(hl: NonNullable<Transport['hail']>, dt: number, speed: number) {
    hl.s = Math.min(hl.cum[hl.cum.length - 1], hl.s + speed * dt);
    let i = 0;
    while (i < hl.cum.length - 2 && hl.cum[i + 1] < hl.s) i++;
    const seg = hl.cum[i + 1] - hl.cum[i] || 1;
    const f = (hl.s - hl.cum[i]) / seg;
    const ax = hl.route[i * 2], az = hl.route[i * 2 + 1], bx = hl.route[i * 2 + 2] ?? ax, bz = hl.route[i * 2 + 3] ?? az;
    const tx = (bx - ax) / seg, tz = (bz - az) / seg;
    // Keep left of the centreline
    const x = ax + (bx - ax) * f + tz * 1.6, z = az + (bz - az) * f - tx * 1.6;
    const yaw = Math.atan2(tx, tz);
    hl.yaw += Math.atan2(Math.sin(yaw - hl.yaw), Math.cos(yaw - hl.yaw)) * Math.min(1, dt * 6);
    hl.pos.set(x, this.h.groundAt(x, z, 3) + 0.04, z);
    hl.group.position.copy(hl.pos);
    hl.group.rotation.y = hl.yaw;
    return hl.s >= hl.cum[hl.cum.length - 1] - 0.5;
  }

  // ------------------------------------------------------------------ per frame
  /** Returns true when transport is controlling the player this frame. */
  update(dt: number, usePressed: boolean, skipPressed: boolean): boolean {
    // Ride-hail car approaching or waiting
    const hl = this.hail;
    if (hl && hl.phase === 'coming') {
      const far = hl.cum[hl.cum.length - 1] - hl.s > 400;
      if (this.moveAlong(hl, dt, far ? 25 : 11)) {
        hl.phase = 'waiting';
        this.h.notify(`Your ${hl.type.name} has arrived. Walk up and get in.`, 'info');
      }
    }
    if (hl && hl.phase === 'waiting' && hl.pos.distanceTo(this.h.player.position) > 120) {
      this.h.notify('Driver cancelled: you walked away.', 'warn');
      this.cancelRide();
    }

    switch (this.mode) {
      case 'walk':
        return false;
      case 'train': {
        const info = this.trainInfo();
        if (!info) {
          // The train finished its run: you got off at the terminus
          this.alight();
          return false;
        }
        const pose = this.h.trains.carPose(info.t, this.ride!.car, this.trainPose);
        const fwd = new THREE.Vector3(Math.sin(pose.yaw), 0, Math.cos(pose.yaw));
        const feet = pose.pos.clone().addScaledVector(fwd, this.ride!.along).addScaledVector(pose.right, this.ride!.side * 1.62);
        feet.y = 1.05;
        this.h.player.carry(dt, feet, pose.yaw + (this.ride!.side > 0 ? Math.PI / 2 : -Math.PI / 2) * 0.35, 'idle2');
        this.h.rig.update(dt, feet, this.h.player.character.height * 0.93, this.h.player.collider);
        if (usePressed && info.t.atStop >= 0) this.alight();
        else if (skipPressed) this.alight(Math.min(info.t.nextStop + (info.t.atStop >= 0 ? 1 : 0), info.prof.names.length - 1));
        return true;
      }
      case 'drive':
        if (usePressed) this.exitRequested = true;
        this.updateDriving(dt);
        if (this.exitRequested && Math.abs(this.drive!.speed) < 0.4) {
          this.exitRequested = false;
          this.stopDriving();
        }
        return true;
      case 'ride': {
        const r = this.hail!;
        const arrived = skipPressed || this.moveAlong(r, dt, r.type.speed * (r.cum[r.cum.length - 1] - r.s > 300 ? 1.6 : 1));
        if (skipPressed) {
          r.s = r.cum[r.cum.length - 1];
          this.moveAlong(r, 0, 0);
        }
        const seat = r.model.seats[1].clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, r.yaw).add(r.pos);
        this.h.player.carry(dt, seat, r.yaw, 'sit');
        this.followCamera(dt, r.pos, r.yaw, 1.5, r.type.speed);
        if (arrived) this.finishHailRide();
        return true;
      }
    }
  }

  /** Objective-style text for the HUD while travelling. */
  status(): { title: string; text: string; extra: string } | null {
    if (this.mode === 'train') {
      const info = this.trainInfo();
      if (!info) return null;
      const line = this.h.trains.lines.get(info.t.line)!.data;
      const term = info.prof.names[info.prof.names.length - 1];
      if (info.t.atStop >= 0) return { title: `${line.name} → ${term}`, text: `At ${info.prof.names[info.t.atStop]} · leaving in ${Math.ceil(info.t.leavesIn)} s`, extra: 'E: get off · J: skip to next stop' };
      return { title: `${line.name} → ${term}`, text: `Next station: ${info.prof.names[info.t.nextStop]}`, extra: 'J: skip to next stop' };
    }
    if (this.mode === 'drive' && this.drive) {
      const spec = VEHICLE_SPECS[this.drive.v.kind];
      return { title: spec.name, text: `${Math.round(Math.abs(this.drive.speed) * 3.6)} km/h`, extra: `Fuel ${this.drive.v.fuel.toFixed(1)} / ${spec.tank} L · E to get out` };
    }
    if (this.mode === 'ride' && this.hail) {
      const left = (this.hail.cum[this.hail.cum.length - 1] - this.hail.s) / 1000;
      return { title: `${this.hail.type.name} to ${this.hail.destName}`, text: `${left.toFixed(1)} km to go`, extra: 'J: skip ride' };
    }
    if (this.hail?.phase === 'coming') return { title: this.hail.type.name, text: 'Driver is on the way…', extra: '' };
    if (this.hail?.phase === 'waiting') return { title: this.hail.type.name, text: 'Your ride is here', extra: '' };
    return null;
  }

  waypoint(): THREE.Vector3 | null {
    if (this.hail && this.hail.phase !== 'riding') return this.hail.pos;
    if (this.hail?.phase === 'riding') return this.hail.dest;
    return null;
  }
}

export type { ActionName };
