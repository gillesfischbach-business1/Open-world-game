import { Quaternion, Vector3, Axis, PointLight, Color3, Mesh, VertexBuffer, VertexData, PBRMaterial, StandardMaterial, DynamicTexture, Matrix, type Material, MeshBuilder, PhysicsAggregate, PhysicsShapeType, type AssetContainer, type Scene, type TransformNode, type AbstractMesh } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { wrap, type Network, type Path, type Sample, type JNode, type NodeEnd } from '../world/network';
import { rng, pip, type WorldData } from '../world/data';
import { Rays } from '../core/ray';
import { buildCarTemplates, paint, pickPaint, wheelRadius, CIVIL_MODELS, FIXED_PAINT } from './carmodels';
import { handlingFor, engine, type Handling, type EngineState } from './handling';
import { CarBody, type CarControls, type PhysEnv } from './carphysics';
import { CarLights, type LampPos } from './lights';
import { DriveControls } from './drivecontrols';
import { Debris } from './debris';
import type { Signals } from '../world/signals';
import { RoadNav } from './roadnav';
import { PoliceNav } from './policenav';
import { lineAnchors, anchorAfter, busChoice, lineTangent, linePoint } from './busroute';
import { Parking, type ParkState } from './parking';

/** Stellplatz eines geparkten Autos: x, y (Boden), z, Blickrichtung */
export type ParkSpot = [number, number, number, number];

const CIVIL = CIVIL_MODELS;
const SCALE = 1.75;
export type Kind = 'traffic' | 'parked' | 'player' | 'police';

interface Wheel { n: TransformNode; base: Quaternion; front: boolean; y0: number; idx: number; }
/** Fahrt durch eine Kreuzung: Bézier-Bogen vom Ende des alten Wegs auf die Spur des neuen */
interface Man { P: number[][]; L: number; u: number; node: JNode; from: NodeEnd; to: Path; dir: 1 | -1; s: number; off: number; lane: number; turn: number; lut: number[]; }
/** geplante Weiterfahrt am nächsten Knoten */
interface Plan { p: Path; dir: 1 | -1; node: JNode; from: NodeEnd; turn: number; lane: number; }
/** Buslinie aus public/data/bus.json (OSM) */
export interface BusLine { ref: string; name: string; net: string; col: string; pts: number[]; len: number; stops: Array<{ n: string; x: number; z: number; u: number }>; cum: number[]; }
interface BusState { line: BusLine; u: number; next: number; dwell: number; doors: number; atStop: string | null; lost: number; /** Suche nach Wiedereinstieg (s) */ scan: number; /** fährt zum Start der nächsten Linie (s) */ approach: number; /** Linienwechsel am Linienende */ turns: number; }

/** Ein Fahrzeug: fährt im Verkehr, steht geparkt, wird von Blëtz gefahren oder ist Polizei. */
export class Car {
  static ids = 1;
  /** fortlaufende Nummer */ readonly id = Car.ids++;
  wheelR = 0.3 * SCALE; kind: Kind = 'traffic'; pos = new Vector3(); yaw = 0; speed = 0; steer = 0; spin = 0; stalled = 0; vy = 0; stuck = 0; bounce = 0;
  path!: Path; s = 0; dir: 1 | -1 = 1;
  /** halbe Länge/Breite aus dem Modell (Lkw ≠ Kleinwagen): Abstand, Stoßerkennung */ halfLen = 2.3; halfW = 0.95;
  /** Motor für den Klang (Team Audio): Drehzahl (U/min), Gang (−1 rückwärts, 0 Leerlauf, 1…6), Last 0…1 */ rpm = 800; gear = 0; load = 0;
  /** Bremslicht an / Blinker (−1 links, 1 rechts, 2 Warnblinker) */ braking = false; blink = 0;
  /** Fahrdynamik-Daten des Modells */ h: Handling;
  /** Starrkörper (Spieler, Polizei, nach Stoß/Unfall) – sonst null (KI auf der Spur) */ body: CarBody | null = null;
  /** Bus: Linie, Halt */ bus: BusState | null = null;
  // KI-Zustand
  /** Blinker-Haltezeit (s), z. B. Bus an der Haltestelle */ blinkT = 0; /** Einbahn-Sackgasse: neu einsetzen */ lost = false; /** Verklemmung (Kreis aus Wartenden): kurz andere KI-Autos ignorieren (s) */ ghost = 0;
  /** Parken (parking.ts): Rangieren oder abgestellt; sucht einen Parkplatz */ park: ParkState | null = null; wantPark = false;
  /** Polizei: letzte Lenkrichtung, bester Abstand zu Blëtz und Zeit ohne Annäherung, Zeit als Wrack */ navWant = 0; best = 1e9; bestT = 0; deadT = 0;
  lane = 0; off = 0; next: Plan | null = null; man: Man | null = null; go = false; committed = false; wait = 0; blocker: Car | null = null;
  drv = 1; acc = 0; lcT = 0; lcTo = -1; dormant = false; rest = 0; wreck = false; pitch = 0; roll = 0; lamps!: LampPos; eng: EngineState = { rpm: 800, gear: 0, load: 0 };
  constructor(public model: string, public root: TransformNode, public meshes: AbstractMesh[], public wheels: Wheel[]) { this.h = handlingFor(model); }
  get fwd() { return new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  /** Masse in kg (für Stöße: traffic.impulse) */ get mass() { return this.h.mass; }
  sync(dt: number) {
    this.root.position.copyFrom(this.pos);
    if (this.body) this.root.rotationQuaternion = this.body.q.clone();
    else this.root.rotationQuaternion = Quaternion.FromEulerAngles(this.pitch, this.yaw, this.roll);
    this.spin += this.speed * dt / this.wheelR;
    for (const w of this.wheels) {
      w.n.rotationQuaternion = Quaternion.RotationAxis(Axis.Y, w.front ? -this.steer : 0).multiply(w.base).multiply(Quaternion.RotationAxis(Axis.X, this.spin));
      if (this.body) w.n.position.y = w.y0 + this.body.visual[w.idx]; else if (w.n.position.y !== w.y0) w.n.position.y = w.y0;
    }
  }
}

/** Punkt (Person) innerhalb des Fahrzeug-Rechtecks + 30 cm? */
const touches = (c: Car, p: Vector3) => { const dx = p.x - c.pos.x, dz = p.z - c.pos.z, f = c.fwd; return Math.abs(p.y - c.pos.y) < 2.5 && Math.abs(dx * f.x + dz * f.z) < c.halfLen + 0.3 && Math.abs(dx * f.z - dz * f.x) < c.halfW + 0.3; };

export interface DriveInput { throttle: number; steer: number; handbrake?: boolean; }
/** Ergebnis eines Langzeitlaufs (traffic.simulate) */
export interface SimStats { seconds: number; cars: number; maxWait: number; stuck: number; meanSpeed: number; jamRa: number; signalStops: number; busStops: number; laneErr: number; /** lange Wartende: Beschreibung für die Fehlersuche */ stuckList: string[]; }

const A_MAX = 1.6, B_COMF = 2.6, S0 = 2.2, T_HW = 1.25;
/** Verkehrsdichte über den Tag (Anteil der Autos): nachts wenig, Berufsverkehr 7–9 und 16–19 Uhr voll */
export function density(hour: number) {
  const k = [0.22, 0.18, 0.15, 0.15, 0.2, 0.35, 0.6, 0.95, 1, 0.85, 0.7, 0.72, 0.78, 0.75, 0.72, 0.78, 0.95, 1, 1, 0.8, 0.6, 0.48, 0.38, 0.3];
  const i = Math.floor(hour) % 24, f = hour - Math.floor(hour); return k[i] * (1 - f) + k[(i + 1) % 24] * f;
}

/**
 * Verkehr nach luxemburgischen Regeln (Rechtsverkehr):
 *  – richtige Spur je nach Spurzahl/Einbahn, Spurwechsel und Abbiegen mit Blinker, weiches Beschleunigen/Bremsen
 *    (Folgemodell „Intelligent Driver Model“), Kurven- und Abbiegegeschwindigkeit
 *  – Kreuzungen: Ampeln (Haltelinie, Gelb), Vorfahrt Haupt- vor Nebenstraße, sonst rechts vor links, Kreisverkehr
 *    (Einfahrt wartet), Linksabbieger lassen Gegenverkehr durch; Auflösung gegenseitigen Wartens
 *  – Zebrastreifen: halten für Fußgänger; Busse auf echten Linien halten an Haltestellen (Türen auf)
 *  – Dichte nach Tageszeit; Bremslichter und Blinker sichtbar
 * Blëtz' Auto und die Polizei fahren mit echter Fahrphysik (carphysics.ts); Stöße schleudern Autos (impulse/blast).
 */
export class Traffic {
  cars: Car[] = []; police: Car[] = [];
  /** alle Fahrzeuge (für Reaktionen der Passanten) */ get all(): Car[] { return this.police.length ? this.cars.concat(this.police) : this.cars; } private tpl = new Map<string, AssetContainer>(); private r = rng(4242);
  private smp: Sample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 }; private siren: PointLight; private rays: Rays; private sirenT = 0;
  /** vom Leistungs-Manager gesteuert */ viewDist = 320;
  /** Uhrzeit (für die Verkehrsdichte), Ampeln – von main gesetzt */ hour = 12; signals: Signals | null = null;
  /** Buslinien (OSM) und Busse */ lines: BusLine[] = []; buses: Car[] = []; busCount = 2;
  /** Handbremse/Fahrhilfe */ controls = new DriveControls();
  onHitPerson?: (pos: Vector3, speed: number) => void; onCrash?: (speed: number, other: Car | null) => void;
  /** Zähler (Tests, Anzeige) */ stats = { signalStops: 0, busStops: 0, crossings: 0, yields: 0, grants: 0, policeReplaced: 0, busLineChanges: 0 };
  private lights: CarLights; private debris: Debris; private env: PhysEnv; private lampTpl = new Map<string, LampPos>();
  /** Straßengraph (Routensuche), Polizei-Navigation, Parken */ readonly nav: RoadNav; readonly pnav: PoliceNav; readonly parking: Parking;
  private time = 0; private app = new Map<JNode, Array<{ c: Car; end: NodeEnd; dist: number; v: number; turn: number }>>(); private inside = new Map<JNode, Car[]>();
  constructor(private scene: Scene, private net: Network, private count: number,
    private ground: (m: AbstractMesh) => boolean, private solid: (m: AbstractMesh) => boolean) {
    this.rays = new Rays(scene);
    this.siren = new PointLight('blaulicht', new Vector3(), scene); this.siren.intensity = 0; this.siren.range = 30;
    this.lights = new CarLights(scene); this.debris = new Debris(scene);
    this.env = { rays: this.rays, wheelHit: m => ground(m) || solid(m), bodyHit: m => ground(m) || solid(m) };
    this.nav = new RoadNav(net); this.pnav = new PoliceNav(net, this.nav); this.parking = new Parking(net, this.nav, rng(7373)); // eigener Zufall: Parken verändert die übrige Verkehrs-Zufallsfolge nicht
  }
  /** freie Stellplätze für KI-Parken (Kandidaten: leere Parkplatz-Buchten, Parkhaus-Stellplätze; occupied: statisch geparkt) */
  initParking(cands: ParkSpot[], occupied: ParkSpot[]) { this.parking.init(cands, occupied); }
  /** Fahrzeuge aus Code (vehicles/carmodels.ts) – keine Dateien mehr zu laden; Buslinien aus data/bus.json */
  async load(onProgress?: (f: number) => void) {
    this.tpl = buildCarTemplates(this.scene, SCALE); onProgress?.(0.8);
    try { const r = await fetch('./data/bus.json'); if (r.ok) { const d = await r.json() as { lines: BusLine[] }; this.lines = d.lines.map(l => { const cum = [0]; for (let i = 2; i < l.pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(l.pts[i] - l.pts[i - 2], l.pts[i + 1] - l.pts[i - 1])); return { ...l, cum }; }); } }
    catch (e) { console.warn('Buslinien', e); }
    onProgress?.(1);
  }
  private make(model: string): Car {
    const inst = this.tpl.get(model)!.instantiateModelsToScene(n => n, false);
    const root = inst.rootNodes[0] as TransformNode; root.scaling.setAll(SCALE);
    const wheels: Wheel[] = root.getChildTransformNodes(false).filter(n => n.name.startsWith('wheel')).map(n => ({ n, base: n.rotationQuaternion?.clone() ?? Quaternion.Identity(), front: n.name.includes('front'), y0: n.position.y, idx: (n.name.includes('front') ? 0 : 2) + (n.position.x < 0 ? 0 : 1) }));
    const meshes = root.getChildMeshes(false); for (const m of meshes) { m.isPickable = true; m.receiveShadows = true; }
    // Räder, die selbst Meshes sind
    for (const m of meshes) if (m.name.startsWith('wheel') && !wheels.some(w => w.n === m)) wheels.push({ n: m, base: m.rotationQuaternion?.clone() ?? Quaternion.Identity(), front: m.name.includes('front'), y0: m.position.y, idx: 0 });
    // Lackfarbe je Auto (Polizei, Taxi, Rettungs- und Müllwagen behalten ihre Farbe)
    if (!FIXED_PAINT.has(model)) { const pm = paint(this.scene, pickPaint(this.r)); for (const m of meshes) if (m.name === 'lack') m.material = pm; }
    const c = new Car(model, root, meshes, wheels); c.wheelR = wheelRadius(model); for (const m of meshes) m.metadata = { car: c };
    const bb = root.getHierarchyBoundingVectors(true); c.halfLen = Math.max(1.5, (bb.max.z - bb.min.z) / 2); c.halfW = Math.max(0.7, (bb.max.x - bb.min.x) / 2);
    if (!this.lampTpl.has(model)) this.lampTpl.set(model, CarLights.measure(root)); c.lamps = this.lampTpl.get(model)!;
    c.drv = 0.9 + this.r() * 0.2;
    return c;
  }
  /**
   * Geparkte Autos auf den OSM-Parkplätzen: fest stehend, je 96-m-Feld und Material zu einem Mesh verschmolzen
   * (Lackfarbe als Eckpunktfarbe) – viele Autos für wenige Zeichenaufrufe. Ein Kasten je Auto als Hindernis.
   */
  parkStatic(spots: ParkSpot[]) {
    const scene = this.scene, groups = new Map<string, { mat: Material; pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] }>(), boxes: Mesh[] = [], roots: TransformNode[] = [];
    const lack = new PBRMaterial('parklack', scene); lack.albedoColor = Color3.White(); lack.metallic = 0.55; lack.roughness = 0.32; lack.clearCoat.isEnabled = true; lack.clearCoat.roughness = 0.04; lack.backFaceCulling = false; lack.twoSidedLighting = true;
    const BIG = new Set(['truck', 'garbage-truck', 'ambulance', 'police', 'taxi', 'bus']);
    for (const [x, y, z, yaw] of spots) {
      let model = this.pickModel(); for (let k = 0; k < 4 && BIG.has(model); k++) model = this.pickModel(); if (BIG.has(model)) continue;
      const inst = this.tpl.get(model)!.instantiateModelsToScene(n => n, false, { doNotInstantiate: true });
      const root = inst.rootNodes[0] as TransformNode; root.scaling.setAll(SCALE); roots.push(root);
      root.rotationQuaternion = Quaternion.Identity(); const bb = root.getHierarchyBoundingVectors(true); // Maße ungedreht
      root.position.set(x, y, z); root.rotationQuaternion = Quaternion.FromEulerAngles(0, yaw, 0);
      root.computeWorldMatrix(true); for (const n of root.getChildTransformNodes(false)) n.computeWorldMatrix(true);
      const col = (paint(scene, pickPaint(this.r)).albedoColor);
      const key = Math.floor(x / 96) + ',' + Math.floor(z / 96);
      for (const m of root.getChildMeshes(false) as Mesh[]) {
        if (!m.getTotalVertices()) continue;
        const mat = m.name === 'lack' ? lack : m.material!, g = key + '|' + mat.name;
        let grp = groups.get(g); if (!grp) groups.set(g, grp = { mat, pos: [], nor: [], uv: [], col: [], idx: [] });
        // Eckpunkte in Weltkoordinaten übernehmen (eigenes Verschmelzen: gemeinsame Geometrie der Klone bleibt unberührt)
        const P = m.getVerticesData(VertexBuffer.PositionKind)!, N = m.getVerticesData(VertexBuffer.NormalKind), U = m.getVerticesData(VertexBuffer.UVKind), C = m.getVerticesData(VertexBuffer.ColorKind), I = m.getIndices()!;
        const W = m.computeWorldMatrix(true), base = grp.pos.length / 3, v = new Vector3(), nv = new Vector3();
        for (let i = 0; i < P.length / 3; i++) {
          Vector3.TransformCoordinatesFromFloatsToRef(P[3 * i], P[3 * i + 1], P[3 * i + 2], W, v); grp.pos.push(v.x, v.y, v.z);
          if (N) { Vector3.TransformNormalFromFloatsToRef(N[3 * i], N[3 * i + 1], N[3 * i + 2], W, nv); nv.normalize(); grp.nor.push(nv.x, nv.y, nv.z); } else grp.nor.push(0, 1, 0);
          grp.uv.push(U ? U[2 * i] : 0, U ? U[2 * i + 1] : 0);
          if (m.name === 'lack') grp.col.push(col.r, col.g, col.b, 1); else if (C) grp.col.push(C[4 * i], C[4 * i + 1], C[4 * i + 2], C[4 * i + 3]); else grp.col.push(1, 1, 1, 1);
        }
        const flip = W.determinant() < 0;
        for (let i = 0; i < I.length; i += 3) if (flip) grp.idx.push(base + I[i], base + I[i + 2], base + I[i + 1]); else grp.idx.push(base + I[i], base + I[i + 1], base + I[i + 2]);
      }
      const b = MeshBuilder.CreateBox('parkkasten', { width: (bb.max.x - bb.min.x) * 0.9, height: 1.3, depth: (bb.max.z - bb.min.z) * 0.95 }, scene);
      b.position.set(x, y + 0.65, z); b.rotationQuaternion = Quaternion.FromEulerAngles(0, yaw, 0); boxes.push(b);
    }
    const out: Mesh[] = [];
    for (const [k, g] of groups) {
      const m = new Mesh('parkautos_' + k.split('|')[1], scene), vd = new VertexData();
      vd.positions = g.pos; vd.normals = g.nor; vd.uvs = g.uv; vd.indices = g.idx;
      // Farben nur, wo das Material sie nutzt (Lack, Anbauteile-Atlas)
      if (g.mat === lack || g.mat.name === 'autoteile') vd.colors = g.col;
      vd.applyToMesh(m); m.material = g.mat; m.receiveShadows = true; m.isPickable = false; m.freezeWorldMatrix(); out.push(m);
    }
    for (const r of boxes) { r.isVisible = false; new PhysicsAggregate(r, PhysicsShapeType.BOX, { mass: 0 }, scene); r.freezeWorldMatrix(); }
    for (const r of roots) r.dispose(); // leere Wurzelknoten (Meshes sind verschmolzen)
    return { meshes: out, boxes };
  }
  private pickModel() { const tot = CIVIL.reduce((a, c) => a + c[1], 0); let x = this.r() * tot; for (const [n, w] of CIVIL) if ((x -= w) <= 0) return n; return 'kompakt'; }

  // ————————————————————————— Spuren, Knoten, Planung —————————————————————————
  private endOf(c: { path: Path; dir: 1 | -1 }) { return c.dir === 1 ? 1 : 0; }
  /** Abstand der Haltelinie / des Bogenbeginns vom Wegende */
  private cut(p: Path, e: number) { const nd = p.node[e]; return nd ? Math.min(nd.cut, p.len * 0.42) : 0; }
  /** restliche Strecke bis zum Bogenbeginn am nächsten Knoten */
  private remaining(c: Car) { const e = this.endOf(c); return (c.dir === 1 ? c.path.len - c.s : c.s) - this.cut(c.path, e); }
  private nodeEnd(p: Path, e: number) { const nd = p.node[e]; return nd ? nd.ends.find(x => x.p === p && x.e === e) ?? null : null; }
  /** Weiterfahrt wählen: geradeaus bevorzugt, Zufahrten/Parkhäuser selten, Wenden nur ohne Alternative; Busse folgen ihrer Linie */
  private plan(c: Car) {
    c.next = null; c.go = false; c.committed = false; c.wait = 0;
    if (c.wantPark && this.parking.giveUp()) c.wantPark = false; // sucht nicht ewig einen Parkplatz
    const e = this.endOf(c), nd = c.path.node[e], from = this.nodeEnd(c.path, e); if (!nd || !from) return;
    const opts: Array<[Plan, number]> = [];
    for (const x of nd.ends) {
      if (x.p === c.path && x.e === e) continue;
      const dir: 1 | -1 = x.e === 0 ? 1 : -1; if (x.p.oneway && dir === -1) continue; if (!x.p.drive || x.p.foot) continue; if (c.bus && (x.p.nd || x.p.garage)) continue;
      const turn = wrap(x.hIn + Math.PI - from.hIn);
      let w = Math.abs(turn) < 0.6 ? 1 : turn < 0 ? 0.55 : 0.45;
      if (x.p.nd) w *= x.p.garage ? (c.path.garage ? 1 : (this.r() < 0.5 ? 0.35 : 0.08)) : 0.06;
      if (c.bus) { w *= Math.exp(-this.routeDist(c.bus, x.p, dir) / 6) + 1e-6; const far = x.p.node[x.e === 0 ? 1 : 0]; if (far && this.nav.deadEnd(far, x.p)) w *= 1e-4; } // Busse meiden Sackgassen (nur wenn nichts anderes geht)
      if (c.path.garage && !x.p.garage) w *= 0.6;
      if (c.wantPark && x.p.nd && !x.p.garage && this.parking.freeOn(x.p) > 0) w = 3; // Parker: Parkplatz-Gasse mit freier Bucht (Parkhaus nicht bevorzugt: sonst Gedränge an den Rampen; dort wird nur gelegentlich geparkt)
      opts.push([{ p: x.p, dir, node: nd, from, turn, lane: 0 }, w]);
    }
    let pick: Plan | null = null;
    // Bus: Weiterfahrt, die am schnellsten zum nächsten befahrbaren Punkt der Linie führt (A*, busroute.ts)
    if (c.bus && opts.length > 1) { const k = busChoice(this.nav, c.bus.line, c.bus.u, opts.map(o => o[0]), nd, c.bus.approach > 0 ? 4 : 1); if (k >= 0) pick = opts[k][0]; }
    if (pick) { /* gewählt */ } else if (opts.length) { const tot = opts.reduce((a, o) => a + o[1], 0); let k = this.r() * tot; for (const [o, w] of opts) if ((k -= w) <= 0) { pick = o; break; } pick ??= opts[opts.length - 1][0]; }
    else if (!c.path.oneway) pick = { p: c.path, dir: (c.dir === 1 ? -1 : 1), node: nd, from, turn: Math.PI, lane: 0 }; // Sackgasse: wenden
    if (!pick) return;
    const n = this.net.laneCount(pick.p, pick.dir);
    pick.lane = pick.turn < -0.6 ? 0 : pick.turn > 0.6 ? n - 1 : Math.min(n - 1, c.lane);
    c.next = pick;
  }
  /** Abstand eines Wegs (erste 25 m in Fahrtrichtung) zum weiteren Linienverlauf des Busses */
  private routeDist(b: BusState, p: Path, dir: 1 | -1) {
    const s = dir === 1 ? Math.min(p.len, 25) : Math.max(0, p.len - 25), q = this.net.sample(p, s, dir, 0, { x: 0, y: 0, z: 0, dx: 0, dz: 0 });
    return this.lineDist(b.line, q.x, q.z, b.u - 10, b.u + 120).d;
  }
  private lineDist(l: BusLine, x: number, z: number, u0: number, u1: number) {
    let bd = 1e9, bu = 0;
    for (let i = 0; i + 1 < l.cum.length; i++) {
      if (l.cum[i + 1] < u0 || l.cum[i] > u1) continue;
      const ax = l.pts[2 * i], az = l.pts[2 * i + 1], dx = l.pts[2 * i + 2] - ax, dz = l.pts[2 * i + 3] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d < bd) { bd = d; bu = l.cum[i] + t * Math.sqrt(L2); }
    }
    return { d: bd, u: bu };
  }
  /** Bogen durch den Knoten anlegen */
  private startMan(c: Car) {
    const pl = c.next!, q = this.net.sample(c.path, c.s, c.dir, c.off, this.smp), P0 = [q.x, q.y, q.z], h0 = [q.dx, q.dz];
    const e2 = pl.dir === 1 ? 0 : 1, cut2 = this.cut(pl.p, e2), s2 = pl.dir === 1 ? cut2 : pl.p.len - cut2, off2 = this.net.laneOffset(pl.p, pl.dir, pl.lane);
    const r = this.net.sample(pl.p, s2, pl.dir, off2, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), P3 = [r.x, r.y, r.z];
    const D = Math.hypot(P3[0] - P0[0], P3[2] - P0[2]), k = Math.abs(pl.turn) > 2.6 ? Math.max(4, D) : D * 0.42 + 0.3;
    const P = [P0, [P0[0] + h0[0] * k, P0[1], P0[2] + h0[1] * k], [P3[0] - r.dx * k, P3[1], P3[2] - r.dz * k], P3];
    const lut = [0]; let prev = P0;
    for (let i = 1; i <= 12; i++) { const b = bez(P, i / 12); lut.push(lut[i - 1] + Math.hypot(b[0] - prev[0], b[2] - prev[2])); prev = b; }
    c.man = { P, L: Math.max(0.5, lut[12]), u: 0, node: pl.node, from: pl.from, to: pl.p, dir: pl.dir, s: s2, off: off2, lane: pl.lane, turn: pl.turn, lut };
    c.committed = true;
  }
  private endMan(c: Car) {
    const m = c.man!; c.path = m.to; c.dir = m.dir; c.s = m.s; c.off = m.off; c.lane = m.lane; c.man = null; c.blink = c.blink === 2 ? 2 : 0; c.lcT = 0; c.lcTo = -1;
    this.plan(c);
  }

  // ————————————————————————— Einsetzen —————————————————————————
  private putOnRoad(c: Car, px: number, pz: number, r0: number, r1: number, extra?: (q: Path) => boolean) {
    const at = this.net.pick(px, pz, r0, r1, this.r, q => q.drive && !q.nd && !q.garage && (!extra || extra(q))); if (!at) return false;
    c.path = at[0]; c.s = at[1]; c.dir = c.path.oneway || this.r() < 0.5 ? 1 : -1; this.reset(c);
    c.lane = Math.floor(this.r() * this.net.laneCount(c.path, c.dir)); c.off = this.net.laneOffset(c.path, c.dir, c.lane);
    c.speed = Math.min(8, c.path.vmax / 3.6 * 0.6); c.wantPark = c.kind === 'traffic' && this.parking.roll(density(this.hour)); this.place(c); this.plan(c); return true;
  }
  private reset(c: Car) { this.parking.release(c); c.man = null; c.next = null; c.body = null; c.wreck = false; c.stalled = 0; c.rest = 0; c.blink = 0; c.braking = false; c.pitch = c.roll = 0; c.lcT = 0; c.lcTo = -1; c.blinkT = 0; c.lost = false; c.ghost = 0; }
  private place(c: Car) { const q = this.net.sample(c.path, c.s, c.dir, c.off, this.smp); c.pos.set(q.x, q.y, q.z); c.yaw = Math.atan2(q.dx, q.dz); }
  spawn(x: number, z: number) {
    for (let i = 0; i < this.count; i++) { const c = this.make(this.pickModel()); if (!this.putOnRoad(c, x, z, 12, 260)) { c.root.dispose(); continue; } c.sync(0); this.cars.push(c); }
    for (let i = 0; i < this.busCount && this.lines.length; i++) { const b = this.make('bus'); b.drv = 1; if (this.putOnLine(b, x, z, 40, 400)) { b.sync(0); this.cars.push(b); this.buses.push(b); } else b.root.dispose(); }
  }
  /** Bus auf eine Linie setzen: Punkt des Verlaufs im Abstand [r0, r1], passender Fahrweg in Linienrichtung */
  private putOnLine(c: Car, px: number, pz: number, r0: number, r1: number, line?: BusLine, u?: number): boolean {
    for (let k = 0; k < 12; k++) {
      const l = line ?? this.lines[Math.floor(this.r() * this.lines.length)], uu = u !== undefined ? Math.max(0, u + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 8) : 20 + this.r() * Math.max(1, l.len - 260);
      // Punkt und Richtung des Linienabschnitts, in dem uu liegt (früher: Richtung des folgenden Abschnitts → Bus stand oft verkehrt herum)
      const [x, z] = linePoint(l, uu), [tx, tz] = lineTangent(l, uu), d = Math.hypot(x - px, z - pz);
      if (u === undefined && (d < r0 || d > r1)) continue;
      const near = this.net.nearestDrive(x, NaN, z, 12); if (!near || near.p.nd || near.p.garage || !this.nav.connected(near.p)) continue; // nicht auf abgeschnittene Wegstücke (Bus pendelte dort)
      if (Math.abs(near.dx * tx + near.dz * tz) < 0.6) continue; // Straße quer zur Linie (Kreuzung, Busbahnhof): anderer Punkt
      const dir: 1 | -1 = near.dx * tx + near.dz * tz >= 0 ? 1 : -1;
      if (near.p.oneway && dir === -1) continue;
      c.path = near.p; c.s = near.s; c.dir = dir; this.reset(c); c.lane = 0; c.off = this.net.laneOffset(c.path, dir, 0); c.speed = 5;
      c.bus = { line: l, u: uu, next: l.stops.findIndex(s => s.u > uu + 5), dwell: 0, doors: 0, atStop: null, lost: 0, scan: 0, approach: 0, turns: 0 };
      this.place(c); this.plan(c); return true;
    }
    return false;
  }
  /** Bus (Test/Mission): auf Linie li bei Strecke u setzen */
  placeBus(bus: Car, li: number, u: number) { return this.putOnLine(bus, 0, 0, 0, 1e9, this.lines[li], u); }
  nearest(pos: Vector3, max: number): Car | null {
    let best: Car | null = null, bd = max;
    for (const c of [...this.cars, ...this.police]) { if (c.kind === 'player' || c.dormant) continue; const d = Vector3.Distance(c.pos, pos); if (d < bd) { bd = d; best = c; } }
    return best;
  }

  /** Polizei-Wagen ins Spiel bringen / entfernen, passend zur Fahndungsstufe */
  setWanted(stars: number, player: Vector3) {
    const want = stars <= 0 ? 0 : Math.min(4, Math.ceil(stars * 0.8));
    while (this.police.length < want) {
      const c = this.make('police'); c.kind = 'police';
      if (!this.putOnRoad(c, player.x, player.z, 90, 220, this.sameNet(player))) { c.root.dispose(); break; }
      this.ensureBody(c); this.police.push(c);
    }
    while (this.police.length > want) { const c = this.police.pop()!; if (c.kind === 'player') { this.police.push(c); break; } c.root.dispose(); this.pnav.forget(c.id); }
  }
  /** Filter: Wege im selben Teilnetz wie die Straße bei Blëtz (sonst kann die Polizei ihn nie erreichen) */
  private sameNet(p: Vector3) {
    const q = this.nav.nearest(p.x, p.y, p.z, 120, x => x.drive && !x.foot && !x.nd && this.nav.connected(x)), k = q ? this.nav.compOf(q.p) : -1;
    return k < 0 ? undefined : (x: Path) => this.nav.compOf(x) === k;
  }
  /** Streifenwagen entfernen (Wrack); setWanted setzt bei Bedarf einen neuen ein */
  private dropPolice(c: Car) { const i = this.police.indexOf(c); if (i >= 0) this.police.splice(i, 1); this.pnav.forget(c.id); c.root.dispose(); }

  // ————————————————————————— Stöße (für Team Spielgefühl) —————————————————————————
  /** Starrkörper anlegen (aus dem aktuellen Fahrzustand) */
  private ensureBody(c: Car) {
    if (c.body) return c.body;
    this.parking.release(c);
    const b = new CarBody(c.h); b.place(c.pos, c.yaw, c.speed); if (c.man) b.v.copyFrom(c.fwd.scale(c.speed));
    c.body = b; c.man = null; c.next = null; c.rest = 0; return b;
  }
  /**
   * Stoß auf ein Auto (z. B. Donnerblitz, Explosion): vec = Impuls in N·s (Weltkoordinaten), at = Angriffspunkt (optional,
   * erzeugt Drehung). Faustregel: vec = Richtung × Masse × gewünschte Geschwindigkeitsänderung (m/s), z. B.
   *   traffic.impulse(car, dir.scale(car.mass * 12).add(new Vector3(0, car.mass * 6, 0)))  → fliegt und überschlägt sich.
   * Das Auto wird danach physikalisch simuliert (fliegt, rollt, bleibt liegen) und fädelt sich später wieder ein.
   */
  impulse(c: Car, vec: Vector3, at?: Vector3) {
    const b = this.ensureBody(c); b.applyImpulse(vec, at ?? b.pos.add(new Vector3((this.r() - 0.5) * c.halfW, 0.4, (this.r() - 0.5) * c.halfLen)));
    c.stalled = Math.max(c.stalled, 4); c.rest = 0; return b;
  }
  /** Druckwelle: alle Autos im Umkreis radius (m) wegschleudern; strength = Geschwindigkeitsänderung (m/s) in der Mitte */
  blast(center: Vector3, radius: number, strength: number) {
    const hit: Car[] = [];
    for (const c of this.all) {
      if (c.dormant) continue; const d = Vector3.Distance(c.pos, center); if (d > radius) continue;
      const dir = c.pos.subtract(center); dir.y = 0; if (dir.lengthSquared() < 1e-4) dir.set(1, 0, 0); dir.normalize().addInPlaceFromFloats(0, 0.7, 0).normalize();
      this.impulse(c, dir.scale(c.mass * strength * (1 - d / radius) ** 0.7)); hit.push(c);
    }
    return hit;
  }

  // ————————————————————————— Fahren (Spieler, Polizei) —————————————————————————
  /** freies Fahren mit Fahrphysik: Spieler (Eingabe) oder Polizei (Verfolger-Steuerung) */
  driveFree(c: Car, inp: DriveInput, dt: number, maxV: number) {
    const b = this.ensureBody(c);
    if (c.stalled > 0) { c.stalled -= dt; inp = { throttle: 0, steer: inp.steer, handbrake: false }; }
    const ctl: CarControls = { throttle: inp.throttle * (Math.abs(b.speed) > maxV ? 0 : 1), steer: inp.steer, handbrake: !!inp.handbrake, assist: c.kind === 'player' ? this.controls.assist : 0.6 };
    b.step(dt, ctl, this.env);
    this.fromBody(c, dt, ctl.throttle);
    for (const h of b.hits) { this.onCrash?.(h.speed, null); if (h.speed > 7) this.debris.burst(h.point, h.normal, h.speed, c.pos.y); }
    this.carContacts(c);
  }
  /** Fahrzeugzustand aus dem Starrkörper übernehmen */
  private fromBody(c: Car, dt: number, throttle: number) {
    const b = c.body!; b.groundRef(c.pos); c.yaw = b.yaw; c.speed = b.speed; c.steer = b.steer;
    c.braking = (throttle < -0.05 && c.speed > 0.5) || (throttle > 0.05 && c.speed < -0.5) || (c.kind === 'player' && this.controls.handbrake);
    engine(c.h, c.speed, Math.abs(throttle), c.eng, dt); c.rpm = c.eng.rpm; c.gear = c.eng.gear; c.load = c.eng.load;
  }
  /** Zusammenstoß eines Physik-Autos mit anderen Autos: Stoß nach Masse, Spur-Autos werden mitgerissen */
  private carContacts(c: Car) {
    const b = c.body!;
    const circles = (x: Car) => { const k = Math.max(0, x.halfLen - x.halfW), g = x.fwd; return [x.pos.add(g.scale(k)), x.pos.subtract(g.scale(k))]; };
    const mine = circles(c);
    for (const o of this.all) {
      if (o === c || o.dormant || Math.abs(o.pos.y - c.pos.y) > 1.8 || Vector3.DistanceSquared(o.pos, c.pos) > (c.halfLen + o.halfLen + 1) ** 2) continue;
      let worst = 0, pa = c.pos, pb = o.pos; const R = c.halfW + o.halfW;
      for (const a of mine) for (const q of circles(o)) { const d = Math.hypot(a.x - q.x, a.z - q.z), pen = R - d; if (pen > worst) { worst = pen; pa = a; pb = q; } }
      if (worst <= 0) continue;
      const n = pa.subtract(pb); n.y = 0; if (n.lengthSquared() < 1e-6) n.set(c.fwd.z, 0, -c.fwd.x); n.normalize();
      const vo = o.body ? o.body.v : o.fwd.scale(o.speed), vn = Vector3.Dot(b.v.subtract(vo), n);
      const point = pa.add(pb).scaleInPlace(0.5).addInPlaceFromFloats(0, 0.6, 0);
      if (!o.body && (-vn > 2.5 || o.kind !== 'traffic')) this.ensureBody(o);
      const mo = o.body ? o.mass : o.mass * 4, share = mo / (c.mass + mo);
      b.pos.addInPlace(n.scale(worst * share)); if (o.body) o.body.pos.subtractInPlace(n.scale(worst * (1 - share)));
      if (vn < 0) {
        const j = -(1.3) * vn / (1 / c.mass + 1 / mo); b.applyImpulse(n.scale(j), point); if (o.body) o.body.applyImpulse(n.scale(-j), point);
        if (-vn > 2) { this.onCrash?.(-vn, o); o.stalled = Math.max(o.stalled, 3); o.blink = 2; }
        if (-vn > 7) this.debris.burst(point, n, -vn, c.pos.y);
      }
    }
  }
  /**
   * Polizei: über das Straßennetz zu Blëtz (policenav.ts), die letzten ~28 m direkt und vorsichtig heran;
   * bei Hängenbleiben zurücksetzen (Lenkung zur Route).
   */
  private policeDrive(c: Car, dt: number, player: Vector3, playerSpeed: number) {
    const to = player.subtract(c.pos), d = to.length(), vMax = 24 + playerSpeed * 0.15;
    if (c.stuck > 0) { c.stuck -= dt; this.driveFree(c, { throttle: -1, steer: -Math.sign(c.navWant || 1) }, dt, 8); if (c.stuck <= 0) this.pnav.forget(c.id); return d; }
    const cmd = c.stalled > 0 ? null : this.pnav.steer(c, dt, player.x, player.y, player.z, d, vMax);
    let thr: number;
    if (cmd) { thr = cmd.throttle; c.navWant = -cmd.steer; this.driveFree(c, cmd, dt, vMax); }
    else {
      const want = wrap(Math.atan2(to.x, to.z) - c.yaw), slow = d < 9 ? Math.max(0, (d - 5) / 4) : 1; c.navWant = want;
      thr = slow > 0.1 ? slow : -0.6 * Math.sign(c.speed);
      this.driveFree(c, { throttle: thr, steer: Math.max(-1, Math.min(1, -want * 2.2)) * (c.speed < 0 ? -1 : 1), handbrake: Math.abs(want) > 1.4 && c.speed > 12 }, dt, vMax);
    }
    // hängt fest (will fahren, kommt nicht vom Fleck)
    if (Math.abs(c.speed) < 1 && d > 10 && thr > 0.3 && c.stalled <= 0) { c.bounce += dt; if (c.bounce > 1.5) { c.stuck = 1.2; c.bounce = 0; } } else c.bounce = 0;
    return d;
  }

  /** Nachts: heller Lichtteppich vor jedem Fahrzeug (eine Fläche, je Auto eine Kopie – 1 Zeichenaufruf) */
  private glow: Mesh | null = null; private glowBuf = new Float32Array(16 * 64); darkness = 0;
  private updateGlow(player: Vector3) {
    if (this.darkness < 0.2) { if (this.glow) this.glow.isVisible = false; return; }
    if (!this.glow) {
      const g = MeshBuilder.CreateGround('scheinwerferkegel', { width: 2.6, height: 6.5 }, this.scene), t = new DynamicTexture('kegel', { width: 64, height: 128 }, this.scene, false), cx = t.getContext();
      const gr = cx.createRadialGradient(32, 128, 4, 32, 90, 80); gr.addColorStop(0, 'rgba(255,244,214,0.9)'); gr.addColorStop(1, 'rgba(255,244,214,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 64, 128); t.update(); t.hasAlpha = true;
      const m = new StandardMaterial('scheinwerferkegel', this.scene); m.disableLighting = true; m.emissiveTexture = t; m.opacityTexture = t; m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black(); m.alpha = 0.3; m.zOffset = -2; m.backFaceCulling = false;
      g.material = m; g.isPickable = false; g.alwaysSelectAsActiveMesh = true; g.thinInstanceSetBuffer('matrix', this.glowBuf, 16, false); this.glow = g;
    }
    let n = 0; const M = new Matrix();
    for (const c of this.all) {
      if (n >= 64 || c.dormant || c.kind === 'parked' || !c.root.isEnabled() || Vector3.DistanceSquared(c.pos, player) > 150 * 150) continue; // abgestellt: Licht aus
      const f = c.fwd; Matrix.ComposeToRef(Vector3.One(), Quaternion.FromEulerAngles(0, c.yaw, 0), new Vector3(c.pos.x + f.x * (c.halfLen + 3.1), c.pos.y + 0.08, c.pos.z + f.z * (c.halfLen + 3.1)), M);
      M.copyToArray(this.glowBuf, 16 * n++);
    }
    this.glow.thinInstanceBufferUpdated('matrix'); this.glow.thinInstanceCount = n; this.glow.isVisible = n > 0;
    (this.glow.material as StandardMaterial).alpha = 0.3 * Math.min(1, (this.darkness - 0.2) / 0.4);
  }

  // ————————————————————————— KI —————————————————————————
  /** Wartepflicht am Knoten? true = darf fahren */
  private mayGo(c: Car, rem: number): boolean {
    const pl = c.next!, nd = pl.node, me = pl.from;
    if (nd.signal && me.group >= 0 && this.signals) {
      const st = this.signals.state(me.group);
      if (st === 'r') return c.committed;
      if (st === 'y' && !c.committed && rem > c.speed * c.speed / (2 * 3.5) + 1.5) return false;
      if (pl.turn > 0.6 && pl.turn < 2.6) for (const a of this.app.get(nd) ?? []) { // Linksabbieger: Gegenverkehr vorlassen
        if (a.c === c || a.end === me || Math.abs(wrap(a.end.hIn - me.hIn)) < 2.3 || a.turn > 0.6) continue;
        if (a.v > 1 && a.dist / a.v < 4 && a.dist < 40) return false;
      }
      return true;
    }
    if (nd.ends.length <= 2) return true;
    const now = this.time;
    if (nd.grant === c && now < nd.grantT) return true;
    for (const o of this.inside.get(nd) ?? []) {
      if (o === c || !o.man || o.man.from === me) continue;
      if (o.blocker === c && o.speed < 0.5) continue; // steht im Knoten und wartet auf mich: sonst Verklemmung
      const opp = Math.abs(wrap(o.man.from.hIn - me.hIn)) > 2.5;
      if (opp && o.man.turn <= 0.6 && pl.turn <= 0.6) continue; // Gegenverkehr geradeaus/rechts: kreuzt nicht
      return this.yieldWait(c, nd);
    }
    for (const a of this.app.get(nd) ?? []) {
      if (a.c === c || a.end === me) continue;
      if (a.v < 1 && !a.c.committed) continue;
      if (a.dist / Math.max(a.v, 0.5) > 4.5) continue;
      const rel = wrap(a.end.hIn - me.hIn);
      if (a.end.rank > me.rank) return this.yieldWait(c, nd);
      if (a.end.rank === me.rank && !(nd.ra && me.p.t === 'ra')) {
        if (rel > 0.6 && rel < 2.5) return this.yieldWait(c, nd); // rechts vor links
        if (Math.abs(rel) >= 2.5 && pl.turn > 0.6 && a.turn <= 0.6) return this.yieldWait(c, nd); // links abbiegen: Gegenverkehr vor
      }
    }
    return true;
  }
  /** warten – nach langem gegenseitigem Warten bekommt der am längsten Wartende freie Fahrt */
  private yieldWait(c: Car, nd: JNode) {
    if (nd.grant && nd.grant !== c && this.time < nd.grantT) return false;
    // frei, wenn niemand im Knoten ist – oder nur Autos, die selbst auf mich warten (sonst Verklemmung, z. B. Parkhaus-Ebenen)
    const ins = this.inside.get(nd) ?? [];
    if (c.wait > 5 && !ins.some(o => !(o.blocker === c && o.speed < 0.5))) { nd.grant = c; nd.grantT = this.time + 3; this.stats.grants++; return true; }
    // Notlösung nach 20 s: alle im Knoten stehen still (Kreis aus Warten und Auffahren, z. B. enge Parkhaus-Ebenen) → vorsichtig durch
    if (c.wait > 20 && ins.every(o => o.speed < 0.3)) { nd.grant = c; nd.grantT = this.time + 4; c.ghost = 4; this.stats.grants++; return true; }
    return false;
  }
  /** Lücke zum Hindernis vorn (m) und dessen Geschwindigkeit */
  private leader(c: Car, people: Vector3[], player: Vector3 | null, rem: number) {
    let gap = 1e9, vl = 0, blocker: Car | null = null;
    const f = c.man ? manDir(c.man) : c.fwd, cx = c.pos.x, cz = c.pos.z;
    const consider = (d: number, v: number, o: Car | null) => { if (d < gap) { gap = d; vl = v; blocker = o; } };
    for (const o of this.all) {
      if (o === c || o.dormant || Math.abs(o.pos.y - c.pos.y) > 1.8) continue;
      if (o.kind === 'parked' && o.park) continue; // steht in einer Bucht neben der Fahrbahn (auch an Kurven nicht im Weg)
      if (c.ghost > 0 && o.kind === 'traffic' && !o.body) continue;
      if (c.man && !o.man && o.next && o.next.node === c.man.node && o.speed < 0.5 && o.kind === 'traffic' && o.path !== c.man.to) continue; // Wartende an der Haltelinie stehen nicht in meinem Bogen
      const dx = o.pos.x - cx, dz = o.pos.z - cz; if (dx * dx + dz * dz > 60 * 60) continue;
      const half = c.halfLen + o.halfLen;
      // gleiche Spur
      if (!c.man && !o.man && o.path === c.path && o.dir === c.dir && Math.abs(o.off - c.off) < 1.7) { const d = (o.s - c.s) * c.dir; if (d > 0) consider(d - half, o.speed, o); continue; }
      // geplanter nächster Weg
      if (c.next && !o.man && o.path === c.next.p && o.dir === c.next.dir && !c.man) {
        const along = o.dir === 1 ? o.s : o.path.len - o.s, cut2 = this.cut(o.path, o.dir === 1 ? 0 : 1);
        if (along > cut2 - 1 && Math.abs(o.off - this.net.laneOffset(o.path, o.dir, c.next.lane)) < 2.2) { consider(Math.max(0, rem) + 2 * cut2 + along - cut2 - half, o.speed, o); continue; }
      }
      if (c.man && !o.man && o.path === c.man.to && o.dir === c.man.dir) {
        const along = (o.s - c.man.s) * o.dir; if (along > -1 && Math.abs(o.off - c.man.off) < 2) { consider(c.man.L - c.man.u + along - half, o.speed, o); continue; }
      }
      // sonst nach Lage: vor mir, in meiner Bahn (kurz bei Querverkehr)
      const ahead = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x);
      if (ahead < 0.5) continue;
      const of = o.body ? o.body.fwd : o.fwd, al = Math.abs(f.x * of.x + f.z * of.z), lat = c.halfW + o.halfW - 0.15;
      if (side > lat + (al < 0.7 ? o.halfLen * 0.8 : 0)) continue;
      if (ahead > (al > 0.85 ? 30 : 12)) continue;
      if (o.blocker === c && c.id < o.id && o.speed < 0.5) continue; // gegenseitiges Blockieren: der Ältere fährt
      consider(ahead - c.halfLen - (al > 0.7 ? o.halfLen : o.halfW), al > 0.85 ? o.speed * Math.sign(f.x * of.x + f.z * of.z) : 0, o);
    }
    const pts = player ? [...people, player] : people;
    for (const p of pts) {
      if (Math.abs(p.y - c.pos.y) > 2.2) continue;
      const dx = p.x - cx, dz = p.z - cz, ahead = dx * f.x + dz * f.z; if (ahead < 0.5 || ahead > 22) continue;
      if (Math.abs(dx * f.z - dz * f.x) < c.halfW + 0.9) consider(ahead - c.halfLen - 0.6, 0, null);
    }
    c.blocker = blocker;
    // Kreis aus gegenseitig Wartenden (A wartet auf B, B auf C, C auf A): das Auto mit der kleinsten Nummer fährt kurz durch
    const b0 = blocker as Car | null;
    if (b0 && c.wait > 6 && c.ghost <= 0) {
      let o: Car | null = b0, minId = c.id;
      for (let k = 0; k < 8 && o && o !== c; k++) { minId = Math.min(minId, o.id); o = o.blocker; }
      if (o === c && minId === c.id) { c.ghost = 3; this.stats.grants++; }
    }
    return { gap, vl };
  }
  /** Zielgeschwindigkeit auf dem Weg (Tempolimit, Kurven, Abbiegen) */
  private vWant(c: Car, rem: number) {
    const p = c.man ? c.man.to : c.path;
    let v0 = (p.garage ? 4.5 : Math.min(p.vmax / 3.6, 19.5)) * c.drv * (c.bus ? 0.85 : 1) * (c.h.mass > 4000 ? 0.85 : 1);
    if (c.man) { const t = Math.abs(c.man.turn); v0 = Math.min(v0, t > 2.6 ? 3 : t > 0.6 ? 4 + 5.5 * (1 - t / Math.PI) : v0); return v0; }
    // Kurven auf dem Weg: Richtungsänderung auf den nächsten 18 m
    const a = this.net.sample(c.path, c.s, c.dir, 0, this.smp), h1 = Math.atan2(a.dx, a.dz), b = this.net.sample(c.path, c.s + c.dir * 18, c.dir, 0, this.smp), h2 = Math.atan2(b.dx, b.dz);
    const k = Math.abs(wrap(h2 - h1)) / 18; if (k > 0.002) v0 = Math.min(v0, Math.sqrt(2.4 / k));
    if (c.next) { const t = Math.abs(c.next.turn), vt = t > 2.6 ? 3 : t > 0.6 ? 4 + 5.5 * (1 - t / Math.PI) : 99; if (vt < 99) v0 = Math.min(v0, Math.sqrt(vt * vt + 2 * 2.0 * Math.max(0, rem))); }
    return Math.max(2.5, v0);
  }
  /** Spurwechsel: zum Abbiegen auf die passende Spur, zum Überholen nach links, danach wieder rechts (Rechtsfahrgebot) */
  private laneLogic(c: Car, dt: number, rem: number, gap: number, vl: number) {
    const n = this.net.laneCount(c.path, c.dir);
    if (c.lcT > 0) { c.lcT -= dt; if (c.lcT <= 0 && c.lcTo >= 0) { c.lane = c.lcTo; c.lcTo = -1; } return; }
    const target = this.net.laneOffset(c.path, c.dir, c.lane);
    if (Math.abs(c.off - target) > 0.15) return; // noch beim Wechseln
    if (c.blink && c.blink !== 2 && c.blinkT <= 0 && !(c.next && Math.abs(c.next.turn) > 0.6 && rem < 40)) c.blink = 0;
    if (n < 2 || c.bus) return;
    let want = c.lane;
    if (c.next && rem < 90 && rem > 12) want = c.next.lane;
    else if (gap < 30 && vl < c.speed * 0.8 && c.lane < n - 1 && rem > 60) want = c.lane + 1; // überholen links
    else if (c.lane > 0 && rem > 60) want = c.lane - 1; // zurück nach rechts
    if (want === c.lane) return;
    const to = c.lane + Math.sign(want - c.lane), off = this.net.laneOffset(c.path, c.dir, to);
    for (const o of this.cars) { if (o === c || o.path !== c.path || o.dir !== c.dir || Math.abs(o.off - off) > 1.6) continue; const d = (o.s - c.s) * c.dir; if (d > -12 && d < 18) return; }
    c.lcTo = to; c.lcT = 1.1; c.blink = to < c.lane ? 1 : -1;
  }
  private aiStep(c: Car, dt: number, people: Vector3[], player: Vector3) {
    if (c.blinkT > 0) c.blinkT -= dt; if (c.ghost > 0) c.ghost -= dt;
    // Parken (parking.ts): rangieren; Parker biegen an einer freien Bucht ein
    if (c.park) { if (this.parking.step(c, dt) === 'road') { c.wantPark = false; this.plan(c); } return; }
    if (c.wantPark && (c.path.nd || c.path.garage) && !c.man && c.stalled <= 0 && this.parking.tryStart(c)) { c.wantPark = false; return; }
    const rem = c.man ? 0 : this.remaining(c);
    // Planung und Wartepflicht
    if (!c.man && !c.next) this.plan(c);
    let stopAt = 1e9;
    if (!c.man && c.next) {
      if (rem < 50) { const was = c.go; c.go = this.mayGo(c, rem); if (!c.go && was) this.stats.yields++; if (!c.go && c.next.node.signal) this.stats.signalStops += dt; }
      if (c.go && rem < Math.max(3, c.speed * c.speed / 7)) c.committed = true;
      if (!c.go) stopAt = Math.min(stopAt, rem - 0.6);
      if (Math.abs(c.next.turn) > 0.6 && Math.abs(c.next.turn) < 2.6 && rem < 35) c.blink = c.blink === 2 ? 2 : (c.next.turn < 0 ? 1 : -1);
    }
    // Halte-Punkte auf der Strecke: Ampel ohne Kreuzung, Zebrastreifen mit Fußgänger
    if (!c.man) for (const m of c.path.marks) {
      const d = (m.s - c.s) * c.dir; if (d < 0 || d > 45) continue;
      if (m.kind === 'signal' && this.signals) { const st = this.signals.state(0); if (st === 'r' || (st === 'y' && d > c.speed * c.speed / 7 + 1.5)) { stopAt = Math.min(stopAt, d - c.path.hw - 1.5); this.stats.signalStops += dt; } }
      else if (m.kind === 'crossing') for (const p of people) if (Math.abs(p.y - c.pos.y) < 2 && Math.hypot(p.x - m.x, p.z - m.z) < c.path.hw + 2.2) { stopAt = Math.min(stopAt, d - 3.5); this.stats.crossings += dt; break; }
    }
    // Bus: an der nächsten Haltestelle halten
    if (c.bus && !c.man) this.busLogic(c, dt, (d: number) => { stopAt = Math.min(stopAt, d); });
    // Folgemodell (IDM)
    const L = this.leader(c, people, player, rem); let gap = L.gap, vl = L.vl;
    stopAt -= Math.max(0, c.halfLen - 2.3); // Haltepunkte sind für Autos (Halblänge 2,3 m) bemessen: lange Fahrzeuge halten mit der Front gleich
    if (stopAt < gap) { gap = Math.max(0.01, stopAt); vl = 0; }
    const v = Math.max(0, c.speed), v0 = c.stalled > 0 || (c.bus && c.bus.dwell > 0) ? 0.01 : this.vWant(c, rem), aM = c.h.mass > 4000 ? 1.0 : A_MAX * c.drv;
    const sStar = S0 + Math.max(0, v * T_HW + v * (v - vl) / (2 * Math.sqrt(aM * B_COMF)));
    let a = aM * (1 - (v / v0) ** 4 - (gap < 1e8 ? (sStar / Math.max(0.1, gap)) ** 2 : 0));
    a = Math.max(-8, Math.min(aM, a)); if (gap < 0.3) a = Math.min(a, -v / Math.max(dt, 0.05));
    c.stalled -= dt; c.acc = a;
    c.speed = Math.max(0, v + a * dt);
    c.braking = a < -0.8 || (c.speed < 0.2 && (gap < 8 || !c.go || c.stalled > 0));
    c.wait = c.speed < 0.3 ? c.wait + dt : 0;
    // Bewegen
    if (c.man) {
      const m = c.man; m.u += c.speed * dt;
      if (m.u >= m.L) { const over = m.u - m.L; this.endMan(c); c.s += c.dir * over; }
      else { const t = lutT(m, m.u), b = bez(m.P, t), d = bezD(m.P, t); c.pos.set(b[0], b[1], b[2]); c.yaw = Math.atan2(d[0], d[2]); c.steer = Math.max(-0.5, Math.min(0.5, -m.turn * 0.25)); return; }
    } else {
      this.laneLogic(c, dt, rem, L.gap, L.vl);
      c.s += c.dir * c.speed * dt;
      const r2 = this.remaining(c);
      if (r2 <= 0.05) { if (c.next && (c.go || c.committed)) { this.startMan(c); c.man!.u = Math.max(0, -r2); } else if (!c.next) { if (c.path.oneway) { c.lost = true; c.speed = 0; } /* Einbahn-Sackgasse (Kartenrand): neu einsetzen */ else { /* Sackgasse: wenden */ c.dir = c.dir === 1 ? -1 : 1; c.lane = 0; c.off = this.net.laneOffset(c.path, c.dir, 0); this.plan(c); } } else c.s -= c.dir * Math.min(-r2 + 0.05, 1); }
    }
    if (!c.man) {
      const target = this.net.laneOffset(c.path, c.dir, c.lcTo >= 0 && c.lcT <= 0.4 ? c.lcTo : c.lane);
      c.off += Math.max(-1.1 * dt, Math.min(1.1 * dt, target - c.off));
      const q = this.net.sample(c.path, c.s, c.dir, c.off, this.smp);
      const yawW = Math.atan2(q.dx, q.dz) + (target - c.off) * -0.08 * Math.sign(c.speed + 0.01);
      c.pos.set(q.x, q.y, q.z); const d = wrap(yawW - c.yaw); c.yaw += d * Math.min(1, dt * 6); c.steer = Math.max(-0.5, Math.min(0.5, -d * 2));
      c.pitch += (-Math.atan(this.net.slope(c.path, c.s, c.dir)) - c.pitch) * Math.min(1, dt * 5);
    }
  }
  /** Bus: Linienfortschritt, Halt an der Haltestelle (Türen auf, 8–14 s), Blinker beim Abfahren */
  private busLogic(c: Car, dt: number, stop: (d: number) => void) {
    const b = c.bus!, l = b.line;
    const pr = this.lineDist(l, c.pos.x, c.pos.z, b.u - 15, b.u + 50);
    if (pr.d < 25) { b.u = Math.max(b.u, pr.u); b.lost = 0; b.approach = 0; } else if (b.approach > 0) b.approach -= dt; else b.lost += dt;
    // nach einem Umweg (Linie führt durch einen Busbahnhof ohne Fahrweg): weiter vorn wieder einsteigen, in Fahrtrichtung
    b.scan -= dt;
    if (b.scan <= 0 && pr.d > 6) {
      b.scan = 1; const q = this.lineDist(l, c.pos.x, c.pos.z, b.u + 50, b.u + 800);
      if (q.d < 10) { const [tx, tz] = lineTangent(l, q.u), f = c.fwd; if (tx * f.x + tz * f.z > 0.6) { b.u = q.u; b.lost = 0; b.approach = 0; } }
    }
    // Linienende (Wendepunkt): nächste Linie, deren Anfang in der Nähe liegt – statt ziellos um den Busbahnhof zu kreisen
    // letzte Haltestelle noch anfahren, auch wenn dahinter kein Fahrweg mehr folgt (nur wenn sie selbst an einer Straße liegt)
    const anc = lineAnchors(l, this.nav), stAhead = l.stops[b.next], serve = !!stAhead && stAhead.u - b.u < 150 && anc.some(a => Math.abs(a.u - stAhead.u) < 40);
    if (b.dwell <= 0 && (b.u > l.len - 30 || (!anchorAfter(anc, b.u + 40) && !serve))) { this.nextLine(c); return; }
    if (b.dwell > 0) {
      b.dwell -= dt; b.doors = Math.min(1, b.doors + dt * 1.5); stop(0.01);
      if (b.dwell < 1.2) b.doors = Math.max(0, b.doors - dt * 3);
      if (b.dwell <= 0) { b.atStop = null; c.blink = -1; c.blinkT = 2.5; c.lcT = 0; }
      return;
    }
    b.doors = Math.max(0, b.doors - dt * 2);
    const st = l.stops[b.next]; if (!st) return;
    const d = st.u - b.u;
    if (d < -3) { b.next++; return; }
    if (d < 50) {
      // Halt in der rechten Spur auf Höhe der Haltestelle (Fahrzeugmitte = Halt)
      const dd = d; stop(dd + S0 + Math.max(0, c.halfLen - 2.3)); // Fahrzeugmitte hält auf Höhe der Haltestelle
      if (dd < 2.5 && c.speed < 0.4) { b.dwell = 8 + this.r() * 6; b.atStop = st.n; b.next++; this.stats.busStops++; c.blink = 1; c.blinkT = 2; }
    }
  }

  /** Bus am Linienende: auf eine Linie wechseln, die in der Nähe beginnt (gleiche Nummer bevorzugt, z. B. Gegenrichtung) */
  private nextLine(c: Car) {
    const b = c.bus!, l = b.line; let best: BusLine | null = null, bu = 0, bd = 700;
    for (const m of this.lines) {
      if (m === l) continue; const a = lineAnchors(m, this.nav); if (!a.length) continue;
      const d = Math.hypot(a[0].x - c.pos.x, a[0].z - c.pos.z) + (m.ref === l.ref ? 0 : 150); if (d < bd) { bd = d; best = m; bu = a[0].u; }
    }
    if (!best) { b.lost = Math.max(b.lost, 21); return; } // keine Anschlusslinie: außer Sicht neu einsetzen
    b.line = best; b.u = Math.max(0, bu - 1); b.next = best.stops.findIndex(s => s.u > b.u + 5); b.approach = 120; b.lost = 0; b.turns++; this.stats.busLineChanges++;
  }

  // ————————————————————————— Hauptschleife —————————————————————————
  update(dt: number, player: Vector3, playerCar: Car | null, playerSpeed: number, drive: DriveInput | null, people: Vector3[]) {
    this.time += dt;
    this.updateGlow(player);
    this.density(player);
    this.registry();
    // Verkehr
    for (const c of this.cars) {
      if (c.park && (c.kind === 'player' || Math.hypot(c.pos.x - c.park.spot.x, c.pos.z - c.park.spot.z) > (c.park.phase === 'parked' ? 1.5 : 25))) this.parking.release(c); // gestohlen / weggeschleudert
      if (c.kind === 'player' || c.dormant) continue;
      const dp = Vector3.Distance(c.pos, player);
      if (c.kind === 'parked') {
        if (c.park && !c.body) { // von der KI geparkt: steht, fährt nach einer Weile wieder aus
          const vis = dp < this.viewDist; if (c.root.isEnabled() !== vis) c.root.setEnabled(vis);
          if (c.stalled > 0) c.stalled -= dt; else if (dp < 450 && this.parking.waitDone(c, dt, density(this.hour))) this.parking.leave(c, this.all);
        } else if (c.body && dp < 200) this.restBody(c, dt);
        if (dp > 500) { c.kind = 'traffic'; this.respawn(c, player); }
        continue;
      }
      if (dp > 450 || c.lost || (c.wait > 60 && dp > this.viewDist) || (c.bus && (c.bus.lost > 20 || c.bus.u > c.bus.line.len - 25) && dp > this.viewDist)) { if (!this.respawn(c, player)) continue; }
      if (c.body) this.restBody(c, dt);
      else { this.aiStep(c, dt, people, player); engine(c.h, c.speed, Math.max(0, c.acc / 2), c.eng, dt); c.rpm = c.eng.rpm; c.gear = c.eng.gear; c.load = c.eng.load; }
      const vis = dp < this.viewDist; if (c.root.isEnabled() !== vis) c.root.setEnabled(vis);
      if (vis) { c.sync(dt); if (c.bus) this.doors(c); }
    }
    // Blëtz fährt
    if (playerCar && drive) {
      this.driveFree(playerCar, { ...drive, handbrake: drive.handbrake ?? this.controls.handbrake }, dt, 60); playerCar.sync(dt);
      for (const p of people) if (Math.abs(playerCar.speed) > 3 && touches(playerCar, p)) this.onHitPerson?.(p, Math.abs(playerCar.speed));
    }
    // Polizei jagt
    let near: Car | null = null, nd = 1e9; this.pnav.frame();
    for (const c of [...this.police]) {
      if (c.kind === 'player') { continue; }
      const d = c.wreck ? Vector3.Distance(c.pos, player) : this.policeDrive(c, dt, player, playerSpeed);
      if (c.body && c.body.upright < 0.3) c.wreck = true;
      // Wrack (umgekippt, explodiert): nach einer Weile und nicht direkt bei Blëtz durch einen neuen Wagen ersetzen (setWanted)
      if (c.wreck || c.stalled > 1e8) { c.deadT += dt; if (c.deadT > 8 && d > 60) { this.dropPolice(c); continue; } } else c.deadT = 0;
      // kommt lange nicht näher (verbaut, verirrt) oder viel zu weit weg: neu auf eine Straße 90–160 m vor Blëtz
      if (d < c.best - 5) { c.best = d; c.bestT = 0; } else c.bestT += dt;
      if (d > 600 || ((c.bestT > 25 || this.pnav.failCount(c.id) > 3) && d > 90 && c.stalled < 1e5 && !c.wreck)) {
        if (this.putOnRoad(c, player.x, player.z, 90, d > 600 ? 220 : 160, this.sameNet(player))) this.ensureBody(c);
        this.pnav.forget(c.id); c.best = 1e9; c.bestT = 0; this.stats.policeReplaced++;
      }
      c.sync(dt); if (d < nd && !c.wreck) { nd = d; near = c; }
    }
    // Blaulicht am nächsten Polizeiwagen
    this.sirenT += dt;
    if (near && nd < 150) { this.siren.position.copyFrom(near.pos).addInPlaceFromFloats(0, 2.6, 0); this.siren.intensity = 2.5; this.siren.diffuse = Math.floor(this.sirenT * 5) % 2 ? new Color3(0.1, 0.3, 1) : new Color3(1, 0.1, 0.1); }
    else this.siren.intensity = 0;
    this.lights.update(dt, this.all.map(c => ({ root: c.root, braking: c.braking, blink: c.blink, lamps: c.lamps, visible: !c.dormant && c.root.isEnabled() && Vector3.DistanceSquared(c.pos, player) < 140 * 140 })));
    this.debris.update(dt);
    return nd;
  }
  /** Physik-Auto ohne Fahrer (nach Stoß, abgestellt): ausrollen lassen, danach wieder einfädeln oder liegen bleiben */
  private restBody(c: Car, dt: number) {
    const b = c.body!;
    if (c.rest < 3 || b.v.lengthSquared() > 0.01) b.step(dt, { throttle: 0, steer: 0, handbrake: c.rest > 0.5 || c.kind === 'parked', assist: 0 }, this.env);
    this.fromBody(c, dt, 0); c.braking = false; if (!c.wreck && c.kind === 'traffic') c.blink = 2;
    for (const h of b.hits) if (h.speed > 7) this.debris.burst(h.point, h.normal, h.speed, c.pos.y);
    if (b.v.length() < 0.25 && b.w.length() < 0.25) c.rest += dt; else c.rest = 0;
    if (c.kind !== 'traffic' || c.rest < 2.5) return;
    if (b.upright < 0.75) { c.wreck = true; return; } // auf dem Dach / Seite: bleibt liegen
    const at = this.net.nearestDrive(c.pos.x, c.pos.y, c.pos.z, 3.5);
    if (at && !at.p.foot && c.stalled <= 0) {
      const f = c.fwd, dir: 1 | -1 = at.p.oneway || at.dx * f.x + at.dz * f.z >= 0 ? 1 : -1;
      c.path = at.p; c.s = at.s; c.dir = dir; c.body = null; c.speed = 0; c.blink = 0; c.lane = 0; c.off = this.net.laneOffset(at.p, dir, 0); c.wreck = false; this.plan(c);
    } else if (!at) c.wreck = true;
  }
  /** Bustüren: Türflügel (Knoten „tuer-<Tür><a|b>“, rechte Seite) erst 8 cm nach außen, dann 55 cm zur Seite schieben */
  private doorNodes = new Map<Car, Array<{ n: TransformNode; x: number; z: number; s: number }>>();
  private doors(c: Car) {
    let d = this.doorNodes.get(c);
    if (!d) { d = c.root.getChildTransformNodes(false).filter(n => n.name.startsWith('tuer-')).map(n => ({ n, x: n.position.x, z: n.position.z, s: n.name.endsWith('b') ? 1 : -1 })); this.doorNodes.set(c, d); }
    const k = c.bus!.doors, out = Math.min(1, k * 4), slide = Math.max(0, (k - 0.25) / 0.75);
    for (const t of d) { t.n.position.x = t.x - 0.08 * out; t.n.position.z = t.z + t.s * 0.55 * slide; }
  }
  /** Auto außer Sicht neu einsetzen */
  private respawn(c: Car, player: Vector3) {
    if (c.bus) return this.putOnLine(c, player.x, player.z, 150, 380);
    return this.putOnRoad(c, player.x, player.z, 150, 380);
  }
  /** Anzahl aktiver Autos nach Tageszeit: überzählige außer Sicht schlafen legen, fehlende außer Sicht einsetzen */
  private densT = 0;
  private density(player: Vector3) {
    this.densT -= 1; if (this.densT > 0) return; this.densT = 20;
    const civil = this.cars.filter(c => !c.bus && c.kind === 'traffic'), want = Math.max(3, Math.round(civil.length * density(this.hour)));
    let active = civil.filter(c => !c.dormant).length;
    for (const c of civil) {
      if (active > want && !c.dormant && !c.body && Vector3.Distance(c.pos, player) > this.viewDist) { c.dormant = true; c.root.setEnabled(false); active--; }
      else if (active < want && c.dormant) { if (this.putOnRoad(c, player.x, player.z, Math.min(150, this.viewDist * 0.8), 380)) { c.dormant = false; active++; } }
    }
  }
  /** Knoten-Verzeichnis: wer nähert sich, wer ist drin */
  private registry() {
    this.app.clear(); this.inside.clear();
    for (const c of this.cars) {
      if (c.dormant || c.body || c.kind !== 'traffic') continue;
      if (c.man) { const l = this.inside.get(c.man.node) ?? []; l.push(c); this.inside.set(c.man.node, l); continue; }
      if (!c.next) continue; const rem = this.remaining(c); if (rem > 50) continue;
      const l = this.app.get(c.next.node) ?? []; l.push({ c, end: c.next.from, dist: Math.max(0, rem), v: c.speed, turn: c.next.turn }); this.app.set(c.next.node, l);
    }
  }

  // ————————————————————————— Abfragen für andere Teams —————————————————————————
  /**
   * Für Fußgänger (src/npc): ist die Fahrbahn an (x, z) in den nächsten `secs` Sekunden frei?
   * true, wenn kein Auto in 4 m Umkreis ist und keins mit Kurs auf den Punkt in weniger als secs ankommt.
   */
  crossingClear(x: number, z: number, secs = 4): boolean {
    for (const c of this.all) {
      if (c.dormant) continue; const dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz); if (d < 4) return false; if (d > 80) continue;
      const f = c.fwd, ahead = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x);
      if (ahead > 0 && side < 4 && ahead / Math.max(c.speed, 0.5) < secs && c.speed > 0.5) return false;
    }
    return true;
  }
  /** Haltestellen aller Linien (Name, Lage, Linien) – z. B. für Karte/Missionen */
  busStops(): Array<{ name: string; x: number; z: number; lines: string[] }> {
    const m = new Map<string, { name: string; x: number; z: number; lines: string[] }>();
    for (const l of this.lines) for (const s of l.stops) { const k = s.n + Math.round(s.x / 30) + ',' + Math.round(s.z / 30); const e = m.get(k) ?? { name: s.n, x: s.x, z: s.z, lines: [] }; if (!e.lines.includes(l.ref)) e.lines.push(l.ref); m.set(k, e); }
    return [...m.values()];
  }

  /**
   * Langzeitlauf ohne Darstellung (Prüfung: keine Staus/Verklemmungen): seconds Spielsekunden in Schritten von step,
   * Spieler gedacht bei center. Ampeln laufen mit. Liefert Kennzahlen (längstes Warten eines Autos usw.).
   */
  simulate(seconds: number, center: Vector3, step = 0.1): SimStats {
    const waitMax = new Map<Car, number>(), wait = new Map<Car, number>(); let vs = 0, n = 0, laneErr = 0, laneN = 0;
    const s0 = { ...this.stats };
    for (let t = 0; t < seconds; t += step) {
      this.signals?.update(step); this.time += step; this.density(center); this.registry();
      for (const c of this.cars) {
        if (c.kind === 'parked' && c.park && !c.dormant) { if (c.stalled > 0) c.stalled -= step; else if (this.parking.waitDone(c, step, density(this.hour))) this.parking.leave(c, this.all); continue; }
        if (c.kind !== 'traffic' || c.dormant) continue;
        if (Vector3.Distance(c.pos, center) > 450 || c.lost) this.respawn(c, center);
        if (c.body) { this.restBody(c, step); continue; }
        this.aiStep(c, step, [], new Vector3(1e6, 0, 1e6));
        // nicht wegen Rot/Bus-Halt wartend: zählt als Warten
        const red = c.next && c.next.node.signal && c.next.from.group >= 0 && this.signals && this.signals.state(c.next.from.group) !== 'g';
        if (c.speed < 0.3 && !red && !(c.bus && c.bus.dwell > 0)) { const w = (wait.get(c) ?? 0) + step; wait.set(c, w); waitMax.set(c, Math.max(waitMax.get(c) ?? 0, w)); } else wait.set(c, 0);
        vs += c.speed; n++;
        // Rechtsverkehr: Versatz zur Wegmitte in Fahrtrichtung muss ≥ 0 sein (Zweirichtungsstraßen)
        if (!c.man && !c.park && !c.path.oneway && c.lcT <= 0) { laneN++; if (c.off < 0.2) laneErr++; }
      }
    }
    let jamRa = 0; for (const c of this.cars) if (c.kind === 'traffic' && !c.dormant && c.path.t === 'ra' && (wait.get(c) ?? 0) > 30) jamRa++;
    const ws = [...waitMax.values()];
    return { seconds, cars: this.cars.filter(c => !c.dormant).length, maxWait: ws.length ? Math.max(...ws) : 0, stuck: ws.filter(w => w > 90).length, meanSpeed: n ? vs / n : 0, jamRa,
      signalStops: this.stats.signalStops - s0.signalStops, busStops: this.stats.busStops - s0.busStops, laneErr: laneN ? laneErr / laneN : 0,
      stuckList: [...wait].filter(([, w]) => w > 90).map(([c, w]) => `${c.model}#${c.id} ${w.toFixed(0)}s ${c.path.t}${c.path.oneway ? '/1' : ''} @${c.pos.x.toFixed(0)},${c.pos.z.toFixed(0)} rem=${this.remaining(c).toFixed(1)} man=${!!c.man} next=${c.next ? c.next.node.id + (c.next.node.signal ? 'S' : '') + ' turn=' + c.next.turn.toFixed(1) : '-'} go=${c.go} blk=${c.blocker ? c.blocker.id : '-'} st=${c.stalled.toFixed(0)} body=${!!c.body}`) };
  }
}

// Bézier-Hilfen
function bez(P: number[][], t: number) { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [0, 1, 2].map(k => a * P[0][k] + b * P[1][k] + c * P[2][k] + d * P[3][k]); }
function bezD(P: number[][], t: number) { const u = 1 - t; return [0, 1, 2].map(k => 3 * u * u * (P[1][k] - P[0][k]) + 6 * u * t * (P[2][k] - P[1][k]) + 3 * t * t * (P[3][k] - P[2][k])); }
function lutT(m: Man, u: number) { const l = m.lut; for (let i = 1; i < l.length; i++) if (l[i] >= u) { const f = (u - l[i - 1]) / Math.max(1e-6, l[i] - l[i - 1]); return (i - 1 + f) / (l.length - 1); } return 1; }
function manDir(m: Man) { const d = bezD(m.P, lutT(m, m.u)), L = Math.hypot(d[0], d[2]) || 1; return new Vector3(d[0] / L, 0, d[2] / L); }

/**
 * Stellplätze auf offenen Parkplätzen (OSM amenity=parking), Belegung ~65 %, nächstgelegene zuerst:
 * – entlang der Fahrgassen (service=parking_aisle) beidseitig quer, Stellplatz 2,5 × 5 m;
 * – Parkplätze ohne Fahrgassen: Reihen quer zur längsten Kante (Fahrgasse 6 m).
 * Nie auf Straßen und nie in Gebäuden. freeOut (optional) erhält die leer gebliebenen Buchten.
 */
export function parkingSpots(w: WorldData, height: (x: number, z: number) => number, max: number, near: [number, number], freeOut?: ParkSpot[]): ParkSpot[] {
  const r = rng(9090), all: ParkSpot[] = [], lots = (w.osm.areas.parking || []).filter(f => f.length >= 6);
  const segs: number[] = [], aisles: number[] = [];
  for (const rd of w.roads) for (let i = 0; i + 5 < rd.p.length; i += 3) (rd.nd ? aisles : segs).push(rd.p[i], rd.p[i + 1], rd.p[i + 3], rd.p[i + 4], rd.hw);
  const dist = (l: number[], x: number, z: number, extra: number) => { for (let i = 0; i < l.length; i += 5) {
    const ax = l[i], az = l[i + 1], bx = l[i + 2], bz = l[i + 3], R = l[i + 4] + extra; if (x < Math.min(ax, bx) - R || x > Math.max(ax, bx) + R || z < Math.min(az, bz) - R || z > Math.max(az, bz) + R) continue;
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    if (Math.hypot(ax + dx * t - x, az + dz * t - z) < R) return true; } return false; };
  const blds = w.B.filter(b => b[3] && b[3].length >= 6).map(b => { const f = b[3]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]); } return { f, x0, x1, z0, z1 }; });
  const taken = new Map<string, number[][]>(), tk = (x: number, z: number) => Math.round(x / 4) + ',' + Math.round(z / 4);
  // belegt? je Auto zwei Kreise (r = 1,15 m) vorn/hinten – auch quer stehende Autos überlappen nicht
  const circ = (x: number, z: number, yaw: number) => [[x + Math.sin(yaw) * 1.15, z + Math.cos(yaw) * 1.15], [x - Math.sin(yaw) * 1.15, z - Math.cos(yaw) * 1.15]];
  const free = (x: number, z: number, yaw: number) => { const mine = circ(x, z, yaw);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const o of taken.get((Math.round(x / 4) + a) + ',' + (Math.round(z / 4) + b)) ?? [])
      for (const [px, pz] of circ(o[0], o[1], o[2])) for (const [qx, qz] of mine) if (Math.hypot(px - qx, pz - qz) < 2.25) return false;
    return true; };
  // Stellplatz prüfen: alle Ecken auf dem Parkplatz, nicht auf Straße/Fahrgasse, nicht im Haus
  const tryPut = (x: number, z: number, yaw: number) => {
    const fx = Math.sin(yaw), fz = Math.cos(yaw), corners = [[-1.1, -2.3], [1.1, -2.3], [1.1, 2.3], [-1.1, 2.3]].map(([p, q]) => [x + fz * p + fx * q, z - fx * p + fz * q]);
    if (!lots.some(f => corners.every(([cx, cz]) => pip(cx, cz, f)))) return;
    if (!free(x, z, yaw) || dist(segs, x, z, 2.4) || corners.some(([cx, cz]) => dist(aisles, cx, cz, 0.1)) || blds.some(b => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && pip(x, z, b.f))) return;
    const k = tk(x, z); (taken.get(k) ?? taken.set(k, []).get(k)!).push([x, z, yaw]);
    if (r() < 0.65) all.push([x, height(x, z) + 0.045, z, yaw + (r() - 0.5) * 0.06]); else freeOut?.push([x, height(x, z) + 0.045, z, yaw]);
  };
  // 1) entlang der Fahrgassen
  for (let i = 0; i < aisles.length; i += 5) {
    const ax = aisles[i], az = aisles[i + 1], bx = aisles[i + 2], bz = aisles[i + 3], hw = aisles[i + 4], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux;
    for (let t = 1.25; t < L; t += 2.5) for (const sd of [1, -1]) { const x = ax + ux * t + nx * sd * (hw + 2.6), z = az + uz * t + nz * sd * (hw + 2.6); tryPut(x, z, Math.atan2(nx * sd, nz * sd)); }
  }
  // 2) Parkplätze ohne Fahrgassen: Raster
  for (const f of lots) {
    const n = f.length / 2; let best = 0, ux = 1, uz = 0;
    for (let i = 0; i < n; i++) { const dx = f[(2 * i + 2) % f.length] - f[2 * i], dz = f[(2 * i + 3) % f.length] - f[2 * i + 1], L = Math.hypot(dx, dz); if (L > best) { best = L; ux = dx / L; uz = dz / L; } }
    const vx = -uz, vz = ux; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let i = 0; i < n; i++) { const a = f[2 * i] * ux + f[2 * i + 1] * uz, b = f[2 * i] * vx + f[2 * i + 1] * vz; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    if ((a1 - a0) * (b1 - b0) < 120) continue;
    for (let b = b0 + 2.6; b < b1 - 2.4; b += 16) for (const [db, face] of [[0, 1], [5, -1]] as const) for (let a = a0 + 1.5; a < a1 - 1.2; a += 2.5) {
      const bb = b + db; tryPut(ux * a + vx * bb, uz * a + vz * bb, Math.atan2(vx * face, vz * face));
    }
  }
  const sorted = all.map(s => [s, Math.hypot(s[0] - near[0], s[2] - near[1])] as const).sort((p, q) => p[1] - q[1]).map(p => p[0]);
  freeOut?.push(...sorted.slice(max)); // freie Buchten (für das Parken der KI-Autos)
  return sorted.slice(0, max);
}
