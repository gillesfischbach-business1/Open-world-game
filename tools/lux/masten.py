#!/usr/bin/env python3
"""Straßenlaternen, Ampel- und Schildermasten aus der LiDAR-Punktwolke 2024 (ACT Luxembourg, data.public.lu, CC0).

Die Punktwolke ist in 500-m-Kacheln (LAZ) in ZIP-Dateien zu je 9 Kacheln verpackt (unkomprimiert gespeichert).
Je Kachel wird nur deren Bereich der ZIP-Datei geladen (HTTP-Bereichsabfrage), verarbeitet und wieder gelöscht.
Verwendet nur Klasse 1 („Autre“): dort liegen Masten, Schilder, Autos, Zäune …

Erkennung: Punkte 1,2–14 m über Boden (Boden = LiDAR-MNT) in 0,5-m-Zellen; zusammenhängende Gruppen mit kleinem Grundriss
(≤ 3,2 m), die hoch hinaufreichen (≥ 3,5 m) und auch unten Punkte haben (Mast statt Vordach) → Mast.
Laterne: Spitze ≥ 6,5 m; Richtung des Auslegers = vom untersten zum obersten Punkt-Schwerpunkt.

Ausgabe public/data/masten.json: { src, f: ["x","z","h","yaw","k"], d: [...] } – k: 0 Laterne (≥ 6,5 m), 1 kleiner Mast 3,5–6,5 m
yaw: Richtung des Auslegers im Spielrahmen (atan2(dx, dz)), NaN-frei: 0 wenn unbestimmt.

Aufruf: python3 -I tools/lux/masten.py <arbeitsordner> [public/data/masten.json]
"""
import os, sys, json, math, zipfile, struct, urllib.request
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import luref, gelaende  # noqa: E402

WORK = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'public/data/masten.json')
TA = 'https://download.data.public.lu/resources/lidar-2024-releve-3d-du-territoire-luxembourgeois/20250117-095958/lidar2024-ta.gpkg'
os.makedirs(WORK, exist_ok=True)


class HttpRange:
    def __init__(self, url):
        r = urllib.request.urlopen(urllib.request.Request(url, method='HEAD')); self.url = r.url; self.size = int(r.headers['Content-Length']); self.pos = 0
    def seekable(self): return True
    def tell(self): return self.pos
    def seek(self, o, w=0): self.pos = o if w == 0 else self.pos + o if w == 1 else self.size + o; return self.pos
    def read(self, n=-1):
        if n < 0: n = self.size - self.pos
        if n <= 0: return b''
        e = min(self.size, self.pos + n) - 1
        d = urllib.request.urlopen(urllib.request.Request(self.url, headers={'Range': f'bytes={self.pos}-{e}'})).read(); self.pos += len(d); return d


def fetch_member(url, name, dest):
    """eine unkomprimiert gespeicherte Datei aus einer entfernten ZIP-Datei holen"""
    f = HttpRange(url); z = zipfile.ZipFile(f); info = next(i for i in z.infolist() if i.filename.split('/')[-1] == name)  # teils in Unterordner
    if info.compress_type != 0:  # komprimiert: über zipfile entpacken (liest stückweise per Bereichsabfrage)
        with z.open(info) as src, open(dest, 'wb') as o:
            while True:
                b = src.read(1 << 23)
                if not b: break
                o.write(b)
        return dest
    f.seek(info.header_offset); hdr = f.read(30); nl, el = struct.unpack('<HH', hdr[26:30]); start = info.header_offset + 30 + nl + el
    req = urllib.request.Request(f.url, headers={'Range': f'bytes={start}-{start + info.file_size - 1}'})
    with urllib.request.urlopen(req) as r, open(dest, 'wb') as o:
        while True:
            b = r.read(1 << 22)
            if not b: break
            o.write(b)
    return dest


def tiles_for_area(W):
    import warnings; warnings.filterwarnings('ignore')
    import pyogrio
    p = os.path.join(WORK, 'ta.gpkg')
    if not os.path.exists(p): urllib.request.urlretrieve(TA, p)
    A = W['area']; cs = [luref.from_game(x, z) for x in (A['x0'], A['x1']) for z in (A['z0'], A['z1'])]
    bb = (min(c[0] for c in cs), min(c[1] for c in cs), max(c[0] for c in cs), max(c[1] for c in cs))
    meta, _, _, fields = pyogrio.raw.read(p, bbox=bb, read_geometry=False)
    F = dict(zip(meta['fields'], fields))
    return [(f, l) for f, l in zip(F['Fichier'], F['DownloadLink'])], bb


def detect(laz, mnt, tr, ndsm=None):
    import laspy
    pts = []
    with laspy.open(laz) as r:
        for ch in r.chunk_iterator(2_000_000):
            m = np.asarray(ch.classification) == 1
            if not m.any(): continue
            x = np.asarray(ch.x)[m]; y = np.asarray(ch.y)[m]; z = np.asarray(ch.z)[m]
            g = gelaende.sample(mnt, tr, x, y); hag = z - g
            k = (hag > 1.2) & (hag < 14) & np.isfinite(hag)
            pts.append(np.stack([x[k], y[k], hag[k]], 1))
    if not pts: return []
    P = np.concatenate(pts)
    # 0,5-m-Zellen, zusammenhängende Gruppen (8er-Nachbarschaft)
    ci = np.floor(P[:, 0] / 0.5).astype(np.int64); cj = np.floor(P[:, 1] / 0.5).astype(np.int64)
    cells = {}
    for n, key in enumerate(zip(ci.tolist(), cj.tolist())): cells.setdefault(key, []).append(n)
    seen = set(); out = []
    for key in cells:
        if key in seen: continue
        stack = [key]; seen.add(key); comp = []
        while stack:
            c = stack.pop(); comp.append(c)
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    nb = (c[0] + di, c[1] + dj)
                    if nb in cells and nb not in seen: seen.add(nb); stack.append(nb)
            if len(comp) > 80: break
        if len(comp) > 40: continue                                   # zu groß: Vordach, Zaun, Auto-Reihe …
        idx = [n for c in comp for n in cells[c]]; Q = P[idx]
        ext = max(Q[:, 0].max() - Q[:, 0].min(), Q[:, 1].max() - Q[:, 1].min())
        top = Q[:, 2].max(); low = Q[:, 2].min()
        if ext > 3.2 or top < 3.5 or top - low < 2.0 or len(Q) < 4: continue
        # Mastfuß: Punkte im unteren Drittel – Schwerpunkt; Kopf: Punkte im obersten Meter
        lo = Q[Q[:, 2] < low + max(1.0, (top - low) / 3)]; hi = Q[Q[:, 2] > top - 1.0]
        bx, by = lo[:, 0].mean(), lo[:, 1].mean(); hx, hy = hi[:, 0].mean(), hi[:, 1].mean()
        # unter dem Mast freier Boden (Oberflächenmodell ohne Klasse 1 ≈ Gelände): nicht auf Dächern, Balkonen, in Bäumen
        if ndsm is not None:
            rr = np.linspace(-1.0, 1.0, 5); gx, gy = np.meshgrid(rr, rr)
            v = gelaende.sample(ndsm, tr, bx + gx.ravel(), by + gy.ravel())
            if not np.all(np.isfinite(v)) or np.max(v) > 1.5: continue
        out.append((float(bx), float(by), float(top), float(hx - bx), float(hy - by)))
    return out


def main():
    W = json.load(open(os.path.join(ROOT, 'public/data/world.json')))
    tiles, bb = tiles_for_area(W)
    box = (math.floor(bb[0]) - 10, math.floor(bb[1]) - 10, math.ceil(bb[2]) + 10, math.ceil(bb[3]) + 10)
    mnt, tr = gelaende.read_mnt(*box, 0.5)
    keep = gelaende.MNT; gelaende.MNT = keep.replace('MNT_Lidar2024', 'MNS_Lidar2024')
    try: mns, _ = gelaende.read_mnt(*box, 0.5)
    finally: gelaende.MNT = keep
    ndsm = (mns - mnt).astype(np.float32); del mns
    found = []
    for name, link in tiles:
        done = os.path.join(WORK, name + '.json')
        if os.path.exists(done): found += json.load(open(done)); continue
        laz = os.path.join(WORK, name + '.laz')
        print('Kachel', name, flush=True)
        fetch_member(link, name + '.laz', laz)
        res = detect(laz, mnt, tr, ndsm); os.remove(laz)
        json.dump(res, open(done, 'w')); found += res
        print(f'  {len(res)} Masten', flush=True)
    A = W['area']; d = []; n0 = n1 = 0
    # Fahrleitungsmasten der Bahn ausschließen (≤ 5 m von einem Gleis)
    rails = []
    for r in W['rail']:
        p = r['p']; rails += [(p[i], p[i + 1], p[i + 3], p[i + 4]) for i in range(0, len(p) - 5, 3)]
    R = np.array(rails) if rails else np.zeros((0, 4))
    def near_rail(x, z):
        if not len(R): return False
        ax, az, bx, bz = R.T; dx, dz = bx - ax, bz - az; L2 = dx * dx + dz * dz + 1e-9
        t = np.clip(((x - ax) * dx + (z - az) * dz) / L2, 0, 1)
        return bool(np.min(np.hypot(ax + dx * t - x, az + dz * t - z)) < 5.0)
    nb = 0
    for bx, by, top, ex, ey in found:
        x, z = luref.to_game(bx, by); x = float(x); z = float(z)
        if not (A['x0'] < x < A['x1'] and A['z0'] < z < A['z1']): continue
        if near_rail(x, z): nb += 1; continue
        hx, hz = luref.to_game(bx + ex, by + ey); dx, dz = float(hx) - x, float(hz) - z
        yaw = math.atan2(dx, dz) if math.hypot(dx, dz) > 0.4 else 0.0
        k = 0 if top >= 6.5 else 1; n0 += k == 0; n1 += k == 1
        d += [round(x, 2), round(z, 2), round(top, 1), round(yaw, 2), k]
    json.dump({'src': 'LiDAR 2024 Punktwolke Klasse 1, ACT Luxembourg (data.public.lu, CC0); tools/lux/masten.py', 'f': ['x', 'z', 'h', 'yaw', 'k'], 'd': d},
              open(OUT, 'w'), separators=(',', ':'))
    print(f'{n0} Laternen/hohe Masten, {n1} kleine Masten → {OUT} (Bahnmasten ausgelassen: {nb})')


if __name__ == '__main__':
    main()
