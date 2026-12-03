// 떠도는 악마 (심볼 인카운트). 랜덤 인카운트 대신 복도에 흐릿한 실루엣이 돌아다니고, 닿으면 전투가 된다.
//   보이니까 피하거나 기다리거나 돌아갈 수 있다 — 조우가 '운'이 아니라 '선택'이 되게 하려는 시험.
// 시나리오: floors.<id>.wanderers = [{
//   id, party: [몬스터 id…] | table: encounterTables 이름 (나타날 때 하나 고른다),
//   spawn: [[x, y], …] (나타날 때 하나 고른다) | at: [x, y],
//   area: [x0, y0, x1, y1]   돌아다니는 범위 (양 끝 포함, 없으면 층 전체),
//   pace: 0.5                플레이어 한 걸음에 움직이는 칸 수 (1이면 같은 속도), chasePace: 쫓을 때 (없으면 pace),
//   sense: 2                 이 걸음 수 안으로 들어오면 알아챈다 (벽을 돌아가는 길 기준),
//   senseWalls: true         벽 너머도 안다 (곧은 거리, 로쿠로쿠비의 목),
//   sight: 0                 바라보는 쪽으로 곧게 트인 칸 수만큼 본다 (경비원의 손전등),
//   lose: sense+3            쫓다가 이만큼 멀어지면 (세 걸음 동안) 놓친다,
//   patrol: [[x, y], …]      순찰 지점 (알아채기 전에는 이 순서로 돈다),
//   doors: true              일반 문(D)을 지나다닐 수 있다,
//   until / when: 조건       until이 참이 되면 사라지고, when이 거짓인 동안은 없다,
//   noise: 문구              가까이 있는데 보이지 않을 때 (3걸음 안),
//   alert: 문구              알아챘을 때,
//   onFlee: 'disperse'       도망치면: 'disperse' 흩어졌다가 먼 곳(나타나는 칸)에서 다시 모인다 (악마) | 'retreat' 두어 칸 물러난다 (사람)
//   phantom: true            싸우지 않는 환영 — vanishAt(2) 안으로 다가가면 vanishText를 남기고 사라진다.
//                            환영은 인카운트 방식과 상관없이 나온다 (연출)
// }]
// 상태: state.wanderers[층] = [{ id, x, y, dir, t, mode('idle'|'chase'), lose, stun, calm, gone, party, wp }]
//   도망치면 흩어지거나 물러나고(stun 2) 10걸음 동안은 다시 알아채지 않는다(calm)
(function (root) {
  'use strict';
  const HE = root.HE;
  const BLOCK_CELLS = 'ABE';   // 계단·엘리베이터 칸에는 들어가지 않는다 (도착하자마자 부딪히지 않게)

  HE.Wander = {
    defs(game, fid) { return game.world.floors[fid].def.wanderers || []; },
    def(game, fid, id) { return this.defs(game, fid).find(d => d.id === id); },

    // 심볼 인카운트가 켜져 있는가 (환영은 이것과 상관없이 나온다)
    symbolOn(game) { return game.encMode === 'symbol' && game.encounterRate > 0; },
    enabled(game, d) { return d.phantom ? true : this.symbolOn(game); },

    // 층의 떠도는 것들 (처음 들어온 층이면 이때 나타난다). 꺼져 있거나 사라진 것은 뺀다.
    //   spawn=false: 렌더러처럼 보기만 하는 쪽 (난수를 쓰지 않는다 — 나타나는 자리는 게임 진행에서만 정한다)
    live(game, fid = game.state.floor, spawn = true) {
      const st = game.state;
      const defs = this.defs(game, fid);
      if (!defs.length) return [];
      const all = (st.wanderers = st.wanderers || {});
      if (!all[fid] && !spawn) return [];
      const list = all[fid] = all[fid] || [];
      if (spawn) for (const d of defs) {
        if (list.some(w => w.id === d.id)) continue;
        if (!this.enabled(game, d) || (d.when && !game.rules.cond(d.when))) continue;
        const w = this.spawn(game, fid, d, list);
        if (w) list.push(w);
      }
      return list.filter(w => {
        const d = this.def(game, fid, w.id);
        if (!d || w.gone || !this.enabled(game, d)) return false;
        if (!d.phantom && w.party.every(id => game.rules.isResolved(id))) return false;   // 종류째 해결했다
        if (d.when && !game.rules.cond(d.when)) return false;
        if (d.until && game.rules.cond(d.until)) return false;
        return true;
      });
    },

    spawn(game, fid, d, list) {
      const fl = game.world.floors[fid];
      const st = game.state;
      const cand = (d.spawn || (d.at ? [d.at] : [])).filter(([x, y]) =>
        this.cellOk(game, fl, d, x, y) && !list.some(w => !w.gone && w.x === x && w.y === y) && !(fid === st.floor && x === st.x && y === st.y));
      if (!cand.length) return null;
      const [x, y] = cand.length > 1 ? game.rng.pick(cand) : cand[0];
      let party = d.party;
      if (!party && d.table) {
        const t = game.world.sc.encounterTables[d.table];
        party = t && t.length ? game.rng.pick(t) : null;
      }
      if (!party && !d.phantom) return null;
      return { id: d.id, x, y, dir: d.dir || 'S', t: 0, mode: 'idle', lose: 0, stun: 0, calm: 0, gone: false, party: party ? party.slice() : [], wp: 0 };
    },

    at(game, x, y, fid = game.state.floor) { return this.live(game, fid).find(w => w.x === x && w.y === y) || null; },

    // ---------------------------------------------------------------- 길
    inArea(d, x, y) {
      if (!d.area) return true;
      const [x0, y0, x1, y1] = d.area;
      return x >= x0 && x <= x1 && y >= y0 && y <= y1;
    },
    cellOk(game, fl, d, x, y) {
      if (!fl.inBounds(x, y) || fl.isSolid(x, y) || !this.inArea(d, x, y)) return false;
      if (BLOCK_CELLS.includes(fl.cell(x, y))) return false;
      return !game.rules.isBlockingCell(fl.id, x, y);
    },
    edgeOk(fl, d, x, y, dir) {
      const ch = fl.edge(x, y, dir);
      return ch === '.' || (ch === 'D' && d.doors !== false);
    },
    // (x,y)에서 dir로 한 칸 갈 수 있는가. 다른 떠도는 것이 있는 칸은 못 간다.
    canStep(game, fl, d, w, dir, others) {
      if (!this.edgeOk(fl, d, w.x, w.y, dir)) return false;
      const [dx, dy] = HE.DV[dir];
      const nx = w.x + dx, ny = w.y + dy;
      if (!this.cellOk(game, fl, d, nx, ny)) return false;
      return !others.some(o => o !== w && o.x === nx && o.y === ny);
    },
    // 벽을 돌아가는 걸음 수 (범위·칸 제한 없이 경계만 본다 — '들리는' 거리). 멀면 Infinity
    pathDist(fl, d, x0, y0, x1, y1, max = 12) {
      if (x0 === x1 && y0 === y1) return 0;
      const seen = new Set([`${x0},${y0}`]);
      let front = [[x0, y0]];
      for (let n = 1; n <= max && front.length; n++) {
        const next = [];
        for (const [x, y] of front) for (const dir of HE.DIRS) {
          if (!this.edgeOk(fl, d, x, y, dir)) continue;
          const [dx, dy] = HE.DV[dir];
          const nx = x + dx, ny = y + dy;
          if (nx === x1 && ny === y1) return n;
          const k = `${nx},${ny}`;
          if (seen.has(k) || !fl.inBounds(nx, ny) || fl.isSolid(nx, ny)) continue;
          seen.add(k);
          next.push([nx, ny]);
        }
        front = next;
      }
      return Infinity;
    },
    // 목표 칸으로 가는 첫걸음 방향 (범위 안). 목표 칸 자체는 막혀 있어도 된다 (플레이어 칸).
    // 다른 떠도는 것은 곧 비킬 테니 길로 친다 — 실제로 그 칸에 들어갈지는 step이 따진다 (막혀 있으면 기다린다)
    firstStep(game, fl, d, w, tx, ty) {
      const seen = new Set([`${w.x},${w.y}`]);
      let front = [[w.x, w.y, null]];
      for (let n = 0; n < 40 && front.length; n++) {
        const next = [];
        for (const [x, y, first] of front) for (const dir of HE.DIRS) {
          if (!this.edgeOk(fl, d, x, y, dir)) continue;
          const [dx, dy] = HE.DV[dir];
          const nx = x + dx, ny = y + dy;
          const f = first || dir;
          if (nx === tx && ny === ty) return f;
          const k = `${nx},${ny}`;
          if (seen.has(k) || !this.cellOk(game, fl, d, nx, ny)) continue;
          seen.add(k);
          next.push([nx, ny, f]);
        }
        front = next;
      }
      return null;
    },
    // 바라보는 쪽으로 곧게 트인 칸 안에 (tx,ty)가 있는가
    inSight(fl, d, w, tx, ty, n) {
      let x = w.x, y = w.y;
      const [dx, dy] = HE.DV[w.dir];
      for (let i = 0; i < n; i++) {
        if (!this.edgeOk(fl, d, x, y, w.dir)) return false;
        x += dx; y += dy;
        if (x === tx && y === ty) return true;
      }
      return false;
    },
    // 플레이어와 같은 줄에서 사이가 트여 있는가 (보이는가 — 소리 문구를 띄울지 판단)
    lineOfSight(fl, x0, y0, x1, y1) {
      if (x0 !== x1 && y0 !== y1) return false;
      const dir = x0 === x1 ? (y1 > y0 ? 'S' : 'N') : (x1 > x0 ? 'E' : 'W');
      const [dx, dy] = HE.DV[dir];
      let x = x0, y = y0;
      while (x !== x1 || y !== y1) {
        const ch = fl.edge(x, y, dir);
        if (ch !== '.' && ch !== 'G') return false;   // 문은 닫혀 있어 안 보인다
        x += dx; y += dy;
      }
      return true;
    },

    // ---------------------------------------------------------------- 진행
    // 플레이어가 한 걸음 걸은 뒤. 부딪히면 { w, surprise } 를 돌려준다 (전투는 Game이 연다)
    async tick(game) {
      const st = game.state, fl = game.rules.floor;
      const list = this.live(game);
      if (!list.length) return null;
      for (const w of list) {
        const d = this.def(game, st.floor, w.id);
        if (d.phantom) {
          if (Math.abs(w.x - st.x) + Math.abs(w.y - st.y) <= (d.vanishAt || 2)) {
            w.gone = true;
            game.wanderFx(w, 'vanish');
            if (d.vanishText) await game.say(d.vanishText);
          }
          continue;
        }
        if (w.calm > 0) w.calm--;
        if (w.stun > 0) { w.stun--; continue; }
        const dist = d.senseWalls ? Math.abs(w.x - st.x) + Math.abs(w.y - st.y) : this.pathDist(fl, d, w.x, w.y, st.x, st.y);
        // 따돌린 직후(calm)에는 다시 알아채지 않는다 — 도망친 보람이 있게
        const noticed = !(w.calm > 0) && (dist <= (d.sense != null ? d.sense : 2) || (d.sight && this.inSight(fl, d, w, st.x, st.y, d.sight)));
        if (noticed && w.mode !== 'chase') {
          w.mode = 'chase'; w.lose = 0;
          if (game.threat) game.threat('alert', w.x, w.y); else game.sfx('alert');   // 어느 쪽에서 알아챘는지 소리·화면 가장자리로
          game.toast(d.alert || '무언가가 이쪽을 알아챘다.', 'bad');
          game.pt('wander', 'alert', st.floor, w.party);
        } else if (w.mode === 'chase') {
          const lose = d.lose != null ? d.lose : (d.sense != null ? d.sense : 2) + 3;
          if (!noticed && dist > lose) { if (++w.lose >= 3) { w.mode = 'idle'; w.lose = 0; game.pt('wander', 'lost', st.floor, w.party); } }
          else w.lose = 0;
        }
        w.t += w.mode === 'chase' ? (d.chasePace != null ? d.chasePace : (d.pace != null ? d.pace : 0.5)) : (d.pace != null ? d.pace : 0.5);
        while (w.t >= 1) {
          w.t -= 1;
          const hit = this.step(game, fl, d, w, list);
          if (hit) return hit;
        }
      }
      this.noise(game, list);
      return null;
    },

    // 한 칸 움직인다. 플레이어 칸으로 들어가려 하면 그 자리에서 덮친다.
    step(game, fl, d, w, list) {
      const st = game.state;
      let dir = null;
      if (w.mode === 'chase') dir = this.firstStep(game, fl, d, w, st.x, st.y) || this.closer(game, fl, d, w, st.x, st.y, list);
      else if (d.patrol && d.patrol.length) {
        let [tx, ty] = d.patrol[w.wp % d.patrol.length];
        if (w.x === tx && w.y === ty) { w.wp = (w.wp + 1) % d.patrol.length; [tx, ty] = d.patrol[w.wp]; }
        dir = this.firstStep(game, fl, d, w, tx, ty);
      } else dir = this.wanderDir(game, fl, d, w, list);
      if (!dir) return null;
      const [dx, dy] = HE.DV[dir];
      const nx = w.x + dx, ny = w.y + dy;
      if (nx === st.x && ny === st.y) {
        if (!this.edgeOk(fl, d, w.x, w.y, dir)) return null;
        w.dir = dir;
        // 등 뒤에서 들어오면(플레이어가 보는 쪽과 같은 방향으로 움직였으면) 기습
        return { w, surprise: dir === st.dir ? 'enemy' : null };
      }
      if (!this.canStep(game, fl, d, w, dir, list)) return null;
      game.wanderFx(w, 'move');
      w.x = nx; w.y = ny; w.dir = dir;
      return null;
    },

    // 범위 밖으로 달아난 플레이어: 범위 안에서 조금이라도 가까워지는 쪽 (없으면 그 자리에서 기다린다)
    closer(game, fl, d, w, tx, ty, list) {
      const now = Math.abs(w.x - tx) + Math.abs(w.y - ty);
      let best = null, bd = now;
      for (const dir of HE.DIRS) {
        if (!this.canStep(game, fl, d, w, dir, list)) continue;
        const [dx, dy] = HE.DV[dir];
        const nd = Math.abs(w.x + dx - tx) + Math.abs(w.y + dy - ty);
        if (nd < bd) { bd = nd; best = dir; }
      }
      return best;
    },

    // 배회: 가던 쪽으로 가다가 갈림길에서 고른다. 되돌아가기는 막다른 곳에서만.
    wanderDir(game, fl, d, w, list) {
      // 알아채지 못한(또는 따돌린 직후의) 것은 플레이어 칸으로 일부러 들어오지 않는다 — 덮치는 건 쫓는 놈만
      const st = game.state;
      const ok = HE.DIRS.filter(dir => {
        const [dx, dy] = HE.DV[dir];
        return !(w.x + dx === st.x && w.y + dy === st.y) && this.canStep(game, fl, d, w, dir, list);
      });
      if (!ok.length) return null;
      const back = HE.opposite(w.dir);
      const fwd = ok.filter(dir => dir !== back);
      if (!fwd.length) return back;
      if (fwd.includes(w.dir) && game.rng() < 0.7) return w.dir;
      return game.rng.pick(fwd);
    },

    // 가까이 있는데 보이지 않으면 소리 문구 (다가올 때 한 번, 멀어지면 다시)
    noise(game, list) {
      const st = game.state, fl = game.rules.floor;
      for (const w of list) {
        const d = this.def(game, st.floor, w.id);
        if (d.phantom) continue;
        const dist = this.pathDist(fl, d, w.x, w.y, st.x, st.y, 6);
        if (dist <= 3 && !w.heard && !this.lineOfSight(fl, st.x, st.y, w.x, w.y)) {
          w.heard = true;
          if (game.threat) game.threat('noise', w.x, w.y);   // 그쪽에서 발소리 (좌우·등 뒤) + 화면 가장자리
          if (d.noise) game.toast(d.noise, 'note');
        } else if (dist > 5) w.heard = false;
      }
    },

    // 전투가 끝난 뒤
    after(game, w, result) {
      if (result === 'win') { w.gone = true; return; }
      if (result === 'flee') {
        // 따돌렸다: 한동안은 다시 쫓지 않는다. 악마는 흩어졌다가 먼 곳에서 다시 모이고(길을 막고 버티지 않게),
        // 사람(onFlee: 'retreat')은 두어 칸 물러난다
        w.mode = 'idle'; w.t = 0; w.stun = 2; w.calm = 10;
        const d = this.def(game, game.state.floor, w.id);
        if (d.onFlee === 'retreat') this.retreat(game, w);
        else this.disperse(game, w);
      }
    },

    // 플레이어에게서 가장 먼 나타나는 칸(없으면 범위 안의 먼 칸)으로 옮긴다
    disperse(game, w) {
      const st = game.state, fl = game.rules.floor;
      const d = this.def(game, st.floor, w.id);
      const list = this.live(game);
      // 지금 자리는 빼고, 곧은 거리로도 4칸 이상 떨어진 곳 (일방통행 문 너머는 길로는 멀어도 바로 옆일 수 있다)
      const free = (x, y) => this.cellOk(game, fl, d, x, y) && !(x === w.x && y === w.y) && Math.abs(x - st.x) + Math.abs(y - st.y) >= 4
        && !list.some(o => o !== w && o.x === x && o.y === y);
      const far = (x, y) => Math.min(this.pathDist(fl, d, st.x, st.y, x, y, 30), 30) + (Math.abs(x - st.x) + Math.abs(y - st.y)) * 0.01;
      let cand = (d.spawn || (d.at ? [d.at] : [])).filter(([x, y]) => free(x, y));
      if (!cand.length) {
        cand = [];
        const [x0, y0, x1, y1] = d.area || [0, 0, fl.w - 1, fl.h - 1];
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (free(x, y)) cand.push([x, y]);
      }
      if (!cand.length) return;
      cand.sort((a, b) => far(b[0], b[1]) - far(a[0], a[1]));
      game.wanderFx(w, 'vanish');
      [w.x, w.y] = cand[0];
    },

    // 플레이어에게서 멀어지는 쪽으로 최대 2칸 (범위 안). 다른 떠도는 것이 있는 칸은 피한다
    retreat(game, w) {
      const st = game.state, fl = game.rules.floor;
      const d = this.def(game, st.floor, w.id);
      const list = this.live(game);
      for (let i = 0; i < 2; i++) {
        let best = null, bd = Math.abs(w.x - st.x) + Math.abs(w.y - st.y);
        for (const dir of HE.DIRS) {
          if (!this.canStep(game, fl, d, w, dir, list)) continue;
          const [dx, dy] = HE.DV[dir];
          if (w.x + dx === st.x && w.y + dy === st.y) continue;
          const nd = Math.abs(w.x + dx - st.x) + Math.abs(w.y + dy - st.y);
          if (nd > bd) { bd = nd; best = dir; }
        }
        if (!best) break;
        const [dx, dy] = HE.DV[best];
        game.wanderFx(w, 'move');
        w.x += dx; w.y += dy; w.dir = best;
      }
    },
  };

})(typeof window !== 'undefined' ? window : globalThis);
