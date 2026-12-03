// 병원 분위기 장식 (src/decor.js): 방 종류별 벽, 문 옆 번호판, 침대 머리맡 장치, 바닥 유도선 — 어디에 무엇을 붙이는지
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadWorld, makeGame } = require('./helpers');

const world = loadWorld();
const HE = globalThis.HE;
require(path.join(__dirname, '..', 'src', 'decor.js'));
const { game } = makeGame(world);
const plan = fid => HE.Decor.plan(world.floors[fid], game.rules);

test('벽 모양: 방의 look → 층의 look(복도) → 없으면 null (바이옴 기본 벽 — 4층의 낡은 타일)', () => {
  const look = (fid, x, y) => HE.Decor.lookAt(world.floors[fid], game.rules, x, y);
  assert.equal(look('3F', 2, 3), 'corridor');      // 서쪽 복도
  assert.equal(look('3F', 0, 2), 'ward');          // 301호
  assert.equal(look('3F', 8, 10), 'wet');          // 샤워실
  assert.equal(look('2F', 4, 6), 'surgery');       // 수술실
  assert.equal(look('1F', 3, 3), 'lobby');         // 로비
  assert.equal(look('4F', 2, 3), null);
  const looks = world.sc.biomes.hospital.looks;
  for (const fl of Object.values(world.floors)) for (const r of fl.def.rooms || []) if (r.look) assert.ok(looks[r.look], `${fl.id} ${r.name}`);
});

test('번호판: 복도·로비에서 본 방 문 옆 벽에만, 호실이 있으면 번호, 없으면 이름', () => {
  const plates = plan('3F').faces.filter(f => f.kind === 'plate');
  const p302 = plates.find(f => f.no === '302');
  assert.deepEqual([p302.x, p302.y, p302.d, p302.side], [4, 2, 'N', 'left']);   // 문(3,2 북쪽)의 오른쪽 벽, 문 쪽 끝
  assert.ok(plates.some(f => f.name === '간호사실' && !f.no));
  // 방 안에서 나가는 문에는 붙이지 않는다 (305호 안에서 동쪽 병동 쪽 문)
  for (const f of plates) {
    const here = game.rules.roomAt('3F', f.x, f.y);
    assert.ok(!here || here.look === 'corridor' || here.look === 'lobby', `${f.name} @${f.x},${f.y}`);
  }
  // 트인 곳(로비·대기실·정문 현관)에는 번호판이 없다
  assert.ok(!plan('1F').faces.some(f => f.kind === 'plate' && ['로비', '대기실', '정문 현관', '접수처'].includes(f.name)));
  // 한 면에 하나, 벽 그림 이벤트(소화전함 등)가 붙은 면은 비운다
  const keys = plan('3F').faces.map(f => f.key);
  assert.equal(new Set(keys).size, keys.length);
  const fl = world.floors['3F'], s = fl.anchors.s[0];   // 소화전함 (남쪽을 보고 북쪽 벽에)
  assert.ok(!keys.includes((s[1] * fl.w + s[0]) * 4 + HE.dirIndex('N')));
});

test('침대 머리맡 장치: 놓인 방향의 반대쪽 벽 (orient N인 2층 회복실 침대는 남쪽 벽, 방향 없는 검사실 침대는 북쪽 벽)', () => {
  const head = fid => plan(fid).faces.filter(f => f.kind === 'headwall').map(f => `${f.x},${f.y}${f.d}`);
  assert.deepEqual(head('2F').sort(), ['11,2N', '11,9S']);
  assert.ok(head('3F').includes('0,2N'));
});

test('바닥 유도선: 꺾임이 적은 길로 목적지 방 문턱까지, 계단·엘리베이터 칸과 목적지 방 안은 칠하지 않는다', () => {
  const fl = world.floors['2F'];
  const cells = HE.Decor.guidePath(fl, game.rules, 'E', [3, 7]);
  assert.deepEqual(cells[0], [5, 4]);
  assert.deepEqual(cells[cells.length - 1], [3, 7]);
  const g = plan('2F').guides;
  assert.ok(!g.has(4 * fl.w + 5), '엘리베이터 칸');
  assert.ok(!g.has(7 * fl.w + 3), '수술실 안');
  const door = g.get(7 * fl.w + 2);            // 수술실 문 앞 칸: 북쪽에서 와서 동쪽 문으로
  assert.deepEqual(door.find(s => s.color[1] === 0x9a).dirs.sort(), ['E', 'N']);
  // 같은 복도를 지나는 줄은 간격을 두고 나란히 (줄마다 o가 다르다)
  const corridor = g.get(2 * fl.w + 3);
  assert.equal(new Set(corridor.map(s => s.o)).size, corridor.length);
  assert.equal(plan('4F').guides.size, 0);     // 폐쇄 병동에는 유도선이 없다
});
