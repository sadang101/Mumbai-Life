import * as THREE from 'three';
import { ITEMS, TIP_RATES, ZAPPY_KINDS, ZAPPY_RADIUS, hoodOf, shopMenu, zappyQuote, type ZappyOrder } from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Connection } from '../net/Connection.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import { kindLabel } from '../ui/Panels.ts';
import type { Phone } from '../ui/Phone.ts';
import { buildVehicle } from '../world/vehicleModels.ts';
import type { Interactions } from './Interactions.ts';
import type { ShopPlace } from './PlacesData.ts';
import type { PlayerState } from './PlayerState.ts';

export interface ZappyHost {
  conn: Connection;
  state: PlayerState;
  phone: Phone;
  scene: THREE.Scene;
  lib: AvatarLibrary;
  inter: Interactions;
  partnerName: string;
  shops(): ShopPlace[];
  localPlayer(): LocalPlayer;
  groundAt(x: number, z: number, fromY?: number): number;
  /** The flat set as home, or the chawl gate. */
  home(): THREE.Vector3 | null;
  gameMinutes(): number;
  toast(text: string): void;
}

const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const KINDS = new Set<string>(ZAPPY_KINDS);

interface Rider {
  group: THREE.Group;
  man?: AnimatedCharacter;
  leaving: number;
}

/**
 * Zappy Eats on the phone (PHASE5.md 5A): browse the restaurants within 3 km, order to where you stand or to
 * home, follow the order, and meet the rider when they arrive. If your partner is riding for Zappy, the server
 * hands the order to them (♥). Prices, fees, timing and delivery are decided by the server (E9).
 */
export class Zappy {
  /** Partner orders assigned to us while we ride; Game forwards them to the delivery job. */
  onJobs: (jobs: ZappyOrder[]) => void = () => {};
  jobs: ZappyOrder[] = [];
  private riders = new Map<number, Rider>();
  private loading = new Set<number>();

  constructor(private host: ZappyHost) {
    host.conn.on('zappy', (m) => {
      this.jobs = m.jobs;
      this.onJobs(m.jobs);
    });
    host.phone.register('food', (body) => this.app(body));
    host.state.onChange(() => {
      host.phone.setBadge('food', this.mine().length);
      this.syncRiders();
    });
  }

  private mine(): ZappyOrder[] {
    return this.host.state.save.orders ?? [];
  }

  // ----------------------------------------------------------------------------- the app
  private app(body: HTMLElement) {
    type View = 'list' | 'menu' | 'orders';
    let view: View = this.mine().length ? 'orders' : 'list';
    let shop: ShopPlace | null = null;
    let search = '';
    let cart: Record<string, number> = {};
    let dest: 'here' | 'home' = 'here';
    let tip = 0;
    let from: 'pay' | 'joint' = 'pay';
    let busy = false;

    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    const btn = (label: string, cls: string, fn: () => void) => {
      const b = el('button', cls, label);
      b.onclick = fn;
      return b;
    };
    const hour = () => Math.floor((this.host.gameMinutes() / 60) % 24);
    const open = (s: ShopPlace) => !s.hours || (hour() >= s.hours[0] && hour() < s.hours[1]);
    const distTo = (x: number, z: number) => {
      const p = this.host.localPlayer().position;
      return Math.hypot(x - p.x, z - p.z);
    };

    const render = () => {
      body.innerHTML = '';
      const tabs = el('div', 'field-row');
      tabs.append(
        btn('Order', view === 'orders' ? 'ghost' : 'buy', () => { view = 'list'; render(); }),
        btn(`My orders${this.mine().length ? ` (${this.mine().length})` : ''}`, view === 'orders' ? 'buy' : 'ghost', () => { view = 'orders'; render(); }),
      );
      body.appendChild(tabs);
      if (view === 'orders') return this.ordersView(body);
      if (view === 'menu' && shop) return menuView(shop);
      listView();
    };

    const listView = () => {
      const q = el('input');
      q.placeholder = 'Search restaurants or dishes';
      q.value = search;
      q.style.cssText = 'width:100%;margin:8px 0;padding:8px;border-radius:9px';
      const listEl = el('div');
      body.append(q, el('p', 'tip', 'Restaurants within 3 km of you. Delivery ₹30 + distance, 5% platform fee. Your partner may bring it if they are riding for Zappy ♥'), listEl);
      const draw = () => {
        listEl.innerHTML = '';
        const near = this.host.shops()
          .filter((s) => KINDS.has(s.kind) && distTo(s.x, s.z) <= ZAPPY_RADIUS)
          .filter((s) => !search || s.name.toLowerCase().includes(search.toLowerCase()) || this.menuOf(s).some((m) => ITEMS[m.item]?.name.toLowerCase().includes(search.toLowerCase())))
          .sort((a, b) => distTo(a.x, a.z) - distTo(b.x, b.z))
          .slice(0, 40);
        if (!near.length) listEl.appendChild(el('p', 'tip', 'No restaurants on Zappy within 3 km. Walk towards a busier area.'));
        for (const s of near) {
          const c = el('div', 'card');
          const d = distTo(s.x, s.z);
          const isOpen = open(s);
          c.innerHTML = `<small></small><h4></h4>`;
          c.querySelector('small')!.textContent = `${kindLabel(s.kind)} · ${d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1) + ' km'}${isOpen ? '' : ' · closed'}`;
          c.querySelector('h4')!.textContent = s.name;
          const row = el('div', 'field-row');
          const b = btn(isOpen ? 'Menu' : 'Closed', isOpen ? 'buy' : 'ghost', () => {
            if (!isOpen) return;
            shop = s;
            cart = {};
            view = 'menu';
            render();
          });
          b.disabled = !isOpen;
          row.appendChild(b);
          c.appendChild(row);
          listEl.appendChild(c);
        }
      };
      q.oninput = () => {
        search = q.value;
        draw();
      };
      draw();
    };

    const menuView = (s: ShopPlace) => {
      const home = this.host.home();
      const head = el('div', 'card');
      head.innerHTML = `<small></small><h4></h4>`;
      head.querySelector('small')!.textContent = kindLabel(s.kind);
      head.querySelector('h4')!.textContent = s.name;
      head.appendChild(btn('‹ Restaurants', 'ghost', () => { view = 'list'; render(); }));
      body.appendChild(head);
      const quote = el('div', 'card');
      const place = el('button', 'buy', 'Place order');
      const rows = this.menuOf(s).map((m) => {
        const row = el('div', 'field-row');
        const name = el('span', '', `${ITEMS[m.item]?.icon ?? ''} ${ITEMS[m.item]?.name ?? m.item}`);
        name.style.flex = '1';
        const price = el('b', '', rs(m.price));
        const n = el('span', '', '0');
        n.style.cssText = 'min-width:22px;text-align:center';
        const upd = () => {
          n.textContent = String(cart[m.item] ?? 0);
          recompute();
        };
        row.append(name, price, btn('−', 'ghost', () => { cart[m.item] = Math.max(0, (cart[m.item] ?? 0) - 1); upd(); }), n,
          btn('+', 'ghost', () => { if (Object.values(cart).reduce((a, b) => a + b, 0) < 10) cart[m.item] = (cart[m.item] ?? 0) + 1; upd(); }));
        body.appendChild(row);
        return { upd };
      });
      // Where to, tip, how to pay.
      const opts = el('div', 'card');
      const sel = (label: string, options: [string, string][], cur: string, set: (v: string) => void) => {
        const w = el('label', '', label + ' ');
        const sl = document.createElement('select');
        for (const [v, t] of options) sl.add(new Option(t, v, false, v === cur));
        sl.onchange = () => { set(sl.value); recompute(); };
        sl.style.cssText = 'margin:4px 0;padding:6px;border-radius:8px';
        w.appendChild(sl);
        opts.append(w, el('br'));
      };
      sel('Deliver to', [['here', 'Where I am now'], ...(home ? [['home', 'Home'] as [string, string]] : [])], dest, (v) => { dest = v as 'here' | 'home'; });
      sel('Rider tip', TIP_RATES.map((r, i) => [String(i), r ? `${r * 100}%` : 'No tip'] as [string, string]), String(tip), (v) => { tip = Number(v); });
      sel('Pay from', [['pay', 'Cash / bank'], ['joint', 'Joint account']], from, (v) => { from = v as 'pay' | 'joint'; });
      body.append(opts, quote);
      const target = () => {
        if (dest === 'home' && home) return { x: home.x, z: home.z, label: 'Home' };
        const p = this.host.localPlayer().position;
        return { x: p.x, z: p.z, label: 'Where I was when I ordered' };
      };
      const recompute = () => {
        const items = Object.entries(cart).flatMap(([id, n]) => Array(n).fill(id) as string[]);
        const menu = this.menuOf(s);
        const sub = items.reduce((t, id) => t + (menu.find((m) => m.item === id)?.price ?? 0), 0);
        const t = target();
        const q = zappyQuote(sub, Math.hypot(s.x - t.x, s.z - t.z), TIP_RATES[tip]);
        quote.innerHTML = `<p class="tip">Food ${rs(q.subtotal)} · Delivery ${rs(q.fee)} · Platform ${rs(q.platform)}${q.tip ? ` · Tip ${rs(q.tip)}` : ''}</p><h4>Total ${rs(q.total)}</h4>`;
        quote.appendChild(place);
        place.disabled = !items.length || busy;
      };
      place.onclick = async () => {
        const items = Object.entries(cart).flatMap(([id, n]) => Array(n).fill(id) as string[]);
        const t = target();
        busy = true;
        place.disabled = true;
        const r = await this.host.state.act({ k: 'zappy_order', shop: s.id, items, x: t.x, z: t.z, label: t.label, tip, from });
        busy = false;
        if (r.ok) {
          cart = {};
          view = 'orders';
        }
        render();
      };
      rows.forEach((r) => r.upd());
      recompute();
    };

    render();
    const off = this.host.state.onChange(() => {
      if (view === 'orders') render();
    });
    const timer = window.setInterval(() => {
      if (view === 'orders') render();
    }, 1500);
    return () => {
      off();
      clearInterval(timer);
    };
  }

  private menuOf(s: ShopPlace) {
    return shopMenu(s, hoodOf(s.x, s.z));
  }

  private ordersView(body: HTMLElement) {
    const orders = this.mine();
    if (!orders.length) body.appendChild(Object.assign(document.createElement('p'), { className: 'tip', textContent: 'No orders on the way. Open the Order tab to get something delivered.' }));
    const now = this.host.gameMinutes();
    const p = this.host.localPlayer().position;
    for (const o of orders) {
      const c = document.createElement('div');
      c.className = 'card';
      const partner = o.rider !== 'bot';
      const left = Math.max(0, Math.ceil(o.eta - now));
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      const status = o.state === 'arrived'
        ? `🛵 Your rider is at ${o.label} (${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'} away). Go and collect it!`
        : partner
          ? o.picked ? `♥ ${this.host.partnerName} has picked it up and is on the way.` : `♥ ${this.host.partnerName} is bringing this (ready in ${Math.max(0, Math.ceil(o.readyAt - now))} min).`
          : `Preparing · rider arrives in about ${left} min`;
      c.innerHTML = `<small></small><h4></h4><p class="tip"></p>`;
      c.querySelector('small')!.textContent = `${partner ? '♥ ' : ''}${rs(o.paid)} · to ${o.label}`;
      c.querySelector('h4')!.textContent = o.shopName;
      c.querySelector('p')!.textContent = `${o.items.map((i) => ITEMS[i]?.name ?? i).join(', ')}. ${status}`;
      if (o.state === 'cooking' && !o.picked) {
        const b = document.createElement('button');
        b.className = 'ghost';
        b.textContent = 'Cancel (70% back)';
        b.onclick = () => this.host.state.act({ k: 'zappy_cancel', id: o.id });
        c.appendChild(b);
      }
      body.appendChild(c);
    }
  }

  // ----------------------------------------------------------------------------- the rider outside
  /** Spawns a rider where a bot-delivered order is waiting, once we are near enough to see it. */
  private syncRiders() {
    const arrived = this.mine().filter((o) => o.state === 'arrived' && o.rider === 'bot');
    const ids = new Set(arrived.map((o) => o.id));
    for (const [id, r] of this.riders) {
      if (!ids.has(id) && r.leaving === 0) {
        r.leaving = performance.now();
        r.group.rotation.y += Math.PI;
        this.host.inter.remove(`zappy_${id}`);
      }
    }
  }

  update(dt: number) {
    const p = this.host.localPlayer().position;
    const arrived = this.mine().filter((o) => o.state === 'arrived' && o.rider === 'bot');
    for (const o of arrived) {
      const near = Math.hypot(o.x - p.x, o.z - p.z) < 220;
      const have = this.riders.get(o.id);
      if (near && !have && !this.loading.has(o.id)) this.spawn(o);
      else if (!near && have) this.despawn(o.id);
    }
    for (const [id, r] of this.riders) {
      r.man?.update(dt, 0);
      if (r.leaving) {
        // The rider rides off after handing over.
        r.group.translateZ(7 * dt);
        if (performance.now() - r.leaving > 3500) this.despawn(id);
      }
    }
  }

  private async spawn(o: ZappyOrder) {
    this.loading.add(o.id);
    const group = new THREE.Group();
    const { group: bike } = buildVehicle('scooter', 0xe23744);
    group.add(bike);
    const rider: Rider = { group, leaving: 0 };
    try {
      const man = await AnimatedCharacter.create(this.host.lib, 'm_casual2');
      man.root.position.set(0, 0.1, -0.1);
      man.setAction('sit' as ActionName);
      group.add(man.root);
      rider.man = man;
    } catch {
      // The bike alone still reads as a delivery rider.
    }
    this.loading.delete(o.id);
    if (!this.mine().some((x) => x.id === o.id && x.state === 'arrived')) return;
    const gy = this.host.groundAt(o.x, o.z);
    group.position.set(o.x + 1.2, gy, o.z);
    group.rotation.y = Math.atan2(this.host.localPlayer().position.x - o.x, this.host.localPlayer().position.z - o.z);
    this.host.scene.add(group);
    this.riders.set(o.id, rider);
    this.host.inter.set({
      id: `zappy_${o.id}`, pos: new THREE.Vector3(o.x, gy, o.z), radius: 7, priority: 4,
      label: () => `Collect your Zappy order (${o.shopName})`,
      act: async () => {
        const r = await this.host.state.act({ k: 'zappy_collect', id: o.id });
        if (r.ok) this.host.toast('The rider waves and rides off.');
      },
    });
  }

  private despawn(id: number) {
    const r = this.riders.get(id);
    if (!r) return;
    this.host.scene.remove(r.group);
    this.riders.delete(id);
    this.host.inter.remove(`zappy_${id}`);
  }
}
