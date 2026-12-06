// 소리: 합성한 저주파 드론 + 효과음. 첫 사용자 입력 뒤에만 켠다.
// 효과음은 data/sfx.json의 샘플(itch.io CC0 팩)을 쓰고, 없거나 못 읽으면 여기서 합성한다.
(function (root) {
  'use strict';
  const HE = root.HE;

  // 층별 드론 기본 주파수 (Hz)
  const FLOOR_BASE = { '4F': 36.7, '3F': 41.2, '2F': 32.7, '1F': 49.0 };
  // 맞았을 때 먹먹함 (muffle): 첫 타격음(at초)은 그대로 두고, 그 뒤 hold초 동안 freq Hz 아래만 들리게 했다가 release초에 걸쳐 되돌린다
  const MUFFLE = {
    normal: { freq: 420, at: 0.03, hold: 0.2, release: 0.4 },
    big: { freq: 260, at: 0.03, hold: 0.32, release: 0.6 },     // 주술 강공격
    light: { freq: 900, at: 0.03, hold: 0.12, release: 0.3 },   // 방어 중 · 데미지 바닥
  };
  // 큰 타격 때 배경 드론 누르기 (duck): depth배로 순간 내렸다가 hold초 뒤 release초에 걸쳐 되돌린다
  const DUCK = {
    short: { depth: 0.15, hold: 0.12, release: 0.5 },   // 급소 · 약점 · 보스를 칠 때
    long: { depth: 0.05, hold: 0.22, release: 0.8 },    // 마지막 일격
  };

  class Audio {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.mood = null;
      this.floor = null;
      this.dark = false;
      this.samples = {};   // 이름 → { gain, vary, raw: [ArrayBuffer], buffers: [AudioBuffer] }
      this.lowHp = 0;      // 낮은 HP 정도 (심장 박동)
      this.beats = [];     // 최근에 잡아 둔 심장 박동 시각 (performance.now 기준 ms) — 렌더러가 화면 맥박을 맞춘다
    }

    // 효과음 샘플을 받아 둔다 (부팅 때, 기다리지 않는다). 디코드는 소리를 켤 때(init) — AudioContext가 그때 생긴다.
    // 단일 파일 빌드는 HE_BUNDLE.sounds에 data URI로 들어 있다.
    load(world, base) {
      const bundled = (root.HE_BUNDLE && root.HE_BUNDLE.sounds) || {};
      const jobs = [];
      for (const [name, d] of Object.entries((world && world.sfx) || {})) {
        if (!d || !Array.isArray(d.files)) continue;
        const e = this.samples[name] = { gain: d.gain ?? 0.5, vary: d.vary || 0, raw: [], buffers: [] };
        for (const path of d.files) {
          const got = bundled[path] ? Promise.resolve(fromDataUri(bundled[path]))
            : root.fetch(`${base}/${path}`).then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); });
          jobs.push(got.then(ab => { e.raw.push(ab); if (this.ctx) this.decodeAll(); })
            .catch(err => console.warn(`효과음 ${path}을 읽지 못해 합성음을 쓴다: ${err.message}`)));
        }
      }
      return Promise.all(jobs);
    }

    decodeAll() {
      for (const e of Object.values(this.samples)) {
        while (e.raw.length) {
          const ab = e.raw.pop();
          // 옛 Safari는 콜백 방식만 된다. 실패하면 그 이름은 합성음으로 남는다
          try {
            const p = this.ctx.decodeAudioData(ab, buf => e.buffers.push(buf), () => {});
            if (p && p.catch) p.catch(() => {});
          } catch (err) { /* 무시 */ }
        }
      }
    }

    // 소리를 내보낼 곳. opt: { pan: -1 왼쪽 ~ 1 오른쪽, gain: 크기 배율, behind: 등 뒤라 먹먹하게, out: 보낼 노드 }
    route(opt) {
      const c = this.ctx;
      let out = (opt && opt.out) || this.master;
      if (!opt) return out;
      if (opt.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = HE.clamp(opt.pan, -1, 1); p.connect(out); out = p; }
      if (opt.behind) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.connect(out); out = f; }
      if (opt.gain != null && opt.gain !== 1) { const g = c.createGain(); g.gain.value = opt.gain; g.connect(out); out = g; }
      return out;
    }

    // 샘플이 있으면 재생하고 true. vary: 칠 때마다 높낮이를 조금씩 흔든다 (발소리·타격이 똑같이 들리지 않게)
    // delay: 몇 초 뒤에 낼지 (드론을 누른 빈자리에 타격음이 떨어지게). opt: route 참고
    playSample(name, delay = 0, opt) {
      const e = this.samples[name];
      if (!e || !e.buffers.length) return false;
      const c = this.ctx, src = c.createBufferSource();
      src.buffer = e.buffers[(Math.random() * e.buffers.length) | 0];
      if (e.vary) src.playbackRate.value = 1 + (Math.random() * 2 - 1) * e.vary;
      const g = c.createGain();
      g.gain.value = e.gain;
      src.connect(g); g.connect(this.route(opt));
      src.start(c.currentTime + 0.005 + delay);
      return true;
    }

    init() {
      if (this.ctx || !this.enabled) return;
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch (e) { return; }
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 0.55;
      // 맞았을 때 먹먹하게 하는 필터. 평소에는 나이퀴스트까지 열어 두어 소리가 그대로 지나간다
      this.lp = c.createBiquadFilter();
      this.lp.type = 'lowpass';
      this.lp.frequency.value = c.sampleRate / 2;
      this.lp.Q.value = -3;   // dB — 울림 없이 (버터워스 정도)
      this.master.connect(this.lp);
      this.lp.connect(c.destination);
      // 배경(드론) 버스: 큰 타격 때 잠깐 누른다 (duck)
      this.bg = c.createGain();
      this.bg.connect(this.master);
      // 노이즈 버퍼
      const len = c.sampleRate * 2;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // 드론: 살짝 어긋난 두 사인파 + 낮게 거른 노이즈 + 긴장 음
      this.drone = c.createGain();
      this.drone.gain.value = 0.0;
      this.drone.connect(this.bg);
      this.osc1 = c.createOscillator(); this.osc2 = c.createOscillator(); this.osc3 = c.createOscillator();
      this.osc1.type = 'sine'; this.osc2.type = 'sine'; this.osc3.type = 'triangle';
      const g3 = c.createGain(); g3.gain.value = 0; this.tensionGain = g3;
      this.osc1.connect(this.drone); this.osc2.connect(this.drone);
      this.osc3.connect(g3); g3.connect(this.drone);
      const n = c.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
      this.droneFilter = c.createBiquadFilter(); this.droneFilter.type = 'lowpass'; this.droneFilter.frequency.value = 220;
      const ng = c.createGain(); ng.gain.value = 0.5; this.noiseGain = ng;
      n.connect(this.droneFilter); this.droneFilter.connect(ng); ng.connect(this.drone);
      [this.osc1, this.osc2, this.osc3, n].forEach(o => o.start());
      this.drone.gain.setTargetAtTime(this.hushed ? 0 : 0.16, c.currentTime, 1.5);
      this.applyDrone();
      this.decodeAll();
      // 심장 박동 버스 (낮은 HP). 드론 누르기는 받지 않고 먹먹함은 받는다
      this.hb = c.createGain();
      this.hb.gain.value = 0;
      this.hb.connect(this.master);
      this.setLowHp(this.lowHp);
    }

    setEnabled(v) {
      this.enabled = v;
      if (!this.ctx) { if (v) this.init(); return; }
      this.master.gain.setTargetAtTime(v ? 0.55 : 0, this.ctx.currentTime, 0.1);
    }

    // 맞았을 때: 첫 타격음은 또렷하게 두고, 그 뒤를 잠깐 먹먹하게(저음만) 했다가 서서히 되돌린다. kind: normal | big | light
    muffle(kind) {
      if (!this.ctx) return;
      const p = MUFFLE[kind] || MUFFLE.normal, c = this.ctx, f = this.lp.frequency;
      const t = c.currentTime, top = c.sampleRate / 2;
      const t1 = t + p.at, t2 = t1 + 0.025, t3 = t2 + p.hold, t4 = t3 + p.release;
      const v = Math.min(top, Math.max(10, f.value));   // 앞의 먹먹함이 덜 풀렸으면 거기서 이어 간다
      f.cancelScheduledValues(t);
      f.setValueAtTime(v, t);
      f.setValueAtTime(v, t1);
      f.exponentialRampToValueAtTime(p.freq, t2);
      f.setValueAtTime(p.freq, t3);
      f.exponentialRampToValueAtTime(top, t4);   // 귀에 고르게 들리도록 주파수 비율로 되돌린다
    }

    // 큰 타격: 배경 드론을 순간 눌렀다가 되돌린다. 부르는 쪽은 타격음을 DUCK_LEAD초 늦게 내서 빈자리에 떨어지게 한다.
    // kind: short | long
    duck(kind) {
      if (!this.ctx) return;
      const p = DUCK[kind] || DUCK.short, g = this.bg.gain, t = this.ctx.currentTime;
      const v = g.value;
      g.cancelScheduledValues(t);
      g.setValueAtTime(v, t);
      g.setTargetAtTime(p.depth, t, 0.006);
      g.setTargetAtTime(1, t + p.hold, p.release / 4);
    }

    setFloor(fid, dark) { this.floor = fid; this.dark = !!dark; this.applyDrone(); }
    // 병원 드론을 끈다 (프롤로그 — 아직 병원이 아니다). 끄면 천천히 되돌아온다
    hush(on) {
      this.hushed = !!on;
      if (this.ctx) this.drone.gain.setTargetAtTime(on ? 0 : 0.16, this.ctx.currentTime, on ? 0.05 : 1.5);
    }
    setMood(m) { this.mood = m; this.applyDrone(); }

    applyDrone() {
      const c = this.ctx;
      if (!c) return;
      const t = c.currentTime;
      const base = FLOOR_BASE[this.floor] || 40;
      this.osc1.frequency.setTargetAtTime(base, t, 0.8);
      this.osc2.frequency.setTargetAtTime(base * 1.012, t, 0.8);
      this.osc3.frequency.setTargetAtTime(base * (this.mood === 'boss' ? 2.83 : 2.12), t, 0.5);
      this.tensionGain.gain.setTargetAtTime(this.mood ? (this.mood === 'boss' ? 0.5 : 0.25) : 0, t, 0.4);
      this.droneFilter.frequency.setTargetAtTime(this.dark ? 110 : 240, t, 0.6);
      this.noiseGain.gain.setTargetAtTime(this.dark ? 0.9 : 0.45, t, 0.6);
    }

    // ---------------------------------------------------------------- 효과음
    env(node, t, a, peak, dec) {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
      node.connect(g); g.connect(this.out || this.master);
      return g;
    }
    noise(t, dur, type, freq, peak, q = 1) {
      const c = this.ctx;
      const s = c.createBufferSource(); s.buffer = this.noiseBuf;
      s.playbackRate.value = 0.6 + Math.random() * 0.8;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      s.connect(f);
      this.env(f, t, 0.005, peak, dur);
      s.start(t, Math.random()); s.stop(t + dur + 0.1);
      return f;
    }
    tone(t, freq, dur, type = 'sine', peak = 0.2, slideTo) {
      const c = this.ctx;
      const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      this.env(o, t, 0.01, peak, dur);
      o.start(t); o.stop(t + dur + 0.1);
    }

    // name: 'hit:slash'처럼 세부 이름이면 그 샘플 → 앞부분('hit') 샘플 → 앞부분 합성음 순서로 찾는다. delay: 몇 초 뒤에
    // opt: { pan, gain, behind } — 떠도는 것의 소리를 그 방향에서 들리게 (route)
    play(name, delay = 0, opt) {
      if (!this.ctx || !this.enabled) return;
      if (this.playSample(name, delay, opt)) return;
      const head = name.split(':')[0];
      if (head !== name && this.playSample(head, delay, opt)) return;
      this.synth(head, delay, opt);
    }

    synth(name, delay = 0, opt) {
      this.out = opt ? this.route(opt) : null;   // env가 여기로 보낸다
      try { this.synthAt(name, this.ctx.currentTime + 0.01 + delay); } finally { this.out = null; }
    }

    // ---------------------------------------------------------------- 심장 박동 (낮은 HP)
    // level 0~1 (HE.lowHpLevel). 0보다 크면 박동을 미리 잡아 두는 타이머가 돌고, 낮을수록 빠르고 크다
    setLowHp(level) {
      this.lowHp = level || 0;
      const c = this.ctx;
      if (!c || !this.hb) return;
      this.hb.gain.setTargetAtTime(this.lowHp > 0 ? 0.35 + 0.5 * this.lowHp : 0, c.currentTime, this.lowHp > 0 ? 0.3 : 0.6);
      if (this.lowHp > 0 && !this.hbTimer) {
        this.nextBeat = c.currentTime + 0.15;
        this.hbTimer = root.setInterval(() => this.hbTick(), 50);
      }
    }
    hbTick() {
      const c = this.ctx;
      if (!c || !(this.lowHp > 0)) { root.clearInterval(this.hbTimer); this.hbTimer = null; return; }
      while (this.nextBeat < c.currentTime + 0.2) {
        const t = Math.max(this.nextBeat, c.currentTime + 0.01);
        this.beatAt(t);
        this.beats.push(root.performance.now() + (t - c.currentTime) * 1000);
        if (this.beats.length > 4) this.beats.shift();
        this.nextBeat = t + 60 / HE.heartBpm(this.lowHp);
      }
    }
    // 쿵-쿵 한 번. data/sfx.json에 heartbeat가 있으면 그 샘플, 없으면 합성 (낮은 사인 + 둔탁한 노이즈)
    beatAt(t) {
      const c = this.ctx, e = this.samples.heartbeat;
      if (e && e.buffers.length) {
        const src = c.createBufferSource(), g = c.createGain();
        src.buffer = e.buffers[0]; g.gain.value = e.gain;
        src.connect(g); g.connect(this.hb); src.start(t);
        return;
      }
      this.out = this.hb;
      try {
        for (const [dt, k] of [[0, 1], [0.15, 0.62]]) {
          const o = c.createOscillator(); o.type = 'sine';
          o.frequency.setValueAtTime(68, t + dt); o.frequency.exponentialRampToValueAtTime(40, t + dt + 0.12);
          this.env(o, t + dt, 0.012, 0.9 * k, 0.17);
          o.start(t + dt); o.stop(t + dt + 0.25);
          this.noise(t + dt, 0.06, 'lowpass', 240, 0.4 * k);
        }
      } finally { this.out = null; }
    }

    synthAt(name, t) {
      switch (name) {
        case 'step': this.noise(t, 0.07, 'bandpass', 260 + Math.random() * 160, 0.35, 1.2); break;
        case 'bump': this.tone(t, 70, 0.14, 'sine', 0.35); this.noise(t, 0.08, 'lowpass', 300, 0.25); break;
        case 'door': this.noise(t, 0.05, 'highpass', 2000, 0.15); { const f = this.noise(t + 0.03, 0.3, 'bandpass', 700, 0.25, 2); f.frequency.exponentialRampToValueAtTime(260, t + 0.3); } break;
        case 'locked': this.tone(t, 180, 0.04, 'square', 0.08); this.tone(t + 0.08, 160, 0.04, 'square', 0.08); break;
        case 'unlock': this.tone(t, 900, 0.04, 'square', 0.06); this.tone(t + 0.07, 1400, 0.05, 'square', 0.06); this.noise(t + 0.1, 0.12, 'highpass', 1500, 0.1); break;
        case 'shutter': for (let i = 0; i < 12; i++) this.noise(t + i * 0.045, 0.04, 'bandpass', 1200, 0.18, 3); break;
        case 'stairs': for (let i = 0; i < 5; i++) this.noise(t + i * 0.13, 0.07, 'bandpass', 300, 0.3, 1.2); break;
        case 'elevator': this.tone(t, 90, 1.2, 'sawtooth', 0.04, 130); this.tone(t + 1.1, 880, 0.9, 'sine', 0.12); this.tone(t + 1.1, 1320, 0.9, 'sine', 0.06); break;
        case 'item': this.tone(t, 660, 0.12, 'triangle', 0.12); this.tone(t + 0.09, 990, 0.18, 'triangle', 0.1); break;
        case 'save': [523, 659, 784].forEach((f, i) => this.tone(t + i * 0.12, f, 0.9, 'sine', 0.08)); break;
        case 'switch': this.tone(t, 90, 0.3, 'sine', 0.3); this.noise(t, 0.12, 'lowpass', 500, 0.3); this.tone(t + 0.2, 120, 1.2, 'sawtooth', 0.03, 240); break;
        case 'alert': this.tone(t, 196, 0.7, 'sawtooth', 0.045, 150); this.tone(t, 208, 0.7, 'sawtooth', 0.04, 156); this.noise(t, 0.4, 'bandpass', 500, 0.12, 4); break;   // 떠도는 것이 알아챘다
        case 'examine': case 'cursor': this.noise(t, 0.03, 'highpass', 3000, 0.06); break;
        case 'clue': this.tone(t, 330, 0.5, 'sine', 0.08, 300); this.tone(t + 0.12, 494, 0.7, 'sine', 0.06); break;   // 새 단서
        case 'flashback':   // 회상에 들어갈 때: 높게 번지는 바람 소리와 내려앉는 두 음
          this.noise(t, 0.9, 'bandpass', 2600, 0.1, 0.7);
          this.tone(t, 1320, 1.0, 'sine', 0.05, 660); this.tone(t + 0.04, 990, 1.0, 'sine', 0.04, 495);
          break;
        case 'flashback_end': this.tone(t, 330, 0.7, 'sine', 0.05, 165); this.noise(t, 0.5, 'lowpass', 700, 0.08); break;   // 회상에서 나올 때
        case 'monitor': this.tone(t, 1000, 0.12, 'sine', 0.09); break;   // 수술실 심전도 비프 (회상)
        case 'tinnitus': {   // 이명 (프롤로그): 가늘고 높은 소리가 천천히 차올라 길게 남는다
          const o = this.ctx.createOscillator(), g = this.ctx.createGain();
          o.type = 'sine'; o.frequency.setValueAtTime(5600, t); o.frequency.exponentialRampToValueAtTime(5200, t + 5);
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 1.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 5.5);
          o.connect(g); g.connect(this.out || this.master); o.start(t); o.stop(t + 5.6);
          break;
        }
        case 'thud': this.tone(t, 64, 0.5, 'sine', 0.4, 38); this.noise(t, 0.25, 'lowpass', 380, 0.35); break;   // 쓰러짐 (프롤로그)
        case 'siren':   // 아주 멀리서 울리는 사이렌 (프롤로그): 두 음이 오가며 먹먹하게
          for (let i = 0; i < 4; i++) { this.tone(t + i * 0.9, 740, 0.45, 'triangle', 0.018, 700); this.tone(t + i * 0.9 + 0.45, 590, 0.45, 'triangle', 0.016, 560); }
          break;
        case 'power': this.tone(t, 90, 0.3, 'sine', 0.3); this.noise(t, 0.12, 'lowpass', 500, 0.3); this.tone(t + 0.2, 120, 1.2, 'sawtooth', 0.03, 240); break;   // 발전기
        case 'battle':
          [110, 116.5, 155.6, 233].forEach(f => this.tone(t, f, 0.9, 'sawtooth', 0.07));
          this.noise(t, 0.5, 'lowpass', 900, 0.3);
          break;
        case 'hit': case 'absorb': this.noise(t, 0.09, 'highpass', 1400, 0.3); this.tone(t, 200, 0.08, 'square', 0.06, 90); break;
        case 'resist': this.tone(t, 1200, 0.25, 'triangle', 0.05, 900); break;
        case 'crit': this.noise(t, 0.14, 'highpass', 1100, 0.45); this.tone(t, 320, 0.12, 'square', 0.09, 70); this.tone(t + 0.05, 900, 0.1, 'triangle', 0.06, 300); break;   // 급소·약점
        case 'hurt': this.tone(t, 60, 0.25, 'sine', 0.45); this.noise(t, 0.15, 'lowpass', 600, 0.35); break;
        case 'heal': this.tone(t, 440, 0.4, 'sine', 0.1, 880); break;
        case 'spell': this.tone(t, 147, 1.1, 'sawtooth', 0.05, 98); this.tone(t, 220, 1.1, 'triangle', 0.07, 233); this.noise(t + 0.1, 0.8, 'bandpass', 900, 0.08, 6); break;   // 의례·봉인
        case 'purify': [784, 988, 1175].forEach((f, i) => this.tone(t + i * 0.07, f, 0.8, 'sine', 0.05)); break;   // 물러남 (향·암호·증서·숨기기)
        case 'win': [392, 523, 659].forEach((f, i) => this.tone(t + i * 0.1, f, 0.5, 'triangle', 0.08)); break;
        case 'death': this.tone(t, 110, 2.2, 'sawtooth', 0.12, 30); break;
        default: break;
      }
    }
  }

  function fromDataUri(uri) {
    const bin = root.atob(uri.slice(uri.indexOf(',') + 1));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8.buffer;
  }

  Audio.DUCK_LEAD = 0.025;   // 드론을 누른 뒤 타격음까지 (초). 소리가 비는 건 느껴지고 늦은 줄은 모를 만큼
  HE.Audio = Audio;
})(typeof window !== 'undefined' ? window : globalThis);
