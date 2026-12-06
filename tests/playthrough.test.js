// 실제 엔진(Game + Rules + 전투)을 봇으로 조작해서 README "진행 순서"대로 엔딩까지 간다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWorld, makeGame, Bot } = require('./helpers');

const world = loadWorld();
const HE = globalThis.HE;

// surgery: 'mourn'(회복실 공양) | 'force'(공양 없이 — 수간호사 사물함도 열지 않고 — 네일건으로 수술실 문을 돌파)
async function playthrough(seed, { withSafe = true, nurse = '같이 나가자', encMode = 'random', surgery = 'mourn' } = {}) {
  const { game, ui } = makeGame(world, seed, { encMode });
  const bot = new Bot(game, ui);
  const st = game.state;

  // 4F 폐쇄 병동
  await bot.examineAt(11, 7);                       // 침대 → 머리핀
  assert.ok(game.rules.hasItem('hairpin'));
  await bot.examineAt(9, 11);                       // 소독실 붕대
  await bot.examineAt(5, 7);                        // 실험 기록 (실험실을 지나며 첫 전투)
  assert.ok(game.rules.hasSelf('4F', 'b', 'done'), '실험실 첫 전투');
  await bot.examineAt(0, 2);                        // 휴게실 진통제
  await bot.examineAt(9, 0);                        // 수술 준비실 카트 → 링거대
  assert.equal(st.equip.melee, 'iv_pole');
  await bot.goto(0, 5, '3층으로 내려간다');
  assert.equal(st.floor, '3F');

  // 3F 입원 병동
  await bot.examineAt(0, 8, nurse);                 // 간호사 → 간호사실 열쇠
  await bot.examineAt(3, 8);                        // 사물함 → 카드키 Lv1
  assert.ok(game.rules.hasItem('card_lv1'));
  await bot.examineAt(5, 5, '기록한다');             // 세이브
  assert.ok(game.saveStore.exists());
  await bot.examineAt(6, 8);                        // 간호사실 약품 선반 → 수간호사 사물함 열쇠
  // 서브퀘스트: 아이 그림 → 곰인형 열쇠 → 소화전함 도끼 (로쿠로쿠비의 약점)
  await bot.examineAt(0, 2);
  await bot.examineAt(6, 11);
  await bot.examineAt(5, 0);
  assert.equal(st.equip.melee, 'fire_axe');
  await bot.goto(11, 5, '2층으로 내려간다');
  assert.equal(st.floor, '2F');

  // 2F 수술·검사 구역
  await bot.examineAt(9, 0);                        // 의국 메모 (경비 암호)
  if (surgery === 'mourn') {
    await bot.examineAt(2, 0);                      // 수간호사 사물함 → 선향 (온모라키)
    assert.ok(game.rules.hasItem('incense'));
  }
  await bot.examineAt(0, 3, '올린다');               // 발전기
  assert.ok(game.rules.hasFlag('power_on'));
  assert.equal(game.rules.isDark('2F', 0, 3), false);
  if (surgery === 'mourn') {
    await bot.examineAt(11, 9, '향을 올린다');        // 회복실 공양 → 온모라키 해결, 수술실 문
    assert.ok(game.rules.isResolved('onmoraki'));
  }
  await bot.examineAt(6, 11);                       // 공급실 → 방전된 네일건
  await bot.examineAt(0, 3);                        // 발전기 충전 단자 → 네일건
  assert.equal(st.equip.gun, 'nailgun');
  if (surgery === 'force') {
    // 수술실 서쪽 자동문 앞에서 억지로 연다 (지면 도망쳤다가 다시)
    for (let i = 0; i < 8 && !game.rules.hasFlag('surgery_forced'); i++) {
      await bot.goto(2, 7);
      await bot.face('E');
      ui.want.push('억지로 연다');
      await game.perform('fwd');
      bot.check();
    }
    assert.ok(game.rules.hasFlag('surgery_forced'), '수술실 돌파');
    assert.equal(game.rules.isResolved('onmoraki'), false);
  }
  await bot.examineAt(5, 8);                        // 카드키 Lv2
  await bot.examineAt(6, 6);                        // 비밀번호
  assert.ok(game.rules.hasItem('card_lv2'));

  if (withSafe) {
    // 선택: 엘리베이터로 4F 금고에 되돌아갔다 오기
    await bot.goto(5, 4, '4F');
    assert.equal(st.floor, '4F');
    await bot.examineAt(2, 0, '0413');
    assert.ok(game.rules.hasItem('research_log'));
    await bot.goto(5, 3);
    await bot.goto(5, 4, '1F');
  } else {
    await bot.goto(5, 4, '1F');
  }
  assert.equal(st.floor, '1F');

  // 1F 로비
  await bot.examineAt(0, 2);                        // 약국
  await bot.examineAt(11, 4);                       // 구급함 → 아드레날린
  await bot.examineAt(11, 8, '누른다', '내린다');     // 경비실 제어반 → 셔터, 소환진 조명
  assert.ok(game.rules.hasFlag('lobby_shutter_open'));
  await bot.examineAt(7, 3, '기록한다');             // 공중전화
  await bot.goto(5, 10);                            // 보스전
  assert.ok(game.rules.hasFlag('boss_defeated'), '바포메트 격파');
  await bot.goto(5, 11);                            // 정문
  return { game, ui };
}

test('처음부터 엔딩까지 (간호사 동행 + 금고)', async () => {
  const { game, ui } = await playthrough(20261127);
  assert.deepEqual(ui.endings, ['escape']);
  assert.equal(game.state.ended, 'escape');
  const tail = ui.lines.slice(-4).join('\n');
  assert.match(ui.lines.slice(-8).join('\n'), /간호사가 당신의 손을 잡는다/);
  assert.match(ui.lines.slice(-8).join('\n'), /실험 기록 원본/);
  // 의례(수술실 원)와 기록 원본을 다 모았으면 봉인으로 끝낸다
  assert.ok(game.rules.hasFlag('baphomet_sealed'), '봉인 결말');
  assert.match(ui.lines.slice(-8).join('\n'), /412라는 숫자가 지워져/);
  assert.ok(game.rules.hasJournal('ritual_words') && game.rules.hasJournal('seal_method'));
  // 수술의 기억은 3층 도착 → 2층 전원 복구 → 수술대 순서로 돌아온다
  const recall = ['응급 입원, 신원 미확인', 'B형 검체 준비됐습니다', '원인을 확인할 수 없습니다'].map(s => ui.lines.findIndex(t => t.includes(s)));
  assert.ok(recall.every((i, k) => i >= 0 && (k === 0 || i > recall[k - 1])), `기억 회상 순서 ${recall}`);
  assert.ok(['recall_admission', 'recall_procedure', 'recall_anomaly'].every(id => game.rules.hasJournal(id)));
  // 수술대 회상: 치환이 시작되고 → 플레이어가 손가락을 움직이고(개입, 회상 속 선택) → 치환이 실패한다
  const fail = ['인격 치환, 개시합니다', '? 그때 — 아주 먼 곳에서', '> 손가락을 움직인다', '손가락이 — 움직인다', '운동 반응이 있습니다',
    '치환 실패', '수술은 실패했다'].map(s => ui.lines.findIndex(t => t.includes(s)));
  assert.ok(fail.every((i, k) => i >= 0 && (k === 0 || i > fail[k - 1])), `개입 → 치환 실패 순서 ${fail}`);
  assert.match(game.state.journal.find(j => j.id === 'recall_anomaly').text, /손가락이 움직였다.*치환 실패.*수술은 실패했다/);
  // 성별(봇은 여): 바포메트가 차트의 성별로 그릇을 부른다
  const bossAt = ui.lines.findIndex(t => t.includes('너는 아직 완성되지 않았다'));
  assert.ok(bossAt >= 0 && ui.lines[bossAt + 1] === '"여자의 몸이라. …반쪽짜리 그릇이로군."', ui.lines[bossAt + 1]);
  // 수술 준비 회상에서 간호사의 차트에 환자 기록을 적고(봇은 MockUI.chart), 그 이름을 다시 읽는다
  assert.deepEqual(game.state.profile, { name: '시험', sex: 'F' });
  const chartAt = ui.lines.findIndex(t => t.includes('"시험. 여성."'));
  // 수술 순서: 환자 확인(차트) → 해마 바이패스 → 인격 잔존율 → 검체
  const order = ['수술 전 환자 기록, 확인하겠습니다', '"시험. 여성."', '해마 바이패스 완료', '인격 잔존율', 'B형 검체 준비됐습니다'].map(s => ui.lines.findIndex(t => t.includes(s)));
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])) && chartAt === order[1], `수술 준비 회상 순서 ${order}`);
  assert.match(game.state.journal.find(j => j.id === 'recall_procedure').text, /"시험\. 여성\."/);
  // 봉인 결말: 412가 지워지고 이름이 돌아온다
  if (game.rules.hasFlag('baphomet_sealed')) assert.ok(ui.lines.includes('…시험. 그 이름이 다시 떠오른다.'), '봉인 결말의 이름');
  if (game.rules.hasFlag('saw_patient_list')) assert.ok(ui.lines.includes('4층 환자 명단의 검게 칠한 412번 이름 칸이 떠오른다.'), '회상 뒤 명단을 떠올림');
  assert.equal(game.state.journal.find(j => j.id === 'recall_admission').floor, '3F', '계단을 내려선 뒤의 기록은 도착한 층');
  assert.equal(ui.lines.filter(t => t.includes('응급 입원, 신원 미확인')).length, 1, '4층에 되돌아갔다 와도 한 번만');
  // 결말 뒤 이야기의 복선은 한 줄만, 엔딩 바로 앞에
  assert.match(ui.lines[ui.lines.length - 1], /그림자 하나가 잠깐 녹아 흐르는/);
  assert.ok(ui.battles.includes('kappa'));
  assert.ok(ui.battles.includes('baphomet'));
});

test('혼자 탈출 (금고 없이)', async () => {
  const { game, ui } = await playthrough(7, { withSafe: false, nurse: '여기 숨어' });
  assert.deepEqual(ui.endings, ['escape']);
  assert.equal(game.rules.hasFlag('baphomet_sealed'), false);
  const tail = ui.lines.slice(-3).join('\n');
  assert.match(tail, /혼자서 정문을 밀고 나간다/);
  assert.doesNotMatch(tail, /실험 기록 원본/);
});

test('공양 대신 돌파: 사물함을 열지 않고 네일건으로 수술실 문을 억지로 열어 끝까지', async () => {
  const failures = [];
  for (let seed = 400; seed < 410; seed++) {
    try {
      const { game, ui } = await playthrough(seed, { withSafe: false, surgery: 'force', encMode: seed % 2 ? 'random' : 'symbol' });
      if (ui.endings[0] !== 'escape') failures.push(seed);
      assert.ok(game.rules.totalKills() >= 3, '수술실의 셋');
    } catch (e) {
      failures.push(`${seed}: ${e.message.split('\n')[0]}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('실루엣 인카운트: 여러 시드에서 끝까지 살아남고, 실제로 부딪힌다', async () => {
  const failures = [];
  let hits = 0;
  for (let seed = 300; seed < 330; seed++) {
    try {
      const { game, ui } = await playthrough(seed, { withSafe: seed % 2 === 0, encMode: 'symbol' });
      if (ui.endings[0] !== 'escape') failures.push(seed);
      hits += ui.lines.filter(l => /나타났다!/.test(l)).length;
      // 랜덤 인카운트 표의 조합이 나왔다면 떠도는 것과 부딪힌 것뿐이다
      assert.ok(Object.values(game.state.wanderers).flat().length > 0);
    } catch (e) {
      failures.push(`${seed}: ${e.message.split('\n')[0]}`);
    }
  }
  assert.deepEqual(failures, []);
  assert.ok(hits > 30 * 2, `전투 ${hits}회`);   // 갓파는 첫 전투에서 증서로, 온모라키는 공양으로 해결되므로 줄었다
});

test('여러 시드에서 자동 전투로 끝까지 살아남는다 (밸런스 점검)', async () => {
  const failures = [];
  for (let seed = 100; seed < 130; seed++) {
    try {
      const { ui } = await playthrough(seed, { withSafe: seed % 2 === 0 });
      if (ui.endings[0] !== 'escape') failures.push(seed);
    } catch (e) {
      failures.push(`${seed}: ${e.message.split('\n')[0]}`);
    }
  }
  assert.deepEqual(failures, []);
});
