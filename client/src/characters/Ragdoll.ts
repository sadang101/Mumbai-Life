import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { RAGDOLL_FLOOR_GROUPS, RAGDOLL_GROUPS, type Physics } from '../engine/Physics.ts';

/**
 * Ragdoll physics for a skinned person (the Bip01 biped skeleton every avatar uses). When someone is
 * knocked down, eleven capsules (pelvis, chest, head, upper and lower arms and legs) are created where
 * the bones are, joined at the hips, knees, shoulders, elbows and neck, pushed by the hit, and left to
 * fall. Each frame the bones are set from the bodies. Knees bend one way only (hinge joints with
 * limits); the other joints are ball joints kept within natural angles by a small correction each step
 * (Rapier's ball joints have no limits), so heads and arms never spin round.
 *
 * Bodies start square to the world (identity rotation) with their capsules turned along the limb,
 * which lets every hinge use one world axis at creation.
 */

interface Seg {
  name: string;
  /** Bone driven by this body, and the bone the segment points to (its length and direction). */
  bone: string;
  to: string | null;
  /** Extra length past `to` (hands, feet, the top of the head), metres. */
  tip: number;
  radius: number;
  parent: string | null;
  /** Largest angle (radians) from its rest angle relative to the parent before the correction pushes back. */
  cone: number;
  knee?: boolean;
}

const SEGS: Seg[] = [
  { name: 'pelvis', bone: 'Bip01_Pelvis', to: 'Bip01_Spine1', tip: 0, radius: 0.13, parent: null, cone: 0 },
  { name: 'chest', bone: 'Bip01_Spine1', to: 'Bip01_Neck', tip: 0, radius: 0.15, parent: 'pelvis', cone: 0.6 },
  { name: 'head', bone: 'Bip01_Head', to: null, tip: 0.2, radius: 0.1, parent: 'chest', cone: 0.7 },
  { name: 'upperArmL', bone: 'Bip01_L_UpperArm', to: 'Bip01_L_Forearm', tip: 0, radius: 0.055, parent: 'chest', cone: 1.9 },
  { name: 'forearmL', bone: 'Bip01_L_Forearm', to: 'Bip01_L_Hand', tip: 0.1, radius: 0.045, parent: 'upperArmL', cone: 1.6 },
  { name: 'upperArmR', bone: 'Bip01_R_UpperArm', to: 'Bip01_R_Forearm', tip: 0, radius: 0.055, parent: 'chest', cone: 1.9 },
  { name: 'forearmR', bone: 'Bip01_R_Forearm', to: 'Bip01_R_Hand', tip: 0.1, radius: 0.045, parent: 'upperArmR', cone: 1.6 },
  { name: 'thighL', bone: 'Bip01_L_Thigh', to: 'Bip01_L_Calf', tip: 0, radius: 0.08, parent: 'pelvis', cone: 1.4 },
  { name: 'calfL', bone: 'Bip01_L_Calf', to: 'Bip01_L_Foot', tip: 0.08, radius: 0.06, parent: 'thighL', cone: 0, knee: true },
  { name: 'thighR', bone: 'Bip01_R_Thigh', to: 'Bip01_R_Calf', tip: 0, radius: 0.08, parent: 'pelvis', cone: 1.4 },
  { name: 'calfR', bone: 'Bip01_R_Calf', to: 'Bip01_R_Foot', tip: 0.08, radius: 0.06, parent: 'thighR', cone: 0, knee: true },
];

interface Part {
  seg: Seg;
  body: RAPIER.RigidBody;
  bone: THREE.Bone;
  /** Bone world rotation = body rotation * offQ; bone world position = body position + body rotation * offP. */
  offQ: THREE.Quaternion;
  offP: THREE.Vector3;
  /** Rest rotation of this body relative to its parent's (for the angle correction). */
  restRel: THREE.Quaternion;
  parent: Part | null;
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _m = new THREE.Matrix4();

let floor: RAPIER.RigidBody | null = null;

export class Ragdoll {
  private parts: Part[] = [];
  private joints: RAPIER.ImpulseJoint[] = [];
  private calm = 0;
  /** Seconds since it fell. */
  age = 0;

  /** Bones of a character by name (AnimatedCharacter keeps them). */
  constructor(private physics: Physics, private bones: Record<string, THREE.Bone | undefined>, push: THREE.Vector3, at?: THREE.Vector3) {
    const R = physics.R;
    const world = physics.world;
    // A floor only ragdolls touch: most streets are flat ground with no collider (walking checks the height).
    if (!floor) {
      floor = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
      world.createCollider(R.ColliderDesc.cuboid(60000, 0.5, 60000).setCollisionGroups(RAGDOLL_FLOOR_GROUPS).setFriction(0.9), floor);
    }
    const byName = new Map<string, Part>();
    const side = new THREE.Vector3();
    const pelvis = bones['Bip01_Pelvis'];
    if (pelvis) {
      // The person's right, for the knee hinges: from the left thigh to the right one.
      const l = bones['Bip01_L_Thigh']?.getWorldPosition(new THREE.Vector3()), r = bones['Bip01_R_Thigh']?.getWorldPosition(new THREE.Vector3());
      if (l && r) side.subVectors(r, l).setY(0).normalize();
    }
    for (const seg of SEGS) {
      const bone = bones[seg.bone];
      if (!bone) continue;
      bone.updateWorldMatrix(true, false);
      const a = bone.getWorldPosition(new THREE.Vector3());
      const b = seg.to && bones[seg.to] ? bones[seg.to]!.getWorldPosition(new THREE.Vector3()) : a.clone().add(new THREE.Vector3(0, seg.tip, 0));
      const dir = b.clone().sub(a);
      let len = dir.length();
      if (seg.to && seg.tip) len += seg.tip;
      if (len < 0.05) len = 0.05;
      dir.normalize();
      const mid = a.clone().addScaledVector(dir, len / 2);
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic().setTranslation(mid.x, mid.y, mid.z).setLinearDamping(0.15).setAngularDamping(1.2).setCcdEnabled(true),
      );
      // Capsule along the limb (capsules are along +y), turned in the collider's own frame.
      const rot = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const half = Math.max(0.01, len / 2 - seg.radius);
      world.createCollider(
        R.ColliderDesc.capsule(half, seg.radius).setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w }).setDensity(seg.name === 'pelvis' || seg.name === 'chest' ? 900 : 1000).setFriction(0.8).setRestitution(0.05).setCollisionGroups(RAGDOLL_GROUPS),
        body,
      );
      const bq = bone.getWorldQuaternion(new THREE.Quaternion());
      // Body starts unrotated: offsets are just the bone's world rotation and its position from the body.
      const part: Part = { seg, body, bone, offQ: bq, offP: a.clone().sub(mid), restRel: new THREE.Quaternion(), parent: seg.parent ? byName.get(seg.parent) ?? null : null };
      this.parts.push(part);
      byName.set(seg.name, part);
      // Joint to the parent at this bone's origin.
      if (part.parent) {
        const pp = part.parent.body.translation();
        const anchor1 = { x: a.x - pp.x, y: a.y - pp.y, z: a.z - pp.z };
        const anchor2 = { x: a.x - mid.x, y: a.y - mid.y, z: a.z - mid.z };
        let jd: RAPIER.JointData;
        if (seg.knee && side.lengthSq() > 0.5) {
          jd = R.JointData.revolute(anchor1, anchor2, { x: side.x, y: side.y, z: side.z });
        } else jd = R.JointData.spherical(anchor1, anchor2);
        const j = world.createImpulseJoint(jd, part.parent.body, body, true);
        if (seg.knee && side.lengthSq() > 0.5) (j as RAPIER.RevoluteImpulseJoint).setLimits(-2.4, 0.02);
        this.joints.push(j);
      }
    }
    // Rest relative rotations are identity (every body starts unrotated).
    // The push: mostly on the chest and pelvis (where a car or a shove lands), a little everywhere.
    const hitAt = at ?? byName.get('chest')?.body.translation();
    for (const p of this.parts) {
      const m = p.body.mass();
      const t = p.body.translation();
      let w = p.seg.name === 'chest' || p.seg.name === 'pelvis' ? 1 : 0.55;
      if (hitAt) w *= 1 / (1 + 0.5 * Math.hypot(t.x - hitAt.x, t.y - hitAt.y, t.z - hitAt.z));
      p.body.applyImpulse({ x: push.x * m * w, y: push.y * m * w, z: push.z * m * w }, true);
      // A little spin so nobody falls like a plank.
      p.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * m * 0.08, y: (Math.random() - 0.5) * m * 0.08, z: (Math.random() - 0.5) * m * 0.08 }, true);
    }
  }

  /** After the physics step: keep joints in range, then pose the skeleton from the bodies. */
  update(dt: number) {
    this.age += dt;
    let fast = 0;
    for (const p of this.parts) {
      const v = p.body.linvel();
      fast = Math.max(fast, Math.hypot(v.x, v.y, v.z));
      if (!p.parent || !p.seg.cone) continue;
      // Angle between this body and its parent (relative to rest): past the cone, damp the relative spin and pull back.
      const qp = rq(p.parent.body.rotation(), _q2), qc = rq(p.body.rotation(), _q);
      const rel = qp.invert().multiply(qc);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(rel.w)));
      if (angle > p.seg.cone) {
        const s = Math.sqrt(Math.max(1e-6, 1 - rel.w * rel.w));
        // Axis in the parent's frame, then in world.
        _v.set(rel.x / s, rel.y / s, rel.z / s).multiplyScalar(rel.w < 0 ? -1 : 1).applyQuaternion(rq(p.parent.body.rotation(), _q2));
        const wc = p.body.angvel(), wp = p.parent.body.angvel();
        const relSpin = (wc.x - wp.x) * _v.x + (wc.y - wp.y) * _v.y + (wc.z - wp.z) * _v.z;
        const back = -(angle - p.seg.cone) * 6 - Math.max(0, relSpin);
        p.body.setAngvel({ x: wc.x + _v.x * back, y: wc.y + _v.y * back, z: wc.z + _v.z * back }, true);
      }
    }
    this.calm = fast < 0.35 ? this.calm + dt : 0;
    this.pose();
  }

  /** Bones from bodies, parents first (SEGS is in hierarchy order). */
  private pose() {
    for (const p of this.parts) {
      const t = p.body.translation(), qb = rq(p.body.rotation(), _q);
      const worldQ = qb.clone().multiply(p.offQ);
      const parent = p.bone.parent;
      if (!parent) continue;
      parent.updateWorldMatrix(true, false);
      const pq = parent.getWorldQuaternion(_q2);
      p.bone.quaternion.copy(pq.invert().multiply(worldQ));
      if (!p.parent) {
        // The pelvis also moves: its world position, back into the parent's space.
        const wp = _v.copy(p.offP).applyQuaternion(qb).add(new THREE.Vector3(t.x, t.y, t.z));
        _m.copy(parent.matrixWorld).invert();
        // applyMatrix4 also undoes any scale on the parent (the rigs are in centimetres).
        p.bone.position.copy(wp.applyMatrix4(_m));
      }
      p.bone.updateMatrixWorld(true);
    }
  }

  /** Lying still for a moment (or long enough that it should be over). */
  get settled() {
    return (this.calm > 1.2 && this.age > 1.5) || this.age > 7;
  }

  /** Where the body ended up (the pelvis), to stand the person up there. */
  restingPoint(out = new THREE.Vector3()) {
    const p = this.parts[0];
    if (!p) return out;
    const t = p.body.translation();
    return out.set(t.x, t.y, t.z);
  }

  /** Which way the body lies (pelvis to head, flat), to face the person when they get up. */
  heading() {
    const a = this.parts.find((p) => p.seg.name === 'pelvis')?.body.translation();
    const b = this.parts.find((p) => p.seg.name === 'head')?.body.translation();
    return a && b ? Math.atan2(b.x - a.x, b.z - a.z) : 0;
  }

  dispose() {
    const world = this.physics.world;
    for (const j of this.joints) world.removeImpulseJoint(j, true);
    for (const p of this.parts) world.removeRigidBody(p.body);
    this.parts = [];
    this.joints = [];
  }
}

function rq(r: { x: number; y: number; z: number; w: number }, out: THREE.Quaternion) {
  return out.set(r.x, r.y, r.z, r.w);
}

