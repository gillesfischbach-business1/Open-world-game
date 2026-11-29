import {
  AssetContainer, Mesh, MeshBuilder, PBRMaterial, StandardMaterial, Color3, TransformNode, type Scene, type Material,
} from '@babylonjs/core';
import { GeoBuilder } from '../world/geo';

/**
 * Eigene, realistisch proportionierte Autos aus Code (ersetzen die Spielzeug-Modelle):
 * Karosserie aus Querschnitten entlang der Länge (Motorhaube → Windschutzscheibe → Dach → Heckscheibe → Kofferraum),
 * getönte Scheiben, Scheinwerfer/Rücklichter, Räder mit Reifen und Felge. Lack mit Klarlackschicht.
 * Maße in Metern, vorne = +Z, Räder als Knoten „wheel-front-left“ usw. (traffic.ts dreht und lenkt sie).
 * Die Vorlage hängt unter einem Knoten mit Maßstab 1/SCALE, weil traffic.ts die Wurzel um SCALE vergrößert.
 */
export interface Station { z: number; belt: number; top: number; }
export interface CarSpec { L: number; W: number; wheelR: number; wheelBase: number; ground: number; stations: Station[]; topInset: number; color?: Color3; }

const N = (z: number, belt: number, top = belt): Station => ({ z, belt, top });
export const SPECS: Record<string, CarSpec> = {
  sedan: { L: 4.7, W: 1.82, wheelR: 0.33, wheelBase: 2.8, ground: 0.18, topInset: 0.17, stations: [
    N(-2.35, 0.62), N(-2.25, 0.86), N(-1.95, 0.96, 0.98), N(-1.5, 0.98, 1.04), N(-1.05, 0.99, 1.38), N(-0.55, 1.0, 1.45), N(0.5, 1.0, 1.45),
    N(0.95, 0.99, 1.22), N(1.3, 0.97, 1.0), N(1.85, 0.9), N(2.2, 0.8), N(2.35, 0.58)] },
  hatch: { L: 4.1, W: 1.78, wheelR: 0.31, wheelBase: 2.55, ground: 0.17, topInset: 0.16, stations: [
    N(-2.05, 0.66), N(-1.95, 0.95, 1.2), N(-1.75, 0.98, 1.42), N(-1.3, 1.0, 1.48), N(0.35, 1.0, 1.48),
    N(0.8, 0.98, 1.22), N(1.15, 0.95, 0.98), N(1.65, 0.88), N(1.95, 0.78), N(2.05, 0.58)] },
  suv: { L: 4.75, W: 1.92, wheelR: 0.38, wheelBase: 2.85, ground: 0.24, topInset: 0.14, stations: [
    N(-2.38, 0.78), N(-2.28, 1.08, 1.5), N(-2.1, 1.1, 1.7), N(-1.6, 1.12, 1.74), N(0.45, 1.12, 1.74),
    N(0.95, 1.1, 1.45), N(1.3, 1.08, 1.12), N(1.95, 1.02), N(2.3, 0.92), N(2.38, 0.7)] },
  van: { L: 5.4, W: 2.0, wheelR: 0.36, wheelBase: 3.4, ground: 0.2, topInset: 0.06, stations: [
    N(-2.7, 0.7), N(-2.62, 1.0, 2.35), N(-2.5, 1.0, 2.45), N(1.3, 1.0, 2.45),
    N(1.75, 1.0, 1.95), N(2.1, 0.98, 1.3), N(2.5, 0.92), N(2.7, 0.65)] },
};

const PAINTS = [new Color3(0.92, 0.92, 0.9), new Color3(0.04, 0.04, 0.05), new Color3(0.55, 0.57, 0.6), new Color3(0.3, 0.31, 0.33),
  new Color3(0.06, 0.12, 0.3), new Color3(0.5, 0.05, 0.05), new Color3(0.15, 0.2, 0.17), new Color3(0.75, 0.72, 0.66)];
export const paintCount = PAINTS.length;

let shared: { paints: PBRMaterial[]; glass: PBRMaterial; trim: PBRMaterial; tire: PBRMaterial; rim: PBRMaterial; head: StandardMaterial; tail: StandardMaterial; blue: StandardMaterial; yellow: PBRMaterial } | null = null;
function mats(scene: Scene) {
  if (shared) return shared;
  const paint = (c: Color3, i: number) => { const m = new PBRMaterial('autolack' + i, scene); m.albedoColor = c; m.metallic = 0.55; m.roughness = 0.32;
    m.clearCoat.isEnabled = true; m.clearCoat.intensity = 1; m.clearCoat.roughness = 0.04; m.backFaceCulling = false; m.twoSidedLighting = true; return m; };
  const glass = new PBRMaterial('autoglas', scene); glass.albedoColor = new Color3(0.02, 0.03, 0.04); glass.metallic = 0.3; glass.roughness = 0.05; glass.backFaceCulling = false; glass.twoSidedLighting = true;
  const trim = new PBRMaterial('autoplastik', scene); trim.albedoColor = new Color3(0.04, 0.04, 0.045); trim.roughness = 0.7; trim.backFaceCulling = false; trim.twoSidedLighting = true;
  const tire = new PBRMaterial('reifen', scene); tire.albedoColor = new Color3(0.03, 0.03, 0.03); tire.roughness = 0.9;
  const rim = new PBRMaterial('felge', scene); rim.albedoColor = new Color3(0.75, 0.76, 0.78); rim.metallic = 0.95; rim.roughness = 0.25;
  const em = (n: string, c: Color3) => { const m = new StandardMaterial(n, scene); m.disableLighting = true; m.emissiveColor = c; return m; };
  const yellow = new PBRMaterial('polizei_gelb', scene); yellow.albedoColor = new Color3(0.95, 0.75, 0.05); yellow.roughness = 0.4;
  shared = { paints: PAINTS.map(paint), glass, trim, tire, rim, head: em('scheinwerfer', new Color3(0.95, 0.95, 0.9)), tail: em('ruecklicht', new Color3(0.6, 0.02, 0.02)), blue: em('polizei_blau', new Color3(0.05, 0.25, 1)), yellow };
  return shared;
}
/** Lack-Material Nr. i (für zufällige Farben je Auto) */
export function paint(scene: Scene, i: number) { return mats(scene).paints[i % PAINTS.length]; }

function body(spec: CarSpec) {
  const lack = new GeoBuilder(), glas = new GeoBuilder(), unten = new GeoBuilder(), w = spec.W / 2;
  // gerundeter Querschnitt (14 Punkte): Schweller, Seite, Gürtellinie, Fensterkante, Dachkanten
  const section = (s: Station) => { const wt = w - spec.topInset, g = spec.ground, cab = s.top - s.belt;
    return [[-w * 0.86, g], [-w * 0.97, g + 0.12], [-w, g + 0.32], [-w, s.belt - 0.08], [-w * 0.97, s.belt], [-wt, s.top - Math.min(0.06, cab * 0.3)], [-wt * 0.9, s.top],
      [wt * 0.9, s.top], [wt, s.top - Math.min(0.06, cab * 0.3)], [w * 0.97, s.belt], [w, s.belt - 0.08], [w, g + 0.32], [w * 0.97, g + 0.12], [w * 0.86, g]] as [number, number][]; };
  const kind = ['lack', 'lack', 'lack', 'lack', 'seite', 'dach', 'dach', 'dach', 'seite', 'lack', 'lack', 'lack', 'lack', 'unten'] as const, NP = 14;
  // Längsprofil glätten (Catmull-Rom, 3 Zwischenschritte je Abschnitt) – weniger Kanten an Haube und Scheiben
  const st = spec.stations, sm: Station[] = [];
  for (let i = 0; i + 1 < st.length; i++) for (let k = 0; k < 3; k++) {
    const t = k / 3, p0 = st[Math.max(0, i - 1)], p1 = st[i], p2 = st[i + 1], p3 = st[Math.min(st.length - 1, i + 2)];
    const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    const belt = cr(p0.belt, p1.belt, p2.belt, p3.belt), top = Math.max(belt, cr(p0.top, p1.top, p2.top, p3.top));
    sm.push({ z: p1.z + (p2.z - p1.z) * t, belt, top });
  }
  sm.push(st[st.length - 1]);
  for (let i = 0; i + 1 < sm.length; i++) {
    const A = sm[i], B = sm[i + 1], a = section(A), b = section(B);
    const steep = Math.abs(B.top - A.top) / Math.max(0.01, B.z - A.z) > 0.35 && Math.max(A.top - A.belt, B.top - B.belt) > 0.1; // Front-/Heckscheibe
    for (let j = 0; j < NP; j++) {
      const k = (j + 1) % NP, q = [[a[j][0], a[j][1], A.z], [a[k][0], a[k][1], A.z], [b[k][0], b[k][1], B.z], [b[j][0], b[j][1], B.z]];
      const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
      let g = kind[j] === 'unten' ? unten : kind[j] === 'seite' ? (Math.max(A.top - A.belt, B.top - B.belt) > 0.1 ? glas : lack) : kind[j] === 'dach' ? (steep ? glas : lack) : lack;
      g.quad(q, uv);
    }
  }
  // Stirnseiten (Front und Heck) als Fächer
  for (const s of [sm[0], sm[sm.length - 1]]) {
    const p = section(s), c = [0, (s.belt + spec.ground) / 2, s.z];
    for (let j = 0; j < NP; j++) { const k = (j + 1) % NP; lack.quad([c, [p[j][0], p[j][1], s.z], [p[k][0], p[k][1], s.z], c], [[0, 0], [1, 0], [1, 1], [0, 1]]); }
  }
  return { lack, glas, unten };
}

/** Vorlagen aller Typen als AssetContainer (wie geladene Modelle) */
export function buildCarTemplates(scene: Scene, SCALE: number): Map<string, AssetContainer> {
  const M = mats(scene), out = new Map<string, AssetContainer>();
  const make = (name: string, specName: keyof typeof SPECS, extra?: (root: TransformNode, add: (m: Mesh, mat: Material) => void) => void, paintIdx = 0) => {
    const spec = SPECS[specName], c = new AssetContainer(scene);
    const root = new TransformNode('auto_' + name, scene), scaled = new TransformNode('masse', scene); scaled.parent = root; scaled.scaling.setAll(1 / SCALE);
    const add = (m: Mesh, mat: Material) => { m.material = mat; m.parent = scaled; m.isPickable = true; c.meshes.push(m); };
    const b = body(spec);
    for (const [g, mat, nm] of [[b.lack, M.paints[paintIdx], 'lack'], [b.glas, M.glass, 'glas'], [b.unten, M.trim, 'unterboden']] as const) {
      const m = g.build(nm, scene, mat); if (m) { m.unfreezeWorldMatrix(); add(m, mat); }
    }
    // Lichter vorne/hinten, Kühlergrill
    const front = spec.stations[spec.stations.length - 1], rear = spec.stations[0], hw = spec.W / 2;
    for (const s of [-1, 1]) {
      const mir = MeshBuilder.CreateBox('spiegel', { width: 0.2, height: 0.12, depth: 0.08 }, scene); mir.position.set(s * (hw + 0.06), (front.belt + 1.05) / 2 + 0.05, spec.L * 0.13); add(mir, M.trim);
      const hl = MeshBuilder.CreateBox('scheinwerfer', { width: 0.42, height: 0.12, depth: 0.05 }, scene); hl.position.set(s * (hw - 0.3), front.belt - 0.08, front.z + 0.015); add(hl, M.head);
      const tl = MeshBuilder.CreateBox('ruecklicht', { width: 0.32, height: 0.1, depth: 0.05 }, scene); tl.position.set(s * (hw - 0.25), rear.belt - 0.08, rear.z - 0.015); add(tl, M.tail);
    }
    const gr = MeshBuilder.CreateBox('grill', { width: spec.W * 0.45, height: 0.16, depth: 0.04 }, scene); gr.position.set(0, front.belt - 0.25, front.z + 0.012); add(gr, M.trim);
    // Räder: Knoten pro Rad, darunter Reifen + Felge (Achse = X)
    for (const [fz, tag] of [[spec.wheelBase / 2, 'front'], [-spec.wheelBase / 2, 'back']] as const) for (const [sx, side] of [[-1, 'left'], [1, 'right']] as const) {
      const n = new TransformNode(`wheel-${tag}-${side}`, scene); n.parent = scaled; n.position.set(sx * (hw - 0.1), spec.wheelR, fz); // Reifenflanke schließt mit der Seite ab (sichtbar) c.transformNodes.push(n);
      const tire = MeshBuilder.CreateCylinder('reifen', { diameter: spec.wheelR * 2, height: 0.24, tessellation: 18 }, scene); tire.rotation.z = Math.PI / 2; tire.parent = n; tire.material = M.tire; c.meshes.push(tire);
      const rim = MeshBuilder.CreateCylinder('felge', { diameter: spec.wheelR * 1.25, height: 0.25, tessellation: 10 }, scene); rim.rotation.z = Math.PI / 2; rim.parent = n; rim.material = M.rim; c.meshes.push(rim);
    }
    extra?.(scaled, add);
    c.transformNodes.push(root, scaled);
    for (const m of c.meshes) scene.removeMesh(m); for (const t of c.transformNodes) scene.removeTransformNode(t);
    out.set(name, c);
  };
  make('sedan', 'sedan'); make('hatchback-sports', 'hatch'); make('suv', 'suv'); make('suv-luxury', 'suv'); make('sedan-sports', 'sedan');
  make('van', 'van'); make('delivery', 'van'); make('truck', 'van'); make('garbage-truck', 'van');
  make('taxi', 'sedan', (r, add) => { const s = MeshBuilder.CreateBox('taxischild', { width: 0.6, height: 0.18, depth: 0.25 }, scene); s.position.set(0, 1.55, -0.1); add(s, M.yellow); });
  make('ambulance', 'van', (r, add) => { for (const s of [-1, 1]) { const st = MeshBuilder.CreateBox('streifen', { width: 0.02, height: 0.25, depth: 4.6 }, scene); st.position.set(s * 1.005, 1.25, 0); add(st, M.tail); }
    const bar = MeshBuilder.CreateBox('blaulicht', { width: 1.1, height: 0.12, depth: 0.25 }, scene); bar.position.set(0, 2.52, 1.0); add(bar, M.blue); }, 0);
  // Polizei Lëtzebuerg: weiß mit blauem und gelbem Streifen, Lichtbalken
  make('police', 'sedan', (r, add) => {
    for (const s of [-1, 1]) {
      const b1 = MeshBuilder.CreateBox('streifen_blau', { width: 0.02, height: 0.14, depth: 4.0 }, scene); b1.position.set(s * 0.915, 0.78, 0); add(b1, M.blue);
      const b2 = MeshBuilder.CreateBox('streifen_gelb', { width: 0.02, height: 0.08, depth: 4.0 }, scene); b2.position.set(s * 0.915, 0.66, 0); add(b2, M.yellow);
    }
    const bar = MeshBuilder.CreateBox('blaulicht', { width: 1.0, height: 0.1, depth: 0.25 }, scene); bar.position.set(0, 1.5, -0.1); add(bar, M.blue);
  }, 0);
  return out;
}
