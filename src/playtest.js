// 플레이 테스트 기록. 세이브와 따로 저장해서, 죽고 불러와도 한 번의 테스트(세션)로 누적된다.
// "처음부터"를 누르면 새 세션. 엔딩·게임 오버 화면과 메뉴에서 요약을 보고 JSON으로 복사한다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const now = () => Date.now();

  class Playtest {
    constructor(key) {
      this.key = key;
      this.s = null;
      try { const raw = root.localStorage && root.localStorage.getItem(key); if (raw) this.s = JSON.parse(raw); } catch (e) { /* 저장소 막힘 */ }
      this.floorAt = null;      // 지금 층에 들어온 시각
      this.floor = null;
      this.battle = null;       // 진행 중인 전투 기록
    }

    // 새 세션 (처음부터)
    start(meta) {
      this.s = {
        v: 1,
        started: new Date().toISOString(),
        meta: meta || {},
        floors: {},             // 층 → { ms, steps, bumps, examines }
        totals: { steps: 0, bumps: 0, lockedBumps: 0, examines: 0, battles: 0, battleTurns: 0, fled: 0, deaths: 0, loads: 0, healsBattle: 0, healsField: 0 },
        commands: {},           // 전투 명령 → 횟수
        battles: [],            // { floor, enemies, boss, turns, result, hpStart, hpEnd, commands }
        clues: [],              // { id, title, floor, atMin }
        ending: null,
      };
      this.floorAt = null;
      this.persist();
    }

    ensure(meta) { if (!this.s) this.start(meta); }
    persist() { try { root.localStorage && root.localStorage.setItem(this.key, JSON.stringify(this.s)); } catch (e) { /* 메모리에만 */ } }
    minutes() { return this.s ? Math.round((now() - Date.parse(this.s.started)) / 600) / 100 : 0; }

    fl(fid) { return (this.s.floors[fid] = this.s.floors[fid] || { ms: 0, steps: 0, bumps: 0, examines: 0 }); }

    // 층에 머문 시간: 층이 바뀔 때와 기록을 꺼낼 때 정산한다
    enterFloor(fid) {
      if (!this.s) return;
      this.flushTime();
      this.floor = fid; this.floorAt = now();
      this.fl(fid);
      this.persist();
    }
    flushTime() {
      if (this.floor && this.floorAt != null) this.fl(this.floor).ms += now() - this.floorAt;
      this.floorAt = this.floor ? now() : null;
    }
    pause() { this.flushTime(); this.floorAt = null; this.persist(); }
    resume() { if (this.floor) this.floorAt = now(); }

    step(fid) { if (!this.s) return; this.fl(fid).steps++; this.s.totals.steps++; }
    bump(fid, reason) {
      if (!this.s) return;
      this.fl(fid).bumps++; this.s.totals.bumps++;
      if (reason === 'door') this.s.totals.lockedBumps++;
    }
    examine(fid) { if (!this.s) return; this.fl(fid).examines++; this.s.totals.examines++; this.persist(); }

    battleStart(fid, enemyIds, boss, hp) {
      if (!this.s) return;
      this.battle = { floor: fid, enemies: enemyIds.slice(), boss: !!boss, turns: 0, result: null, hpStart: hp, hpEnd: null, commands: {} };
      if (this.wanderHit !== undefined) { this.battle.wander = this.wanderHit || 'front'; this.wanderHit = undefined; }
    }
    // 떠도는 실루엣: alert(알아챔) · lost(놓침) · battle(부딪힘, surprise 'player' 선제 | 'enemy' 기습 | null)
    wander(kind, fid, party, surprise) {
      if (!this.s) return;
      const w = this.s.wander = this.s.wander || { alert: 0, lost: 0, battle: 0, player: 0, enemy: 0 };
      if (kind in w) w[kind]++;
      if (kind === 'battle') { if (surprise) w[surprise]++; this.wanderHit = surprise || null; }
      this.persist();
    }
    command(type) {
      if (!this.s) return;
      this.s.commands[type] = (this.s.commands[type] || 0) + 1;
      if (this.battle) { this.battle.turns++; this.battle.commands[type] = (this.battle.commands[type] || 0) + 1; }
    }
    battleEnd(result, hp, extra) {
      if (!this.s || !this.battle) return;
      Object.assign(this.battle, { result, hpEnd: hp }, extra || {});
      this.s.battles.push(this.battle);
      this.s.totals.battles++;
      this.s.totals.battleTurns += this.battle.turns;
      if (result === 'flee') this.s.totals.fled++;
      this.battle = null;
      this.persist();
    }
    // 공략 힌트를 켜고 끈 기록 (켠 적이 있으면 그 세션은 따로 본다)
    hintsToggled(on) { if (!this.s) return; (this.s.hints = this.s.hints || []).push({ on, atMin: this.minutes() }); this.persist(); }
    // 종류째 해결 · 동료
    resolve(id, how, fid) { if (!this.s) return; (this.s.resolved = this.s.resolved || []).push({ id, how, floor: fid, atMin: this.minutes() }); this.persist(); }
    companion(key) { if (!this.s) return; this.s.companionLines = (this.s.companionLines || 0) + 1; }
    companionHeal(n) { if (!this.s) return; this.s.companionHeal = (this.s.companionHeal || 0) + n; this.persist(); }
    stat(id) { if (!this.s) return; (this.s.stats = this.s.stats || []).push(id); this.persist(); }
    heal(where) { if (!this.s) return; this.s.totals[where === 'battle' ? 'healsBattle' : 'healsField']++; this.persist(); }
    clue(entry, fid) {
      if (!this.s || this.s.clues.some(c => c.id === entry.id)) return;
      this.s.clues.push({ id: entry.id, title: entry.title || entry.id, floor: fid || null, atMin: this.minutes() });
      this.persist();
    }
    death() { if (!this.s) return; this.s.totals.deaths++; this.persist(); }
    load() { if (!this.s) return; this.s.totals.loads++; this.persist(); }
    ending(id, info) {
      if (!this.s) return;
      this.flushTime();
      this.s.ending = Object.assign({ id, atMin: this.minutes() }, info || {});
      this.persist();
    }

    // 내보낼 기록 (시간 정산 포함)
    snapshot() {
      if (!this.s) return null;
      this.flushTime();
      this.persist();
      const out = JSON.parse(JSON.stringify(this.s));
      out.minutes = this.minutes();
      for (const f of Object.values(out.floors)) f.min = Math.round(f.ms / 600) / 100;
      return out;
    }

    // 화면용 요약 줄. names: 몬스터 id → 이름
    summary(names = {}) {
      const s = this.snapshot();
      if (!s) return [];
      const t = s.totals;
      const floors = Object.entries(s.floors).map(([f, v]) => `${f} ${v.min}분`).join(' · ');
      const boss = s.battles.filter(b => b.boss).map(b => `${b.enemies.map(id => names[id] || id).join('+')} ${b.result === 'win' ? '승리' : b.result === 'lose' ? '패배' : '도주'} ${b.turns}턴${b.resolution ? ` (${RES_KO[b.resolution] || b.resolution})` : ''}`).join(', ');
      return [
        ['플레이 시간', `${s.minutes}분`],
        ['층별 시간', floors || '-'],
        ['걸음 · 막힘', `${t.steps}걸음 · 벽/문에 막힘 ${t.bumps}회 (잠긴 문 ${t.lockedBumps})`],
        ['조사', `${t.examines}회 · 단서 ${s.clues.length}개`],
        ['전투', `${t.battles}회 · ${t.battleTurns}턴 · 도주 ${t.fled}`],
        ['해결', (s.resolved || []).map(r => `${names[r.id] || r.id}(${r.how})`).join(', ') || '-'],
        ['떠도는 것', s.wander ? `부딪힘 ${s.wander.battle} (선제 ${s.wander.player} · 기습 ${s.wander.enemy}) · 알아챔 ${s.wander.alert} · 따돌림 ${s.wander.lost}` : '-'],
        ['명령', Object.entries(s.commands).map(([k, v]) => `${CMD_KO[k] || k} ${v}`).join(' · ') || '-'],
        ['회복약', `전투 중 ${t.healsBattle} · 전투 밖 ${t.healsField}`],
        ['게임 오버 · 불러오기', `${t.deaths} · ${t.loads}`],
        ['보스', boss || '-'],
      ];
    }
  }

  const RES_KO = { seal: '봉인' };
  const CMD_KO = { attack: '공격', shoot: '사격', swap: '무기 교체', defend: '방어', observe: '관찰', item: '아이템', flee: '도주', ritual: '의례', seal: '봉인', bow: '인사', pacify: '향', code: '암호', pledge: '증서', hide: '몸통 숨기기' };
  HE.Playtest = Playtest;
})(typeof window !== 'undefined' ? window : globalThis);
