// 레이캐스팅 렌더러 (+ 같은 맵·카메라를 쓰는 와이어프레임 모드).
//  - 세로줄마다 광선 → 격자 DDA로 칸 사이의 얇은 벽/문/진입 불가 칸을 찾는다.
//  - 광선 = forward + right * k 이므로 교차 t가 곧 수직 깊이 (어안 보정 불필요).
//  - 바닥·천장은 행 단위 캐스팅, 오브젝트는 칸 안의 상자(stack)·빌보드·바닥 그림.
//  - 조명: 바이옴 + 층 lighting, 정전 구역은 칸 단위로 darkZone 안개를 쓴다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const C = HE.CONFIG;
  const W = C.WIDTH, H = C.HEIGHT, F = C.F, HW = C.HW;
  const HZ = H / 2;
  const TS = 64;
  const NEAR = 0.02;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
  // 빌보드가 바라보는 자리: 내가 선 칸의 중심 (카메라는 그보다 조금 뒤에 있어서, 돌 때 카메라를 보면 판이 따라 돈다)
  const stand = cam => (cam.cx != null ? { x: cam.cx, y: cam.cy } : cam);
  const SWAP_MS = 450;   // 몬스터 그림이 상태에 따라 바뀔 때 섞는 시간
  const GLIDE_MS = 420;  // 떠도는 실루엣이 한 칸 미끄러지는 시간 (플레이어 걸음보다 느릿하게)
  const VANISH_MS = 900; // 환영이 흩어지는 시간
  const EYE = [215, 50, 36];
  const SIL_CORE = [104, 100, 116], SIL_EDGE = [176, 170, 190];   // 떠도는 실루엣의 몸과 가장자리 색

  // 상자 오브젝트 모양: w(x폭)·d(y폭)·h(벽 높이 대비) + 색 + 면 무늬
  const M = (w, d, h, side, top, face) => ({ w, d, h, side, top: top || side.map(c => Math.min(255, c * 1.15)), face: face || 'plain' });
  HE.MODELS = {
    bed: M(0.56, 0.9, 0.42, [128, 134, 132], [206, 210, 202], 'frame'),
    lab_desk: M(0.82, 0.54, 0.46, [112, 100, 84], [168, 158, 138], 'paper'),
    safe: M(0.5, 0.5, 0.52, [64, 70, 74], null, 'dial'),
    cabinet: M(0.7, 0.46, 0.76, [148, 158, 152], null, 'drawers'),
    file_cabinet: M(0.5, 0.5, 0.8, [116, 124, 128], null, 'drawers'),
    monitor: M(0.62, 0.5, 0.62, [56, 60, 62], null, 'screen'),
    locker: M(0.52, 0.5, 0.92, [104, 124, 146], null, 'slits'),
    terminal: M(0.5, 0.46, 0.66, [76, 82, 86], null, 'screen'),
    vending_machine: M(0.62, 0.56, 0.96, [150, 38, 36], null, 'glow'),
    instrument_cart: M(0.48, 0.32, 0.5, [168, 174, 178], null, 'drawers'),
    operating_table: M(0.4, 0.86, 0.46, [132, 138, 142], [166, 176, 180], 'frame'),
    generator_panel: M(0.72, 0.42, 0.9, [84, 96, 74], null, 'panel'),
    shelf: M(0.82, 0.42, 0.88, [124, 112, 92], null, 'shelves'),
    reception_desk: M(0.92, 0.42, 0.46, [134, 112, 84], [160, 140, 110], 'plain'),
    first_aid_box: M(0.42, 0.42, 0.56, [214, 214, 208], null, 'cross'),
    control_panel: M(0.76, 0.46, 0.62, [66, 76, 88], null, 'panel'),
    document_stack: M(0.6, 0.5, 0.3, [196, 190, 172], null, 'paper'),
    payphone: M(0.36, 0.36, 0.82, [56, 86, 136], null, 'screen'),
    television: M(0.56, 0.46, 0.56, [46, 46, 48], null, 'screen'),
    mirror: M(0.74, 0.14, 0.86, [176, 188, 194], null, 'mirror'),
    fire_cabinet: M(0.62, 0.24, 0.82, [168, 40, 34], null, 'firebox'),
  };
  // 벽에 그린 그림 (object.render "wall"): 칸은 비워 두고 뒤쪽 벽 면에 붙인다 (고전 DRPG의 벽 장식처럼).
  //   z0 — 바닥에서 띄운 높이, h — 윗변 높이 (벽 높이 비율). 폭은 그림 비율대로
  const WALL = {
    fire_cabinet: { z0: 0.1, h: 0.9 }, payphone: { z0: 0.1, h: 0.94 }, first_aid_box: { z0: 0.36, h: 0.84 },
    mirror: { z0: 0.22, h: 0.9 }, generator_panel: { z0: 0.04, h: 0.94 }, television: { z0: 0.38, h: 0.8 },
    monitor: { z0: 0.34, h: 0.78 }, control_panel: { z0: 0, h: 0.62 }, terminal: { z0: 0.26, h: 0.8 },
  };
  const DEFAULT_MODEL = M(0.6, 0.6, 0.6, [150, 120, 160]);
  const STEP_MODEL = { side: [122, 122, 116], top: [158, 158, 150], face: 'step' };
  const RAIL_MODEL = { side: [44, 46, 48], top: [70, 72, 74], face: 'rail' };
  const HAZARD_Y = [200, 160, 40], HAZARD_K = [26, 26, 26];

  class Renderer {
    constructor(canvas, game) {
      this.canvas = canvas;
      this.game = game;
      canvas.width = W;
      canvas.height = H;
      this.ctx = canvas.getContext('2d');
      this.img = this.ctx.createImageData(W, H);
      this.px = this.img.data;
      this.T = HE.buildTextures();
      this.mode = 'raycast';
      this.dither = true;
      this.enemyFx = [];
      this.screenFx = [];   // 전투 중 화면 전체 연출 (맞았을 때 할퀸 자국)
      this.sprFx = [];      // 재생 중인 연출 스프라이트 (playFx)
      this.fxSeq = 0;
      // 세로줄별 광선 결과
      this.zbuf = new Float32Array(W);
      this.top = new Float32Array(W);
      this.bot = new Float32Array(W);
      this.hitTex = new Array(W);
      this.hitU = new Float32Array(W);
      this.hitShade = new Float32Array(W);
      this.hitDark = new Uint8Array(W);
      this.hitFace = new Int32Array(W);
      this.hitLed = new Array(W);
      this.hitOut = new Uint8Array(W);
      this.hitAng = new Float32Array(W);
      this.hitWell = new Float32Array(W);   // >0이면 계단통 입구: 맨 위 디딤판 높이(벽 높이 비율)
      this.hitCell = new Int32Array(W);     // 광선이 닿은 벽 면: (칸 번호 × 4 + 방향), 없으면 -1 (벽 그림 찾기용)
      this.decals = new Map();
      this.floorId = null;
      // 조립식(mode 'strip'): 세로줄마다 어느 슬롯이 그렸는지, 바닥·천장을 띠로 그릴지, 조립 칸 표시
      this.colSlot = new Int16Array(W);
      this.stripBands = true;
      this.stripDebug = false;
      this.stripStats = null;
    }

    // 시나리오 그림이 나중에 읽혀 바뀔 수 있으므로 여기서 붙잡아 두지 않는다 (HE.Art가 캐시한다)
    sprite(model) {
      return HE.Art ? HE.Art.sprite(model) : null;
    }

    // ---------------------------------------------------------------- 층 준비
    prepareFloor(fl) {
      this.floorId = fl.id;
      this.floorSalt = HE.strHash(fl.id) & 0xffff;
      const R = this.game.rules;
      this.L = R.lighting(fl.id);
      const biome = this.game.world.sc.biomes[fl.def.biome] || {};
      const names = biome.wallTextures || ['hospital_tile_a'];
      this.wallSet = names.map(n => this.T[n] || this.T.hospital_tile_a);
      const dt = biome.doorTextures || {};
      this.doorTex = {
        D: this.T[dt.D] || this.T.hospital_door,
        locked: this.T[dt.locked] || this.T.hospital_door_security,
        shutter: this.T[dt.shutter] || this.T.hospital_shutter,
      };
      this.floorTexBase = this.T[biome.floorTexture] || this.T.hospital_linoleum;
      this.ceilTexBase = this.T[biome.ceilingTexture] || this.T.hospital_ceiling_panel;
      const weights = this.L.variantWeights;
      const total = weights.reduce((a, b) => a + b, 0);
      this.cumWeights = [];
      let acc = 0;
      for (const w of weights) { acc += w / total * 100; this.cumWeights.push(acc); }
      // 칸별 바닥 종류 (계단·엘리베이터·데미지 바닥·바닥 그림)
      this.floorKind = new Array(fl.w * fl.h).fill(null);
      for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
        const ch = fl.cell(x, y);
        if (ch === 'E') this.floorKind[y * fl.w + x] = this.T.floor_elevator;
      }
      this.buildStairs(fl);
      for (const z of fl.def.zones || []) {
        if (z.type !== 'damage') continue;
        for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) if (R.inZone(z, x, y)) this.floorKind[y * fl.w + x] = this.T.floor_puddle;
      }
      this.darkGrid = new Uint8Array(fl.w * fl.h);
      // 벽 그림: render "wall"인 오브젝트는 그 칸의 뒤쪽 벽 면(앞면 방향의 반대)에 붙는다
      this.decals = new Map();
      for (const [L, ev] of Object.entries(fl.def.events)) {
        const o = ev.object;
        if (!o || o.render !== 'wall' || !o.facing) continue;
        for (const [x, y] of fl.anchors[L] || []) this.decals.set((y * fl.w + x) * 4 + HE.dirIndex(HE.opposite(o.facing)), { L, model: o.model });
      }
      this.fogN = HE.hexToRgb(this.L.fogColor);
      this.fogD = HE.hexToRgb(this.L.darkZone.fogColor);
      this.tint = HE.hexToRgb(this.L.tint).map(c => c / 255);
      // 조립식의 바닥·천장 띠: 바이옴 텍스처의 평균색
      const avg = tex => {
        const d = tex.data, s = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; }
        return s.map(v => v / (d.length / 4));
      };
      this.floorAvg = avg(this.floorTexBase);
      this.ceilAvg = avg(this.ceilTexBase);
      this.ceilOffAvg = avg(this.T.hospital_ceiling_off);
      this.specialFloor = new Uint8Array(fl.w * fl.h);
    }

    // 계단 칸: 들어온 쪽의 반대편 절반에 올라가는 단(상자)과 내려가는 구멍을 놓는다.
    // 위·아래가 둘 다 있으면 왼쪽 반은 올라가는 계단, 오른쪽 반은 내려가는 구멍.
    buildStairs(fl) {
      this.decor = [];
      this.stairAt = new Array(fl.w * fl.h).fill(null);
      const A0 = 0.06, A1 = 0.5, N = 4;
      for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
        const L = fl.letter(x, y);
        const ev = L && fl.def.events[L];
        const sc = ev && ev.scene;
        if (!(sc && sc.type === 'stairs') && !(L === 'A' || L === 'B')) continue;
        const up = sc ? sc.up != null : true, down = sc ? sc.down != null : true;
        const ent = HE.DIRS.find(d => {
          const ch = fl.edge(x, y, d); const [dx, dy] = HE.DV[d];
          return (ch === '.' || ch === 'D') && !fl.isSolid(x + dx, y + dy);
        }) || 'S';
        const fwd = HE.opposite(ent);
        const Fv = HE.DV[fwd], Rv = HE.DV[HE.turnDir(fwd, 1)];
        const cx = x + 0.5, cy = y + 0.5;
        // 칸 안의 지역 좌표 (a: 안쪽 방향, b: 오른쪽 방향) 사각형 → 월드 AABB.
        // 칸 경계(±0.5)에서 살짝 안쪽으로 들인다: 벽과 같은 면에 있으면 옆 칸에서 벽 너머로 줄무늬처럼 비친다 (Z 파이팅)
        const E = 0.012, cl = v => Math.max(-0.5 + E, Math.min(0.5 - E, v));
        const box = (a0, a1, b0, b1) => {
          a0 = cl(a0); a1 = cl(a1); b0 = cl(b0); b1 = cl(b1);
          const xs = [], ys = [];
          for (const a of [a0, a1]) for (const b of [b0, b1]) { xs.push(cx + Fv[0] * a + Rv[0] * b); ys.push(cy + Fv[1] * a + Rv[1] * b); }
          return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), cx: x, cy: y };
        };
        const upB = up && down ? [-0.5, 0] : [-0.5, 0.5];
        const downB = up && down ? [0, 0.5] : [-0.5, 0.5];
        const info = { cx, cy, Fv, Rv, fwd, topH: N * 0.14, a0: A0, a1: A1, hole: down ? downB : null, opening: up ? upB : null };
        this.stairAt[y * fl.w + x] = info;
        if (up) {
          const d = (A1 - A0) / N;
          for (let i = 0; i < N; i++) {
            this.decor.push(Object.assign(box(A0 + i * d, A0 + (i + 1) * d, upB[0], upB[1]), { h: (i + 1) * 0.14, m: STEP_MODEL, facing: ent }));
          }
        }
        if (up && down) {
          this.decor.push(Object.assign(box(A0, A1, 0, 0.035), { h: 0.44, m: RAIL_MODEL, facing: null }));
          this.decor.push(Object.assign(box(A0, A0 + 0.035, 0, 0.5), { h: 0.44, m: RAIL_MODEL, facing: null }));
        }
      }
    }

    // 계단 칸의 바닥: 내려가는 구멍 (안쪽으로 갈수록 어두워지는 단). null이면 보통 바닥.
    stairFloor(si, wx, wy) {
      if (!si.hole) return null;
      const rx = wx - si.cx, ry = wy - si.cy;
      const a = rx * si.Fv[0] + ry * si.Fv[1], b = rx * si.Rv[0] + ry * si.Rv[1];
      if (b < si.hole[0] || b > si.hole[1]) return null;
      if (a >= si.a0 && a <= si.a1) {
        const t = (a - si.a0) / (si.a1 - si.a0);
        const st = t * 5, fr = st - Math.floor(st);
        const k = Math.pow(1 - t, 1.8) * 0.55;
        return fr < 0.14 ? [200 * k + 20 * k, 170 * k, 70 * k] : [120 * k, 120 * k, 114 * k];
      }
      if (a > si.a0 - 0.04 && a < si.a0) return ((Math.floor((b + 2) * 14)) & 1) ? HAZARD_Y : HAZARD_K;
      return null;
    }

    // 올라가는 계단 위 천장은 뚫려 있다
    stairCeilingOpen(si, wx, wy) {
      if (!si.opening) return false;
      const rx = wx - si.cx, ry = wy - si.cy;
      const a = rx * si.Fv[0] + ry * si.Fv[1], b = rx * si.Rv[0] + ry * si.Rv[1];
      return a >= si.a0 && a <= si.a1 + 0.01 && b >= si.opening[0] && b <= si.opening[1];
    }

    wallTex(x, y, d) {
      const h = HE.hash3(x * 4 + HE.dirIndex(d), y, this.floorSalt) % 100;
      for (let i = 0; i < this.cumWeights.length; i++) if (h < this.cumWeights[i]) return this.wallSet[i] || this.wallSet[0];
      return this.wallSet[0];
    }

    // 경계의 그림. null이면 투명 (광선이 지나감). this._led에 표시등 색을 남긴다.
    edgeTex(fl, x, y, d, ch) {
      this._led = null;
      this._door = false;
      this._split = false;
      this._glass = false;
      if (ch === '.') return null;
      if (ch === '#') return this.wallTex(x, y, d);
      if (ch === 'G') { this._glass = true; return this.T.hospital_glass; }
      const [dx, dy] = HE.DV[d];
      const a = fl.cell(x, y), b = fl.cell(x + dx, y + dy);
      if (ch === 'D') {
        this._door = true;
        if (a === 'E' || b === 'E') { this._split = true; return this.T.hospital_elevator; }
        if (a === 'A' || a === 'B' || b === 'A' || b === 'B') return this.T.hospital_door_exit;
        return this.doorTex.D;
      }
      const R = this.game.rules;
      const door = R.doorDef(fl, ch);
      if (!door) return this.wallTex(x, y, d);
      switch (door.type) {
        case 'blocked':
          return (a === 'A' || a === 'B' || b === 'A' || b === 'B') ? this.T.hospital_door_welded : this.T.hospital_shutter_fire;
        case 'oneway': return this.T.hospital_shutter_gap;
        case 'locked':
          this._led = R.doorUnlocked(fl.id, ch) ? LED_GREEN : LED_RED;
          this._door = true;
          return this.doorTex.locked;
        case 'powered':
          this._led = R.cond(door.requires) ? LED_GREEN : LED_RED;
          this._door = true;
          this._split = true;
          return this.T.hospital_autodoor;
        case 'shutter':
          return R.cond(door.requires) ? null : this.doorTex.shutter;
        default: return this.wallTex(x, y, d);
      }
    }

    // ---------------------------------------------------------------- 프레임
    frame(t) {
      const game = this.game;
      if (!game.state) return;
      const fl = game.rules.floor;
      if (fl.id !== this.floorId) this.prepareFloor(fl);
      const R = game.rules;
      for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) this.darkGrid[y * fl.w + x] = R.isDark(fl.id, x, y) ? 1 : 0;

      const cam = game.camera;
      this.cam = cam;
      this.fl = fl;
      const L = this.L;
      let bright = 1 - L.flicker * flickerNoise(t);
      if (game.inBattle) bright *= 0.32;
      this.mulR = this.tint[0] * bright;
      this.mulG = this.tint[1] * bright;
      this.mulB = this.tint[2] * bright;
      this.fogDistN = L.fogDistance;
      this.fogDistD = L.darkZone.fogDistance;

      this.now = t;
      if (game.scene && HE.Scenes) {
        this.drawScene(game.scene, R.isDark(fl.id, game.state.x, game.state.y));
        this.postProcess();
        this.ctx.putImageData(this.img, 0, 0);
        return;
      }
      if (this.mode === 'strip' && HE.StripView) {
        // 조립식: 칸 단위로 끊어 보여 준다 (보간 중이어도 도착할 칸·방향으로)
        const sc = this.restCamera();
        this.cam = sc;
        this.composeStrip(fl, sc);
        if (this.stripBands) this.drawBands(fl, sc);
        else this.drawFloorCeil(fl, sc);
        this.drawWalls();
        this.drawVoid(fl);
        this.drawObjects(fl, sc, t);
      } else {
        this.castAll(fl, cam);
        if (this.mode === 'wire') this.drawWire(fl, cam);
        else {
          this.drawFloorCeil(fl, cam);
          this.drawWalls();
          this.drawObjects(fl, cam, t);
        }
      }
      if (game.inBattle) { this.drawEnemies(game.inBattle, t); this.drawBattleFx(t); }
      this.postProcess();
      this.ctx.putImageData(this.img, 0, 0);
      if (this.mode === 'strip' && this.stripDebug && !game.inBattle) this.drawStripDebug();
    }

    // ---------------------------------------------------------------- 조립식 (SFC)
    // 보간을 무시한 제자리 카메라 (game.camera와 같은 식)
    restCamera() {
      const st = this.game.state;
      const p = this.game.poseFor(st.x, st.y, st.dir);
      const fx = Math.sin(p.a), fy = -Math.cos(p.a);
      return { x: p.cx - fx * C.CAMERA_OFFSET, y: p.cy - fy * C.CAMERA_OFFSET, cx: p.cx, cy: p.cy, a: p.a, fx, fy, rx: -fy, ry: fx };
    }

    // castAll과 같은 세로줄 배열(zbuf·top·bot·hitTex …)을 광선 대신 슬롯 표로 채운다.
    // 1) 슬롯마다 맵에서 그 면을 읽고  2) 먼 슬롯부터 띠를 덮어쓰고  3) 가까운 벽에 다 가려지는 슬롯은 건너뛴다.
    composeStrip(fl, cam) {
      const table = this.stripTable || (this.stripTable = HE.StripView.build());
      const { slots, K } = table;
      const game = this.game, st = game.state, fw = fl.w;
      const Fv = HE.DV[st.dir], Rv = HE.DV[HE.turnDir(st.dir, 1)];
      const dirOf = { front: st.dir, left: HE.turnDir(st.dir, -1), right: HE.turnDir(st.dir, 1) };
      const faces = this._stripFaces || (this._stripFaces = new Array(slots.length));
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const ox = st.x + Fv[0] * s.dy + Rv[0] * s.dx, oy = st.y + Fv[1] * s.dy + Rv[1] * s.dx;
        const d = dirOf[s.kind];
        const tex = this.edgeTex(fl, ox, oy, d, fl.edge(ox, oy, d));
        const [ddx, ddy] = HE.DV[d];
        const nx = ox + ddx, ny = oy + ddy;
        const solidTex = fl.isSolid(nx, ny) ? this.wallTex(ox, oy, d) : null;
        if (!tex && !solidTex) { faces[i] = null; continue; }
        const open = tex && this._door ? game.doorOpenness(game.doorKey(fl.id, ox, oy, d), this.now) : 0;
        faces[i] = {
          ox, oy, d, nx, ny, tex, solidTex, open, xs: d === 'E' || d === 'W',
          led: this._led, door: this._door, split: this._split, glass: this._glass,
          opaque: !!solidTex || !(this._door && open > 0),
          dark: fl.inBounds(ox, oy) ? this.darkGrid[oy * fw + ox] : 0,
          si: fl.inBounds(ox, oy) ? this.stairAt[oy * fw + ox] : null,
          cell: fl.inBounds(ox, oy) ? (oy * fw + ox) * 4 + HE.dirIndex(d) : -1,
        };
      }
      for (let sx = 0; sx < W; sx++) {
        this.zbuf[sx] = 1e9; this.top[sx] = HZ; this.bot[sx] = HZ; this.hitTex[sx] = null;
        this.hitLed[sx] = null; this.hitOut[sx] = 0; this.hitWell[sx] = 0; this.hitCell[sx] = -1; this.colSlot[sx] = -1;
      }
      let drawn = 0, culled = 0;
      for (let i = 0; i < slots.length; i++) {
        const f = faces[i];
        if (!f) continue;
        const s = slots[i];
        if (this.stripCull !== false && s.occluders.some(j => faces[j] && faces[j].opaque)) { culled++; continue; }
        const shade = f.xs ? this.L.wallSideShade : 1;
        const face = ((f.ox * 4 + HE.dirIndex(f.d)) * 64 + f.oy) | 0;
        for (const sx of s.cols) {
          const t = s.t[sx];
          const k = K[sx];
          const rx = cam.fx + cam.rx * k, ry = cam.fy + cam.ry * k;
          let u = uAt(f.xs, t, cam.x, cam.y, rx, ry);
          let tex = null, led = null, out = 0;
          if (f.tex) {
            let pass = false;
            if (f.door && f.open > 0) {
              if (f.split) {
                const h = f.open / 2;
                if (u > 0.5 - h && u < 0.5 + h) pass = true;
                else u = u <= 0.5 - h ? u + h : u - h;
              } else if (u < f.open) pass = true;
              else u -= f.open;
            }
            if (!pass) { tex = f.tex; led = f.led; out = f.glass && !fl.inBounds(f.nx, f.ny) ? 1 : 0; }
          }
          if (!tex && f.solidTex) { tex = f.solidTex; u = uAt(f.xs, t, cam.x, cam.y, rx, ry); }
          if (!tex) continue;   // 열린 문 틈: 먼 슬롯이 그려 둔 것이 보인다
          const half = HW * F / t;
          this.zbuf[sx] = t;
          this.top[sx] = HZ - half;
          this.bot[sx] = HZ + half;
          this.hitTex[sx] = tex;
          this.hitU[sx] = Math.min(0.9999, Math.max(0, u));
          this.hitShade[sx] = shade;
          this.hitDark[sx] = f.dark;
          this.hitFace[sx] = face;
          this.hitLed[sx] = led;
          this.hitOut[sx] = out;
          this.hitAng[sx] = Math.atan2(ry, rx);
          this.hitCell[sx] = f.cell;
          let well = 0;
          const si = f.si;
          if (si && si.opening && f.d === si.fwd) {
            const b = (cam.x + t * rx - si.cx) * si.Rv[0] + (cam.y + t * ry - si.cy) * si.Rv[1];
            if (b > si.opening[0] + 0.03 && b < si.opening[1] - 0.03) well = si.topH;
          }
          this.hitWell[sx] = well;
          this.colSlot[sx] = i;
        }
        drawn++;
      }
      // 슬롯 표가 닿지 않는 먼 세로줄: 그 깊이(reach)에 안개색 벽이 있는 것으로 친다 (drawVoid).
      // 레이캐스터도 아무것도 못 맞히면 먼 벽을 그린다. 이게 없으면 바닥·천장 루프 사이의 지평선 두 줄이
      // 칠해지지 않아 이전 프레임 픽셀이 남고, 그 너머의 물건이 벽을 뚫고 보인다.
      const half = HW * F / table.reach;
      for (let sx = 0; sx < W; sx++) {
        if (this.hitTex[sx]) continue;
        this.zbuf[sx] = table.reach; this.top[sx] = HZ - half; this.bot[sx] = HZ + half;
      }
      // 띠로 그리는 바닥 위에 무늬를 남길 칸 (계단 구멍·물웅덩이·엘리베이터·바닥 그림)
      const sp = this.specialFloor;
      for (let y = 0; y < fl.h; y++) for (let x = 0; x < fw; x++) {
        const ci = y * fw + x;
        sp[ci] = this.floorKind[ci] || this.stairAt[ci] || this.floorDecal(x, y) ? 1 : 0;
      }
      this.stripStats = { slots: slots.length, drawn, culled };
    }

    // 슬롯 표 너머의 세로줄: 안개 거리 밖이라 안개색 (서 있는 칸이 정전 구역이면 어둠)
    drawVoid(fl) {
      const px = this.px, st = this.game.state;
      const fog = fl.inBounds(st.x, st.y) && this.darkGrid[st.y * fl.w + st.x] ? this.fogD : this.fogN;
      for (let sx = 0; sx < W; sx++) {
        if (this.hitTex[sx]) continue;
        const y0 = Math.max(0, Math.ceil(this.top[sx])), y1 = Math.min(H - 1, Math.floor(this.bot[sx]));
        for (let y = y0; y <= y1; y++) {
          const i = (y * W + sx) * 4;
          px[i] = fog[0]; px[i + 1] = fog[1]; px[i + 2] = fog[2]; px[i + 3] = 255;
        }
      }
    }

    // 바닥·천장을 스캔라인 띠로: 4줄마다 한 색, 거리에 따라 안개로 흐려진다 (SFC의 HDMA 그라데이션).
    // 서 있는 칸이 정전 구역이면 띠 전체를 어둡게. 특수 바닥 칸만 무늬를 덧그린다.
    drawBands(fl, cam) {
      const px = this.px;
      const st = this.game.state;
      const dark = fl.inBounds(st.x, st.y) ? this.darkGrid[st.y * fl.w + st.x] : 0;
      const fogC = dark ? this.fogD : this.fogN;
      const fc = this.floorAvg, cc = dark ? this.ceilOffAvg : this.ceilAvg;
      const y0 = Math.floor(HZ) + 1;
      for (let y = y0; y < H; y++) {
        const yb = Math.min(H - 1, y0 + Math.floor((y - y0) / 4) * 4 + 2);
        const rowDist = HW * F / (yb + 0.5 - HZ);
        const f = this.fog(rowDist, dark), fi = 1 - f;
        const fr = fc[0] * this.mulR * 0.82 * fi + fogC[0] * f, fg = fc[1] * this.mulG * 0.82 * fi + fogC[1] * f, fb = fc[2] * this.mulB * 0.82 * fi + fogC[2] * f;
        const cr = cc[0] * this.mulR * 0.72 * fi + fogC[0] * f, cg = cc[1] * this.mulG * 0.72 * fi + fogC[1] * f, cb = cc[2] * this.mulB * 0.72 * fi + fogC[2] * f;
        const yc = H - 1 - y;
        for (let sx = 0; sx < W; sx++) {
          if (y > this.bot[sx]) { const i = (y * W + sx) * 4; px[i] = fr; px[i + 1] = fg; px[i + 2] = fb; px[i + 3] = 255; }
          if (yc < this.top[sx]) { const i = (yc * W + sx) * 4; px[i] = cr; px[i + 1] = cg; px[i + 2] = cb; px[i + 3] = 255; }
        }
      }
      this.drawFloorCeil(fl, cam, true);
    }

    // 조립 칸 표시: 세로줄을 그린 슬롯이 바뀌는 자리에 선, 위쪽 띠 색은 그 슬롯의 줄(dy)
    drawStripDebug() {
      const ctx = this.ctx, slots = this.stripTable.slots;
      const ROW = ['#ff6b6b', '#ffb347', '#ffe066', '#7ee081', '#6cc4ff', '#b49cff'];
      for (let sx = 0; sx < W; sx++) {
        const i = this.colSlot[sx];
        if (i < 0) continue;
        ctx.fillStyle = ROW[slots[i].dy % ROW.length];
        ctx.fillRect(sx, 0, 1, 3);
        if (sx > 0 && this.colSlot[sx - 1] !== i) {
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.fillRect(sx, 3, 1, H - 3);
        }
      }
      const s = this.stripStats;
      ctx.font = '8px monospace';
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(2, H - 12, 148, 10);
      ctx.fillStyle = '#fff';
      ctx.fillText(`슬롯 ${s.slots} · 그림 ${s.drawn} · 가려서 생략 ${s.culled}`, 4, H - 4);
    }

    drawScene(scene, dark) {
      const src = HE.Scenes.get(scene);
      const px = this.px;
      const k = dark ? 0.4 : 1;
      const mr = this.mulR * k, mg = this.mulG * k, mb = this.mulB * k;
      for (let i = 0; i < px.length; i += 4) {
        px[i] = src[i] * mr; px[i + 1] = src[i + 1] * mg; px[i + 2] = src[i + 2] * mb; px[i + 3] = 255;
      }
    }

    fog(t, dark) {
      const d = dark ? this.fogDistD : this.fogDistN;
      const f = t / d;
      return f >= 1 ? 1 : Math.pow(f, 1.25);
    }

    castAll(fl, cam) {
      const px = cam.x, py = cam.y;
      const fw = fl.w;
      const game = this.game;
      for (let sx = 0; sx < W; sx++) {
        const k = (sx + 0.5 - W / 2) / F;
        const rx = cam.fx + cam.rx * k, ry = cam.fy + cam.ry * k;
        let mx = Math.floor(px), my = Math.floor(py);
        const ddx = rx === 0 ? 1e30 : Math.abs(1 / rx);
        const ddy = ry === 0 ? 1e30 : Math.abs(1 / ry);
        const stepX = rx < 0 ? -1 : 1, stepY = ry < 0 ? -1 : 1;
        let sideX = rx < 0 ? (px - mx) * ddx : (mx + 1 - px) * ddx;
        let sideY = ry < 0 ? (py - my) * ddy : (my + 1 - py) * ddy;
        let t = 30, tex = this.T.hospital_tile_a, side = 0, face = 0, led = null, u = 0, outdoor = 0, hitX = -1, hitY = -1, hitD = null;
        let darkCell = fl.inBounds(mx, my) ? this.darkGrid[my * fw + mx] : 0;
        for (let it = 0; it < 64; it++) {
          const xs = sideX < sideY;
          const d = xs ? (stepX > 0 ? 'E' : 'W') : (stepY > 0 ? 'S' : 'N');
          const tt = xs ? sideX : sideY;
          const ch = fl.edge(mx, my, d);
          const et = this.edgeTex(fl, mx, my, d, ch);
          if (fl.inBounds(mx, my)) darkCell = this.darkGrid[my * fw + mx];
          const nx = xs ? mx + stepX : mx, ny = xs ? my : my + stepY;
          if (et) {
            let uu = uAt(xs, tt, px, py, rx, ry);
            let pass = false;
            if (this._door) {
              // 문 열림 애니메이션: 미닫이는 옆으로, 엘리베이터·자동문은 가운데서 갈라진다
              const o = game.doorOpenness(game.doorKey(fl.id, mx, my, d), this.now);
              if (o > 0) {
                if (this._split) {
                  const h = o / 2;
                  if (uu > 0.5 - h && uu < 0.5 + h) pass = true;
                  else uu = uu <= 0.5 - h ? uu + h : uu - h;
                } else if (uu < o) pass = true;
                else uu -= o;
              }
            }
            if (!pass) {
              t = tt; tex = et; side = xs ? 0 : 1; led = this._led; u = uu; hitX = mx; hitY = my; hitD = d;
              outdoor = this._glass && !fl.inBounds(nx, ny) ? 1 : 0;
              face = ((mx * 4 + HE.dirIndex(d)) * 64 + my) | 0;
              break;
            }
          }
          if (fl.isSolid(nx, ny)) {
            t = tt; tex = this.wallTex(mx, my, d); side = xs ? 0 : 1; u = uAt(xs, tt, px, py, rx, ry); hitX = mx; hitY = my; hitD = d;
            face = ((mx * 4 + HE.dirIndex(d)) * 64 + my) | 0;
            break;
          }
          mx = nx; my = ny;
          if (xs) sideX += ddx; else sideY += ddy;
        }
        if (t < NEAR) t = NEAR;
        const half = HW * F / t;
        this.zbuf[sx] = t;
        this.top[sx] = HZ - half;
        this.bot[sx] = HZ + half;
        this.hitTex[sx] = tex;
        this.hitU[sx] = Math.min(0.9999, Math.max(0, u));
        this.hitShade[sx] = side === 0 ? this.L.wallSideShade : 1;
        this.hitDark[sx] = darkCell;
        this.hitFace[sx] = face;
        this.hitLed[sx] = led;
        this.hitOut[sx] = outdoor;
        this.hitAng[sx] = Math.atan2(ry, rx);
        this.hitCell[sx] = hitD && fl.inBounds(hitX, hitY) ? (hitY * fw + hitX) * 4 + HE.dirIndex(hitD) : -1;
        // 올라가는 계단이 닿는 앞 벽: 디딤판 폭 안쪽은 위층으로 이어지는 어두운 계단통 입구
        let well = 0;
        const si = hitD && fl.inBounds(hitX, hitY) ? this.stairAt[hitY * fw + hitX] : null;
        if (si && si.opening && hitD === si.fwd) {
          const b = (px + t * rx - si.cx) * si.Rv[0] + (py + t * ry - si.cy) * si.Rv[1];
          if (b > si.opening[0] + 0.03 && b < si.opening[1] - 0.03) well = si.topH;
        }
        this.hitWell[sx] = well;
      }
    }

    drawWalls() {
      const px = this.px;
      for (let sx = 0; sx < W; sx++) {
        if (!this.hitTex[sx]) continue;   // 조립식에서 벽이 없는 세로줄 (바닥·천장 띠만)
        const t = this.zbuf[sx];
        const top = this.top[sx], bot = this.bot[sx];
        const tex = this.hitTex[sx].data;
        const tx = Math.min(TS - 1, (this.hitU[sx] * TS) | 0);
        const shade = this.hitShade[sx];
        const dark = this.hitDark[sx];
        const f = this.fog(t, dark), fi = 1 - f;
        const fog = dark ? this.fogD : this.fogN;
        const mr = this.mulR * shade * fi, mg = this.mulG * shade * fi, mb = this.mulB * shade * fi;
        const fr = fog[0] * f, fg = fog[1] * f, fb = fog[2] * f;
        const led = this.hitLed[sx];
        const y0 = Math.max(0, Math.ceil(top)), y1 = Math.min(H - 1, Math.floor(bot));
        const span = bot - top;
        if (this.hitOut[sx]) { this.drawOutdoor(sx, y0, y1, top, span, t); continue; }
        const well = this.hitWell[sx];
        const vWell = 1 - well;   // 이 높이(위에서부터 비율)보다 위가 계단통
        // 벽 그림 (소화전함·공중전화 …): 벽 면 가운데에 그림 비율대로, z0~h 높이에
        let dtex = null, du = 0, vt = 0, vb = 0;
        const decal = this.hitCell[sx] >= 0 ? this.decals.get(this.hitCell[sx]) : null;
        if (decal && HE.Art && HE.Art.face) {
          const os = this.game.rules.objectState(this.fl.id, decal.L);
          if (os !== 'hidden') {
            dtex = (os === 'open' && HE.Art.face(decal.model + '@open')) || HE.Art.face(decal.model);
            if (dtex) {
              const wd = WALL[decal.model] || { z0: 0.25, h: 0.8 };
              const wf = Math.min(0.96, (wd.h - wd.z0) * 2 * HW * dtex.w / dtex.h);
              du = (this.hitU[sx] - (0.5 - wf / 2)) / wf;
              if (du < 0 || du >= 1) dtex = null;
              else { vt = 1 - wd.h; vb = 1 - wd.z0; }
            }
          }
        }
        for (let y = y0; y <= y1; y++) {
          if (well && (y - top) / span < vWell) {
            // 위로 갈수록 멀어지고 어두워지는 디딤판 가장자리 몇 줄
            const v = (y - top) / span, up = (vWell - v) / vWell;   // 0: 맨 위 디딤판 바로 위, 1: 천장
            const k = Math.max(0, 1 - up * 1.25);
            const edge = (Math.pow(up, 0.75) * 5) % 1 < 0.2 && k > 0.08;
            const i = (y * W + sx) * 4;
            const c = edge ? [176 * k, 150 * k, 66 * k] : [44 * k + 6, 44 * k + 6, 42 * k + 7];
            px[i] = c[0] * this.mulR * fi + fr; px[i + 1] = c[1] * this.mulG * fi + fg; px[i + 2] = c[2] * this.mulB * fi + fb;
            px[i + 3] = 255;
            continue;
          }
          const ty = Math.min(TS - 1, (((y - top) / span) * TS) | 0);
          const ti = (ty * TS + tx) * 4;
          const i = (y * W + sx) * 4;
          if (dtex) {
            const v = (y - top) / span;
            if (v >= vt && v < vb) {
              const dy = Math.min(dtex.h - 1, (((v - vt) / (vb - vt)) * dtex.h) | 0);
              const di = (dy * dtex.w + ((du * dtex.w) | 0)) * 4;
              if (dtex.data[di + 3] >= 128) {
                px[i] = dtex.data[di] * mr + fr; px[i + 1] = dtex.data[di + 1] * mg + fg; px[i + 2] = dtex.data[di + 2] * mb + fb;
                px[i + 3] = 255;
                continue;
              }
            }
          }
          if (led && tx >= 47 && tx <= 52 && ty >= 26 && ty <= 31) {
            px[i] = led[0] * (fi * 0.7 + 0.3) + fr; px[i + 1] = led[1] * (fi * 0.7 + 0.3) + fg; px[i + 2] = led[2] * (fi * 0.7 + 0.3) + fb;
          } else {
            px[i] = tex[ti] * mr + fr; px[i + 1] = tex[ti + 1] * mg + fg; px[i + 2] = tex[ti + 2] * mb + fb;
          }
          px[i + 3] = 255;
        }
      }
    }

    // 통유리 너머의 바깥: 광선 각도로 고르는 먼 풍경(새벽 하늘, 건물 윤곽) + 유리 틀과 반사
    drawOutdoor(sx, y0, y1, top, span, t) {
      const px = this.px;
      const u = this.hitU[sx];
      const ang = this.hitAng[sx];
      const a01 = (ang + Math.PI) / (2 * Math.PI);
      const seg = Math.floor(a01 * 120), segF = a01 * 120 - seg;
      const hh = HE.hash3(seg, 5, 9) / 4294967296;
      const bh = 0.015 + hh * hh * 0.17;
      const lamp = HE.hash3(seg, 11, 3) % 9 === 0;
      const tr = this.tint, sh = this.hitShade[sx];
      const frameK = Math.max(0.25, 1 - t / 6) * sh;
      for (let y = y0; y <= y1; y++) {
        const v = (y - top) / span;
        const i = (y * W + sx) * 4;
        let r, g, b;
        if (u < 0.03 || u > 0.97 || v < 0.025 || v > 0.94 || Math.abs(v - 0.68) < 0.012) {
          r = 54 * frameK; g = 58 * frameK; b = 62 * frameK;          // 유리 틀
        } else {
          const hY = (HZ - y) / HZ;
          if (hY > bh) {
            const k = Math.min(1, (hY - bh) / 0.32);
            r = 214 + (30 - 214) * k; g = 156 + (44 - 156) * k; b = 126 + (84 - 126) * k;
          } else if (hY > 0) {
            const wy = Math.floor(hY * 90), wx = Math.floor(segF * 5);
            const lit = HE.hash3(seg * 8 + wx, wy, 7) % 11 === 0 && (hY * 90) % 1 > 0.35 && (segF * 5) % 1 > 0.3;
            r = lit ? 210 : 26; g = lit ? 176 : 28; b = lit ? 96 : 38;
          } else {
            const k = Math.min(1, -hY / 0.25);
            r = 58 + (20 - 58) * k; g = 60 + (22 - 60) * k; b = 66 + (26 - 66) * k;
            if (lamp && hY > -0.03) { r = 240; g = 200; b = 120; }
          }
          // 유리 반사 줄무늬
          if (((u * 2.2 + v * 1.4) % 1) < 0.05) { r = r * 0.7 + 70; g = g * 0.7 + 74; b = b * 0.7 + 80; }
          r *= 0.55 + 0.45 * tr[0]; g *= 0.55 + 0.45 * tr[1]; b *= 0.55 + 0.45 * tr[2];
        }
        px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
      }
    }

    // onlySpecial: 조립식 띠 위에 특수 바닥 칸(계단 구멍·물웅덩이·엘리베이터·바닥 그림)과 계단 위 천장 구멍만 덧그린다
    drawFloorCeil(fl, cam, onlySpecial) {
      const px = this.px;
      const fw = fl.w;
      const lx = cam.fx - cam.rx * (W / 2 / F), ly = cam.fy - cam.ry * (W / 2 / F);
      const stepRX = cam.rx * (W / F) / W, stepRY = cam.ry * (W / F) / W;
      const floorBase = this.floorTexBase.data, ceilOn = this.ceilTexBase.data, ceilOff = this.T.hospital_ceiling_off.data;
      for (let y = Math.floor(HZ) + 1; y < H; y++) {
        const rowDist = HW * F / (y + 0.5 - HZ);
        const yc = H - 1 - y;
        const darkF = this.fog(rowDist, 1), normF = this.fog(rowDist, 0);
        let wx = cam.x + (lx + stepRX * 0.5) * rowDist;
        let wy = cam.y + (ly + stepRY * 0.5) * rowDist;
        const sxw = stepRX * rowDist, syw = stepRY * rowDist;
        for (let sx = 0; sx < W; sx++, wx += sxw, wy += syw) {
          const drawF = y > this.bot[sx], drawC = yc < this.top[sx];
          if (!drawF && !drawC) continue;
          const cx = Math.floor(wx), cy = Math.floor(wy);
          const inb = cx >= 0 && cy >= 0 && cx < fw && cy < fl.h;
          const ci = cy * fw + cx;
          if (onlySpecial && !(inb && this.specialFloor[ci])) continue;
          const dark = inb ? this.darkGrid[ci] : 0;
          const f = dark ? darkF : normF, fi = 1 - f;
          const fog = dark ? this.fogD : this.fogN;
          const tu = ((wx - cx) * TS) | 0, tv = ((wy - cy) * TS) | 0;
          const ti = (tv * TS + tu) * 4;
          const si = inb ? this.stairAt[ci] : null;
          if (drawF && si) {
            const c = this.stairFloor(si, wx, wy);
            if (c) {
              const i = (y * W + sx) * 4;
              px[i] = c[0] * this.mulR * fi + fog[0] * f; px[i + 1] = c[1] * this.mulG * fi + fog[1] * f; px[i + 2] = c[2] * this.mulB * fi + fog[2] * f;
              px[i + 3] = 255;
              if (!drawC) continue;
              if (!this.stairCeilingOpen(si, wx, wy)) { if (!onlySpecial) this.ceilPixel(yc, sx, dark ? ceilOff : ceilOn, ti, fi, f, fog); }
              else { const j = (yc * W + sx) * 4; px[j] = 6; px[j + 1] = 6; px[j + 2] = 7; px[j + 3] = 255; }
              continue;
            }
          }
          if (drawF) {
            let tex = floorBase;
            if (inb) { const k = this.floorKind[ci]; if (k) tex = k.data; }
            const obj = inb ? this.floorDecal(cx, cy) : null;
            if (obj) tex = obj.data;
            const i = (y * W + sx) * 4;
            const m = 0.82 * fi;
            px[i] = tex[ti] * this.mulR * m + fog[0] * f;
            px[i + 1] = tex[ti + 1] * this.mulG * m + fog[1] * f;
            px[i + 2] = tex[ti + 2] * this.mulB * m + fog[2] * f;
            px[i + 3] = 255;
          }
          if (drawC) {
            if (si && this.stairCeilingOpen(si, wx, wy)) {
              const j = (yc * W + sx) * 4; px[j] = 6; px[j + 1] = 6; px[j + 2] = 7; px[j + 3] = 255;
            } else if (!onlySpecial) this.ceilPixel(yc, sx, dark ? ceilOff : ceilOn, ti, fi, f, fog);
          }
        }
      }
    }

    ceilPixel(yc, sx, tex, ti, fi, f, fog) {
      const px = this.px;
      const i = (yc * W + sx) * 4;
      const m = 0.72 * fi;
      px[i] = tex[ti] * this.mulR * m + fog[0] * f;
      px[i + 1] = tex[ti + 1] * this.mulG * m + fog[1] * f;
      px[i + 2] = tex[ti + 2] * this.mulB * m + fog[2] * f;
      px[i + 3] = 255;
    }

    floorDecal(cx, cy) {
      const L = this.fl.letter(cx, cy);
      if (!L) return null;
      const o = this.game.rules.objectAt(this.fl.id, cx, cy);
      if (!o || o.obj.render !== 'floor') return null;
      return this.T['floor_' + o.obj.model] || this.T.floor_drain;
    }

    // ---------------------------------------------------------------- 오브젝트
    collectObjects(fl, cam) {
      const list = [];
      const R = this.game.rules;
      for (const [L, ev] of Object.entries(fl.def.events)) {
        if (!ev.object || ev.object.render === 'floor') continue;
        if (R.objectState(fl.id, L) === 'hidden') continue;
        for (const [x, y] of fl.anchors[L] || []) {
          const dx = x + 0.5 - cam.x, dy = y + 0.5 - cam.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 144) continue;
          list.push({ x, y, d2, L, obj: ev.object, state: R.objectState(fl.id, L), openFace: R.objectFace(fl.id, L), dark: this.darkGrid[y * fl.w + x] });
        }
      }
      if (!this.game.inBattle) for (const w of this.wanderers(fl)) {
        const dx = w.px - cam.x, dy = w.py - cam.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 144) continue;
        list.push(Object.assign(w, { d2, wander: true }));
      }
      for (const b of this.decor) {
        const dx = (b.x0 + b.x1) / 2 - cam.x, dy = (b.y0 + b.y1) / 2 - cam.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 144) continue;
        b.dark = this.darkGrid[b.cy * fl.w + b.cx];
        list.push({ d2, box: b });
      }
      list.sort((a, b) => b.d2 - a.d2);
      return list;
    }

    drawObjects(fl, cam) {
      for (const o of this.collectObjects(fl, cam)) {
        if (o.wander) this.drawWanderer(o, cam);
        else if (o.box) this.drawAABB(o.box, cam);
        else if (o.obj.render === 'wall') continue;                    // 벽 그림은 drawWalls에서
        else if (o.obj.render === 'billboard') this.drawBillboard(o, cam);
        else if (!this.drawFaceSprite(o, cam)) this.drawBox(o, cam);    // 그림이 있으면 그림, 없으면 색 상자
      }
    }

    // 그림이 있는 물건(scenario faces)은 내가 서 있는 자리를 향한 판으로 (drawBillboard).
    // 어느 쪽에 서 있는지에 따라 그림을 고른다 (보는 방향이 아니라 — 제자리에서 돌아도 그림이 바뀌지 않게):
    // 끝면 그림(faces.<model>.end)이 있으면 긴 쪽 끝에 서 있을 때는 끝면.
    // 옆면은 동쪽·남쪽에 서 있을 때 그대로, 반대쪽에서는 좌우를 뒤집는다 (침대 머리가 늘 같은 쪽에)
    drawFaceSprite(o, cam) {
      const A = HE.Art;
      if (!A || !A.face) return false;
      const model = o.obj.model;
      const front = (o.state === 'open' && A.face(model + '@open')) || A.face(model);
      if (!front) return false;
      const m = HE.MODELS[model] || DEFAULT_MODEL;
      const end = A.face(model + '@end');
      // 물건에서 나를 향한 방향의 반대 = 내가 물건을 보는 방향 (가장 가까운 동서남북)
      const vx = stand(cam).x - (o.x + 0.5), vy = stand(cam).y - (o.y + 0.5);
      const look = Math.abs(vx) > Math.abs(vy) ? (vx > 0 ? 'W' : 'E') : (vy > 0 ? 'N' : 'S');
      const longY = m.d > m.w, alongY = look === 'N' || look === 'S';
      let img = front, flip = false;
      if (end && longY === alongY) img = end;
      else if (end) flip = longY ? look === 'W' : look === 'S';
      // 판은 칸 가운데가 아니라 물건의 내 쪽 가장자리에 세운다 (상자의 앞면 자리 — 가운데면 칸 안쪽 깊숙이 물러나 보인다).
      // 상자 반폭 hx·hy를 나를 향한 방향으로 비춘 거리, 앞면이 정해진 물건은 동서를 보면 w·d가 바뀐다
      const sideways = o.obj.facing === 'E' || o.obj.facing === 'W';
      const hx = (sideways ? m.d : m.w) / 2, hy = (sideways ? m.w : m.d) / 2;
      const vl = Math.hypot(vx, vy) || 1;
      const ahead = Math.min(0.45, hx * Math.abs(vx) / vl + hy * Math.abs(vy) / vl);
      this.drawBillboard(o, cam, false, Object.assign(img, { worldH: m.h }), flip, ahead);
      return true;
    }

    // 오브젝트 상자 (그림이 없는 것): 모델 크기와 앞면 방향으로 상자를 만든다
    drawBox(o, cam, wire) {
      const m = HE.MODELS[o.obj.model] || DEFAULT_MODEL;
      const facing = o.obj.facing || null;
      // 앞면이 정해진 오브젝트는 앞면이 넓은 쪽이 되게 돌린다
      const sideways = facing === 'E' || facing === 'W';
      const mw = sideways ? m.d : m.w, md = sideways ? m.w : m.d;
      this.drawAABB({
        x0: o.x + 0.5 - mw / 2, x1: o.x + 0.5 + mw / 2,
        y0: o.y + 0.5 - md / 2, y1: o.y + 0.5 + md / 2,
        h: m.h, m, facing, open: o.state === 'open', openFace: facing ? null : o.openFace, dark: o.dark,
      }, cam, wire);
    }

    // 바닥에 놓인 축 정렬 상자 (오브젝트, 계단 단, 난간). 면 색이 null이면 그 픽셀은 투명.
    drawAABB(b, cam, wire) {
      const { x0, x1, y0, y1, m, facing, open } = b;
      if (cam.x > x0 && cam.x < x1 && cam.y > y0 && cam.y < y1) return; // 카메라가 안에 있으면 그리지 않는다
      const zTop = -HW + b.h * 2 * HW;
      const px = this.px;
      const fog = b.dark ? this.fogD : this.fogN;
      // 화면 가로 범위 (네 모서리 투영)
      let sMin = W, sMax = -1;
      for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
        const dx = cx - cam.x, dy = cy - cam.y;
        const depth = dx * cam.fx + dy * cam.fy;
        if (depth < 0.05) { sMin = 0; sMax = W - 1; break; }
        const s = W / 2 + (dx * cam.rx + dy * cam.ry) / depth * F;
        sMin = Math.min(sMin, Math.floor(s)); sMax = Math.max(sMax, Math.ceil(s));
      }
      sMin = Math.max(0, sMin); sMax = Math.min(W - 1, sMax);
      for (let sx = sMin; sx <= sMax; sx++) {
        const k = (sx + 0.5 - W / 2) / F;
        const rx = cam.fx + cam.rx * k, ry = cam.fy + cam.ry * k;
        let tx1, tx2, ty1, ty2;
        if (rx === 0) { if (cam.x < x0 || cam.x > x1) continue; tx1 = -1e9; tx2 = 1e9; }
        else { tx1 = (x0 - cam.x) / rx; tx2 = (x1 - cam.x) / rx; if (tx1 > tx2) { const s = tx1; tx1 = tx2; tx2 = s; } }
        if (ry === 0) { if (cam.y < y0 || cam.y > y1) continue; ty1 = -1e9; ty2 = 1e9; }
        else { ty1 = (y0 - cam.y) / ry; ty2 = (y1 - cam.y) / ry; if (ty1 > ty2) { const s = ty1; ty1 = ty2; ty2 = s; } }
        const tmin = Math.max(tx1, ty1), tmax = Math.min(tx2, ty2);
        if (tmax <= Math.max(tmin, NEAR)) continue;
        const t1 = Math.max(tmin, NEAR);
        const zb = this.zbuf[sx];
        if (t1 >= zb) continue;
        const t2 = Math.min(tmax, zb);
        const xAxis = tx1 > ty1;
        let u;
        if (xAxis) u = (cam.y + t1 * ry - y0) / (y1 - y0);
        else u = (cam.x + t1 * rx - x0) / (x1 - x0);
        const faceDir = xAxis ? (rx > 0 ? 'W' : 'E') : (ry > 0 ? 'N' : 'S');
        const front = !facing || faceDir === facing;
        // 열린 구멍은 한 면에만: 앞면이 정해졌으면 앞면, 아니면 연 사람 쪽 면 (나머지는 닫힌 모습)
        const openHere = open && front && (!b.openFace || faceDir === b.openFace);
        const f = this.fog(t1, b.dark), fi = 1 - f;
        const shade = (xAxis ? this.L.wallSideShade : 1) * fi;
        const yTop1 = HZ - zTop * F / t1, yBot1 = HZ + HW * F / t1;
        if (wire) {
          this.plot(sx, yTop1, t1); this.plot(sx, yBot1, t1);
          if (zTop < 0) this.plot(sx, HZ - zTop * F / t2, t2);
          continue;
        }
        // 윗면 (눈높이보다 낮은 상자만 보인다)
        if (zTop < 0) {
          const yTop2 = HZ - zTop * F / t2;
          const ya = Math.max(0, Math.ceil(yTop2)), yb = Math.min(H - 1, Math.floor(yTop1));
          for (let y = ya; y <= yb; y++) {
            const tt = -zTop * F / (y + 0.5 - HZ);
            const wxp = cam.x + rx * tt, wyp = cam.y + ry * tt;
            const c = topColor(m, (wxp - x0) / (x1 - x0), (wyp - y0) / (y1 - y0), open, facing);
            const ff = this.fog(tt, b.dark), ffi = (1 - ff) * 1.05;
            const i = (y * W + sx) * 4;
            px[i] = c[0] * this.mulR * ffi + fog[0] * ff;
            px[i + 1] = c[1] * this.mulG * ffi + fog[1] * ff;
            px[i + 2] = c[2] * this.mulB * ffi + fog[2] * ff;
          }
        }
        const ya = Math.max(0, Math.ceil(yTop1)), yb = Math.min(H - 1, Math.floor(yBot1));
        const span = yBot1 - yTop1;
        for (let y = ya; y <= yb; y++) {
          const v = (y - yTop1) / span;
          // 앞면 그림은 바깥에서 볼 때 왼쪽→오른쪽이 되게 (북·동쪽 면은 u가 반대로 흐른다)
          const c = front ? faceColor(m, u, v, openHere) : backColor(m, u, v);
          if (!c) continue;
          const i = (y * W + sx) * 4;
          px[i] = c[0] * this.mulR * shade + fog[0] * f;
          px[i + 1] = c[1] * this.mulG * shade + fog[1] * f;
          px[i + 2] = c[2] * this.mulB * shade + fog[2] * f;
        }
      }
    }

    // 빌보드: 칸 가운데 선 판. 화면이 아니라 내가 서 있는 칸의 중심을 향한다 —
    // 제자리에서 돌 때는 판이 그대로 있고 원근대로 기울어 보인다 (화면을 향하면 돌 때마다 그림이 나를 따라 돈다).
    // 걸어서 자리를 옮기면 그쪽으로 천천히 돌아선다. 세로줄마다 광선과 판의 교점을 구해 그린다.
    // forward: 판을 칸 가운데에서 나 쪽으로 당기는 거리 (물건의 앞면 자리, drawFaceSprite)
    drawBillboard(o, cam, wire, sprite, flip, forward) {
      const spr = sprite || this.sprite(o.obj.model);
      if (!spr) return this.drawBox(o, cam, wire);
      let cx = o.x + 0.5, cy = o.y + 0.5;
      const me = stand(cam);
      let vx = me.x - cx, vy = me.y - cy;
      const dist = Math.hypot(vx, vy);
      if (dist < 0.05) return;
      vx /= dist; vy /= dist;
      // 평소에는 칸 가운데. object.approach인 NPC는 조사(대화)하는 동안 앞쪽 경계를 살짝 넘어
      // 다가온다 (가까워지는 만큼 커진다). 끝나면 제자리로. 거리는 Game.approachInset.
      const inset = (o.obj.approach ? this.game.approachInset(this.floorId, o.L, this.now) : 0) + (forward || 0);
      cx += vx * inset; cy += vy * inset;
      // 판의 가로 방향: 판에서 나를 볼 때의 오른쪽 (카메라의 r = f를 돌린 것과 같은 쪽)
      const ux = vy, uy = -vx;
      const hw = spr.worldH * 2 * HW * spr.w / spr.h / 2;
      const p1x = cx - ux * hw, p1y = cy - uy * hw, ex = ux * hw * 2, ey = uy * hw * 2;
      // 그릴 세로줄 범위: 판 양 끝을 화면에 비춘 사이 (한쪽이 카메라 뒤면 화면 전체에서 찾는다)
      let xa = 0, xb = W - 1;
      const d1 = (p1x - cam.x) * cam.fx + (p1y - cam.y) * cam.fy, d2 = (p1x + ex - cam.x) * cam.fx + (p1y + ey - cam.y) * cam.fy;
      if (d1 < 0.15 && d2 < 0.15) return;
      if (d1 > 0.05 && d2 > 0.05) {
        const s1 = W / 2 + ((p1x - cam.x) * cam.rx + (p1y - cam.y) * cam.ry) / d1 * F;
        const s2 = W / 2 + ((p1x + ex - cam.x) * cam.rx + (p1y + ey - cam.y) * cam.ry) / d2 * F;
        xa = Math.max(0, Math.floor(Math.min(s1, s2)) - 1); xb = Math.min(W - 1, Math.ceil(Math.max(s1, s2)) + 1);
      }
      const fog = o.dark ? this.fogD : this.fogN;
      const px = this.px;
      const qx = p1x - cam.x, qy = p1y - cam.y;
      for (let sx = xa; sx <= xb; sx++) {
        const k = (sx + 0.5 - W / 2) / F;
        const rx = cam.fx + cam.rx * k, ry = cam.fy + cam.ry * k;
        const den = rx * ey - ry * ex;
        if (Math.abs(den) < 1e-9) continue;
        const depth = (qx * ey - qy * ex) / den;      // 광선 위 거리 = 앞쪽 깊이 (f·f = 1, f·r = 0)
        if (depth < 0.15 || depth >= this.zbuf[sx]) continue;
        let u = (qx * ry - qy * rx) / den;            // 판 위 자리 0..1 (왼쪽 → 오른쪽)
        if (u < 0 || u >= 1) continue;
        if (flip) u = 0.9999 - u;
        const tx = (u * spr.w) | 0;
        const hScreen = spr.worldH * 2 * HW * F / depth;
        const bottom = HZ + HW * F / depth, topY = bottom - hScreen;
        const f = this.fog(depth, o.dark), fi = 1 - f;
        const ya = Math.max(0, Math.ceil(topY)), yb = Math.min(H - 1, Math.floor(bottom));
        for (let y = ya; y <= yb; y++) {
          const ty = Math.min(spr.h - 1, (((y - topY) / hScreen) * spr.h) | 0);
          const si = (ty * spr.w + tx) * 4;
          if (spr.data[si + 3] < 128) continue;
          const i = (y * W + sx) * 4;
          if (wire) { px[i] = 60; px[i + 1] = 120; px[i + 2] = 80; continue; }
          px[i] = spr.data[si] * this.mulR * fi + fog[0] * f;
          px[i + 1] = spr.data[si + 1] * this.mulG * fi + fog[1] * f;
          px[i + 2] = spr.data[si + 2] * this.mulB * fi + fog[2] * f;
        }
      }
    }

    // ---------------------------------------------------------------- 떠도는 실루엣 (src/wander.js)
    // 화면에 그릴 것: 살아 있는 것(미끄러지는 중이면 그 사이 위치) + 막 사라진 환영
    wanderers(fl) {
      const game = this.game, t = this.now;
      if (!HE.Wander) return [];
      const out = [];
      const put = (w, d, x, y, fade) => {
        const look = d.look || w.party[0];
        const mon = look && game.world.sc.monsters[look];
        if (!mon) return;
        const sh = mon.silhouette || {};
        out.push({
          id: w.id, px: x + 0.5, py: y + 0.5, look, n: d.phantom ? 1 : Math.min(3, w.party.length || 1),
          h: sh.h || 0.8, lift: sh.lift || 0, eyes: sh.eyes || [0.1, 0.06],
          chase: w.mode === 'chase', fade, phase: (w.id.length * 1.7) % 6.28,
          dark: this.darkGrid[Math.max(0, Math.min(fl.h - 1, Math.round(y))) * fl.w + Math.max(0, Math.min(fl.w - 1, Math.round(x)))],
        });
      };
      for (const w of HE.Wander.live(game, fl.id, false)) {
        const d = HE.Wander.def(game, fl.id, w.id);
        const fx = game.wfx[`${fl.id}:${w.id}`];
        let x = w.x, y = w.y;
        if (fx && fx.kind === 'move') {
          const k = Math.min(1, (t - fx.t0) / (game.animate ? GLIDE_MS : 1));
          const e = k * k * (3 - 2 * k);
          x = fx.x + (w.x - fx.x) * e; y = fx.y + (w.y - fx.y) * e;
        }
        put(w, d, x, y, 1);
      }
      for (const [key, fx] of Object.entries(game.wfx)) {
        if (fx.kind !== 'vanish' || !key.startsWith(fl.id + ':')) continue;
        const k = (t - fx.t0) / VANISH_MS;
        if (k >= 1 || !game.animate) continue;
        const id = key.slice(fl.id.length + 1);
        const d = HE.Wander.def(game, fl.id, id);
        const w = (game.state.wanderers[fl.id] || []).find(v => v.id === id);
        if (d && w) put(w, d, fx.x, fx.y, 1 - k);
      }
      return out;
    }

    // 흐릿한 회색 형체. 숨 쉬듯 부풀고, 줄마다 아지랑이처럼 흔들린다. 알아챈 놈은 눈이 빛난다.
    drawWanderer(o, cam) {
      const sil = HE.Art && HE.Art.silhouette(o.look);
      if (!sil) return;
      const t = this.now;
      const fog = o.dark ? this.fogD : this.fogN;
      const px = this.px;
      const n = o.n;
      // 나를 향한 방향 (빌보드처럼 화면이 아니라 내 자리를 기준으로 — 제자리에서 돌아도 무리가 따라 돌지 않는다)
      const me = stand(cam);
      const vd = Math.hypot(me.x - o.px, me.y - o.py) || 1;
      const vx = (me.x - o.px) / vd, vy = (me.y - o.py) / vd;
      for (let k = 0; k < n; k++) {
        // 무리면 옆으로 조금씩 비켜 겹쳐 그린다 (뒤쪽 것은 옅게)
        const off = (k - (n - 1) / 2) * 0.26;
        const back = k === 0 ? 0 : 0.08;
        const wx = o.px + vy * off - vx * back, wy = o.py - vx * off - vy * back;
        const dx = wx - cam.x, dy = wy - cam.y;
        const depth = dx * cam.fx + dy * cam.fy;
        if (depth < 0.2) continue;
        const lat = dx * cam.rx + dy * cam.ry;
        const sc = W / 2 + lat / depth * F;
        const breathe = 1 + 0.025 * Math.sin(t * 0.0021 + o.phase + k);
        const coreH = o.h * 2 * HW * F / depth * breathe;   // 번지기 전 형체의 화면 높이
        const scale = coreH / sil.core;
        const hScreen = sil.h * scale, wScreen = sil.w * scale;
        const floorY = HZ + HW * F / depth - o.lift * 2 * HW * F / depth
          + Math.sin(t * 0.0017 + o.phase) * (o.lift ? 3 : 0.6) * F / depth / 40;
        const topY = floorY + sil.pad * scale - hScreen;      // 아래 여백은 바닥 밑으로 번진다
        // 안개에 완전히 묻히면 '보고 피한다'가 안 되므로 안개는 반만 먹인다
        const f = this.fog(depth, o.dark) * 0.5, fi = 1 - f;
        const flick = 0.82 + 0.1 * Math.sin(t * 0.013 + o.phase * 3) * Math.sin(t * 0.0071 + k);
        const aMul = o.fade * flick * (k === 0 ? 0.62 : 0.45) * (1 - f * 0.5);
        // 회색 안개 같은 형체: 먼 어둠에서도, 가까운 밝은 벽 앞에서도 구별되는 중간 밝기. 가장자리는 조금 밝게 번진다
        const lr = Math.min(1.2, this.mulR), lg = Math.min(1.2, this.mulG), lb = Math.min(1.2, this.mulB);
        const cr0 = SIL_CORE[0] * lr, cg0 = SIL_CORE[1] * lg, cb0 = SIL_CORE[2] * lb;
        const hr = SIL_EDGE[0] * lr, hg = SIL_EDGE[1] * lg, hb = SIL_EDGE[2] * lb;
        const wob = wScreen * 0.035;
        const ya = Math.max(0, Math.ceil(topY)), yb = Math.min(H - 1, Math.floor(topY + hScreen));
        for (let y = ya; y <= yb; y++) {
          const v = (y - topY) / hScreen;
          const ty = Math.min(sil.h - 1, (v * sil.h) | 0);
          const shift = Math.sin(t * 0.004 + y * 0.21 + o.phase) * wob * (0.4 + v);
          const left = sc - wScreen / 2 + shift;
          const xa = Math.max(0, Math.floor(left)), xb = Math.min(W - 1, Math.ceil(left + wScreen));
          for (let sx = xa; sx <= xb; sx++) {
            if (depth >= this.zbuf[sx]) continue;
            const u = (sx + 0.5 - left) / wScreen;
            if (u < 0 || u >= 1) continue;
            const si = (ty * sil.w + ((u * sil.w) | 0)) * 4;
            const a = sil.data[si + 3] / 255 * aMul;
            if (a < 0.02) continue;
            const rim = sil.data[si] / 255;
            const r0 = cr0 + (hr - cr0) * rim, g0 = cg0 + (hg - cg0) * rim, b0 = cb0 + (hb - cb0) * rim;
            const i = (y * W + sx) * 4, ia = 1 - a;
            px[i] = px[i] * ia + (r0 * fi + fog[0] * f) * a;
            px[i + 1] = px[i + 1] * ia + (g0 * fi + fog[1] * f) * a;
            px[i + 2] = px[i + 2] * ia + (b0 * fi + fog[2] * f) * a;
          }
        }
        // 알아채고 쫓아오는 놈: 머리 쪽에 붉은 눈 두 점 (어둠 속에서도 보인다)
        if (o.chase && k === 0 && o.fade >= 1) {
          const ey = topY + sil.pad * scale + o.eyes[0] * coreH;
          const pulse = 0.65 + 0.35 * Math.sin(t * 0.009);
          const r = Math.max(1, coreH / 55);
          const gap = o.eyes[1] * coreH;
          for (const ex of [sc - gap, sc + gap]) {
            for (let yy = Math.floor(ey - r); yy <= Math.ceil(ey + r); yy++) for (let xx = Math.floor(ex - r); xx <= Math.ceil(ex + r); xx++) {
              if (xx < 0 || xx >= W || yy < 0 || yy >= H || depth >= this.zbuf[xx]) continue;
              const dd = Math.hypot(xx + 0.5 - ex, yy + 0.5 - ey) / (r + 0.5);
              if (dd > 1) continue;
              const a = (1 - dd) * pulse;
              const i = (yy * W + xx) * 4;
              px[i] = px[i] * (1 - a) + EYE[0] * a; px[i + 1] = px[i + 1] * (1 - a) + EYE[1] * a; px[i + 2] = px[i + 2] * (1 - a) + EYE[2] * a;
            }
          }
        }
      }
    }

    // ---------------------------------------------------------------- 와이어프레임
    plot(sx, y, t) {
      const yy = Math.round(y);
      if (yy < 0 || yy >= H) return;
      const k = Math.max(0.18, 1 - t / 9);
      const i = (yy * W + sx) * 4;
      this.px[i] = WIRE[0] * k; this.px[i + 1] = WIRE[1] * k; this.px[i + 2] = WIRE[2] * k;
    }

    drawWire(fl, cam) {
      const px = this.px;
      for (let i = 0; i < px.length; i += 4) { px[i] = 4; px[i + 1] = 8; px[i + 2] = 6; px[i + 3] = 255; }
      // 바닥 격자
      const lx = cam.fx - cam.rx * (W / 2 / F), ly = cam.fy - cam.ry * (W / 2 / F);
      const sR = cam.rx / F, sRy = cam.ry / F;
      for (let y = Math.floor(HZ) + 1; y < H; y++) {
        const rowDist = HW * F / (y + 0.5 - HZ);
        const thr = 0.012 * rowDist + 0.01;
        const k = Math.max(0.1, 0.5 - rowDist / 16);
        for (let sx = 0; sx < W; sx++) {
          if (y <= this.bot[sx]) continue;
          const wx = cam.x + (lx + sR * (sx + 0.5)) * rowDist, wy = cam.y + (ly + sRy * (sx + 0.5)) * rowDist;
          const fx = wx - Math.floor(wx), fy = wy - Math.floor(wy);
          if (fx < thr || fy < thr) {
            const i = (y * W + sx) * 4;
            px[i] = WIRE[0] * k; px[i + 1] = WIRE[1] * k; px[i + 2] = WIRE[2] * k;
          }
        }
      }
      for (let sx = 0; sx < W; sx++) {
        const t = this.zbuf[sx];
        this.plot(sx, this.top[sx], t);
        this.plot(sx, this.bot[sx], t);
        const edge = sx === 0 || this.hitFace[sx] !== this.hitFace[sx - 1];
        if (edge) {
          const near = sx > 0 && this.zbuf[sx - 1] < t ? sx - 1 : sx;
          const tt = this.zbuf[near];
          for (let y = Math.max(0, Math.ceil(this.top[near])); y <= Math.min(H - 1, this.bot[near]); y++) this.plot(near, y, tt);
        }
        if (this.hitLed[sx]) {
          const i = (Math.round(HZ) * W + sx) * 4;
          const c = this.hitLed[sx];
          px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2];
        }
      }
      for (const o of this.collectObjects(fl, cam)) {
        if (o.box) this.drawAABB(o.box, cam, true);
        else if (o.obj.render === 'billboard') this.drawBillboard(o, cam, true);
        else this.drawBox(o, cam, true);
      }
    }

    // ---------------------------------------------------------------- 전투 화면
    drawEnemies(battle, t) {
      const list = battle.enemies;
      const n = list.length;
      list.forEach((e, idx) => {
        // 고유 규칙의 상태별 그림 (갓파 접시 마름, 바포메트 SOLVE/COAGULA/불균형)
        const state = e.beh && e.beh.artState ? e.beh.artState(e) : null;
        const art = HE.Art ? HE.Art.monster(e.id, state) : null;
        if (!art) return;
        const fx = this.enemyFx[idx] = this.enemyFx[idx] || {};
        // 그림이 바뀌면 SWAP_MS 동안 디더로 녹아들듯 바꾼다
        if (fx.art !== art) {
          if (fx.art) { fx.prevArt = fx.art; fx.swapAt = t; }
          fx.art = art;
        }
        const swap = fx.prevArt ? (t - fx.swapAt) / SWAP_MS : 1;
        if (swap >= 1) fx.prevArt = null;
        let alpha = 1;
        if (e.hp <= 0) {
          const since = fx.killAt ? (t - fx.killAt) / 600 : 1;
          alpha = Math.max(0, 1 - since);
          if (alpha <= 0) return;
        }
        const hitAge = fx.hitAt ? (t - fx.hitAt) : 9999;
        const slot = {
          maxH: battle.boss ? 192 : n > 1 ? 146 : 166,
          maxW: W / n - 10,
          cx: W * (idx + 0.5) / n + (hitAge < 320 ? Math.sin(hitAge / 16) * (fx.hitInfo && (fx.hitInfo.crit || fx.hitInfo.tag === 'weak') ? 10 : 6) * (1 - hitAge / 320) : 0),
          bottom: H - 4 + Math.sin(t / 700 + idx * 2) * 2,
          alpha,
          flash: hitAge < 90,
          geo: fx.geo = fx.geo || {},
        };
        if (art.flicker && !fx.prevArt) {
          // 형체가 정해지지 않는다: 두 그림이 점 단위로 섞이는 비율이 계속 출렁이고, 이따금 옆으로 튄다
          const [a, b2] = art.flicker;
          const k = 0.5 + 0.36 * Math.sin(t / 150) + 0.12 * Math.sin(t / 47 + idx);
          const jolt = (HE.hash3((t / 90) | 0, idx, 5) % 7 === 0) ? ((HE.hash3((t / 90) | 0, 3, 1) & 1) ? 3 : -3) : 0;
          const s2 = Object.assign({}, slot, { cx: slot.cx + jolt });
          this.blitEnemy(a, s2, v => v >= k);
          this.blitEnemy(b2 || a, s2, v => v < k);
        } else if (fx.prevArt) {
          const prev = fx.prevArt.flicker ? fx.prevArt.flicker[0] : fx.prevArt, cur = art.flicker ? art.flicker[0] : art;
          this.blitEnemy(prev, slot, b => b >= swap);
          this.blitEnemy(cur, slot, b => b < swap);
        } else {
          this.blitEnemy(art, slot, null);
        }
      });
    }

    // 몬스터 그림 한 장을 칸(slot)에 맞춰 그린다. 알파는 BAYER 문턱으로 점을 찍고,
    // gate가 있으면 다른 위상의 BAYER 값으로 이 그림이 맡을 점만 남긴다 (두 그림을 섞을 때).
    blitEnemy(art, slot, gate) {
      const px = this.px;
      const scale = Math.min(slot.maxH / art.h, slot.maxW / art.w);
      const dw = art.w * scale, dh = art.h * scale;
      const left = slot.cx - dw / 2, top = slot.bottom - dh;
      if (slot.geo) Object.assign(slot.geo, { cx: slot.cx, top, w: dw, h: dh });   // 타격 연출 자리
      const xa = Math.max(0, Math.floor(left)), xb = Math.min(W - 1, Math.ceil(left + dw));
      const ya = Math.max(0, Math.floor(top)), yb = Math.min(H - 1, Math.ceil(top + dh));
      for (let y = ya; y <= yb; y++) {
        const ty = Math.min(art.h - 1, ((y - top) / scale) | 0);
        if (ty < 0) continue;
        for (let x = xa; x <= xb; x++) {
          if (gate && !gate(BAYER[((y + 1) & 3) * 4 + ((x + 2) & 3)])) continue;
          const tx = Math.min(art.w - 1, ((x - left) / scale) | 0);
          if (tx < 0) continue;
          const si = (ty * art.w + tx) * 4;
          const a = art.data[si + 3] / 255 * slot.alpha;
          if (a < BAYER[(y & 3) * 4 + (x & 3)]) continue;
          const i = (y * W + x) * 4;
          if (slot.flash) { px[i] = 255; px[i + 1] = 250; px[i + 2] = 240; }
          else { px[i] = art.data[si]; px[i + 1] = art.data[si + 1]; px[i + 2] = art.data[si + 2]; }
        }
      }
    }

    // 적 하나에 거는 연출. 스프라이트(data/fx.json)가 있으면 그것을, 없으면 drawBattleFx가 점으로 그린다.
    //   hit {type, tag, crit, mode}  무기 종류별 자국 (베기·타격·사격) + 급소·약점이면 번쩍임, 내성이면 막히는 방패
    //   absorb                       빨려 들어가는 소용돌이 (코아굴라)
    //   kill {pacified, quiet}       쓰러지면 터짐, 물러나면(향·암호·증서·숨기기) 정화되는 빛, quiet면 아무것도
    //   spell {fx}                   의례·봉인 같은 고유 명령의 연출 (fx 이름 그대로)
    enemyEffect(kind, idx, t, info) {
      const fx = this.enemyFx[idx] = this.enemyFx[idx] || {};
      info = info || {};
      if (kind === 'hit') {
        fx.hitAt = t; fx.hitInfo = info;
        const hot = info.crit || info.tag === 'weak';
        const name = info.type === 'slash' ? 'slash' : info.type === 'shot' || info.mode === 'gun' ? 'shot' : 'blunt';
        fx.hitSprite = this.playFx(name, t, { at: idx, ay: 0.42, jitter: 8, scale: hot ? 1.2 : 1, flip: (this.fxSeq & 1) === 1 });
        if (hot) this.playFx('crit', t, { at: idx, ay: 0.42, delay: 60 });
        else if (info.tag === 'resist') this.playFx('resist', t, { at: idx, ay: 0.45, delay: 40 });
      }
      if (kind === 'absorb') { fx.absorbAt = t; fx.absorbSprite = this.playFx('absorb', t, { at: idx, ay: 0.45 }); }
      if (kind === 'kill') {
        fx.killAt = t;
        if (info.pacified) this.playFx('purify', t, { at: idx, ay: 0.97 });
        else if (!info.quiet) this.playFx('burst', t, { at: idx, ay: 0.5, delay: 120 });
      }
      if (kind === 'spell' && info.fx) this.playFx(info.fx, t, { at: idx, ay: 0.5 });
    }

    resetEnemyFx() { this.enemyFx = []; this.screenFx = []; this.sprFx = []; }

    // 화면 전체 연출
    //   claw {special, defend}  내가 맞았을 때: 화면 가운데를 할퀴는 자국 + 붉은 테두리 (주술 강공격이면 터짐까지, 방어 중이면 방패)
    //   bleed                   스스로 치른 대가 (의례): 붉은 테두리만
    //   heal                    회복: 화면 아래에서 빛이 솟는다
    screenEffect(kind, t, info) {
      info = info || {};
      const f = { kind, t0: t, info };
      if (kind === 'claw') {
        const off = ((this.fxSeq * 29) % 41) - 20;
        f.sprite = this.playFx('claw', t, { x: W / 2 + off, y: H * 0.47, scale: info.defend ? 0.75 : info.special ? 1.15 : 1, flip: (this.fxSeq & 1) === 1 });
        // 화면 한가운데라 burst·resist의 기본 배율보다 크게
        if (info.special) this.playFx('burst', t, { x: W / 2, y: H * 0.5, scale: 1.63 });
        if (info.defend) this.playFx('resist', t, { x: W / 2, y: H * 0.66, scale: 1.6, delay: 30 });
      }
      if (kind === 'heal') this.playFx('heal', t, { x: W / 2, y: H - 8 });
      this.screenFx.push(f);
    }

    // 연출 스프라이트 하나를 재생 목록에 넣는다. 그림이 없으면 false (점으로 그린 연출로 대신한다).
    //   at: 적 번호 (그 적 그림 위 ax·ay 비율 자리에 붙는다) 또는 x·y: 화면 좌표. pivot이 그 자리에 온다.
    //   scale: fx.json의 scale(적 그림 폭 100~160점에 맞춘 배율)에 곱하는 값 · flip(좌우) · delay(ms) · jitter(자리를 조금씩 흩는 폭)
    playFx(name, t, o) {
      const sheet = HE.Art && HE.Art.fx ? HE.Art.fx(name) : null;
      if (!sheet || !sheet.def || !sheet.def.frames || !sheet.def.frames.length) return false;
      const seq = ++this.fxSeq, j = o.jitter || 0;
      const total = sheet.def.frames.reduce((a, f) => a + f[4], 0);
      this.sprFx.push(Object.assign({ ax: 0.5, ay: 0.5, flip: false },
        o, { sheet, t0: t + (o.delay || 0), total, scale: (sheet.def.scale || 1) * (o.scale || 1),
          dx: j ? (seq * 37) % (2 * j + 1) - j : 0, dy: j ? (seq * 53) % (2 * j + 1) - j : 0 }));
      if (this.sprFx.length > 24) this.sprFx.shift();
      return true;
    }

    drawSpriteFx(t) {
      this.sprFx = this.sprFx.filter(s => t - s.t0 < s.total);
      for (const s of this.sprFx) {
        const age = t - s.t0;
        if (age < 0) continue;
        const fr = s.sheet.def.frames;
        let k = 0, acc = fr[0][4];
        while (k < fr.length - 1 && age >= acc) acc += fr[++k][4];
        let x = s.x, y = s.y;
        if (s.at != null) {
          const g = this.enemyFx[s.at] && this.enemyFx[s.at].geo;
          if (g && g.w != null) { x = g.cx - g.w / 2 + s.ax * g.w; y = g.top + s.ay * g.h; }
          else { x = W / 2; y = H * 0.45; }
        }
        this.blitFx(s.sheet, fr[k], x + s.dx, y + s.dy, s.scale, s.flip);
      }
    }

    // 시트의 프레임 하나를 pivot이 (x, y)에 오게 scale배로 찍는다 (가까운 점, 알파 섞기)
    blitFx(sheet, f, x, y, scale, flip) {
      const [sx, sy, fw, fh] = f, piv = sheet.def.pivot || [fw / 2, fh / 2];
      const px = this.px, data = sheet.data, sw = sheet.w;
      const left = x - (flip ? fw - piv[0] : piv[0]) * scale, top = y - piv[1] * scale;
      const xa = Math.max(0, Math.floor(left)), xb = Math.min(W - 1, Math.ceil(left + fw * scale));
      const ya = Math.max(0, Math.floor(top)), yb = Math.min(H - 1, Math.ceil(top + fh * scale));
      for (let yy = ya; yy <= yb; yy++) {
        const ty = Math.floor((yy + 0.5 - top) / scale);
        if (ty < 0 || ty >= fh) continue;
        const row = (sy + ty) * sw + sx;
        for (let xx = xa; xx <= xb; xx++) {
          let tx = Math.floor((xx + 0.5 - left) / scale);
          if (tx < 0 || tx >= fw) continue;
          if (flip) tx = fw - 1 - tx;
          const si = (row + tx) * 4, a = data[si + 3] / 255;
          if (a < 0.04) continue;
          const i = (yy * W + xx) * 4;
          px[i] += (data[si] - px[i]) * a; px[i + 1] += (data[si + 1] - px[i + 1]) * a; px[i + 2] += (data[si + 2] - px[i + 2]) * a;
        }
      }
    }

    // ---------------------------------------------------------------- 전투 연출
    // 스프라이트가 없으면 점 단위로 그린 연출(베인 섬광·충격선·불꽃·고리·할퀸 자국)로 대신한다
    drawBattleFx(t) {
      const ease = k => 1 - (1 - k) * (1 - k);
      // 적에게 맞힌 자국: 베기 — 대각선 섬광 두 줄, 타격 — 방사형 충격선과 퍼지는 고리, 사격 — 작은 폭발과 튀는 불꽃
      this.enemyFx.forEach(fx => {
        if (!fx || !fx.geo || fx.geo.w == null) return;
        const g = fx.geo, cx = g.cx, cy = g.top + g.h * 0.42, R = Math.max(18, Math.min(g.w, g.h) * 0.42);
        if (fx.hitAt != null) {
          const age = t - fx.hitAt, info = fx.hitInfo || {};
          // 급소·약점: 한순간 화면 전체가 하얗게 (스프라이트가 있어도)
          if (fx.hitSprite && (info.tag === 'weak' || info.crit) && age < 60) this.tintAll([255, 255, 240], 0.35 * (1 - age / 60));
          if (age < 420 && !fx.hitSprite) {
            const draw = Math.min(1, age / 110), fade = age < 140 ? 1 : 1 - (age - 140) / 280;
            const hot = info.tag === 'weak' || info.crit;
            const core = [255, 252, 240], glow = hot ? [255, 160, 50] : [200, 220, 255];
            const big = hot ? 1.35 : 1;
            if (info.type === 'slash') {
              for (const [ox, oy] of [[0, 0], [8, -10]]) {
                const x0 = cx - R * 0.9 * big + ox, y0 = cy - R * 0.8 * big + oy, x1 = cx + R * 0.9 * big + ox, y1 = cy + R * 0.8 * big + oy;
                const xe = x0 + (x1 - x0) * ease(draw), ye = y0 + (y1 - y0) * ease(draw);
                this.stroke(x0, y0, xe, ye, 7 * big, glow, 0.35 * fade);
                this.stroke(x0, y0, xe, ye, 2.6 * big, core, 0.95 * fade);
              }
            } else if (info.type === 'shot' || info.mode === 'gun') {
              const r = 4 + ease(draw) * 7 * big;
              this.disc(cx, cy, r, glow, 0.55 * fade);
              this.disc(cx, cy, r * 0.5, core, 0.95 * fade);
              for (let k = 0; k < 9; k++) {
                const a = k * 0.7 + (fx.hitAt % 7), d0 = 6 + age * 0.05, d1 = d0 + 6 + age * 0.06;
                this.stroke(cx + Math.cos(a) * d0, cy + Math.sin(a) * d0, cx + Math.cos(a) * d1, cy + Math.sin(a) * d1, 1.6, [255, 220, 140], 0.9 * fade);
              }
            } else {
              const r0 = 5 + age * 0.04, r1 = r0 + 10 * big + age * 0.05;
              for (let k = 0; k < 12; k++) {
                const a = k * Math.PI / 6 + 0.2;
                this.stroke(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, 2.4 * big, core, 0.9 * fade);
              }
              this.ring(cx, cy, 6 + ease(Math.min(1, age / 260)) * R * 0.9 * big, 2, glow, 0.7 * fade);
            }
            // 급소·약점: 한순간 화면 전체가 하얗게
            if (hot && age < 60) this.tintAll([255, 255, 240], 0.35 * (1 - age / 60));
          }
        }
        if (fx.absorbAt != null && !fx.absorbSprite) {
          const age = t - fx.absorbAt;
          if (age < 500) this.ring(cx, cy, R * 1.2 * (1 - age / 500) + 4, 3, [190, 130, 255], 0.8 * (1 - age / 500));
        }
      });
      this.drawSpriteFx(t);
      // 내가 맞았을 때: 할퀸 자국(스프라이트가 없을 때) + 붉은 테두리
      this.screenFx = this.screenFx.filter(f => t - f.t0 < 520);
      for (const f of this.screenFx) {
        if (f.kind !== 'claw' && f.kind !== 'bleed') continue;
        const age = t - f.t0, sp = f.info.special;
        const draw = ease(Math.min(1, age / 130)), fade = age < 160 ? 1 : 1 - (age - 160) / 360;
        const n = f.sprite || f.kind === 'bleed' ? 0 : sp ? 4 : 3, wdt = sp ? 6 : 4.2;
        for (let k = 0; k < n; k++) {
          const off = (k - (n - 1) / 2) * 26;
          const x0 = W * 0.72 + off, y0 = H * 0.14, x1 = W * 0.3 + off, y1 = H * 0.86;
          const xe = x0 + (x1 - x0) * draw, ye = y0 + (y1 - y0) * draw;
          this.stroke(x0, y0, xe, ye, wdt * 2.2, [90, 0, 0], 0.5 * fade);
          this.stroke(x0, y0, xe, ye, wdt, [235, 50, 36], 0.95 * fade);
        }
        this.vignette([200, 20, 16], (sp ? 0.6 : 0.42) * fade);
      }
    }

    // 점 버퍼에 굵은 선 (둥근 붓을 선을 따라 찍는다)
    stroke(x0, y0, x1, y1, w, c, a) {
      if (a <= 0) return;
      const len = Math.hypot(x1 - x0, y1 - y0), steps = Math.max(1, Math.ceil(len / 1.2));
      for (let i = 0; i <= steps; i++) this.disc(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps, w / 2, c, a, true);
    }
    // 원을 칠한다. soft면 가장자리를 흐리게. 같은 점을 여러 번 칠해도 너무 진해지지 않게 덮어쓰기 쪽으로 섞는다
    disc(cx, cy, r, c, a, soft) {
      const px = this.px;
      const xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(W - 1, Math.ceil(cx + r));
      const ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(H - 1, Math.ceil(cy + r));
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / Math.max(0.5, r);
        if (d > 1) continue;
        const k = a * (soft ? Math.min(1, (1 - d) * 2.2) : 1);
        const i = (y * W + x) * 4;
        px[i] += (c[0] - px[i]) * k; px[i + 1] += (c[1] - px[i + 1]) * k; px[i + 2] += (c[2] - px[i + 2]) * k;
      }
    }
    ring(cx, cy, r, w, c, a) {
      const n = Math.max(12, Math.ceil(r * 1.2));
      for (let i = 0; i < n; i++) this.disc(cx + Math.cos(i / n * 2 * Math.PI) * r, cy + Math.sin(i / n * 2 * Math.PI) * r, w / 2, c, a, true);
    }
    tintAll(c, a) {
      const px = this.px;
      for (let i = 0; i < px.length; i += 4) { px[i] += (c[0] - px[i]) * a; px[i + 1] += (c[1] - px[i + 1]) * a; px[i + 2] += (c[2] - px[i + 2]) * a; }
    }
    // 화면 가장자리를 물들인다 (가운데로 갈수록 옅게)
    vignette(c, a) {
      if (a <= 0) return;
      const px = this.px, band = 46;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const d = Math.min(x, y, W - 1 - x, H - 1 - y);
        if (d >= band) { x = Math.max(x, W - band - 1); continue; }
        const k = a * Math.pow(1 - d / band, 1.6);
        const i = (y * W + x) * 4;
        px[i] += (c[0] - px[i]) * k; px[i + 1] += (c[1] - px[i + 1]) * k; px[i + 2] += (c[2] - px[i + 2]) * k;
      }
    }

    // 마지막 한 번: 디더링 또는 화면 필터 (설정 › 화면 필터, 시험 중)
    postProcess() {
      if (this.filter && this.filter !== 'none') this.applyFilter(this.filter);
      else if (this.dither) this.applyDither();
    }

    // 층 조명의 잉크 색(어두운 쪽)과 종이 색(밝은 쪽) 사이로 밝기를 옮긴다.
    //   duo: 두 색만 (1비트 판화)   ink5: 5단계   sepia: 원래 색을 30% 남기고 잉크·종이 쪽으로
    applyFilter(mode) {
      const px = this.px;
      const ink = HE.hexToRgb(this.L.inkColor || '#1c2420'), paper = HE.hexToRgb(this.L.paperColor || '#e2dac4');
      const lo = 8, hi = 228;
      const L = mode === 'ink5' ? 5 : 10;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const b = BAYER[(y & 3) * 4 + (x & 3)];
          const i = (y * W + x) * 4;
          const lum = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
          let t = Math.max(0, Math.min(1, (lum - lo) / (hi - lo)));
          if (mode === 'duo') t = t > b ? 1 : 0;
          else if (mode === 'ink5') t = Math.min(L - 1, Math.floor(t * (L - 1) + b)) / (L - 1);
          let r = ink[0] + (paper[0] - ink[0]) * t, g = ink[1] + (paper[1] - ink[1]) * t, bl = ink[2] + (paper[2] - ink[2]) * t;
          if (mode === 'sepia') {
            r = r * 0.7 + px[i] * 0.3; g = g * 0.7 + px[i + 1] * 0.3; bl = bl * 0.7 + px[i + 2] * 0.3;
            r = Math.floor(r / 255 * (L - 1) + b) * 255 / (L - 1); g = Math.floor(g / 255 * (L - 1) + b) * 255 / (L - 1); bl = Math.floor(bl / 255 * (L - 1) + b) * 255 / (L - 1);
          }
          px[i] = r; px[i + 1] = g; px[i + 2] = bl;
        }
      }
    }

    applyDither() {
      const px = this.px;
      const L = 10;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const b = BAYER[(y & 3) * 4 + (x & 3)];
          const i = (y * W + x) * 4;
          px[i] = Math.floor(px[i] / 255 * (L - 1) + b) * 255 / (L - 1);
          px[i + 1] = Math.floor(px[i + 1] / 255 * (L - 1) + b) * 255 / (L - 1);
          px[i + 2] = Math.floor(px[i + 2] / 255 * (L - 1) + b) * 255 / (L - 1);
        }
      }
    }
  }

  const LED_RED = [230, 40, 30];
  const LED_GREEN = [60, 230, 110];
  const WIRE = [150, 230, 170];
  const OUT = [0, 0, 0];

  // 깜빡임: 대부분은 미세한 떨림, 가끔 깊게 꺼졌다 켜진다
  // 벽 경계에서 광선이 맞은 위치의 가로 좌표 (보는 쪽에서 왼쪽→오른쪽)
  function uAt(xs, t, px, py, rx, ry) {
    if (xs) { const hy = py + t * ry; const u = hy - Math.floor(hy); return rx < 0 ? 1 - u : u; }
    const hx = px + t * rx; const u = hx - Math.floor(hx); return ry > 0 ? 1 - u : u;
  }

  function flickerNoise(t) {
    const slot = Math.floor(t / 90);
    const h = HE.hash3(slot, 7, 13) / 4294967296;
    const j = HE.hash3(slot, 3, 1) / 4294967296;
    return Math.min(1, (h < 0.1 ? 0.6 + h * 4 : 0) + j * 0.25);
  }

  function faceColor(m, u, v, open) {
    const s = m.side;
    const edge = u < 0.04 || u > 0.96 || v < 0.03;
    if (edge && m.face !== 'rail' && m.face !== 'step') return dim(s, 0.7);
    switch (m.face) {
      case 'step':
        return v < 0.14 ? [196, 168, 66] : s;
      case 'rail': {
        // 위 손잡이와 기둥만 보이고 사이는 비어 있다
        if (v < 0.1) return s;
        return (u * 6) % 1 < 0.14 ? dim(s, 0.9) : null;
      }
      case 'drawers': {
        const row = Math.floor(v * 3);
        const inRow = v * 3 - row;
        if (open && row === 0 && u > 0.1 && u < 0.9 && inRow > 0.15 && inRow < 0.9) return OUT;
        if (inRow < 0.06) return dim(s, 0.55);
        if (u > 0.42 && u < 0.58 && inRow > 0.4 && inRow < 0.5) return [210, 210, 200];
        return s;
      }
      case 'dial':
        if (open && u > 0.1 && u < 0.9 && v > 0.1 && v < 0.9) return OUT;
        if (Math.hypot(u - 0.5, v - 0.45) < 0.13) return [190, 186, 160];
        if (Math.hypot(u - 0.5, v - 0.45) < 0.17) return dim(s, 0.5);
        return s;
      case 'screen':
        if (u > 0.14 && u < 0.86 && v > 0.12 && v < 0.55) return v % 0.08 < 0.03 ? [70, 120, 110] : [110, 170, 150];
        return s;
      case 'glow':
        if (u > 0.12 && u < 0.88 && v > 0.08 && v < 0.6) return (Math.floor(u * 5) + Math.floor(v * 6)) % 2 ? [240, 220, 160] : [200, 170, 110];
        if (v > 0.7 && v < 0.82 && u > 0.2 && u < 0.8) return OUT;
        return s;
      case 'slits':
        if (open && u > 0.08 && u < 0.92 && v > 0.05) return OUT;
        if (v < 0.28 && u > 0.2 && u < 0.8 && Math.floor(v * 40) % 2 === 0) return dim(s, 0.4);
        if (u > 0.49 && u < 0.51) return dim(s, 0.6);
        return s;
      case 'shelves': {
        const row = (v * 4) % 1;
        if (row < 0.08) return dim(s, 0.55);
        if (!open && row > 0.35 && ((u * 7) | 0) % 3 !== 2) return ((u * 7) | 0) % 2 ? [190, 180, 150] : [170, 60, 50];
        return dim(s, 0.75);
      }
      case 'panel':
        if (v < 0.5 && u > 0.12 && u < 0.88) {
          const g = ((u * 6) | 0) + ((v * 8) | 0);
          if (Math.hypot(((u * 6) % 1) - 0.5, ((v * 8) % 1) - 0.5) < 0.25) return g % 3 === 0 ? [220, 60, 40] : g % 3 === 1 ? [80, 200, 90] : [220, 200, 120];
        }
        if (u > 0.7 && u < 0.78 && v > 0.55 && v < 0.85) return [40, 40, 40];
        return s;
      case 'cross':
        if ((Math.abs(u - 0.5) < 0.08 && v > 0.25 && v < 0.65) || (Math.abs(v - 0.45) < 0.07 && u > 0.3 && u < 0.7)) return open ? [90, 30, 30] : [200, 30, 30];
        return s;
      case 'paper':
        return (v * 12) % 1 < 0.15 ? dim(s, 0.8) : s;
      case 'frame':
        if (v > 0.55) return u < 0.12 || u > 0.88 ? dim(s, 0.6) : OUT;
        return v < 0.3 ? [196, 200, 192] : s;
      case 'firebox': {
        // 붉은 함, 유리문 너머 감긴 호스와 도끼 (열면 도끼 자리가 빈다)
        if (u < 0.08 || u > 0.92 || v < 0.06 || v > 0.94) return dim(s, 0.6);
        if (v > 0.8) return v < 0.84 ? dim(s, 0.5) : s;   // 아래 칸
        const gu = (u - 0.08) / 0.84, gv = (v - 0.06) / 0.74;
        const hose = Math.hypot(gu - 0.34, gv - 0.5);
        if (hose > 0.12 && hose < 0.27 && ((hose * 40) | 0) % 2 === 0) return [196, 60, 44];
        if (!open && gu > 0.66 && gu < 0.72 && gv > 0.16 && gv < 0.9) return [120, 92, 60];           // 도끼 자루
        if (!open && gu > 0.6 && gu < 0.86 && gv > 0.12 && gv < 0.32) return [196, 200, 204];        // 도끼날
        if (((gu + gv) * 7) % 1 < 0.05) return [210, 220, 224];                                       // 유리 반사
        return open ? [52, 30, 28] : [90, 70, 70];
      }
      case 'mirror':
        if (u > 0.08 && u < 0.92 && v > 0.06 && v < 0.8) return ((u + v) * 9) % 1 < 0.08 ? [220, 230, 235] : [120, 132, 140];
        return [90, 80, 60];
      default:
        return s;
    }
  }

  // 앞면이 아닌 면: 무늬 없는 판 (뒷판 이음새만)
  function backColor(m, u, v) {
    const s = m.side;
    if (m.face === 'rail') return faceColor(m, u, v, false);
    if (u < 0.04 || u > 0.96 || v < 0.03) return dim(s, 0.6);
    if (Math.abs(v - 0.5) < 0.012) return dim(s, 0.7);
    return dim(s, 0.82);
  }

  function topColor(m, u, v, open, facing) {
    const t = m.top;
    if (m.face === 'step') {
      // 디딤판 앞쪽 가장자리의 미끄럼 방지 띠
      const e = facing === 'N' ? v : facing === 'S' ? 1 - v : facing === 'W' ? u : 1 - u;
      return e < 0.12 ? [196, 168, 66] : t;
    }
    if (m.face === 'frame' && v < 0.22 && u > 0.12 && u < 0.88) return [228, 230, 222];  // 베개
    if (m.face === 'paper' && u > 0.3 && u < 0.7 && v > 0.3 && v < 0.6) return [230, 226, 210];
    if (open && (m.face === 'dial' || m.face === 'drawers') && u > 0.15 && u < 0.85 && v > 0.15 && v < 0.85) return dim(t, 0.6);
    return t;
  }

  function dim(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }

  HE.Renderer = Renderer;
})(typeof window !== 'undefined' ? window : globalThis);
