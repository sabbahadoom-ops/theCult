// 텍스트 맵 해석. (2W+1)×(2H+1) 문자 배열에서 칸과 경계를 읽는다.
//   칸 (x,y)        = 행 2y+1, 열 2x+1
//   북/남 경계       = 행 2y / 2y+2, 열 2x+1
//   서/동 경계       = 행 2y+1, 열 2x / 2x+2
// 맞닿은 두 칸은 같은 경계 문자 하나를 공유하므로 양방향 판정이 항상 일치한다.
(function (root) {
  'use strict';
  const HE = root.HE;

  HE.parseMapText = function (text) {
    const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim().length > 0);
    if (lines.length < 3) throw new Error('맵이 너무 작다');
    const width = lines[0].length;
    if (lines.some(l => l.length !== width)) throw new Error('맵의 줄 길이가 서로 다르다');
    if (lines.length % 2 === 0 || width % 2 === 0) throw new Error('맵 크기는 (2W+1)×(2H+1)이어야 한다');
    return lines;
  };

  class Floor {
    constructor(id, lines, def) {
      this.id = id;
      this.lines = lines;
      this.def = def;
      this.w = (lines[0].length - 1) / 2;
      this.h = (lines.length - 1) / 2;
      this.anchors = {};
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const ch = this.cell(x, y);
          if (HE.isEventLetter(ch)) (this.anchors[ch] = this.anchors[ch] || []).push([x, y]);
        }
      }
    }

    inBounds(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }

    cell(x, y) {
      if (!this.inBounds(x, y)) return 'X';
      return this.lines[2 * y + 1][2 * x + 1];
    }

    isSolid(x, y) { return this.cell(x, y) === 'X'; }

    letter(x, y) {
      const ch = this.cell(x, y);
      return HE.isEventLetter(ch) ? ch : null;
    }

    // 칸 (x,y)에서 d 방향 경계 문자. 칸이 맵 밖이면 '#'.
    edge(x, y, d) {
      if (!this.inBounds(x, y)) return '#';
      const [dx, dy] = HE.DV[d];
      return this.lines[2 * y + 1 + dy][2 * x + 1 + dx];
    }
  }

  HE.Floor = Floor;

  // extra: 시나리오 밖의 연출 정의 (없어도 된다)
  //   fx   data/fx.json  전투 연출 스프라이트 — 없으면 렌더러가 점으로 그린 연출
  //   sfx  data/sfx.json 효과음 — 없으면 audio.js의 합성음
  HE.buildWorld = function (sc, mapTexts, extra) {
    extra = extra || {};
    const floors = {};
    for (const [fid, fdef] of Object.entries(sc.floors)) {
      const text = mapTexts[fdef.map];
      if (text == null) throw new Error(`맵 파일 ${fdef.map}을 찾을 수 없다`);
      floors[fid] = new Floor(fid, HE.parseMapText(text), fdef);
    }
    return { sc, floors, floorOrder: Object.keys(sc.floors), fx: extra.fx || {}, sfx: extra.sfx || {} };
  };

  // 브라우저: 번들(HE_BUNDLE)이 있으면 그것을, 없으면 fetch로 시나리오 폴더를 읽는다.
  HE.loadWorld = async function (base) {
    const B = root.HE_BUNDLE;
    if (B) return HE.buildWorld(B.scenario, B.maps, { fx: B.fx, sfx: B.sfx });
    const get = async (path, kind) => {
      const res = await fetch(`${base}/${path}`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`${path} 읽기 실패 (${res.status})`);
      return kind === 'json' ? res.json() : res.text();
    };
    const sc = await get('data/scenario.json', 'json');
    const maps = {};
    for (const f of Object.values(sc.floors)) maps[f.map] = await get(f.map, 'text');
    const [fx, sfx] = await Promise.all(['fx', 'sfx'].map(k => get(`data/${k}.json`, 'json').catch(() => ({}))));
    return HE.buildWorld(sc, maps, { fx, sfx });
  };
})(typeof window !== 'undefined' ? window : globalThis);
