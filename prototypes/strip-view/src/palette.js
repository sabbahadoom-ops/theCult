// Indexed colour. Tiles store palette indices; colours are only resolved when the frame is
// presented, so the same tiles can be re-coloured (mood shift) or re-coloured per scanline
// (the "HDMA" floor/ceiling gradient) without touching any tile data.

import { HORIZON, VIEW_H } from './geometry.js';

export const IDX = {
  TRANSPARENT: 0, // frame layer only: "see through to the view"
  BLACK: 1, // far darkness band
  PLASTER: 16, // 16-step ramp, 16..31
  WOOD: 32, // 16-step ramp, 32..47
  SIGIL: 48, // 16-step ramp, 48..63
  UI: 64, // 16-step ramp, 64..79
  CEIL: 254, // rewritten on every scanline of the view
  FLOOR: 255, // rewritten on every scanline of the view
};

export const MOODS = {
  normal: {
    plaster: [[20, 22, 19], [222, 214, 182]],
    wood: [[24, 15, 9], [186, 128, 78]],
    sigil: [[38, 8, 8], [210, 52, 40]],
    ui: [[12, 18, 15], [168, 186, 164]],
    black: [6, 6, 8],
    ceil: [[138, 132, 106], [26, 26, 22]],
    floor: [[146, 140, 120], [34, 34, 28]],
  },
  ritual: {
    plaster: [[12, 3, 10], [210, 120, 128]],
    wood: [[14, 3, 5], [158, 52, 42]],
    sigil: [[70, 0, 6], [255, 228, 132]],
    ui: [[20, 7, 13], [204, 142, 152]],
    black: [3, 0, 2],
    ceil: [[102, 22, 46], [6, 0, 5]],
    floor: [[124, 32, 30], [12, 2, 4]],
  },
};

const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function putRamp(pal, base, [a, b]) {
  for (let i = 0; i < 16; i++) {
    const c = lerp3(a, b, i / 15);
    pal.set(c.map(Math.round), (base + i) * 3);
  }
}

export function buildPalette(mood) {
  const pal = new Uint8Array(256 * 3);
  pal.set(mood.black, IDX.BLACK * 3);
  putRamp(pal, IDX.PLASTER, mood.plaster);
  putRamp(pal, IDX.WOOD, mood.wood);
  putRamp(pal, IDX.SIGIL, mood.sigil);
  putRamp(pal, IDX.UI, mood.ui);
  return pal;
}

const PAL_NORMAL = buildPalette(MOODS.normal);
const PAL_RITUAL = buildPalette(MOODS.ritual);

// t = 0 -> normal, t = 1 -> ritual. Same tiles, different colours.
export function paletteFor(t, out = new Uint8Array(256 * 3)) {
  for (let i = 0; i < out.length; i++) out[i] = Math.round(lerp(PAL_NORMAL[i], PAL_RITUAL[i], t));
  return out;
}

// Per-scanline colours for IDX.CEIL / IDX.FLOOR, stepped every 4 lines (a 14-step ramp on
// each half), the way an HDMA channel rewriting one CGRAM entry per line would do it.
export function gradientFor(t, enabled = true) {
  const ceil = new Uint8Array(VIEW_H * 3);
  const floor = new Uint8Array(VIEW_H * 3);
  const c0 = lerp3(MOODS.normal.ceil[0], MOODS.ritual.ceil[0], t);
  const c1 = lerp3(MOODS.normal.ceil[1], MOODS.ritual.ceil[1], t);
  const f0 = lerp3(MOODS.normal.floor[0], MOODS.ritual.floor[0], t);
  const f1 = lerp3(MOODS.normal.floor[1], MOODS.ritual.floor[1], t);
  const bands = HORIZON / 4;
  for (let y = 0; y < VIEW_H; y++) {
    const ct = enabled ? Math.floor(Math.min(y, HORIZON - 1) / 4) / (bands - 1) : 0.45;
    const ft = enabled ? Math.floor(Math.min(VIEW_H - 1 - y, HORIZON - 1) / 4) / (bands - 1) : 0.45;
    ceil.set(lerp3(c0, c1, ct).map(Math.round), y * 3);
    floor.set(lerp3(f0, f1, ft).map(Math.round), y * 3);
  }
  return { ceil, floor };
}
