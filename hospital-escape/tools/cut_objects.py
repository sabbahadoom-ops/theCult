#!/usr/bin/env python3
"""오브젝트 정면도 시트에서 한 장씩 잘라 상자 앞면 텍스처로 만든다.

사용법:  python3 tools/cut_objects.py          (numpy, opencv-python-headless, Pillow 필요)
입력:   art/source/objects-a.png …           ChatGPT로 생성한 시트 (사용자 제공). 단색 회색 바탕에 타일이 떨어져 있다
출력:   art/obj-<모델>.png                    배경 투명, 높이 FACE_H

- 바탕은 테두리에서 이어진 회색을 지운다 (물건 안쪽의 회색 — 유리·종이 — 은 남는다). 다리 사이 틈은 투명해진다.
  물건에 갇힌 바탕(바퀴살 사이 등)은 HOLES·INNER_BG 시트만 지운다
- 타일은 위 줄부터 왼쪽→오른쪽 순서로 SHEETS의 모델 이름에 붙인다. '모델@end'는 끝면 그림 (침대·수술대를 긴 쪽으로 볼 때),
  '모델@top'은 윗면 그림 (그림 입힌 상자 faces.<모델>.top — 침대·수술대·책상·카트), None은 건너뛴다
- 게임은 그림의 가로세로 비율대로 상자 폭을 정한다 (render.js artGeometry — 정면 물건). 그래서 비율을 맞춰 자르지 않아도 된다
- OPEN에 적은 모델은 연 뒤의 모습도 만든다 (지울 자리를 빈 곳의 무늬로 메운다)
"""
import os
import numpy as np
import cv2
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SRC = os.path.join(ROOT, 'art', 'source')
OUT = os.path.join(ROOT, 'art')
FACE_H = 192
MAX_SIDE = 256

SHEETS = {
    'objects-a.png': ['cabinet', 'locker', 'vending_machine', 'file_cabinet', 'safe', 'shelf'],
    'objects-b.png': ['generator_panel', 'control_panel', 'first_aid_box', 'payphone', 'terminal', 'fire_cabinet'],
    'objects-c.png': ['television', 'monitor', 'mirror'],
    'objects-d.png': ['bed@top', 'bed', 'bed@end', 'operating_table@top', 'operating_table', 'operating_table@end'],
    'objects-e.png': ['lab_desk@top', 'lab_desk', 'reception_desk@top', 'reception_desk', 'instrument_cart@top', 'instrument_cart'],
    # 병원 소품 (art/REQUESTS.md 시트 F·G·H·I). 파일이 없으면 건너뛴다
    'objects-f.png': ['document_stack@top', 'document_stack', 'crash_cart@top', 'crash_cart', 'waiting_chairs@top', 'waiting_chairs'],
    'objects-g.png': ['wheelchair', 'iv_pole', 'oxygen_tank', 'waste_bin', 'laundry_cart', None],   # 빌보드 (sprites). 표본 병은 시트 N 것으로 바꿨다
    'objects-h.png': ['gurney@top', 'gurney', 'gurney@end'],
    'objects-i.png': ['xray_viewer', 'wall_clock', 'bulletin_board', 'fire_extinguisher', 'privacy_curtain', 'bedside_items'],
    # 방 종류별 소품·NPC (art/REQUESTS.md 시트 J·K·L·M, 2026-12-03 받음)
    'objects-j.png': ['toilet_stall', 'wall_sink', 'urinal', 'hand_dryer', 'mop_bucket', 'shower_head'],
    'objects-k.png': ['pos_counter@top', 'pos_counter', 'pharmacy_counter@top', 'pharmacy_counter', 'office_desk@top', 'office_desk'],
    'objects-l.png': ['snack_rack', 'drink_cooler', 'medicine_shelf', 'ticket_machine', 'wet_floor_sign', 'basket_stack'],
    'objects-m.png': ['patient409', 'old_woman', 'doctor', 'clerk', 'outpatient'],   # NPC (sprites.<모델>.image)
    # 시트 N (부탁 목록 밖, 사용자가 더 만들어 줌): 협탁 윗면·정면, 손가락 일곱 개인 표본 병 (시트 G 것을 바꾼다)
    'objects-n.png': ['nightstand@top', 'nightstand', 'specimen_jar'],
}
# 가까이 붙은 조각을 한 타일로 묶는 거리(점). 협탁 소품(라디오·컵·꽃병)처럼 여러 조각인 타일, 링거 줄처럼 끊겨 보일 수 있는 가는 부분
MERGE = {'objects-g.png': 25, 'objects-i.png': 41}
# None: 쓰지 않는 타일. 그림 입힌 상자 가운데 눈높이보다 낮은 것(침대·수술대·실험대·접수대·기구 카트)은 윗면 그림을 쓴다
# 테두리와 이어지지 않은 바탕(침대 머리판 창살 사이, 카트 아래 칸)도 지우는 시트. 바탕색과 아주 가깝고 넓은 곳만
HOLES = {'objects-d.png', 'objects-e.png'}
# 물건에 갇힌 바탕을 더 꼼꼼히 지우는 시트 (clear_inner_bg): 바퀴살 사이, 들것 X자 틀, 산소통 틀 안, 커튼 고리 사이,
# 링거 줄 고리 안. 회색 바탕 조각은 좁은 틈(바탕색에서 조금 먼 가장자리)까지, 그늘·빛 번짐으로 바탕보다 밝거나 어두워진
# 곳은 매끈하게 이어지는 무채색만 따라가 지운다. 유리·거울·필름이 회색인 시트(c 텔레비전·모니터·거울)에는 쓰지 않는다
INNER_BG = {'objects-f.png', 'objects-g.png', 'objects-h.png', 'objects-i.png', 'objects-j.png', 'objects-l.png', 'objects-n.png'}

# 잘라 낸 상자 안에서 다시 남길 부분 [왼, 위, 오른, 아래] (0~1). 윗면 그림에서 틀 밖으로 늘어진 끈·사슬을 빼고 바닥 면만 남긴다
TRIM = {
    'bed@top': (0, 0.03, 1, 0.87),
    'operating_table@top': (0, 0.06, 1, 0.71),   # 위아래로 늘어진 사슬·수갑
    'lab_desk@top': (0, 0.03, 1, 1),             # 위로 삐져나온 스탠드 갓
    'instrument_cart@top': (0.055, 0, 0.945, 1),  # 좌우 손잡이 (옆면 난간이 따로 있다)
    'crash_cart@top': (0.09, 0, 0.91, 1),         # 좌우 손잡이
    'gurney@top': (0, 0.16, 1, 1),                # 머리 쪽에서 위로 튀어나온 링거 고리
    'gurney': (0, 0.33, 1, 1),                    # 링거 고리 기둥은 밑동만 남긴다 (상자 높이가 매트리스 근처가 되게)
    'gurney@end': (0, 0.30, 1, 1),
}

# 연 뒤의 모습 (art/obj-<모델>-open.png): holes의 사각형 [x0, y0, x1, y1] (잘라 낸 그림의 점 좌표, 높이 FACE_H 기준)을
# patch 자리의 무늬(빈 유리 뒷면 등)를 깔아 메운다. 소화전함 — 도끼를 꺼낸 자리
OPEN = {
    'fire_cabinet': {'holes': [(84, 26, 139, 58), (106, 26, 139, 154)], 'patch': (68, 22, 86, 50)},
}
# 메우는 색: 패치의 평균 색에서 아래로 갈수록 조금 어둡게 (유리 안쪽 그늘) + 패치의 잔무늬 → 반복 줄무늬 없이


def save_small(img, path):
    """256색 팔레트 PNG (알파 포함). 렌더러가 디더링·조명으로 다시 칠하므로 색 손실은 거의 안 보인다"""
    im = Image.fromarray(img, 'RGBA').quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    im.save(path, optimize=True)


def make_open(name, img):
    cfg = OPEN[name]
    rgb = img[..., :3].astype(np.float32).copy()
    px0, py0, px1, py1 = cfg['patch']
    patch = rgb[py0:py1, px0:px1].copy()
    ph, pw = patch.shape[:2]
    mask = np.zeros(rgb.shape[:2], np.float32)
    for x0, y0, x1, y1 in cfg['holes']:
        mask[y0:y1, x0:x1] = 1
    soft = cv2.GaussianBlur(mask, (0, 0), 1.0)   # 가장자리만 살짝 섞는다
    ys, xs = np.mgrid[0:rgb.shape[0], 0:rgb.shape[1]]
    detail = patch - cv2.GaussianBlur(patch, (0, 0), 3)
    tiled = detail[(ys - py0) % ph, (xs - px0) % pw]
    y0 = min(h[1] for h in cfg['holes']); y1 = max(h[3] for h in cfg['holes'])
    shade = 1 - 0.18 * np.clip((ys - y0) / max(1, y1 - y0), 0, 1)
    fill = patch.reshape(-1, 3).mean(axis=0) * shade[..., None] + tiled * 0.8
    out = rgb * (1 - soft[..., None]) + fill * soft[..., None]
    path = os.path.join(OUT, f'obj-{name}-open.png')
    save_small(np.dstack([np.clip(out, 0, 255).astype(np.uint8), img[..., 3]]), path)
    print(f'{path}  (연 모습)')


def clear_inner_bg(rgb, d, flood, fg):
    """flood: 1 = 테두리와 안 이어진 바탕색 가까운 점, 2 = 테두리 바탕. 갇힌 바탕을 fg에서 뺀다"""
    sat = rgb.max(axis=2) - rgb.min(axis=2)
    n, lab, st, _ = cv2.connectedComponentsWithStats((flood == 1).astype(np.uint8), connectivity=4)
    gone = np.zeros(d.shape, bool)
    seeds = []
    for k in range(1, n):
        x, y, bw, bh, a = (int(v) for v in st[k])
        if a < 8: continue   # 물건 표면의 작은 하이라이트
        m = lab[y:y + bh, x:x + bw] == k
        dd, ss = d[y:y + bh, x:x + bw][m], sat[y:y + bh, x:x + bw][m]
        # 넓은 바탕 조각(바탕색 그대로인 점이 많다) 또는 좁은 틈(가장자리 색이 섞여 조금 멀지만 무채색)
        # 좁은 틈은 두께 3점 이상만 — 의자 비닐의 가는 긁힘 같은 하이라이트(6×2점)에 구멍이 나지 않게
        if (ss.mean() < 5 and (dd < 6).mean() > 0.4) or (ss.mean() < 12 and dd.mean() < 11 and min(bw, bh) >= 3):
            gone[y:y + bh, x:x + bw] |= m
            iy, ix = np.argwhere(m)[np.argmin(dd)]
            seeds.append((x + int(ix), y + int(iy)))
    # 조각에서 매끈하게 이어진 무채색 (응급 카트 손잡이 안쪽처럼 빛이 번져 바탕보다 밝은 곳). 물건 윤곽에서 멈춘다
    block = np.pad(((sat > 6) | (flood == 2)).astype(np.uint8), 1, constant_values=1)
    img = np.ascontiguousarray(rgb.astype(np.uint8))
    for sx, sy in seeds:
        cv2.floodFill(img, block, (sx, sy), 0, (4, 4, 4), (4, 4, 4), 4 | cv2.FLOODFILL_MASK_ONLY | (2 << 8))
    gone |= block[1:-1, 1:-1] == 2
    fg[gone] = 0
    return fg


def cut(sheet, names):
    rgb = np.array(Image.open(os.path.join(SRC, sheet)).convert('RGB')).astype(np.int16)
    h, w = rgb.shape[:2]
    bg = np.median(np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]]), axis=0)
    d = np.abs(rgb - bg).max(axis=2)
    near = (d < 14).astype(np.uint8)
    # 테두리에서 이어진 바탕만
    flood = near.copy()
    mask = np.zeros((h + 2, w + 2), np.uint8)
    for x, y in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        if flood[y, x]: cv2.floodFill(flood, mask, (x, y), 2)
    fg = (flood != 2).astype(np.uint8)
    if sheet in HOLES:
        tight = (np.abs(rgb - bg).max(axis=2) < 7).astype(np.uint8)
        n2, lab2, st2, _ = cv2.connectedComponentsWithStats(tight)
        for k in range(1, n2):
            if st2[k, cv2.CC_STAT_AREA] > 120: fg[lab2 == k] = 0
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    if sheet in INNER_BG: fg = clear_inner_bg(rgb, d, flood, fg)   # 열기(OPEN) 뒤에 — 가는 바퀴살이 지워지지 않게
    if sheet in MERGE:   # 묶을 때는 부풀린 마스크로 이름표를 붙이고, 그림의 알파는 원래 마스크
        k = MERGE[sheet]
        n, lab, stats, _ = cv2.connectedComponentsWithStats(cv2.dilate(fg, np.ones((k, k), np.uint8)))
        lab = np.where(fg > 0, lab, 0)
    else:
        n, lab, stats, _ = cv2.connectedComponentsWithStats(fg)
    tiles = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] > h * w * 0.01]
    if len(tiles) != len(names):
        raise SystemExit(f'{sheet}: 타일 {len(tiles)}개를 찾았는데 이름은 {len(names)}개')
    # 위 줄부터, 그 안에서 왼쪽부터. 중심이 앞 줄의 세로 범위 안에 들면 같은 줄 (높이가 다른 윗면·정면 쌍도 한 줄로)
    lines = []
    for i in sorted(tiles, key=lambda i: stats[i, cv2.CC_STAT_TOP] + stats[i, cv2.CC_STAT_HEIGHT] / 2):
        top, hh = stats[i, cv2.CC_STAT_TOP], stats[i, cv2.CC_STAT_HEIGHT]
        cy = top + hh / 2
        if lines and lines[-1][0] <= cy <= lines[-1][1]:
            lines[-1][0], lines[-1][1] = min(lines[-1][0], top), max(lines[-1][1], top + hh); lines[-1][2].append(i)
        else:
            lines.append([top, top + hh, [i]])
    rows = [i for _, _, line in lines for i in sorted(line, key=lambda i: stats[i, cv2.CC_STAT_LEFT])]
    for name, i in zip(names, rows):
        if name is None: continue
        x, y, bw, bh = (int(stats[i, k]) for k in (cv2.CC_STAT_LEFT, cv2.CC_STAT_TOP, cv2.CC_STAT_WIDTH, cv2.CC_STAT_HEIGHT))
        if name in TRIM:
            l, t, r, b = TRIM[name]
            x, y, bw, bh = x + round(bw * l), y + round(bh * t), round(bw * (r - l)), round(bh * (b - t))
        al = (lab[y:y + bh, x:x + bw] == i).astype(np.float32)
        al = cv2.GaussianBlur(al, (0, 0), 0.7)
        al = np.clip((al - 0.35) / 0.4, 0, 1)
        crop = rgb[y:y + bh, x:x + bw].astype(np.float32)
        # 높이 FACE_H, 단 긴 변은 MAX_SIDE까지 (윗면처럼 비스듬히만 보이는 넓은 그림은 작게 — 빌드 용량)
        oh = FACE_H
        ow = max(1, round(bw * oh / bh))
        if ow > MAX_SIDE: ow, oh = MAX_SIDE, max(1, round(bh * MAX_SIDE / bw))
        if '@top' in name: ow, oh = max(1, ow // 2), max(1, oh // 2)   # 윗면은 비스듬히만 보인다
        pre = cv2.resize(crop * al[..., None], (ow, oh), interpolation=cv2.INTER_AREA)
        a = cv2.resize(al, (ow, oh), interpolation=cv2.INTER_AREA)
        col = np.where(a[..., None] > 1e-3, pre / np.maximum(a[..., None], 1e-3), 0)
        img = np.dstack([np.clip(col, 0, 255), np.clip(a * 255, 0, 255)]).astype(np.uint8)
        path = os.path.join(OUT, f'obj-{name.replace("@", "-")}.png')   # 'bed@top' → obj-bed-top.png
        save_small(img, path)
        print(f'{path}  {ow}x{oh}  (비율 {bw / bh:.2f})  {os.path.getsize(path) // 1024}KB')
        if name in OPEN: make_open(name, img)


if __name__ == '__main__':
    for sheet, names in SHEETS.items():
        if not os.path.isfile(os.path.join(SRC, sheet)):
            print(f'{sheet}: 없음 — 건너뜀'); continue
        cut(sheet, names)
