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

  HE.gainExp = function (state, exp) {
    const P = HE.PLAYER;
    const msgs = [];
    state.exp += exp;
    while (HE.levelForExp(state.exp) > state.lv) {
      state.lv++;
      state.maxHp += P.hpPerLv;
      state.hp += P.hpPerLv;
      state.atk += P.atkPerLv;
      msgs.push(`레벨이 올랐다! Lv ${state.lv} — 최대 HP +${P.hpPerLv}, 공격력 +${P.atkPerLv}`);
    }
    return msgs;
  };

  class Battle {
    constructor(game, enemyIds, boss) {
      this.game = game;
      this.rules = game.rules;
      this.state = game.state;
      this.rng = game.rng;
      this.boss = !!boss;
      const mons = game.world.sc.monsters;
      const counts = {};
      enemyIds.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
      const seen = {};
      this.enemies = enemyIds.map(id => {
        const def = mons[id];
        if (!def) throw new Error(`몬스터 ${id} 정의가 없다`);
        seen[id] = (seen[id] || 0) + 1;
        const suffix = counts[id] > 1 ? ' ' + 'ABCDEFG'[seen[id] - 1] : '';
        return { id, def, name: def.name + suffix, hp: def.hp, maxHp: def.hp, acts: 0, charging: false };
      });
      this.turn = 0;
      this.defending = false;
      this.result = null;
    }

    alive() { return this.enemies.filter(e => e.hp > 0); }
    canFlee() { return !this.boss; }

    log(text, kind) { return this.game.ui.battleLog(text, kind); }
    fx(kind, target) { this.game.ui.battleFx && this.game.ui.battleFx(kind, target); }

    async run() {
      const ui = this.game.ui;
      this.state.battles++;
      await ui.battleStart(this);
      const names = this.enemies.map(e => e.name).join(', ');
      await this.log(this.boss ? `${HE.josa(names, '이/가')} 앞을 가로막는다!` : `${HE.josa(names, '이/가')} 나타났다!`);
      for (;;) {
        this.turn++;
        this.defending = false;
        const cmd = await ui.battleCommand(this);
        const r = await this.playerAct(cmd);
        if (r === 'flee') return this.finish('flee');
        if (!this.alive().length) {
          await this.victory();
          return this.finish('win');
        }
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
      if (cmd.type === 'attack') {
        const e = this.enemies[cmd.target] && this.enemies[cmd.target].hp > 0 ? this.enemies[cmd.target] : this.alive()[0];
        if (!e) return null;
        let dmg = Math.max(1, st.atk + this.rng.int(-2, 2));
        const crit = this.rng() < 0.1;
        if (crit) dmg = Math.round(dmg * 1.5);
        e.hp = Math.max(0, e.hp - dmg);
        this.fx('hit', this.enemies.indexOf(e));
        await this.log(`${crit ? '급소를 노렸다! ' : ''}${e.name}에게 ${dmg}의 피해.`);
        if (e.hp <= 0) {
          this.fx('kill', this.enemies.indexOf(e));
          await this.log(`${HE.josa(e.name, '을/를')} 쓰러뜨렸다.`);
        }
      } else if (cmd.type === 'defend') {
        this.defending = true;
        await this.log('몸을 웅크리고 방어 자세를 취했다.');
      } else if (cmd.type === 'item') {
        const r = HE.useHealItem(this.rules, cmd.id);
        if (r.ok) this.fx('heal');
        await this.log(r.text);
      } else if (cmd.type === 'flee') {
        if (!this.canFlee()) {
          await this.log('도망칠 수 없다!');
        } else if (this.rng() < 0.6) {
          await this.log('간신히 도망쳤다.');
          return 'flee';
        } else {
          await this.log('도망치지 못했다!');
        }
      }
      return null;
    }

    async enemyAct(e) {
      const st = this.state;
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
      let dmg = Math.max(1, Math.round((e.def.atk + this.rng.int(-1, 2)) * mult));
      if (this.defending) dmg = Math.ceil(dmg / 2);
      st.hp = Math.max(0, st.hp - dmg);
      this.fx('hurt');
      await this.log(`${e.name}의 공격! ${dmg}의 피해${this.defending ? ' (방어)' : ''}.`, 'bad');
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
      const exp = this.enemies.reduce((s, e) => s + (e.def.exp || 0), 0);
      await this.log(exp > 0 ? `전투에서 살아남았다. 경험치 ${exp}.` : '전투에서 살아남았다.');
      for (const m of HE.gainExp(this.state, exp)) await this.log(m, 'good');
    }
  }

  HE.Battle = Battle;

  // 자동 전투 (테스트·헤드리스용): 위험하면 회복, 강공격 예고엔 방어, 나머지는 약한 적부터 공격
  HE.autoBattleCommand = function (battle) {
    const st = battle.state;
    const heals = HE.healItems(battle.rules).filter(id => !battle.rules.sc.items[id].revive);
    if (st.hp < st.maxHp * 0.4 && heals.length) {
      heals.sort((a, b) => battle.rules.sc.items[b].heal - battle.rules.sc.items[a].heal);
      return { type: 'item', id: heals[0] };
    }
    if (battle.alive().some(e => e.charging)) return { type: 'defend' };
    const alive = battle.alive();
    alive.sort((a, b) => a.hp - b.hp);
    return { type: 'attack', target: battle.enemies.indexOf(alive[0]) };
  };
})(typeof window !== 'undefined' ? window : globalThis);
