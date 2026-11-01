/**
 * Frame profiler (PRINCIPLES.md §A1). Systems wrap their work in `prof.begin('crowd') … prof.end('crowd')`;
 * F3 shows smoothed milliseconds per slice against its budget, plus fps, hitches and renderer stats.
 * Costs two performance.now() calls per slice when hidden.
 */
export interface RenderStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

const BUDGET: Record<string, number> = {
  input: 0.5, sim: 2.0, world: 2.5, stream: 1.5, render: 4.0, hud: 0.5,
};

export class Profiler {
  private starts = new Map<string, number>();
  private avg = new Map<string, number>();
  private peak = new Map<string, number>();
  private frameStart = 0;
  private frameAvg = 16.6;
  private hitches = 0;
  private el: HTMLElement | null = null;
  private visible = false;
  private lastDraw = 0;
  stats: RenderStats = { calls: 0, triangles: 0, geometries: 0, textures: 0 };
  /** Simulation steps run this frame (fixed timestep). */
  steps = 0;

  constructor(private ui: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.toggle();
      }
    });
  }

  toggle() {
    this.visible = !this.visible;
    if (this.visible && !this.el) {
      this.el = document.createElement('pre');
      this.el.className = 'profiler';
      this.ui.appendChild(this.el);
    }
    if (this.el) this.el.style.display = this.visible ? '' : 'none';
  }

  frameBegin() {
    const now = performance.now();
    if (this.frameStart) {
      const dt = now - this.frameStart;
      this.frameAvg += (dt - this.frameAvg) * 0.05;
      if (dt > 50) this.hitches++;
    }
    this.frameStart = now;
  }

  begin(name: string) {
    this.starts.set(name, performance.now());
  }

  end(name: string) {
    const s = this.starts.get(name);
    if (s === undefined) return;
    const ms = performance.now() - s;
    const a = this.avg.get(name) ?? ms;
    this.avg.set(name, a + (ms - a) * 0.08);
    this.peak.set(name, Math.max((this.peak.get(name) ?? 0) * 0.995, ms));
  }

  /** Redraws the overlay at most 4 times a second. */
  frameEnd() {
    if (!this.visible || !this.el) return;
    const now = performance.now();
    if (now - this.lastDraw < 250) return;
    this.lastDraw = now;
    const lines = [`${(1000 / this.frameAvg).toFixed(0)} fps · ${this.frameAvg.toFixed(1)} ms · hitches ${this.hitches} · steps ${this.steps}`];
    for (const [name, ms] of this.avg) {
      const budget = BUDGET[name];
      const flag = budget && ms > budget ? ' ⚠' : '';
      lines.push(`${name.padEnd(8)} ${ms.toFixed(2).padStart(6)} ms  peak ${(this.peak.get(name) ?? 0).toFixed(1).padStart(5)}${budget ? `  / ${budget}` : ''}${flag}`);
    }
    const s = this.stats;
    lines.push(`draws ${s.calls} · tris ${(s.triangles / 1e6).toFixed(2)}M · geo ${s.geometries} · tex ${s.textures}`);
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    if (mem) lines.push(`js heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB`);
    this.el.textContent = lines.join('\n');
  }
}
