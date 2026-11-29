#!/usr/bin/env python3
"""배경이 이미 투명한 그림(PNG)을 게임용으로 다듬는다.

사용법:  python3 tools/prep_art.py          (numpy, opencv-python-headless, Pillow 필요)
입력:   art/source/<이름>.png               ChatGPT로 생성한 투명 배경 그림 (사용자 제공)
출력:   art/<이름>.png

- ChatGPT 그림은 몸 안쪽 알파가 250 언저리이고 바깥에 옅은 얼룩이 있다 → 알파를 0/255 쪽으로 정리
- 작은 부스러기를 지우고, 그림에 맞춰 여백을 자른 뒤 알파를 곱한 상태로 줄인다
- 같은 GROUPS에 든 그림은 같은 틀로 잘라, 상태가 바뀌어 그림을 갈아 끼울 때 위치가 어긋나지 않게 한다
- 바포메트 '불균형'은 굳은 그림의 왼쪽 반과 녹은 그림의 오른쪽 반을 찢어 붙여 만든다

- HALOS에 든 그림은 머리 뒤 둥근 후광(원반)을 지운다 (방법은 cut_monsters.halo_mask와 같다)

시트 한 장에서 잘라 낸 그림(갓파·바포메트 기본)은 tools/cut_monsters.py.
"""
import os
import numpy as np
import cv2
from PIL import Image
from cut_monsters import halo_mask

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SRC = os.path.join(ROOT, 'art', 'source')
OUT = os.path.join(ROOT, 'art')

# 이름: 출력 높이 (몬스터 256, 복도 빌보드는 화면에서 작게 나오므로 같은 높이로 충분)
ITEMS = {
    'baphomet-solve': 256,
    'baphomet-coagula': 256,
    'kappa-dry': 256,
    'guard': 256,
    'nurse': 256,
    'onmoraki': 256,
    'rokurokubi': 256,
}
GROUPS = [('baphomet-solve', 'baphomet-coagula')]

# 후광 지우기 (원본 그림 좌표). "후광 없이"라고 했는데도 로쿠로쿠비 2차 그림에 원반이 붙어 왔다.
#   clear: 확실히 원반뿐인 곳(비녀 위쪽), keep: 머리카락·뒷머리·얼굴 — 원반과 색이 비슷해도 남긴다
# 원반의 검은 테두리는 keep 밖에서 어둡거나 반투명한 것만 지운다 (금색 비녀 장식이 테두리를 지나가므로)
HALOS = {
    'rokurokubi': dict(
        circle=(537, 174, 158), tol=30,
        clear=[(385, 110), (410, 70), (450, 40), (500, 22), (560, 20), (610, 32), (650, 55),
               (580, 70), (530, 82), (500, 100), (485, 130), (470, 150), (440, 175), (420, 185),
               (418, 240), (424, 280), (400, 285), (384, 240), (379, 180)],   # 왼쪽 띠: 아래쪽 줄의 원반 색도 재도록
        keep=[(500, 108), (540, 84), (585, 72), (700, 40), (1086, 40), (1086, 600), (600, 600), (560, 380),
              (520, 342), (478, 318), (468, 280), (466, 240), (472, 205), (478, 170), (486, 135)]),
}


def load(name):
    a = np.array(Image.open(os.path.join(SRC, name + '.png')).convert('RGBA')).astype(np.float32)
    rgb, al = a[..., :3], a[..., 3] / 255
    al = np.clip((al - 8 / 255) / ((245 - 8) / 255), 0, 1)
    if name in HALOS:
        cfg = HALOS[name]
        blur = cv2.GaussianBlur(rgb, (0, 0), 1.6)
        m = halo_mask(blur, **cfg)
        h, w = al.shape
        cx, cy, r = cfg['circle']
        yy, xx = np.mgrid[0:h, 0:w]
        d = np.hypot(xx - cx, yy - cy)
        keep = cv2.fillPoly(np.zeros((h, w), np.uint8), [np.array(cfg['keep'], np.int32)], 1) > 0
        lum = blur.mean(axis=2)
        m |= (d > r - 7) & (d <= r + 16) & ~keep & ((lum < 80) | (al < 0.9))   # 검은 테두리와 그 반투명 가장자리
        al = al * (1 - cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats((al > 0.25).astype(np.uint8))
    if n > 1:
        big = stats[1:, cv2.CC_STAT_AREA].max()
        for i in range(1, n):
            if stats[i, cv2.CC_STAT_AREA] < big * 0.002:
                al[lab == i] = 0
    return rgb, al


def bbox(al, m=2):
    ys, xs = np.where(al > 0.03)
    return (max(0, xs.min() - m), max(0, ys.min() - m), min(al.shape[1], xs.max() + 1 + m), min(al.shape[0], ys.max() + 1 + m))


def resize(rgb, al, oh):
    ow = max(1, round(rgb.shape[1] * oh / rgb.shape[0]))
    pre = cv2.resize(rgb * al[..., None], (ow, oh), interpolation=cv2.INTER_AREA)
    a = cv2.resize(al, (ow, oh), interpolation=cv2.INTER_AREA)
    rgb = np.where(a[..., None] > 1e-3, pre / np.maximum(a[..., None], 1e-3), 0)
    return np.dstack([np.clip(rgb, 0, 255), np.clip(a * 255, 0, 255)]).astype(np.uint8)


def save(name, img):
    path = os.path.join(OUT, name + '.png')
    Image.fromarray(img, 'RGBA').save(path, optimize=True)
    print(f'{path}  {img.shape[1]}x{img.shape[0]}  {os.path.getsize(path) // 1024}KB')


def torn(left, right, gap=0.06, seed=7):
    """left의 왼쪽 반과 right의 오른쪽 반을 들쭉날쭉한 세로 선으로 찢어 붙인다 (같은 크기의 RGB·알파 float).
    찢긴 가장자리는 붉게 달아오른 빛을 띤다."""
    (lr, la), (rr, ra) = left, right
    h, w = la.shape
    rng = np.random.default_rng(seed)
    n = 70
    knots = np.cumsum(rng.normal(0, w * 0.004, n)) + rng.normal(0, w * 0.012, n)   # 크게는 곧고 잘게 들쭉날쭉
    knots -= knots.mean()
    seam = w / 2 + np.interp(np.arange(h), np.linspace(0, h - 1, n), knots)
    xs = np.arange(w)[None, :]
    shift, dy = int(round(gap * w / 2)), int(h * 0.015)
    move = lambda a, sx, sy: np.roll(np.roll(a, sx, 1), sy, 0)
    halves = []
    for rgb, al, side, sx, sy in ((lr, la, xs < seam[:, None], -shift, dy), (rr, ra, xs > seam[:, None], shift, -dy)):
        a = al * side
        # 찢긴 선에서 가까운 픽셀일수록 붉은빛
        dist = np.abs(xs - seam[:, None])
        glow = np.clip(1 - dist / (w * 0.025), 0, 1)[..., None] ** 2 * (a[..., None] > 0)
        hot = rgb * (1 - glow * 0.75) + np.array([255, 96, 64], np.float32) * glow * 0.75
        halves.append((move(hot, sx, sy), move(a, sx, sy)))
    out_r, out_a = np.zeros_like(lr), np.zeros_like(la)
    for c, a in halves:
        out_r = np.where(a[..., None] > out_a[..., None], c, out_r)
        out_a = np.maximum(out_a, a)
    return out_r, out_a


def main():
    loaded = {n: load(n) for n in ITEMS}
    boxes = {n: bbox(al) for n, (_, al) in loaded.items()}
    for group in GROUPS:  # 같은 틀 = 합집합 상자
        bs = [boxes[n] for n in group]
        u = (min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs))
        for n in group: boxes[n] = u
    for n, oh in ITEMS.items():
        rgb, al = loaded[n]
        x0, y0, x1, y1 = boxes[n]
        save(n, resize(rgb[y0:y1, x0:x1], al[y0:y1, x0:x1], oh))
    # 불균형: 굳음(왼쪽) + 녹음(오른쪽)
    x0, y0, x1, y1 = boxes['baphomet-coagula']
    cr, ca = loaded['baphomet-coagula']
    sr, sa = loaded['baphomet-solve']
    px, py = int((x1 - x0) * 0.05), int((y1 - y0) * 0.02)   # 반쪽을 옮길 자리 (밀려난 픽셀이 반대편으로 넘어가지 않게)
    crop = lambda a: np.pad(a[y0:y1, x0:x1], [(py, py), (px, px)] + [(0, 0)] * (a.ndim - 2))
    r, a = torn((crop(cr), crop(ca)), (crop(sr), crop(sa)))
    bx0, by0, bx1, by1 = bbox(a)
    save('baphomet-imbalance', resize(r[by0:by1, bx0:bx1], a[by0:by1, bx0:bx1], ITEMS['baphomet-coagula']))


if __name__ == '__main__':
    main()
