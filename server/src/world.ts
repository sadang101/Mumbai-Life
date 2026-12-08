import type { WebSocket } from 'ws';
import {
  ACCOUNTS,
  DEFAULT_RATE,
  INTERACTION_BY_ID,
  PROPOSE_BOND,
  PROPOSE_TRUST,
  RING_ITEMS,
  trustOf,
  normalizeShared,
  stageIndex,
  type SharedState,
  type LinkState,
  START_GAME_MINUTES,
  newSave,
  normalizeSave,
  type AnimState,
  type ClientMsg,
  type PartnerView,
  type PlayerPublic,
  type PlayerSave,
  type PlayerSnap,
  type ServerMsg,
  type Vec3,
} from '@ml/shared';
import { WorldClock } from './clock.ts';
import { config } from './config.ts';
import { Life } from './life.ts';
import { Places } from './places.ts';
import { EventBus } from './events.ts';
import { ModuleRegistry } from './modules.ts';
import { createSystems, type Systems } from './systems.ts';
import type { WorldSave, WorldStore } from './store.ts';

interface Session {
  id: string;
  socket: WebSocket;
  anim: AnimState;
  activity?: string;
}

/** Game minutes per real second while everyone online is asleep (8 hours pass in ~48 s). */
const SLEEP_RATE = DEFAULT_RATE * 20;

export class World {
  clock: WorldClock;
  players: Record<string, PlayerSave>;
  sessions = new Map<string, Session>();
  readonly places = new Places();
  readonly life: Life;
  private seq = 0;
  private dirtyWorld = false;
  private dirtyPlayers = new Set<string>();
  private lastClockBroadcast = 0;
  private secondAcc = 0;
  private lastGameMinutes: number;
  shared: SharedState;
  /** Last game minute each interaction gave bond, so spamming hugs doesn't max it out. */
  private bondCooldown = new Map<string, number>();
  /** Game minute before which a declined proposer may ask again. */
  private proposeWait = new Map<string, number>();
  /** Server modules (market, NPC memory, crime) and the event bus they share (ARCHITECTURE.md §4). */
  readonly bus = new EventBus();
  readonly modules = new ModuleRegistry();
  systems!: Systems;
  /** Hand-holding or carrying in progress (not persisted). */
  private link: LinkState | null = null;

  private endLink() {
    this.link = null;
    this.broadcast({ t: 'link', link: null });
  }

  constructor(private store: WorldStore) {
    const saved = store.load();
    this.clock = new WorldClock(saved?.gameMinutes ?? START_GAME_MINUTES);
    this.lastGameMinutes = this.clock.gameMinutes;
    this.players = saved?.players ?? {};
    this.shared = normalizeShared(saved?.shared);
    for (const a of ACCOUNTS) {
      this.players[a.id] = this.players[a.id] ? normalizeSave(this.players[a.id]) : this.freshSave(a.id);
    }
    this.life = new Life(
      {
        players: this.players,
        online: (id) => this.sessions.has(id),
        gameMinutes: () => this.clock.gameMinutes,
        partnerOf: (id) => ACCOUNTS.find((a) => a.id !== id)!.id,
        notify: (id, text, kind) => this.sendTo(id, { t: 'notify', text, kind }),
        dirty: (id) => this.dirtyPlayers.add(id),
        teleport: (id, p) => {
          this.players[id].position = p;
          this.sendTo(id, { t: 'teleport', p });
        },
        shared: () => this.shared,
        sharedChanged: (fields) => this.pushShared(fields),
        lookChanged: (id) => this.broadcast({ t: 'presence', player: this.publicInfo(id) }),
        modules: this.modules,
        emit: (e) => this.bus.emit(e),
        shopRefuses: (pid, shop) => this.systems?.shopRefuses(pid, shop) ?? null,
        priceFactor: (pid, shop) => this.systems?.priceFactor(pid, shop) ?? 1,
        jobBonus: (pid, job) => this.systems?.jobBonus(pid, job) ?? 0,
        condView: (pid) => this.systems?.memory.view(pid) ?? null,
      },
      this.places,
    );
    this.systems = createSystems({
      players: this.players, places: this.places, life: this.life, bus: this.bus, modules: this.modules,
      online: (id) => this.sessions.has(id),
      onlineIds: () => [...this.sessions.keys()],
      gameMinutes: () => this.clock.gameMinutes,
      partnerOf: (id) => this.partnerOf(id),
      notify: (id, text, kind) => this.sendTo(id, { t: 'notify', text, kind }),
      dirty: (id) => this.dirtyPlayers.add(id),
      teleport: (id, p) => {
        this.players[id].position = p;
        this.sendTo(id, { t: 'teleport', p });
      },
      shared: () => this.shared,
      sharedChanged: (fields) => this.pushShared(fields),
      send: (id, msg) => this.sendTo(id, msg),
      broadcast: (msg) => this.broadcast(msg),
    }, saved);
    this.updateRunning();
  }

  /** Sarang steps off at Dadar; Anna's train from Kochi pulls into CSMT. */
  private freshSave(id: string) {
    const csmt = this.places.get('csmt_platform');
    // Sarang steps out of Dadar station onto the pavement beside Chotu's spot. The map's raw spawn point
    // is in the middle of a carriageway: a new player began the game standing in traffic.
    const exit = this.places.get('chotu_spot');
    const street: Vec3 = exit ? [exit.x - 1.2, (exit.y ?? 0) + 0.5, exit.z - 1.2] : ([...this.places.spawn] as Vec3);
    const spawn: Vec3 = id === 'anna' && csmt ? [csmt.x, (csmt.y ?? 0) + 0.5, csmt.z] : street;
    const s = newSave(id, spawn);
    if (id !== 'anna' || !csmt) s.flags.arrived = true;
    return s;
  }

  publicInfo(id: string): PlayerPublic {
    const a = ACCOUNTS.find((x) => x.id === id)!;
    return { id, displayName: a.displayName, gender: a.gender, online: this.sessions.has(id), look: this.players[id]?.look ?? null };
  }

  snap(id: string): PlayerSnap {
    const p = this.players[id];
    const s = this.sessions.get(id);
    return { id, p: p.position, r: p.yaw, a: s?.anim ?? 'idle', x: s?.activity };
  }

  partnerView(id: string): PartnerView {
    const p = this.players[id];
    const pets = (p.pets ?? []).filter((x) => x.at === 'with_you' && x.walker === id).map((x) => ({ id: x.id, kind: x.kind, name: x.name }));
    return { id, sleeping: p.sleeping, quests: p.quests, flags: p.flags, pets };
  }

  join(id: string, socket: WebSocket) {
    const existing = this.sessions.get(id);
    if (existing) {
      send(existing.socket, { t: 'error', code: 'kicked', message: 'You logged in from another device.' });
      existing.socket.close();
      this.sessions.delete(id);
    }
    this.sessions.set(id, { id, socket, anim: 'idle' });
    // You never wake up still asleep from a previous session.
    this.players[id].sleeping = false;
    this.updateRunning();

    const online = [...this.sessions.keys()];
    const partner = ACCOUNTS.find((a) => a.id !== id)!.id;
    send(socket, {
      t: 'welcome',
      you: this.publicInfo(id),
      save: this.players[id],
      players: ACCOUNTS.map((a) => this.publicInfo(a.id)),
      snaps: online.filter((o) => o !== id).map((o) => this.snap(o)),
      clock: this.clock.state(),
      partnerSave: this.partnerView(partner),
      shared: { ...this.shared, messages: this.shared.messages.slice(-150) },
    });
    this.broadcast({ t: 'presence', player: this.publicInfo(id) }, id);
    this.broadcast({ t: 'clock', clock: this.clock.state() });
    this.life.refreshQuests(id);
    this.modules.joined(id);
    console.log(`[world] ${id} joined (${online.length} online)`);
  }

  leave(id: string, socket: WebSocket) {
    const s = this.sessions.get(id);
    if (!s || s.socket !== socket) return;
    this.sessions.delete(id);
    if (this.link) this.endLink();
    const p = this.players[id];
    p.lastSeen = Date.now();
    p.sleeping = false;
    if (p.job.onShift) this.life.handle(id, { k: 'shift', on: false });
    this.dirtyWorld = true;
    this.updateRunning();
    this.broadcast({ t: 'presence', player: this.publicInfo(id) });
    this.broadcast({ t: 'clock', clock: this.clock.state() });
    this.persist();
    console.log(`[world] ${id} left (${this.sessions.size} online)`);
  }

  handle(id: string, msg: ClientMsg) {
    const session = this.sessions.get(id);
    if (!session) return;
    switch (msg.t) {
      case 'state': {
        if (!isVec3(msg.p) || !Number.isFinite(msg.r)) return;
        const save = this.players[id];
        save.position = msg.p.map((v) => Math.round(v * 100) / 100) as Vec3;
        save.yaw = msg.r;
        session.anim = msg.a;
        session.activity = typeof msg.x === 'string' ? msg.x.slice(0, 24) : undefined;
        this.dirtyWorld = true;
        break;
      }
      case 'act': {
        let r: { ok: boolean; msg?: string };
        try {
          r = this.life.handle(id, msg.a);
        } catch (e) {
          console.error('[world] action failed', msg.a, e);
          r = { ok: false, msg: 'Something went wrong' };
        }
        send(session.socket, { t: 'ack', id: msg.id, ok: r.ok, msg: r.msg });
        this.flushPlayer(id);
        // An action can change the partner's save too (a shared chapter advancing for both). Send theirs now as
        // well, so their Diary and tracker change with the "Completed" notice, not up to a second after it.
        for (const other of [...this.dirtyPlayers]) this.flushPlayer(other);
        this.updateSleepRate();
        break;
      }
      case 'chat': {
        const text = String(msg.text ?? '').slice(0, 300).trim();
        if (!config.production && text.startsWith('/')) return this.devCommand(id, text);
        if (text) this.broadcast({ t: 'chat', from: id, text, at: this.clock.gameMinutes });
        break;
      }
      case 'dm': {
        const text = String(msg.text ?? '').slice(0, 500).trim();
        if (!text) return;
        const last = this.shared.messages[this.shared.messages.length - 1];
        const m = { id: (last?.id ?? 0) + 1, from: id, text, at: Date.now(), gm: Math.round(this.clock.gameMinutes) };
        this.shared.messages.push(m);
        if (this.shared.messages.length > 400) this.shared.messages.splice(0, this.shared.messages.length - 400);
        this.shared.readUpTo[id] = m.id;
        this.broadcast({ t: 'dm', msg: m });
        this.dirtyWorld = true;
        break;
      }
      case 'dm_read': {
        const upTo = Number(msg.upTo);
        if (Number.isFinite(upTo) && upTo > (this.shared.readUpTo[id] ?? 0)) {
          this.shared.readUpTo[id] = upTo;
          this.pushShared(['readUpTo']);
        }
        break;
      }
      case 'call': {
        // Voice calls are peer-to-peer (WebRTC); the server only relays ringing and connection setup.
        const partner = this.partnerOf(id);
        if (!this.sessions.has(partner)) {
          if (msg.op === 'ring') send(session.socket, { t: 'call', from: partner, op: 'decline', data: 'offline' });
          return;
        }
        if (!['ring', 'accept', 'decline', 'end', 'signal'].includes(msg.op)) return;
        if (msg.op === 'signal' && JSON.stringify(msg.data ?? null).length > 20_000) return;
        this.sendTo(partner, { t: 'call', from: id, op: msg.op, data: msg.data });
        break;
      }
      case 'emote':
        this.emote(id, msg.op, String(msg.kind ?? ''));
        break;
      case 'link':
        if (msg.op === 'end' && this.link && (this.link.leader === id || this.link.follower === id)) this.endLink();
        break;
      case 'market_history':
      case 'wedding_guests':
        this.modules.message(id, msg);
        break;
      case 'sync':
        this.modules.joined(id);
        break;
      case 'ping':
        send(session.socket, { t: 'pong', c: msg.c, s: Date.now() });
        break;
    }
  }

  private partnerOf(id: string) {
    return ACCOUNTS.find((a) => a.id !== id)!.id;
  }

  /** Player-to-player interactions: ask -> partner accepts -> both clients play it in sync. */
  private emote(id: string, op: string, kind: string) {
    const def = INTERACTION_BY_ID[kind];
    if (!def) return;
    const partner = this.partnerOf(id);
    const me = this.players[id], other = this.players[partner];
    const near = this.sessions.has(partner) && Math.hypot(me.position[0] - other.position[0], me.position[2] - other.position[2]) < 6;
    if (op === 'ask') {
      if (stageIndex(this.shared.stage) < stageIndex(def.stage)) return this.sendTo(id, { t: 'notify', text: 'Not at that stage of your relationship yet.', kind: 'info' });
      if (kind === 'askout' && this.shared.bond < 60) return this.sendTo(id, { t: 'notify', text: 'Spend more time together first.', kind: 'info' });
      if (kind === 'propose') {
        if (!RING_ITEMS.some((r) => (me.inventory[r] ?? 0) > 0)) return this.sendTo(id, { t: 'notify', text: 'You need a ring first. The jewellers at Phoenix Pallazo have them.', kind: 'info' });
        if (this.shared.bond < PROPOSE_BOND) return this.sendTo(id, { t: 'notify', text: `Not yet. Your bond is ${Math.round(this.shared.bond)}/${PROPOSE_BOND}; spend more time together first.`, kind: 'info' });
        if (trustOf(this.shared, id) < PROPOSE_TRUST) return this.sendTo(id, { t: 'notify', text: 'Not while things are like this between you. Talk it out first; trust has to come back.', kind: 'info' });
        if (this.clock.gameMinutes < (this.proposeWait.get(id) ?? 0)) return this.sendTo(id, { t: 'notify', text: 'Give it a little time before asking again.', kind: 'info' });
      }
      if (!def.ask) return this.playEmote(id, kind);
      if (!near) return this.sendTo(id, { t: 'notify', text: 'Get closer first.', kind: 'info' });
      this.sendTo(partner, { t: 'emote', from: id, op: 'ask', kind });
    } else if (op === 'accept') {
      // The partner (who asked) is the initiator; `id` is accepting.
      if (!near) return;
      if (kind === 'hold' || kind === 'carry') {
        // A link, not a timed gesture: the asker leads (or carries) until someone lets go.
        this.link = { leader: partner, follower: id, kind };
        this.broadcast({ t: 'link', link: this.link });
        this.playEmote(partner, kind, false);
        return;
      }
      this.playEmote(partner, kind);
    } else if (op === 'decline') {
      // "Not yet" to a proposal costs nothing, but the question waits a game day (RELATIONSHIP.md).
      if (kind === 'propose') this.proposeWait.set(partner, this.clock.gameMinutes + 1440);
      this.sendTo(partner, { t: 'emote', from: id, op: 'decline', kind });
    }
  }

  private playEmote(initiator: string, kind: string, animate = true) {
    const def = INTERACTION_BY_ID[kind];
    const p = this.players[initiator];
    if (animate) this.broadcast({ t: 'emote', from: initiator, op: 'play', kind, at: { p: p.position, r: p.yaw } });
    const gm = this.clock.gameMinutes;
    // Anything the two of you do together resets the "quiet days" count behind bond fading (dates.ts).
    if (def.ask) this.shared.lastTogetherDay = Math.floor(gm / 1440);
    if (def.bond > 0 && gm - (this.bondCooldown.get(kind) ?? -1e9) > 60) {
      this.bondCooldown.set(kind, gm);
      this.shared.bond = Math.min(100, this.shared.bond + def.bond);
      const fields: (keyof SharedState)[] = ['bond'];
      // Bond alone carries you to close friends; dating needs asking out, engagement needs a ring.
      if (this.shared.stage === 'strangers' && this.shared.bond >= 10) this.shared.stage = 'friends';
      if (this.shared.stage === 'friends' && this.shared.bond >= 40) this.shared.stage = 'close';
      fields.push('stage');
      this.pushShared(fields);
    }
    // Stage changes happen on yes, whether or not the bond cooldown allowed a bond gain.
    if (kind === 'askout' && this.shared.stage === 'close') {
      this.shared.stage = 'dating';
      this.pushShared(['stage']);
      for (const a of ACCOUNTS) this.sendTo(a.id, { t: 'notify', text: '💞 Sarang and Anna are now dating!', kind: 'quest' });
    }
    if (kind === 'propose' && this.shared.stage === 'dating') {
      const asker = this.players[initiator], partner = this.players[this.partnerOf(initiator)];
      const ring = RING_ITEMS.find((r) => (asker.inventory[r] ?? 0) > 0);
      if (!ring) return;
      // The ring changes hands.
      if ((asker.inventory[ring] -= 1) <= 0) delete asker.inventory[ring];
      partner.inventory[ring] = (partner.inventory[ring] ?? 0) + 1;
      const day = Math.floor(this.clock.gameMinutes / 1440) + 1;
      for (const s of [asker, partner]) {
        s.flags.engaged = true;
        s.flags.engaged_day = day;
        s.needs.mood = 100;
        this.dirtyPlayers.add(s.id);
      }
      this.shared.stage = 'engaged';
      this.pushShared(['stage']);
      for (const a of ACCOUNTS) this.sendTo(a.id, { t: 'notify', text: `💍 ${asker.id === 'sarang' ? 'Sarang' : 'Anna'} proposed, and the answer was yes! Sarang and Anna are engaged.`, kind: 'quest' });
      this.bus.emit({ k: 'interaction', who: asker.id, partner: partner.id, kind: 'propose' });
    }
  }

  /** Sends both players the changed parts of the shared state. */
  pushShared(fields: (keyof SharedState)[]) {
    const part: Partial<SharedState> = {};
    for (const f of fields) (part as any)[f] = this.shared[f];
    this.broadcast({ t: 'shared', shared: part });
    this.dirtyWorld = true;
  }

  /** Development-only cheats for testing: /time 18:30, /money 5000, /day 5, /need hunger 10, /flag x, /reset */
  private devCommand(id: string, text: string) {
    const [cmd, a = '', b = ''] = text.slice(1).split(/\s+/);
    const p = this.players[id];
    if (cmd === 'time') {
      const [h, m = '0'] = a.split(':');
      const target = Number(h) * 60 + Number(m);
      if (!Number.isFinite(target)) return;
      const day = Math.floor(this.clock.gameMinutes / 1440);
      let next = day * 1440 + target;
      if (next < this.clock.gameMinutes) next += 1440;
      this.clock.gameMinutes = next;
    } else if (cmd === 'day') {
      const d = Number(a);
      if (d > 0) this.clock.gameMinutes = (d - 1) * 1440 + (this.clock.gameMinutes % 1440);
    } else if (cmd === 'money') p.money += Number(a) || 0;
    else if (cmd === 'need' && a in p.needs) (p.needs as any)[a] = Number(b);
    else if (cmd === 'flag') p.flags[a] = b === '' ? true : b;
    else if (cmd === 'quest') {
      // "/quest done p1_platform" or "/quest step p2_room 1"
      if (a === 'done' && b) p.quests[b] = { step: 999, done: true, startedAt: this.clock.gameMinutes };
    } else if (cmd === 'bond') {
      this.shared.bond = Math.max(0, Math.min(100, Number(a) || 0));
      if (b) this.shared.stage = b as SharedState['stage'];
      this.pushShared(['bond', 'stage']);
    } else if (this.systems.dev(id, cmd, a, b)) {
      // market / memory / crime cheats
    } else if (cmd === 'reset') {
      this.players[id] = this.freshSave(id);
      this.sendTo(id, { t: 'teleport', p: this.players[id].position });
    } else return;
    this.lastGameMinutes = this.clock.gameMinutes;
    this.broadcast({ t: 'clock', clock: this.clock.state() });
    this.life.refreshQuests(id);
    this.dirtyPlayers.add(id);
    this.flushPlayer(id);
    this.sendTo(id, { t: 'notify', text: `dev: ${text}`, kind: 'info' });
  }

  /** Called at the network rate. */
  tick(realMs: number) {
    this.clock.tick(realMs);
    if (this.sessions.size > 0) {
      const players = [...this.sessions.keys()].map((id) => this.snap(id));
      this.broadcast({ t: 'snap', s: ++this.seq, players });
    }
    // Life simulation once per real second
    this.secondAcc += realMs;
    if (this.secondAcc >= 1000) {
      this.secondAcc = 0;
      const dGame = this.clock.gameMinutes - this.lastGameMinutes;
      this.lastGameMinutes = this.clock.gameMinutes;
      for (const id of this.sessions.keys()) {
        this.life.tick(id, dGame);
        const p = this.players[id];
        // Wake up once rested
        if (p.sleeping && p.needs.energy >= 100) {
          p.sleeping = false;
          this.sendTo(id, { t: 'notify', text: 'Good morning! You woke up refreshed.', kind: 'info' });
        }
      }
      this.modules.tick(dGame);
      this.updateSleepRate();
      for (const id of this.dirtyPlayers) this.flushPlayer(id);
    }
    const now = Date.now();
    if (now - this.lastClockBroadcast > 10_000) {
      this.lastClockBroadcast = now;
      this.broadcast({ t: 'clock', clock: this.clock.state() });
    }
  }

  /** Time-lapse the night when everyone online is asleep. */
  private updateSleepRate() {
    const online = [...this.sessions.keys()];
    const allAsleep = online.length > 0 && online.every((id) => this.players[id].sleeping);
    const rate = allAsleep ? SLEEP_RATE : DEFAULT_RATE;
    if (rate !== this.clock.rate) {
      this.clock.rate = rate;
      this.broadcast({ t: 'clock', clock: this.clock.state() });
    }
  }

  /** Sends a player their updated save, and their partner the bits they need. */
  private flushPlayer(id: string) {
    if (!this.dirtyPlayers.has(id)) return;
    this.dirtyPlayers.delete(id);
    this.dirtyWorld = true;
    const { position: _p, yaw: _y, ...rest } = this.players[id];
    this.sendTo(id, { t: 'me', save: rest });
    const partner = ACCOUNTS.find((a) => a.id !== id)!.id;
    this.sendTo(partner, { t: 'partner', view: this.partnerView(id) });
  }

  persist() {
    const save: WorldSave = { version: 1, gameMinutes: this.clock.gameMinutes, players: this.players, shared: this.shared, ...this.systems.save() };
    this.store.save(save);
    this.dirtyWorld = false;
  }

  autosave() {
    if (this.dirtyWorld || this.clock.running) this.persist();
  }

  private updateRunning() {
    this.clock.running = config.worldAlwaysRunning || this.sessions.size > 0;
  }

  private sendTo(id: string, msg: ServerMsg) {
    const s = this.sessions.get(id);
    if (s) send(s.socket, msg);
  }

  private broadcast(msg: ServerMsg, except?: string) {
    const data = JSON.stringify(msg);
    for (const s of this.sessions.values()) {
      if (s.id !== except && s.socket.readyState === s.socket.OPEN) s.socket.send(data);
    }
  }
}

export function send(socket: WebSocket, msg: ServerMsg) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
}

function isVec3(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) < 1e6);
}
