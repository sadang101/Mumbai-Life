import {
  CLOSE_MIN, INDEX_BASE, INDEX_NAME, INDEX_SYMBOL, OPEN_MIN, OPTION_UNDERLYINGS, POSITION_CAP, IMPACT_PER_RUPEE, QUEST_BY_ID, SECTOR_NAMES, STOCKS,
  STOCK_BY_SYMBOL, brokerage, expiriesFrom, isWeekday, lotSize, optionId, optionPremium, strikeStep,
  type ActionReq, type Candle, type ClientMsg, type MarketState, type NewsItem, type PlayerSave, type Portfolio, type Sector,
} from '@ml/shared';
import type { GameEvent } from './events.ts';
import type { ModuleHost, Result, ServerModule } from './modules.ts';

const fail = (msg: string): Result => ({ ok: false, msg });
const MAX_CATCHUP_DAYS = 30;
const HOURLY_KEEP = 30 * 7;
const SPREAD = 0.0005;
const OPTION_SPREAD = 0.01;
const FNO_MIN_BANK = 25_000;
/** Mean reversion per minute towards fair value (half-life ~10 trading days). */
const REVERT = Math.LN2 / (10 * (CLOSE_MIN - OPEN_MIN));

// ------------------------------------------------------------------ deterministic randomness
/** Hash of integers -> uniform [0, 1). The base path depends only on the seed and world time. */
function hashU(a: number, b: number, c: number) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h ^= h >>> 15;
  return ((h >>> 0) + 0.5) / 4294967296;
}

function gauss(a: number, b: number, c: number) {
  const u = hashU(a, b, c), v = hashU(a, b, c + 7919);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const SECTORS = Object.keys(SECTOR_NAMES) as Sector[];
const sectorIdx = (s: Sector) => SECTORS.indexOf(s);
const symIdx = new Map(STOCKS.map((s, i) => [s.symbol, i]));
const round2 = (n: number) => Math.round(n * 100) / 100;

// ------------------------------------------------------------------ news templates
interface NewsTemplate { text: string; targets: string[]; move: [number, number] }

const TEMPLATES: NewsTemplate[] = [
  { text: 'RBI cuts repo rate by 25 bps: banks rally', targets: ['BANK', 'REALTY'], move: [0.015, 0.035] },
  { text: 'RBI holds rates, warns on inflation', targets: ['BANK'], move: [-0.02, -0.008] },
  { text: 'Bad-loan worries return for state lenders', targets: ['SBB'], move: [-0.04, -0.015] },
  { text: 'Hdfk Bank posts record quarterly profit', targets: ['HDFK'], move: [0.02, 0.045] },
  { text: 'US tech spending slows; IT stocks under pressure', targets: ['IT'], move: [-0.03, -0.01] },
  { text: 'Infosis wins $2 billion deal from a European bank', targets: ['INFOSIS'], move: [0.025, 0.05] },
  { text: 'Rupee weakens past 85: exporters gain', targets: ['IT', 'PHARMA'], move: [0.008, 0.02] },
  { text: 'Crude oil jumps 6% on Gulf tensions', targets: ['ENERGY'], move: [0.01, 0.03] },
  { text: 'Crude oil slides; paint and airline stocks cheer', targets: ['ASIANP', 'AIRBHARAT'], move: [0.015, 0.035] },
  { text: 'Reliable Industries announces green energy giga-factory', targets: ['RELIABLE'], move: [0.02, 0.04] },
  { text: 'Adanni Power faces short-seller report', targets: ['ADANNIP'], move: [-0.09, -0.04] },
  { text: 'Tota Motors recalls 40,000 cars over brake fault', targets: ['TOTAMOT'], move: [-0.05, -0.02] },
  { text: 'Festive season car sales hit a record', targets: ['AUTO'], move: [0.012, 0.03] },
  { text: 'Maruti Suzooki cuts prices to fight competition', targets: ['MARUTI'], move: [-0.03, -0.01] },
  { text: 'Monsoon delayed: rural demand fears hit FMCG', targets: ['FMCG'], move: [-0.025, -0.008] },
  { text: 'Good monsoon forecast lifts consumer stocks', targets: ['FMCG', 'AUTO'], move: [0.01, 0.025] },
  { text: 'US regulator clears Sun Farma plant', targets: ['SUNFARMA'], move: [0.02, 0.05] },
  { text: 'Price controls on essential medicines widened', targets: ['PHARMA'], move: [-0.025, -0.01] },
  { text: 'Mumbai property registrations up 18%', targets: ['REALTY'], move: [0.015, 0.04] },
  { text: 'Stamp duty hike announced in Maharashtra', targets: ['REALTY'], move: [-0.04, -0.015] },
  { text: 'Zappy Eats turns profitable for the first time', targets: ['ZAPPY'], move: [0.04, 0.09] },
  { text: 'Delivery riders strike in Mumbai and Pune', targets: ['ZAPPY'], move: [-0.05, -0.02] },
  { text: 'Paytem gets a regulatory notice', targets: ['PAYTEM'], move: [-0.08, -0.03] },
  { text: 'Foreign investors pour ₹12,000 crore into Indian equities', targets: ['ALL'], move: [0.008, 0.02] },
  { text: 'Global sell-off: Asian markets tumble', targets: ['ALL'], move: [-0.025, -0.008] },
  { text: 'GDP growth beats estimates at 7.6%', targets: ['ALL'], move: [0.006, 0.015] },
  { text: 'Bombay Cola signs a cricket World Cup deal', targets: ['BOMCOLA'], move: [0.03, 0.06] },
  { text: 'Telecom tariffs to rise 15%', targets: ['BHARTEE'], move: [0.02, 0.04] },
  { text: 'Infrastructure push in the budget lifts Larsen & Turbine and cement', targets: ['LNTT', 'ULTRACEM'], move: [0.015, 0.035] },
  { text: 'Kesari Chai opens 40 new outlets', targets: ['KESARI'], move: [0.03, 0.07] },
  { text: 'Mehta Ventures raises funds at a sky-high valuation', targets: ['MEHTAV'], move: [0.02, 0.05] },
];

/** Headlines quest rewards can schedule with `reward.news`. */
const STORY_NEWS: Record<string, { text: string; parts: { targets: string[]; move: number }[]; span: number }> = {
  kesari_listing: { text: 'Kesari Chai Ltd lists at a premium after a viral campaign', parts: [{ targets: ['KESARI'], move: 0.45 }], span: 180 },
  mehta_collapse: { text: 'SEBI raids Mehta Ventures: founder Rohan Mehta under investigation', parts: [{ targets: ['MEHTAV'], move: -0.6 }], span: 240 },
  market_crash: {
    text: 'Black Thursday: markets crash on a global banking scare',
    parts: [{ targets: ['ALL'], move: -0.18 }, { targets: ['REALTY'], move: -0.17 }],
    span: 2 * (CLOSE_MIN - OPEN_MIN),
  },
  market_recovery: { text: 'Markets recover as banks stabilise', parts: [{ targets: ['ALL'], move: 0.1 }], span: 3 * (CLOSE_MIN - OPEN_MIN) },
};

// ------------------------------------------------------------------ state
export function normalizeMarket(m: Partial<MarketState> | undefined): MarketState {
  const prices: Record<string, number> = {};
  for (const s of STOCKS) prices[s.symbol] = s.basePrice;
  const base: MarketState = {
    seed: Math.floor(Math.random() * 1e9), day: 0, minute: 0, prices, fair: { ...prices }, impact: {}, open: { ...prices },
    prevClose: { ...prices }, hourly: {}, daily: {}, news: [], scheduled: [], halted: [], drift: [], nextNewsId: 1,
  };
  const out = { ...base, ...(m ?? {}) } as MarketState;
  // Stocks added after a save was written start at their base price.
  for (const s of STOCKS) {
    out.prices[s.symbol] ??= s.basePrice;
    out.fair[s.symbol] ??= s.basePrice;
    out.open[s.symbol] ??= out.prices[s.symbol];
    out.prevClose[s.symbol] ??= out.prices[s.symbol];
  }
  return out;
}

/** Index weights so the index starts at INDEX_BASE with base prices. */
const INDEX_DIVISOR = STOCKS.filter((s) => !s.story).reduce((a, s) => a + s.basePrice * s.shares, 0) / INDEX_BASE;

/**
 * Server-authoritative stock exchange (MARKET.md). Prices move each game minute in market hours;
 * both players see the same numbers because only the server simulates them.
 */
export class MarketModule implements ServerModule {
  state: MarketState;
  /** Prices last sent, to batch only changed symbols. */
  private sent: Record<string, number> = {};

  constructor(private host: ModuleHost, saved: MarketState | undefined) {
    this.state = normalizeMarket(saved);
    if (!this.state.minute) this.state.minute = Math.floor(host.gameMinutes());
    if (!this.state.day) this.state.day = Math.floor(host.gameMinutes() / 1440) + 1;
  }

  // ---------------------------------------------------------------- prices
  /** Quoted price including players' decaying price impact. */
  quote(symbol: string) {
    if (symbol === INDEX_SYMBOL) return this.index();
    const p = this.state.prices[symbol];
    if (p == null) return NaN;
    return round2(p * (1 + (this.state.impact[symbol] ?? 0)));
  }

  index() {
    let v = 0;
    for (const s of STOCKS) if (!s.story) v += this.state.prices[s.symbol] * (1 + (this.state.impact[s.symbol] ?? 0)) * s.shares;
    return round2(v / INDEX_DIVISOR);
  }

  private quotes() {
    const out: Record<string, number> = {};
    for (const s of STOCKS) out[s.symbol] = this.quote(s.symbol);
    out[INDEX_SYMBOL] = this.index();
    return out;
  }

  isOpen(gm = this.host.gameMinutes()) {
    const day = Math.floor(gm / 1440) + 1;
    const m = gm - (day - 1) * 1440;
    return isWeekday(day) && m >= OPEN_MIN && m < CLOSE_MIN;
  }

  tick(_dGame: number) {
    const now = Math.floor(this.host.gameMinutes());
    if (now <= this.state.minute) return;
    // Long gaps (dev time jumps) are capped so a restart can't spin for ages.
    const from = Math.max(this.state.minute + 1, now - MAX_CATCHUP_DAYS * 1440);
    const t0 = performance.now();
    let moved = false;
    for (let m = from; m <= now; m++) moved = this.stepMinute(m) || moved;
    this.state.minute = now;
    if (moved) this.broadcastPrices(now);
    const ms = performance.now() - t0;
    if (ms > 50) console.warn(`[market] catch-up took ${ms.toFixed(0)} ms`);
  }

  /** Advances one game minute. Returns true if prices moved. */
  stepMinute(m: number) {
    const st = this.state;
    const day = Math.floor(m / 1440) + 1;
    const mod = m - (day - 1) * 1440;
    if (day !== st.day) this.rollDay(day);
    if (!isWeekday(day)) return false;
    if (mod === OPEN_MIN) this.onOpen(m);
    if (mod === CLOSE_MIN) {
      this.onClose(day, m);
      return false;
    }
    if (mod < OPEN_MIN || mod >= CLOSE_MIN) return false;

    // Scheduled headlines (story news, tips) come out on time.
    for (let i = st.scheduled.length - 1; i >= 0; i--) {
      if (st.scheduled[i].at <= m) {
        const n = st.scheduled.splice(i, 1)[0];
        this.publish({ ...n, at: m });
      }
    }

    const seed = st.seed;
    const indexShock = gauss(seed, m, 1) * 0.0008;
    const sectorShock = SECTORS.map((_, i) => gauss(seed, m, 100 + i) * 0.0006);
    st.drift = st.drift.filter((d) => d.until > m);
    for (const s of STOCKS) {
      if (st.halted.includes(s.symbol)) continue;
      const p = st.prices[s.symbol];
      const idio = gauss(seed, m, 1000 + symIdx.get(s.symbol)!) * s.volatility * 0.001;
      let news = 0;
      for (const d of st.drift) if (d.target === s.symbol || d.target === s.sector || d.target === 'ALL') news += d.perMin;
      const revert = -REVERT * Math.log(p / st.fair[s.symbol]);
      let r = s.beta * indexShock + sectorShock[sectorIdx(s.sector)] + idio + news + revert;
      r = Math.max(-0.01, Math.min(0.01, r));
      let next = p * Math.exp(r);
      // Circuit limit: ±20% from the day's open halts the stock for the day.
      const open = st.open[s.symbol];
      if (Math.abs(next / open - 1) >= 0.2) {
        next = open * (next > open ? 1.2 : 0.8);
        st.halted.push(s.symbol);
        this.host.broadcast({ t: 'news', item: { id: st.nextNewsId++, at: m, text: `${s.name} hits the ${next > open ? 'upper' : 'lower'} circuit; trading halted for the day`, targets: [s.symbol], move: 0, span: 0 } });
      }
      // Floor at 5% of base no matter what.
      st.prices[s.symbol] = Math.max(s.basePrice * 0.05, round2(next));
      const imp = st.impact[s.symbol];
      if (imp) {
        const decayed = imp * Math.exp(-1 / 15);
        if (Math.abs(decayed) < 1e-5) delete st.impact[s.symbol];
        else st.impact[s.symbol] = decayed;
      }
    }
    this.recordCandles(m);
    return true;
  }

  private rollDay(day: number) {
    const st = this.state;
    st.day = day;
    st.halted = [];
    // Fair values wander slowly between 0.6× and 2× of base so prices never run away over 100 days.
    for (const s of STOCKS) {
      const f = st.fair[s.symbol] * Math.exp(0.0004 + gauss(st.seed, day, 5000 + symIdx.get(s.symbol)!) * 0.012);
      st.fair[s.symbol] = Math.max(s.basePrice * 0.6, Math.min(s.basePrice * 2, f));
    }
    if (isWeekday(day)) this.scheduleDailyNews(day);
  }

  private scheduleDailyNews(day: number) {
    const st = this.state;
    const n = 1 + Math.floor(hashU(st.seed, day, 9001) * 3);
    for (let i = 0; i < n; i++) {
      const tpl = TEMPLATES[Math.floor(hashU(st.seed, day, 9100 + i) * TEMPLATES.length)];
      const at = (day - 1) * 1440 + OPEN_MIN + 20 + Math.floor(hashU(st.seed, day, 9200 + i) * (CLOSE_MIN - OPEN_MIN - 60));
      const move = tpl.move[0] + (tpl.move[1] - tpl.move[0]) * hashU(st.seed, day, 9300 + i);
      st.scheduled.push({ id: st.nextNewsId++, at, text: tpl.text, targets: tpl.targets, move, span: 60 + Math.floor(hashU(st.seed, day, 9400 + i) * 120) });
    }
  }

  /** Puts a headline out: news feed, drift for its targets, a message to both players. */
  publish(n: NewsItem) {
    const st = this.state;
    st.news.unshift(n);
    if (st.news.length > 60) st.news.length = 60;
    if (n.move && n.span > 0) for (const t of n.targets) st.drift.push({ target: t, perMin: n.move / n.span, until: n.at + n.span });
    this.host.broadcast({ t: 'news', item: n });
  }

  private onOpen(m: number) {
    const st = this.state;
    for (const s of STOCKS) st.open[s.symbol] = st.prices[s.symbol];
    for (const id of Object.keys(this.host.players)) this.fillQueued(this.host.players[id], m);
    this.host.broadcast({ t: 'market_state', state: this.summary() });
  }

  private onClose(day: number, m: number) {
    const st = this.state;
    for (const s of STOCKS) st.prevClose[s.symbol] = st.prices[s.symbol];
    // Daily candles from the day's hourly candles.
    const dayStart = (day - 1) * 1440;
    for (const sym of [...STOCKS.map((s) => s.symbol), INDEX_SYMBOL]) {
      const hours = (st.hourly[sym] ?? []).filter((c) => c.t >= dayStart);
      if (!hours.length) continue;
      const d = { t: dayStart, o: hours[0].o, h: Math.max(...hours.map((c) => c.h)), l: Math.min(...hours.map((c) => c.l)), c: hours[hours.length - 1].c };
      (st.daily[sym] ??= []).push(d);
    }
    st.prevClose[INDEX_SYMBOL] = this.index();
    this.settleExpiries(day, m);
    this.host.broadcast({ t: 'market_state', state: this.summary() });
  }

  private recordCandles(m: number) {
    const st = this.state;
    const hourStart = Math.floor(m / 60) * 60;
    const put = (sym: string, p: number) => {
      const list = (st.hourly[sym] ??= []);
      const last = list[list.length - 1];
      if (last && last.t === hourStart) {
        last.h = Math.max(last.h, p);
        last.l = Math.min(last.l, p);
        last.c = p;
      } else {
        list.push({ t: hourStart, o: p, h: p, l: p, c: p });
        if (list.length > HOURLY_KEEP) list.splice(0, list.length - HOURLY_KEEP);
      }
    };
    for (const s of STOCKS) put(s.symbol, this.quote(s.symbol));
    put(INDEX_SYMBOL, this.index());
  }

  private broadcastPrices(at: number) {
    if (!this.host.onlineIds().length) return;
    const q = this.quotes();
    const changed: Record<string, number> = {};
    for (const [k, v] of Object.entries(q)) if (this.sent[k] !== v) changed[k] = this.sent[k] = v;
    if (Object.keys(changed).length) this.host.broadcast({ t: 'market', at, prices: changed });
  }

  summary() {
    const st = this.state;
    const prevClose = { ...st.prevClose };
    prevClose[INDEX_SYMBOL] ??= INDEX_BASE;
    const open = { ...st.open };
    return { prices: this.quotes(), open, prevClose, halted: [...st.halted], news: st.news.slice(0, 30) };
  }

  joined(id: string) {
    this.host.send(id, { t: 'market_state', state: this.summary() });
  }

  message(id: string, msg: ClientMsg) {
    if (msg.t !== 'market_history') return false;
    const sym = String(msg.symbol);
    if (sym !== INDEX_SYMBOL && !STOCK_BY_SYMBOL[sym]) return true;
    this.host.send(id, { t: 'market_history', symbol: sym, hourly: this.state.hourly[sym] ?? [], daily: this.state.daily[sym] ?? [] });
    return true;
  }

  // ---------------------------------------------------------------- story
  on(e: GameEvent) {
    if (e.k !== 'story') return;
    const q = QUEST_BY_ID[e.quest];
    if (!q || e.step < q.steps.length || !q.reward?.news) return;
    this.scheduleStory(q.reward.news);
  }

  /** Story headlines come out at the next market minute (now if open, else at the open). */
  scheduleStory(id: string) {
    const def = STORY_NEWS[id];
    if (!def) return console.warn('[market] unknown story news', id);
    const st = this.state;
    if (st.news.some((n) => n.story === id) || st.scheduled.some((n) => n.story === id)) return;
    let at = Math.floor(this.host.gameMinutes()) + 1;
    while (!this.isOpen(at)) at = Math.ceil((at + 1) / 15) * 15;
    def.parts.forEach((p, i) => st.scheduled.push({
      id: st.nextNewsId++, at, text: i === 0 ? def.text : '', targets: p.targets, move: p.move, span: def.span, story: i === 0 ? id : `${id}#${i}`,
    }));
  }

  /** Lets a contact leak the next headline to a player. Returns the tip text. */
  tipNext(pid: string, from: string) {
    const s = this.host.players[pid];
    const next = [...this.state.scheduled].filter((n) => n.text && n.move).sort((a, b) => a.at - b.at)[0];
    if (!s || !next) return null;
    const dir = next.move > 0 ? 'going up' : 'going down';
    const what = next.targets.map((t) => STOCK_BY_SYMBOL[t]?.name ?? SECTOR_NAMES[t as Sector] ?? 'the whole market').join(', ');
    const text = `${what} ${dir}. Trust me, before ${Math.floor((next.at % 1440) / 60)}:00.`;
    s.portfolio.tips ??= [];
    s.portfolio.tips.unshift({ at: Math.floor(this.host.gameMinutes()), from, text, targets: next.targets, until: next.at + 60 });
    if (s.portfolio.tips.length > 10) s.portfolio.tips.length = 10;
    this.host.dirty(pid);
    return text;
  }

  // ---------------------------------------------------------------- trading
  handle(s: PlayerSave, a: ActionReq): Result | undefined {
    switch (a.k) {
      case 'trade': return this.trade(s, a.symbol, a.side, Math.floor(a.qty), a.from === 'joint' ? 'joint' : 'bank');
      case 'option': return this.option(s, a);
      case 'watch': {
        const w = s.portfolio.watchlist;
        if (!STOCK_BY_SYMBOL[a.symbol] && a.symbol !== INDEX_SYMBOL) return fail('Unknown symbol');
        if (a.on && !w.includes(a.symbol)) w.push(a.symbol);
        if (!a.on) s.portfolio.watchlist = w.filter((x) => x !== a.symbol);
        return { ok: true };
      }
      case 'fno_activate':
        if (s.portfolio.fno) return { ok: true };
        if (s.bank < FNO_MIN_BANK) return fail(`F&O needs ₹${FNO_MIN_BANK.toLocaleString('en-IN')} in your bank account.`);
        s.portfolio.fno = true;
        return { ok: true, msg: 'Options trading activated. Options can expire worthless: only risk what you can lose.' };
      case 'cancel_order': {
        const q = s.portfolio.queued;
        if (a.index < 0 || a.index >= q.length) return fail('No such order');
        q.splice(a.index, 1);
        return { ok: true, msg: 'Order cancelled.' };
      }
    }
    return undefined;
  }

  private debit(s: PlayerSave, from: 'bank' | 'joint', amount: number, text: string) {
    if (from === 'joint') {
      const sh = this.host.shared();
      if (sh.joint < amount) return false;
      sh.joint -= amount;
      this.host.jointTxn(s.id, text, -amount);
      return true;
    }
    if (s.bank < amount) return false;
    s.bank -= amount;
    this.host.txn(s, text, -amount, 'bank');
    return true;
  }

  private credit(s: PlayerSave, to: 'bank' | 'joint', amount: number, text: string) {
    if (to === 'joint') {
      this.host.shared().joint += amount;
      this.host.jointTxn(s.id, text, amount);
    } else {
      s.bank += amount;
      this.host.txn(s, text, amount, 'bank');
    }
  }

  private record(p: Portfolio, text: string, value: number, pnl?: number) {
    p.history.unshift({ at: Math.floor(this.host.gameMinutes()), text, value: Math.round(value), pnl: pnl == null ? undefined : Math.round(pnl) });
    if (p.history.length > 50) p.history.length = 50;
  }

  trade(s: PlayerSave, symbol: string, side: 'buy' | 'sell', qty: number, from: 'bank' | 'joint'): Result {
    const def = STOCK_BY_SYMBOL[symbol];
    if (!def) return fail('Unknown stock');
    if (!(qty > 0) || qty > 1_000_000) return fail('Invalid quantity');
    const p = s.portfolio;
    if (!this.isOpen()) {
      if (side === 'sell' && (p.holdings[symbol]?.qty ?? 0) < qty) return fail("You don't hold that many shares.");
      if (p.queued.length >= 10) return fail('Too many queued orders.');
      p.queued.push({ symbol, side, qty, from, at: Math.floor(this.host.gameMinutes()) });
      return { ok: true, msg: `Market closed. Order queued for the open (9:15 AM, weekdays).` };
    }
    return this.fill(s, symbol, side, qty, from);
  }

  private fill(s: PlayerSave, symbol: string, side: 'buy' | 'sell', qty: number, from: 'bank' | 'joint'): Result {
    const def = STOCK_BY_SYMBOL[symbol];
    const st = this.state;
    if (st.halted.includes(symbol)) return fail(`${def.name} is halted for the day (circuit limit).`);
    const p = s.portfolio;
    const q = this.quote(symbol);
    const held = p.holdings[symbol] ?? { qty: 0, avg: 0 };
    let msg: string | undefined;
    if (side === 'buy') {
      // Liquidity cap: holdings in one stock can't exceed 5% of its daily traded value.
      const cap = Math.floor((POSITION_CAP * def.adv) / q) - held.qty;
      if (cap <= 0) return fail(`Position limit reached in ${def.name} (liquidity).`);
      if (qty > cap) {
        msg = `Only ${cap.toLocaleString('en-IN')} shares filled (liquidity limit).`;
        qty = cap;
      }
      const impact = qty * q * IMPACT_PER_RUPEE;
      const price = round2(q * (1 + SPREAD + impact / 2));
      const value = price * qty;
      const fee = brokerage(value);
      if (!this.debit(s, from, Math.round(value + fee), `Bought ${qty} ${symbol} @ ₹${price}`)) return fail('Not enough money in the account.');
      held.avg = (held.avg * held.qty + price * qty) / (held.qty + qty);
      held.qty += qty;
      p.holdings[symbol] = held;
      st.impact[symbol] = (st.impact[symbol] ?? 0) + impact;
      this.record(p, `Bought ${qty} ${def.name} @ ₹${price.toLocaleString('en-IN')}`, -(value + fee));
      this.host.emit({ k: 'market_trade', who: s.id, symbol, side, value, tip: this.tipFor(s, symbol) });
      return { ok: true, msg: msg ?? `Bought ${qty} ${def.name} at ₹${price.toLocaleString('en-IN')} (fees ₹${fee}).` };
    }
    if (held.qty < qty) return fail("You don't hold that many shares.");
    const impact = qty * q * IMPACT_PER_RUPEE;
    const price = round2(q * (1 - SPREAD - impact / 2));
    const value = price * qty;
    const fee = brokerage(value);
    const pnl = (price - held.avg) * qty - fee;
    this.credit(s, from, Math.round(value - fee), `Sold ${qty} ${symbol} @ ₹${price}`);
    held.qty -= qty;
    if (held.qty === 0) delete p.holdings[symbol];
    else p.holdings[symbol] = held;
    p.realised += Math.round(pnl);
    st.impact[symbol] = (st.impact[symbol] ?? 0) - impact;
    this.record(p, `Sold ${qty} ${def.name} @ ₹${price.toLocaleString('en-IN')}`, value - fee, pnl);
    this.host.emit({ k: 'market_trade', who: s.id, symbol, side, value, tip: this.tipFor(s, symbol) });
    return { ok: true, msg: `Sold ${qty} ${def.name} at ₹${price.toLocaleString('en-IN')}. P&L ${pnl >= 0 ? '+' : '−'}₹${Math.abs(Math.round(pnl)).toLocaleString('en-IN')}.` };
  }

  /** The contact whose live tip covers this symbol, if any (insider trading). */
  private tipFor(s: PlayerSave, symbol: string) {
    const now = this.host.gameMinutes();
    const sector = STOCK_BY_SYMBOL[symbol]?.sector;
    return s.portfolio.tips?.find((t) => t.until > now && (t.targets.includes(symbol) || (sector && t.targets.includes(sector)) || t.targets.includes('ALL')))?.from;
  }

  private fillQueued(s: PlayerSave, _m: number) {
    const q = s.portfolio.queued;
    if (!q.length) return;
    s.portfolio.queued = [];
    for (const o of q) {
      const r = this.fill(s, o.symbol, o.side, o.qty, o.from);
      this.host.notify(s.id, `Queued order: ${r.ok ? r.msg : `failed (${r.msg})`}`, r.ok ? 'money' : 'warn');
    }
    this.host.dirty(s.id);
  }

  private option(s: PlayerSave, a: Extract<ActionReq, { k: 'option' }>): Result {
    const p = s.portfolio;
    if (!p.fno) return fail('Activate options trading first.');
    if (!OPTION_UNDERLYINGS.includes(a.underlying)) return fail('No options on that.');
    if (a.type !== 'call' && a.type !== 'put') return fail('Bad option type');
    if (!this.isOpen()) return fail('Options trade only in market hours (9:15 AM–3:30 PM, weekdays).');
    const lots = Math.floor(a.lots);
    if (!(lots > 0) || lots > 50) return fail('Invalid lots');
    const gm = this.host.gameMinutes();
    const today = Math.floor(gm / 1440) + 1;
    const spot = this.quote(a.underlying);
    const lot = lotSize(a.underlying);
    const id = optionId(a.underlying, a.type, a.strike, a.expiry);
    const pos = p.options.find((o) => o.id === id);
    if (a.side === 'buy') {
      if (!expiriesFrom(today).includes(a.expiry)) return fail('That expiry is not available.');
      const step = strikeStep(spot);
      const k = a.strike;
      if (!(k > 0) || Math.abs(k / step - Math.round(k / step)) > 1e-6 || Math.abs(k - spot) > step * 15) return fail('Strike not listed.');
      const prem = round2(optionPremium(a.type, a.underlying, spot, k, gm, a.expiry) * (1 + OPTION_SPREAD));
      const value = prem * lot * lots;
      const fee = brokerage(0);
      if (!this.debit(s, 'bank', Math.round(value + fee), `Bought ${lots} lot ${a.underlying} ${k} ${a.type.toUpperCase()}`)) return fail('Not enough money in your bank account.');
      if (pos) {
        pos.avg = (pos.avg * pos.lots + prem * lots) / (pos.lots + lots);
        pos.lots += lots;
      } else p.options.push({ id, underlying: a.underlying, type: a.type, strike: k, expiry: a.expiry, lots, lot, avg: prem });
      this.record(p, `Bought ${lots}× ${a.underlying} ${k} ${a.type.toUpperCase()} (Day ${a.expiry}) @ ₹${prem}`, -(value + fee));
      this.host.emit({ k: 'market_trade', who: s.id, symbol: a.underlying, side: 'buy', value, tip: this.tipFor(s, a.underlying) });
      return { ok: true, msg: `Bought ${lots} lot${lots > 1 ? 's' : ''} at ₹${prem} (₹${Math.round(value).toLocaleString('en-IN')}).` };
    }
    if (!pos || pos.lots < lots) return fail("You don't hold that many lots.");
    const prem = round2(optionPremium(a.type, a.underlying, spot, pos.strike, gm, pos.expiry) * (1 - OPTION_SPREAD));
    const value = prem * pos.lot * lots;
    const fee = brokerage(0);
    const pnl = (prem - pos.avg) * pos.lot * lots - fee;
    this.credit(s, 'bank', Math.max(0, Math.round(value - fee)), `Sold ${lots} lot ${a.underlying} ${pos.strike} ${a.type.toUpperCase()}`);
    pos.lots -= lots;
    if (pos.lots === 0) p.options = p.options.filter((o) => o !== pos);
    p.realised += Math.round(pnl);
    this.record(p, `Sold ${lots}× ${a.underlying} ${pos.strike} ${a.type.toUpperCase()} @ ₹${prem}`, value - fee, pnl);
    this.host.emit({ k: 'market_trade', who: s.id, symbol: a.underlying, side: 'sell', value, tip: this.tipFor(s, a.underlying) });
    return { ok: true, msg: `Sold at ₹${prem}. P&L ${pnl >= 0 ? '+' : '−'}₹${Math.abs(Math.round(pnl)).toLocaleString('en-IN')}.` };
  }

  /** At 15:30 on expiry day, ITM options pay their intrinsic value; OTM ones expire worthless. */
  private settleExpiries(day: number, _m: number) {
    for (const s of Object.values(this.host.players)) {
      const p = s.portfolio;
      const due = p.options.filter((o) => o.expiry <= day);
      if (!due.length) continue;
      for (const o of due) {
        const spot = this.quote(o.underlying);
        const intrinsic = Math.max(0, o.type === 'call' ? spot - o.strike : o.strike - spot);
        const value = Math.round(intrinsic * o.lot * o.lots);
        const pnl = value - o.avg * o.lot * o.lots;
        const label = `${o.underlying} ${o.strike} ${o.type.toUpperCase()}`;
        if (value > 0) this.credit(s, 'bank', value, `Expiry settlement ${label}`);
        p.realised += Math.round(pnl);
        this.record(p, `${label} expired ${value > 0 ? 'in the money' : 'worthless'}`, value, pnl);
        this.host.notify(s.id, value > 0 ? `${label} expired in the money: +₹${value.toLocaleString('en-IN')}` : `${label} expired worthless.`, value > 0 ? 'money' : 'info');
      }
      p.options = p.options.filter((o) => o.expiry > day);
      this.host.dirty(s.id);
    }
  }

  /** Dev and test helper: name of the index. */
  static readonly INDEX = { symbol: INDEX_SYMBOL, name: INDEX_NAME };
}

export type { Candle };
