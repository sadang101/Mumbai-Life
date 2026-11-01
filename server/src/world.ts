import type { WebSocket } from 'ws';
import {
  ACCOUNTS,
  DEFAULT_RATE,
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

  constructor(private store: WorldStore) {
    const saved = store.load();
    this.clock = new WorldClock(saved?.gameMinutes ?? START_GAME_MINUTES);
    this.lastGameMinutes = this.clock.gameMinutes;
    this.players = saved?.players ?? {};
    for (const a of ACCOUNTS) {
      this.players[a.id] = this.players[a.id] ? normalizeSave(this.players[a.id]) : newSave(a.id, [...this.places.spawn] as Vec3);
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
      },
      this.places,
    );
    this.updateRunning();
  }

  publicInfo(id: string): PlayerPublic {
    const a = ACCOUNTS.find((x) => x.id === id)!;
    return { id, displayName: a.displayName, gender: a.gender, online: this.sessions.has(id) };
  }

  snap(id: string): PlayerSnap {
    const p = this.players[id];
    const s = this.sessions.get(id);
    return { id, p: p.position, r: p.yaw, a: s?.anim ?? 'idle', x: s?.activity };
  }

  partnerView(id: string): PartnerView {
    const p = this.players[id];
    return { id, sleeping: p.sleeping, quests: p.quests, flags: p.flags };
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
    });
    this.broadcast({ t: 'presence', player: this.publicInfo(id) }, id);
    this.broadcast({ t: 'clock', clock: this.clock.state() });
    this.life.refreshQuests(id);
    console.log(`[world] ${id} joined (${online.length} online)`);
  }

  leave(id: string, socket: WebSocket) {
    const s = this.sessions.get(id);
    if (!s || s.socket !== socket) return;
    this.sessions.delete(id);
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
        this.updateSleepRate();
        break;
      }
      case 'chat': {
        const text = String(msg.text ?? '').slice(0, 300).trim();
        if (!config.production && text.startsWith('/')) return this.devCommand(id, text);
        if (text) this.broadcast({ t: 'chat', from: id, text, at: this.clock.gameMinutes });
        break;
      }
      case 'ping':
        send(session.socket, { t: 'pong', c: msg.c, s: Date.now() });
        break;
    }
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
    } else if (cmd === 'reset') {
      this.players[id] = newSave(id, [...this.places.spawn] as Vec3);
      this.sendTo(id, { t: 'teleport', p: [...this.places.spawn] as Vec3 });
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
    const save: WorldSave = { version: 1, gameMinutes: this.clock.gameMinutes, players: this.players };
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
