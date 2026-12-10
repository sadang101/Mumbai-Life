import * as THREE from 'three';
import { createProps, type PropAssets } from './props.ts';
import { setKitNight } from './societyKit.ts';

/**
 * All textures are generated procedurally on canvases so the game ships with no image assets.
 * Real photo-scanned textures can replace these later without touching the builders.
 */

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, base: [number, number, number], amount: number, seed: number) {
  const r = rand(seed);
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const n = (r() - 0.5) * amount;
    img.data[i * 4] = base[0] + n;
    img.data[i * 4 + 1] = base[1] + n;
    img.data[i * 4 + 2] = base[2] + n;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, colors: string[], maxR: number, seed: number) {
  const r = rand(seed);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    ctx.globalAlpha = 0.15 + r() * 0.35;
    ctx.beginPath();
    ctx.arc(r() * w, r() * h, 0.5 + r() * maxR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function tex(c: HTMLCanvasElement, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // Ground textures are seen at grazing angles; three clamps this to the GPU's maximum.
  t.anisotropy = 16;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Converts a height-ish grayscale canvas into a tangent-space normal map. */
function normalFromCanvas(src: HTMLCanvasElement, strength: number) {
  const w = src.width, h = src.height;
  const data = src.getContext('2d')!.getImageData(0, 0, w, h).data;
  const [c, ctx] = canvas(w, h);
  const out = ctx.createImageData(w, h);
  const H = (x: number, y: number) => data[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      out.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      out.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      out.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return tex(c, true, false);
}

// ---------------------------------------------------------------- roads
/** U runs across the road (0..1), V along it; one V unit = ROAD_TEX_LENGTH metres. */
export const ROAD_TEX_LENGTH = 12;

function asphaltCanvas(markings: 'major' | 'minor' | 'none', seed: number) {
  const [c, ctx] = canvas(256, 512);
  noise(ctx, 256, 512, [62, 63, 66], 26, seed);
  speckle(ctx, 256, 512, 500, ['#2a2a2c', '#7a7a7a', '#504a44'], 2.5, seed + 1);
  // Patches and oil stains: Mumbai roads are rarely pristine.
  const r = rand(seed + 2);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(30,30,32,0.25)' : 'rgba(110,105,98,0.18)';
    ctx.beginPath();
    ctx.ellipse(r() * 256, r() * 512, 10 + r() * 30, 8 + r() * 40, r() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  if (markings === 'major') {
    // Mumbai kerbs: painted black and yellow blocks along the road edge
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = '#f1c40f';
      ctx.fillRect(0, y, 9, 32);
      ctx.fillRect(247, y, 9, 32);
      ctx.fillStyle = '#1c1c1c';
      ctx.fillRect(0, y + 32, 9, 32);
      ctx.fillRect(247, y + 32, 9, 32);
    }
    ctx.fillStyle = 'rgba(235,235,225,0.8)';
    ctx.fillRect(16, 0, 3, 512);
    ctx.fillRect(237, 0, 3, 512);
  } else if (markings === 'minor') {
    ctx.fillStyle = '#8d8a84';
    ctx.fillRect(0, 0, 8, 512);
    ctx.fillRect(248, 0, 8, 512);
  }
  if (markings === 'major') {
    ctx.fillStyle = 'rgba(240,200,60,0.9)';
    for (let y = 0; y < 512; y += 128) ctx.fillRect(126, y, 5, 70);
  } else if (markings === 'minor') {
    ctx.fillStyle = 'rgba(235,235,225,0.7)';
    for (let y = 0; y < 512; y += 128) ctx.fillRect(126, y + 20, 4, 50);
  }
  return c;
}

function pavingCanvas() {
  const [c, ctx] = canvas(256, 256);
  noise(ctx, 256, 256, [150, 140, 128], 20, 7);
  ctx.strokeStyle = 'rgba(70,64,58,0.55)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
    for (let x = (y / 32) % 2 ? 0 : 32; x <= 256; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 32); ctx.stroke();
    }
  }
  speckle(ctx, 256, 256, 200, ['#5a524a', '#c8bca8'], 2, 8);
  return c;
}

// ---------------------------------------------------------------- facades
/** One facade texture tile covers FACADE_TILE_W metres x FACADE_TILE_H metres (8 bays x 8 floors). */
export const FACADE_TILE_W = 24;
export const FACADE_TILE_H = 25.6;

function facadeCanvases(style: number, seed: number) {
  const W = 512, H = 512;
  const [c, ctx] = canvas(W, H);
  const [e, ectx] = canvas(W, H);
  const [rgh, rctx] = canvas(W, H);
  // Wall: near-white base so per-building vertex colours tint it. Weathering streaks are the Mumbai monsoon look.
  noise(ctx, W, H, [228, 226, 220], 18, seed);
  const r = rand(seed + 1);
  for (let i = 0; i < 40; i++) {
    const x = r() * W;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(60,60,55,0)');
    g.addColorStop(r(), 'rgba(60,60,55,0.12)');
    g.addColorStop(1, 'rgba(60,60,55,0.25)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + r() * 8, H);
  }
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);
  rctx.fillStyle = '#e0e0e0';
  rctx.fillRect(0, 0, W, H);

  const bay = W / 8, floor = H / 8;
  for (let fy = 0; fy < 8; fy++) {
    // Floor slab line
    ctx.fillStyle = 'rgba(80,80,75,0.25)';
    ctx.fillRect(0, fy * floor + floor - 4, W, 4);
    for (let bx = 0; bx < 8; bx++) {
      const x0 = bx * bay, y0 = fy * floor;
      let wx: number, wy: number, ww: number, wh: number;
      if (style === 2) {
        // Glass office: nearly full-bay windows
        wx = x0 + 3; wy = y0 + 6; ww = bay - 6; wh = floor - 12;
      } else if (style === 1) {
        // Chawl / old building: smaller windows with shutters
        wx = x0 + bay * 0.3; wy = y0 + floor * 0.25; ww = bay * 0.4; wh = floor * 0.5;
      } else {
        wx = x0 + bay * 0.18; wy = y0 + floor * 0.2; ww = bay * 0.64; wh = floor * 0.55;
      }
      const glass = style === 2 ? 120 + r() * 50 : 40 + r() * 25;
      ctx.fillStyle = `rgb(${glass * 0.8},${glass * 0.95},${glass * 1.1})`;
      ctx.fillRect(wx, wy, ww, wh);
      // Sky reflection gradient
      const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      g.addColorStop(0, 'rgba(200,220,255,0.25)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(wx, wy, ww, wh);
      // Frame / grille
      ctx.strokeStyle = style === 1 ? 'rgba(60,45,35,0.8)' : 'rgba(40,40,40,0.6)';
      ctx.lineWidth = style === 1 ? 3 : 2;
      ctx.strokeRect(wx, wy, ww, wh);
      ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh); ctx.stroke();
      if (style !== 2) {
        // Sill and the occasional AC unit
        ctx.fillStyle = 'rgba(90,90,85,0.6)';
        ctx.fillRect(wx - 3, wy + wh, ww + 6, 4);
        if (r() < 0.18) {
          ctx.fillStyle = '#d8d8d2';
          ctx.fillRect(wx + ww * 0.15, wy + wh + 5, ww * 0.5, floor * 0.16);
          ctx.strokeStyle = 'rgba(0,0,0,0.3)';
          ctx.strokeRect(wx + ww * 0.15, wy + wh + 5, ww * 0.5, floor * 0.16);
        }
      }
      rctx.fillStyle = '#202020';
      rctx.fillRect(wx, wy, ww, wh);
      // Lit windows at night: warm tungsten or cool tube light
      if (r() < 0.45) {
        const warm = r() < 0.7;
        ectx.fillStyle = warm ? `rgb(255,${190 + r() * 40},${110 + r() * 40})` : `rgb(${200 + r() * 30},235,255)`;
        ectx.globalAlpha = 0.55 + r() * 0.45;
        ectx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        ectx.globalAlpha = 1;
      }
    }
  }
  return { map: c, emissive: e, rough: rgh };
}

/**
 * Carved windows without extra triangles: where the roughness map marks a window (dark), the glass is
 * drawn `depth` metres behind the wall. The texture is looked up where the view ray meets that sunken
 * plane; if the ray hits the opening's side first (the lookup lands on wall), that pixel is the reveal,
 * drawn as shadowed wall. Walls are textured FACADE_TILE_W x FACADE_TILE_H metres per uv unit.
 */
function recessWindows(m: THREE.MeshStandardMaterial, depth: number) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.winDepth = { value: depth };
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `uniform float winDepth;
void main() {`)
      .replace('#include <map_fragment>', `
  // Tangent frame from screen derivatives (outside any branch: derivatives need uniform control flow)
  vec3 wq0 = dFdx(-vViewPosition), wq1 = dFdy(-vViewPosition);
  vec2 wst0 = dFdx(vMapUv), wst1 = dFdy(vMapUv);
  vec3 wN = normalize(vNormal);
  vec3 wq1p = cross(wq1, wN), wq0p = cross(wN, wq0);
  vec3 wT = normalize(wq1p * wst0.x + wq0p * wst1.x + 1e-6), wB = normalize(wq1p * wst0.y + wq0p * wst1.y + 1e-6);
  vec3 wV = normalize(vViewPosition);
  vec2 fUv = vMapUv;
  float reveal = 0.0;
  if (textureGrad(roughnessMap, vMapUv, wst0, wst1).g < 0.5) {
    float vn = max(dot(wV, wN), 0.2);
    fUv = vMapUv - vec2(dot(wV, wT), dot(wV, wB)) / vn * winDepth / vec2(${FACADE_TILE_W.toFixed(1)}, ${FACADE_TILE_H.toFixed(1)});
    reveal = step(0.5, textureGrad(roughnessMap, fUv, wst0, wst1).g);
  }
  diffuseColor *= textureGrad(map, fUv, wst0, wst1) * (1.0 - 0.45 * reveal);`)
      .replace('texture2D( emissiveMap, vEmissiveMapUv )', 'textureGrad( emissiveMap, fUv, wst0, wst1 ) * (1.0 - reveal)');
  };
}

function roofCanvas() {
  const [c, ctx] = canvas(256, 256);
  noise(ctx, 256, 256, [150, 148, 142], 30, 31);
  speckle(ctx, 256, 256, 300, ['#6a6660', '#2f2e2c', '#b9b3a8'], 4, 32);
  return c;
}

function groundCanvas() {
  const [c, ctx] = canvas(512, 512);
  // Worn city ground (packed earth and old concrete). The earlier lighter brown read as beach sand
  // under the midday sun and made the whole city look like a desert from above.
  noise(ctx, 512, 512, [94, 91, 85], 26, 41);
  // Large soft patches (damp earth, oil stains, newer cement) break up the 24 m repeat. Each is drawn
  // five times so it wraps across the tile edges.
  const r = rand(43);
  for (let i = 0; i < 44; i++) {
    const x = r() * 512, y = r() * 512, rad = 28 + r() * 86;
    const rgb = r() < 0.6 ? '50,48,44' : '146,142,132';
    const a = 0.14 + r() * 0.12;
    for (const [ox, oy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
      g.addColorStop(0, `rgba(${rgb},${a})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
    }
  }
  speckle(ctx, 512, 512, 1100, ['#48453f', '#7b786e', '#5a584b', '#8c887c'], 4, 42);
  return c;
}

function grassCanvas() {
  const [c, ctx] = canvas(256, 256);
  noise(ctx, 256, 256, [86, 112, 54], 40, 51);
  speckle(ctx, 256, 256, 1200, ['#4a6a2a', '#7a9a44', '#5b5236', '#3c5a24'], 2, 52);
  return c;
}

function gravelCanvas() {
  const [c, ctx] = canvas(256, 256);
  noise(ctx, 256, 256, [110, 102, 92], 50, 61);
  speckle(ctx, 256, 256, 1800, ['#4a4440', '#8c8276', '#6b4f3a', '#2c2a28'], 2.2, 62);
  return c;
}

function waterNormalCanvas() {
  const [c, ctx] = canvas(256, 256);
  const img = ctx.createImageData(256, 256);
  // A tileable wave height field, turned into real normals (slopes in R/G, up in B). Writing the height
  // itself into R=G=B made half the sea's normals point into the water: hard light/dark "camouflage" bands.
  const h = (x: number, y: number) =>
    Math.sin((x / 256) * Math.PI * 8 + Math.sin((y / 256) * Math.PI * 4) * 1.5) * 0.35 +
    Math.sin((y / 256) * Math.PI * 12 + Math.cos((x / 256) * Math.PI * 6) * 2) * 0.25 +
    Math.sin(((x + y) / 256) * Math.PI * 18) * 0.12;
  const k = 3; // slope strength
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const nx = -(h(x + 1, y) - h(x - 1, y)) * k, ny = (h(x, y + 1) - h(x, y - 1)) * k;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * 256 + x) * 4;
      img.data[i] = (nx / len * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------- material set
export interface Materials {
  roadMajor: THREE.MeshStandardMaterial;
  roadMinor: THREE.MeshStandardMaterial;
  roadPlain: THREE.MeshStandardMaterial;
  footway: THREE.MeshStandardMaterial;
  facades: THREE.MeshStandardMaterial[];
  /** Building entrance doors (vertex-coloured). */
  door: THREE.MeshStandardMaterial;
  /** Window grilles and balcony rails: see-through bars, one texture tile per 0.5 m (vertex-coloured). */
  grille: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  pitch: THREE.MeshStandardMaterial;
  sand: THREE.MeshStandardMaterial;
  ballast: THREE.MeshStandardMaterial;
  rail: THREE.MeshStandardMaterial;
  platform: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  creek: THREE.MeshStandardMaterial;
  tank: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
  leaves: THREE.MeshStandardMaterial;
  props: PropAssets;
  /** 0 = full day, 1 = full night. Drives lit windows. */
  setNight(n: number): void;
  /** 0 = dry, 1 = soaked (monsoon): roads and pavements go darker and glossy. */
  setWet(w: number): void;
  tickWater(t: number): void;
}

export function createMaterials(): Materials {
  const roadFlat = (map: THREE.Texture, order: number) => {
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, depthWrite: false });
    (m as any).userData.order = order;
    return m;
  };

  const asphaltMajor = asphaltCanvas('major', 11);
  const asphaltMinor = asphaltCanvas('minor', 12);
  const asphaltPlain = asphaltCanvas('none', 13);
  const roadNormal = normalFromCanvas(asphaltPlain, 1.2);

  const roadMajor = roadFlat(tex(asphaltMajor), 3);
  const roadMinor = roadFlat(tex(asphaltMinor), 2);
  const roadPlain = roadFlat(tex(asphaltPlain), 2);
  for (const m of [roadMajor, roadMinor, roadPlain]) m.normalMap = roadNormal;
  const footway = roadFlat(tex(pavingCanvas()), 1);

  const facades = [0, 1, 2].map((style) => {
    const { map, emissive, rough } = facadeCanvases(style, 100 + style * 17);
    return new THREE.MeshStandardMaterial({
      map: tex(map),
      emissiveMap: tex(emissive),
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0,
      roughnessMap: tex(rough, true, false),
      roughness: 1,
      metalness: style === 2 ? 0.2 : 0.05,
      vertexColors: true,
    });
  });
  // Office glass sits nearly flush; plastered walls have deep window openings.
  facades.forEach((m, style) => recessWindows(m, style === 2 ? 0.12 : 0.3));

  let wetNow = 0;
  const roofTex = tex(roofCanvas());
  const roof = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.95, vertexColors: true });

  const groundTex = tex(groundCanvas());
  groundTex.repeat.set(1 / 24, 1 / 24);
  const ground = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, normalMap: normalFromCanvas(groundCanvas(), 2) });
  ground.normalMap!.repeat.set(1 / 24, 1 / 24);

  const grassTex = tex(grassCanvas());
  const grass = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, depthWrite: false });
  const pitch = new THREE.MeshStandardMaterial({ map: grassTex, color: 0xb8d68a, roughness: 1, depthWrite: false });
  const sand = new THREE.MeshStandardMaterial({ color: 0xd8c39a, map: tex(gravelCanvas()), roughness: 1, depthWrite: false });

  const ballast = new THREE.MeshStandardMaterial({ map: tex(gravelCanvas()), roughness: 1, depthWrite: false });
  const rail = new THREE.MeshStandardMaterial({ color: 0x8a8d92, metalness: 0.85, roughness: 0.35 });
  const platform = new THREE.MeshStandardMaterial({ map: tex(pavingCanvas()), color: 0xc9c2b6, roughness: 0.9 });

  const waterNormal = tex(waterNormalCanvas(), true, false);
  waterNormal.repeat.set(1 / 40, 1 / 40);
  const water = new THREE.MeshStandardMaterial({
    color: 0x2b4f5c, roughness: 0.12, metalness: 0.35, normalMap: waterNormal, normalScale: new THREE.Vector2(0.6, 0.6),
  });
  const creek = new THREE.MeshStandardMaterial({ color: 0x3c4a3a, roughness: 0.3, metalness: 0.2, depthWrite: false });

  const tank = new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.6 });
  const trunk = new THREE.MeshStandardMaterial({ color: 0x4b3a2a, roughness: 1 });
  const leaves = new THREE.MeshStandardMaterial({ color: 0x3f6b2c, roughness: 0.9, flatShading: true });

  const props = createProps(footway.map!);

  const door = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  // Vertical bars every 12.5 cm and a rail every 25 cm; the left column is solid bar, for caps.
  const [gc, gctx] = canvas(64, 64);
  gctx.fillStyle = '#fff';
  for (let x = 0; x < 64; x += 16) gctx.fillRect(x, 0, 3, 64);
  gctx.fillRect(0, 0, 64, 3);
  gctx.fillRect(0, 32, 64, 3);
  const grille = new THREE.MeshStandardMaterial({ map: tex(gc), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 });

  return {
    roadMajor, roadMinor, roadPlain, footway, facades, door, grille, roof, ground, grass, pitch, sand, ballast, rail, platform, water, creek, tank, trunk, leaves, props,
    setNight(n) {
      for (const f of facades) f.emissiveIntensity = n * 1.6;
      props.setNight(n);
      setKitNight(n);
    },
    tickWater(t) {
      waterNormal.offset.set(t * 0.004, t * 0.0025);
    },
    setWet(w) {
      if (Math.abs(w - wetNow) < 0.01) return;
      wetNow = w;
      // Wet asphalt is darker and nearly a mirror; paving less so. Colour multiplies the texture.
      for (const m of [roadMajor, roadMinor, roadPlain]) {
        // Glossy but not a mirror: a mirror reflects the bright sky and reads as white glare.
        m.roughness = 0.92 - 0.4 * w;
        m.color.setScalar(1 - 0.42 * w);
      }
      footway.roughness = 0.92 - 0.25 * w;
      footway.color.setScalar(1 - 0.28 * w);
      ground.color.setScalar(1 - 0.25 * w);
    },
  };
}
