import { Mesh, VertexData, VertexBuffer, Vector3, type Scene, type AbstractMesh, type InstancedMesh } from '@babylonjs/core';
import { luxAtlas, PLATES } from '../world/luxatlas';
import type { Car, Traffic } from './traffic';

/**
 * Luxemburger Kennzeichen mit eigener Nummer je Auto – ohne zusätzliche Zeichenaufrufe je Auto:
 * - fahrende Autos: die Kennzeichen-Fläche der Vorlage (Instanz) wird ausgeblendet; alle Schilder liegen stattdessen
 *   in EINEM Mesh, dessen Eckpunkte jedes Bild an die Autos gesetzt werden (20 Eckpunkte je Auto).
 * - geparkte Autos (verschmolzen in traffic.parkStatic): die UV-Koordinaten werden je Auto in eine andere Atlas-Zelle verschoben.
 */
const PER = 20; // Eckpunkte je Auto (vorne + hinten, je 5×2)

interface Slot { car: Car; inst: AbstractMesh; pos: Float32Array; nor: Float32Array; }

export class Plates {
  mesh: Mesh; private cap: number; private slots: (Slot | null)[]; private byCar = new Map<Car, number>();
  private P: Float32Array; private N: Float32Array; private U: Float32Array; private I: number[] = [];
  private v = new Vector3(); private n = new Vector3(); private r = 12345; private uvDirty = false; private idxDirty = false;
  /** Sichtweite der Schilder (m) */ viewDist = 90;
  constructor(private scene: Scene, private traffic: Traffic, cap = 80) {
    this.cap = cap; this.slots = new Array(cap).fill(null);
    this.P = new Float32Array(cap * PER * 3); this.N = new Float32Array(cap * PER * 3); this.U = new Float32Array(cap * PER * 2);
    const vd = new VertexData(); vd.positions = this.P; vd.normals = this.N; vd.uvs = this.U; vd.indices = [0, 0, 0];
    this.mesh = new Mesh('kennzeichen_verkehr', scene); vd.applyToMesh(this.mesh, true);
    this.mesh.material = luxAtlas(scene).mat; this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.receiveShadows = true;
    scene.onBeforeRenderObservable.add(() => this.update());
  }
  private rnd() { this.r = (this.r * 1664525 + 1013904223) >>> 0; return this.r / 4294967296; }
  /** Zellen-Versatz für eine zufällige Nummer (Zelle 0 ist die Vorlage) */
  private cellShift(): [number, number] {
    const A = luxAtlas(this.scene), c0 = A.plates[0], c = A.plates[1 + Math.floor(this.rnd() * (PLATES - 1))];
    return [c.u0 - c0.u0, c.v0 - c0.v0];
  }
  private add(c: Car): boolean {
    const inst = c.meshes.find(m => m.name === 'kennzeichen'); if (!inst) return false;
    const src = ((inst as InstancedMesh).sourceMesh ?? inst) as Mesh;
    const pos = src.getVerticesData(VertexBuffer.PositionKind), nor = src.getVerticesData(VertexBuffer.NormalKind), uv = src.getVerticesData(VertexBuffer.UVKind), idx = src.getIndices();
    if (!pos || !nor || !uv || !idx || pos.length / 3 > PER) return false;
    const k = this.slots.indexOf(null); if (k < 0) return false;
    inst.isVisible = false;
    this.slots[k] = { car: c, inst, pos: Float32Array.from(pos), nor: Float32Array.from(nor) }; this.byCar.set(c, k);
    const [du, dv] = this.cellShift(), nv = pos.length / 3;
    for (let i = 0; i < PER; i++) { const j = Math.min(i, nv - 1); this.U[(k * PER + i) * 2] = uv[j * 2] + du; this.U[(k * PER + i) * 2 + 1] = uv[j * 2 + 1] + dv; }
    for (const x of idx) this.I.push(k * PER + x);
    this.uvDirty = this.idxDirty = true;
    return true;
  }
  private remove(k: number) {
    const s = this.slots[k]; if (!s) return; this.byCar.delete(s.car); this.slots[k] = null;
    this.I = this.I.filter(x => Math.floor(x / PER) !== k); this.idxDirty = true;
    this.P.fill(0, k * PER * 3, (k + 1) * PER * 3);
  }
  update() {
    const all = this.traffic.all, live = new Set(all);
    for (let k = 0; k < this.cap; k++) { const s = this.slots[k]; if (s && (!live.has(s.car) || s.car.root.isDisposed())) this.remove(k); }
    for (const c of all) if (!this.byCar.has(c)) this.add(c);
    const cam = this.scene.activeCamera?.globalPosition, vd2 = this.viewDist * this.viewDist;
    for (let k = 0; k < this.cap; k++) {
      const s = this.slots[k]; if (!s) continue;
      const o = k * PER * 3, c = s.car;
      const show = c.root.isEnabled() && (!cam || Vector3.DistanceSquared(cam, c.pos) < vd2);
      if (!show) { if (this.P[o] !== 0 || this.P[o + 1] !== 0) this.P.fill(0, o, o + PER * 3); continue; }
      const W = s.inst.computeWorldMatrix(true), nv = s.pos.length / 3;
      for (let i = 0; i < PER; i++) {
        const j = Math.min(i, nv - 1);
        Vector3.TransformCoordinatesFromFloatsToRef(s.pos[j * 3], s.pos[j * 3 + 1], s.pos[j * 3 + 2], W, this.v);
        Vector3.TransformNormalFromFloatsToRef(s.nor[j * 3], s.nor[j * 3 + 1], s.nor[j * 3 + 2], W, this.n); this.n.normalize();
        this.P[o + i * 3] = this.v.x; this.P[o + i * 3 + 1] = this.v.y; this.P[o + i * 3 + 2] = this.v.z;
        this.N[o + i * 3] = this.n.x; this.N[o + i * 3 + 1] = this.n.y; this.N[o + i * 3 + 2] = this.n.z;
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.P, false, false);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.N, false, false);
    if (this.uvDirty) { this.mesh.updateVerticesData(VertexBuffer.UVKind, this.U, false, false); this.uvDirty = false; }
    if (this.idxDirty) { this.mesh.setIndices(this.I.length ? this.I : [0, 0, 0], this.cap * PER); this.idxDirty = false; }
  }
  /** Anzahl fahrender Autos mit Kennzeichen (Test) */
  get count() { return this.byCar.size; }
}

/** Geparkte Autos: je Auto (20 Eckpunkte in Folge) eine eigene Nummer aus dem Atlas. Liefert die Zahl der Schilder. */
export function varyParkedPlates(scene: Scene, meshes: AbstractMesh[]): number {
  const A = luxAtlas(scene), c0 = A.plates[0]; let r = 777, n = 0;
  const rnd = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; };
  for (const m of meshes) {
    if (!(m instanceof Mesh) || m.material !== A.mat) continue;
    const uv = m.getVerticesData(VertexBuffer.UVKind); if (!uv) continue;
    const nv = uv.length / 2, out = Float32Array.from(uv);
    for (let b = 0; b < nv; b += PER) {
      const c = A.plates[1 + Math.floor(rnd() * (PLATES - 1))], du = c.u0 - c0.u0, dv = c.v0 - c0.v0;
      for (let i = b; i < Math.min(nv, b + PER); i++) { out[i * 2] += du; out[i * 2 + 1] += dv; }
      n += 2;
    }
    m.setVerticesData(VertexBuffer.UVKind, out, false);
  }
  return n;
}
