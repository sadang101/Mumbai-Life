import type { MapRenderer } from './MapRenderer.ts';
import type { MarkerInfo } from './Hud.ts';
import { MapView, type ExtraMarker } from './MapView.ts';

/**
 * The full-screen city map (click the minimap, or press M): drag to move, scroll or pinch to zoom,
 * + and - buttons, a button to centre on yourself, a legend, and ✕ / Esc / M to close.
 */
export class BigMap {
  readonly root = document.createElement('div');
  private mv: MapView;
  open = false;
  onOpenChange?: (open: boolean) => void;

  constructor(ui: HTMLElement, map: MapRenderer, markers: () => MarkerInfo[], extra: () => ExtraMarker[], private areaName: () => string) {
    this.mv = new MapView(map, markers, extra);
    this.root.className = 'bigmap';
    this.root.innerHTML = `
      <div class="bm-frame">
        <header><div><b>Mumbai</b><small></small></div><button class="bm-x" title="Close (Esc or M)">✕</button></header>
        <div class="bm-canvas"></div>
        <div class="bm-tools">
          <button data-z="in" title="Zoom in">+</button>
          <button data-z="out" title="Zoom out">−</button>
          <button data-z="me" title="Centre on me">◎</button>
        </div>
        <div class="bm-legend">
          <span><i style="background:#4ea8ff"></i>You</span>
          <span><i style="background:#ff6fae"></i>Partner</span>
          <span><i style="background:#ffc233"></i>Objective</span>
          <span><i style="background:#7cd67c"></i>Home</span>
          <span><i class="stn"></i>Station</span>
        </div>
        <p class="bm-hint">Drag to move · scroll or pinch to zoom · Esc or M to close</p>
      </div>`;
    this.root.querySelector('.bm-canvas')!.appendChild(this.mv.canvas);
    this.root.querySelector<HTMLButtonElement>('.bm-x')!.onclick = () => this.setOpen(false);
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.bm-tools button')) {
      b.onclick = () => {
        if (b.dataset.z === 'in') this.mv.zoomBy(1.4);
        else if (b.dataset.z === 'out') this.mv.zoomBy(1 / 1.4);
        else this.mv.follow = true;
      };
    }
    // A click on the dark surround (not the map itself) closes it, like tapping outside a sheet.
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) this.setOpen(false);
    });
    ui.appendChild(this.root);
  }

  toggle() {
    this.setOpen(!this.open);
  }

  setOpen(open: boolean) {
    if (open === this.open) return;
    this.open = open;
    this.root.classList.toggle('open', open);
    if (open) {
      this.mv.follow = true;
      this.mv.view.scale = 0.5;
      this.root.querySelector('header small')!.textContent = this.areaName();
    }
    this.onOpenChange?.(open);
  }

  tick() {
    if (this.open) this.mv.draw();
  }
}
