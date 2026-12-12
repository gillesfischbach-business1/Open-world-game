/**
 * Autos: alle teilen EIN Netz (Thin-Instances), die Lackfarbe kommt pro Auto.
 * - Noors kleines Auto (Lack = Farbe ihrer Kleidung) – einsteigen mit F
 * - Verkehr auf den Hauptstraßen, bremst vor Fußgängern
 * Fahrphysik: einfach und gutmütig (Arcade), Gelände folgt der Höhe, Gebäude stoßen ab.
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { Geo, hex, type RGBA } from '../render/geo';
import type { Look } from '../render/toon';
import { ROADS, groundAt, heightAt, isWater, roadDist, WORLD, rng } from '../world/layout';
import { pushOut } from '../world/collide';
import { blobMaterial, discMesh } from './character';

const T: RGBA = [1, 1, 1, 1];
function carGeo(): Geo {
  const g = new Geo(), glass = hex('#2b3f5c', 0), dark = hex('#1e1e24', 0), chrome = hex('#d8dce4', 0);
  g.box(0, 0.32, 0, 1.76, 0.62, 3.7, T);                       // Karosserie
  g.box(0, 0.32, 1.86, 1.7, 0.36, 0.08, chrome); g.box(0, 0.32, -1.86, 1.7, 0.36, 0.08, chrome);
  g.box(0, 0.94, -0.25, 1.6, 0.66, 2.0, T);                    // Kabine
  g.quad([-0.78, 0.98, 0.76], [0.78, 0.98, 0.76], [0.7, 1.55, 0.6], [-0.7, 1.55, 0.6], glass);   // Frontscheibe (schräg)
  g.box(0, 0.98, 0.69, 1.56, 0.56, 0.1, glass);
  for (const s of [-1, 1]) { g.box(s * 0.81, 1.02, -0.25, 0.02, 0.48, 1.7, glass); }
  g.box(0, 1.0, -1.26, 1.4, 0.5, 0.02, glass);
  g.box(0, 1.6, -0.25, 1.5, 0.05, 1.9, T);
  for (const s of [-1, 1]) { g.box(s * 0.6, 0.6, 1.86, 0.36, 0.2, 0.06, hex('#fff6d0', 1)); g.box(s * 0.6, 0.6, -1.86, 0.36, 0.16, 0.06, hex('#ff3040', 1)); }
  for (const sx of [-0.82, 0.82]) for (const sz of [-1.2, 1.2]) { g.at(sx, 0.36, sz, Math.PI / 2); g.cyl(0, -0.12, 0, 0.36, 0.24, 10, dark); g.at(0, 0, 0); }
  for (const s of [-1, 1]) g.box(s * 0.95, 0.95, 0.55, 0.16, 0.12, 0.12, T);
  return g;
}

export interface Car { x: number; y: number; z: number; yaw: number; speed: number; paint: [number, number, number]; pitch: number; roll: number; ai?: { road: number; seg: number; t: number; dir: 1 | -1 }; parked?: boolean; mine?: boolean; vc?: number; st?: number }

export class Vehicles {
  cars: Car[] = []; private mesh: Mesh; private m: Float32Array; private c: Float32Array; private blob: Mesh; private bm: Float32Array;
  private q = new Quaternion(); private mt = new Matrix(); private one = new Vector3(1, 1, 1); private pos = new Vector3(); private sm = new Matrix(); private rm = new Matrix();
  constructor(scene: Scene, look: Look, traffic: number) {
    this.mesh = carGeo().build('autos', scene); this.mesh.material = look.toon('autos', true); this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.isPickable = false;
    this.m = new Float32Array(64 * 16); this.c = new Float32Array(64 * 4);
    this.mesh.thinInstanceSetBuffer('matrix', this.m, 16, false); this.mesh.thinInstanceSetBuffer('iColor', this.c, 4, false);
    this.blob = discMesh(scene); this.blob.material = blobMaterial(scene); this.blob.alwaysSelectAsActiveMesh = true; this.bm = new Float32Array(64 * 16); this.blob.thinInstanceSetBuffer('matrix', this.bm, 16, false);
    const r = rng(42), paints = ['#e8e8ee', '#2a2a30', '#c03040', '#3a6ad0', '#e0b030', '#5aa06a', '#8a8a96', '#f08040', '#70c0e0'];
    const mains = ROADS.map((rd, i) => ({ rd, i })).filter(x => x.rd.kind === 'haupt');
    for (let k = 0; k < traffic; k++) {
      const { i, rd } = mains[k % mains.length], h = hex(paints[Math.floor(r() * paints.length)]);
      this.cars.push({ x: rd.pts[0][0], y: 0, z: rd.pts[0][1], yaw: 0, speed: 8 + r() * 3, paint: [h[0], h[1], h[2]], pitch: 0, roll: 0, ai: { road: i, seg: 1 + Math.floor(r() * (rd.pts.length - 1)), t: r(), dir: r() < 0.5 ? 1 : -1 } });
    }
  }
  addParked(x: number, z: number, yaw: number, paint: string, mine = false) { const h = hex(paint); const c: Car = { x, y: groundAt(x, z), z, yaw, speed: 0, paint: [h[0], h[1], h[2]], pitch: 0, roll: 0, parked: true, mine }; this.cars.push(c); return c; }

  /** Spieler fährt: gas −1…1, lenken −1…1 */
  drive(c: Car, gas: number, steer: number, dt: number, boost: number) {
    const onRoad = roadDist(c.x, c.z).d < 0.5, maxV = (onRoad ? 24 : 15) * boost;
    if (gas > 0.05) c.speed += gas * (c.speed < 0 ? 22 : 11) * dt;
    else if (gas < -0.05) c.speed += gas * (c.speed > 0 ? 22 : 7) * dt;
    else c.speed -= Math.sign(c.speed) * Math.min(Math.abs(c.speed), 5 * dt);
    // Höchsttempo: auf der Straße 24, daneben 15 m/s – Übergang weich (abbremsen statt abschneiden)
    if (c.speed > maxV) c.speed = Math.max(maxV, c.speed - 9 * dt); c.speed = Math.max(-7, Math.min(24 * boost, c.speed));
    // Lenkung geglättet: Lenkrad dreht sich, statt zu springen
    c.st = (c.st ?? 0) + (steer - (c.st ?? 0)) * Math.min(1, dt * (Math.abs(steer) > Math.abs(c.st ?? 0) ? 5 : 8));
    const turn = c.st * Math.min(1, Math.abs(c.speed) / 5) * (1.9 - Math.min(0.9, Math.abs(c.speed) / 30)) * Math.sign(c.speed || 1);
    c.yaw += turn * dt;
    this.move(c, dt);
    // Zusammenstoß mit anderen Autos: herausschieben, abbremsen, kurzer Ruck
    for (const o of this.cars) {
      if (o === c) continue;
      const dx = c.x - o.x, dz = c.z - o.z, d2 = dx * dx + dz * dz;
      if (d2 < 2.3 * 2.3 && d2 > 1e-4) {
        const d = Math.sqrt(d2), push = 2.3 - d; c.x += dx / d * push; c.z += dz / d * push;
        if (Math.abs(c.speed) > 3) { this.onBump?.(Math.abs(c.speed)); c.speed *= -0.3; c.roll += 0.08; }
      }
    }
  }
  onBump: ((v: number) => void) | null = null;
  private move(c: Car, dt: number) {
    const ox = c.x, oz = c.z;
    const p = { x: c.x + Math.sin(c.yaw) * c.speed * dt, z: c.z + Math.cos(c.yaw) * c.speed * dt };
    const fwd = { x: p.x + Math.sin(c.yaw) * 1.2, z: p.z + Math.cos(c.yaw) * 1.2 }, back = { x: p.x - Math.sin(c.yaw) * 1.2, z: p.z - Math.cos(c.yaw) * 1.2 };
    const hit = pushOut(fwd, 1.0, c.y) || pushOut(back, 1.0, c.y);
    if (hit) { p.x = (fwd.x + back.x) / 2; p.z = (fwd.z + back.z) / 2; if (!c.ai) c.speed *= 0.55; }
    const ng = groundAt(p.x, p.z, c.y + 1);
    const run = Math.hypot(p.x - ox, p.z - oz), steep = run > 1e-4 && (heightAt(p.x, p.z) - heightAt(ox, oz)) / run > 0.9 && Math.abs(c.y - heightAt(ox, oz)) < 0.5;
    if (!c.ai && (ng - c.y > 1.0 || steep || isWater(p.x, p.z) && ng < 0.5 || Math.abs(p.x) > WORLD - 4 || Math.abs(p.z) > WORLD - 4)) { p.x = ox; p.z = oz; c.speed *= -0.25; }
    c.x = p.x; c.z = p.z;
    const fy = groundAt(c.x + Math.sin(c.yaw) * 1.6, c.z + Math.cos(c.yaw) * 1.6, c.y + 1), by = groundAt(c.x - Math.sin(c.yaw) * 1.6, c.z - Math.cos(c.yaw) * 1.6, c.y + 1);
    const ly = groundAt(c.x + Math.cos(c.yaw) * 0.9, c.z - Math.sin(c.yaw) * 0.9, c.y + 1), ry = groundAt(c.x - Math.cos(c.yaw) * 0.9, c.z + Math.sin(c.yaw) * 0.9, c.y + 1);
    const ty = Math.max(groundAt(c.x, c.z, c.y + 1), (fy + by) / 2);
    c.y += (ty - c.y) * Math.min(1, dt * 12);
    c.pitch += (Math.atan2(by - fy, 3.2) - c.pitch) * Math.min(1, dt * 8);
    c.roll += (Math.atan2(ly - ry, 1.8) - c.roll) * Math.min(1, dt * 8);
  }

  update(dt: number, camX: number, camZ: number, view: number, walkers: { x: number; z: number }[], driving: Car | null) {
    let n = 0;
    for (const c of this.cars) {
      // Abgestellte Autos rollen aus (z. B. nach dem Aussteigen)
      if (!c.ai && c !== driving && Math.abs(c.speed) > 0.05) { c.speed -= Math.sign(c.speed) * Math.min(Math.abs(c.speed), 7 * dt); c.st = 0; this.move(c, dt); }
      if (c.ai && c !== driving) {
        const rd = ROADS[c.ai.road], a = rd.pts[c.ai.seg - 1], b = rd.pts[c.ai.seg], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const tx = (b[0] - a[0]) / L * c.ai.dir, tz = (b[1] - a[1]) / L * c.ai.dir;
        // vor jemandem auf der Fahrbahn bremsen
        let gap = 99;
        for (const w of walkers) { const dx = w.x - c.x, dz = w.z - c.z, ahead = dx * tx + dz * tz, side = Math.abs(dx * tz - dz * tx); if (ahead > 0 && ahead < gap && side < 2.2) gap = ahead; }
        // Abstand zum Vordermann (auch zum Spielerauto)
        for (const o of this.cars) { if (o === c) continue; const dx = o.x - c.x, dz = o.z - c.z, ahead = dx * tx + dz * tz, side = Math.abs(dx * tz - dz * tx); if (ahead > 0 && ahead < gap && side < 2.4) gap = ahead; }
        const target = gap < 5 ? 0 : gap < 14 ? c.speed * (gap - 5) / 9 : c.speed;
        c.vc = (c.vc ?? c.speed) + (target - (c.vc ?? c.speed)) * Math.min(1, dt * (target < (c.vc ?? 0) ? 6 : 1.5));
        const v = c.vc;
        c.ai.t += c.ai.dir * v * dt / L;
        if (c.ai.t > 1) { if (c.ai.seg < rd.pts.length - 1) { c.ai.seg++; c.ai.t = 0; } else { c.ai.t = 1; c.ai.dir = -1; } }
        if (c.ai.t < 0) { if (c.ai.seg > 1) { c.ai.seg--; c.ai.t = 1; } else { c.ai.t = 0; c.ai.dir = 1; } }
        const lane = rd.w / 4;
        const nx = a[0] + (b[0] - a[0]) * c.ai.t + tz * lane, nz = a[1] + (b[1] - a[1]) * c.ai.t - tx * lane;
        const want = Math.atan2(tx, tz); let dy = want - c.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; c.yaw += dy * Math.min(1, dt * 5);
        c.x = nx; c.z = nz; const g = groundAt(nx, nz, c.y + 1); c.y += (g - c.y) * Math.min(1, dt * 10);
      }
      if (Math.hypot(c.x - camX, c.z - camZ) > view) continue;
      Quaternion.FromEulerAnglesToRef(c.pitch, c.yaw, c.roll, this.q);
      this.pos.set(c.x, c.y, c.z); Matrix.ComposeToRef(this.one, this.q, this.pos, this.mt);
      this.mt.copyToArray(this.m, n * 16); const ci = n * 4; this.c[ci] = c.paint[0]; this.c[ci + 1] = c.paint[1]; this.c[ci + 2] = c.paint[2]; this.c[ci + 3] = 0;
      Matrix.ScalingToRef(1.3, 1, 2.3, this.sm); Matrix.RotationYToRef(c.yaw, this.rm); this.sm.multiplyToRef(this.rm, this.sm); this.sm.setTranslationFromFloats(c.x, c.y + 0.05, c.z); this.sm.copyToArray(this.bm, n * 16);
      n++; if (n >= 64) break;
    }
    this.mesh.thinInstanceCount = n; this.blob.thinInstanceCount = n;
    if (n) { this.mesh.thinInstanceBufferUpdated('matrix'); this.mesh.thinInstanceBufferUpdated('iColor'); this.blob.thinInstanceBufferUpdated('matrix'); }
  }
  nearest(x: number, z: number, r: number, onlyParked = false) { let best: Car | null = null, bd = r; for (const c of this.cars) { if (c.ai && onlyParked) continue; const d = Math.hypot(c.x - x, c.z - z); if (d < bd) { bd = d; best = c; } } return best; }
}
