import * as THREE from 'three';
import { CITY_EVENT_BY_ID, DIALOGUES, SPEAKER_NAMES, type DialogueDef, type ServerMsg } from '@ml/shared';
import { AnimatedCharacter, type ActionName } from '../characters/AnimatedCharacter.ts';
import type { AvatarLibrary } from '../characters/AvatarLibrary.ts';
import type { Connection } from '../net/Connection.ts';
import { nameTag } from '../player/Character.ts';
import type { Interactions } from './Interactions.ts';
import type { PlayerState } from './PlayerState.ts';

export interface CityEventsHost {
  scene: THREE.Scene;
  lib: AvatarLibrary;
  conn: Connection;
  state: PlayerState;
  inter: Interactions;
  player(): THREE.Vector3;
  groundAt(x: number, z: number, fromY?: number): number;
  focusCamera(t: THREE.Vector3 | null): void;
  runDialogue(d: DialogueDef): Promise<{ choices: Record<string, unknown> } | undefined>;
  busy(): boolean;
}

interface Live {
  id: number;
  event: string;
  body: AnimatedCharacter;
  pos: THREE.Vector3;
  done: boolean;
  leaveAt: number;
}

/**
 * Street encounters on the client: the server says one happened near us; we place the person, offer
 * "Talk to …", play the scene, and report which outcome the choice picked (the server applies it).
 */
export class CityEvents {
  private live: Live | null = null;
  private clock = 0;

  constructor(private host: CityEventsHost) {
    host.conn.on('city_event', (m) => this.onMsg(m));
  }

  private async onMsg(m: Extract<ServerMsg, { t: 'city_event' }>) {
    if (!m.ev) {
      if (this.live && !this.live.done) this.leave();
      return;
    }
    const def = CITY_EVENT_BY_ID[m.ev.event];
    if (!def) return;
    this.leave();
    const body = await AnimatedCharacter.create(this.host.lib, def.npc.avatar);
    const pos = new THREE.Vector3(m.ev.x, 0, m.ev.z);
    pos.y = this.host.groundAt(pos.x, pos.z, 3);
    body.root.position.copy(pos);
    if (def.npc.action) body.setAction(def.npc.action as ActionName);
    const tag = nameTag(def.npc.name, '#cfe3ff');
    tag.scale.set(0.8, 0.2, 1);
    tag.position.y = body.height + 0.25;
    body.root.add(tag);
    this.host.scene.add(body.root);
    this.live = { id: m.ev.id, event: def.id, body, pos, done: false, leaveAt: 0 };
    this.host.inter.set({
      id: 'city_event', pos, radius: 3.4, priority: 4,
      label: () => (this.live && !this.live.done && !this.host.busy() ? `Talk to ${def.npc.name}` : null),
      act: () => this.talk(),
    });
  }

  private async talk() {
    const l = this.live;
    if (!l || l.done) return;
    const def = CITY_EVENT_BY_ID[l.event];
    const d = DIALOGUES[def.dialogue];
    if (!d) return;
    SPEAKER_NAMES.ev = def.npc.name;
    l.body.setAction('talk');
    this.host.focusCamera(l.pos.clone());
    const result = await this.host.runDialogue(d);
    l.done = true;
    l.leaveAt = this.clock + 6;
    l.body.setAction(null);
    this.host.inter.remove('city_event');
    const outcome = result?.choices.ev;
    if (typeof outcome === 'string') await this.host.state.act({ k: 'city_event', id: l.id, outcome });
  }

  update(dt: number) {
    this.clock += dt;
    const l = this.live;
    if (!l) return;
    const p = this.host.player();
    const d = l.body.root.position.distanceTo(p);
    // Face us while we're close.
    if (d < 6) {
      const yaw = Math.atan2(p.x - l.pos.x, p.z - l.pos.z);
      const cur = l.body.root.rotation.y;
      l.body.root.rotation.y = cur + Math.atan2(Math.sin(yaw - cur), Math.cos(yaw - cur)) * Math.min(1, dt * 4);
    }
    if (d < 120) l.body.update(dt, 0);
    if ((l.done && this.clock > l.leaveAt) || d > 200) this.leave();
  }

  private leave() {
    const l = this.live;
    if (!l) return;
    this.host.scene.remove(l.body.root);
    l.body.dispose();
    this.host.inter.remove('city_event');
    this.live = null;
  }
}
