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


if __name__ == '__main__':
    unittest.main(verbosity=2)
