import { Mesh, VertexData, StandardMaterial, type Scene } from '@babylonjs/core';

/** Ebene, die keine Kamera zeigt (Kameras haben 0x0FFFFFFF); die Schattenkarte prüft die Ebene nicht. */
export const NUR_SCHATTEN = 0x10000000;

/**
 * Schatten-Stellvertreter: fasst viele unbewegte Meshes je Rasterzelle zu EINEM Mesh zusammen, das nur in die
 * Schattenkarte gezeichnet wird (Material egal, nur Lage). Die Originale bleiben sichtbar, werfen aber selbst
 * keinen Schatten mehr.
 * Grund (S20-FE-Simulator, tools/devicetest/s20fe.mjs): 103 LOD2-Fotoseiten × 2 Schattenstufen = 206 Zeichenaufrufe
 * nur für Gebäudeschatten; die Babylon-Verwaltung je Aufruf kostete auf dem Handy mehr als das Zeichnen.
 * Voraussetzung: Eckpunkte liegen schon in Weltkoordinaten (Weltmatrix = Einheit, eingefroren).
 * @param zelle Kantenlänge einer Rasterzelle in Metern
 */
export function schattenStellvertreter(meshes: Mesh[], scene: Scene, zelle = 500): Mesh[] {
  const gruppen = new Map<string, Mesh[]>();
  for (const m of meshes) {
    const c = m.getBoundingInfo().boundingBox.centerWorld, k = `${Math.floor(c.x / zelle)}_${Math.floor(c.z / zelle)}`;
    (gruppen.get(k) ?? gruppen.set(k, []).get(k)!).push(m);
  }
  const mat = new StandardMaterial('schatten_stellvertreter', scene); mat.disableLighting = true;
  const out: Mesh[] = [];
  for (const [k, list] of gruppen) {
    let nv = 0, ni = 0;
    for (const m of list) { nv += m.getTotalVertices(); ni += m.getTotalIndices(); }
    const pos = new Float32Array(nv * 3), ind = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let ov = 0, oi = 0;
    for (const m of list) {
      const p = m.getVerticesData('position'), i = m.getIndices(); if (!p || !i) continue;
      pos.set(p, ov * 3); for (let q = 0; q < i.length; q++) ind[oi + q] = i[q] + ov;
      ov += p.length / 3; oi += i.length;
    }
    const vd = new VertexData(); vd.positions = pos; vd.indices = ind;
    const s = new Mesh('schatten_' + k, scene); vd.applyToMesh(s, false);
    s.material = mat; s.layerMask = NUR_SCHATTEN; s.isPickable = false; s.receiveShadows = false;
    s.freezeWorldMatrix(); s.doNotSyncBoundingInfo = true;
    out.push(s);
  }
  return out;
}
