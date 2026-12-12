import { PBRMaterial, Color3, PhysicsAggregate, PhysicsShapeType, type Mesh, type Scene } from '@babylonjs/core';
import earcut from 'earcut';
import { GeoBuilder } from './geo';
import { buildWindowDetail, type WindowSpot } from './facade';
import { buildFurnace, isFurnace } from './furnace';
import { rng, pip, type Flat, type WorldData } from './data';
import type { Materials } from './materials';

type H = (x: number, z: number) => number;

/* ------------------------------------------------------------------ Straßen + Gehwege */
export function buildRoads(w: WorldData, scene: Scene, mats: Materials, height: H): Mesh[] {
  const road = new GeoBuilder(), walk = new GeoBuilder(), line = new GeoBuilder();
  for (const r of w.roads) {
    if (r.tu) continue;
    const pts: number[][] = [];
    for (let i = 0; i + 2 < r.p.length + 1; i += 3) pts.push([r.p[i], r.p[i + 1], r.p[i + 2] || 0]);
    if (pts.length < 2) continue;
    const hw = Math.max(2.2, r.hw), sw = r.t === 'n' || r.t === 'p' ? 0 : 2.4;
    let acc = 0;
    // Knicke, Kreuzungen und Enden mit runden Asphaltflächen schließen (sonst Dreieckslücken zwischen den Abschnitten)
    for (let k = 0; k < pts.length; k++) {
      const [cx, cz, co] = pts[k]; if (k > 0 && k < pts.length - 1) {
        const [px, pz] = pts[k - 1], [qx, qz] = pts[k + 1], a1 = Math.atan2(cx - px, cz - pz), a2 = Math.atan2(qx - cx, qz - cz);
        let da = Math.abs(a2 - a1); if (da > Math.PI) da = 2 * Math.PI - da; if (da < 0.08) continue; // fast gerade: keine Lücke
      }
      const cy = height(cx, cz) + co + 0.055, N = 14;
      for (let i = 0; i < N; i++) { const t0 = (i / N) * 2 * Math.PI, t1 = ((i + 1) / N) * 2 * Math.PI;
        // Reihenfolge Mitte → t1 → t0 zeigt schon nach oben (quadUp dreht dann nicht; gedreht entstünde ein entartetes Dreieck ohne Normale)
        road.quadUp([[cx, cy, cz], [cx + Math.cos(t1) * hw, cy, cz + Math.sin(t1) * hw], [cx + Math.cos(t0) * hw, cy, cz + Math.sin(t0) * hw], [cx, cy, cz]],
          [[cx, cz], [cx + Math.cos(t1) * hw, cz + Math.sin(t1) * hw], [cx + Math.cos(t0) * hw, cz + Math.sin(t0) * hw], [cx, cz]]); }
    }
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az, ao] = pts[k], [bx, bz, bo] = pts[k + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      const ya = height(ax, az) + ao + 0.06, yb = height(bx, bz) + bo + 0.06;
      const strip = (g: GeoBuilder, o0: number, o1: number, dy: number) => g.quadUp(
        [[ax + nx * o0, ya + dy, az + nz * o0], [bx + nx * o0, yb + dy, bz + nz * o0], [bx + nx * o1, yb + dy, bz + nz * o1], [ax + nx * o1, ya + dy, az + nz * o1]],
        [[o0, acc], [o0, acc + L], [o1, acc + L], [o1, acc]]);
      strip(road, -hw, hw, 0);
      if (sw) { strip(walk, hw, hw + sw, 0.14); strip(walk, -hw - sw, -hw, 0.14); }
      // Mittellinie gestrichelt (3 m Strich, 6 m Lücke)
      if (r.ln >= 1 && !r.ow) for (let s = 0; s < L; s += 9) { const s1 = Math.min(L, s + 3), f0 = s / L, f1 = s1 / L, w2 = 0.07;
        const p0 = [ax + (bx - ax) * f0, ya + (yb - ya) * f0 + 0.01, az + (bz - az) * f0], p1 = [ax + (bx - ax) * f1, ya + (yb - ya) * f1 + 0.01, az + (bz - az) * f1];
        line.quadUp([[p0[0] - nx * w2, p0[1], p0[2] - nz * w2], [p1[0] - nx * w2, p1[1], p1[2] - nz * w2], [p1[0] + nx * w2, p1[1], p1[2] + nz * w2], [p0[0] + nx * w2, p0[1], p0[2] + nz * w2]], [[0, 0], [0, 1], [1, 1], [1, 0]]); }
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
  // Plätze (OSM „plaza“): dunkelgraues Pflaster wie rund um die Hochöfen (Mapillary-Fotos)
  const plaza = new GeoBuilder();
  for (const f of w.osm.areas.plaza || []) {
    if (f.length < 6) continue; const tri = earcut(f), b0 = plaza.count;
    for (let i = 0; i < f.length; i += 2) plaza.vert(f[i], height(f[i], f[i + 1]) + 0.1, f[i + 1], 0, 1, 0, f[i], f[i + 1]);
    for (let i = 0; i < tri.length; i += 3) { const a = b0 + tri[i], b = b0 + tri[i + 1], d = b0 + tri[i + 2];
      // Vorderseite nach oben (Umlaufsinn prüfen)
      const P = plaza.pos, ny = (P[3 * b + 2] - P[3 * a + 2]) * (P[3 * d] - P[3 * a]) - (P[3 * b] - P[3 * a]) * (P[3 * d + 2] - P[3 * a + 2]);
      if (ny >= 0) plaza.tri(a, b, d); else plaza.tri(a, d, b); }
  }
  const redMat = new PBRMaterial('rot_markierung', scene); redMat.albedoColor = new Color3(0.62, 0.16, 0.12); redMat.roughness = 0.75; redMat.metallic = 0;
  const lineMat = new PBRMaterial('markierung', scene); lineMat.albedoColor = new Color3(0.92, 0.92, 0.88); lineMat.roughness = 0.6; lineMat.metallic = 0;
  const out = [road.build('strassen', scene, mats.get('asphalt')), walk.build('gehwege', scene, mats.get('paving')), line.build('markierung', scene, lineMat), redB.build('ueberwege', scene, redMat), plaza.build('plaetze', scene, mats.get('plaza'))].filter(Boolean) as Mesh[];
  for (const m of out) { m.receiveShadows = true; (m.material as PBRMaterial).zOffset = -2; }
  // Kollision nur Gehweg-Kanten sind niedrig → Straße/Gehweg als ein Boden-Kollider
  for (const m of out.slice(0, 2)) new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0, friction: 0.9 }, scene);
  return out;
}

/* ------------------------------------------------------------------ Gebäude */
const styleOf = (name: string, h: number, r: () => number) => {
  if (/Haut fourneau|Möllerei/i.test(name)) return 'rust';
  if (/Rockhal/i.test(name)) return 'hall';                                                      // hellgrauer, fast fensterloser Block mit Glasband unten (Mapillary-Fotos)
  if (/Maison du Savoir/i.test(name)) return 'facade';                                           // dunkles Gitter-Hochhaus (Fotos)
  if (/Plaza|Innovation|Sciences|Université/i.test(name)) return 'office';                       // helle Stein-/Glasfassaden (Fotos)
  if (/Terres Rouges/i.test(name)) return 'red';
  if (/Halle|Massenoire/i.test(name)) return 'brick';
  // Belval: neue Bürohäuser meist helle Steinfassade mit großen Fensterbändern (Straßenfotos)
  if (h > 14) { const v = r(); return v < 0.78 ? 'office' : v < 0.92 ? 'concrete' : 'brick'; } // dunkle Fliesenfassade nur noch für die Rockhal
  return r() < 0.65 ? 'plaster' : 'brick';
};
/** Tonnendach über dem Grundriss: Längsachse = längste Kante; Bögen alle 8 m als Rippen, Stützen an den Längsseiten */
function vaultOver(ring: number[], base: number, posts: GeoBuilder, roof: GeoBuilder) {
  const n = ring.length / 2; let best = 0, ux = 1, uz = 0;
  for (let i = 0; i < n; i++) { const dx = ring[(2 * i + 2) % ring.length] - ring[2 * i], dz = ring[(2 * i + 3) % ring.length] - ring[2 * i + 1], L = Math.hypot(dx, dz); if (L > best) { best = L; ux = dx / L; uz = dz / L; } }
  const vx = -uz, vz = ux; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
  for (let i = 0; i < n; i++) { const a = ring[2 * i] * ux + ring[2 * i + 1] * uz, b = ring[2 * i] * vx + ring[2 * i + 1] * vz; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
  const W = Math.min(b1 - b0, 34), bm = (b0 + b1) / 2, spring = base + 5.5, rise = Math.min(11, W * 0.35), SEG = 18;
  const P = (a: number, t: number) => { const ang = Math.PI * t, b = bm - Math.cos(ang) * W / 2, y = spring + Math.sin(ang) * rise; return [ux * a + vx * b, y, uz * a + vz * b]; };
  for (let a = a0; a < a1 - 0.01; a += 4) { const a2 = Math.min(a1, a + 4);
    for (let k = 0; k < SEG; k++) { const t0 = k / SEG, t1 = (k + 1) / SEG; roof.quad([P(a, t0), P(a2, t0), P(a2, t1), P(a, t1)], [[a, t0 * W], [a2, t0 * W], [a2, t1 * W], [a, t1 * W]]); } }
  // Stützen an beiden Längsseiten alle 8 m
  for (let a = a0 + 2; a < a1; a += 8) for (const t of [0, 1]) { const [x, y1, z] = P(a, t), d = 0.25;
    const c = [[x - d, z - d], [x + d, z - d], [x + d, z + d], [x - d, z + d]];
    for (let k = 0; k < 4; k++) { const [px, pz] = c[k], [qx, qz] = c[(k + 1) % 4]; posts.quad([[px, base - 0.3, pz], [qx, base - 0.3, qz], [qx, y1, qz], [px, y1, pz]], [[0, 0], [0.5, 0], [0.5, y1 - base], [0, y1 - base]]); } }
}
/** offene Bahnsteigdächer (Belval-Université) */
export const isCanopy = (name: string) => /^Belval-Université$|^Gare |Bahnsteig/i.test(name || '');
const area2 = (f: Flat) => { let a = 0; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += (f[j] - f[i]) * (f[j + 1] + f[i + 1]); return a; };

/**
 * detail: 0 = schlicht (schwache Handys), 1 = Brüstungen + Dachaufbauten, 2 = + Gesimse, Geschossbänder, Fensterrahmen in der Nähe,
 * 3 = wie 2 mit großer Sichtweite (Cloud-Grafikkarte)
 */
export function buildBuildings(w: WorldData, scene: Scene, mats: Materials, height: H, detail = 2): Mesh[] {
  const r = rng(2020), walls = new Map<string, GeoBuilder>(), roof = new GeoBuilder(), glass = new GeoBuilder(), frame = new GeoBuilder(), posts = new GeoBuilder(), units = new GeoBuilder();
  const winSpots: WindowSpot[] = []; const furnaces: Array<[number[], number]> = []; const vault = new GeoBuilder();
  const tints = [new Color3(1, 1, 1), new Color3(0.95, 0.9, 0.82), new Color3(0.85, 0.88, 0.92), new Color3(0.96, 0.86, 0.78), new Color3(0.82, 0.86, 0.8)];
  for (const [, name, hRaw, ring] of w.B) {
    if (!ring || ring.length < 6) continue;
    let base = 1e9; for (let i = 0; i < ring.length; i += 2) base = Math.min(base, height(ring[i], ring[i + 1]));
    if (isFurnace(name)) { furnaces.push([ring, base]); continue; } // eigene Anlage statt Klotz (world/furnace.ts)
    const hgt = Math.max(3.5, hRaw), top = base + hgt, st = styleOf(name, hgt, r);
    const key = st + (st === 'plaster' ? Math.floor(r() * tints.length) : '');
    let g = walls.get(key); if (!g) { g = new GeoBuilder(); walls.set(key, g); }
    const ccw = area2(ring) > 0, n = ring.length / 2;
    let u0 = 0;
    // Bahnsteigdach (in den Kartendaten ein geschlossener Block): nur Dach auf Stützen, sonst stünde man „im“ Gebäude
    // Bahnhof Belval-Université: gewölbtes Silberdach mit Bögen auf Stützen (Mapillary-Fotos), statt flachem Block
    if (isCanopy(name)) { vaultOver(ring, base, posts, vault); continue; }
    if (!isCanopy(name)) for (let i = 0; i < n; i++) {
      const a = i, b = (i + 1) % n, ax = ring[a * 2], az = ring[a * 2 + 1], bx = ring[b * 2], bz = ring[b * 2 + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      // Außennormale
      let nx = -(bz - az) / L, nz = (bx - ax) / L; if (pip((ax + bx) / 2 + nx * 0.15, (az + bz) / 2 + nz * 0.15, ring)) { nx = -nx; nz = -nz; }
      const P = (x: number, y: number, z: number) => [x, y, z];
      const par = detail >= 1 && st !== 'rust' ? 0.9 : 0; // Dachbrüstung
      const wq = [P(ax, base - 1, az), P(bx, base - 1, bz), P(bx, top + par, bz), P(ax, top + par, az)], uvq = [[u0, -1], [u0 + L, -1], [u0 + L, hgt + par], [u0, hgt + par]];
      // Reihenfolge so wählen, dass die Fläche nach außen zeigt
      const e = [bx - ax, 0, bz - az], up = [0, 1, 0], cn = [e[1] * up[2] - e[2] * up[1], e[2] * up[0] - e[0] * up[2], e[0] * up[1] - e[1] * up[0]];
      const out = cn[0] * nx + cn[2] * nz > 0;
      if (out) g.quad(wq, uvq); else g.quad([wq[1], wq[0], wq[3], wq[2]], [uvq[1], uvq[0], uvq[3], uvq[2]]);
      // senkrechte Fläche parallel zur Wand im Abstand d (nach außen bzw. innen gewandt)
      const at = (sv: number, y: number, d: number) => [ax + (bx - ax) * sv / L + nx * d, y, az + (bz - az) * sv / L + nz * d];
      const vface = (gb: GeoBuilder, y0: number, y1: number, d: number, outward = true) => {
        const q = [at(0, y0, d), at(L, y0, d), at(L, y1, d), at(0, y1, d)], uv = [[u0, y0 - base], [u0 + L, y0 - base], [u0 + L, y1 - base], [u0, y1 - base]];
        if (out === outward) gb.quad(q, uv); else gb.quad([q[1], q[0], q[3], q[2]], [uv[1], uv[0], uv[3], uv[2]]);
      };
      const hface = (gb: GeoBuilder, y: number, d0: number, d1: number, upward: boolean) => {
        const q = [at(0, y, d0), at(L, y, d0), at(L, y, d1), at(0, y, d1)], uv = [[u0, d0], [u0 + L, d0], [u0 + L, d1], [u0, d1]];
        if (upward) gb.quadUp(q, uv); else gb.quadDown(q, uv);
      };
      if (par) { vface(g, top, top + par, -0.25, false); hface(roof, top + par, 0, -0.25, true); }
      if (detail >= 2 && st !== 'rust') {
        if (hgt > 7) { vface(g, top - 0.5, top - 0.15, 0.28); hface(g, top - 0.15, 0, 0.28, true); hface(g, top - 0.5, 0, 0.28, false); } // Gesims
        if (st === 'facade' || st === 'concrete' || st === 'office') for (let y = base + 3.2; y < top - 1.5; y += 3.2) { // Geschossbänder
          vface(g, y - 0.12, y + 0.08, 0.06); hface(g, y + 0.08, 0, 0.06, true); hface(g, y - 0.12, 0, 0.06, false);
        }
      }
      // Fenster: je Geschoss (3,2 m) und Achse (3,2 m) eine Glasscheibe mit Rahmen
      if (st !== 'rust' && L > 3) {
        const floors = Math.floor((hgt - 1) / 3.2), bays = Math.floor(L / 3.2), off = (L - bays * 3.2) / 2;
        for (let f = 0; f < floors; f++) for (let k = 0; k < bays; k++) {
          if (st === 'hall' && f > 0) continue; // Halle: nur das durchgehende Glasband unten
          if (f === 0 && r() < 0.2 && st !== 'hall') continue;
          const band = st === 'office' || st === 'red', hall = st === 'hall'; // Fensterbänder: breit und hoch; Halle: lückenlos
          const s0 = off + k * 3.2 + (hall ? 0.05 : band ? 0.35 : 0.85), s1 = s0 + (hall ? 3.1 : band ? 2.5 : 1.5), y0 = base + f * 3.2 + (f === 0 ? 0.6 : band ? 0.5 : 0.9), y1 = y0 + (f === 0 ? 2.2 : band ? 2.3 : 1.7);
          const pt = (s: number, y: number, d: number) => [ax + (bx - ax) * s / L + nx * d, y, az + (bz - az) * s / L + nz * d];
          const gq = [pt(s0, y0, 0.03), pt(s1, y0, 0.03), pt(s1, y1, 0.03), pt(s0, y1, 0.03)];
          if (out) glass.quad(gq, [[0, 0], [1, 0], [1, 1], [0, 1]]); else glass.quad([gq[1], gq[0], gq[3], gq[2]], [[1, 0], [0, 0], [0, 1], [1, 1]]);
          // Fensterbank
          const fb = [pt(s0 - 0.08, y0 - 0.06, 0.12), pt(s1 + 0.08, y0 - 0.06, 0.12), pt(s1 + 0.08, y0, 0.12), pt(s0 - 0.08, y0, 0.12)];
          if (out) frame.quad(fb, [[0, 0], [1, 0], [1, 1], [0, 1]]); else frame.quad([fb[1], fb[0], fb[3], fb[2]], [[1, 0], [0, 0], [0, 1], [1, 1]]);
          if (detail >= 2) { const c = pt((s0 + s1) / 2, (y0 + y1) / 2, 0.03); winSpots.push({ x: c[0], y: c[1], z: c[2], yaw: Math.atan2(nx, nz), w: s1 - s0, h: y1 - y0 }); }
        }
      }
      u0 += L;
    }
    // Dach (Flachdach, trianguliert)
    const tri = earcut(ring), b0 = roof.count;
    for (let i = 0; i < n; i++) roof.vert(ring[i * 2], top, ring[i * 2 + 1], 0, 1, 0, ring[i * 2], ring[i * 2 + 1]);
    for (let i = 0; i < tri.length; i += 3) roof.tri(b0 + tri[i], b0 + tri[i + 1], b0 + tri[i + 2]);
    // Technik auf dem Flachdach (Lüftung, Aufzug) – nur größere Dächer
    const A = Math.abs(area2(ring)) / 2;
    if (detail >= 1 && !isCanopy(name) && A > 150) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < n; i++) { x0 = Math.min(x0, ring[2 * i]); x1 = Math.max(x1, ring[2 * i]); z0 = Math.min(z0, ring[2 * i + 1]); z1 = Math.max(z1, ring[2 * i + 1]); }
      for (let k = 0, want = Math.min(3, 1 + Math.floor(A / 600)), tries = 0; k < want && tries < 20; tries++) {
        const sx = 1.4 + r() * 1.8, sz = 1.2 + r() * 1.4, sy = 0.9 + r() * 1.1, cx = x0 + r() * (x1 - x0), cz = z0 + r() * (z1 - z0);
        if (![[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => pip(cx + a * (sx / 2 + 0.6), cz + b * (sz / 2 + 0.6), ring))) continue;
        units.box(cx - sx / 2, top, cz - sz / 2, cx + sx / 2, top + sy, cz + sz / 2); k++;
      }
    }
  }
  const out: Mesh[] = [];
  for (const [key, g] of walls) {
    const st = key.replace(/\d+$/, ''), ti = +(key.match(/\d+$/)?.[0] ?? -1);
    const m = g.build('waende_' + key, scene, mats.get(st, ti >= 0 ? { tint: tints[ti], name: '_' + ti } : undefined));
    if (m) out.push(m);
  }
  const postM = posts.build('stuetzen', scene, mats.get('concrete')); if (postM) out.push(postM);
  const vm = new PBRMaterial('bahnhofsdach', scene); vm.albedoColor = new Color3(0.82, 0.84, 0.86); vm.metallic = 0.75; vm.roughness = 0.3; vm.backFaceCulling = false; vm.twoSidedLighting = true;
  const vaultM = vault.build('bahnhofsdach', scene, vm); if (vaultM) { vaultM.receiveShadows = true; out.push(vaultM); }
  const roofM = roof.build('daecher', scene, mats.get('concrete')); if (roofM) { roofM.material!.backFaceCulling = false; out.push(roofM); }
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
