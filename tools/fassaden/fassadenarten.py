"""Fassadenart je LOD2-Gebäude aus den Fassadenfotos bestimmen (für die Nah-Details im Spiel, src/world/fassaden_detail.ts).

Arten: 0 Putz (hell, glatt) · 1 Beton/Naturstein-Platten · 2 Ziegel/Klinker/Terrakotta (rötlich) · 3 Glas/Metall (dunkel, kühl)
Regel: mittlere Farbe der Wandflächen (nur echte Fotopixel, ohne die graue Füllfarbe des Atlas), Anteil dunkler Pixel.
Außerdem je Gebäude die „saubere“ Wandfarbe: Median der Fotopixel ohne Grün (Baumkronen, die das Schrägluftbild auf
die unteren Geschosse projiziert), ohne tiefe Schatten und bevorzugt aus den oberen Geschossen. Das Spiel ersetzt damit
verdorbene Foto-Stellen im Erdgeschoss.
Ausgabe: public/data/lod2/fassaden.json  { b: { "<Gebäude-ID>": [Art (+4 = ohne Erdgeschoss-Fenster), R, G, B] } }
  (sRGB 0…255; fehlt ein Gebäude → Art 1 und Farbe aus dem Foto)

Aufruf: python3 -I tools/fassaden/fassadenarten.py [--lod2 public/data/lod2] [--vorschau <Ordner>]
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lod2_lesen import lade_index, seiten  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('--lod2', default='public/data/lod2')
ap.add_argument('--vorschau', default='')
A = ap.parse_args()

NAMEN = ['Putz', 'Beton', 'Ziegel', 'Glas']


def art(rgb, dunkel, hoch):
    r, g, b = rgb; L = 0.299 * r + 0.587 * g + 0.114 * b
    # Die Schrägluftbilder sind insgesamt bläulich (Dunst): Median r-b ≈ -0,025, L ≈ 0,50, dunkle Pixel ≈ 0,3 %.
    # Schwellen daher relativ dazu (etwa die wärmsten 10 % bzw. dunkelsten 10 %).
    if r - b > 0.025 and r - g > 0.0 and L < 0.62: return 2           # rötlich: Ziegel, Klinker, Terrakotta („Terres Rouges“)
    if L < 0.37 or (dunkel > 0.1 and L < 0.46): return 3                            # dunkel: Glasfassaden, Metall
    if L > 0.5: return 0                                               # hell: Putz
    return 1


def main():
    idx = lade_index(A.lod2)
    stat = {}   # id → [Summe rgb, Fläche, dunkle Fläche, Höhe]
    rng = np.random.default_rng(1)
    for t in idx['tiles']:
        for p, pos, uv, ind, runs in seiten(A.lod2, idx, t):
            im = np.asarray(Image.open(os.path.join(A.lod2, f"t{t['i']}_{t['j']}_{p}_m.webp")).convert('RGB'), np.float32) / 255
            H, W = im.shape[:2]
            # Gebäude je Eckpunkt
            bid = np.zeros(len(pos), np.int64)
            for b, s0, n in runs: bid[s0:s0 + n] = b
            a = pos[ind[:, 1]] - pos[ind[:, 0]]; c = pos[ind[:, 2]] - pos[ind[:, 0]]; nrm = np.cross(a, c)
            area = np.linalg.norm(nrm, axis=1) / 2; ny = np.abs(nrm[:, 1]) / (2 * area + 1e-9)
            wall = (ny < 0.3) & (area > 0.5) & (pos[ind[:, 0], 1].clip(0) + pos[ind[:, 1], 1].clip(0) > 0)  # Wände über dem Boden
            for k in np.nonzero(wall)[0]:
                w = rng.dirichlet([1, 1, 1], 6)            # 6 Zufallspunkte im Dreieck
                u = w @ uv[ind[k]]
                px = np.clip((u[:, 0] * W).astype(int), 0, W - 1); py = np.clip((u[:, 1] * H).astype(int), 0, H - 1)
                col = im[py, px]
                ok = np.abs(col - 0.5).max(1) > 0.012          # graue Füllfarbe (128) auslassen
                if not ok.any(): continue
                col = col[ok]; L = col @ [0.299, 0.587, 0.114]
                b = t['b'][bid[ind[k, 0]]]; s = stat.setdefault(b[0], [np.zeros(3), 0.0, 0.0, b[1], [], []])
                s[0] += col.mean(0) * area[k]; s[1] += area[k]; s[2] += (L < 0.2).mean() * area[k]
                # saubere Pixel für die Wandfarbe: nicht grün, nicht im tiefen Schatten; Höhe über Grund merken
                hy = float(pos[ind[k], 1].mean())
                gut = (col[:, 1] - np.maximum(col[:, 0], col[:, 2]) < 0.015) & (L > 0.18)
                for cc in col[gut]: s[4].append(cc); s[5].append(hy)
    out, cnt = {}, [0, 0, 0, 0]
    farbe = {}
    for i, (rgb, ar, dk, h, px, hy) in stat.items():
        if ar < 1: continue
        if px:
            px = np.array(px); hy = np.array(hy)
            oben = hy > min(6.0, 0.5 * h)                       # obere Geschosse sind im Schrägluftbild sauberer
            sel = px[oben] if oben.sum() >= 12 else px
            c = np.median(sel, 0)
        else:
            c = rgb / ar
        farbe[i] = c
        k = art(c, dk / ar, h); cnt[k] += 1                    # Art nach der sauberen Farbe (Bäume verfälschen den Mittelwert)
        out[i] = [k + (4 if h < 7 else 0), *[int(round(float(x) * 255)) for x in c]]
    with open(os.path.join(A.lod2, 'fassaden.json'), 'w', encoding='utf8') as f:
        json.dump({'quelle': 'tools/fassaden/fassadenarten.py', 'arten': NAMEN, 'format': '[Art(+4 ohne EG-Fenster), R, G, B]', 'b': out}, f, separators=(',', ':'))
    print('Gebäude je Art:', dict(zip(NAMEN, cnt)), 'ohne Wandfoto:', sum(len(t['b']) for t in idx['tiles']) - len(out))
    if A.vorschau:
        os.makedirs(A.vorschau, exist_ok=True)
        # je Art die 8 größten Gebäude: Ausschnitt der größten Wand aus dem Foto-Atlas
        best = {}
        for t in idx['tiles']:
            for p, pos, uv, ind, runs in seiten(A.lod2, idx, t):
                a = pos[ind[:, 1]] - pos[ind[:, 0]]; c = pos[ind[:, 2]] - pos[ind[:, 0]]; nrm = np.cross(a, c)
                area = np.linalg.norm(nrm, axis=1) / 2; ny = np.abs(nrm[:, 1]) / (2 * area + 1e-9)
                bid = np.zeros(len(pos), np.int64)
                for b, s0, n in runs: bid[s0:s0 + n] = b
                for k in np.nonzero(ny < 0.3)[0]:
                    i = t['b'][bid[ind[k, 0]]][0]
                    if i in out and area[k] > best.get(i, (0,))[0]: best[i] = (area[k], f"t{t['i']}_{t['j']}_{p}_m.webp", uv[ind[k]])
        sheet = Image.new('RGB', (8 * 160, 4 * 160), (40, 40, 40))
        for k in range(4):
            ids = sorted([i for i, v in out.items() if v[0] % 4 == k and i in best], key=lambda i: -stat[i][1])[:8]
            for j, i in enumerate(ids):
                _, f, u = best[i]; im = Image.open(os.path.join(A.lod2, f)); W, H = im.size
                x0, y0 = (u.min(0) * [W, H]).astype(int); x1, y1 = (u.max(0) * [W, H]).astype(int)
                sheet.paste(im.crop((x0, y0, max(x1, x0 + 4), max(y1, y0 + 4))).convert('RGB').resize((156, 156)), (j * 160, k * 160))
        sheet.save(os.path.join(A.vorschau, 'arten.jpg'), quality=85)


main()
