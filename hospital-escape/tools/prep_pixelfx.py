#!/usr/bin/env python3
"""전투 연출 일부를 PixelFX(patch-gg/pixelfx, MIT)로 구워 게임에 넣는다.

사용법:  python3 -I tools/prep_pixelfx.py <PixelFX 저장소 폴더>     (Node 18+, Pillow 필요)
입력:   PixelFX (https://github.com/patch-gg/pixelfx, MIT) — 효과가 그림이 아니라 코드라서, 그 저장소의 코드를
        Node로 돌려 프레임을 그린다 (tools/pixelfx_frames.mjs). 외부 코드 실행이므로 돌리기 전에 저장소를 읽어 볼 것.
출력:   art/fx/<이름>.png   고른 효과의 시트 (빈 테두리를 자르고 256색 팔레트로 줄임)
        data/fx.json       이 스크립트의 이름만 고친다 (나머지는 prep_fx.py의 PVFX Foundry 항목)

PixelFX 효과는 옆에서 본 화면 기준이라(원점이 바닥) 1인칭 전투에 맞는 것만 골랐다. 실제 전투 화면에서
지금 연출과 나란히 비교해서, 할퀴기·의례만 바꿨다 (타격 blunt-hit은 먼지 구름 위주라 회색 몬스터 위에서 흐렸다).
"""
import json, os, subprocess, sys, tempfile
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'art', 'fx')
FX_JSON = os.path.join(ROOT, 'data', 'fx.json')
ABOUT = ('전투 연출 스프라이트. tools/prep_fx.py가 PVFX Foundry 1.2 (CC0, nerijs)에서, tools/prep_pixelfx.py가 PixelFX (MIT, patch-gg)에서 '
         '골라 만든다. frames: [x, y, w, h, ms], scale: 화면에 그릴 배율 (적 그림 폭 100~160점에 맞춤)')
LIT = 4   # 이 알파보다 옅은 점은 버린다 (빛 꼬리)

# 게임 이름 → PixelFX 효과와 굽는 법
#   fps: 효과 시간 기준 표본 수, speed: 재생 배속(프레임 ms를 줄인다), margin: 캔버스 밖으로 넘치는 빛 여유,
#   scale: 게임에서 그릴 배율, pivot: None이면 보이는 범위 가운데, (t0, t1)이면 그 시간대 프레임들의 가운데
EFFECTS = {
    # 내가 맞음: 세 줄 할퀸 자국이 하얗게 달았다가 피 색으로 식고 점선 흉터가 남는다
    'claw': dict(id='melee/claw-swipe', fps=15, speed=1, margin=8, scale=2.6, pivot=None,
                 options={'palette': ['#160305', '#3e070b', '#7a0e14', '#b81b1c', '#e04a34', '#f09a76', '#ffdccb', '#ffffff'],
                          'sparks': ['#ffdccb', '#f09a76', '#b81b1c', '#5a0a0e']}),
    # 의례: 피로 긋는 문양 (HP를 대가로 치른다) — 그어지고, 번쩍이고, 불씨로 무너진다. 원래 4.2초라 1.6배속
    'ritual': dict(id='shadow/hex-sigil', fps=15, speed=1.6, margin=4, scale=1.6, pivot=(1.0, 2.6),
                   options={'palette': ['#080203', '#1e0507', '#40090d', '#6e1014', '#a81c1c', '#e0503a', '#ffb08a', '#fff0e6']}),
}


def lit_box(im):
    """알파가 LIT 이상인 점들의 범위 (x0, y0, x1, y1), 없으면 None"""
    return im.getchannel('A').point(lambda v: 255 if v >= LIT else 0).getbbox()


def union(boxes):
    boxes = [b for b in boxes if b]
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def bake(pixelfx, name, e):
    with tempfile.TemporaryDirectory() as tmp:
        strip_path = os.path.join(tmp, 'strip.png')
        res = subprocess.run(['node', os.path.join(HERE, 'pixelfx_frames.mjs'), pixelfx, e['id'], str(e['fps']), str(e['margin']),
                              json.dumps(e['options']), strip_path], capture_output=True, text=True)
        if res.returncode != 0: sys.exit(f'{e["id"]}: {res.stderr.strip()}')
        info = json.loads(res.stdout.strip().splitlines()[-1])
        strip = Image.open(strip_path).convert('RGBA')
        strip.load()
    w, h = info['w'], info['h']
    frames = [strip.crop((0, k * h, w, (k + 1) * h)) for k in range(info['n'])]
    times = info['t']
    while len(frames) > 1 and not lit_box(frames[-1]): frames.pop()   # 끝의 빈 프레임
    boxes = [lit_box(f) for f in frames]
    x0, y0, x1, y1 = union(boxes)
    fw, fh = x1 - x0, y1 - y0
    if e['pivot']:
        t0, t1 = e['pivot']
        bx = union([b for b, t in zip(boxes, times) if t0 <= t <= t1])
    else:
        bx = (x0, y0, x1, y1)
    pivot = [round((bx[0] + bx[2]) / 2) - x0, round((bx[1] + bx[3]) / 2) - y0]
    n = len(frames)
    cols = min(n, 8)
    sheet = Image.new('RGBA', (cols * fw, -(-n // cols) * fh), (0, 0, 0, 0))
    ms = round(1000 / e['fps'] / e['speed'])
    rects = []
    for k, f in enumerate(frames):
        x, y = (k % cols) * fw, (k // cols) * fh
        sheet.paste(f.crop((x0, y0, x1, y1)), (x, y))
        rects.append([x, y, fw, fh, ms])
    # 옅은 빛 꼬리는 지우고, 256색 팔레트로 줄인다 (렌더러가 어차피 10단계로 디더링한다)
    px = sheet.load()
    for yy in range(sheet.height):
        for xx in range(sheet.width):
            if px[xx, yy][3] < LIT: px[xx, yy] = (0, 0, 0, 0)
    q = sheet.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    path = os.path.join(OUT, f'{name}.png')
    q.save(path, optimize=True)
    print(f'{path}  {sheet.width}x{sheet.height}  {n}프레임 {n * ms}ms  {os.path.getsize(path) // 1024}KB')
    return {'image': f'art/fx/{name}.png', 'size': [fw, fh], 'pivot': pivot, 'scale': e['scale'], 'frames': rects,
            'source': f'PixelFX {e["id"]} (MIT, patch-gg)'}


def write_fx(defs):
    """data/fx.json에 defs를 넣는다. 있던 항목은 자리를 지키고, 한 효과 한 블록·프레임 목록은 한 줄로 (prep_fx.py와 같은 꼴)"""
    old = json.load(open(FX_JSON, encoding='utf-8')) if os.path.exists(FX_JSON) else {}
    old.pop('_about', None)
    items = list({**old, **defs}.items())
    lines = ['{', f'  "_about": {json.dumps(ABOUT, ensure_ascii=False)},']
    for k, (name, d) in enumerate(items):
        fr = ', '.join(json.dumps(f) for f in d['frames'])
        lines.append(f'  "{name}": {{ "image": "{d["image"]}", "size": {json.dumps(d["size"])}, "pivot": {json.dumps(d["pivot"])}, '
                     f'"scale": {json.dumps(d["scale"])}, "source": "{d["source"]}",')
        lines.append(f'    "frames": [{fr}] }}' + (',' if k < len(items) - 1 else ''))
    lines.append('}')
    with open(FX_JSON, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')


def main(pixelfx):
    os.makedirs(OUT, exist_ok=True)
    write_fx({name: bake(pixelfx, name, e) for name, e in EFFECTS.items()})


if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    main(os.path.abspath(sys.argv[1]))
