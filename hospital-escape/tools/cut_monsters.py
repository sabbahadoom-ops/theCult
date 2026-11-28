#!/usr/bin/env python3
"""몬스터 그림 시트에서 한 마리씩 잘라 배경을 투명하게 만든다.

사용법:  python3 tools/cut_monsters.py
필요:   pip install rembg onnxruntime opencv-python-headless numpy Pillow
        (처음 실행할 때 rembg가 isnet-general-use 모델 약 180MB를 내려받는다)
입력:   art/source/monsters-chatgpt.png        ChatGPT로 생성한 1536×1024 시트 (사용자 제공)
출력:   art/<몬스터 id>.png                    배경 투명, 높이 256px

게임은 잘라 둔 PNG만 읽는다. 이 스크립트는 시트를 바꿨을 때만 다시 돌리면 된다.

1. 몬스터마다 사각형으로 자르고 rembg(ISNet)로 전경 알파를 얻는다.
2. 배경 안개와 색이 비슷해 모델이 놓치는 날개는 WINGS의 다각형 안에서
   '결'(흐린 배경과의 밝기 차)로 따로 골라 합친다. 기존 전경에 닿은 조각만 쓴다.
3. 옅은 안개 알파를 걷어 내고, 작은 부스러기를 지우고, 테두리에 맞춰 자른 뒤
   알파를 곱한 상태로 줄여(가장자리 번짐 방지) 저장한다.
4. 갓파·로쿠로쿠비는 머리 뒤 둥근 후광(원반)을 HALOS 설정으로 지운다.
"""
import os
import numpy as np
import cv2
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SRC = os.path.join(ROOT, 'art', 'source', 'monsters-chatgpt.png')
OUT_H = 256
MODEL = 'isnet-general-use'

# 몬스터 id: (x0, y0, x1, y1) — 시트 원본 좌표
BOXES = {
    'kappa':      (0, 280, 420, 960),
    'onmoraki':   (290, 40, 725, 760),
    'rokurokubi': (570, 30, 1110, 960),
    'baphomet':   (1030, 10, 1530, 900),
}

# 머리 뒤 둥근 후광을 지울 몬스터 (갓파는 후광이 접시 위에 버섯처럼 얹혀 보여서 지운다).
#   circle: 원 (cx, cy, r)       clear: 확실히 원반뿐인 영역 — 여기서 줄마다 원반 색을 잰다
#   tol: 원반 색과의 거리 허용치  keep: 원반과 색이 비슷해도 지우면 안 되는 곳(머리카락 등)
#   extend: 원반 아래쪽이 가려져 있으면 clear 아래로 색 변화를 이어서 어림한다
# 온모라키는 후광이 불꽃과 섞여 있고, 바포메트는 rembg가 이미 걷어 내서 그대로 둔다.
HALOS = {
    'kappa': dict(circle=(187, 411, 87), clear=[(95, 320), (285, 320), (285, 424), (95, 424)], tol=34, extend=True),
    'rokurokubi': dict(
        circle=(885, 155, 104), tol=30,
        clear=[(778, 150), (784, 98), (814, 64), (862, 46), (902, 45), (946, 60), (978, 90), (958, 96),
               (922, 90), (890, 88), (860, 90), (838, 106), (830, 134), (820, 154), (808, 172), (792, 180)],
        keep=[(837, 141), (845, 116), (862, 102), (888, 96), (916, 94), (937, 100), (950, 108), (1031, 96),
              (1031, 331), (901, 331), (870, 257), (857, 237), (850, 216), (843, 187), (838, 167)]),
}

# 모델이 놓치는 날개: (다각형(시트 좌표), 결 문턱값)
WINGS = {
    'onmoraki': ([(300, 300), (425, 320), (440, 470), (430, 560), (380, 600), (345, 575), (300, 540)], 6),
    'baphomet': ([(1385, 250), (1440, 185), (1536, 220), (1536, 615), (1470, 615), (1400, 520), (1350, 430)], 8),
}


def wing_mask(hp, poly, thresh, base, box):
    """다각형 안에서 결이 있는 곳을 고르고, 기존 전경(base)에 닿는 덩어리만 돌려준다 (시트 크기)."""
    h, w = hp.shape
    region = np.zeros((h, w), np.uint8)
    cv2.fillPoly(region, [np.array(poly, np.int32)], 255)
    m = ((hp > thresh) & (region > 0)).astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)))
    flood = m.copy()
    cv2.floodFill(flood, np.zeros((h + 2, w + 2), np.uint8), (0, 0), 255)
    m |= cv2.bitwise_not(flood)                       # 깃털 사이 구멍 메우기
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    m &= region
    x0, y0, x1, y1 = box
    fg = np.zeros((h, w), np.uint8)
    fg[y0:y1, x0:x1] = (base > 128) * 255
    near = cv2.dilate(fg, np.ones((9, 9), np.uint8))
    n, lab = cv2.connectedComponents(m)
    keep = np.zeros_like(m)
    for i in range(1, n):
        comp = lab == i
        if comp.sum() > 400 and (near[comp] > 0).any():
            keep[comp] = 255
    return keep


def halo_mask(blur, circle, clear, tol, keep=None, extend=False):
    """후광 원반에 해당하는 픽셀 (시트 크기 bool)."""
    h, w = blur.shape[:2]
    cx, cy, r = circle
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.hypot(xx - cx, yy - cy)
    inside = d <= r + 4
    poly = lambda pts: cv2.fillPoly(np.zeros((h, w), np.uint8), [np.array(pts, np.int32)], 1) > 0
    cl = poly(clear) & inside
    kp = poly(keep) if keep else np.zeros((h, w), bool)
    y0, y1 = max(0, cy - r - 4), min(h, cy + r + 5)
    # 줄마다 원반 색 = clear 안의 중앙값. clear가 없는 줄은 가까운 줄 값(extend면 기울기를 이어서)
    prof = np.full((h, 3), np.nan, np.float32)
    for y in range(y0, y1):
        row = cl[y] & (d[y] <= r - 4)
        if row.sum() >= 4:
            prof[y] = np.median(blur[y][row], axis=0)
    ys = np.where(~np.isnan(prof[:, 0]))[0]
    slope = (prof[ys[-1]] - prof[ys[-12]]) / (ys[-1] - ys[-12]) if extend else 0
    for y in range(y0, y1):
        if np.isnan(prof[y, 0]):
            near = ys[np.argmin(np.abs(ys - y))]
            prof[y] = prof[near] + (slope * (y - near) if y > near else 0)
    prof = np.clip(prof, 12, 255)
    dist = np.full((h, w), 999, np.float32)
    dist[y0:y1] = np.linalg.norm(blur[y0:y1] - prof[y0:y1, None, :], axis=2)
    # clear에서 시작해 원반 색을 따라 이어진 곳만
    grow = ((inside & (dist < tol) & ~kp) | cl).astype(np.uint8)
    _, lab = cv2.connectedComponents(grow, connectivity=4)
    ids = np.unique(lab[cl])
    m = np.isin(lab, ids[ids > 0])
    # 금색 테두리 고리: 지운 곳 옆이고 색이 크게 다르지 않으면 같이 지운다
    ring = (d > r - 6) & inside
    m |= ring & cv2.dilate(m.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool) & (dist < tol * 2.2)
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)).astype(bool)
    return m & inside & ~kp


def finish(rgb, alpha):
    a = alpha.astype(np.float32)
    a = np.clip((a - 12) / (230 - 12), 0, 1)          # 옅은 안개는 걷고 가장자리는 단단하게
    n, lab, stats, _ = cv2.connectedComponentsWithStats((a > 0.25).astype(np.uint8))
    if n > 1:
        big = stats[1:, cv2.CC_STAT_AREA].max()
        for i in range(1, n):
            if stats[i, cv2.CC_STAT_AREA] < big * 0.005:
                a[lab == i] = 0
    ys, xs = np.where(a > 0.03)
    m = 2
    y0, y1 = max(0, ys.min() - m), min(a.shape[0], ys.max() + 1 + m)
    x0, x1 = max(0, xs.min() - m), min(a.shape[1], xs.max() + 1 + m)
    rgb, a = rgb[y0:y1, x0:x1].astype(np.float32), a[y0:y1, x0:x1]
    oh = OUT_H
    ow = max(1, round(rgb.shape[1] * oh / rgb.shape[0]))
    pre = rgb * a[..., None]
    pre = cv2.resize(pre, (ow, oh), interpolation=cv2.INTER_AREA)
    a = cv2.resize(a, (ow, oh), interpolation=cv2.INTER_AREA)
    rgb = np.where(a[..., None] > 1e-3, pre / np.maximum(a[..., None], 1e-3), 0)
    return np.dstack([np.clip(rgb, 0, 255), np.clip(a * 255, 0, 255)]).astype(np.uint8)


def main():
    from rembg import remove, new_session  # 무거워서 실행할 때만 읽는다
    session = new_session(MODEL)
    sheet = np.array(Image.open(SRC).convert('RGB'))
    blur = cv2.GaussianBlur(sheet.astype(np.float32), (0, 0), 1.6)
    lum = cv2.cvtColor(sheet, cv2.COLOR_RGB2GRAY).astype(np.float32)
    lum = cv2.GaussianBlur(lum, (0, 0), 1.5)            # 하프톤 점무늬를 지우고
    hp = np.abs(lum - cv2.GaussianBlur(lum, (0, 0), 20))  # 흐린 배경과의 밝기 차 = 결
    os.makedirs(os.path.join(ROOT, 'art'), exist_ok=True)
    for mid, box in BOXES.items():
        x0, y0, x1, y1 = box
        crop = sheet[y0:y1, x0:x1]
        alpha = np.array(remove(Image.fromarray(crop), session=session))[:, :, 3]
        if mid in WINGS:
            poly, thresh = WINGS[mid]
            wing = wing_mask(hp, poly, thresh, alpha, box)[y0:y1, x0:x1]
            alpha = np.maximum(alpha, cv2.GaussianBlur(wing, (0, 0), 1.2))
        if mid in HALOS:
            halo = halo_mask(blur, **HALOS[mid])[y0:y1, x0:x1].astype(np.float32)
            alpha = (alpha * (1 - cv2.GaussianBlur(halo, (0, 0), 0.8))).astype(np.uint8)
        out = finish(crop, alpha)
        path = os.path.join(ROOT, 'art', f'{mid}.png')
        Image.fromarray(out, 'RGBA').save(path, optimize=True)
        print(f'{path}  {out.shape[1]}x{out.shape[0]}  {os.path.getsize(path) // 1024}KB')


if __name__ == '__main__':
    main()
