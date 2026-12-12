#!/usr/bin/env python3
"""Prüft die fertigen LOD2-Dateien (public/data/lod2) – Geometrie mit Zahlen statt nach Augenmaß.

1. Ausrichtung: Wand-Dreiecke zeigen nach außen (Punkt 0,3 m vor der Fläche liegt außerhalb des Grundrisses,
   0,3 m dahinter innerhalb); Dach-Dreiecke zeigen nach oben.
2. Lücken: Randkanten eines Gebäudes oberhalb des Bodens, die von keiner anderen Kante desselben Gebäudes
   überdeckt werden (CityGML hat T-Stöße: eine lange Kante grenzt an zwei kurze – das ist keine Lücke).
3. Lage: Grundriss-Eckpunkte von LOD2 gegen die nächsten OSM-Gebäudekanten in world.json (Median, 90 %).

Aufruf: python3 -I tools/lux/check_lod2.py [public/data/lod2]
"""
import json, os, struct, sys
from collections import defaultdict
import numpy as np
from shapely.geometry import Polygon, Point, LineString  # noqa: F401
from shapely.strtree import STRtree

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'public/data/lod2')
I = json.load(open(os.path.join(D, 'index.json')))
Q = I['qpos']
wall_ok = wall_n = roof_up = roof_n = down = 0
gap_len = edge_len = 0.0; gap_bld = set()
for t in I['tiles']:
    buf = open(os.path.join(D, f"t{t['i']}_{t['j']}.bin"), 'rb').read(); o = 8; npg = struct.unpack_from('<I', buf, 4)[0]
    tri_by_b = defaultdict(list)
    for p in range(npg):
        nv, ni, nr = struct.unpack_from('<III', buf, o); o += 12
        runs = np.frombuffer(buf, '<u4', nr * 3, o).reshape(-1, 3); o += nr * 12
        q = np.frombuffer(buf, '<i2', nv * 3, o).reshape(-1, 3).astype(float) * Q; o += nv * 6
        o += nv * 4; o = (o + 3) & ~3
        idx = np.frombuffer(buf, '<u4' if nv > 65535 else '<u2', ni, o).reshape(-1, 3); o += ni * (4 if nv > 65535 else 2); o = (o + 3) & ~3
        P = q + [t['cx'], 0, t['cz']]
        owner = np.zeros(nv, int)
        for b, s, n in runs: owner[s:s + n] = b
        for tr in idx: tri_by_b[owner[tr[0]]].append(P[tr])
    # Gebäude können auf mehrere Atlas-Seiten verteilt sein: erst alle Seiten sammeln, dann je Gebäude prüfen
    for b, tris in tri_by_b.items():
        ring = t['b'][b][2]; foot = Polygon(list(zip(ring[0::2], ring[1::2]))).buffer(0)
        ec = defaultdict(int)
        for T3 in tris:
            A3, B3, C3 = T3; n = np.cross(B3 - A3, C3 - A3); L = np.linalg.norm(n)
            if L < 1e-6: continue
            n /= L; m = (A3 + B3 + C3) / 3
            if abs(n[1]) < 0.3 and m[1] > 0.5:
                hz = n[[0, 2]] / (np.linalg.norm(n[[0, 2]]) or 1)
                out = not foot.contains(Point(m[0] + hz[0] * 0.3, m[2] + hz[1] * 0.3)); inn = foot.buffer(0.05).contains(Point(m[0] - hz[0] * 0.3, m[2] - hz[1] * 0.3))
                wall_n += 1; wall_ok += out or inn
            elif n[1] >= 0.3: roof_n += 1; roof_up += 1
            elif n[1] <= -0.3: down += 1
            for u, v in ((A3, B3), (B3, C3), (C3, A3)):
                ku = tuple(np.round(u, 2)); kv = tuple(np.round(v, 2)); ec[(min(ku, kv), max(ku, kv))] += 1
        bnd = [e for e, c in ec.items() if c == 1]  # ungerichtet: Kante nur in einem Dreieck
        edge_len += sum(np.linalg.norm(np.subtract(u, v)) for u, v in ec)
        if not bnd: continue
        S0 = np.array([u for u, v in bnd]); S1 = np.array([v for u, v in bnd]); SD = S1 - S0; SL = np.maximum((SD ** 2).sum(1), 1e-12)
        for k, (u, v) in enumerate(bnd):
            if min(u[1], v[1]) < 0.2: continue  # Unterkante (Schürze/Boden) ist offen gewollt
            mid = (np.array(u) + v) / 2
            tt = np.clip(((mid - S0) * SD).sum(1) / SL, 0, 1); dd = np.linalg.norm(S0 + SD * tt[:, None] - mid, axis=1); dd[k] = 9
            if dd.min() > 0.05: gap_len += np.linalg.norm(np.subtract(u, v)); gap_bld.add(t['b'][b][0])
print(f'Wände nach außen: {wall_ok}/{wall_n} = {100 * wall_ok / max(1, wall_n):.2f} %; Dachflächen nach oben: {roof_up}; nach unten (Auskragungen): {down}')
print(f'offene Kanten über dem Boden: {gap_len:.1f} m von {edge_len:.0f} m Kantenlänge ({100 * gap_len / max(1, edge_len):.3f} %), in {len(gap_bld)} Gebäuden')

# Lage gegen OSM
W = json.load(open(os.path.join(ROOT, 'public/data/world.json')))
edges = []
for b in W['B']:
    if len(b) > 4 and b[4].get('mh'): continue
    f = b[3]; n = len(f) // 2
    for i in range(n): edges.append(LineString([(f[2 * i], f[2 * i + 1]), (f[(2 * i + 2) % len(f)], f[(2 * i + 3) % len(f)])]))
tree = STRtree(edges); d = []
for t in I['tiles']:
    for _, _, ring in t['b']:
        for i in range(0, len(ring), 2):
            pt = Point(ring[i], ring[i + 1]); e = edges[tree.nearest(pt)]; dd = e.distance(pt)
            if dd < 3: d.append(dd)
d = np.array(d)
print(f'Lage LOD2 ↔ OSM: {len(d)} Grundriss-Eckpunkte mit OSM-Kante < 3 m: Median {np.median(d):.2f} m, 90 % {np.percentile(d, 90):.2f} m, Anteil < 1 m {100 * (d < 1).mean():.0f} %')
