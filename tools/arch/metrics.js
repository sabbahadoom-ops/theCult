#!/usr/bin/env node
// 게임 구조 지표. 층 하나를 "문으로 나뉜 구역"의 그래프로 보고 잰다.
//   구역(regions)   벽·문으로 나뉜 통행 칸 덩어리 (방 하나, 복도 한 토막)
//   문(doors)       두 구역을 잇는 문 경계 수
//   고리(loops)     구역 그래프의 순환 수 = 문 − 구역 + 연결 요소. 0이면 나무 구조(돌아갈 길이 없다)
//   막다른(deadEnds) 문이 하나뿐인 구역
//   직선(maxRun)    '.' 경계로만 이어진 가로·세로 최장 칸 수 (문·벽에서 끊긴다) — 긴 터널 복도를 잡는다
//
//   const { gridMetrics, floorMetrics, asciiMetrics } = require('./metrics');
//   node tools/arch/metrics.js <시나리오 폴더> ...    층마다 표로 출력 (412호와 비교할 때)
'use strict';

const fs = require('fs');
const path = require('path');

const DV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const isDoor = c => c === 'D' || /^[1-9]$/.test(c) || c.length > 1;

// g: { w, h, walk(x,y), edge(x,y,d) } — edge는 엔진 경계 문자('.', '#', 'D', 'G', 숫자 문)
function gridMetrics(g) {
  const parent = new Map();
  const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const union = (a, b) => { parent.set(find(a), find(b)); };
  let cells = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.walk(x, y)) { parent.set(y * g.w + x, y * g.w + x); cells++; }
  const doors = [];
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!g.walk(x, y)) continue;
    for (const d of ['E', 'S']) {
      const [dx, dy] = DV[d];
      if (!g.walk(x + dx, y + dy)) continue;
      const c = g.edge(x, y, d);
      const a = y * g.w + x, b = (y + dy) * g.w + x + dx;
      if (c === '.') union(a, b);
      else if (isDoor(c)) doors.push([a, b]);
    }
  }
  const regions = new Set([...parent.keys()].map(find));
  const deg = new Map([...regions].map(r => [r, 0]));
  const p2 = new Map([...regions].map(r => [r, r]));
  const f2 = k => { while (p2.get(k) !== k) k = p2.get(k); return k; };
  for (const [a, b] of doors) {
    const ra = find(a), rb = find(b);
    deg.set(ra, deg.get(ra) + 1); deg.set(rb, deg.get(rb) + 1);
    p2.set(f2(ra), f2(rb));
  }
  const comps = new Set([...regions].map(f2)).size;
  let maxRun = 0;
  for (let y = 0; y < g.h; y++) {
    let run = 0;
    for (let x = 0; x < g.w; x++) { run = g.walk(x, y) ? (run && g.edge(x - 1, y, 'E') === '.' ? run + 1 : 1) : 0; maxRun = Math.max(maxRun, run); }
  }
  for (let x = 0; x < g.w; x++) {
    let run = 0;
    for (let y = 0; y < g.h; y++) { run = g.walk(x, y) ? (run && g.edge(x, y - 1, 'S') === '.' ? run + 1 : 1) : 0; maxRun = Math.max(maxRun, run); }
  }
  return {
    cells,
    regions: regions.size,
    doors: doors.length,
    loops: doors.length - regions.size + comps,
    deadEnds: [...deg.values()].filter(v => v === 1).length,
    maxRun,
  };
}

// 건축 데이터의 층 (tools/arch/building.js의 ArchFloor)
const floorMetrics = fl => gridMetrics({ w: fl.w, h: fl.h, walk: (x, y) => fl.passable(x, y), edge: (x, y, d) => fl.edgeChar(x, y, d) });

// 엔진 맵 텍스트
function asciiMetrics(text) {
  const g = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
  const w = (g[0].length - 1) / 2, h = (g.length - 1) / 2;
  const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  return gridMetrics({
    w, h,
    walk: (x, y) => inb(x, y) && g[2 * y + 1][2 * x + 1] !== 'X',
    edge: (x, y, d) => g[2 * y + 1 + DV[d][1]][2 * x + 1 + DV[d][0]],
  });
}

function folderMetrics(dir) {
  const sc = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'scenario.json'), 'utf8'));
  return Object.entries(sc.floors).map(([fid, f]) => ({ floor: fid, ...asciiMetrics(fs.readFileSync(path.join(dir, f.map), 'utf8')) }));
}

if (require.main === module) {
  const dirs = process.argv.slice(2);
  if (!dirs.length) { console.error('사용법: node tools/arch/metrics.js <시나리오 폴더> ...'); process.exit(2); }
  console.log('폴더'.padEnd(28) + '층'.padEnd(5) + ['칸', '구역', '문', '고리', '막다른', '직선'].map(s => s.padStart(6)).join(''));
  for (const d of dirs) {
    for (const m of folderMetrics(d)) {
      console.log(path.basename(path.resolve(d)).padEnd(28) + m.floor.padEnd(5) + [m.cells, m.regions, m.doors, m.loops, m.deadEnds, m.maxRun].map(v => String(v).padStart(6)).join(''));
    }
  }
}

module.exports = { gridMetrics, floorMetrics, asciiMetrics, folderMetrics };
