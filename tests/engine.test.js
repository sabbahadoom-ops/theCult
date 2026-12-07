// node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWorld, makeGame } = require('./helpers');

const world = loadWorld();
const HE = globalThis.HE;

const newGame = seed => makeGame(world, seed);

test('맵 크기와 이벤트 위치를 읽는다', () => {
  for (const fl of Object.values(world.floors)) {
    assert.equal(fl.w, 12);
    assert.equal(fl.h, 12);
    for (const L of Object.keys(fl.def.events)) assert.ok(fl.anchors[L], `${fl.id} ${L} 위치`);
  }
  assert.deepEqual(world.floors['1F'].anchors.r, [[5, 10], [6, 10]]);
});

test('맞닿은 두 칸은 같은 경계를 본다', () => {
  for (const fl of Object.values(world.floors)) {
    for (let y = 0; y < fl.h; y++) {
      for (let x = 0; x < fl.w; x++) {
        if (x + 1 < fl.w) assert.equal(fl.edge(x, y, 'E'), fl.edge(x + 1, y, 'W'));
        if (y + 1 < fl.h) assert.equal(fl.edge(x, y, 'S'), fl.edge(x, y + 1, 'N'));
      }
    }
    // 외곽은 전부 통과 불가 (벽 또는 바깥에 면한 유리)
    const outer = ch => assert.ok(ch === '#' || ch === 'G', `외곽 경계 ${ch}`);
    for (let x = 0; x < fl.w; x++) { outer(fl.edge(x, 0, 'N')); outer(fl.edge(x, fl.h - 1, 'S')); }
    for (let y = 0; y < fl.h; y++) { outer(fl.edge(0, y, 'W')); outer(fl.edge(fl.w - 1, y, 'E')); }
  }
});

test('시작 위치: 침대를 마주 보고 깨어나고, 조사하면 머리핀을 한 번만 준다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['4F', 11, 8, 'N']);
  assert.equal(game.frontInfo(), 'object', '처음 화면에 침대 조사 힌트');
  await game.perform('examine');
  assert.equal(game.rules.count('hairpin'), 1);
  await game.perform('examine');
  assert.equal(game.rules.count('hairpin'), 1);
  assert.equal(ui.lines.at(-1), '땀에 젖은 시트뿐이다.');
});

test('잠긴 문: 아이템이 없으면 막히고, 있으면 한 번 열린 뒤 계속 열려 있다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.x = 10; st.y = 8; st.dir = 'W';
  await game.perform('fwd');
  assert.equal(st.x, 10);
  assert.equal(ui.lines.at(-2), '문이 밖에서 잠겨 있다. 작은 열쇠 구멍이 보인다.');
  assert.match(ui.lines.at(-1), /가늘고 단단한 것만/);
  await game.perform('examine');   // 다시 부딪히면(조사해도) 침대 쪽으로 이끈다
  assert.match(ui.lines.at(-1), /침대를 돌아본다/);
  game.rules.give('hairpin');
  await game.perform('fwd'); // 열기
  assert.equal(st.x, 10);
  assert.equal(ui.lines.at(-1), '머리핀으로 자물쇠를 땄다.');
  assert.ok(st.doors['4F:1']);
  await game.perform('fwd');
  assert.equal(st.x, 9);
  await game.perform('back');
  assert.equal(st.x, 10);
});

test('막는 오브젝트와 진입 불가 칸으로는 들어갈 수 없다', async () => {
  const { game } = newGame();
  const st = game.state;
  st.dir = 'N';
  await game.perform('fwd'); // 침대 (11,7)
  assert.deepEqual([st.x, st.y], [11, 8]);
  assert.equal(game.rules.checkMove('N').reason, 'object');
});

test('일방통행 셔터는 지정 방향으로만 지나간다', () => {
  const { game } = newGame();
  const st = game.state;
  st.floor = '2F'; st.x = 8; st.y = 2;
  const w = game.rules.checkMove('W');
  assert.ok(w.ok);
  assert.match(w.passText, /셔터/);
  st.x = 7;
  const e = game.rules.checkMove('E');
  assert.equal(e.ok, false);
  assert.equal(e.text, '셔터가 내려와 있다. 이쪽에서는 들어 올릴 수 없다.');
});

test('전원 문(+공양 또는 돌파)·정전 구역·인카운트 구역은 power_on 플래그를 따른다', () => {
  const { game } = newGame();
  const R = game.rules;
  const st = game.state;
  st.floor = '2F'; st.x = 3; st.y = 7;
  assert.equal(R.checkMove('W').ok, false);
  assert.ok(R.isDark('2F', 2, 7));
  assert.equal(R.zonesAt('2F', 2, 7).filter(z => z.type === 'encounter').length, 2);
  R.setFlag('power_on');
  const locked = R.checkMove('W');
  assert.equal(locked.ok, false, '전원이 들어와도 공양 전에는 안 열린다');
  assert.match(locked.text, /새 그림자/);
  assert.ok(locked.bump, '전원이 들어오면 억지로 열어 볼 수 있다 (돌파)');
  R.setFlag('onmoraki_mourned');
  assert.ok(R.checkMove('W').ok);
  R.clearFlag('onmoraki_mourned');
  R.setFlag('surgery_forced');
  assert.ok(R.checkMove('W').ok, '돌파해도 열린다');
  assert.equal(R.isDark('2F', 2, 7), false);
  assert.equal(R.zonesAt('2F', 2, 7).filter(z => z.type === 'encounter').length, 1);
});

test('맵 범위 플래그는 층 이름이 붙은 키로 저장된다', () => {
  const { game } = newGame();
  game.rules.setFlag('warned_leak', '2F');
  assert.ok(game.state.flags['2F/warned_leak']);
  assert.ok(game.rules.hasFlag('warned_leak'));
  game.rules.setFlag('power_on', '2F');
  assert.ok(game.state.flags.power_on);
});

test('데미지 바닥: 첫 문구는 한 번만, 피해는 매번', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.floor = '2F'; st.x = 7; st.y = 9; st.dir = 'W'; st.encCooldown = 99;
  const hp = st.hp;
  await game.perform('fwd'); // (6,9)
  assert.equal(st.hp, hp - 3);
  assert.equal(ui.lines.filter(l => l.includes('약품')).length, 1);
  await game.perform('fwd'); // (5,9)
  assert.equal(st.hp, hp - 6);
  assert.equal(ui.lines.filter(l => l.includes('약품')).length, 1);
});

test('계단: 걸어 들어가면 선택지, 순간이동으로 도착하면 step 이벤트가 발동하지 않는다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.x = 1; st.y = 5; st.dir = 'W';
  ui.want.push('3층으로');
  await game.perform('fwd');
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['3F', 0, 5, 'E']);
  assert.equal(ui.lines.filter(l => l.startsWith('? 비상계단')).length, 1);
  // 3F 계단 칸에서 조사하면 계단을 다시 이용한다
  await game.perform('examine');
  assert.equal(ui.lines.filter(l => l.startsWith('? 비상계단 A')).length, 2);
  assert.equal(st.floor, '3F');
});

test('엘리베이터: 전원과 카드키가 있어야 층 선택, 도착하면 북쪽을 본다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.floor = '3F'; st.x = 5; st.y = 3; st.dir = 'S';
  await game.perform('fwd');
  assert.equal(ui.lines.at(-1), '엘리베이터는 전원이 끊겨 있다. 버튼을 눌러도 반응이 없다.');
  game.rules.setFlag('power_on');
  game.rules.give('card_lv2');
  await game.perform('back');
  ui.want.push('1F');
  await game.perform('fwd');
  assert.deepEqual([st.floor, st.x, st.y, st.dir], ['1F', 5, 4, 'N']);
});

test('세이브 후 불러오면 위치·플래그·소지품·자기 상태가 그대로다', async () => {
  const { game } = newGame();
  await game.perform('examine');
  game.rules.setFlag('power_on');
  await game.save();
  const snap = JSON.stringify(game.state);
  game.newGame(5);
  assert.equal(game.rules.count('hairpin'), 0);
  assert.ok(game.loadSaved());
  assert.equal(game.rules.count('hairpin'), 1);
  assert.ok(game.rules.hasFlag('power_on'));
  assert.ok(game.rules.hasSelf('4F', 'a', 'found'));
  assert.equal(JSON.stringify(game.state), snap);
});

test('조사: 닫힌 특수 문 앞에서는 문 문구, 아무것도 없으면 토스트', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.x = 9; st.y = 5; st.dir = 'N'; // 방화 셔터 3
  await game.perform('examine');
  assert.equal(ui.lines.at(-1), '방화 셔터가 내려와 있다. 꿈쩍도 하지 않는다.');
  st.x = 9; st.y = 7; st.dir = 'W';
  await game.perform('examine');
  assert.equal(ui.toasts.at(-1), '특별한 것은 없다.');
});

test('조사 이벤트 자기 상태와 setObjectState(hidden): 간호사가 동행하면 칸이 비어 통행 가능', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.floor = '3F'; st.x = 1; st.y = 8; st.dir = 'W';
  ui.want.push('같이 나가자');
  await game.perform('examine');
  assert.ok(game.rules.hasItem('nurse_key'));
  assert.ok(game.rules.hasFlag('nurse_joined'));
  assert.equal(game.rules.objectState('3F', 'f'), 'hidden');
  assert.ok(game.rules.checkMove('W').ok);
});

test('전투: 승리하면 경험치, 레벨업 시 능력치 상승', async () => {
  const { game } = newGame(3);
  const st = game.state;
  const r = await game.battle(['guard'], false);
  assert.equal(r, 'win');
  assert.equal(st.exp, 10);
  assert.equal(st.lv, 2);
  // 전투가 끝나면 능력치 2점을 고른다 (MockUI는 첫 선택지 = 힘)
  assert.equal(st.statPoints, 0);
  assert.equal(st.stats.str, 1 + HE.PLAYER.pointsPerLv);
  assert.equal(st.atk, HE.PLAYER.baseAtk + HE.PLAYER.atkPerLv + HE.PLAYER.pointsPerLv);
});

test('전투: 쓰러질 때 아드레날린이 있으면 자동으로 일어난다', async () => {
  const { game, ui } = newGame(4);
  const st = game.state;
  st.hp = 1;
  game.rules.give('adrenaline');
  ui.battleCommand = async () => ({ type: 'defend' });
  let turns = 0;
  const orig = ui.battleLog.bind(ui);
  ui.battleLog = async t => { if (t.includes('아드레날린')) turns++; return orig(t); };
  // 방어만 하다가 결국 쓰러지지만, 그 전에 한 번 부활해야 한다
  const r = await game.battle(['baphomet'], true);
  assert.equal(r, 'lose');
  assert.equal(turns, 1);
  assert.equal(game.rules.count('adrenaline'), 0);
});

test('조사(josa) 도우미', () => {
  assert.equal(HE.josa('갓파', '이/가'), '갓파가');
  assert.equal(HE.josa('조직 경비원', '이/가'), '조직 경비원이');
  assert.equal(HE.josa('보안 카드키 Lv1', '을/를'), '보안 카드키 Lv1을');
  assert.equal(HE.josa('피험체 07 (갓파)', '을/를'), '피험체 07 (갓파)를');
});

test('유리(G)는 통과할 수 없고, 맵 밖에 면한 1층 정문 유리는 맵 데이터에 있다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.floor = '1F'; st.x = 5; st.y = 11; st.dir = 'S';
  assert.equal(game.rules.floor.edge(5, 11, 'S'), 'G');
  assert.equal(game.rules.checkMove('S').reason, 'glass');
  await game.perform('fwd');
  assert.deepEqual([st.x, st.y], [5, 11]);
  assert.equal(ui.toasts.at(-1), '두꺼운 유리에 막혔다.');
});

test('앞면이 정해진 오브젝트는 앞쪽에서만 조사된다', async () => {
  const { game, ui } = newGame();
  const R = game.rules;
  const st = game.state;
  st.floor = '3F';
  // 자판기(7,0)는 남쪽을 향한다: 서쪽(6,0)에서 동쪽을 보면 옆면
  assert.deepEqual(R.examineSpots('3F', 7, 0), [[7, 1, 'N']]);
  st.x = 6; st.y = 0; st.dir = 'E';
  assert.equal(game.frontInfo(), null, '옆면에서는 힌트도 없다');
  const before = ui.lines.length;
  await game.perform('examine');
  assert.equal(ui.lines.length, before, '옆면에서 조사하면 아무 문구 없이 반응하지 않는다');
  st.x = 7; st.y = 1; st.dir = 'N';
  assert.equal(game.frontInfo(), 'object');
  await game.perform('examine');
  assert.match(ui.lines.at(-1), /자판기/);
});

test('벽 그림은 그 칸에 들어가 붙은 벽을 마주 봐야 조사된다 (이웃 칸에서는 안 된다)', async () => {
  const { game, ui } = newGame();
  const R = game.rules;
  const st = game.state;
  st.floor = '2F';
  // 발전기 제어반(0,3)은 동쪽을 향한다 = 서쪽 벽에 붙어 있다
  assert.deepEqual(R.examineSpots('2F', 0, 3), [[0, 3, 'W']]);
  st.x = 1; st.y = 3; st.dir = 'W';
  assert.equal(game.frontInfo(), null, '한 칸 앞에서는 힌트가 없다');
  await game.perform('examine');
  assert.equal(R.hasFlag('power_on'), false, '한 칸 앞에서는 조사되지 않는다');
  st.x = 0; st.y = 3; st.dir = 'N';
  assert.equal(game.frontInfo(), null, '같은 칸이라도 다른 벽을 보면 안 된다');
  st.dir = 'W';
  assert.equal(game.frontInfo(), 'object');
  ui.want.push('올린다');
  await game.perform('examine');
  assert.ok(R.hasFlag('power_on'));
});

test('계단 이벤트가 도는 동안 계단 장면을 보여 주고, 끝나면 지운다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.floor = '2F'; st.x = 10; st.y = 5; st.dir = 'E';
  let seen = null;
  ui.choose = async (prompt, options, o) => { seen = game.scene && { ...game.scene }; return o.cancel; };
  await game.perform('fwd');
  assert.deepEqual(seen, { type: 'stairs', floor: '2F', label: '비상계단 B', up: 'open', down: 'shutter' });
  assert.equal(game.scene, null);
  // 셔터를 열면 아래 계단 상태가 바뀐다
  game.rules.setFlag('shutter_1f_open');
  await game.perform('examine');
  assert.equal(seen.down, 'open');
});

test('엘리베이터 층 선택 중에는 엘리베이터 장면', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.floor = '3F'; st.x = 5; st.y = 3; st.dir = 'S';
  game.rules.setFlag('power_on');
  game.rules.give('card_lv2');
  let seen = null;
  ui.choose = async (prompt, options, o) => { seen = game.scene && game.scene.type; return o.cancel; };
  await game.perform('fwd');
  assert.equal(seen, 'elevator');
  assert.equal(game.scene, null);
});

test('문 경계 키는 양쪽 칸에서 같다', () => {
  const { game } = newGame();
  assert.equal(game.doorKey('4F', 3, 5, 'E'), game.doorKey('4F', 4, 5, 'W'));
  assert.equal(game.doorKey('4F', 3, 5, 'S'), game.doorKey('4F', 3, 6, 'N'));
  assert.notEqual(game.doorKey('4F', 3, 5, 'E'), game.doorKey('4F', 3, 5, 'S'));
});

// ------------------------------------------------------------ 코드 리뷰에서 나온 버그
test('세이브 지점은 회복한 뒤에 저장한다 (불러와도 HP가 가득)', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.floor = '3F'; st.x = 5; st.y = 5; st.dir = 'N'; st.hp = 10;   // 간호사실 단말기(5,5)는 북쪽 벽 — 그 칸에서 벽을 본다
  ui.want.push('기록한다');
  await game.perform('examine');
  st.hp = 3;
  assert.ok(game.loadSaved());
  assert.equal(game.state.hp, game.state.maxHp);
});

test('메모리 세이브: 불러온 뒤 상태를 바꿔도 저장본은 그대로', async () => {
  const store = HE.makeSaveStore('mem-only-' + Math.random());
  const { game } = makeGame(world, 1, { saveStore: store });
  await game.save();
  assert.ok(game.loadSaved());
  game.state.hp = 1;
  game.rules.give('card_lv2');
  const again = store.read();
  assert.equal(again.hp, HE.PLAYER.baseHp);
  assert.equal(again.items.card_lv2, undefined);
});

test('오브젝트 정의가 없는 조사 이벤트도 오류 없이 실행된다', async () => {
  const sc = JSON.parse(JSON.stringify(world.sc));
  sc.floors['4F'].events.c = { trigger: 'examine', do: [{ text: '책상 위에 무언가 적혀 있다.' }] };
  const { readScenario } = require('./helpers');
  const w2 = HE.buildWorld(sc, readScenario().maps);
  const { game, ui } = makeGame(w2);
  const st = game.state;
  st.x = 4; st.y = 7; st.dir = 'E';
  await game.perform('examine');
  assert.equal(ui.lines.at(-1), '책상 위에 무언가 적혀 있다.');
});

test('랜덤 인카운트를 끄면 인카운트 구역에서도 전투가 없다', async () => {
  const { game, ui } = newGame(9);
  game.encounterRate = 0;
  const st = game.state;
  st.floor = '2F'; st.x = 2; st.y = 4; st.dir = 'S';
  for (let i = 0; i < 40; i++) await game.perform(i % 2 ? 'back' : 'fwd');
  assert.equal(ui.battles.length, 0);
});

// ------------------------------------------------------------ 단서 기록·새 명령
test('journal / take / clearFlag 명령', async () => {
  const { game } = newGame();
  const R = game.rules;
  await HE.runScript(game, [
    { give: 'bandage', count: 3 }, { take: 'bandage' },
    { setFlag: 'power_on' }, { clearFlag: 'power_on' },
    { journal: { id: 'x', title: '제목', text: '처음' } },
    { journal: { id: 'x', title: '제목', text: '고친 내용' } },
  ], { floor: '4F', letter: 'a' });
  assert.equal(R.count('bandage'), 2);
  assert.equal(R.hasFlag('power_on'), false);
  assert.deepEqual(game.state.journal, [{ id: 'x', title: '제목', text: '고친 내용', floor: '4F', topic: null, unread: true }]);
});

test('flashback 명령: 회상 장면을 켜고 대사마다 한 단계씩 넘기고, 끄면 원래 장면으로', async () => {
  require('../src/scenes.js');   // 회상 속 대사의 효과음 (HE.Scenes.beatSfx)
  const { game, ui } = newGame();
  const seen = [], sfx = [];
  const say = ui.say.bind(ui);
  ui.say = async (text, o) => { seen.push({ text, o: o || {}, scene: game.scene && Object.assign({}, game.scene) }); return say(text); };
  game.sfx = n => sfx.push(n);
  const stairs = { type: 'stairs', label: '계단' };
  game.scene = stairs;
  await HE.runScript(game, [
    { text: '앞' }, { flashback: 'procedure' }, { text: '하나' }, { text: '둘' }, { flashback: false }, { text: '뒤' },
  ], { floor: '4F', letter: 'a' });
  assert.deepEqual(seen.map(s => s.scene && [s.scene.type, s.scene.beat]), [['stairs', undefined], ['flashback', 1], ['flashback', 2], ['stairs', undefined]]);
  assert.deepEqual(seen.map(s => s.o.head || null), [null, '기억', '기억', null], '회상 속 대사는 기억으로');
  assert.ok(seen[1].o.memory && !seen[3].o.memory);
  assert.equal(game.scene, stairs, '끄면 계단 장면으로 돌아온다');
  assert.deepEqual(sfx, ['flashback', 'monitor', 'monitor', 'flashback_end'], '수술실 회상은 줄마다 심전도 비프');
  // 이상 반응: 시나리오의 alarm·white 줄이 장면에 옮겨지고, 경보 줄부터 심전도가 멎는다
  const fbDef = world.sc.flashbacks.anomaly;
  await HE.runScript(game, [{ flashback: 'anomaly' }], { floor: '4F', letter: 'a' });
  assert.deepEqual([game.scene.alarm, game.scene.white], [fbDef.alarm, fbDef.white]);
  const beeps = [1, fbDef.alarm - 1, fbDef.alarm].map(beat => HE.Scenes.beatSfx(Object.assign({}, game.scene, { beat })));
  assert.deepEqual(beeps, ['monitor', 'monitor', null]);
  // 회상 속 선택지(플레이어의 개입)도 머리 "기억"·흐린 글씨
  const choose = ui.choose.bind(ui); let chosenWith = null;
  ui.choose = (p, opts, o) => { chosenWith = o; return choose(p, opts, o); };
  await HE.runScript(game, [{ choice: { prompt: '손끝', options: [{ label: '움직인다', do: [{ text: '움직인다' }] }] } }], { floor: '4F', letter: 'a' });
  assert.deepEqual([chosenWith.head, chosenWith.memory], ['기억', true]);
  ui.choose = choose;
  await HE.runScript(game, [{ flashback: false }], { floor: '4F', letter: 'a' });
  // 끄지 않고 이벤트가 끝나도 (도주·엔딩) 회상이 남지 않는다
  const evs = world.floors['4F'].def.events;
  evs.__fb = { trigger: 'examine', do: [{ flashback: 'gurney' }, { text: '기억' }] };
  try {
    game.scene = null;
    await game.runEvent('4F', '__fb');
    assert.equal(game.scene, null);
  } finally { delete evs.__fb; }
});

test('회상 컷씬 전환: 들고 날 때와 그림이 바뀌는 줄에서만 화면 전체가 꺼졌다 켜지고, 바뀐 줄은 꺼진 동안 미리 뜬다', async () => {
  require('../src/scenes.js');
  const { game, ui } = newGame();
  const veils = [], said = [];
  ui.veil = on => veils.push(on ? '꺼짐' : '켜짐');
  const say = ui.say.bind(ui);
  ui.say = async (text, o) => { said.push([text, veils.length, game.scene.beat, !!game.scene.cut]); return say(text); };
  const pics = [{ p: 1 }, { p: 2 }, { p: 3 }];
  const A = HE.Art;
  HE.Art = { flashback: (shot, beat) => [pics[0], pics[1], pics[1], pics[2]][Math.max(0, Math.min(3, (beat || 1) - 1))] };   // 컷 1, 2, 2, 3
  try {
    await HE.runScript(game, [{ flashback: 'gurney' }, { text: '1' }, { text: '2' }, { text: '3' }, { text: '4' }, { flashback: false }], { floor: '4F', letter: 'a' });
  } finally { HE.Art = A; }
  assert.deepEqual(veils, ['꺼짐', '켜짐', '꺼짐', '켜짐', '꺼짐', '켜짐', '꺼짐', '켜짐'], '들 때, 컷 2, 컷 3, 날 때');
  assert.deepEqual(said, [['1', 2, 1, false], ['2', 3, 2, true], ['3', 4, 3, false], ['4', 5, 4, true]]);
  assert.equal(game.scene, null);
});

test('프롤로그: 입력 없이 저절로 흘러가고(시네마 모드·자동 넘김), 기억이 아니며, 끝나면 모두 되돌린다', async () => {
  require('../src/scenes.js');
  const { game, ui } = newGame();
  const cinema = [], veils = [], said = [];
  ui.cinema = on => cinema.push(on);
  ui.veil = (on, ms) => veils.push([on, ms]);
  const sfx = [], hush = [];
  game.sfx = n => sfx.push(n);
  game.audio = { hush: on => hush.push(on) };
  const say = ui.say.bind(ui);
  ui.say = async (text, o) => { said.push({ text, o: o || {}, busy: game.busy, beat: game.scene.beat, cut: game.scene.cut }); return say(text); };
  const A = HE.Art;
  HE.Art = null;   // 그림을 받기 전: 컷은 시나리오 cuts로 묶인다
  try { await game.prologue(); } finally { HE.Art = A; }
  const def = world.sc.flashbacks.prologue;
  const lines = world.sc.prologue.filter(c => 'text' in c).map(c => c.text);
  assert.equal(lines.length, def.cuts.length, '대사 수 = 컷 번호 수');
  assert.deepEqual(said.map(s => s.text), lines);
  assert.ok(said.every(s => s.o.head === '' && !s.o.memory), '머리 "기억"·흐린 서체 없음 (아직 기억이 아니다)');
  assert.ok(said.every(s => s.o.auto >= 2800 && s.o.auto <= 7500), '줄마다 저절로 넘어가는 시간');
  assert.ok(said.every(s => s.busy), '그동안 이동·메뉴를 받지 않는다');
  const cutAt = said.filter(s => s.cut).map(s => s.beat);
  assert.deepEqual(cutAt, def.cuts.map((c, i) => i > 0 && c !== def.cuts[i - 1] ? i + 1 : 0).filter(Boolean), '컷 번호가 바뀌는 줄에서만 화면 전체 전환');
  assert.ok(!lines.some(t => /\{(name|sex)\}|이름 미상|성별 미상/.test(t)), '차트 전이라 이름·성별 없음');
  assert.equal(cinema[0], true);
  assert.equal(cinema.at(-1), false);
  assert.deepEqual(veils[0], [true, 0], '타이틀에서 바로 검은 화면');
  assert.deepEqual(veils.at(-1), [false, 0]);
  assert.deepEqual([game.scene, game.busy, game.inPrologue], [null, false, false]);
  assert.deepEqual(hush, [true, false], '병원 드론은 프롤로그 동안 꺼진다');
  assert.deepEqual(sfx.filter(n => !n.startsWith('flashback')), Object.values(def.sfx), '시나리오가 줄마다 정한 소리 (이명·쓰러짐·사이렌)');
  // 프롤로그가 없는 시나리오는 아무것도 하지 않는다
  const P = world.sc.prologue;
  delete world.sc.prologue;
  try { cinema.length = 0; await game.prologue(); assert.deepEqual(cinema, []); } finally { world.sc.prologue = P; }
});

test('컷씬 생략 (개발용 비밀 스위치): 프롤로그는 건너뛰고, 회상은 전환 없이 곧바로 넘어가며, 켜는 순간 떠 있는 대사도 넘긴다', async () => {
  require('../src/scenes.js');
  const { game, ui } = makeGame(world, 1, { skipCuts: true });
  assert.equal(game.skipCuts, true, '시작 옵션 (주소 ?skip·#skip, 이 브라우저에 켜 둔 스위치)');
  const cinema = [], veils = [], said = [], sfx = [];
  ui.cinema = on => cinema.push(on);
  ui.veil = (on, ms) => veils.push([on, ms]);
  game.sfx = n => sfx.push(n);
  await game.prologue();
  assert.deepEqual([cinema, veils, game.busy], [[], [], false], '프롤로그를 건너뛴다');
  // 회상: 대사는 곧바로 넘어가고(auto 1ms), 막은 바로(0ms), 줄마다 소리(심전도)는 내지 않는다. 그림을 기다리지도 않는다
  const say = ui.say.bind(ui);
  ui.say = async (text, o) => { said.push(o || {}); return say(text); };
  const A = HE.Art;
  HE.Art = { flashback: () => null, flashbackPending: () => true, flashbackReady: () => new Promise(() => {}) };
  try {
    await HE.runScript(game, [{ flashback: 'procedure' }, { text: '하나' }, { text: '둘' }, { flashback: false }], { floor: '4F', letter: 'a' });
  } finally { HE.Art = A; }
  assert.deepEqual(said.map(o => [o.auto, o.head]), [[1, '기억'], [1, '기억']]);
  assert.ok(veils.length && veils.every(v => v[1] === 0), '막은 천천히가 아니라 바로');
  assert.deepEqual(sfx, ['flashback', 'flashback_end']);
  // 회상 도중에 켜면 지금 떠 있는 대사를 넘긴다 (회상 밖의 대사는 그대로)
  game.setSkipCuts(false);
  let done = 0;
  ui.modal = { say: true, done: () => done++ };
  game.setSkipCuts(true);
  assert.equal(done, 0, '회상이 아니면 넘기지 않는다');
  game.setSkipCuts(false);
  game.scene = { type: 'flashback', shot: 'gurney', beat: 1 };
  game.setSkipCuts(true);
  assert.equal(done, 1);
  ui.modal = null; game.scene = null;
});

test('회상을 열 때 그 장면 그림이 아직 읽히는 중이면 검은 막 아래에서 기다린다 (임시 그림을 비추지 않는다)', async () => {
  require('../src/scenes.js');
  const { game, ui } = newGame();
  const said = [];
  const say = ui.say.bind(ui);
  ui.say = async (text, o) => { said.push(text); return say(text); };
  let ready, pending = true;
  const A = HE.Art;
  HE.Art = { flashback: () => null, flashbackPending: () => pending, flashbackReady: () => new Promise(res => { ready = () => { pending = false; res(); }; }) };
  try {
    const run = HE.runScript(game, [{ flashback: 'gurney' }, { text: '하나' }, { flashback: false }], { floor: '4F', letter: 'a' });
    for (let i = 0; i < 5; i++) await new Promise(res => setImmediate(res));
    assert.deepEqual(said, [], '그림을 읽는 동안 대사가 뜨지 않는다');
    assert.equal(game.scene.type, 'flashback');
    ready();
    await run;
    assert.deepEqual(said, ['하나']);
  } finally { HE.Art = A; }
});

test('chart 명령: 환자 기록을 적고, 대사·단서의 {name} {sex}가 바뀐다', async () => {
  const { game, ui } = newGame();
  assert.equal(game.state.profile, null);
  assert.equal(HE.profileText('{name} · {sex}', game.state), '이름 미상 · 성별 미상', '적기 전');
  ui.profile = { name: '  한  유진 ', sex: 'F' };
  await HE.runScript(game, [
    { chart: 'patient' }, { text: '"{name}. {sex}."' }, { journal: { id: 'p', title: '차트', text: '이름 칸: {name}' } },
  ], { floor: '4F', letter: 'a' });
  assert.deepEqual(game.state.profile, { name: '한 유진', sex: 'F' });
  assert.equal(ui.lines.at(-1), '"한 유진. 여성."');
  assert.equal(game.state.journal.at(-1).text, '이름 칸: 한 유진');
  assert.deepEqual(HE.cleanProfile({ name: '', sex: 'X', age: 24 }), { name: '', sex: null }, '비운 칸·이상한 값은 미상, 모르는 칸은 버린다');
  assert.equal(HE.profileText('{name}, {sex}', { profile: { name: '', sex: 'M' } }), '이름 미상, 남성');
  // 조건 {"profile": 칸}: 그 칸을 적었나
  assert.equal(game.rules.cond({ profile: 'name' }), true);
  game.state.profile = HE.cleanProfile({ name: '', sex: 'M' });
  assert.deepEqual([game.rules.cond({ profile: 'name' }), game.rules.cond({ profile: 'sex' })], [false, true]);
  // 성별은 셋: 남·여·미상. 미상은 '적었나'에 들지 않고, is로 가른다 (적기 전도 미상)
  assert.deepEqual(HE.cleanProfile({ name: 'a', sex: 'U' }), { name: 'a', sex: 'U' });
  assert.equal(HE.profileText('{sex}', { profile: { name: '', sex: 'U' } }), '성별 미상');
  const isSex = s => ['M', 'F', 'U'].filter(v => game.rules.cond({ profile: 'sex', is: v })).join('') + (game.rules.cond({ profile: 'sex' }) ? '+' : '');
  assert.equal(isSex(), 'M+');
  game.state.profile = HE.cleanProfile({ name: '', sex: 'U' });
  assert.equal(isSex(), 'U');
  game.state.profile = null;
  assert.equal(isSex(), 'U', '적기 전');
  game.state.profile = HE.cleanProfile(ui.profile);
  // 저장했다 불러와도 남는다
  const { game: g2 } = newGame();
  g2.setState(game.serialize());
  assert.deepEqual(g2.state.profile, { name: '한 유진', sex: 'F' });
});

test('성별: 1층 화장실 거울과 바포메트가 차트의 성별(남·여·미상)을 쓴다', async () => {
  const { game, ui } = newGame();
  const mirror = async sex => { game.state.profile = sex === null ? null : HE.cleanProfile({ name: '', sex }); ui.lines.length = 0; await game.runEvent('1F', 'b'); return ui.lines.at(-1); };
  assert.match(await mirror('M'), /차트에 적힌 대로의 남성/);
  assert.match(await mirror('F'), /차트에 적힌 대로의 여성/);
  assert.match(await mirror('U'), /아무것도 정해지지 않은 얼굴/);
  assert.match(await mirror(null), /아무것도 정해지지 않은 얼굴/, '적기 전도 미상');
  // 바포메트: 정문 앞 대사 다음 줄 (전투 전까지만 돌린다)
  const r = world.sc.floors['1F'].events.r.do[0].then;
  const at = r.findIndex(c => c.text === '"412번. 너는 아직 완성되지 않았다."');
  const boss = async sex => { game.state.profile = HE.cleanProfile({ name: '', sex }); ui.lines.length = 0; await HE.runScript(game, [r[at + 1]], { floor: '1F', letter: 'r' }); return ui.lines.join(' '); };
  assert.match(await boss('M'), /남자의 몸이라. …반쪽짜리 그릇/);
  assert.match(await boss('F'), /여자의 몸이라. …반쪽짜리 그릇/);
  assert.match(await boss('U'), /몸의 이름조차 적지 않았구나/);
});

test('이름을 되찾은 뒤: 4층 환자 명단의 검게 칠한 칸 아래 이름, 2층 회상 뒤 명단을 떠올림', async () => {
  const { game, ui } = newGame();
  await game.runEvent('4F', 'h');
  assert.ok(!ui.lines.some(t => t.includes('펜 자국')), '이름을 되찾기 전에는 칠한 칸뿐');
  assert.ok(game.rules.hasFlag('saw_patient_list'));
  game.state.profile = HE.cleanProfile({ name: '한유진', sex: 'F' });
  ui.lines.length = 0;
  await game.runEvent('4F', 'h');
  assert.ok(ui.lines.includes('명단을 비스듬히 기울이자 검은 칠 아래로 눌린 펜 자국이 비친다. …한유진.'), ui.lines.join('\n'));
  game.state.profile = HE.cleanProfile({ name: '' });
  ui.lines.length = 0;
  await game.runEvent('4F', 'h');
  assert.ok(!ui.lines.some(t => t.includes('펜 자국')), '이름 칸을 비워 두면 나오지 않는다');
});

test('소지품 칸과 다 쓴 열쇠, 단서 주제와 만나기 전 이름', async () => {
  const { game } = newGame();
  const R = game.rules, sc = world.sc;
  assert.deepEqual(['iv_pole', 'nails', 'bandage', 'incense', 'hairpin', 'research_log'].map(id => HE.itemBag(sc.items[id])),
    ['equip', 'equip', 'use', 'use', 'key', 'key']);
  R.give('hairpin');
  assert.equal(R.itemDone('hairpin'), false);
  game.state.doors['4F:1'] = true;
  assert.equal(R.itemDone('hairpin'), true, '격리실 문을 땄으면 머리핀은 다 썼다');
  R.give('card_lv1'); game.state.doors['3F:1'] = true;
  assert.equal(R.itemDone('card_lv1'), false, '카드키 Lv1은 문 두 개를 다 열어야');
  game.state.doors['3F:2'] = true;
  assert.equal(R.itemDone('card_lv1'), true);
  // 단서 주제: 시나리오의 topic, 예전 세이브(topic 없음)는 같은 id의 시나리오 단서에서, 관찰 기록은 몬스터 id
  assert.equal(HE.journalTopic(world, { id: 'kappa_rules' }), 'kappa');
  assert.equal(HE.journalTopic(world, { id: 'observe_onmoraki' }), 'onmoraki');
  assert.equal(HE.journalTopic(world, { id: 'mystery' }), 'other');
  const ids = new Set(sc.journalTopics.map(t => t.id));
  const topics = [];
  const walk = cmds => { for (const c of cmds || []) { if (c.journal) topics.push(c.journal.topic); walk(c.then); walk(c.else); if (c.choice) c.choice.options.forEach(o => walk(o.do)); } };
  for (const f of Object.values(world.floors)) for (const ev of Object.values(f.def.events)) walk(ev.do);
  assert.ok(topics.length >= 14 && topics.every(t => ids.has(t)), '모든 단서에 주제가 있다');
  // 싸워 봐야 이름이 밝혀진다
  assert.equal(R.metMonster('kappa'), false);
  game.ui.battleCommand = async b => { b.enemies.forEach(e => { e.hp = 0; }); return { type: 'defend' }; };
  await game.battle(['kappa'], false);
  assert.equal(R.metMonster('kappa'), true);
  // 같은 내용으로 다시 기록하면 '새' 표시를 되살리지 않는다
  R.addJournal({ id: 'y', title: 't', text: 'a' }); game.state.journal[0].unread = false;
  R.addJournal({ id: 'y', title: 't', text: 'a' });
  assert.equal(game.state.journal.find(j => j.id === 'y').unread, false);
  R.addJournal({ id: 'y', title: 't', text: 'b' });
  assert.equal(game.state.journal.find(j => j.id === 'y').unread, true);
});

test('실험실 책상을 조사하면 단서가 기록되고 상태를 알게 된다', async () => {
  const { game } = newGame();
  const st = game.state;
  st.x = 4; st.y = 7; st.dir = 'E';
  await game.perform('examine');
  assert.ok(game.rules.hasJournal('solve_coagula'));
  assert.ok(game.rules.hasFlag('know_solve_coagula'));
});

// ------------------------------------------------------------ 바포메트: SOLVE / COAGULA
function bossBattle(game, script) {
  // script: 턴마다 고를 명령 목록. 다 쓰면 방어.
  let i = 0;
  game.ui.battleCommand = async b => (script[i] ? script[i++](b) : { type: 'defend' });
  return game.battle(['baphomet'], true);
}

test('굳었을 때(COAGULA) 공격하면 피해 대신 빨아들여 회복한다', async () => {
  const { game, ui } = newGame(2);
  game.state.maxHp = game.state.hp = 999;
  let boss;
  const atk = b => { boss = b.enemies[0]; return { type: 'attack', target: 0 }; };
  let hpAtCoagula = null;
  const watch = b => { boss = b.enemies[0]; if (boss.bs.phase === 'coagula' && hpAtCoagula == null) hpAtCoagula = boss.hp; return { type: 'attack', target: 0 }; };
  await bossBattle(game, [atk, atk, atk, watch, watch]).catch(() => {});
  assert.ok(ui.lines.some(l => l.includes('빨려 들어간다')));
  assert.ok(boss.hp > hpAtCoagula - 1, `굳었을 때 HP가 줄면 안 됨 (${hpAtCoagula} → ${boss.hp})`);
});

test('의례는 단서(know_ritual)가 있어야 보이고, 굳었을 때 쓰면 불균형이 된다', async () => {
  const { game } = newGame(3);
  game.state.maxHp = game.state.hp = 999;
  const seen = [];
  let phaseAfter = null;
  const look = b => { seen.push(b.commands().map(c => c.type).join(',')); return { type: 'defend' }; };
  await bossBattle(game, [look]).catch(() => {});
  assert.ok(!seen[0].includes('ritual'));
  const g2 = newGame(3).game;
  g2.state.maxHp = g2.state.hp = 999;
  g2.rules.setFlag('know_ritual');
  const d = () => ({ type: 'defend' });
  const ritual = b => ({ type: 'ritual' });
  const check = b => { phaseAfter = b.enemies[0].bs.phase; return { type: 'defend' }; };
  // 1~3턴 SOLVE, 4턴째에 COAGULA → 의례
  await bossBattle(g2, [d, d, d, ritual, check]).catch(() => {});
  assert.equal(phaseAfter, 'imbalance');
});

test('봉인은 불균형 상태에서 실험 기록 원본이 있을 때만, 쓰면 baphomet_sealed', async () => {
  const { game } = newGame(4);
  game.state.maxHp = game.state.hp = 999;
  game.rules.setFlag('know_ritual');
  game.rules.give('research_log');
  const d = () => ({ type: 'defend' });
  let canSeal = null;
  const seal = b => { canSeal = b.commands().some(c => c.type === 'seal'); return { type: 'seal' }; };
  const r = await bossBattle(game, [d, d, d, () => ({ type: 'ritual' }), seal]);
  assert.equal(canSeal, true);
  assert.equal(r, 'win');
  assert.ok(game.rules.hasFlag('baphomet_sealed'));
});

test('경비실에서 소환진 조명을 끄면 바포메트 HP가 줄고, 상태 표시는 단서나 관찰이 있어야 보인다', async () => {
  const { game } = newGame(5);
  game.state.maxHp = game.state.hp = 999;
  game.rules.setFlag('lobby_circle_off');
  let maxHp, labelBefore, labelAfter;
  const first = b => { maxHp = b.enemies[0].maxHp; labelBefore = b.stateLabel(b.enemies[0]); return { type: 'observe' }; };
  const second = b => { labelAfter = b.stateLabel(b.enemies[0]); return { type: 'defend' }; };
  await bossBattle(game, [first, second]).catch(() => {});
  assert.equal(maxHp, 90);
  assert.equal(labelBefore, null);
  assert.match(labelAfter, /SOLVE/);
  assert.ok(game.rules.hasJournal('observe_baphomet'));
});

// ------------------------------------------------------------ 플레이 테스트 환경
test('랜덤 인카운트 배율: 같은 난수에서 배율 1이면 전투, 0.5면 없음', async () => {
  for (const [rate, expect] of [[1, 1], [0.5, 0]]) {
    const { game, ui } = newGame();
    game.encounterRate = rate;
    game.rng = Object.assign(() => 0.1, { pick: a => a[0], int: (a) => a });  // 2층 전체 구역 확률 0.05 → 0.1은 안 걸림, 정전 구역 0.12 → 걸림
    const st = game.state;
    st.floor = '2F'; st.x = 2; st.y = 4; st.dir = 'S';
    ui.battleCommand = async () => ({ type: 'flee' });
    await game.perform('fwd').catch(() => {});
    assert.equal(ui.battles.length, expect, `배율 ${rate}`);
  }
});

test('전투 메시지 속도', () => {
  const t = '바포메트의 공격! 12의 피해.';
  assert.equal(HE.logDelay(t, 'manual'), null);
  assert.ok(HE.logDelay(t, 'fast') < HE.logDelay(t, 'normal'));
  assert.ok(HE.logDelay(t, 'normal') < HE.logDelay(t, 'slow'));
});

// ------------------------------------------------------------ 4층: 갓파, 단서, 세이브
test('4층 기록 단말기는 회복 없이 저장한다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.hp = 30; st.y = 9; st.dir = 'S';   // 단말기(11,9)는 남쪽 벽에 붙어 있다 — 시작 칸(11,8)에서 한 칸 내려가 벽을 본다
  ui.want.push('기록한다');
  await game.perform('examine');
  assert.equal(st.hp, 30);
  st.hp = 5;
  assert.ok(game.loadSaved());
  assert.equal(game.state.hp, 30);
});

test('실험실 앞 물웅덩이는 한 번만 문구가 나온다', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  st.x = 9; st.y = 7; st.dir = 'N';
  await game.perform('fwd');
  await game.perform('back');
  await game.perform('fwd');
  assert.equal(ui.lines.filter(l => l.includes('물웅덩이')).length, 1);
});

test('첫 갓파: 실험실 문 앞에서 관리 수칙 1·2번을 보게 되고(인사가 처음부터 열림), 증서를 모르고 쓰러뜨리면 종이를 쥐고 있다', async () => {
  const { game, ui } = newGame(12);
  const R = game.rules, st = game.state;
  st.x = 9; st.y = 7; st.dir = 'N';
  await game.perform('fwd');   // 물웅덩이 (실험실 문 앞)
  assert.ok(R.hasFlag('know_kappa_plate'));
  assert.equal(R.hasFlag('know_kappa_pledge'), false, '3번(증서)은 소독실에');
  assert.match(st.journal.find(j => j.id === 'kappa_rules').title, /일부/);
  assert.ok(ui.lines.some(l => l.startsWith('고개를 숙이지 말라니')), '수칙 2번 뒤 속생각');
  // 첫 전투 바로 앞에서 자동 기록 — 쓰러져도 프롤로그부터 다시 하지 않는다
  assert.ok(ui.toasts.includes('여기까지 자동으로 기록했다.'));
  const auto = game.saveStore.read();
  assert.deepEqual([auto.floor, auto.x, auto.y], ['4F', 9, 6]);
  assert.ok(auto.selfs['4F:k:seen'], '불러와도 물웅덩이 문구는 다시 나오지 않는다');
  const seen = [];
  st.hp = st.maxHp = 999;
  game.ui.battleCommand = async b => { seen.push(b.commands().map(c => c.type)); return HE.autoBattleCommand(b); };
  await game.perform('left');
  await game.perform('fwd');   // 실험실 입구 → 첫 전투
  assert.ok(seen[0].includes('bow'), '인사가 처음부터 열린다');
  assert.equal(R.isResolved('kappa'), false);
  assert.ok(ui.lines.some(l => l.includes('구겨진 종이')));
  assert.ok(R.hasJournal('kappa_paper'));
  // 소독실에서 전문을 읽으면 같은 단서가 전문으로 바뀐다
  st.x = 9; st.y = 10; st.dir = 'S';
  await game.perform('examine');
  assert.ok(R.hasFlag('know_kappa_pledge'));
  assert.doesNotMatch(st.journal.find(j => j.id === 'kappa_rules').text, /번졌다/);
  // 소독실을 먼저 읽었으면 문 앞 종이는 짧게, 단서를 일부로 덮어쓰지 않는다
  const g2 = newGame(13);
  g2.st.x = 9; g2.st.y = 10; g2.st.dir = 'S';
  await g2.game.perform('examine');
  g2.st.x = 9; g2.st.y = 7; g2.st.dir = 'N';
  await g2.game.perform('fwd');
  assert.ok(g2.ui.lines.some(l => l.includes('실험실 문에도')));
  assert.doesNotMatch(g2.st.journal.find(j => j.id === 'kappa_rules').title, /일부/);
});

test('소독실 관리 수칙을 읽으면 갓파 규칙을 알게 된다', async () => {
  const { game } = newGame();
  const st = game.state;
  st.x = 9; st.y = 10; st.dir = 'S';
  await game.perform('examine');
  assert.ok(game.rules.hasFlag('know_kappa_plate'));
  assert.ok(game.rules.hasJournal('kappa_rules'));
});

function kappaBattle(game, script, enemies = ['kappa']) {
  let i = 0;
  game.ui.battleCommand = async b => (script[i] ? script[i++](b) : { type: 'attack', target: 0 });
  return game.battle(enemies, false);
}

test('갓파: 접시에 물이 있으면 자기 차례마다 상처가 아문다', async () => {
  const { game, ui } = newGame(11);
  game.state.atk = 6;
  let hpAfterHit, hpNextTurn;
  const hit = b => ({ type: 'attack', target: 0 });
  const look = b => { hpNextTurn = b.enemies[0].hp; return { type: 'defend' }; };
  ui.battleLog = async t => { if (t.includes('의 피해.') && hpAfterHit == null && game.inBattle) hpAfterHit = game.inBattle.enemies[0].hp; };
  await kappaBattle(game, [hit, look]);
  assert.ok(hpNextTurn > hpAfterHit, `재생 (${hpAfterHit} → ${hpNextTurn})`);
});

test('갓파: 공격이 재생에 묻히면(두 번째 재생) 아는 만큼 한 줄 떠올린다 — 전투에 한 번', async () => {
  const stuck = world.sc.monsters.kappa.behavior.stuck;
  const run = async setup => {
    const { game, ui } = newGame(14);
    setup(game.rules);
    game.state.hp = game.state.maxHp = 999;
    let n = 0;
    game.ui.battleCommand = async () => (n++ < 6 ? { type: 'attack', target: 0 } : { type: 'flee' });
    await game.battle(['kappa'], false);
    const log = ui.lines.filter(l => l.startsWith('  [전투] '));
    const regen = log.map((l, i) => (l.includes('상처가 아문다') ? i : -1)).filter(i => i >= 0);
    return { log, regen };
  };
  for (const [setup, key] of [[R => R.setFlag('know_kappa_plate'), 'clue'], [R => R.learnMonster('kappa'), 'known'], [() => {}, 'none']]) {
    const { log, regen } = await run(setup);
    const at = log.map((l, i) => (l.endsWith(stuck[key]) ? i : -1)).filter(i => i >= 0);
    assert.equal(at.length, 1, `${key}: 한 번`);
    assert.ok(regen.length >= 3 && at[0] === regen[1] + 1, `${key}: 두 번째 재생 바로 뒤`);
    for (const other of ['clue', 'known', 'none'].filter(k => k !== key)) assert.ok(!log.some(l => l.endsWith(stuck[other])), `${key}: ${other} 문구는 없다`);
  }
});

test('갓파: 인사는 단서가 있으면 처음부터, 없으면 관찰한 뒤에 열린다', async () => {
  const { game } = newGame(12);
  const seen = [];
  const look = b => { seen.push(b.commands().some(c => c.type === 'bow')); return { type: 'observe' }; };
  const look2 = b => { seen.push(b.commands().some(c => c.type === 'bow')); return { type: 'attack', target: 0 }; };
  await kappaBattle(game, [look, look2]);
  assert.deepEqual(seen, [false, true]);
  const g2 = newGame(12).game;
  g2.rules.setFlag('know_kappa_plate');
  let first;
  await kappaBattle(g2, [b => { first = b.commands().some(c => c.type === 'bow'); return { type: 'attack', target: 0 }; }]);
  assert.equal(first, true);
});

test('갓파: 인사하면 같은 전투의 갓파 전부가 물을 쏟고, 그 턴은 공격하지 않는다', async () => {
  const { game, ui } = newGame(13);
  game.rules.setFlag('know_kappa_plate');
  const hp0 = game.state.hp;
  let dry, hpAfterBow;
  const bow = () => ({ type: 'bow' });
  const check = b => { dry = b.enemies.map(e => e.bs.dry); hpAfterBow = game.state.hp; return { type: 'attack', target: 0 }; };
  await kappaBattle(game, [bow, check], ['kappa', 'kappa']);
  assert.deepEqual(dry, [true, true]);
  assert.equal(hpAfterBow, hp0);
  assert.ok(ui.lines.filter(l => l.includes('물이 바닥으로 쏟아졌다')).length === 2);
});

test('플레이 기록: 봇이 끝까지 가면 층별 시간·걸음·전투·명령·단서·엔딩이 남는다', async () => {
  const { Bot } = require('./helpers');
  const pt = new HE.Playtest('pt-test');
  pt.start({ scenario: 'hospital-escape' });
  const { game, ui } = makeGame(world, 20261128, { playtest: pt });
  const bot = new Bot(game, ui);
  await bot.examineAt(11, 7); await bot.examineAt(9, 11); await bot.examineAt(5, 7); await bot.goto(0, 5, '3층으로');
  const s = pt.snapshot();
  assert.ok(s.floors['4F'].steps > 10 && s.floors['3F']);
  assert.ok(s.totals.examines >= 3);
  assert.equal(s.totals.battles, game.state.battles);
  assert.ok(s.battles[0].enemies.includes('kappa'));
  assert.ok(s.commands.bow >= 1, '단서를 읽었으니 인사를 썼어야 함');
  assert.ok(s.clues.some(c => c.id === 'kappa_rules'));
  assert.ok(pt.summary().length >= 8);
  assert.doesNotThrow(() => JSON.stringify(s));
});

test('그림 상태(artState)는 고유 규칙의 상태를 따르고, 바뀌는 상태마다 시나리오 그림이 있다', async () => {
  // 바포메트: SOLVE 3턴 → COAGULA → 의례로 불균형
  const { game } = newGame(3);
  game.state.maxHp = game.state.hp = 999;
  game.rules.setFlag('know_ritual');
  const states = [];
  const d = b => { states.push(b.enemies[0].beh.artState(b.enemies[0])); return { type: 'defend' }; };
  const ritual = b => { states.push(b.enemies[0].beh.artState(b.enemies[0])); return { type: 'ritual' }; };
  await bossBattle(game, [d, d, d, ritual, d]).catch(() => {});
  assert.deepEqual(states, ['solve', 'solve', 'solve', 'coagula', 'imbalance']);
  const bimg = game.world.sc.monsters.baphomet.images;
  for (const s of new Set(states)) assert.ok(bimg[s], `바포메트 ${s} 그림`);
  // 갓파: 인사 전 full, 뒤 dry
  const g2 = newGame(13).game;
  g2.rules.setFlag('know_kappa_plate');
  const ks = [];
  const look = act => b => { ks.push(b.enemies[0].beh.artState(b.enemies[0])); return act; };
  await kappaBattle(g2, [look({ type: 'bow' }), look({ type: 'attack', target: 0 })]);
  assert.deepEqual(ks.slice(0, 2), ['full', 'dry']);
  assert.ok(g2.world.sc.monsters.kappa.images.dry);
});

test('대화에 응하는 NPC(approach)는 조사하는 동안 앞으로 다가오고, 끝나면 제자리', async () => {
  const { game, ui } = newGame();
  game.animate = false;
  const st = game.state;
  st.floor = '3F'; st.x = 1; st.y = 8; st.dir = 'W';
  assert.equal(game.approachAmount('3F', 'f', 0), 0);
  const during = [];
  const say = ui.say.bind(ui);
  const inset = [];
  ui.say = async text => { during.push(game.approachAmount('3F', 'f', 0)); inset.push(game.approachInset('3F', 'f', 0)); return say(text); };
  await game.perform('examine');
  assert.ok(during.length > 0 && during.every(k => k === 1), '대화 중에는 다 다가와 있다');
  assert.ok(inset.every(v => v === 0.6), '앞쪽 경계를 살짝 넘어 0.6칸');
  assert.equal(game.approachAmount('3F', 'f', 1e9), 0, '끝나면 제자리');
  assert.equal(game.approach, null);
  // approach가 없는 오브젝트(표본 병 등)는 움직이지 않는다
  const jars = Object.values(game.world.floors).flatMap(f => Object.values(f.def.events)).filter(ev => ev.object && ev.object.model === 'specimen_jar');
  assert.ok(jars.length && jars.every(ev => !ev.object.approach));
});

test('관찰로 알게 된 고유 규칙은 다음 전투에서도 처음부터 쓸 수 있다 (세이브에도 남는다)', async () => {
  const { game } = newGame(13);
  game.state.maxHp = game.state.hp = 999;
  const firstCmds = [];
  const look = b => { firstCmds.push(b.commands().map(c => c.type)); return { type: 'observe' }; };
  const atk = () => ({ type: 'attack', target: 0 });
  await kappaBattle(game, [look, atk, atk, atk, atk, atk, atk, atk, atk, atk]);
  assert.ok(!firstCmds[0].includes('bow'), '단서도 관찰도 없으면 처음엔 인사가 없다');
  assert.ok(game.rules.knowsMonster('kappa'));
  // 다음 조우: 조우하자마자 인사
  const second = [];
  const peek = b => { second.push(b.commands().map(c => c.type)); return { type: 'bow' }; };
  await kappaBattle(game, [peek, atk, atk, atk, atk, atk, atk, atk, atk, atk]);
  assert.ok(second[0].includes('bow'));
  const saved = JSON.parse(JSON.stringify(game.serialize()));
  assert.equal(saved.known.kappa, true);
});

test('공략 힌트를 켜면: 단서가 있으면 전투 시작·상태 변화 때 공략 팝업, 없으면 띄우지 않는다 (기본은 끔)', async () => {
  const g0 = newGame(3);
  g0.game.state.maxHp = g0.game.state.hp = 999;
  g0.game.rules.setFlag('know_solve_coagula');
  await bossBattle(g0.game, [() => ({ type: 'defend' })]).catch(() => {});
  assert.equal((g0.ui.tips || []).length, 0, '기본은 팝업 없음');
  // 바포메트: 실험실 메모(know_solve_coagula)가 있으면 SOLVE 팁 → 3턴 뒤 COAGULA 팁
  const { game, ui } = newGame(3);
  game.hints = true;
  game.state.maxHp = game.state.hp = 999;
  game.rules.setFlag('know_solve_coagula');
  const d = () => ({ type: 'defend' });
  await bossBattle(game, [d, d, d, d]).catch(() => {});
  assert.match(ui.tips[0], /^SOLVE/);
  assert.ok(ui.tips.some(t => /^COAGULA: .*방어하거나/.test(t)), '의례를 모르면 방어 쪽 문구');
  // 단서도 관찰도 없으면 팝업 없음
  const g2 = newGame(3);
  g2.game.hints = true;
  g2.game.state.maxHp = g2.game.state.hp = 999;
  await bossBattle(g2.game, [d, d, d, d]).catch(() => {});
  assert.equal((g2.ui.tips || []).length, 0);
  // 갓파: 단서가 있으면 처음에 인사 팁, 인사 뒤 마름 팁
  const g3 = newGame(13);
  g3.game.hints = true;
  g3.game.rules.setFlag('know_kappa_plate');
  const atk = () => ({ type: 'attack', target: 0 });
  await kappaBattle(g3.game, [() => ({ type: 'bow' }), atk, atk, atk, atk, atk, atk, atk]);
  assert.match(g3.ui.tips[0], /인사하면/);
  assert.match(g3.ui.tips[1], /말랐다/);
});

test('로쿠로쿠비: 목이 늘어난 동안은 도망칠 수 없고, 그때 몸통을 치면 피해 2배·목이 되돌아와 내리꽂기 취소', async () => {
  const { game, ui } = newGame(21);
  game.state.maxHp = game.state.hp = 999;
  game.state.atk = 4;
  const seen = [];
  const peek = act => b => { const e = b.enemies[0]; seen.push({ stretched: e.bs.stretched, flee: b.canFlee(), hp: e.hp, cmds: b.commands().map(c => c.type + (c.disabled ? '×' : '')) }); return act; };
  const def = { type: 'defend' }, atk = { type: 'attack', target: 0 };
  // 1·2턴 방어(로쿠로쿠비 공격 2번) → 3턴 차례에 목을 늘임 → 4턴에 공격하면 몸통 2배
  await kappaBattle(game, [peek(def), peek(def), peek(def), peek(atk), peek(def), peek(def), peek(def)], ['rokurokubi']);
  assert.equal(seen[0].flee, true, '처음에는 도망칠 수 있다');
  assert.equal(seen[3].stretched, true, '세 번째 차례에 목을 늘였다');
  assert.equal(seen[3].flee, false, '목이 늘어난 동안은 도주 불가');
  assert.ok(seen[3].cmds.includes('flee×'));
  assert.ok(ui.lines.some(l => l.includes('도망칠 수 없다')), '목을 늘일 때 이유를 알려 준다');
  assert.ok(ui.lines.some(l => l.includes('고무줄처럼 되돌아왔다')), '몸통을 치면 목이 되돌아온다');
  assert.equal(seen[4].stretched, false);
  assert.ok(ui.lines.some(l => l.includes('휘청')), '되돌아온 다음 차례는 쉰다');
  assert.ok(!ui.lines.some(l => l.includes('내리꽂힌다')), '내리꽂기는 취소');
});

test('로쿠로쿠비: 늘어난 목을 그냥 두면 다음 차례에 내리꽂는다 (방어하면 반)', async () => {
  const { game, ui } = newGame(22);
  game.state.maxHp = game.state.hp = 999;
  const def = () => ({ type: 'defend' });
  let n = 0;
  game.ui.battleCommand = async b => { if (++n > 5) b.enemies[0].hp = 0; return { type: 'defend' }; };
  await game.battle(['rokurokubi'], false);
  assert.ok(ui.lines.some(l => l.includes('내리꽂힌다') && l.includes('(방어)')));
});

test('온모라키: 첫 명령 전에 먼저 덮치고, 선향이 있으면 향을 피워 싸우지 않고 보낸다 (경험치 절반)', async () => {
  const { game, ui } = newGame(23);
  const hp0 = game.state.hp;
  let hpAtFirstCommand;
  game.ui.battleCommand = async b => { hpAtFirstCommand = game.state.hp; b.enemies.forEach(e => e.hp = 0); return { type: 'defend' }; };
  await game.battle(['onmoraki', 'onmoraki'], false);
  assert.ok(hpAtFirstCommand < hp0, '두 마리 모두 먼저 덮쳤다');
  assert.equal(ui.lines.filter(l => l.includes('먼저 날아든다')).length, 2);
  // 선향
  const g2 = newGame(24).game;
  g2.rules.give('incense', 3);
  const exp0 = g2.state.exp;
  let cmds;
  g2.ui.battleCommand = async b => { cmds = b.commands().map(c => c.type); return { type: 'pacify' }; };
  const r = await g2.battle(['onmoraki', 'onmoraki'], false);
  assert.ok(cmds.includes('pacify'));
  assert.equal(r, 'win');
  assert.equal(g2.rules.count('incense'), 2, '향 하나로 둘 다');
  assert.equal(g2.state.exp - exp0, 8, '경험치 절반 (8+8)/2');
});

test('경비원: 손전등을 비춘 다음 차례는 공격이 빗나가기 쉽고, 암호를 알면 비켜 준다', async () => {
  const { game, ui } = newGame(25);
  game.state.maxHp = game.state.hp = 999;
  let blindSeen = false;
  let n = 0;
  game.ui.battleCommand = async b => { if (b.blind) blindSeen = true; if (++n > 8) b.enemies[0].hp = 0; return n <= 3 ? { type: 'defend' } : { type: 'attack', target: 0 }; };
  await game.battle(['guard'], false);
  assert.ok(ui.lines.some(l => l.includes('손전등을 얼굴에')), '세 번째 차례에 손전등');
  assert.ok(blindSeen, '그다음 차례에 눈이 부심');
  // 암호
  const g2 = newGame(26).game;
  let cmds0;
  g2.ui.battleCommand = async b => { cmds0 = cmds0 || b.commands().map(c => c.type); return { type: 'code' }; };
  g2.rules.setFlag('know_guard_code');
  const exp0 = g2.state.exp;
  const r = await g2.battle(['guard'], false);
  assert.ok(cmds0.includes('code'));
  assert.equal(r, 'win');
  assert.equal(g2.state.exp - exp0, 5 + 15, '암호 경험치(절반) + 경비원 종류째 해결');
  assert.ok(g2.rules.isResolved('guard'), '암호가 통하면 경비원 전부가 같은 편으로 본다');
  assert.equal(await g2.battle(['guard'], false), 'win', '해결한 종류는 다시 싸우지 않는다');
  assert.equal(g2.state.battles, 1);
});

test('단서 위치: 3F 격리병실 기록지·2F 사물함 선향·2F 메모 암호', async () => {
  const { game } = newGame();
  const R = game.rules;
  await game.runEvent('3F', 'l');
  assert.ok(R.hasFlag('know_rokurokubi'));
  await game.runEvent('2F', 'j');
  assert.equal(R.count('incense'), 0, '수간호사 사물함은 열쇠가 있어야 열린다');
  await game.runEvent('3F', 'i');
  assert.ok(R.hasItem('head_nurse_key'));
  await game.runEvent('2F', 'j');
  assert.equal(R.count('incense'), 3);
  assert.ok(!R.hasItem('head_nurse_key'), '열쇠는 사물함에 두고 온다');
  assert.ok(R.hasFlag('know_onmoraki'));
  await game.runEvent('2F', 'k');
  assert.ok(R.hasFlag('know_guard_code'));
});

test('능력치: 레벨업 점수를 고른 대로 올리고, 효과가 전투에 들어간다', async () => {
  const { game, ui } = newGame(31);
  const st = game.state;
  st.exp = 9;
  ui.want.push('방어', '속도');
  await game.battle(['guard'], false);
  assert.deepEqual([st.stats.def, st.stats.spd, st.stats.str], [2, 2, 1]);
  assert.ok(ui.lines.some(l => l.startsWith('? 능력치를 하나 올린다')));
  const fx = HE.statFx(st);
  assert.ok(Math.abs(fx.dmgTaken - 0.96) < 1e-9 && Math.abs(fx.evade - 0.03) < 1e-9);
  // 방어: 같은 공격이 덜 아프다
  const hit = async stats => {
    const g = newGame(32).game;
    Object.assign(g.state.stats, stats);
    g.state.maxHp = g.state.hp = 999;
    let n = 0;
    g.ui.battleCommand = async b => { if (++n > 6) b.enemies[0].hp = 0; return { type: 'defend' }; };
    await g.battle(['guard'], false);
    return 999 - g.state.hp;
  };
  assert.ok(await hit({ def: 11 }) < await hit({}), '방어 10점이면 덜 맞는다');
});

test('능력치: 마력은 주술 공격(로쿠로쿠비 내리꽂기)만 줄이고, 지혜는 관찰을 공짜로 만들 때가 있다', async () => {
  const lunge = async mag => {
    const { game, ui } = newGame(33);
    game.state.stats.mag = mag;
    game.state.maxHp = game.state.hp = 999;
    let n = 0;
    game.ui.battleCommand = async b => { if (++n > 5) b.enemies[0].hp = 0; return { type: 'defend' }; };
    await game.battle(['rokurokubi'], false);
    const l = ui.lines.find(x => x.includes('내리꽂힌다'));
    return +l.match(/(\d+)의 피해/)[1];
  };
  assert.ok(await lunge(9) < await lunge(1));
  // 지혜 최대: 관찰 뒤 한 번 더 움직이는 일이 생긴다
  const { game, ui } = newGame(34);
  game.state.stats.wis = 11;
  game.state.maxHp = game.state.hp = 999;
  let n = 0;
  game.ui.battleCommand = async b => { if (++n > 12) b.enemies[0].hp = 0; return { type: 'observe' }; };
  await game.battle(['guard'], false);
  assert.ok(ui.lines.some(l => l.includes('한 번 더 움직일 수 있다')));
});

test('능력치: 운이 높으면 회복약을 하나 더 찾을 때가 있고, 예전 세이브는 힘에 레벨만큼 넣고 나머지를 점수로', async () => {
  let extra = 0;
  for (let seed = 40; seed < 60; seed++) {
    const { game } = newGame(seed);
    game.state.stats.luk = 8;
    await game.runEvent('4F', 'g');   // 진통제 1개
    if (game.rules.count('painkiller') > 1) extra++;
  }
  assert.ok(extra > 0 && extra < 20, `20번 중 ${extra}번 하나 더`);
  // 예전 세이브 (stats 없음, Lv4 공격력 13)
  const { game } = newGame(1);
  const old = JSON.parse(JSON.stringify(game.serialize()));
  delete old.stats; delete old.statPoints;
  old.lv = 4; old.atk = 13;
  game.setState(old);
  assert.equal(game.state.stats.str, 4);
  assert.equal(game.state.statPoints, 3);
  assert.equal(game.state.atk, 13, '공격력은 그대로');
});

test('무기: 주우면 들고, 악마는 평범한 공격을 반만·약점은 1.5배·내성은 0.25배 받는다', async () => {
  const { game } = newGame(41);
  const R = game.rules, st = game.state;
  await game.runEvent('4F', 'j');
  assert.equal(st.equip.melee, 'iv_pole', '링거대를 주우면 든다');
  const b = new HE.Battle(game, ['rokurokubi'], false);
  const e = b.enemies[0];
  const pole = HE.weapon(R, 'melee');
  R.give('fire_axe'); game.equip('fire_axe');
  const axe = HE.weapon(R, 'melee');
  const hp = (w, mode = 'melee') => HE.expectedHit(b, e, w, mode);
  assert.ok(Math.abs(HE.typeMult(e.def, 'blunt').mult - 0.25) < 1e-9 && HE.typeMult(e.def, 'slash').tag === 'weak');
  assert.ok(hp(axe) > hp(pole) * 5, `도끼 ${hp(axe).toFixed(1)} vs 링거대 ${hp(pole).toFixed(1)}`);
  // 사람(경비원)은 갑옷 없음
  assert.equal(HE.typeMult(world.sc.monsters.guard, 'blunt').mult, 1);
  // 온모라키: 휘두르면 절반이 빗나가고, 사격은 약점
  const b2 = new HE.Battle(game, ['onmoraki'], false);
  R.give('nailgun'); R.give('nails', 3); game.equip('nailgun');
  assert.ok(HE.expectedHit(b2, b2.enemies[0], HE.weapon(R, 'gun'), 'gun') > HE.expectedHit(b2, b2.enemies[0], axe, 'melee') * 3);
  assert.ok(b2.commands().some(c => c.type === 'shoot' && c.label === '사격 3'));
  assert.ok(b2.commands().some(c => c.type === 'swap'), '근접 무기가 둘이면 바꾸기');
});

test('무기: 약점을 못 찌르면 봇은 도망치고, 약점이 있으면 싸운다', async () => {
  const cmdFor = (setup, enemies) => {
    const { game } = newGame(42);
    setup(game);
    const b = new HE.Battle(game, enemies, false);
    return HE.autoBattleCommand(b).type;
  };
  assert.equal(cmdFor(g => { g.rules.give('iv_pole'); g.equip('iv_pole'); }, ['rokurokubi']), 'flee');
  assert.equal(cmdFor(g => { g.rules.give('fire_axe'); g.equip('fire_axe'); }, ['rokurokubi']), 'attack');
  assert.equal(cmdFor(g => { g.rules.give('iv_pole'); g.equip('iv_pole'); }, ['onmoraki', 'onmoraki']), 'flee');
  assert.equal(cmdFor(g => { g.rules.give('nailgun'); g.rules.give('nails', 6); g.equip('nailgun'); }, ['onmoraki']), 'shoot');
  assert.equal(cmdFor(g => { g.rules.give('iv_pole'); g.equip('iv_pole'); }, ['guard']), 'attack', '사람은 싸울 만하다');
});

test('서브퀘스트: 아이 그림 → 곰인형 열쇠 → 소화전함 도끼, 방전된 네일건 → 발전기 충전', async () => {
  const { game, ui } = newGame(43);
  const R = game.rules;
  await game.runEvent('3F', 's');
  assert.ok(!R.hasItem('fire_axe'), '열쇠 없이는 안 열린다');
  await game.runEvent('3F', 'k');
  assert.ok(R.hasFlag('saw_drawing') && R.hasJournal('child_drawing'));
  await game.runEvent('3F', 'p');
  assert.ok(R.hasItem('fire_key'));
  await game.runEvent('3F', 's');
  assert.ok(R.hasItem('fire_axe') && !R.hasItem('fire_key'));
  assert.equal(game.state.equip.melee, 'fire_axe');
  // 네일건
  await game.runEvent('2F', 'r');
  assert.ok(R.hasItem('nailgun_dead'));
  ui.want.push('올린다');
  await game.runEvent('2F', 'l');
  assert.ok(R.hasFlag('power_on') && R.hasItem('nailgun') && !R.hasItem('nailgun_dead'));
  assert.equal(R.count('nails'), 6);
  assert.equal(game.state.equip.gun, 'nailgun');
});

test('문패: 문 너머가 다른 방이면 호수·이름, 엘리베이터·계단은 저절로, 방 안의 방은 작은 쪽', () => {
  const { game } = newGame();
  const st = game.state;
  const at = (floor, x, y, dir) => { st.floor = floor; st.x = x; st.y = y; st.dir = dir; game.rules = new HE.Rules(game.world, st); return game.doorSign(); };
  assert.deepEqual(at('4F', 9, 8, 'E'), { rect: [10, 7, 11, 9], no: '403', name: '격리실' });
  assert.equal(at('4F', 10, 8, 'W'), null, '방에서 이름 없는 복도로 나갈 때는 없음');
  assert.equal(at('4F', 5, 3, 'S').name, '엘리베이터');
  assert.equal(at('3F', 7, 2, 'E').name, '동쪽 병동', '잠긴 문 너머도');
  assert.equal(at('3F', 7, 2, 'E').note, '감염 구역 · 관계자 외 출입 금지');
  assert.equal(at('1F', 7, 6, 'N').name, '접수처', '로비 안의 접수처');
  assert.equal(at('3F', 3, 2, 'N').no, '302');
  assert.equal(at('3F', 3, 3, 'E'), null, '문이 아닌 곳은 없음');
});

// ---------------------------------------------------------------- 떠도는 실루엣 (심볼 인카운트, src/wander.js)
const symbolGame = (seed, encMode = 'symbol') => makeGame(world, seed, { encMode });
const W = () => HE.Wander;
function place(game, id, x, y, dir = 'S', mode = 'idle') {
  const w = W().live(game).find(v => v.id === id);
  Object.assign(w, { x, y, dir, mode, t: 0, stun: 0, calm: 0 });
  return w;
}

test('실루엣: 심볼 모드에서만 층에 들어올 때 나타나고, 환영은 어느 모드에서나 나온다', async () => {
  const a = symbolGame(3), b = symbolGame(3);
  await a.game.teleport('3F', 'A', 'E'); await b.game.teleport('3F', 'A', 'E');
  assert.deepEqual(a.game.state.wanderers['3F'], b.game.state.wanderers['3F'], '같은 시드면 같은 자리');
  assert.deepEqual(a.game.state.wanderers['3F'].map(w => w.id), ['kappa_pair', 'rokurokubi']);
  const r = symbolGame(3, 'random');
  assert.deepEqual(W().live(r.game).map(w => w.id), ['phantom_kappa'], '4F 환영');
  await r.game.teleport('3F', 'A', 'E');
  assert.deepEqual(W().live(r.game), [], '랜덤 모드에는 떠도는 것이 없다');
  // 보기만 하는 쪽(렌더러)은 새로 나타나게 하지 않는다
  const c = symbolGame(3);
  c.game.state.floor = '2F';
  assert.deepEqual(W().live(c.game, '2F', false), []);
  assert.equal(c.game.state.wanderers['2F'], undefined);
});

test('실루엣: 알아채면 쫓아와 덮치고, 등 뒤에서 들어오면 기습이다', async () => {
  const { game, ui } = symbolGame(5);
  await game.teleport('3F', 'B', 'W');
  W().live(game).find(w => w.id === 'rokurokubi').gone = true;
  const st = game.state;
  st.x = 9; st.y = 2; st.dir = 'N';                      // 남쪽(등 뒤)에 갓파
  const w = place(game, 'kappa_pair', 9, 5, 'N');
  await game.arrive();                                    // 거리 3: 아직 모른다
  assert.equal(w.mode, 'idle');
  w.x = 9; w.y = 4;
  await game.arrive();                                    // 2걸음 안: 알아챈다
  assert.equal(w.mode, 'chase');
  assert.ok(ui.toasts.includes('철벅거리던 발소리가 이쪽으로 방향을 튼다.'));
  for (let i = 0; i < 8 && !ui.battles.length; i++) await game.arrive();   // 가만히 있으면 (시간만 흐름)
  assert.deepEqual(ui.battles, ['kappa+kappa']);
  assert.ok(ui.lines.some(l => l.includes('등 뒤에서 덮쳐 왔다!')));
});

test('실루엣: 뒤를 잡고 부딪히면 선제 — 첫 차례에 상대가 움직이지 않는다', async () => {
  const { game, ui } = symbolGame(5);
  await game.teleport('3F', 'B', 'W');
  W().live(game).find(w => w.id === 'rokurokubi').gone = true;
  const st = game.state;
  st.x = 9; st.y = 2; st.dir = 'S';
  const w = place(game, 'kappa_pair', 9, 3, 'S');         // 같은 쪽을 보고 있다 = 등을 보이고 있다
  const hp = st.hp;
  let firstTurnHp = null;
  ui.battleCommand = async b => { if (b.turn === 1) firstTurnHp = null; else if (firstTurnHp == null) firstTurnHp = st.hp; return HE.autoBattleCommand(b); };
  await game.perform('fwd');
  assert.equal(st.y, 2, '칸에 들어가지 않고 그 자리에서 부딪힌다');
  assert.ok(ui.lines.some(l => l.includes('눈치채지 못했다')));
  assert.equal(firstTurnHp, hp, '첫 차례 뒤에도 맞지 않았다');
  assert.ok(w.gone || ui.lines.some(l => l.includes('도망쳤다')));
});

test('실루엣: 도망치면 악마는 흩어져 멀리서 다시 모이고 한동안 쫓지 않는다, 경비원은 물러난다', async () => {
  const { game } = symbolGame(522);
  await game.teleport('2F', 'B', 'W');
  const st = game.state; st.x = 8; st.y = 2;
  const o = place(game, 'onmoraki', 7, 2, 'E', 'chase');
  W().after(game, o, 'flee');
  assert.equal(o.mode, 'idle');
  assert.ok(Math.abs(o.x - st.x) + Math.abs(o.y - st.y) >= 4, `${o.x},${o.y}`);
  assert.equal(o.calm, 10);
  const g = place(game, 'guard_patrol', 9, 3, 'N', 'chase');
  st.x = 9; st.y = 2;
  W().after(game, g, 'flee');
  assert.equal(Math.abs(g.x - st.x) + Math.abs(g.y - st.y), 3, `두 칸 물러남 (${g.x},${g.y})`);
  assert.equal(g.calm, 10);
  W().after(game, g, 'win');
  assert.ok(g.gone);
  assert.ok(!W().live(game).includes(g));
});

test('실루엣: 4층 환영은 다가가면 문구를 남기고 사라지고, 발전기를 켜면 어둠 속 온모라키도 사라진다', async () => {
  const { game, ui } = symbolGame(1);
  const st = game.state;
  st.x = 9; st.y = 8; st.dir = 'N';
  game.state.doors['4F:1'] = true;
  await game.perform('fwd');                                // (9,7) — 환영 (9,5)까지 2칸
  assert.ok(ui.lines.includes('젖은 형체가 실험실 문 쪽으로 미끄러지듯 사라졌다. 물 비린내만 남았다.'));
  assert.deepEqual(W().live(game), []);
  assert.deepEqual(ui.battles, []);
  await game.teleport('2F', 'B', 'W');
  assert.ok(W().live(game).some(w => w.id === 'onmoraki_dark'));
  game.rules.setFlag('power_on');
  assert.ok(!W().live(game).some(w => w.id === 'onmoraki_dark'));
});

test('실루엣: 저장했다 불러오면 자리와 상태가 그대로, 심볼 모드에서는 랜덤 인카운트가 없다', async () => {
  const { game } = symbolGame(9);
  await game.teleport('3F', 'B', 'W');
  const w = place(game, 'kappa_pair', 9, 9, 'W', 'chase');
  w.calm = 4;
  await game.save();
  w.x = 9; w.y = 3;
  assert.ok(game.loadSaved());
  const back = W().live(game).find(v => v.id === 'kappa_pair');
  assert.deepEqual([back.x, back.y, back.mode, back.calm], [9, 9, 'chase', 4]);
  // 랜덤 인카운트 구역을 오래 걸어도 표에서 뽑힌 전투는 없다 (떠도는 것은 치워 둔다)
  for (const v of W().live(game)) v.gone = true;
  const ui = game.ui;
  const st = game.state; st.x = 9; st.y = 2; st.dir = 'S';
  for (let i = 0; i < 80; i++) await game.perform(i % 10 < 5 ? 'fwd' : 'back');
  assert.deepEqual(ui.battles, []);
});

// ---------------------------------------------------------------- 종류째 해결 · 살생 · 레벨 비례 · 동료
test('적의 강함은 층의 적 레벨이 정하고, 플레이어 레벨은 따라가지 않는다', () => {
  const { game } = newGame();
  const base = world.sc.monsters.kappa;
  assert.equal(world.sc.floors['4F'].enemyLevel, 1);
  const b1 = new HE.Battle(game, ['kappa'], false);
  assert.equal(b1.enemies[0].maxHp, base.hp);
  game.state.lv = 5;
  assert.equal(new HE.Battle(game, ['kappa'], false).enemies[0].maxHp, base.hp, '레벨을 올려도 그대로');
  game.state.floor = '1F';   // 적 레벨 4
  assert.equal(world.sc.floors['1F'].enemyLevel, 4);
  const b4 = new HE.Battle(game, ['kappa'], false);
  assert.equal(b4.enemies[0].maxHp, Math.round(base.hp * 1.45));
  assert.equal(b4.enemies[0].def.atk, Math.round(base.atk * 1.36));
  // 바포메트도 층(1F)을 따르고, 그 위에 피의 원만 얹는다
  game.state.kills = { kappa: 2 };
  const boss = new HE.Battle(game, ['baphomet'], true);
  assert.equal(boss.enemies[0].maxHp, Math.round(world.sc.monsters.baphomet.hp * 1.45) + 8);
  game.state.lv = 1;
  assert.equal(new HE.Battle(game, ['baphomet'], true).enemies[0].maxHp, boss.enemies[0].maxHp, '플레이어 레벨과 상관없다');
  assert.equal(world.sc.monsters.kappa.hp, base.hp, '시나리오 정의는 그대로');
});

test('살생: 쓰러뜨린 것만 세고, 피의 원(보스)과 엔딩 문장에 반영된다', async () => {
  const { game, ui } = newGame(4);
  const R = game.rules;
  game.state.hp = game.state.maxHp = 999; game.state.atk = 99;
  game.ui.battleCommand = async () => ({ type: 'attack', target: 0 });
  await game.battle(['onmoraki'], false);
  assert.equal(R.totalKills(), game.state.kills.onmoraki || 0);
  game.state.kills = { kappa: 3, onmoraki: 4 };
  const boss = new HE.Battle(game, ['baphomet'], true);
  assert.equal(boss.enemies[0].maxHp, world.sc.monsters.baphomet.hp + 28, '7마리 × 4');
  assert.ok(boss.introLines.some(t => t.includes('쓰러뜨린 것 7')));
  // 향으로 물리친 것은 살생이 아니다
  const g2 = newGame(5);
  g2.game.rules.give('incense', 1);
  g2.game.ui.battleCommand = async () => ({ type: 'pacify' });
  await g2.game.battle(['onmoraki'], false);
  assert.equal(g2.game.rules.totalKills(), 0);
  // 엔딩: 살생 0
  const g3 = newGame(6);
  g3.game.rules.setFlag('boss_defeated');
  await g3.game.runEvent('1F', 's').catch(e => { if (!(e instanceof HE.ScriptAbort)) throw e; });
  assert.ok(g3.ui.lines.some(l => l.includes('아무것도 죽이지 않았다')));
  const g4 = newGame(6);
  g4.game.rules.setFlag('boss_defeated'); g4.game.state.kills = { kappa: 6 };
  await g4.game.runEvent('1F', 's').catch(e => { if (!(e instanceof HE.ScriptAbort)) throw e; });
  assert.ok(g4.ui.lines.some(l => l.includes('원은 그 피를 다 받아 마셨다')));
});

test('갓파 증서: 관리 수칙 3번을 읽었으면 접시를 말린 뒤 증서를 받아 종류째 해결 (3층 둘도 사라진다)', async () => {
  const { game, ui } = newGame(7);
  const R = game.rules;
  game.encMode = 'symbol';
  await game.runEvent('4F', 'd');
  assert.ok(R.hasFlag('know_kappa_pledge'));
  const seen = [];
  game.ui.battleCommand = async b => { seen.push(b.commands().map(c => c.type)); return HE.autoBattleCommand(b); };
  const exp0 = game.state.exp;
  assert.equal(await game.battle(['kappa'], false), 'win');
  assert.ok(seen.some(c => c.includes('pledge')) && !seen[0].includes('pledge'), '마른 뒤에만');
  assert.equal(R.isResolved('kappa'), true);
  assert.equal(game.state.resolved.kappa, '증서');
  assert.equal(R.totalKills(), 0);
  assert.equal(game.state.exp - exp0, world.sc.monsters.kappa.resolveExp);
  await game.teleport('3F', 'B', 'W');
  assert.ok(!HE.Wander.live(game).some(w => w.id === 'kappa_pair'), '3층 갓파 둘도 나타나지 않는다');
  assert.equal(await game.battle(['kappa', 'kappa'], false), 'win');
  assert.ok(ui.toasts.some(t => t.includes('해결 (증서)')));
});

test('로쿠로쿠비: 기록지를 읽었으면 목이 나간 사이 몸통을 숨겨 종류째 해결, 3층 고정 전투도 건너뛴다', async () => {
  const { game, ui } = newGame(8);
  const R = game.rules;
  game.state.hp = game.state.maxHp = 999;
  await game.runEvent('3F', 'l');
  assert.ok(R.hasFlag('know_rokurokubi_body'));
  const seen = [];
  game.ui.battleCommand = async b => { seen.push(b.commands().map(c => c.type)); return b.commands().some(c => c.type === 'hide') ? { type: 'hide' } : { type: 'defend' }; };
  assert.equal(await game.battle(['rokurokubi'], false), 'win');
  assert.ok(seen.some(c => c.includes('hide')));
  assert.ok(R.isResolved('rokurokubi'));
  ui.lines.length = 0;
  await game.runEvent('3F', 'o');
  assert.ok(ui.lines.some(l => l.includes('침대는 비어 있다')));
  assert.equal(game.state.battles, 1);
});

test('온모라키 공양: 쪽지를 읽었으면 회복실에서 향을 올려 종류째 해결, 수술실 문이 열린다', async () => {
  const { game, ui } = newGame(9);
  const R = game.rules;
  await game.runEvent('2F', 'o');
  assert.ok(!ui.lines.some(l => l.startsWith('? 향을 올린다')), '쪽지를 모르면 선택지가 없다');
  R.setFlag('know_onmoraki');
  ui.want.push('향을 올린다');
  const exp0 = game.state.exp;
  await game.runEvent('2F', 'o');
  assert.ok(R.isResolved('onmoraki'));
  assert.ok(R.hasFlag('onmoraki_mourned'));
  assert.equal(game.state.exp - exp0, world.sc.monsters.onmoraki.resolveExp);
  R.setFlag('power_on');
  game.state.floor = '2F'; game.state.x = 3; game.state.y = 7;
  assert.ok(R.checkMove('W').ok);
});

test('수술실 돌파: 전원이 들어오면 자동문을 억지로 열 수 있다 — 셋과 싸워 이기면 열리고(해결은 아님), 도망치면 그대로', async () => {
  const { game, ui } = newGame(10);
  const R = game.rules, st = game.state;
  st.floor = '2F'; st.x = 3; st.y = 7; st.dir = 'W';
  // 전원이 없으면 문구만
  await game.perform('fwd');
  assert.equal(ui.battles.length, 0);
  assert.ok(!ui.lines.some(l => l.startsWith('? 문틈')));
  R.setFlag('power_on');
  // 그만둔다: 전투 없음
  await game.perform('fwd');
  assert.ok(ui.lines.some(l => l.startsWith('? 문틈을 억지로')));
  assert.equal(ui.battles.length, 0);
  // 억지로 열고 도망친다: 문은 그대로
  game.ui.battleCommand = async () => ({ type: 'flee' });
  for (let i = 0; i < 8 && !ui.lines.includes('  [전투] 간신히 도망쳤다.'); i++) { ui.want.push('억지로 연다'); await game.perform('fwd'); }
  assert.equal(ui.battles[0], 'onmoraki+onmoraki+onmoraki');
  assert.equal(R.hasFlag('surgery_forced'), false);
  assert.equal(R.checkMove('W').ok, false);
  // 억지로 열고 이긴다: 문이 열리고, 죽인 수가 남고, 온모라키는 해결되지 않는다
  st.hp = st.maxHp = 999; st.atk = 99;
  game.ui.battleCommand = async b => ({ type: 'attack', target: b.enemies.findIndex(e => e.hp > 0) });
  ui.want.push('억지로 연다');
  await game.perform('fwd');
  assert.ok(R.hasFlag('surgery_forced'));
  assert.ok(R.checkMove('W').ok);
  assert.equal(R.isResolved('onmoraki'), false);
  assert.equal(R.totalKills(), 3);
  // 나중에라도 공양하면 종류째 해결할 수 있다
  R.setFlag('know_onmoraki');
  ui.want.push('향을 올린다');
  await game.runEvent('2F', 'o');
  assert.ok(R.isResolved('onmoraki'));
});

test('수술실 돌파: 선향을 피워 보내면 죽이지 않고도 문이 열린다, 동료는 문 앞에서 한마디', async () => {
  const { game, ui } = newGame(11);
  const R = game.rules, st = game.state;
  R.setFlag('power_on'); R.setFlag('nurse_joined'); R.give('incense', 1);
  st.floor = '2F'; st.x = 3; st.y = 7; st.dir = 'W';
  game.ui.battleCommand = async () => ({ type: 'pacify' });
  ui.want.push('억지로 연다');
  await game.perform('examine');   // 조사해도 같다
  assert.ok(ui.lines.some(l => l.includes('억지로 열면 한꺼번에')), '동료가 먼저 경고');
  assert.ok(R.hasFlag('surgery_forced'));
  assert.equal(R.totalKills(), 0);
  assert.equal(R.count('incense'), 0);
  assert.ok(ui.lines.some(l => l.includes('수간호사님이 밤마다 달래던')));
});

test('간호사 동행: 조사·층·전투에 한마디씩 (한 번만), 전투 뒤 확률로 회복, 같이 안 오면 조용', async () => {
  const { game, ui } = newGame(10);
  const R = game.rules;
  const st = game.state;
  // 같이 안 오면 아무 말 없다
  await game.companionSay('event:3F:g');
  assert.equal(ui.lines.length, 0);
  R.setFlag('nurse_joined');
  await game.companionSay('event:3F:g');
  await game.companionSay('event:3F:g');
  assert.equal(ui.lines.filter(l => l.includes('동쪽 병동 문 두 개')).length, 1, '한 번만');
  // 조건부 줄: 조건이 안 맞으면 말하지 않고, 나중에 맞으면 그때 한다
  await game.companionSay('event:2F:l');
  assert.ok(!ui.lines.some(l => l.includes('불이 들어왔어요')));
  R.setFlag('power_on');
  await game.companionSay('event:2F:l');
  assert.ok(ui.lines.some(l => l.includes('불이 들어왔어요')));
  // 전투: 처음 보는 종류에 한마디 (전투 기록), 끝나면 확률 회복
  st.hp = 10;
  let healed = 0;
  for (let i = 0; i < 12; i++) {
    st.hp = 10;
    game.ui.battleCommand = async b => { b.enemies.forEach(e => { e.hp = 0; }); return { type: 'defend' }; };
    await game.battle(['guard'], false);
    if (st.hp > 10) healed++;
  }
  assert.ok(ui.lines.some(l => l.includes('[전투] 간호사: "재단 경비원이에요')));
  assert.equal(ui.lines.filter(l => l.includes('재단 경비원이에요')).length, 1);
  assert.ok(healed > 0 && healed < 12, `12번 중 ${healed}번 회복`);
  assert.ok(ui.toasts.some(t => t.startsWith('간호사: ') && /HP \+\d+/.test(t)));
});

test('벽 그림 오브젝트: 칸은 지나갈 수 있고, 칸 안에서 벽을 마주 봐야 조사된다 (앞 칸에서는 안 된다)', async () => {
  const { game, ui } = newGame();
  const st = game.state;
  // 3F 소화전함 (5,0) 앞면 남쪽 → 북쪽 벽에 붙은 그림
  st.floor = '3F'; game.rules = new HE.Rules(world, st);
  assert.equal(game.rules.isBlockingCell('3F', 5, 0), false, '칸을 막지 않는다');
  st.x = 5; st.y = 0; st.dir = 'N';
  assert.equal(game.frontInfo(), 'object');
  await game.perform('examine');
  assert.ok(ui.lines.some(l => l.includes('소화전함')), '칸 안에서 벽을 보고 조사');
  ui.lines.length = 0;
  st.dir = 'S';
  assert.equal(game.wallObjectAhead(), null, '등지고 있으면 아니다');
  // 앞 칸에서 북쪽을 보면 조사되지 않는다
  st.x = 5; st.y = 1; st.dir = 'N';
  assert.equal(game.frontInfo(), null);
  await game.perform('examine');
  assert.ok(!ui.lines.some(l => l.includes('소화전함')));
  assert.equal(ui.toasts.at(-1), '특별한 것은 없다.');
});

test('전투 연출: 렌더러가 부르는 스프라이트 이름은 모두 data/fx.json에 있고, 배율·프레임 시간이 있다', () => {
  const fs = require('fs'), path = require('path');
  const root = path.join(__dirname, '..');
  const fx = JSON.parse(fs.readFileSync(path.join(root, 'hospital-escape/data/fx.json'), 'utf8'));
  const src = fs.readFileSync(path.join(root, 'src/render.js'), 'utf8');
  const named = new Set([...src.matchAll(/playFx\('(\w+)'/g)].map(m => m[1]));
  for (const n of ['slash', 'blunt', 'shot']) named.add(n);   // enemyEffect가 무기 종류로 고른다
  named.add('ritual'); named.add('seal');   // combat.js가 spell {fx}로 넘긴다
  for (const name of named) {
    const d = fx[name];
    assert.ok(d, `fx.json에 ${name}이 없다`);
    assert.ok(d.scale > 0, `${name}에 화면 배율(scale)이 없다`);
    assert.ok(fs.existsSync(path.join(root, 'hospital-escape', d.image)), `${d.image}이 없다`);
    assert.ok(d.frames.length > 0 && d.frames.every(f => f.length === 5 && f[4] > 0), `${name} 프레임`);
  }
  const combat = fs.readFileSync(path.join(root, 'src/combat.js'), 'utf8');
  for (const m of combat.matchAll(/fx: '(\w+)'/g)) assert.ok(fx[m[1]], `combat.js의 spell ${m[1]}이 fx.json에 없다`);
});

test('효과음: 코드가 부르는 이름은 data/sfx.json 샘플이나 합성음이 있고, 파일이 모두 있다', () => {
  const fs = require('fs'), path = require('path');
  const root = path.join(__dirname, '..');
  const sfx = JSON.parse(fs.readFileSync(path.join(root, 'hospital-escape/data/sfx.json'), 'utf8'));
  const audio = fs.readFileSync(path.join(root, 'src/audio.js'), 'utf8');
  const synth = new Set([...audio.matchAll(/case '([\w]+)'/g)].map(m => m[1]));
  const called = new Set();
  for (const f of fs.readdirSync(path.join(root, 'src'))) {
    const src = fs.readFileSync(path.join(root, 'src', f), 'utf8');
    for (const m of src.matchAll(/(?:play|sfx)\('([\w:]+)'/g)) called.add(m[1]);
  }
  for (const n of ['hit:slash', 'hit:blunt', 'hit:shot', 'spell:ritual', 'spell:seal', 'battle:boss', 'power']) called.add(n);   // 조립해서 부르는 이름
  for (const name of called) {
    const head = name.split(':')[0];
    assert.ok(sfx[name] || sfx[head] || synth.has(head), `${name}: 샘플도 합성음도 없다`);
  }
  for (const [name, d] of Object.entries(sfx)) {
    if (name.startsWith('_')) continue;
    assert.ok(synth.has(name.split(':')[0]), `${name}: 샘플을 못 읽을 때 쓸 합성음이 없다`);
    for (const f of d.files) assert.ok(fs.existsSync(path.join(root, 'hospital-escape', f)), `${f}이 없다`);
  }
});

test('위험 신호: 방향(relDir)과 낮은 HP 정도(lowHpLevel)', () => {
  const st = { x: 5, y: 5, dir: 'N' };
  assert.equal(HE.relDir(st, 5, 3).side, 'front');
  assert.equal(HE.relDir(st, 5, 7).side, 'back');
  assert.equal(HE.relDir(st, 7, 5).side, 'right');
  assert.ok(HE.relDir(st, 7, 5).pan > 0.99 && HE.relDir(st, 3, 5).pan < -0.99);
  assert.equal(HE.relDir({ x: 5, y: 5, dir: 'E' }, 5, 3).side, 'left');   // 동쪽을 보면 북쪽은 왼쪽
  assert.equal(HE.lowHpLevel({ hp: 50, maxHp: 50 }), 0);
  assert.equal(HE.lowHpLevel({ hp: 18, maxHp: 50 }), 0);   // 35% 아래부터
  const mid = HE.lowHpLevel({ hp: 11, maxHp: 50 });
  assert.ok(mid > 0 && mid < 1);
  assert.equal(HE.lowHpLevel({ hp: 5, maxHp: 50 }), 1);
  assert.equal(HE.lowHpLevel({ hp: 0, maxHp: 50 }), 0);    // 쓰러지면 멈춘다
  assert.equal(HE.lowHpLevel({ hp: 3, maxHp: 50, ended: 'escape' }), 0);
  assert.ok(HE.heartBpm(1) > HE.heartBpm(0));
});

test('위험 신호: 떠도는 것의 신호는 온 쪽을 UI에 알린다 (Game.threat)', () => {
  const { game, ui } = newGame();
  const cues = [];
  ui.threatCue = (kind, side) => cues.push([kind, side]);
  const st = game.state;
  const [bx, by] = HE.DV[HE.opposite(st.dir)], [rx, ry] = HE.DV[HE.turnDir(st.dir, 1)];
  game.threat('noise', st.x + bx * 2, st.y + by * 2);
  game.threat('alert', st.x + rx, st.y + ry);
  assert.deepEqual(cues, [['noise', 'back'], ['alert', 'right']]);
});
