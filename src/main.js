import { bakeBank } from './bake.js';
import { parseMap, tryMove } from './map.js';
import { compose } from './compose.js';
import { LEVEL_1 } from './level.js';
import { paletteFor, gradientFor } from './palette.js';
import { SCREEN_W, SCREEN_H, buildFrame, drawScreen, present, drawOverlay, stamp } from './render.js';
import { drawMinimap } from './minimap.js';

const SCALE = 3;
const FACING = ['N', 'E', 'S', 'W'];
const KIND = { left: '좌측면', right: '우측면', front: '정면' };

const bank = bakeBank();
const map = parseMap(LEVEL_1);
const player = { x: map.start.x, y: map.start.y, facing: 0 };
const state = { grid: false, gradient: true, cull: true, step: false, stepIndex: 0, manualMood: false, moodT: 0 };

const screen = document.getElementById('screen');
screen.width = SCREEN_W;
screen.height = SCREEN_H;
const sctx = screen.getContext('2d');
const img = sctx.createImageData(SCREEN_W, SCREEN_H);
const overlay = document.getElementById('overlay');
overlay.width = SCREEN_W * SCALE;
overlay.height = SCREEN_H * SCALE;
const octx = overlay.getContext('2d');
const mini = document.getElementById('minimap').getContext('2d');
const $ = (id) => document.getElementById(id);

const frame = buildFrame();
const fb = new Uint8Array(SCREEN_W * SCREEN_H);
const pal = new Uint8Array(256 * 3);
let result = null;
let lastTm = null;
let changed = 0;
let dirty = true;

function recompose() {
  result = compose(bank, map, player.x, player.y, player.facing, { cull: state.cull, trace: true });
  if (lastTm) {
    changed = 0;
    for (let i = 0; i < lastTm.length; i++) if (lastTm[i] !== result.tm[i]) changed++;
  }
  lastTm = result.tm;
  state.stepIndex = state.step ? 0 : result.steps.length - 1;
  dirty = true;
}

const moodTarget = () => ((map.cell(player.x, player.y) === 'R') !== state.manualMood ? 1 : 0);

function slotLabel(i) {
  const s = bank.slots[i];
  return `#${i} ${KIND[s.kind]} dx${s.dx >= 0 ? '+' : ''}${s.dx} dy${s.dy} · 열 ${s.c0}–${s.c1}${s.flip ? ' · 반전' : ''}${s.mirror ? ' · 절반+거울' : ''}`;
}

function render() {
  const steps = result.steps;
  const idx = state.step ? state.stepIndex : steps.length - 1;
  const cur = steps[idx];

  const work = frame.slice();
  stamp(work, FACING[player.facing], 18, 5);
  stamp(work, `${player.x},${player.y}`, 224, 5);
  drawScreen(fb, work, bank, cur.tm);
  paletteFor(state.moodT, pal);
  present(fb, pal, gradientFor(state.moodT, state.gradient), img);
  sctx.putImageData(img, 0, 0);

  const highlight = state.step && cur.slot >= 0 ? [[bank.slots[cur.slot].c0, bank.slots[cur.slot].c1]] : null;
  drawOverlay(octx, SCALE, cur.tm, { grid: state.grid, highlight });
  const shown = state.step ? { ...result, drawn: result.drawn.slice(0, idx) } : result;
  drawMinimap(mini, map, player, bank, shown);

  $('pos').textContent = `(${player.x}, ${player.y}) ${FACING[player.facing]} · ${map.cell(player.x, player.y) === 'R' ? '예배당' : '복도'}`;
  $('view').textContent = `그림 ${result.drawn.length} · 가려서 생략 ${result.culled.length} · 직전 대비 바뀐 칸 ${changed} / 448`;
  $('step').textContent = state.step
    ? `단계 ${idx} / ${steps.length - 1} — ${cur.slot < 0 ? '배경(천장·어둠 띠·바닥, 절반+거울)' : slotLabel(cur.slot)}`
    : '꺼짐 (O 키로 켜기)';
  for (const [id, on] of [['bGrid', state.grid], ['bGrad', state.gradient], ['bCull', state.cull], ['bStep', state.step], ['bMood', state.manualMood]]) {
    $(id).classList.toggle('on', on);
  }
  dirty = false;
}

function act(key) {
  const f = player.facing;
  let moved = false;
  switch (key) {
    case 'forward': moved = tryMove(map, player, f); break;
    case 'back': moved = tryMove(map, player, (f + 2) % 4); break;
    case 'strafeL': moved = tryMove(map, player, (f + 3) % 4); break;
    case 'strafeR': moved = tryMove(map, player, (f + 1) % 4); break;
    case 'turnL': player.facing = (f + 3) % 4; moved = true; break;
    case 'turnR': player.facing = (f + 1) % 4; moved = true; break;
    case 'grid': state.grid = !state.grid; break;
    case 'gradient': state.gradient = !state.gradient; break;
    case 'cull': state.cull = !state.cull; recompose(); break;
    case 'mood': state.manualMood = !state.manualMood; break;
    case 'step':
      state.step = !state.step;
      state.stepIndex = state.step ? 0 : result.steps.length - 1;
      break;
    case 'next': if (state.step) state.stepIndex = Math.min(result.steps.length - 1, state.stepIndex + 1); break;
    case 'prev': if (state.step) state.stepIndex = Math.max(0, state.stepIndex - 1); break;
    default: return;
  }
  if (moved) recompose();
  dirty = true;
}

const KEYS = {
  ArrowUp: 'forward', KeyW: 'forward', ArrowDown: 'back', KeyS: 'back',
  ArrowLeft: 'turnL', KeyA: 'turnL', ArrowRight: 'turnR', KeyD: 'turnR',
  KeyQ: 'strafeL', KeyE: 'strafeR', KeyG: 'grid', KeyH: 'gradient', KeyC: 'cull',
  KeyM: 'mood', KeyO: 'step', KeyN: 'next', Space: 'next', KeyB: 'prev',
};
window.addEventListener('keydown', (e) => {
  const a = KEYS[e.code];
  if (!a) return;
  e.preventDefault();
  act(a);
});
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));

const st = bank.stats;
$('bake').innerHTML =
  `베이킹 ${st.ms.toFixed(0)}ms · 슬롯 ${bank.slots.length}개 (반전으로 빌린 것 ${st.flippedSlots}, 절반+거울 ${st.mirroredSlots})<br>` +
  `조각 ${st.pieces}개 · 조각 전체 ${st.cells}칸 → 고유 타일 ${st.tiles}개 (중복 제거 ${st.dupHits}, 반전 재사용 ${st.flipHits})`;

recompose();
function tick() {
  const target = moodTarget();
  if (state.moodT !== target) {
    state.moodT = target > state.moodT ? Math.min(1, state.moodT + 1 / 40) : Math.max(0, state.moodT - 1 / 40);
    dirty = true;
  }
  if (dirty) render();
  requestAnimationFrame(tick);
}
tick();
