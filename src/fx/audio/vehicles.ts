/**
 * Fahrzeug-Klänge: Motor mit Drehzahl-/Gang-Modell (zwei Aufnahmen je Motor-Charakter, Tonhöhe + Überblendung),
 * Verkehr in der Nähe (3D), Sirenen der Polizei mit Doppler, Reifen, Aufprall, Türen, Blinker, Hupe, Druckluft.
 */
import { ENGINES, engineKind, type EngineDef, type EngineKind } from './names';
import { audio, type AudioSystem, type LoopProxy } from './system';
import type { Vec } from './mixer';

export interface EngineState { rpm: number; gear: number; load: number }
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/**
 * Drehzahl-Modell (rein rechnerisch, testbar): Tempo (m/s) + Gas (0..1) → Drehzahl, Gang, Last.
 * Schaltet hoch bei 55 % (wenig Gas) bis 85 % (Vollgas) der Höchstdrehzahl, runter unter 30 %.
 */
export function engineStep(d: EngineDef, st: EngineState, speed: number, throttle: number, dt: number): EngineState {
  const v = Math.abs(speed), gas = clamp(Math.abs(throttle));
  if (!d.gears.length) { // Elektro: kein Getriebe, Drehzahl ∝ Tempo
    const rpm = 600 + v * 260; st.rpm += (rpm - st.rpm) * clamp(dt * 6); st.gear = 0; st.load += (gas - st.load) * clamp(dt * 5); return st;
  }
  const n = d.gears.length, span = d.rpmMax - d.rpmIdle;
  const rpmIn = (g: number) => d.rpmIdle + (v / d.gears[g]) * span;
  let g = speed < -0.3 ? 0 : st.gear;
  const up = d.rpmMax * (0.55 + 0.3 * gas), down = d.rpmMax * 0.3;
  if (g < n - 1 && rpmIn(g) > up) g++;
  else if (g > 0 && rpmIn(g) < down) g--;
  g = Math.min(g, n - 1);
  // im ersten Gang beim Anfahren: Kupplung schleift, Drehzahl hängt am Gas
  let target = rpmIn(g);
  if (g === 0 && v < d.gears[0] * 0.25) target = Math.max(target, d.rpmIdle + gas * span * 0.35);
  target = clamp(target, d.rpmIdle * 0.95, d.rpmMax);
  const k = g !== st.gear ? 18 : 7; // beim Schalten fällt/steigt die Drehzahl schnell
  st.rpm += (target - st.rpm) * clamp(dt * k); st.gear = g; st.load += (gas - st.load) * clamp(dt * 6);
  return st;
}

/** ein klingender Motor (eine oder zwei Schleifen), 3D am Fahrzeug */
export class EngineVoice {
  st: EngineState; private a: LoopProxy; private b: LoopProxy | null;
  constructor(sys: AudioSystem, readonly kind: EngineKind, pos: Vec, twoLayers: boolean, ref: number) {
    const d = ENGINES[kind]; this.st = { rpm: d.rpmIdle || 600, gear: 0, load: 0 };
    this.a = sys.loop(d.idle, { pos, filter: true, ref }); this.b = twoLayers && d.load ? sys.loop(d.load, { pos, filter: true, ref }) : null;
  }
  /** Tempo m/s, Gas 0..1, Lautstärke-Faktor */
  update(dt: number, pos: Vec, speed: number, throttle: number, vol: number) {
    const d = ENGINES[this.kind], s = engineStep(d, this.st, speed, throttle, dt);
    const mix = engineMix(d, s);
    this.a.setPos(pos); this.a.set(vol * d.vol * (this.b ? mix.idleGain : 1), this.b ? mix.idleRate : mix.singleRate);
    this.a.setCutoff(mix.cutoff);
    if (this.b) { this.b.setPos(pos); this.b.set(vol * d.vol * mix.loadGain, mix.loadRate); this.b.setCutoff(mix.cutoff); }
  }
  stop() { this.a.stop(); this.b?.stop(); }
}

/** Mischung der zwei Motor-Schleifen aus Drehzahl/Last (rein rechnerisch, für Offline-Test und Spiel gleich) */
export function engineMix(d: EngineDef, s: EngineState) {
  if (!d.gears.length) { const r = clamp(s.rpm / d.refIdle, 0.35, 2.6); return { idleGain: 0.35 + 0.65 * clamp(s.rpm / 6000), loadGain: 0, idleRate: r, loadRate: r, singleRate: r, cutoff: 2500 + 9000 * (0.4 + 0.6 * s.load) }; }
  const x = clamp((s.rpm - d.rpmIdle * 1.1) / (d.refLoad * 1.3 - d.rpmIdle * 1.1));
  const body = 0.6 + 0.4 * s.load; // unter Last lauter
  return {
    idleGain: Math.cos(x * Math.PI / 2) * body, loadGain: Math.sin(x * Math.PI / 2) * body,
    idleRate: clamp(s.rpm / d.refIdle, 0.6, 2.4), loadRate: clamp(s.rpm / d.refLoad, 0.55, 2.6), singleRate: clamp(s.rpm / d.refIdle, 0.6, 2.4),
    cutoff: 700 + 11000 * clamp(0.25 + 0.75 * s.load) * clamp(0.35 + s.rpm / d.rpmMax),
  };
}

/** was das Fahrzeug-Audio von einem Auto wissen muss (passt zu src/vehicles/traffic.ts → Car) */
export interface CarLike { model: string; kind: string; pos: Vec; speed: number; yaw: number; steer?: number }

export class VehicleAudio {
  private player: { car: CarLike; ev: EngineVoice; yaw: number; v: number } | null = null;
  private ai = new Map<CarLike, { ev: EngineVoice; v: number; seen: number; stopT: number; honk: number }>();
  private sirens = new Map<CarLike, { l: LoopProxy; d: number; rate: number }>();
  private squeal: LoopProxy; private blink = { on: false, t: 0, n: 0, hold: 0, k: 0 };
  private honkCd = 0;
  constructor(private sys: AudioSystem = audio) { this.squeal = sys.loop('reifen', { pos: { x: 0, y: 0, z: 0 }, ref: 8 }); }

  /**
   * jedes Bild: player = gefahrenes Auto (oder null), throttle/steer = Eingabe, cars = alle Fahrzeuge,
   * siren = Polizei jagt (Fahndung > 0), focus = Ort von Blëtz bzw. Auto
   */
  update(dt: number, player: CarLike | null, throttle: number, steer: number, cars: CarLike[], siren: boolean, focus: Vec) {
    const sys = this.sys, mobile = sys.mobile;
    // ---- eigenes Auto ----
    if (player && this.player?.car !== player) { this.player?.ev.stop(); this.player = { car: player, ev: new EngineVoice(sys, engineKind(player.model), player.pos, true, 6), yaw: player.yaw, v: player.speed }; }
    if (!player && this.player) { this.player.ev.stop(); this.player = null; this.squeal.set(0); this.blinkOff(); }
    if (this.player && player) {
      const P = this.player, gas = Math.sign(player.speed || 1) * throttle > 0 ? Math.abs(throttle) : 0.05;
      P.ev.update(dt, player.pos, player.speed, gas, 1.15);
      // Reifen: Querbeschleunigung (Gierrate × Tempo) und harte Verzögerung
      let dy = player.yaw - P.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      const yawRate = Math.abs(dy) / Math.max(dt, 1e-3), lat = yawRate * Math.abs(player.speed), acc = (Math.abs(player.speed) - Math.abs(P.v)) / Math.max(dt, 1e-3);
      const sq = clamp((lat - 9) / 10) + clamp((-acc - 9) / 8) * (Math.abs(player.speed) > 4 ? 1 : 0);
      this.squeal.setPos(player.pos); this.squeal.set(clamp(sq), 0.9 + clamp(sq) * 0.2, 0.05);
      P.yaw = player.yaw; P.v = player.speed;
      // Blinker: langsam fahren und lenken (Abbiegen)
      const turning = Math.abs(steer) > 0.5 && Math.abs(player.speed) < 7 && Math.abs(player.speed) > 0.3;
      this.blink.hold = turning ? this.blink.hold + dt : 0;
      if (this.blink.hold > 0.25) { this.blink.on = true; this.blink.t = Math.max(this.blink.t, 0); this.blink.n = 1.2; }
      this.blink.n -= dt; if (this.blink.n <= 0) this.blinkOff();
      if (this.blink.on) { this.blink.t -= dt; if (this.blink.t <= 0) { this.blink.t += 0.36; sys.play('blinker', null, { variant: this.blink.k++ % 2 }); } }
    }
    // ---- Verkehr in der Nähe: die nächsten fahrenden Autos bekommen einen Motor ----
    const maxAI = mobile ? 2 : 5, near: Array<[CarLike, number]> = [];
    for (const c of cars) {
      if (c === player || c.kind === 'parked' || c.kind === 'player') continue;
      const d = Math.hypot(c.pos.x - focus.x, c.pos.z - focus.z); if (d < 70) near.push([c, d]);
    }
    near.sort((a, b) => a[1] - b[1]); const keep = new Set(near.slice(0, maxAI).map(n => n[0]));
    for (const [c, e] of this.ai) if (!keep.has(c)) { e.ev.stop(); this.ai.delete(c); }
    this.honkCd -= dt;
    for (const c of keep) {
      let e = this.ai.get(c);
      if (!e) { e = { ev: new EngineVoice(sys, engineKind(c.model), c.pos, !mobile, 6), v: c.speed, seen: 0, stopT: 0, honk: 0 }; this.ai.set(c, e); }
      const acc = (Math.abs(c.speed) - Math.abs(e.v)) / Math.max(dt, 1e-3); e.v = c.speed; e.seen += dt;
      e.ev.update(dt, c.pos, c.speed, clamp(0.25 + acc / 2.5, 0.05, 1), 0.8);
      // Bus/Lkw hält an: Druckluft; blockiert der Spieler: hupen
      const k = engineKind(c.model);
      if (Math.abs(c.speed) < 0.2) e.stopT += dt; else e.stopT = 0;
      if (k === 'bus' && e.stopT > 0 && e.stopT <= dt && e.seen > 2) sys.play('druckluft', c.pos);
      const dp = Math.hypot(c.pos.x - focus.x, c.pos.z - focus.z);
      if (e.stopT > 1.5 && dp < 9 && this.honkCd <= 0 && c.kind === 'traffic' && Math.random() < dt * 0.5) { sys.play('hupe', c.pos); this.honkCd = 6; }
    }
    // ---- Sirenen: nächste Polizeiwagen im Einsatz, mit Doppler ----
    const maxS = mobile ? 1 : 2, cops = siren ? cars.filter(c => c.kind === 'police').map(c => [c, Math.hypot(c.pos.x - focus.x, c.pos.z - focus.z)] as [CarLike, number]).sort((a, b) => a[1] - b[1]).slice(0, maxS) : [];
    const ks = new Set(cops.map(c => c[0]));
    for (const [c, s] of this.sirens) if (!ks.has(c)) { s.l.stop(); this.sirens.delete(c); }
    const L = sys.listenerPos;
    for (const [c] of cops) {
      let s = this.sirens.get(c);
      const d = Math.hypot(c.pos.x - L.x, c.pos.y - L.y, c.pos.z - L.z);
      if (!s) { s = { l: sys.loop('sirene', { pos: c.pos, ref: 25 }), d, rate: 1 }; this.sirens.set(c, s); }
      const vr = (d - s.d) / Math.max(dt, 1e-3); s.d = d; // >0: entfernt sich
      const want = clamp(343 / (343 + clamp(vr, -60, 60)), 0.85, 1.18); s.rate += (want - s.rate) * clamp(dt * 4);
      s.l.setPos(c.pos); s.l.set(1, s.rate, 0.08);
    }
  }
  private blinkOff() { this.blink.on = false; this.blink.hold = 0; this.blink.t = 0; }
  /** Unfall: Stärke nach Tempo (m/s) */
  crash(v: number, pos: Vec) {
    const s = this.sys;
    if (v < 11) s.play('aufprall_leicht', pos, { vol: clamp(0.4 + v / 12, 0.4, 1) });
    else { s.play('aufprall_schwer', pos, { vol: clamp(0.6 + v / 30, 0.6, 1.2) }); if (v > 15) s.play('glas', pos, { delay: 0.05 }); s.duck(0.35, 1.0); }
    if (v > 8) s.play('reifen_kurz', pos, { vol: 0.6 });
  }
  /** Tür beim Ein-/Aussteigen */
  door(open: boolean, pos: Vec) { if (open) { this.sys.play('tuer_auf', pos); this.sys.play('tuer_zu', pos, { delay: 0.7 }); } else { this.sys.play('tuer_auf', pos, { variant: 0 }); this.sys.play('tuer_zu', pos, { delay: 0.55 }); } }
  /** Hupe des Spielers */
  horn(pos: Vec) { this.sys.play('hupe', pos, { variant: 0 }); }
  /** Explosion (z. B. Auto fliegt in die Luft) */
  explosion(pos: Vec) { this.sys.play('explosion', pos); this.sys.play('glas', pos, { delay: 0.12, vol: 0.7 }); this.sys.duck(0.6, 2.2); }
  stats() { return { aiEngines: this.ai.size, sirens: this.sirens.size, player: !!this.player }; }
}
