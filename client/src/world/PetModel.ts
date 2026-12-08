import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { PetSpec } from '@ml/shared';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';

export type PetPose = 'stand' | 'sit' | 'lie';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const AXES = [X, Y, Z];
const tmpQ = new THREE.Quaternion();

/** A rotation axis (in a bone's own space) and the sign that makes a positive angle push the probed point along `dir`. */
interface Swing {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  axis: number;
  sign: number;
}

/**
 * An animated pet. Rocketbox dogs ship without animation clips, so they are driven procedurally: the rig is
 * probed once to find which bone axis swings a leg forward, wags the tail and nods the head, then a gait,
 * sit and lie are posed from those. The CC0 Quaternius cat uses its own Idle and Walking clips.
 * The model is wrapped so feet are on y = 0 and it faces +z; the owner moves `root`.
 */
export class PetModel {
  readonly root = new THREE.Group();
  /** Where a carried ball sits (the mouth). */
  readonly mouth = new THREE.Object3D();
  private inner = new THREE.Group();
  private phase = Math.random() * 6;
  private t = Math.random() * 10;
  private pose: PetPose = 'stand';
  private blend = 0;
  private mixer?: THREE.AnimationMixer;
  private idle?: THREE.AnimationAction;
  private walk?: THREE.AnimationAction;
  private legs: { fl?: Swing; fr?: Swing; hl?: Swing; hr?: Swing } = {};
  private knees: { fl?: Swing; fr?: Swing; hl?: Swing; hr?: Swing } = {};
  private tail: Swing[] = [];
  private neck: Swing[] = [];
  private spine?: THREE.Bone;
  private baseY = 0;
  species: 'dog' | 'cat' = 'dog';

  private static catGltf?: Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;

  static async create(lib: AvatarLibrary, spec: PetSpec) {
    const m = new PetModel();
    m.species = spec.species;
    if (spec.species === 'cat') await m.buildCat(spec);
    else await m.buildDog(lib, spec);
    m.root.add(m.inner);
    m.inner.add(m.mouth);
    return m;
  }

  // ---------------------------------------------------------------- dogs
  private async buildDog(lib: AvatarLibrary, spec: PetSpec) {
    const obj = await lib.instance(spec.model, true);
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      for (const mat of [].concat(mesh.material as never) as THREE.MeshStandardMaterial[]) mat.color.setHex(spec.tint);
    });
    const bones: Record<string, THREE.Bone> = {};
    obj.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones[o.name.replace(/^[a-z]+_/i, '')] = o as THREE.Bone;
    });
    const s = spec.scale;
    obj.scale.multiplyScalar(0.8 * s);
    this.inner.add(obj);
    obj.updateMatrixWorld(true);
    const wp = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    const fwd = wp(bones.Head).sub(wp(bones.Pelvis));
    fwd.y = 0;
    fwd.normalize();
    this.inner.rotation.y = -Math.atan2(fwd.x, fwd.z);
    // Probe in a frame where the dog already faces +z so "forward" is simple.
    this.inner.updateMatrixWorld(true);
    const dirF = Z.clone(), dirUp = Y.clone(), dirSide = X.clone();
    const probe = (bone: THREE.Bone | undefined, end: THREE.Object3D | undefined, dir: THREE.Vector3): Swing | undefined => {
      if (!bone || !end) return undefined;
      const rest = bone.quaternion.clone();
      const base = wp(end);
      let best = { axis: 0, sign: 1, gain: 0 };
      for (let a = 0; a < 3; a++) {
        bone.quaternion.copy(rest).multiply(tmpQ.setFromAxisAngle(AXES[a], 0.3));
        bone.updateMatrixWorld(true);
        const d = wp(end).sub(base).dot(dir);
        if (Math.abs(d) > best.gain) best = { axis: a, sign: Math.sign(d) || 1, gain: Math.abs(d) };
      }
      bone.quaternion.copy(rest);
      bone.updateMatrixWorld(true);
      return { bone, rest, axis: best.axis, sign: best.sign };
    };
    this.legs = {
      fl: probe(bones.L_UpperArm, bones.L_Hand, dirF), fr: probe(bones.R_UpperArm, bones.R_Hand, dirF),
      hl: probe(bones.L_Thigh, bones.L_Foot, dirF), hr: probe(bones.R_Thigh, bones.R_Foot, dirF),
    };
    this.knees = {
      fl: probe(bones.L_Forearm, bones.L_Hand, dirUp), fr: probe(bones.R_Forearm, bones.R_Hand, dirUp),
      hl: probe(bones.L_Calf, bones.L_Foot, dirUp), hr: probe(bones.R_Calf, bones.R_Foot, dirUp),
    };
    this.tail = [bones.Tail, bones.Tail1, bones.Tail2].map((b, i, arr) => probe(b, bones.Tail3, dirSide)!).filter(Boolean);
    this.neck = [bones.Neck, bones.Neck1].map((b) => probe(b, bones.Head, dirUp)!).filter(Boolean);
    this.spine = bones.Spine;
    // Stand the dog on y = 0.
    obj.updateMatrixWorld(true);
    let minY = Infinity;
    for (const n of ['L_Hand', 'R_Hand', 'L_Foot', 'R_Foot', 'L_Finger0', 'R_Finger0', 'L_Toe0', 'R_Toe0']) if (bones[n]) minY = Math.min(minY, wp(bones[n]).y);
    this.baseY = -minY + 0.02;
    this.inner.position.y = this.baseY;
    bones.Head.add(this.mouth);
    this.mouth.position.set(0, 8, 14);
    this.mouth.scale.setScalar(1 / (0.01 * 0.8 * s));
  }

  // ---------------------------------------------------------------- cats
  private async buildCat(spec: PetSpec) {
    PetModel.catGltf ??= new GLTFLoader().loadAsync('/models/pets/cat/cat.glb') as never;
    const g = await PetModel.catGltf;
    const obj = SkeletonUtils.clone(g.scene) as THREE.Group;
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.frustumCulled = false;
      }
    });
    this.inner.add(obj);
    // The cat faces +x (its head bone is at +x, tail up at -x): turn it to face +z.
    obj.rotation.y = -Math.PI / 2;
    // Measure and scale to a house cat (about 50 cm nose to tail), standing on y = 0.
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj, true);
    const size = box.getSize(new THREE.Vector3());
    const len = Math.max(size.x, size.z);
    const k = (0.5 * spec.scale) / len;
    obj.scale.multiplyScalar(k);
    obj.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(obj, true);
    obj.position.y -= b2.min.y;
    this.mixer = new THREE.AnimationMixer(obj);
    const idle = g.animations.find((c) => c.name === 'Idle');
    const walk = g.animations.find((c) => c.name === 'Walking');
    if (idle) (this.idle = this.mixer.clipAction(idle)).play();
    if (walk) {
      this.walk = this.mixer.clipAction(walk);
      this.walk.play();
      this.walk.weight = 0;
    }
    this.mouth.position.set(0, 0.2, 0.25);
  }

  // ---------------------------------------------------------------- animation
  private apply(sw: Swing | undefined, angle: number) {
    if (!sw) return;
    sw.bone.quaternion.copy(sw.rest).multiply(tmpQ.setFromAxisAngle(AXES[sw.axis], sw.sign * angle));
  }

  /** `speed` in m/s; `pose` overrides walking when still. */
  update(dt: number, speed: number, pose: PetPose = 'stand', excited = false) {
    this.t += dt;
    this.pose = pose;
    const moving = speed > 0.15;
    const target = !moving && pose === 'sit' ? 1 : !moving && pose === 'lie' ? 2 : 0;
    this.blend += (target - this.blend) * Math.min(1, dt * 5);
    if (this.mixer) return this.updateCat(dt, speed, target);
    this.phase += dt * Math.min(24, 3 + speed * 4.2);
    const swing = moving ? Math.min(0.75, 0.3 + speed * 0.09) : 0;
    const a = Math.sin(this.phase) * swing, b = Math.sin(this.phase + Math.PI) * swing;
    const sit = Math.min(1, this.blend), lie = Math.max(0, this.blend - 1) + (target === 2 ? 0 : 0);
    const lieK = target === 2 ? Math.min(1, this.blend / 2) : Math.max(0, this.blend - 1);
    const sitK = target === 1 ? Math.min(1, this.blend) : 0;
    const lift = (ph: number) => (moving ? Math.max(0, Math.cos(ph)) * 0.7 : 0);
    // Gait: diagonal pairs (front-left with hind-right).
    this.apply(this.legs.fl, a - lieK * 0.9);
    this.apply(this.legs.hr, a + sitK * 0.9 + lieK * 1.0);
    this.apply(this.legs.fr, b - lieK * 0.9);
    this.apply(this.legs.hl, b + sitK * 0.9 + lieK * 1.0);
    this.apply(this.knees.fl, lift(this.phase) + lieK * 1.1);
    this.apply(this.knees.hr, lift(this.phase) - sitK * 1.0 + lieK * 1.2);
    this.apply(this.knees.fr, lift(this.phase + Math.PI) + lieK * 1.1);
    this.apply(this.knees.hl, lift(this.phase + Math.PI) - sitK * 1.0 + lieK * 1.2);
    // Tail wag: a lazy sweep at rest, quick when excited, low when lying.
    const wag = Math.sin(this.t * (excited ? 16 : moving ? 7 : 3.5)) * (excited ? 0.6 : 0.3);
    this.tail.forEach((sw, i) => this.apply(sw, wag * (0.6 + i * 0.3)));
    // Head: a small nod when walking, down when lying.
    const nod = Math.sin(this.phase * 2) * (moving ? 0.05 : 0) + (lieK ? 0.25 * lieK : 0) + Math.sin(this.t * 0.8) * 0.03;
    this.neck.forEach((sw) => this.apply(sw, nod));
    // Body: bounce while moving, drop when sitting or lying.
    const bounce = moving ? Math.abs(Math.sin(this.phase)) * 0.012 : 0;
    this.inner.position.y = this.baseY + bounce - sitK * 0.1 - lieK * 0.17;
    void sit;
    void lie;
  }

  private updateCat(dt: number, speed: number, target: number) {
    const walking = speed > 0.15;
    if (this.walk && this.idle) {
      const w = this.walk.weight + ((walking ? 1 : 0) - this.walk.weight) * Math.min(1, dt * 8);
      this.walk.weight = w;
      this.idle.weight = 1 - w;
      this.walk.timeScale = Math.max(0.5, Math.min(3, speed / 0.8));
    }
    this.mixer!.update(dt);
    const lieK = target ? Math.min(1, this.blend) : 0;
    this.inner.scale.y = 1 - 0.28 * lieK;
  }

  dispose() {
    this.root.removeFromParent();
  }
}
