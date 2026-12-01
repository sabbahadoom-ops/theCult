#!/usr/bin/env node
// Phase D 위상 침식 (corrupt-1). 생성기 초안(정상 건물) 위에 침식 오버레이를 만든다. 새 건물을 만들지 않고,
// 원본 building.original.json도 고치지 않는다. 결과는 building/corruption.overlay.json 하나다 (docs/corruption_overlay_v1.md).
//
//   node tools/archgen/corrupt.js <초안 폴더> [--seed N] [--stitch 1] [--oneway 1] [--warp 1] [--out <폴더>]
//   node tools/archgen/corrupt.js <초안 폴더> --profile strong [--source 4F] [--seed N] [--out <폴더>]
//       → <out>/ (기본 <초안 폴더>-corrupt)
//   --profile strong: 근원 층(기본 맨 위층)에서 멀어질수록 약해지는 층별 단계. 근원 층은 한 구획을 미궁화(geometric)하고
//                     워프를 여러 쌍 둔다. 옆 층은 층 꿰매기·일방통행, 그 다음 층은 가볍게. 끝으로 옆 층에서 근원 층으로 떨어지는 편도 워프.
//            building/building.original.json   원본 그대로 복사
//            building/corruption.overlay.json  침식 오버레이
//            data/scenario.base.json           초안에 있으면 그대로 복사
//            maps/, data/scenario.json, previews/building.svg   (tools/arch/export.js와 같은 내보내기)
//
// 연산 (모두 기존 건물 요소를 다시 쓴다)
//   stitch  층 꿰매기: 구획 경계의 관문 쌍(sections, gate_<n>n/s)을 막는다(seal). 양쪽 구획에 계단·엘리베이터가 서야 하고,
//           다른 층을 거쳐 건너갈 수 있어야 한다. 건너가는 우회가 긴 경계를 고른다.
//   oneway  기존 문 하나를 한쪽으로만 연다. 반대쪽으로 돌아올 길이 있어야 한다. 돌아가는 길이 긴 문(큰 지름길)을 고른다.
//   warp    같은 층 골방(문 하나뿐인 작은 방) 두 곳의 안쪽 칸에 짝 패드. 걸어서 먼 골방끼리 잇는다.
// 후보마다 정상 건물과 비교 검사(앵커 도달·목표 도달·귀환 경로·잠금 상태별, tools/arch/world.js)를 통과해야 쓴다.
// 점수는 "탐색을 얼마나 바꾸는가"(우회·단축 걸음)만 본다. 원작 통계를 목표로 맞추지 않는다.
// 같은 초안·seed·옵션이면 같은 오버레이가 나온다.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadBuilding, DV, OPP, DIRS, rectCells, edgeKey } = require('../arch/building');
const { loadOverlay, makeOverlay, protectedSets } = require('../arch/overlay');
const { exportEngine } = require('../arch/export-engine');
const W = require('../arch/world');
const { Rng } = require('./rng');

const VERSION = 'corrupt-1';
const TEXT = {
  stitch: '방화문이 벽처럼 굳어 붙었다. 문틈 너머로 반대편 복도가 보인다.',
};
const CLOSET_MAX_CELLS = 6;
const VALIDATE = path.resolve(__dirname, '..', '..', 'hospital-escape', 'tools', 'validate.py');

// 시나리오에 엔딩이 있으면 validate.py로 진행 탐색·갇힘 검사 (열쇠·플래그·선택지까지 따라간다)
const hasEnding = base => !!base && JSON.stringify(base).includes('"ending"');
function progressCheck(exp) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corrupt-'));
  try {
    for (const [p, text] of Object.entries(exp.maps)) { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), text); }
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'data', 'scenario.json'), JSON.stringify(exp.scenario));
    const r = spawnSync('python3', ['-I', VALIDATE, dir], { encoding: 'utf8' });
    return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const LANDMARK_USES = new Set(['lobby']);

// ---------------------------------------------------------------- 후보
function sectionStops(model, fl, sec) {
  const r = sec.rects[0];
  return model.cores.flatMap(c => c.stops.filter(s => s.floor === fl.id && s.x >= r.x && s.x < r.x + r.w && s.y >= r.y && s.y < r.y + r.h).map(s => c.id));
}

function stitchCandidates(model) {
  const out = [];
  for (const fl of model.floors) {
    const secs = fl.sections || [];
    for (let i = 0; i + 1 < secs.length; i++) {
      const shared = (secs[i].gates || []).filter(g => (secs[i + 1].gates || []).includes(g));
      if (!shared.length) continue;
      const a = sectionStops(model, fl, secs[i]), b = sectionStops(model, fl, secs[i + 1]);
      if (!a.length || !b.length) continue;   // 한쪽 구획에 계단·엘리베이터가 없으면 다른 층으로 돌아 들어올 수 없다
      out.push({ floor: fl.id, op: { op: 'seal', id: `cx_stitch_${fl.id}_${i + 1}`, floor: fl.id, openings: shared, text: TEXT.stitch, note: `stitch ${secs[i].id}|${secs[i + 1].id}` }, gates: shared });
    }
  }
  return out;
}

function onewayCandidates(model, prot) {
  const out = [];
  for (const fl of model.floors) {
    let n = 0;
    for (const op of fl.openings) {
      if (op.type !== 'door' || prot.openings.has(op)) continue;
      const [x, y, d] = op.edges[0];
      const [dx, dy] = DV[d];
      if (!op.edges.every(([ex, ey, ed]) => fl.passable(ex, ey) && fl.passable(ex + DV[ed][0], ey + DV[ed][1]))) continue;
      n++;
      const ref = op.id || { x, y, dir: d };
      for (const pass of [d, OPP[d]]) {
        // pass 방향으로 지나가는 쪽 칸 u
        const u = pass === d ? [x, y] : [x + dx, y + dy];
        const va = fl.space(...u), vb = fl.space(u[0] + DV[pass][0], u[1] + DV[pass][1]);
        const nm = sp => (sp ? sp.name || sp.id : '?');
        out.push({ floor: fl.id, op: { op: 'oneway', id: `cx_oneway_${fl.id}_${n}${pass}`, floor: fl.id, opening: ref, pass, note: `${nm(va)} → ${nm(vb)}` }, u, pass });
      }
    }
  }
  return out;
}

// 골방: 문이 하나뿐(트인 경계·다른 문 없음)이고 작은 방. 패드는 문에서 가장 먼 칸 (나머지 칸을 끊지 않아야 한다)
function closets(model, prot) {
  const out = [];
  for (const fl of model.floors) {
    for (const sp of fl.spaces) {
      if (sp.type !== 'room' || LANDMARK_USES.has(sp.use)) continue;
      const cells = sp.rects.flatMap(rectCells).filter(([x, y]) => fl.space(x, y) === sp);
      if (!cells.length || cells.length > CLOSET_MAX_CELLS) continue;
      const ways = [];
      for (const [x, y] of cells) for (const d of DIRS) {
        const [dx, dy] = DV[d];
        if (fl.space(x + dx, y + dy) === sp) continue;
        const op = fl.opening(x, y, d);
        if (op && op.type !== 'window') ways.push({ op, inner: [x, y], d });
      }
      if (ways.length !== 1 || ways[0].op.type !== 'door') continue;
      if (cells.some(([x, y]) => prot.cells.has(`${fl.id}:${x},${y}`))) continue;
      const key = ([x, y]) => `${x},${y}`;
      const inRoom = new Set(cells.map(key));
      const dist = new Map([[key(ways[0].inner), 0]]), prev = new Map(), q = [ways[0].inner];
      for (let h = 0; h < q.length; h++) {
        const [x, y] = q[h];
        for (const d of DIRS) {
          const [dx, dy] = DV[d], nb = [x + dx, y + dy];
          if (!inRoom.has(key(nb)) || dist.has(key(nb)) || !fl.walkable(x, y, d)) continue;
          dist.set(key(nb), dist.get(key([x, y])) + 1); prev.set(key(nb), [x, y]); q.push(nb);
        }
      }
      let far = cells[0];
      for (const c of cells) if ((dist.get(key(c)) || 0) > (dist.get(key(far)) || 0) || ((dist.get(key(c)) || 0) === (dist.get(key(far)) || 0) && key(c) < key(far))) far = c;
      // 패드를 빼도 방의 나머지 칸이 이어지는가
      const rest = cells.filter(c => key(c) !== key(far));
      if (rest.length) {
        const seen = new Set([key(rest[0])]), qq = [rest[0]];
        for (let h = 0; h < qq.length; h++) {
          const [x, y] = qq[h];
          for (const d of DIRS) { const nb = [x + DV[d][0], y + DV[d][1]]; if (inRoom.has(key(nb)) && key(nb) !== key(far) && !seen.has(key(nb)) && fl.walkable(x, y, d)) { seen.add(key(nb)); qq.push(nb); } }
        }
        if (seen.size !== rest.length) continue;
      }
      // 도착 방향: 패드에서 문 쪽으로 한 걸음 가는 방향 (한 칸 방이면 문을 바라본다)
      let dir = ways[0].d;
      const p = prev.get(key(far));
      if (p) dir = DIRS.find(d => far[0] + DV[d][0] === p[0] && far[1] + DV[d][1] === p[1]);
      out.push({ floor: fl.id, room: sp.id, name: sp.name || sp.id, cell: far, dir, cells: cells.length });
    }
  }
  return out;
}

function warpCandidates(model, prot) {
  const cl = closets(model, prot), out = [];
  for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) {
    const A = cl[i], B = cl[j];
    if (A.floor !== B.floor) continue;   // v1: 같은 층 워프만
    out.push({ floor: A.floor, A, B, op: { op: 'warp', id: `cx_warp_${A.floor}_${A.room}_${B.room}`, a: { floor: A.floor, x: A.cell[0], y: A.cell[1], dir: A.dir }, b: { floor: B.floor, x: B.cell[0], y: B.cell[1], dir: B.dir }, note: `${A.name} ↔ ${B.name}` } });
  }
  return out;
}

// ---------------------------------------------------------------- 침식
function distBetween(exp, from, to, st = {}) {
  const G = W.buildGraph(exp, st);
  const s = G.idx.get(`${from[0]}:${from[1]},${from[2]}`), t = G.idx.get(`${to[0]}:${to[1]},${to[2]}`);
  if (s == null || t == null) return -1;
  return W.bfs01(G.out, [s])[t];
}

// 강도 프로필. 근원 층(source)에서 몇 층 떨어졌는지로 층마다 단계가 정해지고, 단계마다 연산 예산이 있다.
//   3 심연(Abyss)  2 변성(Metamorphosis)  1 오염(Contamination)  0 정상  (설계 노트 §8.1)
// 숫자는 원작 통계가 아니라 플레이 테스트로 조정할 출발점이다.
const PROFILES = {
  strong: {
    levels: {
      3: [['maze', 1], ['warp', 2], ['onewayWarp', 1], ['oneway', 1]],
      2: [['stitch', 1], ['oneway', 2], ['warp', 1]],
      1: [['oneway', 1], ['warp', 1]],
      0: [],
    },
    fall: 1,        // 다른 층에서 근원 층으로 떨어지는 편도 워프
    braid: 0.3,     // 미로의 막다른 길 일부를 이어 고리를 만든다 (훑는 피로를 덜게)
  },
};
const LEVEL_NAME = { 3: '심연', 2: '변성', 1: '오염', 0: '정상' };

// 미궁화: 사각형 영역(정차 칸·닫힌 방 제외)의 칸을 무작위 신장 트리로 잇고, 막다른 길 일부를 braid만큼 이어 고리를 만든다.
// 원래 문 자리가 열린 경계로 남으면 문('D')으로 둔다 — 원래 건물의 흔적.
function makeMaze(model, fl, rect, rng, braid, id) {
  const stop = new Set(model.cores.flatMap(c => c.stops.filter(s => s.floor === fl.id).map(s => `${s.x},${s.y}`)));
  const cells = rectCells(rect).filter(([x, y]) => fl.passable(x, y) && !stop.has(`${x},${y}`) && fl.space(x, y).access !== 'closed');
  const inR = new Set(cells.map(([x, y]) => `${x},${y}`));
  const edges = [];
  for (const [x, y] of cells) {
    if (inR.has(`${x + 1},${y}`)) edges.push([x, y, 'E']);
    if (inR.has(`${x},${y + 1}`)) edges.push([x, y, 'S']);
  }
  const parent = new Map(cells.map(([x, y]) => [`${x},${y}`, `${x},${y}`]));
  const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const other = ([x, y, d]) => `${x + DV[d][0]},${y + DV[d][1]}`;
  const open = new Set();
  for (const e of rng.shuffle(edges)) {
    const a = find(`${e[0]},${e[1]}`), b = find(other(e));
    if (a !== b) { parent.set(a, b); open.add(e.join(',')); }
  }
  // 막다른 칸: 열린 내부 경계 + 영역 밖으로 원래 걸어 나갈 수 있던 경계가 하나뿐인 칸
  const degree = ([x, y]) => {
    let n = 0;
    for (const d of DIRS) {
      const nk = `${x + DV[d][0]},${y + DV[d][1]}`;
      if (inR.has(nk)) { const e = d === 'E' || d === 'S' ? [x, y, d] : [x + DV[d][0], y + DV[d][1], OPP[d]]; if (open.has(e.join(','))) n++; }
      else if (fl.walkable(x, y, d)) n++;
    }
    return n;
  };
  for (const c of rng.shuffle(cells)) {
    if (degree(c) !== 1 || !rng.chance(braid)) continue;
    const [x, y] = c;
    const closed = DIRS.map(d => (d === 'E' || d === 'S' ? [x, y, d] : [x + DV[d][0], y + DV[d][1], OPP[d]])).filter(e => inR.has(`${e[0]},${e[1]}`) && inR.has(other(e)) && !open.has(e.join(',')));
    if (closed.length) open.add(rng.pick(closed).join(','));
  }
  const list = [...open].map(k => { const [x, y, d] = k.split(','); return [Number(x), Number(y), d]; }).sort((a, b) => a[1] - b[1] || a[0] - b[0] || (a[2] < b[2] ? -1 : 1));
  const doors = list.filter(([x, y, d]) => { const op = fl.opening(x, y, d); return op && op.type === 'door'; });
  return { op: 'maze', id, floor: fl.id, rect, open: list, doors, braid, note: `${cells.length}칸 미궁화` };
}

// 워프 패드 자리: 골방 안쪽 끝 칸(건물 기준) + 지금 맵의 막다른 칸(미로가 생기면 많아진다). 보호 칸·이벤트 칸·이미 쓴 패드는 뺀다.
function padSites(model, prot, exp, floor, used, mazeCells) {
  const out = [], seen = new Set();
  for (const c of closets(model, prot)) {
    if (c.floor !== floor || mazeCells.has(`${c.floor}:${c.cell[0]},${c.cell[1]}`)) continue;
    out.push({ floor, x: c.cell[0], y: c.cell[1], dir: c.dir, label: c.name });
    seen.add(`${c.cell[0]},${c.cell[1]}`);
  }
  const G = W.buildGraph(exp);
  const F = G.floors[floor];
  const nb = new Map();
  G.out.forEach((lst, u) => {
    const a = G.nodes[u];
    if (a.f !== floor) return;
    for (let k = 0; k < lst.length; k += 2) {
      const b = G.nodes[lst[k]];
      if (lst[k + 1] !== 1 || b.f !== floor) continue;
      for (const [p, q] of [[a, b], [b, a]]) { const key = `${p.x},${p.y}`; if (!nb.has(key)) nb.set(key, new Set()); nb.get(key).add(`${q.x},${q.y}`); }
    }
  });
  for (const [key, set] of nb) {
    if (set.size !== 1 || seen.has(key)) continue;
    const [x, y] = key.split(',').map(Number);
    if (prot.cells.has(`${floor}:${x},${y}`) || used.has(`${floor}:${x},${y}`) || F.events.has(key)) continue;
    const [nx, ny] = [...set][0].split(',').map(Number);
    const dir = DIRS.find(d => x + DV[d][0] === nx && y + DV[d][1] === ny);
    const sp = model.floorById[floor].space(x, y);
    out.push({ floor, x, y, dir, label: `막다른 칸(${sp ? sp.name || sp.id : '?'})` });
  }
  return out.filter(p => !used.has(`${p.floor}:${p.x},${p.y}`)).sort((a, b) => a.y - b.y || a.x - b.x);
}

// 편도 워프의 도착 칸 후보: 패드 자리 + 열린 방마다 가운데 칸 (도착 칸에는 이벤트가 없으니 막다른 칸일 필요가 없다)
function arrivalSpots(model, prot, exp, floor, used, mazeCells) {
  const out = padSites(model, prot, exp, floor, used, mazeCells);
  const have = new Set(out.map(p => `${p.x},${p.y}`));
  const fl = model.floorById[floor];
  const F = W.buildGraph(exp).floors[floor];
  for (const sp of fl.spaces) {
    if (sp.type !== 'room' || !sp.name || sp.access === 'closed') continue;
    const r = sp.rects[0], x = r.x + Math.floor((r.w - 1) / 2), y = r.y + Math.floor((r.h - 1) / 2);
    const k = `${x},${y}`;
    if (have.has(k) || fl.space(x, y) !== sp || prot.cells.has(`${floor}:${k}`) || used.has(`${floor}:${k}`) || F.events.has(k)) continue;
    const dir = DIRS.find(d => fl.walkable(x, y, d)) || 'N';
    out.push({ floor, x, y, dir, label: sp.name });
    have.add(k);
  }
  return out;
}

// opts: { seed, profile('mild'|'strong'), source(근원 층 id), stitch, oneway, warp, progress } → { overlay, log, normal, corrupt, dependencies }
//   mild(기본): 예전처럼 stitch·oneway·warp 개수만큼, 손대지 않은 층을 먼저
//   strong: 근원 층에서 멀어질수록 약해지는 층별 단계 (PROFILES)
function corruptBuilding(model, base = null, opts = {}) {
  const seed = opts.seed == null ? 0 : opts.seed;
  const profileName = opts.profile || 'mild';
  if (profileName !== 'mild' && !PROFILES[profileName]) throw new Error(`알 수 없는 프로필 ${profileName} (mild | ${Object.keys(PROFILES).join(' | ')})`);
  const profile = PROFILES[profileName] || null;
  const want = { stitch: opts.stitch == null ? 1 : opts.stitch, oneway: opts.oneway == null ? 1 : opts.oneway, warp: opts.warp == null ? 1 : opts.warp };
  const byElev = model.floors.slice().sort((a, b) => a.elevation - b.elevation);
  const sourceFloor = profile ? (opts.source || byElev[byElev.length - 1].id) : null;
  if (profile && !model.floorById[sourceFloor]) throw new Error(`근원 층 ${sourceFloor}가 없다`);
  const level = f => { if (!profile) return 0; const d = Math.abs(byElev.findIndex(x => x.id === f) - byElev.findIndex(x => x.id === sourceFloor)); return Math.max(0, 3 - d); };
  const rng = new Rng(Number.isInteger(seed) ? seed >>> 0 : 0, 'corrupt');
  const source = profile ? { by: 'corrupt', version: VERSION, seed, options: { profile: profileName, source: sourceFloor } } : { by: 'corrupt', version: VERSION, seed, options: want };
  const normal = exportEngine(model, base);
  if (normal.errors.length) throw new Error('정상 건물을 내보내지 못했다: ' + normal.errors.join(' / '));
  const prot = protectedSets(model);
  // 시나리오 층이 규칙을 붙인 개구부 (층마다 id가 겹칠 수 있다: gate_1n은 층마다 있다)
  const baseDoorIds = new Set(Object.entries((base && base.floors) || {}).flatMap(([fid, f]) => Object.keys(f.doors || {}).map(id => `${fid}:${id}`)));
  const ops = [], geoOps = [], log = [], touched = new Set(), dependencies = [];
  const progress = opts.progress == null ? hasEnding(base) : !!opts.progress;
  if (progress) {
    const p0 = progressCheck(normal);
    if (!p0.ok) throw new Error('정상 건물이 이미 validate.py를 통과하지 못한다:\n' + p0.out);
  }
  let current = normal;
  const mazeCells = new Set();

  const tryOp = (op, geo = false) => {
    const ov = loadOverlay(model, makeOverlay(model.data.id, geo ? ops : [...ops, op], source, geo ? [...geoOps, op] : geoOps));
    if (ov.errors.length) return null;
    const exp = exportEngine(model, base, ov);
    if (exp.errors.length) return null;
    const cmp = W.compareTopology(normal, exp);
    if (cmp.problems.length) return null;
    exp._deps = cmp.dependencies;
    return exp;
  };

  // 후보를 seed로 섞은 뒤 점수 내림차순 (같은 점수면 섞인 순서). mild에서는 손대지 않은 층의 후보를 먼저 본다.
  const choose = (kind, cands, score, geo = false) => {
    const order = rng.shuffle(cands.slice());
    const evald = [];
    for (const c of order) {
      const exp = tryOp(c.op, geo);
      if (!exp) continue;
      const s = score(c, exp);
      if (s == null || s <= 0) continue;
      evald.push({ c, exp, s });
    }
    const fresh = profile ? [] : evald.filter(e => !touched.has(e.c.floor));
    const pool = (fresh.length ? fresh : evald).sort((a, b) => b.s - a.s);
    let best = null, rejected = 0;
    for (const e of pool) {
      if (progress && !progressCheck(e.exp).ok) { rejected++; continue; }   // 진행·갇힘 검사에서 떨어지면 다음 후보
      best = e; break;
    }
    if (!best) { log.push(`${kind}: 검사를 통과한 후보가 없다 (후보 ${cands.length}개${rejected ? `, 진행 검사 탈락 ${rejected}` : ''})`); return false; }
    (geo ? geoOps : ops).push(best.c.op); touched.add(best.c.floor); current = best.exp;
    log.push(`${kind}: ${best.c.op.id} (${best.c.op.note || ''}) 점수 ${best.s} — 위상 검사 통과 ${evald.length}/${cands.length}${progress ? `, 진행 검사 탈락 ${rejected}` : ''}`);
    for (const d of best.exp._deps || []) if (!dependencies.includes(d)) dependencies.push(d);
    return best.c;
  };
  const usedPads = () => new Set(ops.filter(o => o.op === 'warp').flatMap(o => [o.a, o.b].map(p => `${p.floor}:${p.x},${p.y}`)));

  const run = {
    maze: floor => {
      const fl = model.floorById[floor];
      const entrance = new Set(model.entrances.map(e => `${e.inside.floor}:${e.inside.x},${e.inside.y}`));
      const secs = (fl.sections && fl.sections.length ? fl.sections.map(sc => sc.rects[0]) : [{ x: 0, y: 0, w: fl.w, h: fl.h }])
        .filter(r => !rectCells(r).some(([x, y]) => entrance.has(`${floor}:${x},${y}`)));   // 입구가 있는 구획은 알아볼 수 있게 남긴다
      const braid = profile ? profile.braid : 0.3;
      const cands = secs.map((r, i) => ({ floor, op: makeMaze(model, fl, r, new Rng(Number.isInteger(seed) ? seed >>> 0 : 0, `maze:${floor}:${i}`), braid, `cx_maze_${floor}_${i + 1}`) }));
      // 점수: 미궁이 되는 칸 수 (큰 쪽)
      const c = choose('maze', cands, cc => cc.op.open.length, true);
      if (c) for (const [x, y] of rectCells(c.op.rect)) mazeCells.add(`${floor}:${x},${y}`);
    },
    stitch: floor => {
      const used = new Set(ops.flatMap(o => (o.openings || []).map(g => `${o.floor}:${g}`)));
      const cands = stitchCandidates(model).filter(c => (!floor || c.floor === floor) && !c.gates.some(g => baseDoorIds.has(`${c.floor}:${g}`)) && !ops.some(o => o.id === c.op.id) && !c.gates.some(g => used.has(`${c.floor}:${g}`)));
      // 점수: 관문을 건너는 데 드는 우회 걸음 (관문 칸 양쪽 사이 최단 거리, 관문 쌍 중 작은 값)
      choose('stitch', cands, (c, exp) => {
        const fl = model.floorById[c.floor];
        let best = null;
        for (const g of c.gates) for (const [x, y, d] of fl.openingById[g].edges) {
          const dd = distBetween(exp, [c.floor, x, y], [c.floor, x + DV[d][0], y + DV[d][1]]);
          if (dd > 0 && (best == null || dd < best)) best = dd;
        }
        return best;
      });
    },
    oneway: floor => {
      const usedOps = new Set(ops.filter(o => o.op === 'oneway').map(o => JSON.stringify([o.floor, o.opening])));
      const cands = onewayCandidates(model, prot).filter(c => (!floor || c.floor === floor) && !usedOps.has(JSON.stringify([c.floor, c.op.opening])) && !(typeof c.op.opening === 'string' && baseDoorIds.has(`${c.floor}:${c.op.opening}`)));
      // 점수: 지름길 걸음 = 이 문을 쓰지 않고 같은 곳까지 가는 거리 − 1
      choose('oneway', cands, (c, exp) => {
        const [ux, uy] = c.u, [vx, vy] = [ux + DV[c.pass][0], uy + DV[c.pass][1]];
        const dd = distBetween(exp, [c.floor, ux, uy], [c.floor, vx, vy], { blockEdge: (f, x, y, d) => f === c.floor && x === ux && y === uy && d === c.pass });
        return dd > 0 ? dd - 1 : null;
      });
    },
    warp: (floor, oneWay = false) => {
      let cands;
      if (!floor) cands = warpCandidates(model, prot).filter(c => !usedPads().has(`${c.op.a.floor}:${c.op.a.x},${c.op.a.y}`) && !usedPads().has(`${c.op.b.floor}:${c.op.b.x},${c.op.b.y}`));
      else {
        const sites = padSites(model, prot, current, floor, usedPads(), mazeCells);
        const dest = oneWay ? arrivalSpots(model, prot, current, floor, usedPads(), mazeCells) : sites;
        cands = [];
        let n = 0;
        for (let i = 0; i < sites.length; i++) for (let j = 0; j < dest.length; j++) {
          const A = sites[i], B = dest[j];
          if ((A.x === B.x && A.y === B.y) || (!oneWay && j <= i)) continue;
          cands.push({ floor, op: { op: 'warp', id: `cx_${oneWay ? 'drop' : 'warp'}_${floor}_${++n}`, a: { floor, x: A.x, y: A.y, dir: A.dir }, b: { floor, x: B.x, y: B.y, dir: B.dir }, ...(oneWay ? { oneWay: true } : {}), note: `${A.label} ${oneWay ? '→' : '↔'} ${B.label}` } });
        }
      }
      // 점수: 워프가 없을 때 걸어야 하는 거리 (짝이면 짧은 쪽 방향, 편도면 a→b)
      choose(oneWay ? 'onewayWarp' : 'warp', cands, c => {
        const a = [c.op.a.floor, c.op.a.x, c.op.a.y], b = [c.op.b.floor, c.op.b.x, c.op.b.y];
        const d1 = distBetween(current, a, b), d2 = oneWay ? d1 : distBetween(current, b, a);
        return d1 > 0 && d2 > 0 ? Math.min(d1, d2) : null;
      });
    },
    fall: () => {
      // 근원 층 바로 옆 층들의 패드 자리 → 근원 층의 패드 자리 (편도). 돌아오는 길은 계단·엘리베이터 (검사로 확인)
      const near = model.floors.filter(f => level(f.id) === 2).map(f => f.id);
      const to = arrivalSpots(model, prot, current, sourceFloor, usedPads(), mazeCells);
      const cands = [];
      let n = 0;
      for (const f of near) for (const A of padSites(model, prot, current, f, usedPads(), mazeCells)) for (const B of to) {
        cands.push({ floor: f, op: { op: 'warp', id: `cx_fall_${f}_${++n}`, a: { floor: f, x: A.x, y: A.y, dir: A.dir }, b: { floor: sourceFloor, x: B.x, y: B.y, dir: B.dir }, oneWay: true, note: `${f} ${A.label} ⇒ ${sourceFloor} ${B.label}` } });
      }
      // 점수: 걸어서(계단 포함) 가는 거리
      choose('fall', cands, c => distBetween(current, [c.op.a.floor, c.op.a.x, c.op.a.y], [c.op.b.floor, c.op.b.x, c.op.b.y]));
    },
  };

  if (!profile) {
    for (let k = 0; k < want.stitch; k++) run.stitch(null);
    for (let k = 0; k < want.oneway; k++) run.oneway(null);
    for (let k = 0; k < want.warp; k++) run.warp(null);
  } else {
    const floors = model.floors.slice().sort((a, b) => level(b.id) - level(a.id) || b.elevation - a.elevation);
    for (const f of floors) {
      const lv = level(f.id);
      if (lv) log.push(`— ${f.id}: ${LEVEL_NAME[lv]} (단계 ${lv})`);
      for (const [kind, n] of profile.levels[lv]) for (let k = 0; k < n; k++) {
        if (kind === 'onewayWarp') run.warp(f.id, true); else run[kind](f.id);
      }
    }
    for (let k = 0; k < (profile.fall || 0); k++) run.fall();
  }
  const overlay = makeOverlay(model.data.id, ops, source, geoOps);
  return { overlay, log, normal, corrupt: current, dependencies: W.compareTopology(normal, current).dependencies, progressChecked: progress, levels: profile ? Object.fromEntries(model.floors.map(f => [f.id, level(f.id)])) : null };
}

// ---------------------------------------------------------------- CLI
function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s.startsWith('--')) o[s.slice(2)] = argv[++i];
    else o._.push(s);
  }
  return o;
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args._.length) { console.error('사용법: node tools/archgen/corrupt.js <초안 폴더> [--seed N] [--profile mild|strong] [--source <층>] [--stitch 1] [--oneway 1] [--warp 1] [--out <폴더>]'); return 2; }
  const draft = path.resolve(args._[0]);
  const out = path.resolve(args.out || draft.replace(/[\\/]+$/, '') + '-corrupt');
  const num = (k, d) => (args[k] == null ? d : Number(args[k]));
  try {
    const original = fs.readFileSync(path.join(draft, 'building', 'building.original.json'), 'utf8');
    const basePath = path.join(draft, 'data', 'scenario.base.json');
    const base = fs.existsSync(basePath) ? JSON.parse(fs.readFileSync(basePath, 'utf8')) : null;
    const model = loadBuilding(JSON.parse(original));
    if (model.errors.length) throw new Error('건물 검사 오류: ' + model.errors.join(' / '));
    const r = corruptBuilding(model, base, { seed: num('seed', 0), profile: args.profile, source: args.source, stitch: num('stitch', 1), oneway: num('oneway', 1), warp: num('warp', 1) });
    for (const l of r.log) console.log('  · ' + l);
    for (const d of r.dependencies) console.log('  · ' + d);
    if (r.progressChecked) console.log('  ✓ validate.py 진행 탐색·갇힘 검사 통과');
    fs.mkdirSync(path.join(out, 'building'), { recursive: true });
    fs.writeFileSync(path.join(out, 'building', 'building.original.json'), original);
    fs.writeFileSync(path.join(out, 'building', 'corruption.overlay.json'), JSON.stringify(r.overlay, null, 2) + '\n');
    if (base) { fs.mkdirSync(path.join(out, 'data'), { recursive: true }); fs.copyFileSync(basePath, path.join(out, 'data', 'scenario.base.json')); }
    const { buildFolder } = require('../arch/export');
    const res = buildFolder(out);
    if (res.errors.length) throw new Error('침식 결과를 내보내지 못했다: ' + res.errors.join(' / '));
    for (const [p, text] of Object.entries(res.files)) {
      fs.mkdirSync(path.dirname(path.join(out, p)), { recursive: true });
      fs.writeFileSync(path.join(out, p), text);
    }
    const mn = W.topologyMetrics(r.normal), mc = W.topologyMetrics(r.corrupt, r.normal);
    for (const l of W.summaryLines(mc, mn)) console.log(l);
    console.log(`  → ${path.relative(process.cwd(), out)}/`);
    return 0;
  } catch (e) {
    console.error('  ✗ ' + e.message);
    return 1;
  }
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { corruptBuilding, closets, stitchCandidates, onewayCandidates, warpCandidates, VERSION };
