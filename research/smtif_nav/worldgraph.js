'use strict';
// 월드 그래프: 걷기 + 계단 + 워프 (방향 그래프). 연구용 — 엔진·생성기 코드와 독립.
//   node worldgraph.js <world_cells.json> <transitions.json> <directed_doors.json> <출력 json>
//
// 노드
//   0..N-1      칸. 계단·워프 칸이면 "밟는 순간 발동"하는 노드 (나가는 간선은 순간이동 하나)
//   N..         계단·워프 칸 위에 "도착해서 서 있는" 노드 (워프 도착지가 다른 패드일 때). 여기서는 걸어 나갈 수 있다
// 간선
//   걷기 1걸음, 순간이동 0걸음 (밟는 걸음은 이미 셌다)
//   계단: source → arrival (anchor 옆 칸, 레코드의 arrival)
//   워프: source → anchor (방향 있음)
// 걷기 가정
//   dir     내 쪽 면이 0/3이면 나갈 수 있다 (기본, 일방통행 반영)
//   strict  양쪽 면이 모두 0/3 (일방통행 경계는 벽)
//   loose   한쪽만 0/3이어도 양방향
// 구역(region)을 넘는 걷기도 허용한다 (같은 128×64 판 위의 이웃 칸).

const fs = require('fs');
const [cellsPath, transPath, doorsPath, outPath] = process.argv.slice(2);
const cells = JSON.parse(fs.readFileSync(cellsPath, 'utf8'));
const trans = JSON.parse(fs.readFileSync(transPath, 'utf8'));
const doors = JSON.parse(fs.readFileSync(doorsPath, 'utf8'));
const W = 128, H = 64;
const DIRS = ['N', 'E', 'S', 'W'];
const DV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const OPP = { N: 'S', E: 'W', S: 'N', W: 'E' };

const tiles = [], tid = new Map();
for (const c of cells) if (!c.void) { tid.set(c.y * W + c.x, tiles.length); tiles.push(c); }
const N = tiles.length;
const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? undefined : tid.get(y * W + x));
const regionOf = i => tiles[i].region;
const rid = r => r.toString(16).toUpperCase().padStart(4, '0');

// 전이
const link = new Map();
for (const t of trans) {
  const s = at(t.source[0], t.source[1]);
  const tgt = t.type === 'stairs' ? t.arrival : t.anchor;
  link.set(s, { type: t.type, a: at(tgt[0], tgt[1]), rec: t });
}
const standOf = new Map();
let nNodes = N;
for (const s of [...link.keys()].sort((a, b) => a - b)) standOf.set(s, nNodes++);
const nodeTile = new Int32Array(nNodes);
for (let i = 0; i < N; i++) nodeTile[i] = i;
for (const [s, k] of standOf) nodeTile[k] = s;

// 계단 골방 문 = 계단 도착 칸에서 anchor(계단)를 가리키는 문 레코드. 나머지는 '특수 문'
const doorKey = (i, d) => i * 4 + DIRS.indexOf(d);
const stairDoor = new Set(), specialDoor = new Set();
const stairArrivals = new Map();
for (const t of trans) if (t.type === 'stairs') stairArrivals.set(at(t.arrival[0], t.arrival[1]) + ',' + at(t.anchor[0], t.anchor[1]), true);
const doorTypes = { stair: {}, special: {} };
for (const d of doors) {
  const i = at(d.coordinate[0], d.coordinate[1]);
  const [dx, dy] = DV[d.heading];
  const j = at(d.coordinate[0] + dx, d.coordinate[1] + dy);
  const isStair = stairArrivals.has(i + ',' + j);
  const set = isStair ? stairDoor : specialDoor;
  set.add(doorKey(i, d.heading));
  if (j !== undefined) set.add(doorKey(j, OPP[d.heading]));
  const bucket = isStair ? doorTypes.stair : doorTypes.special;
  bucket[d.type_id] = (bucket[d.type_id] || 0) + 1;
}

// ---------------------------------------------------------------- 그래프
// 평평한 배열: head[u]..head[u+1] 구간에 (to, w)
function build(o) {
  const lists = Array.from({ length: nNodes }, () => []);
  const active = i => {
    const L = link.get(i);
    if (!L || (o.disable && o.disable.has(i))) return false;
    return L.type === 'stairs' ? !!o.stairs : !!o.warps;
  };
  const walk = (i, from) => {
    const c = tiles[i];
    for (const d of DIRS) {
      const j = at(c.x + DV[d][0], c.y + DV[d][1]);
      if (j === undefined) continue;
      if (o.regionOnly && tiles[j].region !== c.region) continue;
      const a = c.edges[d], b = tiles[j].edges[OPP[d]];
      const pa = a === 0 || a === 3, pb = b === 0 || b === 3;
      let ok = o.mode === 'strict' ? pa && pb : o.mode === 'loose' ? pa || pb : pa;
      if (ok && o.closeSpecial && specialDoor.has(doorKey(i, d))) ok = false;
      if (ok && o.block && o.block(i, j)) ok = false;
      if (ok) lists[from].push(j, 1);
    }
  };
  for (let i = 0; i < N; i++) {
    if (active(i)) {
      const L = link.get(i);
      lists[i].push(active(L.a) ? standOf.get(L.a) : L.a, 0);
      walk(i, standOf.get(i));
    } else {
      walk(i, i);
      if (standOf.has(i)) walk(i, standOf.get(i));
    }
  }
  const head = new Int32Array(nNodes + 1);
  let m = 0;
  for (let u = 0; u < nNodes; u++) { head[u] = m; m += lists[u].length / 2; }
  head[nNodes] = m;
  const to = new Int32Array(m), w = new Uint8Array(m);
  let k = 0;
  for (let u = 0; u < nNodes; u++) for (let t = 0; t < lists[u].length; t += 2) { to[k] = lists[u][t]; w[k] = lists[u][t + 1]; k++; }
  return { head, to, w, active };
}

function reverse(G) {
  const cnt = new Int32Array(nNodes + 1);
  for (let k = 0; k < G.to.length; k++) cnt[G.to[k] + 1]++;
  for (let u = 0; u < nNodes; u++) cnt[u + 1] += cnt[u];
  const head = cnt.slice(), to = new Int32Array(G.to.length), w = new Uint8Array(G.to.length), pos = cnt.slice();
  for (let u = 0; u < nNodes; u++) for (let k = G.head[u]; k < G.head[u + 1]; k++) { const v = G.to[k]; to[pos[v]] = u; w[pos[v]] = G.w[k]; pos[v]++; }
  return { head, to, w };
}

// 0-1 BFS. 결과 dist(-1=도달 불가), left(최단 경로가 시작 구역을 벗어났는지)
function bfs01(G, sources, opt = {}) {
  const dist = new Int32Array(nNodes).fill(-1);
  const left = opt.track ? new Uint8Array(nNodes) : null;
  const r0 = opt.track ? opt.region : 0;
  const dq = new Int32Array(nNodes * 4);
  let h = nNodes * 2, t = nNodes * 2;
  for (const s of sources) { dist[s] = 0; dq[t++] = s; }
  const done = new Uint8Array(nNodes);
  while (h < t) {
    const u = dq[h++];
    if (done[u]) continue;
    done[u] = 1;
    for (let k = G.head[u]; k < G.head[u + 1]; k++) {
      const v = G.to[k], nd = dist[u] + G.w[k];
      if (opt.blockEdge && opt.blockEdge(u, v)) continue;
      if (dist[v] < 0 || nd < dist[v]) {
        dist[v] = nd;
        if (left) left[v] = left[u] | (regionOf(nodeTile[v]) !== r0 ? 1 : 0);
        if (G.w[k] === 0) dq[--h] = v; else dq[t++] = v;
      }
    }
  }
  return { dist, left };
}

// 강연결 성분 (반복형 Tarjan)
function scc(G) {
  const index = new Int32Array(nNodes).fill(-1), low = new Int32Array(nNodes), comp = new Int32Array(nNodes).fill(-1);
  const onStack = new Uint8Array(nNodes), stack = [];
  let idx = 0, nc = 0;
  for (let s = 0; s < nNodes; s++) {
    if (index[s] >= 0) continue;
    const call = [[s, G.head[s]]];
    index[s] = low[s] = idx++; stack.push(s); onStack[s] = 1;
    while (call.length) {
      const fr = call[call.length - 1], u = fr[0];
      if (fr[1] < G.head[u + 1]) {
        const v = G.to[fr[1]++];
        if (index[v] < 0) { index[v] = low[v] = idx++; stack.push(v); onStack[v] = 1; call.push([v, G.head[v]]); }
        else if (onStack[v]) low[u] = Math.min(low[u], index[v]);
      } else {
        call.pop();
        if (call.length) { const p = call[call.length - 1][0]; low[p] = Math.min(low[p], low[u]); }
        if (low[u] === index[u]) { let v; do { v = stack.pop(); onStack[v] = 0; comp[v] = nc; } while (v !== u); nc++; }
      }
    }
  }
  return { comp, count: nc };
}

function wcc(G) {
  const R = reverse(G), comp = new Int32Array(nNodes).fill(-1);
  let k = 0;
  for (let s = 0; s < nNodes; s++) {
    if (comp[s] >= 0) continue;
    comp[s] = k; const q = [s];
    for (let h = 0; h < q.length; h++) {
      const u = q[h];
      for (const g of [G, R]) for (let e = g.head[u]; e < g.head[u + 1]; e++) { const v = g.to[e]; if (comp[v] < 0) { comp[v] = k; q.push(v); } }
    }
    k++;
  }
  return { comp, count: k };
}

const q = (a, p) => { if (!a.length) return null; const s = Float64Array.from(a).sort(), i = (s.length - 1) * p, k = Math.floor(i); return s[k] + (s[Math.min(k + 1, s.length - 1)] - s[k]) * (i - k); };
const dist5 = a => ({ n: a.length, q25: q(a, .25), median: q(a, .5), q75: q(a, .75), q90: q(a, .9), max: a.length ? a.reduce((x, y) => (y > x ? y : x), -Infinity) : null });

// ---------------------------------------------------------------- 1. 연결 성분과 강연결 성분
const VARIANTS = {
  walk: { mode: 'dir' },
  walkStairs: { mode: 'dir', stairs: true },
  full: { mode: 'dir', stairs: true, warps: true },
  fullStrict: { mode: 'strict', stairs: true, warps: true },
  fullLoose: { mode: 'loose', stairs: true, warps: true },
  fullSpecialClosed: { mode: 'dir', stairs: true, warps: true, closeSpecial: true },
};
const sizeClass = new Map();
{ const cnt = new Map(); for (const t of tiles) cnt.set(t.region, (cnt.get(t.region) || 0) + 1); for (const [r, n] of cnt) sizeClass.set(r, n <= 32 ? 'S' : n <= 96 ? 'M' : 'L'); }

const stairDoorRecords = Object.values(doorTypes.stair).reduce((a, b) => a + b, 0);
const out = { tiles: N, transitions: { stairs: 0, warp: 0 }, doors: { records: doors.length, stairCloset: stairDoorRecords, special: doors.length - stairDoorRecords, types: doorTypes } };
for (const L of link.values()) out.transitions[L.type]++;

const graphs = {};
out.components = {};
let mainSccFull = null, sccFull = null;
for (const [name, o] of Object.entries(VARIANTS)) {
  const G = build(o); graphs[name] = G;
  const S = scc(G), Wc = wcc(G);
  // 칸 단위: 칸 노드(발동 노드 포함)만 센다
  const sccTiles = new Map(), wccTiles = new Map();
  for (let i = 0; i < N; i++) { sccTiles.set(S.comp[i], (sccTiles.get(S.comp[i]) || 0) + 1); wccTiles.set(Wc.comp[i], (wccTiles.get(Wc.comp[i]) || 0) + 1); }
  let main = -1, best = 0;
  for (const [c, n] of sccTiles) if (n > best) { best = n; main = c; }
  const mainNode = [...Array(N).keys()].find(i => S.comp[i] === main);
  const fwd = bfs01(G, [mainNode]).dist, bwd = bfs01(reverse(G), [mainNode]).dist;
  let down = 0, up = 0, detached = 0;
  const regMain = new Map();
  for (let i = 0; i < N; i++) {
    const inMain = S.comp[i] === main;
    if (!inMain) { if (fwd[i] >= 0) down++; else if (bwd[i] >= 0) up++; else detached++; }
    const r = regionOf(i); if (!regMain.has(r)) regMain.set(r, [0, 0]); regMain.get(r)[0]++; if (inMain) regMain.get(r)[1]++;
  }
  const regShares = [...regMain.values()].map(([n, m]) => m / n);
  out.components[name] = {
    wcc: wccTiles.size, scc: sccTiles.size, sccMulti: [...sccTiles.values()].filter(n => n > 1).length,
    mainTiles: best, mainShare: best / N, downstream: down, upstream: up, detached,
    regionsFullyInMain: regShares.filter(s => s === 1).length, regionsMostlyInMain: regShares.filter(s => s >= 0.9).length,
    regionsOutsideMain: regShares.filter(s => s === 0).length,
  };
  if (name === 'full') { mainSccFull = main; sccFull = S; out.regionMainShare = Object.fromEntries([...regMain].map(([r, [n, m]]) => [rid(r), +(m / n).toFixed(3)])); }
}

// 약연결 덩어리(게임 구간)별: 그 안의 강연결 구조
{
  const Wc = wcc(graphs.full);
  const sec = new Map();
  for (let i = 0; i < N; i++) {
    const w = Wc.comp[i];
    if (!sec.has(w)) sec.set(w, { tiles: 0, regions: new Set(), scc: new Map() });
    const S = sec.get(w); S.tiles++; S.regions.add(regionOf(i)); S.scc.set(sccFull.comp[i], (S.scc.get(sccFull.comp[i]) || 0) + 1);
  }
  out.sections = [...sec.values()].filter(S => S.tiles >= 10).sort((a, b) => b.tiles - a.tiles).map(S => {
    const sizes = [...S.scc.values()].sort((a, b) => b - a);
    return { tiles: S.tiles, regions: S.regions.size, scc: sizes.length, mainShare: +(sizes[0] / S.tiles).toFixed(3), outsideMainTiles: S.tiles - sizes[0] };
  });
  const big = out.sections.filter(s => s.regions >= 2);
  out.sectionSummary = { sections: out.sections.length, multiRegion: big.length, tilesInSections: big.reduce((a, s) => a + s.tiles, 0), tilesOutsideSectionMain: big.reduce((a, s) => a + s.outsideMainTiles, 0) };
}
// 특수 문 하나씩 닫아 보기: 닫으면 문 양쪽이 서로 오갈 수 없게 되는가 (관문형)
{
  const Gf = graphs.full;
  const seen = new Set(); const rows = [];
  for (const d of doors) {
    const i = at(d.coordinate[0], d.coordinate[1]);
    if (!specialDoor.has(doorKey(i, d.heading))) continue;
    const [dx, dy] = DV[d.heading]; const j = at(d.coordinate[0] + dx, d.coordinate[1] + dy);
    if (j === undefined) continue;
    const key = Math.min(i, j) + ',' + Math.max(i, j); if (seen.has(key)) continue; seen.add(key);
    const ni = Gf.active(i) ? standOf.get(i) : i, nj = Gf.active(j) ? standOf.get(j) : j;
    const blockEdge = (a, b) => (nodeTile[a] === i && b === j) || (nodeTile[a] === j && b === i);
    const ab = bfs01(Gf, [ni], { blockEdge }).dist[j], ba = bfs01(Gf, [nj], { blockEdge }).dist[i];
    const before = bfs01(Gf, [ni]).dist[j] >= 0 && bfs01(Gf, [nj]).dist[i] >= 0;
    // 닫았을 때 떨어져 나가는 쪽: 한쪽에서만 닿는 칸 수 중 작은 값
    const Ri = bfs01(Gf, [ni], { blockEdge }).dist, Rj = bfs01(Gf, [nj], { blockEdge }).dist;
    let onlyI = 0, onlyJ = 0, cutTrans = 0;
    for (let t = 0; t < N; t++) { const a = Ri[t] >= 0, b = Rj[t] >= 0; if (a && !b) onlyI++; if (b && !a) onlyJ++; }
    const cut = Math.min(onlyI, onlyJ);
    rows.push({ type: d.type_id, gate: before && (ab < 0 || ba < 0), cut, detour: before && ab >= 0 && ba >= 0 ? Math.max(ab, ba) - 1 : null, usable: before });
  }
  const usable = rows.filter(r => r.usable);
  const gates = usable.filter(r => r.gate);
  out.specialDoors = { pairs: rows.length, usable: usable.length, gate: gates.length, detour: dist5(usable.filter(r => r.detour != null).map(r => r.detour)),
    cut: dist5(gates.map(r => r.cut)), cutBins: { '0': gates.filter(r => r.cut === 0).length, '1-5': gates.filter(r => r.cut >= 1 && r.cut <= 5).length, '6-30': gates.filter(r => r.cut > 5 && r.cut <= 30).length, '31-200': gates.filter(r => r.cut > 30 && r.cut <= 200).length, '>200': gates.filter(r => r.cut > 200).length },
    byType: Object.fromEntries([...new Set(rows.map(r => r.type))].sort((a, b) => a - b).map(t => [t, { n: rows.filter(r => r.type === t).length, gate: rows.filter(r => r.type === t && r.gate).length }])) };
}

// 구역 안 걷기 조각(dir, 구역 안만)이 월드에서 어떻게 이어지나
{
  const Gw = build({ mode: 'dir', regionOnly: true });
  const Wc = wcc(Gw);
  const pieces = new Map(); // piece → {region, tiles, trans, inMain}
  for (let i = 0; i < N; i++) {
    const p = Wc.comp[i];
    if (!pieces.has(p)) pieces.set(p, { region: regionOf(i), tiles: 0, trans: 0, inMain: 0 });
    const P = pieces.get(p); P.tiles++; if (link.has(i)) P.trans++; if (sccFull.comp[i] === mainSccFull) P.inMain++;
  }
  const P = [...pieces.values()].filter(p => p.tiles >= 2);
  out.pieces = {
    pieces: P.length, piecesWithoutTransition: P.filter(p => p.trans === 0).length,
    piecesWithoutTransitionInMain: P.filter(p => p.trans === 0 && p.inMain === p.tiles).length,
    piecesMainShare: P.filter(p => p.inMain === p.tiles).length / P.length,
    tilesInTransitionlessPieces: P.filter(p => p.trans === 0).reduce((a, p) => a + p.tiles, 0),
  };
}

// ---------------------------------------------------------------- 2. 워프·일방통행으로 줄어드는 거리
const G = graphs.full;
const Rfull = reverse(G);
const approachOf = i => { const s = []; for (let k = Rfull.head[i]; k < Rfull.head[i + 1]; k++) if (Rfull.w[k] === 1) s.push(Rfull.to[k]); return s; };
const targetSetOf = (Gx, i) => {
  const L = link.get(i);
  const tgt = Gx.active(L.a) ? standOf.get(L.a) : L.a;
  const set = new Set([tgt]);
  if (tgt >= N) for (let k = Gx.head[tgt]; k < Gx.head[tgt + 1]; k++) set.add(Gx.to[k]); // 패드에서 내려선 칸
  return set;
};
const nearest = (dist, set) => { let b = -1; for (const v of set) if (dist[v] >= 0 && (b < 0 || dist[v] < b)) b = dist[v]; return b; };

const warpRows = [];
for (const [i, L] of link) {
  if (L.type !== 'warp') continue;
  const ap = approachOf(i);
  if (!ap.length) { warpRows.push({ src: i, reachable: false }); continue; }
  const tset = targetSetOf(G, i);
  const dWith = nearest(bfs01(G, ap).dist, tset);
  const Gx = build({ mode: 'dir', stairs: true, warps: true, disable: new Set([i]) });
  const tset2 = new Set([...tset].map(v => (v >= N && !Gx.active(nodeTile[v]) ? nodeTile[v] : v)));
  const dWo = nearest(bfs01(Gx, ap).dist, tset2);
  const srcInMain = sccFull.comp[i] === mainSccFull;
  warpRows.push({ src: i, region: rid(regionOf(i)), cross: regionOf(L.a) !== regionOf(i), padArrival: link.has(L.a), dWith, dWithout: dWo, essential: dWo < 0, gain: dWo >= 0 ? dWo - dWith : null, srcInMain, sizeClass: sizeClass.get(regionOf(i)) });
}

// 일방통행: 내 쪽 면은 0/3인데 상대 쪽 면은 아닌 경계 (면 기준)
const onewayRows = [];
for (let u = 0; u < N; u++) {
  const c = tiles[u];
  for (const d of DIRS) {
    const v = at(c.x + DV[d][0], c.y + DV[d][1]);
    if (v === undefined) continue;
    const a = c.edges[d], b = tiles[v].edges[OPP[d]];
    if (!((a === 0 || a === 3) && !(b === 0 || b === 3))) continue;
    const from = G.active(u) ? standOf.get(u) : u;
    const vNode = G.active(v) ? standOf.get(v) : v;
    const blockEdge = (x, y) => x === from && y === v;
    const dWo = bfs01(G, [from], { blockEdge }).dist[v];
    const back = bfs01(G, [vNode]).dist[from];
    onewayRows.push({ u, v, cross: regionOf(u) !== regionOf(v), region: rid(regionOf(u)), dWithout: dWo, essential: dWo < 0, gain: dWo >= 0 ? dWo - 1 : null, back, noReturn: back < 0, srcInMain: sccFull.comp[u] === mainSccFull, sizeClass: sizeClass.get(regionOf(u)) });
  }
}

// 층 입구(계단 도착 칸) 사이 이동 거리: 가정별 비교
const entries = [];
for (const [i, L] of link) if (L.type === 'stairs') entries.push(L.a);
const uniqEntries = [...new Set(entries)];
const Gno = graphs.walkStairs, Gstrict = graphs.fullStrict;
const Ggeo = build({ mode: 'loose', regionOnly: true }); // 그려진 도면 그대로 (구역 안, 워프·계단 없음)
const crossWarps = new Set([...link].filter(([i, L]) => L.type === 'warp' && regionOf(L.a) !== regionOf(i)).map(([i]) => i));
const GinWalk = build({ mode: 'dir', regionOnly: true });                                   // 층 안 걷기만 (워프 칸은 바닥)
const GinWarp = build({ mode: 'dir', regionOnly: true, warps: true, disable: crossWarps });  // 층 안 걷기 + 같은 층 워프
const odRows = [];
for (const e of uniqEntries) {
  const r = regionOf(e);
  const dF = bfs01(G, [e], { track: true, region: r }), dN = bfs01(Gno, [e]).dist, dS = bfs01(Gstrict, [e]).dist, dG = bfs01(Ggeo, [e]).dist;
  const dIW = bfs01(GinWalk, [e]).dist, dIP = bfs01(GinWarp, [e]).dist;
  for (const f of uniqEntries) {
    if (f === e || regionOf(f) !== r) continue;
    odRows.push({ region: rid(r), sizeClass: sizeClass.get(r), full: dF.dist[f], leftFloor: dF.left[f] === 1, noWarp: dN[f], noOneway: dS[f], geo: dG[f], inWalk: dIW[f], inWarp: dIP[f] });
  }
}

// ---------------------------------------------------------------- 3. 층간 귀환
const returnRows = [];
for (const [i, L] of link) {
  const ap = approachOf(i);
  if (!ap.length) continue;
  const tgt = G.active(L.a) ? standOf.get(L.a) : L.a;
  const d = bfs01(G, [tgt]).dist;
  const back = nearest(d, new Set(ap));
  let backFloor = -1;
  for (let j = 0; j < N; j++) if (regionOf(j) === regionOf(i) && d[j] >= 0 && (backFloor < 0 || d[j] < backFloor)) backFloor = d[j];
  returnRows.push({ type: L.type, cross: regionOf(L.a) !== regionOf(i), back, backFloor, srcInMain: sccFull.comp[i] === mainSccFull, sizeClass: sizeClass.get(regionOf(i)), region: rid(regionOf(i)) });
}

// ---------------------------------------------------------------- 4. 도면상 연결 vs 실제 경로 (같은 구역 칸 쌍, 순서쌍)
//   drawn   도면: 구역 안, 한쪽만 열려도 양방향, 워프·계단 없음
//   inWalk  실제 층 안 걷기 (일방통행 반영, 워프 칸은 바닥)
//   inWarp  층 안 걷기 + 같은 층 워프 (워프는 밟으면 발동)
//   full    계단·모든 워프 포함 (다른 층을 거쳐도 됨)
const geoRows = { S: newAgg(), M: newAgg(), L: newAgg(), all: newAgg() };
function newAgg() { return { pairs: 0, drawn: 0, drawnWalk: 0, drawnNeedWarp: 0, drawnNeedOtherFloor: 0, drawnUnreach: 0, notDrawnWarp: 0, notDrawnOtherFloor: 0, notDrawnUnreach: 0, stretchWalk: [], stretchFull: [], walkLonger2: 0 }; }
{
  const byRegion = new Map();
  for (let i = 0; i < N; i++) { if (link.has(i)) continue; const r = regionOf(i); if (!byRegion.has(r)) byRegion.set(r, []); byRegion.get(r).push(i); }
  for (const [r, list] of byRegion) {
    const sc = sizeClass.get(r);
    for (const u of list) {
      const F = bfs01(G, [u]).dist, Dg = bfs01(Ggeo, [u]).dist, IW = bfs01(GinWalk, [u]).dist, IP = bfs01(GinWarp, [u]).dist;
      for (const v of list) {
        if (v === u) continue;
        for (const a of [geoRows[sc], geoRows.all]) {
          a.pairs++;
          if (Dg[v] >= 0) {
            a.drawn++;
            if (IW[v] >= 0) { a.drawnWalk++; if (a.stretchWalk.length < 500000) a.stretchWalk.push(IW[v] / Dg[v]); if (IW[v] >= 2 * Dg[v]) a.walkLonger2++; }
            else if (IP[v] >= 0) a.drawnNeedWarp++;
            else if (F[v] >= 0) a.drawnNeedOtherFloor++;
            else a.drawnUnreach++;
            if (F[v] >= 0 && a.stretchFull.length < 500000) a.stretchFull.push(F[v] / Dg[v]);
          } else {
            if (IP[v] >= 0) a.notDrawnWarp++;
            else if (F[v] >= 0) a.notDrawnOtherFloor++;
            else a.notDrawnUnreach++;
          }
        }
      }
    }
  }
}
for (const k of Object.keys(geoRows)) { const a = geoRows[k]; a.stretchWalk = dist5(a.stretchWalk); a.stretchFull = dist5(a.stretchFull); }

// ---------------------------------------------------------------- 요약
const sum = a => a.reduce((x, y) => x + y, 0);
const groupBy = (rows, f) => { const m = {}; for (const r of rows) (m[f(r)] = m[f(r)] || []).push(r); return m; };
out.warps = {
  total: warpRows.length,
  sameRegion: warpRows.filter(r => !r.cross).length, cross: warpRows.filter(r => r.cross).length,
  padArrival: warpRows.filter(r => r.padArrival).length,
  unreachableSource: warpRows.filter(r => r.reachable === false).length,
  essential: warpRows.filter(r => r.essential).length,
  shortcut: warpRows.filter(r => r.gain > 0).length,
  noGain: warpRows.filter(r => r.gain === 0).length,
  gain: dist5(warpRows.filter(r => r.gain > 0).map(r => r.gain)),
  bySize: Object.fromEntries(Object.entries(groupBy(warpRows.filter(r => r.sizeClass), r => r.sizeClass)).map(([k, v]) => [k, { n: v.length, essential: v.filter(r => r.essential).length, shortcut: v.filter(r => r.gain > 0).length, gainMedian: q(v.filter(r => r.gain > 0).map(r => r.gain), .5) }])),
};
// 워프 짝: A→B와 B→A가 모두 있는가 (패드 쌍)
{
  const pairs = new Set();
  for (const t of trans) if (t.type === 'warp') pairs.add(t.source.join(',') + '>' + t.anchor.join(','));
  let recip = 0; for (const t of trans) if (t.type === 'warp' && pairs.has(t.anchor.join(',') + '>' + t.source.join(','))) recip++;
  out.warps.reciprocalRecords = recip;
  const isRecip = t => pairs.has(t.anchor.join(',') + '>' + t.source.join(','));
  const recBySrc = new Map(trans.filter(t => t.type === 'warp').map(t => [at(t.source[0], t.source[1]), t]));
  const xt = {};
  for (const r of warpRows) { const k = (isRecip(recBySrc.get(r.src)) ? 'pair' : 'oneWay') + '/' + (r.cross ? 'cross' : 'same') + '/' + (r.essential ? 'essential' : r.gain > 0 ? 'shortcut' : 'none'); xt[k] = (xt[k] || 0) + 1; }
  out.warps.crosstab = xt;
  const deadEndSrc = warpRows.filter(r => { const c = tiles[r.src]; return DIRS.filter(d => c.edges[d] === 0 || c.edges[d] === 3).length === 1; }).length;
  out.warps.inClosets = deadEndSrc;
}
out.oneways = {
  total: onewayRows.length,
  essential: onewayRows.filter(r => r.essential).length,
  shortcut: onewayRows.filter(r => r.gain > 0).length,
  noReturn: onewayRows.filter(r => r.noReturn).length,
  gain: dist5(onewayRows.filter(r => r.gain > 0).map(r => r.gain)),
  bySize: Object.fromEntries(Object.entries(groupBy(onewayRows, r => r.sizeClass)).map(([k, v]) => [k, { n: v.length, essential: v.filter(r => r.essential).length, noReturn: v.filter(r => r.noReturn).length, gainMedian: q(v.filter(r => r.gain > 0).map(r => r.gain), .5), gainQ90: q(v.filter(r => r.gain > 0).map(r => r.gain), .9) }])),
};
const odSummary = rows => {
  const ok = rows.filter(r => r.full >= 0);
  const ratio = (k) => ok.filter(r => r[k] >= 0 && r.full > 0).map(r => r[k] / r.full);
  return {
    pairs: rows.length, reachable: ok.length,
    leftFloor: ok.filter(r => r.leftFloor).length,
    full: dist5(ok.map(r => r.full)),
    noWarpUnreachable: ok.filter(r => r.noWarp < 0).length, noWarpLonger: ok.filter(r => r.noWarp > r.full).length, noWarpRatio: dist5(ratio('noWarp').filter(x => x > 1)),
    noOnewayUnreachable: ok.filter(r => r.noOneway < 0).length, noOnewayLonger: ok.filter(r => r.noOneway > r.full).length, noOnewayShorter: ok.filter(r => r.noOneway >= 0 && r.noOneway < r.full).length,
    geoUnreachable: ok.filter(r => r.geo < 0).length, geoShorter: ok.filter(r => r.geo >= 0 && r.geo < r.full).length,
    geoStretch: dist5(ok.filter(r => r.geo > 0).map(r => r.full / r.geo)),
    unreachableButGeo: rows.filter(r => r.full < 0 && r.geo >= 0).length,
    inFloorWalk: ok.filter(r => r.inWalk >= 0).length,
    inFloorNeedWarp: ok.filter(r => r.inWalk < 0 && r.inWarp >= 0).length,
    needOtherFloor: ok.filter(r => r.inWarp < 0).length,
    otherFloorShorter: ok.filter(r => r.inWarp >= 0 && r.full < r.inWarp).length,
  };
};
out.entryRoutes = { all: odSummary(odRows), ...Object.fromEntries(Object.entries(groupBy(odRows, r => r.sizeClass)).map(([k, v]) => [k, odSummary(v)])) };
const retSummary = rows => ({
  n: rows.length, returnable: rows.filter(r => r.back >= 0).length,
  immediate: rows.filter(r => r.back >= 0 && r.back <= 2).length,
  floorReturnable: rows.filter(r => r.backFloor >= 0).length,
  back: dist5(rows.filter(r => r.back > 2).map(r => r.back)),
  noReturnInMain: rows.filter(r => r.back < 0 && r.srcInMain).length,
});
out.returns = {
  stairs: retSummary(returnRows.filter(r => r.type === 'stairs')),
  warpSame: retSummary(returnRows.filter(r => r.type === 'warp' && !r.cross)),
  warpCross: retSummary(returnRows.filter(r => r.type === 'warp' && r.cross)),
};
out.geometry = geoRows;
fs.writeFileSync(outPath, JSON.stringify({ summary: out, warpRows, onewayRows, returnRows }, null, 1));
console.log(JSON.stringify(out, null, 1));
