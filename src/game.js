// 게임 진행 컨트롤러. 격자 논리(state)와 카메라 보간(pose)을 분리해서 관리한다.
// 렌더러·오디오가 없어도 동작하므로 테스트에서는 가짜 UI를 붙여 처음부터 엔딩까지 돌린다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const C = HE.CONFIG;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const APPROACH_MS = 260;   // 조사한 NPC가 다가오고 물러나는 시간
  // 다가온 NPC를 칸 가운데서 보는 쪽으로 당기는 거리. 0.6이면 앞쪽 경계를 살짝 넘어 와서
  // 발끝이 화면 높이의 86%, 키가 66% — 메가텐 대화 장면과 비슷한 비율. 사이가 문이면 문 앞(0.47)까지만.
  const APPROACH_INSET = 0.6, APPROACH_INSET_DOOR = 0.47;

  // 세이브 한 칸. localStorage가 막혀 있으면 메모리에 문자열로 보관한다.
  // 읽을 때마다 새 객체를 돌려주므로 불러온 뒤 상태를 바꿔도 저장본은 그대로다.
  HE.makeSaveStore = function (key) {
    let mem = null;
    return {
      read() {
        try { const s = root.localStorage && root.localStorage.getItem(key); if (s) return JSON.parse(s); } catch (e) { /* 저장소 막힘 */ }
        return mem ? JSON.parse(mem) : null;
      },
      write(obj) {
        mem = JSON.stringify(obj);
        try { root.localStorage && root.localStorage.setItem(key, mem); } catch (e) { /* 메모리에만 */ }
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
      this.skipCuts = !!opts.skipCuts;   // 컷씬 생략 (개발·시험용 — setSkipCuts)
      // 랜덤 인카운트 배율 (0 = 끔, 0.5, 1 = 시나리오 그대로, 2). 설정·주소(?enc=)로 바꾼다.
      this.encounterRate = opts.encounterRate ?? (opts.encounters === false ? 0 : 1);
      // 인카운트 방식: 'random' = 걸을 때마다 확률로, 'symbol' = 돌아다니는 실루엣에 닿으면 (src/wander.js, 시험 중)
      this.encMode = opts.encMode === 'symbol' ? 'symbol' : 'random';
      // 전투 중 공략 팝업 (정답을 알려 주므로 기본은 끔, 막힌 테스터용)
      this.hints = !!opts.hints;
      this.playtest = opts.playtest || null;  // 플레이 테스트 기록 (없어도 됨)
      this.saveStore = opts.saveStore || HE.makeSaveStore('he-save-v1');
      this.state = null;
      this.rules = null;
      this.rng = null;
      this.pose = { cx: 0.5, cy: 0.5, a: 0 };
      this.anim = null;
      this.busy = false;
      this.queued = null;
      this.inBattle = null;
      this.scene = null;   // 계단·엘리베이터 장면 (이벤트가 도는 동안만), 회상 컷씬 { type: 'flashback', shot, t0, tCut, beat, tBeat, cut }
      this.doorFx = {};    // 문 열림 애니메이션 (화면 연출용, 저장하지 않음)
      this.approach = null;   // 조사한 NPC가 앞으로 다가오는 연출 { floor, letter, t0, endAt, door } (화면 연출용)
      this.wfx = {};          // 떠도는 실루엣의 움직임·사라짐 연출 (화면 연출용, 저장하지 않음)
    }

    // ---------------------------------------------------------------- 상태
    newGame(seed) { this.setState(HE.newState(this.world, seed)); }

    setState(st) {
      st.journal = st.journal || [];  // 예전 세이브 호환
      if (!st.stats) {
        // 능력치가 생기기 전 세이브: 레벨마다 공격력 +2였으므로 힘에 그만큼 넣고 남은 점수는 다음 전투 뒤에 고른다
        st.stats = HE.newStats();
        st.stats.str = HE.PLAYER.statStart + (st.lv - 1);
        st.statPoints = st.lv - 1;
      }
      st.statPoints = st.statPoints || 0;
      st.profile = st.profile ? HE.cleanProfile(st.profile) : null;   // 환자 기록이 생기기 전 세이브, 나이 칸이 있던 세이브
      st.equip = st.equip || { melee: null, gun: null };
      st.wanderers = st.wanderers || {};
      st.met = st.met || {};
      st.kills = st.kills || {};
      st.resolved = st.resolved || {};
      st.said = st.said || {};
      st.seen = st.seen || {};
      st.examined = st.examined || {};
      HE.syncAtk(st);
      this.state = st;
      this.rules = new HE.Rules(this.world, st);
      this.rng = HE.makeRng(st.rng);
      this.queued = null;
      this.scene = null;
      this.approach = null;
      this.doorFx = {};
      this.wfx = {};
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
      this.pt('load');
      this.setState(data);
      return true;
    }

    notify() { this.ui.update && this.ui.update(this); }

    // 렌더러가 화면에 실제로 그린 오브젝트 (안개에 거의 묻힌 것은 빼고). 지도가 NPC·아이템 자리를 띄우는 데 쓴다
    markSeen(fid, letter) {
      const k = `${fid}:${letter}`;
      if (!this.state.seen[k]) this.state.seen[k] = 1;
    }
    pt(fn, ...args) { if (this.playtest && this.playtest[fn]) this.playtest[fn](...args); }
    sfx(name) { this.audio && this.audio.play(name); }
    // 떠도는 것이 낸 신호(kind: alert 알아챔 | noise 가까운 소리)가 어느 쪽에서 왔는지 알린다:
    // 소리는 그 방향 좌우로 싣고(등 뒤면 먹먹하게), 화면은 그쪽 가장자리를 잠깐 물들인다 (등 뒤는 아래, 앞은 위)
    threat(kind, x, y) {
      const rel = HE.relDir(this.state, x, y);
      const opt = { pan: rel.pan * 0.85, behind: rel.side === 'back' };
      if (this.audio) {
        if (kind === 'alert') this.audio.play('alert', 0, opt);
        else for (const k of [0, 0.42]) this.audio.play('step:far', k, Object.assign({ gain: 0.45 }, opt));   // 어딘가의 발소리 두 번
      }
      this.ui.threatCue && this.ui.threatCue(kind, rel.side);
      return rel;
    }
    toast(text, kind) { this.ui.toast && this.ui.toast(text, kind); }

    onFloorChange(initial) {
      const st = this.state;
      this.pt('enterFloor', st.floor);
      if (HE.Wander) HE.Wander.live(this);   // 처음 들어온 층이면 떠도는 것들이 이때 자리를 잡는다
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
        cx: p.cx, cy: p.cy,   // 내가 선 칸의 중심 (제자리에서 돌아도 그대로 — 빌보드가 이쪽을 본다)
        a: p.a, fx, fy, rx: -fy, ry: fx,
      };
    }

    // 카메라는 그대로 두고 시간만 보낸다. 새 입력으로 건너뛰면 onSkip을 부른다.
    wait(ms, onSkip) {
      if (!this.animate || ms <= 0) return Promise.resolve();
      const p = Object.assign({}, this.pose);
      return new Promise(res => { this.anim = { from: p, to: p, final: p, t0: now(), ms, res, bump: false, onSkip }; });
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

    finishAnim(early) {
      const an = this.anim;
      if (!an) return;
      this.anim = null;
      this.pose = an.final;
      if (early && an.onSkip) an.onSkip();
      an.res();
    }

    // ---------------------------------------------------------------- 문 애니메이션
    // 두 칸이 공유하는 경계를 하나의 키로
    doorKey(fid, x, y, d) {
      if (d === 'E') return `${fid}:${x},${y}:v`;
      if (d === 'W') return `${fid}:${x - 1},${y}:v`;
      if (d === 'S') return `${fid}:${x},${y}:h`;
      return `${fid}:${x},${y - 1}:h`;
    }

    doorOpenness(key, t) {
      const f = this.doorFx[key];
      if (!f) return 0;
      const p = HE.clamp((t - f.t0) / C.DOOR_MS, 0, 1);
      return f.open ? p : 1 - p;
    }

    setDoor(key, open, instant) {
      this.doorFx[key] = { open, t0: instant ? -1e9 : now() };
    }

    // 지나갈 때 열리고 닫히는 문 (일반 문, 연 잠긴 문, 전원이 들어온 자동문)
    isAnimatedDoor(fl, ch) {
      if (ch === 'D') return true;
      const door = this.rules.doorDef(fl, ch);
      return !!(door && (door.type === 'locked' || door.type === 'powered'));
    }

    // ---------------------------------------------------------------- 입력
    input(action, repeat) {
      if (!this.state || this.state.ended) return;
      if (this.busy) {
        // 애니메이션 도중의 새 입력: 이전 애니메이션을 즉시 끝내고 다음 행동을 예약
        if (this.anim) {
          this.queued = action;
          if (!repeat && !this.anim.bump) this.finishAnim(true);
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
        this.pt('bump', st.floor, r.reason);
        await this.bump(d);
        if (r.reason === 'glass') this.toast('두꺼운 유리에 막혔다.');
        if (r.text) await this.say(r.text);
        if (r.bump) await this.doorBump(r.door, r.bump);
        return;
      }
      // 떠도는 것이 있는 칸으로는 들어가지 못하고 그 자리에서 부딪힌다 (뒤를 잡았으면 선제)
      const wd = HE.Wander && HE.Wander.at(this, r.nx, r.ny);
      if (wd) {
        await this.bump(d);
        return this.wanderBattle(wd, wd.mode !== 'chase' && wd.dir === d ? 'player' : null);
      }
      const fl = this.rules.floor;
      const door = r.edge !== '.' && r.edge !== 'D' ? this.rules.doorDef(fl, r.edge) : null;
      this.sfx(r.edge === '.' ? 'step' : door && door.type === 'oneway' ? 'shutter' : 'door');
      // 문이면 먼저 열리는 모습을 보여 주고, 지나간 뒤 닫는다
      const doorKey = this.isAnimatedDoor(fl, r.edge) ? this.doorKey(st.floor, st.x, st.y, d) : null;
      if (doorKey && this.animate) {
        const o = this.doorOpenness(doorKey, now());
        if (o < 1) {
          this.doorFx[doorKey] = { open: true, t0: now() - o * C.DOOR_MS };
          await this.wait(C.DOOR_MS * (1 - o), () => this.setDoor(doorKey, true, true));
        }
      }
      const wasDark = this.rules.isDark(st.floor, st.x, st.y);
      st.x = r.nx; st.y = r.ny; st.steps++;
      HE.markVisited(st);
      this.pt('step', st.floor);
      this.notify();
      const dark = this.rules.isDark(st.floor, st.x, st.y);
      if (dark !== wasDark && this.audio) this.audio.setFloor(st.floor, dark);
      await this.animateTo(this.poseFor(st.x, st.y, st.dir), C.MOVE_MS);
      if (doorKey && this.animate) this.setDoor(doorKey, false);
      if (r.passText) await this.say(r.passText);
      await this.arrive();
    }

    // 걸어 들어온 칸: step 이벤트 → 데미지 바닥 → 떠도는 것들이 움직임 → 랜덤 인카운트
    async arrive() {
      const st = this.state;
      const here = `${st.floor}:${st.x},${st.y}`;
      const e = this.rules.eventAt(st.floor, st.x, st.y);
      const hadStep = !!(e && e.ev.trigger === 'step');
      if (hadStep) await this.runEvent(st.floor, e.letter);
      if (`${st.floor}:${st.x},${st.y}` !== here || st.ended) return;
      const zones = this.rules.zonesAt(st.floor, st.x, st.y);
      for (const z of zones) if (z.type === 'damage') await this.floorDamage(z);
      if (HE.Wander) {
        const hit = await HE.Wander.tick(this);
        if (hit) return this.wanderBattle(hit.w, hit.surprise);
        if (this.encMode === 'symbol') return;
      }
      if (st.encCooldown > 0) { st.encCooldown--; return; }
      if (hadStep || !this.encounterRate) return;
      for (const z of zones) {
        if (z.type !== 'encounter' || this.rng() >= z.rate * this.encounterRate) continue;
        // 종류째 해결한 몬스터가 든 조합은 그만큼 빠진다
        const table = (this.world.sc.encounterTables[z.table] || []).map(p => p.filter(id => !this.rules.isResolved(id))).filter(p => p.length);
        if (!table.length) continue;
        const r = await this.battle(this.rng.pick(table), false);
        if (r === 'lose') throw new HE.GameOver();
        break;
      }
    }

    async floorDamage(z) {
      const st = this.state;
      st.hp = Math.max(1, st.hp - (z.amount || 0));
      this.sfx('hurt');
      this.audio && this.audio.muffle && this.audio.muffle('light');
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
        if (r.text || r.bump) {
          this.sfx('locked');
          if (r.text) await this.say(r.text);
          if (r.bump) await this.doorBump(r.door, r.bump);
          return;
        }
      }
      if (ch === 'G') { this.toast('유리 너머로 바깥이 보인다.'); return; }
      if (ch !== '#') {
        const o = this.rules.eventAt(st.floor, nx, ny);
        // 벽 그림은 이웃 칸에서 조사하지 않는다 (그 칸에 들어가 벽을 마주 봐야 — 아래 wallObjectAhead)
        if (o && o.ev.trigger === 'examine' && (o.ev.object || {}).render !== 'wall' && this.rules.objectState(st.floor, o.letter) !== 'hidden') {
          // 앞면이 정해진 오브젝트를 옆·뒤에서 조사하면 아무 반응이 없다 (문구 없이, 쓸 수 없다는 걸로 충분하다)
          if (!this.rules.examineAllowed(st.floor, nx, ny, d)) return;
          this.sfx('examine');
          this.pt('examine', st.floor);
          const fid = st.floor;
          st.examined[`${fid}:${o.letter}`] = 1;
          if (!(o.ev.object || {}).approach) {
            await this.runEvent(fid, o.letter);
          } else {
            // 대화에 응하는 NPC: 이벤트가 도는 동안 앞으로 다가왔다가 끝나면 물러난다
            const a = this.approach = { floor: fid, letter: o.letter, t0: now(), endAt: 0, door: ch !== '.' };
            try { await this.runEvent(fid, o.letter); } finally { if (this.approach === a) a.endAt = now(); }
          }
          if (!st.ended) await this.companionSay(`event:${fid}:${o.letter}`);   // 동료의 한마디 (처음 한 번)
          return;
        }
      }
      // 서 있는 칸의 벽 그림(소화전함·공중전화 …)을 마주 보고 있으면 그것
      const wall = this.wallObjectAhead();
      if (wall) {
        this.sfx('examine');
        this.pt('examine', st.floor);
        await this.runEvent(st.floor, wall.letter);
        if (!st.ended) await this.companionSay(`event:${st.floor}:${wall.letter}`);
        return;
      }
      // 서 있는 칸이 계단·엘리베이터면 다시 이용
      const here = this.rules.eventAt(st.floor, st.x, st.y);
      if (here && here.ev.trigger === 'step' && 'ABE'.includes(here.letter)) return this.runEvent(st.floor, here.letter);
      this.toast('특별한 것은 없다.');
    }

    // 서 있는 칸에 벽 그림 오브젝트(render "wall")가 있고 그 벽을 마주 보고 있으면 그 오브젝트
    wallObjectAhead() {
      const st = this.state;
      const o = this.rules.objectAt(st.floor, st.x, st.y);
      if (!o || o.obj.render !== 'wall' || !o.obj.facing || HE.opposite(o.obj.facing) !== st.dir) return null;
      return o.ev.trigger === 'examine' ? o : null;
    }

    // 다가오는 NPC 연출의 진행도 0(제자리)~1(앞쪽 경계). 렌더러가 매 프레임 묻는다.
    approachAmount(fid, letter, t) {
      const a = this.approach;
      if (!a || a.floor !== fid || a.letter !== letter) return 0;
      const ms = this.animate ? APPROACH_MS : 0;
      const ease = k => 1 - (1 - k) * (1 - k);
      const k0 = ms ? ease(Math.min(1, Math.max(0, (a.endAt || t) - a.t0) / ms)) : 1;   // 다가간 정도 (물러나기 시작할 때까지)
      if (!a.endAt) return k0;
      const back = ms ? Math.min(1, Math.max(0, t - a.endAt) / ms) : 1;
      if (back >= 1) { this.approach = null; return 0; }
      return k0 * (1 - ease(back));
    }

    // 렌더러용: 빌보드를 칸 가운데서 보는 쪽으로 당길 거리 (칸 단위)
    approachInset(fid, letter, t) {
      const k = this.approachAmount(fid, letter, t);
      return k && k * (this.approach && this.approach.door ? APPROACH_INSET_DOOR : APPROACH_INSET);
    }

    // 연출이 움직이는 중인가 (main.js가 이때는 매 프레임 그린다)
    approachMoving(t) {
      const a = this.approach;
      return !!a && this.animate && (t - a.t0 < APPROACH_MS || (a.endAt > 0 && t - a.endAt < APPROACH_MS));
    }

    // 문패: 바로 앞 경계가 문이고 그 너머가 다른 방이면 { no, name, note }.
    // 방 데이터가 없어도 엘리베이터·비상계단은 저절로 붙는다.
    doorSign() {
      const st = this.state, fl = this.rules.floor;
      const ch = fl.edge(st.x, st.y, st.dir);
      if (ch !== 'D' && !this.rules.doorDef(fl, ch)) return null;
      const [dx, dy] = HE.DV[st.dir];
      const nx = st.x + dx, ny = st.y + dy;
      if (!fl.inBounds(nx, ny)) return null;
      const far = this.rules.roomAt(st.floor, nx, ny), near = this.rules.roomAt(st.floor, st.x, st.y);
      if (far && far !== near) return far;
      const k = fl.kindInfo(nx, ny);
      return k ? { name: k.name } : null;
    }

    // UI 힌트용: 정면에 무엇이 있는가
    frontInfo() {
      const st = this.state, fl = this.rules.floor;
      const d = st.dir;
      const [dx, dy] = HE.DV[d];
      const ch = fl.edge(st.x, st.y, d);
      if (this.wallObjectAhead()) return 'object';
      if (ch === '#') return null;
      if (ch !== '.' && ch !== 'D' && !this.rules.edgePassable(fl, ch, d)) return 'door';
      const o = this.rules.eventAt(st.floor, st.x + dx, st.y + dy);
      if (o && o.ev.trigger === 'examine' && this.rules.objectState(st.floor, o.letter) !== 'hidden' && this.rules.examineAllowed(st.floor, st.x + dx, st.y + dy, d)) return 'object';
      return null;
    }

    // 닫힌 문에 부딪혔을 때(또는 조사했을 때)의 스크립트 (doors.<번호>.bump). 동료가 먼저 한마디 (door:층:번호)
    async doorBump(ch, bump) {
      const fid = this.state.floor;
      await this.companionSay(`door:${fid}:${ch}`);
      await HE.runScript(this, bump.do, { floor: fid, letter: `door:${ch}` });
    }

    async runEvent(fid, letter) {
      const ev = this.world.floors[fid].def.events[letter];
      if (!ev) return;
      // 계단 같은 이벤트는 도는 동안 전용 장면을 보여 준다
      const scene = ev.scene ? this.resolveScene(ev.scene, fid) : null;
      if (scene) this.scene = scene;
      try {
        await HE.runScript(this, ev.do, { floor: fid, letter });
      } finally {
        if (scene && this.scene === scene) this.scene = null;
        if (this.scene && this.scene.type === 'flashback') { this.scene = null; this.ui.veil && this.ui.veil(false, 0); }   // 끄지 않고 끝난 회상 (도주·엔딩으로 멈춤)
        this.notify();
      }
    }

    // 프롤로그 (시나리오 prologue — 새 게임에서 인트로 전에 한 번). 직접 조작이 시작되는 것이 곧 플레이어의 개입이므로
    //   그 전의 일은 입력 없이 저절로 흘러간다: 대사는 저절로 넘어가고(회상 정의의 auto), 이동·메뉴·지도는 받지 않으며,
    //   팔찌·상태 줄·조작 패드는 숨긴다(UI.cinema). 차트 전이라 이름·성별은 나오지 않는다 (검증기 check_prologue)
    async prologue() {
      const cmds = this.world.sc.prologue;
      if (!Array.isArray(cmds) || !cmds.length || this.skipCuts) return;   // 컷씬 생략(개발용)이면 프롤로그를 건너뛴다
      const ui = this.ui;
      this.inPrologue = true;
      this.busy = true;
      if (ui.cinema) ui.cinema(true);
      if (ui.veil) ui.veil(true, 0);   // 타이틀에서 바로 검은 화면으로 (병실이 먼저 비치지 않게)
      if (this.audio && this.audio.hush) this.audio.hush(true);   // 아직 병원이 아니다: 드론 없이
      try {
        await HE.runScript(this, cmds, { floor: this.state.floor, letter: 'prologue' });
      } finally {
        if (this.scene && this.scene.type === 'flashback') this.scene = null;
        if (ui.veil) ui.veil(false, 0);
        if (ui.cinema) ui.cinema(false);
        if (this.audio && this.audio.hush) this.audio.hush(false);
        this.inPrologue = false;
        this.busy = false;
        this.notify();
      }
    }

    // 회상 컷씬 (스크립트의 flashback 명령). spec: "장면" | { shot } 이면 켜고, false면 끈다.
    //   켤 때도 끌 때도 화면 전체가 천천히 검게 꺼졌다가 다음 화면이 떠오른다 (fadeCut).
    //   그 사이의 대사 한 줄마다 beat가 오르고 장면이 한 단계씩 바뀐다 (HE.Scenes.flashback, sayMemory)
    async flashback(spec) {
      const cur = this.scene && this.scene.type === 'flashback' ? this.scene : null;
      if (!spec) {
        if (!cur) return;
        this.sfx('flashback_end');
        await this.fadeCut(() => {
          if (this.scene === cur) this.scene = cur.prev || null;
          if (this.inPrologue && this.ui.cinema) this.ui.cinema(false);   // 프롤로그 끝: 검은 화면 아래에서 팔찌·상태 줄을 되돌린다
        });
        return;
      }
      const shot = typeof spec === 'string' ? spec : spec.shot;
      this.sfx('flashback');
      const def = (this.world.sc.flashbacks || {})[shot] || {};
      await this.fadeCut(() => {
        const t = now();
        this.scene = { type: 'flashback', shot, t0: t, tCut: t, beat: 0, tBeat: 0, cut: false, prev: cur ? cur.prev : this.scene };
        if (def.alarm) this.scene.alarm = def.alarm;   // 이 줄부터 경보 (붉은 색·찢김, 심전도 멎음)
        if (def.white) this.scene.white = def.white;   // 이 줄에서 하얗게 바랜다
        if (def.dark) this.scene.dark = def.dark;      // 이 줄에서 검게 꺼진다
        if (def.memory === false) this.scene.memory = false;   // 기억이 아닌 장면 (프롤로그): 머리 "기억"·흐린 서체·바랜 색 없이
        if (def.auto) this.scene.auto = true;          // 대사가 저절로 넘어간다 (입력 없음)
        if (Array.isArray(def.cuts)) this.scene.cuts = def.cuts;   // 그림이 없을 때 줄을 컷으로 묶는다 (같은 수 = 같은 컷)
        if (def.sfx && typeof def.sfx === 'object') this.scene.sfx = def.sfx;   // 줄마다 내는 소리 { "줄 번호": "이름" }
      }, null, () => {   // 그 장면 그림이 아직 읽히는 중이면 검은 화면에서 기다린다 (다 읽은 때부터 천천히 당긴다)
        const w = this.artWait(shot);
        return w && w.then(() => { const s = this.scene; if (s && s.type === 'flashback' && s.shot === shot) s.t0 = s.tCut = now(); });
      });
    }

    // 화면 전체를 천천히 검게 덮고(FLASH_FADE_OUT_MS) 그 사이에 swap()으로 화면을 바꾼 뒤, 잠깐 머물렀다(FLASH_HOLD_MS) 걷는다.
    //   swap 뒤 lift()가 있으면 걷기 직전에 부른다 (다음 대사를 검은 화면 아래에 미리 띄운다). 입력으로 건너뛸 수 없다
    //   hold()가 있으면 검은 동안 그것도 기다린다 (회상 그림 읽기)
    async fadeCut(swap, lift, hold) {
      await this.veil(true);
      swap();
      this.notify();
      await Promise.all([this.pause(HE.FLASH_HOLD_MS), hold ? hold() : null]);
      const r = lift ? lift() : undefined;
      await this.veil(false);
      return r;
    }
    veil(on) {
      const ms = on ? HE.FLASH_FADE_OUT_MS : HE.FLASH_FADE_IN_MS;
      if (this.ui.veil) this.ui.veil(on, this.cutAnim ? ms : 0);
      return this.pause(ms);
    }
    pause(ms) { return this.cutAnim && ms > 0 ? new Promise(res => setTimeout(res, ms)) : Promise.resolve(); }
    // 컷씬 전환을 천천히 보여 주나 (애니메이션 옵션이 켜져 있고 컷씬 생략이 꺼져 있을 때)
    get cutAnim() { return this.animate && !this.skipCuts; }
    // 회상 장면 그림이 아직 읽히는 중이면 다 읽힐 때까지 (길어야 FLASH_ART_WAIT_MS). 컷씬 생략 중에는 기다리지 않는다
    artWait(shot) {
      const A = HE.Art;
      if (this.skipCuts || !A || !A.flashbackPending || !A.flashbackPending(shot)) return null;
      return Promise.race([A.flashbackReady(shot), new Promise(res => setTimeout(res, HE.FLASH_ART_WAIT_MS))]);
    }
    // 컷씬 생략 (개발·시험용 비밀 기능 — UI.toggleSkipCuts: S·K·I·P 차례로 / 두 손가락 길게 누르기 / 주소 ?skip·#skip).
    //   켜면 프롤로그는 건너뛰고, 회상은 화면 전환 없이 대사가 곧바로 넘어간다 (차트·선택지는 그대로 받는다).
    //   회상 도중에 켜면 지금 떠 있는 대사도 바로 넘긴다
    setSkipCuts(on) {
      this.skipCuts = !!on;
      const m = this.ui.modal;
      if (on && this.scene && this.scene.type === 'flashback' && m && m.say && m.done) m.done();
    }

    // 회상 속 대사: 장면을 한 단계 넘기고 '기억'으로 띄운다. 그림(컷)이 바뀌는 줄이면 화면 전체가 꺼졌다 켜진 뒤에 뜬다
    sayMemory(fb, text, o) {
      o = Object.assign(fb.memory === false ? { head: '' } : { head: '기억', memory: true }, o);
      if (fb.auto) o.auto = HE.autoLineMs(text);   // 저절로 넘어간다 (프롤로그 — 키는 받지 않는다)
      if (this.skipCuts) o.auto = 1;               // 컷씬 생략: 곧바로 넘어간다
      const next = fb.beat + 1;
      const S = HE.Scenes;
      const cut = fb.beat > 0 && !!S && !!S.cutKey && S.cutKey(fb.shot, fb.beat, fb) !== S.cutKey(fb.shot, next, fb);
      const step = () => {
        const t = now();
        fb.beat = next; fb.tBeat = t; fb.cut = cut;
        if (cut) fb.tCut = t;
        const snd = S && S.beatSfx && !this.skipCuts ? S.beatSfx(fb) : null;
        if (snd) this.sfx(snd);
      };
      if (!cut) { step(); this.notify(); return this.ui.say(text, o); }
      // 대사는 검은 화면 아래에서 미리 띄우고, 화면이 다 걷힐 때까지 넘기지 못하게 한다
      let said;
      return this.fadeCut(step, () => { said = this.ui.say(text, Object.assign({ lockMs: this.cutAnim ? HE.FLASH_FADE_IN_MS : 0 }, o)); })
        .then(() => said);
    }

    // 환자 기록 차트 (스크립트의 chart 명령): 이름·성별을 적어 state.profile에 둔다.
    //   UI에 차트가 없으면(테스트) 지금 기록을 그대로 둔다
    async chart(kind) {
      const st = this.state;
      const got = this.ui.chart ? await this.ui.chart(kind || 'patient', st.profile || {}) : st.profile;
      st.profile = HE.cleanProfile(got);
      this.notify();
    }

    resolveScene(spec, fid) {
      const R = this.rules;
      return {
        type: spec.type,
        floor: fid,
        label: spec.label || '',
        up: R.sceneValue(spec.up),
        down: R.sceneValue(spec.down),
      };
    }

    // ---------------------------------------------------------------- 스크립트 훅
    say(text, o) {
      this.queued = null;
      text = HE.profileText(text, this.state);   // {name} {sex} — 환자 기록
      const fb = this.scene && this.scene.type === 'flashback' ? this.scene : null;
      if (fb) return this.sayMemory(fb, text, o);
      return this.ui.say(text, o);
    }
    choose(prompt, options, o) {
      this.queued = null;
      // 회상 속 선택지(수술대 회상의 "손가락을 움직인다" 같은)도 머리 "기억"·흐린 글씨로
      if (this.scene && this.scene.type === 'flashback' && this.scene.memory !== false) o = Object.assign({ head: '기억', memory: true }, o);
      return this.ui.choose(HE.profileText(prompt, this.state), options, o || {});
    }

    onGive(id, n) {
      const def = this.world.sc.items[id];
      this.sfx('item');
      this.toast(`${def ? def.name : id} ×${n}`, 'item');
      // 무기는 주우면 바로 든다 (근접은 새것으로 바꿔 들고, 메뉴 › 소지품이나 전투의 "바꾸기"로 되돌릴 수 있다)
      if (def && def.kind === 'weapon') {
        const eq = this.state.equip;
        if (def.slot === 'melee' || !eq[def.slot]) { this.equip(id); this.toast(`${HE.josa(def.name, '을/를')} 손에 들었다.`, 'note'); }
      }
      this.notify();
    }

    equip(id) {
      const def = this.world.sc.items[id];
      if (!def || def.kind !== 'weapon' || !this.rules.hasItem(id)) return false;
      this.state.equip[def.slot] = id;
      this.notify();
      return true;
    }

    // 스크립트 밖(전투의 관찰 등)에서 단서를 남길 때
    addJournal(entry) {
      const added = this.rules.addJournal(entry, this.state.floor);
      this.onJournal(entry, added);
      return added;
    }

    onJournal(entry, added) {
      this.pt('clue', entry, this.state.floor);
      this.sfx(added ? 'clue' : 'item');
      this.toast(`${added ? '단서 기록' : '단서 갱신'}: ${entry.title || entry.id}`, 'note');
      this.notify();
    }

    onStateChange(kind) {
      if (kind === 'flag') this.sfx('switch');
      const st = this.state;
      if (this.audio) this.audio.setFloor(st.floor, this.rules.isDark(st.floor, st.x, st.y));
      this.notify();
    }

    // 떠도는 것과 부딪혔다. surprise: 'player'(뒤를 잡음) | 'enemy'(뒤를 잡힘) | null
    async wanderBattle(w, surprise) {
      const st = this.state;
      this.pt('wander', 'battle', st.floor, w.party, surprise);
      const r = await this.battle(w.party.filter(id => !this.rules.isResolved(id)), false, { surprise });
      HE.Wander.after(this, w, r);
      if (r === 'lose') throw new HE.GameOver();
      return r;
    }

    // 렌더러용 연출: 움직이기 직전 자리(move) 또는 사라진 자리(vanish)를 기억한다
    wanderFx(w, kind) { this.wfx[`${this.state.floor}:${w.id}`] = { kind, x: w.x, y: w.y, t0: now() }; }

    async battle(enemies, boss, opts) {
      this.queued = null;
      // 종류째 해결한 몬스터는 나오지 않는다 (다 빠지면 전투 없음)
      enemies = enemies.filter(id => !this.rules.isResolved(id));
      if (!enemies.length) return 'win';
      const b = new HE.Battle(this, enemies, boss, opts);
      this.inBattle = b;
      this.audio && this.audio.setMood(boss ? 'boss' : 'battle');
      this.pt('battleStart', this.state.floor, enemies, boss, this.state.hp);
      for (const id of enemies) this.rules.meetMonster(id);
      let r;
      try {
        r = await b.run();
      } finally {
        this.inBattle = null;
        this.audio && this.audio.setMood(null);
        this.state.encCooldown = C.ENCOUNTER_COOLDOWN;
        this.pt('battleEnd', r || 'abort', this.state.hp, b.resolution ? { resolution: b.resolution } : null);
        this.notify();
      }
      if (r !== 'lose') await this.companionAfterBattle(b);
      if (r === 'win') await this.allocateStats();
      return r;
    }

    // ---------------------------------------------------------------- 종류째 해결 · 동료
    // 규칙을 풀어 몬스터 종류를 해결했다: 다시 나타나지 않는다 (떠도는 것·인카운트 표·고정 전투에서 빠진다).
    //   opts.exp: 전투 밖에서 해결했으면 여기서 경험치 (전투 안이면 Battle이 승리 경험치에 더한다)
    async resolveSpecies(id, how, opts = {}) {
      if (this.rules.isResolved(id)) return false;
      const def = this.world.sc.monsters[id] || {};
      this.rules.resolve(id, how);
      this.pt('resolve', id, how, this.state.floor);
      this.toast(`${def.name || id} — 해결 (${how || '규칙'}). 다시 나타나지 않는다.`, 'good');
      this.notify();
      if (opts.exp && def.resolveExp) {
        await this.say(`규칙을 풀어냈다. 경험치 ${def.resolveExp}.`);
        for (const m of HE.gainExp(this.state, def.resolveExp)) await this.say(m);
        await this.allocateStats();
        await this.companionSay(`resolve:${id}`);
      }
      return true;
    }

    // 지금 함께 있는 동료 (scenario companions.<id>.when 조건)
    companion() {
      for (const [id, c] of Object.entries(this.world.sc.companions || {})) if (this.rules.cond(c.when)) return Object.assign({ id }, c);
      return null;
    }
    // 동료가 key에 붙은 말을 아직 안 했으면 그 줄들 (조건부 줄은 {if, then, else}). 한 번 하면 다시 안 한다
    companionLines(key) {
      const c = this.companion();
      const raw = c && c.lines && c.lines[key];
      if (!raw) return null;
      const said = this.state.said = this.state.said || {};
      const sk = `${c.id}:${key}`;
      if (said[sk]) return null;
      const lines = [].concat(raw).map(l => this.rules.sceneValue(l)).filter(Boolean);
      if (!lines.length) return null;
      said[sk] = true;
      return { c, lines };
    }
    async companionSay(key) {
      const r = this.companionLines(key);
      if (!r) return;
      this.pt('companion', key);
      for (const t of r.lines) await this.say(t, { head: r.c.name, voice: true });
    }
    // 전투 시작 때 처음 보는 종류에 대한 한마디 (전투 기록에 한 줄)
    companionBattleLine(ids) {
      for (const id of new Set(ids)) { const r = this.companionLines(`battle:${id}`); if (r) return `${r.c.name}: ${r.lines.join(' ')}`; }
      return null;
    }
    // 전투가 끝나면: 해결한 종류에 대한 말, 그리고 확률로 상처를 돌봐 준다
    async companionAfterBattle(b) {
      for (const id of b.resolvedNow || []) await this.companionSay(`resolve:${id}`);
      const c = this.companion(), ab = c && c.afterBattle;
      const st = this.state;
      if (!ab || st.hp >= st.maxHp || st.hp <= 0 || this.rng() >= ab.chance) return;
      const n = Math.min(st.maxHp - st.hp, this.rng.int(ab.heal[0], ab.heal[1]));
      st.hp += n;
      this.ui.flash && this.ui.flash('heal');
      this.sfx('heal');
      this.pt('companionHeal', n);
      this.toast(`${c.name}: ${this.rng.pick(ab.texts)} HP +${n}`, 'good');
      this.notify();
    }

    // 레벨업으로 받은 능력치 점수를 하나씩 고른다 (전투가 끝난 뒤)
    async allocateStats() {
      const st = this.state;
      while (st.statPoints > 0) {
        const labels = HE.STATS.map(s => {
          const v = st.stats[s.id];
          const after = Object.assign({}, st, { stats: Object.assign({}, st.stats, { [s.id]: v + 1 }) });
          return `${s.name} ${v}→${v + 1}\n${HE.statEffect(after, s.id, true)}`;
        });
        const i = await this.choose(`능력치를 하나 올린다. (남은 ${st.statPoints}점 · 자세히는 메뉴 › 상태)`, labels, { head: `레벨 ${st.lv}`, grid: true });
        const s = HE.STATS[Math.max(0, i)];
        st.stats[s.id]++;
        st.statPoints--;
        HE.syncAtk(st);
        this.pt('stat', s.id);
        this.notify();
      }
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

    // at: 이벤트 id(글자·이름, 그 이벤트의 첫 칸) 또는 [x, y]
    async teleport(fid, at, dir) {
      const fl = this.world.floors[fid];
      const a = fl && fl.resolveAt(at);
      if (!a) throw new Error(`${fid}에 ${JSON.stringify(at)} 칸이 없다`);
      this.sfx('stairs');
      this.ui.fade && await this.ui.fade(true);
      const st = this.state;
      st.floor = fid; st.x = a[0]; st.y = a[1];
      if (dir) st.dir = dir;
      HE.markVisited(st);
      this.scene = null;
      this.doorFx = {};
      this.wfx = {};
      // 엘리베이터 칸에 도착하면 앞의 문이 열린 채로 기다린다 (예전 방식 'E' 글자와 좌표 배치 kind 모두)
      if (fl.kind(st.x, st.y) === 'elevator' && this.animate) {
        const fl2 = this.world.floors[fid];
        if (fl2.edge(st.x, st.y, st.dir) === 'D') {
          const k = this.doorKey(fid, st.x, st.y, st.dir);
          this.doorFx[k] = { open: true, t0: now() + 250 };
        }
      }
      this.snapCamera();
      this.onFloorChange(false);
      this.notify();
      this.ui.fade && await this.ui.fade(false);
      await this.companionSay(`floor:${fid}`);
    }

    // list 항목: "3F"(그 층의 E 칸에 북쪽을 보고 도착) 또는 { floor, at, dir } (HE.elevatorStop)
    async elevator(list) {
      const st = this.state;
      const stops = list.map(HE.elevatorStop);
      const labels = stops.map(s => (s.floor === st.floor ? `${s.floor}  (지금 층)` : `${s.floor}  ${this.world.floors[s.floor].def.title}`));
      labels.push('그만둔다');
      const scene = { type: 'elevator', floor: st.floor, floors: stops.map(s => s.floor) };
      this.scene = scene;
      let i;
      try {
        i = await this.choose('엘리베이터 — 몇 층으로 갈까?', labels, { cancel: labels.length - 1 });
      } finally {
        if (i == null || i < 0 || i >= stops.length || stops[i].floor === st.floor) { if (this.scene === scene) this.scene = null; }
      }
      if (i < 0 || i >= stops.length) return;
      const s = stops[i];
      if (s.floor === st.floor) { await this.say('문이 닫혔다가 다시 열린다.'); return; }
      this.sfx('elevator');
      await this.teleport(s.floor, s.at, s.dir);
    }

    async ending(id) {
      this.state.ended = id;
      const st = this.state;
      this.pt('ending', id, { lv: st.lv, hp: st.hp, maxHp: st.maxHp, kills: Object.assign({}, st.kills), resolved: Object.assign({}, st.resolved), flags: Object.keys(st.flags), items: Object.keys(st.items) });
      this.notify();
      this.ui.ending && await this.ui.ending(id, this);
      if (this.opts.onTitle) this.opts.onTitle();
    }

    async gameOver() {
      this.queued = null;
      this.pt('death');
      this.notify();
      const choice = this.ui.gameOver ? await this.ui.gameOver(this.saveStore.exists()) : 'title';
      if (choice === 'load' && this.loadSaved()) return;
      if (this.opts.onTitle) this.opts.onTitle();
      else this.newGame();
    }
  }

  HE.Game = Game;
})(typeof window !== 'undefined' ? window : globalThis);
