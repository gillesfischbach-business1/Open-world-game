import {
  AssetContainer, Mesh, VertexData, PBRMaterial, StandardMaterial, Color3, TransformNode, RawTexture, Texture, Constants, type Scene, type Material,
} from '@babylonjs/core';
import { luxAtlas } from '../world/luxatlas';

/**
 * Eigene, realistisch proportionierte Autos aus Code: 15 zivile Bauformen, angelehnt an typische
 * Fahrzeugklassen der Jahre 2010–2020 (Kleinwagen, Kompakte, Kombi, Coupé, Elektro-Limousine, SUV, Van, Pick-up …).
 * Keine echten Marken, Logos oder Modellnamen – nur Proportionen und typische Merkmale der Klasse.
 *
 * Aufbau:
 * - Karosserie als glattes Gitter aus Querschnitten (34 Punkte je Schnitt, etwa alle 0,07–0,1 m): Schweller, Türfläche,
 *   Schulterlinie, Gürtellinie, Fensterrahmen, Scheibe, Dachkante. Ecken vorne/hinten in der Draufsicht gerundet,
 *   Stirnseiten leicht gewölbt und geneigt. Über jedem Rad ein echter Radausschnitt mit dunkler Radhausschale.
 * - Fenster: schwarzer Rahmen, schwarze B-Säule, Zier- oder Schwarzleiste an der Unterkante, Scheiben eingesetzt.
 * - Anbauteile (Lichter, Grill, Stoßfänger, Kennzeichen, Spiegel, Griffe …) liegen als Flächen auf der Karosserie.
 * - Räder mit Reifenflanke, Felgenhorn, Speichen, Felgenbett, Bremsscheibe, Nabe und Radmuttern.
 *
 * Zeichenaufrufe je Auto: Lack, Glas, Anbauteile (ein Atlas-Material mit Vertexfarben), Scheinwerfer, Rücklicht, 4 Räder = 9.
 * Maße in Metern, vorne = +Z, Räder als Knoten „wheel-front-left“ usw. (traffic.ts dreht und lenkt sie, X = Achse).
 * Die Vorlage hängt unter einem Knoten „masse“ mit Maßstab 1/SCALE, weil traffic.ts die Wurzel um SCALE vergrößert.
 */
export interface Station { z: number; belt: number; top: number; }
type LampDrl = 'top' | 'bottom' | 'L' | 'U' | 'full' | 'two' | 'none';
/** Leuchte auf der gerundeten Ecke: a/b = Anfang/Ende entlang der Kontur relativ zur Stirnkante (negativ = auf der Stirn),
 *  yi/yo = Höhe innen/außen (relativ zur Oberkante der Stirn), drl = Form des Tagfahrlichts bzw. Leuchtbilds */
interface Lamp { a: number; b: number; yi: [number, number]; yo: [number, number]; drl: LampDrl; proj?: number; }
interface Grille { w: number; wb: number; y0: number; y1: number; frame: 'chrome' | 'black' | 'body'; bars: number; vbars?: number; }
interface Face {
  lamp: Lamp; grille?: Grille; intake: { w: number; wb: number; y0: number; y1: number; bars?: number; frame?: 'chrome' };
  side?: { a: number; b: number; y0: number; y1: number; fog?: boolean }; skid?: boolean; plateY: number; low?: Lamp;
}
interface Back { lamp: Lamp; bar?: 'light' | 'chrome'; plateY: number; exhaust?: 0 | 1 | 2; diffuser?: boolean; refl?: boolean; }
interface Rim { type: '5' | '10' | 'double' | 'y' | 'multi' | '6' | 'aero' | 'steel' | 'truck'; size: number; tone?: 'silver' | 'dark' | 'bicolor'; }
export interface CarSpec {
  L: number; W: number; wheelR: number; wheelBase: number; ground: number; topInset: number; stations: Station[];
  /** Verschiebung der Achsen nach vorne (+) */ axle?: number; tireW?: number;
  /** Frontscheibe: z oben, z unten */ ws: [number, number];
  /** Heckscheibe: z oben, z unten (fehlt bei Kastenaufbau) */ rw?: [number, number];
  /** Seitenfenster: hinteres Ende, optional vorderes Ende */ dlo: [number] | [number, number];
  /** B-Säule, Teiler zum hinteren Dreiecksfenster, Teiler zum vorderen Dreiecksfenster (z) */ bp?: number; qp?: number; fq?: number;
  /** Rundung der Ecken in der Draufsicht vorn/hinten */ corner?: [number, number];
  /** Neigung der Stirn vorn/hinten (m je m Höhe) */ rake?: [number, number]; bulge?: [number, number];
  rim: Rim; face: Face; back: Back;
  strip?: 'chrome' | 'black'; aBlack?: boolean; cBlack?: boolean; roof?: 'black' | 'glass'; rails?: 'alu' | 'black';
  spoiler?: boolean; cladding?: boolean; bumperBlack?: boolean; fin?: boolean;
  /** Türfugen (z), sonst aus Achsen und B-Säule */ seams?: number[]; doors?: 0 | 2 | 4;
  /** offene Ladefläche (Pick-up): z hinten, z vorne (Stirnwand) */ bed?: [number, number];
  /** Fenster in den Hecktüren (Kastenwagen) */ capWin?: boolean;
}

const N = (z: number, belt: number, top = belt): Station => ({ z, belt, top });
const L = (a: number, b: number, yi: [number, number], yo: [number, number], drl: LampDrl, proj = 0): Lamp => ({ a, b, yi, yo, drl, proj });

export const SPECS: Record<string, CarSpec> = {
  // — Kleinwagen (Stadtauto 3 m 60): kurze Haube, steile Heckklappe, hohe Scheinwerfer —
  kleinwagen: { L: 3.6, W: 1.66, wheelR: 0.29, wheelBase: 2.4, axle: -0.08, ground: 0.14, topInset: 0.15, corner: [0.2, 0.15], rake: [0.45, 0.1], bulge: [0.04, 0.02],
    stations: [N(-1.8, 0.88), N(-1.74, 0.97, 1.08), N(-1.62, 0.98, 1.3), N(-1.42, 0.97, 1.47), N(0.1, 0.95, 1.5), N(0.5, 0.93, 1.32), N(1.0, 0.9, 0.95), N(1.45, 0.85), N(1.72, 0.79), N(1.8, 0.72)],
    ws: [0.25, 0.98], rw: [-1.45, -1.7], dlo: [-1.3], bp: -0.22, rim: { type: 'multi', size: 0.64 }, strip: 'black', fin: true,
    face: { lamp: L(-0.36, 0.24, [-0.16, -0.01], [-0.1, 0.05], 'bottom', 1), grille: { w: 0.22, wb: 0.2, y0: -0.12, y1: -0.04, frame: 'black', bars: 1 },
      intake: { w: 0.4, wb: 0.32, y0: 0.08, y1: 0.24 }, side: { a: -0.1, b: 0.06, y0: 0.1, y1: 0.2, fog: true }, plateY: 0.28 },
    back: { lamp: L(-0.16, 0.2, [-0.12, 0.2], [-0.12, 0.22], 'U'), plateY: 0.5, refl: true } },
  // — Supermini (4,0 m, fünftürig) —
  supermini: { L: 4.0, W: 1.73, wheelR: 0.3, wheelBase: 2.55, axle: -0.095, ground: 0.14, topInset: 0.16, corner: [0.22, 0.17], rake: [0.5, 0.15], bulge: [0.04, 0.02],
    stations: [N(-2.0, 0.88), N(-1.94, 0.98, 1.05), N(-1.84, 1.0, 1.15), N(-1.55, 0.99, 1.4), N(-1.25, 0.98, 1.47), N(0.05, 0.96, 1.48), N(0.55, 0.94, 1.3), N(1.08, 0.92, 0.95), N(1.62, 0.87), N(1.92, 0.8), N(2.0, 0.72)],
    ws: [0.3, 1.06], rw: [-1.3, -1.86], dlo: [-1.18], bp: -0.15, rim: { type: '5', size: 0.64 }, strip: 'black', fin: true,
    face: { lamp: L(-0.44, 0.22, [-0.13, -0.01], [-0.06, 0.04], 'L', 1), grille: { w: 0.26, wb: 0.22, y0: -0.12, y1: -0.04, frame: 'chrome', bars: 0 },
      intake: { w: 0.46, wb: 0.36, y0: 0.08, y1: 0.26, bars: 1 }, side: { a: -0.12, b: 0.05, y0: 0.1, y1: 0.2 }, plateY: 0.32 },
    back: { lamp: L(-0.3, 0.2, [-0.14, 0.02], [-0.1, 0.06], 'L'), plateY: 0.52, refl: true } },
  // — Kompaktklasse (4,3 m Schrägheck, breiter Grill zwischen flachen Scheinwerfern) —
  kompakt: { L: 4.3, W: 1.8, wheelR: 0.31, wheelBase: 2.64, axle: -0.09, ground: 0.14, topInset: 0.17, corner: [0.22, 0.18], rake: [0.45, 0.15], bulge: [0.04, 0.02],
    stations: [N(-2.15, 0.88), N(-2.09, 0.98, 1.02), N(-1.95, 1.0, 1.1), N(-1.62, 1.0, 1.38), N(-1.3, 0.99, 1.45), N(0.1, 0.96, 1.46), N(0.6, 0.94, 1.28), N(1.1, 0.92, 0.95), N(1.7, 0.86), N(2.05, 0.8), N(2.15, 0.72)],
    ws: [0.22, 1.08], rw: [-1.36, -1.93], dlo: [-1.22], bp: -0.12, rim: { type: '10', size: 0.66 }, strip: 'chrome', fin: true,
    face: { lamp: L(-0.46, 0.2, [-0.12, -0.01], [-0.08, 0.03], 'bottom', 2), grille: { w: 0.3, wb: 0.3, y0: -0.12, y1: -0.03, frame: 'black', bars: 2 },
      intake: { w: 0.48, wb: 0.38, y0: 0.08, y1: 0.26, bars: 2 }, side: { a: -0.14, b: 0.04, y0: 0.1, y1: 0.2, fog: true }, plateY: 0.32 },
    back: { lamp: L(-0.32, 0.18, [-0.13, 0.0], [-0.1, 0.03], 'L'), plateY: 0.5, refl: true } },
  // — Kompakt-Sportler (tiefer, große dunkle Felgen, Dachspoiler, große Lufteinlässe, Doppelrohr) —
  'kompakt-sport': { L: 4.32, W: 1.8, wheelR: 0.32, wheelBase: 2.64, axle: -0.08, ground: 0.11, topInset: 0.18, corner: [0.22, 0.18], rake: [0.5, 0.2], bulge: [0.04, 0.02],
    stations: [N(-2.16, 0.86), N(-2.1, 0.96, 1.0), N(-1.96, 0.98, 1.08), N(-1.62, 0.98, 1.34), N(-1.3, 0.97, 1.41), N(0.1, 0.94, 1.42), N(0.6, 0.92, 1.24), N(1.1, 0.9, 0.93), N(1.7, 0.84), N(2.06, 0.77), N(2.16, 0.68)],
    ws: [0.22, 1.08], rw: [-1.36, -1.94], dlo: [-1.22], bp: -0.5, doors: 2, rim: { type: 'y', size: 0.74, tone: 'dark' }, strip: 'black', spoiler: true, fin: true,
    face: { lamp: L(-0.44, 0.22, [-0.1, -0.01], [-0.05, 0.03], 'L', 2), grille: { w: 0.32, wb: 0.36, y0: -0.16, y1: -0.03, frame: 'black', bars: 0 },
      intake: { w: 0.52, wb: 0.46, y0: 0.05, y1: 0.24, bars: 0 }, side: { a: -0.2, b: 0.06, y0: 0.06, y1: 0.26 }, plateY: 0.32 },
    back: { lamp: L(-0.32, 0.18, [-0.11, -0.01], [-0.08, 0.01], 'L'), plateY: 0.5, exhaust: 2, diffuser: true } },
  // — Mittelklasse-Limousine (Stufenheck: lange Haube, flache Frontscheibe, eigener Kofferraumdeckel) —
  limousine: { L: 4.85, W: 1.85, wheelR: 0.33, wheelBase: 2.84, axle: 0.105, ground: 0.14, topInset: 0.19, corner: [0.24, 0.24], rake: [0.4, 0.3], bulge: [0.05, 0.03],
    stations: [N(-2.425, 0.9), N(-2.36, 0.99), N(-2.1, 1.02, 1.03), N(-1.65, 1.02, 1.06), N(-1.2, 1.0, 1.3), N(-0.75, 0.98, 1.43), N(-0.1, 0.97, 1.45), N(0.37, 0.96, 1.42), N(0.8, 0.94, 1.2), N(1.22, 0.92, 0.94), N(1.9, 0.86), N(2.33, 0.8), N(2.425, 0.72)],
    ws: [0.4, 1.2], rw: [-0.8, -1.6], dlo: [-1.1], qp: -0.85, bp: -0.15, rim: { type: '6', size: 0.66 }, strip: 'chrome', fin: true,
    face: { lamp: L(-0.46, 0.22, [-0.11, -0.01], [-0.07, 0.03], 'top', 2), grille: { w: 0.3, wb: 0.26, y0: -0.16, y1: -0.02, frame: 'chrome', bars: 3 },
      intake: { w: 0.46, wb: 0.4, y0: 0.08, y1: 0.22, bars: 1 }, side: { a: -0.16, b: 0.04, y0: 0.1, y1: 0.18, fog: true }, plateY: 0.32 },
    back: { lamp: L(-0.34, 0.2, [-0.13, -0.01], [-0.1, 0.0], 'L'), plateY: 0.42, exhaust: 1, refl: true } },
  // — Oberklasse (5,0 m, sehr lange Haube, großer stehender Chromgrill, Hinterradantrieb-Proportion) —
  oberklasse: { L: 5.0, W: 1.9, wheelR: 0.34, wheelBase: 3.0, axle: 0.15, ground: 0.14, topInset: 0.2, corner: [0.22, 0.24], rake: [0.3, 0.3], bulge: [0.04, 0.03],
    stations: [N(-2.5, 0.92), N(-2.43, 1.01), N(-2.15, 1.04, 1.05), N(-1.72, 1.04, 1.08), N(-1.25, 1.02, 1.32), N(-0.8, 1.0, 1.45), N(-0.1, 0.99, 1.47), N(0.4, 0.98, 1.44), N(0.83, 0.96, 1.22), N(1.25, 0.94, 0.96), N(1.95, 0.88), N(2.4, 0.83), N(2.5, 0.75)],
    ws: [0.43, 1.23], rw: [-0.85, -1.66], dlo: [-1.18], qp: -0.92, bp: -0.12, rim: { type: 'double', size: 0.7, tone: 'bicolor' }, strip: 'chrome', fin: true,
    face: { lamp: L(-0.4, 0.24, [-0.1, -0.01], [-0.07, 0.02], 'U', 2), grille: { w: 0.28, wb: 0.28, y0: -0.3, y1: -0.01, frame: 'chrome', bars: 5 },
      intake: { w: 0.56, wb: 0.5, y0: 0.07, y1: 0.17, frame: 'chrome' }, side: { a: -0.18, b: 0.04, y0: 0.08, y1: 0.22 }, plateY: 0.24 },
    back: { lamp: L(-0.4, 0.2, [-0.11, -0.01], [-0.09, 0.0], 'L'), bar: 'chrome', plateY: 0.44, exhaust: 2, refl: true } },
  // — Elektro-Limousine (glattes Fließheck, Glasdach, geschlossene Front, Lichtband) —
  elektro: { L: 4.7, W: 1.87, wheelR: 0.34, wheelBase: 2.88, axle: 0.0, ground: 0.13, topInset: 0.21, corner: [0.26, 0.24], rake: [0.6, 0.3], bulge: [0.05, 0.03],
    stations: [N(-2.35, 0.92), N(-2.28, 1.0), N(-2.05, 1.02, 1.04), N(-1.75, 1.02, 1.12), N(-1.2, 1.0, 1.33), N(-0.6, 0.99, 1.43), N(0.25, 0.97, 1.44), N(0.7, 0.95, 1.22), N(1.15, 0.92, 0.95), N(1.85, 0.84), N(2.27, 0.74), N(2.35, 0.64)],
    ws: [0.32, 1.15], rw: [-0.7, -1.78], dlo: [-1.15], bp: -0.1, rim: { type: 'aero', size: 0.7, tone: 'bicolor' }, roof: 'glass', strip: 'black',
    face: { lamp: L(-0.36, 0.26, [-0.07, -0.01], [-0.04, 0.03], 'full', 0),
      intake: { w: 0.56, wb: 0.5, y0: 0.06, y1: 0.15 }, side: { a: -0.12, b: 0.04, y0: 0.06, y1: 0.2 }, plateY: 0.27 },
    back: { lamp: L(-0.34, 0.2, [-0.07, -0.01], [-0.06, 0.0], 'full'), bar: 'light', plateY: 0.4, diffuser: true } },
  // — Kombi (langes flaches Dach mit Reling, fast senkrechte Heckklappe, drittes Seitenfenster) —
  kombi: { L: 4.8, W: 1.83, wheelR: 0.33, wheelBase: 2.8, axle: 0.08, ground: 0.15, topInset: 0.17, corner: [0.22, 0.14], rake: [0.4, 0.08], bulge: [0.04, 0.02],
    stations: [N(-2.4, 0.9), N(-2.35, 1.0, 1.1), N(-2.26, 1.0, 1.36), N(-2.12, 1.0, 1.45), N(-1.0, 0.99, 1.47), N(0.25, 0.97, 1.46), N(0.68, 0.95, 1.26), N(1.12, 0.93, 0.95), N(1.8, 0.87), N(2.3, 0.8), N(2.4, 0.72)],
    ws: [0.28, 1.1], rw: [-2.15, -2.34], dlo: [-2.02], bp: -0.12, qp: -1.32, rails: 'alu', rim: { type: '5', size: 0.66 }, strip: 'chrome', fin: true,
    face: { lamp: L(-0.46, 0.2, [-0.13, -0.01], [-0.09, 0.03], 'bottom', 2), grille: { w: 0.3, wb: 0.27, y0: -0.15, y1: -0.02, frame: 'chrome', bars: 0, vbars: 9 },
      intake: { w: 0.46, wb: 0.4, y0: 0.08, y1: 0.22, bars: 1 }, side: { a: -0.14, b: 0.04, y0: 0.1, y1: 0.18, fog: true }, plateY: 0.32 },
    back: { lamp: L(-0.16, 0.16, [-0.14, 0.26], [-0.14, 0.28], 'L'), plateY: 0.5, refl: true } },
  // — Coupé (zweitürig, flach, Fließheck, lange Tür, rahmenlose Scheiben) —
  coupe: { L: 4.6, W: 1.85, wheelR: 0.34, wheelBase: 2.75, axle: 0.045, ground: 0.12, topInset: 0.22, corner: [0.24, 0.24], rake: [0.5, 0.35], bulge: [0.05, 0.03],
    stations: [N(-2.3, 0.88), N(-2.23, 0.96), N(-2.0, 0.98, 1.0), N(-1.7, 0.97, 1.1), N(-1.0, 0.96, 1.29), N(-0.3, 0.95, 1.36), N(0.25, 0.94, 1.33), N(0.68, 0.92, 1.12), N(1.12, 0.9, 0.92), N(1.8, 0.84), N(2.22, 0.77), N(2.3, 0.68)],
    ws: [0.3, 1.1], rw: [-0.65, -1.82], dlo: [-1.25], qp: -0.6, doors: 2, seams: [1.03, -0.56], rim: { type: 'multi', size: 0.74, tone: 'dark' }, strip: 'chrome', fin: true,
    face: { lamp: L(-0.4, 0.26, [-0.09, -0.01], [-0.05, 0.04], 'L', 2), grille: { w: 0.26, wb: 0.36, y0: -0.26, y1: -0.05, frame: 'black', bars: 0 },
      intake: { w: 0.56, wb: 0.56, y0: 0.06, y1: 0.12 }, side: { a: -0.2, b: 0.06, y0: 0.07, y1: 0.26 }, plateY: 0.24 },
    back: { lamp: L(-0.36, 0.2, [-0.08, -0.01], [-0.07, 0.0], 'L'), bar: 'light', plateY: 0.42, exhaust: 2, diffuser: true } },
  // — Kleiner Crossover (hoch, Beplankung, schwarzes Dach, geteilte Scheinwerfer) —
  crossover: { L: 4.25, W: 1.8, wheelR: 0.35, wheelBase: 2.6, axle: -0.06, ground: 0.2, topInset: 0.16, corner: [0.2, 0.15], rake: [0.4, 0.1], bulge: [0.04, 0.02],
    stations: [N(-2.125, 0.95), N(-2.06, 1.05, 1.15), N(-1.95, 1.07, 1.3), N(-1.65, 1.07, 1.52), N(-1.35, 1.06, 1.57), N(0.1, 1.04, 1.58), N(0.6, 1.02, 1.38), N(1.12, 0.99, 1.02), N(1.75, 0.95), N(2.05, 0.9), N(2.125, 0.82)],
    ws: [0.2, 1.1], rw: [-1.4, -1.95], dlo: [-1.33], bp: -0.12, rim: { type: '5', size: 0.64, tone: 'bicolor' }, cladding: true, roof: 'black', cBlack: true, strip: 'black', rails: 'black', fin: true,
    face: { lamp: L(-0.42, 0.24, [-0.05, -0.005], [-0.02, 0.03], 'full', 0), low: L(-0.3, 0.14, [-0.3, -0.16], [-0.26, -0.14], 'none', 2),
      grille: { w: 0.28, wb: 0.26, y0: -0.13, y1: -0.03, frame: 'black', bars: 2 }, intake: { w: 0.46, wb: 0.4, y0: 0.07, y1: 0.2 }, skid: true, plateY: 0.3 },
    back: { lamp: L(-0.3, 0.2, [-0.14, -0.01], [-0.11, 0.02], 'U'), plateY: 0.52, refl: true, diffuser: true } },
  // — Kompakt-SUV (1,68 m, Dachreling, Beplankung, Unterfahrschutz) —
  'kompakt-suv': { L: 4.5, W: 1.85, wheelR: 0.37, wheelBase: 2.68, axle: -0.08, ground: 0.21, topInset: 0.15, corner: [0.2, 0.15], rake: [0.35, 0.08], bulge: [0.04, 0.02],
    stations: [N(-2.25, 1.0), N(-2.19, 1.1, 1.22), N(-2.08, 1.12, 1.42), N(-1.85, 1.12, 1.62), N(-1.6, 1.11, 1.67), N(0.15, 1.09, 1.68), N(0.68, 1.07, 1.45), N(1.18, 1.05, 1.08), N(1.85, 1.01), N(2.17, 0.96), N(2.25, 0.88)],
    ws: [0.28, 1.16], rw: [-1.65, -2.1], dlo: [-1.62], bp: -0.05, qp: -1.15, rails: 'alu', cladding: true, rim: { type: 'double', size: 0.66 }, strip: 'chrome', fin: true,
    face: { lamp: L(-0.44, 0.22, [-0.14, -0.01], [-0.09, 0.04], 'L', 2), grille: { w: 0.3, wb: 0.28, y0: -0.22, y1: -0.02, frame: 'chrome', bars: 3 },
      intake: { w: 0.48, wb: 0.42, y0: 0.08, y1: 0.22 }, side: { a: -0.14, b: 0.04, y0: 0.1, y1: 0.2, fog: true }, skid: true, plateY: 0.32 },
    back: { lamp: L(-0.3, 0.2, [-0.15, -0.01], [-0.11, 0.03], 'L'), plateY: 0.54, refl: true, diffuser: true } },
  // — Großer SUV (1,78 m, kantig, großer stehender Grill, Reling) —
  'gross-suv': { L: 4.95, W: 1.96, wheelR: 0.4, wheelBase: 2.98, axle: -0.05, ground: 0.22, topInset: 0.13, corner: [0.16, 0.12], rake: [0.12, 0.05], bulge: [0.03, 0.01],
    stations: [N(-2.475, 1.04), N(-2.42, 1.14, 1.4), N(-2.34, 1.16, 1.68), N(-2.15, 1.16, 1.76), N(0.35, 1.14, 1.78), N(0.85, 1.12, 1.52), N(1.32, 1.1, 1.14), N(2.0, 1.08), N(2.4, 1.05), N(2.475, 0.98)],
    ws: [0.5, 1.3], rw: [-2.18, -2.4], dlo: [-2.1], bp: 0.05, qp: -1.35, rails: 'alu', cladding: true, rim: { type: '6', size: 0.68 }, strip: 'chrome', fin: true,
    face: { lamp: L(-0.44, 0.18, [-0.16, -0.01], [-0.14, 0.0], 'U', 2), grille: { w: 0.4, wb: 0.4, y0: -0.34, y1: -0.01, frame: 'chrome', bars: 4 },
      intake: { w: 0.52, wb: 0.48, y0: 0.08, y1: 0.22 }, side: { a: -0.16, b: 0.04, y0: 0.12, y1: 0.22, fog: true }, skid: true, plateY: 0.36 },
    back: { lamp: L(-0.16, 0.16, [-0.26, 0.16], [-0.26, 0.18], 'U'), plateY: 0.56, refl: true, exhaust: 2 } },
  // — Kompakt-Van (Familien-Van, lange flache Frontscheibe mit vorderem Dreiecksfenster) —
  minivan: { L: 4.55, W: 1.83, wheelR: 0.33, wheelBase: 2.78, axle: -0.12, ground: 0.15, topInset: 0.14, corner: [0.32, 0.2], rake: [0.7, 0.12],
    stations: [N(-2.275, 0.9), N(-2.22, 1.0, 1.45), N(-2.1, 1.0, 1.64), N(-1.75, 1.0, 1.68), N(0.4, 0.98, 1.69), N(1.15, 0.96, 1.25), N(1.5, 0.93, 0.98), N(1.95, 0.86), N(2.21, 0.76), N(2.275, 0.64)],
    ws: [0.55, 1.48], rw: [-1.85, -2.2], dlo: [-1.95, 0.95], fq: 0.88, bp: 0.05, qp: -1.25, rim: { type: '10', size: 0.62 }, strip: 'black', rails: 'black', fin: true,
    face: { lamp: L(-0.26, 0.44, [-0.12, -0.01], [-0.02, 0.12], 'top', 2), grille: { w: 0.28, wb: 0.24, y0: -0.08, y1: -0.02, frame: 'chrome', bars: 1 },
      intake: { w: 0.46, wb: 0.38, y0: 0.08, y1: 0.24, bars: 1 }, side: { a: -0.16, b: 0.04, y0: 0.1, y1: 0.18, fog: true }, plateY: 0.3 },
    back: { lamp: L(-0.06, 0.12, [-0.16, 0.36], [-0.16, 0.38], 'L'), plateY: 0.52, refl: true } },
  // — Transporter (Kastenwagen, Fenster nur vorne und in den Hecktüren, schwarze Stoßfänger, Stahlfelgen) —
  transporter: { L: 5.4, W: 2.0, wheelR: 0.36, wheelBase: 3.4, axle: 0.15, ground: 0.19, topInset: 0.07, corner: [0.22, 0.1], rake: [0.12, 0.0], bulge: [0.03, 0.0],
    stations: [N(-2.7, 1.0, 2.4), N(-2.62, 1.0, 2.47), N(0.9, 1.0, 2.5), N(1.35, 1.0, 2.42), N(1.75, 1.0, 1.95), N(2.15, 0.98, 1.3), N(2.55, 0.92), N(2.7, 0.82)],
    ws: [1.5, 2.12], dlo: [0.95], seams: [1.95, 0.92, 0.9, -0.3], doors: 0, capWin: true, bumperBlack: true, rim: { type: 'steel', size: 0.56 }, strip: 'black',
    face: { lamp: L(-0.3, 0.18, [-0.2, -0.02], [-0.16, 0.0], 'bottom', 2), grille: { w: 0.52, wb: 0.5, y0: -0.2, y1: -0.04, frame: 'black', bars: 3 },
      intake: { w: 0.5, wb: 0.48, y0: 0.1, y1: 0.2 }, plateY: 0.3 },
    back: { lamp: L(0.0, 0.12, [0.14, 0.62], [0.14, 0.64], 'two'), plateY: 0.36, refl: true } },
  // — Pick-up (Doppelkabine, offene Ladefläche, großer Chromgrill) —
  pickup: { L: 5.3, W: 1.86, wheelR: 0.39, wheelBase: 3.1, axle: 0.0, ground: 0.24, topInset: 0.12, corner: [0.24, 0.1], rake: [0.12, 0.0], bulge: [0.03, 0.0],
    bed: [-2.65, -0.8],
    stations: [N(-2.65, 1.12), N(-2.6, 1.15), N(-0.82, 1.15), N(-0.78, 1.15, 1.76), N(-0.62, 1.15, 1.8), N(0.65, 1.14, 1.82), N(1.15, 1.12, 1.45), N(1.5, 1.1, 1.16), N(2.2, 1.06), N(2.58, 0.98), N(2.65, 0.88)],
    ws: [0.72, 1.48], dlo: [-0.66], bp: 0.12, rails: 'black', rim: { type: '6', size: 0.6 }, strip: 'chrome', cladding: true,
    face: { lamp: L(-0.42, 0.2, [-0.14, -0.01], [-0.12, 0.0], 'L', 2), grille: { w: 0.5, wb: 0.48, y0: -0.3, y1: -0.01, frame: 'chrome', bars: 2, vbars: 5 },
      intake: { w: 0.5, wb: 0.46, y0: 0.06, y1: 0.18 }, side: { a: -0.18, b: 0.04, y0: 0.08, y1: 0.18, fog: true }, skid: true, plateY: 0.3 },
    back: { lamp: L(-0.04, 0.1, [-0.42, -0.02], [-0.42, -0.02], 'two'), plateY: 0.48, refl: true } },

  // — Nutzfahrzeuge —
  hochdachkombi: { L: 4.4, W: 1.82, wheelR: 0.32, wheelBase: 2.75, axle: -0.05, ground: 0.17, topInset: 0.08, corner: [0.3, 0.1], rake: [0.3, 0.0],
    stations: [N(-2.2, 1.0, 1.78), N(-2.14, 1.0, 1.84), N(-0.3, 1.0, 1.86), N(0.3, 0.99, 1.84), N(0.85, 0.97, 1.42), N(1.22, 0.94, 1.03), N(1.8, 0.88), N(2.13, 0.78), N(2.2, 0.68)],
    ws: [0.5, 1.2], dlo: [0.02], seams: [1.25, 0.0, -0.05, -1.1], doors: 0, capWin: true, bumperBlack: true, rim: { type: 'steel', size: 0.58 }, strip: 'black',
    face: { lamp: L(-0.28, 0.24, [-0.13, -0.01], [-0.08, 0.04], 'bottom', 1), grille: { w: 0.3, wb: 0.28, y0: -0.1, y1: -0.03, frame: 'black', bars: 2 },
      intake: { w: 0.42, wb: 0.38, y0: 0.1, y1: 0.22 }, plateY: 0.3 },
    back: { lamp: L(0.0, 0.1, [0.0, 0.56], [0.0, 0.58], 'two'), plateY: 0.36, refl: true } },
  lkw: { L: 6.6, W: 2.25, wheelR: 0.47, wheelBase: 3.9, axle: 0.35, ground: 0.5, topInset: 0.1, tireW: 0.3, corner: [0.16, 0.06], rake: [0.04, 0.0], bulge: [0.02, 0.0],
    stations: [N(1.25, 1.5, 2.8), N(1.32, 1.52, 2.85), N(2.9, 1.52, 2.87), N(3.03, 1.52, 2.72), N(3.2, 1.49, 1.62), N(3.3, 1.43)],
    ws: [3.03, 3.19], dlo: [1.6], seams: [3.1, 1.55], doors: 0, rim: { type: 'truck', size: 0.56 }, strip: 'black', bumperBlack: true,
    face: { lamp: L(-0.26, 0.06, [-0.84, -0.7], [-0.84, -0.7], 'bottom', 2), grille: { w: 0.72, wb: 0.72, y0: -0.6, y1: -0.06, frame: 'black', bars: 6 },
      intake: { w: 0.5, wb: 0.5, y0: 0.06, y1: 0.12 }, plateY: 0.1 },
    back: { lamp: L(0.0, 0.1, [-0.2, -0.1], [-0.2, -0.1], 'full'), plateY: 0.3 } },
  // — Stadtbus (12 m Niederflur, große Seitenfenster, fast senkrechte Front mit großer Scheibe) —
  stadtbus: { L: 12.0, W: 2.55, wheelR: 0.48, wheelBase: 5.9, axle: 0.35, ground: 0.3, topInset: 0.06, tireW: 0.3, corner: [0.25, 0.18], rake: [0.04, 0.0], bulge: [0.02, 0.0],
    stations: [N(-6.0, 1.05, 2.9), N(-5.9, 1.05, 3.02), N(5.6, 1.05, 3.05), N(5.85, 1.0, 2.98), N(5.97, 0.92, 2.2), N(6.0, 0.85)],
    ws: [5.86, 5.99], dlo: [-5.6, 5.55], seams: [5.5, 4.3, 0.6, -0.6], doors: 0, bumperBlack: true, rim: { type: 'truck', size: 0.6 }, strip: 'black',
    face: { lamp: L(-0.3, 0.12, [-0.62, -0.48], [-0.62, -0.48], 'bottom', 2), grille: { w: 0.5, wb: 0.5, y0: -0.75, y1: -0.66, frame: 'black', bars: 2 },
      intake: { w: 0.5, wb: 0.48, y0: 0.06, y1: 0.12 }, plateY: 0.14 },
    back: { lamp: L(0.0, 0.1, [-1.6, -1.2], [-1.6, -1.2], 'full'), plateY: 0.3 } },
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

// ————————————————————————————— Materialien —————————————————————————————
/** Bereiche des Atlas-Materials „autoteile“: [Rauheit, Metall, Leuchtfarbe] – gewählt über die UV-Koordinate */
const REGS: Array<[number, number, [number, number, number]]> = [
  [0.75, 0, [0, 0, 0]],      // 0 matt: Kunststoff, Gummi-Dichtungen, Radhaus
  [0.2, 0, [0, 0, 0]],       // 1 glanz: Klavierlack-Schwarz, Schilder, Aufbau
  [0.07, 1, [0, 0, 0]],      // 2 chrom
  [0.26, 0.92, [0, 0, 0]],   // 3 alu (Felgen, Reling)
  [0.92, 0, [0, 0, 0]],      // 4 gummi (Reifen)
  [0.3, 0, [0.15, 0.4, 1]],  // 5 blaulicht (leuchtet)
  [0.45, 0.65, [0, 0, 0]],   // 6 stahl (Stahlfelge, Bremsscheibe, Unterfahrschutz)
  [0.05, 0.55, [0, 0, 0]],   // 7 linse (Lampengehäuse, Spiegelglas)
];
const NREG = REGS.length, MATT = 0, GLANZ = 1, CHROM = 2, ALU = 3, GUMMI = 4, BLAU = 5, STAHL = 6, LINSE = 7;

interface Mats { paints: PBRMaterial[]; glass: PBRMaterial; parts: PBRMaterial; head: StandardMaterial; tail: StandardMaterial; orange: PBRMaterial; white: PBRMaterial; }
let shared: Mats | null = null; let sharedScene: Scene | null = null;
function mats(scene: Scene): Mats {
  if (shared && sharedScene === scene) return shared;
  const lack = (n: string, c: Color3, metal = 0.55) => { const m = new PBRMaterial(n, scene); m.albedoColor = c; m.metallic = metal; m.roughness = 0.32;
    m.clearCoat.isEnabled = true; m.clearCoat.intensity = 1; m.clearCoat.roughness = 0.04; m.backFaceCulling = false; m.twoSidedLighting = true; return m; };
  const glass = new PBRMaterial('autoglas', scene); glass.albedoColor = new Color3(0.11, 0.13, 0.15); glass.metallic = 0.7; glass.roughness = 0.05;
  glass.backFaceCulling = false; glass.twoSidedLighting = true;
  // Atlas: Vertexfarbe = Grundfarbe, 8×1-Textur = Rauheit/Metall bzw. Leuchten je Bereich
  const mr = new Uint8Array(NREG * 4), em = new Uint8Array(NREG * 4);
  REGS.forEach(([r, m, e], i) => { mr.set([255, Math.round(r * 255), Math.round(m * 255), 255], i * 4); em.set([...e.map(x => Math.round(x * 255)), 255], i * 4); });
  const tex = (d: Uint8Array, n: string) => { const t = new RawTexture(d, NREG, 1, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Texture.NEAREST_SAMPLINGMODE); t.name = n;
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; return t; };
  const parts = new PBRMaterial('autoteile', scene); parts.albedoColor = Color3.White(); parts.metallic = 1; parts.roughness = 1;
  parts.metallicTexture = tex(mr, 'autoteile_mr'); parts.useRoughnessFromMetallicTextureGreen = true; parts.useMetallnessFromMetallicTextureBlue = true;
  parts.useRoughnessFromMetallicTextureAlpha = false; parts.emissiveTexture = tex(em, 'autoteile_leucht'); parts.emissiveColor = Color3.White();
  parts.backFaceCulling = false; parts.twoSidedLighting = true;
  // Scheinwerfer/Rücklicht: eigene Materialien (Namen bleiben), Leuchtstärke regelt die Tag/Nacht-Steuerung
  const em2 = (n: string, d: Color3, e: Color3) => { const m = new StandardMaterial(n, scene); m.diffuseColor = d; m.emissiveColor = e; m.specularColor = new Color3(0.9, 0.9, 0.9);
    m.specularPower = 96; m.backFaceCulling = false; return m; };
  shared = {
    paints: PAINTS.map(([c], i) => lack('autolack' + i, c)), glass, parts,
    head: em2('scheinwerfer', new Color3(0.75, 0.75, 0.75), new Color3(0.8, 0.82, 0.85)), tail: em2('ruecklicht', new Color3(0.45, 0.02, 0.02), new Color3(0.42, 0.01, 0.01)),
    orange: lack('kommunal_orange', new Color3(0.9, 0.4, 0.04), 0.2), white: lack('lack_weiss', new Color3(0.93, 0.93, 0.92), 0.2),
  };
  sharedScene = scene;
  return shared;
}
/** Lack-Material Nr. i (für zufällige Farben je Auto) */
export function paint(scene: Scene, i: number) { return mats(scene).paints[i % PAINTS.length]; }

// ————————————————————————————— Geometrie-Helfer —————————————————————————————
type V3 = [number, number, number]; type C3 = [number, number, number]; type P2 = [number, number];
interface Hit { p: V3; n: V3; }
const WHITE: C3 = [1, 1, 1];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const norm = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / Math.max(1e-6, b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Sammelt Dreiecke mit Normale, Vertexfarbe und Atlas-Bereich; die Dreiecke werden an den Normalen ausgerichtet. */
class MB {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = []; mx = 1;
  get n() { return this.pos.length / 3; }
  v(p: ArrayLike<number>, n: ArrayLike<number>, reg = 0, c: C3 = WHITE) {
    this.pos.push(p[0] * this.mx, p[1], p[2]); this.nor.push(n[0] * this.mx, n[1], n[2]); this.uv.push((reg + 0.5) / NREG, 0.5); this.col.push(c[0], c[1], c[2], 1);
    return this.n - 1;
  }
  /** Dreieck; Umlaufsinn so, dass die Vorderseite zur Vertex-Normale zeigt (Babylon: Reihenfolge a,c,b) */
  tri(a: number, b: number, c: number) {
    const P = this.pos, Nn = this.nor, A = a * 3, B = b * 3, C = c * 3;
    const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (fx * fx + fy * fy + fz * fz < 1e-14) return;
    const s = fx * (Nn[A] + Nn[B] + Nn[C]) + fy * (Nn[A + 1] + Nn[B + 1] + Nn[C + 1]) + fz * (Nn[A + 2] + Nn[B + 2] + Nn[C + 2]);
    if (s >= 0) this.idx.push(a, c, b); else this.idx.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number) { this.tri(a, b, c); this.tri(a, c, d); }
  build(name: string, scene: Scene, mat: Material, colors: boolean): Mesh | null {
    if (!this.idx.length) return null;
    const vd = new VertexData(); vd.positions = this.pos; vd.normals = this.nor; vd.indices = this.idx; vd.uvs = this.uv;
    if (colors) vd.colors = this.col;
    const m = new Mesh(name, scene); vd.applyToMesh(m, false); m.material = mat; m.isPickable = true;
    return m;
  }
}

/** Quader mit Achsen A und halben Kantenlängen h (flache Normalen) */
function box(g: MB, c: V3, A: [V3, V3, V3], h: V3, reg: number, col: C3) {
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const i = (k + 1) % 3, j = (k + 2) % 3, f = (a: number, b: number): V3 => [0, 1, 2].map(d => c[d] + s * h[k] * A[k][d] + a * h[i] * A[i][d] + b * h[j] * A[j][d]) as V3;
    const n = A[k].map(x => x * s);
    g.quad(g.v(f(-1, -1), n, reg, col), g.v(f(1, -1), n, reg, col), g.v(f(1, 1), n, reg, col), g.v(f(-1, 1), n, reg, col));
  }
}
const AX: [V3, V3, V3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const cube = (g: MB, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, reg: number, col: C3) =>
  box(g, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], AX, [Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, Math.abs(z1 - z0) / 2], reg, col);

/** monotone kubische Interpolation (kein Überschwingen am Pick-up-Stufenprofil) */
function pchip(xs: number[], ys: number[]) {
  const n = xs.length, h: number[] = [], dl: number[] = [], d: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; dl[i] = (ys[i + 1] - ys[i]) / h[i]; }
  d[0] = dl[0]; d[n - 1] = dl[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (dl[i - 1] * dl[i] <= 0) d[i] = 0;
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; d[i] = (w1 + w2) / (w1 / dl[i - 1] + w2 / dl[i]); }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * d[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * d[i + 1];
  };
}

// ————————————————————————————— Karosserie —————————————————————————————
interface Sec { z: number; s: number; th: number; end: number; belt: number; top: number; g: number; yb: number; bed: boolean; R: P2[]; }
/** Punkte je Querschnitt: rechte Hälfte R[0..17] (Bodenmitte → Dachmitte), linke Hälfte gespiegelt */
const NR = 34;
/** Index der rechten Hälfte für Gitterzelle j (zwischen Punkt j und j+1) */
const cellOf = (j: number) => (j <= 16 ? j : 33 - j);

/** Farben im Atlas */
const K = {
  dunkel: [0.025, 0.025, 0.027] as C3, schwarz: [0.012, 0.012, 0.014] as C3, chrom: [0.9, 0.9, 0.92] as C3, kunststoff: [0.035, 0.036, 0.038] as C3,
  silber: [0.62, 0.63, 0.65] as C3, weiss: [0.9, 0.9, 0.88] as C3, blau: [0.02, 0.12, 0.55] as C3, gelb: [0.95, 0.72, 0.04] as C3, rot: [0.7, 0.03, 0.03] as C3,
};

class Body {
  spec: CarSpec; w: number; R: number; Rb: number; tw: number; wz: [number, number]; secs: Sec[] = [];
  zF: number; zR: number; rF: number; rR: number; belt: (z: number) => number; top: (z: number) => number;
  wsB: [number, number]; rwB: [number, number] | null; dlo0: number; dlo1: number;
  fr: [number, number]; rr: [number, number]; gF = 0; gR = 0;
  constructor(spec: CarSpec) {
    this.spec = spec; const st = spec.stations, w = this.w = spec.W / 2, R = this.R = spec.wheelR, ax = spec.axle ?? 0;
    this.Rb = R * 1.12; this.tw = spec.tireW ?? 0.235;
    this.wz = [spec.wheelBase / 2 + ax, -spec.wheelBase / 2 + ax];
    this.zF = st[st.length - 1].z; this.zR = st[0].z;
    const zs = st.map(s => s.z); this.belt = pchip(zs, st.map(s => s.belt)); const tp = pchip(zs, st.map(s => s.top));
    this.top = (z: number) => Math.max(this.belt(z), tp(z));
    const ovF = this.zF - this.wz[0], ovR = this.wz[1] - this.zR;
    this.rF = clamp(spec.corner?.[0] ?? 0.3, 0.08, Math.max(0.08, ovF - this.Rb - 0.05));
    this.rR = clamp(spec.corner?.[1] ?? 0.25, 0.06, Math.max(0.06, ovR - this.Rb - 0.05));
    // Frontscheibe/Heckscheibe: Rahmenbreite entlang der Fläche umgerechnet in z
    const slope = (z: number) => Math.abs(this.top(z + 0.01) - this.top(z - 0.01)) / 0.02;
    const dz = (z: number, f: number) => f / Math.hypot(1, slope(z));
    this.wsB = [dz(spec.ws[0] + 0.03, 0.07), dz(spec.ws[1] - 0.03, 0.09)];
    this.rwB = spec.rw ? [dz(spec.rw[0] - 0.03, 0.05), dz(spec.rw[1] + 0.03, 0.06)] : null;
    this.dlo0 = spec.dlo[0]; this.dlo1 = spec.dlo[1] ?? spec.ws[1] - 0.15;
    // Verformung der Enden (Neigung der Stirn, Wölbung in der Draufsicht)
    this.fr = [Math.max(this.zF - this.rF - 0.6, this.wz[0] + this.Rb + 0.03), this.zF - this.rF];
    this.rr = [Math.min(this.zR + this.rR + 0.6, this.wz[1] - this.Rb - 0.03), this.zR + this.rR];
    this.sample();
  }
  /** Bodenlinie (Radausschnitt) an z */
  arch(z: number, g: number) {
    let y = g; for (const zw of this.wz) { const d = z - zw; if (Math.abs(d) < this.Rb) y = Math.max(y, this.R + Math.sqrt(this.Rb * this.Rb - d * d)); }
    return y;
  }
  private sample() {
    const { spec, zF, zR, rF, rR, w } = this, list: Array<{ z: number; s: number; th: number; end: number; pz?: number; bed?: boolean }> = [];
    const TH = [0, 0.36, 0.7, 1.0, 1.24, 1.42, Math.PI / 2];
    for (const th of TH.slice().reverse()) list.push({ z: zR + rR - rR * Math.sin(th), s: (w - rR + rR * Math.cos(th)) / w, th, end: -1 });
    // Mitte: fein an den Radhäusern, sonst gröber; dazu Kanten der Fenster und Säulen
    const mid: number[] = [], z0 = zR + rR, z1 = zF - rF;
    for (let z = z0 + 0.05; z < z1 - 0.03;) {
      mid.push(z); const nearArch = this.wz.some(zw => Math.abs(z - zw) < this.Rb + 0.12);
      z += nearArch ? 0.07 : 0.135;
    }
    const feat: number[] = [spec.ws[0], spec.ws[0] + this.wsB[0], spec.ws[1] - this.wsB[1], spec.ws[1], this.dlo0, this.dlo0 - 0.025, this.dlo1];
    if (spec.rw && this.rwB) feat.push(spec.rw[0], spec.rw[0] - this.rwB[0], spec.rw[1] + this.rwB[1], spec.rw[1]);
    if (spec.bp !== undefined) feat.push(spec.bp - 0.045, spec.bp + 0.045);
    if (spec.qp !== undefined) feat.push(spec.qp - 0.022, spec.qp + 0.022);
    if (spec.fq !== undefined) feat.push(spec.fq - 0.02, spec.fq + 0.02);
    for (const zw of this.wz) feat.push(zw - this.Rb, zw + this.Rb);
    const wall = spec.bed?.[1];
    const all = [...mid.filter(z => !feat.some(f => Math.abs(f - z) < 0.03)), ...feat.filter(z => z > z0 + 0.01 && z < z1 - 0.01)]
      .filter(z => wall === undefined || Math.abs(z - wall) > 0.03).sort((a, b) => a - b);
    const ded: number[] = []; for (const z of all) if (!ded.length || z - ded[ded.length - 1] > 0.006) ded.push(z);
    for (const z of ded) list.push({ z, s: 1, th: 0, end: 0 });
    if (wall !== undefined) { list.push({ z: wall, s: 1, th: 0, end: 0, pz: wall - 0.02, bed: true }, { z: wall, s: 1, th: 0, end: 0, pz: wall + 0.02, bed: false }); }
    for (const th of TH) list.push({ z: zF - rF + rF * Math.sin(th), s: (w - rF + rF * Math.cos(th)) / w, th, end: 1 });
    list.sort((a, b) => a.z - b.z || (a.bed ? -1 : 0) - (b.bed ? -1 : 0));
    for (const e of list) {
      const pz = e.pz ?? e.z, belt = this.belt(pz), top = this.top(pz);
      const lift = e.end === 1 ? 0.04 * (1 - Math.cos(e.th)) : e.end === -1 ? 0.05 * (1 - Math.cos(e.th)) : 0;
      const g = spec.ground + lift, bed = e.bed ?? (spec.bed ? e.z < spec.bed[1] : false);
      const sec: Sec = { z: e.z, s: e.s, th: e.th, end: e.end, belt, top, g, yb: this.arch(e.z, g), bed, R: [] };
      sec.R = this.ring(sec); this.secs.push(sec);
    }
    this.gF = this.secs[this.secs.length - 1].g; this.gR = this.secs[0].g;
  }
  /** Querschnitt (rechte Hälfte) */
  private ring(sec: Sec): P2[] {
    const { w, spec } = this, g = sec.g, b = sec.belt, t = sec.top, h = Math.max(0, t - b), xin = w - this.tw - 0.08;
    const sh = Math.min(0.13, (b - g) * 0.25), y6 = b - sh, yb = Math.min(sec.yb, y6 - 0.04);
    let o3 = 0.03, o4 = 0.11; const span = y6 - yb; if (span < 0.18) { const f = Math.max(0.05, span) / 0.18; o3 *= f; o4 *= f; }
    const y4 = yb + o4, y5 = (y4 + y6) / 2, k = Math.min(1, sh / 0.13);
    const P: P2[] = [[0, g], [xin, g], [xin, yb], [w - 0.07, yb], [w - 0.03, yb + o3], [w - 0.014, y4], [w - 0.003, y5], [w, y6], [w - 0.02, b - 0.025 * k], [w - 0.055, b]];
    // Seitenscheibe: Leiste, Rahmen unten, Glas, Rahmen oben – bei niedriger Kabine anteilig zusammengeschoben
    const f = Math.min(1, h / 0.2), xb = w - 0.055, xt = w - spec.topInset;
    const fr = h >= 0.2 ? [0.014 / h, 0.04 / h, 1 - 0.075 / h, 1 - 0.05 / h] : [0.07, 0.2, 0.625, 0.75];
    for (const q of fr) P.push([xb + (xt - xb) * q + 0.012 * f * Math.sin(Math.PI * q), b + h * q]);
    const crown = 0.025 + 0.02 * f;
    P.push([xt - 0.04, t - 0.008 * f], [xt - 0.1, t + crown * 0.3], [xt * 0.5, t + crown * 0.8], [0, t + crown]);
    if (sec.bed) { // offene Ladefläche: Bordwand oben, Innenwand, Boden
      const fl = b - 0.42; P.splice(10, 8, [w - 0.09, b], [w - 0.1, fl + 0.02], [w - 0.13, fl], [w - 0.3, fl], [w * 0.6, fl], [w * 0.4, fl], [w * 0.2, fl], [0, fl]);
    }
    // gerundete Enden auch in der Höhe (Stoßfänger)
    if (sec.end) { const yc = (g + b) / 2, sq = 1 - 0.035 * (1 - Math.cos(sec.th)); for (let i = 3; i <= 9; i++) P[i] = [P[i][0], yc + (P[i][1] - yc) * sq]; }
    return P.map(([x, y]) => [x * sec.s, y] as P2);
  }
  /** Verformung: Stirn geneigt und in der Draufsicht gewölbt (alle Teile werden gleich verformt) */
  warp(p: V3): V3 {
    const { spec, w } = this; let z = p[2]; const x2 = 1 - Math.min(1, (p[0] / w) ** 2);
    const tf = smooth(this.fr[0], this.fr[1], z), tr = smooth(-this.rr[0], -this.rr[1], -z);
    if (tf > 0) { const yt = this.belt(this.zF) + 0.06; z += tf * ((spec.bulge?.[0] ?? 0.05) * x2 - (spec.rake?.[0] ?? 0.25) * Math.max(0, Math.min(p[1], yt) - this.gF - 0.22)); }
    if (tr > 0) { const yt = this.belt(this.zR) + 0.06; z += tr * (-(spec.bulge?.[1] ?? 0.04) * x2 + (spec.rake?.[1] ?? 0.15) * Math.max(0, Math.min(p[1], yt) - this.gR - 0.25)); }
    return [p[0], p[1], z];
  }
  /** Index des Schnitts mit secs[i].z ≤ z */
  idx(z: number) { const S = this.secs; let i = 0; while (i < S.length - 2 && S[i + 1].z <= z) i++; return i; }
  /** x der Seitenwand in Höhe y für einen Schnitt */
  sideX(s: Sec, y: number) {
    const R = s.R; if (y <= R[3][1]) return R[3][0];
    for (let k = 3; k < 13; k++) { const a = R[k], b = R[k + 1]; if (y >= a[1] && y <= b[1]) return lerp(a[0], b[0], (y - a[1]) / Math.max(1e-6, b[1] - a[1])); }
    return R[13][0];
  }
  private sx(z: number, y: number) { const i = this.idx(z), A = this.secs[i], B = this.secs[i + 1]; return lerp(this.sideX(A, y), this.sideX(B, y), clamp((z - A.z) / Math.max(1e-6, B.z - A.z), 0, 1)); }
  /** Punkt und Normale auf der rechten Seitenwand */
  sideAt(z: number, y: number): Hit {
    const x = this.sx(z, y), e = 0.01;
    return { p: [x, y, z], n: norm([1, -(this.sx(z, y + e) - this.sx(z, y - e)) / (2 * e), -(this.sx(z + e, y) - this.sx(z - e, y)) / (2 * e)]) };
  }
  private ty(z: number, x: number) {
    const i = this.idx(z), f = (s: Sec) => { const R = s.R; for (let k = 13; k < 17; k++) { const a = R[k], b = R[k + 1]; if (x <= a[0] && x >= b[0]) return lerp(a[1], b[1], (a[0] - x) / Math.max(1e-6, a[0] - b[0])); } return R[17][1]; };
    const A = this.secs[i], B = this.secs[i + 1]; return lerp(f(A), f(B), clamp((z - A.z) / Math.max(1e-6, B.z - A.z), 0, 1));
  }
  /** Punkt und Normale auf dem Dach (x ≥ 0) */
  topAt(z: number, x: number): Hit {
    const y = this.ty(z, x), e = 0.01;
    return { p: [x, y, z], n: norm([-(this.ty(z, x + e) - this.ty(z, x - e)) / (2 * e), 1, -(this.ty(z + e, x) - this.ty(z - e, x)) / (2 * e)]) };
  }
  /** Kontur in Höhe y um das vordere (end=1) oder hintere (end=-1) Ende: Punkt bei Bogenlänge p von der Mitte (negativ = links) */
  wrap(end: 1 | -1, p: number, y: number): Hit {
    const S = this.secs, pts: P2[] = [];
    if (end === 1) { const zE = S[S.length - 1].z; pts.push([0, zE]); for (let i = S.length - 1; i >= 0 && S[i].z > zE - this.rF - 0.7; i--) pts.push([this.sideX(S[i], y), S[i].z]); }
    else { const zE = S[0].z; pts.push([0, zE]); for (let i = 0; i < S.length && S[i].z < zE + this.rR + 0.7; i++) pts.push([this.sideX(S[i], y), S[i].z]); }
    const sg = p < 0 ? -1 : 1; let q = Math.abs(p);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (q <= l || i + 2 === pts.length) {
        const t = l > 1e-6 ? q / l : 0, tx = l > 1e-6 ? (b[0] - a[0]) / l : 1, tz = l > 1e-6 ? (b[1] - a[1]) / l : 0;
        const n: V3 = end === 1 ? [-tz, 0, tx] : [tz, 0, -tx];
        return { p: [sg * lerp(a[0], b[0], t), y, lerp(a[1], b[1], t)], n: [sg * n[0], 0, n[2]] };
      }
      q -= l;
    }
    return { p: [0, y, pts[0][1]], n: [0, 0, end] };
  }
  /** halbe Breite der Stirnfläche in Höhe y */
  capX(end: 1 | -1, y: number) { return this.sideX(end === 1 ? this.secs[this.secs.length - 1] : this.secs[0], y); }
}

/** Fläche auf der Karosserie: f(u,v) liefert Punkt+Normale, wird um off nach außen gesetzt, verformt und (gespiegelt) ausgegeben */
function patch(g: MB, B: Body, f: (u: number, v: number) => Hit, nu: number, nv: number, off: number | ((u: number, v: number) => number), reg: number, col: C3, mirror: boolean) {
  for (const m of mirror ? [1, -1] : [1]) {
    g.mx = m; const id: number[] = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv, h = f(u, v), o = typeof off === 'number' ? off : off(u, v);
      id.push(g.v(B.warp([h.p[0] + h.n[0] * o, h.p[1] + h.n[1] * o, h.p[2] + h.n[2] * o]), h.n, reg, col));
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j; g.quad(id[a], id[a + nv + 1], id[a + nv + 2], id[a + 1]); }
  }
  g.mx = 1;
}
/** Teilfläche [u0,u1]×[v0,v1] einer Kartenfunktion */
const sub = (f: (u: number, v: number) => Hit, u0: number, u1: number, v0: number, v1: number) => (u: number, v: number) => f(lerp(u0, u1, u), lerp(v0, v1, v));

interface Out { lack: MB; glas: MB; teile: MB; head: MB; tail: MB; /** Luxemburger Kennzeichen (Atlas-Textur) */ kz?: MB; }

/** Zellfarbe der Karosserie: 0 = Lack, 1 = Glas, 2 = Atlas mit Bereich/Farbe, null = keine Fläche */
type Cls = { k: 0 | 1 } | { k: 2; r: number; c: C3 } | null;
function classify(B: Body, i: number, c: number): Cls {
  const { spec } = B, A = B.secs[i], C = B.secs[i + 1], zc = (A.z + C.z) / 2, hc = Math.min(A.top - A.belt, C.top - C.belt), cab = hc > 0.05;
  const LACK: Cls = { k: 0 }, GLAS: Cls = { k: 1 }, black: Cls = { k: 2, r: GLANZ, c: K.schwarz }, dark: Cls = { k: 2, r: MATT, c: K.dunkel };
  if (c <= 2) return dark;
  if (A.bed !== C.bed) return LACK;
  if (A.bed && C.bed && c >= 10) return { k: 2, r: MATT, c: K.kunststoff };
  const endZone = A.end !== 0 || C.end !== 0;
  if (c <= 4 && (spec.cladding || (spec.bumperBlack && endZone))) return { k: 2, r: MATT, c: K.kunststoff };
  if (c <= 8) return spec.bumperBlack && endZone && c <= 6 ? { k: 2, r: MATT, c: K.kunststoff } : LACK;
  const ws = zc > spec.ws[0] && zc < spec.ws[1], rw = !!spec.rw && zc < spec.rw[0] && zc > spec.rw[1];
  const dloZ = cab && zc > B.dlo0 - 0.025 && zc < spec.ws[1];
  const roofZ = cab && !ws && !rw && zc < spec.ws[0] && (!spec.rw || zc > spec.rw[0]);
  if (c === 9) return dloZ && zc < B.dlo1 + 0.15 ? (spec.strip === 'chrome' ? { k: 2, r: CHROM, c: K.chrom } : black) : LACK;
  if (c === 10 || c === 12) return dloZ ? black : LACK;
  if (c === 11) {
    if (!dloZ) return spec.cBlack && cab && zc < B.dlo0 ? black : LACK;
    if (zc < B.dlo0) return black;
    if (zc > B.dlo1) return spec.fq !== undefined ? (Math.abs(zc - spec.fq) < 0.02 ? black : GLAS) : black;
    if (spec.bp !== undefined && Math.abs(zc - spec.bp) < 0.045) return black;
    if (spec.qp !== undefined && Math.abs(zc - spec.qp) < 0.022) return black;
    return GLAS;
  }
  if (c === 13) {
    if ((ws && spec.aBlack) || (spec.cBlack && cab && zc < B.dlo0 && zc > (spec.rw?.[1] ?? -99)) || (roofZ && spec.roof === 'black')) return black;
    return LACK;
  }
  // c 14..16: Dach, Front- und Heckscheibe
  if (ws) return c === 14 || zc < spec.ws[0] + B.wsB[0] || zc > spec.ws[1] - B.wsB[1] ? black : GLAS;
  if (rw && B.rwB) return c === 14 || zc > spec.rw![0] - B.rwB[0] || zc < spec.rw![1] + B.rwB[1] ? black : GLAS;
  if (roofZ && spec.roof === 'black') return black;
  if (roofZ && spec.roof === 'glass') return c === 14 ? black : GLAS;
  return LACK;
}

/** Karosserie-Gitter + Stirnflächen */
function shell(B: Body, o: Out) {
  const { secs, spec } = B, ns = secs.length;
  const P: V3[][] = secs.map(s => { const R = s.R, full: P2[] = R.slice(); for (let k = 16; k >= 1; k--) full.push([-R[k][0], R[k][1]]); return full.map(([x, y]) => B.warp([x, y, s.z])); });
  const normals = (G: V3[][], closedRows: boolean) => {
    const Nn: V3[][] = G.map(r => r.map(() => [0, 0, 0] as V3));
    for (let i = 0; i + 1 < G.length; i++) for (let j = 0; j < NR; j++) {
      if (!closedRows && j === NR - 1) continue;
      const j1 = (j + 1) % NR, a = G[i][j], b = G[i][j1], c = G[i + 1][j1], d = G[i + 1][j];
      const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const [ii, jj] of [[i, j], [i, j1], [i + 1, j1], [i + 1, j]]) { const q = Nn[ii][jj]; q[0] += n[0]; q[1] += n[1]; q[2] += n[2]; }
    }
    return Nn.map(r => r.map(norm));
  };
  const Nn = normals(P, true);
  // Ausrichtung: Dachmitte zeigt nach oben
  const mi = Math.floor(ns / 2); if (Nn[mi][17][1] < 0) for (const r of Nn) for (const q of r) { q[0] = -q[0]; q[1] = -q[1]; q[2] = -q[2]; }
  // eingesetzte Scheiben: Glaspunkte nach innen
  const inset = (i: number, k: number, d: number) => { for (const j of k === 17 ? [17] : [k, 34 - k]) { const p = P[i][j], n = Nn[i][j]; P[i][j] = [p[0] - n[0] * d, p[1] - n[1] * d, p[2] - n[2] * d]; } };
  secs.forEach((s, i) => {
    if (s.top - s.belt > 0.12 && s.z >= B.dlo0 - 0.001 && s.z <= spec.ws[1] + 0.001) { inset(i, 11, 0.012); inset(i, 12, 0.012); }
    const inWs = s.z >= spec.ws[0] + B.wsB[0] - 0.001 && s.z <= spec.ws[1] - B.wsB[1] + 0.001;
    const inRw = !!spec.rw && !!B.rwB && s.z <= spec.rw[0] - B.rwB[0] + 0.001 && s.z >= spec.rw[1] + B.rwB[1] - 0.001;
    if (inWs || inRw) for (const k of [15, 16, 17]) inset(i, k, 0.01);
  });
  // Zellen ausgeben (Punkte je Ziel-Mesh und Farbe nur einmal)
  const maps = new Map<MB, Map<string, number>>();
  const vert = (g: MB, i: number, j: number, r: number, c: C3) => {
    let m = maps.get(g); if (!m) maps.set(g, m = new Map()); const key = `${i},${j},${r},${c[0]},${c[1]},${c[2]}`;
    let id = m.get(key); if (id === undefined) { id = g.v(P[i][j], Nn[i][j], r, c); m.set(key, id); } return id;
  };
  for (let i = 0; i + 1 < ns; i++) for (let j = 0; j < NR; j++) {
    const cl = classify(B, i, cellOf(j)); if (!cl) continue;
    const g = cl.k === 0 ? o.lack : cl.k === 1 ? o.glas : o.teile, r = cl.k === 2 ? cl.r : 0, c = cl.k === 2 ? cl.c : WHITE, j1 = (j + 1) % NR;
    g.quad(vert(g, i, j, r, c), vert(g, i, j1, r, c), vert(g, i + 1, j1, r, c), vert(g, i + 1, j, r, c));
  }
  // Stirnflächen vorn und hinten: konzentrische Ringe zur Mitte
  for (const [si, end] of [[ns - 1, 1], [0, -1]] as const) {
    const s = secs[si], R = s.R, full: P2[] = R.slice(); for (let k = 16; k >= 1; k--) full.push([-R[k][0], R[k][1]]);
    const yc = (s.g + Math.min(s.belt, s.top)) / 2, rows = [1, 0.5, 0].map(f => full.map(([x, y]) => B.warp([x * f, yc + (y - yc) * f, s.z])));
    const Cn = normals(rows, true); for (const r of Cn) for (const q of r) if (q[2] * end < 0) { q[0] = -q[0]; q[1] = -q[1]; q[2] = -q[2]; }
    for (let a = 0; a < 2; a++) for (let j = 0; j < NR; j++) {
      const j1 = (j + 1) % NR, ym = (rows[a][j][1] + rows[a + 1][j][1]) / 2;
      const low = ym < s.g + (spec.bumperBlack ? 0.3 : 0.05), g = low ? o.teile : o.lack, r = MATT, c = low ? K.kunststoff : WHITE;
      const id = [[a, j], [a, j1], [a + 1, j1], [a + 1, j]].map(([ii, jj]) => g.v(rows[ii][jj], Cn[ii][jj], r, c));
      g.quad(id[0], id[1], id[2], id[3]);
    }
  }
}

/** Gesicht vorne: Scheinwerfer mit Tagfahrlicht, Grill mit Einfassung, Lufteinlässe, Kennzeichen */
function front(B: Body, o: Out) {
  const F = B.spec.face, S = B.secs, last = S[S.length - 1], yN = last.belt, gF = last.g, cx = B.capX(1, yN - 0.06);
  lamp(B, o, 1, F.lamp, yN, cx, false);
  if (F.low) lamp(B, o, 1, F.low, yN, cx, false);
  if (F.grille) grille(B, o, F.grille, yN);
  // unterer Lufteinlass
  const I = F.intake, fi = (u: number, v: number) => { const y = lerp(gF + I.y0, gF + I.y1, v), hw = lerp(I.wb, I.w, v); return B.wrap(1, lerp(-hw, hw, u), y); };
  if (I.frame === 'chrome') patch(o.teile, B, sub(fi, -0.02, 1.02, -0.12, 1.12), 6, 1, 0.004, CHROM, K.chrom, false);
  patch(o.teile, B, fi, 6, 1, 0.006, MATT, K.dunkel, false);
  for (let k = 1; k <= (I.bars ?? 0); k++) { const v = k / ((I.bars ?? 0) + 1); patch(o.teile, B, sub(fi, 0.03, 0.97, v - 0.06, v + 0.06), 6, 1, 0.009, GLANZ, [0.06, 0.06, 0.065], false); }
  // seitliche Einlässe / Nebelscheinwerfer
  if (F.side) {
    const sd = F.side, fs = (u: number, v: number) => B.wrap(1, cx + lerp(sd.a, sd.b, u), lerp(gF + sd.y0, gF + sd.y1, v));
    patch(o.teile, B, fs, 4, 1, 0.006, MATT, K.dunkel, true);
    if (sd.fog) disc(o.teile, B, 1, cx + lerp(sd.a, sd.b, 0.4), gF + (sd.y0 + sd.y1) / 2, Math.min(0.045, (sd.y1 - sd.y0) * 0.4), 0.009, LINSE, [0.55, 0.56, 0.58], true);
  }
  if (F.skid) patch(o.teile, B, (u, v) => B.wrap(1, lerp(-0.42, 0.42, u), lerp(gF + 0.01, gF + 0.07, v)), 6, 1, 0.008, STAHL, [0.5, 0.51, 0.53], false);
  plate(B, o, 1, gF + F.plateY);
}
/** Kennzeichen-Träger (dunkler Rahmen); das Luxemburger Schild selbst liegt als Atlas-Fläche davor (plateFace) */
function plate(B: Body, o: Out, end: 1 | -1, y: number) {
  const f = (u: number, v: number) => B.wrap(end, lerp(-0.27, 0.27, u), lerp(y - 0.062, y + 0.062, v));
  patch(o.teile, B, f, 4, 1, 0.009, GLANZ, K.kunststoff, false);
  if (o.kz) plateFace(o.kz, B, end, y);
}
/**
 * Luxemburger Kennzeichen (520 × 110 mm, schwarz auf gelb): 5×2 Eckpunkte mit echten UV-Koordinaten in Zelle 0 des
 * Lux-Atlas. Jedes Auto bekommt später eine eigene Nummer (vehicles/plates.ts verschiebt die UVs in eine andere Zelle).
 */
function plateFace(g: MB, B: Body, end: 1 | -1, y: number) {
  const R = luxPlateCell; if (!R) return;
  const nu = 4, id: number[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= 1; j++) {
    const u = i / nu, h = B.wrap(end, lerp(-0.26, 0.26, u), lerp(y - 0.055, y + 0.055, j)), o = 0.013;
    const k = g.v(B.warp([h.p[0] + h.n[0] * o, h.p[1] + h.n[1] * o, h.p[2] + h.n[2] * o]), h.n, 0, WHITE);
    const U = end === 1 ? u : 1 - u; // vorne liegt +X rechts vom Betrachter, hinten links
    g.uv[k * 2] = lerp(R.u0, R.u1, U); g.uv[k * 2 + 1] = lerp(R.v0, R.v1, j);
    id.push(k);
  }
  for (let i = 0; i < nu; i++) g.quad(id[i * 2], id[i * 2 + 2], id[i * 2 + 3], id[i * 2 + 1]);
}
let luxPlateCell: { u0: number; u1: number; v0: number; v1: number } | null = null;
/** runde Fläche (Projektor, Nebellicht, Auspuff) auf der Kontur */
function disc(g: MB, B: Body, end: 1 | -1, p: number, y: number, r: number, off: number, reg: number, col: C3, mirror: boolean) {
  patch(g, B, (u, v) => { const a = u * Math.PI * 2, h = B.wrap(end, p + Math.cos(a) * r * v, y + Math.sin(a) * r * v); return h; }, 10, 1, off, reg, col, mirror);
}
/** Leuchte (Scheinwerfer oder Rückleuchte) mit Gehäuse, Reflektor und Leuchtbild */
function lamp(B: Body, o: Out, end: 1 | -1, Lp: Lamp, y0: number, cx: number, rear: boolean) {
  const f = (u: number, v: number) => B.wrap(end, cx + lerp(Lp.a, Lp.b, u), lerp(lerp(y0 + Lp.yi[0], y0 + Lp.yo[0], u), lerp(y0 + Lp.yi[1], y0 + Lp.yo[1], u), v));
  const nu = Math.max(3, Math.round((Lp.b - Lp.a) / 0.06));
  const lit = rear ? o.tail : o.head;
  patch(o.teile, B, f, nu, 1, 0.006, LINSE, rear ? [0.2, 0.012, 0.012] : [0.12, 0.12, 0.13], true);
  if (!rear) patch(o.teile, B, sub(f, 0.05, 0.95, 0.15, 0.85), nu, 1, 0.008, CHROM, [0.42, 0.43, 0.45], true);
  const S = (u0: number, u1: number, v0: number, v1: number, off = 0.0105) => patch(lit, B, sub(f, u0, u1, v0, v1), Math.max(1, Math.round(nu * (u1 - u0))), 1, off, 0, WHITE, true);
  switch (Lp.drl) {
    case 'top': S(0.04, 0.96, 0.76, 0.92); break;
    case 'bottom': S(0.04, 0.96, 0.08, 0.22); break;
    case 'L': S(0.04, 0.9, 0.08, 0.22); S(0.82, 0.92, 0.08, 0.9); break;
    case 'U': S(0.06, 0.94, 0.08, 0.2); S(0.86, 0.94, 0.08, 0.88); S(0.06, 0.14, 0.08, 0.88); break;
    case 'full': S(0.03, 0.97, 0.2, 0.8); break;
    case 'two': S(0.08, 0.92, 0.06, 0.3); S(0.08, 0.92, 0.38, 0.6); break;
  }
  if (rear) { // Rückfahrlicht (klar) innen
    if (Lp.drl !== 'full') patch(o.teile, B, sub(f, Lp.drl === 'two' ? 0.1 : 0.05, Lp.drl === 'two' ? 0.9 : 0.24, Lp.drl === 'two' ? 0.68 : 0.3, Lp.drl === 'two' ? 0.9 : 0.62), 1, 1, 0.0095, LINSE, [0.7, 0.7, 0.72], true);
  } else for (let k = 0; k < (Lp.proj ?? 0); k++) { // Projektoren
    const u = 0.28 + k * 0.26, h = f(u, 0.5), hv = f(u, 0.95), r = Math.min(0.035, Math.abs(hv.p[1] - h.p[1]) * 0.75);
    const p = cx + lerp(Lp.a, Lp.b, u);
    disc(lit, B, end, p, h.p[1], r, 0.0105, 0, WHITE, true);
  }
}
function grille(B: Body, o: Out, G: Grille, yN: number) {
  const f = (u: number, v: number) => { const hw = lerp(G.wb, G.w, v); return B.wrap(1, lerp(-hw, hw, u), lerp(yN + G.y0, yN + G.y1, v)); };
  const nu = Math.max(4, Math.round(G.w / 0.08));
  if (G.frame === 'body') patch(o.lack, B, f, nu, 1, 0.004, 0, WHITE, false);
  else patch(o.teile, B, f, nu, 1, 0.004, G.frame === 'chrome' ? CHROM : GLANZ, G.frame === 'chrome' ? K.chrom : K.schwarz, false);
  const e = 0.03 / (2 * G.w), ev = 0.03 / Math.max(0.04, G.y1 - G.y0), inner = sub(f, e, 1 - e, ev, 1 - ev);
  patch(o.teile, B, inner, nu, 1, 0.007, MATT, [0.018, 0.018, 0.02], false);
  const bc: C3 = G.frame === 'chrome' ? K.chrom : [0.05, 0.05, 0.055], br = G.frame === 'chrome' ? CHROM : GLANZ, hb = 0.012 / Math.max(0.04, G.y1 - G.y0);
  for (let k = 1; k <= G.bars; k++) { const v = k / (G.bars + 1); patch(o.teile, B, sub(inner, 0, 1, v - hb, v + hb), nu, 1, 0.01, br, bc, false); }
  for (let k = 1; k <= (G.vbars ?? 0); k++) { const u = k / ((G.vbars ?? 0) + 1); patch(o.teile, B, sub(inner, u - 0.008 / G.w, u + 0.008 / G.w, 0, 1), 1, 1, 0.0095, br, bc, false); }
}
/** Heck: Rückleuchten um die Ecke, Lichtband/Zierleiste, Kennzeichen, Reflektoren, Diffusor, Endrohre, Fenster in Hecktüren */
function rear(B: Body, o: Out) {
  const Bk = B.spec.back, S = B.secs[0], yR = S.belt, gR = S.g, cx = B.capX(-1, yR - 0.06);
  lamp(B, o, -1, Bk.lamp, yR, cx, true);
  const ly = (yR + (Bk.lamp.yi[0] + Bk.lamp.yi[1]) / 2);
  if (Bk.bar === 'light') patch(o.tail, B, (u, v) => B.wrap(-1, lerp(-cx - Bk.lamp.a, cx + Bk.lamp.a, u), lerp(ly - 0.012, ly + 0.012, v)), 8, 1, 0.0105, 0, WHITE, false);
  if (Bk.bar === 'chrome') patch(o.teile, B, (u, v) => B.wrap(-1, lerp(-cx - Bk.lamp.a, cx + Bk.lamp.a, u), lerp(ly - 0.07, ly - 0.055, v)), 8, 1, 0.007, CHROM, K.chrom, false);
  if (Bk.diffuser || B.spec.bumperBlack) patch(o.teile, B, (u, v) => B.wrap(-1, lerp(-cx - 0.25, cx + 0.25, u), lerp(gR, gR + 0.1, v)), 16, 1, 0.005, MATT, K.kunststoff, false);
  if (Bk.refl) for (const s of [-1, 1]) patch(o.teile, B, (u, v) => B.wrap(-1, s * (cx + lerp(-0.12, 0.02, u)), lerp(gR + 0.16, gR + 0.19, v)), 2, 1, 0.008, LINSE, [0.35, 0.02, 0.02], false);
  const ex = Bk.exhaust ?? 0;
  for (const s of ex === 2 ? [-1, 1] : ex === 1 ? [-1] : []) {
    disc(o.teile, B, -1, s * (cx - 0.12), gR + 0.08, 0.045, 0.012, CHROM, K.chrom, false);
    disc(o.teile, B, -1, s * (cx - 0.12), gR + 0.08, 0.034, 0.014, MATT, [0.01, 0.01, 0.01], false);
  }
  plate(B, o, -1, gR + Bk.plateY);
  if (B.spec.capWin) { // Hecktüren mit Fenstern und Mittelfuge
    const top = S.top, wy0 = Math.max(yR + 0.25, top - 0.75), wy1 = top - 0.12;
    for (const s of [-1, 1]) {
      const f = (u: number, v: number) => B.wrap(-1, s * lerp(0.05, cx - 0.1, u), lerp(wy0, wy1, v));
      patch(o.teile, B, f, 2, 1, 0.004, GLANZ, K.schwarz, false);
      patch(o.glas, B, sub(f, 0.04, 0.96, 0.05, 0.95), 2, 1, 0.006, 0, WHITE, false);
    }
    patch(o.teile, B, (u, v) => B.wrap(-1, lerp(-0.004, 0.004, u), lerp(gR + 0.12, top - 0.05, v)), 1, 4, 0.003, MATT, K.dunkel, false);
    patch(o.teile, B, (u, v) => B.wrap(-1, lerp(0.06, 0.2, u), lerp(yR + 0.08, yR + 0.11, v)), 1, 1, 0.012, MATT, K.kunststoff, false);
  }
}

/** Seite: Spiegel, Griffe, Fugen, Radlauf-Verbreiterung, Dach (Reling, Antenne, Spoiler) */
function side(B: Body, o: Out) {
  const { spec, w, wz, Rb, R } = B, bp = spec.bp;
  // Außenspiegel in Wagenfarbe auf Stiel (etwa 0,18 × 0,11 m)
  {
    const zm = spec.ws[1] - 0.13, yb = B.belt(zm), base = B.sideAt(zm, yb + 0.03);
    const C: V3 = [base.p[0] + 0.16, yb + 0.1, zm - 0.05], hx = 0.09, hy = 0.055, hz = 0.05;
    const sec = (f: number, z: number): V3[] => { const pts: V3[] = []; for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const ex = Math.sign(c) * Math.abs(c) ** 0.6, ey = Math.sign(s) * Math.abs(s) ** 0.6; pts.push([C[0] + ex * hx * f, C[1] + ey * hy * f, z]); } return pts; };
    const rows = [sec(0.97, C[2] - hz), sec(1, C[2] - hz * 0.3), sec(0.9, C[2] + hz * 0.5), sec(0.55, C[2] + hz)];
    const nrm = (p: V3): V3 => norm([(p[0] - C[0]) / (hx * hx), (p[1] - C[1]) / (hy * hy), (p[2] - C[2]) / (hz * hz) * 0.5]);
    for (const m of [1, -1]) {
      const g = o.lack; g.mx = m;
      const id = rows.map(r => r.map(p => g.v(B.warp(p), nrm(p))));
      for (let a = 0; a < 3; a++) for (let k = 0; k < 10; k++) { const k1 = (k + 1) % 10; g.quad(id[a][k], id[a][k1], id[a + 1][k1], id[a + 1][k]); }
      const tip = g.v(B.warp([C[0], C[1], C[2] + hz * 1.08]), [0, 0, 1]); for (let k = 0; k < 10; k++) g.tri(id[3][k], id[3][(k + 1) % 10], tip);
      g.mx = 1;
      o.teile.mx = m; // Spiegelglas hinten
      const gl = sec(0.86, C[2] - hz - 0.004).map(p => o.teile.v(B.warp(p), [0, 0, -1], LINSE, [0.3, 0.32, 0.35]));
      const gc = o.teile.v(B.warp([C[0], C[1], C[2] - hz - 0.004]), [0, 0, -1], LINSE, [0.3, 0.32, 0.35]);
      for (let k = 0; k < 10; k++) o.teile.tri(gl[k], gl[(k + 1) % 10], gc);
      o.teile.mx = 1;
    }
    // Stiel
    const s0: V3 = [base.p[0] - 0.01, base.p[1], zm - 0.04], s1: V3 = [C[0] - hx * 0.6, C[1] - hy * 0.4, C[2]];
    const d = norm([s1[0] - s0[0], s1[1] - s0[1], s1[2] - s0[2]]), up = norm([-d[1] * d[0], 1 - d[1] * d[1], -d[1] * d[2]]);
    const sd: V3 = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]], len = Math.hypot(s1[0] - s0[0], s1[1] - s0[1], s1[2] - s0[2]) / 2;
    for (const m of [1, -1]) { o.teile.mx = m; box(o.teile, B.warp([(s0[0] + s1[0]) / 2, (s0[1] + s1[1]) / 2, (s0[2] + s1[2]) / 2]), [d, up, sd], [len, 0.018, 0.03], MATT, K.kunststoff); }
    o.teile.mx = 1;
  }
  // Türfugen und Griffe
  const seams = spec.seams ?? (spec.doors === 2 ? [wz[0] - Rb - 0.03, (bp ?? 0) + 0.02] : [wz[0] - Rb - 0.03, bp ?? 0, wz[1] + Rb * 0.35]);
  for (const z of seams) {
    const y0 = B.arch(z, spec.ground) + 0.05, y1 = B.belt(z) - 0.02; if (y1 - y0 < 0.1) continue;
    patch(o.teile, B, (u, v) => B.sideAt(z + (v - 0.5) * 0.007, lerp(y0, y1, u)), 6, 1, 0.0025, MATT, [0.02, 0.02, 0.022], true);
  }
  const sorted = seams.slice().sort((a, b) => b - a);
  for (let k = 0; k + 1 < sorted.length; k++) {
    const zf = sorted[k], zr = sorted[k + 1]; if (zf - zr < 0.5) continue;
    const z0 = zr + 0.08, z1 = zr + 0.22, yh = B.belt((z0 + z1) / 2) - 0.085;
    const hf = (u: number, v: number) => B.sideAt(lerp(z0, z1, u), lerp(yh - 0.016, yh + 0.016, v));
    const bump = (u: number, v: number) => 0.003 + 0.014 * Math.sin(Math.PI * clamp(u * 1.15 - 0.075, 0, 1)) ** 0.5 * Math.sin(Math.PI * v) ** 0.5;
    if (spec.strip === 'chrome') patch(o.teile, B, hf, 4, 2, bump, CHROM, K.chrom, true); else patch(o.lack, B, hf, 4, 2, bump, 0, WHITE, true);
  }
  // Radlauf-Verbreiterung (Kunststoff)
  if (spec.cladding) for (const zc of wz) {
    const ph0 = Math.asin(clamp((spec.ground + 0.02 - R) / Rb, -1, 1));
    patch(o.teile, B, (u, v) => { const a = lerp(ph0, Math.PI - ph0, u), r = Rb + 0.004 + v * 0.065; return B.sideAt(zc + Math.cos(a) * r, R + Math.sin(a) * r); }, 12, 1,
      (u, v) => lerp(0.018, 0.004, v), MATT, K.kunststoff, true);
  }
  // Dach
  const roofF = spec.ws[0], roofR = spec.rw ? spec.rw[0] : B.zR + 0.15, wt = w - spec.topInset;
  if (spec.rails && roofF - roofR > 0.6) {
    const xr = wt - 0.09, col: C3 = spec.rails === 'alu' ? K.silber : K.kunststoff, reg = spec.rails === 'alu' ? ALU : MATT;
    const n = 8, pts: V3[] = []; for (let k = 0; k <= n; k++) { const z = lerp(roofR + 0.1, roofF - 0.15, k / n); pts.push([xr, B.topAt(z, xr).p[1], z]); }
    for (const m of [1, -1]) {
      o.teile.mx = m; const g = o.teile;
      const faces: Array<[number, number, number, number, V3]> = [[-0.013, 0.06, 0.013, 0.06, [0, 1, 0]], [0.013, 0.035, 0.013, 0.06, [1, 0, 0]], [-0.013, 0.035, -0.013, 0.06, [-1, 0, 0]]];
      for (const [xa, ya, xb2, yb2, nn] of faces) {
        const ids = pts.map(p => [g.v(B.warp([p[0] + xa, p[1] + ya, p[2]]), nn, reg, col), g.v(B.warp([p[0] + xb2, p[1] + yb2, p[2]]), nn, reg, col)]);
        for (let k = 0; k < n; k++) g.quad(ids[k][0], ids[k + 1][0], ids[k + 1][1], ids[k][1]);
      }
      for (const p of [pts[0], pts[n]]) box(g, B.warp([p[0], p[1] + 0.03, p[2]]), AX, [0.014, 0.03, 0.05], MATT, K.kunststoff);
      g.mx = 1;
    }
  }
  if (spec.fin && roofF - roofR > 0.4) { // Haifischflossen-Antenne
    const z0 = roofR + 0.12, y = B.topAt(z0, 0).p[1] + 0.005, g = o.teile, c = K.schwarz;
    const a = B.warp([0, y, z0 - 0.08]), b = B.warp([0, y, z0 + 0.09]), t = B.warp([0, y + 0.065, z0 - 0.06]);
    for (const s of [-1, 1]) { const n: V3 = [s, 0.1, 0]; const ids = [[a[0] + s * 0.028, a[1], a[2]], [b[0] + s * 0.012, b[1], b[2]], [t[0] + s * 0.012, t[1], t[2]]].map(p => g.v(p, n, GLANZ, c)); g.tri(ids[0], ids[1], ids[2]); }
    const ids = [[a[0] - 0.028, a[1], a[2]], [a[0] + 0.028, a[1], a[2]], [t[0] + 0.012, t[1], t[2]], [t[0] - 0.012, t[1], t[2]]].map(p => g.v(p, [0, 0.3, -1], GLANZ, c)); g.quad(ids[0], ids[1], ids[2], ids[3]);
    const id2 = [[t[0] - 0.012, t[1], t[2]], [t[0] + 0.012, t[1], t[2]], [b[0] + 0.012, b[1], b[2]], [b[0] - 0.012, b[1], b[2]]].map(p => g.v(p, [0, 1, 0.6], GLANZ, c)); g.quad(id2[0], id2[1], id2[2], id2[3]);
  }
  if (spec.spoiler && spec.rw) { // Dachspoiler über der Heckscheibe
    const zr = spec.rw[0], f = (u: number, v: number): Hit => { const x = lerp(-(wt - 0.06), wt - 0.06, u), z = lerp(zr + 0.04, zr - 0.2, v), t = B.topAt(zr + 0.02, Math.abs(x));
      return { p: [x, t.p[1] + 0.012 - v * 0.03, z], n: [0, 1, 0.15] }; };
    patch(o.lack, B, f, 6, 1, 0, 0, WHITE, false);
    patch(o.lack, B, (u, v) => { const h = f(u, 1); return { p: [h.p[0], h.p[1] - v * 0.035, h.p[2]], n: [0, 0, -1] }; }, 6, 1, 0, 0, WHITE, false);
  }
}

/** Fenster in der Kabinenrückwand (Pick-up) */
function cabWindow(B: Body, o: Out) {
  const z = B.spec.bed![1] - 0.004, yb = B.belt(z + 0.05), yt = B.top(z + 0.05);
  const f = (u: number, v: number): Hit => ({ p: [lerp(-0.6, 0.6, u), lerp(yb + 0.18, yt - 0.12, v), z], n: [0, 0, -1] });
  patch(o.teile, B, f, 2, 1, 0, GLANZ, K.schwarz, false);
  patch(o.glas, B, sub(f, 0.04, 0.96, 0.08, 0.92), 2, 1, 0.003, 0, WHITE, false);
}

// ————————————————————————————— Räder —————————————————————————————
/** Rad: Reifen mit Flanke, Felgenhorn, Felgenbett, Bremsscheibe, Speichen bzw. Stahlfelge mit Radkappe, Nabe, Muttern (Achse X, außen +X) */
function wheel(spec: CarSpec, mirror: boolean): MB {
  const g = new MB(); g.mx = mirror ? -1 : 1;
  const R = spec.wheelR, a = (spec.tireW ?? 0.235) / 2, rr = R * spec.rim.size, SEG = 20, rim = spec.rim;
  const tone = rim.tone ?? 'silver', steel = rim.type === 'steel' || rim.type === 'truck';
  const rimCol: C3 = steel ? [0.16, 0.16, 0.17] : tone === 'dark' ? [0.1, 0.1, 0.11] : [0.6, 0.61, 0.63], rimReg = steel ? STAHL : ALU;
  /** Drehkörper aus Profil [r, x, nr, nx, farbe?] */
  const lathe = (prof: Array<[number, number, number, number]>, seg: number, reg: number, col: C3 | C3[], cy = 0, cz = 0, phase = 0) => {
    const id: number[][] = prof.map(([r, x, nr, nx], pi) => {
      const c = Array.isArray(col[0]) ? (col as C3[])[pi] : col as C3, row: number[] = [];
      for (let k = 0; k < seg; k++) { const ang = phase + k / seg * Math.PI * 2, cs = Math.cos(ang), sn = Math.sin(ang);
        row.push(g.v([x, cy + r * cs, cz + r * sn], norm([nx, nr * cs, nr * sn]), reg, c)); }
      return row;
    });
    for (let i = 0; i + 1 < prof.length; i++) for (let k = 0; k < seg; k++) { const k1 = (k + 1) % seg; g.quad(id[i][k], id[i][k1], id[i + 1][k1], id[i + 1][k]); }
  };
  // Reifen
  const sw = rr + (R - rr) * 0.55, tc: C3 = [0.035, 0.035, 0.037], sc: C3 = [0.05, 0.05, 0.052];
  lathe([[rr - 0.004, a - 0.03, 0.2, 1], [rr + 0.02, a - 0.006, 0.15, 1], [sw, a + 0.004, 0.2, 1], [R - 0.03, a - 0.008, 0.6, 0.8], [R - 0.006, a - 0.034, 0.95, 0.3],
    [R, a - 0.068, 1, 0], [R, -(a - 0.068), 1, 0], [R - 0.02, -(a - 0.012), 0.7, -0.7], [rr + 0.03, -a, 0.15, -1]], SEG, GUMMI,
    [sc, sc, sc, sc, tc, tc, tc, sc, sc]);
  // Felgenhorn und Felgenbett
  const lipCol: C3 = tone === 'bicolor' ? [0.75, 0.76, 0.78] : rimCol;
  lathe([[rr + 0.006, a - 0.03, 1, 0.2], [rr + 0.002, a - 0.006, 0.5, 0.9], [rr - 0.022, a - 0.014, -0.7, 0.7]], SEG, rimReg, lipCol);
  lathe([[rr - 0.022, a - 0.014, -1, 0], [rr - 0.028, a - 0.1, -1, 0]], SEG, MATT, [[0.08, 0.08, 0.085], [0.03, 0.03, 0.032]]);
  // Boden mit Bremsscheibe
  lathe([[rr - 0.028, a - 0.1, 0, 1], [0.001, a - 0.095, 0, 1]], SEG, STAHL, [[0.03, 0.03, 0.03], [0.34, 0.34, 0.35]]);
  const hubR = steel ? rr * 0.3 : Math.max(0.045, rr * 0.24), nuts = rim.type === 'truck' ? 10 : 5, nutR = hubR + (rim.type === 'truck' ? 0.03 : 0.018);
  if (steel) {
    // Stahlscheibe mit Lüftungslöchern
    const disc: Array<[number, number, number, number]> = [[rr - 0.022, a - 0.014, 0.1, 1], [rr * 0.8, a - 0.03, 0.3, 1], [rr * 0.55, a - 0.04, 0, 1], [hubR, a - 0.035, -0.3, 1]];
    lathe(disc, SEG, STAHL, rimCol);
    const holes = rim.type === 'truck' ? 8 : 6;
    for (let k = 0; k < holes; k++) { const an = (k + 0.5) / holes * Math.PI * 2, rm = rr * 0.67, c = Math.cos(an), s = Math.sin(an), t = [-s, c];
      const P = (dr: number, dt: number): V3 => [a - 0.033, (rm + dr) * c + dt * t[0], (rm + dr) * s + dt * t[1]];
      const ids = [P(-0.022, -0.026), P(0.022, -0.026), P(0.022, 0.026), P(-0.022, 0.026)].map(p => g.v(p, [1, 0, 0], MATT, [0.01, 0.01, 0.01])); g.quad(ids[0], ids[1], ids[2], ids[3]); }
    if (rim.type === 'steel') { // Radkappe aus Kunststoff
      const cc: C3 = [0.5, 0.51, 0.53];
      lathe([[rr - 0.016, a - 0.006, 0.4, 1], [rr * 0.86, a + 0.006, 0.2, 1], [rr * 0.55, a + 0.012, 0.08, 1], [rr * 0.18, a + 0.016, 0.02, 1], [0.001, a + 0.017, 0, 1]], SEG, ALU, cc);
      for (let k = 0; k < 10; k++) { const an = k / 10 * Math.PI * 2, c = Math.cos(an), s = Math.sin(an), t = [-s, c], rm = rr * 0.7;
        const P = (dr: number, dt: number): V3 => [a + 0.0125, (rm + dr) * c + dt * t[0], (rm + dr) * s + dt * t[1]];
        const ids = [P(-0.035, -0.008), P(0.035, -0.008), P(0.035, 0.008), P(-0.035, 0.008)].map(p => g.v(p, [1, 0, 0], MATT, [0.02, 0.02, 0.02])); g.quad(ids[0], ids[1], ids[2], ids[3]); }
      return g;
    }
  } else {
    // Speichen: Vorderseite leicht schüsselförmig (außen höher als an der Nabe)
    const r0 = hubR - 0.004, r1 = rr - 0.014, x0 = a - 0.034, x1 = a - 0.01, dep = 0.035, faceCol: C3 = tone === 'bicolor' ? [0.78, 0.79, 0.81] : rimCol;
    const sideCol: C3 = tone === 'bicolor' ? [0.08, 0.08, 0.09] : [rimCol[0] * 0.8, rimCol[1] * 0.8, rimCol[2] * 0.8];
    const spoke = (ang0: number, ang1: number, ra: number, rb: number, h0: number, h1: number) => {
      const P = (r: number, ang: number, hw: number, s: number, back: number): V3 => { const c = Math.cos(ang), sn = Math.sin(ang), x = lerp(x0, x1, (r - r0) / (r1 - r0)) - back;
        return [x, r * c - s * hw * sn, r * sn + s * hw * c]; };
      const angAt = (r: number) => lerp(ang0, ang1, (r - ra) / Math.max(1e-6, rb - ra));
      const sl = (x1 - x0) / (r1 - r0), am = (ang0 + ang1) / 2, fn = norm([1, -sl * Math.cos(am), -sl * Math.sin(am)]);
      const q = [P(ra, angAt(ra), h0, -1, 0), P(rb, angAt(rb), h1, -1, 0), P(rb, angAt(rb), h1, 1, 0), P(ra, angAt(ra), h0, 1, 0)].map(p => g.v(p, fn, rimReg, faceCol));
      g.quad(q[0], q[1], q[2], q[3]);
      for (const s of [-1, 1]) { const tn: V3 = [0, -s * Math.sin(am), s * Math.cos(am)];
        const ids = [P(ra, angAt(ra), h0, s, 0), P(rb, angAt(rb), h1, s, 0), P(rb, angAt(rb), h1, s, dep), P(ra, angAt(ra), h0, s, dep)].map(p => g.v(p, tn, rimReg, sideCol));
        g.quad(ids[0], ids[1], ids[2], ids[3]); }
    };
    const T = rim.type, rm = lerp(r0, r1, 0.45);
    const n = T === '5' || T === 'double' || T === 'y' || T === 'aero' ? 5 : T === '6' ? 6 : T === '10' ? 10 : 16;
    for (let k = 0; k < n; k++) {
      const an = k / n * Math.PI * 2 + 0.3;
      if (T === '5') spoke(an, an, r0, r1, 0.026, 0.036);
      else if (T === '6') spoke(an, an, r0, r1, 0.024, 0.03);
      else if (T === '10') spoke(an, an, r0, r1, 0.012, 0.017);
      else if (T === 'multi') spoke(an, an + (k % 2 ? 0.08 : -0.08), r0, r1, 0.007, 0.011);
      else if (T === 'aero') spoke(an, an, r0, r1, 0.05, Math.PI * r1 / 5 - 0.035);
      else if (T === 'double') { spoke(an - 0.05, an - 0.15, r0, r1, 0.011, 0.013); spoke(an + 0.05, an + 0.15, r0, r1, 0.011, 0.013); }
      else { spoke(an, an, r0, rm, 0.022, 0.02); spoke(an, an - 0.17, rm, r1, 0.011, 0.012); spoke(an, an + 0.17, rm, r1, 0.011, 0.012); }
    }
  }
  // Nabe mit Deckel und Radmuttern
  const hc: C3 = steel ? [0.18, 0.18, 0.19] : tone === 'dark' ? [0.08, 0.08, 0.09] : [0.55, 0.56, 0.58];
  lathe([[hubR, a - 0.05, 1, 0], [hubR, a - 0.03, 0.7, 0.7], [0.001, a - 0.02, 0, 1]], 10, steel ? STAHL : ALU, hc);
  for (let k = 0; k < nuts; k++) {
    const an = (k + 0.5) / nuts * Math.PI * 2, cy = Math.cos(an) * nutR, cz = Math.sin(an) * nutR, nr = rim.type === 'truck' ? 0.016 : 0.011;
    lathe([[nr, a - 0.04, 1, 0], [nr, a - 0.024, 0.8, 0.5], [0.001, a - 0.019, 0, 1]], 5, CHROM, [0.75, 0.75, 0.78], cy, cz);
  }
  return g;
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
/** Modelle mit fester Farbe (werden nicht zufällig lackiert); Lkw-Kabine bleibt weiß */
export const FIXED_PAINT = new Set(['police', 'taxi', 'ambulance', 'garbage-truck', 'truck', 'bus']);

/** Vorlagen aller Typen als AssetContainer (wie geladene Modelle) */
export function buildCarTemplates(scene: Scene, SCALE: number): Map<string, AssetContainer> {
  const M = mats(scene), out = new Map<string, AssetContainer>();
  luxPlateCell = luxAtlas(scene).plates[0];
  type Extra = (o: Out, B: Body) => void;
  const make = (name: string, specName: string, extra?: Extra, lackMat: Material = M.paints[0]) => {
    const spec = SPECS[specName], c = new AssetContainer(scene);
    const root = new TransformNode('auto_' + name, scene), scaled = new TransformNode('masse', scene); scaled.parent = root; scaled.scaling.setAll(1 / SCALE);
    const add = (m: Mesh | null) => { if (!m) return; m.parent = scaled; c.meshes.push(m); };
    const B = new Body(spec), o: Out = { lack: new MB(), glas: new MB(), teile: new MB(), head: new MB(), tail: new MB(), kz: new MB() };
    shell(B, o); front(B, o); rear(B, o); side(B, o); if (spec.bed) cabWindow(B, o);
    extra?.(o, B);
    add(o.lack.build('lack', scene, lackMat, false)); add(o.glas.build('glas', scene, M.glass, false)); add(o.teile.build('anbauteile', scene, M.parts, true));
    add(o.head.build('scheinwerfer', scene, M.head, false)); add(o.tail.build('ruecklicht', scene, M.tail, false));
    add(o.kz!.build('kennzeichen', scene, luxAtlas(scene).mat, false));
    // Räder: Knoten pro Rad (Achse = X), darunter ein Mesh mit Reifen und Felge
    const tw = spec.tireW ?? 0.235, hw = spec.W / 2, wr = wheel(spec, false), wl = wheel(spec, true);
    for (const [fz, tag] of [[B.wz[0], 'front'], [B.wz[1], 'back']] as const) for (const [sx, side] of [[-1, 'left'], [1, 'right']] as const) {
      const n = new TransformNode(`wheel-${tag}-${side}`, scene); n.parent = scaled; n.position.set(sx * (hw - tw / 2 - 0.004), spec.wheelR, fz); c.transformNodes.push(n);
      const m = (sx > 0 ? wr : wl).build('rad', scene, M.parts, true)!; m.parent = n; c.meshes.push(m);
    }
    c.transformNodes.push(root, scaled);
    for (const m of c.meshes) scene.removeMesh(m); for (const t of c.transformNodes) scene.removeTransformNode(t);
    tplWheelR.set(name, spec.wheelR); out.set(name, c);
  };
  // 15 zivile Bauformen
  for (const n of ['kleinwagen', 'supermini', 'kompakt', 'kompakt-sport', 'limousine', 'oberklasse', 'elektro', 'kombi', 'coupe', 'crossover', 'kompakt-suv', 'gross-suv', 'minivan', 'transporter', 'pickup']) make(n, n);
  // Taxi: dunkle Oberklasse mit gelbem Dachschild
  make('taxi', 'oberklasse', (o, B) => { const y = B.topAt(-0.15, 0).p[1]; cube(o.teile, -0.3, y + 0.03, -0.27, 0.3, y + 0.17, -0.05, GLANZ, K.gelb); cube(o.teile, -0.32, y - 0.01, -0.29, 0.32, y + 0.03, -0.03, MATT, K.kunststoff); }, M.paints[1]);
  // Hochdachkombi (Lieferdienst)
  make('delivery', 'hochdachkombi');
  // Lkw: weiße Kabine, Fahrgestell, Kofferaufbau, Kotflügel hinten
  const chassis = (o: Out, B: Body, boxTo: number) => {
    const w = B.spec.W / 2, zr = B.wz[1], R = B.R, k = K.kunststoff;
    cube(o.teile, -0.45, 0.62, -3.3, -0.33, 0.92, 1.3, MATT, k); cube(o.teile, 0.33, 0.62, -3.3, 0.45, 0.92, 1.3, MATT, k);
    for (const s of [-1, 1]) {
      cube(o.teile, s * (w - 0.03), R * 2 + 0.06, zr - R - 0.15, s * (w - 0.35), R * 2 + 0.09, zr + R + 0.15, MATT, k); // Kotflügel
      cube(o.teile, s * (w - 0.04), 0.5, 1.0, s * (w - 0.3), 0.56, 1.2, MATT, k); // Trittstufe hinter der Kabine
      cube(o.teile, s * (w - 0.08), 0.55, -1.0, s * (w - 0.1), 0.62, 0.9, STAHL, [0.4, 0.4, 0.42]); // Seitenschutz
      cube(o.teile, s * (w - 0.35), 0.45, -0.2, s * (w - 0.85), 0.75, 0.4, STAHL, [0.5, 0.5, 0.52]); // Tank
      cube(o.tail, s * (w - 0.1), 0.62, -3.32, s * (w - 0.35), 0.72, -3.28, 0, WHITE);
    }
    cube(o.teile, -w + 0.06, 0.5, -3.32, w - 0.06, 0.6, -3.25, STAHL, [0.4, 0.4, 0.42]); // Unterfahrschutz
    void boxTo;
  };
  make('truck', 'lkw', (o, B) => { const w = B.spec.W / 2 + 0.06; chassis(o, B, 1.2);
    cube(o.teile, -w, 1.0, -3.28, w, 3.4, 1.2, GLANZ, [0.86, 0.87, 0.86]);
    for (const s of [-1, 1]) for (const z of [-3.27, 1.19]) cube(o.teile, s * (w + 0.004), 1.0, z - 0.03, s * (w - 0.04), 3.4, z + 0.03, ALU, K.silber);
    cube(o.teile, -w - 0.01, 0.95, -3.3, w + 0.01, 1.02, 1.22, ALU, K.silber); cube(o.teile, -w - 0.01, 3.38, -3.3, w + 0.01, 3.42, 1.22, ALU, K.silber);
    cube(o.teile, -0.005, 1.02, -3.3, 0.005, 3.38, -3.285, MATT, K.dunkel); }, M.white);
  // Müllwagen (kommunal orange, Aufbau mit Schüttung hinten)
  make('garbage-truck', 'lkw', (o, B) => { const w = B.spec.W / 2 + 0.05; chassis(o, B, 1.2);
    cube(o.lack, -w, 1.0, -2.7, w, 3.2, 1.2, 0, WHITE); cube(o.teile, -w - 0.03, 0.8, -3.35, w + 0.03, 2.9, -2.7, STAHL, [0.4, 0.4, 0.42]);
    cube(o.teile, -w - 0.005, 1.9, -2.6, w + 0.005, 2.1, 1.15, GLANZ, K.weiss); }, M.orange);
  // Rettungswagen: weißer Transporter, rote/gelbe Streifen, Blaulichtbalken
  make('ambulance', 'transporter', (o, B) => {
    patch(o.teile, B, (u, v) => B.sideAt(lerp(-2.5, 0.85, u), lerp(1.2, 1.45, v)), 12, 1, 0.003, GLANZ, K.rot, true);
    patch(o.teile, B, (u, v) => B.sideAt(lerp(-2.5, 0.85, u), lerp(1.47, 1.55, v)), 12, 1, 0.003, GLANZ, K.gelb, true);
    const y = B.topAt(1.0, 0).p[1];
    cube(o.teile, -0.55, y, 0.95, 0.55, y + 0.12, 1.2, BLAU, K.blau); cube(o.teile, -0.5, B.topAt(-2.35, 0).p[1], -2.45, 0.5, B.topAt(-2.35, 0).p[1] + 0.1, -2.3, BLAU, K.blau); }, M.white);
  // Polizei Lëtzebuerg: weißer Kombi mit blauem und gelbem Streifen, Lichtbalken
  make('police', 'kombi', (o, B) => { const y = B.belt(0) - 0.28;
    patch(o.teile, B, (u, v) => B.sideAt(lerp(-2.1, 1.95, u), lerp(y, y + 0.15, v)), 16, 1, 0.003, GLANZ, K.blau, true);
    patch(o.teile, B, (u, v) => B.sideAt(lerp(-2.1, 1.95, u), lerp(y - 0.09, y - 0.01, v)), 16, 1, 0.003, GLANZ, K.gelb, true);
    const t = B.topAt(-0.12, 0).p[1];
    cube(o.teile, -0.52, t + 0.0, -0.27, 0.52, t + 0.04, 0.02, MATT, K.kunststoff); cube(o.teile, -0.5, t + 0.04, -0.25, 0.5, t + 0.13, 0.0, BLAU, K.blau); }, M.white);
  // Stadtbus: weiß mit blauem Band und dunklem Fensterband; Zielanzeige vorn; Türflügel als eigene Knoten (traffic.ts öffnet sie)
  make('bus', 'stadtbus', (o, B) => {
    patch(o.teile, B, (u, v) => B.sideAt(lerp(-5.85, 5.8, u), lerp(0.42, 0.78, v)), 24, 1, 0.003, GLANZ, K.blau, true);
    const t = B.topAt(5.6, 0).p[1];
    cube(o.teile, -0.95, t - 0.42, 5.9, 0.95, t - 0.12, 5.99, LINSE, K.schwarz); cube(o.teile, -0.9, t - 0.38, 5.985, 0.9, t - 0.16, 5.995, BLAU, [0.9, 0.5, 0.05]);
    cube(o.teile, -1.1, 3.02, -4.5, 1.1, 3.28, 1.5, MATT, [0.75, 0.76, 0.78]); // Dachaufbau (Klima, Akkus)
  }, M.white);
  const bus = out.get('bus');
  if (bus) {
    const masse = bus.transformNodes.find(n => n.name === 'masse')!, hw = SPECS.stadtbus.W / 2;
    // Türen auf der rechten Seite (−X): vorn und Mitte, je zwei Flügel
    for (const [k, z0] of [[0, 4.35], [1, -0.6]] as const) for (const [leaf, dz] of [['a', 0], ['b', 0.6]] as const) {
      const g = new MB(), z = z0 + dz;
      cube(g, -hw - 0.035, 0.36, 0, -hw + 0.005, 2.72, 0.6, LINSE, [0.04, 0.05, 0.055]);
      cube(g, -hw - 0.045, 0.36, 0, -hw - 0.03, 2.72, 0.05, MATT, K.kunststoff); cube(g, -hw - 0.045, 0.36, 0.55, -hw - 0.03, 2.72, 0.6, MATT, K.kunststoff);
      cube(g, -hw - 0.045, 1.45, 0, -hw - 0.03, 1.5, 0.6, MATT, K.kunststoff);
      const n = new TransformNode(`tuer-${k}${leaf}`, scene); n.parent = masse; n.position.set(0, 0, z); bus.transformNodes.push(n);
      const m = g.build('bustuer', scene, M.parts, true)!; m.parent = n; bus.meshes.push(m); scene.removeMesh(m); scene.removeTransformNode(n);
    }
  }
  return out;
}
