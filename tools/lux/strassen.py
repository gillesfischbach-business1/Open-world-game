#!/usr/bin/env python3
"""Straßen in world.json an die Wirklichkeit anpassen (Team Vermessung).

  python3 -I tools/lux/strassen.py bruecken   Brücken-Höhenversatz (Straßen, Gleise, Fußwege) aus dem LiDAR-Oberflächenmodell
                                              (MNS 2024, ACT, CC0): Fahrbahnhöhe = MNS entlang der Achse (Median quer ±1 m, längs
                                              geglättet), Versatz = Fahrbahn − Spielgelände. Nötig, weil das Gelände jetzt aus LiDAR kommt.
  python3 -I tools/lux/strassen.py breiten    Fahrbahnbreite je Straße aus Orthofoto + Geländemodell (Bordstein zu Bordstein),
                                              nur wo die Messung sicher und eindeutig ist (vergleich.road_profiles)
"""
import os, sys, json, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import luref, gelaende  # noqa: E402
WJ = os.path.join(ROOT, 'public/data/world.json')


def game_height(T):
    h = np.array(T['h'], float).reshape(T['nz'], T['nx']); ofs = T.get('ofs', 0)
    def f(x, z):
        fx = (np.asarray(x) - T['x0']) / T['step']; fz = (np.asarray(z) - T['z0']) / T['step']
        i = np.clip(np.floor(fx).astype(int), 0, T['nx'] - 2); j = np.clip(np.floor(fz).astype(int), 0, T['nz'] - 2)
        u = np.clip(fx - i, 0, 1); v = np.clip(fz - j, 0, 1)
        return (h[j, i] * (1 - u) + h[j, i + 1] * u) * (1 - v) + (h[j + 1, i] * (1 - u) + h[j + 1, i + 1] * u) * v + ofs
    return f


def deck_offsets(pts, H, mns, tr, bezug):
    """Höhenversatz je Punkt einer Brücke: MNS-Fahrbahn − Spielgelände, Enden auf 0, längs geglättet"""
    P = np.array(pts, float); n = len(P)
    if n < 2: return [0.0] * n
    d = np.diff(P, axis=0); L = np.hypot(d[:, 0], d[:, 1]) + 1e-9
    t = np.vstack([d[:1], d, d[-1:]]); t = (t[:-1] + t[1:]); t /= np.hypot(t[:, 0], t[:, 1])[:, None] + 1e-9
    nx, nz = -t[:, 1], t[:, 0]
    samp = []
    for o in (-1.0, -0.5, 0, 0.5, 1.0):
        E, N = luref.from_game(P[:, 0] + nx * o, P[:, 1] + nz * o); samp.append(gelaende.sample(mns, tr, E, N))
    deck = np.nanmedian(np.array(samp), 0) - bezug
    g = H(P[:, 0], P[:, 1])
    off = deck - g
    off = np.where(np.isfinite(off), off, 0)
    # Ausreißer (Fahrzeuge, Laternen) längs entfernen: gleitender Median über 5 Punkte, dann Mittel über 3
    k = 2; m = np.array([np.median(off[max(0, i - k):i + k + 1]) for i in range(n)])
    m = np.array([np.mean(m[max(0, i - 1):i + 2]) for i in range(n)])
    m = np.clip(m, 0, 30); m[0] = m[-1] = 0 if m[0] < 1.5 else m[0]
    if m[-1] < 1.5: m[-1] = 0
    return [round(float(v), 2) for v in m]


def bruecken():
    W = json.load(open(WJ)); T = W['terrain']; H = game_height(T); bezug = T.get('bezug', 291.0)
    xs, zs = [], []
    for r in W['roads'] + W['rail']:
        if r.get('br'): xs += r['p'][0::3]; zs += r['p'][1::3]
    for e in W['PA']:
        if len(e) > 2 and e[2].get('br'): xs += e[1][0::2]; zs += e[1][1::2]
    cs = [luref.from_game(x, z) for x in (min(xs) - 10, max(xs) + 10) for z in (min(zs) - 10, max(zs) + 10)]
    gelaende.MNT, keep = gelaende.MNT.replace('MNT_Lidar2024', 'MNS_Lidar2024'), gelaende.MNT
    try: mns, tr = gelaende.read_mnt(math.floor(min(c[0] for c in cs)), math.floor(min(c[1] for c in cs)), math.ceil(max(c[0] for c in cs)), math.ceil(max(c[1] for c in cs)), 0.5)
    finally: gelaende.MNT = keep
    ch = []
    for r in W['roads'] + W['rail']:
        if not r.get('br'): continue
        p = r['p']; pts = [(p[i], p[i + 1]) for i in range(0, len(p) - 2, 3)]; old = p[2::3]
        new = deck_offsets(pts, H, mns, tr, bezug)
        for k, v in enumerate(new): p[3 * k + 2] = v
        ch.append(max(abs(a - b) for a, b in zip(old, new)))
    for e in W['PA']:
        if len(e) > 2 and e[2].get('br'):
            f = e[1]; pts = [(f[i], f[i + 1]) for i in range(0, len(f) - 1, 2)]; e[2]['o'] = deck_offsets(pts, H, mns, tr, bezug)
    json.dump(W, open(WJ, 'w'), separators=(',', ':'), ensure_ascii=False)
    print(f'{len(ch)} Straßen-/Gleisbrücken neu, größte Änderung je Brücke: Median {np.median(ch):.2f} m, max {max(ch):.2f} m')


def messen(W, tile=250):
    """alle Straßen kachelweise messen (speichersparend) → {road_idx: [Stücke]}"""
    import vergleich as V
    A = W['area']; res = {}
    for x0 in np.arange(A['x0'], A['x1'], tile):
        for z0 in np.arange(A['z0'], A['z1'], tile):
            for c in V.road_profiles(W, x0, z0, x0 + tile, z0 + tile):
                res.setdefault(c['i'], []).append(c)
    return res


def modell(r):
    """geschätzte halbe Fahrbahnbreite ohne Messung (an den gemessenen Belval-Straßen geeicht, siehe breiten())"""
    ln = r['ln'] if isinstance(r['ln'], (int, float)) else 2
    return K.get((r['t'], min(3, int(ln)), r['ow']), K.get((r['t'], min(3, int(ln))), None))


K = {}


def breiten():
    W = json.load(open(WJ)); import ortho
    cf = os.path.join(ortho.CACHE, 'strassen_messung.json')
    if os.path.exists(cf) and 'neu' not in sys.argv: M = {int(k): v for k, v in json.load(open(cf)).items()}
    else: M = messen(W); os.makedirs(ortho.CACHE, exist_ok=True); json.dump(M, open(cf, 'w'))
    meas = {}
    for ri, cs in M.items():
        ok = [c for c in cs if c['ok']]
        if len(ok) < 3: continue
        o = np.array([c['versatz'] for c in ok]); w = np.array([c['breite'] for c in ok])
        if abs(np.median(o)) > 1.25 or np.subtract(*np.percentile(w, [75, 25])) > 1.5: continue
        meas[ri] = float(np.median(w))
    # Eichung: gemessene Breite je (Art, Spuren, Einbahn) → Median
    grp = {}
    for ri, w in meas.items():
        r = W['roads'][ri]; ln = r['ln'] if isinstance(r['ln'], (int, float)) else 2
        grp.setdefault((r['t'], min(3, int(ln)), r['ow']), []).append(w)
    print('Eichung (Art, Spuren, Einbahn): Anzahl, gemessene Breite Median, bisher')
    for k, l in sorted(grp.items()):
        old = [2 * max(2.2, W['roads'][ri]['hw']) for ri in meas if (W['roads'][ri]['t'], min(3, int(W['roads'][ri]['ln'] if isinstance(W['roads'][ri]['ln'], (int, float)) else 2)), W['roads'][ri]['ow']) == k]
        print(f'  {k}: {len(l)}, {np.median(l):.2f} m, bisher {np.median(old):.2f} m')
        if len(l) >= 4 and k[0] != 's': K[k] = float(np.median(l)) / 2  # Zufahrten: gemessen nur breite Parkplatz-Gassen → nicht verallgemeinern
    n_m = n_k = 0; ch = []
    for ri, r in enumerate(W['roads']):
        if r.get('tu'): continue
        old = r['hw']
        if ri in meas: new = float(np.clip(meas[ri] / 2, old * 0.75, old * 1.8)); n_m += 1
        else:
            k = modell(r)
            if k is None: continue
            new = float(np.clip(k, old * 0.85, old * 1.35)); n_k += 1
        if abs(new - old) > 0.2: r['hw'] = round(new, 2); ch.append(new - old)
    W.setdefault('vermessung', {})['breiten'] = f'{n_m} Straßen gemessen (Orthofoto 2025 + LiDAR-MNT 2024), {n_k} geeicht geschätzt; tools/lux/strassen.py'
    json.dump(W, open(WJ, 'w'), separators=(',', ':'), ensure_ascii=False)
    print(f'{n_m} Straßenabschnitte gemessen, {n_k} nach Eichung; geändert {len(ch)}, halbe Breite Median {np.median(ch):+.2f} m')


if __name__ == '__main__':
    if sys.argv[1:2] == ['breiten']: breiten(); sys.exit()
    a = sys.argv[1:]
    if a and a[0] == 'bruecken': bruecken()
    else: print(__doc__)
