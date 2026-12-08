import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Connection } from '../net/Connection.ts';
import type { Physics } from '../engine/Physics.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import { buildVehicle } from '../world/vehicleModels.ts';
import type { RoadNetwork } from '../world/RoadNetwork.ts';
import { FLAT_ORIGIN, FLAT_HALF, RAID_WARNING_SECONDS, inFlat, inChawlRoom } from '@ml/shared';

export interface PoliceOpsHost {
  ui: HTMLElement;
  conn: Connection;
  scene: THREE.Scene;
  physics: Physics;
  lib: AvatarLibrary;
  me: string;
  roads(): RoadNetwork | undefined;
  localPlayer(): LocalPlayer;
  groundAt(x: number, z: number, fromY?: number): number;
  transportMode(): string;
  /** My wanted level (server-owned). */
  stars(): number;
  jailed(): boolean;
  /** Constables step out of a jeep at this spot and chase on foot (CrimeClient owns the chase). */
  dropConstables(x: number, z: number, n: number): void;
  /** Halts the player's own vehicle (a roadblock). */
  stopVehicle(): void;
  toast(text: string): void;
}

type JeepState = 'drive' | 'parked' | 'block';

interface Jeep {
  group: THREE.Group;
  red: THREE.Object3D;
  blue: THREE.Object3D;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  state: JeepState;
  route: number[] | null;
  idx: number;
  routeT: number;
  groundT: number;
  dropped: boolean;
  /** Closest it has been to you, and how long since that improved (a one-way street can send it the long way round). */
  best: number;
  stuckT: number;
  body: RAPIER.RigidBody | null;
}

const DRIVE_SPEED = 16;
const SPAWN_MIN = 110, SPAWN_MAX = 150;
const STEP_OUT = 12;
const BLOCK_AHEAD = 85;
const BLOCK_STOP_RADIUS = 3.8;
const BLOCK_HOLD_SECONDS = 2.5;

/**
 * Police escalation at three to five stars (CRIME_JAIL.md): jeeps drive along the roads to you and the
 * constables step out within 12 m; at four stars two jeeps park across the road ahead of where you are
 * heading; at five stars, in your own home, a knock and a countdown (the server arrests and seizes).
 * The server owns the stars, the arrest and every seizure; this only draws and moves the vehicles.
 * Per-frame work reuses vectors; routes are recomputed on a timer.
 */
export class PoliceOps {
  private jeeps: Jeep[] = [];
  private blocks: Jeep[] = [];
  private blockMen: AnimatedCharacter[] = [];
  private spawnT = 0;
  private blockT = 0;
  private blockHit = false;
  private blockHold = 0;
  private loadingMen = false;
  private lastPos = new THREE.Vector3();
  private heading = new THREE.Vector2(0, 1);
  private tmp = { x: 0, z: 0, yaw: 0 };
  private notice: HTMLElement | null = null;
  private raidEnds = 0;
  private raidLeft = -1;
  private raidMen: AnimatedCharacter[] = [];
  private loadingRaid = false;
  private lightPhase = 0;

  constructor(private host: PoliceOpsHost) {
    host.conn.on('police', (m) => {
      if (m.who !== host.me) return;
      if (m.state === 'raid') this.startRaid();
      else this.endRaid();
    });
  }

  // ----------------------------------------------------------------------------- jeeps
  private makeJeep(x: number, z: number, yaw: number, state: JeepState): Jeep {
    const { group } = buildVehicle('police');
    const mk = (color: number, dx: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.26), new THREE.MeshBasicMaterial({ color }));
      m.position.set(dx, 2.02, 0.1);
      group.add(m);
      return m;
    };
    const red = mk(0xff2a2a, -0.3), blue = mk(0x2a6bff, 0.3);
    const y = this.host.groundAt(x, z, this.host.localPlayer().position.y + 2);
    group.position.set(x, y, z);
    group.rotation.y = yaw;
    this.host.scene.add(group);
    return { group, red, blue, pos: group.position, yaw, speed: 0, state, route: null, idx: 0, routeT: 0, groundT: 0, dropped: false, best: Infinity, stuckT: 0, body: null };
  }

  private removeJeep(j: Jeep) {
    if (j.body) this.host.physics.remove(j.body);
    j.group.removeFromParent();
    // Only the two roof lights are ours; the jeep body is the shared vehicle model.
    for (const l of [j.red, j.blue] as THREE.Mesh[]) {
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
  }

  /** A road point 110 to 150 m from the player, or null. */
  private spawnPoint() {
    const roads = this.host.roads();
    if (!roads) return null;
    const p = this.host.localPlayer().position;
    for (let tries = 0; tries < 8; tries++) {
      const a = Math.random() * Math.PI * 2, r = SPAWN_MIN + Math.random() * (SPAWN_MAX - SPAWN_MIN);
      const n = roads.nearest(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 45);
      if (n) return n;
    }
    return null;
  }

  private spawnJeep() {
    const n = this.spawnPoint();
    if (!n) return false;
    const p = this.host.localPlayer().position;
    this.jeeps.push(this.makeJeep(n.x, n.z, Math.atan2(p.x - n.x, p.z - n.z), 'drive'));
    return true;
  }

  private driveJeep(j: Jeep, dt: number, p: THREE.Vector3, d: number) {
    const roads = this.host.roads();
    j.routeT -= dt;
    if (j.routeT <= 0 && roads) {
      j.routeT = 4;
      const r = roads.route(j.pos, p);
      j.route = r ? r.pts : null;
      // Skip waypoints already reached or behind the jeep, so a fresh route never sends it back the way it came.
      let i = 0;
      if (j.route) {
        const fx = Math.sin(j.yaw), fz = Math.cos(j.yaw);
        while (i < j.route.length - 2) {
          const wx = j.route[i] - j.pos.x, wz = j.route[i + 1] - j.pos.z, wd = Math.hypot(wx, wz);
          if (wd < 6 || wx * fx + wz * fz < -0.2 * wd) i += 2;
          else break;
        }
      }
      j.idx = i;
    }
    let tx = p.x, tz = p.z;
    // Close in (within 32 m) a jeep cuts straight across to you instead of looping round a one-way carriageway.
    if (d >= 32 && j.route && j.idx < j.route.length) {
      tx = j.route[j.idx];
      tz = j.route[j.idx + 1];
      if (Math.hypot(tx - j.pos.x, tz - j.pos.z) < 5) j.idx += 2;
    }
    const dx = tx - j.pos.x, dz = tz - j.pos.z, dl = Math.hypot(dx, dz) || 1;
    const want = Math.atan2(dx, dz);
    let diff = want - j.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    j.yaw += diff * Math.min(1, dt * 4);
    // Slow for bends and when close, then speed up again on straights.
    const target = Math.abs(diff) > 0.7 ? 6 : d < 30 ? 8 : DRIVE_SPEED;
    j.speed += (target - j.speed) * Math.min(1, dt * 1.6);
    j.pos.x += Math.sin(j.yaw) * j.speed * dt;
    j.pos.z += Math.cos(j.yaw) * j.speed * dt;
    void dl;
  }

  update(dt: number) {
    const stars = this.host.stars();
    const lp = this.host.localPlayer();
    const p = lp.position;
    if (this.host.jailed() || stars < 3 || Math.abs(p.x) > 40000) {
      this.clearAll();
      this.updateRaid(dt);
      return;
    }
    // Where you are heading (for roadblocks): smoothed movement direction.
    const mx = p.x - this.lastPos.x, mz = p.z - this.lastPos.z;
    if (mx * mx + mz * mz > 0.0004) {
      this.heading.x += (mx - this.heading.x) * 0.05;
      this.heading.y += (mz - this.heading.y) * 0.05;
    }
    this.lastPos.copy(p);
    const want = stars >= 4 ? 2 : 1;
    this.spawnT -= dt;
    if (this.jeeps.length < want && this.spawnT <= 0) {
      this.spawnT = 6;
      this.spawnJeep();
    }
    for (const j of this.jeeps) {
      const d = Math.hypot(p.x - j.pos.x, p.z - j.pos.z);
      if (j.state === 'drive') {
        this.driveJeep(j, dt, p, d);
        // Not getting closer for 8 s (a one-way loop): the call goes out again and another jeep arrives from a new road.
        if (d < j.best - 2) {
          j.best = d;
          j.stuckT = 0;
        } else if ((j.stuckT += dt) > 8) {
          const n = this.spawnPoint();
          if (n) {
            j.pos.set(n.x, j.pos.y, n.z);
            j.yaw = Math.atan2(p.x - n.x, p.z - n.z);
            j.speed = 0;
            j.routeT = 0;
          }
          j.best = Infinity;
          j.stuckT = 0;
        }
        if (d <= STEP_OUT) {
          j.state = 'parked';
          j.speed = 0;
          if (!j.dropped) {
            j.dropped = true;
            this.host.dropConstables(j.pos.x + 1.8, j.pos.z, stars >= 4 ? 3 : 2);
          }
        }
      } else if (d > 70) {
        j.state = 'drive';
        j.dropped = false;
        j.routeT = 0;
      }
      j.groundT -= dt;
      if (j.groundT <= 0) {
        j.groundT = 0.25;
        j.pos.y += (Math.max(0, this.host.groundAt(j.pos.x, j.pos.z, j.pos.y + 1.5)) - j.pos.y) * 0.6;
      }
      j.group.rotation.y = j.yaw;
    }
    this.updateBlocks(dt, stars, p);
    // Sirens: alternate the two roof lights (a colour swap, no allocation).
    this.lightPhase += dt;
    const on = Math.floor(this.lightPhase * 4) % 2 === 0;
    for (let i = 0; i < this.jeeps.length; i++) {
      this.jeeps[i].red.visible = on;
      this.jeeps[i].blue.visible = !on;
    }
    for (let i = 0; i < this.blocks.length; i++) {
      this.blocks[i].red.visible = on;
      this.blocks[i].blue.visible = !on;
    }
    this.updateRaid(dt);
  }

  // ----------------------------------------------------------------------------- roadblocks
  private updateBlocks(dt: number, stars: number, p: THREE.Vector3) {
    if (stars < 4) {
      this.clearBlocks();
      return;
    }
    this.blockT -= dt;
    if (this.blocks.length) {
      const b = this.blocks[0];
      // Far behind you now, or you went another way: set up a new one ahead.
      if (Math.hypot(p.x - b.pos.x, p.z - b.pos.z) > 230 && this.blockT <= 0) this.clearBlocks();
      else if (this.host.transportMode() === 'drive') {
        let near = false;
        for (let i = 0; i < this.blocks.length; i++) {
          const k = this.blocks[i];
          if (Math.hypot(p.x - k.pos.x, p.z - k.pos.z) < BLOCK_STOP_RADIUS) near = true;
        }
        if (near && !this.blockHit) {
          // Entering the radius: stop once, say so once, and hold the vehicle at zero for 2.5 s.
          this.blockHit = true;
          this.blockHold = BLOCK_HOLD_SECONDS;
          this.host.toast('Roadblock! The police stop you.');
        } else if (!near) this.blockHit = false;
        if (this.blockHold > 0) {
          this.blockHold -= dt;
          this.host.stopVehicle();
        }
      } else {
        this.blockHit = false;
        this.blockHold = 0;
      }
      return;
    }
    if (this.blockT > 0) return;
    this.blockT = 5;
    const roads = this.host.roads();
    if (!roads) return;
    const hl = Math.hypot(this.heading.x, this.heading.y);
    const hx = hl > 0.001 ? this.heading.x / hl : 0, hz = hl > 0.001 ? this.heading.y / hl : 1;
    const n = roads.nearest(p.x + hx * BLOCK_AHEAD, p.z + hz * BLOCK_AHEAD, 60);
    if (!n) return;
    roads.sample({ edge: n.edge, fwd: true }, n.s, 0, this.tmp);
    const roadYaw = this.tmp.yaw;
    const cx = this.tmp.x, cz = this.tmp.z;
    // Two jeeps parked across the carriageway: perpendicular to the road, either side of its centre.
    const px = Math.cos(roadYaw), pz = -Math.sin(roadYaw);
    for (const side of [-1, 1]) {
      const j = this.makeJeep(cx + px * side * 2.3, cz + pz * side * 2.3, roadYaw + Math.PI / 2, 'block');
      j.body = this.host.physics.addStaticBox(j.pos.x, j.pos.y + 0.9, j.pos.z, 0.95, 0.9, 2.1, roadYaw + Math.PI / 2);
      this.blocks.push(j);
    }
    this.spawnBlockMen(cx, cz, px, pz, roadYaw);
  }

  private async spawnBlockMen(cx: number, cz: number, px: number, pz: number, yaw: number) {
    if (this.loadingMen) return;
    this.loadingMen = true;
    try {
      for (const k of [-0.4, 0.4]) {
        const m = await AnimatedCharacter.create(this.host.lib, 'm_police');
        const x = cx + px * k * 5 - Math.sin(yaw) * 2.2, z = cz + pz * k * 5 - Math.cos(yaw) * 2.2;
        m.root.position.set(x, this.host.groundAt(x, z, this.host.localPlayer().position.y + 2), z);
        m.root.rotation.y = yaw;
        m.setAction('waiting' as ActionName);
        this.host.scene.add(m.root);
        this.blockMen.push(m);
      }
    } finally {
      this.loadingMen = false;
    }
  }

  private clearBlocks() {
    for (const j of this.blocks) this.removeJeep(j);
    this.blocks = [];
    for (const m of this.blockMen) {
      m.root.removeFromParent();
      m.dispose();
    }
    this.blockMen = [];
  }

  private clearAll() {
    for (const j of this.jeeps) this.removeJeep(j);
    this.jeeps = [];
    this.clearBlocks();
  }

  // ----------------------------------------------------------------------------- home raid
  private startRaid() {
    if (this.notice) return;
    this.raidEnds = performance.now() + RAID_WARNING_SECONDS * 1000;
    const n = document.createElement('div');
    n.className = 'raid-notice';
    n.innerHTML = '<b>🚨 POLICE RAID</b><span>“Darwaza kholo! Open up!”</span><i></i>';
    this.host.ui.appendChild(n);
    this.notice = n;
    this.spawnRaidMen();
  }

  private endRaid() {
    this.notice?.remove();
    this.notice = null;
    for (const m of this.raidMen) {
      m.root.removeFromParent();
      m.dispose();
    }
    this.raidMen = [];
  }

  private async spawnRaidMen() {
    if (this.loadingRaid) return;
    this.loadingRaid = true;
    try {
      const p = this.host.localPlayer().position;
      const chawl = inChawlRoom(p.x, p.z);
      const side = this.host.me === 'sarang' ? -1 : 1;
      const door = chawl
        ? { x: 60000 + side * 4.2, z: 60000 - 1.4 }
        : inFlat(p.x, p.z) ? { x: FLAT_ORIGIN.x + 4.2, z: FLAT_ORIGIN.z + FLAT_HALF.z - 0.2 } : { x: p.x, z: p.z - 3 };
      for (const k of [-0.6, 0.6]) {
        const m = await AnimatedCharacter.create(this.host.lib, 'm_police');
        m.root.position.set(door.x + k * 0.9, 0, door.z);
        m.root.rotation.y = Math.atan2(p.x - (door.x + k), p.z - door.z);
        m.setAction('knock' as ActionName);
        if (!this.notice) {
          m.dispose();
          return;
        }
        this.host.scene.add(m.root);
        this.raidMen.push(m);
      }
    } finally {
      this.loadingRaid = false;
    }
  }

  private updateRaid(dt: number) {
    if (this.notice) {
      const left = Math.max(0, Math.ceil((this.raidEnds - performance.now()) / 1000));
      if (left !== this.raidLeft) {
        this.raidLeft = left;
        this.notice.querySelector('i')!.textContent = `Arrest in ${left} s. Leave the house to escape.`;
      }
      for (const m of this.raidMen) m.update(dt, 0);
    }
  }
}
