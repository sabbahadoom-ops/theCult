// Piece baker. Runs once at start-up and produces everything the composer needs:
//   tiles  : deduplicated 8x8 tiles (palette indices), shared by all pieces
//   pieces : full-height strips of tile entries (14 rows x w columns)
//   slots  : the fixed wall-face list, each with its start column, flip/mirror flags,
//            a piece per wall type and an occluder list for culling
//
// Only the left half of the view is ever drawn: right-hand slots reuse the piece of their
// left-hand partner with the horizontal-flip bit set, and the centre front walls store just
// their left half and paste a flipped copy next to it.

import { buildSlots, sampleWall, COLS, ROWS, TILE, CX } from './geometry.js';
import { backgroundPixel, wallPixel } from './texture.js';

export const HFLIP = 0x8000;
export const WALL_TYPES = [1, 2]; // 1 = wall, 2 = door

function flipTile(px) {
  const out = new Uint8Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[y * 8 + x] = px[y * 8 + 7 - x];
  return out;
}

const keyOf = (px) => String.fromCharCode.apply(null, px);

export function bakeBank() {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const tiles = [];
  const tileIndex = new Map();
  let flipHits = 0;
  let dupHits = 0;

  function addTile(px) {
    const k = keyOf(px);
    if (tileIndex.has(k)) {
      dupHits++;
      return tileIndex.get(k);
    }
    const kf = keyOf(flipTile(px));
    if (tileIndex.has(kf)) {
      flipHits++;
      return tileIndex.get(kf) | HFLIP;
    }
    const id = tiles.length;
    tiles.push(px);
    tileIndex.set(k, id);
    return id;
  }

  const pieces = [];
  // Render columns c0..c1 of the view with `pixel(x, y)` and cut them into tile entries.
  function makePiece(pixel, c0, c1) {
    const w = c1 - c0 + 1;
    const entries = new Uint16Array(ROWS * w);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < w; c++) {
        const px = new Uint8Array(64);
        for (let ty = 0; ty < TILE; ty++) {
          for (let tx = 0; tx < TILE; tx++) {
            px[ty * 8 + tx] = pixel((c0 + c) * TILE + tx, r * TILE + ty);
          }
        }
        entries[r * w + c] = addTile(px);
      }
    }
    pieces.push({ w, entries });
    return pieces.length - 1;
  }

  // Background: ceiling / darkness band / floor. Left half only, mirrored at draw time.
  const bgPiece = makePiece((x, y) => backgroundPixel(y, true), 0, COLS / 2 - 1);

  const slots = buildSlots();
  const partnerOf = (s) =>
    slots.find((o) => o.dy === s.dy && o.dx === -s.dx && (s.kind === 'front' ? o.kind === 'front' : o.kind === (s.kind === 'left' ? 'right' : 'left')));

  // canonical (left-half) slots get real pieces
  for (const s of slots) {
    const centre = (s.x0 + s.x1) / 2;
    s.mirror = s.kind === 'front' && s.dx === 0; // symmetric: store left half only
    s.flip = centre > CX; // right-hand slot: borrow partner piece, flipped
    if (s.flip) continue;
    const c1 = s.mirror ? COLS / 2 - 1 : s.c1;
    s.pieces = {};
    for (const type of WALL_TYPES) {
      s.pieces[type] = makePiece((x, y) => {
        const smp = sampleWall(s, x + 0.5, y + 0.5);
        return smp ? wallPixel(s, type, smp, x, y) : backgroundPixel(y, false);
      }, s.c0, c1);
    }
  }
  for (const s of slots) {
    if (!s.flip) continue;
    const p = partnerOf(s);
    s.partner = p.index;
    s.pieces = p.pieces;
  }

  // Occlusion: a nearer slot whose strip covers all of this slot's columns erases it
  // completely, so if that nearer wall exists this slot never needs drawing.
  for (const b of slots) {
    b.occluders = slots.filter((a) => a.index < b.index && a.c0 <= b.c0 && a.c1 >= b.c1).map((a) => a.index);
  }

  const cells = pieces.reduce((n, p) => n + p.entries.length, 0);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    tiles,
    pieces,
    slots,
    bg: { piece: bgPiece, x: 0, flip: false, mirror: true },
    stats: {
      tiles: tiles.length,
      pieces: pieces.length,
      cells,
      dupHits,
      flipHits,
      flippedSlots: slots.filter((s) => s.flip).length,
      mirroredSlots: slots.filter((s) => s.mirror).length,
      ms: t1 - t0,
    },
  };
}
