// 부팅: 시나리오 읽기 → 렌더러·UI·입력 연결 → 타이틀.
(function (root) {
  'use strict';
  const HE = root.HE;
  const OPT_KEY = 'he-options-v1';

  function loadOptions() {
    const reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const def = { anim: !reduced, dither: true, wire: false, sound: true, encounters: true };
    try { return Object.assign(def, JSON.parse(root.localStorage.getItem(OPT_KEY) || '{}')); } catch (e) { return def; }
  }
  function saveOptions(o) {
    try { root.localStorage.setItem(OPT_KEY, JSON.stringify(o)); } catch (e) { /* 저장 못 해도 진행 */ }
  }

  async function boot() {
    const doc = root.document;
    const ui = new HE.UI(doc);
    const params = new URLSearchParams(root.location.search);
    const base = (params.get('scenario') || 'hospital-escape').replace(/[^\w-]/g, '');
    let world;
    try {
      world = await HE.loadWorld(base);
    } catch (e) {
      ui.fatal(`시나리오(${base})를 읽지 못했다: ${e.message}\n파일을 직접 열었다면 저장소 폴더에서 "python3 -m http.server"를 실행한 뒤 http://localhost:8000 으로 접속하세요.`);
      return;
    }
    const options = loadOptions();
    const audio = new HE.Audio();
    audio.enabled = options.sound;
    let playing = false;
    const game = new HE.Game(world, ui, {
      audio,
      animate: options.anim,
      encounters: options.encounters,
      saveStore: HE.makeSaveStore('he-save-v1:' + base),
      onTitle: () => title(),
    });
    const renderer = new HE.Renderer(doc.getElementById('screen'), game);
    renderer.mode = options.wire ? 'wire' : 'raycast';
    renderer.dither = options.dither;
    ui.attach({ game, renderer, audio, options, saveOptions, toTitle: () => title() });
    HE.bindInput(ui, game, doc);
    root.__he = { game, renderer, ui, audio, world };

    let lastFrame = -1e9;
    const loop = t => {
      game.update(t);
      // 카메라가 움직이거나 전투 중이면 매 프레임, 가만히 있으면 30fps (깜빡임·문 애니메이션에는 충분)
      if (game.anim || game.inBattle || t - lastFrame >= 33) {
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
      const choice = await ui.title(game.saveStore.exists());
      audio.init();
      audio.setFloor(game.state.floor, false);
      if (choice === 'continue' && game.loadSaved()) {
        ui.toast('마지막 기록에서 이어간다.');
      } else {
        game.newGame();
        playing = true;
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
