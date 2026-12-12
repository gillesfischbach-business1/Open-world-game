import { SPECS } from './carmodels';

/**
 * Fahreigenschaften je Fahrzeugtyp (Daten statt Zahlen im Code).
 * Maße (Länge, Breite, Radstand, Radradius, Bodenfreiheit, Dachhöhe) kommen aus den Bauplänen in carmodels.ts,
 * Masse/Leistung/Antrieb/Grip aus dieser Tabelle – grob an typische Fahrzeuge der Klasse angelehnt.
 */
export interface Handling {
  /** kg */ mass: number; /** W */ power: number; /** N Antriebskraft bei kleiner Geschwindigkeit */ maxForce: number;
  /** m/s Höchstgeschwindigkeit */ vmax: number; /** N Bremskraft gesamt */ brake: number;
  /** Reibwert Reifen */ grip: number; /** Antrieb: Front, Heck, Allrad */ drive: 'F' | 'R' | 'A';
  /** größter Lenkeinschlag (rad) */ steerMax: number; /** Federweg (m), Federsteifigkeit-Faktor, Dämpfung ζ */ travel: number; stiff: number; damp: number;
  /** Schwerpunkthöhe (m über Boden), Länge/Breite/Höhe Aufbau, Radstand, Spur, Radradius, Vorderachse z, Hinterachse z */
  cgH: number; L: number; W: number; H: number; wheelBase: number; track: number; wheelR: number; zF: number; zR: number;
  /** Übersetzungen (für Drehzahl/Gang – Motorklang) */ gears: number[]; final: number; idle: number; redline: number;
}

type Row = [mass: number, kW: number, vmaxKmh: number, drive: 'F' | 'R' | 'A', grip: number, steerDeg: number, cgFactor: number];
/** Masse, Leistung, Spitze, Antrieb, Grip, Lenkeinschlag, Schwerpunkt-Anteil der Höhe */
const TABLE: Record<string, Row> = {
  kleinwagen: [1050, 55, 165, 'F', 1.0, 38, 0.36], supermini: [1150, 70, 180, 'F', 1.0, 36, 0.36], kompakt: [1300, 96, 200, 'F', 1.02, 35, 0.36],
  'kompakt-sport': [1420, 221, 250, 'A', 1.12, 34, 0.34], limousine: [1550, 140, 230, 'R', 1.03, 34, 0.35], oberklasse: [1850, 250, 250, 'R', 1.05, 33, 0.35],
  elektro: [2050, 300, 225, 'A', 1.06, 34, 0.3], kombi: [1550, 130, 215, 'F', 1.0, 34, 0.36], coupe: [1520, 280, 250, 'R', 1.1, 34, 0.33],
  crossover: [1350, 100, 185, 'F', 0.98, 36, 0.38], 'kompakt-suv': [1600, 130, 200, 'A', 0.98, 35, 0.4], 'gross-suv': [2250, 250, 230, 'A', 0.97, 33, 0.42],
  minivan: [1650, 110, 190, 'F', 0.96, 35, 0.4], transporter: [2300, 110, 165, 'F', 0.9, 33, 0.44], pickup: [2150, 150, 180, 'R', 0.95, 32, 0.42],
  hochdachkombi: [1550, 85, 170, 'F', 0.93, 35, 0.43], lkw: [7500, 180, 100, 'R', 0.85, 34, 0.46], stadtbus: [12500, 220, 85, 'R', 0.85, 42, 0.4],
};
/** Modellname → Bauplan */
const BASE: Record<string, string> = { taxi: 'oberklasse', delivery: 'hochdachkombi', truck: 'lkw', 'garbage-truck': 'lkw', ambulance: 'transporter', police: 'kombi', bus: 'stadtbus' };
const EXTRA_MASS: Record<string, number> = { 'garbage-truck': 4500, ambulance: 900, police: 120, truck: 1500 };

const cache = new Map<string, Handling>();
export function handlingFor(model: string): Handling {
  const hit = cache.get(model); if (hit) return hit;
  const specName = BASE[model] ?? model, sp = SPECS[specName] ?? SPECS.kompakt, row = TABLE[specName] ?? TABLE.kompakt;
  const [m0, kW, vk, drive, grip, steer, cgf] = row, mass = m0 + (EXTRA_MASS[model] ?? 0);
  const H = Math.max(...sp.stations.map(s => Math.max(s.top, s.belt))), ax = sp.axle ?? 0;
  const heavy = mass > 4000;
  const h: Handling = {
    mass, power: kW * 1000 * (model === 'police' ? 1.25 : 1), maxForce: mass * (heavy ? 2.2 : 4.2) * Math.min(1.25, 0.75 + kW / 400), vmax: vk / 3.6, brake: mass * (heavy ? 6.5 : 9.5),
    grip, drive, steerMax: steer * Math.PI / 180, travel: heavy ? 0.22 : 0.17, stiff: heavy ? 1.6 : 1.0, damp: heavy ? 0.4 : 0.32,
    cgH: Math.max(0.42, H * cgf), L: sp.L, W: sp.W, H, wheelBase: sp.wheelBase, track: sp.W - (sp.tireW ?? 0.235) - 0.01, wheelR: sp.wheelR,
    zF: sp.wheelBase / 2 + ax, zR: -sp.wheelBase / 2 + ax,
    gears: heavy ? [6.5, 4.2, 2.7, 1.8, 1.3, 1.0] : [3.6, 2.1, 1.4, 1.05, 0.85, 0.7], final: heavy ? 4.8 : 3.9, idle: heavy ? 600 : 800, redline: heavy ? 2600 : (kW > 200 ? 7200 : 6300),
  };
  cache.set(model, h); return h;
}

/** Motorzustand für den Klang: Drehzahl, Gang (1…n, −1 = rückwärts, 0 = Leerlauf), Last 0…1 */
export interface EngineState { rpm: number; gear: number; load: number; }
/**
 * Drehzahl und Gang aus Geschwindigkeit (m/s) und Gaspedal (0…1); einfache Automatik mit Schaltpunkten.
 * state wird fortgeschrieben (Gang bleibt stabil, Hysterese).
 */
export function engine(h: Handling, speed: number, throttle: number, st: EngineState, dt: number): EngineState {
  const v = Math.abs(speed), wheelRpm = v / (2 * Math.PI * h.wheelR) * 60;
  if (speed < -0.3) st.gear = -1;
  else if (v < 0.4 && throttle < 0.05) st.gear = 0;
  else {
    if (st.gear <= 0) st.gear = 1;
    const rpmAt = (g: number) => wheelRpm * h.gears[g - 1] * h.final;
    const up = h.redline * (0.55 + 0.35 * Math.max(0, throttle)), down = h.idle * 1.7 + h.redline * 0.15 * throttle;
    if (st.gear < h.gears.length && rpmAt(st.gear) > up) st.gear++;
    else if (st.gear > 1 && rpmAt(st.gear - 1) < up * 0.8 && rpmAt(st.gear) < down) st.gear--;
  }
  const g = st.gear > 0 ? h.gears[st.gear - 1] : st.gear < 0 ? h.gears[0] : 0;
  const target = g ? Math.max(h.idle * (st.gear === 1 ? 1 + throttle * 1.4 : 1), wheelRpm * g * h.final) : h.idle + throttle * (h.redline - h.idle) * 0.6;
  st.rpm += (Math.min(h.redline, target) - st.rpm) * Math.min(1, dt * 8);
  st.load += (Math.max(0, Math.min(1, throttle)) - st.load) * Math.min(1, dt * 6);
  return st;
}
