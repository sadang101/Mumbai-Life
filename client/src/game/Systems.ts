import type * as THREE from 'three';
import { STOCK_BY_SYMBOL, type NewsItem } from '@ml/shared';
import type { PoseName } from '../characters/AnimatedCharacter.ts';
import type { Input } from '../engine/Input.ts';
import type { Connection } from '../net/Connection.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import type { RemotePlayer } from '../player/RemotePlayer.ts';
import { marketApp } from '../ui/marketApp.ts';
import { Modal } from '../ui/Panels.ts';
import type { Phone } from '../ui/Phone.ts';
import { CoupleLink } from './CoupleLink.ts';
import { CrimeClient } from './CrimeClient.ts';
import { Missions } from './Missions.ts';
import { Dining } from './Dining.ts';
import { ShopVisit } from './ShopVisit.ts';
import { Homes } from './Homes.ts';
import { Mall } from './Mall.ts';
import { Zappy } from './Zappy.ts';
import { Pets } from './Pets.ts';
import { Wedding } from './Wedding.ts';
import { Stalls } from '../world/Stalls.ts';
import { DockYard } from '../world/DockYard.ts';
import { StorySets } from '../world/StorySets.ts';
import { WeddingSets } from '../world/WeddingSets.ts';
import { PoliceOps } from './PoliceOps.ts';
import type { ShopPlace } from './PlacesData.ts';
import type { RoadNetwork } from '../world/RoadNetwork.ts';
import type { StepDef } from '@ml/shared';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Physics } from '../engine/Physics.ts';
import type { Crowd } from '../world/Crowd.ts';
import type { Interactions } from './Interactions.ts';
import { MarketClient } from './MarketClient.ts';
import type { PlayerState } from './PlayerState.ts';

/** What Game hands the client-side systems (market, couple links, and later NPC memory, crime, police, jail). */
export interface SystemsHost {
  ui: HTMLElement;
  conn: Connection;
  state: PlayerState;
  phone: Phone;
  me: string;
  partnerId: string;
  partnerName: string;
  scene: THREE.Scene;
  input: Input;
  inter: Interactions;
  notify(text: string, kind?: string): void;
  toast(text: string, ms?: number): void;
  player(): THREE.Vector3;
  localPlayer(): LocalPlayer;
  remote(): RemotePlayer | undefined;
  transportMode(): string;
  inside(p: THREE.Vector3): boolean;
  physics: Physics;
  lib: AvatarLibrary;
  crowd(): Crowd | undefined;
  groundAt(x: number, z: number, fromY?: number): number;
  place(id: string): THREE.Vector3 | null;
  touch: boolean;
  roads(): RoadNetwork | undefined;
  lockInput(on: boolean): void;
  playDialogue(id: string): void;
  /** Lets Missions place map targets for new step kinds on the story director. */
  objectiveTo(fn: (s: StepDef) => THREE.Vector3 | null): void;
  shops(): ShopPlace[];
  /** Every place from the map by id (for props that need more than a position, e.g. the chawl's door wall). */
  placesMap?: () => Record<string, import('./PlacesData.ts').Place>;
  /** Fade, move (loading the city around the destination first), fade in. */
  travel(to: THREE.Vector3): Promise<void> | void;
  /** The clothing-store panel for a brand (mall). */
  openClothes(shop: { id: string; name: string }): void;
  /** The character creator, used as the salon chair. */
  openSalon(): void;
  /** Halts the player's own vehicle (roadblocks). */
  stopVehicle(): void;
}

/**
 * Composition point for the systems built from docs/design (MARKET, SPRINT_STREETS §3, and later
 * NPC_MEMORY, CRIME_JAIL). Game constructs one of these and calls into it each frame.
 */
export class ClientSystems {
  readonly market: MarketClient;
  readonly couple: CoupleLink;
  readonly crime: CrimeClient;
  readonly missions: Missions;
  readonly dining: Dining;
  readonly shopVisit: ShopVisit;
  readonly homes: Homes;
  readonly mall: Mall;
  readonly zappy: Zappy;
  readonly pets: Pets;
  readonly wedding: Wedding;
  readonly stalls: Stalls;
  readonly dockYard: DockYard;
  readonly storySets: StorySets;
  readonly weddingSets: WeddingSets;
  readonly policeOps: PoliceOps;

  constructor(private host: SystemsHost) {
    this.market = new MarketClient(host.conn);
    host.phone.register('badhao', marketApp({
      state: host.state, market: this.market, gameMinutes: () => host.conn.gameMinutes(), partnerName: host.partnerName,
    }));
    this.market.onNews = (n) => this.onNews(n);
    this.couple = new CoupleLink({
      conn: host.conn, me: host.me, partnerName: host.partnerName, scene: host.scene, input: host.input, inter: host.inter,
      player: host.localPlayer, remote: host.remote, transportMode: host.transportMode, inside: host.inside, toast: (t) => host.toast(t),
    });
    this.crime = new CrimeClient({
      ui: host.ui, conn: host.conn, state: host.state, me: host.me, partnerId: host.partnerId, partnerName: host.partnerName,
      scene: host.scene, input: host.input, inter: host.inter, physics: host.physics, lib: host.lib, touch: host.touch,
      notify: host.notify, toast: host.toast, localPlayer: host.localPlayer, remote: host.remote, crowd: host.crowd,
      transportMode: host.transportMode, groundAt: host.groundAt, place: host.place,
    });
    this.missions = new Missions({
      ui: host.ui, conn: host.conn, state: host.state, phone: host.phone, scene: host.scene, lib: host.lib, me: host.me, partnerName: host.partnerName,
      roads: host.roads, player: host.player, remote: host.remote, place: host.place, groundAt: host.groundAt, notify: host.notify,
      lockInput: host.lockInput, playDialogue: host.playDialogue,
      // Scenery only: the ray must not stop at the player's own body (people are ignored by castRay already).
      castRay: (ox, oy, oz, dx, dy, dz, max) => host.physics.castRay(ox, oy, oz, dx, dy, dz, max, host.localPlayer().collider),
      placeDoor: (id) => host.placesMap?.()[id]?.door,
      clearCrowd: (at, radius = 13) => {
        const c = host.crowd();
        if (c) c.keepClear = at ? { x: at.x, z: at.z, r: radius } : null;
      },
    });
    host.objectiveTo((s) => this.missions.objectivePos(s));
    this.homes = new Homes({
      ui: host.ui, conn: host.conn, state: host.state, phone: host.phone, scene: host.scene, inter: host.inter, physics: host.physics,
      partnerName: host.partnerName, localPlayer: host.localPlayer, travel: host.travel, toast: (t) => host.toast(t), notify: host.notify,
      lockInput: host.lockInput, inputEnabled: () => host.input.enabled,
    });
    this.mall = new Mall({
      ui: host.ui, state: host.state, phone: host.phone, scene: host.scene, lib: host.lib, inter: host.inter, physics: host.physics,
      partnerName: host.partnerName, localPlayer: host.localPlayer, travel: host.travel, toast: (t) => host.toast(t), notify: host.notify,
      openClothes: host.openClothes, openSalon: host.openSalon, input: host.input, openPetShop: () => this.pets.openShop(),
    });
    this.pets = new Pets({
      ui: host.ui, conn: host.conn, state: host.state, me: host.me, partnerId: host.partnerId, scene: host.scene, lib: host.lib, inter: host.inter, partnerName: host.partnerName,
      localPlayer: host.localPlayer, remote: host.remote, transportMode: host.transportMode, groundAt: host.groundAt, place: host.place,
      insideHome: () => this.homes.insideId, homeDoor: (id) => this.homes.doorOf(id), gameMinutes: () => host.conn.gameMinutes(), toast: (t) => host.toast(t),
    });
    this.zappy = new Zappy({
      conn: host.conn, state: host.state, phone: host.phone, scene: host.scene, lib: host.lib, inter: host.inter, partnerName: host.partnerName,
      shops: host.shops, localPlayer: host.localPlayer, groundAt: host.groundAt, gameMinutes: () => host.conn.gameMinutes(), toast: (t) => host.toast(t),
      home: () => this.homes.homePos() ?? host.place('chawl_gate'),
    });
    this.wedding = new Wedding({ conn: host.conn, state: host.state, phone: host.phone, partnerName: host.partnerName });
    this.policeOps = new PoliceOps({
      ui: host.ui, conn: host.conn, scene: host.scene, physics: host.physics, lib: host.lib, me: host.me, roads: host.roads, localPlayer: host.localPlayer,
      groundAt: host.groundAt, transportMode: host.transportMode, stars: () => this.crime.myStars(), jailed: () => this.crime.isJailed(),
      dropConstables: (x, z, n) => this.crime.dropConstables(x, z, n), stopVehicle: () => host.stopVehicle(), toast: (t) => host.toast(t),
    });
    this.stalls = new Stalls(host.scene, host.physics, host.place, host.groundAt, { places: host.placesMap, shops: host.shops, roads: host.roads });
    this.dockYard = new DockYard(host.scene, host.physics, host.place, host.groundAt);
    this.storySets = new StorySets(host.scene, host.physics, host.place, host.groundAt, host.roads);
    this.weddingSets = new WeddingSets(host.scene, host.physics, host.place, host.groundAt, (q) => {
      const p = host.state.save.quests[q];
      return !!p && !p.done;
    });
    this.dining = new Dining({
      ui: host.ui, state: host.state, scene: host.scene, lib: host.lib, inter: host.inter, physics: host.physics, partnerName: host.partnerName,
      shops: host.shops, localPlayer: host.localPlayer, remote: host.remote, travel: host.travel, gameMinutes: () => host.conn.gameMinutes(),
      toast: (t) => host.toast(t),
    });
    this.shopVisit = new ShopVisit({
      ui: host.ui, state: host.state, scene: host.scene, lib: host.lib, inter: host.inter, physics: host.physics, shops: host.shops,
      travel: host.travel, gameMinutes: () => host.conn.gameMinutes(), toast: (t) => host.toast(t), openClothes: host.openClothes,
    });
    host.conn.send({ t: 'sync' });
  }

  /** Inside a room built off the map (restaurant, flat, mall, cinema, jail): the sun doesn't reach it. */
  indoors(p: THREE.Vector3) {
    return this.dining.indoors(p) || this.shopVisit.indoors(p) || this.homes.indoors(p) || this.mall.indoors(p) || this.crime.indoors(p);
  }

  /** A system that owns the camera this frame (scripted scenes). */
  cameraOverride(camera: THREE.PerspectiveCamera) {
    return this.missions.cameraOverride(camera) || this.homes.cameraOverride(camera);
  }

  /** Headlines about things you own or watch (or the whole market) pop up as notifications. */
  private onNews(n: NewsItem) {
    const p = this.host.state.save.portfolio;
    const mine = new Set([...Object.keys(p.holdings), ...p.watchlist, ...p.options.map((o) => o.underlying)]);
    const sectors = new Set([...mine].map((s) => STOCK_BY_SYMBOL[s]?.sector).filter(Boolean));
    if (n.targets.some((t) => t === 'ALL' || mine.has(t) || sectors.has(t as never))) this.host.notify(`📈 ${n.text}`, 'info');
  }

  /** Pose for our character from these systems (couple link, handover), or null. */
  localPose(): PoseName | null {
    return this.crime.localPose() ?? this.couple.localPose();
  }

  /** Moves our character when a system drives it (being led by the hand, being carried). True = skip normal movement. */
  drive(dt: number) {
    return this.couple.drive(dt) || this.dining.drive(dt) || this.mall.drive(dt);
  }

  /** Snapshot activity while driven. */
  activity() {
    return this.couple.activity() ?? this.dining.activity() ?? this.mall.activity();
  }

  /** "Give to <partner>" option for the bag. */
  giveOption() {
    return {
      label: `Give to ${this.host.partnerName}`,
      can: () => this.couple.canGive(),
      act: (item: string) => {
        // Close the bag so both of you can see the handover.
        Modal.closeCurrent();
        this.host.state.act({ k: 'give', item, qty: 1 });
      },
    };
  }

  /** After physics and remote players have updated. */
  update(dt: number) {
    this.couple.afterRemotes();
    this.couple.resetRemote();
    this.crime.update(dt, this.host.conn.gameMinutes());
    this.missions.update(dt);
    const mv = this.host.input.move;
    this.dining.update(dt, Math.hypot(mv.x, mv.y) > 0.5);
    this.homes.update();
    this.mall.update(dt, Math.hypot(mv.x, mv.y) > 0.5);
    this.zappy.update(dt);
    this.pets.update(dt);
    this.policeOps.update(dt);
    this.stalls.update(this.host.player());
    this.dockYard.update(this.host.player());
    this.storySets.update(this.host.player());
    this.weddingSets.update(this.host.player());
  }
}
