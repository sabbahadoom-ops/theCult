#!/usr/bin/env python3
"""오브젝트 정면도 시트에서 한 장씩 잘라 상자 앞면 텍스처로 만든다.

사용법:  python3 tools/cut_objects.py          (numpy, opencv-python-headless, Pillow 필요)
입력:   art/source/objects-a.png …           ChatGPT로 생성한 시트 (사용자 제공). 단색 회색 바탕에 타일이 떨어져 있다
출력:   art/obj-<모델>.png                    배경 투명, 높이 FACE_H

- 바탕은 테두리에서 이어진 회색만 지운다 (물건 안쪽의 회색 — 유리·종이 — 은 남는다). 다리 사이 틈은 투명해진다
- 타일은 위 줄부터 왼쪽→오른쪽 순서로 SHEETS의 모델 이름에 붙인다. '모델@top'·'모델@end'는 윗면·끝면 그림 (낮은 물건)
- 게임은 그림의 가로세로 비율대로 상자 폭을 정한다 (render.js drawBox). 그래서 비율을 맞춰 자르지 않아도 된다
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

SHEETS = {
    'objects-a.png': ['cabinet', 'locker', 'vending_machine', 'file_cabinet', 'safe', 'shelf'],
    'objects-b.png': ['generator_panel', 'control_panel', 'first_aid_box', 'payphone', 'terminal', 'fire_cabinet'],
    'objects-c.png': ['television', 'monitor', 'mirror'],
}

# 연 뒤의 모습 (art/obj-<모델>-open.png): holes의 사각형 [x0, y0, x1, y1] (잘라 낸 그림의 점 좌표, 높이 FACE_H 기준)을
# patch 자리의 무늬(빈 유리 뒷면 등)를 깔아 메운다. 소화전함 — 도끼를 꺼낸 자리
OPEN = {
    'fire_cabinet': {'holes': [(84, 26, 139, 58), (106, 26, 139, 154)], 'patch': (68, 22, 86, 50)},
}
# 메우는 색: 패치의 평균 색에서 아래로 갈수록 조금 어둡게 (유리 안쪽 그늘) + 패치의 잔무늬 → 반복 줄무늬 없이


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
    Image.fromarray(np.dstack([np.clip(out, 0, 255).astype(np.uint8), img[..., 3]]), 'RGBA').save(path, optimize=True)
    print(f'{path}  (연 모습)')


def cut(sheet, names):
    rgb = np.array(Image.open(os.path.join(SRC, sheet)).convert('RGB')).astype(np.int16)
    h, w = rgb.shape[:2]
    bg = np.median(np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]]), axis=0)
    near = (np.abs(rgb - bg).max(axis=2) < 14).astype(np.uint8)
    # 테두리에서 이어진 바탕만
    flood = near.copy()
    mask = np.zeros((h + 2, w + 2), np.uint8)
    for x, y in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        if flood[y, x]: cv2.floodFill(flood, mask, (x, y), 2)
    fg = (flood != 2).astype(np.uint8)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(fg)
    tiles = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] > h * w * 0.01]
    if len(tiles) != len(names):
        raise SystemExit(f'{sheet}: 타일 {len(tiles)}개를 찾았는데 이름은 {len(names)}개')
    # 위 줄부터 (중심 y를 줄 높이로 묶어서), 그 안에서 왼쪽부터
    rows = sorted(tiles, key=lambda i: stats[i, cv2.CC_STAT_TOP] + stats[i, cv2.CC_STAT_HEIGHT] / 2)
    row_h = h / 4
    rows.sort(key=lambda i: (round((stats[i, cv2.CC_STAT_TOP] + stats[i, cv2.CC_STAT_HEIGHT] / 2) / row_h), stats[i, cv2.CC_STAT_LEFT]))
    for name, i in zip(names, rows):
        x, y, bw, bh = (stats[i, k] for k in (cv2.CC_STAT_LEFT, cv2.CC_STAT_TOP, cv2.CC_STAT_WIDTH, cv2.CC_STAT_HEIGHT))
        al = (lab[y:y + bh, x:x + bw] == i).astype(np.float32)
        al = cv2.GaussianBlur(al, (0, 0), 0.7)
        al = np.clip((al - 0.35) / 0.4, 0, 1)
        crop = rgb[y:y + bh, x:x + bw].astype(np.float32)
        ow = max(1, round(bw * FACE_H / bh))
        pre = cv2.resize(crop * al[..., None], (ow, FACE_H), interpolation=cv2.INTER_AREA)
        a = cv2.resize(al, (ow, FACE_H), interpolation=cv2.INTER_AREA)
        col = np.where(a[..., None] > 1e-3, pre / np.maximum(a[..., None], 1e-3), 0)
        img = np.dstack([np.clip(col, 0, 255), np.clip(a * 255, 0, 255)]).astype(np.uint8)
        path = os.path.join(OUT, f'obj-{name.replace("@", "-")}.png')   # 'bed@top' → obj-bed-top.png
        Image.fromarray(img, 'RGBA').save(path, optimize=True)
        print(f'{path}  {ow}x{FACE_H}  (비율 {bw / bh:.2f})  {os.path.getsize(path) // 1024}KB')
        if name in OPEN: make_open(name, img)


if __name__ == '__main__':
    for sheet, names in SHEETS.items():
        cut(sheet, names)
