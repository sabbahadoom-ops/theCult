// 계단·엘리베이터 장면. 계단 이벤트가 도는 동안 1인칭 화면 대신 보여 준다 (진여신전생의 계단 화면처럼).
// 회상 컷씬(flashback 명령)도 여기서 그린다 — 아래 "회상 컷씬".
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
  const isDoor = st => st === 'welded' || st === 'chain';
  function obstacle(g, xa, xb, dir, state, rng) {
    if (!state || state === 'open') return;
    if (state === 'rubble') return rubble(g, xa, xb, dir, rng);
    if (state === 'shutter') return shutter(g, xa, xb, dir);
    return endDoor(g, xa, xb, dir, state);
  }

  // 무너진 천장 잔해: 계단 가운데쯤 쌓인 흙더미 위에 콘크리트 덩어리·천장판·철근·부러진 보 (먼 것부터)
  function rubble(g, xa, xb, dir, rng) {
    const zc = Z0 + 3.4 * RUN, sp = 2.4 * RUN, xm = (xa + xb) / 2, hw = (xb - xa) / 2;
    const mound = (x, z) => { const u = (z - zc) / sp, v = (x - xm) / hw; return Math.max(0, 0.36 * (1 - u * u) * (1 - 0.45 * v * v)); };
    const items = [];
    // 흙더미: z 방향 단면을 겹쳐 덩어리처럼
    for (let k = 0; k <= 10; k++) {
      const z = zc + sp - (2 * sp) * k / 10;
      const pts = [];
      for (let t = 0; t <= 8; t++) { const x = xa + (xb - xa) * t / 8; pts.push([x, slope(dir, z) + mound(x, z), z]); }
      items.push({ z, draw: () => face(g, [[xb, slope(dir, z) - 0.02, z], [xa, slope(dir, z) - 0.02, z]].concat(pts), [128, 124, 116], 0.92) });
    }
    // 콘크리트 덩어리
    for (let n = 0; n < 34; n++) {
      const x = xa + 0.04 + (xb - xa - 0.08) * rng(), z = zc + (rng() * 2 - 1) * sp * 0.85;
      const base = slope(dir, z) + mound(x, z) * (0.4 + rng() * 0.6);
      const r = 0.03 + rng() * 0.07, c = 0.75 + rng() * 0.4, ang = rng() * 6.28;
      items.push({ z, draw: () => {
        const pts = [];
        for (let t = 0; t < 6; t++) { const a = ang + t * 1.047, rr = r * (0.7 + 0.5 * ((t * 37 + n) % 5) / 4); pts.push([x + Math.cos(a) * rr, base + Math.sin(a) * rr * 0.75 + r * 0.4, z]); }
        face(g, pts, [158, 156, 148], c);
        face(g, [pts[3], pts[4], pts[5], [x, base + r * 0.25, z]], [158, 156, 148], c * 0.62);   // 아래쪽 그늘
      } });
    }
    // 떨어진 천장판 (비스듬히 걸친 밝은 판)
    for (let n = 0; n < 3; n++) {
      const x = xa + 0.1 + (xb - xa - 0.25) * rng(), z = zc + (rng() - 0.5) * sp, y = slope(dir, z) + mound(x, z) * 0.8;
      const w = 0.14 + rng() * 0.06;
      items.push({ z: z - 0.01, draw: () => {
        const q = [[x, y, z], [x + w, y + 0.06, z + 0.04], [x + w - 0.02, y + 0.13, z - 0.02], [x - 0.02, y + 0.07, z - 0.06]];
        face(g, q, [204, 200, 188], 1.05);
        line(g, q[0], q[2], [150, 146, 136], 0.8); line(g, q[1], q[3], [150, 146, 136], 0.8);
      } });
    }
    items.sort((a, b) => b.z - a.z).forEach(it => it.draw());
    // 휜 철근과 부러진 보 (맨 앞)
    for (let n = 0; n < 5; n++) {
      const x = xa + 0.08 + (xb - xa - 0.16) * rng(), z = zc + (rng() - 0.5) * sp, y = slope(dir, z) + mound(x, z);
      const p1 = [x, y, z], p2 = [x + (rng() - 0.5) * 0.1, y + 0.12 + rng() * 0.1, z - 0.03], p3 = [p2[0] + (rng() - 0.5) * 0.14, p2[1] + 0.05, z - 0.06];
      line(g, p1, p2, [132, 74, 40], 1.4, 1.1); line(g, p2, p3, [132, 74, 40], 1.4, 1.1);
    }
    const za = zc - sp * 0.7, zb = zc + sp * 0.6;
    const ya = slope(dir, za) + 0.32, yb = slope(dir, zb) + 0.06;
    face(g, [[xa + 0.02, ya, za], [xb - 0.06, yb, zb], [xb - 0.06, yb + 0.07, zb], [xa + 0.02, ya + 0.07, za]], [146, 144, 136], 1);
    face(g, [[xa + 0.02, ya - 0.03, za], [xb - 0.06, yb - 0.03, zb], [xb - 0.06, yb, zb], [xa + 0.02, ya, za]], [146, 144, 136], 0.6);
  }

  // 셔터: 두 번째 단 위에 문 높이로. 양옆 가이드 레일, 위 셔터 박스, 아래 경고띠
  function shutter(g, xa, xb, dir) {
    const z = Z0 + 2 * RUN - 0.006, yb = treadY(dir, 1), yt = yb + 0.6;
    face(g, [[xa, yb, z], [xb, yb, z], [xb, yt, z], [xa, yt, z]], [126, 130, 132], 1);
    for (let y = yb + 0.04; y < yt; y += 0.036) line(g, [xa, y, z], [xb, y, z], [70, 72, 74], 0.7);
    for (let t = 0; t < 10; t++) {   // 아래 경고띠
      const x0 = xa + (xb - xa) * t / 10, x1 = xa + (xb - xa) * (t + 1) / 10;
      face(g, [[x0, yb, z - 0.001], [x1, yb, z - 0.001], [x1, yb + 0.035, z - 0.001], [x0, yb + 0.035, z - 0.001]], t % 2 ? [30, 30, 28] : [214, 182, 60], 1);
    }
    for (const x of [xa, xb - 0.03]) face(g, [[x, yb, z - 0.004], [x + 0.03, yb, z - 0.004], [x + 0.03, yt + 0.08, z - 0.004], [x, yt + 0.08, z - 0.004]], [60, 62, 64], 1);
    face(g, [[xa, yt, z - 0.006], [xb, yt, z - 0.006], [xb, yt + 0.09, z - 0.006], [xa, yt + 0.09, z - 0.006]], [96, 98, 100], 1);   // 셔터 박스
    face(g, [[xa, yt + 0.09, z - 0.006], [xb, yt + 0.09, z - 0.006], [xb, yt + 0.09, z + 0.08], [xa, yt + 0.09, z + 0.08]], [80, 82, 84], 1);
  }

  // 계단 끝 층참을 막는 벽과 문 (용접 / 쇠사슬)
  function endDoor(g, xa, xb, dir, state) {
    const y = dir > 0 ? YI : YD, z = ZEND + 0.3, xm = (xa + xb) / 2, dw = 0.2, dh = 0.64;
    const lit = 1.55;   // 멀어도 보이게 비상등 아래 밝게
    face(g, [[xa, y, z], [xb, y, z], [xb, TOP, z], [xa, TOP, z]], C.wall, 1.15);
    face(g, [[xa, y, z], [xb, y, z], [xb, y + 0.24, z], [xa, y + 0.24, z]], C.dado, 1.15);
    face(g, [[xm - dw - 0.025, y, z - 0.002], [xm + dw + 0.025, y, z - 0.002], [xm + dw + 0.025, y + dh + 0.03, z - 0.002], [xm - dw - 0.025, y + dh + 0.03, z - 0.002]], [60, 64, 64], lit);   // 문틀
    face(g, [[xm - dw, y, z - 0.004], [xm + dw, y, z - 0.004], [xm + dw, y + dh, z - 0.004], [xm - dw, y + dh, z - 0.004]], [104, 112, 112], lit);
    face(g, [[xm + dw * 0.55, y + dh * 0.45, z - 0.006], [xm + dw * 0.85, y + dh * 0.45, z - 0.006], [xm + dw * 0.85, y + dh * 0.5, z - 0.006], [xm + dw * 0.55, y + dh * 0.5, z - 0.006]], [190, 190, 180], lit);  // 손잡이
    face(g, [[xm - 0.09, y + dh + 0.06, z - 0.004], [xm + 0.09, y + dh + 0.06, z - 0.004], [xm + 0.09, y + dh + 0.13, z - 0.004], [xm - 0.09, y + dh + 0.13, z - 0.004]], [40, 190, 90], 2.2);  // 비상구 표시등
    const zf = z - 0.008, P1 = (u, v) => [xm + dw * u, y + dh * v, zf];
    if (state === 'welded') {
      for (const [a, b] of [[P1(-1, 0.02), P1(-1, 0.98)], [P1(1, 0.02), P1(1, 0.98)], [P1(-1, 0.98), P1(1, 0.98)]]) line(g, a, b, [255, 150, 50], 3.2, 1.6);
      for (let t = 0; t < 6; t++) line(g, P1(-1 + t * 0.4, 0.5 + (t % 2) * 0.08), P1(-0.8 + t * 0.4, 0.5 - (t % 2) * 0.08), [255, 190, 90], 2, 1.6);   // 문짝을 가로지른 용접 띠
      face(g, [P1(-0.9, 0.4), P1(0.9, 0.4), P1(0.9, 0.6), P1(-0.9, 0.6)], [70, 60, 50], lit);   // 덧댄 철판
      for (let t = 0; t < 6; t++) line(g, P1(-0.9 + t * 0.36, 0.42), P1(-0.9 + t * 0.36 + 0.18, 0.58), [255, 170, 70], 1.6, 1.6);
    } else {
      line(g, P1(-1.05, 0.15), P1(1.05, 0.85), [210, 210, 196], 3.4, 1.5);
      line(g, P1(1.05, 0.15), P1(-1.05, 0.85), [210, 210, 196], 3.4, 1.5);
      line(g, P1(0.4, 0.48), P1(1.05, 0.48), [210, 210, 196], 3.4, 1.5);   // 손잡이에 감긴 사슬
      face(g, [P1(-0.18, 0.36), P1(0.18, 0.36), P1(0.18, 0.56), P1(-0.18, 0.56)], [214, 176, 60], lit * 1.1);   // 자물쇠
      line(g, P1(-0.1, 0.56), P1(-0.1, 0.66), [190, 190, 180], 2, 1.5); line(g, P1(0.1, 0.56), P1(0.1, 0.66), [190, 190, 180], 2, 1.5); line(g, P1(-0.1, 0.66), P1(0.1, 0.66), [190, 190, 180], 2, 1.5);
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
    if (!down) cam = Object.assign({ x: 0.1, y: 0.2, z: -0.55, yaw: 0.52, hz: H * 0.38, f: 108 }, s.cam || {});    // 올라가기만: 오른쪽은 창고 벽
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
    if (up && !isDoor(up)) {
      // 머리 위: 위 중간 층참 밑면과 앞 모서리, 거기서 되돌아 올라오는 위층 계단의 밑면 (창고 벽 뒤는 가려진다)
      // (계단 끝이 문으로 막혀 있으면 위층으로 이어지지 않으므로 없다)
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

  // ---------------------------------------------------------------- 회상 컷씬 (되찾는 기억)
  // 스크립트의 { "flashback": "장면" }이 켜고 { "flashback": false }가 끈다 (Game.flashback).
  // 시간 t와 beat(회상 안에서 지나간 대사 수)로 다시 그린다 — 대사가 넘어갈 때마다 장면이 한 단계씩 바뀐다.
  // 시나리오 flashbacks.<장면>.image가 있으면 그 그림을 천천히 당겨 보여 주고(배열이면 대사마다 다음 그림), 없으면 아래에서 그린다.
  //   gurney     이송: 들것에 누워 올려다본 복도 천장, 지나가는 형광등
  //   procedure  수술 준비: 수술등과 둘러선 마스크 쓴 얼굴들, 심전도, 검체 용기
  //   anomaly    이상 반응: 같은 자리에서 몸이 움찔하고, 등불이 뿔 모양으로 번지고, 화면이 찢어지고, 하얗게
  // 색은 렌더러(drawFlashback)가 바랜 기억처럼 다시 입힌다.
  const FB_STEP = 50;   // 20fps로 끊어 그린다 (영사기처럼, 그리고 덜 그리게)
  const fbc = { key: '', data: null };
  const ease = k => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
  const since = (s, t) => (s.tBeat ? t - s.tBeat : 0);   // 지금 대사가 뜬 지 몇 ms
  const appear = (s, t, n, ms) => (s.beat > n ? 1 : s.beat === n ? ease(since(s, t) / ms) : 0);   // n번째 대사와 함께 들어오는 것
  function fbCtx() {
    if (!fbc.g) {
      const c = root.document.createElement('canvas');
      c.width = W; c.height = H;
      fbc.g = c.getContext('2d', { willReadFrequently: true });   // 프레임마다 getImageData로 읽는다
    }
    return fbc.g;
  }
  function ell(g, x, y, rx, ry, rot, fill) { g.beginPath(); g.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); }
  function rrect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function glow(g, x, y, r, rgb, a) {
    if (a <= 0) return;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
  }
  // 아래에서 올려다본 마스크 쓴 얼굴 (등을 등진 역광). rot: 정수리가 향하는 쪽, a: 불투명도, stare: 눈을 크게 뜸
  function maskFace(g, x, y, r, rot, a, stare) {
    if (a <= 0) return;
    g.save(); g.globalAlpha = a; g.translate(x, y); g.rotate(rot);
    ell(g, 0, r * 1.75, r * 1.5, r * 1.05, 0, 'rgb(30,40,40)');                      // 어깨 (수술복, 화면 밖으로)
    ell(g, 0, r * 0.95, r * 0.42, r * 0.5, 0, 'rgb(26,28,28)');                       // 목
    g.beginPath(); g.ellipse(0, 0, r * 0.78, r, 0, 0, Math.PI * 2); g.fillStyle = 'rgb(38,36,36)'; g.fill();
    g.save(); g.clip();
    g.fillStyle = 'rgb(62,84,82)'; g.fillRect(-r, -r * 1.1, r * 2, r * 0.82);       // 수술 모자 (정수리 쪽)
    g.fillStyle = 'rgb(118,130,128)'; g.fillRect(-r, r * 0.04, r * 2, r * 1.2);       // 마스크 (턱 쪽) — 등을 등져 어둡다
    g.strokeStyle = 'rgba(84,96,94,0.9)'; g.lineWidth = 1.2;
    for (const yy of [0.28, 0.52, 0.74]) { g.beginPath(); g.moveTo(-r * 0.7, r * yy); g.lineTo(r * 0.7, r * yy); g.stroke(); }
    g.restore();
    const ey = -r * 0.13;
    for (const sx of [-1, 1]) {
      if (stare) {   // 놀라 크게 뜬 눈
        ell(g, sx * r * 0.3, ey, r * 0.16, r * 0.1, 0, 'rgb(196,198,192)');
        ell(g, sx * r * 0.3, ey, r * 0.05, r * 0.05, 0, 'rgb(10,10,12)');
      } else {
        ell(g, sx * r * 0.3, ey, r * 0.15, r * 0.055, 0, 'rgb(12,12,14)');
        ell(g, sx * r * 0.3 + r * 0.04, ey - r * 0.015, r * 0.035, r * 0.025, 0, 'rgba(232,236,236,0.9)');
      }
    }
    g.strokeStyle = 'rgba(236,236,220,0.7)'; g.lineWidth = 2.5;   // 등빛을 받은 정수리 테두리
    g.beginPath(); g.ellipse(0, 0, r * 0.78, r, 0, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    g.restore();
  }
  // 장갑 낀 손 (오른쪽에서 들어온다)
  function glove(g) {
    g.fillStyle = 'rgb(150,176,190)';
    rrect(g, 0, -20, 96, 40, 18); g.fill();
    for (let i = 0; i < 3; i++) { rrect(g, -18, -18 + i * 12, 30, 10, 5); g.fill(); }
    rrect(g, 6, -34, 12, 22, 6); g.fill();   // 엄지
  }

  // 이송: 들것에 누워 머리 쪽으로 밀려가며 올려다본 복도 천장. 형광등이 위에서 다가와 발치 쪽으로 지나가고, 바퀴가 덜컹거린다.
  //   beat 2 마스크 쓴 사람이 왼쪽 위에서 들여다본다 · beat 3 손목에 번호 띠를 감는 장갑 낀 손
  function shotGurney(g, s, t) {
    const T = t / 1000;
    const ph = (T % 0.92) / 0.92;
    const jolt = ph < 0.1 ? Math.sin(ph / 0.1 * Math.PI) * 3.2 : 0;
    g.save();
    g.translate(Math.sin(T * 1.3) * 2, jolt);
    const VX = 160, VY = -80, K = 300, U = 0.78, SPEED = 1.7, B = H + 30;
    const yOf = d => VY + K / d;
    g.fillStyle = 'rgb(52,58,56)'; g.fillRect(-20, -20, W + 40, H + 40);   // 양옆 벽
    g.fillStyle = 'rgb(112,116,110)';                                       // 천장 (밤이라 형광등 사이는 어둑하다)
    g.beginPath(); g.moveTo(VX, VY); g.lineTo(VX + U * (B - VY), B); g.lineTo(VX - U * (B - VY), B); g.closePath(); g.fill();
    g.strokeStyle = 'rgb(118,124,118)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(VX, VY); g.lineTo(VX + U * (B - VY), B); g.moveTo(VX, VY); g.lineTo(VX - U * (B - VY), B); g.stroke();
    g.strokeStyle = 'rgba(78,82,78,0.8)'; g.lineWidth = 1;   // 천장 판 줄눈: 가로줄은 다가오고, 세로줄은 소실점으로
    for (let d = 0.9 - (T * SPEED) % 0.6; d < 8; d += 0.6) {
      const y = yOf(d);
      if (y > B || y < -4) continue;
      const hw = U * (y - VY);
      g.beginPath(); g.moveTo(VX - hw, y); g.lineTo(VX + hw, y); g.stroke();
    }
    for (const u of [-0.52, -0.26, 0.26, 0.52]) { g.beginPath(); g.moveTo(VX, VY); g.lineTo(VX + u * (B - VY), B); g.stroke(); }
    let spill = 0;
    for (let d = 2.3 - (T * SPEED) % 1.7; d < 8; d += 1.7) {   // 형광등 (d: 등의 가까운 끝)
      const y1 = yOf(d + 0.5), y2 = Math.min(B, yOf(d));
      if (y1 > B || y2 < -6) continue;
      const w1 = 0.17 * (y1 - VY), w2 = 0.17 * (yOf(d) - VY);
      g.fillStyle = 'rgb(66,70,66)';
      g.beginPath(); g.moveTo(VX - w1 - 3, y1 - 2); g.lineTo(VX + w1 + 3, y1 - 2); g.lineTo(VX + w2 + 4, y2 + 2); g.lineTo(VX - w2 - 4, y2 + 2); g.closePath(); g.fill();
      g.fillStyle = 'rgb(255,253,238)';
      g.beginPath(); g.moveTo(VX - w1, y1); g.lineTo(VX + w1, y1); g.lineTo(VX + w2, y2); g.lineTo(VX - w2, y2); g.closePath(); g.fill();
      const cy = (y1 + y2) / 2;
      glow(g, VX, cy, 30 + (y2 - y1) * 1.6, '255,250,230', 0.32);
      spill += Math.max(0, 1 - Math.abs(cy - 110) / 150) * 0.16;
    }
    if (spill > 0) { g.fillStyle = `rgba(255,252,236,${Math.min(0.16, spill)})`; g.fillRect(-20, -20, W + 40, H + 40); }
    // 링거 팩 (오른쪽 위, 흔들린다)
    g.save(); g.translate(234, -10); g.rotate(Math.sin(T * 1.9) * 0.08);
    g.fillStyle = 'rgba(214,224,226,0.6)'; rrect(g, -14, 18, 28, 40, 6); g.fill();
    g.strokeStyle = 'rgba(56,66,68,0.9)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 18); g.moveTo(0, 58); g.quadraticCurveTo(14, 130, -24, 250); g.stroke();
    g.restore();
    // 들것을 미는 사람 (오른쪽 가장자리, 역광)
    const bob = Math.sin(T * 5.4) * 2;
    ell(g, 316, 56 + bob, 40, 46, -0.2, 'rgba(22,26,28,0.96)');
    g.fillStyle = 'rgba(22,26,28,0.96)';
    g.beginPath(); g.moveTo(300, 94 + bob); g.quadraticCurveTo(262, 150, 272, B); g.lineTo(W + 30, B); g.lineTo(W + 30, 80); g.closePath(); g.fill();
    // beat 2: 왼쪽 위에서 들여다보는 얼굴
    const k2 = appear(s, t, 2, 700);
    if (k2 > 0) maskFace(g, 84 - (1 - k2) * 70, 50 - (1 - k2) * 60, 46, Math.atan2(160 - 84, -(110 - 50)), k2, false);
    // beat 3: 내 손목에 번호 띠를 감는 손
    const k3 = appear(s, t, 3, 650);
    if (k3 > 0) {
      g.save(); g.translate(128, B + 20 - k3 * 64); g.rotate(-0.35);
      g.fillStyle = 'rgb(150,132,118)'; rrect(g, -16, -96, 32, 130, 14); g.fill();     // 내 팔
      g.fillStyle = 'rgb(238,238,230)'; g.fillRect(-18, -64, 36, 13);                  // 번호 띠
      g.fillStyle = 'rgb(28,28,28)'; g.font = `bold 9px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('412', 0, -57);
      g.restore();
      g.save(); g.translate(W + 40 - k3 * 150, H - 40); g.rotate(-0.2); g.globalAlpha = 0.95; glove(g); g.restore();
    }
    g.restore();
  }

  // 심전도 모니터. lvl: 이상 반응 단계 (0 평소 · 2~3 빨라짐 · 4~ 흐트러짐)
  function monitor(g, x, y, w, h, T, lvl) {
    g.fillStyle = 'rgb(28,30,32)'; rrect(g, x - 4, y - 4, w + 8, h + 8, 4); g.fill();
    g.fillStyle = 'rgb(8,18,12)'; g.fillRect(x, y, w, h);
    const hr = lvl >= 4 ? 3.1 : lvl >= 2 ? 2.2 : 1.2, base = y + h * 0.62, amp = h * 0.45;
    const shape = p => {
      const f = p - Math.floor(p);
      if (f < 0.08) return Math.sin(f / 0.08 * Math.PI) * 0.12;
      if (f < 0.12) return (f - 0.08) / 0.04;
      if (f < 0.16) return 1 - (f - 0.12) / 0.04 * 1.4;
      if (f < 0.2) return -0.4 + (f - 0.16) / 0.04 * 0.4;
      if (f > 0.34 && f < 0.48) return Math.sin((f - 0.34) / 0.14 * Math.PI) * 0.2;
      return 0;
    };
    g.strokeStyle = 'rgb(120,240,150)'; g.lineWidth = 1.5;
    g.beginPath();
    for (let i = 0; i <= w; i += 1) {
      const tt = T - (w - i) / 55;
      let v = shape(tt * hr);
      if (lvl >= 4) v += Math.sin(tt * 91) * 0.25 + Math.sin(tt * 37) * 0.3;
      const yy = base - v * amp;
      if (i === 0) g.moveTo(x + i, yy); else g.lineTo(x + i, yy);
    }
    g.stroke();
    glow(g, x + w, base, 8, '120,240,150', 0.6);
  }

  // 수술대에 누워 올려다본 수술등과 둘러선 얼굴들 (정수리는 등 쪽, 마스크는 화면 가장자리 쪽).
  //   procedure: beat 1 얼굴들이 들어온다 · 2~3 조금씩 다가온다 · 4 장갑 낀 손이 검체 용기를 들고 들어온다
  //   anomaly:   beat 1 그대로 · 2 몸이 움찔(화면이 튀고 사슬 묶인 손가락이 움직인다), 얼굴들이 물러선다
  //              3 들여다본다 · 4 경보, 등불이 뿔 모양으로 번진다 · 5 흐트러진다 · 6 하얗게 (렌더러가 white로)
  function shotSurgery(g, s, t, anomaly) {
    const T = t / 1000, sb = since(s, t), lvl = anomaly ? s.beat : 0;
    let shake = 0;
    if (anomaly && lvl === 2 && sb < 600) shake = (1 - sb / 600) * 8 * Math.sin(sb / 21);
    if (lvl >= 5) shake += Math.sin(T * 47) * 1.6;
    const zoom = 1 + 0.025 * Math.sin(T * 0.9) + (anomaly ? 0.05 : 0.012 * Math.min(s.beat, 4));
    g.save();
    g.translate(W / 2 + shake, H / 2 + shake * 0.4); g.scale(zoom, zoom); g.rotate(0.05 + Math.sin(T * 0.4) * 0.01); g.translate(-W / 2, -H / 2);
    g.fillStyle = 'rgb(58,68,66)'; g.fillRect(-60, -60, W + 120, H + 120);   // 천장 판
    g.strokeStyle = 'rgba(30,36,36,0.7)'; g.lineWidth = 1;
    for (let x = -60; x < W + 60; x += 46) { g.beginPath(); g.moveTo(x, -60); g.lineTo(x, H + 60); g.stroke(); }
    for (let y = -60; y < H + 60; y += 46) { g.beginPath(); g.moveTo(-60, y); g.lineTo(W + 60, y); g.stroke(); }
    const LX = 160, LY = 96;
    g.strokeStyle = 'rgb(34,38,40)'; g.lineWidth = 16;   // 수술등 팔
    g.beginPath(); g.moveTo(LX + 30, LY - 40); g.lineTo(W + 60, -70); g.stroke();
    let lamp = 1;
    if (lvl >= 4) lamp = (Math.sin(T * 31) + Math.sin(T * 17.3)) > 0.4 ? 1 : 0.4;
    ell(g, LX, LY, 74, 70, 0, 'rgb(30,34,36)');
    ell(g, LX, LY, 66, 62, 0, 'rgb(112,118,114)');
    const rot = lvl >= 4 ? T * 0.7 : 0.3;
    for (let i = 0; i <= 6; i++) {
      const a = rot + i / 6 * Math.PI * 2, r = i === 6 ? 0 : 40;
      const bx = LX + Math.cos(a) * r, by = LY + Math.sin(a) * r * 0.94;
      ell(g, bx, by, 15, 14, 0, 'rgb(64,68,66)');
      ell(g, bx, by, 11.5, 11, 0, `rgb(${Math.round(255 * lamp)},${Math.round(252 * lamp)},${Math.round(236 * lamp)})`);
    }
    glow(g, LX, LY, 180, '255,250,232', 0.55 * lamp);
    monitor(g, 10, 84, 70, 40, T, lvl);
    if (lvl >= 4 && (T * 2.5) % 1 < 0.5) glow(g, 304, 18, 70, '255,40,30', 0.7);   // 경보등
    // 둘러선 얼굴들
    const show = anomaly ? 1 : appear(s, t, 1, 900);
    const lean = anomaly ? (lvl >= 3 ? 1 : 0.6) : Math.min(1, 0.3 + 0.22 * s.beat);
    const recoil = lvl === 2 ? Math.max(0, 1 - sb / 800) * 18 : 0;
    for (const [fx, fy, r, ph] of [[44, 172, 46, 0], [280, 158, 50, 1.7], [232, 6, 40, 3.1], [74, 18, 36, 4.4]]) {
      const dx = LX - fx, dy = LY - fy, dist = Math.hypot(dx, dy);
      const pull = (lean * 18 - recoil) / dist;
      const x = fx + dx * pull + Math.sin(T * 0.8 + ph) * 2, y = fy + dy * pull + Math.cos(T * 0.7 + ph) * 2;
      maskFace(g, x, y, r * (0.9 + 0.1 * lean), Math.atan2(dx, -dy), show, lvl >= 3);
    }
    if (lvl >= 4) {   // 등 테두리 위쪽에서 솟아 바깥으로 휘어 내려가는 뿔 그림자 — 붉은 테를 두르고 k만큼 자란다 (얼굴들보다 앞에)
      const k = lvl >= 5 ? 1 : ease(sb / 1400);
      for (const sx of [-1, 1]) {
        const P0 = [LX + sx * 50, LY - 50], Q = [LX + sx * 112, LY - 124], P1 = [LX + sx * 150, LY - 26];
        const n = 24, tm = 0.25 + 0.75 * k, L = [], Rr = [];
        for (let i = 0; i <= n; i++) {
          const u = tm * i / n, a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
          const x = a * P0[0] + b * Q[0] + c * P1[0], y = a * P0[1] + b * Q[1] + c * P1[1];
          const dx = 2 * (1 - u) * (Q[0] - P0[0]) + 2 * u * (P1[0] - Q[0]), dy = 2 * (1 - u) * (Q[1] - P0[1]) + 2 * u * (P1[1] - Q[1]);
          const len = Math.hypot(dx, dy) || 1, w = 15 * (1 - u * 0.93);
          L.push([x - dy / len * w, y + dx / len * w]); Rr.push([x + dy / len * w, y - dx / len * w]);
        }
        g.beginPath();
        L.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        for (let i = Rr.length - 1; i >= 0; i--) g.lineTo(Rr[i][0], Rr[i][1]);
        g.closePath();
        g.fillStyle = 'rgba(16,10,10,0.93)'; g.fill();
        g.strokeStyle = `rgba(214,64,44,${0.8 * k})`; g.lineWidth = 2; g.stroke();
        g.strokeStyle = 'rgba(70,40,36,0.8)'; g.lineWidth = 1;   // 뿔의 마디
        for (let i = 3; i < n; i += 3) { g.beginPath(); g.moveTo(L[i][0], L[i][1]); g.lineTo(Rr[i][0], Rr[i][1]); g.stroke(); }
      }
      for (const sx of [-1, 1]) glow(g, LX + sx * 20, LY - 18, 18, '255,60,40', 0.8 * k);   // 등 두 개가 붉게 — 눈처럼
    }
    if (!anomaly) {   // beat 4: 검체 용기를 든 손 — 유리 속 검은 것이 붉게 숨 쉰다
      const k = appear(s, t, 4, 900);
      if (k > 0) {
        g.save(); g.translate(W + 80 - k * 150, 122); g.rotate(-0.15);
        glove(g);
        g.fillStyle = 'rgba(204,216,218,0.55)'; rrect(g, -38, -44, 42, 74, 8); g.fill();
        ell(g, -17, -4, 12, 21, 0.2, 'rgb(22,18,20)');
        glow(g, -17, -4, 28, '170,40,30', 0.3 + 0.2 * Math.sin(T * 3));
        g.fillStyle = 'rgb(70,74,76)'; g.fillRect(-40, -50, 46, 8);
        g.restore();
      }
    } else {          // 수술대 사슬에 묶인 내 손 — beat 2부터 손가락이 움직인다
      const tw = lvl >= 2 ? Math.max(0, Math.sin(T * (lvl >= 5 ? 19 : 7))) : 0;
      g.save(); g.translate(150, H + 62); g.rotate(-0.12);
      g.fillStyle = 'rgb(176,156,140)'; rrect(g, -17, -100, 34, 130, 15); g.fill();
      for (let i = 0; i < 4; i++) {
        const len = 12 + 14 * tw;
        g.save(); g.translate(-12 + i * 8, -98); g.rotate((i - 1.5) * 0.12 - tw * 0.25);
        rrect(g, -3.5, -len, 7, len + 4, 3.5); g.fill(); g.restore();
      }
      g.strokeStyle = 'rgb(56,58,60)'; g.lineWidth = 3;
      for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(-32 + i * 10, -74 + (i % 2) * 2, 6, 4, 0, 0, Math.PI * 2); g.stroke(); }
      g.restore();
    }
    g.restore();
  }

  // 시나리오가 준 그림: 화면을 채우고 천천히 당긴다 (대사마다 조금 더)
  function shotImage(g, art, s, t) {
    // 컷이 떠오른 때부터 천천히 당긴다 (같은 그림에 대사가 넘어가면 조금 더)
    const k = 1.04 + 0.05 * Math.min(1, (t - (s.tCut || s.t0)) / 14000) + 0.012 * s.beat;
    const sc = Math.max(W / art.w, H / art.h) * k, w = art.w * sc, h = art.h * sc;
    g.drawImage(art.canvas, (W - w) / 2 + Math.sin(t / 2000) * 2, (H - h) / 2, w, h);
  }
  // 경보·흰빛이 드는 줄: 시나리오 flashbacks.<장면>.alarm·white (Game.flashback이 장면에 옮긴다).
  //   없으면 엔진 그림의 이상 반응 순서 (4줄부터 경보, 6줄에 흰빛), 다른 장면은 없음
  function fxBeats(s) {
    const anomaly = s.shot === 'anomaly';
    return { alarm: s.alarm || (anomaly ? 4 : Infinity), white: s.white || (anomaly ? 6 : Infinity), dark: s.dark || Infinity };
  }
  // 프롤로그 임시 장면 (그림을 받기 전) — 일상에서 쓰러짐까지, 1인칭. 컷 번호는 시나리오 flashbacks.prologue.cuts
  //   1 퇴근길 지하철 창  2 손에 든 휴대폰  3 해 질 녘 건널목  4 갈라지는 건널목(이명·어지럼)  5 바닥에서 본 길 (멀어지는 휴대폰)
  function city(g, T, k) {   // 해 질 녘 하늘과 건물 윤곽
    const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
    sky.addColorStop(0, 'rgb(64,58,92)'); sky.addColorStop(0.6, 'rgb(196,120,96)'); sky.addColorStop(1, 'rgb(232,170,118)');
    g.fillStyle = sky; g.fillRect(-40, -40, W + 80, H * 0.62 + 40);
    let x = -40, i = 0;
    while (x < W + 40) {
      const w = 26 + ((i * 37) % 30), h = 50 + ((i * 53) % 70);
      g.fillStyle = 'rgb(40,38,52)'; g.fillRect(x, H * 0.62 - h, w, h);
      g.fillStyle = 'rgba(255,214,150,0.75)';
      for (let wy = H * 0.62 - h + 6; wy < H * 0.62 - 6; wy += 9) for (let wx = x + 4; wx < x + w - 4; wx += 7) if (((wx * 7 + wy * 3 + i) % 5) < 2) g.fillRect(wx, wy, 3, 4);
      x += w + 2; i++;
    }
    g.fillStyle = 'rgb(70,68,74)'; g.fillRect(-40, H * 0.62, W + 80, H);   // 길
    g.fillStyle = 'rgba(230,226,214,0.85)';                               // 건널목 줄무늬 (원근)
    for (let n = 0; n < 7; n++) {
      const y0 = H * 0.66 + n * n * 2.2 + n * 6, y1 = y0 + 4 + n * 1.4, s0 = 0.55 + n * 0.08;
      g.beginPath(); g.moveTo(W / 2 - W * s0 / 2 * k, y0); g.lineTo(W / 2 + W * s0 / 2 * k, y0); g.lineTo(W / 2 + W * (s0 + 0.04) / 2 * k, y1); g.lineTo(W / 2 - W * (s0 + 0.04) / 2 * k, y1); g.closePath(); g.fill();
    }
    g.fillStyle = 'rgb(30,30,36)'; g.fillRect(W * 0.8, H * 0.28, 4, H * 0.4);   // 신호등
    rrect(g, W * 0.8 - 8, H * 0.2, 20, 26, 3); g.fill();
    ell(g, W * 0.8 + 2, H * 0.2 + 8, 5, 5, 0, 'rgb(230,60,50)'); glow(g, W * 0.8 + 2, H * 0.2 + 8, 22, '255,80,60', 0.35 + 0.1 * Math.sin(T * 3));
    for (let p = 0; p < 5; p++) { g.fillStyle = 'rgba(28,26,34,0.9)'; const px = 40 + p * 52 + (p % 2) * 9, py = H * 0.6; ell(g, px, py - 34, 6, 7, 0, 'rgba(28,26,34,0.9)'); rrect(g, px - 10, py - 27, 20, 34, 6); g.fill(); }
  }
  function shotPrologue(g, s, t) {
    const T = t / 1000, cuts = s.cuts || [], cut = cuts.length ? cuts[Math.min(Math.max(1, s.beat), cuts.length) - 1] : Math.max(1, s.beat);
    const inCut = s.tCut ? t - s.tCut : 0;   // 이 컷이 뜬 지 몇 ms (같은 컷의 여러 줄에 걸쳐 이어진다)
    g.save();
    if (cut === 1 || cut === 2) {   // 지하철 안: 창밖으로 흘러가는 불빛, 손잡이, 앉은 사람들의 윤곽
      g.fillStyle = 'rgb(58,60,66)'; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgb(18,20,30)'; g.fillRect(20, 30, W - 40, 90);
      for (let n = 0; n < 9; n++) { const x = ((n * 71 - T * 260) % (W + 120) + W + 120) % (W + 120) - 60; g.fillStyle = `rgba(255,${200 + (n % 3) * 20},150,0.8)`; g.fillRect(x, 50 + (n % 4) * 14, 46, 2); }
      g.strokeStyle = 'rgb(150,152,156)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 22); g.lineTo(W, 22); g.stroke();
      for (let n = 0; n < 6; n++) { const x = 30 + n * 52; g.beginPath(); g.moveTo(x, 22); g.lineTo(x, 34); g.stroke(); g.lineWidth = 2; g.beginPath(); g.ellipse(x, 40, 5, 6, 0, 0, Math.PI * 2); g.stroke(); g.lineWidth = 3; }
      for (let n = 0; n < 4; n++) { const x = 50 + n * 72; ell(g, x, 146, 15, 17, 0, 'rgb(34,34,40)'); rrect(g, x - 26, 160, 52, 70, 14); g.fillStyle = 'rgb(34,34,40)'; g.fill(); }
      g.fillStyle = 'rgb(84,80,78)'; g.fillRect(0, 196, W, 30);
      if (cut === 2) {   // 손에 든 휴대폰: 짧게 떨고, 말풍선 하나 (글자는 읽히지 않게)
        g.fillStyle = 'rgba(10,10,14,0.55)'; g.fillRect(0, 0, W, H);
        const sh = since(s, t) < 500 ? Math.sin(since(s, t) / 18) * 2 : 0;
        g.translate(sh, 0);
        rrect(g, 116, 40, 88, 170, 10); g.fillStyle = 'rgb(20,20,24)'; g.fill();
        rrect(g, 122, 48, 76, 150, 6); g.fillStyle = 'rgb(214,222,236)'; g.fill();
        glow(g, 160, 120, 110, '200,215,255', 0.28);
        rrect(g, 130, 96, 52, 22, 8); g.fillStyle = 'rgb(255,255,255)'; g.fill();
        g.fillStyle = 'rgb(150,156,170)'; g.fillRect(136, 103, 38, 3); g.fillRect(136, 109, 24, 3);
      }
    } else if (cut === 3 || cut === 4) {   // 건널목. 4는 갈라지고 기울어진다 (이명·어지럼)
      if (cut === 4) {
        const k = ease(inCut / 6000), r = (0.05 + 0.02 * Math.sin(T * 1.7)) * (0.6 + 0.4 * k);
        g.translate(W / 2, H / 2); g.rotate(r); g.translate(-W / 2, -H / 2);
        g.globalAlpha = 1; city(g, T, 1);
        g.globalAlpha = 0.45; g.translate(8 + 6 * Math.sin(T * 2.3), 3); city(g, T, 1.04);
        g.globalAlpha = 1;
      } else city(g, T, 1);
    } else {   // 5 바닥에서 본 길: 옆으로 누운 화면, 지나가는 발들, 멀어지는 휴대폰
      g.translate(W / 2, H / 2); g.rotate(-Math.PI / 2 + 0.08); g.translate(-H / 2, -W / 2);
      const w = H, h = W;
      g.fillStyle = 'rgb(86,82,92)'; g.fillRect(-40, -40, w + 80, h * 0.55 + 40);
      g.fillStyle = 'rgb(62,62,68)'; g.fillRect(-40, h * 0.55, w + 80, h);
      for (let n = 0; n < 4; n++) { const x = ((n * 67 + T * 40) % (w + 80)) - 40; g.fillStyle = 'rgb(26,24,30)'; g.fillRect(x, h * 0.2, 9, h * 0.36); g.fillRect(x + 16, h * 0.24, 9, h * 0.32); }
      const d = ease(inCut / 12000);   // 네 줄에 걸쳐 천천히 멀어진다
      rrect(g, w * 0.4 + d * 60, h * 0.7 - d * 30, 16 - d * 6, 28 - d * 10, 3); g.fillStyle = 'rgb(200,210,230)'; g.fill();
      glow(g, w * 0.4 + d * 60 + 8, h * 0.7 - d * 30 + 14, 30, '200,215,255', 0.3 * (1 - d));
    }
    g.restore();
  }
  // 그림도 그리는 법도 없는 장면: 흰 안개
  function shotBlank(g, s, t) {
    g.fillStyle = 'rgb(150,154,150)'; g.fillRect(0, 0, W, H);
    glow(g, W / 2, H / 2 + Math.sin(t / 900) * 8, 150, '255,255,250', 0.6);
  }
  // 가로로 찢어진 띠 (이상 반응)
  function tear(data, t, amt) {
    let seed = (((t / FB_STEP) | 0) * 7919) >>> 0;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
    for (let n = 0; n < 7; n++) {
      const y0 = Math.floor(rnd() * H), h = 2 + Math.floor(rnd() * 10), dx = Math.round((rnd() - 0.5) * amt);
      if (!dx) continue;
      for (let y = y0; y < Math.min(H, y0 + h); y++) {
        const row = data.subarray(y * W * 4, (y + 1) * W * 4);
        if (dx > 0) row.copyWithin(dx * 4, 0, (W - dx) * 4); else row.copyWithin(0, -dx * 4, W * 4);
      }
    }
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
    // 회상 컷씬 한 프레임: { data, tint, sat, white } — 색·흰빛은 렌더러가 입힌다
    flashback(s, t) {
      const key = `${s.shot}|${Math.floor(t / FB_STEP)}|${s.beat}`;
      if (fbc.key !== key) {
        const g = fbCtx();
        g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        g.lineCap = 'round'; g.lineJoin = 'round';
        const art = HE.Art && HE.Art.flashback ? HE.Art.flashback(s.shot, s.beat) : null;
        if (art) shotImage(g, art, s, t);
        else if (HE.Art && HE.Art.flashbackPending && HE.Art.flashbackPending(s.shot)) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }   // 그림을 읽는 중: 임시 그림을 비추지 않는다
        else if (s.shot === 'gurney') shotGurney(g, s, t);
        else if (s.shot === 'procedure') shotSurgery(g, s, t, false);
        else if (s.shot === 'anomaly') shotSurgery(g, s, t, true);
        else if (s.shot === 'prologue') shotPrologue(g, s, t);
        else shotBlank(g, s, t);
        const img = g.getImageData(0, 0, W, H);
        const { alarm, white: wb } = fxBeats(s);
        // 찢김: 그림이 있으면 경보 줄은 살짝, 실패 줄은 조금 더, 흰빛 줄은 크게 (엔진 그림은 예전대로)
        if (s.beat >= alarm) tear(img.data, t, art ? (s.beat >= wb ? 34 : s.beat >= wb - 1 ? 16 : 8) : s.beat >= wb - 1 ? 34 : 12);
        fbc.key = key; fbc.data = img.data;
      }
      const { alarm, white: wb, dark: db } = fxBeats(s);
      // 기억(회상)은 바랜 차가운 색, 기억이 아닌 장면(프롤로그 — memory: false)은 조금 눅은 제 색
      let tint = s.memory === false ? [1.02, 0.99, 0.95] : [0.9, 0.98, 1.03], sat = s.memory === false ? 0.82 : 0.45, white = 0, dark = 0;
      if (s.beat >= alarm) { tint = [1.07, 0.9, 0.88]; sat = 0.6; }
      if (s.beat >= wb) white = ease(since(s, t) / 1000);
      if (s.beat >= db) dark = ease(since(s, t) / 1600);
      return { data: fbc.data, tint, sat, white, dark };
    },
    // 회상 속 n번째 대사의 컷. 앞 줄과 다르면 화면 전체가 꺼졌다 켜지며 넘어간다 (Game.sayMemory).
    //   그림이 있으면 그림이 같은지(같은 파일은 같은 그림), 없으면 엔진이 줄마다 다르게 그리므로 줄마다 다른 컷
    //   그림이 없고 장면에 cuts(시나리오 flashbacks.<장면>.cuts — 줄마다 컷 번호)가 있으면 같은 번호끼리 같은 컷
    cutKey(shot, beat, s) {
      const art = HE.Art && HE.Art.flashback ? HE.Art.flashback(shot, beat) : null;
      if (art) return art;
      const cuts = s && s.cuts;
      if (cuts && cuts.length) return `${shot}@${cuts[Math.min(Math.max(1, beat), cuts.length) - 1]}`;
      return `${shot}#${Math.max(1, beat)}`;
    },
    // 회상 속 대사가 넘어갈 때 내는 소리 (시나리오가 줄마다 정한 소리, 없으면 수술실 장면은 심전도 비프)
    beatSfx(s) {
      if (s.sfx && s.sfx[s.beat]) return s.sfx[s.beat];   // 시나리오 flashbacks.<장면>.sfx — 이 줄에서 내는 소리
      if (s.shot === 'procedure') return 'monitor';
      if (s.shot === 'anomaly') return s.beat < fxBeats(s).alarm ? 'monitor' : null;
      return null;
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
