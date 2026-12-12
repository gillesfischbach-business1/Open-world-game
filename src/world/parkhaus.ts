import { Color3, DynamicTexture, Mesh, PBRMaterial, PhysicsAggregate, PhysicsShapeType, StandardMaterial, type Scene } from '@babylonjs/core';
import earcut from 'earcut';
import { GeoBuilder } from './geo';
import type { Materials } from './materials';
import { pip } from './data';
import type { GaragePlan } from './parkhaus_plan';
import { edgeDist } from './parkhaus_plan';

export { planGarages, stripGarageAreas, GARAGE_BUILDINGS, type GaragePlan } from './parkhaus_plan';

/**
 * Befahrbare Parkhäuser (Geometrie aus parkhaus_plan.ts): Decks aus Beton mit Unterzügen, Stützen im 7,5-m-Raster,
 * Brüstungen mit offenen Fassadenbändern und Stahl-Lamellen, Wendelrampen in den runden Türmen (spiralförmige Brüstung),
 * Treppenhäuser, weiße Stellplatz-Markierungen, Leuchtbänder unter den Decken, Ebenen-Schilder.
 * Je Parkhaus und Material ein Mesh (wenige Zeichenaufrufe); Kollision (Havok) für Autos, Spieler und Kamera.
 */
export interface GarageBuild { meshes: Mesh[]; ground: Mesh[]; solid: Mesh[]; lamps: Mesh[] }

type V = [number, number, number];
/** Fläche mit gewünschter Sichtseite (Normale grob in Richtung want) */
function face(g: GeoBuilder, p: V[], want: V, uv?: number[][]) {
  const [a, b, c] = p, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], t = uv ?? [[0, 0], [1, 0], [1, 1], [0, 1]];
  if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0) g.quad(p, t); else g.quad([p[1], p[0], p[3], p[2]], [t[1], t[0], t[3], t[2]]);
}
/** gedrehter Quader (Mitte x/z, Boden y0, Decke y1, halbe Breite/Tiefe, Gierwinkel); Seiten + optional Deckel/Boden */
function obox(g: GeoBuilder, x: number, z: number, y0: number, y1: number, hw: number, hd: number, yaw: number, top = true, bottom = false) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx;
  const c = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([p, q]) => [x + rx * p + fx * q, z + rz * p + fz * q]);
  for (let i = 0; i < 4; i++) { const [ax, az] = c[i], [bx, bz] = c[(i + 1) % 4], L = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2 - x, mz = (az + bz) / 2 - z;
    face(g, [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [mx, 0, mz], [[0, y0], [L, y0], [L, y1], [0, y1]]); }
  if (top) face(g, [[c[0][0], y1, c[0][1]], [c[1][0], y1, c[1][1]], [c[2][0], y1, c[2][1]], [c[3][0], y1, c[3][1]]], [0, 1, 0], c.map(([u, v]) => [u, v]));
  if (bottom) face(g, [[c[0][0], y0, c[0][1]], [c[1][0], y0, c[1][1]], [c[2][0], y0, c[2][1]], [c[3][0], y0, c[3][1]]], [0, -1, 0], c.map(([u, v]) => [u, v]));
}
/** Wandstück entlang a→b, Dicke t nach innen (n = Innenrichtung) */
function wallSeg(g: GeoBuilder, ax: number, az: number, bx: number, bz: number, nx: number, nz: number, y0: number, y1: number, t: number, cap = true) {
  const L = Math.hypot(bx - ax, bz - az); if (L < 0.05) return;
  const ix = nx * t, iz = nz * t, uv = [[0, y0], [L, y0], [L, y1], [0, y1]];
  face(g, [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [-nx, 0, -nz], uv);
  face(g, [[ax + ix, y0, az + iz], [bx + ix, y0, bz + iz], [bx + ix, y1, bz + iz], [ax + ix, y1, az + iz]], [nx, 0, nz], uv);
  face(g, [[ax, y1, az], [bx, y1, bz], [bx + ix, y1, bz + iz], [ax + ix, y1, az + iz]], [0, 1, 0], [[0, 0], [L, 0], [L, t], [0, t]]);
  if (cap) for (const [px, pz, sx] of [[ax, az, -1], [bx, bz, 1]] as const) { const ex = (bx - ax) / L * sx, ez = (bz - az) / L * sx;
    face(g, [[px, y0, pz], [px + ix, y0, pz + iz], [px + ix, y1, pz + iz], [px, y1, pz]], [ex, 0, ez], [[0, y0], [t, y0], [t, y1], [0, y1]]); }
}

/** Atlas für Schilder: „P“ und Ebenen 0–9 */
function signAtlas(scene: Scene) {
  const t = new DynamicTexture('parkhaus_schilder', { width: 704, height: 64 }, scene, true), c = t.getContext() as CanvasRenderingContext2D;
  for (let i = 0; i < 11; i++) {
    c.fillStyle = i === 0 ? '#1f5fbf' : '#f2f2ee'; c.fillRect(i * 64 + 2, 2, 60, 60);
    c.fillStyle = i === 0 ? '#ffffff' : '#1f3f8f'; c.font = 'bold 46px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(i === 0 ? 'P' : String(i - 1), i * 64 + 32, 35);
  }
  t.update(); return t;
}

export function buildGarages(scene: Scene, mats: Materials, plans: GaragePlan[], height: (x: number, z: number) => number, opts: { mobile: boolean }): GarageBuild {
  const out: GarageBuild = { meshes: [], ground: [], solid: [], lamps: [] };
  if (!plans.length) return out;
  const concrete = mats.get('plaster', { tint: new Color3(0.8, 0.79, 0.76), name: 'parkhaus_beton' });
  const floorMat = mats.get('asphalt', { tint: new Color3(0.78, 0.8, 0.8), name: 'parkhaus_boden' });
  const steel = new PBRMaterial('parkhaus_stahl', scene); steel.albedoColor = new Color3(0.2, 0.24, 0.28); steel.metallic = 0.7; steel.roughness = 0.45;
  const paint = new PBRMaterial('parkhaus_markierung', scene); paint.albedoColor = new Color3(0.92, 0.92, 0.88); paint.roughness = 0.7; paint.zOffset = -2;
  const lampMat = new StandardMaterial('parkhaus_lampe', scene); lampMat.disableLighting = true; lampMat.emissiveColor = new Color3(0.95, 0.97, 1.0);
  const signMat = new StandardMaterial('parkhaus_schild', scene); signMat.disableLighting = true; signMat.emissiveTexture = signAtlas(scene); signMat.diffuseColor = Color3.Black(); signMat.backFaceCulling = false;
  for (const P of plans) {
    const C = new GeoBuilder(), F = new GeoBuilder(), S = new GeoBuilder(), M = new GeoBuilder(), Lm = new GeoBuilder(), Sg = new GeoBuilder();
    const ring = P.ring, n = ring.length / 2, Y = (k: number) => P.base + k * P.floorH, TH = 0.3, top = P.levels - 1;
    const tri = earcut(ring);
    // ---------- Decks ----------
    for (let k = 0; k < P.levels; k++) {
      const y = Y(k), b0 = F.count;
      for (let i = 0; i < n; i++) F.vert(ring[2 * i], y, ring[2 * i + 1], 0, 1, 0, ring[2 * i], ring[2 * i + 1]);
      for (let i = 0; i < tri.length; i += 3) { const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]], cy = (ring[2 * b + 1] - ring[2 * a + 1]) * (ring[2 * c] - ring[2 * a]) - (ring[2 * b] - ring[2 * a]) * (ring[2 * c + 1] - ring[2 * a + 1]);
        if (cy >= 0) F.tri(b0 + a, b0 + b, b0 + c); else F.tri(b0 + a, b0 + c, b0 + b); }
      if (k > 0) { const c0 = C.count; for (let i = 0; i < n; i++) C.vert(ring[2 * i], y - TH, ring[2 * i + 1], 0, -1, 0, ring[2 * i], ring[2 * i + 1]);
        for (let i = 0; i < tri.length; i += 3) { const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]], cy = (ring[2 * b + 1] - ring[2 * a + 1]) * (ring[2 * c] - ring[2 * a]) - (ring[2 * b] - ring[2 * a]) * (ring[2 * c + 1] - ring[2 * a + 1]);
          if (cy < 0) C.tri(c0 + a, c0 + b, c0 + c); else C.tri(c0 + a, c0 + c, c0 + b); } }
    }
    // Rand: Plattenkante, Unterzug (Sturz), Brüstung, Lamellen
    const inward = (ax: number, az: number, bx: number, bz: number) => { const L = Math.hypot(bx - ax, bz - az); let nx = -(bz - az) / L, nz = (bx - ax) / L; if (!pip((ax + bx) / 2 + nx * 0.3, (az + bz) / 2 + nz * 0.3, ring)) { nx = -nx; nz = -nz; } return [nx, nz]; };
    const nearTower = (x: number, z: number) => P.towers.some(t => Math.hypot(x - t.cx, z - t.cz) < t.r + 0.4);
    for (let i = 0; i < n; i++) {
      const ax = ring[2 * i], az = ring[2 * i + 1], bx = ring[(2 * i + 2) % ring.length], bz = ring[(2 * i + 3) % ring.length], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      const [nx, nz] = inward(ax, az, bx, bz), ux = (bx - ax) / L, uz = (bz - az) / L;
      const towerEdge = nearTower((ax + bx) / 2, (az + bz) / 2) && nearTower(ax, az) && nearTower(bx, bz);
      // Plattenkanten und Sockel
      face(C, [[ax, P.minGround - 0.3, az], [bx, P.minGround - 0.3, bz], [bx, Y(0), bz], [ax, Y(0), az]], [-nx, 0, -nz], [[0, 0], [L, 0], [L, 1], [0, 1]]);
      for (let k = 1; k < P.levels; k++) wallSeg(C, ax, az, bx, bz, nx, nz, Y(k) - TH - (towerEdge ? 0 : 0.55), Y(k), 0.25, false);
      if (towerEdge) continue; // am Rampenturm: dessen Wand schließt das Deck ab
      for (let k = 0; k < P.levels; k++) {
        // Lücken (Einfahrten, Turm-Anschlüsse, Fußgänger) als Intervalle entlang der Kante
        const cut: number[][] = [];
        for (const [gx, gz, gw, gk] of P.gaps) { if (gk >= 0 && gk !== k) continue; const t = (gx - ax) * ux + (gz - az) * uz, d = Math.abs((gx - ax) * nx + (gz - az) * nz); if (d < 2.5 && t > -gw && t < L + gw) cut.push([t - gw, t + gw]); }
        cut.sort((p, q) => p[0] - q[0]); let t0 = 0; const parts: number[][] = [];
        for (const [c0, c1] of cut) { if (c0 > t0) parts.push([t0, Math.min(c0, L)]); t0 = Math.max(t0, c1); } if (t0 < L) parts.push([t0, L]);
        for (const [s0, s1] of parts) {
          if (s1 - s0 < 0.1) continue;
          wallSeg(C, ax + ux * s0, az + uz * s0, ax + ux * s1, az + uz * s1, nx, nz, Y(k), Y(k) + 1.05, 0.2);
          // Stahl-Lamellen im offenen Band (nicht auf dem Dach)
          if (k < top) for (let s = s0 + 0.6; s < s1 - 0.3; s += opts.mobile ? 3.75 : 1.875) {
            const px = ax + ux * s - nx * 0.06, pz = az + uz * s - nz * 0.06, y0 = Y(k) + 1.05, y1 = Y(k + 1) - TH - 0.55;
            face(S, [[px - ux * 0.04, y0, pz - uz * 0.04], [px + ux * 0.04, y0, pz + uz * 0.04], [px + ux * 0.04, y1, pz + uz * 0.04], [px - ux * 0.04, y1, pz - uz * 0.04]], [-nx, 0, -nz]);
            face(S, [[px - nx * 0.25 - ux * 0.04, y0, pz - nz * 0.25 - uz * 0.04], [px - nx * 0.25 + ux * 0.04, y0, pz - nz * 0.25 + uz * 0.04], [px - nx * 0.25 + ux * 0.04, y1, pz - nz * 0.25 + uz * 0.04], [px - nx * 0.25 - ux * 0.04, y1, pz - nz * 0.25 - uz * 0.04]], [-ux, 0, -uz]);
          }
        }
      }
    }
    // Fußgänger-Zugänge auf Ebene 0: kurze Rampe vom Gelände auf die Platte (Stufe sonst zu hoch für Blëtz)
    for (const [gx, gz, gw, gk] of P.gaps) {
      if (gk !== 0 || gw > 1.5) continue;
      let bi = -1, bd = 1e9, bt = 0;
      for (let i = 0; i < n; i++) { const ax = ring[2 * i], az = ring[2 * i + 1], dx = ring[(2 * i + 2) % ring.length] - ax, dz = ring[(2 * i + 3) % ring.length] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((gx - ax) * dx + (gz - az) * dz) / L2)), d = Math.hypot(ax + dx * t - gx, az + dz * t - gz); if (d < bd) { bd = d; bi = i; bt = t; } }
      if (bi < 0 || bd > 2.5) continue;
      const ax = ring[2 * bi], az = ring[2 * bi + 1], bx = ring[(2 * bi + 2) % ring.length], bz = ring[(2 * bi + 3) % ring.length], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
      const [nx, nz] = inward(ax, az, bx, bz), px = ax + (bx - ax) * bt, pz = az + (bz - az) * bt, y1 = Y(0) + 0.002;
      const drop = y1 - height(px - nx * 3, pz - nz * 3); if (drop < 0.06) continue;
      const len = Math.max(2.5, drop * 6), ox = px - nx * len, oz = pz - nz * len, y0 = Math.min(y1, height(ox, oz)) + 0.02, w = gw + 0.15;
      face(F, [[ox - ux * w, y0, oz - uz * w], [ox + ux * w, y0, oz + uz * w], [px + ux * w, y1, pz + uz * w], [px - ux * w, y1, pz - uz * w]], [0, 1, 0], [[0, 0], [2 * w, 0], [2 * w, len], [0, len]]);
      for (const sd of [-1, 1]) face(C, [[ox + ux * w * sd, y0 - 0.4, oz + uz * w * sd], [px + ux * w * sd, P.minGround - 0.3, pz + uz * w * sd], [px + ux * w * sd, y1, pz + uz * w * sd], [ox + ux * w * sd, y0, oz + uz * w * sd]], [ux * sd, 0, uz * sd]);
    }
    // Stützen
    for (const [x, z] of P.columns) for (let k = 0; k < top; k++) obox(C, x, z, Y(k), Y(k + 1) - TH, 0.23, 0.23, 0, false);
    // Treppenhäuser bis zur Gebäudehöhe (aus den Kartendaten), Glasband als dunkler Stahl
    for (const [x, z, hw, hd, yaw] of P.stairs) { obox(C, x, z, P.minGround - 0.3, P.base + P.height, hw, hd, yaw, true); obox(S, x, z, P.base + P.height - 0.6, P.base + P.height + 0.15, hw + 0.05, hd + 0.05, yaw, true); }
    // ---------- Rampentürme ----------
    for (const t of P.towers) {
      const turns = P.levels - 1, seg = opts.mobile ? 28 : 40, N = turns * seg, ang = (f: number) => t.open + f * Math.PI * 2;
      const yAt = (f: number) => P.base + f * P.floorH, pt = (r: number, f: number, y: number): V => [t.cx + Math.sin(ang(f)) * r, y, t.cz + Math.cos(ang(f)) * r];
      const gapA = 3.4 / t.r;
      for (let i = 0; i < N; i++) {
        const f0 = i / seg, f1 = (i + 1) / seg, y0 = yAt(f0), y1 = yAt(f1), arcIn = (f1 - f0) * Math.PI * 2;
        const uv = (r: number) => [[ang(f0) * r, 0], [ang(f1) * r, 0]];
        // Fahrbahn oben (Boden-Mesh) und Unterseite/Kanten (Beton)
        face(F, [pt(t.rIn, f0, y0), pt(t.rOut, f0, y0), pt(t.rOut, f1, y1), pt(t.rIn, f1, y1)], [0, 1, 0], [[uv(t.rIn)[0][0], t.rIn], [uv(t.rOut)[0][0], t.rOut], [uv(t.rOut)[1][0], t.rOut], [uv(t.rIn)[1][0], t.rIn]]);
        face(C, [pt(t.rIn, f0, y0 - TH), pt(t.r, f0, y0 - TH), pt(t.r, f1, y1 - TH), pt(t.rIn, f1, y1 - TH)], [0, -1, 0]);
        face(C, [pt(t.rIn, f0, y0 - TH), pt(t.rIn, f1, y1 - TH), pt(t.rIn, f1, y1), pt(t.rIn, f0, y0)], [-Math.sin(ang((f0 + f1) / 2)), 0, -Math.cos(ang((f0 + f1) / 2))], [[0, 0], [arcIn * t.rIn, 0], [arcIn * t.rIn, TH], [0, TH]]);
        // spiralförmige Brüstung außen – Lücke an jeder Ebene zum Deck
        const fm = (f0 + f1) / 2, dk = Math.abs(fm - Math.round(fm)) * Math.PI * 2;
        if (dk < gapA && Math.round(fm) <= turns) { face(F, [pt(t.rOut, f0, y0), pt(t.r + 0.02, f0, y0), pt(t.r + 0.02, f1, y1), pt(t.rOut, f1, y1)], [0, 1, 0]); continue; }
        const o = [Math.sin(ang(fm)), 0, Math.cos(ang(fm))] as V, H = 1.1;
        face(C, [pt(t.r, f0, y0 - TH - 0.4), pt(t.r, f1, y1 - TH - 0.4), pt(t.r, f1, y1 + H), pt(t.r, f0, y0 + H)], o, [[0, y0], [arcIn * t.r, y1], [arcIn * t.r, y1 + H], [0, y0 + H]]);
        face(C, [pt(t.rOut, f0, y0), pt(t.rOut, f1, y1), pt(t.rOut, f1, y1 + H), pt(t.rOut, f0, y0 + H)], [-o[0], 0, -o[2]], [[0, y0], [arcIn * t.r, y1], [arcIn * t.r, y1 + H], [0, y0 + H]]);
        face(C, [pt(t.rOut, f0, y0 + H), pt(t.r, f0, y0 + H), pt(t.r, f1, y1 + H), pt(t.rOut, f1, y1 + H)], [0, 1, 0]);
      }
      // Ein-/Ausfahrt an jeder Ebene: flache Schwelle über die Wand bis aufs Deck (Lücke zwischen Kreis und Deckkante schließen)
      for (let k = 0; k < P.levels; k++) {
        const ox = Math.sin(t.open), oz = Math.cos(t.open), sx = oz, sz = -ox; let d = t.r; while (d < t.r + 6 && !pip(t.cx + ox * d, t.cz + oz * d, ring)) d += 0.1;
        const y = Y(k) + 0.004, a = t.rOut - 0.1, b = d + 0.4, w = 2.9;
        face(F, [[t.cx + ox * a - sx * w, y, t.cz + oz * a - sz * w], [t.cx + ox * b - sx * w, y, t.cz + oz * b - sz * w], [t.cx + ox * b + sx * w, y, t.cz + oz * b + sz * w], [t.cx + ox * a + sx * w, y, t.cz + oz * a + sz * w]], [0, 1, 0]);
        if (k > 0) face(C, [[t.cx + ox * a - sx * w, y - TH, t.cz + oz * a - sz * w], [t.cx + ox * b - sx * w, y - TH, t.cz + oz * b - sz * w], [t.cx + ox * b + sx * w, y - TH, t.cz + oz * b + sz * w], [t.cx + ox * a + sx * w, y - TH, t.cz + oz * a + sz * w]], [0, -1, 0]);
        // Ebenen-Schild an der Turmöffnung (beidseitig lesbar)
        const cell = Math.min(10, k + 1), sy = Y(k) + 2.05, hx = t.cx + ox * (t.r + 0.3), hz = t.cz + oz * (t.r + 0.3);
        face(Sg, [[hx - sx * 0.45, sy, hz - sz * 0.45], [hx + sx * 0.45, sy, hz + sz * 0.45], [hx + sx * 0.45, sy + 0.5, hz + sz * 0.45], [hx - sx * 0.45, sy + 0.5, hz - sz * 0.45]], [ox, 0, oz], [[cell / 11, 0], [(cell + 1) / 11, 0], [(cell + 1) / 11, 1], [cell / 11, 1]]);
      }
      // Kern (Säule in der Mitte) und Boden im Erdgeschoss
      const segs = opts.mobile ? 12 : 20;
      for (let i = 0; i < segs; i++) { const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2, r = t.rCore;
        face(C, [[t.cx + Math.sin(a0) * r, P.minGround - 0.3, t.cz + Math.cos(a0) * r], [t.cx + Math.sin(a1) * r, P.minGround - 0.3, t.cz + Math.cos(a1) * r], [t.cx + Math.sin(a1) * r, Y(top) + 1.1, t.cz + Math.cos(a1) * r], [t.cx + Math.sin(a0) * r, Y(top) + 1.1, t.cz + Math.cos(a0) * r]], [Math.sin((a0 + a1) / 2), 0, Math.cos((a0 + a1) / 2)], [[a0 * r, 0], [a1 * r, 0], [a1 * r, 5], [a0 * r, 5]]);
        const R = t.r;
        face(F, [[t.cx + Math.sin(a0) * r, Y(0) - 0.01, t.cz + Math.cos(a0) * r], [t.cx + Math.sin(a0) * R, Y(0) - 0.01, t.cz + Math.cos(a0) * R], [t.cx + Math.sin(a1) * R, Y(0) - 0.01, t.cz + Math.cos(a1) * R], [t.cx + Math.sin(a1) * r, Y(0) - 0.01, t.cz + Math.cos(a1) * r]], [0, 1, 0]);
        face(C, [[t.cx + Math.sin(a0) * R, P.minGround - 0.3, t.cz + Math.cos(a0) * R], [t.cx + Math.sin(a1) * R, P.minGround - 0.3, t.cz + Math.cos(a1) * R], [t.cx + Math.sin(a1) * R, Y(0), t.cz + Math.cos(a1) * R], [t.cx + Math.sin(a0) * R, Y(0), t.cz + Math.cos(a0) * R]], [Math.sin((a0 + a1) / 2), 0, Math.cos((a0 + a1) / 2)]);
      }
      // Kappe auf dem Kern
      const c0 = C.count; C.vert(t.cx, Y(top) + 1.1, t.cz, 0, 1, 0, 0, 0);
      for (let i = 0; i <= segs; i++) { const a = i / segs * Math.PI * 2; C.vert(t.cx + Math.sin(a) * t.rCore, Y(top) + 1.1, t.cz + Math.cos(a) * t.rCore, 0, 1, 0, Math.sin(a), Math.cos(a)); }
      for (let i = 0; i < segs; i++) C.tri(c0, c0 + 1 + i, c0 + 2 + i);
    }
    // ---------- Einfahrts-Rampen (von der Straße auf Ebene 0) ----------
    for (const e of P.entries) {
      const L = Math.hypot(e.x1 - e.x0, e.z1 - e.z0); if (L < 0.2) continue;
      const ux = (e.x1 - e.x0) / L, uz = (e.z1 - e.z0) / L, sx = uz, sz = -ux, w = 3.2, y1 = Y(0) + 0.002, ex = e.x0 - ux * 1.5, ez = e.z0 - uz * 1.5, y0 = Math.min(e.y0, height(ex, ez)) + 0.03;
      face(F, [[ex - sx * w, y0, ez - sz * w], [e.x1 - sx * w, y1, e.z1 - sz * w], [e.x1 + sx * w, y1, e.z1 + sz * w], [ex + sx * w, y0, ez + sz * w]], [0, 1, 0], [[0, -w], [L, -w], [L, w], [0, w]]);
      for (const sd of [-1, 1]) face(C, [[ex + sx * w * sd, y0 - 0.5, ez + sz * w * sd], [e.x1 + sx * w * sd, P.minGround - 0.3, e.z1 + sz * w * sd], [e.x1 + sx * w * sd, y1, e.z1 + sz * w * sd], [ex + sx * w * sd, y0, ez + sz * w * sd]], [sx * sd, 0, sz * sd]);
      // Einfahrtsschild „P“ über der Einfahrt
      const hx = e.x0 + ux * 0.4 + sx * (w + 0.3), hz = e.z0 + uz * 0.4 + sz * (w + 0.3), y = Y(0);
      obox(S, hx, hz, y, y + 3.2, 0.05, 0.05, 0, true);
      face(Sg, [[hx - sx * 0.6, y + 2.2, hz - sz * 0.6], [hx + sx * 0.6, y + 2.2, hz + sz * 0.6], [hx + sx * 0.6, y + 3.4, hz + sz * 0.6], [hx - sx * 0.6, y + 3.4, hz - sz * 0.6]], [-ux, 0, -uz], [[0, 0], [1 / 11, 0], [1 / 11, 1], [0, 1]]);
    }
    // ---------- Markierungen: Stellplatz-Trennlinien, Gassen-Mittellinie ----------
    const seen = new Set<string>();
    for (const s of P.stalls) {
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), rx = fz, rz = -fx, y = s.y + 0.012;
      for (const sd of [-1, 1]) {
        const cx = s.x + rx * 1.25 * sd, cz = s.z + rz * 1.25 * sd, key = Math.round(cx * 5) + ',' + Math.round(cz * 5) + ',' + s.level; if (seen.has(key)) continue; seen.add(key);
        face(M, [[cx - rx * 0.06 - fx * 2.45, y, cz - rz * 0.06 - fz * 2.45], [cx + rx * 0.06 - fx * 2.45, y, cz + rz * 0.06 - fz * 2.45], [cx + rx * 0.06 + fx * 2.45, y, cz + rz * 0.06 + fz * 2.45], [cx - rx * 0.06 + fx * 2.45, y, cz - rz * 0.06 + fz * 2.45]], [0, 1, 0]);
      }
    }
    for (let k = 0; k < P.levels; k++) for (const a of P.aisles) {
      const L = Math.hypot(a.bx - a.ax, a.bz - a.az), ux = (a.bx - a.ax) / L, uz = (a.bz - a.az) / L, sx = uz * 0.06, sz = -ux * 0.06, y = Y(k) + 0.012;
      for (let s = 3; s + 2 < L - 3; s += 5) face(M, [[a.ax + ux * s - sx, y, a.az + uz * s - sz], [a.ax + ux * (s + 2) - sx, y, a.az + uz * (s + 2) - sz], [a.ax + ux * (s + 2) + sx, y, a.az + uz * (s + 2) + sz], [a.ax + ux * s + sx, y, a.az + uz * s + sz]], [0, 1, 0]);
      // Leuchtbänder unter der Decke (nicht auf dem Dach) bzw. Mastleuchten auf dem Dach
      for (let s = 3.75; s < L; s += 7.5) {
        const x = a.ax + ux * s, z = a.az + uz * s, yaw = Math.atan2(ux, uz);
        if (k < top) obox(Lm, x, z, Y(k + 1) - TH - 0.09, Y(k + 1) - TH - 0.02, 0.07, 0.7, yaw, false, true);
        else if (Math.round(s / 7.5) % 3 === 0) { obox(S, x + uz * 3.3, z - ux * 3.3, Y(k), Y(k) + 5, 0.06, 0.06, 0, true); obox(Lm, x + uz * 3.0, z - ux * 3.0, Y(k) + 4.85, Y(k) + 4.95, 0.12, 0.35, yaw + Math.PI / 2, false, true); }
      }
    }
    // ---------- Meshes, Kollision ----------
    const tag = P.name.replace(/[^A-Za-z]/g, '').toLowerCase();
    const mk = (g: GeoBuilder, name: string, mat: PBRMaterial | StandardMaterial, coll: 'ground' | 'solid' | null) => {
      const m = g.build(name + '_' + tag, scene, mat); if (!m) return null; m.receiveShadows = true; out.meshes.push(m);
      if (coll) { new PhysicsAggregate(m, PhysicsShapeType.MESH, { mass: 0, friction: coll === 'ground' ? 0.9 : 0.6 }, scene); (coll === 'ground' ? out.ground : out.solid).push(m); }
      return m;
    };
    mk(F, 'parkhaus_boden', floorMat, 'ground'); mk(C, 'parkhaus_beton', concrete, 'solid'); mk(S, 'parkhaus_stahl', steel, null); mk(M, 'parkhaus_markierung', paint, null);
    const lm = mk(Lm, 'parkhaus_lampen', lampMat, null); if (lm) out.lamps.push(lm); mk(Sg, 'parkhaus_schilder', signMat, null);
    void edgeDist;
  }
  return out;
}
