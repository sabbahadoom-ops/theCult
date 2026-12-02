// 건축 데이터 → 엔진 맵(ASCII 기하) + scenario.json (좌표 배치). 규칙은 docs/building_schema_v1.md 8절.
//
//   const { exportEngine } = require('./export-engine');
//   const out = exportEngine(model, base);       // { maps: { 층id: 텍스트 }, scenario, errors, warnings }
//   const out = exportEngine(model, base, ov);   // ov = loadOverlay(...) — 침식 오버레이를 문 규칙·step 이벤트로 얹는다
//
// 오버레이는 맵 기하(벽·문·칸)를 바꾸지 않는다. 막힌 문·일방통행 문도 맵에는 그대로 'D'이고, 규칙은 doors.<op id>.edge로 붙는다.
// 오버레이가 없으면 출력은 예전과 바이트 단위로 같다.
// 같은 입력이면 출력이 바이트 단위로 같다 (난수 없음, 순서 고정).
'use strict';

const { PASSABLE, closedDoors } = require('./building');

const CLOSED_NOTE = '관계자 외 출입금지';
const CLOSED_TEXT = '문이 잠겨 있다. 「관계자 외 출입금지」';

// 엔진 맵 텍스트: (2W+1)×(2H+1). 칸은 통행 공간 '.', 나머지 'X'. 경계는 ArchFloor.edgeChar.
// geo(선택): 오버레이 geometric이 다시 세운 경계 Map(표준 경계 키 → 문자)
function floorText(fl, geo = null) {
  const ch = (x, y, d) => { if (geo) { const k = edgeKeyOf(x, y, d); if (geo.has(k)) return geo.get(k); } return fl.edgeChar(x, y, d); };
  const rows = [];
  for (let r = 0; r <= 2 * fl.h; r++) {
    let row = '';
    for (let c = 0; c <= 2 * fl.w; c++) {
      if (r % 2 === 0 && c % 2 === 0) { row += '#'; continue; }
      if (r % 2 === 1 && c % 2 === 1) { row += fl.passable((c - 1) / 2, (r - 1) / 2) ? '.' : 'X'; continue; }
      if (r % 2 === 0) {
        const x = (c - 1) / 2, y = r / 2;
        row += y < fl.h ? ch(x, y, 'N') : ch(x, fl.h - 1, 'S');
      } else {
        const x = c / 2, y = (r - 1) / 2;
        row += x < fl.w ? ch(x, y, 'W') : ch(fl.w - 1, y, 'E');
      }
    }
    rows.push(row);
  }
  return rows.join('\n') + '\n';
}

// 공간 사각형 {x,y,w,h} → 엔진 방 사각형 [x0,y0,x1,y1] (양 끝 포함)
const engineRect = r => [r.x, r.y, r.x + r.w - 1, r.y + r.h - 1];

const OWNED_TOP = new Set(['floors', 'cores', 'start', 'defaultBiome']);
const OWNED_FLOOR = new Set(['map', 'rooms']);
const DEFAULT_TABLES = ['biomes', 'damageTypes', 'items', 'monsters', 'sprites', 'encounterTables', 'flags'];

function coreEvents(model, base, err) {
  const byFloor = {};
  const rules = (base && base.cores) || {};
  for (const id of Object.keys(rules)) if (!model.coreById[id]) err(`시나리오 층 cores.${id}: 건물에 그런 코어가 없다`);
  for (const core of model.cores) {
    const label = core.name || (core.type === 'elevator' ? '엘리베이터' : '계단');
    const rule = rules[core.id] || {};
    const guard = cmds => (rule.requires
      ? [{ if: rule.requires, then: cmds, else: [{ text: rule.lockedText || `${label}은(는) 지금 쓸 수 없다.` }] }]
      : cmds);
    const stops = core.stops;   // 높이 오름차순
    stops.forEach((s, i) => {
      const ev = { trigger: 'step', at: [s.x, s.y], kind: core.type, label };
      if (core.mark) ev.mark = core.mark;
      if (core.type === 'stairs') {
        const up = stops[i + 1], down = stops[i - 1];
        const fname = f => `${f.floor} ${model.floorById[f.floor].name}`;
        const opts = [];
        if (up) opts.push({ label: `올라간다 — ${fname(up)}`, do: [{ teleport: { floor: up.floor, at: core.id, dir: up.dir } }] });
        if (down) opts.push({ label: `내려간다 — ${fname(down)}`, do: [{ teleport: { floor: down.floor, at: core.id, dir: down.dir } }] });
        opts.push({ label: '그만둔다', do: [] });
        ev.scene = { type: 'stairs', label };
        if (up) ev.scene.up = 'open';
        if (down) ev.scene.down = 'open';
        ev.do = guard([{ choice: { prompt: label, options: opts } }]);
      } else {
        const menu = stops.slice().reverse().map(t => ({ floor: t.floor, at: core.id, dir: t.dir }));
        ev.do = guard([{ elevatorMenu: menu }]);
      }
      (byFloor[s.floor] = byFloor[s.floor] || []).push([core.id, ev]);
    });
  }
  return byFloor;
}

function resolveStart(model, base, err, warn) {
  const s = base && base.start;
  if (s && s.entrance != null) {
    const e = model.entrances.find(e => e.id === s.entrance);
    if (!e) { err(`시나리오 층 start: 입구 ${s.entrance}가 없다`); return null; }
    return { floor: e.inside.floor, x: e.inside.x, y: e.inside.y, dir: e.inside.dir };
  }
  if (s) {
    const fl = model.floorById[s.floor];
    if (!fl || !fl.passable(s.x, s.y) || !['N', 'E', 'S', 'W'].includes(s.dir)) { err(`시나리오 층 start ${JSON.stringify(s)}가 통행 가능한 칸이 아니다`); return null; }
    return { floor: s.floor, x: s.x, y: s.y, dir: s.dir };
  }
  if (model.entrances.length) {
    const e = model.entrances[0].inside;
    return { floor: e.floor, x: e.x, y: e.y, dir: e.dir };
  }
  for (const fl of model.floors) {
    for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
      if (fl.passable(x, y)) { warn(`입구도 start도 없어서 ${fl.id} (${x},${y})에서 시작한다`); return { floor: fl.id, x, y, dir: 'N' }; }
    }
  }
  err('시작할 수 있는 칸이 없다');
  return null;
}

function exportEngine(model, base = null, overlay = null) {
  const errors = [], warnings = model.warnings.slice();
  const err = m => errors.push(m), warn = m => warnings.push(m);
  if (model.errors.length) return { maps: {}, scenario: null, errors: model.errors.slice(), warnings };
  if (overlay && overlay.errors.length) return { maps: {}, scenario: null, errors: overlay.errors.map(e => '침식 오버레이: ' + e), warnings: warnings.concat(overlay.warnings) };
  if (overlay) warnings.push(...overlay.warnings.map(w => '침식 오버레이: ' + w));
  const data = model.data;
  const b = base || {};

  const sc = {
    _generated: {
      note: '자동 생성 파일 — 직접 고치지 말 것. building/building.original.json과 data/scenario.base.json을 고친 뒤 node tools/arch/export.js로 다시 만든다.',
      building: data.id || null,
      schemaVersion: data.schemaVersion,
      source: data.source || null,
    },
  };
  if (overlay) sc._generated.overlay = { source: overlay.data.source || null, ops: [...(overlay.geoOps || []), ...overlay.ops].map(o => `${o.op}:${o.id}`) };
  if (!base) { sc.title = data.name || data.id || '건물'; sc.version = 'skeleton'; }
  for (const [k, v] of Object.entries(b)) if (!OWNED_TOP.has(k)) sc[k] = v;
  for (const k of DEFAULT_TABLES) if (sc[k] == null) sc[k] = {};
  sc.start = resolveStart(model, base, err, warn);

  const baseFloors = b.floors || {};
  for (const fid of Object.keys(baseFloors)) if (!model.floorById[fid]) err(`시나리오 층 floors.${fid}: 건물에 그런 층이 없다`);
  const cores = coreEvents(model, base, err);
  const maps = {};
  sc.floors = {};
  for (const fl of model.floors) {
    const bf = baseFloors[fl.id] || {};
    const where = `시나리오 층 floors.${fl.id}`;
    for (const k of OWNED_FLOOR) if (k in bf) err(`${where}.${k}: 건물에서 만드는 값이라 쓸 수 없다`);
    const events = {};
    for (const [id, ev] of cores[fl.id] || []) events[id] = ev;
    for (const [id, ev] of Object.entries(bf.events || {})) {
      if (events[id]) { err(`${where}.events.${id}: 코어 이벤트와 id가 겹친다`); continue; }
      events[id] = ev;
    }
    const doors = {};
    for (const [id, rule] of Object.entries(bf.doors || {})) {
      if (id.startsWith('closed_') && fl.spaceById[id.slice(7)] && fl.spaceById[id.slice(7)].access === 'closed') continue;   // 닫힌 방 규칙 덮어쓰기 (아래)
      const op = fl.openingById[id];
      if (!op) { err(`${where}.doors.${id}: 건물 ${fl.id}에 그런 개구부가 없다`); continue; }
      if (op.type !== 'door') { err(`${where}.doors.${id}: 개구부 type이 door가 아니다 (${op.type})`); continue; }
      if ('edge' in rule) { err(`${where}.doors.${id}: edge는 건물에서 채운다`); continue; }
      doors[id] = { ...rule, edge: op.edges.length === 1 ? op.edges[0] : op.edges };
    }
    // 닫힌 방: 그 방에 닿는 문을 blocked 규칙으로 (시나리오 층이 같은 id(closed_<공간 id>)나 개구부 id로 규칙을 주면 그쪽이 이긴다)
    const taken = new Set(Object.keys(bf.doors || {}).map(id => fl.openingById[id]).filter(Boolean));
    const geo = overlay && overlay.geometry && overlay.geometry[fl.id];
    for (const [sp, ops] of closedDoors(fl)) {
      const id = `closed_${sp.id}`;
      const edges = ops.filter(op => !taken.has(op)).flatMap(op => op.edges).filter(([x, y, d]) => !(geo && geo.has(edgeKeyOf(x, y, d))));
      ops.forEach(op => taken.add(op));
      if (!edges.length) continue;
      if (doors[id] && 'edge' in (bf.doors || {})[id]) { err(`${where}.doors.${id}: edge는 건물에서 채운다`); continue; }
      doors[id] = { ...(bf.doors && bf.doors[id] ? bf.doors[id] : { type: 'blocked', look: 'locked', text: CLOSED_TEXT }), edge: edges.length === 1 ? edges[0] : edges };
    }
    if (overlay) mergeOverlay(fl, overlay, bf, doors, events, err);
    const rooms = [];
    for (const sp of fl.spaces) {
      if (!sp.name || !PASSABLE.has(sp.type)) continue;
      const r = { name: sp.name };
      if (sp.no) r.no = sp.no;
      if (sp.note || sp.access === 'closed') r.note = sp.note || CLOSED_NOTE;
      if (sp.rects.length === 1) r.rect = engineRect(sp.rects[0]);
      else r.rects = sp.rects.map(engineRect);
      rooms.push(r);
    }
    const fdef = {
      title: bf.title || fl.name,
      map: `maps/${fl.id}.txt`,
      biome: bf.biome || b.defaultBiome || 'hospital',
      lighting: bf.lighting || {},
      doors,
      rooms,
      zones: bf.zones || [],
      events,
    };
    for (const [k, v] of Object.entries(bf)) if (!(k in fdef) && !OWNED_FLOOR.has(k)) fdef[k] = v;
    sc.floors[fl.id] = fdef;
    maps[fdef.map] = floorText(fl, overlay && overlay.geometry ? overlay.geometry[fl.id] : null);
  }
  if (errors.length) return { maps: {}, scenario: null, errors, warnings };
  return { maps, scenario: sc, errors, warnings };
}

// 오버레이의 문 규칙·이벤트를 층에 얹는다. 시나리오 층이 쓰는 개구부·이벤트 칸과 겹치면 오류.
function mergeOverlay(fl, overlay, bf, doors, events, err) {
  const out = overlay.engine[fl.id] || { doors: {}, events: {} };
  const where = `침식 오버레이 ${fl.id}`;
  const targeted = overlay.targets[fl.id] || new Set();
  for (const id of Object.keys(bf.doors || {})) {
    const op = fl.openingById[id];
    if (op && targeted.has(op)) err(`${where}: 개구부 ${id}에는 시나리오 층 문 규칙이 이미 있다`);
    if (op && overlay.geoOpenings && overlay.geoOpenings.has(op)) err(`${where}: 시나리오 층 문 ${id}가 ${overlay.geoOpenings.get(op)} 미로 영역 안에 있다`);
  }
  for (const [id, rule] of Object.entries(out.doors)) {
    if (doors[id]) { err(`${where}: 문 id ${id}가 시나리오 층 문과 겹친다`); continue; }
    doors[id] = rule;
  }
  const taken = new Map();
  for (const [id, ev] of Object.entries(events)) {
    if (!Array.isArray(ev.at)) continue;
    const cells = Array.isArray(ev.at[0]) ? ev.at : [ev.at];
    for (const [x, y] of cells) taken.set(`${x},${y}`, id);
  }
  for (const [id, ev] of Object.entries(out.events)) {
    if (events[id]) { err(`${where}: 이벤트 id ${id}가 이미 있다`); continue; }
    const k = `${ev.at[0]},${ev.at[1]}`;
    if (taken.has(k)) { err(`${where}: 이벤트 ${id}의 칸 (${k})에 ${taken.get(k)}가 이미 있다`); continue; }
    events[id] = ev;
  }
}

const edgeKeyOf = (x, y, d) => (d === 'N' ? `${x},${y - 1},S` : d === 'W' ? `${x - 1},${y},E` : `${x},${y},${d}`);

module.exports = { exportEngine, floorText, engineRect, CLOSED_NOTE };
