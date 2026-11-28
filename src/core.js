// 공통 상수와 도구. 모든 모듈은 전역 HE 네임스페이스에 붙는다 (브라우저: window, Node 테스트: globalThis).
(function (root) {
  'use strict';
  const HE = root.HE = root.HE || {};

  HE.DIRS = ['N', 'E', 'S', 'W'];
  HE.DV = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
  HE.DIR_KO = { N: '북', E: '동', S: '남', W: '서' };
  HE.dirIndex = d => HE.DIRS.indexOf(d);
  HE.turnDir = (d, n) => HE.DIRS[(((HE.dirIndex(d) + n) % 4) + 4) % 4];
  HE.opposite = d => HE.turnDir(d, 2);

  // 엔진 설정값. 설계 노트 8장의 초기값을 따른다.
  HE.CONFIG = {
    WIDTH: 320,
    HEIGHT: 220,
    F: 160,              // 가로 FOV 약 90도
    HW: 0.34375,         // 벽 높이의 절반 (눈높이 기준)
    CAMERA_OFFSET: 0.3,  // 칸 중심에서 뒤로 물러난 거리
    MOVE_MS: 190,
    TURN_MS: 160,
    DOOR_MS: 220,
    ENCOUNTER_COOLDOWN: 4, // 전투 직후 이만큼 걷는 동안은 랜덤 인카운트 없음
  };

  // 플레이어 기본 능력치. 전투 사양 확정 전 임시값.
  HE.PLAYER = {
    baseHp: 50,
    baseAtk: 7,
    hpPerLv: 8,
    atkPerLv: 2,
    expTable: [0, 10, 25, 45, 70, 100, 140, 190], // 레벨 n이 되려면 expTable[n-1] 이상
  };

  // mulberry32 — 시드 재현 가능한 난수
  HE.makeRng = function (seed) {
    let s = seed >>> 0;
    const rng = function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    rng.getState = () => s;
    rng.setState = v => { s = v >>> 0; };
    rng.int = (a, b) => a + Math.floor(rng() * (b - a + 1));
    rng.pick = arr => arr[Math.floor(rng() * arr.length)];
    return rng;
  };

  HE.hash3 = function (a, b, c) {
    let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791);
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
    return (h ^ (h >>> 15)) >>> 0;
  };

  HE.strHash = function (str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };

  HE.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  HE.lerp = (a, b, t) => a + (b - a) * t;

  HE.hexToRgb = function (hex) {
    if (!hex) return [255, 255, 255];
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  HE.isEventLetter = ch => /^[A-Za-z]$/.test(ch) && ch !== 'X';

  // 전투 메시지가 자동으로 넘어가기까지의 시간(ms). 'manual'이면 누를 때까지 기다린다(null).
  HE.logDelay = function (text, speed, anim) {
    if (speed === 'manual') return null;
    const len = String(text).length;
    if (speed === 'fast') return 300 + Math.min(400, len * 8);
    if (speed === 'slow') return 1200 + Math.min(1400, len * 35);
    return (anim === false ? 500 : 750) + Math.min(900, len * 22);
  };

  // 한국어 조사: HE.josa('갓파', '이/가') → '갓파가'
  const DIGIT_BATCHIM = { 0: true, 1: true, 3: true, 6: true, 7: true, 8: true };
  HE.hasBatchim = function (word) {
    const s = String(word).replace(/[\s)\]」』"'.]+$/, '');
    const ch = s.charAt(s.length - 1);
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
    if (/[0-9]/.test(ch)) return !!DIGIT_BATCHIM[ch];
    return /[lmnr]/i.test(ch);
  };
  HE.josa = function (word, pair) {
    const [a, b] = pair.split('/');
    return word + (HE.hasBatchim(word) ? a : b);
  };
})(typeof window !== 'undefined' ? window : globalThis);
