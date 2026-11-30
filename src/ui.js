// HTML/CSS UI: 기록지 대사창, 선택지, 전투 명령, 토스트, 층 표시, 상태줄, 메뉴, 자동 지도, 타이틀·게임 오버·엔딩.
// Game이 부르는 비동기 훅(say/choose/battle*/fade/ending/gameOver)을 여기서 구현한다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const CONFIRM = new Set(['Space', 'Enter', 'NumpadEnter', 'KeyZ', 'KeyF']);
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
        overlay: $('overlay'), toasts: $('toasts'), banner: $('banner'), flash: $('flash'), fade: $('fade'),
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

    say(text) {
      return new Promise(res => {
        this.showDialog(this.game && this.game.inBattle ? '전투' : '기록', this.game && this.game.inBattle);
        this.setText(text);
        this.el.choices.hidden = true;
        this.el.more.hidden = false;
        const shown = now();
        const m = {
          key: code => { if (CONFIRM.has(code) && now() - shown > 120) done(); return true; },
          click: () => { if (now() - shown > 120) done(); },
        };
        const done = () => { if (this.modal !== m) return; this.modal = null; this.hideDialogSoon(); res(); };
        this.modal = m;
      });
    }

    choose(prompt, options, o = {}) {
      return new Promise(res => {
        this.showDialog(o.head || (this.game && this.game.inBattle ? '전투' : '기록'), this.game && this.game.inBattle);
        this.setText(prompt);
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
          this.audio && this.audio.play('examine');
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
    battleLog(text, kind) {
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
        const i = await this.choose(prompt, cmds.map(c => c.label), { head: `전투 · ${b.turn}턴`, disabled, row: true });
        const type = cmds[i] && cmds[i].type;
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
      this.audio && this.audio.play('battle');
      this.shake();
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

    battleFx(kind, target) {
      const t = now();
      if (kind === 'hit') { this.renderer && this.renderer.enemyEffect('hit', target, t); this.audio && this.audio.play('hit'); }
      if (kind === 'kill') { this.renderer && this.renderer.enemyEffect('kill', target, t); }
      if (kind === 'hurt') { this.flash('hurt'); this.shake(); this.audio && this.audio.play('hurt'); }
      if (kind === 'heal') { this.flash('heal'); this.audio && this.audio.play('heal'); }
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

    flash(kind) {
      const f = this.el.flash;
      f.className = 'flash ' + kind;
      void f.offsetWidth;
      requestAnimationFrame(() => { f.className = 'flash'; });
    }

    shake() {
      if (this.options && !this.options.anim) return;
      const s = this.el.stage;
      s.classList.remove('shake'); void s.offsetWidth; s.classList.add('shake');
    }

    fade(on) {
      this.el.fade.classList.toggle('on', on);
      return wait(this.options && !this.options.anim ? 30 : 240);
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
      this.el.hpMeter.setAttribute('aria-valuenow', st.hp);
      this.el.hpNum.textContent = `${st.hp}/${st.maxHp}`;
      this.el.lv.textContent = st.lv;
      this.el.exp.textContent = st.exp;
      this.el.compass.textContent = HE.DIR_KO[st.dir];
      const items = game.world.sc.items;
      const keys = Object.keys(st.items).filter(id => items[id] && items[id].kind === 'key');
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
      if (!this.el.map.hidden) HE.drawAutomap(this.el.map, game);
      if (!this.el.menu.hidden && this.menuTab === 'status') this.renderMenu();
    }

    // 빈 메시지 칸에 정면의 힌트를 띄운다
    refreshHint() {
      const g = this.game;
      if (this.modal || !this.el.dialog.classList.contains('idle')) return;
      if (g && g.busy && g.anim) return;
      const f = g && g.state && !g.inBattle && !g.scene && !g.state.ended && this.el.map.hidden ? g.frontInfo() : null;
      this.setText(f ? { door: '문이 있다 ▸ 조사', object: '무언가 있다 ▸ 조사' }[f] : '', 'hint');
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
         <p class="small">소리가 납니다 · 메뉴 › 설정에서 끌 수 있어요</p>`,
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

    renderMenu() {
      const g = this.game, st = g.state, sc = g.world.sc;
      for (const b of this.el.menuTabs.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === this.menuTab));
      const body = this.el.menuBody;
      let h = '';
      if (this.menuTab === 'items') {
        const ids = Object.keys(st.items);
        const heal = ids.filter(id => sc.items[id] && sc.items[id].kind === 'heal');
        const arms = ids.filter(id => sc.items[id] && (sc.items[id].kind === 'weapon' || sc.items[id].kind === 'ammo'));
        const keys = ids.filter(id => sc.items[id] && !['heal', 'weapon', 'ammo'].includes(sc.items[id].kind));
        const row = (id, usable) => {
          const it = sc.items[id];
          const desc = it.desc || (it.heal === 'full' ? 'HP 전부 회복. 쓰러질 때 자동으로 사용된다.' : `HP ${it.heal} 회복.`);
          return `<li class="item"><span class="nm">${esc(it.name)}</span><span class="ct">×${st.items[id]}${usable ? ` <button type="button" class="use" data-use="${esc(id)}" ${st.hp >= st.maxHp || g.busy ? 'disabled' : ''}>사용</button>` : ''}</span><span class="ds">${esc(desc)}</span></li>`;
        };
        const eq = st.equip || {};
        const armRow = id => {
          const it = sc.items[id];
          const held = eq[it.slot] === id;
          const kind = it.kind === 'ammo' ? '' : `${HE.typeName(g.rules, it.type)} · 위력 ${it.power}${it.slot === 'gun' ? ' (사격)' : ''}`;
          const btn = it.kind === 'weapon' ? (held ? '<em class="held">들고 있음</em>' : ` <button type="button" class="use" data-equip="${esc(id)}" ${g.busy ? 'disabled' : ''}>들기</button>`) : `×${st.items[id]}`;
          return `<li class="item"><span class="nm">${esc(it.name)}</span><span class="ct">${btn}</span><span class="ds">${esc([kind, it.desc].filter(Boolean).join(' — '))}</span></li>`;
        };
        h += `<h3>무기</h3>${arms.length ? `<ul>${arms.map(armRow).join('')}</ul>` : '<p class="empty">맨손 (타격 · 위력 0)</p>'}`;
        h += `<h3>회복</h3>${heal.length ? `<ul>${heal.map(id => row(id, true)).join('')}</ul>` : '<p class="empty">없음</p>'}`;
        h += `<h3>열쇠 · 기록</h3>${keys.length ? `<ul>${keys.map(id => row(id, false)).join('')}</ul>` : '<p class="empty">없음</p>'}`;
        h += `<p class="muted">HP ${st.hp}/${st.maxHp}</p>`;
      } else if (this.menuTab === 'journal') {
        const list = (st.journal || []).slice().reverse();
        h += list.length
          ? `<ul class="journal">${list.map(j => `<li><span class="jt">${esc(j.title)}</span>${j.floor ? `<span class="jf">${esc(j.floor)}</span>` : ''}<p>${esc(j.text)}</p></li>`).join('')}</ul>`
          : '<p class="empty">아직 기록한 단서가 없다. 문서와 흔적을 조사하면 여기에 남는다.</p>';
      } else if (this.menuTab === 'status') {
        const next = HE.PLAYER.expTable[st.lv];
        const fl = g.world.floors[st.floor];
        h += `<dl>
          <dt>환자 번호</dt><dd>412</dd>
          <dt>레벨</dt><dd>${st.lv}</dd>
          <dt>HP</dt><dd>${st.hp} / ${st.maxHp}</dd>
          <dt>경험치</dt><dd>${st.exp}${next != null ? ` (다음 레벨까지 ${next - st.exp})` : ''}</dd>
          <dt>위치</dt><dd>${esc(fl.id)} ${esc(fl.def.title)} · (${st.x}, ${st.y}) ${HE.DIR_KO[st.dir]}쪽</dd>
          <dt>걸음</dt><dd>${st.steps}</dd>
          <dt>전투</dt><dd>${st.battles}회</dd>
        </dl>
        <h3>능력치${st.statPoints ? ` <small>(남은 점수 ${st.statPoints} — 다음 전투가 끝나면 고른다)</small>` : ''}</h3>
        <dl class="stats">${HE.STATS.map(s => `<dt>${s.name} <b>${st.stats ? st.stats[s.id] : 1}</b></dt><dd>${esc(HE.statEffect(st, s.id))}</dd>`).join('')}</dl>
        <p class="muted">레벨이 오르면 최대 HP +${HE.PLAYER.hpPerLv}, 공격력 +${HE.PLAYER.atkPerLv}이 저절로 오르고, 능력치 ${HE.PLAYER.pointsPerLv}점을 직접 고른다. 도주는 속도와 운이 높을수록 잘 된다.</p>`;
      } else if (this.menuTab === 'options') {
        const o = this.options;
        h += `<h3>화면</h3>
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
          <label class="opt">전투 메시지
            <select id="opt-msg">${[['fast', '빠름'], ['normal', '보통'], ['slow', '느림'], ['manual', '누를 때까지']].map(([v, l]) => `<option value="${v}" ${o.msgSpeed === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          ${this.encOverride != null ? `<p class="muted">지금은 주소의 enc 값을 쓰고 있다 (${this.encModeOverride === 'symbol' ? '실루엣' : `랜덤 인카운트 배율 ${this.encOverride}배`}). 설정을 바꾸려면 주소에서 enc를 빼고 다시 열어 줘.</p>` : ''}
          <h3>소리</h3>
          <label class="opt"><input type="checkbox" id="opt-sound" ${o.sound ? 'checked' : ''}> 드론과 효과음</label>
          <h3>조작</h3>
          <p class="muted only-key">W/↑ 앞 · S/↓ 뒤 · A/← D/→ 회전 · Q/E 옆걸음 · Space/Enter 조사·확인 · M 지도 · Esc 메뉴 · 선택지는 숫자 키로도 고를 수 있다.</p>
          <p class="muted only-touch">아래 패드: 화살표로 걷고 돌기 · 가운데 버튼 조사·확인 · 선택지는 눌러서 고른다. 화면을 눌러도 대사가 넘어간다.</p>`;
      } else if (this.menuTab === 'record') {
        const has = g.saveStore.exists();
        h += `<p>기록은 간호사 스테이션 단말기나 공중전화 같은 곳에서만 남길 수 있다.</p>
          <div class="row">
            <button type="button" class="mbtn" id="m-load" ${has ? '' : 'disabled'}>마지막 기록 불러오기</button>
            <button type="button" class="mbtn warn" id="m-title">${this.confirmTitle ? '정말 처음 화면으로? 다시 누르면 이동' : '처음 화면으로'}</button>
          </div>
          <p class="muted">${has ? '저장된 기록이 있다.' : '아직 남긴 기록이 없다.'} 기록은 이 브라우저에만 저장된다.</p>
          ${this.playtestHtml(false)}`;
      }
      body.innerHTML = h;
      this.bindExport(body);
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
    }

    // ---------------------------------------------------------------- 키 처리 (소비했으면 true)
    handleKey(code) {
      if (this.overlayKey) return this.overlayKey(code);
      if (!this.el.menu.hidden) {
        if (code === 'Escape' || code === 'KeyI') { this.closeMenu(); return true; }
        return false;
      }
      if (this.modal) return this.modal.key(code);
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

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  HE.UI = UI;
})(typeof window !== 'undefined' ? window : globalThis);
