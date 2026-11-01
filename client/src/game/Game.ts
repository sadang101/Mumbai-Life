import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { JOB_BY_ID, NET_SEND_HZ, formatClock, toGameTime, type PlayerPublic, type ServerMsg } from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import { Input } from '../engine/Input.ts';
import { Physics } from '../engine/Physics.ts';
import type { Connection } from '../net/Connection.ts';
import { CameraRig } from '../player/CameraRig.ts';
import { LocalPlayer } from '../player/LocalPlayer.ts';
import { RemotePlayer } from '../player/RemotePlayer.ts';
import { registerApps } from '../ui/apps.ts';
import { DialogueUI } from '../ui/Dialogue.ts';
import { Hud, type MarkerInfo } from '../ui/Hud.ts';
import { LifeHud } from '../ui/LifeHud.ts';
import { MapRenderer } from '../ui/MapRenderer.ts';
import { Modal, kindLabel, openChoice, openInventory, openKitchen, openShop } from '../ui/Panels.ts';
import { Phone } from '../ui/Phone.ts';
import { ChunkManager } from '../world/ChunkManager.ts';
import { ChawlInterior } from '../world/Interior.ts';
import type { Manifest, Overview } from '../world/mapTypes.ts';
import { createMaterials } from '../world/materials.ts';
import { DayNight } from '../world/Sky.ts';
import { Interactions } from './Interactions.ts';
import { DeliveryJob, openOfficeGame, openStallGame } from './jobs.ts';
import { PlacesData } from './PlacesData.ts';
import { PlayerState } from './PlayerState.ts';
import type { Quality } from './quality.ts';
import { StoryDirector } from './StoryDirector.ts';
import { Transport } from './Transport.ts';
import { registerTransportApps } from '../ui/transportApps.ts';
import { RoadNetwork } from '../world/RoadNetwork.ts';
import { Traffic } from '../world/Traffic.ts';
import { Crowd } from '../world/Crowd.ts';
import { Trains } from '../world/Trains.ts';
import { setVehicleNight } from '../world/vehicleModels.ts';
import type { RailLineData } from '@ml/shared';

type Welcome = Extract<ServerMsg, { t: 'welcome' }>;

const COLORS: Record<string, string> = { sarang: '#4ea8ff', anna: '#ff6fae' };
const SHOP_COLOR: Record<string, string> = { kirana: '#2a9d8f', restaurant: '#e76f51', udupi: '#e76f51', irani_cafe: '#bc6c25', fatima_stall: '#f4a261' };

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private physics!: Physics;
  private input: Input;
  private chunks!: ChunkManager;
  private sky!: DayNight;
  private mats = createMaterials();
  private player!: LocalPlayer;
  private rig!: CameraRig;
  private remotes = new Map<string, RemotePlayer>();
  private remotePending = new Set<string>();
  readonly lib = new AvatarLibrary();
  private players = new Map<string, PlayerPublic>();
  private hud!: Hud;
  private life!: LifeHud;
  private phone!: Phone;
  private dialogue!: DialogueUI;
  private water!: THREE.Mesh;
  private clock = new THREE.Clock();
  private composer?: EffectComposer;
  private bloom?: UnrealBloomPass;
  private sendAcc = 0;
  private elapsed = 0;
  private me: PlayerPublic;
  private stationNames: Manifest['stations'];
  private lastArea = '';
  private areaCheck = 0;

  readonly state: PlayerState;
  private places = new PlacesData();
  private inter = new Interactions();
  private story!: StoryDirector;
  private interior!: ChawlInterior;
  private delivery!: DeliveryJob;
  private trains!: Trains;
  private roads!: RoadNetwork;
  private traffic!: Traffic;
  private transport!: Transport;
  private crowd!: Crowd;
  private objMarker!: THREE.Group;
  private focusTarget: THREE.Vector3 | null = null;
  private traveling = false;
  private activity: string | undefined;
  private wasInside = false;
  /** Last outdoor position: chunks stay loaded around it while indoors. */
  private outdoor = new THREE.Vector3();

  constructor(
    private canvas: HTMLCanvasElement,
    private ui: HTMLElement,
    private conn: Connection,
    private welcome: Welcome,
    private manifest: Manifest,
    private overview: Overview,
    private quality: Quality,
  ) {
    this.me = welcome.you;
    this.stationNames = manifest.stations;
    this.state = new PlayerState(conn, welcome.save, welcome.partnerSave);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = quality.shadowMapSize > 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.3, 5000);
    this.input = new Input(canvas, ui);
    window.addEventListener('resize', () => this.resize());
  }

  private get partnerId() {
    return this.me.id === 'sarang' ? 'anna' : 'sarang';
  }

  private get partnerName() {
    return this.players.get(this.partnerId)?.displayName ?? (this.partnerId === 'anna' ? 'Anna' : 'Sarang');
  }

  async init(onProgress: (f: number, label: string) => void) {
    onProgress(0.03, 'Starting physics…');
    this.physics = await Physics.create();
    onProgress(0.06, 'Loading people…');
    const [, , rail, roads, landmarks] = await Promise.all([
      this.lib.init(this.renderer.capabilities.getMaxAnisotropy() > 4 ? 4 : 1),
      this.places.load(),
      fetch('/map/rail.json').then((r) => r.json() as Promise<RailLineData[]>),
      RoadNetwork.load(),
      fetch('/map/landmarks.json').then((r) => r.json() as Promise<{ k: string; n?: string; x: number; z: number }[]>),
    ]);
    this.roads = roads;
    this.landmarks = landmarks;
    this.trains = new Trains(rail, this.quality.shadowMapSize > 0);
    this.scene.add(this.trains.group);
    this.traffic = new Traffic(roads, this.quality.name === 'high' ? 60 : this.quality.name === 'medium' ? 40 : 22, this.quality.shadowMapSize > 0);
    this.scene.add(this.traffic.group);

    this.sky = new DayNight(this.scene, this.renderer, this.quality.shadowMapSize);
    // Soft image-based lighting so PBR materials (glass, metal, skin) pick up reflections.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    if (this.quality.bloom) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.6, 0.5, 0.9);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.chunks = new ChunkManager(this.manifest, this.mats, this.physics, {
      radius: this.quality.chunkRadius,
      detailDistance: this.quality.detailDistance,
      shadows: this.quality.shadowMapSize > 0,
      trees: true,
    });
    this.scene.add(this.chunks.root);
    this.interior = new ChawlInterior(this.physics);
    this.scene.add(this.interior.group);

    // Endless sea under everything; land meshes sit above it.
    const wg = new THREE.PlaneGeometry(6000, 6000, 1, 1);
    wg.rotateX(-Math.PI / 2);
    const uv = wg.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6000, uv.getY(i) * 6000);
    this.water = new THREE.Mesh(wg, this.mats.water);
    this.water.position.y = -0.7;
    this.water.receiveShadow = true;
    this.scene.add(this.water);

    // Start where the server says we were; new players spawn near Dadar station.
    const save = this.welcome.save;
    const isNew = save.lastSeen === 0;
    const start = new THREE.Vector3(...(isNew ? this.manifest.spawn : save.position));
    const startsInside = this.interior.contains(start);
    this.outdoor.copy(startsInside ? this.places.pos('chawl_gate', this.me.id) ?? start : start);
    onProgress(0.1, 'Loading Mumbai…');
    await this.chunks.preload(this.outdoor.x, this.outdoor.z, (f) => onProgress(0.1 + f * 0.85, 'Loading Mumbai…'));

    const myBody = await AnimatedCharacter.create(this.lib, this.me.id, true);
    this.player = new LocalPlayer(this.physics, myBody, start, save.yaw);
    this.player.onMessage = (t) => this.hud.toast(t);
    this.scene.add(this.player.character.root);
    this.rig = new CameraRig(this.camera, this.physics);
    this.rig.yaw = save.yaw;
    this.physics.step(1 / 60);

    const map = new MapRenderer(this.overview, this.manifest);
    this.hud = new Hud(this.ui, map, this.input.touch);
    this.life = new LifeHud(this.ui, this.input.touch);
    this.dialogue = new DialogueUI(this.ui);
    this.phone = new Phone(this.ui, map, this.input.touch);
    this.phone.markers = () => this.markers();
    this.phone.extraMarkers = () => this.mapMarkers();
    this.phone.onToast = (t) => this.hud.toast(t);
    this.phone.onAppOpen = (id) => this.state.act({ k: 'story', ev: { k: 'app', app: id } }, true);
    this.phone.onOpenChange = (open) => {
      this.refreshInput();
      if (open) this.input.releasePointer();
    };
    this.hud.onChat = (text) => {
      if (import.meta.env.DEV && text.startsWith('/tp ')) return this.devTeleport(text.slice(4));
      this.conn.send({ t: 'chat', text });
    };
    this.hud.onChatOpenChange = (open) => {
      this.refreshInput();
      if (open) this.input.releasePointer();
    };
    this.life.onUse = () => this.use();
    this.life.onWake = () => this.state.act({ k: 'sleep', on: false });

    this.delivery = new DeliveryJob(this.state, this.places, this.inter, () => this.player.position, (t) => this.life.notify(t, 'info'));
    const delivery = this.delivery;
    registerApps(this.phone, {
      state: this.state,
      me: this.me.id,
      meName: this.me.displayName,
      partnerId: this.partnerId,
      partnerName: this.partnerName,
      gameMinutes: () => this.conn.gameMinutes(),
      nearAtm: () => this.places.atms.some((a) => Math.hypot(a.x - this.player.position.x, a.z - this.player.position.z) < 6),
      delivery: { get online() { return delivery.online; }, toggle: () => delivery.toggle(), status: () => delivery.status() },
      shift: (on) => this.shift(on),
      shiftHint: () => this.shiftHint(),
    });

    this.story = new StoryDirector(
      {
        scene: this.scene,
        ui: this.ui,
        me: this.me.id,
        meName: this.me.displayName,
        partnerName: this.partnerName,
        player: () => this.player.position,
        partnerPos: () => this.remotes.get(this.partnerId)?.position.clone() ?? null,
        gameMinutes: () => this.conn.gameMinutes(),
        busy: () => this.traveling || Modal.isOpen || this.phone.open || this.state.save.sleeping,
        focusCamera: (t) => (this.focusTarget = t),
        setInputEnabled: (on) => {
          this.dialogueLock = !on;
          this.refreshInput();
        },
        toast: (t) => this.hud.toast(t),
        groundAt: (x, z, fromY) => this.groundAt(x, z, fromY),
      },
      this.lib, this.state, this.places, this.inter, this.dialogue,
    );

    this.transport = new Transport({
      scene: this.scene, physics: this.physics, player: this.player, rig: this.rig, input: this.input, state: this.state,
      inter: this.inter, trains: this.trains, roads: this.roads, traffic: this.traffic,
      notify: (t, k) => this.life.notify(t, k ?? 'info'),
      groundAt: (x, z, y) => this.groundAt(x, z, y),
      gameMinutes: () => this.conn.gameMinutes(),
    });
    registerTransportApps(this.phone, {
      state: this.state, me: this.me.id, places: this.places, transport: this.transport, trains: this.trains,
      stations: this.manifest.stations, gameMinutes: () => this.conn.gameMinutes(), player: () => this.player.position,
    });
    this.traffic.obstacles = () => {
      const out = [this.player.position];
      for (const r of this.remotes.values()) out.push(r.position);
      return out;
    };
    const crowdOpts = this.quality.name === 'high' ? { max: 240, near: 20, variants: 10, drawRange: 120 } : this.quality.name === 'medium' ? { max: 150, near: 12, variants: 6, drawRange: 95 } : { max: 70, near: 6, variants: 4, drawRange: 70 };
    const policePosts = this.landmarks.filter((l) => l.k === 'police').map((l) => new THREE.Vector3(l.x, 0, l.z));
    const ps = this.places.pos('police_station', this.me.id);
    if (ps) policePosts.push(ps);
    for (const st of this.manifest.stations) if (/Dadar|CSMT|Churchgate|Bandra/.test(st.n)) policePosts.push(new THREE.Vector3(st.x, 0, st.z));
    this.crowd = new Crowd(
      this.lib, this.roads, this.inter, (x, z, y) => this.groundAt(x, z, y),
      this.manifest.stations.filter((s) => s.k === 'rail'), policePosts, crowdOpts,
    );
    this.crowd.avoid = () => {
      const out = [this.player.position];
      for (const r of this.remotes.values()) out.push(r.position);
      return out;
    };
    this.crowd.onTalk = (name, line) => this.life.notify(name + ': "' + line + '"', 'info');
    this.scene.add(this.crowd.group);
    // Bake crowd animations in the background after the city is up
    setTimeout(() => this.crowd.init().catch((e) => console.warn('crowd init failed', e)), 500);
    this.buildObjectiveMarker();
    this.registerInteractions();
    this.state.onNotify = (text, kind) => this.life.notify(text, kind);
    this.state.onTeleport = (p) => this.travel(new THREE.Vector3(...p));
    this.state.onChange(() => this.onStateChange());
    this.onStateChange();

    for (const p of this.welcome.players) this.players.set(p.id, p);
    for (const s of this.welcome.snaps) this.ensureRemote(s.id)?.push(s);
    this.hud.setPartner(this.partner());
    this.wireNet();

    if (isNew) this.hud.toast(`Welcome to Mumbai, ${this.me.displayName}. You've arrived at Dadar.`, 5000);
    else this.hud.toast(`Welcome back, ${this.me.displayName}.`);
    onProgress(1, 'Ready');
  }

  private dialogueLock = false;
  private landmarks: { k: string; n?: string; x: number; z: number }[] = [];

  private refreshInput() {
    this.input.enabled = !this.phone?.open && !this.hud?.chatOpen && !this.dialogueLock && !Modal.isOpen && !this.state.save.sleeping;
  }

  private onStateChange() {
    const s = this.state.save;
    this.hud?.setMoney(s.money);
    if (this.life) {
      this.life.setNeeds(s.needs);
      this.life.setSleeping(s.sleeping, s.sleeping ? 'Energy ' + Math.round(s.needs.energy) + '%' : '');
    }
    this.refreshInput();
  }

  // ------------------------------------------------------------------ interactions
  private registerInteractions() {
    const me = this.me.id;
    // Shops and food stalls
    for (const shop of this.places.shops) {
      this.inter.addStatic({
        id: `shop_${shop.id}`,
        pos: new THREE.Vector3(shop.x, 0, shop.z),
        radius: 4,
        label: () => {
          if (shop.hours) {
            const h = toGameTime(this.conn.gameMinutes()).hour;
            if (h < shop.hours[0] || h >= shop.hours[1]) return `${shop.name} (closed)`;
          }
          return `${shop.name} · ${kindLabel(shop.kind)}`;
        },
        act: () => openShop(this.ui, this.state, shop),
      });
    }
    for (const atm of this.places.atms) {
      this.inter.addStatic({
        id: `atm_${atm.id}`,
        pos: new THREE.Vector3(atm.x, 0, atm.z),
        radius: 3,
        label: () => `ATM · ${atm.name}`,
        act: () => this.phone.toggle('bank'),
      });
    }
    // Chawl: street door, interior doors, bed, stove, bathroom, terrace
    const gate = this.places.pos('chawl_gate', me);
    const spots = this.interior.spots;
    if (gate) {
      this.inter.addStatic({
        id: 'chawl_enter', pos: gate, radius: 3.5, priority: 2,
        label: () => (this.state.save.flags.has_home || this.state.save.quests.p2_room ? 'Enter Shanti Niwas' : null),
        act: () => this.travel(spots.entrance.clone().add(new THREE.Vector3(0.8, 0, 0))),
      });
    }
    this.inter.addStatic({
      id: 'chawl_exit', pos: spots.entrance, radius: 2.2,
      label: () => 'Go down to the street',
      act: () => gate && this.travel(gate.clone().add(new THREE.Vector3(1.5, 0, 1.5))),
    });
    const terrace = this.places.pos('terrace', me);
    this.inter.addStatic({
      id: 'chawl_terrace_up', pos: spots.terraceStairs, radius: 1.8,
      label: () => (terrace ? 'Go up to the terrace' : null),
      act: () => terrace && this.travel(terrace.clone().add(new THREE.Vector3(0, 0.3, 0))),
    });
    if (terrace) {
      this.inter.addStatic({
        id: 'chawl_terrace_down', pos: terrace, radius: 4,
        label: () => 'Go downstairs',
        act: () => this.travel(spots.terraceStairs.clone().add(new THREE.Vector3(1.2, 0, -0.6))),
      });
    }
    this.inter.addStatic({
      id: 'bathroom', pos: spots.bathroom, radius: 1.8,
      label: () => 'Take a bath (common bathroom)',
      act: () => this.life.fade(async () => { await this.state.act({ k: 'shower' }); }, 700),
    });
    const mine = spots.rooms[me as 'sarang' | 'anna'];
    const theirs = spots.rooms[this.partnerId as 'sarang' | 'anna'];
    this.inter.addStatic({
      id: 'bed', pos: mine.bed, radius: 1.8,
      label: () => (this.state.save.sleeping ? null : 'Sleep'),
      act: () => this.sleep(),
    });
    this.inter.addStatic({
      id: 'stove', pos: mine.stove, radius: 1.8,
      label: () => 'Cook',
      act: () => openKitchen(this.ui, this.state, (mins) => this.life.notify(`Cooking took ${mins} minutes. Smells amazing.`, 'info')),
    });
    this.inter.addStatic({
      id: 'neighbour_bed', pos: theirs.bed, radius: 1.6,
      label: () => `${this.partnerName}'s room`,
      act: () => this.hud.toast(`Not your bed. ${this.partnerName} would not be pleased.`),
    });
    // Petrol pumps (only useful while driving)
    for (const l of this.landmarks) {
      if (l.k !== 'fuel') continue;
      this.inter.addStatic({
        id: 'pump_' + l.x + '_' + l.z, pos: new THREE.Vector3(l.x, 0, l.z), radius: 14, priority: 5,
        label: () => (this.transport.driving ? 'Fill petrol at ' + (l.n ?? 'petrol pump') + ' (Rs 105/L)' : null),
        act: () => this.transport.refuelHere(),
      });
    }
    // Talk to the other player when a co-op step needs it
    this.inter.set({
      id: 'partner_talk', pos: new THREE.Vector3(), radius: 3.5, priority: 3,
      track: () => this.remotes.get(this.partnerId)?.position ?? null,
      label: () => this.story.partnerTalkLabel(),
      act: () => this.story.talkToPartner(),
    });
    // Workplaces: start/stop shifts on site
    for (const job of ['stall_helper', 'office_clerk']) {
      const place = JOB_BY_ID[job].place!;
      const pos = this.places.pos(place, me);
      if (!pos) continue;
      this.inter.addStatic({
        id: `work_${job}`, pos: pos.clone().add(new THREE.Vector3(-1.2, 0, 0.8)), radius: 3, priority: 3,
        label: () => {
          if (this.state.save.job.id !== job) return null;
          return this.state.save.job.onShift ? 'Continue working' : `Start shift (${JOB_BY_ID[job].name})`;
        },
        act: () => this.shift(true),
      });
    }
  }

  private use() {
    const i = this.inter.current;
    if (!i || this.traveling) return;
    this.input.releasePointer();
    i.act();
  }

  private shiftHint() {
    const job = this.state.save.job.id ? JOB_BY_ID[this.state.save.job.id] : null;
    if (!job?.place || !job.hours) return '';
    return `Go to ${this.places.name(job.place)} between ${job.hours[0]}:00 and ${job.hours[1]}:00 to work.`;
  }

  private async shift(on: boolean) {
    const s = this.state.save;
    const job = s.job.id ? JOB_BY_ID[s.job.id] : null;
    if (!job?.place) return;
    if (on) {
      const pos = this.places.pos(job.place, this.me.id);
      if (pos && pos.distanceTo(this.player.position) > 25) {
        this.life.notify(`You need to be at ${this.places.name(job.place)} to work.`, 'warn');
        return;
      }
      if (!s.job.onShift) {
        const r = await this.state.act({ k: 'shift', on: true });
        if (!r.ok) return;
      }
      this.phone.setOpen(false);
      const end = () => this.state.act({ k: 'shift', on: false });
      if (job.id === 'stall_helper') openStallGame(this.ui, this.state, end).onClose = () => this.refreshInput();
      else if (job.id === 'office_clerk') openOfficeGame(this.ui, this.state, end).onClose = () => this.refreshInput();
      this.refreshInput();
    } else {
      await this.state.act({ k: 'shift', on: false });
    }
  }

  private async sleep() {
    const r = await this.state.act({ k: 'sleep', on: true }, true);
    if (!r.ok) this.life.notify(r.msg ?? 'You can\'t sleep now', 'warn');
    else this.life.notify(this.remotes.size ? `Sleeping. Time speeds up once ${this.partnerName} is asleep too.` : 'Sleeping. Time flies…', 'info');
  }

  /** Top of the walkable surface below (x, fromY, z); 0 if nothing is there yet. */
  groundAt(x: number, z: number, fromY = 4) {
    // Ignore the player's own capsule (it rides along with vehicles) and hits at the ray start
    // (the probe began inside something), either of which would report "ground" above us.
    const d = this.physics.castRay(x, fromY, z, 0, -1, 0, fromY + 6, this.player?.collider);
    if (d < 0.05 || d >= fromY + 6) return 0;
    return fromY - d;
  }

  /** Fade out, move (loading the city around the destination first), fade in. */
  async travel(to: THREE.Vector3) {
    if (this.traveling) return;
    this.traveling = true;
    await this.life.fade(async () => {
      if (!this.interior.contains(to)) {
        this.outdoor.copy(to);
        await this.chunks.preload(to.x, to.z);
      }
      this.physics.step(1 / 60);
      const y = this.groundAt(to.x, to.z, to.y + 2.5);
      this.player.teleport(new THREE.Vector3(to.x, Math.max(y, to.y) + 0.05, to.z));
      this.physics.step(1 / 60);
    });
    this.traveling = false;
  }

  // ------------------------------------------------------------------ objective marker
  private buildObjectiveMarker() {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffc233, transparent: true, opacity: 0.9, depthTest: false });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.9, 4), mat);
    cone.rotation.x = Math.PI;
    g.add(cone);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.06, 6, 32), mat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -2.6;
    g.add(ring);
    g.renderOrder = 30;
    g.visible = false;
    this.objMarker = g;
    this.scene.add(g);
  }

  private currentWaypoint() {
    const del = this.delivery.waypoint();
    if (del) return { title: 'Zappy Eats', text: del.label, pos: del.pos, extra: del.timer };
    const obj = this.story.objective();
    if (!obj) return null;
    return { title: obj.title, text: obj.text, pos: obj.pos, extra: obj.count ?? '' };
  }

  private mapMarkers() {
    const out: { x: number; z: number; color: string; label?: string }[] = [];
    const wp = this.currentWaypoint();
    if (wp?.pos && !this.interior.contains(wp.pos)) out.push({ x: wp.pos.x, z: wp.pos.z, color: '#ffc233', label: wp.text });
    const gate = this.places.pos('chawl_gate', this.me.id);
    if (gate && this.state.save.flags.has_home) out.push({ x: gate.x, z: gate.z, color: '#7cd67c', label: 'Home' });
    return out;
  }

  // ------------------------------------------------------------------ remote players
  private partner() {
    return [...this.players.values()].find((p) => p.id !== this.me.id);
  }

  /** Returns the remote player, starting an async avatar load the first time (snapshots before it's ready are skipped). */
  private ensureRemote(id: string) {
    if (id === this.me.id) return null;
    const r = this.remotes.get(id);
    if (r || this.remotePending.has(id)) return r ?? null;
    const info = this.players.get(id);
    if (!info) return null;
    this.remotePending.add(id);
    AnimatedCharacter.create(this.lib, id)
      .then((body) => {
        this.remotePending.delete(id);
        if (!this.players.get(id)?.online) return body.dispose();
        const rp = new RemotePlayer(info, body);
        this.remotes.set(id, rp);
        this.scene.add(body.root);
      })
      .catch((e) => {
        this.remotePending.delete(id);
        console.error('Could not load avatar', id, e);
      });
    return null;
  }

  private wireNet() {
    this.conn.on('snap', (m) => {
      for (const s of m.players) this.ensureRemote(s.id)?.push(s);
    });
    this.conn.on('presence', (m) => {
      this.players.set(m.player.id, m.player);
      this.hud.setPartner(this.partner());
      if (m.player.id === this.me.id) return;
      if (!m.player.online) {
        const r = this.remotes.get(m.player.id);
        if (r) {
          this.scene.remove(r.character.root);
          r.dispose();
          this.remotes.delete(m.player.id);
        }
        this.life.notify(`${m.player.displayName} went offline`, 'info');
      } else this.life.notify(`${m.player.displayName} is now online`, 'info');
    });
    this.conn.on('chat', (m) => {
      const from = this.players.get(m.from);
      if (from) this.hud.addChat(from, m.text);
    });
    this.conn.onClose = (reason) => {
      this.hud.toast(reason + ' Reload to reconnect.', 1e9);
      this.input.enabled = false;
    };
  }

  private markers(): MarkerInfo[] {
    const out: MarkerInfo[] = [
      { id: this.me.id, x: this.player.position.x, z: this.player.position.z, yaw: this.player.yaw, color: COLORS[this.me.id] },
    ];
    for (const r of this.remotes.values()) {
      out.push({ id: r.info.id, x: r.position.x, z: r.position.z, yaw: r.yaw, color: COLORS[r.info.id] });
    }
    return out;
  }

  private nearestArea() {
    if (this.interior.contains(this.player.position)) return 'Shanti Niwas Chawl';
    const p = this.player.position;
    let best = '', bd = Infinity;
    for (const s of this.stationNames) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < bd) { bd = d; best = s.n; }
    }
    return best ? `${best}${bd > 400 ? ' area' : ''}` : 'Mumbai';
  }

  start() {
    this.clock.start();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
  }

  /** Over-the-shoulder conversation shot framing the player and who they're talking to. */
  private updateFocusCamera(dt: number) {
    const t = this.focusTarget!;
    const p = this.player.position;
    const head = p.clone().setY(p.y + 1.6);
    const to = t.clone().setY(t.y + 1.55);
    const dir = to.clone().sub(head).setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const camPos = head.clone().addScaledVector(dir, -1.6).addScaledVector(side, 0.9).setY(head.y + 0.15);
    this.camera.position.lerp(camPos, 1 - Math.exp(-dt * 6));
    const look = head.clone().lerp(to, 0.7);
    this.camera.lookAt(look);
    // Face the speaker
    this.player.yaw = Math.atan2(dir.x, dir.z);
    this.player.character.root.rotation.y = this.player.yaw;
  }

  private frame() {
    this.renderer.info.reset();
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.elapsed += dt;
    const input = this.input;
    input.poll();
    const s = this.state.save;

    if (input.pressed('phone') && !this.dialogue.open) this.phone.toggle();
    if (input.pressed('map') && !this.dialogue.open) this.phone.toggle('mindicator');
    if (input.pressed('escape')) {
      if (Modal.isOpen) Modal.closeCurrent();
      else if (this.phone.open) this.phone.setOpen(false);
      this.refreshInput();
    }
    if (input.pressed('inventory') && !this.dialogue.open) openInventory(this.ui, this.state).onClose = () => this.refreshInput();
    const usePressed = input.pressed('use') && !this.dialogue.open && !Modal.isOpen;
    const skipPressed = input.pressed('skip') && !this.dialogue.open && !Modal.isOpen;
    let transportUse = false;
    if (usePressed) {
      if (this.transport.mode === 'walk' || this.inter.current?.id.startsWith('pump_')) this.use();
      else transportUse = true;
    }
    if (input.pressed('chat') && !this.hud.chatOpen && !this.phone.open) this.hud.openChat();
    if (input.pressed('view')) {
      this.rig.toggle();
      this.player.character.setFirstPerson(this.rig.mode === 'first');
      this.hud.crosshair.classList.toggle('show', this.rig.mode === 'first');
    }
    if (Modal.isOpen && input.enabled) this.refreshInput();
    if (!Modal.isOpen && !input.enabled && !this.phone.open && !this.hud.chatOpen && !this.dialogueLock && !s.sleeping) this.refreshInput();
    const look = input.takeLook();
    this.rig.look(look.x, look.y);
    this.transport.noteLook(look.x, look.y);
    this.rig.zoom(input.takeZoom());

    // Activity animation (phone out, sleeping...) shown on our character and sent to the partner
    const gm0 = this.conn.gameMinutes();
    this.trains.update(gm0, this.player.position, this.quality.name === 'low' ? 450 : 700);
    const carried = this.transport.update(dt, transportUse, skipPressed);
    if (!carried) {
      const activity: ActionName | null = this.phone.open ? 'phone_text' : null;
      this.player.character.setAction(activity);
      this.activity = activity ?? undefined;
      this.player.update(dt, input, this.rig.yaw, this.rig.mode === 'first');
    } else this.activity = this.transport.activity();
    this.physics.step(dt);
    for (const r of this.remotes.values()) r.update(dt);
    if (this.focusTarget) this.updateFocusCamera(dt);
    else if (!carried) this.rig.update(dt, this.player.position, this.player.character.height * 0.93, this.player.collider);

    // Inside or outside?
    const inside = this.interior.contains(this.player.position);
    if (inside !== this.wasInside) {
      this.wasInside = inside;
      this.interior.setActive(inside);
      this.water.visible = !inside;
    }
    if (inside) this.interior.update(dt);
    else this.outdoor.copy(this.player.position);
    this.traffic.update(dt, this.outdoor, !inside);
    this.crowd.update(dt, this.outdoor, this.conn.gameMinutes(), !inside);

    // World streaming
    this.chunks.update(this.outdoor.x, this.outdoor.z);
    this.water.position.x = Math.round(this.player.position.x / 40) * 40;
    this.water.position.z = Math.round(this.player.position.z / 40) * 40;
    this.mats.tickWater(this.elapsed);

    // Time of day
    const gm = this.conn.gameMinutes();
    this.sky.update(toGameTime(gm).dayFraction, this.player.position);
    this.mats.setNight(this.sky.night);
    setVehicleNight(this.sky.night);
    this.scene.environmentIntensity = inside ? 0.6 : 0.2 + 0.75 * (1 - this.sky.night);
    if (this.bloom) this.bloom.strength = 0.15 + 0.55 * this.sky.night;

    // Story, interactions, objective
    this.story.update(dt);
    this.inter.update(this.player.position);
    const busy = this.dialogue.open || Modal.isOpen || this.phone.open || s.sleeping || this.traveling || (this.transport.mode !== 'walk' && !this.inter.current?.id.startsWith('pump_'));
    this.life.setPrompt(busy ? null : this.inter.current ? this.inter.currentLabel : null, this.input.touch ? 'Tap' : 'E');
    const ts = this.transport.status();
    const tw = this.transport.waypoint();
    const wp = ts ? { title: ts.title, text: ts.text, pos: tw, extra: ts.extra } : this.currentWaypoint();
    if (wp) {
      const d = wp.pos ? wp.pos.distanceTo(this.player.position) : null;
      this.life.setTracker(wp.title, wp.text, d != null && d > 4 ? d : null, wp.extra);
      if (wp.pos && d! < 400 && d! > 3) {
        this.objMarker.visible = true;
        this.objMarker.position.copy(wp.pos).setY(wp.pos.y + 3.2 + Math.sin(this.elapsed * 3) * 0.2);
        this.objMarker.rotation.y += dt * 1.5;
      } else this.objMarker.visible = false;
    } else {
      this.life.setTracker(null, '', null);
      this.objMarker.visible = false;
    }

    // Network
    this.sendAcc += dt;
    if (this.sendAcc >= 1 / NET_SEND_HZ) {
      this.sendAcc = 0;
      const p = this.player.position;
      this.conn.send({ t: 'state', p: [p.x, p.y, p.z], r: this.player.yaw, a: this.player.anim, x: this.activity });
    }

    // HUD
    this.hud.setClock(gm, this.conn.clockRunning);
    this.areaCheck -= dt;
    if (this.areaCheck <= 0) {
      this.areaCheck = 1;
      this.lastArea = this.nearestArea();
      if (s.sleeping) this.life.setSleeping(true, `${formatClock(gm)} · Energy ${Math.round(s.needs.energy)}%`);
    }
    const [me, ...others] = this.markers();
    const extra = this.mapMarkers().map((m, i) => ({ id: `m${i}`, x: m.x, z: m.z, yaw: 0, color: m.color }));
    const shops = this.inter.near(this.player.position, 160).filter((i) => i.id.startsWith('shop_')).slice(0, 25);
    const shopDots = shops.map((i) => ({ id: i.id, x: i.pos.x, z: i.pos.z, yaw: 0, color: SHOP_COLOR[this.places.shops.find((sh) => `shop_${sh.id}` === i.id)?.kind ?? ''] ?? '#e9c46a', small: true }));
    this.hud.drawMinimap(me, [...shopDots, ...extra, ...others], this.rig.yaw, this.lastArea);
    this.phone.tick(gm);

    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    input.endFrame();
  }

  /** Dev only: "/tp Worli" (station or place name) or "/tp 120 -340" (x z). */
  devTeleport(arg: string) {
    const [a, b] = arg.trim().split(/\s+/);
    let x = Number(a), z = Number(b);
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      const q = arg.trim().toLowerCase();
      const place = this.places.pos(q, this.me.id);
      const s = this.manifest.stations.find((st) => st.n.toLowerCase().startsWith(q));
      if (place) { x = place.x + 1.5; z = place.z + 1.5; }
      else if (s) { x = s.x + 15; z = s.z; }
      else return this.hud.toast(`No place called ${arg}`);
    }
    this.travel(new THREE.Vector3(x, 1, z));
  }

  /** Debug info for the console: window.game.debug() */
  debug() {
    return {
      position: this.player.position.toArray().map((v) => +v.toFixed(1)),
      chunks: this.chunks.loadedCount,
      draws: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      gameTime: this.conn.gameMinutes(),
      interaction: this.inter.currentLabel,
      mode: this.transport.mode,
      traffic: this.traffic.count,
      crowd: this.crowd.population,
      trains: this.trains.current.length,
    };
  }
}
