import {
  INDEX_NAME, INDEX_SYMBOL, OPTION_UNDERLYINGS, SECTOR_NAMES, STOCKS, STOCK_BY_SYMBOL, brokerage, expiriesFrom, formatClock, lotSize,
  marketOpen, optionPremium, strikesAround, toGameTime, type Candle, type OptionPos,
} from '@ml/shared';
import type { MarketClient } from '../game/MarketClient.ts';
import type { PlayerState } from '../game/PlayerState.ts';
import type { Phone } from './Phone.ts';
import './systems.css';

const rs = (n: number, d = 0) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const px = (n: number) => (Number.isFinite(n) ? n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
const pct = (f: number) => `${f >= 0 ? '+' : '−'}${Math.abs(f * 100).toFixed(2)}%`;
const cls = (f: number) => (f > 0.00001 ? 'up' : f < -0.00001 ? 'down' : '');
const nameOf = (sym: string) => (sym === INDEX_SYMBOL ? INDEX_NAME : STOCK_BY_SYMBOL[sym]?.name ?? sym);

export interface MarketAppContext {
  state: PlayerState;
  market: MarketClient;
  gameMinutes: () => number;
  partnerName: string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (html) e.innerHTML = html;
  return e;
}

function stopKeys(root: HTMLElement) {
  root.querySelectorAll('input, select').forEach((i) => i.addEventListener('keydown', (e) => e.stopPropagation()));
}

/** Market status line: open, or when it opens next. */
function statusText(gm: number) {
  if (marketOpen(gm)) return `Market open · closes 3:30 PM`;
  const t = toGameTime(gm);
  const weekend = t.weekday === 'Saturday' || t.weekday === 'Sunday';
  const before = !weekend && t.hour * 60 + t.minute < 9 * 60 + 15;
  return `Market closed · opens ${before ? 'today' : weekend || t.weekday === 'Friday' ? 'Monday' : 'tomorrow'} 9:15 AM`;
}

function sparkline(values: number[], w = 64, h = 22) {
  const c = el('canvas', 'spark');
  c.width = w * 2;
  c.height = h * 2;
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  if (values.length < 2) return c;
  const ctx = c.getContext('2d')!;
  const lo = Math.min(...values), hi = Math.max(...values);
  const span = hi - lo || 1;
  ctx.strokeStyle = values[values.length - 1] >= values[0] ? '#2ecc71' : '#ff6b6b';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = (i / (values.length - 1)) * c.width;
    const y = c.height - ((v - lo) / span) * (c.height - 6) - 3;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.stroke();
  return c;
}

function drawCandles(c: HTMLCanvasElement, candles: Candle[]) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = c.clientWidth || 280, h = c.clientHeight || 150;
  c.width = w * dpr;
  c.height = h * dpr;
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!candles.length) {
    ctx.fillStyle = '#7d8a99';
    ctx.font = '12px Inter, sans-serif';
    ctx.fillText('No trading history yet', 10, h / 2);
    return;
  }
  const lo = Math.min(...candles.map((k) => k.l)), hi = Math.max(...candles.map((k) => k.h));
  const pad = (hi - lo) * 0.08 || hi * 0.01;
  const y = (v: number) => h - 16 - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (h - 24);
  const cw = (w - 40) / candles.length;
  // Grid and labels
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.fillStyle = '#7d8a99';
  ctx.font = '10px Inter, sans-serif';
  for (let i = 0; i <= 3; i++) {
    const v = lo + ((hi - lo) * i) / 3;
    ctx.beginPath();
    ctx.moveTo(0, y(v));
    ctx.lineTo(w - 40, y(v));
    ctx.stroke();
    ctx.fillText(v >= 1000 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(1), w - 38, y(v) + 3);
  }
  candles.forEach((k, i) => {
    const x = i * cw + cw / 2;
    const up = k.c >= k.o;
    ctx.strokeStyle = ctx.fillStyle = up ? '#2ecc71' : '#ff6b6b';
    ctx.beginPath();
    ctx.moveTo(x, y(k.h));
    ctx.lineTo(x, y(k.l));
    ctx.stroke();
    const top = y(Math.max(k.o, k.c)), bot = y(Math.min(k.o, k.c));
    ctx.fillRect(x - Math.max(1, cw * 0.35), top, Math.max(2, cw * 0.7), Math.max(1, bot - top));
  });
}

type View = { tab: 'watch' | 'portfolio' | 'options' | 'news' } | { tab: 'stock'; symbol: string; back: 'watch' | 'portfolio' };

/** "Badhao": the stock trading app (MARKET.md). */
export function marketApp(ctx: MarketAppContext) {
  let view: View = { tab: 'watch' };
  let optUnderlying = INDEX_SYMBOL;
  let optExpiry = 0;
  let range: '1D' | '1W' | '1M' | 'ALL' = '1D';
  let search = '';

  return (body: HTMLElement, _phone: Phone) => {
    const s = ctx.state, m = ctx.market;
    body.classList.add('badhao');

    const render = (force = false) => {
      // Live ticks don't rebuild the screen while you're typing or have an order sheet open.
      if (!force && ((body.contains(document.activeElement) && document.activeElement !== body) || body.querySelector('.bd-sheet'))) return;
      const scroll = body.scrollTop;
      queueMicrotask(() => (body.scrollTop = scroll));
      body.innerHTML = '';
      const gm = ctx.gameMinutes();
      const head = el('div', 'bd-head');
      const ich = m.change(INDEX_SYMBOL);
      head.innerHTML = `<div><small>${INDEX_NAME}</small><b>${px(m.price(INDEX_SYMBOL))}</b><span class="${cls(ich)}">${pct(ich)}</span></div><em>${statusText(gm)}</em>`;
      body.appendChild(head);

      const tabs = el('div', 'bd-tabs');
      for (const [id, label] of [['watch', 'Stocks'], ['portfolio', 'Portfolio'], ['options', 'F&O'], ['news', 'News']] as const) {
        const b = el('button', view.tab === id || (view.tab === 'stock' && view.back === id) ? 'on' : '', label);
        b.onclick = () => {
          view = { tab: id };
          render(true);
        };
        tabs.appendChild(b);
      }
      body.appendChild(tabs);
      const content = el('div', 'bd-content');
      body.appendChild(content);
      const v = view;
      if (v.tab === 'watch') renderWatch(content);
      else if (v.tab === 'portfolio') renderPortfolio(content);
      else if (v.tab === 'options') renderOptions(content);
      else if (v.tab === 'news') renderNews(content);
      else if (v.tab === 'stock') renderStock(content, v.symbol);
      stopKeys(body);
    };

    const row = (sym: string, extra = '') => {
      const r = el('button', 'bd-row');
      const ch = m.change(sym);
      const halted = m.halted.includes(sym);
      r.innerHTML = `<span class="nm"><b>${sym === INDEX_SYMBOL ? 'NIFTY B40' : sym}</b><small></small></span><span class="sp"></span><span class="pr"><b>${px(m.price(sym))}</b><small class="${cls(ch)}">${halted ? 'HALTED' : pct(ch)}</small></span>`;
      r.querySelector('.nm small')!.textContent = extra || nameOf(sym);
      r.querySelector('.sp')!.appendChild(sparkline(m.spark.get(sym) ?? []));
      if (sym !== INDEX_SYMBOL) r.onclick = () => {
        view = { tab: 'stock', symbol: sym, back: view.tab === 'portfolio' ? 'portfolio' : 'watch' };
        render(true);
      };
      return r;
    };

    function renderWatch(c: HTMLElement) {
      const wl = s.save.portfolio.watchlist;
      c.appendChild(el('div', 'section', 'Watchlist'));
      for (const sym of wl) c.appendChild(row(sym));
      if (!wl.length) c.appendChild(el('p', 'tip', 'Star a stock to add it here.'));
      c.appendChild(el('div', 'section', 'All stocks'));
      const input = el('input', 'bd-search') as HTMLInputElement;
      input.placeholder = 'Search companies';
      input.value = search;
      const list = el('div');
      const fill = () => {
        list.innerHTML = '';
        const q = search.toLowerCase();
        for (const st of STOCKS) {
          if (q && !st.name.toLowerCase().includes(q) && !st.symbol.toLowerCase().includes(q) && !SECTOR_NAMES[st.sector].toLowerCase().includes(q)) continue;
          list.appendChild(row(st.symbol, `${st.name} · ${SECTOR_NAMES[st.sector]}`));
        }
      };
      input.oninput = () => {
        search = input.value;
        fill();
      };
      input.addEventListener('keydown', (e) => e.stopPropagation());
      c.append(input, list);
      fill();
    }

    function holdingsValue() {
      let invested = 0, current = 0;
      for (const [sym, h] of Object.entries(s.save.portfolio.holdings)) {
        invested += h.avg * h.qty;
        current += m.price(sym) * h.qty;
      }
      return { invested, current };
    }

    function optValue(o: OptionPos) {
      return optionPremium(o.type, o.underlying, m.price(o.underlying), o.strike, ctx.gameMinutes(), o.expiry);
    }

    function renderPortfolio(c: HTMLElement) {
      const p = s.save.portfolio;
      const { invested, current } = holdingsValue();
      let optCost = 0, optNow = 0;
      for (const o of p.options) {
        optCost += o.avg * o.lot * o.lots;
        optNow += optValue(o) * o.lot * o.lots;
      }
      const unreal = current - invested + optNow - optCost;
      const card = el('div', 'bd-summary');
      card.innerHTML = `<div><small>Current value</small><b>${rs(current + optNow)}</b></div>
        <div><small>Invested</small><b>${rs(invested + optCost)}</b></div>
        <div><small>Unrealised P&L</small><b class="${cls(unreal)}">${unreal >= 0 ? '+' : '−'}${rs(Math.abs(unreal))}</b></div>
        <div><small>Realised P&L</small><b class="${cls(p.realised)}">${p.realised >= 0 ? '+' : '−'}${rs(Math.abs(p.realised))}</b></div>
        <div class="full"><small>Bank balance (trading money)</small><b>${rs(s.save.bank)}</b></div>`;
      c.appendChild(card);

      c.appendChild(el('div', 'section', 'Holdings'));
      const hs = Object.entries(p.holdings);
      if (!hs.length) c.appendChild(el('p', 'tip', 'No shares yet. Pick a company in Stocks and buy a few.'));
      for (const [sym, h] of hs) {
        const now = m.price(sym) * h.qty, pl = now - h.avg * h.qty;
        const r = row(sym, `${h.qty} × avg ${px(h.avg)}`);
        r.querySelector('.pr small')!.className = cls(pl);
        r.querySelector('.pr small')!.textContent = `${pl >= 0 ? '+' : '−'}${rs(Math.abs(pl))}`;
        c.appendChild(r);
      }

      if (p.options.length) {
        c.appendChild(el('div', 'section', 'Options'));
        for (const o of p.options) {
          const now = optValue(o);
          const pl = (now - o.avg) * o.lot * o.lots;
          const r = el('div', 'bd-opt');
          r.innerHTML = `<span><b>${o.underlying === INDEX_SYMBOL ? 'NIFTY B40' : o.underlying} ${o.strike} ${o.type === 'call' ? 'CE' : 'PE'}</b><small>${o.lots} lot × ${o.lot} · Day ${o.expiry} expiry · avg ${px(o.avg)}</small></span>
            <span class="pr"><b>${px(now)}</b><small class="${cls(pl)}">${pl >= 0 ? '+' : '−'}${rs(Math.abs(pl))}</small></span>`;
          const sell = el('button', 'ghost', 'Sell');
          sell.onclick = async () => {
            sell.disabled = true;
            await s.act({ k: 'option', underlying: o.underlying, type: o.type, strike: o.strike, expiry: o.expiry, lots: o.lots, side: 'sell' });
          };
          r.appendChild(sell);
          c.appendChild(r);
        }
      }

      if (p.queued.length) {
        c.appendChild(el('div', 'section', 'Queued for the open'));
        p.queued.forEach((q, i) => {
          const r = el('div', 'bd-opt', `<span><b>${q.side === 'buy' ? 'BUY' : 'SELL'} ${q.qty} ${q.symbol}</b><small>Fills at 9:15 AM · from ${q.from}</small></span>`);
          const x = el('button', 'ghost', 'Cancel');
          x.onclick = () => s.act({ k: 'cancel_order', index: i });
          r.appendChild(x);
          c.appendChild(r);
        });
      }

      if (p.history.length) {
        c.appendChild(el('div', 'section', 'Order history'));
        for (const t of p.history.slice(0, 15)) {
          const r = el('div', 'txn', `<span><b></b><small>Day ${toGameTime(t.at).day}, ${formatClock(t.at)}${t.pnl != null ? ` · P&L ${t.pnl >= 0 ? '+' : '−'}${rs(Math.abs(t.pnl))}` : ''}</small></span><em class="${t.value < 0 ? 'neg' : 'pos'}">${t.value < 0 ? '−' : '+'}${rs(Math.abs(t.value))}</em>`);
          r.querySelector('b')!.textContent = t.text;
          c.appendChild(r);
        }
      }
    }

    function renderStock(c: HTMLElement, sym: string) {
      const def = STOCK_BY_SYMBOL[sym];
      const p = s.save.portfolio;
      const back = el('button', 'bd-back', '‹ Back');
      back.onclick = () => {
        view = { tab: (view as { back: 'watch' | 'portfolio' }).back };
        render(true);
      };
      c.appendChild(back);
      const price = m.price(sym), ch = m.change(sym);
      const watching = p.watchlist.includes(sym);
      const top = el('div', 'bd-stock');
      top.innerHTML = `<div><small>${sym} · ${SECTOR_NAMES[def.sector]}</small><h3></h3><b>${px(price)}</b> <span class="${cls(ch)}">${pct(ch)}</span>${m.halted.includes(sym) ? ' <em class="down">Halted</em>' : ''}</div>`;
      top.querySelector('h3')!.textContent = def.name;
      const star = el('button', 'bd-star' + (watching ? ' on' : ''), watching ? '★' : '☆');
      star.title = 'Watchlist';
      star.onclick = () => s.act({ k: 'watch', symbol: sym, on: !watching }, true);
      top.appendChild(star);
      c.appendChild(top);

      const ranges = el('div', 'bd-ranges');
      for (const r of ['1D', '1W', '1M', 'ALL'] as const) {
        const b = el('button', range === r ? 'on' : '', r);
        b.onclick = () => {
          range = r;
          render(true);
        };
        ranges.appendChild(b);
      }
      c.appendChild(ranges);
      const chart = el('canvas', 'bd-chart');
      c.appendChild(chart);
      m.candles(sym).then((h) => {
        if (!chart.isConnected) return;
        const gm = ctx.gameMinutes();
        let list: Candle[];
        if (range === '1D') list = h.hourly.filter((k) => k.t >= gm - 2 * 1440);
        else if (range === '1W') list = h.hourly.filter((k) => k.t >= gm - 7 * 1440);
        else if (range === '1M') list = h.daily.slice(-30);
        else list = h.daily;
        drawCandles(chart, list);
      });

      const held = p.holdings[sym];
      if (held) {
        const pl = (price - held.avg) * held.qty;
        c.appendChild(el('div', 'card', `<small>Your holding</small><h4>${held.qty} shares · avg ${px(held.avg)}</h4><p class="tip ${cls(pl)}">P&L ${pl >= 0 ? '+' : '−'}${rs(Math.abs(pl))}</p>`));
      }

      const t = el('div', 'card bd-ticket');
      t.innerHTML = `<h4>Trade</h4>
        <div class="field-row"><input type="number" min="1" step="1" value="1" class="qty" /><select class="from"><option value="bank">From bank</option><option value="joint">Joint account</option></select></div>
        <p class="tip est"></p>
        <div class="field-row"><button class="buy b">Buy</button><button class="ghost sl">Sell</button></div>`;
      const qty = t.querySelector<HTMLInputElement>('.qty')!;
      const from = t.querySelector<HTMLSelectElement>('.from')!;
      const est = t.querySelector<HTMLElement>('.est')!;
      const update = () => {
        const q = Math.max(0, Math.floor(Number(qty.value) || 0));
        const v = q * price;
        est.textContent = `≈ ${rs(v)} + fees ${rs(brokerage(v))} · Bank ${rs(s.save.bank)}${marketOpen(ctx.gameMinutes()) ? '' : ' · will fill at the open'}`;
      };
      qty.oninput = update;
      update();
      const go = async (side: 'buy' | 'sell', btn: HTMLButtonElement) => {
        const q = Math.floor(Number(qty.value) || 0);
        if (q <= 0) return;
        btn.disabled = true;
        await s.act({ k: 'trade', symbol: sym, side, qty: q, from: from.value as 'bank' | 'joint' });
        btn.disabled = false;
        (document.activeElement as HTMLElement | null)?.blur();
        render(true);
      };
      t.querySelector<HTMLButtonElement>('.b')!.onclick = (e) => go('buy', e.currentTarget as HTMLButtonElement);
      t.querySelector<HTMLButtonElement>('.sl')!.onclick = (e) => go('sell', e.currentTarget as HTMLButtonElement);
      c.appendChild(t);

      if (def.lot) {
        const o = el('button', 'ghost bd-wide', 'Options chain ›');
        o.onclick = () => {
          optUnderlying = sym;
          view = { tab: 'options' };
          render(true);
        };
        c.appendChild(o);
      }
      const related = m.news.filter((n) => n.text && (n.targets.includes(sym) || n.targets.includes(def.sector) || n.targets.includes('ALL'))).slice(0, 5);
      if (related.length) {
        c.appendChild(el('div', 'section', 'News'));
        for (const n of related) c.appendChild(newsRow(n.text, n.at));
      }
    }

    function newsRow(text: string, at: number) {
      const r = el('div', 'bd-news', `<b></b><small>Day ${toGameTime(at).day}, ${formatClock(at)}</small>`);
      r.querySelector('b')!.textContent = text;
      return r;
    }

    function renderOptions(c: HTMLElement) {
      const p = s.save.portfolio;
      if (!p.fno) {
        const card = el('div', 'card', `<small>Futures & Options</small><h4>Activate options trading</h4>
          <p class="tip">Buy calls if you think a price will rise and puts if you think it will fall. Most options expire worthless. Needs ₹25,000 in your bank account.</p>`);
        const b = el('button', 'buy', 'Activate F&O');
        b.onclick = () => s.act({ k: 'fno_activate' });
        card.appendChild(b);
        c.appendChild(card);
        return;
      }
      const gm = ctx.gameMinutes();
      const today = toGameTime(gm).day;
      const exps = expiriesFrom(today);
      if (!exps.includes(optExpiry)) optExpiry = exps[0];
      const bar = el('div', 'field-row');
      const und = el('select') as HTMLSelectElement;
      for (const u of OPTION_UNDERLYINGS) und.add(new Option(u === INDEX_SYMBOL ? 'NIFTY BOMBAY 40' : `${u} · ${STOCK_BY_SYMBOL[u].name}`, u, false, u === optUnderlying));
      und.onchange = () => {
        optUnderlying = und.value;
        render(true);
      };
      const ex = el('select') as HTMLSelectElement;
      for (const d of exps) ex.add(new Option(`Day ${d}${d === today ? ' (today)' : ''}`, String(d), false, d === optExpiry));
      ex.onchange = () => {
        optExpiry = Number(ex.value);
        render(true);
      };
      bar.append(und, ex);
      c.appendChild(bar);
      const spot = m.price(optUnderlying);
      const lot = lotSize(optUnderlying);
      c.appendChild(el('p', 'tip', `Spot ${px(spot)} · lot ${lot} · prices per unit${marketOpen(gm) ? '' : ' · market closed'}`));
      const table = el('div', 'bd-chain');
      table.innerHTML = `<div class="hd"><span>CALL</span><span>Strike</span><span>PUT</span></div>`;
      const strikes = strikesAround(spot, 8);
      const atm = strikes.reduce((a, b) => (Math.abs(b - spot) < Math.abs(a - spot) ? b : a), strikes[0]);
      for (const k of strikes) {
        const r = el('div', 'rw' + (k === atm ? ' atm' : ''));
        const ce = optionPremium('call', optUnderlying, spot, k, gm, optExpiry);
        const pe = optionPremium('put', optUnderlying, spot, k, gm, optExpiry);
        const cb = el('button', k < spot ? 'itm' : '', px(ce));
        const pb = el('button', k > spot ? 'itm' : '', px(pe));
        cb.onclick = () => ticket(c, 'call', k, ce);
        pb.onclick = () => ticket(c, 'put', k, pe);
        r.append(cb, el('span', 'k', String(k)), pb);
        table.appendChild(r);
      }
      c.appendChild(table);
    }

    function ticket(c: HTMLElement, type: 'call' | 'put', strike: number, prem: number) {
      c.querySelector('.bd-sheet')?.remove();
      const lot = lotSize(optUnderlying);
      const sh = el('div', 'card bd-sheet');
      sh.innerHTML = `<h4>Buy ${optUnderlying === INDEX_SYMBOL ? 'NIFTY B40' : optUnderlying} ${strike} ${type === 'call' ? 'CALL' : 'PUT'}</h4>
        <p class="tip">Premium ${px(prem)} × lot ${lot}. Expires Day ${optExpiry} at 3:30 PM: settles at its value if in the money, otherwise worthless.</p>
        <div class="field-row"><input type="number" min="1" max="50" value="1" class="lots" /><button class="buy">Buy</button><button class="ghost x">✕</button></div><p class="tip est"></p>`;
      const lots = sh.querySelector<HTMLInputElement>('.lots')!;
      const est = sh.querySelector<HTMLElement>('.est')!;
      const upd = () => (est.textContent = `Cost ≈ ${rs(prem * lot * Math.max(1, Number(lots.value) || 1) * 1.01 + 20)} · Bank ${rs(s.save.bank)}`);
      lots.oninput = upd;
      lots.addEventListener('keydown', (e) => e.stopPropagation());
      upd();
      sh.querySelector<HTMLButtonElement>('.x')!.onclick = () => {
        sh.remove();
        render(true);
      };
      sh.querySelector<HTMLButtonElement>('.buy')!.onclick = async (e) => {
        (e.currentTarget as HTMLButtonElement).disabled = true;
        const r = await s.act({ k: 'option', underlying: optUnderlying, type, strike, expiry: optExpiry, lots: Math.floor(Number(lots.value) || 1), side: 'buy' });
        (document.activeElement as HTMLElement | null)?.blur();
        if (r.ok) sh.remove();
        render(true);
      };
      c.prepend(sh);
    }

    function renderNews(c: HTMLElement) {
      const tips = (s.save.portfolio.tips ?? []).filter((t) => t.until > ctx.gameMinutes());
      if (tips.length) {
        c.appendChild(el('div', 'section', 'Tips from contacts'));
        for (const t of tips) {
          const r = newsRow(`${t.from === 'rohan' ? 'Rohan' : t.from === 'lucky' ? 'Lucky Rao' : t.from}: "${t.text}"`, t.at);
          r.classList.add('tip-row');
          c.appendChild(r);
        }
      }
      c.appendChild(el('div', 'section', 'Market news'));
      const items = m.news.filter((n) => n.text);
      if (!items.length) c.appendChild(el('p', 'tip', 'No headlines yet. News comes out during market hours.'));
      for (const n of items) c.appendChild(newsRow(n.text, n.at));
    }

    render(true);
    const offM = m.onChange(() => render());
    const offS = s.onChange(() => render());
    return () => {
      offM();
      offS();
    };
  };
}
