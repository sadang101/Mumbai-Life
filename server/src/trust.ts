import {
  BIG_DECISION_RANGE, QUEST_BY_ID, TRUST_ALONE_COST, TRUST_LOW, TRUST_MAKE_UP, dialogueTrust, trustOf,
  type FlagValue,
} from '@ml/shared';
import type { GameEvent } from './events.ts';
import type { ModuleHost, ServerModule } from './modules.ts';

const NAME = (id: string) => (id === 'sarang' ? 'Sarang' : 'Anna');
const ARGUMENTS = new Set(['argument_talk', 'argument_hear']);
const MAKE_UP_QUEST = 'rel_something_wrong';

/**
 * Trust between the two players (RELATIONSHIP.md "Trust"). `shared.trust[id]` is how far `id` can be
 * trusted by their partner, 0–100, starting at 50. It moves with what you choose in the story, never
 * with hugs:
 *  - a dialogue choice marked `trust` moves the chooser's score, once per choice;
 *  - a choice marked `big` made without your partner beside you costs 10 and leaves an argument to
 *    talk out (flag `argument_due` on both, cleared by either of you having the conversation);
 *  - at 30 or below the side chapter "Something's Wrong" opens; finishing it gives both +20.
 *
 * Everything is read from the shared dialogue table (dialogueTrust), so a modified client cannot
 * report trust it did not earn (rule E9).
 */
export class TrustModule implements ServerModule {
  constructor(private host: ModuleHost) {}

  on(e: GameEvent) {
    if (e.k === 'talked') this.talked(e.who, e.dialogue, e.choices);
    else if (e.k === 'story' && e.quest === MAKE_UP_QUEST && e.step >= (QUEST_BY_ID[MAKE_UP_QUEST]?.steps.length ?? 99)) this.madeUp();
  }

  private talked(who: string, dialogue: string, choices: Record<string, FlagValue>) {
    const s = this.host.players[who];
    if (!s) return;
    const t = dialogueTrust(dialogue, who, choices);

    if (ARGUMENTS.has(dialogue)) {
      // Only counts while there is an argument to settle; it then clears for both of you.
      if (!s.flags.argument_due) return;
      for (const id of [who, this.host.partnerOf(who)]) {
        const p = this.host.players[id];
        if (!p) continue;
        delete p.flags.argument_due;
        p.needs.mood = Math.min(100, p.needs.mood + 6);
        this.host.dirty(id);
      }
      if (t.delta) this.change(who, t.delta, t.delta > 0 ? 'talked it out' : 'made the argument worse');
      return;
    }

    // Each trust-bearing choice counts once, however often the conversation can be replayed.
    let delta = 0;
    let fresh = false;
    for (const key of t.keys) {
      const mark = `tr_${dialogue}_${key}`;
      if (s.flags[mark]) continue;
      s.flags[mark] = true;
      fresh = true;
    }
    if (fresh) delta = t.delta;
    if (delta) this.change(who, delta, delta > 0 ? 'kept faith with you' : 'let you down');

    if (fresh && t.big && !this.together(who)) {
      this.change(who, -TRUST_ALONE_COST, 'made a big decision alone');
      const partner = this.host.partnerOf(who);
      for (const id of [who, partner]) {
        const p = this.host.players[id];
        if (!p) continue;
        p.flags.argument_due = who;
        p.needs.mood = Math.max(0, p.needs.mood - 6);
        this.host.dirty(id);
      }
      this.host.notify(who, `That was a decision for two, and ${NAME(partner)} wasn’t beside you. Find ${NAME(partner)} and talk it out.`, 'warn');
      this.host.notify(partner, `${NAME(who)} made a big decision without you. Find ${NAME(who)} and talk it out.`, 'warn');
    }
    if (fresh) this.host.dirty(who);
  }

  /** Is the partner online and standing with `who`? */
  private together(who: string) {
    const partner = this.host.partnerOf(who);
    if (!this.host.online(partner)) return false;
    const a = this.host.players[who].position, b = this.host.players[partner]?.position;
    return !!b && Math.hypot(a[0] - b[0], a[2] - b[2]) <= BIG_DECISION_RANGE && Math.abs(a[1] - b[1]) < 12;
  }

  /** "Something's Wrong" finished (the event arrives once per player; the flag makes it count once). */
  private madeUp() {
    const ids = ['sarang', 'anna'];
    if (!ids.some((id) => this.host.players[id]?.flags.trust_low)) return;
    for (const id of ids) {
      const p = this.host.players[id];
      if (!p) continue;
      delete p.flags.trust_low;
      this.host.dirty(id);
    }
    for (const id of ids) this.change(id, TRUST_MAKE_UP, 'had the long talk', true);
  }

  /** Moves how far `who` can be trusted, logs why, and tells both players. */
  change(who: string, by: number, why: string, quiet = false) {
    const sh = this.host.shared();
    const before = trustOf(sh, who);
    const after = Math.max(0, Math.min(100, before + by));
    if (after === before) return;
    sh.trust = { ...(sh.trust ?? {}), [who]: after };
    const day = Math.floor(this.host.gameMinutes() / 1440) + 1;
    sh.trustLog = [...(sh.trustLog ?? []), { day, who, by: after - before, why }].slice(-12);
    this.host.sharedChanged(['trust', 'trustLog']);
    const partner = this.host.partnerOf(who);
    const moved = `${after > before ? '+' : ''}${after - before}`;
    if (!quiet) {
      this.host.notify(who, after > before ? `💛 ${NAME(partner)} trusts you a little more. (trust ${moved})` : `💔 ${NAME(partner)} trusts you a little less. (trust ${moved})`, after > before ? 'quest' : 'warn');
      this.host.notify(partner, after > before ? `💛 You trust ${NAME(who)} a little more.` : `💔 You trust ${NAME(who)} a little less.`, after > before ? 'quest' : 'warn');
    }
    // Low trust opens the chapter that repairs it (once; after that, arguments are the only cost).
    if (after <= TRUST_LOW && !this.host.players[who]?.quests[MAKE_UP_QUEST]) {
      for (const id of [who, partner]) {
        const p = this.host.players[id];
        if (!p || p.flags.trust_low) continue;
        p.flags.trust_low = true;
        this.host.dirty(id);
      }
    }
  }

  /** Dev: "/trust" shows both scores, "/trust 25" sets yours, "/trust 25 anna" sets Anna's. */
  dev(id: string, cmd: string, a: string, b: string): boolean {
    if (cmd !== 'trust') return false;
    const sh = this.host.shared();
    if (a !== '') {
      const who = b === 'sarang' || b === 'anna' ? b : id;
      this.change(who, (Number(a) || 0) - trustOf(sh, who), 'dev', true);
    }
    const s = this.host.shared();
    this.host.notify(id, `Trust · Sarang ${trustOf(s, 'sarang')} · Anna ${trustOf(s, 'anna')}${this.host.players[id]?.flags.argument_due ? ' · argument due' : ''}`, 'info');
    return true;
  }
}
