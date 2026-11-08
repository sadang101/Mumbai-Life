import * as THREE from 'three';
import { SCENES, TEXTS, type SceneDef, type StepDef } from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Connection } from '../net/Connection.ts';
import type { RemotePlayer } from '../player/RemotePlayer.ts';
import { cutscene } from '../ui/crimeUi.ts';
import type { AppRenderer, Phone } from '../ui/Phone.ts';
import type { RoadNetwork } from '../world/RoadNetwork.ts';
import type { PlayerState } from './PlayerState.ts';

export interface MissionsHost {
  ui: HTMLElement;
  conn: Connection;
  state: PlayerState;
  phone: Phone;
  scene: THREE.Scene;
  lib: AvatarLibrary;
  me: string;
  partnerName: string;
  roads: () => RoadNetwork | undefined;
  player(): THREE.Vector3;
  remote(): RemotePlayer | undefined;
  place(id: string): THREE.Vector3 | null;
  groundAt(x: number, z: number, fromY?: number): number;
  notify(text: string, kind?: string): void;
  lockInput(on: boolean): void;
  /** Plays a dialogue by id with the partner as the other speaker (agree arguments). */
  playDialogue(id: string): void;
}

interface Runner { step: Extract<StepDef, { k: 'chase' | 'follow' | 'escort' }>; body: AnimatedCharacter; pos: THREE.Vector3; path: THREE.Vector3[]; i: number; t: number; far: number; done: boolean }

const CATCH = 1.6;
const FOLLOW_RANGE = 15;

/**
 * Client side of MISSIONS.md: plays scene steps (camera path, actors, captions), runs chases and
 * follow/escort walks, and shows NPC / unknown-number text threads inside the Messages app. The server
 * checks every completion (E9); this only reports what happened.
 */
export class Missions {
  private playing: { def: SceneDef; shot: number; t: number; actors: Map<string, AnimatedCharacter>; end: () => void } | null = null;
  private runner: Runner | null = null;
  private cooldown = 0;
  private argued = new Map<string, number>();
  private camFrom = new THREE.Vector3();
  private camTo = new THREE.Vector3();
  private look = new THREE.Vector3();
  private origin = new THREE.Vector3();
  private badgeT = 0;
  private sceneReported = new Set<string>();

  constructor(private host: MissionsHost) {
    const original = host.phone.renderer('messages');
    if (original) host.phone.register('messages', this.messagesApp(original));
  }

  private steps() {
    return this.host.state.activeQuests();
  }

  /** Map/minimap target for steps the story director can't place by itself (the NPC you're following). */
  objectivePos(s: StepDef): THREE.Vector3 | null {
    const inner = s.k === 'timed' ? s.inner : s;
    switch (inner.k) {
      case 'follow':
      case 'escort':
      case 'chase':
        if (this.runner?.step === inner) return this.runner.pos;
        return this.host.place(inner.k === 'chase' ? inner.place : inner.from);
      case 'deliver':
      case 'goto':
        return this.host.place(inner.place);
      case 'scene':
        return SCENES[inner.id] ? this.host.place(SCENES[inner.id].place) : null;
      case 'agree':
        return this.host.remote()?.position ?? null;
    }
    return null;
  }

  // ---------------------------------------------------------------- frame
  update(dt: number) {
    this.cooldown -= dt;
    if (this.playing) this.updateScene(dt);
    if (this.runner) this.updateRunner(dt);
    const me = this.host.player();
    for (const a of this.steps()) {
      const s = a.step.k === 'timed' ? a.step.inner : a.step;
      if (s.k === 'scene' && !this.playing && !this.sceneReported.has(`${a.q.id}:${s.id}`)) {
        const def = SCENES[s.id];
        const at = def && this.host.place(def.place);
        if (!def || !at) continue;
        const r = def.radius ?? 20;
        const partnerNear = a.q.who !== 'both' || a.q.roles || (this.host.remote()?.position.distanceTo(at) ?? Infinity) < r;
        if (me.distanceTo(at) < r && partnerNear) this.playScene(def, a.q.id);
      } else if ((s.k === 'chase' || s.k === 'follow' || s.k === 'escort') && !this.runner && this.cooldown <= 0) {
        const at = this.host.place(s.k === 'chase' ? s.place : s.from);
        if (at && me.distanceTo(at) < (s.k === 'chase' ? 60 : 25)) this.startRunner(s, at);
      } else if (s.k === 'agree') {
        // Disagreement: play the argument once each time the server bumps the counter.
        const n = Number(this.host.state.save.flags[`${s.key}_argued`] ?? 0);
        if (n > (this.argued.get(s.key) ?? 0)) {
          this.argued.set(s.key, n);
          if (s.argue) this.host.playDialogue(s.argue);
        }
      }
    }
    // Messages badge counts the partner chat plus story threads.
    this.badgeT -= dt;
    if (this.badgeT <= 0) {
      this.badgeT = 0.5;
      const npc = Object.values(this.host.state.save.threads ?? {}).reduce((n, t) => n + (t.unread ?? 0), 0);
      if (npc) this.host.phone.setBadge('messages', this.host.state.unread + npc);
    }
  }

  // ---------------------------------------------------------------- scenes
  private playScene(def: SceneDef, questId: string) {
    const at = this.host.place(def.place)!;
    this.origin.copy(at);
    this.host.lockInput(true);
    const end = cutscene(this.host.ui, '', 1e9);
    this.playing = { def, shot: -1, t: 0, actors: new Map(), end };
    this.sceneReported.add(`${questId}:${def.id}`);
    this.nextShot();
  }

  private rel(v: [number, number, number], out: THREE.Vector3) {
    return out.set(this.origin.x + v[0], this.origin.y + v[1], this.origin.z + v[2]);
  }

  private nextShot() {
    const p = this.playing!;
    p.shot++;
    p.t = 0;
    const shot = p.def.shots[p.shot];
    if (!shot) return this.endScene();
    this.rel(shot.cam.from, this.camFrom);
    this.rel(shot.cam.to ?? shot.cam.from, this.camTo);
    this.rel(shot.look, this.look);
    const caption = this.host.ui.querySelector('.cutscene .caption');
    if (caption) caption.textContent = shot.line ? `${shot.line.name}: ${shot.line.t}` : '';
    for (const a of shot.actors ?? []) {
      const place = (c: AnimatedCharacter) => {
        const x = this.origin.x + a.at[0], z = this.origin.z + a.at[1];
        c.root.position.set(x, Math.max(0, this.host.groundAt(x, z, this.origin.y + 2)), z);
        c.root.rotation.y = a.yaw ?? 0;
        c.setAction(a.anim && a.anim !== 'walk' && a.anim !== 'run' ? (a.anim as ActionName) : null);
      };
      const have = p.actors.get(a.id);
      if (have) place(have);
      else {
        AnimatedCharacter.create(this.host.lib, a.avatar).then((c) => {
          if (this.playing !== p) return c.dispose();
          p.actors.set(a.id, c);
          this.host.scene.add(c.root);
          place(c);
        }).catch(() => {});
      }
    }
  }

  private updateScene(dt: number) {
    const p = this.playing!;
    p.t += dt;
    for (const c of p.actors.values()) c.update(dt, 0);
    const shot = p.def.shots[p.shot];
    if (shot && p.t >= shot.dur) this.nextShot();
  }

  /** Camera for the current shot (Game calls this first each frame; true = it took the camera). */
  cameraOverride(camera: THREE.PerspectiveCamera) {
    const p = this.playing;
    const shot = p?.def.shots[p.shot];
    if (!p || !shot) return false;
    const f = Math.min(1, p.t / shot.dur);
    const e = f * f * (3 - 2 * f);
    camera.position.lerpVectors(this.camFrom, this.camTo, e);
    camera.lookAt(this.look);
    return true;
  }

  private endScene() {
    const p = this.playing!;
    for (const c of p.actors.values()) {
      c.root.removeFromParent();
      c.dispose();
    }
    p.end();
    this.playing = null;
    this.host.lockInput(false);
    this.host.state.act({ k: 'story', ev: { k: 'scene', id: p.def.id } }, true);
  }

  // ---------------------------------------------------------------- chase / follow / escort
  private async startRunner(step: Runner['step'], at: THREE.Vector3) {
    this.cooldown = 3;
    const avatar = step.k === 'chase' ? step.target : step.npc;
    let body: AnimatedCharacter;
    try {
      body = await AnimatedCharacter.create(this.host.lib, avatar);
    } catch {
      return;
    }
    const pos = at.clone();
    let path: THREE.Vector3[] = [];
    if (step.k !== 'chase') {
      const to = this.host.place(step.place);
      const route = to ? this.host.roads()?.route(at, to) : null;
      if (route) for (let i = 0; i < route.pts.length; i += 2) path.push(new THREE.Vector3(route.pts[i], 0, route.pts[i + 1]));
      else if (to) path = [to.clone()];
    }
    body.root.position.copy(pos);
    this.host.scene.add(body.root);
    this.runner = { step, body, pos, path, i: 0, t: 0, far: 0, done: false };
    this.host.notify(step.k === 'chase' ? 'There! Catch them!' : step.k === 'follow' ? "That's them. Follow, but don't get too close." : 'Stay with them.', 'quest');
  }

  private endRunner(ok: boolean) {
    const r = this.runner!;
    if (r.done) return;
    r.done = true;
    r.body.root.removeFromParent();
    r.body.dispose();
    this.runner = null;
    this.cooldown = ok ? 1 : 6;
    this.host.state.act({ k: 'story', ev: { k: r.step.k === 'chase' ? 'chase' : 'follow', ok } }, true);
  }

  private updateRunner(dt: number) {
    const r = this.runner!;
    r.t += dt;
    const me = this.host.player();
    const d = Math.hypot(me.x - r.pos.x, me.z - r.pos.z);
    let speed = 0, dir = new THREE.Vector3();
    if (r.step.k === 'chase') {
      const limit = r.step.seconds ?? 45;
      if (d < CATCH) return this.endRunner(true);
      if (r.t > limit || d > 120) return this.endRunner(false);
      // Run away from the player, wobbling so it's not a straight line.
      dir.set(r.pos.x - me.x, 0, r.pos.z - me.z).normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, Math.sin(r.t * 0.7) * 0.6);
      speed = d < 25 ? 4.8 : 2.5;
    } else {
      const target = r.path[r.i];
      if (!target) return this.endRunner(true);
      if (Math.hypot(target.x - r.pos.x, target.z - r.pos.z) < 1) {
        r.i++;
        return;
      }
      dir.set(target.x - r.pos.x, 0, target.z - r.pos.z).normalize();
      speed = 1.4;
      // Stay within 15 m (escort: they wait for you; follow: lose them after 6 s).
      if (d > FOLLOW_RANGE) {
        r.far += dt;
        if (r.step.k === 'escort') speed = 0;
        if (r.far > 6 && r.step.k === 'follow') return this.endRunner(false);
      } else r.far = 0;
    }
    r.pos.addScaledVector(dir, speed * dt);
    r.pos.y = Math.max(0, this.host.groundAt(r.pos.x, r.pos.z, r.pos.y + 1.5));
    r.body.root.position.copy(r.pos);
    if (speed > 0) r.body.root.rotation.y = Math.atan2(dir.x, dir.z);
    r.body.setAnim(speed > 3 ? 'run' : speed > 0 ? 'walk' : 'idle');
    r.body.update(dt, speed);
  }

  // ---------------------------------------------------------------- Messages: partner chat + story threads
  private messagesApp(original: AppRenderer): AppRenderer {
    return (body, phone) => {
      const threads = () => Object.entries(this.host.state.save.threads ?? {});
      if (!threads().length) return original(body, phone);
      let cleanup: (() => void) | void;
      const list = () => {
        cleanup?.();
        cleanup = undefined;
        body.className = 'app-body';
        body.innerHTML = '';
        const row = (name: string, sub: string, unread: number, open: () => void) => {
          const b = document.createElement('button');
          b.className = 'stn';
          b.style.cssText = 'display:flex;width:100%;justify-content:space-between;text-align:left;background:none;border:0;border-bottom:1px solid rgba(255,255,255,.08);padding:10px 4px;color:inherit';
          b.innerHTML = `<span><b></b><br><small></small></span>${unread ? `<em style="font-style:normal;background:#e63946;border-radius:9px;padding:1px 7px;font-size:11px">${unread}</em>` : ''}`;
          b.querySelector('b')!.textContent = name;
          b.querySelector('small')!.textContent = sub;
          b.onclick = open;
          body.appendChild(b);
        };
        const last = this.host.state.shared.messages[this.host.state.shared.messages.length - 1];
        row(this.host.partnerName, last?.text ?? 'Say hi', this.host.state.unread, () => {
          body.innerHTML = '';
          cleanup = original(body, phone);
        });
        for (const [key, th] of threads()) row(th.name, th.msgs[th.msgs.length - 1]?.t ?? '', th.unread, () => this.thread(body, key, list));
      };
      list();
      return () => cleanup?.();
    };
  }

  private thread(body: HTMLElement, key: string, back: () => void) {
    let off = () => {};
    const leave = () => {
      off();
      back();
    };
    const render = () => {
      const th = this.host.state.save.threads?.[key];
      if (!th) return leave();
      body.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'card';
      head.innerHTML = '<button class="ghost" style="margin-bottom:6px">‹ All chats</button><b></b>';
      head.querySelector('b')!.textContent = th.name;
      head.querySelector('button')!.onclick = leave;
      body.appendChild(head);
      for (const m of th.msgs.slice(-40)) {
        const b = document.createElement('div');
        b.style.cssText = `max-width:80%;margin:4px ${m.me ? '0 4px auto' : 'auto 4px 0'};padding:7px 10px;border-radius:12px;font-size:13px;background:${m.me ? '#1fa855' : 'rgba(255,255,255,.08)'}`;
        b.textContent = m.t;
        body.appendChild(b);
      }
      const sc = th.pending ? TEXTS[th.pending] : null;
      if (sc) sc.replies.forEach((r, i) => {
        const b = document.createElement('button');
        b.className = 'ghost';
        b.style.cssText = 'display:block;width:100%;margin-top:6px;text-align:left';
        b.textContent = r.t;
        b.onclick = () => this.host.state.act({ k: 'text_reply', thread: key, reply: i });
        body.appendChild(b);
      });
      if (th.unread) this.host.state.act({ k: 'text_read', thread: key }, true);
    };
    render();
    const unsub = this.host.state.onChange(render);
    off = () => unsub();
  }
}
