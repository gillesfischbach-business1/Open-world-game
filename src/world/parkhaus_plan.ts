import type { WorldData, Flat } from './data';
import { pip } from './data';
import type { Path } from './network';

/**
 * Planung der befahrbaren Parkhäuser (reine Geometrie, ohne Szene – testbar und für das Straßennetz):
 * Ebenen, Wendelrampen in den runden Türmen, Fahrgassen, Stellplätze, Stützen, Öffnungen und Wege für die Fahr-KI.
 * Grundrisse aus OpenStreetMap (world.json, © OpenStreetMap-Mitwirkende, ODbL):
 *   192634656 „Park & Ride“ (Deck) + 192634655 „Belval Université“ (runder Rampenturm Ost) + runder Westteil (Rampe abwärts)
 *   1131043983 (Parkhaus am Boulevard Charles de Gaulle, runder Rampenturm Süd, Dachparken auf +6,6 m wie die OSM-Rampen)
 */

/** Einstellungen je Parkhaus (Daten statt Zahlen im Code) */
interface Cfg {
  name: string; deck: string; tower?: string;
  /** runder Teil des Deck-Grundrisses: Eckpunkte am Bogen-Anfang/-Ende → eigener Rampenturm */ arc?: [number, number, number, number];
  /** Rampenturm-Richtung: 'up' / 'down' = Einbahn, 'both' = Gegenverkehr */ towerDir: 'up' | 'down' | 'both'; arcDir?: 'up' | 'down' | 'both';
  floorH: number;
  /** Einfahrten: OSM-Einfahrtspunkt am Grundriss, optional mit Straßenende davor (x, z, Straße-x, Straße-z) */ entries: number[][];
}
export const GARAGE_CFG: Cfg[] = [
  { name: 'Park & Ride Belval', deck: 'b421x753', tower: 'b453x778', towerDir: 'up', arc: [-154.1, 12.4, -157.6, 28.1], arcDir: 'down', floorH: 2.9,
    entries: [[-28.0, 39.9], [-29.0, 42.7], [-30.1, 45.7], [-31.2, 48.5], [-130.9, -22.4], [-154.4, 31.5]] },
  { name: 'Parkhaus Charles de Gaulle', deck: 'ow1131043983', arc: [978.8, -832.6, 984.8, -828.5], towerDir: 'both', arcDir: 'both', floorH: 3.3, entries: [[942.5, -765.8, 955.5, -762.0]] },
];
/** Gebäude-IDs, die als Parkhaus gebaut werden (Team Welt lässt sie aus) */
export const GARAGE_BUILDINGS = new Set(GARAGE_CFG.flatMap(c => [c.deck, ...(c.tower ? [c.tower] : [])]));

export interface Tower { cx: number; cz: number; r: number; dir: 'up' | 'down' | 'both'; open: number; /** Fahrbahn innen/außen */ rIn: number; rOut: number; rCore: number; }
export interface Stall { x: number; y: number; z: number; yaw: number; level: number; taken: boolean; }
export interface Seg { ax: number; az: number; bx: number; bz: number; }
export interface GaragePlan {
  name: string; ring: Flat; base: number; floorH: number; levels: number; height: number; minGround: number;
  towers: Tower[]; stalls: Stall[]; columns: Array<[number, number]>; aisles: Seg[];
  /** Lücken in der Brüstung: x, z, halbe Breite, Ebene (−1 = alle) */ gaps: Array<[number, number, number, number]>;
  /** Treppenhaus (x, z, halbe Breite, halbe Tiefe, Gierwinkel) */ stairs: Array<[number, number, number, number, number]>;
  /** Einfahrts-Rampen (vom Straßenende auf Ebene 0) */ entries: Array<{ x0: number; z0: number; y0: number; x1: number; z1: number }>;
  paths: Path[];
  /** Ebene bei Höhe y (−1 = unter/neben dem Parkhaus) */ levelAt(y: number): number;
  /** Punkt im Parkhaus (Deck oder Rampenturm)? */ inside(x: number, z: number): boolean;
}

type H = (x: number, z: number) => number;
const area2 = (f: Flat) => { let a = 0; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += (f[j] - f[i]) * (f[j + 1] + f[i + 1]); return a; };
/** Abstand Punkt–Polygonrand */
export const edgeDist = (x: number, z: number, f: Flat) => { let d = 1e9; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) { const ax = f[j], az = f[j + 1], dx = f[i] - ax, dz = f[i + 1] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); d = Math.min(d, Math.hypot(ax + dx * t - x, az + dz * t - z)); } return d; };
/** Kreis durch Punkte (algebraischer Ausgleich nach Kåsa) */
function fitCircle(pts: number[][]) {
  let mx = 0, mz = 0; for (const [x, z] of pts) { mx += x / pts.length; mz += z / pts.length; }
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, z] of pts) { const u = x - mx, v = z - mz; suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
  const a = suu, b = suv, c = suv, d = svv, e = 0.5 * (suuu + suvv), f = 0.5 * (svvv + svuu), det = a * d - b * c || 1;
  const uc = (e * d - b * f) / det, vc = (a * f - c * e) / det;
  return { cx: mx + uc, cz: mz + vc, r: Math.sqrt(uc * uc + vc * vc + (suu + svv) / pts.length) };
}
const near = (f: Flat, x: number, z: number) => { let bi = 0, bd = 1e9; for (let i = 0; i < f.length; i += 2) { const d = Math.hypot(f[i] - x, f[i + 1] - z); if (d < bd) { bd = d; bi = i / 2; } } return bi; };

/** Weg aus Punkten (x, y, z) bauen – id/Verknüpfung setzt das Straßennetz */
export function makePath(pts: number[][], o: { hw: number; oneway: boolean; vmax: number; garage: string; lanes?: [number, number]; t?: string }): Path {
  const n = pts.length, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = pts[i][0]; y[i] = pts[i][1]; z[i] = pts[i][2]; if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1], (y[i] - y[i - 1]) * 0); }
  return { id: -1, x, y, z, s, len: s[n - 1], hw: o.hw, oneway: o.oneway, walk: false, drive: true, foot: false, vmax: o.vmax, link: [[], []],
    t: o.t ?? 'pk', lanes: o.lanes ?? (o.oneway ? [1, 0] : [1, 1]), nd: true, node: [null, null], marks: [], garage: o.garage };
}
/** Strecke a→b in Punkte (alle ~step m) mit linearer Höhe */
const line = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, step = 5) => { const L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.ceil(L / step)), out: number[][] = []; for (let i = 0; i <= k; i++) out.push([ax + (bx - ax) * i / k, ay + (by - ay) * i / k, az + (bz - az) * i / k]); return out; };

/**
 * Grundrisse und Straßen am Ort der Parkhäuser aus den Kartendaten entfernen (eigene Geometrie ersetzt sie):
 * die Gebäude-Klötze und die OSM-Rampenwege im Inneren (Brücken).
 */
export function stripGarageAreas(w: WorldData) {
  const rings = w.B.filter(b => GARAGE_BUILDINGS.has(b[0])).map(b => b[3]);
  w.B = w.B.filter(b => !GARAGE_BUILDINGS.has(b[0]));
  w.roads = w.roads.filter(r => {
    if (r.t !== 's') return true; const n = r.p.length / 3; let inn = 0;
    for (let i = 0; i < r.p.length; i += 3) if (rings.some(f => pip(r.p[i], r.p[i + 1], f) || edgeDist(r.p[i], r.p[i + 1], f) < 1.5)) inn++;
    return inn / n < 0.6;
  });
  return rings.length;
}

/** alle Parkhäuser planen (vor stripGarageAreas aufrufen – braucht die Grundrisse) */
export function planGarages(w: WorldData, height: H): GaragePlan[] {
  const out: GaragePlan[] = [];
  for (const c of GARAGE_CFG) {
    const B = w.B.find(b => b[0] === c.deck); if (!B) continue;
    let ring = B[3].slice(); const towers: Tower[] = [];
    // runder Teil des Deck-Grundrisses → Turm, Deck = übrige Eckpunkte
    if (c.arc) {
      const i0 = near(ring, c.arc[0], c.arc[1]), i1 = near(ring, c.arc[2], c.arc[3]), n = ring.length / 2, run: number[][] = [], keep: number[] = [];
      for (let k = i0; ; k = (k + 1) % n) { run.push([ring[2 * k], ring[2 * k + 1]]); if (k === i1) break; }
      for (let k = (i1 + 1) % n; k !== i0; k = (k + 1) % n) keep.push(ring[2 * k], ring[2 * k + 1]);
      const ci = fitCircle(run); ring = keep; towers.push({ ...ci, dir: c.arcDir ?? 'both', open: 0, rIn: 0, rOut: 0, rCore: 0 });
    }
    if (c.tower) { const T = w.B.find(b => b[0] === c.tower); if (T) { const f = T[3], pts: number[][] = []; for (let i = 0; i < f.length; i += 2) pts.push([f[i], f[i + 1]]); towers.push({ ...fitCircle(pts), dir: c.towerDir, open: 0, rIn: 0, rOut: 0, rCore: 0 }); } }
    // Deck darf nicht in einen Rampenturm ragen: Randpunkte in der Turmscheibe auf den Kreis schieben
    for (const t of towers) {
      const dense: number[] = [];
      for (let i = 0; i < ring.length; i += 2) { const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % ring.length], bz = ring[(i + 3) % ring.length], L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.ceil(L / 0.5));
        for (let j = 0; j < k; j++) { let x = ax + (bx - ax) * j / k, z = az + (bz - az) * j / k; const d = Math.hypot(x - t.cx, z - t.cz); if (d < t.r) { x = t.cx + (x - t.cx) / (d || 1) * t.r; z = t.cz + (z - t.cz) / (d || 1) * t.r; } dense.push(x, z); } }
      // vereinfachen: nur Ecken behalten (Richtungswechsel) und Punkte auf dem Kreis alle ~1,5 m
      const simp: number[] = []; const n = dense.length / 2;
      for (let i = 0; i < n; i++) { const px = dense[2 * ((i + n - 1) % n)], pz = dense[2 * ((i + n - 1) % n) + 1], x = dense[2 * i], z = dense[2 * i + 1], qx = dense[2 * ((i + 1) % n)], qz = dense[2 * ((i + 1) % n) + 1];
        const cr = Math.abs((x - px) * (qz - z) - (z - pz) * (qx - x)), onC = Math.abs(Math.hypot(x - t.cx, z - t.cz) - t.r) < 0.01;
        const lx = simp.length ? simp[simp.length - 2] : 1e9, lz = simp.length ? simp[simp.length - 1] : 1e9;
        if (cr > 1e-3 && (!onC || Math.hypot(x - lx, z - lz) > 1.5)) simp.push(x, z); }
      ring = simp;
    }
    if (area2(ring) < 0) { const r: number[] = []; for (let i = ring.length - 2; i >= 0; i -= 2) r.push(ring[i], ring[i + 1]); ring = r; }
    // Höhe: Deck 0 knapp über dem höchsten Geländepunkt; Ebenen aus der Gebäudehöhe
    let gMax = -1e9, gMin = 1e9; for (let i = 0; i < ring.length; i += 2) { const g = height(ring[i], ring[i + 1]); gMax = Math.max(gMax, g); gMin = Math.min(gMin, g); }
    for (const t of towers) for (let a = 0; a < 6.28; a += 0.5) { const g = height(t.cx + Math.sin(a) * t.r, t.cz + Math.cos(a) * t.r); gMax = Math.max(gMax, g); gMin = Math.min(gMin, g); }
    const base = gMax + 0.05, hData = B[2] || 9, levels = Math.max(2, Math.floor((hData - 1.2) / c.floorH) + 1), Y = (k: number) => base + k * c.floorH;
    const plan: GaragePlan = { name: c.name, ring, base, floorH: c.floorH, levels, height: hData, minGround: gMin, towers, stalls: [], columns: [], aisles: [], gaps: [], stairs: [], entries: [], paths: [],
      levelAt: (y: number) => { const k = Math.round((y - base) / c.floorH); return k >= 0 && k < levels && Math.abs(y - Y(k)) < 1.6 ? k : -1; },
      inside: (x: number, z: number) => pip(x, z, ring) || towers.some(t => Math.hypot(x - t.cx, z - t.cz) < t.r) };
    const inDeck = (x: number, z: number, m = 0) => pip(x, z, ring) && (m <= 0 || edgeDist(x, z, ring) >= m);
    const opt = { garage: c.name };

    // ---------- Achsen: Fahrgassen parallel zur längsten Kante ----------
    let best = 0, ux = 1, uz = 0;
    for (let i = 0; i < ring.length; i += 2) { const dx = ring[(i + 2) % ring.length] - ring[i], dz = ring[(i + 3) % ring.length] - ring[i + 1], L = Math.hypot(dx, dz); if (L > best) { best = L; ux = dx / L; uz = dz / L; } }
    const vx = -uz, vz = ux, A = (x: number, z: number) => x * ux + z * uz, Bq = (x: number, z: number) => x * vx + z * vz, P = (a: number, b: number) => [a * ux + b * vx, a * uz + b * vz];
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (let i = 0; i < ring.length; i += 2) { const a = A(ring[i], ring[i + 1]), b = Bq(ring[i], ring[i + 1]); a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const inAB = (a: number, b: number, m = 0) => { const [x, z] = P(a, b); return inDeck(x, z, m); };
    // Module: Stellplatz 5 m + Gasse 6 m + Stellplatz 5 m
    // Querschnitt in der Mitte (Ausbuchtungen am Rand zählen nicht)
    const secs: number[][] = [];
    for (const f of [0.3, 0.5, 0.7]) { const a = a0 + (a1 - a0) * f; let lo = 1e9, hi = -1e9; for (let b = b0; b <= b1; b += 0.25) if (inAB(a, b)) { lo = Math.min(lo, b); hi = Math.max(hi, b); } if (hi > lo) secs.push([lo, hi]); }
    secs.sort((p, q) => (p[1] - p[0]) - (q[1] - q[0])); const [bl, bh] = secs.length ? secs[Math.floor(secs.length / 2)] : [b0, b1];
    const nMod = Math.max(1, Math.floor((bh - bl + 0.6) / 16)), bStart = bl + ((bh - bl) - 16 * nMod) / 2 + 8;
    const mods: Array<{ b: number; lo: number; hi: number }> = [];
    for (let j = 0; j < nMod; j++) {
      const b = bStart + 16 * j; let runLo = 0, bestLen = 0, bestLo = 0, bestHi = 0, on = false;
      for (let a = a0; a <= a1 + 0.5; a += 0.5) {
        const ok = a <= a1 && [-3.2, 0, 3.2].every(db => inAB(a, b + db, 0.4));
        if (ok && !on) { on = true; runLo = a; } if (!ok && on) { on = false; if (a - runLo > bestLen) { bestLen = a - runLo; bestLo = runLo; bestHi = a - 0.5; } }
      }
      if (bestLen > 14) mods.push({ b, lo: bestLo, hi: bestHi });
    }
    // Quergassen an beiden Enden: gemeinsame Linie, wenn sie überall im Deck liegt, sonst je Modul
    const crossAt = (end: 0 | 1) => {
      const want = end === 0 ? Math.max(...mods.map(m => m.lo)) + 3.2 : Math.min(...mods.map(m => m.hi)) - 3.2;
      const bA = mods[0].b, bB = mods[mods.length - 1].b;
      for (let k = 0; k < 30; k++) { const a = want + (end === 0 ? k : -k); let ok = true; for (let b = bA; b <= bB + 0.01; b += 1) if (![-3, 0, 3].every(da => inAB(a + da, b, 0.3))) { ok = false; break; } if (ok) return a; }
      return want;
    };
    if (!mods.length) continue;
    const cA = crossAt(0), cB = crossAt(1);
    // ---------- Graph der Fahrwege je Ebene (Punkte in a/b) ----------
    type GN = { a: number; b: number }; type GE = { p: GN; q: GN };
    const gn: GN[] = [], ge: GE[] = [];
    const node = (a: number, b: number) => { for (const n of gn) if (Math.hypot(n.a - a, n.b - b) < 5) return n; const n = { a, b }; gn.push(n); return n; };
    const cross0: GN[] = [], cross1: GN[] = [];
    for (const m of mods) { const p = node(cA, m.b), q = node(cB, m.b); ge.push({ p, q }); cross0.push(p); cross1.push(q); }
    for (let j = 0; j + 1 < cross0.length; j++) { ge.push({ p: cross0[j], q: cross0[j + 1] }); ge.push({ p: cross1[j], q: cross1[j + 1] }); }
    /** Punkt an nächste Kante anhängen (Kante teilen); liefert Graph-Knoten */
    const attach = (a: number, b: number): GN => {
      let bestE: GE | null = null, bt = 0, bd = 1e9;
      for (const e of ge) { const da = e.q.a - e.p.a, db = e.q.b - e.p.b, L2 = da * da + db * db || 1, t = Math.max(0, Math.min(1, ((a - e.p.a) * da + (b - e.p.b) * db) / L2)), d = Math.hypot(e.p.a + da * t - a, e.p.b + db * t - b); if (d < bd) { bd = d; bestE = e; bt = t; } }
      const e = bestE!, qa = e.p.a + (e.q.a - e.p.a) * bt, qb = e.p.b + (e.q.b - e.p.b) * bt;
      for (const n of [e.p, e.q]) if (Math.hypot(n.a - qa, n.b - qb) < 6) return n;
      const n = { a: qa, b: qb }; gn.push(n); ge.splice(ge.indexOf(e), 1, { p: e.p, q: n }, { p: n, q: e.q }); return n;
    };
    // Korridore (frei von Stellplätzen/Stützen): Einfahrten, Turm-Anschlüsse
    const corridors: Seg[] = [];
    // ---------- Rampentürme ----------
    for (const t of towers) {
      // Öffnung zur nächstgelegenen Deck-Stelle
      let bd = 1e9, ox = 0, oz = 1;
      for (let i = 0; i < ring.length; i += 2) { const ax = ring[i], az = ring[i + 1], dx = ring[(i + 2) % ring.length] - ax, dz = ring[(i + 3) % ring.length] - az, L2 = dx * dx + dz * dz || 1, tt = Math.max(0, Math.min(1, ((t.cx - ax) * dx + (t.cz - az) * dz) / L2)), px = ax + dx * tt, pz = az + dz * tt, d = Math.hypot(px - t.cx, pz - t.cz); if (d < bd) { bd = d; ox = (px - t.cx) / d; oz = (pz - t.cz) / d; } }
      // in Richtung Deck-Inneres korrigieren (Mittel aus Randpunkt und Schwerpunkt der Module)
      const [mx, mz] = P((cA + cB) / 2, (mods[0].b + mods[mods.length - 1].b) / 2), gx = mx - t.cx, gz = mz - t.cz, gl = Math.hypot(gx, gz);
      ox = ox * 0.8 + gx / gl * 0.2; oz = oz * 0.8 + gz / gl * 0.2; const ol = Math.hypot(ox, oz); ox /= ol; oz /= ol;
      t.open = Math.atan2(ox, oz); t.rCore = Math.max(1.6, t.r * 0.3); t.rIn = t.rCore + 0.35; t.rOut = t.r - 0.3;
      const rc = (t.rIn + t.rOut) / 2, two = t.dir === 'both', hw = (t.rOut - t.rIn) / 2;
      // Wendel je Ebene: eine volle Umdrehung (gegen den Uhrzeigersinn von oben = Linkskurve aufwärts)
      for (let k = 0; k + 1 < levels; k++) {
        const pts: number[][] = [];
        for (let i = 0; i <= 40; i++) { const f = i / 40, th = t.open + f * Math.PI * 2; pts.push([t.cx + Math.sin(th) * rc, Y(k) + f * c.floorH + 0.06, t.cz + Math.cos(th) * rc]); }
        if (t.dir === 'down') pts.reverse();
        plan.paths.push(makePath(pts, { ...opt, hw, oneway: !two, vmax: 15, lanes: two ? [1, 1] : [1, 0] }));
      }
      // Anschluss je Ebene: von der Wendel radial durch die Öffnung aufs Deck
      let dist = t.r + 3; while (dist < t.r + 25 && !inDeck(t.cx + ox * dist, t.cz + oz * dist, 3.2)) dist += 0.5;
      const dx = t.cx + ox * dist, dz = t.cz + oz * dist, target = attach(A(dx, dz), Bq(dx, dz)), [tx, tz] = P(target.a, target.b);
      corridors.push({ ax: t.cx + ox * rc, az: t.cz + oz * rc, bx: dx, bz: dz }, { ax: dx, az: dz, bx: tx, bz: tz });
      for (let k = 0; k < levels; k++) {
        const pts = [[t.cx + ox * rc, Y(k) + 0.06, t.cz + oz * rc], ...line(dx, Y(k) + 0.06, dz, tx, Y(k) + 0.06, tz).slice(Math.hypot(tx - dx, tz - dz) < 1 ? 1 : 0)];
        pts.splice(1, 0, [t.cx + ox * (t.r + 0.5), Y(k) + 0.06, t.cz + oz * (t.r + 0.5)]);
        plan.paths.push(makePath(pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[2] - pts[i - 1][2]) > 0.3), { ...opt, hw: 3, oneway: false, vmax: 12 }));
        plan.gaps.push([t.cx + ox * t.r, t.cz + oz * t.r, 3.4, k]);
      }
    }
    // ---------- Einfahrten (Ebene 0): Straßenenden in der Nähe der OSM-Einfahrten ----------
    const groups: number[][] = [];
    for (const [x, z, rx, rz] of c.entries) { const g = groups.find(q => Math.hypot(q[0] - x, q[1] - z) < 6); if (g) { g[0] = (g[0] * g[2] + x) / (g[2] + 1); g[1] = (g[1] * g[2] + z) / (g[2] + 1); g[2]++; } else groups.push([x, z, 1, rx ?? NaN, rz ?? NaN]); }
    for (const [ex, ez, , rx, rz] of groups) {
      // Richtung ins Innere
      let ix = 0, iz = 0; for (let a = 0; a < 6.28; a += 0.2) { const x = ex + Math.sin(a) * 5, z = ez + Math.cos(a) * 5; if (inDeck(x, z, 1)) { ix += Math.sin(a); iz += Math.cos(a); } }
      const il = Math.hypot(ix, iz); if (il < 1e-3) continue; ix /= il; iz /= il;
      let d = 2; while (d < 30 && !inDeck(ex + ix * d, ez + iz * d, 3.2)) d += 0.5;
      const px = ex + ix * (d + 1), pz = ez + iz * (d + 1), t = attach(A(px, pz), Bq(px, pz)), [tx, tz] = P(t.a, t.b);
      const ey = height(ex, ez) + 0.06, y0 = Y(0) + 0.06, kx = ex + ix * d, kz = ez + iz * d;
      const pre = isNaN(rx) ? [] : line(rx, height(rx, rz) + 0.06, rz, ex, ey, ez, 5).slice(0, -1);
      const pts = [...pre, [ex, ey, ez], [kx, y0, kz], [px, y0, pz], ...(Math.hypot(tx - px, tz - pz) > 1 ? line(px, y0, pz, tx, y0, tz, 5).slice(1) : [])];
      plan.paths.push(makePath(pts, { ...opt, hw: 3, oneway: false, vmax: 12 }));
      corridors.push({ ax: ex, az: ez, bx: px, bz: pz }, { ax: px, az: pz, bx: tx, bz: tz });
      plan.gaps.push([ex + ix * 0.5, ez + iz * 0.5, 3.6, 0]); plan.entries.push({ x0: ex, z0: ez, y0: ey - 0.06, x1: kx, z1: kz });
    }
    // Fußgänger-Durchgänge im Erdgeschoss (alle ~30 m eine 1,6 m breite Lücke)
    for (let i = 0; i < ring.length; i += 2) { const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % ring.length], bz = ring[(i + 3) % ring.length], L = Math.hypot(bx - ax, bz - az); for (let s = 15; s < L - 8; s += 30) plan.gaps.push([ax + (bx - ax) * s / L, az + (bz - az) * s / L, 0.9, 0]); }
    // ---------- Fahrwege aller Ebenen ----------
    for (let k = 0; k < levels; k++) for (const e of ge) {
      const [px, pz] = P(e.p.a, e.p.b), [qx, qz] = P(e.q.a, e.q.b);
      plan.paths.push(makePath(line(px, Y(k) + 0.06, pz, qx, Y(k) + 0.06, qz), { ...opt, hw: 3, oneway: false, vmax: 12 }));
    }
    for (const e of ge) { const [px, pz] = P(e.p.a, e.p.b), [qx, qz] = P(e.q.a, e.q.b); plan.aisles.push({ ax: px, az: pz, bx: qx, bz: qz }); }
    // ---------- Treppenhäuser: an der Mitte der längsten Kanten, innen, wo nichts im Weg ist ----------
    const segD = (x: number, z: number, s: Seg) => { const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2)); return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z); };
    const free = (x: number, z: number, r: number) => !corridors.some(s => segD(x, z, s) < r + 3) && !plan.aisles.some(s => segD(x, z, s) < r + 3);
    const edges = []; for (let i = 0; i < ring.length; i += 2) { const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % ring.length], bz = ring[(i + 3) % ring.length]; edges.push([ax, az, bx, bz, Math.hypot(bx - ax, bz - az)]); }
    edges.sort((p, q) => q[4] - p[4]);
    for (const [ax, az, bx, bz, L] of edges.slice(0, 4)) {
      if (plan.stairs.length >= (best > 60 ? 2 : 1)) break;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, ex = (bx - ax) / L, ez = (bz - az) / L; let nx = -ez, nz = ex; if (!inDeck(mx + nx * 2, mz + nz * 2)) { nx = -nx; nz = -nz; }
      for (const sh of [0, -10, 10, -20, 20]) { const x = mx + ex * sh + nx * 2.8, z = mz + ez * sh + nz * 2.8;
        if ([[-2.2, -2.6], [2.2, -2.6], [2.2, 2.6], [-2.2, 2.6]].every(([p, q]) => inDeck(x + ex * q + nx * p, z + ez * q + nz * p, 0.1)) && free(x, z, 3)) { plan.stairs.push([x, z, 2.6, 2.4, Math.atan2(ex, ez)]); break; } }
    }
    const blocked = (x: number, z: number, r: number) => corridors.some(s => segD(x, z, s) < r) || plan.stairs.some(([sx, sz, hw, hd]) => Math.hypot(x - sx, z - sz) < Math.max(hw, hd) + r + 0.5) || towers.some(t => Math.hypot(x - t.cx, z - t.cz) < t.r + r);
    // Stützen: auf den Rückseiten der Stellplatzreihen alle 7,5 m und entlang der Außenkanten
    const colOk = (x: number, z: number) => inDeck(x, z, 0.3) && !blocked(x, z, 1.2) && !plan.aisles.some(s => segD(x, z, s) < 3.4);
    for (const m of mods) for (const sd of [-1, 1]) for (let a = cA + 3.2; a <= cB - 3.2 + 0.01; a += 7.5) { const [x, z] = P(a, m.b + sd * 8); if (colOk(x, z) && !plan.columns.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2)) plan.columns.push([x, z]); }
    for (const [ax, az, bx, bz, L] of edges) for (let s = 3.75; s < L - 1; s += 7.5) {
      const ex = (bx - ax) / L, ez = (bz - az) / L; let nx = -ez, nz = ex; const mx = ax + ex * s, mz = az + ez * s; if (!inDeck(mx + nx * 0.5, mz + nz * 0.5)) { nx = -nx; nz = -nz; }
      const x = mx + nx * 0.45, z = mz + nz * 0.45; if (colOk(x, z) && !plan.gaps.some(([gx, gz, gw]) => Math.hypot(gx - x, gz - z) < gw + 0.6) && !plan.columns.some(([px, pz]) => Math.hypot(px - x, pz - z) < 3)) plan.columns.push([x, z]);
    }
    // ---------- Stellplätze (2,5 × 5 m, quer zur Gasse) und Stützen ----------
    const r = mulberry(4711 + out.length);
    for (const m of mods) for (const sd of [-1, 1]) {
      for (let a = cA + 3.2; a + 2.5 <= cB - 3.2 + 0.01; a += 2.5) {
        const ac = a + 1.25, bc = m.b + sd * 5.5;
        const corners = [[ac - 1.15, bc - 2.3], [ac + 1.15, bc - 2.3], [ac + 1.15, bc + 2.3], [ac - 1.15, bc + 2.3]];
        if (!corners.every(([p, q]) => inAB(p, q, 0.1))) continue;
        const [x, z] = P(ac, bc); if (blocked(x, z, 2.6) || plan.columns.some(([cx, cz]) => Math.abs(A(cx, cz) - ac) < 0.9 && Math.abs(Bq(cx, cz) - bc) < 2.8)) continue;
        const [fx, fz] = P(0, sd); // Blick vom Gang weg (vorwärts eingeparkt)
        for (let k = 0; k < levels; k++) plan.stalls.push({ x, y: Y(k), z, yaw: Math.atan2(fx, fz) * 1 + (r() < 0.25 ? Math.PI : 0), level: k, taken: r() < 0.55 });
      }
    }
    out.push(plan);
  }
  return out;
}
/** kleiner deterministischer Zufall */
function mulberry(a: number) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
