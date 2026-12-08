import { JOBS, JOB_BY_ID, QUESTS, fillText, formatClock, jobLevel, toGameTime } from '@ml/shared';
import type { PlayerState } from '../game/PlayerState.ts';
import type { Phone } from './Phone.ts';
import { jointCard } from './social.ts';

/** Cards other systems add to the Bank app (rendered after the joint account). */
export const bankExtras: (() => HTMLElement | null)[] = [];

const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

export interface AppsContext {
  state: PlayerState;
  me: string;
  meName: string;
  partnerId: string;
  partnerName: string;
  gameMinutes: () => number;
  nearAtm: () => boolean;
  delivery: { online: boolean; toggle: () => void; status: () => string };
  /** Starts/stops a shift job at its workplace (validated by distance in the game). */
  shift: (on: boolean) => void;
  shiftHint: () => string;
  /** Is the other player in the game right now? (Chapters for two wait for them.) */
  partnerOnline?: () => boolean;
}

/**
 * Chapters that are next in line but not open yet, with the reason in plain words. Without this the
 * Diary only said "nothing urgent", and a quiet stretch looked exactly like a broken game.
 */
function comingUp(ctx: AppsContext): { title: string; chapter: string; why: string }[] {
  const s = ctx.state.save;
  const t = toGameTime(ctx.gameMinutes());
  const hour12 = (h: number) => `${((h + 11) % 12) + 1} ${h % 24 < 12 ? 'AM' : 'PM'}`;
  const out: { title: string; chapter: string; why: string }[] = [];
  for (const q of QUESTS) {
    if (q.id.startsWith('dev_') || s.quests[q.id]) continue;
    if (!(q.who === 'each' || q.who === 'both' || q.who === ctx.me)) continue;
    const r = q.requires ?? {};
    // Only chapters whose earlier chapters are done: the rest are further away than "next".
    if (r.quests && !r.quests.every((id) => s.quests[id]?.done && !s.quests[id]?.skipped)) continue;
    if (r.any && !r.any.some((id) => s.quests[id]?.done)) continue;
    if (r.flag && !s.flags[r.flag]) continue;
    if (r.notFlag && s.flags[r.notFlag]) continue;
    const why: string[] = [];
    if (r.day && t.day < r.day) why.push(`from Day ${r.day}`);
    if (r.hour && (t.hour < r.hour[0] || t.hour >= r.hour[1])) why.push(`between ${hour12(r.hour[0])} and ${hour12(r.hour[1])}`);
    if (q.who === 'both' && !q.solo && ctx.partnerOnline && !ctx.partnerOnline()) why.push(`when ${ctx.partnerName} is online`);
    if (why.length) out.push({ title: q.title, chapter: q.chapter, why: why.join(', ') });
  }
  return out.slice(0, 6);
}

function el(html: string) {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLElement;
}

// ------------------------------------------------------------------ Bank
export function bankApp(ctx: AppsContext) {
  return (body: HTMLElement) => {
    const s = ctx.state;
    const render = () => {
      const save = s.save;
      body.innerHTML = '';
      body.appendChild(el(`<div class="bank-card"><small>Savings account</small><b>${rupees(save.bank)}</b><span>Cash in wallet: ${rupees(save.money)}</span></div>`));
      // Extra cards from other systems (Legal and black money: client/src/game/CrimeClient.ts). The Legal card goes first: when
      // someone is in jail, paying bail has to be the first thing in the Bank app.
      const extras = bankExtras.map((extra) => extra()).filter((c): c is HTMLElement => !!c);
      for (const card of extras) if (card.classList.contains('legal-card')) body.appendChild(card);
      body.appendChild(jointCard(s, ctx.partnerName));
      for (const card of extras) if (!card.classList.contains('legal-card')) body.appendChild(card);

      const send = el(`<div class="card"><h4>Send money (UPI)</h4>
        <div class="field-row"><select><option value="${ctx.partnerId}">${ctx.partnerName}</option>${ctx.me === 'sarang' && save.flags.aaji_sick ? '<option value="home">Aaji (Nashik)</option>' : '<option value="home">Family back home</option>'}</select>
        <input type="number" min="1" placeholder="Amount" /></div>
        <div class="field-row"><input type="text" maxlength="60" placeholder="Note (optional)" /><button class="buy">Send</button></div></div>`);
      const [sel] = send.querySelectorAll('select');
      const [amt, note] = send.querySelectorAll('input');
      send.querySelector<HTMLButtonElement>('button')!.onclick = async () => {
        const a = Number(amt.value);
        if (!(a > 0)) return;
        const r = await s.act({ k: 'send', to: sel.value, amount: a, note: note.value || undefined });
        if (r.ok) amt.value = note.value = '';
      };
      send.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (e) => e.stopPropagation()));
      body.appendChild(send);

      const atm = el(`<div class="card"><h4>ATM</h4><p class="tip">${ctx.nearAtm() ? 'You are at an ATM.' : 'Stand next to an ATM to deposit or withdraw cash.'}</p>
        <div class="field-row"><input type="number" min="100" step="100" placeholder="Amount" /><button class="ghost" data-op="withdraw">Withdraw</button><button class="ghost" data-op="deposit">Deposit</button></div></div>`);
      const atmAmt = atm.querySelector('input')!;
      atmAmt.addEventListener('keydown', (e) => e.stopPropagation());
      atm.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
        b.disabled = !ctx.nearAtm();
        b.onclick = () => s.act({ k: 'bank', op: b.dataset.op as 'deposit' | 'withdraw', amount: Number(atmAmt.value) });
      });
      body.appendChild(atm);

      const list = el(`<div class="card"><h4>Transactions</h4></div>`);
      if (!save.txns.length) list.appendChild(el('<p class="tip">No transactions yet.</p>'));
      for (const t of save.txns.slice(0, 25)) {
        const d = toGameTime(t.at);
        list.appendChild(el(`<div class="txn"><span><b></b><small>Day ${d.day}, ${formatClock(t.at)} · ${t.acct}</small></span><em class="${t.amount < 0 ? 'neg' : 'pos'}">${t.amount < 0 ? '−' : '+'}${rupees(Math.abs(t.amount))}</em></div>`));
        list.lastElementChild!.querySelector('b')!.textContent = t.text;
      }
      body.appendChild(list);
    };
    render();
    return s.onChange(() => {
      // Don't wipe inputs while typing
      if (!body.contains(document.activeElement)) render();
    });
  };
}

// ------------------------------------------------------------------ Jobs
export function jobsApp(ctx: AppsContext) {
  return (body: HTMLElement) => {
    const s = ctx.state;
    const render = () => {
      const save = s.save;
      body.innerHTML = '';
      const cur = save.job.id ? JOB_BY_ID[save.job.id] : null;
      if (cur) {
        const xp = save.job.xp[cur.id] ?? 0;
        const lv = jobLevel(cur, xp);
        const next = cur.levels[lv + 1];
        const card = el(`<div class="card job-current"><small>Current job</small><h4>${cur.icon} ${cur.name}</h4>
          <p class="tip">${cur.employer} · ${cur.levels[lv].title}${next ? ` · ${xp}/${next.xp} XP to ${next.title}` : ''}</p>
          <p class="tip">Today: ${save.job.tasksToday} tasks · ${rupees(save.job.earnedToday)} earned</p>
          <div class="actions"></div></div>`);
        const actions = card.querySelector('.actions')!;
        if (cur.id === 'delivery') {
          const b = el(`<button class="buy">${ctx.delivery.online ? 'Go offline' : 'Go online'}</button>`);
          b.onclick = () => { ctx.delivery.toggle(); render(); };
          actions.appendChild(b);
          actions.appendChild(el(`<p class="tip">${ctx.delivery.status()}</p>`));
        } else if (cur.hours) {
          const b = el(`<button class="buy">${save.job.onShift ? 'End shift' : 'Start shift'}</button>`);
          b.onclick = () => ctx.shift(!save.job.onShift);
          actions.appendChild(b);
          actions.appendChild(el(`<p class="tip">${ctx.shiftHint()}</p>`));
        } else if (cur.id === 'freelance_design') {
          actions.appendChild(el('<p class="tip">Open the Gigs app to find design work.</p>'));
        }
        const q = el('<button class="ghost">Quit job</button>');
        q.onclick = () => s.act({ k: 'quit_job' });
        actions.appendChild(q);
        body.appendChild(card);
      }
      body.appendChild(el('<h4 class="section">Openings</h4>'));
      for (const j of JOBS) {
        if (j.id === save.job.id) continue;
        const available = !j.locked && (!j.unlock || save.flags[j.unlock]);
        const hours = j.hours ? `${j.hours[0]}:00–${j.hours[1]}:00${j.days ? ' weekdays' : ''}` : 'Any time';
        const pay = j.payPerShift ? `${rupees(j.payPerShift)}/shift` : `from ${rupees(j.payPerTask)}/task`;
        const card = el(`<div class="card job ${available ? '' : 'locked'}"><h4>${j.icon} ${j.name}</h4><small>${j.employer}</small><p class="tip"></p><div class="meta">${hours} · ${pay}</div></div>`);
        card.querySelector('p')!.textContent = j.locked ?? (available ? j.desc : 'Not available yet: keep playing the story.');
        if (available) {
          const b = el('<button class="buy">Take job</button>');
          b.onclick = () => s.act({ k: 'take_job', job: j.id });
          card.appendChild(b);
        }
        body.appendChild(card);
      }
    };
    render();
    return s.onChange(render);
  };
}

// ------------------------------------------------------------------ Diary
export function diaryApp(ctx: AppsContext) {
  return (body: HTMLElement) => {
    const s = ctx.state;
    const render = () => {
      body.innerHTML = '';
      const active = s.activeQuests();
      body.appendChild(el('<h4 class="section">Now</h4>'));
      if (!active.length) body.appendChild(el('<p class="tip">Nothing urgent. Live a little: work, eat, explore.</p>'));
      for (const a of active) {
        const card = el(`<div class="card quest"><small></small><h4></h4><p class="tip"></p><div class="objective"></div></div>`);
        card.querySelector('small')!.textContent = `${a.q.chapter}${a.q.side ? ' · side' : ''}`;
        card.querySelector('h4')!.textContent = a.q.title;
        card.querySelector('p')!.textContent = a.q.summary;
        const step = a.step as { text: string; tasks?: number };
        card.querySelector('.objective')!.textContent = `▸ ${fillText(step.text, ctx.meName, ctx.partnerName)}${step.tasks ? ` (${a.count}/${step.tasks})` : ''}`;
        body.appendChild(card);
      }
      const next = comingUp(ctx);
      if (next.length) {
        body.appendChild(el('<h4 class="section">Coming up</h4>'));
        for (const n of next) {
          const row = el('<div class="card quest soon"><small></small><h4></h4><p class="tip"></p></div>');
          row.querySelector('small')!.textContent = n.chapter;
          row.querySelector('h4')!.textContent = n.title;
          row.querySelector('p')!.textContent = `Opens ${n.why}.`;
          body.appendChild(row);
        }
      }
      const done = QUESTS.filter((q) => s.save.quests[q.id]?.done);
      if (done.length) {
        body.appendChild(el('<h4 class="section">Your story so far</h4>'));
        for (const q of done.slice().reverse()) {
          const row = el('<div class="txn"><span><b></b><small></small></span><em class="pos">✓</em></div>');
          row.querySelector('b')!.textContent = q.title;
          row.querySelector('small')!.textContent = q.chapter;
          body.appendChild(row);
        }
      }
      const t = toGameTime(ctx.gameMinutes());
      body.appendChild(el(`<p class="tip">Day ${t.day} in Mumbai. Rent ${s.save.rentDueDay ? `due on Day ${s.save.rentDueDay}` : 'not set up yet'}.</p>`));
    };
    render();
    return s.onChange(render);
  };
}

// ------------------------------------------------------------------ Gigs (design mini-game)
const CLIENTS = ['Sai Tailors', 'Bombay Bakery', 'Shree Ganesh Stores', 'Irani Café Merwan', 'Laxmi Jewellers', 'Mahim Fish Market', 'Zappy Gym', 'Dadar Florists', 'Royal Mobile Shoppe', 'Kesari Chai', 'Matunga Music Classes', 'Pinto\'s Garage'];
const THINGS = ['poster', 'logo', 'menu card', 'Diwali offer banner', 'Instagram post', 'visiting card'];
const MOODS = [
  { id: 'traditional', label: 'Traditional', palettes: ['#9d0208,#ffba08,#f8f1e5', '#7b2cbf,#e0aaff,#fff1e6'] },
  { id: 'modern', label: 'Modern', palettes: ['#0b132b,#3a86ff,#ffffff', '#111111,#06d6a0,#f1f1f1'] },
  { id: 'playful', label: 'Playful', palettes: ['#ff006e,#fb5607,#ffbe0b', '#06d6a0,#ffd166,#ef476f'] },
  { id: 'premium', label: 'Premium', palettes: ['#1b1b1b,#c9a227,#f5f0e1', '#14213d,#e5e5e5,#fca311'] },
];
const FONTS = [
  { id: 'traditional', name: 'Devanagari Serif', css: 'Georgia, serif' },
  { id: 'modern', name: 'Clean Sans', css: 'Inter, Arial, sans-serif' },
  { id: 'playful', name: 'Bubble', css: '"Comic Sans MS", "Trebuchet MS", sans-serif' },
  { id: 'premium', name: 'Elegant', css: '"Times New Roman", serif' },
];
const LAYOUTS = [
  { id: 'centered', label: 'Centred' },
  { id: 'bold', label: 'Big headline' },
  { id: 'grid', label: 'Product grid' },
];

export function gigsApp(ctx: AppsContext) {
  return (body: HTMLElement) => {
    const s = ctx.state;
    if (s.save.job.id !== 'freelance_design') {
      body.innerHTML = '<p class="tip">Take the Freelance designer job (Jobs app) to see design gigs here.</p>';
      return;
    }
    const seed = Math.floor(ctx.gameMinutes() / 180) + s.save.job.tasksToday * 17;
    const r = (n: number, k: number) => Math.abs(Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % n | 0;
    const client = CLIENTS[r(CLIENTS.length, 1)];
    const thing = THINGS[r(THINGS.length, 2)];
    const mood = MOODS[r(MOODS.length, 3)];
    const layout = LAYOUTS[r(LAYOUTS.length, 4)];
    const pick = { palette: -1, font: -1, layout: -1 };
    const allPalettes = MOODS.flatMap((m) => m.palettes.map((p) => ({ mood: m.id, p })));
    // Show 4 palettes including one matching
    const palettes = [allPalettes[r(8, 5)], allPalettes[r(8, 6)], allPalettes[r(8, 7)], { mood: mood.id, p: mood.palettes[r(2, 8)] }]
      .sort((a, b) => (a.p < b.p ? -1 : 1));

    body.innerHTML = `
      <div class="card brief"><small>New brief · pays ~${rupees(700)}</small><h4>${client} needs a ${thing}</h4>
        <p class="tip">"We want it to feel <b>${mood.label.toLowerCase()}</b>. ${layout.id === 'grid' ? 'Show our products.' : layout.id === 'bold' ? 'Make the name BIG.' : 'Keep it simple and balanced.'}"</p></div>
      <div class="design-preview"><div class="poster"><b>${client}</b><span>${thing}</span></div></div>
      <h4 class="section">Colours</h4><div class="chips pal"></div>
      <h4 class="section">Font</h4><div class="chips font"></div>
      <h4 class="section">Layout</h4><div class="chips lay"></div>
      <button class="buy submit" disabled>Send to client</button>`;
    const poster = body.querySelector<HTMLElement>('.poster')!;
    const submit = body.querySelector<HTMLButtonElement>('.submit')!;
    const update = () => {
      const pal = pick.palette >= 0 ? palettes[pick.palette].p.split(',') : ['#ddd', '#999', '#fff'];
      poster.style.background = `linear-gradient(135deg, ${pal[0]}, ${pal[1]})`;
      poster.style.color = pal[2];
      poster.style.fontFamily = pick.font >= 0 ? FONTS[pick.font].css : '';
      poster.className = `poster ${pick.layout >= 0 ? LAYOUTS[pick.layout].id : ''}`;
      submit.disabled = pick.palette < 0 || pick.font < 0 || pick.layout < 0;
    };
    const chips = (sel: string, items: { label: string; style?: string }[], key: keyof typeof pick) => {
      const wrap = body.querySelector(sel)!;
      items.forEach((it, i) => {
        const b = document.createElement('button');
        b.className = 'opt';
        b.textContent = it.label;
        if (it.style) b.setAttribute('style', it.style);
        b.onclick = () => {
          pick[key] = i;
          wrap.querySelectorAll('.opt').forEach((c, k) => c.classList.toggle('on', k === i));
          update();
        };
        wrap.appendChild(b);
      });
    };
    chips('.pal', palettes.map((p) => ({ label: ' ', style: `background:linear-gradient(90deg,${p.p});min-width:52px` })), 'palette');
    chips('.font', FONTS.map((f) => ({ label: f.name, style: `font-family:${f.css}` })), 'font');
    chips('.lay', LAYOUTS.map((l) => ({ label: l.label })), 'layout');
    update();
    submit.onclick = async () => {
      submit.disabled = true;
      let q = 0;
      if (palettes[pick.palette].mood === mood.id) q += 0.4;
      if (FONTS[pick.font].id === mood.id) q += 0.3;
      if (LAYOUTS[pick.layout].id === layout.id) q += 0.3;
      const verdict = q >= 0.9 ? 'Client: "Perfect! Exactly what we wanted."' : q >= 0.6 ? 'Client: "Nice. A few changes, but we\'ll take it."' : 'Client: "Hmm... not really our style. Here\'s something for your time."';
      const res = await s.act({ k: 'task', job: 'freelance_design', quality: q });
      body.innerHTML = `<div class="card"><h4>${res.ok ? 'Delivered!' : 'Not sent'}</h4><p class="tip">${res.ok ? verdict : res.msg ?? ''}</p></div>`;
      const again = document.createElement('button');
      again.className = 'ghost';
      again.textContent = 'Find another gig';
      again.onclick = () => gigsApp(ctx)(body);
      body.appendChild(again);
    };
  };
}

export function registerApps(phone: Phone, ctx: AppsContext) {
  phone.register('bank', bankApp(ctx));
  phone.register('jobs', jobsApp(ctx));
  phone.register('diary', diaryApp(ctx));
  phone.register('gigs', gigsApp(ctx));
}
