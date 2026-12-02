// 건물 좌표 평면도 SVG. 층마다 한 칸(패널)씩, 높은 층부터. 모든 패널이 같은 건물 좌표 틀을 써서
// 층마다 다른 origin·size와 수직 코어 정렬이 눈으로 보인다. 벽·문·창은 엔진 맵과 같은 규칙(edgeChar).
'use strict';

const { DV, edgeKey } = require('./building');

const CELL = 26, PAD = 18, TITLE = 40, GAP = 14, LEGEND = 50;
const FILL = { room: '#f3ead7', corridor: '#e4e0d6', stairs: '#93c7a0', elevator: '#93b6dc', solid: '#55585a', empty: '#8a8a8a' };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// overlay(선택): loadOverlay 결과. 막힌 문(✕), 일방통행(화살표), 워프 패드(보라 원·연결선)를 덧그린다.
function planSvg(model, overlay = null) {
  const fls = model.floors.slice().sort((a, b) => b.elevation - a.elevation);
  const minX = Math.min(...fls.map(f => f.origin.x)), minY = Math.min(...fls.map(f => f.origin.y));
  const maxX = Math.max(...fls.map(f => f.origin.x + f.w)), maxY = Math.max(...fls.map(f => f.origin.y + f.h));
  const BW = (maxX - minX) * CELL, BH = (maxY - minY) * CELL;
  const panelH = TITLE + BH + GAP;
  const W = Math.max(BW + PAD * 2, 340), H = PAD + panelH * fls.length + LEGEND + (overlay ? 36 : 0);
  const panelOf = {};
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="'Noto Sans KR','Nanum Gothic',sans-serif">`);
  out.push('<defs><pattern id="void" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#ffffff"/><line x1="0" y1="0" x2="0" y2="6" stroke="#9aa" stroke-width="2"/></pattern></defs>');
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  const coreAt = {};
  for (const c of model.cores) for (const s of c.stops) coreAt[`${s.floor}:${s.x},${s.y}`] = c;
  const entAt = {};
  for (const e of model.entrances) entAt[`${e.inside.floor}:${e.inside.x},${e.inside.y}`] = e;

  fls.forEach((fl, pi) => {
    const top = PAD + pi * panelH;
    const ox = PAD + (fl.origin.x - minX) * CELL, oy = top + TITLE + (fl.origin.y - minY) * CELL;
    const px = x => ox + x * CELL, py = y => oy + y * CELL;
    panelOf[fl.id] = { px, py };
    const gateIds = new Set((fl.sections || []).flatMap(sc => sc.gates || []));
    const geo = overlay && overlay.geometry && overlay.geometry[fl.id];
    const edgeCh = (x, y, d) => (geo && geo.has(edgeKey(x, y, d)) ? geo.get(edgeKey(x, y, d)) : fl.edgeChar(x, y, d));
    out.push(`<text x="${PAD}" y="${top + 16}" font-size="15" font-weight="bold" fill="#222">${esc(fl.id)}  ${esc(fl.name)}</text>`);
    out.push(`<text x="${PAD}" y="${top + 32}" font-size="11" fill="#666">elevation ${fl.elevation}m · origin (${fl.origin.x},${fl.origin.y}) · ${fl.w}×${fl.h}</text>`);
    // 건물 좌표 틀
    out.push(`<rect x="${PAD}" y="${top + TITLE}" width="${BW}" height="${BH}" fill="#f7f7f5" stroke="#d4d4d0"/>`);
    for (let gx = 1; gx < maxX - minX; gx++) out.push(`<line x1="${PAD + gx * CELL}" y1="${top + TITLE}" x2="${PAD + gx * CELL}" y2="${top + TITLE + BH}" stroke="#ececea"/>`);
    for (let gy = 1; gy < maxY - minY; gy++) out.push(`<line x1="${PAD}" y1="${top + TITLE + gy * CELL}" x2="${PAD + BW}" y2="${top + TITLE + gy * CELL}" stroke="#ececea"/>`);
    // 칸
    for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
      const k = fl.kind(x, y);
      if (k === 'outside') continue;
      const fill = k === 'void' ? 'url(#void)' : k === 'space' ? FILL[fl.space(x, y).type] : FILL[k];
      out.push(`<rect x="${px(x)}" y="${py(y)}" width="${CELL}" height="${CELL}" fill="${fill}"/>`);
    }
    // 경계: 통행 칸에 닿은 것만
    const seg = (x, y, d) => {
      const [dx, dy] = DV[d];
      if (!fl.passable(x, y) && !fl.passable(x + dx, y + dy)) return;
      const ch = edgeCh(x, y, d);
      if (ch === '.' && (!fl.opening(x, y, d) || (geo && geo.has(edgeKey(x, y, d))))) return;
      let x1, y1, x2, y2;
      if (d === 'E') { x1 = x2 = px(x + 1); y1 = py(y); y2 = py(y + 1); }
      if (d === 'S') { y1 = y2 = py(y + 1); x1 = px(x); x2 = px(x + 1); }
      if (d === 'W') { x1 = x2 = px(x); y1 = py(y); y2 = py(y + 1); }
      if (d === 'N') { y1 = y2 = py(y); x1 = px(x); x2 = px(x + 1); }
      if (ch === '#') out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1d1d1d" stroke-width="3" stroke-linecap="square"/>`);
      else if (ch === 'G') out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#4f9fd6" stroke-width="4"/>`);
      else if (ch === 'D') {
        out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1d1d1d" stroke-width="3"/>`);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, v = x1 === x2;
        const op = fl.opening(x, y, d);
        const fill = op && op.id && gateIds.has(op.id) ? '#c8352a' : (sp => sp && sp.access === 'closed')(fl.space(x, y)) || (sp => sp && sp.access === 'closed')(fl.space(x + DV[d][0], y + DV[d][1])) ? '#555' : '#9a6a34';
        out.push(`<rect x="${v ? mx - 3 : mx - 8}" y="${v ? my - 8 : my - 3}" width="${v ? 6 : 16}" height="${v ? 16 : 6}" fill="${fill}"/>`);
      } else out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9a9a9a" stroke-width="1.5" stroke-dasharray="3 3"/>`);
    };
    for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
      seg(x, y, 'E'); seg(x, y, 'S');
      if (x === 0) seg(x, y, 'W');
      if (y === 0) seg(x, y, 'N');
    }
    // 공간 이름 (첫 사각형 가운데)
    for (const sp of fl.spaces) {
      if (sp.type === 'solid' || sp.type === 'stairs' || sp.type === 'elevator') continue;
      const r = sp.rects[0];
      out.push(`<text x="${px(r.x + r.w / 2)}" y="${py(r.y + r.h / 2) + 4}" font-size="10" fill="#444" text-anchor="middle">${esc(sp.name || sp.id)}</text>`);
    }
    // 코어 정차 칸
    for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
      const c = coreAt[`${fl.id}:${x},${y}`];
      if (!c) continue;
      const mark = c.mark || (c.type === 'elevator' ? 'E' : 'S');
      out.push(`<text x="${px(x + 0.5)}" y="${py(y + 0.5) + 5}" font-size="13" font-weight="bold" fill="#fff" text-anchor="middle">${esc(mark)}</text>`);
      out.push(`<text x="${px(x + 0.5)}" y="${py(y) - 2}" font-size="8" fill="#333" text-anchor="middle">${esc(c.id)}</text>`);
    }
    // 입구: 안쪽을 가리키는 삼각형
    for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
      const e = entAt[`${fl.id}:${x},${y}`];
      if (!e) continue;
      const [dx, dy] = DV[e.inside.dir];
      const cx = px(x + 0.5), cy = py(y + 0.5);
      const tip = [cx + dx * 8, cy + dy * 8], l = [cx - dx * 6 + dy * 6, cy - dy * 6 - dx * 6], r = [cx - dx * 6 - dy * 6, cy - dy * 6 + dx * 6];
      out.push(`<polygon points="${tip.join(',')} ${l.join(',')} ${r.join(',')}" fill="#e07b00"/>`);
    }
  });
  if (overlay) overlaySvg(model, overlay, panelOf, out);
  // 범례
  let ly = H - LEGEND - (overlay ? 36 : 0) + 14, lx = PAD;
  const legend = [['방', FILL.room], ['복도', FILL.corridor], ['계단', FILL.stairs], ['엘리베이터', FILL.elevator], ['막힘', FILL.solid], ['void', 'url(#void)'], ['공간 없음', FILL.empty]];
  for (const [label, fill] of legend) {
    const w = 16 + [...label].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2fff ? 11 : 6.5), 0) + 12;
    if (lx + w > W - PAD) { lx = PAD; ly += 17; }
    out.push(`<rect x="${lx}" y="${ly - 9}" width="12" height="12" fill="${fill}" stroke="#bbb"/>`);
    out.push(`<text x="${lx + 16}" y="${ly + 1}" font-size="11" fill="#444">${esc(label)}</text>`);
    lx += w;
  }
  out.push(`<text x="${PAD}" y="${ly + 18}" font-size="11" fill="#444">갈색 문 · 회색 문 닫힌 방 · 빨강 구획 관문 · 파랑 창 · 점선 트인 경계 · 주황 ▲ 입구</text>`);
  if (overlay) {
    out.push(`<text x="${PAD}" y="${ly + 36}" font-size="11" fill="#444">침식: 검은 ✕ 막힌 문 · 초록 ▶ 일방통행 · 보라 점선 틀 미궁화</text>`);
    out.push(`<text x="${PAD}" y="${ly + 54}" font-size="11" fill="#444">보라 ● 워프 패드 (긴 점선 = 짝, 짧은 점선 = 편도, 흰 막대 = 도착해서 보는 방향)</text>`);
  }
  out.push('</svg>');
  return out.join('\n') + '\n';
}

function overlaySvg(model, overlay, panelOf, out) {
  const mid = (f, x, y, d) => {
    const { px, py } = panelOf[f], [dx, dy] = DV[d];
    return [px(x + 0.5 + dx / 2), py(y + 0.5 + dy / 2)];
  };
  for (const g of overlay.geoOps || []) {
    const { px, py } = panelOf[g.floor];
    out.push(`<rect x="${px(g.rect.x)}" y="${py(g.rect.y)}" width="${g.rect.w * 26}" height="${g.rect.h * 26}" fill="#7b3fb5" fill-opacity="0.08" stroke="#7b3fb5" stroke-width="2" stroke-dasharray="8 4"/>`);
    out.push(`<text x="${px(g.rect.x) + 4}" y="${py(g.rect.y) - 3}" font-size="10" fill="#7b3fb5">${esc(g.id)} 미궁화</text>`);
  }
  for (const op of overlay.ops) {
    if (op.op === 'seal') {
      for (const [x, y, d] of op.edges) {
        const [cx, cy] = mid(op.floor, x, y, d);
        out.push(`<path d="M${cx - 6},${cy - 6}L${cx + 6},${cy + 6}M${cx + 6},${cy - 6}L${cx - 6},${cy + 6}" stroke="#111" stroke-width="3"/>`);
      }
    } else if (op.op === 'oneway') {
      for (const [x, y, d] of op.edges) {
        const [cx, cy] = mid(op.floor, x, y, d), [dx, dy] = DV[op.pass];
        const tip = [cx + dx * 9, cy + dy * 9], l = [cx - dx * 5 + dy * 6, cy - dy * 5 - dx * 6], r = [cx - dx * 5 - dy * 6, cy - dy * 5 + dx * 6];
        out.push(`<polygon points="${tip.join(',')} ${l.join(',')} ${r.join(',')}" fill="#1f8a3a" stroke="#fff" stroke-width="1"/>`);
      }
    } else if (op.op === 'warp') {
      const pt = p => { const { px, py } = panelOf[p.floor]; return [px(p.x + 0.5), py(p.y + 0.5)]; };
      const a = pt(op.a), b = pt(op.b);
      out.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#7b3fb5" stroke-width="2" stroke-dasharray="${op.oneWay ? '2 4' : '6 4'}" opacity="0.8"/>`);
      for (const [c, p] of [[a, op.a], [b, op.b]]) {
        out.push(`<circle cx="${c[0]}" cy="${c[1]}" r="8" fill="#7b3fb5" stroke="#fff" stroke-width="2"/>`);
        const [dx, dy] = DV[p.dir];
        out.push(`<line x1="${c[0]}" y1="${c[1]}" x2="${c[0] + dx * 7}" y2="${c[1] + dy * 7}" stroke="#fff" stroke-width="2"/>`);
      }
      out.push(`<text x="${(a[0] + b[0]) / 2}" y="${(a[1] + b[1]) / 2 - 4}" font-size="9" fill="#7b3fb5" text-anchor="middle">${esc(op.id)}</text>`);
    }
  }
}

module.exports = { planSvg };
