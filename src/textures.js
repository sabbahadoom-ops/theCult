// 절차적 텍스처 (64×64 RGBA 배열). 그림 에셋이 생기면 같은 이름으로 교체하면 된다.
// 이름은 scenario.json biomes.hospital의 wallTextures / doorTextures와 맞춘다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const S = 64;

  function tex(fn, seed) {
    const data = new Uint8ClampedArray(S * S * 4);
    const rng = HE.makeRng(seed || 1);
    const set = (x, y, r, g, b) => {
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const i = (y * S + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    };
    const get = (x, y) => {
      const i = (((y + S) % S) * S + ((x + S) % S)) * 4;
      return [data[i], data[i + 1], data[i + 2]];
    };
    const mul = (x, y, k) => { const [r, g, b] = get(x, y); set(x, y, r * k, g * k, b * k); };
    const mix = (x, y, c, a) => { const [r, g, b] = get(x, y); set(x, y, r + (c[0] - r) * a, g + (c[1] - g) * a, b + (c[2] - b) * a); };
    const rect = (x0, y0, x1, y1, c, noise = 0) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const n = noise ? (rng() - 0.5) * noise : 0;
        set(x, y, c[0] + n, c[1] + n, c[2] + n);
      }
    };
    // 스스로 빛나는 점 (비상구 유도등): 렌더러가 조명·깜빡임과 상관없이 밝게, 안개도 덜 먹여 그린다 (emit)
    let emit = null;
    const glow = (x0, y0, x1, y1) => {
      emit = emit || new Uint8Array(S * S);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) emit[y * S + x] = 1;
    };
    fn({ set, get, mul, mix, rect, rng, glow, S });
    return emit ? { w: S, h: S, data, emit } : { w: S, h: S, data };
  }

  // 64점 텍스처를 두 배(128점)로 키워 그 위에 잔그림을 더 그린다 (작게 그려야 하는 표시등이 뭉개지지 않게).
  // 렌더러는 텍스처마다 w·h를 따른다. 좌표·rect는 128점 기준, 색은 [r, g, b]
  function up2(t, fn) {
    const N = S * 2, data = new Uint8ClampedArray(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const si = ((y >> 1) * S + (x >> 1)) * 4, di = (y * N + x) * 4;
      data[di] = t.data[si]; data[di + 1] = t.data[si + 1]; data[di + 2] = t.data[si + 2]; data[di + 3] = 255;
    }
    const set = (x, y, c) => {
      if (x < 0 || y < 0 || x >= N || y >= N) return;
      const i = (y * N + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2];
    };
    const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, c); };
    let emit = null;
    const glow = (x0, y0, x1, y1) => {
      emit = emit || new Uint8Array(N * N);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) emit[y * N + x] = 1;
    };
    fn({ set, rect, glow, N });
    return emit ? { w: N, h: N, data, emit } : { w: N, h: N, data };
  }

  // 방 종류별 병원 벽 (scenario biomes.<b>.looks — 방의 look, 복도는 층의 look). 위에서 아래로 벽면 → 징두리 → 걸레받이.
  // 바닥이 y=63, 천장이 y=0. 문 높이가 벽 높이와 거의 같으므로 허리 높이(약 0.9m)는 y≈38
  const n8 = (p, k = 8) => (p.rng() - 0.5) * k;
  // 복도: 칠한 벽(32점마다 판 이음새) + 허리 높이 나무 손잡이와 받침쇠 + 비닐 징두리 + 걸레받이. 병원 복도의 가장 뚜렷한 표시는 손잡이다
  function corridorBase(p) {
    const { set } = p;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = n8(p, 7);
      if (y < 35) {
        const seam = (x & 31) === 0, lit = (x & 31) === 1;
        const k = seam ? 0.84 : lit ? 1.04 : 1;
        set(x, y, (204 + n) * k, (208 + n) * k, (194 + n) * k);
      } else if (y === 35) set(x, y, 228 + n * 0.4, 218 + n * 0.4, 194 + n * 0.4);   // 손잡이 윗면 빛
      else if (y < 38) set(x, y, 170 + n, 134 + n, 92 + n);                             // 나무 손잡이
      else if (y === 38) set(x, y, 118 + n, 92 + n, 62 + n);
      else if (y < 41) set(x, y, 62 + n, 84 + n, 76 + n);                               // 손잡이 그늘
      else if (y < 59) {
        const sheen = y === 42 ? 1.08 : 1;
        set(x, y, (96 + n) * sheen, (136 + n) * sheen, (122 + n) * sheen);
      } else if (y === 59) set(x, y, 84 + n, 94 + n, 88 + n);
      else set(x, y, 56 + n, 64 + n, 60 + n);
    }
    for (const bx of [12, 44]) p.rect(bx, 38, bx + 3, 41, [96, 100, 102]);              // 받침쇠
  }
  // 병실: 따뜻한 크림색 벽지(가는 세로 줄무늬) + 얇은 나무 보호대 + 조금 짙은 아래 벽 + 갈색 걸레받이
  function wardBase(p) {
    const { set } = p;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = n8(p, 6);
      if (y < 37) { const k = (x & 7) === 0 ? 0.95 : 1; set(x, y, (216 + n) * k, (206 + n) * k, (182 + n) * k); }
      else if (y === 37) set(x, y, 214 + n, 188 + n, 150 + n);
      else if (y < 40) set(x, y, 166 + n, 134 + n, 98 + n);
      else if (y < 60) set(x, y, 194 + n, 178 + n, 154 + n);
      else set(x, y, 118 + n, 92 + n, 68 + n);
    }
  }
  // 작은 정사각 타일 (8점). shade: 타일마다 밝기 흔들림, band: [y0, y1, 색] 가로띠
  function smallTiles(p, tile, grout, band) {
    const { set, rng } = p;
    const shade = [];
    for (let i = 0; i < 64; i++) shade.push(0.93 + rng() * 0.1);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = n8(p, 6);
      if ((x & 7) === 0 || (y & 7) === 0) { set(x, y, grout[0] + n, grout[1] + n, grout[2] + n); continue; }
      const c = band && y >= band[0] && y < band[1] ? band[2] : tile;
      const k = shade[((x >> 3) + (y >> 3) * 8) & 63];
      set(x, y, (c[0] + n) * k, (c[1] + n) * k, (c[2] + n) * k);
    }
  }
  // 수술실: 청록 작은 타일 바닥까지 + 스테인리스 걸레받이
  function surgeryBase(p) {
    smallTiles(p, [112, 168, 158], [172, 196, 190]);
    for (let y = 60; y < S; y++) for (let x = 0; x < S; x++) { const n = n8(p, 10); p.set(x, y, 150 + n, 156 + n, 160 + n); }
    for (let x = 0; x < S; x++) p.set(x, 60, 196, 202, 206);
  }
  // 샤워실·화장실: 흰 작은 타일에 파란 띠
  function wetBase(p) { smallTiles(p, [214, 220, 218], [146, 154, 152], [32, 40, [92, 138, 176]]); }
  // 사무 공간 (간호사실·약제실·의국…): 옅은 회청색 칠 + 짙은 아래 벽 + 경계선
  function officeBase(p) {
    const { set } = p;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = n8(p, 6);
      if (y < 41) set(x, y, 190 + n, 196 + n, 200 + n);
      else if (y === 41) set(x, y, 104 + n, 114 + n, 124 + n);
      else if (y < 60) set(x, y, 130 + n, 142 + n, 154 + n);
      else set(x, y, 70 + n, 74 + n, 80 + n);
    }
  }
  // 로비·대기실: 베이지 돌 판(32점, 옅은 결) + 나무 징두리 + 짙은 걸레받이
  function lobbyBase(p) {
    const { set, mix, rng } = p;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = n8(p, 6);
      if (y < 44) {
        const seam = (x & 31) === 0 || y === 0 || y === 22;
        if (seam) set(x, y, 150 + n, 140 + n, 122 + n); else set(x, y, 198 + n, 186 + n, 162 + n);
      } else if (y < 60) { const g = (x % 5 === 0 ? 0.86 : 1); set(x, y, (128 + n) * g, (94 + n) * g, (64 + n) * g); }
      else set(x, y, 60 + n, 46 + n, 34 + n);
    }
    for (let i = 0; i < 4; i++) {                                // 돌결
      let x = rng() * S, y = rng() * 40;
      for (let j = 0; j < 22; j++) { mix(Math.round(x), Math.round(y), [150, 138, 116], 0.45); x += 1 + rng(); y += (rng() - 0.3) * 1.6; if (y >= 43) break; }
    }
  }

  // 낡음 변형: 얼룩·금·핏자국 (예전 hospital_tile_*와 같은 그림을 어느 벽에나)
  function crack(p) {
    let x = 10 + p.rng() * 40, y = 0;
    while (y < 60) {
      p.set(Math.round(x), y, 30, 34, 30); p.set(Math.round(x) + 1, y, 70, 76, 70);
      x += (p.rng() - 0.5) * 3; y += 1;
      if (p.rng() < 0.08) { let bx = x, by = y; for (let i = 0; i < 10; i++) { bx += p.rng() < 0.5 ? 1 : -1; by++; p.set(Math.round(bx), by, 40, 44, 40); } }
    }
  }
  function blood(p) {
    blotches(p, [96, 10, 8], 3, 7, 0.85);
    for (let i = 0; i < 7; i++) {           // 흘러내린 자국
      const x = 18 + Math.floor(p.rng() * 28);
      const len = 8 + p.rng() * 30;
      for (let y = 14; y < 14 + len; y++) p.mix(x, y, [80, 6, 6], 0.8 - (y - 14) / len * 0.5);
    }
  }
  // name, name_stained, name_cracked, name_bloodstain
  function wallSet(T, name, base, seed) {
    T[name] = tex(base, seed);
    T[name + '_stained'] = tex(p => { base(p); blotches(p, [110, 92, 50], 5, 9, 0.5); }, seed + 1);
    T[name + '_cracked'] = tex(p => { base(p); crack(p); }, seed + 2);
    T[name + '_bloodstain'] = tex(p => { base(p); blood(p); }, seed + 3);
  }

  // 병원 타일 벽: 위쪽 흰 타일, 가운데 띠, 아래쪽 녹색 징두리
  function tileBase(p) {
    const { set, rng } = p;
    const tileShade = [];
    for (let i = 0; i < 32; i++) tileShade.push(0.94 + rng() * 0.08);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const n = (rng() - 0.5) * 8;
        if (y < 38) {
          const tx = x >> 4, ty = (y + 2) >> 4;
          const k = tileShade[(tx + ty * 4) & 31];
          const grout = (x & 15) === 0 || ((y + 2) & 15) === 0;
          if (grout) set(x, y, 120 + n, 128 + n, 122 + n);
          else set(x, y, (200 + n) * k, (210 + n) * k, (200 + n) * k);
        } else if (y < 42) {
          set(x, y, 52 + n, 84 + n, 70 + n);
        } else {
          const grout = (x & 15) === 8 || ((y - 42) % 11) === 10;
          if (grout) set(x, y, 44 + n, 66 + n, 56 + n);
          else set(x, y, 88 + n, 122 + n, 104 + n);
        }
      }
    }
  }

  function blotches(p, color, count, maxR, alpha) {
    const { mix, rng } = p;
    for (let i = 0; i < count; i++) {
      const cx = rng() * S, cy = rng() * S, r = 2 + rng() * maxR;
      for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        if (d < 1 && rng() > d * 0.6) mix(x, y, color, alpha * (1 - d * 0.7));
      }
    }
  }

  function doorPanel(p, base, opts = {}) {
    const { rect, set, rng } = p;
    rect(0, 0, S, S, [40, 46, 42], 6);                 // 문틀
    rect(6, 3, 58, S, base, 10);                        // 문짝
    for (let y = 3; y < S; y++) { set(6, y, 30, 34, 32); set(57, y, 30, 34, 32); }
    if (opts.window !== false) {
      rect(20, 10, 44, 26, [24, 30, 32], 4);            // 유리창
      for (let y = 10; y < 26; y++) for (let x = 20; x < 44; x++) if ((x + y) % 6 === 0 || (x - y + 64) % 6 === 0) set(x, y, 70, 80, 82);
    }
    rect(46, 34, 52, 37, [190, 190, 170], 10);         // 손잡이
    rect(6, 54, 58, 64, base.map(c => c * 0.7), 8);     // 발판
    if (opts.sign) rect(22, 30, 42, 36, opts.sign, 6);
    void rng;
  }

  function slats(p, base, gap) {
    const { set, rng } = p;
    for (let y = 0; y < S; y++) {
      const row = y % 6;
      const k = row === 0 ? 0.55 : row === 1 ? 1.15 : 1 - row * 0.04;
      for (let x = 0; x < S; x++) {
        const n = (rng() - 0.5) * 10;
        if (gap && y >= S - gap) set(x, y, 6, 6, 6);
        else set(x, y, base[0] * k + n, base[1] * k + n, base[2] * k + n);
      }
    }
    for (let y = 0; y < S - (gap || 0); y++) { set(1, y, 30, 30, 30); set(62, y, 30, 30, 30); }
  }

  HE.buildTextures = function () {
    const T = {};
    T.hospital_tile_a = tex(p => tileBase(p), 11);
    T.hospital_tile_stained = tex(p => { tileBase(p); blotches(p, [110, 92, 50], 5, 9, 0.5); }, 12);
    T.hospital_tile_cracked = tex(p => { tileBase(p); crack(p); }, 13);
    T.hospital_tile_bloodstain = tex(p => { tileBase(p); blood(p); }, 14);
    // 방 종류별 벽 (biomes.hospital.looks)
    wallSet(T, 'wall_corridor', corridorBase, 51);
    wallSet(T, 'wall_ward', wardBase, 55);
    wallSet(T, 'wall_surgery', surgeryBase, 59);
    wallSet(T, 'wall_wet', wetBase, 63);
    wallSet(T, 'wall_office', officeBase, 67);
    wallSet(T, 'wall_lobby', lobbyBase, 71);
    T.hospital_door = tex(p => doorPanel(p, [118, 136, 126]), 21);
    // 비상계단 문: 문 위쪽 가운데에 작은 초록 비상구 유도등 (달리는 사람 → 문). 문 폭의 3분의 1쯤 (플레이 테스트: 문 윗부분을 다 덮으면 너무 크다).
    // 작아도 그림이 뭉개지지 않게 문 그림을 128점으로 키워 그 위에 그린다
    T.hospital_door_exit = up2(tex(p => doorPanel(p, [118, 136, 126], { window: false }), 22), p => {
      p.rect(44, 8, 84, 26, [18, 34, 24]);                 // 등 테두리 40×18 (64점 문에서 20×9)
      p.rect(46, 10, 82, 24, [34, 176, 92]);
      const W = [230, 246, 232];
      const man = [                                        // 11×10 달리는 사람
        '......##...',
        '......##...',
        '...#####...',
        '..#.###.#..',
        '.#..###..#.',
        '....###....',
        '...##.##...',
        '..##...##..',
        '.##.....#..',
        '##......##.',
      ];
      man.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === '#') p.set(48 + x, 12 + y, W); });
      for (let x = 60; x <= 65; x++) p.set(x, 17, W);      // 화살표 →
      p.set(64, 16, W); p.set(64, 18, W); p.set(63, 15, W); p.set(63, 19, W);
      p.rect(68, 12, 80, 22, W);                           // 문 (테두리만 남기고 속은 짙은 초록)
      p.rect(69, 13, 79, 22, [24, 120, 64]);
      p.glow(46, 10, 82, 24);
    });
    T.hospital_door_staff = tex(p => doorPanel(p, [126, 120, 104], { sign: [200, 190, 160] }), 23);
    T.hospital_door_security = tex(p => {
      doorPanel(p, [104, 110, 116], { window: false });
      for (let y = 46; y < 54; y++) for (let x = 6; x < 58; x++) {
        if (((x + y) >> 2) % 2) p.set(x, y, 200, 160, 30); else p.set(x, y, 30, 30, 30);
      }
      p.rect(48, 24, 54, 34, [30, 32, 36]);                // 카드 리더
    }, 24);
    T.hospital_door_welded = tex(p => {
      doorPanel(p, [96, 100, 100], { window: false });
      for (let y = 3; y < 64; y++) { p.set(7, y, 190, 110, 40); p.set(56, y, 190, 110, 40); p.mix(8, y, [20, 14, 10], 0.7); p.mix(55, y, [20, 14, 10], 0.7); }
      for (let x = 6; x < 58; x++) { p.set(x, 30, 190, 110, 40); p.mix(x, 31, [20, 14, 10], 0.7); }
      blotches(p, [16, 12, 10], 6, 4, 0.6);
    }, 25);
    T.hospital_elevator = tex(p => {
      p.rect(0, 0, S, S, [52, 54, 56], 6);
      for (let y = 4; y < S; y++) for (let x = 6; x < 58; x++) {
        const n = (p.rng() - 0.5) * 14 + Math.sin(x * 1.7) * 4;
        p.set(x, y, 150 + n, 155 + n, 160 + n);
      }
      for (let y = 4; y < S; y++) { p.set(31, y, 40, 42, 44); p.set(32, y, 200, 204, 208); }
      p.rect(26, 0, 38, 4, [20, 20, 20]);
      p.rect(29, 1, 35, 3, [200, 80, 40]);                 // 층 표시등
    }, 26);
    T.hospital_autodoor = tex(p => {
      p.rect(0, 0, S, S, [60, 64, 66], 6);
      p.rect(5, 6, 31, S, [150, 168, 168], 8);
      p.rect(33, 6, 59, S, [150, 168, 168], 8);
      p.rect(5, 26, 59, 30, [70, 90, 110]);                // 수술실 띠
      p.rect(28, 0, 36, 4, [20, 20, 20]);
    }, 27);
    // 안쪽 유리 칸막이 (바깥에 면한 유리는 렌더러가 먼 풍경을 그린다)
    T.hospital_glass = tex(p => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const frame = x < 2 || x > 61 || y < 2 || y > 59 || Math.abs(y - 43) < 1;
        const streak = ((x * 2 + y) % 40) < 3;
        const n = (p.rng() - 0.5) * 6;
        if (frame) p.set(x, y, 54, 58, 62);
        else if (streak) p.set(x, y, 190 + n, 206 + n, 210 + n);
        else p.set(x, y, 128 + n, 150 + n, 156 + n);
      }
    }, 34);
    T.hospital_shutter = tex(p => slats(p, [130, 134, 136]), 31);
    T.hospital_shutter_fire = tex(p => slats(p, [150, 70, 56]), 32);
    T.hospital_shutter_gap = tex(p => slats(p, [126, 128, 130], 9), 33);

    // 바닥·천장
    T.hospital_linoleum = tex(p => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = (p.rng() - 0.5) * 10;
        const speck = p.rng() < 0.03 ? -24 : 0;
        const seam = x === 0 || y === 0;
        const k = ((x >> 5) + (y >> 5)) & 1 ? 0.95 : 1;
        if (seam) p.set(x, y, 100, 108, 98);
        else p.set(x, y, (132 + n + speck) * k, (142 + n + speck) * k, (128 + n + speck) * k);
      }
    }, 41);
    const ceiling = lit => tex(p => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = (p.rng() - 0.5) * 10;
        const grid = x === 0 || y === 0;
        const light = lit && x > 20 && x < 44 && y > 8 && y < 56;
        if (grid) p.set(x, y, 90, 94, 90);
        else if (light) p.set(x, y, 236 + n * 0.3, 240 + n * 0.3, 226 + n * 0.3);
        else p.set(x, y, 150 + n, 154 + n, 146 + n);
      }
    }, 42);
    T.hospital_ceiling_panel = ceiling(true);
    T.hospital_ceiling_off = ceiling(false);
    T.floor_stairs = tex(p => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = (p.rng() - 0.5) * 12;
        const step = (y % 16) < 3;
        const edge = x < 5 || x > 58;
        if (edge) { if (((x + y) >> 2) % 2) p.set(x, y, 200, 160, 30); else p.set(x, y, 30, 30, 30); }
        else if (step) p.set(x, y, 60 + n, 62 + n, 60 + n);
        else p.set(x, y, 116 + n, 118 + n, 112 + n);
      }
    }, 43);
    T.floor_elevator = tex(p => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = (p.rng() - 0.5) * 10;
        const diamond = ((x + y) % 8 === 0 && (x - y + 64) % 16 < 3) || ((x - y + 64) % 8 === 0 && (x + y) % 16 < 3);
        p.set(x, y, (diamond ? 170 : 120) + n, (diamond ? 172 : 122) + n, (diamond ? 176 : 126) + n);
      }
    }, 44);
    T.floor_puddle = tex(p => {
      const base = T.hospital_linoleum.data;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4;
        const d = Math.hypot(x - 32 + Math.sin(y * 0.3) * 6, (y - 32) * 1.2) / 30;
        if (d < 1) {
          const gloss = p.rng() < 0.03 ? 60 : 0;
          p.set(x, y, 96 + gloss, 120 + gloss, 30 + gloss);
        } else p.set(x, y, base[i], base[i + 1], base[i + 2]);
      }
    }, 45);
    T.floor_drain = tex(p => {
      const base = T.hospital_linoleum.data;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4;
        const d = Math.hypot(x - 32, y - 32);
        if (d < 14) {
          const bar = (x % 5) < 2;
          p.set(x, y, bar ? 120 : 10, bar ? 124 : 12, bar ? 120 : 10);
        } else if (d < 16) p.set(x, y, 90, 94, 90);
        else p.set(x, y, base[i] * 0.85, base[i + 1] * 0.85, base[i + 2] * 0.85);
      }
    }, 46);
    return T;
  };
})(typeof window !== 'undefined' ? window : globalThis);
