// 침식 오버레이 (CorruptionOverlay v1). 형식은 docs/corruption_overlay_v1.md.
//
// 정상 건물(building.original.json)은 건드리지 않고, 그 위에 얹는 변경 목록이다.
// v1은 위상(topological) 축만 다룬다. 공간의 모양·면적·재질은 그대로이고 "어디가 어디로 이어지는가"만 바꾼다.
//   seal    기존 문을 막는다            → 엔진 문 규칙 { type: 'blocked' }
//   oneway  기존 문을 한쪽으로만 연다    → 엔진 문 규칙 { type: 'oneway', pass }
//   warp    칸을 밟으면 다른 칸으로      → 엔진 step 이벤트 + teleport (짝이면 양쪽 패드)
// visual·geometric 축은 키만 예약한다 (값이 있으면 오류).
//
//   const { loadOverlay } = require('./overlay');
//   const ov = loadOverlay(model, json);   // { data, ops, errors, warnings, engine: { 층id: { doors, events } }, targets }
'use strict';

const { DV, OPP, PASSABLE } = require('./building');

const OVERLAY_VERSION = 1;
const OP_ID = /^[A-Za-z0-9_-]{2,}$/;
const RESERVED_AXES = ['visual', 'geometric'];
const DEFAULT_TEXT = {
  seal: '문이 벽처럼 굳어 있다. 손잡이가 돌아가지 않는다.',
  onewayPass: '등 뒤에서 문이 저절로 닫혔다.',
  onewayBlocked: '이쪽에서는 문이 열리지 않는다.',
  warp: '발밑이 기울어지는 듯하더니, 다른 곳에 서 있다.',
};

// 보호 대상: 입구 개구부, 계단·엘리베이터 공간의 문, 코어 정차 칸, 입구 안쪽 칸
function protectedSets(model) {
  const openings = new Set(), cells = new Set();
  for (const e of model.entrances) {
    const op = model.floorById[e.floor].openingById[e.opening];
    if (op) openings.add(op);
    cells.add(`${e.inside.floor}:${e.inside.x},${e.inside.y}`);
  }
  for (const c of model.cores) for (const s of c.stops) cells.add(`${s.floor}:${s.x},${s.y}`);
  for (const fl of model.floors) {
    for (const op of fl.openings) {
      for (const [x, y, d] of op.edges) {
        const [dx, dy] = DV[d];
        for (const sp of [fl.space(x, y), fl.space(x + dx, y + dy)]) {
          if (sp && (sp.type === 'stairs' || sp.type === 'elevator')) openings.add(op);
        }
      }
    }
  }
  return { openings, cells };
}

// 개구부 참조: 문자열이면 개구부 id, {x,y,dir}이면 그 경계의 개구부
function resolveOpening(fl, ref) {
  if (typeof ref === 'string') return fl.openingById[ref] || null;
  if (ref && Number.isInteger(ref.x) && Number.isInteger(ref.y) && DV[ref.dir]) return fl.opening(ref.x, ref.y, ref.dir);
  return null;
}
const refText = ref => (typeof ref === 'string' ? ref : JSON.stringify(ref));

function loadOverlay(model, data) {
  const errors = [], warnings = [];
  const err = m => errors.push(m), warn = m => warnings.push(m);
  const ov = { data, ops: [], errors, warnings, engine: {}, targets: {} };
  if (!data || typeof data !== 'object') { err('오버레이가 객체가 아니다'); return ov; }
  if (data.overlayVersion !== OVERLAY_VERSION) err(`overlayVersion은 ${OVERLAY_VERSION}이어야 한다 (${JSON.stringify(data.overlayVersion)})`);
  const bid = model.data && model.data.id;
  if (data.building == null) warn('오버레이에 building(건물 id)이 없다');
  else if (bid != null && data.building !== bid) err(`오버레이의 building ${JSON.stringify(data.building)}이 건물 id ${JSON.stringify(bid)}와 다르다`);
  for (const k of RESERVED_AXES) {
    const v = data[k];
    if (v != null && !(Array.isArray(v) && v.length === 0)) err(`${k} 축은 아직 지원하지 않는다 (v1은 topological만)`);
  }
  const list = data.topological == null ? [] : data.topological;
  if (!Array.isArray(list)) { err('topological은 배열이어야 한다'); return ov; }
  if (model.errors.length) { err('건물 데이터에 오류가 있어 오버레이를 검사하지 않았다'); return ov; }

  const prot = protectedSets(model);
  const ids = new Set(), usedOpenings = new Map(), usedCells = new Map();
  const floorOut = fid => (ov.engine[fid] = ov.engine[fid] || { doors: {}, events: {} });
  const target = (fid, op) => { (ov.targets[fid] = ov.targets[fid] || new Set()).add(op); };

  const takeOpening = (where, fl, ref, opId) => {
    const op = resolveOpening(fl, ref);
    if (!op) { err(`${where}: ${fl.id}에 개구부 ${refText(ref)}가 없다`); return null; }
    if (op.type !== 'door') { err(`${where}: 개구부 ${refText(ref)}가 문(door)이 아니다 (${op.type})`); return null; }
    if (prot.openings.has(op)) { err(`${where}: 개구부 ${refText(ref)}는 보호 대상이다 (입구 또는 계단·엘리베이터 문)`); return null; }
    if (usedOpenings.has(op)) { err(`${where}: 개구부 ${refText(ref)}를 ${usedOpenings.get(op)}가 이미 바꿨다`); return null; }
    usedOpenings.set(op, opId);
    return op;
  };
  const takeCell = (where, p, opId) => {
    const fl = p && model.floorById[p.floor];
    if (!fl) { err(`${where}: 없는 층 ${JSON.stringify(p && p.floor)}`); return null; }
    if (!Number.isInteger(p.x) || !Number.isInteger(p.y) || !fl.passable(p.x, p.y)) { err(`${where}: ${fl.id} (${p.x},${p.y})가 통행 가능한 칸이 아니다`); return null; }
    if (!DV[p.dir]) { err(`${where}: dir ${JSON.stringify(p.dir)}가 틀렸다 (도착해서 바라볼 방향)`); return null; }
    const key = `${fl.id}:${p.x},${p.y}`;
    if (prot.cells.has(key)) { err(`${where}: ${fl.id} (${p.x},${p.y})는 보호 대상 칸이다 (코어 정차 또는 입구 안쪽)`); return null; }
    if (usedCells.has(key)) { err(`${where}: ${fl.id} (${p.x},${p.y})에 ${usedCells.get(key)}의 패드가 이미 있다`); return null; }
    usedCells.set(key, opId);
    return fl;
  };

  list.forEach((o, i) => {
    const where = `오버레이 topological[${i}]${o && o.id ? ' ' + o.id : ''}`;
    if (!o || typeof o !== 'object') { err(`${where}: 객체가 아니다`); return; }
    if (!OP_ID.test(o.id || '')) { err(`${where}: id는 두 글자 이상 영문·숫자·_·-`); return; }
    if (ids.has(o.id)) { err(`${where}: id가 겹친다`); return; }
    ids.add(o.id);

    if (o.op === 'seal') {
      const fl = model.floorById[o.floor];
      if (!fl) { err(`${where}: 없는 층 ${JSON.stringify(o.floor)}`); return; }
      if (!Array.isArray(o.openings) || !o.openings.length) { err(`${where}: openings가 비어 있다`); return; }
      const ops = o.openings.map(ref => takeOpening(where, fl, ref, o.id));
      if (ops.some(p => !p)) return;
      const edges = ops.flatMap(p => p.edges);
      floorOut(fl.id).doors[o.id] = { type: 'blocked', text: o.text || DEFAULT_TEXT.seal, edge: edges.length === 1 ? edges[0] : edges };
      ops.forEach(p => target(fl.id, p));
      ov.ops.push({ ...o, openingObjs: ops, edges });
    } else if (o.op === 'oneway') {
      const fl = model.floorById[o.floor];
      if (!fl) { err(`${where}: 없는 층 ${JSON.stringify(o.floor)}`); return; }
      const p = takeOpening(where, fl, o.opening, o.id);
      if (!p) return;
      if (!DV[o.pass]) { err(`${where}: pass ${JSON.stringify(o.pass)}가 방향이 아니다`); return; }
      if (!p.edges.every(([, , d]) => d === o.pass || OPP[d] === o.pass)) { err(`${where}: pass ${o.pass}가 문 ${refText(o.opening)}을 가로지르는 방향이 아니다`); return; }
      floorOut(fl.id).doors[o.id] = {
        type: 'oneway', pass: o.pass,
        text: o.text || DEFAULT_TEXT.onewayPass, blockedText: o.blockedText || DEFAULT_TEXT.onewayBlocked,
        edge: p.edges.length === 1 ? p.edges[0] : p.edges,
      };
      target(fl.id, p);
      ov.ops.push({ ...o, openingObjs: [p], edges: p.edges });
    } else if (o.op === 'warp') {
      const fa = takeCell(`${where} a`, o.a, o.id), fb = takeCell(`${where} b`, o.b, o.id);
      if (!fa || !fb) return;
      const text = o.text || DEFAULT_TEXT.warp;
      const ev = (from, to) => ({ trigger: 'step', at: [from.x, from.y], do: [{ text }, { teleport: { floor: to.floor, at: [to.x, to.y], dir: to.dir } }] });
      floorOut(fa.id).events[`${o.id}_a`] = ev(o.a, o.b);
      if (!o.oneWay) floorOut(fb.id).events[`${o.id}_b`] = ev(o.b, o.a);
      ov.ops.push({ ...o });
    } else {
      err(`${where}: 알 수 없는 op ${JSON.stringify(o.op)} (seal | oneway | warp)`);
    }
  });
  return ov;
}

// 오버레이 JSON 골격 (생성 도구·테스트용)
function makeOverlay(building, ops, source = { by: 'hand' }) {
  return { overlayVersion: OVERLAY_VERSION, building, source, topological: ops };
}

module.exports = { loadOverlay, makeOverlay, protectedSets, resolveOpening, OVERLAY_VERSION, DEFAULT_TEXT, PASSABLE };
