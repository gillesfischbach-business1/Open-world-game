import { Matrix, Quaternion, Vector3, type AbstractMesh } from '@babylonjs/core';
import type { Rays } from '../core/ray';
import type { Handling } from './handling';

/**
 * Starrkörper-Fahrzeug mit Strahltest-Rädern (Havok-Strahlen, nie pickWithRay):
 *  – je Rad Feder + Dämpfer (Strahl entlang der Fahrzeug-Hochachse), Stabilisator je Achse
 *  – Reifen: Schräglauf-Kurve (Pacejka-ähnlich) quer, Antrieb/Bremse längs, Reibungskreis je Rad nach Radlast
 *    → Gewichtsverlagerung beim Bremsen/Beschleunigen/Kurven ergibt sich von selbst, ebenso Untersteuern bei Tempo
 *  – Handbremse sperrt die Hinterräder (Drift), Fahrhilfe (Gierraten-Regelung) für Touch-Steuerung
 *  – Aufbau stößt an Wände/Boden (Strahlen vom Schwerpunkt zu den Ecken): Abprallen, Drehen, Überschlag möglich
 * Fester Zeitschritt (1/120 s, Teilschritte je Bild) – unabhängig von der Bildrate, auch ohne Darstellung rechenbar.
 */
/** Anteil, um den die Seitenkräfte zum Schwerpunkt hin angehoben werden (0 = Aufstandspunkt, 1 = Schwerpunkt) */
const ROLL_C = 0.55;
export interface CarControls { throttle: number; steer: number; handbrake: boolean; /** Fahrhilfe 0…1 (Touch: 1) */ assist: number; }
export interface PhysEnv { rays: Rays; wheelHit: (m: AbstractMesh) => boolean; bodyHit: (m: AbstractMesh) => boolean; }
export interface Contact { point: Vector3; normal: Vector3; speed: number; }

interface Wheel { lx: number; lz: number; front: boolean; driven: boolean; comp: number; prev: number; load: number; contact: boolean; slip: number; }
const H = 1 / 120, G = 9.81;
const tmp = { a: new Vector3(), b: new Vector3(), c: new Vector3(), d: new Vector3(), e: new Vector3(), f: new Vector3() };

export class CarBody {
  pos = new Vector3(); q = new Quaternion(); v = new Vector3(); w = new Vector3();
  wheels: Wheel[] = []; steer = 0; acc = 0; private accum = 0;
  /** lokale Trägheit (Hauptachsen x = quer, y = hoch, z = längs) */ private I: Vector3;
  private M = new Matrix(); private Mt = new Matrix();
  fwd = new Vector3(0, 0, 1); up = new Vector3(0, 1, 0); side = new Vector3(1, 0, 0);
  /** Federweg-Anzeige je Rad (m, + = eingefedert) für die Räder des Modells */ visual = [0, 0, 0, 0];
  /** zuletzt gemeldete Aufpralle (für Klang, Schaden, Beulen) */ hits: Contact[] = [];
  private k: number; private c: number; private L0: number; private x0: number; private mountY: number;
  constructor(public h: Handling) {
    const m = h.mass;
    this.I = new Vector3(m / 12 * (h.H * h.H + h.L * h.L), m / 12 * (h.W * h.W + h.L * h.L), m / 12 * (h.W * h.W + h.H * h.H)).scaleInPlace(0.85);
    this.x0 = h.travel * 0.45; this.L0 = h.travel; this.k = m * G / (4 * this.x0); this.c = 2 * h.damp * Math.sqrt(this.k * m / 4);
    // Aufhängungspunkt: in Ruhe Radmitte auf Höhe wheelR, Feder um x0 eingefedert
    this.mountY = h.wheelR + (this.L0 - this.x0) - h.cgH;
    for (const [lz, front] of [[h.zF, true], [h.zR, false]] as const) for (const sx of [-1, 1]) {
      const driven = h.drive === 'A' || (h.drive === 'F') === front;
      this.wheels.push({ lx: sx * h.track / 2, lz, front, driven, comp: this.x0, prev: this.x0, load: m * G / 4, contact: true, slip: 0 });
    }
    this.syncAxes();
  }
  /** Bodenpunkt unter dem Schwerpunkt (Bezugspunkt des Modells) */
  groundRef(out: Vector3) { return out.copyFrom(this.pos).subtractInPlace(this.up.scale(this.h.cgH)); }
  /** auf Bodenpunkt p mit Gierwinkel yaw setzen, Geschwindigkeit vorwärts speed */
  place(p: Vector3, yaw: number, speed: number) {
    Quaternion.FromEulerAnglesToRef(0, yaw, 0, this.q); this.syncAxes();
    this.pos.copyFrom(p).addInPlaceFromFloats(0, this.h.cgH, 0); this.v.copyFrom(this.fwd).scaleInPlace(speed); this.w.setAll(0);
    for (const wh of this.wheels) { wh.comp = wh.prev = this.x0; }
  }
  get yaw() { return Math.atan2(this.fwd.x, this.fwd.z); }
  get speed() { return Vector3.Dot(this.v, this.fwd); }
  get upright() { return this.up.y; }
  get onGround() { return this.wheels.some(w => w.contact); }
  private syncAxes() {
    this.q.toRotationMatrix(this.M); this.M.transposeToRef(this.Mt);
    Vector3.TransformNormalFromFloatsToRef(0, 0, 1, this.M, this.fwd); Vector3.TransformNormalFromFloatsToRef(0, 1, 0, this.M, this.up); Vector3.TransformNormalFromFloatsToRef(1, 0, 0, this.M, this.side);
  }
  /** Weltvektor t mit inverser Welt-Trägheit multiplizieren */
  private invI(t: Vector3, out: Vector3) {
    Vector3.TransformNormalToRef(t, this.Mt, out); out.set(out.x / this.I.x, out.y / this.I.y, out.z / this.I.z); Vector3.TransformNormalToRef(out, this.M, out); return out;
  }
  /** Stoß (N·s) am Weltpunkt at (z. B. Blitz, Explosion, Zusammenstoß) */
  applyImpulse(J: Vector3, at?: Vector3) {
    this.v.addInPlace(J.scale(1 / this.h.mass));
    if (at) { const r = at.subtract(this.pos), t = Vector3.Cross(r, J); this.w.addInPlace(this.invI(t, tmp.f)); }
  }
  /** Geschwindigkeit eines Weltpunkts */
  pointVel(p: Vector3, out: Vector3) { const r = p.subtract(this.pos); Vector3.CrossToRef(this.w, r, out); return out.addInPlace(this.v); }

  /** dt Sekunden simulieren (in festen Teilschritten) */
  step(dt: number, ctl: CarControls, env: PhysEnv) {
    this.hits.length = 0;
    this.accum = Math.min(this.accum + dt, 0.1);
    const p0 = this.pos.clone();
    while (this.accum >= H) { this.sub(ctl, env); this.accum -= H; }
    this.sweep(p0, env); this.contacts(env);
  }
  private sub(ctl: CarControls, env: PhysEnv) {
    const h = this.h, m = h.mass, F = tmp.a.setAll(0), T = tmp.b.setAll(0);
    this.syncAxes();
    const vF = Vector3.Dot(this.v, this.fwd), av = Math.abs(vF);
    // Lenkung: geschwindigkeitsabhängig begrenzt, weich nachgeführt
    const lim = h.steerMax / (1 + av * (0.045 + 0.03 * ctl.assist));
    this.steer += (ctl.steer * lim - this.steer) * Math.min(1, H * (6 + 4 * ctl.assist));
    // Fahrpedal → Antrieb / Bremse / Rückwärtsgang
    let drive = 0, brake = 0;
    if (ctl.throttle > 0.02) { if (vF < -0.8) brake = ctl.throttle; else drive = ctl.throttle * Math.min(h.maxForce, h.power / Math.max(av, 2)) * Math.max(0, 1 - (vF / h.vmax) ** 3); }
    else if (ctl.throttle < -0.02) { if (vF > 0.8) brake = -ctl.throttle; else drive = ctl.throttle * h.maxForce * 0.45 * Math.max(0, 1 + vF / 9); }
    const nDriven = this.wheels.filter(w => w.driven).length;
    const down = tmp.c.copyFrom(this.up).scaleInPlace(-1), mount = tmp.d, rel = tmp.e;
    const comp: number[] = [];
    for (const wh of this.wheels) {
      // Aufhängungspunkt in Weltkoordinaten
      Vector3.TransformCoordinatesFromFloatsToRef(wh.lx, this.mountY, wh.lz, this.M, mount); mount.addInPlace(this.pos);
      const len = this.L0 + h.wheelR, hit = env.rays.cast(mount, down, len + 0.05, env.wheelHit);
      wh.prev = wh.comp; wh.contact = !!hit && hit.distance <= len;
      wh.comp = wh.contact ? Math.min(this.L0 + 0.06, len - hit!.distance) : 0;
      comp.push(wh.comp);
    }
    for (let i = 0; i < 4; i++) {
      const wh = this.wheels[i]; if (!wh.contact) { wh.load = 0; continue; }
      Vector3.TransformCoordinatesFromFloatsToRef(wh.lx, this.mountY, wh.lz, this.M, mount); mount.addInPlace(this.pos);
      const cp = mount.add(down.scale(this.L0 - wh.comp + h.wheelR)); // Aufstandspunkt
      // Feder + Dämpfer + Stabilisator (Unterschied links/rechts derselben Achse) + Anschlag
      const other = comp[i ^ 1], dv = (wh.comp - wh.prev) / H;
      let Fs = this.k * h.stiff * wh.comp + this.c * h.stiff * dv + this.k * 0.6 * (wh.comp - other);
      if (wh.comp > this.L0 - 0.02) Fs += this.k * 12 * (wh.comp - this.L0 + 0.02);
      Fs = Math.max(0, Fs); wh.load = Fs;
      // Reifen: Richtung des Rads in der Bodenebene
      const ang = wh.front ? -this.steer : 0, ca = Math.cos(ang), sa = Math.sin(ang);
      const fw = this.fwd.scale(ca).addInPlace(this.side.scale(sa)), n = this.up;
      fw.subtractInPlace(n.scale(Vector3.Dot(fw, n))).normalize();
      const sw = Vector3.Cross(n, fw);
      rel.copyFrom(cp).subtractInPlace(this.pos); const vc = Vector3.Cross(this.w, rel).addInPlace(this.v);
      const vL = Vector3.Dot(vc, fw), vS = Vector3.Dot(vc, sw), mu = h.grip * Fs;
      const hb = ctl.handbrake && !wh.front;
      // längs: Antrieb, Bremse (60 % vorn), Rollwiderstand, Handbremse
      let Fx = wh.driven ? drive / nDriven : 0;
      const bShare = (wh.front ? 0.3 : 0.2) * h.brake * brake;
      if (bShare > 0) Fx += -Math.max(-bShare, Math.min(bShare, vL * m * 2));
      Fx += -vL * 6 - Math.sign(vL) * Math.min(Math.abs(vL) * 400, Fs * 0.012);
      if (hb) Fx = -Math.max(-mu * 0.85, Math.min(mu * 0.85, vL * m));
      // quer: Schräglaufwinkel → Seitenkraft (Spitze bei ~7°, danach leicht abfallend)
      const alpha = Math.atan2(vS, Math.max(Math.abs(vL), 1.2));
      let Fy = -mu * Math.sin(1.35 * Math.atan(11 * alpha)) * (hb ? 0.42 : 1);
      // Reibungskreis: Längskraft verbraucht Haftung quer (Durchdrehen → Heck kommt)
      const fl = Math.abs(Fx) / (mu || 1); if (fl > 1) { Fx /= fl; Fy = 0; } else Fy *= Math.sqrt(1 - fl * fl * 0.85);
      wh.slip = Math.min(1, Math.abs(alpha) * 4 + (hb ? Math.min(1, Math.abs(vL) / 6) : 0) + Math.max(0, fl - 0.95) * 3);
      // Seitenkraft greift am Rollzentrum an (halbe Höhe zwischen Aufstandspunkt und Schwerpunkt): Wanken ja, Kippen nur bei
      // Stoß, Rampe oder Bordstein – sonst überschlagen sich hohe Autos schon beim Handbremsen-Wenden
      const fy = sw.scaleInPlace(Fy), fxz = fw.scaleInPlace(Fx).addInPlace(this.up.scale(Fs));
      const relY = rel.subtract(this.up.scale(Vector3.Dot(rel, this.up) * ROLL_C));
      F.addInPlace(fxz).addInPlace(fy); T.addInPlace(Vector3.Cross(rel, fxz)).addInPlace(Vector3.Cross(relY, fy));
    }
    // Fahrhilfe: Gierrate an Lenkwunsch heranführen (aus bei Handbremse), mehr bei Touch
    const yr = Vector3.Dot(this.w, this.up), want = vF / h.wheelBase * Math.tan(-this.steer);
    if (!ctl.handbrake && this.onGround && av > 2) {
      const gain = (0.8 + 3.2 * ctl.assist) * this.I.y, err = yr - want;
      if (Math.abs(err) > 0.12) T.addInPlace(this.up.scale(-(err - Math.sign(err) * 0.12) * gain));
    }
    // Luftwiderstand, Schwerkraft
    F.addInPlace(this.v.scale(-0.42 * this.v.length() * (h.mass > 4000 ? 2.5 : 1)));
    F.y -= m * G;
    // integrieren (semi-implizit)
    this.v.addInPlace(F.scale(H / m));
    this.w.addInPlace(this.invI(T, tmp.f).scaleInPlace(H));
    if (!this.onGround) this.w.scaleInPlace(0.9995); else this.w.scaleInPlace(0.998);
    this.pos.addInPlace(this.v.scale(H));
    const wl = this.w.length(); if (wl > 1e-6) { const dq = Quaternion.RotationAxis(this.w.scale(1 / wl), wl * H); dq.multiplyToRef(this.q, this.q); this.q.normalize(); }
    this.acc = this.acc * 0.9 + (Vector3.Dot(F, this.fwd) / m) * 0.1;
    for (let i = 0; i < 4; i++) this.visual[i] = this.wheels[i].contact ? this.wheels[i].comp - this.x0 : -(this.L0 - this.x0);
  }
  /** schneller Schwerpunkt durch eine Wand? dann davor anhalten */
  private sweep(p0: Vector3, env: PhysEnv) {
    const d = this.pos.subtract(p0), L = d.length(); if (L < 0.05) return;
    d.scaleInPlace(1 / L); const hit = env.rays.cast(p0, d, L + 0.3, env.bodyHit);
    if (hit) { this.pos.copyFrom(p0).addInPlace(d.scale(Math.max(0, hit.distance - 0.3))); this.collide(hit.point, hit.normal, 0.25, 0.4); }
  }
  /** Aufbau-Ecken gegen Welt: Strahl vom Schwerpunkt zur Ecke; Eindringen → Stoß + Herausschieben */
  private contacts(env: PhysEnv) {
    this.syncAxes();
    const h = this.h, hl = h.L / 2 - 0.05, hw = h.W / 2 - 0.05, yLo = 0.25 - h.cgH, yHi = h.H - 0.12 - h.cgH, yMid = (yLo + yHi) / 2;
    const probes: number[][] = [[-hw, yLo, hl], [hw, yLo, hl], [-hw, yLo, -hl], [hw, yLo, -hl], [-hw, yHi, hl * 0.8], [hw, yHi, hl * 0.8], [-hw, yHi, -hl * 0.8], [hw, yHi, -hl * 0.8],
      [0, yMid, hl + 0.03], [0, yMid, -hl - 0.03], [-hw - 0.03, yMid, 0], [hw + 0.03, yMid, 0], [0, yHi + 0.08, 0]];
    const p = tmp.a;
    for (const [x, y, z] of probes) {
      Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, this.M, p); p.addInPlace(this.pos);
      const d = p.subtract(this.pos), L = d.length(); d.scaleInPlace(1 / L);
      const hit = env.rays.cast(this.pos, d, L, env.bodyHit); if (!hit) continue;
      const pen = L - hit.distance; let n = hit.normal; if (Vector3.Dot(n, d) > 0) n = n.scale(-1);
      this.pos.addInPlace(n.scale(pen * 0.9));
      // Unterboden streift den Boden (Auto steht noch auf den Rädern): kaum Reibung, sonst „stolpert“ es beim Rutschen und kippt
      this.collide(hit.point, n, 0.3, n.y > 0.7 && this.upright > 0.6 ? 0.08 : 0.5);
    }
  }
  /** Stoß gegen unbewegliche Fläche (Normale n zeigt zum Auto) */
  collide(point: Vector3, n: Vector3, e: number, mu: number) {
    const r = point.subtract(this.pos), vp = Vector3.Cross(this.w, r).addInPlace(this.v), vn = Vector3.Dot(vp, n);
    if (vn >= 0) return;
    const rn = Vector3.Cross(r, n), k = 1 / this.h.mass + Vector3.Dot(n, Vector3.Cross(this.invI(rn, tmp.f), r));
    const j = -(1 + e) * vn / k; this.applyImpulse(n.scale(j), point);
    // Reibung entlang der Fläche
    const vt = vp.subtract(n.scale(vn)), vtl = vt.length();
    if (vtl > 1e-3) { const t = vt.scale(-1 / vtl), rt = Vector3.Cross(r, t), kt = 1 / this.h.mass + Vector3.Dot(t, Vector3.Cross(this.invI(rt, tmp.f), r)); this.applyImpulse(t.scale(Math.min(vtl / kt, mu * j)), point); }
    if (-vn > 1.5) this.hits.push({ point: point.clone(), normal: n.clone(), speed: -vn });
  }
}
