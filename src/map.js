// 텍스트 맵 해석. (2W+1)×(2H+1) 문자 배열에서 칸과 경계를 읽는다.
//   칸 (x,y)        = 행 2y+1, 열 2x+1
//   북/남 경계       = 행 2y / 2y+2, 열 2x+1
//   서/동 경계       = 행 2y+1, 열 2x / 2x+2
// 맞닿은 두 칸은 같은 경계 문자 하나를 공유하므로 양방향 판정이 항상 일치한다.
//
// 이벤트·특수 문을 놓는 방법은 두 가지이고 섞어 써도 된다.
//   글자 방식:  맵 칸에 이벤트 글자(a-z, A-Z, X 제외), 경계에 특수 문 숫자(1-9)
//   좌표 방식:  events.<이름>.at = [x,y] 또는 [[x,y], ...]   (맵 칸은 '.')
//               doors.<이름>.edge = [x,y,방향] 또는 [[x,y,방향], ...]  (맵 경계는 'D', 이름은 두 글자 이상)
// 좌표 방식은 글자 수(층당 51개)·문 번호(층당 9개) 제한이 없고 이름을 그대로 쓴다.
// 엔진 안에서 이벤트 id(글자 또는 이름)와 문 id(숫자 또는 이름)는 같은 방식으로 다룬다.
(function (root) {
  'use strict';
  const HE = root.HE;

  // [x,y] 하나 또는 [[x,y], ...] → [[x,y], ...]
  HE.cellList = v => (Array.isArray(v) && typeof v[0] === 'number' ? [v] : v || []);
  // [x,y,d] 하나 또는 [[x,y,d], ...] → [[x,y,d], ...]
  HE.edgeList = v => (Array.isArray(v) && typeof v[0] === 'number' ? [v] : v || []);

  // 오브젝트의 지도 표시 종류 (src/automap.js): object.mapIcon이 있으면 그것, 대화하는 NPC(object.approach)는 'npc',
  // 조사하면 아이템을 주는 것(do 안에 give)은 'item', 나머지(가구 등)는 'object', 오브젝트가 아니면 null.
  // trigger도 do도 없는 이벤트는 조사 문구 없는 소품(장식)이라 지도에 표시하지 않는다
  HE.mapIconOf = function (ev) {
    const o = ev && ev.object;
    if (!o) return null;
    if (o.mapIcon) return o.mapIcon;
    if (o.approach) return 'npc';
    if (!ev.trigger && !(ev.do && ev.do.length)) return null;
    return JSON.stringify(ev.do || []).includes('"give"') ? 'item' : 'object';
  };

  // 엘리베이터 메뉴 항목: "3F"(예전 방식: 그 층의 E 칸, 북쪽을 보고 도착) 또는 { floor, at, dir }
  HE.elevatorStop = e => (typeof e === 'string'
    ? { floor: e, at: 'E', dir: 'N' }
    : { floor: e.floor, at: e.at ?? 'E', dir: e.dir || 'N' });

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
      this.lineW = lines[0].length;
      this.anchors = {};      // 이벤트 id → [[x,y], ...]
      this.cellEvent = null;  // 좌표 이벤트: 칸 번호(y*w+x) → 이벤트 id
      this.edgeDoor = null;   // 좌표 문: 문자 위치(행*줄길이+열) → 문 id
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const ch = this.cell(x, y);
          if (HE.isEventLetter(ch)) (this.anchors[ch] = this.anchors[ch] || []).push([x, y]);
        }
      }
      const where = id;
      for (const [eid, ev] of Object.entries((def && def.events) || {})) {
        if (!ev || ev.at == null) continue;
        if (this.anchors[eid]) throw new Error(`${where} 이벤트 ${eid}: 맵 글자와 at 좌표를 함께 쓸 수 없다`);
        const cells = HE.cellList(ev.at);
        if (!cells.length) throw new Error(`${where} 이벤트 ${eid}: at이 비어 있다`);
        for (const c of cells) {
          const [x, y] = c;
          if (!Number.isInteger(x) || !Number.isInteger(y) || !this.inBounds(x, y)) throw new Error(`${where} 이벤트 ${eid}: at ${JSON.stringify(c)}이 맵 밖이다`);
          const ch = this.lines[2 * y + 1][2 * x + 1];
          if (ch !== '.') throw new Error(`${where} 이벤트 ${eid}: (${x},${y}) 칸이 '.'이 아니다 ('${ch}')`);
          this.cellEvent = this.cellEvent || {};
          const k = y * this.w + x;
          if (this.cellEvent[k]) throw new Error(`${where} 이벤트 ${eid}: (${x},${y})에 이미 ${this.cellEvent[k]}가 있다`);
          this.cellEvent[k] = eid;
          (this.anchors[eid] = this.anchors[eid] || []).push([x, y]);
        }
      }
      for (const [did, door] of Object.entries((def && def.doors) || {})) {
        if (!door || door.edge == null) continue;
        if (did.length < 2) throw new Error(`${where} 문 ${did}: edge로 놓는 문의 이름은 두 글자 이상이어야 한다`);
        const edges = HE.edgeList(door.edge);
        if (!edges.length) throw new Error(`${where} 문 ${did}: edge가 비어 있다`);
        for (const e of edges) {
          const [x, y, d] = e;
          if (!HE.DV[d] || !Number.isInteger(x) || !Number.isInteger(y) || !this.inBounds(x, y)) throw new Error(`${where} 문 ${did}: edge ${JSON.stringify(e)}가 맵 밖이거나 방향이 틀렸다`);
          const [dx, dy] = HE.DV[d];
          const r = 2 * y + 1 + dy, c = 2 * x + 1 + dx;
          if (this.lines[r][c] !== 'D') throw new Error(`${where} 문 ${did}: (${x},${y}) ${d}쪽 경계가 'D'가 아니다 ('${this.lines[r][c]}')`);
          this.edgeDoor = this.edgeDoor || {};
          const k = r * this.lineW + c;
          if (this.edgeDoor[k]) throw new Error(`${where} 문 ${did}: (${x},${y}) ${d}쪽 경계에 이미 ${this.edgeDoor[k]}가 있다`);
          this.edgeDoor[k] = did;
        }
      }
      // 칸 종류 (계단·엘리베이터). 데이터가 바뀌지 않으니 미리 계산한다.
      this.kinds = new Array(this.w * this.h).fill(null);
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.kinds[y * this.w + x] = this.computeKind(x, y);
    }

    inBounds(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }

    cell(x, y) {
      if (!this.inBounds(x, y)) return 'X';
      return this.lines[2 * y + 1][2 * x + 1];
    }

    isSolid(x, y) { return this.cell(x, y) === 'X'; }

    // 칸의 이벤트 id: 맵 글자이거나 at으로 놓은 이벤트 이름. 없으면 null.
    letter(x, y) {
      const ch = this.cell(x, y);
      if (HE.isEventLetter(ch)) return ch;
      return (this.cellEvent && this.inBounds(x, y) && this.cellEvent[y * this.w + x]) || null;
    }

    // 'elevator' | 'stairs' | null.
    // 예전 방식: 칸 글자 E는 엘리베이터, A·B는 비상계단.
    // 좌표 방식: 이벤트의 kind("elevator" | "stairs"), 또는 scene.type이 "stairs"인 이벤트.
    kind(x, y) { return this.inBounds(x, y) ? this.kinds[y * this.w + x] : null; }

    computeKind(x, y) {
      const ch = this.cell(x, y);
      if (ch === 'E') return 'elevator';
      if (ch === 'A' || ch === 'B') return 'stairs';
      const id = this.letter(x, y);
      const ev = id && this.def && this.def.events && this.def.events[id];
      if (!ev) return null;
      if (ev.kind === 'elevator' || ev.kind === 'stairs') return ev.kind;
      if (ev.scene && ev.scene.type === 'stairs') return 'stairs';
      return null;
    }

    // 지도와 문패에 쓸 계단·엘리베이터 이름. 예전 방식은 글자 그대로(비상계단 A, 엘리베이터).
    // 좌표 방식은 이벤트 label → 장면 label → 기본 이름. 지도 표시 글자는 mark (없으면 E / S).
    kindInfo(x, y) {
      const k = this.kind(x, y);
      if (!k) return null;
      const ch = this.cell(x, y);
      if (ch === 'E') return { kind: k, name: '엘리베이터', mark: 'E' };
      if (ch === 'A' || ch === 'B') return { kind: k, name: `비상계단 ${ch}`, mark: ch };
      const ev = this.def.events[this.letter(x, y)];
      const name = ev.label || (ev.scene && ev.scene.label) || (k === 'elevator' ? '엘리베이터' : '비상계단');
      return { kind: k, name, mark: ev.mark || (k === 'elevator' ? 'E' : 'S') };
    }

    // 칸 (x,y)에서 d 방향 경계. 칸이 맵 밖이면 '#'.
    // 보통은 맵 문자('#', '.', 'D', 'G', '1'-'9')이고, edge로 놓은 문이면 그 문 id(두 글자 이상)다.
    edge(x, y, d) {
      if (!this.inBounds(x, y)) return '#';
      const [dx, dy] = HE.DV[d];
      const r = 2 * y + 1 + dy, c = 2 * x + 1 + dx;
      if (this.edgeDoor) {
        const id = this.edgeDoor[r * this.lineW + c];
        if (id) return id;
      }
      return this.lines[r][c];
    }

    // 순간이동 목적지: 이벤트 id(글자·이름)이면 그 이벤트의 첫 칸, [x,y]이면 그 칸. 없거나 진입 불가면 null.
    resolveAt(at) {
      if (Array.isArray(at)) {
        const [x, y] = at;
        return Number.isInteger(x) && Number.isInteger(y) && this.inBounds(x, y) && !this.isSolid(x, y) ? [x, y] : null;
      }
      const a = this.anchors[at];
      return a ? a[0] : null;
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
