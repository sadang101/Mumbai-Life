// Chawl archetype rules (client/src/world/chawls.ts, docs/design/CHAWL-AREA.md): which footprints count, and their heights.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inAndheri, inChawlBelt } from '../../client/src/world/areas.ts';
import { FLOOR, chawlHeight, isChawl } from '../../client/src/world/chawls.ts';

const rect = (w: number, d: number, a = 0, x = 100, z = 100) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [[0, 0], [w, 0], [w, d], [0, d]].flatMap(([px, pz]) => [x + px * c - pz * s, z + px * s + pz * c]);
};
const b = (p: number[], extra: object = {}) => ({ id: 1, h: 10, p, ...extra });

test('isChawl: a long, narrow, low residential block', () => {
  assert.equal(isChawl(b(rect(40, 10))), true);
  assert.equal(isChawl(b(rect(40, 10, 0.7))), true, 'any orientation');
  assert.equal(isChawl(b(rect(40, 10, 0, -3000, 7000))), true, 'any position');
});

test('isChawl: refuses what is not one', () => {
  assert.equal(isChawl(b(rect(20, 20))), false, 'square: aspect under 1.8');
  assert.equal(isChawl(b(rect(17, 10))), false, 'aspect just under 1.8');
  assert.equal(isChawl(b(rect(12, 6))), false, 'under 150 m²');
  assert.equal(isChawl(b(rect(130, 14))), false, 'over 1500 m²');
  assert.equal(isChawl(b(rect(60, 24))), false, 'too deep for a pitched roof');
  assert.equal(isChawl(b(rect(40, 10), { h: 18 })), false, 'tall');
  assert.equal(isChawl(b(rect(40, 10), { t: 'commercial' })), false, 'commercial');
  assert.equal(isChawl(b(rect(40, 10), { t: 'residential' })), true, 'residential');
  assert.equal(isChawl(b(rect(40, 10), { mh: 3 })), false, 'multi-part');
  assert.equal(isChawl(b(rect(40, 10), { hl: [rect(5, 3, 0, 110, 103)] })), false, 'courtyard');
  // L shape: 60% of its box
  assert.equal(isChawl(b([0, 0, 40, 0, 40, 4, 8, 4, 8, 12, 0, 12])), false, 'L shape: not nearly rectangular');
});

test('chawlHeight: G+2 to G+4 on the 3.2 m floor', () => {
  assert.equal(FLOOR, 3.2);
  const seen = new Set<number>();
  for (let id = 1; id < 400; id++) {
    const h = chawlHeight(id), floors = h / FLOOR;
    assert.ok(Number.isInteger(Math.round(floors * 100) / 100) && floors >= 3 && floors <= 5, `${id}: ${floors}`);
    seen.add(Math.round(floors));
  }
  assert.deepEqual([...seen].sort(), [3, 4, 5]);
  assert.equal(chawlHeight(42), chawlHeight(42), 'deterministic');
});

test('inChawlBelt: Dadar east and Girgaon in, Andheri and the far north out', () => {
  assert.equal(inChawlBelt(0, 0), true, 'Dadar station');
  assert.equal(inChawlBelt(-500, 3000), true);
  assert.equal(inChawlBelt(-3252, -464), true, 'corner');
  assert.equal(inChawlBelt(538, 100), false);
  assert.equal(inChawlBelt(0, -465), false);
  assert.equal(inChawlBelt(300, -11250), false, 'Andheri West');
  assert.equal(inAndheri(0, 0), false);
});
