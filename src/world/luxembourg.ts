import { Mesh, MeshBuilder, VertexData, VertexBuffer, PhysicsAggregate, PhysicsShapeType, PBRMaterial, type Scene } from '@babylonjs/core';
import { pip, type WorldData, type Flat } from './data';
import { luxAtlas, fitText, roundRect, FONT, type Rect, type LuxAtlas } from './luxatlas';

/**
 * Luxemburger Straßenbild (Team LUXEMBURG): Straßennamensschilder an echten Kreuzungen (Namen aus OpenStreetMap),
 * Verkehrszeichen nach Luxemburger Code de la Route (STOP, Vorfahrt gewähren, Zone 30, 50, Fußgängerüberweg, Parken),
 * Bushaltestellen mit echten Namen (Schild E,19 + Namensschild, Wartehäuschen, weiße Zickzacklinie und „BUS“ nach
 * Art. 110), Fahnen (Luxemburg, Roude Léiw, Europa) an öffentlichen Gebäuden, gelbe Briefkästen, Mülleimer,
 * Fahrradbügel, Ladesäulen, Litfaßsäulen und Plakatwände mit (erfundener, nicht markenbezogener) Werbung.
 *
 * Leistung: alles in EINER Atlas-Textur (world/luxatlas.ts), Geometrie je 128-m-Feld zu einem Mesh verschmolzen,
 * weiter weg nicht gezeichnet. Fahnen wehen (ein Mesh, Eckpunkte werden nur in der Nähe bewegt).
 */
type H = (x: number, z: number) => number;
type V = [number, number, number];
export interface LuxStop { n: string; t: string; x: number; z: number; sh: number; }
export interface LuxData { stops: LuxStop[]; post: number[][]; charge: number[][]; flags: number[][]; }
export interface LuxWorld {
  meshes: Mesh[]; flags: Mesh | null; stops: Array<LuxStop & { y: number }>;
  count: Record<string, number>; atlas: LuxAtlas;
  /** Standorte (Art, x, z) – für Tests und Bildschirmfotos */ where: Array<[string, number, number]>;
  /** Bodenhöhe */ height: (x: number, z: number) => number;
}

// ————————————————————————————— Geometrie —————————————————————————————
class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; idx: number[] = [];
  get n() { return this.pos.length / 3; }
  vert(p: V, n: V, u: number, v: number) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(u, v); return this.n - 1; }
  /** Dreieck, Umlaufsinn nach der Normale (wie vehicles/carmodels.ts: Babylon rechtshändig → a,c,b) */
  tri(a: number, b: number, c: number) {
    const P = this.pos, N = this.nor, A = a * 3, B = b * 3, C = c * 3;
    const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const s = fx * (N[A] + N[B] + N[C]) + fy * (N[A + 1] + N[B + 1] + N[C + 1]) + fz * (N[A + 2] + N[B + 2] + N[C + 2]);
    if (s >= 0) this.idx.push(a, c, b); else this.idx.push(a, b, c);
  }
  /** Rechteck: Mitte c, Normale n, Achsen ax (→ u, „rechts“) und ay (→ v, „oben“), halbe Maße */
  face(c: V, n: V, ax: V, ay: V, hw: number, hh: number, r: Rect) {
    const p = (a: number, b: number): V => [c[0] + ax[0] * a * hw + ay[0] * b * hh, c[1] + ax[1] * a * hw + ay[1] * b * hh, c[2] + ax[2] * a * hw + ay[2] * b * hh];
    const i0 = this.vert(p(-1, -1), n, r.u0, r.v0), i1 = this.vert(p(1, -1), n, r.u1, r.v0), i2 = this.vert(p(1, 1), n, r.u1, r.v1), i3 = this.vert(p(-1, 1), n, r.u0, r.v1);
    this.tri(i0, i1, i2); this.tri(i0, i2, i3);
  }
  /** senkrechte Tafel mit Blick in Richtung yaw (Vorderseite f, Rückseite b; b = null → gleiche Grafik gespiegelt richtig lesbar) */
  panel(c: V, yaw: number, w: number, h: number, t: number, f: Rect, b: Rect | null, edge: Rect) {
    const F: V = [Math.sin(yaw), 0, Math.cos(yaw)], R: V = [Math.cos(yaw), 0, -Math.sin(yaw)], U: V = [0, 1, 0];
    const off = (k: number): V => [c[0] + F[0] * k, c[1], c[2] + F[2] * k];
    this.face(off(t / 2), F, R, U, w / 2, h / 2, f);
    this.face(off(-t / 2), [-F[0], 0, -F[2]], [-R[0], 0, -R[2]], U, w / 2, h / 2, b ?? f);
    if (t > 0.005) {
      this.face([c[0], c[1] + h / 2, c[2]], U, R, F, w / 2, t / 2, edge); this.face([c[0], c[1] - h / 2, c[2]], [0, -1, 0], R, F, w / 2, t / 2, edge);
      for (const s of [1, -1]) this.face([c[0] + R[0] * s * w / 2, c[1], c[2] + R[2] * s * w / 2], [R[0] * s, 0, R[2] * s], F, U, t / 2, h / 2, edge);
    }
  }
  box(c: V, w: number, h: number, d: number, yaw: number, r: Rect) { this.panel(c, yaw, w, h, d, r, r, r); }
  /** stehender Zylinder (Mast) */
  cyl(x: number, y0: number, z: number, rad: number, h: number, r: Rect, sides = 6, cap = true, wrap: Rect | null = null) {
    const ring: number[][] = [];
    for (let k = 0; k <= sides; k++) {
      const a = k / sides * Math.PI * 2, n: V = [Math.cos(a), 0, Math.sin(a)], u = wrap ? wrap.u1 - (wrap.u1 - wrap.u0) * k / sides : r.u0;
      ring.push([this.vert([x + n[0] * rad, y0, z + n[2] * rad], n, u, wrap ? wrap.v0 : r.v0), this.vert([x + n[0] * rad, y0 + h, z + n[2] * rad], n, u, wrap ? wrap.v1 : r.v1)]);
    }
    for (let k = 0; k < sides; k++) { const [a, b] = ring[k], [c, d] = ring[k + 1]; this.tri(a, c, d); this.tri(a, d, b); }
    if (cap) { const m = this.vert([x, y0 + h, z], [0, 1, 0], r.u0, r.v0); const e: number[] = []; for (let k = 0; k <= sides; k++) { const a = k / sides * Math.PI * 2; e.push(this.vert([x + Math.cos(a) * rad, y0 + h, z + Math.sin(a) * rad], [0, 1, 0], r.u0, r.v0)); } for (let k = 0; k < sides; k++) this.tri(m, e[k], e[k + 1]); }
  }
  build(name: string, scene: Scene, A: LuxAtlas): Mesh | null {
    if (!this.idx.length) return null;
    const vd = new VertexData(); vd.positions = this.pos; vd.normals = this.nor; vd.uvs = this.uv; vd.indices = this.idx;
    const m = new Mesh(name, scene); vd.applyToMesh(m, false); m.material = A.mat; m.isPickable = false; m.receiveShadows = true;
    return m;
  }
}
const CELL = 128;

// ————————————————————————————— Grafiken im Atlas —————————————————————————————
type C2 = CanvasRenderingContext2D;
const ring = (c: C2, w: number, h: number, txt: string) => { // rundes Gebotsschild (Tempo)
  const R = Math.min(w, h) / 2; c.fillStyle = '#fff'; c.beginPath(); c.arc(w / 2, h / 2, R - 1, 0, 7); c.fill();
  c.strokeStyle = '#c8102e'; c.lineWidth = R * 0.2; c.beginPath(); c.arc(w / 2, h / 2, R * 0.86, 0, 7); c.stroke();
  c.fillStyle = '#111'; fitText(c, txt, w / 2, h / 2 + R * 0.04, R * 1.2, R * 0.95, 700);
};
function signs(A: LuxAtlas) {
  const S = {
    stop: A.draw('stop', 64, 64, (c, w, h) => {
      c.fillStyle = '#fff'; oct(c, w / 2, h / 2, w / 2 - 0.5); c.fill(); c.fillStyle = '#c8102e'; oct(c, w / 2, h / 2, w / 2 - 3.5); c.fill();
      c.fillStyle = '#fff'; fitText(c, 'STOP', w / 2, h / 2 + 1, w * 0.78, h * 0.34, 800);
    }),
    vorfahrt: A.draw('vorfahrt', 64, 58, (c, w, h) => { // Vorfahrt gewähren (B,1)
      c.fillStyle = '#c8102e'; tri(c, 1, 1, w - 1, 1, w / 2, h - 1); c.fill(); c.fillStyle = '#fff'; tri(c, w * 0.17, h * 0.1, w * 0.83, h * 0.1, w / 2, h * 0.76); c.fill();
    }),
    t30: A.draw('t30', 64, 64, (c, w, h) => ring(c, w, h, '30')),
    t50: A.draw('t50', 64, 64, (c, w, h) => ring(c, w, h, '50')),
    zone30: A.draw('zone30', 64, 88, (c, w, h) => { // Zonenschild: weiß, „ZONE“ über dem Tempo-30-Kreis
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#222'; c.lineWidth = 2; c.strokeRect(2, 2, w - 4, h - 4);
      c.fillStyle = '#111'; fitText(c, 'ZONE', w / 2, h * 0.16, w * 0.8, h * 0.17, 800);
      c.save(); c.translate(6, h * 0.3); ring(c, w - 12, w - 12, '30'); c.restore();
    }),
    zebra: A.draw('zebra', 64, 64, (c, w, h) => { // Fußgängerüberweg: blaues Quadrat, weißes Dreieck, Fußgänger
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#0055a5'; c.fillRect(2, 2, w - 4, h - 4);
      c.fillStyle = '#fff'; tri(c, w / 2, h * 0.1, w * 0.9, h * 0.86, w * 0.1, h * 0.86); c.fill();
      c.fillStyle = '#111'; for (let k = 0; k < 4; k++) c.fillRect(w * 0.26 + k * w * 0.13, h * 0.77, w * 0.07, h * 0.05);
      c.beginPath(); c.arc(w * 0.52, h * 0.37, w * 0.05, 0, 7); c.fill(); c.lineWidth = w * 0.045; c.strokeStyle = '#111'; c.lineCap = 'round';
      c.beginPath(); c.moveTo(w * 0.5, h * 0.44); c.lineTo(w * 0.47, h * 0.6); c.lineTo(w * 0.4, h * 0.72); c.moveTo(w * 0.47, h * 0.6); c.lineTo(w * 0.57, h * 0.72);
      c.moveTo(w * 0.5, h * 0.47); c.lineTo(w * 0.42, h * 0.55); c.moveTo(w * 0.5, h * 0.47); c.lineTo(w * 0.59, h * 0.55); c.stroke();
    }),
    park: A.draw('park', 64, 64, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#0055a5'; c.fillRect(2, 2, w - 4, h - 4); c.fillStyle = '#fff'; fitText(c, 'P', w / 2, h / 2 + 2, w * 0.7, h * 0.8, 800); }),
    bus: A.draw('bus', 64, 64, (c, w, h) => { // E,19 Bushaltestelle
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#0055a5'; c.fillRect(2, 2, w - 4, h - 4);
      c.fillStyle = '#fff'; roundRect(c, w * 0.16, h * 0.24, w * 0.68, h * 0.42, w * 0.06); c.fill();
      c.fillStyle = '#0055a5'; for (let k = 0; k < 3; k++) c.fillRect(w * 0.22 + k * w * 0.19, h * 0.3, w * 0.15, h * 0.14);
      c.fillRect(w * 0.7, h * 0.3, w * 0.09, h * 0.27);
      c.fillStyle = '#fff'; for (const x of [0.3, 0.7]) { c.beginPath(); c.arc(w * x, h * 0.68, w * 0.07, 0, 7); c.fill(); }
      fitText(c, 'BUS', w / 2, h * 0.86, w * 0.6, h * 0.17, 800);
    }),
    post: A.draw('post', 64, 80, (c, w, h) => { // gelber Briefkasten: Einwurf, Posthorn, „Bréiwer“
      c.fillStyle = '#f2c500'; c.fillRect(0, 0, w, h); c.fillStyle = '#222'; roundRect(c, w * 0.18, h * 0.1, w * 0.64, h * 0.08, 2); c.fill();
      c.strokeStyle = '#1b1b1b'; c.lineWidth = w * 0.06; c.beginPath(); c.arc(w * 0.46, h * 0.45, w * 0.18, Math.PI * 0.15, Math.PI * 1.85); c.stroke();
      c.beginPath(); c.moveTo(w * 0.62, h * 0.38); c.lineTo(w * 0.84, h * 0.3); c.lineTo(w * 0.84, h * 0.6); c.closePath(); c.fillStyle = '#1b1b1b'; c.fill();
      fitText(c, 'Bréiwer', w / 2, h * 0.78, w * 0.86, h * 0.15, 700); c.font = `600 ${Math.round(h * 0.08)}px ${FONT}`; c.fillText('Lettres · Briefe', w / 2, h * 0.9);
    }),
    charge: A.draw('charge', 48, 96, (c, w, h) => { // Ladesäule
      c.fillStyle = '#eef0ee'; c.fillRect(0, 0, w, h); c.fillStyle = '#1f8a4c'; c.fillRect(0, 0, w, h * 0.22);
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(w * 0.55, h * 0.03); c.lineTo(w * 0.3, h * 0.12); c.lineTo(w * 0.48, h * 0.12); c.lineTo(w * 0.42, h * 0.2); c.lineTo(w * 0.7, h * 0.09); c.lineTo(w * 0.52, h * 0.09); c.closePath(); c.fill();
      c.fillStyle = '#1b2a33'; c.fillRect(w * 0.18, h * 0.3, w * 0.64, h * 0.22); c.fillStyle = '#7fe0a8'; fitText(c, '22 kW', w / 2, h * 0.41, w * 0.56, h * 0.1, 700);
      c.fillStyle = '#333'; for (const x of [0.32, 0.68]) { c.beginPath(); c.arc(w * x, h * 0.66, w * 0.11, 0, 7); c.fill(); }
      c.fillStyle = '#1f8a4c'; fitText(c, 'Lueden', w / 2, h * 0.84, w * 0.86, h * 0.1, 800);
    }),
  };
  return S;
}
function oct(c: C2, x: number, y: number, r: number) { c.beginPath(); for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4; c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } c.closePath(); }
function tri(c: C2, ax: number, ay: number, bx: number, by: number, cx: number, cy: number) { c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.lineTo(cx, cy); c.closePath(); }
/** Straßennamensschild: dunkelblau, weißer Rand, weiße Schrift */
const streetPlate = (A: LuxAtlas, name: string) => A.draw('st:' + name, 192, 40, (c, w, h) => {
  c.fillStyle = '#f4f4f0'; c.fillRect(0, 0, w, h); c.fillStyle = '#183a7a'; roundRect(c, 2, 2, w - 4, h - 4, 3); c.fill();
  c.strokeStyle = '#f4f4f0'; c.lineWidth = 1.2; roundRect(c, 4.5, 4.5, w - 9, h - 9, 2); c.stroke();
  c.fillStyle = '#fff'; fitText(c, name, w / 2, h / 2 + 1, w - 18, h * 0.5, 700);
});
/** Haltestellen-Namensschild: Name groß, Gemeinde klein */
const stopPlate = (A: LuxAtlas, s: LuxStop) => A.draw('hs:' + s.n + '|' + s.t, 192, 52, (c, w, h) => {
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#20313f'; c.fillRect(2, 2, w - 4, h - 4);
  c.fillStyle = '#ffd400'; c.fillRect(2, 2, 8, h - 4);
  c.fillStyle = '#fff'; fitText(c, s.n, w / 2 + 4, h * 0.4, w - 26, h * 0.4, 700);
  c.fillStyle = '#b9c6d2'; fitText(c, s.t || 'Belval', w / 2 + 4, h * 0.78, w - 26, h * 0.22, 600);
});

/** Plakate: erfundene, humorvolle Luxemburger Werbung (keine echten Marken) */
interface Poster { bg: string; fg: string; ac: string; t: string[]; s: string; }
const POSTERS: Poster[] = [
  { bg: '#16161d', fg: '#fff', ac: '#ffcf3a', t: ['ROCKHAL', 'D\'Héichiewen-', 'Rocker', 'live!'], s: 'Haut den Owend · Dieren 19 Auer' },
  { bg: '#f3d36b', fg: '#3a2410', ac: '#b5401c', t: ['GROMPERE-', 'KICHELCHER', 'frësch aus', 'der Fritür'], s: 'All Freideg op der Plaza' },
  { bg: '#1d4f91', fg: '#fff', ac: '#ffd400', t: ['SCHUEBER-', 'FOUER', 'zanter 1340'], s: 'Lëtzebuerg · Glacis · Enn August' },
  { bg: '#e9e1cf', fg: '#2b3a1f', ac: '#6c8a2a', t: ['BOUNE-', 'SCHLUPP', 'Owend'], s: 'Wanterzäit ass Zoppzäit!' },
  { bg: '#ffffff', fg: '#1b1b1b', ac: '#c8102e', t: ['WUNNENG', 'ze verlounen', '9 m²', '2.400 €'], s: 'Vue op de Kran inklusiv' },
  { bg: '#0e7c66', fg: '#fff', ac: '#ffe07a', t: ['DEN TRAM', 'kënnt op Belval!', '(Geschwënn.)', '(Bal.)'], s: 'Wäit Planung · kuerz Rees' },
  { bg: '#2a1240', fg: '#fff', ac: '#43e0ff', t: ['RADIO', 'BELVAL', '100,komma', 'BLËTZ'], s: 'De Sender mat Spannung' },
  { bg: '#fff3c4', fg: '#3b2a12', ac: '#d18b00', t: ['KACHKÉIS', 'FESTIVAL', 'ze schmieren,', 'net ze schneiden'], s: 'Massenoire · Samschdes' },
  { bg: '#c8102e', fg: '#fff', ac: '#fff', t: ['A4 voll?', 'Huel', 'den Zuch!'], s: 'Gare Belval-Université · all 15 Minutten' },
];
function poster(A: LuxAtlas, i: number): Rect {
  const P = POSTERS[i % POSTERS.length];
  return A.draw('poster' + (i % POSTERS.length), 120, 168, (c, w, h) => {
    c.fillStyle = P.bg; c.fillRect(0, 0, w, h); c.fillStyle = P.ac; c.fillRect(0, 0, w, h * 0.04); c.fillRect(0, h * 0.96, w, h * 0.04);
    // Blitz-Motiv als Erkennungszeichen
    c.globalAlpha = 0.18; c.fillStyle = P.ac; c.beginPath(); c.moveTo(w * 0.62, h * 0.06); c.lineTo(w * 0.22, h * 0.55); c.lineTo(w * 0.5, h * 0.55); c.lineTo(w * 0.36, h * 0.94); c.lineTo(w * 0.82, h * 0.42); c.lineTo(w * 0.54, h * 0.42); c.closePath(); c.fill(); c.globalAlpha = 1;
    const n = P.t.length;
    P.t.forEach((t, k) => { c.fillStyle = k === 0 ? P.ac : P.fg; fitText(c, t, w / 2, h * (0.16 + k * (0.58 / Math.max(1, n - 1))), w * 0.88, h * (k === 0 ? 0.13 : 0.11), 800); });
    c.fillStyle = P.fg; fitText(c, P.s, w / 2, h * 0.89, w * 0.9, h * 0.06, 600);
  });
}
/** Fahnen: Luxemburg (rot-weiß-hellblau), Roude Léiw (Löwenfahne), Europa */
function flagRects(A: LuxAtlas) {
  return [
    A.draw('fahne_lu', 96, 60, (c, w, h) => { c.fillStyle = '#ed2939'; c.fillRect(0, 0, w, h / 3 + 1); c.fillStyle = '#fff'; c.fillRect(0, h / 3, w, h / 3 + 1); c.fillStyle = '#00a1de'; c.fillRect(0, 2 * h / 3, w, h / 3); }),
    A.draw('fahne_leiw', 96, 60, (c, w, h) => {
      for (let k = 0; k < 10; k++) { c.fillStyle = k % 2 ? '#fff' : '#3d8fd0'; c.fillRect(0, k * h / 10, w, h / 10 + 1); }
      lion(c, w * 0.5, h * 0.52, h * 0.88);
    }),
    A.draw('fahne_eu', 96, 60, (c, w, h) => {
      c.fillStyle = '#003399'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffcc00';
      for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; star(c, w / 2 + Math.cos(a) * h * 0.33, h / 2 + Math.sin(a) * h * 0.33, h * 0.055); }
    }),
  ];
}
function star(c: C2, x: number, y: number, r: number) { c.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, q = k % 2 ? r * 0.42 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); c.fill(); }
/** steigender roter Löwe mit Krone (vereinfacht) */
function lion(c: C2, x: number, y: number, s: number) {
  c.save(); c.translate(x, y); c.scale(s / 100, s / 100); c.fillStyle = '#d0202e'; c.strokeStyle = '#d0202e'; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.ellipse(0, 6, 15, 24, -0.35, 0, 7); c.fill(); // Körper
  c.beginPath(); c.arc(10, -24, 12, 0, 7); c.fill(); // Kopf mit Mähne
  c.beginPath(); c.moveTo(18, -26); c.lineTo(30, -22); c.lineTo(20, -16); c.fill(); // Schnauze
  c.lineWidth = 7; c.beginPath(); c.moveTo(12, -6); c.lineTo(30, -14); c.lineTo(36, -24); c.moveTo(12, 2); c.lineTo(32, 0); c.lineTo(38, -8); // Vorderpranken
  c.moveTo(-4, 26); c.lineTo(10, 40); c.lineTo(20, 40); c.moveTo(-12, 22); c.lineTo(-14, 42); c.lineTo(-4, 46); c.stroke(); // Hinterbeine
  c.lineWidth = 4.5; c.beginPath(); c.moveTo(-12, 18); c.bezierCurveTo(-40, 20, -40, -20, -22, -30); c.bezierCurveTo(-18, -34, -30, -42, -26, -46); c.stroke(); // Schwanz
  c.fillStyle = '#f2c500'; c.beginPath(); c.moveTo(0, -36); c.lineTo(2, -46); c.lineTo(7, -40); c.lineTo(11, -48); c.lineTo(15, -40); c.lineTo(20, -46); c.lineTo(20, -35); c.closePath(); c.fill(); // Krone
  c.restore();
}

// ————————————————————————————— Hilfen: Straßen, Gebäude —————————————————————————————
interface Near { d: number; x: number; z: number; dx: number; dz: number; hw: number; off: number; road: number; seg: number; }
function roadIndex(w: WorldData) {
  const G = 32, grid = new Map<string, Array<[number, number]>>();
  w.roads.forEach((r, ri) => { if (r.tu) return; for (let i = 0; i + 5 < r.p.length; i += 3) {
    const x0 = Math.min(r.p[i], r.p[i + 3]), x1 = Math.max(r.p[i], r.p[i + 3]), z0 = Math.min(r.p[i + 1], r.p[i + 4]), z1 = Math.max(r.p[i + 1], r.p[i + 4]);
    for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gz = Math.floor(z0 / G); gz <= Math.floor(z1 / G); gz++) { const k = gx + ',' + gz; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push([ri, i]); }
  } });
  /** nächster Straßenabschnitt (bis 64 m), optional gefiltert */
  return (x: number, z: number, ok: (ri: number) => boolean = () => true): Near | null => {
    let best: Near | null = null; const gx = Math.floor(x / G), gz = Math.floor(z / G);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const [ri, i] of grid.get((gx + a) + ',' + (gz + b)) ?? []) {
      if (!ok(ri)) continue; const r = w.roads[ri], ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 3], bz = r.p[i + 4], L2 = (bx - ax) ** 2 + (bz - az) ** 2; if (L2 < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2)), px = ax + (bx - ax) * t, pz = az + (bz - az) * t, d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) { const L = Math.sqrt(L2); best = { d, x: px, z: pz, dx: (bx - ax) / L, dz: (bz - az) / L, hw: Math.max(2.2, r.hw), off: (r.p[i + 2] || 0) * (1 - t) + (r.p[i + 5] || 0) * t, road: ri, seg: i }; }
    }
    return best;
  };
}
function buildingIndex(w: WorldData) {
  const G = 48, grid = new Map<string, Flat[]>();
  for (const b of w.B) { const f = b[3]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]); }
    for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gz = Math.floor(z0 / G); gz <= Math.floor(z1 / G); gz++) { const k = gx + ',' + gz; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(f); } }
  /** liegt (x, z) in einem Gebäude (mit Rand m)? */
  return (x: number, z: number, m = 0.8) => { for (const f of grid.get(Math.floor(x / G) + ',' + Math.floor(z / G)) ?? []) { if (pip(x, z, f)) return true; if (m > 0 && (pip(x + m, z, f) || pip(x - m, z, f) || pip(x, z + m, f) || pip(x, z - m, f))) return true; } return false; };
}

/** Wahrzeichen mit Fahnen (öffentliche Gebäude; Name = Eintrag in world.P) */
const FLAG_AT = ['Rockhal', 'Maison du Savoir', 'Belval-Université Station', 'Hauts Fourneaux Belval', 'Massenoire', 'Luxembourg Learning Centre', 'Archives nationales de Luxembourg', 'Maison du Nombre'];
const REF = /^(N|CR|A|B|E)\s?\d/;
/** Blockschrift „BUS“: Rechtecke [Spalte0, Zeile0, Spalte1, Zeile1] in einem 3×5-Raster (Zeile 0 = oben) */
const BUS: Array<Array<[number, number, number, number]>> = [
  [[0, 0, 1, 5], [1, 0, 2.6, 1], [1, 2, 2.6, 3], [1, 4, 2.6, 5], [2.4, 0.6, 3, 2.2], [2.4, 2.8, 3, 4.4]],
  [[0, 0, 1, 5], [2, 0, 3, 5], [1, 4, 2, 5]],
  [[0, 0, 3, 1], [0, 1, 1, 2.5], [0, 2, 3, 3], [2, 2.5, 3, 4], [0, 4, 3, 5]],
];

// ————————————————————————————— Aufbau —————————————————————————————
export async function buildLuxembourg(w: WorldData, scene: Scene, height: H, lite: boolean): Promise<LuxWorld> {
  const A = luxAtlas(scene, lite);
  let data: LuxData = { stops: [], post: [], charge: [], flags: [] };
  try { data = await (await fetch('./data/lux.json')).json(); } catch (e) { console.warn('lux.json', e); }
  const near = roadIndex(w), inBld = buildingIndex(w);
  const cells = new Map<string, Geo>(), geo = (x: number, z: number) => { const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL); let g = cells.get(k); if (!g) cells.set(k, g = new Geo()); return g; };
  const count: Record<string, number> = { strassenschilder: 0, verkehrszeichen: 0, haltestellen: 0, haeuschen: 0, fahnen: 0, briefkaesten: 0, muelleimer: 0, fahrradbuegel: 0, ladesaeulen: 0, litfass: 0, plakatwaende: 0 };
  const sw = { mast: A.swatch('#8a8f94'), dunkel: A.swatch('#3a3f44'), weiss: A.swatch('#f0f0ec'), rueck: A.swatch('#9a9ea2'), gelb: A.swatch('#f2c500'), gruen: A.swatch('#2f4a3a'),
    glas: A.swatch('#6f8794'), dach: A.swatch('#4a5259'), holz: A.swatch('#8b6a48'), stahl: A.swatch('#a7adb2'), kappe: A.swatch('#1f3b2c'), markierung: A.swatch('#e9e9e4') };
  const S = signs(A);
  const solids: Mesh[] = [];
  const solid = (x: number, y: number, z: number, wd: number, h: number, d: number, yaw: number) => { const b = MeshBuilder.CreateBox('lux_kasten', { width: wd, height: h, depth: d }, scene); b.position.set(x, y + h / 2, z); b.rotation.y = yaw; b.isVisible = false; solids.push(b); };
  const taken: Array<[number, number, number]> = []; // belegte Stellen (x, z, Radius)
  const where: Array<[string, number, number]> = [];
  const free = (x: number, z: number, r: number) => !taken.some(t => Math.hypot(t[0] - x, t[1] - z) < t[2] + r) && !inBld(x, z, 0.6);
  const take = (x: number, z: number, r: number) => taken.push([x, z, r]);
  /** Schild am Mast: Fuß (x, z), Blickrichtung yaw, Tafel w×h auf Höhe y */
  const signPost = (x: number, z: number, yaw: number, r: Rect, wd: number, hg: number, top = 2.6, plate2?: Rect) => {
    const g = geo(x, z), y = height(x, z);
    g.cyl(x, y, z, 0.035, top + hg / 2, sw.mast, 6);
    const f: V = [Math.sin(yaw), 0, Math.cos(yaw)];
    g.panel([x + f[0] * 0.05, y + top, z + f[2] * 0.05], yaw, wd, hg, 0.02, r, sw.rueck, sw.mast);
    if (plate2) g.panel([x + f[0] * 0.05, y + top - hg / 2 - 0.2, z + f[2] * 0.05], yaw, 0.55, 0.28, 0.02, plate2, sw.rueck, sw.mast);
    take(x, z, 0.6); count.verkehrszeichen++; where.push([r === S.stop ? 'stop' : r === S.zone30 ? 'zone30' : r === S.zebra ? 'zebra' : r === S.park ? 'park' : 'zeichen', x, z]);
  };
  const maxSigns = lite ? 70 : 140;

  // —— 1) Straßennamensschilder an Kreuzungen ——
  try {
    const ends: Array<{ x: number; z: number; nm: string; dx: number; dz: number; hw: number }> = [];
    for (const r of w.roads) {
      if (r.tu || r.br || !r.nm || REF.test(r.nm) || r.t === 's') continue; const n = r.p.length / 3; if (n < 2) continue;
      const L = (i: number, j: number) => { const dx = r.p[j * 3] - r.p[i * 3], dz = r.p[j * 3 + 1] - r.p[i * 3 + 1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
      const a = L(0, 1), b = L(n - 1, n - 2);
      ends.push({ x: r.p[0], z: r.p[1], nm: r.nm, dx: a[0], dz: a[1], hw: Math.max(2.2, r.hw) }, { x: r.p[n * 3 - 3], z: r.p[n * 3 - 2], nm: r.nm, dx: b[0], dz: b[1], hw: Math.max(2.2, r.hw) });
    }
    const used = new Set<number>(), junctions: Array<{ x: number; z: number; arms: typeof ends }> = [];
    ends.forEach((e, i) => { if (used.has(i)) return; const arms = ends.filter((f, j) => !used.has(j) && Math.hypot(f.x - e.x, f.z - e.z) < 5); ends.forEach((f, j) => { if (Math.hypot(f.x - e.x, f.z - e.z) < 5) used.add(j); });
      if (new Set(arms.map(a => a.nm)).size >= 2) junctions.push({ x: e.x, z: e.z, arms }); });
    // Mitte von Belval zuerst (Bahnhof bis Uni)
    junctions.sort((a, b) => Math.hypot(a.x - 60, a.z + 220) - Math.hypot(b.x - 60, b.z + 220));
    const placed: Array<[number, number]> = [];
    for (const J of junctions) {
      if (count.strassenschilder >= (lite ? 40 : 80)) break;
      if (placed.some(p => Math.hypot(p[0] - J.x, p[1] - J.z) < 30)) continue;
      const names = [...new Map(J.arms.map(a => [a.nm, a])).values()].slice(0, 2);
      // Ecke zwischen den zwei Straßen: Winkelhalbierende, sonst die Gegenrichtungen probieren
      const hw = Math.max(...J.arms.map(a => a.hw));
      let spot: [number, number] | null = null;
      for (const [s1, s2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        let bx = names[0].dx * s1 + names[1].dx * s2, bz = names[0].dz * s1 + names[1].dz * s2; const l = Math.hypot(bx, bz); if (l < 0.3) continue; bx /= l; bz /= l;
        const x = J.x + bx * (hw + 2.4), z = J.z + bz * (hw + 2.4), nr = near(x, z);
        if (nr && nr.d < nr.hw + 0.8) continue; if (!free(x, z, 0.5)) continue; spot = [x, z]; break;
      }
      if (!spot) continue;
      const [x, z] = spot, g = geo(x, z), y = height(x, z);
      g.cyl(x, y, z, 0.04, 3.25, sw.mast, 6);
      names.forEach((a, k) => {
        const yaw = Math.atan2(-a.dz, a.dx); // Tafel parallel zur Straße (Normale quer dazu), beidseitig lesbar
        const R = streetPlate(A, a.nm);
        g.panel([x + a.dx * 0.62, y + 2.95 - k * 0.42, z + a.dz * 0.62], yaw, 1.15, 0.24, 0.025, R, null, sw.weiss); // Mast am Tafelende
      });
      placed.push([x, z]); take(x, z, 0.6); count.strassenschilder++; where.push(['strasse', x, z]);
    }
  } catch (e) { console.warn('Straßenschilder', e); }

  // —— 2) Verkehrszeichen ——
  try {
    /** Richtung, aus der der Verkehr auf den Punkt zufährt (zur nächsten Kreuzung hin) */
    const approach = (x: number, z: number) => {
      const n = near(x, z); if (!n || n.d > 10) return null;
      const r = w.roads[n.road], m = r.p.length; const ds = Math.hypot(r.p[0] - x, r.p[1] - z), de = Math.hypot(r.p[m - 3] - x, r.p[m - 2] - z);
      const s = de < ds ? 1 : -1; return { n, dx: n.dx * s, dz: n.dz * s };
    };
    const atRight = (x: number, z: number, dx: number, dz: number, hw: number, back = 0) => [x + (-dz) * (hw + 0.9) - dx * back, z + dx * (hw + 0.9) - dz * back] as [number, number];
    for (const [pts, R, wd, hg] of [[w.osm.pts.stop || [], S.stop, 0.7, 0.7], [w.osm.pts.give_way || [], S.vorfahrt, 0.8, 0.72]] as Array<[number[][], Rect, number, number]>) {
      for (const [px, pz] of pts) { const a = approach(px, pz); if (!a) continue; const [x, z] = atRight(a.n.x, a.n.z, a.dx, a.dz, a.n.hw); if (!free(x, z, 0.3)) continue; signPost(x, z, Math.atan2(-a.dx, -a.dz), R, wd, hg, 2.3); }
    }
    // Zone 30 / 50 an den Einfahrten (schnellere Straße → langsamere)
    const roadEnds = w.roads.map(r => [[r.p[0], r.p[1]], [r.p[r.p.length - 3], r.p[r.p.length - 2]]]);
    let speed = 0;
    w.roads.forEach((r, ri) => {
      if (speed >= (lite ? 24 : 48) || r.tu || r.br || r.t === 's' || (r.vmax !== 30 && r.vmax !== 50)) return;
      const n = r.p.length / 3; if (n < 3) return; let len = 0; for (let i = 3; i < r.p.length; i += 3) len += Math.hypot(r.p[i] - r.p[i - 3], r.p[i + 1] - r.p[i - 2]); if (len < 50) return;
      for (const end of [0, 1]) {
        const [ex, ez] = roadEnds[ri][end];
        const faster = w.roads.some((q, qi) => qi !== ri && !q.tu && (q.vmax || 50) > r.vmax && roadEnds[qi].some(([qx, qz]) => Math.hypot(qx - ex, qz - ez) < 4));
        if (!faster) continue;
        // 8 m in die Straße hinein, rechts der Einfahrt
        const i0 = end ? n - 1 : 0, i1 = end ? n - 2 : 1, dx0 = r.p[i1 * 3] - r.p[i0 * 3], dz0 = r.p[i1 * 3 + 1] - r.p[i0 * 3 + 1], l = Math.hypot(dx0, dz0) || 1, dx = dx0 / l, dz = dz0 / l;
        const cx = ex + dx * 8, cz = ez + dz * 8, [x, z] = atRight(cx, cz, dx, dz, Math.max(2.2, r.hw));
        if (taken.some(t => Math.hypot(t[0] - x, t[1] - z) < 25) || !free(x, z, 0.3)) continue;
        if (r.vmax === 30) signPost(x, z, Math.atan2(-dx, -dz), S.zone30, 0.6, 0.82, 2.2); else signPost(x, z, Math.atan2(-dx, -dz), S.t50, 0.65, 0.65, 2.3);
        speed++;
      }
    });
    // Fußgängerüberwege an Hauptstraßen
    let zebra = 0;
    for (const [px, pz] of w.osm.pts.crossing || []) {
      if (zebra >= (lite ? 14 : 30) || count.verkehrszeichen >= maxSigns) break;
      const n = near(px, pz, ri => w.roads[ri].t === 'n' || w.roads[ri].t === 'v'); if (!n || n.d > 3 || n.hw < 3) continue;
      const [x, z] = atRight(px, pz, n.dx, n.dz, n.hw, 1.5); if (!free(x, z, 1)) continue;
      signPost(x, z, Math.atan2(-n.dx, -n.dz), S.zebra, 0.6, 0.6, 2.3); zebra++;
    }
    // Parken: an Parkhaus-/Parkplatzeinfahrten
    for (const [px, pz] of w.osm.pts.parking_entrance || []) {
      const n = near(px, pz); if (!n || n.d > 25) continue; const sx = Math.sign((px - n.x) * -n.dz + (pz - n.z) * n.dx) || 1;
      const x = n.x + -n.dz * sx * (n.hw + 1), z = n.z + n.dx * sx * (n.hw + 1); if (!free(x, z, 0.4)) continue;
      signPost(x, z, Math.atan2(n.dx, n.dz), S.park, 0.6, 0.6, 2.4);
    }
  } catch (e) { console.warn('Verkehrszeichen', e); }

  // —— 3) Bushaltestellen ——
  const stopsOut: Array<LuxStop & { y: number }> = [];
  try {
    let pi = 0;
    for (const s of data.stops) {
      const n = near(s.x, s.z, ri => w.roads[ri].t !== 's' || w.roads[ri].hw >= 3); if (!n || n.d > 30) continue;
      const side = Math.sign((s.x - n.x) * -n.dz + (s.z - n.z) * n.dx) || 1, nx = -n.dz * side, nz = n.dx * side; // zur Haltestelle hin
      const dx = nz, dz = -nx; // Fahrtrichtung des Busses auf dieser Seite (Rechtsverkehr)
      const x = n.x + nx * (n.hw + 0.7), z = n.z + nz * (n.hw + 0.7), y = height(x, z), g = geo(x, z);
      // Mast mit E,19 und Namensschild, Mülleimer am Mast
      g.cyl(x, y, z, 0.045, 3.0, sw.mast, 6);
      g.panel([x, y + 2.72, z], Math.atan2(-dx, -dz), 0.5, 0.5, 0.02, S.bus, S.bus, sw.mast);
      g.panel([x, y + 2.2, z], Math.atan2(-dx, -dz) + 0, 0.9, 0.25, 0.02, stopPlate(A, s), null, sw.weiss);
      g.cyl(x + nx * 0.22, y + 0.55, z + nz * 0.22, 0.17, 0.45, sw.dunkel, 8, true);
      take(x, z, 1); stopsOut.push({ ...s, x, z, y }); count.haltestellen++; where.push([s.sh ? 'haltestelle_haeuschen' : 'haltestelle', x, z]);
      // Wartehäuschen: Glasrückwand, Dach, Bank, Werbetafel an der Seite
      if (s.sh) {
        const cx = x + nx * 1.7 + dx * 3.2, cz = z + nz * 1.7 + dz * 3.2, cy = height(cx, cz), yaw = Math.atan2(-nx, -nz); // Öffnung zur Straße
        if (!inBld(cx, cz, 0.3)) {
          const Lh = 2.1, D = 0.7;
          g.panel([cx + nx * D, cy + 1.25, cz + nz * D], yaw, Lh * 2, 2.1, 0.03, sw.glas, sw.glas, sw.mast);
          g.panel([cx + 0.02 * nx, cy + 2.42, cz + 0.02 * nz], yaw, Lh * 2 + 0.3, 0.08, 1.7, sw.dach, sw.dach, sw.dach);
          for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) g.box([cx + dx * s1 * Lh + nx * s2 * 0.75, cy + 1.2, cz + dz * s1 * Lh + nz * s2 * 0.75], 0.06, 2.4, 0.06, yaw, sw.mast);
          g.box([cx + nx * 0.45, cy + 0.46, cz + nz * 0.45], 2.2, 0.06, 0.4, yaw, sw.holz);
          const ay = Math.atan2(dx, dz); // Werbetafel an der Stirnseite, Blick entgegen der Fahrtrichtung
          g.panel([cx - dx * Lh, cy + 1.25, cz - dz * Lh], ay + Math.PI, 1.2, 1.68, 0.12, poster(A, pi++), poster(A, pi++), sw.mast);
          solid(cx + nx * D, cy, cz + nz * D, Lh * 2, 2.2, 0.12, yaw);
          take(cx, cz, 2.6); count.haeuschen++;
        }
      }
      // Markierung (Art. 110): weiße Zickzacklinie am Fahrbahnrand, 12 m vor und hinter dem Halt, „BUS“ auf der Fahrbahn
      const rd = w.roads[n.road];
      if (rd.t !== 'ra' && n.hw >= 2.5) {
        const zy = (xx: number, zz: number) => height(xx, zz) + n.off + 0.085, lat = n.hw - 0.35, amp = 0.55, step = 1.5;
        for (let s0 = -12; s0 < 12; s0 += step) {
          const a = s0, b = s0 + step, oa = (Math.round((s0 + 12) / step) % 2) ? amp : 0, ob = amp - oa;
          const ax = n.x + nx * (lat - oa) + dx * a, az = n.z + nz * (lat - oa) + dz * a, bx = n.x + nx * (lat - ob) + dx * b, bz = n.z + nz * (lat - ob) + dz * b;
          const ll = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / ll, uz = (bz - az) / ll;
          g.face([(ax + bx) / 2, zy((ax + bx) / 2, (az + bz) / 2), (az + bz) / 2], [0, 1, 0], [ux, 0, uz], [-uz, 0, ux], ll / 2 + 0.05, 0.06, sw.markierung);
        }
        // „BUS“ als Blockbuchstaben aus Markierungsstreifen (keine Textur-Fläche: Asphalt bleibt sichtbar), längs gestreckt
        const cw = Math.min(0.3, Math.max(0.18, (n.hw - 1.3) / 12)), cm = Math.max(0.2 + cw * 6, n.hw - 1.05 - cw * 6); // zwischen Fahrbahnmitte und Zickzack
        const bx0 = n.x + nx * cm, bz0 = n.z + nz * cm, ch = 0.75; // Zellbreite quer, Zellhöhe längs
        BUS.forEach((letter, li) => letter.forEach(([c0, r0, c1, r1]) => {
          // Spalte c → quer (nach rechts = zum Bordstein n), Zeile r → längs (oben = in Fahrtrichtung d); Buchstaben nebeneinander quer
          const u = (li - 1) * cw * 4 + ((c0 + c1) / 2 - 1.5) * cw, v = (2.5 - (r0 + r1) / 2) * ch;
          const x = bx0 + nx * u + dx * v, z = bz0 + nz * u + dz * v;
          g.face([x, zy(x, z), z], [0, 1, 0], [nx, 0, nz], [dx, 0, dz], (c1 - c0) * cw / 2, (r1 - r0) * ch / 2, sw.markierung);
        }));
      }
    }
  } catch (e) { console.warn('Haltestellen', e); }

  // —— 4) Fahnen an öffentlichen Gebäuden ——
  const flagSpots: Array<{ x: number; y: number; z: number; yaw: number; r: Rect }> = [];
  try {
    const FR = flagRects(A);
    for (const name of FLAG_AT) {
      const P = w.P.find(p => p[0] === name); if (!P) continue;
      const n = near(P[2], P[3], ri => w.roads[ri].t !== 's'); if (!n || n.d > 160) continue;
      // vom Gebäude zur Straße gehen, bis außerhalb des Gebäudes (+ Abstand) und vor dem Gehweg
      let ux = n.x - P[2], uz = n.z - P[3]; const L = Math.hypot(ux, uz) || 1; ux /= L; uz /= L;
      let t = 0; while (t < L && inBld(P[2] + ux * t, P[3] + uz * t, 0)) t += 1;
      t = Math.min(t + 4, Math.max(0, L - n.hw - 3));
      const bx = P[2] + ux * t, bz = P[3] + uz * t, px = -uz, pz = ux, g = geo(bx, bz);
      for (let k = 0; k < 3; k++) {
        const x = bx + px * (k - 1) * 2.6, z = bz + pz * (k - 1) * 2.6; if (inBld(x, z, 0.3)) continue; const y = height(x, z);
        g.cyl(x, y, z, 0.06, 8.2, sw.weiss, 6, true); g.cyl(x, y + 8.2, z, 0.1, 0.12, sw.stahl, 6, true);
        flagSpots.push({ x, y: y + 7.9, z, yaw: Math.atan2(px, pz), r: FR[k] }); take(x, z, 0.5); count.fahnen++; where.push(['fahne', x, z]);
      }
    }
  } catch (e) { console.warn('Fahnen', e); }

  // —— 5) Briefkästen, Mülleimer, Fahrradbügel, Ladesäulen ——
  try {
    const facing = (x: number, z: number) => { const n = near(x, z); return n ? Math.atan2(n.x - x, n.z - z) : 0; };
    for (const [x, z] of data.post) { const y = height(x, z), g = geo(x, z), yaw = facing(x, z); g.box([x, y + 0.5, z], 0.08, 1.0, 0.08, yaw, sw.mast); g.panel([x, y + 1.15, z], yaw, 0.42, 0.55, 0.32, S.post, sw.gelb, sw.gelb); take(x, z, 0.5); count.briefkaesten++; }
    for (const [x, z] of w.osm.pts.waste_basket || []) { if (!free(x, z, 0.2)) continue; const y = height(x, z), g = geo(x, z); g.cyl(x, y, z, 0.04, 0.7, sw.mast, 6, false); g.cyl(x, y + 0.45, z, 0.2, 0.5, sw.gruen, 10, true); g.cyl(x, y + 0.93, z, 0.21, 0.04, sw.dunkel, 10, true); take(x, z, 0.4); count.muelleimer++; }
    for (const [px, pz] of (w.osm.pts.bicycle_parking || []).slice(0, lite ? 20 : 40)) {
      const n = near(px, pz), yaw = n ? Math.atan2(n.dx, n.dz) : 0, ax = Math.cos(yaw), az = -Math.sin(yaw);
      for (let k = -1; k <= 1; k++) { const x = px + Math.sin(yaw) * k * 0.9, z = pz + Math.cos(yaw) * k * 0.9; if (inBld(x, z, 0.2)) continue; const y = height(x, z), g = geo(x, z);
        for (const s of [-1, 1]) g.box([x + ax * s * 0.35, y + 0.42, z + az * s * 0.35], 0.05, 0.84, 0.05, yaw, sw.stahl);
        g.box([x, y + 0.84, z], 0.75, 0.05, 0.05, yaw, sw.stahl); count.fahrradbuegel++; }
      take(px, pz, 1.5);
    }
    for (const [x, z] of data.charge) { const y = height(x, z), g = geo(x, z), yaw = facing(x, z); g.panel([x, y + 0.8, z], yaw, 0.38, 1.6, 0.26, S.charge, S.charge, sw.weiss); take(x, z, 0.6); count.ladesaeulen++; solid(x, y, z, 0.4, 1.6, 0.3, yaw); }
  } catch (e) { console.warn('Stadtmöbel', e); }

  // —— 6) Litfaßsäulen auf Plätzen, Plakatwände an Hauptstraßen ——
  try {
    let pi = 3, nL = 0;
    const spots: Array<[number, number]> = [];
    for (const f of w.osm.areas.plaza || []) { let x = 0, z = 0; const k = f.length / 2; for (let i = 0; i < f.length; i += 2) { x += f[i]; z += f[i + 1]; } spots.push([x / k, z / k]); }
    spots.push([60, -60], [-20, 25], [-5, -200], [160, -260], [200, -470]); // Rockhal-Vorplatz, Bahnhof, Plaza-Süd, Hochofen-Terrasse, Uni
    for (const [sx, sz] of spots) {
      if (nL >= (lite ? 8 : 14)) break;
      let ok: [number, number] | null = null; for (let k = 0; k < 8 && !ok; k++) { const a = k * 0.8, x = sx + Math.cos(a) * k * 2.5, z = sz + Math.sin(a) * k * 2.5; const n = near(x, z); if ((!n || n.d > n.hw + 2) && free(x, z, 1.5)) ok = [x, z]; }
      if (!ok) continue; const [x, z] = ok, y = height(x, z), g = geo(x, z);
      g.cyl(x, y, z, 0.62, 0.25, sw.kappe, 12, false);
      // zwei Plakate rund um die Säule
      const P1 = poster(A, pi++), P2 = poster(A, pi++);
      for (const [k0, P] of [[0, P1], [6, P2]] as Array<[number, Rect]>) {
        for (let k = 0; k < 6; k++) {
          const a0 = (k0 + k) / 12 * Math.PI * 2, a1 = (k0 + k + 1) / 12 * Math.PI * 2, R = 0.6, uA = P.u0 + (P.u1 - P.u0) * (1 - k / 6), uB = P.u0 + (P.u1 - P.u0) * (1 - (k + 1) / 6);
          const pa: V = [x + Math.cos(a0) * R, 0, z + Math.sin(a0) * R], pb: V = [x + Math.cos(a1) * R, 0, z + Math.sin(a1) * R], na: V = [Math.cos(a0), 0, Math.sin(a0)], nb: V = [Math.cos(a1), 0, Math.sin(a1)];
          const i0 = g.vert([pa[0], y + 0.25, pa[2]], na, uA, P.v0), i1 = g.vert([pb[0], y + 0.25, pb[2]], nb, uB, P.v0), i2 = g.vert([pb[0], y + 2.6, pb[2]], nb, uB, P.v1), i3 = g.vert([pa[0], y + 2.6, pa[2]], na, uA, P.v1);
          g.tri(i0, i1, i2); g.tri(i0, i2, i3);
        }
      }
      g.cyl(x, y + 2.6, z, 0.66, 0.12, sw.kappe, 12, true); g.cyl(x, y + 2.72, z, 0.5, 0.18, sw.kappe, 12, true);
      solid(x, y, z, 1.1, 2.9, 1.1, 0); take(x, z, 1.5); nL++; count.litfass++; where.push(['litfass', x, z]);
    }
    // Plakatwände (2 Plakate nebeneinander) an Hauptstraßen
    let nB = 0;
    w.roads.forEach(r => {
      if (nB >= (lite ? 4 : 8) || r.t !== 'n' || r.tu || r.br) return; const m = r.p.length / 3; if (m < 6) return;
      const i = Math.floor(m / 2) * 3, dx0 = r.p[i + 3] - r.p[i], dz0 = r.p[i + 4] - r.p[i + 1], l = Math.hypot(dx0, dz0) || 1, dx = dx0 / l, dz = dz0 / l;
      const x = r.p[i] + -dz * (r.hw + 5), z = r.p[i + 1] + dx * (r.hw + 5);
      if (Math.hypot(x - 60, z + 220) > 650 || !free(x, z, 3) || taken.some(t => Math.hypot(t[0] - x, t[1] - z) < 120 && t[2] === 3.01)) return;
      const n2 = near(x, z); if (n2 && n2.d < n2.hw + 2) return;
      const y = height(x, z), g = geo(x, z), yaw = Math.atan2(dz, -dx); // Blick zur Straße
      for (const s of [-1.2, 1.2]) g.box([x + Math.cos(yaw) * s, y + 1.1, z - Math.sin(yaw) * s], 0.1, 2.2, 0.1, yaw, sw.dunkel);
      g.panel([x, y + 2.9, z], yaw, 3.6, 1.6, 0.12, sw.dunkel, sw.rueck, sw.dunkel);
      const f: V = [Math.sin(yaw), 0, Math.cos(yaw)], rr: V = [Math.cos(yaw), 0, -Math.sin(yaw)];
      for (const s of [-0.85, 0.85]) g.face([x + f[0] * 0.065 + rr[0] * s, y + 2.9, z + f[2] * 0.065 + rr[2] * s], f, rr, [0, 1, 0], 0.78, 0.74, poster(A, pi++));
      taken.push([x, z, 3.01]); nB++; count.plakatwaende++; where.push(['plakatwand', x, z]);
    });
  } catch (e) { console.warn('Plakate', e); }

  // —— Meshes ——
  A.commit();
  const meshes: Mesh[] = [], far = lite ? 140 : 230;
  for (const [k, g] of cells) { const m = g.build('lux_strassenbild#' + k, scene, A); if (!m) continue; m.addLODLevel(far, null); m.freezeWorldMatrix(); meshes.push(m); }
  for (const b of solids) { new PhysicsAggregate(b, PhysicsShapeType.BOX, { mass: 0 }, scene); b.freezeWorldMatrix(); }
  const flags = buildFlags(scene, A, flagSpots, lite);
  return { meshes, flags, stops: stopsOut, count, atlas: A, where, height };
}

/** wehende Fahnen: ein Mesh, Eckpunkte nur in Kameranähe (≤ 160 m) bewegt */
function buildFlags(scene: Scene, A: LuxAtlas, spots: Array<{ x: number; y: number; z: number; yaw: number; r: Rect }>, lite: boolean): Mesh | null {
  if (!spots.length) return null;
  const NU = lite ? 5 : 8, NV = 3, FW = 1.8, FH = 1.15, per = (NU + 1) * (NV + 1);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const s of spots) {
    const b = pos.length / 3;
    for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { pos.push(0, 0, 0); nor.push(0, 0, 1); uv.push(s.r.u0 + (s.r.u1 - s.r.u0) * (i / NU), s.r.v0 + (s.r.v1 - s.r.v0) * (j / NV)); }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = b + i * (NV + 1) + j, c = a + NV + 1; idx.push(a, c, c + 1, a, c + 1, a + 1); }
  }
  const m = new Mesh('lux_fahnen', scene), vd = new VertexData(); vd.positions = pos; vd.normals = nor; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(m, true);
  // Stoff von beiden Seiten sichtbar (Rückseite gespiegelt wie bei echten Fahnen): eigenes Material ohne Rückseiten-Ausblendung
  const fm = new PBRMaterial('lux_fahnen', scene); fm.albedoTexture = A.tex; fm.metallic = 0; fm.backFaceCulling = false; fm.twoSidedLighting = true; fm.roughness = 0.8; // kein clone(): würde die Atlas-Textur leer kopieren
  m.material = fm; m.isPickable = false;
  const P = new Float32Array(pos), N = new Float32Array(nor); let t = 0, first = true;
  const update = () => {
    const cam = scene.activeCamera?.globalPosition; t += scene.getEngine().getDeltaTime() / 1000;
    let any = false;
    spots.forEach((s, f) => {
      if (!first && cam && Math.hypot(cam.x - s.x, cam.z - s.z) > 160) return; any = true;
      const ux = Math.sin(s.yaw), uz = Math.cos(s.yaw), ph = f * 1.7; // Wehrichtung = yaw (vom Mast weg)
      const base = f * per;
      for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
        const u = i / NU, v = j / NV, k = (base + i * (NV + 1) + j) * 3;
        const wave = Math.sin(u * 5 - t * 4.2 + ph) * 0.16 * u, droop = -u * u * 0.12;
        const along = u * FW * (1 - 0.04 * Math.abs(Math.sin(t * 1.3 + ph)));
        P[k] = s.x + ux * along + -uz * wave; P[k + 1] = s.y - FH + v * FH + droop; P[k + 2] = s.z + uz * along + ux * wave;
        const slope = Math.cos(u * 5 - t * 4.2 + ph) * 0.8 * u; let nx = -uz - ux * slope, nz = ux - uz * slope; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        N[k] = nx; N[k + 1] = 0; N[k + 2] = nz;
      }
    });
    first = false;
    if (any) { m.updateVerticesData(VertexBuffer.PositionKind, P, false, false); m.updateVerticesData(VertexBuffer.NormalKind, N, false, false); m.refreshBoundingInfo(); }
  };
  update(); scene.onBeforeRenderObservable.add(update);
  return m;
}
