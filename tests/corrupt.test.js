// Phase D 위상 침식: 침식 오버레이(tools/arch/overlay.js), 내보내기, 엔진 동작, 침식 검사(tools/arch/world.js), 침식 패스(tools/archgen/corrupt.js).
// tests/fixtures/arch-corrupt/normal: 생성기 v2 병원 seed 412 + 잠금·엔딩이 있는 시험 시나리오
// tests/fixtures/arch-corrupt/corrupt: 같은 건물 + corrupt.js --seed 412 오버레이
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadBuilding } = require('../tools/arch/building');
const { loadOverlay, makeOverlay } = require('../tools/arch/overlay');
const { exportEngine } = require('../tools/arch/export-engine');
const { buildFolder } = require('../tools/arch/export');
const W = require('../tools/arch/world');
const { corruptBuilding, closets } = require('../tools/archgen/corrupt');
const { generateBuilding } = require('../tools/archgen/generate');
const { loadWorld, MockUI } = require('./helpers');

const FX = path.join(__dirname, 'fixtures', 'arch-corrupt');
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const model = loadBuilding(readJson(path.join(FX, 'normal', 'building', 'building.original.json')));
const base = readJson(path.join(FX, 'normal', 'data', 'scenario.base.json'));
const ov = ops => loadOverlay(model, makeOverlay('hospital-412', ops));

test('오버레이 형식: 보호 대상·방향·중복·예약 축을 막는다', () => {
  const errs = ops => ov(ops).errors.join(' / ');
  assert.match(errs([{ op: 'seal', id: 'cx_a', floor: '1F', openings: ['door_main'] }]), /보호 대상/);                        // 입구
  assert.match(errs([{ op: 'warp', id: 'cx_w', a: { floor: '2F', x: 1, y: 3, dir: 'S' }, b: { floor: '2F', x: 10, y: 3, dir: 'S' } }]), /보호 대상 칸/);   // 계단 정차 칸
  assert.match(errs([{ op: 'oneway', id: 'cx_o', floor: '4F', opening: 'gate_1n', pass: 'N' }]), /가로지르는 방향이 아니다/);
  assert.match(errs([{ op: 'seal', id: 'cx_a', floor: '3F', openings: ['gate_1n'] }, { op: 'oneway', id: 'cx_b', floor: '3F', opening: 'gate_1n', pass: 'E' }]), /이미 바꿨다/);
  assert.match(errs([{ op: 'seal', id: 'cx_a', floor: '2F', openings: ['atrium_glass'] }]), /문\(door\)이 아니다/);
  assert.match(errs([{ op: 'grow', id: 'cx_a' }]), /알 수 없는 op/);
  assert.match(loadOverlay(model, { ...makeOverlay('hospital-412', []), visual: [{ op: 'tint' }] }).errors.join(), /visual 축은 아직/);
  assert.match(loadOverlay(model, makeOverlay('other-1', [])).errors.join(), /건물 id/);
  assert.deepEqual(ov([]).errors, []);
});

test('내보내기: 맵 기하는 그대로, 문 규칙과 step 이벤트만 더해진다', () => {
  const o = ov([
    { op: 'seal', id: 'cx_seal', floor: '3F', openings: ['gate_1n', 'gate_1s'] },
    { op: 'oneway', id: 'cx_ow', floor: '2F', opening: 'gate_1n', pass: 'E' },
    { op: 'warp', id: 'cx_wp', a: { floor: '2F', x: 7, y: 3, dir: 'S' }, b: { floor: '2F', x: 10, y: 3, dir: 'S' } },
  ]);
  assert.deepEqual(o.errors, []);
  const n = exportEngine(model, base), c = exportEngine(model, base, o);
  assert.deepEqual(c.errors, []);
  assert.deepEqual(c.maps, n.maps);
  assert.deepEqual(c.scenario.floors['3F'].doors.cx_seal, { type: 'blocked', text: o.engine['3F'].doors.cx_seal.text, edge: [[7, 2, 'E'], [7, 5, 'E']] });
  assert.equal(c.scenario.floors['2F'].doors.cx_ow.pass, 'E');
  assert.deepEqual(c.scenario.floors['2F'].events.cx_wp_a.do.at(-1), { teleport: { floor: '2F', at: [10, 3], dir: 'S' } });
  assert.deepEqual(c.scenario.floors['2F'].events.cx_wp_b.do.at(-1), { teleport: { floor: '2F', at: [7, 3], dir: 'S' } });
  assert.deepEqual(c.scenario._generated.overlay.ops, ['seal:cx_seal', 'oneway:cx_ow', 'warp:cx_wp']);
  // 시나리오 층이 규칙을 붙인 문은 오버레이가 건드릴 수 없다 (4F 관문은 잠긴 문)
  const bad = exportEngine(model, base, ov([{ op: 'seal', id: 'cx_s4', floor: '4F', openings: ['gate_1n'] }]));
  assert.match(bad.errors.join(), /시나리오 층 문 규칙이 이미 있다/);
  // 이벤트 칸이 겹쳐도 안 된다 (2F 간호사실 열쇠 칸)
  const bad2 = exportEngine(model, base, ov([{ op: 'warp', id: 'cx_w2', a: { floor: '2F', x: 13, y: 4, dir: 'N' }, b: { floor: '2F', x: 10, y: 3, dir: 'S' } }]));
  assert.match(bad2.errors.join(), /이미 있다/);
});

test('엔진: 막힌 문·일방통행·워프 패드가 엔진 규칙대로 동작한다 (엔진 코드 수정 없음)', async () => {
  const world = loadWorld(path.relative(path.join(__dirname, '..'), path.join(FX, 'corrupt')));
  const HE = globalThis.HE;
  const ui = new MockUI();
  const game = new HE.Game(world, ui, { animate: false, saveStore: HE.makeSaveStore('cx' + Math.random()) });
  game.newGame(1);
  const st = game.state;
  const put = (f, x, y, d) => { st.floor = f; st.x = x; st.y = y; st.dir = d; game.rules.floor = world.floors[f]; };
  const overlay = readJson(path.join(FX, 'corrupt', 'building', 'corruption.overlay.json'));
  const DV = HE.DV, OPP = { N: 'S', S: 'N', E: 'W', W: 'E' };
  const kinds = new Set();
  for (const op of overlay.topological) {
    kinds.add(op.op);
    if (op.op === 'seal') {
      for (const g of op.openings) {
        const [x, y, d] = model.floorById[op.floor].openingById[g].edges[0];
        put(op.floor, x, y, d); await game.perform('fwd');
        assert.deepEqual([st.x, st.y], [x, y], `${op.id} ${g}는 막혀 있다`);
        put(op.floor, x + DV[d][0], y + DV[d][1], OPP[d]); await game.perform('fwd');
        assert.deepEqual([st.x, st.y], [x + DV[d][0], y + DV[d][1]], `${op.id} ${g} 반대쪽도 막혀 있다`);
      }
    } else if (op.op === 'oneway') {
      const fl = model.floorById[op.floor];
      const opening = typeof op.opening === 'string' ? fl.openingById[op.opening] : fl.opening(op.opening.x, op.opening.y, op.opening.dir);
      const [x, y, d] = opening.edges[0];
      const u = op.pass === d ? [x, y] : [x + DV[d][0], y + DV[d][1]];
      const v = [u[0] + DV[op.pass][0], u[1] + DV[op.pass][1]];
      put(op.floor, u[0], u[1], op.pass); await game.perform('fwd');
      assert.deepEqual([st.x, st.y], v, `${op.id}: pass 방향으로는 지나간다`);
      st.dir = OPP[op.pass]; await game.perform('fwd');
      assert.deepEqual([st.x, st.y], v, `${op.id}: 반대 방향은 막힌다`);
      assert.equal(ui.lines.at(-1), '이쪽에서는 문이 열리지 않는다.');
    } else if (op.op === 'warp') {
      // a 패드로 걸어 들어가면 b 패드에 도착하고, 도착한 패드에서는 다시 발동하지 않는다
      const a = op.a, b = op.b;
      const from = HE.DIRS.map(d => [d, a.x - DV[d][0], a.y - DV[d][1]]).find(([d, px, py]) => world.floors[a.floor].edge(px, py, d) !== '#' && world.floors[a.floor].inBounds(px, py) && !world.floors[a.floor].isSolid(px, py));
      put(a.floor, from[1], from[2], from[0]); await game.perform('fwd');
      assert.deepEqual([st.floor, st.x, st.y, st.dir], [b.floor, b.x, b.y, b.dir], `${op.id}: a → b`);
      // 내려섰다가 다시 밟으면 a로 돌아간다
      st.dir = b.dir; await game.perform('fwd');
      assert.notDeepEqual([st.x, st.y], [b.x, b.y]);
      st.dir = OPP[b.dir]; await game.perform('fwd');
      assert.deepEqual([st.floor, st.x, st.y, st.dir], [a.floor, a.x, a.y, a.dir], `${op.id}: b → a`);
    }
  }
  assert.deepEqual([...kinds].sort(), ['oneway', 'seal', 'warp']);
});

test('침식 검사: 함정(귀환 불가)과 앵커 손실을 잡는다', () => {
  const normal = exportEngine(model, base);
  const check = ops => W.compareTopology(normal, exportEngine(model, base, ov(ops)));
  // 문 하나뿐인 방의 문을 안쪽으로만 열면 그 방에 갇힌다
  const cl = closets(model, { openings: new Set(), cells: new Set() }).find(c => c.floor === '3F');
  const fl = model.floorById['3F'];
  const DV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
  const roomAt = (x, y) => { const sp = fl.space(x, y); return sp && sp.id; };
  const door = fl.openings.find(o => o.type === 'door' && o.edges.some(([x, y, d]) => roomAt(x, y) === cl.room || roomAt(x + DV[d][0], y + DV[d][1]) === cl.room));
  const [x, y, d] = door.edges[0];
  const inward = roomAt(x, y) === cl.room ? { N: 'S', S: 'N', E: 'W', W: 'E' }[d] : d;
  const trap = check([{ op: 'oneway', id: 'cx_trap', floor: '3F', opening: { x, y, dir: d }, pass: inward }]);
  assert.match(trap.problems.join(), /귀환 불가/);
  // 그 문을 막으면 방에 못 간다 (모든 조건이 열린 상태에서)
  const cut = check([{ op: 'seal', id: 'cx_cut', floor: '3F', openings: [{ x, y, dir: d }] }]);
  assert.match(cut.problems.join(), /새로 갈 수 없게 된 곳/);
  // 관문을 막아 층을 꿰매는 것은 통과하지만, 전원이 없을 때 갈 수 없는 곳이 생겼다고 기록한다
  const stitch = check([{ op: 'seal', id: 'cx_st', floor: '3F', openings: ['gate_1n', 'gate_1s'] }]);
  assert.deepEqual(stitch.problems, []);
  assert.match(stitch.dependencies.join(), /flag power_on 닫힘/);
});

test('침식 패스: 같은 seed면 같은 오버레이, 저장소의 픽스처와 같다', () => {
  const r1 = corruptBuilding(model, base, { seed: 412, progress: false });
  const r2 = corruptBuilding(model, base, { seed: 412, progress: false });
  assert.deepEqual(r1.overlay, r2.overlay);
  assert.deepEqual(r1.overlay, readJson(path.join(FX, 'corrupt', 'building', 'corruption.overlay.json')));
  assert.deepEqual(r1.overlay.topological.map(o => o.op), ['seal', 'oneway', 'warp']);
  // 원본은 그대로 복사됐다
  assert.equal(fs.readFileSync(path.join(FX, 'corrupt', 'building', 'building.original.json'), 'utf8'), fs.readFileSync(path.join(FX, 'normal', 'building', 'building.original.json'), 'utf8'));
});

test('침식 패스: 시나리오 없는 생성 초안 여러 seed에서도 검사를 통과한다', () => {
  for (const [type, seed] of [['hospital', 1], ['hospital', 7], ['school', 3], ['school', 12]]) {
    const g = generateBuilding({ type, seed });
    const r = corruptBuilding(g.model, null, { seed });
    const cmp = W.compareTopology(r.normal, r.corrupt);
    assert.deepEqual(cmp.problems, [], `${type} ${seed}`);
    const m = W.topologyMetrics(r.corrupt, r.normal);
    assert.equal(m.identity.geometryUnchanged, true);
    assert.equal(m.noReturn.length, 0);
    assert.ok(r.overlay.topological.length >= 2, `${type} ${seed}: 연산 ${r.overlay.topological.length}개`);
  }
});

test('저장소의 내보낸 파일이 최신이다 (node tools/arch/export.js tests/fixtures/arch-corrupt/{normal,corrupt})', () => {
  for (const sub of ['normal', 'corrupt']) {
    const dir = path.join(FX, sub);
    const { files, errors } = buildFolder(dir);
    assert.deepEqual(errors, []);
    for (const [p, text] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(dir, p), 'utf8'), text, `${sub}/${p}`);
  }
  assert.ok(!fs.existsSync(path.join(FX, 'normal', 'building', 'corruption.overlay.json')));
});

test('validate.py: 정상·침식 둘 다 진행 탐색과 갇힘 검사를 통과한다', () => {
  for (const sub of ['normal', 'corrupt']) {
    const r = spawnSync('python3', ['-I', path.join(__dirname, '..', 'hospital-escape', 'tools', 'validate.py'), path.join(FX, sub)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${sub}\n${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /엔딩까지 도달 가능/);
    assert.match(r.stdout, /어느 칸에 있어도 엔딩까지 갈 수 있음/);
  }
});
