import type { MapRenderer } from './MapRenderer.ts';
import type { MarkerInfo } from './Hud.ts';

export type ExtraMarker = { x: number; z: number; color: string; label?: string };

/**
 * A pannable, zoomable city map on a canvas: drag (or one finger) to move, wheel or pinch to zoom,
 * follows you until you drag it away. Used full-screen (BigMap) and inside the phone (Mindicator).
 */
export class MapView {
  readonly canvas = document.createElement('canvas');
  readonly view = { x: 0, z: 0, scale: 0.35 };
  follow = true;

  constructor(private map: MapRenderer, private markers: () => MarkerInfo[], private extra: () => ExtraMarker[] = () => []) {
    const c = this.canvas;
    c.style.touchAction = 'none';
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
    }, { passive: false });
  }

  zoomBy(f: number) {
    this.view.scale = Math.min(4, Math.max(0.05, this.view.scale * f));
  }

  centre(x: number, z: number, scale?: number) {
    this.follow = false;
    this.view.x = x;
    this.view.z = z;
    if (scale) this.view.scale = scale;
  }

  draw() {
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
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
    for (const e of this.extra()) {
      ctx.fillStyle = e.color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 / s;
      ctx.beginPath();
      ctx.arc(e.x, e.z, 7 / s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (e.label && this.view.scale > 0.12) {
        ctx.font = `700 ${11 / s}px Inter, sans-serif`;
        ctx.lineWidth = 3 / s;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(e.label, e.x + 10 / s, e.z + 4 / s);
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
}
