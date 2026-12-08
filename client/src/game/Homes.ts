import * as THREE from 'three';
import { FURNITURE, FURNITURE_BY_ID, FURNITURE_CATEGORIES, HOME_KIND_NAMES, LOAN_MAX, RENT_DEPOSIT_MONTHS, emi, toGameTime, type FurnitureCategory, type HomeListing, type OwnedHome } from '@ml/shared';
import { BuildMode } from './BuildMode.ts';
import type { Physics } from '../engine/Physics.ts';
import type { Connection } from '../net/Connection.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import { openKitchen } from '../ui/Panels.ts';
import type { Phone } from '../ui/Phone.ts';
import { FlatInterior } from '../world/FlatInterior.ts';
import type { Interactions } from './Interactions.ts';
import type { PlayerState } from './PlayerState.ts';

export interface HomesHost {
  ui: HTMLElement;
  conn: Connection;
  state: PlayerState;
  phone: Phone;
  scene: THREE.Scene;
  inter: Interactions;
  physics: Physics;
  partnerName: string;
  localPlayer(): LocalPlayer;
  travel(to: THREE.Vector3): Promise<void> | void;
  toast(text: string): void;
  notify(text: string, kind?: string): void;
  lockInput(on: boolean): void;
  inputEnabled(): boolean;
}

const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const lakh = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : `₹${(n / 1e5).toFixed(1)} L`);

/**
 * Client side of homes (PHASE5.md 5C): the Homes phone app (listings, rent, buy with a loan, my homes,
 * set as home), doors on the real buildings, and the flat interior with bed, kitchen and shower. The
 * server owns listings, prices and payments.
 */
export class Homes {
  listings: HomeListing[] = [];
  private byId = new Map<string, HomeListing>();
  private interior: FlatInterior;
  readonly build: BuildMode;
  /** Listing whose flat we're standing in (or visiting). */
  private inside: HomeListing | null = null;
  private doorsAdded = false;

  constructor(private host: HomesHost) {
    this.interior = new FlatInterior(host.physics);
    host.scene.add(this.interior.group);
    this.build = new BuildMode({
      ui: host.ui, state: host.state, interior: this.interior,
      homeId: () => (this.owned() ? this.inside!.id : null),
      layout: () => this.mine().find((h) => h.id === this.inside?.id)?.furniture ?? [],
      lockInput: host.lockInput, toast: host.toast,
    });
    // B inside your own flat opens build mode.
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyB' && !e.repeat && !this.build.active && this.owned() && host.inputEnabled()) this.build.start();
    });
    host.conn.on('homes', (m) => {
      this.listings = m.listings;
      this.byId = new Map(m.listings.map((l) => [l.id, l]));
      if (!this.doorsAdded) this.addDoors();
    });
    host.phone.register('homes', (body) => this.app(body));
    this.addInside();
  }

  indoors(p: THREE.Vector3) {
    return this.interior.contains(p);
  }

  /** Homes you can enter: your own and joint ones. */
  private mine(): OwnedHome[] {
    return [...(this.host.state.save.homes ?? []), ...(this.host.state.shared.homes ?? [])];
  }

  /** Id of the flat we're standing in (null outside any flat). */
  get insideId(): string | null {
    return this.inside && this.interior.contains(this.host.localPlayer().position) ? this.inside.id : null;
  }

  /** Street door of a listing. */
  doorOf(id: string): THREE.Vector3 | null {
    const l = this.byId.get(id);
    return l ? new THREE.Vector3(l.x, 0, l.z) : null;
  }

  /** The Home marker on the map: the flat set as home, if any. */
  homePos(): THREE.Vector3 | null {
    const id = this.host.state.save.flags.home_id;
    const l = typeof id === 'string' ? this.byId.get(id) : undefined;
    return l ? new THREE.Vector3(l.x, 0, l.z) : null;
  }

  private addDoors() {
    this.doorsAdded = true;
    for (const l of this.listings) {
      this.host.inter.addStatic({
        id: `home_door_${l.id}`, pos: new THREE.Vector3(l.x, 0, l.z), radius: 3, priority: 3,
        label: () => (this.mine().some((h) => h.id === l.id) ? `Go up to your flat (${l.name}, floor ${l.floor})` : `${l.name}: ${HOME_KIND_NAMES[l.kind]} for rent ${rs(l.rent)}/mo`),
        act: () => (this.mine().some((h) => h.id === l.id) ? this.enter(l) : this.host.phone.toggle('homes')),
      });
    }
  }

  private addInside() {
    const s = this.interior.spots;
    const inFlat = () => !!this.inside;
    this.host.inter.addStatic({ id: 'flat_exit', pos: s.door, radius: 1.6, priority: 5, label: () => (inFlat() ? 'Go down to the street' : null), act: () => this.leave() });
    this.host.inter.addStatic({
      id: 'flat_bed', pos: s.bed, radius: 1.8, priority: 4,
      label: () => (inFlat() && this.owned() && !this.host.state.save.sleeping ? 'Sleep' : null),
      act: () => this.host.state.act({ k: 'sleep', on: true }),
    });
    this.host.inter.addStatic({
      id: 'flat_stove', pos: s.stove, radius: 1.6, priority: 4,
      label: () => (inFlat() && this.owned() ? 'Cook' : null),
      act: () => openKitchen(this.host.ui, this.host.state, (mins) => this.host.notify(`Cooking took ${mins} minutes.`, 'info')),
    });
    this.host.inter.addStatic({
      id: 'flat_shower', pos: s.shower, radius: 1.6, priority: 4,
      label: () => (inFlat() && this.owned() ? 'Take a shower' : null),
      act: () => this.host.state.act({ k: 'shower' }),
    });
  }

  private owned() {
    return !!this.inside && this.mine().some((h) => h.id === this.inside!.id);
  }

  async enter(l: HomeListing) {
    this.interior.setView(l.sea);
    await this.host.travel(this.interior.spots.door.clone().add(new THREE.Vector3(-0.8, 0, -0.8)));
    // Only now are we in the flat (update() forgets a flat we're not standing in).
    this.inside = l;
    this.build.renderLayout();
    if (this.owned()) this.host.toast('Your flat. Press B to arrange furniture.');
    else this.host.toast(`Visiting ${l.name} (${HOME_KIND_NAMES[l.kind]}, floor ${l.floor}). Rent or buy it in the Homes app.`);
  }

  private async leave() {
    const l = this.inside;
    this.build.stop();
    this.inside = null;
    this.build.renderLayout();
    if (l) await this.host.travel(new THREE.Vector3(l.x, 0, l.z));
  }

  update() {
    // Left by some other route (dev teleport, server move): forget the flat.
    if (this.inside && !this.interior.contains(this.host.localPlayer().position) && this.host.localPlayer().position.distanceTo(this.interior.spots.door) > 40) {
      this.build.stop();
      this.inside = null;
      this.build.renderLayout();
    }
  }

  /** Overhead camera while building. */
  cameraOverride(camera: THREE.PerspectiveCamera) {
    return this.build.cameraOverride(camera);
  }

  // ---------------------------------------------------------------- the Homes app
  private app(body: HTMLElement) {
    let tab: 'list' | 'mine' | 'furnish' = this.mine().length ? 'mine' : 'list';
    let area = '';
    let fcat: FurnitureCategory = FURNITURE_CATEGORIES[0];
    const render = () => {
      if (body.contains(document.activeElement) && document.activeElement?.tagName === 'SELECT') return;
      body.innerHTML = '';
      const tabs = document.createElement('div');
      tabs.className = 'field-row';
      for (const [id, label] of [['list', 'Listings'], ['mine', 'My homes'], ['furnish', 'Furnish']] as const) {
        const b = document.createElement('button');
        b.className = tab === id ? 'buy' : 'ghost';
        b.textContent = label;
        b.onclick = () => {
          tab = id;
          render();
        };
        tabs.appendChild(b);
      }
      body.appendChild(tabs);
      if (tab === 'mine') return this.mineTab(body, render);
      if (tab === 'furnish') return this.furnishTab(body, fcat, (c) => {
        fcat = c;
        render();
      });
      const sel = document.createElement('select');
      sel.add(new Option('All areas', ''));
      for (const h of [...new Set(this.listings.map((l) => l.hood))]) sel.add(new Option(h, h, false, h === area));
      sel.onchange = () => {
        area = sel.value;
        (document.activeElement as HTMLElement | null)?.blur();
        render();
      };
      sel.style.cssText = 'width:100%;margin:8px 0;padding:8px;border-radius:9px';
      body.appendChild(sel);
      if (!this.listings.length) body.appendChild(Object.assign(document.createElement('p'), { className: 'tip', textContent: 'Loading listings…' }));
      for (const l of this.listings.filter((x) => !area || x.hood === area)) body.appendChild(this.card(l, render));
    };
    render();
    const off = this.host.state.onChange(render);
    return () => off();
  }

  private card(l: HomeListing, render: () => void) {
    const c = document.createElement('div');
    c.className = 'card';
    const down = Math.ceil(l.price * (1 - LOAN_MAX));
    const mine = this.mine().some((h) => h.id === l.id);
    c.innerHTML = `<small>${l.hood} · ${HOME_KIND_NAMES[l.kind]} · floor ${l.floor}${l.sea ? ' · sea view' : ''}</small><h4></h4>
      <p class="tip">Rent ${rs(l.rent)}/month (move in: ${rs(l.rent * (1 + RENT_DEPOSIT_MONTHS))} with deposit) · Buy ${lakh(l.price)} (20% down ${lakh(down)}, EMI ~${rs(emi(l.price - down, 15))} over 15 yrs)</p>
      <div class="field-row"></div>`;
    c.querySelector('h4')!.textContent = l.name;
    const row = c.querySelector('.field-row')!;
    const btn = (label: string, cls: string, fn: () => void) => {
      const b = document.createElement('button');
      b.className = cls;
      b.textContent = label;
      b.onclick = fn;
      row.appendChild(b);
    };
    if (mine) btn('Yours', 'ghost', () => {});
    else {
      btn('Visit', 'ghost', () => {
        this.host.phone.setOpen(false);
        this.enter(l);
      });
      btn('Rent', 'buy', async () => {
        const joint = this.host.state.shared.joint >= l.rent * 3 && confirm('Pay from the joint account (a home for both of you)? Cancel = from your bank.');
        await this.host.state.act({ k: 'home_rent', id: l.id, from: joint ? 'joint' : 'bank' });
        render();
      });
      btn('Buy', 'ghost', async () => {
        const years = Number(prompt('Home loan for how many years? (5–20)', '15'));
        if (!(years >= 5)) return;
        const joint = this.host.state.shared.joint >= down && confirm('Pay the down payment from the joint account? Cancel = from your bank.');
        await this.host.state.act({ k: 'home_buy', id: l.id, from: joint ? 'joint' : 'bank', years });
        render();
      });
    }
    return c;
  }

  private furnishTab(body: HTMLElement, cat: FurnitureCategory, setCat: (c: FurnitureCategory) => void) {
    const stock = this.host.state.save.furnitureStorage ?? {};
    const held = Object.entries(stock).filter(([, n]) => n > 0);
    const note = document.createElement('p');
    note.className = 'tip';
    note.textContent = held.length
      ? `In storage: ${held.map(([id, n]) => `${FURNITURE_BY_ID[id]?.name ?? id} ×${n}`).join(', ')}. Press B inside your own flat to place them.`
      : 'Buy furniture here, then press B inside your own flat to place it.';
    body.appendChild(note);
    const sel = document.createElement('select');
    for (const c of FURNITURE_CATEGORIES) sel.add(new Option(c, c, false, c === cat));
    sel.onchange = () => {
      (document.activeElement as HTMLElement | null)?.blur();
      setCat(sel.value as FurnitureCategory);
    };
    sel.style.cssText = 'width:100%;margin:6px 0;padding:8px;border-radius:9px';
    body.appendChild(sel);
    for (const def of FURNITURE.filter((d) => d.category === cat)) {
      const c = document.createElement('div');
      c.className = 'txn';
      c.innerHTML = '<span><b></b><small></small></span><span class="right"></span>';
      c.querySelector('b')!.textContent = `${def.icon} ${def.name}`;
      c.querySelector('small')!.textContent = `${rs(def.price)} · ${def.w}×${def.d} m${def.wallOnly ? ' · against a wall' : ''}`;
      const right = c.querySelector('.right')!;
      const buy = (from: 'bank' | 'joint') => () => this.host.state.act({ k: 'buy_furniture', item: def.id, qty: 1, from });
      const b = document.createElement('button');
      b.className = 'buy';
      b.textContent = 'Buy';
      b.onclick = buy('bank');
      right.appendChild(b);
      if (this.host.state.shared.joint >= def.price) {
        const j = document.createElement('button');
        j.className = 'ghost';
        j.textContent = 'Joint';
        j.title = 'Pay from the joint account';
        j.onclick = buy('joint');
        right.append(' ', j);
      }
      body.appendChild(c);
    }
  }

  private mineTab(body: HTMLElement, render: () => void) {
    const homes = this.mine();
    const day = toGameTime(this.host.conn.gameMinutes()).day;
    const current = this.host.state.save.flags.home_id;
    if (!homes.length) body.appendChild(Object.assign(document.createElement('p'), { className: 'tip', textContent: 'No flat yet. Shanti Niwas is home for now.' }));
    for (const h of homes) {
      const l = this.byId.get(h.id);
      if (!l) continue;
      const c = document.createElement('div');
      c.className = 'card';
      const pay = h.monthly ? `${h.kind === 'rent' ? 'Rent' : 'EMI'} ${rs(h.monthly)} due Day ${h.nextDue} (in ${h.nextDue - day} days)` : 'Fully paid';
      c.innerHTML = `<small>${h.kind === 'rent' ? 'Renting' : 'Owned'}${h.joint ? ' · joint' : ''} · ${l.hood}</small><h4></h4>
        <p class="tip">${pay}${h.loan ? ` · loan left ${lakh(h.loan.left)}` : ''}${h.missed ? ` · <b style="color:#ff8a8a">${h.missed} missed</b>` : ''}${current === h.id ? ' · ★ home' : ''}</p><div class="field-row"></div>`;
      c.querySelector('h4')!.textContent = l.name;
      const row = c.querySelector('.field-row')!;
      if (h.missed) {
        const b = document.createElement('button');
        b.className = 'buy';
        b.textContent = 'Pay now';
        b.onclick = () => this.host.state.act({ k: 'home_pay', id: h.id });
        row.appendChild(b);
      }
      if (current !== h.id) {
        const b = document.createElement('button');
        b.className = 'ghost';
        b.textContent = 'Set as home';
        b.onclick = async () => {
          await this.host.state.act({ k: 'set_home', id: h.id });
          render();
        };
        row.appendChild(b);
      }
      body.appendChild(c);
    }
    if (current) {
      const b = document.createElement('button');
      b.className = 'ghost';
      b.textContent = 'Make Shanti Niwas home again';
      b.onclick = () => this.host.state.act({ k: 'set_home', id: 'chawl' });
      body.appendChild(b);
    }
  }
}
