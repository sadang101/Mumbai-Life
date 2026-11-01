# Market: stocks, news and options (Phase 6)

A believable, bounded simulation of an Indian exchange. It teaches risk and is fun to check between
shifts, but it can't print money.

## Instruments
- **~40 stocks**, parodies of real Indian companies, in 8 sectors (decision: parodies):
  BANK (Hdfk Bank, Icichi, Kotak Mahindar, State Bank of Bharat, Axiss), IT (Infosis, TCZ, Wiprow,
  HCL Technoligies), ENERGY (Reliable Industries, Ongk, Adanni Power), AUTO (Tota Motors, Maruti
  Suzooki, Mahindra & Mahendra, Bajaaj Auto), FMCG (Hindustan Unilevel, ITC Classic, Nestlay Bharat,
  Britanya), PHARMA (Sun Farma, Cipla Plus, Dr Reddi's), REALTY (DLF Homes, Godrej Propertees,
  Lodha Skyline), MEDIA/OTHER (Zee Bee, Paytem, Zappy Eats (!), Kesari Chai Ltd (story), Mehta
  Ventures (story, Rohan), Bombay Cola...).
- **Index: NIFTY BOMBAY 40** (cap-weighted).
- **Options** on the index and the 10 most liquid stocks: weekly (expires Thursday) and monthly (last
  Thursday). Buy calls and puts only (decision: medium depth). Strikes at ±10 steps around spot.

Data in `shared/src/game/market.ts`: `{ symbol, name, sector, basePrice, volatility, beta, story? }`.

## Price model (server module `server/src/market.ts`)
- Market hours 09:15–15:30 game time, Monday–Friday. Outside hours prices are frozen; orders queue
  for the open (market orders) or are rejected (options).
- Each game minute while open, per stock:
  `r = beta * indexShock + sectorShock[sector] + idio + newsDrift`, with
  `indexShock ~ N(0, 0.0008)`, `sectorShock ~ N(0, 0.0006)`, `idio ~ N(0, vol * 0.001)`, clamped to
  ±1%/minute and ±20% per day (circuit limit: trading halts for that stock for the day).
- Slow mean reversion towards a drifting "fair value" so prices don't random-walk to zero or infinity
  over 100 days.
- The base path is deterministic from a seed plus world time (as the rail timetable is). Player price
  impact is a persisted per-stock offset that decays to zero over a game hour, so the server alone is
  authoritative and both players see identical prices. Persist current prices, offsets and OHLC
  candles (1-game-hour for the last 30 days; 1-day for the whole game) in `WorldSave.market`.

## News
- 1–3 headlines per trading day from templates per sector ("RBI cuts rates: banks rally",
  "Monsoon delayed: FMCG falls", "Tota Motors recalls 40,000 cars").
- A headline sets `newsDrift` for its targets for 1–3 game hours (±0.5–4% total).
- **Story news**: quest rewards can schedule a headline (`reward.news: 'kesari_listing'`). Examples:
  Kesari Chai IPO after Anna's campaign; Mehta Ventures collapses when Rohan's fraud is exposed (Act 4);
  the **market crash** chapter (Act 4: −18% index over two days, REALTY −35%).
- Insider tips from story NPCs (Lucky Rao, Rohan) are real: a tip predicts the next headline. Acting
  on Rohan's tips raises black_file standing and SEBI risk (a 'crime' event, insider_trading).

## Trading rules
- Delivery (cash) trades only; no margin or shorting. Brokerage ₹20/order + 0.1% (sink).
- Max position per stock: 5% of that stock's simulated daily volume (bounded liquidity), so nobody
  corners a stock. Big orders get price impact: `+0.02% per ₹1L`.
- Options: premium from Black-Scholes with the stock's volatility and time to expiry (the formula is
  simple to implement, so use it); lot sizes (index 25, stocks 50–500). At expiry, ITM options settle
  in cash automatically and OTM ones expire worthless.
- Money comes from and returns to the **bank** account (not cash, not joint, unless the player picks
  joint in the order ticket).

## Persistence
```ts
// WorldSave
market?: { seed: number; day: number; prices: Record<string, number>; candles: Record<string, Candle[]>; news: NewsItem[]; halted: string[] };
// PlayerSave
portfolio: { holdings: Record<string, { qty: number; avg: number }>; options: OptionPos[]; realised: number; history: Trade[] };
```

## Protocol
- `ActionReq`: `{ k: 'trade'; symbol; side: 'buy'|'sell'; qty }`, `{ k: 'option'; underlying; type: 'call'|'put'; strike; expiry; lots; side: 'buy'|'sell' }`.
- `ServerMsg`: `{ t: 'market'; at: number; prices: Record<string, number> }` once per game minute
  while open (changed symbols only); `{ t: 'news'; item }`.
- Candles are fetched on demand when the app opens: a `ClientMsg { t: 'market_history'; symbol }` with
  a reply.

## Phone app: "Groww-ish" parody, **"Badhao"** (📈)
Tabs: Watchlist (sparkline, % change), Stock (candles 1D/1W/1M, buy/sell ticket, news), Portfolio
(holdings, P&L, realised), Options (chain for the selected underlying: strikes × calls/puts with
premiums; buy/sell), News. Lucky Rao's tips appear as messages in the Messages app.

## Two players
- Same prices for both. Each has their own portfolio; the Portfolio tab can show the partner's total
  P&L (not positions) once you're dating.
- A trade by one player has price impact the other can see.

## Acceptance criteria
1. Both players see the same price for the same symbol at the same game minute (±0 rupees).
2. Prices only move 09:15–15:30 on weekdays; a buy at 20:00 is queued and fills at the open price.
3. A news headline visibly moves its sector within the next game hour.
4. Buying a call, waiting for the underlying to rise, and selling realises a profit matching the
   premium difference minus brokerage; an OTM option at expiry goes to zero and leaves the portfolio.
5. A ₹50L order in one stock is rejected or partly filled by the liquidity rule.
6. Over a simulated 100 game days (headless test script) the index stays within 0.5×–3× of the start
   and no stock goes below 5% of its base.
7. Server restart: prices and candles are identical before and after.
8. Market tick + message < 2 ms per game minute.
