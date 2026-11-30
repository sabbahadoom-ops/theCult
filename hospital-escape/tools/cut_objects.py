#!/usr/bin/env python3
"""오브젝트 정면도 시트에서 한 장씩 잘라 상자 앞면 텍스처로 만든다.

사용법:  python3 tools/cut_objects.py          (numpy, opencv-python-headless, Pillow 필요)
입력:   art/source/objects-a.png …           ChatGPT로 생성한 시트 (사용자 제공). 단색 회색 바탕에 타일이 떨어져 있다
출력:   art/obj-<모델>.png                    배경 투명, 높이 FACE_H

- 바탕은 테두리에서 이어진 회색만 지운다 (물건 안쪽의 회색 — 유리·종이 — 은 남는다). 다리 사이 틈은 투명해진다
- 타일은 위 줄부터 왼쪽→오른쪽 순서로 SHEETS의 모델 이름에 붙인다
- 게임은 그림의 가로세로 비율대로 상자 폭을 정한다 (render.js drawBox). 그래서 비율을 맞춰 자르지 않아도 된다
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
}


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
        path = os.path.join(OUT, f'obj-{name}.png')
        Image.fromarray(img, 'RGBA').save(path, optimize=True)
        print(f'{path}  {ow}x{FACE_H}  (비율 {bw / bh:.2f})  {os.path.getsize(path) // 1024}KB')


if __name__ == '__main__':
    for sheet, names in SHEETS.items():
        cut(sheet, names)
