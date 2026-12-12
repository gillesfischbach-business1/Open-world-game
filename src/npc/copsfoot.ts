import { Vector3, Quaternion, MeshBuilder, StandardMaterial, Color3, type Scene, type Mesh } from '@babylonjs/core';
import { POLICE, CLIP_SPEED, type Human, type Clip } from './humans';
import type { People } from './people';
import type { Traffic, Car } from '../vehicles/traffic';
import type { Zap } from '../fx/zap';
import { COPS } from '../game/tuning';
import { audio } from '../fx/audio/system';

type CopState = 'run' | 'aim' | 'down' | 'up' | 'leave';
/** Polizist zu Fuß: steigt bei hoher Fahndung aus, rennt zu Blëtz, Elektroschocker oder Netz (keine Schusswaffen) */
export class Cop {
  state: CopState = 'run'; t = 0; yaw = 0; pos = new Vector3(); taserCd = 1; netCd = 2; fly: Vector3 | null = null; tilt = 0; private cur: Clip | '' = '';
  constructor(public h: Human, public car: Car | null) {}
  play(n: Clip, speed = 1) { const g = this.h.anims[n] ?? this.h.anims.idle; if (!g) return; if (this.cur !== n) { const o = this.cur ? this.h.anims[this.cur] : undefined; g.start(true, speed); if (o && o !== g) o.stop(); this.cur = n; } else g.speedRatio = speed; }
  get alive() { return this.state !== 'down' && this.state !== 'up'; }
}
interface Net { m: Mesh; from: Vector3; to: Vector3; t: number; }

/**
 * Polizei zu Fuß (Team Spielgefühl): ab Fahndungsstufe COPS.minHeat halten Streifenwagen in der Nähe von Blëtz an,
 * zwei Polizisten steigen aus, rennen hin und setzen Elektroschocker (kurzer Draht-Blitz) oder Fangnetz ein.
 * Blëtz kann sie mit dem Donnerblitz umwerfen. Fällt die Fahndung, gehen sie zurück zum Wagen und fahren weiter.
 * Die Fahr-KI der Streifenwagen bleibt in vehicles/traffic.ts; hier wird nur `stalled` gesetzt (Wagen wartet).
 */
export class CopsOnFoot {
  list: Cop[] = []; private ready = false; private loading = false; private nets: Net[] = []; private netMat: StandardMaterial;
  private dropped = new Set<Car>(); private netOn: Mesh | null = null;
  /** Treffer an Blëtz: Elektroschocker (Schaden), Netz (gefangen) */
  onTaser?: (from: Vector3) => void; onNet?: () => void;
  stats = { spawned: 0, tasers: 0, nets: 0, downed: 0 };
  constructor(private scene: Scene, private people: People, private traffic: Traffic, private height: (x: number, z: number) => number, private zap: Zap) {
    this.netMat = new StandardMaterial('fangnetz', scene); this.netMat.wireframe = true; this.netMat.emissiveColor = new Color3(0.85, 0.85, 0.8); this.netMat.disableLighting = true;
  }
  private load() {
    if (this.loading) return; this.loading = true;
    this.people.lib.load([POLICE]).then(() => { this.ready = true; }).catch(e => console.warn('Polizei-Figur', e));
  }
  private spawn(car: Car, side: number) {
    const h = this.people.lib.spawn(POLICE); if (!h) return;
    // Waffe im Holster ausblenden (Spiel ohne Schusswaffen)
    for (const m of h.meshes) if (/pistol/i.test(m.material?.name ?? '')) m.setEnabled(false);
    const c = new Cop(h, car), f = car.fwd, r = new Vector3(f.z, 0, -f.x);
    c.pos.copyFrom(car.pos).addInPlace(r.scale(side * (car.halfW + 0.6))); c.pos.y = this.height(c.pos.x, c.pos.z);
    c.yaw = car.yaw; c.taserCd = 0.8 + Math.random(); c.netCd = 2 + Math.random() * 3;
    this.list.push(c); this.stats.spawned++;
  }
  /** lebende Polizisten (Ziele für den Donnerblitz) */
  targets() { return this.list.filter(c => c.alive && c.h.root.isEnabled()); }
  /** vom Donnerblitz getroffen: wegschleudern, liegen bleiben */
  hit(c: Cop, from: Vector3, power: number) {
    const d = c.pos.subtract(from); d.y = 0; if (d.lengthSquared() < 1e-4) d.set(0, 0, 1); d.normalize();
    c.fly = new Vector3(d.x * 7 * (0.6 + power * 0.6), 6 * (0.6 + power * 0.5), d.z * 7 * (0.6 + power * 0.6));
    c.state = 'down'; c.t = 5; c.yaw = Math.atan2(-d.x, -d.z); this.stats.downed++; c.play('idle', 0.3);
  }
  /** Abstand des nächsten stehenden Polizisten (für die Festnahme in main.ts) */
  nearest(p: Vector3) { let d = 1e9; for (const c of this.list) if (c.alive) d = Math.min(d, Math.hypot(c.pos.x - p.x, c.pos.z - p.z)); return d; }

  update(dt: number, player: Vector3, heat: number, onFoot: boolean, netted: boolean) {
    if (heat >= COPS.minHeat - 1) this.load(); // Figur vorab laden, bevor sie gebraucht wird
    // aussteigen: Streifenwagen in der Nähe hält an
    if (this.ready && heat >= COPS.minHeat && onFoot && this.list.length + 2 <= COPS.max)
      for (const car of this.traffic.police) {
        if (car.kind !== 'police' || this.dropped.has(car) || car.root.isDisposed()) continue;
        const d = Vector3.Distance(car.pos, player); if (d > (Math.abs(car.speed) < COPS.stoppedSpeed ? COPS.exitDistStopped : COPS.exitDist)) continue;
        car.stalled = 1e6; car.speed *= 0.3; this.dropped.add(car); // wartet (1e6); Wracks haben 1e9 und bleiben stehen
        this.spawn(car, 1); this.spawn(car, -1); break;
      }
    this.list.forEach((c, i) => {
      // jeder Polizist kommt aus einer anderen Richtung (nicht übereinander)
      const a = i * 2.4 + 0.6, goalP = player.add(new Vector3(Math.cos(a) * 1.3, 0, Math.sin(a) * 1.3));
      const toP = player.subtract(c.pos); toP.y = 0; const d = toP.length();
      const to = goalP.subtract(c.pos); to.y = 0;
      c.t -= dt; c.taserCd -= dt; c.netCd -= dt;
      if (c.state !== 'leave' && c.alive && (heat < COPS.minHeat - 1 || !onFoot)) c.state = 'leave';
      const face = (x: number, z: number, k = 8) => { let w = Math.atan2(x, z) - c.yaw; while (w > Math.PI) w -= 2 * Math.PI; while (w < -Math.PI) w += 2 * Math.PI; c.yaw += w * (1 - Math.exp(-dt * k)); };
      const gy = this.height(c.pos.x, c.pos.z);
      switch (c.state) {
        case 'run': {
          face(toP.x, toP.z);
          const dg = to.length();
          if (dg > 0.4) { const v = Math.min(COPS.run, dg * 2); c.pos.addInPlace(to.scale(v * dt / dg)); c.play(d > 6 ? 'run' : 'walk', d > 6 ? COPS.run / CLIP_SPEED.run! : 1); }
          else c.play('idle');
          if (d < COPS.taserRange && c.taserCd <= 0 && !netted) { c.state = 'aim'; c.t = COPS.taserWind; }
          else if (d < COPS.netRange && d > 3.5 && c.netCd <= 0 && !netted) { c.netCd = COPS.netCool; this.throwNet(c, player); }
          break;
        }
        case 'aim':
          face(toP.x, toP.z, 14); c.play('idle');
          if (c.t <= 0) {
            c.taserCd = COPS.taserCool; c.state = 'run';
            const hand = c.pos.add(new Vector3(Math.sin(c.yaw) * 0.5, 1.3, Math.cos(c.yaw) * 0.5));
            if (d < COPS.taserRange + 1.5) { this.zap.taser(hand, player.add(new Vector3(0, 0.1, 0))); this.zap.sparks(player, 12); this.stats.tasers++; this.onTaser?.(c.pos); audio.play('treffer_zisch', player, { vol: 0.8 }); audio.play('knistern', player, { vol: 0.6 }); }
          }
          break;
        case 'down':
          if (c.fly) {
            const v0 = c.fly.y; c.fly.y -= 20 * dt; c.pos.addInPlaceFromFloats(c.fly.x * dt, (v0 + c.fly.y) / 2 * dt, c.fly.z * dt);
            if (c.pos.y <= gy && c.fly.y < 0) { c.pos.y = gy; c.fly = c.fly.y < -5 ? new Vector3(c.fly.x * 0.4, -c.fly.y * 0.3, c.fly.z * 0.4) : null; }
          }
          c.tilt = Math.min(1, c.tilt + dt * 4);
          if (c.t <= 0 && !c.fly) { c.state = 'up'; c.t = 1.6; }
          break;
        case 'up':
          c.tilt = Math.max(0, c.tilt - dt * 1.5); c.play('shake');
          if (c.t <= 0) { c.state = 'run'; c.tilt = 0; c.taserCd = 1.5; }
          break;
        case 'leave': {
          const car = c.car && !c.car.root.isDisposed() ? c.car : null;
          const goal = car ? car.pos : c.pos.add(new Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw)).scale(5));
          const g = goal.subtract(c.pos); g.y = 0; const L = g.length();
          face(g.x, g.z); if (L > 0.2) c.pos.addInPlace(g.scale(Math.min(L, 3.5 * dt) / L)); c.play('jog' in c.h.anims ? 'jog' : 'walk');
          if ((car && L < 1.8) || (!car && Vector3.Distance(c.pos, player) > 35)) c.t = Math.min(c.t, -100); // eingestiegen bzw. ohne Wagen außer Sicht gegangen
          break;
        }
      }
      if (c.state !== 'down' || !c.fly) c.pos.y += (gy - c.pos.y) * (1 - Math.exp(-dt * 20));
      c.h.root.position.copyFrom(c.pos);
      c.h.root.rotationQuaternion = Quaternion.FromEulerAngles(0, c.yaw, 0).multiply(Quaternion.FromEulerAngles(-c.tilt * Math.PI / 2, 0, 0));
      if (c.tilt > 0) c.h.root.position.y += c.tilt * 0.12;
    });
    // aufräumen: eingestiegen, zu weit weg, Wagen weg
    for (const c of this.list.filter(c => (c.state === 'leave' && c.t < -50) || Vector3.Distance(c.pos, player) > 160)) {
      if (c.car && !this.list.some(o => o !== c && o.car === c.car && !(o.state === 'leave' && o.t < -50))) { if (c.car.stalled < 2e6) c.car.stalled = 0; this.dropped.delete(c.car); }
      for (const a of Object.values(c.h.anims)) a?.dispose(); c.h.root.dispose(); this.list.splice(this.list.indexOf(c), 1);
    }
    for (const car of [...this.dropped]) if (car.root.isDisposed()) this.dropped.delete(car);
    // Netze fliegen (kurzer Bogen) und fangen Blëtz, wenn er noch dort ist
    for (const n of this.nets) {
      n.t += dt / 0.5; const f = Math.min(1, n.t);
      n.m.position.copyFrom(Vector3.Lerp(n.from, n.to, f)).addInPlaceFromFloats(0, Math.sin(f * Math.PI) * 1.6, 0); n.m.rotation.y += dt * 6; n.m.scaling.setAll(0.4 + f * 0.8);
      if (f >= 1) { if (onFoot && Vector3.Distance(n.to, player) < 1.8) { this.stats.nets++; this.onNet?.(); audio.play('tuer_zu', n.to, { vol: 0.5, rate: 1.4 }); } n.m.dispose(); }
    }
    this.nets = this.nets.filter(n => n.t < 1);
    // Netz über Blëtz, solange er gefangen ist
    if (netted && onFoot) { if (!this.netOn) { this.netOn = MeshBuilder.CreateSphere('netz_bletz', { diameter: 1.7, segments: 6, slice: 0.55 }, this.scene); this.netOn.material = this.netMat; this.netOn.isPickable = false; } this.netOn.setEnabled(true); this.netOn.position.copyFrom(player).addInPlaceFromFloats(0, -0.85, 0); }
    else this.netOn?.setEnabled(false);
  }
  private throwNet(c: Cop, player: Vector3) {
    const m = MeshBuilder.CreateSphere('netz', { diameter: 1.4, segments: 5, slice: 0.5 }, this.scene); m.material = this.netMat; m.isPickable = false;
    const from = c.pos.add(new Vector3(0, 1.4, 0)); m.position.copyFrom(from);
    this.nets.push({ m, from, to: player.clone(), t: 0 });
  }
}
