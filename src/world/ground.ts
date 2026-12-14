import { PBRMaterial, Color3, DynamicTexture, Texture, PhysicsAggregate, PhysicsShapeType, type Mesh, type Scene } from '@babylonjs/core';
import earcut from 'earcut';
import { GeoBuilder } from './geo';
import { pip, type Flat, type PathExt, type WorldData } from './data';
import type { Materials } from './materials';

type H = (x: number, z: number) => number;

/**
 * Boden wie in Wirklichkeit statt überall Wiese (alles aus OpenStreetMap):
 * Parkplätze, Plätze, Baustellen, Sportplätze, Spielplätze, Wasserbecken, Schotter an den Gleisen,
 * Fußwege, Radwege, Treppen, Feldwege, Bahngleise sowie Zäune, Mauern und Hecken.
 * Flächen folgen dem Gelände (innere Stützpunkte alle 8 m), damit nichts schwebt oder versinkt.
 */
/** ortho: Gelände trägt das Luftbild – Baustellen-/Brachflächen dann nicht mehr übermalen (dort liegt in Wirklichkeit grauer Schotter, Beton, Neubau) */
export function buildGround(w: WorldData, scene: Scene, mats: Materials, height: H, detail = 2, ortho = false): { ground: Mesh[]; solid: Mesh[] } {
  const B: Record<string, GeoBuilder> = {};
  const gb = (k: string) => (B[k] ??= new GeoBuilder());

  /** Fläche über das Gelände legen (Höhe = Gelände + dy), UV in Metern */
  const drape = (g: GeoBuilder, f: Flat, dy: number, flatY?: number) => {
    if (f.length < 6) return;
    // Rand alle 8 m unterteilen, innen Stützpunkte im 8-m-Raster (earcut: Löcher mit einem Punkt = Stützpunkte)
    const ring: number[] = [];
    for (let i = 0; i < f.length; i += 2) {
      const ax = f[i], az = f[i + 1], bx = f[(i + 2) % f.length], bz = f[(i + 3) % f.length], L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.ceil(L / 8));
      for (let j = 0; j < k; j++) ring.push(ax + (bx - ax) * j / k, az + (bz - az) * j / k);
    }
    const holes: number[] = [], all = [...ring];
    if (flatY === undefined) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]); }
      for (let x = Math.ceil(x0 / 8) * 8 + 4; x < x1; x += 8) for (let z = Math.ceil(z0 / 8) * 8 + 4; z < z1; z += 8)
        if (pip(x, z, f) && pip(x + 1.5, z, f) && pip(x - 1.5, z, f) && pip(x, z + 1.5, f) && pip(x, z - 1.5, f)) { holes.push(all.length / 2); all.push(x, z); }
    }
    const tri = earcut(all, holes.length ? holes : undefined), b0 = g.count;
    for (let i = 0; i < all.length; i += 2) { const x = all[i], z = all[i + 1]; g.vert(x, flatY ?? height(x, z) + dy, z, 0, 1, 0, x, z); }
    const P = g.pos;
    for (let i = 0; i < tri.length; i += 3) { const a = b0 + tri[i], b = b0 + tri[i + 1], d = b0 + tri[i + 2];
      const ny = (P[3 * b + 2] - P[3 * a + 2]) * (P[3 * d] - P[3 * a]) - (P[3 * b] - P[3 * a]) * (P[3 * d + 2] - P[3 * a + 2]);
      if (ny >= 0) g.tri(a, b, d); else g.tri(a, d, b); }
  };
  const A = w.osm.areas;
  for (const f of A.parking || []) drape(gb('asphalt'), f, 0.045);
  for (const f of A.plaza || []) drape(gb('plaza'), f, 0.1);
  if (!ortho) for (const f of [...(A.construction || [])]) drape(gb('gravel'), f, 0.03); // Luftbild 2025: Baustellen sind grau (Schotter/Beton), nicht braune Erde
  for (const f of A.farmyard || []) drape(gb('gravel'), f, 0.035); // landuse=railway nicht: umfasst ganze Bahngelände samt Wiesen (Schotter nur im Gleisbett)
  for (const f of A.pitch || []) drape(gb('turf'), f, 0.04);
  for (const f of A.playground || []) drape(gb('sand'), f, 0.04);
  // Wasser: waagerechter Spiegel knapp über dem tiefsten Randpunkt
  for (const f of [...(A.water || []), ...(A.basin || []), ...(A.pool || [])]) { let lo = 1e9; for (let i = 0; i < f.length; i += 2) lo = Math.min(lo, height(f[i], f[i + 1])); drape(gb('water'), f, 0, lo + 0.25); }

  // Straßenraster: Wege- und Gleisbänder nicht über den Asphalt legen (Querungen sind Zebrastreifen bzw. Bahnübergang)
  const RG = new Map<string, number[]>(), rk = (x: number, z: number) => Math.floor(x / 16) + ',' + Math.floor(z / 16);
  for (const r of w.roads) { if (r.br || r.tu) continue; for (let i = 0; i + 5 < r.p.length; i += 3) {
    const seg = [r.p[i], r.p[i + 1], r.p[i + 3], r.p[i + 4], r.hw], cx = (seg[0] + seg[2]) / 2, cz = (seg[1] + seg[3]) / 2;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const k = rk(cx + dx * 16, cz + dz * 16); let l = RG.get(k); if (!l) RG.set(k, l = []); l.push(...seg); } } }
  const onRoad = (x: number, z: number) => { const l = RG.get(rk(x, z)); if (!l) return false;
    for (let i = 0; i < l.length; i += 5) { const ax = l[i], az = l[i + 1], dx = l[i + 2] - ax, dz = l[i + 3] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < l[i + 4] + 0.1) return true; } return false; };
  /** Band entlang einer Linie (Wege, Gleisbett); o = Höhenversatz je Punkt (Brücken) */
  const strip = (g: GeoBuilder, f: Flat, hw: number, dy: number, o?: number[], caps = true) => {
    let acc = 0;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const ax = f[i], az = f[i + 1], bx = f[i + 2], bz = f[i + 3], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      // längere Stücke unterteilen, damit das Band dem Gelände folgt
      const k = Math.max(1, Math.ceil(L / 4)), nx = -(bz - az) / L, nz = (bx - ax) / L, oa = o?.[i / 2] ?? 0, ob = o?.[i / 2 + 1] ?? 0;
      for (let j = 0; j < k; j++) {
        const t0 = j / k, t1 = (j + 1) / k, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        if (!(oa || ob) && onRoad((x0 + x1) / 2, (z0 + z1) / 2)) continue;
        const y0 = height(x0, z0) + dy + oa + (ob - oa) * t0, y1 = height(x1, z1) + dy + oa + (ob - oa) * t1;
        g.quadUp([[x0 - nx * hw, y0, z0 - nz * hw], [x1 - nx * hw, y1, z1 - nz * hw], [x1 + nx * hw, y1, z1 + nz * hw], [x0 + nx * hw, y0, z0 + nz * hw]],
          [[-hw, acc + L * t0], [-hw, acc + L * t1], [hw, acc + L * t1], [hw, acc + L * t0]]);
      }
      acc += L;
    }
    // Ecken und Enden mit kleinen Scheiben schließen
    if (caps && hw > 0.6) for (let i = 0; i < f.length; i += 2) {
      if (!o?.[i / 2] && onRoad(f[i], f[i + 1])) continue;
      const cx = f[i], cz = f[i + 1], y = height(cx, cz) + dy + (o?.[i / 2] ?? 0) - 0.003, N = 8, c = g.vert(cx, y, cz, 0, 1, 0, cx, cz), ring: number[] = [];
      for (let k = 0; k <= N; k++) { const t = k / N * Math.PI * 2; ring.push(g.vert(cx + Math.cos(t) * hw, y, cz + Math.sin(t) * hw, 0, 1, 0, cx + Math.cos(t) * hw, cz + Math.sin(t) * hw)); }
      for (let k = 0; k < N; k++) g.tri(c, ring[k + 1], ring[k]);
    }
  };
  const HW: Record<string, number> = { foot: 1.0, ped: 2.5, path: 0.75, cycle: 1.2, steps: 1.1, track: 1.4 };
  for (const e of w.PA) {
    const [kind, f] = e, x = (e[2] || {}) as PathExt;
    const hw = x.w ? Math.min(8, x.w / 2) : HW[kind] ?? 1;
    const g = kind === 'cycle' ? gb('cycle') : kind === 'path' || kind === 'track' ? gb('gravel') : gb('paving');
    strip(g, f, hw, x.sw ? 0.13 : kind === 'path' || kind === 'track' ? 0.04 : 0.08, x.o);
  }
  // Bahngleise: Schotterbett und zwei Schienen
  const rails = new GeoBuilder();
  for (const r of w.rail) {
    const f: number[] = [], o: number[] = [];
    for (let i = 0; i + 2 < r.p.length; i += 3) { f.push(r.p[i], r.p[i + 1]); o.push(r.p[i + 2] || 0); }
    strip(gb('gravel'), f, 1.7, 0.12, o, false);
    if (detail >= 1) for (let i = 0; i + 3 < f.length; i += 2) {
      const ax = f[i], az = f[i + 1], bx = f[i + 2], bz = f[i + 3], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, ya = height(ax, az) + o[i / 2] + 0.12, yb = height(bx, bz) + o[i / 2 + 1] + 0.12;
      // Handy (detail 1): nur die Schienenoberseite – die Seitenflächen sind 17 cm hoch und kosteten 2/3 der ~490 000 Eckpunkte
      for (const s of [-0.75, 0.75]) for (const [d0, d1, h0, h1] of (detail >= 2 ? [[-0.035, 0.035, 0.17, 0.17], [-0.035, -0.035, 0, 0.17], [0.035, 0.035, 0.17, 0]] : [[-0.035, 0.035, 0.17, 0.17]])) {
        const q = [[ax + nx * (s + d0), ya + h0, az + nz * (s + d0)], [bx + nx * (s + d0), yb + h0, bz + nz * (s + d0)], [bx + nx * (s + d1), yb + h1, bz + nz * (s + d1)], [ax + nx * (s + d1), ya + h1, az + nz * (s + d1)]];
        if (h0 === h1) rails.quadUp(q, [[0, 0], [L, 0], [L, 1], [0, 1]]); else rails.quad(q, [[0, 0], [L, 0], [L, 1], [0, 1]]);
      }
    }
  }

  // Zäune, Mauern, Hecken (aus OSM-Linien)
  const fence = new GeoBuilder(), wall = new GeoBuilder(), hedge = new GeoBuilder();
  const L = w.osm.lines;
  const upright = (g: GeoBuilder, f: Flat, hgt: number, thick: number, top = true) => {
    for (let i = 0; i + 3 < f.length; i += 2) {
      const ax = f[i], az = f[i + 1], bx = f[i + 2], bz = f[i + 3], len = Math.hypot(bx - ax, bz - az); if (len < 0.05) continue;
      const k = Math.max(1, Math.ceil(len / 6)), nx = -(bz - az) / len * thick / 2, nz = (bx - ax) / len * thick / 2;
      for (let j = 0; j < k; j++) {
        const t0 = j / k, t1 = (j + 1) / k, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1, g0 = height(x0, z0), g1 = height(x1, z1), u0 = len * t0, u1 = len * t1;
        if (thick < 0.05) { g.quad([[x0, g0 - 0.1, z0], [x1, g1 - 0.1, z1], [x1, g1 + hgt, z1], [x0, g0 + hgt, z0]], [[u0, 0], [u1, 0], [u1, hgt], [u0, hgt]]); continue; }
        for (const s of [1, -1]) { const q = [[x0 + nx * s, g0 - 0.2, z0 + nz * s], [x1 + nx * s, g1 - 0.2, z1 + nz * s], [x1 + nx * s, g1 + hgt, z1 + nz * s], [x0 + nx * s, g0 + hgt, z0 + nz * s]], uv = [[u0, 0], [u1, 0], [u1, hgt], [u0, hgt]];
          if (s < 0) g.quad(q, uv); else g.quad([q[1], q[0], q[3], q[2]], [uv[1], uv[0], uv[3], uv[2]]); }
        if (top) g.quadUp([[x0 - nx, g0 + hgt, z0 - nz], [x1 - nx, g1 + hgt, z1 - nz], [x1 + nx, g1 + hgt, z1 + nz], [x0 + nx, g0 + hgt, z0 + nz]], [[u0, 0], [u1, 0], [u1, thick], [u0, thick]]);
      }
    }
  };
  if (detail >= 1) {
    for (const f of L.fence || []) upright(fence, f, 1.6, 0);
    for (const f of L.guard_rail || []) upright(wall, f, 0.75, 0.12);
    for (const f of L.jersey_barrier || []) upright(wall, f, 0.8, 0.5);
  }
  for (const f of [...(L.wall || []), ...(L.city_wall || [])]) upright(wall, f, 1.5, 0.3);
  for (const f of L.retaining_wall || []) upright(wall, f, 1.1, 0.35);
  for (const f of L.hedge || []) upright(hedge, f, 1.4, 0.9);

  // Materialien
  const water = new PBRMaterial('wasser', scene); water.albedoColor = new Color3(0.04, 0.09, 0.1); water.metallic = 0; water.roughness = 0.04; water.environmentIntensity = 1.6; water.alpha = 0.92;
  const cycle = new PBRMaterial('radweg', scene); cycle.albedoColor = new Color3(0.5, 0.17, 0.13); cycle.roughness = 0.85; cycle.metallic = 0; // rot eingefärbter Asphalt
  const sand = mats.get('mud', { tint: new Color3(0.95, 0.85, 0.66), name: '_sand' });
  const steel = new PBRMaterial('schiene', scene); steel.albedoColor = new Color3(0.42, 0.4, 0.38); steel.metallic = 0.9; steel.roughness = 0.35;
  const fenceM = new PBRMaterial('zaun', scene);
  // Maschendraht als Bild mit Durchsicht (ein Zeichenaufruf für alle Zäune)
  const dt = new DynamicTexture('zaun_gitter', { width: 128, height: 128 }, scene, true); const cx = dt.getContext() as CanvasRenderingContext2D;
  cx.clearRect(0, 0, 128, 128); cx.strokeStyle = 'rgba(70,74,72,1)'; cx.lineWidth = 3;
  for (let i = -128; i < 256; i += 16) { cx.beginPath(); cx.moveTo(i, 0); cx.lineTo(i + 128, 128); cx.stroke(); cx.beginPath(); cx.moveTo(i + 128, 0); cx.lineTo(i, 128); cx.stroke(); }
  cx.lineWidth = 10; cx.beginPath(); cx.moveTo(0, 4); cx.lineTo(128, 4); cx.stroke(); cx.beginPath(); cx.moveTo(4, 0); cx.lineTo(4, 128); cx.stroke(); // Spanndraht oben, Pfosten
  dt.update(); dt.hasAlpha = true; dt.wrapU = dt.wrapV = Texture.WRAP_ADDRESSMODE; dt.uScale = 1 / 2.5; dt.vScale = 1 / 1.6;
  fenceM.albedoTexture = dt; fenceM.useAlphaFromAlbedoTexture = true; fenceM.transparencyMode = PBRMaterial.MATERIAL_ALPHATEST; fenceM.alphaCutOff = 0.4;
  fenceM.backFaceCulling = false; fenceM.twoSidedLighting = true; fenceM.metallic = 0.6; fenceM.roughness = 0.5;
  const hedgeM = mats.get('grass', { tint: new Color3(0.42, 0.55, 0.3), name: '_hecke' });

  const MAT: Record<string, () => PBRMaterial> = {
    asphalt: () => mats.get('asphalt'), plaza: () => mats.get('plaza'), mud: () => mats.get('mud'), gravel: () => mats.get('gravel'), turf: () => mats.get('turf'),
    sand: () => sand, water: () => water, paving: () => mats.get('paving'), cycle: () => cycle,
  };
  const ground: Mesh[] = [];
  for (const [k, g] of Object.entries(B)) {
    const m = g.build('boden_' + k, scene, MAT[k]()); if (!m) continue;
    m.receiveShadows = true; (m.material as PBRMaterial).zOffset = k === 'water' ? 0 : -1;
    ground.push(m);
  }
  // Fußwege und Brücken der Fußwege tragen die Spielfigur
  for (const m of ground) if (m.name === 'boden_paving' || m.name === 'boden_cycle' || m.name === 'boden_plaza') new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0, friction: 0.9 }, scene);
  const solid: Mesh[] = [];
  const railM = rails.build('schienen', scene, steel); if (railM) ground.push(railM);
  for (const [g, name, mat] of [[fence, 'zaeune', fenceM], [wall, 'mauern', mats.get('concrete')], [hedge, 'hecken', hedgeM]] as const) {
    const m = g.build(name, scene, mat); if (!m) continue; m.receiveShadows = true; solid.push(m);
    new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0 }, scene);
  }
  return { ground, solid };
}
