#!/usr/bin/env python3
"""Gelände prüfen/erneuern mit dem LiDAR-Geländemodell 2024 (MNT 50 cm, ACT Luxembourg, data.public.lu, CC0).

Die MNT-Datei (40 GB, Cloud-optimiertes GeoTIFF) wird nicht geladen, sondern nur der Belval-Ausschnitt per HTTP-Bereichsabfrage gelesen.
  python3 -I tools/lux/gelaende.py pruefen            # Spielgelände ↔ LiDAR: Höhenabweichung und waagerechter Versatz
  python3 -I tools/lux/gelaende.py schreiben [step]   # world.json terrain.h aus LiDAR neu (gleiche Höhenbezugsebene wie bisher)
Spielhöhe y = Höhe über NN − Bezug (terrain.ofs bleibt; Bezug wird so gewählt, dass das Mittel gleich bleibt).
"""
import os, sys, json, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import luref  # noqa: E402

MNT = '/vsicurl/https://download.data.public.lu/resources/bd-l-lidar2024-releve-3d-du-territoire-luxembourgeois/20241223-093912/MNT_Lidar2024.tif'
WJ = os.path.join(ROOT, 'public/data/world.json')


def read_mnt(E0, N0, E1, N1, res):
    """MNT-Ausschnitt mit Auflösung res (m) → (Feld, Transformation). Nutzt die Übersichten der COG-Datei."""
    import rasterio
    from rasterio.windows import from_bounds
    from rasterio.enums import Resampling
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif'):
        with rasterio.open(MNT) as s:
            w = from_bounds(E0, N0, E1, N1, s.transform)
            H = int(round((N1 - N0) / res)); Wd = int(round((E1 - E0) / res))
            a = s.read(1, window=w, out_shape=(H, Wd), resampling=Resampling.average if res > 0.5 else Resampling.bilinear, masked=True)
    return np.ma.filled(a.astype(np.float64), np.nan), (E0, N1, res)


def sample(arr, tr, E, N):
    E0, N1, res = tr
    c = (np.asarray(E) - E0) / res - 0.5; r = (N1 - np.asarray(N)) / res - 0.5
    c0 = np.clip(np.floor(c).astype(int), 0, arr.shape[1] - 2); r0 = np.clip(np.floor(r).astype(int), 0, arr.shape[0] - 2)
    fc = np.clip(c - c0, 0, 1); fr = np.clip(r - r0, 0, 1)
    return (arr[r0, c0] * (1 - fc) + arr[r0, c0 + 1] * fc) * (1 - fr) + (arr[r0 + 1, c0] * (1 - fc) + arr[r0 + 1, c0 + 1] * fc) * fr


def area_mnt(W, res=2.0, margin=40):
    A = W['area']; cs = [luref.from_game(x, z) for x in (A['x0'] - margin, A['x1'] + margin) for z in (A['z0'] - margin, A['z1'] + margin)]
    E0 = math.floor(min(c[0] for c in cs)); N0 = math.floor(min(c[1] for c in cs)); E1 = math.ceil(max(c[0] for c in cs)); N1 = math.ceil(max(c[1] for c in cs))
    return read_mnt(E0, N0, E1, N1, res)


def game_grid(W):
    T = W['terrain']; xs = T['x0'] + np.arange(T['nx']) * T['step']; zs = T['z0'] + np.arange(T['nz']) * T['step']
    X, Z = np.meshgrid(xs, zs); h = np.array(T['h'], float).reshape(T['nz'], T['nx']) + T.get('ofs', 0)
    return X, Z, h


def pruefen():
    W = json.load(open(WJ)); arr, tr = area_mnt(W)
    X, Z, h = game_grid(W)
    best = None
    for dx in range(-40, 41, 4):
        for dz in range(-40, 41, 4):
            E, N = luref.from_game(X + dx, Z + dz); m = sample(arr, tr, E, N); d = m - h
            ok = np.isfinite(d); s = float(np.std(d[ok]))
            if best is None or s < best[0]: best = (s, dx, dz, float(np.mean(d[ok])))
    s, bx, bz, mean = best
    for dx in np.arange(bx - 4, bx + 4.01, 0.5):
        for dz in np.arange(bz - 4, bz + 4.01, 0.5):
            E, N = luref.from_game(X + dx, Z + dz); d = sample(arr, tr, E, N) - h; ok = np.isfinite(d); s2 = float(np.std(d[ok]))
            if s2 < best[0]: best = (s2, float(dx), float(dz), float(np.mean(d[ok])))
    E, N = luref.from_game(X, Z); d0 = sample(arr, tr, E, N) - h; ok = np.isfinite(d0)
    r = d0[ok] - np.mean(d0[ok])
    print(f'ohne Versatz: Bezug (NN − Spiel) {np.mean(d0[ok]):.2f} m, Streuung {np.std(d0[ok]):.2f} m, 95 % |Abw.| {np.percentile(np.abs(r), 95):.2f} m, max {np.abs(r).max():.1f} m')
    print(f'bester waagerechter Versatz des Spielgeländes: dx {best[1]:+.1f} m, dz {best[2]:+.1f} m → Streuung {best[0]:.2f} m')
    return d0


BEZUG = 291.0  # Spielhöhe 0 = 291 m über NN (bisheriges Mittel, damit Orte/Höhen im Mittel bleiben)


def fill(off, bad, it=800):
    """fehlende Werte (bad) glatt aus den Nachbarn ergänzen (Laplace-Glättung)"""
    off = np.where(bad, 0.0, off); known = ~bad
    if known.any(): off[bad] = np.mean(off[known])
    for _ in range(it):
        p = np.pad(off, 1, mode='edge'); avg = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4
        off = np.where(bad, avg, off)
    return off


def schreiben():
    """terrain.h aus LiDAR. Unter Gebäuden und außerhalb Luxemburgs (Frankreich: kein LiDAR) wird der Unterschied
    zum bisherigen Gelände glatt ergänzt – keine Stufen an der Grenze, Gebäude stehen auf dem umgebenden Boden."""
    W = json.load(open(WJ)); T = W['terrain']; arr, tr = area_mnt(W, res=2.0)
    X, Z, h = game_grid(W); ofs = T.get('ofs', 0)
    E, N = luref.from_game(X, Z); m = sample(arr, tr, E, N)
    bad = ~np.isfinite(m)
    # Knoten in Gebäuden (Keller, Tiefgaragen-Rampen, Lücken im Bodenmodell) nicht verwenden
    inb = np.zeros_like(bad)
    for b in W['B']:
        f = b[3]
        if not f or len(f) < 6: continue
        xs = np.array(f[0::2]); zs = np.array(f[1::2])
        i0 = max(0, int((xs.min() - T['x0']) // T['step'])); i1 = min(T['nx'] - 1, int((xs.max() - T['x0']) // T['step']) + 1)
        j0 = max(0, int((zs.min() - T['z0']) // T['step'])); j1 = min(T['nz'] - 1, int((zs.max() - T['z0']) // T['step']) + 1)
        for j in range(j0, j1 + 1):
            for i in range(i0, i1 + 1):
                if pip(X[j, i], Z[j, i], xs, zs): inb[j, i] = True
    off = fill(np.where(bad | inb, 0, m - BEZUG - h), bad | inb)
    new = h + off - ofs
    old = h - ofs
    T['h'] = [round(float(v), 2) for v in new.ravel()]
    T['src'] = f'LiDAR 2024 MNT 50 cm (ACT Luxembourg, CC0) an den {T["step"]}-m-Knoten (2-m-Mittel); Spielhöhe y = Höhe über NN − {BEZUG} m; Frankreich/unter Gebäuden glatt ergänzt'
    T['bezug'] = BEZUG
    json.dump(W, open(WJ, 'w'), separators=(',', ':'), ensure_ascii=False)
    d = np.abs(new - old)
    print(f'Gelände neu: {(~bad).sum()} Knoten aus LiDAR, {inb.sum()} unter Gebäuden, {bad.sum()} ohne LiDAR (Frankreich); Änderung Median {np.median(d):.2f} m, 95 % {np.percentile(d, 95):.2f} m, max {d.max():.2f} m')


def pip(x, z, xs, zs):
    c = False; j = len(xs) - 1
    for i in range(len(xs)):
        if (zs[i] > z) != (zs[j] > z) and x < (xs[j] - xs[i]) * (z - zs[i]) / (zs[j] - zs[i]) + xs[i]: c = not c
        j = i
    return c


if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == 'pruefen': pruefen()
    elif a and a[0] == 'schreiben': schreiben()
    else: print(__doc__)
