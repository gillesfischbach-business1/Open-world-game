#!/usr/bin/env python3
"""Gemeinsame Umrechnung LUREF (EPSG:2169, Luxemburger Landeskoordinaten) <-> Spielrahmen von Lëtz Adventures.

Spielrahmen: Meter, x = Osten, z = Süden, y = oben. Er ist genau so definiert wie in tools/osm/import_osm.py
(to_xy): WGS84-Länge/Breite -> örtliche Plattkarte um origin (Kugelradius 6378137 m, cos(lat0)) + origin.dx/dz + SHIFT.
Dadurch liegen OSM-Daten aus world.json und LUREF-Daten (LOD2-Gebäude, Orthofoto, LiDAR) im selben Rahmen.

Genau:   to_game(E, N) / from_game(x, z)        (braucht pyproj: pip install pyproj)
Schnell: AFFINE (6 Zahlen, an 2,5 km x 2,5 km eingepasst) – für TypeScript/ohne pyproj; Restfehler siehe `python3 -I luref.py`.

Aufruf als Programm: druckt Affin-Koeffizienten, Restfehler und einen Kontrollpunkt (Bahnhof Belval-Université).
"""
import math

# ---- Spielrahmen (aus public/data/world.json "origin" und tools/osm/import_osm.py SHIFT) ----
LAT0, LON0, DX, DZ = 49.49953, 5.94629, -14.0, -4.0
SHIFT = (27.85, 8.20)
R = 6378137.0
COS0 = math.cos(LAT0 * math.pi / 180)


def ll_to_game(lat, lon):
    """WGS84 -> Spiel (identisch zu import_osm.py to_xy)"""
    return ((lon - LON0) * math.pi / 180 * R * COS0 + DX + SHIFT[0], -(lat - LAT0) * math.pi / 180 * R + DZ + SHIFT[1])


def game_to_ll(x, z):
    lon = LON0 + (x - DX - SHIFT[0]) / (R * COS0) * 180 / math.pi
    lat = LAT0 - (z - DZ - SHIFT[1]) / R * 180 / math.pi
    return lat, lon


_T = {}
def _tr(inv=False):
    if inv not in _T:
        from pyproj import Transformer
        _T[inv] = Transformer.from_crs('EPSG:4326', 'EPSG:2169', always_xy=True) if inv else Transformer.from_crs('EPSG:2169', 'EPSG:4326', always_xy=True)
    return _T[inv]


def to_game(E, N):
    """LUREF (Rechtswert E, Hochwert N) -> Spiel (x, z). Nimmt Zahlen oder numpy-Felder."""
    lon, lat = _tr().transform(E, N)
    try:
        import numpy as np
        lat = np.asarray(lat); lon = np.asarray(lon)
    except ImportError:
        pass
    return ((lon - LON0) * math.pi / 180 * R * COS0 + DX + SHIFT[0], -(lat - LAT0) * math.pi / 180 * R + DZ + SHIFT[1])


def from_game(x, z):
    """Spiel (x, z) -> LUREF (E, N)"""
    lat, lon = game_to_ll(x, z)
    return _tr(True).transform(lon, lat)


# Affine Näherung x = a*E + b*N + c, z = d*E + e*N + f (E, N relativ zu E0, N0); mit fit_affine() erzeugt
E0, N0 = 66000.0, 63000.0
AFFINE = None


def fit_affine(x0=-1000, z0=-1400, x1=1200, z1=700, step=100):
    import numpy as np
    xs, zs = np.meshgrid(np.arange(x0, x1 + 1, step), np.arange(z0, z1 + 1, step))
    xs = xs.ravel().astype(float); zs = zs.ravel().astype(float)
    E, N = from_game(xs, zs); E = np.asarray(E) - E0; N = np.asarray(N) - N0
    A = np.stack([E, N, np.ones_like(E)], 1)
    cx = np.linalg.lstsq(A, xs, rcond=None)[0]; cz = np.linalg.lstsq(A, zs, rcond=None)[0]
    res = np.hypot(A @ cx - xs, A @ cz - zs)
    return [*cx, *cz], float(res.max())


def to_game_affine(E, N, C=None):
    a, b, c, d, e, f = C or AFFINE
    E = E - E0; N = N - N0
    return a * E + b * N + c, d * E + e * N + f


if __name__ == '__main__':
    C, err = fit_affine()
    print('AFFINE =', [round(v, 10) for v in C], f'# größter Restfehler {err * 100:.1f} cm im Spielgebiet')
    # Kontrollpunkt: Bahnhof-Ursprung (origin ohne dx/dz) in LUREF
    E, N = from_game(DX + SHIFT[0], DZ + SHIFT[1])
    print(f'origin lat/lon {LAT0},{LON0} -> LUREF E={E:.2f} N={N:.2f}')
