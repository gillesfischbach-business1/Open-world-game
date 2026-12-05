/**
 * Noor – die Hauptfigur. Laufen, Sprinten, Springen, Schwimmen, Gleiten mit dem Faarfschierm, Autofahren.
 * Dazu die Kamera (Verfolgung hinter der Schulter / hinter dem Auto).
 */
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Char, Crowd } from './character';
import type { Input } from '../core/input';
import type { Car, Vehicles } from './vehicles';
import { groundAt, heightAt, isWater, WORLD } from '../world/layout';
import { pushOut, solidAt } from '../world/collide';
import { Geo, hex } from '../render/geo';
import type { Look } from '../render/toon';

export class Player {
  c: Char; vy = 0; onGround = true; car: Car | null = null; swimming = false; gliding = false; boost = 1; boostT = 0;
  cam: FreeCamera; yaw = 0; pitch = 0.32; dist = 6.5; private camPos = new Vector3(); private umbrella: Mesh;
  hasGlider = false; stamina = 1;
  constructor(scene: Scene, look: Look, crowd: Crowd, x: number, z: number) {
    this.c = crowd.add({ skin: '#f1cfb4', hair: '#1d2a44', top: '#f2f2f6', pants: '#3a3a5a', style: 'noor', scale: 1 }, x, groundAt(x, z), z);
    this.cam = new FreeCamera('kamera', new Vector3(x, 10, z - 8), scene); this.cam.minZ = 0.25; this.cam.fov = 0.95; this.cam.inputs.clear();
    this.camPos.copyFrom(this.cam.position);
    const g = new Geo(), cols = ['#ff4d5e', '#ff9a3c', '#ffd93b', '#4fd67a', '#3fa4ff', '#b06bff'];
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, b = (i + 1) / 12 * Math.PI * 2; g.poly([[0, 0.5, 0], [Math.cos(b) * 1.3, 0, Math.sin(b) * 1.3], [Math.cos(a) * 1.3, 0, Math.sin(a) * 1.3]], hex(cols[i % 6], 0.3)); g.poly([[0, 0.5, 0], [Math.cos(a) * 1.3, 0, Math.sin(a) * 1.3], [Math.cos(b) * 1.3, 0, Math.sin(b) * 1.3]], hex(cols[i % 6], 0.3)); }
    g.cyl(0, -1.1, 0, 0.02, 1.6, 4, hex('#333333'));
    this.umbrella = g.build('schirm', scene); this.umbrella.material = look.toon('schirm'); this.umbrella.setEnabled(false);
  }
  setOutfit(top: string) { this.c.look.top = top; }

  update(dt: number, input: Input, vehicles: Vehicles, time: number) {
    // Kamera drehen
    this.yaw += input.look.x; this.pitch = Math.max(-0.25, Math.min(1.2, this.pitch + input.look.y)); input.look.x = input.look.y = 0;
    if (input.zoom) { this.dist = Math.max(3.5, Math.min(14, this.dist + input.zoom * 0.8)); input.zoom = 0; }
    if (this.boostT > 0) { this.boostT -= dt; if (this.boostT <= 0) this.boost = 1; }
    const mv = input.move();
    if (this.car) return this.updateCar(dt, mv, vehicles);
    const c = this.c;
    // Richtung relativ zur Kamera
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let dx = fx * mv.y + fz * mv.x, dz = fz * mv.y - fx * mv.x; const amt = Math.min(1, Math.hypot(dx, dz));
    if (amt > 0.01) { const L = Math.hypot(dx, dz); dx /= L; dz /= L; }
    const sprint = mv.sprint && this.stamina > 0.05 && !this.swimming;
    this.stamina = Math.max(0, Math.min(1, this.stamina + (sprint && amt > 0.1 ? -0.12 : 0.18) * dt));
    let speed = (this.swimming ? 2.6 : sprint ? 7.8 : 4.2) * amt * this.boost;
    if (this.gliding) speed = 9;
    if (amt > 0.01) { const want = Math.atan2(dx, dz); let d = want - c.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; c.yaw += d * Math.min(1, dt * 12); }
    const gx = this.gliding ? Math.sin(c.yaw) : dx, gz = this.gliding ? Math.cos(c.yaw) : dz;
    const p = { x: c.x + gx * speed * dt, z: c.z + gz * speed * dt };
    pushOut(p, 0.35, c.y);
    for (const car of vehicles.cars) { for (const o of [-1.1, 1.1]) { const cx = car.x + Math.sin(car.yaw) * o, cz = car.z + Math.cos(car.yaw) * o, d = Math.hypot(p.x - cx, p.z - cz); if (d < 1.3 && d > 0.01 && Math.abs(car.y - c.y) < 2) { p.x = cx + (p.x - cx) / d * 1.3; p.z = cz + (p.z - cz) / d * 1.3; } } }
    p.x = Math.max(-WORLD + 3, Math.min(WORLD - 3, p.x)); p.z = Math.max(-WORLD + 3, Math.min(WORLD - 3, p.z));
    const ng = groundAt(p.x, p.z, c.y + 0.9);
    if (this.onGround && !this.swimming && ng - c.y > 0.95) { /* Klippe/Mauer: nicht hochlaufen */ }
    else { c.x = p.x; c.z = p.z; }
    // Schwerkraft, Springen, Gleiten, Schwimmen
    const g = groundAt(c.x, c.z, c.y + 0.6);
    const water = isWater(c.x, c.z) && heightAt(c.x, c.z) < -0.45 && g < -0.45;
    this.swimming = water && c.y < -0.2;
    if (this.onGround && input.jumpHeld && !this.swimming && this.vy <= 0 && this.jumpReady) { this.vy = 6.4; this.onGround = false; this.jumpReady = false; }
    if (!input.jumpHeld) this.jumpReady = true;
    this.gliding = !this.onGround && this.hasGlider && input.jumpHeld && this.vy < 0 && c.y - g > 2;
    this.vy -= (this.gliding ? 4 : 19) * dt; if (this.gliding) this.vy = Math.max(this.vy, -2.4);
    c.y += this.vy * dt;
    const floor = water ? -0.75 : g;
    if (c.y <= floor) { c.y = floor; this.vy = 0; this.onGround = true; }
    else if (c.y - floor > 0.25) this.onGround = false;
    else if (this.vy <= 0) { c.y += (floor - c.y) * Math.min(1, dt * 15); this.onGround = true; this.vy = 0; }
    c.speed = this.onGround || this.swimming ? speed : 0.3;
    this.umbrella.setEnabled(this.gliding);
    if (this.gliding) { this.umbrella.position.set(c.x, c.y + 3.1, c.z); this.umbrella.rotation.y = time; }
    this.follow(dt, c.x, c.y + 1.5, false);
  }
  jumpReady = true;

  private updateCar(dt: number, mv: { x: number; y: number }, vehicles: Vehicles) {
    const car = this.car!;
    vehicles.drive(car, mv.y, mv.x, dt, this.boost);
    this.c.x = car.x; this.c.z = car.z; this.c.y = car.y;
    // Kamera schwenkt langsam hinter das Auto
    let d = car.yaw - this.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(car.speed) > 2) this.yaw += d * Math.min(1, dt * 1.6);
    this.follow(dt, car.x, car.y + 1.6, true);
  }
  enterCar(car: Car) { this.car = car; car.ai = undefined; car.parked = false; this.c.visible = false; this.c.speed = 0; }
  exitCar() {
    const car = this.car!; this.car = null; car.speed = 0; car.parked = true; this.c.visible = true;
    for (const side of [1, -1]) {
      const p = { x: car.x + Math.cos(car.yaw) * 1.9 * side, z: car.z - Math.sin(car.yaw) * 1.9 * side };
      if (!isWater(p.x, p.z) && Math.abs(groundAt(p.x, p.z) - car.y) < 1) { this.c.x = p.x; this.c.z = p.z; break; }
    }
    this.c.y = groundAt(this.c.x, this.c.z, car.y + 1); this.c.yaw = car.yaw;
  }

  private follow(dt: number, tx: number, ty: number, driving: boolean) {
    const dist = driving ? this.dist + 3 : this.dist, pitch = driving ? Math.max(0.15, this.pitch * 0.8) : this.pitch;
    const want = new Vector3(tx - Math.sin(this.yaw) * Math.cos(pitch) * dist, ty + Math.sin(pitch) * dist, tz(this) - Math.cos(this.yaw) * Math.cos(pitch) * dist);
    function tz(self: Player) { return driving ? self.car!.z : self.c.z; }
    // Kamera nicht in Gebäude: vom Ziel aus nach hinten tasten
    const tzz = tz(this); let free = 1;
    for (let f = 0.12; f <= 1.001; f += 0.08) { if (solidAt(tx + (want.x - tx) * f, ty + (want.y - ty) * f, tzz + (want.z - tzz) * f)) { free = Math.max(0.12, f - 0.1); break; } }
    if (free < 1) { want.x = tx + (want.x - tx) * free; want.y = ty + (want.y - ty) * free; want.z = tzz + (want.z - tzz) * free; }
    const gmin = groundAt(want.x, want.z, want.y) + 0.6; if (want.y < gmin) want.y = gmin;
    const k = free < 1 ? 1 : Math.min(1, dt * (driving ? 7 : 12));
    this.camPos.x += (want.x - this.camPos.x) * k; this.camPos.y += (want.y - this.camPos.y) * k; this.camPos.z += (want.z - this.camPos.z) * k;
    this.cam.position.copyFrom(this.camPos);
    this.cam.setTarget(new Vector3(tx, ty, tz(this)));
  }
}
