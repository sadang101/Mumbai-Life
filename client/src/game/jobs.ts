import * as THREE from 'three';
import { ITEMS, type ZappyOrder } from '@ml/shared';
import { Modal } from '../ui/Panels.ts';
import type { Interactions } from './Interactions.ts';
import type { PlacesData, ShopPlace } from './PlacesData.ts';
import type { PlayerState } from './PlayerState.ts';

const FOOD_KINDS = new Set(['restaurant', 'udupi', 'irani_cafe', 'vada_pav_stall', 'chaat_stall', 'fatima_stall']);

export interface Waypoint {
  pos: THREE.Vector3;
  label: string;
}

/** Zappy Eats delivery partner: pick up at a real restaurant, drop off across the neighbourhood. */
export class DeliveryJob {
  online = false;
  private order: { pickup: ShopPlace; drop: { x: number; z: number; name: string }; picked: boolean; started: number; distance: number; due: number; zid?: number } | null = null;
  /** Orders your partner placed with Zappy Eats while you are on shift (the server assigns them to you). */
  private partnerJobs: ZappyOrder[] = [];
  private rand = Math.random;

  constructor(private state: PlayerState, private places: PlacesData, private inter: Interactions, private player: () => THREE.Vector3, private toast: (t: string) => void) {}

  toggle() {
    this.online = !this.online;
    this.state.act({ k: 'zappy_shift', on: this.online }, true);
    if (this.online) this.newOrder();
    else this.clear();
    this.toast(this.online ? 'You are online on Zappy Eats. New order assigned!' : 'You are offline.');
  }

  status() {
    if (!this.online) return 'Go online to receive orders.';
    if (!this.order) return 'Looking for orders nearby…';
    return this.order.picked ? `Deliver to ${this.order.drop.name}` : `Pick up from ${this.order.pickup.name}`;
  }

  /** The server's list of partner orders assigned to us (♥); the first unfinished one becomes our next job. */
  setPartnerJobs(jobs: ZappyOrder[]) {
    this.partnerJobs = jobs;
    if (!this.online) return;
    const cur = this.order;
    if (cur?.zid != null && !jobs.some((j) => j.id === cur.zid)) {
      this.clear();
      this.newOrder();
    } else if (jobs.length && (!cur || (!cur.picked && cur.zid == null))) {
      this.newOrder();
      this.toast(`♥ ${this.partnerName()} ordered food. Pick it up!`);
    }
  }

  private partnerName() {
    return this.state.save.id === 'sarang' ? 'Anna' : 'Sarang';
  }

  private startPartnerJob(j: ZappyOrder) {
    const distance = Math.hypot(j.x - j.sx, j.z - j.sz);
    const pickup: ShopPlace = { id: j.shop, kind: 'restaurant', name: j.shopName, x: j.sx, z: j.sz };
    this.order = {
      pickup, drop: { x: j.x, z: j.z, name: `♥ ${j.label}` }, picked: j.picked, started: performance.now(), distance, due: (distance / 3.2) * 1.6 + 60, zid: j.id,
    };
    if (j.picked) return this.setDrop();
    this.inter.set({
      id: 'delivery_pickup',
      pos: new THREE.Vector3(j.sx, 0, j.sz),
      radius: 6,
      // Above the shop's own prompts ("Eat in", the shop menu) at the same spot: the order comes first.
      priority: 6,
      label: () => (this.order && !this.order.picked ? `Pick up ♥ order (${j.shopName})` : null),
      act: async () => {
        if (!this.order) return;
        const r = await this.state.act({ k: 'zappy_pickup', id: j.id });
        if (!r.ok || !this.order) return;
        this.order.picked = true;
        this.order.started = performance.now();
        this.inter.remove('delivery_pickup');
        this.setDrop();
      },
    });
  }

  private clear() {
    this.order = null;
    this.inter.remove('delivery_pickup');
    this.inter.remove('delivery_drop');
  }

  private newOrder() {
    this.clear();
    const pj = this.partnerJobs.find((j) => j.rider === this.state.save.id);
    if (pj) return this.startPartnerJob(pj);
    const p = this.player();
    const near = this.places.shops.filter((s) => FOOD_KINDS.has(s.kind) && Math.hypot(s.x - p.x, s.z - p.z) < 650 && Math.hypot(s.x - p.x, s.z - p.z) > 60);
    if (!near.length) {
      this.toast('No restaurants near you. Move closer to a busy area (try near a station).');
      this.online = false;
      this.state.act({ k: 'zappy_shift', on: false }, true);
      return;
    }
    const pickup = near[Math.floor(this.rand() * near.length)];
    const drops = [...this.places.atms, ...this.places.shops].filter((d) => {
      const dist = Math.hypot(d.x - pickup.x, d.z - pickup.z);
      return dist > 200 && dist < 900;
    });
    if (!drops.length) return;
    const d = drops[Math.floor(this.rand() * drops.length)];
    const distance = Math.hypot(d.x - pickup.x, d.z - pickup.z);
    const BUILDINGS = ['Sai Krupa CHS', 'Om Shanti Apartments', 'Gokul Niwas', 'Paradise Tower', 'Laxmi Sadan', 'Shiv Shakti CHS', 'Sea View', 'Silver Oak', 'Jai Bharat Society', 'Mehta Mansion'];
    this.order = {
      pickup,
      drop: { x: d.x, z: d.z, name: `${BUILDINGS[Math.floor(this.rand() * BUILDINGS.length)]}, flat ${100 + Math.floor(this.rand() * 900)}` },
      picked: false,
      started: performance.now(),
      distance,
      due: (distance / 3.2) * 1.6 + 40,
    };
    this.inter.set({
      id: 'delivery_pickup',
      pos: new THREE.Vector3(pickup.x, 0, pickup.z),
      radius: 6,
      // Above the shop's own prompts ("Eat in", the shop menu) at the same spot: the order comes first.
      priority: 6,
      label: () => (this.order && !this.order.picked ? `Pick up Zappy order (${pickup.name})` : null),
      act: () => {
        if (!this.order) return;
        this.order.picked = true;
        this.order.started = performance.now();
        this.inter.remove('delivery_pickup');
        this.toast(`Order picked up. Deliver to ${this.order.drop.name}.`);
        this.setDrop();
      },
    });
  }

  private setDrop() {
    const o = this.order!;
    this.inter.set({
      id: 'delivery_drop',
      pos: new THREE.Vector3(o.drop.x, 0, o.drop.z),
      radius: 6,
      // Above the shop's own prompts ("Eat in", the shop menu) at the same spot: the order comes first.
      priority: 6,
      label: () => (this.order?.picked ? 'Hand over the order' : null),
      act: async () => {
        if (o.zid != null) {
          const r = await this.state.act({ k: 'zappy_handover', id: o.zid });
          if (r.ok) {
            this.partnerJobs = this.partnerJobs.filter((j) => j.id !== o.zid);
            this.newOrder();
          }
          return;
        }
        const secs = (performance.now() - o.started) / 1000;
        const quality = secs <= o.due ? 1 : Math.max(0.2, 1 - (secs - o.due) / o.due);
        const r = await this.state.act({ k: 'task', job: 'delivery', quality, distance: o.distance });
        if (r.ok) this.toast(quality >= 0.95 ? 'Delivered on time! ⭐⭐⭐⭐⭐' : 'Delivered, but late. ⭐⭐⭐');
        this.newOrder();
      },
    });
  }

  /** Current target for the tracker and markers. */
  waypoint(): (Waypoint & { timer: string }) | null {
    if (!this.online || !this.order) return null;
    const o = this.order;
    const left = o.picked ? Math.max(0, o.due - (performance.now() - o.started) / 1000) : null;
    const timer = left == null ? '' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')} left`;
    return o.picked
      ? { pos: new THREE.Vector3(o.drop.x, 0, o.drop.z), label: `Deliver to ${o.drop.name}`, timer }
      : { pos: new THREE.Vector3(o.pickup.x, 0, o.pickup.z), label: `Pick up order at ${o.pickup.name}`, timer };
  }
}

// ------------------------------------------------------------------ Fatima's stall
const STALL_MENU = ['cutting_chai', 'vada_pav', 'kheema_pav', 'bun_maska'];
const CUSTOMERS = ['Office uncle', 'College girl', 'Taxi driver', 'Dabbawala', 'Aunty with bags', 'Software guy', 'Constable', 'Fisherwoman', 'Old man with newspaper', 'Tourist'];

/** Serving mini-game for the evening rush. Each correct order is a task (tips); speed earns more. */
export function openStallGame(ui: HTMLElement, state: PlayerState, endShift: () => void) {
  const m = new Modal(ui, "Fatima Aunty's stall", 'Evening rush · serve orders fast and right');
  m.body.innerHTML = `
    <div class="stall"><div class="queue"></div>
    <div class="tray"><small>On the tray</small><div class="items"></div></div>
    <div class="menu"></div>
    <div class="actions"><button class="ghost clear">Clear tray</button><button class="buy serve">Serve ▶</button></div>
    <p class="tip">Click items to build the order of the customer at the front, then Serve. Patience runs out!</p>
    <button class="ghost end">End shift</button></div>`;
  const queueEl = m.body.querySelector<HTMLElement>('.queue')!;
  const trayEl = m.body.querySelector<HTMLElement>('.tray .items')!;
  const menuEl = m.body.querySelector<HTMLElement>('.menu')!;
  let tray: string[] = [];
  const queue: { who: string; order: string[]; patience: number; max: number }[] = [];
  const spawn = () => {
    const n = 1 + Math.floor(Math.random() * 3);
    const order = Array.from({ length: n }, () => STALL_MENU[Math.floor(Math.random() * STALL_MENU.length)]).sort();
    const max = 14 + Math.random() * 8;
    queue.push({ who: CUSTOMERS[Math.floor(Math.random() * CUSTOMERS.length)], order, patience: max, max });
  };
  for (const id of STALL_MENU) {
    const b = document.createElement('button');
    b.className = 'opt big';
    b.innerHTML = `<span>${ITEMS[id].icon}</span>${ITEMS[id].name}`;
    b.onclick = () => { tray.push(id); render(); };
    menuEl.appendChild(b);
  }
  const render = () => {
    queueEl.innerHTML = '';
    queue.slice(0, 4).forEach((c, i) => {
      const d = document.createElement('div');
      d.className = `cust ${i === 0 ? 'front' : ''}`;
      d.innerHTML = `<b></b><span>${c.order.map((o) => ITEMS[o].icon).join(' ')}</span><i style="width:${(c.patience / c.max) * 100}%"></i>`;
      d.querySelector('b')!.textContent = c.who;
      queueEl.appendChild(d);
    });
    if (!queue.length) queueEl.innerHTML = '<p class="tip">Quiet for a moment…</p>';
    trayEl.textContent = tray.length ? tray.map((t) => ITEMS[t].icon).join(' ') : '—';
  };
  m.body.querySelector<HTMLButtonElement>('.clear')!.onclick = () => { tray = []; render(); };
  m.body.querySelector<HTMLButtonElement>('.serve')!.onclick = async () => {
    const c = queue[0];
    if (!c) return;
    const ok = tray.slice().sort().join() === c.order.join();
    tray = [];
    if (ok) {
      queue.shift();
      const quality = c.patience / c.max;
      await state.act({ k: 'task', job: 'stall_helper', quality }, true);
    } else {
      c.patience -= 4;
    }
    render();
  };
  m.body.querySelector<HTMLButtonElement>('.end')!.onclick = () => { m.close(); endShift(); };
  spawn();
  spawn();
  render();
  let last = performance.now(), spawnIn = 4;
  const timer = window.setInterval(() => {
    const now = performance.now(), dt = (now - last) / 1000;
    last = now;
    for (const c of queue) c.patience -= dt;
    while (queue.length && queue[0].patience <= 0) queue.shift();
    spawnIn -= dt;
    if (spawnIn <= 0 && queue.length < 6) { spawn(); spawnIn = 3 + Math.random() * 5; }
    render();
  }, 250);
  const prev = m.onClose;
  m.onClose = () => { clearInterval(timer); prev?.(); };
  return m;
}

// ------------------------------------------------------------------ Office data entry
export function openOfficeGame(ui: HTMLElement, state: PlayerState, endShift: () => void) {
  const m = new Modal(ui, 'Kamala Mills Logistics', 'Data entry · type each consignment code exactly');
  m.body.innerHTML = `<div class="office"><div class="file"><small>Consignment file</small><b class="code"></b><span class="from"></span></div>
    <input class="type" placeholder="Type the code and press Enter" autocomplete="off" />
    <p class="tip result"></p><button class="ghost end">Clock out</button></div>`;
  const codeEl = m.body.querySelector<HTMLElement>('.code')!;
  const fromEl = m.body.querySelector<HTMLElement>('.from')!;
  const input = m.body.querySelector<HTMLInputElement>('.type')!;
  const result = m.body.querySelector<HTMLElement>('.result')!;
  const CITIES = ['Bhiwandi', 'Pune', 'Nashik', 'Surat', 'Vapi', 'Thane', 'Panvel', 'Nagpur'];
  let code = '';
  let started = performance.now();
  const next = () => {
    const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    code = `${L[Math.floor(Math.random() * 24)]}${L[Math.floor(Math.random() * 24)]}${L[Math.floor(Math.random() * 24)]}-${1000 + Math.floor(Math.random() * 9000)}`;
    codeEl.textContent = code;
    fromEl.textContent = `${CITIES[Math.floor(Math.random() * CITIES.length)]} → Lower Parel · ${1 + Math.floor(Math.random() * 40)} cartons`;
    input.value = '';
    started = performance.now();
  };
  input.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter') return;
    if (input.value.trim().toUpperCase() === code) {
      const secs = (performance.now() - started) / 1000;
      const r = await state.act({ k: 'task', job: 'office_clerk', quality: secs < 6 ? 1 : 0.6 }, true);
      result.textContent = r.ok ? '✓ Filed.' : r.msg ?? '';
      next();
    } else {
      result.textContent = '✗ Typo! Check the code.';
    }
  });
  m.body.querySelector<HTMLButtonElement>('.end')!.onclick = () => { m.close(); endShift(); };
  next();
  setTimeout(() => input.focus(), 50);
  return m;
}
