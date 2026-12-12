/**
 * Gemalte Materialien – zur Ladezeit aus Code erzeugt (keine Bilddateien, keine Lizenzfragen).
 * Jede Textur ist kachelbar und mittelgrau (≈0.5): der Shader multipliziert sie mit der Eckpunktfarbe (×2),
 * so bleiben Viertel-Farben, Grauer Schleier und Einfärbungen erhalten. Stil: weiche, flächige Formen
 * mit hellen Oberkanten und dunklen Fugen – wie Hintergründe in Anime-Filmen, nicht fotorealistisch.
 * Alle Materialien liegen in EINEM Texture2DArray (WebGL2): eigene Mipmaps je Ebene, keine Nähte.
 */
export const MAT = {
  keins: 0, putz: 1, sandstein: 2, ziegel: 3, dachziegel: 4, schiefer: 5, holz: 6, pflaster: 7,
  platten: 8, gras: 9, erde: 10, asphalt: 11, fliesen: 12, stoff: 13, laub: 14, metall: 15,
} as const;
export type MatId = typeof MAT[keyof typeof MAT];
/** Meter pro Texturwiederholung je Material (Index = MatId) */
export const MAT_SCALE = [1, 3.2, 2.4, 2.0, 2.4, 2.2, 1.6, 2.2, 2.4, 6.0, 5.0, 6.0, 1.2, 1.5, 2.2, 1.6];

const N = 256;           // Kantenlänge je Ebene (Mipmaps machen es auf Distanz ruhig); hochwertig: 512
type Px = (x: number, y: number) => [number, number, number];

// ---- kachelbares Wertrauschen ----
function hash(x: number, y: number, s: number) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x: number, y: number, per: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const w = (a: number) => ((a % per) + per) % per;
  const a = hash(w(xi), w(yi), s), b = hash(w(xi + 1), w(yi), s), c = hash(w(xi), w(yi + 1), s), d = hash(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
/** fraktales Rauschen, u/v in 0..1, kachelbar */
function fbm(u: number, v: number, base: number, oct: number, s: number) {
  let f = 0, a = 0.5, p = base, sum = 0;
  for (let i = 0; i < oct; i++) { f += a * vnoise(u * p, v * p, p, s + i * 17); sum += a; a *= 0.5; p *= 2; }
  return f / sum;
}
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const sm = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const g = (v: number): [number, number, number] => [v, v, v];
const tint = (v: number, r: number, gg: number, b: number): [number, number, number] => [v * r, v * gg, v * b];

/**
 * Mauerverband (Steine/Ziegel/Platten): Reihen mit Versatz, Fugen, helle Oberkante, leichte Farbabweichung je Stein.
 * rows/cols = ganzzahlig → kachelbar.
 */
function bond(u: number, v: number, rows: number, cols: number, mortar: number, bevel: number, seed: number, jitter = 0.12, offset = 0.5) {
  const ry = v * rows, row = Math.floor(ry), fy = ry - row;
  const rx = u * cols + (row % 2) * offset, col = Math.floor(rx), fx = rx - col;
  const id = hash(((col % cols) + cols) % cols, ((row % rows) + rows) % rows, seed);
  const mx = mortar * cols / rows;                   // Fugenbreite in beiden Richtungen gleich
  const ex = Math.min(fx, 1 - fx) / mx, ey = Math.min(fy, 1 - fy) / mortar;
  const inStone = sm(0.8, 1.2, Math.min(ex, ey));
  // Licht von oben: Oberkante hell, Unterkante dunkel (gemalte Plastizität)
  const top = sm(bevel, 0, 1 - fy - mortar) * 0.18, bot = sm(bevel, 0, fy - mortar) * 0.16;
  return { inStone, shade: 1 + (id - 0.5) * jitter * 2 + top - bot, id };
}

const MATS: Record<number, Px> = {
  [MAT.keins]: () => g(0.5),
  [MAT.putz]: (u, v) => {
    const n = fbm(u, v, 4, 4, 1), w = fbm(u, v, 16, 3, 2);
    const blot = sm(0.55, 0.75, fbm(u, v, 3, 3, 3)) * 0.05;                       // weiche Flecken
    return g(0.5 + (n - 0.5) * 0.09 + (w - 0.5) * 0.04 - blot);
  },
  [MAT.sandstein]: (u, v) => {
    const b = bond(u, v, 6, 3, 0.035, 0.12, 11, 0.07);
    const n = fbm(u, v, 12, 3, 4);
    const stone = 0.52 * b.shade + (n - 0.5) * 0.08;
    const val = stone * b.inStone + 0.36 * (1 - b.inStone);
    return tint(val, 1.02, 1.0, 0.96);
  },
  [MAT.ziegel]: (u, v) => {
    const b = bond(u, v, 16, 6, 0.06, 0.25, 21, 0.14);
    const n = fbm(u, v, 24, 2, 5);
    const brick = 0.52 * b.shade + (n - 0.5) * 0.07;
    const val = brick * b.inStone + 0.62 * (1 - b.inStone);                    // helle Fuge
    return [val * (b.inStone ? 1.03 : 1), val, val * (b.inStone ? 0.95 : 1)];
  },
  [MAT.dachziegel]: (u, v) => {
    // geschuppte Reihen: jede Reihe überlappt die nächste, runde Unterkante
    const rows = 10, cols = 8, ry = v * rows, row = Math.floor(ry), fy = ry - row;
    const rx = u * cols + (row % 2) * 0.5, fx = rx - Math.floor(rx);
    const id = hash(((Math.floor(rx) % cols) + cols) % cols, ((row % rows) + rows) % rows, 31);
    const edge = 0.22 + 0.12 * Math.sqrt(Math.max(0, 1 - Math.pow((fx - 0.5) * 2, 2)));   // Rundbogen unten
    const inside = sm(edge - 0.02, edge + 0.02, fy);
    const grad = 0.42 + fy * 0.2;                                                     // Ziegel wird nach oben heller
    const split = sm(0.0, 0.04, Math.min(fx, 1 - fx));
    return g((grad + (id - 0.5) * 0.12) * (0.6 + 0.4 * inside) * (0.75 + 0.25 * split) + 0.02);
  },
  [MAT.schiefer]: (u, v) => {
    const b = bond(u, v, 12, 6, 0.03, 0.08, 41, 0.16);
    const n = fbm(u, v, 20, 2, 6);
    return tint((0.5 * b.shade + (n - 0.5) * 0.05) * b.inStone + 0.3 * (1 - b.inStone), 0.98, 1.0, 1.05);
  },
  [MAT.holz]: (u, v) => {
    const planks = 6, p = u * planks, pi = Math.floor(p), fx = p - pi;
    const id = hash(((pi % planks) + planks) % planks, 0, 51);
    const grain = fbm(u * 0.25 + id, v, 3, 3, 52);
    const lines = 0.5 + 0.5 * Math.sin((v * 12 + grain * 6 + id * 10) * Math.PI * 2);
    const gap = sm(0.0, 0.05, Math.min(fx, 1 - fx));
    return tint((0.47 + (id - 0.5) * 0.12 + lines * 0.05) * (0.55 + 0.45 * gap), 1.04, 1.0, 0.94);
  },
  [MAT.pflaster]: (u, v) => {
    // Kopfsteinpflaster: gerundete Steine (Abstand zur Steinmitte), dunkle Fugen
    const rows = 8, cols = 8, ry = v * rows, row = Math.floor(ry), fy = ry - row;
    const rx = u * cols + (row % 2) * 0.5, col = Math.floor(rx), fx = rx - col;
    const id = hash(((col % cols) + cols) % cols, ((row % rows) + rows) % rows, 61);
    const dx = (fx - 0.5) * 2, dy = (fy - 0.5) * 2, r = Math.pow(Math.pow(Math.abs(dx), 3) + Math.pow(Math.abs(dy), 3), 1 / 3);
    const stone = 1 - sm(0.78, 0.95, r);
    const light = 0.1 * (-dy * 0.7 - dx * 0.3) * stone;                              // gewölbte Oberseite
    return g((0.5 + (id - 0.5) * 0.14 + light) * (0.45 + 0.55 * stone) + 0.05);
  },
  [MAT.platten]: (u, v) => {
    const b = bond(u, v, 4, 4, 0.02, 0.06, 71, 0.05, 0);
    const n = fbm(u, v, 8, 3, 72);
    return g((0.52 * b.shade + (n - 0.5) * 0.05) * b.inStone + 0.4 * (1 - b.inStone));
  },
  [MAT.gras]: (u, v) => {
    // gemalte Wiese: große weiche Farbflecken + feine Halm-Striche
    const big = fbm(u, v, 3, 3, 81), mid = fbm(u, v, 9, 2, 82);
    const blades = fbm(u * 1.0, v * 0.35, 48, 2, 83);
    const val = 0.47 + (big - 0.5) * 0.16 + (mid - 0.5) * 0.06 + sm(0.62, 0.8, blades) * 0.06 - sm(0.3, 0.15, blades) * 0.04;
    const warm = sm(0.55, 0.75, big) * 0.06;                                          // sonnige, gelbliche Stellen
    return [val * (1 + warm), val, val * (1 - warm * 0.8)];
  },
  [MAT.erde]: (u, v) => {
    const n = fbm(u, v, 5, 4, 91), pebbles = fbm(u, v, 40, 1, 92);
    return tint(0.5 + (n - 0.5) * 0.14 + sm(0.7, 0.78, pebbles) * 0.06, 1.03, 1.0, 0.95);
  },
  [MAT.asphalt]: (u, v) => {
    const n = fbm(u, v, 6, 3, 101), grit = hash(Math.floor(u * N), Math.floor(v * N), 102);
    const patch = sm(0.64, 0.72, fbm(u, v, 5, 3, 103)) * 0.025;                        // ausgebesserte Stellen
    return g(0.5 + (n - 0.5) * 0.06 + (grit - 0.5) * 0.05 - patch);
  },
  [MAT.fliesen]: (u, v) => {
    // glasierte Zellige-Fliesen (Kuppeln, Brunnen): kleine Quadrate mit Glanzkante
    const b = bond(u, v, 8, 8, 0.05, 0.3, 111, 0.2, 0);
    const fu = (u * 8) % 1, fv = (v * 8) % 1, gloss = b.inStone * sm(0.35, 0.0, Math.hypot(fu - 0.3, fv - 0.3)) * 0.12;
    return g((0.5 * b.shade + gloss) * b.inStone + 0.72 * (1 - b.inStone));
  },
  [MAT.stoff]: (u, v) => {
    const wx = Math.sin(u * N * Math.PI / 2) * 0.5 + 0.5, wy = Math.sin(v * N * Math.PI / 2) * 0.5 + 0.5;
    const fold = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 3);                          // weiche Falten
    return g(0.48 + (wx * wy - 0.25) * 0.05 + fold * 0.05);
  },
  [MAT.laub]: (u, v) => {
    // Baumkronen: gemalte Blattbüschel mit hellen Oberseiten
    const c = fbm(u, v, 6, 3, 121), d = fbm(u, v, 18, 2, 122);
    const clump = sm(0.4, 0.65, c);
    return [0.45 + clump * 0.09 + (d - 0.5) * 0.06 + 0.01, 0.45 + clump * 0.09 + (d - 0.5) * 0.06, 0.45 + clump * 0.07 + (d - 0.5) * 0.05];
  },
  [MAT.metall]: (u, v) => {
    const brush = fbm(u * 0.05, v, 64, 2, 131);
    return g(0.5 + (brush - 0.5) * 0.06 + sm(0.4, 0.6, fbm(u, v, 2, 2, 132)) * 0.04);
  },
};

export const MAT_COUNT = 16;

/** Erzeugt alle Ebenen als ein zusammenhängendes RGBA-Array (Ebene für Ebene). */
export function makeMaterialPixels(size = N): Uint8Array {
  const out = new Uint8Array(size * size * 4 * MAT_COUNT);
  for (let m = 0; m < MAT_COUNT; m++) {
    const f = MATS[m] ?? MATS[0], o = m * size * size * 4;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const c = f((x + 0.5) / size, (y + 0.5) / size), i = o + (y * size + x) * 4;
      out[i] = Math.round(clamp(c[0]) * 255); out[i + 1] = Math.round(clamp(c[1]) * 255); out[i + 2] = Math.round(clamp(c[2]) * 255); out[i + 3] = 255;
    }
  }
  return out;
}

/**
 * Wolkenkarte (kachelbar): R = Dichte (weiche, klar umrissene Cumulus-Ballen), G = Licht von oben (heller Rand).
 * Der Himmels-Shader färbt sie je nach Tageszeit (weiß, rosa Abendrot, dunkel bei Nacht).
 */
export function makeCloudPixels(size = 512): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const dens = (u: number, v: number) => { const c = fbm(u, v, 4, 5, 901) * 0.75 + fbm(u, v, 2, 2, 902) * 0.25; return sm(0.5, 0.58, c); };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    const d = dens(u, v), up = dens(u, v - 6 / size);
    const light = clamp(0.55 + (d - up) * 4.0);
    const i = (y * size + x) * 4;
    out[i] = Math.round(d * 255); out[i + 1] = Math.round(light * 255); out[i + 2] = 0; out[i + 3] = 255;
  }
  return out;
}
