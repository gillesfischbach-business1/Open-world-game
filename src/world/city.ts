import { PBRMaterial, Color3, PhysicsAggregate, PhysicsShapeType, type Mesh, type Scene } from '@babylonjs/core';
import earcut from 'earcut';
import { GeoBuilder } from './geo';
import { buildWindowDetail, type WindowSpot } from './facade';
import { buildFurnace, isFurnace } from './furnace';
import { rng, pip, type Flat, type WorldData, type BuildingExt } from './data';
import type { Materials } from './materials';

type H = (x: number, z: number) => number;

/* ------------------------------------------------------------------ Straßen + Gehwege */

/** Kreuzungspunkte: Enden von Straßenabschnitten, die mit anderen zusammentreffen (Schlüssel auf 0,5 m gerundet) */
export function roadJunctions(w: WorldData) {
  const map = new Map<string, { x: number; z: number; deg: number; hw: number; dirs: number[] }>();
  const key = (x: number, z: number) => Math.round(x * 2) + ',' + Math.round(z * 2);
  for (const r of w.roads) {
    if (r.tu || r.p.length < 6) continue;
    const n = r.p.length / 3;
    for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
      const x = r.p[i * 3], z = r.p[i * 3 + 1], k = key(x, z);
      let e = map.get(k); if (!e) map.set(k, e = { x, z, deg: 0, hw: 0, dirs: [] });
      e.deg++; e.hw = Math.max(e.hw, Math.max(2.2, r.hw)); e.dirs.push(Math.atan2(r.p[j * 3] - x, r.p[j * 3 + 1] - z));
    }
  }
  return { map, key };
}

export function buildRoads(w: WorldData, scene: Scene, mats: Materials, height: H, detail = 2): Mesh[] {
  const road = new GeoBuilder(), walk = new GeoBuilder(), line = new GeoBuilder(), curb = new GeoBuilder(), deck = new GeoBuilder();
  const { map: J } = roadJunctions(w);
  // große Kreuzungen (≥ 3 Abschnitte): dort enden Gehwege und Markierungen
  const big = [...J.values()].filter(j => j.deg >= 3);
  const grid = new Map<string, typeof big>(), gk = (x: number, z: number) => Math.floor(x / 32) + ',' + Math.floor(z / 32);
  for (const j of big) { const k = gk(j.x, j.z); (grid.get(k) ?? grid.set(k, []).get(k)!).push(j); }
  const nearJunction = (x: number, z: number, extra: number) => {
    const gx = Math.floor(x / 32), gz = Math.floor(z / 32);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const j of grid.get((gx + i) + ',' + (gz + k)) ?? []) if (Math.hypot(j.x - x, j.z - z) < j.hw + extra) return true;
    return false;
  };
  // runde Asphaltfläche (Fächer mit gemeinsamem Mittelpunkt): schließt Lücken an Knicken, Kreuzungen und Enden
  const N = detail === 0 ? 8 : 12;
  const fan = (cx: number, cz: number, off: number, rad: number) => {
    const c = road.vert(cx, height(cx, cz) + off + 0.06, cz, 0, 1, 0, cx, cz), ring: number[] = [];
    for (let i = 0; i <= N; i++) { const t = (i / N) * Math.PI * 2, x = cx + Math.cos(t) * rad, z = cz + Math.sin(t) * rad; ring.push(road.vert(x, height(x, z) + off + 0.06, z, 0, 1, 0, x, z)); }
    for (let i = 0; i < N; i++) road.tri(c, ring[i + 1], ring[i]); // Mitte → t1 → t0 zeigt nach oben
  };
  for (const j of J.values()) {
    if (j.deg === 2) { let d = Math.abs(j.dirs[0] - j.dirs[1]); if (d > Math.PI) d = 2 * Math.PI - d; if (Math.abs(Math.PI - d) < 0.08) continue; } // gerade Fortsetzung
    fan(j.x, j.z, 0, j.hw);
  }
  for (const r of w.roads) {
    if (r.tu) continue;
    const pts: number[][] = [];
    for (let i = 0; i + 2 < r.p.length; i += 3) pts.push([r.p[i], r.p[i + 1], r.p[i + 2] || 0]);
    if (pts.length < 2) continue;
    const hw = Math.max(2.2, r.hw);
    const sides = r.sw ?? (r.t === 'n' || r.t === 'p' || r.t === 's' ? 0 : 3), SW = 2.4, KERB = 0.14;
    const lanes = typeof r.ln === 'number' ? r.ln : 2, marked = r.mk ?? (r.t !== 's' ? 1 : 0);
    // Knicke innerhalb des Abschnitts
    for (let k = 1; k < pts.length - 1; k++) {
      const [px, pz] = pts[k - 1], [cx, cz, co] = pts[k], [qx, qz] = pts[k + 1];
      let da = Math.abs(Math.atan2(qx - cx, qz - cz) - Math.atan2(cx - px, cz - pz)); if (da > Math.PI) da = 2 * Math.PI - da;
      if (da > 0.08) fan(cx, cz, co, hw);
    }
    let acc = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az, ao] = pts[k], [bx, bz, bo] = pts[k + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      const ya = height(ax, az) + ao + 0.06, yb = height(bx, bz) + bo + 0.06;
      const P = (s: number, o: number, dy: number) => { const f = s / L; return [ax + (bx - ax) * f + nx * o, ya + (yb - ya) * f + dy, az + (bz - az) * f + nz * o]; };
      // Fahrbahn: UV = Weltkoordinaten, damit sich Fahrbahn und runde Flächen nahtlos decken
      const q = [P(0, -hw, 0), P(L, -hw, 0), P(L, hw, 0), P(0, hw, 0)];
      road.quadUp(q, q.map(v => [v[0], v[2]]));
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, atJ = nearJunction(mx, mz, SW + 0.4);
      // Gehwege (14 cm hoch) mit Bordstein – nicht über Kreuzungen
      if (sides && !atJ && !r.br) for (const s of [1, -1]) {
        if (!(sides & (s > 0 ? 1 : 2))) continue;
        const o0 = s * hw, o1 = s * (hw + SW);
        const top = [P(0, o0, KERB), P(L, o0, KERB), P(L, o1, KERB), P(0, o1, KERB)];
        walk.quadUp(top, top.map(v => [v[0], v[2]]));
        // Bordsteinkante zur Fahrbahn hin
        const f = [P(0, o0, 0), P(L, o0, 0), P(L, o0, KERB), P(0, o0, KERB)], uv = [[acc, 0], [acc + L, 0], [acc + L, KERB], [acc, KERB]];
        if (s > 0) curb.quad(f, uv); else curb.quad([f[1], f[0], f[3], f[2]], [uv[1], uv[0], uv[3], uv[2]]);
        const fo = [P(0, o1, -0.25), P(L, o1, -0.25), P(L, o1, KERB), P(0, o1, KERB)];   // Außenkante (zum Gelände)
        if (s < 0) curb.quad(fo, uv); else curb.quad([fo[1], fo[0], fo[3], fo[2]], [uv[1], uv[0], uv[3], uv[2]]);
      }
      // Brücke: Fahrbahnplatte mit Brüstung
      if (r.br && (ao > 0.5 || bo > 0.5)) for (const s of [1, -1]) {
        const o = s * hw, o2 = s * (hw + 0.35);
        const outer = [P(0, o2, -1.0), P(L, o2, -1.0), P(L, o2, 1.0), P(0, o2, 1.0)], inner = [P(0, o, 0), P(L, o, 0), P(L, o, 1.0), P(0, o, 1.0)];
        const uv = [[acc, 0], [acc + L, 0], [acc + L, 2], [acc, 2]];
        if (s > 0) { deck.quad([outer[1], outer[0], outer[3], outer[2]], uv); deck.quad(inner, uv); } else { deck.quad(outer, uv); deck.quad([inner[1], inner[0], inner[3], inner[2]], uv); }
        deck.quadUp([P(0, o, 1.0), P(L, o, 1.0), P(L, o2, 1.0), P(0, o2, 1.0)], [[0, 0], [L, 0], [L, 0.35], [0, 0.35]]);
        if (s > 0) deck.quadDown([P(0, -hw - 0.35, -1.0), P(L, -hw - 0.35, -1.0), P(L, hw + 0.35, -1.0), P(0, hw + 0.35, -1.0)], [[0, 0], [L, 0], [L, 1], [0, 1]]);
      }
      // Markierungen (nur auf markierten Straßen, nicht in Kreuzungen): Strichmuster läuft über Abschnitte durch (3 m Strich, 6 m Lücke)
      if (marked && !nearJunction(mx, mz, 1)) {
        const stripe = (o: number, s0: number, s1: number, w2: number) => line.quadUp([P(s0, o - w2, 0.012), P(s1, o - w2, 0.012), P(s1, o + w2, 0.012), P(s0, o + w2, 0.012)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        const dashed = (o: number) => { for (let d = Math.floor(acc / 9) * 9; d < acc + L; d += 9) { const s0 = Math.max(0, d - acc), s1 = Math.min(L, d + 3 - acc); if (s1 > s0 + 0.05) stripe(o, s0, s1, 0.07); } };
        if (!r.ow && lanes >= 2) dashed(0);
        if (r.ow && lanes >= 2) for (let i = 1; i < lanes; i++) dashed(-hw + (2 * hw * i) / lanes);
        if (!sides) { stripe(hw - 0.3, 0, L, 0.06); stripe(-hw + 0.3, 0, L, 0.06); } // Randlinien außerorts
      }
      acc += L;
    }
  }
  // Fußgängerüberwege (OSM „crossing“): rote Fläche mit weißen Zebrastreifen, wie in Belval
  const redB = new GeoBuilder();
  for (const [cx, cz] of w.osm.pts.crossing || []) {
    let best = 1e9, dx = 1, dz = 0, hw = 3, off = 0;
    for (const r of w.roads) { if (r.tu || r.br) continue; for (let i = 0; i + 5 < r.p.length; i += 3) { const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 3], bz = r.p[i + 4], L2 = (bx - ax) ** 2 + (bz - az) ** 2; if (L2 < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((cx - ax) * (bx - ax) + (cz - az) * (bz - az)) / L2)), px = ax + (bx - ax) * t, pz = az + (bz - az) * t, d = Math.hypot(cx - px, cz - pz);
      if (d < best) { best = d; const L = Math.sqrt(L2); dx = (bx - ax) / L; dz = (bz - az) / L; hw = Math.max(2.2, r.hw); off = r.p[i + 2] || 0; } } }
    if (best > 4) continue;
    const nx = -dz, nz = dx, y = height(cx, cz) + off + 0.075, P = (a: number, b: number, dy = 0) => [cx + dx * a + nx * b, y + dy, cz + dz * a + nz * b];
    redB.quadUp([P(-2.2, -hw), P(2.2, -hw), P(2.2, hw), P(-2.2, hw)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    for (let b = -hw + 0.3; b + 0.5 <= hw - 0.2; b += 1) line.quadUp([P(-1.6, b, 0.004), P(1.6, b, 0.004), P(1.6, b + 0.5, 0.004), P(-1.6, b + 0.5, 0.004)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  const redMat = new PBRMaterial('rot_markierung', scene); redMat.albedoColor = new Color3(0.62, 0.16, 0.12); redMat.roughness = 0.75; redMat.metallic = 0;
  const lineMat = new PBRMaterial('markierung', scene); lineMat.albedoColor = new Color3(0.7, 0.7, 0.67); lineMat.roughness = 0.75; lineMat.metallic = 0;
  const curbMat = new PBRMaterial('bordstein', scene); curbMat.albedoColor = new Color3(0.7, 0.7, 0.68); curbMat.roughness = 0.85; curbMat.metallic = 0;
  const roadM = road.build('strassen', scene, mats.get('asphalt')), walkM = walk.build('gehwege', scene, mats.get('paving'));
  const out = [roadM, walkM, line.build('markierung', scene, lineMat), redB.build('ueberwege', scene, redMat), curb.build('bordstein', scene, curbMat)].filter(Boolean) as Mesh[];
  for (const m of out) { m.receiveShadows = true; (m.material as PBRMaterial).zOffset = m === roadM || m.name === 'bordstein' ? -1 : -2; }
  const deckM = deck.build('bruecken', scene, mats.get('concrete')); if (deckM) { deckM.receiveShadows = true; out.push(deckM); new PhysicsAggregate(deckM, PhysicsShapeType.MESH, { mass: 0 }, scene); }
  // Kollision: Fahrbahn und Gehweg als Boden
  for (const m of [roadM, walkM]) if (m) new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0, friction: 0.9 }, scene);
  return out;
}

/* ------------------------------------------------------------------ Gebäude */
const HOUSE_TINTS = [new Color3(0.97, 0.96, 0.92), new Color3(0.93, 0.89, 0.8), new Color3(0.86, 0.86, 0.84), new Color3(0.95, 0.88, 0.76),
  new Color3(0.84, 0.88, 0.86), new Color3(0.92, 0.84, 0.78), new Color3(0.78, 0.76, 0.72)]; // weiß, creme, grau, sand, salbei, apricot, steingrau (Luxemburger Putzfassaden)
const styleOf = (name: string, h: number, r: () => number, e?: BuildingExt) => {
  if (/Haut fourneau|Möllerei/i.test(name)) return 'rust';
  if (/Rockhal/i.test(name)) return 'hall';                                                      // hellgrauer, fast fensterloser Block mit Glasband unten (Mapillary-Fotos)
  if (/Maison du Savoir/i.test(name)) return 'facade';                                           // dunkles Gitter-Hochhaus (Fotos)
  if (/Terres Rouges/i.test(name) || /^#?(c01c28|red|darkred)$/i.test(e?.c || '')) return 'red';
  if (/Plaza|Innovation|Sciences|Université/i.test(name)) return 'office';                       // helle Stein-/Glasfassaden (Fotos)
  if (/Halle|Massenoire/i.test(name)) return 'brick';
  const k = e?.k || '';
  if (e?.rf && e.rf !== 'flat') return 'house';                                                  // Wohnhäuser der Nachbarorte: Putz mit Satteldach
  if (/^(industrial|warehouse|hangar|manufacture)$/.test(k)) return r() < 0.6 ? 'metal' : 'concrete';
  if (/^(garage|garages|shed|carport|hut)$/.test(k)) return 'house';
  if (/^(house|detached|semidetached_house|terrace|residential)$/.test(k) && h < 12) return 'house';
  // Belval: neue Bürohäuser meist helle Steinfassade mit großen Fensterbändern (Straßenfotos)
  if (h > 14) { const v = r(); return v < 0.78 ? 'office' : v < 0.92 ? 'concrete' : 'brick'; }
  return r() < 0.65 ? 'plaster' : 'brick';
};
/** Bahnhofsdach: flache, große Dachplatte (Unterseite + Oberseite + 70-cm-Blende) auf Stützen im 14-m-Raster */
function vaultOver(ring: number[], base: number, hRaw: number, posts: GeoBuilder, roof: GeoBuilder, free: (x: number, z: number) => boolean) {
  const n = ring.length / 2, top = base + Math.min(Math.max(hRaw, 6.5), 9), tri = earcut(ring), T = 0.7;
  for (const [y, ny] of [[top, 1], [top - T, -1]] as const) {
    const b0 = roof.count; for (let i = 0; i < n; i++) roof.vert(ring[2 * i], y, ring[2 * i + 1], 0, ny, 0, ring[2 * i] * 0.25, ring[2 * i + 1] * 0.25);
    for (let i = 0; i < tri.length; i += 3) roof.tri(b0 + tri[i], b0 + tri[i + 1], b0 + tri[i + 2]);
  }
  for (let i = 0; i < n; i++) { const ax = ring[2 * i], az = ring[2 * i + 1], bx = ring[(2 * i + 2) % ring.length], bz = ring[(2 * i + 3) % ring.length], L = Math.hypot(bx - ax, bz - az);
    roof.quad([[ax, top - T, az], [bx, top - T, bz], [bx, top, bz], [ax, top, az]], [[0, 0], [L * 0.25, 0], [L * 0.25, T * 0.25], [0, T * 0.25]]); }
  const post = (x: number, z: number) => { const d = 0.22, c = [[x - d, z - d], [x + d, z - d], [x + d, z + d], [x - d, z + d]];
    for (let k = 0; k < 4; k++) { const [px, pz] = c[k], [qx, qz] = c[(k + 1) % 4]; posts.quad([[px, base - 0.3, pz], [qx, base - 0.3, qz], [qx, top - T, qz], [px, top - T, pz]], [[0, 0], [0.45, 0], [0.45, top - base], [0, top - base]]); } };
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < n; i++) { x0 = Math.min(x0, ring[2 * i]); x1 = Math.max(x1, ring[2 * i]); z0 = Math.min(z0, ring[2 * i + 1]); z1 = Math.max(z1, ring[2 * i + 1]); }
  for (let x = x0 + 7; x < x1; x += 14) for (let z = z0 + 7; z < z1; z += 14) if (pip(x, z, ring) && free(x, z)) post(x, z);
}
/** offene Bahnsteigdächer (Belval-Université) */
export const isCanopy = (name: string) => /^Belval-Université$|^Gare |Bahnsteig/i.test(name || '');
const area2 = (f: Flat) => { let a = 0; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += (f[j] - f[i]) * (f[j + 1] + f[i + 1]); return a; };

/** Satteldach-Achsen: First entlang der Längsseite des kleinsten umschließenden Rechtecks */
function ridgeFrame(ring: Flat) {
  const n = ring.length / 2; let best = Infinity, out = { ux: 1, uz: 0, vm: 0, half: 1, fill: 1 };
  for (let i = 0; i < n; i++) {
    let ux = ring[(2 * i + 2) % ring.length] - ring[2 * i], uz = ring[(2 * i + 3) % ring.length] - ring[2 * i + 1]; const L = Math.hypot(ux, uz); if (L < 0.5) continue; ux /= L; uz /= L;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let k = 0; k < n; k++) { const x = ring[2 * k], z = ring[2 * k + 1], a = x * ux + z * uz, b = -x * uz + z * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const A = (a1 - a0) * (b1 - b0); if (A >= best) continue; best = A;
    out = (a1 - a0) >= (b1 - b0) ? { ux, uz, vm: (b0 + b1) / 2, half: (b1 - b0) / 2, fill: 0 } : { ux: -uz, uz: ux, vm: -(a0 + a1) / 2, half: (a1 - a0) / 2, fill: 0 };
  }
  out.fill = Math.abs(area2(ring)) / 2 / Math.max(1e-6, best);
  return out;
}
/** Polygon an einer Halbebene abschneiden (Sutherland–Hodgman); keep(p) ≥ 0 bleibt */
function clipHalf(poly: number[][], side: (p: number[]) => number) {
  const out: number[][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

/**
 * detail: 0 = schlicht (schwache Handys), 1 = Brüstungen + Dachaufbauten, 2 = + Gesimse, Geschossbänder, Fensterrahmen in der Nähe,
 * 3 = wie 2 mit großer Sichtweite (Cloud-Grafikkarte)
 */
/** Türöffnung in einer Außenwand (Mitte am Boden auf der Wandlinie, Breite, Höhe über Gelände) */
export interface DoorCut { x: number; z: number; w: number; h: number; }

/** skip: Gebäude-IDs, die durch echte 3D-Gebäude (world/lod2.ts) ersetzt sind */
export function buildBuildings(w: WorldData, scene: Scene, mats: Materials, height: H, detail = 2, doors: DoorCut[] = [], skip?: Set<string>): Mesh[] {
  const r = rng(2020), walls = new Map<string, GeoBuilder>(), roof = new GeoBuilder(), tiles = new GeoBuilder(), glass = new GeoBuilder(), frame = new GeoBuilder(), posts = new GeoBuilder(), units = new GeoBuilder();
  const winSpots: WindowSpot[] = []; const furnaces: Array<[number[], number]> = []; const vault = new GeoBuilder(), canopy = new GeoBuilder();
  const tints = [new Color3(1, 1, 1), new Color3(0.95, 0.9, 0.82), new Color3(0.85, 0.88, 0.92), new Color3(0.96, 0.86, 0.78), new Color3(0.82, 0.86, 0.8)];
  // Stützen nicht auf die Gleise stellen (Abstand ≥ 2,6 m zur Gleisachse)
  const clearOfRail = (x: number, z: number) => !w.rail.some(r => { for (let i = 0; i + 4 < r.p.length; i += 3) { const ax = r.p[i], az = r.p[i + 1], dx = r.p[i + 3] - ax, dz = r.p[i + 4] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); if (Math.hypot(ax + dx * t - x, az + dz * t - z) < 2.6) return true; } return false; });
  const bInfo: Array<{ ring: Flat; st: string; ground: number; mh: number }> = [];
  const wallsFor = (key: string) => { let g = walls.get(key); if (!g) { g = new GeoBuilder(); walls.set(key, g); } return g; };
  for (const b of w.B) {
    const [, name, hRaw, ring] = b, e: BuildingExt = (b[4] as BuildingExt) || {};
    if (!ring || ring.length < 6 || e.skip || skip?.has(b[0])) continue;
    let ground = 1e9; for (let i = 0; i < ring.length; i += 2) ground = Math.min(ground, height(ring[i], ring[i + 1]));
    if (isFurnace(name)) { furnaces.push([ring, ground]); continue; } // eigene Anlage statt Klotz (world/furnace.ts)
    if (isCanopy(name)) { vaultOver(ring, ground, hRaw, posts, vault, clearOfRail); continue; } // Bahnhof: gewölbtes Dach auf Stützen
    const holes = (e.h || []).filter(h => h.length >= 6), rings = [ring, ...holes];
    const inside = (x: number, z: number) => pip(x, z, ring) && !holes.some(h => pip(x, z, h));
    const mh = e.mh || 0, base = ground + mh, wallBottom = mh > 0.1 ? base : ground - 1;
    // offenes Dach (Tankstelle, Unterstand, Fahrradständer): Platte auf Stützen
    if (e.k === 'roof') {
      const top = ground + Math.max(2.6, Math.min(hRaw, 6)), tri = earcut(ring), b0 = canopy.count, n = ring.length / 2;
      for (let i = 0; i < n; i++) canopy.vert(ring[2 * i], top, ring[2 * i + 1], 0, 1, 0, ring[2 * i], ring[2 * i + 1]);
      for (let i = 0; i < tri.length; i += 3) canopy.tri(b0 + tri[i], b0 + tri[i + 1], b0 + tri[i + 2]);
      for (let i = 0; i < n; i++) { const x = ring[2 * i], z = ring[2 * i + 1], d = 0.12; posts.box(x - d, ground - 0.2, z - d, x + d, top, z + d); }
      continue;
    }
    const st = styleOf(name, hRaw, r, e);
    bInfo.push({ ring, st, ground, mh });
    const gable = e.rf && e.rf !== 'flat' && !holes.length ? ridgeFrame(ring) : null;
    const pitched = gable && gable.fill > 0.55 && gable.half > 1.2 ? gable : null;
    const rise = pitched ? Math.min(pitched.half * Math.tan(0.66), 5.5) : 0;
    const eave = ground + Math.max(2.4, (e.hr && pitched ? hRaw - rise : hRaw));
    const hgt = eave - base; if (hgt < 0.8) continue;
    const top = eave;
    const vOf = (x: number, z: number) => pitched ? -x * pitched.uz + z * pitched.ux : 0;
    const roofY = (x: number, z: number) => pitched ? top + rise * (1 - Math.abs(vOf(x, z) - pitched.vm) / pitched.half) : top;
    const key = st + (st === 'plaster' ? Math.floor(r() * tints.length) : st === 'house' ? Math.floor(r() * HOUSE_TINTS.length) : '');
    const g = wallsFor(key);
    const floorH = st === 'house' ? 2.9 : 3.2;
    let u0 = 0;
    for (const rg of rings) {
      // Firstpunkte in die Wand einfügen (Giebel: Wandoberkante folgt dem Dach)
      let pts: number[][] = []; for (let i = 0; i < rg.length; i += 2) pts.push([rg[i], rg[i + 1]]);
      if (pitched) { const ins: number[][] = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; ins.push(a); const va = vOf(a[0], a[1]) - pitched.vm, vc = vOf(c[0], c[1]) - pitched.vm; if (va * vc < 0) { const t = va / (va - vc); ins.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]); } } pts = ins; }
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
        // Außennormale (bei Innenhöfen zeigt sie in den Hof)
        let nx = -(bz - az) / L, nz = (bx - ax) / L; if (inside((ax + bx) / 2 + nx * 0.15, (az + bz) / 2 + nz * 0.15)) { nx = -nx; nz = -nz; }
        const par = !pitched && detail >= 1 && st !== 'rust' ? 0.9 : 0; // Dachbrüstung (nur Flachdach)
        const ta = pitched ? roofY(ax, az) : top + par, tb = pitched ? roofY(bx, bz) : top + par;
        const wq = [[ax, wallBottom, az], [bx, wallBottom, bz], [bx, tb, bz], [ax, ta, az]], uvq = [[u0, wallBottom - base], [u0 + L, wallBottom - base], [u0 + L, tb - base], [u0, ta - base]];
        // Reihenfolge so wählen, dass die Fläche nach außen zeigt
        const outward = -(bz - az) * nx + (bx - ax) * nz > 0; // (Kante × oben) zeigt nach außen?
        // Türöffnung auf dieser Kante? Dann die Wand in links / rechts / Sturz teilen
        let cut: [number, number, number] | null = null;
        for (const d of doors) {
          const sd = ((d.x - ax) * (bx - ax) + (d.z - az) * (bz - az)) / L, off = Math.abs((d.x - ax) * nx + (d.z - az) * nz);
          if (off < 0.5 && sd > d.w / 2 + 0.1 && sd < L - d.w / 2 - 0.1) cut = [sd - d.w / 2, sd + d.w / 2, height(d.x, d.z) + d.h];
        }
        const part = (s0: number, s1: number, y0: number, y1a: number | null) => {
          const p0 = [ax + (bx - ax) * s0 / L, az + (bz - az) * s0 / L], p1 = [ax + (bx - ax) * s1 / L, az + (bz - az) * s1 / L];
          const t0 = y1a ?? ta + (tb - ta) * s0 / L, t1 = y1a ?? ta + (tb - ta) * s1 / L;
          const q = [[p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], t1, p1[1]], [p0[0], t0, p0[1]]], uv = [[u0 + s0, y0 - base], [u0 + s1, y0 - base], [u0 + s1, t1 - base], [u0 + s0, t0 - base]];
          if (outward) g.quad(q, uv); else g.quad([q[1], q[0], q[3], q[2]], [uv[1], uv[0], uv[3], uv[2]]);
        };
        if (cut) {
          part(0, cut[0], wallBottom, null); part(cut[1], L, wallBottom, null);
          const p0 = [ax + (bx - ax) * cut[0] / L, az + (bz - az) * cut[0] / L], p1 = [ax + (bx - ax) * cut[1] / L, az + (bz - az) * cut[1] / L];
          const t0 = ta + (tb - ta) * cut[0] / L, t1 = ta + (tb - ta) * cut[1] / L, y = cut[2];
          const q = [[p0[0], y, p0[1]], [p1[0], y, p1[1]], [p1[0], t1, p1[1]], [p0[0], t0, p0[1]]], uv = [[u0 + cut[0], y - base], [u0 + cut[1], y - base], [u0 + cut[1], t1 - base], [u0 + cut[0], t0 - base]];
          if (outward) g.quad(q, uv); else g.quad([q[1], q[0], q[3], q[2]], [uv[1], uv[0], uv[3], uv[2]]);
        } else if (outward) g.quad(wq, uvq); else g.quad([wq[1], wq[0], wq[3], wq[2]], [uvq[1], uvq[0], uvq[3], uvq[2]]);
        const at = (sv: number, y: number, d: number) => [ax + (bx - ax) * sv / L + nx * d, y, az + (bz - az) * sv / L + nz * d];
        const vface = (gb: GeoBuilder, y0: number, y1: number, d: number, outwardFace = true) => {
          const q = [at(0, y0, d), at(L, y0, d), at(L, y1, d), at(0, y1, d)], uv = [[u0, y0 - base], [u0 + L, y0 - base], [u0 + L, y1 - base], [u0, y1 - base]];
          if (outward === outwardFace) gb.quad(q, uv); else gb.quad([q[1], q[0], q[3], q[2]], [uv[1], uv[0], uv[3], uv[2]]);
        };
        const hface = (gb: GeoBuilder, y: number, d0: number, d1: number, upward: boolean) => {
          const q = [at(0, y, d0), at(L, y, d0), at(L, y, d1), at(0, y, d1)], uv = [[u0, d0], [u0 + L, d0], [u0 + L, d1], [u0, d1]];
          if (upward) gb.quadUp(q, uv); else gb.quadDown(q, uv);
        };
        if (par) { vface(g, top, top + par, -0.25, false); hface(roof, top + par, 0, -0.25, true); }
        if (detail >= 2 && st !== 'rust' && st !== 'house' && st !== 'metal') {
          if (hgt > 7) { vface(g, top - 0.5, top - 0.15, 0.28); hface(g, top - 0.15, 0, 0.28, true); hface(g, top - 0.5, 0, 0.28, false); } // Gesims
          if (st === 'facade' || st === 'concrete' || st === 'office') for (let y = base + 3.2; y < top - 1.5; y += 3.2) { // Geschossbänder
            vface(g, y - 0.12, y + 0.08, 0.06); hface(g, y + 0.08, 0, 0.06, true); hface(g, y - 0.12, 0, 0.06, false);
          }
        }
        // Fenster: je Geschoss und Achse eine Glasscheibe mit Fensterbank; Erdgeschoss von Büros als hohe Schaufensterzone
        const pitch = st === 'house' ? 3.4 : 3.2;
        if (st !== 'rust' && L > (st === 'house' ? 2.2 : 3)) {
          const floors = Math.max(st === 'house' ? 1 : 0, Math.floor((hgt - (st === 'house' ? 0.4 : 1)) / floorH)), bays = Math.max(1, Math.floor(L / pitch)), off = (L - bays * pitch) / 2;
          const shop = (st === 'office' || st === 'red' || st === 'facade') && mh < 0.1 && hgt > 9;
          for (let f = 0; f < floors; f++) for (let k = 0; k < bays; k++) {
            if (st === 'hall' && f > 0) continue; // Halle: nur das durchgehende Glasband unten
            if (st === 'metal' && (f > 0 || r() < 0.7)) continue; // Industrie: wenige Fenster
            if (st === 'house' && L < 4 && f === 0 && k === 0 && r() < 0.5) continue;
            const band = st === 'office' || st === 'red', hall = st === 'hall', house = st === 'house';
            let s0 = off + k * pitch + (hall ? 0.05 : band ? 0.35 : house ? 1.1 : 0.85), s1 = s0 + (hall ? 3.1 : band ? 2.5 : house ? 1.2 : 1.5);
            let y0 = base + f * floorH + (f === 0 ? (house ? 0.95 : 0.6) : band ? 0.5 : 0.9), y1 = y0 + (f === 0 ? (house ? 1.4 : 2.2) : band ? 2.3 : house ? 1.35 : 1.7);
            if (shop && f === 0) { s0 = off + k * pitch + 0.15; s1 = s0 + pitch - 0.3; y0 = base + 0.15; y1 = base + 3.9; } // Schaufenster / Eingangshallen
            if (shop && f === 1) continue; // Erdgeschoss ist doppelt hoch
            if (y1 > (pitched ? Math.min(ta, tb) : top) - 0.3) continue;
            if (cut && f === 0 && s1 > cut[0] - 7 && s0 < cut[1] + 7) continue; // Laden mit eigener Front (Café): keine Wohnungsfenster davor
            const pt = (s: number, y: number, d: number) => [ax + (bx - ax) * s / L + nx * d, y, az + (bz - az) * s / L + nz * d];
            const gq = [pt(s0, y0, 0.03), pt(s1, y0, 0.03), pt(s1, y1, 0.03), pt(s0, y1, 0.03)];
            if (outward) glass.quad(gq, [[0, 0], [1, 0], [1, 1], [0, 1]]); else glass.quad([gq[1], gq[0], gq[3], gq[2]], [[1, 0], [0, 0], [0, 1], [1, 1]]);
            if (!(shop && f === 0)) { // Fensterbank
              const fb = [pt(s0 - 0.08, y0 - 0.06, 0.12), pt(s1 + 0.08, y0 - 0.06, 0.12), pt(s1 + 0.08, y0, 0.12), pt(s0 - 0.08, y0, 0.12)];
              if (outward) frame.quad(fb, [[0, 0], [1, 0], [1, 1], [0, 1]]); else frame.quad([fb[1], fb[0], fb[3], fb[2]], [[1, 0], [0, 0], [0, 1], [1, 1]]);
            }
            if (detail >= 2) { const c = pt((s0 + s1) / 2, (y0 + y1) / 2, 0.03); winSpots.push({ x: c[0], y: c[1], z: c[2], yaw: Math.atan2(nx, nz), w: s1 - s0, h: y1 - y0, k: house || st === 'plaster' || st === 'brick' ? 0 : 1 }); }
          }
        }
        u0 += L;
      }
    }
    const A = Math.abs(area2(ring)) / 2;
    if (pitched) {
      // Satteldach mit 40 cm Überstand: zwei Dachflächen, am First geteilt
      const n = ring.length / 2; let ccw = area2(ring) > 0; const pts: number[][] = [];
      for (let i = 0; i < n; i++) pts.push([ring[2 * i], ring[2 * i + 1]]);
      // Überstand: Ecken entlang der Winkelhalbierenden nach außen schieben
      const OV = 0.4, grown: number[][] = [];
      for (let i = 0; i < n; i++) {
        const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
        const e1 = [p1[0] - p0[0], p1[1] - p0[1]], e2 = [p2[0] - p1[0], p2[1] - p1[1]], l1 = Math.hypot(e1[0], e1[1]) || 1, l2 = Math.hypot(e2[0], e2[1]) || 1;
        let n1 = [e1[1] / l1, -e1[0] / l1], n2 = [e2[1] / l2, -e2[0] / l2];
        if (!ccw) { n1 = [-n1[0], -n1[1]]; n2 = [-n2[0], -n2[1]]; }
        let mx = n1[0] + n2[0], mz = n1[1] + n2[1]; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
        const k = OV / Math.max(0.35, mx * n1[0] + mz * n1[1]);
        grown.push([p1[0] + mx * k, p1[1] + mz * k]);
      }
      // Probe: wächst der Ring wirklich? sonst Richtung umdrehen
      if (Math.abs(area2(grown.flat())) < Math.abs(area2(ring))) { ccw = !ccw; for (let i = 0; i < n; i++) { grown[i][0] = 2 * pts[i][0] - grown[i][0]; grown[i][1] = 2 * pts[i][1] - grown[i][1]; } }
      for (const s of [1, -1]) {
        const half = clipHalf(grown, p => s * (vOf(p[0], p[1]) - pitched.vm)); if (half.length < 3) continue;
        const f = half.flat(), tri = earcut(f), b0 = tiles.count;
        for (const [x, z] of half) tiles.vert(x, roofY(x, z), z, 0, 1, 0, (x * pitched.ux + z * pitched.uz), vOf(x, z) * 1.25);
        const Pp = tiles.pos;
        for (let i = 0; i < tri.length; i += 3) { const a = b0 + tri[i], bb = b0 + tri[i + 1], d = b0 + tri[i + 2];
          const ny = (Pp[3 * bb + 2] - Pp[3 * a + 2]) * (Pp[3 * d] - Pp[3 * a]) - (Pp[3 * bb] - Pp[3 * a]) * (Pp[3 * d + 2] - Pp[3 * a + 2]);
          if (ny >= 0) tiles.tri(a, bb, d); else tiles.tri(a, d, bb); }
      }
    } else {
      // Flachdach mit Innenhöfen
      const flatC = [...ring], holeIdx: number[] = []; for (const h of holes) { holeIdx.push(flatC.length / 2); flatC.push(...h); }
      const tri = earcut(flatC, holeIdx.length ? holeIdx : undefined), b0 = roof.count;
      for (let i = 0; i < flatC.length; i += 2) roof.vert(flatC[i], top, flatC[i + 1], 0, 1, 0, flatC[i], flatC[i + 1]);
      for (let i = 0; i < tri.length; i += 3) roof.tri(b0 + tri[i], b0 + tri[i + 1], b0 + tri[i + 2]);
      // Technik auf dem Flachdach (Lüftung, Aufzug) – nur größere Dächer
      if (detail >= 1 && A > 150) {
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]); }
        for (let k = 0, want = Math.min(3, 1 + Math.floor(A / 600)), tries = 0; k < want && tries < 20; tries++) {
          const sx = 1.4 + r() * 1.8, sz = 1.2 + r() * 1.4, sy = 0.9 + r() * 1.1, cx = x0 + r() * (x1 - x0), cz = z0 + r() * (z1 - z0);
          if (![[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, c]) => inside(cx + a * (sx / 2 + 0.6), cz + c * (sz / 2 + 0.6)))) continue;
          units.box(cx - sx / 2, top, cz - sz / 2, cx + sx / 2, top + sy, cz + sz / 2); k++;
        }
      }
    }
  }
  // Hauseingänge an den OSM-Eingangspunkten: Holztür (Wohnhaus) bzw. Glastür mit dunklem Rahmen (Büro, Laden)
  const doorG = new GeoBuilder(), doorF = new GeoBuilder();
  for (const [ex, ez] of w.osm.pts.entrance || []) {
    let best = 1.3, hit: { ax: number; az: number; bx: number; bz: number; L: number; t: number; st: string; ring: Flat } | null = null;
    for (const b of bInfo) {
      if (b.mh > 0.1) continue; const rg = b.ring, n = rg.length / 2;
      for (let i = 0; i < n; i++) { const ax = rg[2 * i], az = rg[2 * i + 1], bx = rg[(2 * i + 2) % rg.length], bz = rg[(2 * i + 3) % rg.length], L = Math.hypot(bx - ax, bz - az); if (L < 2.4) continue;
        const t = Math.max(0.9, Math.min(L - 0.9, ((ex - ax) * (bx - ax) + (ez - az) * (bz - az)) / L)), d = Math.hypot(ax + (bx - ax) * t / L - ex, az + (bz - az) * t / L - ez);
        if (d < best) { best = d; hit = { ax, az, bx, bz, L, t, st: b.st, ring: rg }; } }
    }
    if (!hit) continue;
    const { ax, az, bx, bz, L, t, st, ring } = hit, ux = (bx - ax) / L, uz = (bz - az) / L; // Außenseite: weg vom Gebäudeinneren
    let nx = -uz, nz = ux; if (pip(ax + ux * t + nx * 0.3, az + uz * t + nz * 0.3, ring)) { nx = -nx; nz = -nz; }
    const wood = st === 'house' || st === 'plaster' || st === 'brick', hw = wood ? 0.55 : 0.85, hh = wood ? 2.15 : 2.4;
    const cx = ax + ux * t, cz = az + uz * t, y0 = height(cx, cz) - 0.05;
    const P = (s: number, y: number, d: number) => [cx + ux * s + nx * d, y, cz + uz * s + nz * d];
    const fwd = nx * -uz + nz * ux > 0; // Normale = linke Seite der Laufrichtung a→b: dann a→b-Reihenfolge zeigt nach außen
    const face = (g: GeoBuilder, s0: number, s1: number, ya: number, yb: number, d: number) => fwd
      ? g.quad([P(s0, ya, d), P(s1, ya, d), P(s1, yb, d), P(s0, yb, d)], [[0, 0], [1, 0], [1, 1], [0, 1]])
      : g.quad([P(s1, ya, d), P(s0, ya, d), P(s0, yb, d), P(s1, yb, d)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    if (wood) face(doorG, -hw, hw, y0, y0 + hh, 0.05); else face(glass, -hw, hw, y0, y0 + hh, 0.05);
    const f = 0.09; // Zarge: links, rechts, oben (leicht vorstehend) + Mittelsprosse bei Glastüren
    face(doorF, -hw - f, -hw, y0, y0 + hh + f, 0.08); face(doorF, hw, hw + f, y0, y0 + hh + f, 0.08); face(doorF, -hw - f, hw + f, y0 + hh, y0 + hh + f, 0.08);
    if (!wood) face(doorF, -0.03, 0.03, y0, y0 + hh, 0.07); else face(doorF, 0.3, 0.42, y0 + 1.0, y0 + 1.06, 0.1); // Griff
    if (!wood) face(doorF, -hw - 0.4, hw + 0.4, y0 + hh + 0.25, y0 + hh + 0.45, 0.6); // kleines Vordach (Kante)
  }
  const out: Mesh[] = [];
  const dm = new PBRMaterial('haustuer', scene); dm.albedoColor = new Color3(0.23, 0.15, 0.1); dm.roughness = 0.55; dm.metallic = 0;
  const dfm = new PBRMaterial('tuerrahmen', scene); dfm.albedoColor = new Color3(0.14, 0.14, 0.15); dfm.roughness = 0.4; dfm.metallic = 0.6;
  for (const m of [doorG.build('haustueren', scene, dm), doorF.build('tuerrahmen', scene, dfm)]) if (m) { m.receiveShadows = true; out.push(m); }
  for (const [key, g] of walls) {
    const st = key.replace(/\d+$/, ''), ti = +(key.match(/\d+$/)?.[0] ?? -1);
    const tint = st === 'house' ? HOUSE_TINTS[ti] : ti >= 0 ? tints[ti] : undefined;
    const m = g.build('waende_' + key, scene, mats.get(st, tint ? { tint, name: '_' + ti } : undefined));
    if (m) out.push(m);
  }
  const postM = posts.build('stuetzen', scene, mats.get('concrete')); if (postM) out.push(postM);
  const vm = new PBRMaterial('bahnhofsdach', scene); vm.albedoColor = new Color3(0.86, 0.87, 0.88); vm.metallic = 0.3; vm.roughness = 0.45; vm.backFaceCulling = false; vm.twoSidedLighting = true;
  const vaultM = vault.build('bahnhofsdach', scene, vm); if (vaultM) { vaultM.receiveShadows = true; out.push(vaultM); }
  const cm = new PBRMaterial('vordach', scene); cm.albedoColor = new Color3(0.78, 0.79, 0.8); cm.metallic = 0.6; cm.roughness = 0.35; cm.backFaceCulling = false; cm.twoSidedLighting = true;
  const canM = canopy.build('vordaecher', scene, cm); if (canM) out.push(canM);
  const roofM = roof.build('daecher', scene, mats.get('concrete')); if (roofM) { roofM.material!.backFaceCulling = false; out.push(roofM); }
  const tileM = tiles.build('dachziegel', scene, mats.get('roofTile')); if (tileM) { tileM.material!.backFaceCulling = false; (tileM.material as PBRMaterial).twoSidedLighting = true; out.push(tileM); }
  const gm = new PBRMaterial('glas', scene); gm.albedoColor = new Color3(0.07, 0.13, 0.2); gm.metallic = 0.65; gm.roughness = 0.05; gm.environmentIntensity = 1.5; // blau getönt wie in Belval
  const fm = new PBRMaterial('fensterbank', scene); fm.albedoColor = new Color3(0.75, 0.75, 0.73); fm.metallic = 0.2; fm.roughness = 0.5;
  const gl = glass.build('fenster', scene, gm), fr = frame.build('fensterbaenke', scene, fm);
  for (const m of out) { m.receiveShadows = true; new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0 }, scene); }
  if (gl) out.push(gl); if (fr) out.push(fr);
  const um = new PBRMaterial('dachtechnik', scene); um.albedoColor = new Color3(0.62, 0.63, 0.62); um.metallic = 0.5; um.roughness = 0.45; um.backFaceCulling = false; um.twoSidedLighting = true;
  const unitM = units.build('dachtechnik', scene, um); if (unitM) { unitM.receiveShadows = true; out.push(unitM); }
  out.push(...buildWindowDetail(scene, winSpots, [0, 0, 70, 220][detail]));
  for (const [ring, base] of furnaces) out.push(...buildFurnace(scene, ring, base, mats.get('rust'), detail));
  return out;
}
