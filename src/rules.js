// 게임 상태와 규칙: 조건 판정, 플래그 범위, 문, 막는 오브젝트, 구역, 조명.
// 렌더러·UI와 무관한 순수 로직이라 Node 테스트에서 그대로 쓴다.
(function (root) {
  'use strict';
  const HE = root.HE;

  HE.newState = function (world, seed) {
    const s = world.sc.start;
    const P = HE.PLAYER;
    const st = {
      v: 1,
      floor: s.floor, x: s.x, y: s.y, dir: s.dir,
      lv: 1, exp: 0, maxHp: P.baseHp, hp: P.baseHp, atk: P.baseAtk,
      stats: HE.newStats(), statPoints: 0,   // 능력치와 아직 안 쓴 점수
      profile: null,   // 환자 기록 { name, sex } — 회상 속 차트(chart 명령)에서 적기 전에는 null
      equip: { melee: null, gun: null },     // 든 무기 (아이템 id)
      items: {},     // id → 개수
      flags: {},     // 범위가 붙은 키 → true   ('power_on', '2F/warned_leak')
      selfs: {},     // '층:글자:이름' → true
      objects: {},   // '층:글자' → 'open' | 'hidden'
      doors: {},     // '층:문번호' → true  (locked 문을 연 기록)
      journal: [],   // 단서 기록 [{ id, title, text, floor }]
      known: {},     // 관찰해서 고유 규칙을 아는 몬스터 id → true
      objectFaces: {}, // 앞면 없는 오브젝트를 연 면 '층:글자' → 방향
      wanderers: {},   // 층 → 떠도는 것들 [{ id, x, y, dir, mode, … }] (src/wander.js)
      met: {},         // 싸워 본 몬스터 id → true (단서 도감에서 이름을 밝힌다)
      kills: {},       // 몬스터 id → 쓰러뜨린 수 (살생. 엔딩·보스에 반영)
      resolved: {},    // 규칙을 풀어 종류째 해결한 몬스터 id → 방법 ('공양', '증서' …). 다시 나타나지 않는다
      said: {},        // 동료가 이미 한 말의 키 (한 번씩만)
      visited: {},   // 층 → { 'x,y': 1 }
      seen: {},      // '층:글자' → 1  화면에 보인 적 있는 오브젝트 (지도에 NPC·아이템 자리를 띄운다)
      examined: {},  // '층:글자' → 1  조사한 오브젝트 (지도에서 흐리게)
      steps: 0, battles: 0, encCooldown: 0,
      rng: (seed == null ? (Date.now() & 0x7fffffff) : seed) >>> 0,
      ended: null,
    };
    HE.markVisited(st);
    return st;
  };

  HE.markVisited = function (st) {
    const v = st.visited[st.floor] = st.visited[st.floor] || {};
    v[`${st.x},${st.y}`] = 1;
  };

  // 소지품 칸: 'equip' 장비(무기·탄) | 'use' 소모품 | 'key' 중요한 것. items.<id>.bag이 있으면 그것
  HE.itemBag = function (def) {
    if (!def) return 'key';
    if (def.bag) return def.bag;
    if (def.kind === 'weapon' || def.kind === 'ammo') return 'equip';
    if (def.kind === 'heal') return 'use';
    return 'key';
  };

  // 단서가 속한 주제 (journalTopics의 id, 없으면 'other').
  //   entry.topic → 시나리오의 같은 id 단서에 적힌 topic (예전 세이브) → 관찰 기록(observe_<몬스터>) → 'other'
  HE.journalTopic = function (world, entry) {
    if (entry.topic) return entry.topic;
    const map = world._journalTopics || (world._journalTopics = (() => {
      const m = {};
      const walk = cmds => { for (const c of cmds || []) {
        if (c.journal && c.journal.topic) m[c.journal.id] = c.journal.topic;
        if (c.then) walk(c.then);
        if (c.else) walk(c.else);
        if (c.choice) for (const o of c.choice.options) walk(o.do);
      } };
      for (const f of Object.values(world.floors)) for (const ev of Object.values(f.def.events)) walk(ev.do);
      return m;
    })());
    if (map[entry.id]) return map[entry.id];
    if (/^observe_/.test(entry.id)) return entry.id.slice(8);
    return 'other';
  };

  HE.levelForExp = function (exp) {
    const t = HE.PLAYER.expTable;
    let lv = 1;
    while (lv < t.length && exp >= t[lv]) lv++;
    return lv;
  };

  class Rules {
    constructor(world, state) {
      this.world = world;
      this.sc = world.sc;
      this.state = state;
    }

    get floor() { return this.world.floors[this.state.floor]; }

    // ---------------------------------------------------------------- 플래그·아이템·자기 상태
    flagKey(name, floorId) {
      const def = this.sc.flags && this.sc.flags[name];
      const scope = def && def.scope;
      if (scope && scope.startsWith('map:')) return `${scope.slice(4)}/${name}`;
      if (scope === 'global' || !scope) {
        // flags에 없는 이름은 전역으로 취급. firstTimeVar처럼 맵 변수로 쓰이면 호출자가 floorId를 넘긴다.
        return def || floorId == null ? name : `${floorId}/${name}`;
      }
      return name;
    }
    hasFlag(name, floorId) { return !!this.state.flags[this.flagKey(name, floorId)]; }
    setFlag(name, floorId) { this.state.flags[this.flagKey(name, floorId)] = true; }
    clearFlag(name, floorId) { delete this.state.flags[this.flagKey(name, floorId)]; }

    // 단서 기록에 넣는다. 새로 넣었으면 true, 같은 id가 있어 내용만 고쳤으면 false.
    addJournal(entry, floorId) {
      const list = this.state.journal = this.state.journal || [];
      const old = list.find(j => j.id === entry.id);
      if (old) {
        if (old.text !== entry.text) old.unread = true;   // 내용이 바뀌었을 때만 다시 '새' 표시
        old.title = entry.title || old.title; old.text = entry.text;
        return false;
      }
      list.push({ id: entry.id, title: entry.title || entry.id, text: entry.text || '', floor: floorId || null, topic: entry.topic || null, unread: true });
      return true;
    }
    hasJournal(id) { return !!(this.state.journal || []).find(j => j.id === id); }

    count(id) { return this.state.items[id] || 0; }
    hasItem(id) { return this.count(id) > 0; }
    give(id, n = 1) { this.state.items[id] = this.count(id) + n; }
    take(id, n = 1) {
      const c = this.count(id) - n;
      if (c > 0) this.state.items[id] = c; else delete this.state.items[id];
    }

    hasSelf(floorId, letter, name) { return !!this.state.selfs[`${floorId}:${letter}:${name}`]; }
    setSelf(floorId, letter, name) { this.state.selfs[`${floorId}:${letter}:${name}`] = true; }

    objectState(floorId, letter) { return this.state.objects[`${floorId}:${letter}`] || null; }
    setObjectState(floorId, letter, v) { this.state.objects[`${floorId}:${letter}`] = v; }
    // 칸이 속한 방. floors.<id>.rooms의 rect [x0, y0, x1, y1](양 끝 포함) 또는 rects(여러 개).
    // 방 안에 방이 있으면(로비 안의 접수처) 더 작은 쪽. 없으면 null
    roomAt(floorId, x, y) {
      let best = null, bestArea = Infinity;
      for (const r of this.world.floors[floorId].def.rooms || []) {
        for (const [x0, y0, x1, y1] of r.rects || [r.rect]) {
          if (x < x0 || x > x1 || y < y0 || y > y1) continue;
          const area = (x1 - x0 + 1) * (y1 - y0 + 1);
          if (area < bestArea) { best = r; bestArea = area; }
        }
      }
      return best;
    }
    // 관찰해서 고유 규칙을 알게 된 몬스터 종류 (다음 조우부터 바로 써먹는다)
    knowsMonster(id) { return !!(this.state.known && this.state.known[id]); }
    // 싸워 본 몬스터 (예전 세이브: 관찰해서 알거나 관찰 기록이 있으면 만난 것으로)
    metMonster(id) { return !!((this.state.met && this.state.met[id]) || this.knowsMonster(id) || this.hasJournal(`observe_${id}`)); }
    meetMonster(id) { (this.state.met = this.state.met || {})[id] = true; }
    // 살생과 종류째 해결
    totalKills() { return Object.values(this.state.kills || {}).reduce((a, b) => a + b, 0); }
    addKill(id) { const k = (this.state.kills = this.state.kills || {}); k[id] = (k[id] || 0) + 1; }
    isResolved(id) { return !!(this.state.resolved && this.state.resolved[id]); }
    resolve(id, how) { (this.state.resolved = this.state.resolved || {})[id] = how || true; }
    // 다 쓴 열쇠: items.<id>.doneWhen 조건이 맞으면 (소지품에서 아래로 접는다)
    itemDone(id) { const d = this.sc.items[id]; return !!(d && d.doneWhen && this.cond(d.doneWhen)); }
    learnMonster(id) { (this.state.known = this.state.known || {})[id] = true; }
    // 앞면이 정해지지 않은 오브젝트를 열었을 때 구멍이 나는 면 (연 사람 쪽). 화면용, 저장된다.
    objectFace(floorId, letter) { return (this.state.objectFaces || {})[`${floorId}:${letter}`] || null; }
    setObjectFace(floorId, letter, d) { (this.state.objectFaces = this.state.objectFaces || {})[`${floorId}:${letter}`] = d; }

    cond(c, ctx = {}) {
      if (c == null) return true;
      if ('item' in c) return this.hasItem(c.item);
      if ('flag' in c) return this.hasFlag(c.flag);
      if ('self' in c) return this.hasSelf(ctx.floor, ctx.letter, c.self);
      if ('door' in c) { const [f, k] = c.door.split(':'); return this.doorUnlocked(f, k); }   // '층:문번호' 잠긴 문을 열었나
      if ('resolved' in c) return this.isResolved(c.resolved);                                    // 그 몬스터 종류를 해결했나
      if ('kills' in c) {                                                                         // 살생 수 { gte, lte }
        const n = this.totalKills();
        return (c.kills.gte == null || n >= c.kills.gte) && (c.kills.lte == null || n <= c.kills.lte);
      }
      if ('profile' in c) {   // 환자 기록: {"profile": "name"|"sex"} 그 칸을 적었나 (성별은 남·여일 때만), {"profile": "sex", "is": "M"|"F"|"U"} 성별이 그것인가 (적기 전은 U)
        const v = (this.state.profile || {})[c.profile];
        if (c.profile === 'sex') return 'is' in c ? (v || 'U') === c.is : v === 'M' || v === 'F';
        return !!v;
      }
      if ('not' in c) return !this.cond(c.not, ctx);
      if ('all' in c) return c.all.every(x => this.cond(x, ctx));
      if ('any' in c) return c.any.some(x => this.cond(x, ctx));
      throw new Error('알 수 없는 조건 ' + JSON.stringify(c));
    }

    // ---------------------------------------------------------------- 이벤트·오브젝트
    eventAt(floorId, x, y) {
      const fl = this.world.floors[floorId];
      const L = fl.letter(x, y);
      if (!L) return null;
      const ev = fl.def.events[L];
      return ev ? { letter: L, ev } : null;
    }

    // 지금 보이는 오브젝트 (hidden이면 null)
    objectAt(floorId, x, y) {
      const e = this.eventAt(floorId, x, y);
      if (!e || !e.ev.object) return null;
      const st = this.objectState(floorId, e.letter);
      if (st === 'hidden') return null;
      return { letter: e.letter, obj: e.ev.object, state: st, ev: e.ev };
    }

    isBlockingCell(floorId, x, y) {
      const fl = this.world.floors[floorId];
      if (fl.isSolid(x, y)) return true;
      const o = this.objectAt(floorId, x, y);
      return !!(o && o.obj.blocking);
    }

    // 이웃 칸에서 (x,y)의 오브젝트를 d 방향으로 바라보며 조사할 수 있는가 (facing이 있으면 앞면 쪽에서만).
    // 벽 그림(render "wall")은 이웃 칸에서는 안 되고, 그 칸에 들어가 붙은 벽을 마주 봐야 한다 (game.wallObjectAhead)
    examineAllowed(floorId, x, y, d) {
      const o = this.objectAt(floorId, x, y);
      if (!o) return true; // 오브젝트 없는 조사 이벤트는 어느 쪽에서나
      if (o.obj.render === 'wall') return false;
      return !o.obj.facing || o.obj.facing === HE.opposite(d);
    }

    // (x,y)의 오브젝트를 조사할 수 있는 자리 [ax, ay, 바라볼 방향] 목록
    examineSpots(floorId, x, y) {
      const fl = this.world.floors[floorId];
      const o = this.objectAt(floorId, x, y);
      if (o && o.obj.render === 'wall') return o.obj.facing ? [[x, y, HE.opposite(o.obj.facing)]] : [];   // 같은 칸에서 벽을 보고
      const spots = [];
      for (const d of HE.DIRS) {
        const [dx, dy] = HE.DV[d];
        const ax = x - dx, ay = y - dy;
        if (!fl.inBounds(ax, ay) || fl.isSolid(ax, ay)) continue;
        const ch = fl.edge(ax, ay, d);
        if (ch === '#' || ch === 'G') continue;
        if (o && o.obj.facing && o.obj.facing !== HE.opposite(d)) continue;
        spots.push([ax, ay, d]);
      }
      return spots;
    }

    // ---------------------------------------------------------------- 문
    doorDef(fl, ch) { return fl.def.doors && fl.def.doors[ch]; }

    doorUnlocked(floorId, key) { return !!this.state.doors[`${floorId}:${key}`]; }

    // 이 경계를 지금 d 방향으로 지나갈 수 있는가
    edgePassable(fl, ch, d) {
      if (ch === '.' || ch === 'D') return true;
      if (ch === '#' || ch === 'G') return false;
      const door = this.doorDef(fl, ch);
      if (!door) return false;
      switch (door.type) {
        case 'blocked': return false;
        case 'oneway': return d === door.pass;
        case 'locked': return this.doorUnlocked(fl.id, ch);
        case 'powered':
        case 'shutter': return this.cond(door.requires);
        default: return false;
      }
    }

    // 닫힌 문에 부딪혔을 때 돌릴 스크립트 (doors.<번호>.bump: { when?, do }) — when이 맞을 때만
    doorBump(door) {
      const b = door && door.bump;
      return b && (!b.when || this.cond(b.when)) ? b : null;
    }

    // 이동 시도 결과. 실제로 상태를 바꾸지는 않는다.
    //   { ok:true, nx, ny, edge, passText? }
    //   { ok:false, reason:'wall'|'solid'|'object'|'door', text?, unlock?, door?, bump? }
    //   닫힌 문이면 door(문 번호)와, 그 문에 부딪힐 때 돌릴 스크립트가 있으면 bump
    checkMove(d) {
      const st = this.state, fl = this.floor;
      const [dx, dy] = HE.DV[d];
      const nx = st.x + dx, ny = st.y + dy;
      const ch = fl.edge(st.x, st.y, d);
      let passText = null;
      if (ch === '#') return { ok: false, reason: 'wall' };
      if (ch === 'G') return { ok: false, reason: 'glass' };
      if (ch !== '.' && ch !== 'D') {
        const door = this.doorDef(fl, ch);
        if (!door) return { ok: false, reason: 'wall' };
        switch (door.type) {
          case 'blocked':
            return { ok: false, reason: 'door', text: door.text };
          case 'oneway':
            if (d !== door.pass) return { ok: false, reason: 'door', text: door.blockedText };
            passText = door.text || null;
            break;
          case 'locked':
            if (!this.doorUnlocked(fl.id, ch)) {
              if (this.cond(door.requires)) return { ok: false, reason: 'door', unlock: ch, text: door.openText };
              return { ok: false, reason: 'door', text: this.sceneValue(door.lockedText), door: ch, bump: this.doorBump(door) };
            }
            break;
          case 'powered':
          case 'shutter':
            if (!this.cond(door.requires)) return { ok: false, reason: 'door', text: this.sceneValue(door.lockedText), door: ch, bump: this.doorBump(door) };
            break;
          default:
            return { ok: false, reason: 'wall' };
        }
      }
      if (!fl.inBounds(nx, ny) || fl.isSolid(nx, ny)) return { ok: false, reason: 'solid' };
      if (this.isBlockingCell(fl.id, nx, ny)) return { ok: false, reason: 'object' };
      return { ok: true, nx, ny, edge: ch, passText };
    }

    // ---------------------------------------------------------------- 구역
    inZone(z, x, y) {
      if (z.rect) {
        const [x0, y0, x1, y1] = z.rect;
        return x >= x0 && x <= x1 && y >= y0 && y <= y1;
      }
      if (z.cells) return z.cells.some(([cx, cy]) => cx === x && cy === y);
      return false;
    }

    zoneActive(z) { return !(z.until && this.cond(z.until)); }

    zonesAt(floorId, x, y) {
      const zs = this.world.floors[floorId].def.zones || [];
      return zs.filter(z => this.zoneActive(z) && this.inZone(z, x, y));
    }

    // 이벤트의 scene 값: 문자열이거나 {"if": 조건, "then": 값, "else": 값}
    sceneValue(v) {
      if (v && typeof v === 'object' && 'if' in v) return this.cond(v.if) ? v.then : v.else;
      return v == null ? null : v;
    }

    isDark(floorId, x, y) {
      return this.zonesAt(floorId, x, y).some(z => z.type === 'dark');
    }

    // ---------------------------------------------------------------- 조명
    lighting(floorId) {
      const fdef = this.world.floors[floorId].def;
      const base = (this.sc.biomes && this.sc.biomes[fdef.biome]) || {};
      const over = fdef.lighting || {};
      const pick = k => (over[k] ?? base[k]);
      return {
        fogColor: pick('fogColor') || '#000000',
        fogDistance: pick('fogDistance') || 5,
        tint: pick('tint') || '#ffffff',
        wallSideShade: pick('wallSideShade') ?? 0.8,
        flicker: pick('flicker') || 0,
        inkColor: pick('inkColor') || '#1c2420',
        paperColor: pick('paperColor') || '#e2dac4',
        darkZone: Object.assign({ fogDistance: 1.6, fogColor: '#000000' }, base.darkZone || {}, over.darkZone || {}),
        variantWeights: base.variantWeights || [70, 15, 10, 5],
      };
    }
  }

  HE.Rules = Rules;
})(typeof window !== 'undefined' ? window : globalThis);
