import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { N8AOPass } from 'n8ao';
import { createGradePass } from '../world/grade.ts';
import { FixedStep } from '../engine/FixedStep.ts';
import { CityEvents } from './CityEvents.ts';
import { Profiler } from '../engine/Profiler.ts';
import { initLoaders } from '../engine/loaders.ts';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { streetSpot, ACCOUNTS, DEFAULT_LOOK, INTERACTION_BY_ID, JOB_BY_ID, NET_SEND_HZ, formatClock, toGameTime, weatherAt, type Look, type PlayerPublic, type ServerMsg } from '@ml/shared';
import { AnimatedCharacter, type ActionName, type PoseName } from '../characters/AnimatedCharacter.ts';
import { CallManager, messagesApp, openClothes, openCreator, openInteractMenu, showAsk, showProposal, type SocialContext } from '../ui/social.ts';
import { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import { Input } from '../engine/Input.ts';
import { Sound } from '../engine/Sound.ts';
import { openPauseMenu } from '../ui/PauseMenu.ts';
import { rollCredits } from '../ui/Credits.ts';
import { Weather } from '../world/Weather.ts';
import { Landmarks } from '../world/landmarks/Landmarks.ts';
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
import { BigMap } from '../ui/BigMap.ts';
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
import { ClientSystems } from './Systems.ts';
import { WALK_IN } from './ShopVisit.ts';
import { setMenuStations } from '@ml/shared';
import { RoadNetwork } from '../world/RoadNetwork.ts';
import { Traffic } from '../world/Traffic.ts';
import { Crowd } from '../world/Crowd.ts';
import { Trains } from '../world/Trains.ts';
import { Railway } from '../world/Railway.ts';
import { layoutLines } from '../world/railLayout.ts';
import { loadVehicleModels, setVehicleNight } from '../world/vehicleModels.ts';
import { loadSocietyKit } from '../world/societyKit.ts';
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
  /** The full-screen map (minimap click or M). */
  private bigMap!: BigMap;
  private areaCheck = 0;

  readonly state: PlayerState;
  private places = new PlacesData();
  private inter = new Interactions();
  private story!: StoryDirector;
  private interior!: ChawlInterior;
  private delivery!: DeliveryJob;
  private trains!: Trains;
  private railway!: Railway;
  private roads!: RoadNetwork;
  private traffic!: Traffic;
  private transport!: Transport;
  private crowd!: Crowd;
  /** Market, NPC memory, crime, police and jail (client side). */
  private systems!: ClientSystems;
  private lookAtPartner = new THREE.Vector3();
  private lookAtMe = new THREE.Vector3();
  private objMarker!: THREE.Group;
  private focusTarget: THREE.Vector3 | null = null;
  private traveling = false;
  private activity: string | undefined;
  private wasInside = false;
  private sound = new Sound();
  private wasIndoors = false;
  /** Point lights of the rooms built off the map; each is only switched on near the player. */
  private roomLights: THREE.PointLight[] | null = null;
  private tmpLight = new THREE.Vector3();
  /** Seconds in a row below 45 fps / above 58 fps, for dynamic resolution. */
  private dynRes = { slow: 0, fast: 0 };
  private menuAt = 0;
  /** Last outdoor position: chunks stay loaded around it while indoors. */
  private outdoor = new THREE.Vector3();
  private calls!: CallManager;
  /** Fixed-timestep accumulator and the F3 frame profiler (PRINCIPLES.md A1, B1). */
  private fixed = new FixedStep();
  private cityEvents!: CityEvents;
  private prof: Profiler;
  private miniAcc = 1;
  private miniMarkers: { me: MarkerInfo; list: MarkerInfo[] } | null = null;
  private shopKind: Map<string, string> | null = null;
  private social!: SocialContext;
  /** Look currently shown on our own character (key), and the one we're building. */
  private lookKey = '';
  /** The end credits while they roll; creditsDue once the story is finished and they have not been seen. */
  private credits: { close(): void } | null = null;
  private creditsDue = false;
  /** Monsoon rain (shared/src/game/weather.ts decides it from the clock; flag `storm` forces it). */
  private weather!: Weather;
  /** Hand-built landmark models (Gateway, CSMT, ...); `landmarks` is the map's list of points of interest. */
  private sights!: Landmarks;
  private rainNow = 0;
  private lookBuild: Promise<void> = Promise.resolve();
  private remoteLooks = new Map<string, string>();
  /** Character-creator / try-on camera: orbit in front of the player. */
  private showcase: { yaw: number; orbit?: number } | null = null;
  /** A player interaction (hug, dance...) playing on our character until `until`. */
  private emote: { kind: string; until: number; pose?: PoseName; action?: ActionName } | null = null;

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
    this.state = new PlayerState(conn, welcome.save, welcome.partnerSave, welcome.shared);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    initLoaders(this.renderer);
    this.renderer.shadowMap.enabled = quality.shadowMapSize > 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.3, 5000);
    this.input = new Input(canvas, ui);
    this.prof = new Profiler(ui);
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
      loadVehicleModels(),
      loadSocietyKit(),
    ]);
    this.roads = roads;
    // Restaurant price tiers follow the neighbourhood (nearest station).
    setMenuStations(this.manifest.stations.filter((s) => s.k === 'rail'));
    this.landmarks = landmarks;
    // Each line on its own pair of tracks, with stations where the trains stop (Railway.ts).
    const laid = layoutLines(rail);
    this.trains = new Trains(laid.lines, this.quality.shadowMapSize > 0);
    this.scene.add(this.trains.group);
    this.railway = new Railway(laid.lines, laid.index, this.physics, this.mats, this.quality.shadowMapSize > 0, (id, dir) => this.trains.profile(id, dir));
    this.scene.add(this.railway.group);
    this.traffic = new Traffic(roads, this.quality.name === 'high' ? 60 : this.quality.name === 'medium' ? 40 : 22, this.quality.shadowMapSize > 0);
    this.scene.add(this.traffic.group);

    this.sky = new DayNight(this.scene, this.renderer, this.quality.shadowMapSize);
    this.weather = new Weather(this.scene, this.quality);
    this.sights = new Landmarks(this.scene, this.physics, { shadows: this.quality.shadowMapSize > 0, quality: this.quality.name });
    // Soft image-based lighting so PBR materials (glass, metal, skin) pick up reflections.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    if (this.quality.bloom) {
      // The composer renders off-screen, which skips the canvas's built-in antialiasing; an MSAA target keeps edges smooth.
      const pr = this.renderer.getPixelRatio();
      const target = new THREE.WebGLRenderTarget(window.innerWidth * pr, window.innerHeight * pr, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, target);
      // Ambient occlusion: soft contact shadows under kerbs, in shop doorways and between buildings.
      const ao = new N8AOPass(this.scene, this.camera, window.innerWidth, window.innerHeight);
      ao.configuration.aoRadius = 2.2;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.4;
      ao.setQualityMode('Low');
      ao.configuration.halfRes = true;
      ao.configuration.depthAwareUpsampling = true;
      ao.configuration.gammaCorrection = false;
      this.composer.addPass(ao);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.6, 0.5, 0.9);
      this.composer.addPass(this.bloom);
      this.composer.addPass(createGradePass());
      this.composer.addPass(new OutputPass());
    }
    this.chunks = new ChunkManager(this.manifest, this.mats, this.physics, {
      radius: this.quality.chunkRadius,
      detailDistance: this.quality.detailDistance,
      shadows: this.quality.shadowMapSize > 0,
      trees: true,
      solidRoofs: new Set([this.places.places.chawl_gate?.building].filter((b): b is number => typeof b === 'number')),
      railCorridor: (x, z, r) => this.railway.near(x, z, r),
      onRoad: (x, z, m, walk) => this.roads.onCarriageway(x, z, -1, m, walk),
      insideBuilding: (x, z, m) => this.chunks.insideBuilding(x, z, m),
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
    // The server picks the arrival point for new players (Dadar for Sarang, CSMT for Anna).
    const start = new THREE.Vector3(...(save.position ?? this.manifest.spawn));
    const startsInside = this.interior.contains(start);
    this.outdoor.copy(startsInside ? this.places.pos('chawl_gate', this.me.id) ?? start : start);
    onProgress(0.1, 'Loading Mumbai…');
    await this.chunks.preload(this.outdoor.x, this.outdoor.z, (f) => onProgress(0.1 + f * 0.85, 'Loading Mumbai…'));

    const myLook = save.look ?? DEFAULT_LOOK[this.me.id];
    this.lookKey = JSON.stringify(myLook);
    const myBody = await AnimatedCharacter.fromLook(this.lib, myLook);
    this.player = new LocalPlayer(this.physics, myBody, start, save.yaw);
    this.player.onMessage = (t) => this.hud.toast(t);
    this.player.climbPath = (x, y, z, yaw) => this.chunks.balconyClimb(x, y, z, yaw);
    this.player.onGotUp = () => this.hud.toast('You pick yourself up. Nothing broken, just your pride.', 3500);
    this.scene.add(this.player.character.root);
    this.rig = new CameraRig(this.camera, this.physics);
    this.rig.inside = (x, z) => this.chunks.insideBuilding(x, z, 0);
    this.rig.yaw = save.yaw;
    try {
      this.rig.lookSpeed = Math.max(0.3, Math.min(2.5, Number(localStorage.getItem('ml.look') ?? 1) || 1));
      this.rig.invertY = localStorage.getItem('ml.invertY') === '1';
    } catch {
      /* private mode */
    }
    this.physics.step(1 / 60);

    const map = new MapRenderer(this.overview, this.manifest);
    this.hud = new Hud(this.ui, map, this.input.touch);
    this.life = new LifeHud(this.ui, this.input.touch);
    this.life.onNote = (kind) => this.sound.cue(kind);
    const gear = document.createElement('button');
    gear.className = 'menu-btn';
    gear.title = 'Menu (Esc)';
    gear.textContent = '⚙';
    gear.onclick = () => this.openMenu();
    this.ui.appendChild(gear);
    this.input.onLockLost = () => this.openMenu();
    this.dialogue = new DialogueUI(this.ui);
    this.dialogue.onAnyLine = () => this.sound.cue('talk');
    this.phone = new Phone(this.ui, map, this.input.touch);
    this.bigMap = new BigMap(this.ui, map, () => this.markers(), () => this.mapMarkers(), () => this.lastArea);
    this.bigMap.onOpenChange = (open) => {
      if (open) {
        this.phone.setOpen(false);
        this.input.releasePointer();
      }
      this.refreshInput();
    };
    this.hud.onMapClick = () => this.bigMap.setOpen(true);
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
      // Dev: fall over (a shove from behind), to try the ragdoll.
      if (import.meta.env.DEV && text.trim() === '/ragdoll') {
        const f = new THREE.Vector3(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
        return this.player.knockDown(f.multiplyScalar(5).setY(2.5));
      }
      this.conn.send({ t: 'chat', text });
    };
    this.hud.onChatOpenChange = (open) => {
      this.refreshInput();
      if (open) this.input.releasePointer();
    };
    this.calls = new CallManager(this.ui, this.conn, this.partnerName);
    this.calls.onToast = (t) => this.hud.toast(t, 3500);
    this.social = {
      state: this.state, conn: this.conn, me: this.me.id, partnerId: this.partnerId, partnerName: this.partnerName,
      partnerOnline: () => !!this.players.get(this.partnerId)?.online, calls: this.calls,
    };
    this.phone.register('messages', messagesApp(this.social));
    this.state.onMessage = (m) => {
      if (m.from === this.me.id) return;
      if (!(this.phone.open && this.phone.currentApp === 'messages')) this.life.notify(`💬 ${this.partnerName}: ${m.text.slice(0, 80)}`, 'info');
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
      partnerOnline: () => !!this.partner()?.online,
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
        busy: () => this.traveling || Modal.isOpen || this.phone.open || this.bigMap.open || this.state.save.sleeping,
        focusCamera: (t) => (this.focusTarget = t),
        // A spot a story character may stand on: not inside (or hugging) a building, not in the traffic.
        standable: (x, z) => !this.chunks.insideBuilding(x, z, 0.45) && !this.roads.onCarriageway(x, z, -1, 0.1),
        setInputEnabled: (on) => {
          this.dialogueLock = !on;
          this.refreshInput();
        },
        toast: (t) => this.hud.toast(t),
        groundAt: (x, z, fromY) => this.groundAt(x, z, fromY),
      },
      this.lib, this.state, this.places, this.inter, this.dialogue,
    );
    // Street encounters (server-run, MISSIONS.md §5).
    this.cityEvents = new CityEvents({
      scene: this.scene, lib: this.lib, conn: this.conn, state: this.state, inter: this.inter,
      player: () => this.player.position,
      groundAt: (x, z, y) => this.groundAt(x, z, y),
      focusCamera: (t) => (this.focusTarget = t),
      runDialogue: (d) => this.story.runDialogue(d, null, false),
      busy: () => this.story.busyTalking || this.dialogue.open || Modal.isOpen || this.transport.mode !== 'walk',
    });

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
    this.systems = new ClientSystems({
      ui: this.ui, conn: this.conn, state: this.state, phone: this.phone, me: this.me.id, partnerId: this.partnerId, partnerName: this.partnerName,
      notify: (t, k) => this.life.notify(t, k ?? 'info'), toast: (t, ms) => this.hud.toast(t, ms), player: () => this.player.position,
      scene: this.scene, input: this.input, inter: this.inter, localPlayer: () => this.player, remote: () => this.remotes.get(this.partnerId),
      transportMode: () => this.transport.mode, inside: (p) => this.interior.contains(p),
      physics: this.physics, lib: this.lib, crowd: () => this.crowd, groundAt: (x, z, y) => this.groundAt(x, z, y),
      place: (id) => this.places.pos(id, this.me.id), touch: this.input.touch,
      roads: () => this.roads, lockInput: (on) => { this.dialogueLock = on; this.refreshInput(); },
      playDialogue: (id) => this.story.playPartnerDialogue(id), objectiveTo: (fn) => (this.story.objectiveHook = fn),
      shops: () => this.places.shops, placesMap: () => this.places.places, travel: (to) => this.travel(to),
      openClothes: (shop) => this.openClothes({ shop }), openSalon: () => this.openCreator(), stopVehicle: () => this.transport.stopVehicle(),
    });
    this.systems.zappy.onJobs = (jobs) => this.delivery.setPartnerJobs(jobs);
    this.traffic.obstacles = () => {
      const out = [this.player.position];
      for (const r of this.remotes.values()) out.push(r.position);
      // Pedestrians crossing at junctions (traffic yields to them).
      if (this.crowd) for (const c of this.crowd.crossing()) out.push(c);
      out.push(...this.systems.pets.outdoorPositions());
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
    this.crowd.attachPhysics(this.physics);
    this.crowd.blocked = (x, z, m) => this.chunks.insideBuilding(x, z, m);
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

    if (!save.look) this.openCreator();
    else if (isNew) this.hud.toast(`Welcome to Mumbai, ${this.me.displayName}.`, 5000);
    else this.hud.toast(`Welcome back, ${this.me.displayName}.`);
    onProgress(1, 'Ready');
  }

  private dialogueLock = false;
  /** The connection dropped: controls stay off until we're signed back in. */
  private netDown = false;
  private landmarks: { k: string; n?: string; x: number; z: number }[] = [];

  private refreshInput() {
    this.input.enabled = !this.netDown && !this.phone?.open && !this.bigMap?.open && !this.hud?.chatOpen && !this.dialogueLock && !Modal.isOpen && !this.state.save.sleeping && !this.showcase && !this.emote && !this.credits;
  }

  /** Rolls the end credits once the Epilogue is done (flag story_done), when nothing else is on screen. */
  private maybeCredits() {
    const key = `ml.credits.${this.me.id}`;
    let seen = false;
    try {
      seen = localStorage.getItem(key) === '1';
    } catch {
      /* private mode */
    }
    if (seen || this.credits || this.creditsDue || !this.state.save.flags.story_done) return;
    this.creditsDue = true;
    const tryRoll = () => {
      if (this.dialogueLock || Modal.isOpen || this.showcase) return void setTimeout(tryRoll, 1500);
      this.creditsDue = false;
      if (this.phone?.open) this.phone.setOpen(false);
      this.bigMap?.setOpen(false);
      this.sound?.cue('quest');
      this.credits = rollCredits(this.ui, {
        me: this.me.displayName, partner: this.partnerName, finale: String(this.state.save.flags.finale ?? ''),
        days: toGameTime(this.conn.gameMinutes()).day,
        onDone: () => {
          try {
            localStorage.setItem(key, '1');
          } catch {
            /* private mode */
          }
          this.credits = null;
          this.refreshInput();
        },
      });
      this.refreshInput();
    };
    setTimeout(tryRoll, 2500);
  }

  private get gender() {
    return ACCOUNTS.find((a) => a.id === this.me.id)!.gender;
  }

  /** Rebuilds our character for a look (outfit change, creator preview). Builds run one at a time. */
  private applyLook(look: Look) {
    const key = JSON.stringify(look);
    this.lookBuild = this.lookBuild.then(async () => {
      if (key === this.lookKey) return;
      this.lookKey = key;
      const body = await AnimatedCharacter.fromLook(this.lib, look);
      if (key !== this.lookKey) return body.dispose();
      const old = this.player.setCharacter(body);
      body.setFirstPerson(this.rig.mode === 'first');
      old.dispose();
    }).catch((e) => console.error('look failed', e));
  }

  private openCreator() {
    this.showcase = { yaw: this.player.yaw };
    this.refreshInput();
    this.input.releasePointer();
    // The creator starts from how you look now (a salon visit changes face, skin or hair, not the outfit).
    const start = this.state.save.look ?? DEFAULT_LOOK[this.me.id];
    const root = openCreator(this.ui, this.me.displayName, this.gender, start, (l) => this.applyLook(l), async (l) => {
      const r = await this.state.act({ k: 'look', look: l });
      if (!r.ok) return false;
      this.showcase = null;
      this.refreshInput();
      this.hud.toast(this.me.id === 'anna' ? 'Welcome to Mumbai, Anna.' : 'Welcome to Mumbai, Sarang. You\'ve arrived at Dadar.', 5000);
      return true;
    });
    root.querySelectorAll<HTMLButtonElement>('.turn button').forEach((b) => (b.onclick = () => (this.player.yaw += Number(b.dataset.d) * 0.6)));
  }

  /** Clothing store or wardrobe, with try-on shown on our character in front of the camera. */
  private openClothes(mode: Parameters<typeof openClothes>[3]) {
    if (!this.state.save.look) return;
    this.showcase = { yaw: this.player.yaw };
    this.input.releasePointer();
    const m = openClothes(this.ui, this.state, this.gender, mode, (l) => this.applyLook(l ?? this.state.save.look!));
    const close = m.onClose;
    m.onClose = () => {
      close?.();
      this.showcase = null;
      this.refreshInput();
    };
    this.refreshInput();
  }

  // ------------------------------------------------------------------ player interactions
  private emoteFor(kind: string, initiator: boolean): { pose?: PoseName; action?: ActionName } {
    switch (kind) {
      case 'wave': return { action: 'wave' };
      case 'dance': return { action: 'dance' };
      case 'laugh': return { action: initiator ? 'talk' : 'laugh' };
      case 'askout': return { action: initiator ? 'talk' : 'cheer' };
      case 'propose': return { action: initiator ? 'crouch' : 'cheer' };
      case 'hold': return { pose: initiator ? 'hold' : 'hold_l' };
      case 'namaste': case 'highfive': case 'hug': case 'kiss': return { pose: kind };
    }
    return {};
  }

  private interact(kind: string) {
    if (kind === '__messages') return this.phone.toggle('messages');
    this.conn.send({ t: 'emote', op: 'ask', kind });
    const def = INTERACTION_BY_ID[kind];
    if (def?.ask) this.hud.toast(`Waiting for ${this.partnerName}…`);
  }

  private onEmote(m: Extract<ServerMsg, { t: 'emote' }>) {
    const def = INTERACTION_BY_ID[m.kind];
    if (!def) return;
    if (m.op === 'ask') {
      const what: Record<string, string> = {
        highfive: 'wants a high five', dance: 'wants to dance with you', laugh: 'has a joke for you', hug: 'wants to hug you',
        hold: 'wants to hold your hand', kiss: 'wants to kiss you', askout: 'is asking you out on a date 🌹',
      };
      if (m.kind === 'propose') return showProposal(this.ui, this.partnerName, (yes) => this.conn.send({ t: 'emote', op: yes ? 'accept' : 'decline', kind: m.kind }));
      showAsk(this.ui, `${this.partnerName} ${what[m.kind] ?? 'wants to ' + def.label.toLowerCase()}`, (yes) => this.conn.send({ t: 'emote', op: yes ? 'accept' : 'decline', kind: m.kind }));
    } else if (m.op === 'decline') {
      this.hud.toast(`${this.partnerName}: "Not now."`);
    } else if (m.op === 'play') {
      if (this.transport.mode !== 'walk' || this.interior.contains(this.player.position) !== this.interior.contains(new THREE.Vector3(...m.at!.p))) return;
      const initiator = m.from === this.me.id;
      // Solo gestures (wave, namaste) only play on whoever made them.
      if (!def.ask && !initiator) return;
      if (!initiator && def.distance > 0 && m.at) {
        // Step in front of the initiator, facing them.
        const [x, y, z] = m.at.p;
        const fx = Math.sin(m.at.r), fz = Math.cos(m.at.r);
        if (m.kind === 'hold') {
          // Side by side, on the initiator's right, facing the same way.
          this.player.teleport(new THREE.Vector3(x - fz * def.distance, y, z + fx * def.distance));
          this.player.yaw = m.at.r;
        } else {
          this.player.teleport(new THREE.Vector3(x + fx * def.distance, y, z + fz * def.distance));
          this.player.yaw = m.at.r + Math.PI;
        }
      }
      const partner = this.remotes.get(this.partnerId);
      if (def.distance > 0 && partner && m.kind !== 'hold') {
        const d = partner.position.clone().sub(this.player.position);
        if (initiator || d.lengthSq() > 0.01) this.player.yaw = Math.atan2(d.x, d.z);
      }
      this.emote = { kind: m.kind, until: this.elapsed + def.duration, ...this.emoteFor(m.kind, initiator) };
      this.refreshInput();
    }
  }

  private onStateChange() {
    const s = this.state.save;
    if (s.look && this.player && JSON.stringify(s.look) !== this.lookKey && !this.showcase) this.applyLook(s.look);
    this.phone?.setBadge('messages', this.state.unread);
    this.hud?.setMoney(s.money, s.bank ?? 0);
    if (this.life) {
      this.life.setNeeds(s.needs);
      this.life.setSleeping(s.sleeping, s.sleeping ? 'Energy ' + Math.round(s.needs.energy) + '%' : '');
    }
    this.refreshInput();
    this.maybeCredits();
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
          return `${WALK_IN.has(shop.kind) ? 'Enter ' : ''}${shop.name} · ${kindLabel(shop.kind)}`;
        },
        act: () => (WALK_IN.has(shop.kind) ? this.systems.shopVisit.enter(shop) : openShop(this.ui, this.state, shop)),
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
      act: () => gate && this.travel(this.streetBy('chawl_gate') ?? gate),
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
      id: 'wardrobe', pos: mine.bed.clone().add(new THREE.Vector3(0, 0, 1.2)), radius: 1.4,
      label: () => (this.state.save.look ? 'Wardrobe (change clothes)' : null),
      act: () => this.openClothes({ wardrobe: true }),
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
    // The other player: story conversation when a co-op step needs it, otherwise the interaction menu.
    this.inter.set({
      id: 'partner_talk', pos: new THREE.Vector3(), radius: 3.5, priority: 3,
      track: () => this.remotes.get(this.partnerId)?.position ?? null,
      label: () => this.story.partnerTalkLabel() ?? (this.story.argumentDue() ? `Talk it out with ${this.partnerName} ★` : `Interact with ${this.partnerName}`),
      act: () => {
        if (this.story.partnerTalkLabel()) return this.story.talkToPartner();
        // An argument to settle (a big decision made alone) sits at the top of the menu.
        const extra = this.story.argumentDue() ? [{ label: 'Talk it out', act: () => this.story.talkItOut() }] : [];
        openInteractMenu(this.ui, this.social, (k) => this.interact(k), extra).onClose = () => this.refreshInput();
        this.refreshInput();
      },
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
    // Home is the flat set as home (PHASE5 5C), else Shanti Niwas.
    const gate = this.systems.homes.homePos() ?? this.places.pos('chawl_gate', this.me.id);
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
    const look = info.look ?? DEFAULT_LOOK[id];
    AnimatedCharacter.fromLook(this.lib, look)
      .then((body) => {
        this.remotePending.delete(id);
        if (!this.players.get(id)?.online) return body.dispose();
        const rp = new RemotePlayer(info, body);
        this.remotes.set(id, rp);
        this.remoteLooks.set(id, JSON.stringify(look));
        this.scene.add(body.root);
        // The look may have changed while loading.
        this.refreshRemoteLook(id);
      })
      .catch((e) => {
        this.remotePending.delete(id);
        console.error('Could not load avatar', id, e);
      });
    return null;
  }

  /** Rebuilds the partner's body if their look changed (new outfit). */
  private refreshRemoteLook(id: string) {
    const info = this.players.get(id);
    const r = this.remotes.get(id);
    if (!info || !r) return;
    const look = info.look ?? DEFAULT_LOOK[id];
    const key = JSON.stringify(look);
    if (this.remoteLooks.get(id) === key) return;
    this.remoteLooks.set(id, key);
    AnimatedCharacter.fromLook(this.lib, look).then((body) => {
      if (this.remoteLooks.get(id) !== key || this.remotes.get(id) !== r) return body.dispose();
      r.setCharacter(body);
    });
  }

  private wireNet() {
    this.conn.on('snap', (m) => {
      for (const s of m.players) this.ensureRemote(s.id)?.push(s);
    });
    this.conn.on('emote', (m) => this.onEmote(m));
    this.conn.on('presence', (m) => {
      const was = this.players.get(m.player.id);
      this.players.set(m.player.id, m.player);
      this.hud.setPartner(this.partner());
      if (m.player.id === this.me.id) return;
      if (was?.online === m.player.online) {
        // Same online state: only the look changed.
        this.refreshRemoteLook(m.player.id);
        return;
      }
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
    // A dropped connection (phone asleep, wifi blip, server restart) pauses the controls behind a
    // banner and signs back in by itself. Signing in on another device needs a tap to take the game back.
    const net = document.createElement('div');
    net.className = 'netlost';
    net.innerHTML = '<div class="box"><b></b><p></p><button type="button" class="primary">Play here</button></div>';
    const netTitle = net.querySelector('b')!, netText = net.querySelector('p')!, netBtn = net.querySelector('button')!;
    this.conn.onDrop = (why, message) => {
      netTitle.textContent = why === 'kicked' ? 'Playing on another device' : 'Connection lost';
      netText.textContent = why === 'kicked' ? `${message} Tap below to carry on here instead.` : 'Reconnecting…';
      netBtn.style.display = why === 'kicked' ? '' : 'none';
      netBtn.disabled = false;
      this.ui.appendChild(net);
      this.netDown = true;
      this.input.releasePointer();
      this.refreshInput();
    };
    netBtn.onclick = async () => {
      netBtn.disabled = true;
      netText.textContent = 'Reconnecting…';
      if (!(await this.conn.rejoin())) netText.textContent = 'Still trying to reach the server…';
    };
    this.conn.onRejoin = () => {
      // The server forgot who was riding for Zappy Eats across the restart.
      if (this.delivery.online) this.state.act({ k: 'zappy_shift', on: true }, true);
      net.remove();
      this.netDown = false;
      this.refreshInput();
      this.hud.toast('Back online.', 2500);
    };
  }

  private markers(): MarkerInfo[] {
    const out: MarkerInfo[] = [
      { id: this.me.id, x: this.player.position.x, z: this.player.position.z, yaw: this.player.yaw, color: COLORS[this.me.id] },
    ];
    for (const r of this.remotes.values()) {
      // Indoors (the chawl interior lives far off-map), show them at the chawl's street door.
      const inside = this.interior.contains(r.position) ? this.places.pos('chawl_gate', r.info.id) : null;
      const p = inside ?? r.position;
      out.push({ id: r.info.id, x: p.x, z: p.z, yaw: r.yaw, color: COLORS[r.info.id], label: r.info.displayName + (inside ? ' (home)' : '') });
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

  /**
   * Dynamic resolution: 2 s in a row under 45 fps draws fewer pixels (down to 60% of the quality setting),
   * 15 s in a row over 58 fps steps back up. Keeps the frame rate steady on weaker GPUs and phones.
   */
  private adaptResolution(dt: number) {
    if (document.hidden || this.traveling) return;
    const r = this.dynRes;
    if (dt > 1 / 45) { r.slow += dt; r.fast = 0; } else { r.slow = 0; if (dt < 1 / 58) r.fast += dt; }
    const base = Math.min(window.devicePixelRatio, this.quality.pixelRatio);
    const pr = this.renderer.getPixelRatio();
    let next = pr;
    const floor = Math.max(0.75, base * 0.6);
    // Still slow at the lowest resolution: draw less far (down to 60%). Smooth again: the distance comes back first.
    if (r.slow > 2 && pr <= floor && this.chunks.view > 0.6) { this.chunks.view = Math.max(0.6, this.chunks.view - 0.1); r.slow = 0; return; }
    if (r.fast > 15 && this.chunks.view < 1) { this.chunks.view = Math.min(1, this.chunks.view + 0.1); r.fast = 0; return; }
    if (r.slow > 2) next = Math.max(floor, pr - 0.25);
    else if (r.fast > 15) next = Math.min(base, pr + 0.25);
    if (next === pr) return;
    r.slow = r.fast = 0;
    this.renderer.setPixelRatio(next);
    this.composer?.setPixelRatio(next);
  }

  /** Creator / try-on shot: the camera stands in front of the player and looks at them. */
  private updateShowcaseCamera(dt: number) {
    const p = this.player.position;
    const yaw = this.player.yaw + (this.showcase?.orbit ?? 0);
    const h = this.player.character.height;
    const target = new THREE.Vector3(p.x, p.y + h * 0.55, p.z);
    // Off-centre so the panel on the left doesn't cover the character.
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const cam = target.clone().add(new THREE.Vector3(Math.sin(yaw) * 2.7, 0.15, Math.cos(yaw) * 2.7)).addScaledVector(side, -0.55);
    this.camera.position.lerp(cam, 1 - Math.exp(-dt * 5));
    this.camera.lookAt(target.clone().addScaledVector(side, -0.55));
    this.player.character.root.rotation.y = this.player.yaw;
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
    this.prof.frameBegin();
    this.renderer.info.reset();
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.adaptResolution(dt);
    let stepped = false;
    this.elapsed += dt;
    const input = this.input;
    input.poll();
    const s = this.state.save;

    if (input.pressed('phone') && !this.dialogue.open) {
      this.bigMap.setOpen(false);
      this.phone.toggle();
    }
    if (input.pressed('map') && !this.dialogue.open) this.bigMap.toggle();
    if (input.pressed('escape')) {
      // (Some browsers send the key as well as dropping the mouse capture: don't close the menu that just opened.)
      if (Modal.isOpen) performance.now() - this.menuAt > 250 && Modal.closeCurrent();
      else if (this.bigMap.open) this.bigMap.setOpen(false);
      else if (this.phone.open) this.phone.setOpen(false);
      else this.openMenu();
      this.refreshInput();
    }
    if (input.pressed('inventory') && !this.dialogue.open) openInventory(this.ui, this.state, this.systems.giveOption()).onClose = () => this.refreshInput();
    const usePressed = input.pressed('use') && !this.dialogue.open && !Modal.isOpen;
    const skipPressed = input.pressed('skip') && !this.dialogue.open && !Modal.isOpen;
    if (input.pressed('bike') && !this.dialogue.open && !Modal.isOpen) {
      // Your bicycle: anywhere outdoors, when you're free to go (not inside, jailed, mid-scene or holding hands).
      // (Indoors B is the home's build mode: leave it alone there.)
      const pos = this.player.position;
      const indoors = this.interior.contains(pos) || this.systems.indoors(pos);
      const free = !this.systems.crime.isJailed() && !this.traveling && !s.sleeping && !this.emote && !this.dialogueLock
        && !this.showcase && !this.player.knockedDown && !this.systems.localPose();
      if (!indoors && !this.transport.toggleBike(free) && this.transport.mode === 'walk') this.hud.toast('No cycling right now.', 2000);
    }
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
    if (!Modal.isOpen && !input.enabled && !this.netDown && !this.phone.open && !this.bigMap.open && !this.hud.chatOpen && !this.dialogueLock && !s.sleeping) this.refreshInput();
    const look = input.takeLook();
    this.rig.look(look.x, look.y);
    this.transport.noteLook(look.x, look.y);
    this.rig.zoom(input.takeZoom());

    // Activity animation (phone out, sleeping...) shown on our character and sent to the partner
    const gm0 = this.conn.gameMinutes();
    const railView = (this.quality.name === 'low' ? 450 : 700) * this.chunks.view;
    this.trains.update(gm0, this.player.position, railView);
    this.railway.update(this.player.position, railView);
    this.railway.addWaiting(this.trains.passengers, this.player.position, gm0);
    const carried = this.transport.update(dt, transportUse, skipPressed);
    if (this.emote && this.elapsed > this.emote.until) {
      this.emote = null;
      this.player.character.setPose(null);
      this.refreshInput();
    }
    // Led by the hand or carried by the partner: the couple link places our character instead.
    const led = !carried && this.systems.drive(dt);
    if (!carried && !led) {
      const em = this.emote;
      const onCall = this.calls.state === 'active' || this.calls.state === 'outgoing';
      const activity: ActionName | null = em?.action ?? (onCall ? 'phone_talk' : this.phone.open ? 'phone_text' : null);
      this.player.character.setAction(activity);
      const pose = em?.pose ?? this.systems.localPose();
      this.player.character.setPose(pose);
      this.activity = pose ? `pose:${pose}` : activity ?? undefined;
      const facing = this.player.yaw;
      // Fixed-timestep simulation (PRINCIPLES.md B1): movement and physics in exact 1/60 s steps,
      // the character drawn between the last two steps.
      this.prof.begin('sim');
      const first = this.rig.mode === 'first';
      this.prof.steps = this.fixed.advance(dt, (h) => {
        this.player.simulate(h, input, this.rig.yaw, first);
        this.physics.step(h);
      });
      this.player.present(this.fixed.alpha, dt);
      this.prof.end('sim');
      stepped = true;
      if (this.showcase || em) {
        this.player.yaw = facing;
        this.player.character.root.rotation.y = facing;
      }
      // Look at the partner when they're close and in front of us.
      const partner = this.remotes.get(this.partnerId);
      // Reused targets: no per-frame allocation (PRINCIPLES A3).
      this.player.character.lookTarget = partner && partner.position.distanceTo(this.player.position) < 6 ? this.lookAtPartner.copy(partner.position).setY(partner.position.y + partner.character.height * 0.92) : null;
      if (partner) partner.character.lookTarget = partner.position.distanceTo(this.player.position) < 6 ? this.lookAtMe.copy(this.player.position).setY(this.player.position.y + this.player.character.height * 0.92) : null;
    } else this.activity = led ? this.systems.activity() : this.transport.activity();
    // Vehicles, trains and couple links place the player themselves; physics still steps at the fixed rate.
    if (!stepped) this.prof.steps = this.fixed.advance(dt, (h) => this.physics.step(h));
    for (const r of this.remotes.values()) r.update(dt);
    if (this.systems.cameraOverride(this.camera)) {
      // A scripted scene owns the camera (MISSIONS.md §4).
    } else if (this.showcase) this.updateShowcaseCamera(dt);
    else if (this.focusTarget) this.updateFocusCamera(dt);
    else if (!carried) this.rig.update(dt, this.player.renderPosition, this.player.character.height * 0.93, this.player.collider);

    // Inside or outside?
    const inside = this.interior.contains(this.player.position);
    const rooms = this.systems.indoors(this.player.position);
    // Every lit point light costs every pixel of every lit material, so off-map rooms light only when you are in them.
    if (!this.roomLights) {
      this.roomLights = [];
      this.scene.traverse((o) => { if ((o as THREE.PointLight).isPointLight && o.getWorldPosition(new THREE.Vector3()).x > 50000) this.roomLights!.push(o as THREE.PointLight); });
    }
    for (const l of this.roomLights) l.visible = (inside || rooms) && l.getWorldPosition(this.tmpLight).distanceToSquared(this.player.position) < 150 * 150;
    if ((inside || rooms) !== this.wasIndoors) {
      this.wasIndoors = inside || rooms;
      this.sound.cue('door');
    }
    if (inside !== this.wasInside) {
      this.wasInside = inside;
      this.interior.setActive(inside);
      this.water.visible = !inside;
    }
    if (inside) this.interior.update(dt);
    else this.outdoor.copy(this.player.position);
    this.prof.begin('world');
    this.traffic.update(dt, this.outdoor, !inside && !rooms);
    this.crowd.passengers = this.trains.passengers;
    this.crowd.update(dt, this.outdoor, this.conn.gameMinutes(), !inside && !rooms);
    if (!inside && !rooms) this.collisions();
    this.prof.end('world');

    // World streaming
    this.prof.begin('stream');
    this.chunks.update(this.outdoor.x, this.outdoor.z);
    this.prof.end('stream');
    this.water.position.x = Math.round(this.player.position.x / 40) * 40;
    this.water.position.z = Math.round(this.player.position.z / 40) * 40;
    this.mats.tickWater(this.elapsed);

    // Time of day
    const gm = this.conn.gameMinutes();
    this.sky.update(toGameTime(gm).dayFraction, this.player.position);
    // Weather: the same sky for both of you, from the game clock; the story's flood forces a storm.
    {
      // Act 5's storm: from the moment Flood City opens until an ending switches the flag off.
      const sv = this.state.save;
      const flood = sv.quests.a5_flood;
      const w = weatherAt(gm, !!sv.flags.storm || (!!flood && !flood.done && !flood.skipped));
      this.weather.groundY = this.player.position.y - 0.85;
      this.weather.light = 1 - 0.65 * this.sky.night;
      this.weather.update(dt, this.camera.position, (inside || rooms) ? { ...w, rain: 0 } : w);
      this.rainNow = w.rain;
      this.sky.weather(this.weather.skyDim, this.weather.fogBoost, 1 / this.chunks.view ** 2);
      this.mats.setWet(this.weather.wetness);
    }
    this.mats.setNight(this.sky.night);
    this.sights.update(this.outdoor, dt, this.sky.night);
    setVehicleNight(this.sky.night);
    this.trains.setNight(this.sky.night);
    this.railway.setNight(this.sky.night);
    // Rooms off the map aren't reached by the sun: dim it and the sky fill so interiors aren't blown out.
    if (rooms) {
      this.sky.sun.intensity *= 0.1;
      this.sky.hemi.intensity *= 0.45;
    }
    this.scene.environmentIntensity = inside || rooms ? 0.5 : (0.2 + 0.75 * (1 - this.sky.night)) * (1 - this.weather.skyDim);
    if (this.bloom) this.bloom.strength = 0.15 + 0.55 * this.sky.night;

    // Story, interactions, objective
    this.story.update(dt);
    this.cityEvents.update(dt);
    this.systems.update(dt);
    this.inter.update(this.player.position);
    const busy = this.dialogue.open || Modal.isOpen || this.phone.open || this.bigMap.open || s.sleeping || this.traveling || (this.transport.mode !== 'walk' && !this.inter.current?.id.startsWith('pump_'));
    const pp = this.player.position;
    const climb = !busy && !this.inter.current && this.transport.mode === 'walk' && this.chunks.balconyClimb(pp.x, pp.y, pp.z, this.player.yaw);
    if (climb) this.life.setPrompt('Climb', this.input.touch ? 'Jump' : 'Space');
    else this.life.setPrompt(busy ? null : this.inter.current ? this.inter.currentLabel : null, this.input.touch ? 'Tap' : 'E');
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
    // Minimap markers change slowly: rebuild them at 10 Hz (the Hud also skips redraws when nothing moved).
    this.prof.begin('hud');
    this.miniAcc += dt;
    if (this.miniAcc >= 0.1) {
      this.miniAcc = 0;
      if (!this.shopKind) this.shopKind = new Map(this.places.shops.map((sh) => [`shop_${sh.id}`, sh.kind]));
      const [me, ...others] = this.markers();
      const extra = this.mapMarkers().map((m, i) => ({ id: `m${i}`, x: m.x, z: m.z, yaw: 0, color: m.color }));
      const shops = this.inter.near(this.player.position, 160).filter((i) => i.id.startsWith('shop_')).slice(0, 25);
      const shopDots = shops.map((i) => ({ id: i.id, x: i.pos.x, z: i.pos.z, yaw: 0, color: SHOP_COLOR[this.shopKind!.get(i.id) ?? ''] ?? '#e9c46a', small: true }));
      this.miniMarkers = { me, list: [...shopDots, ...extra, ...others] };
    }
    if (this.miniMarkers) {
      const p = this.player.renderPosition;
      this.miniMarkers.me.x = p.x;
      this.miniMarkers.me.z = p.z;
      this.miniMarkers.me.yaw = this.player.yaw;
      this.hud.drawMinimap(this.miniMarkers.me, this.miniMarkers.list, this.rig.yaw, this.lastArea);
    }
    this.phone.tick(gm);
    this.bigMap.tick();
    this.prof.end('hud');

    this.sound.update(dt, {
      speed: this.player.speed, grounded: this.player.onGround, mode: this.transport.mode, vehicleSpeed: this.transport.speedNow,
      indoors: inside || rooms, night: this.sky.night, crowd: this.crowd.population, traffic: this.traffic.count,
      tense: this.systems.crime.myStars() > 0 || this.systems.missions.urgent,
      rain: this.rainNow,
    });

    this.prof.begin('render');
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.prof.end('render');
    const info = this.renderer.info;
    this.prof.stats.calls = info.render.calls;
    this.prof.stats.triangles = info.render.triangles;
    this.prof.stats.geometries = info.memory.geometries;
    this.prof.stats.textures = info.memory.textures;
    this.prof.frameEnd();
    input.endFrame();
  }

  /** The game menu: sound, graphics, controls, "I'm stuck", sign out. Does nothing while a conversation or scene is running. */
  private openMenu() {
    if (Modal.isOpen || this.dialogue.open || this.dialogueLock || this.showcase || this.netDown || this.hud.chatOpen) return;
    if (this.phone.open) this.phone.setOpen(false);
    this.menuAt = performance.now();
    this.input.releasePointer();
    openPauseMenu({
      ui: this.ui, sound: this.sound, touch: this.input.touch, quality: this.quality.name, rig: this.rig,
      stuckBlocked: () =>
        this.systems.crime.isJailed() ? 'Not from inside the lock-up.'
        : this.systems.crime.myStars() > 0 ? 'Not while the police are looking for you.'
        : this.transport.mode !== 'walk' ? 'Get out of the vehicle first.'
        : this.state.save.sleeping ? 'Wake up first.'
        : null,
      unstick: () => {
        const flat = this.systems.homes.homePos();
        const home = flat ? flat.clone().add(new THREE.Vector3(1.5, 0, 1.5)) : this.streetBy('chawl_gate');
        if (home) void this.travel(home);
      },
      dev: import.meta.env.DEV ? (cmd) => this.hud.onChat?.(cmd) : undefined,
      onClose: () => this.refreshInput(),
    });
    this.refreshInput();
  }

  /** The spot on the street in front of a place (straight out of its door when the map knows the door). */
  private streetBy(id: string) {
    const p = this.places.places[id];
    if (!p) return null;
    const s = streetSpot(p);
    return new THREE.Vector3(s.x, 0, s.z);
  }

  /**
   * People and vehicles meeting at speed. A traffic vehicle that hits you on foot knocks you down (a
   * ragdoll, then you get up); the vehicle you drive knocks down people in its way.
   */
  private collisions() {
    const mode = this.transport.mode;
    if (mode === 'walk' && !this.player.knockedDown && !this.traveling) {
      const p = this.player.position;
      for (const f of this.traffic.footprints()) {
        const speed = (f as { speed?: number }).speed ?? 0;
        if (speed < 4.5) continue;
        const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
        const dx = p.x - f.x, dz = p.z - f.z;
        if (Math.abs(dx * fx + dz * fz) > f.len / 2 + 0.25 || Math.abs(dx * fz - dz * fx) > f.wid / 2 + 0.25) continue;
        // Thrown along the vehicle's path, a little to the side you were on, and up.
        const side = dx * fz - dz * fx > 0 ? 1 : -1;
        const s = Math.min(14, speed);
        const push = new THREE.Vector3(fx * s * 0.75 + fz * side * 1.5, 2.2 + s * 0.16, fz * s * 0.75 - fx * side * 1.5);
        this.player.knockDown(push);
        this.sound.cue('warn');
        this.hud.toast('Hit by a car! Look both ways (and use the zebra crossings).', 4000);
        break;
      }
    } else if (mode === 'drive') {
      const d = this.transport.drivingBox;
      if (d && Math.abs(d.speed) > (d.bike ? 5.5 : 3)) {
        const hit = this.crowd.hitBy(d.x, d.z, d.yaw, d.len, d.wid, d.speed);
        if (hit) {
          this.sound.cue('warn');
          this.hud.toast(hit > 1 ? `You hit ${hit} people! Slow down.` : 'You hit someone! Slow down.', 3500);
        }
      }
    }
  }

  /** Dev only: "/tp Worli" (station or place name) or "/tp 120 -340" (x z). */
  devTeleport(arg: string) {
    const [a, b] = arg.trim().split(/\s+/);
    let x = Number(a), z = Number(b);
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      const q = arg.trim().toLowerCase();
      const place = this.places.pos(q, this.me.id);
      const s = this.manifest.stations.find((st) => st.n.toLowerCase().startsWith(q));
      const street = place && this.streetBy(q);
      if (street) { x = street.x; z = street.z; }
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
