// 계단·엘리베이터 장면. 계단 이벤트가 도는 동안 1인칭 화면 대신 보여 준다 (진여신전생의 계단 화면처럼).
// 이벤트의 scene: { "type": "stairs", "label": "비상계단 A", "up": 상태, "down": 상태 }
//   상태 = "open" | "rubble"(잔해) | "shutter"(셔터) | "welded"(용접된 문) | "chain"(쇠사슬로 잠긴 문) | 없음
// 엘리베이터 층 선택 때는 엔진이 { type: "elevator" } 장면을 쓴다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const W = HE.CONFIG.WIDTH, H = HE.CONFIG.HEIGHT, HZ = H / 2;
  const F = 140;                    // 층참에서 두 계단이 다 들어오도록 1인칭 화면보다 조금 넓은 화각
  const FY = -HE.CONFIG.HW;         // 층참 바닥 높이 (눈높이 0 기준)
  const CY = HE.CONFIG.HW;          // 천장
  const N = 8, RISE = 0.11, RUN = 0.18, ZN = 0.16;   // 경사 약 31도 (실제 계단 비율)
  // 장면마다 바꾸는 시점: 지평선 높이(아래를 내려다볼수록 위로)와 층참 끝까지의 거리
  let hz = HZ, Z0 = 0.62, ZEND = Z0 + N * RUN;
  const cache = {};

  const SW = W;                     // 그림 폭 (메시지 칸은 화면 밖 아래에 있다)
  const P = (x, y, z) => [SW / 2 + x * F / z, hz - y * F / z];
  const rgb = (c, k = 1) => `rgb(${c.map(v => Math.max(0, Math.min(255, Math.round(v * k)))).join(',')})`;
  const fogK = z => Math.max(0.08, 1 - (z - 0.3) / 2.6);
  const FONT = '"Nanum Gothic Coding", ui-monospace, monospace';

  const C = {
    wall: [178, 172, 152],      // 위쪽 벽 (칠한 콘크리트)
    dado: [76, 108, 90],        // 아래 녹색 띠 (병동과 같은 색)
    tread: [166, 166, 156],
    riser: [104, 104, 98],
    strip: [210, 180, 70],      // 미끄럼 방지 띠
    rail: [40, 42, 44],
    railHi: [150, 150, 150],
    metal: [126, 130, 132],
  };

  function poly(g, pts, fill) {
    g.beginPath();
    pts.forEach((p, i) => { const [x, y] = P(p[0], p[1], p[2]); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }
  function line(g, a, b, color, w) {
    const [x0, y0] = P(...a), [x1, y1] = P(...b);
    g.strokeStyle = color; g.lineWidth = w;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  // 깊이 방향으로 어두워지는 면 (벽처럼 길게 뻗은 면)
  function depthFill(g, x, y, za, zb, color) {
    const [ax, ay] = P(x, y, za), [bx, by] = P(x, y, zb);
    const gr = g.createLinearGradient(ax, ay, bx, by);
    gr.addColorStop(0, rgb(color, fogK(za)));
    gr.addColorStop(1, rgb(color, fogK(zb)));
    return gr;
  }

  // 계단 단면: z에서의 디딤판 높이
  function profile(dir, z) {
    if (z <= Z0) return FY;
    const i = Math.min(N, Math.floor((z - Z0) / RUN) + 1);
    return dir === 'up' ? FY + i * RISE : FY - i * RISE;
  }
  const endY = dir => (dir === 'up' ? FY + N * RISE : FY - N * RISE);

  // 벽과 계단이 만나는 선: 층참 → 단마다 챌판(세로)과 디딤판(가로)으로 꺾이는 톱니
  function stepEdge(dir, x, lift = 0) {
    const pts = [[x, FY + lift, ZN], [x, FY + lift, Z0]];
    for (let i = 0; i < N; i++) {
      const z = Z0 + i * RUN;
      const yPrev = dir === 'up' ? FY + i * RISE : FY - i * RISE;
      const y = dir === 'up' ? FY + (i + 1) * RISE : FY - (i + 1) * RISE;
      pts.push([x, yPrev + lift, z], [x, y + lift, z], [x, y + lift, z + RUN]);
    }
    return pts;
  }

  function sideWall(g, x, dir) {
    const ye = endY(dir);
    const top = dir === 'up' ? ye + 2 * CY + 0.4 : CY + 0.2;
    const edge = stepEdge(dir, x);
    // 벽 아래쪽은 계단 톱니를 따라 내려온다 (곧은 비탈이면 경사로처럼 보인다)
    poly(g, edge.concat([[x, top, ZEND], [x, top, ZN]]), depthFill(g, x, 0, ZN, ZEND, C.wall));
    // 녹색 띠: 윗선은 계단 경사를 따라 곧게, 아랫선은 걸레받이처럼 단을 따라 꺾인다
    const band = dir === 'up' ? 0.24 : 0.2;
    poly(g, edge.concat([[x, ye + band, ZEND], [x, FY + band, Z0], [x, FY + band, ZN]]), depthFill(g, x, FY, ZN, ZEND, C.dado));
    // 걸레받이: 톱니를 따라 어두운 선
    for (let i = 1; i < edge.length; i++) line(g, edge[i - 1], edge[i], rgb([30, 34, 30], 0.9), 2);
    // 손잡이
    const off = x < 0 ? 0.035 : -0.035, hh = 0.27;
    line(g, [x + off, FY + hh, ZN + 0.05], [x + off, FY + hh, Z0], rgb(C.rail), 3);
    line(g, [x + off, FY + hh, Z0], [x + off, ye + hh, ZEND], rgb(C.rail), 3);
    line(g, [x + off, FY + hh + 0.012, ZN + 0.05], [x + off, FY + hh + 0.012, Z0], rgb(C.railHi, 0.7), 1);
    line(g, [x + off, FY + hh + 0.012, Z0], [x + off, ye + hh + 0.012, ZEND], rgb(C.railHi, 0.5), 1);
  }

  function flight(g, xa, xb, dir) {
    const ye = endY(dir);
    // 끝 벽 (아래층·위층 층참의 벽)
    poly(g, [[xa, ye, ZEND], [xb, ye, ZEND], [xb, ye + 2 * CY + 0.6, ZEND], [xa, ye + 2 * CY + 0.6, ZEND]], rgb(C.wall, fogK(ZEND) * (dir === 'up' ? 1.25 : 0.7)));
    poly(g, [[xa, ye, ZEND], [xb, ye, ZEND], [xb, ye + 0.2, ZEND], [xa, ye + 0.2, ZEND]], rgb(C.dado, fogK(ZEND)));
    for (let i = N - 1; i >= 0; i--) {
      const z = Z0 + i * RUN;
      const k = fogK(z + RUN / 2) * (dir === 'down' ? 1 - i * 0.03 : 1);
      if (dir === 'down') {
        const y = FY - (i + 1) * RISE;
        poly(g, [[xa, y, z], [xb, y, z], [xb, y, z + RUN], [xa, y, z + RUN]], rgb(C.tread, k));
        poly(g, [[xa, y, z + RUN - 0.035], [xb, y, z + RUN - 0.035], [xb, y, z + RUN], [xa, y, z + RUN]], rgb(C.riser, k * 0.7));
        poly(g, [[xa, y, z], [xb, y, z], [xb, y, z + 0.03], [xa, y, z + 0.03]], rgb(C.strip, k));
      } else {
        // 올려다보는 계단: 눈높이 아래 단은 디딤판이 보이고, 위로는 챌판만 차곡차곡 쌓인다
        const y0 = FY + i * RISE, y1 = y0 + RISE;
        if (y1 < 0) poly(g, [[xa, y1, z], [xb, y1, z], [xb, y1, z + RUN], [xa, y1, z + RUN]], rgb(C.tread, k * 1.12));
        poly(g, [[xa, y0, z], [xb, y0, z], [xb, y1, z], [xa, y1, z]], rgb(C.riser, k * 1.05));
        // 디딤판 코가 챌판 위쪽에 드리우는 그림자, 아래쪽은 앞 단의 디딤판에 닿아 조금 어둡다
        poly(g, [[xa, y1 - RISE * 0.32, z], [xb, y1 - RISE * 0.32, z], [xb, y1 - 0.014, z], [xa, y1 - 0.014, z]], rgb(C.riser, k * 0.62));
        poly(g, [[xa, y0, z], [xb, y0, z], [xb, y0 + RISE * 0.12, z], [xa, y0 + RISE * 0.12, z]], rgb(C.riser, k * 0.8));
        poly(g, [[xa, y1 - 0.014, z], [xb, y1 - 0.014, z], [xb, y1, z], [xa, y1, z]], rgb(C.strip, k));
      }
    }
  }

  function landing(g, xa, xb) {
    poly(g, [[xa, FY, ZN], [xb, FY, ZN], [xb, FY, Z0], [xa, FY, Z0]], depthFill(g, 0, FY, ZN, Z0, [124, 126, 120]));
    if (xa < 0 && xb > 0) line(g, [xa, FY, Z0], [xb, FY, Z0], rgb(C.strip, 0.9), 2);
  }

  // 막힌 상태 그림
  function obstacle(g, xa, xb, dir, state, rng) {
    if (!state || state === 'open') return;
    if (state === 'rubble') {
      const zc = Z0 + 3.2 * RUN;
      const yc = profile(dir, zc);
      for (let i = 0; i < 26; i++) {
        const x = xa + (xb - xa) * rng(), z = zc + (rng() - 0.3) * 4 * RUN;
        const y = profile(dir, z) + rng() * 0.22;
        const s = 0.05 + rng() * 0.09;
        const k = 0.45 + rng() * 0.5;
        poly(g, [[x - s, y - s * 0.6, z], [x + s * 0.7, y - s, z], [x + s, y + s * 0.4, z], [x - s * 0.3, y + s, z]], rgb([150, 146, 138], k * fogK(z)));
      }
      line(g, [xa + 0.05, yc + 0.3, zc - 0.2], [xb - 0.05, yc + 0.05, zc + 0.5], rgb([70, 60, 50]), 3);   // 부러진 보
      line(g, [xa + 0.1, yc + 0.35, zc], [xa + 0.3, yc + 0.5, zc + 0.3], rgb([60, 40, 30]), 1.5);         // 철근
      return;
    }
    if (state === 'shutter') {
      const z = Z0 + (dir === 'down' ? 1.5 : 1.2) * RUN;
      const yb = profile(dir, z);
      const yt = dir === 'up' ? yb + 2 * CY + 0.2 : CY;
      const k = fogK(z);
      poly(g, [[xa, yb, z], [xb, yb, z], [xb, yt, z], [xa, yt, z]], rgb([120, 124, 126], k));
      for (let y = yb; y < yt; y += 0.045) line(g, [xa, y, z], [xb, y, z], rgb([60, 62, 64], k), 1);
      poly(g, [[xa, yt - 0.06, z], [xb, yt - 0.06, z], [xb, yt, z], [xa, yt, z]], rgb([60, 62, 64], k));
      return;
    }
    // welded / chain: 계단 끝 층참의 비상문
    const z = ZEND - 0.001, ye = endY(dir);
    const xm = (xa + xb) / 2, dw = Math.min(0.2, (xb - xa) * 0.35);
    const k = fogK(z) * (dir === 'up' ? 1.3 : 0.9);
    poly(g, [[xm - dw, ye, z], [xm + dw, ye, z], [xm + dw, ye + 0.5, z], [xm - dw, ye + 0.5, z]], rgb([98, 104, 104], k));
    poly(g, [[xm - dw * 0.5, ye + 0.52, z], [xm + dw * 0.5, ye + 0.52, z], [xm + dw * 0.5, ye + 0.58, z], [xm - dw * 0.5, ye + 0.58, z]], rgb([40, 150, 80], k * 1.3));
    if (state === 'welded') {
      line(g, [xm - dw, ye, z], [xm - dw, ye + 0.5, z], rgb([210, 120, 40], k * 1.4), 2);
      line(g, [xm + dw, ye, z], [xm + dw, ye + 0.5, z], rgb([210, 120, 40], k * 1.4), 2);
      line(g, [xm - dw, ye + 0.25, z], [xm + dw, ye + 0.25, z], rgb([210, 120, 40], k * 1.4), 2);
    } else {
      line(g, [xm - dw, ye + 0.08, z], [xm + dw, ye + 0.42, z], rgb([170, 170, 160], k * 1.3), 2.5);
      line(g, [xm + dw, ye + 0.08, z], [xm - dw, ye + 0.42, z], rgb([170, 170, 160], k * 1.3), 2.5);
      poly(g, [[xm - 0.03, ye + 0.2, z], [xm + 0.03, ye + 0.2, z], [xm + 0.03, ye + 0.28, z], [xm - 0.03, ye + 0.28, z]], rgb([190, 160, 60], k));
    }
  }

  function sign(g, floor, label, up, down) {
    g.fillStyle = 'rgb(28, 84, 56)';
    g.fillRect(10, 10, 74, 46);
    g.strokeStyle = 'rgb(210, 220, 200)'; g.lineWidth = 1;
    g.strokeRect(12.5, 12.5, 69, 41);
    g.fillStyle = 'rgb(232, 236, 222)';
    g.font = `bold 22px ${FONT}`;
    g.textBaseline = 'top';
    g.fillText(floor, 18, 15);
    g.font = `9px ${FONT}`;
    g.fillText(label || '비상계단', 18, 41);
    g.font = `bold 11px ${FONT}`;
    if (up) g.fillText('▲', 66, 16);
    if (down) g.fillText('▼', 66, 30);
  }

  function drawStairs(g, s) {
    const rng = HE.makeRng(HE.strHash(JSON.stringify(s)));
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, 'rgb(14, 16, 15)'); bg.addColorStop(0.5, 'rgb(30, 32, 30)'); bg.addColorStop(1, 'rgb(10, 11, 10)');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const up = s.up, down = s.down;
    // 내려가는 계단은 층참 끝에 서서 내려다보고, 올라가는 계단은 아래에서 올려다본다
    if (up && down) { hz = 78; Z0 = 0.42; }
    else if (down) { hz = 46; Z0 = 0.3; }
    else { hz = 118; Z0 = 0.62; }
    ZEND = Z0 + N * RUN;
    if (up && down) {
      // 층참: 왼쪽은 올라가는 계단, 오른쪽은 내려가는 계단, 가운데 난간
      // 옆벽을 먼저 그리고 계단을 그 위에 (계단이 벽보다 앞에 있다)
      sideWall(g, 0.5, 'down');
      flight(g, 0.03, 0.5, 'down'); obstacle(g, 0.03, 0.5, 'down', down, rng);
      sideWall(g, -0.5, 'up');
      flight(g, -0.5, -0.03, 'up'); obstacle(g, -0.5, -0.03, 'up', up, rng);
      landing(g, -0.5, 0.5);
      // 가운데 칸막이 벽과 난간
      poly(g, [[-0.03, FY, Z0], [0.03, FY, Z0], [0.03, FY + 0.32, Z0], [-0.03, FY + 0.32, Z0]], rgb(C.wall, fogK(Z0) * 0.9));
      line(g, [-0.03, FY + 0.32, Z0], [-0.03, endY('up') + 0.32, ZEND], rgb(C.rail), 3);
      line(g, [0.03, FY + 0.32, Z0], [0.03, endY('down') + 0.32, ZEND], rgb(C.rail), 3);
      for (let i = 1; i < N; i += 2) {
        const z = Z0 + i * RUN;
        line(g, [-0.03, profile('up', z), z], [-0.03, profile('up', z) + 0.32, z], rgb(C.rail, 0.9), 1.5);
        line(g, [0.03, profile('down', z), z], [0.03, profile('down', z) + 0.32, z], rgb(C.rail, 0.9), 1.5);
      }
      // 난간 쪽 계단 옆모서리도 톱니로
      for (const [x, dir] of [[-0.03, 'up'], [0.03, 'down']]) {
        const e = stepEdge(dir, x);
        for (let i = 2; i < e.length; i++) line(g, e[i - 1], e[i], rgb([36, 38, 36]), 1.5);
      }
    } else {
      const dir = up ? 'up' : 'down';
      sideWall(g, -0.5, dir); sideWall(g, 0.5, dir);
      flight(g, -0.5, 0.5, dir);
      obstacle(g, -0.5, 0.5, dir, up || down, rng);
      landing(g, -0.5, 0.5);
    }
    // 천장과 비상등
    poly(g, [[-0.5, CY, ZN], [0.5, CY, ZN], [0.5, CY, Z0 * 0.9], [-0.5, CY, Z0 * 0.9]], rgb([70, 72, 68]));
    g.fillStyle = 'rgb(240, 236, 210)'; g.fillRect(W / 2 - 14, 14, 28, 5);
    sign(g, s.floor, s.label, !!up, !!down);
  }

  function drawElevator(g, s) {
    g.fillStyle = 'rgb(18, 19, 20)'; g.fillRect(0, 0, W, H);
    // 바닥과 천장
    const fl = g.createLinearGradient(0, 160, 0, H);
    fl.addColorStop(0, 'rgb(40, 42, 44)'); fl.addColorStop(1, 'rgb(22, 23, 24)');
    g.fillStyle = fl;
    g.beginPath(); g.moveTo(40, 168); g.lineTo(280, 168); g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fill();
    g.fillStyle = 'rgb(56, 58, 60)';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); g.lineTo(280, 26); g.lineTo(40, 26); g.closePath(); g.fill();
    g.fillStyle = 'rgb(226, 230, 220)'; g.fillRect(110, 6, 100, 8);
    // 옆벽 (스테인리스)
    for (const [x0, x1] of [[0, 40], [W, 280]]) {
      const gr = g.createLinearGradient(x0, 0, x1, 0);
      gr.addColorStop(0, 'rgb(120, 124, 128)'); gr.addColorStop(1, 'rgb(84, 88, 92)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x0, 0); g.lineTo(x1, 26); g.lineTo(x1, 168); g.lineTo(x0, H); g.closePath(); g.fill();
      g.strokeStyle = 'rgb(40, 42, 44)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x0, 132); g.lineTo(x1, 112); g.stroke();     // 손잡이
    }
    // 앞벽과 문
    g.fillStyle = 'rgb(100, 104, 108)'; g.fillRect(40, 26, 240, 142);
    for (let x = 40; x < 280; x += 3) { g.fillStyle = `rgba(255,255,255,${0.03 + (x * 7 % 5) * 0.01})`; g.fillRect(x, 26, 1, 142); }
    g.fillStyle = 'rgb(150, 154, 158)'; g.fillRect(96, 46, 128, 122);
    g.fillStyle = 'rgb(46, 48, 50)'; g.fillRect(159, 46, 2, 122);
    g.strokeStyle = 'rgb(56, 58, 60)'; g.lineWidth = 2; g.strokeRect(95, 45, 130, 124);
    g.fillStyle = 'rgb(12, 10, 10)'; g.fillRect(138, 30, 44, 13);       // 층 표시기 틀
    g.fillStyle = 'rgb(70, 74, 78)'; g.fillRect(232, 60, 40, 90);       // 조작반
    const X = x => x;
    g.fillStyle = 'rgb(240, 70, 40)'; g.font = `bold 11px ${FONT}`; g.textBaseline = 'top'; g.textAlign = 'center';
    g.fillText(s.floor, X(160), 31);
    const floors = s.floors || [];
    floors.forEach((f, i) => {
      const cy = 72 + i * 16;
      const lit = f === s.floor;
      g.beginPath(); g.arc(X(252), cy, 5, 0, Math.PI * 2);
      g.fillStyle = lit ? 'rgb(250, 190, 80)' : 'rgb(170, 172, 168)'; g.fill();
      g.fillStyle = 'rgb(20, 20, 20)'; g.font = `8px ${FONT}`; g.textBaseline = 'middle';
      g.fillText(f.replace(/F$/, ''), X(252), cy + 0.5);
    });
    g.textAlign = 'left';
  }

  HE.Scenes = {
    get(s) {
      const key = JSON.stringify(s);
      if (cache[key]) return cache[key];
      const c = root.document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.lineCap = 'round'; g.lineJoin = 'round';
      if (s.type === 'elevator') drawElevator(g, s);
      else drawStairs(g, s);
      cache[key] = g.getImageData(0, 0, W, H).data;
      return cache[key];
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
