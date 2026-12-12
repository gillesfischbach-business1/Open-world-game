/**
 * Karte von Qasrbourg – eine erfundene Stadt zwischen Luxemburg und dem Orient.
 *   x = Osten, z = Norden, Meter. Welt: -320 … 320.
 *
 *   Osten: Hochplateau (16 m) mit Altstadt „Qasr“ (Lila, Norden), Platz der Farben (Mitte) und Souk (Rot, Süden).
 *   Mitte: Flusstal mit dem Fluss „Al-Zette“ (Blau) und im Norden der Campus (Gelb).
 *   Westen: sanfte Hügel mit Gärten (Grün, Norden) und Wohnviertel Cité (Orange, Süden).
 *   Eine hohe Bogenbrücke verbindet Plateau und Westhügel; zwei Rampenstraßen führen ins Tal.
 */
import type { ColorId } from '../game/colors';

export const WORLD = 320;
export const PLATEAU_H = 16;

export interface District { id: ColorId | 'weiss'; name: string; lux: string; x: number; z: number; r: number }
export const DISTRICTS: District[] = [
  { id: 'weiss',  name: 'Platz der Farben',  lux: 'Faarweplaz',      x: 130,  z: 0,    r: 70 },
  { id: 'lila',   name: 'Altstadt Qasr',      lux: 'Al Stad',         x: 205,  z: 165,  r: 120 },
  { id: 'rot',    name: 'Souk Hamilius',      lux: 'Souk',            x: 205,  z: -165, r: 120 },
  { id: 'blau',   name: 'Grund am Fluss',     lux: 'Grond',           x: -15,  z: -20,  r: 110 },
  { id: 'gelb',   name: 'Campus Belval',      lux: 'Campus',          x: -40,  z: 225,  r: 110 },
  { id: 'gruen',  name: 'Gärten von Pétrusse',lux: 'Gäert',           x: -205, z: 130,  r: 120 },
  { id: 'orange', name: 'Cité Oranger',       lux: 'Cité',            x: -195, z: -175, r: 120 },
];

/** Bezirk an einer Stelle (nächster Mittelpunkt, gewichtet mit Radius) */
export function districtAt(x: number, z: number): District {
  let best = DISTRICTS[0], bd = Infinity;
  for (const d of DISTRICTS) { const q = Math.hypot(x - d.x, z - d.z) / d.r; if (q < bd) { bd = q; best = d; } }
  return best;
}

// ---------------- Fluss ----------------
export const riverX = (z: number) => -12 + 22 * Math.sin(z / 85) + 8 * Math.sin(z / 37 + 1.3);
export const RIVER_W = 16;

// ---------------- Straßen (Mittellinien) ----------------
export interface Road { pts: [number, number][]; w: number; kind: 'haupt' | 'gasse' | 'bruecke' }
export const ROADS: Road[] = [
  // Ring über das Plateau: Souk – Platz – Qasr
  { kind: 'haupt', w: 9, pts: [[150, -250], [190, -190], [175, -110], [140, -50], [146, -20], [154, 0], [146, 20], [140, 60], [175, 120], [200, 190], [185, 260]] },
  // Rampe Süd: Plateau ↓ Tal
  { kind: 'haupt', w: 9, pts: [[140, -50], [100, -95], [55, -120], [10, -140]] },
  // Rampe Nord: Qasr ↓ Campus
  { kind: 'haupt', w: 9, pts: [[175, 120], [125, 175], [75, 205], [30, 215]] },
  // Talstraße am Fluss entlang
  { kind: 'haupt', w: 8, pts: [[10, -140], [25, -80], [30, -20], [28, 40], [25, 110], [30, 215], [-20, 270], [-80, 280]] },
  // Westen: Campus – Gärten – Cité – Tal
  { kind: 'haupt', w: 8, pts: [[-80, 280], [-150, 220], [-215, 150], [-235, 60], [-225, -40], [-200, -120], [-170, -200], [-110, -215], [-50, -175], [10, -140]] },
  // Hohe Brücke vom Platz nach Westen
  { kind: 'bruecke', w: 10, pts: [[66, 30], [-95, 30]] },
  { kind: 'haupt', w: 8, pts: [[107, 8], [90, 22], [66, 30]] },
  { kind: 'haupt', w: 8, pts: [[-95, 30], [-160, 45], [-235, 60]] },
  // Steinbrücke im Grund
  { kind: 'gasse', w: 6, pts: [[30, -20], [-15, -30], [-60, -35], [-110, -40], [-225, -40]] },
  // Gassen
  { kind: 'gasse', w: 5, pts: [[175, -110], [230, -140], [260, -190], [240, -250]] },
  { kind: 'gasse', w: 5, pts: [[175, 120], [235, 140], [265, 200], [250, 260]] },
  { kind: 'gasse', w: 5, pts: [[-160, 45], [-180, 130], [-250, 190]] },
  { kind: 'gasse', w: 5, pts: [[-200, -120], [-250, -170], [-260, -240]] },
];

export const BRIDGE = { x0: 66, x1: -95, z: 30, w: 10 };

// ---------------- Höhe ----------------
const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const plateauEdge = (z: number) => 62 + 9 * Math.sin(z / 70) + 4 * Math.sin(z / 23);

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0;
  return { d: Math.hypot(px - ax - t * dx, pz - az - t * dz), t };
}
/** Rampen: Polylinie mit Höhe am Anfang (Plateau) und Ende (Tal) */
const RAMPS = [ROADS[1], ROADS[2]].map(r => { let L = 0; const acc = [0]; for (let i = 1; i < r.pts.length; i++) { L += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); acc.push(L); } return { r, acc, L }; });

function baseHeight(x: number, z: number) {
  const edge = plateauEdge(z);
  const plateau = sstep(edge - 7, edge + 5, x) * PLATEAU_H;
  const west = sstep(-58, -125, x) * 15.5 + sstep(-200, -310, x) * 6;
  const hills = 1.2 * Math.sin(x / 31) * Math.cos(z / 27) + 0.8 * Math.sin((x + z) / 53);
  const valleyFlat = x > -60 && x < edge - 7 ? 0.15 : 1; // Talboden fast eben
  let h = plateau + west + hills * valleyFlat;
  // Flussbett
  const rd = Math.abs(x - riverX(z));
  h = h - (1 - sstep(RIVER_W * 0.35, RIVER_W * 0.85, rd)) * (h + 1.8);
  return h;
}

export function heightAt(x: number, z: number): number {
  let h = baseHeight(x, z);
  // Rampen glätten die Klippe
  for (const { r, acc, L } of RAMPS) {
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i];
      const s = segDist(x, z, ax, az, bx, bz);
      if (s.d > 16) continue;
      const along = (acc[i - 1] + s.t * (acc[i] - acc[i - 1])) / L;
      const target = PLATEAU_H * (1 - sstep(0.05, 0.95, along)) + 0.4;
      const w = 1 - sstep(5, 16, s.d);
      h = h * (1 - w) + target * w;
    }
  }
  return h;
}

/** Brückendeck (Bogenbrücke) – null, wenn nicht auf der Brücke */
export function bridgeDeck(x: number, z: number): number | null {
  if (Math.abs(z - BRIDGE.z) > BRIDGE.w / 2 || x > BRIDGE.x0 + 2 || x < BRIDGE.x1 - 2) return null;
  const t = (x - BRIDGE.x1) / (BRIDGE.x0 - BRIDGE.x1);
  return heightAt(BRIDGE.x1 - 3, BRIDGE.z) * (1 - t) + heightAt(BRIDGE.x0 + 3, BRIDGE.z) * t + 0.35;
}
/** Niedrige Brücken: überall, wo eine Straße den Fluss quert (automatisch gefunden) */
export interface LowBridge { ax: number; az: number; bx: number; bz: number; w: number; h: number }
export const LOW_BRIDGES: LowBridge[] = [];
for (const r of ROADS) {
  if (r.kind === 'bruecke') continue;
  for (let i = 1; i < r.pts.length; i++) {
    const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], L = Math.hypot(bx - ax, bz - az);
    let run = -1;
    for (let s = 0; s <= L; s += 1) {
      const t = s / L, x = ax + (bx - ax) * t, z = az + (bz - az) * t, wet = Math.abs(x - riverX(z)) < RIVER_W * 0.7;
      if (wet && run < 0) run = s;
      if ((!wet || s + 1 > L) && run >= 0) {
        const s0 = Math.max(0, run - 3), s1 = Math.min(L, s + 3);
        LOW_BRIDGES.push({ ax: ax + (bx - ax) * s0 / L, az: az + (bz - az) * s0 / L, bx: ax + (bx - ax) * s1 / L, bz: az + (bz - az) * s1 / L, w: r.w + 1, h: 1.1 });
        run = -1;
      }
    }
  }
}
export function lowBridgeAt(x: number, z: number): number | null {
  for (const b of LOW_BRIDGES) if (segDist(x, z, b.ax, b.az, b.bx, b.bz).d < b.w / 2) return b.h;
  return null;
}
/** Begehbarer Boden unter einer Figur in Höhe y (Brücke nur, wenn man von oben kommt) */
export function groundAt(x: number, z: number, y = 999): number {
  let g = heightAt(x, z);
  const b = bridgeDeck(x, z); if (b !== null && y > b - 1.5) g = Math.max(g, b);
  const l = lowBridgeAt(x, z); if (l !== null && y > l - 1.5) g = Math.max(g, l);
  return g;
}
export const isWater = (x: number, z: number) => Math.abs(x - riverX(z)) < RIVER_W * 0.45;

/** Abstand zur nächsten Straße (für Farbe des Bodens, Bebauung, Fahrgefühl) */
export function roadDist(x: number, z: number): { d: number; road: Road | null } {
  let best = Infinity, road: Road | null = null;
  for (const r of ROADS) for (let i = 1; i < r.pts.length; i++) {
    const s = segDist(x, z, r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1]).d - r.w / 2;
    if (s < best) { best = s; road = r; }
  }
  return { d: best, road };
}

/** Kleiner, wiederholbarer Zufall */
export function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
