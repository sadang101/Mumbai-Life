import { GUEST_TRUST, NPCS, WEDDING_TIERS, type ActionReq, type ClientMsg, type PlayerSave, type WeddingGuest, type WeddingTier } from '@ml/shared';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const fail = (msg: string): Result => ({ ok: false, msg });
const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

/**
 * The Wedding app (RELATIONSHIP.md "Wedding"). Booking is paid from the joint account only, needs the
 * engaged stage, and sets `wedding_booked` and `wedding_tier` for both players, which advances w1_plan
 * (the quest engine polls flag steps). The tier price comes from WEDDING_TIERS (E9). The guest list is
 * read from NPC memory: trust >= 20 for either of you.
 */
export class WeddingModule implements ServerModule {
  constructor(private host: ModuleHost) {}

  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    if (a.k !== 'wedding_book') return undefined;
    // Own-property check: a client-supplied key like "constructor" must not find an inherited member.
    if (typeof a.tier !== 'string' || !Object.hasOwn(WEDDING_TIERS, a.tier)) return fail('Pick one of the three packages.');
    const tier = a.tier as WeddingTier;
    const def = WEDDING_TIERS[tier];
    const sh = this.host.shared();
    const pid = this.host.partnerOf(s.id);
    const partner = this.host.players[pid];
    if (sh.stage !== 'engaged' || !s.flags.engaged || !partner?.flags.engaged) return fail('You can book a wedding once you are engaged.');
    if (s.flags.wedding_booked || partner.flags.wedding_booked) return fail('The wedding is already booked.');
    if (sh.joint < def.price) return fail(`The ${def.label} package is ${rs(def.price)}. The joint account has ${rs(sh.joint)}.`);
    sh.joint -= def.price;
    this.host.jointTxn(s.id, `Wedding: ${def.label} package`, -def.price);
    this.host.sharedChanged(['joint', 'jointTxns']);
    for (const p of [s, partner]) {
      p.flags.wedding_booked = true;
      p.flags.wedding_tier = tier;
      this.host.dirty(p.id);
    }
    this.host.notify(pid, `💒 ${s.id === 'sarang' ? 'Sarang' : 'Anna'} booked the ${def.label} wedding package. Mubarak!`, 'quest');
    return { ok: true, msg: `Booked: the ${def.label} package (${rs(def.price)} from the joint account).` };
  }

  /** The people who would come: trust of GUEST_TRUST or more with either of you. */
  guests(): WeddingGuest[] {
    const out: WeddingGuest[] = [];
    for (const n of NPCS) {
      if (!n.title) continue;
      const t: [number, number] = [this.host.trustOf('sarang', n.id), this.host.trustOf('anna', n.id)];
      if (Math.max(t[0], t[1]) >= GUEST_TRUST) out.push({ id: n.id, name: n.name, title: n.title, trust: t });
    }
    return out.sort((a, b) => Math.max(...b.trust) - Math.max(...a.trust));
  }

  message(id: string, msg: ClientMsg) {
    if ((msg as { t: string }).t !== 'wedding_guests') return false;
    this.host.send(id, { t: 'wedding_guests', guests: this.guests() });
    return true;
  }
}
