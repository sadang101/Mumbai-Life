import * as THREE from 'three';
import { toGameTime } from '@ml/shared';
import { AnimatedCharacter } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Physics } from '../engine/Physics.ts';
import { openShop } from '../ui/Panels.ts';
import { ShopInterior, type ShopLayout } from '../world/ShopInterior.ts';
import type { Interactions } from './Interactions.ts';
import type { ShopPlace } from './PlacesData.ts';
import type { PlayerState } from './PlayerState.ts';

export interface ShopVisitHost {
  ui: HTMLElement;
  state: PlayerState;
  scene: THREE.Scene;
  lib: AvatarLibrary;
  inter: Interactions;
  physics: Physics;
  shops(): ShopPlace[];
  travel(to: THREE.Vector3): Promise<void> | void;
  gameMinutes(): number;
  toast(text: string): void;
  openClothes(shop: { id: string; name: string }): void;
}

/** Street shops you can walk into (the rest keep their counter panel on the pavement). */
export const WALK_IN = new Set<string>(['kirana', 'clothes']);

/**
 * Walking into a kirana or clothes shop: one dressed room per kind, off the map, a shopkeeper behind the
 * counter. Buying still goes through the same panels and the server's prices; only the place changes.
 */
export class ShopVisit {
  private rooms: Record<ShopLayout, ShopInterior>;
  private shop: ShopPlace | null = null;
  private keepers = new Set<ShopLayout>();

  constructor(private host: ShopVisitHost) {
    this.rooms = { kirana: new ShopInterior(host.physics, 'kirana'), clothes: new ShopInterior(host.physics, 'clothes') };
    for (const r of Object.values(this.rooms)) host.scene.add(r.group);
    this.registerInside();
  }

  indoors(p: THREE.Vector3) {
    return this.rooms.kirana.contains(p) || this.rooms.clothes.contains(p);
  }

  /** E at a kirana or clothes shop on the street. */
  async enter(shop: ShopPlace) {
    if (shop.hours) {
      const h = toGameTime(this.host.gameMinutes()).hour;
      if (h < shop.hours[0] || h >= shop.hours[1]) return this.host.toast(`${shop.name} is closed (opens at ${shop.hours[0]}:00)`);
    }
    const layout = shop.kind as ShopLayout;
    this.shop = shop;
    this.rooms[layout].setName(shop.name);
    await this.host.travel(this.rooms[layout].door());
    this.spawnKeeper(layout);
  }

  private async leave(layout: ShopLayout) {
    const shop = this.current(layout);
    this.shop = null;
    if (shop) await this.host.travel(new THREE.Vector3(shop.x + 1.5, 0, shop.z + 1.5));
  }

  /** The shop you walked into; after a reload inside it is unknown, so the first shop of that kind. */
  private current(layout: ShopLayout) {
    return this.shop?.kind === layout ? this.shop : this.host.shops().find((s) => s.kind === layout) ?? null;
  }

  private registerInside() {
    const k = this.rooms.kirana, c = this.rooms.clothes;
    const spot = (id: string, room: ShopInterior, x: number, z: number, radius: number, label: () => string, act: () => void, priority = 4) =>
      this.host.inter.addStatic({ id, pos: room.world(x, z), radius, priority, label, act });
    for (const [layout, room] of [['kirana', k], ['clothes', c]] as const) {
      spot(`walkin_exit_${layout}`, room, 0, room.hz - 1.0, 1.6, () => 'Step out to the street', () => this.leave(layout), 5);
    }
    const kShop = () => this.current('kirana');
    spot('walkin_kirana_counter', k, -0.6, -0.15, 2.2, () => `Buy at the counter · ${kShop()?.name ?? 'kirana'}`, () => {
      const s = kShop();
      if (s) openShop(this.host.ui, this.host.state, s);
    });
    const browse = () => {
      const s = this.current('clothes');
      if (s) this.host.openClothes(s);
    };
    spot('walkin_clothes_left', c, -c.hx + 1.2, -0.5, 1.8, () => 'Browse the shirts', browse);
    spot('walkin_clothes_right', c, c.hx - 1.2, -1.5, 1.8, () => 'Browse the kurtas and dresses', browse);
    spot('walkin_clothes_trial', c, -c.hx + 2.6, 3.7, 1.4, () => 'Trial room: try clothes on', browse);
    spot('walkin_clothes_counter', c, 3.3, -2.5, 1.8, () => 'Pay at the counter', browse);
  }

  /** One shopkeeper per room, made on the first visit and kept. */
  private spawnKeeper(layout: ShopLayout) {
    if (this.keepers.has(layout)) return;
    this.keepers.add(layout);
    const room = this.rooms[layout];
    AnimatedCharacter.create(this.host.lib, layout === 'kirana' ? 'm_shirt' : 'f_dress').then((body) => {
      body.root.position.copy(layout === 'kirana' ? room.world(-0.6, -1.9) : room.world(3.3, -4.2));
      body.setAction('idle2');
      this.host.scene.add(body.root);
    }).catch(() => this.keepers.delete(layout));
  }
}
