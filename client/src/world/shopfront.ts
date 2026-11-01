import * as THREE from 'three';

/**
 * Open shopfronts without geometry: the transparent doorway area of each shopfront atlas cell is shaded
 * as a fake room behind the facade ("interior mapping"). A ray from the eye is traced into a box (back
 * wall, side walls, floor, ceiling, a counter), and each surface is drawn procedurally for the shop's
 * category (clothing racks, cake counters, pharmacy shelves...). Costs one shader branch, no draw calls.
 */

/** Interior style per atlas cell (index = row * cols + col). */
export const enum ShopStyle {
  Shelves = 0, Medical = 1, Clothing = 2, Cakes = 3, Eatery = 4, Jewellery = 5, Salon = 6,
}

export function applyShopInterior(mat: THREE.MeshStandardMaterial, cols: number, rows: number, styles: ShopStyle[]) {
  const uniforms = {
    uCells: { value: new THREE.Vector2(cols, rows) },
    uStyles: { value: styles.map((s) => s as number).concat(new Array(Math.max(0, 16 - styles.length)).fill(0)).slice(0, 16) },
    uGain: { value: 0.75 },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'varying vec3 vShopWPos;\nvarying vec3 vShopWNrm;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vShopWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vShopWNrm = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vShopWPos;
        varying vec3 vShopWNrm;
        uniform vec2 uCells;
        uniform float uStyles[16];
        uniform float uGain;
        float sh_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec3 sh_hue(float h, float s, float v) {
          vec3 p = abs(fract(vec3(h) + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
          return v * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), s);
        }
        // Colourful goods on shelves: rows of boxes with random colours and heights.
        vec3 sh_shelves(vec2 q, float seed, vec3 wall, float sat, float val) {
          float row = floor((q.y - 0.25) / 0.42);
          float fy = fract((q.y - 0.25) / 0.42);
          if (q.y < 0.25 || row > 4.0) return wall;
          if (fy < 0.07) return vec3(0.42, 0.33, 0.24);               // shelf board
          float col = floor(q.x * 5.0);
          float h = sh_hash(vec2(col, row) + seed);
          float top = 0.45 + 0.45 * sh_hash(vec2(row, col) + seed * 1.7);
          if (fy > top) return wall * 0.8;
          float edge = step(0.08, fract(q.x * 5.0)) * step(fract(q.x * 5.0), 0.94);
          return mix(wall * 0.45, sh_hue(h, sat, val) * (0.75 + 0.25 * fy), edge);
        }
        vec3 sh_surface(float style, int face, vec3 h, vec2 cell, float W, float H, float D) {
          float seed = cell.x * 7.0 + cell.y * 13.0;
          if (face == 2) { // floor: tiles
            vec2 t = floor(h.xz * 1.6);
            float c = mod(t.x + t.y, 2.0);
            return style == 1.0 ? mix(vec3(0.85), vec3(0.72), c) : mix(vec3(0.55, 0.48, 0.4), vec3(0.42, 0.36, 0.3), c);
          }
          if (face == 3) { // ceiling: tube lights
            float tube = step(abs(fract(h.z / 1.3) - 0.5), 0.06) * step(0.2, h.x) * step(h.x, W - 0.2);
            return mix(vec3(0.62), vec3(3.0, 2.9, 2.6), tube);
          }
          if (face == 4) { // counter front
            if (style == 3.0 || style == 5.0) {
              // glass display counter with goods inside
              float g = step(0.18, h.y) * step(h.y, 0.85);
              vec3 goods = style == 3.0 ? sh_hue(0.95 - 0.12 * sh_hash(floor(h.xx * 4.0) + seed), 0.35, 0.95) : vec3(1.4, 1.1, 0.45);
              float items = step(0.5, fract(h.x * 4.0 + 0.25)) * step(h.y, 0.55);
              return mix(vec3(0.3, 0.25, 0.2), mix(vec3(0.75, 0.82, 0.85), goods, items), g);
            }
            return style == 1.0 ? vec3(0.9, 0.92, 0.9) : vec3(0.45, 0.34, 0.24);
          }
          vec2 q = face == 0 ? vec2(h.x / W, h.y) : vec2(h.z / D, h.y); // back wall or side walls
          vec3 wall = style == 1.0 ? vec3(0.88, 0.92, 0.9) : style == 5.0 ? vec3(0.4, 0.1, 0.1) : vec3(0.62, 0.55, 0.46);
          if (style == 2.0) {
            // clothing: hanging garments on a rail at 2.0 m, folded stacks below
            if (q.y > 1.98 && q.y < 2.04) return vec3(0.75);
            float slot = floor(q.x * (face == 0 ? 14.0 : 9.0));
            float len = 0.7 + 0.5 * sh_hash(vec2(slot, seed));
            if (q.y < 1.98 && q.y > 1.98 - len && fract(q.x * (face == 0 ? 14.0 : 9.0)) > 0.12)
              return sh_hue(sh_hash(vec2(seed, slot)), 0.55, 0.75) * (0.85 + 0.15 * sin(q.y * 40.0));
            if (q.y < 0.7) return sh_shelves(q, seed, wall, 0.4, 0.7);
            return wall;
          }
          if (style == 1.0) {
            // pharmacy: white shelves of small boxes, a green cross on the back wall
            if (face == 0) {
              vec2 c = vec2(q.x - 0.5, q.y - 2.35);
              if (q.y > 2.15 && ((abs(c.x) < 0.035 && abs(c.y) < 0.12) || (abs(c.y) < 0.035 && abs(c.x) < 0.12 * H / W * 2.0)))
                return vec3(0.2, 2.0, 0.6);
            }
            return sh_shelves(q, seed, wall, 0.25, 0.92);
          }
          if (style == 3.0) {
            // cakes and sweets: pastel boxes, warm wall
            return sh_shelves(q, seed + 3.0, vec3(0.95, 0.85, 0.75), 0.35, 0.95);
          }
          if (style == 4.0) {
            // eatery: menu board on the back wall, tiles below
            if (face == 0 && q.y > 1.5 && q.y < 2.4 && q.x > 0.2 && q.x < 0.8) {
              float line = step(0.6, fract(q.y * 9.0)) * step(0.25, q.x) * step(q.x, 0.75 - 0.2 * sh_hash(vec2(floor(q.y * 9.0), seed)));
              return mix(vec3(0.08, 0.12, 0.1), vec3(0.9, 0.85, 0.6), line);
            }
            if (q.y < 1.1) return mix(vec3(0.85), vec3(0.6, 0.75, 0.8), step(0.5, fract(q.x * 8.0)));
            return vec3(0.9, 0.78, 0.55);
          }
          if (style == 5.0) {
            // jewellery: glowing glass cases
            float cs = step(0.9, q.y) * step(q.y, 1.6) * step(0.12, fract(q.x * 3.0));
            return mix(wall, vec3(1.6, 1.25, 0.6) * (0.7 + 0.3 * sh_hash(floor(q * 12.0))), cs);
          }
          if (style == 6.0) {
            // salon: mirrors with a light strip
            float mir = step(0.9, q.y) * step(q.y, 2.0) * step(0.15, fract(q.x * 3.0)) * step(fract(q.x * 3.0), 0.85);
            return mix(wall, vec3(0.55, 0.7, 0.8), mir) + vec3(1.5) * step(2.05, q.y) * step(q.y, 2.12);
          }
          return sh_shelves(q, seed, wall, 0.8, 0.85);
        }
        void main() {`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // Doorway texels are transparent in the atlas: draw the room behind them.
          vec2 cellUv = vMapUv * uCells;
          vec2 cell = floor(cellUv);
          vec2 local = fract(cellUv);
          float open = 1.0 - step(0.5, texture2D(map, vMapUv).a);
          if (open > 0.5) {
            // Atlas rows are counted from the top of the canvas; v grows upwards.
            float style = uStyles[int((uCells.y - 1.0 - cell.y) * uCells.x + cell.x)];
            vec3 N = normalize(vShopWNrm);
            vec3 T = normalize(vec3(N.z, 0.0, -N.x));     // direction of increasing u along the facade
            vec3 V = normalize(vShopWPos - cameraPosition);
            vec3 d = vec3(dot(V, T), V.y, -dot(V, N));    // into the room
            d.z = max(d.z, 0.05);
            float W = 4.4, H = 2.7, D = 4.0;
            // doorway spans local x 0.04..0.96 and y 0.02..0.64 of the cell
            vec3 o = vec3((local.x - 0.04) / 0.92 * W, (local.y - 0.02) / 0.62 * H, 0.0);
            float tx = d.x > 0.0 ? (W - o.x) / d.x : -o.x / min(d.x, -1e-4);
            float ty = d.y > 0.0 ? (H - o.y) / d.y : -o.y / min(d.y, -1e-4);
            float tz = (D - o.z) / d.z;
            float t = min(min(tx, ty), tz);
            int face = t == tz ? 0 : t == tx ? 1 : (d.y > 0.0 ? 3 : 2);
            // counter 1.3 m inside, 0.9 m tall, across the middle 70%
            float tc = 1.3 / d.z;
            vec3 hc = o + d * tc;
            if (tc < t && hc.y < 0.9 && hc.x > W * 0.15 && hc.x < W * 0.85) { t = tc; face = 4; }
            vec3 hit = o + d * t;
            vec3 col = sh_surface(style, face, hit, cell, W, H, D);
            // interior lighting: brighter near the ceiling lights, a little darker towards the back
            // Corners and the back fall off; the floor near the door catches daylight.
            float edgeX = min(hit.x, W - hit.x), edgeY = min(hit.y, H - hit.y);
            float ao = smoothstep(0.0, 0.6, edgeX) * 0.35 + 0.65;
            ao *= smoothstep(0.0, 0.5, edgeY) * 0.3 + 0.7;
            float light = (style == 1.0 ? 1.0 : 0.85) * (1.0 - 0.45 * hit.z / D) * (0.7 + 0.3 * hit.y / H) * ao;
            if (face == 0) light *= 0.8;
            vec3 tint = style == 1.0 ? vec3(0.95, 1.0, 1.05) : vec3(1.05, 0.97, 0.86);
            // a hint of glassy reflection at grazing angles
            float fres = pow(1.0 - clamp(-dot(V, N), 0.0, 1.0), 4.0) * 0.35;
            diffuseColor.rgb = vec3(0.02);
            totalEmissiveRadiance = mix(col * tint * light * uGain, vec3(0.55, 0.62, 0.7), fres);
          }
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'ml_shop_interior';
  return uniforms;
}
