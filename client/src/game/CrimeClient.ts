import * as THREE from 'three';
import {
  BRIBE_PER_STAR, CRIMES, HAWALA_CUT, LEGAL_AID_FEE, STOLEN_VALUES, VISITOR_PASS, formatClock, isVisitingHours, jailSlot, toGameTime,
  type JailTerm,
} from '@ml/shared';
import { AnimatedCharacter, type PoseName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Physics } from '../engine/Physics.ts';
import type { Input } from '../engine/Input.ts';
import type { Connection } from '../net/Connection.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import type { RemotePlayer } from '../player/RemotePlayer.ts';
import { bankExtras } from '../ui/apps.ts';
import { CrimeButtons, JailHud, WantedHud, cutscene, timingGame } from '../ui/crimeUi.ts';
import { Modal } from '../ui/Panels.ts';
import { JailInterior } from '../world/JailInterior.ts';
import type { Crowd } from '../world/Crowd.ts';
import type { Interactions } from './Interactions.ts';
import type { PlayerState } from './PlayerState.ts';

export interface CrimeHost {
  ui: HTMLElement;
  conn: Connection;
  state: PlayerState;
  me: string;
  partnerId: string;
  partnerName: string;
  scene: THREE.Scene;
  input: Input;
  inter: Interactions;
  physics: Physics;
  lib: AvatarLibrary;
  touch: boolean;
  notify(text: string, kind?: string): void;
  toast(text: string, ms?: number): void;
  localPlayer(): LocalPlayer;
  remote(): RemotePlayer | undefined;
  crowd(): Crowd | undefined;
  transportMode(): string;
  groundAt(x: number, z: number, fromY?: number): number;
  place(id: string): THREE.Vector3 | null;
}

/** Constables chasing you on foot (CRIME_JAIL.md: run 5.2 m/s against your 5.6). */
interface Chaser { body: AnimatedCharacter; pos: THREE.Vector3; yaw: number; contact: number; seenT: number; groundT: number }

const CHASE_SPEED = 5.2;
const CONTACT_RANGE = 1.5;
const CONTACT_SECONDS = 2;
const INMATE_LINES = [
  'First time? Keep your head down and your mouth shut. You\'ll be fine.',
  'The dal here is water with a rumour of lentils.',
  'Everybody in here is innocent. Ask anyone.',
  'Workshop pays fifty a day. Fifty! But it passes the time.',
  'Visiting days are the only good days.',
];
const NAME = (id: string) => (id === 'sarang' ? 'Sarang' : 'Anna');

/**
 * Client side of crime, police and jail. The server decides outcomes; this shows stars, runs the
 * constables' chase, plays the mini-games, and places the jail, court and visiting-room interactions.
 */
export class CrimeClient {
  wanted: Record<string, number> = {};
  jail: Record<string, JailTerm | null> = {};
  private hud: WantedHud;
  private jailHud: JailHud;
  private buttons: CrimeButtons;
  private interior: JailInterior;
  private chasers: Chaser[] = [];
  private loadingChaser = false;
  private partnerStars: THREE.Sprite | null = null;
  private busy = false;
  private pose: { name: PoseName; until: number } | null = null;
  private clock = 0;
  private inmates: AnimatedCharacter[] = [];
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private hudT = 0;
  private hearingShown = false;

  constructor(private host: CrimeHost) {
    this.hud = new WantedHud(host.ui);
    this.jailHud = new JailHud(host.ui);
    this.buttons = new CrimeButtons(host.ui, host.touch);
    this.buttons.steal.onclick = () => this.steal();
    this.buttons.fight.onclick = () => this.fight();
    this.interior = new JailInterior(host.physics);
    host.scene.add(this.interior.group);
    host.conn.on('police', (m) => this.onPolice(m.who, m.wanted, m.state));
    host.conn.on('jail', (m) => this.onJail(m.who, m.state));
    window.addEventListener('keydown', (e) => {
      if (!host.input.enabled || this.busy || e.repeat) return;
      if (e.code === 'KeyG') this.steal();
      else if (e.code === 'KeyF') this.fight();
    });
    this.registerPlaces();
    bankExtras.push(() => this.legalCard(), () => this.dirtyCard());
  }

  private get me() {
    return this.host.me;
  }

  private get myJail() {
    return this.jail[this.me] ?? this.host.state.save.crime?.jail ?? null;
  }

  // ---------------------------------------------------------------- server messages
  private onPolice(who: string, wanted: number, state: string) {
    const was = this.wanted[who] ?? 0;
    this.wanted[who] = wanted;
    if (who === this.me) {
      if (wanted > was && wanted) this.host.notify(`${'★'.repeat(wanted)} Wanted! Get out of sight.`, 'warn');
      if (!wanted) this.clearChasers();
    } else if (wanted > was && wanted >= 2) this.host.notify(`${this.host.partnerName} is being chased by the police!`, 'warn');
    if (state === 'arrest') this.clearChasers();
    this.refreshPartnerStars();
  }

  private onJail(who: string, state: JailTerm | null) {
    const was = this.jail[who];
    this.jail[who] = state;
    if (who !== this.me) return;
    if (state && !was) {
      cutscene(this.host.ui, state.where === 'lockup' ? 'Booked at the police station' : state.story ? 'Arthur Road Jail' : 'Taken to Arthur Road Jail', 3000);
      this.clearChasers();
      this.spawnInmates();
    }
    if (!state && was) {
      cutscene(this.host.ui, 'Free', 2000);
      this.clearInmates();
      this.hearingShown = false;
    }
    if (state?.hearing && !this.hearingShown) {
      this.hearingShown = true;
      setTimeout(() => this.openHearing(), 3200);
    }
  }

  // ---------------------------------------------------------------- stealing and fighting
  private canAct() {
    return !this.myJail && this.host.transportMode() === 'walk' && !this.busy;
  }

  /** What the client saw: constables in view and people around (can only raise the server's risk). */
  private witnesses(p: THREE.Vector3) {
    const n = this.host.crowd()?.countNear(p, 14) ?? { people: 0, police: 0 };
    return { policeNear: n.police > 0 || this.chasers.length > 0, witnesses: n.people };
  }

  private shopTarget() {
    const cur = this.host.inter.current;
    return cur?.id.startsWith('shop_') ? cur.id.slice(5) : null;
  }

  async steal() {
    if (!this.canAct()) return;
    const p = this.host.localPlayer().position;
    const shop = this.shopTarget();
    const ped = this.host.crowd()?.nearestPed(p, 1.4);
    if (!shop && !ped) return this.host.toast('Nobody close enough to rob.');
    this.busy = true;
    const q = await timingGame(this.host.ui, shop ? 'Shoplift' : 'Pickpocket', shop ? 'Slip something into your pocket while the keeper looks away.' : 'Wait for the moment, then lift the wallet.', 1, shop ? 0.16 : 0.14, 1.2);
    this.busy = false;
    if (q <= 0) return;
    const seen = this.witnesses(p);
    const r = await this.host.state.act({ k: 'crime', kind: shop ? 'shoplift' : 'pickpocket', quality: q, target: shop ?? undefined, ...seen });
    if (ped && r.msg && /Chor|felt/.test(r.msg)) this.host.crowd()?.startle(ped.id, false);
  }

  async fight() {
    if (this.busy || this.host.transportMode() !== 'walk') return;
    const p = this.host.localPlayer().position;
    const ped = this.host.crowd()?.nearestPed(p, 1.8);
    const inJail = !!this.myJail;
    if (!ped && !inJail) return this.host.toast('Nobody to fight.');
    if (!inJail && !confirm('Start a fight? The police may come.')) return;
    this.busy = true;
    const face = ped ?? null;
    if (face) this.host.localPlayer().yaw = Math.atan2(face.x - p.x, face.z - p.z);
    this.pose = { name: 'guard', until: this.clock + 9 };
    const q = await timingGame(this.host.ui, 'Fight', 'Three rounds: punch when the marker is in the green. Stay sharp.', 3, 0.2, 1.3);
    this.pose = { name: 'jab', until: this.clock + 0.6 };
    this.busy = false;
    const seen = this.witnesses(p);
    const r = await this.host.state.act({ k: 'fight', quality: q, started: true, ...seen });
    if (ped) this.host.crowd()?.startle(ped.id, !!r.msg?.startsWith('You won'));
    if (r.msg?.startsWith('You lost')) this.pose = { name: 'hit_react', until: this.clock + 1.2 };
  }

  /** Pose for our character (fight stance), or null. */
  localPose(): PoseName | null {
    return this.pose && this.pose.until > this.clock ? this.pose.name : null;
  }

  // ---------------------------------------------------------------- police chase
  private async spawnChaser() {
    if (this.loadingChaser) return;
    this.loadingChaser = true;
    const p = this.host.localPlayer().position;
    try {
      const body = await AnimatedCharacter.create(this.host.lib, 'm_police');
      const a = Math.random() * Math.PI * 2;
      const pos = new THREE.Vector3(p.x + Math.cos(a) * 30, 0, p.z + Math.sin(a) * 30);
      pos.y = Math.max(0, this.host.groundAt(pos.x, pos.z, 3));
      body.root.position.copy(pos);
      this.host.scene.add(body.root);
      this.chasers.push({ body, pos, yaw: 0, contact: 0, seenT: 0, groundT: 0 });
    } finally {
      this.loadingChaser = false;
    }
  }

  private clearChasers() {
    for (const c of this.chasers) {
      c.body.root.removeFromParent();
      c.body.dispose();
    }
    this.chasers = [];
    this.host.inter.remove('bribe');
  }

  private updateChase(dt: number) {
    const stars = this.wanted[this.me] ?? 0;
    const p = this.host.localPlayer().position;
    const want = this.myJail ? 0 : stars >= 2 ? Math.min(3, stars) : 0;
    if (this.chasers.length < want && !this.loadingChaser) this.spawnChaser();
    while (this.chasers.length > want) {
      const c = this.chasers.pop()!;
      c.body.root.removeFromParent();
      c.body.dispose();
    }
    let nearest = Infinity;
    for (const c of this.chasers) {
      const dx = p.x - c.pos.x, dz = p.z - c.pos.z;
      const d = Math.hypot(dx, dz);
      nearest = Math.min(nearest, d);
      // Lost track of you far away: give up and come back later from a new direction.
      if (d > 140) {
        c.pos.set(p.x - dx / d * 35, c.pos.y, p.z - dz / d * 35);
        continue;
      }
      if (d > 0.9) {
        const step = Math.min(d - 0.8, CHASE_SPEED * dt);
        c.pos.x += (dx / d) * step;
        c.pos.z += (dz / d) * step;
      }
      c.yaw = Math.atan2(dx, dz);
      c.groundT -= dt;
      if (c.groundT <= 0) {
        c.groundT = 0.25;
        const g = this.host.groundAt(c.pos.x, c.pos.z, c.pos.y + 1.5);
        c.pos.y += (Math.max(0, g) - c.pos.y) * 0.5;
      }
      c.body.root.position.copy(c.pos);
      c.body.root.rotation.y = c.yaw;
      c.body.setAnim(d > 1 ? 'run' : 'idle');
      c.body.update(dt, d > 1 ? CHASE_SPEED : 0);
      // In sight? Tell the server so the stars don't fade.
      c.seenT -= dt;
      if (c.seenT <= 0 && d < 45) {
        c.seenT = 2;
        const hit = this.host.physics.castRay(c.pos.x, c.pos.y + 1.6, c.pos.z, dx / d, (p.y + 1.2 - c.pos.y - 1.6) / d, dz / d, d);
        if (hit >= d - 0.6) this.host.state.act({ k: 'police', ev: 'seen' }, true);
      }
      // Caught: close for two seconds while on foot.
      if (d < CONTACT_RANGE && this.host.transportMode() === 'walk') {
        c.contact += dt;
        if (c.contact > CONTACT_SECONDS) {
          c.contact = -10;
          this.host.state.act({ k: 'police', ev: 'contact' }, true);
        }
      } else c.contact = Math.max(0, c.contact - dt);
    }
    // At one or two stars a constable close by can be paid off.
    if (stars >= 1 && stars <= 2 && nearest < 3) {
      this.host.inter.set({
        id: 'bribe', pos: new THREE.Vector3(), radius: 99, priority: 15, track: () => this.host.localPlayer().position,
        label: () => `Offer chai-paani (₹${BRIBE_PER_STAR * (this.wanted[this.me] ?? 1)})`,
        act: () => this.host.state.act({ k: 'bribe', amount: BRIBE_PER_STAR * (this.wanted[this.me] ?? 1) }),
      });
    } else this.host.inter.remove('bribe');
  }

  // ---------------------------------------------------------------- partner stars
  private refreshPartnerStars() {
    const n = this.wanted[this.host.partnerId] ?? 0;
    if (this.partnerStars) {
      this.partnerStars.removeFromParent();
      this.partnerStars.material.map?.dispose();
      this.partnerStars.material.dispose();
      this.partnerStars = null;
    }
    if (!n) return;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.font = '48px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffc233';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 4;
    ctx.strokeText('★'.repeat(n), 128, 50);
    ctx.fillText('★'.repeat(n), 128, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    s.scale.set(1.2, 0.3, 1);
    s.renderOrder = 40;
    this.partnerStars = s;
  }

  private placePartnerStars() {
    const s = this.partnerStars;
    const r = this.host.remote();
    if (!s) return;
    if (!r) {
      s.removeFromParent();
      return;
    }
    if (s.parent !== r.character.root) r.character.root.add(s);
    s.position.set(0, r.character.height + 0.7, 0);
  }

  // ---------------------------------------------------------------- jail
  private spawnInmates() {
    this.clearInmates();
    const spots: [number, number, string][] = [[-4, -18, 'idle'], [5, -12, 'talk'], [-3, 10, 'idle2'], [4, 16, 'look_around']];
    spots.forEach(([dx, dz, act], i) => {
      AnimatedCharacter.create(this.host.lib, ['m_casual1', 'm_casual2', 'm_casual3', 'm_worker'][i % 4]).then((c) => {
        if (!this.myJail) return c.dispose();
        const p = this.interior.spot('barrack', new THREE.Vector3());
        c.root.position.set(p.x + dx + (dx > 0 ? 0 : 0), 0, p.z + dz + 14);
        c.root.rotation.y = Math.random() * Math.PI * 2;
        c.setAction(act as never);
        this.host.scene.add(c.root);
        this.inmates.push(c);
        const id = `inmate_${i}`;
        this.host.inter.set({
          id, pos: c.root.position, radius: 2.2, label: () => (i === 0 ? 'Talk to Kabir' : 'Talk to inmate'),
          act: () => this.host.notify(`${i === 0 ? 'Kabir' : 'Inmate'}: "${INMATE_LINES[(i + Math.floor(this.clock)) % INMATE_LINES.length]}"`, 'info'),
        });
      });
    });
  }

  private clearInmates() {
    this.inmates.forEach((c, i) => {
      c.root.removeFromParent();
      c.dispose();
      this.host.inter.remove(`inmate_${i}`);
    });
    this.inmates = [];
  }

  private openHearing() {
    const j = this.myJail;
    if (!j?.hearing) return;
    const m = new Modal(this.host.ui, 'Court hearing', `Charge: ${CRIMES[j.reason]?.name ?? j.reason}`);
    m.root.classList.add('court');
    const body = m.body;
    body.innerHTML = `<p class="tip">"How do you plead?" The magistrate does not look up from the file.</p>
      <p class="tip">${j.lawyer ? 'A legal-aid lawyer stands beside you.' : `No lawyer. Legal aid costs ₹${LEGAL_AID_FEE.toLocaleString('en-IN')} and improves your chances.`}</p>
      <div class="choice-list"></div>`;
    const list = body.querySelector('.choice-list')!;
    const add = (label: string, fn: () => void, cls = 'ghost') => {
      const b = document.createElement('button');
      b.className = cls;
      b.textContent = label;
      b.onclick = fn;
      list.appendChild(b);
    };
    if (!j.lawyer) add(`Hire legal aid (₹${LEGAL_AID_FEE.toLocaleString('en-IN')} from your bank)`, async () => {
      const r = await this.host.state.act({ k: 'hire_lawyer', from: 'bank' });
      if (r.ok) {
        m.close();
        this.openHearing();
      }
    });
    add('Plead guilty (shorter sentence, bail set lower)', async () => {
      m.close();
      await this.host.state.act({ k: 'plead', plea: 'guilty' });
    }, 'buy');
    add('Plead not guilty (you might walk free, or get more time)', async () => {
      m.close();
      await this.host.state.act({ k: 'plead', plea: 'not_guilty' });
    });
  }

  private updateJailHud(gm: number) {
    const j = this.myJail;
    if (!j) {
      this.jailHud.set(null);
      return;
    }
    const t = toGameTime(gm);
    const slot = jailSlot(t.hour, t.minute);
    const left = j.until != null ? Math.max(0, j.until - gm) : null;
    const leftText = left == null ? (j.hearing ? 'Waiting for your hearing' : 'Held until the court decides') : left > 1440 ? `${(left / 1440).toFixed(1)} days left` : `${Math.ceil(left / 60)} hours left`;
    const sub = [leftText];
    if (j.where === 'arthur_road') {
      sub.push(`Now: ${slot.label} (${formatClock(gm)})`);
      sub.push(`Workshop wages: ₹${j.wages}${j.bail ? ` · Bail ₹${j.bail.toLocaleString('en-IN')}${j.story && !this.host.state.save.flags.bail_allowed ? ' (not yet granted)' : ''}` : ''}`);
    } else sub.push(`Fine paid: ₹${j.fine}`);
    this.jailHud.set({ title: j.where === 'lockup' ? 'Police lock-up' : 'Arthur Road Jail', sub });
  }

  // ---------------------------------------------------------------- places
  private registerPlaces() {
    const h = this.host;
    const spot = (n: Parameters<JailInterior['spot']>[0]) => this.interior.spot(n);
    const inArthur = () => this.myJail?.where === 'arthur_road';
    h.inter.addStatic({
      id: 'jail_work', pos: spot('workshop'), radius: 5, priority: 4,
      label: () => (inArthur() ? 'Workshop bench (stitching)' : null),
      act: async () => {
        this.busy = true;
        const q = await timingGame(h.ui, 'Workshop', 'Stitch the bag seams: press when the needle is over the line.', 3, 0.2, 1);
        this.busy = false;
        h.state.act({ k: 'jail_task', quality: q });
      },
    });
    h.inter.addStatic({
      id: 'jail_count', pos: spot('yard'), radius: 8, priority: 4,
      label: () => (inArthur() ? 'Stand for the roll call' : null),
      act: () => h.state.act({ k: 'jail_count' }),
    });
    h.inter.addStatic({
      id: 'jail_bunk', pos: spot('bunks'), radius: 4, priority: 4,
      label: () => (this.myJail && !h.state.save.sleeping ? 'Sleep on your bunk' : null),
      act: () => h.state.act({ k: 'sleep', on: true }),
    });
    h.inter.addStatic({
      id: 'jail_mess', pos: spot('mess'), radius: 6, priority: 3,
      label: () => (inArthur() ? 'Take a plate (dal, rice, roti)' : null),
      act: () => h.toast('The dal is thin, but it\'s food. (Hunger is looked after in jail.)'),
    });
    h.inter.addStatic({
      id: 'jail_phone', pos: spot('phone'), radius: 2.5, priority: 4,
      label: () => (inArthur() ? `Phone booth: call ${h.partnerName}` : null),
      act: () => h.notify(`You get five minutes on the jail phone. ${h.partnerName} can hear you through the Messages app.`, 'info'),
    });
    h.inter.addStatic({
      id: 'jail_visit_end', pos: spot('visitInmate').add(new THREE.Vector3(0, 0, 1.6)), radius: 3, priority: 6,
      label: () => (this.jail[this.me]?.visiting || this.jail[h.partnerId]?.visiting ? 'End the visit' : null),
      act: () => h.state.act({ k: 'visit', op: 'end' }),
    });
    const at = (id: string, label: () => string | null, act: () => void, radius = 6) => {
      const p = h.place(id);
      if (p) h.inter.addStatic({ id: `crime_${id}`, pos: p, radius, priority: 4, label, act });
    };
    at('jail_gate', () => {
      const pj = this.jail[h.partnerId];
      if (!pj || pj.where !== 'arthur_road' || pj.hearing) return null;
      return isVisitingHours(toGameTime(h.conn.gameMinutes()).hour) ? `Visit ${h.partnerName} (₹${VISITOR_PASS} pass)` : 'Visiting hours: 10–12 and 3–5';
    }, () => h.state.act({ k: 'visit', op: 'start' }));
    at('bhau_office', () => (this.myJail || h.state.save.crime?.job ? null : "Ask Bhau's men for work"), () => h.state.act({ k: 'shady', op: 'take', kind: 'smuggling' }));
    at('docks_pickup', () => (h.state.save.crime?.job && !h.state.save.crime.job.picked ? 'Pick up the package' : null), () => h.state.act({ k: 'shady', op: 'pick' }), 10);
    at('dongri_contact', () => (h.state.save.crime?.job?.picked ? 'Hand over the package' : (h.state.save.crime?.dirty ?? 0) >= 1000 ? 'Hawala: clean your black money (25% cut)' : null), () => {
      if (h.state.save.crime?.job?.picked) return h.state.act({ k: 'shady', op: 'drop' });
      const dirty = h.state.save.crime?.dirty ?? 0;
      const v = prompt(`Black money: ₹${dirty.toLocaleString('en-IN')}. How much to clean? (He keeps ${HAWALA_CUT * 100}%)`, String(dirty));
      const n = Math.floor(Number(v));
      if (n > 0) h.state.act({ k: 'launder', amount: n, via: 'hawala' });
    }, 10);
    at('pawn_shop', () => (Object.keys(h.state.save.crime?.stolen ?? {}).length ? 'Sell stolen goods to the fence' : null), () => h.state.act({ k: 'fence' }));
  }

  // ---------------------------------------------------------------- bank cards
  private legalCard(): HTMLElement | null {
    const pj = this.jail[this.host.partnerId], mj = this.myJail;
    const j = mj ?? pj;
    if (!j) return null;
    const who = mj ? this.me : this.host.partnerId;
    const card = document.createElement('div');
    card.className = 'card legal-card';
    const name = who === this.me ? 'You' : NAME(who);
    const bailText = j.hearing ? 'Bail is set at the hearing.' : j.bail == null ? 'No bail.' : j.story && who !== this.me && !(this.host.state.partner?.flags?.bail_allowed) ? `Bail ₹${j.bail.toLocaleString('en-IN')}, not yet granted by the court.` : `Bail ₹${j.bail.toLocaleString('en-IN')}.`;
    card.innerHTML = `<small>Legal</small><h4>${name} ${who === this.me ? 'are' : 'is'} in ${j.where === 'lockup' ? 'the police lock-up' : 'Arthur Road Jail'}</h4><p class="tip">${bailText}</p><div class="field-row"></div>`;
    const row = card.querySelector('.field-row')!;
    if (!j.hearing && j.bail != null) {
      for (const from of ['bank', 'joint'] as const) {
        const b = document.createElement('button');
        b.className = from === 'joint' ? 'buy' : 'ghost';
        b.textContent = from === 'joint' ? 'Pay bail (joint account)' : 'Pay bail (my bank)';
        b.onclick = () => this.host.state.act({ k: 'bail', who, from });
        row.appendChild(b);
      }
    }
    if (j.hearing && !j.lawyer) {
      const b = document.createElement('button');
      b.className = 'ghost';
      b.textContent = `Hire legal aid (₹${LEGAL_AID_FEE.toLocaleString('en-IN')})`;
      b.onclick = () => this.host.state.act({ k: 'hire_lawyer', from: 'bank' });
      row.appendChild(b);
    }
    return card;
  }

  private dirtyCard(): HTMLElement | null {
    const c = this.host.state.save.crime;
    const stolen = Object.entries(c?.stolen ?? {}).filter(([, n]) => n > 0);
    if (!c || (!c.dirty && !stolen.length)) return null;
    const card = document.createElement('div');
    card.className = 'card dirty-card';
    const goods = stolen.map(([k, n]) => `${STOLEN_VALUES[k]?.name ?? k} ×${n}`).join(', ');
    card.innerHTML = `<small>Black money</small><h4>₹${c.dirty.toLocaleString('en-IN')}</h4><p class="tip">Can't be spent in shops, rent or UPI. Clean it through hawala in Dongri (${HAWALA_CUT * 100}% cut). Seized if you're arrested.${goods ? ` Stolen goods: ${goods}.` : ''}</p>`;
    return card;
  }

  // ---------------------------------------------------------------- frame
  update(dt: number, gameMinutes: number) {
    this.clock += dt;
    const stars = this.wanted[this.me] ?? 0;
    this.updateChase(dt);
    this.placePartnerStars();
    for (const c of this.inmates) c.update(dt, 0);
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.25;
      const chase = this.chasers.length > 0;
      this.hud.set(stars, chase, chase ? 'POLICE CHASE' : stars ? 'WANTED' : '');
      this.updateJailHud(gameMinutes);
      const p = this.host.localPlayer().position;
      const crowd = this.host.crowd();
      this.buttons.show(this.canAct() && (!!this.shopTarget() || !!crowd?.nearestPed(p, 1.4)), !this.busy && (!!crowd?.nearestPed(p, 1.8) || !!this.myJail));
    }
    void this.v;
    void this.v2;
  }
}
