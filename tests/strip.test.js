// 조립식 화면(SFC): 슬롯 표로 채운 세로줄 배열이 광선 추적과 같은지
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadWorld, MockUI } = require('./helpers');

const world = loadWorld();
const HE = globalThis.HE;
for (const f of ['textures', 'strip', 'render']) require(path.join(__dirname, '..', 'src', f + '.js'));
const C = HE.CONFIG;
const W = C.WIDTH;
// 슬롯 표가 다루는 가장 먼 벽 (그 너머는 안개 거리 밖이라 안개색과 같다)
const REACH = HE.StripView.DEPTH - 0.5 + C.CAMERA_OFFSET;

function fakeCanvas() {
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData() {}, fillRect() {}, fillText() {},
  };
  return { width: 0, height: 0, getContext: () => ctx };
}

function setup() {
  const ui = new MockUI();
  const game = new HE.Game(world, ui, { animate: false, saveStore: HE.makeSaveStore('strip-' + Math.random()) });
  game.newGame(1);
  const r = new HE.Renderer(fakeCanvas(), game);
  return { game, r };
}

function ready(game, r, fid) {
  game.state.floor = fid;
  const fl = game.rules.floor;
  r.prepareFloor(fl);
  r.fl = fl;
  r.now = 0;
  for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) r.darkGrid[y * fl.w + x] = game.rules.isDark(fl.id, x, y) ? 1 : 0;
  return fl;
}

const FIELDS = ['zbuf', 'top', 'bot', 'hitTex', 'hitU', 'hitShade', 'hitDark', 'hitFace', 'hitLed', 'hitOut', 'hitAng', 'hitCell', 'hitWell'];
const snap = r => Object.fromEntries(FIELDS.map(k => [k, Array.from(r[k])]));

function eachPose(game, fl, fn) {
  for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
    if (fl.isSolid(x, y)) continue;
    for (const dir of HE.DIRS) {
      game.state.x = x; game.state.y = y; game.state.dir = dir;
      fn(x, y, dir);
    }
  }
}

test('슬롯 표: 오른쪽 슬롯(왼쪽 짝의 거울)과 가운데 정면(절반의 거울)이 직접 구한 깊이와 같다', () => {
  const { slots } = HE.StripView.build();
  let mirrored = 0;
  for (const s of slots) {
    if (!s.mirrored && !(s.kind === 'front' && s.dx === 0)) continue;
    mirrored++;
    for (let sx = 0; sx < W; sx++) {
      const direct = HE.StripView.hitDepth(s.kind, s.dx, s.dy, sx);
      const t = s.t[sx];
      if (Number.isNaN(direct)) assert.ok(Number.isNaN(t), `${s.kind} ${s.dx},${s.dy} 세로줄 ${sx}`);
      else assert.ok(Math.abs(t - direct) < 1e-5, `${s.kind} ${s.dx},${s.dy} 세로줄 ${sx}: ${t} ≠ ${direct}`);
    }
  }
  assert.ok(mirrored > 10);
});

test('조립식이 채운 세로줄 배열이 광선 추적(castAll)과 같다 — 모든 층, 모든 칸, 네 방향', () => {
  const { game, r } = setup();
  let poses = 0, cols = 0, culled = 0;
  for (const fid of world.floorOrder) {
    const fl = ready(game, r, fid);
    eachPose(game, fl, (x, y, dir) => {
      const cam = r.restCamera();
      r.cam = cam;
      r.castAll(fl, cam);
      const A = snap(r);
      r.composeStrip(fl, cam);
      const B = snap(r);
      culled += r.stripStats.culled;
      poses++;
      for (let sx = 0; sx < W; sx++) {
        if (A.zbuf[sx] >= REACH - 1e-6) continue;
        cols++;
        const at = `${fid} (${x},${y}) ${dir} 세로줄 ${sx}`;
        for (const k of FIELDS) {
          const a = A[k][sx], b = B[k][sx];
          if (typeof a === 'number' && typeof b === 'number') assert.ok(Math.abs(a - b) < 1e-6, `${at} ${k}: ${a} ≠ ${b}`);
          else assert.equal(b, a, `${at} ${k}`);
        }
      }
    });
  }
  assert.ok(poses > 1000, `확인한 자세 ${poses}`);
  assert.ok(cols > poses * 200, `확인한 세로줄 ${cols}`);
  assert.ok(culled > 0, '가림 표가 건너뛴 슬롯이 있어야 한다');
});

test('가림 표로 건너뛰어도 결과가 같다', () => {
  const { game, r } = setup();
  for (const fid of world.floorOrder) {
    const fl = ready(game, r, fid);
    eachPose(game, fl, (x, y, dir) => {
      const cam = r.restCamera();
      r.stripCull = true;
      r.composeStrip(fl, cam);
      const A = snap(r);
      r.stripCull = false;
      r.composeStrip(fl, cam);
      const B = snap(r);
      assert.deepEqual(B, A, `${fid} (${x},${y}) ${dir}`);
    });
  }
});

// 회귀: 슬롯 표보다 먼 복도(4F (2,2) 동쪽 등)에서 지평선 두 줄이 비어 이전 프레임 픽셀이 남던 문제
test('조립식은 모든 층·칸·방향에서 화면의 모든 픽셀을 새로 칠한다 (이전 프레임이 남지 않는다)', () => {
  const { game, r } = setup();
  r.mode = 'strip';
  // 지금 맵에서는 기본 깊이(10줄) 너머가 거의 없으므로 얕은 표(3줄)로 '슬롯 너머 세로줄'을 일부러 만든다
  r.stripTable = HE.StripView.build(3);
  let poses = 0, voidCols = 0;
  for (const fid of world.floorOrder) {
    game.state.floor = fid;
    const fl = game.rules.floor;
    eachPose(game, fl, (x, y, dir) => {
      for (const bands of [true, false]) {
        r.stripBands = bands;
        const px = r.px;
        for (let i = 0; i < px.length; i += 4) { px[i] = 255; px[i + 1] = 0; px[i + 2] = 255; px[i + 3] = 0; }
        r.frame(1000);
        for (let sx = 0; sx < W; sx++) if (!r.hitTex[sx]) voidCols++;
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 3] !== 255) assert.fail(`${fid} (${x},${y}) ${dir} 띠 ${bands}: 픽셀 (${(i / 4) % W}, ${Math.floor(i / 4 / W)})이 칠해지지 않았다`);
        }
      }
      poses++;
    });
  }
  assert.ok(poses > 1000);
  assert.ok(voidCols > 1000, `슬롯 너머 세로줄 ${voidCols}`);
});

test('조립식 한 프레임: 띠 바닥·천장과 특수 바닥, 벽, 물건까지 그려지고 화면이 채워진다', () => {
  const { game, r } = setup();
  r.mode = 'strip';
  r.frame(1000);
  const px = r.px;
  let filled = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] === 255) filled++;
  assert.equal(filled, W * C.HEIGHT, '모든 픽셀이 칠해진다');
  assert.ok(r.stripStats.drawn > 0);
});
