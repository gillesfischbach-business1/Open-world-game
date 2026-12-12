#!/usr/bin/env python3
"""Belval aus echten OpenStreetMap-Daten (© OpenStreetMap-Mitwirkende, ODbL) in public/data/world.json übernehmen.

Ersetzt die alten, vereinfachten Daten (verformte Gebäude, erfundener „Belval-Ring“) durch die exakten Karteninhalte:
  - alle Gebäude mit exakten Umrissen, Innenhöfen (Multipolygone), Gebäudeteilen (building:part) und Dachform,
    Höhe aus den bisherigen Messwerten (gleicher Grundriss), sonst aus height / building:levels / Gebäudeart
  - Straßen mit Spuren, Breite, Einbahn, Tempo, Gehweg-Angabe, Brücken (Fahrbahn über Gelände) und Tunneln,
    an Kreuzungen geteilt (für das Verkehrsnetz)
  - Fußwege, Treppen, Radwege, Feldwege; Bahngleise
  - Flächen (Gras, Wald, Parkplätze, Plätze, Baustellen, Sportplätze, Wasser …), Linien (Zäune, Mauern, Hecken, Baumreihen)
  - Punkte (Bäume, Bänke, Laternen, Ampeln, Übergänge, Hydranten, Poller, Eingänge, Läden …)
Gelände, Orte (P) und alle übrigen Einträge bleiben erhalten; bisherige Gebäude-IDs bleiben gültig (Orte verweisen darauf).

Aufruf:  python3 -I tools/osm/import_osm.py <karte.osm> [public/data/world.json]
Karte holen (Rahmen = Spielgebiet):  https://api.openstreetmap.org/api/0.6/map?bbox=5.9330,49.4945,5.9620,49.5112
"""
import json, math, os, sys, xml.etree.ElementTree as ET
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = sys.argv[1]
DST = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'public/data/world.json')
W = json.load(open(DST))
O = W['origin']
# Versatz der Spielwelt gegenüber der reinen Umrechnung (an den bisherigen Kartendaten eingemessen, Genauigkeit ≈ 0,25 m)
SHIFT = (27.85, 8.20)
R = 6378137.0
COS = math.cos(O['lat'] * math.pi / 180)
A = W['area']; MARGIN = 30

def to_xy(lat, lon):
    return ((lon - O['lon']) * math.pi / 180 * R * COS + O['dx'] + SHIFT[0], -(lat - O['lat']) * math.pi / 180 * R + O['dz'] + SHIFT[1])

r1 = lambda v: round(v, 1)
r2 = lambda v: round(v, 2)

# ------------------------------------------------------------------ Gelände (wie src/world/data.ts makeHeight)
T = W['terrain']; TOFS = T.get('ofs', 0)
def ground(x, z):
    fx = (x - T['x0']) / T['step']; fz = (z - T['z0']) / T['step']
    i = max(0, min(T['nx'] - 2, int(math.floor(fx)))); j = max(0, min(T['nz'] - 2, int(math.floor(fz))))
    u = max(0, min(1, fx - i)); v = max(0, min(1, fz - j)); h = T['h']; n = T['nx']
    return (h[j*n+i]*(1-u) + h[j*n+i+1]*u)*(1-v) + (h[(j+1)*n+i]*(1-u) + h[(j+1)*n+i+1]*u)*v + TOFS

# ------------------------------------------------------------------ Karte lesen
root = ET.parse(SRC).getroot()
NODES, NTAGS = {}, {}
for n in root.iter('node'):
    NODES[n.get('id')] = to_xy(float(n.get('lat')), float(n.get('lon')))
    tg = {k.get('k'): k.get('v') for k in n.iter('tag')}
    if tg: NTAGS[n.get('id')] = tg
WAYS = {}
for w in root.iter('way'):
    WAYS[w.get('id')] = ([nd.get('ref') for nd in w.iter('nd') if nd.get('ref') in NODES], {k.get('k'): k.get('v') for k in w.iter('tag')})
RELS = [(r.get('id'), {k.get('k'): k.get('v') for k in r.iter('tag')}, [(m.get('type'), m.get('ref'), m.get('role')) for m in r.iter('member')]) for r in root.iter('relation')]

def inside_area(pts):
    xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
    return max(xs) > A['x0'] - MARGIN and min(xs) < A['x1'] + MARGIN and max(zs) > A['z0'] - MARGIN and min(zs) < A['z1'] + MARGIN

def flat(pts, rnd=r1):
    out = []
    for x, z in pts: out += [rnd(x), rnd(z)]
    return out

def area2(pts):  # doppelte vorzeichenbehaftete Fläche
    s = 0.0
    for i in range(len(pts)):
        x0, z0 = pts[i - 1]; x1, z1 = pts[i]; s += (x0 - x1) * (z0 + z1)
    return s

def pip(x, z, pts):
    c = False; j = len(pts) - 1
    for i in range(len(pts)):
        xi, zi = pts[i]; xj, zj = pts[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
        j = i
    return c

def centroid(pts):
    a = 0; cx = 0; cz = 0
    for i in range(len(pts)):
        x0, z0 = pts[i - 1]; x1, z1 = pts[i]; f = x0 * z1 - x1 * z0; a += f; cx += (x0 + x1) * f; cz += (z0 + z1) * f
    if abs(a) < 1e-9: return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    return (cx / (3 * a), cz / (3 * a))

def bbox(pts):
    xs = [p[0] for p in pts]; zs = [p[1] for p in pts]; return (min(xs), min(zs), max(xs), max(zs))

def clean_ring(pts):
    """geschlossenen Ring ohne doppelten Endpunkt und ohne fast gleiche Nachbarpunkte"""
    if len(pts) > 1 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 1e-6: pts = pts[:-1]
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.05: out.append(p)
    if len(out) > 2 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < 0.05: out.pop()
    return out

def join_rings(way_ids):
    """Wege eines Multipolygons zu geschlossenen Ringen zusammensetzen"""
    segs = [list(WAYS[w][0]) for w in way_ids if w in WAYS and len(WAYS[w][0]) > 1]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]: cur += s[1:]
                elif s[-1] == cur[-1]: cur += s[::-1][1:]
                elif s[-1] == cur[0]: cur = s + cur[1:]
                elif s[0] == cur[0]: cur = s[::-1] + cur[1:]
                else: continue
                segs.pop(i); changed = True; break
        if cur[0] == cur[-1] and len(cur) >= 4: rings.append([NODES[n] for n in cur])
    return rings

def polygons(tag_test):
    """alle Flächen (geschlossene Wege + Multipolygone), die tag_test erfüllen → (tags, outer, [inner], id)"""
    out = []
    for wid, (nds, tg) in WAYS.items():
        if len(nds) >= 4 and nds[0] == nds[-1] and tag_test(tg):
            out.append((tg, [NODES[n] for n in nds], [], 'w' + wid))
    for rid, tg, mem in RELS:
        if tg.get('type') != 'multipolygon' or not tag_test(tg): continue
        outer = join_rings([m[1] for m in mem if m[0] == 'way' and m[2] in ('outer', '')])
        inner = join_rings([m[1] for m in mem if m[0] == 'way' and m[2] == 'inner'])
        for k, o in enumerate(outer):
            hs = [i for i in inner if pip(*centroid(i), o)]
            out.append((tg, o, hs, 'r' + rid + ('_' + str(k) if k else '')))
    return [p for p in out if inside_area(p[1])]

# ------------------------------------------------------------------ Gebäude
def num(v):
    try: return float(str(v).split(';')[0].replace(',', '.').replace('m', '').strip())
    except Exception: return None

HOUSE = {'house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'farm', 'residential'}
def building_entry(tg, outer, holes):
    kind = tg.get('building') or tg.get('building:part') or 'yes'
    outer = clean_ring(outer); holes = [clean_ring(h) for h in holes]
    holes = [h for h in holes if len(h) >= 3]
    if len(outer) < 3: return None
    area = abs(area2(outer)) / 2 - sum(abs(area2(h)) / 2 for h in holes)
    lev = num(tg.get('building:levels')); h = num(tg.get('height')); mh = num(tg.get('min_height')) or 0
    rlev = num(tg.get('roof:levels')); rshape = tg.get('roof:shape')
    if mh == 0 and num(tg.get('building:min_level')): mh = num(tg.get('building:min_level')) * 3.2
    floor = 3.4 if kind in ('office', 'commercial', 'university', 'school', 'retail', 'industrial', 'yes') else 2.95
    # Dachform: Häuser in den Nachbarorten haben Satteldächer, die modernen Bauten in Belval Flachdächer
    small = area < 260
    if not rshape:
        rshape = 'gabled' if (kind in HOUSE or (kind == 'yes' and small and area > 35)) and small and not holes else 'flat'
    if kind in ('garage', 'garages', 'carport'): rshape = 'flat' if not tg.get('roof:shape') else rshape
    if h is None:
        if lev is not None: h = lev * floor + (0.8 if rshape == 'flat' else 0)
        elif kind in ('garage', 'garages', 'carport', 'shed', 'hut', 'kiosk'): h = 2.7
        elif kind == 'roof': h = 4.0
        elif kind in HOUSE: h = 6.2 if small else 9.5
        elif kind == 'apartments': h = 13.0
        elif kind in ('industrial', 'warehouse', 'hangar', 'manufacture'): h = 9.0
        elif kind in ('commercial', 'retail', 'office', 'university', 'school', 'train_station'): h = 12.0
        elif kind == 'construction': h = 6.0
        else: h = 3.2 if area < 30 else 6.0 if area < 200 else 9.0
        if rshape != 'flat':
            # Höhe oben = Traufe + Dach; Dachhöhe aus Gebäudebreite (≈ 38°)
            h += (rlev or 1) * 0 + 0
    return dict(kind=kind, outer=outer, holes=holes, h=h, mh=mh, roof=rshape, rlev=rlev, lev=lev, area=area,
                name=tg.get('name') or '', colour=tg.get('building:colour') or tg.get('colour'), tags=tg)

blds, parts = [], []
ALIAS = {}  # alte Gebäude-ID → neue (zusammengelegte) ID
for tg, outer, holes, oid in polygons(lambda t: 'building' in t and t.get('building') not in ('no',) or 'building:part' in t):
    if tg.get('location') in ('underground', 'underwater'): continue  # „layer=-1“ allein heißt nur: tiefer gelegt (z. B. Maison de l'Innovation)
    e = building_entry(tg, outer, holes)
    if not e: continue
    e['oid'] = oid
    (parts if 'building:part' in tg and 'building' not in tg else blds).append(e)

# ---- bisherige Gebäude (vereinfacht, aber mit gemessenen Höhen und IDs, auf die Orte verweisen) zuordnen
def overlap(a, b):
    """Anteil gemeinsamer Fläche (IoU) zweier Ringe, per 1-m-Abtastung"""
    ax0, az0, ax1, az1 = bbox(a); bx0, bz0, bx1, bz1 = bbox(b)
    x0, z0, x1, z1 = max(ax0, bx0), max(az0, bz0), min(ax1, bx1), min(az1, bz1)
    if x1 <= x0 or z1 <= z0: return 0.0, 0.0
    step = max(0.7, math.sqrt((x1 - x0) * (z1 - z0) / 2500))
    both = 0; x = x0 + step / 2
    while x < x1:
        z = z0 + step / 2
        while z < z1:
            if pip(x, z, a) and pip(x, z, b): both += 1
            z += step
        x += step
    inter = both * step * step; aa = abs(area2(a)) / 2; ab = abs(area2(b)) / 2
    return inter / max(1e-6, aa + ab - inter), inter / max(1e-6, ab)

import re
FURNACE = re.compile(r'^Haut fourneau [AB]$', re.I)
old = [(b[0], b[1], b[2], [(b[3][i], b[3][i + 1]) for i in range(0, len(b[3]) - 1, 2)]) for b in W['B'] if b[3] and len(b[3]) >= 6]
def overlap_area(a, b):
    ax0, az0, ax1, az1 = bbox(a); bx0, bz0, bx1, bz1 = bbox(b)
    x0, z0, x1, z1 = max(ax0, bx0), max(az0, bz0), min(ax1, bx1), min(az1, bz1)
    if x1 <= x0 or z1 <= z0: return 0.0
    step = max(0.6, math.sqrt((x1 - x0) * (z1 - z0) / 3000)); both = 0; x = x0 + step / 2
    while x < x1:
        z = z0 + step / 2
        while z < z1:
            if pip(x, z, a) and pip(x, z, b): both += 1
            z += step
        x += step
    return both * step * step

for e in blds: e['olds'] = []
keep_old, towers, removed = [], [], set()
for o in old:
    oa = abs(area2(o[3])) / 2; ox0, oz0, ox1, oz1 = bbox(o[3]); hits = []
    for e in blds:
        ex0, ez0, ex1, ez1 = bbox(e['outer'])
        if ox1 < ex0 or ox0 > ex1 or oz1 < ez0 or oz0 > ez1: continue
        ia = overlap_area(o[3], e['outer'])
        if ia > 0: hits.append((ia, e))
    if FURNACE.match(o[1] or ''):
        keep_old.append(o)
        for ia, e in hits:
            if ia > 0.4 * e['area']: removed.add(id(e))
        continue
    cover = sum(h[0] for h in hits) / max(1e-6, oa)
    if cover < 0.4: keep_old.append(o); continue
    ia, e = max(hits, key=lambda h: h[0]); e['olds'].append((ia, o, ia / oa))

ids_taken = set()
out_B = []
def emit(e, bid, name, h, extra_skip=False):
    ext = {}
    if e['holes']: ext['h'] = [flat(hh) for hh in e['holes']]
    if e['mh'] > 0.1: ext['mh'] = r1(e['mh'])
    if e['roof'] and e['roof'] != 'flat': ext['rf'] = e['roof']
    if e['kind'] not in ('yes',): ext['k'] = e['kind']
    if e['colour']: ext['c'] = e['colour']
    if e['lev']: ext['l'] = int(e['lev'])
    if extra_skip: ext['skip'] = 1
    if e.get('hr') and ext.get('rf'): ext['hr'] = 1  # Höhe gemessen bis zum First (sonst: bis zur Traufe)
    ent = [bid, name, r1(h), flat(e['outer'])]
    if ext: ent.append(ext)
    out_B.append(ent)

# Gebäude mit Teilen: Teile zeichnen, Umriss nur als Fußabdruck behalten
part_of = defaultdict(list)
for p in parts:
    c = centroid(p['outer'])
    for e in blds:
        if pip(c[0], c[1], e['outer']): part_of[id(e)].append(p); break

for e in blds:
    if id(e) in removed: continue
    olds = sorted(e['olds'], key=lambda t: -t[0])
    ps = part_of.get(id(e), [])
    covered = sum(p['area'] for p in ps) / max(1, e['area'])
    if olds:
        prim = olds[0][1]
        bid, h = prim[0], prim[2]; name = prim[1] or e['name']
        e['hr'] = 1
        if e['tags'].get('height'): h = num(e['tags']['height'])
        # weitere alte Blöcke im selben Gebäude: deutlich höhere (Türme) als eigene Körper behalten, Namen/IDs nicht verlieren
        for ia, o, frac in olds[1:]:
            if o[2] > h * 1.3 + 2 and frac > 0.6 and covered <= 0.6: towers.append(o)
            elif not name and o[1]: name = o[1]
        for ia, o, frac in olds[1:]: ids_taken.add(o[0]); ALIAS[o[0]] = bid
    else:
        bid = 'o' + e['oid']; name = e['name']; h = e['h']
        if e['tags'].get('height'): e['hr'] = 1
    ids_taken.add(bid)
    emit(e, bid, name, h, extra_skip=covered > 0.6)
    if covered > 0.6:
        for k, p in enumerate(ps): emit(p, bid + '_t' + str(k), '', p['h'])

kept = 0
for o in keep_old + towers:
    if o in towers: ALIAS.pop(o[0], None)
    out_B.append([o[0], o[1], o[2], flat(o[3])]); kept += 1

# ------------------------------------------------------------------ Straßen
DRIVE = {'motorway': 'r', 'motorway_link': 'r', 'trunk': 'n', 'trunk_link': 'r', 'primary': 'n', 'primary_link': 'r', 'secondary': 'n', 'secondary_link': 'r',
         'tertiary': 'v', 'tertiary_link': 'r', 'unclassified': 'v', 'residential': 'v', 'living_street': 'v', 'service': 's', 'road': 'v'}
FOOT = {'footway': 'foot', 'pedestrian': 'ped', 'path': 'path', 'cycleway': 'cycle', 'steps': 'steps', 'track': 'track', 'bridleway': 'path', 'corridor': None, 'platform': 'foot'}
VMAX = {'motorway': 90, 'motorway_link': 50, 'trunk': 70, 'trunk_link': 50, 'primary': 50, 'primary_link': 40, 'secondary': 50, 'secondary_link': 40,
        'tertiary': 50, 'tertiary_link': 40, 'unclassified': 50, 'residential': 30, 'living_street': 20, 'service': 20, 'road': 30}

road_ways, foot_ways = [], []
for wid, (nds, tg) in WAYS.items():
    hw = tg.get('highway')
    if not hw or len(nds) < 2 or tg.get('area') == 'yes': continue
    pts = [NODES[n] for n in nds]
    if not inside_area(pts): continue
    if hw in DRIVE: road_ways.append((wid, nds, tg))
    elif FOOT.get(hw): foot_ways.append((wid, nds, tg))

# Kreuzungen: Knoten, die mehrere Fahrwege teilen → dort teilen
touch = defaultdict(set)
for wid, nds, tg in road_ways:
    for n in nds: touch[n].add(wid)
use = {n: len(v) for n, v in touch.items()}

# Gehwege als eigene Linien (footway=sidewalk) – dann keine zusätzlichen Gehwege an der Straße zeichnen
side_grid = defaultdict(list)
for wid, nds, tg in foot_ways:
    if tg.get('footway') in ('sidewalk',) or tg.get('highway') == 'footway' and tg.get('footway') == 'sidewalk':
        for a, b in zip(nds, nds[1:]):
            (ax, az), (bx, bz) = NODES[a], NODES[b]; L = math.hypot(bx - ax, bz - az); k = max(1, int(L / 2))
            for j in range(k + 1):
                x = ax + (bx - ax) * j / k; z = az + (bz - az) * j / k; side_grid[(int(x // 4), int(z // 4))].append((x, z))
def sidewalk_near(x, z, r):
    gx, gz = int(x // 4), int(z // 4); n = int(r // 4) + 1
    for i in range(-n, n + 1):
        for j in range(-n, n + 1):
            for px, pz in side_grid.get((gx + i, gz + j), ()):
                if (px - x) ** 2 + (pz - z) ** 2 < r * r: return True
    return False

def densify(pts, step=3.0):
    out = [pts[0]]
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        L = math.hypot(bx - ax, bz - az); k = max(1, int(round(L / step)))
        for j in range(1, k + 1): out.append((ax + (bx - ax) * j / k, az + (bz - az) * j / k))
    return out

def lift(pts, tg):
    """Höhenversatz über dem Gelände: Brücken spannen geradlinig zwischen ihren Enden; Überführungen mindestens 6,6 m"""
    if tg.get('bridge') in (None, 'no'): return [0.0] * len(pts)
    s = [0.0]
    for (ax, az), (bx, bz) in zip(pts, pts[1:]): s.append(s[-1] + math.hypot(bx - ax, bz - az))
    L = s[-1] or 1; g0 = ground(*pts[0]); g1 = ground(*pts[-1]); layer = num(tg.get('layer')) or 1
    out = []
    for (x, z), si in zip(pts, s):
        deck = g0 + (g1 - g0) * si / L; off = deck - ground(x, z)
        if layer >= 1: off = max(off, min(6.6, 6.6 * min(si, L - si) / 18))
        out.append(max(0.0, off))
    return out

roads = []
for wid, nds, tg in road_ways:
    hw = tg['highway']; svc = tg.get('service')
    if tg.get('tunnel') not in (None, 'no') or tg.get('covered') == 'yes' or (num(tg.get('layer')) or 0) < 0: tu = 1
    else: tu = 0
    # an Kreuzungen teilen
    pieces, cur = [], [nds[0]]
    for n in nds[1:]:
        cur.append(n)
        if use[n] > 1 and n != nds[-1]: pieces.append(cur); cur = [n]
    pieces.append(cur)
    ow = 1 if tg.get('oneway') in ('yes', '1', 'true') or tg.get('junction') in ('roundabout', 'circular') or hw in ('motorway', 'motorway_link') else 0
    lanes = num(tg.get('lanes'))
    if lanes is None: lanes = 1 if hw == 'service' or (ow and hw.endswith('_link')) else (2 if not ow or hw in ('trunk', 'primary', 'motorway') else 1)
    width = num(tg.get('width'))
    if width and width > 2.5: half = width / 2
    elif hw == 'service': half = 3.0 if svc == 'parking_aisle' else 2.4
    elif hw in ('residential', 'living_street', 'unclassified'): half = max(2.6, lanes * 1.45)
    else: half = lanes * 1.65 + (0.3 if not ow else 0.2)
    t = 'ra' if tg.get('junction') in ('roundabout', 'circular') else DRIVE[hw]
    vmax = num(tg.get('maxspeed')) or VMAX.get(hw, 50)
    side = tg.get('sidewalk') or tg.get('sidewalk:both')
    for pc in pieces:
        pts = [NODES[n] for n in pc]
        if len(pts) < 2: continue
        dp = densify(pts); off = lift(dp, tg)
        # Gehweg an der Straße: nur wo keine eigene Gehweg-Linie daneben liegt
        if side in ('no', 'none', 'separate'): sw = 0
        elif side in ('both', 'left', 'right', 'yes'): sw = {'both': 3, 'yes': 3, 'left': 2, 'right': 1}[side]
        elif hw in ('residential', 'living_street', 'tertiary', 'unclassified', 'secondary', 'primary') and not tu:
            near = sum(1 for (x, z) in dp[::3] if sidewalk_near(x, z, half + 5)) / max(1, len(dp[::3]))
            sw = 0 if near > 0.35 or hw in ('primary', 'secondary') and near > 0.15 else 3
        else: sw = 0
        if t == 'r' or t == 'ra' and hw in ('trunk', 'primary', 'trunk_link', 'motorway_link'): sw = 0
        p = []
        for (x, z), o in zip(dp, off): p += [r1(x), r1(z), r2(o)]
        ent = {'t': t, 'nm': tg.get('name') or tg.get('ref') or '', 'hw': r2(half), 'ln': int(lanes), 'ow': ow, 'br': 1 if tg.get('bridge') not in (None, 'no') else 0,
               'tu': tu, 'vmax': int(vmax), 'sw': sw, 'p': p}
        if hw == 'service' or hw == 'living_street': ent['nd'] = 1 if svc in ('parking_aisle', 'driveway', 'drive-through', 'emergency_access') or hw == 'living_street' else 0
        if hw == 'service' and not ent.get('nd'): ent['nd'] = 0
        mark = hw in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'unclassified')
        ent['mk'] = 1 if mark else 0
        roads.append(ent)

PA = []
for wid, nds, tg in foot_ways:
    if tg.get('tunnel') not in (None, 'no') or (num(tg.get('layer')) or 0) < 0 or tg.get('indoor') == 'yes': continue
    kind = FOOT[tg['highway']]
    if tg['highway'] == 'path' and tg.get('bicycle') == 'designated' and tg.get('foot') != 'designated': kind = 'cycle'
    surf = tg.get('surface') or ''
    if kind == 'path' and surf in ('asphalt', 'paving_stones', 'concrete', 'paved', 'sett'): kind = 'foot'
    if kind in ('track',) and surf in ('asphalt', 'concrete', 'paved'): kind = 'foot'
    pts = [NODES[n] for n in nds]
    width = num(tg.get('width'))
    ent = [kind, flat(pts)]
    extra = {}
    if width and 0.8 < width < 30: extra['w'] = r1(width)
    if tg.get('bridge') not in (None, 'no'): extra['br'] = 1; extra['o'] = [r2(v) for v in lift(pts, tg)]
    if tg.get('footway') == 'sidewalk': extra['sw'] = 1
    if extra: ent.append(extra)
    PA.append(ent)

# Bahngleise
rail = []
for wid, (nds, tg) in WAYS.items():
    if tg.get('railway') in ('rail', 'light_rail', 'tram') and len(nds) > 1 and tg.get('tunnel') in (None, 'no'):
        pts = [NODES[n] for n in nds]
        if not inside_area(pts): continue
        dp = densify(pts, 4.0); off = lift(dp, tg) if tg.get('bridge') not in (None, 'no') else [0] * len(dp)
        p = []
        for (x, z), o in zip(dp, off): p += [r1(x), r1(z), r2(o)]
        rail.append({'nm': tg.get('name') or '', 'p': p, 'br': 1 if tg.get('bridge') not in (None, 'no') else 0})

# ------------------------------------------------------------------ Flächen
def area_kind(tg):
    lu, nat, lei, am = tg.get('landuse'), tg.get('natural'), tg.get('leisure'), tg.get('amenity')
    if 'building' in tg or 'building:part' in tg: return None
    if tg.get('highway') == 'pedestrian' or tg.get('place') == 'square' or tg.get('area:highway') in ('pedestrian', 'footway'): return 'plaza'
    if am == 'parking' and tg.get('parking') not in ('underground', 'multi-storey', 'rooftop'): return 'parking'
    if nat == 'water' or lu in ('reservoir',) or tg.get('waterway') == 'riverbank': return 'water'
    if lu == 'basin': return 'basin'
    if nat == 'wetland': return 'wetland'
    if nat == 'wood' or lu == 'forest': return 'wood'
    if nat in ('scrub', 'heath'): return 'scrub'
    if nat in ('bare_rock', 'scree', 'cliff'): return 'rock'
    if lei == 'pitch': return 'pitch'
    if lei == 'playground': return 'playground'
    if lei == 'swimming_pool': return 'pool'
    if lei == 'park': return 'park'
    if lei == 'garden': return 'garden'
    if lu in ('construction', 'brownfield'): return 'construction'
    if lu in ('meadow', 'farmland') or nat == 'grassland': return 'meadow'
    if lu in ('grass', 'village_green', 'recreation_ground') or nat == 'grass': return 'grass'
    if lu == 'railway': return 'railway'
    if lu == 'farmyard': return 'farmyard'
    if lu in ('industrial', 'commercial', 'retail', 'residential'): return 'zone_' + lu
    return None

areas = defaultdict(list)
for tg, outer, holes, oid in polygons(lambda t: area_kind(t) is not None):
    k = area_kind(tg); o = clean_ring(outer)
    if len(o) >= 3: areas[k].append(flat(o))

# ------------------------------------------------------------------ Linien
lines = defaultdict(list)
for wid, (nds, tg) in WAYS.items():
    if len(nds) < 2: continue
    k = None
    if tg.get('barrier') in ('fence', 'wall', 'hedge', 'retaining_wall', 'kerb', 'guard_rail', 'city_wall', 'jersey_barrier', 'handrail'): k = tg['barrier']
    elif tg.get('natural') == 'tree_row': k = 'tree_row'
    elif tg.get('man_made') == 'embankment': k = 'embankment'
    elif tg.get('highway') in ('steps', 'pedestrian', 'footway', 'path', 'cycleway') and tg.get('area') != 'yes' and tg.get('tunnel') in (None, 'no'): k = tg['highway']
    if not k: continue
    pts = [NODES[n] for n in nds]
    if inside_area(pts): lines[k].append(flat(pts))

# ------------------------------------------------------------------ Punkte
PT_KEYS = {
    'natural': {'tree'}, 'highway': {'crossing', 'traffic_signals', 'street_lamp', 'bus_stop', 'stop', 'give_way', 'elevator'},
    'amenity': {'bench', 'restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'toilets', 'bicycle_parking', 'waste_basket', 'parking_entrance', 'atm', 'post_box',
                'charging_station', 'bicycle_rental', 'fountain', 'vending_machine', 'recycling', 'bank', 'pharmacy', 'clock', 'telephone', 'drinking_water', 'shelter'},
    'barrier': {'bollard', 'gate', 'lift_gate', 'block'}, 'emergency': {'fire_hydrant', 'defibrillator'}, 'man_made': {'surveillance', 'flagpole', 'chimney'},
    'tourism': {'artwork', 'information'}, 'leisure': {'playground', 'fitness_station', 'picnic_table'}, 'advertising': {'column', 'billboard', 'board'},
}
pts_out = defaultdict(list)
for nid, tg in NTAGS.items():
    x, z = NODES[nid]
    if not (A['x0'] - MARGIN < x < A['x1'] + MARGIN and A['z0'] - MARGIN < z < A['z1'] + MARGIN): continue
    for k, vals in PT_KEYS.items():
        v = tg.get(k)
        if v in vals:
            key = 'lamp' if v == 'street_lamp' else v
            if key == 'crossing' and tg.get('crossing') in ('no',): continue
            pts_out[key].append([r1(x), r1(z)])
    if 'shop' in tg: pts_out['shop'].append([r1(x), r1(z)])
    if tg.get('entrance'): pts_out['entrance'].append([r1(x), r1(z)])

# ------------------------------------------------------------------ zusammenführen
W['B'] = out_B
W['roads'] = roads
W['PA'] = PA
W['rail'] = rail
W['G'] = areas.get('grass', []) + areas.get('park', [])
W['W'] = areas.get('water', []) + areas.get('basin', [])
W['osm']['areas'] = {k: v for k, v in areas.items()}
W['osm']['lines'] = {k: v for k, v in lines.items()}
W['osm']['pts'] = {k: v for k, v in pts_out.items()}
W['osm'].pop('bld', None)
W['src'] = 'OpenStreetMap © OpenStreetMap-Mitwirkende (ODbL), Stand ' + (root.get('timestamp') or 'Download') + '; Import tools/osm/import_osm.py'

# Orte: Verweise auf entfernte Gebäude prüfen
ids = {b[0] for b in out_B}
lost = []
for p in W['P']:
    if p[1] and p[1] not in ids:
        # Verweis auf das Gebäude umbiegen, in dem der Ort liegt
        if p[1] in ALIAS: p[1] = ALIAS[p[1]]; continue
        hit = next((b[0] for b in out_B if pip(p[2], p[3], [(b[3][i], b[3][i + 1]) for i in range(0, len(b[3]) - 1, 2)])), None)
        if hit: p[1] = hit
        else: lost.append(p)
# Spielnamen (humorvoll umbenannt) und Lage am begehbaren Eingang (src/world/cafe.ts: CAFE_DOOR)
RENAME = {'Café Coyote Belval': ('Kojot Kachkéis – Tex-Lux Café', -331.9, -310.5)}
for p in W['P']:
    if p[0] in RENAME: p[0], p[2], p[3] = RENAME[p[0]]
json.dump(W, open(DST, 'w'), separators=(',', ':'), ensure_ascii=False)
print(f'Gebäude {len(out_B)} (davon alt behalten {kept}, alte IDs übernommen {len(ids_taken)}, Teile {sum(1 for b in out_B if "_t" in b[0])})')
print(f'Straßen {len(roads)}  Fußwege {len(PA)}  Gleise {len(rail)}')
print('Flächen', {k: len(v) for k, v in areas.items()})
print('Linien', {k: len(v) for k, v in lines.items()})
print('Punkte', {k: len(v) for k, v in pts_out.items()})
print('Orte ohne Gebäude:', len(lost), [p[0] for p in lost][:10])
print('Größe', os.path.getsize(DST))
