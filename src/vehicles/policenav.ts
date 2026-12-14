import type { Network, Path, JNode, Sample } from '../world/network';
import { wrap } from '../world/network';
import type { RoadNav, Start } from './roadnav';

/** Fahrbefehl für die Fahrphysik */
export interface PoliceCmd { throttle: number; steer: number; handbrake: boolean; /** direkt auf Blëtz zu (letzte Meter) */ direct: boolean; }
interface Route { x: Float32Array; z: Float32Array; cum: Float32Array; n: number; i: number; gx: number; gz: number; age: number; /** Blëtz abseits der Straße: Straßenende = Halteplatz */ offRoad: boolean; }
/** Fahrzeug-Zustand, den die Navigation braucht */
export interface PoliceCar { id: number; pos: { x: number; y: number; z: number }; yaw: number; speed: number; }

/**
 * Streifenwagen-Navigation: fährt über das Straßennetz (A* in roadnav.ts) bis nahe an Blëtz statt Luftlinie
 * (Luftlinie blieb an Häusern und Mauern hängen – Wagen standen ~200 m entfernt). Route je Wagen zwischengespeichert,
 * neu gesucht nur alle paar Sekunden oder wenn Blëtz sich weit entfernt; höchstens eine Suche je Bild für alle Wagen.
 * Lenken: Zielpunkt auf der Route vorausschauend (pure pursuit), Tempo nach Kurven der nächsten 60 m.
 */
export class PoliceNav {
  private routes = new Map<number, Route>(); private fails = new Map<number, number>(); private retry = new Map<number, number>(); private budget = 0; private smp: Sample = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
  /** Zähler (Tests): Routensuchen, erfolglose */ stats = { searches: 0, fails: 0 };
  constructor(private net: Network, private nav: RoadNav) {}
  /** einmal je Bild aufrufen: erlaubt wieder eine Routensuche */
  frame() { this.budget = 1; }
  forget(id: number) { this.routes.delete(id); this.fails.delete(id); this.retry.delete(id); }
  /** erfolglose Suchen in Folge (Wagen in einem anderen Teilnetz als Blëtz) */
  failCount(id: number) { return this.fails.get(id) ?? 0; }
  /** Länge der verbleibenden Route (m) oder −1 */
  remaining(id: number) { const r = this.routes.get(id); return r ? r.cum[r.n - 1] - r.cum[r.i] : -1; }

  private accept = (p: Path) => p.drive && !p.foot && !p.nd && this.nav.connected(p);
  /** Route vom Wagen zu Blëtz (über Straßen) */
  private search(c: PoliceCar, px: number, py: number, pz: number): Route | null {
    const r = this.find(c, px, py, pz); if (r) this.fails.delete(c.id); else this.fails.set(c.id, (this.fails.get(c.id) ?? 0) + 1); return r;
  }
  private find(c: PoliceCar, px: number, py: number, pz: number): Route | null {
    this.stats.searches++;
    const a = this.nav.nearest(c.pos.x, c.pos.y, c.pos.z, 40, this.accept), b = this.nav.nearest(px, py, pz, 90, this.accept) ?? this.nav.nearest(px, NaN, pz, 160, this.accept);
    if (!a || !b) { this.stats.fails++; return null; }
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), along = a.dx * fx + a.dz * fz;
    // Richtungen am Start: in Fahrtrichtung billig, Wenden kostet
    const turnCost = (dir: 1 | -1) => (along * dir < -0.3 ? 30 : 0) + (a.p.oneway && dir === -1 ? a.p.len : 0);
    const pts: Array<[number, number]> = [];
    const addPath = (p: Path, s0: number, s1: number, dir: 1 | -1) => {
      const off = this.laneOff(p, dir), L = Math.abs(s1 - s0), k = Math.max(1, Math.ceil(L / 5));
      for (let j = 0; j <= k; j++) { const q = this.net.sample(p, s0 + (s1 - s0) * j / k, dir, off, this.smp); pts.push([q.x, q.z]); }
    };
    if (a.p === b.p) addPath(a.p, a.s, b.s, b.s >= a.s ? 1 : -1);
    else {
      const starts: Start[] = [];
      const n0 = a.p.node[0], n1 = a.p.node[1];
      if (n1) starts.push({ node: n1, g: (a.p.len - a.s) + turnCost(1), tag: 1 });
      if (n0) starts.push({ node: n0, g: a.s + turnCost(-1), tag: -1 });
      const goals = new Map<JNode, number>();
      if (b.p.node[0]) goals.set(b.p.node[0], b.s); if (b.p.node[1]) goals.set(b.p.node[1], Math.min(goals.get(b.p.node[1]) ?? 1e9, b.p.len - b.s));
      const r = this.nav.route(starts, goals, px, pz, { wrong: true, nd: true, garage: !!b.p.garage, maxExp: 4000 });
      if (!r) { this.stats.fails++; return null; }
      const d0: 1 | -1 = r.tag === 1 ? 1 : -1; addPath(a.p, a.s, d0 === 1 ? a.p.len : 0, d0);
      let last: JNode = d0 === 1 ? n1! : n0!;
      for (const e of r.edges) { addPath(e.p, e.dir === 1 ? 0 : e.p.len, e.dir === 1 ? e.p.len : 0, e.dir); last = e.to; }
      if (b.p.node[0] === last) addPath(b.p, 0, b.s, 1); else addPath(b.p, b.p.len, b.s, -1);
    }
    // doppelte Punkte entfernen, Längen aufsummieren
    const xs: number[] = [], zs: number[] = [], cum: number[] = [];
    for (const [x, z] of pts) { const n = xs.length; if (n && Math.hypot(x - xs[n - 1], z - zs[n - 1]) < 0.8) continue; cum.push(n ? cum[n - 1] + Math.hypot(x - xs[n - 1], z - zs[n - 1]) : 0); xs.push(x); zs.push(z); }
    if (xs.length < 2) { xs.push(px); zs.push(pz); cum.push((cum[0] ?? 0) + Math.hypot(px - (xs[0] ?? px), pz - (zs[0] ?? pz))); }
    return { x: Float32Array.from(xs), z: Float32Array.from(zs), cum: Float32Array.from(cum), n: xs.length, i: 0, gx: px, gz: pz, age: 0, offRoad: b.d > 30 };
  }
  /** Polizei fährt innen (linke Spur der Fahrtrichtung), auf einspurigen Straßen etwas zur Mitte; gegen die Einbahn mittig */
  private laneOff(p: Path, dir: 1 | -1) { if (p.oneway && dir === -1) return 0; const n = this.net.laneCount(p, dir); return this.net.laneOffset(p, dir, n - 1) * (n > 1 ? 1 : 0.55); }

  /**
   * Fahrbefehl für einen Streifenwagen. null = keine Route (dann direkt auf Blëtz zu).
   * dist = Luftlinie zu Blëtz; near = ab hier direkt heranfahren.
   */
  steer(c: PoliceCar, dt: number, px: number, py: number, pz: number, dist: number, vMax: number, near = 28): PoliceCmd | null {
    if (dist < near) return null;
    let r = this.routes.get(c.id);
    if (r) {
      r.age += dt;
      const off = Math.hypot(c.pos.x - r.x[r.i], c.pos.z - r.z[r.i]), moved = Math.hypot(px - r.gx, pz - r.gz);
      if ((r.age > 2.5 && (moved > 15 || off > 14)) || r.age > 10) { if (this.budget > 0) { this.budget--; r = this.search(c, px, py, pz) ?? undefined; if (r) this.routes.set(c.id, r); else this.routes.delete(c.id); } }
    } else if (this.failCount(c.id) && (this.retry.get(c.id) ?? 0) > 0) { this.retry.set(c.id, this.retry.get(c.id)! - dt); return null; } // nach erfolgloser Suche erst später wieder
    else if (this.budget > 0) { this.budget--; r = this.search(c, px, py, pz) ?? undefined; if (r) this.routes.set(c.id, r); else this.retry.set(c.id, 1.5); }
    else return { throttle: 0, steer: 0, handbrake: false, direct: false }; // wartet ein Bild auf seine Suche
    if (!r) return null; // keine Straße in der Nähe: direkt
    // nächsten Routenpunkt nachführen
    const d2 = (i: number) => (r!.x[i] - c.pos.x) ** 2 + (r!.z[i] - c.pos.z) ** 2;
    for (let k = 0; k < 12 && r.i + 1 < r.n && d2(r.i + 1) <= d2(r.i) + 1; k++) r.i++;
    const rest = r.cum[r.n - 1] - r.cum[r.i];
    if (rest < 10 && !r.offRoad) return null; // Straßenstück bei Blëtz erreicht: direkt heran
    // Zielpunkt vorausschauend
    const v = Math.abs(c.speed), look = 6 + v * 0.65, at = (u: number) => { let j = r!.i; while (j + 1 < r!.n && r!.cum[j + 1] < u) j++; const k = Math.min(j + 1, r!.n - 1), seg = r!.cum[k] - r!.cum[j] || 1, f = Math.max(0, Math.min(1, (u - r!.cum[j]) / seg)); return [r!.x[j] + (r!.x[k] - r!.x[j]) * f, r!.z[j] + (r!.z[k] - r!.z[j]) * f]; };
    const u0 = r.cum[r.i], [tx, tz] = at(u0 + look);
    const want = wrap(Math.atan2(tx - c.pos.x, tz - c.pos.z) - c.yaw);
    // Wunschtempo: Kurven voraus (Richtungsänderung je 8 m), Bremsweg 6 m/s²; am Straßenende (Blëtz abseits) anhalten
    let vt = vMax;
    for (let u = u0 + 4; u < u0 + 60 && u < r.cum[r.n - 1]; u += 4) {
      const p0 = at(u - 4), p1 = at(u), p2 = at(u + 4), a1 = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]), a2 = Math.atan2(p2[0] - p1[0], p2[1] - p1[1]), th = Math.abs(wrap(a2 - a1));
      if (th > 0.05) { const R = 4 / th, vc = Math.max(4, Math.sqrt(5.5 * R)); vt = Math.min(vt, Math.sqrt(vc * vc + 2 * 6 * Math.max(0, u - u0 - 4))); }
    }
    if (r.offRoad) vt = Math.min(vt, Math.sqrt(2 * 5 * Math.max(0, rest - 3)));
    if (Math.abs(want) > 1.2) vt = Math.min(vt, 5); // stark abbiegen / wenden: langsam
    const dv = vt - c.speed, throttle = c.speed < -0.5 ? 1 : Math.max(-1, Math.min(1, dv * 0.4));
    return { throttle, steer: Math.max(-1, Math.min(1, -want * 2.2)), handbrake: Math.abs(want) > 1.5 && c.speed > 9, direct: false };
  }
}
