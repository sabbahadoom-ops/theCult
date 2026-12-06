#!/usr/bin/env python3
"""회상 컷씬 그림을 잘라 art/flashback-<장면>-<컷>.png로 만든다.

사용법:  python3 -I tools/cut_flashbacks.py          (numpy, Pillow 필요)
입력:   art/source/flashback-*.webp      ChatGPT로 생성한 그림 (사용자 제공, 받은 그대로 — 부탁서 art/requests/done/flashback-cutscenes.md)
출력:   art/flashback-<장면>-<컷>.png    높이 OUT_H 이하로 줄인 한 장씩

- 시트(SHEETS)는 검은 줄(칸 사이 틈)로 칸을 나눈다: 먼저 가로로 긴 검은 줄로 줄을 나누고, 줄마다 세로 검은 줄로 칸을 나눈다.
  칸은 위 줄부터 왼쪽→오른쪽 순서로 이름을 붙인다 (None은 건너뛴다)
- 한 장짜리(SINGLES)는 그대로 줄이기만 한다. 같은 컷이 시트에도 있으면 한 장짜리가 이긴다 (나중에 쓴다)
- 게임은 그림을 320×220 화면에 꽉 차게(가장자리를 잘라) 천천히 당겨 보여 준다 (src/scenes.js shotImage)
"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SRC = os.path.join(ROOT, 'art', 'source')
OUT = os.path.join(ROOT, 'art')
OUT_H = 480        # src/art.js FLASH_H — 게임이 읽을 때 이 높이로 줄인다
DARK = 40          # 칸 사이 틈: 가장 밝은 채널이 이보다 어두운 점
GAP_RATIO = 0.9    # 한 줄(세로줄)의 이만큼이 어두우면 틈

# 2026-12-04 받음: 시트 한 장(10칸) + 이상 반응 컷 1~3 큰 그림, 2026-12-05 컷 4~7, 2026-12-06 프롤로그 1~5
SHEETS = {
    'flashback-sheet.webp': [
        'gurney-1', 'gurney-2', 'gurney-3',
        'procedure-1', 'procedure-2', 'procedure-3', 'procedure-4',
        'anomaly-1', 'anomaly-2', 'anomaly-3',
    ],
}
SINGLES = {
    'flashback-anomaly-1.webp': 'anomaly-1',
    'flashback-anomaly-2.webp': 'anomaly-2',
    'flashback-anomaly-3.webp': 'anomaly-3',
    # 2026-12-05 받음 (부탁서 art/requests/done/flashback-anomaly-horns.md, 받은 PNG를 webp로): 뿔이 자라는 순서
    'flashback-anomaly-4.webp': 'anomaly-4',   # 경보, 등빛이 등 안에서 뿔 모양으로 휜다
    'flashback-anomaly-5.webp': 'anomaly-5',   # 빛의 뿔이 등 위로 솟는다
    'flashback-anomaly-6.webp': 'anomaly-6',   # 뿔이 굳고 전구 둘이 붉은 눈, 사람들은 실루엣
    'flashback-anomaly-7.webp': 'anomaly-7',   # 등 자체가 염소 얼굴 — 그릇 밖으로 밀려난 것
    # 2026-12-06 받음 (부탁서 art/requests/done/prologue.md, 받은 PNG를 webp로): 프롤로그 — 일상에서 쓰러지기까지
    'flashback-prologue-1.webp': 'prologue-1',   # 저녁 지하철 안, 지친 승객들
    'flashback-prologue-2.webp': 'prologue-2',   # 손에 든 휴대폰에 막 온 메시지 말풍선
    'flashback-prologue-3.webp': 'prologue-3',   # 해 질 녘 건널목, 빨간불, 기다리는 사람들
    'flashback-prologue-4.webp': 'prologue-4',   # 같은 건널목이 겹치고 줄무늬가 물결친다 (이명·어지럼)
    'flashback-prologue-5.webp': 'prologue-5',   # 쓰러져 땅에 닿은 눈높이, 빛나는 휴대폰, 달려오는 사람들
}


def runs(mask):
    """True가 이어진 구간 [(시작, 끝)]"""
    out, start = [], None
    for i, v in enumerate(mask):
        if v and start is None: start = i
        if not v and start is not None: out.append((start, i - 1)); start = None
    if start is not None: out.append((start, len(mask) - 1))
    return out


def between(gaps, n):
    """틈 구간 사이의 칸 [(시작, 끝)] (가장자리 틈 바깥은 버린다)"""
    cells, prev = [], -1
    for a, b in gaps + [(n, n)]:
        if a - prev > 8: cells.append((prev + 1, a - 1))
        prev = b
    return cells


def panels(img):
    a = np.asarray(img.convert('RGB')).max(axis=2) < DARK
    out = []
    for y0, y1 in between(runs(a.mean(axis=1) > GAP_RATIO), a.shape[0]):
        band = a[y0:y1 + 1]
        for x0, x1 in between(runs(band.mean(axis=0) > GAP_RATIO), a.shape[1]):
            out.append((x0, y0, x1 + 1, y1 + 1))
    return out


def save(img, name):
    k = min(1.0, OUT_H / img.height)
    if k < 1: img = img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)
    path = os.path.join(OUT, f'flashback-{name}.png')
    img.convert('RGB').save(path, optimize=True)
    print(f'  {os.path.relpath(path, ROOT)}  {img.width}×{img.height}')


def main():
    for sheet, names in SHEETS.items():
        p = os.path.join(SRC, sheet)
        if not os.path.exists(p): print(f'{sheet}: 없음 — 건너뜀'); continue
        img = Image.open(p)
        boxes = panels(img)
        print(f'{sheet}: 칸 {len(boxes)}개')
        if len(boxes) != len(names): raise SystemExit(f'{sheet}: 칸 {len(boxes)}개인데 이름은 {len(names)}개')
        for box, name in zip(boxes, names):
            if name: save(img.crop(box), name)
    for single, name in SINGLES.items():
        p = os.path.join(SRC, single)
        if not os.path.exists(p): print(f'{single}: 없음 — 건너뜀'); continue
        print(f'{single}:')
        save(Image.open(p), name)


if __name__ == '__main__':
    main()
