#!/usr/bin/env python3
"""병원 탈출 시나리오 검증기.

사용법:  python3 tools/validate.py            (프로젝트 폴더에서 실행)
         python3 tools/validate.py --xref     (플래그·아이템 교차 참조 표도 출력)

검사 항목
  1. 정적 검사: 맵의 특수 문 번호·이벤트 글자가 scenario.json에 정의돼 있는지, 그 반대도.
  2. 진행 시뮬레이션: 시작 위치부터 이벤트를 따라가며 엔딩까지 도달 가능한지.
     (전투는 이긴다고 가정, 선택지는 모든 경우를 탐색)
  3. 갇힘 검사: 진행 도중 어느 칸에 있더라도 거기서부터 엔딩까지 갈 수 있는지.
     (일방통행 문 때문에 되돌아갈 수 없는 상황을 잡아낸다)
"""
import json, os, sys
from collections import deque

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DIRS = {'N': (0, -1), 'E': (1, 0), 'S': (0, 1), 'W': (-1, 0)}


class Floor:
    def __init__(self, fid, lines, fdef):
        self.id, self.g, self.d = fid, lines, fdef
        self.h, self.w = (len(lines) - 1) // 2, (len(lines[0]) - 1) // 2
        self.anchors = {}
        for y in range(self.h):
            for x in range(self.w):
                ch = self.cell(x, y)
                if ch.isalpha() and ch != 'X':
                    self.anchors.setdefault(ch, []).append((x, y))

    def cell(self, x, y):
        return self.g[2 * y + 1][2 * x + 1]

    def edge(self, x, y, d):
        dx, dy = DIRS[d]
        return self.g[2 * y + 1 + dy][2 * x + 1 + dx]

    def letter(self, x, y):
        ch = self.cell(x, y)
        return ch if ch.isalpha() and ch != 'X' else None


class State:
    def __init__(self):
        self.items, self.flags, self.selfs, self.hidden = set(), set(), set(), set()

    def copy(self):
        s = State()
        s.items, s.flags, s.selfs, s.hidden = set(self.items), set(self.flags), set(self.selfs), set(self.hidden)
        return s

    def key(self):
        return (frozenset(self.items), frozenset(self.flags), frozenset(self.selfs), frozenset(self.hidden))


class Game:
    def __init__(self, root):
        self.sc = json.load(open(os.path.join(root, 'data', 'scenario.json'), encoding='utf-8'))
        self.floors = {}
        for fid, fdef in self.sc['floors'].items():
            lines = open(os.path.join(root, fdef['map']), encoding='utf-8').read().splitlines()
            self.floors[fid] = Floor(fid, lines, fdef)
        self.errors = []

    # ---------------------------------------------------------------- conditions / commands
    def cond(self, c, st, fid, letter):
        if 'item' in c: return c['item'] in st.items
        if 'flag' in c: return c['flag'] in st.flags
        if 'self' in c: return (fid, letter, c['self']) in st.selfs
        if 'not' in c: return not self.cond(c['not'], st, fid, letter)
        if 'all' in c: return all(self.cond(x, st, fid, letter) for x in c['all'])
        if 'any' in c: return any(self.cond(x, st, fid, letter) for x in c['any'])
        raise ValueError(f'알 수 없는 조건 {c}')

    def run(self, cmds, st, fid, letter, eff):
        for c in cmds:
            if 'if' in c:
                self.run(c['then'] if self.cond(c['if'], st, fid, letter) else c.get('else', []), st, fid, letter, eff)
            elif 'choice' in c:
                for opt in c['choice']['options']:
                    self.run(opt['do'], st, fid, letter, eff)
            elif 'give' in c: eff['items'].add(c['give'])
            elif 'setFlag' in c: eff['flags'].add(c['setFlag'])
            elif 'setSelf' in c: eff['selfs'].add((fid, letter, c['setSelf']))
            elif 'setObjectState' in c:
                if c['setObjectState'] == 'hidden': eff['hidden'].add((fid, letter))
            elif 'teleport' in c:
                t = c['teleport']; eff['tp'].append((t['floor'], t['at']))
            elif 'elevatorMenu' in c:
                for f in c['elevatorMenu']: eff['tp'].append((f, 'E'))
            elif 'ending' in c: eff['ending'] = True

    # ---------------------------------------------------------------- movement
    def blocking(self, fl, x, y, st):
        L = fl.letter(x, y)
        if not L or L not in fl.d['events']: return False
        o = fl.d['events'][L].get('object')
        return bool(o and o.get('blocking') and (fl.id, L) not in st.hidden)

    def edge_ok(self, fl, x, y, d, st):
        ch = fl.edge(x, y, d)
        if ch in '.D': return True
        if ch in '#G': return False   # G = 유리 (통과 불가)
        door = fl.d['doors'][ch]
        t = door['type']
        if t == 'blocked': return False
        if t == 'oneway': return d == door['pass']
        return self.cond(door['requires'], st, fl.id, None)

    def bfs(self, starts, st):
        seen, q = set(starts), deque(starts)
        while q:
            fid, x, y = q.popleft(); fl = self.floors[fid]
            for d, (dx, dy) in DIRS.items():
                nx, ny = x + dx, y + dy
                if not (0 <= nx < fl.w and 0 <= ny < fl.h): continue
                if fl.cell(nx, ny) == 'X' or self.blocking(fl, nx, ny, st): continue
                if not self.edge_ok(fl, x, y, d, st): continue
                if (fid, nx, ny) not in seen:
                    seen.add((fid, nx, ny)); q.append((fid, nx, ny))
        return seen

    def event_reachable(self, fl, L, ev, reach, st):
        facing = (ev.get('object') or {}).get('facing')   # 앞면이 정해진 오브젝트는 그쪽 이웃 칸에서만 조사
        for (x, y) in fl.anchors.get(L, []):
            if ev.get('trigger') == 'step' or not ev.get('object') or not ev['object'].get('blocking'):
                if (fl.id, x, y) in reach: return True
            else:
                for d, (dx, dy) in DIRS.items():
                    if facing and d != facing: continue
                    nx, ny = x + dx, y + dy
                    if (fl.id, nx, ny) in reach and fl.edge(x, y, d) not in '#G':
                        back = {'N': 'S', 'S': 'N', 'E': 'W', 'W': 'E'}[d]
                        if self.edge_ok(fl, nx, ny, back, st) or fl.edge(x, y, d) in '.D':
                            return True
        return False

    # ---------------------------------------------------------------- progression
    def progress(self, starts, st, log=None):
        starts = set(starts); stages = []
        while True:
            reach = self.bfs(starts, st)
            stages.append((st.copy(), reach))
            changed, ended = False, False
            for fid, fl in self.floors.items():
                for L, ev in fl.d['events'].items():
                    if not self.event_reachable(fl, L, ev, reach, st): continue
                    eff = {'items': set(), 'flags': set(), 'selfs': set(), 'hidden': set(), 'tp': [], 'ending': False}
                    self.run(ev['do'], st, fid, L, eff)
                    new_i, new_f = eff['items'] - st.items, eff['flags'] - st.flags
                    if log is not None:
                        for i in sorted(new_i): log.append((len(stages), fid, L, 'item', i))
                        for f in sorted(new_f): log.append((len(stages), fid, L, 'flag', f))
                    for k in ('items', 'flags', 'selfs', 'hidden'):
                        before = len(getattr(st, k)); getattr(st, k).update(eff[k])
                        changed |= len(getattr(st, k)) != before
                    for (tf, ta) in eff['tp']:
                        for (x, y) in self.floors[tf].anchors.get(ta, []):
                            if (tf, x, y) not in starts:
                                starts.add((tf, x, y)); changed = True
                    ended |= eff['ending']
            if ended: return True, stages
            if not changed: return False, stages

    # ---------------------------------------------------------------- static checks
    def static_checks(self):
        for fid, fl in self.floors.items():
            used_doors = set()
            for r, row in enumerate(fl.g):
                for c, ch in enumerate(row):
                    if (r + c) % 2 == 1 and ch.isdigit():
                        used_doors.add(ch)
                        if ch not in fl.d['doors']:
                            self.errors.append(f'{fid}: 맵에 특수 문 {ch}가 있는데 doors에 정의가 없음')
            for k in fl.d['doors']:
                if k not in used_doors: self.errors.append(f'{fid}: doors의 {k}가 맵에 없음')
            for L in fl.anchors:
                if L not in fl.d['events']: self.errors.append(f'{fid}: 맵의 {L}에 이벤트 정의가 없음')
            for L in fl.d['events']:
                if L not in fl.anchors: self.errors.append(f'{fid}: 이벤트 {L}의 위치가 맵에 없음')
        s = self.sc['start']; fl = self.floors[s['floor']]
        if fl.cell(s['x'], s['y']) == 'X': self.errors.append('시작 위치가 진입 불가 칸')

    # ---------------------------------------------------------------- cross reference
    def xref(self):
        sets, reads = {}, {}

        def walk_cond(c, where):
            if not isinstance(c, dict): return
            for k in ('item', 'flag'):
                if k in c: reads.setdefault((k, c[k]), set()).add(where)
            for k in ('not',):
                if k in c: walk_cond(c[k], where)
            for k in ('all', 'any'):
                for x in c.get(k, []): walk_cond(x, where)

        def walk(cmds, where):
            for c in cmds:
                if 'if' in c:
                    walk_cond(c['if'], where); walk(c['then'], where); walk(c.get('else', []), where)
                elif 'choice' in c:
                    for o in c['choice']['options']: walk(o['do'], where)
                elif 'give' in c: sets.setdefault(('item', c['give']), set()).add(where)
                elif 'setFlag' in c: sets.setdefault(('flag', c['setFlag']), set()).add(where)

        for fid, fl in self.floors.items():
            for L, ev in fl.d['events'].items():
                walk(ev['do'], f'{fid} {L}')
            for k, door in fl.d['doors'].items():
                if 'requires' in door: walk_cond(door['requires'], f'{fid} 문{k}')
            for z in fl.d.get('zones', []):
                if 'until' in z: walk_cond(z['until'], f'{fid} 구역({z["type"]})')
        keys = sorted(set(sets) | set(reads), key=lambda k: (k[0], k[1]))
        out = ['| 종류 | 이름 | 얻는/켜는 곳 | 쓰는/확인하는 곳 |', '|---|---|---|---|']
        for k in keys:
            out.append(f'| {"아이템" if k[0] == "item" else "플래그"} | `{k[1]}` | '
                       f'{", ".join(sorted(sets.get(k, []))) or "-"} | {", ".join(sorted(reads.get(k, []))) or "-"} |')
        return '\n'.join(out)


def main():
    g = Game(ROOT)
    g.static_checks()
    s = g.sc['start']
    log = []
    ok, stages = g.progress([(s['floor'], s['x'], s['y'])], State(), log)
    print('== 정적 검사')
    print('  문제 없음' if not g.errors else '\n'.join('  ✗ ' + e for e in g.errors))
    print('== 진행 시뮬레이션')
    print('  ✓ 시작부터 엔딩까지 도달 가능' if ok else '  ✗ 엔딩에 도달할 수 없음')
    for stage, fid, L, kind, name in log:
        print(f'  단계 {stage}: {fid} {L} → {"아이템" if kind == "item" else "플래그"} {name}')
    final_reach = stages[-1][1]
    per_floor = {}
    for (fid, x, y) in final_reach: per_floor[fid] = per_floor.get(fid, 0) + 1
    total = {fid: sum(1 for y in range(fl.h) for x in range(fl.w) if fl.cell(x, y) != 'X')
             for fid, fl in g.floors.items()}
    print('  도달 가능한 칸: ' + ', '.join(f'{f} {per_floor.get(f, 0)}/{total[f]}' for f in g.floors))
    print('== 갇힘 검사')
    bad, cache = [], {}
    for st, reach in stages:
        for cell in reach:
            r = frozenset(g.bfs([cell], st))
            key = (st.key(), r)
            if key not in cache:
                cache[key] = g.progress([cell], st.copy())[0]
            if not cache[key]: bad.append(cell)
    if bad:
        print(f'  ✗ 엔딩까지 갈 수 없게 되는 칸 {len(set(bad))}곳: ' + ', '.join(f'{f}({x},{y})' for f, x, y in sorted(set(bad))[:20]))
    else:
        print(f'  ✓ 진행 중 어느 칸에 있어도 엔딩까지 갈 수 있음 (검사한 경우 {len(cache)}가지)')
    if '--xref' in sys.argv:
        print('== 교차 참조')
        print(g.xref())
    sys.exit(0 if ok and not g.errors and not bad else 1)


if __name__ == '__main__':
    main()
