/**
 * Vermessungsdaten (Team Vermessung): echte Standorte aus amtlichen Luxemburger Daten (ACT, data.public.lu, CC0).
 *  - data/trees.json  Bäume aus „LiDAR 2024 – Arbres“ (+ OSM): x, z, Höhe, Kronenradius, Art; dazu Abdeckungsmaske (wo LiDAR existiert)
 *  - data/masten.json Laternen und kleinere Masten aus der LiDAR-Punktwolke 2024: x, z, Höhe, Auslegerrichtung, Art
 * Fehlt eine Datei, liefern die Funktionen null – dann bleibt das bisherige (geschätzte) Verfahren.
 */
export interface Survey {
  /** Bäume: [x, z, h, r, t] hintereinander */
  trees: number[] | null;
  /** Masten: [x, z, h, yaw, k] hintereinander (k 0 = Laterne ≥ 6,5 m, 1 = kleiner Mast) */
  masts: number[] | null;
  /** true, wo amtliche Messdaten vorliegen (Luxemburg) – dort keine erfundenen Bäume/Laternen */
  covered: (x: number, z: number) => boolean;
}

let cache: Promise<Survey> | null = null;
const get = (u: string) => fetch(u).then(r => (r.ok ? r.json() : null)).catch(() => null);

export function loadSurvey(): Promise<Survey> {
  return cache ??= Promise.all([get('./data/trees.json'), get('./data/masten.json')]).then(([t, m]) => {
    const lux = t?.lux as { x0: number; z0: number; cell: number; rows: string[] } | undefined;
    const covered = (x: number, z: number) => {
      if (!lux) return false;
      const row = lux.rows[Math.floor((z - lux.z0) / lux.cell)];
      return !!row && row[Math.floor((x - lux.x0) / lux.cell)] === '1';
    };
    return { trees: t?.d ?? null, masts: m?.d ?? null, covered };
  });
}
