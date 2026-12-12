/**
 * Alle Klang-Namen des Spiels mit Kurzbeschreibung und Mischwerten.
 * Andere Teams rufen nur Namen auf: `audio.play('donner_nah', pos)` – Dateien, Varianten und Schleifen kennt das Manifest
 * (src/fx/audio/manifest.gen.ts, erzeugt von tools/audio/build_audio.py). Quellen/Lizenzen: CREDITS.md (alle CC0).
 *
 * bus:   Mischpult-Kanal (effekte, umgebung, fahrzeuge, stimmen, musik, ui)
 * vol:   Grundlautstärke 0..1 · vary: Zufall Lautstärke (±dB) · pitch: Zufall Tonhöhe (±Halbtöne)
 * ref:   Abstand in m, ab dem es leiser wird (3D) · max: weiter weg wird gar nicht erst gespielt
 * prio:  0..10 – bei zu vielen Stimmen verlieren niedrige Werte · load: 0 = sofort laden, 1 = gleich danach, 2 = bei Bedarf
 */
export type Bus = 'effekte' | 'umgebung' | 'fahrzeuge' | 'stimmen' | 'musik' | 'ui';

export interface SoundDef { desc: string; bus: Bus; vol: number; vary?: number; pitch?: number; ref?: number; max?: number; prio: number; load: 0 | 1 | 2 }

export const SOUNDS = {
  // ---------- Blëtz ----------
  schritt_asphalt: { desc: 'Schritt auf Asphalt/Pflaster/Beton (6 Varianten)', bus: 'effekte', vol: 0.45, vary: 3, pitch: 1.5, ref: 4, max: 40, prio: 3, load: 0 },
  schritt_gras: { desc: 'Schritt auf Gras/Wiese (6 Varianten)', bus: 'effekte', vol: 0.4, vary: 3, pitch: 1.5, ref: 4, max: 40, prio: 3, load: 0 },
  schritt_kies: { desc: 'Schritt auf Kies/Erde/Schotter (6 Varianten)', bus: 'effekte', vol: 0.45, vary: 3, pitch: 1.5, ref: 4, max: 40, prio: 3, load: 0 },
  schritt_innen: { desc: 'Schritt im Innenraum, Holz-/Steinboden (6 Varianten)', bus: 'effekte', vol: 0.45, vary: 3, pitch: 1.5, ref: 4, max: 40, prio: 3, load: 1 },
  sprung: { desc: 'Absprung: kurzes Luftrauschen', bus: 'effekte', vol: 0.5, vary: 2, pitch: 2, ref: 5, max: 50, prio: 5, load: 0 },
  landung: { desc: 'Landung schwer, Pfoten/Körper auf Boden', bus: 'effekte', vol: 0.8, vary: 2, pitch: 2, ref: 6, max: 60, prio: 6, load: 0 },
  bruellen: { desc: 'Löwengebrüll (Donnerblitz, Sprint-Start) – 4 Varianten', bus: 'effekte', vol: 0.9, vary: 1.5, pitch: 1, ref: 12, max: 220, prio: 8, load: 0 },
  bruellen_gross: { desc: 'langes Löwengebrüll (3 Rufe, für große Momente)', bus: 'effekte', vol: 0.95, vary: 1, pitch: 0.5, ref: 15, max: 300, prio: 8, load: 1 },
  knurren: { desc: 'Knurren/Fauchen (Drohung, Ärger) – 3 Varianten', bus: 'effekte', vol: 0.7, vary: 2, pitch: 1.5, ref: 6, max: 60, prio: 5, load: 1 },
  knistern: { desc: 'SCHLEIFE elektrisches Knistern beim Aufladen', bus: 'effekte', vol: 0.4, ref: 4, max: 40, prio: 4, load: 0 },
  blitz_zap: { desc: 'Blitz-Schuss/Stromschlag (ZAP)', bus: 'effekte', vol: 0.85, vary: 1.5, pitch: 1.5, ref: 8, max: 120, prio: 8, load: 0 },
  donner_nah: { desc: 'Donnerschlag nah: scharfer Knall + Nachhall (3 Varianten)', bus: 'effekte', vol: 1, vary: 1, pitch: 1, ref: 25, max: 2500, prio: 9, load: 0 },
  donner_fern: { desc: 'Donner fern: grollend (2 Varianten)', bus: 'effekte', vol: 0.9, vary: 1, pitch: 1, ref: 80, max: 5000, prio: 7, load: 1 },
  treffer_zisch: { desc: 'Treffer-Zischen (Funke, Kurzschluss) – 3 Varianten', bus: 'effekte', vol: 0.7, vary: 2, pitch: 2, ref: 6, max: 70, prio: 6, load: 0 },
  // ---------- Fahrzeuge ----------
  motor_klein_leer: { desc: 'SCHLEIFE Kleinwagen Leerlauf (≈850/min)', bus: 'fahrzeuge', vol: 0.5, ref: 6, max: 90, prio: 4, load: 0 },
  motor_klein_fahrt: { desc: 'SCHLEIFE Kleinwagen unter Last (≈1800/min)', bus: 'fahrzeuge', vol: 0.5, ref: 6, max: 90, prio: 4, load: 0 },
  motor_diesel_leer: { desc: 'SCHLEIFE Diesel/Transporter Leerlauf', bus: 'fahrzeuge', vol: 0.5, ref: 7, max: 100, prio: 4, load: 1 },
  motor_diesel_fahrt: { desc: 'SCHLEIFE Diesel unter Last', bus: 'fahrzeuge', vol: 0.5, ref: 7, max: 100, prio: 4, load: 1 },
  motor_sport_leer: { desc: 'SCHLEIFE Sportwagen (V10) Leerlauf', bus: 'fahrzeuge', vol: 0.55, ref: 8, max: 140, prio: 4, load: 1 },
  motor_sport_fahrt: { desc: 'SCHLEIFE Sportwagen unter Last', bus: 'fahrzeuge', vol: 0.55, ref: 8, max: 140, prio: 4, load: 1 },
  motor_bus: { desc: 'SCHLEIFE Bus-Motor (Diesel, tief)', bus: 'fahrzeuge', vol: 0.55, ref: 9, max: 140, prio: 4, load: 1 },
  motor_lkw: { desc: 'SCHLEIFE Lkw-Diesel (Leerlauf/Last)', bus: 'fahrzeuge', vol: 0.55, ref: 9, max: 140, prio: 4, load: 1 },
  motor_elektro: { desc: 'SCHLEIFE Elektro-Surren (Tonhöhe ∝ Tempo)', bus: 'fahrzeuge', vol: 0.35, ref: 5, max: 60, prio: 4, load: 1 },
  hupe: { desc: 'Hupe: lang, kurz, doppelt (3 Varianten)', bus: 'fahrzeuge', vol: 0.75, vary: 1, pitch: 0.5, ref: 10, max: 200, prio: 6, load: 1 },
  reifen: { desc: 'SCHLEIFE Reifenquietschen (Driften, Vollbremsung)', bus: 'fahrzeuge', vol: 0.6, ref: 8, max: 120, prio: 5, load: 1 },
  reifen_kurz: { desc: 'kurzes Reifenquietschen (Anfahren, Ausweichen)', bus: 'fahrzeuge', vol: 0.6, vary: 2, pitch: 1.5, ref: 8, max: 120, prio: 5, load: 1 },
  aufprall_leicht: { desc: 'leichter Blech-Aufprall (2 Varianten)', bus: 'effekte', vol: 0.7, vary: 2, pitch: 2, ref: 8, max: 120, prio: 6, load: 0 },
  aufprall_schwer: { desc: 'schwerer Unfall: Blech, Splitter (2 Varianten)', bus: 'effekte', vol: 0.95, vary: 1, pitch: 1, ref: 12, max: 250, prio: 8, load: 0 },
  glas: { desc: 'Glasbruch (Scheibe)', bus: 'effekte', vol: 0.7, vary: 2, pitch: 2, ref: 8, max: 120, prio: 6, load: 1 },
  explosion: { desc: 'Explosion (2 Varianten) – duckt die übrige Mischung', bus: 'effekte', vol: 1, vary: 1, pitch: 1.5, ref: 30, max: 2000, prio: 9, load: 1 },
  tuer_auf: { desc: 'Autotür öffnen (Griff, Tür)', bus: 'fahrzeuge', vol: 0.6, vary: 2, pitch: 1, ref: 4, max: 40, prio: 5, load: 1 },
  tuer_zu: { desc: 'Autotür zuschlagen', bus: 'fahrzeuge', vol: 0.7, vary: 2, pitch: 1, ref: 5, max: 50, prio: 5, load: 1 },
  sirene: { desc: 'SCHLEIFE Zweiklang-Sirene (Martinshorn-Art, wie Police Grand-Ducale)', bus: 'fahrzeuge', vol: 0.6, ref: 25, max: 600, prio: 7, load: 0 },
  sirene_vorbei: { desc: 'Polizeiwagen mit Sirene fährt vorbei (Doppler, Aufnahme)', bus: 'fahrzeuge', vol: 0.7, ref: 25, max: 600, prio: 6, load: 2 },
  druckluft: { desc: 'Bus/Lkw-Druckluftbremse, Zischen (2 Varianten)', bus: 'fahrzeuge', vol: 0.6, vary: 2, pitch: 1, ref: 10, max: 120, prio: 4, load: 2 },
  blinker: { desc: 'Blinker im Auto: Tick (Variante 0) / Tack (Variante 1)', bus: 'fahrzeuge', vol: 0.35, prio: 3, load: 1 },
  // ---------- Umgebung Belval ----------
  stadt_ruhig: { desc: 'SCHLEIFE Stadt-Grundrauschen, wenig Verkehr', bus: 'umgebung', vol: 0.5, prio: 2, load: 0 },
  stadt_dicht: { desc: 'SCHLEIFE Stadt mit dichtem Verkehr', bus: 'umgebung', vol: 0.45, prio: 2, load: 1 },
  voegel: { desc: 'SCHLEIFE Vögel tagsüber', bus: 'umgebung', vol: 0.4, prio: 2, load: 1 },
  grillen: { desc: 'SCHLEIFE Grillen nachts', bus: 'umgebung', vol: 0.35, prio: 2, load: 1 },
  wind: { desc: 'SCHLEIFE Wind (stärker in der Höhe/bei Wetter)', bus: 'umgebung', vol: 0.4, prio: 2, load: 1 },
  stimmen_platz: { desc: 'SCHLEIFE Stimmengewirr auf Plätzen (3D an Platz-Mitten)', bus: 'umgebung', vol: 0.55, ref: 18, max: 120, prio: 2, load: 2 },
  cafe_innen: { desc: 'SCHLEIFE Café innen: Gemurmel, Geschirr', bus: 'umgebung', vol: 0.55, ref: 6, max: 40, prio: 3, load: 2 },
  regen: { desc: 'SCHLEIFE Regen (Schnittstelle für Wetter: audio.setWeather)', bus: 'umgebung', vol: 0.55, prio: 2, load: 2 },
  zug_vorbei: { desc: 'Zug fährt durch (CFL, Bahnhof Belval-Université)', bus: 'umgebung', vol: 0.9, ref: 25, max: 900, prio: 5, load: 2 },
  zug_bremsen: { desc: 'Zug bremst ein (Quietschen)', bus: 'umgebung', vol: 0.8, ref: 25, max: 900, prio: 5, load: 2 },
  // ---------- Menschen ----------
  ausruf: { desc: 'kurzer Ausruf/Erschrecken ohne Worte (3 Varianten)', bus: 'stimmen', vol: 0.7, vary: 2, pitch: 2.5, ref: 5, max: 70, prio: 6, load: 1 },
  schrei: { desc: 'Schrei (Panik, ohne Worte)', bus: 'stimmen', vol: 0.65, vary: 2, pitch: 2, ref: 7, max: 90, prio: 6, load: 1 },
  menge_schreck: { desc: 'Menge erschrickt (mehrere Stimmen)', bus: 'stimmen', vol: 0.7, vary: 1, pitch: 1, ref: 10, max: 120, prio: 6, load: 2 },
  umfallen: { desc: 'Körper fällt hin (2 Varianten)', bus: 'effekte', vol: 0.7, vary: 2, pitch: 2, ref: 5, max: 60, prio: 5, load: 1 },
  // ---------- Oberfläche ----------
  klick: { desc: 'Knopf/Menü-Klick (2 Varianten)', bus: 'ui', vol: 0.5, vary: 1, pitch: 1, prio: 10, load: 0 },
  erfolg: { desc: 'Missions-Erfolg (kurzes Erfolgsmotiv)', bus: 'ui', vol: 0.7, prio: 10, load: 0 },
  fahndung: { desc: 'Fahndungsstufe steigt (Warnsignal)', bus: 'ui', vol: 0.55, prio: 10, load: 0 },
} satisfies Record<string, SoundDef>;

export type SoundName = keyof typeof SOUNDS;
export const SOUND_NAMES = Object.keys(SOUNDS) as SoundName[];

/** Untergründe für Schritte */
export type Surface = 'asphalt' | 'gras' | 'kies' | 'innen';
export const STEP: Record<Surface, SoundName> = { asphalt: 'schritt_asphalt', gras: 'schritt_gras', kies: 'schritt_kies', innen: 'schritt_innen' };

/** Motor-Charaktere: Schleifen (leer/fahrt) und Drehzahl-Modell */
export type EngineKind = 'klein' | 'diesel' | 'sport' | 'bus' | 'elektro';
export interface EngineDef { idle: SoundName; load: SoundName | null; rpmIdle: number; rpmMax: number; gears: number[]; refIdle: number; refLoad: number; vol: number }
/** gears: Höchsttempo je Gang in m/s (bei rpmMax) – leer bei Elektro (kein Getriebe) */
export const ENGINES: Record<EngineKind, EngineDef> = {
  klein: { idle: 'motor_klein_leer', load: 'motor_klein_fahrt', rpmIdle: 850, rpmMax: 5600, gears: [9, 16, 24, 32, 41], refIdle: 850, refLoad: 1800, vol: 1 },
  diesel: { idle: 'motor_diesel_leer', load: 'motor_diesel_fahrt', rpmIdle: 800, rpmMax: 4200, gears: [8, 14, 21, 29, 38], refIdle: 800, refLoad: 1500, vol: 1 },
  sport: { idle: 'motor_sport_leer', load: 'motor_sport_fahrt', rpmIdle: 1000, rpmMax: 7800, gears: [14, 23, 32, 41, 50, 60], refIdle: 1000, refLoad: 2300, vol: 1.1 },
  bus: { idle: 'motor_bus', load: 'motor_lkw', rpmIdle: 650, rpmMax: 2400, gears: [5, 9, 14, 19, 25, 30], refIdle: 650, refLoad: 1100, vol: 1.1 },
  elektro: { idle: 'motor_elektro', load: null, rpmIdle: 0, rpmMax: 12000, gears: [], refIdle: 3000, refLoad: 3000, vol: 0.9 },
};
/** Fahrzeug-Modell (src/vehicles/carmodels.ts) → Motor-Charakter */
export function engineKind(model: string): EngineKind {
  if (model === 'elektro') return 'elektro';
  if (/^(truck|garbage-truck|bus)/.test(model)) return 'bus';
  if (/^(transporter|delivery|minivan|pickup|gross-suv|ambulance)$/.test(model)) return 'diesel';
  if (/^(kompakt-sport|coupe|oberklasse)$/.test(model)) return 'sport';
  return 'klein';
}
