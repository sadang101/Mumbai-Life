import * as THREE from 'three';
import type { AnimState } from '@ml/shared';
import type { AvatarLibrary, ClipInfo } from './AvatarLibrary.ts';

/** Locomotion + one-shot/looping action layer on top of a Rocketbox avatar. */
export type ActionName =
  | 'sit' | 'sit_table' | 'phone_talk' | 'phone_text' | 'talk' | 'talk_angry' | 'listen' | 'laugh'
  | 'drink' | 'wave' | 'cheer' | 'dance' | 'crouch' | 'look_around' | 'waiting' | 'work' | 'knock' | 'shrug' | 'idle2';

const LOCO = ['idle', 'walk', 'run'] as const;

/**
 * A rigged, animated person. Same public surface the game used for the placeholder body
 * (root, height, setAnim, update, setFirstPerson), plus setAction for gestures and activities.
 */
export class AnimatedCharacter {
  readonly root = new THREE.Group();
  readonly height: number;
  readonly gender: 'male' | 'female';
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private loco = new Map<string, { action: THREE.AnimationAction; info: ClipInfo }>();
  private weights = { idle: 1, walk: 0, run: 0 };
  private anim: AnimState = 'idle';
  private extra: { name: string; action: THREE.AnimationAction } | null = null;
  private extraWeight = 0;
  private air = 0;
  private bones: Record<string, THREE.Bone | undefined> = {};
  private headMats: THREE.Material[] = [];

  static async create(lib: AvatarLibrary, id: string, ownMaterials = false) {
    const model = await lib.instance(id, ownMaterials);
    return new AnimatedCharacter(lib, id, model);
  }

  private constructor(private lib: AvatarLibrary, readonly avatarId: string, model: THREE.Object3D) {
    const e = lib.entry(avatarId);
    this.gender = e.gender;
    this.height = e.height;
    this.model = model;
    this.root.add(model);
    // Rocketbox faces +X in its own space after FBX import; turn it to face +Z like the rest of the game.
    model.rotation.y = 0;
    this.mixer = new THREE.AnimationMixer(model);

    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o as THREE.Bone;
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        for (const mat of [].concat(m.material as any) as THREE.Material[]) {
          if (/head|opacity|hair|helmet/i.test(mat.name)) this.headMats.push(mat);
        }
      }
    });
    const pelvisY = (this.bones['Bip01']?.position.y ?? 90);
    for (const name of LOCO) {
      const info = lib.clipFor(this.gender, name, pelvisY);
      if (!info) continue;
      const action = this.mixer.clipAction(info.clip);
      action.play();
      action.setEffectiveWeight(name === 'idle' ? 1 : 0);
      this.loco.set(name, { action, info });
    }
    // Desynchronise idles so crowds don't breathe in unison.
    this.loco.get('idle')?.action.startAt(-Math.random() * 5);
  }

  setAnim(a: AnimState) {
    this.anim = a;
  }

  /** Plays a looping activity/gesture on top of locomotion (null to stop). */
  setAction(name: ActionName | null, loop = true) {
    if (this.extra?.name === name) return;
    if (this.extra) this.extra.action.fadeOut(0.3);
    if (!name) {
      this.extra = null;
      return;
    }
    const info = this.lib.clipFor(this.gender, name, this.bones['Bip01']?.position.y ?? 90);
    if (!info) return;
    const action = this.mixer.clipAction(info.clip);
    action.reset();
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = !loop;
    action.fadeIn(0.3).play();
    this.extra = { name, action };
  }

  get action() {
    return this.extra?.name ?? null;
  }

  setFirstPerson(on: boolean) {
    for (const m of this.headMats) m.visible = !on;
  }

  /** speed: actual horizontal speed in m/s; used to pick and time-scale walk/run so feet don't slide. */
  update(dt: number, speed: number) {
    const k = 1 - Math.exp(-dt * 8);
    const inAir = this.anim === 'jump' || this.anim === 'fall';
    this.air += ((inAir ? 1 : 0) - this.air) * (1 - Math.exp(-dt * 12));

    const walk = this.loco.get('walk'), run = this.loco.get('run');
    const walkSpeed = walk?.info.speed || 1.2, runSpeed = run?.info.speed || 3.2;
    let target = { idle: 1, walk: 0, run: 0 };
    const moving = speed > 0.25 && !inAir;
    if (moving) {
      // Blend walk -> run across the speed range between their natural speeds.
      const f = THREE.MathUtils.clamp((speed - walkSpeed) / (runSpeed - walkSpeed), 0, 1);
      target = { idle: 0, walk: 1 - f, run: f };
    } else if (inAir) {
      target = { idle: 0, walk: 0, run: 1 };
    }
    for (const n of LOCO) this.weights[n] += (target[n] - this.weights[n]) * k;

    const actionOn = this.extra && !moving && !inAir;
    this.extraWeight += ((actionOn ? 1 : 0) - this.extraWeight) * k;
    const locoScale = 1 - this.extraWeight;
    for (const n of LOCO) this.loco.get(n)?.action.setEffectiveWeight(this.weights[n] * locoScale);
    if (this.extra) this.extra.action.setEffectiveWeight(this.extraWeight);

    // Match stride rate to ground speed (and freeze-ish the run pose mid-air).
    if (walk) walk.action.timeScale = moving ? THREE.MathUtils.clamp(speed / walkSpeed, 0.6, 1.8) : 1;
    if (run) run.action.timeScale = inAir ? 0.15 : moving ? THREE.MathUtils.clamp(speed / runSpeed, 0.7, 1.6) : 1;

    this.mixer.update(dt);
    if (this.air > 0.01) this.applyJumpPose(this.air);
  }

  /** Simple procedural tuck for jumps (no jump clip in the library). */
  private applyJumpPose(w: number) {
    const q = new THREE.Quaternion();
    const bend = (name: string, axis: THREE.Vector3, angle: number) => {
      const b = this.bones[name];
      if (!b) return;
      q.setFromAxisAngle(axis, angle * w);
      b.quaternion.multiply(q);
    };
    const Z = new THREE.Vector3(0, 0, 1);
    bend('Bip01_L_Thigh', Z, 0.5);
    bend('Bip01_R_Thigh', Z, 0.3);
    bend('Bip01_L_Calf', Z, -0.9);
    bend('Bip01_R_Calf', Z, -0.6);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}
