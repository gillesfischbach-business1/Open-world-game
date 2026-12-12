import { Quaternion, Vector3, Axis, PointLight, Color3, Mesh, VertexBuffer, VertexData, PBRMaterial, StandardMaterial, DynamicTexture, Matrix, type Material, MeshBuilder, PhysicsAggregate, PhysicsShapeType, type AssetContainer, type Scene, type TransformNode, type AbstractMesh } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { Network, Path, Sample } from '../world/network';
import { rng, pip, type WorldData } from '../world/data';
import { Rays } from '../core/ray';
import { buildCarTemplates, paint, pickPaint, wheelRadius, CIVIL_MODELS, FIXED_PAINT } from './carmodels';

/** Stellplatz eines geparkten Autos: x, y (Boden), z, Blickrichtung */
export type ParkSpot = [number, number, number, number];

const CIVIL = CIVIL_MODELS;
const SCALE = 1.75;
export type Kind = 'traffic' | 'parked' | 'player' | 'police';

interface Wheel { n: TransformNode; base: Quaternion; front: boolean; }

/** Ein Fahrzeug: fährt im Verkehr, steht geparkt, wird von Blëtz gefahren oder ist Polizei. */
export class Car {
  wheelR = 0.3 * SCALE; kind: Kind = 'traffic'; pos = new Vector3(); yaw = 0; speed = 0; steer = 0; spin = 0; stalled = 0; vy = 0; stuck = 0; bounce = 0;
  path!: Path; s = 0; dir: 1 | -1 = 1;
  /** halbe Länge/Breite aus dem Modell (Lkw ≠ Kleinwagen): Abstand, Stoßerkennung */ halfLen = 2.3; halfW = 0.95;
  constructor(public model: string, public root: TransformNode, public meshes: AbstractMesh[], public wheels: Wheel[]) {}
  get fwd() { return new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  sync(dt: number) {
    this.root.position.copyFrom(this.pos); this.root.rotationQuaternion = Quaternion.FromEulerAngles(0, this.yaw, 0);
    this.spin += this.speed * dt / this.wheelR;
    for (const w of this.wheels) w.n.rotationQuaternion = Quaternion.RotationAxis(Axis.Y, w.front ? this.steer : 0).multiply(w.base).multiply(Quaternion.RotationAxis(Axis.X, this.spin));
  }
}

/** Punkt (Person) innerhalb des Fahrzeug-Rechtecks + 30 cm? */
const touches = (c: Car, p: Vector3) => { const dx = p.x - c.pos.x, dz = p.z - c.pos.z, f = c.fwd; return Math.abs(dx * f.x + dz * f.z) < c.halfLen + 0.3 && Math.abs(dx * f.z - dz * f.x) < c.halfW + 0.3; };

export interface DriveInput { throttle: number; steer: number; }

/**
 * Verkehr: Autos folgen dem Straßennetz (rechte Spur), bremsen vor Hindernissen.
 * Blëtz kann jedes Auto nehmen (E) und frei fahren; Polizei verfolgt ihn, wenn er gesucht wird.
 */
export class Traffic {
  cars: Car[] = []; police: Car[] = [];
  /** alle Fahrzeuge (für Reaktionen der Passanten) */ get all(): Car[] { return this.police.length ? this.cars.concat(this.police) : this.cars; } private tpl = new Map<string, AssetContainer>(); private r = rng(4242);
  private smp: Sample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 }; private siren: PointLight; private rays: Rays; private sirenT = 0;
  /** vom Leistungs-Manager gesteuert */ viewDist = 320;
  onHitPerson?: (pos: Vector3, speed: number) => void; onCrash?: (speed: number, other: Car | null) => void;
  constructor(private scene: Scene, private net: Network, private count: number,
    private ground: (m: AbstractMesh) => boolean, private solid: (m: AbstractMesh) => boolean) {
    this.rays = new Rays(scene);
    this.siren = new PointLight('blaulicht', new Vector3(), scene); this.siren.intensity = 0; this.siren.range = 30;
  }
  /** Fahrzeuge aus Code (vehicles/carmodels.ts) – keine Dateien mehr zu laden */
  async load(onProgress?: (f: number) => void) {
    this.tpl = buildCarTemplates(this.scene, SCALE); onProgress?.(1);
  }
  private make(model: string): Car {
    const inst = this.tpl.get(model)!.instantiateModelsToScene(n => n, false);
    const root = inst.rootNodes[0] as TransformNode; root.scaling.setAll(SCALE);
    const wheels: Wheel[] = root.getChildTransformNodes(false).filter(n => n.name.startsWith('wheel')).map(n => ({ n, base: n.rotationQuaternion?.clone() ?? Quaternion.Identity(), front: n.name.includes('front') }));
    const meshes = root.getChildMeshes(false); for (const m of meshes) { m.isPickable = true; m.receiveShadows = true; }
    // Räder, die selbst Meshes sind
    for (const m of meshes) if (m.name.startsWith('wheel') && !wheels.some(w => w.n === m)) wheels.push({ n: m, base: m.rotationQuaternion?.clone() ?? Quaternion.Identity(), front: m.name.includes('front') });
    // Lackfarbe je Auto (Polizei, Taxi, Rettungs- und Müllwagen behalten ihre Farbe)
    if (!FIXED_PAINT.has(model)) { const pm = paint(this.scene, pickPaint(this.r)); for (const m of meshes) if (m.name === 'lack') m.material = pm; }
    const c = new Car(model, root, meshes, wheels); c.wheelR = wheelRadius(model); for (const m of meshes) m.metadata = { car: c };
    const bb = root.getHierarchyBoundingVectors(true); c.halfLen = Math.max(1.5, (bb.max.z - bb.min.z) / 2); c.halfW = Math.max(0.7, (bb.max.x - bb.min.x) / 2);
    return c;
  }
  /**
   * Geparkte Autos auf den OSM-Parkplätzen: fest stehend, je 96-m-Feld und Material zu einem Mesh verschmolzen
   * (Lackfarbe als Eckpunktfarbe) – viele Autos für wenige Zeichenaufrufe. Ein Kasten je Auto als Hindernis.
   */
  parkStatic(spots: ParkSpot[]) {
    const scene = this.scene, groups = new Map<string, { mat: Material; pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] }>(), boxes: Mesh[] = [], roots: TransformNode[] = [];
    const lack = new PBRMaterial('parklack', scene); lack.albedoColor = Color3.White(); lack.metallic = 0.55; lack.roughness = 0.32; lack.clearCoat.isEnabled = true; lack.clearCoat.roughness = 0.04; lack.backFaceCulling = false; lack.twoSidedLighting = true;
    const BIG = new Set(['truck', 'garbage-truck', 'ambulance', 'police', 'taxi']);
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
  private lane(c: Car) { return c.path.oneway ? 0 : c.path.hw * 0.48; }
  private putOnRoad(c: Car, px: number, pz: number, r0: number, r1: number) {
    const at = this.net.pick(px, pz, r0, r1, this.r, q => q.drive); if (!at) return false;
    c.path = at[0]; c.s = at[1]; c.dir = c.path.oneway || this.r() < 0.5 ? 1 : -1; c.speed = 6; c.stalled = 0;
    const q = this.net.sample(c.path, c.s, c.dir, this.lane(c), this.smp); c.pos.set(q.x, q.y, q.z); c.yaw = Math.atan2(q.dx, q.dz); return true;
  }
  spawn(x: number, z: number) {
    for (let i = 0; i < this.count; i++) { const c = this.make(this.pickModel()); if (!this.putOnRoad(c, x, z, 12, 260)) { c.root.dispose(); continue; } c.sync(0); this.cars.push(c); }
  }
  nearest(pos: Vector3, max: number): Car | null {
    let best: Car | null = null, bd = max;
    for (const c of [...this.cars, ...this.police]) { if (c.kind === 'player') continue; const d = Vector3.Distance(c.pos, pos); if (d < bd) { bd = d; best = c; } }
    return best;
  }

  /** Polizei-Wagen ins Spiel bringen / entfernen, passend zur Fahndungsstufe */
  setWanted(stars: number, player: Vector3) {
    const want = stars <= 0 ? 0 : Math.min(4, Math.ceil(stars * 0.8));
    while (this.police.length < want) {
      const c = this.make('police'); c.kind = 'police';
      if (!this.putOnRoad(c, player.x, player.z, 90, 220)) { c.root.dispose(); break; }
      this.police.push(c);
    }
    while (this.police.length > want) { const c = this.police.pop()!; if (c.kind === 'player') { this.police.push(c); break; } c.root.dispose(); }
  }

  /** freies Fahren (Blëtz oder Polizei): einfache, gut steuerbare Auto-Physik */
  driveFree(c: Car, inp: DriveInput, dt: number, maxV: number) {
    if (c.stalled > 0) { c.stalled -= dt; inp = { throttle: 0, steer: inp.steer }; }
    const v = c.speed;
    if (inp.throttle > 0.05) c.speed += (v < 0 ? 16 : 9 * (1 - Math.max(0, v) / maxV)) * inp.throttle * dt;
    else if (inp.throttle < -0.05) c.speed += (v > 0.5 ? -16 : -6 * (1 + Math.min(0, v) / 7)) * -inp.throttle * dt;
    else c.speed -= Math.sign(v) * Math.min(Math.abs(v), 3 * dt);
    c.speed *= 1 - 0.08 * dt;
    const maxSteer = 0.55 / (1 + Math.abs(c.speed) * 0.06);
    c.steer += (inp.steer * maxSteer - c.steer) * Math.min(1, dt * 7);
    c.yaw -= c.speed / 2.7 * Math.tan(c.steer) * dt;
    const f = c.fwd, step = c.speed * dt;
    // Gebäude vor/hinter dem Auto?
    const hit = this.rays.cast(c.pos.add(new Vector3(0, 0.8, 0)), f.scale(Math.sign(c.speed) || 1), Math.abs(step) + c.halfLen, this.solid);
    if (hit) { this.onCrash?.(Math.abs(c.speed), null); c.speed = -c.speed * 0.25; c.bounce = 0.3; }
    else c.pos.addInPlace(f.scale(step));
    // andere Autos: je Fahrzeug zwei Kreise (vorn/hinten) statt eines festen Abstands
    const circles = (x: Car) => { const k = Math.max(0, x.halfLen - x.halfW), g = x.fwd; return [x.pos.add(g.scale(k)), x.pos.subtract(g.scale(k))]; };
    const mine = circles(c);
    for (const o of [...this.cars, ...this.police]) {
      if (o === c || Vector3.DistanceSquared(o.pos, c.pos) > (c.halfLen + o.halfLen + 1) ** 2) continue;
      let worst = 0, pa = c.pos, pb = o.pos; const R = c.halfW + o.halfW;
      for (const a of mine) for (const b of circles(o)) { const d = Math.hypot(a.x - b.x, a.z - b.z), pen = R - d; if (pen > worst) { worst = pen; pa = a; pb = b; } }
      if (worst <= 0) continue;
      const push = pa.subtract(pb); push.y = 0; if (push.lengthSquared() < 1e-6) push.set(f.z, 0, -f.x); push.normalize().scaleInPlace(worst); c.pos.addInPlace(push.scale(0.7)); o.pos.subtractInPlace(push.scale(0.3));
      if (Math.abs(c.speed) > 3) { this.onCrash?.(Math.abs(c.speed), o); o.stalled = 3; }
      c.speed *= -0.3;
    }
    this.toGround(c, dt);
  }
  private toGround(c: Car, dt: number) {
    const hit = this.rays.cast(c.pos.add(new Vector3(0, 5, 0)), new Vector3(0, -1, 0), 14, this.ground);
    if (hit) {
      const gy = hit.point.y;
      if (c.pos.y > gy + 0.3) { c.vy -= 18 * dt; c.pos.y = Math.max(gy, c.pos.y + c.vy * dt); } else { c.vy = 0; c.pos.y += (gy - c.pos.y) * Math.min(1, dt * 15); }
    }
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
      if (n >= 64 || !c.root.isEnabled() || Vector3.DistanceSquared(c.pos, player) > 150 * 150) continue;
      const f = c.fwd; Matrix.ComposeToRef(Vector3.One(), Quaternion.FromEulerAngles(0, c.yaw, 0), new Vector3(c.pos.x + f.x * (c.halfLen + 3.1), c.pos.y + 0.08, c.pos.z + f.z * (c.halfLen + 3.1)), M);
      M.copyToArray(this.glowBuf, 16 * n++);
    }
    this.glow.thinInstanceBufferUpdated('matrix'); this.glow.thinInstanceCount = n; this.glow.isVisible = n > 0;
    (this.glow.material as StandardMaterial).alpha = 0.3 * Math.min(1, (this.darkness - 0.2) / 0.4);
  }

  update(dt: number, player: Vector3, playerCar: Car | null, playerSpeed: number, drive: DriveInput | null, people: Vector3[]) {
    this.updateGlow(player);
    // Verkehr
    for (const c of this.cars) {
      if (c.kind === 'player') continue;
      const dp = Vector3.Distance(c.pos, player);
      if (c.kind === 'parked') { if (dp > 500) { c.kind = 'traffic'; this.putOnRoad(c, player.x, player.z, 150, 380); } continue; }
      if (dp > 450 && !this.putOnRoad(c, player.x, player.z, 150, 380)) continue;
      const f = c.fwd; let free = 99;
      // free = Lücke zwischen Stoßstange und Hindernis (Fahrzeuglängen aus dem Modell)
      const check = (p: Vector3, lat: number, half: number) => { const d = p.subtract(c.pos); const ahead = d.x * f.x + d.z * f.z; if (ahead < 0.5 || ahead > 16 + c.halfLen + half) return; const side = Math.abs(d.x * f.z - d.z * f.x); if (side < lat) free = Math.min(free, ahead - c.halfLen - half); };
      for (const o of this.cars) if (o !== c) check(o.pos, c.halfW + o.halfW - 0.3, o.halfLen);
      for (const o of this.police) check(o.pos, c.halfW + o.halfW - 0.3, o.halfLen);
      check(player, 1.8, 0.4); for (const p of people) check(p, 1.2, 0.3);
      const vmax = Math.max(8, Math.min(15, c.path.vmax / 3.6 * 0.75));
      const target = c.stalled > 0 ? 0 : free < 1.2 ? 0 : free < 7.7 ? vmax * (free - 1.2) / 6.5 : vmax;
      c.stalled -= dt;
      c.speed += Math.max(-10 * dt, Math.min(3.5 * dt, target - c.speed));
      c.s += c.dir * c.speed * dt;
      if (c.s < 0 || c.s > c.path.len) { const [q, dir, s] = this.net.next(c.path, c.dir, this.r(), q => q.drive, true); c.path = q; c.dir = dir; c.s = s; }
      const q = this.net.sample(c.path, c.s, c.dir, this.lane(c), this.smp);
      c.pos.set(q.x, q.y, q.z);
      let d = Math.atan2(q.dx, q.dz) - c.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      c.steer = Math.max(-0.5, Math.min(0.5, d * 2)); c.yaw += d * Math.min(1, dt * 5);
      const vis = dp < this.viewDist; if (c.root.isEnabled() !== vis) c.root.setEnabled(vis);
      if (vis) c.sync(dt);
    }
    // Blëtz fährt
    if (playerCar && drive) { this.driveFree(playerCar, drive, dt, 30); playerCar.sync(dt); for (const p of people) if (Math.abs(playerCar.speed) > 3 && touches(playerCar, p)) this.onHitPerson?.(p, Math.abs(playerCar.speed)); }
    // Polizei jagt
    let near: Car | null = null, nd = 1e9;
    for (const c of this.police) {
      if (c.kind === 'player') { continue; }
      const to = player.subtract(c.pos), d = to.length();
      let want = Math.atan2(to.x, to.z) - c.yaw; while (want > Math.PI) want -= 2 * Math.PI; while (want < -Math.PI) want += 2 * Math.PI;
      if (c.stuck > 0) { c.stuck -= dt; this.driveFree(c, { throttle: -1, steer: Math.sign(want) }, dt, 8); }
      else {
        const slow = d < 9 ? Math.max(0, (d - 5) / 4) : 1;
        this.driveFree(c, { throttle: slow > 0.1 ? slow : -0.6 * Math.sign(c.speed), steer: Math.max(-1, Math.min(1, -want * 2.2)) * (c.speed < 0 ? -1 : 1) }, dt, 24 + playerSpeed * 0.15);
        if (Math.abs(c.speed) < 1 && d > 10) { c.bounce += dt; if (c.bounce > 1.5) { c.stuck = 1.2; c.bounce = 0; } }
      }
      if (d > 600) this.putOnRoad(c, player.x, player.z, 90, 220);
      c.sync(dt); if (d < nd) { nd = d; near = c; }
    }
    // Blaulicht am nächsten Polizeiwagen
    this.sirenT += dt;
    if (near && nd < 150) { this.siren.position.copyFrom(near.pos).addInPlaceFromFloats(0, 2.6, 0); this.siren.intensity = 2.5; this.siren.diffuse = Math.floor(this.sirenT * 5) % 2 ? new Color3(0.1, 0.3, 1) : new Color3(1, 0.1, 0.1); }
    else this.siren.intensity = 0;
    return nd;
  }
}

/**
 * Stellplätze auf offenen Parkplätzen (OSM amenity=parking), Belegung ~65 %, nächstgelegene zuerst:
 * – entlang der Fahrgassen (service=parking_aisle) beidseitig quer, Stellplatz 2,5 × 5 m;
 * – Parkplätze ohne Fahrgassen: Reihen quer zur längsten Kante (Fahrgasse 6 m).
 * Nie auf Straßen und nie in Gebäuden.
 */
export function parkingSpots(w: WorldData, height: (x: number, z: number) => number, max: number, near: [number, number]): ParkSpot[] {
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
    if (r() < 0.65) all.push([x, height(x, z) + 0.045, z, yaw + (r() - 0.5) * 0.06]);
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
  return all.map(s => [s, Math.hypot(s[0] - near[0], s[2] - near[1])] as const).sort((p, q) => p[1] - q[1]).slice(0, max).map(p => p[0]);
}
