// Top-down debug map: walls, doors, the player, and the wall slots the view looked at,
// coloured by what the composer did with them.

import { relToWorld, slotDir, N, E, S } from './map.js';

const COLOURS = { drawn: '#4ade80', culled: '#f59e0b', empty: 'rgba(120, 170, 255, 0.22)' };

function edgeSeg(x, y, dir) {
  if (dir === N) return [x, y, x + 1, y];
  if (dir === S) return [x, y + 1, x + 1, y + 1];
  if (dir === E) return [x + 1, y, x + 1, y + 1];
  return [x, y, x, y + 1];
}

export function drawMinimap(ctx, map, player, bank, result, cell = 24, pad = 12) {
  const { width, height } = map;
  ctx.canvas.width = width * cell + pad * 2;
  ctx.canvas.height = height * cell + pad * 2;
  ctx.fillStyle = '#101211';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const X = (v) => pad + v * cell;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      ctx.fillStyle = map.cell(x, y) === 'R' ? '#3a1218' : '#1b1f1c';
      ctx.fillRect(X(x) + 1, X(y) + 1, cell - 2, cell - 2);
    }
  }
  const line = (seg, colour, w, dash = []) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(X(seg[0]), X(seg[1]));
    ctx.lineTo(X(seg[2]), X(seg[3]));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (const dir of [N, E, S, 3]) {
        const t = map.edge(x, y, dir);
        if (t === 1) line(edgeSeg(x, y, dir), '#9aa39c', 2);
        if (t === 2) line(edgeSeg(x, y, dir), '#e0a050', 2, [3, 3]);
      }
    }
  }
  if (result) {
    const drawn = new Set(result.drawn);
    const culled = new Set(result.culled);
    bank.slots.forEach((s, i) => {
      const [cx, cy] = relToWorld(player.x, player.y, player.facing, s.dx, s.dy);
      const seg = edgeSeg(cx, cy, slotDir(player.facing, s.kind));
      const st = drawn.has(i) ? 'drawn' : culled.has(i) ? 'culled' : 'empty';
      line(seg, COLOURS[st], st === 'empty' ? 1 : 4);
    });
  }
  // player arrow
  const px = X(player.x) + cell / 2;
  const py = X(player.y) + cell / 2;
  const ang = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][player.facing];
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(px + Math.cos(ang) * 8, py + Math.sin(ang) * 8);
  ctx.lineTo(px + Math.cos(ang + 2.5) * 7, py + Math.sin(ang + 2.5) * 7);
  ctx.lineTo(px + Math.cos(ang - 2.5) * 7, py + Math.sin(ang - 2.5) * 7);
  ctx.closePath();
  ctx.fill();
}
