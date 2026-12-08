/**
 * Unified input: keyboard + mouse (pointer lock) on desktop, virtual joystick + drag-look on touch.
 * Game code reads `move`, `look` deltas and edge-triggered `pressed` actions each frame.
 */

export type Action = 'jump' | 'view' | 'phone' | 'map' | 'chat' | 'escape' | 'use' | 'inventory' | 'skip' | 'bike';

/** Line icons for the touch buttons (24x24, stroked). */
const ICONS: Record<string, string> = {
  view: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  inventory: '<path d="M6 9a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"/><path d="M9.5 6V4.5a2.5 2.5 0 0 1 5 0V6"/><path d="M9 13h6v3H9z"/>',
  run: '<path d="M5 6l6 6-6 6"/><path d="M13 6l6 6-6 6"/>',
  jump: '<path d="M12 19V6"/><path d="M6 11l6-6 6 6"/>',
  use: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7h-7M14 6h3"/>',
};

/** True only for devices whose *primary* pointer is a finger; a Windows laptop with a touchscreen still counts as mouse+keyboard. */
export function isTouchDevice() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  return coarse && !fine;
}

const INTERACTIVE = 'button, input, select, textarea, a, label, [contenteditable], .modal, .phone, .bigmap, .minimap, .dialogue .box, .login, .creator';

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
  /** Mouse held on the canvas without pointer lock (lock refused, or iframe/permissions); still lets you look around. */
  private dragging = false;
  lockFailed = false;

  private joyId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private joyVec = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private joyEl!: HTMLDivElement;
  private joyKnob!: HTMLElement;

  constructor(private canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.touch = isTouchDevice();

    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (e.repeat) return;
      const map: Record<string, Action> = { Space: 'jump', KeyV: 'view', KeyP: 'phone', KeyM: 'map', Enter: 'chat', Escape: 'escape', KeyE: 'use', KeyI: 'inventory', KeyJ: 'skip', KeyB: 'bike' };
      const a = map[e.code];
      if (a && (this.enabled || a === 'escape' || a === 'phone' || a === 'map' || a === 'inventory')) {
        this.edges.add(a);
        if (a !== 'escape') e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    // The UI layer covers the canvas, so listen on window and only skip clicks that land on real controls.
    window.addEventListener('mousedown', (e) => {
      if (this.touch || !this.enabled || e.button !== 0) return;
      if ((e.target as HTMLElement | null)?.closest?.(INTERACTIVE)) return;
      if (document.pointerLockElement !== canvas) {
        // Newer browsers return a promise here; a refusal (embedded page, too soon after Esc) falls back to drag-look.
        const asked = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        asked?.catch?.(() => (this.lockFailed = true));
      }
    });
    // The browser takes Esc for itself while the mouse is captured, so the game never sees the key:
    // losing the capture without having asked for it is how we know the player pressed it.
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement || performance.now() - this.selfRelease < 400 || !document.hasFocus()) return;
      this.onLockLost?.();
    });
    document.addEventListener('pointerlockerror', () => {
      this.lockFailed = true;
      console.warn('[input] pointer lock refused; falling back to drag-look');
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas || this.dragging) {
        this.lookDX += e.movementX;
        this.lookDY += e.movementY;
      }
    });
    window.addEventListener('mousedown', (e) => {
      if (this.touch || e.button !== 0 || document.pointerLockElement === canvas) return;
      if ((e.target as HTMLElement | null)?.closest?.(INTERACTIVE)) return;
      this.dragging = true;
    });
    window.addEventListener('mouseup', () => (this.dragging = false));
    window.addEventListener('blur', () => (this.dragging = false));
    canvas.addEventListener('wheel', (e) => (this.zoomDelta += Math.sign(e.deltaY)), { passive: true });

    if (this.touch) this.setupTouch(ui);
    else {
      const bag = document.createElement('button');
      bag.className = 'bag-btn';
      bag.title = 'Bag (I)';
      bag.innerHTML = '🎒';
      bag.onclick = () => this.edges.add('inventory');
      ui.appendChild(bag);
    }
  }

  private selfRelease = 0;
  /** The player pressed Esc while the mouse was captured (see the pointerlockchange listener). */
  onLockLost?: () => void;

  get pointerLocked() {
    return document.pointerLockElement === this.canvas;
  }

  releasePointer() {
    if (document.pointerLockElement) {
      this.selfRelease = performance.now();
      document.exitPointerLock();
    }
  }

  private setupTouch(ui: HTMLElement) {
    const layer = document.createElement('div');
    layer.className = 'touch on';
    layer.innerHTML = `
      <div class="joy"><i></i></div>
      <div class="touch-btns">
        ${['view', 'phone', 'inventory', 'bike', 'run', 'jump', 'use']
          .map((a) => `<button data-a="${a}" class="tb-${a}" aria-label="${a}"><svg viewBox="0 0 24 24">${ICONS[a]}</svg></button>`)
          .join('')}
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
          this.joyEl.style.left = `${t.clientX - 55}px`;
          this.joyEl.style.top = `${t.clientY - 55}px`;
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
