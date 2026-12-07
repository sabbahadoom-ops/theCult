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
    WALL_HALF: 0.08,     // 그릴 때 벽 두께의 절반 (칸 단위). 이동·충돌은 경계선 그대로, 그림만 두껍게 (0이면 예전처럼 얇은 판)
    CAMERA_OFFSET: 0.3,  // 칸 중심에서 뒤로 물러난 거리
    MOVE_MS: 190,
    TURN_MS: 160,
    DOOR_MS: 220,
    HITSTOP_MS: [0, 60, 120],   // 역경직: 보통 / 급소·약점 / 마지막 일격 — 그동안 적이 굳고 문구가 늦게 뜬다
    ENCOUNTER_COOLDOWN: 4, // 전투 직후 이만큼 걷는 동안은 랜덤 인카운트 없음
  };

  // 회상 컷씬(flashback 명령)의 장면 전환: 화면 전체가 천천히 검게 꺼지고(FADE_OUT) 잠깐 머문 뒤(HOLD) 다음 화면이 떠오른다(FADE_IN).
  //   회상에 들어갈 때, 회상 속 그림이 바뀔 때, 회상에서 나올 때. 건너뛸 수 없다 (ms)
  HE.FLASH_FADE_OUT_MS = 900;
  HE.FLASH_HOLD_MS = 350;
  HE.FLASH_FADE_IN_MS = 1100;
  HE.DEV_SKIP_KEY = 'he-dev-skip';   // 컷씬 생략 스위치를 기억하는 localStorage 키 (UI.toggleSkipCuts, 개발·시험용)
  HE.FLASH_ART_WAIT_MS = 8000;   // 회상을 열 때 그 장면 그림이 다 읽힐 때까지 검은 화면에서 기다리는 최대 시간
  // 저절로 넘어가는 대사(프롤로그 — 회상 정의의 auto)가 떠 있는 시간: 읽을 만큼, 글자 수에 따라
  HE.autoLineMs = text => Math.max(2800, Math.min(7500, 1700 + 95 * String(text || '').length));
  // 처음 몇 번만 알려 주는 것: 조사 힌트에 키 이름("[Space]")은 물건을 이만큼 조사하기 전까지 (키보드만, UI.hintKey)
  HE.HINT_KEY_UNTIL = 3;
  // 전투 명령 중 기본(공격·사격·방어·관찰·교체·아이템·도주)이 아닌 것은 처음 써 보기 전까지 '새' 표시 (state.usedCmds, UI.battleCommand)
  HE.BASIC_CMDS = new Set(['attack', 'shoot', 'defend', 'observe', 'swap', 'item', 'flee']);

  // 환자 기록 (chart 명령으로 적는 이름·성별, state.profile). 대사의 {name} {sex}가 이것으로 바뀐다
  HE.SEX_KO = { M: '남성', F: '여성', U: '성별 미상' };   // 차트의 성별: 남·여·미상 (고르지 않고 적어도 미상)
  HE.cleanProfile = function (p) {
    p = p || {};
    const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 12);
    return { name, sex: HE.SEX_KO[p.sex] ? p.sex : null };
  };
  HE.profileText = function (text, st) {
    if (typeof text !== 'string' || text.indexOf('{') < 0) return text;
    const p = (st && st.profile) || {};
    return text.replace(/\{(name|sex)\}/g, (_, k) => k === 'name' ? (p.name || '이름 미상') : (HE.SEX_KO[p.sex] || '성별 미상'));
  };

  // 플레이어 기본 능력치. 전투 사양 확정 전 임시값.
  HE.PLAYER = {
    baseHp: 50,
    baseAtk: 7,
    hpPerLv: 8,
    atkPerLv: 1,        // 레벨마다 저절로 오르는 공격력 (나머지는 힘에 점수를 써서)
    pointsPerLv: 2,     // 레벨마다 직접 고르는 능력치 점수
    statStart: 1,
    expTable: [0, 10, 25, 45, 70, 100, 140, 190], // 레벨 n이 되려면 expTable[n-1] 이상
    // 적의 강함: 층마다 정한 적 레벨(floors.<층>.enemyLevel)에 비례 (레벨 1에서 1배, 레벨마다 HP +15%, 공격 +12%).
    // 플레이어 레벨은 따라가지 않는다 — 규칙을 풀어 얻은 경험치로 오른 레벨은 그대로 강해진 것이다.
    // 노가다로 죽여서 올린 레벨은 바포메트 피의 원(살생 수)이 되갚는다
    enemyScale: { hp: 0.15, atk: 0.12 },
  };

  // 그 층의 적 레벨 (없으면 1)
  HE.enemyLevel = (sc, floorId) => {
    const f = sc && sc.floors && sc.floors[floorId];
    return Math.max(1, (f && f.enemyLevel) || 1);
  };

  // 능력치 여섯 개. 레벨업 때 점수를 골라 올린다. 효과는 HE.statFx에서 (시작값 1에서 늘린 만큼).
  HE.STATS = [
    { id: 'str', name: '힘' },
    { id: 'def', name: '방어' },
    { id: 'spd', name: '속도' },
    { id: 'mag', name: '마력' },
    { id: 'wis', name: '지혜' },
    { id: 'luk', name: '운' },
  ];
  HE.newStats = () => Object.fromEntries(HE.STATS.map(s => [s.id, HE.PLAYER.statStart]));

  // 능력치가 전투·탐색에 주는 효과. 임시값 (플레이 테스트로 조정).
  HE.statFx = function (st) {
    const P = HE.PLAYER, s = st.stats || {};
    const k = id => Math.max(0, (s[id] ?? P.statStart) - P.statStart);
    return {
      atk: P.baseAtk + (st.lv - 1) * P.atkPerLv + k('str'),        // 힘: 공격 피해 +1
      dmgTaken: 1 - Math.min(0.48, k('def') * 0.04),                // 방어: 받는 피해 −4%
      evade: Math.min(0.36, k('spd') * 0.03),                       // 속도: 회피 +3%
      ambushDodge: Math.min(0.6, k('spd') * 0.1),                   //       선공을 알아채고 피함 +10%
      fleeBonus: k('spd') * 0.05 + k('luk') * 0.03,                 // 속도·운: 도주
      gunBase: 8 + k('spd'),                                        // 속도: 사격 위력 +1 (총의 위력에 더한다)
      specialResist: Math.min(0.6, k('mag') * 0.07),                // 마력: 주술 공격(예고 뒤 강공격·선공) 피해 −7%
      ritualDiscount: k('mag'),                                     //       의례 HP 소모 −1
      freeObserve: Math.min(0.6, k('wis') * 0.12),                  // 지혜: 관찰해도 턴이 지나가지 않음 +12%
      insight: Math.min(0.48, k('wis') * 0.06),                     //       처음 보는 규칙을 전투 시작 때 간파 +6%
      crit: Math.min(0.4, 0.1 + k('luk') * 0.04),                   // 운: 급소 +4%
      extraFind: Math.min(0.5, k('luk') * 0.07),                    //     회복약을 하나 더 찾음 +7%
    };
  };
  HE.syncAtk = st => { st.atk = HE.statFx(st).atk; };
  const pct = v => Math.round(v * 100);
  const minus = v => (v > 0 ? `−${v}` : '0');
  // 화면용: 능력치마다 지금 효과 한 줄. short면 레벨업 선택지용으로 짧게 (대표 효과 하나)
  HE.statEffect = function (st, id, short) {
    const f = HE.statFx(st);
    switch (id) {
      case 'str': return `공격력 ${f.atk}`;
      case 'def': return `받는 피해 ${minus(pct(1 - f.dmgTaken))}%`;
      case 'spd': return short ? `회피 ${pct(f.evade)}%·사격 ${f.gunBase}` : `회피 ${pct(f.evade)}% · 선공 알아채기 ${pct(f.ambushDodge)}% · 사격 위력 ${f.gunBase}`;
      case 'mag': return short ? `주술 피해 ${minus(pct(f.specialResist))}%` : `주술 공격 피해 ${minus(pct(f.specialResist))}% · 의례 HP 소모 ${minus(f.ritualDiscount)}`;
      case 'wis': return short ? `관찰 뒤 한 번 더 ${pct(f.freeObserve)}%` : `관찰 뒤 한 번 더 ${pct(f.freeObserve)}% · 규칙 간파 ${pct(f.insight)}%`;
      case 'luk': return short ? `급소 ${pct(f.crit)}%·더 찾기` : `급소 ${pct(f.crit)}% · 회복약 하나 더 ${pct(f.extraFind)}%`;
      default: return '';
    }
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
  // 맞힌 공격의 연출·소리 종류 (전투 fx 'hit'의 info)
  HE.hitKind = info => (info.type === 'slash' ? 'slash' : info.type === 'shot' || info.mode === 'gun' ? 'shot' : 'blunt');

  // 위험 신호 ---------------------------------------------------------------
  // 낮은 HP 정도 0~1: HP가 LOW_HP[0] 비율 아래로 내려가면 0에서 오르기 시작해 LOW_HP[1]에서 1 (화면 채도 빼기·심장 박동)
  HE.LOW_HP = [0.35, 0.1];
  HE.lowHpLevel = st => (!st || st.ended || !(st.hp > 0) || !st.maxHp ? 0
    : HE.clamp((HE.LOW_HP[0] - st.hp / st.maxHp) / (HE.LOW_HP[0] - HE.LOW_HP[1]), 0, 1));
  HE.heartBpm = level => 66 + 54 * level;   // 낮은 HP 정도에 따른 심장 박동 (분당)
  // 칸 (x, y)가 플레이어가 보는 쪽에서 어디에 있는지: fwd(앞 +) · right(오른쪽 +) · pan(-1 왼쪽 ~ 1 오른쪽) · side(front/back/left/right)
  HE.relDir = function (st, x, y) {
    const [fx, fy] = HE.DV[st.dir], [rx, ry] = HE.DV[HE.turnDir(st.dir, 1)];
    const vx = x - st.x, vy = y - st.y;
    const fwd = vx * fx + vy * fy, right = vx * rx + vy * ry;
    const dist = Math.hypot(vx, vy) || 1;
    const side = Math.abs(right) > Math.abs(fwd) ? (right > 0 ? 'right' : 'left') : fwd < 0 ? 'back' : 'front';
    return { fwd, right, pan: HE.clamp(right / dist, -1, 1), side };
  };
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
