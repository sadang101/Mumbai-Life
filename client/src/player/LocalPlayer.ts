import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { AnimState } from '@ml/shared';
import { PLAYER_GROUPS, type Physics } from '../engine/Physics.ts';
import { Ragdoll } from '../characters/Ragdoll.ts';
import type { Input } from '../engine/Input.ts';
import { CLIMB_TIME, type AnimatedCharacter, type PoseName } from '../characters/AnimatedCharacter.ts';

const WALK = 2.0;
const RUN = 5.6;
const JUMP_V = 5.2;
const GRAVITY = 20;
const RADIUS = 0.32;

/** The player you control: kinematic capsule + character model. */
export class LocalPlayer {
  /** Simulated feet position (fixed steps). */
  readonly position = new THREE.Vector3();
  /** Position at the previous step, and the interpolated position the character and camera use. */
  readonly prevPosition = new THREE.Vector3();
  readonly renderPosition = new THREE.Vector3();
  yaw = 0;
  anim: AnimState = 'idle';
  speed = 0;

  private body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private vy = 0;
  private grounded = false;
  /** Feet on something solid (for footstep sounds). */
  get onGround() {
    return this.grounded;
  }
  private halfHeight: number;
  private lastSafe = new THREE.Vector3();
  private velocity = new THREE.Vector3();
  onMessage?: (text: string) => void;
  /** Where a Space tap climbs to (feet path), for feet at (x, y, z) facing yaw; null to just jump. */
  climbPath?: (x: number, y: number, z: number, yaw: number) => THREE.Vector3[] | null;
  private climb: { path: THREE.Vector3[]; t: number } | null = null;
  private jumpWas = false;
  /** Walking speed multiplier and no-running flag (e.g. while carrying someone). */
  speedScale = 1;
  noRun = false;

  constructor(private physics: Physics, public character: AnimatedCharacter, start: THREE.Vector3, yaw: number) {
    const R = physics.R;
    this.halfHeight = this.character.height / 2 - RADIUS;
    this.body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x, start.y + 1, start.z));
    this.collider = physics.world.createCollider(R.ColliderDesc.capsule(this.halfHeight, RADIUS).setCollisionGroups(PLAYER_GROUPS), this.body);
    this.controller = physics.world.createCharacterController(0.02);
    // Steps up kerbs and station platforms (0.9 m) the way you'd use the platform stairs.
    this.controller.enableAutostep(1.0, 0.2, true);
    this.controller.enableSnapToGround(0.35);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.yaw = yaw;
    this.syncFromBody();
    this.lastSafe.copy(this.position);
  }

  /** Swaps the visible body (new outfit) and returns the old one for disposal. */
  setCharacter(c: AnimatedCharacter) {
    const old = this.character;
    c.root.position.copy(old.root.position);
    c.root.rotation.y = old.root.rotation.y;
    old.root.parent?.add(c.root);
    old.root.removeFromParent();
    this.character = c;
    return old;
  }

  private syncFromBody() {
    const t = this.body.translation();
    // position = feet
    this.position.set(t.x, t.y - this.halfHeight - RADIUS, t.z);
    this.snapRender();
  }

  /** Jumps (teleport, carry, follow) must not interpolate across the gap. */
  private snapRender() {
    this.prevPosition.copy(this.position);
    this.renderPosition.copy(this.position);
  }

  /** Knocked down: a ragdoll has the body until it lies still, then the person gets up there. */
  private ragdoll: { doll: Ragdoll; saved: ReturnType<AnimatedCharacter['saveBones']>; at: THREE.Vector3 } | null = null;
  /** Called once the person is back on their feet. */
  onGotUp?: () => void;

  get knockedDown() {
    return !!this.ragdoll;
  }

  /**
   * Falls as a ragdoll, pushed by `push` (metres per second, e.g. a car's velocity). `at` is where the hit
   * lands (defaults to the chest). Movement and animation stop until the body is still.
   */
  knockDown(push: THREE.Vector3, at?: THREE.Vector3) {
    if (this.ragdoll) return;
    // Bones must be where they are drawn this frame before the bodies are made from them.
    this.character.root.updateMatrixWorld(true);
    const saved = this.character.saveBones();
    this.character.frozen = true;
    this.collider.setEnabled(false);
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.speed = 0;
    this.ragdoll = { doll: new Ragdoll(this.physics, this.character.boneMap as Record<string, THREE.Bone | undefined>, push, at), saved, at: new THREE.Vector3() };
  }

  /** Back on the feet where the body came to rest, facing along it. */
  private getUp() {
    const r = this.ragdoll!;
    const p = r.doll.restingPoint(r.at);
    const yaw = r.doll.heading();
    r.doll.dispose();
    this.character.restoreBones(r.saved);
    this.character.frozen = false;
    this.ragdoll = null;
    this.collider.setEnabled(true);
    this.yaw = yaw;
    this.teleport(new THREE.Vector3(p.x, Math.max(0, p.y - 0.95), p.z));
    this.onGotUp?.();
  }

  teleport(p: THREE.Vector3) {
    this.climb = null;
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.halfHeight + RADIUS + 0.05, z: p.z });
    this.body.setTranslation({ x: p.x, y: p.y + this.halfHeight + RADIUS + 0.05, z: p.z }, true);
    this.vy = 0;
    this.syncFromBody();
  }

  /** Carried by a vehicle or train: no walking physics, the body just follows the given pose. */
  carry(dt: number, feet: THREE.Vector3, yaw: number, action: Parameters<typeof this.character.setAction>[0], pose: PoseName | null = null) {
    this.climb = null;
    const y = feet.y + this.halfHeight + RADIUS;
    this.body.setNextKinematicTranslation({ x: feet.x, y, z: feet.z });
    this.position.copy(feet);
    this.snapRender();
    this.lastSafe.copy(feet);
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.yaw = yaw;
    this.speed = 0;
    this.anim = 'idle';
    this.character.setAnim('idle');
    this.character.setAction(action);
    this.character.setPose(pose);
    this.character.update(dt, 0);
    this.character.root.position.copy(feet);
    this.character.root.rotation.y = yaw;
  }

  /**
   * Led by the partner (holding hands, being carried): the body is placed, not walked. Plays walking
   * at the leader's speed; `tilt` leans the whole body back (carried), about its own side axis.
   */
  follow(dt: number, feet: THREE.Vector3, yaw: number, speed: number, tilt = 0) {
    this.climb = null;
    this.body.setNextKinematicTranslation({ x: feet.x, y: feet.y + this.halfHeight + RADIUS, z: feet.z });
    this.position.copy(feet);
    this.snapRender();
    if (!tilt) this.lastSafe.copy(feet);
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.yaw = yaw;
    this.speed = tilt ? 0 : speed;
    this.anim = tilt ? 'idle' : speed > 3.6 ? 'run' : speed > 0.4 ? 'walk' : 'idle';
    this.character.setAnim(this.anim);
    this.character.update(dt, this.speed);
    const r = this.character.root;
    r.position.copy(feet);
    r.rotation.order = 'YXZ';
    r.rotation.set(tilt, yaw, 0);
  }

  /** One simulate step plus present (callers without a fixed-step loop). */
  update(dt: number, input: Input, cameraYaw: number, faceCamera: boolean) {
    this.simulate(dt, input, cameraYaw, faceCamera);
    this.present(1, dt);
  }

  /**
   * Draws the character between the last two simulation steps (PRINCIPLES.md A5), so 60 Hz movement
   * looks smooth at any refresh rate, and advances the animation by the real frame time.
   */
  present(alpha: number, frameDt: number) {
    if (this.ragdoll) {
      // The skeleton follows the bodies; the camera follows the pelvis (feet height, like a standing person).
      this.ragdoll.doll.update(frameDt);
      const p = this.ragdoll.doll.restingPoint(this.ragdoll.at);
      this.renderPosition.set(p.x, Math.max(0, p.y - 0.9), p.z);
      if (this.ragdoll.doll.settled) this.getUp();
      return;
    }
    this.renderPosition.lerpVectors(this.prevPosition, this.position, alpha);
    this.character.setAnim(this.anim);
    this.character.update(frameDt, this.speed);
    this.character.root.position.copy(this.renderPosition);
    this.character.root.rotation.y = this.yaw;
  }

  /**
   * Pulling up onto (or over) a balcony: the feet follow the path [start, over the rail, end] through the
   * rails, the pull-up taking two thirds of CLIMB_TIME, in step with the 'climb' animation.
   */
  private climbStep(dt: number) {
    const c = this.climb!;
    c.t += dt / CLIMB_TIME;
    const split = 0.63, leg = c.t < split ? 0 : 1;
    const k = THREE.MathUtils.smoothstep(leg ? (c.t - split) / (1 - split) : c.t / split, 0, 1);
    this.position.lerpVectors(c.path[leg], c.path[leg + 1], k);
    this.body.setNextKinematicTranslation({ x: this.position.x, y: this.position.y + this.halfHeight + RADIUS + 0.02, z: this.position.z });
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.speed = 0;
    this.grounded = false;
    this.anim = 'climb';
    if (c.t >= 1) this.climb = null;
  }

  /** One fixed simulation step. cameraYaw: direction the camera looks (radians); faceCamera: first-person. */
  simulate(dt: number, input: Input, cameraYaw: number, faceCamera: boolean) {
    if (this.ragdoll) return;
    this.prevPosition.copy(this.position);
    const tap = input.jumpHeld && !this.jumpWas;
    this.jumpWas = input.jumpHeld;
    if (this.climb) return this.climbStep(dt);
    const { x, y } = input.move;
    const moving = Math.hypot(x, y) > 0.05;
    const target = moving ? (input.run && !this.noRun ? RUN : WALK) * Math.min(1, Math.hypot(x, y) * 1.2) * this.speedScale : 0;

    // Camera-relative direction. Camera forward = (sin yaw, 0, cos yaw).
    const fx = Math.sin(cameraYaw), fz = Math.cos(cameraYaw);
    const rx = -fz, rz = fx;
    let dx = fx * y + rx * x, dz = fz * y + rz * x;
    const dl = Math.hypot(dx, dz);
    if (dl > 0) { dx /= dl; dz /= dl; }

    // Smooth acceleration
    const accel = this.grounded ? 12 : 3;
    const k = 1 - Math.exp(-accel * dt);
    this.velocity.x += (dx * target - this.velocity.x) * k;
    this.velocity.z += (dz * target - this.velocity.z) * k;

    const path = tap && this.grounded ? this.climbPath?.(this.position.x, this.position.y, this.position.z, this.yaw) : null;
    if (path) {
      this.climb = { path: [this.position.clone(), ...path], t: 0 };
      return this.climbStep(dt);
    }
    if (this.grounded && input.jumpHeld) {
      this.vy = JUMP_V;
      this.grounded = false;
    }
    this.vy -= GRAVITY * dt;

    const desired = { x: this.velocity.x * dt, y: this.vy * dt, z: this.velocity.z * dt };
    // Walking ignores ragdolls and their floor (PLAYER_GROUPS); everything else blocks as before.
    this.controller.computeColliderMovement(this.collider, desired, undefined, PLAYER_GROUPS);
    const mv = this.controller.computedMovement();
    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });

    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.vy < 0) this.vy = -1;
    // Hitting a ceiling
    if (!this.grounded && this.vy > 0 && mv.y < desired.y * 0.5) this.vy = 0;

    this.position.set(t.x + mv.x, t.y + mv.y - this.halfHeight - RADIUS, t.z + mv.z);
    this.speed = Math.hypot(mv.x, mv.z) / Math.max(dt, 1e-4);

    if (this.grounded && this.position.y > -0.3) this.lastSafe.copy(this.position);
    // No swimming yet: fall into the sea and you're pulled back to shore.
    if (this.position.y < -2.5) {
      this.teleport(this.lastSafe);
      this.velocity.set(0, 0, 0);
      this.onMessage?.("You can't swim yet. Back to dry land!");
    }

    // Facing
    if (faceCamera) this.yaw = cameraYaw;
    else if (this.speed > 0.3) {
      const want = Math.atan2(this.velocity.x, this.velocity.z);
      let d = want - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt * 12));
    }

    this.anim = !this.grounded ? (this.vy > 0 ? 'jump' : 'fall') : this.speed > 3.6 ? 'run' : this.speed > 0.4 ? 'walk' : 'idle';
  }
}
