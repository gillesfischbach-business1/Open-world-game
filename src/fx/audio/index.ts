/**
 * Ton im Spiel – Einstieg für alle Teams.
 *
 *   import { audio } from './fx/audio';
 *   audio.play('donner_nah', pos);                 // Einzelklang, 3D am Ort pos (ohne pos: direkt im Ohr)
 *   audio.play('klick');                           // Oberfläche
 *   const l = audio.loop('wind'); l.set(0.5);      // Schleife: Lautstärke/Tonhöhe laufend ändern, l.stop() beendet
 *   audio.duck(0.6, 2);                            // große Ereignisse: Rest der Mischung kurz leiser
 *
 *   game.hero.footstep('gras', pos) · game.hero.donnerblitz(pos) · game.vehicles.crash(v, pos) · game.vehicles.explosion(pos)
 *   game.amb.weather = { rain: 0..1, wind: 0..1 }  // Schnittstelle für das Wetter
 *
 * Alle Namen mit Beschreibung: ./names.ts · Dateien: public/audio (erzeugt von tools/audio/build_audio.py)
 */
import type { Scene } from '@babylonjs/core';
import { audio, AudioSystem } from './system';
import { Mixer, type Vec } from './mixer';
import { MANIFEST } from './manifest.gen';
import { ENGINES, type EngineKind, type SoundName, type Surface, STEP } from './names';
import { BletzAudio, PeopleAudio, SurfaceProbe, type HeroFrame } from './bletz';
import { VehicleAudio, engineStep, engineMix, type CarLike } from './vehicles';
import { Ambience } from './ambience';

export { audio, AudioSystem } from './system';
export { SOUNDS, SOUND_NAMES, type SoundName, type Surface, type Bus } from './names';
export type { Vec } from './mixer';

export interface GameAudioWorld {
  rail: { p: number[] }[]; areas: Record<string, number[][]>;
  cafe?: { inside(x: number, z: number): boolean; door: Vec };
  height(x: number, z: number): number;
}
export interface AudioFrame {
  /** Kamera = Zuhörer */ camera: { position: Vec; getTarget(): Vec };
  hero: HeroFrame; car: CarLike | null; throttle: number; steer: number; cars: CarLike[];
  heat: number; hour: number; walkers: Array<{ id: object; pos: Vec; speed: number }>;
}

/** Spektrum-Kennwerte: Schwerpunkt (Hz, 30–4000) und tiefster kräftiger Ton (Hz, 25–300 = Motor-Zündfrequenz) */
function spectrum(x: Float32Array, sr: number) {
  const N = 8192, mag = new Float64Array(N / 2);
  for (let o = 0; o + N <= x.length; o += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[o + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im); for (let k = 1; k < N / 2; k++) mag[k] += Math.hypot(re[k], im[k]);
  }
  let num = 0, den = 0, pk = 0, pf = 0;
  for (let k = 1; k < N / 2; k++) { const f = k * sr / N; if (f >= 30 && f <= 4000) { num += mag[k] * f; den += mag[k]; } if (f >= 25 && f <= 300 && mag[k] > pk) { pk = mag[k]; pf = f; } }
  return { hz: den ? Math.round(num / den) : 0, grund: Math.round(pf) };
}
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) {
      const ur = re[i + j], ui = im[i + j], vr = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, vi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
      re[i + j] = ur + vr; im[i + j] = ui + vi; re[i + j + len / 2] = ur - vr; im[i + j + len / 2] = ui - vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}

export class GameAudio {
  readonly audio = audio; readonly hero: BletzAudio; readonly people: PeopleAudio; readonly vehicles: VehicleAudio; readonly amb: Ambience;
  private heat = 0;
  constructor(scene: Scene, w: GameAudioWorld, mobile: boolean) {
    audio.init({ mobile });
    const probe = new SurfaceProbe(scene, w.areas, w.cafe?.inside);
    this.hero = new BletzAudio(probe); this.people = new PeopleAudio(); this.vehicles = new VehicleAudio();
    this.amb = new Ambience({ rail: w.rail, plazas: w.areas.plaza ?? [], cafe: w.cafe, height: w.height });
    // Oberfläche: Klick bei Knöpfen in Dialogen/Menüs (nicht bei den Spiel-Knöpfen ZAP/SPRANG …)
    document.addEventListener('pointerup', e => { const b = (e.target as HTMLElement | null)?.closest?.('button'); if (b && !b.closest('.btns')) audio.play('klick'); }, { capture: true });
  }
  /** einmal pro Bild */
  frame(dt: number, f: AudioFrame) {
    const c = f.camera.position, t = f.camera.getTarget(), L = Math.hypot(t.x - c.x, t.y - c.y, t.z - c.z) || 1;
    audio.setListener(c, { x: (t.x - c.x) / L, y: (t.y - c.y) / L, z: (t.z - c.z) / L });
    if (!audio.running) return;
    const focus = f.car ? f.car.pos : f.hero.pos;
    this.hero.update(dt, f.hero);
    this.vehicles.update(dt, f.car, f.throttle, f.steer, f.cars, f.heat > 0, focus);
    let carsNear = 0; for (const x of f.cars) if (x.kind !== 'parked' && Math.hypot(x.pos.x - focus.x, x.pos.z - focus.z) < 120) carsNear++;
    this.amb.update(dt, { listener: c, hour: f.hour, carsNear, inCar: !!f.car });
    this.people.update(dt, f.walkers, c);
    if (f.heat > this.heat) audio.play('fahndung'); this.heat = f.heat;
    audio.tick();
  }
  footstep(surface: Surface, pos: Vec, vol = 0.6) { audio.play(STEP[surface], pos, { vol }); }
  /** für Tests/?debug */
  stats() { return { ...audio.stats(), ...this.vehicles.stats(), steps: this.hero.counts, surface: this.hero.surface }; }

  /**
   * Selbstprüfung ohne Lautsprecher (OfflineAudioContext): Pegel bei Blitz/Donner und Motor bei zwei Tempi.
   * Ergebnis: Pegel in dBFS, Drehzahl, Gang, mittlere Frequenz (Nulldurchgänge) – für den e2e-Test.
   */
  async selfTest(kind: EngineKind = 'klein') {
    const render = async (names: SoundName[], sec: number, build: (m: Mixer) => void) => {
      const sr = 44100, off = new OfflineAudioContext(1, Math.floor(sr * sec), sr), bufs = new Map<string, AudioBuffer>();
      for (const n of names) {
        const r = await fetch(`./audio/${MANIFEST[n].f}`); const ab = await r.arrayBuffer();
        bufs.set(n, await off.decodeAudioData(ab));
      }
      const m = new Mixer(off, bufs); build(m); m.tick();
      const out = (await off.startRendering()).getChannelData(0);
      let s = 0; for (let i = 0; i < out.length; i++) s += out[i] * out[i];
      return { db: +(10 * Math.log10(s / out.length + 1e-12)).toFixed(1), ...spectrum(out, sr) };
    };
    const blitz = await render(['blitz_zap', 'donner_nah'], 2, m => { m.play('blitz_zap', {}); m.play('donner_nah', { delay: 0.1 }); });
    const stille = await render(['blitz_zap'], 0.5, () => {});
    const d = ENGINES[kind];
    const motor = async (speed: number, gas: number) => {
      let st = { rpm: d.rpmIdle, gear: 0, load: 0 }; for (let i = 0; i < 300; i++) st = engineStep(d, st, speed * Math.min(1, i / 200), gas, 1 / 60);
      const mx = engineMix(d, st), names = [d.idle, ...(d.load ? [d.load] : [])] as SoundName[];
      const r = await render(names, 1.5, m => {
        const a = m.loop(d.idle, { filter: true }); a.set(mx.idleGain, mx.idleRate, 0.01); a.setCutoff(mx.cutoff);
        if (d.load) { const b = m.loop(d.load, { filter: true }); b.set(mx.loadGain, mx.loadRate, 0.01); b.setCutoff(mx.cutoff); }
      });
      return { ...r, rpm: Math.round(st.rpm), gear: st.gear + 1, rate: +(mx.loadGain > mx.idleGain ? mx.loadRate : mx.idleRate).toFixed(2) };
    };
    return { blitz, stille, motorLangsam: await motor(2, 0.3), motorSchnell: await motor(22, 1) };
  }
}
