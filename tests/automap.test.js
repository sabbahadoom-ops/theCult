// 지도 표시: 오브젝트 종류(사람·물건), 화면에 보인 것(state.seen)·조사한 것(state.examined), 워프 패드
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadWorld, makeGame } = require('./helpers');

const world = loadWorld();
const HE = globalThis.HE;

test('오브젝트 지도 표시 종류: 대화하는 NPC는 사람, 아이템을 주면 물건, mapIcon이 있으면 그것', () => {
  assert.equal(HE.mapIconOf({ object: { model: 'nurse', approach: true }, do: [] }), 'npc');
  assert.equal(HE.mapIconOf({ object: { model: 'cabinet' }, do: [{ if: { not: { self: 'taken' } }, then: [{ give: 'key' }] }] }), 'item');
  assert.equal(HE.mapIconOf({ object: { model: 'bed' }, do: [{ text: '빈 침대' }] }), 'object');
  assert.equal(HE.mapIconOf({ object: { model: 'bed', mapIcon: 'npc' }, do: [] }), 'npc');
  assert.equal(HE.mapIconOf({ trigger: 'step', do: [] }), null);
  assert.equal(HE.mapIconOf({ at: [1, 1], object: { model: 'iv_pole', render: 'billboard', blocking: true } }), null, '조사 문구 없는 소품은 표시 안 함');
  // 412호: 간호사는 사람, 물건을 주는 캐비닛·사물함 등은 물건
  const icons = Object.entries(world.floors['3F'].def.events).map(([, ev]) => HE.mapIconOf(ev)).filter(Boolean);
  assert.ok(icons.includes('npc') && icons.includes('item'));
});

test('조사하면 examined에, 렌더러가 그린 오브젝트는 seen에 남고, 세이브에 같이 저장된다', async () => {
  const { game } = makeGame(world);
  assert.deepEqual(game.state.seen, {});
  await game.perform('right');      // 시작 칸에서 북쪽 침대를 본다
  await game.perform('examine');
  assert.equal(Object.keys(game.state.examined).length, 1);
  game.markSeen('4F', 'l');
  assert.equal(game.state.seen['4F:l'], 1);
  const saved = game.serialize();
  assert.equal(saved.seen['4F:l'], 1);
  // 예전 세이브(seen·examined 없음)도 읽는다
  delete saved.seen; delete saved.examined;
  game.setState(saved);
  assert.deepEqual(game.state.seen, {});
  assert.deepEqual(game.state.examined, {});
});

test('침식 오버레이의 워프 이벤트는 kind: warp, 닫힌 방의 문은 look: locked로 나간다', () => {
  const w = loadWorld(path.join('tests', 'fixtures', 'arch-corrupt', 'corrupt'));
  const evs = Object.values(w.floors).flatMap(fl => Object.entries(fl.def.events).filter(([id]) => id.startsWith('cx_')).map(([, ev]) => ev));
  assert.ok(evs.length > 0 && evs.every(ev => ev.kind === 'warp'));
  const closed = Object.values(w.floors).flatMap(fl => Object.entries(fl.def.doors).filter(([id]) => id.startsWith('closed_')).map(([, d]) => d));
  assert.ok(closed.length > 0 && closed.every(d => d.type === 'blocked' && d.look === 'locked'));
  // 워프 칸은 계단·엘리베이터 종류가 아니다 (지도 표시만 다르다)
  for (const fl of Object.values(w.floors)) for (const [id, cells] of Object.entries(fl.anchors)) if (id.startsWith('cx_')) for (const [x, y] of cells) assert.equal(fl.kind(x, y), null);
});
