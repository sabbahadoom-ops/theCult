// 테스트 공용: 엔진 로드, 시나리오 읽기, 가짜 UI, 자동 진행 봇
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = ['core', 'map', 'rules', 'script', 'combat', 'game', 'wander', 'playtest'];

function loadEngine() {
  for (const f of SRC) require(path.join(ROOT, 'src', f + '.js'));
  return globalThis.HE;
}

function readScenario(dir = 'hospital-escape') {
  const base = path.join(ROOT, dir);
  const sc = JSON.parse(fs.readFileSync(path.join(base, 'data', 'scenario.json'), 'utf8'));
  const maps = {};
  for (const f of Object.values(sc.floors)) maps[f.map] = fs.readFileSync(path.join(base, f.map), 'utf8');
  return { sc, maps };
}

function loadWorld(dir) {
  const HE = loadEngine();
  const { sc, maps } = readScenario(dir);
  return HE.buildWorld(sc, maps);
}

// 테스트용 게임: 애니메이션 없이, 저장은 게임마다 따로. opts는 Game 설정에 더한다 (encMode, playtest, saveStore …)
function makeGame(world, seed = 1, opts = {}) {
  const HE = globalThis.HE, ui = new MockUI();
  const game = new HE.Game(world, ui, Object.assign({ animate: false, saveStore: HE.makeSaveStore('test-' + Math.random()) }, opts));
  game.newGame(seed);
  return { game, ui, st: game.state };
}

// 선택지는 want 목록(접두어 일치)에서 고르고, 없으면 취소 선택지(그만둔다)를 고른다.
class MockUI {
  constructor() {
    this.lines = [];
    this.want = [];
    this.endings = [];
    this.gameOvers = 0;
    this.battles = [];
    this.toasts = [];
  }
  async say(text) { this.lines.push(text); }
  async chart(kind, cur) { return this.profile || { name: '시험', sex: 'F', age: '29' }; }   // 환자 기록 차트 (chart 명령)
  cluePop(text) { (this.tips = this.tips || []).push(text); }
  async choose(prompt, options, o = {}) {
    this.lines.push(`? ${prompt}`);
    for (let w = 0; w < this.want.length; w++) {
      const i = options.findIndex(op => op.startsWith(this.want[w]));
      if (i >= 0) {
        this.want.splice(w, 1);
        this.lines.push(`> ${options[i]}`);
        return i;
      }
    }
    const i = o.cancel != null && o.cancel >= 0 ? o.cancel : 0;
    this.lines.push(`> ${options[i]}`);
    return i;
  }
  toast(text) { this.toasts.push(text); }
  async battleStart(b) { this.battles.push(b.enemies.map(e => e.id).join('+')); }
  async battleCommand(b) { return globalThis.HE.autoBattleCommand(b); }
  async battleLog(text) { this.lines.push(`  [전투] ${text}`); }
  async battleEnd() {}
  async ending(id) { this.endings.push(id); }
  async gameOver() { this.gameOvers++; return 'title'; }
}

class Bot {
  constructor(game, ui) {
    this.game = game;
    this.ui = ui;
    this.HE = globalThis.HE;
  }
  get st() { return this.game.state; }

  check() {
    if (this.ui.gameOvers) throw new Error(`게임 오버 (${this.st.floor} ${this.st.x},${this.st.y})\n` + this.ui.lines.slice(-25).join('\n'));
  }

  // 현재 규칙으로 (x,y)에서 d로 움직일 수 있는지 (잠긴 문이라도 열 수 있으면 통과로 본다)
  canStep(x, y, d) {
    const st = this.st;
    const sx = st.x, sy = st.y;
    st.x = x; st.y = y;
    const r = this.game.rules.checkMove(d);
    st.x = sx; st.y = sy;
    if (r.ok) return [r.nx, r.ny, 1];
    if (r.unlock) { const [dx, dy] = this.HE.DV[d]; return [x + dx, y + dy, 2]; }
    return null;
  }

  isStepCell(x, y) {
    const e = this.game.rules.eventAt(this.st.floor, x, y);
    return !!(e && e.ev.trigger === 'step');
  }

  plan(goalFn) {
    const st = this.st;
    const key = (x, y) => `${x},${y}`;
    const dist = new Map([[key(st.x, st.y), 0]]);
    const prev = new Map();
    const open = [[0, st.x, st.y]];
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [c, x, y] = open.shift();
      if (c > dist.get(key(x, y))) continue;
      if (goalFn(x, y)) {
        const path = [];
        let k = key(x, y);
        while (prev.has(k)) { const [pk, d] = prev.get(k); path.unshift(d); k = pk; }
        return path;
      }
      for (const d of this.HE.DIRS) {
        const n = this.canStep(x, y, d);
        if (!n) continue;
        const [nx, ny, cost] = n;
        // 떠도는 실루엣이 있는 칸은 돌아갈 길이 있으면 피한다 (사람도 보이면 피하니까). avoidWanderers=false면 무시
        const wander = this.avoidWanderers !== false && this.HE.Wander && this.HE.Wander.at(this.game, nx, ny) ? 40 : 0;
        const nc = c + cost + wander + (this.isStepCell(nx, ny) && !goalFn(nx, ny) ? 60 : 0);
        if (nc < (dist.has(key(nx, ny)) ? dist.get(key(nx, ny)) : Infinity)) {
          dist.set(key(nx, ny), nc);
          prev.set(key(nx, ny), [key(x, y), d]);
          open.push([nc, nx, ny]);
        }
      }
    }
    return null;
  }

  async face(d) {
    while (this.st.dir !== d) {
      await this.game.perform(this.HE.turnDir(this.st.dir, 1) === d ? 'right' : 'left');
    }
  }

  async walk(goalFn, label) {
    const startFloor = this.st.floor;
    for (let guard = 0; guard < 400; guard++) {
      this.check();
      if (this.st.floor !== startFloor) return;
      if (goalFn(this.st.x, this.st.y)) return;
      const path = this.plan(goalFn);
      if (!path) throw new Error(`길 없음: ${label} (${this.st.floor} ${this.st.x},${this.st.y})`);
      await this.face(path[0]);
      await this.game.perform('fwd');
    }
    throw new Error(`도착 실패: ${label}`);
  }

  async goto(x, y, ...wants) {
    this.ui.want.push(...wants);
    await this.walk((cx, cy) => cx === x && cy === y, `goto ${x},${y}`);
    this.check();
  }

  async examineAt(x, y, ...wants) {
    // 조사할 수 있는 자리 (앞면이 정해진 오브젝트는 앞쪽에서만)
    const spots = this.game.rules.examineSpots(this.st.floor, x, y);
    await this.walk((cx, cy) => spots.some(s => s[0] === cx && s[1] === cy), `examine ${x},${y}`);
    const s = spots.find(p => p[0] === this.st.x && p[1] === this.st.y);
    await this.face(s[2]);
    this.ui.want.push(...wants);
    await this.game.perform('examine');
    this.check();
  }
}

module.exports = { ROOT, loadEngine, readScenario, loadWorld, makeGame, MockUI, Bot };
