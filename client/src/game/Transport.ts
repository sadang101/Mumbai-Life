import * as THREE from 'three';
import { RAIL, VEHICLE_SPECS, type OwnedVehicle } from '@ml/shared';
import type { ActionName } from '../characters/AnimatedCharacter.ts';
import type { Input } from '../engine/Input.ts';
import type { Physics } from '../engine/Physics.ts';
import type { CameraRig } from '../player/CameraRig.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import type { RoadNetwork } from '../world/RoadNetwork.ts';
import type { Traffic } from '../world/Traffic.ts';
import { TRAIN_FLOOR, type CarPose, type Trains } from '../world/Trains.ts';
import { DOOR_Z, seatSpots, type Spot } from '../world/trainInterior.ts';
import { SIT_HIP, buildVehicle, type VehicleKind, type VehicleModel } from '../world/vehicleModels.ts';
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

/** What you can drive: an owned vehicle, or your bicycle (always yours, nothing to buy or fuel). */
type DriveVehicle = Omit<OwnedVehicle, 'kind'> & { kind: OwnedVehicle['kind'] | 'bicycle' };
/** The bicycle: ~27 km/h cruising, ~34 pedalling hard. */
const BIKE = { name: 'Bicycle', top: 7.5, sprint: 9.5, tank: 0, mileage: 1 };
const specOf = (kind: DriveVehicle['kind']) => (kind === 'bicycle' ? BIKE : VEHICLE_SPECS[kind]);

export interface RideType { id: 'auto' | 'go'; name: string; kind: VehicleKind; base: number; perKm: number; speed: number }
export const RIDE_TYPES: RideType[] = [
  { id: 'auto', name: 'Auto', kind: 'auto', base: 26, perKm: 17, speed: 11 },
  { id: 'go', name: 'Uber Go', kind: 'taxi', base: 60, perKm: 24, speed: 14 },
];

/** Trains, own vehicles and ride-hailing. Owns the player while they're not walking. */
export class Transport {
  mode: Mode = 'walk';
  private parked = new Map<string, Parked>();
  // train: where you stand in the car (x across, + = the train's right; z along, + = forward)
  private ride?: { key: string; car: number; line: string; lx: number; lz: number; yaw: number; seat: Spot | null; last: THREE.Vector3 | null; end: string };
  private seatSpots = seatSpots();
  private trainTip = 0;
  // driving
  private drive?: { v: DriveVehicle; group: THREE.Group; model: VehicleModel; speed: number; yaw: number; pos: THREE.Vector3; steer: number; dist: number };
  /** Where you left the bicycle (shown parked there until you ride it again). */
  private bikeParked: THREE.Group | null = null;
  private bikeTip = 0;
  // ride-hail
  private hail?: {
    type: RideType; dest: THREE.Vector3; destName: string; group: THREE.Group; model: VehicleModel;
    route: number[]; cum: number[]; s: number; phase: 'coming' | 'waiting' | 'riding'; pos: THREE.Vector3; yaw: number; fareKm: number;
  };
  private trainPose = { pos: new THREE.Vector3(), yaw: 0, right: new THREE.Vector3() };
  /** Pressing E while moving brakes to a stop, then gets out. */
  private exitRequested = false;

  /** The vehicle you are driving (where, which way, how big, how fast), or null. For hitting people. */
  get drivingBox() {
    const d = this.drive;
    if (!d) return null;
    return { x: d.pos.x, z: d.pos.z, yaw: d.yaw, len: d.model.length, wid: d.model.width, speed: d.speed, bike: d.v.kind === 'bicycle' };
  }

  /** How fast you are travelling right now, in m/s (0 on foot). For the engine sound. */
  get speedNow() {
    if (this.drive) return Math.abs(this.drive.speed);
    return this.mode === 'ride' ? 11 : 0;
  }

  /** A roadblock (or anything that must halt the car): speed to zero. */
  stopVehicle() {
    if (this.drive) this.drive.speed = 0;
  }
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
  /** E on the platform next to a standing train: in through the nearest door. */
  private boardTrain() {
    const b = this.h.trains.boardable(this.h.player.position, 3);
    if (!b) return;
    const door = DOOR_Z.reduce((best, d) => (Math.abs(d - b.along) < Math.abs(best - b.along) ? d : best), 0);
    this.enterTrain(b.train.key, b.train.line, b.car, b.side * 1.4, door);
  }

  private enterTrain(key: string, line: string, car: number, lx: number, lz: number) {
    const t = this.h.trains.find(key);
    if (!t) return;
    const prof = this.h.trains.profile(line, t.dir);
    this.ride = { key, car, line, lx, lz, yaw: lx > 0 ? -Math.PI / 2 : Math.PI / 2, seat: null, last: null, end: prof.names[prof.names.length - 1] };
    this.mode = 'train';
    const at = t.atStop >= 0 ? t.atStop : Math.max(0, t.nextStop - 1);
    this.h.state.act({ k: 'ride', line, station: prof.names[at], phase: 'board' });
    if (this.trainTip++ === 0) this.h.notify('In! Walk about with WASD, hang at the door if you dare. E: sit / get off at a stop · J: skip to the next stop');
  }

  private trainInfo() {
    if (!this.ride) return null;
    const t = this.h.trains.find(this.ride.key);
    if (!t) return null;
    const prof = this.h.trains.profile(t.line, t.dir);
    return { t, prof };
  }

  /**
   * Off the train. Through the door you are standing at (side +1 = the train's right, where the
   * platform is), or the nearest one on the platform side; `skipTo` steps off at a later stop instead.
   */
  private alight(skipTo?: number, side?: number) {
    const info = this.trainInfo();
    const ride = this.ride!;
    let station = '';
    const door = DOOR_Z.reduce((best, d) => (Math.abs(d - ride.lz) < Math.abs(best - ride.lz) ? d : best), 0);
    const out = side ?? (ride.lx < -1.2 ? -1 : 1);
    {
      // (No train any more: its run ended at the terminus; step out where the car last stood.)
      let pose = info ? this.h.trains.carPose(info.t, ride.car, this.trainPose) : this.trainPose;
      if (!info) station = ride.end;
      else if (skipTo !== undefined) {
        // Fast travel: step off at a later stop as if the ride happened (where this car will stand there).
        pose = this.h.trains.carPose({ ...info.t, d: info.prof.stopD[skipTo], atStop: skipTo }, ride.car, this.trainPose);
        station = info.prof.names[skipTo];
      } else if (info.t.atStop >= 0) station = info.prof.names[info.t.atStop];
      const fwd = new THREE.Vector3(Math.sin(pose.yaw), 0, Math.cos(pose.yaw));
      const p = pose.pos.clone().addScaledVector(fwd, door).addScaledVector(pose.right, out * 2.6);
      p.y = this.h.groundAt(p.x, p.z, 3) + 0.05;
      this.h.player.teleport(p);
    }
    this.mode = 'walk';
    this.ride = undefined;
    this.h.trains.exclude = null;
    this.h.player.character.setAction(null);
    this.h.player.character.setPose(null);
    if (station) this.h.state.act({ k: 'ride', line: ride.line, station, phase: 'alight' });
  }

  /** Inside the car: where you may stand. Doorway vestibules are open full width (to the door edge), between them only the aisle. */
  private static inCar(lx: number, lz: number) {
    if (Math.abs(lz) > RAIL.carLength / 2 - 0.35) return false;
    for (const d of DOOR_Z) {
      if (Math.abs(lz - d) < 0.62) return Math.abs(lx) <= 1.95;
      if (Math.abs(lz - d) < 0.95) return Math.abs(lx) <= 1.55;
    }
    return Math.abs(lx) <= 0.36;
  }

  /** Riding: walking about inside the moving car, sitting, hanging at the door, stepping or jumping off. */
  private updateTrain(dt: number, usePressed: boolean, skipPressed: boolean) {
    const info = this.trainInfo();
    const r = this.ride!;
    if (!info) {
      // The train finished its run: everybody off at the terminus
      this.alight(undefined, 1);
      return;
    }
    const pose = this.h.trains.carPose(info.t, r.car, this.trainPose);
    const speed = this.h.trains.speedOf(info.t.key);
    const fwd = new THREE.Vector3(Math.sin(pose.yaw), 0, Math.cos(pose.yaw));
    const nearDoor = DOOR_Z.some((d) => Math.abs(r.lz - d) < 0.95);
    if (skipPressed) {
      // (nextStop is already the stop after the one a standing train is at)
      this.alight(info.t.nextStop, 1);
      return;
    }
    if (usePressed) {
      if (r.seat) {
        // Stand up into the aisle
        r.seat = null;
        r.lx = 0;
      }
      else if (info.t.atStop >= 0 && (nearDoor || Math.abs(r.lx) > 0.3)) return this.alight();
      else {
        // Sit on the nearest empty bench seat
        let best: Spot | null = null, bd = 2.2;
        for (const sp of this.seatSpots) {
          const d = Math.hypot(sp.x - r.lx, sp.z - r.lz);
          if (d < bd) { bd = d; best = sp; }
        }
        if (best) r.seat = best;
        else if (info.t.atStop < 0) this.h.notify('Wait for the next station (or J to skip ahead).');
      }
    }
    let moveSpeed = 0;
    if (r.seat) {
      r.lx = r.seat.x;
      r.lz = r.seat.z;
      r.yaw = r.seat.yaw;
    } else {
      // Walking: camera-relative, like on foot, turned into the car's frame.
      const { x, y } = this.h.input.move;
      const cy = this.h.rig.yaw;
      let wx = Math.sin(cy) * y - Math.cos(cy) * x, wz = Math.cos(cy) * y + Math.sin(cy) * x;
      const wl = Math.hypot(wx, wz);
      if (wl > 0.05) {
        wx /= wl; wz /= wl;
        const v = (this.h.input.run ? 2.3 : 1.4) * Math.min(1, wl);
        const dx = (wx * pose.right.x + wz * pose.right.z) * v * dt, dz = (wx * fwd.x + wz * fwd.z) * v * dt;
        // Out through an open doorway: onto the platform, or a jump off a slow train
        const door = DOOR_Z.find((d) => Math.abs(r.lz - d) < 0.62);
        if (door !== undefined && Math.abs(r.lx + dx) > 1.95 && Math.sign(dx) === Math.sign(r.lx)) {
          if (speed < 4) return this.alight(undefined, Math.sign(r.lx));
          if (performance.now() - this.lastTooFast > 4000) {
            this.lastTooFast = performance.now();
            this.h.notify(`Too fast to jump off (${Math.round(speed * 3.6)} km/h). Hold on!`, 'warn');
          }
        }
        if (Transport.inCar(r.lx + dx, r.lz + dz)) { r.lx += dx; r.lz += dz; }
        else if (Transport.inCar(r.lx + dx, r.lz)) r.lx += dx;
        else if (Transport.inCar(r.lx, r.lz + dz)) r.lz += dz;
        moveSpeed = v;
        const wantYaw = Math.atan2(wx, wz) - pose.yaw;
        const dy = Math.atan2(Math.sin(wantYaw - r.yaw), Math.cos(wantYaw - r.yaw));
        r.yaw += dy * Math.min(1, dt * 10);
      }
    }
    const feet = pose.pos.clone().addScaledVector(fwd, r.lz).addScaledVector(pose.right, r.lx);
    feet.y = pose.pos.y + TRAIN_FLOOR;
    // The camera rides along with the floor (no smoothing lag behind a 90 km/h train)
    if (r.last) this.h.rig.shift(feet.x - r.last.x, feet.y - r.last.y, feet.z - r.last.z);
    r.last = feet.clone();
    this.h.trains.exclude = { x: feet.x, z: feet.z };
    const worldYaw = pose.yaw + r.yaw;
    if (r.seat) {
      // Bench cushion 0.46 m above the floor; the sit clip puts the hips SIT_HIP above the feet.
      const seat = feet.clone();
      seat.y += 0.46 - SIT_HIP;
      this.h.player.carry(dt, seat, worldYaw, 'sit');
    } else this.h.player.follow(dt, feet, worldYaw, moveSpeed);
    // At the door on the move: lean out and hold the pole (the Mumbai way)
    if (!r.seat && moveSpeed === 0) this.h.player.character.setAction(Math.abs(r.lx) > 1.6 && speed > 2 ? 'idle2' : null);
    this.h.rig.update(dt, feet, this.h.player.character.height * (r.seat ? 0.7 : 0.93), this.h.player.collider, (o, d) => this.insideLimit(pose, o, d));
  }
  private lastTooFast = 0;

  /** How far the camera can go from `o` along `d` before leaving the car's inside (with doorways a bit more room). */
  private insideLimit(pose: CarPose, o: THREE.Vector3, d: THREE.Vector3) {
    const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
    // World to car-local: x across (right), z along (forward)
    const rx = o.x - pose.pos.x, rz = o.z - pose.pos.z;
    const ox = rx * c - rz * s, oz = rx * s + rz * c, oy = o.y - pose.pos.y;
    const dx = d.x * c - d.z * s, dz = d.x * s + d.z * c, dy = d.y;
    let t = Infinity;
    const slab = (p: number, v: number, lo: number, hi: number) => {
      if (Math.abs(v) < 1e-6) return;
      t = Math.min(t, ((v > 0 ? hi : lo) - p) / v);
    };
    slab(ox, dx, -1.62, 1.62);
    slab(oz, dz, -RAIL.carLength / 2 + 0.25, RAIL.carLength / 2 - 0.25);
    slab(oy, dy, TRAIN_FLOOR + 0.3, 3.9);
    return Math.max(0.3, t - 0.12);
  }

  /**
   * On foot next to the trains: a door of a train that is standing (or still crawling, < 4 m/s) takes
   * you in when you walk into it; the rest of the car is a wall; a moving train knocks you flat.
   */
  private trainContact() {
    const p = this.h.player.position;
    // (Up on the footbridge, or anywhere above the cars' roofs, the trains pass underneath.)
    if (this.h.player.knockedDown || p.y > 3.5) return;
    for (const c of this.h.trains.nearCars) {
      // Car frame: forward (sn, cs), right (-cs, sn), the same as Trains.carPose.
      const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw);
      const dx = p.x - c.x, dz = p.z - c.z;
      const lz = dx * sn + dz * cs, lx = -dx * cs + dz * sn;
      if (Math.abs(lz) > c.len / 2 + 0.3 || Math.abs(lx) > 2.15) continue;
      const t = this.h.trains.find(c.key);
      if (!t) continue;
      const rt = this.h.trains.lines.get(t.line)!;
      const terminating = t.atStop === rt.prof[t.dir].names.length - 1;
      const door = DOOR_Z.find((d) => Math.abs(lz - d) < 0.7);
      if (door !== undefined && c.speed < 4 && !terminating && p.y > 0.5) {
        // An open doorway: no wall here; one more step and you're in.
        if (Math.abs(lx) < 2.0) this.enterTrain(c.key, t.line, c.car, Math.sign(lx) * 1.6, door);
        return;
      }
      if (c.speed > 2.5 && Math.abs(lx) < 1.95) {
        // On the tracks in front of a moving train
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), side = Math.sign(lx) || 1;
        this.h.player.knockDown(new THREE.Vector3(fx * 6 - cs * side * 4, 3, fz * 6 + sn * side * 4));
        this.h.notify('Hit by a train! Stay off the tracks.', 'warn');
        return;
      }
      // The side of the car: a wall
      const out = (Math.sign(lx) || 1) * 2.15;
      // (teleport stands the body 5 cm up; take that off so pushing doesn't lift you)
      const np = new THREE.Vector3(c.x - cs * out + sn * lz, p.y - 0.05, c.z + sn * out + cs * lz);
      if (Math.abs(lx) < 2.15) this.h.player.teleport(np);
      return;
    }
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

  /** B: on your bicycle (wherever you are outdoors), or off it. Returns false when it can't be done now. */
  toggleBike(allowed: boolean) {
    if (this.mode === 'drive' && this.drive?.v.kind === 'bicycle') {
      this.exitRequested = true;
      return true;
    }
    if (this.mode !== 'walk' || !allowed) return false;
    if (this.bikeParked) {
      this.bikeParked.removeFromParent();
      this.bikeParked = null;
      this.h.inter.remove('bike_parked');
    }
    const p = this.h.player.position;
    const yaw = this.h.player.yaw;
    const { group, model } = buildVehicle('bicycle');
    this.h.scene.add(group);
    this.drive = {
      v: { id: 'bicycle', kind: 'bicycle', color: model.paint ?? 0x16181a, x: p.x, z: p.z, yaw, fuel: 1 },
      group, model, speed: 0, yaw, pos: new THREE.Vector3(p.x, this.h.groundAt(p.x, p.z, p.y + 1.5), p.z), steer: 0, dist: 0,
    };
    this.mode = 'drive';
    this.h.rig.distance = 4.2;
    this.h.rig.yaw = yaw;
    if (this.bikeTip++ === 0) this.h.notify('On your cycle · W pedal · S brake · A/D steer · Shift pedal hard · B to get off');
    return true;
  }

  private stopDriving() {
    const d = this.drive!;
    if (d.v.kind === 'bicycle') {
      // Step off and leave it on its stand beside you.
      const side = new THREE.Vector3(Math.cos(d.yaw), 0, -Math.sin(d.yaw)).multiplyScalar(0.7);
      const exit = d.pos.clone().add(side);
      exit.y = this.h.groundAt(exit.x, exit.z, d.pos.y + 2) + 0.05;
      this.h.player.teleport(exit);
      this.h.player.character.setAction(null);
      d.group.rotation.z = 0.12;
      this.bikeParked = d.group;
      this.h.inter.set({
        id: 'bike_parked', pos: d.group.position.clone(), radius: 1.8, priority: 2,
        label: () => (this.mode === 'walk' ? 'Ride your cycle (B)' : null),
        act: () => this.toggleBike(true),
      });
      this.drive = undefined;
      this.mode = 'walk';
      this.h.rig.distance = 4.2;
      return;
    }
    const side = new THREE.Vector3(Math.cos(d.yaw), 0, -Math.sin(d.yaw)).multiplyScalar(d.model.width / 2 + 0.8);
    const exit = d.pos.clone().add(side);
    exit.y = this.h.groundAt(exit.x, exit.z, d.pos.y + 2) + 0.05;
    this.h.player.teleport(exit);
    this.h.player.character.setAction(null);
    this.h.scene.remove(d.group);
    const v = d.v as OwnedVehicle;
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
    const bike = d.v.kind === 'bicycle';
    const spec = specOf(d.v.kind);
    const inp = this.h.input;
    const throttle = inp.move.y, steerIn = -inp.move.x;
    const hasFuel = bike || d.v.fuel > 0;
    const accel = bike ? (inp.run ? 2.4 : 1.7) : d.v.kind === 'scooter' ? 3.2 : 3.6;
    const top = bike && inp.run ? BIKE.sprint : spec.top;
    if (throttle > 0 && hasFuel) d.speed += accel * throttle * dt * (1 - Math.max(0, d.speed) / top);
    else if (bike && throttle === 0) d.speed -= Math.sign(d.speed) * Math.min(Math.abs(d.speed), 0.35 * dt);
    else if (throttle < 0) d.speed += (d.speed > 0.5 ? -9 : -2.5) * -throttle * dt;
    else d.speed -= Math.sign(d.speed) * Math.min(Math.abs(d.speed), 1.4 * dt);
    if (inp.jumpHeld || this.exitRequested) d.speed -= Math.sign(d.speed) * Math.min(Math.abs(d.speed), 12 * dt);
    d.speed = Math.max(bike ? -1.2 : -5, Math.min(top, d.speed));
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
    const ph = this.h.physics, me = this.h.player.collider, hw = d.model.width / 2;
    // At most 8 rays a frame: three forward at 0.7 m, one low (0.35 m: kerb posts, bins), two angled out from the
    // front corners, and (only while turning) two sideways at the front axle.
    for (const off of [0, 1, -1]) {
      const o = d.pos.clone().addScaledVector(side, off);
      if (ph.castRay(o.x, d.pos.y + 0.7, o.z, dir.x, 0, dir.z, reach, me) < reach) blocked = true;
    }
    if (ph.castRay(d.pos.x, d.pos.y + 0.35, d.pos.z, dir.x, 0, dir.z, reach, me) < reach) blocked = true;
    const sx = dir.z, sz = -dir.x; // unit vector to the car's side (dir is unit)
    const COS30 = 0.866, SIN30 = 0.5;
    for (const s of [1, -1]) {
      const cx = d.pos.x + dir.x * d.model.length / 2 + sx * s * (hw - 0.05), cz = d.pos.z + dir.z * d.model.length / 2 + sz * s * (hw - 0.05);
      const reachC = 0.6 + step;
      if (ph.castRay(cx, d.pos.y + 0.7, cz, dir.x * COS30 + sx * s * SIN30, 0, dir.z * COS30 + sz * s * SIN30, reachC, me) < reachC) blocked = true;
    }
    if (Math.abs(d.steer) > 0.04 && Math.abs(d.speed) > 0.3) {
      // The flank swings out in a turn: a wall touching it pushes the car back out along the wall's normal.
      const ax = d.pos.x + dir.x * d.model.length * 0.3, az = d.pos.z + dir.z * d.model.length * 0.3;
      for (const s of [1, -1]) {
        const hit = ph.castRayNormal(ax, d.pos.y + 0.7, az, sx * s, 0, sz * s, hw + 0.4, me);
        if (!hit || hit.t > hw + 0.1) continue;
        const nl = Math.hypot(hit.nx, hit.nz) || 1, push = hw + 0.12 - hit.t;
        d.pos.x += (hit.nx / nl) * push; d.pos.z += (hit.nz / nl) * push;
        d.speed *= 0.9;
      }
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
    // Trains: the side of a car is a wall; a moving one coming through shoves you aside and throws a cyclist off.
    for (const c of this.h.trains.nearCars) {
      const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw);
      const dx = d.pos.x - c.x, dz = d.pos.z - c.z;
      const lz = dx * sn + dz * cs, lx = -dx * cs + dz * sn;
      const halfW = c.wid / 2 + d.model.width / 2 + 0.05;
      if (Math.abs(lz) > (c.len + d.model.length) / 2 || Math.abs(lx) > halfW) continue;
      const out = (Math.sign(lx) || 1) * halfW;
      d.pos.set(c.x - cs * out + sn * lz, d.pos.y, c.z + sn * out + cs * lz);
      d.speed = 0;
      if (c.speed > 2.5) {
        this.h.notify('Hit by a train! Stay off the tracks.', 'warn');
        if (bike) {
          this.stopDriving();
          this.h.player.knockDown(new THREE.Vector3(sn * 6 - cs * Math.sign(out) * 4, 3, cs * 6 + sn * Math.sign(out) * 4));
          return;
        }
      }
    }
    const gy = this.h.groundAt(d.pos.x, d.pos.z, d.pos.y + 1.5);
    d.pos.y += (gy - d.pos.y) * Math.min(1, dt * 10);
    // Fuel (the bicycle runs on chai)
    if (!bike) {
      d.v.fuel = Math.max(0, d.v.fuel - (step / 1000) / spec.mileage);
      if (d.v.fuel === 0 && hasFuel) this.h.notify('Out of petrol!', 'warn');
    } else {
      // Wheels roll with the distance; the crank turns at half their rate (the gearing).
      const roll = (d.speed * dt) / d.model.wheelRadius;
      for (const name of ['wheelF', 'wheelR']) { const w = d.group.getObjectByName(name); if (w) w.rotation.x += roll; }
      const crank = d.group.getObjectByName('crank');
      if (crank && throttle > 0) crank.rotation.x += roll * 0.5;
    }

    d.group.position.copy(d.pos);
    d.group.rotation.y = d.yaw;
    // Lean two-wheelers into turns
    const twoWheel = d.v.kind === 'scooter' || bike;
    d.group.rotation.z = twoWheel ? -d.steer * Math.min(1, Math.abs(d.speed) / 8) * 0.5 : 0;
    const seat = d.model.seats[0].clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, d.yaw).add(d.pos);
    seat.y -= SIT_HIP;
    this.h.player.carry(dt, seat, d.yaw, 'sit', twoWheel ? null : 'drive');
    this.followCamera(dt, d.pos, d.yaw, twoWheel ? 1.5 : 1.6, Math.abs(d.speed));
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
    if (!this.drive || this.drive.v.kind === 'bicycle') return;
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
      // A ride you booked and is waiting for you comes before anyone's chat or the rent (they were equal at the chawl gate).
      id: 'hail', pos: this.hail.pos, radius: 4.5, priority: 7,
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
        this.trainContact();
        return false;
      case 'train':
        this.updateTrain(dt, usePressed, skipPressed);
        return this.mode === 'train';
      case 'drive':
        if (usePressed) this.exitRequested = true;
        this.updateDriving(dt);
        if (!this.drive) { this.exitRequested = false; return false; } // thrown off
        if (this.exitRequested && Math.abs(this.drive.speed) < 0.4) {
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
        seat.y -= SIT_HIP;
        this.h.player.carry(dt, seat, r.yaw, 'sit', r.model.kind === 'scooter' ? null : 'drive');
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
      const kmh = Math.round(this.h.trains.speedOf(info.t.key) * 3.6);
      const sit = this.ride?.seat ? 'E: stand up' : 'E: sit';
      if (info.t.atStop >= 0) return { title: `${line.name} → ${term}`, text: `At ${info.prof.names[info.t.atStop]} · leaving in ${Math.ceil(info.t.leavesIn)} s`, extra: 'Walk out of a door or E: get off · J: skip to next stop' };
      return { title: `${line.name} → ${term}`, text: `Next station: ${info.prof.names[info.t.nextStop]} · ${kmh} km/h`, extra: `${sit} · J: skip to next stop` };
    }
    if (this.mode === 'drive' && this.drive?.v.kind === 'bicycle') {
      return { title: 'Your bicycle', text: `${Math.round(Math.abs(this.drive.speed) * 3.6)} km/h`, extra: 'Shift: pedal hard · B or E: get off' };
    }
    if (this.mode === 'drive' && this.drive) {
      const spec = specOf(this.drive.v.kind);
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
