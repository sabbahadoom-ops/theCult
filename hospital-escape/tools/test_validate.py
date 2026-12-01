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
            with open(os.path.join(root, 'data', 'scenario.json'), 'w', encoding='utf-8') as f: json.dump(sc, f)
            with open(os.path.join(root, 'maps', 'T.txt'), 'w', encoding='utf-8') as f: f.write(MAP)
            with open(os.path.join(root, 'art', 'a.png'), 'wb') as f: f.write(b'png')
            g = V.Game(root)
            g.static_checks()
            self.assertEqual(g.errors, ['몬스터 a(dry)의 그림 art/a-dry.png이 없음', '몬스터 b의 그림 art/b.png이 없음'])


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


if __name__ == '__main__':
    unittest.main(verbosity=2)
