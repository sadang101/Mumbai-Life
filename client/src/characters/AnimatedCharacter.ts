import * as THREE from 'three';
import type { AnimState, Look } from '@ml/shared';
import type { AvatarLibrary, ClipInfo } from './AvatarLibrary.ts';

/** Locomotion + one-shot/looping action layer on top of a Rocketbox avatar. */
export type ActionName =
  | 'sit' | 'sit_table' | 'phone_talk' | 'phone_text' | 'talk' | 'talk_angry' | 'listen' | 'laugh'
  | 'drink' | 'wave' | 'cheer' | 'dance' | 'crouch' | 'look_around' | 'waiting' | 'work' | 'knock' | 'shrug' | 'idle2';

const LOCO = ['idle', 'walk', 'run'] as const;

/** Procedural upper-body poses for player interactions (the clip library has no hug or high-five). */
export type PoseName = 'hug' | 'highfive' | 'kiss' | 'hold' | 'hold_l' | 'namaste' | 'carry' | 'carried' | 'give' | 'receive' | 'guard' | 'jab' | 'hit_react' | 'drive';

type Axis = 'x' | 'y' | 'z';
/**
 * Bone -> rotations (radians) in the bone's local frame, applied on top of the animation. Solved
 * numerically against hand/elbow targets. Biped axes: upper arm z- swings forward, y abducts (right +,
 * left -); forearm y bends the elbow inward (right -, left +); spine z bends forward, y leans sideways.
 */
export const POSES: Record<PoseName, Record<string, [Axis, number][]>> = {
  hug: {
    Bip01_R_UpperArm: [['y', 0.11], ['z', -1.2]],
    Bip01_R_Forearm: [['y', -0.96], ['z', -0.3]],
    Bip01_L_UpperArm: [['y', 0.09], ['z', -1.11]],
    Bip01_L_Forearm: [['y', 0.84], ['z', -0.1]],
    Bip01_Spine1: [['z', 0.08]],
    Bip01_Head: [['y', 0.22]],
  },
  kiss: {
    Bip01_R_UpperArm: [['y', -0.44], ['z', -0.6]],
    Bip01_R_Forearm: [['y', -0.31]],
    Bip01_L_UpperArm: [['y', 0.6], ['z', -0.6]],
    Bip01_Spine1: [['z', 0.12]],
    Bip01_Neck: [['y', 0.15]],
    Bip01_Head: [['z', 0.12], ['y', 0.15]],
  },
  highfive: {
    Bip01_R_UpperArm: [['y', 1.2], ['z', -1.2]],
    Bip01_R_Forearm: [['y', 1.34]],
  },
  hold: {
    Bip01_R_UpperArm: [['y', 0.05], ['z', -0.05]],
    Bip01_R_Forearm: [['y', 0.28], ['z', -0.11]],
  },
  hold_l: {
    Bip01_L_UpperArm: [['y', -0.05], ['z', -0.05]],
    Bip01_L_Forearm: [['y', -0.28], ['z', -0.11]],
  },
  namaste: {
    Bip01_R_UpperArm: [['y', 0.12], ['z', -0.48]],
    Bip01_R_Forearm: [['y', -1.67], ['z', -0.92]],
    Bip01_L_UpperArm: [['y', -0.01], ['z', -0.41]],
    Bip01_L_Forearm: [['y', 1.61], ['z', -1.01]],
    Bip01_Head: [['z', 0.18]],
  },
  // Carrying someone in your arms: both arms forward and under, leaning back a little.
  carry: {
    Bip01_R_UpperArm: [['y', 0.3], ['z', -1.1]],
    Bip01_R_Forearm: [['y', -0.75]],
    Bip01_L_UpperArm: [['y', -0.3], ['z', -1.1]],
    Bip01_L_Forearm: [['y', 0.75]],
    Bip01_Spine1: [['z', -0.1]],
  },
  // Being carried: an arm around the carrier's neck, knees bent over their arm.
  carried: {
    Bip01_R_UpperArm: [['y', 0.7], ['z', -1.5]],
    Bip01_R_Forearm: [['y', -1.1]],
    Bip01_L_UpperArm: [['z', -0.7]],
    Bip01_L_Forearm: [['y', 0.9]],
    Bip01_L_Thigh: [['z', 1.4]],
    Bip01_R_Thigh: [['z', 1.4]],
    Bip01_L_Calf: [['z', -1.45]],
    Bip01_R_Calf: [['z', -1.45]],
    Bip01_Spine1: [['z', 0.25]],
  },
  // Handing something over: right arm extended at chest height.
  give: {
    Bip01_R_UpperArm: [['y', 0.12], ['z', -1.2]],
    Bip01_R_Forearm: [['y', -0.25]],
  },
  receive: {
    Bip01_R_UpperArm: [['y', 0.18], ['z', -1.05]],
    Bip01_R_Forearm: [['y', -0.4]],
  },
  // Fists up in front of the face, elbows in (fights: CRIME_JAIL.md).
  guard: {
    Bip01_R_UpperArm: [['y', -0.35], ['z', -0.75]],
    Bip01_R_Forearm: [['y', -1.9]],
    Bip01_L_UpperArm: [['y', 0.35], ['z', -0.75]],
    Bip01_L_Forearm: [['y', 1.9]],
    Bip01_Spine1: [['z', 0.12]],
  },
  // Right arm straight out at shoulder height.
  jab: {
    Bip01_R_UpperArm: [['y', -0.05], ['z', -1.45]],
    Bip01_R_Forearm: [['y', -0.15]],
    Bip01_L_UpperArm: [['y', 0.35], ['z', -0.75]],
    Bip01_L_Forearm: [['y', 1.9]],
    Bip01_Spine1: [['z', 0.18], ['y', -0.2]],
  },
  // Rocked back, head snapped sideways.
  hit_react: {
    Bip01_Spine1: [['z', -0.3]],
    Bip01_Head: [['x', 0.45], ['z', -0.2]],
    Bip01_R_UpperArm: [['y', 0.5]],
    Bip01_L_UpperArm: [['y', -0.5]],
  },
  // In a car seat: shins swung forward so the feet rest in the footwell, not through the floor.
  drive: {
    Bip01_L_Calf: [['z', 1.2]],
    Bip01_R_Calf: [['z', 1.2]],
  },
};

/** How long the 'climb' animation runs, seconds (LocalPlayer's climb path takes the same time). */
export const CLIMB_TIME = 0.95;

/**
 * Climbing onto a balcony (the clip library has no climb): poses at points through the climb, in the same
 * bone terms as POSES, eased from one to the next. Reach for the rail, pull up with the knees tucked,
 * swing a leg over while pushing down on the rail, stand.
 */
const CLIMB_KEYS: [number, Record<string, [Axis, number][]>][] = [
  [0, {}],
  [0.18, {
    Bip01_R_UpperArm: [['y', 0.15], ['z', -2.7]],
    Bip01_L_UpperArm: [['y', -0.15], ['z', -2.7]],
    Bip01_R_Forearm: [['y', -0.3]],
    Bip01_L_Forearm: [['y', 0.3]],
    Bip01_L_Thigh: [['z', 0.6]],
    Bip01_R_Thigh: [['z', 0.6]],
    Bip01_L_Calf: [['z', -1.0]],
    Bip01_R_Calf: [['z', -1.0]],
    Bip01_Head: [['z', -0.35]],
  }],
  [0.45, {
    Bip01_R_UpperArm: [['y', 0.45], ['z', -2.0]],
    Bip01_L_UpperArm: [['y', -0.45], ['z', -2.0]],
    Bip01_R_Forearm: [['y', -1.5]],
    Bip01_L_Forearm: [['y', 1.5]],
    Bip01_L_Thigh: [['z', 1.1]],
    Bip01_R_Thigh: [['z', 0.8]],
    Bip01_L_Calf: [['z', -1.4]],
    Bip01_R_Calf: [['z', -1.2]],
    Bip01_Spine1: [['z', 0.2]],
    Bip01_Head: [['z', -0.2]],
  }],
  [0.68, {
    Bip01_R_UpperArm: [['y', 0.25], ['z', -0.5]],
    Bip01_L_UpperArm: [['y', -0.25], ['z', -0.5]],
    Bip01_R_Forearm: [['y', -0.2]],
    Bip01_L_Forearm: [['y', 0.2]],
    Bip01_R_Thigh: [['z', 1.4]],
    Bip01_R_Calf: [['z', -1.3]],
    Bip01_L_Thigh: [['z', -0.3]],
    Bip01_L_Calf: [['z', -0.8]],
    Bip01_Spine1: [['z', 0.4]],
  }],
  [1, {}],
];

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
  private pose: PoseName | null = null;
  private poseWeight = 0;
  private lastPose: PoseName | null = null;
  private prevYaw: number | null = null;
  private lean = 0;
  /** World point the head turns towards (null = look ahead). */
  lookTarget: THREE.Vector3 | null = null;
  private look = new THREE.Vector2();
  private idleTime = 0;
  private fidget = 0;
  /** Seconds into the current climb (anim 'climb'). */
  private climbT = 0;

  static async create(lib: AvatarLibrary, id: string, ownMaterials = false) {
    const model = await lib.instance(id, ownMaterials);
    return new AnimatedCharacter(lib, id, model);
  }

  /** A player character built from their chosen face, outfit and colours. */
  static async fromLook(lib: AvatarLibrary, look: Look) {
    const model = await lib.composite(look);
    return new AnimatedCharacter(lib, look.outfit, model);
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

  /** Holds a procedural upper-body pose (null to release). Blends in and out. */
  setPose(p: PoseName | null) {
    this.pose = p;
    if (p) this.lastPose = p;
  }

  /** World position of a bone (e.g. 'Bip01_R_Hand'); falls back to chest height. */
  boneWorld(name: string, out: THREE.Vector3) {
    const b = this.bones[name];
    if (b) return b.getWorldPosition(out);
    return out.copy(this.root.position).setY(this.root.position.y + this.height * 0.7);
  }

  setFirstPerson(on: boolean) {
    for (const m of this.headMats) m.visible = !on;
  }

  /** speed: actual horizontal speed in m/s; used to pick and time-scale walk/run so feet don't slide. */
  /** Skeleton bones by name (the ragdoll drives some of them). */
  get boneMap(): Readonly<Record<string, THREE.Bone | undefined>> {
    return this.bones;
  }

  /** While a ragdoll drives the skeleton, animation is paused. */
  frozen = false;

  /** Bone poses saved before a ragdoll took over, put back when the person gets up. */
  saveBones() {
    const out = new Map<THREE.Bone, [THREE.Vector3, THREE.Quaternion]>();
    for (const b of Object.values(this.bones)) if (b) out.set(b, [b.position.clone(), b.quaternion.clone()]);
    return out;
  }

  restoreBones(saved: Map<THREE.Bone, [THREE.Vector3, THREE.Quaternion]>) {
    for (const [b, [p, q]] of saved) {
      b.position.copy(p);
      b.quaternion.copy(q);
    }
  }

  update(dt: number, speed: number) {
    if (this.frozen) return;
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

    const climbing = this.anim === 'climb';
    this.climbT = climbing ? this.climbT + dt : 0;
    const actionOn = this.extra && !moving && !inAir && !climbing;
    this.extraWeight += ((actionOn ? 1 : 0) - this.extraWeight) * k;
    const locoScale = 1 - this.extraWeight;
    for (const n of LOCO) this.loco.get(n)?.action.setEffectiveWeight(this.weights[n] * locoScale);
    if (this.extra) this.extra.action.setEffectiveWeight(this.extraWeight);

    // Match stride rate to ground speed (and freeze-ish the run pose mid-air).
    if (walk) walk.action.timeScale = moving ? THREE.MathUtils.clamp(speed / walkSpeed, 0.6, 1.8) : 1;
    if (run) run.action.timeScale = inAir ? 0.15 : moving ? THREE.MathUtils.clamp(speed / runSpeed, 0.7, 1.6) : 1;

    // Idle fidgets: after standing still for a while, glance around or shift weight once.
    if (!moving && !inAir && !climbing && !this.extra && !this.pose) {
      this.idleTime += dt;
      if (this.idleTime > 9 + this.fidget) {
        this.idleTime = 0;
        this.fidget = Math.random() * 8;
        this.setAction(Math.random() < 0.5 ? 'look_around' : 'idle2', false);
        setTimeout(() => {
          if (this.extra?.name === 'look_around' || this.extra?.name === 'idle2') this.setAction(null);
        }, 4500);
      }
    } else this.idleTime = 0;

    this.mixer.update(dt);
    if (this.air > 0.01) this.applyJumpPose(this.air);
    if (climbing) this.applyClimbPose(Math.min(1, this.climbT / CLIMB_TIME));

    // Lean into turns while moving (angular speed x ground speed), like a person carving a corner.
    const yaw = this.root.rotation.y;
    let turn = 0;
    if (this.prevYaw != null) turn = Math.atan2(Math.sin(yaw - this.prevYaw), Math.cos(yaw - this.prevYaw)) / Math.max(dt, 1e-4);
    this.prevYaw = yaw;
    const leanTarget = THREE.MathUtils.clamp(-turn * Math.min(speed, 6) * 0.025, -0.22, 0.22);
    this.lean += (leanTarget - this.lean) * (1 - Math.exp(-dt * 6));
    if (Math.abs(this.lean) > 0.002) this.rotateBone('Bip01_Spine', 'y', this.lean);

    this.poseWeight += ((this.pose ? 1 : 0) - this.poseWeight) * (1 - Math.exp(-dt * 7));
    const p = this.pose ?? this.lastPose;
    if (p && this.poseWeight > 0.01) {
      for (const [bone, rots] of Object.entries(POSES[p])) for (const [axis, angle] of rots) this.rotateBone(bone, axis, angle * this.poseWeight);
    }
    this.applyHeadLook(dt);
  }

  private static axes = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  private tmpQ = new THREE.Quaternion();

  private rotateBone(name: string, axis: Axis, angle: number) {
    const b = this.bones[name];
    if (!b) return;
    this.tmpQ.setFromAxisAngle(AnimatedCharacter.axes[axis], angle);
    b.quaternion.multiply(this.tmpQ);
  }

  /** Turns the head (and a little of the neck) towards lookTarget, within comfortable limits. */
  private applyHeadLook(dt: number) {
    let yawT = 0, pitchT = 0;
    if (this.lookTarget && !this.pose) {
      const headY = this.root.position.y + this.height * 0.92;
      const dx = this.lookTarget.x - this.root.position.x, dz = this.lookTarget.z - this.root.position.z;
      const rel = Math.atan2(Math.sin(Math.atan2(dx, dz) - this.root.rotation.y), Math.cos(Math.atan2(dx, dz) - this.root.rotation.y));
      if (Math.abs(rel) < 1.9) {
        yawT = THREE.MathUtils.clamp(rel, -1.0, 1.0);
        pitchT = THREE.MathUtils.clamp(Math.atan2(this.lookTarget.y - headY, Math.hypot(dx, dz)), -0.4, 0.4);
      }
    }
    const k = 1 - Math.exp(-dt * 5);
    this.look.x += (yawT - this.look.x) * k;
    this.look.y += (pitchT - this.look.y) * k;
    if (Math.abs(this.look.x) + Math.abs(this.look.y) < 0.003) return;
    // Biped head/neck: local X runs up the neck, so turning is about X and nodding about Z (positive = down).
    this.rotateBone('Bip01_Neck', 'x', this.look.x * 0.35);
    this.rotateBone('Bip01_Head', 'x', this.look.x * 0.65);
    this.rotateBone('Bip01_Head', 'z', -this.look.y);
  }

  private applyClimbPose(phase: number) {
    let i = 0;
    while (i < CLIMB_KEYS.length - 2 && phase > CLIMB_KEYS[i + 1][0]) i++;
    const [p0, a] = CLIMB_KEYS[i], [p1, b] = CLIMB_KEYS[i + 1];
    const f = THREE.MathUtils.smoothstep(phase, p0, p1);
    // A bone/axis missing from one key is at rest there (0)
    for (const [key, w] of [[a, 1 - f], [b, f]] as const) {
      for (const [bone, rots] of Object.entries(key)) for (const [axis, angle] of rots) this.rotateBone(bone, axis, angle * w);
    }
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
    // Each instance has its own skeletons (SkeletonUtils.clone); their bone textures stayed on the GPU.
    const seen = new Set<THREE.Skeleton>();
    this.model.traverse((o) => {
      const s = (o as THREE.SkinnedMesh).skeleton;
      if (s && !seen.has(s)) { seen.add(s); s.dispose(); }
    });
    // Name tags (nameTag) that callers hung on the root carry their own canvas texture.
    this.root.traverse((o) => {
      const sp = o as THREE.Sprite;
      if (sp.isSprite) { sp.material.map?.dispose(); sp.material.dispose(); }
    });
  }
}
