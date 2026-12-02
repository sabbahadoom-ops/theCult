// 자동 지도: 지나간 칸과 그 칸의 경계만 그린다. 특수 문 색은 preview.png 범례와 같다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const DOOR_COL = { locked: '#d9822b', blocked: '#c23b3b', oneway: '#9a72e0', powered: '#3f86d1', shutter: '#2bb3a6' };
  const ICON_COL = { npc: '#e0609a', item: '#e0b13c', warp: '#a874ff' };


  HE.drawAutomap = function (canvas, game) {
    const g = canvas.getContext('2d');
    const CW = canvas.width, CH = canvas.height;
    const st = game.state, R = game.rules, fl = R.floor;
    const visited = st.visited[fl.id] || {};
    const seen = (x, y) => !!visited[`${x},${y}`];
    // 들어갈 수 없는 오브젝트 칸도 바로 옆을 지나갔으면 밝힌다
    const known = (x, y) => seen(x, y) || (R.isBlockingCell(fl.id, x, y) && !fl.isSolid(x, y) && HE.DIRS.some(d => {
      const [dx, dy] = HE.DV[d];
      const ch = fl.edge(x, y, d);
      return ch !== '#' && ch !== 'G' && seen(x + dx, y + dy);
    }));
    g.clearRect(0, 0, CW, CH);
    g.fillStyle = 'rgba(8, 11, 10, 0.93)';
    g.fillRect(0, 0, CW, CH);
    const cs = Math.floor(Math.min((CW - 60) / fl.w, (CH - 112) / fl.h));   // 아래 범례 두 줄 자리
    const ox = Math.floor((CW - cs * fl.w) / 2), oy = 52;

    g.fillStyle = '#dcd4bf';
    g.font = '22px "Nanum Gothic Coding", monospace';
    g.textBaseline = 'middle';
    g.fillText(`${fl.id}  ${fl.def.title}`, ox, 26);
    g.fillStyle = '#87918a';
    g.font = '16px "Nanum Gothic Coding", monospace';
    g.textAlign = 'right';
    g.fillText('M 닫기', CW - 24, 26);
    g.textAlign = 'left';

    // 칸
    for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
      if (!known(x, y)) continue;
      g.fillStyle = R.isDark(fl.id, x, y) ? '#1b2234' : '#26302b';
      g.fillRect(ox + x * cs, oy + y * cs, cs, cs);
      const k = fl.kindInfo(x, y);   // 계단·엘리베이터 (예전 방식은 A·B·E 글자, 좌표 방식은 mark)
      if (k) {
        g.fillStyle = k.kind === 'elevator' ? '#3f86d1' : '#4fa36b';
        g.fillRect(ox + x * cs + 3, oy + y * cs + 3, cs - 6, cs - 6);
        g.fillStyle = '#0b0f0d';
        g.font = `bold ${Math.floor(cs * (k.mark.length > 1 ? 0.4 : 0.55))}px "Nanum Gothic Coding", monospace`;
        g.textAlign = 'center';
        g.fillText(k.mark, ox + x * cs + cs / 2, oy + y * cs + cs / 2 + 1);
        g.textAlign = 'left';
      }
    }
    // 워프 패드: 한 번 밟은 자리에 표시 (어디로 가는지는 감춘다)
    for (const [L, ev] of Object.entries(fl.def.events)) {
      if (!ev || ev.kind !== 'warp') continue;
      for (const [x, y] of fl.anchors[L] || []) {
        if (!seen(x, y)) continue;
        const cx = ox + x * cs + cs / 2, cy = oy + y * cs + cs / 2;
        g.strokeStyle = ICON_COL.warp; g.lineWidth = Math.max(2, cs * 0.09);
        g.beginPath(); g.arc(cx, cy, cs * 0.32, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.arc(cx, cy, cs * 0.14, 0, Math.PI * 2); g.stroke();
      }
    }
    // 오브젝트: NPC·아이템은 화면에 보인 적이 있으면(state.seen) 띄운다. 조사한 것은 흐리게. 나머지는 지나간 칸 바로 옆까지
    for (const [L, ev] of Object.entries(fl.def.events)) {
      if (!ev.object || ev.object.render === 'floor') continue;
      if (R.objectState(fl.id, L) === 'hidden') continue;
      const icon = HE.mapIconOf(ev);
      const shown = (icon === 'npc' || icon === 'item') && st.seen && st.seen[`${fl.id}:${L}`];
      const done = st.examined && st.examined[`${fl.id}:${L}`];
      for (const [x, y] of fl.anchors[L] || []) {
        if (!shown && !known(x, y)) continue;
        const cx = ox + x * cs + cs / 2, cy = oy + y * cs + cs / 2;
        g.globalAlpha = done ? 0.45 : 1;
        if (icon === 'npc') {
          g.fillStyle = ICON_COL.npc;
          g.beginPath(); g.arc(cx, cy, cs * 0.24, 0, Math.PI * 2); g.fill();
        } else if (icon === 'item') {
          const r = cs * 0.26;
          g.fillStyle = ICON_COL.item;
          g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r, cy); g.closePath(); g.fill();
        } else {
          g.fillStyle = '#8f7f58';
          const s = Math.floor(cs * 0.36);
          g.fillRect(ox + x * cs + (cs - s) / 2, oy + y * cs + (cs - s) / 2, s, s);
        }
        g.globalAlpha = 1;
      }
    }
    // 경계
    const seg = (x, y, d, color, width, gap) => {
      let x0, y0, x1, y1;
      const L = ox + x * cs, T = oy + y * cs;
      if (d === 'N') { x0 = L; y0 = T; x1 = L + cs; y1 = T; }
      if (d === 'S') { x0 = L; y0 = T + cs; x1 = L + cs; y1 = T + cs; }
      if (d === 'W') { x0 = L; y0 = T; x1 = L; y1 = T + cs; }
      if (d === 'E') { x0 = L + cs; y0 = T; x1 = L + cs; y1 = T + cs; }
      g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'square';
      g.beginPath();
      if (gap) {
        // 가운데를 비운 선 (문이 있는 자리)
        const k = 0.3;
        g.moveTo(x0, y0); g.lineTo(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k);
        g.moveTo(x1, y1); g.lineTo(x1 - (x1 - x0) * k, y1 - (y1 - y0) * k);
      } else {
        g.moveTo(x0, y0); g.lineTo(x1, y1);
      }
      g.stroke();
    };
    for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
      if (!known(x, y)) continue;
      for (const d of HE.DIRS) {
        const ch = fl.edge(x, y, d);
        const [dx, dy] = HE.DV[d];
        if (ch === '.') { if (fl.isSolid(x + dx, y + dy)) seg(x, y, d, '#dcd4bf', 3); continue; }
        if (ch === '#') { seg(x, y, d, '#dcd4bf', 3); continue; }
        if (ch === 'G') { seg(x, y, d, '#8fc8e8', 4); continue; }
        if (ch === 'D') { seg(x, y, d, '#dcd4bf', 3, true); seg(x, y, d, '#9a7a4a', 6, false); seg(x, y, d, '#dcd4bf', 3, true); continue; }
        const door = R.doorDef(fl, ch);
        const col = door ? DOOR_COL[door.type] || '#999' : '#999';
        const open = door && R.edgePassable(fl, ch, d);
        seg(x, y, d, '#dcd4bf', 3, true);
        seg(x, y, d, col, open ? 3 : 7, open);
      }
    }
    // 플레이어
    const px = ox + st.x * cs + cs / 2, py = oy + st.y * cs + cs / 2;
    const a = HE.dirIndex(st.dir) * Math.PI / 2;
    g.save();
    g.translate(px, py); g.rotate(a);
    g.fillStyle = '#c9412f';
    g.beginPath(); g.moveTo(0, -cs * 0.36); g.lineTo(cs * 0.28, cs * 0.3); g.lineTo(0, cs * 0.14); g.lineTo(-cs * 0.28, cs * 0.3); g.closePath(); g.fill();
    g.restore();
    // 범례
    g.font = '15px "Nanum Gothic Coding", monospace';
    let lx = ox;
    const ly = oy + cs * fl.h + 22;
    for (const [label, col] of [['잠긴 문', DOOR_COL.locked], ['막힘', DOOR_COL.blocked], ['일방통행', DOOR_COL.oneway], ['전원 문', DOOR_COL.powered], ['셔터', DOOR_COL.shutter]]) {
      g.fillStyle = col; g.fillRect(lx, ly - 5, 14, 10);
      g.fillStyle = '#87918a'; g.fillText(label, lx + 19, ly);
      lx += g.measureText(label).width + 40;
    }
    lx = ox;
    const ly2 = ly + 22;
    for (const [label, kind] of [['워프 (밟은 곳)', 'warp'], ['사람', 'npc'], ['물건 (조사한 곳은 흐리게)', 'item']]) {
      const cx = lx + 7, cy = ly2;
      if (kind === 'warp') { g.strokeStyle = ICON_COL.warp; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.stroke(); }
      else if (kind === 'npc') { g.fillStyle = ICON_COL.npc; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill(); }
      else { g.fillStyle = ICON_COL.item; g.beginPath(); g.moveTo(cx, cy - 7); g.lineTo(cx + 7, cy); g.lineTo(cx, cy + 7); g.lineTo(cx - 7, cy); g.closePath(); g.fill(); }
      g.fillStyle = '#87918a'; g.fillText(label, lx + 19, ly2);
      lx += g.measureText(label).width + 40;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
