// Procedural pixel art for the wall pieces. Everything is drawn in wall space (u, v) so the
// same design is reused, foreshortened, on every slot. Output is a palette index.

import { HORIZON, HH } from './geometry.js';
import { IDX } from './palette.js';

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function hash2(a, b) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// quantise a light level onto a 16-step ramp with ordered dithering
function shade(ramp, level, x, y) {
  let s = Math.floor(level + BAYER4[(y & 3) * 4 + (x & 3)] / 16);
  if (s < 0) s = 0;
  if (s > 15) s = 15;
  return ramp + s;
}

// What sits behind a wall strip: ceiling above the horizon, floor below.
// The background pieces additionally carry the black "far darkness" band.
export function backgroundPixel(y, withDarkness) {
  if (withDarkness && y >= HORIZON - HH[4] && y < HORIZON + HH[4]) return IDX.BLACK;
  return y < HORIZON ? IDX.CEIL : IDX.FLOOR;
}

// Door with a painted sigil (circle, vertical bar, cross bar). The wall face is 4:3, so
// X/Y are scaled to keep the circle round.
function doorPixel(u, v) {
  if (u < 0.3 || u > 0.7 || v < 0.18 || v >= 0.95) return null;
  const fu = Math.min(u - 0.3, 0.7 - u);
  if (fu < 0.03 || v - 0.18 < 0.03) return { ramp: IDX.WOOD, local: 1.6 };
  const X = (u - 0.5) * 4;
  const Y = (v - 0.46) * 3;
  const r = Math.hypot(X, Y);
  if ((r > 0.36 && r < 0.47) || (Math.abs(X) < 0.06 && Math.abs(Y) < 0.36) || (Math.abs(Y + 0.08) < 0.05 && Math.abs(X) < 0.26)) {
    return { ramp: IDX.SIGIL, local: 1.0 };
  }
  const pu = (u - 0.3) / 0.4;
  const inset = pu > 0.14 && pu < 0.86 && ((v > 0.25 && v < 0.5) || (v > 0.57 && v < 0.88));
  return { ramp: IDX.WOOD, local: inset ? -2.4 : -1.0 };
}

export function wallPixel(slot, type, smp, x, y) {
  const { u, v, z } = smp;
  const side = slot.kind !== 'front';
  const light = 11 - 2.1 * Math.log2(z) - (side ? 1.3 : 0);
  let ramp = IDX.PLASTER;
  let local;

  if (v < 0.045) local = 2.5; // crown moulding
  else if (v < 0.07) local = -3.5;
  else if (v < 0.6) {
    // plaster: vertical water stains, grime gathering above the rail
    local = (hash2(Math.floor(u * 12), 17) - 0.5) * 1.1 - Math.max(0, v - 0.42) * 5;
  } else if (v < 0.635) local = 2.2; // chair rail
  else if (v < 0.655) local = -4;
  else if (v < 0.95) {
    // wood wainscot, four panels per cell
    ramp = IDX.WOOD;
    const pu = (u * 4) % 1;
    local = pu < 0.05 ? -4 : pu < 0.09 ? 1.5 : -0.6 + (hash2(Math.floor(u * 4), Math.floor(v * 30)) - 0.5) * 0.6;
  } else {
    ramp = IDX.WOOD; // skirting
    local = -4.5;
  }
  if (u < 0.012 || u > 0.988) local -= 3; // seam between neighbouring wall cells

  if (type === 2) {
    const d = doorPixel(u, v);
    if (d) {
      ramp = d.ramp;
      local = d.local;
    }
  }
  return shade(ramp, light + local, x, y);
}
