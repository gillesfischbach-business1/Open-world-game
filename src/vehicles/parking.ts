import type { Network, Path, Sample } from '../world/network';
import type { RoadNav } from './roadnav';
import type { Car, ParkSpot } from './traffic';

/** freier Stellplatz an einer Parkplatz-Gasse oder Parkhaus-Fahrbahn */
export interface Spot { x: number; y: number; z: number; yaw: number; p: Path; s: number; car: Car | null; }
/** Ein- oder Ausparken (Bézier-Bogen) bzw. abgestellt; t = Tempo beim Rangieren bzw. restliche Parkdauer */
export interface ParkState { spot: Spot; phase: 'in' | 'out' | 'parked'; P: number[][]; lut: number[]; L: number; u: number; t: number; back: boolean; dir: 1 | -1; s: number; }

/**
 * Parken der KI-Autos: einige Verkehrsautos („Parker“) biegen in Parkplatz-Gassen und Parkhäuser ein, fahren in eine
 * freie Bucht (Bogen, Schritttempo), stellen Motor und Licht ab (kind = 'parked') und fahren nach einer Weile rückwärts
 * wieder aus. Freie Buchten: die beim Start leer gebliebenen Stellplätze (traffic.parkingSpots, Parkhaus-Stellplätze).
 * Tageszeit: tagsüber wird häufiger ausgeparkt, abends/nachts öfter eingeparkt. Kein Rechenaufwand pro Bild außer
 * für die (wenigen) Autos auf Parkplatz-Gassen.
 */
export class Parking {
  spots: Spot[] = []; private byPath = new Map<Path, Spot[]>();
  /** Zähler (Tests): eingeparkt, ausgeparkt */ stats = { ins: 0, outs: 0 };
  /** Anteil der Autos, die einen Parkplatz suchen (Basis; abends mehr) */ chance = 0.2;
  /** Prüfung: abgestellte Autos fahren sofort nach Ablauf aus (ohne Tageszeit-Würfeln) */ force = false;
  /** Parkdauer in Spielsekunden [min, max] */ stay: [number, number] = [45, 150];
  private smp: Sample = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
  constructor(private net: Network, private nav: RoadNav, private rnd: () => number) {}

  /** freie Stellplätze übernehmen: Kandidaten ohne die schon belegten (statisch geparkte Autos) */
  init(cands: ParkSpot[], occupied: ParkSpot[]) {
    const occ = new Set<string>(), k = (x: number, z: number) => Math.round(x / 1.5) + ',' + Math.round(z / 1.5);
    for (const [x, , z] of occupied) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) occ.add((Math.round(x / 1.5) + a) + ',' + (Math.round(z / 1.5) + b));
    for (const [x, y, z, yaw] of cands) {
      if (occ.has(k(x, z))) continue;
      const q = this.nav.nearest(x, y, z, 9, p => (p.nd || !!p.garage) && p.drive && !p.foot && this.nav.connected(p)); if (!q) continue;
      const a = this.net.sample(q.p, q.s, 1, 0, this.smp), lat = Math.hypot(a.x - x, a.z - z);
      if (lat < q.p.hw + 1.4 || lat > q.p.hw + 6 || Math.abs(a.y - y) > 1.2 || q.s < 4 || q.s > q.p.len - 4) continue;
      const sp: Spot = { x, y, z, yaw, p: q.p, s: q.s, car: null }; this.spots.push(sp);
      let l = this.byPath.get(q.p); if (!l) this.byPath.set(q.p, l = []); l.push(sp);
    }
  }
  /** Parker gibt die Suche auf (je Kreuzung 8 %) */
  giveUp() { return this.rnd() < 0.08; }
  /** freie Buchten an Weg p */
  freeOn(p: Path) { const l = this.byPath.get(p); if (!l) return 0; let n = 0; for (const s of l) if (!s.car) n++; return n; }
  /** soll dieses Auto parken? (beim Einsetzen gewürfelt; dens = Verkehrsdichte 0…1) */
  roll(dens: number) { return this.rnd() < this.chance * (1.4 - dens * 0.7); }

  /** freie Bucht 5–14 m voraus am aktuellen Weg des Autos suchen; true = Einparken beginnt */
  tryStart(c: Car): boolean {
    const l = this.byPath.get(c.path); if (!l || c.man) return false;
    for (const sp of l) {
      const ahead = (sp.s - c.s) * c.dir; if (sp.car || ahead < 5 || ahead > 14) continue;
      sp.car = c; this.begin(c, sp); return true;
    }
    return false;
  }
  private begin(c: Car, sp: Spot) {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), a = this.net.sample(sp.p, sp.s, 1, 0, this.smp);
    let hx = sp.x - a.x, hz = sp.z - a.z; const lat = Math.hypot(hx, hz) || 1; hx /= lat; hz /= lat; // vorwärts in die Bucht
    const P0 = [c.pos.x, c.pos.y, c.pos.z], P3 = [sp.x, sp.y, sp.z], D = Math.hypot(P3[0] - P0[0], P3[2] - P0[2]);
    const P = [P0, [P0[0] + fx * D * 0.55, P0[1], P0[2] + fz * D * 0.55], [P3[0] - hx * lat * 0.75, P3[1], P3[2] - hz * lat * 0.75], P3];
    c.park = { spot: sp, phase: 'in', ...curve(P), u: 0, t: Math.max(0.5, c.speed), back: false, dir: c.dir, s: c.s };
    c.blink = sideOf(fx, fz, hx, hz); c.blinkT = 3; c.next = null;
  }
  /** Ausparken beginnen (rückwärts aus der Bucht auf die Gasse); false = Gasse gerade nicht frei */
  leave(c: Car, others: Car[]): boolean {
    const st = c.park; if (!st) return false; const sp = st.spot, p = sp.p;
    const dir: 1 | -1 = p.oneway || this.rnd() < 0.5 ? 1 : -1, s = Math.max(1, Math.min(p.len - 1, sp.s - dir * 6.5));
    for (const o of others) if (o !== c && !o.dormant && o.kind !== 'parked' && Math.hypot(o.pos.x - sp.x, o.pos.z - sp.z) < 14) return false;
    const off = this.net.laneOffset(p, dir, 0), q = this.net.sample(p, s, dir, off, this.smp), a = this.net.sample(p, sp.s, 1, 0, { x: 0, y: 0, z: 0, dx: 0, dz: 0 });
    let hx = sp.x - a.x, hz = sp.z - a.z; const lat = Math.hypot(hx, hz) || 1; hx /= lat; hz /= lat;
    const P0 = [c.pos.x, c.pos.y, c.pos.z], P3 = [q.x, q.y, q.z];
    // rückwärts: Bewegung erst aus der Bucht heraus (−h), am Ende entgegen der späteren Fahrtrichtung
    const P = [P0, [P0[0] - hx * lat * 0.7, P0[1], P0[2] - hz * lat * 0.7], [P3[0] + q.dx * 3.5, P3[1], P3[2] + q.dz * 3.5], P3];
    c.park = { spot: sp, phase: 'out', ...curve(P), u: 0, t: 0.2, back: true, dir, s };
    sp.car = c; c.kind = 'traffic'; c.blink = sideOf(q.dx, q.dz, -hx, -hz); c.blinkT = 3; return true;
  }
  /**
   * Ein-/Ausparken einen Schritt weiter. Liefert 'parked' (steht jetzt), 'road' (zurück auf der Gasse) oder null (unterwegs).
   */
  step(c: Car, dt: number): 'parked' | 'road' | null {
    const st = c.park!; if (st.phase === 'parked') return null;
    const rest = st.L - st.u, vt = Math.min(st.back ? 1.8 : 2.6, Math.sqrt(2 * 1.2 * rest) + 0.25);
    st.t = Math.max(0.2, st.t + Math.max(-3, Math.min(1.2, (vt - st.t) * 2)) * dt); st.u += st.t * dt; c.speed = st.back ? -st.t : st.t; // st.t = Tempo beim Rangieren
    const t = lutT(st.lut, Math.min(st.u, st.L)), b = bez(st.P, t), d = bezD(st.P, t);
    c.pos.set(b[0], b[1], b[2]);
    const yw = Math.atan2(d[0], d[2]) + (st.back ? Math.PI : 0); c.steer = Math.max(-0.5, Math.min(0.5, wrapA(yw - c.yaw) * 4)); c.yaw = yw;
    c.braking = rest < 1.5; c.pitch = 0; c.roll = 0;
    if (st.u < st.L) return null;
    if (st.phase === 'in') {
      // abgestellt: in Buchtrichtung ausrichten (gemalte Linien), Motor/Licht aus
      const sy = st.spot.yaw, alt = sy + Math.PI; c.yaw = Math.abs(wrapA(sy - c.yaw)) < Math.abs(wrapA(alt - c.yaw)) ? sy : alt;
      st.phase = 'parked'; st.t = this.stay[0] + this.rnd() * (this.stay[1] - this.stay[0]);
      c.kind = 'parked'; c.speed = 0; c.braking = false; c.blink = 0; c.blinkT = 0; c.off = 99; c.rpm = 0; c.gear = 0; c.load = 0; c.eng.rpm = 0;
      this.stats.ins++; return 'parked';
    }
    st.spot.car = null; c.park = null; c.path = st.spot.p; c.dir = st.dir; c.s = st.s; c.lane = 0; c.off = this.net.laneOffset(c.path, c.dir, 0); c.speed = 0;
    this.stats.outs++; return 'road';
  }
  /** abgestelltes Auto: Uhr läuft; true = will jetzt ausparken (dens = Verkehrsdichte) */
  waitDone(c: Car, dt: number, dens: number) {
    const st = c.park!; st.t -= dt; if (st.t > 0) return false;
    if (!this.force && this.rnd() > 0.35 + dens * 0.65) { st.t = 10 + this.rnd() * 30; return false; } // nachts bleiben viele stehen
    return true;
  }
  /** Bucht freigeben (Auto weggesetzt, gestohlen, weggeschleudert) */
  release(c: Car) { if (c.park) { if (c.park.spot.car === c) c.park.spot.car = null; c.park = null; if (c.off === 99) c.off = 0; } }
}

function curve(P: number[][]) {
  const lut = [0]; let prev = P[0];
  for (let i = 1; i <= 12; i++) { const b = bez(P, i / 12); lut.push(lut[i - 1] + Math.hypot(b[0] - prev[0], b[2] - prev[2])); prev = b; }
  return { P, lut, L: Math.max(0.5, lut[12]) };
}
/** Blinker zur Seite der Bucht: 1 rechts, −1 links (in Fahrtrichtung fx/fz) */
function sideOf(fx: number, fz: number, hx: number, hz: number) { return fx * hz - fz * hx > 0 ? 1 : -1; } // rechts = (−fz, fx)
function wrapA(a: number) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
function bez(P: number[][], t: number) { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [0, 1, 2].map(k => a * P[0][k] + b * P[1][k] + c * P[2][k] + d * P[3][k]); }
function bezD(P: number[][], t: number) { const u = 1 - t; return [0, 1, 2].map(k => 3 * u * u * (P[1][k] - P[0][k]) + 6 * u * t * (P[2][k] - P[1][k]) + 3 * t * t * (P[3][k] - P[2][k])); }
function lutT(l: number[], u: number) { for (let i = 1; i < l.length; i++) if (l[i] >= u) { const f = (u - l[i - 1]) / Math.max(1e-6, l[i] - l[i - 1]); return (i - 1 + f) / (l.length - 1); } return 1; }
