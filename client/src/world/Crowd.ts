import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { toGameTime } from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import { tintNear, variantOf } from '../characters/crowdTint.ts';
import { VAT_CLIP, bakeAvatar, type BakedAvatar } from '../characters/VAT.ts';
import { Ragdoll } from '../characters/Ragdoll.ts';
import type { Physics } from '../engine/Physics.ts';
import type { Interactions } from '../game/Interactions.ts';
import { PAVEMENT_HEIGHT, pavementOffset, pavementWidth, type Lane, type RoadNetwork } from './RoadNetwork.ts';
import { footObstacles, obstacleKey } from './streetClutter.ts';

interface Crossing { x0: number; z0: number; x1: number; z1: number; t: number; len: number }

/** A walk round a junction: points to pass through, and which legs are on a carriageway (a zebra). */
interface Route { pts: number[]; road: boolean[]; i: number; t: number }

interface Ped {
  id: number;
  avatar: number;
  /** Clothing colourway (0..2) from a hash of the id: the same person keeps the same colour near and far. */
  variant: number;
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
  /** Walking round a junction: along the kerb corners, over the zebras (see `ringRoute`). */
  route: Route | null;
  /** Knocked down (hit by the player's vehicle): a ragdoll until it lies still, then up and walking again. */
  down: { doll: Ragdoll; saved: Map<THREE.Bone, [THREE.Vector3, THREE.Quaternion]>; still: number } | null;
  /** Current walking speed after slowing for people ahead (drives the walk animation). */
  cur: number;
  /** Drawn with the decimated mesh (switches with 2 m hysteresis so nobody flickers at the boundary). */
  far: boolean;
  /** Keep-left lean within the footpath (0..1). */
  lean: number;
  /** Sideways dodge (metres, + = left of travel), eased towards a target each frame. */
  dodge: number;
  /** Seconds spent barely moving; a jam is broken up when this grows (see `unjam`). */
  stuck: number;
  /** Which side this person overtakes on (+1 left, -1 right), kept while passing so they don't dither. */
  pass: number;
  /** Sides already chosen round fixed obstacles on lane `lockLane` (edge * 2 + fwd), kept until we are past them: no dithering. */
  locks: { ox: number; oz: number; t: number }[];
  lockLane: number;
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
/** Ground probe: start height, and the tallest surface a walker steps up onto (platform slabs are 0.9 m). */
const STEP_PROBE = 1.6, STEP_MAX = 1.25;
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
  /** People standing about (not walking), counted each frame so stations don't fill with them. */
  private standers = 0;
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

  /** Trouble at p (a fight, police jumping out): walkers within r hurry away, people standing about turn and stare. */
  scatter(p: { x: number; z: number }, r: number) {
    for (const q of this.peds) {
      if (q.police || Math.hypot(q.x - p.x, q.z - p.z) > r) continue;
      this.startle(q.id, q.walking);
    }
  }

  /** People currently crossing a junction (traffic yields to them). */
  crossing(): THREE.Vector3[] {
    return this.crossers.slice(0, this.crosserCount);
  }

  private newPed(init: Partial<Ped> & Pick<Ped, 'x' | 'z'>): Ped {
    const p: Ped = {
      id: this.nextId++, variant: 0, avatar: Math.floor(Math.random() * this.baked.length), walking: true, lane: null, s: 0, side: 1, speed: 1.2,
      y: ROAD_Y, ty: ROAD_Y, yaw: 0, clip: VAT_CLIP.walk, phase: Math.random() * 10, near: null, attention: 0, police: false, alive: true,
      cross: null, route: null, down: null, cur: 0, far: false, lean: 0.12 + Math.random() * 0.76, dodge: 0, stuck: 0, pass: 0, locks: [], lockLane: -1, checkT: Math.random() * 0.3, flipped: false, reversed: 0,
      ...init,
    };
    p.variant = variantOf(p.id);
    return p;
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
    const p = this.newPed({ lane: { edge: near.edge, fwd }, s: fwd ? near.s : e.len - near.s, side: Math.random() < 0.5 ? 1 : -1, speed: 1.12 + Math.random() * 0.34, x: near.x, z: near.z });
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
    // Right at the back of the footpath (the wall side), so the walking line stays open.
    const pos = this.roads.sample({ edge: near.edge, fwd: true }, near.s, side * (e.w / 2 + pw - 0.35));
    const x = pos.x, z = pos.z;
    if (Math.hypot(x - focus.x, z - focus.z) < 12 || this.crowdedAt(x, z, 1.6) || this.blocked(x, z, 0.6)) return;
    // Probe from above a station platform (0.9 m): people stood waist-deep in those slabs before.
    const g = this.groundAt(x, z, STEP_PROBE);
    const y = g > 0.1 && g < STEP_MAX ? g : PAVEMENT_HEIGHT;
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

  /** Whether walkOffset would honour dodge `d` unclamped (within 5 cm), i.e. the footpath has room for it. */
  private dodgeFits(p: Ped, w: number, d: number) {
    const pw = pavementWidth(w);
    if (!pw) return Math.abs(d) <= 0.35;
    const m = pavementOffset(w) + (p.lean - 0.5) * (pw - 0.56) * p.side + d * p.side;
    return m >= w / 2 + 0.23 && m <= w / 2 + pw - 0.23;
  }

  /** People riding the trains near the player (Trains.passengers): drawn with the same instanced crowd. */
  passengers: readonly { x: number; y: number; z: number; yaw: number; sit: boolean; seed: number }[] = [];

  /** A circle ordinary walkers are kept out of (a cutscene is being filmed there). Police stay. */
  keepClear: { x: number; z: number; r: number } | null = null;

  update(dt: number, focus: THREE.Vector3, gameMinutes: number, active: boolean) {
    this.clock += dt;
    if (this.keepClear) {
      const k = this.keepClear;
      for (const p of this.peds) if (!p.police && Math.hypot(p.x - k.x, p.z - k.z) < k.r) p.alive = false;
    }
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
      if (Math.random() < 0.1 && this.standers < Math.max(4, target * 0.08)) this.spawnStander(focus);
      else this.spawnWalker(focus, startup ? 8 : 60, 150);
      if (Math.random() < 0.02) this.spawnPolice(focus);
    }
    const avoid = this.avoid();
    const pos = this.posTmp;
    this.crosserCount = 0;
    let standing = 0;
    for (const p of this.peds) if (!p.walking && !p.police) standing++;
    this.standers = standing;
    for (const p of this.peds) {
      const d = Math.hypot(p.x - focus.x, p.z - focus.z);
      if (d > 190 || (this.peds.length > target * 1.15 && d > 120 && !p.police)) { p.alive = false; continue; }
      if (p.attention > 0) {
        p.attention -= dt;
        const t = avoid[0];
        if (t) p.yaw = Math.atan2(t.x - p.x, t.z - p.z);
        continue;
      }
      if (!p.walking || !p.lane || p.down) continue;
      // Far people (out past 60 m) update in three interleaved groups with a 3× step (PRINCIPLES A1).
      let pdt = dt;
      if (d > 60) {
        if ((p.id + this.frameNo) % 3 !== 0) continue;
        pdt = dt * 3;
      }

      // ---- keep clear of players and other people (steering, not physics)
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      let slow = 1, dodgeTo = 0;
      let passing = false;
      const laneW = this.roads.edges[p.lane.edge].w;
      const laneKey = p.lane.edge * 2 + (p.lane.fwd ? 1 : 0);
      const steer = (ox: number, oz: number, radius: number, oncoming: boolean, still: boolean, oSpeed = 0) => {
        const dx = ox - p.x, dz = oz - p.z;
        const dd = Math.hypot(dx, dz);
        if (dd > radius + 2.2) return;
        const ahead = dx * fx + dz * fz;
        const lat = dx * fz - dz * fx; // + = obstacle to our left
        // A side chosen for this fixed obstacle holds until we are past it. (Re-deciding every frame from lat, which
        // moves with our own sidestep and yaw, made walkers shimmy and swap sides.)
        if (still && p.lockLane === laneKey) {
          const i = p.locks.findIndex((l) => l.ox === ox && l.oz === oz);
          if (i >= 0) {
            if (ahead < -0.5) p.locks.splice(i, 1);
            else { const t = p.locks[i].t; if (Math.abs(t) > Math.abs(dodgeTo)) dodgeTo = t; return; }
          }
        }
        if (ahead > -0.2 && ahead < radius + 2.0 && Math.abs(lat) < radius + 0.15) {
          if (oncoming) dodgeTo = Math.max(dodgeTo, 0.55); // both keep left
          else if (still && !pavementWidth(laneW)) dodgeTo = lat > 0 ? Math.min(dodgeTo, -0.8) : Math.max(dodgeTo, 0.8); // gullies: as before
          else if (still) {
            // Pass on whichever side has room on the footpath (walkOffset clamps the dodge), nearest first;
            // the targets are in dodge units, so they hold still while we move. No room: slow down and wait.
            const clear = radius + 0.35;
            // (On a junction route there is no lane footpath to measure: a sidestep of 0.4 m is all it can take.)
            const sides = [p.dodge + lat - clear, p.dodge + lat + clear].filter((t) => (p.route ? Math.abs(t) <= 0.4 : this.dodgeFits(p, laneW, t)));
            const t = sides.sort((a, b) => Math.abs(a - p.dodge) - Math.abs(b - p.dodge))[0];
            if (t !== undefined) {
              if (Math.abs(t) > Math.abs(dodgeTo)) dodgeTo = t;
              if (p.lockLane !== laneKey) { p.locks.length = 0; p.lockLane = laneKey; }
              if (p.locks.length < 4) p.locks.push({ ox, oz, t });
            }
            else slow = Math.min(slow, Math.max(0, (dd - radius - 0.3) / 0.8));
          }
          else if (ahead > 0) {
            // Someone ahead going our way. If they are slower, walk round them instead of queueing:
            // pick a side once (away from them) and keep it until we are past.
            if (oSpeed < p.speed - 0.05) {
              if (!p.pass) p.pass = lat > 0 ? -1 : 1;
              dodgeTo = p.pass * 0.85;
              passing = true;
              // Only brake if we are about to walk into their back before the sidestep has happened.
              if (Math.abs(lat) < radius * 0.7) slow = Math.min(slow, Math.max(0.35, (dd - radius * 0.6) / 0.9));
            } else slow = Math.min(slow, Math.max(0, (dd - radius * 0.7) / 0.6)); // same pace: follow
          }
        }
        if (dd < radius * 0.75 && ahead > 0 && Math.abs(lat) < radius * 0.6) slow = Math.min(slow, 0.15);
      };
      for (const o of avoid) steer(o.x, o.z, 1.0, false, true);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const o of this.hash.get(hashKey(p.x + dx * HASH_CELL, p.z + dz * HASH_CELL)) ?? []) {
          if (o === p) continue;
          const oncoming = o.walking && Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz < -0.3;
          steer(o.x, o.z, PERSONAL, oncoming, !o.walking || o.attention > 0, o.cur);
        }
        // Bins, carts, junction boxes, barricades on the footpath (Andheri street clutter): step round them.
        for (const o of footObstacles.get(obstacleKey(p.x + dx * HASH_CELL, p.z + dz * HASH_CELL)) ?? []) steer(o.x, o.z, o.r, false, true);
      }
      if (!passing) p.pass = 0;
      p.dodge += (dodgeTo - p.dodge) * Math.min(1, pdt * 3);
      p.cur = p.speed * slow;
      // Jams: someone who has hardly moved for a while changes their line on the footpath; if that
      // doesn't free them they turn back, or (out of the player's sight line) are simply recycled.
      if (p.cur < 0.3) p.stuck += pdt;
      else p.stuck = Math.max(0, p.stuck - pdt * 2);
      if (p.stuck > 2.5 && !p.cross && !p.route && this.unjam(p, d)) continue;
      const step = p.cur * pdt;

      // ---- walking round a junction: leg by leg, on the footpath corners and over the zebras
      if (p.route) {
        const r = p.route;
        r.t += step;
        let ax = r.pts[r.i * 2], az = r.pts[r.i * 2 + 1], bx = r.pts[r.i * 2 + 2], bz = r.pts[r.i * 2 + 3];
        let L = Math.hypot(bx - ax, bz - az);
        while (r.t >= L && r.i < r.pts.length / 2 - 2) {
          r.t -= L;
          r.i++;
          ax = r.pts[r.i * 2]; az = r.pts[r.i * 2 + 1]; bx = r.pts[r.i * 2 + 2]; bz = r.pts[r.i * 2 + 3];
          L = Math.hypot(bx - ax, bz - az);
        }
        const f = L > 0 ? Math.min(1, r.t / L) : 1;
        p.x = ax + (bx - ax) * f;
        p.z = az + (bz - az) * f;
        // Round a bin on the corner: sidestep along the leg's left normal (small, so it stays on the kerb corner).
        if (L > 0.05 && p.dodge) {
          const side = Math.max(-0.4, Math.min(0.4, p.dodge)) / L;
          p.x += (bz - az) * side;
          p.z -= (bx - ax) * side;
        }
        if (L > 0.05) {
          const yaw = Math.atan2(bx - ax, bz - az);
          p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, pdt * 8);
        }
        p.checkT -= pdt;
        if (p.checkT <= 0) {
          p.checkT = 0.25;
          const g = this.groundAt(p.x, p.z, STEP_PROBE);
          p.ty = g > 0.1 && g < STEP_MAX ? g : ROAD_Y;
        }
        p.y += (p.ty - p.y) * Math.min(1, pdt * 10);
        if (r.road[r.i]) this.noteCrosser(p);
        if (f >= 1 && r.i >= r.pts.length / 2 - 2) p.route = null;
        continue;
      }

      // ---- crossing a junction: straight line to the next footpath
      if (p.cross) {
        const c = p.cross;
        c.t += step;
        const f = Math.min(1, c.t / c.len);
        p.x = c.x0 + (c.x1 - c.x0) * f;
        p.z = c.z0 + (c.z1 - c.z0) * f;
        const yaw = Math.atan2(c.x1 - c.x0, c.z1 - c.z0);
        p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, pdt * 8);
        // Turning a corner on the footpath is not a road crossing: stay on whatever surface is underfoot.
        p.checkT -= pdt;
        if (p.checkT <= 0) {
          p.checkT = 0.25;
          const g = this.groundAt(p.x, p.z, STEP_PROBE);
          p.ty = g > 0.1 && g < STEP_MAX ? g : ROAD_Y;
        }
        p.y += (p.ty - p.y) * Math.min(1, pdt * 10);
        if (f >= 1) p.cross = null;
        else this.noteCrosser(p);
        continue;
      }

      p.s += step;
      const len = this.roads.laneLength(p.lane);
      // The footpath ends where the road is cut back for a junction: that is where people turn.
      const footEnd = this.roads.laneSpan(p.lane).end;
      if (p.s >= footEnd - 0.2) {
        if (!this.turnAtJunction(p, commute, pos)) continue;
        if (p.cross || p.route) continue;
      }
      const e = this.roads.edges[p.lane.edge];

      // ---- look ahead for walls (footpath cut by a building), other roads and the surface height
      p.checkT -= pdt;
      if (p.checkT <= 0) {
        p.checkT = 0.3 + Math.random() * 0.25;
        const ahead = Math.min(len, p.s + 2.5);
        this.roads.sample(p.lane, ahead, this.walkOffset(p, e.w), pos);
        const onRoad = this.roads.onCarriageway(pos.x, pos.z, p.lane.edge, 0.2);
        if (onRoad && footEnd - p.s < 22 && !this.roads.ring(this.roads.laneEnd(p.lane))) {
          // A road with no junction patch (an old map, or a bend where two roads meet): turn here.
          if (!this.turnAtJunction(p, commute, pos)) continue;
          if (p.cross || p.route) continue;
        } else if (onRoad || this.blocked(pos.x, pos.z, 0.25)) {
          // Mid-block the footpath is cut (a parallel road, or a building on the pavement). People do
          // not cut across the carriageway here: they turn back (and are recycled after two U-turns).
          if (++p.reversed > 2) { p.alive = false; continue; }
          p.lane = { edge: p.lane.edge, fwd: !p.lane.fwd };
          p.s = len - p.s;
          p.side = -p.side;
          p.flipped = false;
        }
        const g = this.groundAt(p.x, p.z, STEP_PROBE);
        p.ty = g > 0.1 && g < STEP_MAX ? g : pavementWidth(e.w) ? PAVEMENT_HEIGHT : ROAD_Y;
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
  /**
   * Breaks up a knot of people. First a new line across the footpath, then an about-turn; someone far
   * enough from the player that nobody will notice is removed instead. Returns true when the person
   * should skip the rest of this frame's walking.
   */
  private unjam(p: Ped, distToPlayer: number) {
    if (p.stuck < 4.5) {
      // Once per jam: take the other half of the footpath.
      if (p.stuck - 2.5 < 0.2) p.lean = p.lean > 0.5 ? 0.12 + Math.random() * 0.25 : 0.63 + Math.random() * 0.25;
      return false;
    }
    p.stuck = 0;
    if (distToPlayer > 28) {
      p.alive = false;
      return true;
    }
    const lane = p.lane!;
    const len = this.roads.laneLength(lane);
    p.lane = { edge: lane.edge, fwd: !lane.fwd };
    p.s = len - p.s;
    p.side = -p.side;
    p.dodge = 0;
    p.pass = 0;
    return false;
  }

  private turnAtJunction(p: Ped, commute: number, pos: { x: number; z: number; yaw: number }) {
    const lane = p.lane!;
    const end = this.roads.laneEnd(lane);
    let options = this.roads.walksFrom(end).filter((l) => l.edge !== lane.edge);
    if (!options.length) options = this.roads.walksFrom(end);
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
    // At a junction with a patch: walk round it (kerb corners, zebras), to the first clear option.
    const ring = this.roads.ring(end);
    if (ring) {
      for (const next of options) if (this.ringRoute(p, end, ring, lane, next, pos)) return true;
    }
    // Try each candidate lane (preferred first): the first footpath point past the junction's other
    // carriageways must be clear of buildings; try our side, then the far side.
    for (const next of options) {
      const ne = this.roads.edges[next.edge];
      const nlen = this.roads.laneLength(next);
      const prevLane = p.lane;
      p.lane = next;
      for (const side of [p.side, -p.side]) {
        const span0 = this.roads.laneSpan(next).start;
        let s0 = span0 + 0.5, clear = false;
        const prevSide = p.side;
        p.side = side;
        for (let s = span0 + 0.5; s < Math.min(nlen - 1, span0 + 24); s += 1.5) {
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

  /**
   * The walk round a junction from the end of the footpath we are on to the start of one on `next`
   * (junctions: tools/osm/streets.mjs, client/src/world/junctions.ts). The footpath ends
   * round the junction form a ring: going round, the gap between two roads is a kerb corner (walked on
   * the corner footpath) and each road's mouth is a zebra crossing. Of the two ways round, take the one
   * with fewer crossings (then the shorter). Sets p.route, p.lane, p.s and p.side; false if no clear way.
   */
  private ringRoute(p: Ped, node: number, ring: [number, number][], from: Lane, next: Lane, pos: { x: number; z: number; yaw: number }) {
    const k = ring.length;
    const n = this.roads.nodePos(node);
    const fromEnd = from.fwd ? 1 : 0, nextEnd = next.fwd ? 0 : 1;
    const ia = ring.findIndex(([e, f]) => e === from.edge && f === fromEnd);
    const ib = ring.findIndex(([e, f]) => e === next.edge && f === nextEnd);
    if (ia < 0 || ib < 0) return false;
    // Each ring end: direction away from the node, cut-back, footpath line and kerb offsets.
    const geo = ring.map(([ei, f]) => {
      const e = this.roads.edges[ei];
      const away: Lane = { edge: ei, fwd: f === 0 };
      const probe = this.roads.sample(away, Math.min(8, e.len * 0.4), 0, { x: 0, z: 0, yaw: 0 });
      let ux = probe.x - n.x, uz = probe.z - n.y;
      const l = Math.hypot(ux, uz) || 1;
      ux /= l; uz /= l;
      return { ux, uz, trim: f === 0 ? e.trimA : e.trimB, off: pavementOffset(e.w), w: e.w };
    });
    // A point by end i: `along` from the node, `side` (+1 = its anticlockwise side) at the footpath line.
    const pt = (i: number, along: number, side: number) => {
      const g = geo[i];
      return [n.x + g.ux * along - g.uz * g.off * side, n.y + g.uz * along + g.ux * g.off * side] as const;
    };
    // Where we are on the ring, and where the next footpath starts. Arriving, our left is the
    // anticlockwise side of the road we came along; leaving, our left is its clockwise side.
    const posA = 2 * ia + (p.side > 0 ? 1 : 0);
    let best: { pts: number[]; road: boolean[]; crossings: number; side: number } | null = null;
    for (const side of [p.side, -p.side]) {
      const posB = 2 * ib + (side > 0 ? 0 : 1);
      for (const dir of [1, -1]) {
        const pts = [p.x, p.z], road: boolean[] = [];
        let cur = posA, crossings = 0, steps = 0;
        while (cur !== posB && steps++ < 2 * k + 1) {
          const nxt = (cur + dir + 2 * k) % (2 * k);
          const i = Math.floor(cur / 2), j = Math.floor(nxt / 2);
          if (i === j) {
            // Across road i at its zebra.
            const s = cur % 2 ? 1 : -1, z = geo[i].trim + 1.9;
            const a = pt(i, z, s), b = pt(i, z, -s), c = pt(i, geo[i].trim + 0.3, -s);
            pts.push(a[0], a[1]); road.push(false);
            pts.push(b[0], b[1]); road.push(true);
            pts.push(c[0], c[1]); road.push(false);
            crossings++;
          } else {
            // Round the kerb corner between roads i and j, through the corner of the two footpath lines.
            const si = cur % 2 ? 1 : -1, sj = nxt % 2 ? 1 : -1;
            const gi = geo[i], gj = geo[j];
            const ax = n.x - gi.uz * gi.off * si, az = n.y + gi.ux * gi.off * si;
            const bx = n.x - gj.uz * gj.off * sj, bz = n.y + gj.ux * gj.off * sj;
            const det = gi.ux * gj.uz - gi.uz * gj.ux;
            if (Math.abs(det) > 0.05) {
              const dx = bx - ax, dz = bz - az;
              const s = (dx * gj.uz - dz * gj.ux) / det;
              if (s > -1 && s < gi.trim + 6) {
                const cx = ax + gi.ux * s, cz = az + gi.uz * s;
                pts.push(cx, cz); road.push(false);
              }
            }
            const e = pt(j, geo[j].trim + 0.3, sj);
            pts.push(e[0], e[1]); road.push(false);
          }
          cur = nxt;
        }
        if (cur !== posB) continue;
        if (!best || crossings < best.crossings || (crossings === best.crossings && pts.length < best.pts.length)) best = { pts, road, crossings, side };
      }
    }
    if (!best) return false;
    // Join the next footpath where its own line starts (lean and all), and check that spot is clear.
    p.lane = next;
    const prevSide = p.side;
    p.side = best.side;
    const s0 = this.roads.laneSpan(next).start + 0.4;
    this.roads.sample(next, s0, this.walkOffset(p, this.roads.edges[next.edge].w), pos);
    if (this.blocked(pos.x, pos.z, 0.25)) {
      p.lane = from;
      p.side = prevSide;
      return false;
    }
    best.pts.push(pos.x, pos.z);
    best.road.push(false);
    p.s = s0;
    p.flipped = false;
    p.reversed = 0;
    p.dodge = 0;
    p.route = { pts: best.pts, road: best.road, i: 0, t: 0 };
    return true;
  }

  /**
   * Knocks down the people inside a vehicle's footprint (centre x, z, heading yaw, length, width) moving
   * at `speed` m/s. Close people (drawn as full characters) fall as ragdolls, thrown along the vehicle's
   * path; the rest (too far to see clearly) just step out of the way. Returns how many were hit.
   */
  hitBy(x: number, z: number, yaw: number, len: number, wid: number, speed: number) {
    if (Math.abs(speed) < 3 || !this.physics) return 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let hits = 0;
    for (const p of this.peds) {
      if (p.down || p.police) continue;
      const dx = p.x - x, dz = p.z - z;
      const along = dx * fx + dz * fz, lat = dx * fz - dz * fx;
      if (Math.abs(along) > len / 2 + 0.35 || Math.abs(lat) > wid / 2 + 0.3) continue;
      hits++;
      p.route = null;
      p.cross = null;
      if (!p.near) {
        // Out of sight range: no ragdoll, they are simply not there any more.
        p.alive = false;
        continue;
      }
      const c = p.near;
      c.root.position.set(p.x, p.y, p.z);
      c.root.rotation.y = p.yaw;
      c.root.updateMatrixWorld(true);
      const s = Math.sign(speed) * Math.min(14, Math.abs(speed));
      const push = new THREE.Vector3(fx * s * 0.75 + (lat > 0 ? fz : -fz) * 1.2, 2 + Math.abs(s) * 0.18, fz * s * 0.75 + (lat > 0 ? -fx : fx) * 1.2);
      p.down = { doll: new Ragdoll(this.physics, c.boneMap as Record<string, THREE.Bone | undefined>, push), saved: c.saveBones(), still: 0 };
      c.frozen = true;
      c.setAction(null);
      p.walking = false;
    }
    return hits;
  }

  /** A knocked-down person: the ragdoll poses them; once still for a moment they get up and walk on. */
  private updateDown(p: Ped, dt: number) {
    const d = p.down!, c = p.near!;
    c.root.visible = true;
    d.doll.update(dt);
    if (!d.doll.settled) return;
    d.still += dt;
    if (d.still < 1.5) return;
    const at = d.doll.restingPoint();
    d.doll.dispose();
    c.restoreBones(d.saved);
    c.frozen = false;
    p.down = null;
    // Back to the nearest footpath.
    const near = this.roads.nearest(at.x, at.z, 40);
    if (!near) {
      p.alive = false;
      return;
    }
    const e = this.roads.edges[near.edge];
    p.lane = { edge: near.edge, fwd: Math.random() < 0.5 };
    p.s = p.lane.fwd ? near.s : e.len - near.s;
    p.side = Math.random() < 0.5 ? 1 : -1;
    const pos = { x: 0, z: 0, yaw: 0 };
    if (!this.footpathPoint(p, p.side, p.s, pos) && !this.footpathPoint(p, -p.side, p.s, pos)) {
      p.alive = false;
      return;
    }
    p.x = at.x;
    p.z = at.z;
    p.yaw = Math.atan2(pos.x - at.x, pos.z - at.z);
    const gap = Math.hypot(pos.x - at.x, pos.z - at.z);
    if (gap > 0.6) p.cross = { x0: at.x, z0: at.z, x1: pos.x, z1: pos.z, t: 0, len: gap };
    p.walking = true;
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
      if (p.near && p.down) {
        this.updateDown(p, dt);
        continue;
      }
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
        if (!p.police && this.baked[p.avatar]) tintNear(c.root, this.baked[p.avatar].tint, p.variant);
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
    if (p.down) {
      p.down.doll.dispose();
      p.down = null;
    }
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
      b.anim.setXYZW(i, moving ? VAT_CLIP.walk : p.clip, p.phase, moving ? p.cur / walkSpeed : 1, p.variant);
    }
    // Train passengers: seated on the benches or standing in the doorways (always the full mesh: they are close).
    const nb = this.batches.length;
    if (nb) {
      for (const q of this.passengers) {
        const a = Math.abs(q.seed) % nb;
        const b = this.batches[a];
        if (!b || counts[a] >= this.opts.max) continue;
        const i = counts[a]++;
        this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, q.yaw);
        this.tmp.compose(this.v.set(q.x, q.y, q.z), this.q, this.one);
        b.mesh.setMatrixAt(i, this.tmp);
        const clip = q.sit ? VAT_CLIP.sit : (q.seed >> 4) % 3 === 0 ? VAT_CLIP.phone : VAT_CLIP.idle;
        b.anim.setXYZW(i, clip, (Math.abs(q.seed) % 97) / 10, 1, (Math.abs(q.seed) >> 7) % 3);
      }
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
