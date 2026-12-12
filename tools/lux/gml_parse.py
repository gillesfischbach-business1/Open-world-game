#!/usr/bin/env python3
"""CityGML-LOD2 (ACT Luxemburg, Bâtiments 3D) lesen und Gebäude eines Rechtecks (LUREF) als Python-Pickle zwischenspeichern.

Aufruf: python3 -I tools/lux/gml_parse.py <datei.gml> <ausgabe.pkl> E0 N0 E1 N1
Koordinaten im Ergebnis: (E, N, h) – die Datei speichert (N, E, h).
Ergebnis: {'buildings': [ {id, mh, surf: [(art, polyId, [ring_xyz...], [ringIds...])]} ], 'tex': {polyId: (bild, {ringId: [u,v,...]})}}
Art: G = Boden, R = Dach, W = Wand, r/w = Dach/Wand eines Anbaus (BuildingInstallation).
"""
import pickle, sys
from lxml import etree

GML = '{http://www.opengis.net/gml}'; BLDG = '{http://www.opengis.net/citygml/building/2.0}'; APP = '{http://www.opengis.net/citygml/appearance/2.0}'
KIND = {BLDG + 'GroundSurface': 'G', BLDG + 'RoofSurface': 'R', BLDG + 'WallSurface': 'W', BLDG + 'ClosureSurface': 'C',
        BLDG + 'OuterCeilingSurface': 'R', BLDG + 'OuterFloorSurface': 'G'}


def main(src, dst, E0, N0, E1, N1):
    out = []; need = set(); tex = {}
    ctx = etree.iterparse(src, events=('end',), tag=(BLDG + 'Building', APP + 'ParameterizedTexture'), huge_tree=True)
    nb = 0
    for _, el in ctx:
        if el.tag == BLDG + 'Building':
            nb += 1
            surf = []; inside = False
            for s in el.iter(*KIND.keys()):
                k = KIND[s.tag]
                if any(a.tag == BLDG + 'BuildingInstallation' for a in s.iterancestors()): k = k.lower()
                for poly in s.iter(GML + 'Polygon'):
                    rings, rids = [], []
                    for part in ('exterior', 'interior'):
                        for pe in poly.findall(GML + part):
                            lr = pe.find(GML + 'LinearRing'); pl = lr.find(GML + 'posList')
                            v = list(map(float, pl.text.split()))
                            # EPSG:2169 hat die Achsreihenfolge Hochwert, Rechtswert (N, E) – hier auf (E, N, h) drehen
                            for i in range(0, len(v), 3): v[i], v[i + 1] = v[i + 1], v[i]
                            rings.append(v); rids.append(lr.get(GML + 'id'))
                    if not rings: continue
                    r0 = rings[0]
                    for i in range(0, len(r0), 3):
                        if E0 <= r0[i] <= E1 and N0 <= r0[i + 1] <= N1: inside = True
                    surf.append((k, poly.get(GML + 'id'), rings, rids))
            if inside:
                mh = el.find(BLDG + 'measuredHeight')
                out.append({'id': el.get(GML + 'id'), 'mh': float(mh.text) if mh is not None else None, 'surf': surf})
                for s in surf: need.add(s[1])
        else:
            img = el.find(APP + 'imageURI').text
            for t in el.findall(APP + 'target'):
                pid = t.get('uri', '').lstrip('#')
                if pid not in need: continue
                d = {}
                for tc in t.iter(APP + 'textureCoordinates'):
                    d[tc.get('ring', '').lstrip('#')] = list(map(float, tc.text.split()))
                tex[pid] = (img, d)
        el.clear()
        while el.getprevious() is not None: del el.getparent()[0]
    pickle.dump({'buildings': out, 'tex': tex}, open(dst, 'wb'))
    print(f'{src}: {nb} Gebäude gelesen, {len(out)} im Rechteck, {len(tex)} Flächen mit Foto')


if __name__ == '__main__':
    a = sys.argv; main(a[1], a[2], *map(float, a[3:7]))
