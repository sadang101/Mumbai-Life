import * as THREE from 'three';
import {
  BIG_DECISION_RANGE, DIALOGUES, JOB_BY_ID, NPCS, SHOP_STOCK, SMALL_TALK, argumentDialogue, dialogueFor, evalCond, fillText, stageIndex, toGameTime, trustOf,
  type CondContext, type DialogueDef, type NpcDef, type StepDef,
} from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import { nameTag } from '../player/Character.ts';
import type { DialogueUI } from '../ui/Dialogue.ts';
import { openChoice, openShop } from '../ui/Panels.ts';
import type { Interactions } from './Interactions.ts';
import { NPC_STAND_OFFSET, type PlacesData } from './PlacesData.ts';
import type { PlayerState } from './PlayerState.ts';

interface LiveNpc {
  def: NpcDef;
  body: AnimatedCharacter;
  placeKey: string;
  home: THREE.Vector3;
  baseYaw: number;
  action?: string;
}

export interface StoryHost {
  scene: THREE.Scene;
  ui: HTMLElement;
  me: string;
  meName: string;
  partnerName: string;
  player: () => THREE.Vector3;
  partnerPos: () => THREE.Vector3 | null;
  gameMinutes: () => number;
  busy: () => boolean;
  /** Frame the camera on a speaker during conversations (null to release). */
  focusCamera: (target: THREE.Vector3 | null) => void;
  setInputEnabled: (on: boolean) => void;
  toast: (text: string) => void;
  /** Height of the walkable surface at x/z (pavement, platform, terrace). */
  groundAt: (x: number, z: number, fromY?: number) => number;
  /** Can a character stand at x/z (clear of buildings and of the carriageway)? */
  standable?: (x: number, z: number) => boolean;
}

export class StoryDirector {
  private live = new Map<string, LiveNpc>();
  private loading = new Set<string>();
  private sentGoto = new Set<string>();
  private callTimer = 0;
  private talking = false;
  private recheck = 0;

  constructor(
    private host: StoryHost,
    private lib: AvatarLibrary,
    private state: PlayerState,
    private places: PlacesData,
    private inter: Interactions,
    private dialogue: DialogueUI,
  ) {}

  private hour() {
    return toGameTime(this.host.gameMinutes()).hour;
  }

  /** Which `where` entry applies to an NPC right now (if any). */
  private placement(def: NpcDef) {
    const h = this.hour();
    const flags = this.state.save.flags;
    for (const w of def.where) {
      if (w.hours && (h < w.hours[0] || h >= w.hours[1])) continue;
      if (w.flag && !flags[w.flag]) continue;
      if (w.notFlag && flags[w.notFlag]) continue;
      if (w.quest) {
        const q = this.state.save.quests[w.quest];
        if (!q || q.done) continue;
      }
      const pos = this.places.pos(w.place, this.host.me);
      if (pos) return { pos, key: `${w.place}|${w.action ?? ''}`, action: w.action };
    }
    return null;
  }

  update(dt: number) {
    const p = this.host.player();
    this.recheck -= dt;
    if (this.recheck <= 0) {
      this.recheck = 1;
      this.syncNpcs(p);
      this.checkGoto(p);
    }
    for (const n of this.live.values()) {
      // Face the player when nearby, otherwise keep the authored heading
      const d = n.body.root.position.distanceTo(p);
      const yaw = d < 5 ? Math.atan2(p.x - n.home.x, p.z - n.home.z) : n.baseYaw;
      const cur = n.body.root.rotation.y;
      n.body.root.rotation.y = cur + Math.atan2(Math.sin(yaw - cur), Math.cos(yaw - cur)) * Math.min(1, dt * 4);
      if (d < 120) n.body.update(dt, 0);
    }
    this.checkCalls(dt);
  }

  private syncNpcs(p: THREE.Vector3) {
    for (const def of NPCS) {
      const place = this.placement(def);
      const live = this.live.get(def.id);
      const near = place && place.pos.distanceTo(p) < 160;
      if (live && (!near || live.placeKey !== place!.key)) {
        this.despawn(def.id);
      }
      if (near && !this.live.has(def.id) && !this.loading.has(def.id)) this.spawn(def, place!.pos, place!.key, place!.action);
    }
  }

  private async spawn(def: NpcDef, pos: THREE.Vector3, key: string, action?: string) {
    this.loading.add(def.id);
    try {
      const body = await AnimatedCharacter.create(this.lib, def.avatar);
      this.loading.delete(def.id);
      const home = pos.clone().add(new THREE.Vector3(NPC_STAND_OFFSET.x, 0, NPC_STAND_OFFSET.z));
      // The usual spot can be inside a wall or on the road (Inspector Kadam stood inside the police
      // station, Mrs. Shah in the office wall). Then take the nearest clear spot around the place.
      const ok = this.host.standable;
      if (ok && pos.y < 3 && !ok(home.x, home.z)) {
        search: for (const r of [0.9, 1.6, 2.4, 3.4]) {
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2 + 0.6;
            const x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r;
            if (ok(x, z)) { home.x = x; home.z = z; break search; }
          }
        }
      }
      // Two story characters at one place (Kadam making an arrest at Kaka's gate) step aside instead of
      // standing inside each other.
      for (let i = 0; i < 4 && [...this.live.values()].some((n) => Math.hypot(n.home.x - home.x, n.home.z - home.z) < 0.9); i++) {
        home.x += 1.3;
        home.z -= 0.5;
      }
      home.y = this.host.groundAt(home.x, home.z, pos.y + 2.5);
      body.root.position.copy(home);
      const baseYaw = Math.random() * Math.PI * 2;
      body.root.rotation.y = baseYaw;
      if (action) body.setAction(action as ActionName);
      const tag = nameTag(def.name, '#ffd27a');
      tag.scale.set(0.8, 0.2, 1);
      tag.position.y = body.height + 0.25;
      body.root.add(tag);
      this.host.scene.add(body.root);
      this.live.set(def.id, { def, body, placeKey: key, home, baseYaw, action });
      this.inter.set({
        id: `npc_${def.id}`,
        pos: home,
        radius: 3.2,
        // Story business with this NPC beats doors and shops; small talk loses to them.
        priority: () => (this.pendingTalk(def.id) ? 5 : (def.id === 'kaka' || def.id === 'sunil') && this.rentPayable() ? 4 : 0),
        label: () => (this.talking ? null : this.talkLabel(def)),
        act: () => this.talkTo(def),
      });
    } catch (e) {
      this.loading.delete(def.id);
      console.error('NPC spawn failed', def.id, e);
    }
  }

  private despawn(id: string) {
    const n = this.live.get(id);
    if (!n) return;
    this.host.scene.remove(n.body.root);
    n.body.dispose();
    this.live.delete(id);
    this.inter.remove(`npc_${id}`);
  }

  /** The story step (if any) waiting on talking to this NPC. */
  private pendingTalk(npcId: string) {
    return this.state.stepWaiting((s) => (s.k === 'talk' || s.k === 'choose') && s.npc === npcId);
  }

  private talkLabel(def: NpcDef) {
    if (this.pendingTalk(def.id)) return `Talk to ${def.name} ★`;
    if (def.id === 'kaka' && this.rentPayable()) return `Pay rent to ${def.name} (₹6,000)`;
    if (def.id === 'fatima') return `${def.name}: buy food / chat`;
    return `Talk to ${def.name}`;
  }

  private rentPayable() {
    const s = this.state.save;
    const day = toGameTime(this.host.gameMinutes()).day;
    return !!s.flags.has_home && s.rentDueDay != null && s.rentDueDay - day <= 20;
  }

  private async talkTo(def: NpcDef) {
    const pending = this.pendingTalk(def.id);
    if (pending) {
      const d = dialogueFor((pending.step as Extract<StepDef, { k: 'talk' }>).dialogue, this.host.me);
      if (d) return this.runDialogue(d, def.id);
    }
    // Rent goes to whoever keeps the gate: Ramu Kaka, and after Act 3 his nephew Sunil.
    if ((def.id === 'kaka' || def.id === 'sunil') && this.rentPayable()) {
      openChoice(this.host.ui, def.name, `Rent: ₹6,000 for the month. Due on Day ${this.state.save.rentDueDay}.`, [
        { label: 'Pay ₹6,000', primary: true, act: () => this.state.act({ k: 'pay_rent' }) },
        { label: 'Not now', act: () => {} },
      ]);
      return;
    }
    if (def.id === 'fatima') {
      const shop = this.places.shops.find((s) => s.id === 'fatima');
      openChoice(this.host.ui, def.name, 'Kheema pav, chai, and gossip.', [
        { label: 'Buy food', primary: true, act: () => shop && openShop(this.host.ui, this.state, shop) },
        { label: 'Chat', act: () => this.smallTalk(def) },
      ]);
      return;
    }
    await this.smallTalk(def);
  }

  private async smallTalk(def: NpcDef) {
    // What they say depends on what they remember about you (shared/src/story/smalltalk.ts).
    const conds = this.condContext();
    const pool = (SMALL_TALK[def.id] ?? [{ t: '...' }]).filter((l) => evalCond(l.when, conds));
    const specific = pool.filter((l) => l.when);
    const choices = specific.length && Math.random() < 0.75 ? specific : pool;
    const line = choices[Math.floor(Math.random() * choices.length)] ?? { t: '...' };
    // Fatima will chat properly (her conversation can change how she feels about you).
    if (def.id === 'fatima' && !line.when?.moodBelow && DIALOGUES.fatima_chat && Math.random() < 0.5) {
      return void (await this.runDialogue(DIALOGUES.fatima_chat, def.id));
    }
    await this.runDialogue({ id: `smalltalk_${def.id}`, lines: [{ s: def.id, t: line.t, anim: line.anim, end: true }] }, def.id, false);
  }

  /** Plays a conversation with camera framing, then reports it to the server. */
  async runDialogue(d: DialogueDef, npcId: string | null, report = true) {
    if (this.talking) return;
    this.talking = true;
    this.host.setInputEnabled(false);
    const npc = npcId ? this.live.get(npcId) : null;
    const partnerPos = npcId === 'partner' ? this.host.partnerPos() : null;
    const target = npc ? npc.body.root.position.clone() : partnerPos;
    if (target && !d.phone) this.host.focusCamera(target);
    const conds = this.condContext();
    const result = await this.dialogue.play(d, {
      me: this.host.me,
      meName: this.host.meName,
      partnerName: this.host.partnerName,
      funds: () => this.state.save.money + this.state.save.bank,
      conds,
      partnerHere: () => {
        const p = this.host.partnerPos();
        return !!p && p.distanceTo(this.host.player()) <= BIG_DECISION_RANGE;
      },
      onLine: (line) => {
        if (!npc) return;
        if (line.s === npcId && line.anim) npc.body.setAction(line.anim as ActionName);
        else if (line.s === npcId) npc.body.setAction('talk');
        else npc.body.setAction((npc.action as ActionName) ?? 'listen');
      },
    });
    if (npc) npc.body.setAction((npc.action as ActionName) ?? null);
    this.host.focusCamera(null);
    this.host.setInputEnabled(true);
    this.talking = false;
    if (report) {
      await this.state.act({ k: 'story', ev: { k: 'talk', npc: npcId ?? 'phone', dialogue: d.id.split('@')[0], choices: result.choices, money: result.money, mem: result.mem } }, true);
    }
    return result;
  }

  /** What dialogue conditions are checked against: our memory view, flags, relationship, factions. */
  private condContext(): CondContext {
    return {
      view: this.state.memoryView,
      flags: this.state.save.flags,
      stage: this.state.shared.stage,
      stageIndex,
      factions: this.state.save.rep?.factions ?? {},
      couple: Math.min(trustOf(this.state.shared, 'sarang'), trustOf(this.state.shared, 'anna')),
    };
  }

  /** True while a conversation is on screen (other systems shouldn't start one). */
  get busyTalking() {
    return this.talking;
  }

  /** Talking to the other player when a co-op step asks for it. */
  /** A step that plays a dialogue with the partner: talk/choose with npc 'partner', or an agree decision (MISSIONS.md). */
  private partnerStep() {
    return this.state.stepWaiting((st) => ((st.k === 'talk' || st.k === 'choose') && st.npc === 'partner') || (st.k === 'agree' && this.state.save.flags[st.key] === undefined));
  }

  partnerTalkLabel() {
    const s = this.partnerStep();
    if (!s) return null;
    return s.step.k === 'agree' ? `Decide together with ${this.host.partnerName} ★` : `Talk to ${this.host.partnerName} ★`;
  }

  talkToPartner() {
    const s = this.partnerStep();
    if (!s) return;
    const d = dialogueFor((s.step as Extract<StepDef, { k: 'talk' | 'choose' | 'agree' }>).dialogue, this.host.me);
    if (d) this.runDialogue(d, 'partner');
  }

  /** An argument is waiting to be talked out (a big decision was made alone; server/src/trust.ts). */
  argumentDue() {
    return !!this.state.save.flags.argument_due;
  }

  /** Either of you can start it; it is reported, and the server then clears it for both. */
  talkItOut() {
    const d = dialogueFor(argumentDialogue(this.host.me, this.state.save.flags.argument_due), this.host.me);
    if (d) this.runDialogue(d, 'partner');
  }

  /** Plays a dialogue by id with the partner (e.g. an argument after disagreeing); not reported to the quest engine. */
  playPartnerDialogue(id: string) {
    const d = dialogueFor(id, this.host.me);
    if (d) this.runDialogue(d, 'partner', false);
  }

  /** Map target for step kinds this director can't place itself (Missions supplies them). */
  objectiveHook?: (s: StepDef) => THREE.Vector3 | null;

  private checkCalls(dt: number) {
    if (this.talking || this.host.busy()) return;
    const call = this.state.stepWaiting((s) => s.k === 'call');
    if (!call) {
      this.callTimer = 0;
      return;
    }
    this.callTimer += dt;
    if (this.callTimer < 3) return;
    this.callTimer = 0;
    const d = dialogueFor((call.step as Extract<StepDef, { k: 'call' }>).dialogue, this.host.me);
    if (d) {
      this.host.toast('📞 Incoming call…');
      this.runDialogue({ ...d, phone: true }, null);
    }
  }

  private checkGoto(p: THREE.Vector3) {
    for (const a of this.state.activeQuests()) {
      // A timed step completes through its inner step (MISSIONS.md); retries restart its clock, hence stepAt in the key.
      const st = a.step.k === 'timed' ? a.step.inner : a.step;
      if (st.k !== 'goto') continue;
      const pos = this.places.pos(st.place, this.host.me);
      const key = `${a.q.id}:${a.index}:${this.state.save.quests[a.q.id]?.stepAt ?? 0}`;
      if (!pos || this.sentGoto.has(key)) continue;
      const r = st.radius ?? 6;
      if (Math.hypot(pos.x - p.x, pos.z - p.z) < r && Math.abs(pos.y - p.y) < 3) {
        this.sentGoto.add(key);
        this.state.act({ k: 'story', ev: { k: 'goto', place: st.place } }, true);
      }
    }
  }

  /** Where the current objective is, for the tracker, 3D marker and maps. */
  objective(): { title: string; text: string; pos: THREE.Vector3 | null; count?: string } | null {
    const a = this.state.activeQuests()[0];
    if (!a) return null;
    const s = a.step;
    const text = fillText(s.text, this.host.meName, this.host.partnerName);
    let pos: THREE.Vector3 | null = null;
    switch (s.k) {
      case 'goto':
      case 'together':
        pos = this.places.pos(s.place, this.host.me);
        break;
      case 'talk': {
        if (s.npc === 'partner') pos = this.host.partnerPos();
        else {
          const live = this.live.get(s.npc);
          const def = NPCS.find((n) => n.id === s.npc);
          pos = live?.body.root.position.clone() ?? (def ? this.places.pos(def.where[0].place, this.host.me) : null);
        }
        break;
      }
      case 'job':
      case 'take_job': {
        const job = s.job ? JOB_BY_ID[s.job] : null;
        if (job?.place) pos = this.places.pos(job.place, this.host.me);
        break;
      }
      case 'buy': {
        const p = this.host.player();
        let best: THREE.Vector3 | null = null, bd = Infinity;
        for (const shop of this.places.shops) {
          if (!SHOP_STOCK[shop.kind]?.includes(s.item)) continue;
          const d = Math.hypot(shop.x - p.x, shop.z - p.z);
          if (d < bd) { bd = d; best = new THREE.Vector3(shop.x, 0, shop.z); }
        }
        pos = best;
        break;
      }
      case 'sleep':
        pos = this.places.pos('home', this.host.me);
        break;
      case 'wait':
        if (a.q.id === 'a1_vicky') pos = this.places.pos('dadar_platform', this.host.me);
        if (a.q.id === 'a2_office') pos = this.places.pos('office', this.host.me);
        break;
    }
    if (!pos && this.objectiveHook) pos = this.objectiveHook(s);
    const count = s.k === 'job' ? `${a.count}/${s.tasks}` : undefined;
    return { title: `${a.q.chapter} · ${a.q.title}`, text, pos, count };
  }
}
