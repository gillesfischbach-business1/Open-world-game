/**
 * Blëtz-Form (reine Rechnung, ohne Szene – testbar):
 * - Körper als EINE zusammenhängende, weiche Fläche: viele Formbausteine (Ellipsoide, abgerundete Kegel) werden als
 *   Distanzfeld weich verschmolzen (wie Knetmasse, aber glatt) und mit „Surface Nets“ zu einem Dreiecksnetz gemacht.
 * - Jeder Eckpunkt bekommt Fellfarbe (Bauch hell, Mähne rostrot, Nase dunkel …) und Knochen-Gewichte (Skinning),
 *   damit sich Beine, Hals, Kopf und Schwanz weich biegen statt als einzelne Teile zu wackeln.
 * - Leucht-Strähnen (Mähne, Stirnlocke, Schwanzquaste) als zweites Netz mit denselben Knochen.
 * - Blitz-Zeichnung als Teil des Fells (UV-Abwicklung + Leucht-Textur, siehe „Fell-Zeichnung“).
 * Maße in Metern, Füße auf y = 0, Blick nach +z. Ruhehaltung = Stand.
 */
export type V3 = [number, number, number];

/** Knochen: Name, Elternknochen (−1 = keiner), Ruhelage (Modellraum) */
export interface BoneDef { name: string; parent: number; pos: V3 }

const TAIL: V3[] = [[0, 0.74, -0.5], [0, 0.66, -0.72], [0, 0.6, -0.93], [0, 0.66, -1.12], [0, 0.8, -1.25], [0, 0.95, -1.3]];
const FL = (s: number): V3[] => [[s * 0.135, 0.6, 0.26], [s * 0.145, 0.32, 0.28], [s * 0.15, 0.11, 0.3]];
const HL = (s: number): V3[] => [[s * 0.135, 0.6, -0.34], [s * 0.15, 0.37, -0.24], [s * 0.15, 0.15, -0.37]];

export const BONES: BoneDef[] = [
  { name: 'rumpf', parent: -1, pos: [0, 0, 0] },        // 0 – Wurzel (Wippen, Stauchen, Umfallen, Salto)
  { name: 'becken', parent: 0, pos: [0, 0.64, -0.3] },  // 1
  { name: 'brust', parent: 1, pos: [0, 0.66, 0.12] },   // 2
  { name: 'hals', parent: 2, pos: [0, 0.82, 0.32] },    // 3
  { name: 'kopf', parent: 3, pos: [0, 1.0, 0.47] },     // 4
];
/** Beine: [Schulter/Hüfte, Ellbogen/Knie, Pfote] – Reihenfolge vorne links, vorne rechts, hinten links, hinten rechts */
export const LEG_BONES: number[][] = [];
for (const [s, chain, par] of [[1, FL, 2], [-1, FL, 2], [1, HL, 1], [-1, HL, 1]] as [number, (s: number) => V3[], number][]) {
  const p = chain(s), ids: number[] = []; let parent = par;
  for (let i = 0; i < 3; i++) { BONES.push({ name: ['schulter', 'ellbogen', 'pfote'][i] + (s > 0 ? '_l' : '_r'), parent, pos: p[i] }); parent = BONES.length - 1; ids.push(parent); }
  LEG_BONES.push(ids);
}
/** Schwanz: 5 Glieder + Spitze (ohne eigene Fläche, Träger der Quaste/des Lichts) */
export const TAIL_BONES: number[] = [];
{ let parent = 1; for (let i = 0; i < TAIL.length; i++) { BONES.push({ name: 'schwanz' + i, parent, pos: TAIL[i] }); parent = BONES.length - 1; TAIL_BONES.push(parent); } }
export const B = { rumpf: 0, becken: 1, brust: 2, hals: 3, kopf: 4 };

// ---------------- Farben (sRGB) ----------------
const hex = (h: string): V3 => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
export const PAL = {
  fell: hex('#e8962e'), creme: hex('#fbe3b3'), maehne: hex('#cc5a1e'), nase: hex('#3b2224'), ohr: hex('#e59a88'),
  pfote: hex('#f6d9a4'), dunkel: hex('#b4611c'), maehneHell: hex('#e9792a'),
};
type Col = keyof typeof PAL;

// ---------------- Formbausteine ----------------
interface Prim {
  e: boolean;                 // true = Ellipsoid, false = abgerundeter Kegel
  a: V3; b: V3; r1: number; r2: number;
  c: V3; r: V3; m: number[] | null; // Ellipsoid: Mitte, Halbachsen, Drehung (Welt → lokal, 3×3)
  k: number; sub: boolean; bone: number; col: Col;
  lo: V3; hi: V3;
}
const prims: Prim[] = [];
const add = (p: V3, q: V3): V3 => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
function rotM(rx: number, ry: number, rz: number) { // R = Rz·Ry·Rx, gespeichert als Transponierte (Welt → lokal)
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  const R = [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx, sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx, -sy, cy * sx, cy * cx];
  return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
}
function E(c: V3, r: V3, bone: number, col: Col, k = 0.04, rot?: V3, sub = false) {
  const m = rot ? rotM(rot[0], rot[1], rot[2]) : null, R = Math.max(r[0], r[1], r[2]);
  prims.push({ e: true, a: c, b: c, r1: 0, r2: 0, c, r, m, k, sub, bone, col, lo: [c[0] - R, c[1] - R, c[2] - R], hi: [c[0] + R, c[1] + R, c[2] + R] });
}
function C(a: V3, b: V3, r1: number, r2: number, bone: number, col: Col, k = 0.035) {
  const R = Math.max(r1, r2);
  prims.push({ e: false, a, b, r1, r2, c: a, r: [0, 0, 0], m: null, k, sub: false, bone, col,
    lo: [Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.min(a[2], b[2]) - R], hi: [Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R, Math.max(a[2], b[2]) + R] });
}
const SUB = (c: V3, r: V3, k: number, rot?: V3) => E(c, r, 0, 'fell', k, rot, true);

/** Kopfmitte (Schädel) und Mähnenmitte */
export const HEAD: V3 = [0, 1.05, 0.52];
export const MANE: V3 = [0, 1.04, 0.42];
const h = (x: number, y: number, z: number) => add(HEAD, [x, y, z]);
/** Augen (Mitte, Radius) im Modellraum */
export const EYES = { r: 0.05, pos: [h(0.07, 0.02, 0.132), h(-0.07, 0.02, 0.132)] as V3[] };

{
  const K = B.kopf, N = B.hals;
  // Rumpf: tiefe Brust, schmalere Taille, kräftiges Becken
  E([0, 0.68, 0.2], [0.2, 0.24, 0.26], B.brust, 'fell', 0.06);
  E([0, 0.62, 0.35], [0.15, 0.2, 0.12], B.brust, 'creme', 0.06);
  E([0, 0.66, -0.06], [0.165, 0.185, 0.24], B.becken, 'fell', 0.07);
  E([0, 0.55, 0.0], [0.13, 0.11, 0.24], B.becken, 'creme', 0.07);
  E([0, 0.68, -0.32], [0.18, 0.2, 0.2], B.becken, 'fell', 0.06);
  // Beine: Schulter/Keule, Ober-/Unterschenkel, große Pfoten mit Zehen
  for (let l = 0; l < 4; l++) {
    const s = l % 2 ? -1 : 1, front = l < 2, [b0, b1, b2] = LEG_BONES[l];
    if (front) {
      const [S, El, W] = FL(s);
      E([s * 0.12, 0.6, 0.26], [0.09, 0.15, 0.12], b0, 'fell', 0.05);
      C(add(S, [0, -0.02, 0]), El, 0.095, 0.068, b0, 'fell', 0.03);
      C(El, W, 0.066, 0.058, b1, 'fell', 0.03);
      E([s * 0.15, 0.062, 0.345], [0.078, 0.062, 0.1], b2, 'fell', 0.035);
      for (const dx of [-0.046, 0, 0.046]) E([s * 0.15 + dx, 0.036, 0.425 - Math.abs(dx) * 0.35], [0.033, 0.034, 0.036], b2, 'pfote', 0.016);
    } else {
      const [H0, Kn, A] = HL(s);
      E([s * 0.12, 0.58, -0.33], [0.1, 0.17, 0.15], b0, 'fell', 0.05);
      C(H0, Kn, 0.11, 0.068, b0, 'fell', 0.035);
      C(Kn, A, 0.064, 0.054, b1, 'fell', 0.03);
      C(A, [s * 0.15, 0.065, -0.3], 0.05, 0.055, b2, 'fell', 0.03);
      E([s * 0.15, 0.058, -0.27], [0.074, 0.058, 0.095], b2, 'fell', 0.035);
      for (const dx of [-0.044, 0, 0.044]) E([s * 0.15 + dx, 0.034, -0.195 - Math.abs(dx) * 0.35], [0.031, 0.032, 0.034], b2, 'pfote', 0.016);
    }
  }
  // Fell-Büschel: Ellbogen, Fersen, Bauchfransen (brechen die glatte Form, wirken wie Fell)
  for (const s of [1, -1]) {
    E([s * 0.152, 0.34, 0.235], [0.038, 0.05, 0.04], LEG_BONES[s > 0 ? 0 : 1][0], 'fell', 0.025, [0.5, 0, 0]);
    E([s * 0.152, 0.2, -0.405], [0.034, 0.045, 0.036], LEG_BONES[s > 0 ? 2 : 3][1], 'fell', 0.025, [-0.4, 0, 0]);
  }
  for (let i = 0; i < 4; i++) E([(i % 2 ? 0.035 : -0.035), 0.455, 0.14 - i * 0.09], [0.06, 0.035, 0.06], B.becken, 'creme', 0.04, [0.3, 0, 0]);
  // Hals
  C([0, 0.76, 0.27], [0, 0.97, 0.44], 0.15, 0.12, N, 'fell', 0.05);
  // Kopf: runder Schädel, Stirn, Backen, Schnauze mit Schnurrhaar-Polstern, Nase, Kinn, Brauen, Ohren
  E(h(0, 0.02, -0.01), [0.165, 0.155, 0.16], K, 'fell', 0.03);
  E(h(0, 0.065, 0.07), [0.125, 0.07, 0.09], K, 'fell', 0.03);
  for (const s of [1, -1]) E(h(s * 0.088, -0.05, 0.075), [0.092, 0.08, 0.085], K, 'fell', 0.04);
  E(h(0, -0.06, 0.15), [0.085, 0.065, 0.075], K, 'creme', 0.04);
  for (const s of [1, -1]) { E(h(s * 0.15, -0.07, 0.06), [0.06, 0.035, 0.05], K, 'creme', 0.03, [0, 0, s * -0.5]); E(h(s * 0.13, -0.11, 0.07), [0.05, 0.03, 0.04], K, 'creme', 0.03, [0, 0, s * -0.9]); }
  for (const s of [1, -1]) E(h(s * 0.042, -0.078, 0.196), [0.052, 0.042, 0.04], K, 'creme', 0.02);
  C(h(0, 0.06, 0.11), h(0, -0.002, 0.2), 0.052, 0.036, K, 'fell', 0.04);
  E(h(0, -0.014, 0.226), [0.047, 0.03, 0.026], K, 'nase', 0.012);
  E(h(0, -0.125, 0.14), [0.055, 0.036, 0.046], K, 'creme', 0.03);
  // Augenhöhlen erst NACH der Kopf-Grundform, Lider/Brauen DANACH – so legen sich die Lider über den Augapfel
  for (const p of EYES.pos) SUB(p, [EYES.r + 0.004, EYES.r + 0.004, EYES.r + 0.004], 0.018);
  for (let e = 0; e < 2; e++) {
    const s = e ? -1 : 1, p = EYES.pos[e];
    E(add(p, [s * 0.006, 0.05, 0.008]), [0.06, 0.024, 0.046], K, 'fell', 0.018, [0.3, 0, s * 0.22]); // Oberlid + Braue (innen tiefer = entschlossen)
    E(add(p, [s * 0.006, -0.056, 0.004]), [0.052, 0.016, 0.042], K, 'fell', 0.015, [-0.2, 0, s * -0.12]);  // Unterlid (leichtes Lächeln der Augen)
  }
  for (const s of [1, -1]) E(h(s * 0.13, 0.165, -0.02), [0.06, 0.066, 0.03], K, 'fell', 0.025, [-0.25, s * -0.35, s * -0.5]);
  // Mähne (Fell-Teil): Kern und Halskrause – die sichtbare Mähne bilden die Flammen-Locken (buildGlow)
  E(add(MANE, [0, 0, -0.06]), [0.21, 0.215, 0.15], K, 'maehne', 0.05);
  E([0, 0.88, 0.4], [0.17, 0.18, 0.15], N, 'maehne', 0.06);
  E([0, 0.95, 0.27], [0.17, 0.19, 0.16], N, 'maehne', 0.06);
  // Schwanz mit Quaste
  for (let i = 0; i < TAIL.length - 1; i++) C(TAIL[i], TAIL[i + 1], 0.05 - i * 0.0055, 0.05 - (i + 1) * 0.0055, TAIL_BONES[i], 'fell', 0.03);
  E(TAIL[5], [0.045, 0.05, 0.045], TAIL_BONES[4], 'maehne', 0.035);
  // Abzüge: Augenhöhlen (die Augäpfel liegen darin), Ohrmuscheln
  for (const s of [1, -1]) SUB(h(s * 0.132, 0.165, 0.002), [0.036, 0.042, 0.014], 0.01, [-0.25, s * -0.35, s * -0.5]);
}

/** Farb-Bemalung über die Form (weiche Ellipsoide): Bauch, Gesicht, Ohren innen … */
const PAINT: { c: V3; r: V3; col: V3; soft: number; amt: number }[] = [
  { c: [0, 0.42, 0.05], r: [0.11, 0.2, 0.42], col: PAL.creme, soft: 0.6, amt: 0.9 },
  { c: h(0, -0.1, 0.13), r: [0.13, 0.06, 0.1], col: PAL.creme, soft: 0.6, amt: 0.85 },
  { c: h(0.07, -0.025, 0.15), r: [0.035, 0.02, 0.03], col: PAL.creme, soft: 0.7, amt: 0.8 },
  { c: h(-0.07, -0.025, 0.15), r: [0.035, 0.02, 0.03], col: PAL.creme, soft: 0.7, amt: 0.8 },
  { c: h(0.135, 0.165, 0.01), r: [0.04, 0.046, 0.03], col: PAL.ohr, soft: 0.5, amt: 1 },
  { c: h(-0.135, 0.165, 0.01), r: [0.04, 0.046, 0.03], col: PAL.ohr, soft: 0.5, amt: 1 },
  { c: [0, 0.92, -0.15], r: [0.12, 0.2, 0.6], col: PAL.dunkel, soft: 0.9, amt: 0.7 },
  { c: TAIL[5], r: [0.09, 0.09, 0.09], col: PAL.maehne, soft: 0.6, amt: 1 },
];

// ---------------- Distanzfeld ----------------
function primDist(p: Prim, x: number, y: number, z: number) {
  if (p.e) {
    let px = x - p.c[0], py = y - p.c[1], pz = z - p.c[2];
    if (p.m) { const m = p.m; const qx = m[0] * px + m[1] * py + m[2] * pz, qy = m[3] * px + m[4] * py + m[5] * pz, qz = m[6] * px + m[7] * py + m[8] * pz; px = qx; py = qy; pz = qz; }
    const [rx, ry, rz] = p.r;
    const k0 = Math.hypot(px / rx, py / ry, pz / rz), k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  }
  // abgerundeter Kegel (exakt, nach I. Quilez)
  const a = p.a, b = p.b, r1 = p.r1, r2 = p.r2;
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = x - a[0], pay = y - a[1], paz = z - a[2];
  const yy = pax * bax + pay * bay + paz * baz, zz = yy - l2;
  const qx = pax * l2 - bax * yy, qy = pay * l2 - bay * yy, qz = paz * l2 - baz * yy;
  const x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2, k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
}
const smin = (a: number, b: number, k: number) => { const hh = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - hh * hh * k * 0.25; };
const inBox = (p: Prim, x: number, y: number, z: number, m: number) => x > p.lo[0] - m && x < p.hi[0] + m && y > p.lo[1] - m && y < p.hi[1] + m && z > p.lo[2] - m && z < p.hi[2] + m;

/** Distanz zur Oberfläche (negativ = innen) */
/** Fächer-Raster: je Würfel (6 cm) die Bausteine, die ihn berühren können (Reihenfolge bleibt – wichtig für Abzüge) */
function buckets(margin: number) {
  const lo: V3 = [-0.6, -0.15, -1.55], S = 0.06, n: V3 = [Math.ceil(1.2 / S), Math.ceil(1.8 / S), Math.ceil(2.55 / S)];
  const cells: Prim[][] = Array.from({ length: n[0] * n[1] * n[2] }, () => []);
  for (const p of prims) {
    const m = margin + p.k;
    const a = [0, 1, 2].map(i => Math.max(0, Math.floor((p.lo[i] - m - lo[i]) / S))), b = [0, 1, 2].map(i => Math.min(n[i] - 1, Math.floor((p.hi[i] + m - lo[i]) / S)));
    for (let k = a[2]; k <= b[2]; k++) for (let j = a[1]; j <= b[1]; j++) for (let i = a[0]; i <= b[0]; i++) cells[i + n[0] * (j + n[1] * k)].push(p);
  }
  const empty: Prim[] = [];
  return (x: number, y: number, z: number) => {
    const i = Math.floor((x - lo[0]) / S), j = Math.floor((y - lo[1]) / S), k = Math.floor((z - lo[2]) / S);
    return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? empty : cells[i + n[0] * (j + n[1] * k)];
  };
}
type Near = (x: number, y: number, z: number) => Prim[];
let nearSdf: Near | null = null, nearSkin: Near | null = null;
export function sdf(x: number, y: number, z: number) {
  let d = 1; nearSdf ??= buckets(0.03);
  for (const p of nearSdf(x, y, z)) {
    const m = p.k + 0.03; if (!inBox(p, x, y, z, m)) continue;
    const q = primDist(p, x, y, z);
    d = p.sub ? -smin(-d, q, p.k) : smin(d, q, p.k);
  }
  return d;
}
function grad(x: number, y: number, z: number, out: V3) {
  const e = 0.0025;
  out[0] = sdf(x + e, y, z) - sdf(x - e, y, z); out[1] = sdf(x, y + e, z) - sdf(x, y - e, z); out[2] = sdf(x, y, z + e) - sdf(x, y, z - e);
  const l = Math.hypot(out[0], out[1], out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l; return out;
}

/** Knochen-Gewichte (4 stärkste) und Farbe an einem Punkt der Oberfläche */
function skinAndColor(x: number, y: number, z: number, wi: number[], ww: number[], col: number[] | null) {
  const ds: number[] = [], ps: Prim[] = [];
  let dmin = 1e9;
  nearSkin ??= buckets(0.12);
  for (const p of nearSkin(x, y, z)) { if (p.sub || !inBox(p, x, y, z, 0.12)) continue; const d = primDist(p, x, y, z); ds.push(d); ps.push(p); if (d < dmin) dmin = d; }
  const bw = new Map<number, number>(); let cr = 0, cg = 0, cb = 0, cs = 0;
  for (let i = 0; i < ds.length; i++) {
    const w = Math.exp(-(ds[i] - dmin) / 0.028); if (w < 0.01) continue;
    bw.set(ps[i].bone, Math.max(bw.get(ps[i].bone) ?? 0, w));
    if (col) { const wc = Math.exp(-(ds[i] - dmin) / 0.01), c = PAL[ps[i].col]; cr += c[0] * wc; cg += c[1] * wc; cb += c[2] * wc; cs += wc; }
  }
  const top = [...bw.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, t) => a + t[1], 0) || 1;
  for (let i = 0; i < 4; i++) { wi[i] = top[i]?.[0] ?? 0; ww[i] = top[i] ? top[i][1] / sum : 0; }
  if (!col) return;
  let r = cr / cs, g = cg / cs, b = cb / cs;
  for (const P of PAINT) {
    const q = Math.hypot((x - P.c[0]) / P.r[0], (y - P.c[1]) / P.r[1], (z - P.c[2]) / P.r[2]);
    const t = Math.max(0, Math.min(1, (1 - q) / P.soft)) * P.amt, s = t * t * (3 - 2 * t);
    r += (P.col[0] - r) * s; g += (P.col[1] - g) * s; b += (P.col[2] - b) * s;
  }
  // Mähne: nach außen etwas heller/oranger (Tiefe), feines Rauschen gegen Plastik-Look
  const isMane = Math.hypot(x - MANE[0], y - MANE[1], (z - MANE[2]) * 1.4) > 0.2 && Math.hypot(x - MANE[0], y - MANE[1]) < 0.4 && z < 0.5 && z > 0.12 && y > 0.75;
  if (isMane) { const t = Math.min(1, Math.max(0, (Math.hypot(x - MANE[0], y - MANE[1]) - 0.18) / 0.18)); const c = PAL.maehneHell; r += (c[0] - r) * t * 0.6; g += (c[1] - g) * t * 0.6; b += (c[2] - b) * t * 0.6; }
  const n = 1 + (noise3(x * 40, y * 40, z * 40) - 0.5) * 0.08 + (noise3(x * 9, y * 9, z * 9) - 0.5) * 0.08;
  col[0] = r * n; col[1] = g * n; col[2] = b * n;
}
function hash(x: number, y: number, z: number) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
function noise3(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a: number, b: number, t: number) => a + (b - a) * t;
  return L(L(L(hash(ix, iy, iz), hash(ix + 1, iy, iz), u), L(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), u), v),
    L(L(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), u), L(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), u), v), w);
}
const lin = (c: number) => Math.pow(c, 2.2);

// ---------------- Fell-Zeichnung (Blitz) ----------------
/**
 * Die Blitz-Zeichnung ist Teil des Fells, kein eigenes Netz: Jeder Körper-Eckpunkt bekommt eine Zylinder-Abwicklung
 * um die Rumpfachse als UV (s = Winkel × Radius, z = Länge, in Metern). In dieser Ebene sind die Blitze als scharfe
 * Vielecke gezeichnet (Rückenblitz mit Ästen über die Flanken, wie verzweigter Blitz). Daraus entstehen
 * 1. eine kleine Leucht-Textur (scharfe Kante, heller Kern, weicher Glutsaum) für das Fell-Material und
 * 2. eine weiche Aufhellung der Fellfarbe je Eckpunkt (goldener Grund, auch im Schatten lesbar).
 * Die Zeichnung liegt damit exakt auf der Haut, biegt sich mit den Knochen und kann nicht flimmern.
 */
export const MARK = {
  /** Rumpfachse (Höhe), Bezugsradius für s, Textur-Bereich in s und z */
  yc: 0.64, r0: 0.21, s0: -0.48, s1: 0.48, z0: -0.56, z1: 0.3,
  /** Texturgröße (Kantenlänge, Pixel ≈ 4 mm) */ size: 256,
};
/** Winkel um die Rumpfachse (0 = Rücken oben, ±π/2 = Flanken) */
const markAngle = (x: number, y: number) => Math.atan2(x, y - MARK.yc);
const deg = (a: number) => (a * Math.PI / 180) * MARK.r0;
type Q = [number, number][]; // konvexes Viereck in (s, z)
let markQuads: Q[] | null = null;
/** Blitz als Linienzug mit Breiten → Vierecke je Abschnitt (Gehrung an den Knicken = scharfe Zacken) */
function strokeQuads(pts: [number, number][], ws: number[], out: Q[]) {
  const n = pts.length, L: [number, number][] = [], R: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const seg = (u: [number, number], v: [number, number]) => { const dx = v[0] - u[0], dz = v[1] - u[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l] as [number, number]; };
    const n0 = i > 0 ? seg(a, p) : seg(p, b), n1 = i < n - 1 ? seg(p, b) : seg(a, p);
    let mx = n0[0] + n1[0], mz = n0[1] + n1[1]; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const k = Math.min(2.2, 1 / Math.max(0.2, mx * n0[0] + mz * n0[1])), h = ws[i] * 0.5 * k; // Gehrung, begrenzt
    L.push([p[0] + mx * h, p[1] + mz * h]); R.push([p[0] - mx * h, p[1] - mz * h]);
  }
  for (let i = 0; i < n - 1; i++) out.push([L[i], L[i + 1], R[i + 1], R[i]]);
}
/** Alle Blitz-Vierecke (Rückenblitz + je zwei Äste pro Flanke, gespiegelt) */
function markShapes(): Q[] {
  if (markQuads) return markQuads;
  const out: Q[] = [];
  // Rückenblitz: kräftiger Zickzack vom Widerrist (unter der Mähne) bis zum Schwanzansatz, spitz auslaufend
  // (vorn liegt die Haut weiter von der Achse weg → dort schmaler zeichnen, sonst wird der Widerrist ein heller Fleck)
  const spine: [number, number][] = [[0.0, 0.16], [0.026, 0.1], [-0.04, 0.03], [0.05, -0.08], [-0.04, -0.19], [0.04, -0.29], [-0.02, -0.38], [0.012, -0.47]];
  strokeQuads(spine, [0.05, 0.062, 0.08, 0.08, 0.065, 0.05, 0.032, 0.0], out);
  for (const sd of [1, -1]) {
    const P = (a: number, z: number): [number, number] => [sd * deg(a), z];
    // Schulter-Ast: zweigt vom Rückenblitz ab, zackt über die Flanke nach unten-hinten
    strokeQuads([P(6, 0.06), P(40, 0.0), P(56, 0.065), P(88, -0.03), P(104, 0.01), P(124, -0.07)], [0.06, 0.058, 0.052, 0.042, 0.028, 0.0], out);
    // Keulen-Ast: kleinerer Blitz über den Oberschenkel
    strokeQuads([P(6, -0.2), P(36, -0.26), P(50, -0.205), P(78, -0.3), P(96, -0.27)], [0.045, 0.042, 0.036, 0.022, 0.0], out);
  }
  return (markQuads = out);
}
/** Abstand eines Punkts (s, z) zur Blitz-Zeichnung in Metern (negativ = innen) */
export function markDist(s: number, z: number) {
  let best = 1;
  for (const q of markShapes()) {
    let inside = true, dmin = 1e9, sgn = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], ex = b[0] - a[0], ez = b[1] - a[1], px = s - a[0], pz = z - a[1];
      const l2 = ex * ex + ez * ez || 1e-12, t = Math.max(0, Math.min(1, (px * ex + pz * ez) / l2));
      dmin = Math.min(dmin, Math.hypot(px - ex * t, pz - ez * t));
      const c = ex * pz - ez * px; if (Math.abs(c) > 1e-12) { const cs = Math.sign(c); if (sgn === 0) sgn = cs; else if (cs !== sgn) inside = false; }
    }
    const d = inside ? -dmin : dmin; if (d < best) best = d;
  }
  return best;
}
/** (s, z) eines Körperpunkts in der Abwicklung */
export const markCoord = (x: number, y: number, z: number): [number, number] => [markAngle(x, y) * MARK.r0, z];
const smooth = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/**
 * Texturen der Zeichnung (RGBA, sRGB, Zeile 0 = v 0, Rand neutral):
 * glow – Leuchten: Kern gold → fast weiß in der Mitte, scharfe weiche Kante, schwacher Glutsaum außen, sonst schwarz;
 * line – Fell-Multiplikator: weiß, nur ein schmaler dunkler Comic-Saum um die Blitze (Lesbarkeit auf dem Handy).
 */
export function markTexture(size = MARK.size) {
  const glowT = new Uint8Array(size * size * 4), lineT = new Uint8Array(size * size * 4);
  const ink = [0.42, 0.24, 0.16]; // Konturfarbe als Multiplikator auf das Fell (dunkles Rotbraun)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const s = MARK.s0 + ((i + 0.5) / size) * (MARK.s1 - MARK.s0), z = MARK.z0 + ((j + 0.5) / size) * (MARK.z1 - MARK.z0);
    const d = markDist(s, z), edge = 1 - smooth(-0.0025, 0.0025, d), inner = smooth(0, 0.016, -d), halo = Math.exp(-Math.max(0, d) / 0.014) * 0.32;
    const core = [1, 0.62 + 0.24 * inner, 0.1 + 0.3 * inner], glow = [1, 0.4, 0.04];
    // Kontur: schmaler dunkler Saum direkt außen an der Kante, nach außen weich auslaufend
    const line = smooth(-0.0025, 0.0015, d) * (1 - smooth(0.004, 0.011, d));
    const o = (j * size + i) * 4, edgePx = i === 0 || j === 0 || i === size - 1 || j === size - 1;
    for (let c = 0; c < 3; c++) {
      glowT[o + c] = edgePx ? 0 : Math.round(255 * Math.min(1, core[c] * edge + glow[c] * halo * (1 - edge)));
      lineT[o + c] = edgePx ? 255 : Math.round(255 * (1 + (ink[c] - 1) * line));
    }
    glowT[o + 3] = lineT[o + 3] = 255;
  }
  return { glow: glowT, line: lineT };
}
/** Fellfarbe unter der Zeichnung: goldener Grund (weich auslaufend – die scharfe Kante macht die Textur) */
const MARK_COL = hex('#ffd24a');
function markTint(x: number, y: number, z: number, col: number[]) {
  const [s, zz] = markCoord(x, y, z); if (s < MARK.s0 || s > MARK.s1 || zz < MARK.z0 || zz > MARK.z1) return;
  const m = (1 - smooth(-0.012, 0.008, markDist(s, zz))) * 0.75;
  for (let c = 0; c < 3; c++) col[c] += (MARK_COL[c] - col[c]) * m;
}

/** Netzdaten: Positionen, Normalen, Farben (linear, RGBA), Indizes, Knochen (4 je Eckpunkt) */
export interface MeshData { positions: Float32Array; normals: Float32Array; colors: Float32Array; uvs?: Float32Array; indices: Uint32Array; mi: Float32Array; mw: Float32Array }

/** Körpernetz bauen (Surface Nets auf dem Distanzfeld, dann Eckpunkte exakt auf die Fläche gezogen) */
/** Gitterachse mit veränderlicher Schrittweite: fein im Bereich [f0, f1] (Kopf), sonst grob, weicher Übergang */
function axis(lo: number, hi: number, coarse: number, fine: number, f0: number, f1: number) {
  const out = [lo]; let x = lo;
  while (x < hi) {
    const dist = x < f0 ? f0 - x : x > f1 ? x - f1 : 0, t = Math.min(1, dist / 0.05);
    x += fine + (coarse - fine) * t; out.push(x);
  }
  return Float64Array.from(out);
}
const lowerIdx = (A: Float64Array, v: number) => { let l = 0, h = A.length - 1; while (l < h) { const m = (l + h + 1) >> 1; if (A[m] <= v) l = m; else h = m - 1; } return l; };

/** Körpernetz bauen (Surface Nets auf dem Distanzfeld, Kopf feiner aufgelöst, Eckpunkte exakt auf die Fläche gezogen) */
export function buildBody(coarse = 0.024, fine = 0.012): MeshData {
  const X = axis(-0.5, 0.5, coarse, fine, -0.17, 0.17), Y = axis(-0.03, 1.5, coarse, fine, 0.9, 1.24), Z = axis(-1.42, 0.84, coarse, fine, 0.56, 0.8);
  const nx = X.length, ny = Y.length, nz = Z.length;
  const F = new Float32Array(nx * ny * nz).fill(1);
  for (const p of prims) {
    const m = p.k + 2 * coarse, R = Math.max(p.r[0], p.r[1], p.r[2]);
    const i0 = lowerIdx(X, p.lo[0] - m), i1 = Math.min(nx - 1, lowerIdx(X, p.hi[0] + m) + 1);
    const j0 = lowerIdx(Y, p.lo[1] - m), j1 = Math.min(ny - 1, lowerIdx(Y, p.hi[1] + m) + 1);
    const k0 = lowerIdx(Z, p.lo[2] - m), k1 = Math.min(nz - 1, lowerIdx(Z, p.hi[2] + m) + 1);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) {
      let idx = i0 + nx * (j + ny * k);
      for (let i = i0; i <= i1; i++, idx++) {
        const d = F[idx];
        // schnelle Abschätzung: ein Ellipsoid kann einen Punkt tief in anderer Masse nicht mehr verändern
        if (p.e && !p.sub) { const ex = X[i] - p.c[0], ey = Y[j] - p.c[1], ez = Z[k] - p.c[2]; if (Math.sqrt(ex * ex + ey * ey + ez * ez) - R > d + p.k) continue; }
        const q = primDist(p, X[i], Y[j], Z[k]);
        F[idx] = p.sub ? -smin(-d, q, p.k) : smin(d, q, p.k);
      }
    }
  }
  // Eckpunkt je Zelle mit Vorzeichenwechsel (Mittel der Kantenschnitte)
  const cx = nx - 1, cy = ny - 1, cz = nz - 1, cellV = new Int32Array(cx * cy * cz).fill(-1);
  const pos: number[] = [], quads: number[] = [];
  const off = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges: [number, number][] = []; for (const bit of [1, 2, 4]) for (let a = 0; a < 8; a++) if (!(a & bit)) edges.push([a, a | bit]);
  const v = new Float64Array(8);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    const base = i + nx * (j + ny * k); let mask = 0;
    for (let c = 0; c < 8; c++) { v[c] = F[base + off[c]]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const t = v[a] / (v[a] - v[b]);
      const ax = X[i + (a & 1)], ay = Y[j + ((a >> 1) & 1)], az = Z[k + ((a >> 2) & 1)], bx = X[i + (b & 1)], by = Y[j + ((b >> 1) & 1)], bz = Z[k + ((b >> 2) & 1)];
      sx += ax + (bx - ax) * t; sy += ay + (by - ay) * t; sz += az + (bz - az) * t; n++;
    }
    cellV[i + cx * (j + cy * k)] = pos.length / 3;
    pos.push(sx / n, sy / n, sz / n);
    // Viereck je Gitterkante (von Ecke 0 aus) mit Vorzeichenwechsel
    const ci = i + cx * (j + cy * k), R = [1, cx, cx * cy], IJK = [i, j, k];
    for (let ax = 0; ax < 3; ax++) {
      if (((mask & 1) !== 0) === ((mask & (1 << [1, 2, 4][ax])) !== 0)) continue;
      const iu = (ax + 1) % 3, iv = (ax + 2) % 3; if (IJK[iu] === 0 || IJK[iv] === 0) continue;
      const du = R[iu], dv = R[iv];
      quads.push(ci, ci - du, ci - du - dv, ci - dv);
    }
  }
  // Eckpunkte genau auf die Fläche ziehen (Newton, begrenzt), Normalen aus dem Feldgradienten
  const nv = pos.length / 3, positions = new Float32Array(pos), normals = new Float32Array(nv * 3), g: V3 = [0, 0, 0];
  for (let i = 0; i < nv; i++) {
    let x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    for (let it = 0; it < 1; it++) {
      const d = sdf(x, y, z); grad(x, y, z, g); const s = Math.max(-fine, Math.min(fine, d));
      x -= g[0] * s; y -= g[1] * s; z -= g[2] * s;
    }
    grad(x, y, z, g);
    positions[i * 3] = x; positions[i * 3 + 1] = y; positions[i * 3 + 2] = z; normals[i * 3] = g[0]; normals[i * 3 + 1] = g[1]; normals[i * 3 + 2] = g[2];
  }
  // Dreiecke (kürzere Diagonale), Umlaufsinn nach der Normalen (Babylon: Normale = (p1−p2)×(p3−p2))
  const idx: number[] = [];
  const P = (q: number, o: number) => positions[q * 3 + o];
  const tri = (a: number, b: number, c: number) => {
    const ux = P(a, 0) - P(b, 0), uy = P(a, 1) - P(b, 1), uz = P(a, 2) - P(b, 2), wx = P(c, 0) - P(b, 0), wy = P(c, 1) - P(b, 1), wz = P(c, 2) - P(b, 2);
    const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
    const n0 = normals[a * 3] + normals[b * 3] + normals[c * 3], n1 = normals[a * 3 + 1] + normals[b * 3 + 1] + normals[c * 3 + 1], n2 = normals[a * 3 + 2] + normals[b * 3 + 2] + normals[c * 3 + 2];
    if (fx * n0 + fy * n1 + fz * n2 >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };
  const d2 = (a: number, b: number) => (P(a, 0) - P(b, 0)) ** 2 + (P(a, 1) - P(b, 1)) ** 2 + (P(a, 2) - P(b, 2)) ** 2;
  for (let q = 0; q < quads.length; q += 4) {
    const a = cellV[quads[q]], b = cellV[quads[q + 1]], c = cellV[quads[q + 2]], d = cellV[quads[q + 3]];
    if (a < 0 || b < 0 || c < 0 || d < 0) continue;
    if (d2(a, c) <= d2(b, d)) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); }
  }
  // Farben und Knochen
  const colors = new Float32Array(nv * 4), mi = new Float32Array(nv * 4), mw = new Float32Array(nv * 4);
  const wi = [0, 0, 0, 0], ww = [0, 0, 0, 0], col = [0, 0, 0];
  for (let i = 0; i < nv; i++) {
    skinAndColor(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], wi, ww, col);
    markTint(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], col);
    for (let j = 0; j < 4; j++) { mi[i * 4 + j] = wi[j]; mw[i * 4 + j] = ww[j]; }
    colors[i * 4] = lin(col[0]); colors[i * 4 + 1] = lin(col[1]); colors[i * 4 + 2] = lin(col[2]); colors[i * 4 + 3] = 1;
  }
  return withMarkUV({ positions, normals, colors, indices: new Uint32Array(idx), mi, mw });
}

/**
 * UV der Fell-Zeichnung (Zylinder-Abwicklung um die Rumpfachse). Naht liegt unter dem Bauch (Winkel ±π):
 * Dreiecke, die über die Naht reichen, bekommen eigene Kopien ihrer Eckpunkte mit um 2π versetztem Winkel –
 * sonst würde die UV quer über die ganze Textur laufen (Streifen am Bauch). Kopien: gleiche Lage, Normale, Knochen.
 */
function withMarkUV(d: MeshData): MeshData {
  const nv = d.positions.length / 3, ang = new Float32Array(nv);
  for (let i = 0; i < nv; i++) ang[i] = markAngle(d.positions[i * 3], d.positions[i * 3 + 1]);
  const ind = d.indices, extra: number[] = [], dup = new Map<number, number>();
  for (let t = 0; t < ind.length; t += 3) {
    const a = ang[ind[t]], b = ang[ind[t + 1]], c = ang[ind[t + 2]];
    if (Math.max(a, b, c) - Math.min(a, b, c) < Math.PI) continue;
    for (let k = 0; k < 3; k++) {
      const v = ind[t + k]; if (ang[v] >= 0) continue;
      let w = dup.get(v); if (w === undefined) { w = nv + extra.length; extra.push(v); dup.set(v, w); }
      ind[t + k] = w;
    }
  }
  const n = nv + extra.length, src = (i: number) => (i < nv ? i : extra[i - nv]);
  const grow = (a: Float32Array, k: number) => { const o = new Float32Array(n * k); o.set(a); for (let i = nv; i < n; i++) for (let j = 0; j < k; j++) o[i * k + j] = a[src(i) * k + j]; return o; };
  const positions = grow(d.positions, 3), uvs = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = ang[src(i)] + (i >= nv ? Math.PI * 2 : 0), z = positions[i * 3 + 2];
    uvs[i * 2] = (a * MARK.r0 - MARK.s0) / (MARK.s1 - MARK.s0); uvs[i * 2 + 1] = (z - MARK.z0) / (MARK.z1 - MARK.z0);
  }
  return { positions, normals: grow(d.normals, 3), colors: grow(d.colors, 4), uvs, indices: ind, mi: grow(d.mi, 4), mw: grow(d.mw, 4) };
}

// ---------------- Leucht-Strähnen ----------------
interface Lock { root: V3; dir: V3; n: V3; len: number; w: number; zig: number; lift: number; seed: number; bone?: number; glow?: number }
/** Punkt auf der Fläche entlang eines Strahls von innen (Mitte c, Richtung d) */
function surfaceAlong(c: V3, d: V3): V3 {
  const l = Math.hypot(d[0], d[1], d[2]); const u: V3 = [d[0] / l, d[1] / l, d[2] / l];
  let t = 0.7; for (; t > 0; t -= 0.004) if (sdf(c[0] + u[0] * t, c[1] + u[1] * t, c[2] + u[2] * t) < 0) break;
  return [c[0] + u[0] * t, c[1] + u[1] * t, c[2] + u[2] * t];
}
const norm = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sc = (v: V3, s: number): V3 => [v[0] * s, v[1] * s, v[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Mähne aus großen, sich überlappenden Flammen-Locken (wie gemalte Haarsträhnen in Animationsfilmen):
 * mehrere Kränze um das Gesicht, nach hinten gekämmt, Spitzen heben sich ab und leuchten.
 */
function locks(): Lock[] {
  const out: Lock[] = []; const g: V3 = [0, 0, 0];
  const rnd = (i: number, k: number) => hash(i * 1.37, k * 7.1, 3.3);
  const mk = (c: V3, rootDir: V3, dir: V3, len: number, w: number, lift: number, zig: number, seed: number, sink = 0.012, glow = 1, bone?: number) => {
    const s = surfaceAlong(c, rootDir); const sn = grad(s[0], s[1], s[2], g).slice() as V3;
    const d = norm(dir), n = norm(add(sn, sc(d, -dot(sn, d))));
    out.push({ root: add(s, sc(sn, -sink)), dir: d, n, len: len * 1.15, w: w * 0.72, zig, lift, seed, glow, bone }); // schlanke Flammenzungen statt Blätter
  };
  const ring = (count: number, off: number, rd: (ca: number, sa: number) => V3, dd: (ca: number, sa: number) => V3, len: number, w: number, lift: number, seed: number, glow = 1) => {
    for (let i = 0; i < count; i++) {
      const a = ((i + off + (rnd(seed + i, 3) - 0.5) * 0.35) / count) * Math.PI * 2 + Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), j = rnd(seed + i, 1);
      const low = Math.max(0, -sa - 0.45) / 0.55, d = dd(ca, sa); d[1] += low * 0.35; // unten: nicht über die Beine hängen
      if (seed >= 20 && sa < -0.72) continue; // hintere Kränze: unten frei lassen (sonst Locken auf Brust und Flanke)
      mk(MANE, rd(ca, sa), d, len * (0.8 + j * 0.4) * (1 - low * 0.35), w * (0.9 + rnd(seed + i, 2) * 0.2) * (1 - low * 0.4), lift, (j - 0.5) * 0.5, seed + i, 0.012, glow);
    }
  };
  // Kränze von innen (Gesichtsrand) nach außen/hinten; oben/hinten liegen die Locken flach nach hinten (wie Haar über dem Nacken)
  ring(20, 0, (ca, sa) => [ca, sa, 0.35], (ca, sa) => [ca * 0.75, sa * 0.75 - 0.2, -0.7], 0.16, 0.1, 0.45, 0);
  ring(20, 0.5, (ca, sa) => [ca, sa, -0.1], (ca, sa) => [ca * 0.6, sa * 0.6 - 0.25, -0.9], 0.23, 0.12, 0.4, 20);
  // hinten/oben: Flammenzungen steigen nach oben und hinten (Krone aus Feuer – aus der Spielkamera die Erkennungsform)
  ring(15, 0, (ca, sa) => [ca * 0.85, sa * 0.85, -0.6], (ca, sa) => sa > -0.25 ? [ca * 0.55, 0.45 + sa * 0.4, -0.75] : [ca * 0.5, -0.3, -1], 0.3, 0.16, 0.35, 40, 0.95);
  for (let i = 0; i < 9; i++) {
    const a = ((i + 0.5) / 9 - 0.5) * Math.PI * 1.1, ca = Math.sin(a), sa = Math.cos(a);
    mk(MANE, [ca * 0.6, sa * 0.5 + 0.1, -1], [ca * 0.45, 0.85, -0.55], (i % 2 ? 0.27 : 0.37) * (0.9 + rnd(i, 7) * 0.2), i % 2 ? 0.14 : 0.19, 0.3, (rnd(i, 8) - 0.5) * 0.7, 60 + i, 0.012, 1);
  }
  // Rückseite füllen (aus der Spielkamera die größte sichtbare Fläche): Fächer nach hinten-oben, Mitte zuletzt
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3, ca = Math.cos(a), sa = Math.sin(a); if (sa < -0.5) continue;
    mk(MANE, [ca * 0.38, sa * 0.38 + 0.05, -1], [ca * 0.5, 0.45 + sa * 0.3, -0.85], 0.25 + rnd(i, 9) * 0.06, 0.15, 0.3, (rnd(i, 10) - 0.5) * 0.6, 70 + i, 0.012, 0.95);
  }
  mk(MANE, [0, 0.12, -1], [0, 0.6, -0.8], 0.26, 0.16, 0.3, 0.3, 79, 0.012, 1);
  // Nacken/Widerrist: breite Locken fließen über den Hals nach hinten und oben
  for (let i = 0; i < 0; i++) for (const s of [0]) {
    const z = 0.24 - i * 0.09, y = 0.8 - i * 0.035;
    mk([0, y, z], [s * 0.7, 1, 0], [s * 0.45, 0.35 - Math.abs(s) * 0.45, -1], 0.27 - i * 0.03, 0.15, 0.35, 0.15 * s, 80 + i * 3 + s, 0.004, 0.85, B.brust);
  }
  // Brustkrause (deckt den Kragen unter dem Kinn)
  for (let i = 0; i < 6; i++) { const x = (i - 2.5) * 0.055; mk([x * 0.5, 0.9, 0.4], [x * 2, -0.4, 1], [x * 1.5, -1, 0.3], 0.12, 0.11, 0.35, 0.1, 100 + i, 0.012, 0.8); }
  // Stirnlocke: große Blitz-Locke oben auf dem Kopf (Erkennungszeichen), daneben zwei kleinere
  mk(HEAD, [0, 1, 0.25], [0, 1, -0.5], 0.27, 0.095, 0.25, 0.75, 120, 0.035, 1.2);
  for (const s of [1, -1]) mk(HEAD, [s * 0.5, 1, 0.05], [s * 0.4, 1, -0.7], 0.2, 0.075, 0.25, -0.5 * s, 121 + s, 0.035, 1.1);
  // Schwanzquaste: Blitz-Flamme an der Spitze
  const tipDir = norm([TAIL[5][0] - TAIL[4][0], TAIL[5][1] - TAIL[4][1], TAIL[5][2] - TAIL[4][2]]);
  for (let i = 0; i < 10; i++) {
    const a = (i / 9) * Math.PI * 2, side = norm(cross(tipDir, [Math.cos(a), 0, Math.sin(a)])), main = i === 9;
    const d = main ? tipDir : norm(add(tipDir, sc(side, 0.8)));
    const s = surfaceAlong(TAIL[5], d), n = main ? norm(cross(tipDir, [1, 0, 0])) : side;
    out.push({ root: add(s, sc(d, -0.045)), dir: norm(add(tipDir, sc(side, main ? 0 : 0.55))), n, len: main ? 0.28 : 0.17 + rnd(i, 5) * 0.05, w: main ? 0.08 : 0.07, zig: main ? 0.7 : 0.3, lift: 0.2, seed: 130 + i, bone: TAIL_BONES[5], glow: 1.3 });
  }
  return out;
}

/** Zickzack eines Blitzes: 0 → Knick → Gegenknick → Spitze */
function zigzag(t: number, seed: number) {
  const k1 = 0.3 + hash(seed, 1, 2) * 0.1, k2 = 0.58 + hash(seed, 2, 3) * 0.1, k3 = 0.82;
  if (t < k1) return t / k1;
  if (t < k2) return 1 - ((t - k1) / (k2 - k1)) * 1.5;
  if (t < k3) return -0.5 + ((t - k2) / (k3 - k2)) * 1.1;
  return 0.6 * (1 - (t - k3) / (1 - k3));
}

/** Netz der Leucht-Strähnen (Farbe = Grundfarbe, uv.y = 0 an der Wurzel … 1 an der Spitze) */
export function buildGlow(): MeshData & { uvs: Float32Array } {
  const L = locks(), RINGS = 10, SIDES = 6;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], ind: number[] = [], mi: number[] = [], mw: number[] = [];
  const wi = [0, 0, 0, 0], ww = [0, 0, 0, 0];
  for (const lk of L) {
    if (lk.bone !== undefined) { wi[0] = lk.bone; ww[0] = 1; for (let j = 1; j < 4; j++) { wi[j] = 0; ww[j] = 0; } }
    else {
      // Mähnen-Locken hängen nur an Kopf/Hals/Brust – nie an den Beinen (sonst lösen sie sich beim Laufen ab)
      skinAndColor(lk.root[0], lk.root[1], lk.root[2], wi, ww, null);
      let sum = 0; for (let j = 0; j < 4; j++) { if (wi[j] !== B.kopf && wi[j] !== B.hals && wi[j] !== B.brust) ww[j] = 0; sum += ww[j]; }
      if (sum < 1e-3) { wi[0] = B.hals; ww[0] = 1; sum = 1; for (let j = 1; j < 4; j++) ww[j] = 0; }
      for (let j = 0; j < 4; j++) ww[j] /= sum;
    }
    const side0 = norm(cross(lk.dir, lk.n));
    const path: V3[] = [];
    for (let r = 0; r <= RINGS; r++) {
      const t = r / RINGS, z = zigzag(t, lk.seed) * lk.zig * lk.len * 0.3;
      path.push(add(add(add(lk.root, sc(lk.dir, lk.len * t)), sc(lk.n, lk.lift * lk.len * t * t)), sc(side0, z)));
    }
    const start = pos.length / 3;
    for (let r = 0; r <= RINGS; r++) {
      const t = r / RINGS, p = path[r], q = path[Math.min(RINGS, r + 1)], o = path[Math.max(0, r - 1)];
      const T = norm([q[0] - o[0], q[1] - o[1], q[2] - o[2]]), S = norm(cross(T, lk.n)), Nn = norm(cross(S, T));
      // Flammenform: Wurzel mittel, breiteste Stelle bei ~35 %, spitz auslaufend
      const prof = t < 0.35 ? 0.6 + 0.4 * Math.sin((t / 0.35) * Math.PI / 2) : 1 - Math.pow((t - 0.35) / 0.65, 1.4);
      const w = Math.max(0.0008, lk.w * 0.5 * prof), th = 0.42;
      for (let s = 0; s < SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        pos.push(p[0] + S[0] * ca * w + Nn[0] * sa * w * th, p[1] + S[1] * ca * w + Nn[1] * sa * w * th, p[2] + S[2] * ca * w + Nn[2] * sa * w * th);
        const nn = norm(add(sc(S, ca * th), sc(Nn, sa))); nor.push(nn[0], nn[1], nn[2]);
        uv.push(s / SIDES, Math.min(1, t * (lk.glow ?? 1)));
        const c = [PAL.maehne, PAL.maehneHell, hex('#ffb02a'), hex('#ffe37a')], f = t * 3, i0 = Math.min(2, Math.floor(f)), u = f - i0;
        col.push(lin(c[i0][0] + (c[i0 + 1][0] - c[i0][0]) * u), lin(c[i0][1] + (c[i0 + 1][1] - c[i0][1]) * u), lin(c[i0][2] + (c[i0 + 1][2] - c[i0][2]) * u), 1);
        mi.push(...wi); mw.push(...ww);
      }
    }
    for (let r = 0; r < RINGS; r++) for (let s = 0; s < SIDES; s++) {
      const a = start + r * SIDES + s, b = start + r * SIDES + ((s + 1) % SIDES), c = a + SIDES, d = b + SIDES;
      ind.push(a, c, b, b, c, d);
    }
  }
  // (Die Blitz-Zeichnung ist Teil der Fellfarbe/Leucht-Textur des Körpers – siehe „Fell-Zeichnung“, kein eigenes Netz.)
  // Mundlinie (Nase → Mitte → Mundwinkel leicht nach oben): dünne dunkle Röhre auf der Schnauze, am Kopf-Knochen
  const proj = (p: V3): V3 => { let q = p; for (let it = 0; it < 4; it++) { const d = sdf(q[0], q[1], q[2]); const n = grad(q[0], q[1], q[2], [0, 0, 0]); q = add(q, sc(n, -d)); } const n = grad(q[0], q[1], q[2], [0, 0, 0]); return add(q, sc(n, 0.0015)); };
  const nose = PAL.nase;
  for (const s of [1, -1]) {
    const pts: V3[] = [h(0, -0.04, 0.26), h(0, -0.072, 0.26), h(s * 0.01, -0.09, 0.26), h(s * 0.03, -0.1, 0.24), h(s * 0.05, -0.096, 0.225), h(s * 0.062, -0.088, 0.21)].map(proj);
    const start = pos.length / 3, SEG = pts.length;
    for (let r = 0; r < SEG; r++) {
      const p = pts[r], q = pts[Math.min(SEG - 1, r + 1)], o = pts[Math.max(0, r - 1)];
      const T = norm([q[0] - o[0], q[1] - o[1], q[2] - o[2]]), up = grad(p[0], p[1], p[2], [0, 0, 0]), S = norm(cross(T, up)), Nn = norm(cross(S, T));
      const w = r === SEG - 1 ? 0.0012 : 0.0034;
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        pos.push(p[0] + (S[0] * ca + Nn[0] * sa) * w, p[1] + (S[1] * ca + Nn[1] * sa) * w, p[2] + (S[2] * ca + Nn[2] * sa) * w);
        const nn = norm(add(sc(S, ca), sc(Nn, sa))); nor.push(nn[0], nn[1], nn[2]); uv.push(k / SIDES, 0);
        col.push(lin(nose[0]), lin(nose[1]), lin(nose[2]), 1); mi.push(B.kopf, 0, 0, 0); mw.push(1, 0, 0, 0);
      }
    }
    for (let r = 0; r < SEG - 1; r++) for (let k = 0; k < SIDES; k++) {
      const a = start + r * SIDES + k, b = start + r * SIDES + ((k + 1) % SIDES); ind.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
    }
  }
  // Umlaufsinn prüfen wie beim Körper
  const P = pos, N = nor;
  for (let i = 0; i < ind.length; i += 3) {
    const a = ind[i], b = ind[i + 1], c = ind[i + 2];
    const ux = P[a * 3] - P[b * 3], uy = P[a * 3 + 1] - P[b * 3 + 1], uz = P[a * 3 + 2] - P[b * 3 + 2], wx = P[c * 3] - P[b * 3], wy = P[c * 3 + 1] - P[b * 3 + 1], wz = P[c * 3 + 2] - P[b * 3 + 2];
    const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
    if (fx * (N[a * 3] + N[b * 3]) + fy * (N[a * 3 + 1] + N[b * 3 + 1]) + fz * (N[a * 3 + 2] + N[b * 3 + 2]) < 0) { ind[i + 1] = c; ind[i + 2] = b; }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), uvs: new Float32Array(uv), colors: new Float32Array(col), indices: new Uint32Array(ind), mi: new Float32Array(mi), mw: new Float32Array(mw) };
}

let cache: { body: MeshData; glow: MeshData & { uvs: Float32Array }; ms: number } | null = null;
/** Form einmal berechnen und merken (dauert einige Zehntelsekunden) */
export function bletzForm() {
  if (!cache) { const t0 = performance.now(); const body = buildBody(); const glow = buildGlow(); cache = { body, glow, ms: performance.now() - t0 }; }
  return cache;
}
