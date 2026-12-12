import {
  AssetContainer, Mesh, MeshBuilder, PBRMaterial, StandardMaterial, Color3, TransformNode, type Scene, type Material,
} from '@babylonjs/core';
import { GeoBuilder } from '../world/geo';

/**
 * Eigene, realistisch proportionierte Autos aus Code: 15 zivile Bauformen, angelehnt an typische
 * Fahrzeugklassen der Jahre 2010–2020 (Kleinwagen, Kompakte, Kombi, Coupé, Elektro-Limousine, SUV, Van, Pick-up …).
 * Keine echten Marken, Logos oder Modellnamen – nur Proportionen und typische Merkmale der Klasse.
 *
 * Karosserie aus Querschnitten entlang der Länge (Motorhaube → Windschutzscheibe → Dach → Heckscheibe → Kofferraum),
 * getönte Scheiben, Scheinwerfer/Rücklichter auf der geneigten Front/Heck, Radhäuser, Türfugen, Räder.
 * Maße in Metern, vorne = +Z, Räder als Knoten „wheel-front-left“ usw. (traffic.ts dreht und lenkt sie).
 * Die Vorlage hängt unter einem Knoten mit Maßstab 1/SCALE, weil traffic.ts die Wurzel um SCALE vergrößert.
 * Kleinteile werden je Material zu einem Mesh zusammengefasst (wenige Zeichenaufrufe je Auto).
 */
export interface Station { z: number; belt: number; top: number; win: boolean; }
export interface CarSpec {
  L: number; W: number; wheelR: number; wheelBase: number; ground: number; stations: Station[]; topInset: number;
  /** Verschiebung der Achsen nach vorne (Überhang vorne länger) */ axle?: number;
  /** Felgen-Durchmesser relativ zum Reifen (Sportler größer) */ rim?: number; tireW?: number;
  roof?: 'black' | 'glass'; rails?: boolean; spoiler?: boolean; cladding?: boolean;
  /** Türfugen: 2 = Zweitürer, 4 = Viertürer, 0 = keine (Lkw) */ doors?: 0 | 2 | 4;
  grille?: [number, number]; head?: [number, number]; tail?: [number, number]; lightbar?: boolean;
  /** offene Ladefläche (Pick-up): z von–bis */ bed?: [number, number];
  /** ohne Glättung des Längsprofils (Lkw mit senkrechter Kabine) */ sharp?: boolean;
  /** breite C-Säule: Seitenscheiben erst ab dieser Länge (Fließ-/Steilheck) */ cp?: number;
}

const N = (z: number, belt: number, top = belt, win = true): Station => ({ z, belt, top, win });
export const SPECS: Record<string, CarSpec> = {
  // — Kleinwagen (Stadtauto, 3 m 60) —
  kleinwagen: { cp: -1.3, L: 3.6, W: 1.64, wheelR: 0.29, wheelBase: 2.42, ground: 0.15, topInset: 0.15, rim: 0.58, head: [0.34, 0.13], tail: [0.2, 0.16], grille: [0.36, 0.08], stations: [
    N(-1.8, 0.62), N(-1.75, 0.92, 1.12), N(-1.5, 0.95, 1.4), N(-1.2, 0.96, 1.47), N(0.25, 0.96, 1.48), N(0.65, 0.94, 1.2), N(0.95, 0.9, 0.96), N(1.4, 0.84), N(1.7, 0.72), N(1.8, 0.55)] },
  // — Kleinwagen fünftürig (Supermini) —
  supermini: { cp: -1.4, L: 4.05, W: 1.75, wheelR: 0.3, wheelBase: 2.56, ground: 0.15, topInset: 0.16, head: [0.4, 0.12], tail: [0.26, 0.12], stations: [
    N(-2.02, 0.64), N(-1.96, 0.94, 1.06), N(-1.62, 0.98, 1.38), N(-1.25, 0.99, 1.45), N(0.3, 0.99, 1.46), N(0.78, 0.97, 1.2), N(1.12, 0.93, 0.97), N(1.65, 0.86), N(1.95, 0.76), N(2.02, 0.56)] },
  // — Kompaktklasse (steile Heckklappe) —
  kompakt: { cp: -1.5, L: 4.26, W: 1.8, wheelR: 0.31, wheelBase: 2.63, ground: 0.15, topInset: 0.16, head: [0.42, 0.11], tail: [0.3, 0.12], stations: [
    N(-2.13, 0.66), N(-2.08, 0.96, 1.1), N(-1.75, 1.0, 1.4), N(-1.35, 1.0, 1.46), N(0.3, 1.0, 1.47), N(0.82, 0.98, 1.2), N(1.18, 0.95, 0.98), N(1.7, 0.88), N(2.03, 0.78), N(2.13, 0.58)] },
  // — Kompakt-Sportler (tiefer, große Felgen, Dachspoiler) —
  'kompakt-sport': { cp: -1.45, L: 4.28, W: 1.8, wheelR: 0.32, wheelBase: 2.63, ground: 0.12, topInset: 0.17, rim: 0.74, spoiler: true, doors: 2, head: [0.42, 0.09], tail: [0.3, 0.1], grille: [0.55, 0.12], stations: [
    N(-2.14, 0.62), N(-2.09, 0.93, 1.06), N(-1.72, 0.97, 1.36), N(-1.3, 0.97, 1.42), N(0.3, 0.97, 1.43), N(0.82, 0.95, 1.17), N(1.18, 0.92, 0.95), N(1.7, 0.85), N(2.04, 0.74), N(2.14, 0.52)] },
  // — Mittelklasse-Limousine (Stufenheck) —
  limousine: { L: 4.77, W: 1.83, wheelR: 0.33, wheelBase: 2.79, ground: 0.16, topInset: 0.17, head: [0.44, 0.11], tail: [0.36, 0.11], stations: [
    N(-2.38, 0.62), N(-2.28, 0.86), N(-1.98, 0.96, 0.98), N(-1.52, 0.98, 1.04), N(-1.05, 0.99, 1.38), N(-0.55, 1.0, 1.46), N(0.5, 1.0, 1.46),
    N(0.95, 0.99, 1.22), N(1.3, 0.97, 1.0), N(1.88, 0.9), N(2.24, 0.8), N(2.38, 0.58)] },
  // — Oberklasse (lange Haube, flaches Heck) —
  oberklasse: { L: 4.95, W: 1.87, wheelR: 0.34, wheelBase: 2.95, ground: 0.15, topInset: 0.18, rim: 0.68, axle: 0.0, head: [0.46, 0.1], tail: [0.42, 0.1], grille: [0.42, 0.2], stations: [
    N(-2.47, 0.64), N(-2.38, 0.9), N(-2.1, 0.99, 1.0), N(-1.65, 1.0, 1.06), N(-1.15, 1.0, 1.38), N(-0.6, 1.01, 1.45), N(0.45, 1.01, 1.45),
    N(0.95, 1.0, 1.2), N(1.35, 0.97, 0.99), N(2.0, 0.92), N(2.35, 0.82), N(2.47, 0.58)] },
  // — Elektro-Limousine (Fließheck, Glasdach, ohne Kühlergrill, Lichtband hinten) —
  elektro: { L: 4.7, W: 1.85, wheelR: 0.34, wheelBase: 2.88, ground: 0.14, topInset: 0.19, rim: 0.7, roof: 'glass', grille: [0, 0], head: [0.42, 0.07], tail: [0.4, 0.07], lightbar: true, stations: [
    N(-2.35, 0.68), N(-2.28, 0.95), N(-2.1, 1.0, 1.04), N(-1.6, 1.0, 1.26), N(-0.9, 1.0, 1.43), N(0.4, 1.0, 1.44), N(0.95, 0.97, 1.15), N(1.3, 0.92, 0.93), N(1.9, 0.82), N(2.25, 0.72), N(2.35, 0.55)] },
  // — Kombi (langes Dach, Dachreling) —
  kombi: { L: 4.85, W: 1.83, wheelR: 0.33, wheelBase: 2.8, ground: 0.16, topInset: 0.16, rails: true, head: [0.44, 0.11], tail: [0.24, 0.2], stations: [
    N(-2.42, 0.66), N(-2.36, 0.98, 1.35), N(-2.25, 1.0, 1.47), N(-1.8, 1.0, 1.5), N(0.45, 1.0, 1.5), N(0.95, 0.98, 1.22), N(1.3, 0.95, 0.99), N(1.9, 0.88), N(2.3, 0.78), N(2.42, 0.58)] },
  // — Coupé (zweitürig, flach) —
  coupe: { cp: -1.45, L: 4.7, W: 1.86, wheelR: 0.34, wheelBase: 2.75, ground: 0.13, topInset: 0.2, rim: 0.74, doors: 2, head: [0.44, 0.09], tail: [0.4, 0.08], lightbar: true, stations: [
    N(-2.35, 0.66), N(-2.28, 0.92), N(-2.05, 0.97, 0.99), N(-1.6, 0.98, 1.1), N(-0.9, 0.98, 1.33), N(0.2, 0.98, 1.36), N(0.75, 0.96, 1.12), N(1.1, 0.92, 0.93), N(1.8, 0.85), N(2.25, 0.76), N(2.35, 0.55)] },
  // — Kleiner Crossover (Kunststoff-Beplankung, schwarzes Dach) —
  crossover: { cp: -1.55, L: 4.23, W: 1.8, wheelR: 0.35, wheelBase: 2.6, ground: 0.2, topInset: 0.17, cladding: true, roof: 'black', head: [0.4, 0.09], tail: [0.3, 0.1], stations: [
    N(-2.12, 0.72), N(-2.05, 1.04, 1.32), N(-1.9, 1.06, 1.5), N(-1.4, 1.07, 1.56), N(0.3, 1.07, 1.56), N(0.8, 1.05, 1.3), N(1.15, 1.02, 1.06), N(1.7, 0.96), N(2.02, 0.86), N(2.12, 0.66)] },
  // — Kompakt-SUV (Dachreling, Beplankung) —
  'kompakt-suv': { cp: -1.8, L: 4.5, W: 1.85, wheelR: 0.37, wheelBase: 2.68, ground: 0.21, topInset: 0.15, rails: true, cladding: true, head: [0.44, 0.11], tail: [0.32, 0.12], stations: [
    N(-2.25, 0.76), N(-2.18, 1.08, 1.45), N(-2.02, 1.1, 1.62), N(-1.5, 1.11, 1.66), N(0.4, 1.11, 1.66), N(0.9, 1.09, 1.38), N(1.25, 1.06, 1.1), N(1.85, 1.0), N(2.17, 0.9), N(2.25, 0.7)] },
  // — Großer SUV (kantig, großer Grill) —
  'gross-suv': { L: 4.95, W: 1.96, wheelR: 0.4, wheelBase: 2.98, ground: 0.22, topInset: 0.14, rim: 0.68, rails: true, cladding: true, grille: [0.55, 0.28], head: [0.46, 0.1], tail: [0.36, 0.12], stations: [
    N(-2.47, 0.8), N(-2.4, 1.12, 1.55), N(-2.25, 1.14, 1.72), N(-1.7, 1.15, 1.76), N(0.5, 1.15, 1.76), N(1.0, 1.13, 1.48), N(1.35, 1.1, 1.14), N(2.0, 1.06), N(2.38, 0.96), N(2.47, 0.72)] },
  // — Kompakt-Van (Familien-Van, lange flache Frontscheibe) —
  minivan: { L: 4.55, W: 1.83, wheelR: 0.33, wheelBase: 2.78, ground: 0.16, topInset: 0.14, head: [0.44, 0.13], tail: [0.24, 0.22], stations: [
    N(-2.27, 0.7), N(-2.22, 1.0, 1.55), N(-2.1, 1.0, 1.65), N(-1.6, 1.0, 1.68), N(0.55, 1.0, 1.68), N(1.25, 0.98, 1.2), N(1.5, 0.95, 1.0), N(1.95, 0.88), N(2.2, 0.78), N(2.27, 0.58)] },
  // — Transporter (Kastenwagen, Fenster nur vorne) —
  transporter: { L: 5.4, W: 2.0, wheelR: 0.36, wheelBase: 3.4, ground: 0.2, topInset: 0.06, axle: 0.15, doors: 0, head: [0.36, 0.2], tail: [0.16, 0.36], grille: [0.5, 0.22], stations: [
    N(-2.7, 0.7, 0.7, false), N(-2.62, 1.0, 2.35, false), N(-2.5, 1.0, 2.45, false), N(0.9, 1.0, 2.45, false), N(0.95, 1.0, 2.45),
    N(1.3, 1.0, 2.45), N(1.75, 1.0, 1.95), N(2.1, 0.98, 1.3), N(2.5, 0.92), N(2.7, 0.65)] },
  // — Pick-up (Doppelkabine, offene Ladefläche) —
  pickup: { L: 5.3, W: 1.86, wheelR: 0.39, wheelBase: 3.1, ground: 0.25, topInset: 0.12, cladding: true, bed: [-2.55, -0.8], head: [0.42, 0.14], tail: [0.14, 0.32], grille: [0.6, 0.26], stations: [
    N(-2.65, 0.95, 0.95, false), N(-2.6, 1.15, 1.15, false), N(-0.75, 1.15, 1.15, false), N(-0.72, 1.15, 1.17, false), N(-0.66, 1.15, 1.78), N(0.75, 1.15, 1.8),
    N(1.2, 1.13, 1.45), N(1.5, 1.1, 1.16), N(2.2, 1.06), N(2.55, 0.96), N(2.65, 0.72)] },

  // — Nutzfahrzeuge —
  hochdachkombi: { L: 4.4, W: 1.82, wheelR: 0.32, wheelBase: 2.75, ground: 0.17, topInset: 0.08, head: [0.38, 0.16], tail: [0.16, 0.3], stations: [
    N(-2.2, 0.7, 0.7, false), N(-2.15, 1.0, 1.75, false), N(-2.05, 1.0, 1.82, false), N(-0.3, 1.0, 1.82, false), N(0.2, 1.0, 1.82),
    N(0.85, 0.98, 1.4), N(1.2, 0.95, 1.02), N(1.8, 0.9), N(2.12, 0.8), N(2.2, 0.58)] },
  lkw: { L: 6.6, W: 2.25, wheelR: 0.45, wheelBase: 3.9, ground: 0.42, topInset: 0.08, rim: 0.55, tireW: 0.3, axle: 0.35, doors: 0, sharp: true, head: [0.34, 0.16], tail: [0.2, 0.12], grille: [0.6, 0.35], stations: [
    N(-3.3, 0.95, 0.95, false), N(1.3, 0.95, 0.95, false), N(1.36, 1.55, 2.75, false), N(1.5, 1.55, 2.85, false), N(2.1, 1.55, 2.85, false), N(2.15, 1.55, 2.85),
    N(2.95, 1.55, 2.85), N(3.25, 1.5, 1.55), N(3.3, 1.25)] },
};

/** Lackfarben mit Häufigkeit (Straßenbild 2010–2020: viel Weiß, Schwarz, Grau, Silber) */
const PAINTS: Array<[Color3, number]> = [
  [new Color3(0.92, 0.92, 0.9), 20], [new Color3(0.035, 0.035, 0.04), 18], [new Color3(0.55, 0.57, 0.6), 13], [new Color3(0.28, 0.29, 0.31), 15],
  [new Color3(0.05, 0.1, 0.26), 8], [new Color3(0.5, 0.04, 0.05), 6], [new Color3(0.13, 0.19, 0.16), 2], [new Color3(0.72, 0.68, 0.6), 2],
  [new Color3(0.1, 0.28, 0.55), 5], [new Color3(0.85, 0.32, 0.05), 2], [new Color3(0.24, 0.15, 0.1), 2], [new Color3(0.42, 0.45, 0.45), 7],
];
export const paintCount = PAINTS.length;
/** zufällige, gewichtete Lackfarbe (Nr.) */
export function pickPaint(r: () => number) {
  const tot = PAINTS.reduce((a, p) => a + p[1], 0); let x = r() * tot;
  for (let i = 0; i < PAINTS.length; i++) if ((x -= PAINTS[i][1]) <= 0) return i; return 0;
}

interface Mats { paints: PBRMaterial[]; glass: PBRMaterial; trim: PBRMaterial; tire: PBRMaterial; rim: PBRMaterial; head: StandardMaterial; tail: StandardMaterial;
  blue: StandardMaterial; yellow: PBRMaterial; roofBlack: PBRMaterial; box: PBRMaterial; orange: PBRMaterial; red: PBRMaterial; white: PBRMaterial; }
let shared: Mats | null = null; let sharedScene: Scene | null = null;
function mats(scene: Scene): Mats {
  if (shared && sharedScene === scene) return shared;
  const lack = (n: string, c: Color3, metal = 0.55) => { const m = new PBRMaterial(n, scene); m.albedoColor = c; m.metallic = metal; m.roughness = 0.32;
    m.clearCoat.isEnabled = true; m.clearCoat.intensity = 1; m.clearCoat.roughness = 0.04; m.backFaceCulling = false; m.twoSidedLighting = true; return m; };
  const plain = (n: string, c: Color3, rough: number, metal = 0) => { const m = new PBRMaterial(n, scene); m.albedoColor = c; m.roughness = rough; m.metallic = metal; m.backFaceCulling = false; m.twoSidedLighting = true; return m; };
  const glass = plain('autoglas', new Color3(0.02, 0.03, 0.04), 0.05, 0.3);
  const em = (n: string, c: Color3) => { const m = new StandardMaterial(n, scene); m.disableLighting = true; m.emissiveColor = c; m.backFaceCulling = false; return m; };
  shared = {
    paints: PAINTS.map(([c], i) => lack('autolack' + i, c)), glass, trim: plain('autoplastik', new Color3(0.04, 0.04, 0.045), 0.7),
    tire: plain('reifen', new Color3(0.03, 0.03, 0.03), 0.9), rim: plain('felge', new Color3(0.75, 0.76, 0.78), 0.25, 0.95),
    head: em('scheinwerfer', new Color3(0.95, 0.95, 0.9)), tail: em('ruecklicht', new Color3(0.6, 0.02, 0.02)), blue: em('polizei_blau', new Color3(0.05, 0.25, 1)),
    yellow: plain('polizei_gelb', new Color3(0.95, 0.75, 0.05), 0.4), roofBlack: lack('dach_schwarz', new Color3(0.03, 0.03, 0.035), 0.4),
    box: plain('kofferaufbau', new Color3(0.86, 0.87, 0.86), 0.55), orange: lack('kommunal_orange', new Color3(0.9, 0.4, 0.04), 0.2),
    red: plain('rettung_rot', new Color3(0.75, 0.04, 0.04), 0.45), white: lack('lack_weiss', new Color3(0.93, 0.93, 0.92), 0.2),
  };
  sharedScene = scene;
  return shared;
}
/** Lack-Material Nr. i (für zufällige Farben je Auto) */
export function paint(scene: Scene, i: number) { return mats(scene).paints[i % PAINTS.length]; }

type V3 = [number, number, number];
/** Viereck mit Vorderseite in Richtung o */
function quadOut(g: GeoBuilder, q: number[][], o: V3) {
  const u = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], v = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] >= 0) g.quad(q, uv); else g.quad([q[1], q[0], q[3], q[2]], uv);
}
/** Quader mit beliebigen Achsen A (Einheitsvektoren) und halben Kantenlängen h */
function obox(g: GeoBuilder, c: V3, A: [V3, V3, V3], h: V3) {
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const i = (k + 1) % 3, j = (k + 2) % 3, f = (a: number, b: number) => [0, 1, 2].map(d => c[d] + s * h[k] * A[k][d] + a * h[i] * A[i][d] + b * h[j] * A[j][d]);
    quadOut(g, [f(-1, -1), f(1, -1), f(1, 1), f(-1, 1)], A[k].map(x => x * s) as V3);
  }
}
const AX: [V3, V3, V3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** achsparalleler Quader von–bis */
const cube = (g: GeoBuilder, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
  obox(g, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], AX, [Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, Math.abs(z1 - z0) / 2]);

/** geglättetes Längsprofil (Catmull-Rom, 3 Zwischenschritte je Abschnitt) – weniger Kanten an Haube und Scheiben */
function profile(spec: CarSpec): Station[] {
  const st = spec.stations; if (spec.sharp) return st;
  const sm: Station[] = [];
  for (let i = 0; i + 1 < st.length; i++) for (let k = 0; k < 3; k++) {
    const t = k / 3, p0 = st[Math.max(0, i - 1)], p1 = st[i], p2 = st[i + 1], p3 = st[Math.min(st.length - 1, i + 2)];
    const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    const belt = cr(p0.belt, p1.belt, p2.belt, p3.belt), top = Math.max(belt, cr(p0.top, p1.top, p2.top, p3.top));
    sm.push({ z: p1.z + (p2.z - p1.z) * t, belt, top, win: p1.win && (k === 0 || p2.win) });
  }
  sm.push(st[st.length - 1]);
  return sm;
}

function body(spec: CarSpec) {
  const lack = new GeoBuilder(), glas = new GeoBuilder(), unten = new GeoBuilder(), dach = new GeoBuilder(), w = spec.W / 2;
  // gerundeter Querschnitt (14 Punkte): Schweller, Seite, Gürtellinie, Fensterkante, Dachkanten
  const section = (s: Station) => { const wt = w - spec.topInset, g = spec.ground, cab = s.top - s.belt;
    return [[-w * 0.86, g], [-w * 0.97, g + 0.12], [-w, g + 0.32], [-w, s.belt - 0.08], [-w * 0.97, s.belt], [-wt, s.top - Math.min(0.06, cab * 0.3)], [-wt * 0.9, s.top],
      [wt * 0.9, s.top], [wt, s.top - Math.min(0.06, cab * 0.3)], [w * 0.97, s.belt], [w, s.belt - 0.08], [w, g + 0.32], [w * 0.97, g + 0.12], [w * 0.86, g]] as [number, number][]; };
  const kind = ['lack', 'lack', 'lack', 'lack', 'seite', 'dach', 'dach', 'dach', 'seite', 'lack', 'lack', 'lack', 'lack', 'unten'] as const, NP = 14;
  const sm = profile(spec);
  for (let i = 0; i + 1 < sm.length; i++) {
    const A = sm[i], B = sm[i + 1], a = section(A), b = section(B), cab = Math.max(A.top - A.belt, B.top - B.belt) > 0.1, win = A.win && B.win, pillar = spec.cp !== undefined && A.z < spec.cp;
    const steep = Math.abs(B.top - A.top) / Math.max(0.01, B.z - A.z) > 0.35 && cab; // Front-/Heckscheibe
    for (let j = 0; j < NP; j++) {
      const k = (j + 1) % NP, q = [[a[j][0], a[j][1], A.z], [a[k][0], a[k][1], A.z], [b[k][0], b[k][1], B.z], [b[j][0], b[j][1], B.z]];
      let g = lack;
      if (kind[j] === 'unten') g = unten;
      else if (kind[j] === 'seite') g = cab && win && !pillar ? glas : lack;
      else if (kind[j] === 'dach') g = steep ? (win ? glas : lack) : cab ? (spec.roof === 'glass' && j === 6 ? glas : spec.roof === 'black' ? dach : lack) : lack;
      g.quad(q, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }
  // Stirnseiten (Front und Heck) als Fächer
  for (const s of [sm[0], sm[sm.length - 1]]) {
    const p = section(s), c = [0, (s.belt + spec.ground) / 2, s.z];
    for (let j = 0; j < NP; j++) { const k = (j + 1) % NP; lack.quad([c, [p[j][0], p[j][1], s.z], [p[k][0], p[k][1], s.z], c], [[0, 0], [1, 0], [1, 1], [0, 1]]); }
  }
  return { lack, glas, unten, dach, sm };
}

/** Höhe der Gürtellinie bei z (aus dem geglätteten Profil) */
function beltAt(sm: Station[], z: number) {
  for (let i = 0; i + 1 < sm.length; i++) if (z >= sm[i].z && z <= sm[i + 1].z) { const t = (z - sm[i].z) / Math.max(1e-3, sm[i + 1].z - sm[i].z); return sm[i].belt + (sm[i + 1].belt - sm[i].belt) * t; }
  return sm[z < sm[0].z ? 0 : sm.length - 1].belt;
}

/** Anbauteile: Lichter auf der geneigten Front/Heck, Grill, Spiegel, Radhäuser, Türfugen, Griffe, Reling, Spoiler, Ladefläche */
function details(spec: CarSpec, sm: Station[], g: { trim: GeoBuilder; head: GeoBuilder; tail: GeoBuilder; lack: GeoBuilder; rim: GeoBuilder }) {
  const w = spec.W / 2, n = sm.length, front = sm[n - 1], rear = sm[0];
  // geneigte Fläche zwischen den zwei vordersten/hintersten Stationen (Nase/Heck)
  const slope = (a: Station, b: Station, out: 1 | -1) => {
    const dz = b.z - a.z, dy = b.belt - a.belt, L = Math.hypot(dz, dy) || 1, t: V3 = [0, dy / L, dz / L];
    let nrm: V3 = [0, -dz / L, dy / L]; if (nrm[2] * out < 0) nrm = [0, dz / L, -dy / L];
    return { a, b, t, nrm };
  };
  const nose = slope(sm[n - 4] ?? sm[n - 2], front, 1), tailS = slope(sm[3] ?? sm[1], rear, -1);
  const onSlope = (S: ReturnType<typeof slope>, f: number, x: number, hw: number, hh: number, gb: GeoBuilder, lift = 0.012) => {
    const c: V3 = [x, S.a.belt + (S.b.belt - S.a.belt) * f + S.nrm[1] * lift, S.a.z + (S.b.z - S.a.z) * f + S.nrm[2] * lift];
    obox(gb, c, [[1, 0, 0], S.t, S.nrm], [hw, hh, 0.02]);
  };
  const [hw, hh] = spec.head ?? [0.42, 0.11], [tw, th] = spec.tail ?? [0.3, 0.11];
  for (const s of [-1, 1]) {
    onSlope(nose, 0.3, s * (w - 0.12 - hw / 2), hw / 2, hh / 2, g.head);
    onSlope(tailS, 0.3, s * (w - 0.1 - tw / 2), tw / 2, th / 2, g.tail);
  }
  if (spec.lightbar) onSlope(tailS, 0.3, 0, w - 0.12 - tw, 0.018, g.tail);
  const [gw, gh] = spec.grille ?? [0.42, 0.12];
  if (gw > 0) onSlope(nose, 0.42, 0, spec.W * gw / 2, gh / 2, g.trim, 0.008);
  // Lufteinlass unten in der Schürze, Kennzeichenfeld vorne/hinten
  cube(g.trim, -w * 0.5, spec.ground + 0.12, front.z - 0.01, w * 0.5, spec.ground + 0.24, front.z + 0.012);
  cube(g.rim, -0.26, rear.belt * 0.55 + spec.ground * 0.45 - 0.06, rear.z - 0.012, 0.26, rear.belt * 0.55 + spec.ground * 0.45 + 0.06, rear.z + 0.01);
  cube(g.rim, -0.26, spec.ground + 0.28, front.z - 0.01, 0.26, spec.ground + 0.39, front.z + 0.014);
  // Außenspiegel am Fuß der A-Säule
  let ws = front; for (let i = n - 1; i >= 0; i--) if (sm[i].top - sm[i].belt > 0.1) { ws = sm[i]; break; }
  for (const s of [-1, 1]) {
    cube(g.trim, s * (w - 0.02), ws.belt + 0.04, ws.z - 0.2, s * (w + 0.2), ws.belt + 0.17, ws.z - 0.1);
  }
  // Radhäuser (dunkler Bogen hinter dem Rad)
  const ax = spec.axle ?? 0.05, wz = [spec.wheelBase / 2 + ax, -spec.wheelBase / 2 + ax], R = spec.wheelR;
  for (const z of wz) for (const s of [-1, 1]) {
    const x = s * (w + 0.004), r = R * 1.16, steps = 10, c = [x, R * 0.95, z];
    for (let i = 0; i < steps; i++) {
      const a0 = -0.12 + (Math.PI + 0.24) * i / steps, a1 = -0.12 + (Math.PI + 0.24) * (i + 1) / steps;
      quadOut(g.trim, [c, [x, c[1] + Math.sin(a0) * r, z + Math.cos(a0) * r], [x, c[1] + Math.sin(a1) * r, z + Math.cos(a1) * r], c], [s, 0, 0]);
    }
    if (spec.cladding) for (let i = 0; i < steps; i++) { // Kunststoff-Kotflügelverbreiterung als Bogen
      const a0 = (Math.PI) * i / steps, a1 = Math.PI * (i + 1) / steps, r1 = r + 0.07, xo = s * (w + 0.012);
      quadOut(g.trim, [[xo, c[1] + Math.sin(a0) * r, z + Math.cos(a0) * r], [xo, c[1] + Math.sin(a1) * r, z + Math.cos(a1) * r],
        [xo, c[1] + Math.sin(a1) * r1, z + Math.cos(a1) * r1], [xo, c[1] + Math.sin(a0) * r1, z + Math.cos(a0) * r1]], [s, 0, 0]);
    }
  }
  // Schweller-Beplankung
  if (spec.cladding) for (const s of [-1, 1]) cube(g.trim, s * (w - 0.02), spec.ground + 0.1, wz[1] + R * 1.25, s * (w + 0.01), spec.ground + 0.24, wz[0] - R * 1.25);
  // Türfugen und Griffe
  const doors = spec.doors ?? 4;
  if (doors) {
    const fz = wz[0] - R * 1.2 - 0.05, rz = wz[1] + R * 1.05, bz = doors === 4 ? (fz + rz) / 2 + 0.12 : fz - 1.2;
    const seams = doors === 4 ? [fz, bz, rz] : [fz, bz];
    for (const s of [-1, 1]) {
      for (const z of seams) { const top = beltAt(sm, z) - 0.06; cube(g.trim, s * (w + 0.001), spec.ground + 0.3, z - 0.006, s * (w + 0.006), top, z + 0.006); }
      for (const z of doors === 4 ? [bz + 0.1, rz + 0.1] : [bz + 0.12]) { const y = beltAt(sm, z) - 0.14; cube(g.rim, s * (w + 0.001), y, z, s * (w + 0.02), y + 0.035, z + 0.16); }
    }
  }
  // Dach: Reling, Spoiler
  let r0 = Infinity, r1 = -Infinity, topY = 0; for (const s of sm) if (s.top - s.belt > 0.3 && s.top > topY - 0.04) { topY = Math.max(topY, s.top); }
  for (const s of sm) if (s.top >= topY - 0.03) { r0 = Math.min(r0, s.z); r1 = Math.max(r1, s.z); }
  const wt = w - spec.topInset;
  if (spec.rails && r1 > r0) for (const s of [-1, 1]) {
    cube(g.rim, s * (wt * 0.78), topY + 0.04, r0 + 0.05, s * (wt * 0.78 + 0.035), topY + 0.075, r1 - 0.05);
    for (const z of [r0 + 0.08, r1 - 0.08]) cube(g.trim, s * (wt * 0.78), topY - 0.01, z - 0.05, s * (wt * 0.78 + 0.035), topY + 0.05, z + 0.05);
  }
  if (spec.spoiler && r0 < Infinity) { cube(g.lack, -wt * 0.88, topY - 0.02, r0 - 0.16, wt * 0.88, topY + 0.03, r0 + 0.06); }
  if (spec.bed) { // Ladefläche: dunkle Wanne, Heckklappenfuge
    const [b0, b1] = spec.bed, y = beltAt(sm, (b0 + b1) / 2);
    cube(g.trim, -w + 0.07, y - 0.01, b0, w - 0.07, y + 0.006, b1);
    cube(g.trim, -w + 0.1, rear.belt - 0.02, rear.z - 0.012, w - 0.1, rear.belt + 0.0, rear.z + 0.004);
  }
}

const tplWheelR = new Map<string, number>();
/** Radradius einer Vorlage (für das Drehen der Räder) */
export function wheelRadius(model: string) { return tplWheelR.get(model) ?? 0.34; }

/** zivile Modelle mit Häufigkeit (traffic.ts wählt daraus) */
export const CIVIL_MODELS: Array<[string, number]> = [
  ['kleinwagen', 3], ['supermini', 5], ['kompakt', 6], ['kompakt-sport', 1.2], ['limousine', 3], ['oberklasse', 2.5], ['elektro', 2],
  ['kombi', 4], ['coupe', 0.8], ['crossover', 3], ['kompakt-suv', 4.5], ['gross-suv', 2], ['minivan', 2], ['transporter', 1.5], ['pickup', 0.8],
  ['taxi', 1.5], ['delivery', 1.5], ['truck', 0.8], ['garbage-truck', 0.4], ['ambulance', 0.3],
];
/** Modelle mit fester Farbe (werden nicht zufällig lackiert) */
export const FIXED_PAINT = new Set(['police', 'taxi', 'ambulance', 'garbage-truck']);

/** Vorlagen aller Typen als AssetContainer (wie geladene Modelle) */
export function buildCarTemplates(scene: Scene, SCALE: number): Map<string, AssetContainer> {
  const M = mats(scene), out = new Map<string, AssetContainer>();
  type Extra = (g: { trim: GeoBuilder; lack: GeoBuilder; blue: GeoBuilder; yellow: GeoBuilder; box: GeoBuilder; red: GeoBuilder; rim: GeoBuilder }, spec: CarSpec, sm: Station[]) => void;
  const make = (name: string, specName: string, extra?: Extra, lackMat: Material = M.paints[0]) => {
    const spec = SPECS[specName], c = new AssetContainer(scene);
    const root = new TransformNode('auto_' + name, scene), scaled = new TransformNode('masse', scene); scaled.parent = root; scaled.scaling.setAll(1 / SCALE);
    const add = (m: Mesh | null, mat: Material) => { if (!m) return; m.unfreezeWorldMatrix(); m.material = mat; m.parent = scaled; m.isPickable = true; c.meshes.push(m); };
    const b = body(spec);
    const g = { trim: b.unten, head: new GeoBuilder(), tail: new GeoBuilder(), lack: b.lack, rim: new GeoBuilder(), blue: new GeoBuilder(), yellow: new GeoBuilder(), box: new GeoBuilder(), red: new GeoBuilder() };
    details(spec, b.sm, g);
    extra?.(g, spec, b.sm);
    add(b.lack.build('lack', scene, lackMat), lackMat); add(b.glas.build('glas', scene, M.glass), M.glass); add(b.dach.build('dach', scene, M.roofBlack), M.roofBlack);
    add(g.trim.build('anbauteile', scene, M.trim), M.trim); add(g.head.build('scheinwerfer', scene, M.head), M.head); add(g.tail.build('ruecklicht', scene, M.tail), M.tail);
    add(g.rim.build('chrom', scene, M.rim), M.rim); add(g.blue.build('blaulicht', scene, M.blue), M.blue); add(g.yellow.build('gelb', scene, M.yellow), M.yellow);
    add(g.box.build('aufbau', scene, M.box), M.box); add(g.red.build('rot', scene, M.red), M.red);
    // Räder: Knoten pro Rad, darunter Reifen + Felge (Achse = X); Reifen schauen etwas aus dem Radhaus heraus
    const ax = spec.axle ?? 0.05, tw = spec.tireW ?? 0.24, hw = spec.W / 2;
    for (const [fz, tag] of [[spec.wheelBase / 2 + ax, 'front'], [-spec.wheelBase / 2 + ax, 'back']] as const) for (const [sx, side] of [[-1, 'left'], [1, 'right']] as const) {
      const n = new TransformNode(`wheel-${tag}-${side}`, scene); n.parent = scaled; n.position.set(sx * (hw - tw / 2 + 0.03), spec.wheelR, fz); c.transformNodes.push(n);
      const tire = MeshBuilder.CreateCylinder('reifen', { diameter: spec.wheelR * 2, height: tw, tessellation: 20 }, scene); tire.rotation.z = Math.PI / 2; tire.parent = n; tire.material = M.tire; c.meshes.push(tire);
      const rim = MeshBuilder.CreateCylinder('felge', { diameter: spec.wheelR * 2 * (spec.rim ?? 0.62), height: tw + 0.012, tessellation: 12 }, scene); rim.rotation.z = Math.PI / 2; rim.parent = n; rim.material = M.rim; c.meshes.push(rim);
    }
    c.transformNodes.push(root, scaled);
    for (const m of c.meshes) scene.removeMesh(m); for (const t of c.transformNodes) scene.removeTransformNode(t);
    tplWheelR.set(name, spec.wheelR); out.set(name, c);
  };
  // 15 zivile Bauformen
  for (const n of ['kleinwagen', 'supermini', 'kompakt', 'kompakt-sport', 'limousine', 'oberklasse', 'elektro', 'kombi', 'coupe', 'crossover', 'kompakt-suv', 'gross-suv', 'minivan', 'transporter', 'pickup']) make(n, n);
  const sideY = (sm: Station[], z: number) => beltAt(sm, z);
  // Taxi: dunkle Oberklasse mit gelbem Dachschild
  make('taxi', 'oberklasse', (g, s) => { cube(g.yellow, -0.3, 1.45, -0.25, 0.3, 1.62, 0.0); cube(g.trim, -0.32, 1.44, -0.27, 0.32, 1.46, 0.02); void s; }, M.paints[1]);
  // Hochdachkombi (Lieferdienst)
  make('delivery', 'hochdachkombi');
  // Lkw mit Kofferaufbau
  make('truck', 'lkw', (g, s) => { const w = s.W / 2 + 0.06; cube(g.box, -w, 1.0, -3.28, w, 3.4, 1.28); cube(g.trim, -w - 0.01, 0.95, -3.3, w + 0.01, 1.02, 1.3); });
  // Müllwagen (kommunal orange, Aufbau mit Schüttung hinten)
  make('garbage-truck', 'lkw', (g, s) => { const w = s.W / 2 + 0.05; cube(g.lack, -w, 1.0, -2.7, w, 3.2, 1.26); cube(g.trim, -w - 0.03, 0.8, -3.35, w + 0.03, 2.9, -2.7);
    cube(g.box, -w - 0.005, 1.9, -2.6, w + 0.005, 2.1, 1.2); }, M.orange);
  // Rettungswagen: weißer Transporter, rote Streifen, Blaulichtbalken
  make('ambulance', 'transporter', (g, s, sm) => { const w = s.W / 2;
    for (const x of [-1, 1]) { cube(g.red, x * (w + 0.002), 1.2, -2.55, x * (w + 0.01), 1.45, 0.85); cube(g.yellow, x * (w + 0.002), 1.47, -2.55, x * (w + 0.01), 1.55, 0.85); }
    cube(g.blue, -0.55, 2.46, 0.95, 0.55, 2.58, 1.2); cube(g.blue, -0.5, 2.46, -2.45, 0.5, 2.56, -2.3); void sm; }, M.white);
  // Polizei Lëtzebuerg: weißer Kombi mit blauem und gelbem Streifen, Lichtbalken
  make('police', 'kombi', (g, s, sm) => { const w = s.W / 2, y = sideY(sm, 0) - 0.28;
    for (const x of [-1, 1]) { cube(g.blue, x * (w + 0.002), y, -2.1, x * (w + 0.009), y + 0.15, 2.0); cube(g.yellow, x * (w + 0.002), y - 0.09, -2.1, x * (w + 0.009), y - 0.01, 2.0); }
    cube(g.blue, -0.5, 1.53, -0.25, 0.5, 1.63, 0.0); cube(g.trim, -0.52, 1.5, -0.27, 0.52, 1.53, 0.02); }, M.white);
  return out;
}
