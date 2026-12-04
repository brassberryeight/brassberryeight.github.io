#!/usr/bin/env python3
"""Builds data/mf-schemes.json from AMFI NAVAll.txt (every scheme with a NAV in the last 45 days).
Format: {"asOf": "YYYY-MM-DD", "s": [[code, name, isinGrowthOrPayout, isinReinvest], ...]}
Run: python3 tools/build_mf_schemes.py """
import json, urllib.request, datetime, os
src = urllib.request.urlopen('https://portal.amfiindia.com/spages/NAVAll.txt', timeout=120).read().decode('utf-8', 'ignore')
rows, latest = [], None
for l in src.splitlines():
    p = [x.strip() for x in l.split(';')]
    if len(p) < 8 or not p[0].isdigit():
        continue
    try:
        d = datetime.datetime.strptime(p[7], '%d-%b-%Y').date()
    except ValueError:
        continue
    rows.append((d, p))
    latest = max(latest, d) if latest else d
out = []
for d, p in rows:
    if (latest - d).days > 45:
        continue
    name = ' - '.join(x for x in p[3:6] if x and x != '-')
    i1 = p[1] if p[1] not in ('-', '') else ''
    i2 = p[2] if p[2] not in ('-', '') else ''
    out.append([int(p[0]), name] + ([i1, i2] if i2 else ([i1] if i1 else [])))
out.sort(key=lambda r: r[1].lower())
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'mf-schemes.json')
with open(path, 'w', encoding='utf-8') as f:
    json.dump({'asOf': latest.isoformat(), 'count': len(out), 's': out}, f, ensure_ascii=False, separators=(',', ':'))
print(len(out), latest)
