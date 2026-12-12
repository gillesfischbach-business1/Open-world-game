/**
 * Abstimmwerte für Spielgefühl und Kampf (Story AAA-BELVAL-01, Team Spielgefühl).
 * Alle Zahlen an einer Stelle: Sprung, Lauf, Kamera, Donnerblitz, Treffer, Polizei zu Fuß.
 * Einheiten: Meter, Sekunden, m/s, m/s².
 */
export const MOVE = {
  walk: 4.4, sprint: 9.6,
  /** Beschleunigung am Boden (m/s²) beim Anlaufen, Bremsen, im Sprint */ accel: 30, decel: 38, sprintAccel: 14,
  /** Luftsteuerung: Beschleunigung in der Luft (m/s²) */ airAccel: 16,
  turn: 14,
  /** Sprunghöhe bei gehaltenem Knopf (m) und Steig-/Fall-Schwerkraft */ jumpHeight: 2.8, gUp: 24, gFall: 42, gMaxFall: 38,
  /** Loslassen beim Steigen: Steiggeschwindigkeit × jumpCut (variable Sprunghöhe) */ jumpCut: 0.5,
  /** Doppelsprung mit Blitz-Stoß (zusätzliche Höhe ab Auslösepunkt, m) */ doubleHeight: 2.4,
  coyote: 0.13, buffer: 0.16,
  /** nach dem Absprung so lange nicht am Boden „kleben“ (s) */ jumpLock: 0.12,
  /** Mindest-Haltezeit (s): auch ein angetippter Sprung ist ein richtiger Satz (~1,3 m) */ minHold: 0.09,
  /** Landestoß ab (m/s): Staub/Stauchung; Bodenschlag ab Fallhöhe slamHeight (m, unabhängig von der Bildrate) */ landSoft: 4, slamSpeed: 17, slamHeight: 3.6,
  /** Bodenschlag: Wirkradius (m) */ slamRadius: 7,
} as const;

export const CAM = {
  dist: 5.6, distSprint: 6.4, height: 0.9,
  fov: 1.0, fovSprint: 1.14, fovCarMax: 1.3,
  /** Nachlauf (1/s): Position, Einzoomen bei Hindernis (schnell), Herauszoomen (langsam) */ follow: 14, collideIn: 30, collideOut: 4,
} as const;

export const ZAP = {
  /** Energie: Grundkosten, Zusatzkosten bei voller Ladung, Aufladezeit (s), Nachladen pro s */ cost: 20, costCharged: 30, chargeTime: 1.1, regen: 8,
  range: 15, rangeCharged: 22, chainRange: 10, chainNormal: 2, chainCharged: 4,
  /** ab dieser Ladung schlägt zusätzlich ein Blitz vom Himmel ein */ skyAt: 0.55,
  /** Schaden an Autos (Lebenspunkte 100) */ carDamage: 40, carDamageCharged: 100,
  /** Wegschleudern Menschen: waagrecht/senkrecht (m/s), bei voller Ladung × chargeMul */ personPush: 7, personLift: 6, chargeMul: 1.6,
  /** Autos anheben: senkrecht/waagrecht (m/s), Drehung (rad/s) */ carLift: 8.5, carPush: 3.2, carSpin: 3.4,
  shockRadius: 3.5, hitstop: 0.07, hitstopCharged: 0.12,
  /** Blitz-Stoß aus dem Auto */ carCost: 25, carRange: 24,
} as const;

export const HEALTH = {
  max: 100, regenDelay: 5, regen: 6,
  /** von Auto erwischt: Schaden je m/s */ carHit: 2.6, explosion: 35, explosionRadius: 8, taser: 14, ko: 3.2,
} as const;

export const COPS = {
  /** ab Fahndungsstufe steigen Polizisten aus */ minHeat: 3, max: 4, exitDist: 35, run: 4.4,
  /** Streifenwagen steht (Straße endet, Spieler abseits): dann auch weiter weg aussteigen und hinlaufen */ exitDistStopped: 90, stoppedSpeed: 2.5,
  taserRange: 7, taserWind: 0.55, taserCool: 2.6, netRange: 10, netCool: 6, netTime: 1.6, hp: 1,
} as const;
