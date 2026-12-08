import * as THREE from 'three';
import {
  FLAT_ORIGIN, FLAT_HALF, ITEMS, PET_FOOD, PET_SPECS, STRAY_DAYS, VET_FEE, VET_INTERVAL_DAYS, WALK_MINUTES, inChawlRoom, inFlat, toGameTime,
  type Pet, type PetKind, type PetSpec,
} from '@ml/shared';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Connection } from '../net/Connection.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import type { RemotePlayer } from '../player/RemotePlayer.ts';
import { Modal, openShop } from '../ui/Panels.ts';
import { PetModel, type PetPose } from '../world/PetModel.ts';
import type { Interactions } from './Interactions.ts';
import type { PlayerState } from './PlayerState.ts';

export interface PetsHost {
  ui: HTMLElement;
  conn: Connection;
  state: PlayerState;
  me: string;
  partnerId: string;
  scene: THREE.Scene;
  lib: AvatarLibrary;
  inter: Interactions;
  partnerName: string;
  localPlayer(): LocalPlayer;
  remote(): RemotePlayer | undefined;
  transportMode(): string;
  groundAt(x: number, z: number, fromY?: number): number;
  place(id: string): THREE.Vector3 | null;
  /** Id of the flat the player is standing in, or null. */
  insideHome(): string | null;
  /** Street door of a flat listing. */
  homeDoor(id: string): THREE.Vector3 | null;
  gameMinutes(): number;
  toast(text: string): void;
}

type Space = 'out' | 'chawl' | 'flat' | 'other';
const CHAWL = { x: 60000, z: 60000 };

const space = (p: THREE.Vector3): Space => {
  if (Math.abs(p.x) < 40000 && Math.abs(p.z) < 40000) return 'out';
  if (inChawlRoom(p.x, p.z)) return 'chawl';
  if (inFlat(p.x, p.z)) return 'flat';
  return 'other';
};

/** Walkable box of an indoor space (x0, x1, z0, z1 in world metres). */
function bounds(s: Space, me: string): [number, number, number, number] | null {
  if (s === 'chawl') return [CHAWL.x - 8.5, CHAWL.x + 8.5, CHAWL.z - 5.4, CHAWL.z + 3.3];
  if (s === 'flat') return [FLAT_ORIGIN.x - 5.4, FLAT_ORIGIN.x + 5.4, FLAT_ORIGIN.z - 3.9, FLAT_ORIGIN.z + 3.9];
  void me;
  return null;
}

/** Where a pet naps, and where it waits for you, in each home. */
function homeSpots(s: Space, me: string) {
  if (s === 'chawl') {
    const side = me === 'sarang' ? -1 : 1;
    return {
      bed: new THREE.Vector3(CHAWL.x + side * 5.2, 0, CHAWL.z - 3.6 + 0.9),
      door: new THREE.Vector3(CHAWL.x + side * 4.2, 0, CHAWL.z - 1.4),
      center: new THREE.Vector3(CHAWL.x + side * 4.2, 0, CHAWL.z - 2.6),
    };
  }
  return {
    bed: new THREE.Vector3(FLAT_ORIGIN.x - 3.0, 0, FLAT_ORIGIN.z - 1.0),
    door: new THREE.Vector3(FLAT_ORIGIN.x + 4.2, 0, FLAT_ORIGIN.z + FLAT_HALF.z - 1.8),
    center: new THREE.Vector3(FLAT_ORIGIN.x, 0, FLAT_ORIGIN.z + 0.5),
  };
}

class Actor {
  model: PetModel | null = null;
  loading = false;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  pose: PetPose = 'stand';
  visible = false;
  at: Space | null = null;
  target: THREE.Vector3 | null = null;
  wait = 0;
  excited = 0;
  idleFor = 0;
  fetch: { phase: 'throw' | 'chase' | 'return'; t: number; from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  constructor(readonly key: string, public spec: PetSpec) {}
}

const BAR = (label: string, v: number, color: string) =>
  `<div class="petbar"><span>${label}</span><i><b style="width:${Math.max(0, Math.min(100, v))}%;background:${color}"></b></i></div>`;

/**
 * Pets (PETS.md), client side: the animals themselves (follow, wander and nap at home, fetch), the stray near
 * the chawl, the Bandra shelter, the pet shop panel, and the care panel. The server owns needs, prices and
 * every check (E9); this animates and asks.
 */
export class Pets {
  private actors = new Map<string, Actor>();
  private stray: Actor;
  private shelterCats: Actor[] = [];
  private strayAt: THREE.Vector3 | null = null;
  private shelterAt: THREE.Vector3 | null = null;
  private vetAt: THREE.Vector3 | null = null;
  private ball = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshStandardMaterial({ color: 0xc7e22d, roughness: 0.9 }));
  private sentOff = new Set<string>();
  private lastLeader = new Map<string, THREE.Vector3>();

  constructor(private host: PetsHost) {
    this.stray = new Actor('stray', PET_SPECS.indie);
    this.ball.visible = false;
    host.scene.add(this.ball);
    host.conn.on('pets', (m) => {
      this.strayAt = new THREE.Vector3(m.stray.x, 0, m.stray.z);
      this.shelterAt = new THREE.Vector3(m.shelter.x, 0, m.shelter.z);
      this.vetAt = new THREE.Vector3(m.vet.x, 0, m.vet.z);
      this.addWorldSpots();
    });
  }

  private get save() {
    return this.host.state.save;
  }

  private mine(): Pet[] {
    return [...(this.save.pets ?? []), ...(this.host.state.shared.pets ?? [])];
  }

  private day() {
    return toGameTime(this.host.gameMinutes()).day;
  }

  /** Positions of animals out on the street (traffic treats them as obstacles). */
  outdoorPositions(): THREE.Vector3[] {
    return [...this.actors.values()].filter((a) => a.visible && a.at === 'out').map((a) => a.pos);
  }

  // ----------------------------------------------------------------------------- world spots
  private addWorldSpots() {
    const inter = this.host.inter;
    const strayFed = () => new Set(this.save.strayFed ?? []).size;
    const hasIndie = () => this.mine().some((p) => p.kind === 'indie');
    inter.set({
      id: 'pet_stray', pos: this.stray.pos, radius: 3, priority: 4,
      label: () => (!this.stray.visible || hasIndie() ? null : strayFed() >= STRAY_DAYS ? 'Adopt the stray dog' : `Feed the stray (${strayFed()}/${STRAY_DAYS} days)`),
      act: () => (strayFed() >= STRAY_DAYS ? this.adoptPanel('indie', 'stray') : this.host.state.act({ k: 'pet_befriend' })),
    });
    inter.addStatic({
      id: 'pet_shelter', pos: this.shelterAt!.clone(), radius: 8, priority: 3,
      label: () => 'Bandra animal shelter',
      act: () => this.adoptPanel('cat', 'shelter'),
    });
  }

  // ----------------------------------------------------------------------------- frame update
  update(dt: number) {
    const lp = this.host.localPlayer();
    const me = lp.position;
    const mySpace = space(me);
    const walking = this.host.transportMode() === 'walk';
    // Your partner's own pets that are out with them: shown following them (client-side follow, no extra traffic).
    const theirs: Pet[] = (this.host.state.partner?.pets ?? []).map((x) => ({
      id: x.id, kind: x.kind, name: x.name, owner: this.host.partnerId, home: 'chawl', hunger: 100, happiness: 100, hygiene: 100, health: 100, bond: 0,
      adopted: 0, at: 'with_you', walker: this.host.partnerId, lastVet: 0, neglect: 0, tickedAt: 0,
    }));
    const pets = [...this.mine(), ...theirs];
    const keep = new Set<string>();
    for (const pet of pets) {
      keep.add(pet.id);
      let a = this.actors.get(pet.id);
      if (!a) this.actors.set(pet.id, (a = new Actor(pet.id, PET_SPECS[pet.kind])));
      a.spec = PET_SPECS[pet.kind];
      this.updatePet(a, pet, dt, mySpace, walking);
    }
    for (const [id, a] of this.actors) {
      if (keep.has(id)) continue;
      this.hide(a);
      this.host.inter.remove(`pet_${id}`);
      this.actors.delete(id);
    }
    this.updateStray(dt, mySpace);
    this.updateShelter(dt, mySpace);
    for (const a of [...this.actors.values(), this.stray, ...this.shelterCats]) {
      if (!a.visible || !a.model) continue;
      a.model.root.position.copy(a.pos);
      a.model.root.rotation.y = a.yaw;
      a.model.update(dt, a.speed, a.pose, a.excited > 0);
      a.excited = Math.max(0, a.excited - dt);
    }
  }

  private ensureModel(a: Actor) {
    if (a.model || a.loading) return;
    a.loading = true;
    PetModel.create(this.host.lib, a.spec).then((m) => {
      a.model = m;
      a.loading = false;
      m.root.visible = a.visible;
      this.host.scene.add(m.root);
    }).catch((e) => {
      a.loading = false;
      console.warn('pet model failed', e);
    });
  }

  private show(a: Actor) {
    a.visible = true;
    this.ensureModel(a);
    if (a.model) a.model.root.visible = true;
  }

  private hide(a: Actor) {
    a.visible = false;
    if (a.model) a.model.root.visible = false;
    a.at = null;
  }

  private groundY(a: Actor, sp: Space, refY: number) {
    return sp === 'out' ? this.host.groundAt(a.pos.x, a.pos.z, refY + 1) : 0;
  }

  private place(a: Actor, p: THREE.Vector3, sp: Space) {
    a.pos.set(p.x, sp === 'out' ? this.host.groundAt(p.x, p.z, p.y + 1) : 0, p.z);
    a.at = sp;
    a.target = null;
    a.speed = 0;
  }

  /** Walks the actor toward a point; returns the speed used. */
  private step(a: Actor, to: THREE.Vector3, maxSpeed: number, dt: number, stop: number, sp: Space, refY: number) {
    const dx = to.x - a.pos.x, dz = to.z - a.pos.z;
    const d = Math.hypot(dx, dz);
    if (d <= stop) {
      a.speed = 0;
      return 0;
    }
    const v = Math.min(maxSpeed, Math.max(0.8, (d - stop) * 3));
    const nx = a.pos.x + (dx / d) * v * dt, nz = a.pos.z + (dz / d) * v * dt;
    const b = bounds(sp, this.host.me);
    a.pos.x = b ? Math.max(b[0], Math.min(b[1], nx)) : nx;
    a.pos.z = b ? Math.max(b[2], Math.min(b[3], nz)) : nz;
    a.pos.y = this.groundY(a, sp, refY);
    const want = Math.atan2(dx, dz);
    let diff = want - a.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    a.yaw += diff * Math.min(1, dt * 10);
    a.speed = v;
    return v;
  }

  // ----------------------------------------------------------------------------- one pet
  private updatePet(a: Actor, pet: Pet, dt: number, mySpace: Space, walking: boolean) {
    const lp = this.host.localPlayer();
    const meP = lp.position;
    // Registers the interaction once.
    this.registerInteraction(a, pet);
    if (pet.at === 'with_you') {
      const mineWalk = pet.walker === this.host.me;
      const leaderPos = mineWalk ? meP : this.host.remote()?.position;
      const leaderYaw = mineWalk ? lp.yaw : this.host.remote()?.yaw ?? 0;
      if (!leaderPos) return this.hide(a);
      // Pets don't ride trains or vehicles: it waits at home.
      if (mineWalk && !walking) {
        this.hide(a);
        if (!this.sentOff.has(pet.id)) {
          this.sentOff.add(pet.id);
          this.host.state.act({ k: 'pet_follow', id: pet.id, on: false });
        }
        return;
      }
      this.sentOff.delete(pet.id);
      const sp = space(leaderPos);
      if (sp === 'other') return this.hide(a);
      if (!a.visible || a.at !== sp || Math.hypot(a.pos.x - leaderPos.x, a.pos.z - leaderPos.z) > 14) {
        // Appear beside the leader (a pet that was left behind, or one we just walked through a door with).
        this.show(a);
        // Pick the first spot (behind, left, right, ahead) whose ground is level with the leader, so it never appears inside a wall.
        let spot = new THREE.Vector3(leaderPos.x - Math.sin(leaderYaw) * 1.8, leaderPos.y, leaderPos.z - Math.cos(leaderYaw) * 1.8);
        if (sp === 'out') {
          for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
            const yaw = leaderYaw + Math.PI + turn;
            const cx = leaderPos.x + Math.sin(yaw) * 1.8, cz = leaderPos.z + Math.cos(yaw) * 1.8;
            if (Math.abs(this.host.groundAt(cx, cz, leaderPos.y + 1) - leaderPos.y) < 0.45) {
              spot = new THREE.Vector3(cx, leaderPos.y, cz);
              break;
            }
          }
        }
        this.place(a, spot, sp);
      }
      if (a.fetch) return this.updateFetch(a, pet, dt, sp, leaderPos);
      const d = Math.hypot(leaderPos.x - a.pos.x, leaderPos.z - a.pos.z);
      // Trail 1.5 to 3 m behind: catch up in bursts when the leader runs.
      if (d > 3) a.idleFor = 0;
      const speed = d > 3 ? this.step(a, leaderPos, 7.5, dt, 2.2, sp, leaderPos.y) : d < 1.5 ? 0 : this.step(a, leaderPos, 1.6, dt, 1.6, sp, leaderPos.y);
      if (speed === 0) {
        a.speed = 0;
        a.idleFor += dt;
        a.pose = a.idleFor > 4 ? 'sit' : 'stand';
        const dx = leaderPos.x - a.pos.x, dz = leaderPos.z - a.pos.z;
        if (d > 0.3) a.yaw += Math.atan2(Math.sin(Math.atan2(dx, dz) - a.yaw), Math.cos(Math.atan2(dx, dz) - a.yaw)) * Math.min(1, dt * 4);
      } else a.pose = 'stand';
      return;
    }
    // Waiting at home: inside the home when you are, by the door outside, hidden elsewhere.
    const homeId = pet.home;
    const insideHome = this.host.insideHome();
    const inMyHome = (mySpace === 'chawl' && homeId === 'chawl') || (mySpace === 'flat' && insideHome === homeId);
    if (inMyHome) {
      const spots = homeSpots(mySpace, this.host.me);
      if (!a.visible || a.at !== mySpace) {
        // It was waiting: runs to greet you at the door.
        this.show(a);
        this.place(a, spots.bed, mySpace);
        a.target = spots.door.clone();
        a.excited = 4;
        a.wait = 0;
      }
      this.wander(a, dt, mySpace, spots, meP);
      return;
    }
    const door = mySpace === 'out' ? (homeId === 'chawl' ? this.host.place('chawl_gate') : this.host.homeDoor(homeId)) : null;
    if (door && Math.hypot(door.x - meP.x, door.z - meP.z) < 110) {
      if (!a.visible || a.at !== 'out') {
        this.show(a);
        this.place(a, new THREE.Vector3(door.x + 2.5, door.y, door.z + 2.5), 'out');
        a.pose = 'sit';
      }
      a.speed = 0;
      return;
    }
    if (a.visible) this.hide(a);
  }

  /** Indoors idle: wander about, nap by the bed, and trot to you when you come close. */
  private wander(a: Actor, dt: number, sp: Space, spots: ReturnType<typeof homeSpots>, me: THREE.Vector3) {
    const b = bounds(sp, this.host.me)!;
    if (a.fetch) return this.updateFetch(a, null, dt, sp, me);
    const near = Math.hypot(me.x - a.pos.x, me.z - a.pos.z);
    a.wait -= dt;
    if (a.target) {
      this.step(a, a.target, 3.2, dt, 0.5, sp, 0);
      if (Math.hypot(a.target.x - a.pos.x, a.target.z - a.pos.z) <= 0.6) {
        const napping = a.target.distanceTo(spots.bed) < 0.8;
        a.target = null;
        a.wait = napping ? 12 + Math.random() * 14 : 2 + Math.random() * 4;
        a.pose = napping ? 'lie' : Math.random() < 0.4 ? 'sit' : 'stand';
        a.speed = 0;
      }
      return;
    }
    a.speed = 0;
    if (a.excited > 0 && near < 6 && near > 1.2) {
      // Just arrived or just petted: comes to see you.
      a.pose = 'stand';
      this.step(a, me, 2.8, dt, 1.2, sp, 0);
      return;
    }
    if (a.wait <= 0) {
      a.pose = 'stand';
      if (Math.random() < 0.3) a.target = spots.bed.clone();
      else a.target = new THREE.Vector3(b[0] + 0.5 + Math.random() * (b[1] - b[0] - 1), 0, b[2] + 0.5 + Math.random() * (b[3] - b[2] - 1));
    }
  }

  // ----------------------------------------------------------------------------- fetch
  private startFetch(pet: Pet) {
    const a = this.actors.get(pet.id);
    const lp = this.host.localPlayer();
    if (!a || !a.visible) return this.host.toast(`${pet.name} isn't with you.`);
    const sp = a.at ?? 'out';
    const from = lp.position.clone();
    from.y += 1.3;
    const to = new THREE.Vector3(from.x + Math.sin(lp.yaw) * 7, 0, from.z + Math.cos(lp.yaw) * 7);
    const b = bounds(sp, this.host.me);
    if (b) {
      // Indoors the throw is shorter and stays inside the room.
      to.x = Math.max(b[0] + 0.3, Math.min(b[1] - 0.3, from.x + Math.sin(lp.yaw) * 3.2));
      to.z = Math.max(b[2] + 0.3, Math.min(b[3] - 0.3, from.z + Math.cos(lp.yaw) * 3.2));
    }
    to.y = sp === 'out' ? this.host.groundAt(to.x, to.z, lp.position.y + 1) + 0.05 : 0.05;
    a.fetch = { phase: 'throw', t: 0, from, to };
    this.ball.visible = true;
    this.ball.position.copy(from);
  }

  private updateFetch(a: Actor, pet: Pet | null, dt: number, sp: Space, leader: THREE.Vector3) {
    const f = a.fetch!;
    f.t += dt;
    if (f.phase === 'throw') {
      const k = Math.min(1, f.t / 0.9);
      this.ball.position.lerpVectors(f.from, f.to, k);
      this.ball.position.y += Math.sin(k * Math.PI) * 2.2;
      if (k >= 1) f.phase = 'chase';
      a.speed = 0;
      return;
    }
    if (f.phase === 'chase') {
      const sp0 = this.step(a, f.to, 8, dt, 0.35, sp, leader.y);
      a.pose = 'stand';
      if (sp0 === 0 || f.t > 12) {
        f.phase = 'return';
        f.t = 0;
      }
      return;
    }
    // Carry the ball in the mouth and bring it back.
    const fwd = new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
    this.ball.position.set(a.pos.x + fwd.x * 0.32, a.pos.y + 0.22, a.pos.z + fwd.z * 0.32);
    const v = this.step(a, leader, 7, dt, 1.2, sp, leader.y);
    if (v === 0 || f.t > 12) {
      this.ball.position.set(leader.x + 0.5, leader.y + 0.05, leader.z + 0.3);
      a.fetch = null;
      a.excited = 2.5;
      setTimeout(() => (this.ball.visible = false), 1800);
      if (pet) this.host.state.act({ k: 'pet_play', id: pet.id });
    }
  }

  // ----------------------------------------------------------------------------- stray and shelter
  private updateStray(dt: number, mySpace: Space) {
    const a = this.stray;
    const sa = this.strayAt;
    const mine = this.mine().some((p) => p.kind === 'indie');
    const p = this.host.localPlayer().position;
    if (!sa || mine || mySpace !== 'out' || Math.hypot(sa.x - p.x, sa.z - p.z) > 120) {
      if (a.visible) this.hide(a);
      return;
    }
    if (!a.visible) {
      this.show(a);
      this.place(a, sa, 'out');
    }
    a.wait -= dt;
    // A stray: stays around its spot, trots off a few metres now and then, wary of you until it knows you.
    if (a.target) {
      this.step(a, a.target, 1.6, dt, 0.4, 'out', p.y);
      if (Math.hypot(a.target.x - a.pos.x, a.target.z - a.pos.z) <= 0.5) {
        a.target = null;
        a.wait = 3 + Math.random() * 6;
        a.pose = Math.random() < 0.5 ? 'sit' : 'lie';
        a.speed = 0;
      }
    } else if (a.wait <= 0) {
      a.pose = 'stand';
      a.target = new THREE.Vector3(sa.x + (Math.random() - 0.5) * 6, 0, sa.z + (Math.random() - 0.5) * 6);
    }
    a.pos.y = this.host.groundAt(a.pos.x, a.pos.z, p.y + 1);
  }

  private updateShelter(dt: number, mySpace: Space) {
    const sh = this.shelterAt;
    const p = this.host.localPlayer().position;
    const near = !!sh && mySpace === 'out' && Math.hypot(sh.x - p.x, sh.z - p.z) < 90;
    if (near && !this.shelterCats.length) {
      this.shelterCats = [0, 1].map((i) => new Actor(`shelter_${i}`, PET_SPECS.cat));
    }
    this.shelterCats.forEach((a, i) => {
      if (!near) return a.visible ? this.hide(a) : undefined;
      if (!a.visible) {
        this.show(a);
        this.place(a, new THREE.Vector3(sh!.x + (i ? 2.4 : -1.8), 0, sh!.z + (i ? -1.2 : 1.6)), 'out');
        a.yaw = i ? -2 : 2.4;
        a.pose = i ? 'lie' : 'sit';
      }
      a.pos.y = this.host.groundAt(a.pos.x, a.pos.z, p.y + 1);
      void dt;
    });
  }

  // ----------------------------------------------------------------------------- interactions
  private registered = new Set<string>();

  private registerInteraction(a: Actor, pet: Pet) {
    if (this.registered.has(pet.id)) return;
    this.registered.add(pet.id);
    this.host.inter.set({
      id: `pet_${pet.id}`, pos: a.pos, radius: 2.8, priority: 5,
      label: () => {
        const p = this.mine().find((x) => x.id === pet.id);
        return a.visible && p ? `${p.name} (${PET_SPECS[p.kind].label})` : null;
      },
      act: () => {
        const p = this.mine().find((x) => x.id === pet.id);
        if (p) this.carePanel(p);
      },
    });
  }

  // ----------------------------------------------------------------------------- panels
  private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  private btn(label: string, cls: string, fn: () => void) {
    const b = this.el('button', cls, label);
    b.onclick = fn;
    return b;
  }

  carePanel(pet: Pet) {
    const m = new Modal(this.host.ui, pet.name, `${PET_SPECS[pet.kind].label}${pet.owner === 'both' ? ` · shared with ${this.host.partnerName} ♥` : ''}`);
    const render = () => {
      const p = this.mine().find((x) => x.id === pet.id);
      if (!p) return m.close();
      const st = PET_SPECS[p.kind];
      const day = this.day();
      m.body.innerHTML = '';
      const bars = this.el('div', 'petbars');
      bars.innerHTML = BAR('🍖 Hunger', p.hunger, '#e0a030') + BAR('😊 Happiness', p.happiness, '#4cae6a') + BAR('🫧 Clean', p.hygiene, '#4aa3d8')
        + BAR('❤ Health', p.health, '#d9534f') + BAR('🤝 Bond', p.bond, '#b36bd1');
      const vetDue = day - p.lastVet;
      bars.append(this.el('p', 'tip', `${p.at === 'with_you' ? 'With you' : 'Waiting at home'} · last vet ${vetDue <= 0 ? 'today' : `${vetDue} day${vetDue > 1 ? 's' : ''} ago`}${vetDue > VET_INTERVAL_DAYS ? ' (overdue!)' : ''}`));
      m.body.appendChild(bars);
      const row = this.el('div', 'field-row');
      const act = async (a: Parameters<PlayerState['act']>[0]) => {
        await this.host.state.act(a);
        setTimeout(render, 250);
      };
      row.append(this.btn('Pet', 'ghost', () => {
        this.actors.get(p.id)!.excited = 2;
        act({ k: 'pet_pet', id: p.id });
      }));
      row.append(this.btn(st.species === 'dog' ? 'Play fetch' : 'Play with string', 'buy', () => {
        if (st.species === 'dog') {
          m.close();
          this.startFetch(p);
        } else {
          this.actors.get(p.id)!.excited = 3;
          act({ k: 'pet_play', id: p.id });
        }
      }));
      m.body.appendChild(row);
      const feed = this.el('div', 'field-row');
      let any = false;
      for (const food of Object.keys(PET_FOOD)) {
        const n = this.save.inventory[food] ?? 0;
        if (!n) continue;
        any = true;
        feed.append(this.btn(`Feed ${ITEMS[food].icon} ${ITEMS[food].name} (${n})`, 'ghost', () => act({ k: 'pet_feed', id: p.id, food })));
      }
      if (!any) feed.append(this.el('span', 'tip', 'No pet food in your bag (kirana: ₹120).'));
      m.body.appendChild(feed);
      const row2 = this.el('div', 'field-row');
      row2.append(this.btn('Bath (at home)', 'ghost', () => act({ k: 'pet_bath', id: p.id })));
      if (p.at === 'with_you') {
        row2.append(this.btn('Leave at home', 'ghost', () => act({ k: 'pet_follow', id: p.id, on: false })));
        if (st.species === 'dog') {
          const walking = p.walkSince != null;
          row2.append(this.btn(walking ? 'Finish the walk' : `Start a walk (${WALK_MINUTES} min)`, 'ghost', () => act({ k: 'pet_walk', id: p.id, op: walking ? 'end' : 'start' })));
        }
      } else row2.append(this.btn('Take with me', 'buy', () => act({ k: 'pet_follow', id: p.id, on: true })));
      m.body.appendChild(row2);
      const row3 = this.el('div', 'field-row');
      row3.append(this.btn(`Vet (${'₹' + VET_FEE.toLocaleString('en-IN')})`, 'ghost', () => act({ k: 'pet_vet', id: p.id, from: 'bank' })));
      row3.append(this.btn('Rename', 'ghost', () => {
        const n = prompt('New name (12 letters max)', p.name);
        if (n) act({ k: 'pet_name', id: p.id, name: n });
      }));
      m.body.appendChild(row3);
    };
    render();
    const off = this.host.state.onChange(render);
    const prev = m.onClose;
    m.onClose = () => {
      off();
      prev?.();
    };
  }

  /** Name it, pay, take it home: the stray, a shelter cat, or a shop breed. */
  adoptPanel(kind: PetKind, source: 'stray' | 'shelter' | 'shop') {
    const spec = PET_SPECS[kind];
    const m = new Modal(this.host.ui, spec.label, spec.price ? `₹${spec.price.toLocaleString('en-IN')}` : 'Free. It chose you.');
    const name = this.el('input');
    name.value = spec.defaultName;
    name.maxLength = 12;
    name.style.cssText = 'width:100%;margin:8px 0;padding:8px;border-radius:9px';
    const share = this.el('input');
    share.type = 'checkbox';
    const shareRow = this.el('label', '', ` Share with ${this.host.partnerName} ♥ (you both care for it)`);
    shareRow.prepend(share);
    const from = document.createElement('select');
    from.add(new Option('Pay from my bank', 'bank'));
    from.add(new Option('Pay from the joint account', 'joint'));
    from.style.cssText = 'margin:8px 0;padding:6px;border-radius:8px';
    m.body.append(this.el('p', 'tip', source === 'stray' ? 'It has been waiting for you every day. Give it a name.' : 'Give your new friend a name (12 letters).'), name, shareRow, this.el('br'));
    if (spec.price) m.body.append(from, this.el('br'));
    m.body.append(this.btn(`Adopt ${spec.label}`, 'buy', async () => {
      const r = await this.host.state.act({ k: 'pet_adopt', kind, name: name.value, from: from.value as 'bank' | 'joint', shared: share.checked });
      if (r.ok) m.close();
    }));
    void source;
  }

  /** Paws & Claws: breeds from the pet shop, plus supplies at the counter. */
  openShop() {
    const m = new Modal(this.host.ui, 'Paws & Claws', 'Pedigree pets and supplies · Phoenix Pallazo');
    for (const kind of ['beagle', 'pug', 'labrador', 'shepherd'] as PetKind[]) {
      const s = PET_SPECS[kind];
      const c = this.el('div', 'card');
      c.innerHTML = '<small></small><h4></h4>';
      c.querySelector('small')!.textContent = `₹${s.price.toLocaleString('en-IN')}`;
      c.querySelector('h4')!.textContent = s.label;
      c.append(this.btn('Meet and adopt', 'buy', () => this.adoptPanel(kind, 'shop')));
      m.body.appendChild(c);
    }
    m.body.append(this.btn('Supplies (pet food…)', 'ghost', () => openShop(this.host.ui, this.host.state, { id: 'mall_paws_claws', kind: 'mall', name: 'Paws & Claws' })));
  }
}
