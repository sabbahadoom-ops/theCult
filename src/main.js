// 부팅: 시나리오 읽기 → 렌더러·UI·입력 연결 → 타이틀.
(function (root) {
  'use strict';
  const HE = root.HE;
  const OPT_KEY = 'he-options-v1';

  function loadOptions() {
    const reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // encMode: 'symbol' = 떠도는 실루엣 (시험 중, 기본) | 'random' = 랜덤 인카운트 (encRate 배율)
    const def = { anim: !reduced, dither: true, wire: false, sound: true, encMode: 'symbol', encRate: 1, msgSpeed: 'normal', filter: 'none', hints: false };
    let o = def;
    try { o = Object.assign(def, JSON.parse(root.localStorage.getItem(OPT_KEY) || '{}')); } catch (e) { /* 기본값 */ }
    if (o.encounters === false && o.encRate === 1) o.encRate = 0;   // 예전 켬/끔 설정 호환
    delete o.encounters;
    return o;
  }
  function saveOptions(o) {
    try { root.localStorage.setItem(OPT_KEY, JSON.stringify(o)); } catch (e) { /* 저장 못 해도 진행 */ }
  }

  async function boot() {
    const doc = root.document;
    const ui = new HE.UI(doc);
    const params = new URLSearchParams(root.location.search);
    const base = (params.get('scenario') || root.HE_SCENARIO || 'hospital-escape').replace(/[^\w-]/g, '');
    let world;
    try {
      world = await HE.loadWorld(base);
    } catch (e) {
      ui.fatal(`시나리오(${base})를 읽지 못했다: ${e.message}\n파일을 직접 열었다면 저장소 폴더에서 "python3 -m http.server"를 실행한 뒤 http://localhost:8000 으로 접속하세요.`);
      return;
    }
    // 몬스터 그림은 기다리지 않는다 (읽는 동안은 임시 그림, 첫 전투 전에 끝난다)
    const artReady = HE.Art && HE.Art.load ? HE.Art.load(world, base) : Promise.resolve();
    const options = loadOptions();
    // 테스트 링크용: ?enc=symbol / 0 / 0.5 / 1 / 2 가 설정보다 우선한다 (저장하지 않음). 숫자는 랜덤 인카운트 배율.
    // claude.ai 링크에는 주소의 ?값이 전달되지 않으므로 #enc-symbol / #enc-0 / #enc-half / #enc-1 / #enc-2 도 받는다.
    const hashEnc = (root.location.hash.match(/^#enc-(symbol|0|half|1|2)$/) || [])[1];
    const encParam = params.get('enc') ?? (hashEnc === 'half' ? '0.5' : hashEnc);
    const encModeOverride = encParam === 'symbol' ? 'symbol' : encParam != null && encParam !== '' ? 'random' : null;
    const encOverride = encParam === 'symbol' ? 1
      : encParam != null && encParam !== '' && isFinite(Number(encParam)) ? Math.max(0, Math.min(4, Number(encParam))) : null;
    const encMode = encOverride != null ? encModeOverride : options.encMode;
    const playtest = new HE.Playtest('he-playtest-v1:' + base);
    // 컷씬 생략 (개발·시험용): ?skip 또는 #skip, 아니면 이 브라우저에 켜 둔 스위치 (S·K·I·P / 두 손가락 길게 — UI.toggleSkipCuts)
    let skipCuts = params.has('skip') || root.location.hash === '#skip';
    try { skipCuts = skipCuts || (root.localStorage && root.localStorage.getItem(HE.DEV_SKIP_KEY) === '1'); } catch (e) { /* 저장 막힘 */ }
    // 설정 메뉴에서 바뀔 수 있으므로 기록을 시작할 때 읽는다
    const ptMeta = () => ({
      scenario: base, encMode: encOverride != null ? encMode : options.encMode,
      encounterRate: encOverride ?? options.encRate, encFromUrl: encOverride != null,
      msgSpeed: options.msgSpeed, anim: options.anim, hints: !!options.hints,
      touch: !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches),
      viewport: `${root.innerWidth}x${root.innerHeight}`,
    });
    const audio = new HE.Audio();
    audio.enabled = options.sound;
    audio.load(world, base);   // 효과음 샘플 (기다리지 않는다 — 읽기 전에는 합성음)
    let playing = false;
    const game = new HE.Game(world, ui, {
      audio,
      animate: options.anim,
      encounterRate: encOverride ?? options.encRate,
      encMode,
      hints: !!options.hints,
      playtest,
      saveStore: HE.makeSaveStore('he-save-v1:' + base),
      skipCuts,
      onTitle: () => title(),
    });
    const renderer = new HE.Renderer(doc.getElementById('screen'), game);
    renderer.mode = options.wire ? 'wire' : 'raycast';
    renderer.dither = options.dither;
    renderer.filter = options.filter || 'none';   // 화면 필터 (시험 중, 기본은 끔)
    ui.attach({ game, renderer, audio, options, saveOptions, playtest, encOverride, encModeOverride, toTitle: () => title() });
    // 탭을 떠나 있는 동안은 플레이 시간에 넣지 않는다
    doc.addEventListener('visibilitychange', () => (doc.hidden ? playtest.pause() : playtest.resume()));
    HE.bindInput(ui, game, doc);
    root.__he = { game, renderer, ui, audio, world, artReady };

    let lastFrame = -1e9;
    const loop = t => {
      game.update(t);
      // 카메라·NPC가 움직이거나 전투 중이면 매 프레임, 가만히 있으면 30fps (깜빡임·문 애니메이션에는 충분)
      if (game.anim || game.inBattle || game.approachMoving(t) || t - lastFrame >= 33) {
        renderer.frame(t);
        lastFrame = t;
      }
      root.requestAnimationFrame(loop);
    };

    async function intro() {
      for (const line of world.sc.intro || []) await game.say(line);
    }

    async function title() {
      playing = false;
      if (!game.state || game.state.ended) game.newGame();
      playtest.pause();
      ui.titleMode(true);   // 뒤의 1인칭 화면이 비치지 않게
      const choice = await ui.title(game.saveStore.exists());
      audio.init();
      audio.setFloor(game.state.floor, false);
      // 프롤로그가 있으면 검은 막부터 바로 덮고 타이틀 바탕을 걷는다 (그 사이 병원 화면이 한 프레임도 보이지 않게)
      if (choice !== 'continue' && world.sc.prologue && !game.skipCuts) ui.veil(true, 0);
      ui.titleMode(false);
      if (choice === 'continue' && game.saveStore.exists()) {
        playtest.ensure(ptMeta());
        game.loadSaved();
        ui.toast('마지막 기록에서 이어간다.');
      } else {
        playtest.start(ptMeta());
        game.newGame();
        playing = true;
        await game.prologue();   // 일상 → 쓰러짐 (입력 없이 저절로)
        await intro();
      }
      playing = true;
    }

    // 미리보기 창이 갱신될 때 진행 상황을 이어받는다
    const hot = root.claude && root.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ state: playing && game.state && !game.state.ended ? game.serialize() : null }));
    const resumed = hot && hot.data && hot.data.state;
    game.newGame();
    root.requestAnimationFrame(loop);
    if (resumed && resumed.v === 1 && world.floors[resumed.floor]) {
      game.setState(resumed);
      playing = true;
    } else {
      title();
    }
  }

  const start = () => boot().catch(e => { console.error(e); });
  const hot = root.claude && root.claude.hot;
  if (hot && hot.ready) hot.ready(start);
  else if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start);
  else start();
})(typeof window !== 'undefined' ? window : globalThis);
