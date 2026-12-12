/**
 * Umgebung Belval: Stadt-Grundrauschen nach Verkehrsdichte, Vögel am Tag, Grillen nachts, Wind (Höhe, Wetter),
 * Stimmengewirr an Plätzen (3D), Café-Innenraum, Regen (Schnittstelle für das Wetter), Züge am Bahnhof
 * Belval-Université (Durchfahrt oder Einfahrt mit Bremsen).
 */
import { audio, type AudioSystem, type LoopProxy } from './system';
import type { Vec } from './mixer';

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
/** weiche Glocke um die Mitte c mit Breite w (Stunden, über Mitternacht hinweg) */
const bell = (h: number, c: number, w: number) => { let d = Math.abs(h - c); d = Math.min(d, 24 - d); return clamp(1 - d / w); };

export interface AmbienceWorld {
  /** Bahnlinien (x,z,Höhenversatz … wie world.json → rail) */ rail: { p: number[] }[];
  /** Platz-Flächen (x,z,… Ringe) */ plazas: number[][];
  /** Café: Innenraum-Test und Tür (3D-Quelle für Gemurmel draußen) */ cafe?: { inside(x: number, z: number): boolean; door: Vec };
  height(x: number, z: number): number;
}
export interface AmbienceFrame { listener: Vec; hour: number; carsNear: number; inCar: boolean }

export class Ambience {
  private beds: Record<'stadt_ruhig' | 'stadt_dicht' | 'voegel' | 'grillen' | 'wind' | 'regen' | 'cafe_in', LoopProxy>;
  private plaza: LoopProxy; private cafeOut: LoopProxy | null = null;
  private plazaPts: Vec[]; private rails: Array<Array<[number, number]>>;
  private trainT = 40 + Math.random() * 60;
  /** Wetter (Team Optik kann setzen): Regen 0..1, Wind 0..1 */
  weather = { rain: 0, wind: 0 };
  private density = 0;
  constructor(private w: AmbienceWorld, private sys: AudioSystem = audio) {
    const L = (n: Parameters<AudioSystem['loop']>[0]) => sys.loop(n);
    this.beds = { stadt_ruhig: L('stadt_ruhig'), stadt_dicht: L('stadt_dicht'), voegel: L('voegel'), grillen: L('grillen'), wind: L('wind'), regen: L('regen'), cafe_in: L('cafe_innen') };
    this.plazaPts = w.plazas.map(f => { let x = 0, z = 0; const n = f.length / 2; for (let i = 0; i < f.length; i += 2) { x += f[i]; z += f[i + 1]; } x /= n; z /= n; return { x, y: w.height(x, z) + 1.6, z }; });
    this.plaza = sys.loop('stimmen_platz', { pos: { x: 0, y: 0, z: 0 }, ref: 18 });
    if (w.cafe) this.cafeOut = sys.loop('cafe_innen', { pos: { ...w.cafe.door, y: w.cafe.door.y + 1.5 }, ref: 3 });
    this.rails = w.rail.map(r => { const o: Array<[number, number]> = []; for (let i = 0; i + 2 < r.p.length; i += 3) o.push([r.p[i], r.p[i + 1]]); return o; }).filter(r => r.length > 1);
  }
  update(dt: number, f: AmbienceFrame) {
    const { listener: P, hour } = f;
    const day = bell(hour, 13, 8), night = 1 - clamp(bell(hour, 13, 9.5) * 1.4), morning = bell(hour, 7.5, 3);
    const inside = this.w.cafe?.inside(P.x, P.z) ?? false, out = inside ? 0.25 : f.inCar ? 0.55 : 1;
    // Verkehrsdichte geglättet (Autos im Umkreis)
    this.density += (clamp(f.carsNear / 10) - this.density) * clamp(dt * 0.5);
    const cityBase = 0.35 + 0.65 * clamp(day + 0.3);
    this.beds.stadt_ruhig.set(out * cityBase * (1 - this.density * 0.6), 1, 0.5);
    this.beds.stadt_dicht.set(out * cityBase * this.density * 0.9, 1, 0.5);
    this.beds.voegel.set(out * clamp(day * 0.6 + morning * 0.6) * (1 - this.density * 0.4) * (1 - this.weather.rain * 0.8), 1, 1);
    this.beds.grillen.set(out * night * (1 - this.weather.rain), 1, 1);
    const above = clamp((P.y - this.w.height(P.x, P.z) - 8) / 40); // höher = mehr Wind (Dächer, Hochöfen)
    this.beds.wind.set(out * clamp(0.18 + above * 0.7 + this.weather.wind * 0.8), 1, 0.8);
    this.beds.regen.set((inside ? 0.3 : f.inCar ? 0.7 : 1) * this.weather.rain, 1, 1);
    this.beds.cafe_in.set(inside ? 1 : 0, 1, 0.4);
    this.sys.setReverb(inside ? 0.35 : 0);
    // Café von außen: hörbar nahe der Tür
    this.cafeOut?.set(inside ? 0 : 0.7);
    // Stimmengewirr: nächster Platz, tagsüber/abends
    let best: Vec | null = null, bd = 1e9; for (const p of this.plazaPts) { const d = Math.hypot(p.x - P.x, p.z - P.z); if (d < bd) { bd = d; best = p; } }
    if (best && bd < 140) { this.plaza.setPos(best); this.plaza.set(out * clamp(bell(hour, 15, 7) + 0.15) * (1 - this.weather.rain * 0.7), 1, 0.5); } else this.plaza.set(0);
    this.trains(dt, P);
  }
  /** Züge: alle paar Minuten eine Durchfahrt oder ein einfahrender Zug (bremst) am Bahnhof Belval-Université (Ursprung) */
  private trains(dt: number, P: Vec) {
    this.trainT -= dt; if (this.trainT > 0 || !this.rails.length) return;
    this.trainT = 150 + Math.random() * 150;
    if (Math.hypot(P.x, P.z) > 1200) return; // zu weit vom Bahnhof: nichts zu hören
    // Gleispunkt, der dem Bahnhof (0,0) am nächsten liegt – die Aufnahmen tragen Vorbeifahrt/Bremsen selbst
    let best: [number, number] = this.rails[0][0], bd = 1e9; for (const r of this.rails) for (const q of r) { const d = Math.hypot(q[0], q[1]); if (d < bd) { bd = d; best = q; } }
    const brake = Math.random() < 0.45, name = brake ? 'zug_bremsen' : 'zug_vorbei';
    this.trainPos = { x: best[0], y: this.w.height(best[0], best[1]) + 2, z: best[1] };
    if (!this.sys.play(name, this.trainPos)) { this.sys.ensure(name); this.trainT = 8; } // noch nicht geladen: gleich nochmal
  }
  /** Ort des letzten Zugs (für Tests/Fehlersuche) */ trainPos: Vec | null = null;
  /** sofort einen Zug schicken (Test, Mission) */ sendTrain() { this.trainT = 0; }
}
