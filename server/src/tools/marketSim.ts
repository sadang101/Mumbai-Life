/**
 * Headless market sanity check (MARKET.md acceptance 6 and 8):
 *   npx tsx server/src/tools/marketSim.ts [days] [seeds]
 * Simulates the exchange for N game days and checks the index stays within 0.5×–3× of its start,
 * no stock falls below 5% of its base, and a game minute costs under 2 ms.
 */
import { INDEX_BASE, STOCKS, newSave, type ServerMsg } from '@ml/shared';
import { MarketModule } from '../market.ts';
import type { ModuleHost } from '../modules.ts';

const days = Number(process.argv[2] ?? 100);
const seeds = Number(process.argv[3] ?? 5);
let failures = 0;

for (let seed = 1; seed <= seeds; seed++) {
  let gm = 0;
  let newsCount = 0;
  const players = { sarang: newSave('sarang', [0, 0, 0]), anna: newSave('anna', [0, 0, 0]) };
  const host = {
    players, places: { places: {}, shops: new Map(), spawn: [0, 0, 0], get: () => undefined },
    online: () => true, onlineIds: () => ['sarang'], gameMinutes: () => gm, partnerOf: (id: string) => (id === 'sarang' ? 'anna' : 'sarang'),
    notify: () => {}, dirty: () => {}, teleport: () => {}, shared: () => ({ joint: 0, jointTxns: [], messages: [], readUpTo: {}, bond: 0, stage: 'strangers' }),
    sharedChanged: () => {}, send: () => {},
    broadcast: (m: ServerMsg) => { if (m.t === 'news') newsCount++; },
    emit: () => {}, pay: () => true, earn: () => {}, txn: () => {}, jointTxn: () => {}, questEvent: () => {},
  } as unknown as ModuleHost;
  const m = new MarketModule(host, undefined);
  m.state.seed = seed * 7919;
  m.state.minute = 0;
  m.state.day = 1;

  let minIdx = Infinity, maxIdx = 0;
  const minRatio: Record<string, number> = {};
  let worstMinuteMs = 0;
  let totalMs = 0, openMinutes = 0;
  for (let d = 0; d < days; d++) {
    for (let i = 0; i < 1440; i++) {
      gm++;
      const t0 = performance.now();
      const moved = m.stepMinute(gm);
      const dt = performance.now() - t0;
      if (moved) {
        openMinutes++;
        totalMs += dt;
        worstMinuteMs = Math.max(worstMinuteMs, dt);
      }
    }
    m.state.minute = gm;
    const idx = m.index();
    minIdx = Math.min(minIdx, idx);
    maxIdx = Math.max(maxIdx, idx);
    for (const s of STOCKS) minRatio[s.symbol] = Math.min(minRatio[s.symbol] ?? Infinity, m.state.prices[s.symbol] / s.basePrice);
  }
  const lo = minIdx / INDEX_BASE, hi = maxIdx / INDEX_BASE;
  const worstStock = Object.entries(minRatio).sort((a, b) => a[1] - b[1])[0];
  const avgMs = totalMs / openMinutes;
  const ok = lo >= 0.5 && hi <= 3 && worstStock[1] >= 0.05 && avgMs < 2;
  if (!ok) failures++;
  console.log(
    `seed ${seed}: index ${INDEX_BASE} -> ${m.index().toFixed(0)} (range ${lo.toFixed(2)}×–${hi.toFixed(2)}×), ` +
    `lowest stock ${worstStock[0]} at ${(worstStock[1] * 100).toFixed(0)}% of base, ` +
    `${newsCount} headlines, avg ${avgMs.toFixed(3)} ms/minute (worst ${worstMinuteMs.toFixed(2)}) ${ok ? 'OK' : 'FAIL'}`,
  );
}
console.log(failures ? `${failures} seed(s) failed` : 'All seeds passed');
process.exit(failures ? 1 : 0);
