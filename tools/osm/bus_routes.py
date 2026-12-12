#!/usr/bin/env python3
"""Buslinien und Haltestellen in Belval aus OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL) → public/data/bus.json.

Je Linienrichtung (Relation type=route, route=bus): Verlauf im Spielgebiet als Linienzug (x, z in Metern wie world.json)
und die Haltestellen entlang des Verlaufs (Name, Lage, Strecke ab Linienbeginn).
Haltestellen: Mitglieder mit Rolle stop/platform sowie highway=bus_stop / public_transport=platform bis 25 m neben dem Verlauf.

Aufruf:  python3 -I tools/osm/bus_routes.py <karte.osm> [public/data/world.json] [public/data/bus.json]
"""
import json, math, os, sys, xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = sys.argv[1]
WORLD = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'public/data/world.json')
DST = sys.argv[3] if len(sys.argv) > 3 else os.path.join(ROOT, 'public/data/bus.json')
W = json.load(open(WORLD)); O = W['origin']; A = W['area']
SHIFT = (27.85, 8.20); R = 6378137.0; COS = math.cos(O['lat'] * math.pi / 180)  # wie tools/osm/import_osm.py
def to_xy(lat, lon):
    return ((lon - O['lon']) * math.pi / 180 * R * COS + O['dx'] + SHIFT[0], -(lat - O['lat']) * math.pi / 180 * R + O['dz'] + SHIFT[1])
inside = lambda p: A['x0'] - 20 < p[0] < A['x1'] + 20 and A['z0'] - 20 < p[1] < A['z1'] + 20

root = ET.parse(SRC).getroot()
NODES, NT = {}, {}
for n in root.iter('node'):
    NODES[n.get('id')] = to_xy(float(n.get('lat')), float(n.get('lon')))
    tg = {k.get('k'): k.get('v') for k in n.iter('tag')}
    if tg: NT[n.get('id')] = tg
WAYS = {w.get('id'): [nd.get('ref') for nd in w.iter('nd') if nd.get('ref') in NODES] for w in root.iter('way')}
STOPS = [(nid, NODES[nid], tg.get('name')) for nid, tg in NT.items() if (tg.get('highway') == 'bus_stop' or (tg.get('public_transport') == 'platform' and tg.get('bus') == 'yes')) and tg.get('name')]

def seg_dist(p, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dz * dz or 1
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2))
    return math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]), t

lines = []
for r in root.iter('relation'):
    tg = {k.get('k'): k.get('v') for k in r.iter('tag')}
    if tg.get('type') != 'route' or tg.get('route') != 'bus': continue
    mem = [(m.get('type'), m.get('ref'), m.get('role') or '') for m in r.iter('member')]
    # Wege der Reihe nach verketten (jeder Weg so gedreht, dass er am Ende des vorigen anschließt)
    chain, parts = [], []
    for t, ref, role in mem:
        if t != 'way' or role in ('platform', 'platform_entry_only', 'platform_exit_only'): continue
        nds = WAYS.get(ref)
        if not nds or len(nds) < 2: (parts.append(chain) if chain else None); chain = []; continue
        if chain:
            if nds[0] == chain[-1]: pass
            elif nds[-1] == chain[-1]: nds = nds[::-1]
            elif len(chain) and chain[0] in (nds[0], nds[-1]) and len(parts) == 0 and len(chain) == len(WAYS.get(mem[0][1], [])):
                chain = chain[::-1]; nds = nds if nds[0] == chain[-1] else nds[::-1]
            else: parts.append(chain); chain = []
        if not chain and len(parts) == 0 and False: pass
        chain += nds if not chain else nds[1:]
    if chain: parts.append(chain)
    # längsten zusammenhängenden Abschnitt im Spielgebiet nehmen
    best = []
    for p in parts:
        cur = []
        for nid in p:
            q = NODES[nid]
            if inside(q): cur.append(q)
            else:
                if len(cur) > len(best): best = cur
                cur = []
        if len(cur) > len(best): best = cur
    if len(best) < 3: continue
    # auf ~4 m verdichten/ausdünnen
    pts = [best[0]]
    for q in best[1:]:
        if math.hypot(q[0] - pts[-1][0], q[1] - pts[-1][1]) >= 4: pts.append(q)
    if len(pts) < 3: continue
    cum = [0.0]
    for i in range(1, len(pts)): cum.append(cum[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    if cum[-1] < 300: continue
    # Haltestellen entlang des Verlaufs
    cand = {}
    for t, ref, role in mem:
        if t == 'node' and ref in NODES and (role.startswith('stop') or role.startswith('platform')):
            nm = NT.get(ref, {}).get('name')
            if nm: cand[ref] = (NODES[ref], nm)
    for nid, q, nm in STOPS: cand.setdefault(nid, (q, nm))
    stops = []
    for nid, (q, nm) in cand.items():
        bd, bu = 1e9, 0
        for i in range(len(pts) - 1):
            d, t = seg_dist(q, pts[i], pts[i + 1])
            if d < bd: bd, bu = d, cum[i] + t * (cum[i + 1] - cum[i])
        if bd < 25 and 20 < bu < cum[-1] - 20: stops.append({'n': nm, 'x': round(q[0], 1), 'z': round(q[1], 1), 'u': round(bu, 1)})
    stops.sort(key=lambda s: s['u'])
    # gleiche Haltestelle (Name) nur einmal, mindestens 60 m Abstand
    ded = []
    for s in stops:
        if ded and (ded[-1]['n'] == s['n'] or s['u'] - ded[-1]['u'] < 60): continue
        ded.append(s)
    if not ded: continue
    lines.append({'ref': tg.get('ref', ''), 'name': tg.get('name', ''), 'net': tg.get('network', ''), 'col': tg.get('colour', '#2a6bd1'),
                  'pts': [round(v, 1) for q in pts for v in q], 'len': round(cum[-1], 1), 'stops': ded})

out = {'src': 'OpenStreetMap © OpenStreetMap-Mitwirkende (ODbL); tools/osm/bus_routes.py', 'lines': lines}
json.dump(out, open(DST, 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(lines), 'Linienrichtungen,', sum(len(l['stops']) for l in lines), 'Halte →', DST)
for l in lines: print(' ', l['ref'], l['name'][:60], round(l['len']), 'm,', len(l['stops']), 'Halte:', ', '.join(s['n'] for s in l['stops'])[:140])
