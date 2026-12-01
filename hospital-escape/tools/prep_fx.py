#!/usr/bin/env python3
"""전투 연출 스프라이트를 PVFX Foundry(CC0)에서 골라 게임에 넣는다.

사용법:  python3 -I tools/prep_fx.py <PVFX-Foundry 압축을 푼 폴더>     (Pillow 필요)
입력:   PVFX Foundry 1.2 (nerijs, https://nerijs.itch.io/pvfx-foundry) — effects/<분류>/<효과>/lit/grid/
        스프라이트 시트와 manifest는 CC0 1.0 (팩의 LICENSE.txt). 팩 전체(64MB)는 저장소에 넣지 않는다
출력:   art/fx/<이름>.png         고른 효과의 시트 (그대로)
        data/fx.json             이름 → { image, size, pivot, scale, frames: [[x, y, w, h, ms], …], source }
                                 이 스크립트의 이름만 고친다 (claw·ritual은 prep_pixelfx.py의 PixelFX 항목)

이름은 게임에서 부르는 이름이다 (render.js playFx, ui.js battleFx). scale은 화면에 그릴 배율.
"""
import json, os, sys
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'art', 'fx')
FX_JSON = os.path.join(ROOT, 'data', 'fx.json')
ABOUT = ('전투 연출 스프라이트. tools/prep_fx.py가 PVFX Foundry 1.2 (CC0, nerijs)에서, tools/prep_pixelfx.py가 PixelFX (MIT, patch-gg)에서 '
         '골라 만든다. frames: [x, y, w, h, ms], scale: 화면에 그릴 배율 (적 그림 폭 100~160점에 맞춤)')

# 게임 이름: (PVFX 효과 id, 화면에 그릴 배율)
EFFECTS = {
    'slash': ('melee/axe-smear', 1.05),        # 베기 (소방도끼)
    'blunt': ('impacts/punch-hit', 1.9),       # 타격 (맨손·링거대)
    'shot': ('impacts/hit-spark', 1.25),       # 사격 (네일건)
    'crit': ('impacts/crit-hit', 1.3),         # 급소·약점
    'resist': ('impacts/block-guard', 1.5),    # 거의 먹히지 않음
    'absorb': ('shadow/void-implosion', 1.3),  # 바포메트가 굳어 공격을 빨아들임
    'burst': ('shadow/shadow-burst', 1.35),    # 주술 강공격, 악마가 쓰러짐
    'seal': ('holy/holy-nova', 1.6),           # 봉인
    'purify': ('holy/purify', 2.1),            # 향·증서·몸통 숨기기 — 싸우지 않고 물리침
    'heal': ('holy/holy-heal', 2.2),           # 회복
}


def write_fx(defs):
    """data/fx.json에 defs를 넣는다. 있던 항목은 자리를 지키고, 한 효과 한 블록·프레임 목록은 한 줄로 (prep_pixelfx.py와 같은 꼴)"""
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


def main(pack):
    os.makedirs(OUT, exist_ok=True)
    defs = {}
    for name, (eid, scale) in EFFECTS.items():
        d = os.path.join(pack, 'effects', *eid.split('/'), 'lit', 'grid')
        m = json.load(open(os.path.join(d, 'manifest.json')))
        im = Image.open(os.path.join(d, 'sprite-sheet.png')).convert('RGBA')
        path = os.path.join(OUT, f'{name}.png')
        im.save(path, optimize=True)
        frames = [[f['sheet']['x'], f['sheet']['y'], f['sheet']['width'], f['sheet']['height'],
                   round(f['duration']['numerator_ms'] / f['duration']['denominator'])] for f in m['frames']]
        defs[name] = {'image': f'art/fx/{name}.png', 'size': m['source_size'], 'pivot': m['pivot'], 'scale': scale, 'frames': frames,
                      'source': f'PVFX Foundry 1.2 {eid} (CC0)'}
        print(f'{path}  {im.width}x{im.height}  {len(frames)}프레임 {sum(f[4] for f in frames)}ms  {os.path.getsize(path) // 1024}KB')
    write_fx(defs)


if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    main(sys.argv[1])
