import { formatClock } from '@ml/shared';
import type { MapRenderer } from './MapRenderer.ts';
import type { MarkerInfo } from './Hud.ts';

interface AppDef {
  id: string;
  name: string;
  icon: string;
  bg: string;
  soon?: string;
}

const APPS: AppDef[] = [
  { id: 'messages', name: 'Messages', icon: '💬', bg: '#1fa855' },
  { id: 'mindicator', name: 'Mindicator', icon: '🚆', bg: '#d62828' },
  { id: 'jobs', name: 'Jobs', icon: '💼', bg: '#6c4ab6' },
  { id: 'bank', name: 'Bank · UPI', icon: '🏦', bg: '#1d70b8' },
  { id: 'diary', name: 'Diary', icon: '📖', bg: '#8d6e63' },
  { id: 'gigs', name: 'Gigs', icon: '🎨', bg: '#ff6b6b' },
  { id: 'uber', name: 'Uber', icon: '🚕', bg: '#111' },
  { id: 'uts', name: 'UTS', icon: '🎫', bg: '#0d47a1' },
  { id: 'wheels', name: 'Wheels', icon: '🛵', bg: '#2e7d32' },
  { id: 'food', name: 'Food', icon: '🍛', bg: '#e23744', soon: 'Phase 5' },
  { id: 'badhao', name: 'Badhao', icon: '📈', bg: '#00b386' },
  { id: 'homes', name: 'Homes', icon: '🏠', bg: '#f77f00', soon: 'Phase 5' },
];

/** Renders an app into its body element; may return a cleanup function. */
export type AppRenderer = (body: HTMLElement, phone: Phone) => (() => void) | void;

/** The in-game phone. Phase 1 ships the home screen and the Mindicator map. */
export class Phone {
  private root: HTMLElement;
  private screen: HTMLElement;
  private statusTime: HTMLElement;
  private mapCanvas?: HTMLCanvasElement;
  private view = { x: 0, z: 0, scale: 0.35 };
  private follow = true;
  open = false;
  onOpenChange?: (open: boolean) => void;
  onToast?: (text: string) => void;
  /** Supplies current markers for the map (me first). */
  markers: () => MarkerInfo[] = () => [];
  /** Extra map markers (objective, shops) drawn on Mindicator. */
  extraMarkers: () => { x: number; z: number; color: string; label?: string }[] = () => [];
  onAppOpen?: (id: string) => void;
  private renderers = new Map<string, AppRenderer>();
  private badges = new Map<string, number>();
  private cleanup: (() => void) | null = null;

  /** Renders Mindicator's Trains tab (provided by the transport system); returns a cleanup. */
  trainsTab?: (body: HTMLElement) => (() => void) | void;
  private tabCleanup: (() => void) | null = null;

  /** The renderer registered for an app (so another system can wrap it). */
  renderer(id: string) {
    return this.renderers.get(id);
  }

  register(id: string, r: AppRenderer) {
    this.renderers.set(id, r);
  }

  /** Red count on an app icon (0 hides it). */
  setBadge(id: string, n: number) {
    if ((this.badges.get(id) ?? 0) === n) return;
    this.badges.set(id, n);
    const icon = this.screen.querySelector(`.app-icon[data-app="${id}"] i`);
    if (icon) this.drawBadge(icon as HTMLElement, n);
  }

  private drawBadge(icon: HTMLElement, n: number) {
    icon.querySelector('.badge')?.remove();
    if (n > 0) {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = n > 9 ? '9+' : String(n);
      icon.appendChild(b);
    }
  }

  constructor(ui: HTMLElement, private map: MapRenderer, touch: boolean) {
    this.root = document.createElement('div');
    this.root.className = 'phone';
    this.root.innerHTML = `<div class="screen"><div class="status"><span class="t"></span><span>📶 5G 🔋</span></div></div>`;
    this.screen = this.root.querySelector('.screen')!;
    this.statusTime = this.root.querySelector('.t')!;
    ui.appendChild(this.root);

    if (!touch) {
      const btn = document.createElement('button');
      btn.className = 'phone-btn';
      btn.title = 'Phone (P)';
      btn.textContent = '📱';
      btn.onclick = () => this.toggle();
      ui.appendChild(btn);
    }
    this.showHome();
  }

  toggle(app?: string) {
    this.setOpen(!this.open || !!app);
    if (this.open && app) this.openApp(app);
  }

  setOpen(open: boolean) {
    this.open = open;
    this.root.classList.toggle('open', open);
    if (!open) this.showHome();
    this.onOpenChange?.(open);
  }

  tick(gameMinutes: number) {
    this.statusTime.textContent = formatClock(gameMinutes);
    if (this.open && this.mapCanvas) this.drawMap();
  }

  private clearScreen() {
    this.cleanup?.();
    this.cleanup = null;
    this.tabCleanup?.();
    this.tabCleanup = null;
    this.screen.querySelectorAll(':scope > :not(.status)').forEach((n) => n.remove());
    this.mapCanvas = undefined;
  }

  showHomeScreen() {
    this.showHome();
  }

  private showHome() {
    this.clearScreen();
    this.currentApp = null;
    const home = document.createElement('div');
    home.className = 'home';
    for (const a of APPS) {
      const b = document.createElement('button');
      b.className = 'app-icon' + (a.soon ? ' soon' : '');
      b.dataset.app = a.id;
      b.innerHTML = `<i style="background:${a.bg}">${a.icon}</i>${a.name}`;
      this.drawBadge(b.querySelector('i')!, this.badges.get(a.id) ?? 0);
      b.onclick = () => (a.soon ? this.onToast?.(`${a.name} arrives in ${a.soon}`) : this.openApp(a.id));
      home.appendChild(b);
    }
    this.screen.appendChild(home);
  }

  /** App on screen right now (null on the home screen). */
  currentApp: string | null = null;

  openApp(id: string) {
    this.onAppOpen?.(id);
    this.currentApp = id;
    if (id === 'mindicator') return this.openMindicator();
    const r = this.renderers.get(id);
    const def = APPS.find((a) => a.id === id);
    if (!r || !def) return;
    this.clearScreen();
    const app = document.createElement('div');
    app.className = 'app';
    app.innerHTML = `<div class="app-bar" style="background:${def.bg}"><button class="back">‹</button><span></span></div><div class="app-body"></div>`;
    app.querySelector('span')!.textContent = def.name;
    app.querySelector<HTMLButtonElement>('.back')!.onclick = () => this.showHome();
    this.screen.appendChild(app);
    this.cleanup = r(app.querySelector('.app-body')!, this) ?? null;
  }

  private openMindicator() {
    this.clearScreen();
    const app = document.createElement('div');
    app.className = 'app';
    app.innerHTML = `
      <div class="app-bar mind-bar"><button class="back">‹</button>m-Indicator</div>
      <div class="mind-tabs"><button data-tab="map" class="on">Map</button><button data-tab="trains">Trains</button><button data-tab="stations">Stations</button></div>
      <div class="mind-body" style="flex:1;display:flex;flex-direction:column;min-height:0"></div>`;
    this.screen.appendChild(app);
    app.querySelector<HTMLButtonElement>('.back')!.onclick = () => this.showHome();
    const body = app.querySelector<HTMLElement>('.mind-body')!;
    const tabs = app.querySelectorAll<HTMLButtonElement>('.mind-tabs button');
    const show = (tab: string) => {
      tabs.forEach((t) => t.classList.toggle('on', t.dataset.tab === tab));
      body.innerHTML = '';
      this.mapCanvas = undefined;
      this.tabCleanup?.();
      this.tabCleanup = null;
      if (tab === 'map') this.buildMapTab(body);
      else if (tab === 'trains') this.tabCleanup = (this.trainsTab ? this.trainsTab(body) : this.buildTrainsTab(body)) ?? null;
      else this.buildStationsTab(body);
    };
    tabs.forEach((t) => (t.onclick = () => show(t.dataset.tab!)));
    show('map');
  }

  private buildMapTab(body: HTMLElement) {
    const wrap = document.createElement('div');
    wrap.className = 'mind-map';
    const c = document.createElement('canvas');
    const fab = document.createElement('button');
    fab.className = 'fab';
    fab.textContent = '◎';
    fab.title = 'Centre on me';
    fab.onclick = () => (this.follow = true);
    wrap.append(c, fab);
    body.appendChild(wrap);
    this.mapCanvas = c;
    this.follow = true;

    // Pan with drag, zoom with wheel or pinch.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchDist = 0;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    c.addEventListener('pointermove', (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist) this.zoomBy(d / pinchDist);
        pinchDist = d;
        return;
      }
      this.follow = false;
      this.view.x -= (e.clientX - prev.x) / this.view.scale;
      this.view.z -= (e.clientY - prev.y) / this.view.scale;
    });
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinchDist = 0;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2);
    });
  }

  private zoomBy(f: number) {
    this.view.scale = Math.min(4, Math.max(0.05, this.view.scale * f));
  }

  private drawMap() {
    const c = this.mapCanvas!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const markers = this.markers();
    if (this.follow && markers[0]) {
      this.view.x = markers[0].x;
      this.view.z = markers[0].z;
    }
    const ctx = c.getContext('2d')!;
    const s = this.view.scale * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#e8e2d4';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(s, 0, 0, s, c.width / 2 - this.view.x * s, c.height / 2 - this.view.z * s);
    const halfW = c.width / 2 / s, halfH = c.height / 2 / s;
    this.map.draw(ctx, s, { x0: this.view.x - halfW, z0: this.view.z - halfH, x1: this.view.x + halfW, z1: this.view.z + halfH });
    this.map.drawStations(ctx, s, this.view.scale > 0.15);
    for (const e of this.extraMarkers()) {
      ctx.fillStyle = e.color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 / s;
      ctx.beginPath();
      ctx.arc(e.x, e.z, 7 / s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (e.label && this.view.scale > 0.12) {
        ctx.font = `700 ${11 / s}px Inter, sans-serif`;
        ctx.fillStyle = '#111';
        ctx.fillText(e.label, e.x + 10 / s, e.z + 4 / s);
      }
    }
    for (const m of markers) {
      ctx.save();
      ctx.translate(m.x, m.z);
      ctx.rotate(-m.yaw + Math.PI);
      ctx.scale(1 / s, 1 / s);
      ctx.fillStyle = m.color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(10, 10);
      ctx.lineTo(0, 5);
      ctx.lineTo(-10, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      if (m.label) {
        ctx.save();
        ctx.font = `800 ${12 / s}px Inter, sans-serif`;
        ctx.lineWidth = 3 / s;
        ctx.strokeStyle = '#fff';
        ctx.fillStyle = m.color;
        ctx.strokeText(m.label, m.x + 14 / s, m.z + 4 / s);
        ctx.fillText(m.label, m.x + 14 / s, m.z + 4 / s);
        ctx.restore();
      }
    }
  }

  private buildTrainsTab(body: HTMLElement) {
    const list = document.createElement('div');
    list.className = 'mind-list';
    list.innerHTML = `
      <div class="note">🚧 Live local train timings, the route planner and tickets arrive in Phase 3, with Western, Central and Harbour line trains actually running on the tracks.</div>
      <div class="stn"><span><b>Western Line</b><br><small>Churchgate ⇄ Virar</small></span><small>Coming soon</small></div>
      <div class="stn"><span><b>Central Line</b><br><small>CSMT ⇄ Kalyan / Kasara / Khopoli</small></span><small>Coming soon</small></div>
      <div class="stn"><span><b>Harbour Line</b><br><small>CSMT ⇄ Panvel / Goregaon</small></span><small>Coming soon</small></div>`;
    body.appendChild(list);
  }

  private buildStationsTab(body: HTMLElement) {
    const list = document.createElement('div');
    list.className = 'mind-list';
    const search = document.createElement('input');
    search.placeholder = 'Search stations';
    const items = document.createElement('div');
    const render = () => {
      const q = search.value.toLowerCase();
      const me = this.markers()[0];
      const rows = this.map.manifest.stations
        .filter((s) => s.n.toLowerCase().includes(q))
        .map((s) => ({ s, d: me ? Math.hypot(s.x - me.x, s.z - me.z) : 0 }))
        .sort((a, b) => a.d - b.d);
      items.innerHTML = '';
      for (const { s, d } of rows) {
        const row = document.createElement('div');
        row.className = 'stn';
        const kind = s.k === 'rail' ? 'Local train' : s.k === 'metro' ? 'Metro' : 'Monorail';
        row.innerHTML = `<span><b></b><br><small>${kind}</small></span><small>${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'}</small>`;
        row.querySelector('b')!.textContent = s.n;
        row.onclick = () => {
          this.view.x = s.x;
          this.view.z = s.z;
          this.view.scale = 0.6;
          this.follow = false;
          (this.root.querySelector('.mind-tabs button[data-tab="map"]') as HTMLButtonElement).click();
          this.follow = false;
          this.view.x = s.x;
          this.view.z = s.z;
        };
        items.appendChild(row);
      }
    };
    search.oninput = render;
    search.addEventListener('keydown', (e) => e.stopPropagation());
    list.append(search, items);
    body.appendChild(list);
    render();
  }
}
