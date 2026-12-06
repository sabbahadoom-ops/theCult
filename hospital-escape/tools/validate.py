#!/usr/bin/env python3
"""병원 탈출 시나리오 검증기.

사용법:  python3 tools/validate.py            (프로젝트 폴더에서 실행)
         python3 tools/validate.py --xref     (플래그·아이템 교차 참조 표도 출력)
         python3 tools/validate.py <시나리오 폴더>   (다른 시나리오 검사)

검사 항목
  1. 정적 검사: 맵의 특수 문 번호·이벤트 글자가 scenario.json에 정의돼 있는지, 그 반대도.
  2. 진행 탐색: 시작 위치부터 실제로 가능한 플레이 순서를 따라 엔딩까지 갈 수 있는지.
     - 선택지는 갈래마다 따로 탐색한다 (서로 배타적인 선택의 결과를 합치지 않는다).
     - 스크립트는 명령 순서대로 실행하므로, 앞 명령의 결과가 뒤의 if에 반영된다.
     - 플레이어의 현재 위치를 따라간다. 갔다가 돌아올 수 있는 범위의 단순한 이벤트는 바로 적용하고,
       일방통행 너머나 선택지·순간이동은 갈래로 나눈다.
     - 전투는 이긴다고 가정한다.
  3. 갇힘 검사: 진행 도중 어느 칸에 있더라도 거기서부터 엔딩까지 갈 수 있는지.
     (일방통행 문 때문에 되돌아갈 수 없는 상황을 잡아낸다)
"""
import json, os, re, sys
from collections import deque

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DIRS = {'N': (0, -1), 'E': (1, 0), 'S': (0, 1), 'W': (-1, 0)}
ITEM_CAP = 9


def is_event_letter(ch):
    """엔진(HE.isEventLetter)과 같은 규칙: ASCII 영문자 한 글자, X 제외."""
    return len(ch) == 1 and ('a' <= ch <= 'z' or 'A' <= ch <= 'Z') and ch != 'X'


def cell_list(v):
    """[x,y] 하나 또는 [[x,y], ...] → [[x,y], ...]  (엔진 HE.cellList와 같음)"""
    return [v] if isinstance(v, list) and v and isinstance(v[0], int) else (v or [])


def stop_of(e):
    """엘리베이터 메뉴 항목 → (층, at, 방향)  (엔진 HE.elevatorStop과 같음)"""
    if isinstance(e, str): return e, 'E', 'N'
    return e['floor'], e.get('at', 'E'), e.get('dir', 'N')


class Floor:
    """맵 해석. 엔진 src/map.js의 Floor와 같은 규칙.
    이벤트는 맵 글자 또는 events.<이름>.at 좌표, 특수 문은 경계 숫자 또는 doors.<이름>.edge 좌표로 놓는다.
    잘못 놓인 좌표는 problems에 남기고 건너뛴다 (엔진은 같은 경우에 에러를 낸다)."""

    def __init__(self, fid, lines, fdef):
        self.id, self.g, self.d = fid, lines, fdef
        self.h, self.w = (len(lines) - 1) // 2, (len(lines[0]) - 1) // 2
        self.anchors, self.cell_event, self.edge_door, self.problems = {}, {}, {}, []
        for y in range(self.h):
            for x in range(self.w):
                ch = self.cell(x, y)
                if is_event_letter(ch):
                    self.anchors.setdefault(ch, []).append((x, y))
        for eid, ev in (fdef.get('events') or {}).items():
            if not isinstance(ev, dict) or ev.get('at') is None: continue
            if eid in self.anchors:
                self.problems.append(f'{fid}: 이벤트 {eid}는 맵 글자와 at 좌표를 함께 쓸 수 없음'); continue
            cells = cell_list(ev['at'])
            if not cells: self.problems.append(f'{fid}: 이벤트 {eid}의 at이 비어 있음')
            for c in cells:
                if not (isinstance(c, list) and len(c) == 2 and all(isinstance(v, int) for v in c)
                        and 0 <= c[0] < self.w and 0 <= c[1] < self.h):
                    self.problems.append(f'{fid}: 이벤트 {eid}의 at {c}이 맵 밖'); continue
                x, y = c
                if self.cell(x, y) != '.':
                    self.problems.append(f"{fid}: 이벤트 {eid}의 칸 ({x},{y})이 '.'이 아님 ('{self.cell(x, y)}')"); continue
                if (x, y) in self.cell_event:
                    self.problems.append(f'{fid}: 이벤트 {eid}의 칸 ({x},{y})에 이미 {self.cell_event[(x, y)]}가 있음'); continue
                self.cell_event[(x, y)] = eid
                self.anchors.setdefault(eid, []).append((x, y))
        for did, door in (fdef.get('doors') or {}).items():
            if not isinstance(door, dict) or door.get('edge') is None: continue
            if len(did) < 2:
                self.problems.append(f'{fid}: edge로 놓는 문 {did}의 이름은 두 글자 이상이어야 함'); continue
            edges = door['edge']
            edges = [edges] if edges and isinstance(edges[0], int) else edges
            if not edges: self.problems.append(f'{fid}: 문 {did}의 edge가 비어 있음')
            for e in edges:
                if not (isinstance(e, list) and len(e) == 3 and e[2] in DIRS and isinstance(e[0], int) and isinstance(e[1], int)
                        and 0 <= e[0] < self.w and 0 <= e[1] < self.h):
                    self.problems.append(f'{fid}: 문 {did}의 edge {e}가 맵 밖이거나 방향이 틀림'); continue
                x, y, dd = e
                dx, dy = DIRS[dd]
                pos = (2 * y + 1 + dy, 2 * x + 1 + dx)
                if self.g[pos[0]][pos[1]] != 'D':
                    self.problems.append(f"{fid}: 문 {did}의 ({x},{y}) {dd}쪽 경계가 'D'가 아님 ('{self.g[pos[0]][pos[1]]}')"); continue
                if pos in self.edge_door:
                    self.problems.append(f'{fid}: 문 {did}의 ({x},{y}) {dd}쪽 경계에 이미 {self.edge_door[pos]}가 있음'); continue
                self.edge_door[pos] = did

    def cell(self, x, y):
        return self.g[2 * y + 1][2 * x + 1]

    def edge(self, x, y, d):
        """경계 문자. edge로 놓은 문이면 그 문 id (두 글자 이상)."""
        dx, dy = DIRS[d]
        pos = (2 * y + 1 + dy, 2 * x + 1 + dx)
        return self.edge_door.get(pos) or self.g[pos[0]][pos[1]]

    def letter(self, x, y):
        """칸의 이벤트 id: 맵 글자이거나 at으로 놓은 이벤트 이름."""
        ch = self.cell(x, y)
        return ch if is_event_letter(ch) else self.cell_event.get((x, y))

    def resolve_at(self, at):
        """순간이동 목적지 (x, y). 이벤트 id면 그 첫 칸, [x,y]면 그 칸. 없거나 진입 불가면 None."""
        if isinstance(at, (list, tuple)):
            if len(at) == 2 and all(isinstance(v, int) for v in at) and 0 <= at[0] < self.w and 0 <= at[1] < self.h \
                    and self.cell(at[0], at[1]) != 'X':
                return tuple(at)
            return None
        a = self.anchors.get(at)
        return a[0] if a else None


class State:
    """아이템(개수), 플래그, 이벤트 자기 상태, 숨겨진 오브젝트. 바꿀 때는 copy() 뒤에.
    copy() 직후에만 고치고 그 뒤로는 바꾸지 않는다 (key·통행 키를 처음 물을 때 계산해 둔다)."""
    __slots__ = ('items', 'flags', 'selfs', 'hidden', '_key', '_pk')

    def __init__(self, items=None, flags=None, selfs=None, hidden=None):
        self.items = dict(items or {})
        self.flags, self.selfs, self.hidden = set(flags or ()), set(selfs or ()), set(hidden or ())
        self._key = self._pk = None

    def copy(self):
        return State(self.items, self.flags, self.selfs, self.hidden)

    def key(self):
        if self._key is None:
            self._key = (tuple(sorted(self.items.items())), frozenset(self.flags), frozenset(self.selfs), frozenset(self.hidden))
        return self._key


class Regions:
    """한 통행 상태에서의 칸 그래프 (층마다, 진입 불가·막는 오브젝트 칸 제외)를 강연결 요소로 압축한 것.
    reach(p)  = p에서 갈 수 있는 칸   (= 예전 bfs([p]))
    mutual(p) = p와 서로 오갈 수 있는 칸 (= 예전 bfs([p]) & bfs_back(p))
    일방통행 문이 없으면 연결 요소 하나가 곧 강연결 요소다."""

    def __init__(self, game, st):
        nodes, succ = [], {}
        for fid, fl in game.floors.items():
            for y in range(fl.h):
                for x in range(fl.w):
                    if fl.cell(x, y) == 'X' or game.blocking(fl, x, y, st): continue
                    nodes.append((fid, x, y))
        node_set = set(nodes)
        for c in nodes:
            fid, x, y = c
            fl = game.floors[fid]
            out = []
            for d, (dx, dy) in DIRS.items():
                n = (fid, x + dx, y + dy)
                if n in node_set and game.edge_ok(fl, x, y, d, st): out.append(n)
            succ[c] = out
        # Tarjan (반복형)
        index, low, comp = {}, {}, {}
        stack, on_stack, comps = [], set(), []
        counter = 0
        for root in nodes:
            if root in index: continue
            work = [(root, 0)]
            while work:
                v, i = work[-1]
                if i == 0:
                    index[v] = low[v] = counter; counter += 1
                    stack.append(v); on_stack.add(v)
                if i < len(succ[v]):
                    work[-1] = (v, i + 1)
                    w = succ[v][i]
                    if w not in index: work.append((w, 0))
                    elif w in on_stack: low[v] = min(low[v], index[w])
                    continue
                work.pop()
                if work:
                    u = work[-1][0]
                    low[u] = min(low[u], low[v])
                if low[v] == index[v]:
                    cid, members = len(comps), []
                    while True:
                        w = stack.pop(); on_stack.discard(w)
                        comp[w] = cid; members.append(w)
                        if w == v: break
                    comps.append(frozenset(members))
        self.comp, self.comps = comp, comps
        self.dag = [set() for _ in comps]
        for v, ws in succ.items():
            for w in ws:
                if comp[v] != comp[w]: self.dag[comp[v]].add(comp[w])
        self._reach = {}

    def has(self, pos): return pos in self.comp

    def mutual(self, pos): return self.comps[self.comp[pos]]

    def reach(self, pos):
        cid = self.comp[pos]
        r = self._reach.get(cid)
        if r is None:
            if not self.dag[cid]:
                r = self.comps[cid]
            else:
                seen, todo = {cid}, [cid]
                while todo:
                    for n in self.dag[todo.pop()]:
                        if n not in seen: seen.add(n); todo.append(n)
                r = frozenset().union(*(self.comps[c] for c in seen))
            self._reach[cid] = r
        return r


class Game:
    def __init__(self, root):
        with open(os.path.join(root, 'data', 'scenario.json'), encoding='utf-8') as f:
            self.sc = json.load(f)
        self.floors = {}
        for fid, fdef in self.sc['floors'].items():
            with open(os.path.join(root, fdef['map']), encoding='utf-8') as f:
                lines = f.read().splitlines()
            self.floors[fid] = Floor(fid, lines, fdef)
        self.root = root
        self.errors = []
        # 통행 상태를 정하는 것: 맵에 놓인 조건부 문(locked·powered·shutter)과 막는 오브젝트
        self.cond_doors, self.blocking_objs = [], set()
        for fid, fl in self.floors.items():
            used = set(fl.edge_door.values())
            for row in fl.g[0::2]:
                used.update(ch for ch in row[1::2] if ch.isdigit())
            for row in fl.g[1::2]:
                used.update(ch for ch in row[0::2] if ch.isdigit())
            for did in sorted(used):
                door = fl.d.get('doors', {}).get(did)
                if door and door.get('type') not in ('blocked', 'oneway'):
                    self.cond_doors.append((fid, door.get('requires')))
            for L, ev in fl.d['events'].items():
                o = ev.get('object')
                if o and o.get('blocking'): self.blocking_objs.add((fid, L))
        # 닫힌 문에 부딪힐 때 도는 스크립트 (doors.<번호>.bump): 그 문을 마주 보는 칸들 [(x, y, 방향)]
        self.bumps = []
        for fid, fl in self.floors.items():
            for did, door in sorted((fl.d.get('doors') or {}).items()):
                if not isinstance(door, dict) or 'bump' not in door: continue
                sides = [(x, y, d) for y in range(fl.h) for x in range(fl.w) for d in DIRS
                         if fl.cell(x, y) != 'X' and fl.edge(x, y, d) == did]
                self.bumps.append((fid, did, door, sides))
        self._regions, self._spots = {}, {}

    # ---------------------------------------------------------------- 통행 상태별 캐시
    def passkey(self, st):
        """칸 사이를 오갈 수 있는지를 정하는 상태만 뽑은 키. 이것이 같으면 칸 그래프가 같다."""
        if st._pk is None:
            doors = tuple(c is None or self.cond(c, st, fid, None) for fid, c in self.cond_doors)
            st._pk = (doors, frozenset(h for h in st.hidden if h in self.blocking_objs))
        return st._pk

    def regions(self, st):
        """이 상태의 칸 그래프를 강연결 요소(서로 오갈 수 있는 칸 묶음)로 압축한 것 (캐시)."""
        k = self.passkey(st)
        r = self._regions.get(k)
        if r is None:
            if len(self._regions) > 512: self._regions.clear(); self._spots.clear()
            r = self._regions[k] = Regions(self, st)
        return r

    def reach(self, pos, st):
        """pos에서 걸어서 갈 수 있는 칸들 (pos 포함)."""
        r = self.regions(st)
        return r.reach(pos) if r.has(pos) else frozenset(self.bfs([pos], st))

    def mutual(self, pos, st):
        """pos와 서로 오갈 수 있는 칸들 (pos 포함)."""
        r = self.regions(st)
        return r.mutual(pos) if r.has(pos) else frozenset(self.bfs([pos], st) & self.bfs_back(pos, st))

    # ---------------------------------------------------------------- conditions / commands
    def cond(self, c, st, fid, letter):
        if 'item' in c: return st.items.get(c['item'], 0) > 0
        if 'flag' in c: return c['flag'] in st.flags
        if 'self' in c: return (fid, letter, c['self']) in st.selfs
        if 'resolved' in c: return 'resolved:' + c['resolved'] in st.flags   # 종류째 해결 (resolve 명령으로만 추적. 전투 속 해결은 모른다고 본다)
        if 'kills' in c: return c['kills'].get('gte') in (None, 0)           # 살생 수는 0으로 본다 (엔딩 문장 분기에만 쓴다)
        if 'profile' in c: return False                                       # 환자 기록은 적지 않았다고 본다 (대사 분기에만 쓴다)
        if 'door' in c: raise ValueError('door 조건은 items.doneWhen에만 쓴다')
        if 'not' in c: return not self.cond(c['not'], st, fid, letter)
        if 'all' in c: return all(self.cond(x, st, fid, letter) for x in c['all'])
        if 'any' in c: return any(self.cond(x, st, fid, letter) for x in c['any'])
        raise ValueError(f'알 수 없는 조건 {c}')

    def outcomes(self, cmds, st, fid, L, tp=None):
        """명령들을 순서대로 실행한 결과 목록 [(상태, 순간이동 목적지 또는 None, 엔딩 여부)].
        선택지가 있으면 갈래마다 결과가 하나씩 생긴다."""
        outs = [(st, tp, False)]
        for c in cmds:
            nxt = []
            for s, t, end in outs:
                if end:
                    nxt.append((s, t, end))
                else:
                    nxt.extend(self.command(c, s, fid, L, t))
            outs = nxt
        return outs

    def command(self, c, s, fid, L, t):
        if 'if' in c:
            return self.outcomes(c['then'] if self.cond(c['if'], s, fid, L) else c.get('else', []), s, fid, L, t)
        if 'choice' in c:
            res = []
            for opt in c['choice']['options']:
                res.extend(self.outcomes(opt['do'], s, fid, L, t))
            return res
        if 'elevatorMenu' in c:
            return [(s, t, False)] + [(s, self.target(*stop_of(e)[:2]), False) for e in c['elevatorMenu']]
        if 'teleport' in c:
            return [(s, self.target(c['teleport']['floor'], c['teleport']['at']), False)]
        if 'ending' in c:
            return [(s, t, True)]
        s2 = s.copy()
        if 'give' in c:
            # 개수는 상한까지만 센다. 같은 이벤트를 반복할 때 상태가 끝없이 늘어나지 않게.
            s2.items[c['give']] = min(ITEM_CAP, s2.items.get(c['give'], 0) + c.get('count', 1))
        elif 'take' in c:
            n = s2.items.get(c['take'], 0) - c.get('count', 1)
            if n > 0: s2.items[c['take']] = n
            else: s2.items.pop(c['take'], None)
        elif 'setFlag' in c:
            s2.flags.add(c['setFlag'])
        elif 'clearFlag' in c:
            s2.flags.discard(c['clearFlag'])
        elif 'resolve' in c:
            s2.flags.add('resolved:' + c['resolve']['monster'])
        elif 'setSelf' in c:
            s2.selfs.add((fid, L, c['setSelf']))
        elif 'setObjectState' in c:
            if c['setObjectState'] == 'hidden': s2.hidden.add((fid, L))
            else: s2.hidden.discard((fid, L))
        else:
            return [(s, t, False)]   # text, battle(승리 가정), heal, save, journal 등은 진행에 영향 없음
        return [(s2, t, False)]

    def target(self, fid, at):
        """순간이동·엘리베이터 목적지 (층, x, y). 찾을 수 없으면 (층, None, None) — 정적 검사가 오류로 알린다."""
        fl = self.floors.get(fid)
        pos = fl.resolve_at(at) if fl else None
        return (fid,) + tuple(pos) if pos else (fid, None, None)

    # ---------------------------------------------------------------- movement
    def blocking(self, fl, x, y, st):
        L = fl.letter(x, y)
        if not L or L not in fl.d['events']: return False
        o = fl.d['events'][L].get('object')
        return bool(o and o.get('blocking') and (fl.id, L) not in st.hidden)

    def edge_ok(self, fl, x, y, d, st):
        ch = fl.edge(x, y, d)
        if ch in ('.', 'D'): return True
        if ch in ('#', 'G'): return False   # G = 유리 (통과 불가)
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

    def bfs_back(self, start, st):
        """start로 걸어서 돌아올 수 있는 칸들 (거꾸로 탐색)."""
        seen, q = {start}, deque([start])
        while q:
            fid, x, y = q.popleft(); fl = self.floors[fid]
            for d, (dx, dy) in DIRS.items():
                px, py = x - dx, y - dy
                if not (0 <= px < fl.w and 0 <= py < fl.h): continue
                if fl.cell(px, py) == 'X' or self.blocking(fl, px, py, st): continue
                if not self.edge_ok(fl, px, py, d, st): continue
                if (fid, px, py) not in seen:
                    seen.add((fid, px, py)); q.append((fid, px, py))
        return seen

    def event_spots(self, fl, L, ev, st):
        """이 이벤트를 일으키려고 서 있어야 하는 칸들. 통행 상태가 같으면 같으므로 캐시한다."""
        k = (self.passkey(st), fl.id, L)
        spots = self._spots.get(k)
        if spots is None:
            spots = self._spots[k] = self._event_spots(fl, L, ev, st)
        return spots

    def _event_spots(self, fl, L, ev, st):
        spots = []
        if not ev.get('trigger'): return spots   # 조사 문구 없는 소품 (일으킬 이벤트가 없다)
        facing = (ev.get('object') or {}).get('facing')   # 앞면이 정해진 오브젝트는 그쪽 이웃 칸에서만 조사
        for (x, y) in fl.anchors.get(L, []):
            if ev.get('trigger') == 'step' or not ev.get('object') or not ev['object'].get('blocking'):
                spots.append((fl.id, x, y))
                continue
            if (fl.id, L) in st.hidden: continue
            for d, (dx, dy) in DIRS.items():
                if facing and d != facing: continue
                nx, ny = x + dx, y + dy
                if not (0 <= nx < fl.w and 0 <= ny < fl.h) or fl.cell(nx, ny) == 'X': continue
                ch = fl.edge(x, y, d)
                if ch in ('#', 'G'): continue
                back = {'N': 'S', 'S': 'N', 'E': 'W', 'W': 'E'}[d]
                if ch in ('.', 'D') or self.edge_ok(fl, nx, ny, back, st):
                    spots.append((fl.id, nx, ny))
        return spots

    def scripts(self):
        """정적 검사용: 모든 스크립트 [(층, 이름, 명령들)] — 프롤로그, 이벤트의 do와 문의 bump.do"""
        if self.sc.get('prologue'): yield '시나리오', 'prologue', self.sc['prologue']
        for fid, fl in self.floors.items():
            for L, ev in fl.d['events'].items():
                yield fid, L, ev.get('do', [])
        for fid, did, door, _ in self.bumps:
            yield fid, f'문{did}', door['bump'].get('do', [])

    def actions(self, st):
        """이 상태에서 일으킬 수 있는 것 [(층, 이름, 서 있어야 하는 칸들, 명령들)].
        이벤트, 그리고 닫힌 문에 부딪힐 때의 스크립트(bump — when이 맞고 그 방향으로 지나갈 수 없을 때)"""
        for fid, fl in self.floors.items():
            for L, ev in fl.d['events'].items():
                yield fid, L, self.event_spots(fl, L, ev, st), ev.get('do', [])
        for fid, did, door, sides in self.bumps:
            fl, b = self.floors[fid], door['bump']
            if b.get('when') and not self.cond(b['when'], st, fid, None): continue
            spots = [(fid, x, y) for x, y, d in sides if not self.edge_ok(fl, x, y, d, st)]
            if spots: yield fid, f'door:{did}', spots, b.get('do', [])

    # ---------------------------------------------------------------- progression
    def closure(self, st, pos, path):
        """갔다가 돌아올 수 있는 범위(현재 위치와 서로 오갈 수 있는 칸)의, 갈래가 없는 이벤트를 차례로 적용."""
        changed = True
        while changed:
            changed = False
            mutual = self.mutual(pos, st)
            for fid, L, spots, cmds in self.actions(st):
                if not any(c in mutual for c in spots): continue
                outs = self.outcomes(cmds, st, fid, L)
                if len(outs) != 1: continue
                s2, tp, ended = outs[0]
                if tp or ended or s2.key() == st.key(): continue
                path = path + [(fid, L, st, s2)]
                st, changed = s2, True
                break
        return st, path

    def search(self, pos, st, limit=50000):
        """(위치, 상태)에서 출발해 엔딩까지 가는 실제 플레이 순서를 찾는다.
        반환: (성공 여부, 이벤트 경로, 방문한 [(상태, 도달 칸)])"""
        frontier = deque([(st, pos, [])])
        seen, nodes = set(), []
        while frontier and len(seen) < limit:
            s, p, path = frontier.popleft()
            s, path = self.closure(s, p, path)
            reach = self.reach(p, s)
            mutual = self.mutual(p, s)
            key = (s.key(), min(mutual))
            if key in seen: continue
            seen.add(key)
            nodes.append((s, reach))
            for fid, L, spots, cmds in self.actions(s):
                spots = [c for c in spots if c in reach]
                if not spots: continue
                for s2, tp, ended in self.outcomes(cmds, s, fid, L):
                    step = path + [(fid, L, s, s2)]
                    if ended: return True, step, nodes
                    if tp:
                        if tp[1] is not None: frontier.append((s2, tp, step))
                    elif s2.key() != s.key() or spots[0] not in mutual:
                        frontier.append((s2, spots[0], step))
        return False, None, nodes

    # ---------------------------------------------------------------- static checks
    def check_targets(self):
        """teleport·elevatorMenu의 목적지가 실제로 있는 칸인지."""
        def walk(cmds, where):
            for c in cmds or []:
                if not isinstance(c, dict): continue
                if 'teleport' in c:
                    t = c['teleport']
                    if self.target(t['floor'], t['at'])[1] is None:
                        self.errors.append(f'{where}: 순간이동 목적지 {t["floor"]} {t["at"]}를 찾을 수 없음')
                if 'elevatorMenu' in c:
                    for e in c['elevatorMenu']:
                        f, at, _ = stop_of(e)
                        if self.target(f, at)[1] is None:
                            self.errors.append(f'{where}: 엘리베이터 목적지 {f} {at}를 찾을 수 없음')
                walk(c.get('then'), where)
                walk(c.get('else'), where)
                if 'choice' in c:
                    for opt in c['choice']['options']: walk(opt.get('do'), where)
        for fid, name, cmds in self.scripts():
            walk(cmds, f'{fid} {name}')

    def static_checks(self):
        for fl in self.floors.values():
            self.errors.extend(fl.problems)
        self.check_targets()
        for fid, fl in self.floors.items():
            used_doors = set(fl.edge_door.values())
            for r, row in enumerate(fl.g):
                for c, ch in enumerate(row):
                    if (r + c) % 2 == 1 and ch.isdigit():
                        used_doors.add(ch)
                        if ch not in fl.d['doors']:
                            self.errors.append(f'{fid}: 맵에 특수 문 {ch}가 있는데 doors에 정의가 없음')
            for k in fl.d['doors']:
                if k not in used_doors: self.errors.append(f'{fid}: doors의 {k}가 맵에 없음')
            lv = fl.d.get('enemyLevel')
            if lv is not None and (isinstance(lv, bool) or not isinstance(lv, int) or lv < 1):
                self.errors.append(f'{fid}: enemyLevel은 1 이상의 정수여야 함 ({lv!r})')
            for k, door in fl.d['doors'].items():
                b = door.get('bump') if isinstance(door, dict) else None
                if b is None: continue
                if door.get('type') not in ('locked', 'powered', 'shutter'):
                    self.errors.append(f'{fid}: 문 {k}의 bump는 locked·powered·shutter 문에만 쓴다')
                if not isinstance(b, dict) or not isinstance(b.get('do'), list):
                    self.errors.append(f'{fid}: 문 {k}의 bump에 do 목록이 없음')
            for L in fl.anchors:
                if L not in fl.d['events']: self.errors.append(f'{fid}: 맵의 {L}에 이벤트 정의가 없음')
            for L in fl.d['events']:
                if L not in fl.anchors: self.errors.append(f'{fid}: 이벤트 {L}의 위치가 맵에 없음')
        for fid, fl in self.floors.items():
            # 방: 맵 안이어야 하고, 겹치려면 한쪽이 다른 쪽을 통째로 품어야 한다 (로비 안의 접수처)
            boxes = []
            for r in fl.d.get('rooms', []):
                label = (r.get('no', '') + ' ' + r['name']).strip()
                for x0, y0, x1, y1 in r.get('rects') or [r['rect']]:
                    if not (0 <= x0 <= x1 < fl.w and 0 <= y0 <= y1 < fl.h):
                        self.errors.append(f'{fid}: 방 {label}의 rect가 맵 밖')
                    boxes.append((label, (x0, y0, x1, y1)))
            inside = lambda a, b: a[0] >= b[0] and a[1] >= b[1] and a[2] <= b[2] and a[3] <= b[3]
            for i, (la, a) in enumerate(boxes):
                for lb, b in boxes[i + 1:]:
                    if la == lb: continue
                    if a[0] > b[2] or b[0] > a[2] or a[1] > b[3] or b[1] > a[3]: continue
                    if not (inside(a, b) or inside(b, a)):
                        self.errors.append(f'{fid}: 방 {la}과 {lb}이 어긋나게 겹침')
        s = self.sc['start']; fl = self.floors[s['floor']]
        if fl.cell(s['x'], s['y']) == 'X': self.errors.append('시작 위치가 진입 불가 칸')
        self.check_wanderers()
        self.check_items_and_topics()
        arts = []
        for mid, m in self.sc.get('monsters', {}).items():
            if not isinstance(m, dict): continue
            if m.get('image'): arts.append((f'몬스터 {mid}', m['image']))
            for state, img in (m.get('images') or {}).items():
                for one in (img if isinstance(img, list) else [img]): arts.append((f'몬스터 {mid}({state})', one))
        for model, sp in self.sc.get('sprites', {}).items():
            if isinstance(sp, dict) and sp.get('image'): arts.append((f'빌보드 {model}', sp['image']))
        for model, fc in self.sc.get('faces', {}).items():
            for k in ('image', 'open', 'end', 'top'):
                if isinstance(fc, dict) and fc.get(k): arts.append((f'앞면 그림 {model}{"" if k == "image" else f"({k})"}', fc[k]))
            if isinstance(fc, dict) and fc.get('box') and not fc.get('image'):
                self.errors.append(f'그림 입힌 상자 {model}에 옆면 그림(image)이 없음')
            dep = fc.get('depth') if isinstance(fc, dict) else None
            if dep is not None and (isinstance(dep, bool) or not isinstance(dep, (int, float)) or dep <= 0):
                self.errors.append(f'그림 입힌 상자 {model}의 depth는 0보다 큰 수여야 함 ({dep!r})')
        # 오브젝트 방향: facing(앞면 — 그쪽에서만 조사)과 orient(그리는 방향만)는 N/E/S/W
        for fid, fl in self.floors.items():
            for L, ev in fl.d['events'].items():
                o = ev.get('object') or {}
                for k in ('facing', 'orient'):
                    if k in o and o[k] not in ('N', 'E', 'S', 'W'):
                        self.errors.append(f'{fid} 이벤트 {L}: object.{k}는 N/E/S/W 중 하나여야 함 ({o[k]!r})')
        for shot, fb in (self.sc.get('flashbacks') or {}).items():
            if not isinstance(fb, dict) or not fb.get('image'): continue
            for one in (fb['image'] if isinstance(fb['image'], list) else [fb['image']]): arts.append((f'회상 {shot}', one))
        for who, img in arts:
            if not os.path.isfile(os.path.join(self.root, img)):
                self.errors.append(f'{who}의 그림 {img}이 없음')
        self.check_fx()
        self.check_sfx()
        self.check_flashbacks()
        self.check_profile()
        self.check_prologue()
        self.check_decor()
        self.check_blockers()

    def check_decor(self):
        """방 종류별 벽(look)과 바닥 유도선(guides). 그림만 바꾸지만, 이름·좌표가 틀리면 조용히 기본 벽·빈 바닥이 된다.
        텍스처 이름 자체는 엔진(src/textures.js)이 그리므로 여기서는 모양만 본다."""
        biomes = self.sc.get('biomes') or {}
        for bid, b in biomes.items():
            for name, lk in ((b or {}).get('looks') or {}).items():
                if name.startswith('_'): continue
                tex = lk.get('wallTextures') if isinstance(lk, dict) else None
                if not (isinstance(tex, list) and tex and all(isinstance(t, str) for t in tex)):
                    self.errors.append(f'바이옴 {bid}의 벽 모양 {name}: wallTextures는 텍스처 이름 목록이어야 함'); continue
                w = lk.get('variantWeights')
                if w is not None and not (isinstance(w, list) and len(w) == len(tex) and sum(w) > 0 and
                                          all(isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 for v in w)):
                    self.errors.append(f'바이옴 {bid}의 벽 모양 {name}: variantWeights는 wallTextures와 같은 길이의 0 이상 수여야 함')
        for fid, fl in self.floors.items():
            looks = ((biomes.get(fl.d.get('biome')) or {}).get('looks')) or {}
            def known(name, where):
                if name is not None and (not isinstance(name, str) or name.startswith('_') or name not in looks):
                    self.errors.append(f'{fid}: {where}의 look {name!r}이 바이옴 looks에 없음')
            known(fl.d.get('look'), '층')
            for r in fl.d.get('rooms', []):
                known(r.get('look'), '방 ' + (r.get('no', '') + ' ' + r['name']).strip())
            for i, g in enumerate(fl.d.get('guides') or []):
                label = g.get('label') or str(i)
                col = g.get('color')
                if not (isinstance(col, str) and re.fullmatch(r'#[0-9a-fA-F]{6}', col)):
                    self.errors.append(f'{fid}: 유도선 {label}의 color {col!r}는 #rrggbb여야 함')
                ends = [fl.resolve_at(g.get(k)) if isinstance(g.get(k), (str, list)) else None for k in ('from', 'to')]
                if not all(ends):
                    self.errors.append(f'{fid}: 유도선 {label}의 from/to가 맵의 칸이 아님'); continue
                if not self.walkable(fl, *ends):
                    self.errors.append(f'{fid}: 유도선 {label}은 {ends[0]}에서 {ends[1]}까지 이어지는 길이 없음')

    def check_blockers(self):
        """막는 물건(장식 소품 포함)이 층을 끊지 않는지. 숨지 않는 막는 물건(setObjectState hidden이 없는 이벤트)을 칸에서 빼고 봐도,
        원래 이어져 있던 칸끼리는 계속 이어져야 한다 (문은 열렸다고 본다 — 문 조건은 진행 검사가 따로 본다).
        엔딩까지 가는 길만 보는 진행 검사는 곁방 하나가 막혀도 모른다. 물건마다 다가가 조사할 자리도 하나는 있어야 한다"""
        back = {'N': 'S', 'S': 'N', 'E': 'W', 'W': 'E'}
        for fid, fl in self.floors.items():
            evs = fl.d.get('events') or {}
            # 벽 그림은 그 칸에 들어가 붙은 벽(facing의 반대쪽)을 마주 보고 조사한다 — 그 쪽이 벽이어야 한다
            for L, wcells in fl.anchors.items():
                o = (evs.get(L) or {}).get('object') or {}
                if o.get('render') != 'wall': continue
                if o.get('facing') not in back:
                    self.errors.append(f'{fid}: 벽 그림 {L}에 facing(N/E/S/W)이 없음 — 어느 벽에 붙는지 모름'); continue
                for (x, y) in wcells:
                    if fl.edge(x, y, back[o['facing']]) != '#':
                        self.errors.append(f'{fid}: 벽 그림 {L} ({x},{y})의 {back[o["facing"]]}쪽이 벽이 아님 (facing {o["facing"]})')
            blocked = {}
            for L, cells in fl.anchors.items():
                ev = evs.get(L) or {}
                o = ev.get('object') or {}
                if not o.get('blocking') or o.get('render') in ('wall', 'floor'): continue
                if re.search(r'"setObjectState":\s*"hidden"', json.dumps(ev.get('do', []), ensure_ascii=False)): continue
                for c in cells: blocked[c] = L
            if not blocked: continue
            cells = [(x, y) for y in range(fl.h) for x in range(fl.w) if fl.cell(x, y) != 'X']

            def comps(skip):
                lab = {}
                for s in cells:
                    if s in skip or s in lab: continue
                    lab[s] = s; q = deque([s])
                    while q:
                        x, y = q.popleft()
                        for d, (dx, dy) in DIRS.items():
                            n = (x + dx, y + dy)
                            if fl.edge(x, y, d) in ('#', 'G') or not (0 <= n[0] < fl.w and 0 <= n[1] < fl.h) \
                                    or fl.cell(*n) == 'X' or n in skip or n in lab: continue
                            lab[n] = s; q.append(n)
                return lab
            before, after = comps(set()), comps(set(blocked))
            split = {}
            for c, a in after.items(): split.setdefault(before[c], set()).add(a)
            def touches(b):   # 물건 칸 b에 맞닿은 (트인 경계 너머) 조각들
                x, y = b
                return {after[(x + dx, y + dy)] for d, (dx, dy) in DIRS.items()
                        if (x + dx, y + dy) in after and fl.edge(x, y, d) not in ('#', 'G')}
            for root, parts in split.items():
                if len(parts) > 1:
                    inside = [b for b in blocked if before.get(b) == root]
                    near = sorted({blocked[b] for b in inside if len(touches(b)) > 1}) or sorted({blocked[b] for b in inside})
                    self.errors.append(f'{fid}: 막는 물건({", ".join(near)})이 길을 끊어 이어져 있던 칸이 {len(parts)}조각으로 나뉨')
            for (x, y), L in sorted(blocked.items()):
                spot = False
                facing = (evs[L].get('object') or {}).get('facing')   # 앞면이 정해진 물건은 앞쪽 이웃 칸에서만
                for d, (dx, dy) in DIRS.items():
                    n = (x - dx, y - dy)   # n에 서서 d쪽을 본다
                    if facing and facing != back[d]: continue
                    if 0 <= n[0] < fl.w and 0 <= n[1] < fl.h and fl.cell(*n) != 'X' and n not in blocked \
                            and fl.edge(n[0], n[1], d) not in ('#', 'G'):
                        spot = True
                if not spot and evs[L].get('trigger'):   # 조사 문구 없는 소품은 다가갈 일이 없다
                    self.errors.append(f'{fid}: 막는 물건 {L} ({x},{y})에 다가가 조사할 자리가 없음')

    @staticmethod
    def walkable(fl, a, b):
        """벽·유리가 아닌 경계로 a에서 b까지 갈 수 있는지 (문은 열렸다고 본다 — 유도선은 그림일 뿐)"""
        seen, q = {a}, deque([a])
        while q:
            x, y = q.popleft()
            if (x, y) == b: return True
            for d, (dx, dy) in DIRS.items():
                n = (x + dx, y + dy)
                if fl.edge(x, y, d) in ('#', 'G') or not (0 <= n[0] < fl.w and 0 <= n[1] < fl.h) or fl.cell(*n) == 'X' or n in seen: continue
                seen.add(n); q.append(n)
        return False

    def check_sfx(self):
        # 효과음 (data/sfx.json, 없어도 된다): 파일이 있어야 하고, 스크립트의 sfx 명령은 정의된 이름이어야 한다
        p = os.path.join(self.root, 'data', 'sfx.json')
        defs = {}
        if os.path.isfile(p):
            try:
                defs = json.load(open(p, encoding='utf-8'))
            except ValueError as e:
                self.errors.append(f'data/sfx.json을 읽을 수 없음: {e}'); return
            for name, d in defs.items():
                if name.startswith('_'): continue
                if not d.get('files'): self.errors.append(f'효과음 {name}에 파일이 없음')
                for f in d.get('files', []):
                    if not os.path.isfile(os.path.join(self.root, f)): self.errors.append(f'효과음 {name}의 파일 {f}이 없음')
        def walk(cmds, where):
            for c in cmds:
                if 'sfx' in c and c['sfx'] not in defs and c['sfx'].split(':')[0] not in defs:
                    self.errors.append(f'{where}: 효과음 {c["sfx"]}이 data/sfx.json에 없음')
                if 'if' in c: walk(c['then'], where); walk(c.get('else', []), where)
                if 'choice' in c:
                    for o in c['choice']['options']: walk(o['do'], where)
        for fid, name, cmds in self.scripts(): walk(cmds, f'{fid} {name}')

    def check_fx(self):
        # 전투 연출 스프라이트 (data/fx.json, 없어도 된다): 시트가 있고, scale은 양수, 프레임 [x, y, w, h, ms]가 시트 안에 있어야 한다
        p = os.path.join(self.root, 'data', 'fx.json')
        if not os.path.isfile(p): return
        try:
            fx = json.load(open(p, encoding='utf-8'))
        except ValueError as e:
            self.errors.append(f'data/fx.json을 읽을 수 없음: {e}'); return
        for name, d in fx.items():
            if name.startswith('_'): continue
            img = os.path.join(self.root, d.get('image', ''))
            if not d.get('image') or not os.path.isfile(img):
                self.errors.append(f'연출 {name}의 그림 {d.get("image")}이 없음'); continue
            with open(img, 'rb') as f: head = f.read(24)
            sw, sh = (int.from_bytes(head[16:20], 'big'), int.from_bytes(head[20:24], 'big')) if head[:8] == b'\x89PNG\r\n\x1a\n' else (None, None)
            sc = d.get('scale', 1)
            if isinstance(sc, bool) or not isinstance(sc, (int, float)) or sc <= 0:
                self.errors.append(f'연출 {name}의 scale {sc!r}은 양수여야 함')
            frames = d.get('frames') or []
            if not frames: self.errors.append(f'연출 {name}에 프레임이 없음')
            for i, fr in enumerate(frames):
                if len(fr) != 5 or fr[4] <= 0:
                    self.errors.append(f'연출 {name}의 프레임 {i}가 [x, y, w, h, ms] 꼴이 아님'); break
                if sw is not None and (fr[0] + fr[2] > sw or fr[1] + fr[3] > sh):
                    self.errors.append(f'연출 {name}의 프레임 {i}가 시트({sw}×{sh}) 밖'); break

    def check_items_and_topics(self):
        """소지품 칸(bag)·다 쓴 조건(doneWhen의 door)·단서 주제(journal topic, journalTopics)"""
        mons = self.sc.get('monsters', {})
        for iid, it in self.sc.get('items', {}).items():
            if not isinstance(it, dict): continue
            if it.get('bag') not in (None, 'equip', 'use', 'key'):
                self.errors.append(f'아이템 {iid}: bag {it["bag"]}은 equip/use/key 중 하나여야 함')
            def doors(c):
                if isinstance(c, dict):
                    if 'door' in c: yield c['door']
                    for v in c.values(): yield from doors(v)
                elif isinstance(c, list):
                    for v in c: yield from doors(v)
            for ref in doors(it.get('doneWhen')):
                fid, _, key = str(ref).partition(':')
                door = self.floors.get(fid) and self.floors[fid].d['doors'].get(key)
                if not door or door.get('type') != 'locked':
                    self.errors.append(f'아이템 {iid}: doneWhen의 문 {ref}가 잠긴 문이 아님')
        # 동료 대사의 키: event:층:글자 / door:층:번호(bump 있는 문) / floor:층 / battle:몬스터 / resolve:몬스터
        for cid, comp in self.sc.get('companions', {}).items():
            for key in comp.get('lines', {}):
                kind, _, rest = key.partition(':')
                ok = False
                if kind == 'event':
                    fid, _, L = rest.partition(':')
                    ok = fid in self.floors and L in self.floors[fid].d['events']
                elif kind == 'door':
                    fid, _, did = rest.partition(':')
                    ok = fid in self.floors and 'bump' in (self.floors[fid].d['doors'].get(did) or {})
                elif kind == 'floor': ok = rest in self.floors
                elif kind in ('battle', 'resolve'): ok = rest in mons
                if not ok: self.errors.append(f'동료 {cid}: 대사 키 {key}가 가리키는 것이 없음')
        # 종류째 해결: resolve 명령의 몬스터
        def resolves(cmds):
            for c in cmds:
                if 'resolve' in c: yield c['resolve'].get('monster')
                if 'if' in c: yield from resolves(c['then']); yield from resolves(c.get('else', []))
                if 'choice' in c:
                    for o in c['choice']['options']: yield from resolves(o['do'])
        for fid, name, cmds in self.scripts():
            for m in resolves(cmds):
                if m not in mons: self.errors.append(f'{fid} {name}: resolve의 몬스터 {m} 정의가 없음')
        topics = {t.get('id') for t in self.sc.get('journalTopics', [])}
        for t in self.sc.get('journalTopics', []):
            if t.get('monster') and t['monster'] not in mons:
                self.errors.append(f'단서 주제 {t.get("id")}: 몬스터 {t["monster"]} 정의가 없음')

        def walk(cmds, where):
            for c in cmds:
                if 'journal' in c and c['journal'].get('topic') and c['journal']['topic'] not in topics:
                    self.errors.append(f'{where}: 단서 {c["journal"].get("id")}의 주제 {c["journal"]["topic"]}가 journalTopics에 없음')
                if 'if' in c: walk(c['then'], where); walk(c.get('else', []), where)
                if 'choice' in c:
                    for o in c['choice']['options']: walk(o['do'], where)
        for fid, name, cmds in self.scripts(): walk(cmds, f'{fid} {name}')

    def check_wanderers(self):
        """떠도는 악마(floors.<id>.wanderers): 몬스터·표, 나타나는 칸, 범위, 순찰 지점 (src/wander.js)"""
        mons, tables = self.sc.get('monsters', {}), self.sc.get('encounterTables', {})
        for fid, fl in self.floors.items():
            ids = set()
            for w in fl.d.get('wanderers', []):
                wid = w.get('id')
                who = f'{fid} 떠도는 것 {wid}'
                if not wid: self.errors.append(f'{fid} 떠도는 것에 id가 없음'); continue
                if wid in ids: self.errors.append(f'{who}: id가 겹침')
                ids.add(wid)
                party = w.get('party')
                if w.get('phantom'):
                    if w.get('look') not in mons and not (party and party[0] in mons):
                        self.errors.append(f'{who}: 환영의 모습(look) 몬스터가 없음')
                elif party:
                    for m in party:
                        if m not in mons: self.errors.append(f'{who}: 몬스터 {m} 정의가 없음')
                elif w.get('table'):
                    if w['table'] not in tables: self.errors.append(f'{who}: 인카운트 표 {w["table"]}가 없음')
                else:
                    self.errors.append(f'{who}: party나 table이 없음')
                area = w.get('area')
                if area and (len(area) != 4 or area[0] > area[2] or area[1] > area[3]):
                    self.errors.append(f'{who}: area {area}가 [x0, y0, x1, y1] 꼴이 아님'); area = None
                cells = w.get('spawn') or ([w['at']] if 'at' in w else [])
                if not cells: self.errors.append(f'{who}: spawn이나 at이 없음')
                for kind, pts in (('나타나는 칸', cells), ('순찰 지점', w.get('patrol', []))):
                    for x, y in pts:
                        bad = None
                        if not (0 <= x < fl.w and 0 <= y < fl.h) or fl.cell(x, y) == 'X': bad = '들어갈 수 없는 칸'
                        elif fl.cell(x, y) in 'ABE': bad = '계단·엘리베이터 칸'
                        elif area and not (area[0] <= x <= area[2] and area[1] <= y <= area[3]): bad = 'area 밖'
                        else:
                            L = fl.letter(x, y)
                            obj = L and (fl.d['events'].get(L) or {}).get('object')
                            if obj and obj.get('blocking'): bad = '막는 오브젝트가 있는 칸'
                        if bad: self.errors.append(f'{who}: {kind} ({x},{y})가 {bad}')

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
                elif 'take' in c: reads.setdefault(('item', c['take']), set()).add(where)
                elif 'clearFlag' in c: reads.setdefault(('flag', c['clearFlag']), set()).add(where)

        def walk_any(v, where):
            # 몬스터 행동·장면 데이터 안의 조건 ({"requires": ...}, {"if": ...}, {"flag": ...} 등)
            if isinstance(v, dict):
                for k in ('requires', 'if', 'knowStates'):
                    if k in v: walk_cond(v[k], where)
                if 'flag' in v and isinstance(v['flag'], str) and len(v) > 1:
                    sets.setdefault(('flag', v['flag']), set()).add(where)
                for x in v.values(): walk_any(x, where)
            elif isinstance(v, list):
                for x in v: walk_any(x, where)

        for mid, m in self.sc.get('monsters', {}).items():
            if isinstance(m, dict) and 'behavior' in m: walk_any(m['behavior'], f'몬스터 {mid}')
        for cid, comp in self.sc.get('companions', {}).items():
            if 'when' in comp: walk_cond(comp['when'], f'동료 {cid}')
            walk_any(comp.get('lines', {}), f'동료 {cid} 대사')
        for fid, name, cmds in self.scripts():
            walk(cmds, f'{fid} {name}')
        for fid, fl in self.floors.items():
            for L, ev in fl.d['events'].items():
                if 'scene' in ev: walk_any(ev['scene'], f'{fid} {L} 장면')
            for k, door in fl.d['doors'].items():
                if 'requires' in door: walk_cond(door['requires'], f'{fid} 문{k}')
                if 'bump' in door and door['bump'].get('when'): walk_cond(door['bump']['when'], f'{fid} 문{k}')
            for z in fl.d.get('zones', []):
                if 'until' in z: walk_cond(z['until'], f'{fid} 구역({z["type"]})')
            for w in fl.d.get('wanderers', []):
                for k in ('until', 'when'):
                    if k in w: walk_cond(w[k], f'{fid} 떠도는 것 {w.get("id")}')
        keys = sorted(set(sets) | set(reads), key=lambda k: (k[0], k[1]))
        out = ['| 종류 | 이름 | 얻는/켜는 곳 | 쓰는/확인하는 곳 |', '|---|---|---|---|']
        for k in keys:
            out.append(f'| {"아이템" if k[0] == "item" else "플래그"} | `{k[1]}` | '
                       f'{", ".join(sorted(sets.get(k, []))) or "-"} | {", ".join(sorted(reads.get(k, []))) or "-"} |')
        return '\n'.join(out)


    def check_flashbacks(self):
        """회상 컷씬: { "flashback": "장면" }으로 켜고 같은 명령 목록 안에서 { "flashback": false }로 끈다.
        장면은 flashbacks에 있어야 하고, 켜 둔 사이에 화면을 바꾸는 명령(순간이동·엘리베이터·전투·엔딩)은 둘 수 없다."""
        defs = self.sc.get('flashbacks') or {}
        for shot, d in defs.items():
            if not isinstance(d, dict): self.errors.append(f'회상 {shot}의 정의는 객체여야 함'); continue
            line_no = lambda v: isinstance(v, int) and not isinstance(v, bool) and v >= 1
            for k in ('alarm', 'white', 'dark'):   # 경보·흰빛·암전이 드는 줄 (회상 속 몇 번째 대사)
                if k in d and not line_no(d[k]):
                    self.errors.append(f'회상 {shot}의 {k}는 1 이상의 줄 번호여야 함 ({d[k]!r})')
            for k in ('memory', 'auto'):   # memory: false — 기억이 아닌 장면, auto — 대사가 저절로 넘어감
                if k in d and not isinstance(d[k], bool):
                    self.errors.append(f'회상 {shot}의 {k}는 true·false여야 함 ({d[k]!r})')
            if 'cuts' in d and not (isinstance(d['cuts'], list) and d['cuts'] and all(line_no(v) for v in d['cuts'])):
                self.errors.append(f'회상 {shot}의 cuts는 1 이상의 컷 번호 목록이어야 함 ({d["cuts"]!r})')
            if 'sfx' in d and not (isinstance(d['sfx'], dict) and all(k.isdigit() and int(k) >= 1 and isinstance(v, str) and v for k, v in d['sfx'].items())):
                self.errors.append(f'회상 {shot}의 sfx는 {{"줄 번호": "소리 이름"}}이어야 함 ({d["sfx"]!r})')
        cuts = ('teleport', 'elevatorMenu', 'battle', 'ending')
        def walk(cmds, where):
            on = None
            for c in cmds or []:
                if not isinstance(c, dict): continue
                if 'flashback' in c:
                    v = c['flashback']
                    shot = v if isinstance(v, str) else v.get('shot') if isinstance(v, dict) else None
                    if v is False:
                        if on is None: self.errors.append(f'{where}: 켜지 않은 회상을 끔')
                        on = None
                    elif not shot:
                        self.errors.append(f'{where}: flashback은 장면 이름이나 false여야 함 ({v!r})')
                    else:
                        if shot not in defs: self.errors.append(f'{where}: 회상 장면 {shot}이 flashbacks에 없음')
                        if on is not None: self.errors.append(f'{where}: 회상 {on}을 끄기 전에 {shot}을 켬')
                        on = shot
                elif on is not None:
                    for k in cuts:
                        if k in c: self.errors.append(f'{where}: 회상 {on} 안에서 {k} — 회상을 먼저 끌 것')
                walk(c.get('then'), where)
                walk(c.get('else'), where)
                if 'choice' in c:
                    for o in c['choice']['options']: walk(o.get('do'), where)
            if on is not None: self.errors.append(f'{where}: 회상 {on}을 끄지 않음 ({{"flashback": false}})')
        for fid, name, cmds in self.scripts(): walk(cmds, f'{fid} {name}')

    def check_profile(self):
        """환자 기록: { "chart": "patient" }로 이름·성별을 적고, 대사·단서의 {name} {sex}가 그것으로 바뀐다.
        조건 {"profile": "name"}은 그 칸을 적었나, {"profile": "sex", "is": "M"|"F"|"U"}는 성별이 그것인가. 모르는 자리표시({nmae} 같은)·칸 이름과,
        chart 명령이 하나도 없는데 자리표시나 profile 조건을 쓴 것을 잡는다."""
        used, charts = [], 0
        def walk_cond(c, where):
            if not isinstance(c, dict): return
            if 'profile' in c:
                used.append(where)
                if c['profile'] not in ('name', 'sex'): self.errors.append(f'{where}: profile 조건은 name·sex 중 하나 ({c["profile"]!r})')
                if 'is' in c and (c['profile'] != 'sex' or c['is'] not in ('M', 'F', 'U')):
                    self.errors.append(f'{where}: profile 조건의 is는 성별에만, "M"·"F"·"U" 중 하나 ({c["profile"]!r}, {c["is"]!r})')
            if 'not' in c: walk_cond(c['not'], where)
            for k in ('all', 'any'):
                for x in c.get(k) or []: walk_cond(x, where)
        def walk(cmds, where):
            nonlocal charts
            for c in cmds or []:
                if not isinstance(c, dict): continue
                if 'chart' in c:
                    charts += 1
                    if c['chart'] != 'patient': self.errors.append(f'{where}: chart는 "patient"여야 함 ({c["chart"]!r})')
                if 'if' in c: walk_cond(c['if'], where)
                texts = [c.get('text')]
                if isinstance(c.get('journal'), dict): texts.append(c['journal'].get('text'))
                for t in texts:
                    for k in re.findall(r'\{(\w+)\}', t if isinstance(t, str) else ''):
                        if k not in ('name', 'sex'): self.errors.append(f'{where}: 모르는 자리표시 {{{k}}} (name·sex만)')
                        else: used.append(where)
                walk(c.get('then'), where)
                walk(c.get('else'), where)
                if 'choice' in c:
                    for o in c['choice']['options']: walk(o.get('do'), where)
        for fid, name, cmds in self.scripts(): walk(cmds, f'{fid} {name}')
        if used and not charts:
            self.errors.append(f'{used[0]}: 환자 기록(자리표시·profile 조건)을 쓰지만 chart 명령이 없음 (적기 전에는 \'이름 미상\' 등으로 나온다)')

    def check_prologue(self):
        """프롤로그 (새 게임에서 인트로 전에 한 번): 직접 조작이 시작되는 것이 곧 플레이어의 개입이라, 입력을 받지 않는다.
        대사는 저절로 넘어가는 회상 장면(flashbacks.<장면>.auto) 안에서만, 명령은 flashback·text·sfx만.
        환자 기록(차트) 전이라 {name} {sex}도 쓸 수 없다."""
        cmds = self.sc.get('prologue')
        if cmds is None: return
        if not isinstance(cmds, list): self.errors.append('prologue는 명령 목록이어야 함'); return
        defs = self.sc.get('flashbacks') or {}
        on = None
        for i, c in enumerate(cmds, 1):
            where = f'프롤로그 {i}번째 명령'
            if not isinstance(c, dict): self.errors.append(f'{where}: 객체가 아님'); continue
            bad = [k for k in c if k not in ('flashback', 'text', 'sfx')]
            if bad: self.errors.append(f'{where}: 프롤로그에는 flashback·text·sfx만 ({", ".join(bad)} — 입력을 받거나 상태를 바꾸는 명령은 안 됨)')
            if 'flashback' in c:
                v = c['flashback']
                on = v if isinstance(v, str) else None
                if on and on in defs and not (defs[on] or {}).get('auto'):
                    self.errors.append(f'{where}: 회상 {on}에 auto: true가 없음 (대사를 넘기는 입력이 생긴다)')
            if 'text' in c:
                if on is None: self.errors.append(f'{where}: 회상 장면 밖의 대사 (저절로 넘어가지 않는다)')
                for k in re.findall(r'\{(\w+)\}', c['text'] if isinstance(c['text'], str) else ''):
                    self.errors.append(f'{where}: 프롤로그는 환자 기록 전이라 {{{k}}}를 쓸 수 없음')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    g = Game(os.path.abspath(args[0]) if args else ROOT)
    g.static_checks()
    s = g.sc['start']
    start = (s['floor'], s['x'], s['y'])
    ok, path, nodes = g.search(start, State())
    print('== 정적 검사')
    print('  문제 없음' if not g.errors else '\n'.join('  ✗ ' + e for e in g.errors))
    print('== 진행 탐색')
    print('  ✓ 시작부터 엔딩까지 도달 가능' if ok else '  ✗ 엔딩에 도달할 수 없음')
    n = 0
    for fid, L, before, after in path or []:
        new_i = sorted(set(after.items) - set(before.items))
        new_f = sorted(after.flags - before.flags)
        if not new_i and not new_f: continue
        n += 1
        for i in new_i: print(f'  {n:2d}. {fid} {L} → 아이템 {i}')
        for f in new_f: print(f'  {n:2d}. {fid} {L} → 플래그 {f}')
    reach_all = set()
    for _, r in nodes: reach_all |= r
    per_floor = {}
    for (fid, x, y) in reach_all: per_floor[fid] = per_floor.get(fid, 0) + 1
    total = {fid: sum(1 for y in range(fl.h) for x in range(fl.w) if fl.cell(x, y) != 'X')
             for fid, fl in g.floors.items()}
    print('  도달 가능한 칸: ' + ', '.join(f'{f} {per_floor.get(f, 0)}/{total[f]}' for f in g.floors))
    print(f'  탐색한 상태 {len(nodes)}가지')
    print('== 갇힘 검사')
    bad, cache = set(), {}
    for st, reach in nodes:
        done = set()
        for cell in sorted(reach):
            if cell in done: continue
            mutual = g.mutual(cell, st)   # 서로 오갈 수 있는 칸끼리는 결과가 같다
            done |= mutual
            key = (st.key(), min(mutual))
            if key not in cache:
                cache[key] = g.search(cell, st)[0]
            if not cache[key]: bad |= mutual & reach
    if bad:
        print(f'  ✗ 엔딩까지 갈 수 없게 되는 칸 {len(bad)}곳: ' + ', '.join(f'{f}({x},{y})' for f, x, y in sorted(bad)[:20]))
    else:
        print(f'  ✓ 진행 중 어느 칸에 있어도 엔딩까지 갈 수 있음 (검사한 경우 {len(cache)}가지)')
    if '--xref' in sys.argv:
        print('== 교차 참조')
        print(g.xref())
    sys.exit(0 if ok and not g.errors and not bad else 1)


if __name__ == '__main__':
    main()
