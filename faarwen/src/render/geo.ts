/**
 * Geometrie-Baukasten: sammelt Kästen, Dächer, Kuppeln, Zylinder … in EINEM Puffer.
 * Ein ganzes Viertel wird so zu einem einzigen Netz = ein Zeichenaufruf (wichtig fürs Handy).
 * Flache Normalen (pro Fläche) passen zum Anime-Look mit klaren Kanten.
 * Farbe: RGBA – A bedeutet bei statischer Welt „leuchtet nachts“, bei Figuren „wird eingefärbt“.
 */
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { MAT_SCALE } from './textures';

export type RGBA = [number, number, number, number?];
export const hex = (h: string, a = 0): RGBA => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, a]; };
export const shade = (c: RGBA, f: number): RGBA => [Math.min(1, c[0] * f), Math.min(1, c[1] * f), Math.min(1, c[2] * f), c[3] ?? 0];
export const mixc = (a: RGBA, b: RGBA, t: number): RGBA => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] ?? 0];

export class Geo {
  pos: number[] = []; nrm: number[] = []; col: number[] = []; idx: number[] = []; uv: number[] = []; mt: number[] = [];
  /** aktuelles Material (siehe textures.ts MAT) für alle folgenden Teile; 0 = glatt */
  mat = 0;
  m(id: number) { this.mat = id; return this; }
  /** Lichtverlauf (gemaltes Umgebungslicht): unten um k dunkler, ab lokaler Höhe y1 volle Helligkeit */
  private gy0 = 0; private gy1 = 1; private gk = 0;
  grad(y0: number, y1: number, k: number) { this.gy0 = y0; this.gy1 = y1; this.gk = k; return this; }
  /** Runde Formen: Normalen zeigen vom Mittelpunkt weg (weiche Cel-Stufen statt Facetten) */
  private rad: [number, number, number, number] | null = null;
  smooth(cx: number, cy: number, cz: number, sy = 1) { this.rad = [cx, cy, cz, sy]; return this; }
  flat() { this.rad = null; return this; }
  // aktuelle Verschiebung/Drehung (um Y) für alle folgenden Teile
  private ox = 0; private oy = 0; private oz = 0; private c = 1; private s = 0;
  at(x: number, y: number, z: number, rotY = 0) { this.ox = x; this.oy = y; this.oz = z; this.c = Math.cos(rotY); this.s = Math.sin(rotY); return this; }
  get count() { return this.pos.length / 3; }
  /** Feine Details (Sprossen, Fensterbänke, Läden …) landen in einem zweiten Satz Puffer – der wird nur in der Nähe gezeichnet */
  private other: Arrays & { pos: number[]; nrm: number[]; col: number[]; idx: number[]; uv: number[]; mt: number[] } = { pos: [], nrm: [], col: [], idx: [], uv: [], mt: [] };
  private isFine = false;
  fine(on = true) {
    if (on === this.isFine) return this;
    const o = this.other; this.other = { pos: this.pos, nrm: this.nrm, col: this.col, idx: this.idx, uv: this.uv, mt: this.mt };
    this.pos = o.pos; this.nrm = o.nrm; this.col = o.col; this.idx = o.idx; this.uv = o.uv; this.mt = o.mt; this.isFine = on; return this;
  }
  /** Puffer der feinen Details (nach fine(false)) */
  get detail(): Arrays { this.fine(false); return this.other; }

  private tp(x: number, y: number, z: number): [number, number, number] { return [this.ox + x * this.c + z * this.s, this.oy + y, this.oz - x * this.s + z * this.c]; }
  private tn(x: number, y: number, z: number): [number, number, number] { return [x * this.c + z * this.s, y, -x * this.s + z * this.c]; }

  /** Vieleck (konvex, gegen den Uhrzeigersinn von außen gesehen), flache Normale */
  poly(pts: [number, number, number][], col: RGBA) {
    const a = pts[0], b = pts[1], cc = pts[2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const n = this.tn(nx, ny, nz), base = this.count;
    // Texturkoordinaten in Metern, an der Fläche ausgerichtet: Wände → u waagerecht, v nach oben;
    // Dachschrägen → v entlang des Gefälles (Ziegelreihen liegen richtig); Böden → x/z.
    let tx = 1, ty = 0, tz = 0, bx = 0, by = 0, bz = 1;
    if (Math.abs(ny) < 0.97) {
      tx = -nz; ty = 0; tz = nx; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;        // t = up × n
      bx = ny * tz; by = nz * tx - nx * tz; bz = -ny * tx;                                      // b = n × t
      if (by < 0) { bx = -bx; by = -by; bz = -bz; tx = -tx; tz = -tz; }
    }
    const sc = 1 / MAT_SCALE[this.mat], off = (this.ox * 0.37 + this.oz * 0.61) * sc;
    const rad = this.rad;
    for (const p of pts) {
      this.pos.push(...this.tp(p[0], p[1], p[2]));
      if (rad) { const dx = p[0] - rad[0], dy = (p[1] - rad[1]) / (rad[3] * rad[3]), dz = p[2] - rad[2], l = Math.hypot(dx, dy, dz) || 1; this.nrm.push(...this.tn(dx / l, dy / l, dz / l)); }
      else this.nrm.push(...n);
      const gf = this.gk ? 1 - this.gk * (1 - Math.max(0, Math.min(1, (p[1] - this.gy0) / (this.gy1 - this.gy0)))) : 1;
      this.col.push(col[0] * gf, col[1] * gf, col[2] * gf, col[3] ?? 0);
      this.uv.push((p[0] * tx + p[1] * ty + p[2] * tz) * sc + off, (p[0] * bx + p[1] * by + p[2] * bz) * sc); this.mt.push(this.mat, 0);
    }
    // Babylon: Linkshänder, Vorderseite im Uhrzeigersinn → Reihenfolge umdrehen
    for (let i = 1; i < pts.length - 1; i++) this.idx.push(base, base + i + 1, base + i);
    return this;
  }
  quad(a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], col: RGBA) { return this.poly([a, b, c, d], col); }

  /** Kasten: Mittelpunkt unten (x, y0, z), Größe sx × sy × sz; top = eigene Farbe oben */
  box(x: number, y0: number, z: number, sx: number, sy: number, sz: number, col: RGBA, top?: RGBA, skipBottom = true) {
    const X0 = x - sx / 2, X1 = x + sx / 2, Y0 = y0, Y1 = y0 + sy, Z0 = z - sz / 2, Z1 = z + sz / 2;
    const side = col, sideD = shade(col, 0.93);
    this.quad([X0, Y0, Z1], [X1, Y0, Z1], [X1, Y1, Z1], [X0, Y1, Z1], side);   // +z
    this.quad([X1, Y0, Z0], [X0, Y0, Z0], [X0, Y1, Z0], [X1, Y1, Z0], side);   // -z
    this.quad([X1, Y0, Z1], [X1, Y0, Z0], [X1, Y1, Z0], [X1, Y1, Z1], sideD);  // +x
    this.quad([X0, Y0, Z0], [X0, Y0, Z1], [X0, Y1, Z1], [X0, Y1, Z0], sideD);  // -x
    this.quad([X0, Y1, Z1], [X1, Y1, Z1], [X1, Y1, Z0], [X0, Y1, Z0], top ?? col); // oben
    if (!skipBottom) this.quad([X0, Y0, Z0], [X1, Y0, Z0], [X1, Y0, Z1], [X0, Y0, Z1], col);
    return this;
  }

  /** Satteldach über einem Kasten (First entlang x) */
  gable(x: number, y0: number, z: number, sx: number, sz: number, h: number, col: RGBA, gableCol: RGBA, over = 0.4) {
    const X0 = x - sx / 2 - over, X1 = x + sx / 2 + over, Z0 = z - sz / 2 - over, Z1 = z + sz / 2 + over, Y = y0 + h;
    this.quad([X0, y0, Z1], [X1, y0, Z1], [X1, Y, z], [X0, Y, z], col);
    this.quad([X1, y0, Z0], [X0, y0, Z0], [X0, Y, z], [X1, Y, z], shade(col, 0.85));
    const gx0 = x - sx / 2, gx1 = x + sx / 2, gz0 = z - sz / 2, gz1 = z + sz / 2;
    this.poly([[gx1, y0, gz1], [gx1, y0, gz0], [gx1, Y - h * over / (sz / 2 + over), z]], gableCol);
    this.poly([[gx0, y0, gz0], [gx0, y0, gz1], [gx0, Y - h * over / (sz / 2 + over), z]], gableCol);
    return this;
  }
  /** Mansarddach (Luxemburger Altstadt): steil unten, flach oben */
  mansard(x: number, y0: number, z: number, sx: number, sz: number, h: number, col: RGBA) {
    const i = Math.min(sx, sz) * 0.22, X0 = x - sx / 2, X1 = x + sx / 2, Z0 = z - sz / 2, Z1 = z + sz / 2, Y = y0 + h;
    const a = [X0 + i, Y, Z0 + i] as [number, number, number], b = [X1 - i, Y, Z0 + i] as [number, number, number], c = [X1 - i, Y, Z1 - i] as [number, number, number], d = [X0 + i, Y, Z1 - i] as [number, number, number];
    this.quad([X0, y0, Z1], [X1, y0, Z1], c, d, col);
    this.quad([X1, y0, Z0], [X0, y0, Z0], a, b, shade(col, 0.9));
    this.quad([X1, y0, Z1], [X1, y0, Z0], b, c, shade(col, 0.82));
    this.quad([X0, y0, Z0], [X0, y0, Z1], d, a, shade(col, 0.82));
    this.quad(d, c, b, a, shade(col, 1.08));
    return this;
  }
  /** Zylinder / Kegelstumpf */
  cyl(x: number, y0: number, z: number, r0: number, h: number, seg: number, col: RGBA, r1 = r0, cap = true) {
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
      const p = (a: number, r: number, y: number): [number, number, number] => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
      this.quad(p(a1, r0, y0), p(a0, r0, y0), p(a0, r1, y0 + h), p(a1, r1, y0 + h), col);
      if (cap && r1 > 0.001) this.poly([[x, y0 + h, z], p(a0, r1, y0 + h), p(a1, r1, y0 + h)].reverse() as [number, number, number][], col);
    }
    return this;
  }
  /** Kuppel (Halbkugel, optional zwiebelförmig) */
  dome(x: number, y0: number, z: number, r: number, col: RGBA, seg = 10, rings = 5, onion = 0) {
    const keep = this.rad; this.smooth(x, y0, z, 1 + onion * 0.6);
    const pt = (i: number, j: number): [number, number, number] => {
      const a = i / seg * Math.PI * 2, t = j / rings, phi = t * Math.PI / 2;
      let rr = Math.cos(phi) * r * (1 + onion * Math.sin(t * Math.PI) * 0.35), yy = Math.sin(phi) * r * (1 + onion * 0.6);
      if (j === rings) { rr = 0; }
      return [x + Math.cos(a) * rr, y0 + yy, z + Math.sin(a) * rr];
    };
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
      const c2 = shade(col, 0.9 + 0.2 * (j / rings));
      if (j === rings - 1) this.poly([pt(i + 1, j), pt(i, j), pt(i, j + 1)], c2);
      else this.quad(pt(i + 1, j), pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), c2);
    }
    this.rad = keep;
    if (onion) this.cyl(x, y0 + r * (1 + onion * 0.6), z, r * 0.06, r * 0.5, 4, hex('#ffd36b'), 0.01);
    return this;
  }
  /** Kugel (für Baumkronen, Laternen) */
  sphere(x: number, y: number, z: number, r: number, col: RGBA, seg = 7, rings = 5, sy = 1) {
    const keep = this.rad; this.smooth(x, y, z, sy);
    const pt = (i: number, j: number): [number, number, number] => { const a = i / seg * Math.PI * 2, p = j / rings * Math.PI - Math.PI / 2; return [x + Math.cos(a) * Math.cos(p) * r, y + Math.sin(p) * r * sy, z + Math.sin(a) * Math.cos(p) * r]; };
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
      const c2 = shade(col, 0.88 + 0.22 * (j / rings));
      if (j === 0) this.poly([pt(i, j + 1), pt(i + 1, j + 1), pt(i, j)], c2);
      else if (j === rings - 1) this.poly([pt(i + 1, j), pt(i, j), pt(i, j + 1)], c2);
      else this.quad(pt(i + 1, j), pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), c2);
    }
    this.rad = keep;
    return this;
  }
  /** Bogenfenster/-tor als dunkle Fläche vor einer Wand (Richtung +z der aktuellen Drehung) */
  arch(x: number, y0: number, z: number, w: number, h: number, col: RGBA, seg = 6) {
    const r = w / 2, yb = y0 + h - r;
    this.quad([x - r, y0, z], [x + r, y0, z], [x + r, yb, z], [x - r, yb, z], col);
    for (let i = 0; i < seg; i++) {
      const a0 = Math.PI * i / seg, a1 = Math.PI * (i + 1) / seg;
      this.poly([[x, yb, z], [x + Math.cos(a0) * r, yb + Math.sin(a0) * r, z], [x + Math.cos(a1) * r, yb + Math.sin(a1) * r, z]], col);
    }
    return this;
  }

  build(name: string, scene: Scene): Mesh {
    const m = new Mesh(name, scene), vd = new VertexData();
    vd.positions = this.pos; vd.normals = this.nrm; vd.colors = this.col; vd.indices = this.idx; vd.uvs = this.uv; vd.uvs2 = this.mt;
    vd.applyToMesh(m, false);
    return m;
  }
}

/** Rohdaten eines Netzes (wie in Geo) */
export interface Arrays { pos: ArrayLike<number>; nrm: ArrayLike<number>; col: ArrayLike<number>; uv: ArrayLike<number>; mt: ArrayLike<number>; idx: ArrayLike<number> }

/**
 * Zerlegt große Netze in Kacheln (nach Dreiecks-Mittelpunkt). So kann die Engine alles
 * außerhalb des Blickfelds weglassen – auf dem Handy der größte Gewinn. Typisierte Puffer, kein Zusatzspeicher je Bild.
 */
export function buildTiled(name: string, scene: Scene, parts: Arrays[], tile: number): Mesh[] {
  type T = { pos: number[]; nrm: number[]; col: number[]; uv: number[]; mt: number[]; idx: number[] };
  const tiles = new Map<string, T>();
  for (const a of parts) {
    const idx = a.idx, maps = new Map<T, Map<number, number>>(); // Eckpunkt-Zuordnung je Kachel, für dieses Teilnetz
    for (let i = 0; i < idx.length; i += 3) {
      const i0 = idx[i], i1 = idx[i + 1], i2 = idx[i + 2];
      const cx = (a.pos[i0 * 3] + a.pos[i1 * 3] + a.pos[i2 * 3]) / 3, cz = (a.pos[i0 * 3 + 2] + a.pos[i1 * 3 + 2] + a.pos[i2 * 3 + 2]) / 3;
      const key = Math.floor(cx / tile) + ',' + Math.floor(cz / tile);
      let t = tiles.get(key); if (!t) { t = { pos: [], nrm: [], col: [], uv: [], mt: [], idx: [] }; tiles.set(key, t); }
      let map = maps.get(t); if (!map) { map = new Map(); maps.set(t, map); }
      for (const v of [i0, i1, i2]) {
        let n = map.get(v);
        if (n === undefined) {
          n = t.pos.length / 3; map.set(v, n);
          t.pos.push(a.pos[v * 3], a.pos[v * 3 + 1], a.pos[v * 3 + 2]); t.nrm.push(a.nrm[v * 3], a.nrm[v * 3 + 1], a.nrm[v * 3 + 2]);
          t.col.push(a.col[v * 4], a.col[v * 4 + 1], a.col[v * 4 + 2], a.col[v * 4 + 3]); t.uv.push(a.uv[v * 2], a.uv[v * 2 + 1]); t.mt.push(a.mt[v * 2], a.mt[v * 2 + 1]);
        }
        t.idx.push(n);
      }
    }
  }
  const out: Mesh[] = [];
  for (const [key, t] of tiles) {
    const m = new Mesh(name + '-' + key, scene), vd = new VertexData(), nv = t.pos.length / 3;
    vd.positions = new Float32Array(t.pos); vd.normals = new Float32Array(t.nrm); vd.colors = new Float32Array(t.col); vd.uvs = new Float32Array(t.uv); vd.uvs2 = new Float32Array(t.mt);
    vd.indices = nv > 65535 ? new Uint32Array(t.idx) : new Uint16Array(t.idx);
    vd.applyToMesh(m, false); m.isPickable = false; m.freezeWorldMatrix(); m.doNotSyncBoundingInfo = true;
    out.push(m);
  }
  return out;
}
