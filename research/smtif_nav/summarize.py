#!/usr/bin/env python3
"""rows.json → 묶음별 요약 표 (stdout) + summary.json"""
import json, sys, statistics as st
from collections import defaultdict

rows = json.load(open(sys.argv[1]))
out_json = sys.argv[2]


def q(vals, p):
    a = sorted(v for v in vals if v is not None)
    if not a:
        return None
    i = (len(a) - 1) * p
    k = int(i)
    return a[k] + (a[min(k + 1, len(a) - 1)] - a[k]) * (i - k)


def group_of(r):
    if r['source'] != 'smt':
        return r['source']
    n = r['strict']['tiles']
    return 'smt-S' if n <= 32 else 'smt-M' if n <= 96 else 'smt-L'


def per100(x, n):
    return 100 * x / n if n else 0


def feats(r):
    s, l, d, dr, rg = r['strict'], r['loose'], r['dir'], r['dirRev'], r['region']
    n = s['tiles']
    spurs = s['spurs']
    routes = s['routes']
    dec = sum(x['decisions'] for x in routes)
    f = {
        # 타일
        'tiles': n,
        'comp_strict': s['components'],
        'comp_loose': l['components'],
        'scc_dir': d['scc'],
        'largest_comp': s['largestComponentShare'],
        'tiles_no_trans': s['tilesWithoutTransition'] / n,
        'comp_no_trans': s['componentsWithoutTransition'],
        'diameter': s['diameter'],
        # 구역 (metrics.js)
        'reg_regions': rg['regions'],
        'reg_loops': rg['loops'],
        'reg_dead': rg['deadEnds'],
        'reg_maxrun': rg['maxRun'],
        'reg_mean_size': n / rg['regions'] if rg['regions'] else None,
        'largest_open_region': s['largestOpenRegionShare'],
        # 탐색
        'room_share': s['roomShare'],
        'junc_100': per100(s['junctions'], n),
        'branching': s['branching'] if s['junctions'] else None,
        'dead_100': per100(s['deadEnds'], n),
        'dead_empty_share': s['deadClass']['empty'] / s['deadEnds'] if s['deadEnds'] else None,
        'dead_trans_share': s['deadClass']['transition'] / s['deadEnds'] if s['deadEnds'] else None,
        'dead_event_share': s['deadClass']['event'] / s['deadEnds'] if s['deadEnds'] else None,
        'seg_median': s['segSteps']['median'],
        'seg_mean': s['segSteps']['mean'],
        'seg_max': s['segSteps']['max'],
        'nav_loops': s['navLoops'],
        'nav_loops_100': per100(s['navLoops'], n),
        'tile_loops_100': per100(s['tileLoops'], n),
        'loop_len_median': q(s['loopLens'], .5),
        'detour_median': q(s['detours'], .5),
        'spur_median': q([x['steps'] for x in spurs], .5),
        'spur_empty_median': q([x['steps'] for x in spurs if x['cls'] == 'empty'], .5),
        'spur_max': max([x['steps'] for x in spurs], default=0),
        'branch_share': s['branchTiles'] / n,
        'branch_depth_max': max([b['depth'] for b in s['branches']], default=0),
        'route_median': q([x['len'] for x in routes], .5),
        'route_dec_median': q([x['decisions'] for x in routes], .5),
        'steps_per_decision': (sum(x['len'] for x in routes) / dec) if dec else None,
        # 기믹
        'door_100': per100(s['doorEdges'], n),
        'oneway_100': per100(d['oneWays'], n),
        'oneway_noreturn': d['noReturn'],
        'oneway_gain_median': q(d['gains'] + dr['gains'], .5),
        'warp_100': per100(s['tags']['warp'], n),
        'warps': s['tags']['warp'],
        'stairs': s['tags']['stair'],
        'events': s['tags']['event'],
    }
    ex = r.get('extra') or {}
    if 'areaTiles' in ex:
        f['area_share'] = ex['areaTiles'] / n
        f['area_kinds'] = ex['areaKinds']
        f['point_100'] = per100(ex['pointTiles'], n)
        f['attr16_100'] = per100(ex['attr16'], n)
    return f


G = defaultdict(list)
for r in rows:
    r['f'] = feats(r)
    G[group_of(r)].append(r)
    if r['source'] == 'smt':
        G['smt-all'].append(r)

order = ['smt-S', 'smt-M', 'smt-L', 'smt-all', '412', 'v2-hospital', 'v2-school']
keys = list(rows[0]['f'].keys())
summary = {}
for g in order:
    if g not in G:
        continue
    summary[g] = {'n': len(G[g])}
    for k in keys:
        vals = [r['f'].get(k) for r in G[g] if r['f'].get(k) is not None]
        if not vals:
            continue
        summary[g][k] = {'q25': q(vals, .25), 'median': q(vals, .5), 'q75': q(vals, .75), 'n': len(vals),
                         'mean': sum(vals) / len(vals), 'nonzero': sum(1 for v in vals if v)}

json.dump(summary, open(out_json, 'w'), indent=1, ensure_ascii=False)


def fmt(v):
    if v is None:
        return '-'
    if isinstance(v, float):
        return f'{v:.2f}' if abs(v) < 10 else f'{v:.1f}'
    return str(v)


print('group'.ljust(22) + ''.join(g.rjust(16) for g in order))
print('n'.ljust(22) + ''.join(str(summary[g]['n']).rjust(16) for g in order))
for k in keys:
    line = k.ljust(22)
    for g in order:
        s = summary[g].get(k)
        line += (f"{fmt(s['median'])} [{fmt(s['q25'])}-{fmt(s['q75'])}]" if s else '-').rjust(16)
    print(line)
print()
print('nonzero-maps share:')
for k in ['warps', 'oneway_100', 'comp_no_trans', 'nav_loops', 'reg_loops', 'area_share']:
    print(k.ljust(22) + ''.join((f"{summary[g][k]['nonzero']}/{summary[g]['n']}" if k in summary[g] else '-').rjust(16) for g in order))

# 지도별 CSV (지도 그림 없음, 수치만)
if len(sys.argv) > 3:
    import csv
    with open(sys.argv[3], 'w', newline='', encoding='utf-8') as fh:
        wr = csv.writer(fh)
        wr.writerow(['source', 'id', 'group'] + keys)
        for r in rows:
            wr.writerow([r['source'], r['id'], group_of(r)] + [('' if r['f'].get(k) is None else (round(r['f'][k], 4) if isinstance(r['f'][k], float) else r['f'][k])) for k in keys])
