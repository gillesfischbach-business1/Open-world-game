import { Vector3 } from '@babylonjs/core';

/**
 * Kamera-Effekte: Wackeln (Trauma-Modell: Stärke² und Rauschen), kurzer Stoß in eine Richtung,
 * Sichtfeld-Zuschlag (FOV-Kick). Alles zeitbasiert, unabhängig von der Bildrate.
 */
export class CamFx {
  private trauma = 0; private t = 0; private kick = new Vector3(); private fovKick = 0;
  /** dauerhaftes, leichtes Wackeln (z. B. Sprint, schnelle Autofahrt), 0..1 */ rumble = 0;
  /** Stärke 0..1 (addiert, gedeckelt) */
  shake(a: number) { this.trauma = Math.min(1, this.trauma + a); }
  /** Stoß in Weltrichtung (m), klingt schnell ab */
  punch(v: Vector3) { this.kick.addInPlace(v); }
  /** Sichtfeld kurz weiten (rad) */
  fov(a: number) { this.fovKick = Math.max(this.fovKick, a); }
  get fovAdd() { return this.fovKick; }
  /** Versatz der Kamera in diesem Bild */
  update(dt: number): Vector3 {
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.fovKick *= Math.exp(-dt * 6);
    const s = this.trauma * this.trauma * 0.32 + this.rumble * 0.025, t = this.t;
    const n = (a: number, b: number) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.3) * 0.4;
    const off = new Vector3(n(37, 53) * s, n(41, 29) * s, n(31, 47) * s * 0.5).addInPlace(this.kick);
    this.kick.scaleInPlace(Math.exp(-dt * 10));
    return off;
  }
}
