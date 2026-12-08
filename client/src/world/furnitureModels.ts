import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FurnitureDef } from '@ml/shared';

/**
 * Procedural furniture (PHASE5.md 5C): bevelled boxes, cushions, turned legs, no crates. Each model is
 * built facing +z, centred on its footprint, standing on y = 0, then merged per colour so a piece costs
 * one to three draw calls.
 */
const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: number, rough = 0.7, metal = 0, emissive = 0) {
  const key = `${color}:${rough}:${metal}:${emissive}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: emissive ? 1.4 : 0 });
    mats.set(key, m);
  }
  return m;
}

const shade = (c: number, f: number) => {
  const col = new THREE.Color(c);
  col.multiplyScalar(f);
  return col.getHex();
};

class Parts {
  private by = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();

  private put(g: THREE.BufferGeometry, m: THREE.MeshStandardMaterial) {
    let list = this.by.get(m);
    if (!list) this.by.set(m, (list = []));
    list.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
  }

  /** Bevelled box centred at (x, y, z). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, r = 0.02, rough = 0.7, metal = 0) {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
    g.translate(x, y, z);
    this.put(g, mat(color, rough, metal));
    return this;
  }

  cyl(rTop: number, rBot: number, h: number, x: number, y: number, z: number, color: number, rough = 0.7, seg = 16, metal = 0, emissive = 0) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    g.translate(x, y, z);
    this.put(g, mat(color, rough, metal, emissive));
    return this;
  }

  /** Cylinder lying along z (clock faces, wall discs). */
  cylZ(r: number, h: number, x: number, y: number, z: number, color: number, rough = 0.7, seg = 28) {
    const g = new THREE.CylinderGeometry(r, r, h, seg);
    g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    this.put(g, mat(color, rough));
    return this;
  }

  sph(r: number, x: number, y: number, z: number, color: number, sy = 1, rough = 0.85) {
    const g = new THREE.SphereGeometry(r, 16, 10);
    g.scale(1, sy, 1);
    g.translate(x, y, z);
    this.put(g, mat(color, rough));
    return this;
  }

  /** Four legs under a rectangle of w × d at height h. */
  legs(w: number, d: number, h: number, color: number, r = 0.025, inset = 0.05) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.cyl(r, r * 0.8, h, sx * (w / 2 - inset), h / 2, sz * (d / 2 - inset), color, 0.5);
    return this;
  }

  build() {
    const g = new THREE.Group();
    for (const [m, geos] of this.by) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      for (const x of geos) x.dispose();
    }
    return g;
  }
}

type Builder = (p: Parts, d: FurnitureDef) => void;

const RECIPES: Record<FurnitureDef['model'], Builder> = {
  bed(p, d) {
    const dark = shade(d.color, 0.75);
    p.box(d.w, 0.22, d.d, 0, 0.19, 0, d.color, 0.03);
    p.legs(d.w, d.d, 0.08, dark, 0.03, 0.06);
    p.box(d.w - 0.08, d.h - 0.3, d.d - 0.1, 0, 0.3 + (d.h - 0.3) / 2, 0.02, 0xefe9df, 0.07, 0.95);
    // Bedsheet fold and pillows
    p.box(d.w - 0.06, 0.03, d.d * 0.55, 0, d.h + 0.005, d.d * 0.2, 0x7a93b3, 0.015, 0.95);
    const n = d.w > 1.3 ? 2 : 1;
    for (let i = 0; i < n; i++) p.box((d.w - 0.2) / n - 0.06, 0.1, 0.4, (i - (n - 1) / 2) * (d.w / n), d.h + 0.05, -d.d / 2 + 0.34, 0xfaf7f0, 0.05, 0.95);
    // Headboard
    p.box(d.w + 0.04, d.h + 0.4, 0.06, 0, (d.h + 0.4) / 2, -d.d / 2 + 0.03, dark, 0.03);
  },
  cot(p, d) {
    p.box(d.w, 0.05, d.d, 0, 0.3, 0, d.color);
    p.box(d.w - 0.1, 0.1, d.d - 0.1, 0, 0.38, 0, 0xf5efe3, 0.04, 0.95);
    for (let i = 0; i < 9; i++) {
      p.cyl(0.012, 0.012, 0.55, -d.w / 2 + 0.03 + (i * (d.w - 0.06)) / 8, 0.6, d.d / 2 - 0.02, d.color);
      p.cyl(0.012, 0.012, 0.55, -d.w / 2 + 0.03 + (i * (d.w - 0.06)) / 8, 0.6, -d.d / 2 + 0.02, d.color);
    }
    p.legs(d.w, d.d, 0.3, d.color);
    p.box(d.w, 0.05, 0.05, 0, 0.88, d.d / 2 - 0.02, d.color);
    p.box(d.w, 0.05, 0.05, 0, 0.88, -d.d / 2 + 0.02, d.color);
  },
  sofa(p, d) {
    const dark = shade(d.color, 0.8);
    const lshape = d.d > 1.2;
    const bd = lshape ? 0.9 : d.d;
    p.box(d.w, 0.28, bd, 0, 0.24, -d.d / 2 + bd / 2, dark, 0.05);
    p.legs(d.w, bd, 0.1, 0x2b2b2b, 0.025, 0.08);
    const seats = Math.max(2, Math.round(d.w / 0.7));
    const sw = (d.w - 0.3) / seats;
    for (let i = 0; i < seats; i++) p.box(sw - 0.02, 0.16, bd - 0.28, -d.w / 2 + 0.15 + sw * (i + 0.5), 0.46, -d.d / 2 + bd / 2 + 0.1, d.color, 0.07, 0.95);
    p.box(d.w, d.h - 0.3, 0.2, 0, 0.3 + (d.h - 0.3) / 2, -d.d / 2 + 0.1, d.color, 0.07, 0.95);
    for (const s of [-1, 1]) p.box(0.15, 0.3, bd, s * (d.w / 2 - 0.075), 0.5, -d.d / 2 + bd / 2, dark, 0.06);
    if (lshape) {
      p.box(0.95, 0.28, d.d - bd, d.w / 2 - 0.475, 0.24, d.d / 2 - (d.d - bd) / 2, dark, 0.05);
      p.box(0.85, 0.16, d.d - bd - 0.1, d.w / 2 - 0.5, 0.46, d.d / 2 - (d.d - bd) / 2, d.color, 0.07, 0.95);
    }
    // Scatter cushions
    p.box(0.38, 0.38, 0.12, -d.w / 2 + 0.38, 0.66, -d.d / 2 + 0.3, shade(d.color, 1.35), 0.05, 0.95);
  },
  armchair(p, d) {
    const dark = shade(d.color, 0.8);
    p.box(d.w, 0.28, d.d, 0, 0.24, 0, dark, 0.06);
    p.legs(d.w, d.d, 0.1, 0x2b2b2b, 0.025, 0.08);
    p.box(d.w - 0.34, 0.16, d.d - 0.28, 0, 0.46, 0.08, d.color, 0.07, 0.95);
    p.box(d.w, d.h - 0.3, 0.18, 0, 0.3 + (d.h - 0.3) / 2, -d.d / 2 + 0.09, d.color, 0.08, 0.95);
    for (const s of [-1, 1]) p.box(0.15, 0.3, d.d, s * (d.w / 2 - 0.075), 0.5, 0, dark, 0.06);
  },
  chair(p, d) {
    const seatY = Math.min(0.46, d.h * 0.5);
    p.box(d.w, 0.05, d.d, 0, seatY, 0, d.color, 0.02);
    p.box(d.w - 0.04, d.h - seatY - 0.05, 0.04, 0, seatY + (d.h - seatY) / 2, -d.d / 2 + 0.03, d.color, 0.02);
    p.legs(d.w, d.d, seatY, shade(d.color, 0.75), 0.02, 0.04);
  },
  table(p, d) {
    const round = Math.abs(d.w - d.d) < 0.01;
    if (round) {
      p.cyl(d.w / 2, d.w / 2, 0.05, 0, d.h - 0.025, 0, d.color, 0.5, 28);
      p.cyl(0.06, 0.09, d.h - 0.05, 0, (d.h - 0.05) / 2, 0, shade(d.color, 0.7), 0.5);
      p.cyl(0.3, 0.3, 0.03, 0, 0.015, 0, shade(d.color, 0.7), 0.5);
    } else {
      p.box(d.w, 0.05, d.d, 0, d.h - 0.025, 0, d.color, 0.02, 0.5);
      p.legs(d.w, d.d, d.h - 0.05, shade(d.color, 0.75), 0.035, 0.06);
    }
  },
  coffee(p, d) {
    p.box(d.w, 0.04, d.d, 0, d.h - 0.02, 0, d.color, 0.02, 0.35);
    p.box(d.w - 0.1, 0.03, d.d - 0.1, 0, 0.14, 0, shade(d.color, 0.75), 0.01);
    p.legs(d.w, d.d, d.h - 0.04, 0x3d3d3d, 0.02, 0.05);
  },
  tv(p, d) {
    if (d.mount) {
      p.box(d.w, d.h, 0.05, 0, d.h / 2, 0, 0x151515, 0.01, 0.3);
      p.box(d.w - 0.06, d.h - 0.06, 0.01, 0, d.h / 2, 0.028, 0x1c2733, 0.005, 0.1);
      return;
    }
    p.box(d.w, 0.5, d.d, 0, 0.25, 0, 0x4a3a2c, 0.03);
    for (const s of [-1, 0, 1]) p.box(d.w / 3 - 0.06, 0.38, 0.01, s * (d.w / 3), 0.25, d.d / 2 + 0.003, 0x3a2d22, 0.01);
    p.cyl(0.03, 0.03, 0.1, 0, 0.55, 0, 0x222222);
    p.box(d.w - 0.3, d.h - 0.6, 0.05, 0, 0.6 + (d.h - 0.6) / 2, 0, 0x111111, 0.01, 0.3);
    p.box(d.w - 0.36, d.h - 0.66, 0.01, 0, 0.6 + (d.h - 0.6) / 2, 0.03, 0x1c2733, 0.005, 0.1);
  },
  wardrobe(p, d) {
    p.box(d.w, d.h, d.d, 0, d.h / 2, 0, d.color, 0.02);
    const n = d.w > 1.5 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      p.box(d.w / n - 0.03, d.h - 0.1, 0.02, -d.w / 2 + (d.w / n) * (i + 0.5), d.h / 2, d.d / 2 + 0.005, shade(d.color, 1.08), 0.01);
      p.box(0.02, 0.22, 0.03, -d.w / 2 + (d.w / n) * (i + (i % 2 ? 0.15 : 0.85)), d.h / 2, d.d / 2 + 0.03, 0xc9c9c9, 0.01, 0.3, 0.8);
    }
    p.box(d.w + 0.04, 0.06, d.d + 0.04, 0, d.h + 0.03, 0, shade(d.color, 0.8), 0.015);
  },
  shelf(p, d) {
    if (d.h < 0.4) {
      p.box(d.w, 0.04, d.d, 0, 0.02, 0, d.color);
      p.box(0.04, 0.12, 0.04, -d.w / 3, -0.06, -d.d / 2 + 0.02, 0x333333);
      p.box(0.04, 0.12, 0.04, d.w / 3, -0.06, -d.d / 2 + 0.02, 0x333333);
      for (let i = 0; i < 4; i++) p.box(0.05 + (i % 2) * 0.03, 0.18, 0.14, -d.w / 3 + i * 0.2, 0.13, 0, [0xc2563a, 0x3a6ea8, 0xd9a21b, 0x4c8a3a][i]);
      return;
    }
    p.box(0.03, d.h, d.d, -d.w / 2 + 0.015, d.h / 2, 0, d.color);
    p.box(0.03, d.h, d.d, d.w / 2 - 0.015, d.h / 2, 0, d.color);
    p.box(d.w, d.h, 0.015, 0, d.h / 2, -d.d / 2 + 0.01, shade(d.color, 0.8));
    const rows = Math.max(4, Math.round(d.h / 0.38));
    const cols = [0xc2563a, 0x3a6ea8, 0xd9a21b, 0x4c8a3a, 0x8a4a7a, 0xe8e2d0];
    for (let r = 0; r <= rows; r++) {
      const y = (d.h * r) / rows;
      p.box(d.w, 0.03, d.d, 0, Math.max(0.015, Math.min(y, d.h - 0.015)), 0, d.color);
      if (r < rows) {
        let x = -d.w / 2 + 0.06;
        for (let b = 0; b < 8 && x < d.w / 2 - 0.1; b++) {
          const bw = 0.04 + ((r * 7 + b * 3) % 4) * 0.012, bh = (d.h / rows) * (0.6 + ((r + b) % 3) * 0.12);
          p.box(bw, bh, d.d * 0.7, x + bw / 2, y + 0.03 + bh / 2, 0, cols[(r + b * 2) % cols.length], 0.005);
          x += bw + 0.012;
        }
      }
    }
  },
  desk(p, d) {
    p.box(d.w, 0.04, d.d, 0, d.h - 0.02, 0, d.color, 0.02, 0.5);
    for (const s of [-1, 1]) p.box(0.04, d.h - 0.04, d.d - 0.06, s * (d.w / 2 - 0.04), (d.h - 0.04) / 2, 0, shade(d.color, 0.8));
    p.box(d.w - 0.1, 0.25, 0.02, 0, d.h - 0.2, -d.d / 2 + 0.03, shade(d.color, 0.8));
    if (d.w > 1.4 && d.d > 1.2) p.box(d.w * 0.45, 0.04, d.d - 0.05, d.w / 2 - d.w * 0.225, d.h - 0.02, 0, d.color); // L wing
    // Monitor and lamp
    p.box(0.55, 0.33, 0.03, 0, d.h + 0.25, -d.d / 2 + 0.2, 0x151515, 0.01, 0.3);
    p.box(0.06, 0.18, 0.06, 0, d.h + 0.09, -d.d / 2 + 0.2, 0x333333);
  },
  stool(p, d) {
    if (d.w >= d.d - 0.01 && d.h <= 0.45 && d.id === 'pouf') {
      p.cyl(d.w / 2, d.w / 2 - 0.03, d.h, 0, d.h / 2, 0, d.color, 0.95, 20);
      return;
    }
    p.box(d.w, 0.04, d.d, 0, d.h - 0.02, 0, d.color, 0.02);
    p.legs(d.w, d.d, d.h - 0.04, shade(d.color, 0.7), 0.02, 0.04);
    if (d.h < 0.6 && d.w > 0.4) p.box(d.w - 0.08, 0.1, 0.02, 0, d.h - 0.12, d.d / 2 - 0.03, shade(d.color, 0.85));
  },
  rug(p, d) {
    const round = Math.abs(d.w - d.d) < 0.01;
    const edge = shade(d.color, 0.55);
    if (round) {
      p.cyl(d.w / 2, d.w / 2, 0.02, 0, 0.01, 0, edge, 1, 32);
      p.cyl(d.w / 2 - 0.1, d.w / 2 - 0.1, 0.022, 0, 0.011, 0, d.color, 1, 32);
      p.cyl(d.w / 4, d.w / 4, 0.024, 0, 0.012, 0, shade(d.color, 1.25), 1, 24);
    } else {
      p.box(d.w, 0.02, d.d, 0, 0.01, 0, edge, 0.006, 1);
      p.box(d.w - 0.18, 0.022, d.d - 0.18, 0, 0.011, 0, d.color, 0.006, 1);
      p.box(d.w - 0.5, 0.024, d.d - 0.5, 0, 0.012, 0, shade(d.color, 1.25), 0.006, 1);
    }
  },
  plant(p, d) {
    const pot = 0x9c5b34;
    const ph = Math.min(0.35, d.h * 0.4);
    p.cyl(d.w * 0.4, d.w * 0.3, ph, 0, ph / 2, 0, pot, 0.8, 18);
    p.cyl(d.w * 0.38, d.w * 0.38, 0.02, 0, ph, 0, 0x3a2a1c, 1, 18);
    const leaves = d.h > 1 ? 6 : 4;
    for (let i = 0; i < leaves; i++) {
      const a = (i / leaves) * Math.PI * 2, t = i / leaves;
      p.sph(d.w * (0.28 - t * 0.06), Math.cos(a) * d.w * 0.18, ph + (d.h - ph) * (0.35 + 0.6 * t), Math.sin(a) * d.w * 0.18, shade(d.color, 0.85 + t * 0.4), 1.3);
    }
    if (d.h > 1) p.cyl(0.015, 0.02, d.h - ph, 0, ph + (d.h - ph) / 2, 0, 0x6b4f35);
  },
  lamp(p, d) {
    const tall = d.h > 1;
    if (tall) {
      p.cyl(0.14, 0.16, 0.03, 0, 0.015, 0, 0x2b2b2b, 0.4, 20, 0.6);
      p.cyl(0.012, 0.012, d.h - 0.4, 0, 0.03 + (d.h - 0.4) / 2, 0, 0x2b2b2b, 0.4, 8, 0.6);
    } else {
      p.cyl(0.07, 0.09, 0.05, 0, 0.025, 0, 0x6b4f35, 0.6);
      p.cyl(0.02, 0.025, d.h - 0.3, 0, 0.05 + (d.h - 0.3) / 2, 0, 0x6b4f35, 0.6, 8);
    }
    const top = tall ? d.h - 0.2 : d.h - 0.12;
    p.cyl(d.w * 0.28, d.w * 0.42, tall ? 0.34 : 0.24, 0, top, 0, d.color, 0.9, 20, 0, 0x4a3a10);
  },
  art(p, d) {
    p.box(d.w, d.h, d.d, 0, d.h / 2, 0, 0x2a1d14, 0.01);
    p.box(d.w - 0.1, d.h - 0.1, 0.01, 0, d.h / 2, d.d / 2 + 0.002, 0xf2ead8, 0.004, 0.9);
    const cols = [d.color, shade(d.color, 0.6), 0x2f5d62, 0xe6b450];
    for (let i = 0; i < 4; i++) p.box((d.w - 0.18) / 2.4, (d.h - 0.18) / (i % 2 ? 2.2 : 1.6), 0.012, (i % 2 ? 1 : -1) * d.w * 0.14, d.h / 2 + (i < 2 ? 0.1 : -0.1) * d.h, d.d / 2 + 0.01, cols[i], 0.004, 0.9);
  },
  mirror(p, d) {
    p.box(d.w, d.h, d.d, 0, d.h / 2, 0, 0x8a6a4a, 0.015);
    p.box(d.w - 0.08, d.h - 0.08, 0.01, 0, d.h / 2, d.d / 2 + 0.002, 0xcfe3ea, 0.004, 0.05, 0.9);
  },
  clock(p, d) {
    p.cylZ(d.w / 2, 0.05, 0, d.h / 2, 0, d.color, 0.5);
    p.cylZ(d.w / 2 - 0.03, 0.012, 0, d.h / 2, 0.026, 0xf4efe2, 0.9);
    p.box(0.012, d.h * 0.32, 0.01, 0, d.h / 2 + d.h * 0.12, 0.034, 0x222222, 0.003);
    p.box(d.w * 0.3, 0.012, 0.01, d.w * 0.1, d.h / 2, 0.034, 0x222222, 0.003);
  },
  mandir(p, d) {
    p.box(d.w, 0.6, d.d, 0, 0.3, 0, 0x6b4f35, 0.02);
    p.box(d.w - 0.1, 0.04, d.d - 0.06, 0, 0.62, 0, d.color, 0.01, 0.4, 0.4);
    for (const s of [-1, 1]) p.cyl(0.025, 0.025, 0.55, s * (d.w / 2 - 0.07), 0.9, d.d / 2 - 0.06, d.color, 0.4, 10, 0.5);
    p.cyl(0.0, d.w * 0.55, 0.28, 0, 1.18, 0, 0xd9803a, 0.6, 4);
    p.sph(0.07, 0, 0.74, 0, 0xe8a23a, 1.2, 0.5);
    p.cyl(0.03, 0.04, 0.03, -0.18, 0.66, d.d / 2 - 0.1, 0xe6b450, 0.4, 10, 0.6, 0x6a4a10);
  },
  jhoola(p, d) {
    for (const s of [-1, 1]) {
      p.box(0.06, d.h, 0.06, s * (d.w / 2 - 0.05), d.h / 2, -0.25, d.color, 0.02);
      p.box(0.06, d.h, 0.06, s * (d.w / 2 - 0.05), d.h / 2, 0.25, d.color, 0.02);
    }
    p.box(d.w, 0.08, 0.08, 0, d.h - 0.04, 0, d.color, 0.02);
    for (const s of [-1, 1]) p.cyl(0.012, 0.012, d.h - 0.5, s * (d.w / 2 - 0.15), 0.5 + (d.h - 0.5) / 2, 0, 0xc9c9c9, 0.3, 6, 0.8);
    p.box(d.w - 0.2, 0.06, 0.6, 0, 0.5, 0, d.color, 0.03);
    p.box(d.w - 0.26, 0.1, 0.48, 0, 0.58, 0.03, 0xb0623e, 0.05, 0.95);
  },
  fridge(p, d) {
    p.box(d.w, d.h, d.d, 0, d.h / 2, 0, d.color, 0.03, 0.35, 0.2);
    p.box(d.w - 0.04, 0.012, 0.01, 0, d.h * 0.66, d.d / 2 + 0.003, shade(d.color, 0.6));
    p.box(0.03, 0.35, 0.03, d.w / 2 - 0.08, d.h * 0.82, d.d / 2 + 0.03, 0x888c90, 0.01, 0.3, 0.8);
    p.box(0.03, 0.5, 0.03, d.w / 2 - 0.08, d.h * 0.38, d.d / 2 + 0.03, 0x888c90, 0.01, 0.3, 0.8);
  },
  tank(p, d) {
    p.box(d.w, 0.35, d.d, 0, 0.175, 0, 0x3a2d22, 0.02);
    p.box(d.w - 0.04, d.h - 0.35, d.d - 0.04, 0, 0.35 + (d.h - 0.35) / 2, 0, d.color, 0.01, 0.05, 0);
    p.box(d.w - 0.04, 0.03, d.d - 0.04, 0, d.h - 0.015, 0, 0x2b2b2b, 0.01);
    for (let i = 0; i < 4; i++) p.sph(0.03, -d.w / 3 + i * 0.22, 0.6 + (i % 2) * 0.08, 0, [0xf2a23a, 0xe85d3a, 0xf7d26a, 0xffffff][i], 0.7);
  },
  petbed(p, d) {
    p.cyl(d.w / 2, d.w / 2, d.h, 0, d.h / 2, 0, d.color, 0.95, 24);
    p.cyl(d.w / 2 - 0.08, d.w / 2 - 0.08, d.h + 0.005, 0, d.h / 2 + 0.003, 0, 0xf1e4d0, 1, 24);
  },
  beanbag(p, d) {
    p.sph(d.w / 2, 0, d.h * 0.45, 0, d.color, 0.7);
    p.sph(d.w / 3, 0, d.h * 0.7, -d.d * 0.12, shade(d.color, 1.1), 0.55);
  },
  cabinet(p, d) {
    p.box(d.w, d.h, d.d, 0, d.h / 2, 0, d.color, 0.02);
    const n = d.w > 0.9 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      p.box(d.w / n - 0.04, d.h - 0.08, 0.015, -d.w / 2 + (d.w / n) * (i + 0.5), d.h / 2, d.d / 2 + 0.004, shade(d.color, 1.1), 0.008);
      p.box(0.015, 0.14, 0.02, -d.w / 2 + (d.w / n) * (i + 0.5) + 0.06, d.h / 2, d.d / 2 + 0.02, 0xc9c9c9, 0.005, 0.3, 0.8);
    }
  },
  ac(p, d) {
    p.box(d.w, d.h, d.d, 0, d.h / 2, 0, d.color, 0.06, 0.4);
    p.box(d.w - 0.1, 0.03, 0.01, 0, 0.07, d.d / 2 + 0.002, 0x888c90);
    p.sph(0.012, d.w / 2 - 0.1, d.h - 0.06, d.d / 2, 0x4caf50, 1);
  },
  curtain(p, d) {
    const n = 10;
    for (let i = 0; i < n; i++) p.box(d.w / n + 0.02, d.h, 0.05, -d.w / 2 + (d.w / n) * (i + 0.5), d.h / 2, (i % 2) * 0.04, d.color, 0.012, 1);
    p.cyl(0.015, 0.015, d.w + 0.2, 0, d.h + 0.03, 0, 0x6b4f35, 0.5, 8).sph(0.03, -d.w / 2 - 0.1, d.h + 0.03, 0, 0xc9a869, 1, 0.4);
  },
  dresser(p, d) {
    p.box(d.w, 0.8, d.d, 0, 0.4, 0, d.color, 0.02);
    for (let i = 0; i < 3; i++) p.box(d.w - 0.1, 0.2, 0.015, 0, 0.14 + i * 0.25, d.d / 2 + 0.004, shade(d.color, 1.1), 0.008);
    p.box(d.w - 0.1, d.h - 0.9, 0.03, 0, 0.85 + (d.h - 0.9) / 2, -d.d / 2 + 0.05, 0xcfe3ea, 0.005, 0.05, 0.9);
    p.box(d.w - 0.04, d.h - 0.86, 0.04, 0, 0.85 + (d.h - 0.9) / 2, -d.d / 2 + 0.03, shade(d.color, 0.8));
  },
};

/** A fresh model for a catalogue item, facing +z, base at y = 0 (wall pieces: bottom at their mount height). */
export function buildFurniture(def: FurnitureDef): THREE.Group {
  const parts = new Parts();
  RECIPES[def.model](parts, def);
  const g = parts.build();
  g.position.y = def.mount ?? 0;
  const wrap = new THREE.Group();
  wrap.add(g);
  return wrap;
}
