#!/usr/bin/env python3
"""Builds data/mf-cats.json from AMFI NAVAll.txt: the SEBI category of every open-ended scheme with a NAV in the
last 45 days, so a fund can be ranked against its category peers (2.20.0 star rating).
Format: {"asOf": "YYYY-MM-DD", "cats": [name, ...], "s": [[code, catIndex, flags], ...]}
flags: 1 = Direct plan, 2 = Growth option (IDCW / bonus / payout variants have bit 2 clear).
Run: python3 tools/build_mf_cats.py  (or pass a saved NAVAll.txt path)"""
import json, urllib.request, datetime, os, re, sys
if len(sys.argv) > 1:
    src = open(sys.argv[1], encoding='utf-8', errors='ignore').read()
else:
    src = urllib.request.urlopen('https://portal.amfiindia.com/spages/NAVAll.txt', timeout=120).read().decode('utf-8', 'ignore')
def norm_cat(c):
    # AMFI moved from 'Equity Scheme - X' to 'Equity Schemes - X' (and 'ELSS' to 'ELSS- Tax Saver Fund'): one name per category
    c = re.sub(r'\s+', ' ', c.replace('Schemes -', 'Scheme -')).strip()
    c = re.sub(r'ELSS.*$', 'ELSS', c)
    c = c.replace('Sectoral/ Thematic', 'Sectoral/Thematic')
    return c
cats, idx, rows, latest, cur = [], {}, [], None, None
for l in src.splitlines():
    s = l.strip()
    m = re.match(r'^Open Ended Schemes\s*\((.+)\)\s*$', s)
    if m:
        cur = m.group(1).strip()
        continue
    if re.match(r'^(Close Ended|Interval Fund)', s):
        cur = None
        continue
    p = [x.strip() for x in l.split(';')]
    if cur is None or len(p) < 8 or not p[0].isdigit():
        continue
    try:
        d = datetime.datetime.strptime(p[7], '%d-%b-%Y').date()
    except ValueError:
        continue
    rows.append((d, int(p[0]), ' - '.join(x for x in p[3:6] if x and x != '-'), norm_cat(cur)))
    latest = max(latest, d) if latest else d
out = []
for d, code, name, cat in rows:
    if (latest - d).days > 45:
        continue
    if cat not in idx:
        idx[cat] = len(cats); cats.append(cat)
    n = name.lower()
    direct = 'direct' in n
    growth = 'growth' in n and not re.search(r'idcw|dividend|bonus|payout|reinvest', n)
    out.append([code, idx[cat], (1 if direct else 0) | (2 if growth else 0)])
out.sort()
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'mf-cats.json')
with open(path, 'w', encoding='utf-8') as f:
    json.dump({'asOf': latest.isoformat(), 'cats': cats, 's': out}, f, ensure_ascii=False, separators=(',', ':'))
print(len(out), len(cats), latest)
