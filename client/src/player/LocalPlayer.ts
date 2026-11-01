import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { AnimState } from '@ml/shared';
import type { Physics } from '../engine/Physics.ts';
import type { Input } from '../engine/Input.ts';
import type { AnimatedCharacter } from '../characters/AnimatedCharacter.ts';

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
  private halfHeight: number;
  private lastSafe = new THREE.Vector3();
  private velocity = new THREE.Vector3();
  onMessage?: (text: string) => void;
  /** Walking speed multiplier and no-running flag (e.g. while carrying someone). */
  speedScale = 1;
  noRun = false;

  constructor(private physics: Physics, public character: AnimatedCharacter, start: THREE.Vector3, yaw: number) {
    const R = physics.R;
    this.halfHeight = this.character.height / 2 - RADIUS;
    this.body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x, start.y + 1, start.z));
    this.collider = physics.world.createCollider(R.ColliderDesc.capsule(this.halfHeight, RADIUS), this.body);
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

  teleport(p: THREE.Vector3) {
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.halfHeight + RADIUS + 0.05, z: p.z });
    this.body.setTranslation({ x: p.x, y: p.y + this.halfHeight + RADIUS + 0.05, z: p.z }, true);
    this.vy = 0;
    this.syncFromBody();
  }

  /** Carried by a vehicle or train: no walking physics, the body just follows the given pose. */
  carry(dt: number, feet: THREE.Vector3, yaw: number, action: Parameters<typeof this.character.setAction>[0]) {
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
    this.character.update(dt, 0);
    this.character.root.position.copy(feet);
    this.character.root.rotation.y = yaw;
  }

  /**
   * Led by the partner (holding hands, being carried): the body is placed, not walked. Plays walking
   * at the leader's speed; `tilt` leans the whole body back (carried), about its own side axis.
   */
  follow(dt: number, feet: THREE.Vector3, yaw: number, speed: number, tilt = 0) {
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
    this.renderPosition.lerpVectors(this.prevPosition, this.position, alpha);
    this.character.setAnim(this.anim);
    this.character.update(frameDt, this.speed);
    this.character.root.position.copy(this.renderPosition);
    this.character.root.rotation.y = this.yaw;
  }

  /** One fixed simulation step. cameraYaw: direction the camera looks (radians); faceCamera: first-person. */
  simulate(dt: number, input: Input, cameraYaw: number, faceCamera: boolean) {
    this.prevPosition.copy(this.position);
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

    if (this.grounded && input.jumpHeld) {
      this.vy = JUMP_V;
      this.grounded = false;
    }
    this.vy -= GRAVITY * dt;

    const desired = { x: this.velocity.x * dt, y: this.vy * dt, z: this.velocity.z * dt };
    this.controller.computeColliderMovement(this.collider, desired);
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
