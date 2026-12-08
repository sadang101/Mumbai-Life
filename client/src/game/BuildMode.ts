import * as THREE from 'three';
import {
  FLAT_FLOOR, FLAT_ORIGIN, FURNITURE_BY_ID, FURNITURE_CATEGORIES, GRID, canPlace, footprint, snap, wallRotation,
  type FurnitureDef, type Placed,
} from '@ml/shared';
import { buildFurniture } from '../world/furnitureModels.ts';
import type { FlatInterior } from '../world/FlatInterior.ts';
import type { PlayerState } from './PlayerState.ts';

export interface BuildHost {
  ui: HTMLElement;
  state: PlayerState;
  interior: FlatInterior;
  /** The home being shown and its layout (own or joint). */
  homeId(): string | null;
  layout(): Placed[];
  lockInput(on: boolean): void;
  toast(text: string): void;
}

interface Ghost {
  def: FurnitureDef;
  group: THREE.Group;
  plate: THREE.Mesh;
  x: number;
  z: number;
  rot: number;
  /** Set when moving a placed piece. */
  uid?: string;
  /** Where the moved piece came from (Esc puts it back). */
  from?: Placed;
}

const PLATE_OK = 0x35c46a;
const PLATE_BAD = 0xe5484d;

/**
 * Build mode (PHASE5.md 5C): press B in your flat. An overhead camera, a ghost that follows the pointer
 * on a 0.25 m grid, R to rotate (Shift+R for 15°), click to place, click a piece to pick it up, X to
 * store it. Red = refused. The server re-checks every placement (E9); this only previews it.
 */
export class BuildMode {
  active = false;
  private pieces = new Map<string, THREE.Object3D>();
  private ghost: Ghost | null = null;
  private root: HTMLElement | null = null;
  private list: HTMLElement | null = null;
  private hint: HTMLElement | null = null;
  private cat: string = FURNITURE_CATEGORIES[0];
  private cam: THREE.PerspectiveCamera | null = null;
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLAT_ORIGIN.y);
  private hit = new THREE.Vector3();
  private ndc = new THREE.Vector2();
  private camPos = new THREE.Vector3(FLAT_ORIGIN.x - 2.2, 10.5, FLAT_ORIGIN.z + 1.6);
  private camLook = new THREE.Vector3(FLAT_ORIGIN.x - 2.2, 0, FLAT_ORIGIN.z + 0.2);
  private last = 0;
  private pointer = { x: 0, z: 0 };
  private off: (() => void) | null = null;
  private busy = false;

  constructor(private host: BuildHost) {
    host.state.onChange(() => {
      this.renderLayout();
      if (this.active) this.renderList();
    });
  }

  // ---------------------------------------------------------------- the placed layout
  /** Brings the 3D layout in line with the home's saved layout. */
  renderLayout() {
    const layout = this.host.homeId() ? this.host.layout() : [];
    const seen = new Set<string>();
    for (const p of layout) {
      seen.add(p.uid);
      const def = FURNITURE_BY_ID[p.item];
      if (!def) continue;
      let obj = this.pieces.get(p.uid);
      if (!obj) {
        obj = buildFurniture(def);
        obj.userData.item = p.item;
        this.host.interior.layout.add(obj);
        this.pieces.set(p.uid, obj);
      }
      obj.position.set(p.x, 0, p.z);
      obj.rotation.y = (p.rot * Math.PI) / 180;
      obj.visible = this.ghost?.uid !== p.uid;
    }
    for (const [uid, obj] of this.pieces) if (!seen.has(uid)) {
      obj.removeFromParent();
      disposeTree(obj);
      this.pieces.delete(uid);
    }
  }

  // ---------------------------------------------------------------- start / stop
  start() {
    if (this.active || !this.host.homeId()) return;
    this.active = true;
    this.host.lockInput(true);
    this.host.interior.setCeiling(false);
    this.last = performance.now();
    this.buildUi();
    const key = (e: KeyboardEvent) => this.onKey(e);
    window.addEventListener('keydown', key, true);
    this.off = () => window.removeEventListener('keydown', key, true);
    this.say('Pick something from your storage, move it with the mouse, click to place it. R rotates, X stores, Esc leaves.');
    this.renderList();
  }

  stop() {
    if (!this.active) return;
    this.cancelGhost();
    this.active = false;
    this.off?.();
    this.root?.remove();
    this.root = null;
    this.host.ui.classList.remove('building');
    this.host.interior.setCeiling(true);
    this.host.lockInput(false);
    this.cam = null;
  }

  /** The overhead camera (true = it took the camera this frame). */
  cameraOverride(camera: THREE.PerspectiveCamera) {
    if (!this.active) return false;
    this.cam = camera;
    const now = performance.now();
    const k = 1 - Math.exp(-((now - this.last) / 1000) * 6);
    this.last = now;
    camera.position.lerp(this.camPos, k);
    camera.lookAt(this.camLook);
    return true;
  }

  // ---------------------------------------------------------------- UI
  private say(text: string) {
    if (this.hint) this.hint.textContent = text;
  }

  private buildUi() {
    const root = document.createElement('div');
    root.className = 'build-ui';
    root.innerHTML = `<div class="build-panel"><header><b>Build mode</b><button class="x" title="Done (Esc)">Done</button></header>
      <div class="build-cats"></div><div class="build-list"></div>
      <div class="build-tools"><button data-t="rot" title="Rotate (R)">⟳ Rotate</button><button data-t="place" title="Place (click)">✓ Place</button><button data-t="store" title="Store (X)">🗑 Store</button></div>
      <p class="build-hint"></p></div>`;
    this.root = root;
    this.list = root.querySelector('.build-list');
    this.hint = root.querySelector('.build-hint');
    const panel = root.querySelector<HTMLElement>('.build-panel')!;
    panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    const cats = root.querySelector('.build-cats')!;
    for (const c of FURNITURE_CATEGORIES) {
      const b = document.createElement('button');
      b.textContent = c;
      b.className = c === this.cat ? 'on' : '';
      b.onclick = () => {
        this.cat = c;
        cats.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        this.renderList();
      };
      cats.appendChild(b);
    }
    root.querySelector<HTMLButtonElement>('.x')!.onclick = () => this.stop();
    root.querySelector<HTMLButtonElement>('[data-t=rot]')!.onclick = () => this.rotate(false);
    root.querySelector<HTMLButtonElement>('[data-t=place]')!.onclick = () => this.commit();
    root.querySelector<HTMLButtonElement>('[data-t=store]')!.onclick = () => this.store();
    root.addEventListener('pointermove', (e) => this.onMove(e));
    root.addEventListener('pointerdown', (e) => this.onDown(e));
    this.host.ui.appendChild(root);
    this.host.ui.classList.add('building');
  }

  private renderList() {
    if (!this.list) return;
    this.list.innerHTML = '';
    const stock = this.host.state.save.furnitureStorage ?? {};
    let any = false;
    for (const [id, n] of Object.entries(stock)) {
      const def = FURNITURE_BY_ID[id];
      if (!def || def.category !== this.cat || n <= 0) continue;
      any = true;
      const b = document.createElement('button');
      b.className = 'build-item' + (this.ghost?.def.id === id && !this.ghost.uid ? ' on' : '');
      b.innerHTML = `<span></span><em>×${n}</em>`;
      b.querySelector('span')!.textContent = `${def.icon} ${def.name}`;
      b.onclick = () => this.pick(def);
      this.list.appendChild(b);
    }
    if (!any) {
      const p = document.createElement('p');
      p.className = 'tip';
      p.textContent = `Nothing in ${this.cat} storage. Buy furniture in the Homes app (Furnish tab).`;
      this.list.appendChild(p);
    }
  }

  // ---------------------------------------------------------------- ghost
  private pick(def: FurnitureDef) {
    this.cancelGhost();
    const group = buildFurniture(def);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(def.w, def.d), new THREE.MeshBasicMaterial({ color: PLATE_OK, transparent: true, opacity: 0.45, depthWrite: false }));
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = 0.03;
    const holder = new THREE.Group();
    holder.add(group, plate);
    this.host.interior.layout.add(holder);
    this.ghost = { def, group: holder, plate, x: snap(this.pointer.x), z: snap(this.pointer.z), rot: 0 };
    this.place(this.pointer.x, this.pointer.z);
    this.renderList();
  }

  /** The ghost right now (re-read after calls that may have replaced it). */
  private current(): Ghost | null {
    return this.ghost;
  }

  private cancelGhost() {
    const g = this.ghost;
    if (!g) return;
    g.group.removeFromParent();
    disposeTree(g.group);
    this.ghost = null;
    this.renderLayout();
    this.renderList();
  }

  private others() {
    return this.host.layout().filter((p) => p.uid !== this.ghost?.uid);
  }

  /** Snaps the ghost under the pointer; wall pieces stick to the nearest wall. */
  private place(px: number, pz: number) {
    const g = this.ghost;
    if (!g) return;
    let x = snap(px), z = snap(pz), rot = g.rot;
    if (g.def.wallOnly) {
      rot = wallRotation(px, pz);
      const F = FLAT_FLOOR;
      const half = g.def.d / 2;
      if (rot === 0) z = Math.ceil((F.z0 + half) / GRID - 1e-9) * GRID;
      else if (rot === 180) z = Math.floor((F.z1 - half) / GRID + 1e-9) * GRID;
      else if (rot === 90) x = Math.ceil((F.x0 + half) / GRID - 1e-9) * GRID;
      else x = Math.floor((F.x1 - half) / GRID + 1e-9) * GRID;
      g.rot = rot;
    }
    g.x = x;
    g.z = z;
    g.group.position.set(x, 0, z);
    g.group.rotation.y = (g.rot * Math.PI) / 180;
    const c = canPlace(g.def, x, z, g.rot, this.others());
    (g.plate.material as THREE.MeshBasicMaterial).color.setHex(c.ok ? PLATE_OK : PLATE_BAD);
    this.say(c.ok ? 'Click to place.' : (c.why ?? 'Not there.'));
  }

  private rotate(fine: boolean) {
    const g = this.ghost;
    if (!g || g.def.wallOnly) return;
    g.rot = (g.rot + (fine ? 15 : 90)) % 360;
    this.place(g.x, g.z);
  }

  private async commit() {
    const g = this.ghost, home = this.host.homeId();
    if (!g || !home || this.busy) return;
    const c = canPlace(g.def, g.x, g.z, g.rot, this.others());
    if (!c.ok) return this.say(c.why ?? 'Not there.');
    this.busy = true;
    const r = await this.host.state.act(g.uid
      ? { k: 'furnish', home, op: 'move', uid: g.uid, x: g.x, z: g.z, rot: g.rot }
      : { k: 'furnish', home, op: 'place', item: g.def.id, x: g.x, z: g.z, rot: g.rot });
    this.busy = false;
    if (!r.ok) return this.say(r.msg ?? 'Refused.');
    const again = !g.uid && (this.host.state.save.furnitureStorage?.[g.def.id] ?? 0) > 0;
    const def = g.def;
    g.uid = undefined;
    this.cancelGhost();
    if (again) this.pick(def);
  }

  private async store() {
    const g = this.ghost, home = this.host.homeId();
    if (!g?.uid || !home || this.busy) return;
    this.busy = true;
    await this.host.state.act({ k: 'furnish', home, op: 'store', uid: g.uid });
    this.busy = false;
    g.uid = undefined;
    this.cancelGhost();
  }

  // ---------------------------------------------------------------- pointer and keys
  private toFloor(e: PointerEvent) {
    if (!this.cam) return false;
    this.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.cam);
    if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return false;
    this.pointer.x = this.hit.x - FLAT_ORIGIN.x;
    this.pointer.z = this.hit.z - FLAT_ORIGIN.z;
    return true;
  }

  private onMove(e: PointerEvent) {
    if (this.toFloor(e) && this.ghost) this.place(this.pointer.x, this.pointer.z);
  }

  private onDown(e: PointerEvent) {
    if (!this.toFloor(e)) return;
    const touch = e.pointerType === 'touch';
    if (this.ghost) {
      this.place(this.pointer.x, this.pointer.z);
      // A mouse click places; a finger only moves the ghost until Place is pressed.
      if (!touch) this.commit();
      return;
    }
    // Nothing in hand: pick up the piece under the pointer.
    // Furniture before rugs, so you can grab a sofa standing on one; later pieces first.
    const under = this.host.layout().slice().reverse().filter((p) => {
      const def = FURNITURE_BY_ID[p.item];
      return def && pointIn(footprint(def, p.x, p.z, p.rot), this.pointer.x, this.pointer.z);
    });
    const hit = under.find((p) => !FURNITURE_BY_ID[p.item].flat) ?? under[0];
    if (!hit) return;
    const def = FURNITURE_BY_ID[hit.item];
    this.pick(def);
    const g = this.current();
    if (g) {
      g.uid = hit.uid;
      g.from = hit;
      g.rot = hit.rot;
      this.pieces.get(hit.uid)!.visible = false;
      this.place(hit.x, hit.z);
      this.say('Moving it. Click to put it down, X to store it, Esc to leave it where it was.');
    }
  }

  private onKey(e: KeyboardEvent) {
    if (e.code === 'Escape' || e.code === 'KeyB') {
      e.preventDefault();
      e.stopPropagation();
      if (this.ghost && e.code === 'Escape') this.cancelGhost();
      else this.stop();
    } else if (e.code === 'KeyR') this.rotate(e.shiftKey);
    else if (e.code === 'KeyX' || e.code === 'Delete') this.store();
    else if (e.code === 'Enter') this.commit();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
}

function pointIn(poly: [number, number][], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) m.geometry.dispose();
  });
}
