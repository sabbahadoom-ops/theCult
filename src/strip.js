// 조립식 화면(SFC)용 슬롯 표. 렌더러가 mode 'strip'일 때 쓴다 (Renderer.composeStrip).
//
// 고전 SFC 던전 RPG가 1인칭 복도를 그리던 방식을 이 엔진의 원근(F, 카메라 위치) 그대로 옮긴 것:
//  - 내가 선 칸 기준으로 보일 수 있는 벽 면을 고정 목록(슬롯)으로 둔다.
//    슬롯 = (정면 | 좌측면 | 우측면, dx 오른쪽, dy 앞쪽)
//  - 슬롯마다 "화면의 어느 세로줄을 덮고, 그 줄에서 벽이 얼마나 먼지(깊이 t)"를 시작할 때 한 번 구워 둔다.
//    벽 하나는 화면 전체 높이의 세로 띠라서, 가까운 슬롯의 띠가 먼 슬롯을 세로줄째 덮는다.
//  - 그리기는 먼 슬롯 → 가까운 슬롯 순서로 덮어쓰기(화가 알고리즘). 깊이 정렬이 필요 없다.
//  - 가림 표: 더 가까운 슬롯의 띠가 내 세로줄을 전부 덮으면, 그 벽이 있을 때 나는 그릴 필요가 없다.
//  - 오른쪽 슬롯은 왼쪽 짝 슬롯을 좌우로 뒤집어 만든다 (카메라가 칸 가운데 줄에 있어 화면이 좌우 대칭).
// 실행 중에는 광선을 쏘지 않는다. 슬롯 표대로 맵을 읽고 띠를 덮어쓰기만 한다.
(function (root) {
  'use strict';
  const HE = root.HE;
  const C = HE.CONFIG;
  const W = C.WIDTH, F = C.F, OFF = C.CAMERA_OFFSET;
  const NEAR = 0.02;
  const DEPTH = 10;  // 앞으로 몇 줄 (dy 0~9). 안개 거리(최대 5칸)보다 넉넉히 깊다. 그 너머는 안개색 벽으로 친다 (Renderer.composeStrip)

  // 세로줄 sx의 광선은 앞으로 1 갈 때 옆으로 K[sx] (렌더러의 castAll과 같은 식)
  const K = new Float64Array(W);
  for (let sx = 0; sx < W; sx++) K[sx] = (sx + 0.5 - W / 2) / F;

  // 칸 상대 좌표: 내가 선 칸의 중심이 (0, 0), X는 오른쪽, Z는 앞쪽. 카메라는 (0, -OFF).
  //   정면     : 칸 (dx, dy)의 앞쪽 경계 Z = dy + 0.5, X ∈ [dx-0.5, dx+0.5)
  //   좌측면   : 칸 (dx, dy)의 왼쪽 경계 X = dx - 0.5 (dx ≤ 0일 때 오른쪽에서 보인다)
  //   우측면   : 칸 (dx, dy)의 오른쪽 경계 X = dx + 0.5 (dx ≥ 0)
  function hitDepth(kind, dx, dy, sx) {
    const k = K[sx];
    if (kind === 'front') {
      const t = dy + 0.5 + OFF;
      const X = k * t;
      return X >= dx - 0.5 && X < dx + 0.5 && t > NEAR ? t : NaN;
    }
    const e = kind === 'left' ? dx - 0.5 : dx + 0.5;
    if (k === 0) return NaN;
    const t = e / k;
    if (!(t > NEAR)) return NaN;
    const z = t - OFF;
    return z >= dy - 0.5 && z < dy + 0.5 ? t : NaN;
  }

  function makeSlot(kind, dx, dy, from) {
    const t = new Float64Array(W).fill(NaN);
    if (from) {
      // 왼쪽 짝을 좌우로 뒤집는다 (K[W-1-sx] = -K[sx])
      for (let sx = 0; sx < W; sx++) t[sx] = from.t[W - 1 - sx];
    } else if (kind === 'front' && dx === 0) {
      // 가운데 정면: 왼쪽 절반만 구하고 거울로 채운다
      for (let sx = 0; sx < W / 2; sx++) t[sx] = t[W - 1 - sx] = hitDepth(kind, dx, dy, sx);
    } else {
      for (let sx = 0; sx < W; sx++) t[sx] = hitDepth(kind, dx, dy, sx);
    }
    const cols = [];
    for (let sx = 0; sx < W; sx++) if (!Number.isNaN(t[sx])) cols.push(sx);
    return { kind, dx, dy, t, cols: Int16Array.from(cols), mirrored: !!from };
  }

  // 슬롯 표. slots는 그리는 순서(먼 곳 → 가까운 곳)로 놓는다:
  //   줄은 먼 줄부터. 한 줄 안에서는 정면(줄의 끝 경계라 가장 멀다) → 옆면 바깥쪽 → 옆면 안쪽.
  function build(depth = DEPTH) {
    const slots = [];
    const lefts = {};
    for (let dy = depth - 1; dy >= 0; dy--) {
      const row = [];
      // 이 줄에서 화면에 걸칠 수 있는 옆 칸 범위 (광선 기울기 |k| ≤ W/2/F)
      const reach = Math.ceil((dy + 0.5 + OFF) * (W / 2 / F) + 0.5);
      for (let dx = -reach; dx <= 0; dx++) {
        const s = makeSlot('front', dx, dy);
        if (s.cols.length) { row.push(s); lefts[`front:${dx}:${dy}`] = s; }
      }
      for (let dx = 1; dx <= reach; dx++) {
        const s = makeSlot('front', dx, dy, lefts[`front:${-dx}:${dy}`]);
        if (s.cols.length) row.push(s);
      }
      for (let dx = -reach; dx <= 0; dx++) {          // 왼쪽 옆면: 바깥쪽부터
        const s = makeSlot('left', dx, dy);
        if (s.cols.length) { row.push(s); lefts[`left:${dx}:${dy}`] = s; }
      }
      for (let dx = reach; dx >= 0; dx--) {            // 오른쪽 옆면: 왼쪽 짝의 거울, 바깥쪽부터
        const s = makeSlot('right', dx, dy, lefts[`left:${-dx}:${dy}`]);
        if (s.cols.length) row.push(s);
      }
      slots.push(...row);
    }
    slots.forEach((s, i) => { s.index = i; });
    // 가림 표: 나보다 나중에(가깝게) 그려지고 내 세로줄을 전부 덮는 슬롯들
    for (const b of slots) {
      b.occluders = [];
      for (let j = b.index + 1; j < slots.length; j++) {
        const a = slots[j];
        if (b.cols.every(sx => !Number.isNaN(a.t[sx]))) b.occluders.push(j);
      }
    }
    // reach: 슬롯 표가 다루는 가장 먼 깊이 (맨 끝 줄의 정면)
    return { slots, K, depth, reach: depth - 0.5 + OFF };
  }

  HE.StripView = { build, hitDepth, DEPTH };
})(typeof window !== 'undefined' ? window : globalThis);
