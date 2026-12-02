// 건축 데이터(schema v1) 읽기·검사. 형식은 docs/building_schema_v1.md.
// 엔진과 무관한 개발 도구 (Node, 외부 라이브러리 없음).
//
//   const { loadBuilding } = require('./building');
//   const model = loadBuilding(json);   // { floors, floorById, cores, entrances, errors, warnings }
//
// 벽은 데이터에 적지 않는다. 경계 문자는 edgeChar 하나로 정하고, 연결 검사와 엔진 내보내기가 같이 쓴다.
'use strict';

const DIRS = ['N', 'E', 'S', 'W'];
const DV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const OPP = { N: 'S', S: 'N', E: 'W', W: 'E' };
const PASSABLE = new Set(['room', 'corridor', 'stairs', 'elevator']);
const SPACE_TYPES = new Set([...PASSABLE, 'solid']);
const OPENING_TYPES = new Set(['door', 'open', 'window']);
const FLOOR_ID = /^[A-Za-z0-9_-]+$/;
const NAME_ID = /^[A-Za-z0-9_-]{2,}$/;

const isInt = v => Number.isInteger(v);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const rectOk = r => !!r && isInt(r.x) && isInt(r.y) && isInt(r.w) && isInt(r.h) && r.w >= 1 && r.h >= 1;
const xyOk = p => !!p && isInt(p.x) && isInt(p.y);
const fmtRect = r => `{x:${r.x},y:${r.y},w:${r.w},h:${r.h}}`;

function rectCells(r) {
  const out = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push([x, y]);
  return out;
}

// 경계 {x,y,dir}을 len칸만큼 벽을 따라 늘인 목록 (N·S면 +x, E·W면 +y)
function edgeRun(e, len = 1) {
  const out = [];
  for (let i = 0; i < len; i++) {
    out.push(e.dir === 'N' || e.dir === 'S' ? { x: e.x + i, y: e.y, dir: e.dir } : { x: e.x, y: e.y + i, dir: e.dir });
  }
  return out;
}

// 경계의 표준 키. 북·서쪽 경계는 이웃 칸의 남·동쪽 경계로 바꿔서 양쪽이 같은 키를 쓴다.
function edgeKey(x, y, dir) {
  if (dir === 'N') return `${x},${y - 1},S`;
  if (dir === 'W') return `${x - 1},${y},E`;
  return `${x},${y},${dir}`;
}

class ArchFloor {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.name = def.name || def.id;
    this.w = def.size.w;
    this.h = def.size.h;
    this.origin = { x: def.origin.x, y: def.origin.y };
    this.elevation = def.elevation;
    this.height = isNum(def.height) ? def.height : 3;
    const n = this.w * this.h;
    this.inFoot = new Uint8Array(n);
    this.isVoid = new Uint8Array(n);
    this.spaceAt = new Int32Array(n).fill(-1);
    this.spaces = [];
    this.spaceById = {};
    this.openings = [];
    this.openingById = {};
    this.openingByEdge = new Map();
  }

  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  idx(x, y) { return y * this.w + x; }

  // 'space' | 'solid' | 'void' | 'outside' | 'empty'(footprint 안인데 공간 없음)
  kind(x, y) {
    if (!this.inBounds(x, y)) return 'outside';
    const i = this.idx(x, y);
    if (this.isVoid[i]) return 'void';
    if (!this.inFoot[i]) return 'outside';
    const s = this.spaceAt[i];
    if (s < 0) return 'empty';
    return this.spaces[s].type === 'solid' ? 'solid' : 'space';
  }

  space(x, y) {
    if (!this.inBounds(x, y)) return null;
    const s = this.spaceAt[this.idx(x, y)];
    return s < 0 ? null : this.spaces[s];
  }

  passable(x, y) {
    const s = this.space(x, y);
    return !!s && PASSABLE.has(s.type);
  }

  opening(x, y, dir) { return this.openingByEdge.get(edgeKey(x, y, dir)) || null; }

  // 엔진 경계 문자: 개구부(door 'D', open '.', window 'G'), 같은 통행 공간 안 '.', 나머지 '#'
  edgeChar(x, y, dir) {
    const op = this.opening(x, y, dir);
    if (op) return op.type === 'door' ? 'D' : op.type === 'window' ? 'G' : '.';
    const [dx, dy] = DV[dir];
    const a = this.passable(x, y) ? this.space(x, y) : null;
    const b = this.passable(x + dx, y + dy) ? this.space(x + dx, y + dy) : null;
    return a && a === b ? '.' : '#';
  }

  // 걸어서 지나갈 수 있는 경계인가 (양쪽 통행 공간 + 경계가 '.' 또는 'D')
  walkable(x, y, dir) {
    const [dx, dy] = DV[dir];
    if (!this.passable(x, y) || !this.passable(x + dx, y + dy)) return false;
    const ch = this.edgeChar(x, y, dir);
    return ch === '.' || ch === 'D';
  }
}

function loadBuilding(data) {
  const errors = [], warnings = [];
  const err = m => errors.push(m), warn = m => warnings.push(m);
  const model = { data, floors: [], floorById: {}, cores: [], coreById: {}, entrances: [], errors, warnings };
  if (!data || typeof data !== 'object') { err('건물 데이터가 객체가 아니다'); return model; }
  if (data.schemaVersion !== 1) err(`schemaVersion은 1이어야 한다 (${JSON.stringify(data.schemaVersion)})`);
  if (!Array.isArray(data.floors) || !data.floors.length) err('floors가 비어 있다');

  // ---------------------------------------------------------------- 층·공간·개구부
  for (const [i, fd] of (data.floors || []).entries()) {
    const where = `층 ${fd && fd.id != null ? fd.id : '#' + i}`;
    if (!fd || !FLOOR_ID.test(fd.id || '')) { err(`${where}: id는 영문·숫자·_·-만 쓸 수 있다`); continue; }
    if (model.floorById[fd.id]) { err(`${where}: id가 겹친다`); continue; }
    if (!fd.size || !isInt(fd.size.w) || !isInt(fd.size.h) || fd.size.w < 1 || fd.size.h < 1) { err(`${where}: size {w,h}가 틀렸다`); continue; }
    if (!xyOk(fd.origin)) { err(`${where}: origin {x,y}가 틀렸다`); continue; }
    if (!isNum(fd.elevation)) { err(`${where}: elevation(미터)이 없다`); continue; }
    if (fd.height != null && !(isNum(fd.height) && fd.height > 0)) err(`${where}: height는 양수(미터)`);
    const fl = new ArchFloor(fd);
    model.floors.push(fl);
    model.floorById[fl.id] = fl;

    // footprint = rects 합집합 − voids
    const foot = fd.footprint || {};
    const rects = foot.rects || [{ x: 0, y: 0, w: fl.w, h: fl.h }];
    for (const r of rects) {
      if (!rectOk(r)) { err(`${where}: footprint 사각형 ${JSON.stringify(r)} 형식이 틀렸다 ({x,y,w,h})`); continue; }
      for (const [x, y] of rectCells(r)) {
        if (!fl.inBounds(x, y)) { err(`${where}: footprint ${fmtRect(r)}가 층 크기 밖`); break; }
        fl.inFoot[fl.idx(x, y)] = 1;
      }
    }
    for (const r of foot.voids || []) {
      if (!rectOk(r)) { err(`${where}: void 사각형 ${JSON.stringify(r)} 형식이 틀렸다`); continue; }
      for (const [x, y] of rectCells(r)) {
        if (!fl.inBounds(x, y) || !fl.inFoot[fl.idx(x, y)]) { err(`${where}: void ${fmtRect(r)}가 footprint 밖`); break; }
        fl.isVoid[fl.idx(x, y)] = 1;
      }
    }

    for (const sd of fd.spaces || []) {
      const sw = `${where} 공간 ${sd && sd.id}`;
      if (!sd || !NAME_ID.test(sd.id || '')) { err(`${where}: 공간 id ${JSON.stringify(sd && sd.id)}는 두 글자 이상 영문·숫자·_·-`); continue; }
      if (fl.spaceById[sd.id]) { err(`${sw}: id가 겹친다`); continue; }
      if (!SPACE_TYPES.has(sd.type)) { err(`${sw}: 알 수 없는 type ${JSON.stringify(sd.type)}`); continue; }
      if (!Array.isArray(sd.rects) || !sd.rects.length) { err(`${sw}: rects가 없다`); continue; }
      if (sd.access != null && sd.access !== 'open' && sd.access !== 'closed') { err(`${sw}: access는 open 또는 closed (${JSON.stringify(sd.access)})`); continue; }
      if (sd.access === 'closed' && sd.type !== 'room') { err(`${sw}: 닫힌 공간(access: closed)은 room만 된다`); continue; }
      const si = fl.spaces.length;
      fl.spaces.push(sd);
      fl.spaceById[sd.id] = sd;
      for (const r of sd.rects) {
        if (!rectOk(r)) { err(`${sw}: 사각형 ${JSON.stringify(r)} 형식이 틀렸다 ({x,y,w,h})`); continue; }
        for (const [x, y] of rectCells(r)) {
          if (!fl.inBounds(x, y)) { err(`${sw}: ${fmtRect(r)}가 층 크기 밖`); break; }
          const i = fl.idx(x, y);
          if (!fl.inFoot[i] || fl.isVoid[i]) { err(`${sw}: (${x},${y})가 footprint 밖이거나 void`); continue; }
          if (fl.spaceAt[i] >= 0 && fl.spaceAt[i] !== si) { err(`${sw}: (${x},${y})가 ${fl.spaces[fl.spaceAt[i]].id}와 겹친다`); continue; }
          fl.spaceAt[i] = si;
        }
      }
    }
    let empty = 0, voids = 0;
    for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
      const k = fl.kind(x, y);
      if (k === 'empty') empty++;
      if (k === 'void') voids++;
    }
    if (empty) warn(`${where}: 공간에 속하지 않은 footprint 칸 ${empty}개 → 진입 불가로 내보냄`);
    if (voids) warn(`${where}: 바닥 없는 칸(void) ${voids}개 → 진입 불가로 근사`);

    for (const od of fd.openings || []) {
      const ow = `${where} 개구부 ${od && od.id ? od.id : JSON.stringify(od && od.edge)}`;
      if (!od) continue;
      if (od.id != null) {
        if (!NAME_ID.test(od.id)) { err(`${ow}: id는 두 글자 이상 영문·숫자·_·-`); continue; }
        if (fl.openingById[od.id]) { err(`${ow}: id가 겹친다`); continue; }
      }
      if (!OPENING_TYPES.has(od.type)) { err(`${ow}: 알 수 없는 type ${JSON.stringify(od.type)}`); continue; }
      const e = od.edge;
      if (!xyOk(e) || !DV[e.dir]) { err(`${ow}: edge {x,y,dir}가 틀렸다`); continue; }
      const len = od.len == null ? 1 : od.len;
      if (!isInt(len) || len < 1) { err(`${ow}: len은 1 이상의 정수`); continue; }
      const op = { ...od, edges: [] };
      let ok = true;
      for (const s of edgeRun(e, len)) {
        const at = `(${s.x},${s.y}) ${s.dir}쪽`;
        if (!fl.inBounds(s.x, s.y)) { err(`${ow}: ${at} 경계가 층 밖`); ok = false; continue; }
        const [dx, dy] = DV[s.dir];
        const nx = s.x + dx, ny = s.y + dy;
        const pa = fl.passable(s.x, s.y), pb = fl.passable(nx, ny);
        if (!pa && !pb) { err(`${ow}: ${at} 경계 양쪽에 통행 공간이 없다`); ok = false; continue; }
        if (pa && pb) {
          if (fl.space(s.x, s.y) === fl.space(nx, ny) && od.type !== 'window') warn(`${ow}: ${at} 같은 공간 안의 ${od.type}`);
        } else {
          const other = pa ? fl.kind(nx, ny) : fl.kind(s.x, s.y);
          if (other === 'solid' || other === 'empty') { err(`${ow}: ${at} 반대쪽이 막힌 칸(${other})이다`); ok = false; continue; }
          if (other === 'void' && od.type !== 'window') { err(`${ow}: ${at} void(바닥 없는 칸)로 난 ${od.type}`); ok = false; continue; }
        }
        const key = edgeKey(s.x, s.y, s.dir);
        if (fl.openingByEdge.has(key)) { err(`${ow}: ${at} 경계에 이미 개구부가 있다`); ok = false; continue; }
        fl.openingByEdge.set(key, op);
        op.edges.push([s.x, s.y, s.dir]);
      }
      if (!ok && !op.edges.length) continue;
      fl.openings.push(op);
      if (od.id != null) fl.openingById[od.id] = op;
    }

    // 닫힌 방: 문으로만 드나들어야 한다 (트인 경계는 닫을 수 없다)
    for (const op of fl.openings) {
      if (op.type !== 'open') continue;
      for (const [x, y, d] of op.edges) {
        const [dx, dy] = DV[d];
        for (const sp of [fl.space(x, y), fl.space(x + dx, y + dy)]) if (sp && sp.access === 'closed') err(`${where} 공간 ${sp.id}: 닫힌 방에 트인 경계(open)가 있다 — 문으로만 닫을 수 있다`);
      }
    }

    // 구획(선택): 방화문 등으로 나뉜 영역과 그 관문(문 개구부 id)
    fl.sections = [];
    const secIds = new Set();
    for (const sd of fd.sections || []) {
      const sw = `${where} 구획 ${sd && sd.id}`;
      if (!sd || !NAME_ID.test(sd.id || '')) { err(`${where}: 구획 id ${JSON.stringify(sd && sd.id)}는 두 글자 이상 영문·숫자·_·-`); continue; }
      if (secIds.has(sd.id)) { err(`${sw}: id가 겹친다`); continue; }
      secIds.add(sd.id);
      if (!Array.isArray(sd.rects) || !sd.rects.length || !sd.rects.every(r => rectOk(r) && r.x >= 0 && r.y >= 0 && r.x + r.w <= fl.w && r.y + r.h <= fl.h)) { err(`${sw}: rects가 없거나 층 밖`); continue; }
      const bad = (sd.gates || []).filter(g => !fl.openingById[g] || fl.openingById[g].type !== 'door');
      if (bad.length) { err(`${sw}: 관문 ${bad.join(', ')}가 이 층의 문 개구부가 아니다`); continue; }
      fl.sections.push(sd);
    }
  }

  // ---------------------------------------------------------------- 수직 코어
  const stopTaken = {};
  for (const cd of data.cores || []) {
    const cw = `코어 ${cd && cd.id}`;
    if (!cd || !NAME_ID.test(cd.id || '')) { err(`코어 id ${JSON.stringify(cd && cd.id)}는 두 글자 이상 영문·숫자·_·-`); continue; }
    if (model.coreById[cd.id]) { err(`${cw}: id가 겹친다`); continue; }
    if (cd.type !== 'stairs' && cd.type !== 'elevator') { err(`${cw}: type은 stairs 또는 elevator`); continue; }
    const aligned = cd.aligned !== false;
    if (aligned && !xyOk(cd.at)) { err(`${cw}: 건물 좌표 at {x,y}가 없다 (어긋난 코어면 "aligned": false)`); continue; }
    if (cd.mark != null && !(typeof cd.mark === 'string' && cd.mark.length >= 1 && cd.mark.length <= 2)) err(`${cw}: mark는 1~2글자`);
    const stops = [];
    const seen = new Set();
    for (const sd of cd.stops || []) {
      const sw = `${cw} 정차 ${sd && sd.floor}`;
      const fl = sd && model.floorById[sd.floor];
      if (!fl) { err(`${sw}: 없는 층`); continue; }
      if (seen.has(fl.id)) { err(`${sw}: 같은 층에 두 번 선다`); continue; }
      seen.add(fl.id);
      if (!xyOk(sd.cell) || !fl.inBounds(sd.cell.x, sd.cell.y)) { err(`${sw}: cell {x,y}가 층 밖이거나 틀렸다`); continue; }
      const { x, y } = sd.cell;
      const sp = fl.space(x, y);
      if (!sp || sp.type !== cd.type) { err(`${sw}: (${x},${y})가 ${cd.type} 공간이 아니다 (${sp ? sp.id + '/' + sp.type : '공간 없음'})`); continue; }
      if (aligned && (x + fl.origin.x !== cd.at.x || y + fl.origin.y !== cd.at.y)) {
        err(`${sw}: (${x},${y}) + origin (${fl.origin.x},${fl.origin.y}) = (${x + fl.origin.x},${y + fl.origin.y})이 at (${cd.at.x},${cd.at.y})과 다르다`);
        continue;
      }
      const key = `${fl.id}:${x},${y}`;
      if (stopTaken[key]) { err(`${sw}: (${x},${y})에 이미 ${stopTaken[key]}가 선다`); continue; }
      stopTaken[key] = cd.id;
      let dir = sd.arriveDir;
      if (dir != null) {
        if (!DV[dir]) { err(`${sw}: arriveDir ${JSON.stringify(dir)}가 틀렸다`); continue; }
      } else {
        const ways = DIRS.filter(d => {
          const op = fl.opening(x, y, d);
          const [dx, dy] = DV[d];
          return op && (op.type === 'door' || op.type === 'open') && fl.passable(x + dx, y + dy) && fl.space(x + dx, y + dy) !== sp;
        });
        if (ways.length !== 1) { err(`${sw}: 도착 방향을 정할 수 없다 (나가는 문 ${ways.length}개) → arriveDir을 적는다`); continue; }
        dir = ways[0];
      }
      stops.push({ floor: fl.id, x, y, dir, elevation: fl.elevation });
    }
    if ((cd.stops || []).length < 2) err(`${cw}: 정차가 2개 이상이어야 한다`);
    // 계단·엘리베이터 공간에 정차 칸 말고 다닐 수 있는 칸이 있으면 계단실 너머로 걸어 들어갈 수 있다
    for (const s of stops) {
      const fl = model.floorById[s.floor], sp = fl.space(s.x, s.y);
      const extra = sp.rects.flatMap(rectCells).filter(([x, y]) => fl.space(x, y) === sp && !(x === s.x && y === s.y)).length;
      if (extra) warn(`${cw} 정차 ${s.floor}: ${cd.type} 공간 ${sp.id}에 정차 칸 말고 다닐 수 있는 칸이 ${extra}개 있다 → 계단실 너머로 들어갈 수 있으니 나머지는 solid로`);
    }
    const core = { ...cd, aligned, stops: stops.slice().sort((a, b) => a.elevation - b.elevation) };
    model.cores.push(core);
    model.coreById[cd.id] = core;
    // 건너뛴 층: 첫 정차와 마지막 정차 사이에서 서지 않는 층의 샤프트 자리
    if (aligned && core.stops.length >= 2) {
      const lo = core.stops[0].elevation, hi = core.stops[core.stops.length - 1].elevation;
      for (const fl of model.floors) {
        if (seen.has(fl.id) || !(fl.elevation > lo && fl.elevation < hi)) continue;
        const x = cd.at.x - fl.origin.x, y = cd.at.y - fl.origin.y;
        const sp = fl.space(x, y);
        if (sp && (sp.type === 'room' || sp.type === 'corridor')) err(`${cw}: 서지 않는 층 ${fl.id}의 샤프트 자리 (${x},${y})에 ${sp.id}(${sp.type})가 있다`);
      }
    }
  }

  // ---------------------------------------------------------------- 입구
  const entIds = new Set();
  for (const ed of data.entrances || []) {
    const ew = `입구 ${ed && ed.id}`;
    if (!ed || !NAME_ID.test(ed.id || '')) { err(`입구 id ${JSON.stringify(ed && ed.id)}는 두 글자 이상 영문·숫자·_·-`); continue; }
    if (entIds.has(ed.id)) { err(`${ew}: id가 겹친다`); continue; }
    entIds.add(ed.id);
    const fl = model.floorById[ed.floor];
    if (!fl) { err(`${ew}: 없는 층 ${ed.floor}`); continue; }
    const op = fl.openingById[ed.opening];
    if (!op) { err(`${ew}: ${fl.id}에 개구부 ${ed.opening}가 없다`); continue; }
    if (op.type !== 'door' && op.type !== 'open') { err(`${ew}: 개구부 ${op.id}가 문이나 트인 경계가 아니다`); continue; }
    let inside = null;
    for (const [x, y, d] of op.edges) {
      const [dx, dy] = DV[d];
      if (fl.passable(x, y) && fl.kind(x + dx, y + dy) === 'outside') { inside = { x, y, dir: OPP[d] }; break; }
      if (fl.passable(x + dx, y + dy) && fl.kind(x, y) === 'outside') { inside = { x: x + dx, y: y + dy, dir: d }; break; }
    }
    if (!inside) { err(`${ew}: 개구부 ${op.id}가 바깥으로 나 있지 않다`); continue; }
    if (fl.space(inside.x, inside.y).access === 'closed') { err(`${ew}: 입구가 닫힌 방으로 나 있다`); continue; }
    model.entrances.push({ ...ed, inside: { floor: fl.id, ...inside } });
  }

  if (!errors.length) connectivity(model, warn);
  return model;
}

// 입구에서 문·트인 경계·코어를 따라 갈 수 없는 공간 (잠금은 무시)
function connectivity(model, warn) {
  if (!model.entrances.length) { warn('입구가 없어서 연결 검사를 하지 않았다'); return; }
  const seen = new Set();
  const key = (f, x, y) => `${f}:${x},${y}`;
  const q = [];
  const push = (f, x, y) => { const k = key(f, x, y); if (!seen.has(k)) { seen.add(k); q.push([f, x, y]); } };
  const coreAt = {};
  for (const c of model.cores) for (const s of c.stops) coreAt[key(s.floor, s.x, s.y)] = c;
  for (const e of model.entrances) push(e.inside.floor, e.inside.x, e.inside.y);
  while (q.length) {
    const [f, x, y] = q.shift();
    const fl = model.floorById[f];
    for (const d of DIRS) {
      if (!fl.walkable(x, y, d)) continue;
      const [dx, dy] = DV[d];
      push(f, x + dx, y + dy);
    }
    const c = coreAt[key(f, x, y)];
    if (c) for (const s of c.stops) push(s.floor, s.x, s.y);
  }
  for (const fl of model.floors) {
    for (const sp of fl.spaces) {
      if (!PASSABLE.has(sp.type)) continue;
      const cells = sp.rects.flatMap(rectCells).filter(([x, y]) => fl.space(x, y) === sp);
      if (cells.length && !cells.some(([x, y]) => seen.has(key(fl.id, x, y)))) warn(`층 ${fl.id} 공간 ${sp.id}: 입구에서 갈 수 없다`);
    }
  }
}

// 닫힌 방(access: closed)마다 그 방에 닿는 문 개구부: Map(공간 → [개구부])
function closedDoors(fl) {
  const out = new Map();
  for (const op of fl.openings) {
    if (op.type !== 'door') continue;
    for (const [x, y, d] of op.edges) {
      const [dx, dy] = DV[d];
      for (const sp of [fl.space(x, y), fl.space(x + dx, y + dy)]) {
        if (!sp || sp.access !== 'closed') continue;
        if (!out.has(sp)) out.set(sp, []);
        if (!out.get(sp).includes(op)) out.get(sp).push(op);
      }
    }
  }
  return out;
}

module.exports = { loadBuilding, ArchFloor, DIRS, DV, OPP, PASSABLE, edgeRun, edgeKey, rectCells, closedDoors };
