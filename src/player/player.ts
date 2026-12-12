import {
  PhysicsCharacterController, CharacterSupportedState, Vector3, Quaternion, FreeCamera,
  type Scene, type AbstractMesh, type TransformNode,
} from '@babylonjs/core';
import type { Input } from '../core/input';
import { Bletz } from './bletz';
import { Rays } from '../core/ray';
import { CamFx } from './camfx';
import { MOVE, CAM } from '../game/tuning';

/** Ereignisse der Spielfigur (Effekte und Klänge hängen sich daran) */
export interface PlayerEvents {
  jump?(double: boolean, pos: Vector3): void;
  /** Landung: Aufprallgeschwindigkeit (m/s) */ land?(impact: number, pos: Vector3): void;
  /** harte Landung aus großer Höhe: Bodenschlag */ slam?(pos: Vector3, power: number): void;
}

/**
 * Spielfigur mit physikalischer Steuerung (Havok-Charakter-Controller). Modell: eigener Blitz-Löwe (bletz.ts).
 * Spielgefühl (Werte in game/tuning.ts): variable Sprunghöhe (Knopf halten), Coyote-Time, Sprung-Puffer,
 * Luftsteuerung, stärkere Schwerkraft nach dem Scheitel, Doppelsprung mit Blitz-Stoß, Landung mit Stauchung,
 * Bodenschlag bei harter Landung, Sprint mit Beschleunigung und Sichtfeld-Weitung.
 * Schwerkraft wird mit der Durchschnittsgeschwindigkeit je Schritt gerechnet: Sprunghöhe bei 20 und 60 Bildern/s gleich.
 */
export class Player {
  ctrl: PhysicsCharacterController; root!: TransformNode;
  yaw = 0; speed = 0; private vy = 0; private grounded = false;
  camYaw = Math.PI; camPitch = 0.3; camDist: number = CAM.dist; camera: FreeCamera; fx = new CamFx();
  private rays: Rays; private noGravity = new Vector3(0, -MOVE.gUp, 0);
  /** Sprung-Zustand */ private coyote = 0; private bufferT = 0; private lockT = 0; private rising = false; private canDouble = false; private peakY = 0; private airT = 0; private holdT = 0; private fallTop = 0;
  /** waagrechte Geschwindigkeit (m/s, Welt) */ private hv = new Vector3();
  /** betäubt/umgeworfen (s): keine Steuerung; ko = liegt bis zum Aufwachen */ stun = 0; ko = false; private knockV = new Vector3();
  /** im Netz gefangen (s): stark verlangsamt */ netted = 0;
  /** Messwerte (Tests): höchster Punkt über Absprung, Doppelsprünge */ stats = { lastJumpHeight: 0, doubles: 0, slams: 0, jumpStartY: 0 };
  events: PlayerEvents = {};
  /** Blitz-Aufladung (0..1) für Haltung/Leuchten */ charging = 0;
  constructor(private scene: Scene, start: Vector3, private colliders: (m: AbstractMesh) => boolean) {
    this.rays = new Rays(scene);
    this.ctrl = new PhysicsCharacterController(start, { capsuleHeight: 1.0, capsuleRadius: 0.35 }, scene);
    this.ctrl.maxStepHeight = 0.45; this.ctrl.maxSlopeCosine = Math.cos(50 * Math.PI / 180);
    this.camera = new FreeCamera('kamera', start.add(new Vector3(0, 3, 6)), scene); this.camera.minZ = 0.1; this.camera.maxZ = 8000; this.camera.fov = CAM.fov;
    scene.activeCamera = this.camera;
  }
  bletz!: Bletz;
  /** Blëtz-Modell bauen (eigenes Modell aus Grundformen) */
  async load(withLight = true) {
    this.bletz = new Bletz(this.scene, withLight); this.root = this.bletz.root;
    return this.bletz.meshes;
  }
  get position() { return this.ctrl.getPosition(); }
  get forward() { return new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  get onGround() { return this.grounded; }
  get verticalSpeed() { return this.vy; }
  /** Blëtz steigt ein (Modell aus) oder aus (an Position pos) */
  setDriving(on: boolean, pos?: Vector3) {
    this.bletz.setEnabled(!on);
    if (pos) { this.ctrl.setPosition(pos); this.ctrl.setVelocity(Vector3.Zero()); this.speed = 0; this.hv.setAll(0); this.vy = 0; }
  }
  /** Kamera hinter dem Auto; Sichtfeld wächst mit dem Tempo */
  followCar(dt: number, pos: Vector3, yaw: number, speed: number, input: Input) {
    this.ctrl.setPosition(pos.add(new Vector3(0, 1.2, 0))); this.ctrl.setVelocity(Vector3.Zero());
    this.camPitch = Math.max(-0.2, Math.min(1.0, this.camPitch + input.look.y * 0.003));
    if (Math.abs(input.look.x) > 0.5) this.free = 1.6; this.free -= dt;
    this.camYaw -= input.look.x * 0.004;
    if (this.free <= 0) { let d = yaw + Math.PI - this.camYaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; this.camYaw += d * (1 - Math.exp(-dt * 3)); this.camPitch += (0.22 - this.camPitch) * (1 - Math.exp(-dt * 2)); }
    const a = Math.abs(speed);
    this.fx.rumble = Math.max(0, Math.min(1, (a - 18) / 14));
    this.fovWant = CAM.fov + Math.min(CAM.fovCarMax - CAM.fov, a * 0.008);
    const dist = this.camDist; this.camDist = 7.5 + a * 0.08; this.updateCamera(dt, pos.add(new Vector3(0, 0.6, 0))); this.camDist = dist;
  }
  private free = 0; private fovWant: number = CAM.fov;
  /** Stoß (z. B. vom Auto erwischt): fliegt weg, kurz betäubt */
  knock(v: Vector3, stun = 1.1) {
    this.knockV.copyFrom(v); this.hv.set(v.x, 0, v.z); this.vy = Math.max(this.vy, v.y); this.stun = Math.max(this.stun, stun);
    this.lockT = 0.15; this.fx.shake(0.55); this.fx.punch(v.scale(0.04));
  }
  /** alter Name (main.ts): kurzer Stoß */
  bump(v: Vector3) { this.knock(v, 0.4); }
  /** am Startpunkt aufwachen */
  revive(pos: Vector3) {
    this.ko = false; this.stun = 0; this.netted = 0; this.hv.setAll(0); this.vy = 0; this.speed = 0;
    this.ctrl.setPosition(pos); this.ctrl.setVelocity(Vector3.Zero()); this.camPos.setAll(0);
  }

  update(dt: number, input: Input) {
    if (dt <= 0) return;
    const down = this.stun > 0 || this.ko;
    this.stun = Math.max(0, this.stun - dt); this.netted = Math.max(0, this.netted - dt);
    // Kamera drehen
    this.camYaw -= input.look.x * 0.004; this.camPitch = Math.max(-0.35, Math.min(1.2, this.camPitch + input.look.y * 0.003));
    // Wunschrichtung relativ zur Kamera
    const fx = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw), rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
    let mx = fx * input.move.y + rx * input.move.x, mz = fz * input.move.y + rz * input.move.x;
    let mag = Math.min(1, Math.hypot(mx, mz)); if (mag > 0.01) { mx /= mag; mz /= mag; }
    if (down) mag = 0;
    const sprinting = input.sprint && mag > 0.3 && this.netted <= 0;
    const top = (sprinting ? MOVE.sprint : MOVE.walk) * (this.netted > 0 ? 0.25 : 1) * (this.charging > 0 ? 0.6 : 1);

    // Boden?
    const support = this.ctrl.checkSupport(dt, new Vector3(0, -1, 0));
    const wasGrounded = this.grounded;
    this.lockT -= dt;
    this.grounded = support.supportedState === CharacterSupportedState.SUPPORTED && this.lockT <= 0 && this.vy <= 0.5;
    if (this.grounded) { this.coyote = MOVE.coyote; this.canDouble = true; } else this.coyote -= dt;

    // Landung
    if (this.grounded && !wasGrounded) {
      const impact = -this.vy, p = this.ctrl.getPosition();
      if (this.airT > 0.08) {
        const fell = this.fallTop - p.y;
        if (fell > MOVE.slamHeight) { this.stats.slams++; this.events.slam?.(p, Math.min(1.6, fell / MOVE.slamHeight)); this.fx.shake(0.6); this.fx.punch(new Vector3(0, -0.35, 0)); }
        else if (impact > MOVE.landSoft) { this.fx.shake(Math.min(0.3, impact * 0.015)); this.fx.punch(new Vector3(0, -Math.min(0.25, impact * 0.015), 0)); }
        if (impact > MOVE.landSoft) this.events.land?.(impact, p);
        this.bletz.land(Math.min(1, impact / MOVE.slamSpeed));
      }
      this.vy = 0; this.rising = false; this.airT = 0;
    }
    if (!this.grounded) { if (wasGrounded) this.fallTop = this.ctrl.getPosition().y; this.airT += dt; }

    // Sprung: Puffer + Coyote-Time; zweiter Druck in der Luft = Doppelsprung
    if (!down && input.pressed('jump')) this.bufferT = MOVE.buffer; else this.bufferT -= dt;
    let jumped = false;
    if (this.bufferT > 0 && this.coyote > 0 && this.lockT <= 0) {
      this.vy = Math.sqrt(2 * MOVE.gUp * MOVE.jumpHeight); this.coyote = 0; this.bufferT = 0; this.lockT = MOVE.jumpLock; this.rising = true; this.grounded = false; jumped = true; this.holdT = 0;
      this.stats.jumpStartY = this.ctrl.getPosition().y; this.peakY = this.stats.jumpStartY; if (this.coyote < MOVE.coyote) this.fallTop = Math.max(this.fallTop, this.peakY); else this.fallTop = this.peakY;
      this.events.jump?.(false, this.ctrl.getPosition()); this.bletz.jump();
      // KLANG: sprung
    } else if (!down && input.pressed('jump') && !this.grounded && this.coyote <= 0 && this.canDouble) {
      this.vy = Math.sqrt(2 * MOVE.gUp * MOVE.doubleHeight); this.canDouble = false; this.bufferT = 0; this.rising = true; jumped = true; this.holdT = 0; this.stats.doubles++;
      this.events.jump?.(true, this.ctrl.getPosition()); this.bletz.jump(true); this.fx.fov(0.08);
      // KLANG: doppelsprung (Blitz-Stoß)
    }
    // variable Sprunghöhe: früh loslassen = flacher
    this.holdT += dt;
    if (this.rising && !input.held('jump') && this.vy > 0 && this.holdT >= MOVE.minHold) { this.vy *= MOVE.jumpCut; this.rising = false; }
    if (this.vy <= 0) this.rising = false;

    // waagrecht: Beschleunigung zur Wunschgeschwindigkeit (am Boden stark, in der Luft schwächer)
    const want = new Vector3(mx * mag * top, 0, mz * mag * top);
    const acc = down ? (this.grounded ? 10 : 1) : !this.grounded ? MOVE.airAccel : mag < 0.05 ? MOVE.decel : (sprinting && this.hv.length() > MOVE.walk ? MOVE.sprintAccel : MOVE.accel);
    const dv = want.subtract(this.hv); const L = dv.length(), step = acc * dt;
    if (L > step) dv.scaleInPlace(step / L); this.hv.addInPlace(dv);
    this.speed = this.hv.length();
    if (mag > 0.05 && !down) { const w = Math.atan2(mx, mz); let d = w - this.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; this.yaw += d * (1 - Math.exp(-dt * MOVE.turn * (this.grounded ? 1 : 0.5))); }

    // senkrecht: Steig-/Fall-Schwerkraft, Durchschnittsgeschwindigkeit des Schritts
    let vyAvg = 0;
    if (this.grounded && !jumped) { this.vy = 0; }
    else {
      const g = this.vy > 0 && this.rising ? MOVE.gUp : MOVE.gFall;
      const v0 = this.vy; this.vy = Math.max(-MOVE.gMaxFall, this.vy - g * dt); vyAvg = (v0 + this.vy) / 2;
    }
    const cur = this.ctrl.getVelocity();
    let v: Vector3;
    if (this.grounded && !jumped) {
      const desired = this.hv.clone();
      const fwd = this.hv.lengthSquared() > 1e-4 ? this.hv.normalizeToNew() : this.forward;
      v = this.ctrl.calculateMovement(dt, fwd, support.averageSurfaceNormal, cur, support.averageSurfaceVelocity, desired, new Vector3(0, 1, 0));
      v.subtractInPlace(support.averageSurfaceVelocity);
      const n = support.averageSurfaceNormal; const dot = v.dot(n); v.subtractInPlace(n.scale(dot));
      v.addInPlace(support.averageSurfaceVelocity);
    } else {
      v = new Vector3(this.hv.x, vyAvg, this.hv.z);
    }
    this.ctrl.setVelocity(v);
    this.ctrl.integrate(dt, support, this.noGravity);
    // gegen Decke/Wand gestoßen: Geschwindigkeit übernehmen
    const after = this.ctrl.getVelocity();
    if (!this.grounded && this.vy > 0 && after.y < this.vy * 0.5 && after.y < 0.5) { this.vy = Math.min(this.vy, Math.max(0, after.y)); this.rising = false; }
    const p = this.ctrl.getPosition();
    if (!this.grounded) { this.fallTop = Math.max(this.fallTop, p.y); this.peakY = Math.max(this.peakY, p.y); this.stats.lastJumpHeight = Math.max(0, this.peakY - this.stats.jumpStartY); }

    // Modell folgen lassen
    this.root.position.set(p.x, p.y - 0.85, p.z);
    this.root.rotationQuaternion = Quaternion.FromEulerAngles(0, this.yaw, 0);
    this.bletz.animate(dt, this.speed, this.grounded, { vy: this.vy, down: down ? 1 : 0, charge: this.charging, netted: this.netted > 0 });
    // Sprint: Sichtfeld weiten, leichtes Wackeln, Kamera etwas zurück
    const sp = Math.max(0, Math.min(1, (this.speed - MOVE.walk) / (MOVE.sprint - MOVE.walk)));
    this.fovWant = CAM.fov + (CAM.fovSprint - CAM.fov) * sp;
    this.fx.rumble = sp * 0.6;
    const dist = this.camDist; this.camDist = CAM.dist + (CAM.distSprint - CAM.dist) * sp + (this.charging > 0 ? -0.6 * this.charging : 0);
    this.updateCamera(dt, p); this.camDist = dist;
  }

  private camPos = new Vector3(); private curDist = -1;
  private updateCamera(dt: number, p: Vector3) {
    const tgt = p.add(new Vector3(0, CAM.height, 0));
    const cp = Math.cos(this.camPitch), dir = new Vector3(Math.sin(this.camYaw) * cp, Math.sin(this.camPitch), Math.cos(this.camYaw) * cp);
    // Kollision: drei Strahlen (Mitte, links, rechts) – das Minimum ruckelt nicht an Kanten
    let free = this.camDist; const side = new Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw)).scale(0.35);
    for (const o of [Vector3.Zero(), side, side.scale(-1)]) { const hit = this.rays.cast(tgt.add(o), dir, this.camDist); if (hit && hit.distance - 0.35 < free) free = Math.max(0.8, hit.distance - 0.35); }
    if (this.curDist < 0) this.curDist = free;
    this.curDist += (free - this.curDist) * (1 - Math.exp(-dt * (free < this.curDist ? CAM.collideIn : CAM.collideOut)));
    const want = tgt.add(dir.scale(this.curDist));
    if (this.camPos.lengthSquared() === 0) this.camPos.copyFrom(want);
    this.camPos = Vector3.Lerp(this.camPos, want, 1 - Math.exp(-dt * CAM.follow));
    // senkrecht weicher (Sprünge schaukeln die Kamera nicht hoch)
    const off = this.fx.update(dt);
    this.camera.position.copyFrom(this.camPos).addInPlace(off); this.camera.setTarget(tgt.add(off.scale(0.5)));
    const fw = this.fovWant + this.fx.fovAdd; this.camera.fov += (fw - this.camera.fov) * (1 - Math.exp(-dt * 6));
  }
}
