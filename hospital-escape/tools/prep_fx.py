#!/usr/bin/env python3
"""전투 연출 스프라이트를 PVFX Foundry(CC0)에서 골라 게임에 넣는다.

사용법:  python3 tools/prep_fx.py <PVFX-Foundry 압축을 푼 폴더>     (Pillow 필요)
입력:   PVFX Foundry 1.2 (nerijs, https://nerijs.itch.io/pvfx-foundry) — effects/<분류>/<효과>/lit/grid/
        스프라이트 시트와 manifest는 CC0 1.0 (팩의 LICENSE.txt). 팩 전체(64MB)는 저장소에 넣지 않는다
출력:   art/fx/<이름>.png         고른 효과의 시트 (그대로, claw만 붉게 바꿈)
        data/fx.json             이름 → { image, size, pivot, frames: [[x, y, w, h, ms], …], source }

이름은 게임에서 부르는 이름이다 (render.js playFx, ui.js battleFx).
"""
import json, os, sys, colorsys
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'art', 'fx')

# 게임 이름: (PVFX 효과 id, 색 바꾸기)
EFFECTS = {
    'slash': ('melee/axe-smear', None),        # 베기 (소방도끼)
    'blunt': ('impacts/punch-hit', None),      # 타격 (맨손·링거대)
    'shot': ('impacts/hit-spark', None),       # 사격 (네일건)
    'crit': ('impacts/crit-hit', None),        # 급소·약점
    'resist': ('impacts/block-guard', None),   # 거의 먹히지 않음
    'absorb': ('shadow/void-implosion', None), # 바포메트가 굳어 공격을 빨아들임
    'claw': ('melee/shadow-claw', 'red'),      # 내가 맞음 (보라 → 피 색)
    'burst': ('shadow/shadow-burst', None),    # 주술 강공격, 악마가 쓰러짐
    'ritual': ('shadow/hex-sigil', None),      # 의례
    'seal': ('holy/holy-nova', None),          # 봉인
    'purify': ('holy/purify', None),           # 향·증서·몸통 숨기기 — 싸우지 않고 물리침
    'heal': ('holy/holy-heal', None),          # 회복
}


def recolor_red(im):
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if not a: continue
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            r2, g2, b2 = colorsys.hsv_to_rgb(0.0 + (h - 0.75) * 0.05, min(1, s * 1.1 + 0.15), v)
            px[x, y] = (round(r2 * 255), round(g2 * 255), round(b2 * 255), a)
    return im


def main(pack):
    os.makedirs(OUT, exist_ok=True)
    defs = {}
    for name, (eid, color) in EFFECTS.items():
        d = os.path.join(pack, 'effects', *eid.split('/'), 'lit', 'grid')
        m = json.load(open(os.path.join(d, 'manifest.json')))
        im = Image.open(os.path.join(d, 'sprite-sheet.png')).convert('RGBA')
        if color == 'red': im = recolor_red(im)
        path = os.path.join(OUT, f'{name}.png')
        im.save(path, optimize=True)
        frames = [[f['sheet']['x'], f['sheet']['y'], f['sheet']['width'], f['sheet']['height'],
                   round(f['duration']['numerator_ms'] / f['duration']['denominator'])] for f in m['frames']]
        defs[name] = {'image': f'art/fx/{name}.png', 'size': m['source_size'], 'pivot': m['pivot'], 'frames': frames,
                      'source': f'PVFX Foundry 1.2 {eid} (CC0)'}
        print(f'{path}  {im.width}x{im.height}  {len(frames)}프레임 {sum(f[4] for f in frames)}ms  {os.path.getsize(path) // 1024}KB')
    # 한 효과 한 블록, 프레임 목록은 한 줄로 (읽기 쉽게)
    lines = ['{', '  "_about": "전투 연출 스프라이트. tools/prep_fx.py가 PVFX Foundry 1.2 (CC0, nerijs)에서 골라 만든다. frames: [x, y, w, h, ms]",']
    items = list(defs.items())
    for k, (name, d) in enumerate(items):
        fr = ', '.join(json.dumps(f) for f in d['frames'])
        lines.append(f'  "{name}": {{ "image": "{d["image"]}", "size": {json.dumps(d["size"])}, "pivot": {json.dumps(d["pivot"])}, "source": "{d["source"]}",')
        lines.append(f'    "frames": [{fr}] }}' + (',' if k < len(items) - 1 else ''))
    lines.append('}')
    with open(os.path.join(ROOT, 'data', 'fx.json'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')


if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    main(sys.argv[1])
