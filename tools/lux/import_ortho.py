#!/usr/bin/env python3
"""Offizielles Orthofoto (Luftbild) als Farbschicht für das Spielgelände.

Quelle: Administration du cadastre et de la topographie (ACT), Luxembourg – „Orthophoto officielle du Grand-Duché de
Luxembourg, édition été 2025“ (CC0, data.public.lu), abgerufen über WMS https://wms.geoportail.lu/opendata/service,
Ebene ortho_2025, EPSG:2169, 0,25 m je Pixel.

1. --fetch: Kacheln (512 m x 512 m, 2048 px) für das Spielgebiet laden (nur einmal nötig).
2. Bild in den Spielrahmen umrechnen (affin, tools/lux/luref.py; Restfehler < 0,25 m) und genau über das
   Höhenraster aus world.json legen: UV (0,0) = (terrain.x0, terrain.z0), (1,1) = gegenüberliegende Ecke.
3. Ausgabe public/data/ortho/: boden_h.webp (4096², Desktop ~0,48 m/px), boden_m.webp (2048², Handy),
   detail.webp (Detailkarte für Babylon: R = Graustufe der Grastextur um 0,5, G/A = Normale, B = Rauheit 0,5).

Aufruf: python3 -I tools/lux/import_ortho.py --tiles <ordner> [--fetch]
"""
import argparse, json, os, subprocess, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import luref  # noqa: E402

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ap = argparse.ArgumentParser()
ap.add_argument('--tiles', required=True)
ap.add_argument('--fetch', action='store_true')
ap.add_argument('--out', default=os.path.join(ROOT, 'public/data/ortho'))
A = ap.parse_args()

E0, N0, TS, PX, NI, NJ = 62976, 62208, 512, 2048, 5, 4   # Kachelraster in LUREF
URL = ('https://wms.geoportail.lu/opendata/service?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ortho_2025&STYLES='
       '&SRS=EPSG:2169&BBOX={e0},{n0},{e1},{n1}&WIDTH={px}&HEIGHT={px}&FORMAT=image/jpeg')
os.makedirs(A.tiles, exist_ok=True)
if A.fetch:
    for i in range(NI):
        for j in range(NJ):
            f = os.path.join(A.tiles, f'o_{i}_{j}.jpg')
            if os.path.exists(f) and os.path.getsize(f) > 0: continue
            e0, n0 = E0 + i * TS, N0 + j * TS
            subprocess.run(['curl', '-s', '-o', f, URL.format(e0=e0, n0=n0, e1=e0 + TS, n1=n0 + TS, px=PX)], check=True)

# Mosaik (Zeile 0 = Norden oben)
res = TS / PX
mos = Image.new('RGB', (NI * PX, NJ * PX))
for i in range(NI):
    for j in range(NJ):
        mos.paste(Image.open(os.path.join(A.tiles, f'o_{i}_{j}.jpg')).convert('RGB'), (i * PX, (NJ - 1 - j) * PX))
NTOP = N0 + NJ * TS

W = json.load(open(os.path.join(ROOT, 'public/data/world.json'))); T = W['terrain']
gx0, gz0 = T['x0'], T['z0']; gx1, gz1 = gx0 + T['step'] * (T['nx'] - 1), gz0 + T['step'] * (T['nz'] - 1)
os.makedirs(A.out, exist_ok=True)


def render(size):
    # Spiel-Pixel (u, v) -> Spiel (x, z) -> LUREF (affin eingepasst) -> Mosaik-Pixel
    us = np.array([0, size, 0, size], float); vs = np.array([0, 0, size, size], float)
    xs = gx0 + us / size * (gx1 - gx0); zs = gz0 + vs / size * (gz1 - gz0)
    E, N = luref.from_game(xs, zs); E = np.asarray(E); N = np.asarray(N)
    px = (E - E0) / res; py = (NTOP - N) / res
    M = np.stack([us, vs, np.ones(4)], 1)
    cx = np.linalg.lstsq(M, px, rcond=None)[0]; cy = np.linalg.lstsq(M, py, rcond=None)[0]
    # vorher auf ungefähr passende Größe verkleinern (weniger Treppen), dann affin abbilden
    k = max(1, int((gx1 - gx0) / size / res))
    src = mos.reduce(k) if k > 1 else mos
    return src.transform((size, size), Image.AFFINE, (cx[0] / k, cx[1] / k, cx[2] / k, cy[0] / k, cy[1] / k, cy[2] / k), resample=Image.BICUBIC)


def lift(im):
    """Schlagschatten aus dem Luftbild nehmen (das Spiel wirft eigene Schatten).
    Schattenmaske: dunkel und blaustichig (Schatten wird nur vom blauen Himmel beleuchtet). Dort je Farbkanal um das
    Verhältnis hell/Schatten anheben (höchstens 3-fach, Blau weniger → kein Lila), Rest-Farbstich zur Grau-Mitte ziehen.
    Nur dunkle Pixel werden angehoben – keine hellen Säume an Kanten. Danach leicht angehoben (Gamma 0,92)."""
    from PIL import ImageFilter
    a = np.asarray(im, np.float32); L = a.mean(2); br = a[:, :, 2] / (a.sum(2) + 1)
    sm = np.clip((110 - L) / 45, 0, 1) * np.clip((br - 0.33) / 0.04, 0, 1)
    sm = np.asarray(Image.fromarray((sm * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
    sm *= np.clip((125 - L) / 35, 0, 1)
    lit = (sm < 0.05) & (L > 70) & (L < 200); sh = sm > 0.8
    gr = a[lit].mean(0) / np.maximum(a[sh].mean(0), 1); g = gr * min(1, 3.0 / gr.max())
    print('Schatten:', round(float(sh.mean()) * 100, 1), '% · Gewinn je Kanal', np.round(g, 2))
    a = a * (1 + sm[:, :, None] * (g - 1))
    a = a + sm[:, :, None] * 0.3 * (a.mean(2, keepdims=True) - a)
    a = 255 * (np.clip(a, 0, 255) / 255) ** 0.92
    return Image.fromarray(a.astype(np.uint8))


for lv, size, q in (('h', 4096, 82), ('m', 2048, 80)):
    # Autos, Gullis und kleine Schatten aus dem Bild nehmen (aus Spielerhöhe wirken sie als dunkle Flecken):
    # Median über ~3 m, dann weich – übrig bleiben die Flächenfarben (Rasen, Schotter, Pflaster, Brache)
    from PIL import ImageFilter
    im = lift(render(size)).filter(ImageFilter.MedianFilter(7 if size >= 4096 else 3)).filter(ImageFilter.GaussianBlur(1.5 if size >= 4096 else 0.75)); fn = os.path.join(A.out, f'boden_{lv}.webp'); im.save(fn, 'WEBP', quality=q, method=6)
    print(fn, im.size, os.path.getsize(fn) // 1000, 'kB')

# Detailkarte aus der Gras-Textur (ambientCG Grass004, CC0): Graustufe um 0,5 zentriert, Normale aus der Normalenkarte
d = np.asarray(Image.open(os.path.join(ROOT, 'public/assets/tex/grass004_diff.webp')).convert('L').resize((512, 512), Image.LANCZOS), float) / 255
n = np.asarray(Image.open(os.path.join(ROOT, 'public/assets/tex/grass004_nor.webp')).convert('RGB').resize((512, 512), Image.LANCZOS), float) / 255
r = np.clip(0.5 + (d - d.mean()) * 0.9, 0, 1)
det = np.stack([r, n[:, :, 1], np.full_like(r, 0.5), n[:, :, 0]], 2)
fn = os.path.join(A.out, 'detail.webp'); Image.fromarray((det * 255).astype(np.uint8), 'RGBA').save(fn, 'WEBP', quality=85, lossless=False)
print(fn, os.path.getsize(fn) // 1000, 'kB')
