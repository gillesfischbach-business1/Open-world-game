#!/usr/bin/env python3
"""Echte 3D-Gebäude von Belval (ACT Luxemburg, „Bâtiments 3D 2023“, LOD 2.2, CC0) ins Spiel übernehmen.

Quelle: Administration du cadastre et de la topographie (ACT), Luxembourg – Bâtiments 3D 2023 (CityGML, CC0),
        data.public.lu; Fassaden- und Dachfotos aus Schrägluftbildern liegen als JPG bei.

Ablauf
  1. tools/lux/gml_parse.py hat die Gebäude der beiden Gemeinde-Dateien (Sanem, Esch) im Rechteck um das Spielgebiet
     als Pickle zwischengespeichert (Koordinaten LUREF E, N, h).
  2. Hier: LUREF -> Spielrahmen (tools/lux/luref.py), nur Gebäude im Spielgebiet, Ausnahmen (Hochöfen -> furnace.ts,
     Parkhäuser -> Team Verkehr, Bahnhofsdach), Polygone dreieckig zerlegen, Flächen nach außen drehen (geprüft über
     das Volumen jedes Gebäudes), Sockel-Schürzen unter den Wänden, Tür-Öffnung für das Café.
  3. Fotos: je Polygon der benutzte Bildausschnitt, auf eine Ziel-Dichte (Pixel je Meter) gebracht, in Kacheln
     (250 m) zu Atlas-Seiten (höchstens 2048 px) gepackt. Jede Seite in drei Stufen als WebP:
       h = Desktop nah (DENS px/m), m = Handy nah (halbe Auflösung), f = fern (Achtel; immer geladen).
     Alle Stufen haben dieselbe Aufteilung -> eine Geometrie für alle.
  4. Ausgabe public/data/lod2/: index.json (Kacheln, Seiten, Gebäude-Grundrisse, verdeckte OSM-Gebäude),
     t<i>_<j>.bin (Geometrie), t<i>_<j>_<seite>_{h,m,f}.webp.

Höhen: y wird relativ zur Bodenhöhe des Gebäudes gespeichert; das Spiel setzt jedes Gebäude beim Laden auf das
Spielgelände (tiefster Punkt des Grundrisses, src/world/lod2.ts) – Schürzen reichen 3 m unter den Boden (keine Schwebe).

Aufruf:
  python3 -I tools/lux/gml_parse.py <Sanem.gml> sanem.pkl 62980 62211 65060 64116      (je Gemeinde)
  python3 -I tools/lux/import_lod2.py --pkl sanem.pkl esch.pkl --tex <Ordner mit tex_*.jpg> --osm full.osm [--dens 14]
"""
import argparse, json, math, os, pickle, struct, sys, xml.etree.ElementTree as ET
from collections import defaultdict

import numpy as np
import mapbox_earcut as earcut
from PIL import Image
from shapely.geometry import Point, Polygon, box as sbox
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import luref  # noqa: E402

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

ap = argparse.ArgumentParser()
ap.add_argument('--pkl', nargs='+', required=True)
ap.add_argument('--tex', required=True)
ap.add_argument('--osm', required=True)
ap.add_argument('--world', default=os.path.join(ROOT, 'public/data/world.json'))
ap.add_argument('--out', default=os.path.join(ROOT, 'public/data/lod2'))
ap.add_argument('--dens', type=float, default=14.0, help='Ziel-Pixel je Meter (Desktop-Stufe)')
ap.add_argument('--tile', type=float, default=250.0)
ap.add_argument('--page', type=int, default=2048)
ap.add_argument('--only', default='', help='nur Kacheln i,j;i,j (Probe)')
A = ap.parse_args()

TILE, PAGE, PAD, DENS = A.tile, A.page, 4, A.dens
SKIRT = 3.0           # Sockel-Schürze unter dem Boden (m)
QPOS = 0.02           # Positions-Raster (m) im Binärformat
W = json.load(open(A.world)); AREA = W['area']

# Café „Kojot Kachkéis“ (src/world/cafe.ts CAFE_DOOR): Mitte der OSM-Kante a-b, Türöffnung 2,2 x 2,6 m
CAFE_A, CAFE_B, CAFE_W, CAFE_H = (-318.9, -307.8), (-343.5, -316.9), 2.2, 2.6
CAFE_DOOR = ((CAFE_A[0] + CAFE_B[0]) / 2, (CAFE_A[1] + CAFE_B[1]) / 2)
# Parkhäuser (OSM-Wege parking=multi-storey): Team Verkehr baut dort befahrbare Parkhäuser
PARKING_WAYS = ('192634655', '192634656', '1131043983')


def log(*a): print(*a, flush=True)


# ------------------------------------------------------------------ OSM-Grundrisse (Ausnahmen, Abdeckung)
def osm_way_polys(path, ids):
    nodes, ways = {}, {}
    for ev, el in ET.iterparse(path, events=('end',)):
        if el.tag == 'node': nodes[el.get('id')] = (float(el.get('lat')), float(el.get('lon')))
        elif el.tag == 'way' and el.get('id') in ids: ways[el.get('id')] = [nd.get('ref') for nd in el.iter('nd')]
        if el.tag in ('way', 'relation'): el.clear()
    return {k: Polygon([luref.ll_to_game(*nodes[n]) for n in v if n in nodes]).buffer(0) for k, v in ways.items()}


def bpoly(f): return Polygon(list(zip(f[0::2], f[1::2]))).buffer(0)


OSMB = [(b[0], b[1], bpoly(b[3]), (b[4] if len(b) > 4 else {})) for b in W['B'] if b[3] and len(b[3]) >= 6]
FURN = [p for i, n, p, e in OSMB if n and __import__('re').match(r'^Haut fourneau [AB]$', n, __import__('re').I)]
CANOPY = [p for i, n, p, e in OSMB if n and __import__('re').match(r'^Belval-Université$|^Gare |Bahnsteig', n, __import__('re').I)]
PARK = list(osm_way_polys(A.osm, set(PARKING_WAYS)).values())
FURN_U = unary_union(FURN).buffer(0.5)
log(f'Ausnahmen: {len(FURN)} Hochofen-Grundrisse, {len(CANOPY)} Bahnhofsdach, {len(PARK)} Parkhäuser')


# ------------------------------------------------------------------ Gebäude laden und umrechnen
def newell(P):
    n = np.zeros(3)
    for i in range(len(P)):
        a, b = P[i], P[(i + 1) % len(P)]
        n += [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]
    return n


TEX = {}
BUILD = []
seen = set()
for pk in A.pkl:
    d = pickle.load(open(pk, 'rb')); TEX.update(d['tex'])
    for b in d['buildings']:
        if b['id'] in seen: continue
        seen.add(b['id']); BUILD.append(b)


def to_game3(r):
    """[E,N,h,...] -> Nx3 (x, y=h, z) ohne doppelten Endpunkt"""
    P = np.array(r).reshape(-1, 3)
    if len(P) > 1 and np.allclose(P[0], P[-1]): P = P[:-1]
    x, z = luref.to_game(P[:, 0], P[:, 1])
    return np.stack([np.asarray(x), P[:, 2], np.asarray(z)], 1)


bl = []
for b in BUILD:
    gs = [s for s in b['surf'] if s[0] == 'G']
    if not gs: continue
    foot = unary_union([Polygon(to_game3(s[2][0])[:, [0, 2]]).buffer(0) for s in gs])
    c = foot.centroid
    if not (AREA['x0'] <= c.x <= AREA['x1'] and AREA['z0'] <= c.y <= AREA['z1']): continue
    gz = min(min(np.array(s[2][0]).reshape(-1, 3)[:, 2]) for s in gs)
    why = None; clip = None
    fo = sum(foot.intersection(f).area for f in FURN) / max(foot.area, 1e-6)
    near = min(foot.distance(f) for f in FURN) if FURN else 1e9
    # Hochöfen baut furnace.ts (besser als die groben LOD2-Zylinder): Ofen-Teile und kleine Anlagen-Teile daneben auslassen,
    # große Gebäude, die nur teilweise im Ofen-Grundriss liegen (Maison de l'Innovation), dort beschneiden
    if fo > 0.8 or (fo > 0.3 and foot.area < 2000) or (foot.area < 200 and near < 30): why = 'Hochofen'
    elif fo > 0.02: clip = FURN_U; foot = foot.difference(clip)
    elif any(foot.intersection(f).area > 0.3 * foot.area for f in PARK): why = 'Parkhaus'
    elif any(foot.intersection(f).area > 0.3 * foot.area for f in CANOPY): why = 'Bahnhofsdach'
    bl.append({'id': b['id'], 'b': b, 'foot': foot, 'gz': gz, 'skip': why, 'clip': clip})
cnt = defaultdict(int)
for x in bl: cnt[x['skip']] += 1
log(f'{len(bl)} LOD2-Gebäude im Spielgebiet; ausgelassen: {dict((k, v) for k, v in cnt.items() if k)}')
KEEP = [x for x in bl if not x['skip']]

# OSM-Gebäude, die von LOD2 abgedeckt sind (dort kein prozedurales Gebäude mehr)
from shapely.strtree import STRtree  # noqa: E402
ktree = STRtree([x['foot'] for x in KEEP])
covered = []
for bid, name, p, e in OSMB:
    if p.area < 1: continue
    if any(p.intersection(f).area > 0.3 * p.area for f in FURN + CANOPY): continue
    inter = sum(KEEP[i]['foot'].intersection(p).area for i in ktree.query(p))
    if inter >= 0.5 * p.area: covered.append(bid)
log(f'OSM-Gebäude: {len(OSMB)}, davon von LOD2 abgedeckt: {len(covered)}')


# ------------------------------------------------------------------ Polygone -> Dreiecke (+ Prüfung der Ausrichtung)
def triangulate(rings3):
    """Polygon (Außenring + Löcher, Nx3) -> Dreiecks-Indizes in die zusammengehängten Punkte, Normale nach Newell"""
    n = newell(rings3[0]); L = np.linalg.norm(n)
    if L < 1e-9: return None, None
    n /= L
    u = np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(n, u)
    pts = np.concatenate(rings3); P2 = np.stack([pts @ u, pts @ v], 1)
    ends = np.cumsum([len(r) for r in rings3]).astype(np.uint32)
    tri = earcut.triangulate_float64(P2.astype(np.float64), ends).reshape(-1, 3)
    out = []
    for a, b, c in tri:
        cr = np.cross(pts[b] - pts[a], pts[c] - pts[a])
        out.append((a, b, c) if cr @ n >= 0 else (a, c, b))
    return np.array(out, dtype=np.int64).reshape(-1, 3), n


def cut_door(rings3, uvs, door):
    """Rechteckige Öffnung (Breite w, Höhe h ab Wand-Unterkante) aus einer senkrechten Wand schneiden.
    UV der neuen Punkte: affine Einpassung UV ~ (Wandlänge, Höhe) über die alten Punkte."""
    P = rings3[0]; dx, dz, w, h, s0 = door
    t = (P[:, 0] - P[0, 0]) * dx + (P[:, 2] - P[0, 2]) * dz            # Lage entlang der Wand
    y0 = P[:, 1].min()
    poly = Polygon(np.stack([t, P[:, 1]], 1)).buffer(0)
    hole = sbox(s0 - w / 2, y0 - 1, s0 + w / 2, y0 + h)
    rest = poly.difference(hole)
    M = np.stack([t, P[:, 1], np.ones_like(t)], 1)
    cu = np.linalg.lstsq(M, uvs[0][:, 0], rcond=None)[0]; cv = np.linalg.lstsq(M, uvs[0][:, 1], rcond=None)[0]
    out = []
    for g in getattr(rest, 'geoms', [rest]):
        ring = np.array(g.exterior.coords)[:-1]
        if Polygon(ring).exterior.is_ccw != Polygon(np.stack([t, P[:, 1]], 1)).exterior.is_ccw: ring = ring[::-1]
        p3 = np.stack([P[0, 0] + (ring[:, 0] - t[0]) * dx, ring[:, 1], P[0, 2] + (ring[:, 0] - t[0]) * dz], 1)
        uv = np.stack([ring[:, 0] * cu[0] + ring[:, 1] * cu[1] + cu[2], ring[:, 0] * cv[0] + ring[:, 1] * cv[1] + cv[2]], 1)
        out.append(([p3], [uv]))
    return out


# ------------------------------------------------------------------ Geometrie je Gebäude
img_cache = {}
def src_size(name):
    """Originalgröße (ohne zu dekodieren)"""
    with Image.open(os.path.join(A.tex, name.split('/')[-1])) as im: return im.size


def src_img(name):
    """Quellbild und Verkleinerungsfaktor f: sehr große Fotos (bis 16384²) werden schon beim JPEG-Dekodieren
    verkleinert (draft), damit der Speicher klein bleibt (Rechner wird von mehreren Teams geteilt)."""
    if name not in img_cache:
        if len(img_cache) >= 2: img_cache.pop(next(iter(img_cache)))
        im = Image.open(os.path.join(A.tex, name.split('/')[-1])); W0 = im.size[0]
        if im.size[0] * im.size[1] > 32e6: im.draft('RGB', (im.size[0] // 4, im.size[1] // 4))
        im = im.convert('RGB'); img_cache[name] = (im, W0 / im.size[0])
    return img_cache[name]


stats = defaultdict(float)
polys_by_tile = defaultdict(list)  # (i,j) -> [Gebäude-Eintrag]
cafe_done = False
for x in KEEP:
    b = x['b']; gz = x['gz']; c = x['foot'].centroid
    ti, tj = int(math.floor(c.x / TILE)), int(math.floor(c.y / TILE))
    faces = []  # (pts Nx3 relativ, tri, normal, uv Nx2 | None, bild | None, art)
    vol = 0.0
    for kind, pid, rings, rids in b['surf']:
        R3 = [to_game3(r) for r in rings]
        R3 = [r for r in R3 if len(r) >= 3]
        if not R3: continue
        if x['clip'] is not None and x['clip'].contains(Point(R3[0][:, 0].mean(), R3[0][:, 2].mean())): stats['ofen_flaechen'] += 1; continue
        for r in R3: r[:, 1] -= gz
        tx = TEX.get(pid); uvs = None; img = None
        if tx:
            img, d = tx
            try:
                uvs = []
                for r, rid in zip(R3, rids):
                    q = np.array(d[rid]).reshape(-1, 2)
                    if len(q) == len(r) + 1: q = q[:-1]
                    if len(q) != len(r): raise KeyError
                    uvs.append(q)
            except KeyError:
                uvs = None; img = None
        parts = [(R3, uvs)]
        # Café: Tür in die Wand schneiden, die der Türmitte am nächsten liegt (senkrecht, < 1,5 m Abstand)
        if kind == 'W' and uvs is not None and not cafe_done:
            P = R3[0]; e = P[np.argmax(np.hypot(P[:, 0] - P[0, 0], P[:, 2] - P[0, 2]))] - P[0]
            L = math.hypot(e[0], e[2])
            if L > 4:
                dx, dz = e[0] / L, e[2] / L
                s0 = (CAFE_DOOR[0] - P[0, 0]) * dx + (CAFE_DOOR[1] - P[0, 2]) * dz
                off = abs((CAFE_DOOR[0] - P[0, 0]) * -dz + (CAFE_DOOR[1] - P[0, 2]) * dx)
                ts = (P[:, 0] - P[0, 0]) * dx + (P[:, 2] - P[0, 2]) * dz
                if off < 1.5 and ts.min() + 1.5 < s0 < ts.max() - 1.5 and P[:, 1].min() < 0.5:
                    parts = cut_door(R3, uvs, (dx, dz, CAFE_W + 0.2, CAFE_H + 0.1, s0)); cafe_done = True
                    log(f'Café-Tür in LOD2-Wand von {b["id"]} geschnitten (Wand {off:.2f} m von der OSM-Kante)')
        for R3p, uvp in parts:
            tri, n = triangulate(R3p)
            if tri is None or not len(tri): continue
            pts = np.concatenate(R3p); uv = np.concatenate(uvp) if uvp is not None else None
            for a, bb, cc in tri: vol += pts[a] @ np.cross(pts[bb], pts[cc]) / 6
            if kind in ('G',): continue  # Bodenplatte: liegt unter dem Gelände, nur für die Volumenprüfung
            faces.append([pts, tri, n, uv, img if uvp is not None else None, kind])
    if vol < 0:  # Flächen zeigen nach innen -> ganzes Gebäude umdrehen
        stats['umgedreht'] += 1
        for f in faces: f[1] = f[1][:, ::-1]; f[2] = -f[2]
    stats['volumen'] += abs(vol)
    # Sockel-Schürzen: untere Kanten der Wände 3 m nach unten verlängern (UV der Kante bleibt -> Foto-Unterkante gestreckt)
    skirts = []
    for f in faces:
        if f[5] != 'W': continue
        pts, tri = f[0], f[1]
        # Randkanten (in genau einem Dreieck) mit beiden Enden am Boden
        ec = defaultdict(int)
        for t in tri:
            for k in range(3): ec[(t[k], t[(k + 1) % 3])] += 1
        for (a, bb) in list(ec):
            if (bb, a) in ec: continue
            ymin = pts[:, 1].min()
            if ymin < 2.0 and pts[a][1] < ymin + 0.15 and pts[bb][1] < ymin + 0.15 and np.hypot(*(pts[a] - pts[bb])[[0, 2]]) > 0.05:
                q = np.array([pts[a], pts[bb], pts[bb] - [0, SKIRT, 0], pts[a] - [0, SKIRT, 0]])
                uv = None if f[3] is None else np.array([f[3][a], f[3][bb], f[3][bb], f[3][a]])
                # Kante a->b läuft im Dreieck gegen den Uhrzeigersinn (von außen): Schürze b->a unten fortsetzen
                skirts.append([q, np.array([[1, 0, 3], [1, 3, 2]]), f[2], uv, f[4], 'S'])
    for s in skirts:
        cr = np.cross(s[0][s[1][0][1]] - s[0][s[1][0][0]], s[0][s[1][0][2]] - s[0][s[1][0][0]])
        if cr @ s[2] < 0: s[1] = s[1][:, ::-1]
    faces += skirts
    stats['schuerzen'] += len(skirts)
    ring = list(x['foot'].exterior.coords)[:-1] if x['foot'].geom_type == 'Polygon' else list(max(x['foot'].geoms, key=lambda g: g.area).exterior.coords)[:-1]
    polys_by_tile[(ti, tj)].append({'id': x['id'], 'faces': faces, 'ring': ring, 'h': float(max(f[0][:, 1].max() for f in faces)) if faces else 0})
log(f'Gebäude umgedreht (Volumen negativ): {int(stats["umgedreht"])}, im Hochofen-Grundriss entfernte Flächen: {int(stats["ofen_flaechen"])}, Schürzen: {int(stats["schuerzen"])}, Café-Tür: {cafe_done}')


# ------------------------------------------------------------------ Ausschnitte (Charts) und Atlas-Packen
def chart_for(face):
    """Ausschnitt des Quellbilds für eine Fläche, am kleinsten umschließenden (gedrehten) Rechteck ausgerichtet.
    Rückgabe: (Bildname, Ursprung o, Achse e1, Achse e2, Quell-Pixel je Ziel-Pixel k1/k2, Zielgröße cw/ch, px)"""
    pts, tri, n, uv, img, kind = face
    Wi, Hi = src_size(img)
    px = np.stack([uv[:, 0] * Wi, (1 - uv[:, 1]) * Hi], 1)
    a3 = sum(np.linalg.norm(np.cross(pts[b] - pts[a], pts[c] - pts[a])) / 2 for a, b, c in tri)
    cr2 = lambda u, v: u[0] * v[1] - u[1] * v[0]
    a2 = sum(abs(cr2(px[b] - px[a], px[c] - px[a])) / 2 for a, b, c in tri)
    ds = math.sqrt(a2 / a3) if a3 > 1e-3 and a2 > 1e-3 else 1.0
    s = min(1.0, DENS / ds)
    try:
        rr = np.array(Polygon(px).minimum_rotated_rectangle.exterior.coords)[:4]
        if len(rr) < 4 or np.linalg.norm(rr[1] - rr[0]) < 1e-6 or np.linalg.norm(rr[3] - rr[0]) < 1e-6: raise ValueError
    except Exception:
        x0, y0 = px.min(0); x1, y1 = px.max(0); rr = np.array([[x0, y0], [x1 + 1e-3, y0], [x1 + 1e-3, y1 + 1e-3], [x0, y1 + 1e-3]])
    e1 = rr[1] - rr[0]; e2 = rr[3] - rr[0]; L1 = np.linalg.norm(e1); L2 = np.linalg.norm(e2); e1 /= L1; e2 /= L2
    M = 1.0  # Rand im Quellbild (px)
    o = rr[0] - M * e1 - M * e2; L1 += 2 * M; L2 += 2 * M
    cw, ch = max(2, int(math.ceil(L1 * s))), max(2, int(math.ceil(L2 * s)))
    lim = PAGE - 2 * PAD
    if cw > lim or ch > lim: k = lim / max(cw, ch); cw, ch = max(2, int(cw * k)), max(2, int(ch * k))
    return (img, o, e1, e2, L1 / cw, L2 / ch, cw, ch, px)


def render_chart(c):
    """Ausschnitt samt Rand (PAD) aus dem Quellbild holen (affine Abbildung, bei starker Verkleinerung vorher gemittelt)"""
    img, o, e1, e2, k1, k2, cw, ch, px = c
    im, fd = src_img(img)
    o = o / fd; k1, k2 = k1 / fd, k2 / fd  # in Pixel des (evtl. verkleinert dekodierten) Bildes
    f = int(max(1, min(k1, k2)))
    # nur den benötigten Bereich (mit Rand) herausschneiden
    corners = np.array([o + a * e1 * k1 * (cw + 2 * PAD) + b * e2 * k2 * (ch + 2 * PAD) - PAD * (k1 * e1 + k2 * e2) for a in (0, 1) for b in (0, 1)])
    bx0, by0 = np.floor(corners.min(0)).astype(int) - 2; bx1, by1 = np.ceil(corners.max(0)).astype(int) + 2
    bx0, by0 = max(0, bx0), max(0, by0); bx1, by1 = min(im.width, max(bx0 + 1, bx1)), min(im.height, max(by0 + 1, by1))
    work = im.crop((bx0, by0, bx1, by1))
    if f >= 2: work = work.reduce(f)
    oo = (o - [bx0, by0]) / f; kk1, kk2 = k1 / f, k2 / f
    # Ziel-Pixel (X, Y) -> Quelle oo + (X - PAD) * kk1 * e1 + (Y - PAD) * kk2 * e2
    a, b = kk1 * e1[0], kk2 * e2[0]; d, e = kk1 * e1[1], kk2 * e2[1]
    cc = oo[0] - PAD * (a + b); ff = oo[1] - PAD * (d + e)
    return work.transform((cw + 2 * PAD, ch + 2 * PAD), Image.AFFINE, (a, b, cc, d, e, ff), resample=Image.BICUBIC)


def chart_uv(c, X, Y):
    """Atlas-Pixel der Eckpunkte eines Ausschnitts, der bei (X, Y) liegt"""
    img, o, e1, e2, k1, k2, cw, ch, px = c
    d = px - o
    return np.stack([X + PAD + (d @ e1) / k1, Y + PAD + (d @ e2) / k2], 1)


def pack(sizes):
    """Skyline-Packer (unten-links): Liste (w,h) -> [(seite, x, y)], Seitengrößen [(w,h)] als Zweierpotenzen"""
    order = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0]))
    pages = []; place = [None] * len(sizes)

    def fit(sky, w, h):
        best = None
        for si in range(len(sky)):
            x = sky[si][0]
            if x + w > PAGE: break
            top = 0; j = si
            while j < len(sky) and sky[j][0] < x + w: top = max(top, sky[j][2]); j += 1
            if top + h > PAGE: continue
            if best is None or top < best[1]: best = (x, top)
        return best

    def put(sky, x, y, w, h):
        out = []
        for sx, sw, sy in sky:
            ex = sx + sw
            if ex <= x or sx >= x + w: out.append([sx, sw, sy]); continue
            if sx < x: out.append([sx, x - sx, sy])
            if ex > x + w: out.append([x + w, ex - x - w, sy])
        out.append([x, w, y + h]); out.sort()
        m = []  # gleiche Nachbarhöhen zusammenfassen
        for seg in out:
            if m and m[-1][2] == seg[2] and m[-1][0] + m[-1][1] == seg[0]: m[-1][1] += seg[1]
            else: m.append(seg)
        sky[:] = m

    for i in order:
        w, h = sizes[i]; done = False
        for pi, pg in enumerate(pages):
            r = fit(pg, w, h)
            if r: put(pg, r[0], r[1], w, h); place[i] = (pi, r[0], r[1]); done = True; break
        if not done:
            pg = [[0, PAGE, 0]]; pages.append(pg); r = fit(pg, w, h); put(pg, r[0], r[1], w, h); place[i] = (len(pages) - 1, r[0], r[1])
    p2 = lambda v: 1 << max(6, int(math.ceil(math.log2(max(v, 1)))))
    dims = []
    for pi in range(len(pages)):
        mw = max(place[i][1] + sizes[i][0] for i in range(len(sizes)) if place[i][0] == pi)
        mh = max(place[i][2] + sizes[i][1] for i in range(len(sizes)) if place[i][0] == pi)
        dims.append((p2(mw), p2(mh)))
    return place, dims


os.makedirs(A.out, exist_ok=True)
for f in os.listdir(A.out):
    if f.startswith('t') and (f.endswith('.bin') or f.endswith('.webp')): os.remove(os.path.join(A.out, f))
only = {tuple(map(int, s.split(','))) for s in A.only.split(';') if s}
index = {'quelle': 'Administration du cadastre et de la topographie (ACT), Luxembourg – Bâtiments 3D 2023, CC0',
         'tile': TILE, 'qpos': QPOS, 'skirt': SKIRT, 'dens': DENS, 'tiles': [], 'covered': covered,
         'parking_ways': list(PARKING_WAYS), 'skipped': {k: v for k, v in cnt.items() if k}}
tot = defaultdict(int)
for (ti, tj), blds in sorted(polys_by_tile.items()):
    if only and (ti, tj) not in only: continue
    charts, refs = [], []
    for bi, bd in enumerate(blds):
        for fi, f in enumerate(bd['faces']):
            if f[4] is None: continue
            charts.append(chart_for(f)); refs.append((bi, fi))
    GREY = len(charts)  # einfarbige Ausweich-Fläche für Polygone ohne Foto
    sizes = [(c[6] + 2 * PAD, c[7] + 2 * PAD) for c in charts] + [(8, 8)]
    place, dims = pack(sizes)
    pages = [Image.new('RGB', d, (128, 128, 128)) for d in dims]
    for k, c in enumerate(charts):
        pi, X, Y = place[k]; pages[pi].paste(render_chart(c), (X, Y))
    pg, gx, gy = place[GREY]; pages[pg].paste((150, 148, 142), (gx, gy, gx + 8, gy + 8))
    # Geometrie je Seite
    per_page = [dict(pos=[], uv=[], idx=[], runs=[]) for _ in pages]
    cmap = {r: k for k, r in enumerate(refs)}
    cx, cz = (ti + 0.5) * TILE, (tj + 0.5) * TILE
    for bi, bd in enumerate(blds):
        for fi, f in enumerate(bd['faces']):
            pts, tri, n, uv, img, kind = f
            k = cmap.get((bi, fi))
            if k is None: pi = place[GREY][0]; U = np.tile([(place[GREY][1] + 4) / dims[pi][0], (place[GREY][2] + 4) / dims[pi][1]], (len(pts), 1))
            else:
                pi, X, Y = place[k]; U = chart_uv(charts[k], X, Y) / dims[pi]
            P = per_page[pi]
            # Läufe: Eckpunkte eines Gebäudes liegen je Seite zusammenhängend (Schleife geht Gebäude für Gebäude)
            if not P['runs'] or P['runs'][-1][0] != bi: P['runs'].append([bi, len(P['pos']), 0])
            base = len(P['pos'])
            P['pos'].extend(pts.tolist()); P['uv'].extend(U.tolist()); P['idx'].extend((tri + base).ravel().tolist())
            P['runs'][-1][2] = len(P['pos']) - P['runs'][-1][1]
    name = f't{ti}_{tj}'
    tinfo = {'i': ti, 'j': tj, 'cx': cx, 'cz': cz, 'pages': [], 'b': [[bd['id'], round(bd['h'], 1), [round(v, 2) for p in bd['ring'] for v in p]] for bd in blds]}
    buf = bytearray(b'LOD2'); buf += struct.pack('<I', len(pages))
    for pi, P in enumerate(per_page):
        nv = len(P['pos'])
        pos = np.array(P['pos'], dtype=np.float64).reshape(-1, 3); uv = np.array(P['uv'], dtype=np.float64).reshape(-1, 2); idx = np.array(P['idx'], dtype=np.int64)
        tinfo['pages'].append({'w': pages[pi].width, 'h': pages[pi].height, 'v': nv, 't': len(idx) // 3})
        q = np.round(np.stack([(pos[:, 0] - cx) / QPOS, pos[:, 1] / QPOS, (pos[:, 2] - cz) / QPOS], 1))
        assert np.abs(q).max() < 32767, f'{name}: Position außerhalb int16'
        uvq = np.clip(np.round(uv * 65535), 0, 65535)
        buf += struct.pack('<III', nv, len(idx), len(P['runs']))
        buf += np.array([[r[0], r[1], r[2]] for r in P['runs']], dtype=np.uint32).tobytes()
        buf += q.astype('<i2').tobytes(); buf += uvq.astype('<u2').tobytes()
        if len(buf) % 4: buf += b'\0' * (4 - len(buf) % 4)
        buf += idx.astype('<u4' if nv > 65535 else '<u2').tobytes()
        if len(buf) % 4: buf += b'\0' * (4 - len(buf) % 4)
        tot['v'] += nv; tot['t'] += len(idx) // 3
        for lv, sc, ql in (('h', 1, 80), ('m', 2, 78), ('f', 8, 72)):
            im = pages[pi] if sc == 1 else pages[pi].resize((max(8, pages[pi].width // sc), max(8, pages[pi].height // sc)), Image.LANCZOS)
            fn = os.path.join(A.out, f'{name}_{pi}_{lv}.webp'); im.save(fn, 'WEBP', quality=ql, method=6)
            tot[lv] += os.path.getsize(fn); tot['px' + lv] += im.width * im.height
    open(os.path.join(A.out, name + '.bin'), 'wb').write(bytes(buf)); tot['bin'] += len(buf)
    index['tiles'].append(tinfo)
    log(f'{name}: {len(blds)} Gebäude, {len(charts)} Ausschnitte, Seiten {dims}')
json.dump(index, open(os.path.join(A.out, 'index.json'), 'w'), separators=(',', ':'))
log(f"Fertig: {len(index['tiles'])} Kacheln, {sum(len(t['pages']) for t in index['tiles'])} Seiten, {tot['v']} Eckpunkte, {tot['t']} Dreiecke")
log(f"Größen: Geometrie {tot['bin'] / 1e6:.1f} MB, Desktop-Fotos {tot['h'] / 1e6:.1f} MB ({tot['pxh'] / 1e6:.0f} MP), Handy {tot['m'] / 1e6:.1f} MB ({tot['pxm'] / 1e6:.0f} MP), fern {tot['f'] / 1e6:.1f} MB ({tot['pxf'] / 1e6:.1f} MP), index {os.path.getsize(os.path.join(A.out, 'index.json')) / 1e3:.0f} kB")
