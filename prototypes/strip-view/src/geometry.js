// Tile-snapped first-person view geometry.
//
// The view is a 32x14 grid of 8x8 tiles (256x112 px). Distance planes are chosen so that
// the on-screen half-width halves at every step (128, 64, 32, 16, 8 px). Because of that,
// every wall edge lands exactly on an 8-px tile column, so a wall can be stored as a
// full-height strip of whole tile columns and simply pasted over the view.

export const TILE = 8;
export const COLS = 32;
export const ROWS = 14;
export const VIEW_W = COLS * TILE; // 256
export const VIEW_H = ROWS * TILE; // 112
export const CX = VIEW_W / 2; // 128
export const HORIZON = VIEW_H / 2; // 56

// Plane p sits at depth Z[p]. Plane 0 is the eye plane (off-screen), plane 1 is the far
// side of the player's own cell, plane 2 the far side of the next cell, and so on.
export const Z = [0.5, 1, 2, 4, 8];
export const HW = Z.map((z) => 64 / z); // half-width  : 128, 64, 32, 16, 8
export const HH = Z.map((z) => 48 / z); // half-height :  96, 48, 24, 12, 6
export const MAX_DEPTH = 4; // rows of cells in front of the player (dy = 0..3)

function makeSlot(kind, dx, dy) {
  let x0;
  let x1;
  if (kind === 'front') {
    const p = dy + 1;
    x0 = CX + (2 * dx - 1) * HW[p];
    x1 = CX + (2 * dx + 1) * HW[p];
  } else {
    // side face of cell (dx, dy): the vertical edge at X = dx - 0.5 (left) or dx + 0.5 (right)
    const k = kind === 'left' ? 2 * dx - 1 : 2 * dx + 1;
    const a = CX + k * HW[dy];
    const b = CX + k * HW[dy + 1];
    x0 = Math.min(a, b);
    x1 = Math.max(a, b);
  }
  const c0 = Math.max(0, Math.floor(x0 / TILE));
  const c1 = Math.min(COLS - 1, Math.ceil(x1 / TILE) - 1);
  return { kind, dx, dy, x0, x1, c0, c1 };
}

// The fixed list of wall faces the renderer ever looks at.
// Index order goes from near to far; inside one row the side faces come before the front
// faces. Drawing walks the list backwards (far -> near), i.e. a painter's algorithm.
export function buildSlots() {
  const slots = [];
  for (let dy = 0; dy < MAX_DEPTH; dy++) {
    const lefts = dy === 0 ? [0] : [-1, 0];
    const rights = dy === 0 ? [0] : [0, 1];
    const fronts = dy === 0 ? [-1, 0, 1] : [-2, -1, 0, 1, 2];
    for (const dx of lefts) slots.push(makeSlot('left', dx, dy));
    for (const dx of rights) slots.push(makeSlot('right', dx, dy));
    for (const dx of fronts) slots.push(makeSlot('front', dx, dy));
  }
  slots.forEach((s, i) => {
    s.index = i;
  });
  return slots;
}

// Map a screen pixel (pixel-centre coordinates) to wall space for one slot.
// Returns null when the pixel is not on that wall face.
//   u: across the face (front: left->right, side: near->far), 0..1
//   v: top->bottom, 0..1
//   z: depth, used for distance shading
export function sampleWall(s, x, y) {
  if (s.kind === 'front') {
    const p = s.dy + 1;
    const top = HORIZON - HH[p];
    const bot = HORIZON + HH[p];
    if (x < s.x0 || x >= s.x1 || y < top || y >= bot) return null;
    return { u: (x - s.x0) / (s.x1 - s.x0), v: (y - top) / (bot - top), z: Z[p] };
  }
  const k = s.kind === 'left' ? 2 * s.dx - 1 : 2 * s.dx + 1;
  const xn = CX + k * HW[s.dy];
  const xf = CX + k * HW[s.dy + 1];
  const t = (x - xn) / (xf - xn);
  if (t < 0 || t >= 1) return null;
  // screen x is linear in 1/z, so interpolate 1/z for perspective-correct texturing
  const z = 1 / ((1 - t) / Z[s.dy] + t / Z[s.dy + 1]);
  const half = 48 / z;
  const top = HORIZON - half;
  const bot = HORIZON + half;
  if (y < top || y >= bot) return null;
  return { u: (z - Z[s.dy]) / (Z[s.dy + 1] - Z[s.dy]), v: (y - top) / (bot - top), z };
}
