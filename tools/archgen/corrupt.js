#!/usr/bin/env node
// Phase D 위상 침식 (corrupt-1). 생성기 초안(정상 건물) 위에 침식 오버레이를 만든다. 새 건물을 만들지 않고,
// 원본 building.original.json도 고치지 않는다. 결과는 building/corruption.overlay.json 하나다 (docs/corruption_overlay_v1.md).
//
//   node tools/archgen/corrupt.js <초안 폴더> [--seed N] [--stitch 1] [--oneway 1] [--warp 1] [--out <폴더>]
//       → <out>/ (기본 <초안 폴더>-corrupt)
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
const { loadBuilding, DV, OPP, DIRS, rectCells } = require('../arch/building');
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

// opts: { seed, stitch, oneway, warp, progress(기본: 엔딩이 있으면 true) } → { overlay, log, normal, corrupt, dependencies }
function corruptBuilding(model, base = null, opts = {}) {
  const seed = opts.seed == null ? 0 : opts.seed;
  const want = { stitch: opts.stitch == null ? 1 : opts.stitch, oneway: opts.oneway == null ? 1 : opts.oneway, warp: opts.warp == null ? 1 : opts.warp };
  const rng = new Rng(Number.isInteger(seed) ? seed >>> 0 : 0, 'corrupt');
  const source = { by: 'corrupt', version: VERSION, seed, options: want };
  const normal = exportEngine(model, base);
  if (normal.errors.length) throw new Error('정상 건물을 내보내지 못했다: ' + normal.errors.join(' / '));
  const prot = protectedSets(model);
  // 시나리오 층이 규칙을 붙인 개구부 (층마다 id가 겹칠 수 있다: gate_1n은 층마다 있다)
  const baseDoorIds = new Set(Object.entries((base && base.floors) || {}).flatMap(([fid, f]) => Object.keys(f.doors || {}).map(id => `${fid}:${id}`)));
  const ops = [], log = [], touched = new Set(), dependencies = [];
  const progress = opts.progress == null ? hasEnding(base) : !!opts.progress;
  if (progress) {
    const p0 = progressCheck(normal);
    if (!p0.ok) throw new Error('정상 건물이 이미 validate.py를 통과하지 못한다:\n' + p0.out);
  }
  let current = normal;

  const tryOp = op => {
    const ov = loadOverlay(model, makeOverlay(model.data.id, [...ops, op], source));
    if (ov.errors.length) return null;
    const exp = exportEngine(model, base, ov);
    if (exp.errors.length) return null;
    const cmp = W.compareTopology(normal, exp);
    if (cmp.problems.length) return null;
    exp._deps = cmp.dependencies;
    return exp;
  };

  // 후보를 seed로 섞은 뒤 점수 내림차순 (같은 점수면 섞인 순서). 손대지 않은 층의 후보를 먼저 본다.
  const choose = (kind, cands, score) => {
    const order = rng.shuffle(cands.slice());
    const evald = [];
    for (const c of order) {
      const exp = tryOp(c.op);
      if (!exp) continue;
      const s = score(c, exp);
      if (s == null || s <= 0) continue;
      evald.push({ c, exp, s });
    }
    const fresh = evald.filter(e => !touched.has(e.c.floor));
    const pool = (fresh.length ? fresh : evald).sort((a, b) => b.s - a.s);
    let best = null, rejected = 0;
    for (const e of pool) {
      if (progress && !progressCheck(e.exp).ok) { rejected++; continue; }   // 진행·갇힘 검사에서 떨어지면 다음 후보
      best = e; break;
    }
    if (!best) { log.push(`${kind}: 검사를 통과한 후보가 없다 (후보 ${cands.length}개${rejected ? `, 진행 검사 탈락 ${rejected}` : ''})`); return false; }
    ops.push(best.c.op); touched.add(best.c.floor); current = best.exp;
    log.push(`${kind}: ${best.c.op.id} (${best.c.op.note || ''}) 점수 ${best.s} — 위상 검사 통과 ${evald.length}/${cands.length}${progress ? `, 진행 검사 탈락 ${rejected}` : ''}`);
    for (const d of best.exp._deps || []) if (!dependencies.includes(d)) dependencies.push(d);
    return true;
  };

  for (let k = 0; k < want.stitch; k++) {
    const used = new Set(ops.flatMap(o => (o.openings || []).map(g => `${o.floor}:${g}`)));
    const cands = stitchCandidates(model).filter(c => !c.gates.some(g => baseDoorIds.has(`${c.floor}:${g}`)) && !ops.some(o => o.id === c.op.id) && !c.gates.some(g => used.has(`${c.floor}:${g}`)));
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
  }
  for (let k = 0; k < want.oneway; k++) {
    const usedOps = new Set(ops.filter(o => o.op === 'oneway').map(o => JSON.stringify([o.floor, o.opening])));
    const cands = onewayCandidates(model, prot).filter(c => !usedOps.has(JSON.stringify([c.floor, c.op.opening])) && !(typeof c.op.opening === 'string' && baseDoorIds.has(`${c.floor}:${c.op.opening}`)));
    // 점수: 지름길 걸음 = 이 문을 쓰지 않고 같은 곳까지 가는 거리 − 1
    choose('oneway', cands, (c, exp) => {
      const [ux, uy] = c.u, [vx, vy] = [ux + DV[c.pass][0], uy + DV[c.pass][1]];
      const dd = distBetween(exp, [c.floor, ux, uy], [c.floor, vx, vy], { blockEdge: (f, x, y, d) => f === c.floor && x === ux && y === uy && d === c.pass });
      return dd > 0 ? dd - 1 : null;
    });
  }
  for (let k = 0; k < want.warp; k++) {
    const pads = new Set(ops.filter(o => o.op === 'warp').flatMap(o => [o.a, o.b].map(p => `${p.floor}:${p.x},${p.y}`)));
    const cands = warpCandidates(model, prot).filter(c => !pads.has(`${c.op.a.floor}:${c.op.a.x},${c.op.a.y}`) && !pads.has(`${c.op.b.floor}:${c.op.b.x},${c.op.b.y}`));
    // 점수: 워프가 없을 때 두 패드 사이를 걸어야 하는 거리 (짧은 쪽 방향)
    choose('warp', cands, c => {
      const a = [c.op.a.floor, c.op.a.x, c.op.a.y], b = [c.op.b.floor, c.op.b.x, c.op.b.y];
      const d1 = distBetween(current, a, b), d2 = distBetween(current, b, a);
      return d1 > 0 && d2 > 0 ? Math.min(d1, d2) : null;
    });
  }
  const overlay = makeOverlay(model.data.id, ops, source);
  return { overlay, log, normal, corrupt: current, dependencies: W.compareTopology(normal, current).dependencies, progressChecked: progress };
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
  if (!args._.length) { console.error('사용법: node tools/archgen/corrupt.js <초안 폴더> [--seed N] [--stitch 1] [--oneway 1] [--warp 1] [--out <폴더>]'); return 2; }
  const draft = path.resolve(args._[0]);
  const out = path.resolve(args.out || draft.replace(/[\\/]+$/, '') + '-corrupt');
  const num = (k, d) => (args[k] == null ? d : Number(args[k]));
  try {
    const original = fs.readFileSync(path.join(draft, 'building', 'building.original.json'), 'utf8');
    const basePath = path.join(draft, 'data', 'scenario.base.json');
    const base = fs.existsSync(basePath) ? JSON.parse(fs.readFileSync(basePath, 'utf8')) : null;
    const model = loadBuilding(JSON.parse(original));
    if (model.errors.length) throw new Error('건물 검사 오류: ' + model.errors.join(' / '));
    const r = corruptBuilding(model, base, { seed: num('seed', 0), stitch: num('stitch', 1), oneway: num('oneway', 1), warp: num('warp', 1) });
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
