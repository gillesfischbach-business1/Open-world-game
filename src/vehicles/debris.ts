import { Color3, Matrix, MeshBuilder, PBRMaterial, Quaternion, Vector3, type Mesh, type Scene } from '@babylonjs/core';

/**
 * Trümmer bei harten Zusammenstößen: Plastik-/Blechteile und Glassplitter fliegen weg, springen und bleiben liegen.
 * Je Sorte eine Thin-Instance-Fläche (2 Zeichenaufrufe), höchstens 120 Teile gleichzeitig.
 */
interface Piece { p: Vector3; v: Vector3; r: Vector3; w: Vector3; s: number; life: number; ground: number; glass: boolean; }
export class Debris {
  private parts: Piece[] = []; private meshes: Mesh[]; private bufs = [new Float32Array(16 * 120), new Float32Array(16 * 120)];
  private M = new Matrix(); private q = new Quaternion(); private sc = new Vector3();
  constructor(scene: Scene) {
    const mk = (name: string, c: Color3, metal: number, rough: number, alpha = 1) => {
      const m = MeshBuilder.CreateBox(name, { width: 1, height: 0.25, depth: 0.7 }, scene), mat = new PBRMaterial(name, scene);
      mat.albedoColor = c; mat.metallic = metal; mat.roughness = rough; mat.alpha = alpha; m.material = mat; m.isPickable = false; m.alwaysSelectAsActiveMesh = true; return m;
    };
    this.meshes = [mk('truemmer', new Color3(0.08, 0.08, 0.09), 0.3, 0.6), mk('glassplitter', new Color3(0.55, 0.7, 0.75), 0.6, 0.05, 0.7)];
    this.meshes.forEach((m, i) => { m.thinInstanceSetBuffer('matrix', this.bufs[i], 16, false); m.thinInstanceCount = 0; m.isVisible = false; });
  }
  /** Teile an Punkt p erzeugen, Richtung n, Stärke (Aufprallgeschwindigkeit m/s), Bodenhöhe */
  burst(p: Vector3, n: Vector3, speed: number, ground: number, rnd: () => number = Math.random) {
    const k = Math.min(16, Math.round(speed * 0.9));
    for (let i = 0; i < k; i++) {
      if (this.parts.length >= 120) this.parts.shift();
      const glass = rnd() < 0.45, s = glass ? 0.05 + rnd() * 0.08 : 0.08 + rnd() * 0.22;
      const v = n.scale(speed * (0.15 + rnd() * 0.35)).addInPlaceFromFloats((rnd() - 0.5) * 4, 1.5 + rnd() * 3.5, (rnd() - 0.5) * 4);
      this.parts.push({ p: p.clone(), v, r: new Vector3(rnd() * 6, rnd() * 6, rnd() * 6), w: new Vector3((rnd() - 0.5) * 20, (rnd() - 0.5) * 20, (rnd() - 0.5) * 20), s, life: 25 + rnd() * 10, ground, glass });
    }
  }
  update(dt: number) {
    const n = [0, 0];
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const q = this.parts[i]; q.life -= dt; if (q.life <= 0) { this.parts.splice(i, 1); continue; }
      if (q.p.y > q.ground + 0.02 || q.v.y > 0) { q.v.y -= 9.81 * dt; q.p.addInPlace(q.v.scale(dt)); q.r.addInPlace(q.w.scale(dt)); }
      if (q.p.y < q.ground + 0.02) { q.p.y = q.ground + 0.02; q.v.y = Math.abs(q.v.y) > 1.5 ? -q.v.y * 0.3 : 0; q.v.x *= 0.6; q.v.z *= 0.6; q.w.scaleInPlace(0.5); if (q.v.y === 0) { q.r.x = 0; q.r.z = 0; } }
    }
    for (const q of this.parts) {
      const k = q.glass ? 1 : 0; if (n[k] >= 120) continue;
      Quaternion.FromEulerAnglesToRef(q.r.x, q.r.y, q.r.z, this.q); this.sc.set(q.s, q.s, q.s);
      Matrix.ComposeToRef(this.sc, this.q, q.p, this.M); this.M.copyToArray(this.bufs[k], 16 * n[k]++);
    }
    this.meshes.forEach((m, k) => { m.thinInstanceCount = n[k]; m.isVisible = n[k] > 0; if (n[k]) m.thinInstanceBufferUpdated('matrix'); });
  }
}
