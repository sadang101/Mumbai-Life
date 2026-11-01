/**
 * Unified input: keyboard + mouse (pointer lock) on desktop, virtual joystick + drag-look on touch.
 * Game code reads `move`, `look` deltas and edge-triggered `pressed` actions each frame.
 */

export type Action = 'jump' | 'view' | 'phone' | 'map' | 'chat' | 'escape' | 'use' | 'inventory' | 'skip';

export class Input {
  /** Movement intent in camera space: x = right, y = forward, each -1..1. */
  readonly move = { x: 0, y: 0 };
  run = false;
  jumpHeld = false;
  /** Accumulated look delta in pixels since last frame. */
  private lookDX = 0;
  private lookDY = 0;
  zoomDelta = 0;
  private keys = new Set<string>();
  private edges = new Set<Action>();
  /** When false, game keys are ignored (e.g. while typing in chat or using the phone). */
  enabled = true;
  readonly touch: boolean;
  private runToggle = false;

  private joyId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private joyVec = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private joyEl!: HTMLDivElement;
  private joyKnob!: HTMLElement;

  constructor(private canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (e.repeat) return;
      const map: Record<string, Action> = { Space: 'jump', KeyV: 'view', KeyP: 'phone', KeyM: 'map', Enter: 'chat', Escape: 'escape', KeyE: 'use', KeyI: 'inventory', KeyJ: 'skip' };
      const a = map[e.code];
      if (a && (this.enabled || a === 'escape' || a === 'phone' || a === 'map' || a === 'inventory')) {
        this.edges.add(a);
        if (a !== 'escape') e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('click', () => {
      if (!this.touch && this.enabled && document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) {
        this.lookDX += e.movementX;
        this.lookDY += e.movementY;
      }
    });
    canvas.addEventListener('wheel', (e) => (this.zoomDelta += Math.sign(e.deltaY)), { passive: true });

    if (this.touch) this.setupTouch(ui);
  }

  get pointerLocked() {
    return document.pointerLockElement === this.canvas;
  }

  releasePointer() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private setupTouch(ui: HTMLElement) {
    const layer = document.createElement('div');
    layer.className = 'touch on';
    layer.innerHTML = `
      <div class="joy"><i></i></div>
      <div class="touch-btns">
        <button data-a="view">VIEW</button>
        <button data-a="run">RUN</button>
        <button data-a="phone">📱</button>
        <button data-a="jump">JUMP</button>
        <button data-a="inventory">BAG</button>
        <button data-a="use">USE</button>
      </div>`;
    ui.appendChild(layer);
    this.joyEl = layer.querySelector('.joy')!;
    this.joyKnob = this.joyEl.querySelector('i')!;

    layer.querySelectorAll<HTMLButtonElement>('.touch-btns button').forEach((b) => {
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const a = b.dataset.a!;
        if (a === 'run') {
          this.runToggle = !this.runToggle;
          b.classList.toggle('on', this.runToggle);
        } else {
          if (a === 'jump') this.jumpHeld = true;
          this.edges.add(a as Action);
        }
      });
      b.addEventListener('touchend', () => {
        if (b.dataset.a === 'jump') this.jumpHeld = false;
      });
    });

    const onStart = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.clientX < window.innerWidth * 0.45 && this.joyId === null) {
          this.joyId = t.identifier;
          this.joyOrigin = { x: t.clientX, y: t.clientY };
          this.joyEl.style.display = 'block';
          this.joyEl.style.left = `${t.clientX - 60}px`;
          this.joyEl.style.top = `${t.clientY - 60}px`;
        } else if (this.lookId === null) {
          this.lookId = t.identifier;
          this.lookLast = { x: t.clientX, y: t.clientY };
        }
      }
    };
    const onMove = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.joyId) {
          let dx = t.clientX - this.joyOrigin.x, dy = t.clientY - this.joyOrigin.y;
          const len = Math.hypot(dx, dy), max = 50;
          if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
          this.joyVec = { x: dx / max, y: -dy / max };
          this.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
        } else if (t.identifier === this.lookId) {
          this.lookDX += (t.clientX - this.lookLast.x) * 1.6;
          this.lookDY += (t.clientY - this.lookLast.y) * 1.6;
          this.lookLast = { x: t.clientX, y: t.clientY };
        }
      }
    };
    const onEnd = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.joyId) {
          this.joyId = null;
          this.joyVec = { x: 0, y: 0 };
          this.joyEl.style.display = 'none';
          this.joyKnob.style.transform = '';
        } else if (t.identifier === this.lookId) this.lookId = null;
      }
    };
    this.canvas.addEventListener('touchstart', onStart, { passive: true });
    this.canvas.addEventListener('touchmove', onMove, { passive: true });
    this.canvas.addEventListener('touchend', onEnd);
    this.canvas.addEventListener('touchcancel', onEnd);
  }

  /** Call once per frame before reading state. */
  poll() {
    const k = (c: string) => this.enabled && this.keys.has(c);
    let x = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    let y = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    if (this.touch && (this.joyVec.x || this.joyVec.y)) {
      x = this.joyVec.x;
      y = this.joyVec.y;
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    this.move.x = this.enabled ? x : 0;
    this.move.y = this.enabled ? y : 0;
    this.run = this.enabled && (k('ShiftLeft') || k('ShiftRight') || this.runToggle);
    if (!this.touch) this.jumpHeld = k('Space');
  }

  takeLook() {
    const d = { x: this.lookDX, y: this.lookDY };
    this.lookDX = this.lookDY = 0;
    return this.enabled ? d : { x: 0, y: 0 };
  }

  takeZoom() {
    const z = this.zoomDelta;
    this.zoomDelta = 0;
    return z;
  }

  pressed(a: Action) {
    if (this.edges.has(a)) {
      this.edges.delete(a);
      return true;
    }
    return false;
  }

  endFrame() {
    this.edges.clear();
  }
}
