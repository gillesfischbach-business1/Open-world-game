#!/usr/bin/env python3
"""Offizielles Orthofoto (ACT Luxembourg, CC0) für das Spielgebiet holen und in den Spielrahmen umrechnen.

Quelle: WMS https://wms.geoportail.lu/opendata/service, Ebene ortho_2025 (Sommer 2025) – data.public.lu
„Orthophoto officielle du Grand-Duché de Luxembourg, édition été 2025“, Lizenz CC0.
Achtung: WMS 1.3.0 erwartet bei EPSG:2169 die Achsen (Nord, Ost) – hier wird 1.1.1 mit (Ost, Nord) benutzt.

Kacheln (500 m, 0,25 m/px) landen im Zwischenspeicher (Ordner per --cache oder Umgebungsvariable LUX_CACHE).

Als Modul:  game_image(x0, z0, x1, z1, mpp) -> numpy-Bild (Zeilen = z nach Süden, Spalten = x nach Osten), also „Norden oben“.
Als Programm:
  python3 -I tools/lux/ortho.py holen                       # ganzes Spielgebiet laden
  python3 -I tools/lux/ortho.py bild x0 z0 x1 z1 mpp out.png  # Ausschnitt im Spielrahmen
"""
import os, sys, math, urllib.request, io
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import luref  # noqa: E402

WMS = 'https://wms.geoportail.lu/opendata/service'
LAYER = os.environ.get('LUX_ORTHO', 'ortho_2025')
TILE_M = 500.0          # Kachelgröße in Metern
TILE_PX = 2000          # 0,25 m/px
CACHE = os.environ.get('LUX_CACHE', os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cache'))


def tile_path(i, j):
    return os.path.join(CACHE, LAYER, f'{i}_{j}.jpg')


def fetch_tile(i, j):
    """Kachel (i, j) = LUREF-Ausschnitt [i*500, (i+1)*500] x [j*500, (j+1)*500] holen (mit Zwischenspeicher)"""
    p = tile_path(i, j)
    if os.path.exists(p) and os.path.getsize(p) > 1000: return p
    os.makedirs(os.path.dirname(p), exist_ok=True)
    E0, N0 = i * TILE_M, j * TILE_M
    url = (f'{WMS}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS={LAYER}&STYLES=&SRS=EPSG:2169'
           f'&BBOX={E0},{N0},{E0 + TILE_M},{N0 + TILE_M}&WIDTH={TILE_PX}&HEIGHT={TILE_PX}&FORMAT=image/jpeg')
    for _ in range(3):
        try:
            d = urllib.request.urlopen(url, timeout=120).read()
            Image.open(io.BytesIO(d)).verify()
            open(p, 'wb').write(d); return p
        except Exception as e:  # noqa: BLE001 – erneut versuchen
            err = e
    raise RuntimeError(f'Orthofoto-Kachel {i},{j}: {err}')


_tiles = {}
def _tile(i, j):
    if (i, j) not in _tiles:
        _tiles[(i, j)] = np.asarray(Image.open(fetch_tile(i, j)).convert('RGB'))
        if len(_tiles) > 12: _tiles.pop(next(iter(_tiles)))
    return _tiles[(i, j)]


def sample_luref(E, N):
    """Farbe an LUREF-Punkten (numpy-Felder) bilinear aus den Kacheln"""
    E = np.asarray(E, float); N = np.asarray(N, float)
    out = np.zeros(E.shape + (3,), np.float32)
    px = TILE_M / TILE_PX
    ti = np.floor(E / TILE_M).astype(int); tj = np.floor(N / TILE_M).astype(int)
    for i, j in set(zip(ti.ravel().tolist(), tj.ravel().tolist())):
        m = (ti == i) & (tj == j); img = _tile(i, j).astype(np.float32)
        # Pixelmitte: Spalte c bei E0 + (c+0,5)*px, Zeile r bei N1 - (r+0,5)*px
        c = (E[m] - i * TILE_M) / px - 0.5; r = ((j + 1) * TILE_M - N[m]) / px - 0.5
        c0 = np.clip(np.floor(c).astype(int), 0, TILE_PX - 2); r0 = np.clip(np.floor(r).astype(int), 0, TILE_PX - 2)
        fc = np.clip(c - c0, 0, 1)[:, None]; fr = np.clip(r - r0, 0, 1)[:, None]
        out[m] = (img[r0, c0] * (1 - fc) + img[r0, c0 + 1] * fc) * (1 - fr) + (img[r0 + 1, c0] * (1 - fc) + img[r0 + 1, c0 + 1] * fc) * fr
    return out


def game_grid_to_luref(x0, z0, x1, z1, mpp):
    """LUREF-Koordinaten der Pixelmitten eines Spiel-Ausschnitts (genau über pyproj, auf grobem Gitter + bilinear)"""
    W = int(round((x1 - x0) / mpp)); H = int(round((z1 - z0) / mpp))
    xs = x0 + (np.arange(W) + 0.5) * mpp; zs = z0 + (np.arange(H) + 0.5) * mpp
    # grobes Gitter alle ~25 m, dazwischen linear (Abweichung < 1 mm)
    gx = np.linspace(xs[0], xs[-1], max(2, int((xs[-1] - xs[0]) / 25) + 2)); gz = np.linspace(zs[0], zs[-1], max(2, int((zs[-1] - zs[0]) / 25) + 2))
    GX, GZ = np.meshgrid(gx, gz); E, N = luref.from_game(GX, GZ); E = np.asarray(E); N = np.asarray(N)
    def interp(G):
        a = np.array([np.interp(xs, gx, row) for row in G])          # entlang x
        return np.array([np.interp(zs, gz, a[:, k]) for k in range(W)]).T  # entlang z
    return interp(E), interp(N)


def game_image(x0, z0, x1, z1, mpp):
    """Orthofoto als Bild im Spielrahmen: Zeile k = z0 + (k+0,5)*mpp, Spalte i = x0 + (i+0,5)*mpp (Norden oben)"""
    E, N = game_grid_to_luref(x0, z0, x1, z1, mpp)
    if mpp > 0.3:  # gröber als die Kacheln: vorher mitteln (gegen Flimmern)
        k = int(round(mpp / 0.25)); sub = []
        for a in range(k):
            for b in range(k):
                sub.append(sample_luref(E + ((a + 0.5) / k - 0.5) * mpp, N - ((b + 0.5) / k - 0.5) * mpp))
        return np.clip(np.mean(sub, 0), 0, 255).astype(np.uint8)
    return np.clip(sample_luref(E, N), 0, 255).astype(np.uint8)


def fetch_area(margin=60):
    import json
    W = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/data/world.json')))
    A = W['area']; Es, Ns = [], []
    for x in (A['x0'] - margin, A['x1'] + margin):
        for z in (A['z0'] - margin, A['z1'] + margin):
            E, N = luref.from_game(x, z); Es.append(E); Ns.append(N)
    I = range(int(min(Es) // TILE_M), int(max(Es) // TILE_M) + 1); J = range(int(min(Ns) // TILE_M), int(max(Ns) // TILE_M) + 1)
    n = 0
    for i in I:
        for j in J: fetch_tile(i, j); n += 1
    print(f'{n} Kacheln ({LAYER}) in {os.path.join(CACHE, LAYER)}')


if __name__ == '__main__':
    a = sys.argv[1:]
    if '--cache' in a: k = a.index('--cache'); CACHE = a[k + 1]; del a[k:k + 2]
    if a and a[0] == 'holen': fetch_area()
    elif a and a[0] == 'bild':
        x0, z0, x1, z1, mpp = map(float, a[1:6])
        Image.fromarray(game_image(x0, z0, x1, z1, mpp)).save(a[6]); print('gespeichert', a[6])
    else: print(__doc__)
