// Thin-wall grid map. Walls live on cell edges, not in cells.
//
// ASCII format: a (2W+1) x (2H+1) character grid. Cell (x, y) sits at text (2x+1, 2y+1).
//   horizontal edges (even rows, odd columns):  '-' wall, 'D' door, ' ' open
//   vertical edges   (odd rows, even columns):  '|' wall, 'D' door, ' ' open
//   cells            (odd rows, odd columns):   any marker character ('S' start, 'R' ritual)

export const N = 0;
export const E = 1;
export const S = 2;
export const W = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const edgeCode = (ch) => (ch === 'D' ? 2 : ch === '-' || ch === '|' ? 1 : 0);

export function parseMap(lines) {
  const H = (lines.length - 1) / 2;
  const Wd = (lines[0].length - 1) / 2;
  if (!Number.isInteger(H) || !Number.isInteger(Wd)) throw new Error('map must be (2W+1) x (2H+1)');
  lines.forEach((l, i) => {
    if (l.length !== lines[0].length) throw new Error(`map line ${i} has length ${l.length}, expected ${lines[0].length}`);
  });
  const h = [];
  const v = [];
  const cells = [];
  for (let y = 0; y <= H; y++) {
    h.push([]);
    for (let x = 0; x < Wd; x++) h[y].push(edgeCode(lines[2 * y][2 * x + 1]));
  }
  for (let y = 0; y < H; y++) {
    v.push([]);
    cells.push([]);
    for (let x = 0; x <= Wd; x++) v[y].push(edgeCode(lines[2 * y + 1][2 * x]));
    for (let x = 0; x < Wd; x++) cells[y].push(lines[2 * y + 1][2 * x + 1]);
  }
  let start = null;
  cells.forEach((row, y) => row.forEach((c, x) => {
    if (c === 'S') start = { x, y };
  }));

  return {
    width: Wd,
    height: H,
    start,
    cell(x, y) {
      return x >= 0 && y >= 0 && x < Wd && y < H ? cells[y][x] : '#';
    },
    // wall type on side `dir` of cell (x, y); outside the map counts as solid wall
    edge(x, y, dir) {
      if (x < 0 || y < 0 || x >= Wd || y >= H) return 1;
      if (dir === N) return h[y][x];
      if (dir === S) return h[y + 1][x];
      if (dir === W) return v[y][x];
      return v[y][x + 1];
    },
  };
}

// player-relative (dx to the right, dy forward) -> world cell
export function relToWorld(px, py, facing, dx, dy) {
  const r = (facing + 1) % 4;
  return [px + DX[facing] * dy + DX[r] * dx, py + DY[facing] * dy + DY[r] * dx];
}

// which world side of the cell a slot's face is on
export function slotDir(facing, kind) {
  if (kind === 'front') return facing;
  return kind === 'left' ? (facing + 3) % 4 : (facing + 1) % 4;
}

export function tryMove(map, p, dir) {
  if (map.edge(p.x, p.y, dir) === 1) return false; // doors (2) can be walked through
  p.x += DX[dir];
  p.y += DY[dir];
  return true;
}
