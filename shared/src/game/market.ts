/**
 * Stock market data and pure rules shared by server and client (see docs/design/MARKET.md).
 * Prices are simulated on the server; the client only renders them.
 */

export type Sector = 'BANK' | 'IT' | 'ENERGY' | 'AUTO' | 'FMCG' | 'PHARMA' | 'REALTY' | 'OTHER';

export interface StockDef {
  symbol: string;
  name: string;
  sector: Sector;
  basePrice: number;
  /** Relative idiosyncratic volatility (1 = average). */
  volatility: number;
  /** Sensitivity to the index. */
  beta: number;
  /** Shares in the index weighting (crores of shares, rough). */
  shares: number;
  /** Options lot size; stocks without one have no options. */
  lot?: number;
  /** Simulated average daily traded value in rupees (liquidity for the position cap). */
  adv: number;
  story?: boolean;
}

export const SECTOR_NAMES: Record<Sector, string> = {
  BANK: 'Banks', IT: 'IT', ENERGY: 'Energy', AUTO: 'Auto', FMCG: 'FMCG', PHARMA: 'Pharma', REALTY: 'Realty', OTHER: 'Others',
};

const cr = 1e7;

export const STOCKS: StockDef[] = [
  // Banks
  { symbol: 'HDFK', name: 'Hdfk Bank', sector: 'BANK', basePrice: 1640, volatility: 0.8, beta: 1.0, shares: 760, lot: 50, adv: 2500 * cr },
  { symbol: 'ICICHI', name: 'Icichi Bank', sector: 'BANK', basePrice: 1180, volatility: 0.9, beta: 1.1, shares: 700, lot: 100, adv: 2000 * cr },
  { symbol: 'KOTAKM', name: 'Kotak Mahindar Bank', sector: 'BANK', basePrice: 1790, volatility: 0.9, beta: 0.9, shares: 200, adv: 900 * cr },
  { symbol: 'SBB', name: 'State Bank of Bharat', sector: 'BANK', basePrice: 810, volatility: 1.1, beta: 1.2, shares: 890, lot: 150, adv: 2200 * cr },
  { symbol: 'AXISS', name: 'Axiss Bank', sector: 'BANK', basePrice: 1120, volatility: 1.1, beta: 1.2, shares: 300, adv: 1100 * cr },
  // IT
  { symbol: 'INFOSIS', name: 'Infosis', sector: 'IT', basePrice: 1850, volatility: 0.9, beta: 0.8, shares: 415, lot: 50, adv: 1800 * cr },
  { symbol: 'TCZ', name: 'Tata Consultancy Zervices', sector: 'IT', basePrice: 4100, volatility: 0.7, beta: 0.7, shares: 360, lot: 25, adv: 1500 * cr },
  { symbol: 'WIPROW', name: 'Wiprow', sector: 'IT', basePrice: 540, volatility: 1.0, beta: 0.8, shares: 520, adv: 600 * cr },
  { symbol: 'HCLTEK', name: 'HCL Technoligies', sector: 'IT', basePrice: 1720, volatility: 0.9, beta: 0.8, shares: 270, adv: 700 * cr },
  // Energy
  { symbol: 'RELIABLE', name: 'Reliable Industries', sector: 'ENERGY', basePrice: 2950, volatility: 0.8, beta: 1.0, shares: 676, lot: 50, adv: 3000 * cr },
  { symbol: 'ONGK', name: 'Ongk', sector: 'ENERGY', basePrice: 270, volatility: 1.2, beta: 1.0, shares: 1258, adv: 700 * cr },
  { symbol: 'ADANNIP', name: 'Adanni Power', sector: 'ENERGY', basePrice: 640, volatility: 2.0, beta: 1.4, shares: 385, lot: 400, adv: 900 * cr },
  { symbol: 'TATAPWR', name: 'Tota Power', sector: 'ENERGY', basePrice: 420, volatility: 1.3, beta: 1.2, shares: 320, adv: 500 * cr },
  // Auto
  { symbol: 'TOTAMOT', name: 'Tota Motors', sector: 'AUTO', basePrice: 980, volatility: 1.4, beta: 1.3, shares: 368, lot: 200, adv: 1800 * cr },
  { symbol: 'MARUTI', name: 'Maruti Suzooki', sector: 'AUTO', basePrice: 12400, volatility: 0.8, beta: 0.9, shares: 31, adv: 800 * cr },
  { symbol: 'MAHMAH', name: 'Mahindra & Mahendra', sector: 'AUTO', basePrice: 2800, volatility: 1.1, beta: 1.1, shares: 124, lot: 75, adv: 1100 * cr },
  { symbol: 'BAJAAJ', name: 'Bajaaj Auto', sector: 'AUTO', basePrice: 9800, volatility: 0.9, beta: 0.9, shares: 28, adv: 500 * cr },
  // FMCG
  { symbol: 'HUL', name: 'Hindustan Unilevel', sector: 'FMCG', basePrice: 2450, volatility: 0.6, beta: 0.6, shares: 235, adv: 700 * cr },
  { symbol: 'ITCC', name: 'ITC Classic', sector: 'FMCG', basePrice: 470, volatility: 0.7, beta: 0.6, shares: 1250, lot: 400, adv: 1200 * cr },
  { symbol: 'NESTLAY', name: 'Nestlay Bharat', sector: 'FMCG', basePrice: 2350, volatility: 0.6, beta: 0.5, shares: 96, adv: 300 * cr },
  { symbol: 'BRITANYA', name: 'Britanya Biscuits', sector: 'FMCG', basePrice: 5200, volatility: 0.7, beta: 0.6, shares: 24, adv: 250 * cr },
  // Pharma
  { symbol: 'SUNFARMA', name: 'Sun Farma', sector: 'PHARMA', basePrice: 1750, volatility: 0.9, beta: 0.6, shares: 240, adv: 600 * cr },
  { symbol: 'CIPLAP', name: 'Cipla Plus', sector: 'PHARMA', basePrice: 1480, volatility: 0.9, beta: 0.6, shares: 80, adv: 400 * cr },
  { symbol: 'DRREDDI', name: "Dr Reddi's Labs", sector: 'PHARMA', basePrice: 1280, volatility: 1.0, beta: 0.6, shares: 83, adv: 350 * cr },
  // Realty
  { symbol: 'DLFH', name: 'DLF Homes', sector: 'REALTY', basePrice: 820, volatility: 1.6, beta: 1.4, shares: 247, lot: 300, adv: 700 * cr },
  { symbol: 'GODREJP', name: 'Godrej Propertees', sector: 'REALTY', basePrice: 2600, volatility: 1.6, beta: 1.4, shares: 28, adv: 300 * cr },
  { symbol: 'LODHA', name: 'Lodha Skyline', sector: 'REALTY', basePrice: 1250, volatility: 1.7, beta: 1.4, shares: 100, adv: 250 * cr },
  { symbol: 'OBEROI', name: 'Oberoi Realtee', sector: 'REALTY', basePrice: 1850, volatility: 1.5, beta: 1.3, shares: 36, adv: 150 * cr },
  // Others
  { symbol: 'ZEEBEE', name: 'Zee Bee Entertainment', sector: 'OTHER', basePrice: 145, volatility: 2.0, beta: 1.2, shares: 96, adv: 200 * cr },
  { symbol: 'PAYTEM', name: 'Paytem', sector: 'OTHER', basePrice: 680, volatility: 2.2, beta: 1.3, shares: 63, adv: 400 * cr },
  { symbol: 'ZAPPY', name: 'Zappy Eats', sector: 'OTHER', basePrice: 240, volatility: 2.0, beta: 1.3, shares: 880, lot: 1500, adv: 900 * cr },
  { symbol: 'BOMCOLA', name: 'Bombay Cola', sector: 'OTHER', basePrice: 360, volatility: 1.3, beta: 0.8, shares: 60, adv: 80 * cr },
  { symbol: 'AIRBHARAT', name: 'Air Bharat Aviation', sector: 'OTHER', basePrice: 4300, volatility: 1.4, beta: 1.1, shares: 38, adv: 300 * cr },
  { symbol: 'ULTRACEM', name: 'UltraSeement', sector: 'OTHER', basePrice: 10800, volatility: 0.8, beta: 0.9, shares: 29, adv: 300 * cr },
  { symbol: 'TITANN', name: 'Titann Watches', sector: 'OTHER', basePrice: 3400, volatility: 1.0, beta: 0.9, shares: 89, adv: 450 * cr },
  { symbol: 'ASIANP', name: 'Asian Paintz', sector: 'OTHER', basePrice: 2850, volatility: 0.8, beta: 0.8, shares: 96, adv: 350 * cr },
  { symbol: 'LNTT', name: 'Larsen & Turbine', sector: 'OTHER', basePrice: 3500, volatility: 0.9, beta: 1.1, shares: 137, adv: 900 * cr },
  { symbol: 'BHARTEE', name: 'Bhartee Airtel', sector: 'OTHER', basePrice: 1550, volatility: 0.8, beta: 0.8, shares: 600, adv: 1000 * cr },
  // Story companies
  { symbol: 'KESARI', name: 'Kesari Chai Ltd', sector: 'FMCG', basePrice: 120, volatility: 1.8, beta: 0.7, shares: 12, adv: 15 * cr, story: true },
  { symbol: 'MEHTAV', name: 'Mehta Ventures', sector: 'OTHER', basePrice: 410, volatility: 1.8, beta: 1.2, shares: 22, adv: 40 * cr, story: true },
];

export const STOCK_BY_SYMBOL: Record<string, StockDef> = Object.fromEntries(STOCKS.map((s) => [s.symbol, s]));

export const INDEX_SYMBOL = 'NIFTYB40';
export const INDEX_NAME = 'NIFTY BOMBAY 40';
export const INDEX_BASE = 22000;
export const INDEX_LOT = 25;

/** Underlyings with options: the index plus the stocks that have a lot size. */
export const OPTION_UNDERLYINGS = [INDEX_SYMBOL, ...STOCKS.filter((s) => s.lot).map((s) => s.symbol)];

export const BROKERAGE_FLAT = 20;
export const BROKERAGE_PCT = 0.001;
/** Price impact of a player's order: fraction per rupee traded (0.02% per ₹1L). */
export const IMPACT_PER_RUPEE = 0.0002 / 1e5;
/**
 * Max holding value per stock as a fraction of its listed daily traded value. The listed values are
 * real-market sized, so the game's own float is 1% of that and the 5% rule becomes 0.05% here:
 * ~₹1.25 crore in the biggest banks, ~₹7.5 lakh in Kesari Chai.
 */
export const POSITION_CAP = 0.0005;
export const RISK_FREE = 0.065;

export const OPEN_MIN = 9 * 60 + 15;
export const CLOSE_MIN = 15 * 60 + 30;

export interface Candle { t: number; o: number; h: number; l: number; c: number }

export interface NewsItem {
  id: number;
  /** Game minutes when published. */
  at: number;
  text: string;
  /** Symbols or sectors it moves. */
  targets: string[];
  /** Total move over the drift window, e.g. 0.03 = +3%. */
  move: number;
  /** Game minutes over which the move plays out. */
  span: number;
  story?: string;
}

export interface MarketState {
  seed: number;
  /** Game day the state was last rolled to. */
  day: number;
  /** Last simulated game minute. */
  minute: number;
  prices: Record<string, number>;
  /** Fair values the prices revert towards (drift slowly). */
  fair: Record<string, number>;
  /** Persisted price-impact offsets (fractions) decaying to zero over a game hour. */
  impact: Record<string, number>;
  /** Day's open per symbol (circuit limit and % change). */
  open: Record<string, number>;
  /** Previous close per symbol. */
  prevClose: Record<string, number>;
  /** Hourly candles for the last 30 days and daily candles for the whole game. */
  hourly: Record<string, Candle[]>;
  daily: Record<string, Candle[]>;
  news: NewsItem[];
  /** Headlines scheduled for the future (story news, tips). */
  scheduled: NewsItem[];
  halted: string[];
  /** Active news drift: per target, rate per minute until `until`. */
  drift: { target: string; perMin: number; until: number }[];
  nextNewsId: number;
}

export interface Holding { qty: number; avg: number }

export interface OptionPos {
  id: string;
  underlying: string;
  type: 'call' | 'put';
  strike: number;
  /** Game day of expiry (settles at 15:30 that day). */
  expiry: number;
  lots: number;
  lot: number;
  /** Average premium paid per unit. */
  avg: number;
}

export interface Trade {
  at: number;
  text: string;
  /** Positive = money received. */
  value: number;
  pnl?: number;
}

export interface QueuedOrder { symbol: string; side: 'buy' | 'sell'; qty: number; from: 'bank' | 'joint'; at: number }

/** A contact's leak of an upcoming headline. Trading on it before `until` is insider trading. */
export interface Tip { at: number; from: string; text: string; targets: string[]; until: number }

export interface Portfolio {
  tips?: Tip[];
  holdings: Record<string, Holding>;
  options: OptionPos[];
  realised: number;
  history: Trade[];
  queued: QueuedOrder[];
  watchlist: string[];
  fno: boolean;
}

export function newPortfolio(): Portfolio {
  return { holdings: {}, options: [], realised: 0, history: [], queued: [], watchlist: ['RELIABLE', 'HDFK', 'TOTAMOT', 'ZAPPY', 'INFOSIS', 'KESARI'], fno: false };
}

export function normalizePortfolio(p: Partial<Portfolio> | undefined): Portfolio {
  return { ...newPortfolio(), ...(p ?? {}) };
}

// ------------------------------------------------------------------ calendar
/** Day 1 is a Monday. */
export function isWeekday(day: number) {
  return (day - 1) % 7 < 5;
}

/** Game minutes are within trading hours. */
export function marketOpen(gameMinutes: number) {
  const day = Math.floor(gameMinutes / 1440) + 1;
  const m = gameMinutes - (day - 1) * 1440;
  return isWeekday(day) && m >= OPEN_MIN && m < CLOSE_MIN;
}

/** Thursday of the week containing `day` or the next trading week if today is past it. */
export function nextWeeklyExpiry(day: number) {
  // Thursday is weekday index 3 (Day 4, 11, 18...).
  let d = day;
  while ((d - 1) % 7 !== 3) d++;
  return d;
}

/** Game months are 30 days; monthly expiry is the last Thursday on or before the month's end. */
export function monthlyExpiry(day: number) {
  let monthEnd = Math.ceil(day / 30) * 30;
  for (;;) {
    let d = monthEnd;
    while ((d - 1) % 7 !== 3) d--;
    if (d >= day) return d;
    monthEnd += 30;
  }
}

export function expiriesFrom(day: number): number[] {
  const w = nextWeeklyExpiry(day);
  const out = [w, w + 7];
  const m = monthlyExpiry(day);
  if (!out.includes(m)) out.push(m);
  return out.sort((a, b) => a - b);
}

export function strikeStep(spot: number) {
  if (spot > 15000) return 100;
  if (spot > 5000) return 50;
  if (spot > 2000) return 20;
  if (spot > 1000) return 10;
  if (spot > 400) return 5;
  if (spot > 100) return 2.5;
  return 1;
}

export function strikesAround(spot: number, n = 10) {
  const step = strikeStep(spot);
  const atm = Math.round(spot / step) * step;
  const out: number[] = [];
  for (let i = -n; i <= n; i++) out.push(+(atm + i * step).toFixed(2));
  return out.filter((k) => k > 0);
}

export function lotSize(underlying: string) {
  return underlying === INDEX_SYMBOL ? INDEX_LOT : STOCK_BY_SYMBOL[underlying]?.lot ?? 0;
}

/** Annualised volatility used for option pricing. */
export function annualVol(underlying: string) {
  if (underlying === INDEX_SYMBOL) return 0.14;
  const s = STOCK_BY_SYMBOL[underlying];
  return s ? 0.16 + 0.12 * s.volatility : 0.3;
}

/** Years until expiry (settles at 15:30 of the expiry day). A game year is 365 game days. */
export function yearsToExpiry(gameMinutes: number, expiryDay: number) {
  const settle = (expiryDay - 1) * 1440 + CLOSE_MIN;
  return Math.max(0, settle - gameMinutes) / (365 * 1440);
}

function normCdf(x: number) {
  // Abramowitz–Stegun 7.1.26
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

/** Black–Scholes premium per unit. */
export function blackScholes(type: 'call' | 'put', spot: number, strike: number, years: number, vol: number, r = RISK_FREE) {
  if (years <= 0) return Math.max(0, type === 'call' ? spot - strike : strike - spot);
  const sq = vol * Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (r + vol * vol / 2) * years) / sq;
  const d2 = d1 - sq;
  if (type === 'call') return spot * normCdf(d1) - strike * Math.exp(-r * years) * normCdf(d2);
  return strike * Math.exp(-r * years) * normCdf(-d2) - spot * normCdf(-d1);
}

/** Premium quoted to players: Black–Scholes rounded to 5 paise, floor 0.05. */
export function optionPremium(type: 'call' | 'put', underlying: string, spot: number, strike: number, gameMinutes: number, expiryDay: number) {
  const p = blackScholes(type, spot, strike, yearsToExpiry(gameMinutes, expiryDay), annualVol(underlying));
  return Math.max(0.05, Math.round(p * 20) / 20);
}

export function brokerage(value: number) {
  return Math.round(BROKERAGE_FLAT + value * BROKERAGE_PCT);
}

export function optionId(underlying: string, type: 'call' | 'put', strike: number, expiry: number) {
  return `${underlying}:${type}:${strike}:${expiry}`;
}
