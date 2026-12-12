/**
 * Baut Qasrbourg komplett aus Code – ohne Modelldateien (schneller Download, läuft auf jedem Handy).
 * Ergebnis: Gelände, Fluss, Straßen und ein zusammengefasstes Netz pro Bezirk (wenige Zeichenaufrufe).
 */
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Geo, buildTiled, hex, shade, mixc, type RGBA } from '../render/geo';
import { MAT } from '../render/textures';
import { DISTRICTS, ROADS, BRIDGE, LOW_BRIDGES, WORLD, heightAt, bridgeDeck, isWater, riverX, RIVER_W, roadDist, districtAt, plateauEdge, rng, PLATEAU_H } from './layout';
import { addBox, addCircle, occupied, reserve } from './collide';
import { P } from '../game/pois';
import type { Look } from '../render/toon';

export interface World { meshes: Mesh[]; detail: Mesh[]; animate: ((t: number, dt: number) => void)[]; prism: Mesh; solarRoof: Mesh; festival: Mesh }
const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length) % a.length];

// ---------------- Farben ----------------
const GRASS: Record<string, RGBA> = {
  weiss: hex('#8fc26a'), lila: hex('#7fb865'), rot: hex('#c9a865'), blau: hex('#62b86e'), gelb: hex('#94c75a'), gruen: hex('#45b456'), orange: hex('#a7c160'),
};
const ROCK = hex('#b8996e'), SAND = hex('#d6c08e'), PLAZA = hex('#d8c8a8'), BED = hex('#4a6a62');

function grassAt(x: number, z: number): RGBA {
  let ws = 0; const c: RGBA = [0, 0, 0, 0];
  for (const d of DISTRICTS) { const q = ((x - d.x) ** 2 + (z - d.z) ** 2) / (d.r * d.r); const w = 1 / (q * q * q + 0.002); ws += w; const g = GRASS[d.id]; c[0] += g[0] * w; c[1] += g[1] * w; c[2] += g[2] * w; }
  return [c[0] / ws, c[1] / ws, c[2] / ws, 0];
}

// ---------------- Gelände ----------------
function terrain(scene: Scene, mat: ShaderMaterial, low: boolean): Mesh[] {
  const N = low ? 140 : 170, S = WORLD * 2, step = S / N;
  const pos: number[] = [], col: number[] = [], idx: number[] = [], uv: number[] = [], w2: number[] = [];
  const r = rng(7);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = -WORLD + i * step, z = -WORLD + j * step, y = heightAt(x, z);
    pos.push(x, y, z);
    const slope = Math.hypot(heightAt(x + 1.5, z) - heightAt(x - 1.5, z), heightAt(x, z + 1.5) - heightAt(x, z - 1.5)) / 3;
    let c = grassAt(x, z), wSand = 0, wRock = 0, wPlaza = 0;
    const rd = Math.abs(x - riverX(z));
    if (rd < RIVER_W * 0.55) { c = BED; wSand = 1; } else if (rd < RIVER_W * 0.95) { const t = (rd - RIVER_W * 0.55) / (RIVER_W * 0.4); c = mixc(SAND, c, t); wSand = 1 - t; }
    if (slope > 0.55) { const t = Math.min(1, (slope - 0.55) * 2); c = mixc(c, ROCK, t); wRock = t; }
    if (Math.hypot(x - P.hub.x, z - P.hub.z) < 40) { c = PLAZA; wPlaza = 1; wSand = wRock = 0; }
    const v = 0.96 + r() * 0.06; col.push(c[0] * v, c[1] * v, c[2] * v, wPlaza);
    uv.push(x, z); w2.push(wSand, wRock);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const nrm: number[] = []; VertexData.ComputeNormals(pos, idx, nrm);
  // in Kacheln zerlegen (Normalen vorher über das Ganze gerechnet → keine Nähte)
  const ms = buildTiled('gelaende', scene, [{ pos, nrm, col, uv, mt: w2, idx }], 128);
  for (const m of ms) m.material = mat;
  return ms;
}

function water(scene: Scene, mat: ShaderMaterial): Mesh {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], nrm: number[] = [], uvs: number[] = [];
  let n = 0;
  for (let z = -WORLD; z <= WORLD; z += 4) {
    const x = riverX(z), w = RIVER_W * 0.62;
    pos.push(x - w, -0.55, z, x + w, -0.55, z); nrm.push(0, 1, 0, 0, 1, 0); col.push(0.2, 0.5, 0.7, 0, 0.2, 0.5, 0.7, 0); uvs.push(0, 0, 0, 0);
    if (n) { const a = (n - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    n++;
  }
  const vd = new VertexData(); vd.positions = pos; vd.indices = idx; vd.normals = nrm; vd.colors = col; vd.uvs = uvs; vd.uvs2 = uvs;
  const m = new Mesh('fluss', scene); vd.applyToMesh(m); m.material = mat; m.isPickable = false;
  return m;
}

// ---------------- Straßen ----------------
function roads(g: Geo) {
  for (const r of ROADS) {
    const main = r.kind === 'haupt', bridge = r.kind === 'bruecke';
    const asph = bridge ? hex('#a39587') : main ? hex('#626877') : hex('#c7b394'), curb = main ? hex('#d9d4cc') : shade(asph, 0.85);
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 2.5));
      const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
      const row = (t: number) => {
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const across = [-r.w / 2, -r.w / 2 + 0.5, r.w / 2 - 0.5, r.w / 2];
        return across.map(o => { const px = x + nx * o, pz = z + nz * o; const h = bridge ? (bridgeDeck(px, pz) ?? heightAt(px, pz)) : Math.max(heightAt(px, pz), lowAt(px, pz)); return [px, h + 0.14, pz] as [number, number, number]; });
      };
      let prev = row(0);
      for (let k = 1; k <= n; k++) {
        const cur = row(k / n);
        for (let s = 0; s < 3; s++) g.m(s === 1 ? (main ? MAT.asphalt : MAT.pflaster) : MAT.platten).quad(prev[s + 1], prev[s], cur[s], cur[s + 1], s === 1 ? asph : curb);
        g.m(0);
        // Mittellinie (gestrichelt) auf Hauptstraßen
        if (main && k % 2 === 0) {
          const m0 = row((k - 0.8) / n), m1 = row((k - 0.2) / n);
          const c0 = [(m0[1][0] + m0[2][0]) / 2, (m0[1][1] + m0[2][1]) / 2 + 0.02, (m0[1][2] + m0[2][2]) / 2], c1 = [(m1[1][0] + m1[2][0]) / 2, (m1[1][1] + m1[2][1]) / 2 + 0.02, (m1[1][2] + m1[2][2]) / 2];
          const q = 0.12; g.quad([c0[0] + nx * q, c0[1], c0[2] + nz * q], [c0[0] - nx * q, c0[1], c0[2] - nz * q], [c1[0] - nx * q, c1[1], c1[2] - nz * q], [c1[0] + nx * q, c1[1], c1[2] + nz * q], hex('#f2efe6'));
        }
        prev = cur;
      }
    }
  }
}
function lowAt(x: number, z: number) {
  for (const b of LOW_BRIDGES) { const dx = b.bx - b.ax, dz = b.bz - b.az, L = dx * dx + dz * dz; const t = Math.max(0, Math.min(1, ((x - b.ax) * dx + (z - b.az) * dz) / L)); if (Math.hypot(x - b.ax - t * dx, z - b.az - t * dz) < b.w / 2 + 0.6) return b.h; }
  return -99;
}

// ---------------- Brücken ----------------
function bigBridge(g: Geo) {
  const stone = hex('#d8c8ad'), dark = hex('#b4a284');
  g.m(MAT.sandstein);
  const z = BRIDGE.z, x0 = BRIDGE.x1, x1 = BRIDGE.x0, w = BRIDGE.w;
  const deck = (x: number) => bridgeDeck(x, z) ?? 16;
  g.at(0, 0, 0);
  for (let x = x0; x < x1; x += 4) {
    const h = deck(x + 2);
    g.box(x + 2, h - 1.6, z, 4.05, 1.4, w + 1, stone, undefined, false);                       // Deck
    for (const s of [-1, 1]) g.box(x + 2, h - 0.2, z + s * (w / 2 + 0.25), 4.05, 1.1, 0.4, dark);   // Brüstung
    addBox(x + 2, z + (w / 2 + 0.35), 4, 0.6, 0, h + 1.0, h - 0.5); addBox(x + 2, z - (w / 2 + 0.35), 4, 0.6, 0, h + 1.0, h - 0.5);
  }
  // großer Bogen über das Tal (wie die Adolphe-Brücke)
  const ax = -42, bx = 46, mid = (ax + bx) / 2, span = (bx - ax) / 2;
  for (const s of [-1, 1]) {
    const zz = z + s * (w / 2 - 1.2);
    for (let i = 0; i < 24; i++) {
      const t0 = i / 24, t1 = (i + 1) / 24, a0 = Math.PI * t0, a1 = Math.PI * t1;
      const p0x = mid - Math.cos(a0) * span, p1x = mid - Math.cos(a1) * span;
      const y0 = Math.sin(a0) * 14 - 0.5, y1 = Math.sin(a1) * 14 - 0.5;
      g.box((p0x + p1x) / 2, Math.min(y0, y1), zz, Math.abs(p1x - p0x) + 0.3, Math.abs(y1 - y0) + 1.8, 2.2, stone);
      // Pfeiler vom Bogen zum Deck
      if (i % 3 === 0 && i > 0) g.box(p0x, y0, zz, 1, deck(p0x) - 1.6 - y0, 1.6, dark);
    }
    for (const px of [ax, bx]) { g.box(px, -1, zz, 4, 2.5, 3.2, dark); }
  }
  for (const px of [ax, bx]) addBox(px, z, 4, w, 0, 1.5);
  // Seitenpfeiler über den Hängen
  for (let x = x0 + 8; x < x1 - 4; x += 12) {
    if (x > ax - 4 && x < bx + 4) continue;
    const h = deck(x), t = heightAt(x, z);
    if (h - t < 2.5) continue;
    g.box(x, t - 1, z, 3, h - t - 0.6, w - 1, dark);
    addBox(x, z, 3, w - 1, 0, h - 1.8);
  }
  // Laternen auf der Brücke
  g.m(0);
  for (let x = x0 + 6; x < x1; x += 18) for (const s of [-1, 1]) lamp(g, x, deck(x), z + s * (w / 2 - 0.2), 'lux');
}
function lowBridges(g: Geo) {
  for (const b of LOW_BRIDGES) {
    const dx = b.bx - b.ax, dz = b.bz - b.az, L = Math.hypot(dx, dz), rot = Math.atan2(dx, dz);
    g.at((b.ax + b.bx) / 2, 0, (b.az + b.bz) / 2, rot); g.m(MAT.sandstein);
    g.box(0, -0.6, 0, b.w, b.h + 0.5, L, hex('#cbb79a'), undefined, false);
    for (const s of [-1, 1]) g.box(s * (b.w / 2 - 0.2), b.h, 0, 0.4, 0.9, L, hex('#a8957a'));
    g.box(0, -2.5, 0, b.w - 2, 2, 2.5, hex('#a8957a'));
    for (const s of [-1, 1]) { const cx = (b.ax + b.bx) / 2 + Math.cos(rot) * s * (b.w / 2 - 0.2), cz = (b.az + b.bz) / 2 - Math.sin(rot) * s * (b.w / 2 - 0.2); addBox(cx, cz, 0.5, L, rot, b.h + 0.8, b.h - 0.6); }
  }
  g.at(0, 0, 0); g.m(0);
}

// ---------------- Ausstattung ----------------
function lamp(g: Geo, x: number, y: number, z: number, style: string) {
  g.at(0, 0, 0); g.fine().m(MAT.metall);
  if (style === 'souk') {
    g.cyl(x, y, z, 0.07, 3.2, 5, hex('#3a2a22'));
    const c = pick(Math.random, [hex('#ff5a5a', 1), hex('#ffb347', 1), hex('#5ad1ff', 1), hex('#c77dff', 1)]);
    g.sphere(x, y + 3.35, z, 0.32, c, 6, 4, 1.3);
  } else if (style === 'campus') {
    g.box(x, y, z, 0.16, 4.5, 0.16, hex('#c9ccd4')); g.box(x, y + 4.5, z, 0.5, 0.12, 0.25, hex('#fff6dc', 1));
  } else {
    g.cyl(x, y, z, 0.09, 3.6, 5, hex('#24262e')); g.cyl(x, y + 3.6, z, 0.22, 0.5, 5, hex('#ffe2a0', 1), 0.3); g.cyl(x, y + 4.1, z, 0.3, 0.25, 5, hex('#24262e'), 0.05);
  }
  g.m(0).fine(false); addCircle(x, z, 0.25);
}
function tree(g: Geo, x: number, z: number, kind: string, r: () => number, y = heightAt(x, z)) {
  g.at(0, 0, 0);
  const s = 0.8 + r() * 0.5;
  if (kind === 'palm') {
    const h = 6 * s; g.m(MAT.holz).cyl(x, y, z, 0.25, h, 6, hex('#8a6a4a'), 0.17); g.m(MAT.laub);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + r(), lx = Math.cos(a) * 2.6 * s, lz = Math.sin(a) * 2.6 * s;
      g.poly([[x, y + h + 0.3, z], [x + lx + lz * 0.25, y + h - 1.0, z + lz - lx * 0.25], [x + lx - lz * 0.25, y + h - 1.0, z + lz + lx * 0.25]], hex('#3fa65a'));
      g.poly([[x, y + h + 0.3, z], [x + lx - lz * 0.25, y + h - 1.0, z + lz + lx * 0.25], [x + lx + lz * 0.25, y + h - 1.0, z + lz - lx * 0.25]], hex('#2f8a48'));
    }
  } else if (kind === 'cypress') {
    g.m(MAT.holz).cyl(x, y, z, 0.15, 1, 5, hex('#6a4a32')); g.m(MAT.laub).smooth(x, y + 3, z, 3).cyl(x, y + 0.8, z, 0.9 * s, 6.5 * s, 9, hex('#2f7a48'), 0.05); g.flat();
  } else if (kind === 'bloom') {
    g.m(MAT.holz).cyl(x, y, z, 0.18, 2.2 * s, 6, hex('#6a4a32'), 0.12); g.m(MAT.laub);
    g.sphere(x, y + 2.8 * s, z, 1.8 * s, pick(r, [hex('#ffb3c8'), hex('#ffd1e0'), hex('#f7a6d8'), hex('#fff0a8')]), 8, 6, 0.85);
  } else {
    const trunk = kind === 'birch' ? hex('#e8e4dc') : hex('#6a4a32');
    g.m(MAT.holz).cyl(x, y, z, 0.22, 2.6 * s, 6, trunk, 0.15); g.m(MAT.laub);
    const green = pick(r, [hex('#58b85a'), hex('#4caa52'), hex('#6cc460'), hex('#3f9c55')]);
    g.sphere(x, y + 3.4 * s, z, 2.1 * s, green, 8, 6, 0.9);
    // Nebenkronen nur in der Nähe (aus der Ferne reicht die Hauptkrone)
    g.fine(); g.sphere(x + 0.9 * s, y + 4.3 * s, z + 0.3, 1.3 * s, shade(green, 1.08), 7, 5);
    g.sphere(x - 0.8 * s, y + 3.9 * s, z - 0.6 * s, 1.2 * s, shade(green, 0.95), 7, 5); g.fine(false);
  }
  g.m(0); addCircle(x, z, 0.45);
}
function stall(g: Geo, x: number, z: number, rot: number, r: () => number) {
  const y = heightAt(x, z), cloth = pick(r, [hex('#e0344f'), hex('#f2a33a'), hex('#2aa198'), hex('#8e44ad'), hex('#f5d547')]);
  g.at(x, y, z, rot);
  g.m(MAT.holz).box(0, 0, 0, 3, 0.95, 1.6, hex('#8a5a3a'));
  for (const sx of [-1.4, 1.4]) for (const sz of [-0.7, 0.7]) g.box(sx, 0, sz, 0.1, 2.5, 0.1, hex('#5a3a2a'));
  g.m(0); awning(g, 0, 2.3, -0.9, 3.4, 2.1, cloth, hex('#f6efe0'));
  g.m(MAT.holz).box(0, 0.95, 0.35, 2.8, 0.25, 0.7, hex('#a87a52')); g.m(0);
  for (let i = 0; i < 5; i++) g.sphere(-1.1 + i * 0.55, 1.1, 0.2, 0.22, pick(r, [hex('#ff6b3d'), hex('#ffd23f'), hex('#7bc950'), hex('#c0392b'), hex('#a0522d')]), 5, 3);
  g.at(0, 0, 0); g.m(0); addBox(x, z, 3.2, 1.8, rot, y + 1);
}

// ---------------- Gebäude ----------------
type Style = 'lux' | 'grund' | 'souk' | 'campus' | 'cite' | 'garden' | 'grand';
const styleOf = (id: string): Style => ({ weiss: 'grand', lila: 'lux', rot: 'souk', blau: 'grund', gelb: 'campus', gruen: 'garden', orange: 'cite' } as Record<string, Style>)[id];

const SHUTTER = [hex('#3f6b55'), hex('#3a5a86'), hex('#8a3a3a'), hex('#6a7a5a'), hex('#4a4a5a')];
/**
 * Fensterreihen auf einer Fassade (lokal: Fassade liegt bei z, schaut nach +z).
 * Jedes Fenster: helle Umrahmung, Glas (nachts leuchtend), Schattenkante oben (wirkt wie eine Laibung),
 * Sprossenkreuz, Fensterbank; je nach Stil Fensterläden aus Holz.
 */
function windowsFace(g: Geo, w: number, floors: number, fh: number, z: number, r: () => number, kind: 'tall' | 'arch' | 'band' | 'small', y0 = 0, skipGround = false, shutters = false) {
  const n = Math.max(1, Math.floor(w / (kind === 'band' ? 99 : 2.4)));
  const shut = pick(r, SHUTTER);
  const lit = (): RGBA => r() < 0.45 ? hex('#ffd99a', 0.85) : hex('#40607f', 0.0);
  for (let f = skipGround ? 1 : 0; f < floors; f++) {
    const yb = y0 + f * fh + fh * 0.3;
    if (kind === 'band') {
      g.m(MAT.metall).quad([-w / 2 + 0.5, yb - 0.15, z + 0.01], [w / 2 - 0.5, yb - 0.15, z + 0.01], [w / 2 - 0.5, yb + fh * 0.5 + 0.15, z + 0.01], [-w / 2 + 0.5, yb + fh * 0.5 + 0.15, z + 0.01], hex('#e4e7ec'));
      g.m(0).quad([-w / 2 + 0.6, yb, z + 0.03], [w / 2 - 0.6, yb, z + 0.03], [w / 2 - 0.6, yb + fh * 0.5, z + 0.03], [-w / 2 + 0.6, yb + fh * 0.5, z + 0.03], r() < 0.5 ? hex('#ffe0a8', 0.75) : hex('#5d88b0', 0.05));
      g.fine(); for (let x = -w / 2 + 2.2; x < w / 2 - 1; x += 2.2) g.quad([x - 0.05, yb, z + 0.04], [x + 0.05, yb, z + 0.04], [x + 0.05, yb + fh * 0.5, z + 0.04], [x - 0.05, yb + fh * 0.5, z + 0.04], hex('#c9ced6')); g.fine(false);
      continue;
    }
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * (w / n), ww = kind === 'small' ? 0.7 : 0.95, hh = kind === 'small' ? 0.9 : fh * 0.5;
      if (kind === 'arch') {
        g.m(MAT.sandstein).arch(x, yb - 0.12, z + 0.01, ww + 0.22, hh + 0.42, hex('#d9c3a0'));
        g.m(0).arch(x, yb, z + 0.03, ww - 0.1, hh + 0.12, lit());
        g.fine().m(MAT.holz).box(x, yb - 0.12, z + 0.08, ww + 0.1, 0.08, 0.16, hex('#8a6a4a')); g.fine(false);
        continue;
      }
      // Umrahmung + Glas + Laibungs-Schatten oben + Sprossen
      g.m(MAT.sandstein).quad([x - ww / 2 - 0.14, yb - 0.14, z + 0.01], [x + ww / 2 + 0.14, yb - 0.14, z + 0.01], [x + ww / 2 + 0.14, yb + hh + 0.18, z + 0.01], [x - ww / 2 - 0.14, yb + hh + 0.18, z + 0.01], hex('#f3eee4'));
      const gl = lit();
      g.m(0).quad([x - ww / 2, yb, z + 0.03], [x + ww / 2, yb, z + 0.03], [x + ww / 2, yb + hh, z + 0.03], [x - ww / 2, yb + hh, z + 0.03], gl);
      g.fine().quad([x - ww / 2, yb + hh - 0.16, z + 0.035], [x + ww / 2, yb + hh - 0.16, z + 0.035], [x + ww / 2, yb + hh, z + 0.035], [x - ww / 2, yb + hh, z + 0.035], [gl[0] * 0.55, gl[1] * 0.55, gl[2] * 0.6, (gl[3] ?? 0) * 0.5]);
      const mu = hex('#ece6da');
      g.quad([x - 0.035, yb, z + 0.04], [x + 0.035, yb, z + 0.04], [x + 0.035, yb + hh, z + 0.04], [x - 0.035, yb + hh, z + 0.04], mu);
      g.quad([x - ww / 2, yb + hh * 0.62 - 0.035, z + 0.04], [x + ww / 2, yb + hh * 0.62 - 0.035, z + 0.04], [x + ww / 2, yb + hh * 0.62 + 0.035, z + 0.04], [x - ww / 2, yb + hh * 0.62 + 0.035, z + 0.04], mu);
      g.m(MAT.sandstein).box(x, yb - 0.2, z + 0.1, ww + 0.4, 0.09, 0.2, hex('#ece4d2'));                 // Fensterbank
      if (shutters && kind === 'tall') {
        g.m(MAT.holz);
        for (const sx of [-1, 1]) { const x0 = x + sx * (ww / 2 + 0.16), x1 = x0 + sx * ww * 0.5; g.quad(sx > 0 ? [x0, yb - 0.05, z + 0.05] : [x1, yb - 0.05, z + 0.05], sx > 0 ? [x1, yb - 0.05, z + 0.05] : [x0, yb - 0.05, z + 0.05], sx > 0 ? [x1, yb + hh + 0.05, z + 0.05] : [x0, yb + hh + 0.05, z + 0.05], sx > 0 ? [x0, yb + hh + 0.05, z + 0.05] : [x1, yb + hh + 0.05, z + 0.05], shut); }
      }
      g.m(0).fine(false);
    }
  }
  g.m(0);
}
/** Fenster auf allen vier Seiten (Drehung jeweils um 90°) */
function allFaces(g: Geo, x: number, y: number, z: number, rot: number, sx: number, sz: number, fn: (w: number, depth: number, front: boolean) => void) {
  g.at(x, y, z, rot); fn(sx, sz / 2, true);
  g.at(x, y, z, rot + Math.PI); fn(sx, sz / 2, false);
  g.at(x, y, z, rot + Math.PI / 2); fn(sz, sx / 2, false);
  g.at(x, y, z, rot - Math.PI / 2); fn(sz, sx / 2, false);
  g.at(x, y, z, rot);
}

/** Eckpfeiler/-quader an den vier Hauskanten (Luxemburger Altstadt) */
function quoins(g: Geo, sx: number, sz: number, y0: number, h: number, col: RGBA) {
  g.m(MAT.sandstein);
  for (const cx of [-1, 1]) for (const cz of [-1, 1]) g.box(cx * (sx / 2 - 0.2), y0, cz * (sz / 2 - 0.2), 0.52, h, 0.52, col);
  g.m(0);
}
/** Haustür mit Rahmen, Stufe und kleinem Vordach */
function door(g: Geo, z: number, col: RGBA, w = 1.3, h = 2.4, canopy = false) {
  g.m(MAT.sandstein).box(0, -0.25, z + 0.35, w + 0.9, 0.3, 0.7, hex('#cfc4b0'));
  g.box(0, 0, z + 0.02, w + 0.36, h + 0.22, 0.08, hex('#efe8da'));
  g.m(MAT.holz).box(0, 0, z + 0.07, w, h, 0.06, col);
  g.fine().m(MAT.metall).box(w * 0.32, h * 0.45, z + 0.12, 0.08, 0.08, 0.06, hex('#d8b25a')); g.fine(false);
  if (canopy) g.m(MAT.schiefer).quad([-w / 2 - 0.5, h + 0.25, z + 0.9], [w / 2 + 0.5, h + 0.25, z + 0.9], [w / 2 + 0.5, h + 0.55, z], [-w / 2 - 0.5, h + 0.55, z], hex('#46505f'));
  g.m(0);
}
/** Markise mit Streifen (zwei Farben) */
function awning(g: Geo, x: number, y: number, z: number, w: number, depth: number, c1: RGBA, c2: RGBA) {
  g.m(MAT.stoff);
  const n = Math.max(3, Math.round(w / 0.45));
  for (let i = 0; i < n; i++) {
    const x0 = x - w / 2 + i * w / n, x1 = x0 + w / n, c = i % 2 ? c1 : c2;
    g.quad([x0, y, z + depth], [x1, y, z + depth], [x1, y + 0.6, z], [x0, y + 0.6, z], c);
    g.quad([x0, y - 0.28, z + depth], [x1, y - 0.28, z + depth], [x1, y, z + depth], [x0, y, z + depth], shade(c, 0.92));   // Volant
  }
  g.m(0);
}
function chimney(g: Geo, x: number, y: number, z: number, h: number) {
  g.fine().m(MAT.ziegel).box(x, y, z, 0.8, h, 0.8, hex('#b06a4e')); g.m(MAT.sandstein).box(x, y + h, z, 1.0, 0.18, 1.0, hex('#d8cbb4')); g.m(0).fine(false);
}

function building(g: Geo, style: Style, x: number, y: number, z: number, rot: number, sx: number, sz: number, r: () => number): number {
  g.at(x, y, z, rot);
  let top = 0;
  if (style === 'lux' || style === 'grund' || style === 'grand') {
    const floors = style === 'grund' ? 2 + Math.floor(r() * 2) : style === 'grand' ? 4 + Math.floor(r() * 2) : 3 + Math.floor(r() * 3), fh = 3;
    const wall = pick(r, [hex('#f3e3c3'), hex('#ecd0ad'), hex('#f2d3cb'), hex('#d3e4d0'), hex('#e9dfcc'), hex('#f2e7b0'), hex('#dcd0ec'), hex('#f6efe6')]);
    const H = floors * fh + 1, stone = hex('#e2d6bf');
    g.grad(-1, 7, 0.16);
    g.m(MAT.sandstein).box(0, -2, 0, sx + 0.12, 3, sz + 0.12, hex('#c8b89c'));                       // Sockel
    g.m(MAT.putz).box(0, 1, 0, sx, H - 1, sz, wall);
    g.m(MAT.sandstein).box(0, 1 + fh - 0.1, 0, sx + 0.24, 0.28, sz + 0.24, hex('#f4efe4'));          // Gurtgesims
    g.box(0, H - 0.35, 0, sx + 0.5, 0.45, sz + 0.5, hex('#f1eadc'));                                  // Traufgesims
    if (style !== 'grund') quoins(g, sx, sz, 1, H - 1.35, stone);
    g.grad(0, 1, 0);
    const shutters = style === 'grund' || (style === 'lux' && r() < 0.6);
    allFaces(g, x, y + 1, z, rot, sx, sz, (w, d, front) => windowsFace(g, w, floors, fh, d, r, 'tall', 0, front, shutters));
    g.at(x, y, z, rot);
    door(g, sz / 2, pick(r, [hex('#5a3a2a'), hex('#2f4f6a'), hex('#5a2a32'), hex('#2e5a44')]), 1.3, 2.4, style === 'grand');
    if (r() < 0.55) { const aw = pick(r, [hex('#c0392b'), hex('#2e86ab'), hex('#27ae60'), hex('#f39c12'), hex('#8e44ad')]); for (const sgn of [-1, 1]) awning(g, sgn * sx / 4, 3.2, sz / 2, 2.6, 1.2, aw, hex('#f6f1e6')); }
    if (r() < 0.6) g.m(MAT.schiefer).mansard(0, H, 0, sx + 0.3, sz + 0.3, 3.4, hex('#4a5566'));
    else g.m(style === 'grund' ? MAT.dachziegel : MAT.schiefer).gable(0, H, 0, sx, sz, 4.2, style === 'grund' ? hex('#b85a42') : hex('#4a5566'), wall);
    g.m(0);
    top = H + 3.5;
    if (style === 'lux' && r() < 0.28) { g.m(MAT.putz).box(0, H + 2.5, 0, 3, 1.2, 3, wall); g.m(MAT.fliesen).dome(0, H + 3.7, 0, 1.8, pick(r, [hex('#2fb5b0'), hex('#e0b050'), hex('#7a5cc8')]), 12, 5, 1); g.m(0); top += 3; }
    if (r() < 0.7) chimney(g, sx / 3, H + 1.2, -sz / 5, 2.2);
  } else if (style === 'souk') {
    const floors = 2 + Math.floor(r() * 2), fh = 3.2, H = floors * fh;
    const wall = pick(r, [hex('#ecd6ab'), hex('#dcae7c'), hex('#f3e9d6'), hex('#cf9566'), hex('#ebc68f'), hex('#f6dfc3'), hex('#e5b3a3')]);
    g.grad(-1, 6, 0.18);
    g.m(r() < 0.4 ? MAT.sandstein : MAT.putz).box(0, -2, 0, sx, H + 2, sz, wall);
    g.m(MAT.sandstein).box(0, H, 0, sx + 0.3, 0.8, sz + 0.3, shade(wall, 0.92), shade(wall, 0.8));
    // Zinnen-Band (orientalische Dachkante)
    for (let i = -sx / 2 + 0.6; i < sx / 2 - 0.3; i += 1.2) { g.box(i, H + 0.8, sz / 2 + 0.05, 0.6, 0.45, 0.3, shade(wall, 0.95)); g.box(i, H + 0.8, -sz / 2 - 0.05, 0.6, 0.45, 0.3, shade(wall, 0.95)); }
    g.grad(0, 1, 0).m(0);
    allFaces(g, x, y, z, rot, sx, sz, (w, d, front) => windowsFace(g, w, floors, fh, d, r, 'arch', 0, front));
    g.at(x, y, z, rot);
    g.m(MAT.fliesen).arch(0, 0, sz / 2 + 0.015, 3.3, 3.3, pick(r, [hex('#2a8a8a'), hex('#3a6ab0'), hex('#c8a040')]));
    g.m(MAT.holz).arch(0, 0, sz / 2 + 0.03, 2.6, 2.9, hex('#5a3a28')); g.m(0);
    const aw = pick(r, [hex('#c8324a'), hex('#2a8a8a'), hex('#e0a030'), hex('#7a3aa0'), hex('#d35400')]);
    awning(g, 0, 3.4, sz / 2, 4.4, 1.8, aw, hex('#f3e7cf'));
    top = H + 0.8;
    const roll = r();
    if (roll < 0.25) { g.m(MAT.putz).box(0, H, 0, 3.6, 1.5, 3.6, wall); g.m(MAT.fliesen).dome(0, H + 1.5, 0, 2.2, pick(r, [hex('#2fb5b0'), hex('#e0b050'), hex('#3a7bd5')]), 14, 6, roll < 0.12 ? 1 : 0); g.m(0); top += 4; }
    else if (roll < 0.33) { g.m(MAT.sandstein).cyl(sx / 3, H, -sz / 3, 0.9, 9, 10, wall); g.cyl(sx / 3, H + 9, -sz / 3, 1.3, 0.5, 10, shade(wall, 0.85)); g.cyl(sx / 3, H + 9.5, -sz / 3, 0.75, 2.2, 10, wall); g.m(MAT.fliesen).dome(sx / 3, H + 11.7, -sz / 3, 0.85, hex('#e0b050'), 10, 5, 1); g.m(0); top += 12; }
    else if (roll < 0.5) { g.m(MAT.metall); for (let i = 0; i < 3; i++) g.box(-sx / 3 + i * sx / 3, H + 0.8, sz / 4, 0.9, 0.6, 0.6, hex('#e8e8e8')); g.m(0); }
  } else if (style === 'campus') {
    const floors = 4 + Math.floor(r() * 5), fh = 3.4, H = floors * fh;
    const brick = r() < 0.3, wall = brick ? hex('#c06a4c') : pick(r, [hex('#eceef2'), hex('#cdd1d9'), hex('#f4f4f4'), hex('#8e96a3'), hex('#d8d2c8')]);
    g.grad(-1, 8, 0.14);
    g.m(brick ? MAT.ziegel : MAT.platten).box(0, -2, 0, sx, H + 2, sz, wall);
    g.m(MAT.metall).box(0, H, 0, sx + 0.2, 0.5, sz + 0.2, hex('#c9ced6'));
    g.grad(0, 1, 0).m(0);
    allFaces(g, x, y, z, rot, sx, sz, (w, d) => windowsFace(g, w, floors, fh, d, r, 'band'));
    g.at(x, y, z, rot);
    g.m(0).box(0, 0, sz / 2 + 0.02, 3.2, 2.8, 0.1, hex('#8fb6d6', 0.4));                               // Glas-Eingang
    // Sonnenkollektoren auf dem Dach (Fortschritt!)
    g.m(MAT.metall);
    for (let i = -sx / 2 + 1.5; i < sx / 2 - 1; i += 2.4) g.quad([i, H + 0.6, -sz / 2 + 1], [i + 1.9, H + 0.6, -sz / 2 + 1], [i + 1.9, H + 1.5, sz / 2 - 1], [i, H + 1.5, sz / 2 - 1], hex('#28487f', 0.12));
    if (r() < 0.3) for (let i = 0; i < 4; i++) g.box(-sx / 2 - 0.3, 0, -sz / 2 + i * sz / 3, 0.35, H, 0.35, hex('#9c4a32'));
    g.m(0);
    top = H + 1.5;
  } else if (style === 'cite') {
    const block = r() < 0.18;
    const floors = block ? 4 + Math.floor(r() * 2) : 2 + Math.floor(r() * 2), fh = 3, H = floors * fh;
    const wall = pick(r, [hex('#f7d8b2'), hex('#f4b47e'), hex('#f8e2ca'), hex('#eaa27c'), hex('#fbe5a3'), hex('#f3c3a3'), hex('#e9c9e0')]);
    const w2 = block ? sx * 1.6 : sx;
    g.grad(-1, 6, 0.16);
    g.m(MAT.sandstein).box(0, -2, 0, w2 + 0.1, 2.6, sz + 0.1, hex('#d8c4a4'));
    g.m(MAT.putz).box(0, 0.6, 0, w2, H - 0.6, sz, wall);
    g.grad(0, 1, 0).m(0);
    allFaces(g, x, y, z, rot, w2, sz, (w, d, front) => windowsFace(g, w, floors, fh, d, r, 'tall', 0, front && !block, !block && r() < 0.5));
    g.at(x, y, z, rot);
    door(g, sz / 2, pick(r, [hex('#2e6b4f'), hex('#8a2f2f'), hex('#2f4f8a')]), 1.2, 2.3);
    for (let f = 1; f < floors; f++) if (r() < 0.6) {
      g.m(MAT.platten).box(0, f * fh, sz / 2 + 0.6, w2 * 0.5, 0.15, 1.2, hex('#e8e2d8'));
      g.m(MAT.metall); for (let i = 0; i <= 8; i++) g.box(-w2 * 0.25 + i * w2 * 0.0625, f * fh + 0.15, sz / 2 + 1.15, 0.05, 0.8, 0.05, hex('#3a3a42'));
      g.box(0, f * fh + 0.95, sz / 2 + 1.15, w2 * 0.5, 0.06, 0.08, hex('#3a3a42')); g.m(0);
      for (let i = 0; i < 4; i++) g.sphere(-w2 * 0.2 + i * w2 * 0.13, f * fh + 0.35, sz / 2 + 0.95, 0.24, pick(r, [hex('#ff5a7a'), hex('#ffb347'), hex('#ff7a5a'), hex('#f9e04b')]), 6, 4);
    }
    if (block) { g.m(MAT.platten).box(0, H, 0, w2 + 0.2, 0.5, sz + 0.2, shade(wall, 0.9)); g.m(0); top = H + 0.5; }
    else {
      g.m(MAT.dachziegel).gable(0, H, 0, w2, sz, 3.6, hex('#c5583c'), wall); g.m(0); top = H + 3.6;
      if (r() < 0.25) g.m(MAT.metall).quad([-w2 / 2 + 0.6, H + 0.55, sz / 2 - 0.2], [w2 / 2 - 0.6, H + 0.55, sz / 2 - 0.2], [w2 / 2 - 0.6, H + 2.95, 0.4], [-w2 / 2 + 0.6, H + 2.95, 0.4], hex('#28487f', 0.1)).m(0);
      else if (r() < 0.6) chimney(g, -w2 / 4, H + 1, -sz / 6, 2.2);
    }
    return block ? top + 1000 : top; // Marker für breiteren Block
  } else { // garden
    if (r() < 0.45) { // Gewächshaus
      const glass = hex('#cfeee6', 0.25); g.m(MAT.metall).box(0, -0.3, 0, sx + 0.1, 0.6, sz + 0.1, hex('#e8ebe8')); g.m(0).box(0, 0.3, 0, sx, 2.3, sz, glass); g.gable(0, 2.6, 0, sx, sz, 2, glass, glass, 0.05); top = 4.6;
      g.m(MAT.metall); for (let i = -sx / 2; i <= sx / 2 + 0.01; i += sx / 4) g.box(i, 0.3, sz / 2 + 0.02, 0.08, 2.3, 0.06, hex('#f4f6f4')); g.m(0);
      for (let i = 0; i < 6; i++) g.m(MAT.laub).sphere(-sx / 2 + 1 + i * (sx - 2) / 5, 0.7, 0, 0.5, pick(r, [hex('#5bbf5a'), hex('#ff6b8a'), hex('#ffd23f')]), 7, 4).m(0);
    } else {
      const wall = pick(r, [hex('#f4eee0'), hex('#e8dcc8'), hex('#dfe8d4')]);
      g.grad(-1.5, 4, 0.16);
      g.m(MAT.sandstein).box(0, -1.5, 0, sx * 0.8 + 0.1, 2.1, sz * 0.8 + 0.1, hex('#cdbd9e'));
      g.m(MAT.putz).box(0, 0.6, 0, sx * 0.8, 3.4, sz * 0.8, wall);
      g.grad(0, 1, 0).m(0);
      allFaces(g, x, y, z, rot, sx * 0.8, sz * 0.8, (w, d) => windowsFace(g, w, 1, 3, d, r, 'small', 0.5, false, true));
      g.at(x, y, z, rot); door(g, sz * 0.4, hex('#4a6a3a'), 1.1, 2.2);
      g.m(MAT.dachziegel).gable(0, 4, 0, sx * 0.8, sz * 0.8, 3, hex('#8a4a3a'), wall); g.m(0); top = 7;
      for (let i = 0; i < 3; i++) { g.m(MAT.holz).box(-sx * 0.3 + i * sx * 0.3, 0, sz * 0.4 + 0.6, 0.7, 0.45, 0.45, hex('#8a6a4a')); g.m(MAT.laub).sphere(-sx * 0.3 + i * sx * 0.3, 0.65, sz * 0.4 + 0.6, 0.38, hex('#6cc460'), 7, 4).m(0); }
    }
  }
  g.grad(0, 1, 0).m(0);
  return top;
}

// ---------------- Wahrzeichen ----------------
function hubPlaza(g: Geo) {
  const { x, z } = P.hub, y = heightAt(x, z);
  // Mosaik-Pflaster: Ringe und ein achtzackiger Stern in den sechs Farben (orientalische Fliesen trifft Luxemburger Platz)
  const cols = ['#ff4d5e', '#ff9a3c', '#ffd93b', '#4fd67a', '#3fa4ff', '#b06bff'].map(c => hex(c));
  g.at(x, y + 0.06, z);
  for (let ring = 0; ring < 9; ring++) {
    const r0 = 10 + ring * 3, r1 = r0 + 3, n = 24 + ring * 6;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
      const base = ring % 3 === 1 ? shade(cols[(i + ring) % 6], 1) : (i + ring) % 2 ? hex('#efe6d2') : hex('#dccfb4');
      const c = ring % 3 === 1 ? mixc(base, hex('#efe6d2'), 0.35) : base;
      const hh = (rr: number, a: number) => heightAt(x + Math.cos(a) * rr, z + Math.sin(a) * rr) - y + 0.06;
      g.m(ring % 3 === 1 ? MAT.fliesen : MAT.platten).quad([Math.cos(a0) * r0, hh(r0, a0), Math.sin(a0) * r0], [Math.cos(a1) * r0, hh(r0, a1), Math.sin(a1) * r0], [Math.cos(a1) * r1, hh(r1, a1), Math.sin(a1) * r1], [Math.cos(a0) * r1, hh(r1, a0), Math.sin(a0) * r1], c);
    }
  }
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, b = (i + 1) / 16 * Math.PI * 2, rr = i % 2 ? 6 : 10; g.poly([[0, 0.02, 0], [Math.cos(b) * (i % 2 ? 10 : 6), 0.02, Math.sin(b) * (i % 2 ? 10 : 6)], [Math.cos(a) * rr, 0.02, Math.sin(a) * rr]], i % 2 ? hex('#3a6ea5') : hex('#e0b050')); }
  g.m(MAT.fliesen);
  g.at(x, y, z); g.m(MAT.sandstein);
  g.cyl(0, 0, 0, 9, 0.7, 24, hex('#e9e2d4'), 9); g.m(0); g.cyl(0, 0.05, 0, 8.2, 0.7, 24, hex('#7fc8e8', 0.3), 8.2);
  g.m(MAT.sandstein).cyl(0, 0, 0, 1.6, 5.5, 12, hex('#efe8da'), 1.1); g.cyl(0, 5.5, 0, 2.6, 0.5, 12, hex('#e2d6bf'), 2.2); g.m(MAT.metall);
  // Kandelaber: Sockel, schlanker Mast, zwei Arme mit Laternen
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2, lx = Math.cos(a) * 14, lz = Math.sin(a) * 14, iron = hex('#23252d'), ca = Math.cos(a + Math.PI / 2), sa = Math.sin(a + Math.PI / 2);
    g.cyl(lx, 0, lz, 0.26, 0.7, 8, iron, 0.2); g.cyl(lx, 0.7, lz, 0.08, 3.4, 6, iron, 0.06); g.sphere(lx, 4.15, lz, 0.12, iron, 6, 4);
    g.box(lx, 3.7, lz, Math.abs(ca) * 1.5 + 0.06, 0.06, Math.abs(sa) * 1.5 + 0.06, iron);
    for (const sd of [-0.72, 0.72]) {
      const hx = lx + ca * sd, hz = lz + sa * sd;
      g.cyl(hx, 3.3, hz, 0.06, 0.12, 6, iron); g.cyl(hx, 3.42, hz, 0.17, 0.42, 6, hex('#ffe6a8', 1), 0.2); g.cyl(hx, 3.84, hz, 0.24, 0.1, 6, iron, 0.04);
    }
    addCircle(x + lx, z + lz, 0.3);
  }
  g.m(MAT.holz);
  // Bänke
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.25; g.at(x + Math.cos(a) * 18, y, z + Math.sin(a) * 18, -a + Math.PI / 2); g.box(0, 0.45, 0, 2.4, 0.12, 0.6, hex('#9a6a42')); g.box(0, 0.6, -0.3, 2.4, 0.6, 0.1, hex('#9a6a42')); g.box(-1, 0, 0, 0.15, 0.45, 0.5, hex('#3a3a3a')); g.box(1, 0, 0, 0.15, 0.45, 0.5, hex('#3a3a3a')); }
  g.m(0); addCircle(x, z, 9.2);
  // Lieferbrett
  const jb = P.jobBoard; g.at(jb.x, heightAt(jb.x, jb.z), jb.z, 0.6); g.box(0, 0, 0, 0.2, 2.6, 0.2, hex('#5a3a2a')); g.box(0, 1.2, 0.1, 2.2, 1.3, 0.1, hex('#3a6ea5')); g.box(0, 1.4, 0.17, 1.8, 0.9, 0.02, hex('#f6f1e2', 0.3));
  g.at(0, 0, 0);
}
function prismMesh(scene: Scene, mat: ShaderMaterial): Mesh {
  const g = new Geo(), cols = ['#ff4d5e', '#ff9a3c', '#ffd93b', '#4fd67a', '#3fa4ff', '#b06bff'];
  const R = 1.4, H = 2.2;
  for (let i = 0; i < 6; i++) {
    const a0 = i / 6 * Math.PI * 2, a1 = (i + 1) / 6 * Math.PI * 2, c = hex(cols[i], 0.9);
    const p0: [number, number, number] = [Math.cos(a0) * R, 0, Math.sin(a0) * R], p1: [number, number, number] = [Math.cos(a1) * R, 0, Math.sin(a1) * R];
    g.poly([[0, H, 0], p0, p1], c); g.poly([[0, -H, 0], p1, p0], shade(c, 0.8));
  }
  const m = g.build('prisma', scene); m.material = mat; m.position.set(P.hub.x, heightAt(P.hub.x, P.hub.z) + 9, P.hub.z);
  return m;
}
function palace(g: Geo) {
  const { x, z } = P.palace, y = heightAt(x, z), wall = hex('#e8dcc6'), rose = hex('#d9a0a8');
  g.at(x, y, z, -0.5);
  g.box(0, -2, 0, 30, 16, 18, wall); g.box(0, 14, 0, 30.4, 0.6, 18.4, hex('#cbbba0'));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { g.cyl(sx * 15, -2, sz * 9, 2.4, 21, 10, rose); g.dome(sx * 15, 19, sz * 9, 2.6, hex('#2fb5b0'), 10, 5, 1); }
  g.box(0, 14, 0, 10, 4, 8, wall); g.dome(0, 18, 0, 5, hex('#e0b050'), 12, 6, 1);
  g.at(x, y, z, -0.5); for (let i = -3; i <= 3; i++) g.arch(i * 3.6, 0, 9.02, 2.4, 4.5, hex('#4a3428'));
  windowsFace(g, 30, 3, 4, 9.03, rng(3), 'arch', 4.5);
  g.at(x, y, z, -0.5 + Math.PI); windowsFace(g, 30, 4, 3.5, 9.03, rng(4), 'tall', 0.5);
  g.at(0, 0, 0); addBox(x, z, 34, 22, -0.5);
}
function bazaar(g: Geo) {
  const { x, z } = P.bazaar, y = heightAt(x, z), wall = hex('#e6c79a');
  g.at(x, y, z, 0.3);
  g.box(0, -2, 0, 26, 9, 16, wall); g.box(0, 7, 0, 26.4, 0.8, 16.4, hex('#c99a66'));
  for (let i = -2; i <= 2; i++) g.dome(i * 5, 7.8, 0, 2.3, i % 2 ? hex('#2fb5b0') : hex('#e0b050'), 10, 5);
  for (let i = -3; i <= 3; i++) { g.arch(i * 3.6, 0, 8.02, 2.6, 5, hex('#3a2a22')); }
  g.cyl(15, -2, -6, 1.3, 24, 8, hex('#f0dfc2')); g.cyl(15, 22, -6, 1.9, 0.6, 8, hex('#c99a66')); g.cyl(15, 22.6, -6, 1, 3, 8, hex('#f0dfc2')); g.dome(15, 25.6, -6, 1.1, hex('#e0b050'), 8, 4, 1);
  g.sphere(15, 23.8, -6, 0.5, hex('#ffcf70', 1), 6, 4);
  g.at(0, 0, 0); addBox(x, z, 26, 16, 0.3); addCircle(x + Math.cos(0.3) * 15 + Math.sin(0.3) * -6, z - Math.sin(0.3) * 15 + Math.cos(0.3) * -6, 1.5);
  // Lichterketten über den Gassen
  const r = rng(11);
  for (let k = 0; k < 6; k++) { const a = rng(k + 30); const px = 180 + a() * 70, pz = -230 + a() * 110; for (let i = 0; i < 9; i++) g.sphere(px + i * 1.4, heightAt(px, pz) + 5 - Math.sin(i / 8 * Math.PI) * 0.8, pz + i * 0.5, 0.16, pick(r, [hex('#ff5a5a', 1), hex('#ffd23f', 1), hex('#5ad1ff', 1), hex('#c77dff', 1)]), 4, 3); }
}
function furnace(g: Geo) {
  const { x, z } = P.furnace, y = heightAt(x, z), rust = hex('#9c4a32'), steel = hex('#6a6e78');
  g.at(x, y, z);
  g.cyl(0, 0, 0, 5, 18, 10, rust, 4); g.cyl(0, 18, 0, 3, 14, 8, rust, 2.2); g.cyl(0, 32, 0, 2.4, 2, 8, steel);
  for (let i = 0; i < 3; i++) g.cyl(-12 - i * 6, 0, -4, 2.6, 30, 10, hex('#c9c9cc'), 2.6);
  g.box(-6, 26, -2, 18, 1, 1, steel); g.box(-6, 10, 0, 1.2, 1.2, 20, steel);
  // Leuchtschrift „Fortschritt“ als warmes Band
  g.box(0, 6, 5.1, 7, 1, 0.2, hex('#ffd93b', 1));
  g.at(0, 0, 0); addCircle(x, z, 5.5); for (let i = 0; i < 3; i++) addCircle(x - 12 - i * 6, z - 4, 2.8);
  const bs = P.botScreen; g.at(bs.x, heightAt(bs.x, bs.z), bs.z, 0.8); g.box(0, 0, 0, 0.3, 2, 0.3, steel); g.box(0, 2, 0, 3.2, 2, 0.3, hex('#1a1a24')); g.box(0, 2.2, 0.17, 2.8, 1.6, 0.02, hex('#ff3355', 1));
  g.at(0, 0, 0);
}
function gardenCenter(g: Geo) {
  const { x, z } = P.gardenCenter, y = heightAt(x, z);
  g.at(x, y, z);
  // Pavillon mit Brunnen (Alhambra trifft Pétrusse-Park)
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.cyl(Math.cos(a) * 5, 0, Math.sin(a) * 5, 0.3, 4.5, 6, hex('#f3ead8')); addCircle(x + Math.cos(a) * 5, z + Math.sin(a) * 5, 0.35); }
  g.cyl(0, 4.5, 0, 5.8, 0.6, 8, hex('#e6d9be')); g.dome(0, 5.1, 0, 5, hex('#3fae8a'), 12, 5, 0.6);
  g.cyl(0, 0, 0, 2.2, 0.8, 10, hex('#e9e2d4'), 2.2); g.cyl(0, 0.05, 0, 1.9, 0.8, 10, hex('#7fc8e8', 0.3), 1.9);
  // Beete
  const r = rng(21);
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, rr = 12 + (i % 2) * 5; const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr; g.box(bx, 0, bz, 3.4, 0.4, 1.6, hex('#7a5a3a')); for (let k = 0; k < 4; k++) g.sphere(bx - 1.2 + k * 0.8, 0.6, bz, 0.4, pick(r, [hex('#ff5d8f'), hex('#ffd23f'), hex('#b06bff'), hex('#ff8c42'), hex('#5bbf5a')]), 5, 3); }
  // Lebensbaum
  g.cyl(22, 0, -14, 0.8, 6, 7, hex('#6a4a32'), 0.5); g.sphere(22, 9, -14, 5.5, hex('#4caa52'), 9, 6, 0.8); g.sphere(25, 11, -12, 3.2, hex('#6cc460'), 7, 5);
  addCircle(x + 22, z - 14, 1);
  g.at(0, 0, 0);
}
function windmills(scene: Scene, g: Geo, mat: ShaderMaterial, anim: ((t: number, dt: number) => void)[]) {
  const spots: [number, number][] = [[-290, 250], [-300, 180], [-280, 300], [-305, 110]];
  for (const [x, z] of spots) {
    const y = heightAt(x, z); g.at(0, 0, 0); g.cyl(x, y, z, 0.9, 34, 8, hex('#f4f4f4'), 0.45); g.box(x, y + 33.5, z + 0.6, 1.4, 1.4, 3, hex('#f4f4f4'));
    const rg = new Geo(); for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; rg.at(0, 0, 0, 0); const c = Math.cos(a), s = Math.sin(a); rg.poly([[c * 0.5 - s * 0.6, s * 0.5 + c * 0.6, 0], [c * 0.5 + s * 0.6, s * 0.5 - c * 0.6, 0], [c * 14, s * 14, 0]], hex('#f7f7f7')); rg.poly([[c * 14, s * 14, 0], [c * 0.5 + s * 0.6, s * 0.5 - c * 0.6, 0], [c * 0.5 - s * 0.6, s * 0.5 + c * 0.6, 0]], hex('#e8e8e8')); }
    rg.sphere(0, 0, 0, 0.8, hex('#dddddd'), 6, 4);
    const rotor = rg.build('rotor', scene); rotor.material = mat; rotor.position.set(x, y + 34.2, z + 2.3);
    const sp = 0.6 + Math.random() * 0.4; anim.push((_t, dt) => { rotor.rotation.z += dt * sp; });
    addCircle(x, z, 1.2);
  }
}
function ferris(scene: Scene, g: Geo, mat: ShaderMaterial, gMat: ShaderMaterial, anim: ((t: number, dt: number) => void)[]) {
  const { x, z } = P.wheel, y = heightAt(x, z), R = 16;
  g.at(x, y, z, 0.4); for (const s of [-1, 1]) { g.box(s * 0, 0, 2.2, 0.6, R + 2, 0.6, hex('#e8e8f0')); g.box(0, 0, -2.2, 0.6, R + 2, 0.6, hex('#e8e8f0')); }
  g.box(-5, 0, 0, 0.5, R * 0.9, 0.5, hex('#e8e8f0')); g.box(5, 0, 0, 0.5, R * 0.9, 0.5, hex('#e8e8f0')); g.box(0, 0, 0, 14, 0.6, 8, hex('#c94a6a'));
  g.at(0, 0, 0); addBox(x, z, 14, 8, 0.4, y + 1);
  const wg = new Geo(), cols = ['#ff4d5e', '#ff9a3c', '#ffd93b', '#4fd67a', '#3fa4ff', '#b06bff'];
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, b = (i + 1) / 24 * Math.PI * 2; for (const zz of [-1.6, 1.6]) wg.box(Math.cos(a) * R, Math.sin(a) * R - 0.2, zz, 0.4, 0.4, 0.4, hex('#f0f0f6', 0.6)); wg.at(0, 0, 0); for (const zz of [-1.6, 1.6]) wg.quad([Math.cos(a) * R, Math.sin(a) * R, zz], [Math.cos(b) * R, Math.sin(b) * R, zz], [Math.cos(b) * (R - 0.4), Math.sin(b) * (R - 0.4), zz], [Math.cos(a) * (R - 0.4), Math.sin(a) * (R - 0.4), zz], hex('#f0f0f6', 0.5)); }
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; wg.at(0, 0, 0, 0); wg.box(Math.cos(a) * R / 2, Math.sin(a) * R / 2 - 0.1, 0, Math.abs(Math.cos(a)) * R + 0.2, Math.abs(Math.sin(a)) * R + 0.2, 0.2, hex('#ddddee')); }
  const wheel = wg.build('riesenrad', scene); wheel.material = mat; wheel.position.set(x, y + R + 2, z); wheel.rotation.y = 0.4;
  // 12 Gondeln als ein Netz mit Instanzen (ein Zeichenaufruf statt zwölf)
  const gg = new Geo(); gg.box(0, -2.2, 0, 1.8, 1.6, 1.6, [1, 1, 1, 1]); gg.dome(0, -0.6, 0, 1, [1, 1, 1, 1], 8, 3);
  const gm = gg.build('gondeln', scene); gm.material = gMat; gm.isPickable = false; gm.alwaysSelectAsActiveMesh = true;
  const gb = new Float32Array(12 * 16), gc = new Float32Array(12 * 4), ca = Math.cos(0.4), sa = Math.sin(0.4);
  for (let i = 0; i < 12; i++) { const h = hex(cols[i % 6]); gc.set([h[0], h[1], h[2], 0.4], i * 4); }
  gm.thinInstanceSetBuffer('matrix', gb, 16, false); gm.thinInstanceSetBuffer('iColor', gc, 4, true);
  anim.push((t) => {
    wheel.rotation.z = t * 0.08;
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2 + t * 0.08, lx = Math.cos(a) * R, o = i * 16;
      gb.fill(0, o, o + 16); gb[o] = ca; gb[o + 2] = -sa; gb[o + 5] = 1; gb[o + 8] = sa; gb[o + 10] = ca; gb[o + 15] = 1;
      gb[o + 12] = x + lx * ca; gb[o + 13] = y + R + 2 + Math.sin(a) * R; gb[o + 14] = z - lx * sa;
    }
    gm.thinInstanceBufferUpdated('matrix');
  });
}
function mill(scene: Scene, g: Geo, mat: ShaderMaterial, anim: ((t: number, dt: number) => void)[]) {
  const { x, z } = P.mill, y = heightAt(x, z) + 0.5;
  g.at(x, y, z, Math.PI / 2); g.box(0, -1.5, 0, 7, 7, 6, hex('#d8cdb8')); g.gable(0, 5.5, 0, 7, 6, 3.4, hex('#46505f'), hex('#d8cdb8')); windowsFace(g, 7, 2, 2.6, 3.01, rng(9), 'small', 0.6);
  g.at(0, 0, 0); addBox(x, z, 6, 7, 0);
  const wg = new Geo(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; wg.box(Math.cos(a) * 2.2, Math.sin(a) * 2.2 - 0.6, 0, 0.3, 1.2, 1.4, hex('#6a4a32')); } wg.cyl(0, -0.7, 0, 0.3, 1.4, 6, hex('#3a2a1a'));
  const w = wg.build('muehlrad', scene); w.material = mat;
  const pivot = new TransformNode('radachse', scene); pivot.position.set(x + 4.2, y + 1.4, z); w.parent = pivot; w.rotation.set(Math.PI / 2, 0, 0); pivot.rotation.y = Math.PI / 2;
  anim.push((_t, dt) => { pivot.rotation.x += dt * 0.6; });
}
function cliffs(g: Geo) {
  // Festungsmauer der Altstadt entlang der Plateaukante (Luxemburger Kasematten) + dunkle Felsöffnungen
  const wall = hex('#cbb894');
  for (let zz = 70; zz < 300; zz += 6) {
    const ex = plateauEdge(zz) + 6, y = heightAt(ex, zz);
    if (Math.abs(zz - BRIDGE.z) < 10 || roadDist(ex, zz).d < 3) continue;
    g.at(0, 0, 0); g.box(ex, y - 1, zz, 1.6, 2.6, 6.1, wall);
    if ((zz / 6 | 0) % 2) g.box(ex, y + 1.6, zz, 1.6, 0.8, 2.4, wall);
    addBox(ex, zz, 1.6, 6, 0, y + 1.6, y - 2);
  }
  for (let k = 0; k < 9; k++) {
    const zz = 90 + k * 20, ex = plateauEdge(zz) - 2.5, y = heightAt(ex - 4, zz);
    g.at(ex - 3.5, y, zz, -Math.PI / 2); g.arch(0, 0.2, 0, 2.2, 3.2, hex('#2a2018')); g.arch(0, 5.5, 0.5, 1.4, 2, hex('#2a2018'));
  }
  // Treppe/Turm an der Kasematten-Stelle
  const c = P.casemates; g.at(c.x + 3, heightAt(c.x, c.z), c.z, -Math.PI / 2); g.arch(0, 0, -1, 3.2, 4.2, hex('#140e0a')); g.at(0, 0, 0);
}
function cafeTables(g: Geo, x: number, z: number, r: () => number) {
  const y = heightAt(x, z); g.at(0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const tx = x + (i % 2) * 3 - 1.5, tz = z + (i >> 1) * 3 - 1.5;
    g.cyl(tx, y, tz, 0.06, 0.75, 5, hex('#2a2a2a')); g.cyl(tx, y + 0.75, tz, 0.5, 0.05, 8, hex('#f0ece4'));
    for (const s of [-1, 1]) { g.box(tx + s * 0.75, y, tz, 0.4, 0.45, 0.4, hex('#7a4a2a')); g.box(tx + s * 0.95, y + 0.45, tz, 0.06, 0.5, 0.4, hex('#7a4a2a')); }
    g.cyl(tx, y + 0.75, tz, 0.03, 1.6, 4, hex('#dddddd')); g.cyl(tx, y + 2.1, tz, 1.3, 0.35, 8, pick(r, [hex('#e0344f'), hex('#2aa198'), hex('#f5d547')]), 0.05);
    addCircle(tx, tz, 0.6);
  }
}

/** Geschäfte bekommen ein Schild/eine Markise in Ladenfarbe */
function shopSign(g: Geo, x: number, z: number, col: string) {
  const y = heightAt(x, z); g.at(x, y, z);
  for (const s of [-1, 1]) g.box(s * 1.3, 0, 0, 0.12, 2.6, 0.12, hex('#4a3a2a'));
  g.quad([-1.8, 2.4, 1], [1.8, 2.4, 1], [1.8, 2.8, -0.8], [-1.8, 2.8, -0.8], hex(col)); g.box(0, 0, 0, 2.6, 1, 1.2, hex('#a0703a'));
  g.at(0, 0, 0); addBox(x, z, 2.8, 1.4, 0, y + 1);
}

export function buildWorld(scene: Scene, look: Look, tierLow: boolean): World {
  const matStatic = look.toon('welt'), anim: ((t: number, dt: number) => void)[] = [];
  const meshes: Mesh[] = [...terrain(scene, look.toon('gelaende', false, ['TERRAIN']), tierLow), water(scene, look.water())];
  const r = rng(1234);
  const geos = new Map<string, Geo>(); DISTRICTS.forEach(d => geos.set(d.id, new Geo()));
  const G = (x: number, z: number) => geos.get(districtAt(x, z).id)!;

  // Freihalten: Wahrzeichen, Figuren, Läden
  for (const [, p] of Object.entries(P)) reserve(p.x, p.z, ('r' in p ? p.r : 5) as number);
  const roadG = new Geo(); roads(roadG); lowBridges(roadG); bigBridge(roadG); cliffs(roadG);
  hubPlaza(G(P.hub.x, P.hub.z)); palace(G(P.palace.x, P.palace.z)); bazaar(G(P.bazaar.x, P.bazaar.z)); furnace(G(P.furnace.x, P.furnace.z)); gardenCenter(G(P.gardenCenter.x, P.gardenCenter.z));
  windmills(scene, G(-290, 200), matStatic, anim); ferris(scene, G(P.wheel.x, P.wheel.z), matStatic, look.toon('gondeln', true), anim); mill(scene, G(P.mill.x, P.mill.z), matStatic, anim);
  cafeTables(G(P.cafeTable.x, P.cafeTable.z), P.cafeTable.x, P.cafeTable.z, r); cafeTables(G(P.campusCafe.x, P.campusCafe.z), P.campusCafe.x + 4, P.campusCafe.z + 4, r);
  for (const [k, c] of [['boutique', '#ff6fb5'], ['atelier', '#b06bff'], ['imbiss', '#ff9a3c'], ['schirm', '#3fa4ff'], ['baeckerei', '#f5c542'], ['campusCafe', '#ffd93b'], ['solar', '#1f3d75'], ['saatgut', '#4fd67a']] as const) shopSign(G(P[k].x, P[k].z), P[k].x, P[k].z - 2.2, c);

  // Gebäude entlang der Straßen
  let count = 0;
  for (const road of ROADS) {
    if (road.kind === 'bruecke') continue;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1], [bx, bz] = road.pts[i], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
      for (let s = 6; s < L - 4; s += 9 + r() * 5) for (const side of [-1, 1]) for (const row of [0, 1]) {
        const px = ax + tx * s, pz = az + tz * s, d = districtAt(px, pz), style = styleOf(d.id);
        if (style === 'garden' && r() < 0.55) continue;
        if (row === 1 && (style === 'campus' || r() < 0.4)) continue;
        const sx = style === 'campus' ? 13 + r() * 8 : style === 'cite' ? 6.5 + r() * 2 : 7 + r() * 3.5, sz = style === 'campus' ? 11 + r() * 6 : 8.5 + r() * 3.5;
        const off = road.w / 2 + 2.6 + sz / 2 + row * (sz + 4);
        const x = px - tz * side * off, z = pz + tx * side * off;
        const rad = Math.hypot(sx * (style === 'cite' ? 1.6 : 1), sz) / 2;
        if (Math.abs(x) > WORLD - 14 || Math.abs(z) > WORLD - 14) continue;
        if (Math.abs(x - riverX(z)) < RIVER_W + rad) continue;
        if (Math.abs(z - BRIDGE.z) < rad + 7 && x < BRIDGE.x0 + 4 && x > BRIDGE.x1 - 4) continue;
        if (roadDist(x, z).d < rad * 0.72) continue;
        // keine Hausecke auf einer anderen Fahrbahn (Kreuzungen, Kurven)
        { const yaw = Math.atan2(-(x - px), -(z - pz)), c = Math.cos(yaw), sn = Math.sin(yaw), hx = sx * (style === 'cite' ? 0.8 : 0.5), hz = sz / 2;
          let bad = false; for (const [lx, lz] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]]) if (roadDist(x + lx * c + lz * sn, z - lx * sn + lz * c).d < 0.8) { bad = true; break; }
          if (bad) continue; }
        if (occupied(x, z, rad * 0.85)) continue;
        const hs = [heightAt(x - sx / 2, z - sz / 2), heightAt(x + sx / 2, z - sz / 2), heightAt(x - sx / 2, z + sz / 2), heightAt(x + sx / 2, z + sz / 2), heightAt(x, z)];
        const lo = Math.min(...hs), hi = Math.max(...hs); if (hi - lo > 3.2) continue;
        const top = building(G(x, z), style, x, lo, z, Math.atan2(-(x - px), -(z - pz)), sx, sz, r);
        const wide = top > 900;
        addBox(x, z, wide ? sx * 1.6 : sx, sz, Math.atan2(-(x - px), -(z - pz)), lo + (wide ? top - 1000 : top));
        count++;
      }
      // Bäume und Laternen am Straßenrand
      for (let s = 4; s < L; s += 12) for (const side of [-1, 1]) {
        const px = ax + tx * s, pz = az + tz * s, off = road.w / 2 + 2.0, x = px - tz * side * off, z = pz + tx * side * off;
        if (isWater(x, z) || occupied(x, z, 0.8) || roadDist(x, z).d < 0.7 || Math.abs(x - riverX(z)) < RIVER_W * 0.8) continue;
        if (Math.abs(z - BRIDGE.z) < 7 && x < BRIDGE.x0 && x > BRIDGE.x1) continue;
        if (LOW_BRIDGES.some(b => Math.hypot(x - (b.ax + b.bx) / 2, z - (b.az + b.bz) / 2) < 14)) continue;
        const st = styleOf(districtAt(x, z).id), y = heightAt(x, z);
        if ((s / 12 | 0) % 2 === 0) lamp(G(x, z), x, y, z, st === 'souk' ? 'souk' : st === 'campus' ? 'campus' : 'lux');
        else if (st !== 'campus' || r() < 0.5) tree(G(x, z), x, z, st === 'souk' || st === 'grand' ? 'palm' : st === 'garden' ? pick(r, ['bloom', 'cypress', 'leaf']) : st === 'campus' ? 'birch' : 'leaf', r);
      }
    }
  }
  // Marktstände im Souk
  for (let k = 0; k < 26; k++) {
    const x = 170 + r() * 95, z = -250 + r() * 140; const rd = roadDist(x, z);
    if (rd.d < 1 || rd.d > 5 || occupied(x, z, 2.2) || districtAt(x, z).id !== 'rot') continue;
    stall(G(x, z), x, z, r() * Math.PI * 2, r);
  }
  // Natur: Bäume auf freien Flächen
  for (let k = 0; k < (tierLow ? 700 : 1300); k++) {
    const x = (r() * 2 - 1) * (WORLD - 6), z = (r() * 2 - 1) * (WORLD - 6), d = districtAt(x, z).id;
    if (Math.abs(x - riverX(z)) < RIVER_W * 0.9 || roadDist(x, z).d < 2 || occupied(x, z, 2.5)) continue;
    const dens = d === 'gruen' ? 0.9 : d === 'blau' ? 0.5 : d === 'orange' ? 0.35 : d === 'gelb' ? 0.3 : 0.18;
    if (r() > dens) continue;
    const slope = Math.abs(heightAt(x + 2, z) - heightAt(x - 2, z)); if (slope > 2.5) continue;
    tree(G(x, z), x, z, d === 'gruen' ? pick(r, ['bloom', 'cypress', 'leaf', 'leaf']) : d === 'rot' || d === 'weiss' ? 'palm' : d === 'gelb' ? 'birch' : 'leaf', r);
  }
  // Grün-Bezirk: Felder mit Blumen und Gemüse
  const gg = geos.get('gruen')!;
  for (let k = 0; k < 90; k++) {
    const x = -300 + r() * 160, z = 40 + r() * 250; if (occupied(x, z, 2) || roadDist(x, z).d < 2) continue;
    const y = heightAt(x, z); gg.at(x, y, z, r() * 3);
    for (let i = 0; i < 5; i++) gg.sphere(i * 0.8 - 1.6, 0.3, 0, 0.35, pick(r, [hex('#ff5d8f'), hex('#ffd23f'), hex('#b06bff'), hex('#5bbf5a'), hex('#ff8c42')]), 5, 3);
  }
  gg.at(0, 0, 0);

  // Alles Statische in 80-m-Kacheln: nur was im Blickfeld liegt, wird gezeichnet
  const all = [...geos.values(), roadG];
  for (const m of buildTiled('welt', scene, all.map(g => g.fine(false)).filter(g => g.count), 96)) { m.material = matStatic; meshes.push(m); }
  const detail = buildTiled('detail', scene, all.map(g => g.detail).filter(a => a.idx.length), 80);
  for (const m of detail) m.material = matStatic;
  console.log(`[Welt] ${count} Gebäude, ${meshes.length} Netze`);

  // Solardach für die Familie Haddad (erscheint nach der Mission)
  const sg = new Geo(), h = P.haddad, hy = heightAt(h.x, h.z);
  sg.at(h.x - 6, hy, h.z, 0); for (let i = 0; i < 4; i++) sg.quad([-3 + i * 1.6, 6.6, -2], [-1.6 + i * 1.6, 6.6, -2], [-1.6 + i * 1.6, 7.4, 1], [-3 + i * 1.6, 7.4, 1], hex('#1f3d75', 0.3));
  // Das Haus steht immer da (sonst unsichtbare Wand) – nur die Solarzellen erscheinen nach der Mission
  const hg = new Geo(); hg.at(h.x - 6, hy, h.z, 0);
  hg.m(MAT.putz).box(0, -0.5, 0, 7, 6.6, 6, hex('#f4b47e')); hg.flat().m(MAT.holz).box(0, 0, 3.01, 1.2, 2.3, 0.08, hex('#2e6b4f'));
  hg.m(MAT.dachziegel).box(0, 6.1, 0, 7.4, 0.3, 6.4, hex('#b8664a'));
  const haus = hg.build('haddad', scene); haus.material = matStatic; meshes.push(haus);
  addBox(h.x - 6, h.z, 7, 6, 0);
  const solarRoof = sg.build('solardach', scene); solarRoof.material = matStatic;
  // Festschmuck auf dem Platz (erscheint am Ende)
  const fg = new Geo(), cols = ['#ff4d5e', '#ff9a3c', '#ffd93b', '#4fd67a', '#3fa4ff', '#b06bff'];
  for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; fg.sphere(P.hub.x + Math.cos(a) * 24, heightAt(P.hub.x, P.hub.z) + 6 + Math.sin(i * 1.7) * 0.6, P.hub.z + Math.sin(a) * 24, 0.35, hex(cols[i % 6], 1), 5, 3); }
  const festival = fg.build('fest', scene); festival.material = matStatic; festival.setEnabled(false);
  return { meshes, detail, animate: anim, prism: prismMesh(scene, matStatic), solarRoof, festival };
}
export { PLATEAU_H };
