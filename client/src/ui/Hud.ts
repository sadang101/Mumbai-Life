import { formatClock, toGameTime, type PlayerPublic } from '@ml/shared';
import type { MapRenderer } from './MapRenderer.ts';

export interface MarkerInfo {
  id: string;
  x: number;
  z: number;
  yaw: number;
  color: string;
  /** Small dot without an off-screen indicator (shops). */
  small?: boolean;
  /** Name shown next to the marker on the Mindicator map. */
  label?: string;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

export class Hud {
  private timeEl: HTMLElement;
  private dayEl: HTMLElement;
  private moneyEl: HTMLElement;
  /** The bank balance beside the cash: app jobs pay into the bank, so cash alone looked like no pay. */
  private bankEl: HTMLElement;
  private partnerEl: HTMLElement;
  private mini: HTMLCanvasElement;
  private miniCtx: CanvasRenderingContext2D;
  private miniMeta: HTMLElement;
  private toastEl: HTMLElement;
  private toastTimer = 0;
  private chatEl: HTMLElement;
  private chatInput: HTMLInputElement;
  private hintEl: HTMLElement;
  readonly crosshair: HTMLElement;
  private baked: ReturnType<MapRenderer['bake']>;
  private last = { x: Infinity, z: 0, h: 0, yaw: 0, t: 0 };
  onChat?: (text: string) => void;
  /** Clicking (or tapping) the minimap. */
  onMapClick?: () => void;
  onChatOpenChange?: (open: boolean) => void;

  constructor(ui: HTMLElement, private map: MapRenderer, touch: boolean) {
    const tl = el('div', 'hud-top-left');
    const clock = el('div', 'chip');
    this.timeEl = el('span', 'big');
    this.dayEl = el('span', 'dim');
    clock.append(this.timeEl, this.dayEl);
    const money = el('div', 'chip');
    this.moneyEl = el('span', 'big money');
    this.bankEl = el('span', 'dim');
    money.title = 'Cash in hand, and in your bank account';
    money.append(this.moneyEl, this.bankEl);
    this.partnerEl = el('div', 'chip');
    tl.append(clock, money, this.partnerEl);

    const mm = el('div', 'minimap');
    this.mini = el('canvas');
    this.mini.width = this.mini.height = 380;
    this.miniCtx = this.mini.getContext('2d')!;
    mm.append(this.mini);
    mm.title = 'Map (M)';
    mm.addEventListener('click', () => this.onMapClick?.());
    this.miniMeta = el('div', 'minimap-meta');

    this.toastEl = el('div', 'toast');
    this.crosshair = el('div', 'crosshair');

    this.chatEl = el('div', 'chat');
    this.chatInput = el('input');
    this.chatInput.placeholder = 'Say something… (Enter to send, Esc to close)';
    this.chatInput.maxLength = 300;
    this.chatEl.append(this.chatInput);
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = this.chatInput.value.trim();
        if (text) this.onChat?.(text);
        this.closeChat();
      } else if (e.key === 'Escape') this.closeChat();
    });

    this.hintEl = el(
      'div',
      'hint',
      touch
        ? ''
        : 'Click to look around · <kbd>WASD</kbd> move · <kbd>Shift</kbd> run · <kbd>Space</kbd> jump · <kbd>V</kbd> camera · <kbd>P</kbd> phone · <kbd>M</kbd> map · <kbd>Enter</kbd> chat',
    );
    setTimeout(() => (this.hintEl.style.opacity = '0'), 25_000);

    ui.append(tl, mm, this.miniMeta, this.toastEl, this.chatEl, this.hintEl, this.crosshair);
    // 1 px = 2 m baked map; the minimap shows a ~380 m wide window
    this.baked = map.bake(0.5);
  }

  get chatOpen() {
    return this.chatEl.classList.contains('open');
  }

  openChat() {
    this.chatEl.classList.add('open');
    this.chatInput.value = '';
    this.chatInput.focus();
    this.onChatOpenChange?.(true);
  }

  closeChat() {
    this.chatEl.classList.remove('open');
    this.chatInput.blur();
    this.onChatOpenChange?.(false);
  }

  addChat(from: PlayerPublic, text: string) {
    const line = el('div', 'line');
    const b = el('b', from.id);
    b.textContent = from.displayName + ': ';
    line.append(b, document.createTextNode(text));
    this.chatEl.insertBefore(line, this.chatInput);
    const lines = this.chatEl.querySelectorAll('.line');
    if (lines.length > 8) lines[0].remove();
  }

  toast(text: string, ms = 2500) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  setMoney(amount: number, bank = 0) {
    this.moneyEl.textContent = '₹ ' + amount.toLocaleString('en-IN');
    this.bankEl.textContent = `🏦 ₹${bank.toLocaleString('en-IN')}`;
  }

  setPartner(p: PlayerPublic | undefined) {
    if (!p) return;
    this.partnerEl.innerHTML = `<span class="dot ${p.online ? 'on' : ''}"></span>${p.displayName} <span class="dim">${p.online ? 'online' : 'offline'}</span>`;
  }

  setClock(gameMinutes: number, running: boolean) {
    const t = toGameTime(gameMinutes);
    this.timeEl.textContent = formatClock(gameMinutes);
    this.dayEl.textContent = `Day ${t.day} · ${t.weekday.slice(0, 3)}${running ? '' : ' · paused'}`;
  }

  /** Rotating minimap centred on the player; heading = camera yaw. */
  drawMinimap(me: MarkerInfo, others: MarkerInfo[], heading: number, areaName: string) {
    // Dirty flag (PRINCIPLES.md B8): redraw when we moved or turned, or every 150 ms for moving markers.
    const now = performance.now();
    const moved = Math.abs(me.x - this.last.x) + Math.abs(me.z - this.last.z) > 0.3 || Math.abs(heading - this.last.h) > 0.01 || Math.abs(me.yaw - this.last.yaw) > 0.05;
    if (!moved && now - this.last.t < 150) return;
    this.last.x = me.x; this.last.z = me.z; this.last.h = heading; this.last.yaw = me.yaw; this.last.t = now;
    const ctx = this.miniCtx;
    const S = this.mini.width;
    const metresAcross = 380;
    const scale = S / metresAcross; // px per metre on the minimap canvas
    const b = this.baked;
    ctx.save();
    ctx.fillStyle = '#d9d3c4';
    ctx.fillRect(0, 0, S, S);
    ctx.translate(S / 2, S / 2);
    // Camera forward (sin h, cos h) in world x/z should point up on screen.
    ctx.rotate(Math.PI + heading);
    ctx.scale(scale, scale);
    ctx.translate(-me.x, -me.z);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(b.canvas, b.x0, b.z0, b.canvas.width / b.pxPerMetre, b.canvas.height / b.pxPerMetre);
    this.map.drawStations(ctx, scale, false);
    for (const o of others) {
      ctx.fillStyle = o.color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = (o.small ? 1.2 : 2) / scale;
      ctx.beginPath();
      ctx.arc(o.x, o.z, (o.small ? 4 : 7) / scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Off-screen partner indicator on the rim
    for (const o of others) {
      if (o.small) continue;
      const dx = o.x - me.x, dz = o.z - me.z;
      const dist = Math.hypot(dx, dz);
      if (dist * scale < S / 2 - 10) continue;
      const a = Math.atan2(dz, dx) + Math.PI + heading;
      const r = S / 2 - 14;
      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player arrow (relative to camera heading)
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(heading - me.yaw);
    ctx.fillStyle = me.color;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(11, 12);
    ctx.lineTo(0, 6);
    ctx.lineTo(-11, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North marker
    const na = Math.PI + heading - Math.PI / 2;
    ctx.fillStyle = '#d62828';
    ctx.font = '800 26px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', S / 2 + Math.cos(na) * (S / 2 - 22), S / 2 + Math.sin(na) * (S / 2 - 22));

    this.miniMeta.textContent = areaName;
  }
}
