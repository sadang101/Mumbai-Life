import * as THREE from 'three';
import {
  CINEMA_HALF, CINEMA_ORIGIN, CINEMA_SEATS, MALL_ENTRANCE_PLACE, MALL_STORES, MOVIE_MINUTES, MOVIE_TICKET, SALON_FEE, type MallStore,
} from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Input } from '../engine/Input.ts';
import type { Physics } from '../engine/Physics.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import { Modal, openShop } from '../ui/Panels.ts';
import type { Phone } from '../ui/Phone.ts';
import { MallInterior } from '../world/MallInterior.ts';
import type { Interactions } from './Interactions.ts';
import type { PlayerState } from './PlayerState.ts';

export interface MallHost {
  ui: HTMLElement;
  state: PlayerState;
  phone: Phone;
  scene: THREE.Scene;
  lib: AvatarLibrary;
  inter: Interactions;
  physics: Physics;
  input: Input;
  partnerName: string;
  localPlayer(): LocalPlayer;
  travel(to: THREE.Vector3): Promise<void> | void;
  toast(text: string): void;
  notify(text: string, kind?: string): void;
  openClothes(shop: { id: string; name: string }): void;
  openSalon(): void;
  openPetShop(): void;
}

const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

/**
 * Client side of Phoenix Pallazo (PHASE5.md 5B): the entrance on the street, every store counter on the
 * three levels, the salon chair, and the cinema (ticket, seat, a film on the screen). Prices, stock and
 * services are decided by the server; this builds the rooms and the panels.
 */
export class Mall {
  readonly interior: MallInterior;
  private seated: { seat: number; pos: THREE.Vector3 } | null = null;
  private shoppers: AnimatedCharacter[] = [];
  private shoppersLoading = false;
  private screenT = 0;

  constructor(private host: MallHost) {
    this.interior = new MallInterior(host.physics);
    host.scene.add(this.interior.group, this.interior.cinema);
    this.registerEntrance();
    this.registerStores();
    this.registerCinema();
  }

  indoors(p: THREE.Vector3) {
    return this.interior.contains(p) || this.interior.containsCinema(p);
  }

  private get save() {
    return this.host.state.save;
  }

  // ---------------------------------------------------------------- entrance and stores
  private registerEntrance() {
    const e = MALL_ENTRANCE_PLACE;
    this.host.inter.addStatic({
      id: 'mall_enter', pos: new THREE.Vector3(e.x, 0, e.z), radius: 7, priority: 3,
      label: () => 'Enter Phoenix Pallazo (mall)',
      act: async () => {
        await this.host.travel(this.interior.doorSpot());
        this.spawnShoppers();
      },
    });
    this.host.inter.addStatic({
      id: 'mall_exit', pos: this.interior.doorSpot().add(new THREE.Vector3(0, 0, 1.6)), radius: 2.4, priority: 5,
      label: () => 'Leave the mall',
      act: () => this.host.travel(new THREE.Vector3(e.x + 4, 0, e.z + 4)),
    });
  }

  private registerStores() {
    for (const s of MALL_STORES) {
      this.host.inter.addStatic({
        id: `mall_store_${s.id}`, pos: this.interior.front(s), radius: 3.4, priority: 3,
        label: () => `${s.name} · ${s.cat === 'fashion' ? 'Clothing' : s.service === 'salon' ? 'Salon' : cat(s)}`,
        act: () => this.openStore(s),
      });
    }
  }

  private openStore(s: MallStore) {
    if (s.cat === 'fashion') return this.host.openClothes({ id: s.id, name: s.name });
    if (s.service === 'salon') return this.openSalon(s);
    if (s.service === 'pets') return this.host.openPetShop();
    openShop(this.host.ui, this.host.state, { id: s.id, kind: s.cat === 'food' ? 'mall_food' : 'mall', name: s.name });
    if (s.service === 'furniture') this.host.toast('Furniture is in the Homes app (Furnish tab). Home goods are here.');
    if (s.service === 'rings') this.host.toast('The solitaire is the one you propose with.');
  }

  private openSalon(s: MallStore) {
    if (!this.save.look) return;
    if (this.save.flags.salon_receipt) return this.host.openSalon();
    const m = new Modal(this.host.ui, s.name, 'Makeovers · face, skin tone or hair colour');
    m.body.innerHTML = `<p class="tip">One makeover is ${rs(SALON_FEE)}. Your outfit stays as it is.</p>`;
    const b = document.createElement('button');
    b.className = 'buy';
    b.textContent = `Book a makeover (${rs(SALON_FEE)})`;
    b.onclick = async () => {
      const r = await this.host.state.act({ k: 'salon' });
      if (r.ok) {
        m.close();
        this.host.openSalon();
      }
    };
    m.body.appendChild(b);
  }

  // ---------------------------------------------------------------- shoppers
  private spawnShoppers() {
    if (this.shoppers.length || this.shoppersLoading) return;
    this.shoppersLoading = true;
    const ids = ['f_casual1', 'm_casual1', 'f_student', 'm_casual2', 'f_dress', 'm_shirt', 'f_cardigan', 'm_casual3'];
    const ground = MALL_STORES.filter((s) => s.level === 0);
    ids.forEach((id, k) => {
      AnimatedCharacter.create(this.host.lib, id).then((c) => {
        const s = ground[(k * 3 + 1) % ground.length];
        const f = this.interior.front(s);
        const toward = s.side === 'N' ? 1 : s.side === 'S' ? -1 : 0;
        c.root.position.set(f.x + (k % 2 ? 1.1 : -1.1), 0, f.z + toward * 1.2 + (s.side === 'W' ? 1.2 : s.side === 'E' ? -1.2 : 0));
        c.root.rotation.y = s.side === 'N' ? Math.PI : s.side === 'S' ? 0 : s.side === 'W' ? -Math.PI / 2 : Math.PI / 2;
        c.setAction((['idle2', 'phone_text', 'talk', 'look_around'][k % 4]) as ActionName);
        this.host.scene.add(c.root);
        this.shoppers.push(c);
      }).catch(() => {});
    });
  }

  // ---------------------------------------------------------------- cinema
  private cinemaDoor() {
    return new THREE.Vector3(CINEMA_ORIGIN.x, CINEMA_ORIGIN.y, CINEMA_ORIGIN.z + CINEMA_HALF.z - 1.6);
  }

  private registerCinema() {
    const o = this.interior.group.position;
    const w = (x: number, z: number, level2 = true) => new THREE.Vector3(o.x + x, o.y + (level2 ? 11 : 0), o.z + z);
    this.host.inter.addStatic({
      id: 'cinema_ticket', pos: w(-24.2, -2), radius: 2.6, priority: 4,
      label: () => (this.save.flags.movie_ticket ? 'Your cinema ticket is ready' : `Buy a cinema ticket (${rs(MOVIE_TICKET)})`),
      act: () => (this.save.flags.movie_ticket ? this.host.toast('Go through the cinema doors and pick a seat.') : this.host.state.act({ k: 'movie', op: 'ticket' })),
    });
    this.host.inter.addStatic({
      id: 'cinema_door', pos: w(-24.2, 2), radius: 2.6, priority: 4,
      label: () => 'Enter the screening room (Pallazo Cinemas)',
      act: () => {
        if (!this.save.flags.movie_ticket) return this.host.toast('You need a ticket first.');
        return this.host.travel(this.cinemaDoor().add(new THREE.Vector3(0, 0, -1)));
      },
    });
    this.host.inter.addStatic({
      id: 'cinema_exit', pos: this.cinemaDoor().add(new THREE.Vector3(0, 0, 0.6)), radius: 2.2, priority: 5,
      label: () => 'Leave the cinema',
      act: async () => {
        this.stand();
        await this.host.travel(w(-23, 0));
      },
    });
    CINEMA_SEATS.forEach((s, i) => {
      const pos = new THREE.Vector3(CINEMA_ORIGIN.x + s.x, CINEMA_ORIGIN.y + 0.3, CINEMA_ORIGIN.z + s.z + 0.25);
      this.host.inter.addStatic({
        id: `cinema_seat_${i}`, pos, radius: 1.0, priority: 4,
        label: () => (!this.seated ? 'Take this seat' : null),
        act: async () => {
          const r = await this.host.state.act({ k: 'movie', op: 'sit', seat: i });
          if (r.ok) this.seated = { seat: i, pos };
        },
      });
    });
  }

  private stand() {
    if (!this.seated) return;
    this.seated = null;
    this.host.localPlayer().character.setAction(null);
    this.host.state.act({ k: 'movie', op: 'leave' }, true);
  }

  /** Seated in the cinema: hold the player in the seat. True = movement handled. */
  drive(dt: number) {
    const s = this.seated;
    if (!s) return false;
    const p = this.host.localPlayer();
    p.character.setAction('sit_table' as ActionName);
    p.follow(dt, s.pos, Math.PI, 0);
    return true;
  }

  activity() {
    return this.seated ? 'sit_table' : undefined;
  }

  update(dt: number, moving: boolean) {
    for (const c of this.shoppers) c.update(dt, 0);
    if (this.seated && moving) this.stand();
    const p = this.host.localPlayer().position;
    if (this.interior.containsCinema(p)) {
      // Redraw the screen at ~8 Hz; the film plays while you're seated.
      this.screenT -= dt;
      if (this.screenT <= 0) {
        this.screenT = 0.12;
        this.interior.drawScreen(0.12, !!this.seated);
      }
    } else if (this.seated) this.seated = null;
  }
}

function cat(s: MallStore) {
  return s.cat === 'food' ? 'Food court' : s.cat[0].toUpperCase() + s.cat.slice(1);
}

void MOVIE_MINUTES;
