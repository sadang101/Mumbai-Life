import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { toGameTime } from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import { VAT_CLIP, bakeAvatar, type BakedAvatar } from '../characters/VAT.ts';
import type { Physics } from '../engine/Physics.ts';
import type { Interactions } from '../game/Interactions.ts';
import { PAVEMENT_HEIGHT, pavementOffset, pavementWidth, type Lane, type RoadNetwork } from './RoadNetwork.ts';

interface Crossing { x0: number; z0: number; x1: number; z1: number; t: number; len: number }

interface Ped {
  id: number;
  avatar: number;
  walking: boolean;
  lane: Lane | null;
  s: number;
  /** Which footpath: +1 left of the lane's travel direction, -1 right. */
  side: number;
  speed: number;
  x: number;
  z: number;
  y: number;
  /** Height to ease towards (footpath top or road). */
  ty: number;
  yaw: number;
  clip: number;
  phase: number;
  near: AnimatedCharacter | null;
  /** Seconds left facing the player after being spoken to. */
  attention: number;
  police: boolean;
  alive: boolean;
  /** Walking straight across a junction to the next lane's footpath. */
  cross: Crossing | null;
  /** Current walking speed after slowing for people ahead (drives the walk animation). */
  cur: number;
  /** Drawn with the decimated mesh (switches with 2 m hysteresis so nobody flickers at the boundary). */
  far: boolean;
  /** Keep-left lean within the footpath (0..1). */
  lean: number;
  /** Sideways dodge (metres, + = left of travel), eased towards a target each frame. */
  dodge: number;
  /** Seconds until the next look-ahead for walls and height. */
  checkT: number;
  /** Footpath ahead was blocked and we already moved to the other side of this road. */
  flipped: boolean;
  /** Times we turned back on this lane because both footpaths were blocked (two = give up). */
  reversed: number;
}

export interface CrowdOptions {
  /** Max people simulated at full density (rush hour). */
  max: number;
  /** Max people drawn as full animated characters near the player. */
  near: number;
  /** Number of distinct crowd avatars to bake. */
  variants: number;
  /** Baked (far) people are only drawn within this distance. */
  drawRange: number;
  /** Beyond this distance baked people use the decimated mesh (default: 35 m with a big near pool, else 25 m). */
  lodDistance?: number;
}

const NEAR_DIST = 18;
const ROAD_Y = 0.04;
/** Pedestrians closer than this push apart. */
const PERSONAL = 0.75;
/** Kinematic capsules for the nearest people, so the player can't walk through them. */
const CAPSULES = 24;
const HASH_CELL = 2;
const LINES = [
  'Bhai, which side is the station?', 'Arre, watch where you\'re walking!', 'Kya re, kaisa hai?', 'Today\'s heat is too much, no?',
  'My train is late again. Every day the same story.', 'You want the best vada pav? Go to the stall near the signal.',
  'Busy busy busy. Bombay never stops.', 'Ganpati is coming soon, are you going to Lalbaug?', 'Sorry, I don\'t know, I\'m also new here.',
  'Did you see the match yesterday? What a finish!', 'Rents in this area are crazy now, yaar.', 'Have a good day, boss!',
];
const POLICE_LINES = ['Move along, sir. Keep the footpath clear.', 'Everything okay? Keep your phone in your front pocket in crowds.', 'Don\'t cross the tracks. Use the bridge.', 'Night patrol is tiring, but somebody has to do it.'];

/** Rush hours are packed; 3 AM is empty. */
function density(hour: number) {
  if (hour < 5) return 0.12;
  if (hour < 7) return 0.4;
  if (hour < 11) return 1;
  if (hour < 17) return 0.7;
  if (hour < 21) return 1;
  return 0.45;
}

const hashKey = (x: number, z: number) => Math.floor(x / HASH_CELL) * 73856093 ^ Math.floor(z / HASH_CELL) * 19349663;

export class Crowd {
  readonly group = new THREE.Group();
  private baked: BakedAvatar[] = [];
  private batches: { mesh: THREE.InstancedMesh; anim: THREE.InstancedBufferAttribute }[] = [];
  /** Same avatars with the decimated LOD mesh, for people beyond `lodDistance`. */
  private lodBatches: { mesh: THREE.InstancedMesh; anim: THREE.InstancedBufferAttribute }[] = [];
  private lodCounts: number[] = [];
  private peds: Ped[] = [];
  private nextId = 1;
  private nearCount = 0;
  private policeAvatar = 'm_police';
  private spawnTimer = 0;
  private tmp = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private clock = 0;
  private ready = false;
  private loadingNear = 0;
  private hash = new Map<number, Ped[]>();
  /** Bucket arrays reused across frames (no per-frame allocation, PRINCIPLES A3). */
  private bucketPool: Ped[][] = [];
  /** Reused near-sort buffer. */
  private sortBuf: { p: Ped; d: number }[] = [];
  private frameNo = 0;
  private physics: Physics | null = null;
  private capsules: RAPIER.RigidBody[] = [];
  private capsuleOwner: (Ped | null)[] = [];
  private crossers: THREE.Vector3[] = [];
  private capAt = { x: 0, y: 0, z: 0 };
  private counts: number[] = [];
  private posTmp = { x: 0, z: 0, yaw: 0 };
  private crosserCount = 0;
  /** People in the world the crowd should keep clear of. */
  avoid: () => THREE.Vector3[] = () => [];
  /** Is (x, z) inside or within `margin` m of a building? Set by the game once chunks exist. */
  blocked: (x: number, z: number, margin: number) => boolean = () => false;
  onTalk?: (name: string, line: string) => void;

  constructor(
    private lib: AvatarLibrary,
    private roads: RoadNetwork,
    private inter: Interactions,
    private groundAt: (x: number, z: number, fromY?: number) => number,
    private stations: { x: number; z: number }[],
    private policePosts: THREE.Vector3[],
    private opts: CrowdOptions,
  ) {}

  /** Gives the nearest people solid capsules so the player bumps into them instead of walking through. */
  attachPhysics(physics: Physics) {
    this.physics = physics;
    for (let i = 0; i < CAPSULES; i++) {
      this.capsules.push(physics.addPedCapsule(0.55, 0.28));
      this.capsuleOwner.push(null);
    }
  }

  /** Bakes the crowd avatars in the background; people start appearing as soon as the first is ready. */
  async init() {
    const ids = this.lib.ids((e) => e.role === 'crowd');
    // Mix genders, then take as many as the quality allows
    const male = ids.filter((i) => this.lib.entry(i).gender === 'male');
    const female = ids.filter((i) => this.lib.entry(i).gender === 'female');
    const pick: string[] = [];
    for (let i = 0; pick.length < this.opts.variants && (i < male.length || i < female.length); i++) {
      if (male[i]) pick.push(male[i]);
      if (female[i] && pick.length < this.opts.variants) pick.push(female[i]);
    }
    for (const id of pick) {
      try {
        const b = await bakeAvatar(this.lib, id);
        if (!b) continue;
        const mesh = new THREE.InstancedMesh(b.geometry, b.materials, this.opts.max);
        const anim = new THREE.InstancedBufferAttribute(new Float32Array(this.opts.max * 4), 4);
        anim.setUsage(THREE.DynamicDrawUsage);
        b.geometry.setAttribute('aAnim', anim);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        // Far version: shares vertices, materials and VAT textures; only the index (triangles) differs.
        const lodMesh = new THREE.InstancedMesh(b.lod, b.materials, this.opts.max);
        const lodAnim = new THREE.InstancedBufferAttribute(new Float32Array(this.opts.max * 4), 4);
        lodAnim.setUsage(THREE.DynamicDrawUsage);
        b.lod.setAttribute('aAnim', lodAnim);
        lodMesh.count = 0;
        lodMesh.frustumCulled = false;
        lodMesh.receiveShadow = true;
        this.group.add(lodMesh);
        this.lodBatches.push({ mesh: lodMesh, anim: lodAnim });
        this.baked.push(b);
        this.batches.push({ mesh, anim });
        this.ready = true;
      } catch (e) {
        console.warn('crowd bake failed', id, e);
      }
    }
  }

  get population() {
    return this.peds.length;
  }

  /** Nearest person within r of p (police included or not), for stealing and fights. */
  nearestPed(p: THREE.Vector3, r: number, police = false): { id: number; x: number; z: number; yaw: number; police: boolean } | null {
    let best: Ped | null = null, bd = r;
    for (const q of this.peds) {
      if (q.police !== police) continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best ? { id: best.id, x: best.x, z: best.z, yaw: best.yaw, police: best.police } : null;
  }

  /** How many ordinary people (and constables) are within r of p. */
  countNear(p: THREE.Vector3, r: number) {
    let people = 0, police = 0;
    for (const q of this.peds) {
      if (Math.hypot(q.x - p.x, q.z - p.z) > r) continue;
      if (q.police) police++;
      else people++;
    }
    return { people, police };
  }

  /** A person reacts: stops and stares (spoken to, robbed) or hurries away (after a fight). */
  startle(id: number, flee: boolean) {
    const q = this.peds.find((x) => x.id === id);
    if (!q) return;
    if (flee) {
      q.speed = 2.6;
      q.attention = 0;
      q.side = -q.side;
    } else q.attention = 4;
  }

  /** People currently crossing a junction (traffic yields to them). */
  crossing(): THREE.Vector3[] {
    return this.crossers.slice(0, this.crosserCount);
  }

  private newPed(init: Partial<Ped> & Pick<Ped, 'x' | 'z'>): Ped {
    return {
      id: this.nextId++, avatar: Math.floor(Math.random() * this.baked.length), walking: true, lane: null, s: 0, side: 1, speed: 1.2,
      y: ROAD_Y, ty: ROAD_Y, yaw: 0, clip: VAT_CLIP.walk, phase: Math.random() * 10, near: null, attention: 0, police: false, alive: true,
      cross: null, cur: 0, far: false, lean: 0.35 + Math.random() * 0.45, dodge: 0, checkT: Math.random() * 0.3, flipped: false, reversed: 0,
      ...init,
    };
  }

  private crowdedAt(x: number, z: number, r: number) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const o of this.hash.get(hashKey(x + dx * HASH_CELL, z + dz * HASH_CELL)) ?? []) if (Math.hypot(o.x - x, o.z - z) < r) return true;
    }
    return false;
  }

  /** Footpath point for a lane position on the given side, or null when a building sits on it. */
  private footpathPoint(p: Ped, side: number, s: number, out: { x: number; z: number; yaw: number }) {
    const e = this.roads.edges[p.lane!.edge];
    const prev = p.side;
    p.side = side;
    this.roads.sample(p.lane!, s, this.walkOffset(p, e.w), out);
    p.side = prev;
    return this.blocked(out.x, out.z, 0.25) ? null : out;
  }

  private spawnWalker(focus: THREE.Vector3, minR: number, maxR: number) {
    const a = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR);
    const near = this.roads.nearest(focus.x + Math.cos(a) * r, focus.z + Math.sin(a) * r, 60);
    if (!near) return;
    const e = this.roads.edges[near.edge];
    if (e.len < 8) return;
    const fwd = Math.random() < 0.5;
    const p = this.newPed({ lane: { edge: near.edge, fwd }, s: fwd ? near.s : e.len - near.s, side: Math.random() < 0.5 ? 1 : -1, speed: 1.0 + Math.random() * 0.5, x: near.x, z: near.z });
    const pos = { x: 0, z: 0, yaw: 0 };
    if (!this.footpathPoint(p, p.side, p.s, pos)) {
      if (!this.footpathPoint(p, -p.side, p.s, pos)) return;
      p.side = -p.side;
    }
    if (this.crowdedAt(pos.x, pos.z, 1.2)) return;
    p.x = pos.x;
    p.z = pos.z;
    p.yaw = pos.yaw;
    this.peds.push(p);
  }

  /** People standing around stations: on the phone, waiting, chatting in pairs. They stand on the outer half of a footpath. */
  private spawnStander(focus: THREE.Vector3) {
    const st = this.stations.filter((s) => Math.hypot(s.x - focus.x, s.z - focus.z) < 220);
    if (!st.length) return;
    const s = st[Math.floor(Math.random() * st.length)];
    const near = this.roads.nearest(s.x + (Math.random() - 0.5) * 80, s.z + (Math.random() - 0.5) * 80, 40);
    if (!near) return;
    const e = this.roads.edges[near.edge];
    const pw = pavementWidth(e.w);
    if (pw < 2) return;
    const side = Math.random() < 0.5 ? 1 : -1;
    const pos = this.roads.sample({ edge: near.edge, fwd: true }, near.s, side * (e.w / 2 + pw * 0.8));
    const x = pos.x, z = pos.z;
    if (Math.hypot(x - focus.x, z - focus.z) < 12 || this.crowdedAt(x, z, 1.6) || this.blocked(x, z, 0.6)) return;
    const g = this.groundAt(x, z, 1.2);
    const y = g > 0.1 && g < 0.5 ? g : PAVEMENT_HEIGHT;
    const pair = Math.random() < 0.35;
    // Face along the street (or each other when chatting)
    const yaw = pos.yaw + (Math.random() < 0.5 ? 0 : Math.PI);
    const make = (dx: number, dz: number, yy: number, clip: number) => this.peds.push(this.newPed({ walking: false, speed: 0, x: x + dx, z: z + dz, y, ty: y, yaw: yy, clip }));
    if (pair) {
      const dx = Math.sin(yaw) * 0.6, dz = Math.cos(yaw) * 0.6;
      make(-dx, -dz, yaw, VAT_CLIP.talk);
      make(dx, dz, yaw + Math.PI, VAT_CLIP.idle);
    } else make(0, 0, yaw, Math.random() < 0.5 ? VAT_CLIP.phone : VAT_CLIP.idle);
  }

  private spawnPolice(focus: THREE.Vector3) {
    const posts = this.policePosts.filter((p) => p.distanceTo(focus) < 260);
    if (!posts.length || this.peds.filter((p) => p.police).length >= 3) return;
    const post = posts[Math.floor(Math.random() * posts.length)];
    const near = this.roads.nearest(post.x + (Math.random() - 0.5) * 60, post.z + (Math.random() - 0.5) * 60, 60);
    if (!near) return;
    const e = this.roads.edges[near.edge];
    const fwd = Math.random() < 0.5;
    const p = this.newPed({ avatar: -1, lane: { edge: near.edge, fwd }, s: fwd ? near.s : e.len - near.s, side: Math.random() < 0.5 ? 1 : -1, speed: 0.9, x: near.x, z: near.z, phase: 0, police: true });
    const pos = { x: 0, z: 0, yaw: 0 };
    if (!this.footpathPoint(p, p.side, p.s, pos)) {
      if (!this.footpathPoint(p, -p.side, p.s, pos)) return;
      p.side = -p.side;
    }
    p.x = pos.x;
    p.z = pos.z;
    p.yaw = pos.yaw;
    this.peds.push(p);
  }

  /**
   * Sideways offset from the lane centreline (+ = left of travel): the middle of the chosen footpath,
   * leaning left within it, plus any dodge; kept inside the footpath (SPRINT_STREETS §1). Gullies
   * (no footpath) are walked along their edge, as in the real city.
   */
  private walkOffset(p: Ped, w: number) {
    const pw = pavementWidth(w);
    if (!pw) return p.side * pavementOffset(w) + Math.max(-0.3, Math.min(0.3, p.dodge));
    const lo = w / 2 + 0.28, hi = w / 2 + pw - 0.28;
    // Leaning left means further out on the left footpath and closer to the kerb on the right one.
    let m = pavementOffset(w) + (p.lean - 0.5) * (pw - 0.56) * p.side;
    m += p.dodge * p.side;
    m = Math.max(lo, Math.min(hi, m));
    return p.side * m;
  }

  update(dt: number, focus: THREE.Vector3, gameMinutes: number, active: boolean) {
    this.clock += dt;
    for (const b of this.baked) b.uniforms.uTime.value = this.clock;
    if (!this.ready || !active) {
      for (const b of this.batches) b.mesh.count = 0;
      for (const b of this.lodBatches) b.mesh.count = 0;
      for (const p of this.peds) if (p.near) p.near.root.visible = false;
      this.parkCapsules();
      return;
    }
    const hour = toGameTime(gameMinutes).hour;
    const target = Math.floor(this.opts.max * density(hour));
    const commute = (hour >= 7 && hour < 11) ? 1 : (hour >= 17 && hour < 21) ? -1 : 0;
    // Recycle the farthest person when full, so the crowd follows the player (e.g. after a train ride)
    if (this.peds.length >= target && this.peds.length) {
      let far: Ped | null = null, fd = 100;
      for (const p of this.peds) {
        if (p.police) continue;
        const d = Math.hypot(p.x - focus.x, p.z - focus.z);
        if (d > fd) { fd = d; far = p; }
      }
      if (far) far.alive = false;
    }
    // Spatial hash of last frame's positions for spacing and spawn checks.
    for (const list of this.hash.values()) {
      list.length = 0;
      this.bucketPool.push(list);
    }
    this.hash.clear();
    for (const p of this.peds) {
      const k = hashKey(p.x, p.z);
      let list = this.hash.get(k);
      if (!list) this.hash.set(k, (list = this.bucketPool.pop() ?? []));
      list.push(p);
    }
    this.frameNo++;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.peds.length < target) {
      this.spawnTimer = 0.02;
      const startup = this.peds.length < target * 0.6;
      if (Math.random() < 0.28) this.spawnStander(focus);
      else this.spawnWalker(focus, startup ? 8 : 60, 150);
      if (Math.random() < 0.02) this.spawnPolice(focus);
    }
    const avoid = this.avoid();
    const pos = this.posTmp;
    this.crosserCount = 0;
    for (const p of this.peds) {
      const d = Math.hypot(p.x - focus.x, p.z - focus.z);
      if (d > 190 || (this.peds.length > target * 1.15 && d > 120 && !p.police)) { p.alive = false; continue; }
      if (p.attention > 0) {
        p.attention -= dt;
        const t = avoid[0];
        if (t) p.yaw = Math.atan2(t.x - p.x, t.z - p.z);
        continue;
      }
      if (!p.walking || !p.lane) continue;
      // Far people (out past 60 m) update in three interleaved groups with a 3× step (PRINCIPLES A1).
      let pdt = dt;
      if (d > 60) {
        if ((p.id + this.frameNo) % 3 !== 0) continue;
        pdt = dt * 3;
      }

      // ---- keep clear of players and other people (steering, not physics)
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      let slow = 1, dodgeTo = 0;
      const steer = (ox: number, oz: number, radius: number, oncoming: boolean, still: boolean) => {
        const dx = ox - p.x, dz = oz - p.z;
        const dd = Math.hypot(dx, dz);
        if (dd > radius + 1.6) return;
        const ahead = dx * fx + dz * fz;
        const lat = dx * fz - dz * fx; // + = obstacle to our left
        if (ahead > -0.2 && ahead < radius + 1.4 && Math.abs(lat) < radius + 0.15) {
          if (oncoming) dodgeTo = Math.max(dodgeTo, 0.55); // both keep left
          else if (still) dodgeTo = lat > 0 ? Math.min(dodgeTo, -0.7) : Math.max(dodgeTo, 0.7);
          else if (ahead > 0) slow = Math.min(slow, Math.max(0, (dd - radius * 0.7) / 0.6)); // follow
        }
        if (dd < radius * 0.75 && ahead > 0) slow = Math.min(slow, 0.15);
      };
      for (const o of avoid) steer(o.x, o.z, 1.0, false, true);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const o of this.hash.get(hashKey(p.x + dx * HASH_CELL, p.z + dz * HASH_CELL)) ?? []) {
          if (o === p) continue;
          const oncoming = o.walking && Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz < -0.3;
          steer(o.x, o.z, PERSONAL, oncoming, !o.walking || o.attention > 0);
        }
      }
      p.dodge += (dodgeTo - p.dodge) * Math.min(1, pdt * 3);
      p.cur = p.speed * slow;
      const step = p.cur * pdt;

      // ---- crossing a junction: straight line to the next footpath
      if (p.cross) {
        const c = p.cross;
        c.t += step;
        const f = Math.min(1, c.t / c.len);
        p.x = c.x0 + (c.x1 - c.x0) * f;
        p.z = c.z0 + (c.z1 - c.z0) * f;
        const yaw = Math.atan2(c.x1 - c.x0, c.z1 - c.z0);
        p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, pdt * 8);
        p.ty = ROAD_Y;
        p.y += (p.ty - p.y) * Math.min(1, pdt * 10);
        if (f >= 1) p.cross = null;
        else this.noteCrosser(p);
        continue;
      }

      p.s += step;
      const len = this.roads.laneLength(p.lane);
      if (p.s >= len) {
        if (!this.turnAtJunction(p, commute, pos)) continue;
        if (p.cross) continue;
      }
      const e = this.roads.edges[p.lane.edge];

      // ---- look ahead for walls (footpath cut by a building), other roads and the surface height
      p.checkT -= pdt;
      if (p.checkT <= 0) {
        p.checkT = 0.3 + Math.random() * 0.25;
        const ahead = Math.min(len, p.s + 2.5);
        this.roads.sample(p.lane, ahead, this.walkOffset(p, e.w), pos);
        const onRoad = this.roads.onCarriageway(pos.x, pos.z, p.lane.edge, 0.2);
        if (onRoad && len - p.s < 22) {
          // Near the end of the block: the junction starts here, so cross now.
          if (!this.turnAtJunction(p, commute, pos)) continue;
          if (p.cross) continue;
        } else if (onRoad || this.blocked(pos.x, pos.z, 0.25)) {
          // Mid-block the footpath is cut (parallel road, or a building on the pavement): walk across
          // to the other footpath if it's clear, otherwise turn back; give up after two U-turns.
          if (!p.flipped && this.footpathPoint(p, -p.side, ahead, pos)) {
            p.side = -p.side;
            p.flipped = true;
            const gap = Math.hypot(pos.x - p.x, pos.z - p.z);
            if (gap > 0.6) p.cross = { x0: p.x, z0: p.z, x1: pos.x, z1: pos.z, t: 0, len: gap };
            p.s = ahead;
            continue;
          }
          if (++p.reversed > 2) { p.alive = false; continue; }
          p.lane = { edge: p.lane.edge, fwd: !p.lane.fwd };
          p.s = len - p.s;
          p.side = -p.side;
          p.flipped = false;
        }
        const g = this.groundAt(p.x, p.z, 1.2);
        p.ty = g > 0.1 && g < 0.5 ? g : pavementWidth(e.w) ? PAVEMENT_HEIGHT : ROAD_Y;
      }
      this.roads.sample(p.lane, p.s, this.walkOffset(p, e.w), pos);
      p.x = pos.x;
      p.z = pos.z;
      p.yaw += Math.atan2(Math.sin(pos.yaw - p.yaw), Math.cos(pos.yaw - p.yaw)) * Math.min(1, pdt * 6);
      p.y += (p.ty - p.y) * Math.min(1, pdt * 10);
    }
    this.peds = this.peds.filter((p) => {
      if (!p.alive && p.near) this.releaseNear(p);
      return p.alive;
    });
    this.updateNear(dt, focus);
    this.writeBatches(focus);
  }

  /**
   * Picks the next lane at the junction ahead and walks straight to the first clear footpath point on
   * it (crossing the road if it's on the far side). Returns false if the person has nowhere to go.
   */
  private turnAtJunction(p: Ped, commute: number, pos: { x: number; z: number; yaw: number }) {
    const lane = p.lane!;
    const end = this.roads.laneEnd(lane);
    let options = this.roads.lanesFrom(end).filter((l) => l.edge !== lane.edge);
    if (!options.length) options = this.roads.lanesFrom(end);
    // Commuters: drift towards (morning) or away from (evening) the nearest station
    if (commute && options.length > 1 && Math.random() < 0.6) {
      const st = this.nearestStation(p.x, p.z);
      if (st) {
        options.sort((a, b) => {
          const ea = this.roads.nodePos(this.roads.laneEnd(a)), eb = this.roads.nodePos(this.roads.laneEnd(b));
          const da = Math.hypot(ea.x - st.x, ea.y - st.z), db = Math.hypot(eb.x - st.x, eb.y - st.z);
          return commute * (da - db);
        });
        options = [options[0], ...options.slice(1).sort(() => Math.random() - 0.5)];
      }
    } else options = options.slice().sort(() => Math.random() - 0.5);
    // Try each candidate lane (preferred first): the first footpath point past the junction's other
    // carriageways must be clear of buildings; try our side, then the far side.
    for (const next of options) {
      const ne = this.roads.edges[next.edge];
      const nlen = this.roads.laneLength(next);
      const prevLane = p.lane;
      p.lane = next;
      for (const side of [p.side, -p.side]) {
        let s0 = 0.5, clear = false;
        const prevSide = p.side;
        p.side = side;
        for (let s = 0.5; s < Math.min(nlen - 1, 24); s += 1.5) {
          this.roads.sample(next, s, this.walkOffset(p, ne.w), pos);
          s0 = s;
          if (!this.roads.onCarriageway(pos.x, pos.z, next.edge, 0.2)) { clear = true; break; }
        }
        p.side = prevSide;
        if (!clear || !this.footpathPoint(p, side, s0, pos)) continue;
        p.side = side;
        p.flipped = false;
        p.reversed = 0;
        p.dodge = 0;
        p.s = s0;
        const gap = Math.hypot(pos.x - p.x, pos.z - p.z);
        if (gap > 0.6) p.cross = { x0: p.x, z0: p.z, x1: pos.x, z1: pos.z, t: 0, len: gap };
        return true;
      }
      p.lane = prevLane;
    }
    p.alive = false;
    return false;
  }

  private noteCrosser(p: Ped) {
    let v = this.crossers[this.crosserCount];
    if (!v) this.crossers.push((v = new THREE.Vector3()));
    v.set(p.x, p.y, p.z);
    this.crosserCount++;
  }

  private nearestStation(x: number, z: number) {
    let best = null, bd = Infinity;
    for (const s of this.stations) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return bd < 1500 ? best : null;
  }

  private parkCapsules() {
    for (let i = 0; i < this.capsules.length; i++) {
      if (!this.capsuleOwner[i]) continue;
      this.capsuleOwner[i] = null;
      this.capsules[i].setTranslation({ x: 0, y: -1000 - i * 3, z: 0 }, false);
    }
  }

  /** Swap the closest people to full animated characters (and back when they walk away); give the nearest solid capsules. */
  private updateNear(dt: number, focus: THREE.Vector3) {
    const sorted = this.sortBuf;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      const e = sorted[i] ?? (sorted[i] = { p, d: 0 });
      e.p = p;
      e.d = Math.hypot(p.x - focus.x, p.z - focus.z);
    }
    sorted.length = this.peds.length;
    sorted.sort((a, b) => a.d - b.d);
    for (let i = 0; i < sorted.length; i++) {
      const { p, d } = sorted[i];
      const want = p.police || (i < this.opts.near && d < NEAR_DIST);
      if (want && !p.near) this.acquireNear(p);
      else if (!want && p.near && d > NEAR_DIST + 4) this.releaseNear(p);
      if (p.near) {
        const c = p.near;
        c.root.visible = true;
        c.root.position.set(p.x, p.y, p.z);
        c.root.rotation.y = p.yaw;
        if (p.walking && p.attention <= 0) {
          c.setAction(null);
          c.setAnim('walk');
          c.update(dt, p.cur);
        } else {
          c.setAnim('idle');
          const act: ActionName | null = p.attention > 0 ? 'talk' : p.clip === VAT_CLIP.phone ? 'phone_text' : p.clip === VAT_CLIP.talk ? 'talk' : null;
          c.setAction(act);
          c.update(dt, 0);
        }
      }
    }
    for (let i = 0; i < this.capsules.length; i++) {
      const p = sorted[i]?.d < 30 ? sorted[i].p : null;
      const body = this.capsules[i];
      if (!p) {
        if (this.capsuleOwner[i]) {
          this.capsuleOwner[i] = null;
          body.setTranslation({ x: 0, y: -1000 - i * 3, z: 0 }, false);
        }
        continue;
      }
      const at = this.capAt;
      at.x = p.x; at.y = p.y + 0.83; at.z = p.z;
      // A capsule that changes owner teleports; one that follows its person moves kinematically.
      if (this.capsuleOwner[i] !== p) body.setTranslation(at, false);
      else body.setNextKinematicTranslation(at);
      this.capsuleOwner[i] = p;
    }
  }

  private acquireNear(p: Ped) {
    if (this.loadingNear > 3) return;
    const id = p.police ? this.policeAvatar : this.baked[p.avatar]?.id;
    if (!id) return;
    this.loadingNear++;
    AnimatedCharacter.create(this.lib, id)
      .then((c) => {
        this.loadingNear--;
        if (!p.alive || p.near) return c.dispose();
        p.near = c;
        this.nearCount++;
        this.group.add(c.root);
        this.inter.set({
          id: `ped_${p.id}`, pos: c.root.position, radius: 2.2,
          label: () => (p.police ? 'Talk to the constable' : 'Talk to stranger'),
          act: () => {
            p.attention = 5;
            const lines = p.police ? POLICE_LINES : LINES;
            this.onTalk?.(p.police ? 'Constable' : 'Stranger', lines[Math.floor(Math.random() * lines.length)]);
          },
        });
      })
      .catch(() => this.loadingNear--);
  }

  private releaseNear(p: Ped) {
    if (!p.near) return;
    this.group.remove(p.near.root);
    p.near.dispose();
    p.near = null;
    this.nearCount--;
    this.inter.remove(`ped_${p.id}`);
  }

  private writeBatches(focus: THREE.Vector3) {
    const counts = this.counts, lodCounts = this.lodCounts;
    counts.length = lodCounts.length = this.batches.length;
    counts.fill(0);
    lodCounts.fill(0);
    const r2 = this.opts.drawRange * this.opts.drawRange;
    const lodD = this.opts.lodDistance ?? (this.opts.near >= 20 ? 35 : 25);
    const farIn = (lodD + 2) ** 2, farOut = (lodD - 2) ** 2;
    for (const p of this.peds) {
      if (p.near || p.avatar < 0) continue;
      const d2 = (p.x - focus.x) ** 2 + (p.z - focus.z) ** 2;
      if (d2 > r2) continue;
      if (p.far ? d2 < farOut : d2 > farIn) p.far = !p.far;
      const far = p.far;
      const b = far ? this.lodBatches[p.avatar] : this.batches[p.avatar];
      if (!b) continue;
      const i = far ? lodCounts[p.avatar]++ : counts[p.avatar]++;
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw);
      this.tmp.compose(this.v.set(p.x, p.y, p.z), this.q, this.one);
      b.mesh.setMatrixAt(i, this.tmp);
      const walkSpeed = 1.15;
      const moving = p.walking && p.attention <= 0;
      b.anim.setXYZW(i, moving ? VAT_CLIP.walk : p.clip, p.phase, moving ? p.cur / walkSpeed : 1, 0);
    }
    this.flush(this.batches, counts);
    this.flush(this.lodBatches, lodCounts);
  }

  private flush(list: { mesh: THREE.InstancedMesh; anim: THREE.InstancedBufferAttribute }[], n: number[]) {
    for (let k = 0; k < list.length; k++) {
      const b = list[k];
      b.mesh.count = n[k];
      if (!n[k]) continue;
      b.mesh.instanceMatrix.needsUpdate = true;
      b.anim.needsUpdate = true;
    }
  }

}
