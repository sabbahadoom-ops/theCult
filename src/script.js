// 이벤트 명령 해석기. README "엔진 사양"의 명령을 그대로 실행한다.
// game 쪽에 say/choose/battle/teleport 같은 비동기 훅이 있으면 된다 (브라우저 Game, 테스트용 헤드리스 Game 모두).
(function (root) {
  'use strict';
  const HE = root.HE;

  // 도주·엔딩 등으로 스크립트를 중간에 멈춘다 (오류 아님)
  class ScriptAbort extends Error {
    constructor(reason) { super(reason); this.reason = reason; }
  }
  class GameOver extends Error {
    constructor() { super('game over'); }
  }
  HE.ScriptAbort = ScriptAbort;
  HE.GameOver = GameOver;

  async function run(game, cmds, ctx) {
    for (const c of cmds || []) await step(game, c, ctx);
  }

  async function step(game, c, ctx) {
    const R = game.rules;
    if ('text' in c) {
      await game.say(c.text);
    } else if ('if' in c) {
      await run(game, R.cond(c.if, ctx) ? c.then : c.else, ctx);
    } else if ('choice' in c) {
      const opts = c.choice.options;
      const i = await game.choose(c.choice.prompt, opts.map(o => o.label), { cancel: cancelIndex(opts) });
      if (opts[i]) await run(game, opts[i].do, ctx);
    } else if ('give' in c) {
      let n = c.count || 1;
      // 운: 회복약(되살리는 것은 빼고)을 하나 더 찾을 때가 있다
      const def = R.sc.items[c.give];
      const luck = def && def.kind === 'heal' && !def.revive && game.state && game.rng ? HE.statFx(game.state).extraFind : 0;
      const bonus = luck > 0 && game.rng() < luck;
      if (bonus) n++;
      R.give(c.give, n);
      game.onGive && game.onGive(c.give, n);
      if (bonus) game.toast('운 좋게 하나 더 찾았다.');
    } else if ('take' in c) {
      R.take(c.take, c.count || 1);
      game.onStateChange && game.onStateChange('item', c.take);
    } else if ('setFlag' in c) {
      R.setFlag(c.setFlag, ctx.floor);
      game.onStateChange && game.onStateChange('flag', c.setFlag);
    } else if ('clearFlag' in c) {
      R.clearFlag(c.clearFlag, ctx.floor);
      game.onStateChange && game.onStateChange('flag', c.clearFlag);
    } else if ('journal' in c) {
      // 단서 기록: { id, title, text }. 같은 id면 내용만 고친다. 층 표시는 지금 서 있는 층 (계단 이벤트가 순간이동한 뒤 남기는 기록은 도착한 층)
      const entry = game.state && c.journal.text ? Object.assign({}, c.journal, { text: HE.profileText(c.journal.text, game.state) }) : c.journal;   // {name} 등 — 환자 기록
      const added = R.addJournal(entry, (game.state && game.state.floor) || ctx.floor);
      game.onJournal && game.onJournal(entry, added);
    } else if ('setSelf' in c) {
      R.setSelf(ctx.floor, ctx.letter, c.setSelf);
    } else if ('setObjectState' in c) {
      R.setObjectState(ctx.floor, ctx.letter, c.setObjectState);
      // 열면 플레이어를 향한 면 하나만 열린다 (서랍·상자는 한쪽으로 열린다)
      if (c.setObjectState === 'open' && game.state && !R.objectFace(ctx.floor, ctx.letter)) R.setObjectFace(ctx.floor, ctx.letter, HE.opposite(game.state.dir));
      game.onStateChange && game.onStateChange('object', c.setObjectState);
    } else if ('battle' in c) {
      const r = await game.battle(c.battle.enemies, !!c.battle.boss);
      if (r === 'lose') throw new GameOver();
      if (r === 'flee') throw new ScriptAbort('flee');
    } else if ('resolve' in c) {
      // 규칙을 풀어 몬스터 종류째 해결 (전투 밖: 온모라키 공양). { monster, how }
      await game.resolveSpecies(c.resolve.monster, c.resolve.how, { exp: true });
    } else if ('heal' in c) {
      game.healAll();
    } else if ('save' in c) {
      // true: 단말기·공중전화에서 고른 기록 / "auto": 처음 막히기 쉬운 곳 앞의 자동 기록 (알림만 띄운다)
      await game.save();
      if (c.save === 'auto' && game.toast) game.toast('여기까지 자동으로 기록했다.');
    } else if ('teleport' in c) {
      const t = c.teleport;
      await game.teleport(t.floor, t.at, t.dir);
    } else if ('elevatorMenu' in c) {
      await game.elevator(c.elevatorMenu);
    } else if ('flashback' in c) {
      // 회상 컷씬: { "flashback": "장면" }이 1인칭 화면 대신 회상 장면을 켜고, { "flashback": false }가 끈다.
      //   그 사이의 대사는 '기억'으로 뜨고, 한 줄 넘어갈 때마다 장면이 한 단계씩 바뀐다 (scenes.js)
      if (game.flashback) await game.flashback(c.flashback);
    } else if ('chart' in c) {
      // 환자 기록 차트: 이름·성별을 적는다 (회상 속 수술 준비). 그 뒤 대사의 {name} {sex}가 이것으로 바뀐다
      if (game.chart) await game.chart(c.chart);
    } else if ('sfx' in c) {
      // 효과음 하나 (data/sfx.json의 이름, 없으면 합성음): 발전기 "power" 등
      game.sfx(c.sfx);
    } else if ('ending' in c) {
      await game.ending(c.ending);
      throw new ScriptAbort('ending');
    } else {
      console.warn('알 수 없는 명령', c);
    }
  }

  // "그만둔다"처럼 아무것도 하지 않는 마지막 선택지는 취소 키로 고를 수 있게 한다
  function cancelIndex(opts) {
    const last = opts.length - 1;
    return last >= 0 && opts[last].do && opts[last].do.length === 0 ? last : -1;
  }

  HE.runScript = run;
})(typeof window !== 'undefined' ? window : globalThis);
