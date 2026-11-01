import * as THREE from 'three';
import { ITEMS, type LinkState } from '@ml/shared';
import type { PoseName } from '../characters/AnimatedCharacter.ts';
import type { Input } from '../engine/Input.ts';
import type { Connection } from '../net/Connection.ts';
import type { LocalPlayer } from '../player/LocalPlayer.ts';
import type { RemotePlayer } from '../player/RemotePlayer.ts';
import type { Interactions } from './Interactions.ts';

export interface CoupleHost {
  conn: Connection;
  me: string;
  partnerName: string;
  scene: THREE.Scene;
  input: Input;
  inter: Interactions;
  player(): LocalPlayer;
  remote(): RemotePlayer | undefined;
  transportMode(): string;
  inside(p: THREE.Vector3): boolean;
  toast(text: string): void;
}

/** Holding hands sits the follower this far to the leader's right. */
const HOLD_OFFSET = 0.6;
/** Carried: the carrier's arms are this far in front and this high. */
const CARRY_FWD = 0.3;
const CARRY_UP = 1.0;
const CARRY_TILT = -1.15;
const BREAK_GAP = 3;

interface Handover { giver: 'me' | 'partner'; t: number; sprite: THREE.Sprite }

/**
 * Sarang–Anna interactions v2 (SPRINT_STREETS §3): walking hand in hand and carrying are server
 * "links" (leader + follower); giving an item plays a handover on both clients.
 */
export class CoupleLink {
  link: LinkState | null = null;
  private followerSpeed = 0;
  private lastLeader = new THREE.Vector3();
  private hasLast = false;
  private pushT = 0;
  private handover: Handover | null = null;
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private sent = false;

  constructor(private host: CoupleHost) {
    host.conn.on('link', (m) => this.setLink(m.link));
    host.conn.on('give', (m) => this.startHandover(m.from === host.me ? 'me' : 'partner', m.item));
  }

  get role(): 'leader' | 'follower' | null {
    if (!this.link) return null;
    return this.link.leader === this.host.me ? 'leader' : this.link.follower === this.host.me ? 'follower' : null;
  }

  private setLink(l: LinkState | null) {
    const was = this.link;
    this.link = l;
    this.sent = false;
    this.hasLast = false;
    const p = this.host.player();
    const carrying = !!l && l.kind === 'carry' && l.leader === this.host.me;
    p.speedScale = carrying ? 0.7 : 1;
    p.noRun = carrying;
    if (!l) {
      // Stand back up straight after being carried.
      p.character.root.rotation.x = 0;
      this.host.inter.remove('link_release');
      if (was && was.kind === 'carry' && was.follower === this.host.me) {
        const r = this.host.remote();
        if (r) {
          // Land beside the carrier, not in mid-air.
          const yaw = r.yaw;
          p.teleport(this.v.set(r.position.x - Math.cos(yaw) * 0.7, r.position.y, r.position.z + Math.sin(yaw) * 0.7));
        }
      }
      return;
    }
    const n = this.host.partnerName;
    const leader = l.leader === this.host.me;
    this.host.inter.set({
      id: 'link_release', pos: new THREE.Vector3(), radius: 99, priority: 20,
      track: () => this.host.player().position,
      label: () => (l.kind === 'hold' ? (leader ? `Let go of ${n}'s hand` : 'Let go') : leader ? `Put ${n} down` : 'Get down'),
      act: () => this.end(),
    });
    this.host.toast(l.kind === 'hold' ? `Holding hands with ${n}. Press E to let go.` : leader ? `Carrying ${n}. Press E to put them down.` : `${n} picked you up! Press E to get down.`);
  }

  end() {
    if (!this.link || this.sent) return;
    this.sent = true;
    this.host.conn.send({ t: 'link', op: 'end' });
  }

  /** Pose for our own character this frame (link or handover), or null. */
  localPose(): PoseName | null {
    const h = this.handover;
    if (h) {
      if (h.giver === 'me' && h.t < 1.4) return 'give';
      if (h.giver === 'partner' && h.t > 0.35 && h.t < 1.5) return 'receive';
    }
    const l = this.link, role = this.role;
    if (!l || !role) return null;
    if (l.kind === 'hold') return role === 'leader' ? 'hold' : 'hold_l';
    return role === 'leader' ? 'carry' : 'carried';
  }

  /** Carried feet position and tilt for someone held in front of a carrier at `pos` facing `yaw`. */
  private carriedPose(pos: THREE.Vector3, yaw: number, height: number, out: THREE.Vector3) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const yc = yaw + Math.PI / 2;
    // Hip pivot: the carried body leans back about its side axis, hips resting on the carrier's arms.
    const hip = height * 0.53;
    const a = hip * Math.cos(CARRY_TILT), b = hip * Math.sin(CARRY_TILT);
    out.set(pos.x + fx * CARRY_FWD - b * Math.sin(yc), pos.y + CARRY_UP - a, pos.z + fz * CARRY_FWD - b * Math.cos(yc));
    return yc;
  }

  /**
   * Places our character when we're the follower (instead of walking it). Returns true when it did,
   * so the game skips normal movement this frame.
   */
  drive(dt: number): boolean {
    this.tickHandover(dt);
    const l = this.link, role = this.role;
    if (!l || !role) return false;
    const r = this.host.remote();
    const p = this.host.player();
    if (!r) {
      this.end();
      return false;
    }
    if (this.host.transportMode() !== 'walk' || this.host.inside(p.position) !== this.host.inside(r.position)) {
      this.end();
      return false;
    }
    if (role === 'leader') {
      if (Math.hypot(r.position.x - p.position.x, r.position.z - p.position.z) > BREAK_GAP + 1.5) this.end();
      return false;
    }
    // Leader's speed from their interpolated motion (smoothed).
    if (this.hasLast) {
      const raw = Math.hypot(r.position.x - this.lastLeader.x, r.position.z - this.lastLeader.z) / Math.max(dt, 1e-4);
      // Snapshot jitter makes per-frame speed noisy; a slower average keeps the stride steady.
      this.followerSpeed += (Math.min(raw, 8) - this.followerSpeed) * (1 - Math.exp(-dt * 3));
    }
    this.lastLeader.copy(r.position);
    this.hasLast = true;
    // Pull hard on the stick to let go of a hand.
    const m = this.host.input.move;
    if (l.kind === 'hold' && Math.hypot(m.x, m.y) > 0.85) {
      this.pushT += dt;
      if (this.pushT > 0.5) this.end();
    } else this.pushT = 0;

    p.character.setPose(this.localPose());
    if (l.kind === 'hold') {
      const yaw = r.yaw;
      this.v.set(r.position.x - Math.cos(yaw) * HOLD_OFFSET, r.position.y, r.position.z + Math.sin(yaw) * HOLD_OFFSET);
      p.follow(dt, this.v, yaw, this.followerSpeed);
    } else {
      const yc = this.carriedPose(r.position, r.yaw, p.character.height, this.v);
      p.follow(dt, this.v, yc, 0, CARRY_TILT);
    }
    return true;
  }

  /** Activity string sent with our snapshots while we're driven by the link (pose for the partner's client). */
  activity(): string | undefined {
    const pose = this.localPose();
    return pose ? `pose:${pose}` : undefined;
  }

  /** As the leader, draw the follower at our side using our own (latency-free) position. Call after remotes update. */
  afterRemotes() {
    if (this.role !== 'leader' || !this.link) return;
    const r = this.host.remote();
    if (!r) return;
    const p = this.host.player();
    const root = r.character.root;
    root.rotation.order = 'YXZ';
    if (this.link.kind === 'hold') {
      const yaw = p.yaw;
      root.position.set(p.position.x - Math.cos(yaw) * HOLD_OFFSET, p.position.y, p.position.z + Math.sin(yaw) * HOLD_OFFSET);
      root.rotation.set(0, yaw, 0);
    } else {
      const yc = this.carriedPose(p.position, p.yaw, r.character.height, root.position);
      root.rotation.set(CARRY_TILT, yc, 0);
    }
  }

  /** Keeps the partner's model upright once a link ends (the remote's update only sets yaw). */
  resetRemote() {
    const r = this.host.remote();
    if (r && !this.link) r.character.root.rotation.x = 0;
  }

  // ---------------------------------------------------------------- giving
  private startHandover(giver: 'me' | 'partner', item: string) {
    this.endHandover();
    const icon = ITEMS[item]?.icon ?? '🎁';
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.font = '72px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, 48, 54);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }));
    sprite.scale.setScalar(0.22);
    sprite.renderOrder = 20;
    sprite.visible = false;
    this.host.scene.add(sprite);
    this.handover = { giver, t: 0, sprite };
    // Turn to face each other.
    const r = this.host.remote();
    const p = this.host.player();
    if (r) p.yaw = Math.atan2(r.position.x - p.position.x, r.position.z - p.position.z);
  }

  private tickHandover(dt: number) {
    const h = this.handover;
    if (!h) return;
    h.t += dt;
    const r = this.host.remote();
    const p = this.host.player();
    if (!r) return this.endHandover();
    const giver = h.giver === 'me' ? p.character : r.character;
    const taker = h.giver === 'me' ? r.character : p.character;
    // The item rides in the giver's hand, crosses over 0.8 s, then sits in the receiver's hand briefly.
    const f = THREE.MathUtils.clamp((h.t - 0.45) / 0.8, 0, 1);
    giver.boneWorld('Bip01_R_Hand', this.v);
    taker.boneWorld('Bip01_R_Hand', this.v2);
    const e = f * f * (3 - 2 * f);
    h.sprite.position.lerpVectors(this.v, this.v2, e);
    h.sprite.position.y += Math.sin(e * Math.PI) * 0.12 + 0.05;
    h.sprite.visible = h.t > 0.15 && h.t < 1.75;
    if (h.t > 1.9) this.endHandover();
  }

  private endHandover() {
    const h = this.handover;
    if (!h) return;
    h.sprite.removeFromParent();
    h.sprite.material.map?.dispose();
    h.sprite.material.dispose();
    this.handover = null;
  }

  /** "Give to …" for the bag: available when the partner is online and within 3 m. */
  canGive() {
    const r = this.host.remote();
    if (!r) return false;
    const p = this.host.player().position;
    return Math.hypot(r.position.x - p.x, r.position.z - p.z) <= 3;
  }
}
