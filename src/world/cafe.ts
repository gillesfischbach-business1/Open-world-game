import { Mesh, Vector3, Color3, PBRMaterial, StandardMaterial, DynamicTexture, Texture, VertexBuffer, PhysicsAggregate, PhysicsShapeType, type Material, type Scene } from '@babylonjs/core';
import { GeoBuilder } from './geo';
import type { Seat } from './props';

/**
 * „Kojot Kachkéis – Tex-Lux Café“: begehbares Lokal (Vorbild: Café Coyote, Belval).
 * Tex-Mex-Bar mit luxemburgischer Küche. Alles prozedural, ohne echte Lichtquellen:
 * 7 Zeichenaufrufe (Putz, Dielen, Möbel fest, Deko, Glühbirnen, Speisekarte, Schild).
 *
 * Raum hinter der Türöffnung (Tür = Mitte der Öffnung am Boden auf der Außenwandebene):
 * a = quer zur Tür (+a = rechts beim Hineingehen), c = Tiefe in Richtung yaw, h = Höhe.
 * Innenwände bei c = 0,3 (vorn) und c = 9,8 (hinten), a = ±6,5, Decke 3,6 m.
 */
/**
 * Lage im Spiel: Erdgeschoss des Wohnheims b287x574, Südfront zum Platz mit den Bänken.
 * Mitte der OSM-Außenkante (-318,9|-307,8) → (-343,5|-316,9); yaw zeigt senkrecht in das Gebäude.
 */
export const CAFE_DOOR = (() => {
  const a = [-318.9, -307.8], b = [-343.5, -316.9], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L; // Kantenrichtung; Innen = (−dz, dx)
  return { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, yaw: Math.atan2(-dz, dx), w: 2.2, h: 2.6 };
})();

export interface CafeResult { meshes: Mesh[]; seats: Seat[]; menu: Array<[lb: string, de: string, price: string]>; menuSpot: Vector3; inside: (x: number, z: number) => boolean; }

type V3 = [number, number, number];
type RGB = [number, number, number];
type Prof = Array<[number, number]>;

const UP: V3 = [0, 1, 0];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const lin = (a: V3, s: number, b: V3, t: number): V3 => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => { const L = len(a) || 1; return [a[0] / L, a[1] / L, a[2] / L]; };
const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
const rgb = (r: number, g: number, b: number): RGB => [r, g, b];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Farben (wie im Bild gedacht, werden für PBR in linearen Raum umgerechnet) */
const C = {
  wood: rgb(0.45, 0.27, 0.14), woodD: rgb(0.26, 0.14, 0.07), woodL: rgb(0.62, 0.42, 0.24), straw: rgb(0.86, 0.72, 0.43),
  iron: rgb(0.09, 0.09, 0.1), brass: rgb(0.8, 0.62, 0.3), terra: rgb(0.74, 0.36, 0.2), band: rgb(0.62, 0.27, 0.16),
  red: rgb(0.7, 0.12, 0.09), leather: rgb(0.52, 0.13, 0.09), green: rgb(0.27, 0.48, 0.22), soil: rgb(0.22, 0.14, 0.08),
  bone: rgb(0.9, 0.85, 0.72), horn: rgb(0.28, 0.22, 0.15), cream: rgb(0.94, 0.88, 0.72), cobalt: rgb(0.12, 0.24, 0.62),
  white: rgb(0.94, 0.92, 0.87), yellow: rgb(0.92, 0.7, 0.2), turq: rgb(0.2, 0.55, 0.58), glass: rgb(0.78, 0.86, 0.85),
  dark: rgb(0.1, 0.08, 0.07), orange: rgb(0.9, 0.45, 0.12), pink: rgb(0.85, 0.3, 0.5),
};
const BOTTLES: RGB[] = [rgb(0.55, 0.3, 0.08), rgb(0.16, 0.42, 0.18), C.glass, rgb(0.86, 0.63, 0.26), rgb(0.16, 0.27, 0.58), rgb(0.56, 0.08, 0.1), rgb(0.16, 0.1, 0.08)];
const BULBS: RGB[] = [rgb(1, 0.82, 0.5), rgb(1, 0.82, 0.5), rgb(1, 0.82, 0.5), rgb(1, 0.82, 0.5), rgb(1, 0.32, 0.22), rgb(0.4, 1, 0.45), rgb(1, 0.62, 0.15), rgb(0.5, 0.62, 1)];

/** Speisekarte: Luxemburgisch (n-Regel beachtet: „a Mettwurscht“, „an Ham“), Deutsch, Preis */
const MENU: Array<[string, string, string]> = [
  ['Burrito Bouneschlupp', 'Burrito mit Bohnensuppe', '12,50 €'],
  ['Nachos mat Gromperekichelcher', 'Nachos mit Kartoffelpuffern', '9,80 €'],
  ['Quesadilla mat Kachkéis an Ham', 'Quesadilla mit Kochkäse und Schinken', '10,90 €'],
  ['Chili con Judd', 'Chili mit geräuchertem Schweinekamm', '14,50 €'],
  ['Taco Rieslingspaschtéit', 'Taco mit Rieslingpastete', '11,20 €'],
  ['Fajitas mam Feierstengszalot', 'Fajitas mit Rindfleischsalat', '13,90 €'],
  ['Enchiladas mat Kniddelen', 'Enchiladas mit Mehlklößen', '12,90 €'],
  ['Guacamole a Mettwurscht', 'Guacamole und Mettwurst', '7,50 €'],
  ['Churros mat Quetschentaart', 'Churros mit Zwetschgenkuchen', '6,90 €'],
  ['Mirabelle-Margarita', 'Margarita mit Mirabellen', '8,50 €'],
  ['Tequila-Quetsch', 'Tequila mit Zwetschgenschnaps', '4,50 €'],
  ['Viz-Sangria', 'Sangria aus Apfelwein', '6,50 €'],
  ['Kaffi mat Kanéil a Chili', 'Kaffee mit Zimt und Chili', '3,20 €'],
  ['Cerveza vum Fass', 'Bier vom Fass', '3,90 €'],
];

/** Koordinatenrahmen: Ursprung o, Achsen x, y, z (Welt) */
class Fr {
  constructor(public o: V3, public x: V3, public y: V3, public z: V3) {}
  p(a: number, b: number, c: number): V3 {
    const { o, x, y, z } = this;
    return [o[0] + x[0] * a + y[0] * b + z[0] * c, o[1] + x[1] * a + y[1] * b + z[1] * c, o[2] + x[2] * a + y[2] * b + z[2] * c];
  }
  d(a: number, b: number, c: number): V3 {
    const { x, y, z } = this;
    return unit([x[0] * a + y[0] * b + z[0] * c, x[1] * a + y[1] * b + z[1] * c, x[2] * a + y[2] * b + z[2] * c]);
  }
  at(a: number, b: number, c: number) { return new Fr(this.p(a, b, c), this.x, this.y, this.z); }
  /** Drehung um die eigene y-Achse: neue z-Achse = (sin t, cos t) in (x, z) */
  rotY(t: number) { const c = Math.cos(t), s = Math.sin(t); return new Fr(this.o, lin(this.x, c, this.z, -s), this.y, lin(this.z, c, this.x, s)); }
  rotX(t: number) { const c = Math.cos(t), s = Math.sin(t); return new Fr(this.o, this.x, lin(this.y, c, this.z, s), lin(this.z, c, this.y, -s)); }
}
/** Rahmen mit y-Achse von p0 nach p1 */
function along(p0: V3, p1: V3) {
  const d = sub(p1, p0), L = len(d) || 1e-6, y = unit(d);
  let x = cross(y, UP); if (len(x) < 1e-4) x = cross(y, [1, 0, 0]); x = unit(x);
  return { F: new Fr(p0, x, y, cross(x, y)), L };
}

/** GeoBuilder mit Eckpunktfarben (für die zusammengefassten Möbel- und Deko-Meshes) */
class CGeo extends GeoBuilder {
  col: number[] = []; ink: RGB = [1, 1, 1];
  override vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) {
    this.col.push(this.ink[0], this.ink[1], this.ink[2], 1); return super.vert(x, y, z, nx, ny, nz, u, v);
  }
  /** Farbe setzen (Gamma → linear, passend zu PBR) */
  paint(c: RGB) { this.ink = [c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2]; }
}

/** Dreieck so einfügen, dass die Vorderseite zur gespeicherten Eckpunkt-Normale zeigt */
function tri(g: GeoBuilder, a: number, b: number, c: number) {
  const P = g.pos, N = g.nor, A = a * 3, B = b * 3, Cc = c * 3;
  const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[Cc] - P[A], vy = P[Cc + 1] - P[A + 1], vz = P[Cc + 2] - P[A + 2];
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  const nx = N[A] + N[B] + N[Cc], ny = N[A + 1] + N[B + 1] + N[Cc + 1], nz = N[A + 2] + N[B + 2] + N[Cc + 2];
  if (cx * nx + cy * ny + cz * nz >= 0) g.tri(a, b, c); else g.tri(a, c, b);
}
const UV1 = [[0, 0], [1, 0], [1, 1], [0, 1]];
/** ebenes Viereck (Ecken der Reihe nach) mit vorgegebener Normale */
function quad(g: GeoBuilder, p: V3[], n: V3, uv: number[][] = UV1) {
  const i = p.map((q, k) => g.vert(q[0], q[1], q[2], n[0], n[1], n[2], uv[k][0], uv[k][1]));
  tri(g, i[0], i[1], i[2]); tri(g, i[0], i[2], i[3]);
}
/** Quader im Rahmen F von (a0,b0,c0) bis (a1,b1,c1); b = Höhe */
function box(g: GeoBuilder, F: Fr, a0: number, b0: number, c0: number, a1: number, b1: number, c1: number, noBottom = false, noTop = false) {
  const P = (a: number, b: number, c: number) => F.p(a, b, c), A = a1 - a0, B = b1 - b0, Cc = c1 - c0;
  if (!noTop) quad(g, [P(a0, b1, c0), P(a1, b1, c0), P(a1, b1, c1), P(a0, b1, c1)], F.d(0, 1, 0), [[0, 0], [A, 0], [A, Cc], [0, Cc]]);
  if (!noBottom) quad(g, [P(a0, b0, c0), P(a1, b0, c0), P(a1, b0, c1), P(a0, b0, c1)], F.d(0, -1, 0), [[0, 0], [A, 0], [A, Cc], [0, Cc]]);
  quad(g, [P(a1, b0, c0), P(a1, b0, c1), P(a1, b1, c1), P(a1, b1, c0)], F.d(1, 0, 0), [[0, 0], [Cc, 0], [Cc, B], [0, B]]);
  quad(g, [P(a0, b0, c0), P(a0, b0, c1), P(a0, b1, c1), P(a0, b1, c0)], F.d(-1, 0, 0), [[0, 0], [Cc, 0], [Cc, B], [0, B]]);
  quad(g, [P(a0, b0, c1), P(a1, b0, c1), P(a1, b1, c1), P(a0, b1, c1)], F.d(0, 0, 1), [[0, 0], [A, 0], [A, B], [0, B]]);
  quad(g, [P(a0, b0, c0), P(a1, b0, c0), P(a1, b1, c0), P(a0, b1, c0)], F.d(0, 0, -1), [[0, 0], [A, 0], [A, B], [0, B]]);
}
/**
 * Drehkörper um die y-Achse von F. prof = [Radius, Höhe] von unten nach oben; doppelte Punkte = scharfe Kante.
 * rib: Rippen (Kaktus), Radius × (1 + rib·cos(ribs·t)).
 */
function lathe(g: GeoBuilder, F: Fr, prof: Prof, n: number, rib = 0, ribs = 8) {
  const rings: number[] = [];
  for (let j = 0; j < prof.length; j++) {
    const [r, h] = prof[j], p0 = prof[Math.max(0, j - 1)], p1 = prof[Math.min(prof.length - 1, j + 1)];
    let nr = p1[1] - p0[1], nh = -(p1[0] - p0[0]); const L = Math.hypot(nr, nh) || 1; nr /= L; nh /= L;
    rings.push(g.count);
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * Math.PI * 2, rr = r * (1 + rib * Math.cos(ribs * t)), cs = Math.cos(t), sn = Math.sin(t);
      const p = F.p(cs * rr, h, sn * rr), d = F.d(cs * nr, nh, sn * nr);
      g.vert(p[0], p[1], p[2], d[0], d[1], d[2], k / n, h);
    }
  }
  for (let j = 0; j + 1 < prof.length; j++) for (let k = 0; k < n; k++) {
    const a = rings[j] + k, b = a + 1, c = rings[j + 1] + k + 1, d = rings[j + 1] + k;
    tri(g, a, b, c); tri(g, a, c, d);
  }
}
/** runde Stange (konisch) von p0 nach p1 */
function tube(g: GeoBuilder, p0: V3, p1: V3, r0: number, r1: number, n: number, caps = false) {
  const { F, L } = along(p0, p1);
  lathe(g, F, caps ? [[0, 0], [r0, 0], [r0, 0], [r1, L], [r1, L], [0, L]] : [[r0, 0], [r1, L]], n);
}
/** eckige Leiste von p0 nach p1 */
function rod(g: GeoBuilder, p0: V3, p1: V3, w: number, ends = true) {
  const { F, L } = along(p0, p1); box(g, F, -w / 2, 0, -w / 2, w / 2, L, w / 2, !ends, !ends);
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, col: string) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const t = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(t) * rr, y + Math.sin(t) * rr); }
  g.closePath(); g.fillStyle = col; g.fill(); g.lineWidth = 3; g.strokeStyle = '#2a1307'; g.stroke();
}
function fit(g: CanvasRenderingContext2D, text: string, font: (px: number) => string, px: number, maxW: number) {
  let s = px; g.font = font(s);
  while (s > 12 && g.measureText(text).width > maxW) { s--; g.font = font(s); }
  return s;
}

/** Lehmputz: warmer Sandton mit Flecken, nahtlos kachelbar (3 m je Kachel) */
function adobeTexture(scene: Scene, rnd: () => number) {
  const S = 512, t = new DynamicTexture('cafe_lehmputz', { width: S, height: S }, scene, true);
  const g = t.getContext() as CanvasRenderingContext2D;
  g.fillStyle = '#d3a673'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 520; i++) {
    const x = rnd() * S, y = rnd() * S, r = 8 + rnd() * 70, col = rnd() < 0.5 ? '255,236,200' : '125,74,38', a = 0.03 + rnd() * 0.08;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const px = x + ox, py = y + oy; if (px + r < 0 || px - r > S || py + r < 0 || py - r > S) continue;
      const gr = g.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(px - r, py - r, 2 * r, 2 * r);
    }
  }
  for (let i = 0; i < 7000; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(95,52,22,0.14)' : 'rgba(255,240,212,0.14)'; g.fillRect((rnd() * S) | 0, (rnd() * S) | 0, 2, 2); }
  t.update(true); t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE; t.uScale = t.vScale = 1 / 3;
  return t;
}
/** Holzdielen: 8 Dielen à 25 cm auf 2 m, Fugen versetzt, nahtlos */
function plankTexture(scene: Scene, rnd: () => number) {
  const S = 512, t = new DynamicTexture('cafe_dielen', { width: S, height: S }, scene, true);
  const g = t.getContext() as CanvasRenderingContext2D;
  g.fillStyle = '#26150a'; g.fillRect(0, 0, S, S);
  for (let p = 0; p < 8; p++) {
    const x0 = p * 64 + 1, w = 62; let y = rnd() * S, left = S;
    while (left > 1) {
      const l = Math.min(left, 150 + rnd() * 260), r = (108 + rnd() * 42) | 0, gg = (64 + rnd() * 26) | 0, b = (32 + rnd() * 14) | 0;
      const grain: Array<[number, number, number]> = []; for (let k = 0; k < 7; k++) grain.push([x0 + 3 + rnd() * (w - 6), (rnd() - 0.5) * 8, 0.12 + rnd() * 0.16]);
      for (const yy of [y, y - S]) {
        g.save(); g.beginPath(); g.rect(x0, yy, w, l - 2); g.clip();
        g.fillStyle = `rgb(${r},${gg},${b})`; g.fillRect(x0, yy, w, l - 2);
        for (const [gx, dx, a] of grain) { g.strokeStyle = `rgba(48,24,8,${a})`; g.lineWidth = 1.2; g.beginPath(); g.moveTo(gx, yy); g.bezierCurveTo(gx + dx, yy + l * 0.33, gx - dx, yy + l * 0.66, gx + dx * 0.5, yy + l); g.stroke(); }
        g.fillStyle = 'rgba(255,220,170,0.06)'; g.fillRect(x0, yy, 4, l);
        g.restore();
      }
      y += l; left -= l;
    }
  }
  t.update(true); t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE; t.uScale = t.vScale = 1 / 2;
  return t;
}
/** Holzschild im Western-Stil (nur Systemschriften) */
function signTexture(scene: Scene, rnd: () => number) {
  const W = 1024, H = 192, t = new DynamicTexture('cafe_schild', { width: W, height: H }, scene, true);
  const g = t.getContext() as CanvasRenderingContext2D;
  const tones = ['#6b3d1c', '#5a3216', '#74431f'];
  for (let i = 0; i < 3; i++) { g.fillStyle = tones[i]; g.fillRect(0, i * 64, W, 64); g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, i * 64 + 62, W, 2); }
  for (let i = 0; i < 170; i++) {
    const y = rnd() * H, x = rnd() * W - 80, l = 60 + rnd() * 260;
    g.strokeStyle = `rgba(35,18,6,${0.12 + rnd() * 0.2})`; g.lineWidth = 1 + rnd();
    g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + l * 0.3, y + (rnd() - 0.5) * 6, x + l * 0.7, y + (rnd() - 0.5) * 6, x + l, y); g.stroke();
  }
  g.strokeStyle = '#e9c27b'; g.lineWidth = 6; g.strokeRect(9, 9, W - 18, H - 18); g.lineWidth = 2; g.strokeRect(21, 21, W - 42, H - 42);
  for (const [x, y] of [[16, 16], [W - 16, 16], [16, H - 16], [W - 16, H - 16]]) { g.fillStyle = '#2b2b2b'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
  star(g, 80, 92, 34, '#f4b63f'); star(g, W - 80, 92, 34, '#f4b63f');
  const title = 'KOJOT KACHKÉIS';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  const px = fit(g, title, s => `bold ${s}px Georgia, "Times New Roman", serif`, 98, W - 270);
  g.fillStyle = 'rgba(20,9,3,0.85)'; g.fillText(title, W / 2 + 4, 120);
  g.lineWidth = Math.max(6, px * 0.12); g.strokeStyle = '#2a1307'; g.strokeText(title, W / 2, 116);
  const gr = g.createLinearGradient(0, 46, 0, 118); gr.addColorStop(0, '#fff2c4'); gr.addColorStop(0.55, '#f6c255'); gr.addColorStop(1, '#d5742a');
  g.fillStyle = gr; g.fillText(title, W / 2, 116);
  g.font = 'bold 34px Georgia, "Times New Roman", serif'; g.fillStyle = '#f6e6c4';
  g.fillText('~   T E X - L U X    C A F É   ~', W / 2, 163);
  t.update(true); t.anisotropicFilteringLevel = 4;
  return t;
}
/** Tafel-Speisekarte in Kreideoptik: zwei Spalten à 7 Einträge */
function menuTexture(scene: Scene, rnd: () => number, menu: Array<[string, string, string]>) {
  const W = 1280, H = 832, t = new DynamicTexture('cafe_speisekarte', { width: W, height: H }, scene, true);
  const g = t.getContext() as CanvasRenderingContext2D;
  g.fillStyle = '#1c2520'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * W, y = rnd() * H, r = 40 + rnd() * 140, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${0.02 + rnd() * 0.04})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  g.textBaseline = 'alphabetic'; g.textAlign = 'center';
  fit(g, 'KOJOT KACHKÉIS', s => `bold ${s}px Georgia, "Times New Roman", serif`, 70, W - 300); g.fillStyle = '#f6f3e9'; g.fillText('KOJOT KACHKÉIS', W / 2, 84);
  g.font = 'italic 28px Georgia, "Times New Roman", serif'; g.fillStyle = '#f2d27a'; g.fillText('Tex-Lux Café  ·  Kaart / Speisekarte', W / 2, 124);
  star(g, 150, 70, 22, '#f2d27a'); star(g, W - 150, 70, 22, '#f2d27a');
  g.strokeStyle = 'rgba(246,243,233,0.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(90, 146);
  for (let x = 90; x <= W - 90; x += 40) g.lineTo(x, 146 + (rnd() - 0.5) * 3); g.stroke();
  g.beginPath(); g.moveTo(W / 2, 172); g.lineTo(W / 2 + 2, 758); g.lineWidth = 2; g.strokeStyle = 'rgba(246,243,233,0.35)'; g.stroke();
  const colX = [56, 676], colW = 550, y0 = 200, dy = 86;
  menu.forEach(([lb, de, pr], i) => {
    const x = colX[i < 7 ? 0 : 1], y = y0 + (i % 7) * dy;
    g.textAlign = 'right'; g.font = 'bold 32px "Trebuchet MS", Verdana, Arial, sans-serif'; g.fillStyle = '#ffd36b'; g.fillText(pr, x + colW, y);
    const pw = g.measureText(pr).width;
    g.textAlign = 'left'; fit(g, lb, s => `bold ${s}px "Trebuchet MS", Verdana, Arial, sans-serif`, 34, colW - pw - 30);
    g.fillStyle = '#f7f4ea'; g.fillText(lb, x, y);
    const lw = g.measureText(lb).width; g.fillStyle = 'rgba(247,244,234,0.45)';
    for (let d = x + lw + 12; d < x + colW - pw - 10; d += 12) g.fillRect(d, y - 7, 3, 3);
    fit(g, de, s => `italic ${s}px Georgia, "Times New Roman", serif`, 25, colW - 8); g.fillStyle = '#a9d8c3'; g.fillText(de, x + 4, y + 33);
  });
  g.textAlign = 'center'; g.font = 'italic 24px Georgia, "Times New Roman", serif'; g.fillStyle = '#f2d27a';
  g.fillText('Alles mat vill Léift a Kachkéis  ·  Alles mit viel Liebe und Kochkäse', W / 2, 806);
  t.update(true); t.anisotropicFilteringLevel = 4;
  return t;
}

/**
 * Baut das Café hinter einer Türöffnung.
 * door: Mitte der Öffnung am Boden auf der Außenwandebene; yaw zeigt von der Straße in den Raum (sin yaw, 0, cos yaw).
 * detail: 0 = schwache Handys … 3 = Cloud-Grafikkarte (wie buildBuildings).
 */
export function buildCafe(scene: Scene, door: { x: number; y: number; z: number; yaw: number }, detail: number): CafeResult {
  let seed = 7331; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const f: V3 = [Math.sin(door.yaw), 0, Math.cos(door.yaw)], ex: V3 = [-Math.cos(door.yaw), 0, Math.sin(door.yaw)]; // ex = rechts beim Hineingehen
  const R = new Fr([door.x, door.y, door.z], ex, UP, f);
  const HW = 6.5, D0 = 0.3, D1 = 9.8, H = 3.6, DW = 1.1, DH = 2.6, FL = 0.02;
  const RF = R.at(0, FL, 0); // Fußboden-Oberkante
  const N = detail >= 2 ? 12 : detail >= 1 ? 8 : 6, NB = detail >= 2 ? 8 : 6, NS = 6;
  const putz = new CGeo(), boden = new CGeo(), fest = new CGeo(), deko = new CGeo(), bulbs = new CGeo(), menuG = new CGeo(), signG = new CGeo();
  const seats: Seat[] = [];
  const addSeat = (F: Fr) => seats.push({ x: F.o[0], y: F.o[1], z: F.o[2], yaw: Math.atan2(F.z[0], F.z[2]), kind: 'cafe', taken: false });
  const back = R.d(0, 0, -1), front = R.d(0, 0, 1), right = R.d(1, 0, 0), left = R.d(-1, 0, 0), down = R.d(0, -1, 0);

  // ---------- Hülle: Innenwände, Laibungen, Sturz, Decke (Lehmputz) ----------
  const wall = (a0: number, c0: number, a1: number, c1: number, h0: number, h1: number, n: V3) => {
    const s0 = a0 + c0, s1 = a1 + c1;
    quad(putz, [R.p(a0, h0, c0), R.p(a1, h0, c1), R.p(a1, h1, c1), R.p(a0, h1, c0)], n, [[s0, h0], [s1, h0], [s1, h1], [s0, h1]]);
  };
  const flat = (g: CGeo, a0: number, c0: number, a1: number, c1: number, h: number, n: V3) =>
    quad(g, [R.p(a0, h, c0), R.p(a1, h, c0), R.p(a1, h, c1), R.p(a0, h, c1)], n, [[a0, c0], [a1, c0], [a1, c1], [a0, c1]]);
  wall(-HW, D1, HW, D1, -0.05, H, back);
  wall(-HW, D0, -HW, D1, -0.05, H, right);
  wall(HW, D0, HW, D1, -0.05, H, left);
  wall(-HW, D0, -DW, D0, -0.05, H, front); wall(DW, D0, HW, D0, -0.05, H, front); wall(-DW, D0, DW, D0, DH, H, front);
  wall(-DW, -0.01, -DW, D0, -0.05, DH, right); wall(DW, -0.01, DW, D0, -0.05, DH, left); // Laibungen
  flat(putz, -DW, -0.01, DW, D0, DH, down); // Sturz
  flat(putz, -HW, D0, HW, D1, H, down); // Decke
  // ---------- Holzdielen ----------
  flat(boden, -HW, D0, HW, D1, FL, UP);
  flat(boden, -DW, -0.02, DW, D0, FL, UP); // Schwelle

  // ---------- Wandsockel in Terrakotta, Deckenbalken, Türrahmen ----------
  deko.paint(C.band);
  const sockel = (a0: number, c0: number, a1: number, c1: number, n: V3) => quad(deko, [RF.p(a0, -FL, c0), RF.p(a1, -FL, c1), RF.p(a1, 0.8, c1), RF.p(a0, 0.8, c0)], n);
  sockel(-HW, D1 - 0.015, -5.0, D1 - 0.015, back); sockel(1.6, D1 - 0.015, HW, D1 - 0.015, back);
  sockel(-HW + 0.015, D0, -HW + 0.015, D1, right); sockel(HW - 0.015, D0, HW - 0.015, D1, left);
  sockel(-HW, D0 + 0.015, -DW - 0.14, D0 + 0.015, front); sockel(DW + 0.14, D0 + 0.015, HW, D0 + 0.015, front);
  deko.paint(C.woodD);
  box(deko, RF, -HW, 0.8, D1 - 0.035, -5.0, 0.85, D1); box(deko, RF, 1.6, 0.8, D1 - 0.035, 2.42, 0.85, D1); box(deko, RF, 5.78, 0.8, D1 - 0.035, HW, 0.85, D1);
  box(deko, RF, -HW, 0.8, D0, -HW + 0.035, 0.85, D1); box(deko, RF, HW - 0.035, 0.8, D0, HW, 0.85, D1);
  box(deko, RF, -HW, 0.8, D0, -DW - 0.14, 0.85, D0 + 0.035); box(deko, RF, DW + 0.14, 0.8, D0, HW, 0.85, D0 + 0.035);
  for (const a of [-4.8, -1.6, 1.6, 4.8]) box(deko, R, a - 0.1, H - 0.24, D0, a + 0.1, H, D1, false, true);
  for (const c of [3.4, 6.6]) box(deko, R, -HW, H - 0.2, c - 0.09, HW, H, c + 0.09, false, true);
  for (const [c0, c1] of [[D0, D0 + 0.04], [-0.04, 0]]) { // Türrahmen innen und außen
    box(deko, R, -DW - 0.14, 0, c0, -DW, DH + 0.14, c1, true); box(deko, R, DW, 0, c0, DW + 0.14, DH + 0.14, c1, true);
    box(deko, R, -DW, DH, c0, DW, DH + 0.14, c1);
  }

  // ---------- Möbel ----------
  const chair = (F: Fr, frame: RGB, seatC: RGB) => {
    deko.paint(frame);
    for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) box(deko, F, x - 0.02, 0, z - 0.02, x + 0.02, 0.44, z + 0.02, true);
    for (const x of [-0.18, 0.18]) box(deko, F, x - 0.022, 0.44, -0.212, x + 0.022, 0.98, -0.168, true);
    box(deko, F, -0.2, 0.62, -0.205, 0.2, 0.7, -0.175); box(deko, F, -0.2, 0.84, -0.205, 0.2, 0.93, -0.175);
    deko.paint(seatC); box(deko, F, -0.22, 0.43, -0.22, 0.22, 0.47, 0.22);
    addSeat(F);
  };
  const table = (F: Fr, w: number, d: number, top: RGB, legs: RGB, tiles = true) => {
    fest.paint(top); box(fest, F, -w / 2, 0.72, -d / 2, w / 2, 0.76, d / 2);
    fest.paint(legs);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const x = sx * (w / 2 - 0.07), z = sz * (d / 2 - 0.07); box(fest, F, x - 0.03, 0, z - 0.03, x + 0.03, 0.72, z + 0.03, true); }
    if (tiles) for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { // Talavera-Kacheln in der Platte
      deko.paint(i * k > 0 ? C.cobalt : C.white); const x = i * 0.095, z = k * 0.095, s = 0.085;
      quad(deko, [F.p(x - s, 0.763, z - s), F.p(x + s, 0.763, z - s), F.p(x + s, 0.763, z + s), F.p(x - s, 0.763, z + s)], F.d(0, 1, 0));
    }
  };
  const decor = (T: Fr) => { // Salsaflasche und Mini-Kaktus
    deko.paint(C.red); lathe(deko, T.at(0.27, 0.76, 0.24), [[0.022, 0], [0.022, 0.09], [0.009, 0.12], [0.009, 0.15], [0, 0.155]], NS);
    deko.paint(C.terra); lathe(deko, T.at(-0.27, 0.76, -0.24), [[0.035, 0], [0.045, 0.06], [0, 0.06]], NS);
    deko.paint(C.green); lathe(deko, T.at(-0.27, 0.82, -0.24), [[0, 0], [0.03, 0.02], [0.028, 0.06], [0, 0.075]], NS, detail >= 2 ? 0.15 : 0, 3);
  };
  const group = (base: Fr, a: number, c: number, w: number, offs: Array<[number, number]>, top: RGB, legs: RGB, chairC: RGB, seatC: RGB, deco: boolean) => {
    const T = base.at(a, 0, c); table(T, w, w, top, legs, deco);
    for (const [da, dc] of offs) chair(T.at(da, 0, dc).rotY(Math.atan2(-da, -dc)), chairC, seatC);
    if (deco) decor(T);
  };
  // links: drei Zweiertische (Stühle quer), rechts: vier Zweiertische (Stühle längs)
  for (const c of [1.9, 4.0, 6.1]) group(RF, -3.0, c, 0.8, [[-0.65, 0], [0.65, 0]], C.wood, C.woodD, C.wood, C.straw, true);
  for (const a of [3.0, 5.4]) for (const c of [2.2, 4.7]) group(RF, a, c, 0.8, [[0, -0.65], [0, 0.65]], C.wood, C.woodD, C.woodD, C.straw, true);

  // Sitznische an der linken Wand: zwei Bänke mit hoher Lehne, Tisch dazwischen
  for (const [s0, s1, b0, b1, k0, k1] of [[1.2, 1.75, 1.05, 1.2, 1.2, 1.28], [3.25, 3.8, 3.8, 3.95, 3.72, 3.8]]) {
    fest.paint(C.woodD); box(fest, RF, -HW + 0.02, 0, s0, -4.9, 0.42, s1, true); box(fest, RF, -HW + 0.02, 0, b0, -4.9, 1.25, b1, true);
    fest.paint(C.leather); box(fest, RF, -HW + 0.04, 0.42, s0 + 0.02, -4.92, 0.48, s1 - 0.02, true);
    deko.paint(C.leather); box(deko, RF, -HW + 0.04, 0.55, k0, -4.92, 1.15, k1, true);
  }
  fest.paint(C.woodD); box(fest, RF, -HW + 0.02, 0.72, 1.95, -5.1, 0.76, 3.05); box(fest, RF, -5.86, 0, 2.44, -5.74, 0.72, 2.56, true); box(fest, RF, -6.1, 0, 2.25, -5.5, 0.04, 2.75, true);
  decor(RF.at(-5.8, 0, 2.5));
  for (const a of [-6.05, -5.35]) { addSeat(RF.at(a, 0, 1.48)); addSeat(RF.at(a, 0, 3.52).rotY(Math.PI)); }

  // ---------- Theke: Korpus mit Talavera-Fliesen, Platte, Fußstange, Hocker, Zapfhähne ----------
  fest.paint(C.wood); box(fest, RF, -5.2, 0, 7.7, 1.8, 1.02, 8.3, true);
  fest.paint(C.woodD); box(fest, RF, -5.28, 1.02, 7.55, 1.88, 1.08, 8.38);
  for (let i = 0; i < 34; i++) for (let j = 0; j < 4; j++) {
    const a0 = -5.15 + i * 0.2 + 0.01, h0 = 0.12 + j * 0.2 + 0.01, r = rnd();
    deko.paint(r < 0.08 ? C.yellow : r < 0.14 ? C.terra : (i + j) % 2 ? C.white : C.cobalt);
    quad(deko, [RF.p(a0, h0, 7.695), RF.p(a0 + 0.18, h0, 7.695), RF.p(a0 + 0.18, h0 + 0.18, 7.695), RF.p(a0, h0 + 0.18, 7.695)], back);
  }
  deko.paint(C.brass); tube(deko, RF.p(-5.1, 0.22, 7.56), RF.p(1.7, 0.22, 7.56), 0.022, 0.022, NS);
  for (const a of [-4.6, -2.6, -0.6, 1.4]) rod(deko, RF.p(a, 0.22, 7.56), RF.p(a, 0.22, 7.7), 0.025);
  for (let i = 0; i < 7; i++) {
    const S = RF.at(-4.7 + i, 0, 7.15);
    deko.paint(C.iron); lathe(deko, S, [[0.2, 0], [0.2, 0.025], [0, 0.03]], N); tube(deko, S.p(0, 0.02, 0), S.p(0, 0.73, 0), 0.025, 0.025, NS);
    deko.paint(C.brass); lathe(deko, S, [[0.16, 0.3], [0.16, 0.33]], N);
    deko.paint(C.leather); lathe(deko, S, [[0, 0.72], [0.19, 0.72], [0.2, 0.76], [0.18, 0.8], [0, 0.81]], N);
  }
  const HANDLES: RGB[] = [C.dark, C.red, C.green];
  for (const a of [-1.5, -0.1]) {
    const T = RF.at(a, 1.08, 7.95);
    deko.paint(C.brass); tube(deko, T.p(0, 0, 0), T.p(0, 0.42, 0), 0.04, 0.035, N); rod(deko, T.p(-0.2, 0.4, 0), T.p(0.2, 0.4, 0), 0.05);
    for (let k = 0; k < 3; k++) {
      const dx = (k - 1) * 0.13;
      deko.paint(C.brass); tube(deko, T.p(dx, 0.39, 0.02), T.p(dx, 0.3, 0.09), 0.012, 0.01, NS);
      deko.paint(HANDLES[k]); tube(deko, T.p(dx, 0.42, 0.03), T.p(dx, 0.6, 0.05), 0.018, 0.014, NS, true);
    }
    deko.paint(C.iron); box(deko, T, -0.25, 0, 0.05, 0.25, 0.02, 0.27, true);
  }
  // Gläser auf der Theke
  deko.paint(C.glass);
  for (const a of [-4.2, -4.05, -3.0, -2.2, 0.9, 1.05]) lathe(deko, RF.at(a, 1.08, 7.8), [[0.03, 0], [0.035, 0.1], [0.032, 0.1], [0.027, 0.01], [0, 0.01]], NS);

  // ---------- Rückbuffet: Unterschrank, Rückwand, drei Flaschenborde ----------
  fest.paint(C.wood); box(fest, RF, -5.0, 0, 9.25, 1.6, 0.95, D1, true);
  fest.paint(C.woodD); box(fest, RF, -5.05, 0.95, 9.2, 1.65, 0.99, D1); box(fest, RF, -5.0, 0.99, 9.72, 1.6, 2.55, D1, true);
  deko.paint(C.woodL);
  for (let i = 0; i < 8; i++) { const a = -4.9 + i * 0.81; quad(deko, [RF.p(a, 0.12, 9.245), RF.p(a + 0.68, 0.12, 9.245), RF.p(a + 0.68, 0.83, 9.245), RF.p(a, 0.83, 9.245)], back); }
  deko.paint(C.woodD); for (const h of [1.33, 1.73, 2.13]) box(deko, RF, -4.95, h - 0.03, 9.44, 1.55, h, 9.72);
  const step = detail >= 2 ? 0.14 : detail >= 1 ? 0.17 : 0.22;
  for (const h of [0.99, 1.33, 1.73, 2.13]) for (let a = -4.85; a < 1.48; a += step) {
    if (h === 0.99 && a > -1.9) { deko.paint(C.glass); lathe(deko, RF.at(a, h, 9.5), [[0.03, 0], [0.035, 0.1], [0.032, 0.1], [0.027, 0.01], [0, 0.01]], NS); continue; }
    const s = 0.8 + rnd() * 0.4; deko.paint(BOTTLES[Math.floor(rnd() * BOTTLES.length)]);
    lathe(deko, RF.at(a + (rnd() - 0.5) * 0.02, h, 9.58), [[0.034, 0], [0.034, 0.17 * s], [0.012, 0.22 * s], [0.011, 0.29 * s], [0, 0.295 * s]], NB);
  }

  // ---------- Tafel-Speisekarte neben der Theke (Rückwand rechts) ----------
  deko.paint(C.woodD);
  box(deko, RF, 2.42, 3.08, 9.68, 5.78, 3.16, D1); box(deko, RF, 2.42, 0.92, 9.64, 5.78, 1.0, D1);
  box(deko, RF, 2.42, 1.0, 9.68, 2.5, 3.08, D1); box(deko, RF, 5.7, 1.0, 9.68, 5.78, 3.08, D1);
  quad(menuG, [RF.p(2.5, 1.0, 9.72), RF.p(5.7, 1.0, 9.72), RF.p(5.7, 3.08, 9.72), RF.p(2.5, 3.08, 9.72)], back);
  const ms = RF.p(4.1, 0, 8.4);

  // ---------- Deko: Kakteen, Wagenrad, Hörnerschädel, Sombreros, Serape, Laternen ----------
  const cactus = (F: Fr, Hc: number, arms: Array<[number, number, number]>) => {
    deko.paint(C.terra); lathe(deko, F, [[0.17, 0], [0.23, 0.36], [0.26, 0.37], [0.26, 0.42], [0.22, 0.42], [0.21, 0.38], [0, 0.38]], N);
    deko.paint(C.cobalt); lathe(deko, F, [[0.218, 0.25], [0.226, 0.3]], N);
    deko.paint(C.soil); lathe(deko, F, [[0.212, 0.385], [0, 0.385]], N);
    const NC = detail >= 2 ? 16 : 8, rib = detail >= 2 ? 0.1 : 0;
    deko.paint(C.green); lathe(deko, F.at(0, 0.38, 0), [[0.11, 0], [0.11, Hc - 0.12], [0.08, Hc - 0.03], [0, Hc]], NC, rib);
    for (const [s, h, l] of arms) {
      tube(deko, F.p(0, 0.38 + h, 0), F.p(s * 0.24, 0.38 + h, 0), 0.06, 0.06, NS);
      lathe(deko, F.at(s * 0.24, 0.38 + h - 0.05, 0), [[0, 0], [0.065, 0.03], [0.065, l], [0.045, l + 0.05], [0, l + 0.07]], NC, rib);
    }
  };
  cactus(RF.at(-1.75, 0, 0.75), 1.2, [[1, 0.45, 0.3], [-1, 0.6, 0.25]]);
  cactus(RF.at(1.75, 0, 0.75), 1.1, [[-1, 0.4, 0.3]]);
  cactus(RF.at(-6.0, 0, 5.0), 1.4, [[1, 0.55, 0.35], [-1, 0.75, 0.25]]);
  cactus(RF.at(6.05, 0, 9.3), 1.5, [[-1, 0.6, 0.4], [1, 0.8, 0.3]]);
  cactus(R.at(-1.6, 0, -0.45), 1.0, [[-1, 0.4, 0.28]]);
  cactus(R.at(1.6, 0, -0.45), 1.0, [[1, 0.45, 0.25]]);

  // Wagenrad an der rechten Wand
  const Wf = new Fr(RF.p(HW - 0.02, 1.65, 3.45), front, left, UP);
  const K = detail >= 2 ? 20 : 14, ring = (r: number, w: number, col: RGB) => {
    deko.paint(col);
    for (let k = 0; k < K; k++) { const t0 = (k / K) * Math.PI * 2 - 0.03, t1 = ((k + 1) / K) * Math.PI * 2 + 0.03; rod(deko, Wf.p(Math.cos(t0) * r, 0.06, Math.sin(t0) * r), Wf.p(Math.cos(t1) * r, 0.06, Math.sin(t1) * r), w); }
  };
  ring(0.55, 0.07, C.wood); ring(0.6, 0.03, C.iron);
  deko.paint(C.woodL); for (let k = 0; k < 10; k++) { const t = (k / 10) * Math.PI * 2; rod(deko, Wf.p(Math.cos(t) * 0.08, 0.06, Math.sin(t) * 0.08), Wf.p(Math.cos(t) * 0.53, 0.06, Math.sin(t) * 0.53), 0.04); }
  deko.paint(C.woodD); tube(deko, Wf.p(0, 0, 0), Wf.p(0, 0.15, 0), 0.1, 0.08, N, true);
  deko.paint(C.iron); tube(deko, Wf.p(0, 0.15, 0), Wf.p(0, 0.19, 0), 0.035, 0.03, NS, true);

  // Longhorn-Schädel über dem Flaschenregal
  const S = new Fr(RF.p(-1.7, 2.6, D1 - 0.04), ex, UP, back);
  deko.paint(C.bone); lathe(deko, new Fr(S.o, S.x, S.y, scl(S.z, 0.5)), [[0, 0], [0.05, 0], [0.065, 0.08], [0.08, 0.2], [0.12, 0.32], [0.13, 0.38], [0.1, 0.43], [0, 0.45]], N);
  deko.paint(C.dark);
  for (const s of [-1, 1]) {
    lathe(deko, new Fr(S.p(s * 0.07, 0.31, 0.052), S.x, S.z, S.y), [[0.03, 0], [0, 0]], NS);
    lathe(deko, new Fr(S.p(s * 0.025, 0.035, 0.028), S.x, S.z, S.y), [[0.012, 0], [0, 0]], NS);
  }
  const hp: V3[] = [[0.08, 0.39, 0], [0.25, 0.41, 0.03], [0.4, 0.41, 0.05], [0.53, 0.44, 0.05], [0.63, 0.51, 0.04], [0.69, 0.6, 0.03], [0.71, 0.68, 0.02]];
  const hr = [0.045, 0.04, 0.034, 0.028, 0.021, 0.014, 0.006];
  for (const s of [-1, 1]) for (let j = 0; j + 1 < hp.length; j++) {
    deko.paint(mix(C.bone, C.horn, j / (hp.length - 2)));
    tube(deko, S.p(s * hp[j][0], hp[j][1], hp[j][2]), S.p(s * hp[j + 1][0], hp[j + 1][1], hp[j + 1][2]), hr[j], hr[j + 1], NS, j === hp.length - 2);
  }

  // Sombreros an den Wänden (Achse = Wandnormale)
  const sombrero = (o: V3, n: V3, hat: RGB, band: RGB, tilt: number) => {
    const x = unit(cross(n, UP)), F = new Fr(o, x, n, cross(x, n)).rotX(tilt);
    deko.paint(hat); lathe(deko, F, [[0, 0], [0.42, 0], [0.42, 0], [0.45, 0.05], [0.43, 0.065], [0.39, 0.025], [0.15, 0.035], [0.14, 0.21], [0.11, 0.29], [0, 0.3]], N + 4);
    deko.paint(band); lathe(deko, F, [[0.143, 0.04], [0.137, 0.1]], N + 4); lathe(deko, F, [[0.34, 0.033], [0.3, 0.037]], N + 4);
  };
  sombrero(RF.p(-HW + 0.01, 2.15, 2.5), right, C.straw, C.red, 0.12);
  sombrero(RF.p(-HW + 0.01, 2.05, 6.4), right, C.straw, C.green, -0.1);
  sombrero(RF.p(HW - 0.01, 2.1, 6.3), left, C.red, C.cream, 0.08);
  sombrero(RF.p(HW - 0.01, 2.4, 7.45), left, C.straw, C.cobalt, -0.12);
  sombrero(RF.p(-3.6, 2.3, D0 + 0.01), front, C.straw, C.red, 0.05);
  // Serape (gestreifte Decke) an der Vorderwand rechts
  const SER: RGB[] = [C.red, C.orange, C.yellow, C.green, C.cobalt, C.pink, C.dark];
  for (let i = 0; i < 14; i++) { deko.paint(SER[i % SER.length]); const h0 = 1.3 + i * 0.09; quad(deko, [RF.p(2.6, h0, D0 + 0.02), RF.p(4.6, h0, D0 + 0.02), RF.p(4.6, h0 + 0.09, D0 + 0.02), RF.p(2.6, h0 + 0.09, D0 + 0.02)], front); }

  // Glühbirnen (Leuchtmaterial) und Lichterketten
  const bulbProf: Prof = [[0, 0], [0.012, 0.004], [0.03, 0.03], [0.028, 0.055], [0.014, 0.075], [0, 0.08]];
  const bulb = (p: V3, col: RGB) => {
    deko.paint(C.iron); tube(deko, p, [p[0], p[1] - 0.035, p[2]], 0.011, 0.011, 5);
    bulbs.ink = col; lathe(bulbs, new Fr([p[0], p[1] - 0.03, p[2]], [1, 0, 0], [0, -1, 0], [0, 0, 1]), bulbProf, NB);
  };
  const pick = () => BULBS[Math.floor(rnd() * BULBS.length)];
  const bulbStep = detail >= 1 ? 0.5 : 0.7;
  const chain = (A: V3, B: V3, sag: number) => {
    const n = Math.max(2, Math.round(Math.hypot(B[0] - A[0], B[2] - A[2]) / bulbStep)); let prev = A;
    for (let i = 1; i <= n; i++) {
      const s = i / n, p: V3 = [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s - sag * 4 * s * (1 - s), A[2] + (B[2] - A[2]) * s];
      deko.paint(C.iron); rod(deko, prev, p, 0.008, false);
      if (i < n) bulb(p, pick()); prev = p;
    }
  };
  for (const c of [2.3, 4.6, 6.9]) { chain(R.p(-HW + 0.1, 3.3, c), R.p(0, 3.3, c), 0.35); chain(R.p(0, 3.3, c), R.p(HW - 0.1, 3.3, c), 0.35); }
  // Blechlaternen über Nische und Theke
  const lantern = (a: number, c: number, hb: number) => {
    const F = RF.at(a, hb, c);
    deko.paint(C.iron); rod(deko, F.p(0, 0.3, 0), RF.p(a, H - FL, c), 0.012);
    deko.paint(C.brass); lathe(deko, F, [[0.17, 0], [0.12, 0.12], [0.05, 0.22], [0.02, 0.3], [0, 0.31]], N);
    deko.paint(C.yellow); lathe(deko, F, [[0, 0.29], [0.018, 0.285], [0.045, 0.21], [0.115, 0.11], [0.162, 0]], N);
    bulb(F.p(0, 0.16, 0), BULBS[0]);
  };
  lantern(-5.8, 2.5, 2.0);
  for (const a of [-3.9, -1.6, 0.7]) lantern(a, 7.95, 2.3);

  // ---------- Außen: Schild, Markise, Lichterkette, Terrasse ----------
  const SW = 3.73, sh0 = 2.95, sh1 = 3.65;
  deko.paint(C.woodD); box(deko, R, -SW / 2 - 0.08, sh0 - 0.04, -0.05, SW / 2 + 0.08, sh1 + 0.04, 0);
  quad(signG, [R.p(-SW / 2, sh0, -0.056), R.p(SW / 2, sh0, -0.056), R.p(SW / 2, sh1, -0.056), R.p(-SW / 2, sh1, -0.056)], back);
  const aw0 = 2.92, aw1 = 2.42, av = -1.7, nUp = R.d(0, -av, aw1 - aw0);
  for (let i = 0; i < 20; i++) {
    const a0 = -4.5 + i * 0.45, a1 = a0 + 0.45; deko.paint(i % 2 ? C.cream : C.red);
    const top = [R.p(a0, aw0, -0.02), R.p(a1, aw0, -0.02), R.p(a1, aw1, av), R.p(a0, aw1, av)];
    quad(deko, top, nUp); quad(deko, top, neg(nUp));
    const flap = [R.p(a0, aw1 - 0.2, av), R.p(a1, aw1 - 0.2, av), R.p(a1, aw1, av), R.p(a0, aw1, av)];
    quad(deko, flap, back); quad(deko, flap, front);
  }
  deko.paint(C.iron);
  rod(deko, R.p(-4.55, aw0 + 0.02, -0.03), R.p(4.55, aw0 + 0.02, -0.03), 0.05);
  for (const s of [-1, 1]) rod(deko, R.p(s * 4.45, 2.05, -0.02), R.p(s * 4.45, aw1 - 0.01, av + 0.03), 0.03);
  chain(R.p(-4.4, 2.2, av + 0.08), R.p(4.4, 2.2, av + 0.08), 0.1);
  for (const a of [-3.9, -2.3, 2.5]) group(R, a, -1.2, 0.75, [[0, -0.62], [0, 0.62]], C.turq, C.iron, C.iron, C.red, false);

  // ---------- Materialien und Meshes ----------
  const meshes: Mesh[] = [];
  const mk = (g: CGeo, name: string, mat: Material, colored: boolean, solid: boolean) => {
    const m = g.build(name, scene, mat); if (!m) return;
    if (colored) m.setVerticesData(VertexBuffer.ColorKind, g.col, false, 4);
    if (solid) new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0 }, scene);
    meshes.push(m);
  };
  const pbr = (name: string, tex: Texture | null, rough: number, glow: number) => {
    const m = new PBRMaterial(name, scene); m.albedoColor = Color3.White(); if (tex) m.albedoTexture = tex;
    m.metallic = 0; m.roughness = rough; m.environmentIntensity = 0.85; m.emissiveColor = new Color3(glow, glow * 0.72, glow * 0.5); // warmes Raumlicht ohne Lichtquelle
    return m;
  };
  const lit = (name: string, tex: Texture | null) => {
    const m = new StandardMaterial(name, scene); m.disableLighting = true; m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black();
    if (tex) { m.emissiveTexture = tex; m.emissiveColor = Color3.Black(); } else m.emissiveColor = Color3.White(); // ohne Textur: Eckpunktfarbe = Leuchtfarbe
    return m;
  };
  mk(putz, 'cafe_waende', pbr('cafe_lehmputz', adobeTexture(scene, rnd), 0.95, 0.07), false, true);
  mk(boden, 'cafe_boden', pbr('cafe_dielen', plankTexture(scene, rnd), 0.7, 0.05), false, true);
  const bunt = pbr('cafe_moebel', null, 0.7, 0.03);
  mk(fest, 'cafe_moebel', bunt, true, true);
  mk(deko, 'cafe_deko', bunt, true, false);
  mk(bulbs, 'cafe_gluehbirnen', lit('cafe_gluehbirne', null), true, false);
  mk(menuG, 'cafe_speisekarte', lit('cafe_speisekarte', menuTexture(scene, rnd, MENU)), false, false);
  mk(signG, 'cafe_schild', lit('cafe_schild', signTexture(scene, rnd)), false, false);

  const inside = (x: number, z: number) => {
    const dx = x - door.x, dz = z - door.z, a = dx * ex[0] + dz * ex[2], c = dx * f[0] + dz * f[2];
    return a > -HW && a < HW && c > 0 && c < D1;
  };
  return { meshes, seats, menu: MENU.map(m => [m[0], m[1], m[2]] as [string, string, string]), menuSpot: new Vector3(ms[0], ms[1], ms[2]), inside };
}
