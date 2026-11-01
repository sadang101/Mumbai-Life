import * as THREE from 'three';
import type { Lane, RoadNetwork } from './RoadNetwork.ts';
import { CAR_COLORS, vehicleMaterials, vehicleModels, type Slot, type VehicleKind } from './vehicleModels.ts';

interface Agent {
  kind: VehicleKind;
  color: THREE.Color;
  lane: Lane;
  s: number;
  speed: number;
  cruise: number;
  /** Sideways offset from the centreline (positive = left). */
  offset: number;
  x: number;
  z: number;
  yaw: number;
  alive: boolean;
}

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
  private meshes = new Map<VehicleKind, { slot: Slot; mesh: THREE.InstancedMesh }[]>();
  private tmp = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  // Reused every frame (no per-frame allocation, PRINCIPLES.md A3).
  private byLane = new Map<number, Agent[]>();
  private lanePool: Agent[][] = [];
  private pos = { x: 0, z: 0, yaw: 0 };
  private vPos = new THREE.Vector3();
  private vOne = new THREE.Vector3(1, 1, 1);
  private counts = new Map<VehicleKind, number>();
  private spawnTimer = 0;
  /** Things vehicles must not drive into (player, partner, NPCs). */
  obstacles: () => THREE.Vector3[] = () => [];

  constructor(private roads: RoadNetwork, private max: number, shadows: boolean) {
    const models = vehicleModels();
    const mats = vehicleMaterials();
    for (const [kind] of KINDS) {
      const model = models[kind];
      const list: { slot: Slot; mesh: THREE.InstancedMesh }[] = [];
      for (const [slot, geo] of Object.entries(model.parts) as [Slot, THREE.BufferGeometry][]) {
        const mesh = new THREE.InstancedMesh(geo, mats[slot], max);
        mesh.count = 0;
        mesh.castShadow = shadows && (slot === 'paint' || slot === 'canopy');
        mesh.receiveShadow = shadows;
        mesh.frustumCulled = false;
        if (slot === 'paint') mesh.setColorAt(0, new THREE.Color(1, 1, 1));
        this.group.add(mesh);
        list.push({ slot, mesh });
      }
      this.meshes.set(kind, list);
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
    for (const a of this.agents) {
      if (a.lane.edge === lane.edge && a.lane.fwd === fwd && Math.abs(a.s - s) < 12) return;
    }
    const cruise = (kind === 'bus' ? 9 : kind === 'auto' ? 10 : 13) * (0.8 + Math.random() * 0.4) * (wide ? 1.15 : 0.8);
    const color = new THREE.Color(model.paint ?? CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)]);
    this.agents.push({ kind, color, lane, s, speed: cruise * 0.7, cruise, offset, x: 0, z: 0, yaw: 0, alive: true });
  }

  update(dt: number, focus: THREE.Vector3, active: boolean) {
    if (!active) {
      for (const list of this.meshes.values()) for (const { mesh } of list) mesh.count = 0;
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
        if (gap > 0 && gap < 22) target = Math.min(target, Math.max(0, (gap - model.length - 2.5) * 0.8));
      }
      // Brake for people and the player's vehicle ahead
      const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
      for (const p of obstacles) {
        const dx = p.x - a.x, dz = p.z - a.z;
        const ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 14 && side < model.width / 2 + 1.2) target = Math.min(target, Math.max(0, (ahead - model.length / 2 - 2) * 0.7));
      }
      a.speed += (target - a.speed) * Math.min(1, dt * (target < a.speed ? 4 : 1.2));
      a.s += a.speed * dt;
      // Turn at the end of the lane
      const len = this.roads.laneLength(a.lane);
      if (a.s >= len) {
        const end = this.roads.laneEnd(a.lane);
        const options = this.roads.lanesFrom(end).filter((l) => l.edge !== a.lane.edge);
        const next = options.length ? options[Math.floor(Math.random() * options.length)] : this.roads.lanesFrom(end)[0];
        if (!next) { a.alive = false; continue; }
        a.s -= len;
        a.lane = next;
        const e = this.roads.edges[next.edge];
        a.offset = e.oneway ? Math.max(-e.w / 2 + 1.5, Math.min(e.w / 2 - 1.5, a.offset)) : Math.max(1.2, e.w / 4);
      }
      this.roads.sample(a.lane, a.s, a.offset, pos);
      // Smooth heading through corners
      const dy = Math.atan2(Math.sin(pos.yaw - a.yaw), Math.cos(pos.yaw - a.yaw));
      a.yaw = a.x === 0 && a.z === 0 ? pos.yaw : a.yaw + dy * Math.min(1, dt * 8);
      a.x = pos.x;
      a.z = pos.z;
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
      const i = counts.get(a.kind) ?? 0;
      counts.set(a.kind, i + 1);
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, a.yaw);
      this.tmp.compose(this.vPos.set(a.x, 0.04, a.z), this.q, this.vOne);
      for (const { slot, mesh } of this.meshes.get(a.kind)!) {
        mesh.setMatrixAt(i, this.tmp);
        if (slot === 'paint') mesh.setColorAt(i, a.color);
      }
    }
    for (const [kind, list] of this.meshes) {
      const n = counts.get(kind) ?? 0;
      for (const { mesh } of list) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  /** Vehicle footprints (for keeping the player's car from driving through traffic). */
  footprints() {
    return this.agents.map((a) => ({ x: a.x, z: a.z, yaw: a.yaw, len: vehicleModels()[a.kind].length, wid: vehicleModels()[a.kind].width }));
  }
}
