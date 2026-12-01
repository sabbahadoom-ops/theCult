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
    fn({ set, get, mul, mix, rect, rng, S });
    return { w: S, h: S, data };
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
    T.hospital_tile_cracked = tex(p => {
      tileBase(p);
      let x = 10 + p.rng() * 40, y = 0;
      while (y < 60) {
        p.set(Math.round(x), y, 30, 34, 30); p.set(Math.round(x) + 1, y, 70, 76, 70);
        x += (p.rng() - 0.5) * 3; y += 1;
        if (p.rng() < 0.08) { let bx = x, by = y; for (let i = 0; i < 10; i++) { bx += p.rng() < 0.5 ? 1 : -1; by++; p.set(Math.round(bx), by, 40, 44, 40); } }
      }
    }, 13);
    T.hospital_tile_bloodstain = tex(p => {
      tileBase(p);
      blotches(p, [96, 10, 8], 3, 7, 0.85);
      for (let i = 0; i < 7; i++) {           // 흘러내린 자국
        const x = 18 + Math.floor(p.rng() * 28);
        const len = 8 + p.rng() * 30;
        for (let y = 14; y < 14 + len; y++) p.mix(x, y, [80, 6, 6], 0.8 - (y - 14) / len * 0.5);
      }
    }, 14);
    T.hospital_door = tex(p => doorPanel(p, [118, 136, 126]), 21);
    T.hospital_door_exit = tex(p => {
      doorPanel(p, [118, 136, 126], { window: false });
      p.rect(16, 8, 48, 20, [30, 150, 80], 6);             // 비상구 표지
      for (let y = 10; y < 18; y++) p.set(26 + (y % 3), y, 230, 240, 230);
      p.rect(30, 12, 42, 15, [230, 240, 230]);
    }, 22);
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
