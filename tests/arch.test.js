// 건축 데이터 → 엔진 변환기 (tools/arch) 테스트.
// tests/fixtures/arch-clinic: 손으로 쓴 3개 층 건물 (B1 12×8 origin (0,0), 1F 10×6 origin (1,1), 2F 6×6 origin (3,1)).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadEngine, MockUI } = require('./helpers');
const { loadBuilding } = require('../tools/arch/building');
const { exportEngine } = require('../tools/arch/export-engine');
const { buildFolder } = require('../tools/arch/export');

const HE = loadEngine();
const DIR = path.join(__dirname, 'fixtures', 'arch-clinic');
const readJson = p => JSON.parse(fs.readFileSync(path.join(DIR, p), 'utf8'));
const BUILDING = readJson('building/building.original.json');
const BASE = readJson('data/scenario.base.json');
const clone = v => JSON.parse(JSON.stringify(v));

function build(edit, editBase) {
  const b = clone(BUILDING), s = clone(BASE);
  if (edit) edit(b);
  if (editBase) editBase(s);
  const model = loadBuilding(b);
  return { model, out: exportEngine(model, s) };
}
const floorOf = (b, id) => b.floors.find(f => f.id === id);
const out = build().out;
const sc = out.scenario;
const mapOf = fid => out.maps[`maps/${fid}.txt`].trimEnd().split('\n');
// 맵 문자: 칸 (x,y), 경계 (x,y,d)
const cellCh = (fid, x, y) => mapOf(fid)[2 * y + 1][2 * x + 1];
const edgeCh = (fid, x, y, d) => { const [dx, dy] = HE.DV[d]; return mapOf(fid)[2 * y + 1 + dy][2 * x + 1 + dx]; };

function newGame() {
  const world = HE.buildWorld(sc, out.maps);
  const ui = new MockUI();
  const game = new HE.Game(world, ui, { animate: false, saveStore: HE.makeSaveStore('arch-' + Math.random()) });
  game.newGame(1);
  return { game, ui, st: game.state };
}
const place = (st, floor, x, y, dir) => Object.assign(st, { floor, x, y, dir });

test('테스트 건물: 오류 없이 읽히고 경고는 아트리움(void)뿐', () => {
  const m = loadBuilding(BUILDING);
  assert.deepEqual(m.errors, []);
  assert.deepEqual(m.warnings, ['층 2F: 바닥 없는 칸(void) 6개 → 진입 불가로 근사']);
  assert.deepEqual(out.errors, []);
});

test('저장소의 내보낸 파일이 최신이다 (node tools/arch/export.js tests/fixtures/arch-clinic)', () => {
  const { files, errors } = buildFolder(DIR);
  assert.deepEqual(errors, []);
  assert.deepEqual(Object.keys(files).sort(), ['data/scenario.json', 'maps/1F.txt', 'maps/2F.txt', 'maps/B1.txt', 'previews/building.svg']);
  for (const [p, text] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(DIR, p), 'utf8'), text, `${p}가 최신이 아니다`);
});

test('같은 입력이면 출력이 같다', () => {
  const again = build().out;
  assert.deepEqual(again.maps, out.maps);
  assert.equal(JSON.stringify(again.scenario), JSON.stringify(sc));
});

test('층마다 크기가 다르고, 맵은 (2W+1)×(2H+1)', () => {
  const world = HE.buildWorld(sc, out.maps);
  assert.deepEqual(Object.keys(sc.floors), ['2F', '1F', 'B1'], '건물 데이터의 층 순서');
  assert.deepEqual(['2F', '1F', 'B1'].map(f => [world.floors[f].w, world.floors[f].h]), [[6, 6], [10, 6], [12, 8]]);
});

test('벽은 공간 경계에서 저절로 생기고, 개구부가 문·창·트인 경계가 된다', () => {
  assert.equal(edgeCh('1F', 0, 0, 'E'), '.', '같은 공간(원무과) 안');
  assert.equal(edgeCh('1F', 2, 0, 'E'), '#', '원무과 | 계단');
  assert.equal(edgeCh('1F', 3, 0, 'S'), '#', '계단실 뒤는 막힌 칸 (정차 칸 너머로 못 들어간다)');
  assert.equal(cellCh('1F', 3, 0), 'X');
  assert.equal(edgeCh('1F', 3, 1, 'S'), 'D', '계단 문');
  for (let x = 2; x <= 7; x++) assert.equal(edgeCh('1F', x, 3, 'N'), '.', `로비 트인 경계 x=${x}`);
  assert.equal(edgeCh('1F', 1, 3, 'E'), '#', '약국 | 로비');
  assert.equal(edgeCh('1F', 4, 5, 'S'), 'D', '정문 (2칸짜리 문)');
  assert.equal(edgeCh('1F', 5, 5, 'S'), 'D');
  assert.equal(edgeCh('1F', 2, 5, 'S'), 'G', '로비 창');
  assert.equal(edgeCh('2F', 0, 2, 'S'), 'G', '아트리움 쪽 유리');
  assert.equal(cellCh('2F', 0, 3), 'X', 'void → 진입 불가');
  assert.equal(cellCh('1F', 8, 4), 'X', 'solid');
  assert.equal(cellCh('1F', 4, 4), '.');
});

test('이름 있는 공간만 방(문패)으로, 사각형은 [x0,y0,x1,y1]', () => {
  const rooms = sc.floors['1F'].rooms;
  assert.deepEqual(rooms.find(r => r.name === '로비'), { name: '로비', rect: [2, 3, 7, 5] });
  assert.deepEqual(rooms.find(r => r.name === '원무과'), { name: '원무과', no: '101', rect: [0, 0, 2, 1] });
  assert.ok(!rooms.some(r => /corridor|복도/.test(r.name)), '이름 없는 복도는 빠진다');
  assert.equal(sc.floors['2F'].rooms.find(r => r.no === '202').note, '격리 병실');
});

test('시작 위치는 정문 안쪽에서 건물 안을 본다', () => {
  assert.deepEqual(sc.start, { floor: '1F', x: 4, y: 5, dir: 'N' });
});

test('계단: 정차 칸마다 이벤트, 바로 위·아래 층으로', () => {
  const e1 = sc.floors['1F'].events.stairs_w;
  assert.deepEqual(e1.at, [3, 1]);
  assert.equal(e1.kind, 'stairs');
  assert.deepEqual(e1.scene, { type: 'stairs', label: '서쪽 계단', up: 'open', down: 'open' });
  const opts = e1.do[0].choice.options;
  assert.deepEqual(opts.map(o => o.label), ['올라간다 — 2F 2층 병동', '내려간다 — B1 지하 창고·기계실', '그만둔다']);
  assert.deepEqual(opts[0].do[0].teleport, { floor: '2F', at: 'stairs_w', dir: 'S' });
  assert.deepEqual(opts[1].do[0].teleport, { floor: 'B1', at: 'stairs_w', dir: 'S' });
  assert.deepEqual(sc.floors.B1.events.stairs_w.scene, { type: 'stairs', label: '서쪽 계단', up: 'open' }, '맨 아래는 올라가기만');
  assert.deepEqual(sc.floors['2F'].events.stairs_w.scene, { type: 'stairs', label: '서쪽 계단', down: 'open' });
});

test('엘리베이터: 정차 층만 메뉴에, 높은 층부터, 조건은 시나리오 층에서', () => {
  const ev = sc.floors['1F'].events.elev;
  assert.equal(ev.kind, 'elevator');
  assert.equal(ev.mark, 'E');
  assert.deepEqual(ev.do[0].if, { flag: 'power_on' });
  assert.deepEqual(ev.do[0].then[0].elevatorMenu, [{ floor: '2F', at: 'elev', dir: 'S' }, { floor: '1F', at: 'elev', dir: 'S' }]);
  assert.deepEqual(ev.do[0].else, [{ text: '엘리베이터에 전원이 들어오지 않는다.' }]);
  assert.ok(!sc.floors.B1.events.elev, 'B1에는 서지 않는다');
  const lift = sc.floors['1F'].events.lift;
  assert.deepEqual(lift.do[0].elevatorMenu, [{ floor: '1F', at: 'lift', dir: 'N' }, { floor: 'B1', at: 'lift', dir: 'W' }], '조건 없음, 도착 방향은 문 쪽');
});

test('문 규칙은 개구부 id로 붙고, 위치는 건물에서 채운다', () => {
  assert.deepEqual(sc.floors['1F'].doors.door_records.edge, [8, 1, 'S']);
  assert.equal(sc.floors['1F'].doors.door_records.type, 'locked');
  assert.ok(!sc.floors['1F'].doors.door_main, '규칙 없는 개구부는 평범한 D');
  assert.deepEqual(sc.floors['2F'].doors.door_ward_b.edge, [3, 3, 'N']);
});

test('엔진에서: 계단으로 정렬된 칸에 도착하고, 엘리베이터는 전원이 있어야 선다', async () => {
  const { game, ui, st } = newGame();
  place(st, '1F', 3, 2, 'N');
  ui.want.push('내려간다');
  await game.perform('fwd');
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['B1', 4, 2, 'S'], 'B1 계단: 건물 좌표 (4,2) 그대로');
  place(st, '1F', 7, 2, 'N');
  await game.perform('fwd');
  assert.equal(ui.lines.at(-1), '엘리베이터에 전원이 들어오지 않는다.');
  game.rules.setFlag('power_on');
  place(st, '1F', 7, 2, 'N');
  ui.want.push('2F');
  await game.perform('fwd');
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['2F', 5, 1, 'S']);
  place(st, '1F', 9, 3, 'S');
  ui.want.push('B1');
  await game.perform('fwd');
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['B1', 10, 5, 'W'], '화물 리프트');
});

test('엔진에서: 처음부터 엔딩까지 (책상 → 기록실 → 지하 사물함 → 2층 병실 B)', async () => {
  const { game, ui, st } = newGame();
  const go = async (...acts) => { for (const a of acts) await game.perform(a); };
  place(st, '1F', 1, 1, 'N');
  await go('examine');
  assert.equal(game.rules.count('records_key'), 1);
  place(st, '1F', 8, 2, 'N');
  await go('fwd', 'fwd', 'right', 'fwd', 'left', 'examine');   // 문 열기 → 기록실 (8,1) → (9,1) → 배전반
  assert.ok(game.rules.hasFlag('power_on'));
  place(st, 'B1', 1, 7, 'W');
  await go('examine');
  assert.equal(game.rules.count('ward_key'), 1);
  place(st, '2F', 3, 2, 'S');
  await go('fwd', 'fwd', 'fwd', 'left', 'fwd');                // 문 열기 → (3,3) → (3,4) → 동쪽 (4,4) 침대
  assert.deepEqual(ui.endings, ['escape']);
});

test('시나리오 층이 없으면 골격만 내보내고 엔진에서 열린다', () => {
  const m = loadBuilding(clone(BUILDING));
  const sk = exportEngine(m, null);
  assert.deepEqual(sk.errors, []);
  assert.equal(sk.scenario.title, '새벽 의원');
  assert.deepEqual(Object.keys(sk.scenario.floors['1F'].events), ['stairs_w', 'elev', 'lift']);
  assert.ok(!sk.scenario.floors['1F'].events.elev.do[0].if, '조건 없는 엘리베이터');
  const world = HE.buildWorld(sk.scenario, sk.maps);
  const game = new HE.Game(world, new MockUI(), { animate: false, saveStore: HE.makeSaveStore('arch-sk') });
  game.newGame(1);
  assert.deepEqual([game.state.floor, game.state.x, game.state.y], ['1F', 4, 5]);
});

test('건물 데이터 오류', () => {
  const errs = edit => build(edit).model.errors.join('\n');
  assert.match(errs(b => { floorOf(b, '1F').spaces.find(s => s.id === 'lobby').rects.push({ x: 1, y: 3, w: 1, h: 1 }); }), /lobby: \(1,3\)가 pharmacy와 겹친다/);
  assert.match(errs(b => { floorOf(b, '2F').spaces.find(s => s.id === 'ward_b').rects[0] = { x: 1, y: 3, w: 5, h: 3 }; }), /ward_b: \(1,3\)가 footprint 밖이거나 void/);
  assert.match(errs(b => { floorOf(b, '1F').spaces[0].rects[0] = { x: 0, y: 0, w: 3 }; }), /형식이 틀렸다 \(\{x,y,w,h\}\)/);
  assert.match(errs(b => { floorOf(b, '1F').openings.push({ type: 'door', edge: { x: 7, y: 4, dir: 'E' } }); }), /반대쪽이 막힌 칸\(solid\)/);
  assert.match(errs(b => { floorOf(b, '2F').openings.find(o => o.id === 'atrium_glass').type = 'door'; }), /void\(바닥 없는 칸\)로 난 door/);
  assert.match(errs(b => { floorOf(b, '1F').openings.push({ id: 'dup', type: 'window', edge: { x: 4, y: 5, dir: 'S' } }); }), /이미 개구부가 있다/);
  assert.match(errs(b => { floorOf(b, '1F').openings[0].id = 'a'; }), /두 글자 이상/);
  assert.match(errs(b => { b.cores[0].at = { x: 5, y: 2 }; }), /at \(5,2\)과 다르다/);
  assert.match(errs(b => { b.cores[0].stops[1].cell = { x: 2, y: 1 }; }), /stairs 공간이 아니다 \(office\/room\)/);
  assert.match(errs(b => {
    floorOf(b, '1F').spaces.find(s => s.id === 'stairs_1f').type = 'room';
    b.cores[0].stops.splice(1, 1);
  }), /서지 않는 층 1F의 샤프트 자리 \(3,1\)에 stairs_1f\(room\)/);
  assert.match(errs(b => { floorOf(b, '1F').openings.push({ type: 'door', edge: { x: 3, y: 1, dir: 'W' } }); }), /도착 방향을 정할 수 없다 \(나가는 문 2개\)/);
  assert.deepEqual(build(b => {
    floorOf(b, '1F').openings.push({ type: 'door', edge: { x: 3, y: 1, dir: 'W' } });
    b.cores[0].stops[1].arriveDir = 'S';
  }).model.errors, [], 'arriveDir을 적으면 된다');
  assert.match(errs(b => { b.entrances[0].opening = 'door_exam'; }), /바깥으로 나 있지 않다/);
  assert.match(errs(b => { b.cores[1].stops.pop(); }), /정차가 2개 이상/);
});

test('건물 데이터 경고: 공간 없는 칸, 입구에서 갈 수 없는 공간', () => {
  const w1 = build(b => {
    const f = floorOf(b, '1F');
    f.spaces = f.spaces.filter(s => s.id !== 'pharmacy');
    f.openings = f.openings.filter(o => !(o.edge.x === 0 && o.edge.y === 3));
  }).model.warnings;
  assert.ok(w1.includes('층 1F: 공간에 속하지 않은 footprint 칸 6개 → 진입 불가로 내보냄'), w1.join('\n'));
  const w2 = build(b => {
    const f = floorOf(b, 'B1');
    f.openings = f.openings.filter(o => !(o.edge.x === 2 && o.edge.y === 4));
  }).model.warnings;
  assert.ok(w2.includes('층 B1 공간 archive: 입구에서 갈 수 없다'), w2.join('\n'));
});

test('시나리오 층 오류', () => {
  const errs = editBase => build(null, editBase).out.errors.join('\n');
  assert.match(errs(s => { s.floors['3F'] = {}; }), /floors\.3F: 건물에 그런 층이 없다/);
  assert.match(errs(s => { s.floors['1F'].doors.lobby_open = { type: 'blocked' }; }), /type이 door가 아니다 \(open\)/);
  assert.match(errs(s => { s.floors['1F'].doors.nowhere = { type: 'blocked' }; }), /그런 개구부가 없다/);
  assert.match(errs(s => { s.floors['1F'].doors.door_records.edge = [0, 0, 'E']; }), /edge는 건물에서 채운다/);
  assert.match(errs(s => { s.floors['1F'].events.elev = { trigger: 'step', at: [4, 4], do: [] }; }), /코어 이벤트와 id가 겹친다/);
  assert.match(errs(s => { s.floors['1F'].map = 'maps/x.txt'; }), /floors\.1F\.map: 건물에서 만드는 값/);
  assert.match(errs(s => { s.cores.nope = {}; }), /cores\.nope: 건물에 그런 코어가 없다/);
  assert.match(errs(s => { s.start = { entrance: 'back' }; }), /입구 back가 없다/);
});
