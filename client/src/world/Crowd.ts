import * as THREE from 'three';
import { toGameTime } from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import { VAT_CLIP, bakeAvatar, type BakedAvatar } from '../characters/VAT.ts';
import type { Interactions } from '../game/Interactions.ts';
import type { Lane, RoadNetwork } from './RoadNetwork.ts';

interface Ped {
  id: number;
  avatar: number;
  walking: boolean;
  lane: Lane | null;
  s: number;
  side: number;
  speed: number;
  x: number;
  z: number;
  y: number;
  yaw: number;
  clip: number;
  phase: number;
  near: AnimatedCharacter | null;
  /** Seconds left facing the player after being spoken to. */
  attention: number;
  police: boolean;
  alive: boolean;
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
}

const NEAR_DIST = 18;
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

export class Crowd {
  readonly group = new THREE.Group();
  private baked: BakedAvatar[] = [];
  private batches: { mesh: THREE.InstancedMesh; anim: THREE.InstancedBufferAttribute }[] = [];
  private peds: Ped[] = [];
  private nextId = 1;
  private nearCount = 0;
  private policeAvatar = 'm_police';
  private spawnTimer = 0;
  private tmp = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private clock = 0;
  private ready = false;
  private loadingNear = 0;
  /** People in the world the crowd should keep clear of. */
  avoid: () => THREE.Vector3[] = () => [];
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

  private spawnWalker(focus: THREE.Vector3, minR: number, maxR: number) {
    const a = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR);
    const near = this.roads.nearest(focus.x + Math.cos(a) * r, focus.z + Math.sin(a) * r, 60);
    if (!near) return;
    const e = this.roads.edges[near.edge];
    if (e.len < 8) return;
    const fwd = Math.random() < 0.5;
    this.peds.push({
      id: this.nextId++, avatar: Math.floor(Math.random() * this.baked.length), walking: true,
      lane: { edge: near.edge, fwd }, s: fwd ? near.s : e.len - near.s, side: Math.random() < 0.5 ? 1 : -1,
      speed: 1.0 + Math.random() * 0.5, x: near.x, z: near.z, y: 0, yaw: 0, clip: VAT_CLIP.walk, phase: Math.random() * 10,
      near: null, attention: 0, police: false, alive: true,
    });
  }

  /** People standing around stations and shops: on the phone, waiting, chatting in pairs. */
  private spawnStander(focus: THREE.Vector3) {
    const st = this.stations.filter((s) => Math.hypot(s.x - focus.x, s.z - focus.z) < 220);
    if (!st.length) return;
    const s = st[Math.floor(Math.random() * st.length)];
    const x = s.x + (Math.random() - 0.5) * 70, z = s.z + (Math.random() - 0.5) * 70;
    if (Math.hypot(x - focus.x, z - focus.z) < 12) return;
    const y = this.groundAt(x, z, 4);
    const pair = Math.random() < 0.35;
    const yaw = Math.random() * Math.PI * 2;
    const make = (dx: number, dz: number, yy: number, clip: number) => this.peds.push({
      id: this.nextId++, avatar: Math.floor(Math.random() * this.baked.length), walking: false, lane: null, s: 0, side: 1,
      speed: 0, x: x + dx, z: z + dz, y, yaw: yy, clip, phase: Math.random() * 10, near: null, attention: 0, police: false, alive: true,
    });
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
    this.peds.push({
      id: this.nextId++, avatar: -1, walking: true, lane: { edge: near.edge, fwd }, s: fwd ? near.s : e.len - near.s,
      side: Math.random() < 0.5 ? 1 : -1, speed: 0.9, x: near.x, z: near.z, y: 0, yaw: 0, clip: VAT_CLIP.walk, phase: 0,
      near: null, attention: 0, police: true, alive: true,
    });
  }

  update(dt: number, focus: THREE.Vector3, gameMinutes: number, active: boolean) {
    this.clock += dt;
    for (const b of this.baked) b.uniforms.uTime.value = this.clock;
    if (!this.ready || !active) {
      for (const b of this.batches) b.mesh.count = 0;
      for (const p of this.peds) if (p.near) p.near.root.visible = false;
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
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.peds.length < target) {
      this.spawnTimer = 0.02;
      const startup = this.peds.length < target * 0.6;
      if (Math.random() < 0.28) this.spawnStander(focus);
      else this.spawnWalker(focus, startup ? 8 : 60, 150);
      if (Math.random() < 0.02) this.spawnPolice(focus);
    }
    const avoid = this.avoid();
    const pos = { x: 0, z: 0, yaw: 0 };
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
      // Step aside or wait for people in the way
      let slow = 1;
      for (const o of avoid) {
        const dx = o.x - p.x, dz = o.z - p.z;
        const dd = Math.hypot(dx, dz);
        if (dd < 1.6) {
          const ahead = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
          if (ahead > 0) slow = Math.min(slow, Math.max(0, (dd - 0.6) / 1.0));
        }
      }
      p.s += p.speed * slow * dt;
      const len = this.roads.laneLength(p.lane);
      if (p.s >= len) {
        const end = this.roads.laneEnd(p.lane);
        let options = this.roads.lanesFrom(end).filter((l) => l.edge !== p.lane!.edge);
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
            options = [options[0]];
          }
        }
        const next = options[Math.floor(Math.random() * options.length)];
        if (!next) { p.alive = false; continue; }
        p.s -= len;
        p.lane = next;
      }
      const e = this.roads.edges[p.lane.edge];
      this.roads.sample(p.lane, p.s, p.side * (e.w / 2 + 1.3), pos);
      p.x = pos.x;
      p.z = pos.z;
      p.yaw += Math.atan2(Math.sin(pos.yaw - p.yaw), Math.cos(pos.yaw - p.yaw)) * Math.min(1, dt * 6);
      p.y = 0.035;
    }
    this.peds = this.peds.filter((p) => {
      if (!p.alive && p.near) this.releaseNear(p);
      return p.alive;
    });
    this.updateNear(dt, focus);
    this.writeBatches(focus);
  }

  private nearestStation(x: number, z: number) {
    let best = null, bd = Infinity;
    for (const s of this.stations) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return bd < 1500 ? best : null;
  }

  /** Swap the closest people to full animated characters (and back when they walk away). */
  private updateNear(dt: number, focus: THREE.Vector3) {
    const sorted = this.peds.map((p) => ({ p, d: Math.hypot(p.x - focus.x, p.z - focus.z) })).sort((a, b) => a.d - b.d);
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
          c.update(dt, p.speed);
        } else {
          c.setAnim('idle');
          const act: ActionName | null = p.attention > 0 ? 'talk' : p.clip === VAT_CLIP.phone ? 'phone_text' : p.clip === VAT_CLIP.talk ? 'talk' : null;
          c.setAction(act);
          c.update(dt, 0);
        }
      }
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
    const counts = new Array(this.batches.length).fill(0);
    const r2 = this.opts.drawRange * this.opts.drawRange;
    for (const p of this.peds) {
      if (p.near || p.avatar < 0) continue;
      if ((p.x - focus.x) ** 2 + (p.z - focus.z) ** 2 > r2) continue;
      const b = this.batches[p.avatar];
      if (!b) continue;
      const i = counts[p.avatar]++;
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw);
      this.tmp.compose(new THREE.Vector3(p.x, p.y, p.z), this.q, new THREE.Vector3(1, 1, 1));
      b.mesh.setMatrixAt(i, this.tmp);
      const walkSpeed = 1.15;
      const moving = p.walking && p.attention <= 0;
      b.anim.setXYZW(i, moving ? VAT_CLIP.walk : p.clip, p.phase, moving ? p.speed / walkSpeed : 1, 0);
    }
    this.batches.forEach((b, k) => {
      b.mesh.count = counts[k];
      b.mesh.instanceMatrix.needsUpdate = true;
      b.anim.needsUpdate = true;
    });
  }
}
