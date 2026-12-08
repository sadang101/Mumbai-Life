import {
  COLORWAYS, FACES, mallSellsOutfit, HAIR_COLORS, INTERACTIONS, OUTFITS, OUTFIT_BY_ID, REL_STAGES, SKIN_TONES, formatClock, outfitKey, stageIndex, toGameTime, trustOf,
  type Gender, type Look, type ServerMsg,
} from '@ml/shared';
import type { PlayerState } from '../game/PlayerState.ts';
import type { Connection } from '../net/Connection.ts';
import { Modal } from './Panels.ts';
import type { Phone } from './Phone.ts';

const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

function el(html: string) {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLElement;
}

const stopKeys = (root: HTMLElement) => root.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (e) => e.stopPropagation()));

export interface SocialContext {
  state: PlayerState;
  conn: Connection;
  me: string;
  partnerId: string;
  partnerName: string;
  partnerOnline: () => boolean;
  calls: CallManager;
}

// ------------------------------------------------------------------ Messages app
export function messagesApp(ctx: SocialContext) {
  return (body: HTMLElement) => {
    body.classList.add('chat-app');
    body.innerHTML = `
      <div class="chat-head"><span class="av">${ctx.partnerName[0]}</span><span class="who"><b></b><small></small></span><button class="callbtn" title="Voice call">📞</button></div>
      <div class="chat-thread"></div>
      <form class="chat-compose"><input maxlength="500" placeholder="Message" /><button>➤</button></form>`;
    body.querySelector('.who b')!.textContent = ctx.partnerName;
    const status = body.querySelector<HTMLElement>('.who small')!;
    const thread = body.querySelector<HTMLElement>('.chat-thread')!;
    const form = body.querySelector('form')!;
    const input = form.querySelector('input')!;
    input.addEventListener('keydown', (e) => e.stopPropagation());
    body.querySelector<HTMLButtonElement>('.callbtn')!.onclick = () => ctx.calls.call();
    form.onsubmit = (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      ctx.conn.send({ t: 'dm', text });
      input.value = '';
    };
    let shown = 0;
    const render = () => {
      status.textContent = ctx.partnerOnline() ? 'online' : 'offline · gets it next time they play';
      const msgs = ctx.state.shared.messages;
      if (msgs.length === shown) return;
      shown = msgs.length;
      thread.innerHTML = '';
      if (!msgs.length) thread.appendChild(el(`<p class="tip" style="text-align:center">Say hi to ${ctx.partnerName} 👋</p>`));
      let lastDay = -1;
      for (const m of msgs.slice(-120)) {
        const d = toGameTime(m.gm).day;
        if (d !== lastDay) {
          lastDay = d;
          thread.appendChild(el(`<div class="day">Day ${d}</div>`));
        }
        const b = el(`<div class="bubble ${m.from === ctx.me ? 'out' : 'in'}"><span></span><small>${formatClock(m.gm)}</small></div>`);
        b.querySelector('span')!.textContent = m.text;
        thread.appendChild(b);
      }
      thread.scrollTop = thread.scrollHeight;
      ctx.state.markRead();
    };
    render();
    const off = ctx.state.onChange(render);
    const timer = setInterval(render, 3000);
    setTimeout(() => input.focus(), 50);
    return () => {
      off();
      clearInterval(timer);
    };
  };
}

// ------------------------------------------------------------------ Voice calls (WebRTC)
type CallState = 'idle' | 'outgoing' | 'incoming' | 'active';

/**
 * Peer-to-peer voice calls between the two players. The game server relays ringing and the WebRTC
 * offer/answer/ICE messages; audio flows directly between the browsers. Browsers only allow the
 * microphone on https:// or localhost, so calls work there and fail politely elsewhere.
 */
export class CallManager {
  state: CallState = 'idle';
  private pc: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private audio = new Audio();
  private ui: HTMLElement;
  private startedAt = 0;
  private timer = 0;
  private muted = false;
  private pendingIce: RTCIceCandidateInit[] = [];
  private ringTone: { stop: () => void } | null = null;
  onToast?: (text: string) => void;
  onActivity?: (on: boolean) => void;

  constructor(root: HTMLElement, private conn: Connection, private partnerName: string) {
    this.ui = el(`<div class="callui"><div class="av"></div><div class="info"><b></b><small></small></div><div class="btns"></div></div>`);
    this.ui.querySelector('.av')!.textContent = partnerName[0];
    this.ui.querySelector('b')!.textContent = partnerName;
    root.appendChild(this.ui);
    this.audio.autoplay = true;
    conn.on('call', (m) => this.onSignal(m));
  }

  private get secure() {
    return window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
  }

  private render() {
    const small = this.ui.querySelector('small')!;
    const btns = this.ui.querySelector<HTMLElement>('.btns')!;
    this.ui.classList.toggle('on', this.state !== 'idle');
    btns.innerHTML = '';
    const button = (cls: string, label: string, fn: () => void) => {
      const b = el(`<button class="${cls}">${label}</button>`) as HTMLButtonElement;
      b.onclick = fn;
      btns.appendChild(b);
    };
    clearInterval(this.timer);
    if (this.state === 'outgoing') {
      small.textContent = 'Calling…';
      button('end', '✕', () => this.hangup());
    } else if (this.state === 'incoming') {
      small.textContent = 'Incoming voice call';
      button('accept', '📞', () => this.accept());
      button('end', '✕', () => this.decline());
    } else if (this.state === 'active') {
      const tick = () => {
        const s = Math.floor((Date.now() - this.startedAt) / 1000);
        small.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}${this.muted ? ' · muted' : ''}`;
      };
      tick();
      this.timer = window.setInterval(tick, 1000);
      button('mute', this.muted ? '🔇' : '🎙', () => {
        this.muted = !this.muted;
        this.stream?.getAudioTracks().forEach((t) => (t.enabled = !this.muted));
        this.render();
      });
      button('end', '✕', () => this.hangup());
    }
    this.onActivity?.(this.state === 'active' || this.state === 'outgoing');
  }

  private ring(incoming: boolean) {
    this.ringTone?.stop();
    try {
      const ac = new AudioContext();
      const gain = ac.createGain();
      gain.gain.value = 0;
      gain.connect(ac.destination);
      const osc = ac.createOscillator();
      osc.frequency.value = incoming ? 720 : 440;
      osc.connect(gain);
      osc.start();
      let on = false;
      const iv = setInterval(() => {
        on = !on;
        gain.gain.setTargetAtTime(on ? 0.06 : 0, ac.currentTime, 0.02);
      }, incoming ? 400 : 1000);
      this.ringTone = { stop: () => { clearInterval(iv); osc.stop(); ac.close(); } };
    } catch {
      this.ringTone = null;
    }
  }

  private stopRing() {
    this.ringTone?.stop();
    this.ringTone = null;
  }

  async call() {
    if (this.state !== 'idle') return;
    if (!this.secure) return this.onToast?.('Voice calls need https:// (they work on localhost and once the game is hosted). Use Messages for now.');
    this.state = 'outgoing';
    this.render();
    this.ring(false);
    this.conn.send({ t: 'call', op: 'ring' });
    setTimeout(() => {
      if (this.state === 'outgoing') {
        this.onToast?.(`${this.partnerName} didn't pick up.`);
        this.hangup();
      }
    }, 30_000);
  }

  private async accept() {
    this.stopRing();
    if (!this.secure) {
      this.onToast?.('Voice calls need https:// on this device.');
      return this.decline();
    }
    try {
      await this.setupPeer();
    } catch {
      this.onToast?.('Microphone blocked. Allow it in the browser to take calls.');
      return this.decline();
    }
    this.conn.send({ t: 'call', op: 'accept' });
    this.state = 'active';
    this.startedAt = Date.now();
    this.render();
  }

  private decline() {
    this.stopRing();
    this.conn.send({ t: 'call', op: 'decline' });
    this.cleanup();
  }

  hangup() {
    if (this.state === 'idle') return;
    this.conn.send({ t: 'call', op: 'end' });
    this.cleanup();
  }

  private cleanup() {
    this.stopRing();
    this.pc?.close();
    this.pc = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.audio.srcObject = null;
    this.pendingIce = [];
    this.muted = false;
    this.state = 'idle';
    this.render();
  }

  private async setupPeer() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    this.pc = pc;
    for (const t of this.stream.getTracks()) pc.addTrack(t, this.stream);
    pc.ontrack = (e) => (this.audio.srcObject = e.streams[0]);
    pc.onicecandidate = (e) => e.candidate && this.conn.send({ t: 'call', op: 'signal', data: { ice: e.candidate.toJSON() } });
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        this.onToast?.('Call connection failed.');
        this.hangup();
      }
    };
  }

  private async onSignal(m: Extract<ServerMsg, { t: 'call' }>) {
    if (m.op === 'ring') {
      if (this.state !== 'idle') return this.conn.send({ t: 'call', op: 'decline', data: 'busy' });
      this.state = 'incoming';
      this.render();
      this.ring(true);
    } else if (m.op === 'accept' && this.state === 'outgoing') {
      this.stopRing();
      try {
        await this.setupPeer();
      } catch {
        this.onToast?.('Microphone blocked. Allow it in the browser to make calls.');
        return this.hangup();
      }
      const offer = await this.pc!.createOffer();
      await this.pc!.setLocalDescription(offer);
      this.conn.send({ t: 'call', op: 'signal', data: { sdp: offer } });
      this.state = 'active';
      this.startedAt = Date.now();
      this.render();
    } else if (m.op === 'decline') {
      if (this.state === 'outgoing') this.onToast?.(m.data === 'offline' ? `${this.partnerName} is offline. Send a message instead.` : `${this.partnerName} can't talk right now.`);
      this.cleanup();
    } else if (m.op === 'end') {
      if (this.state !== 'idle') this.onToast?.('Call ended.');
      this.cleanup();
    } else if (m.op === 'signal' && this.pc) {
      const d = m.data as { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit };
      if (d.sdp) {
        await this.pc.setRemoteDescription(d.sdp);
        if (d.sdp.type === 'offer') {
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          this.conn.send({ t: 'call', op: 'signal', data: { sdp: answer } });
        }
        for (const c of this.pendingIce) await this.pc.addIceCandidate(c).catch(() => {});
        this.pendingIce = [];
      } else if (d.ice) {
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(d.ice).catch(() => {});
        else this.pendingIce.push(d.ice);
      }
    }
  }
}

// ------------------------------------------------------------------ Joint account card (in the Bank app)
export function jointCard(state: PlayerState, partnerName: string) {
  const sh = state.shared;
  const card = el(`<div class="card joint"><div class="bank-card" style="background:linear-gradient(135deg,#7b2ff7,#f107a3)"><small>Joint account · you & ${partnerName}</small><b>${rupees(sh.joint)}</b><span>Both of you can add, take and spend</span></div>
    <div class="field-row"><input type="number" min="1" placeholder="Amount" /><button class="ghost" data-op="deposit">Add</button><button class="ghost" data-op="withdraw">Take</button></div>
    <label class="toggle"><input type="checkbox" ${state.save.flags.pay_joint ? 'checked' : ''}/> Pay for things from the joint account first</label>
    <div class="jt"></div></div>`);
  const amt = card.querySelector<HTMLInputElement>('input[type=number]')!;
  card.querySelectorAll<HTMLButtonElement>('button[data-op]').forEach((b) => {
    b.onclick = async () => {
      const a = Number(amt.value);
      if (!(a > 0)) return;
      const r = await state.act({ k: 'joint', op: b.dataset.op as 'deposit' | 'withdraw', amount: a });
      if (r.ok) amt.value = '';
    };
  });
  const tog = card.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  tog.onchange = () => state.act({ k: 'pay_joint', on: tog.checked });
  const jt = card.querySelector<HTMLElement>('.jt')!;
  for (const t of sh.jointTxns.slice(0, 8)) {
    const row = el(`<div class="txn"><span><b></b><small>Day ${toGameTime(t.at).day}, ${formatClock(t.at)} · ${t.by === 'sarang' ? 'Sarang' : 'Anna'}</small></span><em class="${t.amount < 0 ? 'neg' : 'pos'}">${t.amount < 0 ? '−' : '+'}${rupees(Math.abs(t.amount))}</em></div>`);
    row.querySelector('b')!.textContent = t.text;
    jt.appendChild(row);
  }
  stopKeys(card);
  return card;
}

// ------------------------------------------------------------------ Interacting with the partner
export function openInteractMenu(ui: HTMLElement, ctx: SocialContext, onPick: (kind: string) => void, extra: { label: string; act: () => void }[]) {
  const sh = ctx.state.shared;
  const stage = REL_STAGES[stageIndex(sh.stage)];
  const m = new Modal(ui, ctx.partnerName, `${stage.name} · bond ${Math.round(sh.bond)}/100`);
  const bar = el(`<div class="bond"><i style="width:${sh.bond}%"></i></div>`);
  m.body.appendChild(bar);
  // Trust (RELATIONSHIP.md): what each of you has made of the other's faith, and the last thing that moved it.
  const mine = trustOf(sh, ctx.me), theirs = trustOf(sh, ctx.partnerId);
  const trust = el(`<div class="trust"><span>${ctx.partnerName} trusts you <b>${mine}</b></span><span>You trust ${ctx.partnerName} <b>${theirs}</b></span><small></small></div>`);
  const last = sh.trustLog?.[sh.trustLog.length - 1];
  if (last) trust.querySelector('small')!.textContent = `Day ${last.day}: ${last.who === ctx.me ? 'you' : ctx.partnerName} ${last.why} (${last.by > 0 ? '+' : ''}${last.by})`;
  m.body.appendChild(trust);
  const grid = el(`<div class="interact-grid"></div>`);
  // Asking out only makes sense while you're close friends.
  // Asking out only makes sense while close friends; proposing only while dating.
  const all = INTERACTIONS.filter((i) => (i.id !== 'askout' || sh.stage === 'close') && (i.id !== 'propose' || sh.stage === 'dating'));
  for (const def of all) {
    const locked = stageIndex(sh.stage) < stageIndex(def.stage);
    const b = el(`<button class="opt big" ${locked ? 'disabled' : ''}><span>${def.icon}</span>${def.label}${locked ? ` <small>· ${REL_STAGES[stageIndex(def.stage)].name}</small>` : ''}</button>`) as HTMLButtonElement;
    b.onclick = () => {
      m.close();
      onPick(def.id);
    };
    grid.appendChild(b);
  }
  for (const x of extra) {
    const b = el(`<button class="opt big"><span>✨</span></button>`) as HTMLButtonElement;
    b.append(x.label);
    b.onclick = () => {
      m.close();
      x.act();
    };
    grid.prepend(b);
  }
  const msg = el(`<button class="opt big"><span>💬</span>Message</button>`) as HTMLButtonElement;
  msg.onclick = () => {
    m.close();
    onPick('__messages');
  };
  grid.appendChild(msg);
  const call = el(`<button class="opt big"><span>📞</span>Voice call</button>`) as HTMLButtonElement;
  call.onclick = () => {
    m.close();
    ctx.calls.call();
  };
  grid.appendChild(call);
  m.body.appendChild(grid);
  m.body.appendChild(el(`<p class="tip">Doing things together raises your bond. Bond carries you to close friends; dating starts when one of you asks the other out.</p>`));
  return m;
}

/** The proposal question: full screen, no time limit (RELATIONSHIP.md "Proposal"). */
export function showProposal(ui: HTMLElement, name: string, onAnswer: (yes: boolean) => void) {
  const card = el(`<div class="proposal"><div><div class="ring">💍</div><p></p><h2>Will you marry me?</h2><div class="actions"><button class="primary">Yes!</button><button class="ghost">Not yet</button></div></div></div>`);
  card.querySelector('p')!.textContent = `${name} is down on one knee…`;
  const [yes, no] = card.querySelectorAll('button');
  yes.onclick = () => { card.remove(); onAnswer(true); };
  no.onclick = () => { card.remove(); onAnswer(false); };
  ui.appendChild(card);
}

/** "Anna wants to hug you" card with accept/decline. */
export function showAsk(ui: HTMLElement, text: string, onAnswer: (yes: boolean) => void) {
  const card = el(`<div class="askcard"><span></span><div><button class="buy">Yes</button><button class="ghost">Not now</button></div></div>`);
  card.querySelector('span')!.textContent = text;
  let done = false;
  const answer = (yes: boolean) => {
    if (done) return;
    done = true;
    card.remove();
    onAnswer(yes);
  };
  const [yes, no] = card.querySelectorAll('button');
  yes.onclick = () => answer(true);
  no.onclick = () => answer(false);
  ui.appendChild(card);
  setTimeout(() => answer(false), 15_000);
  return { answer };
}

// ------------------------------------------------------------------ Clothes
/** Clothing store (buy) or wardrobe (wear what you own). `preview` shows a look on your character; null restores. */
export function openClothes(
  ui: HTMLElement,
  state: PlayerState,
  gender: Gender,
  mode: { shop: { id: string; name: string } } | { wardrobe: true },
  preview: (look: Look | null) => void,
) {
  const shopping = 'shop' in mode;
  const m = new Modal(ui, shopping ? mode.shop.name : 'Wardrobe', shopping ? 'Clothing store · try anything on' : 'Change into something you own');
  m.root.classList.add('side');
  const base = state.save.look!;
  let pick: Look = { ...base };
  const owned = (o: string, hue: number) => state.save.wardrobe.includes(outfitKey(o, hue));
  const list = el(`<div></div>`);
  const footer = el(`<div class="actions"></div>`);
  const render = () => {
    list.innerHTML = '';
    if (shopping) list.appendChild(el(`<div class="wallet">Cash ${rupees(state.save.money)} · Bank ${rupees(state.save.bank)}${state.save.flags.pay_joint ? ` · Joint ${rupees(state.shared.joint)}` : ''}</div>`));
    // A mall brand sells only its own outfits (the server checks the same table).
    const brand = shopping && mode.shop.id.startsWith('mall_') ? mode.shop.id : null;
    const outfits = OUTFITS.filter((o) => o.gender === gender && (shopping || COLORWAYS.some((_, h) => owned(o.id, h))) && (!brand || mallSellsOutfit(brand, o.id)));
    for (const o of outfits) {
      const row = el(`<div class="row outfit ${pick.outfit === o.id ? 'on' : ''}"><span class="ic">👕</span><span class="nm"><b></b><small></small></span></div>`);
      row.querySelector('b')!.textContent = `${o.brand} · ${o.name}`;
      row.querySelector('small')!.textContent = shopping ? rupees(o.price) : `${COLORWAYS.filter((_, h) => owned(o.id, h)).length} colour(s)`;
      const chips = el(`<div class="chips"></div>`);
      COLORWAYS.forEach((c, h) => {
        if (!shopping && !owned(o.id, h)) return;
        const chip = el(`<button class="opt swatch ${pick.outfit === o.id && pick.hue === h ? 'on' : ''}" title="${c.name}"><i style="${c.swatch ? `background:${c.swatch}` : ''}"></i></button>`) as HTMLButtonElement;
        if (owned(o.id, h)) chip.classList.add('own');
        chip.onclick = () => {
          pick = { ...pick, outfit: o.id, hue: h };
          preview(pick);
          render();
        };
        chips.appendChild(chip);
      });
      row.appendChild(chips);
      list.appendChild(row);
    }
    footer.innerHTML = '';
    const o = OUTFIT_BY_ID[pick.outfit];
    const isOwned = owned(pick.outfit, pick.hue) || (o.starter && pick.hue === 0 && owned(pick.outfit, 0));
    const wearing = pick.outfit === base.outfit && pick.hue === base.hue;
    if (!isOwned && shopping) {
      const buy = el(`<button class="buy">Buy ${o.brand} ${o.name} · ${rupees(o.price)}</button>`) as HTMLButtonElement;
      buy.onclick = async () => {
        buy.disabled = true;
        const r = await state.act({ k: 'buy_outfit', shop: mode.shop.id, outfit: pick.outfit, hue: pick.hue });
        if (r.ok) await state.act({ k: 'look', look: pick }, true);
        buy.disabled = false;
        render();
      };
      footer.appendChild(buy);
    } else if (!wearing) {
      const wear = el(`<button class="buy">Wear this</button>`) as HTMLButtonElement;
      wear.onclick = async () => {
        const r = await state.act({ k: 'look', look: pick });
        if (r.ok) Object.assign(base, pick);
        render();
      };
      footer.appendChild(wear);
    } else footer.appendChild(el(`<span class="tip">You're wearing this.</span>`));
  };
  render();
  m.body.append(list, footer);
  const off = state.onChange(render);
  const prevClose = m.onClose;
  m.onClose = () => {
    off();
    preview(null);
    prevClose?.();
  };
  return m;
}

// ------------------------------------------------------------------ Character creator
export function openCreator(ui: HTMLElement, name: string, gender: Gender, start: Look, preview: (look: Look) => void, done: (look: Look) => Promise<boolean>) {
  let look = { ...start };
  const root = el(`<div class="creator"><div class="panel"><h2></h2><p class="tip">Make yourself. You can buy more clothes in the city later.</p><div class="sections"></div><button class="primary">Start my life in Mumbai</button></div><div class="turn"><button data-d="-1">⟲</button><button data-d="1">⟳</button></div></div>`);
  root.querySelector('h2')!.textContent = `Who is ${name}?`;
  const sections = root.querySelector<HTMLElement>('.sections')!;
  const section = (title: string, items: { label: string; html: string; on: boolean; pick: () => void }[]) => {
    const s = el(`<div class="sec"><small></small><div class="chips"></div></div>`);
    s.querySelector('small')!.textContent = title;
    const chips = s.querySelector<HTMLElement>('.chips')!;
    for (const it of items) {
      const b = el(`<button class="opt ${it.on ? 'on' : ''}" title="${it.label}">${it.html}</button>`) as HTMLButtonElement;
      b.onclick = () => {
        it.pick();
        preview(look);
        render();
      };
      chips.appendChild(b);
    }
    sections.appendChild(s);
  };
  const render = () => {
    sections.innerHTML = '';
    section('Face & hairstyle', FACES[gender].map((f, i) => ({ label: `Face ${i + 1}`, html: `${i + 1}`, on: look.face === f, pick: () => (look = { ...look, face: f }) })));
    section('Skin tone', SKIN_TONES.map((t, i) => ({
      label: t.name, html: `<i class="dotc" style="background:rgb(${t.rgb.map((v) => Math.min(255, Math.round(v * 196))).join(',')})"></i>`, on: look.skin === i, pick: () => (look = { ...look, skin: i }),
    })));
    section('Hair colour', HAIR_COLORS.map((h, i) => ({
      label: h.name, html: `<i class="dotc" style="background:rgb(${h.rgb.map((v) => Math.round(v * 120)).join(',')})"></i>`, on: look.hair === i, pick: () => (look = { ...look, hair: i }),
    })));
    section('Outfit', OUTFITS.filter((o) => o.gender === gender && o.starter).map((o) => ({ label: `${o.brand} ${o.name}`, html: o.name, on: look.outfit === o.id, pick: () => (look = { ...look, outfit: o.id, hue: 0 }) })));
  };
  render();
  const btn = root.querySelector<HTMLButtonElement>('.primary')!;
  btn.onclick = async () => {
    btn.disabled = true;
    if (await done(look)) root.remove();
    else btn.disabled = false;
  };
  ui.appendChild(root);
  return root;
}
