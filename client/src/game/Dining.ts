import * as THREE from 'three';
import {
  DINING_KITCHEN, DINING_TABLES, ITEMS, SIT_DOWN, TIP_RATES, hoodOf, shopMenu,
} from '@ml/shared';
import type { ShopPlace } from './PlacesData.ts';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Physics } from '../engine/Physics.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import type { RemotePlayer } from '../player/RemotePlayer.ts';
import { Modal } from '../ui/Panels.ts';
import { RestaurantInterior } from '../world/RestaurantInterior.ts';
import type { Interactions } from './Interactions.ts';
import type { PlayerState } from './PlayerState.ts';

export interface DiningHost {
  ui: HTMLElement;
  state: PlayerState;
  scene: THREE.Scene;
  lib: AvatarLibrary;
  inter: Interactions;
  physics: Physics;
  partnerName: string;
  shops(): ShopPlace[];
  localPlayer(): LocalPlayer;
  remote(): RemotePlayer | undefined;
  travel(to: THREE.Vector3): Promise<void> | void;
  gameMinutes(): number;
  toast(text: string): void;
}

const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

/**
 * Client side of sit-down restaurants (PHASE5.md 5A): walk in, pick a table, order from the menu,
 * the waiter brings plates when the kitchen is done, eat, ask for the bill (split, tip, joint), leave.
 * The server owns the menu, timing and money; this shows it.
 */
export class Dining {
  private interior: RestaurantInterior;
  private rest: ShopPlace | null = null;
  private seated: { table: number; seat: number; pos: THREE.Vector3; yaw: number } | null = null;
  private plates = new Map<number, THREE.Object3D>();
  private waiter: { body: AnimatedCharacter; target: THREE.Vector3; carrying: number[]; back: boolean } | null = null;
  private waiterLoading = false;
  private diners: AnimatedCharacter[] = [];
  private v = new THREE.Vector3();
  private eating = false;

  constructor(private host: DiningHost) {
    this.interior = new RestaurantInterior(host.physics);
    host.scene.add(this.interior.group);
    this.registerDoors();
    this.registerInside();
  }

  /** Standing in the dining room (not lit by the sun). */
  indoors(p: THREE.Vector3) {
    return this.interior.contains(p);
  }

  private get dining() {
    return this.host.state.save.dining ?? null;
  }

  // ---------------------------------------------------------------- doors
  private registerDoors() {
    const shops = new Map(this.host.shops().map((s) => [s.id, s]));
    for (const def of SIT_DOWN) {
      const shop = shops.get(def.shop);
      if (!shop) continue;
      this.host.inter.addStatic({
        id: `dine_${shop.id}`, pos: new THREE.Vector3(shop.x, 0, shop.z), radius: 5, priority: 3,
        label: () => `Eat in at ${shop.name} (sit-down)`,
        act: () => this.enter(shop),
      });
    }
    this.host.inter.addStatic({
      id: 'dine_exit', pos: this.interior.door(), radius: 2.5, priority: 5,
      label: () => (this.rest ? ((this.dining?.bill ?? 0) > 0 ? 'Leave without paying?' : 'Leave the restaurant') : null),
      act: () => this.leave(),
    });
  }

  private async enter(shop: ShopPlace) {
    this.rest = shop;
    this.interior.setName(shop.name);
    await this.host.travel(this.interior.door());
    this.spawnDiners();
  }

  private async leave() {
    const d = this.dining;
    if (d && d.bill > 0 && !confirm(`You owe ${rs(d.bill)}. Walk out without paying?`)) return;
    this.seated = null;
    await this.host.state.act({ k: 'dine_leave' });
    const shop = this.rest;
    this.rest = null;
    this.clearPlates();
    this.clearDiners();
    if (shop) await this.host.travel(new THREE.Vector3(shop.x + 1.5, 0, shop.z + 1.5));
  }

  // ---------------------------------------------------------------- tables
  private registerInside() {
    DINING_TABLES.forEach((t, ti) => t.seats.forEach(([sx, sz], si) => {
      this.host.inter.addStatic({
        id: `dine_seat_${ti}_${si}`, pos: this.interior.world(sx, sz), radius: 1.1, priority: 4,
        label: () => (this.rest && !this.seated ? 'Sit here' : null),
        act: () => this.sit(ti, si),
      });
    }));
    // While seated, everything happens through one prompt that follows you.
    this.host.inter.set({
      id: 'dine_table', pos: new THREE.Vector3(), radius: 99, priority: 12, track: () => (this.seated ? this.host.localPlayer().position : null),
      label: () => {
        const d = this.dining;
        if (!this.seated) return null;
        if (this.readyToEat()) return 'Eat';
        if (d && d.orders.length > d.eaten) return 'Waiting for the food… (menu: order more)';
        if (d && d.bill > 0) return 'Ask for the bill';
        return 'Look at the menu';
      },
      act: () => this.tableAction(),
    });
  }

  private async sit(table: number, seat: number) {
    if (!this.rest) return;
    const r = await this.host.state.act({ k: 'dine_sit', rest: this.rest.id, table, seat });
    if (!r.ok) return;
    const t = DINING_TABLES[table];
    const [sx, sz] = t.seats[seat];
    const pos = this.interior.world(sx, sz);
    const yaw = Math.atan2(t.x - sx, t.z - sz);
    this.seated = { table, seat, pos, yaw };
    this.openMenu();
  }

  private readyToEat() {
    const d = this.dining;
    if (!d) return false;
    const gm = this.host.gameMinutes();
    return d.orders.length > d.eaten && d.orders[d.eaten].readyAt <= gm && this.plates.has(d.eaten);
  }

  private tableAction() {
    const d = this.dining;
    if (this.readyToEat()) return this.eat();
    if (d && d.bill > 0 && d.orders.length === d.eaten) return this.openBill();
    this.openMenu();
  }

  private openMenu() {
    if (!this.rest) return;
    const menu = shopMenu(this.rest, hoodOf(this.rest.x, this.rest.z));
    const m = new Modal(this.host.ui, this.rest.name, 'Menu · prices include taxes');
    const qty = new Map<string, number>();
    const total = document.createElement('p');
    total.className = 'tip';
    const upd = () => {
      let t = 0;
      for (const [id, n] of qty) t += (menu.find((e) => e.item === id)?.price ?? 0) * n;
      total.textContent = t ? `Order total ${rs(t)}` : 'Pick a dish or two.';
    };
    for (const e of menu) {
      const it = ITEMS[e.item];
      if (!it) continue;
      const row = document.createElement('div');
      row.className = 'txn';
      row.innerHTML = `<span><b></b><small></small></span><span class="right"><button class="ghost">−</button> <em>0</em> <button class="ghost">+</button></span>`;
      row.querySelector('b')!.textContent = `${it.icon} ${it.name}`;
      row.querySelector('small')!.textContent = rs(e.price);
      const [minus, plus] = row.querySelectorAll('button');
      const n = row.querySelector('em')!;
      const set = (v: number) => {
        v = Math.max(0, Math.min(4, v));
        if (v) qty.set(e.item, v);
        else qty.delete(e.item);
        n.textContent = String(v);
        upd();
      };
      minus.onclick = () => set((qty.get(e.item) ?? 0) - 1);
      plus.onclick = () => set((qty.get(e.item) ?? 0) + 1);
      m.body.appendChild(row);
    }
    const order = document.createElement('button');
    order.className = 'buy';
    order.textContent = 'Order';
    order.onclick = async () => {
      const items: string[] = [];
      for (const [id, n] of qty) for (let i = 0; i < n; i++) items.push(id);
      if (!items.length) return;
      order.disabled = true;
      const r = await this.host.state.act({ k: 'order', items });
      if (r.ok) m.close();
      order.disabled = false;
    };
    m.body.append(total, order);
    upd();
  }

  private async eat() {
    if (this.eating) return;
    this.eating = true;
    this.host.toast('Eating…');
    // A short meal; plates empty as you go.
    await new Promise((r) => setTimeout(r, 4000));
    const r = await this.host.state.act({ k: 'eat_order' });
    this.eating = false;
    if (r.ok) this.host.toast('Ask for the bill when you\'re ready.');
  }

  private openBill() {
    const d = this.dining;
    if (!d) return;
    const r = this.host.remote();
    const partnerHere = !!r && !!this.seated && r.position.distanceTo(this.seated.pos) < 2.5;
    const m = new Modal(this.host.ui, 'The bill', this.rest?.name ?? '');
    let tip = 0, split = false;
    const info = document.createElement('p');
    info.className = 'tip';
    const upd = () => {
      const base = d.bill;
      info.textContent = partnerHere
        ? split ? `Your share ${rs(base * (1 + TIP_RATES[tip]))}. ${this.host.partnerName} pays theirs.` : `You pay for the table (your part ${rs(base)} plus ${this.host.partnerName}'s) + ${TIP_RATES[tip] * 100}% tip.`
        : `${rs(base * (1 + TIP_RATES[tip]))} including ${TIP_RATES[tip] * 100}% tip.`;
    };
    const tips = document.createElement('div');
    tips.className = 'field-row';
    TIP_RATES.forEach((t, i) => {
      const b = document.createElement('button');
      b.className = i === tip ? 'buy' : 'ghost';
      b.textContent = t ? `Tip ${t * 100}%` : 'No tip';
      b.onclick = () => {
        tip = i;
        tips.querySelectorAll('button').forEach((x, j) => (x.className = j === i ? 'buy' : 'ghost'));
        upd();
      };
      tips.appendChild(b);
    });
    m.body.append(info, tips);
    if (partnerHere) {
      const lab = document.createElement('label');
      lab.className = 'tip';
      lab.innerHTML = '<input type="checkbox"> Split the bill';
      lab.querySelector('input')!.onchange = (e) => {
        split = (e.target as HTMLInputElement).checked;
        upd();
      };
      m.body.appendChild(lab);
    }
    const row = document.createElement('div');
    row.className = 'field-row';
    for (const [from, label] of [['pay', 'Pay (cash/UPI)'], ['joint', 'Pay from joint account']] as const) {
      const b = document.createElement('button');
      b.className = from === 'pay' ? 'buy' : 'ghost';
      b.textContent = label;
      b.onclick = async () => {
        const res = await this.host.state.act({ k: 'pay_bill', split, tip, from });
        if (res.ok) m.close();
      };
      row.appendChild(b);
    }
    m.body.appendChild(row);
    upd();
  }

  // ---------------------------------------------------------------- frame
  /** Seated: hold the player on the chair with the sitting animation. True = movement handled. */
  drive(dt: number) {
    const s = this.seated;
    if (!s) return false;
    const p = this.host.localPlayer();
    // Standing up: any movement input releases the seat (orders stay on the table).
    p.character.setAction('sit_table' as ActionName);
    p.follow(dt, s.pos, s.yaw, 0);
    return true;
  }

  activity() {
    return this.seated ? 'sit_table' : undefined;
  }

  standUp() {
    this.seated = null;
    this.host.localPlayer().character.setAction(null);
  }

  update(dt: number, moving: boolean) {
    if (this.seated && moving) this.standUp();
    if (!this.rest) return;
    // Left the room some other way (dev teleport, server move).
    if (!this.interior.contains(this.host.localPlayer().position) && !this.seated) {
      if (this.host.localPlayer().position.distanceTo(this.interior.door()) > 40) {
        this.rest = null;
        this.clearPlates();
        this.clearDiners();
        return;
      }
    }
    for (const c of this.diners) c.update(dt, 0);
    // Eaten plates leave the table (the server's eaten count arrives a moment after "Eat").
    const eaten = this.dining?.eaten ?? Infinity;
    for (const [i, p] of this.plates) if (i < eaten) {
      p.removeFromParent();
      this.plates.delete(i);
    }
    this.updateWaiter(dt);
  }

  private plateFor(i: number) {
    const d = this.dining!;
    const o = d.orders[i];
    const t = DINING_TABLES[d.table];
    const [sx, sz] = t.seats[d.seat];
    const n = this.plates.size;
    const g = new THREE.Group();
    const drink = ITEMS[o.item]?.kind === 'drink';
    if (drink) {
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.11, 12), new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.2, transparent: true, opacity: 0.85 }));
      glass.position.y = 0.055;
      g.add(glass);
    } else {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.02, 20), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.3, metalness: 0.2 }));
      const hue = (o.item.length * 37) % 360;
      const food = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(`hsl(${hue}, 55%, 45%)`), roughness: 0.8 }));
      food.scale.y = 0.5;
      food.position.y = 0.012;
      g.add(plate, food);
    }
    const toward = Math.sign(t.z - sz);
    this.interior.world(sx - 0.45 + (n % 4) * 0.3, sz + toward * (0.32 + Math.floor(n / 4) * 0.25), this.v);
    g.position.set(this.v.x, 0.8, this.v.z);
    this.host.scene.add(g);
    this.plates.set(i, g);
  }

  private clearPlates() {
    for (const p of this.plates.values()) p.removeFromParent();
    this.plates.clear();
  }

  /** Brings ready dishes: the waiter walks from the kitchen to your table, then the plates appear. */
  private updateWaiter(dt: number) {
    const d = this.dining;
    const gm = this.host.gameMinutes();
    const due: number[] = [];
    if (d && this.seated) for (let i = d.eaten; i < d.orders.length; i++) if (d.orders[i].readyAt <= gm && !this.plates.has(i)) due.push(i);
    const w = this.waiter;
    if (!w) {
      if (due.length && !this.waiterLoading) {
        this.waiterLoading = true;
        AnimatedCharacter.create(this.host.lib, 'm_casual2').then((body) => {
          this.waiterLoading = false;
          body.root.position.copy(this.interior.world(DINING_KITCHEN.x, DINING_KITCHEN.z + 1.5));
          this.host.scene.add(body.root);
          this.waiter = { body, target: this.seated?.pos.clone() ?? body.root.position.clone(), carrying: due, back: false };
        }).catch(() => (this.waiterLoading = false));
      }
      return;
    }
    const p = w.body.root.position;
    const to = w.back ? this.interior.world(DINING_KITCHEN.x, DINING_KITCHEN.z + 1.5, this.v) : w.target;
    const dx = to.x - p.x, dz = to.z - p.z, dist = Math.hypot(dx, dz);
    if (dist > (w.back ? 0.3 : 0.9)) {
      const step = Math.min(dist, 1.6 * dt);
      p.x += (dx / dist) * step;
      p.z += (dz / dist) * step;
      w.body.root.rotation.y = Math.atan2(dx, dz);
      w.body.setAnim('walk');
      w.body.update(dt, 1.6);
      return;
    }
    if (!w.back) {
      // At the table: serve.
      for (const i of w.carrying) if (d && i < d.orders.length && !this.plates.has(i)) this.plateFor(i);
      w.back = true;
      w.body.setAction('talk');
      this.host.toast('"Garam garam! Enjoy."');
      return;
    }
    w.body.root.removeFromParent();
    w.body.dispose();
    this.waiter = null;
  }

  private spawnDiners() {
    if (this.diners.length) return;
    const ids = ['f_casual1', 'm_casual1', 'f_casual2', 'm_casual3'];
    [[1, 0], [1, 1], [5, 0], [6, 1]].forEach(([ti, si], k) => {
      AnimatedCharacter.create(this.host.lib, ids[k]).then((c) => {
        if (!this.rest) return c.dispose();
        const t = DINING_TABLES[ti];
        const [sx, sz] = t.seats[si];
        c.root.position.copy(this.interior.world(sx, sz));
        c.root.rotation.y = Math.atan2(t.x - sx, t.z - sz);
        c.setAction((k % 2 ? 'talk' : 'sit_table') as ActionName);
        this.host.scene.add(c.root);
        this.diners.push(c);
      }).catch(() => {});
    });
  }

  private clearDiners() {
    for (const c of this.diners) {
      c.root.removeFromParent();
      c.dispose();
    }
    this.diners = [];
  }
}
