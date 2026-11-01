import * as THREE from 'three';
import {
  JOB_BY_ID, NPCS, SHOP_STOCK, dialogueFor, fillText, stageIndex, toGameTime,
  type CondContext, type DialogueDef, type NpcDef, type StepDef,
} from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import { nameTag } from '../player/Character.ts';
import type { DialogueUI } from '../ui/Dialogue.ts';
import { openChoice, openShop } from '../ui/Panels.ts';
import type { Interactions } from './Interactions.ts';
import type { PlacesData } from './PlacesData.ts';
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
}

/** Ambient lines when there's no story business with an NPC. */
const SMALL_TALK: Record<string, string[]> = {
  chotu: ['Chai, ten rupees only! ...What, you don\'t have ten rupees?', 'Western line is late again. Signal failure at Bandra. Always Bandra.', 'Saturday I\'m going to watch the new Sher-e-Bombay movie. Balcony seat!'],
  kaka: ['In the mill days, the siren at six woke up all of Girangaon. Now it\'s mobile phones.', 'Water comes at six. Don\'t forget to fill your bucket.', 'You\'re eating properly, na? You look thin.'],
  fatima: ['Kheema is ready. Sit, eat.', 'Rush is coming. You want to earn something tonight? Start a shift.', 'My husband used to say: in Mumbai, nobody sleeps hungry if they work.'],
  vicky: ['Boss! What\'s up? Everything set?', 'Busy day, boss. Money doesn\'t make itself.'],
  meera: ['Can\'t talk, client call in five.', 'Send me your portfolio link again?'],
  kadam: ['Move along. Unless you\'re here to report something.'],
  clerk_hr: ['Ten-thirty sharp. Not ten thirty-one.'],
  bhau: ['Hmm.'],
  bhau_man: ['What are you looking at?'],
  pinto: ['That engine sounds like my mother-in-law.'],
};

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
      const home = pos.clone().add(new THREE.Vector3(0.6, 0, 0.6));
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
        priority: () => (this.pendingTalk(def.id) ? 5 : def.id === 'kaka' && this.rentPayable() ? 4 : 0),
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
    return this.state.stepWaiting((s) => s.k === 'talk' && s.npc === npcId);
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
    if (def.id === 'kaka' && this.rentPayable()) {
      openChoice(this.host.ui, 'Ramu Kaka', `Rent: ₹6,000 for the month. Due on Day ${this.state.save.rentDueDay}.`, [
        { label: 'Pay ₹6,000', primary: true, act: () => this.state.act({ k: 'pay_rent' }) },
        { label: 'Not now', act: () => {} },
      ]);
      return;
    }
    if (def.id === 'fatima') {
      const shop = this.places.shops.find((s) => s.id === 'fatima');
      if (shop) return openShop(this.host.ui, this.state, shop);
    }
    const lines = SMALL_TALK[def.id] ?? ['...'];
    const line = lines[Math.floor(Math.random() * lines.length)];
    await this.runDialogue({ id: `smalltalk_${def.id}`, lines: [{ s: def.id, t: line, end: true }] }, def.id, false);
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
    const conds: CondContext = {
      view: this.state.memoryView,
      flags: this.state.save.flags,
      stage: this.state.shared.stage,
      stageIndex,
      factions: this.state.save.rep?.factions ?? {},
    };
    const result = await this.dialogue.play(d, {
      me: this.host.me,
      meName: this.host.meName,
      partnerName: this.host.partnerName,
      funds: () => this.state.save.money + this.state.save.bank,
      conds,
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
  }

  /** Talking to the other player when a co-op step asks for it. */
  partnerTalkLabel() {
    const s = this.state.stepWaiting((st) => st.k === 'talk' && st.npc === 'partner');
    return s ? `Talk to ${this.host.partnerName} ★` : null;
  }

  talkToPartner() {
    const s = this.state.stepWaiting((st) => st.k === 'talk' && st.npc === 'partner');
    if (!s) return;
    const d = dialogueFor((s.step as Extract<StepDef, { k: 'talk' }>).dialogue, this.host.me);
    if (d) this.runDialogue(d, 'partner');
  }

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
      if (a.step.k !== 'goto') continue;
      const pos = this.places.pos(a.step.place, this.host.me);
      const key = `${a.q.id}:${a.index}`;
      if (!pos || this.sentGoto.has(key)) continue;
      const r = a.step.radius ?? 6;
      if (Math.hypot(pos.x - p.x, pos.z - p.z) < r && Math.abs(pos.y - p.y) < 3) {
        this.sentGoto.add(key);
        this.state.act({ k: 'story', ev: { k: 'goto', place: a.step.place } }, true);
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
    const count = s.k === 'job' ? `${a.count}/${s.tasks}` : undefined;
    return { title: `${a.q.chapter} · ${a.q.title}`, text, pos, count };
  }
}
