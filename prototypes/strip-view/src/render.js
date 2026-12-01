// Screen assembly: three layers like the SNES original.
//   view  (BG2) : the composed 32x14 tilemap, rasterised into the indexed frame buffer
//   frame (BG3) : UI panels drawn once; index 0 is a hole the view shows through
//   colour      : palette indices resolved per scanline (CEIL / FLOOR rewritten per line)

import { VIEW_W, VIEW_H, COLS, ROWS, TILE } from './geometry.js';
import { IDX } from './palette.js';
import { HFLIP } from './bake.js';
import { rasterize } from './compose.js';

export const SCREEN_W = 256;
export const SCREEN_H = 224;
export const VIEW_Y = 16;
export const HOLE = { x0: 8, y0: VIEW_Y, x1: 248, y1: VIEW_Y + VIEW_H };

const U = IDX.UI;

function fill(f, x0, y0, x1, y1, c) {
  for (let y = y0; y < y1; y++) f.fill(c, y * SCREEN_W + x0, y * SCREEN_W + x1);
}

function bevel(f, x0, y0, x1, y1, raised) {
  const hi = raised ? U + 11 : U + 1;
  const lo = raised ? U + 1 : U + 11;
  fill(f, x0, y0, x1, y1, raised ? U + 6 : U + 3);
  fill(f, x0, y0, x1, y0 + 1, hi);
  fill(f, x0, y0, x0 + 1, y1, hi);
  fill(f, x0, y1 - 1, x1, y1, lo);
  fill(f, x1 - 1, y0, x1, y1, lo);
}

function rivets(f, x0, y0, x1, y1) {
  for (const [x, y] of [[x0 + 3, y0 + 3], [x1 - 5, y0 + 3], [x0 + 3, y1 - 5], [x1 - 5, y1 - 5]]) {
    fill(f, x, y, x + 2, y + 2, U + 13);
    fill(f, x + 1, y + 1, x + 2, y + 2, U + 2);
  }
}

export function buildFrame() {
  const f = new Uint8Array(SCREEN_W * SCREEN_H);
  fill(f, 0, 0, SCREEN_W, SCREEN_H, U + 5);
  // view window: sunken bevel, then a transparent hole
  bevel(f, HOLE.x0 - 2, HOLE.y0 - 2, HOLE.x1 + 2, HOLE.y1 + 2, false);
  fill(f, HOLE.x0, HOLE.y0, HOLE.x1, HOLE.y1, IDX.TRANSPARENT);
  // top bar: compass box, depth box, emblem
  bevel(f, 8, 2, 34, 13, false);
  bevel(f, 222, 2, 248, 13, false);
  for (let a = 0; a < 64; a++) {
    const x = Math.round(128 + Math.cos((a / 64) * Math.PI * 2) * 4);
    const y = Math.round(7 + Math.sin((a / 64) * Math.PI * 2) * 4);
    f[y * SCREEN_W + x] = U + 13;
  }
  fill(f, 128, 3, 129, 12, U + 13);
  // bottom: six party / status panels
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const x0 = 10 + col * 80;
      const y0 = 136 + row * 42;
      bevel(f, x0, y0, x0 + 76, y0 + 38, true);
      rivets(f, x0, y0, x0 + 76, y0 + 38);
    }
  }
  return f;
}

const GLYPHS = {
  N: ['10001', '11001', '10101', '10011', '10001'],
  E: ['11111', '10000', '11110', '10000', '11111'],
  S: ['01111', '10000', '01110', '00001', '11110'],
  W: ['10001', '10001', '10101', '11011', '10001'],
  '0': ['01110', '10011', '10101', '11001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '01110'],
  '2': ['11110', '00001', '01110', '10000', '11111'],
  '3': ['11110', '00001', '00110', '00001', '11110'],
  '4': ['10010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '11110'],
  '6': ['01110', '10000', '11110', '10001', '01110'],
  '7': ['11111', '00010', '00100', '01000', '01000'],
  '8': ['01110', '10001', '01110', '10001', '01110'],
  '9': ['01110', '10001', '01111', '00001', '01110'],
  ',': ['00000', '00000', '00000', '00100', '01000'],
};

export function stamp(f, text, x, y, c = U + 14) {
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (g) g.forEach((row, gy) => [...row].forEach((b, gx) => {
      if (b === '1') f[(y + gy) * SCREEN_W + x + gx] = c;
    }));
    x += 6;
  }
}

const viewBuf = new Uint8Array(VIEW_W * VIEW_H);

// tilemap + frame -> indexed screen
export function drawScreen(fb, frame, bank, tm) {
  rasterize(bank, tm, viewBuf);
  for (let y = 0; y < VIEW_H; y++) fb.set(viewBuf.subarray(y * VIEW_W, (y + 1) * VIEW_W), (VIEW_Y + y) * SCREEN_W);
  for (let i = 0; i < fb.length; i++) if (frame[i] !== IDX.TRANSPARENT) fb[i] = frame[i];
}

// indexed screen -> RGBA, with the per-scanline gradient for CEIL / FLOOR inside the view
export function present(fb, pal, grad, img) {
  const d = img.data;
  for (let y = 0; y < SCREEN_H; y++) {
    const gy = y - VIEW_Y;
    const inView = gy >= 0 && gy < VIEW_H;
    for (let x = 0; x < SCREEN_W; x++) {
      const i = y * SCREEN_W + x;
      const idx = fb[i];
      let src = pal;
      let o = idx * 3;
      if (inView && idx === IDX.CEIL) {
        src = grad.ceil;
        o = gy * 3;
      } else if (inView && idx === IDX.FLOOR) {
        src = grad.floor;
        o = gy * 3;
      }
      d[i * 4] = src[o];
      d[i * 4 + 1] = src[o + 1];
      d[i * 4 + 2] = src[o + 2];
      d[i * 4 + 3] = 255;
    }
  }
}

// Debug overlay on the scaled canvas: tile grid, flipped entries, highlighted slot strip.
export function drawOverlay(ctx, scale, tm, { grid, highlight } = {}) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(HOLE.x0 * scale, HOLE.y0 * scale, (HOLE.x1 - HOLE.x0) * scale, (HOLE.y1 - HOLE.y0) * scale);
  ctx.clip();
  const T = TILE * scale;
  if (highlight) {
    for (const [c0, c1] of highlight) {
      ctx.fillStyle = 'rgba(255, 214, 90, 0.22)';
      ctx.fillRect(c0 * T, VIEW_Y * scale, (c1 - c0 + 1) * T, ROWS * T);
      ctx.strokeStyle = 'rgba(255, 214, 90, 0.95)';
      ctx.lineWidth = 2;
      ctx.strokeRect(c0 * T + 1, VIEW_Y * scale + 1, (c1 - c0 + 1) * T - 2, ROWS * T - 2);
    }
  }
  if (grid) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * T;
        const y = VIEW_Y * scale + r * T;
        if (tm[r * COLS + c] & HFLIP) {
          ctx.fillStyle = 'rgba(255, 70, 70, 0.28)';
          ctx.fillRect(x, y, T, T);
        }
        ctx.strokeStyle = 'rgba(120, 200, 255, 0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, T - 1, T - 1);
      }
    }
  }
  ctx.restore();
}
