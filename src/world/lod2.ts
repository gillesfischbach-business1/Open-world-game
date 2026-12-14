import type { FassadenDetail } from './fassaden_detail';
import { Mesh, VertexData, PBRMaterial, Texture, Color3, PhysicsAggregate, PhysicsShapeType, type Scene } from '@babylonjs/core';

/**
 * Echte 3D-Gebäude von Belval: „Bâtiments 3D 2023“ (LOD 2.2) der Administration du cadastre et de la topographie (ACT),
 * Luxemburg, CC0 – mit Fassaden- und Dachfotos aus Schrägluftbildern. Aufbereitet mit tools/lux/import_lod2.py.
 *
 * Daten (public/data/lod2/): index.json + je 250-m-Kachel eine Geometrie-Datei und je Atlas-Seite drei Foto-Stufen
 *   f = fern (klein, immer geladen), m = Handy nah, h = Desktop nah. Alle Stufen haben dieselbe Aufteilung.
 * Je Kachel und Atlas-Seite genau ein Mesh (wenige Zeichenaufrufe). Kollision: dieselben Dreiecke (Havok-Mesh).
 * Höhen: jedes Gebäude wird beim Laden auf das Spielgelände gesetzt (tiefster Punkt des Grundrisses),
 * die Wände haben 3 m tiefe Sockel-Schürzen – nichts schwebt.
 */
type H = (x: number, z: number) => number;

interface PageInfo { w: number; h: number; v: number; t: number }
interface TileInfo { i: number; j: number; cx: number; cz: number; pages: PageInfo[]; b: Array<[string, number, number[]]> }
interface Index { quelle: string; tile: number; qpos: number; tiles: TileInfo[]; covered: string[] }

/** eine Atlas-Seite im Spiel */
interface Page { mesh: Mesh; mat: PBRMaterial; url: string; far: Texture; near: Texture | null; loading: boolean; x0: number; z0: number; x1: number; z1: number }

export interface Lod2Options {
  /** Foto-Stufe in der Nähe: 'h' Desktop, 'm' Handy */
  near: 'h' | 'm';
  /** bis zu dieser Entfernung (m, waagerecht bis zum Kachelrand) die nahe Foto-Stufe laden */
  radius: number;
  /** gleichzeitig ladende Fotos */
  parallel?: number;
  anisotropy?: number;
  /** Nah-Details der Fassaden (world/fassaden_detail.ts) */
  detail?: FassadenDetail;
}

export class Lod2 {
  meshes: Mesh[] = [];
  /** OSM-Gebäude (world.json B-IDs), die durch LOD2 ersetzt sind – dort kein prozedurales Gebäude */
  covered = new Set<string>();
  /** Anzahl der echten Gebäude */
  buildings = 0;
  /** Grundrisse (Spielrahmen) und Höhe der LOD2-Gebäude, z. B. für Prüfungen und Platzierung */
  footprints: Array<{ id: string; ring: number[]; base: number; h: number }> = [];
  private pages: Page[] = []; private t = 0; private glow = new Color3(0.22, 0.22, 0.22); private day = -1;
  constructor(private scene: Scene, private opt: Lod2Options) {}

  /** Geometrie aller Kacheln und die kleinen Fern-Fotos laden. Gibt false zurück, wenn keine Daten da sind. */
  async load(height: H, base = './data/lod2/'): Promise<boolean> {
    const r = await fetch(base + 'index.json').catch(() => null);
    if (!r || !r.ok) return false;
    const idx = await r.json() as Index;
    await this.opt.detail?.ready;
    for (const id of idx.covered) this.covered.add(id);
    const bins = await Promise.all(idx.tiles.map(t => fetch(`${base}t${t.i}_${t.j}.bin`).then(x => x.ok ? x.arrayBuffer() : null).catch(() => null)));
    const farLoads: Promise<void>[] = [];
    idx.tiles.forEach((t, ti) => {
      const buf = bins[ti]; if (!buf) return;
      // Bodenhöhe je Gebäude: tiefster Geländepunkt entlang des Grundrisses (alle 2 m)
      const bases = t.b.map(([id, hgt, ring]) => {
        let lo = Infinity, corner = Infinity; const n = ring.length / 2;
        for (let k = 0; k < n; k++) corner = Math.min(corner, height(ring[2 * k], ring[2 * k + 1]));
        for (let k = 0; k < n; k++) {
          const ax = ring[2 * k], az = ring[2 * k + 1], bx = ring[(2 * k + 2) % ring.length], bz = ring[(2 * k + 3) % ring.length];
          const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
          for (let s = 0; s < steps; s++) lo = Math.min(lo, height(ax + (bx - ax) * s / steps, az + (bz - az) * s / steps));
        }
        // Senken am Rand (Kellerrampe, Graben im LiDAR-Gelände) ziehen das Haus höchstens 0,4 m unter die tiefste Ecke –
        // der 3-m-Sockel verdeckt die Lücke darunter
        lo = Math.max(lo, corner - 0.4);
        this.footprints.push({ id, ring, base: lo - 0.05, h: hgt });
        return lo - 0.05;
      });
      this.buildings += t.b.length;
      const dv = new DataView(buf); let o = 0;
      if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'LOD2') return;
      o = 4; const np = dv.getUint32(o, true); o += 4;
      for (let p = 0; p < np; p++) {
        const nv = dv.getUint32(o, true), ni = dv.getUint32(o + 4, true), nr = dv.getUint32(o + 8, true); o += 12;
        const runs = new Uint32Array(buf, o, nr * 3); o += nr * 12;
        const q = new Int16Array(buf.slice(o, o + nv * 6)); o += nv * 6;
        const uq = new Uint16Array(buf.slice(o, o + nv * 4)); o += nv * 4; o = (o + 3) & ~3;
        const big = nv > 65535, ind = big ? new Uint32Array(buf.slice(o, o + ni * 4)) : new Uint16Array(buf.slice(o, o + ni * 2)); o += ni * (big ? 4 : 2); o = (o + 3) & ~3;
        const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), Q = idx.qpos;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let r = 0; r < nr; r++) {
          const b = bases[runs[r * 3]], s0 = runs[r * 3 + 1], n = runs[r * 3 + 2];
          for (let v = s0; v < s0 + n; v++) {
            const x = t.cx + q[v * 3] * Q, z = t.cz + q[v * 3 + 2] * Q;
            pos[v * 3] = x; pos[v * 3 + 1] = b + q[v * 3 + 1] * Q; pos[v * 3 + 2] = z;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
          }
        }
        for (let k = 0; k < nv * 2; k++) uv[k] = uq[k] / 65535;
        // Datei: Dreiecke gegen den Uhrzeigersinn von außen (Kreuzprodukt = Außennormale). Normalen daraus selbst bilden
        // und die Reihenfolge für Babylon im rechtshändigen System umdrehen (wie GeoBuilder.tri: a, c, b).
        const vd = new VertexData(), nor = new Float32Array(nv * 3);
        for (let k = 0; k < ni; k += 3) {
          const a = ind[k] * 3, b = ind[k + 1] * 3, c = ind[k + 2] * 3;
          const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
          const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
          for (const v of [a, b, c]) { nor[v] += nx; nor[v + 1] += ny; nor[v + 2] += nz; }
          const t = ind[k + 1]; ind[k + 1] = ind[k + 2]; ind[k + 2] = t;
        }
        for (let v = 0; v < nv * 3; v += 3) { const L = Math.hypot(nor[v], nor[v + 1], nor[v + 2]) || 1; nor[v] /= L; nor[v + 1] /= L; nor[v + 2] /= L; }
        vd.positions = pos; vd.indices = ind; vd.uvs = uv; vd.normals = nor;
        const name = `lod2_${t.i}_${t.j}_${p}`, m = new Mesh(name, this.scene); vd.applyToMesh(m, false);
        const mat = new PBRMaterial(name, this.scene);
        mat.metallic = 0; mat.roughness = 0.88; mat.environmentIntensity = 0.7; mat.albedoColor = new Color3(1, 1, 1);
        const url = `${base}t${t.i}_${t.j}_${p}_`;
        const far = this.tex(url + 'f.webp'); mat.albedoTexture = far; mat.emissiveTexture = far; mat.emissiveColor = this.glow;
        farLoads.push(new Promise(res => { if (far.isReady()) res(); else far.onLoadObservable.addOnce(() => res()); setTimeout(res, 15000); }));
        this.opt.detail?.attach(m, mat, { pos, nor, runs, ids: t.b.map(b => b[0]), bases });
        m.material = mat; m.isPickable = false; m.receiveShadows = true; m.freezeWorldMatrix();
        new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0 }, this.scene);
        this.meshes.push(m); this.pages.push({ mesh: m, mat, url, far, near: null, loading: false, x0, z0, x1, z1 });
      }
    });
    await Promise.all(farLoads);
    return this.meshes.length > 0;
  }

  private tex(url: string, onLoad?: () => void, onError?: () => void) {
    // invertY = false: v = 0 ist die obere Bildkante (so schreibt das Werkzeug die UV-Koordinaten)
    const t = new Texture(url, this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE, onLoad, onError);
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; t.anisotropicFilteringLevel = this.opt.anisotropy ?? 4;
    return t;
  }

  /** Nahe Fotos nachladen bzw. freigeben (alle 0,5 s; nächstgelegene zuerst) */
  update(dt: number, x: number, z: number, force = false) {
    this.t -= dt; if (this.t > 0 && !force) return; this.t = 0.5;
    const R = this.opt.radius, par = this.opt.parallel ?? 2;
    const dist = (p: Page) => Math.hypot(Math.max(p.x0 - x, 0, x - p.x1), Math.max(p.z0 - z, 0, z - p.z1));
    let busy = this.pages.filter(p => p.loading).length;
    for (const p of [...this.pages].sort((a, b) => dist(a) - dist(b))) {
      const d = dist(p);
      if (d < R && !p.near && !p.loading && busy < par) {
        p.loading = true; busy++;
        const t: Texture = this.tex(p.url + this.opt.near + '.webp', () => {
          p.loading = false;
          if (dist(p) < R * 1.3) { p.near = t; p.mat.albedoTexture = p.mat.emissiveTexture = t; } else t.dispose();
        }, () => { p.loading = false; t.dispose(); });
      } else if (d > R * 1.3 && p.near) { p.mat.albedoTexture = p.mat.emissiveTexture = p.far; p.near.dispose(); p.near = null; }
    }
  }

  /**
   * Tageslicht 0…1: Die Luftbild-Fotos enthalten schon Licht und Schatten – tagsüber hebt ein Teil des Fotos als
   * Eigenleuchten die im Foto verschatteten Fassaden an (sonst doppelt dunkel); nachts aus.
   */
  setDaylight(f: number) {
    if (Math.abs(f - this.day) < 0.02) return; this.day = f;
    const g = 0.22 * Math.max(0, Math.min(1, f)); this.glow.set(g, g, g);
    for (const p of this.pages) p.mat.emissiveColor = this.glow;
  }

  /** wie viele Seiten gerade die nahen Fotos zeigen */
  get nearCount() { return this.pages.filter(p => p.near).length; }
  get pageCount() { return this.pages.length; }
  /** alle laufenden Ladevorgänge abgeschlossen? */
  get idle() { return !this.pages.some(p => p.loading); }
}
