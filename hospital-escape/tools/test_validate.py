#!/usr/bin/env python3
"""validate.py 자체 테스트: 작은 가짜 시나리오로 검증기가 잘못된 확신을 주지 않는지 확인한다.

사용법:  python3 tools/test_validate.py
"""
import importlib.util, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('validate', os.path.join(HERE, 'validate.py'))
V = importlib.util.module_from_spec(spec)
spec.loader.exec_module(V)

# 3×2 맵: (0,0)에서 시작, (1,0)에 레버(막는 오브젝트), (2,1)이 엔딩.
# 엔딩 칸 앞의 셔터 1은 열쇠와 전원이 둘 다 있어야 열린다.
MAP = '\n'.join([
    '#######',
    '#..a#.#',
    '#.#####',
    '#...1e#',
    '#######',
])


def scenario(lever_do, oneway=False):
    doors = {'1': {'type': 'shutter', 'requires': {'all': [{'item': 'key'}, {'flag': 'power'}]}}}
    return {
        'start': {'floor': 'T', 'x': 0, 'y': 0, 'dir': 'E'},
        'flags': {},
        'floors': {'T': {
            'title': '테스트', 'map': 'maps/T.txt', 'doors': doors, 'zones': [],
            'events': {
                'a': {'trigger': 'examine', 'object': {'render': 'stack', 'model': 'x', 'blocking': True}, 'do': lever_do},
                'e': {'trigger': 'step', 'do': [{'ending': 'escape'}]},
            },
        }},
    }


def run(lever_do):
    with tempfile.TemporaryDirectory() as root:
        os.makedirs(os.path.join(root, 'data'))
        os.makedirs(os.path.join(root, 'maps'))
        json.dump(scenario(lever_do), open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8'))
        open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8').write(MAP)
        g = V.Game(root)
        g.static_checks()
        assert not g.errors, g.errors
        ok, _, _ = g.search(('T', 0, 0), V.State())
        return ok


class ValidatorTest(unittest.TestCase):
    def test_exclusive_choices_are_not_merged(self):
        # 레버는 한 번만 쓸 수 있고, 열쇠 또는 전원 중 하나만 고를 수 있다 → 셔터를 열 수 없어야 한다
        # (예전 검증기는 두 선택지의 결과를 합쳐서 통과시켰다)
        lever = [{'if': {'not': {'self': 'used'}}, 'then': [{'choice': {'prompt': '?', 'options': [
            {'label': '열쇠', 'do': [{'give': 'key'}, {'setSelf': 'used'}]},
            {'label': '전원', 'do': [{'setFlag': 'power'}, {'setSelf': 'used'}]},
        ]}}]}]
        self.assertFalse(run(lever))

    def test_both_effects_in_one_branch(self):
        lever = [{'give': 'key'}, {'setFlag': 'power'}]
        self.assertTrue(run(lever))

    def test_if_sees_effects_of_earlier_commands(self):
        # 앞에서 켠 플래그를 뒤의 if가 봐야 한다
        lever = [{'setFlag': 'power'}, {'if': {'flag': 'power'}, 'then': [{'give': 'key'}]}]
        self.assertTrue(run(lever))

    def test_repeatable_choice_can_collect_both(self):
        # 같은 레버를 다시 조사할 수 있으면 두 번에 걸쳐 둘 다 얻을 수 있다
        lever = [{'choice': {'prompt': '?', 'options': [
            {'label': '열쇠', 'do': [{'if': {'not': {'item': 'key'}}, 'then': [{'give': 'key'}]}]},
            {'label': '전원', 'do': [{'setFlag': 'power'}]},
        ]}}]
        self.assertTrue(run(lever))

    def test_take_removes_items(self):
        lever = [{'give': 'key'}, {'setFlag': 'power'}, {'take': 'key'}]
        self.assertFalse(run(lever))


    def test_missing_images_are_reported(self):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data'))
            os.makedirs(os.path.join(root, 'maps'))
            os.makedirs(os.path.join(root, 'art'))
            sc = scenario([])
            sc['monsters'] = {'a': {'name': 'A', 'image': 'art/a.png', 'images': {'dry': 'art/a-dry.png'}},
                              'b': {'name': 'B', 'image': 'art/b.png'}}
            sc['sprites'] = {'nurse': {'image': 'art/a.png'}}
            # 그림 입힌 상자: 윗면 그림도 있어야 하고, 옆면 그림(image) 없이 box만 있으면 안 된다
            sc['faces'] = {'bed': {'image': 'art/a.png', 'top': 'art/bed-top.png', 'box': True}, 'cart': {'box': True},
                           'desk': {'image': 'art/a.png', 'box': True, 'depth': 0}}
            sc['floors']['T']['events']['a']['object']['orient'] = 'up'   # 그리는 방향도 N/E/S/W
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            with open(os.path.join(root, 'art', 'a.png'), 'wb') as f: f.write(b'png')
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(g.errors, ['그림 입힌 상자 cart에 옆면 그림(image)이 없음', '그림 입힌 상자 desk의 depth는 0보다 큰 수여야 함 (0)',
                                        "T 이벤트 a: object.orient는 N/E/S/W 중 하나여야 함 ('up')",
                                        '몬스터 a(dry)의 그림 art/a-dry.png이 없음', '몬스터 b의 그림 art/b.png이 없음',
                                        '앞면 그림 bed(top)의 그림 art/bed-top.png이 없음'])


    def test_flashbacks(self):
        # 회상 컷씬: 장면은 flashbacks에 있고, 같은 목록 안에서 끄며, 켜 둔 사이에 화면을 바꾸지 않는다. 그림이 있으면 파일도
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data'))
            os.makedirs(os.path.join(root, 'maps'))
            sc = scenario([{'flashback': 'ok'}, {'text': '기억'}, {'flashback': False},
                           {'if': {'flag': 'power'}, 'then': [{'flashback': 'nope'}, {'text': '?'}]},
                           {'flashback': 'ok'}, {'teleport': {'floor': 'T', 'at': [0, 0]}}, {'flashback': False},
                           {'flashback': False}, {'flashback': 3}])
            sc['flashbacks'] = {'ok': {'desc': '된다', 'alarm': 2, 'white': 3}, 'pic': {'image': 'art/fb.png', 'alarm': 0}, 'pics': {'image': ['art/fb.png', 'art/fb2.png'], 'white': '끝'}}
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(sorted(e for e in g.errors if '회상' in e or 'flashback' in e), sorted([
                '회상 pic의 그림 art/fb.png이 없음', '회상 pics의 그림 art/fb.png이 없음', '회상 pics의 그림 art/fb2.png이 없음',
                '회상 pic의 alarm는 1 이상의 줄 번호여야 함 (0)', "회상 pics의 white는 1 이상의 줄 번호여야 함 ('끝')",
                'T a: 회상 장면 nope이 flashbacks에 없음',
                'T a: 회상 nope을 끄지 않음 ({"flashback": false})',
                'T a: 회상 ok 안에서 teleport — 회상을 먼저 끌 것',
                'T a: 켜지 않은 회상을 끔',
                'T a: flashback은 장면 이름이나 false여야 함 (3)',
            ]))

    def test_prologue(self):
        # 프롤로그: 입력을 받지 않는다 — 명령은 flashback·text·sfx만, 대사는 저절로 넘어가는(auto) 회상 안에서만, 차트 전이라 {name} {sex} 없음
        def errs(prologue, fbs):
            with tempfile.TemporaryDirectory() as root:
                os.makedirs(os.path.join(root, 'data'))
                os.makedirs(os.path.join(root, 'maps'))
                sc = scenario([{'chart': 'patient'}])
                sc['prologue'] = prologue
                sc['flashbacks'] = fbs
                with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
                with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
                g = V.Game(root)
                g.static_checks()
                return sorted(g.errors)
        ok = {'p': {'memory': False, 'auto': True, 'cuts': [1, 1, 2], 'dark': 3, 'sfx': {'2': 'thud'}}}
        self.assertEqual(errs([{'flashback': 'p'}, {'text': '일상'}, {'text': '쓰러짐'}, {'flashback': False}], ok), [])
        self.assertEqual(errs([{'text': '밖'}, {'flashback': 'q'}, {'text': '{name}'}, {'choice': {'prompt': '?', 'options': [{'label': 'a', 'do': []}]}},
                               {'chart': 'patient'}, {'flashback': False}],
                              {'q': {'memory': 'no', 'auto': False, 'cuts': [0], 'dark': 'end', 'sfx': {'첫': 'x'}}}), sorted([
            '프롤로그 1번째 명령: 회상 장면 밖의 대사 (저절로 넘어가지 않는다)',
            '프롤로그 2번째 명령: 회상 q에 auto: true가 없음 (대사를 넘기는 입력이 생긴다)',
            '프롤로그 3번째 명령: 프롤로그는 환자 기록 전이라 {name}를 쓸 수 없음',
            '프롤로그 4번째 명령: 프롤로그에는 flashback·text·sfx만 (choice — 입력을 받거나 상태를 바꾸는 명령은 안 됨)',
            '프롤로그 5번째 명령: 프롤로그에는 flashback·text·sfx만 (chart — 입력을 받거나 상태를 바꾸는 명령은 안 됨)',
            "회상 q의 memory는 true·false여야 함 ('no')", "회상 q의 dark는 1 이상의 줄 번호여야 함 ('end')",
            '회상 q의 cuts는 1 이상의 컷 번호 목록이어야 함 ([0])', '회상 q의 sfx는 {"줄 번호": "소리 이름"}이어야 함 ({\'첫\': \'x\'})',
        ]))

    def test_profile(self):
        # 환자 기록: chart는 "patient"만, 자리표시는 {name} {sex}만, 자리표시를 쓰면 chart 명령이 어딘가 있어야 한다
        def errs(do):
            with tempfile.TemporaryDirectory() as root:
                os.makedirs(os.path.join(root, 'data'))
                os.makedirs(os.path.join(root, 'maps'))
                with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(scenario(do), f)
                with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
                g = V.Game(root)
                g.static_checks()
                return sorted(e for e in g.errors if '자리표시' in e or 'chart' in e or 'profile' in e)
        self.assertEqual(errs([{'chart': 'patient'}, {'text': '"{name}, {sex}."'},
                               {'journal': {'id': 'j', 'title': 't', 'text': '{name}'}}]), [])
        self.assertEqual(errs([{'chart': 'form'}, {'text': '{nmae} {age}'}, {'if': {'not': {'profile': 'age'}}, 'then': []},
                               {'if': {'profile': 'sex', 'is': 'X'}, 'then': []}, {'if': {'profile': 'name', 'is': 'M'}, 'then': []}]), sorted([
            'T a: chart는 "patient"여야 함 (\'form\')', 'T a: 모르는 자리표시 {nmae} (name·sex만)', 'T a: 모르는 자리표시 {age} (name·sex만)',
            "T a: profile 조건은 name·sex 중 하나 ('age')",
            'T a: profile 조건의 is는 성별에만, "M"·"F"·"U" 중 하나 (\'sex\', \'X\')', 'T a: profile 조건의 is는 성별에만, "M"·"F"·"U" 중 하나 (\'name\', \'M\')']))
        self.assertEqual(errs([{'chart': 'patient'}, {'if': {'profile': 'sex', 'is': 'U'}, 'then': []}]), [])
        self.assertEqual(errs([{'if': {'flag': 'power'}, 'then': [{'text': '{name}'}]}]),
                         ["T a: 환자 기록(자리표시·profile 조건)을 쓰지만 chart 명령이 없음 (적기 전에는 '이름 미상' 등으로 나온다)"])
        self.assertEqual(errs([{'if': {'profile': 'name'}, 'then': [{'text': '이름'}]}]),
                         ["T a: 환자 기록(자리표시·profile 조건)을 쓰지만 chart 명령이 없음 (적기 전에는 '이름 미상' 등으로 나온다)"])

    def test_fx_sheets_scale_and_frames(self):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data'))
            os.makedirs(os.path.join(root, 'maps'))
            os.makedirs(os.path.join(root, 'art'))
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(scenario([]), f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            # 16×8 시트 (검증기는 PNG 머리의 크기만 읽는다)
            with open(os.path.join(root, 'art', 's.png'), 'wb') as f:
                f.write(b'\x89PNG\r\n\x1a\n' + (13).to_bytes(4, 'big') + b'IHDR' + (16).to_bytes(4, 'big') + (8).to_bytes(4, 'big'))
            fx = {'_about': '설명',
                  'ok': {'image': 'art/s.png', 'scale': 2.6, 'frames': [[0, 0, 8, 8, 60], [8, 0, 8, 8, 60]]},
                  'noscale': {'image': 'art/s.png', 'frames': [[0, 0, 8, 8, 60]]},   # scale이 없으면 1
                  'zero': {'image': 'art/s.png', 'scale': 0, 'frames': [[0, 0, 8, 8, 60]]},
                  'text': {'image': 'art/s.png', 'scale': '2', 'frames': [[0, 0, 8, 8, 60]]},
                  'out': {'image': 'art/s.png', 'scale': 1, 'frames': [[12, 0, 8, 8, 60]]},
                  'gone': {'image': 'art/x.png', 'scale': 1, 'frames': [[0, 0, 8, 8, 60]]}}
            with open(os.path.join(root, 'data', 'fx.json'), 'w', encoding='utf-8') as f: json.dump(fx, f)
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(g.errors, ["연출 zero의 scale 0은 양수여야 함", "연출 text의 scale '2'은 양수여야 함",
                                        '연출 out의 프레임 0가 시트(16×8) 밖', '연출 gone의 그림 art/x.png이 없음'])

    def test_rooms_may_nest_but_not_cross(self):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
            sc = scenario([])
            sc['floors']['T']['rooms'] = [{'rect': [0, 0, 2, 1], 'name': '로비'}, {'rect': [1, 1, 1, 1], 'name': '접수처'},
                                          {'rects': [[2, 0, 2, 0], [0, 1, 0, 1]], 'name': '창고'}, {'rect': [0, 0, 5, 0], 'name': '밖'}]
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            g.static_checks()
            self.assertIn('T: 방 밖의 rect가 맵 밖', g.errors)
            self.assertTrue(any('어긋나게 겹침' in e and '로비' in e and '밖' in e for e in g.errors))
            self.assertFalse(any('접수처' in e or '창고' in e for e in g.errors), g.errors)

    def test_wall_looks_and_floor_guides(self):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
            sc = scenario([])
            sc['biomes'] = {'b': {'looks': {'_note': '설명', 'ok': {'wallTextures': ['t1', 't2'], 'variantWeights': [3, 1]},
                                            'empty': {'wallTextures': []}, 'w': {'wallTextures': ['t1'], 'variantWeights': [1, 2]}}}}
            fl = sc['floors']['T']
            fl.update({'biome': 'b', 'look': 'ok', 'rooms': [{'rect': [0, 0, 0, 0], 'name': '방', 'look': 'nope'},
                                                            {'rect': [2, 1, 2, 1], 'no': '9', 'name': '끝', 'look': '_note'}]})
            fl['guides'] = [{'color': '#3f9a5c', 'label': '이어짐', 'from': 'a', 'to': 'e'},     # (1,0) → (0,0) → 아래로 → 문 1 → (2,1)
                            {'color': 'green', 'label': '색', 'from': [0, 0], 'to': [0, 1]},
                            {'color': '#3f9a5c', 'label': '막힘', 'from': [0, 0], 'to': [2, 0]},   # (2,0)은 벽으로 둘러싸였다
                            {'color': '#3f9a5c', 'label': '밖', 'from': [0, 0], 'to': [9, 9]}]
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(g.errors, [
                '바이옴 b의 벽 모양 empty: wallTextures는 텍스처 이름 목록이어야 함',
                '바이옴 b의 벽 모양 w: variantWeights는 wallTextures와 같은 길이의 0 이상 수여야 함',
                "T: 방 방의 look 'nope'이 바이옴 looks에 없음", "T: 방 9 끝의 look '_note'이 바이옴 looks에 없음",
                "T: 유도선 색의 color 'green'는 #rrggbb여야 함",
                'T: 유도선 막힘은 (0, 0)에서 (2, 0)까지 이어지는 길이 없음',
                'T: 유도선 밖의 from/to가 맵의 칸이 아님'])

    def test_blockers_must_not_cut_the_floor(self):
        # 장식 소품(at으로 놓은 막는 물건)이 길을 끊거나 다가갈 자리가 없으면 잡는다. 숨는 물건(setObjectState hidden)은 빼고 본다
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
            sc = scenario([])
            box = {'render': 'stack', 'model': 'x', 'blocking': True}
            sc['floors']['T']['events'].update({
                'cut': {'at': [1, 1], 'trigger': 'examine', 'object': box, 'do': [{'text': '휠체어'}]},     # (0,1)과 엔딩 칸 사이
                'boxed': {'at': [2, 0], 'trigger': 'examine', 'object': box, 'do': []},                 # 사방이 벽인 칸
                'gone': {'at': [0, 1], 'trigger': 'examine', 'object': box, 'do': [{'setObjectState': 'hidden'}]},
            })
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(g.errors, [
                'T: 막는 물건(cut)이 길을 끊어 이어져 있던 칸이 2조각으로 나뉨',
                'T: 막는 물건 boxed (2,0)에 다가가 조사할 자리가 없음'])

    def test_quiet_props_facing_spots_and_wall_pictures(self):
        # 조사 문구 없는 소품(trigger 없음)은 다가갈 자리를 보지 않는다. 앞면이 정해진 물건은 앞쪽 칸만 조사 자리로 친다.
        # 벽 그림은 facing이 있어야 하고, 붙는 쪽(facing의 반대)이 벽이어야 한다
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
            sc = scenario([])
            evs = sc['floors']['T']['events']
            evs['a']['object'] = dict(evs['a']['object'], facing='N')    # (1,0): 북쪽은 맵 밖, 조사할 수 있는 건 서쪽 (0,0)뿐
            evs.update({
                'quiet': {'at': [2, 0], 'object': {'render': 'stack', 'model': 'x', 'blocking': True}},   # 사방이 벽 — 소품이라 괜찮다
                'pic': {'at': [0, 1], 'object': {'render': 'wall', 'model': 'x', 'blocking': False, 'facing': 'N'}},   # 남쪽이 벽
                'pic2': {'at': [1, 1], 'object': {'render': 'wall', 'model': 'x', 'blocking': False, 'facing': 'E'}},  # 서쪽이 트였다
                'nofacing': {'at': [0, 0], 'object': {'render': 'wall', 'model': 'x', 'blocking': False}},
            })
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(g.errors, [
                'T: 벽 그림 pic2 (1,1)의 W쪽이 벽이 아님 (facing E)',
                'T: 벽 그림 nofacing에 facing(N/E/S/W)이 없음 — 어느 벽에 붙는지 모름',
                'T: 막는 물건 a (1,0)에 다가가 조사할 자리가 없음'])

    def test_wanderers_are_checked(self):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
            sc = scenario([])
            sc['monsters'] = {'m': {'name': 'M'}}
            sc['floors']['T']['wanderers'] = [
                {'id': 'ok', 'party': ['m'], 'spawn': [[0, 1], [2, 1]], 'area': [0, 1, 2, 1], 'patrol': [[0, 1], [2, 1]]},
                {'id': 'ghost', 'phantom': True, 'look': 'm', 'at': [1, 1]},
                {'id': 'bad', 'party': ['nope'], 'spawn': [[1, 0], [5, 5]]},
                {'id': 'far', 'party': ['m'], 'at': [0, 0], 'area': [0, 1, 2, 1]},
                {'id': 'bad', 'table': 'none', 'at': [2, 1]},
            ]
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(g.errors, [
                'T 떠도는 것 bad: 몬스터 nope 정의가 없음',
                'T 떠도는 것 bad: 나타나는 칸 (1,0)가 막는 오브젝트가 있는 칸',
                'T 떠도는 것 bad: 나타나는 칸 (5,5)가 들어갈 수 없는 칸',
                'T 떠도는 것 far: 나타나는 칸 (0,0)가 area 밖',
                'T 떠도는 것 bad: id가 겹침',
                'T 떠도는 것 bad: 인카운트 표 none가 없음',
            ])

    def test_item_bags_done_and_topics(self):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
            sc = scenario([{'journal': {'id': 'j1', 'topic': 'm', 'title': 't', 'text': 'x'}},
                           {'journal': {'id': 'j2', 'topic': 'nope', 'title': 't', 'text': 'x'}}])
            sc['monsters'] = {'m': {'name': 'M'}}
            sc['journalTopics'] = [{'id': 'm', 'monster': 'm'}, {'id': 'x', 'monster': 'ghost'}]
            sc['items'] = {'key': {'name': 'K', 'kind': 'key', 'doneWhen': {'all': [{'item': 'key'}, {'door': 'T:1'}]}},
                           'b': {'name': 'B', 'kind': 'key', 'bag': 'pocket'}}
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(g.errors, [
                '아이템 key: doneWhen의 문 T:1가 잠긴 문이 아님',
                '아이템 b: bag pocket은 equip/use/key 중 하나여야 함',
                '단서 주제 x: 몬스터 ghost 정의가 없음',
                'T a: 단서 j2의 주제 nope가 journalTopics에 없음',
            ])


FIXTURE = os.path.abspath(os.path.join(HERE, '..', '..', 'tests', 'fixtures', 'coord-building'))


def load_fixture(edit=None):
    """좌표 배치 테스트 건물(tests/fixtures/coord-building)을 임시 폴더로 복사하고 edit로 시나리오를 고쳐서 읽는다."""
    with open(os.path.join(FIXTURE, 'data', 'scenario.json'), encoding='utf-8') as f: sc = json.load(f)
    if edit: edit(sc)
    with tempfile.TemporaryDirectory() as root:
        os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
        with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
        for name in os.listdir(os.path.join(FIXTURE, 'maps')):
            with open(os.path.join(FIXTURE, 'maps', name), encoding='utf-8') as src, \
                    open(os.path.join(root, 'maps', name), 'w', encoding='utf-8') as dst:
                dst.write(src.read())
        g = V.Game(root)
        g.static_checks()
    return g


class CoordinateTest(unittest.TestCase):
    """이벤트 at, 문 edge, 좌표 순간이동, 엘리베이터 메뉴 객체 (엔진 tests/coord.test.js와 같은 건물)."""

    def test_fixture_passes(self):
        g = load_fixture()
        self.assertEqual(g.errors, [])
        fl = g.floors['1F']
        self.assertEqual(len(fl.d['events']), 66)
        self.assertEqual(fl.letter(3, 1), 'memo_13')
        self.assertEqual(fl.letter(2, 8), 'a')
        self.assertEqual(fl.edge(10, 1, 'W'), 'vault_door')
        self.assertEqual(g.target('B1', [1, 1]), ('B1', 1, 1))
        self.assertEqual(g.target('1F', 'stairs_down'), ('1F', 5, 9))
        self.assertEqual(g.target('1F', [11, 5]), ('1F', None, None), '진입 불가 칸')
        s = g.sc['start']
        ok, path, _ = g.search((s['floor'], s['x'], s['y']), V.State())
        self.assertTrue(ok)
        self.assertEqual([L for _, L, _, _ in path][:2], ['key_box', 'power_lever'])

    def test_locked_coordinate_door_needs_key(self):
        # 열쇠를 주는 이벤트를 비우면 금고실 문을 못 열어서 엔딩에 갈 수 없어야 한다
        def edit(sc): sc['floors']['1F']['events']['key_box']['do'] = [{'text': '비어 있다.'}]
        g = load_fixture(edit)
        s = g.sc['start']
        self.assertFalse(g.search((s['floor'], s['x'], s['y']), V.State())[0])

    def test_bad_coordinates_are_reported(self):
        def edit(sc):
            ev, doors = sc['floors']['1F']['events'], sc['floors']['1F']['doors']
            ev['memo_00']['at'] = [11, 5]                         # 진입 불가 칸
            ev['memo_01']['at'] = [2, 0]                          # memo_02와 겹침
            ev['a']['at'] = [3, 8]                                # 맵 글자와 at을 함께
            doors['vault_door']['edge'] = [9, 2, 'E']             # D가 아닌 경계
            doors['Z'] = {'edge': [9, 4, 'E'], 'type': 'blocked'}  # 한 글자 이름
            sc['floors']['2F']['events']['roof_exit']['do'] = [{'teleport': {'floor': '1F', 'at': [11, 5]}}]
            sc['floors']['B1']['events']['E']['do'] = [{'elevatorMenu': [{'floor': '1F', 'at': 'nowhere'}, 'B1']}]
        g = load_fixture(edit)
        joined = '\n'.join(g.errors)
        for part in ["이벤트 memo_00의 칸 (11,5)이 '.'이 아님", '이벤트 memo_02의 칸 (2,0)에 이미 memo_01', '맵 글자와 at 좌표',
                     "문 vault_door의 (9,2) E쪽 경계가 'D'가 아님", '문 Z의 이름은 두 글자 이상',
                     '2F roof_exit: 순간이동 목적지 1F [11, 5]', 'B1 E: 엘리베이터 목적지 1F nowhere']:
            self.assertIn(part, joined)


    def test_arch_clinic_passes(self):
        """건축 변환기 출력(tests/fixtures/arch-clinic, node tools/arch/export.js로 만든 것)이 검증기를 통과한다."""
        g = V.Game(os.path.abspath(os.path.join(HERE, '..', '..', 'tests', 'fixtures', 'arch-clinic')))
        g.static_checks()
        self.assertEqual(g.errors, [])
        s = g.sc['start']
        ok, path, _ = g.search((s['floor'], s['x'], s['y']), V.State())
        self.assertTrue(ok)
        self.assertEqual([L for _, L, _, _ in path if L in ('desk', 'fuse', 'locker')], ['desk', 'fuse', 'locker'])


class RegionsTest(unittest.TestCase):
    """연결 영역 압축(Regions)이 예전 BFS와 같은 답을 내는지: 모든 칸, 여러 상태, 일방통행 문 포함."""

    def check(self, root, states):
        g = V.Game(root)
        for st in states:
            for fid, fl in g.floors.items():
                for y in range(fl.h):
                    for x in range(fl.w):
                        if fl.cell(x, y) == 'X' or g.blocking(fl, x, y, st): continue
                        p = (fid, x, y)
                        fwd = g.bfs([p], st)
                        self.assertEqual(set(g.reach(p, st)), fwd, p)
                        self.assertEqual(set(g.mutual(p, st)), fwd & g.bfs_back(p, st), p)

    def test_hospital_412(self):
        with open(os.path.join(V.ROOT, 'data', 'scenario.json'), encoding='utf-8') as f: sc = json.load(f)
        everything = V.State(items={k: 1 for k in sc['items']}, flags=set(sc.get('flags', {})))
        self.check(V.ROOT, [V.State(), everything])

    def test_oneway_door(self):
        # 일방통행 문: 왼쪽 → 오른쪽만. reach는 다르고 mutual은 갈라진다
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
            sc = scenario([])
            sc['floors']['T']['doors'] = {'1': {'type': 'oneway', 'pass': 'E'}}
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            self.check(root, [V.State()])
            st = V.State()
            self.assertIn(('T', 2, 1), g.reach(('T', 1, 1), st))
            self.assertNotIn(('T', 1, 1), g.reach(('T', 2, 1), st))
            self.assertNotIn(('T', 2, 1), g.mutual(('T', 1, 1), st))

    def bump_game(self, lever_do, door):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, 'data')); os.makedirs(os.path.join(root, 'maps'))
            sc = scenario(lever_do)
            sc['floors']['T']['doors'] = {'1': door}
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            g = V.Game(root)
            g.static_checks()
            return g, g.search(('T', 0, 0), V.State())[0]

    def test_door_bump_script(self):
        # 닫힌 문에 부딪혀 돌리는 스크립트(bump): when(열쇠)이 맞을 때만 억지로 열 수 있다
        door = {'type': 'shutter', 'requires': {'flag': 'forced'},
                'bump': {'when': {'item': 'key'}, 'do': [{'choice': {'prompt': '?', 'options': [
                    {'label': '연다', 'do': [{'battle': {'enemies': []}}, {'setFlag': 'forced'}]},
                    {'label': '그만둔다', 'do': []}]}}]}}
        g, ok = self.bump_game([{'give': 'key'}], door)
        self.assertEqual(g.errors, [])
        self.assertTrue(ok)
        self.assertFalse(self.bump_game([], door)[1])
        g, _ = self.bump_game([], dict(door, type='blocked'))
        self.assertTrue(any('bump' in e for e in g.errors), g.errors)

    def test_hospital_surgery_by_mourning_or_forcing(self):
        # 412호 2층 수술실: 공양을 못 해도 문을 억지로 열고(돌파) 엔딩까지 갈 수 있다. 둘 다 없으면 막힌다
        def solve(edit):
            g = V.Game(V.ROOT)
            edit(g.floors['2F'].d)
            g.bumps = [b for b in g.bumps if 'bump' in b[2]]   # 고친 뒤 bump가 없어진 문은 뺀다
            st = g.sc['start']
            return g.search((st['floor'], st['x'], st['y']), V.State())
        def no_mourning(d): d['events']['o']['do'] = [{'text': '회복실 침대.'}]
        ok, path, _ = solve(no_mourning)
        self.assertTrue(ok)
        self.assertIn(('2F', 'door:2'), [(f, L) for f, L, _, _ in path])
        def neither(d):
            no_mourning(d)
            d['doors']['2'].pop('bump')
        self.assertFalse(solve(neither)[0])

if __name__ == '__main__':
    unittest.main(verbosity=2)
