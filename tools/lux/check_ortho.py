#!/usr/bin/env python3
"""Lageprüfung gegen das offizielle Orthofoto 2025 (ACT, CC0): Kanten im Luftbild (Helligkeitssprünge) gegen die
Grundriss-Umrisse von LOD2 bzw. OSM. Gesucht wird die Verschiebung (±3 m, 0,25-m-Schritte), bei der die Umrisse am
besten auf den Luftbild-Kanten liegen – ideal ist (0, 0). Zusätzlich ein Überlagerungsbild (rot = LOD2, cyan = OSM-Straßen).
Aufruf: python3 -I tools/lux/check_ortho.py <ortho-kachelordner> <bild.png>
Luftbild-Kacheln wie in import_ortho.py (E0 62976, N0 62208, 512 m, 2048 px)."""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import luref  # noqa: E402
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TD, OUT = sys.argv[1], sys.argv[2]
I = json.load(open(os.path.join(ROOT, 'public/data/lod2/index.json'))); W = json.load(open(os.path.join(ROOT, 'public/data/world.json')))
E0, N0, TS, PX = 62976, 62208, 512, 2048; RES = TS / PX
# Ausschnitt Belval-Mitte: 2 x 2 Kacheln
I0, J0 = 1, 1
mos = Image.new('L', (2 * PX, 2 * PX))
for di in range(2):
    for dj in range(2): mos.paste(Image.open(os.path.join(TD, f'o_{I0 + di}_{J0 + dj}.jpg')).convert('L'), (di * PX, (1 - dj) * PX))
ETOP, NTOP = E0 + I0 * TS, N0 + (J0 + 2) * TS
edges = np.asarray(mos.filter(ImageFilter.FIND_EDGES), float); edges = np.minimum(edges, 60)
def to_px(x, z):
    E, N = luref.from_game(np.array(x), np.array(z)); return (np.asarray(E) - ETOP) / RES, (NTOP - np.asarray(N)) / RES
def outline(rings, dx=0, dz=0):
    im = Image.new('L', mos.size); d = ImageDraw.Draw(im)
    for r in rings:
        px, py = to_px(np.array(r[0::2]) + dx, np.array(r[1::2]) + dz); d.line(list(zip(px, py)) + [(px[0], py[0])], fill=1, width=2)
    return np.asarray(im, bool)
for name, rings in (('LOD2', [b[2] for t in I['tiles'] for b in t['b']]), ('OSM', [b[3] for b in W['B'] if not (len(b) > 4 and b[4].get('mh'))])):
    best = None
    for dx in np.arange(-3, 3.01, 0.5):
        for dz in np.arange(-3, 3.01, 0.5):
            m = outline(rings, dx, dz); sc = edges[m].mean() if m.any() else 0
            if best is None or sc > best[0]: best = (sc, dx, dz)
    sc0 = edges[outline(rings)].mean()
    print(f'{name}: beste Verschiebung gegen Luftbild-Kanten dx={best[1]:+.1f} m, dz={best[2]:+.1f} m (Kantenstärke {best[0]:.1f}; ohne Verschiebung {sc0:.1f})')
rgb = Image.merge('RGB', [mos] * 3); d = ImageDraw.Draw(rgb)
for t in I['tiles']:
    for b in t['b']:
        px, py = to_px(np.array(b[2][0::2]), np.array(b[2][1::2])); d.line(list(zip(px, py)) + [(px[0], py[0])], fill=(255, 40, 40), width=3)
for r in W['roads']:
    px, py = to_px(np.array(r['p'][0::3]), np.array(r['p'][1::3])); d.line(list(zip(px, py)), fill=(0, 230, 255), width=2)
rgb.resize((rgb.width // 2, rgb.height // 2)).save(OUT); print('Bild', OUT)
