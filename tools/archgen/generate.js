#!/usr/bin/env node
// seed 기반 정상 건축물 생성기 (설계 노트 Phase B). 결과는 building.original.json "초안"이다.
// 사람이 보고 고른 뒤(adopt) 손으로 고치고, 엔진 시나리오는 tools/arch/export.js로 내보낸다.
//
//   node tools/archgen/generate.js --type hospital --seed 412 [--floors 3] [--basements 1] [--length 18] [--min-rooms 2] [--tries 20] [--out generated]
//       → <out>/<type>-<seed>/  building/building.original.json, maps/, data/scenario.json(골격), previews/building.svg
//   node tools/archgen/generate.js adopt <초안 폴더> <시나리오 폴더> [--force]
//       → 초안의 building.original.json을 시나리오 폴더로 복사 (이미 있으면 --force 없이는 거절)
//
// 배치 원리: 복도(척추)를 건물 좌표의 한 줄에 고정하고, 계단·엘리베이터는 그 바로 북쪽 칸에 둔다.
// 층마다 길이·origin이 달라도(포디움, 지하 확장, 맨 위층 셋백) 코어가 같은 건물 좌표에 서고 늘 복도에 닿는다.
// 남은 방 띠를 너비 범위로 나눠 방을 만들고, 방마다 복도 쪽 문과 바깥 쪽 창을 낸다.
'use strict';

const fs = require('fs');
const path = require('path');
const { Rng, mix } = require('./rng');
const TYPES = require('./types');
const { loadBuilding } = require('../arch/building');

const VERSION = 'archgen-1';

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

class FloorDraft {
  constructor(o) {
    Object.assign(this, o);
    this.grid = new Array(this.w * this.h).fill(null);
    this.spaces = [];
    this.openings = [];
    this.voids = [];
    this.counter = {};
  }

  newId(prefix) { this.counter[prefix] = (this.counter[prefix] || 0) + 1; return `${prefix}_${this.counter[prefix]}`; }

  free(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h && this.grid[y * this.w + x] === null; }

  mark(id, r) {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (!this.free(x, y)) throw new GenError(`${this.id}: ${id} (${x},${y})가 ${(this.inside(x, y) && this.grid[y * this.w + x]) || '층 밖'}와 겹친다`);
      this.grid[y * this.w + x] = id;
    }
  }

  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }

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

  open(type, x, y, dir, len = 1, id = null) {
    const o = {};
    if (id) o.id = id;
    o.type = type;
    o.edge = { x, y, dir };
    if (len > 1) o.len = len;
    this.openings.push(o);
  }

  // 마스크가 참인 칸들에 창 (연속 구간마다 하나)
  windows(x0, x1, row, dir, skip = () => false) {
    for (const [a, b] of runsOf(x1 - x0, i => !skip(x0 + i))) this.open('window', x0 + a, row, dir, b - a);
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      elevation: this.elevation,
      height: this.height,
      origin: { x: this.x0, y: 0 },
      size: { w: this.w, h: this.h },
      plan: this.plan,
      footprint: { rects: [{ x: 0, y: 0, w: this.w, h: this.h }], voids: this.voids },
      spaces: this.spaces,
      openings: this.openings,
    };
  }
}

// 방 이름: required 중 small(화장실·린넨실 등)은 가장 좁은 자리에, 나머지 required는 무작위 자리에,
// 남은 자리는 filler 번호순. widths는 자리마다 너비.
function assignNames(widths, prog, rng, ctx) {
  const count = widths.length;
  const req = prog.required.slice(0, count);
  const slots = new Array(count).fill(null);
  const order = rng.shuffle([...Array(count).keys()]);                 // 같은 너비끼리는 무작위
  const narrow = order.slice().sort((a, b) => widths[a] - widths[b]);   // 안정 정렬: 너비순, 같으면 위 순서
  for (const r of req.filter(r => r.small)) slots[narrow.find(i => !slots[i])] = { ...r };
  for (const r of req.filter(r => !r.small)) slots[order.find(i => !slots[i])] = { ...r };
  let n = 0;
  return slots.map(s => s || prog.filler(++n, ctx));
}

// 한 방 띠(rows y0..y0+depth-1)의 빈 구간들을 방으로 나눈다. 문은 doorDir(복도 쪽), 창은 o.windowDir(바깥 쪽).
function buildBand(fl, rng, prog, runs, y0, depth, doorDir, ctx, o) {
  const cells = [];
  for (const [a, b] of runs) {
    if (b - a === 1 && prog.minW > 1) { cells.push({ x: a, w: 1, shaft: true }); continue; }
    let x = a;
    for (const w of splitRun(b - a, prog.minW, prog.maxW, rng)) { cells.push({ x, w }); x += w; }
  }
  const rooms = cells.filter(c => !c.shaft);
  const names = assignNames(rooms.map(c => c.w), prog, rng, ctx);
  let num = 0;
  for (const c of cells) {
    if (c.shaft) { fl.take(fl.newId('ps'), 'solid', [{ x: c.x, y: y0, w: 1, h: depth }]); continue; }   // 설비 샤프트
    const nm = names[rooms.indexOf(c)];
    const extra = { name: nm.name, use: nm.use };
    if (nm.numbered) { num++; extra.no = `${ctx.floorNo}${String(num).padStart(2, '0')}`; }
    fl.take(fl.newId(nm.use), 'room', [{ x: c.x, y: y0, w: c.w, h: depth }], extra);
    const dx = c.w >= 3 ? rng.int(1, c.w - 2) : rng.int(0, c.w - 1);
    fl.open('door', c.x + dx, doorDir === 'S' ? y0 + depth - 1 : y0, doorDir);
    if (o.windows) {
      const len = c.w >= 3 ? rng.int(1, 2) : 1;
      fl.open('window', c.x + rng.int(0, c.w - len), o.windowDir === 'N' ? y0 : y0 + depth - 1, o.windowDir, len);
      if (c.x === 0) fl.open('window', 0, y0 + rng.int(0, depth - 1), 'W');
      if (c.x + c.w === fl.w) fl.open('window', fl.w - 1, y0 + rng.int(0, depth - 1), 'E');
    }
  }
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

function attempt(typeName, T, opts, seed) {
  const rm = new Rng(seed, 'mass');
  const nAbove = opts.floors != null ? opts.floors : rm.int(...T.floorsAbove);
  const nBelow = opts.basements != null ? opts.basements : rm.int(...T.floorsBelow);
  const L = opts.length != null ? opts.length : rm.int(...T.length);
  const nd = rm.int(...T.northDepth);
  const sd = T.southDepth ? rm.int(...T.southDepth) : 0;
  const H = nd + 1 + sd;
  const levels = levelsOf(nAbove, nBelow);
  const all = levels.map(l => l.id);
  const above = levels.filter(l => l.level !== 'basement').map(l => l.id);
  const top = levels[0];

  // ---------------------------------------------------------------- 코어 (탑 시작 기준 상대 x)
  const rc = new Rng(seed, 'cores');
  const cores = [];
  if (T.plans.ground === 'single') {
    const a = rc.int(1, 2), b = rc.int(L - 3, L - 2);
    cores.push({ id: 'stairs_w', type: 'stairs', name: '서쪽 계단', mark: 'A', rel: a, floors: all });
    cores.push({ id: 'stairs_e', type: 'stairs', name: '동쪽 계단', mark: 'B', rel: b, floors: all });
    if (rc.chance(T.elevator)) cores.push({ id: 'elev', type: 'elevator', name: '엘리베이터', mark: 'E', rel: a + 1, floors: all });
  } else {
    const a = rc.int(1, 3), b = rc.int(L - 4, L - 2);
    cores.push({ id: 'stairs_w', type: 'stairs', name: '서쪽 계단', mark: 'A', rel: a, floors: all });
    const hasElev = rc.chance(T.elevator);
    if (hasElev) cores.push({ id: 'elev', type: 'elevator', name: '엘리베이터', mark: 'E', rel: b, floors: nBelow && rc.chance(T.elevatorToBasement) ? all : above });
    if (T.secondStairs && L >= T.secondStairs) cores.push({ id: 'stairs_e', type: 'stairs', name: '동쪽 계단', mark: 'B', rel: hasElev ? b + 1 : b, floors: all });
  }
  for (let i = cores.length - 1; i >= 0; i--) if (cores[i].floors.length < 2) cores.splice(i, 1);   // 한 층뿐인 건물·엘리베이터
  const rels = cores.map(c => c.rel);
  if (new Set(rels).size !== rels.length || rels.some(r => r < 0 || r >= L)) throw new GenError(`코어 자리가 겹치거나 탑(길이 ${L}) 밖이다`);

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
    const onTop = cores.filter(c => c.floors.includes(top.id)).map(c => c.rel).concat([Math.floor(L / 2)]);
    const sl = rm.int(0, Math.min(2, Math.min(...onTop)));
    const sr = rm.int(0, Math.min(2, L - 1 - Math.max(...onTop)));
    ext[top.id] = { x0: sl, w: L - sl - sr };
  }
  if (T.lift && nBelow && pr >= 2 && br >= 2) cores.push({ id: 'lift', type: 'elevator', name: '화물 리프트', mark: 'L', rel: L + 1, floors: ['1F', 'B1'] });
  const shift = Math.max(pl, bl);   // 가장 서쪽 층이 건물 x = 0
  let atrium = null;
  if (T.atrium && nAbove >= 2 && T.plans.ground === 'hall' && rm.chance(T.atrium)) {
    const vlen = rm.int(2, Math.min(4, L - 4));
    atrium = { rel: rm.int(1, L - vlen - 1), len: vlen };
  }
  const sideDoor = rm.chance(T.sideDoor);

  // ---------------------------------------------------------------- 층
  const rn = new Rng(seed, 'names');
  const name = opts.name || rn.pick(T.names);
  const entrances = [];
  const drafts = [];
  for (const lv of levels) {
    const plan = T.plans[lv.level];
    const fl = new FloorDraft({ id: lv.id, name: T.floorName[lv.level](lv.n), elevation: lv.elevation, height: lv.height,
      x0: shift + ext[lv.id].x0, w: ext[lv.id].w, h: H, level: lv.level, plan });
    const rf = new Rng(seed, `floor:${lv.id}`);
    const ctx = { floorNo: lv.floorNo, floorN: lv.n };
    const bands = T.bands[lv.level];
    const local = rel => shift + rel - fl.x0;
    const above0 = lv.level !== 'basement';

    fl.take('corridor', 'corridor', [{ x: 0, y: nd, w: fl.w, h: 1 }], { use: 'corridor' });
    for (const c of cores) {
      if (!c.floors.includes(lv.id)) continue;
      const lx = local(c.rel);
      if (lx < 0 || lx >= fl.w) throw new GenError(`${c.id}가 ${lv.id} 범위 밖이다`);
      if (c.type === 'stairs') {
        fl.take(c.id, 'stairs', [{ x: lx, y: 0, w: 1, h: nd }]);
      } else {
        if (nd > 1) fl.take(`${c.id}_shaft`, 'solid', [{ x: lx, y: 0, w: 1, h: nd - 1 }]);
        fl.take(c.id, 'elevator', [{ x: lx, y: nd - 1, w: 1, h: 1 }]);
      }
      fl.open('door', lx, nd - 1, 'S');
    }
    // 북쪽 방 띠
    let north = bands.north;
    if (T.specials && lv.level === 'upper') {   // 학교: 위층마다 특별실 하나
      north = { ...north, required: [...north.required, { name: T.specials[(lv.n - 2) % T.specials.length], use: 'special' }] };
    }
    buildBand(fl, rf, north, runsOf(fl.w, x => fl.free(x, 0)), 0, nd, 'S', ctx, { windows: above0, windowDir: 'N' });

    if (plan === 'double') {
      if (atrium && lv.id === '2F') {
        const vx = local(atrium.rel);
        fl.addVoid({ x: vx, y: nd + 1, w: atrium.len, h: sd });
        fl.open('window', vx, nd, 'S', atrium.len, 'atrium_glass');
      }
      buildBand(fl, rf, bands.south, runsOf(fl.w, x => fl.free(x, nd + 1)), nd + 1, sd, 'N', ctx, { windows: above0, windowDir: 'S' });
    } else if (plan === 'hall') {
      const lx0 = local(0), lx1 = local(L);
      buildBand(fl, rf, bands.side, [[0, lx0], [lx1, fl.w]].filter(([a, b]) => b > a), nd + 1, sd, 'N', ctx, { windows: true, windowDir: 'S' });
      fl.take('lobby', 'room', [{ x: lx0, y: nd + 1, w: L, h: sd }], { name: '로비', use: 'lobby' });
      fl.open('open', lx0, nd + 1, 'N', L, 'lobby_open');
      const ex = lx0 + Math.floor(L / 2) - 1;
      fl.open('door', ex, H - 1, 'S', 2, 'door_main');
      fl.windows(lx0, lx1, H - 1, 'S', x => x === ex || x === ex + 1);
      entrances.push({ id: 'main', name: '정문', floor: lv.id, opening: 'door_main' });
    } else if (plan === 'single') {
      // 복도가 남쪽 외벽: 두 칸 창, 한 칸 벽을 되풀이. 1층은 가운데 정문
      const ex = lv.level === 'ground' ? Math.floor(fl.w / 2) - 1 : -9;
      if (above0) fl.windows(0, fl.w, nd, 'S', x => x % 3 === 2 || x === ex || x === ex + 1);
      if (lv.level === 'ground') {
        fl.open('door', ex, nd, 'S', 2, 'door_main');
        entrances.push({ id: 'main', name: '정문', floor: lv.id, opening: 'door_main' });
      }
    } else {
      throw new GenError(`알 수 없는 평면 유형 ${plan}`);
    }
    // 복도 양 끝
    if (above0) {
      if (lv.level === 'ground' && sideDoor) {
        fl.open('door', 0, nd, 'W', 1, 'door_back');
        entrances.push({ id: 'back', name: '후문', floor: lv.id, opening: 'door_back' });
      } else fl.open('window', 0, nd, 'W');
      fl.open('window', fl.w - 1, nd, 'E');
    }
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
    cores: cores.map(c => ({
      id: c.id, type: c.type, name: c.name, mark: c.mark,
      at: { x: shift + c.rel, y: nd - 1 },
      stops: levels.filter(l => c.floors.includes(l.id)).reverse().map(l => ({ floor: l.id, cell: { x: shift + c.rel - floorById[l.id].x0, y: nd - 1 } })),
    })),
    entrances,
  };

  // ---------------------------------------------------------------- 검사
  const model = loadBuilding(building);
  if (model.errors.length) throw new GenError('건물 검사 오류: ' + model.errors.join(' / '));
  const bad = model.warnings.filter(w => !w.includes('바닥 없는 칸(void)'));
  if (bad.length) throw new GenError('건물 검사 경고: ' + bad.join(' / '));
  const minRooms = opts.minRooms != null ? opts.minRooms : 2;
  for (const f of drafts) {
    const named = f.spaces.filter(s => s.name).length;
    if (named < minRooms) throw new GenError(`${f.id}: 방이 ${named}개로 최소 ${minRooms}개보다 적다`);
  }
  return { building, model };
}

const OPTION_RANGES = { floors: [1, 8], basements: [0, 3], length: [10, 40], tries: [1, 200], minRooms: [1, 60] };

// opts: { type, seed, floors?, basements?, length?, name?, tries?, minRooms?(층마다 이름 있는 방 최소 개수, 기본 2) }
// → { building, model, attempt, failures }  (실패하면 building = null, failures에 시도마다 이유)
function generateBuilding(opts) {
  const T = TYPES[opts.type];
  if (!T) return { building: null, failures: [`알 수 없는 건물 유형 ${JSON.stringify(opts.type)} (가능: ${Object.keys(TYPES).join(', ')})`] };
  for (const [k, [lo, hi]] of Object.entries(OPTION_RANGES)) {
    const v = opts[k];
    if (v != null && !(Number.isInteger(v) && v >= lo && v <= hi)) return { building: null, failures: [`--${k}는 ${lo}~${hi} 정수 (${JSON.stringify(v)})`] };
  }
  const seedLabel = opts.seed == null ? 0 : opts.seed;
  const base = Number.isInteger(seedLabel) && seedLabel >= 0 ? seedLabel >>> 0 : mix(0, String(seedLabel));
  const given = {};
  for (const k of ['floors', 'basements', 'length', 'name', 'minRooms']) if (opts[k] != null) given[k] = opts[k];
  const tries = opts.tries || 20;
  const failures = [];
  for (let a = 0; a < tries; a++) {
    const seed = a === 0 ? base : mix(base, `attempt:${a}`);
    try {
      const r = attempt(opts.type, T, { ...opts, seedLabel, attempt: a, given }, seed);
      return { ...r, attempt: a, failures };
    } catch (e) {
      if (!(e instanceof GenError)) throw e;
      failures.push(`시도 ${a}: ${e.message}`);
    }
  }
  return { building: null, failures };
}

// ---------------------------------------------------------------- CLI
function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (k === 'force') { o.force = true; continue; }
      o[k] = argv[++i];
    } else o._.push(a);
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
  const a = parseArgs(argv);
  try {
    if (a._[0] === 'adopt') {
      if (a._.length < 3) { console.error('사용법: node tools/archgen/generate.js adopt <초안 폴더> <시나리오 폴더> [--force]'); return 2; }
      const dst = adopt(path.resolve(a._[1]), path.resolve(a._[2]), a.force);
      console.log(`  ✓ ${dst}\n  다음: node tools/arch/export.js ${a._[2]}`);
      return 0;
    }
    const num = k => (a[k] == null ? undefined : (/^-?\d+$/.test(a[k]) ? Number(a[k]) : a[k]));
    const opts = { type: a.type || 'hospital', seed: num('seed') ?? 0, floors: num('floors'), basements: num('basements'), length: num('length'), tries: num('tries'), minRooms: num('min-rooms'), name: a.name };
    const r = generateBuilding(opts);
    if (!r.building) { for (const f of r.failures) console.error('  ✗ ' + f); return 1; }
    const dir = path.resolve(a.out || 'generated', `${opts.type}-${opts.seed}`);
    const res = writeDraft(dir, r.building);
    const b = r.building;
    console.log(`  ✓ ${b.id} "${b.name}" (시도 ${r.attempt})`);
    for (const f of b.floors) console.log(`    ${f.id.padEnd(3)} ${String(f.size.w).padStart(2)}×${f.size.h}  origin (${f.origin.x},${f.origin.y})  ${f.plan.padEnd(6)}  방 ${f.spaces.filter(s => s.name).length}개  ${f.name}`);
    console.log(`    코어: ${b.cores.map(c => `${c.id}(${c.stops.map(s => s.floor).join('·')})`).join(', ')}`);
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

module.exports = { generateBuilding, splitRun, runsOf, adopt, writeDraft, VERSION };
