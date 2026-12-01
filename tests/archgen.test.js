// seed 기반 건축물 생성기 (tools/archgen, archgen-2) 테스트.
// 게임 구조 기준(층마다 고리 ≥ 1, 최장 직선 ≤ 10, 방화문 쌍이 실제로 구획을 끊음)도 여기서 지킨다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadEngine, MockUI } = require('./helpers');
const { Rng } = require('../tools/archgen/rng');
const { generateBuilding, splitRun, runsOf, cutRuns, chooseBounds, adopt, writeDraft } = require('../tools/archgen/generate');
const { loadBuilding, DIRS, DV, edgeKey } = require('../tools/arch/building');
const { exportEngine } = require('../tools/arch/export-engine');
const { floorMetrics, asciiMetrics } = require('../tools/arch/metrics');

const HE = loadEngine();
const SEEDS = 60;
const gen = (type, seed, extra = {}) => generateBuilding({ type, seed, ...extra });
const cache = {};
const built = (type, s) => (cache[type + s] = cache[type + s] || gen(type, s));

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
  assert.deepEqual(a.floors.map(f => [f.id, f.size.w, f.size.h, f.origin.x]), [['4F', 17, 8, 0], ['3F', 17, 8, 0], ['2F', 17, 8, 0], ['1F', 17, 8, 0]]);
  assert.deepEqual(a.source, { by: 'archgen', version: 'archgen-2.1', type: 'hospital', seed: 412, attempt: 0, options: {} });
});

for (const type of ['hospital', 'school']) {
  test(`${type}: seed ${SEEDS}개 모두 검사 통과, 엔진으로 내보내 열린다`, () => {
    for (let s = 0; s < SEEDS; s++) {
      const r = built(type, s);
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

  test(`${type}: 게임 구조 기준 — 층마다 고리 ≥ 1, 최장 직선 ≤ 10, 구획 2개 이상`, () => {
    for (let s = 0; s < SEEDS; s++) {
      const r = built(type, s);
      const out = exportEngine(r.model, null);
      for (const f of r.building.floors) {
        const m = floorMetrics(r.model.floorById[f.id]);
        assert.ok(m.loops >= 1, `${type} ${s} ${f.id}: 고리 ${m.loops}`);
        assert.ok(m.maxRun <= 10, `${type} ${s} ${f.id}: 직선 ${m.maxRun}`);
        assert.ok(f.sections.length >= 2, `${type} ${s} ${f.id}: 구획 ${f.sections.length}`);
        assert.deepEqual(asciiMetrics(out.maps[`maps/${f.id}.txt`]), m, '엔진 맵에서 재도 같다');
      }
    }
  });
}

test('관문: 이웃 구획 사이의 방화문 한 쌍을 잠그면 그 층에서 끊기고, 열면 이어진다', () => {
  for (const type of ['hospital', 'school']) {
    for (let s = 0; s < 20; s++) {
      const r = built(type, s);
      for (const f of r.building.floors) {
        const fl = r.model.floorById[f.id];
        for (let i = 0; i + 1 < f.sections.length; i++) {
          const shared = f.sections[i].gates.filter(g => f.sections[i + 1].gates.includes(g));
          assert.equal(shared.length, 2, '북·남 복도 방화문 한 쌍');
          for (const g of shared) assert.equal(fl.openingById[g].type, 'door');
          const reach = locked => {
            const lk = new Set(locked.flatMap(g => fl.openingById[g].edges.map(([x, y, d]) => edgeKey(x, y, d))));
            const r0 = f.sections[i].rects[0];
            let st = null;
            for (let y = 0; y < fl.h && !st; y++) for (let x = r0.x; x < r0.x + r0.w && !st; x++) if (fl.passable(x, y)) st = [x, y];
            const seen = new Set([st.join(',')]), q = [st];
            while (q.length) {
              const [x, y] = q.pop();
              for (const d of DIRS) {
                if (!fl.walkable(x, y, d) || lk.has(edgeKey(x, y, d))) continue;
                const k = `${x + DV[d][0]},${y + DV[d][1]}`;
                if (!seen.has(k)) { seen.add(k); q.push(k.split(',').map(Number)); }
              }
            }
            const r1 = f.sections[i + 1].rects[0];
            return [...seen].some(k => { const x = +k.split(',')[0]; return x >= r1.x && x < r1.x + r1.w; });
          };
          assert.equal(reach(shared), false, `${type} ${s} ${f.id} ${shared}: 잠가도 넘어간다`);
          assert.equal(reach([]), true);
          assert.equal(reach([shared[0]]), true, '한쪽만 잠그면 반대쪽 복도로 돈다 (고리)');
        }
      }
    }
  }
});

test('평면 유형: 병원은 중앙 코어 순환 복도(ring), 학교는 중정 순환 복도(court)', () => {
  const h = gen('hospital', 3, { floors: 3, basements: 1 }).building;
  assert.deepEqual(h.floors.map(f => [f.id, f.plan]), [['3F', 'ring'], ['2F', 'ring'], ['1F', 'ring'], ['B1', 'ring']]);
  const g = h.floors.find(f => f.id === '1F');
  assert.equal(g.spaces.find(s => s.id === 'lobby').name, '로비');
  assert.ok(g.openings.some(o => o.id === 'lobby_open' && o.type === 'open'), '로비는 복도와 트임');
  const sc = gen('school', 3, { floors: 2 }).building;
  assert.deepEqual(sc.floors.map(f => f.plan), ['court', 'court']);
  const f1 = sc.floors.find(f => f.id === '1F');
  assert.equal(f1.footprint.rects.length, 4, '중정은 footprint에서 빠진다 (바깥)');
  assert.equal(f1.spaces.find(s => s.use === 'entrance_hall').name, '현관');
});

test('랜드마크: 병동의 데이룸(큰 방)·간호사실 카운터, 1층 안내 데스크 카운터', () => {
  for (let s = 0; s < 20; s++) {
    const b = built('hospital', s).building;
    for (const f of b.floors.filter(x => /^[2-9]F$/.test(x.id))) {
      const day = f.spaces.find(x => x.use === 'day_room');
      if (day) assert.ok(day.rects[0].w >= 5, `${s} ${f.id} 데이룸 폭 ${day.rects[0].w}`);
      const ns = f.spaces.find(x => x.use === 'nurse_station');
      if (ns) {
        const r = ns.rects[0];
        assert.ok(f.openings.some(o => o.type === 'open' && o.edge.x >= r.x && o.edge.x < r.x + r.w && (o.edge.y === r.y || o.edge.y === r.y + r.h - 1)), `${s} ${f.id} 간호사실 카운터`);
      }
    }
  }
});

test('코어는 모든 정차 층에서 같은 건물 좌표에 서고 복도로 문이 난다', () => {
  for (const type of ['hospital', 'school']) {
    for (let s = 0; s < 20; s++) {
      const b = built(type, s).building;
      const byId = Object.fromEntries(b.floors.map(f => [f.id, f]));
      for (const c of b.cores) {
        for (const st of c.stops) {
          const f = byId[st.floor];
          assert.deepEqual([st.cell.x + f.origin.x, st.cell.y + f.origin.y], [c.at.x, c.at.y], `${type} ${s} ${c.id} ${st.floor}`);
          const door = f.openings.find(o => o.type === 'door' && o.edge.x === st.cell.x && o.edge.y === st.cell.y);
          assert.ok(door, `${type} ${s} ${c.id} ${st.floor}: 정차 칸 문`);
          const ny = st.cell.y + DV[door.edge.dir][1], nx = st.cell.x + DV[door.edge.dir][0];
          const beyond = f.spaces.find(x => x.rects.some(r => nx >= r.x && nx < r.x + r.w && ny >= r.y && ny < r.y + r.h));
          assert.equal(beyond.type, 'corridor', `${type} ${s} ${c.id} ${st.floor}: 문 너머가 복도`);
        }
      }
    }
  }
});

test('층마다 외곽과 계단 구간이 다양하다 (셋백·포디움·지하·아트리움·화물 리프트·일부 층만 잇는 계단)', () => {
  const seen = { setback: 0, podium: 0, basement: 0, atrium: 0, lift: 0, back: 0, partialStairs: 0 };
  for (let s = 0; s < SEEDS; s++) {
    const b = built('hospital', s).building;
    const up = b.floors.filter(f => /^[2-9]F$/.test(f.id)).map(f => f.size.w);
    if (new Set(up).size > 1) seen.setback++;
    if (b.floors.find(f => f.id === '1F').size.w > Math.max(...up)) seen.podium++;
    if (b.floors.some(f => f.id[0] === 'B')) seen.basement++;
    if (b.floors.some(f => f.footprint.voids.length)) seen.atrium++;
    if (b.cores.some(c => c.id === 'lift')) seen.lift++;
    if (b.entrances.some(e => e.id === 'back')) seen.back++;
    if (b.cores.some(c => c.id === 'stairs_e' && c.stops.length < b.floors.length)) seen.partialStairs++;
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k}가 한 번도 나오지 않았다`);
});

test('작은 방(화장실·린넨실 등)은 같은 띠에서 가장 좁은 자리에 놓인다', () => {
  const SMALL = new Set(['화장실', '린넨실', '보건실', '전기실', '편의점', '약국']);
  const FIXED = new Set(['lobby', 'entrance_hall', 'day_room', 'mechanical', 'staff_room']);   // 따로 떼어 낸 방
  for (const type of ['hospital', 'school']) {
    for (let s = 0; s < SEEDS; s++) {
      for (const f of built(type, s).building.floors) {
        const rooms = f.spaces.filter(x => x.type === 'room' && !FIXED.has(x.use));
        for (const sm of rooms.filter(x => SMALL.has(x.name))) {
          const others = rooms.filter(x => x.rects[0].y === sm.rects[0].y && !SMALL.has(x.name));
          assert.ok(!others.some(x => x.rects[0].w < sm.rects[0].w), `${type} ${s} ${f.id} ${sm.name}`);
        }
      }
    }
  }
});

test('설정: 층수·지하·길이를 지정할 수 있다, 한 층뿐이면 계단이 없다', () => {
  const b = gen('hospital', 5, { floors: 5, basements: 2, length: 16 }).building;
  assert.deepEqual(b.floors.map(f => f.id), ['5F', '4F', '3F', '2F', '1F', 'B1', 'B2']);
  assert.deepEqual(b.source.options, { floors: 5, basements: 2, length: 16 });
  assert.ok(b.floors.filter(f => f.id === '2F' || f.id === '3F').every(f => f.size.w === 16), '탑 길이');
  const one = gen('school', 1, { floors: 1 }).building;
  assert.deepEqual(one.floors.map(f => f.id), ['1F']);
  assert.deepEqual(one.cores, []);
});

test('실패하면 이유를 알려 주고, 시도 횟수를 넘지 않는다', () => {
  assert.match(gen('castle', 1).failures[0], /알 수 없는 건물 유형 "castle" \(가능: hospital, school\)/);
  assert.match(gen('hospital', 1, { floors: 0 }).failures[0], /--floors는 1~8 정수/);
  assert.match(gen('hospital', 1, { length: 5 }).failures[0], /--length는 12~40 정수/);
  const r = gen('hospital', 1, { minRooms: 40, tries: 5 });
  assert.equal(r.building, null);
  assert.equal(r.failures.length, 5);
  assert.ok(r.failures.every((f, i) => f.startsWith(`시도 ${i}: `)));
  assert.ok(r.failures.some(f => /방이 \d+개로 최소 40개보다 적다/.test(f)), r.failures.join('\n'));
});

test('도우미: splitRun·runsOf·cutRuns·chooseBounds', () => {
  const rng = new Rng(9, 'split');
  for (let len = 1; len <= 30; len++) {
    for (const [lo, hi] of [[2, 3], [3, 3], [2, 4], [4, 5], [3, 5]]) {
      const parts = splitRun(len, lo, hi, rng);
      assert.equal(parts.reduce((a, b) => a + b, 0), len);
      if (len >= lo) assert.ok(parts.every(p => p >= lo), `${len} ${lo}-${hi} ${parts}`);
    }
  }
  assert.deepEqual(runsOf(8, x => x !== 2 && x !== 3 && x !== 7), [[0, 2], [4, 7]]);
  assert.deepEqual(cutRuns([[0, 10], [12, 15]], [4, 13]), [[0, 4], [4, 10], [12, 13], [13, 15]]);
  for (let w = 10; w <= 30; w++) {
    const b = chooseBounds(w, [4, 9], () => true, new Rng(w, 'b'));
    assert.ok(b, `폭 ${w}`);
    const pts = [0, ...b, w];
    assert.ok(pts.slice(1).every((x, i) => x - pts[i] >= 4 && x - pts[i] <= 9), `폭 ${w}: ${pts}`);
  }
  assert.equal(chooseBounds(12, [4, 9], x => x < 3, new Rng(1, 'b')), null, '놓을 자리가 없으면 null');
});

test('초안 쓰기와 채택: 채택본은 덮어쓰지 않는다 (--force만)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archgen-'));
  try {
    const draft = path.join(tmp, 'generated', 'hospital-7');
    const res = writeDraft(draft, gen('hospital', 7).building);
    assert.deepEqual(res.errors, []);
    for (const p of ['building/building.original.json', 'data/scenario.json', 'maps/1F.txt', 'previews/building.svg']) assert.ok(fs.existsSync(path.join(draft, p)), p);
    assert.match(fs.readFileSync(path.join(draft, 'previews', 'building.svg'), 'utf8'), /#c8352a/, '평면도에 관문(빨강)');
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

test('구획 데이터 검사: 관문이 문이 아니면 오류', () => {
  const b = JSON.parse(JSON.stringify(gen('hospital', 4).building));
  b.floors[0].sections[0].gates = ['nowhere'];
  assert.match(loadBuilding(b).errors.join('\n'), /관문 nowhere가 이 층의 문 개구부가 아니다/);
});
