#!/usr/bin/env node
// 엔진 시나리오(scenario.json + maps) 전체를 하나의 이동 그래프로 보고 침식을 검사·비교한다.
// 엔진·검증기와 독립된 개발 도구지만 이동 규칙은 엔진과 같다 (src/rules.js edgePassable, src/game.js arrive):
//   경계 '.'·'D' 통과, '#'·'G' 불가. 이름 붙은 문은 type: blocked 불가, oneway는 pass 방향만,
//   locked·powered·shutter는 잠금 상태(state)에 따라.
//   step 이벤트의 do 맨 위에 조건 없는 teleport가 있으면 밟는 순간 발동한다 (워프 패드: 그 칸을 걸어서 지나갈 수 없다).
//   순간이동으로 도착한 칸에서는 step 이벤트가 다시 발동하지 않는다 → 패드 위에 "서 있는" 노드를 따로 둔다.
//   선택지·엘리베이터 메뉴 안의 teleport는 그 칸에 선 채로 고를 수 있는 이동 (계단·엘리베이터).
// 걷기 1걸음, 순간이동 0걸음.
//
//   const W = require('./world');
//   W.checkTopology(exp)               앵커 도달·귀환 불가 칸 (exp = exportEngine 결과 { scenario, maps })
//   W.compareTopology(normal, corrupt) 정상보다 새로 못 가게 된 앵커, 새로 생긴 귀환 불가 칸 (잠금 상태마다)
//   W.topologyMetrics(exp, normal?)    비교 지표
//
//   node tools/arch/world.js <폴더>                지표와 검사
//   node tools/arch/world.js <정상 폴더> <침식 폴더>  비교표
'use strict';

const fs = require('fs');
const path = require('path');

const DIRS = ['N', 'E', 'S', 'W'];
const DV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const COND_DOORS = new Set(['locked', 'powered', 'shutter']);
const isLetter = ch => ch.length === 1 && /[A-Za-z]/.test(ch) && ch !== 'X';

// ---------------------------------------------------------------- 시나리오 해석
function parseScenario(sc, maps) {
  const floors = {};
  for (const [fid, fd] of Object.entries(sc.floors)) {
    const text = maps[fd.map];
    if (text == null) throw new Error(`${fid}: 맵 ${fd.map}이 없다`);
    const lines = text.replace(/\r/g, '').split('\n').filter(l => l.length);
    const F = { id: fid, def: fd, lines, w: (lines[0].length - 1) / 2, h: (lines.length - 1) / 2, edgeDoor: new Map(), events: new Map(), anchors: {} };
    for (const [did, door] of Object.entries(fd.doors || {})) {
      if (!door || door.edge == null) continue;
      const edges = typeof door.edge[0] === 'number' ? [door.edge] : door.edge;
      for (const [x, y, d] of edges) F.edgeDoor.set(`${2 * y + 1 + DV[d][1]},${2 * x + 1 + DV[d][0]}`, did);
    }
    for (const [eid, ev] of Object.entries(fd.events || {})) {
      if (!ev || ev.at == null) continue;
      const cells = typeof ev.at[0] === 'number' ? [ev.at] : ev.at;
      F.anchors[eid] = cells;
      for (const [x, y] of cells) F.events.set(`${x},${y}`, [eid, ev]);
    }
    for (let y = 0; y < F.h; y++) for (let x = 0; x < F.w; x++) {
      const ch = cell(F, x, y);
      if (!isLetter(ch)) continue;
      (F.anchors[ch] = F.anchors[ch] || []).push([x, y]);
      if (fd.events && fd.events[ch]) F.events.set(`${x},${y}`, [ch, fd.events[ch]]);
    }
    floors[fid] = F;
  }
  return floors;
}
const cell = (F, x, y) => F.lines[2 * y + 1][2 * x + 1];
function edgeCh(F, x, y, d) {
  const r = 2 * y + 1 + DV[d][1], c = 2 * x + 1 + DV[d][0];
  return F.edgeDoor.get(`${r},${c}`) || F.lines[r][c];
}

// 이벤트의 순간이동: forced(밟으면 바로) / optional(선택지·메뉴, 조건 guard가 붙을 수 있음)
//   guard = { key: 'guard:<조건 JSON>', val: true(then 갈래)|false(else 갈래) } — 코어 이용 조건(cores.requires) 등
function teleportsOf(ev) {
  let forced = null;
  const optional = [];
  const walk = (cmds, opt, guard) => {
    for (const c of cmds || []) {
      if (!c || typeof c !== 'object') continue;
      if (c.teleport) { if (!opt && !forced) forced = c.teleport; else optional.push({ t: c.teleport, guard }); }
      if (c.choice) for (const o of c.choice.options || []) walk(o.do, true, guard);
      if (c.elevatorMenu) for (const e of c.elevatorMenu) optional.push({ t: typeof e === 'string' ? { floor: e, at: 'E', dir: 'N' } : e, guard });
      if (c.if) { const key = 'guard:' + JSON.stringify(c.if); walk(c.then, true, guard || { key, val: true }); walk(c.else, true, guard || { key, val: false }); }
    }
  };
  walk(ev.do, false, null);
  return { forced, optional };
}

function resolveTarget(floors, t) {
  const F = floors[t.floor];
  if (!F) return null;
  if (Array.isArray(t.at)) return [t.floor, t.at[0], t.at[1]];
  const a = F.anchors[t.at];
  return a ? [t.floor, a[0][0], a[0][1]] : null;
}

// 잠금 상태 목록: 맵에 놓인 조건부 문 + 조건이 붙은 계단·엘리베이터(guard). k ≤ 3이면 2^k가지, 아니면 모두 열림·모두 닫힘
function condDoors(floors) {
  const out = [];
  const guards = new Set();
  for (const F of Object.values(floors)) {
    for (const [, [, ev]] of F.events) {
      if (!ev || ev.trigger !== 'step') continue;
      for (const o of teleportsOf(ev).optional) if (o.guard) guards.add(o.guard.key);
    }
  }
  out.push(...guards);
  for (const F of Object.values(floors)) {
    const used = new Set(F.edgeDoor.values());
    for (const row of F.lines) for (const ch of row) if (/[1-9]/.test(ch)) used.add(ch);
    for (const did of used) {
      const door = (F.def.doors || {})[did];
      if (door && COND_DOORS.has(door.type)) out.push(`${F.id}:${did}`);
    }
  }
  return out.sort();
}
function lockStates(keys) {
  if (!keys.length) return [{ name: '잠금 없음', open: () => true }];
  if (keys.length <= 3) {
    const out = [];
    for (let m = 0; m < 1 << keys.length; m++) {
      const open = new Set(keys.filter((_, i) => m & (1 << i)));
      out.push({ name: keys.map(k => (open.has(k) ? '열림 ' : '닫힘 ') + k).join(', '), open: k => open.has(k) });
    }
    return out;
  }
  return [{ name: '조건부 문 모두 열림', open: () => true }, { name: '조건부 문 모두 닫힘', open: () => false }];
}

// ---------------------------------------------------------------- 그래프
// st: { open(key)->bool (조건부 문), noTeleport(fid, eid)->bool, sameFloorOnly, blockEdge(fid,x,y,d)->bool }
function buildGraph(exp, st = {}) {
  const floors = exp._parsed || (exp._parsed = parseScenario(exp.scenario, exp.maps));
  const nodes = [], idx = new Map();
  for (const F of Object.values(floors)) {
    for (let y = 0; y < F.h; y++) for (let x = 0; x < F.w; x++) {
      if (cell(F, x, y) === 'X') continue;
      idx.set(`${F.id}:${x},${y}`, nodes.length);
      nodes.push({ f: F.id, x, y, stand: false });
    }
  }
  const forced = new Map(), optional = new Map(), blocking = new Set();
  for (const F of Object.values(floors)) {
    for (const [k, [eid, ev]] of F.events) {
      const key = `${F.id}:${k}`;
      if (ev && ev.object && ev.object.blocking) blocking.add(key);
      if (!ev || ev.trigger !== 'step') continue;
      const tp = teleportsOf(ev);
      const ok = t => t && (!st.sameFloorOnly || t[0] === F.id);
      if (tp.forced && !(st.noTeleport && st.noTeleport(F.id, eid))) {
        const t = resolveTarget(floors, tp.forced);
        if (ok(t)) forced.set(key, { eid, target: t });
        else if (t && st.sameFloorOnly) forced.set(key, { eid, target: null });   // 다른 층으로 가는 패드: 막다른 칸
      } else if (tp.forced) forced.set(key, { eid, target: null });            // 끈 패드: 밟아도 아무 데도 못 가는 칸
      const isOpen = st.open || (() => true);
      const opts = tp.optional.filter(o => !o.guard || isOpen(o.guard.key) === o.guard.val).map(o => resolveTarget(floors, o.t)).filter(ok);
      if (opts.length && !(st.noTeleport && st.noTeleport(F.id, eid))) optional.set(key, opts);
    }
  }
  const standIdx = new Map();
  for (const key of forced.keys()) {
    const i = idx.get(key);
    standIdx.set(key, nodes.length);
    nodes.push({ ...nodes[i], stand: true });
  }
  const out = nodes.map(() => []);
  const arriveAt = (f, x, y) => { const k = `${f}:${x},${y}`; return standIdx.has(k) ? standIdx.get(k) : idx.get(k); };
  const open = st.open || (() => true);
  for (let u = 0; u < nodes.length; u++) {
    const n = nodes[u];
    if (n.stand) continue;
    const F = floors[n.f], key = `${n.f}:${n.x},${n.y}`;
    const fz = forced.get(key);
    const walkFrom = fz ? standIdx.get(key) : u;
    if (fz && fz.target) { const t = arriveAt(...fz.target); if (t != null) out[u].push(t, 0); }
    for (const d of DIRS) {
      const nx = n.x + DV[d][0], ny = n.y + DV[d][1];
      const v = idx.get(`${n.f}:${nx},${ny}`);
      if (v == null || blocking.has(`${n.f}:${nx},${ny}`)) continue;
      const ch = edgeCh(F, n.x, n.y, d);
      let ok;
      if (ch === '.' || ch === 'D') ok = true;
      else if (ch === '#' || ch === 'G') ok = false;
      else {
        const door = (F.def.doors || {})[ch];
        if (!door) ok = false;
        else if (door.type === 'blocked') ok = false;
        else if (door.type === 'oneway') ok = d === door.pass;
        else if (COND_DOORS.has(door.type)) ok = open(`${n.f}:${ch}`);
        else ok = false;
      }
      if (ok && st.blockEdge && st.blockEdge(n.f, n.x, n.y, d)) ok = false;
      if (ok) out[walkFrom].push(v, 1);
    }
    if (!fz) for (const t of optional.get(key) || []) { const a = arriveAt(...t); if (a != null && a !== u) out[u].push(a, 0); }
  }
  return { floors, nodes, idx, out, forced, standIdx, arriveAt };
}

function reverseOf(G) {
  const r = G.nodes.map(() => []);
  G.out.forEach((lst, u) => { for (let k = 0; k < lst.length; k += 2) r[lst[k]].push(u, lst[k + 1]); });
  return r;
}

// 0-1 BFS. dist[-1 = 도달 불가]
function bfs01(adj, sources) {
  const n = adj.length, dist = new Int32Array(n).fill(-1), dq = new Int32Array(n * 6);
  let h = n * 3, t = n * 3;
  for (const s of sources) if (s != null && dist[s] < 0) { dist[s] = 0; dq[t++] = s; }
  const done = new Uint8Array(n);
  while (h < t) {
    const u = dq[h++];
    if (done[u]) continue;
    done[u] = 1;
    const lst = adj[u];
    for (let k = 0; k < lst.length; k += 2) {
      const v = lst[k], nd = dist[u] + lst[k + 1];
      if (dist[v] < 0 || nd < dist[v]) { dist[v] = nd; if (lst[k + 1] === 0) dq[--h] = v; else dq[t++] = v; }
    }
  }
  return dist;
}

const nodeKey = n => `${n.f}:${n.x},${n.y}${n.stand ? '!' : ''}`;
const cellsOfRoom = r => (r.rects || [r.rect]).flatMap(([x0, y0, x1, y1]) => { const o = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) o.push([x, y]); return o; });
const roomLabel = (fid, r) => `${fid} ${r.no ? r.no + ' ' : ''}${r.name}`;

// 방(문패) 목록: { label, floor, nodes: [칸·서 있는 노드] }
function roomsOf(G) {
  const out = [];
  for (const F of Object.values(G.floors)) {
    for (const r of F.def.rooms || []) {
      const nodes = [];
      for (const [x, y] of cellsOfRoom(r)) {
        const k = `${F.id}:${x},${y}`;
        if (G.idx.has(k)) nodes.push(G.idx.get(k));
        if (G.standIdx.has(k)) nodes.push(G.standIdx.get(k));
      }
      if (nodes.length) out.push({ label: roomLabel(F.id, r), floor: F.id, nodes });
    }
  }
  return out;
}

// 앵커: 시작 칸, 코어 정차, 문패 방, 이벤트(칸 또는 이웃 칸)
function anchorsOf(G, sc) {
  const out = [];
  for (const F of Object.values(G.floors)) {
    for (const r of F.def.rooms || []) out.push({ label: '방 ' + roomLabel(F.id, r), cells: cellsOfRoom(r).map(([x, y]) => [F.id, x, y]) });
    for (const [eid, cells] of Object.entries(F.anchors)) {
      const ev = (F.def.events || {})[eid];
      const near = [];
      for (const [x, y] of cells) {
        near.push([F.id, x, y]);
        if (ev && ev.trigger !== 'step') for (const d of DIRS) near.push([F.id, x + DV[d][0], y + DV[d][1]]);
      }
      out.push({ label: `${ev && (ev.kind === 'stairs' || ev.kind === 'elevator') ? '코어' : '이벤트'} ${F.id} ${eid}`, cells: near });
    }
  }
  out.push({ label: '시작', cells: [[sc.start.floor, sc.start.x, sc.start.y]] });
  return out;
}

// ---------------------------------------------------------------- 검사
function checkTopology(exp, st = {}) {
  const G = buildGraph(exp, st);
  const sc = exp.scenario;
  const s = G.arriveAt(sc.start.floor, sc.start.x, sc.start.y);
  const fwd = bfs01(G.out, [s]), back = bfs01(reverseOf(G), [s]);
  const noReturn = [];
  for (let i = 0; i < G.nodes.length; i++) if (fwd[i] >= 0 && back[i] < 0) noReturn.push(nodeKey(G.nodes[i]));
  const reached = (f, x, y) => {
    const k = `${f}:${x},${y}`;
    return [G.idx.get(k), G.standIdx.get(k)].some(i => i != null && fwd[i] >= 0);
  };
  const unreachable = anchorsOf(G, sc).filter(a => !a.cells.some(c => reached(...c))).map(a => a.label);
  return { G, fwd, noReturn, unreachable, reachedTiles: G.nodes.filter((n, i) => !n.stand && fwd[i] >= 0).length };
}

// 정상 건물과 비교한 침식 검사 (잠금 상태마다).
//   problems      거부할 문제: 모든 조건이 열린 상태에서 정상보다 못 가게 된 앵커, 어느 상태에서든 새로 생긴 귀환 불가 칸(함정),
//                 잠금 우회(그 잠금 상태에서 정상으로는 못 가던 앵커에 침식으로 가게 됨 — 시나리오의 진행 단계를 건너뛰게 하지 않는다)
//   dependencies  기록만: 일부 잠금 상태에서만 못 가게 된 앵커 (진행 조건이 하나 늘었다는 뜻 — 진행 가능 여부는 validate.py)
// 정상 쪽 결과는 normal 객체에 캐시한다 (후보를 많이 비교할 때).
function compareTopology(normal, corrupt) {
  const keys = [...new Set([...condDoors(buildGraph(normal).floors), ...condDoors(buildGraph(corrupt).floors)])].sort();
  const problems = [], dependencies = [], states = [];
  const cache = normal._checks || (normal._checks = new Map());
  for (const ls of lockStates(keys)) {
    const ck = keys.join('|') + '#' + ls.name;
    if (!cache.has(ck)) { const r = checkTopology(normal, { open: ls.open }); cache.set(ck, { unreachable: r.unreachable, noReturn: r.noReturn }); }
    const a = cache.get(ck), b = checkTopology(corrupt, { open: ls.open });
    const lostAnchors = b.unreachable.filter(l => !a.unreachable.includes(l));
    const bypassed = a.unreachable.filter(l => !b.unreachable.includes(l));   // 잠금 때문에 못 가던 곳에 침식으로 가게 됨
    const newNoReturn = b.noReturn.filter(k => !a.noReturn.includes(k));
    const tag = keys.length ? ` [${ls.name}]` : '';
    const allOpen = keys.every(k => ls.open(k));
    if (lostAnchors.length && allOpen) problems.push(`새로 갈 수 없게 된 곳${tag}: ${[...new Set(lostAnchors)].join(', ')}`);
    if (bypassed.length) problems.push(`잠금 우회${tag}: ${[...new Set(bypassed)].join(', ')}`);
    if (newNoReturn.length) problems.push(`의도하지 않은 귀환 불가 칸 ${newNoReturn.length}곳${tag}: ${newNoReturn.slice(0, 12).join(' ')}`);
    states.push({ name: ls.name, allOpen, values: Object.fromEntries(keys.map(k => [k, ls.open(k)])), lostAnchors, newNoReturn, normalNoReturn: a.noReturn.length, corruptNoReturn: b.noReturn.length });
  }
  // 잠금 의존성: 잃은 앵커가 같은 상태끼리 묶고, 그 묶음에서 값이 고정된 조건만 적는다
  const groups = new Map();
  for (const st of states) {
    if (st.allOpen || !st.lostAnchors.length) continue;
    const k = [...new Set(st.lostAnchors)].join(', ');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(st);
  }
  for (const [anchors, sts] of groups) {
    const fixed = keys.filter(k => sts.every(st => st.values[k] === sts[0].values[k]));
    const full = sts.length === (keys.length <= 3 ? 1 << (keys.length - fixed.length) : sts.length);
    const conds = (full ? fixed : keys).map(k => `${keyLabel(k)} ${sts[0].values[k] ? '열림' : '닫힘'}`).join(', ');
    dependencies.push(`잠금 의존성 추가 (${full ? conds : sts.map(s => s.name).join(' / ')}일 때): ${anchors}`);
  }
  return { problems, dependencies, states, condDoors: keys };
}

// 잠금 조건 이름: '4F:gate_1n' → '문 4F gate_1n', 'guard:{"flag":"power_on"}' → '코어 조건 flag power_on'
function keyLabel(k) {
  if (!k.startsWith('guard:')) return '문 ' + k.replace(':', ' ');
  const fmt = c => (c.flag ? `flag ${c.flag}` : c.item ? `item ${c.item}` : c.not ? `not(${fmt(c.not)})` : c.all ? c.all.map(fmt).join('&') : c.any ? c.any.map(fmt).join('|') : JSON.stringify(c));
  return '코어 조건 ' + fmt(JSON.parse(k.slice(6)));
}

// ---------------------------------------------------------------- 지표
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * p, k = Math.floor(i); return s[k] + (s[Math.min(k + 1, s.length - 1)] - s[k]) * (i - k); };
const dist5 = a => ({ n: a.length, median: q(a, 0.5), q90: q(a, 0.9), max: a.length ? Math.max(...a) : null });

function roomDistances(G, rooms) {
  // rooms[i]에서 rooms[j]까지 최단 걸음 (-1 = 못 감)
  return rooms.map(A => {
    const d = bfs01(G.out, A.nodes);
    return rooms.map(B => { let b = -1; for (const v of B.nodes) if (d[v] >= 0 && (b < 0 || d[v] < b)) b = d[v]; return b; });
  });
}

function topologyMetrics(exp, normal = null) {
  const full = buildGraph(exp);
  const inWalk = buildGraph(exp, { noTeleport: () => true });            // 층 안 걷기만 (패드는 막다른 칸)
  const inWarp = buildGraph(exp, { sameFloorOnly: true });               // 층 안 걷기 + 같은 층 순간이동
  const forcedIds = new Set([...full.forced.values()].map(f => f.eid));
  const noWarp = buildGraph(exp, { noTeleport: (f, eid) => forcedIds.has(eid) });   // 워프 패드 없이 (계단·엘리베이터는 그대로)
  // 방은 정상 건물(없으면 이 건물)에서 시작해 갈 수 있는 것만 센다 — 닫힌 방(관계자 외 출입금지)은 뺀다
  const ref = normal ? buildGraph(normal) : full;
  const refStart = bfs01(ref.out, [ref.arriveAt(exp.scenario.start.floor, exp.scenario.start.x, exp.scenario.start.y)]);
  const keep = roomsOf(ref).map(r => r.nodes.some(v => refStart[v] >= 0));
  const pick = list => list.filter((_, i) => keep[i]);
  const closedRooms = keep.filter(k => !k).length;
  const rooms = pick(roomsOf(full)), roomsW = pick(roomsOf(inWalk)), roomsP = pick(roomsOf(inWarp));
  const D = roomDistances(full, rooms), DW = roomDistances(inWalk, roomsW), DP = roomDistances(inWarp, roomsP);

  // 1. 다른 층을 거쳐야 하는 경로: 같은 층 방 순서쌍
  const pair = { total: 0, walk: 0, needWarp: 0, needOtherFloor: 0, unreachable: 0, byFloor: {} };
  for (let i = 0; i < rooms.length; i++) for (let j = 0; j < rooms.length; j++) {
    if (i === j || rooms[i].floor !== rooms[j].floor) continue;
    const f = rooms[i].floor, bf = (pair.byFloor[f] = pair.byFloor[f] || { total: 0, needOtherFloor: 0, needWarp: 0 });
    pair.total++; bf.total++;
    if (D[i][j] < 0) pair.unreachable++;
    else if (DW[i][j] >= 0) pair.walk++;
    else if (DP[i][j] >= 0) { pair.needWarp++; bf.needWarp++; }
    else { pair.needOtherFloor++; bf.needOtherFloor++; }
  }

  // 2. 워프가 유일한 접근 수단인 공간: 시작에서 워프 없이는 못 가는 방·칸
  const sc = exp.scenario;
  const s0 = full.arriveAt(sc.start.floor, sc.start.x, sc.start.y);
  const rFull = bfs01(full.out, [s0]), rNo = bfs01(noWarp.out, [noWarp.arriveAt(sc.start.floor, sc.start.x, sc.start.y)]);
  const roomsNo = pick(roomsOf(noWarp));   // 같은 시나리오 rooms 순서
  const warpOnlyRooms = rooms.filter((r, i) => r.nodes.some(v => rFull[v] >= 0) && !roomsNo[i].nodes.some(v => rNo[v] >= 0)).map(r => r.label);
  let warpOnlyTiles = 0;
  for (let i = 0; i < full.nodes.length; i++) {
    const n = full.nodes[i];
    if (n.stand || rFull[i] < 0) continue;
    const j = noWarp.idx.get(`${n.f}:${n.x},${n.y}`);
    if (rNo[j] < 0) warpOnlyTiles++;
  }

  // 3. 지름길: 워프 패드·일방통행 문마다, 그것을 빼면 같은 곳까지 몇 걸음 더 걷는가
  const rev = reverseOf(full);
  const warps = [];
  for (const [key, fz] of full.forced) {
    if (!fz.target) continue;
    const u = full.idx.get(key);
    const approach = [];
    for (let k = 0; k < rev[u].length; k += 2) if (rev[u][k + 1] === 1) approach.push(rev[u][k]);
    const tNode = full.arriveAt(...fz.target);
    const targets = new Set([tNode]);
    for (let k = 0; k < full.out[tNode].length; k += 2) if (full.out[tNode][k + 1] === 1) targets.add(full.out[tNode][k]);
    const near = d => { let b = -1; for (const v of targets) if (d[v] >= 0 && (b < 0 || d[v] < b)) b = d[v]; return b; };
    const dWith = near(bfs01(full.out, approach));
    const G2 = buildGraph(exp, { noTeleport: (f, eid) => eid === fz.eid });
    // 패드 위에 서 있는 노드는 걸어서는 못 닿는다 (걸어 들어가면 발동) → 서 있는 노드끼리 대응
    const t2 = new Set([...targets].map(v => { const n = full.nodes[v]; return n.stand ? G2.standIdx.get(`${n.f}:${n.x},${n.y}`) : G2.idx.get(`${n.f}:${n.x},${n.y}`); }));
    const d2 = bfs01(G2.out, approach.map(v => { const n = full.nodes[v]; return n.stand ? G2.standIdx.get(`${n.f}:${n.x},${n.y}`) : G2.idx.get(`${n.f}:${n.x},${n.y}`); }));
    let dWo = -1; for (const v of t2) if (v != null && d2[v] >= 0 && (dWo < 0 || d2[v] < dWo)) dWo = d2[v];
    warps.push({ id: fz.eid, from: key, to: fz.target.join(':'), dWith, dWithout: dWo, essential: dWo < 0, gain: dWo >= 0 ? dWo - dWith : null });
  }
  const oneways = [];
  for (const F of Object.values(full.floors)) {
    for (const [did, door] of Object.entries(F.def.doors || {})) {
      if (!door || door.type !== 'oneway' || door.edge == null) continue;
      const edges = typeof door.edge[0] === 'number' ? [door.edge] : door.edge;
      for (const [x, y, d] of edges) {
        // pass 방향으로 지나가는 쪽 칸 u → 건너편 v
        const [ux, uy] = d === door.pass ? [x, y] : [x + DV[d][0], y + DV[d][1]];
        const [vx, vy] = [ux + DV[door.pass][0], uy + DV[door.pass][1]];
        const u = full.idx.get(`${F.id}:${ux},${uy}`), v = full.idx.get(`${F.id}:${vx},${vy}`);
        const G2 = buildGraph(exp, { blockEdge: (f, a, b, dd) => f === F.id && a === ux && b === uy && dd === door.pass });
        const dWo = bfs01(G2.out, [G2.idx.get(`${F.id}:${ux},${uy}`)])[G2.idx.get(`${F.id}:${vx},${vy}`)];
        const back = bfs01(full.out, [v])[u];
        oneways.push({ id: did, floor: F.id, pass: door.pass, from: `${ux},${uy}`, dWithout: dWo, essential: dWo < 0, gain: dWo >= 0 ? dWo - 1 : null, back });
      }
    }
  }

  // 4. 귀환 불가 (시작으로 돌아올 수 없는 칸)
  const chk = checkTopology(exp);

  // 5. 층 안 조각: 층 안 걷기 그래프의 약연결 조각 수 (2칸 이상)
  const pieces = {};
  {
    const und = inWalk.nodes.map(() => []);
    inWalk.out.forEach((lst, u) => { for (let k = 0; k < lst.length; k += 2) { und[u].push(lst[k]); und[lst[k]].push(u); } });
    const seen = new Uint8Array(inWalk.nodes.length);
    for (let s = 0; s < inWalk.nodes.length; s++) {
      if (seen[s] || inWalk.nodes[s].stand) continue;
      const qq = [s]; seen[s] = 1;
      for (let h = 0; h < qq.length; h++) for (const v of und[qq[h]]) if (!seen[v]) { seen[v] = 1; qq.push(v); }
      const tiles = qq.filter(v => !inWalk.nodes[v].stand).length;
      // 시작에서 갈 수 있는 조각만 (닫힌 방은 빼고)
      const live = qq.some(v => { const n = inWalk.nodes[v], j = full.idx.get(`${n.f}:${n.x},${n.y}`); return j != null && rFull[j] >= 0; });
      if (tiles >= 2 && live) pieces[inWalk.nodes[s].f] = (pieces[inWalk.nodes[s].f] || 0) + 1;
    }
  }

  const m = {
    tiles: full.nodes.filter(n => !n.stand).length,
    reachedTiles: chk.reachedTiles,
    rooms: rooms.length, closedRooms,
    sameFloorRoomPairs: pair,
    warpOnly: { rooms: warpOnlyRooms, tiles: warpOnlyTiles },
    warps, warpGain: dist5(warps.filter(w => w.gain > 0).map(w => w.gain)),
    oneways, onewayGain: dist5(oneways.filter(o => o.gain > 0).map(o => o.gain)),
    noReturn: chk.noReturn, unreachableAnchors: chk.unreachable,
    floorPieces: pieces,
  };

  // 6. 정체성 보존 (정상 건물과 비교)
  if (normal) {
    const nf = buildGraph(normal);
    const sameMaps = Object.keys(exp.maps).length === Object.keys(normal.maps).length && Object.entries(exp.maps).every(([p, t]) => normal.maps[p] === t);
    const sameRooms = Object.keys(sc.floors).every(f => JSON.stringify(sc.floors[f].rooms) === JSON.stringify((normal.scenario.floors[f] || {}).rooms));
    let doorEdges = 0, changed = 0;
    for (const F of Object.values(full.floors)) {
      for (let r = 0; r < F.lines.length; r++) for (let c = 0; c < F.lines[r].length; c++) {
        if ((r + c) % 2 === 1 && F.lines[r][c] === 'D') { doorEdges++; if (F.edgeDoor.has(`${r},${c}`) && !nf.floors[F.id].edgeDoor.has(`${r},${c}`)) changed++; }
      }
    }
    const roomsN = pick(roomsOf(nf)), DN = roomDistances(nf, roomsN);
    const ratios = [], lost = [];
    let unchanged = 0, both = 0;
    for (let i = 0; i < roomsN.length; i++) for (let j = 0; j < roomsN.length; j++) {
      if (i === j) continue;
      const a = DN[i][j], b = D[i][j];   // 방 순서는 같은 시나리오 rooms에서 왔으므로 같다
      if (a > 0 && b > 0) { both++; ratios.push(b / a); if (a === b) unchanged++; }
      if (a >= 0 && b < 0) lost.push(`${roomsN[i].label}→${roomsN[j].label}`);
    }
    m.identity = {
      geometryUnchanged: sameMaps, roomsUnchanged: sameRooms,
      doorEdges, changedDoorEdges: changed, changedDoorShare: doorEdges ? changed / doorEdges : 0,
      roomPairs: both, roomPairsUnchanged: unchanged, roomPairsUnchangedShare: both ? unchanged / both : 1,
      stretch: dist5(ratios), lostRoomPairs: lost.length,
    };
  }
  return m;
}

// ---------------------------------------------------------------- CLI
function readFolder(dir) {
  const sc = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'scenario.json'), 'utf8'));
  const maps = {};
  for (const f of Object.values(sc.floors)) maps[f.map] = fs.readFileSync(path.join(dir, f.map), 'utf8');
  return { scenario: sc, maps };
}

function summaryLines(m, n) {
  const p = m.sameFloorRoomPairs, pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');
  const L = [];
  const row = (k, a, b) => L.push(`  ${k.padEnd(30)}│ ${String(a).padEnd(22)}${b === undefined ? '' : '│ ' + String(b)}`);
  if (n) row('', '정상', '침식');
  const both = (f) => (n ? [f(n), f(m)] : [f(m)]);
  row('칸 / 시작에서 닿는 칸', ...both(x => `${x.tiles}/${x.reachedTiles}`));
  row('들어갈 수 있는 방 (닫힌 방)', ...both(x => `${x.rooms} (${x.closedRooms})`));
  row('같은 층 방 쌍: 다른 층 경유', ...both(x => `${x.sameFloorRoomPairs.needOtherFloor} (${pct(x.sameFloorRoomPairs.needOtherFloor, x.sameFloorRoomPairs.total)})`));
  row('같은 층 방 쌍: 같은 층 워프 필요', ...both(x => `${x.sameFloorRoomPairs.needWarp} (${pct(x.sameFloorRoomPairs.needWarp, x.sameFloorRoomPairs.total)})`));
  row('워프로만 닿는 방 / 칸', ...both(x => `${x.warpOnly.rooms.length} / ${x.warpOnly.tiles}`));
  row('워프 패드 (유일 통로)', ...both(x => `${x.warps.length} (${x.warps.filter(w => w.essential).length})`));
  row('워프 단축 걸음 중앙/최대', ...both(x => (x.warpGain.n ? `${x.warpGain.median}/${x.warpGain.max}` : '-')));
  row('일방통행 경계 (유일 통로)', ...both(x => `${x.oneways.length} (${x.oneways.filter(o => o.essential).length})`));
  row('일방통행 단축 걸음 중앙/최대', ...both(x => (x.onewayGain.n ? `${x.onewayGain.median}/${x.onewayGain.max}` : '-')));
  row('귀환 불가 칸', ...both(x => x.noReturn.length));
  row('층 안 걷기 조각 (층별)', ...both(x => Object.entries(x.floorPieces).map(([f, c]) => `${f}:${c}`).join(' ')));
  if (m.identity) {
    const i = m.identity;
    L.push(`  정체성: 기하 ${i.geometryUnchanged ? '그대로' : '바뀜'}, 방 ${i.roomsUnchanged ? '그대로' : '바뀜'}, 바뀐 문 경계 ${i.changedDoorEdges}/${i.doorEdges} (${pct(i.changedDoorEdges, i.doorEdges)})`);
    L.push(`          방↔방 거리 그대로 ${i.roomPairsUnchanged}/${i.roomPairs} (${pct(i.roomPairsUnchanged, i.roomPairs)}), 늘어난 배율 중앙 ${i.stretch.median && i.stretch.median.toFixed(2)} · 90% ${i.stretch.q90 && i.stretch.q90.toFixed(2)} · 최대 ${i.stretch.max && i.stretch.max.toFixed(2)}, 끊긴 방 쌍 ${i.lostRoomPairs}`);
  }
  return L;
}

function main(argv) {
  const dirs = argv.filter(a => !a.startsWith('--'));
  if (!dirs.length) { console.error('사용법: node tools/arch/world.js <폴더> [<침식 폴더>]'); return 2; }
  const a = readFolder(path.resolve(dirs[0]));
  if (dirs.length === 1) {
    const m = topologyMetrics(a);
    for (const l of summaryLines(m)) console.log(l);
    if (m.unreachableAnchors.length) console.log('  ! 시작에서 갈 수 없는 앵커: ' + m.unreachableAnchors.join(', '));
    return 0;
  }
  const b = readFolder(path.resolve(dirs[1]));
  const mn = topologyMetrics(a), mc = topologyMetrics(b, a);
  for (const l of summaryLines(mc, mn)) console.log(l);
  const cmp = compareTopology(a, b);
  for (const d of cmp.dependencies) console.log('  · ' + d);
  console.log(cmp.problems.length ? cmp.problems.map(p => '  ✗ ' + p).join('\n') : `  ✓ 침식 검사 통과 (잠금 상태 ${cmp.states.length}가지: 모두 열린 상태에서 잃은 앵커 없음, 어느 상태에서도 새 귀환 불가 칸 없음)`);
  return cmp.problems.length ? 1 : 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { parseScenario, buildGraph, bfs01, reverseOf, checkTopology, compareTopology, topologyMetrics, summaryLines, readFolder, condDoors, lockStates, roomsOf };
