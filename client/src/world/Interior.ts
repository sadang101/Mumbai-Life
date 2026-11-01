import * as THREE from 'three';
import type { Physics } from '../engine/Physics.ts';
import { INTERIOR_ORIGIN } from '../game/PlacesData.ts';

/**
 * Shanti Niwas second floor: a corridor with Sarang's room (west), Anna's room (east), the common
 * bathroom at the end and the staircase. Built once, far outside the map at INTERIOR_ORIGIN.
 *
 * Local layout (metres, +x east, +z south):
 *   corridor  x -8..8,  z -1.1..1.1
 *   rooms     z -5.3..-1.1, Sarang x -6..-2.4, Anna x 2.4..6
 *   bathroom  x 6.3..8, z 1.1..3.4     stairs  x -8..-6.3, z 1.1..3.4
 */

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

export interface InteriorSpots {
  entrance: THREE.Vector3;
  terraceStairs: THREE.Vector3;
  bathroom: THREE.Vector3;
  rooms: Record<'sarang' | 'anna', { bed: THREE.Vector3; stove: THREE.Vector3; center: THREE.Vector3; door: THREE.Vector3 }>;
}

export class ChawlInterior {
  readonly group = new THREE.Group();
  readonly spots: InteriorSpots;
  private lights: THREE.PointLight[] = [];
  private fans: THREE.Object3D[] = [];
  private bounds = new THREE.Box3();

  constructor(private physics: Physics) {
    const o = INTERIOR_ORIGIN;
    this.group.position.copy(o);
    this.group.name = 'chawl interior';
    const at = (x: number, y: number, z: number) => new THREE.Vector3(o.x + x, o.y + y, o.z + z);
    this.spots = {
      entrance: at(-7, 0, 0),
      terraceStairs: at(-7.2, 0, 2.4),
      bathroom: at(7.1, 0, 2.4),
      rooms: {
        sarang: { bed: at(-5.2, 0, -3.6), stove: at(-2.9, 0, -4.6), center: at(-4.2, 0, -3.2), door: at(-4.2, 0, -1.1) },
        anna: { bed: at(5.2, 0, -3.6), stove: at(2.9, 0, -4.6), center: at(4.2, 0, -3.2), door: at(4.2, 0, -1.1) },
      },
    };
    this.bounds.set(at(-9, -1, -6), at(9, 4, 4));
    this.build();
  }

  contains(p: THREE.Vector3) {
    return this.bounds.containsPoint(p);
  }

  private build() {
    const g = this.group;
    const H = 3.1;

    const tiles = canvasTex(256, 256, (ctx) => {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#d9d2c3' : '#8a5a44';
        ctx.fillRect(x * 32, y * 32, 32, 32);
        ctx.strokeStyle = 'rgba(0,0,0,0.15)';
        ctx.strokeRect(x * 32, y * 32, 32, 32);
      }
    }, [4, 4]);
    const wallTex = canvasTex(256, 256, (ctx) => {
      ctx.fillStyle = '#a9cfc0';
      ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '60,80,70'},0.06)`;
        ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
      }
      // Dado band at the bottom, darker and scuffed
      ctx.fillStyle = '#6f9a8a';
      ctx.fillRect(0, 200, 256, 56);
    }, [2, 1]);

    const floorMat = new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.6 });
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 });
    const ceilMat = new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 1 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.7 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.85, roughness: 0.3 });
    const fabric = new THREE.MeshStandardMaterial({ color: 0x9b2c55, roughness: 0.95 });
    const fabric2 = new THREE.MeshStandardMaterial({ color: 0x2f6db5, roughness: 0.95 });
    const sheet = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.95 });
    const granite = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.35 });

    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, collide = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      if (collide) this.physics.addStaticBox(this.group.position.x + x, this.group.position.y + y, this.group.position.z + z, w / 2, h / 2, d / 2);
      return m;
    };

    // Floor and ceiling over the whole block
    box(17, 0.2, 9, floorMat, 0, -0.1, -1);
    box(17, 0.2, 9, ceilMat, 0, H + 0.1, -1, false);

    // Outer walls
    const T = 0.2;
    box(17, H, T, wallMat, 0, H / 2, -5.4);          // north (back of rooms)
    box(17, H, T, wallMat, 0, H / 2, 3.5);           // south
    box(T, H, 9, wallMat, -8.5, H / 2, -1);          // west
    box(T, H, 9, wallMat, 8.5, H / 2, -1);           // east
    // Wall between corridor and rooms, with door openings at x = ±4.2 (1 m wide)
    const doorHalf = 0.5;
    const segs: [number, number][] = [[-8.5, -4.2 - doorHalf], [-4.2 + doorHalf, 4.2 - doorHalf], [4.2 + doorHalf, 8.5]];
    for (const [a, b] of segs) box(b - a, H, T, wallMat, (a + b) / 2, H / 2, -1.1);
    for (const x of [-4.2, 4.2]) box(1, H - 2.2, T, wallMat, x, 2.2 + (H - 2.2) / 2, -1.1, false); // lintels
    // Walls between rooms and the middle storeroom
    box(T, H, 4.3, wallMat, -2.3, H / 2, -3.25);
    box(T, H, 4.3, wallMat, 2.3, H / 2, -3.25);
    box(T, H, 4.3, wallMat, -6.2, H / 2, -3.25);
    box(T, H, 4.3, wallMat, 6.2, H / 2, -3.25);
    // South side: bathroom and staircase walls
    box(T, H, 2.4, wallMat, 6.2, H / 2, 2.3);
    box(T, H, 2.4, wallMat, -6.2, H / 2, 2.3);

    // Rooms
    for (const [who, sx] of [['sarang', -1], ['anna', 1]] as const) {
      const cx = 4.2 * sx;
      // Bed with mattress, pillow and a bedsheet
      box(1.0, 0.45, 2.0, woodMat, cx + 1.0 * sx, 0.225, -3.6);
      box(0.95, 0.18, 1.95, who === 'anna' ? fabric : fabric2, cx + 1.0 * sx, 0.54, -3.6, false);
      box(0.6, 0.12, 0.35, sheet, cx + 1.0 * sx, 0.68, -4.35, false);
      // Kitchen platform with a two-burner stove and a steel vessel
      box(1.4, 0.85, 0.6, granite, cx - 1.3 * sx, 0.425, -4.95);
      box(0.6, 0.08, 0.35, steelMat, cx - 1.3 * sx, 0.89, -4.95, false);
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.16, 16), steelMat);
      pot.position.set(cx - 1.15 * sx, 1.0, -4.95);
      g.add(pot);
      // Steel almirah (cupboard)
      box(0.9, 1.9, 0.5, steelMat, cx - 1.3 * sx, 0.95, -1.5);
      // Window (glowing pane) on the back wall
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 1.0),
        new THREE.MeshBasicMaterial({ color: 0xcfe6ff }),
      );
      win.position.set(cx, 1.7, -5.29);
      g.add(win);
      // Ceiling fan
      const fan = new THREE.Group();
      fan.position.set(cx, H - 0.35, -3.2);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 12), steelMat);
      fan.add(hub);
      for (let i = 0; i < 3; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.015, 0.12), new THREE.MeshStandardMaterial({ color: 0xf5f0e6 }));
        blade.position.x = 0.38;
        const arm = new THREE.Group();
        arm.rotation.y = (i / 3) * Math.PI * 2;
        arm.add(blade);
        fan.add(arm);
      }
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), steelMat);
      rod.position.y = 0.2;
      fan.add(rod);
      g.add(fan);
      this.fans.push(fan);
      // Tube light
      const tube = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      tube.position.set(cx, H - 0.1, -5.2);
      g.add(tube);
      const light = new THREE.PointLight(0xfff4e0, 6, 9, 1.6);
      light.position.set(cx, H - 0.4, -3.2);
      g.add(light);
      this.lights.push(light);
    }
    // Corridor light, bathroom and stairs markers
    const cl = new THREE.PointLight(0xffe2b0, 5, 12, 1.6);
    cl.position.set(0, H - 0.3, 0);
    g.add(cl);
    this.lights.push(cl);
    box(0.9, 0.9, 0.9, new THREE.MeshStandardMaterial({ color: 0x2a6fb0, roughness: 0.4 }), 7.6, 0.45, 3.0); // water drum
    for (let i = 0; i < 6; i++) box(1.6, 0.18, 0.3, new THREE.MeshStandardMaterial({ color: 0x9c9488 }), -7.3, 0.09 + i * 0.18, 1.6 + i * 0.3, false);
    // Notice board in the corridor
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 0.8),
      new THREE.MeshStandardMaterial({
        map: canvasTex(256, 170, (ctx) => {
          ctx.fillStyle = '#5b3a24';
          ctx.fillRect(0, 0, 256, 170);
          ctx.fillStyle = '#f4ecd8';
          ctx.fillRect(10, 10, 236, 150);
          ctx.fillStyle = '#222';
          ctx.font = '700 18px Inter, sans-serif';
          ctx.fillText('SHANTI NIWAS CHAWL', 22, 38);
          ctx.font = '14px Inter, sans-serif';
          ctx.fillText('Water: 6 AM – 8 AM only', 22, 70);
          ctx.fillText('Rent due by the 10th', 22, 94);
          ctx.fillText('Ganpati vargani: ₹501', 22, 118);
          ctx.fillText('— Ramu Kaka', 150, 146);
        }),
      }),
    );
    board.position.set(0, 1.6, 1.09);
    board.rotation.y = Math.PI;
    g.add(board);

    this.setActive(false);
  }

  /** Lights and fans only run while someone is inside (they cost nothing outside). */
  setActive(on: boolean) {
    for (const l of this.lights) l.visible = on;
    this.group.visible = on;
  }

  update(dt: number) {
    for (const f of this.fans) f.rotation.y += dt * 9;
  }
}
