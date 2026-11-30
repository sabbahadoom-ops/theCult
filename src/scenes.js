// 계단·엘리베이터 장면. 계단 이벤트가 도는 동안 1인칭 화면 대신 보여 준다 (진여신전생의 계단 화면처럼).
// 이벤트의 scene: { "type": "stairs", "label": "비상계단 A", "up": 상태, "down": 상태 }
//   상태 = "open" | "rubble"(잔해) | "shutter"(셔터) | "welded"(용접된 문) | "chain"(쇠사슬로 잠긴 문) | 없음
// 엘리베이터 층 선택 때는 엔진이 { type: "elevator" } 장면을 쓴다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const W = HE.CONFIG.WIDTH, H = HE.CONFIG.HEIGHT;
  const FONT = '"Nanum Gothic Coding", ui-monospace, monospace';
  const cache = {};
  const rgb = (c, k = 1) => `rgb(${c.map(v => Math.max(0, Math.min(255, Math.round(v * k)))).join(',')})`;

  // ---------------------------------------------------------------- 계단실 (꺾인 계단, 층참에서 비스듬히 본다)
  // 좌표: x 오른쪽, y 위 (눈높이 0), z 앞. 층참은 z < 0, 계단 두 줄은 z = 0에서 앞으로 뻗는다.
  //   왼쪽 반: 올라가는 계단 → 위 중간 층참 (yI)    오른쪽 반: 내려가는 계단 → 아래 중간 층참 (yD)
  //   위 중간 층참에서 되돌아오는 위층 계단이 오른쪽 머리 위를 지나간다 (밑면이 보인다).
  const FY = -HE.CONFIG.HW;                 // 층참 바닥
  const N = 8, RISE = 0.11, RUN = 0.18;     // 경사 약 31도
  const XL = -0.62, XR = 0.62, XM = 0.03;   // 왼벽, 오른벽, 가운데 난간
  const Z0 = 0, ZL = -0.8, ZEND = N * RUN, ZFAR = ZEND + 0.62;
  const YI = FY + N * RISE, YD = FY - N * RISE, YTOP = FY + 2 * N * RISE, SLAB = 0.1, TOP = 2.4;
  const NEAR = 0.035;
  const C = {
    wall: [184, 178, 160], dado: [74, 106, 88], floor: [128, 130, 124],
    tread: [172, 172, 162], riser: [118, 118, 110], strip: [214, 182, 70],
    slab: [156, 154, 144], soffit: [138, 136, 128], rail: [196, 200, 204], dark: [30, 34, 30],
  };
  let cam;

  // 월드 → 카메라 (yaw: 왼쪽으로 돈 각도)
  function toCam(p) {
    const dx = p[0] - cam.x, dz = p[2] - cam.z, c = Math.cos(cam.yaw), s = Math.sin(cam.yaw);
    return [dx * c + dz * s, p[1] - (cam.y || 0), -dx * s + dz * c];
  }
  const proj = c => [W / 2 + c[0] * cam.f / c[2], cam.hz - c[1] * cam.f / c[2]];
  const fog = z => Math.max(0.12, Math.min(1.05, 1.08 - z * 0.26));
  // 화면 앞쪽(z < NEAR)을 잘라 낸 다각형
  function clip(pts) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const ain = a[2] >= NEAR, bin = b[2] >= NEAR;
      if (ain) out.push(a);
      if (ain !== bin) { const t = (NEAR - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]); }
    }
    return out;
  }
  // 면: 거리(가운데 깊이)로 어두워진다. k는 면 방향에 따른 밝기
  function face(g, pts, color, k = 1) {
    const c = clip(pts.map(toCam));
    if (c.length < 3) return;
    const z = c.reduce((a, p) => a + p[2], 0) / c.length;
    g.beginPath();
    c.forEach((p, i) => { const [x, y] = proj(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.closePath();
    g.fillStyle = g.strokeStyle = rgb(color, k * fog(z));
    g.fill();
    g.lineWidth = 0.7; g.stroke();   // 이웃 조각과의 이음매가 비치지 않게
  }
  function line(g, a, b, color, w, k = 1) {
    let p = toCam(a), q = toCam(b);
    if (p[2] < NEAR && q[2] < NEAR) return;
    if (p[2] < NEAR || q[2] < NEAR) {
      const t = (NEAR - p[2]) / (q[2] - p[2]);
      const m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, NEAR];
      if (p[2] < NEAR) p = m; else q = m;
    }
    const [x0, y0] = proj(p), [x1, y1] = proj(q);
    g.strokeStyle = rgb(color, k * fog((p[2] + q[2]) / 2)); g.lineWidth = Math.max(0.6, w * Math.min(1.6, 0.9 / ((p[2] + q[2]) / 2)));
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }

  // 계단 i번째 단의 디딤판 높이 (dir: 1 올라감, -1 내려감)
  const treadY = (dir, i) => FY + dir * (i + 1) * RISE;
  // 계단 경사선 (단 코를 잇는 선): z에서의 높이
  const slope = (dir, z) => FY + dir * Math.max(0, Math.min(N, (z - Z0) / RUN)) * RISE;

  // 옆벽 (x 고정): 층참 → 계단 톱니 → 중간 층참. 띠 크기에 맞춰 조각내 그린다 (조각마다 안개)
  function sideWall(g, x, dir, k) {
    const parts = [];
    for (let i = 0; i < 4; i++) parts.push([ZL + (Z0 - ZL) * i / 4, ZL + (Z0 - ZL) * (i + 1) / 4, FY]);
    if (dir) for (let i = 0; i < N; i++) parts.push([Z0 + i * RUN, Z0 + (i + 1) * RUN, treadY(dir, i)]);
    else parts.push([Z0, ZEND, FY]);
    const yEnd = dir ? FY + dir * N * RISE : FY;
    for (let i = 0; i < 2; i++) parts.push([ZEND + (ZFAR - ZEND) * i / 2, ZEND + (ZFAR - ZEND) * (i + 1) / 2, yEnd]);
    const band = z => (dir ? slope(dir, z) : FY) + 0.24;
    for (const [z0, z1, yb] of parts) {
      face(g, [[x, yb, z0], [x, yb, z1], [x, TOP, z1], [x, TOP, z0]], C.wall, k);
      const b0 = z0 < Z0 ? FY + 0.24 : z0 >= ZEND ? yEnd + 0.24 : band(z0);
      const b1 = z1 <= Z0 ? FY + 0.24 : z1 > ZEND ? yEnd + 0.24 : band(z1);
      face(g, [[x, yb, z0], [x, yb, z1], [x, Math.max(yb, b1), z1], [x, Math.max(yb, b0), z0]], C.dado, k);
    }
    // 걸레받이 (단을 따라 꺾이는 선)
    let prev = [x, FY, ZL];
    const edge = [[x, FY, Z0]];
    if (dir) for (let i = 0; i < N; i++) { const z = Z0 + i * RUN; edge.push([x, treadY(dir, i - 1 < 0 ? -1 : i - 1) * 0 + (i ? treadY(dir, i - 1) : FY), z], [x, treadY(dir, i), z], [x, treadY(dir, i), z + RUN]); }
    edge.push([x, yEnd, ZFAR]);
    for (const p of edge) { line(g, prev, p, C.dark, 1.6); prev = p; }
    // 벽 손잡이와 그 아래 간접등
    if (dir) {
      const hh = 0.3, off = x < 0 ? 0.03 : -0.03;
      line(g, [x + off, FY + hh, ZL + 0.2], [x + off, FY + hh, Z0], C.rail, 2.2, 0.9);
      line(g, [x + off, FY + hh, Z0], [x + off, FY + dir * N * RISE + hh, ZEND], C.rail, 2.2, 0.9);
      line(g, [x, FY + hh - 0.03, Z0], [x, FY + dir * N * RISE + hh - 0.03, ZEND], [255, 240, 200], 1.4, 0.8);
    }
  }

  // 계단 한 줄 (xa..xb)
  function flight(g, xa, xb, dir) {
    for (let i = N - 1; i >= 0; i--) {
      const z = Z0 + i * RUN, y0 = i ? treadY(dir, i - 1) : FY, y1 = treadY(dir, i);
      if (dir > 0) {
        face(g, [[xa, y1, z], [xb, y1, z], [xb, y1, z + RUN], [xa, y1, z + RUN]], C.tread, 1.12);   // 디딤판 (눈높이 위면 안 보인다)
        face(g, [[xa, y0, z], [xb, y0, z], [xb, y1, z], [xa, y1, z]], C.riser, 1);                   // 챌판
        face(g, [[xa, y1 - RISE * 0.3, z], [xb, y1 - RISE * 0.3, z], [xb, y1 - 0.014, z], [xa, y1 - 0.014, z]], C.riser, 0.66);
        face(g, [[xa, y1 - 0.014, z], [xb, y1 - 0.014, z], [xb, y1, z], [xa, y1, z]], C.strip, 1);
      } else {
        face(g, [[xa, y1, z], [xb, y1, z], [xb, y1, z + RUN], [xa, y1, z + RUN]], C.tread, 1.0 - i * 0.04);
        face(g, [[xa, y1, z + RUN - 0.03], [xb, y1, z + RUN - 0.03], [xb, y1, z + RUN], [xa, y1, z + RUN]], C.riser, 0.55);
        face(g, [[xa, y1, z], [xb, y1, z], [xb, y1, z + 0.026], [xa, y1, z + 0.026]], C.strip, 0.95);
      }
    }
  }

  // 올라가는 계단의 옆면 (가운데 쪽): 위는 단 톱니, 아래는 슬래브 밑선
  function flightSide(g, x) {
    const top = [[x, FY, Z0]];
    for (let i = 0; i < N; i++) { const z = Z0 + i * RUN; top.push([x, treadY(1, i), z], [x, treadY(1, i), z + RUN]); }
    const bottom = [[x, YI - SLAB - RISE, ZEND], [x, FY - SLAB, Z0]];
    face(g, top.concat(bottom), C.slab, 0.78);
    for (let i = 1; i < top.length; i++) line(g, top[i - 1], top[i], C.dark, 1.2);
    line(g, bottom[0], bottom[1], C.dark, 1.2);
  }

  // 난간: 살대 + 손잡이 (x 고정, dir 방향 계단 위)
  function railing(g, x, dir, z0 = Z0, z1 = ZEND) {
    const hh = 0.34;
    for (let z = z0 + RUN / 2; z < z1; z += RUN / 2) {
      const yb = dir ? treadY(dir, Math.min(N - 1, Math.floor((z - Z0) / RUN))) : FY;
      line(g, [x, yb, z], [x, (dir ? slope(dir, z) : FY) + hh, z], C.rail, 1, 0.85);
    }
    line(g, [x, (dir ? slope(dir, z0) : FY) + hh, z0], [x, (dir ? slope(dir, z1) : FY) + hh, z1], C.rail, 2.4, 1);
  }

  // 막힌 상태
  function obstacle(g, xa, xb, dir, state, rng) {
    if (!state || state === 'open') return;
    const xm = (xa + xb) / 2;
    if (state === 'rubble') {
      for (let i = 0; i < 30; i++) {
        const x = xa + (xb - xa) * rng(), z = Z0 + (2 + rng() * 3) * RUN;
        const y = slope(dir, z) + rng() * 0.2, sz = 0.04 + rng() * 0.08;
        face(g, [[x - sz, y - sz * 0.5, z], [x + sz * 0.7, y - sz, z], [x + sz, y + sz * 0.4, z], [x - sz * 0.3, y + sz, z]], [150, 144, 134], 0.5 + rng() * 0.5);
      }
      line(g, [xa + 0.05, slope(dir, Z0 + 2.5 * RUN) + 0.3, Z0 + 2.5 * RUN], [xb - 0.05, slope(dir, Z0 + 4.5 * RUN) + 0.05, Z0 + 4.5 * RUN], [70, 60, 50], 3);
      return;
    }
    if (state === 'shutter') {
      const z = Z0 + 1.5 * RUN, yb = treadY(dir, 1), yt = dir > 0 ? yb + 0.9 : FY + 0.75;
      face(g, [[xa, yb, z], [xb, yb, z], [xb, yt, z], [xa, yt, z]], [122, 126, 128], 1);
      for (let y = yb; y < yt; y += 0.05) line(g, [xa, y, z], [xb, y, z], [60, 62, 64], 0.8);
      return;
    }
    // welded / chain: 계단 끝 층참 벽의 비상문
    const y = dir > 0 ? YI : YD, z = ZFAR - 0.002, dw = 0.17;
    face(g, [[xm - dw, y, z], [xm + dw, y, z], [xm + dw, y + 0.5, z], [xm - dw, y + 0.5, z]], [98, 104, 104], 1.1);
    face(g, [[xm - dw * 0.5, y + 0.53, z], [xm + dw * 0.5, y + 0.53, z], [xm + dw * 0.5, y + 0.59, z], [xm - dw * 0.5, y + 0.59, z]], [40, 160, 80], 1.4);
    if (state === 'welded') {
      for (const [a, b] of [[[xm - dw, y, z], [xm - dw, y + 0.5, z]], [[xm + dw, y, z], [xm + dw, y + 0.5, z]], [[xm - dw, y + 0.25, z], [xm + dw, y + 0.25, z]]]) line(g, a, b, [220, 130, 40], 2, 1.3);
    } else {
      line(g, [xm - dw, y + 0.08, z], [xm + dw, y + 0.42, z], [176, 176, 166], 2.4, 1.2);
      line(g, [xm + dw, y + 0.08, z], [xm - dw, y + 0.42, z], [176, 176, 166], 2.4, 1.2);
      face(g, [[xm - 0.03, y + 0.2, z], [xm + 0.03, y + 0.2, z], [xm + 0.03, y + 0.28, z], [xm - 0.03, y + 0.28, z]], [196, 164, 60], 1.1);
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
    const up = s.up, down = s.down;
    // 층참 오른쪽 앞에 서서 왼쪽 앞으로 비스듬히 본다 (계단의 옆모습과 머리 위 위층 계단이 보이게)
    // 눈높이는 사람 키 (1인칭 화면보다 높게): 내려가는 계단이 층참 모서리 뒤로 숨지 않게
    cam = Object.assign({ x: 0.16, y: 0.2, z: -0.42, yaw: 0.24, hz: H * 0.36, f: 112 }, s.cam || {});
    if (!down) cam = Object.assign({ x: 0.0, y: 0.2, z: -0.5, yaw: 0.44, hz: H * 0.38, f: 112 }, s.cam || {});    // 올라가기만: 오른쪽은 창고 벽
    if (!up) cam = Object.assign({ x: -0.16, y: 0.16, z: -0.32, yaw: -0.36, hz: H * 0.3, f: 128 }, s.cam || {});   // 내려가기만: 오른쪽 아래를 본다
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, 'rgb(10, 11, 10)'); bg.addColorStop(1, 'rgb(4, 5, 4)');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);

    // 끝 벽 (중간 층참)
    face(g, [[XL, YD - 0.4, ZFAR], [XR, YD - 0.4, ZFAR], [XR, TOP, ZFAR], [XL, TOP, ZFAR]], C.wall, 0.95);
    if (up) face(g, [[XL, YI, ZFAR], [-XM, YI, ZFAR], [-XM, YI + 0.24, ZFAR], [XL, YI + 0.24, ZFAR]], C.dado, 1);
    // 계단이 없는 쪽: 층참이 조금 더 나가다 계단 밑 창고 벽으로 막힌다
    const ZW = Z0 + 0.3;
    const closed = (xa, xb) => {
      face(g, [[xa, FY, Z0], [xb, FY, Z0], [xb, FY, ZW], [xa, FY, ZW]], C.floor, 1);
      face(g, [[xa, FY, ZW], [xb, FY, ZW], [xb, FY + 0.24, ZW], [xa, FY + 0.24, ZW]], C.dado, 0.95);
      face(g, [[xa, FY + 0.24, ZW], [xb, FY + 0.24, ZW], [xb, TOP, ZW], [xa, TOP, ZW]], C.wall, 0.95);
      line(g, [xa, FY, ZW], [xb, FY, ZW], C.dark, 1.6);
    };
    // 왼쪽 반 (멀다): 왼벽, 올라가는 계단과 옆면·난간
    sideWall(g, XL, up ? 1 : 0, 0.92);
    if (up) {
      flight(g, XL, -XM, 1);
      obstacle(g, XL, -XM, 1, up, rng);
      flightSide(g, -XM);
      railing(g, -XM, 1);
    } else {
      closed(XL, -XM);
    }
    // 오른쪽 반 (카메라 쪽): 오른벽, 아래 중간 층참, 내려가는 계단
    sideWall(g, XR, down ? -1 : 0, 0.82);
    if (down) {
      face(g, [[XM, YD, ZEND], [XR, YD, ZEND], [XR, YD, ZFAR], [XM, YD, ZFAR]], C.floor, 0.8);
      flight(g, XM, XR, -1);
      obstacle(g, XM, XR, -1, down, rng);
    } else {
      closed(XM, XR);
    }
    if (up) {
      // 머리 위: 위 중간 층참 밑면과 앞 모서리, 거기서 되돌아 올라오는 위층 계단의 밑면 (창고 벽 뒤는 가려진다)
      const zLim = down ? ZEND : ZW;
      const soffitY = z => YI - SLAB + (YTOP - YI) * (ZEND - z) / (ZEND - Z0);
      if (down) {
        face(g, [[XM, YI - SLAB, ZEND], [XR, YI - SLAB, ZEND], [XR, YI - SLAB, ZFAR], [XM, YI - SLAB, ZFAR]], C.soffit, 0.9);
        face(g, [[XM, YI - SLAB, ZEND], [XR, YI - SLAB, ZEND], [XR, YI, ZEND], [XM, YI, ZEND]], C.slab, 1.05);
      }
      for (let i = 0; i < 6; i++) {
        const za = zLim - (zLim - Z0) * i / 6, zb = zLim - (zLim - Z0) * (i + 1) / 6;
        face(g, [[XM, soffitY(za), za], [XR, soffitY(za), za], [XR, soffitY(zb), zb], [XM, soffitY(zb), zb]], C.soffit, 0.8);
      }
      // 밑면의 선형 조명
      for (const t of [0.25, 0.6]) {
        const z = ZEND - (ZEND - Z0) * t;
        if (z < zLim) line(g, [XM + 0.08, soffitY(z) - 0.002, z], [XR - 0.08, soffitY(z) - 0.002, z], [255, 246, 220], 2.2, 1.2);
      }
    }
    // 층참 바닥과 끝의 미끄럼 방지 띠
    face(g, [[XL, FY, ZL], [XR, FY, ZL], [XR, FY, Z0], [XL, FY, Z0]], C.floor, 1.04);
    if (up) line(g, [XL, FY, Z0 - 0.02], [-XM, FY, Z0 - 0.02], C.strip, 2.4, 0.9);
    if (down) line(g, [XM, FY, Z0 - 0.02], [XR, FY, Z0 - 0.02], C.strip, 2.4, 0.9);
    if (down) railing(g, XM, -1);
    if (up && down) line(g, [XM, FY + 0.34, Z0], [-XM, FY + 0.34, Z0], C.rail, 2.4, 1);   // 두 난간을 잇는 꺾임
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
