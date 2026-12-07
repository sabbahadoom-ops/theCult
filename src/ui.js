// HTML/CSS UI: 기록지 대사창, 선택지, 전투 명령, 토스트, 층 표시, 상태줄, 메뉴, 자동 지도, 타이틀·게임 오버·엔딩.
// Game이 부르는 비동기 훅(say/choose/battle*/fade/ending/gameOver)을 여기서 구현한다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const CONFIRM = new Set(['Space', 'Enter', 'NumpadEnter', 'KeyZ', 'KeyF']);
  const SKIP_SEQ = ['KeyS', 'KeyK', 'KeyI', 'KeyP'];   // 컷씬 생략 비밀 스위치 (toggleSkipCuts)
  const CANCEL = new Set(['Escape', 'KeyX', 'Backspace']);
  const UP = new Set(['ArrowUp', 'KeyW']);
  const DOWN = new Set(['ArrowDown', 'KeyS']);
  const ENDINGS = { escape: '탈출' };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const now = () => performance.now();
  // 설정의 '떠도는 적' 값: 'symbol' 또는 랜덤 인카운트 배율 문자열
  const encValue = o => (o.encMode === 'symbol' && Number(o.encRate) > 0 ? 'symbol' : String(Number(o.encRate)));

  class UI {
    constructor(doc) {
      this.doc = doc;
      const $ = id => doc.getElementById(id);
      this.el = {
        stage: $('stage'), dialog: $('dialog'), head: $('dialog-head'), text: $('dialog-text'), choices: $('choices'), more: $('more'),
        overlay: $('overlay'), toasts: $('toasts'), banner: $('banner'), flash: $('flash'), fade: $('fade'), veil: $('veil'),
        enemies: $('enemies'), map: $('map'), floorId: $('floor-id'), floorTitle: $('floor-title'), compass: $('compass'),
        hpBar: $('hp-bar'), hpMeter: $('hp-meter'), hpNum: $('hp-num'), lv: $('lv'), exp: $('exp'), keyitems: $('keyitems'),
        menu: $('menu'), menuBody: $('menu-body'), menuTabs: $('menu-tabs'), menuClose: $('menu-close'), plate: $('doorplate'),
      };
      this.modal = null;
      this.overlayKey = null;
      this.menuTab = 'items';
      this.hideTimer = null;
      this.el.dialog.addEventListener('click', () => this.modal && this.modal.click && this.modal.click());
      this.el.stage.addEventListener('click', e => {
        if (e.target === this.el.stage || e.target.tagName === 'CANVAS') this.modal && this.modal.click && this.modal.click();
      });
      this.el.menuTabs.addEventListener('click', e => {
        const b = e.target.closest('button[data-tab]');
        if (b) { this.menuTab = b.dataset.tab; this.renderMenu(); }
      });
      this.el.menuClose.addEventListener('click', () => this.closeMenu());
      // 터치로 메뉴를 연 직후 따라오는 click이 배경에 떨어져 바로 닫히지 않게 한다
      this.el.menu.addEventListener('click', e => { if (e.target === this.el.menu && now() - this.menuOpenedAt > 400) this.closeMenu(); });
    }

    attach(ctx) {
      Object.assign(this, ctx); // game, renderer, audio, options, saveOptions, toTitle
    }

    modalActive() { return !!(this.modal || this.overlayKey || !this.el.menu.hidden); }

    // ---------------------------------------------------------------- 대사창
    // 메시지 칸은 화면 아래에 늘 있다. 대사가 뜨면 기록지(종이색)로, 평소에는 어두운 칸에 힌트만.
    showDialog(head, battle) {
      clearTimeout(this.hideTimer);
      const d = this.el.dialog;
      d.classList.remove('idle');
      d.classList.toggle('battle', !!battle);
      this.el.head.textContent = head;
    }

    setIdle() {
      clearTimeout(this.hideTimer);
      const d = this.el.dialog;
      d.classList.add('idle');
      d.classList.remove('battle');
      this.el.head.textContent = '기록';
      this.el.choices.hidden = true;
      this.el.more.hidden = true;
      this.setText('');
      this.refreshHint();
    }

    hideDialogSoon() {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => { if (!this.modal) this.setIdle(); }, 60);
    }

    setText(text, kind) {
      this.el.text.textContent = text;
      this.el.text.className = 'dialog-text' + (kind ? ' ' + kind : '');
    }

    // o.head: 말하는 사람 (동료 대사면 이름), o.voice: 동료 목소리 서체, o.memory: 회상 속 대사 (흐린 서체)
    // o.lockMs: 이만큼 지나야 넘길 수 있다 (회상 컷이 바뀌며 화면이 걷히는 동안)
    say(text, o = {}) {
      return new Promise(res => {
        this.showDialog(o.head ?? (this.game && this.game.inBattle ? '전투' : '기록'), this.game && this.game.inBattle);
        this.setText(text, o.voice ? 'voice' : o.memory ? 'memory' : null);
        this.el.choices.hidden = true;
        this.el.more.hidden = !!o.auto;
        const shown = now(), lock = Math.max(120, o.lockMs || 0);
        // o.auto(ms): 저절로 넘어가는 대사 (프롤로그) — 키·누름은 받기만 하고 넘기지 않는다. autoScale은 시험용 (e2e가 줄인다)
        const m = o.auto ? { key: () => true, click: () => {} } : {
          key: code => { if (CONFIRM.has(code) && now() - shown > lock) done(); return true; },
          click: () => { if (now() - shown > lock) done(); },
        };
        const done = () => { clearTimeout(timer); if (this.modal !== m) return; this.modal = null; this.hideDialogSoon(); res(); };
        const timer = o.auto ? setTimeout(done, (lock + o.auto) * (this.autoScale ?? 1)) : null;
        m.say = true; m.done = done;   // 컷씬 생략을 켜면 지금 줄을 바로 넘긴다 (Game.setSkipCuts)
        this.modal = m;
      });
    }

    // o.disabled: 고를 수 없는 번호, o.fresh: 눈에 띄게 할 번호 (처음 나온 전투 명령), o.row·o.grid: 가로·격자 배치, o.cancel: Esc가 고를 번호
    choose(prompt, options, o = {}) {
      return new Promise(res => {
        this.showDialog(o.head || (this.game && this.game.inBattle ? '전투' : '기록'), this.game && this.game.inBattle);
        this.setText(prompt, o.memory ? 'memory' : undefined);
        this.el.more.hidden = true;
        const list = this.el.choices;
        list.hidden = false;
        list.innerHTML = '';
        list.classList.toggle('row', !!o.row);
        list.classList.toggle('grid2', !!o.grid);   // 두 줄 격자 (능력치처럼 선택지가 많고 짧을 때)
        const disabled = o.disabled || [];
        let sel = disabled.includes(0) ? options.findIndex((_, i) => !disabled.includes(i)) : 0;
        const items = options.map((label, i) => {
          const li = this.doc.createElement('li');
          li.innerHTML = `<span class="n">${i + 1}</span><span></span>`;
          li.lastChild.textContent = label;
          if (disabled.includes(i)) li.classList.add('off');
          if (o.fresh && o.fresh.includes(i)) { li.classList.add('new'); li.title = '처음 나온 행동'; }
          li.addEventListener('click', ev => { ev.stopPropagation(); pick(i); });
          li.addEventListener('mouseenter', () => { if (!disabled.includes(i)) { sel = i; paint(); } });
          list.appendChild(li);
          return li;
        });
        const paint = () => items.forEach((li, i) => li.classList.toggle('sel', i === sel));
        paint();
        const shown = now();
        const move = dir => {
          let i = sel;
          for (let k = 0; k < options.length; k++) {
            i = (i + dir + options.length) % options.length;
            if (!disabled.includes(i)) break;
          }
          sel = i; paint();
          this.audio && this.audio.play('cursor');
        };
        const pick = i => {
          if (this.modal !== m || disabled.includes(i) || now() - shown < 150) return;
          this.modal = null;
          list.hidden = true;
          this.hideDialogSoon();
          res(i);
        };
        const m = {
          key: code => {
            if (UP.has(code)) move(-1);
            else if (DOWN.has(code)) move(1);
            else if (CONFIRM.has(code)) pick(sel);
            else if (CANCEL.has(code) && o.cancel != null && o.cancel >= 0) pick(o.cancel);
            else if (/^Digit[1-9]$/.test(code)) { const i = +code.slice(5) - 1; if (i < options.length) pick(i); }
            return true;
          },
        };
        this.modal = m;
      });
    }

    // ---------------------------------------------------------------- 전투
    // 역경직 동안은 다음 전투 문구를 띄우지 않는다 (굳은 화면이 먼저, 글은 그다음)
    holdText(ms) { this.textHoldUntil = Math.max(this.textHoldUntil || 0, now() + ms); }

    battleLog(text, kind) {
      const hold = (this.textHoldUntil || 0) - now();
      if (hold > 0) return wait(hold).then(() => this.battleLog(text, kind));
      return new Promise(res => {
        this.showDialog('전투', true);
        this.setText(text, kind);
        this.el.choices.hidden = true;
        const o = this.options || {};
        const ms = HE.logDelay(text, o.msgSpeed || 'normal', o.anim !== false);
        this.el.more.hidden = ms != null;   // '누를 때까지'면 ▼ 표시
        const shown = now();
        const timer = ms != null ? setTimeout(() => done(), ms) : null;
        const m = {
          key: code => { if (CONFIRM.has(code) && now() - shown > 150) done(); return true; },
          click: () => { if (now() - shown > 150) done(); },
        };
        const done = () => { clearTimeout(timer); if (this.modal !== m) return; this.modal = null; res(); };
        this.modal = m;
        this.renderEnemies();
        this.update(this.game);
      });
    }

    async battleCommand(b) {
      const st = b.state;
      for (;;) {
        this.renderEnemies();
        const cmds = b.commands();
        const disabled = cmds.map((c, i) => (c.disabled ? i : -1)).filter(i => i >= 0);
        const charging = b.alive().some(e => e.charging);
        const prompt = `HP ${st.hp}/${st.maxHp}${charging ? ' — 큰 공격이 온다' : ''} · 어떻게 할까?`;
        // 처음 나온 특별 명령(인사·의례·봉인 …)은 써 보기 전까지 눈에 띄게
        const used = st.usedCmds || {};
        const fresh = cmds.map((c, i) => (!c.disabled && !HE.BASIC_CMDS.has(c.type) && !used[c.type] ? i : -1)).filter(i => i >= 0);
        const i = await this.choose(prompt, cmds.map(c => c.label), { head: `전투 · ${b.turn}턴`, disabled, fresh, row: true });
        const type = cmds[i] && cmds[i].type;
        if (type && !HE.BASIC_CMDS.has(type)) (st.usedCmds = st.usedCmds || {})[type] = 1;
        if (type === 'attack' || type === 'shoot') {
          const alive = b.alive();
          if (alive.length <= 1) return { type, target: alive.length ? b.enemies.indexOf(alive[0]) : -1 };
          const t = await this.choose(type === 'shoot' ? '누구를 쏠까?' : '누구를 공격할까?', alive.map(e => `${e.name}  (HP ${e.hp})`).concat(['뒤로']), { head: '전투', cancel: alive.length });
          if (t < alive.length) return { type, target: b.enemies.indexOf(alive[t]) };
        } else if (type === 'item') {
          const ids = HE.healItems(b.rules);
          if (!ids.length) { await this.battleLog('쓸 수 있는 회복 아이템이 없다.'); continue; }
          const items = b.rules.sc.items;
          const lab = ids.map(id => `${items[id].name} ×${b.rules.count(id)}  (${items[id].heal === 'full' ? '전부' : '+' + items[id].heal})`);
          const k = await this.choose('무엇을 쓸까?', lab.concat(['뒤로']), { head: '전투', cancel: ids.length });
          if (k < ids.length) return { type: 'item', id: ids[k] };
        } else if (type) {
          return { type };
        }
      }
    }

    async battleStart(b) {
      this.battle = b;
      this.renderer && this.renderer.resetEnemyFx();
      this.el.enemies.hidden = false;
      this.closeMap();
      this.renderEnemies();
      this.audio && this.audio.play(b.boss ? 'battle:boss' : 'battle');
      this.shake();
      // 등 뒤를 잡혔다: 화면 아래 가장자리가 붉게 (뒤에서 덮쳤다는 방향 신호)
      if (b.surprise === 'enemy' && this.renderer) this.renderer.screenEffect('edge', now(), { side: 'back', kind: 'ambush' });
      await wait(380);
    }

    renderEnemies() {
      const b = this.battle;
      if (!b) return;
      const box = this.el.enemies;
      if (box.childElementCount !== b.enemies.length) {
        box.innerHTML = '';
        for (let i = 0; i < b.enemies.length; i++) {
          const d = this.doc.createElement('div');
          d.className = 'enemy';
          d.innerHTML = '<span class="name"></span><span class="ebar"><i></i></span>';
          box.appendChild(d);
        }
      }
      b.enemies.forEach((e, i) => {
        const d = box.children[i];
        const label = b.stateLabel(e);
        d.querySelector('.name').textContent = e.name + (label ? ` · ${label}` : '') + (e.charging ? ' — 힘을 모으는 중' : '');
        d.querySelector('i').style.width = `${Math.max(0, e.hp / e.maxHp * 100)}%`;
        d.classList.toggle('dead', e.hp <= 0);
        d.classList.toggle('charging', !!e.charging);
      });
    }

    // 전투 연출: 맞힐 때는 무기에 따라 베인 자국·충격·불꽃(렌더러) + 피해 숫자, 맞을 때는 할퀸 자국·붉은 테두리·흔들림 + 피해 숫자.
    // 물러나게 하면 정화되는 빛, 의례·봉인은 그 문양, 회복은 솟는 빛 (그림은 data/fx.json, 없으면 렌더러가 점으로 그린다)
    battleFx(kind, target, info = {}) {
      const t = now(), R = this.renderer;
      const boss = !!(this.battle && this.battle.boss);
      if (kind === 'hit') {
        // 타격 등급: 0 보통(내성 포함) · 1 급소·약점 · 2 마지막 일격. 등급이 오를수록 역경직이 길고 소리·흔들림이 커진다
        const tier = info.lethal ? 2 : info.crit || info.tag === 'weak' ? 1 : 0;
        const stop = HE.CONFIG.HITSTOP_MS[tier] || 0;
        if (stop) { R && R.hitstop(stop, t); this.holdText(stop); }
        R && R.enemyEffect('hit', target, t, info);
        // 무기 종류별 타격음, 급소·약점이면 묵직한 충격을, 내성이면 튕겨 나가는 쇳소리를 겹친다.
        // 큰 타격(등급 1·2, 보스)은 배경 드론을 먼저 눌러 두고 그 빈자리에 타격음을 떨어뜨린다
        if (this.audio) {
          const big = tier > 0 || boss;
          if (big && this.audio.duck) this.audio.duck(tier === 2 ? 'long' : 'short');
          const lead = big && HE.Audio ? HE.Audio.DUCK_LEAD : 0;
          this.audio.play('hit:' + HE.hitKind(info), lead);
          if (info.crit || info.tag === 'weak') this.audio.play('crit', lead);
          else if (info.tag === 'resist') this.audio.play('resist', lead);
        }
        if (info.dmg != null) this.pop(target, info.crit ? `급소! ${info.dmg}` : info.tag === 'weak' ? `약점! ${info.dmg}` : String(info.dmg),
          'dmg' + (info.crit ? ' crit' : '') + (info.tag === 'weak' ? ' weak' : '') + (info.tag === 'resist' ? ' resist' : ''));
        if (tier === 2) this.shake(boss ? 'big' : null);
        else if (tier === 1) this.shake();
      }
      if (kind === 'miss') this.pop(target, '빗나감', 'miss');
      if (kind === 'absorb') { R && R.enemyEffect('absorb', target, t); this.pop(target, '흡수', 'absorb'); this.audio && this.audio.play('absorb'); }
      if (kind === 'kill') {
        R && R.enemyEffect('kill', target, t, info);
        if (info.pacified) this.audio && this.audio.play('purify');
      }
      if (kind === 'spell') { R && R.enemyEffect('spell', target, t, info); this.audio && this.audio.play('spell:' + (info.fx || '')); }
      if (kind === 'hurt') {
        // 화면 전체를 빨갛게 덮지 않는다: 할퀸 자국 + 가장자리 붉은 테두리(렌더러)로 가운데 시야는 남긴다
        this.shake(info.special ? 'big' : null);
        R && R.screenEffect(info.self ? 'bleed' : 'claw', t, info);   // self: 의례처럼 스스로 치른 대가 — 할퀸 자국 없이 붉은 테두리만
        this.audio && this.audio.play('hurt');
        // 첫 타격음 뒤를 잠깐 먹먹하게. 의례의 대가는 뒤따르는 의례 소리를 가리지 않게 빼 둔다
        if (this.audio && this.audio.muffle && !info.self) this.audio.muffle(info.special ? 'big' : info.defend ? 'light' : 'normal');
        if (info.dmg != null) this.pop(null, `-${info.dmg}`, 'hurt' + (info.special ? ' big' : ''));
      }
      if (kind === 'dodge') this.pop(null, '회피', 'dodge');
      if (kind === 'heal') { this.flash('heal'); R && R.screenEffect('heal', t); this.audio && this.audio.play('heal'); }
      this.renderEnemies();
      this.update(this.game);
    }

    async battleEnd(b, result) {
      if (this.el.clue) this.el.clue.classList.remove('show');
      if (result === 'win') this.audio && this.audio.play('win');
      if (result === 'lose') this.audio && this.audio.play('death');
      await wait(result === 'lose' ? 700 : 150);
      this.battle = null;
      this.el.enemies.hidden = true;
      this.el.enemies.innerHTML = '';
      this.setIdle();
    }

    // ---------------------------------------------------------------- 연출
    toast(text, kind) {
      const t = this.doc.createElement('div');
      t.className = 'toast' + (kind ? ' ' + kind : '');
      t.textContent = kind === 'item' ? `＋ ${text}` : text;
      this.el.toasts.appendChild(t);
      while (this.el.toasts.childElementCount > 4) this.el.toasts.firstChild.remove();
      setTimeout(() => t.remove(), 2500);
    }

    // 전투 중 단서 팝업: 1인칭 화면 위쪽 가운데, 몇 초 뒤 사라진다 (진행을 막지 않는다)
    cluePop(text) {
      let el = this.el.clue;
      if (!el) {
        el = this.el.clue = this.doc.createElement('div');
        el.className = 'cluepop';
        el.setAttribute('role', 'status');
        this.el.stage.appendChild(el);
      }
      el.innerHTML = '';
      const head = this.doc.createElement('small');
      head.textContent = '단서';
      el.append(head, this.doc.createTextNode(text));
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
      clearTimeout(this.clueTimer);
      this.clueTimer = setTimeout(() => el.classList.remove('show'), 4200);
    }

    // 떠도는 것의 신호가 온 쪽 (Game.threat): side front/back/left/right 가장자리를 잠깐 물들인다
    threatCue(kind, side) {
      this.renderer && this.renderer.screenEffect('edge', now(), { side, kind });
    }

    flash(kind) {
      // 맞음(데미지 바닥 등)은 화면 전체가 아니라 가장자리만 붉게 — 렌더러의 테두리
      if (kind === 'hurt') { this.renderer && this.renderer.screenEffect('bleed', now()); return; }
      const f = this.el.flash;
      f.className = 'flash ' + kind;
      void f.offsetWidth;
      requestAnimationFrame(() => { f.className = 'flash'; });
    }

    shake(kind) {
      if (this.options && !this.options.anim) return;
      const s = this.el.stage;
      s.classList.remove('shake', 'big'); void s.offsetWidth; s.classList.add('shake');
      if (kind === 'big') s.classList.add('big');
    }

    // 전투 화면 위에 잠깐 떠오르는 글자 (피해 숫자 · 빗나감 · 회피). target: 적 번호, null이면 나(화면 아래쪽)
    pop(target, text, cls) {
      const s = this.el.stage;
      if (!s || !this.doc.createElement) return;
      const el = this.doc.createElement('div');
      el.className = 'pop ' + (cls || '');
      el.textContent = text;
      const n = this.battle ? this.battle.enemies.length : 1;
      if (target == null) { el.style.left = '50%'; el.style.top = '62%'; }
      else { el.style.left = `${((target + 0.5) / n) * 100}%`; el.style.top = '28%'; }
      s.appendChild(el);
      setTimeout(() => el.remove(), 900);
    }

    fade(on) {
      this.el.fade.classList.toggle('on', on);
      return wait(this.options && !this.options.anim ? 30 : 240);
    }

    // 프롤로그 동안: 팔찌(환자 번호)·층 이름·상태 줄·조작 패드·대사창의 No.412를 숨기고, 지도·메뉴 키를 받지 않는다
    cinema(on) {
      this.cinemaOn = !!on;
      const app = this.doc.getElementById('app');
      if (app) app.classList.toggle('cinema', !!on);
    }

    // 화면 전체(대사창·상태 줄까지)를 덮는 검은 막 — 회상 컷씬이 들고 나고 컷이 바뀔 때 (Game.fadeCut). ms 동안 천천히
    //   이미 그 상태면 그대로 둔다 (덮는 중에 다시 '천천히 덮기'가 걸려 막이 0부터 다시 차오르지 않게).
    //   ms 0은 그 자리에서 바로 — 스타일을 한 번 계산시켜 다음 전환이 거기서 시작하게 한다
    veil(on, ms) {
      const v = this.el.veil;
      if (!v || v.classList.contains('on') === !!on) return;
      v.style.transitionDuration = `${Math.max(0, ms || 0)}ms`;
      v.classList.toggle('on', !!on);
      if (!ms) void v.offsetWidth;
    }

    // 타이틀 화면: 뒤의 1인칭 화면이 비치지 않는 검은 바탕, 팔찌·상태 줄·패드·대사창도 숨긴다
    titleMode(on) {
      const app = this.doc.getElementById('app');
      if (app) app.classList.toggle('titling', !!on);
    }

    // ---------------------------------------------------------------- 컷씬 생략 (개발·시험용 비밀 스위치)
    //   키보드로 S·K·I·P를 2초 안에 차례로 치거나, 터치로 두 손가락을 1.2초 누르고 있으면 켜고 끈다 (input.js).
    //   켜면 프롤로그를 건너뛰고, 회상은 막 없이 줄이 저절로 바로 넘어간다 (차트·선택지는 그대로 받는다). 이 브라우저에 기억
    toggleSkipCuts() {
      const g = this.game;
      if (!g) return;
      const on = !g.skipCuts;
      g.setSkipCuts(on);
      try { root.localStorage && root.localStorage.setItem(HE.DEV_SKIP_KEY, on ? '1' : '0'); } catch (e) { /* 저장 막힘 */ }
      this.toast(on ? '컷씬 생략 켬 (개발용)' : '컷씬 생략 끔', 'note');
      const mark = this.el.overlay && this.el.overlay.querySelector && this.el.overlay.querySelector('.dev-skip');
      if (mark) mark.hidden = !on;
    }

    secretKey(code) {
      const t = now(), buf = this.secretBuf = (this.secretBuf || []).filter(k => t - k.t < 2000);
      buf.push({ code, t });
      if (buf.length > SKIP_SEQ.length) buf.shift();
      if (buf.length === SKIP_SEQ.length && buf.every((k, i) => k.code === SKIP_SEQ[i])) { this.secretBuf = []; this.toggleSkipCuts(); }
    }

    // 환자 기록 차트 (스크립트의 chart 명령 — 회상 속 수술 준비에서 간호사가 넘기는 차트).
    //   이름·성별(남·여·미상)을 적는다. 비워 두면 '미상'. cur: 지금 기록 (state.profile)
    chart(kind, cur = {}) {
      return new Promise(res => {
        const o = this.el.overlay;
        o.hidden = false;
        o.classList.add('chart-on');
        this.el.banner.hidden = true;
        this.showDialog('기억');
        this.setText('차트에 적혀 있던 것을 떠올린다.', 'memory');
        this.el.choices.hidden = true;
        this.el.more.hidden = true;
        o.innerHTML = `<form class="chart" autocomplete="off" novalidate>
          <p class="chart-head"><span>수술 전 환자 기록</span><span>No. 0412</span></p>
          <label class="chart-row"><span>이름</span><input name="name" maxlength="12" placeholder="이름" value="${esc(cur.name || '')}"></label>
          <div class="chart-row" role="radiogroup" aria-label="성별"><span>성별</span>
            <button type="button" class="sex" data-sex="M" role="radio">남</button><button type="button" class="sex" data-sex="F" role="radio">여</button><button type="button" class="sex" data-sex="U" role="radio">미상</button></div>
          <p class="chart-row fixed"><span>의식</span>저하 <span class="stamp">적합 판정</span></p>
          <button type="submit" class="btn primary">기록한다</button>
        </form>`;
        const f = o.querySelector('form');
        const name = f.elements.name;
        const sexBtns = [...f.querySelectorAll('button.sex')];
        let sex = HE.SEX_KO[cur.sex] ? cur.sex : null;
        const paint = () => sexBtns.forEach(b => b.setAttribute('aria-checked', String(b.dataset.sex === sex)));
        paint();
        sexBtns.forEach(b => b.addEventListener('click', () => { sex = b.dataset.sex; paint(); this.audio && this.audio.play('cursor'); }));
        const shown = now();
        f.addEventListener('submit', e => {
          e.preventDefault();
          if (now() - shown < 300) return;
          this.overlayKey = null;
          o.hidden = true;
          o.classList.remove('chart-on');
          o.innerHTML = '';
          this.setIdle();
          res({ name: name.value, sex: sex || 'U' });   // 성별을 고르지 않으면 미상
        });
        // 입력 칸 밖(성별·기록한다 버튼)에서 받은 키. 글자는 입력 칸이 직접 받는다 (input.js)
        this.overlayKey = code => {
          const a = this.doc.activeElement;
          if (code === 'Tab') return false;   // 브라우저가 다음 칸으로
          if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') { if (a && a.tagName === 'BUTTON' && f.contains(a)) a.click(); else f.requestSubmit(); }
          else if ((code === 'ArrowLeft' || code === 'ArrowRight') && sexBtns.includes(a)) { const i = sexBtns.indexOf(a) + (code === 'ArrowLeft' ? -1 : 1), b = sexBtns[Math.max(0, Math.min(sexBtns.length - 1, i))]; b.focus({ preventScroll: true }); b.click(); }
          return true;
        };
        setTimeout(() => name.focus({ preventScroll: true }), 30);
      });
    }

    onFloorChange(game) {
      const fl = game.rules.floor;
      this.el.floorId.textContent = fl.id;
      this.el.floorTitle.textContent = fl.def.title;
      if (this.overlayKey) return; // 타이틀 화면 뒤에서는 층 이름을 띄우지 않는다
      const b = this.el.banner;
      b.hidden = false;
      b.innerHTML = '<small></small><span></span>';
      b.firstChild.textContent = fl.id;
      b.lastChild.textContent = fl.def.title;
      b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
      clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => { b.hidden = true; }, 2500);
    }

    update(game) {
      if (!game || !game.state) return;
      const st = game.state;
      const ratio = Math.max(0, st.hp / st.maxHp);
      this.el.hpBar.style.width = `${ratio * 100}%`;
      this.el.hpMeter.classList.toggle('low', ratio < 0.3);
      // 낮은 HP: 심장 박동 (화면 채도는 렌더러가 같은 값으로 뺀다)
      const low = HE.lowHpLevel(st);
      if (this.audio && this.audio.setLowHp && low !== this.lowHpSent) { this.lowHpSent = low; this.audio.setLowHp(low); }
      this.el.hpMeter.setAttribute('aria-valuenow', st.hp);
      this.el.hpNum.textContent = `${st.hp}/${st.maxHp}`;
      this.el.lv.textContent = st.lv;
      this.el.exp.textContent = st.exp;
      this.el.compass.textContent = HE.DIR_KO[st.dir];
      const items = game.world.sc.items;
      // 위 팔찌: 든 무기와 아직 쓸 데가 남은 중요한 것만 (소모품·다 쓴 열쇠는 메뉴에서)
      const keys = Object.keys(st.items).filter(id => items[id] && HE.itemBag(items[id]) === 'key' && !game.rules.itemDone(id));
      // 든 무기 (총은 남은 탄)
      const arms = [];
      const melee = HE.weapon(game.rules, 'melee'), gun = HE.weapon(game.rules, 'gun');
      if (melee.id) arms.push(melee.name);
      if (gun) arms.push(`${gun.name} ${game.rules.count(gun.ammo)}`);
      const sig = arms.join('|') + '#' + keys.join(',');
      if (sig !== this.keySig) {
        this.keySig = sig;
        this.el.keyitems.innerHTML = '';
        for (const name of arms) {
          const li = this.doc.createElement('li');
          li.className = 'wpn';
          li.textContent = name;
          this.el.keyitems.appendChild(li);
        }
        for (const id of keys) {
          const li = this.doc.createElement('li');
          li.textContent = items[id].name;
          this.el.keyitems.appendChild(li);
        }
      }
      this.refreshPlate();
      this.refreshHint();
      this.refreshJournalBadge();
      if (!this.el.map.hidden) HE.drawAutomap(this.el.map, game);
      if (!this.el.menu.hidden && this.menuTab === 'status') this.renderMenu();
    }

    // 빈 메시지 칸에 정면의 힌트를 띄운다
    refreshHint() {
      const g = this.game;
      if (this.modal || !this.el.dialog.classList.contains('idle')) return;
      if (g && g.busy && g.anim) return;
      const f = g && g.state && !g.inBattle && !g.scene && !g.state.ended && this.el.map.hidden ? g.frontInfo() : null;
      const text = f ? { door: '문이 있다 ▸ 조사', object: '무언가 있다 ▸ 조사' }[f] : '';
      this.setText(text && this.hintKey(g) ? `${text} [Space]` : text, 'hint');
    }

    // 조사 힌트에 키 이름을 붙일까: 키보드로 하고, 아직 물건을 HINT_KEY_UNTIL개 조사하기 전까지 (터치는 패드에 '조사' 버튼이 있다)
    hintKey(g) {
      if (this.touch == null) {
        const w = this.doc.defaultView;
        this.touch = !!(w && w.matchMedia && w.matchMedia('(hover: none), (pointer: coarse)').matches);
      }
      return !this.touch && Object.keys((g.state && g.state.examined) || {}).length < HE.HINT_KEY_UNTIL;
    }

    // 문 앞에 서면 문패 (몇 호실, 무슨 방)
    refreshPlate() {
      const g = this.game, el = this.el.plate;
      if (!el) return;
      const show = g && g.state && !g.inBattle && !g.scene && !g.state.ended && this.el.map.hidden && !this.overlayKey;
      const sign = show ? g.doorSign() : null;
      const key = sign ? `${sign.no || ''}|${sign.name}|${sign.note || ''}` : '';
      if (key === this.plateKey) return;
      this.plateKey = key;
      if (!sign) { el.classList.remove('show'); return; }
      el.innerHTML = '';
      if (sign.no) { const b = this.doc.createElement('b'); b.textContent = sign.no; el.appendChild(b); }
      const n = this.doc.createElement('span'); n.textContent = sign.name; el.appendChild(n);
      if (sign.note) { const s = this.doc.createElement('small'); s.textContent = sign.note; el.appendChild(s); }
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
    }

    // ---------------------------------------------------------------- 자동 지도
    toggleMap() {
      if (this.el.map.hidden) { this.el.map.hidden = false; HE.drawAutomap(this.el.map, this.game); this.refreshHint(); }
      else this.closeMap();
    }
    closeMap() { this.el.map.hidden = true; this.refreshHint(); }

    // ---------------------------------------------------------------- 전체 화면 카드
    card(html, buttons) {
      return new Promise(res => {
        const o = this.el.overlay;
        o.hidden = false;
        this.el.banner.hidden = true;
        this.setIdle();
        o.innerHTML = `<div class="card">${html}<div class="actions"></div></div>`;
        const act = o.querySelector('.actions');
        this.bindExport(o);
        const btns = buttons.map((b, i) => {
          const el = this.doc.createElement('button');
          el.type = 'button';
          el.className = 'btn' + (i === 0 ? ' primary' : '');
          el.textContent = b.label;
          el.disabled = !!b.disabled;
          el.addEventListener('click', () => done(b.value));
          act.appendChild(el);
          return el;
        });
        const first = btns.find(b => !b.disabled);
        if (first) setTimeout(() => first.focus({ preventScroll: true }), 30);
        const shown = now();
        const done = v => {
          if (now() - shown < 250) return;
          this.overlayKey = null;
          o.hidden = true;
          o.innerHTML = '';
          res(v);
        };
        this.overlayKey = code => {
          if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') {
            const f = this.doc.activeElement;
            const target = btns.includes(f) ? f : first;
            if (target && !target.disabled) target.click();
          } else if (code === 'ArrowLeft' || code === 'ArrowRight' || code === 'Tab' || UP.has(code) || DOWN.has(code)) {
            const live = btns.filter(b => !b.disabled);
            const i = live.indexOf(this.doc.activeElement);
            const n = live[(i + (code === 'ArrowLeft' || UP.has(code) ? -1 : 1) + live.length) % live.length];
            if (n) n.focus({ preventScroll: true });
          }
          return true;
        };
      });
    }

    title(hasSave) {
      const sc = this.game.world.sc;
      const name = (sc.title || '412호').split('—')[0].replace('(가제)', '').trim();
      return this.card(
        `<p class="eyebrow">피험체 기록 · 병원 탈출</p>
         <h1>${esc(name)}</h1>
         <p>폐쇄 병동 격리실에서 눈을 떴다. 손목 이름표에는 번호 하나뿐이다.<br>1층 정문까지 내려가 병원을 빠져나가야 한다.</p>
         <p class="small">소리가 납니다 · 메뉴 › 설정에서 끌 수 있어요</p>
         <p class="small dev-skip"${this.game.skipCuts ? '' : ' hidden'}>컷씬 생략 켜짐 (개발용)</p>`,
        [{ label: '처음부터', value: 'new' }, { label: '이어하기', value: 'continue', disabled: !hasSave }],
      );
    }

    gameOver(hasSave) {
      this.setIdle();
      return this.card(
        `<p class="eyebrow">기록 중단</p><h2>당신은 쓰러졌다</h2><p>412번의 기록은 여기서 끊겼다.</p>${this.playtestHtml(true)}`,
        [{ label: '마지막 기록에서', value: 'load', disabled: !hasSave }, { label: '처음 화면으로', value: 'title' }],
      );
    }

    async ending(id, game) {
      await wait(400);
      const st = game.state;
      const items = game.world.sc.items;
      const kept = Object.keys(st.items).filter(k => items[k] && items[k].kind === 'key').map(k => items[k].name);
      await this.card(
        `<p class="eyebrow">엔딩</p><h2>${esc(ENDINGS[id] || id)}</h2>
         <dl>
           <dt>레벨</dt><dd>${st.lv}</dd>
           <dt>걸음</dt><dd>${st.steps}</dd>
           <dt>전투</dt><dd>${st.battles}회</dd>
           <dt>쓰러뜨린 것</dt><dd>${game.rules.totalKills()}</dd>
           <dt>규칙으로 해결</dt><dd>${esc(resolvedText(game) || '없음')}</dd>
           <dt>남은 HP</dt><dd>${st.hp}/${st.maxHp}</dd>
           <dt>가지고 나온 것</dt><dd>${esc(kept.join(', ') || '없음')}</dd>
         </dl>${this.playtestHtml(false)}`,
        [{ label: '처음 화면으로', value: 'title' }],
      );
    }

    // 플레이 테스트 기록 요약과 내보내기 버튼 (엔딩·게임 오버·메뉴 공용)
    playtestHtml(short) {
      const pt = this.playtest;
      if (!pt || !pt.s) return '';
      const mons = (this.game && this.game.world.sc.monsters) || {};
      const rows = pt.summary(Object.fromEntries(Object.entries(mons).map(([k, m]) => [k, m && m.name ? m.name : k])));
      const shown = short ? rows.filter(r => ['플레이 시간', '층별 시간', '전투', '회복약'].includes(r[0])) : rows;
      return `<div class="pt">
        <p class="pt-head">플레이 테스트 기록 · 이 브라우저에만 저장</p>
        <dl class="pt-dl">${shown.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        <div class="pt-actions">
          <button type="button" class="mini" data-export="copy">기록 복사 (JSON)</button>
          ${root.claude ? '' : '<button type="button" class="mini" data-export="download">파일로 받기</button>'}
        </div>
        <textarea class="pt-json" readonly hidden aria-label="플레이 기록 JSON"></textarea>
        <p class="pt-msg" aria-live="polite"></p>
      </div>`;
    }

    bindExport(root) {
      const pt = this.playtest;
      root.querySelectorAll('[data-export]').forEach(btn => btn.addEventListener('click', e => {
        e.stopPropagation();
        const box = btn.closest('.pt');
        const msg = box.querySelector('.pt-msg');
        const ta = box.querySelector('.pt-json');
        const json = JSON.stringify(pt.snapshot(), null, 2);
        if (btn.dataset.export === 'copy') {
          const fallback = () => { ta.hidden = false; ta.value = json; ta.focus(); ta.select(); msg.textContent = '자동 복사가 막혀 있다. 상자 안 글자를 직접 복사해 줘.'; };
          try {
            navigator.clipboard.writeText(json).then(() => { msg.textContent = '복사했다. 테스트 결과로 붙여 넣으면 된다.'; }, fallback);
          } catch (err) { fallback(); }
        } else {
          try {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
            a.download = `playtest-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
            document.body.appendChild(a); a.click(); a.remove();
            msg.textContent = '내려받기가 안 되면(claude.ai 안에서는 막혀 있다) 기록 복사를 써 줘.';
          } catch (err) { msg.textContent = '내려받기가 막혀 있다. 기록 복사를 써 줘.'; }
        }
      }));
    }

    fatal(msg) {
      const o = this.el.overlay;
      o.hidden = false;
      o.innerHTML = `<div class="card"><p class="eyebrow">불러오기 실패</p><p>${esc(msg)}</p></div>`;
      this.overlayKey = () => true;
    }

    // ---------------------------------------------------------------- 메뉴
    openMenu(tab) {
      if (tab) this.menuTab = tab;
      this.menuOpenedAt = now();
      this.el.menu.hidden = false;
      this.renderMenu();
      const b = this.el.menuTabs.querySelector(`[data-tab="${this.menuTab}"]`);
      b && b.focus({ preventScroll: true });
    }
    closeMenu() { this.el.menu.hidden = true; this.confirmTitle = false; }

    // 단서 탭: 악마별 도감(기본) 또는 시간순. 새 단서가 있는 주제는 펼쳐서 보여 주고, 보여 준 것은 읽은 것으로 친다.
    //   만나기(싸워 보기) 전의 악마는 이름 대신 journalTopics.unknown(예: '목이 긴 누나')과 흐린 실루엣
    journalHtml() {
      const g = this.game, st = g.state, sc = g.world.sc, R = g.rules;
      const list = st.journal || [];
      if (!list.length) return '<p class="empty">아직 기록한 단서가 없다. 문서와 흔적을 조사하면 여기에 남는다.</p>';
      this.openTopics = this.openTopics || new Set();
      const view = this.journalView || 'topic';
      const defs = sc.journalTopics || [];
      const topicName = t => {
        const d = defs.find(x => x.id === t);
        if (!d) return '그 밖의 기록';
        const met = !d.monster || R.metMonster(d.monster);
        return met ? (d.name || (sc.monsters[d.monster] || {}).name || t) : (d.unknown || '알 수 없는 것');
      };
      const entry = (j, withTopic) => `<li${j.unread ? ' class="unread"' : ''}><div class="jh"><span class="jt">${esc(j.title)}</span>${j.unread ? '<span class="new">새</span>' : ''}${withTopic ? `<span class="jf">${esc(topicName(HE.journalTopic(g.world, j)))}</span>` : ''}${j.floor ? `<span class="jf">${esc(j.floor)}</span>` : ''}</div><p>${esc(j.text)}</p></li>`;
      let h = subtabs('journal', [['topic', '악마별'], ['time', '시간순']], view);
      if (view === 'time') {
        h += `<ul class="journal">${list.slice().reverse().map(j => entry(j, true)).join('')}</ul>`;
        for (const j of list) j.unread = false;
        this.refreshJournalBadge();
        return h;
      }
      const groups = new Map();
      list.forEach((j, i) => { const t = HE.journalTopic(g.world, j); if (!groups.has(t)) groups.set(t, { items: [], last: 0 }); const gr = groups.get(t); gr.items.push(j); gr.last = i; });
      // 최근에 단서가 붙은 주제가 위로
      for (const [t, gr] of [...groups.entries()].sort((a, b) => b[1].last - a[1].last)) {
        const unread = gr.items.filter(j => j.unread).length;
        const open = unread > 0 || this.openTopics.has(t);
        const d = defs.find(x => x.id === t);
        const thumb = d && d.monster ? this.thumb(d.monster, R.metMonster(d.monster)) : '<span class="th none">?</span>';
        const mon = d && d.monster;
        const res = mon && st.resolved && st.resolved[mon];
        const killed = mon && st.kills ? st.kills[mon] || 0 : 0;
        const stamp = res ? `<span class="stamp">해결 · ${esc(res === true ? '규칙' : res)}</span>` : killed ? `<span class="stamp kill">쓰러뜨림 ${killed}</span>` : '';
        h += `<details class="dossier" data-topic="${esc(t)}"${open ? ' open' : ''}><summary>${thumb}<span class="dn">${esc(topicName(t))}${stamp}</span><span class="dc">단서 ${gr.items.length}${unread ? ` · <b>새 단서 ${unread}</b>` : ''}</span></summary>`
          + `<ul class="journal">${gr.items.map(j => entry(j)).join('')}</ul></details>`;
        if (open) { this.openTopics.add(t); for (const j of gr.items) j.unread = false; }
      }
      this.refreshJournalBadge();
      return h;
    }

    // 단서 도감의 작은 그림: 만났으면 정면 그림, 아니면 흐린 실루엣 (그림이 나중에 읽히면 다시 만든다)
    thumb(id, met) {
      if (!HE.Art || !this.doc.createElement) return '';
      const art = met ? HE.Art.monster(id) : HE.Art.silhouette(id);
      const key = `${id}:${met ? 1 : 0}`;
      this.thumbs = this.thumbs || {};
      const c = this.thumbs[key];
      if (!c || c.src !== art) {
        const S = 44, cv = this.doc.createElement('canvas');
        cv.width = S; cv.height = S;
        const g2 = cv.getContext('2d');
        let srcCanvas = art.canvas;
        if (!srcCanvas) {   // 실루엣: 알파만 있다 → 회색으로 칠한다
          srcCanvas = this.doc.createElement('canvas');
          srcCanvas.width = art.w; srcCanvas.height = art.h;
          const sg = srcCanvas.getContext('2d'), im = sg.createImageData(art.w, art.h);
          for (let i = 0; i < art.w * art.h; i++) { im.data[i * 4] = 92; im.data[i * 4 + 1] = 88; im.data[i * 4 + 2] = 104; im.data[i * 4 + 3] = art.data[i * 4 + 3] * 0.85; }
          sg.putImageData(im, 0, 0);
        }
        const k = Math.min(S / srcCanvas.width, S / srcCanvas.height);
        const w = srcCanvas.width * k, hh = srcCanvas.height * k;
        g2.imageSmoothingEnabled = true;
        g2.drawImage(srcCanvas, (S - w) / 2, S - hh, w, hh);
        let url = '';
        try { url = cv.toDataURL('image/png'); } catch (e) { /* 그림을 읽을 수 없으면 비워 둔다 */ }
        this.thumbs[key] = { src: art, url };
      }
      const u = this.thumbs[key].url;
      return u ? `<img class="th" src="${u}" alt="">` : '<span class="th none">?</span>';
    }

    // 메뉴의 '단서' 탭 버튼에 새 단서 점
    refreshJournalBadge() {
      const st = this.game && this.game.state;
      const n = st ? (st.journal || []).filter(j => j.unread).length : 0;
      if (n === this.jBadge) return;
      this.jBadge = n;
      const b = this.el.menuTabs.querySelector('[data-tab="journal"]');
      if (b) b.innerHTML = n ? `단서 <span class="dot" aria-label="새 단서 ${n}개">●</span>` : '단서';
    }

    // 소지품 탭: 장비 / 소모품 / 중요한 것 — 한 화면에 다 늘어놓지 않는다
    itemsHtml() {
      const g = this.game, st = g.state, sc = g.world.sc;
      const bags = { equip: [], use: [], key: [] };
      for (const id of Object.keys(st.items)) if (sc.items[id]) bags[HE.itemBag(sc.items[id])].push(id);
      const sub = this.itemTab || 'equip';
      let h = subtabs('item', [['equip', '장비'], ['use', '소모품', bags.use.length], ['key', '중요한 것', bags.key.filter(id => !g.rules.itemDone(id)).length]], sub);
      const row = (id, right, extraClass) => {
        const it = sc.items[id];
        const desc = it.desc || (it.heal === 'full' ? 'HP 전부 회복. 쓰러질 때 자동으로 사용된다.' : it.heal ? `HP ${it.heal} 회복.` : '');
        return `<li class="item${extraClass ? ' ' + extraClass : ''}"><span class="nm">${esc(it.name)}</span><span class="ct">${right}</span>${desc ? `<span class="ds">${esc(desc)}</span>` : ''}</li>`;
      };
      if (sub === 'equip') {
        const eq = st.equip || {};
        const melee = HE.weapon(g.rules, 'melee'), gun = HE.weapon(g.rules, 'gun');
        const spec = w => `${HE.typeName(g.rules, w.type)} · 위력 ${w.power || 0}`;
        h += `<div class="slots">
          <div class="slot" title="${esc(melee.desc || '')}"><span class="sl">근접</span><b>${esc(melee.name)}</b><span class="ds">${esc(spec(melee))}</span></div>
          <div class="slot"><span class="sl">사격</span>${gun
            ? `<b>${esc(gun.name)}</b><span class="ds">${esc(spec(gun))} · ${esc(sc.items[gun.ammo] ? sc.items[gun.ammo].name : '탄')} ×${g.rules.count(gun.ammo)}</span>`
            : '<b class="none">없음</b><span class="ds">쏠 것을 찾으면 여기에 든다</span>'}</div>
        </div>`;
        const spare = bags.equip.filter(id => sc.items[id].kind === 'weapon' && eq[sc.items[id].slot] !== id);
        const loose = bags.equip.filter(id => sc.items[id].kind === 'ammo' && !(gun && gun.ammo === id));
        if (spare.length || loose.length) {
          h += `<h3>바꿔 들 수 있는 것</h3><ul>${spare.map(id => row(id, `<button type="button" class="use" data-equip="${esc(id)}" ${g.busy ? 'disabled' : ''}>들기</button>`)).join('')}${loose.map(id => row(id, `×${st.items[id]}`)).join('')}</ul>`;
        }
      } else if (sub === 'use') {
        h += bags.use.length ? `<ul>${bags.use.map(id => {
          const it = sc.items[id];
          const btn = it.kind === 'heal' ? ` <button type="button" class="use" data-use="${esc(id)}" ${st.hp >= st.maxHp || g.busy ? 'disabled' : ''}>사용</button>` : ' <em class="held">전투에서</em>';
          return row(id, `×${st.items[id]}${btn}`);
        }).join('')}</ul>` : '<p class="empty">없음</p>';
        h += `<p class="muted">HP ${st.hp}/${st.maxHp} · 전투 중에는 "아이템" 명령으로 쓴다.</p>`;
      } else {
        const active = bags.key.filter(id => !g.rules.itemDone(id)), done = bags.key.filter(id => g.rules.itemDone(id));
        h += active.length ? `<ul>${active.map(id => row(id, st.items[id] > 1 ? `×${st.items[id]}` : '')).join('')}</ul>` : '<p class="empty">없음</p>';
        if (done.length) h += `<details class="done"><summary>다 쓴 것 ${done.length}</summary><ul>${done.map(id => row(id, '', 'spent')).join('')}</ul></details>`;
      }
      return h;
    }

    statusHtml() {
      const g = this.game, st = g.state;
      const next = HE.PLAYER.expTable[st.lv];
      const fl = g.world.floors[st.floor];
      return `<dl>
        <dt>환자 번호</dt><dd>412</dd>
        ${st.profile ? `<dt>환자 기록</dt><dd>${esc(HE.profileText('{name} · {sex}', st))}</dd>` : ''}
        <dt>레벨</dt><dd>${st.lv}</dd>
        <dt>HP</dt><dd>${st.hp} / ${st.maxHp}</dd>
        <dt>경험치</dt><dd>${st.exp}${next != null ? ` (다음 레벨까지 ${next - st.exp})` : ''}</dd>
        <dt>위치</dt><dd>${esc(fl.id)} ${esc(fl.def.title)} · (${st.x}, ${st.y}) ${HE.DIR_KO[st.dir]}쪽</dd>
        <dt>걸음</dt><dd>${st.steps}</dd>
        <dt>전투</dt><dd>${st.battles}회 · 쓰러뜨린 것 ${g.rules.totalKills()}</dd>
        <dt>해결</dt><dd>${esc(resolvedText(g) || '아직 없다')}</dd>
      </dl>
      <h3>능력치${st.statPoints ? ` <small>(남은 점수 ${st.statPoints} — 다음 전투가 끝나면 고른다)</small>` : ''}</h3>
      <dl class="stats">${HE.STATS.map(s => `<dt>${s.name} <b>${st.stats ? st.stats[s.id] : 1}</b></dt><dd>${esc(HE.statEffect(st, s.id))}</dd>`).join('')}</dl>
      <p class="muted">레벨이 오르면 최대 HP +${HE.PLAYER.hpPerLv}, 공격력 +${HE.PLAYER.atkPerLv}이 저절로 오르고, 능력치 ${HE.PLAYER.pointsPerLv}점을 직접 고른다. 도주는 속도와 운이 높을수록 잘 된다.</p>`;
    }

    optionsHtml() {
      const o = this.options;
      return `<h3>화면</h3>
        <label class="opt"><input type="checkbox" id="opt-anim" ${o.anim ? 'checked' : ''}> 이동·회전 애니메이션</label>
        <label class="opt"><input type="checkbox" id="opt-dither" ${o.dither ? 'checked' : ''}> 디더링 (판화 느낌)</label>
        <label class="opt">화면 필터 (시험)
          <select id="opt-filter">${[['none', '기본'], ['duo', '잉크 2색'], ['ink5', '잉크 5단'], ['sepia', '세피아']].map(([v, l]) => `<option value="${v}" ${(o.filter || 'none') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="opt">화면 방식
          <select id="opt-wire"><option value="0" ${o.wire ? '' : 'selected'}>레이캐스팅</option><option value="1" ${o.wire ? 'selected' : ''}>와이어프레임</option></select></label>
        <h3>게임</h3>
        <label class="opt">떠도는 적
          <select id="opt-enc" ${this.encOverride != null ? 'disabled' : ''}>${[['symbol', '실루엣 (시험)'], ['0.5', '랜덤 인카운트 절반'], ['1', '랜덤 인카운트 기본'], ['2', '랜덤 인카운트 두 배'], ['0', '끔 (고정 전투만)']].map(([v, l]) => `<option value="${v}" ${encValue(o) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <p class="muted">실루엣: 복도를 돌아다니는 흐릿한 형체에 닿으면 전투. 뒤를 잡으면 먼저 움직이고, 뒤를 잡히면 기습당한다. 눈이 붉게 빛나면 이쪽을 알아챈 것.</p>
        <label class="opt"><input type="checkbox" id="opt-hints" ${o.hints ? 'checked' : ''}> 공략 힌트 (전투 중 정답 팝업)</label>
        <p class="muted">끄면 단서와 관찰만으로 규칙을 알아내야 한다. 막혔을 때만 켜기를 권한다.</p>
        <label class="opt">전투 메시지
          <select id="opt-msg">${[['fast', '빠름'], ['normal', '보통'], ['slow', '느림'], ['manual', '누를 때까지']].map(([v, l]) => `<option value="${v}" ${o.msgSpeed === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${this.encOverride != null ? `<p class="muted">지금은 주소의 enc 값을 쓰고 있다 (${this.encModeOverride === 'symbol' ? '실루엣' : `랜덤 인카운트 배율 ${this.encOverride}배`}). 설정을 바꾸려면 주소에서 enc를 빼고 다시 열어 줘.</p>` : ''}
        <h3>소리</h3>
        <label class="opt"><input type="checkbox" id="opt-sound" ${o.sound ? 'checked' : ''}> 드론과 효과음</label>
        <h3>조작</h3>
        <p class="muted only-key">W/↑ 앞 · S/↓ 뒤 · A/← D/→ 회전 · Q/E 옆걸음 · Space/Enter 조사·확인 · M 지도 · Esc 메뉴 · 선택지는 숫자 키로도 고를 수 있다.</p>
        <p class="muted only-touch">아래 패드: 화살표로 걷고 돌기 · 가운데 버튼 조사·확인 · 선택지는 눌러서 고른다. 화면을 눌러도 대사가 넘어간다.</p>`;
    }

    recordHtml() {
      const g = this.game;
      const has = g.saveStore.exists();
      return `<p>기록은 간호사 스테이션 단말기나 공중전화 같은 곳에서만 남길 수 있다.</p>
        <div class="row">
          <button type="button" class="mbtn" id="m-load" ${has ? '' : 'disabled'}>마지막 기록 불러오기</button>
          <button type="button" class="mbtn warn" id="m-title">${this.confirmTitle ? '정말 처음 화면으로? 다시 누르면 이동' : '처음 화면으로'}</button>
        </div>
        <p class="muted">${has ? '저장된 기록이 있다.' : '아직 남긴 기록이 없다.'} 기록은 이 브라우저에만 저장된다.</p>
        ${this.playtestHtml(false)}`;
    }

    renderMenu() {
      const g = this.game;
      for (const b of this.el.menuTabs.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === this.menuTab));
      const body = this.el.menuBody;
      const html = { items: this.itemsHtml, journal: this.journalHtml, status: this.statusHtml, options: this.optionsHtml, record: this.recordHtml }[this.menuTab];
      body.innerHTML = html ? html.call(this) : '';
      this.bindExport(body);
      body.querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () => {
        const [k, v] = b.dataset.sub.split(':');
        if (k === 'item') this.itemTab = v; else this.journalView = v;
        this.renderMenu();
      }));
      body.querySelectorAll('details[data-topic]').forEach(d => d.addEventListener('toggle', () => {
        const t = d.dataset.topic;
        this.openTopics = this.openTopics || new Set();
        if (d.open) {
          this.openTopics.add(t);
          // 펼쳐 본 주제의 단서는 읽은 것으로 (표시는 다음에 그릴 때 사라진다)
          for (const j of g.state.journal || []) if (HE.journalTopic(g.world, j) === t) j.unread = false;
          this.refreshJournalBadge();
        } else this.openTopics.delete(t);
      }));
      body.querySelectorAll('[data-equip]').forEach(b => b.addEventListener('click', () => {
        if (g.busy) return;
        if (g.equip(b.dataset.equip)) { this.toast(`${g.world.sc.items[b.dataset.equip].name}을(를) 들었다.`, 'note'); this.renderMenu(); }
      }));
      body.querySelectorAll('[data-use]').forEach(b => b.addEventListener('click', () => {
        const r = HE.useHealItem(g.rules, b.dataset.use);
        if (r.ok) g.pt('heal', 'field');
        this.toast(r.text, r.ok ? 'good' : null);
        if (r.ok) { this.flash('heal'); this.audio && this.audio.play('heal'); }
        g.notify();
        this.renderMenu();
      }));
      const bind = (id, fn) => { const e = body.querySelector('#' + id); if (e) e.addEventListener('change', fn); };
      bind('opt-anim', e => this.setOption('anim', e.target.checked));
      bind('opt-dither', e => this.setOption('dither', e.target.checked));
      bind('opt-filter', e => this.setOption('filter', e.target.value));
      bind('opt-wire', e => this.setOption('wire', e.target.value === '1'));
      bind('opt-sound', e => this.setOption('sound', e.target.checked));
      bind('opt-enc', e => {
        const v = e.target.value;
        this.setOption('encMode', v === 'symbol' ? 'symbol' : 'random');
        this.setOption('encRate', v === 'symbol' ? 1 : Number(v));
      });
      bind('opt-msg', e => this.setOption('msgSpeed', e.target.value));
      bind('opt-hints', e => this.setOption('hints', e.target.checked));
      const load = body.querySelector('#m-load');
      if (load) load.addEventListener('click', () => { if (g.busy) return; this.closeMenu(); if (g.loadSaved()) this.toast('마지막 기록을 불러왔다.'); });
      const ttl = body.querySelector('#m-title');
      if (ttl) ttl.addEventListener('click', () => {
        if (!this.confirmTitle) { this.confirmTitle = true; this.renderMenu(); return; }
        this.closeMenu();
        this.toTitle && this.toTitle();
      });
    }

    setOption(k, v) {
      this.options[k] = v;
      this.saveOptions && this.saveOptions(this.options);
      if (k === 'anim') this.game.animate = v;
      if (k === 'dither') this.renderer.dither = v;
      if (k === 'filter') this.renderer.filter = v;
      if (k === 'wire') this.renderer.mode = v ? 'wire' : 'raycast';
      if (k === 'sound') this.audio.setEnabled(v);
      if (k === 'encRate' && this.encOverride == null) this.game.encounterRate = v;
      if (k === 'encMode' && this.encOverride == null) this.game.encMode = v;
      if (k === 'hints') { this.game.hints = v; this.game.pt('hintsToggled', v); }
    }

    // ---------------------------------------------------------------- 키 처리 (소비했으면 true)
    handleKey(code) {
      this.secretKey(code);
      if (this.overlayKey) return this.overlayKey(code);
      if (!this.el.menu.hidden) {
        if (code === 'Escape' || code === 'KeyI') { this.closeMenu(); return true; }
        return false;
      }
      if (this.modal) return this.modal.key(code);
      if (this.cinemaOn) return true;   // 프롤로그: 지도·메뉴도 열지 않는다
      if (code === 'KeyM' || code === 'Tab') { this.toggleMap(); return true; }
      if (code === 'Escape' || code === 'KeyI') {
        if (!this.el.map.hidden) { this.closeMap(); return true; }
        if (this.game && this.game.busy) return true;
        this.openMenu();
        return true;
      }
      return false;
    }
  }

  // 종류째 해결한 몬스터 목록 ("갓파(증서), 온모라키(공양)")
  function resolvedText(g) {
    const r = g.state.resolved || {}, mons = g.world.sc.monsters;
    return Object.keys(r).map(id => `${(mons[id] || {}).name || id}(${r[id] === true ? '규칙' : r[id]})`).join(', ');
  }

  // 메뉴 안의 작은 탭 (소지품: 장비/소모품/중요한 것, 단서: 악마별/시간순). n은 옆에 작게 붙는 개수
  function subtabs(kind, list, cur) {
    return `<div class="subtabs" role="tablist">${list.map(([k, l, n]) =>
      `<button type="button" role="tab" data-sub="${kind}:${k}" aria-selected="${k === cur}">${esc(l)}${n ? ` <small>${n}</small>` : ''}</button>`).join('')}</div>`;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  HE.UI = UI;
})(typeof window !== 'undefined' ? window : globalThis);
