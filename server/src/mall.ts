import { CINEMA_SEATS, MOVIE_MINUTES, MOVIE_TICKET, SALON_FEE, inCinema, inMall, type ActionReq, type PlayerSave } from '@ml/shared';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const fail = (msg: string): Result => ({ ok: false, msg });

interface Session { seat: number; since: number; until: number; shared: boolean }

/**
 * Phoenix Pallazo's services (PHASE5.md 5B): the salon (a receipt that lets one look change through) and
 * the cinema (tickets, seats, a 60 game-minute film). A film watched together emits `movie_finished` for
 * the dates module; this module never adds bond itself.
 */
export class MallModule implements ServerModule {
  private sessions = new Map<string, Session>();

  constructor(private host: ModuleHost) {}

  private get now() {
    return this.host.gameMinutes();
  }

  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    if (a.k === 'salon') return this.salon(s);
    if (a.k === 'movie') return this.movie(s, a.op, a.seat);
    return undefined;
  }

  private salon(s: PlayerSave): Result {
    if (!inMall(s.position[0], s.position[2])) return fail('The salon is in Phoenix Pallazo.');
    if (s.flags.salon_receipt) return fail('You already have a receipt. Change your look in the mirror.');
    if (!this.host.pay(s, SALON_FEE, 'Glow Salon')) return fail(`A makeover is ₹${SALON_FEE.toLocaleString('en-IN')}.`);
    s.flags.salon_receipt = true;
    this.host.emit({ k: 'paid', who: s.id, to: 'glow_salon', amount: SALON_FEE });
    return { ok: true, msg: 'Receipt in hand. Pick a new face, skin tone or hair colour in the chair.' };
  }

  private movie(s: PlayerSave, op: 'ticket' | 'sit' | 'leave', seat?: number): Result {
    if (op === 'ticket') {
      if (!inMall(s.position[0], s.position[2])) return fail('Tickets are sold at Pallazo Cinemas, level 2.');
      if (s.flags.movie_ticket) return fail('You already have a ticket.');
      if (!this.host.pay(s, MOVIE_TICKET, 'Pallazo Cinemas ticket')) return fail(`A ticket is ₹${MOVIE_TICKET}.`);
      s.flags.movie_ticket = true;
      return { ok: true, msg: 'Ticket bought. Go through the cinema doors and pick a seat.' };
    }
    if (op === 'leave') {
      this.sessions.delete(s.id);
      return { ok: true };
    }
    if (!inCinema(s.position[0], s.position[2])) return fail('Go into the cinema first.');
    if (!s.flags.movie_ticket) return fail('You need a ticket.');
    seat = Math.floor(seat ?? -1);
    if (!CINEMA_SEATS[seat]) return fail('No such seat.');
    const other = this.sessions.get(this.host.partnerOf(s.id));
    if (other && other.seat === seat) return fail('That seat is taken.');
    const now = this.now;
    this.sessions.set(s.id, { seat, since: now, until: now + MOVIE_MINUTES, shared: false });
    return { ok: true, msg: 'The lights dim. The film runs about an hour.' };
  }

  tick(dGame: number) {
    if (dGame <= 0) return;
    const now = this.now;
    for (const [id, ses] of [...this.sessions]) {
      const s = this.host.players[id];
      // Walked out of the cinema (or logged off): no film.
      if (!s || !this.host.online(id) || !inCinema(s.position[0], s.position[2])) {
        this.sessions.delete(id);
        continue;
      }
      if (now < ses.until) continue;
      this.sessions.delete(id);
      s.flags.movie_ticket = false;
      s.needs.mood = Math.min(100, s.needs.mood + 10);
      this.host.notify(id, '🎬 The credits roll. That was a good one.', 'quest');
      // Watched together if the partner has been in their seat for at least half the film.
      const pid = this.host.partnerOf(id);
      const p = this.sessions.get(pid);
      const together = !!p && p.since <= ses.until - MOVIE_MINUTES / 2;
      if (!ses.shared) this.host.emit({ k: 'movie_finished', diners: together ? [id, pid] : [id] });
      if (together && p) p.shared = true;
      this.host.dirty(id);
    }
  }
}
