// 브라우저 종단 테스트: 실제 페이지(렌더러·UI·입력)를 띄우고, 봇이 키 입력으로 대사·선택지·전투 메뉴를 처리하며
// 타이틀부터 엔딩 화면까지 간다.  실행: node tests/e2e/playthrough.e2e.js [--build]
//   --build 를 주면 dist/hospital-escape.html(단일 파일 빌드)을 file://로 연다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.png': 'image/png' };

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

// 페이지 안에서 도는 봇. 경로 탐색은 tests/helpers.js의 Bot과 같은 방식.
function installBot() {
  const HE = window.HE;
  const { game, ui } = window.__he;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const want = [];
  const log = [];
  const S = () => game.state;

  // 대사·선택지 자동 응답
  async function pump() {
    for (;;) {
      await sleep(40);
      if (ui.overlayKey || !ui.modal) continue;
      const list = ui.el.choices;
      await sleep(170); // UI의 오입력 방지 시간보다 길게
      if (!ui.modal) continue;
      if (list.hidden) { ui.modal.key('Space'); continue; }
      const labels = [...list.children].map(li => li.lastChild.textContent);
      log.push('? ' + ui.el.text.textContent + ' [' + labels.join(' | ') + ']');
      let pick = -1;
      if (game.inBattle) {
        const st = S();
        const items = game.world.sc.items;
        if (labels[0] === '공격') {
          const heal = HE.healItems(game.rules).filter(id => !items[id].revive);
          const charging = game.inBattle.alive().some(e => e.charging);
          pick = st.hp < st.maxHp * 0.4 && heal.length ? 2 : charging ? 1 : 0;
        } else if (labels.at(-1) === '뒤로' && ui.el.text.textContent.startsWith('무엇을')) {
          let best = 0;
          labels.forEach((l, i) => { if (l.startsWith('진통제')) best = i; });
          pick = best;
        } else pick = 0;
      } else {
        for (let w = 0; w < want.length && pick < 0; w++) {
          const i = labels.findIndex(l => l.startsWith(want[w]));
          if (i >= 0) { pick = i; want.splice(w, 1); }
        }
        if (pick < 0) pick = labels.length - 1; // 그만둔다
      }
      ui.modal.key('Digit' + (pick + 1));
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
  async function act(a) { await idle(); game.input(a, false); await sleep(20); await idle(); }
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
      const fl = game.rules.floor, spots = [];
      for (const d of HE.DIRS) { const [dx, dy] = HE.DV[d]; const ax = x - dx, ay = y - dy; if (fl.inBounds(ax, ay) && !fl.isSolid(ax, ay) && fl.edge(ax, ay, d) !== '#') spots.push([ax, ay, d]); }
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
  else { srv = await serve(); url = `http://127.0.0.1:${srv.address().port}/index.html`; }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('he-options-v1', JSON.stringify({ anim: false, sound: false, dither: true })); } catch (e) { /* 무시 */ } });
  await page.goto(url);
  await page.waitForFunction(() => window.__he && window.__he.ui.overlayKey);
  await page.evaluate(installBot);
  await page.waitForTimeout(500); // 타이틀 카드의 오입력 방지 시간
  await page.keyboard.press('Enter'); // 처음부터
  await page.waitForFunction(() => !window.__he.ui.overlayKey, null, { timeout: 5000 });
  const t0 = Date.now();
  const steps = [
    ['examineAt', 11, 7], ['examineAt', 9, 11], ['examineAt', 5, 7], ['examineAt', 0, 2], ['goto', 0, 5, '3층으로'],
    ['examineAt', 0, 8, '같이 나가자'], ['examineAt', 3, 8], ['examineAt', 5, 5, '기록한다'], ['examineAt', 6, 8], ['goto', 11, 5, '2층으로'],
    ['examineAt', 9, 0], ['examineAt', 0, 3, '올린다'], ['examineAt', 5, 8], ['examineAt', 6, 6], ['examineAt', 6, 11],
    ['goto', 5, 4, '4F'], ['examineAt', 2, 0, '0413'], ['goto', 5, 3], ['goto', 5, 4, '1F'],
    ['examineAt', 0, 2], ['examineAt', 11, 4], ['examineAt', 11, 8, '누른다'], ['examineAt', 7, 3, '기록한다'],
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
