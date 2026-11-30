// 정수 해시 기반 난수 (Math.imul·비트 연산만 쓴다 → JS 엔진이 달라도 같은 수열).
// 단계마다 이름 붙은 스트림을 따로 만들어서, 한 단계를 고쳐도 다른 단계의 결과가 덜 흔들리게 한다.
//   const r = new Rng(seed, 'mass');  r.int(2, 4); r.chance(0.5); r.pick([...]); r.shuffle([...])
'use strict';

function hash32(a) {
  a |= 0;
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b);
  a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35);
  return (a ^ (a >>> 16)) >>> 0;
}

// seed와 이름에서 스트림 시작값
function mix(seed, name = '') {
  let h = hash32((seed >>> 0) ^ 0x5bd1e995);
  for (let i = 0; i < name.length; i++) h = hash32(h ^ name.charCodeAt(i));
  return h;
}

class Rng {
  constructor(seed, name = '') { this.s = mix(seed, name); }
  u32() { this.s = (this.s + 0x9e3779b9) >>> 0; return hash32(this.s); }
  float() { return this.u32() / 4294967296; }
  int(lo, hi) { return hi <= lo ? lo : lo + (this.u32() % (hi - lo + 1)); }
  chance(p) { return this.float() < p; }
  pick(a) { return a[this.u32() % a.length]; }
  shuffle(a) {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) { const j = this.u32() % (i + 1); [b[i], b[j]] = [b[j], b[i]]; }
    return b;
  }
}

module.exports = { Rng, hash32, mix };
