"""Nah-Detail-Atlas für die echten LOD2-Fassaden (src/world/fassaden_detail.ts).

2 × 2 Felder, je Feld eine nahtlos kachelnde Oberfläche (mit 32 px umlaufendem Rand gegen Filter-Nähte):
  0 Putz   (Poly Haven „painted_plaster_wall“, CC0)      Kachel = 3 m
  1 Beton/Naturstein-Platten (ambientCG „Concrete034“, CC0) + Plattenfugen 1,5 × 0,75 m, Kachel = 3 m
  2 Ziegel/Klinker (Poly Haven „red_brick_03“, CC0)    Kachel = 1,1 m
  3 Glas/Metall: Pfosten-Riegel-Raster, selbst erzeugt   Kachel = 1,35 m breit × 3,6 m hoch
Kanäle (kein Alpha – Browser verfälschen sonst die Farbe): R = Helligkeits-Detail (0,5 = neutral, nur feine Anteile,
die Farbe liefert das Fassadenfoto), G/B = Normale x/y im Wand-Raum (x entlang der Wand, y nach oben).
Ausgabe: public/assets/tex/fassade_detail.webp (1024 px) und lo/fassade_detail.webp (512 px, Handy).
Aufruf: python3 -I tools/fassaden/detail_atlas.py
"""
import os
import numpy as np
from PIL import Image

TEX = 'public/assets/tex'
N, C, PAD = 1024, 512, 32
T = C - 2 * PAD  # 448 px je Kachel


def lum(path, size=T):
    im = Image.open(os.path.join(TEX, path)).convert('RGB').resize((size, size), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    return a @ np.array([0.299, 0.587, 0.114], np.float32)


def blur_wrap(a, r):
    """Gauß-Weichzeichner per FFT – rechnet von selbst mit Umlauf (Kachel bleibt nahtlos)"""
    H, W = a.shape
    fy = np.fft.fftfreq(H)[:, None]; fx = np.fft.fftfreq(W)[None, :]
    g = np.exp(-2 * (np.pi * r) ** 2 * (fx * fx + fy * fy))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * g)).astype(np.float32)


def hochpass(a, r, std):
    """nur feine Anteile behalten, auf Ziel-Streuung bringen"""
    h = a - blur_wrap(a, r)
    return h / (h.std() + 1e-6) * std


def normale(h, k, sx=1.0, sy=1.0):
    """Normale aus Höhe (Umlauf); sx/sy = Meter je Pixel-Verhältnis bei nicht quadratischer Kachel"""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 / sx
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2 / sy   # Bildzeile nach unten = Welt nach unten
    nx, ny = -dx * k, dy * k                                # ny: Welt-oben = −Bildzeile
    L = np.sqrt(nx * nx + ny * ny + 1)
    return nx / L, ny / L


def fugen(shape, nx, ny, breite, versatz=False):
    """Fugenraster: 1 in der Fuge, 0 auf der Platte (weiche Kante)"""
    H, W = shape; y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    py, px = H / ny, W / nx
    row = np.floor(y / py)
    xs = x + (row % 2) * px / 2 if versatz else x
    fx = np.minimum(xs % px, px - xs % px); fy = np.minimum(y % py, py - y % py)
    d = np.minimum(fx, fy)
    return np.clip(1 - (d - breite / 2) / 1.2, 0, 1)


def feld(alb, nx, ny):
    rgb = np.stack([0.5 + alb, 0.5 + nx * 0.5, 0.5 + ny * 0.5], -1)
    rgb = np.clip(rgb, 0, 1)
    return np.pad(rgb, ((PAD, PAD), (PAD, PAD), (0, 0)), mode='wrap')


def main():
    rng = np.random.default_rng(7)
    # 0 Putz: feine Körnung
    p = lum('painted_plaster_wall_diff.webp')
    hp = hochpass(p, 10, 0.07); hn = hochpass(p, 3, 1.0)
    f0 = feld(hp, *normale(hn, 0.35))
    # 1 Beton/Naturstein: Körnung + Plattenfugen (2 × 4 Platten je 3-m-Kachel)
    c = lum('concrete034_diff.webp')
    g = fugen(c.shape, 2, 4, 3.0)
    hc = hochpass(c, 4, 0.035) - g * 0.22
    hn = hochpass(c, 2, 0.35) - blur_wrap(g, 1.2) * 3.0
    f1 = feld(hc, *normale(hn, 0.5))
    # 2 Ziegel/Klinker: Fugen hell → vertieft
    b = lum('red_brick_03_diff.webp')
    hb = hochpass(b, 16, 0.16)
    hn = -hochpass(b, 6, 1.0)
    f2 = feld(hb, *normale(hn, 0.9))
    # 3 Glas/Metall: Pfosten (senkrecht, je Kachel einer) und Riegel (waagrecht) als erhabene dunkle Profile
    H = W = T; y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    sx, sy = 1.35 / W, 3.6 / H                               # Meter je Pixel
    dx = np.minimum(x, W - x) * sx; dy = np.minimum(y, H - y) * sy
    pf = np.clip(1 - (dx - 0.03) / 0.012, 0, 1)                   # Pfosten 6 cm breit
    rg = np.clip(1 - (dy - 0.05) / 0.02, 0, 1)                    # Riegel 10 cm (Geschoss-Kante)
    prof = np.maximum(pf, rg)
    ha = -prof * 0.16 + rng.normal(0, 0.006, (H, W)).astype(np.float32)
    hh = blur_wrap(prof, 1.0) * 0.02                              # Höhe in Metern
    nx_, ny_ = normale(hh, 1.0, sx, sy)
    f3 = feld(ha, nx_, ny_)
    atlas = np.zeros((N, N, 3), np.float32)
    atlas[:C, :C] = f0; atlas[:C, C:] = f1; atlas[C:, :C] = f2; atlas[C:, C:] = f3
    img = Image.fromarray((atlas * 255 + 0.5).clip(0, 255).astype(np.uint8), 'RGB')
    os.makedirs(os.path.join(TEX, 'lo'), exist_ok=True)
    img.save(os.path.join(TEX, 'fassade_detail.webp'), 'WEBP', quality=88, method=6)
    img.resize((N // 2, N // 2), Image.LANCZOS).save(os.path.join(TEX, 'lo', 'fassade_detail.webp'), 'WEBP', quality=88, method=6)
    for f in ['fassade_detail.webp', 'lo/fassade_detail.webp']:
        print(f, os.path.getsize(os.path.join(TEX, f)) // 1024, 'kB')


main()
