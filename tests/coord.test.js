// 좌표 배치(이벤트 at, 문 edge, 엘리베이터 kind, 좌표 순간이동) 테스트.
// tests/fixtures/coord-building: 층마다 크기가 다른 3개 층, 1층에 이벤트 66개(글자 한도 51개를 넘음),
// 한 층에 엘리베이터 2대, 예전 글자 방식(a, E, 문 1)을 섞었다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWorld, readScenario, MockUI } = require('./helpers');

const DIR = 'tests/fixtures/coord-building';
const world = loadWorld(DIR);
const HE = globalThis.HE;

function newGame(seed = 1) {
  const ui = new MockUI();
  const game = new HE.Game(world, ui, { animate: false, saveStore: HE.makeSaveStore('coord-' + Math.random()) });
  game.newGame(seed);
  return { game, ui };
}

function place(game, floor, x, y, dir) {
  const st = game.state;
  st.floor = floor; st.x = x; st.y = y; st.dir = dir;
}

// 시나리오 하나를 고쳐서 층을 다시 만든다 (잘못된 데이터 검사용)
function buildWith(edit) {
  const { sc, maps } = readScenario(DIR);
  edit(sc);
  return HE.buildWorld(sc, maps);
}

test('층마다 크기가 다르다', () => {
  assert.deepEqual(['1F', '2F', 'B1'].map(f => [world.floors[f].w, world.floors[f].h]), [[14, 10], [8, 6], [5, 4]]);
});

test('이벤트 66개: 글자 한도(51개)를 넘어도 이름과 좌표로 놓인다', () => {
  const fl = world.floors['1F'];
  const ids = Object.keys(fl.def.events);
  assert.ok(ids.length > 51, `이벤트 ${ids.length}개`);
  for (const id of ids) assert.ok(fl.anchors[id], `${id} 위치`);
  for (let i = 0; i < 60; i++) {
    const id = `memo_${String(i).padStart(2, '0')}`;
    assert.equal(fl.letter(i % 10, Math.floor(i / 10)), id);
    assert.equal(fl.cell(i % 10, Math.floor(i / 10)), '.', '좌표 이벤트 칸의 맵 문자는 그대로 .');
  }
  assert.equal(fl.letter(2, 8), 'a', '예전 글자 이벤트도 함께');
  assert.equal(fl.letter(3, 8), null);
});

test('좌표 이벤트를 조사하면 실행되고, 막는 오브젝트·자기 상태도 이름으로 동작한다', async () => {
  const { game, ui } = newGame();
  place(game, '1F', 3, 1, 'N');
  await game.perform('examine');
  assert.equal(ui.lines.at(-1), '벽에 붙은 메모 03.');
  place(game, '1F', 2, 8, 'W');      // key_box (1,8) 앞, 서 있는 칸은 글자 이벤트 a
  await game.perform('fwd');
  assert.deepEqual([game.state.x, game.state.y], [2, 8], 'key_box는 막는 오브젝트');
  await game.perform('examine');
  assert.equal(game.rules.count('vault_key'), 1);
  assert.ok(game.rules.hasSelf('1F', 'key_box', 'opened'));
  assert.equal(game.rules.objectState('1F', 'key_box'), 'open');
  await game.perform('examine');
  assert.equal(ui.lines.at(-1), '비어 있다.');
  place(game, '1F', 2, 7, 'S');
  await game.perform('examine');
  assert.equal(ui.lines.at(-1), '예전 방식 글자 이벤트.');
});

test('edge로 놓은 문: 양쪽에서 같은 문 id, 잠긴 문은 열쇠로 한 번 열면 계속 열림', async () => {
  const fl = world.floors['1F'];
  assert.equal(fl.edge(9, 1, 'E'), 'vault_door');
  assert.equal(fl.edge(10, 1, 'W'), 'vault_door');
  assert.equal(fl.edge(9, 4, 'E'), 'lobby_shutter');
  assert.equal(fl.edge(9, 5, 'E'), 'lobby_shutter', '문 하나가 경계 두 개');
  assert.equal(fl.edge(9, 6, 'E'), '#');

  const { game, ui } = newGame();
  const st = game.state;
  place(game, '1F', 9, 1, 'E');
  await game.perform('fwd');
  assert.equal(st.x, 9);
  assert.equal(ui.lines.at(-1), '금고실 문이 잠겨 있다.');
  game.rules.give('vault_key');
  await game.perform('fwd');                 // 열기
  assert.equal(ui.lines.at(-1), '열쇠로 금고실 문을 열었다.');
  assert.ok(st.doors['1F:vault_door']);
  await game.perform('fwd');
  assert.equal(st.x, 10);
  assert.equal(game.doorSign(), null);
  place(game, '1F', 9, 1, 'E');
  assert.equal(game.doorSign().name, '금고실', '좌표 문 앞에서도 문패');
});

test('edge로 놓은 셔터는 조건이 맞으면 열린다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  place(game, '1F', 9, 5, 'E');
  await game.perform('fwd');
  assert.equal(st.x, 9);
  assert.equal(ui.lines.at(-1), '복도 셔터가 내려와 있다.');
  game.rules.setFlag('power_on');
  await game.perform('fwd');
  assert.equal(st.x, 10);
});

test('계단·엘리베이터 종류: kind, scene, 예전 글자', () => {
  const f1 = world.floors['1F'], b1 = world.floors['B1'];
  assert.equal(f1.kind(11, 6), 'elevator');
  assert.equal(f1.kind(11, 8), 'elevator');
  assert.equal(f1.kind(5, 9), 'stairs', 'scene.type stairs');
  assert.equal(b1.kind(1, 1), 'stairs', 'kind stairs (장면 없음)');
  assert.equal(b1.kind(2, 3), 'elevator', '예전 글자 E');
  assert.equal(f1.kind(0, 0), null);
  assert.deepEqual(f1.kindInfo(11, 6), { kind: 'elevator', name: '주 엘리베이터', mark: 'E1' });
  assert.deepEqual(f1.kindInfo(5, 9), { kind: 'stairs', name: '중앙 계단', mark: 'S' });
  assert.deepEqual(b1.kindInfo(2, 3), { kind: 'elevator', name: '엘리베이터', mark: 'E' });
});

test('문패: 좌표 엘리베이터는 label', () => {
  const { game } = newGame();
  place(game, '1F', 10, 6, 'E');
  assert.equal(game.doorSign().name, '주 엘리베이터');
  place(game, '1F', 10, 8, 'E');
  assert.equal(game.doorSign().name, '화물 엘리베이터');
});

test('한 층의 엘리베이터 두 대가 각자 다른 칸·방향으로 도착한다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  game.rules.setFlag('power_on');
  place(game, '1F', 10, 6, 'E');
  ui.want.push('2F');
  await game.perform('fwd');                 // 주 엘리베이터 → 2F
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['2F', 0, 0, 'E']);
  assert.equal(game.scene, null);

  place(game, '1F', 10, 8, 'E');
  ui.want.push('B1');
  await game.perform('fwd');                 // 화물 엘리베이터 → B1 (예전 방식 "B1": E 칸에 북쪽을 보고)
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['B1', 2, 3, 'N']);

  ui.want.push('1F');
  place(game, 'B1', 2, 2, 'S');              // 문 밖에서 다시 들어간다
  await game.perform('fwd');
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['1F', 11, 8, 'W'], '화물 엘리베이터 칸으로 서쪽을 보고');
});

test('좌표 순간이동: [x,y]와 이벤트 이름 둘 다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  place(game, '1F', 5, 8, 'S');
  ui.want.push('지하로');
  await game.perform('fwd');
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['B1', 1, 1, 'E'], 'at [1,1]');
  place(game, 'B1', 1, 2, 'N');
  await game.perform('fwd');                 // stairs_up → 1F의 stairs_down
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['1F', 5, 9, 'N'], "at 'stairs_down'");
  await assert.rejects(() => game.teleport('1F', [11, 5], 'N'), /칸이 없다/, '진입 불가 칸');
  await assert.rejects(() => game.teleport('1F', 'nowhere', 'N'), /칸이 없다/);
});

test('세이브 후 불러와도 이름으로 된 상태 키가 그대로다', async () => {
  const { game } = newGame();
  place(game, '1F', 2, 8, 'W');
  await game.perform('examine');
  game.state.doors['1F:vault_door'] = true;
  await game.save();
  const snap = JSON.stringify(game.state);
  game.newGame(3);
  assert.ok(game.loadSaved());
  assert.equal(JSON.stringify(game.state), snap);
  assert.ok(game.rules.hasSelf('1F', 'key_box', 'opened'));
  assert.ok(game.rules.doorUnlocked('1F', 'vault_door'));
});

test('처음부터 엔딩까지: 열쇠 → 금고실 문 → 전원 → 셔터 → 엘리베이터 → 2층 출구', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  const go = async (...acts) => { for (const a of acts) await game.perform(a); };
  await go('fwd', 'right', 'examine');       // (0,8) 동쪽 → key_box
  assert.equal(game.rules.count('vault_key'), 1);
  place(game, '1F', 9, 1, 'E');
  await go('fwd', 'fwd', 'fwd');              // 열고 들어가서 (11,1)
  assert.deepEqual([st.x, st.y], [11, 1]);
  await go('examine');                        // power_lever (12,1)
  assert.ok(game.rules.hasFlag('power_on'));
  place(game, '1F', 9, 4, 'E');
  await go('fwd', 'right', 'fwd', 'fwd', 'left');   // 셔터 → (10,4) → (10,6), 동쪽을 본다
  ui.want.push('2F');
  await go('fwd');
  assert.deepEqual([st.floor, st.x, st.y], ['2F', 0, 0]);
  place(game, '2F', 7, 4, 'S');
  await go('fwd');
  assert.deepEqual(ui.endings, ['escape']);
});

test('잘못 놓은 좌표는 층을 만들 때 오류', () => {
  const bad = (edit, re) => assert.throws(() => buildWith(edit), re);
  bad(sc => { sc.floors['1F'].events.memo_00.at = [11, 5]; }, /'\.'이 아니다/);
  bad(sc => { sc.floors['1F'].events.memo_00.at = [40, 1]; }, /맵 밖/);
  bad(sc => { sc.floors['1F'].events.memo_00.at = [1, 0]; }, /\(1,0\)에 이미 memo_00/);
  bad(sc => { sc.floors['1F'].events.a.at = [3, 8]; }, /맵 글자와 at/);
  bad(sc => { sc.floors['1F'].doors.vault_door.edge = [9, 2, 'E']; }, /'D'가 아니다/);
  bad(sc => { sc.floors['1F'].doors.Z = { edge: [9, 1, 'E'], type: 'blocked' }; }, /두 글자 이상/);
  bad(sc => { sc.floors['1F'].doors.vault_door.edge = [9, 1, 'Q']; }, /방향/);
});
