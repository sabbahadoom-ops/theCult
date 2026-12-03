// 병원 분위기 장식 — 그림만 바꾼다 (이동·충돌·규칙과 상관없다).
//   방 종류별 벽:  floors.<id>.rooms[].look, 복도(방 밖)는 floors.<id>.look → biomes.<b>.looks.<이름>.wallTextures
//                  look이 없으면 바이옴의 wallTextures 그대로 (4층의 낡은 타일)
//   벽에 붙이는 것: 방 문 옆 번호판(호실 번호·이름), 침대 머리맡 의료 가스 장치, 복도의 손소독제·게시물
//   바닥 유도선:   floors.<id>.guides [{ color, from, to, label }] — 복도를 따라 목적지 방 문턱까지 색 줄
// plan()은 어디에 무엇을 붙일지만 계산한다 (테스트한다). 그림은 렌더러가 층을 준비할 때 faceTexture·guideFloor로 만든다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const GUIDE_GAP = 0.1, GUIDE_HALF = 0.024;   // 유도선 사이 간격·반폭 (칸 비율)

  const isDoor = ch => ch !== '.' && ch !== '#' && ch !== 'G';
  const faceKey = (fl, x, y, d) => (y * fl.w + x) * 4 + HE.dirIndex(d);
  // 그 면이 칸을 막은 벽인가 (두껍게 그리는 벽과 같은 조건)
  const wallFace = (fl, x, y, d) => {
    const ch = fl.edge(x, y, d), [dx, dy] = HE.DV[d];
    return ch === '#' || (ch === '.' && (!fl.inBounds(x + dx, y + dy) || fl.isSolid(x + dx, y + dy)));
  };

  // 칸의 벽 모양 이름 (없으면 null — 바이옴 기본 벽)
  function lookAt(fl, rules, x, y) {
    const room = rules.roomAt(fl.id, x, y);
    return (room ? room.look : fl.def.look) || null;
  }

  // 유도선 길: 걸어갈 수 있는 경계(벽·유리가 아닌 곳)로, 막는 물건이 있는 칸은 피하고, 꺾임이 적은 길 (넓은 로비에서 지그재그로 가지 않게)
  function guidePath(fl, rules, from, to) {
    const a = fl.resolveAt(from), b = fl.resolveAt(to);
    if (!a || !b) return null;
    const W = fl.w, key = (x, y, d) => (y * W + x) * 4 + d;
    const dist = new Float64Array(W * fl.h * 4).fill(Infinity), prev = new Int32Array(W * fl.h * 4).fill(-1);
    const blocked = (x, y) => {
      if (x === b[0] && y === b[1]) return false;
      const o = rules.objectAt(fl.id, x, y);
      return !!(o && o.obj && o.obj.blocking && o.obj.render !== 'wall' && o.obj.render !== 'floor');
    };
    const open = [];
    for (let d = 0; d < 4; d++) { dist[key(a[0], a[1], d)] = 0; open.push([0, a[0], a[1], d]); }
    let end = -1;
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [c, x, y, d] = open.splice(bi, 1)[0];
      if (c > dist[key(x, y, d)]) continue;
      if (x === b[0] && y === b[1]) { end = key(x, y, d); break; }
      for (let nd = 0; nd < 4; nd++) {
        const D = HE.DIRS[nd], ch = fl.edge(x, y, D);
        if (ch === '#' || ch === 'G') continue;
        const [dx, dy] = HE.DV[D], nx = x + dx, ny = y + dy;
        if (!fl.inBounds(nx, ny) || fl.isSolid(nx, ny) || blocked(nx, ny)) continue;
        const nc = c + 1 + (nd !== d && !(x === a[0] && y === a[1]) ? 0.7 : 0);
        const k = key(nx, ny, nd);
        if (nc < dist[k]) { dist[k] = nc; prev[k] = key(x, y, d); open.push([nc, nx, ny, nd]); }
      }
    }
    if (end < 0) return null;
    const cells = [];
    for (let k = end; k >= 0; k = prev[k]) { const c = k >> 2; cells.push([c % W, Math.floor(c / W)]); }
    return cells.reverse();
  }

  function hexRgb(c) {
    return HE.hexToRgb ? HE.hexToRgb(c) : [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  }

  HE.Decor = {
    lookAt,
    guidePath,
    // → { faces: [{ key, x, y, d, kind, ... }], guides: Map(칸 번호 → [{ color, o, dirs }]) }
    //   kind 'plate'     문 옆 번호판: no(호실 번호), name, side(문이 있는 쪽 — 'left'면 면의 왼쪽 끝에)
    //        'headwall'  침대 머리맡 벽의 의료 가스·호출 장치
    //        'sanitizer' 복도 손소독제, 'poster' 복도 게시물 (n: 고르는 수)
    plan(fl, rules) {
      const faces = [], used = new Set();
      const ev = fl.def.events || {};
      // 벽 그림 이벤트(소화전함·공중전화…)가 붙은 면과 서 있는 물건이 있는 칸은 비운다
      const decal = new Set(), stack = new Set();
      for (const [L, e] of Object.entries(ev)) {
        const o = e.object;
        if (!o) continue;
        for (const [x, y] of fl.anchors[L] || []) {
          if (o.render === 'wall' && o.facing) decal.add(faceKey(fl, x, y, HE.opposite(o.facing)));
          if (o.render === 'stack' || o.render === 'billboard') stack.add(y * fl.w + x);
        }
      }
      const free = (x, y, d) => fl.inBounds(x, y) && !fl.isSolid(x, y) && wallFace(fl, x, y, d) && !used.has(faceKey(fl, x, y, d)) && !decal.has(faceKey(fl, x, y, d));
      const add = (x, y, d, item) => { const key = faceKey(fl, x, y, d); used.add(key); faces.push(Object.assign({ key, x, y, d }, item)); };

      // 침대 머리맡: 놓인 방향(렌더러 artGeometry와 같은 규칙 — 긴 물건은 orient → facing → 남)의 반대쪽 벽
      for (const [L, e] of Object.entries(ev)) {
        const o = e.object;
        if (!o || o.render !== 'stack' || o.model !== 'bed') continue;
        const head = HE.opposite(o.orient || o.facing || 'S');
        for (const [x, y] of fl.anchors[L] || []) if (free(x, y, head)) add(x, y, head, { kind: 'headwall' });
      }

      // 번호판: 복도·로비에서 방 문을 볼 때, 문 오른쪽 벽 면의 문 쪽 끝 (없으면 왼쪽 벽).
      //   방 안에서 나가는 문, 트인 곳(look이 lobby — 로비·대기실·접수처)으로 들어가는 문에는 붙이지 않는다
      const passage = r => !r || r.look === 'corridor' || r.look === 'lobby';
      for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
        if (fl.isSolid(x, y)) continue;
        const here = rules.roomAt(fl.id, x, y);
        if (!passage(here)) continue;
        for (const d of HE.DIRS) {
          if (!isDoor(fl.edge(x, y, d))) continue;
          const [dx, dy] = HE.DV[d];
          if (!fl.inBounds(x + dx, y + dy) || fl.isSolid(x + dx, y + dy)) continue;
          const room = rules.roomAt(fl.id, x + dx, y + dy);
          if (!room || room === here || room.look === 'lobby' || !(room.no || room.name)) continue;
          for (const [turn, side] of [[1, 'left'], [-1, 'right']]) {
            const [sx, sy] = HE.DV[HE.turnDir(d, turn)], px = x + sx, py = y + sy;
            if (!free(px, py, d) || rules.roomAt(fl.id, px, py) !== here || stack.has(py * fl.w + px)) continue;
            add(px, py, d, { kind: 'plate', no: room.no || null, name: room.name, side });
            break;
          }
        }
      }

      // 복도 벽: 몇 면 걸러 손소독제나 게시물 (자리는 칸·방향으로 정해져 늘 같다)
      const salt = HE.strHash(fl.id) & 0xffff;
      for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
        if (fl.isSolid(x, y) || lookAt(fl, rules, x, y) !== 'corridor' || stack.has(y * fl.w + x) || fl.kind(x, y)) continue;
        for (const d of HE.DIRS) {
          if (!free(x, y, d)) continue;
          const h = HE.hash3(x * 4 + HE.dirIndex(d), y, salt + 77) % 100;
          if (h < 9) add(x, y, d, { kind: 'sanitizer' });
          else if (h < 17) add(x, y, d, { kind: 'poster', n: h });
        }
      }

      // 바닥 유도선: 목적지 방 안과 계단·엘리베이터 칸은 그리지 않는다 (문턱·승강장 앞에서 끝난다)
      const guides = new Map();
      const list = fl.def.guides || [];
      list.forEach((g, i) => {
        const cells = guidePath(fl, rules, g.from, g.to);
        if (!cells) return;
        const dest = fl.resolveAt(g.to), destRoom = dest && rules.roomAt(fl.id, dest[0], dest[1]);
        const o = (i - (list.length - 1) / 2) * GUIDE_GAP, color = hexRgb(g.color);
        cells.forEach(([x, y], j) => {
          if (fl.kind(x, y) || (destRoom && rules.roomAt(fl.id, x, y) === destRoom)) return;
          const dirs = [];
          for (const [nx, ny] of [cells[j - 1], cells[j + 1]]) {
            if (nx == null) continue;
            dirs.push(nx > x ? 'E' : nx < x ? 'W' : ny > y ? 'S' : 'N');
          }
          const ci = y * fl.w + x;
          if (!guides.has(ci)) guides.set(ci, []);
          guides.get(ci).push({ color, o, dirs });
        });
      });
      return { faces, guides };
    },

    // 벽 면 그림: 바탕 벽(64점)을 두 배로 키운 128점 판에 붙인다 (글자가 읽히게). 캔버스가 없으면 null
    faceTexture(base, f) {
      if (typeof document === 'undefined') return null;
      const N = 128, c = document.createElement('canvas');
      c.width = c.height = N;
      const g = c.getContext('2d'), img = g.createImageData(N, N), k = base.w / N;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const si = (((y * k) | 0) * base.w + ((x * k) | 0)) * 4, di = (y * N + x) * 4;
        img.data[di] = base.data[si]; img.data[di + 1] = base.data[si + 1]; img.data[di + 2] = base.data[si + 2]; img.data[di + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      DRAW[f.kind](g, f);
      return { w: N, h: N, data: g.getImageData(0, 0, N, N).data };
    },

    // 바닥 유도선 그림: 바닥 타일(64점)에 이 칸을 지나는 줄들을 칠한다. 줄은 칸 가운데에서 이어진 쪽 경계까지 —
    //   가로 줄은 y = 0.5 + o, 세로 줄은 x = 0.5 − o (o: 유도선 차례로 정한 간격). 꺾이는 칸은 두 줄이 모서리에서 만난다
    guideFloor(base, segs, seed) {
      const S = base.w, data = new Uint8ClampedArray(base.data);
      const rng = HE.makeRng(seed || 1);
      for (const s of segs) {
        const cx = 0.5 - s.o, cy = 0.5 + s.o, w = GUIDE_HALF;
        const boxes = s.dirs.map(d => d === 'E' ? [cx - w, 1, cy - w, cy + w] : d === 'W' ? [0, cx + w, cy - w, cy + w]
          : d === 'N' ? [cx - w, cx + w, 0, cy + w] : [cx - w, cx + w, cy - w, 1]);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
          const u = (x + 0.5) / S, v = (y + 0.5) / S;
          if (!boxes.some(([x0, x1, y0, y1]) => u >= x0 && u <= x1 && v >= y0 && v <= y1)) continue;
          if (rng() < 0.06) continue;                                  // 닳아 벗겨진 점
          const i = (y * S + x) * 4, n = (rng() - 0.5) * 14;
          data[i] = s.color[0] + n; data[i + 1] = s.color[1] + n; data[i + 2] = s.color[2] + n;
        }
      }
      return { w: S, h: S, data };
    },
  };

  // 그림 그리기 (128점 판, 문 쪽 끝·높이는 벽 그림의 손잡이(y≈70~78)와 눈높이(y=64)에 맞춘다)
  const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "WenQuanYi Zen Hei", sans-serif';
  function rrect(g, x, y, w, h, fill, line) {
    g.fillStyle = fill; g.fillRect(x, y, w, h);
    if (line) { g.strokeStyle = line; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); }
  }
  const DRAW = {
    plate(g, f) {
      g.font = `bold 13px ${FONT}`;
      const big = f.no || f.name, small = f.no ? f.name : null;
      let w = g.measureText(big).width;
      if (small) { g.font = `9px ${FONT}`; w = Math.max(w, g.measureText(small).width); }
      w = Math.min(60, Math.max(28, Math.ceil(w) + 10));
      const h = small ? 28 : 18, x = f.side === 'left' ? 14 : 128 - 14 - w, y = 34;
      rrect(g, x + 2, y + 2, w, h, 'rgba(0,0,0,0.35)');                 // 그늘
      rrect(g, x, y, w, h, '#2c3e54', '#c2cad2');
      g.fillStyle = '#eef2f6'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `bold 13px ${FONT}`;
      g.fillText(big, x + w / 2, y + (small ? 10 : h / 2 + 0.5), w - 6);
      if (small) { g.font = `9px ${FONT}`; g.fillStyle = '#c8d2dc'; g.fillText(small, x + w / 2, y + 21, w - 6); }
    },
    headwall(g) {
      rrect(g, 12, 38, 104, 20, '#d4d0c4', '#8e8a80');                  // 의료 가스 판
      rrect(g, 30, 30, 68, 6, '#e8dcb8', '#9a9078');                    // 머리맡 등
      const outlet = (x, col) => { g.fillStyle = '#5c5a54'; g.beginPath(); g.arc(x, 48, 5, 0, Math.PI * 2); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(x, 48, 3.4, 0, Math.PI * 2); g.fill(); };
      outlet(28, '#3fa060'); outlet(42, '#e0c040'); outlet(56, '#e8e8e4');   // 산소·흡인·공기
      rrect(g, 70, 43, 14, 10, '#f0f0ea', '#6c6a64');                   // 콘센트
      g.fillStyle = '#c03028'; g.beginPath(); g.arc(100, 48, 4, 0, Math.PI * 2); g.fill();   // 호출 버튼
      g.fillStyle = '#6c6a64'; g.fillRect(94, 54, 12, 2);
    },
    sanitizer(g) {
      rrect(g, 56, 50, 16, 26, '#e6e8e4', '#9aa09c');
      rrect(g, 58, 58, 12, 8, '#3c7cb8');
      g.fillStyle = '#5a5e5c'; g.fillRect(62, 76, 4, 3);
      rrect(g, 52, 47, 24, 3, '#b8bcb8');
    },
    poster(g, f) {
      const T = [['손 위생', '#3a8a5a'], ['정숙', '#3c6ea8'], ['감염 예방', '#b05038'], ['낙상 주의', '#c09030']][f.n % 4];
      const x = 40, y = 20, w = 48, h = 42;
      rrect(g, x + 2, y + 2, w, h, 'rgba(0,0,0,0.3)');
      rrect(g, x, y, w, h, '#e4e0d0', '#a8a490');
      rrect(g, x + 3, y + 3, w - 6, 11, T[1]);
      g.fillStyle = '#f4f2ea'; g.font = `bold 9px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(T[0], x + w / 2, y + 9, w - 8);
      g.fillStyle = '#9a968a';
      for (let i = 0; i < 5; i++) g.fillRect(x + 6, y + 19 + i * 4, w - 12 - (i % 2) * 8, 1.5);
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
