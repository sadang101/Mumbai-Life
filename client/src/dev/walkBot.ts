/**
 * Walk bot (docs/design/SOLID-WORLD.md part C). Dev builds only: main.ts imports this under
 * `import.meta.env.DEV`, so it is not in a production build.
 *
 * Console: `await __walkBot.run({ areas: ['andheri'], spots: 4, seconds: 60 })`, or run it without
 * await and read `__walkBot.status`. It drives the real game through the real input path (Input.move,
 * LocalPlayer.simulate, Transport.updateDriving) and writes down what it sees. It gives no verdicts:
 * anything it cannot call real or false goes in `uncertain` with a reason.
 * Reports go to the receiver (tools/walkbot-receiver.mjs) as `<date>-<area>.json` plus jpgs.
 */
import * as THREE from 'three';
import { footObstacles } from '../world/streetClutter.ts';
import { pavementOffset, pavementWidth } from '../world/RoadNetwork.ts';
import type { ChunkData, RoadData } from '../world/mapTypes.ts';

type G = any; // the Game: its fields are private to TypeScript, the bot reads them at run time
const DT = 1 / 60;
const RECEIVER = 'http://localhost:8899';
const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);
const MINOR = new Set(['tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street', 'road']);
const PROP_HIT = 0.15; // spec: within 0.15 m of the centre

/** Sampled areas: world box [x0, x1, z0, z1] and spot count. Andheri and the chawl belt are the same boxes as areas.ts. */
const AREAS: Record<string, { box: [number, number, number, number]; spots: number }> = {
  andheri: { box: [-2936, 3378, -12959, -6325], spots: 12 },
  chawl: { box: [-3252, 537, -464, 7497], spots: 12 },
  colaba: { box: [-1800, 300, 8800, 12500], spots: 8 },
  dadar: { box: [-1000, 1200, -1200, 1200], spots: 8 },
  bandra: { box: [-1800, 800, -6300, -3800], spots: 8 },
  kurla: { box: [2300, 4800, -6300, -4200], spots: 8 },
  powai: { box: [4500, 7800, -12900, -10200], spots: 6 },
  borivali: { box: [0, 2800, -26000, -22000], spots: 6 },
};

export interface Issue { kind: string; x: number; z: number; y: number; area: string; t: number; spot: number; detail?: string; shot?: string }
interface Spot { x: number; z: number; road: RoadData }
interface Prop { kind: 'tree' | 'lamp' | 'clutter' | 'wall'; x: number; z: number; r: number; w?: { ax: number; az: number; bx: number; bz: number; nx: number; nz: number } }

const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const channel = new MessageChannel();
/** A yield that background-tab timer throttling cannot slow down. */
const yieldUI = () => new Promise<void>((r) => { channel.port1.onmessage = () => r(); channel.port2.postMessage(0); });

export class WalkBot {
  status = 'idle';
  reports: Record<string, unknown>[] = [];
  private t = 0;
  private frames = 0;
  private draw = false;
  private cmd = { x: 0, y: 0, run: false };
  private area = '';
  private spotNo = 0;
  private issues: Issue[] = [];
  private uncertain: { reason: string; x: number; z: number; spot: number; detail?: string }[] = [];
  private shots: Record<string, number> = {};
  private stats: Record<string, number> = {};
  private watchCam = false;
  private settling = false;
  private topped = -1e9;
  private camWas = false;
  private startY = 0;
  private date = new Date().toISOString().slice(0, 10);
  private chunkCache = new Map<string, ChunkData | null>();
  private noShots = false;
  private treeGeo: unknown;
  private lampGeo: unknown;

  constructor(private g: G) {
    this.treeGeo = g.mats?.props?.tree?.wood;
    this.lampGeo = g.mats?.props?.lamp?.frame;
  }

  private count(k: string, n = 1) { this.stats[k] = (this.stats[k] ?? 0) + n; }

  // ------------------------------------------------------------------ run control
  async run(opts: { areas?: string[]; spots?: number; seconds?: number; drive?: boolean; shots?: boolean } = {}) {
    const g = this.g;
    const names = opts.areas ?? Object.keys(AREAS);
    this.noShots = opts.shots === false;
    // Take over the loop: fixed 1/60 s per frame, our input, no drawing except for screenshots.
    g.renderer.setAnimationLoop(null);
    g.clock.getDelta = () => DT;
    const poll = g.input.poll.bind(g.input);
    g.input.poll = () => { poll(); g.input.move.x = this.cmd.x; g.input.move.y = this.cmd.y; g.input.run = this.cmd.run; g.input.jumpHeld = false; };
    const target = g.composer ?? g.renderer;
    const render = target.render.bind(target);
    target.render = (...a: unknown[]) => { if (this.draw) render(...a); };
    const out: Record<string, unknown> = {};
    try {
      for (const name of names) {
        this.status = `area ${name}`;
        out[name] = await this.runArea(name, opts);
      }
    } finally {
      target.render = render;
      g.input.poll = poll;
      delete g.clock.getDelta;
      g.renderer.setAnimationLoop(() => g.frame());
      this.cmd = { x: 0, y: 0, run: false };
      this.status = 'idle';
    }
    return out;
  }

  /** Summary table (kind by area) of everything run so far, for the console and the report to the Planner. */
  table() {
    const rows: Record<string, Record<string, number>> = {};
    for (const r of this.reports as any[]) for (const [k, n] of Object.entries(r.summary as Record<string, number>)) (rows[k] ??= {})[r.area] = n;
    console.table(rows);
    return rows;
  }

  private step(n = 1) {
    for (let i = 0; i < n; i++) {
      this.g.frame();
      this.t += DT;
      this.frames++;
      if (this.watchCam && !this.settling) this.cameraCheck();
    }
  }

  private async steps(n: number) {
    for (let i = 0; i < n; i += 120) { this.step(Math.min(120, n - i)); await yieldUI(); }
  }

  private get p(): THREE.Vector3 { return this.g.player.position; }

  private async issue(kind: string, x: number, z: number, y: number, detail?: string) {
    const i: Issue = { kind, x: +x.toFixed(2), z: +z.toFixed(2), y: +y.toFixed(2), area: this.area, t: +this.t.toFixed(1), spot: this.spotNo, detail };
    const n = (this.shots[kind] = (this.shots[kind] ?? 0) + 1);
    if (n <= 3 && !this.noShots) i.shot = await this.shoot(`${this.date}-${this.area}-${kind}-${n}`);
    this.issues.push(i);
  }

  private unsure(reason: string, detail?: string) {
    this.uncertain.push({ reason, x: +this.p.x.toFixed(1), z: +this.p.z.toFixed(1), spot: this.spotNo, detail });
  }

  /** One drawn frame, posted to the receiver as <name>.jpg. Returns the file name, or undefined when the receiver is not there. */
  private async shoot(name: string) {
    this.draw = true;
    this.g.frame();
    const url = this.g.renderer.domElement.toDataURL('image/jpeg', 0.85);
    this.draw = false;
    try { await fetch(`${RECEIVER}/${name}.jpg`, { method: 'POST', body: url }); return `${name}.jpg`; } catch { return undefined; }
  }

  // ------------------------------------------------------------------ areas and spots
  private async chunk(key: string): Promise<ChunkData | null> {
    if (this.chunkCache.has(key)) return this.chunkCache.get(key)!;
    const d = await fetch(`/map/chunks/${key}.json?v=${this.g.manifest.version}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    this.chunkCache.set(key, d);
    return d;
  }

  /** Footpath points beside real roads, spread over the area's chunks (seeded, so a re-run visits the same places). */
  private async pickSpots(name: string, want: number): Promise<Spot[]> {
    const { box } = AREAS[name], size = this.g.manifest.chunkSize;
    const rnd = mulberry(name.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
    const keys: string[] = (this.g.manifest.chunks as string[]).filter((k) => {
      const [cx, cz] = k.split('_').map(Number), x = (cx + 0.5) * size, z = (cz + 0.5) * size;
      return x >= box[0] && x <= box[1] && z >= box[2] && z <= box[3];
    });
    for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
    const out: Spot[] = [];
    for (const k of keys) {
      if (out.length >= want * 3) break;
      const d = await this.chunk(k);
      const roads = d?.roads.filter((r) => !r.tu && !r.b && r.w >= 6 && pavementWidth(r.w) > 0 && (MAJOR.has(r.k) || MINOR.has(r.k)) && r.p.length >= 6);
      if (!roads?.length) continue;
      const road = roads[Math.floor(rnd() * roads.length)];
      const segs = road.p.length / 2 - 1, s = Math.floor(rnd() * segs);
      const ax = road.p[s * 2], az = road.p[s * 2 + 1], bx = road.p[s * 2 + 2], bz = road.p[s * 2 + 3], len = Math.hypot(bx - ax, bz - az);
      if (len < 8) continue;
      const side = rnd() < 0.5 ? 1 : -1, off = pavementOffset(road.w) * side, t = 0.3 + rnd() * 0.4;
      out.push({ x: ax + (bx - ax) * t + (-(bz - az) / len) * off, z: az + (bz - az) * t + ((bx - ax) / len) * off, road });
    }
    return out;
  }

  private async runArea(name: string, opts: { spots?: number; seconds?: number; drive?: boolean }) {
    const g = this.g;
    this.area = name;
    this.issues = [];
    this.uncertain = [];
    this.shots = {};
    this.stats = {};
    this.spotNo = 0;
    const want = opts.spots ?? AREAS[name].spots;
    const cands = await this.pickSpots(name, want);
    const visited: Spot[] = [];
    const seen = new Set<string>();
    for (const sp of cands) {
      if (visited.length >= want) break;
      this.status = `${name} spot ${visited.length + 1}/${want}`;
      this.spotNo = visited.length;
      await g.chunks.preload(sp.x, sp.z);
      // A footpath point must be clear of buildings and carriageways, or the spot is dropped.
      if (g.chunks.insideBuilding(sp.x, sp.z, 0.4) || g.roads.onCarriageway(sp.x, sp.z, -1, 0.1)) { this.count('spotsRejected'); continue; }
      if (!(await this.place(sp.x, sp.z))) { this.unsure('teleport-snapback', 'player was not at the target after 3 tries; spot skipped'); this.count('spotsSkipped'); continue; }
      visited.push(sp);
      this.startY = this.p.y;
      this.watchCam = true;
      await this.walkLines(sp);
      await this.propProbes(sp, seen);
      this.watchCam = false;
      if (opts.drive !== false) for (const kind of ['hatch', 'scooter']) await this.driveProbe(sp, kind);
    }
    if (visited.length) await this.watchWalkers(visited[0], opts.seconds ?? 60);
    const summary: Record<string, number> = {};
    for (const i of this.issues) summary[i.kind] = (summary[i.kind] ?? 0) + 1;
    const cam = this.stats.cameraFrames ? +((this.stats.cameraInside ?? 0) / this.stats.cameraFrames * 100).toFixed(2) : null;
    const report = {
      area: name, date: this.date, spots: visited.map((s, i) => ({ i, x: +s.x.toFixed(1), z: +s.z.toFixed(1), road: s.road.n ?? s.road.k })),
      summary, cameraInsidePercent: cam, stats: this.stats, issues: this.issues, uncertain: this.uncertain, simSeconds: +this.t.toFixed(0),
    };
    this.reports.push(report);
    try { await fetch(`${RECEIVER}/${this.date}-${name}.json`, { method: 'POST', body: JSON.stringify(report, null, 1) }); } catch { /* receiver not running: the report is still in __walkBot.reports */ }
    return report;
  }

  // ------------------------------------------------------------------ placing the player
  /** Teleports to (x, z) and checks the player really is there afterwards (something snapped Opus's bot back to spawn). */
  private async place(x: number, z: number, settle = 25) {
    const g = this.g;
    for (let tries = 0; tries < 3; tries++) {
      while (g.player.knockedDown) this.step(30);
      // Health 0 sends the player to hospital (life.ts): keep the needs full (server dev command /need).
      if (this.frames - this.topped > 1800) { this.topped = this.frames; for (const n of ['health', 'hunger', 'energy', 'hygiene', 'mood']) g.hud.onChat?.(`/need ${n} 100`); }
      const y = Math.max(0.1, g.groundAt(x, z, 3));
      g.traveling = false;
      g.outdoor.set(x, y, z);
      g.player.teleport(new THREE.Vector3(x, y, z));
      this.cmd.x = this.cmd.y = 0;
      this.cmd.run = false;
      // The camera eases in from where it was; a teleport is not a camera collision, so snap it and do not count the settling frames.
      g.rig.initialized = false;
      this.settling = true;
      await this.steps(settle);
      this.settling = false;
      if (Math.hypot(this.p.x - x, this.p.z - z) < 2) return true;
      this.count('snapBacks');
    }
    return false;
  }

  /** Camera inside a footprint while the player is at ground level (up on a roof the camera may be inside the building's box legitimately). */
  private cameraCheck() {
    const c = this.g.camera.position, p = this.p;
    if (p.y > this.startY + 1.5 || c.y > this.startY + 3.5) return;
    this.count('cameraFrames');
    const inside = this.g.chunks.insideBuilding(c.x, c.z, 0);
    if (inside) this.count('cameraInside');
    if (inside && !this.camWas) this.pendingCam = { x: c.x, z: c.z, y: c.y, d: `player at ${p.x.toFixed(1)},${p.z.toFixed(1)}` };
    this.camWas = inside;
  }
  private pendingCam: { x: number; z: number; y: number; d: string } | null = null;
  private async flushCam() {
    const c = this.pendingCam;
    this.pendingCam = null;
    if (c) await this.issue('camera-inside', c.x, c.z, c.y, c.d);
  }

  // ------------------------------------------------------------------ 1. walk lines
  private async walkLines(sp: Spot) {
    for (let k = 0; k < 8; k++) {
      if (!(await this.place(sp.x, sp.z, 15))) { this.unsure('teleport-snapback', 'between walk lines'); continue; }
      this.count('walkLines');
      await this.walkDir(k * Math.PI / 4, 25);
    }
  }

  private async walkDir(yaw: number, maxDist: number) {
    const g = this.g, start = this.p.clone(), dx = Math.sin(yaw), dz = Math.cos(yaw);
    this.cmd.x = 0; this.cmd.y = 1; this.cmd.run = true;
    g.rig.yaw = yaw;
    let last = start.clone(), lastT = this.t;
    const prev = start.clone();
    for (let n = 0; n < 60 * 14; n++) {
      this.step();
      if (n % 30 === 0) await yieldUI();
      if (this.pendingCam) await this.flushCam();
      const p = this.p;
      if (Math.hypot(p.x - prev.x, p.z - prev.z) > 5) { this.unsure('player-jumped', 'moved over 5 m in one frame (hospital or another teleport); walk line dropped'); break; }
      prev.copy(p);
      if (g.chunks.insideBuilding(p.x, p.z, 0)) {
        if (p.y - this.startY > 1.5) this.unsure('inside-footprint-elevated', `player ${(p.y - this.startY).toFixed(1)} m above the spot: roof, gallery or balcony?`);
        else await this.issue('through-building', p.x, p.z, p.y, `walking yaw ${(yaw * 180 / Math.PI).toFixed(0)}`);
        break;
      }
      if (p.y < this.startY - 1 && g.groundAt(p.x, p.z, this.startY + 3) > p.y + 1) { await this.issue('fell', p.x, p.z, p.y, 'surface above the feet'); break; }
      if (Math.hypot(p.x - start.x, p.z - start.z) >= maxDist) break;
      if (this.t - lastT >= 3) {
        if (Math.hypot(p.x - last.x, p.z - last.z) < 0.5) { await this.stuckCheck(p, dx, dz); break; }
        last = p.clone();
        lastT = this.t;
      }
    }
    this.cmd.y = 0;
    this.cmd.run = false;
  }

  /** No progress for 3 s: a wall, a building or someone ahead is fine; open ground ahead is not. */
  private async stuckCheck(p: THREE.Vector3, dx: number, dz: number) {
    const g = this.g, hit = (y: number) => g.physics.castRay(p.x, p.y + y, p.z, dx, 0, dz, 1.2, g.player.collider) < 1.2;
    if (hit(0.2) || hit(0.9)) return this.count('blockedByWall');
    if (g.chunks.insideBuilding(p.x + dx, p.z + dz, 0.3)) return this.count('blockedByBuilding');
    for (const o of g.crowd.peds ?? []) if (Math.hypot(o.x - (p.x + dx), o.z - (p.z + dz)) < 1.3) return this.unsure('stuck-walker-ahead', 'a walker stands within 1.3 m ahead');
    await this.issue('stuck', p.x, p.z, p.y, 'no progress for 3 s, nothing hit by a 1.2 m ray, no footprint or walker ahead');
  }

  // ------------------------------------------------------------------ 2. prop probe
  private propsNear(x: number, z: number, R: number): Prop[] {
    const g = this.g, out: Prop[] = [], m = new THREE.Matrix4(), v = new THREE.Vector3();
    for (const [key, c] of g.chunks.loaded as Map<string, any>) {
      const [cx, cz] = key.split('_').map(Number), s = g.chunks.size;
      if (Math.abs((cx + 0.5) * s - x) > R + s / 2 || Math.abs((cz + 0.5) * s - z) > R + s / 2) continue;
      for (const o of (c.group.userData.detail?.children ?? []) as any[]) {
        const kind = o.geometry === this.treeGeo ? 'tree' : o.geometry === this.lampGeo ? 'lamp' : null;
        if (!o.isInstancedMesh || !kind) continue;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          v.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld);
          if (Math.hypot(v.x - x, v.z - z) <= R) out.push({ kind, x: v.x, z: v.z, r: kind === 'tree' ? 0.25 : 0.1 });
        }
      }
      // Compound walls: builders.ts has to set group.userData.compoundWalls (see the hook in the report).
      for (const w of (c.group.userData.compoundWalls ?? []) as any[]) {
        const mx = (w.ax + w.bx) / 2, mz = (w.az + w.bz) / 2;
        if (Math.hypot(mx - x, mz - z) <= R) out.push({ kind: 'wall', x: mx, z: mz, r: 0.1, w });
      }
    }
    for (const cell of footObstacles.values()) for (const o of cell) if (Math.hypot(o.x - x, o.z - z) <= R) out.push({ kind: 'clutter', x: o.x, z: o.z, r: o.r });
    return out;
  }

  private async propProbes(sp: Spot, seen: Set<string>) {
    const props = this.propsNear(sp.x, sp.z, 40);
    for (const kind of ['tree', 'lamp', 'clutter', 'wall'] as const) {
      const list = props.filter((q) => q.kind === kind && !seen.has(`${q.x.toFixed(1)},${q.z.toFixed(1)}`)).sort((a, b) => Math.hypot(a.x - sp.x, a.z - sp.z) - Math.hypot(b.x - sp.x, b.z - sp.z));
      if (!list.length) { this.count(`noProp_${kind}`); continue; }
      for (const q of list.slice(0, 4)) {
        seen.add(`${q.x.toFixed(1)},${q.z.toFixed(1)}`);
        if (await this.probeProp(sp, q)) break;
      }
    }
  }

  /** Walks straight at a prop from 5 m out. Returns false when no clear start was found (the next prop is tried). */
  private async probeProp(sp: Spot, q: Prop) {
    const g = this.g;
    const base = Math.atan2(sp.x - q.x, sp.z - q.z);
    let sx = 0, sz = 0, ok = false;
    for (let k = 0; k < 8 && !ok; k++) {
      const a = base + k * Math.PI / 4;
      sx = q.x + Math.sin(a) * 4.5; sz = q.z + Math.cos(a) * 4.5;
      if (q.w && (sx - q.x) * q.w.nx + (sz - q.z) * q.w.nz < 0) continue; // walls: approach from the outside
      if (g.chunks.insideBuilding(sx, sz, 0.5) || g.roads.onCarriageway(sx, sz, -1, 0.3)) continue;
      const d = Math.hypot(q.x - sx, q.z - sz), ux = (q.x - sx) / d, uz = (q.z - sz) / d;
      ok = g.physics.castRay(sx, 0.5, sz, ux, 0, uz, d - 0.4) >= d - 0.4;
    }
    if (!ok) { this.count(`unreachable_${q.kind}`); return false; }
    if (!(await this.place(sx, sz, 20))) { this.unsure('teleport-snapback', `before ${q.kind} probe`); return true; }
    this.count(`probe_${q.kind}`);
    const w = q.w, wl = w ? Math.hypot(w.bx - w.ax, w.bz - w.az) : 0;
    this.cmd.y = 1; this.cmd.x = 0; this.cmd.run = false;
    let last = this.p.clone(), lastT = this.t, result = 'timeout';
    for (let n = 0; n < 60 * 8; n++) {
      const p = this.p;
      g.rig.yaw = Math.atan2(q.x - p.x, q.z - p.z);
      this.step();
      if (n % 30 === 0) await yieldUI();
      if (this.pendingCam) await this.flushCam();
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (w) {
        // through a wall: the player's side of the line flipped while along its length
        const s = (p.x - q.x) * w.nx + (p.z - q.z) * w.nz, along = (p.x - q.x) * -w.nz + (p.z - q.z) * w.nx;
        if (s < -0.05 && Math.abs(along) < wl / 2) { await this.issue('through-prop', p.x, p.z, p.y, 'wall'); result = 'through'; break; }
      } else if (d <= PROP_HIT) { await this.issue('through-prop', p.x, p.z, p.y, q.kind); result = 'through'; break; }
      if (this.t - lastT >= 1) {
        if (Math.hypot(p.x - last.x, p.z - last.z) < 0.15) { result = 'solid'; break; }
        last = p.clone(); lastT = this.t;
      }
    }
    this.cmd.y = 0;
    this.count(`${result}_${q.kind}`);
    return true;
  }

  // ------------------------------------------------------------------ 3. drive lines
  /** The road ahead from the spot, then a side street at the first junction 20+ m on (or a plain 90 degree turn when there is none). */
  private async drivePath(sp: Spot): Promise<number[] | null> {
    const g = this.g, P = sp.road.p;
    let best = 0, bd = 1e9;
    for (let i = 0; i < P.length / 2 - 1; i++) {
      const d = Math.hypot((P[i * 2] + P[i * 2 + 2]) / 2 - sp.x, (P[i * 2 + 1] + P[i * 2 + 3]) / 2 - sp.z);
      if (d < bd) { bd = d; best = i; }
    }
    const fwd = best < P.length / 4;
    const pts: number[] = [];
    if (fwd) for (let i = best; i < P.length / 2; i++) pts.push(P[i * 2], P[i * 2 + 1]);
    else for (let i = best + 1; i >= 0; i--) pts.push(P[i * 2], P[i * 2 + 1]);
    let along = 0, cut = -1;
    for (let i = 2; i < pts.length; i += 2) {
      along += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      if (along >= 60 && cut < 0) cut = i;
    }
    if (along < 30) return null;
    // Side streets: any other road with a vertex within 8 m of one of ours, 20+ m along
    const key = g.chunks.keyAt(pts[0], pts[1]).split('_').map(Number);
    const others: RoadData[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) others.push(...((await this.chunk(`${key[0] + dx}_${key[1] + dz}`))?.roads ?? []).filter((r) => r !== sp.road && !r.tu && !r.b && r.w >= 4 && (MAJOR.has(r.k) || MINOR.has(r.k))));
    let acc = 0;
    for (let i = 2; i < pts.length; i += 2) {
      acc += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      if (acc < 20) continue;
      for (const r of others) for (let j = 0; j < r.p.length; j += 2) {
        if (Math.hypot(r.p[j] - pts[i], r.p[j + 1] - pts[i + 1]) > 8) continue; // roads are cut back at junction patches, so no shared vertex
        const a = Math.atan2(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
        for (const dir of [1, -1]) {
          const nj = j + dir * 2;
          if (nj < 0 || nj >= r.p.length) continue;
          if (Math.abs(wrap(Math.atan2(r.p[nj] - r.p[j], r.p[nj + 1] - r.p[j + 1]) - a)) < 0.7) continue; // want a real turn
          const out = pts.slice(0, i + 2);
          let sum = 0;
          for (let k = nj; k >= 0 && k < r.p.length && sum < 40; k += dir * 2) {
            sum += Math.hypot(r.p[k] - out[out.length - 2], r.p[k + 1] - out[out.length - 1]);
            out.push(r.p[k], r.p[k + 1]);
          }
          this.count('driveSideStreet');
          return out;
        }
      }
    }
    // No junction: turn 90 degrees to the left at 60 m and go on for 30 m.
    const e = cut < 0 ? pts.length - 2 : cut, a = Math.atan2(pts[e] - pts[e - 2], pts[e + 1] - pts[e - 1]) - Math.PI / 2;
    this.count('driveNoJunction');
    return [...pts.slice(0, e + 2), pts[e] + Math.sin(a) * 30, pts[e + 1] + Math.cos(a) * 30];
  }

  private async driveProbe(sp: Spot, kind: 'hatch' | 'scooter' | string) {
    const g = this.g, tr = g.transport;
    const path = await this.drivePath(sp);
    if (!path) { this.unsure('drive-skipped', 'road shorter than 30 m'); return; }
    await this.place(sp.x, sp.z, 5);
    const id = 'walkbot_' + kind, x0 = path[0], z0 = path[1], yaw0 = Math.atan2(path[2] - path[0], path[3] - path[1]);
    // Keep left of the centreline, like the ride-hail driver (Transport.moveAlong): every point moves 1.6 m sideways.
    const aimPts: number[] = [];
    for (let i = 0; i < path.length; i += 2) {
      const j = Math.min(i, path.length - 4), tx = path[j + 2] - path[j], tz = path[j + 3] - path[j + 1], l = Math.hypot(tx, tz) || 1;
      aimPts.push(path[i] + tz / l * 1.6, path[i + 1] - tx / l * 1.6);
    }
    const ox = aimPts[0] - x0, oz = aimPts[1] - z0;
    g.state.save.vehicles.push({ id, kind, color: 0xcc2222, fuel: 20, x: x0 + ox, z: z0 + oz, yaw: yaw0 });
    tr.syncParked();
    tr.startDriving(id);
    this.count(`drive_${kind}`);
    const props = this.propsNear(x0, z0, 140).filter((q) => q.kind !== 'wall');
    const walls = this.propsNear(x0, z0, 140).filter((q) => q.kind === 'wall');
    let seg = 0, lastT = this.t, lastPos = new THREE.Vector3(x0, 0, z0), found = new Set<string>();
    this.cmd.y = 1; this.cmd.run = false;
    for (let n = 0; n < 60 * 30; n++) {
      const d = tr.driving, box = tr.drivingBox;
      if (!d || !box) break;
      // pure pursuit: aim at the path point ~ lookahead ahead of the nearest segment
      const L = Math.max(5, Math.abs(d.speed) * 0.8);
      while (seg < path.length / 2 - 2 && Math.hypot(aimPts[seg * 2 + 2] - box.x, aimPts[seg * 2 + 3] - box.z) < L) seg++;
      const aim = Math.atan2(aimPts[seg * 2 + 2] - box.x, aimPts[seg * 2 + 3] - box.z);
      this.cmd.x = -Math.max(-1, Math.min(1, wrap(aim - d.yaw) * 1.5));
      this.step();
      if (n % 30 === 0) await yieldUI();
      const b = tr.drivingBox;
      if (!b) break;
      const f = [Math.sin(b.yaw), Math.cos(b.yaw)], r = [Math.cos(b.yaw), -Math.sin(b.yaw)];
      for (const [a, c] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const cx = b.x + f[0] * a * b.len / 2 + r[0] * c * b.wid / 2, cz = b.z + f[1] * a * b.len / 2 + r[1] * c * b.wid / 2;
        if (g.chunks.insideBuilding(cx, cz, 0) && !found.has('b')) { found.add('b'); await this.issue('car-through-building', cx, cz, 0, `${kind} at ${b.speed.toFixed(1)} m/s, corner ${a},${c}`); }
      }
      for (const q of props) {
        const lx = (q.x - b.x) * r[0] + (q.z - b.z) * r[1], lz = (q.x - b.x) * f[0] + (q.z - b.z) * f[1];
        if (Math.abs(lx) < b.wid / 2 && Math.abs(lz) < b.len / 2 && !found.has(q.kind + q.x)) { found.add(q.kind + q.x); await this.issue('car-through-prop', q.x, q.z, 0, `${kind} through ${q.kind} at ${b.speed.toFixed(1)} m/s`); }
      }
      for (const q of walls) {
        const w = q.w!, len = Math.hypot(w.bx - w.ax, w.bz - w.az);
        for (let s = 0; s <= len; s += 0.5) {
          const wx = w.ax + (w.bx - w.ax) * s / len, wz = w.az + (w.bz - w.az) * s / len;
          const lx = (wx - b.x) * r[0] + (wz - b.z) * r[1], lz = (wx - b.x) * f[0] + (wz - b.z) * f[1];
          if (Math.abs(lx) < b.wid / 2 && Math.abs(lz) < b.len / 2 && !found.has('w' + w.ax)) { found.add('w' + w.ax); await this.issue('car-through-building', wx, wz, 0, `${kind} through compound wall at ${b.speed.toFixed(1)} m/s`); break; }
        }
      }
      if (this.t - lastT >= 3) {
        if (Math.hypot(b.x - lastPos.x, b.z - lastPos.z) < 1) break; // crashed and stopped: fine
        lastPos.set(b.x, 0, b.z); lastT = this.t;
      }
      if (seg >= path.length / 2 - 2 && Math.hypot(aimPts[aimPts.length - 2] - b.x, aimPts[aimPts.length - 1] - b.z) < 4) break;
    }
    this.cmd.y = 0; this.cmd.x = 0;
    if (tr.driving) tr.stopDriving();
    g.state.save.vehicles = g.state.save.vehicles.filter((v: any) => v.id !== id);
    tr.syncParked();
    this.step(10);
  }

  // ------------------------------------------------------------------ 5. walkers
  private async watchWalkers(sp: Spot, seconds: number) {
    const g = this.g;
    if (!(await this.place(sp.x, sp.z, 30))) return this.unsure('teleport-snapback', 'before the walker watch');
    this.startY = this.p.y;
    this.status = `${this.area} walkers`;
    const props = this.propsNear(sp.x, sp.z, 200).filter((q) => q.kind !== 'wall');
    const inB = new Set<number>(), nearProp = new Set<string>();
    let samples = 0;
    for (let s = 0; s < seconds * 2; s++) {
      await this.steps(30);
      for (const o of (g.crowd.peds ?? []) as any[]) {
        if (!o.alive || o.down) continue;
        samples++;
        if (o.y > this.startY + 1.5) continue; // up on a bridge or platform
        if (!inB.has(o.id) && g.chunks.insideBuilding(o.x, o.z, 0)) { inB.add(o.id); await this.issue('walker-inside-building', o.x, o.z, o.y, 'walker footprint test, margin 0'); }
        for (const q of props) {
          if (Math.hypot(q.x - o.x, q.z - o.z) < PROP_HIT && !nearProp.has(`${o.id}${q.kind}${q.x}`)) { nearProp.add(`${o.id}${q.kind}${q.x}`); await this.issue('walker-through-prop', o.x, o.z, o.y, q.kind); }
        }
      }
    }
    this.count('walkerSamples', samples);
  }
}

/** main.ts, dev only: window.__walkBot. */
export function installWalkBot(game: unknown) {
  (window as unknown as { __walkBot: WalkBot }).__walkBot = new WalkBot(game);
}
