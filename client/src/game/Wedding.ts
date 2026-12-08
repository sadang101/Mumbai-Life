import { GUEST_TRUST, WEDDING_TIERS, type WeddingGuest, type WeddingTier } from '@ml/shared';
import type { Connection } from '../net/Connection.ts';
import { Phone } from '../ui/Phone.ts';
import type { PlayerState } from './PlayerState.ts';

export interface WeddingHost {
  conn: Connection;
  state: PlayerState;
  phone: Phone;
  partnerName: string;
}

const rs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

/**
 * The Shaadi Planner phone app (RELATIONSHIP.md "Wedding"): shows once you are engaged. Pick a package
 * (paid from the joint account), see who would come (NPCs with trust 20+ for either of you). The server
 * prices and books it; this is the screen.
 */
export class Wedding {
  private guests: WeddingGuest[] | null = null;
  private refresh: (() => void) | null = null;

  constructor(private host: WeddingHost) {
    Phone.weddingVisible = () => host.state.shared.stage === 'engaged' || !!host.state.save.flags.wedding_booked;
    host.conn.on('wedding_guests', (m) => {
      this.guests = m.guests;
      this.refresh?.();
    });
    host.phone.register('wedding', (body) => this.app(body));
  }

  private app(body: HTMLElement) {
    const { state } = this.host;
    this.host.conn.send({ t: 'wedding_guests' });
    let busy = false;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    const render = () => {
      body.innerHTML = '';
      const booked = state.save.flags.wedding_booked;
      const tier = state.save.flags.wedding_tier as WeddingTier | undefined;
      const head = el('div', 'card');
      head.innerHTML = '<small>Joint account</small><h4></h4>';
      head.querySelector('h4')!.textContent = rs(state.shared.joint);
      body.appendChild(head);
      if (booked && tier && Object.hasOwn(WEDDING_TIERS, tier)) {
        const c = el('div', 'card');
        c.innerHTML = '<small>Booked</small><h4></h4><p class="tip"></p>';
        c.querySelector('h4')!.textContent = `${WEDDING_TIERS[tier].label} package`;
        c.querySelector('p')!.textContent = `All set. Follow the story: haldi on the terrace, the sangeet, the mandap, Mount Mary, then the reception. ${WEDDING_TIERS[tier].blurb}`;
        body.appendChild(c);
      } else if (state.shared.stage !== 'engaged') {
        body.appendChild(el('p', 'tip', 'The planner opens once you are engaged.'));
      } else {
        body.appendChild(el('p', 'tip', `Pick a package. It is paid from the joint account, so talk it over with ${this.host.partnerName} first.`));
        for (const [id, t] of Object.entries(WEDDING_TIERS) as [WeddingTier, (typeof WEDDING_TIERS)[WeddingTier]][]) {
          const c = el('div', 'card');
          c.innerHTML = '<small></small><h4></h4><p class="tip"></p>';
          c.querySelector('small')!.textContent = `${rs(t.price)} · about ${t.guests} guests`;
          c.querySelector('h4')!.textContent = t.label;
          c.querySelector('p')!.textContent = t.blurb;
          const b = el('button', 'buy', `Book ${t.label}`);
          b.disabled = busy || state.shared.joint < t.price;
          b.onclick = async () => {
            if (!confirm(`Book the ${t.label} package for ${rs(t.price)} from the joint account?`)) return;
            busy = true;
            const r = await state.act({ k: 'wedding_book', tier: id });
            busy = false;
            if (r.ok) render();
          };
          c.appendChild(b);
          if (state.shared.joint < t.price) c.appendChild(el('p', 'tip', `The joint account is ${rs(t.price - state.shared.joint)} short.`));
          body.appendChild(c);
        }
      }
      const g = el('div', 'card');
      g.innerHTML = '<small>Guest list</small>';
      if (!this.guests) g.appendChild(el('p', 'tip', 'Checking who would come…'));
      else if (!this.guests.length) g.appendChild(el('p', 'tip', `Nobody yet. People with trust ${GUEST_TRUST}+ in either of you make the list. Be kind in the neighbourhood.`));
      else {
        for (const gu of this.guests) {
          const row = el('p', 'tip');
          row.textContent = `${gu.name} · ${gu.title}`;
          g.appendChild(row);
        }
      }
      body.appendChild(g);
      const o = el('div', 'card');
      o.innerHTML = '<small>Wedding outfits</small>';
      o.appendChild(el('p', 'tip', 'Sherwanis, nauvari and kasavu sarees are coming later. For now The Suit Room and Ethnic Edit at Phoenix Pallazo stock suits, kurtas and salwars.'));
      body.appendChild(o);
    };
    this.refresh = render;
    render();
    const off = state.onChange(render);
    return () => {
      off();
      this.refresh = null;
    };
  }
}
