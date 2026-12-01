// WebAudio로 합성하는 임시 소리: 저주파 드론 + 효과음. 첫 사용자 입력 뒤에만 켠다.
(function (root) {
  'use strict';
  const HE = root.HE;

  // 층별 드론 기본 주파수 (Hz)
  const FLOOR_BASE = { '4F': 36.7, '3F': 41.2, '2F': 32.7, '1F': 49.0 };

  class Audio {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.mood = null;
      this.floor = null;
      this.dark = false;
    }

    init() {
      if (this.ctx || !this.enabled) return;
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch (e) { return; }
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(c.destination);
      // 노이즈 버퍼
      const len = c.sampleRate * 2;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // 드론: 살짝 어긋난 두 사인파 + 낮게 거른 노이즈 + 긴장 음
      this.drone = c.createGain();
      this.drone.gain.value = 0.0;
      this.drone.connect(this.master);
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
      this.drone.gain.setTargetAtTime(0.16, c.currentTime, 1.5);
      this.applyDrone();
    }

    setEnabled(v) {
      this.enabled = v;
      if (!this.ctx) { if (v) this.init(); return; }
      this.master.gain.setTargetAtTime(v ? 0.55 : 0, this.ctx.currentTime, 0.1);
    }

    setFloor(fid, dark) { this.floor = fid; this.dark = !!dark; this.applyDrone(); }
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
      node.connect(g); g.connect(this.master);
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

    play(name) {
      if (!this.ctx || !this.enabled) return;
      const t = this.ctx.currentTime + 0.01;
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
        case 'examine': this.noise(t, 0.03, 'highpass', 3000, 0.06); break;
        case 'battle':
          [110, 116.5, 155.6, 233].forEach(f => this.tone(t, f, 0.9, 'sawtooth', 0.07));
          this.noise(t, 0.5, 'lowpass', 900, 0.3);
          break;
        case 'hit': this.noise(t, 0.09, 'highpass', 1400, 0.3); this.tone(t, 200, 0.08, 'square', 0.06, 90); break;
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

  HE.Audio = Audio;
})(typeof window !== 'undefined' ? window : globalThis);
