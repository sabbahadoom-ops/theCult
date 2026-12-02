'use strict';
// node run.js <world_cells.json> <charming-wright 폴더> <412호 시나리오 폴더> <생성 견본 폴더> <출력 json>
const fs = require('fs');
const path = require('path');
const { navAnalyze, oneWayAnalyze } = require('./navgraph');

const [cellsPath, cwDir, heDir, genDir, outPath] = process.argv.slice(2);
const { gridMetrics } = require(path.resolve(cwDir, 'tools/arch/metrics.js'));
const DV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const OPP = { N: 'S', E: 'W', S: 'N', W: 'E' };

// ---------------------------------------------------------------- SMT if 구역
const POINT = new Set([1, 2, 5, 6, 7, 10, 11, 23, 24, 64]); // 막다른 칸에 홀로 있는 속성 (의미 미해석)
const AREA = new Set([3, 17, 18, 19, 20, 21, 22, 128, 144]); // 덩어리로 퍼진 속성 (의미 미해석)
function smtMaps(file) {
  const cells = JSON.parse(fs.readFileSync(file, 'utf8'));
  const by = new Map();
  for (const c of cells) if (!c.void) { if (!by.has(c.region)) by.set(c.region, []); by.get(c.region).push(c); }
  const out = [];
  for (const [rid, list] of [...by].sort((a, b) => a[0] - b[0])) {
    const x0 = Math.min(...list.map(c => c.x)), y0 = Math.min(...list.map(c => c.y));
    const w = Math.max(...list.map(c => c.x)) - x0 + 1, h = Math.max(...list.map(c => c.y)) - y0 + 1;
    const grid = new Map(list.map(c => [(c.y - y0) * w + (c.x - x0), c]));
    const get = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? undefined : grid.get(y * w + x));
    const code = v => (v === 0 ? 'open' : v === 3 ? 'door' : 'wall');
    const g = {
      w, h,
      walk: (x, y) => !!get(x, y),
      face: (x, y, d) => code(get(x, y).edges[d]),
      tag: (x, y) => {
        const a = get(x, y).attribute, lo = a & 63;
        if (lo === 8 || lo === 9) return 'stair';
        if (lo === 14 || lo === 15) return 'warp';
        if (POINT.has(a)) return 'event';
        return null;
      },
    };
    // 구역 그래프용 경계 문자 (metrics.js 형식)
    g.edgeChar = (x, y, d) => {
      const n = get(x + DV[d][0], y + DV[d][1]);
      if (!get(x, y) || !n) return '#';
      const a = get(x, y).edges[d], b = n.edges[OPP[d]];
      if ((a === 0 || a === 3) && (b === 0 || b === 3)) return a === 3 || b === 3 ? 'D' : '.';
      return '#';
    };
    const attrs = {};
    for (const c of list) attrs[c.attribute] = (attrs[c.attribute] || 0) + 1;
    out.push({ source: 'smt', id: rid.toString(16).toUpperCase().padStart(4, '0'), g, extra: {
      areaTiles: list.filter(c => AREA.has(c.attribute)).length,
      areaKinds: new Set(list.filter(c => AREA.has(c.attribute)).map(c => c.attribute)).size,
      pointTiles: list.filter(c => POINT.has(c.attribute)).length,
      attr16: list.filter(c => c.attribute === 16).length,
    } });
  }
  return out;
}

// ---------------------------------------------------------------- 엔진 맵 (412호, 생성기 v2)
function engineMap(text, floorDef) {
  const L = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
  const w = (L[0].length - 1) / 2, h = (L.length - 1) / 2;
  const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const cell = (x, y) => L[2 * y + 1][2 * x + 1];
  const edge = (x, y, d) => L[2 * y + 1 + DV[d][1]][2 * x + 1 + DV[d][0]];
  const trans = new Set(), events = new Set();
  for (const ev of Object.values(floorDef.events || {})) {
    if (!Array.isArray(ev.at)) continue;
    const k = ev.at[0] + ',' + ev.at[1];
    if (ev.kind === 'stairs' || ev.kind === 'elevator') trans.add(k); else events.add(k);
  }
  const oneway = {};
  for (const [id, d] of Object.entries(floorDef.doors || {})) if (d && d.type === 'oneway' && d.pass) oneway[id] = d.pass;
  const face = (x, y, d) => { const c = edge(x, y, d); return c === '.' ? 'open' : c === '#' || c === 'G' ? 'wall' : 'door'; };
  const g = {
    w, h,
    walk: (x, y) => inb(x, y) && cell(x, y) !== 'X',
    face,
    dirPass: (x, y, d) => { const c = edge(x, y, d); if (oneway[c]) return d === oneway[c]; return face(x, y, d) !== 'wall'; },
    tag: (x, y) => {
      const c = cell(x, y), k = x + ',' + y;
      if (trans.has(k) || c === 'A' || c === 'B' || c === 'E') return 'stair';
      if (events.has(k) || /[a-z]/.test(c)) return 'event';
      return null;
    },
    edgeChar: (x, y, d) => edge(x, y, d),
  };
  return { g, extra: { oneWayDoors: Object.keys(oneway).length } };
}
function scenarioMaps(dir, source, idPrefix) {
  const sc = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'scenario.json'), 'utf8'));
  const out = [];
  for (const [fid, f] of Object.entries(sc.floors)) {
    const p = path.join(dir, f.map);
    if (!fs.existsSync(p)) continue;
    const { g, extra } = engineMap(fs.readFileSync(p, 'utf8'), f);
    out.push({ source, id: idPrefix + fid, g, extra });
  }
  return out;
}

// ---------------------------------------------------------------- 실행
const maps = [
  ...smtMaps(cellsPath),
  ...scenarioMaps(heDir, '412', ''),
];
for (const d of fs.readdirSync(genDir).sort()) maps.push(...scenarioMaps(path.join(genDir, d), d.startsWith('hospital') ? 'v2-hospital' : 'v2-school', d + '/'));

const rows = [];
for (const m of maps) {
  const { g } = m;
  const strict = navAnalyze(g, 'strict');
  const loose = navAnalyze(g, 'loose');
  const dir = oneWayAnalyze(g, 'dir');
  const dirRev = oneWayAnalyze(g, 'dirRev');
  const region = gridMetrics({ w: g.w, h: g.h, walk: g.walk, edge: g.edgeChar });
  rows.push({ source: m.source, id: m.id, extra: m.extra, region, strict, loose, dir, dirRev });
}
fs.writeFileSync(outPath, JSON.stringify(rows));
console.log('maps', rows.length, Object.entries(rows.reduce((a, r) => (a[r.source] = (a[r.source] || 0) + 1, a), {})));
