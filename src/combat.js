// 턴제 전투. 전투 사양이 정해지기 전의 최소 구현:
//   명령 = 공격 / 방어 / 아이템 / 도주(보스전 제외)
//   몬스터 데이터에 charge가 있으면 몇 턴마다 힘을 모았다가 강공격 (예고 → 방어로 대응)
//   쓰러질 때 아드레날린(revive)이 있으면 자동으로 사용
// UI는 game.ui.battleStart / battleCommand / battleLog / battleFx / battleEnd 훅으로만 접근한다.
(function (root) {
  'use strict';
  const HE = root.HE;

  HE.healItems = function (rules) {
    const items = rules.sc.items;
    return Object.keys(rules.state.items)
      .filter(id => items[id] && items[id].kind === 'heal' && rules.count(id) > 0);
  };

  // 회복 아이템 사용 (필드·전투 공용). 결과 문구를 돌려준다.
  HE.useHealItem = function (rules, id) {
    const st = rules.state;
    const def = rules.sc.items[id];
    if (!def || def.kind !== 'heal' || !rules.hasItem(id)) return { ok: false, text: '쓸 수 없다.' };
    if (st.hp >= st.maxHp) return { ok: false, text: '지금은 상처가 없다.' };
    const before = st.hp;
    st.hp = def.heal === 'full' ? st.maxHp : Math.min(st.maxHp, st.hp + def.heal);
    rules.take(id);
    return { ok: true, text: `${HE.josa(def.name, '을/를')} 사용했다. HP ${st.hp - before} 회복.` };
  };

  // ------------------------------------------------------------------ 무기와 속성
  // 장비: state.equip = { melee: 근접 무기 id | null, gun: 총 id | null }. 근접 칸이 비면 맨손(타격, 위력 0).
  // 몬스터: weak(약점 속성) ×1.5, resist(내성) ×0.25, 그 밖은 armor (악마 0.5 — 평범한 공격은 반쯤 흘려보낸다, 사람 1).
  const FIST = { id: null, name: '맨손', short: '맨손', slot: 'melee', type: 'blunt', power: 0 };
  HE.WEAK_MULT = 1.5;
  HE.RESIST_MULT = 0.25;
  HE.weapon = function (rules, slot) {
    const id = rules.state.equip && rules.state.equip[slot];
    const def = id && rules.sc.items[id];
    if (def && rules.hasItem(id)) return Object.assign({ id }, def);
    return slot === 'melee' ? FIST : null;
  };
  HE.meleeWeapons = rules => Object.keys(rules.state.items)
    .filter(id => { const d = rules.sc.items[id]; return d && d.kind === 'weapon' && d.slot === 'melee' && rules.hasItem(id); });
  HE.typeName = (rules, t) => (rules.sc.damageTypes && rules.sc.damageTypes[t]) || t;
  HE.typeMult = function (def, type) {
    if ((def.weak || []).includes(type)) return { mult: HE.WEAK_MULT, tag: 'weak' };
    if ((def.resist || []).includes(type)) return { mult: HE.RESIST_MULT, tag: 'resist' };
    const armor = def.armor != null ? def.armor : 1;
    return { mult: armor, tag: armor < 1 ? 'armor' : null };
  };
  // 한 번 칠 때의 평균 피해 어림 (봇의 판단과 테스트용). 고유 규칙의 상태(접시·목·굳음)도 반영한다.
  HE.expectedHit = function (battle, e, w, mode) {
    const st = battle.state, fx = HE.statFx(st);
    let d = ((mode === 'gun' ? fx.gunBase : st.atk) + w.power) * HE.typeMult(e.def, w.type).mult * (1 + fx.crit * 0.5);
    if (mode !== 'gun' && e.def.evadeMelee) d *= 1 - e.def.evadeMelee;
    return e.beh && e.beh.expect ? e.beh.expect(battle, e, d) : d;
  };

  HE.gainExp = function (state, exp) {
    const P = HE.PLAYER;
    const msgs = [];
    state.exp += exp;
    while (HE.levelForExp(state.exp) > state.lv) {
      state.lv++;
      state.maxHp += P.hpPerLv;
      state.hp += P.hpPerLv;
      state.statPoints = (state.statPoints || 0) + P.pointsPerLv;
      HE.syncAtk(state);
      msgs.push(`레벨이 올랐다! Lv ${state.lv} — 최대 HP +${P.hpPerLv}, 공격력 +${P.atkPerLv}, 능력치 +${P.pointsPerLv}점`);
    }
    return msgs;
  };

  class Battle {
    constructor(game, enemyIds, boss, opts = {}) {
      this.game = game;
      this.surprise = opts.surprise || null;   // 떠도는 것과 부딪힌 방향: 'player' 선제 | 'enemy' 기습
      this.rules = game.rules;
      this.state = game.state;
      this.rng = game.rng;
      this.boss = !!boss;
      const mons = game.world.sc.monsters;
      const counts = {};
      enemyIds.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
      const seen = {};
      this.introLines = [];
      this.bonusExp = 0;   // 규칙을 풀어 종류째 해결했을 때 (승리 경험치에 더한다)
      // 플레이어 레벨에 비례해 강해진다 (HE.PLAYER.enemyScale). 정의를 얕게 복사해 hp·atk만 바꾼다
      const lvK = Math.max(0, (game.state.lv || 1) - 1), es = HE.PLAYER.enemyScale || { hp: 0, atk: 0 };
      this.hpScale = 1 + es.hp * lvK;
      const kills = game.rules.totalKills();
      this.enemies = enemyIds.map(id => {
        const base = mons[id];
        if (!base) throw new Error(`몬스터 ${id} 정의가 없다`);
        let hp = Math.round(base.hp * this.hpScale), bloodHp = 0;
        // 피의 원 (보스): 그동안 쓰러뜨린 수만큼 원이 피를 머금어 더 단단해진다
        if (base.blood && kills > 0) {
          bloodHp = Math.min(base.blood.cap || 999, kills * (base.blood.hpPer || 0));
          hp += bloodHp;
          if (base.blood.text) this.introLines.push(base.blood.text.replace('{n}', kills));
        }
        const def = Object.assign({}, base, { hp, atk: Math.round(base.atk * (1 + es.atk * lvK)) });
        seen[id] = (seen[id] || 0) + 1;
        const suffix = counts[id] > 1 ? ' ' + 'ABCDEFG'[seen[id] - 1] : '';
        return { id, def, name: def.name + suffix, hp: def.hp, maxHp: def.hp, acts: 0, charging: false, bloodHp };
      });
      // 고유 규칙이 있는 몬스터 (scenario.json monsters.<id>.behavior)
      for (const e of this.enemies) {
        const b = e.def.behavior;
        if (b && HE.Behaviors[b.type]) { e.beh = HE.Behaviors[b.type]; e.beh.init(this, e, b); }
      }
      this.turn = 0;
      this.defending = false;
      this.result = null;
    }

    alive() { return this.enemies.filter(e => e.hp > 0); }
    canFlee() { return !this.boss && !this.alive().some(e => e.beh && (typeof e.beh.noFlee === 'function' ? e.beh.noFlee(e) : e.beh.noFlee)); }

    // 이번 턴에 고를 수 있는 명령. 고유 규칙이 명령을 더할 수 있다 (의례, 봉인 등).
    commands() {
      const list = [{ type: 'attack', label: '공격' }];   // 든 무기는 HUD에 보인다
      const gun = HE.weapon(this.rules, 'gun');
      if (gun) { const n = this.rules.count(gun.ammo); list.push({ type: 'shoot', label: `사격 ${n}`, disabled: n <= 0 }); }
      list.push({ type: 'defend', label: '방어' }, { type: 'observe', label: '관찰' });
      const next = this.nextMelee();
      if (next) list.push({ type: 'swap', label: '무기 교체' });
      for (const e of this.alive()) {
        if (!e.beh || !e.beh.commands) continue;
        for (const c of e.beh.commands(this, e)) if (!list.some(x => x.type === c.type)) list.push(c);  // 같은 몹 둘이면 한 번만
      }
      list.push({ type: 'item', label: '아이템' });
      list.push({ type: 'flee', label: '도주', disabled: !this.canFlee() });
      return list;
    }

    // 근접 무기가 둘 이상이면 다음 것 (한 턴 써서 바꿔 든다)
    nextMelee() {
      const ids = HE.meleeWeapons(this.rules);
      if (ids.length < 2) return null;
      const cur = this.state.equip && this.state.equip.melee;
      const id = ids[(ids.indexOf(cur) + 1) % ids.length];
      return Object.assign({ id }, this.rules.sc.items[id]);
    }

    // 무기로 한 번 친다. mode: 'melee' | 'gun'
    async strike(e, w, mode) {
      const st = this.state, fx = HE.statFx(st);
      const idx = this.enemies.indexOf(e);
      if (mode === 'melee' && e.def.evadeMelee && this.rng() < e.def.evadeMelee) {
        this.fx('miss', idx);
        await this.log((e.def.evadeText || '{name}가 공격을 피했다.').replace('{name}', e.name));
        return;
      }
      let dmg = Math.max(1, (mode === 'gun' ? fx.gunBase : st.atk) + w.power + this.rng.int(-2, 2));
      const crit = this.rng() < fx.crit;
      if (crit) dmg *= 1.5;
      const tm = HE.typeMult(e.def, w.type);
      const hit = e.beh && e.beh.onHit ? e.beh.onHit(this, e, dmg * tm.mult) : { dmg: dmg * tm.mult };
      if (hit.absorbed) {
        this.fx('absorb', idx);
        await this.log(hit.text, 'warn');
        return;
      }
      dmg = Math.max(1, Math.round(hit.dmg));
      e.hp = Math.max(0, e.hp - dmg);
      this.fx('hit', idx, { dmg, type: w.type, tag: tm.tag, crit, mode, lethal: e.hp <= 0 });
      const tag = tm.tag === 'weak' ? ' 약점을 찔렀다!' : tm.tag === 'resist' ? ' 거의 먹히지 않는다…' : '';
      await this.log(`${crit ? '급소를 노렸다! ' : ''}${hit.text ? hit.text + ' ' : ''}${e.name}에게 ${dmg}의 피해.${tag}`, tm.tag === 'weak' ? 'good' : null);
      if (tm.tag === 'armor' && !this.armorNoted && e.hp > 0) {
        this.armorNoted = true;
        await this.log('악마의 몸은 평범한 공격을 반쯤 흘려보낸다. 약점을 찾거나, 도망쳐야 한다.', 'warn');
      }
      if (e.hp <= 0) {
        this.fx('kill', idx);
        this.rules.addKill(e.id);   // 살생: 쓰러뜨린 것만 센다 (향·암호·증서·봉인은 아니다)
        await this.log(`${HE.josa(e.name, '을/를')} 쓰러뜨렸다.`);
      }
    }

    // 적 이름 옆에 붙일 상태 표시 (알아낸 경우에만)
    stateLabel(e) { return e.beh && e.beh.label ? e.beh.label(this, e) : null; }

    log(text, kind) { return this.game.ui.battleLog(text, kind); }
    // 단서(또는 관찰)로 규칙을 아는 몬스터는 지금 상태의 공략을 팝업으로 띄운다. 같은 문구는 한 번만.
    // 정답을 직접 알려 주므로 기본은 끔 — 설정 › 공략 힌트(game.hints)를 켰을 때만
    tip(e) {
      if (!this.game.hints) return;
      const text = e.beh && e.beh.tip ? e.beh.tip(this, e) : null;
      if (!text || text === this.lastTip) return;
      this.lastTip = text;
      this.game.ui.cluePop && this.game.ui.cluePop(text);
    }
    // 화면 연출: hit(공격이 맞음 {dmg, type, tag, crit, lethal: 이 한 방에 쓰러짐}) · miss · absorb · kill({pacified: 물러남, quiet: 연출 없음})
    //   · spell({fx: 'ritual' | 'seal'}) · hurt(내가 맞음 {dmg, special, defend, self: 스스로 치른 대가}) · dodge · heal
    fx(kind, target, info) { this.game.ui.battleFx && this.game.ui.battleFx(kind, target, info); }

    // opts.special: 악마의 주술 공격 (예고 뒤 강공격, 선공) — 마력이 줄인다
    async hurtPlayer(e, base, text, opts = {}) {
      const fx = HE.statFx(this.state);
      if (fx.evade > 0 && this.rng() < fx.evade) {
        this.fx('dodge');
        await this.log(`${text || `${e.name}의 공격!`} 몸을 비틀어 피했다.`, 'good');
        return;
      }
      let dmg = base * fx.dmgTaken * (opts.special ? 1 - fx.specialResist : 1);
      dmg = Math.max(1, Math.round(dmg));
      if (this.defending) dmg = Math.ceil(dmg / 2);
      this.state.hp = Math.max(0, this.state.hp - dmg);
      this.fx('hurt', null, { dmg, special: !!opts.special, defend: this.defending });
      await this.log(`${text || `${e.name}의 공격!`} ${dmg}의 피해${this.defending ? ' (방어)' : ''}.`, 'bad');
    }

    async run() {
      const ui = this.game.ui;
      this.state.battles++;
      await ui.battleStart(this);
      const names = this.enemies.map(e => e.name).join(', ');
      await this.log(this.boss ? `${HE.josa(names, '이/가')} 앞을 가로막는다!` : `${HE.josa(names, '이/가')} 나타났다!`);
      for (const t of this.introLines) await this.log(t, 'warn');
      // 동료의 한마디 (처음 만나는 종류일 때)
      const cl = this.game.companionBattleLine ? this.game.companionBattleLine(this.enemies.map(e => e.id)) : null;
      if (cl) await this.log(cl, 'voice');
      // 지혜: 처음 보는 악마의 규칙을 움직임만 보고 눈치챈다
      const fx = HE.statFx(this.state);
      if (fx.insight > 0) {
        const seen = new Set();
        for (const e of this.enemies) {
          if (seen.has(e.id) || !e.beh || !e.beh.known || e.beh.known(this, e)) continue;
          seen.add(e.id);
          if (this.rng() < fx.insight) { this.rules.learnMonster(e.id); await this.log(`${HE.josa(e.def.name, '의')} 움직임에서 규칙이 보인다. (지혜)`, 'good'); }
        }
      }
      const tipped = new Set();
      for (const e of this.enemies) if (!tipped.has(e.id)) { tipped.add(e.id); this.tip(e); }
      // 등 뒤를 잡혔다: 상대가 한 번씩 먼저 움직인다 (먼저 덮치는 몬스터의 선공 대신)
      if (this.surprise === 'enemy') {
        await this.log('등 뒤에서 덮쳐 왔다!', 'bad');
        for (const e of this.alive()) {
          await this.enemyAct(e);
          if (this.state.hp <= 0 && !(await this.tryRevive())) {
            await this.log('당신은 쓰러졌다…', 'bad');
            return this.finish('lose');
          }
        }
      } else if (this.surprise === 'player') {
        await this.log('상대는 아직 이쪽을 눈치채지 못했다. 먼저 움직인다.', 'good');
      }
      // 먼저 덮치는 몬스터 (온모라키). 뒤를 잡았거나 잡혔으면 없다
      for (const e of this.surprise ? [] : this.alive()) {
        if (!e.beh || !e.beh.ambush) continue;
        await e.beh.ambush(this, e);
        if (this.state.hp <= 0 && !(await this.tryRevive())) {
          await this.log('당신은 쓰러졌다…', 'bad');
          return this.finish('lose');
        }
      }
      for (;;) {
        this.turn++;
        this.defending = false;
        const cmd = await ui.battleCommand(this);
        const r = await this.playerAct(cmd);
        if (r === 'flee') return this.finish('flee');
        if (r === 'again') continue;   // 지혜: 관찰해도 턴이 지나가지 않았다
        if (!this.alive().length) {
          await this.victory();
          return this.finish('win');
        }
        if (this.turn === 1 && this.surprise === 'player') continue;   // 선제: 첫 차례는 상대가 움직이지 않는다
        for (const e of this.alive()) {
          await this.enemyAct(e);
          if (this.state.hp <= 0 && !(await this.tryRevive())) {
            await this.log('당신은 쓰러졌다…', 'bad');
            return this.finish('lose');
          }
        }
      }
    }

    async finish(result) {
      this.result = result;
      await this.game.ui.battleEnd(this, result);
      return result;
    }

    async playerAct(cmd) {
      const st = this.state;
      this.game.pt && this.game.pt('command', cmd.type);
      const blind = this.blind;   // 손전등에 눈이 부신 상태는 이번 차례까지만
      this.blind = null;
      if (cmd.type === 'attack' || cmd.type === 'shoot') {
        const e = this.enemies[cmd.target] && this.enemies[cmd.target].hp > 0 ? this.enemies[cmd.target] : this.alive()[0];
        if (!e) return null;
        if (blind && this.rng() < blind.miss) { this.fx('miss', this.enemies.indexOf(e)); await this.log(blind.text); return null; }
        if (cmd.type === 'shoot') {
          const gun = HE.weapon(this.rules, 'gun');
          if (!gun || !this.rules.hasItem(gun.ammo)) { await this.log('쏠 것이 없다.'); return null; }
          this.rules.take(gun.ammo, 1);
          await this.strike(e, gun, 'gun');
        } else {
          await this.strike(e, HE.weapon(this.rules, 'melee'), 'melee');
        }
      } else if (cmd.type === 'swap') {
        const next = this.nextMelee();
        if (next) { this.game.equip ? this.game.equip(next.id) : (st.equip.melee = next.id); await this.log(`${HE.josa(next.name, '을/를')} 바꿔 들었다.`); }
      } else if (cmd.type === 'defend') {
        this.defending = true;
        await this.log('몸을 웅크리고 방어 자세를 취했다.');
      } else if (cmd.type === 'observe') {
        // 한 턴을 써서 상대를 살핀다. 고유 규칙이 있으면 그 규칙에 대한 정보를 준다.
        const e = this.alive().find(x => x.beh) || this.alive()[0];
        if (!e) return null;
        const text = e.beh && e.beh.observe ? e.beh.observe(this, e) : genericObserve(e);
        await this.log(e.def.weakHint ? `${text} ${e.def.weakHint}` : text);
        const fo = HE.statFx(st).freeObserve;
        if (fo > 0 && this.rng() < fo) { await this.log('한눈에 꿰뚫어 봤다. 한 번 더 움직일 수 있다. (지혜)', 'good'); return 'again'; }
      } else if (cmd.type === 'item') {
        const r = HE.useHealItem(this.rules, cmd.id);
        if (r.ok) { this.fx('heal'); this.game.pt && this.game.pt('heal', 'battle'); }
        await this.log(r.text);
      } else if (cmd.type === 'flee') {
        if (!this.canFlee()) {
          await this.log('도망칠 수 없다!');
        } else if (this.rng() < 0.6 + HE.statFx(st).fleeBonus) {
          await this.log('간신히 도망쳤다.');
          return 'flee';
        } else {
          await this.log('도망치지 못했다!');
        }
      } else {
        // 고유 규칙이 더한 명령 (의례, 봉인 …)
        const e = this.alive().find(x => x.beh && x.beh.actions && x.beh.actions[cmd.type]);
        if (e) return e.beh.actions[cmd.type](this, e);
      }
      return null;
    }

    async enemyAct(e) {
      if (e.beh && e.beh.act) return e.beh.act(this, e);
      const ch = e.def.charge;
      let mult = 1;
      if (e.charging) {
        e.charging = false;
        mult = ch.mult || 2;
        await this.log(ch.releaseText || `${e.name}의 강력한 일격!`, 'bad');
      } else if (ch && (e.acts + 1) % ch.every === 0) {
        e.charging = true;
        e.acts++;
        await this.log(ch.text || `${HE.josa(e.name, '이/가')} 힘을 모으고 있다…`, 'warn');
        return;
      } else if (this.rng() < 0.08) {
        e.acts++;
        await this.log(`${e.name}의 공격은 빗나갔다.`);
        return;
      }
      e.acts++;
      await this.hurtPlayer(e, (e.def.atk + this.rng.int(-1, 2)) * mult, null, { special: mult > 1 });
    }

    async tryRevive() {
      const items = this.rules.sc.items;
      const id = Object.keys(items).find(k => items[k].revive && this.rules.hasItem(k));
      if (!id) return false;
      this.rules.take(id);
      this.state.hp = this.state.maxHp;
      this.fx('heal');
      await this.log(`쓰러지기 직전, ${HE.josa(items[id].name, '을/를')} 스스로 찔렀다! HP가 모두 회복됐다.`, 'warn');
      return true;
    }

    async victory() {
      const exp = Math.round(this.enemies.reduce((s, e) => s + (e.def.exp || 0) * (e.expMult != null ? e.expMult : 1), 0)) + this.bonusExp;
      await this.log(exp > 0 ? `전투에서 살아남았다. 경험치 ${exp}.` : '전투에서 살아남았다.');
      for (const m of HE.gainExp(this.state, exp)) await this.log(m, 'good');
    }
  }

  // 전투 중에 남기는 단서 (Game이 있으면 토스트·플레이 기록까지)
  function journal(b, entry) {
    if (b.game.addJournal) b.game.addJournal(entry);
    else b.rules.addJournal(entry, b.state.floor);
  }

  function genericObserve(e) {
    const r = e.hp / e.maxHp;
    const state = r > 0.7 ? '아직 멀쩡해 보인다.' : r > 0.35 ? '상처가 깊어 보인다.' : '곧 쓰러질 것 같다.';
    return `${e.def.observe ? e.def.observe + ' ' : ''}${HE.josa(e.name, '은/는')} ${state}`;
  }

  HE.Battle = Battle;

  // ------------------------------------------------------------------ 고유 규칙
  // 몬스터 데이터의 behavior.type 이름으로 고른다. 수치와 문구는 전부 데이터에 있다.
  HE.Behaviors = {};

  // SOLVE / COAGULA: 녹아 흐르는 상태와 돌처럼 굳는 상태를 번갈아 오간다.
  //   SOLVE   — 공격이 먹힌다. 둘째 턴에 힘을 모으고 셋째 턴에 강공격.
  //   COAGULA — 공격을 빨아들여 회복하고 다음 강공격이 세진다. 이때 의례를 쓰면 형체가 찢어진다(불균형).
  //   불균형   — 공격하지 못하고 받는 피해가 커진다. 조건을 갖추면 봉인할 수 있다.
  HE.Behaviors.solveCoagula = {
    init(b, e, p) {
      e.bs = { phase: 'solve', t: 0, boost: 0, observed: false, seen: {} };
      for (const m of p.mods || []) {
        if (!b.rules.cond(m.if)) continue;
        if (m.hp) { e.hp = e.maxHp = Math.round(m.hp * (b.hpScale || 1)) + (e.bloodHp || 0); }   // 레벨 비례·피의 원은 그대로 얹는다
        if (m.text) b.introLines.push(m.text);
      }
    },
    p(e) { return e.def.behavior; },
    artState(e) { return e.bs.phase; },   // 그림: monsters.<id>.images.solve / coagula / imbalance
    expect(b, e, d) { const ph = e.bs.phase; return ph === 'coagula' ? 0 : ph === 'imbalance' ? d * (this.p(e).imbalance.damageMult || 2) : d; },
    tip(b, e) { const t = this.known(b, e) && this.phase(e).tip; return t ? b.rules.sceneValue(t) : null; },
    phase(e) { return this.p(e)[e.bs.phase]; },
    left(e) { return this.phase(e).turns - e.bs.t; },
    // 관찰한 적이 있는 종류(다른 전투 포함)이거나 단서가 있으면 안다
    known(b, e) { const k = this.p(e).knowStates; return e.bs.observed || b.rules.knowsMonster(e.id) || !!(k && b.rules.cond(k)); },
    label(b, e) {
      if (!this.known(b, e)) return null;
      return `${this.phase(e).label} · ${this.left(e)}턴`;
    },
    commands(b, e) {
      const p = this.p(e), out = [];
      if (p.ritual && b.rules.cond(p.ritual.requires)) out.push({ type: 'ritual', label: p.ritual.label || '의례' });
      if (p.seal && e.bs.phase === 'imbalance' && b.rules.cond(p.seal.requires)) out.push({ type: 'seal', label: p.seal.label || '봉인' });
      return out;
    },
    observe(b, e) {
      e.bs.observed = true;
      b.rules.learnMonster(e.id);
      const ph = this.phase(e);
      e.bs.seen[e.bs.phase] = ph.observe;
      b.tip(e);
      const lines = Object.keys(e.bs.seen).map(k => `${this.p(e)[k].label}: ${e.bs.seen[k]}`);
      journal(b, { id: `observe_${e.id}`, topic: e.id, title: `관찰 — ${e.def.name}`, text: lines.join('\n') });
      return `${ph.observe} (${this.left(e)}턴 뒤 바뀔 것 같다)`;
    },
    onHit(b, e, dmg) {
      const p = this.p(e);
      if (e.bs.phase === 'coagula') {
        e.hp = Math.min(e.maxHp, e.hp + (p.coagula.absorbHeal || 0));
        e.bs.boost += p.coagula.absorbBoost || 0;
        return { absorbed: true, text: p.coagula.absorbText };
      }
      if (e.bs.phase === 'imbalance') return { dmg: Math.round(dmg * (p.imbalance.damageMult || 2)), text: p.imbalance.hitText };
      return { dmg };
    },
    actions: {
      async ritual(b, e) {
        const self = HE.Behaviors.solveCoagula, r = self.p(e).ritual;
        b.state.hp = Math.max(1, b.state.hp - Math.max(r.hpCost ? 1 : 0, (r.hpCost || 0) - HE.statFx(b.state).ritualDiscount));
        b.fx('hurt', null, { self: true });
        b.fx('spell', b.enemies.indexOf(e), { fx: 'ritual' });
        await b.log(r.text);
        if (e.bs.phase === 'coagula') {
          e.bs.phase = 'imbalance'; e.bs.t = 0; e.charging = false;
          b.tip(e);
          await b.log(r.successText, 'good');
        } else {
          await b.log(e.bs.phase === 'imbalance' ? r.againText : r.failText, 'warn');
        }
        return null;
      },
      async seal(b, e) {
        const s = HE.Behaviors.solveCoagula.p(e).seal;
        b.fx('spell', b.enemies.indexOf(e), { fx: 'seal' });
        await b.log(s.text, 'good');
        if (s.flag) b.rules.setFlag(s.flag);
        b.resolution = 'seal';
        e.hp = 0;
        b.fx('kill', b.enemies.indexOf(e), { quiet: true });
        return null;
      },
    },
    async act(b, e) {
      const p = this.p(e), s = e.bs;
      const atk = e.def.atk + b.rng.int(-1, 2);
      if (s.phase === 'solve') {
        if (s.t === 1) {
          e.charging = true;
          await b.log(p.solve.chargeText, 'warn');
        } else if (s.t === 2) {
          e.charging = false;
          const mult = (p.solve.chargeMult || 2) * (1 + s.boost);
          s.boost = 0;
          await b.hurtPlayer(e, atk * mult, p.solve.releaseText, { special: true });
        } else {
          await b.hurtPlayer(e, atk);
        }
      } else if (s.phase === 'coagula') {
        if (s.t === 0) await b.log(p.coagula.idleText || p.coagula.desc);
        else await b.hurtPlayer(e, atk * (p.coagula.atkMult || 0.5), p.coagula.attackText);
      } else {
        await b.log(p.imbalance.idleText);
      }
      s.t++;
      if (s.t >= this.phase(e).turns) {
        s.phase = s.phase === 'solve' ? 'coagula' : 'solve';
        s.t = 0;
        await b.log(this.phase(e).desc, 'warn');   // 바뀌는 모습은 단서가 없어도 보인다
        b.tip(e);
      }
    },
  };

  // 접시 (갓파): 머리 접시에 물이 있는 동안 자기 차례마다 상처가 아문다.
  //   인사 — 마주 보고 고개를 숙이면 따라 숙이다 물을 쏟는다. 그 턴은 공격하지 않고, 이후 재생이 멈추고 약해진다.
  //   인사는 단서(knowStates 조건)가 있으면 처음부터, 없으면 한 번 관찰하면 열린다. 같은 전투의 접시 몹 전부에 통한다.
  HE.Behaviors.plate = {
    init(b, e) { e.bs = { dry: false, observed: false, bowed: false }; },
    p(e) { return e.def.behavior; },
    artState(e) { return e.bs.dry ? 'dry' : 'full'; },   // 그림: monsters.<id>.images.dry (full이 없으면 기본 그림)
    expect(b, e, d) { const p = this.p(e); return e.bs.dry ? d * (p.dry.damageMult || 1) : Math.max(0, d - (p.regen || 0)); },
    tip(b, e) { const t = this.known(b, e) && this.p(e)[e.bs.dry ? 'dry' : 'full'].tip; return t ? b.rules.sceneValue(t) : null; },
    known(b, e) { const k = this.p(e).knowStates; return e.bs.observed || b.rules.knowsMonster(e.id) || !!(k && b.rules.cond(k)); },
    label(b, e) { return this.known(b, e) ? this.p(e)[e.bs.dry ? 'dry' : 'full'].label : null; },
    bowUnlocked(b) {
      return b.alive().some(x => x.beh === this && this.known(b, x));
    },
    commands(b, e) {
      const p = this.p(e), out = [];
      if (p.bow && !e.bs.dry && this.bowUnlocked(b)) out.push({ type: 'bow', label: p.bow.label || '인사' });
      // 접시가 마른 갓파에게서 증서를 받는다 (단서가 있어야) → 종류째 해결
      if (p.pledge && e.bs.dry && b.rules.cond(p.pledge.requires)) out.push({ type: 'pledge', label: p.pledge.label });
      return out;
    },
    observe(b, e) {
      for (const x of b.alive()) if (x.beh === this) { x.bs.observed = true; b.rules.learnMonster(x.id); }
      b.tip(e);
      const p = this.p(e);
      journal(b, { id: `observe_${e.id}`, topic: e.id, title: `관찰 — ${e.def.name}`, text: `${p.full.observe}\n${p.dry.observe}` });
      return p[e.bs.dry ? 'dry' : 'full'].observe;
    },
    onHit(b, e, dmg) {
      const d = this.p(e).dry;
      return e.bs.dry ? { dmg: Math.round(dmg * (d.damageMult || 1)) } : { dmg };
    },
    actions: {
      async bow(b) {
        const self = HE.Behaviors.plate;
        const targets = b.alive().filter(x => x.beh === self && !x.bs.dry);
        const p = targets.length ? self.p(targets[0]) : null;
        if (!p) { await b.log('아무도 따라 숙이지 않는다.'); return null; }
        await b.log(p.bow.text);
        for (const x of targets) {
          x.bs.dry = true; x.bs.bowed = true;
          await b.log(p.bow.spillText.replace('{name}', x.name), 'good');
        }
        b.tip(targets[0]);
        return null;
      },
      async pledge(b, e) {
        const self = HE.Behaviors.plate, pl = self.p(e).pledge;
        await b.log(pl.text);
        await resolveKind(b, e, self, pl);
        return null;
      },
    },
    async act(b, e) {
      const p = this.p(e), s = e.bs;
      if (s.bowed) { s.bowed = false; await b.log(p.bow.bowedText.replace('{name}', e.name)); return; }
      if (b.rng() < 0.08) await b.log(`${e.name}의 공격은 빗나갔다.`);
      else await b.hurtPlayer(e, (e.def.atk + b.rng.int(-1, 2)) * (s.dry ? (p.dry.atkMult || 1) : 1));
      if (!s.dry && e.hp < e.maxHp) {
        const before = e.hp;
        e.hp = Math.min(e.maxHp, e.hp + (p.regen || 0));
        await b.log(`${p.regenText.replace('{name}', e.name)} (HP +${e.hp - before})`, 'warn');
      }
    },
  };

  // 공통: 알아낸 규칙(단서·관찰·이전 전투) / 상태 표시 / 공략 팝업 / 관찰 기록
  function knownBy(b, e) { const k = e.def.behavior.knowStates; return e.bs.observed || b.rules.knowsMonster(e.id) || !!(k && b.rules.cond(k)); }
  function learnAll(b, self) { for (const x of b.alive()) if (x.beh === self) { x.bs.observed = true; b.rules.learnMonster(x.id); } }
  // 규칙을 풀어 종류째 해결: 이 전투의 같은 종류는 물러나고, 그 종류는 다시 나타나지 않는다 (Game.resolveSpecies)
  async function resolveKind(b, e, self, def) {
    await sendAway(b, self, def);
    if (b.rules.isResolved(e.id)) return;
    b.bonusExp += e.def.resolveExp || 0;
    (b.resolvedNow = b.resolvedNow || []).push(e.id);
    if (b.game.resolveSpecies) b.game.resolveSpecies(e.id, def.how);
    else b.rules.resolve(e.id, def.how);
    if (def.resolvedText) await b.log(def.resolvedText, 'good');
  }
  function sendAway(b, self, def) {   // 싸우지 않고 물러나게 한다 (향, 암호)
    return (async () => {
      const targets = b.alive().filter(x => x.beh === self);
      for (const x of targets) {
        x.hp = 0; x.pacified = true; x.expMult = def.expMult != null ? def.expMult : 0.5;
        b.fx('kill', b.enemies.indexOf(x), { pacified: true });
        await b.log(def.passText.replace('{name}', x.name), 'good');
      }
    })();
  }

  // 목 (로쿠로쿠비): every번째 차례마다 목을 늘이고(예고), 다음 차례에 머리 위에서 내리꽂는다.
  //   늘어난 목이 퇴로를 감고 있는 동안은 도망칠 수 없다.
  //   늘어난 동안 몸통은 무방비 — 그때 치면 피해가 커지고 목이 되돌아와 내리꽂기가 취소된다 (되돌아온 다음 차례는 휘청).
  HE.Behaviors.neck = {
    noFlee: e => e.bs.stretched,
    // 목이 나가 있는 동안 몸통을 숨긴다 (단서가 있어야) → 머리가 돌아갈 곳을 잃는다, 종류째 해결
    commands(b, e) {
      const h = this.p(e).hide;
      return h && e.bs.stretched && b.rules.cond(h.requires) ? [{ type: 'hide', label: h.label }] : [];
    },
    actions: {
      async hide(b, e) {
        const self = HE.Behaviors.neck, h = self.p(e).hide;
        await b.log(h.text);
        await resolveKind(b, e, self, h);
        return null;
      },
    },
    init(b, e) { e.bs = { n: 0, stretched: false, snapped: false, observed: false }; },
    expect(b, e, d) { return e.bs.stretched ? d * (this.p(e).stretched.damageMult || 2) : d; },
    p(e) { return e.def.behavior; },
    st(e) { return this.p(e)[e.bs.stretched ? 'stretched' : 'coiled']; },
    artState(e) { return e.bs.stretched ? 'stretched' : 'coiled'; },
    known(b, e) { return knownBy(b, e); },
    label(b, e) { return this.known(b, e) ? this.st(e).label : null; },
    tip(b, e) { const t = this.known(b, e) && this.st(e).tip; return t ? b.rules.sceneValue(t) : null; },
    observe(b, e) {
      learnAll(b, this);
      b.tip(e);
      const p = this.p(e);
      journal(b, { id: `observe_${e.id}`, topic: e.id, title: `관찰 — ${e.def.name}`, text: `${p.coiled.observe}\n${p.stretched.observe}` });
      return this.st(e).observe;
    },
    onHit(b, e, dmg) {
      if (!e.bs.stretched) return { dmg };
      const p = this.p(e);
      e.bs.stretched = false; e.bs.snapped = true; e.bs.n = 0;
      return { dmg: Math.round(dmg * (p.stretched.damageMult || 2)), text: p.snapText };
    },
    async act(b, e) {
      const p = this.p(e), s = e.bs;
      const atk = e.def.atk + b.rng.int(-1, 2);
      if (s.snapped) { s.snapped = false; await b.log(p.recoverText.replace('{name}', e.name)); return; }
      if (s.stretched) {
        s.stretched = false; s.n = 0;
        await b.hurtPlayer(e, atk * (p.lungeMult || 1.6), p.lungeText.replace('{name}', e.name), { special: true });
        return;
      }
      if (++s.n >= (p.every || 3)) {
        s.stretched = true;
        await b.log(p.stretchText.replace('{name}', e.name), 'warn');
        if (p.noFleeText) await b.log(p.noFleeText, 'warn');
        b.tip(e);
        return;
      }
      if (b.rng() < 0.08) await b.log(`${e.name}의 공격은 빗나갔다.`);
      else await b.hurtPlayer(e, atk);
    },
  };

  // 공양받지 못한 넋 (온모라키): 언제나 먼저 덮친다. 선향을 피우면 연기를 따라 사라진다.
  HE.Behaviors.unmourned = {
    init(b, e) { e.bs = { observed: false }; },
    p(e) { return e.def.behavior; },
    known(b, e) { return knownBy(b, e); },
    label(b, e) { return this.known(b, e) ? this.p(e).normal.label : null; },
    tip(b, e) { const t = this.known(b, e) && this.p(e).normal.tip; return t ? b.rules.sceneValue(t) : null; },
    async ambush(b, e) {
      const p = this.p(e);
      const dodge = HE.statFx(b.state).ambushDodge;
      if (dodge > 0 && b.rng() < dodge) { await b.log(`${HE.josa(e.name, '이/가')} 덮쳐 오는 기척을 먼저 알아채고 피했다. (속도)`, 'good'); return; }
      await b.hurtPlayer(e, (e.def.atk + b.rng.int(-1, 1)) * (p.ambushMult || 1), p.ambushText.replace('{name}', e.name), { special: true });
    },
    commands(b, e) {
      const pc = this.p(e).pacify;
      return pc && b.rules.cond(pc.requires) ? [{ type: 'pacify', label: pc.label }] : [];
    },
    observe(b, e) {
      learnAll(b, this);
      b.tip(e);
      journal(b, { id: `observe_${e.id}`, topic: e.id, title: `관찰 — ${e.def.name}`, text: this.p(e).normal.observe });
      return this.p(e).normal.observe;
    },
    actions: {
      async pacify(b, e) {
        const self = HE.Behaviors.unmourned, pc = self.p(e).pacify;
        if (pc.consume) b.rules.take(pc.consume, 1);
        await b.log(pc.text);
        await sendAway(b, self, pc);
        return null;
      },
    },
  };

  // 조직 경비원: every번째 차례마다 손전등을 비춘다 — 그다음 차례는 눈이 부셔 공격이 빗나가기 쉽고,
  //   경비원은 그 틈에 경봉을 세게 내리친다 (방어하면 반). 경비 교대 암호를 알면(단서) 길을 비켜 받을 수 있다.
  HE.Behaviors.guard = {
    init(b, e) { e.bs = { n: 0, observed: false }; },
    p(e) { return e.def.behavior; },
    known(b, e) { return knownBy(b, e); },
    label(b, e) { return this.known(b, e) ? this.p(e).normal.label : null; },
    tip(b, e) { const t = this.known(b, e) && this.p(e).normal.tip; return t ? b.rules.sceneValue(t) : null; },
    commands(b, e) {
      const c = this.p(e).code;
      return c && b.rules.cond(c.requires) ? [{ type: 'code', label: c.label }] : [];
    },
    observe(b, e) {
      learnAll(b, this);
      b.tip(e);
      journal(b, { id: `observe_${e.id}`, topic: e.id, title: `관찰 — ${e.def.name}`, text: this.p(e).normal.observe });
      return this.p(e).normal.observe;
    },
    async act(b, e) {
      const p = this.p(e), s = e.bs;
      const atk = e.def.atk + b.rng.int(-1, 2);
      if (s.flashed) {   // 눈이 부신 틈을 노린 일격
        s.flashed = false;
        await b.hurtPlayer(e, atk * (p.strikeMult || 1.8), p.strikeText.replace('{name}', e.name));
        return;
      }
      if (++s.n % (p.every || 3) === 0) {
        s.flashed = true;
        b.blind = { miss: p.blindMiss || 0.5, text: p.missText };
        await b.log(p.flashText.replace('{name}', e.name), 'warn');
        b.tip(e);
        return;
      }
      if (b.rng() < 0.08) await b.log(`${e.name}의 공격은 빗나갔다.`);
      else await b.hurtPlayer(e, atk);
    },
    actions: {
      async code(b, e) {
        const self = HE.Behaviors.guard, c = self.p(e).code;
        await b.log(c.text);
        if (c.resolve) await resolveKind(b, e, self, c);   // 암호가 통하면 경비원 전부가 같은 편으로 본다
        else await sendAway(b, self, c);
        return null;
      },
    },
  };

  // 자동 전투 (테스트·헤드리스용). blind면 고유 규칙을 모르는 사람처럼 공격만 한다.
  HE.autoBattleCommand = function (battle, opts = {}) {
    const st = battle.state;
    const items = battle.rules.sc.items;
    const cmds = battle.commands();
    const has = t => cmds.some(c => c.type === t && !c.disabled);
    const heals = HE.healItems(battle.rules).filter(id => !items[id].revive)
      .sort((a, b) => items[b].heal - items[a].heal);
    const alive = battle.alive();
    const boss = alive.find(e => e.beh && e.bs && e.bs.phase);
    if (!opts.blind && has('seal')) return { type: 'seal' };
    // noResolve: 종류째 해결은 쓰지 않고 싸워서 이기려는 플레이 (살생 루트 시뮬레이션용)
    if (!opts.blind && !opts.noResolve && has('pledge')) return { type: 'pledge' };
    if (!opts.blind && !opts.noResolve && has('hide')) return { type: 'hide' };
    if (!opts.blind && has('pacify')) return { type: 'pacify' };
    if (!opts.blind && has('code')) return { type: 'code' };
    // 접시 몹: 인사가 열려 있으면 인사, 아직 모르면 한 번 관찰 (blind면 그냥 공격)
    const plate = alive.find(e => e.beh === HE.Behaviors.plate && !e.bs.dry);
    if (plate && !opts.blind && st.hp >= st.maxHp * 0.4) {
      if (has('bow')) return { type: 'bow' };
      if (!plate.beh.known(battle, plate) && !opts.noObserve) return { type: 'observe' };
    }
    if (st.hp < st.maxHp * 0.4 && heals.length) return { type: 'item', id: heals[0] };
    if (alive.some(e => e.charging)) return { type: 'defend' };
    if (boss && boss.bs && !opts.blind && boss.bs.phase === 'coagula') {
      if (has('ritual') && st.hp > 15) return { type: 'ritual' };
      if (st.hp < st.maxHp - 25 && heals.length) return { type: 'item', id: heals[heals.length - 1] };
      return boss.beh.known(battle, boss) ? { type: 'defend' } : { type: 'observe' };
    }
    // 무기 고르기: 지금 든 근접 무기 / 바꿔 들 무기 / 사격 중 기대 피해가 가장 큰 것
    alive.sort((a, b) => a.hp - b.hp);
    const target = alive[0];
    const melee = HE.weapon(battle.rules, 'melee'), gun = HE.weapon(battle.rules, 'gun'), next = battle.nextMelee();
    const hitM = e => HE.expectedHit(battle, e, melee, 'melee');
    const hitG = e => (has('shoot') && gun ? HE.expectedHit(battle, e, gun, 'gun') : 0);
    const hitN = e => (next ? HE.expectedHit(battle, e, next, 'melee') : 0);
    const best = e => Math.max(hitM(e), hitG(e), hitN(e));
    // 이길 수 없는 싸움이면 도망친다 (약점을 못 찌르면 악마는 거의 쓰러지지 않는다)
    if (!opts.blind && !opts.noFlee && battle.canFlee()) {
      const turns = alive.reduce((t, e) => t + e.hp / Math.max(0.5, best(e)), 0);
      if (turns > (opts.fleeTurns || 6)) return { type: 'flee' };
    }
    if (!opts.blind && next && hitN(target) > hitM(target) * 1.4 && hitN(target) >= hitG(target)) return { type: 'swap' };
    if (!opts.blind && hitG(target) > hitM(target)) return { type: 'shoot', target: battle.enemies.indexOf(target) };
    return { type: 'attack', target: battle.enemies.indexOf(target) };
  };
})(typeof window !== 'undefined' ? window : globalThis);
