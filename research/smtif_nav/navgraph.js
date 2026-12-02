'use strict';
// 탐색 그래프(Navigation Graph) 지표. 연구용 — 엔진·생성기 코드와 독립.
//
// 입력 g: {
//   w, h,
//   walk(x, y)            → 통행 후보 칸인가
//   face(x, y, d)         → 'open' | 'door' | 'wall'   (x,y 칸 쪽에서 본 d 방향 면)
//   dirPass?(x, y, d)     → 방향별 통행(선택). 없으면 face가 'wall'이 아니면 나갈 수 있다고 본다
//   tag(x, y)             → null | 'stair' | 'warp' | 'event'
// }
// 가정(mode):
//   strict  양쪽 면이 모두 열림/문일 때만 연결 (무방향)
//   loose   한쪽 면만 열림/문이어도 연결 (무방향, 상한)
//   dir     내 쪽 면이 열림/문이면 나갈 수 있음 (방향 그래프)
//   dirRev  반대 규약 (상대 쪽 면 기준) — SCC는 dir과 같고 거리만 다르다

const DIRS = ['N', 'E', 'S', 'W'];
const DV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const OPP = { N: 'S', E: 'W', S: 'N', W: 'E' };

function tiles(g) {
  const id = new Map(), xy = [];
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.walk(x, y)) { id.set(y * g.w + x, xy.length); xy.push([x, y]); }
  const at = (x, y) => (x < 0 || y < 0 || x >= g.w || y >= g.h ? undefined : id.get(y * g.w + x));
  return { xy, n: xy.length, at };
}

function adjacency(g, T, mode) {
  const out = Array.from({ length: T.n }, () => []);
  const dp = g.dirPass || ((x, y, d) => g.face(x, y, d) !== 'wall');
  for (let i = 0; i < T.n; i++) {
    const [x, y] = T.xy[i];
    for (const d of DIRS) {
      const nx = x + DV[d][0], ny = y + DV[d][1], j = T.at(nx, ny);
      if (j === undefined) continue;
      const a = g.face(x, y, d), b = g.face(nx, ny, OPP[d]);
      const pa = a !== 'wall', pb = b !== 'wall';
      let ok;
      if (mode === 'strict') ok = pa && pb;
      else if (mode === 'loose') ok = pa || pb;
      else if (mode === 'dir') ok = dp(x, y, d);
      else if (mode === 'dirRev') ok = dp(nx, ny, OPP[d]);
      if (ok) out[i].push({ v: j, d, door: a === 'door' || b === 'door', open: a === 'open' && b === 'open' });
    }
  }
  return out;
}

function components(adj) {
  const n = adj.length, comp = new Array(n).fill(-1);
  let k = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0) continue;
    comp[s] = k;
    const q = [s];
    for (let h = 0; h < q.length; h++) for (const e of adj[q[h]]) if (comp[e.v] < 0) { comp[e.v] = k; q.push(e.v); }
    k++;
  }
  return { comp, count: k };
}

// 방향 그래프의 강한 연결 요소 (Kosaraju, 반복형)
function scc(adj) {
  const n = adj.length, seen = new Array(n).fill(false), order = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const st = [[s, 0]]; seen[s] = true;
    while (st.length) {
      const top = st[st.length - 1];
      if (top[1] < adj[top[0]].length) {
        const v = adj[top[0]][top[1]++].v;
        if (!seen[v]) { seen[v] = true; st.push([v, 0]); }
      } else { order.push(top[0]); st.pop(); }
    }
  }
  const radj = Array.from({ length: n }, () => []);
  for (let u = 0; u < n; u++) for (const e of adj[u]) radj[e.v].push(u);
  const comp = new Array(n).fill(-1);
  let k = 0;
  for (let i = n - 1; i >= 0; i--) {
    const s = order[i];
    if (comp[s] >= 0) continue;
    comp[s] = k;
    const q = [s];
    for (let h = 0; h < q.length; h++) for (const v of radj[q[h]]) if (comp[v] < 0) { comp[v] = k; q.push(v); }
    k++;
  }
  return { comp, count: k };
}

function bfs(adj, sources, blocked) {
  const dist = new Array(adj.length).fill(-1), prev = new Array(adj.length).fill(-1);
  const q = [];
  for (const s of sources) { dist[s] = 0; q.push(s); }
  for (let h = 0; h < q.length; h++) {
    const u = q[h];
    for (const e of adj[u]) {
      if (dist[e.v] >= 0) continue;
      if (blocked && blocked(u, e.v)) continue;
      dist[e.v] = dist[u] + 1; prev[e.v] = u; q.push(e.v);
    }
  }
  return { dist, prev };
}

const median = a => { if (!a.length) return null; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const quant = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * p, k = Math.floor(i); return s[k] + (s[Math.min(k + 1, s.length - 1)] - s[k]) * (i - k); };
const sum = a => a.reduce((p, q) => p + q, 0);

// 열린(문 없는) 2×2 정사각형을 이루는 칸들을 하나의 '방' 노드로 묶는다
function rooms(T, adj) {
  const parent = T.xy.map((_, i) => i);
  const find = k => { while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; } return k; };
  const isOpen = (i, j) => adj[i].some(e => e.v === j && e.open);
  const inSq = new Array(T.n).fill(false);
  for (let i = 0; i < T.n; i++) {
    const [x, y] = T.xy[i];
    const j = T.at(x + 1, y), k = T.at(x, y + 1), l = T.at(x + 1, y + 1);
    if (j === undefined || k === undefined || l === undefined) continue;
    if (isOpen(i, j) && isOpen(i, k) && isOpen(j, l) && isOpen(k, l)) {
      for (const t of [j, k, l]) parent[find(t)] = find(i);
      inSq[i] = inSq[j] = inSq[k] = inSq[l] = true;
    }
  }
  return { find, inSq };
}

// 탐색 그래프 분석 (mode는 strict 또는 loose)
function navAnalyze(g, mode = 'strict') {
  const T = tiles(g);
  const adj = adjacency(g, T, mode);
  const { comp, count: ncomp } = components(adj);
  const tag = T.xy.map(([x, y]) => g.tag(x, y));

  // 노드 = 방(열린 2×2 묶음) 또는 칸 하나
  const R = rooms(T, adj);
  const nodeOf = new Array(T.n), nodes = [], rootNode = new Map();
  for (let i = 0; i < T.n; i++) {
    const r = R.inSq[i] ? R.find(i) : i;
    if (!rootNode.has(r)) { rootNode.set(r, nodes.length); nodes.push({ tiles: [], room: R.inSq[i], tags: { stair: 0, warp: 0, event: 0 } }); }
    const k = rootNode.get(r);
    nodeOf[i] = k; nodes[k].tiles.push(i);
    if (tag[i]) nodes[k].tags[tag[i]]++;
  }
  // 축약 그래프 (단순 그래프; 방 둘레의 평행 경계는 하나로)
  const nb = nodes.map(() => new Map()); // 이웃 노드 → [타일 경계 목록]
  let doorEdges = 0, tileEdges = 0;
  for (let i = 0; i < T.n; i++) for (const e of adj[i]) {
    if (i < e.v) { tileEdges++; if (e.door) doorEdges++; }
    const a = nodeOf[i], b = nodeOf[e.v];
    if (a === b) continue;
    if (!nb[a].has(b)) nb[a].set(b, []);
    nb[a].get(b).push([i, e.v]);
  }
  const deg = nb.map(m => m.size);
  const isTrans = k => nodes[k].tags.stair + nodes[k].tags.warp > 0;
  const isKey = k => deg[k] !== 2 || nodes[k].room || nodes[k].tags.stair + nodes[k].tags.warp + nodes[k].tags.event > 0;

  // 구간(segment): 열쇠 노드 사이의 차수 2 칸 사슬
  const segs = [], usedPair = new Set();
  const pairKey = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
  const keyFlag = nodes.map((_, k) => isKey(k));
  function walkFrom(k0, n1) {
    const chain = [k0];
    let prev = k0, cur = n1;
    usedPair.add(pairKey(prev, cur));
    while (!keyFlag[cur]) {
      chain.push(cur);
      let next = null;
      for (const t of nb[cur].keys()) if (t !== prev) { next = t; break; }
      if (next === null) break; // 이론상 없음
      if (usedPair.has(pairKey(cur, next)) && next !== k0) { /* 이미 걸은 사슬 */ }
      usedPair.add(pairKey(cur, next));
      prev = cur; cur = next;
    }
    chain.push(cur);
    return chain;
  }
  // 열쇠 노드가 없는 순환 사슬에는 아무 칸이나 열쇠로
  const seenNode = new Array(nodes.length).fill(false);
  for (let k = 0; k < nodes.length; k++) if (keyFlag[k]) seenNode[k] = true;
  function processKeys() {
    for (let k = 0; k < nodes.length; k++) {
      if (!keyFlag[k]) continue;
      for (const t of nb[k].keys()) {
        if (usedPair.has(pairKey(k, t))) continue;
        const chain = walkFrom(k, t);
        for (const c of chain) seenNode[c] = true;
        // 사슬 길이(걸음) = 노드 사이 이동 수. 방 내부 이동은 넣지 않음
        const steps = chain.length - 1;
        // 끝 타일: 사슬이 양 끝 열쇠 노드에 닿는 타일
        const firstEdge = nb[chain[0]].get(chain[1])[0];
        const lastEdge = nb[chain[chain.length - 1]].get(chain[chain.length - 2])[0];
        let doors = 0;
        for (let i = 0; i + 1 < chain.length; i++) doors += nb[chain[i]].get(chain[i + 1]).some(([p, q]) => adj[p].some(e => e.v === q && e.door)) ? 1 : 0;
        segs.push({ a: chain[0], b: chain[chain.length - 1], chain, steps, tileA: firstEdge[0], tileB: lastEdge[0], doors });
      }
    }
  }
  processKeys();
  // 열쇠 노드가 없는 순수 순환: 한 칸을 열쇠로 삼고 다시
  for (;;) {
    let k = 0;
    while (k < nodes.length && (seenNode[k] || deg[k] !== 2)) k++;
    if (k >= nodes.length) break;
    keyFlag[k] = true; seenNode[k] = true;
    processKeys();
  }

  const keys = nodes.map((_, k) => k).filter(k => keyFlag[k]);
  const keyDeg = new Map(keys.map(k => [k, 0]));
  for (const s of segs) { keyDeg.set(s.a, keyDeg.get(s.a) + 1); keyDeg.set(s.b, keyDeg.get(s.b) + 1); }

  // 탐색 그래프 순환 수 (방 내부 격자 순환 제거됨)
  const compNodes = new Set(nodes.map(nd => comp[nd.tiles[0]]));
  const navLoops = segs.length - keys.length + compNodes.size;
  const tileLoops = tileEdges - T.n + ncomp;

  // 노드 분류
  const junctions = keys.filter(k => deg[k] >= 3);
  const deadEnds = keys.filter(k => deg[k] === 1);
  const classify = k => (isTrans(k) ? 'transition' : nodes[k].tags.event ? 'event' : 'empty');
  const deadClass = { transition: 0, event: 0, empty: 0 };
  for (const k of deadEnds) deadClass[classify(k)]++;
  const deadRooms = deadEnds.filter(k => nodes[k].room).length;
  // 막다른 끝에서 마지막 갈림 노드까지 걸음 (그 막다른 노드에 닿는 구간 하나)
  const segOf = new Map();
  segs.forEach(s => { if (s.a !== s.b) { segOf.set(s.a, s); segOf.set(s.b, s); } });
  const spurs = deadEnds.filter(k => segOf.has(k)).map(k => { const s = segOf.get(k), other = s.a === k ? s.b : s.a; return { steps: s.steps, cls: classify(k), room: nodes[k].room, fromJunction: deg[other] >= 3 }; });
  const roomNodes = nodes.filter(nd => nd.room);
  const roomTiles = sum(roomNodes.map(nd => nd.tiles.length));

  // 다리(bridge) 구간 찾기 — 다중 그래프
  const segAdj = new Map(keys.map(k => [k, []]));
  segs.forEach((s, id) => { segAdj.get(s.a).push([s.b, id]); segAdj.get(s.b).push([s.a, id]); });
  const tin = new Map(), low = new Map(), bridge = new Set();
  let timer = 0;
  for (const root of keys) {
    if (tin.has(root)) continue;
    const st = [[root, -1, 0]];
    tin.set(root, timer); low.set(root, timer); timer++;
    while (st.length) {
      const top = st[st.length - 1];
      const [u, pe] = top;
      const lst = segAdj.get(u);
      if (top[2] < lst.length) {
        const [v, id] = lst[top[2]++];
        if (id === pe) continue;
        if (tin.has(v)) low.set(u, Math.min(low.get(u), tin.get(v)));
        else { tin.set(v, timer); low.set(v, timer); timer++; st.push([v, id, 0]); }
      } else {
        st.pop();
        if (st.length) {
          const p = st[st.length - 1][0];
          low.set(p, Math.min(low.get(p), low.get(u)));
          if (low.get(u) > tin.get(p)) bridge.add(pe);
        }
      }
    }
  }

  // 순환 구간: 막으면 얼마나 돌아가야 하는가 (= 그 구간을 지름길로 열었을 때 줄어드는 거리)
  const detours = [], loopLens = [];
  segs.forEach((s, id) => {
    if (bridge.has(id)) return;
    if (s.a === s.b) { loopLens.push(s.steps); return; } // 열쇠가 하나뿐인 고리
    const interior = new Set(s.chain.slice(1, -1));
    const ends = new Set([s.a, s.b]);
    const blocked = (u, v) => {
      const nu = nodeOf[u], nv = nodeOf[v];
      if (interior.has(nu) || interior.has(nv)) return true;
      if (s.chain.length === 2 && ends.has(nu) && ends.has(nv) && nu !== nv) return true;
      return false;
    };
    const { dist } = bfs(adj, [s.tileA], blocked);
    const d = dist[s.tileB];
    if (d < 0) return;
    detours.push(d - s.steps);
    loopLens.push(d + s.steps);
  });

  // 막다른 가지(cul-de-sac): 전이(계단·워프)가 아닌 잎을 반복해서 잘라낸다
  const alive = new Map(keys.map(k => [k, keyDeg.get(k)]));
  const segAlive = new Array(segs.length).fill(true);
  const removedBy = new Map(); // 잘린 노드 → 붙어 있던 이웃
  let changed = true;
  while (changed) {
    changed = false;
    for (const k of keys) {
      if (alive.get(k) !== 1 || isTrans(k)) continue;
      const lst = segAdj.get(k).filter(([, id]) => segAlive[id]);
      if (lst.length !== 1) continue;
      const [v, id] = lst[0];
      if (v === k) continue;
      segAlive[id] = false; alive.set(k, 0); alive.set(v, alive.get(v) - 1);
      removedBy.set(k, { to: v, seg: id });
      changed = true;
    }
  }
  const coreKeys = keys.filter(k => alive.get(k) > 0 || (isTrans(k) && !removedBy.has(k)));
  const coreSet = new Set(coreKeys);
  // 가지별 깊이·크기: 잘린 노드에서 코어까지 거슬러 올라감
  const anchorOf = k => { let d = 0, t = 0, cur = k; const seen = new Set(); while (removedBy.has(cur) && !seen.has(cur)) { seen.add(cur); const { to, seg } = removedBy.get(cur); d += segs[seg].steps; cur = to; } return { anchor: cur, depth: d }; };
  const branches = new Map(); // 붙은 코어 노드+첫 구간 → 가지
  for (const k of removedBy.keys()) {
    // 가지의 '뿌리 구간' = 코어에 닿는 구간
    let cur = k, rootSeg = null;
    const seen = new Set();
    while (removedBy.has(cur) && !seen.has(cur)) { seen.add(cur); const r = removedBy.get(cur); rootSeg = r.seg; cur = r.to; }
    const { anchor, depth } = anchorOf(k);
    const key = rootSeg;
    if (!branches.has(key)) branches.set(key, { anchor, depth: 0, tiles: 0, event: false, coreless: !coreSet.has(anchor), nodes: [] });
    const b = branches.get(key);
    b.depth = Math.max(b.depth, depth);
    b.nodes.push(k);
    b.tiles += nodes[k].tiles.length + segs[removedBy.get(k).seg].chain.length - 2;
    if (nodes[k].tags.event) b.event = true;
  }
  const brList = [...branches.values()].filter(b => !b.coreless);
  const corelessTiles = sum([...branches.values()].filter(b => b.coreless).map(b => b.tiles));

  // 경로: 같은 연결 요소 안 전이 칸 쌍 사이 최단 경로
  const transTiles = [];
  for (let i = 0; i < T.n; i++) if (tag[i] === 'stair' || tag[i] === 'warp') transTiles.push(i);
  const routes = [];
  for (let a = 0; a < transTiles.length; a++) {
    const s = transTiles[a];
    const { dist, prev } = bfs(adj, [s]);
    for (let b = a + 1; b < transTiles.length; b++) {
      const t = transTiles[b];
      if (dist[t] <= 0) continue;
      // 지나간 교차점 노드 수
      const passed = new Set();
      for (let u = prev[t]; u !== s && u >= 0; u = prev[u]) { const k = nodeOf[u]; if (deg[k] >= 3 && k !== nodeOf[s] && k !== nodeOf[t]) passed.add(k); }
      // 진짜 갈림길(가지를 잘라낸 뒤에도 3방향 이상) vs 옆으로 막다른 가지만 붙은 갈림
      const forks = [...passed].filter(k => (alive.get(k) || 0) >= 3).length;
      routes.push({ len: dist[t], decisions: passed.size, forks });
    }
  }

  // 큰 연결 요소 지름 (참고)
  let diameter = 0;
  if (T.n <= 400) for (let i = 0; i < T.n; i++) { const { dist } = bfs(adj, [i]); for (const d of dist) if (d > diameter) diameter = d; }

  const segSteps = segs.map(s => s.steps);
  const comps = new Map();
  for (let i = 0; i < T.n; i++) { const c = comp[i]; if (!comps.has(c)) comps.set(c, { tiles: 0, trans: 0 }); comps.get(c).tiles++; if (tag[i] === 'stair' || tag[i] === 'warp') comps.get(c).trans++; }
  const compList = [...comps.values()];
  return {
    mode,
    tiles: T.n,
    tileEdges, doorEdges, tileLoops,
    components: ncomp,
    largestComponentShare: Math.max(...compList.map(c => c.tiles)) / T.n,
    // 문 없이(열린 경계만으로) 이어진 덩어리 중 가장 큰 것의 비율 — metrics.js 구역이 '미궁 전체 하나'가 되는지 보는 값
    largestOpenRegionShare: (() => { const oc = components(adj.map(l => l.filter(e => e.open))); const sz = new Array(oc.count).fill(0); for (const c of oc.comp) sz[c]++; return Math.max(...sz) / T.n; })(),
    componentsWithoutTransition: compList.filter(c => c.trans === 0).length,
    tilesWithoutTransition: sum(compList.filter(c => c.trans === 0).map(c => c.tiles)),
    rooms: roomNodes.length, roomTiles, roomShare: roomTiles / T.n,
    navNodes: keys.length, navSegments: segs.length, navLoops,
    junctions: junctions.length,
    branching: junctions.length ? sum(junctions.map(k => deg[k] - 1)) / junctions.length : 0,
    deadEnds: deadEnds.length, deadClass, deadRooms, spurs,
    segSteps: { median: median(segSteps), q75: quant(segSteps, 0.75), max: segSteps.length ? Math.max(...segSteps) : 0, mean: segSteps.length ? sum(segSteps) / segSteps.length : 0 },
    detours, loopLens,
    branches: brList.map(b => ({ depth: b.depth, tiles: b.tiles, event: b.event })),
    branchTiles: sum(brList.map(b => b.tiles)),
    corelessTiles,
    coreTiles: sum(coreKeys.map(k => nodes[k].tiles.length)) + sum(segs.filter((s, id) => segAlive[id]).map(s => s.chain.length - 2)),
    routes,
    diameter,
    transitions: transTiles.length,
    tags: { stair: tag.filter(t => t === 'stair').length, warp: tag.filter(t => t === 'warp').length, event: tag.filter(t => t === 'event').length },
  };
}

// 방향 가정: 일방통행 경계와 그 효과
function oneWayAnalyze(g, mode = 'dir') {
  const T = tiles(g);
  const adj = adjacency(g, T, mode);
  const S = scc(adj);
  const W = components(adjacency(g, T, 'loose'));
  const has = (u, v) => adj[u].some(e => e.v === v);
  const oneWays = [];
  for (let u = 0; u < T.n; u++) for (const e of adj[u]) if (!has(e.v, u)) oneWays.push([u, e.v]);
  const res = [];
  for (const [u, v] of oneWays) {
    const fwd = bfs(adj, [u], (p, q) => p === u && q === v).dist[v]; // 이 경계를 빼고 u→v
    const back = bfs(adj, [v]).dist[u]; // v에서 u로 돌아갈 수 있는가
    res.push({ around: fwd, back });
  }
  const sccSizes = new Map();
  for (const c of S.comp) sccSizes.set(c, (sccSizes.get(c) || 0) + 1);
  return {
    mode,
    oneWays: oneWays.length,
    scc: S.count,
    weak: W.count,
    largestScc: Math.max(...sccSizes.values()) / T.n,
    gains: res.filter(r => r.around > 0).map(r => r.around - 1),
    noAlternative: res.filter(r => r.around < 0).length,
    noReturn: res.filter(r => r.back < 0).length,
    returnLens: res.filter(r => r.back > 0).map(r => r.back),
  };
}

module.exports = { navAnalyze, oneWayAnalyze, tiles, adjacency, components, scc, median, quant, sum, DIRS, DV, OPP };
