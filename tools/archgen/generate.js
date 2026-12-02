#!/usr/bin/env node
// seed 기반 정상 건축물 생성기 (설계 노트 Phase B, archgen-2). 결과는 building.original.json "초안"이다.
// 사람이 보고 고른 뒤(adopt) 손으로 고치고, 엔진 시나리오는 tools/arch/export.js로 내보낸다.
//
//   node tools/archgen/generate.js --type hospital --seed 412 [--floors 3] [--basements 1] [--length 16] [--min-rooms 2] [--closed 45] [--tries 30] [--out generated]
//       --closed: 닫힌 방(관계자 외 출입금지) 비율 %, 0이면 모든 방이 열린다 (기본은 유형별 closedShare)
//       → <out>/<type>-<seed>/  building/building.original.json, maps/, data/scenario.json(골격), previews/building.svg
//   node tools/archgen/generate.js adopt <초안 폴더> <시나리오 폴더> [--force]
//
// 게임 구조 (archgen-2):
//   - 복도가 한 바퀴 돈다 (ring: 가운데 코어 블록 둘레, court: 중정 둘레) → 층마다 고리가 있다
//   - 방화문으로 복도를 구획(section)으로 나눈다. 구획 경계의 북·남 방화문 한 쌍을 잠그면 그 층에서 구획이 끊긴다.
//     문 id(gate_1n, gate_1s …)와 구획 목록이 층 sections에 남아서 시나리오가 잠글 수 있다. 직선 복도도 끊긴다
//   - 가운데 방은 양쪽 복도로 문이 나기도 하고(관통), 이웃 방끼리 안쪽 문으로 이어지기도 한다
//   - 랜드마크: 로비·현관, 데이룸·기계실 같은 큰 방, 간호사실·안내 데스크 카운터(복도 쪽이 트임), 중정
//   - 동쪽 계단은 일부 층만 잇기도 한다 (층을 오가는 순서가 생긴다)
// 배치 원리: 복도·코어의 줄(y)을 건물 좌표에 고정해서, 층마다 길이·origin이 달라도 코어가 정렬되고 복도에 닿는다.
// 결과는 tools/arch/building.js 검사 + 게임 지표(고리 ≥ 1, 최장 직선 ≤ maxRun, 방화문 쌍이 실제로 구획을 끊음)를
// 통과해야 하고, 못 넘으면 seed에서 파생한 값으로 다시 한다.
'use strict';

const fs = require('fs');
const path = require('path');
const { Rng, mix } = require('./rng');
const TYPES = require('./types');
const { loadBuilding, DIRS, DV, edgeKey } = require('../arch/building');
const { floorMetrics } = require('../arch/metrics');

const VERSION = 'archgen-2.2';   // 2.1: 계단실도 정차 칸 한 칸 + 뒤는 막힌 샤프트 / 2.2: 닫힌 방(관계자 외 출입금지)

class GenError extends Error {}

// 길이 len을 minW~maxW 너비 조각들로 (마지막 조각이 너무 작아지지 않게)
function splitRun(len, minW, maxW, rng) {
  const out = [];
  let left = len;
  while (left > 0) {
    if (left <= maxW) { out.push(left); break; }
    let w = rng.int(minW, maxW);
    if (left - w < minW) w = left - minW >= minW ? left - minW : left;
    out.push(w);
    left -= w;
  }
  return out;
}

// 참인 칸들의 연속 구간 [a, b) 목록
function runsOf(n, pred) {
  const runs = [];
  let a = null;
  for (let x = 0; x <= n; x++) {
    const on = x < n && pred(x);
    if (on && a === null) a = x;
    if (!on && a !== null) { runs.push([a, x]); a = null; }
  }
  return runs;
}

// 구간들을 경계(bounds: x 목록) 자리에서 자른다
function cutRuns(runs, bounds) {
  const out = [];
  for (const [a, b] of runs) {
    let s = a;
    for (const x of bounds) if (x > s && x < b) { out.push([s, x]); s = x; }
    out.push([s, b]);
  }
  return out;
}

class FloorDraft {
  constructor(o) {
    Object.assign(this, o);
    this.grid = new Array(this.w * this.h).fill(null);
    this.spaces = [];
    this.openings = [];
    this.voids = [];
    this.footRects = [{ x: 0, y: 0, w: this.w, h: this.h }];
    this.sections = [];
    this.counter = {};
  }

  newId(prefix) { this.counter[prefix] = (this.counter[prefix] || 0) + 1; return `${prefix}_${this.counter[prefix]}`; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  free(x, y) { return this.inside(x, y) && this.grid[y * this.w + x] === null; }

  mark(id, r) {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (!this.free(x, y)) throw new GenError(`${this.id}: ${id} (${x},${y})가 ${(this.inside(x, y) && this.grid[y * this.w + x]) || '층 밖'}와 겹친다`);
      this.grid[y * this.w + x] = id;
    }
  }

  take(id, type, rects, extra = {}) {
    for (const r of rects) this.mark(id, r);
    const s = { id, type };
    if (extra.name) s.name = extra.name;
    if (extra.no) s.no = extra.no;
    if (extra.use) s.use = extra.use;
    s.rects = rects;
    this.spaces.push(s);
  }

  addVoid(r) { this.mark('void', r); this.voids.push(r); }

  // 중정: footprint에서 뺀다 (바깥)
  addCourt(r) {
    this.mark('court', r);
    const { w, h } = this;
    this.footRects = [
      { x: 0, y: 0, w, h: r.y },
      { x: 0, y: r.y + r.h, w, h: h - r.y - r.h },
      { x: 0, y: r.y, w: r.x, h: r.h },
      { x: r.x + r.w, y: r.y, w: w - r.x - r.w, h: r.h },
    ].filter(q => q.w > 0 && q.h > 0);
  }

  open(type, x, y, dir, len = 1, id = null) {
    const o = {};
    if (id) o.id = id;
    o.type = type;
    o.edge = { x, y, dir };
    if (len > 1) o.len = len;
    this.openings.push(o);
  }

  // [x0, x1) 중 skip이 아닌 칸들의 연속 구간마다 창 하나
  windows(x0, x1, row, dir, skip = () => false) {
    for (const [a, b] of runsOf(x1 - x0, i => !skip(x0 + i))) this.open('window', x0 + a, row, dir, b - a);
  }

  windowsV(y0, y1, col, dir) { if (y1 > y0) this.open('window', col, y0, dir, y1 - y0); }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      elevation: this.elevation,
      height: this.height,
      origin: { x: this.x0, y: 0 },
      size: { w: this.w, h: this.h },
      plan: this.plan,
      footprint: { rects: this.footRects, voids: this.voids },
      sections: this.sections,
      spaces: this.spaces,
      openings: this.openings,
    };
  }
}

// 방 이름: small은 가장 좁은 자리, 나머지 required는 무작위 자리, 남은 자리는 filler 번호순
function assignNames(widths, required, prog, rng, ctx) {
  const count = widths.length;
  const req = required.slice(0, count);
  const slots = new Array(count).fill(null);
  const order = rng.shuffle([...Array(count).keys()]);
  const narrow = order.slice().sort((a, b) => widths[a] - widths[b]);
  for (const r of req.filter(r => r.small)) slots[narrow.find(i => !slots[i])] = { ...r };
  for (const r of req.filter(r => !r.small)) slots[order.find(i => !slots[i])] = { ...r };
  let n = 0;
  return slots.map(s => s || prog.filler(++n, ctx));
}

// 띠 하나를 방으로 나눈다. runs는 이미 구획 경계·코어에서 잘린 구간들.
//   o.doors: 'S' | 'N' | 'either'(가운데 블록: 한쪽 또는 관통)   o.windowDir: 'N' | 'S' | null
//   o.y0, o.depth, o.suite(이웃 방 안쪽 문 확률), o.passThrough
function buildBand(fl, rng, prog, runs, ctx, o, extraRequired = []) {
  const required = [...prog.required, ...extraRequired];
  // 큰 방(big)은 먼저 따로 떼어 낸다
  const cells = [];
  let pieces = runs.slice();
  for (const r of required.filter(r => r.big)) {
    const fit = pieces.filter(([a, b]) => b - a >= r.big[0]);
    if (!fit.length) continue;
    const [a, b] = rng.pick(fit);
    // 남는 조각이 0이거나 minW 이상이 되는 (너비, 자리)만 고른다 — 1칸 자투리가 생기지 않게
    const ok = [];
    for (let w = r.big[0]; w <= Math.min(r.big[1], b - a); w++) {
      for (let off = 0; off <= b - a - w; off++) {
        const l = off, rr = b - a - w - off;
        if ((l === 0 || l >= prog.minW) && (rr === 0 || rr >= prog.minW)) ok.push([w, off]);
      }
    }
    if (!ok.length) continue;
    const [w, off] = rng.pick(ok);
    cells.push({ x: a + off, w, run: [a, b], fixed: r });
    pieces = pieces.flatMap(p => (p[0] === a && p[1] === b ? [[a, a + off], [a + off + w, b]] : [p])).filter(([s, e]) => e > s);
  }
  for (const [a, b] of pieces) {
    if (b - a === 1 && prog.minW > 1) { cells.push({ x: a, w: 1, shaft: true }); continue; }
    let x = a;
    for (const w of splitRun(b - a, prog.minW, prog.maxW, rng)) { cells.push({ x, w }); x += w; }
  }
  cells.sort((p, q) => p.x - q.x);
  const rooms = cells.filter(c => !c.shaft && !c.fixed);
  const names = assignNames(rooms.map(c => c.w), required.filter(r => !r.big), prog, rng, ctx);
  let num = 0;
  const made = [];
  const { y0, depth } = o;
  for (const c of cells) {
    if (c.shaft) { fl.take(fl.newId('ps'), 'solid', [{ x: c.x, y: y0, w: 1, h: depth }]); continue; }   // 설비 샤프트
    const nm = c.fixed || names[rooms.indexOf(c)];
    const extra = { name: nm.name, use: nm.use };
    if (nm.numbered) { num++; extra.no = `${ctx.floorNo}${String(num).padStart(2, '0')}`; }
    const id = fl.newId(nm.use);
    fl.take(id, 'room', [{ x: c.x, y: y0, w: c.w, h: depth }], extra);
    // 복도 쪽 문 (카운터면 트인 경계)
    let sides = [o.doors];
    if (o.doors === 'either') sides = rng.chance(o.passThrough || 0) && !nm.counter ? ['N', 'S'] : [rng.chance(0.5) ? 'N' : 'S'];
    for (const s of sides) {
      const row = s === 'S' ? y0 + depth - 1 : y0;
      if (nm.counter) { const len = Math.min(2, c.w); fl.open('open', c.x + rng.int(0, c.w - len), row, s, len); continue; }
      const dx = c.w >= 3 ? rng.int(1, c.w - 2) : rng.int(0, c.w - 1);
      fl.open('door', c.x + dx, row, s);
    }
    if (o.windowDir) {
      const len = c.w >= 3 ? rng.int(1, 2) : 1;
      fl.open('window', c.x + rng.int(0, c.w - len), o.windowDir === 'N' ? y0 : y0 + depth - 1, o.windowDir, len);
      if (c.x === 0) fl.open('window', 0, y0 + rng.int(0, depth - 1), 'W');
      if (c.x + c.w === fl.w) fl.open('window', fl.w - 1, y0 + rng.int(0, depth - 1), 'E');
    }
    made.push({ id, x: c.x, w: c.w });
  }
  // 이웃한 방끼리 안쪽 문 (같은 구간 안에서만 — 구획 경계를 넘지 않게)
  if (o.suite) {
    for (let i = 0; i + 1 < made.length; i++) {
      const p = made[i], q = made[i + 1];
      if (p.x + p.w !== q.x || !runs.some(([a, b]) => p.x >= a && q.x + q.w <= b)) continue;
      if (rng.chance(o.suite)) fl.open('door', p.x + p.w - 1, y0 + rng.int(0, depth - 1), 'E');
    }
  }
  return made;
}

function levelsOf(nAbove, nBelow) {
  const out = [];
  for (let i = nAbove; i >= 1; i--) {
    out.push({ id: `${i}F`, level: i === 1 ? 'ground' : 'upper', n: i, floorNo: String(i),
      elevation: i === 1 ? 0 : 4 + 3.5 * (i - 2), height: i === 1 ? 4 : 3.5 });
  }
  for (let j = 1; j <= nBelow; j++) out.push({ id: `B${j}`, level: 'basement', n: j, floorNo: `B${j}`, elevation: -3.5 * j, height: 3.5 });
  return out;
}

// 구획 경계 x 목록. 경계 bx = (bx-1, bx) 사이의 세로 경계. 구획 길이는 seg[0]~seg[1], allowed(bx)를 만족
function chooseBounds(w, seg, allowed, rng) {
  const m = Math.max(1, Math.ceil(w / seg[1]) - 1);
  const cand = [];
  for (let x = 2; x <= w - 2; x++) if (allowed(x)) cand.push(x);
  for (let t = 0; t < 80; t++) {
    const pick = rng.shuffle(cand).slice(0, m).sort((p, q) => p - q);
    if (pick.length < m) break;
    const pts = [0, ...pick, w];
    if (pts.slice(1).every((x, i) => x - pts[i] >= seg[0] && x - pts[i] <= seg[1])) return pick;
  }
  return null;
}

function attempt(typeName, T, opts, seed) {
  const rm = new Rng(seed, 'mass');
  const nAbove = opts.floors != null ? opts.floors : rm.int(...T.floorsAbove);
  const nBelow = opts.basements != null ? opts.basements : rm.int(...T.floorsBelow);
  const L = opts.length != null ? opts.length : rm.int(...T.length);
  const a = rm.int(...T.northDepth), c = rm.int(...T.centerDepth), b = rm.int(...T.southDepth);
  const H = a + c + b + 2;
  const rowN = a, rowS = a + c + 1, c0 = a + 1, c1 = a + c;   // 복도 줄, 가운데 줄 범위
  const court = T.center === 'court';
  const k = court ? rm.int(...T.wing) : 0;
  const levels = levelsOf(nAbove, nBelow);
  const all = levels.map(l => l.id);
  const above = levels.filter(l => l.level !== 'basement').map(l => l.id);
  const top = levels[0];

  // ---------------------------------------------------------------- 코어 (탑 시작 기준 상대 x)
  const rc = new Rng(seed, 'cores');
  const side = () => (rc.chance(0.5) ? 'N' : 'S');
  const cores = [];
  const subset = () => {
    if (levels.length < 3 || rc.chance(T.eastStairsAll)) return all;
    const len = rc.int(2, levels.length - 1), st = rc.int(0, levels.length - len);
    return all.slice(st, st + len);
  };
  if (court) {
    // 북쪽 방 띠의 양 끝: 모퉁이에 붙이거나 교실 한 칸(4) 너머에 — 그 사이에 1~3칸 자투리가 남지 않게
    const p = rc.pick([0, 4]), q = rc.pick([L - 1, L - 5]);
    cores.push({ id: 'stairs_w', type: 'stairs', name: '서쪽 계단', mark: 'A', rel: p, band: 'north', door: 'S', floors: all });
    cores.push({ id: 'stairs_e', type: 'stairs', name: '동쪽 계단', mark: 'B', rel: q, band: 'north', door: 'S', floors: subset() });
    if (rc.chance(T.elevator)) cores.push({ id: 'elev', type: 'elevator', name: '엘리베이터', mark: 'E', rel: p + 1, band: 'north', door: 'S', floors: all });
  } else {
    // 가운데 블록: 연결 복도(층 끝 열)에 바로 붙이거나 두 칸 띄운다 — 1칸 자투리가 남지 않게
    const p = rc.pick([1, 3]), q = rc.pick([L - 2, L - 4]), mid = Math.floor(L / 2);
    cores.push({ id: 'stairs_w', type: 'stairs', name: '서쪽 계단', mark: 'A', rel: p, band: 'center', door: side(), floors: all });
    if (rc.chance(T.elevator)) cores.push({ id: 'elev', type: 'elevator', name: '엘리베이터', mark: 'E', rel: rc.int(mid - 1, mid + 1), band: 'center', door: side(), floors: nBelow && rc.chance(T.elevatorToBasement) ? all : above });
    cores.push({ id: 'stairs_e', type: 'stairs', name: '동쪽 계단', mark: 'B', rel: q, band: 'center', door: side(), floors: subset() });
  }
  for (let i = cores.length - 1; i >= 0; i--) if (cores[i].floors.length < 2) cores.splice(i, 1);
  const rels = cores.map(x => x.rel);
  const lo = court ? 0 : 1, hi = court ? L - 1 : L - 2;   // 가운데 블록 코어는 연결 복도 열을 피한다
  if (new Set(rels).size !== rels.length || rels.some(r => r < lo || r > hi)) throw new GenError(`코어 자리가 겹치거나 탑(길이 ${L}) 끝에 닿는다`);

  // ---------------------------------------------------------------- 층별 범위 (탑 기준 x0, 길이)
  const ext = {};
  const pl = T.podium && rm.chance(0.6) ? rm.int(1, T.podium) : 0;
  const pr = T.podium && rm.chance(0.6) ? rm.int(1, T.podium) : 0;
  const bl = nBelow && T.basementExt && rm.chance(0.6) ? rm.int(1, T.basementExt) : 0;
  const br = nBelow && T.basementExt && rm.chance(0.6) ? rm.int(1, T.basementExt) : 0;
  for (const l of levels) {
    if (l.level === 'ground') ext[l.id] = { x0: -pl, w: L + pl + pr };
    else if (l.level === 'basement') ext[l.id] = { x0: -bl, w: L + bl + br };
    else ext[l.id] = { x0: 0, w: L };
  }
  if (nAbove >= 3 && rm.chance(T.topSetback)) {
    const onTop = cores.filter(x => x.floors.includes(top.id)).map(x => x.rel);
    // 연결 복도(층 양 끝 열)가 코어 열과 겹치지 않게
    const sl = rm.int(0, Math.max(0, Math.min(2, Math.min(...onTop) - 1)));
    const sr = rm.int(0, Math.max(0, Math.min(2, L - 2 - Math.max(...onTop))));
    ext[top.id] = { x0: sl, w: L - sl - sr };
  }
  if (T.lift && nBelow && pr >= 2 && br >= 2) cores.push({ id: 'lift', type: 'elevator', name: '화물 리프트', mark: 'L', rel: L, band: 'center', door: side(), floors: ['1F', 'B1'] });
  const shift = Math.max(pl, bl);
  // 1층 로비·현관 (탑 안), 2층 아트리움 (로비 위)
  const hw = Math.min(rm.int(...T.hall.w), L - 4);
  // 1층 로비는 복도와 트여 있어 그 앞에는 방화문을 둘 수 없다 → 방화문을 놓을 수 있는 자리를 고른다
  const gw = ext[levels.find(l => l.level === 'ground').id].w;
  const hallOk = hr => !!chooseBounds(gw, T.segment, x => !(x > hr + pl && x < hr + pl + hw) && (!court || (x >= k && x <= gw - k)), new Rng(seed, `hall:${hr}`));
  const hcand = rm.shuffle([...Array(L - hw + 1).keys()]);
  const hrel = hcand.find(hallOk);
  if (hrel == null) throw new GenError(`1층 로비(폭 ${hw}) 둘레에 방화문을 놓을 자리가 없다 (1층 폭 ${gw})`);
  let atrium = null;
  if (T.atrium && !court && nAbove >= 2 && rm.chance(T.atrium)) {
    const vlen = rm.int(2, Math.min(4, hw));
    atrium = { rel: hrel + rm.int(0, hw - vlen), len: vlen };
  }
  const sideDoor = rm.chance(T.sideDoor);

  // ---------------------------------------------------------------- 층
  const rn = new Rng(seed, 'names');
  const name = opts.name || rn.pick(T.names);
  const entrances = [];
  const drafts = [];
  for (const lv of levels) {
    const fl = new FloorDraft({ id: lv.id, name: T.floorName[lv.level](lv.n), elevation: lv.elevation, height: lv.height,
      x0: shift + ext[lv.id].x0, w: ext[lv.id].w, h: H, level: lv.level, plan: court ? 'court' : 'ring' });
    const W = fl.w;
    const rf = new Rng(seed, `floor:${lv.id}`);
    const ctx = { floorNo: lv.floorNo, floorN: lv.n };
    const bands = T.bands[lv.level];
    const local = rel => shift + rel - fl.x0;
    const lit = lv.level !== 'basement';   // 창
    const ground = lv.level === 'ground';
    const hx0 = local(hrel), hx1 = hx0 + hw;

    if (court) {
      if (W - 2 * k < 3) throw new GenError(`${lv.id}: 중정이 너무 좁다 (폭 ${W}, 날개 ${k})`);
      fl.addCourt({ x: k, y: c0, w: W - 2 * k, h: c });
    }
    // 구획 경계 (방화문 자리)
    const bounds = chooseBounds(W, T.segment, x => {
      if (ground && x > hx0 && x < hx1) return false;           // 로비가 복도와 트여 있어 돌아갈 수 있다
      if (court && (x < k || x > W - k)) return false;          // 날개 연결 복도를 사이에 두어야 끊긴다
      return true;
    }, rf);
    if (!bounds) throw new GenError(`${lv.id}: 방화문 자리를 찾지 못했다 (폭 ${W})`);
    const slices = [0, ...bounds, W].slice(1).map((x, i, arr) => [i === 0 ? 0 : arr[i - 1], x]);
    const conn = court ? [k - 1, W - k] : [0, W - 1];          // 북·남 복도를 잇는 연결 복도 열
    slices.forEach(([s, e], i) => {
      const rects = [{ x: s, y: rowN, w: e - s, h: 1 }, { x: s, y: rowS, w: e - s, h: 1 }];
      for (const cx of conn) if (cx >= s && cx < e) rects.push({ x: cx, y: c0, w: 1, h: c });
      fl.take(`corridor_${i + 1}`, 'corridor', rects, { use: 'corridor' });
    });
    const gates = bounds.map((bx, i) => {
      fl.open('door', bx - 1, rowN, 'E', 1, `gate_${i + 1}n`);
      fl.open('door', bx - 1, rowS, 'E', 1, `gate_${i + 1}s`);
      return [`gate_${i + 1}n`, `gate_${i + 1}s`];
    });
    const dirWord = (i, n) => (n === 2 ? ['서쪽', '동쪽'][i] : ['서쪽', '중앙', '동쪽', '동쪽 끝'][Math.min(i, 3)]);
    fl.sections = slices.map(([s, e], i) => ({
      id: `sec_${i + 1}`,
      name: `${dirWord(i, slices.length)} ${T.sectionWord[lv.level]}`,
      rects: [{ x: s, y: 0, w: e - s, h: H }],
      gates: [...(gates[i - 1] || []), ...(gates[i] || [])],
    }));

    // 코어
    for (const co of cores) {
      if (!co.floors.includes(lv.id)) continue;
      const lx = local(co.rel);
      if (co.band === 'center') {
        if (lx < 1 || lx > W - 2) throw new GenError(`${co.id}가 ${lv.id}의 가운데 블록 밖이다`);
        const stopRow = co.door === 'N' ? c0 : c1;
        // 계단·엘리베이터 모두 정차 칸 한 칸만 통행 공간이고, 그 뒤는 막힌 샤프트 (계단실 너머로 들어가지 못하게)
        if (c > 1) fl.take(`${co.id}_shaft`, 'solid', [{ x: lx, y: co.door === 'N' ? c0 + 1 : c0, w: 1, h: c - 1 }]);
        fl.take(co.id, co.type, [{ x: lx, y: stopRow, w: 1, h: 1 }]);
        fl.open('door', lx, stopRow, co.door);
        co.stopRow = stopRow;
      } else {
        if (lx < 0 || lx >= W) throw new GenError(`${co.id}가 ${lv.id} 밖이다`);
        if (a > 1) fl.take(`${co.id}_shaft`, 'solid', [{ x: lx, y: 0, w: 1, h: a - 1 }]);
        fl.take(co.id, co.type, [{ x: lx, y: a - 1, w: 1, h: 1 }]);
        fl.open('door', lx, a - 1, 'S');
        co.stopRow = a - 1;
      }
    }

    // 북쪽 방 띠
    let extraReq = [];
    if (T.specials && lv.level === 'upper') extraReq = [{ name: T.specials[(lv.n - 2) % T.specials.length], use: 'special' }];
    buildBand(fl, rf, bands.north, cutRuns(runsOf(W, x => fl.free(x, 0)), bounds), ctx,
      { y0: 0, depth: a, doors: 'S', windowDir: lit ? 'N' : null, suite: T.suite }, extraReq);

    // 남쪽: 1층 로비·현관, 2층 아트리움, 나머지 방
    if (ground) {
      fl.take(T.hall.use, 'room', [{ x: hx0, y: rowS + 1, w: hw, h: b }], { name: T.hall.name, use: T.hall.use });
      fl.open('open', hx0, rowS + 1, 'N', hw, `${T.hall.use}_open`);
      const dl = hw >= 4 ? 2 : 1, ex = hx0 + Math.floor((hw - dl) / 2);
      fl.open('door', ex, H - 1, 'S', dl, 'door_main');
      fl.windows(hx0, hx1, H - 1, 'S', x => x >= ex && x < ex + dl);
      entrances.push({ id: 'main', name: '정문', floor: lv.id, opening: 'door_main' });
    }
    if (atrium && lv.id === '2F') {
      const vx = local(atrium.rel);
      fl.addVoid({ x: vx, y: rowS + 1, w: atrium.len, h: b });
      fl.open('window', vx, rowS, 'S', atrium.len, 'atrium_glass');
    }
    buildBand(fl, rf, bands.south, cutRuns(runsOf(W, x => fl.free(x, rowS + 1)), bounds), ctx,
      { y0: rowS + 1, depth: b, doors: 'N', windowDir: lit ? 'S' : null, suite: T.suite });

    // 가운데
    if (court) {
      // 날개 방 (연결 복도 바깥쪽), 중정 쪽 창
      const wingNames = rf.shuffle(bands.wing);
      [[0, k - 1, 'E', 'W'], [W - k + 1, W, 'W', 'E']].forEach(([x0, x1, door, out], i) => {
        if (x1 - x0 < 1) return;
        fl.take(fl.newId('wing'), 'room', [{ x: x0, y: c0, w: x1 - x0, h: c }], { name: wingNames[i % wingNames.length], use: 'support' });
        fl.open('door', door === 'E' ? x1 - 1 : x0, c0 + rf.int(0, c - 1), door);
        if (lit) fl.windowsV(c0, c1 + 1, out === 'W' ? 0 : W - 1, out);
      });
      if (lit) {
        fl.windows(k, W - k, rowN, 'S');
        fl.windows(k, W - k, rowS, 'N');
        fl.windowsV(c0, c1 + 1, k - 1, 'E');
        fl.windowsV(c0, c1 + 1, W - k, 'W');
      }
    } else {
      buildBand(fl, rf, bands.center, cutRuns(runsOf(W, x => x > 0 && x < W - 1 && fl.free(x, c0)), bounds), ctx,
        { y0: c0, depth: c, doors: 'either', windowDir: null, passThrough: T.passThrough });
      if (lit) { fl.windowsV(c0, c1 + 1, 0, 'W'); fl.windowsV(c0, c1 + 1, W - 1, 'E'); }
    }

    // 복도 양 끝
    if (lit) {
      if (ground && sideDoor) {
        fl.open('door', 0, rowN, 'W', 1, 'door_back');
        entrances.push({ id: 'back', name: '후문', floor: lv.id, opening: 'door_back' });
      } else fl.open('window', 0, rowN, 'W');
      fl.open('window', 0, rowS, 'W');
      fl.open('window', W - 1, rowN, 'E');
      fl.open('window', W - 1, rowS, 'E');
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fl.free(x, y)) throw new GenError(`${lv.id}: (${x},${y})가 비었다`);
    drafts.push(fl);
  }

  const floorById = Object.fromEntries(drafts.map(f => [f.id, f]));
  const building = {
    schemaVersion: 1,
    id: `${typeName}-${opts.seedLabel}`,
    name,
    buildingType: typeName,
    source: { by: 'archgen', version: VERSION, type: typeName, seed: opts.seedLabel, attempt: opts.attempt, options: opts.given },
    units: { cellMeters: 2 },
    floors: drafts.map(f => f.toJSON()),
    cores: cores.map(co => ({
      id: co.id, type: co.type, name: co.name, mark: co.mark,
      at: { x: shift + co.rel, y: co.stopRow },
      stops: levels.filter(l => co.floors.includes(l.id)).reverse().map(l => ({ floor: l.id, cell: { x: shift + co.rel - floorById[l.id].x0, y: co.stopRow } })),
    })),
    entrances,
  };

  closeRooms(building, T, seed, opts.closed != null ? opts.closed / 100 : T.closedShare);

  // ---------------------------------------------------------------- 검사
  const model = loadBuilding(building);
  if (model.errors.length) throw new GenError('건물 검사 오류: ' + model.errors.join(' / '));
  const bad = model.warnings.filter(w => !w.includes('바닥 없는 칸(void)'));
  if (bad.length) throw new GenError('건물 검사 경고: ' + bad.join(' / '));
  const minRooms = opts.minRooms != null ? opts.minRooms : 2;
  for (const f of drafts) {
    const named = f.spaces.filter(s => s.name).length;
    if (named < minRooms) throw new GenError(`${f.id}: 방이 ${named}개로 최소 ${minRooms}개보다 적다`);
    const fl = model.floorById[f.id];
    const m = floorMetrics(fl);
    if (m.loops < 1) throw new GenError(`${f.id}: 고리가 없다`);
    if (m.maxRun > T.maxRun) throw new GenError(`${f.id}: 직선 시야 ${m.maxRun}칸이 ${T.maxRun}칸보다 길다`);
    checkGates(fl, f.sections);
  }
  return { building, model };
}

// 닫힌 방 (관계자 외 출입금지, playtest 지적: 방을 하나하나 훑는 피로). 문패와 공간은 그대로, 문만 열리지 않는다
// (내보낼 때 blocked 문 규칙 + 문패 note). 문으로만 드나드는 이름 있는 방 중에서, 랜드마크는 빼고 고른다.
// 배치가 끝난 뒤 따로 난수 스트림을 써서, 같은 seed면 방 배치는 그대로고 닫힌 방만 고른다.
function closeRooms(building, T, seed, share) {
  if (!(share > 0)) return;
  const rng = new Rng(seed, 'closed');
  for (const f of building.floors) {
    const at = new Map();
    for (const sp of f.spaces) for (const r of sp.rects) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) at.set(`${x},${y}`, sp);
    const ways = new Map();   // 방 → 드나드는 개구부 종류들
    for (const op of f.openings) {
      if (op.type === 'window') continue;
      const len = op.len || 1, e = op.edge;
      for (let i = 0; i < len; i++) {
        const x = e.dir === 'N' || e.dir === 'S' ? e.x + i : e.x, y = e.dir === 'N' || e.dir === 'S' ? e.y : e.y + i;
        const [dx, dy] = DV[e.dir];
        for (const sp of [at.get(`${x},${y}`), at.get(`${x + dx},${y + dy}`)]) if (sp) { if (!ways.has(sp)) ways.set(sp, []); ways.get(sp).push(op.type); }
      }
    }
    const named = f.spaces.filter(sp => sp.type === 'room' && sp.name);
    const ok = named.filter(sp => !T.keepOpen.includes(sp.use) && (ways.get(sp) || []).length && ways.get(sp).every(t => t === 'door'));
    const k = Math.min(Math.round(share * ok.length), Math.max(0, named.length - T.minOpenRooms));
    for (const sp of rng.shuffle(ok).slice(0, k)) sp.access = 'closed';
  }
}

// 구획 경계마다 방화문 한 쌍을 잠그면 그 층에서 양쪽이 끊기는지
function checkGates(fl, sections) {
  for (let i = 0; i + 1 < sections.length; i++) {
    const shared = sections[i].gates.filter(g => sections[i + 1].gates.includes(g));
    const locked = new Set();
    for (const g of shared) for (const [x, y, d] of fl.openingById[g].edges) locked.add(edgeKey(x, y, d));
    const r0 = sections[i].rects[0];
    const inSec = (sec, x) => x >= sec.rects[0].x && x < sec.rects[0].x + sec.rects[0].w;
    let start = null;
    for (let y = 0; y < fl.h && !start; y++) for (let x = r0.x; x < r0.x + r0.w && !start; x++) if (fl.passable(x, y)) start = [x, y];
    const seen = new Set([start.join(',')]);
    const q = [start];
    while (q.length) {
      const [x, y] = q.pop();
      if (inSec(sections[i + 1], x)) throw new GenError(`${fl.id}: ${shared.join('·')}를 잠가도 ${sections[i + 1].name} 쪽으로 갈 수 있다`);
      for (const d of DIRS) {
        if (!fl.walkable(x, y, d) || locked.has(edgeKey(x, y, d))) continue;
        const nx = x + DV[d][0], ny = y + DV[d][1], key = `${nx},${ny}`;
        if (!seen.has(key)) { seen.add(key); q.push([nx, ny]); }
      }
    }
  }
}

const OPTION_RANGES = { floors: [1, 8], basements: [0, 3], length: [12, 40], tries: [1, 200], minRooms: [1, 60], closed: [0, 90] };

// opts: { type, seed, floors?, basements?, length?, name?, tries?, minRooms?(층마다 이름 있는 방 최소 개수, 기본 2) }
// → { building, model, attempt, failures }  (실패하면 building = null, failures에 시도마다 이유)
function generateBuilding(opts) {
  const T = TYPES[opts.type];
  if (!T) return { building: null, failures: [`알 수 없는 건물 유형 ${JSON.stringify(opts.type)} (가능: ${Object.keys(TYPES).join(', ')})`] };
  for (const [key, [lo, hi]] of Object.entries(OPTION_RANGES)) {
    const v = opts[key];
    if (v != null && !(Number.isInteger(v) && v >= lo && v <= hi)) return { building: null, failures: [`--${key}는 ${lo}~${hi} 정수 (${JSON.stringify(v)})`] };
  }
  const seedLabel = opts.seed == null ? 0 : opts.seed;
  const base = Number.isInteger(seedLabel) && seedLabel >= 0 ? seedLabel >>> 0 : mix(0, String(seedLabel));
  const given = {};
  for (const key of ['floors', 'basements', 'length', 'name', 'minRooms', 'closed']) if (opts[key] != null) given[key] = opts[key];
  const tries = opts.tries || 30;
  const failures = [];
  for (let n = 0; n < tries; n++) {
    const seed = n === 0 ? base : mix(base, `attempt:${n}`);
    try {
      const r = attempt(opts.type, T, { ...opts, seedLabel, attempt: n, given }, seed);
      return { ...r, attempt: n, failures };
    } catch (e) {
      if (!(e instanceof GenError)) throw e;
      failures.push(`시도 ${n}: ${e.message}`);
    }
  }
  return { building: null, failures };
}

// ---------------------------------------------------------------- CLI
function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s.startsWith('--')) {
      const key = s.slice(2);
      if (key === 'force') { o.force = true; continue; }
      o[key] = argv[++i];
    } else o._.push(s);
  }
  return o;
}

function writeDraft(dir, building) {
  const { buildFolder } = require('../arch/export');
  fs.mkdirSync(path.join(dir, 'building'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'building', 'building.original.json'), JSON.stringify(building, null, 2) + '\n');
  const res = buildFolder(dir);
  if (res.errors.length) throw new Error('초안을 엔진 형식으로 내보내지 못했다: ' + res.errors.join(' / '));
  for (const [p, text] of Object.entries(res.files)) {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), text);
  }
  return res;
}

function adopt(draft, scenario, force) {
  const src = path.join(draft, 'building', 'building.original.json');
  const dst = path.join(scenario, 'building', 'building.original.json');
  if (!fs.existsSync(src)) throw new Error(`${src}가 없다`);
  if (fs.existsSync(dst) && !force) throw new Error(`${dst}가 이미 있다. 손으로 고친 채택본일 수 있어서 덮어쓰지 않는다 (--force)`);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  return dst;
}

function main(argv) {
  const args = parseArgs(argv);
  try {
    if (args._[0] === 'adopt') {
      if (args._.length < 3) { console.error('사용법: node tools/archgen/generate.js adopt <초안 폴더> <시나리오 폴더> [--force]'); return 2; }
      const dst = adopt(path.resolve(args._[1]), path.resolve(args._[2]), args.force);
      console.log(`  ✓ ${dst}\n  다음: node tools/arch/export.js ${args._[2]}`);
      return 0;
    }
    const num = key => (args[key] == null ? undefined : (/^-?\d+$/.test(args[key]) ? Number(args[key]) : args[key]));
    const opts = { type: args.type || 'hospital', seed: num('seed') ?? 0, floors: num('floors'), basements: num('basements'), length: num('length'), tries: num('tries'), minRooms: num('min-rooms'), closed: num('closed'), name: args.name };
    const r = generateBuilding(opts);
    if (!r.building) { for (const f of r.failures) console.error('  ✗ ' + f); return 1; }
    const dir = path.resolve(args.out || 'generated', `${opts.type}-${opts.seed}`);
    const res = writeDraft(dir, r.building);
    const bld = r.building;
    console.log(`  ✓ ${bld.id} "${bld.name}" (시도 ${r.attempt})`);
    console.log('    층    크기   origin  평면   방  구획  고리 막다른 직선  이름');
    for (const f of bld.floors) {
      const m = floorMetrics(r.model.floorById[f.id]);
      console.log(`    ${f.id.padEnd(4)} ${(f.size.w + '×' + f.size.h).padEnd(6)} (${f.origin.x},${f.origin.y})`.padEnd(24) +
        `${f.plan.padEnd(6)} ${String(f.spaces.filter(s => s.name).length).padStart(2)}  ${String(f.sections.length).padStart(3)}  ${String(m.loops).padStart(4)} ${String(m.deadEnds).padStart(5)} ${String(m.maxRun).padStart(4)}  ${f.name}`);
    }
    console.log(`    코어: ${bld.cores.map(co => `${co.id}(${co.stops.map(s => s.floor).join('·')})`).join(', ')}`);
    for (const w of res.warnings) console.log('  ! ' + w);
    for (const f of r.failures) console.log('  (다시 시도함) ' + f);
    console.log(`  → ${path.relative(process.cwd(), dir)}/`);
    return 0;
  } catch (e) {
    console.error('  ✗ ' + e.message);
    return 1;
  }
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { generateBuilding, splitRun, runsOf, cutRuns, chooseBounds, adopt, writeDraft, VERSION };
