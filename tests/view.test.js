import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TILE, VIEW_W, VIEW_H } from '../src/geometry.js';
import { bakeBank } from '../src/bake.js';
import { compose, rasterize } from '../src/compose.js';
import { parseMap } from '../src/map.js';
import { LEVEL_1 } from '../src/level.js';

const bank = bakeBank();

test('level parses', () => {
  const m = parseMap(LEVEL_1);
  assert.equal(m.width, 10);
  assert.equal(m.height, 7);
  assert.deepEqual(m.start, { x: 0, y: 6 });
});

test('every wall edge lands on a tile column', () => {
  for (const s of bank.slots) {
    assert.ok(Number.isInteger(s.x0 / TILE), `slot ${s.index} x0`);
    assert.ok(Number.isInteger(s.x1 / TILE), `slot ${s.index} x1`);
  }
});

test('piece widths match the columns each slot covers', () => {
  for (const s of bank.slots) {
    for (const id of Object.values(s.pieces)) {
      const w = bank.pieces[id].w;
      assert.equal(s.mirror ? 2 * w : w, s.c1 - s.c0 + 1, `slot ${s.index}`);
    }
  }
});

test('culling hidden slots never changes the picture', () => {
  const m = parseMap(LEVEL_1);
  let culledTotal = 0;
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      for (let f = 0; f < 4; f++) {
        const a = compose(bank, m, x, y, f, { cull: true });
        const b = compose(bank, m, x, y, f, { cull: false });
        culledTotal += a.culled.length;
        assert.deepEqual(rasterize(bank, a.tm), rasterize(bank, b.tm), `at ${x},${y} facing ${f}`);
      }
    }
  }
  assert.ok(culledTotal > 0, 'culling should skip something somewhere');
});

test('a symmetric corridor renders as an exact mirror image', () => {
  const corridor = parseMap([
    '+-+-+-+',
    '| | | |',
    '+ + + +',
    '| | | |',
    '+ + + +',
    '| | | |',
    '+ + + +',
    '| |S| |',
    '+-+-+-+',
  ]);
  const { tm } = compose(bank, corridor, 1, 3, 0);
  const px = rasterize(bank, tm);
  for (let y = 0; y < VIEW_H; y++) {
    for (let x = 0; x < VIEW_W / 2; x++) {
      assert.equal(px[y * VIEW_W + x], px[y * VIEW_W + VIEW_W - 1 - x], `pixel ${x},${y}`);
    }
  }
});
