import { INDEX_BASE, INDEX_SYMBOL, type Candle, type NewsItem } from '@ml/shared';
import type { Connection } from '../net/Connection.ts';

type Listener = () => void;

/** The client's read-only view of the exchange: prices, news and candles come from the server. */
export class MarketClient {
  prices: Record<string, number> = {};
  prevClose: Record<string, number> = {};
  open: Record<string, number> = {};
  halted: string[] = [];
  news: NewsItem[] = [];
  /** Prices seen this session, for watchlist sparklines. */
  spark = new Map<string, number[]>();
  private history = new Map<string, { hourly: Candle[]; daily: Candle[]; at: number }>();
  private waiting = new Map<string, ((h: { hourly: Candle[]; daily: Candle[] }) => void)[]>();
  private listeners = new Set<Listener>();
  onNews?: (n: NewsItem) => void;

  constructor(private conn: Connection) {
    conn.on('market_state', (m) => {
      Object.assign(this.prices, m.state.prices);
      this.prevClose = m.state.prevClose;
      this.open = m.state.open;
      this.halted = m.state.halted;
      this.news = m.state.news;
      for (const [k, v] of Object.entries(m.state.prices)) this.pushSpark(k, v);
      this.history.clear();
      this.emit();
    });
    conn.on('market', (m) => {
      Object.assign(this.prices, m.prices);
      for (const [k, v] of Object.entries(m.prices)) this.pushSpark(k, v);
      this.emit();
    });
    conn.on('news', (m) => {
      if (!m.item.text) return;
      this.news.unshift(m.item);
      if (this.news.length > 60) this.news.length = 60;
      if (m.item.move === 0 && m.item.targets.length === 1) this.halted.push(m.item.targets[0]);
      this.onNews?.(m.item);
      this.emit();
    });
    conn.on('market_history', (m) => {
      const h = { hourly: m.hourly, daily: m.daily, at: performance.now() };
      this.history.set(m.symbol, h);
      for (const cb of this.waiting.get(m.symbol) ?? []) cb(h);
      this.waiting.delete(m.symbol);
    });
  }

  private pushSpark(sym: string, v: number) {
    let a = this.spark.get(sym);
    if (!a) this.spark.set(sym, (a = []));
    if (a[a.length - 1] !== v) a.push(v);
    if (a.length > 90) a.shift();
  }

  onChange(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  price(sym: string) {
    return this.prices[sym] ?? NaN;
  }

  /** Change since the previous close, as a fraction. */
  change(sym: string) {
    const prev = this.prevClose[sym] ?? (sym === INDEX_SYMBOL ? INDEX_BASE : undefined);
    const p = this.prices[sym];
    return prev && p ? p / prev - 1 : 0;
  }

  /** Candles for a symbol (cached for 20 s). */
  candles(sym: string): Promise<{ hourly: Candle[]; daily: Candle[] }> {
    const h = this.history.get(sym);
    if (h && performance.now() - h.at < 20_000) return Promise.resolve(h);
    return new Promise((resolve) => {
      const list = this.waiting.get(sym) ?? [];
      list.push(resolve);
      this.waiting.set(sym, list);
      if (list.length === 1) this.conn.send({ t: 'market_history', symbol: sym });
      setTimeout(() => resolve(this.history.get(sym) ?? { hourly: [], daily: [] }), 4000);
    });
  }
}
