#!/usr/bin/env python3
"""층별 평면도 미리보기 이미지 생성:  python3 tools/render_preview.py  → preview.png"""
import json, os, subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
S, PAD, TITLE = 40, 24, 46
DIRS = {'N': (0, -1), 'E': (1, 0), 'S': (0, 1), 'W': (-1, 0)}

def font(size):
    for name in ('Noto Sans CJK KR', 'NanumGothic', 'Malgun Gothic', 'AppleGothic'):
        try:
            path = subprocess.run(['fc-match', '-f', '%{file}', name], capture_output=True, text=True).stdout
            if path: return ImageFont.truetype(path, size)
        except Exception:
            pass
    return ImageFont.load_default()

F_TITLE, F_CELL, F_SMALL = font(22), font(17), font(14)
DOOR_COL = {'locked': '#d9822b', 'blocked': '#c23b3b', 'oneway': '#7f56c9', 'powered': '#2f6fb3', 'shutter': '#1f8f86'}


def kind(ev):
    s = json.dumps(ev, ensure_ascii=False)
    if '"ending"' in s: return 'ending'
    if '"battle"' in s: return 'battle'
    if '"save"' in s: return 'save'
    if ev.get('object', {}).get('model') == 'nurse': return 'npc'
    if '"give"' in s: return 'item'
    return 'lore'


KIND_COL = {'battle': '#c23b3b', 'save': '#2e8b57', 'npc': '#c2457a', 'item': '#c98a12', 'lore': '#6b6b6b', 'ending': '#b8860b'}


def draw_floor(fid, fdef, start):
    g = open(os.path.join(ROOT, fdef['map']), encoding='utf-8').read().splitlines()
    h, w = (len(g) - 1) // 2, (len(g[0]) - 1) // 2
    img = Image.new('RGB', (w * S + PAD * 2, h * S + PAD * 2 + TITLE), '#ffffff')
    d = ImageDraw.Draw(img, 'RGBA')
    ox, oy = PAD, PAD + TITLE
    d.text((PAD, 10), f'{fid}  {fdef["title"]}', font=F_TITLE, fill='#222')
    cell = lambda x, y: g[2 * y + 1][2 * x + 1]
    edge = lambda x, y, dd: g[2 * y + 1 + DIRS[dd][1]][2 * x + 1 + DIRS[dd][0]]
    for y in range(h):
        for x in range(w):
            c = cell(x, y)
            d.rectangle([ox + x * S, oy + y * S, ox + x * S + S, oy + y * S + S],
                        fill='#3a3a3a' if c == 'X' else '#f3efe6')
    for z in fdef.get('zones', []):
        cells = []
        if 'rect' in z:
            x0, y0, x1, y1 = z['rect']
            cells = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
        cells += [tuple(c) for c in z.get('cells', [])]
        col = {'dark': (20, 30, 60, 70), 'damage': (210, 60, 40, 110), 'encounter': (130, 90, 200, 28)}[z['type']]
        for (x, y) in cells:
            if cell(x, y) != 'X':
                d.rectangle([ox + x * S, oy + y * S, ox + x * S + S, oy + y * S + S], fill=col)
    for y in range(h):
        for x in range(w):
            for dd in ('E', 'S'):
                nx, ny = x + DIRS[dd][0], y + DIRS[dd][1]
                if dd == 'E':
                    p = [(ox + (x + 1) * S, oy + y * S), (ox + (x + 1) * S, oy + (y + 1) * S)]
                else:
                    p = [(ox + x * S, oy + (y + 1) * S), (ox + (x + 1) * S, oy + (y + 1) * S)]
                if not (0 <= nx < w and 0 <= ny < h): continue
                ch = edge(x, y, dd)
                if cell(x, y) == 'X' and cell(nx, ny) == 'X': continue
                if ch == '#':
                    d.line(p, fill='#111', width=4)
                elif ch == 'G':
                    d.line(p, fill='#5fa8d3', width=6)
                elif ch == 'D' or ch.isdigit():
                    col = '#8b5a2b' if ch == 'D' else DOOR_COL[fdef['doors'][ch]['type']]
                    (ax, ay), (bx, by) = p
                    d.line(p, fill='#111', width=4)
                    mx, my = (ax + bx) / 2, (ay + by) / 2
                    if dd == 'E':
                        d.rectangle([mx - 5, my - 13, mx + 5, my + 13], fill=col)
                    else:
                        d.rectangle([mx - 13, my - 5, mx + 13, my + 5], fill=col)
                    if ch.isdigit():
                        d.text((mx + 7, my - 22), ch, font=F_SMALL, fill=col)
    # outer border (G = 바깥에 면한 유리)
    oc = lambda x, y, dd: ('#5fa8d3', 6) if edge(x, y, dd) == 'G' else ('#111', 4)
    for y in range(h):
        for x in range(w):
            if cell(x, y) == 'X': continue
            if x == 0: d.line([(ox, oy + y * S), (ox, oy + y * S + S)], fill=oc(x, y, 'W')[0], width=oc(x, y, 'W')[1])
            if y == 0: d.line([(ox + x * S, oy), (ox + x * S + S, oy)], fill=oc(x, y, 'N')[0], width=oc(x, y, 'N')[1])
            if x == w - 1: d.line([(ox + w * S, oy + y * S), (ox + w * S, oy + y * S + S)], fill=oc(x, y, 'E')[0], width=oc(x, y, 'E')[1])
            if y == h - 1: d.line([(ox + x * S, oy + h * S), (ox + x * S + S, oy + h * S)], fill=oc(x, y, 'S')[0], width=oc(x, y, 'S')[1])
            # 앞면이 정해진 오브젝트: 앞쪽에 작은 삼각형
            ch = cell(x, y)
            ev = fdef['events'].get(ch) if ch.isalpha() and ch != 'X' else None
            fc = ev and ev.get('object', {}).get('facing')
            if fc:
                cx, cy = ox + x * S + S / 2, oy + y * S + S / 2
                fx, fy = DIRS[fc]
                tip = (cx + fx * 19, cy + fy * 19)
                d.polygon([tip, (cx + fx * 14 - fy * 5, cy + fy * 14 + fx * 5), (cx + fx * 14 + fy * 5, cy + fy * 14 - fx * 5)], fill='#c0392b')
    for y in range(h):
        for x in range(w):
            c = cell(x, y)
            cx, cy = ox + x * S + S / 2, oy + y * S + S / 2
            if c in 'ABE':
                col = '#2e7d4f' if c != 'E' else '#2f6fb3'
                d.rectangle([cx - 14, cy - 14, cx + 14, cy + 14], fill=col)
                d.text((cx, cy), c, font=F_CELL, fill='white', anchor='mm')
            elif c.isalpha() and c != 'X':
                ev = fdef['events'][c]
                col = KIND_COL[kind(ev)]
                blocking = ev.get('object', {}).get('blocking')
                if blocking:
                    d.rectangle([cx - 13, cy - 13, cx + 13, cy + 13], fill=col)
                    d.text((cx, cy), c, font=F_CELL, fill='white', anchor='mm')
                else:
                    d.ellipse([cx - 13, cy - 13, cx + 13, cy + 13], outline=col, width=3, fill='#ffffff')
                    d.text((cx, cy), c, font=F_CELL, fill=col, anchor='mm')
    if start and start['floor'] == fid:
        cx, cy = ox + start['x'] * S + S / 2, oy + start['y'] * S + S / 2
        dx, dy = DIRS[start['dir']]
        tip = (cx + dx * 14, cy + dy * 14)
        l = (cx - dx * 10 + dy * 10, cy - dy * 10 - dx * 10)
        r = (cx - dx * 10 - dy * 10, cy - dy * 10 + dx * 10)
        d.polygon([tip, l, r], fill='#e07b00')
    return img


def legend(width):
    items = [('■', '#3a3a3a', '진입 불가'), ('■', '#2e7d4f', '계단 A/B'), ('■', '#2f6fb3', '엘리베이터 E'),
             ('▲', '#e07b00', '시작'), ('━', '#8b5a2b', '문'), ('━', DOOR_COL['locked'], '잠긴 문'),
             ('━', DOOR_COL['blocked'], '막힌 문'), ('━', DOOR_COL['oneway'], '일방통행'),
             ('━', DOOR_COL['powered'], '전원 문'), ('━', DOOR_COL['shutter'], '셔터'), ('━', '#5fa8d3', '유리'),
             ('▼', '#c0392b', '앞면 방향'),
             ('■', KIND_COL['item'], '아이템'), ('■', KIND_COL['lore'], '조사'), ('■', KIND_COL['npc'], 'NPC'),
             ('■', KIND_COL['save'], '세이브'), ('●', KIND_COL['battle'], '전투(밟으면)'),
             ('●', KIND_COL['ending'], '엔딩'), ('■', '#8fa0c8', '정전 구역'), ('■', '#e09080', '데미지 바닥'),
             ('■', '#d8cdef', '랜덤 인카운트')]
    img = Image.new('RGB', (width, 90), '#ffffff')
    d = ImageDraw.Draw(img)
    x, y = PAD, 10
    for sym, col, label in items:
        wlab = d.textlength(label, font=F_SMALL) + 44
        if x + wlab > width - PAD:
            x, y = PAD, y + 26
        d.text((x, y), sym, font=F_SMALL, fill=col)
        d.text((x + 20, y), label, font=F_SMALL, fill='#333')
        x += wlab
    return img.crop((0, 0, width, y + 30))


def main():
    sc = json.load(open(os.path.join(ROOT, 'data', 'scenario.json'), encoding='utf-8'))
    tiles = [draw_floor(fid, fdef, sc['start']) for fid, fdef in sc['floors'].items()]
    tw, th = tiles[0].size
    leg = legend(tw * 2)
    out = Image.new('RGB', (tw * 2, th * 2 + leg.size[1]), '#ffffff')
    for i, t in enumerate(tiles):
        out.paste(t, ((i % 2) * tw, (i // 2) * th))
    out.paste(leg, (0, th * 2))
    path = os.path.join(ROOT, 'preview.png')
    out.save(path)
    print(path, out.size)


if __name__ == '__main__':
    main()
