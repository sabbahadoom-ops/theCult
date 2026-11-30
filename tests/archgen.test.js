// seed 기반 건축물 생성기 (tools/archgen) 테스트.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadEngine, MockUI } = require('./helpers');
const { Rng } = require('../tools/archgen/rng');
const { generateBuilding, splitRun, runsOf, adopt, writeDraft } = require('../tools/archgen/generate');
const { loadBuilding } = require('../tools/arch/building');
const { exportEngine } = require('../tools/arch/export-engine');

const HE = loadEngine();
const SEEDS = 60;
const gen = (type, seed, extra = {}) => generateBuilding({ type, seed, ...extra });

test('난수: 정수 해시만 쓰므로 수열이 고정이다 (바뀌면 같은 seed의 건물이 달라진다)', () => {
  const r = new Rng(412, 'mass');
  assert.deepEqual([r.u32(), r.u32(), r.u32()], [3945203111, 3195615090, 2042475113]);
  const r2 = new Rng(0, '');
  assert.deepEqual([r2.u32(), r2.int(1, 6)], [2156879050, 5]);
  assert.notDeepEqual(new Rng(412, 'cores').u32(), new Rng(412, 'mass').u32(), '이름이 다르면 다른 스트림');
});

test('같은 seed와 설정이면 같은 건물, seed가 다르면 다른 건물', () => {
  const a = gen('hospital', 412).building, b = gen('hospital', 412).building;
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.notEqual(JSON.stringify(gen('hospital', 413).building), JSON.stringify(a));
  assert.equal(a.name, '해안 요양원');
  assert.deepEqual(a.floors.map(f => [f.id, f.size.w, f.size.h, f.origin.x]), [['4F', 14, 5, 4], ['3F', 16, 5, 4], ['2F', 16, 5, 4], ['1F', 20, 5, 0]]);
  assert.deepEqual(a.source, { by: 'archgen', version: 'archgen-1', type: 'hospital', seed: 412, attempt: 0, options: {} });
});

for (const type of ['hospital', 'school']) {
  test(`${type}: seed ${SEEDS}개 모두 검사 통과, 엔진으로 내보내 열린다`, () => {
    for (let s = 0; s < SEEDS; s++) {
      const r = gen(type, s);
      assert.ok(r.building, `${type} ${s}: ${r.failures.join(' / ')}`);
      const m = loadBuilding(r.building);
      assert.deepEqual(m.errors, [], `${type} ${s}`);
      assert.deepEqual(m.warnings.filter(w => !w.includes('void')), [], `${type} ${s}: 입구에서 갈 수 없는 공간 등`);
      const out = exportEngine(m, null);
      assert.deepEqual(out.errors, []);
      const world = HE.buildWorld(out.scenario, out.maps);
      for (const f of r.building.floors) assert.ok(r.building.cores.some(c => c.type === 'stairs' && c.stops.some(st => st.floor === f.id)), `${type} ${s} ${f.id}: 계단이 없다`);
      if (s === 0) {
        const game = new HE.Game(world, new MockUI(), { animate: false, saveStore: HE.makeSaveStore('gen-' + type) });
        game.newGame(1);
        assert.equal(game.state.floor, '1F');
      }
    }
  });
}

test('여러 seed에서 층별 외곽이 다양하다 (셋백·포디움·지하·아트리움·화물 리프트·후문)', () => {
  const seen = { setback: 0, podium: 0, basement: 0, atrium: 0, lift: 0, back: 0 };
  const widths = new Set();
  for (let s = 0; s < SEEDS; s++) {
    const b = gen('hospital', s).building;
    const up = b.floors.filter(f => /^[2-9]F$/.test(f.id)).map(f => f.size.w);
    const g = b.floors.find(f => f.id === '1F');
    widths.add(b.floors.map(f => f.size.w).join('/'));
    if (new Set(up).size > 1) seen.setback++;
    if (g.size.w > Math.max(...up)) seen.podium++;
    if (b.floors.some(f => f.id[0] === 'B')) seen.basement++;
    if (b.floors.some(f => f.footprint.voids.length)) seen.atrium++;
    if (b.cores.some(c => c.id === 'lift')) seen.lift++;
    if (b.entrances.some(e => e.id === 'back')) seen.back++;
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k}가 한 번도 나오지 않았다`);
  assert.ok(widths.size > SEEDS / 2, `층 너비 조합 ${widths.size}가지`);
});

test('평면 유형: 병원은 로비층(hall) + 중복도(double), 학교는 편복도(single)', () => {
  const h = gen('hospital', 3, { floors: 3, basements: 1 }).building;
  assert.deepEqual(h.floors.map(f => [f.id, f.plan]), [['3F', 'double'], ['2F', 'double'], ['1F', 'hall'], ['B1', 'double']]);
  const lobby = h.floors.find(f => f.id === '1F').spaces.find(s => s.id === 'lobby');
  assert.equal(lobby.name, '로비');
  const sc = gen('school', 3, { floors: 2 }).building;
  assert.deepEqual(sc.floors.map(f => f.plan), ['single', 'single']);
  const g = sc.floors.find(f => f.id === '1F');
  assert.ok(!g.spaces.some(s => s.rects.some(r => r.y > 0 && s.type === 'room' && r.y + r.h > g.size.h - 1)), '편복도: 복도 남쪽에 방이 없다');
  assert.ok(g.openings.some(o => o.type === 'window' && o.edge.dir === 'S' && o.edge.y === g.size.h - 1), '복도 남쪽 창');
});

test('코어는 모든 정차 층에서 같은 건물 좌표에 서고 복도로 문이 난다', () => {
  for (let s = 0; s < 20; s++) {
    const b = gen('hospital', s).building;
    const byId = Object.fromEntries(b.floors.map(f => [f.id, f]));
    for (const c of b.cores) {
      for (const st of c.stops) {
        const f = byId[st.floor];
        assert.deepEqual([st.cell.x + f.origin.x, st.cell.y + f.origin.y], [c.at.x, c.at.y], `${s} ${c.id} ${st.floor}`);
        const corridor = f.spaces.find(x => x.id === 'corridor').rects[0];
        assert.equal(st.cell.y + 1, corridor.y, '코어 바로 남쪽이 복도');
        assert.ok(f.openings.some(o => o.type === 'door' && o.edge.x === st.cell.x && o.edge.y === st.cell.y && o.edge.dir === 'S'));
      }
    }
  }
});

test('화장실·린넨실 같은 작은 방은 같은 띠에서 가장 좁은 자리에 놓인다', () => {
  const SMALL = new Set(['화장실', '린넨실', '보건실', '전기실', '편의점']);
  for (const type of ['hospital', 'school']) {
    for (let s = 0; s < SEEDS; s++) {
      for (const f of gen(type, s).building.floors) {
        const rooms = f.spaces.filter(x => x.type === 'room');
        for (const sm of rooms.filter(x => SMALL.has(x.name))) {
          const others = rooms.filter(x => x.rects[0].y === sm.rects[0].y && !SMALL.has(x.name));
          assert.ok(!others.some(x => x.rects[0].w < sm.rects[0].w), `${type} ${s} ${f.id} ${sm.name}`);
        }
      }
    }
  }
});

test('설정: 층수·지하·길이를 지정할 수 있다', () => {
  const b = gen('hospital', 5, { floors: 5, basements: 2, length: 18 }).building;
  assert.deepEqual(b.floors.map(f => f.id), ['5F', '4F', '3F', '2F', '1F', 'B1', 'B2']);
  assert.deepEqual(b.source.options, { floors: 5, basements: 2, length: 18 });
  assert.ok(b.floors.filter(f => f.id === '2F' || f.id === '3F').every(f => f.size.w === 18), '탑 길이');
  const one = gen('school', 1, { floors: 1 }).building;
  assert.deepEqual(one.floors.map(f => f.id), ['1F']);
  assert.deepEqual(one.cores, [], '한 층뿐이면 계단·엘리베이터 없음');
  const h1 = gen('hospital', 2, { floors: 1, basements: 1 }).building;
  assert.ok(h1.cores.every(c => c.stops.length >= 2), '1층 + 지하: 지상만 서는 엘리베이터는 빠진다');
  assert.ok(h1.cores.some(c => c.type === 'stairs'));
});

test('실패하면 이유를 알려 주고, 시도 횟수를 넘지 않는다', () => {
  assert.match(gen('castle', 1).failures[0], /알 수 없는 건물 유형 "castle" \(가능: hospital, school\)/);
  assert.match(gen('hospital', 1, { floors: 0 }).failures[0], /--floors는 1~8 정수/);
  assert.match(gen('hospital', 1, { length: 5 }).failures[0], /--length는 10~40 정수/);
  const r = gen('hospital', 1, { minRooms: 40, tries: 5 });
  assert.equal(r.building, null);
  assert.equal(r.failures.length, 5);
  assert.match(r.failures[0], /^시도 0: \d?F?.*방이 \d+개로 최소 40개보다 적다/);
  assert.match(r.failures[4], /^시도 4: /);
});

test('splitRun: 합이 길이와 같고, 조각은 가능한 한 범위 안', () => {
  const rng = new Rng(9, 'split');
  for (let len = 1; len <= 30; len++) {
    for (const [lo, hi] of [[2, 3], [3, 3], [2, 4], [4, 5], [3, 5]]) {
      const parts = splitRun(len, lo, hi, rng);
      assert.equal(parts.reduce((a, b) => a + b, 0), len);
      if (len >= lo) assert.ok(parts.every(p => p >= lo), `${len} ${lo}-${hi} ${parts}`);
      assert.ok(parts.slice(0, -1).every(p => p <= hi) || parts.length === 1, `${len} ${lo}-${hi} ${parts}`);
    }
  }
  assert.deepEqual(runsOf(8, x => x !== 2 && x !== 3 && x !== 7), [[0, 2], [4, 7]]);
});

test('초안 쓰기와 채택: 채택본은 덮어쓰지 않는다 (--force만)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archgen-'));
  try {
    const draft = path.join(tmp, 'generated', 'hospital-7');
    const res = writeDraft(draft, gen('hospital', 7).building);
    assert.deepEqual(res.errors, []);
    for (const p of ['building/building.original.json', 'data/scenario.json', 'maps/1F.txt', 'previews/building.svg']) assert.ok(fs.existsSync(path.join(draft, p)), p);
    const scen = path.join(tmp, 'my-scenario');
    const dst = adopt(draft, scen, false);
    assert.equal(fs.readFileSync(dst, 'utf8'), fs.readFileSync(path.join(draft, 'building', 'building.original.json'), 'utf8'));
    fs.writeFileSync(dst, '{"손으로 고침": true}');
    assert.throws(() => adopt(draft, scen, false), /이미 있다.*덮어쓰지 않는다/);
    assert.equal(fs.readFileSync(dst, 'utf8'), '{"손으로 고침": true}');
    adopt(draft, scen, true);
    assert.notEqual(fs.readFileSync(dst, 'utf8'), '{"손으로 고침": true}');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
