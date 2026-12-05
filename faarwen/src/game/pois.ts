/** Feste Orte: Figuren, Läden, Wahrzeichen. Die Bebauung hält um diese Punkte Platz frei. */
export interface Poi { x: number; z: number; r?: number }
export const P = {
  start: { x: 128, z: -22 }, hub: { x: 130, z: 0, r: 34 }, playerCar: { x: 108, z: -26 },
  // Figuren
  ama: { x: 142, z: 10 }, samira: { x: 203, z: -152 }, weber: { x: 209, z: -146 }, karim: { x: 236, z: -198 },
  leonie: { x: -188, z: -158 }, haddad: { x: -216, z: -196 }, ben: { x: -52, z: 206 }, kaya: { x: -28, z: 232 }, lina: { x: -12, z: 214 },
  fatima: { x: -198, z: 122 }, pol: { x: -232, z: 152 }, nadia: { x: 18, z: 40 }, marc: { x: -14, z: -62 },
  elias: { x: 205, z: 162 }, schmit: { x: 228, z: 140 }, nasser: { x: 190, z: 198 },
  // Läden
  boutique: { x: 156, z: -16 }, atelier: { x: 214, z: 118 }, imbiss: { x: 192, z: -122 }, schirm: { x: 252, z: -168 },
  baeckerei: { x: -168, z: -138 }, campusCafe: { x: -18, z: 196 }, solar: { x: -70, z: 236 }, saatgut: { x: -182, z: 96 },
  // Wahrzeichen und Ziele
  palace: { x: 245, z: 205, r: 30 }, bazaar: { x: 222, z: -178, r: 22 }, furnace: { x: -105, z: 268, r: 22 }, botScreen: { x: -88, z: 252 },
  gardenCenter: { x: -205, z: 128, r: 26 }, wheel: { x: -150, z: -238, r: 20 }, mill: { x: -27, z: -95, r: 9 }, depot: { x: 30, z: -132 },
  casemates: { x: 56, z: 150 }, cafeTable: { x: 212, z: 178 }, jobBoard: { x: 118, z: 12 },
} satisfies Record<string, Poi>;
export type PoiId = keyof typeof P;
