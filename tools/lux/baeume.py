#!/usr/bin/env python3
"""Echte Baumstandorte für Belval: „LiDAR 2024 – Arbres“ (ACT Luxembourg, data.public.lu, CC0) → public/data/trees.json

Quelle (3,9 GB, ganzes Land): https://data.public.lu/fr/datasets/lidar-2024-arbres/ – Datei
act2024-lidar-trees-points.zip (GeoPackage). Nur der Belval-Ausschnitt wird gelesen (räumlicher Index des GeoPackage).
Dazu kommen OSM-Bäume (© OpenStreetMap-Mitwirkende, ODbL), die der LiDAR-Flug noch nicht kennt (junge Bäume, < 3 m Abstand → schon da).

Ausgabe public/data/trees.json:
  { src, f: ["x","z","h","r","t"], d: [x0,z0,h0,r0,t0, x1,…] }
  x, z  Spielrahmen (Meter, x Osten, z Süden) – Kronenmitte (beim LiDAR = Schwerpunkt der Krone)
  h     Baumhöhe über Boden (m), r Kronenradius (m)
  t     Art: 0 Laubbaum, 1 Nadelbaum, 2 Laubbaum rötlich, 3 unbestimmt/schwach belaubt, 4 OSM-Baum ohne LiDAR-Treffer
  Reihenfolge: zuerst Bäume außerhalb von Wäldern (Straßen, Plätze, Parks), dann Waldbäume; je Gruppe nach Höhe absteigend.

Aufruf: python3 -I tools/lux/baeume.py <ACT2024_LiDAR_Trees_points.gpkg> [public/data/world.json] [public/data/trees.json]
"""
import os, sys, json, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import luref  # noqa: E402

GPKG = sys.argv[1]
WJ = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'public/data/world.json')
OUT = sys.argv[3] if len(sys.argv) > 3 else os.path.join(ROOT, 'public/data/trees.json')
W = json.load(open(WJ)); A = W['area']
TYPES = {'deciduous_green': 0, 'conifer': 1, 'deciduous_red': 2, 'other': 3}

# Spielgebiet → LUREF-Rahmen
cs = [luref.from_game(x, z) for x in (A['x0'], A['x1']) for z in (A['z0'], A['z1'])]
bb = (min(c[0] for c in cs) - 20, min(c[1] for c in cs) - 20, max(c[0] for c in cs) + 20, max(c[1] for c in cs) + 20)

import warnings; warnings.filterwarnings('ignore')
import pyogrio  # noqa: E402
meta, _, _, fields = pyogrio.raw.read(GPKG, bbox=bb, columns=['luref_x', 'luref_y', 'tree_height', 'crown_max', 'crown_mean', 'tree_type'], read_geometry=False)
F = {k: fields[i] for i, k in enumerate(meta['fields'])}
E = np.array(F['luref_x'], float); N = np.array(F['luref_y'], float)
H = np.array(F['tree_height'], float); CM = np.array(F['crown_max'], float); CA = np.array(F['crown_mean'], float)
T = np.array([TYPES.get(t, 3) for t in F['tree_type']])
x, z = luref.to_game(E, N); x = np.asarray(x); z = np.asarray(z)
r = np.clip((CM + CA) / 4, 0.6, 12)
inside = (x > A['x0']) & (x < A['x1']) & (z > A['z0']) & (z < A['z1']) & (H >= 2.5)
x, z, H, r, T = x[inside], z[inside], H[inside], r[inside], T[inside]
print(f'LiDAR-Bäume im Spielgebiet: {len(x)} (Höhe Median {np.median(H):.1f} m)')


def pip(px, pz, f):
    c = False; n = len(f) // 2; j = n - 1
    for i in range(n):
        xi, zi, xj, zj = f[2 * i], f[2 * i + 1], f[2 * j], f[2 * j + 1]
        if (zi > pz) != (zj > pz) and px < (xj - xi) * (pz - zi) / (zj - zi) + xi: c = not c
        j = i
    return c


def in_any(px, pz, polys, boxes):
    for f, (x0, z0, x1, z1) in zip(polys, boxes):
        if x0 <= px <= x1 and z0 <= pz <= z1 and pip(px, pz, f): return True
    return False


woods = W['osm']['areas'].get('wood', []) + W['osm']['areas'].get('scrub', [])
wbox = [(min(f[0::2]), min(f[1::2]), max(f[0::2]), max(f[1::2])) for f in woods]
in_wood = np.array([in_any(a, b, woods, wbox) for a, b in zip(x, z)])

# OSM-Bäume ergänzen, die LiDAR nicht hat (z. B. frisch gepflanzt)
grid = {}
for i, (a, b) in enumerate(zip(x, z)): grid.setdefault((int(a // 5), int(b // 5)), []).append(i)
def near(a, b, rad):
    gx, gz = int(a // 5), int(b // 5)
    for i in range(gx - 1, gx + 2):
        for j in range(gz - 1, gz + 2):
            for k in grid.get((i, j), ()):
                if (x[k] - a) ** 2 + (z[k] - b) ** 2 < rad * rad: return True
    return False
extra = [(a, b) for a, b in W['osm']['pts'].get('tree', []) if not near(a, b, 3.0)]
print(f'OSM-Bäume ohne LiDAR-Treffer (ergänzt): {len(extra)} von {len(W["osm"]["pts"].get("tree", []))}')

rows = [(float(a), float(b), float(h), float(rr), int(t), bool(w)) for a, b, h, rr, t, w in zip(x, z, H, r, T, in_wood)]
rows += [(a, b, 5.0, 1.8, 4, False) for a, b in extra]
rows.sort(key=lambda q: (q[5], -q[2]))
d = []
for a, b, h, rr, t, w in rows: d += [round(a, 1), round(b, 1), round(h, 1), round(rr, 1), t]
json.dump({'src': 'LiDAR 2024 – Arbres, ACT Luxembourg (data.public.lu, CC0) + OpenStreetMap (ODbL); tools/lux/baeume.py',
           'f': ['x', 'z', 'h', 'r', 't'], 'nWald': int(sum(1 for q in rows if q[5])), 'd': d},
          open(OUT, 'w'), separators=(',', ':'))
print(f'{len(rows)} Bäume ({sum(1 for q in rows if q[5])} in Wäldern) → {OUT} ({os.path.getsize(OUT) / 1024:.0f} KB)')
