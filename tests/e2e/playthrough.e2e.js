// 브라우저 종단 테스트: 실제 페이지(렌더러·UI·입력)를 띄우고, 봇이 키 입력으로 대사·선택지·전투 메뉴를 처리하며
// 타이틀부터 엔딩 화면까지 간다.  실행: node tests/e2e/playthrough.e2e.js [--build | --artifact]
//   --build 를 주면 dist/hospital-escape.html(단일 파일 빌드)을 file://로 연다.
//   --artifact 를 주면 dist/hospital-escape.artifact/(아티팩트에 올리는 폴더)를 로컬 서버로 연다.
//   --anim 을 주면 이동·회전·문 애니메이션을 켠다.
//   --touch 를 주면 휴대폰 화면에서 조작 패드와 터치로만 조작한다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.png': 'image/png' };

function serve(dir) {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
      if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

// 페이지 안에서 도는 봇. 경로 탐색은 tests/helpers.js의 Bot과 같은 방식.
// 조작은 실제 입력 경로로만 한다: 키보드 모드는 document에 keydown 이벤트,
// 터치 모드는 조작 패드 버튼에 pointerdown/up, 선택지는 항목 클릭.
function installBot(touch) {
  const HE = window.HE;
  const { game, ui } = window.__he;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const want = [];
  const log = [];
  const S = () => game.state;
  const PAD = { fwd: 'ArrowUp', back: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', strafeL: 'KeyQ', strafeR: 'KeyE', examine: 'Space' };
  const press = code => {
    const btn = touch && document.querySelector(`#pad button[data-key="${code}"]`);
    if (btn) {
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
      btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
    } else {
      document.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
    }
  };
  const pickChoice = i => {
    const li = ui.el.choices.children[i];
    if (touch && li) li.click(); else press('Digit' + (i + 1));
  };

  // 대사·선택지 자동 응답
  let statPicks = 0;
  async function pump() {
    for (;;) {
      await sleep(40);
      // 환자 기록 차트 (수술 준비 회상): 이름을 치고 성별을 고르고 기록한다
      const chart = document.querySelector('#overlay form.chart');
      if (chart) {
        await sleep(350);
        const name = chart.elements.name;
        if (touch) name.focus();
        name.value = '시험';
        // 성별은 셋 (남·여·미상): 터치는 미상을 누르고, 키보드는 남에서 오른쪽 화살표 두 번
        if (touch) chart.querySelector('button.sex[data-sex="U"]').click();
        else { chart.querySelector('button.sex[data-sex="M"]').focus(); press('Space'); press('ArrowRight'); press('ArrowRight'); }
        await sleep(60);
        const ok = chart.querySelector('button[type=submit]');
        if (touch) ok.click(); else { ok.focus(); press('Enter'); }
        await sleep(100);
        continue;
      }
      if (ui.overlayKey || !ui.modal) continue;
      const list = ui.el.choices;
      await sleep(170); // UI의 오입력 방지 시간보다 길게
      if (!ui.modal) continue;
      if (list.hidden) { press('Space'); continue; }
      const labels = [...list.children].map(li => li.lastChild.textContent);
      log.push('? ' + ui.el.text.textContent + ' [' + labels.join(' | ') + ']');
      let pick = -1;
      if (game.inBattle) {
        // 판단은 테스트용 자동 전투에 맡기고, 그 결정을 화면의 선택지로 고른다
        const b = game.inBattle;
        const cmd = HE.autoBattleCommand(b);
        const text = ui.el.text.textContent;
        if (text.startsWith('누구를')) pick = Math.max(0, b.alive().indexOf(b.enemies[cmd.target]));
        else if (text.startsWith('무엇을')) pick = Math.max(0, HE.healItems(game.rules).indexOf(cmd.id));
        else {
          pick = Math.max(0, b.commands().findIndex(c => c.type === cmd.type));
          // 처음 나온 특별 명령의 '새' 표시를 기록한다 (써 본 뒤에는 사라져야 한다)
          const fresh = [...list.children].filter(li => li.classList.contains('new')).map(li => li.lastChild.textContent);
          (window.__freshLog = window.__freshLog || []).push({ fresh, pick: cmd.type });
        }
      } else if (ui.el.text.textContent.startsWith('능력치')) {
        pick = statPicks++ % labels.length;   // 레벨업 점수는 돌아가며 골고루
      } else {
        for (let w = 0; w < want.length && pick < 0; w++) {
          const i = labels.findIndex(l => l.startsWith(want[w]));
          if (i >= 0) { pick = i; want.splice(w, 1); }
        }
        if (pick < 0) pick = labels.length - 1; // 그만둔다
      }
      pickChoice(pick);
    }
  }

  // 엔딩 카드는 사람이 누를 때까지 떠 있으므로 끝난 게임은 대기하지 않는다
  const idle = async () => { while ((game.busy || ui.modal || ui.overlayKey) && !S().ended) await sleep(30); };

  function canStep(x, y, d) {
    const st = S(); const sx = st.x, sy = st.y;
    st.x = x; st.y = y;
    const r = game.rules.checkMove(d);
    st.x = sx; st.y = sy;
    if (r.ok) return [r.nx, r.ny, 1];
    if (r.unlock) { const [dx, dy] = HE.DV[d]; return [x + dx, y + dy, 2]; }
    return null;
  }
  function plan(goal) {
    const st = S(), key = (x, y) => x + ',' + y;
    const dist = new Map([[key(st.x, st.y), 0]]), prev = new Map(), open = [[0, st.x, st.y]];
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [c, x, y] = open.shift();
      if (goal(x, y)) { const p = []; let k = key(x, y); while (prev.has(k)) { const [pk, d] = prev.get(k); p.unshift(d); k = pk; } return p; }
      for (const d of HE.DIRS) {
        const n = canStep(x, y, d); if (!n) continue;
        const e = game.rules.eventAt(st.floor, n[0], n[1]);
        const nc = c + n[2] + (e && e.ev.trigger === 'step' && !goal(n[0], n[1]) ? 60 : 0);
        if (nc < (dist.get(key(n[0], n[1])) ?? Infinity)) { dist.set(key(n[0], n[1]), nc); prev.set(key(n[0], n[1]), [key(x, y), d]); open.push([nc, n[0], n[1]]); }
      }
    }
    return null;
  }
  async function act(a) { await idle(); press(PAD[a]); await sleep(20); await idle(); }
  async function face(d) { while (S().dir !== d) await act(HE.turnDir(S().dir, 1) === d ? 'right' : 'left'); }
  async function walk(goal, label) {
    const f = S().floor;
    for (let i = 0; i < 400; i++) {
      await idle();
      if (S().floor !== f || S().ended || goal(S().x, S().y)) return;
      const p = plan(goal);
      if (!p) throw new Error('길 없음 ' + label);
      await face(p[0]);
      await act('fwd');
    }
    throw new Error('도착 실패 ' + label);
  }
  window.__bot = {
    log, want,
    async goto(x, y, ...w) { want.push(...w); await walk((a, b) => a === x && b === y, `goto ${x},${y}`); await idle(); },
    async examineAt(x, y, ...w) {
      const spots = game.rules.examineSpots(S().floor, x, y);
      await walk((a, b) => spots.some(s => s[0] === a && s[1] === b), `examine ${x},${y}`);
      await face(spots.find(s => s[0] === S().x && s[1] === S().y)[2]);
      want.push(...w);
      await act('examine');
      await idle();
    },
  };
  pump();
}

async function main() {
  const useBuild = process.argv.includes('--build');
  let srv = null, url;
  if (useBuild) url = 'file://' + path.join(ROOT, 'dist', 'hospital-escape.html');
  else {
    const dir = process.argv.includes('--artifact') ? path.join(ROOT, 'dist', 'hospital-escape.artifact') : ROOT;
    srv = await serve(dir); url = `http://127.0.0.1:${srv.address().port}/index.html`;
  }
  // --touch: 휴대폰처럼 조작 패드와 선택지 터치로만 조작
  const touch = process.argv.includes('--touch');
  const browser = await chromium.launch();
  const ctx = await browser.newContext(touch ? devices['iPhone 13'] : { viewport: { width: 960, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // --anim: 이동·문 애니메이션을 켠 채로 (느리지만 실제 플레이와 같은 흐름)
  const anim = process.argv.includes('--anim');
  await page.addInitScript(a => { try { localStorage.clear(); localStorage.setItem('he-options-v1', JSON.stringify({ anim: a, sound: false, dither: true })); } catch (e) { /* 무시 */ } }, anim);
  await page.goto(url);
  await page.waitForFunction(() => window.__he && window.__he.ui.overlayKey);
  await page.evaluate(installBot, touch);
  // 회상 컷씬: 장면이 켜진 동안 대사 머리가 '기억'인지(프롤로그는 머리 없음), 어떤 장면이 나왔는지 기록한다.
  //   프롤로그는 팔찌·상태 줄·조작 패드가 숨은 채(시네마 모드)인지, 대사가 몇 줄 떴는지도
  await page.evaluate(() => {
    const { game, ui } = window.__he;
    window.__fb = {};
    const hidden = sel => { const el = document.querySelector(sel); return !el || getComputedStyle(el).visibility === 'hidden' || el.offsetParent === null; };
    setInterval(() => {
      const s = game.scene;
      if (s && s.type === 'flashback' && s.beat > 0) {
        const f = (window.__fb[s.shot] = window.__fb[s.shot] || { beats: 0, memoryHead: true, texts: [] });
        f.beats = Math.max(f.beats, s.beat);
        const head = ui.el.head && ui.el.head.textContent;
        if (ui.modal && head && head !== (s.memory === false ? '' : '기억')) f.memoryHead = false;
        const tx = ui.modal && ui.el.text.textContent;
        if (tx && !f.texts.includes(tx)) f.texts.push(tx);
        if (game.inPrologue) f.cinema = f.cinema !== false && hidden('.topbar') && hidden('.status') && hidden('#pad');
      }
    }, 30);
  });
  // 프롤로그는 대사가 저절로 넘어간다: 시험에서는 빨리 (줄마다 시간의 0.15배)
  await page.evaluate(() => { window.__he.ui.autoScale = 0.15; });
  await page.waitForTimeout(500); // 타이틀 카드의 오입력 방지 시간
  // 타이틀: 뒤의 1인칭 화면·팔찌가 비치지 않는다. 컷씬 생략 비밀 스위치(S·K·I·P)는 켜졌다 꺼진다 (켜 둔 채 시작하면 프롤로그가 없다)
  const sk = async () => { for (const k of ['s', 'k', 'i', 'p']) await page.keyboard.press(k); return page.evaluate(() => [window.__he.game.skipCuts, !document.querySelector('#overlay .dev-skip').hidden]); };
  const tl = await page.evaluate(() => [document.getElementById('app').classList.contains('titling'), getComputedStyle(document.querySelector('.topbar')).visibility]);
  const sOn = await sk(), sOff = await sk();
  if (tl.join() !== 'true,hidden' || sOn.join() !== 'true,true' || sOff.join() !== 'false,false') {
    console.error('타이틀 화면·컷씬 생략 스위치', JSON.stringify({ tl, sOn, sOff })); process.exit(1);
  }
  // 시작을 누른 첫 프레임부터 병실 화면이 비치지 않아야 한다: 검은 막이 다 덮였거나 이미 프롤로그 장면 (연출을 끄면 막이 곧바로 걷힌다)
  await page.evaluate(() => {
    const o = document.getElementById('overlay'), v = document.getElementById('veil');
    window.__startVeil = null;
    const tick = () => { if (o.hidden) { const s = window.__he.game.scene; window.__startVeil = getComputedStyle(v).opacity === '1' ? 'veil' : s && s.type === 'flashback' ? 'scene' : getComputedStyle(v).opacity; return; } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  if (touch) await page.tap('#overlay .btn.primary'); // 처음부터
  else await page.keyboard.press('Enter');
  await page.waitForFunction(() => !window.__he.ui.overlayKey, null, { timeout: 5000 });
  await page.waitForFunction(() => window.__startVeil != null, null, { timeout: 5000 });
  const sv = await page.evaluate(() => window.__startVeil);
  if (sv !== 'veil' && sv !== 'scene') { console.error('시작 직후 병실 화면이 비친다 (막 불투명도)', sv); process.exit(1); }
  console.log(`시작 첫 프레임: ${sv === 'veil' ? '검은 막' : '프롤로그 장면'}`);
  // 프롤로그 (일상 → 쓰러짐): 입력 없이 끝까지. 봇이 그동안 확인 키를 계속 눌러도 줄이 넘어가지 않아야 한다
  const p0 = Date.now();
  await page.waitForFunction(() => window.__fb.prologue && !window.__he.game.inPrologue, null, { timeout: 90000 });
  const pro = await page.evaluate(() => {
    const sc = window.__he.world.sc, lines = sc.prologue.filter(c => 'text' in c).map(c => c.text);
    return { f: window.__fb.prologue, lines: lines.length, min: lines.reduce((a, t) => a + window.HE.autoLineMs(t), 0) * 0.15, app: document.getElementById('app').className };
  });
  const pms = Date.now() - p0;
  console.log(`프롤로그: ${pro.f.texts.length}/${pro.lines}줄, ${(pms / 1000).toFixed(1)}초 (최소 ${(pro.min / 1000).toFixed(1)}초), 시네마 ${pro.f.cinema}`);
  if (pro.f.texts.length !== pro.lines || pro.f.beats !== pro.lines || !pro.f.cinema || !pro.f.memoryHead || pms < pro.min * 0.9 || /cinema/.test(pro.app)) {
    console.error('프롤로그가 제대로 흐르지 않았다', JSON.stringify(pro)); process.exit(1);
  }
  // 처음 화면: 침대를 마주 보고 깨어나 조사 힌트가 뜬다 (키보드는 키 이름까지)
  const wantHint = touch ? '무언가 있다 ▸ 조사' : '무언가 있다 ▸ 조사 [Space]';
  await page.waitForFunction(w => { const { game, ui } = window.__he; return !ui.modal && !game.busy && ui.el.text.textContent === w; }, wantHint, { timeout: 15000 })
    .catch(async () => { console.error('처음 화면 조사 힌트', JSON.stringify(await page.evaluate(() => [window.__he.ui.el.text.textContent, window.__he.game.state.dir]))); process.exit(1); });
  console.log(`처음 화면 힌트: ${wantHint}`);
  const t0 = Date.now();
  const steps = [
    ['examineAt', 11, 7], ['examineAt', 9, 11], ['examineAt', 5, 7], ['examineAt', 0, 2], ['examineAt', 9, 0], ['goto', 0, 5, '3층으로'],
    ['examineAt', 0, 8, '같이 나가자'], ['examineAt', 3, 8], ['examineAt', 5, 5, '기록한다'], ['examineAt', 6, 8],
    ['examineAt', 0, 2], ['examineAt', 6, 11], ['examineAt', 5, 0], ['goto', 11, 5, '2층으로'],
    ['examineAt', 9, 0], ['examineAt', 2, 0], ['examineAt', 0, 3, '올린다'], ['examineAt', 11, 9, '향을 올린다'], ['examineAt', 5, 8], ['examineAt', 6, 6], ['examineAt', 6, 11], ['examineAt', 0, 3],
    ['goto', 5, 4, '4F'], ['examineAt', 2, 0, '0413'], ['goto', 5, 3], ['goto', 5, 4, '1F'],
    ['examineAt', 0, 2], ['examineAt', 11, 4], ['examineAt', 11, 8, '누른다', '내린다'], ['examineAt', 7, 3, '기록한다'],
    ['goto', 5, 10], ['goto', 5, 11],
  ];
  for (const [fn, ...args] of steps) {
    await Promise.race([
      page.evaluate(([fn, args]) => window.__bot[fn](...args), [fn, args]),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`시간 초과: ${fn} ${args.join(' ')}`)), 60000)),
    ]).catch(async e => {
      const dbg = await page.evaluate(() => ({ st: (({ floor, x, y, dir, hp, items, flags }) => ({ floor, x, y, dir, hp, items, flags }))(window.__he.game.state), busy: window.__he.game.busy, modal: !!window.__he.ui.modal, text: window.__he.ui.el.text.textContent, log: window.__bot.log.slice(-8) }));
      console.error(JSON.stringify(dbg, null, 1).slice(0, 2500));
      throw e;
    });
    const st = await page.evaluate(() => { const s = window.__he.game.state; return `${s.floor} (${s.x},${s.y}) HP ${s.hp}/${s.maxHp} Lv${s.lv}`; });
    console.log(`  ${fn} ${args.join(' ')} → ${st}`);
  }
  await page.waitForFunction(() => document.querySelector('#overlay .card h2'), null, { timeout: 15000 });
  const card = await page.$eval('#overlay .card', el => el.innerText.replace(/\s+/g, ' '));
  const sealed = await page.evaluate(() => window.__he.game.rules.hasFlag('baphomet_sealed'));
  console.log('보스 결말:', sealed ? '봉인' : '격퇴');
  // 플레이 테스트 기록이 엔딩 화면에 보이고, 4개 층 모두 기록됐는지
  const pt = await page.evaluate(() => { const s = window.__he.game.playtest.snapshot(); return { floors: Object.keys(s.floors), battles: s.totals.battles, bow: s.commands.bow || 0, clues: s.clues.length, ending: s.ending && s.ending.id }; });
  console.log('플레이 기록:', JSON.stringify(pt));
  if (!/플레이 시간/.test(card) || pt.floors.length !== 4 || pt.ending !== 'escape') { console.error('플레이 기록이 비었다'); process.exit(1); }
  // 처음 나온 특별 명령은 '새' 표시가 붙고, 한 번 쓰면 다시 붙지 않는다 (첫 갓파의 인사)
  const fl = await page.evaluate(() => window.__freshLog || []);
  const bowAt = fl.findIndex(m => m.pick === 'bow');
  const freshBow = fl.slice(0, bowAt + 1).some(m => m.fresh.includes('인사')), staleBow = fl.slice(bowAt + 1).some(m => m.fresh.includes('인사'));
  console.log(`'새' 표시: ${[...new Set(fl.flatMap(m => m.fresh))].join(', ') || '없음'} (인사를 쓴 뒤 다시 붙음: ${staleBow})`);
  if (bowAt < 0 || !freshBow || staleBow) { console.error('특별 명령의 새 표시', JSON.stringify(fl.slice(0, 12))); process.exit(1); }
  // 시나리오에 적힌 그림(몬스터 기본·상태별, 빌보드)은 PNG로 바뀌어 있어야 한다 (임시 그림 그대로면 실패)
  const art = await page.evaluate(() => {
    const sc = window.__he.world.sc, A = window.HE.Art, out = [];
    for (const [id, m] of Object.entries(sc.monsters)) {
      if (m.image) out.push([id, !!A.monster(id).image]);
      for (const st of Object.keys(m.images || {})) out.push([`${id}@${st}`, !!A.monster(id, st).image && A.monster(id, st) !== A.monster(id)]);
    }
    for (const [model, sp] of Object.entries(sc.sprites || {})) if (sp.image) out.push([`빌보드 ${model}`, !!A.sprite(model).image]);
    return out;
  });
  console.log('그림:', art.map(([id, ok]) => `${id} ${ok ? 'PNG' : '임시'}`).join(', '));
  if (!art.length || art.some(([, ok]) => !ok)) { console.error('그림을 읽지 못했다'); process.exit(1); }
  // 되찾는 기억 셋이 컷씬으로 나왔는지 (이송 → 수술 준비 → 이상 반응), 끝난 뒤에는 장면이 남지 않았는지
  const fb = await page.evaluate(() => ({ seen: window.__fb, scene: window.__he.game.scene && window.__he.game.scene.type }));
  console.log('회상 컷씬:', JSON.stringify(fb.seen));
  const want = { gurney: 3, procedure: 6, anomaly: 11 };
  if (Object.entries(want).some(([k, n]) => !fb.seen[k] || fb.seen[k].beats < n || !fb.seen[k].memoryHead) || fb.scene === 'flashback') {
    console.error('회상 컷씬이 다 나오지 않았다'); process.exit(1);
  }
  // 수술 준비 회상의 차트에 적은 환자 기록이 남고, 화면 전체를 덮는 막은 걷혀 있다
  const prof = await page.evaluate(() => ({ p: window.__he.game.state.profile, veil: document.getElementById('veil').classList.contains('on') }));
  console.log('환자 기록:', JSON.stringify(prof.p));
  if (!prof.p || prof.p.name !== '시험' || prof.p.sex !== 'U' || 'age' in prof.p || prof.veil) { console.error('환자 기록 차트가 제대로 적히지 않았다'); process.exit(1); }
  await page.screenshot({ path: path.join(ROOT, 'dist', 'e2e-ending.png') }).catch(() => {});
  console.log('엔딩 화면:', card);
  console.log(`걸린 시간 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  await browser.close();
  if (srv) srv.close();
  if (errors.length) { console.error('콘솔 오류:\n' + errors.join('\n')); process.exit(1); }
  if (!/탈출/.test(card)) { console.error('엔딩에 도달하지 못함'); process.exit(1); }
  console.log('✓ 브라우저에서 타이틀부터 엔딩까지 진행됨');
}

main().catch(e => { console.error(e); process.exit(1); });
