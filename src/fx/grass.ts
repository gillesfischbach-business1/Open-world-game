import { Mesh, VertexData, PBRMaterial, DynamicTexture, Texture, Color3, Vector3, type Scene, type Camera } from '@babylonjs/core';
import type { WorldData } from '../world/data';
import { makeHeight } from '../world/data';
import { WindPlugin } from './surface';

/**
 * Grasbüschel in der Nähe der Kamera (ab Stufe mid): kleine gekreuzte Halm-Karten mit Wind, nur auf echten Rasenflächen
 * (Maske aus den Kartendaten: Straßen samt Gehwegen, Wege, Plätze, Parkplätze, Gebäude, Wasser und Sportplätze sind frei).
 * Eine Zeichnung für alle Büschel; nach je 3 m Kamerabewegung neu verteilt, zum Rand hin kleiner (kein harter Rand).
 */
export class Grass {
  mesh: Mesh; private mask: Uint8Array; private mw: number; private mh: number; private x0: number; private z0: number;
  private buf: Float32Array; private last = new Vector3(1e9, 0, 1e9); private h: (x: number, z: number) => number; private R: number;
  constructor(private scene: Scene, private camera: Camera, w: WorldData, private max: number) {
    this.h = makeHeight(w); this.R = Math.sqrt(max / 1.1 / Math.PI); // Dichte ≈ 1,1 Büschel je m²
    // ---- Maske (1 m je Zelle) ----
    const a = w.area; this.x0 = a.x0; this.z0 = a.z0; this.mw = Math.ceil(a.x1 - a.x0); this.mh = Math.ceil(a.z1 - a.z0);
    const cv = document.createElement('canvas'); cv.width = this.mw; cv.height = this.mh;
    const g = cv.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#fff'; g.fillRect(0, 0, this.mw, this.mh);
    g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineCap = 'round'; g.lineJoin = 'round';
    const poly = (f: number[]) => { if (f.length < 6) return; g.beginPath(); g.moveTo(f[0] - this.x0, f[1] - this.z0); for (let i = 2; i < f.length; i += 2) g.lineTo(f[i] - this.x0, f[i + 1] - this.z0); g.closePath(); g.fill(); g.lineWidth = 1.5; g.stroke(); };
    const line = (f: number[], stride: number, width: number) => { if (f.length < 2 * stride) return; g.lineWidth = width; g.beginPath(); g.moveTo(f[0] - this.x0, f[1] - this.z0); for (let i = stride; i + 1 < f.length; i += stride) g.lineTo(f[i] - this.x0, f[i + 1] - this.z0); g.stroke(); };
    for (const r of w.roads) { const sides = r.sw ?? (r.t === 'n' || r.t === 'p' || r.t === 's' ? 0 : 3); line(r.p, 3, 2 * Math.max(2.2, r.hw) + (sides ? 5.6 : 1.2)); }
    for (const p of w.PA) line(p[1], 2, ((p[2] as { w?: number } | undefined)?.w ?? 2) + 1);
    for (const r of w.rail) line(r.p, 3, 6);
    for (const b of w.B) poly(b[3]);
    const A = w.osm.areas;
    for (const k of ['parking', 'plaza', 'construction', 'farmyard', 'pitch', 'playground', 'water', 'basin', 'pool', 'rock']) for (const f of A[k] || []) poly(f);
    for (const f of w.W) poly(f);
    const img = g.getImageData(0, 0, this.mw, this.mh).data; this.mask = new Uint8Array(this.mw * this.mh);
    for (let i = 0; i < this.mask.length; i++) this.mask[i] = img[i * 4] > 128 ? 1 : 0;
    // Luftbild 2025 als zweite Maske: Gras nur, wo der Boden wirklich grün ist (Gehwege, Plätze, Schotter ohne OSM-Fläche bleiben frei)
    if (!new URLSearchParams(location.search).has('noortho')) this.orthoMask(w);

    // ---- Halm-Textur ----
    const S = 128, tex = new DynamicTexture('grashalme', { width: S, height: S }, scene, true);
    const c = tex.getContext() as CanvasRenderingContext2D; c.clearRect(0, 0, S, S); let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let k = 0; k < 70; k++) {
      const x = 6 + rnd() * (S - 12), hgt = S * (0.45 + rnd() * 0.55), bend = (rnd() - 0.5) * 26, wd = 1.6 + rnd() * 2.2;
      const gr = c.createLinearGradient(0, S, 0, S - hgt); const l = 0.75 + rnd() * 0.4, y = rnd() < 0.18;
      gr.addColorStop(0, `rgb(${40 * l | 0},${62 * l | 0},${22 * l | 0})`); gr.addColorStop(1, y ? `rgb(${150 * l | 0},${150 * l | 0},${70 * l | 0})` : `rgb(${105 * l | 0},${140 * l | 0},${52 * l | 0})`);
      c.fillStyle = gr; c.beginPath(); c.moveTo(x - wd, S); c.quadraticCurveTo(x + bend * 0.3, S - hgt * 0.6, x + bend, S - hgt); c.quadraticCurveTo(x + bend * 0.3 + wd * 0.3, S - hgt * 0.6, x + wd, S); c.closePath(); c.fill();
    }
    tex.update(); tex.hasAlpha = true; tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const m = new PBRMaterial('grasbueschel', scene);
    m.albedoTexture = tex; m.useAlphaFromAlbedoTexture = true; m.transparencyMode = PBRMaterial.MATERIAL_ALPHATEST; m.alphaCutOff = 0.4;
    m.backFaceCulling = false; m.metallic = 0; m.roughness = 0.9; m.albedoColor = new Color3(0.62, 0.7, 0.5); m.environmentIntensity = 0.6;
    new WindPlugin(m, 14, 0.02);
    // ---- Büschel: drei gekreuzte Karten, Normalen nach oben (weiches Licht wie der Rasen darunter) ----
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let k = 0; k < 3; k++) {
      const an = k * Math.PI / 3 + 0.3, dx = Math.cos(an) * 0.28, dz = Math.sin(an) * 0.28, H = 0.26, b = pos.length / 3;
      pos.push(-dx, 0, -dz, dx, 0, dz, dx, H, dz, -dx, H, -dz);
      for (let v = 0; v < 4; v++) nor.push(0, 1, 0);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const vd = new VertexData(); vd.positions = pos; vd.normals = nor; vd.uvs = uv; vd.indices = idx;
    this.mesh = new Mesh('grasbueschel', scene); vd.applyToMesh(this.mesh); this.mesh.material = m;
    this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.doNotSyncBoundingInfo = true; this.mesh.receiveShadows = true;
    this.buf = new Float32Array(max * 16);
    this.mesh.thinInstanceSetBuffer('matrix', this.buf, 16, false); this.mesh.thinInstanceCount = 0;
    scene.onBeforeRenderObservable.add(() => this.update());
  }
  private orthoMask(w: WorldData) {
    const T = w.terrain, W = (T.nx - 1) * T.step, D = (T.nz - 1) * T.step, im = new Image();
    let done!: () => void; this.ready = new Promise(r => { done = r; }); im.onerror = () => done();
    im.onload = () => {
      const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S;
      const g = cv.getContext('2d', { willReadFrequently: true }); if (!g) return;
      g.drawImage(im, 0, 0, S, S); const px = g.getImageData(0, 0, S, S).data;
      for (let j = 0; j < this.mh; j++) for (let i = 0; i < this.mw; i++) {
        const k = j * this.mw + i; if (!this.mask[k]) continue;
        const u = (this.x0 + i + 0.5 - T.x0) / W, v = (this.z0 + j + 0.5 - T.z0) / D;
        if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
        const o = ((v * S | 0) * S + (u * S | 0)) * 4, r = px[o], gr = px[o + 1], b = px[o + 2];
        // grün: Grün klar über Rot und Blau (Rasen, Wiese, Böschung); grau/beige/braun → kein Gras
        if (!(gr > r && gr > b * 1.05 && gr > 45)) this.mask[k] = 0;
      }
      this.last.set(1e9, 0, 1e9); // neu verteilen
      done();
    };
    im.src = './data/ortho/boden_m.webp';
  }
  /** fertig, sobald die Luftbild-Maske eingerechnet ist */ ready: Promise<void> = Promise.resolve();
  /** nächste Rasenstelle (Spiralsuche in 2-m-Schritten) – für Tests und Werkzeuge */
  lawnNear(x: number, z: number, max = 300): { x: number; z: number } | null {
    for (let r = 0; r <= max; r += 2) for (let a = 0; a < 6.283; a += r ? 2 / r : 7) { const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (this.grassAt(px, pz)) return { x: px, z: pz }; }
    return null;
  }
  grassAt(x: number, z: number) { const i = Math.floor(x - this.x0), j = Math.floor(z - this.z0); return i >= 0 && j >= 0 && i < this.mw && j < this.mh && this.mask[j * this.mw + i] === 1; }
  update() {
    const c = this.camera.globalPosition;
    if ((c.x - this.last.x) ** 2 + (c.z - this.last.z) ** 2 < 9) return;
    this.last.copyFrom(c);
    // nicht verteilen, wenn die Kamera hoch über dem Boden ist (z. B. Übersicht)
    const R = this.R, C = 4, B = this.buf; let n = 0;
    if (c.y - this.h(c.x, c.z) < 40) {
      for (let cz = Math.floor((c.z - R) / C); cz <= Math.floor((c.z + R) / C) && n < this.max; cz++) for (let cx = Math.floor((c.x - R) / C); cx <= Math.floor((c.x + R) / C) && n < this.max; cx++) {
        let s = (cx * 73856093) ^ (cz * 19349663); // fester Zufall je Zelle: Büschel bleiben beim Laufen an ihrem Platz
        for (let k = 0; k < 18 && n < this.max; k++) {
          s = (s * 1103515245 + 12345) & 0x7fffffff; const fx = (s % 1000) / 1000; s = (s * 1103515245 + 12345) & 0x7fffffff; const fz = (s % 1000) / 1000;
          s = (s * 1103515245 + 12345) & 0x7fffffff; const fr = (s % 1000) / 1000;
          const x = (cx + fx) * C, z = (cz + fz) * C, d = Math.hypot(x - c.x, z - c.z); if (d > R || !this.grassAt(x, z)) continue;
          const sc = (0.7 + fr * 0.7) * Math.min(1, (R - d) / (R * 0.3)), yaw = fr * 6.283, co = Math.cos(yaw) * sc, si = Math.sin(yaw) * sc, o = n * 16;
          B[o] = co; B[o + 1] = 0; B[o + 2] = -si; B[o + 3] = 0; B[o + 4] = 0; B[o + 5] = sc * (0.8 + fx * 0.5); B[o + 6] = 0; B[o + 7] = 0;
          B[o + 8] = si; B[o + 9] = 0; B[o + 10] = co; B[o + 11] = 0; B[o + 12] = x; B[o + 13] = this.h(x, z) - 0.06; B[o + 14] = z; B[o + 15] = 1; n++;
        }
      }
    }
    this.mesh.thinInstanceCount = n; this.mesh.isVisible = n > 0; if (n) this.mesh.thinInstanceBufferUpdated('matrix');
  }
}
