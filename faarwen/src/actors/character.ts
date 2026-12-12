/**
 * Anime-Figuren (Passanten, Auftraggeber, Noor).
 *
 * Aufbau: EIN Körper-Netz (Kopf, Hals, Rumpf, Arme, Hände, Beine, Schuhe, alle Kleidungsvarianten) und je
 * Frisur ein Haar-Netz. Alle Figuren sind Thin-Instances dieser Netze; das Skelett bewegt der Shader
 * (src/render/chara.ts). Dazu dieselben Netze noch einmal als Outline (Inverted Hull).
 * → alle Figuren zusammen: Körper 2 + Frisuren je 2 (nur genutzte) + Schattenflecken 1 ≈ max. 17 Zeichenaufrufe.
 * Pro Bild werden nur Zahlen in vorbereitete Puffer geschrieben – keine Speicher-Allokation.
 */
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { Geo } from '../render/geo';
import type { Look } from '../render/toon';
import { CharGeo, charaMaterial, charaOutlineMaterial, B, S, BIT, STIL, type V3, type VA } from '../render/chara';

export type HairStyle = 'kurz' | 'lang' | 'tuch' | 'zopf' | 'noor' | 'glatze' | 'bob';
/** Oberteil: T-Shirt, Pulli (lange Ärmel), Jacke (über Shirt in Akzentfarbe), Kleid, Abaya (langes Gewand) */
export type TopKind = 'shirt' | 'pulli' | 'jacke' | 'kleid' | 'abaya';
/** Unterteil: Hose, kurze Hose, Rock (knielang), langer Rock */
export type BottomKind = 'hose' | 'kurz' | 'rock' | 'langrock';
export interface Look3 {
  skin: string; hair: string; top: string; pants: string; style: HairStyle; scale?: number; eye?: number;
  /** optional – fehlt etwas, wird es aus Frisur und Zufall sinnvoll ergänzt */
  topKind?: TopKind; bottom?: BottomKind; accent?: string; eyeColor?: string; kid?: boolean; build?: number; tights?: boolean; scarf?: boolean;
}
export interface Char {
  x: number; y: number; z: number; yaw: number; speed: number; phase: number; wave: number; visible: boolean;
  look: Look3; scale: number; id: number; sit?: number;
}

// ------------------------------------------------------------------------------------------------
// Geometrie (Ruhepose, Meter, Erwachsene ~1,72 m ≈ 5,8 Köpfe)
const HC: V3 = [0, 1.565, 0];
const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const TAU = Math.PI * 2;

/** Punkt auf der Kopfform: u = Winkel um die Hochachse (0 = vorn, +π/2 = rechts), v = 0 oben … π unten */
function headPt(u: number, v: number, s = 1, off = 0): V3 {
  const dx = Math.sin(v) * Math.sin(u), dy = Math.cos(v), dz = Math.sin(v) * Math.cos(u);
  const bot = Math.max(0, -dy), fr = sm(-0.35, 0.6, dz);
  const x = dx * 0.112 * (1 - 0.42 * bot ** 1.5 * (0.4 + 0.6 * fr)) * (1 + 0.04 * Math.max(0, dy));
  const y = dy * (dy > 0 ? 0.15 : 0.14 * (0.62 + 0.38 * fr));
  const z = dz * (dz > 0 ? 0.114 : 0.134) + 0.045 * bot * bot * fr;
  return [HC[0] + x * s + dx * off, HC[1] + y * s + dy * off, HC[2] + z * s + dz * off];
}
const A = (bone: number, w: number, slot: number, need = 0, col?: V3): VA => ({ bone, w, slot, need, col });

/** Rotationskörper entlang y: Ringe (y, rx, rz, oz, Attribute). mod(angle, ring) verändert den Radius (Falten). */
interface Ring { y: number; rx: number; rz: number; oz?: number; x?: number; a: VA }
function lathe(g: CharGeo, rings: Ring[], cols: number, mod?: (ang: number, r: number) => number) {
  g.grid(rings.length, cols, true, (r, c) => {
    const R = rings[r], ang = c / cols * TAU, k = mod ? mod(ang, r) : 1;
    return { p: [(R.x ?? 0) + Math.sin(ang) * R.rx * k, R.y, (R.oz ?? 0) + Math.cos(ang) * R.rz * k], a: R.a };
  }, r => [rings[r].x ?? 0, rings[r].y, rings[r].oz ?? 0]);
}
function ellipsoid(g: CharGeo, c: V3, r: V3, rows: number, cols: number, a: VA, deform?: (p: V3) => V3) {
  g.grid(rows + 1, cols, true, (i, j) => {
    const v = i / rows * Math.PI, u = j / cols * TAU;
    let p: V3 = [c[0] + Math.sin(v) * Math.sin(u) * r[0], c[1] + Math.cos(v) * r[1], c[2] + Math.sin(v) * Math.cos(u) * r[2]];
    if (deform) p = deform(p);
    return { p, a };
  }, () => c);
}
/** Haarsträhne als Keil (rautenförmiger Querschnitt), entlang einer Bezierkurve, zur Spitze schmaler */
function strand(g: CharGeo, p0: V3, p1: V3, p2: V3, w0: number, th: number, soft: number, slot: number = S.haar, taper = 1, rings = 4) {
  const pts: V3[] = [], fr: { b: V3; o: V3 }[] = [];
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1), it = 1 - t;
    const P: V3 = [it * it * p0[0] + 2 * it * t * p1[0] + t * t * p2[0], it * it * p0[1] + 2 * it * t * p1[1] + t * t * p2[1], it * it * p0[2] + 2 * it * t * p1[2] + t * t * p2[2]];
    const T = norm([2 * it * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]), 2 * it * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]), 2 * it * (p1[2] - p0[2]) + 2 * t * (p2[2] - p1[2])]);
    const ax: V3 = [0, Math.min(P[1], HC[1]), 0];
    let O = norm([P[0] - ax[0], P[1] - ax[1], P[2] - ax[2]]);
    const Bv = norm(cross(T, O)); const O2 = norm(cross(Bv, T)); if (dot(O2, O) < 0) O = [-O2[0], -O2[1], -O2[2]]; else O = O2;
    pts.push(P); fr.push({ b: Bv, o: O });
  }
  g.grid(rings, 4, true, (r, c) => {
    const t = r / (rings - 1), w = w0 * Math.pow(Math.max(0, 1 - t * taper), 0.8) + 0.0015, h = th * (1 - 0.6 * t) + 0.001;
    const P = pts[r], { b, o } = fr[r];
    const k = c === 0 ? [w, 0] : c === 1 ? [0, h] : c === 2 ? [-w, 0] : [0, -h * 0.35];
    const p: V3 = [P[0] + b[0] * k[0] + o[0] * k[1], P[1] + b[1] * k[0] + o[1] * k[1], P[2] + b[2] * k[0] + o[2] * k[1]];
    return { p, a: soft > 0 ? A(B.haar, soft * Math.pow(t, 1.3), slot) : A(B.kopf, 1, slot) };
  }, r => pts[r]);
}
const norm = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function bodyGeo(): CharGeo {
  const g = new CharGeo();
  // Kopf
  g.grid(11, 16, true, (r, c) => ({ p: headPt(c / 16 * TAU, r / 10 * Math.PI), a: A(B.kopf, 1, S.haut) }), () => HC);
  for (const s of [-1, 1]) ellipsoid(g, [s * 0.106, 1.548, -0.014], [0.016, 0.03, 0.022], 3, 5, A(B.kopf, 1, S.haut));
  // Hals (oben etwas dunkler: Schatten unterm Kinn)
  lathe(g, [
    { y: 1.36, rx: 0.044, rz: 0.044, oz: -0.008, a: A(B.kopf, 0, S.haut) },
    { y: 1.42, rx: 0.042, rz: 0.042, oz: -0.008, a: A(B.kopf, 0.1, S.haut, 0, [0.97, 0.95, 0.95]) },
    { y: 1.47, rx: 0.039, rz: 0.039, oz: -0.01, a: A(B.kopf, 0.6, S.haut, 0, [0.88, 0.84, 0.86]) },
    { y: 1.52, rx: 0.037, rz: 0.037, oz: -0.01, a: A(B.kopf, 1, S.haut, 0, [0.88, 0.84, 0.86]) },
    { y: 1.53, rx: 0, rz: 0, oz: -0.01, a: A(B.kopf, 1, S.haut) },
  ], 8);
  // Rumpf: Becken (Hosenfarbe) + Oberkörper (Shirt), Naht an der Taille
  const P0 = (w: number) => A(B.becken, w, S.rock), T1 = (w: number) => A(B.brust, w, S.rumpf);
  lathe(g, [
    { y: 0.8, rx: 0.02, rz: 0.02, a: P0(1) },
    { y: 0.85, rx: 0.135, rz: 0.095, oz: -0.005, a: P0(1) },
    { y: 0.92, rx: 0.152, rz: 0.104, oz: -0.012, a: P0(1) },
    { y: 1.01, rx: 0.134, rz: 0.093, oz: -0.004, a: P0(1) },
    { y: 1.01, rx: 0.134, rz: 0.093, oz: -0.004, a: T1(0.15) },
    { y: 1.06, rx: 0.122, rz: 0.087, oz: 0, a: T1(0.3) },
    { y: 1.14, rx: 0.13, rz: 0.092, oz: 0.008, a: T1(0.7) },
    { y: 1.22, rx: 0.146, rz: 0.1, oz: 0.014, a: T1(1) },
    { y: 1.3, rx: 0.157, rz: 0.097, oz: 0.008, a: T1(1) },
    { y: 1.355, rx: 0.152, rz: 0.087, oz: -0.004, a: T1(1) },
    { y: 1.395, rx: 0.11, rz: 0.072, oz: -0.008, a: T1(1) },
    { y: 1.42, rx: 0.06, rz: 0.05, oz: -0.008, a: T1(1) },
    { y: 1.425, rx: 0, rz: 0, oz: -0.008, a: T1(1) },
  ], 12);
  // Jacke (Bit jacke): etwas größere Hülle mit Stehkragen + Shirt-Ausschnitt in Akzentfarbe
  const J = (b: number, w: number) => A(b, w, S.oben, BIT.jacke + 1);
  const jr: Ring[] = [
    { y: 0.875, rx: 0.12, rz: 0.085, oz: -0.012, a: J(B.becken, 1) },
    { y: 0.865, rx: 0.163, rz: 0.114, oz: -0.012, a: J(B.becken, 1) },
    { y: 1.14, rx: 0.144, rz: 0.104, oz: 0.008, a: J(B.brust, 0.7) },
    { y: 1.22, rx: 0.159, rz: 0.112, oz: 0.014, a: J(B.brust, 1) },
    { y: 1.3, rx: 0.169, rz: 0.108, oz: 0.008, a: J(B.brust, 1) },
    { y: 1.355, rx: 0.165, rz: 0.098, oz: -0.004, a: J(B.brust, 1) },
    { y: 1.395, rx: 0.12, rz: 0.083, oz: -0.008, a: J(B.brust, 1) },
    { y: 1.425, rx: 0.074, rz: 0.066, oz: -0.008, a: J(B.brust, 1) },
    { y: 1.445, rx: 0.07, rz: 0.062, oz: -0.01, a: J(B.brust, 1) },
    { y: 1.44, rx: 0.05, rz: 0.045, oz: -0.01, a: J(B.brust, 1) },
  ];
  lathe(g, jr, 10);
  // Ausschnitt (V) vor der Jacke
  const front = (x: number, y: number) => {
    let i = 3; while (i < jr.length - 2 && jr[i + 1].y < y) i++;
    const a = jr[i], b = jr[i + 1], t = Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)));
    const rx = lerp(a.rx, b.rx, t), rz = lerp(a.rz, b.rz, t), oz = lerp(a.oz ?? 0, b.oz ?? 0, t);
    return oz + rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2)) + 0.0035;
  };
  g.grid(5, 3, false, (r, c) => {
    const y = lerp(1.425, 1.2, r / 4), hw = lerp(0.05, 0.004, r / 4), x = (c - 1) * hw;
    return { p: [x, y, front(x, y)], a: A(B.brust, 1, S.akzent, BIT.jacke + 1) };
  }, (r) => [0, lerp(1.425, 1.2, r / 4), 0]);
  // Schal (Bit schal)
  g.grid(10, 4, true, (r, c) => {
    const a = r / 9 * TAU, b = c / 4 * TAU, R = 0.072 + Math.cos(b) * 0.026;
    return { p: [Math.sin(a) * R * 1.1, 1.405 + Math.sin(b) * 0.026, -0.008 + Math.cos(a) * R], a: A(B.brust, 1, S.akzent, BIT.schal + 1) };
  }, (r) => { const a = r / 9 * TAU; return [Math.sin(a) * 0.072 * 1.1, 1.405, -0.008 + Math.cos(a) * 0.072]; });
  lathe(g, [
    { y: 1.4, rx: 0.0, rz: 0.0, x: 0.045, oz: 0.085, a: A(B.brust, 1, S.akzent, BIT.schal + 1) },
    { y: 1.39, rx: 0.024, rz: 0.012, x: 0.045, oz: 0.088, a: A(B.brust, 1, S.akzent, BIT.schal + 1) },
    { y: 1.25, rx: 0.026, rz: 0.012, x: 0.05, oz: 0.112, a: A(B.brust, 1, S.akzent, BIT.schal + 1) },
    { y: 1.24, rx: 0.0, rz: 0.0, x: 0.05, oz: 0.112, a: A(B.brust, 1, S.akzent, BIT.schal + 1) },
  ], 4);
  // Arme, Ärmel, Hände
  for (const s of [-1, 1]) {
    const ua = s < 0 ? B.oaL : B.oaR, fa = s < 0 ? B.uaL : B.uaR;
    const ax = (y: number) => y > 1.105 ? lerp(0.195, 0.175, (y - 1.105) / 0.27) : lerp(0.212, 0.195, (y - 0.875) / 0.23);
    const ring = (y: number, r: number, a: VA): Ring => ({ y, rx: r, rz: r * 0.95, x: s * ax(y), a });
    lathe(g, [
      ring(1.42, 0, A(ua, 0.5, S.arm)), ring(1.38, 0.047, A(ua, 0.8, S.arm)),
      ring(1.3, 0.046, A(ua, 1, S.arm)), ring(1.2, 0.041, A(ua, 1, S.arm)), ring(1.13, 0.037, A(ua, 1, S.arm)),
      ring(1.105, 0.035, A(fa, 0.5, S.arm)), ring(1.07, 0.036, A(fa, 1, S.arm)), ring(0.98, 0.033, A(fa, 1, S.arm)),
      ring(0.885, 0.026, A(fa, 1, S.arm)), ring(0.865, 0, A(fa, 1, S.arm)),
    ], 7);
    // kurzer Ärmel (immer; bei Langarm gleiche Farbe wie der Arm)
    lathe(g, [
      ring(1.425, 0, A(ua, 0.6, S.oben)), ring(1.41, 0.038, A(ua, 0.6, S.oben)), ring(1.38, 0.053, A(ua, 0.8, S.oben)),
      ring(1.3, 0.053, A(ua, 1, S.oben)), ring(1.235, 0.051, A(ua, 1, S.oben)), ring(1.228, 0.044, A(ua, 1, S.oben)), ring(1.245, 0.036, A(ua, 1, S.oben)),
    ], 7);
    const wx = s * 0.212;
    ellipsoid(g, [wx + s * 0.003, 0.82, 0.006], [0.022, 0.05, 0.035], 4, 6, A(fa, 1, S.haut));
    ellipsoid(g, [wx - s * 0.012, 0.835, 0.03], [0.012, 0.026, 0.012], 2, 4, A(fa, 1, S.haut));
  }
  // Beine + Schuhe
  for (const s of [-1, 1]) {
    const th = s < 0 ? B.osL : B.osR, sh = s < 0 ? B.usL : B.usR, x = s * 0.088;
    const ring = (y: number, r: number, a: VA, oz = 0): Ring => ({ y, rx: r, rz: r * 1.02, x: x + s * (y < 0.48 ? 0.002 : 0), oz, a });
    lathe(g, [
      ring(0.95, 0, A(th, 0.5, S.oberschenkel)), ring(0.93, 0.06, A(th, 0.6, S.oberschenkel)), ring(0.86, 0.074, A(th, 1, S.oberschenkel)),
      ring(0.7, 0.066, A(th, 1, S.oberschenkel)), ring(0.53, 0.05, A(th, 1, S.oberschenkel)),
      ring(0.53, 0.05, A(th, 1, S.unterschenkel)), ring(0.48, 0.046, A(sh, 0.5, S.unterschenkel)), ring(0.42, 0.049, A(sh, 1, S.unterschenkel), -0.004),
      ring(0.33, 0.051, A(sh, 1, S.unterschenkel), -0.008), ring(0.22, 0.04, A(sh, 1, S.unterschenkel), -0.004), ring(0.09, 0.031, A(sh, 1, S.unterschenkel)),
      ring(0.065, 0, A(sh, 1, S.unterschenkel)),
    ], 7);
    ellipsoid(g, [x + s * 0.004, 0.046, 0.03], [0.044, 0.05, 0.105], 4, 6, A(sh, 1, S.schuh), p => [p[0], Math.max(p[1], 0.004), p[2]]);
  }
  // Röcke / Kleider: Falten über den Radius, federn mit den Beinen
  const pleat = (n: number) => (ang: number, r: number) => 1 + 0.05 * Math.abs(Math.sin(ang * 7)) * Math.max(0, r - 1) / n;
  const RK = (w: number, need: number, col?: V3) => A(B.rock, w, S.rock, need, col);
  lathe(g, [
    { y: 1.035, rx: 0.126, rz: 0.09, a: RK(0, BIT.rock + 1) },
    { y: 0.97, rx: 0.156, rz: 0.108, oz: -0.01, a: RK(0.1, BIT.rock + 1) },
    { y: 0.85, rx: 0.19, rz: 0.145, a: RK(0.35, BIT.rock + 1) },
    { y: 0.7, rx: 0.23, rz: 0.18, oz: 0.01, a: RK(0.7, BIT.rock + 1) },
    { y: 0.56, rx: 0.255, rz: 0.2, oz: 0.015, a: RK(1, BIT.rock + 1) },
    { y: 0.552, rx: 0.236, rz: 0.182, oz: 0.015, a: RK(1, BIT.rock + 1, [0.8, 0.8, 0.85]) },
    { y: 0.57, rx: 0.2, rz: 0.15, oz: 0.015, a: RK(1, BIT.rock + 1, [0.6, 0.6, 0.65]) },
  ], 10, pleat(4));
  lathe(g, [
    { y: 1.035, rx: 0.126, rz: 0.09, a: RK(0, BIT.langrock + 1) },
    { y: 0.97, rx: 0.156, rz: 0.108, oz: -0.01, a: RK(0.08, BIT.langrock + 1) },
    { y: 0.8, rx: 0.195, rz: 0.15, a: RK(0.25, BIT.langrock + 1) },
    { y: 0.45, rx: 0.235, rz: 0.195, oz: 0.012, a: RK(0.6, BIT.langrock + 1) },
    { y: 0.1, rx: 0.28, rz: 0.24, oz: 0.02, a: RK(1, BIT.langrock + 1) },
    { y: 0.092, rx: 0.262, rz: 0.222, oz: 0.02, a: RK(1, BIT.langrock + 1, [0.8, 0.8, 0.85]) },
    { y: 0.11, rx: 0.22, rz: 0.18, oz: 0.02, a: RK(1, BIT.langrock + 1, [0.6, 0.6, 0.65]) },
  ], 10, pleat(4));
  return g;
}

/** Fern-Figur (ab ~10 m): ein Netz mit allem, Frisur auf den Kopf gemalt + wenige Frisur-Teile; ca. 700 Dreiecke */
function bodyLoGeo(): CharGeo {
  const g = new CharGeo();
  g.grid(7, 9, true, (r, c) => ({ p: headPt(c / 9 * TAU, r / 6 * Math.PI, 1.03), a: A(B.kopf, 1, S.kopfFern) }), () => HC);
  const P0 = (w: number) => A(B.becken, w, S.rock), T1 = (w: number) => A(B.brust, w, S.oben);
  lathe(g, [
    { y: 0.8, rx: 0.02, rz: 0.02, a: P0(1) },
    { y: 0.93, rx: 0.153, rz: 0.105, oz: -0.012, a: P0(1) },
    { y: 1.01, rx: 0.134, rz: 0.093, oz: -0.004, a: P0(1) },
    { y: 1.01, rx: 0.134, rz: 0.093, oz: -0.004, a: T1(0.15) },
    { y: 1.14, rx: 0.13, rz: 0.092, oz: 0.008, a: T1(0.7) },
    { y: 1.3, rx: 0.157, rz: 0.097, oz: 0.008, a: T1(1) },
    { y: 1.39, rx: 0.12, rz: 0.075, oz: -0.008, a: T1(1) },
    { y: 1.44, rx: 0.04, rz: 0.04, oz: -0.008, a: A(B.kopf, 0.5, S.haut) },
    { y: 1.5, rx: 0.0, rz: 0.0, oz: -0.008, a: A(B.kopf, 1, S.haut) },
  ], 8);
  for (const s of [-1, 1]) {
    const ua = s < 0 ? B.oaL : B.oaR, fa = s < 0 ? B.uaL : B.uaR;
    const ax = (y: number) => y > 1.105 ? lerp(0.195, 0.175, (y - 1.105) / 0.27) : lerp(0.212, 0.195, (y - 0.875) / 0.23);
    const ring = (y: number, r: number, a: VA): Ring => ({ y, rx: r, rz: r * 0.95, x: s * ax(y), a });
    lathe(g, [
      ring(1.43, 0, A(ua, 0.6, S.oben)), ring(1.385, 0.054, A(ua, 0.8, S.oben)), ring(1.24, 0.05, A(ua, 1, S.oben)),
      ring(1.24, 0.042, A(ua, 1, S.arm)), ring(1.105, 0.036, A(fa, 0.5, S.arm)), ring(0.9, 0.028, A(fa, 1, S.arm)),
      ring(0.9, 0.028, A(fa, 1, S.haut)), ring(0.82, 0.032, A(fa, 1, S.haut)), ring(0.77, 0, A(fa, 1, S.haut)),
    ], 5);
  }
  for (const s of [-1, 1]) {
    const th = s < 0 ? B.osL : B.osR, sh = s < 0 ? B.usL : B.usR, x = s * 0.088;
    const ring = (y: number, r: number, a: VA, oz = 0): Ring => ({ y, rx: r, rz: r, x, oz, a });
    lathe(g, [
      ring(0.95, 0, A(th, 0.5, S.oberschenkel)), ring(0.87, 0.073, A(th, 1, S.oberschenkel)), ring(0.53, 0.05, A(th, 1, S.oberschenkel)),
      ring(0.53, 0.05, A(th, 1, S.unterschenkel)), ring(0.48, 0.046, A(sh, 0.5, S.unterschenkel)), ring(0.33, 0.05, A(sh, 1, S.unterschenkel), -0.008),
      ring(0.1, 0.032, A(sh, 1, S.unterschenkel)), ring(0.1, 0.045, A(sh, 1, S.schuh), 0.02), ring(0.02, 0.05, A(sh, 1, S.schuh), 0.04), ring(0.0, 0.0, A(sh, 1, S.schuh), 0.04),
    ], 5);
  }
  const RK = (w: number, need: number) => A(B.rock, w, S.rock, need);
  lathe(g, [
    { y: 1.035, rx: 0.126, rz: 0.09, a: RK(0, BIT.rock + 1) }, { y: 0.85, rx: 0.19, rz: 0.145, a: RK(0.35, BIT.rock + 1) },
    { y: 0.56, rx: 0.25, rz: 0.2, oz: 0.015, a: RK(1, BIT.rock + 1) },
  ], 8);
  lathe(g, [
    { y: 1.035, rx: 0.126, rz: 0.09, a: RK(0, BIT.langrock + 1) }, { y: 0.8, rx: 0.195, rz: 0.15, a: RK(0.25, BIT.langrock + 1) },
    { y: 0.4, rx: 0.24, rz: 0.2, oz: 0.01, a: RK(0.6, BIT.langrock + 1) }, { y: 0.1, rx: 0.28, rz: 0.24, oz: 0.02, a: RK(1, BIT.langrock + 1) },
  ], 8);
  // Frisur-Teile: lange Haare (Lang/Noor), Pferdeschwanz, Kopftuch-Überwurf
  g.grid(3, 4, false, (r, c) => {
    const u = Math.PI - 1.1 + c / 3 * 2.2, t = r / 2, a = headPt(u, 1.0, 1.08), b: V3 = [Math.sin(u) * 0.16, 1.05, Math.cos(u) * 0.05 - 0.15];
    return { p: [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t) - Math.sin(t * Math.PI) * 0.03], a: A(B.haar, t * 0.85, S.haar, 30) };
  }, (r, c) => { const u = Math.PI - 1.1 + c / 3 * 2.2; return [Math.sin(u) * 0.02, lerp(1.6, 1.05, r / 2), 0]; });
  lathe(g, [
    { y: 1.7, rx: 0, rz: 0, oz: -0.15, a: A(B.haar, 0, S.haar, STIL + 3) }, { y: 1.67, rx: 0.035, rz: 0.03, oz: -0.17, a: A(B.haar, 0.2, S.haar, STIL + 3) },
    { y: 1.45, rx: 0.035, rz: 0.03, oz: -0.24, a: A(B.haar, 0.7, S.haar, STIL + 3) }, { y: 1.3, rx: 0, rz: 0, oz: -0.24, a: A(B.haar, 0.9, S.haar, STIL + 3) },
  ], 3);
  lathe(g, [
    { y: 1.5, rx: 0.115, rz: 0.12, oz: 0.0, a: A(B.kopf, 0.8, S.tuch, STIL + 2) }, { y: 1.41, rx: 0.17, rz: 0.13, oz: 0.01, a: A(B.kopf, 0.3, S.tuch, STIL + 2) },
    { y: 1.335, rx: 0.245, rz: 0.16, oz: 0.012, a: A(B.kopf, 0, S.tuch, STIL + 2, [0.85, 0.85, 0.88]) },
  ], 8);
  return g;
}

// ---- Frisuren ----
function capGeo(g: CharGeo, vmax: (u: number) => number, s = 1.07, slot: number = S.haar) {
  g.grid(6, 16, true, (r, c) => { const u = c / 16 * TAU; return { p: headPt(u, r / 5 * vmax(u), s, 0.006), a: A(B.kopf, 1, slot) }; }, () => HC);
}
const hairline = (front: number, sideV: number, back: number) => (u: number) => { const k = (1 - Math.cos(u)) / 2; return k < 0.5 ? lerp(front, sideV, k * 2) : lerp(sideV, back, (k - 0.5) * 2); };
function bangs(g: CharGeo, n: number, spread: number, sweep: number, tipV: number, w0: number, taper = 1, len = 1.12) {
  for (let i = 0; i < n; i++) {
    const u = -spread + i * (2 * spread / (n - 1));
    strand(g, headPt(u * 0.45 + sweep * 0.5, 0.22, 1.04), headPt(u * 0.95 + sweep * 0.3, 0.8, 1.17), headPt(u * 1.06 - sweep * 0.3, tipV + 0.05 * Math.cos(i * 2.1), len), w0, 0.016, 0, S.haar, taper);
  }
}
function hairGeo(style: HairStyle): CharGeo {
  const g = new CharGeo();
  switch (style) {
    case 'kurz': {
      capGeo(g, hairline(0.6, 1.45, 2.2));
      bangs(g, 7, 0.8, 0.15, 1.12, 0.036);
      for (const s of [-1, 1]) for (const u of [1.3, 1.75]) strand(g, headPt(s * u, 0.55, 1.05), headPt(s * u, 1.15, 1.16), headPt(s * (u + 0.12), 1.62, 1.13), 0.03, 0.018, 0);
      for (let i = 0; i < 7; i++) { const u = Math.PI - 1.2 + i * 0.4; strand(g, headPt(u, 0.5, 1.05), headPt(u, 1.45, 1.17), headPt(u, 2.2, 1.16), 0.034, 0.02, 0); }
      for (const u of [-0.5, 0, 0.5]) strand(g, headPt(Math.PI + u, 0.12, 1.0), headPt(Math.PI + u, 0.5, 1.2), headPt(Math.PI + u * 1.3, 0.95, 1.26), 0.03, 0.02, 0);
      break;
    }
    case 'lang': case 'noor': {
      const noor = style === 'noor';
      capGeo(g, hairline(0.55, 1.5, 2.3));
      bangs(g, noor ? 7 : 8, 0.85, noor ? 0.35 : 0, 1.3, 0.04);
      for (const s of [-1, 1]) {
        strand(g, headPt(s * 0.95, 0.7, 1.06), headPt(s * 1.25, 1.7, 1.16), [s * 0.13, noor ? 1.22 : 1.32, noor ? 0.09 : 0.095], 0.045, 0.016, 0.5, S.haar, 0.85);
        strand(g, headPt(s * 1.35, 0.8, 1.06), headPt(s * 1.5, 1.8, 1.18), [s * 0.165, noor ? 1.2 : 1.3, 0.02], 0.05, 0.02, 0.55, S.haar, 0.8);
      }
      const n = noor ? 9 : 8, yEnd = noor ? 0.98 : 1.1;
      for (let i = 0; i < n; i++) {
        const u = Math.PI - 1.3 + i * (2.6 / (n - 1));
        strand(g, headPt(u, 0.55, 1.05), headPt(u, 1.9, 1.22), [Math.sin(u) * 0.17, yEnd + 0.03 * Math.cos(i * 1.7), Math.cos(u) * 0.06 - 0.155], 0.048, 0.022, 0.85, S.haar, 0.75);
      }
      if (noor) {
        strand(g, [0.0, 1.715, 0.0], [0.02, 1.8, 0.02], [0.0, 1.77, 0.07], 0.012, 0.008, 0.2);     // Ahoge
        // Prisma-Spange (rosa + türkis) rechts über dem Ohr
        const c = headPt(1.2, 0.95, 1.16);
        ellipsoid(g, [c[0], c[1] + 0.012, c[2]], [0.012, 0.022, 0.012], 2, 4, A(B.kopf, 1, S.fest, 0, [1, 0.42, 0.84]));
        ellipsoid(g, [c[0] + 0.004, c[1] - 0.016, c[2] + 0.018], [0.011, 0.02, 0.011], 2, 4, A(B.kopf, 1, S.fest, 0, [0.42, 0.86, 1]));
      }
      break;
    }
    case 'zopf': {
      capGeo(g, hairline(0.6, 1.45, 2.25), 1.055);
      bangs(g, 6, 0.7, 0.3, 1.2, 0.038);
      for (const s of [-1, 1]) strand(g, headPt(s * 1.15, 0.8, 1.05), headPt(s * 1.3, 1.5, 1.12), headPt(s * 1.25, 2.05, 1.14), 0.018, 0.012, 0.3);
      ellipsoid(g, [0, 1.675, -0.148], [0.03, 0.03, 0.022], 4, 8, A(B.kopf, 1, S.akzent));
      for (const dx of [-0.026, 0, 0.026]) strand(g, [dx, 1.68, -0.15], [dx * 1.5, 1.67, -0.28], [dx * 0.5, 1.3, -0.22], 0.04, 0.026, 0.9, S.haar, 0.85, 5);
      break;
    }
    case 'bob': {
      capGeo(g, hairline(0.6, 1.5, 2.2));
      bangs(g, 9, 0.9, 0, 1.3, 0.034, 0.45);
      for (let i = 0; i < 12; i++) {
        const u = 0.95 + i * ((TAU - 1.9) / 11);
        strand(g, headPt(u, 0.65, 1.05), headPt(u, 1.6, 1.22), [Math.sin(u) * 0.152, 1.44, Math.cos(u) * 0.145 - 0.012], 0.045, 0.02, 0.3, S.haar, 0.45);
      }
      break;
    }
    case 'tuch': {
      // Kopftuch: Hülle um Kopf und Hals, Gesicht frei, fällt auf die Schultern
      const rows = 12, cols = 18, sHead = 0.68, vEnd = 2.75;
      const ofs = (u: number) => { let a = u; if (a > Math.PI) a -= TAU; return a; };
      g.grid(rows, cols, true, (r, c) => {
        const s = r / (rows - 1), u = c / cols * TAU;
        if (s <= sHead) return { p: headPt(u, s / sHead * vEnd, 1.13, 0.012), a: A(B.kopf, 1, S.tuch) };
        const t = (s - sHead) / (1 - sHead), a = headPt(u, vEnd, 1.13, 0.012), b: V3 = [Math.sin(u) * 0.245, 1.335, Math.cos(u) * 0.16 + 0.012];
        const bulge = Math.sin(t * Math.PI) * 0.012;
        return { p: [lerp(a[0], b[0], t) + Math.sin(u) * bulge, lerp(a[1], b[1], t), lerp(a[2], b[2], t) + Math.cos(u) * bulge], a: A(B.kopf, 1 - t, S.tuch, 0, t > 0.99 ? [0.85, 0.85, 0.88] : undefined) };
      }, (r) => [0, r / (rows - 1) <= sHead ? HC[1] : 1.38, 0], (r, c) => {
        const u = (c + 0.5) / cols * TAU, v0 = r / (rows - 1) / sHead * vEnd, v1 = (r + 1) / (rows - 1) / sHead * vEnd;
        return Math.abs(ofs(u)) < 0.95 && v0 >= 0.62 && v1 <= 2.6;
      });
      break;
    }
    case 'glatze': {
      g.grid(4, 12, false, (r, c) => ({ p: headPt(1.3 + c / 11 * (TAU - 2.6), 1.35 + r / 3 * 0.75, 1.03, 0.005), a: A(B.kopf, 1, S.haar) }), () => HC);
      break;
    }
  }
  return g;
}

// ------------------------------------------------------------------------------------------------
const BLOB_VS = `precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
uniform mat4 viewProjection; varying vec2 vP;
void main(){
#include<instancesVertex>
  vP = position.xz; gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
}`;
const BLOB_FS = `precision highp float; varying vec2 vP; void main(){ float r = dot(vP, vP); gl_FragColor = vec4(0.05, 0.04, 0.12, 0.32 * clamp(1.0 - r, 0.0, 1.0)); }`;
Effect.ShadersStore.blobVertexShader = BLOB_VS; Effect.ShadersStore.blobFragmentShader = BLOB_FS;

export function blobMaterial(scene: Scene) {
  const m = new ShaderMaterial('schatten', scene, { vertex: 'blob', fragment: 'blob' }, { attributes: ['position'], uniforms: ['world', 'viewProjection'], needAlphaBlending: true });
  m.disableDepthWrite = true; m.backFaceCulling = false; return m;
}
export function discMesh(scene: Scene): Mesh {
  const g = new Geo(); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, b = (i + 1) / 12 * Math.PI * 2; g.poly([[0, 0, 0], [Math.cos(b), 0, Math.sin(b)], [Math.cos(a), 0, Math.sin(a)]], [0, 0, 0, 0]); }
  return g.build('scheibe', scene);
}

const STYLES: HairStyle[] = ['kurz', 'lang', 'tuch', 'zopf', 'noor', 'bob', 'glatze'];
const EYES = ['#5a3820', '#6a4426', '#3f6f9e', '#4c7a46', '#8a6a2a', '#4a4a5c', '#2f7f8a'];

/** Ein Satz Puffer für ein Netz (Fläche + Outline teilen sich die Arrays) */
class Batch {
  m: Float32Array; c1: Float32Array; c2: Float32Array; a1: Float32Array; a2: Float32Array; n = 0;
  constructor(public mesh: Mesh, public line: Mesh | null, cap: number) {
    this.m = new Float32Array(cap * 16); this.c1 = new Float32Array(cap * 4); this.c2 = new Float32Array(cap * 4); this.a1 = new Float32Array(cap * 4); this.a2 = new Float32Array(cap * 4);
    for (const x of line ? [mesh, line] : [mesh]) {
      x.thinInstanceSetBuffer('matrix', this.m, 16, false); x.thinInstanceSetBuffer('iCol', this.c1, 4, false); x.thinInstanceSetBuffer('iCol2', this.c2, 4, false);
      x.thinInstanceSetBuffer('iAnim', this.a1, 4, false); x.thinInstanceSetBuffer('iAnim2', this.a2, 4, false);
      x.thinInstanceCount = 0; x.isVisible = false; x.isPickable = false; x.alwaysSelectAsActiveMesh = true;
    }
  }
  flush(outline: boolean) {
    this.show(this.mesh, this.n > 0);
    if (this.line) this.show(this.line, this.n > 0 && outline);
  }
  private show(x: Mesh, on: boolean) {
    x.isVisible = on; x.thinInstanceCount = on ? this.n : 0;
    if (on) { x.thinInstanceBufferUpdated('matrix'); x.thinInstanceBufferUpdated('iCol'); x.thinInstanceBufferUpdated('iCol2'); x.thinInstanceBufferUpdated('iAnim'); x.thinInstanceBufferUpdated('iAnim2'); }
  }
}

/** Detailstufen: nah (volle Figur + Umriss), mittel (einfache Figur + Umriss), fern (einfache Figur) */
export const LOD_NEAR = 10, LOD_LINE = 25, MAX_NEAR = 3;

export class Crowd {
  chars: Char[] = [];
  /** Dreiecke pro Netz (für Messungen) */
  readonly tris: Record<string, number> = {};
  private body: Batch; private hair: Batch[] = []; private mid: Batch; private far: Batch;
  private blob: Mesh; private blobM: Float32Array;
  // pro Figur (12 Werte): gehen, laufen, winken, Maske, Frisur, –, Kind, Körperbau, Seed, Augenfarbe, Akzent
  private st: Float32Array;
  private colCache = new Map<string, number>();
  private mat: ShaderMaterial; private lineMat: ShaderMaterial;
  private outline: boolean; private nearD = new Float32Array(MAX_NEAR);
  constructor(private scene: Scene, look: Look, private cap = 80, outline = true) {
    this.outline = outline;
    this.mat = charaMaterial(scene, look); this.lineMat = charaOutlineMaterial(scene, look);
    const mk = (g: CharGeo, name: string, line = true) => {
      const m = g.build('figur-' + name, scene); m.material = this.mat;
      let l: Mesh | null = null; if (line) { l = m.clone('linie-' + name); l.material = this.lineMat; }
      this.tris[name] = g.tris;
      return new Batch(m, l, cap);
    };
    this.body = mk(bodyGeo(), 'koerper');
    for (const s of STYLES) this.hair.push(mk(hairGeo(s), s));
    const lo = bodyLoGeo();
    this.mid = mk(lo, 'mittel'); this.far = mk(lo, 'fern', false);
    this.st = new Float32Array(cap * 12);
    this.blob = discMesh(scene); this.blob.material = blobMaterial(scene); this.blob.alwaysSelectAsActiveMesh = true; this.blob.isPickable = false;
    this.blobM = new Float32Array(cap * 16); this.blob.thinInstanceSetBuffer('matrix', this.blobM, 16, false); this.blob.thinInstanceCount = 0;
  }
  add(look: Look3, x = 0, y = 0, z = 0): Char {
    const id = this.chars.length;
    const c: Char = { x, y, z, yaw: 0, speed: 0, phase: Math.random() * 10, wave: 0, visible: true, look, scale: look.scale ?? (look.kid ? 0.7 : 1), id };
    this.chars.push(c);
    if (id < this.cap) this.prepare(c);
    return c;
  }
  /** Kleidung, Körperbau usw. einmal festlegen (fehlende Angaben sinnvoll ergänzen) */
  private prepare(c: Char) {
    const L = c.look, seed = hash(c.id * 7.31 + L.skin.charCodeAt(2) + L.top.charCodeAt(3));
    const r = (k: number) => hash(seed * 13.7 + k);
    const fem = L.style !== 'kurz' && L.style !== 'glatze';
    let top = L.topKind, bot = L.bottom;
    if (L.style === 'noor') { top ??= 'jacke'; bot ??= 'rock'; }
    if (!top) top = L.style === 'tuch' ? (r(1) < 0.5 ? 'abaya' : 'pulli') : fem ? (['shirt', 'pulli', 'jacke', 'kleid', 'shirt'] as TopKind[])[Math.floor(r(1) * 5)] : (['shirt', 'jacke', 'pulli', 'shirt'] as TopKind[])[Math.floor(r(1) * 4)];
    if (!bot) bot = L.style === 'tuch' ? 'langrock' : fem ? (['rock', 'hose', 'langrock', 'hose'] as BottomKind[])[Math.floor(r(2) * 4)] : (r(2) < 0.2 ? 'kurz' : 'hose');
    let m = 0;
    const set = (b: number) => { m |= 1 << b; };
    if (top === 'pulli') set(BIT.langarm);
    if (top === 'jacke') { set(BIT.langarm); set(BIT.jacke); }
    if (top === 'kleid') { set(BIT.kleid); if (bot !== 'langrock') bot = 'rock'; }
    if (top === 'abaya') { set(BIT.langarm); set(BIT.kleid); bot = 'langrock'; }
    if (bot === 'kurz') set(BIT.kurz);
    if (bot === 'rock') set(BIT.rock);
    if (bot === 'langrock') set(BIT.langrock);
    if (L.tights ?? (L.style === 'noor' || (bot === 'rock' && r(3) < 0.45))) set(BIT.strumpf);
    if (L.scarf ?? (top === 'jacke' && L.style !== 'tuch' && L.style !== 'noor' && r(4) < 0.35)) set(BIT.schal);
    const st = this.st, o = c.id * 12;
    st[o + 3] = m; st[o + 4] = Math.max(0, STYLES.indexOf(L.style));
    st[o + 5] = L.style === 'tuch' || L.style === 'glatze' ? 0 : 1;
    st[o + 6] = L.kid ? 1 : 0;
    st[o + 7] = L.build ?? (fem ? 0.15 + r(5) * 0.2 : 0.7 + r(5) * 0.3);
    st[o + 8] = seed;
    st[o + 9] = this.pack(L.eyeColor ?? (L.style === 'noor' ? '#2f8fc8' : EYES[Math.floor(r(6) * EYES.length)]));
    st[o + 10] = this.pack(L.accent ?? (L.style === 'noor' ? '#f6f0e6' : ACCENTS[Math.floor(r(7) * ACCENTS.length)]));
  }
  private pack(h: string) {
    let v = this.colCache.get(h);
    if (v === undefined) { const n = parseInt(h.slice(1), 16); v = (n >> 16 & 255) * 65536 + (n >> 8 & 255) * 256 + (n & 255); this.colCache.set(h, v); }
    return v;
  }

  /** pro Bild: alle sichtbaren Figuren in die Puffer schreiben */
  update(dt: number, time: number, camX: number, camZ: number, maxDist: number) {
    this.body.n = 0; this.mid.n = 0; this.far.n = 0; for (const h of this.hair) h.n = 0;
    // Abstand zur Kamera (nicht zur Spielfigur) entscheidet über die Detailstufe
    const cam = this.scene.activeCamera; const cx = cam ? cam.globalPosition.x : camX, cz = cam ? cam.globalPosition.z : camZ;
    // die MAX_NEAR nächsten Figuren (Noor immer) bekommen die Detailfigur
    const nd = this.nearD; nd.fill(LOD_NEAR * LOD_NEAR);
    for (const c of this.chars) {
      if (c.id >= this.cap || !c.visible || c.look.style === 'noor') continue;
      const ex = c.x - cx, ez = c.z - cz, d2 = ex * ex + ez * ez;
      if (d2 < nd[MAX_NEAR - 2]) { let i = MAX_NEAR - 2; while (i > 0 && nd[i - 1] > d2) { nd[i] = nd[i - 1]; i--; } nd[i] = d2; }
    }
    const nearT = nd[MAX_NEAR - 2];
    const st = this.st, k = Math.min(1, dt * 7);
    let nb = 0;
    for (const c of this.chars) {
      if (c.id >= this.cap || !c.visible) continue;
      const dx = c.x - camX, dz = c.z - camZ; if (dx * dx + dz * dz > maxDist * maxDist) continue;
      const o = c.id * 12, sp = c.speed;
      const runT = Math.max(0, Math.min(1, (sp - 3) / 3.2)), walkT = sp > 0.15 ? Math.min(1, sp / 1.2) * (1 - runT) : 0;
      st[o] += (walkT - st[o]) * k; st[o + 1] += (runT - st[o + 1]) * k;
      st[o + 2] += ((c.wave > 0 ? 1 : 0) - st[o + 2]) * Math.min(1, dt * 6);
      if (sp > 0.05) c.phase += dt * TAU * sp / (1.35 + 1.2 * runT);
      if (c.wave > 0) c.wave -= dt;
      const L = c.look, ex = c.x - cx, ez = c.z - cz, d2 = ex * ex + ez * ez;
      if (d2 <= nearT && d2 < LOD_NEAR * LOD_NEAR || L.style === 'noor') { this.write(this.body, c, o, L, time); this.write(this.hair[st[o + 4]], c, o, L, time); }
      else this.write(d2 < LOD_LINE * LOD_LINE && this.outline ? this.mid : this.far, c, o, L, time);
      if (nb < this.cap) {
        const s = 0.5 * c.scale, bm = this.blobM, b = nb * 16;
        bm[b] = s; bm[b + 1] = 0; bm[b + 2] = 0; bm[b + 3] = 0; bm[b + 4] = 0; bm[b + 5] = 1; bm[b + 6] = 0; bm[b + 7] = 0;
        bm[b + 8] = 0; bm[b + 9] = 0; bm[b + 10] = s; bm[b + 11] = 0; bm[b + 12] = c.x; bm[b + 13] = c.y + 0.04; bm[b + 14] = c.z; bm[b + 15] = 1; nb++;
      }
    }
    this.body.flush(this.outline); this.mid.flush(this.outline); this.far.flush(false); for (const h of this.hair) h.flush(this.outline);
    this.blob.thinInstanceCount = nb; if (nb) this.blob.thinInstanceBufferUpdated('matrix');
    // Linienbreite in Bildpunkten (1,6 px bei 720 Zeilen, wächst mit der Auflösung)
    const hgt = this.scene.getEngine().getRenderHeight();
    this.lineMat.setFloat('uLine', Math.max(1.2, 1.7 * hgt / 720));
    this.mat.setFloat('uLine', 0);
  }
  private write(b: Batch, c: Char, o: number, L: Look3, _time: number) {
    const n = b.n; if (n >= this.cap) return;
    const st = this.st, s = c.scale, cs = Math.cos(c.yaw) * s, sn = Math.sin(c.yaw) * s, m = b.m, i = n * 16;
    m[i] = cs; m[i + 1] = 0; m[i + 2] = -sn; m[i + 3] = 0; m[i + 4] = 0; m[i + 5] = s; m[i + 6] = 0; m[i + 7] = 0;
    m[i + 8] = sn; m[i + 9] = 0; m[i + 10] = cs; m[i + 11] = 0; m[i + 12] = c.x; m[i + 13] = c.y; m[i + 14] = c.z; m[i + 15] = 1;
    const j = n * 4;
    b.c1[j] = this.pack(L.skin); b.c1[j + 1] = this.pack(L.hair); b.c1[j + 2] = this.pack(L.top); b.c1[j + 3] = this.pack(L.pants);
    b.c2[j] = st[o + 10]; b.c2[j + 1] = st[o + 9]; b.c2[j + 2] = st[o + 3]; b.c2[j + 3] = st[o + 4];
    b.a1[j] = c.phase % 1000; b.a1[j + 1] = st[o]; b.a1[j + 2] = st[o + 1]; b.a1[j + 3] = st[o + 2];
    b.a2[j] = c.sit ?? 0; b.a2[j + 1] = st[o + 8]; b.a2[j + 2] = st[o + 6]; b.a2[j + 3] = st[o + 7];
    b.n = n + 1;
  }
  setOutline(on: boolean) { this.outline = on; }
}
const hash = (x: number) => { const s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s); };

// Zufällige, vielfältige Menschen (Luxemburg + Orient)
const SKINS = ['#f6d7bf', '#eec3a0', '#d9a37c', '#b9805a', '#8e5b3e', '#6a412c', '#f1cfb4'];
const HAIRS = ['#1a1418', '#3a2418', '#6a3a1e', '#c98a4a', '#e8c66a', '#9a9aa8', '#2a2440', '#a0402a'];
const TOPS = ['#e8e4dc', '#5a6a8a', '#8a5a4a', '#3a3a44', '#b0a090', '#6a7a5a', '#c0b8d0', '#d06a5a', '#4a8aa0', '#e0b050', '#7a5aa0'];
const PANTS = ['#2a3448', '#3a3a3a', '#6a5a4a', '#4a5a7a', '#8a7a6a', '#2a2a2a'];
const ACCENTS = ['#efe9df', '#c0392b', '#2a6a9a', '#e0b050', '#3a7a5a', '#a05a8a', '#f4f4f4', '#d87a3a'];
const SCARVES = ['#3a5a8a', '#8a2a4a', '#2a6a5a', '#e8dcc8', '#5a3a6a', '#c07a4a', '#1e2a3a'];
export function randomLook(r: () => number): Look3 {
  const pk = <T,>(a: T[]) => a[Math.floor(r() * a.length) % a.length];
  const style = pk(['kurz', 'kurz', 'lang', 'tuch', 'zopf', 'glatze', 'kurz', 'lang', 'bob'] as HairStyle[]);
  const kid = style !== 'glatze' && r() < 0.12;
  return { skin: pk(SKINS), hair: style === 'tuch' ? pk(SCARVES) : pk(HAIRS), top: pk(TOPS), pants: pk(PANTS), style, kid, scale: kid ? 0.66 + r() * 0.08 : 0.94 + r() * 0.12 };
}
