#!/usr/bin/env python3
"""Ladebildschirm-Bilder für Lëtz Adventures: Spiel-Bildschirmfotos → gemalte Comic-/Plakat-Illustrationen.

Ablauf
  1. Rohbilder aus dem Spiel (Playwright, Szenen aus tools/ui/loading_shots.json, Aufbau in tools/ui/loading_scenes.js):
       node tools/ui/capture_loading_shots.mjs  (wird mit --capture automatisch aufgerufen, braucht dist/)
     Je Szene zwei Bilder in test-out/loading_raw/: <name>.png und <name>_himmel.png (Himmel magenta = Himmelsmaske).
  2. Umwandlung in den Illustrationsstil (nur Pillow + numpy):
       Median/Kuwahara (gemalte Flächen) → weiche Farbstufen (Cel-Schattierung) → Farbgebung (Sepia/Ocker, Graublau,
       Blitz-Gelb als einziger Akzent) → gemalter Himmel mit Wolken → XDoG-Tuschekonturen + Silhouette →
       Rasterpunkte in den Schatten → Papierkorn
  3. Ausgabe: src/ui/loading/<name>.webp (960×720, je ≤ 55 kB – Qualität wird automatisch gesucht; zusammen ≤ 400 kB)

Befehle (im Projektordner)
  Alles neu (Spiel bauen, fotografieren, umwandeln; ~25 min ohne Grafikkarte):
      npm run build && python3 tools/ui/make_loading_art.py --capture
  Nur die Blëtz-Bilder neu (z. B. nach einem neuen Blëtz-Modell):
      npm run build && python3 tools/ui/make_loading_art.py --capture --nur bletz,jagd,portrait
  Nur neu umwandeln (Rohbilder liegen schon in test-out/loading_raw/):
      python3 tools/ui/make_loading_art.py [--nur name1,name2]
Danach: npm run build (die Bilder werden über index.html eingebunden) und den Ladebildschirm ansehen
(npm test macht Bildschirmfotos: test-out/ladebildschirm_*.png).
"""
from __future__ import annotations

import argparse
import io
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'test-out' / 'loading_raw'
OUT = ROOT / 'src' / 'ui' / 'loading'
SHOTS = json.loads((Path(__file__).with_name('loading_shots.json')).read_text(encoding='utf-8'))
SIZE = (960, 720)          # Ausgabegröße (passt für Handy hoch und quer, Collage schneidet zu)
MAX_BYTES = 55_000         # Handy-Budget je Bild

# Farbwelt (sRGB 0..1): Tusche, Schatten-Graublau, Licht-Ocker, Akzent Blitz-Gelb
INK = np.array([0.075, 0.065, 0.06])
SHADOW = np.array([0.20, 0.25, 0.32])
LIGHT = np.array([0.96, 0.86, 0.66])
ACCENT = np.array([1.0, 0.81, 0.23])


# ---------------- kleine Bildfilter (numpy) ----------------
def gauss(a: np.ndarray, sigma: float) -> np.ndarray:
    """Gaußfilter, getrennt nach Achsen (Ränder gespiegelt)."""
    if sigma <= 0:
        return a
    r = max(1, int(sigma * 3))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    out = a
    for ax in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[ax] = (r, r)
        p = np.pad(out, pad, mode='reflect')
        acc = np.zeros_like(out)
        n = out.shape[ax]
        for i, w in enumerate(k):
            acc += w * np.take(p, np.arange(i, i + n), axis=ax)
        out = acc
    return out


def box_mean(a: np.ndarray, r: int) -> np.ndarray:
    """Mittelwert über das Fenster [y..y+r, x..x+r] (Integralbild), Ausgabe gleiche Größe (Rand gespiegelt)."""
    pad = [(0, r), (0, r)] + [(0, 0)] * (a.ndim - 2)
    p = np.pad(a, pad, mode='reflect')
    c = np.cumsum(np.cumsum(p, 0), 1)
    c = np.pad(c, [(1, 0), (1, 0)] + [(0, 0)] * (a.ndim - 2))
    h, w = a.shape[:2]
    s = c[r + 1:r + 1 + h, r + 1:r + 1 + w] - c[:h, r + 1:r + 1 + w] - c[r + 1:r + 1 + h, :w] + c[:h, :w]
    return s / float((r + 1) ** 2)


def shift(a: np.ndarray, dy: int, dx: int) -> np.ndarray:
    """Bild verschieben (Rand wiederholt): out[y, x] = a[y+dy, x+dx]."""
    h, w = a.shape[:2]
    ys = np.clip(np.arange(h) + dy, 0, h - 1)
    xs = np.clip(np.arange(w) + dx, 0, w - 1)
    return a[ys][:, xs]


def kuwahara(rgb: np.ndarray, r: int) -> np.ndarray:
    """Kuwahara-Filter: je Pixel das ruhigste der vier Nachbar-Quadrate – Flächen wie mit dem Pinsel gemalt, Kanten bleiben."""
    lum = rgb @ np.array([0.299, 0.587, 0.114])
    m = box_mean(rgb, r)
    ml = box_mean(lum, r)
    vl = box_mean(lum * lum, r) - ml * ml
    best_v = np.full(lum.shape, np.inf)
    out = np.zeros_like(rgb)
    for dy, dx in ((-r, -r), (-r, 0), (0, -r), (0, 0)):
        v = shift(vl, dy, dx)
        sel = v < best_v
        best_v = np.where(sel, v, best_v)
        out[sel] = shift(m, dy, dx)[sel]
    return out


def rgb_to_hsv(c: np.ndarray):
    mx, mn = c.max(-1), c.min(-1)
    d = mx - mn + 1e-6
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    h = np.where(mx == r, (g - b) / d % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    s = np.where(mx > 1e-6, (mx - mn) / (mx + 1e-6), 0)
    return h, s, mx


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------- Stil ----------------
# Himmelsfarben je Stimmung: oben, Horizont, Wolke hell, Wolke Schatten
SKIES = {
    'tag':   ([0.55, 0.62, 0.66], [0.93, 0.85, 0.68], [0.97, 0.93, 0.83], [0.72, 0.72, 0.70]),
    'abend': ([0.30, 0.33, 0.42], [0.96, 0.70, 0.42], [0.98, 0.80, 0.55], [0.55, 0.42, 0.42]),
    'nacht': ([0.05, 0.07, 0.11], [0.26, 0.22, 0.30], [0.22, 0.21, 0.27], [0.11, 0.11, 0.16]),
}


def sky_mask(path: Path | None, shape) -> np.ndarray:
    """Himmel = magenta im zweiten Rohbild (Himmel aus, Hintergrund 1/0/1)."""
    if not path or not path.exists():
        return np.zeros(shape, np.float32)
    im = Image.open(path).convert('RGB')
    if im.size != (shape[1], shape[0]):
        im = im.resize((shape[1], shape[0]), Image.BILINEAR)
    a = np.asarray(im, dtype=np.float32) / 255.0
    m = smoothstep(0.25, 0.45, np.minimum(a[..., 0], a[..., 2]) - a[..., 1])
    return gauss(m, 0.8)


def paint_sky(h: int, w: int, kind: str, seed: int) -> np.ndarray:
    """Gemalter Himmel: Verlauf + flächige Wolkenbänder (zwei Töne), leicht waagrecht gestrichen."""
    top, hor, c_hi, c_lo = (np.array(c) for c in SKIES[kind])
    y = np.linspace(0, 1, h)[:, None, None]
    t = smoothstep(0.0, 0.75, y)
    col = top * (1 - t) + hor * t + np.zeros((h, w, 3))
    rng = np.random.default_rng(seed)

    def up(gh, gw, mode=Image.BICUBIC):
        a = rng.standard_normal((gh, gw)).astype(np.float32)
        return np.asarray(Image.fromarray(a, 'F').resize((w, h), mode))
    n = up(h // 110 + 3, w // 150 + 3) + up(h // 40 + 3, w // 90 + 3) * 0.35 + up(h // 14 + 3, w // 40 + 3) * 0.12
    n = (n - n.mean()) / (n.std() + 1e-6)
    band = 1 - smoothstep(0.1, 0.6, np.abs(y[..., 0] - 0.38))                # Wolken eher in der Mitte
    cloud = smoothstep(0.42, 0.52, n * 0.35 + band * 0.5)
    below = shift(cloud, int(h * 0.05), int(w * 0.01))                          # Licht von oben: Unterkante im Schatten
    shade = gauss(cloud * (1 - below), 4.0) * cloud
    col = col * (1 - cloud[..., None] * 0.7) + c_hi * cloud[..., None] * 0.7
    col = col * (1 - shade[..., None] * 0.55) + c_lo * shade[..., None] * 0.55
    streak = np.asarray(Image.fromarray(rng.standard_normal((h // 2, w // 24)).astype(np.float32), 'F').resize((w, h), Image.BILINEAR))
    col = col * (1 + streak[..., None] * 0.025)                                 # waagrechte Pinselstriche
    if kind == 'nacht':  # Sterne
        st_ = (rng.random((h, w)) > 0.9985) * (1 - cloud) * (1 - t[..., 0] * 0.8)
        col = np.maximum(col, gauss(st_.astype(np.float32), 0.7)[..., None] * 2.2 * np.array([0.95, 0.92, 0.8]))
    return col


def stylize(img: Image.Image, shot: dict, mask_img: Path | None = None) -> Image.Image:
    st = shot.get('style', {})
    im = img.convert('RGB')
    W = 1440
    if im.width != W:
        im = im.resize((W, round(im.height * W / im.width)), Image.LANCZOS)
    src = np.asarray(im, dtype=np.float32) / 255.0
    h, w = src.shape[:2]
    sky = sky_mask(mask_img, (h, w))
    ground = sky < 0.5

    # 1) Dunst wegnehmen: Schwarz-/Weißpunkt nur aus dem Boden-Teil
    px = src[ground] if ground.sum() > 1000 else src.reshape(-1, 3)
    lo, hi = np.percentile(px, st.get('clip', [1.0, 99.3]))
    src = np.clip((src - lo) / (hi - lo), 0, 1) ** st.get('gamma', 0.95)
    hh0, ss0, vv0 = rgb_to_hsv(src)

    # 2) gemalte Flächen, 3) weiche Farbstufen
    from PIL import ImageFilter
    med = Image.fromarray((src * 255 + 0.5).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MedianFilter(5))
    paint = gauss(kuwahara(np.asarray(med, dtype=np.float32) / 255.0, st.get('kuwahara', 3)), 0.6)
    lum = paint @ np.array([0.299, 0.587, 0.114])
    n = st.get('levels', 6)
    q = np.floor(lum * n + 0.5) / n
    soft = lum + (q - lum) * 0.6
    cel = np.clip(paint * ((soft + 0.02) / (lum + 0.02))[..., None], 0, 1)

    # 4) Farbgebung: etwas entsättigt, Schatten graublau, Licht ocker; Gelb/Orange (Blëtz) bleibt kräftig
    hh, ss, vv = rgb_to_hsv(cel)
    warm = smoothstep(0.2, 0.35, ss) * (1 - smoothstep(0.05, 0.08, np.abs(hh - 0.1)))
    gray = cel @ np.array([0.3, 0.59, 0.11])
    base = cel + (gray[..., None] - cel) * st.get('desat', 0.35) * (1 - warm[..., None])
    sh = (1 - smoothstep(0.1, 0.55, gray))[..., None]
    li = smoothstep(0.45, 1.0, gray)[..., None]
    base = base * (1 - sh * 0.35) + SHADOW * (gray[..., None] * 1.3 + 0.05) * sh * 0.35
    base = base * (1 - li * 0.3) + LIGHT * gray[..., None] * li * 0.3
    base = base * np.array([1.03, 1.0, 0.93]) * st.get('exposure', 1.0)
    base = np.where(warm[..., None] > 0, base * (1 - warm[..., None] * 0.3) + cel * warm[..., None] * 0.3 * 1.1, base)

    # 5) Blitz: sehr helle, bläulich-weiße Stellen → gelb-weißer Kern mit gelbem Schein (Akzent)
    bolt = smoothstep(0.82, 0.95, vv0) * smoothstep(0.02, 0.08, src[..., 2] - src[..., 0]) * (1 - smoothstep(0.45, 0.6, ss0)) * (1.0 if st.get('bolt') else 0.0)
    bolt *= 1 - smoothstep(0.02, 0.2, gauss(sky, 2.5))                 # Himmelskanten sind kein Blitz
    if st.get('bolt', False):
        core = gauss(bolt, 1.0)
        glow = gauss(bolt, 9) * 2.2
        base = base * (1 - np.clip(glow, 0, 0.8)[..., None]) + ACCENT * np.clip(glow, 0, 0.8)[..., None]
        base = base * (1 - core[..., None]) + np.array([1.0, 0.97, 0.82]) * core[..., None]
    # Nachtlichter (warme helle Fenster/Laternen) leuchten
    if st.get('lights'):
        lit = smoothstep(0.7, 0.9, vv0) * (1 - bolt)
        g2 = np.clip(gauss(lit, 5) * 1.6, 0, 0.7)[..., None]
        base = base * (1 - g2) + np.array([1.0, 0.84, 0.5]) * g2
        base = np.maximum(base, np.array([1.0, 0.9, 0.62]) * gauss(lit, 0.8)[..., None])

    # 6) gemalter Himmel einsetzen
    if sky.max() > 0:
        skycol = paint_sky(h, w, st.get('sky', 'tag'), seed=len(shot['name']) * 31 + 7)
        base = base * (1 - sky[..., None]) + skycol * sky[..., None]
    base = np.clip(base, 0, 1)

    # 7) Tuschekonturen: XDoG auf dem Bild + Farbstufenkanten + Himmelskante (Silhouette dicker)
    L = gauss(base @ np.array([0.299, 0.587, 0.114]), 0.6)
    s1 = st.get('ink_sigma', 1.2)
    d = gauss(L, s1) - 0.985 * gauss(L, s1 * 1.6)
    eps, phi = st.get('ink_eps', -0.010), 90
    ink = 1 - np.clip(np.where(d >= eps, 1.0, 1 + np.tanh(phi * (d - eps))), 0, 1)
    gy, gx = np.gradient(gauss(soft, 1.0))
    ink = np.maximum(ink * st.get('ink', 1.0), smoothstep(0.04, 0.1, np.hypot(gx, gy)) * 0.8)
    sky_in = smoothstep(0.6, 0.95, gauss(sky, 2.0))
    ink *= 1 - sky_in                                                  # im Himmel keine Linien
    my, mx = np.gradient(gauss(sky, 1.2))
    ink = np.maximum(ink, smoothstep(0.06, 0.16, np.hypot(mx, my)))   # Silhouette gegen den Himmel
    ink *= 1 - gauss(bolt, 1.5) * 0.9                                  # Blitz bleibt hell
    ink = smoothstep(0.2, 0.6, gauss(ink, 0.7))

    # 8) Rasterpunkte in den Schatten (45°-Raster), nicht im Himmel
    per = st.get('dot', 6.0)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = (xx + yy) / (per * 1.4142), (xx - yy) / (per * 1.4142)
    dist = np.hypot(u - np.round(u), v - np.round(v)) * 2
    dark = 1 - (base @ np.array([0.3, 0.59, 0.11]))
    rad = smoothstep(0.55, 0.98, dark) * 0.75
    dots = (1 - smoothstep(rad - 0.12, rad + 0.12, dist)) * (rad > 0.02) * (1 - sky_in)
    col = base * (1 - dots[..., None] * 0.35 * st.get('dots', 1.0))

    # 9) Tusche auftragen, Papierkorn
    col = col * (1 - ink[..., None]) + INK * ink[..., None]
    rng = np.random.default_rng(7)
    grain = gauss(rng.standard_normal((h, w)).astype(np.float32), 0.7) * 0.03
    col = np.clip(col + grain[..., None], 0, 1)
    out = Image.fromarray((col * 255 + 0.5).astype(np.uint8))
    return out.resize(SIZE, Image.LANCZOS)


def crop(img: Image.Image, shot: dict) -> Image.Image:
    """Optionaler Ausschnitt [x0,y0,x1,y1] in Anteilen, dann mittig auf 4:3."""
    c = shot.get('crop')
    W, H = img.size
    if c:
        img = img.crop((round(c[0] * W), round(c[1] * H), round(c[2] * W), round(c[3] * H)))
    W, H = img.size
    tw = min(W, round(H * 4 / 3))
    th = round(tw * 3 / 4)
    x0, y0 = (W - tw) // 2, (H - th) // 2
    return img.crop((x0, y0, x0 + tw, y0 + th))


def save_webp(img: Image.Image, path: Path) -> tuple[int, int]:
    """Höchste Qualität suchen, die ins Budget passt."""
    for q in range(82, 30, -4):
        buf = io.BytesIO()
        img.save(buf, 'WEBP', quality=q, method=6)
        if buf.tell() <= MAX_BYTES:
            break
    path.write_bytes(buf.getvalue())
    return buf.tell(), q


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--capture', action='store_true', help='Rohbilder neu aus dem Spiel fotografieren (braucht dist/)')
    ap.add_argument('--nur', default='', help='nur diese Bilder (Komma-Liste), z. B. bletz,jagd')
    ap.add_argument('--raw', default=str(RAW), help='Ordner der Rohbilder')
    args = ap.parse_args()
    nur = [s for s in args.nur.split(',') if s]
    shots = [s for s in SHOTS if not s['name'].startswith('x_') and (not nur or s['name'] in nur)]
    raw = Path(args.raw)
    if args.capture:
        cmd = ['node', str(ROOT / 'tools/ui/capture_loading_shots.mjs'), '--out', str(raw), '--nur', ','.join(s['name'] for s in shots)]
        print('Fotografiere:', ' '.join(cmd), flush=True)
        subprocess.run(cmd, check=True, cwd=ROOT)
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for s in shots:
        f = raw / f"{s['name']}.png"
        if not f.exists():
            print(f'fehlt: {f} – zuerst mit --capture fotografieren', file=sys.stderr)
            continue
        mf = raw / f"{s['name']}_himmel.png"
        mtmp = None
        if mf.exists():  # Maske gleich zuschneiden wie das Bild
            mtmp = raw / f".{s['name']}_maske_zuschnitt.png"
            crop(Image.open(mf), s).save(mtmp)
        art = stylize(crop(Image.open(f), s), s, mtmp)
        if mtmp:
            mtmp.unlink()
        size, q = save_webp(art, OUT / f"{s['name']}.webp")
        total += size
        print(f"{s['name']}.webp  {size / 1000:.1f} kB (Qualität {q})")
    print(f'zusammen {total / 1000:.1f} kB')


if __name__ == '__main__':
    main()
