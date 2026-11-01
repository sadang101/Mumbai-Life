import type { Manifest, Overview } from '../world/mapTypes.ts';

/** Colours shared by the minimap and the Mindicator map so both read the same. */
export const MAP_COLORS = {
  land: '#e8e2d4',
  water: '#8fb8d0',
  major: '#ffffff',
  majorCase: '#c7b99b',
  minor: '#f7f4ee',
  rail: '#5a5f6b',
  station: '#d62828',
};

const ROAD_STYLE: Record<string, number> = {
  motorway: 9, trunk: 9, primary: 8, secondary: 7, tertiary: 6,
  motorway_link: 5, trunk_link: 5, primary_link: 5, secondary_link: 4, tertiary_link: 4,
  residential: 3.5, unclassified: 3.5, living_street: 3, road: 3, service: 2, pedestrian: 2.5,
};

/** Decodes the run-length water mask into a canvas (1 px per mask cell). */
function waterCanvas(ov: Overview) {
  const { w, h, rle, startsWith } = ov.water;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  let v = startsWith, i = 0;
  const land = [232, 226, 212], water = [143, 184, 208];
  for (const run of rle) {
    const col = v ? water : land;
    for (let k = 0; k < run; k++, i++) {
      img.data[i * 4] = col[0];
      img.data[i * 4 + 1] = col[1];
      img.data[i * 4 + 2] = col[2];
      img.data[i * 4 + 3] = 255;
    }
    v = v ? 0 : 1;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Draws the city overview in world space onto any 2D context. The caller sets the transform
 * (world metres -> pixels) before calling draw().
 */
export class MapRenderer {
  private water: HTMLCanvasElement;

  constructor(readonly overview: Overview, readonly manifest: Manifest) {
    this.water = waterCanvas(overview);
  }

  /** scale = pixels per metre in the current transform (used for line widths and detail level). */
  draw(ctx: CanvasRenderingContext2D, scale: number, view?: { x0: number; z0: number; x1: number; z1: number }) {
    const ov = this.overview;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.water, ov.water.x0, ov.water.z0, ov.water.w * ov.water.cell, ov.water.h * ov.water.cell);

    const showMinor = scale > 0.12;
    const visible = (p: number[]) => {
      if (!view) return true;
      for (let i = 0; i < p.length; i += 2) {
        if (p[i] > view.x0 && p[i] < view.x1 && p[i + 1] > view.z0 && p[i + 1] < view.z1) return true;
      }
      return false;
    };
    const path = (p: number[]) => {
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const minPx = 1 / scale;

    // Casing pass then fill pass for major roads; minor roads single pass.
    for (const pass of [0, 1]) {
      for (const r of ov.roads) {
        const w = ROAD_STYLE[r.k] ?? 2.5;
        const major = w >= 6;
        if (!major && (!showMinor || pass === 0)) continue;
        if (!visible(r.p)) continue;
        path(r.p);
        if (pass === 0) {
          ctx.strokeStyle = MAP_COLORS.majorCase;
          ctx.lineWidth = Math.max(w * 1.6, minPx * 3);
        } else {
          ctx.strokeStyle = major ? MAP_COLORS.major : MAP_COLORS.minor;
          ctx.lineWidth = Math.max(w * (major ? 1.2 : 1), minPx * (major ? 2 : 1));
        }
        ctx.stroke();
      }
    }
    for (const r of ov.rails) {
      if (!visible(r.p)) continue;
      path(r.p);
      ctx.strokeStyle = MAP_COLORS.rail;
      ctx.lineWidth = Math.max(3, minPx * 2.5);
      ctx.setLineDash([]);
      ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1.2, minPx);
      ctx.setLineDash([minPx * 6, minPx * 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  drawStations(ctx: CanvasRenderingContext2D, scale: number, labels: boolean) {
    const r = Math.max(6, 5 / scale);
    for (const s of this.manifest.stations) {
      ctx.fillStyle = s.k === 'rail' ? MAP_COLORS.station : s.k === 'metro' ? '#1d70b8' : '#7b2d8e';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = r * 0.35;
      ctx.beginPath();
      ctx.arc(s.x, s.z, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (!labels) return;
    ctx.font = `700 ${12 / scale}px Inter, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const s of this.manifest.stations) {
      ctx.lineWidth = 3 / scale;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeText(s.n, s.x + r * 1.6, s.z);
      ctx.fillStyle = '#222';
      ctx.fillText(s.n, s.x + r * 1.6, s.z);
    }
  }

  /** Pre-renders the whole map at `pxPerMetre` for cheap minimap blits. */
  bake(pxPerMetre: number) {
    const ov = this.overview.water;
    const x0 = ov.x0, z0 = ov.z0, w = ov.w * ov.cell, h = ov.h * ov.cell;
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * pxPerMetre);
    c.height = Math.ceil(h * pxPerMetre);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(pxPerMetre, 0, 0, pxPerMetre, -x0 * pxPerMetre, -z0 * pxPerMetre);
    this.draw(ctx, pxPerMetre);
    return { canvas: c, x0, z0, pxPerMetre };
  }
}
