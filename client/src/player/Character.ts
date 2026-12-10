import * as THREE from 'three';
import type { AnimState, Gender } from '@ml/shared';

/**
 * Procedural placeholder humanoid with a simple joint hierarchy and code-driven animation.
 * Phase 10 swaps this for rigged GLB models (same public API: setAnim / update / root).
 */

export interface Look {
  skin: number;
  hair: number;
  top: number;
  bottom: number;
  shoes: number;
}

export const DEFAULT_LOOKS: Record<Gender, Look> = {
  male: { skin: 0xa8734f, hair: 0x15110e, top: 0x2f6db5, bottom: 0x2b3240, shoes: 0x1f1f1f },
  female: { skin: 0xb98361, hair: 0x120d0b, top: 0x9b2c55, bottom: 0x2e2a3a, shoes: 0x6e3b2b },
};

const std = (color: number, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });

function limb(len: number, r0: number, r1: number, mat: THREE.Material) {
  const geo = new THREE.CylinderGeometry(r1, r0, len, 10);
  geo.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

function joint(parent: THREE.Object3D, x: number, y: number, z: number) {
  const j = new THREE.Group();
  j.position.set(x, y, z);
  parent.add(j);
  return j;
}

export class Character {
  readonly root = new THREE.Group();
  /** Meshes hidden in first-person view (head, hair). */
  readonly headParts: THREE.Object3D[] = [];
  readonly height: number;

  private hips: THREE.Group;
  private spine: THREE.Group;
  private neck: THREE.Group;
  private shoulderL: THREE.Group;
  private shoulderR: THREE.Group;
  private elbowL: THREE.Group;
  private elbowR: THREE.Group;
  private hipL: THREE.Group;
  private hipR: THREE.Group;
  private kneeL: THREE.Group;
  private kneeR: THREE.Group;

  private anim: AnimState = 'idle';
  private phase = 0;
  private blend = { walk: 0, run: 0, air: 0 };
  private t = Math.random() * 10;

  constructor(gender: Gender, look: Look = DEFAULT_LOOKS[gender]) {
    const f = gender === 'female';
    const s = f ? 0.94 : 1;
    this.height = 1.76 * s;
    const skin = std(look.skin, 0.65);
    const top = std(look.top, 0.85);
    const bottom = std(look.bottom, 0.9);
    const shoes = std(look.shoes, 0.6);
    const hair = std(look.hair, 0.55);

    const legLen = 0.86 * s;
    this.hips = joint(this.root, 0, legLen + 0.06, 0);

    // Pelvis
    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry((f ? 0.16 : 0.15) * s, 0.12 * s, 4, 10), bottom);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.scale.set(1, 1, 0.75);
    pelvis.castShadow = true;
    this.hips.add(pelvis);

    // Torso
    this.spine = joint(this.hips, 0, 0.08 * s, 0);
    const chestW = f ? 0.17 : 0.2;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(chestW * s, 0.36 * s, 4, 12), top);
    torso.position.y = 0.3 * s;
    torso.scale.set(1, 1, 0.62);
    torso.castShadow = true;
    this.spine.add(torso);
    if (f) {
      // Kurti flare below the waist
      const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.19 * s, 0.25 * s, 0.34 * s, 14, 1, true), top);
      flare.material = top.clone();
      (flare.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      flare.position.y = -0.1 * s;
      flare.scale.z = 0.75;
      flare.castShadow = true;
      this.spine.add(flare);
    }

    // Head
    this.neck = joint(this.spine, 0, 0.58 * s, 0);
    const neckMesh = limb(0.1 * s, 0.055 * s, 0.05 * s, skin);
    neckMesh.position.y = 0.1 * s;
    this.neck.add(neckMesh);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115 * s, 20, 16), skin);
    head.scale.set(0.9, 1.08, 1);
    head.position.y = 0.2 * s;
    head.castShadow = true;
    this.neck.add(head);
    // Nose hint so facing direction reads at a distance
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018 * s, 0.05 * s, 6), skin);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.19 * s, 0.11 * s);
    this.neck.add(nose);
    const hairMesh = this.buildHair(f, s, hair);
    this.neck.add(hairMesh);
    this.headParts.push(head, nose, hairMesh, neckMesh);

    // Arms
    const shoulderY = 0.5 * s, shoulderX = (chestW + 0.04) * s;
    const armLen = 0.3 * s, foreLen = 0.27 * s;
    const mkArm = (side: 1 | -1) => {
      const sh = joint(this.spine, side * shoulderX, shoulderY, 0);
      sh.add(limb(armLen, 0.05 * s, 0.06 * s, top));
      const el = joint(sh, 0, -armLen, 0);
      el.add(limb(foreLen, 0.04 * s, 0.045 * s, skin));
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045 * s, 8, 6), skin);
      hand.position.y = -foreLen - 0.03 * s;
      hand.castShadow = true;
      el.add(hand);
      return [sh, el] as const;
    };
    [this.shoulderL, this.elbowL] = mkArm(1);
    [this.shoulderR, this.elbowR] = mkArm(-1);

    // Legs
    const thighLen = 0.44 * s, shinLen = 0.42 * s;
    const mkLeg = (side: 1 | -1) => {
      const hp = joint(this.hips, side * 0.095 * s, -0.04 * s, 0);
      hp.add(limb(thighLen, 0.08 * s, 0.065 * s, bottom));
      const kn = joint(hp, 0, -thighLen, 0);
      kn.add(limb(shinLen, 0.06 * s, 0.05 * s, bottom));
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1 * s, 0.07 * s, 0.24 * s), shoes);
      foot.position.set(0, -shinLen - 0.02 * s, 0.05 * s);
      foot.castShadow = true;
      kn.add(foot);
      return [hp, kn] as const;
    };
    [this.hipL, this.kneeL] = mkLeg(1);
    [this.hipR, this.kneeR] = mkLeg(-1);

    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.receiveShadow = true;
    });
  }

  private buildHair(f: boolean, s: number, mat: THREE.Material) {
    const g = new THREE.Group();
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.125 * s, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat);
    cap.position.set(0, 0.215 * s, -0.008 * s);
    cap.scale.set(0.95, 1.05, 1.05);
    cap.castShadow = true;
    g.add(cap);
    if (f) {
      // Long hair down the back with a braid
      const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.1 * s, 0.22 * s, 4, 10), mat);
      back.position.set(0, 0.06 * s, -0.07 * s);
      back.scale.set(1.1, 1, 0.55);
      back.castShadow = true;
      g.add(back);
      const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.035 * s, 0.32 * s, 4, 8), mat);
      braid.position.set(0, -0.2 * s, -0.1 * s);
      braid.castShadow = true;
      g.add(braid);
    }
    return g;
  }

  setAnim(a: AnimState) {
    this.anim = a;
  }

  setFirstPerson(on: boolean) {
    for (const p of this.headParts) p.visible = !on;
  }

  /** speed: horizontal speed in m/s (drives stride rate). */
  update(dt: number, speed: number) {
    this.t += dt;
    const k = 1 - Math.exp(-dt * 10);
    const targetWalk = this.anim === 'walk' ? 1 : 0;
    const targetRun = this.anim === 'run' ? 1 : 0;
    const targetAir = this.anim === 'jump' || this.anim === 'fall' ? 1 : 0;
    this.blend.walk += (targetWalk - this.blend.walk) * k;
    this.blend.run += (targetRun - this.blend.run) * k;
    this.blend.air += (targetAir - this.blend.air) * k;

    const stride = this.anim === 'run' ? 1.9 : 1.35;
    this.phase += (Math.max(speed, this.blend.walk + this.blend.run > 0.1 ? 1 : 0) / stride) * Math.PI * dt;
    const sw = Math.sin(this.phase);
    const cw = Math.cos(this.phase);
    const move = Math.min(1, this.blend.walk + this.blend.run);
    const amp = 0.5 * this.blend.walk + 0.85 * this.blend.run;
    const air = this.blend.air;
    const breathe = Math.sin(this.t * 1.8) * 0.015 * (1 - move);

    // Legs
    this.hipL.rotation.x = sw * amp * (1 - air) - 0.5 * air;
    this.hipR.rotation.x = -sw * amp * (1 - air) + 0.2 * air;
    this.kneeL.rotation.x = Math.max(0, -cw) * amp * 1.3 * (1 - air) + 0.9 * air;
    this.kneeR.rotation.x = Math.max(0, cw) * amp * 1.3 * (1 - air) + 0.4 * air;

    // Arms swing opposite to legs
    const armAmp = 0.45 * this.blend.walk + 0.9 * this.blend.run;
    this.shoulderL.rotation.x = -sw * armAmp * (1 - air) - 0.9 * air;
    this.shoulderR.rotation.x = sw * armAmp * (1 - air) - 0.9 * air;
    this.shoulderL.rotation.z = 0.08 + 0.5 * air;
    this.shoulderR.rotation.z = -0.08 - 0.5 * air;
    this.elbowL.rotation.x = -(0.15 + 0.9 * this.blend.run + 0.3 * air);
    this.elbowR.rotation.x = -(0.15 + 0.9 * this.blend.run + 0.3 * air);

    // Body bob, lean and breathing
    const bob = Math.abs(cw) * (0.03 * this.blend.walk + 0.07 * this.blend.run);
    this.hips.position.y = this.hipsBase + bob - 0.02 * move + breathe;
    this.spine.rotation.x = 0.04 * this.blend.walk + 0.18 * this.blend.run + 0.1 * air;
    this.spine.rotation.y = sw * 0.08 * move;
    this.neck.rotation.x = -this.spine.rotation.x * 0.6;
    this.spine.scale.y = 1 + breathe;
  }

  private get hipsBase() {
    return 0.86 * (this.height / 1.76) + 0.06;
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      // Name tags (nameTag) carry their own canvas texture.
      const sp = o as THREE.Sprite;
      if (sp.isSprite) {
        sp.material.map?.dispose();
        sp.material.dispose();
      }
    });
  }
}

/** Floating name tag sprite above a character. */
export function nameTag(text: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.roundRect(4, 8, 248, 48, 24);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = '700 30px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, fog: false }));
  s.scale.set(1.2, 0.3, 1);
  s.renderOrder = 20;
  return s;
}
