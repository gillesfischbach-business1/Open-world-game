#!/usr/bin/env python3
"""Luxemburg-Details aus OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL) für public/data/lux.json:
echte Bushaltestellen mit Namen und Wartehäuschen, Briefkästen, Ladestationen, Fahnenmasten.
Gleiche Umrechnung wie tools/osm/import_osm.py (Ursprung und Versatz aus world.json).

Aufruf:  python3 -I tools/osm/lux_extract.py <karte.osm> [public/data/world.json] [public/data/lux.json]
"""
import json, math, os, sys, xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = sys.argv[1]
WORLD = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'public/data/world.json')
DST = sys.argv[3] if len(sys.argv) > 3 else os.path.join(ROOT, 'public/data/lux.json')
W = json.load(open(WORLD)); O = W['origin']; A = W['area']
SHIFT = (27.85, 8.20); R = 6378137.0; COS = math.cos(O['lat'] * math.pi / 180)
def to_xy(lat, lon):
    return ((lon - O['lon']) * math.pi / 180 * R * COS + O['dx'] + SHIFT[0], -(lat - O['lat']) * math.pi / 180 * R + O['dz'] + SHIFT[1])
inside = lambda x, z: A['x0'] < x < A['x1'] and A['z0'] < z < A['z1']
r1 = lambda v: round(v, 1)

root = ET.parse(SRC).getroot()
stops, post, charge, flags = [], [], [], []
for n in root.iter('node'):
    tg = {k.get('k'): k.get('v') for k in n.iter('tag')}
    if not tg: continue
    x, z = to_xy(float(n.get('lat')), float(n.get('lon')))
    if not inside(x, z): continue
    if tg.get('highway') == 'bus_stop' and tg.get('name'):
        full = tg['name'].replace('’', "'")
        town, _, stop = full.partition(', ')
        if not stop: town, stop = '', full
        stops.append({'n': stop, 't': town, 'x': r1(x), 'z': r1(z), 'sh': 1 if tg.get('shelter') == 'yes' else 0})
    if tg.get('amenity') == 'post_box': post.append([r1(x), r1(z)])
    if tg.get('amenity') == 'charging_station': charge.append([r1(x), r1(z)])
    if tg.get('man_made') == 'flagpole': flags.append([r1(x), r1(z)])
stops.sort(key=lambda s: (s['n'], s['x']))
out = {'src': 'OpenStreetMap © OpenStreetMap-Mitwirkende (ODbL); tools/osm/lux_extract.py', 'stops': stops, 'post': post, 'charge': charge, 'flags': flags}
json.dump(out, open(DST, 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(stops), 'Haltestellen,', len(post), 'Briefkästen,', len(charge), 'Ladestationen,', len(flags), 'Fahnenmasten →', DST)
