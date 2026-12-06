// 몬스터 정면 그림과 빌보드(간호사, 표본 병).
// 시나리오 몬스터에 image(PNG, 배경 투명)가 있으면 HE.Art.load가 그 그림으로 바꾼다.
// 그 전이나 그림을 못 읽으면 아래의 임시 그림(종이색 면 + 먹선 + 빗금)을 쓴다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const PAPER = '#d9cfb3', INK = '#15130f';
  const cache = {};
  const fbWait = {};   // 회상 장면별 그림 읽기 { done, promise } (Art.load)
  const boxes = {};   // 그림 입힌 상자로 그릴 모델 (scenario faces.<model>.box)

  function make(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = INK;
    g.lineWidth = 3;
    draw(g, w, h);
    const d = g.getImageData(0, 0, w, h);
    return { w, h, data: d.data, canvas: c };
  }

  const P = {
    ell(g, x, y, rx, ry, fill, stroke = true, rot = 0) {
      g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) g.stroke();
    },
    poly(g, pts, fill, stroke = true) {
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.closePath();
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) g.stroke();
    },
    line(g, pts, w = 3, color = INK) {
      g.save(); g.lineWidth = w; g.strokeStyle = color;
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.stroke(); g.restore();
    },
    curve(g, pts, w = 3, color = INK) {
      g.save(); g.lineWidth = w; g.strokeStyle = color;
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i + 2 < pts.length + 1; i += 3) g.bezierCurveTo(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], pts[i + 2][0], pts[i + 2][1]);
      g.stroke(); g.restore();
    },
    // clipFn으로 만든 영역 안에 빗금
    hatch(g, clipFn, spacing = 5, angle = 0.8, w = 1.2) {
      g.save();
      for (const fn of [].concat(clipFn)) { g.beginPath(); fn(); g.clip(); }
      g.lineWidth = w; g.strokeStyle = INK;
      const c = Math.cos(angle), s = Math.sin(angle);
      g.beginPath();
      for (let d = -400; d < 400; d += spacing) {
        g.moveTo(200 + c * d - s * 400, 200 + s * d + c * 400);
        g.lineTo(200 + c * d + s * 400, 200 + s * d - c * 400);
      }
      g.stroke(); g.restore();
    },
    flame(g, x, y, s, colors = ['#a8402a', '#d98a3a', '#f0d080']) {
      colors.forEach((col, i) => {
        const k = 1 - i * 0.3;
        g.beginPath();
        g.moveTo(x, y - 40 * s * k);
        g.bezierCurveTo(x + 18 * s * k, y - 14 * s * k, x + 16 * s * k, y + 8 * s * k, x, y + 10 * s * k);
        g.bezierCurveTo(x - 16 * s * k, y + 8 * s * k, x - 18 * s * k, y - 14 * s * k, x, y - 40 * s * k);
        g.fillStyle = col; g.fill();
      });
    },
  };

  const MONSTERS = {
    kappa: () => make(240, 250, g => {
      const skin = '#8fa078', dark = '#3e4a30';
      // 등껍질 테두리 (어깨 뒤로 보이는 거북 등)
      P.ell(g, 120, 150, 78, 70, '#4a4430');
      P.ell(g, 120, 150, 70, 62, '#5d5638', false);
      for (let i = 0; i < 7; i++) { const a = Math.PI * (0.9 + i * 0.2); P.line(g, [[120 + Math.cos(a) * 60, 150 + Math.sin(a) * 52], [120 + Math.cos(a) * 76, 150 + Math.sin(a) * 68]], 2); }
      // 웅크린 다리 (개구리처럼 벌어진 무릎)
      P.poly(g, [[92, 196], [52, 214], [60, 238], [100, 232], [106, 206]], skin);
      P.poly(g, [[148, 196], [188, 214], [180, 238], [140, 232], [134, 206]], skin);
      P.poly(g, [[56, 236], [40, 248], [62, 244], [72, 250], [80, 240]], skin);
      P.poly(g, [[184, 236], [200, 248], [178, 244], [168, 250], [160, 240]], skin);
      // 몸통과 배 비늘
      P.poly(g, [[86, 120], [154, 120], [164, 200], [120, 214], [76, 200]], skin);
      P.poly(g, [[100, 132], [140, 132], [146, 196], [120, 204], [94, 196]], '#c7c08e');
      for (let i = 0; i < 5; i++) P.line(g, [[98 + i * 0.8, 144 + i * 12], [142 - i * 0.8, 144 + i * 12]], 1.6);
      P.hatch(g, [() => { g.moveTo(86, 120); g.lineTo(154, 120); g.lineTo(164, 200); g.lineTo(120, 214); g.lineTo(76, 200); g.closePath(); }, () => g.rect(138, 110, 40, 120)], 4.5, 0.9);
      // 앞으로 늘어뜨린 긴 팔, 갈퀴 손가락
      P.line(g, [[90, 128], [64, 158], [74, 192]], 10); P.line(g, [[90, 128], [64, 158], [74, 192]], 6, skin);
      P.line(g, [[150, 128], [176, 158], [166, 192]], 10); P.line(g, [[150, 128], [176, 158], [166, 192]], 6, skin);
      for (const [x, s] of [[74, -1], [166, 1]]) {
        P.poly(g, [[x - 8, 190], [x - 14 * s - 2, 210], [x - 4, 202], [x, 214], [x + 4, 202], [x + 14 * s + 2, 210], [x + 8, 190]], skin);
      }
      // 납작한 머리
      P.ell(g, 120, 92, 46, 32, skin);
      P.hatch(g, [() => g.ellipse(120, 92, 46, 32, 0, 0, Math.PI * 2), () => g.rect(128, 60, 50, 70)], 4.5, 0.9, 1);
      // 접시를 둘러싼 산발한 머리카락
      const hair = [];
      for (let i = 0; i <= 14; i++) { const a = Math.PI + i * Math.PI / 14; const r = i % 2 ? 40 : 30; hair.push([120 + Math.cos(a) * r, 74 + Math.sin(a) * r * 0.55]); }
      P.poly(g, hair.concat([[150, 78], [90, 78]]), '#1c1a14');
      P.ell(g, 120, 66, 25, 8, '#bfcfc6');
      P.ell(g, 113, 64, 9, 2.5, '#e8f2ec', false);
      // 파충류 눈 (세로 동공)
      for (const x of [97, 143]) {
        P.ell(g, x, 88, 9, 7, '#d8c050');
        P.ell(g, x, 88, 1.8, 6, INK, false);
      }
      P.line(g, [[86, 80], [106, 83]], 3); P.line(g, [[154, 80], [134, 83]], 3);
      // 오리처럼 넓고 납작한 부리
      P.ell(g, 120, 108, 24, 9, '#a88a3a');
      P.line(g, [[98, 108], [142, 108]], 2);
      P.ell(g, 112, 104, 2, 1.5, INK, false); P.ell(g, 128, 104, 2, 1.5, INK, false);
    }),

    rokurokubi: () => make(220, 300, g => {
      // 기모노 몸통
      P.poly(g, [[50, 300], [170, 300], [146, 214], [74, 214]], '#4e3442');
      P.hatch(g, () => { g.moveTo(50, 300); g.lineTo(110, 300); g.lineTo(110, 214); g.lineTo(74, 214); g.closePath(); }, 4, -0.6);
      P.line(g, [[86, 214], [110, 262], [134, 214]], 4, PAPER);
      P.line(g, [[86, 214], [110, 262], [134, 214]], 1.5);
      P.ell(g, 110, 280, 26, 10, PAPER);                                 // 모은 손
      // 길게 늘어난 목
      const neck = [[110, 218], [30, 180], [200, 130], [96, 76]];
      P.curve(g, neck, 17); P.curve(g, neck, 11, PAPER);
      // 머리카락과 얼굴
      P.poly(g, [[70, 40], [88, 16], [124, 12], [142, 38], [150, 120], [136, 92], [128, 70], [86, 70], [80, 100], [64, 126]], INK);
      P.ell(g, 106, 52, 21, 27, PAPER);
      P.line(g, [[94, 48], [102, 50]], 2.5); P.line(g, [[110, 50], [118, 48]], 2.5);
      P.ell(g, 106, 68, 3, 2, '#a02020', false);
      P.poly(g, [[84, 30], [100, 20], [126, 24], [128, 34], [104, 30]], INK);
    }),

    onmoraki: () => make(260, 240, g => {
      P.flame(g, 40, 120, 1.2); P.flame(g, 220, 120, 1.2); P.flame(g, 130, 200, 1.4);
      // 날개
      P.poly(g, [[130, 120], [70, 70], [10, 92], [36, 112], [16, 132], [50, 138], [36, 160], [100, 150]], '#3c3a40');
      P.poly(g, [[130, 120], [190, 70], [250, 92], [224, 112], [244, 132], [210, 138], [224, 160], [160, 150]], '#3c3a40');
      for (let i = 0; i < 5; i++) {
        P.line(g, [[120, 124], [30 + i * 14, 96 + i * 12]], 1.4, PAPER);
        P.line(g, [[140, 124], [230 - i * 14, 96 + i * 12]], 1.4, PAPER);
      }
      // 몸통과 목
      P.ell(g, 130, 146, 30, 46, '#b8b2a0');
      P.hatch(g, [() => g.ellipse(130, 146, 30, 46, 0, 0, Math.PI * 2), () => g.rect(134, 90, 40, 110)], 4, 0.5);
      P.line(g, [[130, 104], [126, 76], [132, 58]], 12); P.line(g, [[130, 104], [126, 76], [132, 58]], 7, '#b8b2a0');
      // 머리와 부리
      P.ell(g, 132, 50, 16, 14, '#b8b2a0');
      P.poly(g, [[120, 54], [86, 76], [124, 62]], '#5a4a30');
      P.ell(g, 138, 46, 4, 4, '#c03020', false);
      P.ell(g, 126, 46, 4, 4, '#c03020', false);
      // 다리
      P.line(g, [[120, 188], [114, 232]], 3); P.line(g, [[140, 188], [146, 232]], 3);
      P.line(g, [[104, 234], [114, 232], [122, 236]], 3); P.line(g, [[136, 236], [146, 232], [156, 234]], 3);
    }),

    guard: () => make(200, 290, g => {
      const coat = '#2e353e';
      P.poly(g, [[70, 290], [80, 196], [120, 196], [130, 290], [104, 290], [100, 220], [96, 290]], '#23282e');
      P.poly(g, [[56, 200], [62, 104], [100, 88], [138, 104], [144, 200]], coat);
      P.line(g, [[100, 92], [100, 200]], 2, '#11151a');
      for (let i = 0; i < 4; i++) P.ell(g, 106, 112 + i * 22, 2.5, 2.5, '#c8b070', false);
      P.poly(g, [[56, 190], [144, 190], [144, 200], [56, 200]], '#151515');
      P.hatch(g, () => { g.moveTo(56, 200); g.lineTo(62, 104); g.lineTo(100, 88); g.lineTo(100, 200); g.closePath(); }, 4, 0.7, 1);
      // 왼팔은 아래로, 오른팔은 경봉을 든다
      P.poly(g, [[62, 108], [46, 176], [58, 180], [72, 120]], coat);
      P.ell(g, 52, 184, 8, 8, '#cdbfa0');
      P.poly(g, [[138, 108], [170, 80], [178, 90], [146, 124]], coat);
      P.ell(g, 176, 80, 8, 8, '#cdbfa0');
      P.line(g, [[172, 86], [196, 8]], 7); P.line(g, [[176, 74], [182, 56]], 4, '#888');
      // 머리와 모자
      P.ell(g, 100, 66, 22, 26, '#cdbfa0');
      P.poly(g, [[78, 58], [122, 58], [122, 64], [78, 64]], INK);          // 챙 그림자
      P.poly(g, [[74, 52], [80, 30], [120, 30], [126, 52]], '#20262c');
      P.poly(g, [[70, 52], [130, 52], [124, 60], [76, 60]], '#0f1215');
      P.ell(g, 100, 40, 5, 4, '#c8b070', false);
      P.line(g, [[92, 80], [108, 80]], 2);
    }),

    baphomet: () => make(300, 300, g => {
      // 날개
      P.poly(g, [[150, 150], [96, 96], [20, 70], [8, 120], [30, 112], [14, 160], [40, 150], [34, 196], [100, 176]], '#2c2a2e');
      P.poly(g, [[150, 150], [204, 96], [280, 70], [292, 120], [270, 112], [286, 160], [260, 150], [266, 196], [200, 176]], '#2c2a2e');
      for (let i = 0; i < 6; i++) {
        P.line(g, [[132, 150], [24 + i * 13, 92 + i * 16]], 1.3, '#8a8478');
        P.line(g, [[168, 150], [276 - i * 13, 92 + i * 16]], 1.3, '#8a8478');
      }
      // 다리 (앉은 자세, 털)
      P.poly(g, [[96, 230], [70, 290], [130, 292], [150, 250], [170, 292], [230, 290], [204, 230]], '#3b3530');
      P.hatch(g, () => { g.moveTo(96, 230); g.lineTo(70, 290); g.lineTo(230, 290); g.lineTo(204, 230); g.closePath(); }, 3.5, 1.2, 1.1);
      P.poly(g, [[66, 288], [84, 288], [80, 298], [62, 298]], INK); P.poly(g, [[216, 288], [234, 288], [238, 298], [220, 298]], INK);
      // 몸통
      P.poly(g, [[104, 236], [100, 150], [124, 124], [176, 124], [200, 150], [196, 236]], PAPER);
      P.hatch(g, () => { g.moveTo(104, 236); g.lineTo(100, 150); g.lineTo(124, 124); g.lineTo(150, 124); g.lineTo(150, 236); g.closePath(); }, 4, 0.6);
      P.curve(g, [[120, 170], [135, 182], [165, 182], [180, 170]], 1.5);
      // 팔: 오른팔 위, 왼팔 아래
      P.poly(g, [[176, 132], [222, 98], [232, 62], [242, 66], [234, 106], [190, 150]], PAPER);
      P.poly(g, [[124, 132], [84, 176], [70, 214], [80, 218], [96, 184], [112, 156]], PAPER);
      P.line(g, [[236, 64], [238, 44]], 3); P.line(g, [[74, 216], [70, 236]], 3);
      // 염소 머리
      P.curve(g, [[132, 70], [90, 56], [84, 20], [110, 18]], 9);          // 뿔
      P.curve(g, [[168, 70], [210, 56], [216, 20], [190, 18]], 9);
      P.curve(g, [[132, 70], [90, 56], [84, 20], [110, 18]], 4, '#8c8270');
      P.curve(g, [[168, 70], [210, 56], [216, 20], [190, 18]], 4, '#8c8270');
      P.poly(g, [[120, 78], [96, 70], [104, 86]], '#bdb39a'); P.poly(g, [[180, 78], [204, 70], [196, 86]], '#bdb39a');
      P.poly(g, [[124, 64], [176, 64], [170, 104], [160, 126], [140, 126], [130, 104]], '#bdb39a');
      P.poly(g, [[140, 124], [160, 124], [150, 146]], '#5a5248');           // 수염
      P.ell(g, 138, 84, 5, 3, '#e0a030', false); P.ell(g, 162, 84, 5, 3, '#e0a030', false);
      P.line(g, [[146, 110], [154, 110]], 2);
      // 이마의 별과 횃불
      const star = [];
      for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * 4 * Math.PI / 5; star.push([150 + Math.cos(a) * 6, 72 + Math.sin(a) * 6]); }
      P.line(g, star.concat([star[0]]), 1.4, '#f0e0a0');
      P.line(g, [[150, 62], [150, 44]], 4);
      P.flame(g, 150, 42, 0.8);
    }),
  };

  const SPRITES = {
    nurse: () => Object.assign(make(64, 128, g => {
      g.lineWidth = 2;
      P.ell(g, 32, 124, 18, 4, 'rgba(0,0,0,0.6)', false);
      P.poly(g, [[25, 92], [24, 122], [29, 122], [30, 96]], '#d8d2c4'); P.poly(g, [[39, 92], [40, 122], [35, 122], [34, 96]], '#d8d2c4');
      P.poly(g, [[18, 96], [22, 46], [32, 40], [42, 46], [46, 96]], '#e6e2d6');
      P.poly(g, [[24, 60], [40, 60], [42, 94], [22, 94]], '#f2f0e8');
      P.poly(g, [[22, 48], [14, 80], [20, 82], [26, 56]], '#e6e2d6'); P.poly(g, [[42, 48], [50, 80], [44, 82], [38, 56]], '#e6e2d6');
      P.ell(g, 32, 30, 9, 11, '#d8c8b0');
      P.poly(g, [[22, 28], [24, 16], [40, 16], [42, 28], [40, 22], [24, 22]], '#2a2420');
      P.poly(g, [[24, 16], [26, 10], [38, 10], [40, 16]], '#f4f2ea');
      g.fillStyle = '#c02020'; g.fillRect(31, 11, 2, 4); g.fillRect(30, 12, 4, 2);
      g.fillStyle = INK; g.fillRect(28, 30, 2, 2); g.fillRect(34, 30, 2, 2);
    }), { worldH: 0.92 }),
    // NPC 임시 그림 (ChatGPT 그림이 오면 sprites.<model>.image로 바뀐다 — art/REQUESTS.md 시트 M)
    patient409: () => Object.assign(make(64, 128, g => {   // 4F 휴게실: 깡마른 피험체, 환자복, 손목 붕대
      g.lineWidth = 2;
      P.ell(g, 32, 124, 16, 4, 'rgba(0,0,0,0.6)', false);
      P.poly(g, [[26, 96], [25, 122], [30, 122], [31, 98]], '#c8b8a0'); P.poly(g, [[38, 96], [39, 122], [34, 122], [33, 98]], '#c8b8a0');
      P.poly(g, [[20, 100], [22, 48], [32, 42], [42, 48], [44, 100]], '#9fb4b0');
      P.line(g, [[32, 46], [32, 98]], 1.2, '#6f8480');
      P.poly(g, [[22, 50], [17, 86], [22, 88], [26, 58]], '#9fb4b0'); P.poly(g, [[42, 50], [47, 86], [42, 88], [38, 58]], '#9fb4b0');
      P.poly(g, [[17, 86], [16, 94], [21, 95], [22, 88]], '#c8b8a0'); P.poly(g, [[47, 86], [48, 94], [43, 95], [42, 88]], '#c8b8a0');
      g.fillStyle = '#f0ece0'; g.fillRect(16, 83, 7, 4);
      P.ell(g, 32, 30, 8, 11, '#cdbca2');
      P.poly(g, [[24, 26], [26, 18], [38, 18], [40, 26], [38, 22], [26, 22]], '#4a443c');
      g.fillStyle = 'rgba(40,30,30,0.5)'; g.fillRect(27, 32, 4, 2); g.fillRect(33, 32, 4, 2);
      g.fillStyle = INK; g.fillRect(28, 30, 3, 2); g.fillRect(34, 30, 3, 2);
    }), { worldH: 0.9 }),
    old_woman: () => Object.assign(make(64, 128, g => {   // 3F 보호자 대기실: 카디건, 긴 치마, 보온병
      g.lineWidth = 2;
      P.ell(g, 32, 124, 17, 4, 'rgba(0,0,0,0.6)', false);
      P.poly(g, [[26, 108], [25, 122], [30, 122], [30, 108]], '#8a7a6a'); P.poly(g, [[38, 108], [39, 122], [34, 122], [34, 108]], '#8a7a6a');
      P.poly(g, [[19, 110], [22, 78], [42, 78], [45, 110]], '#4a4a5a');
      P.poly(g, [[20, 84], [22, 54], [32, 48], [42, 54], [44, 84]], '#d8d0c0');
      P.poly(g, [[19, 86], [21, 54], [29, 49], [29, 86]], '#7a3e3a'); P.poly(g, [[45, 86], [43, 54], [35, 49], [35, 86]], '#7a3e3a');
      P.poly(g, [[27, 64], [37, 64], [37, 82], [27, 82]], '#5a7a8a');
      P.poly(g, [[29, 60], [35, 60], [35, 64], [29, 64]], '#3a3a3a');
      P.poly(g, [[21, 56], [24, 74], [30, 74], [26, 58]], '#7a3e3a'); P.poly(g, [[43, 56], [40, 74], [34, 74], [38, 58]], '#7a3e3a');
      P.ell(g, 32, 40, 8, 10, '#d4c2aa');
      P.ell(g, 32, 32, 9, 5, '#e8e4dc'); P.ell(g, 32, 27, 4, 3, '#e8e4dc');
      g.fillStyle = INK; g.fillRect(28, 41, 2, 1); g.fillRect(34, 41, 2, 1);
    }), { worldH: 0.8 }),
    doctor: () => Object.assign(make(64, 128, g => {   // 2F 의국: 얼룩진 흰 가운, 안경, 청진기
      g.lineWidth = 2;
      P.ell(g, 32, 124, 18, 4, 'rgba(0,0,0,0.6)', false);
      P.poly(g, [[25, 98], [24, 122], [30, 122], [31, 100]], '#3a3c44'); P.poly(g, [[39, 98], [40, 122], [34, 122], [33, 100]], '#3a3c44');
      P.poly(g, [[17, 104], [21, 46], [32, 40], [43, 46], [47, 104]], '#e4e0d4');
      P.poly(g, [[28, 44], [36, 44], [34, 70], [30, 70]], '#5a6a80');
      P.line(g, [[28, 46], [24, 60], [30, 66], [36, 60], [36, 46]], 1.6, '#2a2a2a');
      P.poly(g, [[21, 48], [15, 84], [21, 86], [26, 56]], '#e4e0d4'); P.poly(g, [[43, 48], [49, 84], [43, 86], [38, 56]], '#e4e0d4');
      g.fillStyle = '#9a3a30'; g.fillRect(40, 78, 5, 7); g.fillRect(24, 92, 4, 5);
      P.ell(g, 32, 29, 9, 11, '#d6c4aa');
      P.poly(g, [[23, 26], [24, 16], [40, 16], [41, 26], [38, 20], [26, 20]], '#3a3430');
      g.lineWidth = 1; g.strokeRect(25.5, 27.5, 5, 4); g.strokeRect(33.5, 27.5, 5, 4); P.line(g, [[30.5, 29], [33.5, 29]], 1, INK);
    }), { worldH: 0.93 }),
    clerk: () => Object.assign(make(64, 128, g => {   // 1F 편의점: 조끼 유니폼, 빈 이름표, 굳은 미소
      g.lineWidth = 2;
      P.ell(g, 32, 124, 16, 4, 'rgba(0,0,0,0.6)', false);
      P.poly(g, [[25, 96], [24, 122], [30, 122], [31, 98]], '#2e3038'); P.poly(g, [[39, 96], [40, 122], [34, 122], [33, 98]], '#2e3038');
      P.poly(g, [[20, 98], [22, 46], [32, 42], [42, 46], [44, 98]], '#d8d4c8');
      P.poly(g, [[21, 96], [22, 50], [29, 46], [29, 96]], '#3f6e58'); P.poly(g, [[43, 96], [42, 50], [35, 46], [35, 96]], '#3f6e58');
      g.fillStyle = '#f0ecd8'; g.fillRect(36, 58, 6, 3);
      P.poly(g, [[22, 50], [17, 84], [22, 86], [26, 58]], '#d8d4c8'); P.poly(g, [[42, 50], [47, 84], [42, 86], [38, 58]], '#d8d4c8');
      P.ell(g, 32, 30, 8, 10, '#dccbb2');
      P.poly(g, [[24, 28], [24, 18], [40, 18], [40, 28], [38, 22], [26, 22]], '#1e1a18');
      g.fillStyle = INK; g.fillRect(28, 30, 2, 2); g.fillRect(34, 30, 2, 2);
      P.line(g, [[28, 35], [32, 37], [36, 35]], 1.2, INK);
    }), { worldH: 0.88 }),
    outpatient: () => Object.assign(make(64, 128, g => {   // 1F 대기실: 낡은 점퍼, 번호표를 쥔 잿빛 남자
      g.lineWidth = 2;
      P.ell(g, 32, 124, 17, 4, 'rgba(0,0,0,0.6)', false);
      P.poly(g, [[25, 96], [24, 122], [30, 122], [31, 98]], '#4a4a50'); P.poly(g, [[39, 96], [40, 122], [34, 122], [33, 98]], '#4a4a50');
      P.poly(g, [[19, 98], [21, 46], [32, 41], [43, 46], [45, 98]], '#6a5a44');
      P.line(g, [[32, 44], [32, 96]], 1.2, '#3a3024');
      P.poly(g, [[21, 48], [16, 82], [22, 84], [26, 56]], '#6a5a44'); P.poly(g, [[43, 48], [38, 70], [32, 72], [34, 64], [38, 56]], '#6a5a44');
      g.fillStyle = '#f2eee0'; g.fillRect(29, 64, 5, 7);
      P.ell(g, 32, 30, 9, 11, '#b8b0a4');
      P.poly(g, [[23, 26], [25, 17], [39, 17], [41, 26], [38, 21], [26, 21]], '#5a5450');
      g.fillStyle = INK; g.fillRect(28, 31, 2, 1); g.fillRect(34, 31, 2, 1);
    }), { worldH: 0.9 }),
    specimen_jar: () => Object.assign(make(64, 96, g => {
      g.lineWidth = 2;
      P.line(g, [[18, 96], [22, 66]], 3); P.line(g, [[46, 96], [42, 66]], 3);
      P.poly(g, [[14, 64], [50, 64], [50, 70], [14, 70]], '#5a5450');
      P.poly(g, [[16, 62], [16, 14], [48, 14], [48, 62]], '#8faa98');
      P.poly(g, [[18, 60], [18, 26], [46, 26], [46, 60]], '#6a8a50', false);
      // 손가락 일곱 개
      P.ell(g, 32, 48, 8, 9, '#d8d0b0', false);
      for (let i = 0; i < 7; i++) P.line(g, [[25 + i * 2.3, 42], [22 + i * 3, 30 - (i % 2) * 3]], 2, '#d8d0b0');
      P.poly(g, [[14, 14], [50, 14], [48, 6], [16, 6]], '#3a3634');
      P.line(g, [[20, 20], [20, 56]], 2, '#c8e0d0');
    }), { worldH: 0.62 }),
  };

  HE.Art = {
    // state: 몬스터 고유 규칙의 상태(behavior.artState). 그 상태의 그림이 있으면 그것을 쓴다.
    monster(id, state) {
      if (state && cache[`m:${id}@${state}`]) return cache[`m:${id}@${state}`];
      if (!(('m:' + id) in cache)) cache['m:' + id] = MONSTERS[id] ? MONSTERS[id]() : fallback(id);
      return cache['m:' + id];
    },
    sprite(model) {
      if (!(('s:' + model) in cache)) cache['s:' + model] = SPRITES[model] ? SPRITES[model]() : null;
      return cache['s:' + model];
    },
    has: id => !!MONSTERS[id],
    // 전투 연출 시트: { w, h, data, def: { size, pivot, frames: [[x, y, w, h, ms], …] } } 또는 null
    fx(name) { return cache['fx:' + name] || null; },

    // 상자 오브젝트의 앞면 그림 (scenario faces.<model>.image). 없으면 null → 렌더러는 원래 무늬를 쓴다.
    //   side: 그림 좌우 가장자리의 평균 색 (상자 옆면·윗면 색으로 쓴다)
    face(model) {
      const f = cache['f:' + model];
      if (!f) return null;
      if (!f.side) {
        let r = 0, g = 0, b = 0, n = 0;
        const band = Math.max(1, Math.round(f.w * 0.1));
        for (let y = 0; y < f.h; y++) for (const x0 of [0, f.w - band]) for (let x = x0; x < x0 + band; x++) {
          const i = (y * f.w + x) * 4;
          if (f.data[i + 3] < 200) continue;
          r += f.data[i]; g += f.data[i + 1]; b += f.data[i + 2]; n++;
        }
        f.side = n ? [r / n, g / n, b / n] : [128, 128, 128];
      }
      return f;
    },
    // 그림 입힌 상자 (faces.<model>.box): 칸에 고정된 상자의 면에 그림을 붙인다. 두 가지:
    //   긴 물건 (end 그림이 있다 — 침대·수술대, kind 'long'): 긴 옆면에 image, 끝면에 end, 매트리스 윗면에 top
    //   정면 물건 (end가 없다 — 찬장·사물함·책상…, kind 'front'): 앞면에 image, 옆·뒷면·윗면은 정면 그림에서 만든다 (frontBox)
    // 아직 못 읽은 그림이 있으면 null (렌더러는 빌보드로 그리고 다음 프레임에 다시 묻는다)
    box(model) {
      const cfg = boxes[model];
      if (!cfg) return null;
      const key = 'b:' + model;
      if (key in cache) return cache[key];
      const side = this.face(model), end = this.face(model + '@end'), top = this.face(model + '@top');
      if (!side || (cfg.end && !end) || (cfg.top && !top)) return null;
      return (cache[key] = end ? this.longBox(side, end, top, cfg) : this.frontBox(side, top, cfg, this.face(model + '@open')));
    },
    // 긴 물건. 높이는 옆면 그림에서 잰다 (모두 상자 높이 비율, 0 바닥 → 1 꼭대기):
    //   mat — 매트리스 윗면 (가운데 줄들의 맨 위 불투명 점의 중앙값). 윗면 그림은 상자 꼭대기가 아니라 여기에 붙는다
    //   head·foot — 머리·발치 쪽 틀 꼭대기 (그림 양 끝 8%의 맨 위 점). 더 높은 쪽이 머리 (headLeft: 그림 왼쪽이 머리)
    //   endMat — 끝면 그림 안의 매트리스 윗면 (위쪽 틀 아래, 성긴 창살 줄을 지나 처음으로 한 줄 대부분이 불투명해지는 곳.
    //            틀 없이 위가 바로 매트리스·쿠션이면 mat 그대로)
    //   endX0·endXW — 끝면 그림에서 상자 폭에 맞출 가로 범위 (매트리스 높이 아래 가장 꽉 찬 줄의 양 끝 — 밖으로 늘어진 사슬은 뺀다)
    //   core — faces.core일 때 받침 기둥이 시작하는 높이 (매트리스 덩어리 바로 아래 성긴 줄). 그 아래는 면이 아니라
    //          상자 가운데를 지나는 두 판(긴 쪽은 옆면 그림, 짧은 쪽은 끝면 그림)에 그린다 — 가운데 기둥 하나로 보이게 (수술대)
    // 끝면 그림은 머리판이다. 발치 끝면은 매트리스 위쪽만 foot 높이로 줄여 쓴다 (낮은 발치 틀)
    longBox(side, end, top, cfg) {
      const opaque = (img, x, y) => img.data[(y * img.w + x) * 4 + 3] >= 128;
      const fill = (img, y) => { let n = 0; for (let x = 0; x < img.w; x++) if (opaque(img, x, y)) n++; return n / img.w; };
      const firstRow = x => { for (let y = 0; y < side.h; y++) if (opaque(side, x, y)) return y; return side.h; };
      const rows = (a, b) => { const r = []; for (let x = Math.floor(side.w * a); x < Math.ceil(side.w * b); x++) r.push(firstRow(x)); return r; };
      const mid = rows(0.35, 0.85).sort((p, q) => p - q);
      const matRow = mid[mid.length >> 1];
      const mat = Math.max(0.05, Math.min(0.95, 1 - matRow / side.h));
      const L = Math.min(...rows(0, 0.08)), R = Math.min(...rows(0.92, 1));
      const head = 1 - Math.min(L, R) / side.h, foot = Math.max(mat + 0.02, 1 - Math.max(L, R) / side.h);
      let endMat = mat, dense = false, sparse = false;
      for (let y = 0; y < end.h; y++) {
        const n = fill(end, y);
        if (n > 0.6) dense = true;
        if (dense && n < 0.5) sparse = true;
        else if (sparse && n > 0.85) { endMat = Math.max(0.05, Math.min(0.95, 1 - y / end.h)); break; }
      }
      // 끝면 가로 범위: 매트리스 높이부터 그림 높이 12% 안에서 가장 꽉 찬 줄
      let best = -1, by = 0;
      const ey0 = Math.round((1 - endMat) * end.h);
      for (let y = ey0; y < Math.min(end.h, ey0 + Math.ceil(end.h * 0.12)); y++) { const n = fill(end, y); if (n > best) { best = n; by = y; } }
      let ex0 = 0, ex1 = end.w - 1;
      while (ex0 < ex1 && !opaque(end, ex0, by)) ex0++;
      while (ex1 > ex0 && !opaque(end, ex1, by)) ex1--;
      let core = 0;
      if (cfg.core) {
        let y = matRow;
        while (y < side.h && fill(side, y) >= 0.5) y++;
        core = Math.max(0, 1 - y / side.h);
      }
      return { kind: 'long', side, end, top, mat, head, foot: Math.min(head, foot), headLeft: L <= R, endMat, endX0: ex0, endXW: ex1 - ex0 + 1, core };
    },
    // 정면 물건: 앞면 그림 하나로 상자를 감싼다. 옆면·뒷면은 그림을 새로 만든다 —
    //   모서리: 정면 그림 좌우 가장자리 띠(폭의 6%)를 그대로 (같은 모서리를 옆에서 본 것. 다리·바퀴·틀 기둥도 따라온다)
    //   그 사이: 그 줄이 정면에서 대부분 불투명(60% 이상)하면 가장자리 띠의 평균 색으로 칠한 판, 아니면 비운다
    //            (카트 다리 사이·난간 아래처럼 정면에서 뚫린 높이는 옆에서도 뚫린다)
    //   mat — 윗면 높이: 위에서부터 처음으로 꽉 찬 줄(80% 이상)이 그림 높이의 5% 넘게 이어지는 곳 (카트는 난간 아래 판)
    //   top — 윗면 그림: 정면 그림의 윗면 줄 색을 깊이 방향으로 늘인 띠 (책상·카트 윗면. 눈높이보다 높은 물건은 안 보인다)
    //   depth — 앞면 폭에 대한 깊이 비율 (faces.depth, 없으면 0.5). 옆면 그림 폭도 이 비율로 만든다
    frontBox(img, top, cfg, open) {
      const { w, h, data } = img;
      const op = (x, y) => data[(y * w + x) * 4 + 3] >= 128;
      let x0 = w, x1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (op(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
      if (x1 < 0) return null;
      const span = x1 - x0 + 1, k = Math.max(2, Math.round(span * 0.06));
      const fills = [], cols = [];
      for (let y = 0; y < h; y++) {
        let n = 0;
        for (let x = x0; x <= x1; x++) if (op(x, y)) n++;
        fills.push(n / span);
        // 판 색: 양쪽 가장자리에서 처음 만나는 불투명한 덩어리의 k점 (테두리 선 안쪽). 그 덩어리가 가늘고 떨어져 있으면 (카트의 기둥) 그 안쪽 몸체에서
        let r = 0, g = 0, b = 0, m = 0;
        for (const s of [1, -1]) {
          let x = s > 0 ? x0 : x1;
          const inside = () => x >= x0 && x <= x1;
          while (inside() && !op(x, y)) x += s;
          let e = x;
          while (e >= x0 && e <= x1 && op(e, y)) e += s;
          let g2 = e;
          while (g2 >= x0 && g2 <= x1 && !op(g2, y)) g2 += s;
          if (Math.abs(e - x) < span * 0.08 && g2 !== e && g2 >= x0 && g2 <= x1 && Math.abs(g2 - (s > 0 ? x0 : x1)) < span * 0.3) x = g2;
          x += s * Math.max(1, Math.round(k * 0.3));   // 맨 바깥 테두리 선은 빼고
          for (let j = 0; j < k && inside(); j++, x += s) {
            const i = (y * w + x) * 4;
            if (data[i + 3] < 128) continue;
            r += data[i]; g += data[i + 1]; b += data[i + 2]; m++;
          }
        }
        cols.push(m ? [r / m, g / m, b / m] : null);
      }
      for (let y = 0; y < h; y++) if (!cols[y]) cols[y] = cols.slice(0, y).reverse().find(c => c) || cols.slice(y).find(c => c) || [128, 128, 128];
      const run = Math.max(2, Math.round(h * 0.05));
      let sRow = 0;
      for (let y = 0; y + run <= h; y++) {
        let ok = true;
        for (let j = 0; j < run && ok; j++) ok = fills[y + j] >= 0.8;
        if (ok) { sRow = y; break; }
      }
      const depth = cfg.depth > 0 ? cfg.depth : 0.5;
      const panel = pw => {
        const out = new Uint8ClampedArray(pw * h * 4), kk = Math.min(k, pw >> 1);
        for (let y = 0; y < h; y++) {
          const solid = fills[y] >= 0.6, c = cols[y];
          for (let p = 0; p < pw; p++) {
            const o = (y * pw + p) * 4;
            const sx = p < kk ? x0 + p : p >= pw - kk ? x1 - (pw - 1 - p) : -1;
            const si = sx >= 0 ? (y * w + sx) * 4 : -1;
            if (si >= 0 && data[si + 3] >= 128) { out[o] = data[si]; out[o + 1] = data[si + 1]; out[o + 2] = data[si + 2]; out[o + 3] = 255; }
            else if (solid) { out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; }
          }
        }
        return { w: pw, h, data: out };
      };
      let topImg = top;
      if (!topImg) {
        const ty = Math.min(h - 1, sRow + Math.max(1, Math.round(h * 0.015))), d = new Uint8ClampedArray(span * 4);
        for (let p = 0; p < span; p++) {
          const si = (ty * w + x0 + p) * 4, c = data[si + 3] >= 128 ? [data[si], data[si + 1], data[si + 2]] : cols[ty];
          d[p * 4] = c[0]; d[p * 4 + 1] = c[1]; d[p * 4 + 2] = c[2]; d[p * 4 + 3] = 255;
        }
        topImg = { w: span, h: 1, data: d };
      }
      return {
        kind: 'front', side: img, open, flank: panel(Math.max(2 * k + 2, Math.round(span * depth))), back: panel(span),
        top: topImg, mat: Math.max(0.05, 1 - sRow / h), depth,
      };
    },
    // 회상 컷씬 그림 (scenario flashbacks.<장면>.image). 배열이면 회상 속 n번째 대사에 n번째 그림 (모자라면 마지막 것).
    // 없으면 null — scenes.js가 직접 그린다
    flashback(shot, beat) {
      const list = cache['fb:' + shot];
      return list ? list[Math.max(0, Math.min(list.length - 1, (beat || 1) - 1))] || null : null;
    },
    // 그 장면의 그림을 아직 읽는 중인가 (시나리오에 그림이 있는데 다 읽지 못함 — 그동안 임시 그림 대신 검은 화면)
    flashbackPending(shot) { const s = fbWait[shot]; return !!s && !s.done; },
    // 그 장면의 그림을 다 읽으면 (못 읽어도) 풀리는 약속 — Game.flashback이 검은 화면에서 기다린다
    flashbackReady(shot) { const s = fbWait[shot]; return s ? s.promise : Promise.resolve(); },
    // 떠도는 악마의 실루엣: 정면 그림의 알파만 흐리게 번진 형체 (src/wander.js). 색은 렌더러가 칠한다.
    //   모양으로 무엇인지 짐작은 가지만 확실하지는 않게. 그림이 나중에 읽히면 다시 만든다.
    //   pad: 위아래·좌우로 번진 여백(점), core: 번지기 전 형체의 높이(점)
    silhouette(id) {
      const src = this.monster(id);
      const key = 'sil:' + id, old = cache[key];
      if (old && old.src === src) return old;
      const SH = 72, R = 3;
      const sh = SH, sw = Math.max(8, Math.round(src.w * SH / src.h));
      const W = sw + R * 4, H = sh + R * 4;
      let a = new Float32Array(W * H);
      // 상자 평균으로 줄인다
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        const x0 = Math.floor(x * src.w / sw), x1 = Math.max(x0 + 1, Math.floor((x + 1) * src.w / sw));
        const y0 = Math.floor(y * src.h / sh), y1 = Math.max(y0 + 1, Math.floor((y + 1) * src.h / sh));
        let sum = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { sum += src.data[(yy * src.w + xx) * 4 + 3]; n++; }
        a[(y + R * 2) * W + x + R * 2] = sum / n / 255;
      }
      // 상자 흐림 두 번 (가우스 비슷하게)
      const blur = (inp) => {
        const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          let s = 0; for (let k = -R; k <= R; k++) { const xx = x + k; if (xx >= 0 && xx < W) s += inp[y * W + xx]; }
          tmp[y * W + x] = s / (2 * R + 1);
        }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          let s = 0; for (let k = -R; k <= R; k++) { const yy = y + k; if (yy >= 0 && yy < H) s += tmp[yy * W + x]; }
          out[y * W + x] = s / (2 * R + 1);
        }
        return out;
      };
      a = blur(blur(a));
      // R: 가장자리 세기 (번진 테두리에서 가장 크다), A: 짙기
      const data = new Uint8ClampedArray(W * H * 4);
      for (let i = 0; i < W * H; i++) {
        const v = Math.min(1, a[i] * 1.35);   // 가운데는 짙게, 가장자리만 번지게
        const rim = Math.min(1, 4 * a[i] * (1 - a[i]) * 1.15);
        data[i * 4] = rim * 255; data[i * 4 + 1] = 0; data[i * 4 + 2] = 0; data[i * 4 + 3] = v * 255;
      }
      return (cache[key] = { w: W, h: H, data, src, pad: R * 2, core: sh });
    },
    // 시나리오의 그림을 읽어 임시 그림 대신 쓴다. 단일 파일 빌드는 HE_BUNDLE.images에 들어 있다.
    //   monsters.<id>.image          기본 정면 그림
    //   monsters.<id>.images.<상태>   고유 규칙의 상태별 그림 (갓파 dry, 바포메트 solve/coagula).
    //                                배열이면 그 그림들 사이를 오가며 떨린다 (바포메트 imbalance)
    //   sprites.<model>.image        복도 빌보드 (worldH가 없으면 임시 그림의 키를 따른다)
    //   flashbacks.<장면>.image       회상 컷씬 그림 (화면을 채우게 잘라 쓴다). 배열이면 대사마다 한 장씩
    // 실패해도 게임은 임시 그림으로 계속된다.
    load(world, base) {
      const bundled = (root.HE_BUNDLE && root.HE_BUNDLE.images) || {};
      const sc = world.sc;
      const jobs = [], flickers = [];
      const add = (key, path, maxH, extra) => jobs[jobs.push(
        fromImage(bundled[path] || `${base}/${path}`, maxH)
          .then(art => { cache[key] = Object.assign(art, extra); })
          .catch(e => console.warn(`그림 ${path}을 읽지 못해 임시 그림을 쓴다: ${e.message}`))) - 1];
      // 회상 컷씬 그림: 화면(320×220)을 덮고 천천히 당기므로 두 배 남짓 높이로.
      //   같은 파일을 여러 줄에 쓰면 한 번만 읽어 같은 그림을 쓴다 (같은 컷 — 화면이 꺼졌다 켜지지 않는다).
      //   장면마다 제 그림이 다 읽히면 바로 쓴다 (다른 그림을 기다리지 않는다 — flashbackPending·flashbackReady).
      //   새 게임에서 곧바로 나오는 프롤로그 장면을 맨 먼저 읽는다
      const fbShots = Object.keys(sc.flashbacks || {});
      const first = new Set((sc.prologue || []).map(c => c && typeof c.flashback === 'string' ? c.flashback : null).filter(Boolean));
      fbShots.sort((a, b) => (first.has(b) ? 1 : 0) - (first.has(a) ? 1 : 0));
      for (const shot of fbShots) {
        const fb = sc.flashbacks[shot];
        if (!fb || !fb.image) continue;
        const paths = [].concat(fb.image);
        const own = [...new Set(paths)].map(p => add(`fb:${shot}@${p}`, p, FLASH_H));
        const st = fbWait[shot] = { done: false };
        st.promise = Promise.all(own).then(() => {   // 순서대로 모은다 (못 읽은 것은 앞의 그림으로)
          const list = [];
          paths.forEach((p, i) => { const a = cache[`fb:${shot}@${p}`] || list[i - 1]; if (a) list[i] = a; });
          if (list.length) cache['fb:' + shot] = list.map(a => a || list.find(Boolean));
          st.done = true;
        });
      }
      for (const [id, m] of Object.entries(sc.monsters || {})) {
        if (m.image) add('m:' + id, m.image, ART_H);
        for (const [state, path] of Object.entries(m.images || {})) {
          if (!Array.isArray(path)) { add(`m:${id}@${state}`, path, ART_H); continue; }
          // 그림 여러 장: 그 사이를 점 단위로 오가며 떨린다 (바포메트 불균형 — 형체가 정해지지 않는다)
          const parts = [];
          path.forEach((p, i) => add(`m:${id}@${state}#${i}`, p, ART_H));
          flickers.push(() => {
            path.forEach((p, i) => { const a = cache[`m:${id}@${state}#${i}`]; if (a) parts.push(a); });
            if (parts.length) cache[`m:${id}@${state}`] = { flicker: parts, w: parts[0].w, h: parts[0].h, data: parts[0].data, image: true };
          });
        }
      }
      for (const [model, fc] of Object.entries(sc.faces || {})) {
        if (fc.image) add('f:' + model, fc.image, FACE_H);
        for (const k of ['open', 'end', 'top']) if (fc[k]) add(`f:${model}@${k}`, fc[k], FACE_H);   // 연 뒤의 모습, 끝면, 윗면
        if (fc.box) boxes[model] = { end: !!fc.end, top: !!fc.top, depth: fc.depth, core: !!fc.core };   // 그림 입힌 상자 (box)
      }
      // 전투 연출 스프라이트 시트 (data/fx.json) — 줄이지 않고 그대로 (렌더러가 프레임을 잘라 키운다)
      for (const [name, d] of Object.entries(world.fx || {})) if (d && d.image) add('fx:' + name, d.image, Infinity, { def: d });
      for (const [model, sp] of Object.entries(sc.sprites || {})) {
        if (!sp.image) continue;
        const proc = this.sprite(model);
        add('s:' + model, sp.image, SPRITE_H, { worldH: sp.worldH || (proc && proc.worldH) || 0.9 });
      }
      return Promise.all(jobs).then(() => { for (const f of flickers) f(); });
    },
  };

  // 전투 화면에서 가장 크게 그리는 높이(보스 192px)에 맞춰 미리 부드럽게 줄여 둔다.
  // 렌더러는 이 픽셀을 가까운 점으로 뽑으므로, 원본(256px)을 그대로 쓰면 하프톤 무늬가 자글거린다.
  // 빌보드는 바로 앞 칸에서도 화면 높이 80px 남짓이라 더 작게 둔다.
  const ART_H = 192, SPRITE_H = 128, FACE_H = 192, FLASH_H = 480;
  function fromImage(url, maxH) {
    return new Promise((resolve, reject) => {
      const img = new root.Image();
      img.onload = () => {
        try {
          const k = Math.min(1, maxH / img.naturalHeight);
          const w = Math.max(1, Math.round(img.naturalWidth * k));
          const h = Math.max(1, Math.round(img.naturalHeight * k));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const g = c.getContext('2d');
          g.imageSmoothingEnabled = true;
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, w, h);
          resolve({ w, h, data: g.getImageData(0, 0, w, h).data, canvas: c, image: true });
        } catch (e) { reject(e); }   // file://로 열면 캔버스가 오염돼 읽을 수 없다
      };
      img.onerror = () => reject(new Error('파일을 불러오지 못했다'));
      img.src = url;
    });
  }

  function fallback(id) {
    return make(160, 200, g => {
      P.ell(g, 80, 120, 50, 70, '#6a6070');
      P.ell(g, 80, 60, 28, 28, PAPER);
      g.fillStyle = INK; g.font = '16px monospace'; g.textAlign = 'center'; g.fillText(id, 80, 190);
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
