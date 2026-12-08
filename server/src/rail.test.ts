// The suburban timetable (shared/src/game/rail.ts): trains stop with their middle at the platform, and at the
// ends of a line as far in as they fit, the same spot in both directions (the stations are built there).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { RAIL, TRAIN_LENGTH, runProfile, trainsAt, type RailLineData } from '@ml/shared';
import { Line, PLAT_IN, PLAT_W, SegIndex, TRACK_GAP, layoutLines, platformSpan, stationMiddle } from '../../client/src/world/railLayout.ts';

const line: RailLineData = {
  id: 'T', name: 'Test', color: '#fff', length: 6000, pts: [0, 0, 0, 6000],
  stops: [{ n: 'A', d: 0 }, { n: 'B', d: 2500 }, { n: 'C', d: 6000 }],
};
const half = TRAIN_LENGTH / 2;

test('trains stop centred on the platform, and inside the line at its ends', () => {
  const up = runProfile(line, 1), down = runProfile(line, -1);
  // Middle of the train where it stands (head minus/plus half its length)
  const midUp = up.stopD.map((d) => d - half), midDown = down.stopD.map((d) => d + half).reverse();
  assert.deepEqual(midUp, [half, 2500, 6000 - half]);
  assert.deepEqual(midDown, midUp);
  for (const p of [up, down]) for (const d of p.stopD) assert.ok(d >= 0 && d <= line.length);
});

test('a train at a stop stands at it, and the next stop is the one after', () => {
  const prof = runProfile(line, 1);
  // Departure 0 leaves A at 04:30 (world seconds = game minutes × 2); 10 s later it is still at A.
  const t = trainsAt(line, 1, prof, RAIL.firstDeparture + 5).find((x) => x.k === 0)!;
  assert.equal(t.atStop, 0);
  assert.equal(t.nextStop, 1);
  assert.equal(t.d, prof.stopD[0]);
  // At the terminus it stands a dwell too (so riders can get off), then its run is over.
  const last = prof.stopD.length - 1;
  assert.equal(prof.depart[last] - prof.arrive[last], RAIL.dwell);
  assert.equal(prof.total, prof.depart[last]);
});

test("no platform on the real map lies where other lines' trains run", () => {
  const raw = JSON.parse(fs.readFileSync(new URL('../../client/public/map/rail.json', import.meta.url), 'utf8'));
  const lines = layoutLines(Array.isArray(raw) ? raw : raw.lines).lines;
  let platforms = 0;
  for (const data of lines) {
    const line = new Line(data), others = new SegIndex();
    for (const o of lines) if (o !== data) others.addPath(o.pts);
    for (const st of data.stops) {
      const dc = stationMiddle(line, st.d);
      for (const side of [1, -1] as const) {
        const span = platformSpan(line, others, dc, side);
        if (!span || span[1] - span[0] < 60) continue;
        platforms++;
        for (let d = span[0]; d <= span[1]; d += 2) for (let l = PLAT_IN; l <= PLAT_IN + PLAT_W; l += 0.5) {
          const p = line.pt(d, side * l, 0);
          assert.equal(others.dist(p.x, p.z, TRACK_GAP + 1.83), Infinity, `${st.n} ${data.id} side ${side} at ${(d - dc).toFixed(0)} m`);
        }
      }
    }
  }
  assert.ok(platforms >= 140, `${platforms} of 144 platform sides`);
});
