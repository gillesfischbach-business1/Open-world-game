import { Color3, Matrix, MeshBuilder, Quaternion, StandardMaterial, Vector3, type Mesh, type Scene, type TransformNode } from '@babylonjs/core';

/** Lage der Leuchten eines Modells (Meter, Fahrzeug-lokal: +Z vorn, +X links) */
export interface LampPos { tail: [number, number, number]; head: [number, number, number]; }

/**
 * Bremslichter und Blinker aller Fahrzeuge: je Farbe eine Leuchtfläche als Thin-Instance (1 Zeichenaufruf).
 * Bremsen: helles Rot an beiden Rückleuchten (+ dritte Bremsleuchte). Blinker: Orange vorn und hinten, 1,5 Hz.
 */
export class CarLights {
  private red: Mesh; private amber: Mesh; private bufR = new Float32Array(16 * 96 * 3); private bufA = new Float32Array(16 * 96 * 4);
  private M = new Matrix(); private v = new Vector3(); private one = new Vector3(1, 1, 1); private t = 0;
  constructor(scene: Scene) {
    const mk = (name: string, c: Color3, w: number, h: number) => {
      const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: 0.04 }, scene), mat = new StandardMaterial(name, scene);
      mat.disableLighting = true; mat.emissiveColor = c; mat.diffuseColor = Color3.Black(); mat.specularColor = Color3.Black(); m.material = mat;
      m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.thinInstanceCount = 0; return m;
    };
    this.red = mk('bremslicht', new Color3(1.0, 0.06, 0.04), 0.3, 0.12); this.amber = mk('blinker', new Color3(1.0, 0.55, 0.05), 0.16, 0.1);
    this.red.thinInstanceSetBuffer('matrix', this.bufR, 16, false); this.amber.thinInstanceSetBuffer('matrix', this.bufA, 16, false);
  }
  /** Leuchtenpositionen aus den Modell-Meshes „ruecklicht“/„scheinwerfer“ einer Vorlage */
  static measure(root: TransformNode): LampPos {
    const box = (name: string) => {
      const m = root.getChildMeshes(false).find(x => x.name === name); if (!m) return null;
      m.computeWorldMatrix(true); const bi = m.getBoundingInfo().boundingBox; const inv = root.getWorldMatrix().clone().invert();
      const lo = Vector3.TransformCoordinates(bi.minimumWorld, inv), hi = Vector3.TransformCoordinates(bi.maximumWorld, inv), s = root.scaling.x;
      return { lo: lo.scale(s), hi: hi.scale(s) };
    };
    const t = box('ruecklicht'), h = box('scheinwerfer');
    return { tail: t ? [Math.max(Math.abs(t.lo.x), Math.abs(t.hi.x)) - 0.14, (t.lo.y + t.hi.y) / 2, Math.min(t.lo.z, t.hi.z) - 0.02] : [0.7, 0.85, -2.2],
      head: h ? [Math.max(Math.abs(h.lo.x), Math.abs(h.hi.x)) - 0.08, (h.lo.y + h.hi.y) / 2 - 0.04, Math.max(h.lo.z, h.hi.z) + 0.02] : [0.7, 0.7, 2.2] };
  }
  /**
   * Leuchten setzen: je Auto Lage (Wurzel-Matrix), Bremsen ja/nein, Blinker −1 links / 1 rechts / 2 Warnblinker.
   */
  update(dt: number, cars: Array<{ root: TransformNode; braking: boolean; blink: number; lamps: LampPos; visible: boolean }>) {
    this.t += dt; const on = (this.t * 1.5) % 1 < 0.5;
    let nr = 0, na = 0;
    for (const c of cars) {
      if (!c.visible || (!c.braking && !c.blink)) continue;
      const W = c.root.computeWorldMatrix(true), L = c.lamps, rq = c.root.rotationQuaternion ?? Quaternion.Identity();
      const put = (buf: Float32Array, i: number, x: number, y: number, z: number, back: boolean) => {
        this.v.set(x, y, z); Vector3.TransformCoordinatesToRef(this.v, W, this.v);
        void back; Matrix.ComposeToRef(this.one, rq, this.v, this.M); this.M.copyToArray(buf, 16 * i);
      };
      const s = 1 / c.root.scaling.x; // Leuchtenmaße sind in Metern, die Wurzel ist skaliert
      if (c.braking && nr + 3 <= 96 * 3) { for (const sx of [-1, 1]) put(this.bufR, nr++, sx * L.tail[0] * s, L.tail[1] * s, L.tail[2] * s, true); put(this.bufR, nr++, 0, (L.tail[1] + 0.45) * s, (L.tail[2] + 0.35) * s, true); }
      if (c.blink && on && na + 4 <= 96 * 4) for (const sx of c.blink === 2 ? [-1, 1] : [-c.blink]) {
        // rechts = −X (Fahrzeug-lokal)
        put(this.bufA, na++, sx * (L.tail[0] + 0.1) * s, (L.tail[1] - 0.06) * s, L.tail[2] * s, true);
        put(this.bufA, na++, sx * L.head[0] * s, L.head[1] * s, L.head[2] * s, false);
      }
    }
    this.red.thinInstanceCount = nr; this.amber.thinInstanceCount = na;
    if (nr) this.red.thinInstanceBufferUpdated('matrix'); if (na) this.amber.thinInstanceBufferUpdated('matrix');
    this.red.isVisible = nr > 0; this.amber.isVisible = na > 0;
  }
}
