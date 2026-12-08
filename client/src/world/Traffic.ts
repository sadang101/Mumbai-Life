import * as THREE from 'three';
import type { Lane, RoadNetwork } from './RoadNetwork.ts';
import { CAR_COLORS, vehicleLods, vehicleMaterials, vehicleModels, type Slot, type VehicleKind } from './vehicleModels.ts';

interface Agent {
  id: number;
  kind: VehicleKind;
  color: THREE.Color;
  lane: Lane;
  s: number;
  speed: number;
  cruise: number;
  /** Sideways offset from the centreline (positive = left). */
  offset: number;
  /** Where the offset is heading (eased, so a lane change at a junction does not teleport the car sideways). */
  offTarget: number;
  /** Seconds spent almost stopped (a jam breaker: after a while a car stops yielding to cross traffic). */
  stuck: number;
  /** The lane this car will take at the end of the current one (chosen early, so it can slow for the corner). */
  next: Lane | null;
  /** Last point on the lane path, and how far the drawn car is from it (a slide that fades, see update()). */
  px: number;
  pz: number;
  ex: number;
  ez: number;
  x: number;
  z: number;
  yaw: number;
  alive: boolean;
}

/** Do two rectangles (centre, heading, length along the heading, width) overlap, with `m` metres of margin on each? */
function boxesOverlap(ax: number, az: number, ay: number, al: number, aw: number, bx: number, bz: number, by: number, bl: number, bw: number, m: number) {
  const afx = Math.sin(ay), afz = Math.cos(ay), bfx = Math.sin(by), bfz = Math.cos(by);
  const dx = bx - ax, dz = bz - az;
  const hl1 = al / 2 + m, hw1 = aw / 2 + m, hl2 = bl / 2 + m, hw2 = bw / 2 + m;
  // Axes: A forward, A right, B forward, B right (right = (fz, -fx))
  const axes = [afx, afz, afz, -afx, bfx, bfz, bfz, -bfx];
  for (let i = 0; i < 8; i += 2) {
    const ux = axes[i], uz = axes[i + 1];
    const ra = hl1 * Math.abs(ux * afx + uz * afz) + hw1 * Math.abs(ux * afz - uz * afx);
    const rb = hl2 * Math.abs(ux * bfx + uz * bfz) + hw2 * Math.abs(ux * bfz - uz * bfx);
    if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
  }
  return true;
}

/** Distances (m) where traffic switches to a vehicle's LOD1 and LOD2 (kinds with a Blender model). */
const LOD_NEAR = 30, LOD_FAR = 80;
const KINDS: [VehicleKind, number][] = [['auto', 0.33], ['taxi', 0.18], ['hatch', 0.2], ['sedan', 0.14], ['suv', 0.08], ['bus', 0.05], ['police', 0.02]];

function pickKind(wide: boolean): VehicleKind {
  let r = Math.random();
  for (const [k, p] of KINDS) {
    if ((r -= p) <= 0) return k === 'bus' && !wide ? 'auto' : k;
  }
  return 'auto';
}

/**
 * Ambient traffic around the player. Purely local (each player sees their own traffic); vehicles follow
 * the road graph, keep left, queue behind each other and brake for people in front of them.
 */
export class Traffic {
  readonly group = new THREE.Group();
  private agents: Agent[] = [];
  /** Per kind, one set of instanced slot meshes per LOD (near to far); procedural kinds have one. */
  private meshes = new Map<VehicleKind, { slot: Slot; mesh: THREE.InstancedMesh }[][]>();
  private tmp = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  // Reused every frame (no per-frame allocation, PRINCIPLES.md A3).
  private byLane = new Map<number, Agent[]>();
  private lanePool: Agent[][] = [];
  private pos = { x: 0, z: 0, yaw: 0 };
  private vPos = new THREE.Vector3();
  private vOne = new THREE.Vector3(1, 1, 1);
  private counts = new Map<object, number>();
  private spawnTimer = 0;
  private nextId = 1;
  private fp = { x: 0, z: 0, yaw: 0 };
  private rp = { x: 0, z: 0, yaw: 0 };
  /** Things vehicles must not drive into (player, partner, NPCs). */
  obstacles: () => THREE.Vector3[] = () => [];

  constructor(private roads: RoadNetwork, private max: number, shadows: boolean) {
    const models = vehicleModels();
    const mats = vehicleMaterials();
    for (const [kind] of KINDS) {
      const levels = (vehicleLods[kind] ?? [models[kind].parts]).map((parts) => {
        const list: { slot: Slot; mesh: THREE.InstancedMesh }[] = [];
        for (const [slot, geo] of Object.entries(parts) as [Slot, THREE.BufferGeometry][]) {
          const mesh = new THREE.InstancedMesh(geo, mats[slot], max);
          mesh.count = 0;
          mesh.castShadow = shadows && (slot === 'paint' || slot === 'canopy');
          mesh.receiveShadow = shadows;
          mesh.frustumCulled = false;
          if (slot === 'paint') mesh.setColorAt(0, new THREE.Color(1, 1, 1));
          this.group.add(mesh);
          list.push({ slot, mesh });
        }
        return list;
      });
      this.meshes.set(kind, levels);
    }
  }

  get count() {
    return this.agents.length;
  }

  private spawn(focus: THREE.Vector3, minR: number, maxR: number) {
    const ang = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR);
    const near = this.roads.nearest(focus.x + Math.cos(ang) * r, focus.z + Math.sin(ang) * r, 80);
    if (!near) return;
    const e = this.roads.edges[near.edge];
    if (e.len < 15) return;
    const fwd = e.oneway ? true : Math.random() < 0.5;
    const lane: Lane = { edge: near.edge, fwd };
    const s = fwd ? near.s : e.len - near.s;
    const wide = e.w >= 9;
    const kind = pickKind(wide);
    const model = vehicleModels()[kind];
    // Keep left on two-way roads; spread across lanes on one-ways
    const offset = e.oneway ? (Math.random() - 0.5) * Math.max(0, e.w - model.width - 1) : Math.max(1.2, e.w / 4);
    // Spawn clear of everything nearby, on any lane (the old check only looked along the same lane).
    const sp = this.roads.sample(lane, s, offset);
    for (const a of this.agents) {
      if (a.lane.edge === lane.edge && a.lane.fwd === fwd && Math.abs(a.s - s) < 12) return;
      if (Math.hypot(a.x - sp.x, a.z - sp.z) < 9) return;
    }
    const cruise = (kind === 'bus' ? 9 : kind === 'auto' ? 10 : 13) * (0.8 + Math.random() * 0.4) * (wide ? 1.15 : 0.8);
    const color = new THREE.Color(model.paint ?? CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)]);
    this.agents.push({ id: this.nextId++, kind, color, lane, s, speed: cruise * 0.7, cruise, offset, offTarget: offset, stuck: 0, next: null, px: sp.x, pz: sp.z, ex: 0, ez: 0, x: sp.x, z: sp.z, yaw: sp.yaw, alive: true });
  }

  /** The lane a car takes at the end of its current one: any road but the one it came on, avoiding hairpin turns when it can. */
  private pickNext(a: Agent): Lane | null {
    const end = this.roads.laneEnd(a.lane);
    const all = this.roads.lanesFrom(end);
    const options = all.filter((l) => l.edge !== a.lane.edge);
    if (!options.length) return all[0] ?? null;
    this.roads.sample(a.lane, this.roads.laneLength(a.lane), 0, this.fp);
    const endYaw = this.fp.yaw;
    const gentle = options.filter((l) => {
      this.roads.sample(l, 0, 0, this.rp);
      return Math.abs(Math.atan2(Math.sin(this.rp.yaw - endYaw), Math.cos(this.rp.yaw - endYaw))) < 2.3;
    });
    const from = gentle.length ? gentle : options;
    return from[Math.floor(Math.random() * from.length)];
  }

  update(dt: number, focus: THREE.Vector3, active: boolean) {
    if (!active) {
      for (const levels of this.meshes.values()) for (const list of levels) for (const { mesh } of list) mesh.count = 0;
      return;
    }
    // Keep the population topped up, spawning out of sight first
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.agents.length < this.max) {
      this.spawnTimer = 0.05;
      const startup = this.agents.length < this.max * 0.5;
      this.spawn(focus, startup ? 30 : 160, 380);
    }
    const obstacles = this.obstacles();
    const pos = this.pos;
    // Group by lane for car-following (numeric key: edge * 2 + direction)
    const byLane = this.byLane;
    for (const l of byLane.values()) {
      l.length = 0;
      this.lanePool.push(l);
    }
    byLane.clear();
    for (const a of this.agents) {
      const k = a.lane.edge * 2 + (a.lane.fwd ? 1 : 0);
      let l = byLane.get(k);
      if (!l) byLane.set(k, (l = this.lanePool.pop() ?? []));
      l.push(a);
    }
    for (const a of this.agents) {
      const model = vehicleModels()[a.kind];
      let target = a.cruise;
      // Queue behind the vehicle ahead in the same lane
      for (const o of byLane.get(a.lane.edge * 2 + (a.lane.fwd ? 1 : 0)) ?? []) {
        if (o === a) continue;
        const gap = o.s - a.s;
        // Bumper-to-bumper gap: centre distance minus half of each vehicle's length
        if (gap > 0 && gap < 24) target = Math.min(target, Math.max(0, (gap - (model.length + vehicleModels()[o.kind].length) / 2 - 2.2) * 0.8));
      }
      // Anything else on the road ahead (other lanes, junction cross traffic): same-direction traffic is always
      // followed; crossing traffic is yielded to only by the higher id, so two cars never block each other.
      const fx0 = Math.sin(a.yaw), fz0 = Math.cos(a.yaw);
      for (const o of this.agents) {
        if (o === a || !o.alive) continue;
        const dx = o.x - a.x, dz = o.z - a.z;
        if (dx * dx + dz * dz > 20 * 20) continue;
        const ahead = dx * fx0 + dz * fz0, side = Math.abs(dx * fz0 - dz * fx0);
        const om = vehicleModels()[o.kind];
        const same = Math.cos(o.yaw - a.yaw) > 0.5;
        if (same) {
          if (ahead <= 0 || side > (model.width + om.width) / 2 + 0.25) continue;
          if (a.lane.edge === o.lane.edge && a.lane.fwd === o.lane.fwd) continue; // handled above
          target = Math.min(target, Math.max(0, (ahead - (model.length + om.length) / 2 - 1.6) * 0.8));
          continue;
        }
        // Crossing or oncoming (junctions, merges): look 0.4 / 0.9 / 1.5 s ahead along both headings. The car with the
        // lower id has priority; the other brakes for it. A priority car only brakes for one that is already
        // (nearly) stopped across its path. After 6 s stopped a car stops yielding, so a jam always clears.
        if (ahead < -2) continue;
        const oHasPriority = o.id < a.id;
        if (oHasPriority && a.stuck > 6) continue;
        const ofx = Math.sin(o.yaw), ofz = Math.cos(o.yaw);
        // Already touching: let them drive apart instead of freezing both
        if (boxesOverlap(a.x, a.z, a.yaw, model.length, model.width, o.x, o.z, o.yaw, om.length, om.width, 0)) continue;
        for (let k = 0; k < 3; k++) {
          const t = k === 0 ? 0.4 : k === 1 ? 0.9 : 1.5;
          const sa = a.speed * t, so = o.speed * t;
          if (!boxesOverlap(a.x + fx0 * sa, a.z + fz0 * sa, a.yaw, model.length, model.width, o.x + ofx * so, o.z + ofz * so, o.yaw, om.length, om.width, 0.25)) continue;
          if (oHasPriority || (o.speed < 0.8 && k < 2)) {
            if (!oHasPriority && a.stuck > 6) break;
            target = Math.min(target, k === 0 ? 0 : a.speed * (k === 1 ? 0.4 : 0.7));
            break;
          }
        }
      }
      // Brake for people and the player's vehicle ahead. A real car cannot stop at once: braking for
      // someone is capped at an emergency stop (9 m/s^2), so stepping out right in front of a fast car
      // gets you hit (Game.collisions knocks you down), while a few metres' notice is enough.
      const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
      let forPeople = Infinity;
      for (const p of obstacles) {
        const dx = p.x - a.x, dz = p.z - a.z;
        const ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 14 && side < model.width / 2 + 1.2) forPeople = Math.min(forPeople, Math.max(0, (ahead - model.length / 2 - 2) * 0.7));
      }
      // Slow for the corner at the end of this lane (decided early so the car can pick its next lane now)
      const lenNow = this.roads.laneLength(a.lane);
      const toEnd = lenNow - a.s;
      if (toEnd < 16) {
        if (!a.next) a.next = this.pickNext(a);
        if (a.next) {
          this.roads.sample(a.lane, lenNow, a.offset, this.fp);
          this.roads.sample(a.next, 0, a.offset, this.rp);
          const turn = Math.abs(Math.atan2(Math.sin(this.rp.yaw - this.fp.yaw), Math.cos(this.rp.yaw - this.fp.yaw)));
          if (turn > 0.25) target = Math.min(target, 3.6 + (1 - Math.min(1, turn / Math.PI)) * 7 + Math.max(0, toEnd - 4) * 0.6);
        }
      }
      if (forPeople <= target && forPeople < a.speed) a.speed = Math.max(forPeople, a.speed - 9 * dt);
      else {
        const want = Math.min(target, forPeople);
        a.speed += (want - a.speed) * Math.min(1, dt * (want < a.speed ? 4 : 1.2));
      }
      target = Math.min(target, forPeople);
      if (a.speed < 0.4 && target < 0.4) {
        a.stuck += dt;
        // A jam that will not clear (e.g. two cars wedged at a junction): drop the car, out of sight first
        if (a.stuck > 20 && Math.hypot(a.x - focus.x, a.z - focus.z) > 45) a.alive = false;
        else if (a.stuck > 60) a.alive = false;
      } else a.stuck = 0;
      a.s += a.speed * dt;
      // Turn at the end of the lane
      const len = this.roads.laneLength(a.lane);
      if (a.s >= len) {
        const next = a.next ?? this.pickNext(a);
        if (!next) { a.alive = false; continue; }
        // Do not drive into the back of someone who is still near the start of the next lane: wait at the line.
        let blocked = false;
        for (const o of byLane.get(next.edge * 2 + (next.fwd ? 1 : 0)) ?? []) {
          if (o !== a && o.s < (model.length + vehicleModels()[o.kind].length) / 2 + 2 + (a.s - len)) { blocked = true; break; }
        }
        if (blocked) {
          a.s = len - 0.05;
          a.speed = Math.max(0, a.speed - 12 * dt);
          a.next = next;
          a.stuck += dt;
          if (a.stuck > 30) a.alive = false;
          continue;
        }
        a.s -= len;
        a.lane = next;
        a.next = null;
        const e = this.roads.edges[next.edge];
        a.offTarget = e.oneway ? Math.max(-e.w / 2 + 1.5, Math.min(e.w / 2 - 1.5, a.offset)) : Math.max(1.2, e.w / 4);
      }
      a.offset += (a.offTarget - a.offset) * Math.min(1, dt * 2.5);
      // Bicycle model: the car sits midway between a point ahead and a point behind on the lane and points along
      // the line between them. The heading is then continuous even where the lane polyline turns sharply.
      const half = 2.2 + a.speed * 0.25 + model.length * 0.1;
      const len2 = this.roads.laneLength(a.lane);
      this.roads.sample(a.lane, Math.min(len2, a.s + half), a.offset, this.fp);
      this.roads.sample(a.lane, Math.max(0, a.s - half), a.offset, this.rp);
      this.roads.sample(a.lane, a.s, a.offset, pos);
      const fp = this.fp, rp = this.rp;
      let tx = pos.x, tz = pos.z;
      // Where the path jumped (the car changed road), keep the drawn car where it was and let it slide across
      const moved = Math.hypot(tx - a.px, tz - a.pz);
      if (moved > a.speed * dt * 1.5 + 0.12) { a.ex += a.px - tx; a.ez += a.pz - tz; }
      a.px = tx;
      a.pz = tz;
      const fade = Math.exp(-dt * 2.8);
      a.ex *= fade;
      a.ez *= fade;
      tx += a.ex;
      tz += a.ez;
      const ddx = fp.x - rp.x, ddz = fp.z - rp.z;
      const chord = ddx * ddx + ddz * ddz > 0.01 ? Math.atan2(ddx, ddz) : fp.yaw;
      // While the car is still sliding onto its lane after a junction, point it where it is actually going
      // (this is what keeps it from crabbing sideways), then hand over to the lane's own heading.
      const mvx = tx - a.x, mvz = tz - a.z;
      const wm = Math.hypot(mvx, mvz) > 0.02 ? Math.min(1, Math.hypot(a.ex, a.ez) / 0.8) : 0;
      const ty = wm > 0 ? Math.atan2(Math.sin(chord) * (1 - wm) + (mvx / Math.hypot(mvx, mvz)) * wm, Math.cos(chord) * (1 - wm) + (mvz / Math.hypot(mvx, mvz)) * wm) : chord;
      const dy = Math.atan2(Math.sin(ty - a.yaw), Math.cos(ty - a.yaw));
      // Smooth, and cap the turn rate. The cap is high on purpose: a low one lets the car slide sideways along its path.
      const maxTurn = 6 * dt;
      a.yaw += Math.max(-maxTurn, Math.min(maxTurn, dy * Math.min(1, dt * 14)));
      a.x = tx;
      a.z = tz;
      if (Math.hypot(a.x - focus.x, a.z - focus.z) > 460) a.alive = false;
    }
    // Remove dead agents in place
    let w = 0;
    for (const a of this.agents) if (a.alive) this.agents[w++] = a;
    this.agents.length = w;

    // Write instances
    const counts = this.counts;
    counts.clear();
    for (const a of this.agents) {
      const levels = this.meshes.get(a.kind)!;
      const d = Math.hypot(a.x - focus.x, a.z - focus.z);
      const list = levels[Math.min(levels.length - 1, d < LOD_NEAR ? 0 : d < LOD_FAR ? 1 : 2)];
      const i = counts.get(list) ?? 0;
      counts.set(list, i + 1);
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, a.yaw);
      this.tmp.compose(this.vPos.set(a.x, 0.03, a.z), this.q, this.vOne);
      for (const { slot, mesh } of list) {
        mesh.setMatrixAt(i, this.tmp);
        if (slot === 'paint') mesh.setColorAt(i, a.color);
      }
    }
    for (const levels of this.meshes.values()) for (const list of levels) {
      const n = counts.get(list) ?? 0;
      for (const { mesh } of list) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  /** Vehicle footprints (for keeping the player's car from driving through traffic). */
  footprints() {
    return this.agents.map((a) => ({ x: a.x, z: a.z, yaw: a.yaw, len: vehicleModels()[a.kind].length, wid: vehicleModels()[a.kind].width, speed: a.speed }));
  }
}
