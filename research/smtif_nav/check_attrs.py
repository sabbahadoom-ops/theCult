#!/usr/bin/env python3
"""계단·워프 속성 대조: 속성별 구역 개수가 v0.3 구역별 계단·워프 수와 맞는지.
python3 -I check_attrs.py <world_cells.json> <region_metrics.csv>"""
import csv, json, sys
from collections import Counter, defaultdict

cells = json.load(open(sys.argv[1]))
ref = {r['region']: r for r in csv.DictReader(open(sys.argv[2]))}
cnt = defaultdict(Counter)
for c in cells:
    if not c['void']:
        cnt[f"{c['region']:04X}"][c['attribute']] += 1

def check(name, attrs, col):
    ok = sum(1 for r in ref if sum(cnt[r][a] for a in attrs) == int(float(ref[r][col])))
    total = sum(cnt[r][a] for r in ref for a in attrs)
    print(f"{name}: 속성 {sorted(attrs)} 합 {total}, 구역별 일치 {ok}/{len(ref)} (참조 합 {sum(int(float(ref[r][col])) for r in ref)})")

check('계단', {8, 9}, 'stairs_count')
check('워프', {14, 15, 142, 143}, 'warp_count')
