// View composer: turn (map, position, facing) into a 32x14 tilemap.
//
//   1. paste the background strip (left half + mirrored right half)
//   2. for every slot from far to near:
//        - look up the wall on that face in the map
//        - skip if empty
//        - skip if a nearer existing wall's strip covers all of this slot's columns
//        - paste the slot's piece at its start column (flipped / mirrored as flagged)
//
// No geometry is computed at run time. A step only rewrites tilemap entries.

import { COLS, ROWS, TILE, VIEW_W, VIEW_H } from './geometry.js';
import { HFLIP } from './bake.js';
import { relToWorld, slotDir } from './map.js';

export function blit(tm, piece, x, flip) {
  const { w, entries } = piece;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < w; c++) {
      let e = entries[r * w + c];
      let col;
      if (flip) {
        col = x + (w - 1 - c);
        e ^= HFLIP;
      } else col = x + c;
      if (col >= 0 && col < COLS) tm[r * COLS + col] = e;
    }
  }
}

export function drawPiece(tm, piece, x, flip, mirror) {
  blit(tm, piece, x, flip);
  if (mirror) blit(tm, piece, x + piece.w, !flip);
}

export function wallsAround(bank, map, px, py, facing) {
  return bank.slots.map((s) => {
    const [cx, cy] = relToWorld(px, py, facing, s.dx, s.dy);
    return map.edge(cx, cy, slotDir(facing, s.kind));
  });
}

export function compose(bank, map, px, py, facing, { cull = true, trace = false } = {}) {
  const tm = new Uint16Array(COLS * ROWS);
  const bg = bank.bg;
  drawPiece(tm, bank.pieces[bg.piece], bg.x, bg.flip, bg.mirror);
  const steps = trace ? [{ slot: -1, tm: tm.slice() }] : null;
  const present = wallsAround(bank, map, px, py, facing);
  const drawn = [];
  const culled = [];
  for (let i = bank.slots.length - 1; i >= 0; i--) {
    const type = present[i];
    if (!type) continue;
    const s = bank.slots[i];
    if (cull && s.occluders.some((j) => present[j])) {
      culled.push(i);
      continue;
    }
    drawPiece(tm, bank.pieces[s.pieces[type]], s.c0, s.flip, s.mirror);
    drawn.push(i);
    if (trace) steps.push({ slot: i, tm: tm.slice() });
  }
  return { tm, present, drawn, culled, steps };
}

// tilemap -> 256x112 palette-index image (used by tests and by the renderer)
export function rasterize(bank, tm, out = new Uint8Array(VIEW_W * VIEW_H)) {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const e = tm[r * COLS + c];
      const t = bank.tiles[e & 0x7fff];
      const flip = e & HFLIP;
      for (let ty = 0; ty < TILE; ty++) {
        const row = (r * TILE + ty) * VIEW_W + c * TILE;
        for (let tx = 0; tx < TILE; tx++) out[row + tx] = t[ty * 8 + (flip ? 7 - tx : tx)];
      }
    }
  }
  return out;
}
