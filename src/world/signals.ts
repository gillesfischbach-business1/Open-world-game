import { Mesh, MeshBuilder, PBRMaterial, StandardMaterial, Color3, Vector3, type Scene } from '@babylonjs/core';
import type { WorldData } from './data';
import type { SignalSite } from './network';

/**
 * Ampeln an den echten Ampelstandorten (OpenStreetMap „traffic_signals“), wie auf den Straßenfotos von Belval:
 * Mast am Fahrbahnrand, Ausleger über die Fahrbahn, Signalgeber am Ende.
 * Zwei Phasengruppen je Kreuzung (Gruppe 0 = Hauptrichtung, Gruppe 1 = Querrichtung), Umlauf 32 s:
 *   Gruppe 0: Grün 0–12 s, Gelb 12–15 s, Rot 15–32 s · Gruppe 1: Rot 0–16 s, Grün 16–28 s, Gelb 28–31 s, Rot 31–32 s
 * (je 1 s Räumzeit „alles Rot“). Alle Ampeln teilen sich sechs Leuchtmaterialien – das kostet fast nichts.
 */
type H = (x: number, z: number) => number;
export type Light = 'g' | 'y' | 'r';
export const CYCLE = 32;

export class Signals {
  private lamps: StandardMaterial[][] = []; private t = Math.random() * CYCLE; private cols: Color3[] = []; private dim: Color3[] = []; private ph = [-1, -1];
  meshes: Mesh[] = [];
  /** Kreuzungen mit Ampel (für das Straßennetz): Mittelpunkt + Richtung der Gruppe 0 */
  sites: SignalSite[] = [];
  constructor(scene: Scene, w: WorldData, height: H) {
    const metal = new PBRMaterial('ampel_mast', scene); metal.albedoColor = new Color3(0.25, 0.26, 0.27); metal.metallic = 0.8; metal.roughness = 0.45;
    const box = new PBRMaterial('ampel_kasten', scene); box.albedoColor = new Color3(0.05, 0.05, 0.05); box.roughness = 0.6;
    const cols = [new Color3(1, 0.12, 0.08), new Color3(1, 0.7, 0.05), new Color3(0.1, 1, 0.35)];
    this.cols = cols; this.dim = cols.map(c => c.scale(0.12));
    // Gruppe 0 behält die alten Namen (ampel_licht0..2), Gruppe 1 heißt ampel_lichtB0..2
    this.lamps = [0, 1].map(g => cols.map((c, i) => { const m = new StandardMaterial('ampel_licht' + (g ? 'B' : '') + i, scene); m.disableLighting = true; m.emissiveColor = c.scale(0.12); return m; }));
    const poles: Mesh[] = [], boxes: Mesh[] = [], lights: Mesh[][][] = [[[], [], []], [[], [], []]];
    // 1) jeder Signalgeber: nächster Straßenabschnitt → Richtung und Breite
    const heads: Array<{ x: number; z: number; dx: number; dz: number; hw: number }> = [];
    for (const [x, z] of w.osm.pts.traffic_signals || []) {
      let best = 1e9, dx = 1, dz = 0, hw = 3;
      for (const r of w.roads) { if (r.tu) continue; for (let i = 0; i + 5 < r.p.length; i += 3) { const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 3], bz = r.p[i + 4], L2 = (bx - ax) ** 2 + (bz - az) ** 2; if (L2 < 1e-4) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2)), d = Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t));
        if (d < best) { best = d; const L = Math.sqrt(L2); dx = (bx - ax) / L; dz = (bz - az) / L; hw = Math.max(2.2, r.hw); } } }
      if (best > 6) continue;
      heads.push({ x, z, dx, dz, hw });
    }
    // 2) Signalgeber im Umkreis von 30 m bilden eine Kreuzung; die breiteste Straße gibt Gruppe 0 vor
    const used = new Set<number>(), groupOf = new Map<number, number>();
    heads.forEach((h, i) => {
      if (used.has(i)) return;
      const members = heads.map((o, j) => [o, j] as const).filter(([o, j]) => !used.has(j) && Math.hypot(o.x - h.x, o.z - h.z) < 30);
      for (const [, j] of members) used.add(j);
      const main = members.reduce((a, b) => b[0].hw > a[0].hw ? b : a)[0];
      let cx = 0, cz = 0; for (const [o] of members) { cx += o.x / members.length; cz += o.z / members.length; }
      this.sites.push({ x: cx, z: cz, ax: main.dx, az: main.dz });
      for (const [o, j] of members) groupOf.set(j, Math.abs(o.dx * main.dx + o.dz * main.dz) > 0.6 ? 0 : 1);
    });
    heads.forEach((h, i) => {
      const { x, z, dx, dz, hw } = h, g = groupOf.get(i) ?? 0;
      const nx = -dz, nz = dx, off = hw + 0.9, px = x + nx * off, pz = z + nz * off, y = height(px, pz);
      const yaw = Math.atan2(-nx, -nz); // lokale +Z zeigt zur Fahrbahnmitte
      const pole = MeshBuilder.CreateCylinder('mast', { height: 6, diameter: 0.18, tessellation: 8 }, scene); pole.position.set(px, y + 3, pz); poles.push(pole);
      const armLen = Math.min(hw + 0.6, 5.5);
      const arm = MeshBuilder.CreateBox('ausleger', { width: 0.1, height: 0.12, depth: armLen }, scene); arm.position.set(px - nx * armLen / 2, y + 5.85, pz - nz * armLen / 2); arm.rotation.y = yaw; poles.push(arm);
      const hx = px - nx * (armLen - 0.2), hz = pz - nz * (armLen - 0.2);
      const head = MeshBuilder.CreateBox('signal', { width: 0.36, height: 1.05, depth: 0.28 }, scene); head.position.set(hx, y + 5.2, hz); head.rotation.y = yaw; boxes.push(head);
      // Lichter auf der Seite, die dem Verkehr entgegen schaut (beide Fahrtrichtungen: vorne und hinten)
      for (const s of [1, -1]) for (let k = 0; k < 3; k++) {
        const disc = MeshBuilder.CreateDisc('l', { radius: 0.11, tessellation: 12 }, scene);
        const fx = Math.sin(yaw + Math.PI / 2) * s, fz = Math.cos(yaw + Math.PI / 2) * s;
        disc.position = new Vector3(hx + fx * 0.15, y + 5.52 - k * 0.32, hz + fz * 0.15); disc.rotation.y = yaw + (s > 0 ? -Math.PI / 2 : Math.PI / 2);
        lights[g][k].push(disc);
      }
    });
    const merge = (list: Mesh[], name: string, mat: PBRMaterial | StandardMaterial) => { if (!list.length) return; const m = Mesh.MergeMeshes(list, true, true); if (!m) return; m.name = name; m.material = mat; m.isPickable = false; m.freezeWorldMatrix(); this.meshes.push(m); };
    merge(poles, 'ampel_masten', metal); merge(boxes, 'ampel_kaesten', box);
    lights.forEach((gl, g) => gl.forEach((l, k) => merge(l, 'ampel_licht' + (g ? 'B' : '') + k, this.lamps[g][k])));
  }
  /** Lichtzustand einer Gruppe zur Zeit t (s im Umlauf) */
  static at(group: number, t: number): Light {
    t = ((t % CYCLE) + CYCLE) % CYCLE;
    if (group === 0) return t < 12 ? 'g' : t < 15 ? 'y' : 'r';
    return t < 16 ? 'r' : t < 28 ? 'g' : t < 31 ? 'y' : 'r';
  }
  /** aktueller Lichtzustand der Gruppe 0/1 */
  state(group: number): Light { return Signals.at(group, this.t); }
  /** Sekunden bis zum nächsten Wechsel der Gruppe */
  remaining(group: number) { const s = this.state(group); let k = 0; while (k < CYCLE && Signals.at(group, this.t + k + 0.05) === s) k += 0.1; return k; }
  /** Umlauf vorspulen (Tests) */
  update(dt: number) {
    this.t = (this.t + dt) % CYCLE;
    for (const g of [0, 1]) {
      const st = this.state(g), ph = st === 'r' ? 0 : st === 'y' ? 1 : 2;
      if (ph === this.ph[g]) continue; this.ph[g] = ph;
      this.lamps[g].forEach((m, k) => m.emissiveColor.copyFrom(k === ph ? this.cols[k] : this.dim[k]));
    }
  }
}
