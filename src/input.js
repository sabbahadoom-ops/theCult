// 키보드와 터치 패드. 화면 카드·메뉴·대사창이 먼저 키를 받고, 남은 키만 이동·조사로 간다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const ACTIONS = {
    ArrowUp: 'fwd', KeyW: 'fwd',
    ArrowDown: 'back', KeyS: 'back',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    KeyQ: 'strafeL', KeyE: 'strafeR',
    Space: 'examine', Enter: 'examine', NumpadEnter: 'examine', KeyF: 'examine',
  };
  const NAV = new Set(['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS']);

  HE.bindInput = function (ui, game, doc) {
    doc = doc || root.document;
    const onKey = (code, repeat) => {
      if (ui.modalActive()) {
        if (repeat && !NAV.has(code) && !ui.overlayKey) return true; // 확인 키를 누르고 있어도 대사가 줄줄이 넘어가지 않게
        return ui.handleKey(code);
      }
      if (ui.handleKey(code)) return true;
      const a = ACTIONS[code];
      if (!a) return false;
      game.input(a, repeat);
      return true;
    };

    doc.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
      const inMenu = !ui.el.menu.hidden;
      if (typing && e.code !== 'Escape') return;
      if (inMenu && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Tab')) return; // 메뉴 안 버튼은 브라우저 기본 동작
      if (onKey(e.code, e.repeat)) e.preventDefault();
    });

    // 컷씬 생략 비밀 스위치 (터치): 두 손가락을 1.2초 가만히 누르고 있으면 켜고 끈다 (키보드는 S·K·I·P — UI.secretKey)
    let twoHold = null, twoAt = null;
    const twoStop = () => { clearTimeout(twoHold); twoHold = null; twoAt = null; };
    doc.addEventListener('touchstart', e => {
      twoStop();
      if (e.touches.length !== 2) return;
      twoAt = [...e.touches].map(t => [t.clientX, t.clientY]);
      twoHold = setTimeout(() => { twoStop(); ui.toggleSkipCuts(); }, 1200);
    }, { passive: true });
    doc.addEventListener('touchmove', e => {
      if (!twoAt) return;
      if (e.touches.length !== 2 || [...e.touches].some((t, i) => Math.hypot(t.clientX - twoAt[i][0], t.clientY - twoAt[i][1]) > 30)) twoStop();
    }, { passive: true });
    doc.addEventListener('touchend', twoStop, { passive: true });
    doc.addEventListener('touchcancel', twoStop, { passive: true });

    // 터치 패드: 이동 버튼은 누르고 있으면 반복
    const pad = doc.getElementById('pad');
    if (!pad) return;
    let holdTimer = null;
    const stop = btn => {
      clearInterval(holdTimer); holdTimer = null;
      if (btn) btn.classList.remove('down');
    };
    pad.addEventListener('pointerdown', e => {
      const btn = e.target.closest('button[data-key]');
      if (!btn) return;
      e.preventDefault();
      if (!ui.el.menu.hidden) return;
      btn.classList.add('down');
      const code = btn.dataset.key;
      ui.audio && ui.audio.init();
      onKey(code, false);
      stop();
      if (btn.hasAttribute('data-hold')) holdTimer = setInterval(() => onKey(code, true), 210);
      const up = () => { stop(btn); btn.removeEventListener('pointerup', up); btn.removeEventListener('pointerleave', up); btn.removeEventListener('pointercancel', up); };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointerleave', up);
      btn.addEventListener('pointercancel', up);
    });
    pad.addEventListener('contextmenu', e => e.preventDefault());
  };
})(typeof window !== 'undefined' ? window : globalThis);
