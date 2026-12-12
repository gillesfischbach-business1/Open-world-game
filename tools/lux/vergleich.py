#!/usr/bin/env python3
"""Vergleich Spiel (Draufsicht) ↔ Orthofoto (ACT Luxembourg 2025, CC0) mit Versatz-Messung.

Eingabe: bereiche.json von tools/lux/vergleich.mjs (Bilder spiel_<bereich>.png, Ausschnitt im Spielrahmen, Meter/Pixel).
Ausgabe (gleicher Ordner):
  vergleich_<bereich>.jpg   Orthofoto | Spiel | Überblendung | Orthofoto mit Spiel-Kanten (rot)
  messung.json, messung.md  Tabelle je Bereich
Messungen:
  1. Bild-Versatz: Phasenkorrelation der Kantenbilder (Spiel ↔ Foto) in 60-m-Feldern → Median-Versatz in m
  2. Straßen: Querprofile alle 4 m entlang jeder Fahrbahn-Mittellinie aus world.json; im Foto wird der Asphaltstreifen
     gesucht → Versatz der Mitte (m) und Breite (m) gegenüber der Spielfahrbahn
"""
import os, sys, json, math
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ortho  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))


def gray(a):
    return a[..., :3].astype(np.float32) @ np.array([0.299, 0.587, 0.114], np.float32)


def grad(g):
    gx = np.zeros_like(g); gz = np.zeros_like(g)
    gx[:, 1:-1] = g[:, 2:] - g[:, :-2]; gz[1:-1] = g[2:] - g[:-2]
    m = np.hypot(gx, gz)
    return m / (np.percentile(m, 99) + 1e-6)


def phase_corr(a, b, maxs):
    """Verschiebung (dx, dz) in Pixeln, um die b gegenüber a liegt (b ≈ a verschoben um +d); dazu Güte (Spitzenhöhe)"""
    h, w = a.shape; win = np.outer(np.hanning(h), np.hanning(w)).astype(np.float32)
    A = np.fft.fft2((a - a.mean()) * win); B = np.fft.fft2((b - b.mean()) * win)
    R = B * np.conj(A); R /= np.abs(R) + 1e-9
    r = np.fft.ifft2(R).real; r = np.fft.fftshift(r)
    cy, cx = h // 2, w // 2
    sub = r[cy - maxs:cy + maxs + 1, cx - maxs:cx + maxs + 1]
    j, i = np.unravel_index(np.argmax(sub), sub.shape)
    peak = sub[j, i]; dz, dx = j - maxs, i - maxs
    # Unterpixel: Parabel
    def par(m1, c, p1): d = (m1 - 2 * c + p1); return 0.0 if abs(d) < 1e-9 else 0.5 * (m1 - p1) / d
    if 0 < i < sub.shape[1] - 1: dx += par(sub[j, i - 1], peak, sub[j, i + 1])
    if 0 < j < sub.shape[0] - 1: dz += par(sub[j - 1, i], peak, sub[j + 1, i])
    others = np.sort(sub.ravel())[-20:-1].mean() if sub.size > 20 else 0
    return dx, dz, float(peak / (abs(others) + 1e-6))


def image_offset(game, foto, mpp, cell_m=60, max_m=6):
    """Median-Versatz Spiel → Foto (Meter) aus überlappenden Feldern; nur Felder mit klarer Spitze"""
    gg = grad(gray(game)); gf = grad(gray(foto))
    n = int(cell_m / mpp); step = n // 2; maxs = int(max_m / mpp); res = []
    for r0 in range(0, gg.shape[0] - n + 1, step):
        for c0 in range(0, gg.shape[1] - n + 1, step):
            a = gg[r0:r0 + n, c0:c0 + n]; b = gf[r0:r0 + n, c0:c0 + n]
            if a.std() < 0.03: continue  # leeres Feld (nur Wiese)
            dx, dz, q = phase_corr(a, b, maxs)
            if q > 2.0: res.append((dx * mpp, dz * mpp, q))
    if not res: return None
    R = np.array(res)
    return dict(dx=float(np.median(R[:, 0])), dz=float(np.median(R[:, 1])), felder=len(res),
                streuung=float(np.median(np.hypot(R[:, 0] - np.median(R[:, 0]), R[:, 1] - np.median(R[:, 1])))))


# ------------------------------------------------------------------ Straßen-Querprofile
HALF, RES, STEP, CHUNK = 18.0, 0.25, 2.0, 10   # Profil ±18 m, 0,25 m Raster, alle 2 m, je 10 Profile (20 m) gemittelt


def road_samples(world, x0, z0, x1, z1, idx=None):
    """Stützpunkte alle STEP m entlang der Fahrbahnen im Ausschnitt → [(road, k, x, z, nx, nz, tx, tz)]"""
    out = []
    for ri, r in enumerate(world['roads']):
        if idx is not None and ri not in idx: continue
        if r.get('tu') or r.get('br'): continue
        p = r['p']; pts = [(p[i], p[i + 1]) for i in range(0, len(p) - 2, 3)]
        if not any(x0 < x < x1 and z0 < z < z1 for x, z in pts): continue
        acc = 0; k = 0
        for (ax, az), (bx, bz) in zip(pts, pts[1:]):
            L = math.hypot(bx - ax, bz - az)
            if L < 0.3: continue
            tx, tz = (bx - ax) / L, (bz - az) / L
            s = (STEP - acc % STEP) % STEP
            while s < L:
                cx, cz = ax + tx * s, az + tz * s
                if x0 < cx < x1 and z0 < cz < z1: out.append((ri, k, cx, cz, -tz, tx, tx, tz))
                k += 1; s += STEP
            acc += L
    return out


def edge_profiles(samples):
    """Kantenstärke quer zur Straße: |Ableitung| von Helligkeit und Farbe, über 3 Linien (±0,75 m längs) gemittelt"""
    offs = np.arange(-HALF, HALF + 1e-6, RES)
    A = np.array([s[2:] for s in samples]); cx, cz, nx, nz, tx, tz = (A[:, k][:, None] for k in range(6))
    acc = None
    for d in (-0.75, 0.0, 0.75):
        X = cx + nx * offs[None] + tx * d; Z = cz + nz * offs[None] + tz * d
        E, N = ortho.luref.from_game(X.ravel(), Z.ravel())
        rgb = ortho.sample_luref(np.asarray(E), np.asarray(N)).reshape(X.shape + (3,))
        lum = rgb.mean(-1); ch = rgb[..., 0] - rgb[..., 2]; gr = rgb[..., 1] - (rgb[..., 0] + rgb[..., 2]) / 2
        e = 0
        for c, wgt in ((lum, 1.0), (ch, 0.7), (gr, 1.0)):
            g = np.zeros_like(c); g[:, 1:-1] = np.abs(c[:, 2:] - c[:, :-2]) / 2; e = e + g * wgt
        acc = e if acc is None else acc + e
    return offs, acc / 3


_mnt = {}
def mnt_window(x0, z0, x1, z1):
    """LiDAR-MNT (0,5 m) für den Ausschnitt; auf Platte zwischengespeichert"""
    import gelaende as G
    key = (round(x0), round(z0), round(x1), round(z1))
    if key in _mnt: return _mnt[key]
    cs = [ortho.luref.from_game(x, z) for x in (x0 - 30, x1 + 30) for z in (z0 - 30, z1 + 30)]
    E0, N0 = math.floor(min(c[0] for c in cs)), math.floor(min(c[1] for c in cs)); E1, N1 = math.ceil(max(c[0] for c in cs)), math.ceil(max(c[1] for c in cs))
    f = os.path.join(ortho.CACHE, f'mnt_{E0}_{N0}_{E1}_{N1}.npy')
    if os.path.exists(f): arr = np.load(f)
    else:
        arr, _ = G.read_mnt(E0, N0, E1, N1, 0.5); os.makedirs(ortho.CACHE, exist_ok=True); np.save(f, arr.astype(np.float32))
    _mnt.clear(); _mnt[key] = (arr.astype(np.float64), (E0, N1, 0.5)); return _mnt[key]


def height_profiles(samples, box):
    import gelaende as G
    arr, tr = mnt_window(*box)
    offs = np.arange(-HALF, HALF + 1e-6, RES)
    A = np.array([s[2:] for s in samples]); cx, cz, nx, nz = (A[:, k][:, None] for k in range(4))
    E, N = ortho.luref.from_game((cx + nx * offs).ravel(), (cz + nz * offs).ravel())
    h = G.sample(arr, tr, E, N).reshape(len(samples), -1)
    return h - np.nanmedian(h, 1, keepdims=True)


def fit_chunk(offs, prof, hprof, w_game):
    """bestes Kantenpaar (Mitte c, Breite w): Bordsteine im Höhenmodell (Stufe nach außen ≥ 6 cm) + Kanten im Foto"""
    D = prof / (np.median(prof) + 1e-6)
    Dm = np.maximum.reduce([np.roll(D, -1), D, np.roll(D, 1)])  # ±0,25 m Spiel
    n = len(offs); k = int(round(0.5 / RES)); best = None
    H = np.nan_to_num(hprof, nan=0.0)
    cs = np.concatenate([[0], np.cumsum(H)]); mean = lambda i, j: (cs[j] - cs[i]) / max(1, j - i)
    for w in np.arange(max(3.0, w_game * 0.55), min(2 * HALF - 3, w_game * 1.9 + 1.5) + 1e-6, 0.25):
        hw = int(round(w / 2 / RES))
        for ci in range(int(n / 2 - 7 / RES), int(n / 2 + 7 / RES) + 1):
            a, b = ci - hw, ci + hw
            if a < 2 * k + 1 or b > n - 2 * k - 2: continue
            sl = mean(a - 2 * k, a - k // 2) - mean(a + 1, a + k + 1)        # außen − innen, links
            sr = mean(b + k // 2 + 1, b + 2 * k + 1) - mean(b - k, b)        # außen − innen, rechts
            road = H[a + 2:b - 1]; rough = float(np.std(road - np.linspace(road[0], road[-1], len(road)))) if len(road) > 4 else 0
            sc = min(sl, 0.2) * 20 + min(sr, 0.2) * 20 + 0.25 * (Dm[a] + Dm[b]) - 25 * rough
            if best is None or sc > best[0]: best = (sc, offs[ci], w, sl, sr, rough)
    return best


def road_profiles(world, x0, z0, x1, z1, idx=None):
    """je Straße und 20-m-Stück: gemessener Versatz der Fahrbahnmitte und Breite (Bordstein zu Bordstein)"""
    smp = road_samples(world, x0, z0, x1, z1, idx)
    if not smp: return []
    offs, E = edge_profiles(smp)
    Hh = height_profiles(smp, (x0, z0, x1, z1))
    by = {}
    for i, s in enumerate(smp): by.setdefault((s[0], s[1] // CHUNK), []).append(i)
    res = []
    for (ri, ck), ids in by.items():
        if len(ids) < CHUNK // 2: continue
        r = world['roads'][ri]; wg = 2 * max(2.2, r['hw'])
        hp = Hh[ids]; hp = hp - np.nanmedian(hp[:, len(offs) // 2 - 8:len(offs) // 2 + 9], 1, keepdims=True)
        f = fit_chunk(offs, E[ids].mean(0), np.nanmedian(hp, 0), wg)
        if not f: continue
        sc, c, w, sl, sr, rough = f
        ok = min(sl, sr) > 0.06 and rough < 0.05   # beide Bordsteine deutlich, Fahrbahn eben
        mx = float(np.mean([smp[i][2] for i in ids])); mz = float(np.mean([smp[i][3] for i in ids]))
        res.append(dict(i=ri, ck=ck, x=mx, z=mz, n=len(ids), versatz=float(c), breite=float(w), guete=float(sc), stufe=(float(sl), float(sr)), ok=bool(ok), ids=[smp[i][1] for i in ids]))
    return res


def road_stats(world, prof):
    """je Straße: Median-Versatz und -Breite (nur sichere Stücke), Spielbreite"""
    by = {}
    for c in prof: by.setdefault(c['i'], []).append(c)
    stats = []
    for ri, l in by.items():
        ok = [c for c in l if c['ok']]
        if not ok: continue
        r = world['roads'][ri]
        stats.append(dict(i=ri, nm=r.get('nm', ''), t=r['t'], n=sum(c['n'] for c in ok), versatz=float(np.median([c['versatz'] for c in ok])),
                          breite_foto=float(np.median([c['breite'] for c in ok])), breite_spiel=2 * max(2.2, r['hw']), ow=r.get('ow', 0)))
    return stats


def edges_overlay(foto, game):
    g = grad(gray(game)); e = g > 0.35
    out = foto.copy().astype(np.float32) * 0.85
    out[e] = [255, 40, 40]
    return out.astype(np.uint8)


def main(cfg_path):
    cfg = json.load(open(cfg_path)); outdir = os.path.dirname(cfg_path); mpp = cfg['mpp']
    world = json.load(open(os.environ.get('LUX_WORLD') or os.path.join(ROOT, 'public/data/world.json')))  # LUX_WORLD: anderen Stand messen (vorher/nachher)
    rows = []
    for b in cfg['bereiche']:
        game = np.asarray(Image.open(b['file']).convert('RGB'))
        foto = ortho.game_image(b['x0'], b['z0'], b['x1'], b['z1'], mpp)
        if foto.shape != game.shape:
            game = np.asarray(Image.fromarray(game).resize((foto.shape[1], foto.shape[0])))
        Image.fromarray(foto).save(os.path.join(outdir, f"foto_{b['name']}.jpg"), quality=88)
        blend = (foto.astype(np.float32) * 0.5 + game.astype(np.float32) * 0.5).astype(np.uint8)
        H, W = foto.shape[:2]; sheet = Image.new('RGB', (W * 2 + 8, H * 2 + 8), (255, 255, 255))
        for k, im in enumerate([foto, game, blend, edges_overlay(foto, game)]):
            sheet.paste(Image.fromarray(im), ((k % 2) * (W + 8), (k // 2) * (H + 8)))
        d = ImageDraw.Draw(sheet)
        for k, t in enumerate(['Orthofoto 2025 (ACT, CC0)', 'Spiel (Draufsicht)', 'Überblendung 50 %', 'Foto + Spiel-Kanten (rot)']):
            d.rectangle([(k % 2) * (W + 8), (k // 2) * (H + 8), (k % 2) * (W + 8) + 230, (k // 2) * (H + 8) + 18], fill=(0, 0, 0)); d.text(((k % 2) * (W + 8) + 4, (k // 2) * (H + 8) + 3), t, fill=(255, 255, 255))
        sheet.save(os.path.join(outdir, f"vergleich_{b['name']}.jpg"), quality=85)
        io = image_offset(game, foto, mpp)
        prof = road_profiles(world, b['x0'], b['z0'], b['x1'], b['z1'])
        st = road_stats(world, prof)
        if st:
            off = np.array([abs(s['versatz']) for s in st]); wd = np.array([s['breite_spiel'] - s['breite_foto'] for s in st])
            nw = np.array([s['n'] for s in st])
            road = dict(strassen=len(st), versatz_median=float(np.median(off)), versatz_gewichtet=float(np.average(off, weights=nw)),
                        anteil_unter_1m=float(np.average(off < 1.0, weights=nw)), breite_diff_median=float(np.median(wd)),
                        breite_absdiff_median=float(np.median(np.abs(wd))))
        else: road = None
        rows.append(dict(bereich=b['name'], bild=io, strassen=road, einzel=st))
        print(b['name'], 'Bild-Versatz', None if not io else f"{io['dx']:+.2f}/{io['dz']:+.2f} m ({io['felder']} Felder)",
              '| Straßen', None if not road else f"|Versatz| Median {road['versatz_median']:.2f} m, <1 m: {road['anteil_unter_1m'] * 100:.0f} %, Breite Spiel−Foto {road['breite_diff_median']:+.2f} m")
    json.dump(rows, open(os.path.join(outdir, 'messung.json'), 'w'), indent=1, ensure_ascii=False)
    md = ['| Bereich | Bild-Versatz dx/dz (m) | Felder | Straßen | Mittellinie |Versatz| Median (m) | Anteil < 1 m | Breite Spiel − Foto Median (m) | |Breitenfehler| Median (m) |', '|---|---|---|---|---|---|---|---|']
    for r in rows:
        io, rd = r['bild'], r['strassen']
        md.append(f"| {r['bereich']} | {'–' if not io else f'{io[chr(100)+chr(120)]:+.2f} / {io[chr(100)+chr(122)]:+.2f}'} | {'–' if not io else io['felder']} | "
                  + ('– | – | – | – | –' if not rd else f"{rd['strassen']} | {rd['versatz_median']:.2f} | {rd['anteil_unter_1m'] * 100:.0f} % | {rd['breite_diff_median']:+.2f} | {rd['breite_absdiff_median']:.2f}") + ' |')
    open(os.path.join(outdir, 'messung.md'), 'w').write('\n'.join(md) + '\n')
    print('\n'.join(md))


if __name__ == '__main__':
    main(sys.argv[1])
