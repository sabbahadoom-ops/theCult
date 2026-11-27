// 게임 진행 컨트롤러. 격자 논리(state)와 카메라 보간(pose)을 분리해서 관리한다.
// 렌더러·오디오가 없어도 동작하므로 테스트에서는 가짜 UI를 붙여 처음부터 엔딩까지 돌린다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const C = HE.CONFIG;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  HE.makeSaveStore = function (key) {
    let mem = null;
    return {
      read() {
        try { const s = root.localStorage && root.localStorage.getItem(key); if (s) return JSON.parse(s); } catch (e) { /* 저장소 막힘 */ }
        return mem;
      },
      write(obj) {
        mem = obj;
        try { root.localStorage && root.localStorage.setItem(key, JSON.stringify(obj)); } catch (e) { /* 메모리에만 */ }
      },
      exists() { return !!this.read(); },
      clear() {
        mem = null;
        try { root.localStorage && root.localStorage.removeItem(key); } catch (e) { /* 무시 */ }
      },
    };
  };

  class Game {
    constructor(world, ui, opts = {}) {
      this.world = world;
      this.ui = ui;
      this.opts = opts;
      this.audio = opts.audio || null;
      this.animate = opts.animate !== false;
      this.saveStore = opts.saveStore || HE.makeSaveStore('he-save-v1');
      this.state = null;
      this.rules = null;
      this.rng = null;
      this.pose = { cx: 0.5, cy: 0.5, a: 0 };
      this.anim = null;
      this.busy = false;
      this.queued = null;
      this.inBattle = null;
    }

    // ---------------------------------------------------------------- 상태
    newGame(seed) { this.setState(HE.newState(this.world, seed)); }

    setState(st) {
      this.state = st;
      this.rules = new HE.Rules(this.world, st);
      this.rng = HE.makeRng(st.rng);
      this.queued = null;
      this.snapCamera();
      this.onFloorChange(true);
      this.notify();
    }

    serialize() {
      this.state.rng = this.rng.getState();
      return JSON.parse(JSON.stringify(this.state));
    }

    loadSaved() {
      const data = this.saveStore.read();
      if (!data || data.v !== 1 || !this.world.floors[data.floor]) return false;
      this.setState(data);
      return true;
    }

    notify() { this.ui.update && this.ui.update(this); }
    sfx(name) { this.audio && this.audio.play(name); }
    toast(text, kind) { this.ui.toast && this.ui.toast(text, kind); }

    onFloorChange(initial) {
      const st = this.state;
      this.audio && this.audio.setFloor(st.floor, this.rules.isDark(st.floor, st.x, st.y));
      this.ui.onFloorChange && this.ui.onFloorChange(this, initial);
    }

    // ---------------------------------------------------------------- 카메라
    poseFor(x, y, dir) { return { cx: x + 0.5, cy: y + 0.5, a: HE.dirIndex(dir) * Math.PI / 2 }; }

    snapCamera() {
      const st = this.state;
      this.anim = null;
      this.pose = this.poseFor(st.x, st.y, st.dir);
    }

    get camera() {
      const p = this.pose;
      const fx = Math.sin(p.a), fy = -Math.cos(p.a);
      return {
        x: p.cx - fx * C.CAMERA_OFFSET, y: p.cy - fy * C.CAMERA_OFFSET,
        a: p.a, fx, fy, rx: -fy, ry: fx,
      };
    }

    animateTo(target, ms, bump) {
      if (!this.animate || ms <= 0) {
        if (!bump) this.pose = target;
        return Promise.resolve();
      }
      const from = Object.assign({}, this.pose);
      let da = target.a - from.a;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const to = { cx: target.cx, cy: target.cy, a: from.a + da };
      const final = bump ? from : target;
      return new Promise(res => { this.anim = { from, to, final, t0: now(), ms, res, bump: !!bump }; });
    }

    update(t) {
      const an = this.anim;
      if (!an) return;
      const p = (t - an.t0) / an.ms;
      if (p >= 1) { this.finishAnim(); return; }
      const k = an.bump ? (p < 0.5 ? p * 2 : (1 - p) * 2) * 0.5 : p * p * (3 - 2 * p);
      this.pose = {
        cx: HE.lerp(an.from.cx, an.to.cx, k),
        cy: HE.lerp(an.from.cy, an.to.cy, k),
        a: HE.lerp(an.from.a, an.to.a, k),
      };
    }

    finishAnim() {
      const an = this.anim;
      if (!an) return;
      this.anim = null;
      this.pose = an.final;
      an.res();
    }

    // ---------------------------------------------------------------- 입력
    input(action, repeat) {
      if (!this.state || this.state.ended) return;
      if (this.busy) {
        // 애니메이션 도중의 새 입력: 이전 애니메이션을 즉시 끝내고 다음 행동을 예약
        if (this.anim) {
          this.queued = action;
          if (!repeat && !this.anim.bump) this.finishAnim();
        }
        return;
      }
      this.perform(action);
    }

    async perform(action) {
      if (this.busy) return;
      this.busy = true;
      try {
        switch (action) {
          case 'fwd': await this.move(0); break;
          case 'back': await this.move(2); break;
          case 'strafeR': await this.move(1); break;
          case 'strafeL': await this.move(3); break;
          case 'left': await this.turn(-1); break;
          case 'right': await this.turn(1); break;
          case 'examine': await this.examine(); break;
          default: break;
        }
      } catch (e) {
        await this.handleError(e);
      } finally {
        this.busy = false;
        this.notify();
      }
      const q = this.queued;
      this.queued = null;
      if (q && this.state && !this.state.ended && !(this.ui.modalActive && this.ui.modalActive())) {
        await this.perform(q);
      }
    }

    async handleError(e) {
      if (e instanceof HE.GameOver) return this.gameOver();
      if (e instanceof HE.ScriptAbort) return;
      throw e;
    }

    // ---------------------------------------------------------------- 행동
    async turn(n) {
      const st = this.state;
      st.dir = HE.turnDir(st.dir, n);
      this.notify();
      await this.animateTo(this.poseFor(st.x, st.y, st.dir), C.TURN_MS);
    }

    async bump(d) {
      const [dx, dy] = HE.DV[d];
      const p = this.poseFor(this.state.x, this.state.y, this.state.dir);
      await this.animateTo({ cx: p.cx + dx * 0.16, cy: p.cy + dy * 0.16, a: p.a }, 170, true);
    }

    unlockDoor(key, text) {
      this.state.doors[`${this.state.floor}:${key}`] = true;
      this.sfx('unlock');
      this.notify();
      return text ? this.say(text) : Promise.resolve();
    }

    async move(rel) {
      const st = this.state;
      const d = HE.turnDir(st.dir, rel);
      const r = this.rules.checkMove(d);
      if (r.unlock) return this.unlockDoor(r.unlock, r.text);
      if (!r.ok) {
        this.sfx(r.reason === 'door' ? 'locked' : 'bump');
        await this.bump(d);
        if (r.text) await this.say(r.text);
        return;
      }
      const fl = this.rules.floor;
      const door = r.edge !== '.' && r.edge !== 'D' ? this.rules.doorDef(fl, r.edge) : null;
      this.sfx(r.edge === '.' ? 'step' : door && door.type === 'oneway' ? 'shutter' : 'door');
      const wasDark = this.rules.isDark(st.floor, st.x, st.y);
      st.x = r.nx; st.y = r.ny; st.steps++;
      HE.markVisited(st);
      this.notify();
      const dark = this.rules.isDark(st.floor, st.x, st.y);
      if (dark !== wasDark && this.audio) this.audio.setFloor(st.floor, dark);
      await this.animateTo(this.poseFor(st.x, st.y, st.dir), C.MOVE_MS);
      if (r.passText) await this.say(r.passText);
      await this.arrive();
    }

    // 걸어 들어온 칸: step 이벤트 → 데미지 바닥 → 랜덤 인카운트
    async arrive() {
      const st = this.state;
      const here = `${st.floor}:${st.x},${st.y}`;
      const e = this.rules.eventAt(st.floor, st.x, st.y);
      const hadStep = !!(e && e.ev.trigger === 'step');
      if (hadStep) await this.runEvent(st.floor, e.letter);
      if (`${st.floor}:${st.x},${st.y}` !== here || st.ended) return;
      const zones = this.rules.zonesAt(st.floor, st.x, st.y);
      for (const z of zones) if (z.type === 'damage') await this.floorDamage(z);
      if (st.encCooldown > 0) { st.encCooldown--; return; }
      if (hadStep) return;
      for (const z of zones) {
        if (z.type !== 'encounter' || this.rng() >= z.rate) continue;
        const table = this.world.sc.encounterTables[z.table];
        if (!table || !table.length) continue;
        const r = await this.battle(this.rng.pick(table), false);
        if (r === 'lose') throw new HE.GameOver();
        break;
      }
    }

    async floorDamage(z) {
      const st = this.state;
      st.hp = Math.max(1, st.hp - (z.amount || 0));
      this.sfx('hurt');
      this.ui.flash && this.ui.flash('hurt');
      this.notify();
      const v = z.firstTimeVar;
      if (v && !this.rules.hasFlag(v, st.floor)) {
        this.rules.setFlag(v, st.floor);
        if (z.text) await this.say(z.text);
      } else {
        this.toast(`HP −${z.amount}`, 'bad');
      }
    }

    // 정면 칸을 조사. 닫힌 특수 문이면 열어 보고, 오브젝트면 이벤트 실행.
    async examine() {
      const st = this.state, fl = this.rules.floor;
      const d = st.dir;
      const [dx, dy] = HE.DV[d];
      const nx = st.x + dx, ny = st.y + dy;
      const ch = fl.edge(st.x, st.y, d);
      if (ch !== '#' && ch !== '.' && ch !== 'D' && !this.rules.edgePassable(fl, ch, d)) {
        const r = this.rules.checkMove(d);
        if (r.unlock) return this.unlockDoor(r.unlock, r.text);
        if (r.text) { this.sfx('locked'); return this.say(r.text); }
      }
      if (ch !== '#') {
        const o = this.rules.eventAt(st.floor, nx, ny);
        if (o && o.ev.trigger === 'examine' && this.rules.objectState(st.floor, o.letter) !== 'hidden') {
          this.sfx('examine');
          return this.runEvent(st.floor, o.letter);
        }
      }
      // 서 있는 칸이 계단·엘리베이터면 다시 이용
      const here = this.rules.eventAt(st.floor, st.x, st.y);
      if (here && here.ev.trigger === 'step' && 'ABE'.includes(here.letter)) return this.runEvent(st.floor, here.letter);
      this.toast('특별한 것은 없다.');
    }

    // UI 힌트용: 정면에 무엇이 있는가
    frontInfo() {
      const st = this.state, fl = this.rules.floor;
      const d = st.dir;
      const [dx, dy] = HE.DV[d];
      const ch = fl.edge(st.x, st.y, d);
      if (ch === '#') return null;
      if (ch !== '.' && ch !== 'D' && !this.rules.edgePassable(fl, ch, d)) return 'door';
      const o = this.rules.eventAt(st.floor, st.x + dx, st.y + dy);
      if (o && o.ev.trigger === 'examine' && this.rules.objectState(st.floor, o.letter) !== 'hidden') return 'object';
      return null;
    }

    async runEvent(fid, letter) {
      const ev = this.world.floors[fid].def.events[letter];
      if (!ev) return;
      try {
        await HE.runScript(this, ev.do, { floor: fid, letter });
      } finally {
        this.notify();
      }
    }

    // ---------------------------------------------------------------- 스크립트 훅
    say(text) { this.queued = null; return this.ui.say(text); }
    choose(prompt, options, o) { this.queued = null; return this.ui.choose(prompt, options, o || {}); }

    onGive(id, n) {
      const def = this.world.sc.items[id];
      this.sfx('item');
      this.toast(`${def ? def.name : id} ×${n}`, 'item');
      this.notify();
    }

    onStateChange(kind) {
      if (kind === 'flag') this.sfx('switch');
      const st = this.state;
      if (this.audio) this.audio.setFloor(st.floor, this.rules.isDark(st.floor, st.x, st.y));
      this.notify();
    }

    async battle(enemies, boss) {
      this.queued = null;
      const b = new HE.Battle(this, enemies, boss);
      this.inBattle = b;
      this.audio && this.audio.setMood(boss ? 'boss' : 'battle');
      let r;
      try {
        r = await b.run();
      } finally {
        this.inBattle = null;
        this.audio && this.audio.setMood(null);
        this.state.encCooldown = C.ENCOUNTER_COOLDOWN;
        this.notify();
      }
      return r;
    }

    healAll() {
      this.state.hp = this.state.maxHp;
      this.ui.flash && this.ui.flash('heal');
      this.notify();
    }

    async save() {
      this.saveStore.write(this.serialize());
      this.sfx('save');
    }

    async teleport(fid, at, dir) {
      const fl = this.world.floors[fid];
      const a = fl && fl.anchors[at];
      if (!a) throw new Error(`${fid}에 ${at} 칸이 없다`);
      this.sfx('stairs');
      this.ui.fade && await this.ui.fade(true);
      const st = this.state;
      st.floor = fid; st.x = a[0][0]; st.y = a[0][1];
      if (dir) st.dir = dir;
      HE.markVisited(st);
      this.snapCamera();
      this.onFloorChange(false);
      this.notify();
      this.ui.fade && await this.ui.fade(false);
    }

    async elevator(list) {
      const st = this.state;
      const labels = list.map(f => (f === st.floor ? `${f}  (지금 층)` : `${f}  ${this.world.floors[f].def.title}`));
      labels.push('그만둔다');
      const i = await this.choose('엘리베이터 — 몇 층으로 갈까?', labels, { cancel: labels.length - 1 });
      if (i < 0 || i >= list.length) return;
      if (list[i] === st.floor) { await this.say('문이 닫혔다가 다시 열린다.'); return; }
      this.sfx('elevator');
      await this.teleport(list[i], 'E', 'N');
    }

    async ending(id) {
      this.state.ended = id;
      this.notify();
      this.ui.ending && await this.ui.ending(id, this);
      if (this.opts.onTitle) this.opts.onTitle();
    }

    async gameOver() {
      this.queued = null;
      this.notify();
      const choice = this.ui.gameOver ? await this.ui.gameOver(this.saveStore.exists()) : 'title';
      if (choice === 'load' && this.loadSaved()) return;
      if (this.opts.onTitle) this.opts.onTitle();
      else this.newGame();
    }
  }

  HE.Game = Game;
})(typeof window !== 'undefined' ? window : globalThis);
