// 회상 컷씬 콘티 판: 지금 엔진이 컷(회상 속 대사)마다 그리는 화면을 대사와 함께 한 장에 붙인다. 프롤로그(이벤트 화면)도.
// 장면 정의에 cuts가 있으면(프롤로그) 같은 컷 번호의 대사를 한 칸에 묶는다.
// ChatGPT에 그림을 부탁할 때 구도 참고로 올린다 (부탁서 hospital-escape/art/requests/). 그림을 넣은 뒤에는 컷이 대사와 맞는지 보는 확인 판.
//   실행: node tools/storyboard.js [출력 폴더]   (기본 hospital-escape/art/storyboard)
// 대사는 scenario.json에서 {"flashback": "장면"} … {"flashback": false} 사이의 text를 그대로 읽는다.
// 화면은 엔진 후처리(바랜 색·입자·흰빛)를 입히기 전의 원본 — 그림도 보통 색으로 그리게.
// flashbacks.<장면>.image가 있으면 그 그림이 찍힌다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'hospital-escape', 'art', 'storyboard'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.png': 'image/png' };
const NAMES = { prologue: '일상 → 쓰러짐', gurney: '이송', procedure: '수술 준비', anomaly: '이상 반응' };

// 장면마다 회상 속 대사 (처음 나오는 곳)
function flashbackLines(sc) {
  const found = {};
  // 회상 안의 선택지는 첫 선택지의 대사를 이어 받고, 그 대사 앞에 [고름: …]을 붙인다 (플레이어의 개입 같은)
  const walk = (cmds, cur = null) => {
    if (!Array.isArray(cmds)) return;
    for (const c of cmds) {
      if (!c || typeof c !== 'object') continue;
      if ('flashback' in c) {
        if (typeof c.flashback === 'string') { cur = found[c.flashback] ? null : (found[c.flashback] = []); }
        else cur = null;
        continue;
      }
      if (cur && typeof c.text === 'string') cur.push(c.text);
      for (const k of ['then', 'else', 'do']) walk(c[k], cur);
      if (c.choice) {
        const opts = c.choice.options || [];
        if (cur && opts[0]) { const n = cur.length; walk(opts[0].do, cur); if (cur.length > n) cur[n] = `[고름: ${opts[0].label}] ${cur[n]}`; }
        else for (const o of opts) walk(o.do);
      }
    }
  };
  walk(sc.prologue);
  for (const fl of Object.values(sc.floors || {})) {
    for (const ev of Object.values(fl.events || {})) walk(ev.do);
    for (const d of Object.values(fl.doors || {})) if (d && d.bump) walk(d.bump.do);
  }
  return found;
}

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

(async () => {
  const sc = JSON.parse(fs.readFileSync(path.join(ROOT, 'hospital-escape', 'data', 'scenario.json'), 'utf8'));
  const lines = flashbackLines(sc);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve(ROOT);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('he-options-v1', JSON.stringify({ anim: false, sound: false })); });
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
  await page.waitForFunction(() => window.__he && window.__he.ui.overlayKey && window.HE && HE.Scenes);
  await page.waitForTimeout(500);   // 그림 읽기

  for (const shot of Object.keys(sc.flashbacks || {})) {
    const said = lines[shot] || [];
    if (!said.length) { console.warn(`${shot}: 회상 속 대사가 없다 — 건너뜀`); continue; }
    const def = sc.flashbacks[shot];
    const title = `${def.memory === false ? '이벤트 화면' : '회상 컷씬'} — ${NAMES[shot] || shot} (${shot})`;
    const png = await page.evaluate(async ({ shot, said, title, desc, alarm, white: wb, dark, cuts, memory, art }) => {
      // 칸: 대사마다 한 칸, cuts가 있으면 같은 컷 번호의 대사끼리 한 칸 [{ cut, first, lines: [[줄 번호, 대사]] }]
      const panels = [];
      said.forEach((text, i) => {
        const cut = cuts ? cuts[Math.min(i, cuts.length - 1)] : i + 1;
        const last = panels[panels.length - 1];
        if (cuts && last && last.cut === cut) last.lines.push([i + 1, text]);
        else panels.push({ cut, first: i + 1, lines: [[i + 1, text]] });
      });
      // 칸마다 엔진 원본 화면 (첫 대사가 뜬 뒤 1.4초 — 움직임이 자리 잡은 때, 묶은 칸은 3초)
      const frames = panels.map(p => {
        const n = performance.now(), dt = p.lines.length > 1 ? 3000 : 1400;
        const s = { type: 'flashback', shot, t0: n - 5000, tCut: n - dt, beat: p.first, tBeat: n - dt, cut: false };
        if (alarm) s.alarm = alarm;
        if (wb) s.white = wb;
        if (cuts) s.cuts = cuts;
        if (memory === false) s.memory = false;
        const fr = HE.Scenes.flashback(s, n);
        const c = document.createElement('canvas'); c.width = 320; c.height = 220;
        c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(fr.data), 320, 220), 0, 0);
        return c;
      });
      const FONT = '"WenQuanYi Zen Hei", "Noto Sans KR", sans-serif';
      const cols = 2, pw = 640, ph = 440, gap = 16, head = 70, cap = cuts ? 190 : 84;
      const rows = Math.ceil(frames.length / cols);
      const c = document.createElement('canvas');
      c.width = cols * pw + (cols + 1) * gap; c.height = head + rows * (ph + cap + gap) + gap;
      const g = c.getContext('2d');
      g.fillStyle = '#1b1d1c'; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#e8e4d8'; g.font = `bold 26px ${FONT}`; g.textBaseline = 'top';
      g.fillText(title, gap, 16);
      g.fillStyle = '#9a9d96'; g.font = `16px ${FONT}`;
      g.fillText((desc.length > 64 ? desc.slice(0, 63) + '…' : desc) + (art ? '  ·  넣은 그림 (엔진 후처리 전)' : '  ·  구도 참고용 임시 화면 (엔진이 그림)'), gap, 48);
      const wrap = (text, x, y, w, lh) => {
        let line = '';
        for (const ch of text) {
          if (g.measureText(line + ch).width > w && line) { g.fillText(line, x, y); y += lh; line = ch.trimStart(); } else line += ch;
        }
        if (line) g.fillText(line, x, y);
        return y + lh;
      };
      frames.forEach((f, i) => {
        const x = gap + (i % cols) * (pw + gap), y = head + Math.floor(i / cols) * (ph + cap + gap);
        g.imageSmoothingEnabled = false;
        g.drawImage(f, x, y, pw, ph);
        g.strokeStyle = '#3a3d3a'; g.strokeRect(x + 0.5, y + 0.5, pw - 1, ph - 1);
        g.fillStyle = '#d9a441'; g.font = `bold 20px ${FONT}`;
        const p = panels[i];
        g.fillText(`컷 ${p.cut}`, x, y + ph + 10);
        g.fillStyle = '#e8e4d8'; g.font = `18px ${FONT}`;
        let ty = y + ph + 11;
        for (const [n, text] of p.lines) {
          const white = n >= (wb || (shot === 'anomaly' ? 6 : Infinity)) ? '  (엔진이 이 화면을 하얗게 바래게 한다)' : '';
          const black = dark && n === dark ? '  (엔진이 이 줄에서 화면을 검게 끈다)' : '';
          ty = wrap((p.lines.length > 1 ? `${n}. ` : '') + text + white + black, x + 62, ty, pw - 62, 24);
        }
      });
      return c.toDataURL('image/png');
    }, { shot, said, title, desc: (def.desc || '').split(' — ').slice(1).join(' — '), alarm: def.alarm || 0, white: def.white || 0, dark: def.dark || 0, cuts: def.cuts || null, memory: def.memory, art: !!def.image });
    const file = path.join(OUT, `flashback-${shot}.png`);
    fs.writeFileSync(file, Buffer.from(png.split(',')[1], 'base64'));
    console.log(`${path.relative(ROOT, file)}: 대사 ${said.length}줄${def.cuts ? `, 컷 ${new Set(def.cuts).size}개` : ''}`);
  }
  await browser.close(); srv.close();
  if (errors.length) { console.error('페이지 오류:', errors); process.exit(1); }
})();
