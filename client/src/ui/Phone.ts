import { formatClock } from '@ml/shared';
import type { MapRenderer } from './MapRenderer.ts';
import type { MarkerInfo } from './Hud.ts';
import { MapView } from './MapView.ts';

interface AppDef {
  id: string;
  name: string;
  icon: string;
  bg: string;
  soon?: string;
  /** Hidden on the home screen while this returns false. */
  show?: () => boolean;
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
  { id: 'food', name: 'Zappy Eats', icon: '🍛', bg: '#e23744' },
  { id: 'badhao', name: 'Badhao', icon: '📈', bg: '#00b386' },
  { id: 'homes', name: 'Homes', icon: '🏠', bg: '#f77f00' },
  { id: 'wedding', name: 'Shaadi Planner', icon: '💒', bg: '#c2185b', show: () => Phone.weddingVisible() },
];

/** Renders an app into its body element; may return a cleanup function. */
export type AppRenderer = (body: HTMLElement, phone: Phone) => (() => void) | void;

/**
 * The in-game phone: a handset that rises into the bottom-right corner (P, the phone button, or the
 * touch button), the way a phone does in a game like GTA: a real phone shape at a fixed design size,
 * scaled to fit the window, never a panel down one side. Home screen with wallpaper, clock and app
 * grid; apps open inside the screen; the bar at the bottom goes home (and from home puts the phone
 * away); P, Esc, the ⌄ button or a click outside the phone put it away.
 */
export class Phone {
  /** Set by the Wedding app: true once the couple is engaged. */
  static weddingVisible: () => boolean = () => false;
  private root: HTMLElement;
  private screen: HTMLElement;
  private statusTime: HTMLElement;
  private homeClock: HTMLElement | null = null;
  /** The Mindicator map while its tab is on screen. */
  private mapView: MapView | null = null;
  private mapViewShared: MapView | null = null;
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
    this.root.innerHTML = `
      <div class="handset">
        <i class="side vol1"></i><i class="side vol2"></i><i class="side pwr"></i>
        <div class="screen">
          <div class="status"><span class="t"></span><span class="island"></span><span class="sig">5G ▂▄▆ ▮▮▮▯</span></div>
          <button class="put-away" title="Put the phone away (P or Esc)">⌄</button>
          <button class="homebar" title="Home (on the home screen: put the phone away)"></button>
        </div>
      </div>`;
    this.screen = this.root.querySelector('.screen')!;
    this.statusTime = this.root.querySelector('.t')!;
    ui.appendChild(this.root);
    this.root.querySelector<HTMLButtonElement>('.put-away')!.onclick = () => this.setOpen(false);
    this.root.querySelector<HTMLButtonElement>('.homebar')!.onclick = () => (this.currentApp ? this.showHome() : this.setOpen(false));
    // A real phone size, scaled to the window (design size 360 x 760).
    const fit = () => {
      const s = Math.max(0.42, Math.min(1, (window.innerHeight - 28) / 760, (window.innerWidth * 0.62) / 372));
      this.root.style.setProperty('--ps', String(s));
    };
    fit();
    window.addEventListener('resize', fit);
    // Clicking anywhere outside the phone puts it away (not on the buttons that open things, though).
    document.addEventListener('pointerdown', (e) => {
      if (!this.open) return;
      const t = e.target as HTMLElement | null;
      if (!t || this.root.contains(t) || t.closest?.('.phone-btn, .touch-btns, .modal, .dialogue, .bigmap, .call, .toast')) return;
      this.setOpen(false);
    }, true);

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
    // Redraw the home screen on opening too: apps like the Shaadi Planner appear with the relationship stage.
    if (!open || !this.currentApp) this.showHome();
    this.onOpenChange?.(open);
  }

  tick(gameMinutes: number) {
    const t = formatClock(gameMinutes);
    this.statusTime.textContent = t;
    if (this.homeClock) this.homeClock.textContent = t;
    if (this.open && this.mapView) this.mapView.draw();
  }

  private clearScreen() {
    this.cleanup?.();
    this.cleanup = null;
    this.tabCleanup?.();
    this.tabCleanup = null;
    this.screen.querySelectorAll(':scope > :not(.status):not(.homebar):not(.put-away)').forEach((n) => n.remove());
    this.mapView = null;
    this.homeClock = null;
  }

  showHomeScreen() {
    this.showHome();
  }

  private showHome() {
    this.clearScreen();
    this.currentApp = null;
    const home = document.createElement('div');
    home.className = 'home';
    const clock = document.createElement('div');
    clock.className = 'home-clock';
    clock.innerHTML = `<b></b><small>Mumbai · ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</small>`;
    this.homeClock = clock.querySelector('b');
    this.homeClock!.textContent = this.statusTime.textContent;
    home.appendChild(clock);
    const grid = document.createElement('div');
    grid.className = 'home-grid';
    home.appendChild(grid);
    for (const a of APPS) {
      if (a.show && !a.show()) continue;
      const b = document.createElement('button');
      b.className = 'app-icon' + (a.soon ? ' soon' : '');
      b.dataset.app = a.id;
      b.innerHTML = `<i style="background:${a.bg}">${a.icon}</i>${a.name}`;
      this.drawBadge(b.querySelector('i')!, this.badges.get(a.id) ?? 0);
      b.onclick = () => (a.soon ? this.onToast?.(`${a.name} arrives in ${a.soon}`) : this.openApp(a.id));
      grid.appendChild(b);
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
      this.mapView = null;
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
    this.mapViewShared ??= new MapView(this.map, () => this.markers(), () => this.extraMarkers());
    const mv = this.mapViewShared;
    const fab = document.createElement('button');
    fab.className = 'fab';
    fab.textContent = '◎';
    fab.title = 'Centre on me';
    fab.onclick = () => (mv.follow = true);
    wrap.append(mv.canvas, fab);
    body.appendChild(wrap);
    this.mapView = mv;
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
          (this.root.querySelector('.mind-tabs button[data-tab="map"]') as HTMLButtonElement).click();
          this.mapViewShared?.centre(s.x, s.z, 0.6);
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
